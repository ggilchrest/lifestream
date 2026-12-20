import {personalDailySessionCurrent,personalDailySessionKey,personalDailySessionExpiryDelay} from './personal-session-policy.js';
const events=['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience'];
const fields=['principalId','sessionId','effectiveUserId','assistantId','profileId','profileRevision','endpointId','endpointRevision','sessionRevision','contextRef','contextGeneration','authorityRevision','epoch'];
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const policy=value=>{
 const p=value?.policy;
 if(typeof p?.enabled!=='boolean'||!integer(p.revision))throw Error('Invalid memory policy');
 return {enabled:p.enabled,revision:p.revision};
};
const key=owner=>JSON.stringify([...fields.map(name=>owner[name]),owner.relationship,personalDailySessionKey(owner.binding.session)]);

// This owner edits only the existing enabled policy. Inspection payloads can
// contain jobs and visual records; none of those objects are retained here.
export function installDailyMemoryPolicy({anchor,api,capture,isCurrentOwner,authentication:originalAuth,controller:originalController,projection:originalProjection,draftCoordinator,document:doc=globalThis.document,window:win=globalThis.window}){
 const originalRead=originalController?.read,originalReadState=originalController?.readScopeState,originalReadMetadata=originalProjection?.readBindingMetadata;
 let unregister=null;
 let disposed=false,epoch=0,loaded=null,ownerTicket=null,pending=null,expiry=null,phase='unknown',review=null;
 const root=doc.createElement('section'),heading=doc.createElement('h3'),description=doc.createElement('p'),scopeLabel=doc.createElement('p'),status=doc.createElement('p'),check=doc.createElement('button'),label=doc.createElement('label'),enabled=doc.createElement('input'),apply=doc.createElement('button'),reviewPanel=doc.createElement('div'),reviewText=doc.createElement('p'),confirm=doc.createElement('button'),cancel=doc.createElement('button');
 root.setAttribute('aria-label','Automatic memory policy');heading.textContent='Automatic memory';
 description.textContent='Allow eligible conversations to contribute to this relationship’s automatic memory. This is separate from saving chat text. Existing memory admission, privacy and forgetting rules still apply.';
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');check.type=apply.type=confirm.type=cancel.type='button';
 check.textContent='Check current memory policy';enabled.type='checkbox';enabled.checked=false;enabled.disabled=true;label.textContent='Allow automatic memory for this relationship';label.append(enabled);apply.textContent='Review memory policy change';confirm.textContent='Apply reviewed memory policy';cancel.textContent='Keep editing';reviewPanel.hidden=true;reviewPanel.append(reviewText,confirm,cancel);root.append(heading,description,scopeLabel,status,check,label,apply,reviewPanel);anchor.append(root);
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
 const dirty=()=>!!loaded&&(enabled.checked!==loaded.enabled||['conflict','outcomeUnknown','saving'].includes(phase));
 const render=()=>{
  const current=scope(),valid=same(ownerTicket),blocked=!!pending||!current;
  scopeLabel.textContent=current?'Scope: your active relationship with the selected Assistant.':'Memory policy is unavailable in this current view.';
  check.disabled=blocked;enabled.disabled=blocked||!valid||!loaded;apply.disabled=blocked||!valid||!loaded||enabled.checked===loaded.enabled||phase!=='loaded'||loaded.revision===Number.MAX_SAFE_INTEGER;
  confirm.disabled=blocked||!review||!same(review.ticket)||review.enabled!==enabled.checked;
  root.setAttribute('aria-busy',String(!!pending));
 };
 const clearReview=()=>{review=null;reviewPanel.hidden=true;reviewText.textContent='';};
 const invalidate=()=>{
  epoch++;const remove=unregister;unregister=null;remove?.();clearTimeout(expiry);expiry=null;pending?.abort.abort();pending=null;loaded=null;ownerTicket=null;phase='unknown';enabled.checked=false;clearReview();status.textContent='Memory policy has not been checked. Check it explicitly before editing.';if(!disposed)unregister=draftCoordinator.register(draftOwner);render();
 };
 const armExpiry=o=>{clearTimeout(expiry);const delay=personalDailySessionExpiryDelay(o.binding.session);expiry=delay===null?null:setTimeout(invalidate,delay);expiry?.unref?.();};
 const perform=async(o,options)=>{
  const operation={ticket:ticket(o),abort:new AbortController()};pending=operation;armExpiry(o);render();
  let timer;
  try{
   return await Promise.race([Promise.resolve().then(()=>{
    if(pending!==operation||!same(operation.ticket)||!scope(true))throw Error('Retired memory request');
    return api('/api/runtime/v1/memory'+(options.method==='GET'?'?'+new URLSearchParams({assistantId:o.assistantId,relationshipId:o.relationship.id}):''),{...options,signal:operation.abort.signal});
   }),new Promise((_,reject)=>{timer=setTimeout(()=>{operation.abort.abort();reject(Error('Memory request deadline'));},6000);})]);
  }finally{clearTimeout(timer);if(pending===operation)pending=null;}
 };
 const refresh=async()=>{
  if(pending)return false;
  const o=scope(true);if(!o){if(!scope())invalidate();return false;}
  const t=ticket(o),preserve=dirty(),wanted=enabled.checked,priorPhase=phase;clearReview();status.textContent='Checking current memory policy…';
  try{
   const value=policy(await perform(o,{method:'GET'}));
   if(!same(t))return false;
   loaded=value;ownerTicket=t;phase='loaded';enabled.checked=preserve?wanted:value.enabled;armExpiry(o);
   status.textContent='Saved automatic memory: '+(value.enabled?'on.':'off.')+(preserve?' Your local choice is kept. Review it against this current saved policy before applying.':' No change has been made.');return true;
  }catch{
   if(same(t)){phase=preserve&&['conflict','outcomeUnknown','denied'].includes(priorPhase)?priorPhase:'unknown';if(!preserve){loaded=null;ownerTicket=null;enabled.checked=false;}status.textContent='Memory policy could not be checked. '+(preserve?'Your local choice is kept; do not repeat an unconfirmed change. ':'No change was made by this read. ')+'Check again explicitly.';}
   return false;
  }finally{if(same(t))render();else if(t.epoch===epoch)invalidate();}
 };
 const beginReview=()=>{
  if(pending||!scope(true)||!same(ownerTicket)||!loaded||phase!=='loaded'||loaded.revision===Number.MAX_SAFE_INTEGER||enabled.checked===loaded.enabled){render();return false;}
  review={ticket:ownerTicket,revision:loaded.revision,enabled:enabled.checked};reviewText.textContent='Any memory policy change cancels unfinished background memory work. '+(review.enabled?'Turning this on permits eligible future automatic memory under the existing rules.':'Turning this off also disables visual memory, removes retained visual observations and the views derived from them, and retires related game-derived experience. It does not delete saved chat text or promise to delete already saved memory records.');reviewPanel.hidden=false;render();return true;
 };
 const save=async()=>{
  const r=review;
  if(pending||!r||!scope(true)||!same(r.ticket)||!loaded||phase!=='loaded'||r.revision!==loaded.revision||r.enabled!==enabled.checked||r.enabled===loaded.enabled){clearReview();render();return false;}
  const o=scope(true),t=r.ticket;clearReview();phase='saving';status.textContent='Applying the reviewed memory policy…';
  try{
   const value=policy(await perform(o,{method:'POST',body:JSON.stringify({assistantId:o.assistantId,relationshipId:o.relationship.id,enabled:r.enabled,expectedRevision:r.revision})}));
   if(!same(t))return false;
   if(value.enabled!==r.enabled||value.revision!==r.revision+1)throw Error('Unconfirmed memory policy');
   loaded=value;ownerTicket=t;phase='loaded';enabled.checked=value.enabled;armExpiry(o);status.textContent='Saved automatic memory: '+(value.enabled?'on.':'off.')+' Your change is confirmed.';return true;
  }catch(error){
   if(same(t)){
    phase=error?.status===409?'conflict':error?.status===401||error?.status===403||error?.status===422||error?.status===423?'denied':'outcomeUnknown';
    status.textContent=phase==='conflict'?'The saved memory policy changed. Your local choice is kept. Check current policy explicitly, then review again.':phase==='denied'?'This memory policy change was not accepted. Check current policy explicitly before reviewing again.':'The result of this policy change is unknown. Your local choice is kept. Check current policy explicitly before reviewing again. Do not repeat the request blindly.';
   }
   return false;
  }finally{if(same(t))render();else if(t.epoch===epoch)invalidate();}
 };
 check.onclick=refresh;apply.onclick=beginReview;confirm.onclick=save;cancel.onclick=()=>{clearReview();render();};enabled.onchange=()=>{if(!scope(true)||!same(ownerTicket)){invalidate();return;}clearReview();render();};
 const draftOwner={id:'daily-automatic-memory-policy',destination:'settings',scope:()=>{const o=scope();return o?key(o):null;},isDirty:()=>same(ownerTicket)&&dirty(),discard:()=>{if(pending)return false;if(loaded){enabled.checked=loaded.enabled;if(['conflict','outcomeUnknown','denied'].includes(phase)){const unconfirmed=phase==='outcomeUnknown';loaded=null;ownerTicket=null;phase='unknown';enabled.checked=false;status.textContent='Local choice discarded. '+(unconfirmed?'The previous request is still unconfirmed. ':'The saved policy must be checked again. ')+'Check current policy explicitly before editing.';}clearReview();render();}},focus:()=>{if(scope(true))enabled.focus();}};
 for(const name of events)win.addEventListener(name,invalidate);
 const visibility=()=>{if(doc.hidden)invalidate();};doc.addEventListener('visibilitychange',visibility);
 const dispose=()=>{if(disposed)return;disposed=true;invalidate();for(const name of events)win.removeEventListener(name,invalidate);doc.removeEventListener('visibilitychange',visibility);win.removeEventListener('pagehide',dispose);root.remove();};
 win.addEventListener('pagehide',dispose);invalidate();
 return {refresh,invalidate,dispose,refreshControls:render,isDirty:()=>same(ownerTicket)&&dirty(),available:()=>!!scope(true),open({isCurrent=()=>true}={}){if(!isCurrent()||!scope(true))return false;render();root.scrollIntoView({block:'nearest'});check.focus();return isCurrent();}};
}
