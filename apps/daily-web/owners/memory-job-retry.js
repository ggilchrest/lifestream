import {projectMemoryProcessing} from './processing-jobs.js';
import {personalDailySessionCurrent,personalDailySessionKey,personalDailySessionExpiryDelay} from './personal-session-policy.js';
const events=['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience'];
const fields=['principalId','sessionId','effectiveUserId','assistantId','profileId','profileRevision','endpointId','endpointRevision','sessionRevision','contextRef','contextGeneration','authorityRevision','epoch'];
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const key=o=>JSON.stringify([...fields.map(n=>o[n]),o.relationship,personalDailySessionKey(o.binding.session)]);
// No retry receipt exists in the original API. Retain ambiguous dispatches for
// this loaded module/authentication across replacement sessions and view remounts.
// The backend job belongs to principal/Assistant/relationship, not a login.
// Request tickets and current authorization remain session-bound below.
const uncertainties=new WeakMap();
const scopeIdentity=o=>[o.principalId,o.assistantId,o.relationship.id];
const retryKey=(o,id)=>JSON.stringify([...scopeIdentity(o),id]);
const hasScope=(set,o)=>!!o&&[...set].some(k=>k.startsWith(JSON.stringify(scopeIdentity(o)).slice(0,-1)+','));
const unknownText='A previous retry result is unconfirmed. That job remains blocked; checking status cannot reconcile the retry. No command is repeated automatically.';
const snapshot=value=>{
 const view=projectMemoryProcessing(value),seen=new Set();
 const jobs=value.jobs.map((job,i)=>{if(seen.has(job.id))throw Error('Duplicate memory job');seen.add(job.id);return {id:job.id,state:view.jobs[i].state,createdAt:view.jobs[i].createdAt};});
 return {enabled:view.enabled,jobs:jobs.filter(job=>job.state==='failed')};
};
export function installDailyMemoryJobRetry({anchor,api,capture,isCurrentOwner,authentication:auth,controller,projection,draftCoordinator,document:doc=globalThis.document,window:win=globalThis.window}){
 const read=controller?.read,readState=controller?.readScopeState,readMetadata=projection?.readBindingMetadata;
 const unresolved=uncertainties.get(auth)??new Set();if(auth&&typeof auth==='object')uncertainties.set(auth,unresolved);
 let disposed=false,epoch=0,pending=null,loaded=null,review=null,expiry=null,unregister=null;
 const root=doc.createElement('section'),heading=doc.createElement('h3'),description=doc.createElement('p'),status=doc.createElement('p'),notice=doc.createElement('p'),check=doc.createElement('button'),results=doc.createElement('div'),panel=doc.createElement('div'),reviewText=doc.createElement('p'),confirm=doc.createElement('button'),cancel=doc.createElement('button');
 root.setAttribute('aria-label','Limited memory processing recovery');heading.textContent='Memory processing recovery · Limited Diagnostics';description.textContent='Explicitly retry one failed extraction. The server checks its remaining attempts and source retention. Retrying may queue processing under the current memory policy; it does not enable memory or confirm a saved result.';status.setAttribute('role','status');status.setAttribute('aria-live','polite');notice.setAttribute('role','status');check.type=confirm.type=cancel.type='button';check.textContent='Check failed memory work';confirm.textContent='Confirm extraction retry';cancel.textContent='Keep failed work';panel.hidden=true;panel.append(reviewText,confirm,cancel);root.append(heading,description,status,notice,check,results,panel);anchor.append(root);
 const originals=()=>auth?.mode==='local-password'&&win.lifestreamAuth===auth&&win.lifestreamUserContext===controller&&win.lifestreamShellScope===projection&&typeof read==='function'&&typeof readState==='function'&&typeof readMetadata==='function'&&controller.read===read&&controller.readScopeState===readState&&projection.readBindingMetadata===readMetadata;
 const scope=(interactive=false)=>{
  try{
   const version=epoch;
   if(disposed||doc.hidden||!anchor.isConnected||anchor.hidden||interactive&&anchor.closest('[hidden],[inert]')||doc.documentElement?.dataset.audienceProtected==='true'||!originals())return null;
   const o=capture(),r=o?.relationship,s=o?.binding?.session;
   if(!o||auth.session!==s||o.binding.controller!==controller||o.projection!==projection||!o.binding.envelope||s?.principalId!==o.principalId||s?.sessionId!==o.sessionId||o.principalId!==o.effectiveUserId||!personalDailySessionCurrent(s)||!['principalId','sessionId','assistantId','profileId','endpointId','contextRef'].every(n=>uuid(o[n]))||!['profileRevision','endpointRevision','sessionRevision','contextGeneration','authorityRevision','epoch'].every(n=>integer(o[n]))||!uuid(r?.id)||r.userId!==o.principalId||r.status!=='active'||!integer(r.revision)||isCurrentOwner(o)!==true||!originals())return null;
   const phase=readState.call(controller),metadata=readMetadata.call(projection);
   if(version!==epoch||!originals()||auth.session!==s||read.call(controller)!==o.binding.envelope||phase?.phase!=='ready'||phase.busy!==false||!metadata||['principalId','effectiveUserId','endpointId','endpointRevision','sessionRevision'].some(n=>metadata[n]!==o[n])||doc.hidden||!anchor.isConnected||anchor.hidden||interactive&&anchor.closest('[hidden],[inert]')||doc.documentElement?.dataset.audienceProtected==='true')return null;
   return o;
  }catch{return null;}
 };
 const ticket=o=>({epoch,key:key(o),session:o.binding.session,envelope:o.binding.envelope});
 const same=t=>{const o=scope();return !!o&&!!t&&t.epoch===epoch&&t.key===key(o)&&t.session===o.binding.session&&t.envelope===o.binding.envelope;};
 const clearReview=()=>{review=null;panel.hidden=true;reviewText.textContent='';};
 const render=()=>{const o=scope(true),blocked=root.hidden||!o||!!pending;check.disabled=blocked;confirm.disabled=blocked||!review||!same(review.ticket);cancel.disabled=!!pending;for(const b of results.querySelectorAll('button'))b.disabled=blocked||!loaded||!same(loaded.ticket)||unresolved.has(retryKey(o,b.jobId));notice.textContent=hasScope(unresolved,o)?unknownText:'';root.setAttribute('aria-busy',String(!!pending));};
 const clearLoaded=()=>{loaded=null;results.replaceChildren();};
 const invalidate=()=>{root.hidden=true;epoch++;unregister?.();unregister=null;pending?.abort.abort();pending=null;clearTimeout(expiry);expiry=null;clearReview();clearLoaded();status.textContent='Failed memory work has not been checked in this view.';if(!disposed)unregister=draftCoordinator.register(draftOwner);render();};
 const arm=o=>{clearTimeout(expiry);const delay=personalDailySessionExpiryDelay(o.binding.session);expiry=delay===null?null:setTimeout(invalidate,delay);expiry?.unref?.();};
 const request=async(o,body,id)=>{
  const op={ticket:ticket(o),abort:new AbortController(),mutation:!!body};pending=op;arm(o);render();let timer;
  try{return await Promise.race([Promise.resolve().then(()=>{if(pending!==op||!same(op.ticket)||!scope(true))throw Error('Retired memory request');if(body)unresolved.add(retryKey(o,id));return api('/api/runtime/v1/memory'+(body?'':'?'+new URLSearchParams({assistantId:o.assistantId,relationshipId:o.relationship.id})),{method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),signal:op.abort.signal});}),new Promise((_,reject)=>{timer=setTimeout(()=>{op.abort.abort();reject(Error('Memory request deadline'));},6000);})]);}
  finally{clearTimeout(timer);if(pending===op)pending=null;}
 };
 const begin=job=>{
  const o=scope(true);if(root.hidden||!o||pending||!loaded||!same(loaded.ticket)||!loaded.jobs.includes(job)||unresolved.has(retryKey(o,job.id)))return false;
  review={job,ticket:ticket(o)};reviewText.textContent='Retry the failed extraction queued '+new Date(job.createdAt).toLocaleString()+'? This requests another attempt for that existing job. It does not enable memory or confirm that anything will be saved.';panel.hidden=false;render();return true;
 };
 const refresh=async()=>{
  if(root.hidden||pending)return false;const o=scope(true);if(!o){if(!scope())invalidate();return false;}const t=ticket(o);clearReview();clearLoaded();status.textContent='Checking failed memory work…';
  try{const view=snapshot(await request(o));if(!same(t))return false;loaded={ticket:t,jobs:view.jobs};const text=doc.createElement('p');text.textContent='Automatic memory '+(view.enabled?'on.':'off.')+' Only failed jobs among the latest 20 recorded jobs are shown; this is not a full history. A failed state does not prove retry eligibility.';results.append(text);if(!view.jobs.length){const empty=doc.createElement('p');empty.textContent='No failed extraction is reported in this snapshot.';results.append(empty);}
   for(const job of view.jobs){const row=doc.createElement('p'),button=doc.createElement('button');row.textContent='Failed work queued '+new Date(job.createdAt).toLocaleString()+'. ';button.type='button';button.textContent='Review extraction retry';button.jobId=job.id;button.onclick=event=>event?.isTrusted===true?begin(job):false;row.append(button);results.append(row);}status.textContent='Failed work inspected. No retry has been requested by this check.';return true;
  }catch{if(same(t)){clearLoaded();status.textContent='Failed memory work could not be checked. No retry was sent by this check.';}return false;}
  finally{if(same(t))render();else if(t.epoch===epoch)invalidate();}
 };
 const save=async()=>{
  const r=review,o=scope(true);if(root.hidden||!r||!o||pending||!loaded||!same(r.ticket)||!loaded.jobs.includes(r.job)||unresolved.has(retryKey(o,r.job.id)))return false;
  const id=r.job.id,identity=retryKey(o,id);clearReview();clearLoaded();status.textContent='Requesting the selected extraction retry…';
  try{snapshot(await request(o,{assistantId:o.assistantId,relationshipId:o.relationship.id,operation:'retry',id},id));if(!same(r.ticket))return false;unresolved.delete(identity);status.textContent='Retry request accepted for that job. Processing and saving are not confirmed. Check failed work explicitly before reviewing another attempt.';return true;}
  catch(error){if(same(r.ticket)){if([400,401,403,409,422,423].includes(error?.status))unresolved.delete(identity);status.textContent=unresolved.has(identity)?unknownText:'The retry was not confirmed. The server may refuse work that changed, expired or exhausted its attempts. Check explicitly before another review.';}return false;}
  finally{if(same(r.ticket))render();else if(r.ticket.epoch===epoch)invalidate();}
 };
 check.onclick=event=>event?.isTrusted===true?refresh():false;confirm.onclick=event=>event?.isTrusted===true?save():false;cancel.onclick=()=>{if(!pending){clearReview();render();}};
 const draftOwner={id:'daily-memory-job-retry',destination:'settings',scope:()=>{const o=scope();return o?key(o):null;},isDirty:()=>!!review||!!pending?.mutation,discard:()=>{if(pending)return false;clearReview();render();},focus:()=>{if(scope())check.focus();}};
 for(const name of events)win.addEventListener(name,invalidate);const visibility=()=>{if(doc.hidden)invalidate();};doc.addEventListener('visibilitychange',visibility);
 const dispose=()=>{if(disposed)return;disposed=true;invalidate();unregister?.();for(const name of events)win.removeEventListener(name,invalidate);doc.removeEventListener('visibilitychange',visibility);win.removeEventListener('pagehide',dispose);root.remove();};win.addEventListener('pagehide',dispose);invalidate();
 return {refresh,invalidate,dispose,refreshControls:render,available:()=>!!scope(true),open({isCurrent=()=>true}={}){if(!isCurrent()||!scope(true))return false;root.hidden=false;render();root.scrollIntoView({block:'nearest'});check.focus();return isCurrent();}};
}
