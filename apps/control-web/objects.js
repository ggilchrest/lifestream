import {node,actions,button,stack,field,smallInput,numeric,time,title,reviewPanel,searchResult} from './object-actions.js';

export function openObjectPanel({holder,context,api,active}){
 if(!document.getElementById('item-assistance-css')){
  const css=node('link');css.id='item-assistance-css';css.href='/control/objects.css';css.rel='stylesheet';
  document.head.append(css);
 }
 holder.dataset.objectPanel='';
 const lifetime=new AbortController();
 const listen=(target,event,fn)=>target.addEventListener(event,fn,{signal:lifetime.signal});
 const owner=window.lifestreamAuth?.session;
 const selected=context();
 let account='Signed-in account';
 const signature=()=>{
  const user=window.lifestreamAuth?.session,choice=context();
  return JSON.stringify([user?.principalId,user?.sessionId,choice?.assistantId,choice?.relationship?.relationshipId,
    choice?.relationship?.revision,choice?.profileId,window.lifestreamUserContext?.read()?.contextRef]);
 };
 const key=signature();
 let current,siteRef,operation,request,frame,review,attempt,expiry,poll,watch,draft=null,sequence=0;
 const controls=node('div',undefined,'item-content');
 const notice=node('p',undefined,'item-notice');notice.setAttribute('role','status');
 const header=node('div',undefined,'item-top');
 const tabs=actions();
 const stage=stack();
 const valid=()=>!lifetime.signal.aborted&&active()&&signature()===key&&!document.hidden&&
  document.documentElement.dataset.audienceProtected!=='true';
 const route=()=>'/api/runtime/v1/objects?'+new URLSearchParams({assistantId:selected.assistantId,
   relationshipId:selected.relationship.relationshipId,...(siteRef?{siteRef}:{})});
 const send=(body,signal)=>api(route(),{signal,cache:'no-store',
  ...(body?{method:'POST',body:JSON.stringify(body)}:{})});
 function dispose(){
  if(lifetime.signal.aborted)return;
  const same=signature()===key;
  const original=attempt,held=frame,waiting=review;
  lifetime.abort();sequence++;request?.abort();
  clearTimeout(expiry);clearTimeout(poll);clearInterval(watch);
  removals.disconnect();
  // Only the original authenticated session may request cleanup. The
  // producer also expires unclaimed frames and enforces a hard deadline.
  if(same&&selected?.relationship?.relationshipId){
   if(original)void send({operation:'cancel',actionRef:original},AbortSignal.timeout(2000)).catch(()=>{});
   if(held)void send({operation:'release',mediaRef:held.mediaRef},AbortSignal.timeout(2000)).catch(()=>{});
   if(waiting)void send({...waiting,operation:'decline'},AbortSignal.timeout(2000)).catch(()=>{});
  }
  for(const control of holder.querySelectorAll('input'))control.value='';
  current=frame=review=attempt=operation=draft=null;
  holder.replaceChildren(node('p','Item details hidden. Open the item controls again in a private session.'));
 }
 const removals=new MutationObserver(()=>{if(!holder.isConnected||!active())dispose();});
 removals.observe(document.body,{childList:true,subtree:true});
 for(const event of ['blur','pagehide','lifestream-user-context','lifestream-effective-subject',
  'lifestream-session-context','lifestream-audience'])listen(window,event,dispose);
 for(const event of ['hashchange','lifestream-navigation','lifestream-assistant','lifestream-relationship','lifestream-auth'])
  listen(window,event,()=>{if(!valid())dispose();});
 listen(document,'visibilitychange',()=>{if(document.hidden)dispose();});
 watch=setInterval(()=>{if(!valid())dispose();},500);
 if(!owner||!selected?.relationship?.relationshipId||!valid()){
  holder.replaceChildren(node('p','Select an Assistant and a relationship on a private screen.'));
  return {dispose};
 }
 const supported=name=>current.permitted.includes(name);
 const release=()=>{
  if(frame){
   void send({operation:'release',mediaRef:frame.mediaRef},AbortSignal.timeout(2000)).catch(()=>{});
   frame=null;
  }
 };
 function show(...children){
  clearTimeout(expiry);stage.replaceChildren(...children);
 }
 function status(text){notice.textContent=text;}
 function block(value){
  for(const button of tabs.querySelectorAll('button'))button.disabled=value;
  const site=header.querySelector('select');if(site)site.disabled=value;
 }
 async function run(body,done,feedback='Checking current access…'){
  if(!valid()){dispose();return;}
  clearTimeout(poll);request?.abort();
  const controller=request=new AbortController(),ticket=++sequence;
  const signal=AbortSignal.any([controller.signal,lifetime.signal,AbortSignal.timeout(12000)]);
  stage.setAttribute('aria-busy','true');status(feedback);
  const same=()=>ticket===sequence&&valid();
  try{
   const result=await send(body,signal);
   if(same()){status('');done(result);}
  }catch(error){
   if(!same())return;
   if([401,403].includes(error.status)){dispose();return;}
   const uncertain=attempt;
   status(uncertain?'The result is unconfirmed. Check the original action before continuing.':
      error.status===409?'The selection changed. Refresh to review the current choices.':
      error.status===422?'Check the selection and try again.':
      'Item assistance is unavailable. Check the selected PWCE connection.');
   if(uncertain)show(actions(button('Check original result',()=>check(uncertain)),
     button('Stop',()=>check(uncertain,'cancel'))));
   else{block(false);show(button('Refresh',load));}
  }finally{
   if(ticket===sequence){stage.removeAttribute('aria-busy');request=null;}
  }
 }
 function tab(name){
  release();draft=null;operation=null;attempt=null;review=null;clearTimeout(poll);
  if(request){sequence++;request.abort();request=null;stage.removeAttribute('aria-busy');}
  for(const control of tabs.children)control.setAttribute('aria-pressed',String(control.textContent===name));
  block(false);status('');
  if(name==='Find an item')return lookupForm();
  if(name==='Recent actions')return history();
  remember(name==='Identify an item');
 }
 function showHome(){
  tabs.replaceChildren();
  const add=name=>tabs.append(button(name,()=>tab(name)));
  if(supported('item.lookup'))add('Find an item');
  if(supported('world.enrollItem'))add('Remember an item');
  if(supported('vision.identifySubject')&&supported('camera.captureFrame'))add('Identify an item');
  add('Recent actions');tab(tabs.firstChild.textContent);
 }
 function load(){
  release();draft=null;clearTimeout(expiry);review=null;attempt=null;operation=null;
  tabs.replaceChildren();header.replaceChildren();show();
  return run(undefined,result=>{
   current=result;siteRef=result.siteRef;account=result.accountName||'Signed-in account';
   const select=node('select');
   for(const site of current.sites)select.append(new Option(site,site,false,site===siteRef));
   select.onchange=()=>{release();siteRef=select.value;load();};
   const ownerLabel=node('p',(result.replay?'Simulation · ':'')+account+' · '+(selected.displayName||'Assistant'),'item-owner');
   header.append(ownerLabel,field('Site',select),button('Hide items',dispose));
   showHome();
  });
 }
 function history(){
  if(!current.history.length){show(node('p','No reviewed actions for this session.'),button('Refresh',load));return;}
  const entries=current.history.map(item=>{
   const ready=['submitted','running','outcomeUnknown'].includes(item.state);
   const row=stack(node('strong',title[item.capability][0]),
    node('p',item.state==='outcomeUnknown'?'Result unconfirmed':item.state));
   if(ready)row.append(button('Check original result',()=>check(item.actionRef)));
   if(item.association==='pending')row.append(retryLink(item.actionRef));
   return row;
  });
  show(button('Refresh',load),...entries);
 }
 function retryLink(actionRef){
  const input=smallInput(240);
  return stack(node('p','The item is saved. Re-enter the exact description to retry the personal memory link.'),
    field('Reviewed description',input),button('Retry memory link',()=>{
     if(input.value.trim())run({operation:'associate',actionRef,meaning:input.value.trim()},present);
    }));
 }
 function check(actionRef,op='status'){
  attempt=actionRef;
  void run({operation:op,actionRef},present,op==='cancel'?'Stopping acquisition…':'Checking the original result…');
 }
 function reviewAction(effect,meaning,back){
  operation={effect,meaning,back};
  block(true);
  const actionRef=crypto.randomUUID();
  show(button('Back',()=>{request?.abort();sequence++;block(false);back();}));
  void run({operation:'propose',actionRef,effect,meaning},data=>{
   if(data.state==='clarify'){
    block(false);
    return clarify(data.choices,effect,meaning,back);
   }
   const {review:plan,action}=data;
   review={actionRef,expectedRevision:action.revision,requestDigest:plan.requestDigest};
   const decline=()=>{
    const body={...review,operation:'decline'};review=null;
    void run(body,()=>{block(false);release();back();status('Declined. No action was started.');});
   };
   const approve=()=>{
    if(!review||until<=Date.now()){expired();return;}
    const body={...review,operation:'approve',meaning};review=null;
    attempt=actionRef;
    show(button('Stop',()=>check(actionRef,'cancel')));
    void run(body,present,'Submitting the reviewed action…');
   };
   const panel=reviewPanel({siteRef,account,review:plan,approve,decline,meaning});
   show(panel);panel.focus();
   const expired=()=>{if(!review)return;review=null;release();block(false);back();status('Review expired. No action started.');};
   const until=Math.min(Date.parse(plan.expiresAt),frame?Date.parse(frame.expiresAt):Infinity);
   expiry=setTimeout(expired,Math.max(0,until-Date.now()));
  },'Preparing the exact review…');
 }
 function present(data){
  if(!valid())return;
  const {action,result}=data;
  if(!current.history.some(item=>item.actionRef===action.actionRef))current.history.unshift(action);
  else current.history=current.history.map(item=>item.actionRef===action.actionRef?action:item);
  const name=title[action.capability][0];
  if(['running','submitted'].includes(action.state)){
   block(true);attempt=action.actionRef;
   const progress=data.progress??{sources:0,frames:0};
   status(name+' in progress. '+progress.sources+(progress.sources===1?' source, ':' sources, ')+progress.frames+(progress.frames===1?' frame.':' frames.'));
   show(button('Stop',()=>check(attempt,'cancel')));
   poll=setTimeout(()=>check(attempt),500);
   return;
  }
  if(action.state==='outcomeUnknown'){
   block(true);attempt=action.actionRef;
   status('Result unconfirmed. Check this action before trying again.');
   show(actions(button('Check original result',()=>check(action.actionRef)),button('Stop',()=>check(action.actionRef,'cancel'))));
   return;
  }
  attempt=null;block(false);
  if(action.state!=='completed'){
   release();
   const explanation=action.state==='cancelled'?'Stopped. No more frames will be requested.':
    action.state==='timedOut'?'The approved time expired.':'The selected source or operation is unavailable.';
   status(explanation);
   const detail=stack();
   if(result?.outcome)searchResult(detail,result);
   show(detail,button('Refresh',load));
   return;
  }
  if(result?.mediaRef){
   frame=result;showFrame();
   return;
  }
  frame=null;
  const card=stack();
  if(result?.item){
   card.append(node('h4','Item saved in '+result.item.siteRef),
     node('p',result.item.label+' · revision '+result.item.revision));
   if(action.association==='pending'&&operation?.meaning){
    const meaning=operation.meaning;operation=null;
    void run({operation:'associate',actionRef:action.actionRef,meaning},present,'Saving the reviewed description…');
    return;
   }
   if(action.association==='pending')card.append(retryLink(action.actionRef));
   else card.append(node('p',action.association==='saved'?'Personal memory saved.':'No personal memory was added.'));
  }else searchResult(card,result);
  draft=null;operation=null;
  show(card,button('Done',load));
 }
 const use=()=>({classification:'private',recipientRef:current.recipientRef,retention:'ephemeral'});
 function enroll(basis,choice=null,distinct=false){
  reviewAction({capability:'world.enrollItem',parameters:{basis,label:draft.label,
   expectedRevision:choice?.revision??0,itemRef:choice?.itemRef??null,createDistinct:distinct}},
   draft.meaning,()=>remember(false));
 }
 function clarify(choices,effect,meaning,back){
  const panel=stack(node('h4','Which item did you mean?'),
   node('p','These look similar. Choose one to update, or create a separate item.'));
  for(const choice of choices)panel.append(button(choice.label+' · revision '+choice.revision+' · '+choice.itemRef.slice(-6),
   ()=>enroll(effect.parameters.basis,choice)));
  panel.append(actions(button('Create separate item',()=>enroll(effect.parameters.basis,null,true)),button('Back',back)));
  show(panel);
 }
 function showFrame(){
  const record=frame;
  if(!record)return;
  const identification=record.purpose==='identification';
  const back=()=>{release();remember(identification);};
  const next=()=>{
   const basis={mediaRef:record.mediaRef,purpose:record.purpose,use:use()};
   if(identification)reviewAction({capability:'vision.identifySubject',parameters:basis},undefined,back);
   else enroll(basis);
  };
  const label=identification?'Review identification':'Review enrollment';
  show(node('h4','Temporary frame ready'),
   node('p',record.sourceRef+' · '+record.spaceRef+' · expires '+time(record.expiresAt)),
   node('p',identification?'You can ask the selected local provider to compare this frame with known items.':
    'Review the item and its meaning before saving.'),
   actions(button('Discard frame',()=>{back();status('Frame discarded.');}),button(label,next,'item-primary')));
  expiry=setTimeout(()=>{if(frame===record){back();status('The frame expired. Request another frame to continue.');}},
   Math.max(0,Date.parse(record.expiresAt)-Date.now()));
 }
 function remember(identification=false){
  const itemName=smallInput(80,draft?.label),meaning=smallInput(240,draft?.meaning);
  const content=stack();
  if(!identification){
   content.append(field('Item name',itemName));
   if(current.memoryEnabled)content.append(field('Personal description (optional)',meaning),
    node('p','Only the description goes into your relationship memory. Leave it blank to save the physical item alone.','item-subtle'));
   else content.append(node('p','Personal memory is off. The item can still be saved in PWCE.','item-subtle'));
  }
  const rememberValues=()=>{
   draft={label:itemName.value.trim(),meaning:current.memoryEnabled?meaning.value.trim()||undefined:undefined};
   if(!identification&&!draft.label){status('Give this item a name.');itemName.focus();return false;}
   return true;
  };
  if(supported('camera.captureFrame')){
   const select=node('select');
   for(const s of current.sources.filter(source=>source.siteRef===siteRef)){
    const option=new Option(s.spaceRef+' · '+s.sourceRef+(s.status==='available'?'':' · '+s.status),s.sourceRef);
    option.disabled=s.status!=='available';select.append(option);
   }
   const start=button('Review one frame',()=>{
    const source=current.sources.find(s=>s.sourceRef===select.value&&s.siteRef===siteRef&&s.status==='available');
    if(!source||!rememberValues())return;
    const {sourceRef,spaceRef,resourceRef,sourceRevision,topologyRevision}=source;
    reviewAction({capability:'camera.captureFrame',parameters:{sourceRef,spaceRef,
      lease:{resourceRef,sourceRevision,topologyRevision},durationMs:3000,frameBudget:1,
      purpose:identification?'identification':'enrollment',use:use()}},undefined,()=>remember(identification));
   },'item-primary');
   start.disabled=![...select.options].some(row=>!row.disabled);
   if(!select.value||select.selectedOptions[0]?.disabled)select.selectedIndex=[...select.options].findIndex(row=>!row.disabled);
   if(start.disabled)content.append(node('p','No approved camera is available. Check the site or refresh.'));
   else content.append(field('Camera',select),node('p','A review starts no camera. You can decline before capture.','item-subtle'),start);
  }
  if(!identification){
   const other=node('details'),reference=smallInput(128);
   other.append(node('summary','Use an existing sighting'),field('PWCE evidence reference',reference),
    button('Review enrollment',()=>{
     if(rememberValues()&&reference.value.trim())enroll({evidenceRef:reference.value.trim()});
    }));
   content.append(other);
  }
  show(content);
 }
 function lookupForm(phrase=''){
  const input=smallInput(240,phrase);
  input.placeholder='e.g. the tool from my workshop';
  const form=node('form');
  const submit=node('button','Look up','item-primary');submit.type='submit';
  form.append(field('Item or description',input),node('p','Check saved sightings only. This does not open a camera.','item-subtle'),submit);
  form.onsubmit=event=>{
   event.preventDefault();
   if(!input.value.trim()){input.focus();status('Enter an item name or saved description.');return;}
   lookup(input.value.trim());
  };
  show(form);
 }
 function lookup(phrase,itemRef){
  const again=()=>lookupForm(phrase);
  void run({operation:'lookup',phrase,itemRef,maxAgeMs:30000},response=>{
   const {state,choices,choice,location}=response;
   if(state==='clarify'){
    const card=stack(node('h4','Which item did you mean?'));
    for(const possible of choices)card.append(button(possible.label+' · '+possible.siteRef+' · '+possible.itemRef.slice(-6),
     ()=>lookup(phrase,possible.itemRef)));
    show(card,button('Back',again));return;
   }
   if(!location){
    show(node('p',state==='narrow'?'Several items match. Use a more specific description.':'No accessible item matches that description.'),
     button('Try another description',again));return;
   }
   const answer=node('p',location.description);
   const details=stack(node('h4',choice.label),answer);
   for(const item of location.sightings)details.append(node('p',
    [item.spaceRef,item.sourceRef,time(item.occurredAt),item.uncertainty].join(' · '),'item-subtle'));
   for(const note of location.limitations)details.append(node('p',note,'item-subtle'));
   const offer=actions(button('Another lookup',again));
   if(supported('world.searchForObject'))offer.append(button('Search now',()=>searchForm(choice,again),'item-primary'));
   show(details,offer);
   if(location.state==='current')expiry=setTimeout(()=>{
    answer.textContent='Last seen in '+location.sightings[0].spaceRef+' at '+time(location.sightings[0].occurredAt)+'. Refresh to check again.';
   },Math.max(0,Date.parse(location.validUntil)-Date.now()));
  },'Checking saved sightings…');
 }
 function searchForm(choice,back){
  const selectable=current.sources.map(source=>{
   const box=node('input');box.type='checkbox';
   return {source,box,label:field(source.siteRef+' · '+source.spaceRef+' · '+source.sourceRef+' ('+source.status+')',box)};
  });
  const duration=numeric(1,20,5),frames=numeric(1,24,2);
  const buttonReview=button('Review search',()=>{
   const selected=selectable.filter(r=>r.box.checked).map(r=>r.source);
   if(!selected.length||selected.length>8){status('Choose one to eight sources.');return;}
   if(!duration.value||!frames.value||!duration.reportValidity()||!frames.reportValidity())return;
   const unique=key=>[...new Set(selected.map(source=>source[key]))];
   const parameters={itemRef:choice.itemRef,revision:choice.revision,siteRefs:unique('siteRef'),spaceRefs:unique('spaceRef'),
    sourceRefs:unique('sourceRef'),maxAgeMs:3000,durationMs:Number(duration.value)*1000,
    sourceBudget:selected.length,frameBudget:Number(frames.value),use:use()};
   reviewAction({capability:'world.searchForObject',parameters},undefined,back);
  },'item-primary');
  const choices=node('fieldset');choices.append(node('legend','Places and sources'),...selectable.map(s=>s.label));
  show(node('h4','Search for '+choice.label),choices,actions(field('Seconds',duration),field('Maximum frames',frames)),
   actions(button('Back',back),buttonReview));
 }
 controls.append(header,tabs,notice,stage);
 holder.replaceChildren(controls);
 void load();
 return {dispose};
}
