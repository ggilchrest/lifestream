import {personalDailySessionCurrent,personalDailySessionKey,personalDailySessionExpiryDelay} from './personal-session-policy.js';
const events=['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience'];
const fields=['principalId','sessionId','effectiveUserId','assistantId','profileId','profileRevision','endpointId','endpointRevision','sessionRevision','contextRef','contextGeneration','authorityRevision','epoch'];
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const revision=v=>Number.isSafeInteger(v)&&v>0;
const integer=v=>Number.isSafeInteger(v)&&v>=0;
const text=(v,max)=>typeof v==='string'&&v.length<=max;
const key=o=>JSON.stringify([...fields.map(n=>o[n]),o.relationship,personalDailySessionKey(o.binding.session)]);
// The shared API already decodes JSON. Bound its serialized decoded reply before
// retaining/validating this component's DTOs; this is not a wire-parser quota.
const bounded=value=>{const serialized=JSON.stringify(value);if(typeof serialized!=='string'||new TextEncoder().encode(serialized).byteLength>1048576)throw Error('Memory response exceeds 1 MiB');return value;};
const statuses=['candidate','active','superseded','invalidated','contradicted'];
function record(v,o){
 if(!uuid(v?.id)||v.assistantId!==o.assistantId||!text(v.content,4000)||!revision(v.lifecycle?.revision)||!statuses.includes(v.lifecycle.status)||!v.provenance||typeof v.provenance!=='object')throw Error('Invalid memory record');
 return {id:v.id,content:v.content,revision:v.lifecycle.revision,status:v.lifecycle.status,removed:v.lifecycle.contentRemoved===true,actor:v.provenance.actor,relationshipId:v.provenance.relationshipId,unsupported:!!v.provenance.visualEpisodeId||!!v.provenance.gameEpisodeId||!!v.provenance.canonical?.extensions?.['lifestream.localGameActivity'],correctionOf:v.provenance.correctionOf,proposalRevision:v.provenance.correctionProposalRevision,sourceRevision:v.provenance.sourceRevision,supersededBy:v.lifecycle.supersededBy};
}
const eligible=(r,o)=>r?.actor===o.principalId&&r.relationshipId===o.relationship.id&&!r.unsupported&&!r.removed;
function history(value,o,id){
 if(value?.assistantId!==o.assistantId||value.memoryId!==id||!Array.isArray(value.history)||value.history.length>512)throw Error('Invalid memory history');
 let last=0;
 return value.history.map(e=>{
  if(e?.assistantId!==o.assistantId||e.memoryId!==id||!revision(e.revision)||e.revision<=last||!text(e.eventType,80)||!e.payload||typeof e.payload!=='object')throw Error('Invalid history event');last=e.revision;
  if(e.eventType==='correctionProposed'&&e.payload.payloadRemoved!==true&&(!text(e.payload.proposedContent,4000)||!e.payload.proposedContent.trim()||!uuid(e.payload.actor)||e.payload.status!=='needsReview'))throw Error('Invalid proposal');
  if(e.eventType==='correctionApplied'&&e.payload.payloadRemoved!==true&&(!uuid(e.payload.correctionId)||!revision(e.payload.proposalRevision)))throw Error('Invalid applied history');
  return {revision:e.revision,type:e.eventType,content:e.eventType==='correctionProposed'&&e.payload.payloadRemoved!==true?e.payload.proposedContent:null,actor:e.payload.actor,correctionId:e.payload.correctionId,proposalRevision:e.payload.proposalRevision};
 });
}
function receipt(v){
 if(!uuid(v?.operationId)||!['forget-derived-information','revoke-processing'].includes(v.action)||!['partial','completed'].includes(v.status)||v.retryRequired!==(v.status==='partial'))throw Error('Invalid recovery receipt');
 if(v.status==='completed'&&(!Array.isArray(v.artifacts)||v.artifacts.length>4096))throw Error('Invalid completed receipt');
 const artifacts=(v.artifacts??[]).map(a=>{if(!text(a.owner,80)||!text(a.id,200)||!text(a.disposition,120))throw Error('Invalid receipt artifact');return {owner:a.owner,id:a.id,disposition:a.disposition};});
 return {operationId:v.operationId,action:v.action,status:v.status,retryRequired:v.retryRequired,artifacts};
}

// Native MemoryRecord controls only. Proposal creation is itself a durable write;
// privacy preview IDs are deliberately never treated as admitted operations.
export function installDailyMemoryControls({anchor,api,authentication:auth,controller,projection,capture,isCurrentOwner,draftCoordinator,initialLibrary,onInspection=()=>{},document:doc=globalThis.document,window:win=globalThis.window}){
 const read=controller?.read,readState=controller?.readScopeState,readMetadata=projection?.readBindingMetadata;
 if(!anchor||!auth||typeof read!=='function'||typeof readState!=='function'||typeof readMetadata!=='function'||!draftCoordinator?.register)return {mounted:false,invalidate(){},dispose(){},refresh:async()=>false,hasPendingChanges:()=>false};
 let disposed=false,epoch=0,pending=null,expiry=null,unregister=null,loaded=null,selected=null,loadedHistory=null,proposal=null,review=null,uncertain=null,abandoned=false,receipts=[],ownerTicket=null;const retryBlocked=new Set();let receiptButtons=[];
 const make=(tag,copy)=>{const n=doc.createElement(tag);if(copy!==undefined)n.textContent=copy;return n;};
 const root=make('section'),status=make('p'),cards=make('div'),editor=make('div'),content=make('textarea'),historyPanel=make('div'),reviewPanel=make('div'),reviewText=make('p'),receiptPanel=make('div');
 root.setAttribute('aria-label','Memory correction and forgetting');status.setAttribute('role','status');status.setAttribute('aria-live','polite');content.maxLength=4000;content.setAttribute('aria-label','Proposed corrected memory');
 const button=(label,fn,parent=root)=>{const b=make('button',label);b.type='button';b.onclick=fn;parent.append(b);return b;};
 root.append(make('h3','Memory correction and forgetting'),make('p','Corrections keep the original record and history, creating a replacement with a new ID. Forget has no undo: local payloads and dependent use are removed or withheld, with content-free tombstones retained. External exports, provider copies and backups require separate handling. Forgetting a corrected child does not erase its parent.'),status);
 const check=button('Check current memory records',()=>refresh()),recoveryCheck=button('Check recorded cleanup',()=>checkRecovery());root.append(cards,editor);
 editor.append(make('h4','Selected memory'),content);
 const localReview=button('Review correction proposal',()=>reviewProposal(),editor),historyCheck=button('Review stored correction history',()=>checkHistory(),editor),forget=button('Review forgetting this record',()=>reviewForget(),editor);
 editor.append(historyPanel);reviewPanel.hidden=true;reviewPanel.append(reviewText);const confirm=button('Confirm reviewed step',()=>confirmReview(),reviewPanel),cancel=button('Cancel this review',()=>{review=null;reviewPanel.hidden=true;status.textContent=proposal?'Review cancelled. The stored correction proposal remains unapplied.':'Review cancelled. No request was sent by cancellation.';render();},reviewPanel);root.append(reviewPanel,receiptPanel);anchor.append(root);
 const scope=(interactive=false)=>{
  try{
   if(disposed||doc.hidden||!anchor.isConnected||anchor.hidden||doc.documentElement?.dataset.audienceProtected==='true'||interactive&&anchor.closest('[hidden],[inert]'))return null;
   if(auth.mode!=='local-password'||win.lifestreamAuth!==auth||win.lifestreamUserContext!==controller||win.lifestreamShellScope!==projection||controller.read!==read||controller.readScopeState!==readState||projection.readBindingMetadata!==readMetadata)return null;
   const o=capture(),s=o?.binding?.session,r=o?.relationship;
   if(!o||auth.session!==s||o.binding.controller!==controller||o.projection!==projection||!s||s.principalId!==o.principalId||s.sessionId!==o.sessionId||o.principalId!==o.effectiveUserId||!personalDailySessionCurrent(s)||!['principalId','sessionId','assistantId','profileId','endpointId','contextRef'].every(n=>uuid(o[n]))||!['profileRevision','endpointRevision','sessionRevision','contextGeneration','authorityRevision','epoch'].every(n=>integer(o[n]))||!uuid(r?.id)||r.userId!==o.principalId||r.status!=='active'||!integer(r.revision)||isCurrentOwner(o)!==true||win.lifestreamAuth!==auth||win.lifestreamUserContext!==controller||win.lifestreamShellScope!==projection||controller.read!==read||controller.readScopeState!==readState||projection.readBindingMetadata!==readMetadata)return null;
   return o;
  }catch{return null;}
 };
 const ticket=o=>({epoch,key:key(o),session:o.binding.session,envelope:o.binding.envelope});
 const same=t=>{const o=scope();return !!o&&!!t&&t.epoch===epoch&&t.key===key(o)&&t.session===o.binding.session&&t.envelope===o.binding.envelope;};
 const dirty=()=>!!review||!!uncertain&&!abandoned||!!pending||!!selected&&!!content.value&&content.value.trim()!==selected.content;
 const clearPayload=()=>{loaded=null;selected=null;loadedHistory=null;proposal=null;review=null;content.value='';cards.replaceChildren();historyPanel.replaceChildren();reviewPanel.hidden=true;};
 const render=()=>{
  const current=scope(),valid=!!current&&same(ownerTicket),blocked=!!pending||!current;
  check.disabled=recoveryCheck.disabled=blocked;editor.hidden=!selected;content.disabled=blocked||!valid||!!uncertain||!selected||!eligible(selected,current)||!['active','candidate'].includes(selected.status);localReview.disabled=blocked||!valid||!!uncertain||!selected||!eligible(selected,current)||!['active','candidate'].includes(selected.status);historyCheck.disabled=blocked||!valid||!selected;forget.disabled=blocked||!valid||!!uncertain||!selected||!eligible(selected,current);confirm.disabled=blocked||!review||!same(review.ticket);cancel.disabled=!!pending;root.setAttribute('aria-busy',String(!!pending));
  for(const b of cards.children)b.disabled=blocked||!!uncertain;for(const item of receiptButtons)item.button.disabled=blocked||retryBlocked.has(item.operationId);
 };
 const invalidate=()=>{epoch++;const remove=unregister;unregister=null;remove?.();clearTimeout(expiry);pending?.abort.abort();pending=null;ownerTicket=null;clearPayload();uncertain=null;abandoned=false;receipts=[];receiptPanel.replaceChildren();retryBlocked.clear();status.textContent='Memory records have not been checked in this view. Check explicitly before editing.';if(!disposed)unregister=draftCoordinator.register(draftOwner);render();};
 const armExpiry=o=>{clearTimeout(expiry);const delay=personalDailySessionExpiryDelay(o.binding.session);expiry=delay===null?null:setTimeout(invalidate,delay);expiry?.unref?.();};
 const base=o=>'/api/admin/v1/assistants/'+o.assistantId;
 const privacy=o=>base(o)+'/relationships/'+o.relationship.id+'/privacy';
 const perform=async(o,path,method='GET',body)=>{
  if(pending)throw Error('Memory request already pending');
  const op={ticket:ticket(o),abort:new AbortController(),dispatched:false};pending=op;armExpiry(o);render();let timer;
  try{return bounded(await Promise.race([Promise.resolve().then(()=>{if(pending!==op||!same(op.ticket)||!scope(true))throw Error('Retired request');op.dispatched=true;return api(path,{method,...(body===undefined?{}:{body:JSON.stringify(body)}),signal:op.abort.signal});}),new Promise((_,reject)=>{timer=setTimeout(()=>{op.abort.abort();reject(Error('Memory request deadline'));},6000);})]));}
  finally{clearTimeout(timer);if(pending===op)pending=null;}
 };
 const privacyValue=v=>{
  if(v?.currency!=='current'||!integer(v.relationshipRevision)||!Array.isArray(v.receipts)||v.receipts.length>256)throw Error('Unavailable recovery currency');
  return {revision:v.relationshipRevision,receipts:v.receipts.filter(r=>['forget-derived-information','revoke-processing'].includes(r?.action)).map(receipt)};
 };
 const showReceipts=()=>{
  receiptPanel.replaceChildren();receiptButtons=[];for(const r of receipts){const row=make('article');row.append(make('p',r.action==='forget-derived-information'?'Recorded forgetting: '+r.status:'Recorded correction cleanup: '+r.status));row.append(make('p','Operation '+r.operationId+'. Local cleanup only; external copies are not controlled.'));
   const labels={'native-memory':'Memory','relationship-record':'Relationship record','user-profile':'User profile','prepared-context':'Prepared context','dataset':'Training dataset','adapter':'Adapter'},dispositions={payloadRemoved:'payload removed',withheld:'use withheld',quarantined:'quarantined',revoked:'revoked',payloadRemovedAndClosed:'payload removed and closed',cancelledAndClosed:'cancelled and closed',quarantinedNotUnlearned:'quarantined; weights are not unlearned',payloadRemovedAndQuarantined:'payload removed and quarantined',derivedPayloadRemovedAndReplayFenced:'derived payload removed; replay fenced'};
   row.append(make('p','Showing '+Math.min(r.artifacts.length,128)+' of '+r.artifacts.length+' recorded effects.'));for(const a of r.artifacts.slice(0,128))row.append(make('p',(labels[a.owner]??'Other local owner')+' '+a.id+': '+(dispositions[a.disposition]??'recorded disposition: '+a.disposition)));
   row.append(make('p','Earlier versions and correction proposals in their history can remain. No undo, forensic erasure, weight unlearning, or deletion of external copies and backups is promised.'));
   if(r.retryRequired){const b=button('Retry recorded cleanup '+r.operationId,()=>retry(r),row);b.disabled=retryBlocked.has(r.operationId)||!!pending||!scope(true);receiptButtons.push({button:b,operationId:r.operationId});}receiptPanel.append(row);}
 };
 const resolveReceipt=r=>{if(uncertain?.kind==='forget'&&r.action==='forget-derived-information'&&r.status==='completed'&&r.artifacts.some(a=>a.owner==='native-memory'&&a.id===uncertain.id&&a.disposition==='payloadRemoved'))uncertain=null;};
 const resolveApply=()=>{
  const u=uncertain;if(u?.kind!=='apply'||!loaded||!loadedHistory)return false;const e=loadedHistory.find(e=>e.type==='correctionApplied'&&e.proposalRevision===u.proposalRevision),old=loaded.allRecords.find(m=>m.id===u.id),o=scope(),m=loaded.allRecords.find(m=>m.id===e?.correctionId);
  if(!o||!e||!old||old.status!=='superseded'||old.revision!==u.revision+1||old.supersededBy!==m?.id||!m||!eligible(m,o)||m.content!==u.content||m.correctionOf!==u.id||m.proposalRevision!==u.proposalRevision||m.sourceRevision!==u.revision||!receipts.some(r=>r.action==='revoke-processing'&&r.status==='completed'&&r.artifacts.some(a=>a.owner==='native-memory'&&a.id===u.id&&a.disposition==='withheld')))return false;
  uncertain=null;status.textContent='Explicit records, history and completed cleanup confirm replacement '+m.id+'. The original record and correction proposals are retained.';return true;
 };
 const checkRecovery=async()=>{
  const o=scope(true);if(!o||pending)return false;const t=ticket(o);
  try{const value=privacyValue(await perform(o,privacy(o)));if(!same(t))return false;receipts=value.receipts;retryBlocked.clear();for(const r of receipts)resolveReceipt(r);showReceipts();status.textContent='Recorded cleanup checked. Partial operations need an explicit retry of their recorded operation. Checking does not repeat correction or forgetting.';resolveApply();return true;}
  catch{if(same(t))status.textContent='Cleanup could not be checked. Do not repeat an unconfirmed operation or choose a new request identity.';return false;}
  finally{if(same(t))render();else if(t.epoch===epoch)invalidate();}
 };
 const refresh=async(guarded=false)=>{
  if(!guarded&&dirty()&&!uncertain&&draftCoordinator.requestNavigation){let result=false;const accepted=await draftCoordinator.requestNavigation({from:'library',to:'library-record-refresh',proceed:()=>{result=refresh(true);}});return accepted?await result:false;}
  const o=scope(true);if(!o||pending)return false;const t=ticket(o);review=null;reviewPanel.hidden=true;
  try{
   const v=await perform(o,base(o)+'/memories');if(!same(t))return false;
   if(v?.assistantId!==o.assistantId||!Array.isArray(v.memories)||v.memories.length>4096)throw Error('Invalid bounded inventory');const list=v.memories.map(m=>record(m,o));if(new Set(list.map(r=>r.id)).size!==list.length)throw Error('Duplicate records');
   const p=privacyValue(await perform(o,privacy(o)));if(!same(t))return false;loaded={records:list.slice(0,200),allRecords:list,relationshipRevision:p.revision};if(selected){selected=loaded.allRecords.find(r=>r.id===selected.id)??null;content.value='';loadedHistory=null;proposal=null;}ownerTicket=t;receipts=p.receipts;showReceipts();cards.replaceChildren();
   for(const r of loaded.records){const b=button(r.content||'Removed memory payload',()=>select(r),cards);b.setAttribute('aria-label','Select memory: '+(r.content.slice(0,120)||'Removed memory payload')+'. Record '+r.id);}
   onInspection();if(!same(t))return false;status.textContent='Current records checked. Showing '+loaded.records.length+' of '+list.length+' records (maximum 200 shown). Select one to review. Unsupported or ambiguous ownership is view-only.';return true;
  }catch{if(same(t)){loaded=null;cards.replaceChildren();selected=null;content.value='';status.textContent='Records could not be checked. Recorded cleanup remains separately reachable; do not repeat an uncertain write.';}return false;}
  finally{if(same(t))render();else if(t.epoch===epoch)invalidate();}
 };
 const select=(r,guarded=false)=>{if(!guarded&&dirty()&&selected?.id!==r.id&&draftCoordinator.requestNavigation){let result=false;return draftCoordinator.requestNavigation({from:'library',to:'library-memory-'+r.id,proceed:()=>{result=select(r,true);}}).then(ok=>ok&&result);}if(pending||uncertain||!same(ownerTicket)||!scope(true)||!loaded?.records.includes(r))return false;selected=r;content.value='';loadedHistory=null;proposal=null;review=null;reviewPanel.hidden=true;historyPanel.replaceChildren(make('p','Record '+r.id+' · '+r.status+' · '+r.content));status.textContent=eligible(r,scope())?'Selected record. Correction and forgetting require separate explicit review.':'View-only: legacy, foreign relationship, removed, visual and game records are not editable here.';render();return true;};
 const showReview=(kind,message,details={})=>{review={kind,ticket:ownerTicket,...details};reviewText.textContent=message;reviewPanel.hidden=false;render();return true;};
 const reviewProposal=()=>{
  if(pending||uncertain||!scope(true)||!same(ownerTicket)||!selected||!eligible(selected,scope())||!['active','candidate'].includes(selected.status))return false;
  const value=content.value.trim();if(!value||value.length>4000||value===selected.content)return false;
  return showReview('proposal','Confirm storing this correction proposal: '+value+'. This stores a durable proposal, not a replacement. The original and history remain. You must check stored history and separately apply it. There is no undo.',{id:selected.id,content:value,revision:selected.revision});
 };
 const checkHistory=async()=>{
  const o=scope(true),r=selected;if(!o||pending||!r||!same(ownerTicket))return false;const t=ticket(o);review=null;reviewPanel.hidden=true;
  try{const h=history(await perform(o,base(o)+'/memories/'+r.id+'/history'),o,r.id);if(!same(t)||selected!==r)return false;loadedHistory=h;proposal=h.filter(e=>e.type==='correctionProposed'&&typeof e.content==='string').at(-1)??null;
   historyPanel.replaceChildren(make('p','Original record: '+r.content));for(const e of h.slice(-50))historyPanel.append(make('p',e.type==='correctionProposed'?typeof e.content==='string'?'Stored proposal '+e.revision+': '+e.content:'Stored proposal '+e.revision+': payload removed':e.type==='correctionApplied'?'Correction applied; replacement '+e.correctionId:'History update '+e.revision));
   if(uncertain?.kind==='proposal'&&uncertain.id===r.id&&proposal?.content===uncertain.content&&proposal.actor===o.principalId)uncertain=null;
   const applied=h.find(e=>e.type==='correctionApplied'&&e.proposalRevision===uncertain?.proposalRevision);
   if(uncertain?.kind==='apply'&&applied){if(resolveApply())return true;status.textContent='History records a committed correction to '+applied.correctionId+'. Original history is retained. Check records and recorded cleanup explicitly; a cleanup failure is not proof the correction was unchanged.';return true;}
   if(proposal&&proposal.actor===o.principalId&&eligible(r,o)&&['active','candidate'].includes(r.status)&&!uncertain)return showReview('apply','Apply the latest stored proposal: '+proposal.content+'. This creates a new record ID and supersedes this original while retaining its content and history. No undo. Cancellation leaves the stored proposal unapplied.',{id:r.id,content:proposal.content,applyRevision:proposal.revision,revision:r.revision});
   status.textContent='History checked. Unconfirmed operations remain blocked until their result can be established; do not create another proposal blindly.';return true;
  }catch{if(same(t))status.textContent='History could not be checked. No proposal or apply request was repeated.';return false;}
  finally{if(same(t))render();else if(t.epoch===epoch)invalidate();}
 };
 const reviewForget=()=>{
  if(pending||uncertain||!scope(true)||!same(ownerTicket)||!selected||!eligible(selected,scope())||!loaded)return false;
  return showReview('forgetPreview',(selected.correctionOf?'This is a corrected child of '+selected.correctionOf+'. That earlier record and correction proposals in its history can retain the same text. ':'')+'Preview forgetting only selected record '+selected.id+': '+selected.content+'. No undo. Its dependent payloads may also be removed, use withheld and adapters quarantined. Only the selected record and its dependent information are targeted. Earlier versions and correction proposals in their history can remain. External copies are not erased. There is no undo.',{id:selected.id,revision:selected.revision});
 };
 const confirmReview=async()=>{
  const o=scope(true),r=review;if(!o||pending||!r||uncertain||!same(r.ticket)||selected?.id!==r.id||selected.revision!==r.revision)return false;
  review=null;reviewPanel.hidden=true;const t=r.ticket;
  try{
   if(r.kind==='proposal'){
    abandoned=false;uncertain={kind:'proposal',id:r.id,content:r.content};const v=await perform(o,base(o)+'/memories/'+r.id+'/correction','POST',{content:r.content});if(!same(t))return false;
    const h=history({assistantId:o.assistantId,memoryId:r.id,history:[v?.event]},o,r.id),e=h[0];if(v.applied!==false||v.reviewRequired!==true||e.type!=='correctionProposed'||e.content!==r.content||e.actor!==o.principalId)throw Error('Unconfirmed stored proposal');uncertain=null;proposal=e;content.value='';status.textContent='Correction proposal stored durably. The original is unchanged by this proposal. Review stored correction history explicitly before Apply.';
   }else if(r.kind==='apply'){
    abandoned=false;uncertain={kind:'apply',id:r.id,proposalRevision:r.applyRevision,content:r.content,revision:r.revision};const v=await perform(o,base(o)+'/memories/'+r.id+'/correction','POST',{applyRevision:r.applyRevision,expectedRevision:r.revision});if(!same(t))return false;
    const m=record(v?.memory,o);if(v.applied!==true||v.originalRetained!==true||m.id===r.id||m.content!==r.content||!eligible(m,o)||m.correctionOf!==r.id||m.proposalRevision!==r.applyRevision||m.sourceRevision!==r.revision||m.revision!==1)throw Error('Unconfirmed replacement');uncertain=null;clearPayload();status.textContent='Correction confirmed as new record '+m.id+'. The original content and history are retained. Check records and cleanup explicitly before another operation.';
   }else if(r.kind==='forgetPreview'){
    const request={action:'forget-derived-information',expectedRevision:loaded.relationshipRevision,idempotencyKey:win.crypto.randomUUID(),targets:[{kind:'memory',id:r.id,revision:r.revision}]};const v=await perform(o,privacy(o)+'/preview','POST',request);if(!same(t))return false;const p=v?.preview;
    if(v.effectsApplied!==false||p?.action!==request.action||p.actor!==o.principalId||p.assistantId!==o.assistantId||p.relationshipId!==o.relationship.id||p.idempotencyKey!==request.idempotencyKey||!Array.isArray(p.rootMemoryIds)||p.rootMemoryIds.length!==1||p.rootMemoryIds[0]!==r.id||!Array.isArray(p.memoryIds)||p.memoryIds.length>4096||!p.memoryIds.includes(r.id)||!p.memoryIds.every(uuid)||new Set(p.memoryIds).size!==p.memoryIds.length||!Array.isArray(p.recordIds)||p.recordIds.length>4096||!p.recordIds.every(uuid)||!Array.isArray(p.profileIds)||p.profileIds.length>4096||!p.profileIds.every(uuid)||!Array.isArray(p.rootRecordIds)||p.rootRecordIds.length!==0||!Array.isArray(p.rootProfileIds)||p.rootProfileIds.length!==0)throw Error('Invalid preview');
    showReview('forgetApply','Confirm forgetting selected record '+r.id+'. Preview includes '+p.memoryIds.length+' memory records, '+p.recordIds.length+' relationship records and '+p.profileIds.length+' profiles. Memory IDs: '+p.memoryIds.join(', ')+'. Relationship record IDs: '+p.recordIds.join(', ')+'. Profile IDs: '+p.profileIds.join(', ')+'. This preview shows currently identified dependencies of the selected record. Apply revalidates the exact root, revisions and request identity, and may also discover newly derived dependent information. Earlier versions and correction proposals in their history can remain. External copies are not erased. There is no undo. '+(selected.correctionOf?'Earlier record '+selected.correctionOf+' and its proposal history can retain the same text. ':'')+'This exact reviewed request will be applied.',{id:r.id,revision:r.revision,request});return true;
   }else if(r.kind==='forgetApply'){
    abandoned=false;uncertain={kind:'forget',id:r.id,request:r.request};const v=await perform(o,privacy(o),'POST',r.request);if(!same(t))return false;const rc=receipt(v?.receipt);if(rc.action!==r.request.action||rc.status==='completed'&&!rc.artifacts.some(a=>a.owner==='native-memory'&&a.id===r.id&&a.disposition==='payloadRemoved'))throw Error('Unconfirmed target removal');receipts=[rc];resolveReceipt(rc);if(rc.status==='partial')uncertain={kind:'forget',id:r.id,operationId:rc.operationId};showReceipts();clearPayload();status.textContent=rc.status==='partial'?'Forgetting was admitted but cleanup is partial. Affected use is withheld. Retry only this recorded cleanup explicitly.':'Recorded local forgetting completed. Content-free tombstones remain. Check current records explicitly; no undo or external-copy deletion is promised.';
   }else return false;
   return true;
  }catch{if(same(t))status.textContent=uncertain?'The operation result is unconfirmed or cleanup may be incomplete. A conflict can follow a committed correction. Check records, stored history and recorded cleanup explicitly. Do not repeat the write or create a new request identity.':'The preview could not be confirmed. No forgetting request was applied. Check current records explicitly before reviewing again.';return false;}
  finally{if(same(t))render();else if(t.epoch===epoch)invalidate();}
 };
 const retry=async r=>{
  const o=scope(true);if(!o||pending||!receipts.includes(r)||!r.retryRequired||retryBlocked.has(r.operationId))return false;const t=ticket(o);retryBlocked.add(r.operationId);
  try{const v=await perform(o,privacy(o)+'/retry','POST',{operationId:r.operationId});if(!same(t))return false;const rc=receipt(v?.receipt);if(rc.operationId!==r.operationId||rc.action!==r.action||rc.status==='completed'&&uncertain?.operationId===r.operationId&&uncertain.kind==='forget'&&!rc.artifacts.some(a=>a.owner==='native-memory'&&a.id===uncertain.id&&a.disposition==='payloadRemoved'))throw Error('Foreign retry receipt');retryBlocked.delete(r.operationId);receipts=receipts.map(old=>old===r?rc:old);resolveReceipt(rc);showReceipts();status.textContent=rc.status==='completed'?'Recorded cleanup completed locally. Check current records explicitly.':'Recorded cleanup remains partial. No new operation was created.';return true;}
  catch{if(same(t))status.textContent='Recorded cleanup result is unconfirmed. Check recorded cleanup explicitly before another retry.';return false;}
  finally{if(same(t)){showReceipts();render();}else if(t.epoch===epoch)invalidate();}
 };
 content.oninput=()=>{if(!scope(true)||!same(ownerTicket)){invalidate();return;}review=null;reviewPanel.hidden=true;render();};
 const draftOwner={id:'daily-memory-controls',destination:'library',scope:()=>{const o=scope();return o?key(o):null;},isDirty:()=>same(ownerTicket)&&dirty(),discard:()=>{if(pending)return false;content.value='';review=null;reviewPanel.hidden=true;if(uncertain){abandoned=true;}if(uncertain)status.textContent='Local edits discarded. The prior request remains unconfirmed; explicit readback is required before another write.';render();},focus:()=>{if(scope(true))content.focus();}};
 for(const name of events)win.addEventListener(name,invalidate);const visibility=()=>{if(doc.hidden)invalidate();};doc.addEventListener('visibilitychange',visibility);
 const dispose=()=>{if(disposed)return;disposed=true;invalidate();for(const name of events)win.removeEventListener(name,invalidate);doc.removeEventListener('visibilitychange',visibility);win.removeEventListener('pagehide',dispose);root.remove();};win.addEventListener('pagehide',dispose);invalidate();
 // initialLibrary is intentionally not an authority or write token. The existing
 // Library keeps its read-only view until the explicit current check above.
 void initialLibrary;
 return {mounted:true,refresh,invalidate,dispose,hasPendingChanges:()=>same(ownerTicket)&&dirty()};
}
