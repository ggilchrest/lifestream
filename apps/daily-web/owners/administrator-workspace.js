const base='/api/auth/v1/user-context';
const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(id);

export function installAdministratorWorkspace({controller,authentication,installUserContext,
 accountDialog,settingsDialog,root,returnBar,returnLabel,returnButton,openDirectory}){
 const picker=installUserContext({anchor:root,controller,document});
 const oldUsers=document.getElementById('daily-users');
 let previous=null,retired=false;
 const paint=()=>{
  if(retired)return;
  const state=controller.snapshot(),value=controller.read();
  const privateView=document.documentElement.dataset.audienceProtected==='false'&&!document.hidden;
  const admitted=state.phase==='ready'&&value?.context?.authenticatedSessionId===authentication.session?.sessionId;
  root.hidden=!authentication.session||(!admitted&&state.phase!=='unknown'&&state.phase!=='protected')||
    (admitted&&!value?.actor?.systemAdministrator&&!value?.impersonating);
  const options=root.querySelector('details');
  if(options)options.hidden=!privateView||!admitted||!value.actor.systemAdministrator;
  if(oldUsers)oldUsers.hidden=!privateView||!admitted||!value.actor.systemAdministrator||value.impersonating;
  if(admitted&&value.impersonating){
   returnBar.removeAttribute('data-covered');
   returnBar.hidden=false;returnButton.disabled=state.busy;
   returnLabel.textContent=privateView?value.actor.username+' · Acting as '+value.effectiveUser.username:'Another account is selected. Private details are hidden.';
   if(!privateView)returnBar.setAttribute('data-covered','');
  }else{
   returnBar.hidden=true;returnLabel.textContent='';returnButton.disabled=true;
  }
  if(!privateView&&admitted)root.hidden=true;
  if(state.phase==='switching'||previous!==null&&admitted&&previous!==value.contextRef){
   for(const modal of [settingsDialog,accountDialog])if(modal.open)modal.close();
   if(options)options.open=false;
  }
  if(admitted)previous=value.contextRef;
  if(!authentication.session)previous=null;
 };
 const users=event=>{
  if(!controller.read()?.actor.systemAdministrator||controller.read()?.impersonating)return;
  event.preventDefault();accountDialog.close();void openDirectory();
 };
 oldUsers?.addEventListener('click',users);
 // The original coordinator owns the single subscription and all refreshes.
 const unsubscribe=controller.subscribe(paint);
 const events=['lifestream-audience','lifestream-auth','lifestream-user-context'];
 const sync=()=>queueMicrotask(paint);
 for(const event of events)window.addEventListener(event,sync);
 document.addEventListener('visibilitychange',sync);
 return {dispose(){retired=true;unsubscribe();picker.dispose();oldUsers?.removeEventListener('click',users);
  for(const event of events)window.removeEventListener(event,sync);document.removeEventListener('visibilitychange',sync);}};
}

export async function mountRoles(o,controller){
 if(!o.current()||o.scope.userContext.impersonating||!o.scope.userContext.actor.systemAdministrator)return;
 const {element,root,button,api}=o;
 const section=element('details'),actions=element('div'),review=element('div'),notice=element('p');
 const audit=element('details'),filters=element('div'),records=element('ol'),logStatus=element('p');
 notice.setAttribute('role','status');logStatus.setAttribute('role','status');
 section.append(element('summary','System administrators'),element('p','This role can manage the installation and work as another user. It does not grant permission for a physical action.'),notice,actions,review);
 audit.append(element('summary','Administration history'),filters,logStatus,records);
 root.append(section,audit);
 let generation=0,version=0,pending=false,readRevision=0;
 const list=async()=>{
  const ticket=++generation;review.replaceChildren();actions.replaceChildren();
  const [roles,users]=await Promise.all([api(base+'/roles'),api('/api/auth/v1/accounts')]);
  if(!o.current()||ticket!==generation)return;
  if(roles.schemaVersion!=='1.0.0'||roles.revision!==o.scope.userContext.context.authorityRevision||
   !Array.isArray(roles.members)||!Array.isArray(users.accounts)||roles.members.some(id=>!uuid(id))||
   users.accounts.some(a=>!uuid(a.principalId)||(!a.disabled&&roles.members.includes(a.principalId)!==a.systemAdministrator)))
    throw Error('The role list changed. Check your current account.');
  version=roles.revision;notice.textContent='Current role revision '+version;
  for(const user of users.accounts.filter(user=>!user.disabled)){
   const item=element('div');item.className='role-line';
   const enabling=!roles.members.includes(user.principalId);
   item.append(element('span',user.username+(user.owner?' · Enrolled owner':'')),button((enabling?'Grant':'Remove')+' administrator for '+user.username,()=>{
    if(!o.current()||ticket!==generation||pending)return;
    const terms={schemaVersion:'1.0.0',operationId:crypto.randomUUID(),idempotencyKey:crypto.randomUUID(),
     targetUserId:user.principalId,enabled:enabling,expectedRevision:version,
     expectedGeneration:o.scope.userContext.context.generation,humanConfirmed:true};
    const confirm=button('Confirm role change',async()=>{
     if(!o.current()||pending||ticket!==generation||!confirm.isConnected)return;
     pending=true;actions.inert=true;review.replaceChildren();
     const session=o.scope.sessionId;
     try{
      const result=await api(base+'/roles',{method:'POST',body:JSON.stringify(terms)});
      if(result.operationId!==terms.operationId||result.revision!==version+1||result.enabled!==enabling||
        result.targetUserId!==terms.targetUserId)throw Error('Unconfirmed role change.');
      notice.textContent='Role changed. Checking current access.';
     }catch(error){
      if(o.current())notice.textContent=error.code==='last_administrator_protected'?'At least one active administrator is required.':
        'The change could not be confirmed. Check the current role list. No repeat request was sent.';
     }finally{
      pending=false;actions.inert=false;
      // Resolve the acknowledged or ambiguous authority generation once.
      // Never replay this change from an error or lost acknowledgment.
      const value=controller.read();
      if(value?.context.authenticatedSessionId===session&&value.context.generation===terms.expectedGeneration)
       await controller.refresh();
     }
    });
    review.replaceChildren(element('p',(enabling?'Give ':'Remove ')+user.username+
     (enabling?' system-wide administration and switching rights?':'’s system-wide administration and switching rights?')+
     ' This affects every Assistant. Reviewed revision '+version+'.'),confirm,
      button('Cancel role change',()=>review.replaceChildren()));
    confirm.focus();
   }));
   actions.append(item);
  }
 };
 const showRoles=button('Check current roles',list);
 section.querySelector('summary').after(showRoles);
 o.listen(section,'toggle',()=>{if(section.open&&o.current())void list().catch(()=>notice.textContent='Could not confirm current roles.');});
 const inputs={};
 for(const [key,title] of [['operation','Operation'],['outcome','Outcome'],['correlationId','Operation ID'],['targetRef','Resource ID'],['after','From local time'],['before','To local time']]){
  const label=element('label',title),input=element('input');input.type=['after','before'].includes(key)?'datetime-local':'search';input.maxLength=128;
  label.append(input);filters.append(label);inputs[key]=input;
 }
 for(const [key,title] of [['actorId','Signed-in account'],['effectiveUserId','Effective account']]){
  const label=element('label',title),input=element('select');input.dataset.searchOnly='';
  input.append(new Option('All accounts',''));label.append(input);filters.append(label);inputs[key]=input;
 }
 const search=async()=>{
  const ticket=++readRevision,params=new URLSearchParams();
  for(const [key,input] of Object.entries(inputs))if(input.value.trim())params.set(key,input.type==='datetime-local'?new Date(input.value).toISOString():input.value.trim());
  records.replaceChildren();logStatus.textContent='Checking events…';
  const value=await api(base+'/audit?'+params);
  if(!o.current()||ticket!==readRevision)return;
  if(value.schemaVersion!=='1.0.0'||!Array.isArray(value.events)||value.events.length>100)throw Error('The event page could not be confirmed.');
  const label=id=>[...inputs.actorId.options].find(option=>option.value===id)?.textContent??id;
  for(const item of value.events){
   const row=element('li');
   row.append(element('strong',item.operation+' · '+item.outcome),
    element('p',label(item.actorId)+' → '+label(item.effectiveUserId)+' · '+new Date(item.occurredAt).toLocaleString()),
    element('p','Generation '+item.generation+' · authority revision '+item.authorityRevision+
      (item.beforeRevision!=null||item.afterRevision!=null?' · resource revision '+(item.beforeRevision??'new')+' → '+(item.afterRevision??'unknown'):'')),
    element('small','Resource '+(item.targetRef??'none')+' · operation '+item.correlationId));
   records.append(row);
  }
  logStatus.textContent=value.events.length?'Latest '+value.events.length+' matching events':'No matching events.';
 };
 filters.append(button('Search events',search));
 o.listen(audit,'toggle',async()=>{
  if(!audit.open||!o.current())return;
  try{
   const {accounts}=await api('/api/auth/v1/accounts');if(!o.current())return;
   for(const input of [inputs.actorId,inputs.effectiveUserId]){
    const selection=input.value;input.replaceChildren(new Option('All accounts',''));
    for(const row of accounts)input.append(new Option(row.username,row.principalId));
    input.value=selection;
   }
   await search();
  }catch{if(o.current())logStatus.textContent='Could not read the administration history.';}
 });
}
