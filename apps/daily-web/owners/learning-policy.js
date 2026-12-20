import {personalDailySessionCurrent,personalDailySessionKey,personalDailySessionExpiryDelay} from './personal-session-policy.js';
const events=['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience'];
const fields=['principalId','sessionId','effectiveUserId','assistantId','profileId','profileRevision','endpointId','endpointRevision','sessionRevision','contextRef','contextGeneration','authorityRevision','epoch'];
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const maximumRevision=2147483647;
const topics=['gardening','astronomy','reading','cooking','music','games','health','sexual','religious','existential'];
const treatments=new Set(['ordinary','invitationRequired','disallowed']);
const revision=value=>integer(value)&&value<=maximumRevision;
const policy=(value,owner)=>{
 const state=value?.state,p=state?.configuration,scope=state?.scope,map=p?.topicPolicies;
 if(value?.schemaVersion!=='1.0.0'||state?.schemaVersion!=='1.0.0'||state?.recordType!=='experienceState'||
  !scope||Object.keys(scope).sort().join(',')!=='assistantId,principalId,relationshipId'||scope.principalId!==owner.principalId||scope.assistantId!==owner.assistantId||scope.relationshipId!==owner.relationship.id||
  !revision(state.revision)||!revision(state.epoch)||p?.recordType!=='configuration'||!revision(p.revision)||!revision(p.processingPolicyRevision)||
  typeof p.enabled!=='boolean'||typeof p.frozen!=='boolean'||p.retention!=='sourceBound'||!map||typeof map!=='object'||Array.isArray(map)||
  Object.keys(map).sort().join(',')!==[...topics].sort().join(',')||Object.values(map).some(value=>!treatments.has(value)))throw Error('Invalid learning policy');
 // Copy only the bounded configuration. Inspection prose, jobs and records do
 // not enter this owner; all ten saved topic treatments keep their exact values.
 return {enabled:p.enabled,frozen:p.frozen,revision:state.revision,configurationRevision:p.revision,epoch:state.epoch,processingPolicyRevision:p.processingPolicyRevision,topicPolicies:Object.freeze({...map})};
};
const sameTopics=(a,b)=>topics.every(topic=>a[topic]===b[topic]);
const key=owner=>JSON.stringify([...fields.map(name=>owner[name]),owner.relationship,personalDailySessionKey(owner.binding.session)]);

// Two existing learning controls only; sibling treatments are preserved.
// Original GET inspection reconciles canonical state; it is not a pure read.
export function installDailyLearningPolicy({anchor,api,capture,isCurrentOwner,authentication:originalAuth,controller:originalController,projection:originalProjection,draftCoordinator,document:doc=globalThis.document,window:win=globalThis.window}){
 const originalRead=originalController?.read,originalReadState=originalController?.readScopeState,originalReadMetadata=originalProjection?.readBindingMetadata;
 let unregister=null;
 let disposed=false,epoch=0,loaded=null,ownerTicket=null,pending=null,expiry=null,phase='unknown',review=null;
 const root=doc.createElement('section'),heading=doc.createElement('h3'),description=doc.createElement('p'),scopeLabel=doc.createElement('p'),status=doc.createElement('p'),check=doc.createElement('button'),label=doc.createElement('label'),enabled=doc.createElement('input'),frozenLabel=doc.createElement('label'),frozen=doc.createElement('input'),apply=doc.createElement('button'),reviewPanel=doc.createElement('div'),reviewText=doc.createElement('p'),confirm=doc.createElement('button'),cancel=doc.createElement('button');
 root.setAttribute('aria-label','Automatic learning policy');heading.textContent='Learning';
 description.textContent='Choose whether this relationship may learn from retained experiences, or pause that learning and its use in conversation. Automatic memory must already be permitted by its own control. Topic treatments and other learning settings stay unchanged.';
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');check.type=apply.type=confirm.type=cancel.type='button';
 check.textContent='Check current learning policy';enabled.type='checkbox';enabled.checked=false;enabled.disabled=true;label.textContent='Allow learning for this relationship';label.append(enabled);frozen.type='checkbox';frozen.checked=false;frozen.disabled=true;frozenLabel.textContent='Freeze learning and its use in conversation';frozenLabel.append(frozen);apply.textContent='Review learning policy change';confirm.textContent='Apply reviewed learning policy';cancel.textContent='Keep editing';reviewPanel.hidden=true;reviewPanel.append(reviewText,confirm,cancel);root.append(heading,description,scopeLabel,status,check,label,frozenLabel,apply,reviewPanel);anchor.append(root);
 const scope=(interactive=false)=>{
  try{
   if(disposed||doc.hidden||!anchor.isConnected||anchor.hidden||doc.documentElement?.dataset.audienceProtected==='true'||interactive&&anchor.closest('[hidden],[inert]'))return null;
   if(originalAuth?.mode!=='local-password'||win.lifestreamAuth!==originalAuth||win.lifestreamUserContext!==originalController||win.lifestreamShellScope!==originalProjection||originalController?.read!==originalRead||originalController?.readScopeState!==originalReadState||originalProjection?.readBindingMetadata!==originalReadMetadata)return null;
   const o=capture(),r=o?.relationship,s=o?.binding?.session;
   if(!o||win.lifestreamAuth!==originalAuth||originalAuth?.session!==s||win.lifestreamUserContext!==originalController||win.lifestreamShellScope!==originalProjection||o.binding?.controller!==originalController||o.projection!==originalProjection||originalController?.read!==originalRead||originalController?.readScopeState!==originalReadState||originalProjection?.readBindingMetadata!==originalReadMetadata||typeof o.binding?.controller?.read!=='function'||typeof o.binding.controller.readScopeState!=='function'||typeof o.projection?.readBindingMetadata!=='function'||o.principalId!==o.effectiveUserId||!s||s.principalId!==o.principalId||s.sessionId!==o.sessionId||!personalDailySessionCurrent(s)||!o.projection||!['principalId','sessionId','assistantId','profileId','endpointId','contextRef'].every(n=>uuid(o[n]))||!['profileRevision','endpointRevision','sessionRevision','contextGeneration','authorityRevision','epoch'].every(n=>integer(o[n]))||!uuid(r?.id)||r.userId!==o.principalId||r.status!=='active'||!integer(r.revision)||isCurrentOwner(o)!==true)return null;
   return o;
  }catch{return null;}
 };
 const ticket=o=>({key:key(o),epoch,controller:o.binding.controller,session:o.binding.session,envelope:o.binding.envelope,projection:o.projection,read:o.binding.controller.read,readState:o.binding.controller.readScopeState,readMetadata:o.projection.readBindingMetadata});
 const same=t=>{
  const o=scope();
  return !!t&&!!o&&t.epoch===epoch&&t.key===key(o)&&t.controller===o.binding.controller&&t.session===o.binding.session&&t.envelope===o.binding.envelope&&t.projection===o.projection&&t.read===o.binding.controller.read&&t.readState===o.binding.controller.readScopeState&&t.readMetadata===o.projection.readBindingMetadata;
 };
 const dirty=()=>!!loaded&&(enabled.checked!==loaded.enabled||frozen.checked!==loaded.frozen||['conflict','outcomeUnknown','saving'].includes(phase));
 const render=()=>{
  const current=scope(),valid=same(ownerTicket),blocked=!!pending||!current;
  scopeLabel.textContent=current?'Scope: your active relationship with the selected Assistant.':'Learning policy is unavailable in this current view.';
  check.disabled=blocked;enabled.disabled=frozen.disabled=blocked||!valid||!loaded;apply.disabled=blocked||!valid||!loaded||enabled.checked===loaded.enabled&&frozen.checked===loaded.frozen||phase!=='loaded'||[loaded?.revision,loaded?.configurationRevision,loaded?.epoch].some(value=>value===maximumRevision);
  confirm.disabled=blocked||!review||!same(review.ticket)||review.enabled!==enabled.checked||review.frozen!==frozen.checked;
  root.setAttribute('aria-busy',String(!!pending));
 };
 const clearReview=()=>{review=null;reviewPanel.hidden=true;reviewText.textContent='';};
 const invalidate=()=>{
  epoch++;const remove=unregister;unregister=null;remove?.();clearTimeout(expiry);expiry=null;pending?.abort.abort();pending=null;loaded=null;ownerTicket=null;phase='unknown';enabled.checked=frozen.checked=false;clearReview();status.textContent='Learning policy has not been checked. Check it explicitly before editing.';if(!disposed)unregister=draftCoordinator.register(draftOwner);render();
 };
 const armExpiry=o=>{clearTimeout(expiry);const delay=personalDailySessionExpiryDelay(o.binding.session);expiry=delay===null?null:setTimeout(invalidate,delay);expiry?.unref?.();};
 const perform=async(o,options)=>{
  const operation={ticket:ticket(o),abort:new AbortController()};pending=operation;armExpiry(o);render();
  let timer;
  try{
   return await Promise.race([Promise.resolve().then(()=>{
    if(pending!==operation||!same(operation.ticket)||!scope(true))throw Error('Retired learning request');
    return api('/api/admin/v1/assistants/'+o.assistantId+'/relationships/'+o.relationship.id+'/experience/v1',{...options,signal:operation.abort.signal});
   }),new Promise((_,reject)=>{timer=setTimeout(()=>{operation.abort.abort();reject(Error('Learning request deadline'));},6000);})]);
  }finally{clearTimeout(timer);if(pending===operation)pending=null;}
 };
 const refresh=async()=>{
  if(pending)return false;
  const o=scope(true);if(!o){if(!scope())invalidate();return false;}
  const t=ticket(o),preserve=dirty(),wanted={enabled:enabled.checked,frozen:frozen.checked},priorPhase=phase;clearReview();status.textContent='Checking current learning policy…';
  try{
   const value=policy(await perform(o,{method:'GET'}),o);
   if(!same(t))return false;
   loaded=value;ownerTicket=t;phase='loaded';enabled.checked=preserve?wanted.enabled:value.enabled;frozen.checked=preserve?wanted.frozen:value.frozen;armExpiry(o);
   status.textContent='Saved learning: '+(value.enabled?(value.frozen?'frozen.':'enabled.'):'off.')+(preserve?' Your local choice is kept. Review it against this current saved policy before applying.':' Settings inspected. Checking may reconcile existing learning state.');return true;
  }catch{
   if(same(t)){phase=preserve&&['conflict','outcomeUnknown','denied'].includes(priorPhase)?priorPhase:'unknown';if(!preserve){loaded=null;ownerTicket=null;enabled.checked=frozen.checked=false;}status.textContent='Learning policy could not be checked. '+(preserve?'Your local choice is kept; do not repeat an unconfirmed change. ':'No policy change was requested. ')+'Check again explicitly.';}
   return false;
  }finally{if(same(t))render();else if(t.epoch===epoch)invalidate();}
 };
 const beginReview=()=>{
  if(pending||!scope(true)||!same(ownerTicket)||!loaded||phase!=='loaded'||[loaded.revision,loaded.configurationRevision,loaded.epoch].some(value=>value===maximumRevision)||enabled.checked===loaded.enabled&&frozen.checked===loaded.frozen){render();return false;}
  review={ticket:ownerTicket,revision:loaded.revision,configurationRevision:loaded.configurationRevision,epoch:loaded.epoch,enabled:enabled.checked,frozen:frozen.checked,topicPolicies:loaded.topicPolicies};
  reviewText.textContent='Any learning policy change cancels unfinished reflection work. '+(review.enabled&&!review.frozen?'Enabling or unfreezing permits existing bounded background reflection and learning use in conversation, under current memory consent and profile limits. ':review.frozen?'Freezing pauses background learning and its use in conversation. ':'Turning learning off prevents background learning and its use in conversation. ')+'This does not delete retained learning, reset preferences, change topic treatments or enable automatic memory.';reviewPanel.hidden=false;render();return true;
 };
 const save=async()=>{
  const r=review;
  if(pending||!r||!scope(true)||!same(r.ticket)||!loaded||phase!=='loaded'||r.revision!==loaded.revision||r.enabled!==enabled.checked||r.frozen!==frozen.checked||r.enabled===loaded.enabled&&r.frozen===loaded.frozen){clearReview();render();return false;}
  const o=scope(true),t=r.ticket;clearReview();phase='saving';status.textContent='Applying the reviewed learning policy…';
  try{
   const value=policy(await perform(o,{method:'POST',body:JSON.stringify({schemaVersion:'1.0.0',operation:'configure',expectedRevision:r.revision,enabled:r.enabled,frozen:r.frozen,retention:'sourceBound',topicPolicies:r.topicPolicies})}),o);
   if(!same(t))return false;
   if(value.enabled!==r.enabled||value.frozen!==r.frozen||value.revision<=r.revision||value.configurationRevision<=r.configurationRevision||value.epoch<=r.epoch||!sameTopics(value.topicPolicies,r.topicPolicies))throw Error('Unconfirmed learning policy');
   loaded=value;ownerTicket=t;phase='loaded';enabled.checked=value.enabled;frozen.checked=value.frozen;armExpiry(o);status.textContent='Saved learning: '+(value.enabled?(value.frozen?'frozen.':'enabled.'):'off.')+' Your change is confirmed.';return true;
  }catch(error){
   if(same(t)){
    phase=error?.status===409?'conflict':error?.status===401||error?.status===403||error?.status===422||error?.status===423?'denied':'outcomeUnknown';
    status.textContent=phase==='conflict'?'The saved learning policy changed. Your local choice is kept. Check current policy explicitly, then review again.':phase==='denied'?'This learning policy change was not accepted. Check current policy explicitly before reviewing again.':'The result of this policy change is unknown. Your local choice is kept. Check current policy explicitly before reviewing again. Do not repeat the request blindly.';
   }
   return false;
  }finally{if(same(t))render();else if(t.epoch===epoch)invalidate();}
 };
 check.onclick=refresh;apply.onclick=beginReview;confirm.onclick=save;cancel.onclick=()=>{clearReview();render();};enabled.onchange=frozen.onchange=()=>{if(!scope(true)||!same(ownerTicket)){invalidate();return;}clearReview();render();};
 const draftOwner={id:'daily-learning-policy',destination:'settings',scope:()=>{const o=scope();return o?key(o):null;},isDirty:()=>same(ownerTicket)&&dirty(),discard:()=>{if(pending)return false;if(loaded){enabled.checked=loaded.enabled;frozen.checked=loaded.frozen;if(['conflict','outcomeUnknown','denied'].includes(phase)){const unconfirmed=phase==='outcomeUnknown';loaded=null;ownerTicket=null;phase='unknown';enabled.checked=frozen.checked=false;status.textContent='Local choice discarded. '+(unconfirmed?'The previous request is still unconfirmed. ':'The saved policy must be checked again. ')+'Check current policy explicitly before editing.';}clearReview();render();}},focus:()=>{if(scope(true))enabled.focus();}};
 for(const name of events)win.addEventListener(name,invalidate);
 const visibility=()=>{if(doc.hidden)invalidate();};doc.addEventListener('visibilitychange',visibility);
 const dispose=()=>{if(disposed)return;disposed=true;invalidate();for(const name of events)win.removeEventListener(name,invalidate);doc.removeEventListener('visibilitychange',visibility);win.removeEventListener('pagehide',dispose);root.remove();};
 win.addEventListener('pagehide',dispose);invalidate();
 return {refresh,invalidate,dispose,refreshControls:render,isDirty:()=>same(ownerTicket)&&dirty(),available:()=>!!scope(true),open({isCurrent=()=>true}={}){if(!isCurrent()||!scope(true))return false;render();root.scrollIntoView({block:'nearest'});check.focus();return isCurrent();}};
}
