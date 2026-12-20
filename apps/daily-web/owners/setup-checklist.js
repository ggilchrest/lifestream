const steps=Object.freeze([
 ['account','Existing account',false,'Review your current account.'],
 ['assistant','Selected Assistant',false,'Keep the accepted Assistant and its current persona.'],
 ['device','Endpoint',false,'Review this endpoint’s current configuration.'],
 ['privacy','Privacy and disclosure',false,'Review the current private-context disclosure.'],
 ['profile','Profile',true,'Review what you choose to share.'],
 ['relationship','Relationship',true,'Review your existing relationship setup.'],
 ['intake','Intake',true,'Review optional intake in its current owner.'],
 ['camera','Camera',true,'Review camera availability and consent separately from capture.'],
 ['voice','Voice',true,'Review configured voice availability.'],
 ['appearance','Appearance',true,'Review the saved appearance.'],
 ['pairing','Connections',true,'Review connection and pairing choices.'],
 ['notifications','Notifications',true,'Review your notification choices.']
].map(([id,label,optional,help])=>Object.freeze({id,label,optional,help})));
const known=new Set(steps.map(step=>step.id));
const factStates=new Set(['complete','completed','missing','unavailable','changed']);
const navigable=new Set(['supported','inherited','limited']);
const text=value=>typeof value==='string'&&value.length>0&&value.length<=256;

// Presentation only. scope() must read an admitted current owner; readFacts()
// supplies checked metadata, never profiles, credentials, consent or authority.
export function installDailySetupChecklist({anchor,scope,readFacts,resolveDestination=()=>null,document:doc=globalThis.document,window:win=globalThis.window}){
 let disposed=false,version=0,sequence=0,navigationSequence=0,busy=false,navigating=false,checked=false;
 let facts=new Map(),skips=new Map(),status='Check current setup to resume.';
 const scopeKey=()=>{
  try{
   const s=scope(),c=s?.userContext?.context;
   if(disposed||doc.hidden||doc.documentElement.dataset.audienceProtected==='true'||!text(s?.principalId)||!text(s.sessionId)||!text(s.userContext?.contextRef)||!c||c.actorId!==s.principalId||c.authenticatedSessionId!==s.sessionId||!text(c.effectiveUserId)||![c.generation,c.authorityRevision].every(n=>Number.isSafeInteger(n)&&n>=0))return null;
   return JSON.stringify([s.principalId,s.sessionId,c.effectiveUserId,s.userContext.contextRef,c.generation,c.authorityRevision,s.assistantId??null,s.profileId??null,s.profileRevision??null,s.relationshipId??null,s.endpointRef??null,s.endpointRevision??null,s.contextGeneration??null,s.scopeFence??null]);
  }catch{return null;}
 };
 let key=scopeKey();
 const stateFor=id=>facts.get(id)?.state??'unavailable';
 const basisFor=id=>facts.get(id)?.basis??null;
 const current=ticket=>!disposed&&ticket.key!==null&&key===ticket.key&&scopeKey()===ticket.key&&version===ticket.version;
 const owner=id=>{try{const value=key!==null&&key===scopeKey()?resolveDestination(id):null;return value&&navigable.has(value.state)&&typeof value.open==='function'?value:null;}catch{return null;}};
 const state=()=>({checked,busy,navigating,scoped:key!==null,status,steps:steps.map(step=>({id:step.id,optional:step.optional,state:stateFor(step.id),skipped:skips.has(step.id)}))});
 const root=doc.createElement('section');root.setAttribute('aria-label','Setup checklist');
 const heading=doc.createElement('h3');heading.textContent='Setup progress';
 const scopeHeader=doc.createElement('p');scopeHeader.dataset.setupScope='';
 const explanation=doc.createElement('p');explanation.textContent='Resume missing or changed setup. Skips apply to reminders in this current scope; consent and activation stay in their existing settings.';
 const summary=doc.createElement('p'),message=doc.createElement('p');message.setAttribute('role','status');message.setAttribute('aria-live','polite');
 const refreshButton=doc.createElement('button');refreshButton.type='button';refreshButton.textContent='Check current setup';
 const requiredList=doc.createElement('ol');requiredList.setAttribute('aria-label','Current setup');
 const optionalHeading=doc.createElement('h4');optionalHeading.textContent='Optional setup';
 const optionalList=doc.createElement('ul');optionalList.setAttribute('aria-label','Optional setup');
 const completed=doc.createElement('details'),completedSummary=doc.createElement('summary'),completedList=doc.createElement('ul');completed.append(completedSummary,completedList);
 const conversation=doc.createElement('button');conversation.type='button';conversation.textContent='Return to conversation';
 const conversationStatus=doc.createElement('p');
 root.append(heading,scopeHeader,explanation,summary,refreshButton,message,requiredList,optionalHeading,optionalList,completed,conversation,conversationStatus);anchor.append(root);
 let buttons=new Map();
 const makeButton=(label,action)=>{const node=doc.createElement('button');node.type='button';node.textContent=label;node.onclick=action;return node;};
 const clear=(preserveReminders=false)=>{if(disposed)return;const next=scopeKey();version++;sequence++;navigationSequence++;busy=false;navigating=false;checked=false;facts.clear();if(!preserveReminders||key===null||next!==key)skips.clear();key=next;status='Setup scope changed. Check current setup again.';render();};
 const retire=()=>clear();
 const sync=()=>{if(!disposed&&scopeKey()!==key)retire();};
 const navigate=async id=>{
  sync();const destination=owner(id);if(!destination||navigating)return false;
  const ticket={key,version,sequence:++navigationSequence},basis=id==='conversation'?null:basisFor(id);
  const isCurrent=()=>current(ticket)&&ticket.sequence===navigationSequence&&!!owner(id)&&(id==='conversation'||basisFor(id)===basis);
  if(!isCurrent())return false;navigating=true;render();
  try{const result=await destination.open({stepId:id,isCurrent});return result!==false&&isCurrent();}
  catch{if(isCurrent())status='This setup destination is unavailable. Your settings were not changed.';return false;}
  finally{if(current(ticket)&&ticket.sequence===navigationSequence){navigating=false;render();}else sync();}
 };
 const reminder=(id,skip)=>{
  sync();const definition=steps.find(step=>step.id===id);
  if(!key||!checked||busy||navigating||!definition?.optional||stateFor(id)==='completed')return false;
  if(skip)skips.set(id,basisFor(id));else skips.delete(id);
  status=definition.label+(skip?' skipped for now. You can resume this reminder.':' reminder resumed. Review it when you choose.');render();
  (skip?buttons.get(id)?.resume:buttons.get(id)?.review??buttons.get(id)?.skip)?.focus();return true;
 };
 function render(){
  let selection=null;try{if(key!==null&&key===scopeKey())selection=scope();}catch{}
  const effective=selection?.userContext;
  scopeHeader.textContent=!selection?'Setup scope is protected or unavailable.':effective?.impersonating?'Acting as '+(effective.effectiveUser?.username??'the active account')+' · real administrator: '+(effective.actor?.username??'the authenticated actor'):'Current authenticated account'+(selection.assistantId?' · selected Assistant':' · no Assistant selected')+(selection.endpointRef?' · current endpoint':' · endpoint not checked');
  const counts={completed:0,missing:0,changed:0,unavailable:0};for(const step of steps)counts[stateFor(step.id)]++;
  root.setAttribute('aria-busy',String(busy||navigating));summary.textContent=`${counts.completed} completed · ${counts.missing} missing · ${counts.changed} changed · ${counts.unavailable} unavailable`;
  message.textContent=status;refreshButton.disabled=!key||busy||navigating;
  requiredList.replaceChildren();optionalList.replaceChildren();completedList.replaceChildren();buttons=new Map();
  for(const step of steps){
   const row=doc.createElement('li');row.dataset.setupStep=step.id;row.dataset.setupState=stateFor(step.id);
   const label=doc.createElement('strong'),description=doc.createElement('p'),availability=doc.createElement('p');label.textContent=step.label;description.textContent=step.help;
   const value=stateFor(step.id);availability.textContent=value[0].toUpperCase()+value.slice(1)+(step.optional?' · Optional':'')+(skips.has(step.id)?' · Skipped for now':'');row.append(label,description,availability);
   const actions={};
   if(value==='completed'){completedList.append(row);continue;}
   if(checked&&!skips.has(step.id)&&owner(step.id)){
    actions.review=makeButton('Review '+step.label,()=>navigate(step.id));actions.review.disabled=busy||navigating;row.append(actions.review);
   }else if(!owner(step.id)){const unavailable=doc.createElement('p');unavailable.textContent='This setup view is unavailable here.';row.append(unavailable);}
   if(step.optional&&checked&&key){
    if(skips.has(step.id)){actions.resume=makeButton('Resume '+step.label+' reminder',()=>reminder(step.id,false));actions.resume.disabled=busy||navigating;row.append(actions.resume);}
    else{actions.skip=makeButton('Skip '+step.label+' for now',()=>reminder(step.id,true));actions.skip.disabled=busy||navigating;row.append(actions.skip);}
   }
   buttons.set(step.id,actions);(step.optional?optionalList:requiredList).append(row);
  }
  completedSummary.textContent='Completed setup ('+counts.completed+')';completed.hidden=counts.completed===0;
  optionalHeading.hidden=optionalList.children.length===0;optionalList.hidden=optionalList.children.length===0;
  conversation.disabled=navigating||!owner('conversation');conversationStatus.textContent=owner('conversation')?'Optional setup can wait. Return to your current conversation when you choose.':'Conversation navigation is unavailable in this setup scope.';
 }
 const refresh=async()=>{
  sync();if(disposed||!key)return false;
  const ticket={key,version,sequence:++sequence};busy=true;checked=false;facts.clear();status='Checking current setup…';render();
  const isCurrent=()=>current(ticket)&&ticket.sequence===sequence;
  try{
   const result=await readFacts({scopeKey:ticket.key,isCurrent});if(!isCurrent())return false;
   if(result?.scopeKey!==ticket.key||!Array.isArray(result.facts)||result.facts.length>32)throw Error('Setup facts unavailable');
   const next=new Map();for(const fact of result.facts){
    if(!known.has(fact?.id))continue;
    if(next.has(fact.id)||!factStates.has(fact.state)||typeof fact.basis!=='string'||!fact.basis.length||fact.basis.length>4096)throw Error('Setup fact unavailable');
    next.set(fact.id,{state:fact.state==='complete'?'completed':fact.state,basis:fact.basis});
   }
   facts=next;checked=true;for(const [id,basis] of skips)if(basis!==basisFor(id)||stateFor(id)==='completed')skips.delete(id);
   status='Current setup checked. Completed choices stay with their existing owners.';return true;
  }catch{if(isCurrent()){facts.clear();status='Current setup could not be checked. Available conversation navigation remains separate.';}return false;}
  finally{if(isCurrent()){busy=false;render();}else sync();}
 };
 refreshButton.onclick=refresh;conversation.onclick=()=>navigate('conversation');
 const events=['lifestream-auth','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience','lifestream-effective-subject','lifestream-user-context'];
 for(const name of events)win.addEventListener(name,retire);
 const metadataChanged=()=>clear(true);for(const name of ['lifestream-setup-facts','lifestream-setup-destinations'])win.addEventListener(name,metadataChanged);
 const visibility=()=>{if(doc.hidden)retire();else{sync();render();}};doc.addEventListener('visibilitychange',visibility);
 const dispose=()=>{if(disposed)return;disposed=true;version++;sequence++;navigationSequence++;key=null;checked=false;busy=false;navigating=false;facts.clear();skips.clear();for(const name of events)win.removeEventListener(name,retire);for(const name of ['lifestream-setup-facts','lifestream-setup-destinations'])win.removeEventListener(name,metadataChanged);doc.removeEventListener('visibilitychange',visibility);win.removeEventListener('pagehide',dispose);root.remove();};
 win.addEventListener('pagehide',dispose);render();
 return {refresh,invalidate:retire,dispose,snapshot(){sync();return state();},skip:id=>reminder(id,true),resume:id=>reminder(id,false)};
}
