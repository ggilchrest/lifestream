import {personalDailySessionCurrent,personalDailySessionKey,personalDailySessionExpiryDelay} from './personal-session-policy.js';
const events=['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience'];
const fields=['principalId','sessionId','effectiveUserId','assistantId','profileId','profileRevision','endpointId','endpointRevision','sessionRevision','contextRef','contextGeneration','authorityRevision','epoch'];
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const key=o=>JSON.stringify([...fields.map(name=>o[name]),o.relationship,personalDailySessionKey(o.binding.session)]);
const states={queued:'Queued — not saved yet',running:'Processing — not saved yet',prepared:'Prepared — not saved yet',saved:'Saved',needsReview:'Awaiting review — not saved as active memory',noMemory:'Finished — no memory saved',failed:'Failed — no successful outcome confirmed',cancelled:'Cancelled',expired:'Expired'};
const countNames=['activeCount','reviewCount','extractedCount','admissibleCount','returnedItemCount','rejectedItemCount'];

// Retain only bounded status/date/count scalars from the original inspection.
// Visual records, record IDs and internal result/reason text are not retained.
export function projectMemoryProcessing(value){
 if(new TextEncoder().encode(JSON.stringify(value)).byteLength>262144||typeof value?.policy?.enabled!=='boolean'||!integer(value.policy.revision)||!Array.isArray(value.jobs)||value.jobs.length>20)throw Error('Processing snapshot unavailable');
 const jobs=value.jobs.map(job=>{
  if(typeof job?.id!=='string'||!/^[a-f0-9]{64}$/.test(job.id)||!Object.hasOwn(states,job.state)||!integer(job.createdAt)||job.createdAt>8640000000000000||!(job.result===null||typeof job.result==='string'&&job.result.length<=8192))throw Error('Processing job unavailable');
  const counts={};
  if(job.result!==null){const result=JSON.parse(job.result);if(!result||typeof result!=='object'||Array.isArray(result))throw Error('Processing result unavailable');for(const name of countNames)if(Object.hasOwn(result,name)){if(!integer(result[name])||result[name]>6)throw Error('Processing count unavailable');counts[name]=result[name];}}
  return {state:job.state,createdAt:job.createdAt,counts};
 });
 return {enabled:value.policy.enabled,jobs};
}

// Explicit inspection only. The original server can expire old work during a
// read; this view never schedules, retries, configures or generates anything.
export function installDailyProcessingJobs({anchor,api,capture,isCurrentOwner,authentication:auth,controller,projection,document:doc=globalThis.document,window:win=globalThis.window}){
 const read=controller?.read,readState=controller?.readScopeState,readMetadata=projection?.readBindingMetadata;
 let disposed=false,epoch=0,pending=null,expiry=null;
 const root=doc.createElement('section'),heading=doc.createElement('h3'),status=doc.createElement('p'),check=doc.createElement('button'),results=doc.createElement('div');
 root.setAttribute('aria-label','Memory processing');heading.textContent='Memory processing';status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.textContent='Memory processing has not been checked.';check.type='button';check.textContent='Check memory processing';root.append(heading,status,check,results);anchor.append(root);
 const originals=()=>auth?.mode==='local-password'&&win.lifestreamAuth===auth&&win.lifestreamUserContext===controller&&win.lifestreamShellScope===projection&&typeof read==='function'&&typeof readState==='function'&&typeof readMetadata==='function'&&controller.read===read&&controller.readScopeState===readState&&projection.readBindingMetadata===readMetadata;
 const scope=()=>{
  try{
   if(disposed||doc.hidden||!anchor.isConnected||anchor.hidden||anchor.closest('[hidden],[inert]')||doc.documentElement?.dataset.audienceProtected==='true'||!originals())return null;
   const o=capture(),r=o?.relationship,s=o?.binding?.session;
   if(!originals()||!o||auth.session!==s||o.binding.controller!==controller||o.projection!==projection||!o.binding.envelope||s?.principalId!==o.principalId||s?.sessionId!==o.sessionId||o.principalId!==o.effectiveUserId||!personalDailySessionCurrent(s)||!['principalId','sessionId','assistantId','profileId','endpointId','contextRef'].every(n=>uuid(o[n]))||!['profileRevision','endpointRevision','sessionRevision','contextGeneration','authorityRevision','epoch'].every(n=>integer(o[n]))||!uuid(r?.id)||r.userId!==o.principalId||r.status!=='active'||!integer(r.revision)||isCurrentOwner(o)!==true||!originals())return null;
   const phase=readState.call(controller),metadata=readMetadata.call(projection);
   if(!originals()||auth.session!==s||read.call(controller)!==o.binding.envelope||phase?.phase!=='ready'||phase.busy!==false||!metadata||['principalId','effectiveUserId','endpointId','endpointRevision','sessionRevision'].some(n=>metadata[n]!==o[n])||doc.hidden||!anchor.isConnected||anchor.hidden||anchor.closest('[hidden],[inert]')||doc.documentElement?.dataset.audienceProtected==='true')return null;
   return o;
  }catch{return null;}
 };
 const invalidate=()=>{epoch++;clearTimeout(expiry);expiry=null;pending?.abort.abort();pending=null;results.replaceChildren();root.setAttribute('aria-busy','false');status.textContent='Memory processing has not been checked. Check again for this current view.';check.disabled=!scope();};
 const current=t=>{const next=scope();return pending===t&&t.epoch===epoch&&!!next&&key(next)===t.key&&next.binding.session===t.session&&next.binding.envelope===t.envelope&&next.projection===t.projection;};
 const paragraph=text=>{const p=doc.createElement('p');p.textContent=text;results.append(p);};
 const render=view=>{
  status.textContent='Automatic memory '+(view.enabled?'on.':'off.')+' Status snapshot loaded; check again for current progress.';
  if(!view.jobs.length){paragraph('No recent automatic memory work is recorded for this relationship.');return;}
  paragraph('Recent work for your active relationship with this Assistant. Up to the latest 20 jobs are shown; this is not a complete history. Saved memory can be inspected in this Library. Dates show when work was queued. Counts describe its recorded completion, not current retained totals; later corrections or forgetting can change saved memory.');
  const counts=new Map();for(const job of view.jobs)counts.set(job.state,(counts.get(job.state)??0)+1);
  paragraph([...counts].map(([state,count])=>count+' '+states[state].toLowerCase()).join(' · '));
  const list=doc.createElement('ol');list.setAttribute('aria-label','Recent memory processing');
  for(const job of view.jobs){
   const row=doc.createElement('li');row.textContent=new Date(job.createdAt).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})+' · '+states[job.state];
   if(['saved','needsReview','noMemory'].includes(job.state)){
    const parts=[];if(job.counts.activeCount!==undefined)parts.push(job.counts.activeCount+' saved at completion');if(job.counts.reviewCount!==undefined)parts.push(job.counts.reviewCount+' awaiting review at completion');if(job.counts.rejectedItemCount!==undefined)parts.push(job.counts.rejectedItemCount+' rejected candidates');
    row.textContent+=' · '+(parts.length?parts.join(', '):'Result counts unavailable');
   }
   list.append(row);
  }
  results.append(list);
 };
 const refresh=async()=>{
  if(pending)return false;
  clearTimeout(expiry);expiry=null;
  const o=scope();results.replaceChildren();
  if(!o){invalidate();status.textContent='Memory processing is unavailable in this current view.';return false;}
  const t={epoch,key:key(o),session:o.binding.session,envelope:o.binding.envelope,projection:o.projection,abort:new AbortController()};pending=t;root.setAttribute('aria-busy','true');check.disabled=true;status.textContent='Checking memory processing…';
  const delay=personalDailySessionExpiryDelay(o.binding.session);expiry=delay===null?null:setTimeout(invalidate,delay);expiry?.unref?.();
  let deadline;
  try{
   const value=await Promise.race([Promise.resolve().then(()=>{if(!current(t))throw Error('Processing scope changed');return api('/api/runtime/v1/memory?'+new URLSearchParams({assistantId:o.assistantId,relationshipId:o.relationship.id}),{method:'GET',signal:t.abort.signal});}),new Promise((_,reject)=>{deadline=setTimeout(()=>{t.abort.abort();reject(Error('Processing read deadline'));},6000);})]);
   if(!current(t))return false;
   const view=projectMemoryProcessing(value);if(!current(t))return false;
   render(view);check.textContent='Refresh memory processing';return true;
  }catch{
   if(current(t)){results.replaceChildren();status.textContent='Memory processing could not be checked for this account or session. Check again explicitly.';}
   return false;
  }finally{
   clearTimeout(deadline);
   if(pending===t){if(!current(t))invalidate();else{pending=null;root.setAttribute('aria-busy','false');check.disabled=!scope();}}
  }
 };
 check.onclick=refresh;
 for(const name of events)win.addEventListener(name,invalidate);doc.addEventListener('visibilitychange',invalidate);
 const dispose=()=>{if(disposed)return;disposed=true;invalidate();for(const name of events)win.removeEventListener(name,invalidate);doc.removeEventListener('visibilitychange',invalidate);win.removeEventListener('pagehide',dispose);root.remove();};
 win.addEventListener('pagehide',dispose);check.disabled=!scope();
 return {refresh,invalidate,dispose};
}
