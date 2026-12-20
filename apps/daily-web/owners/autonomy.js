import {personalDailySessionCurrent,personalDailySessionKey,personalDailySessionExpiryDelay} from '/daily/owners/personal-session-policy.js';
const events=['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience'];
const fields=['principalId','sessionId','effectiveUserId','assistantId','profileId','profileRevision','endpointId','endpointRevision','sessionRevision','contextRef','contextGeneration','authorityRevision','epoch'];
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const text=(v,n)=>typeof v==='string'&&v.length<=n;
const hash=v=>typeof v==='string'&&/^[a-f0-9]{40,64}$/.test(v);
const array=(v,n)=>Array.isArray(v)&&v.length<=n;
const sameScope=(a,b)=>a?.principalId===b.principalId&&a?.assistantId===b.assistantId&&a?.relationshipId===b.relationshipId;
const key=o=>JSON.stringify([...fields.map(n=>o[n]),o.relationship,personalDailySessionKey(o.binding.session)]);
const fenced=new WeakMap();

// Original S104 retained briefing/proposal/candidate contract. Do not project
// purpose, mandates, resource controls or an execution capability into Daily.
export function projectAutonomyReview(value,owner){
 const scope={principalId:owner.principalId,assistantId:owner.assistantId,relationshipId:owner.relationship.id};
 if(new TextEncoder().encode(JSON.stringify(value)).byteLength>2097152||value?.schemaVersion!=='1.0.0'||value.reviewOnly!==true||value.automaticExecution!==false||!sameScope(value.settings?.scope,scope)||!integer(value.settings?.revision)||!array(value.improvements,128)||!array(value.candidates,128)||typeof value.workshopConfigured!=='boolean')throw Error('Retained review unavailable');
 const records=value.improvements.map(r=>{
  const p=r?.proposal;
  if(!uuid(r?.id)||!sameScope(r.scope,scope)||!integer(r.revision)||r.revision<1||!['observed','investigating','proposed','experimenting','readyForReview','approved','evaluated','retained','reverted','deferred','rejected','blocked','abandoned'].includes(r.state)||!p||!['title','observation','hypothesis','expectedBenefit','successMeasure','recovery'].every(k=>text(p[k],k==='title'?160:1200))||!['medium','high'].includes(p.uncertainty)||!array(p.evidenceRefs,16)||!p.evidenceRefs.length||!array(p.requiredAuthority,16)||p.requiredAuthority.some(v=>!text(v,256)))throw Error('Retained proposal unavailable');
  const evidence=p.evidenceRefs.map(e=>{if(!text(e?.id,256)||!text(e.revision,128)||!hash(e.digest)||!text(e.occurredAt,40)||!Number.isFinite(Date.parse(e.occurredAt))||!['conversation','memory','telemetry','feedback','outcome','capability'].includes(e.kind))throw Error('Evidence unavailable');return {kind:e.kind,id:e.id,revision:e.revision,occurredAt:e.occurredAt};});
  let candidate=null;if(r.candidate){const c=r.candidate;if(!hash(c.id)||!hash(c.baseRevision)||!hash(c.candidateRevision)||!hash(c.outcomeDigest)||typeof c.passed!=='boolean')throw Error('Candidate unavailable');candidate={...c};}
  return {id:r.id,revision:r.revision,state:r.state,title:p.title,observation:p.observation,hypothesis:p.hypothesis,uncertainty:p.uncertainty,expectedBenefit:p.expectedBenefit,successMeasure:p.successMeasure,recovery:p.recovery,evidence,candidate};
 });
 const candidates=value.candidates.map(c=>{
  const record=records.find(r=>r.id===c?.improvementId),attached=record?.candidate;
  if(!attached||['id','baseRevision','candidateRevision','outcomeDigest','passed'].some(k=>attached[k]!==c[k])||!array(c.baseline,16)||!array(c.evaluation,16))throw Error('Candidate mismatch');
  const checks=list=>list.map(c=>{if(!text(c?.id,128)||typeof c.passed!=='boolean'||!text(c.reason,80))throw Error('Comparison unavailable');return {id:c.id,passed:c.passed,reason:c.reason};});
  return {id:c.id,improvementId:c.improvementId,baseline:checks(c.baseline),evaluation:checks(c.evaluation)};
 });
 let briefing=null;if(value.preparedBriefing!==null){const b=value.preparedBriefing;if(!text(b?.summary,2000)||!text(b.generatedAt,40)||!Number.isFinite(Date.parse(b.generatedAt))||!hash(b.sourceDigest))throw Error('Briefing unavailable');briefing={summary:b.summary,generatedAt:b.generatedAt};}
 let review=null;if(value.candidateReview){const source=value.candidateReview,c=source.candidate,record=records.find(r=>r.id===c?.improvementId);if(!record?.candidate||['id','baseRevision','candidateRevision','outcomeDigest','passed'].some(k=>record.candidate[k]!==c[k])||!array(source.changes,32))throw Error('Review mismatch');
  review={id:c.id,changes:source.changes.map(c=>{if(!text(c?.path,512)||c.path.startsWith('/')||c.path.split('/').some(s=>!s||s.startsWith('.'))||![c.before,c.after].every(v=>v===null||text(v,1048576)))throw Error('Change unavailable');return {path:c.path,before:c.before,after:c.after};})};}
 return {records,candidates,briefing,review,workshopConfigured:value.workshopConfigured};
}

export function installAutonomySettings({anchor,api,capture,isCurrentOwner,authentication:auth,controller,projection,document:doc=globalThis.document,window:win=globalThis.window}){
 const read=controller?.read,readState=controller?.readScopeState,readMetadata=projection?.readBindingMetadata;
 let disposed=false,epoch=0,pending=null,expiry=null,view=null,loaded=null;
 let fence=fenced.get(auth);if(!fence){fence=new Set();fenced.set(auth,fence);}
 const node=(tag,text)=>{const n=doc.createElement(tag);if(text)n.textContent=text;return n;},root=node('section'),status=node('p'),launch=node('button','View return briefing'),panel=node('div');
 root.setAttribute('aria-label','Return briefing');status.setAttribute('role','status');launch.type='button';root.append(node('h3','Return briefing'),node('p','Review only. Automatic execution is off. This view does not change purpose, settings, authority or code.'),status,launch,panel);anchor.append(root);
 const originals=()=>auth?.mode==='local-password'&&win.lifestreamAuth===auth&&win.lifestreamUserContext===controller&&win.lifestreamShellScope===projection&&typeof read==='function'&&typeof readState==='function'&&typeof readMetadata==='function'&&controller.read===read&&controller.readScopeState===readState&&projection.readBindingMetadata===readMetadata;
 const scope=()=>{
  try{
   if(disposed||doc.hidden||!anchor.isConnected||anchor.hidden||anchor.closest('[hidden],[inert]')||doc.documentElement?.dataset.audienceProtected==='true'||!originals())return null;
   const o=capture(),r=o?.relationship,s=o?.binding?.session;
   if(!originals()||!o||auth.session!==s||o.binding.controller!==controller||o.projection!==projection||!o.binding.envelope||s?.principalId!==o.principalId||s?.sessionId!==o.sessionId||o.principalId!==o.effectiveUserId||!personalDailySessionCurrent(s)||!['principalId','sessionId','assistantId','profileId','endpointId','contextRef'].every(n=>uuid(o[n]))||!['profileRevision','endpointRevision','sessionRevision','contextGeneration','authorityRevision','epoch'].every(n=>integer(o[n]))||!uuid(r?.id)||r.userId!==o.principalId||r.status!=='active'||!integer(r.revision)||isCurrentOwner(o)!==true)return null;
   const phase=readState.call(controller),metadata=readMetadata.call(projection);
   if(!originals()||auth.session!==s||read.call(controller)!==o.binding.envelope||phase?.phase!=='ready'||phase.busy!==false||!metadata||['principalId','effectiveUserId','endpointId','endpointRevision','sessionRevision'].some(n=>metadata[n]!==o[n])||doc.hidden||doc.documentElement?.dataset.audienceProtected==='true')return null;return o;
  }catch{return null;}
 };
 const current=t=>{const next=scope();return pending===t&&t.epoch===epoch&&next&&key(next)===t.key&&next.binding.session===t.owner.binding.session&&next.binding.envelope===t.owner.binding.envelope&&next.binding.controller===t.owner.binding.controller&&next.projection===t.owner.projection;};
 const invalidate=()=>{if(pending?.dispatched)fence.add(pending.key);epoch++;clearTimeout(expiry);expiry=null;pending?.abort.abort();pending=null;view=null;loaded=null;panel.replaceChildren();root.setAttribute('aria-busy','false');launch.disabled=!scope();status.textContent='Retained review has not been loaded.';};
 const para=(parent,text)=>parent.append(node('p',text));
 const render=()=>{
  panel.replaceChildren();if(!view||!loaded)return;
  para(panel,'Retained evidence describes historical inputs, not current access or approval. No work is started by this review.');
  if(view.briefing){para(panel,view.briefing.summary);para(panel,'Prepared '+new Date(view.briefing.generatedAt).toLocaleString());}else para(panel,'No prepared return briefing is retained.');
  if(!view.records.length)para(panel,'No improvement proposals are retained. Automatic execution is off.');
  for(const r of view.records.slice(0,12)){
   const card=node('article');card.append(node('h4',r.title));para(card,r.state);para(card,'Observation: '+r.observation);para(card,'Hypothesis: '+r.hypothesis+' Uncertainty: '+r.uncertainty+'.');para(card,'Suggested benefit: '+r.expectedBenefit);para(card,'Success: '+r.successMeasure);para(card,'Recovery: '+r.recovery);
   const evidence=node('details');evidence.append(node('summary','Retained evidence'));for(const ref of r.evidence)para(evidence,ref.kind+': '+ref.id+' · revision '+ref.revision+' · '+ref.occurredAt);card.append(evidence);
   const candidate=view.candidates.find(c=>c.improvementId===r.id);if(r.candidate){para(card,'Candidate '+r.candidate.candidateRevision+' · baseline '+r.candidate.baseRevision);if(candidate){const ids=new Set([...candidate.baseline,...candidate.evaluation].map(c=>c.id));for(const id of ids){const before=candidate.baseline.find(c=>c.id===id),after=candidate.evaluation.find(c=>c.id===id),result=c=>!c?'unavailable':c.passed?'passed':'failed';para(card,id+': baseline '+result(before)+' → candidate '+result(after));}}
    const review=node('button','Inspect captured code changes');review.type='button';review.disabled=!!pending||!view.workshopConfigured;review.onclick=e=>request('review',r,e);card.append(review);
   }
   if(!['retained','reverted','abandoned','rejected'].includes(r.state))for(const decision of ['defer','reject']){const b=node('button',decision==='defer'?'Defer proposal':'Reject proposal');b.type='button';b.disabled=!!pending||fence.has(loaded.key);b.onclick=e=>request(decision,r,e);card.append(b);}
   if(view.review?.id===r.candidate?.id)for(const c of view.review.changes){card.append(node('h5',c.path));para(card,'Captured baseline');card.append(node('pre',c.before===null?'(file absent)':c.before));para(card,'Proposed change');card.append(node('pre',c.after===null?'(file removed)':c.after));}panel.append(card);
  }
 };
 const request=async(kind='inspect',record=null,event=null)=>{
  if(pending||kind!=='inspect'&&!event?.isTrusted)return false;const o=scope();if(!o)return false;const ownerKey=key(o),mutation=['reject','defer'].includes(kind);
  if(kind!=='inspect'&&(!loaded||loaded.key!==ownerKey||!view?.records.some(r=>r.id===record?.id&&r.revision===record.revision))||mutation&&fence.has(ownerKey))return false;
  const t={owner:o,key:ownerKey,epoch,abort:new AbortController(),dispatched:false};pending=t;root.setAttribute('aria-busy','true');launch.disabled=true;render();
  const delay=personalDailySessionExpiryDelay(o.binding.session);clearTimeout(expiry);expiry=delay===null?null:setTimeout(invalidate,delay);expiry?.unref?.();
  let deadline;try{
   const path='/api/admin/v1/assistants/'+o.assistantId+'/relationships/'+o.relationship.id+'/autonomy/v1';
   const options={method:kind==='inspect'?'GET':'POST',signal:t.abort.signal};if(kind==='review')options.body=JSON.stringify({operation:'review',id:record.id});else if(mutation)options.body=JSON.stringify({operation:'decide',id:record.id,expectedRevision:record.revision,decision:kind,note:''});
   const value=await Promise.race([Promise.resolve().then(()=>{if(!current(t))throw Error('Review retired');t.dispatched=mutation;return api(path,options);}),new Promise((_,reject)=>{deadline=setTimeout(()=>{t.abort.abort();reject(Error('Review deadline'));},6000);})]);
   if(!current(t))return false;const next=projectAutonomyReview(value,o);if(!current(t))return false;view=next;loaded=t;status.textContent=fence.has(ownerKey)?'An earlier decision is unconfirmed. Further decisions stay blocked; no request is repeated.':'Retained review loaded. Automatic execution is off.';return true;
  }catch{if(t.dispatched)fence.add(ownerKey);if(current(t)){view=null;loaded=null;panel.replaceChildren();status.textContent=t.dispatched?'The decision could not be confirmed. Further decisions stay blocked; no request is repeated.':'Retained review is unavailable for this account or session. Conversation remains available.';}return false;}
  finally{clearTimeout(deadline);if(pending===t){pending=null;if(!scope()){view=null;loaded=null;panel.replaceChildren();}render();root.setAttribute('aria-busy','false');launch.disabled=!scope();}}
 };
 launch.onclick=()=>request();for(const e of events)win.addEventListener(e,invalidate);doc.addEventListener('visibilitychange',invalidate);
 const dispose=()=>{if(disposed)return;disposed=true;invalidate();for(const e of events)win.removeEventListener(e,invalidate);doc.removeEventListener('visibilitychange',invalidate);root.remove();};
 invalidate();return {open:()=>request(),invalidate,dispose};
}
