import {createAttentionPending} from './attention-pending.js';
const events=['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience'];
const fields=['principalId','sessionId','effectiveUserId','assistantId','profileId','profileRevision','endpointId','endpointRevision','sessionRevision','contextRef','contextGeneration','authorityRevision','epoch'];
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
const integer=value=>Number.isSafeInteger(value)&&value>=0;
const response=(value,owner,operation)=>{
 if(value?.schemaVersion!=='1.0.0'||value.relationshipId!==owner.relationship.id||value.operation!==operation||
  typeof value.activeStateChanged!=='boolean'||!Array.isArray(value.records)||value.records.length>128||
  !Array.isArray(value.explanations)||value.explanations.length>128||value.delivery!==null)throw Error('Unconfirmed Initiative response');
 // Keep only bounded configuration/record metadata. Never render delivery text,
 // explanation prose, source references or another relationship's records.
 for(const item of value.records)if(!item||!['configuration','opportunity','outcome'].includes(item.recordType)||item.assistantId!==owner.assistantId||item.userId!==owner.effectiveUserId||item.relationshipId!==owner.relationship.id)throw Error('Foreign Initiative record');
 if(value.activeConfigurationId!==null&&!uuid(value.activeConfigurationId))throw Error('Invalid active parent configuration');
 const configurations=value.records.filter(item=>item.recordType==='configuration'),ids=new Set();
 for(const item of configurations){
  if(!uuid(item.configurationId)||ids.has(item.configurationId)||!['draft','active','superseded'].includes(item.lifecycle)||!integer(item.revision)||item.revision<1||!integer(item.proactiveness)||item.proactiveness>11)throw Error('Invalid Initiative configuration');
  ids.add(item.configurationId);
  if((item.configurationId===value.activeConfigurationId)!==(item.lifecycle==='active'))throw Error('Conflicting Initiative configuration');
 }
 // activeConfigurationId belongs to the parent relationship configuration.
 // A valid active parent without an Initiative extension has no matching record;
 // historical extension records must not be mistaken for its current policy.
 const configuration=configurations.find(item=>item.configurationId===value.activeConfigurationId);
 if(operation==='temporaryMode'&&value.activeStateChanged!==true)throw Error('Unconfirmed temporary attention');
 return {configured:!!configuration,level:configuration?.proactiveness??null,recordedOpenings:value.records.filter(item=>item.recordType==='opportunity'&&item.sessionId===owner.sessionId).length};
};
// Retain ambiguity across UI retirement and owner remounts for this authentication.
const unresolvedAttention=new WeakMap();
const attentionKey=o=>JSON.stringify([o.principalId,o.effectiveUserId,o.sessionId,o.assistantId,o.relationship.id]);
const unconfirmedMessage='The previous attention change remains unconfirmed. Output was stopped locally. Do not repeat the command blindly; inspection cannot confirm temporary mode.';
const unknownSummary='Current temporary attention is not reported by this runtime. Check Initiative explicitly to inspect saved policy and recent opening records.';
const key=owner=>JSON.stringify([...fields.map(name=>owner[name]),owner.relationship,owner.binding.session.adminExpiresAt]);

// Session-only controls. The original Room owns output retirement; the existing
// Initiative API remains the only temporary-mode/policy authority.
export function installDailyInitiativeControls({anchor,api,capture,isCurrentOwner,authentication,controller,projection,room,draftCoordinator,document:doc=globalThis.document,window:win=globalThis.window}){
 const read=controller?.read,readState=controller?.readScopeState,readMetadata=projection?.readBindingMetadata,stop=room?.suspendInitiativeForScope,activity=room?.readActivityScope;
 const unresolved=unresolvedAttention.get(authentication)??new Set();if(authentication&&typeof authentication==='object')unresolvedAttention.set(authentication,unresolved);
 const journal=createAttentionPending({getItem:k=>win.sessionStorage.getItem(k),setItem:(k,v)=>win.sessionStorage.setItem(k,v)});
 let reservationFault=false,storageFault=false;
 const descriptor=o=>{try{const value=journal.get(o);storageFault=false;return value;}catch{storageFault=true;return null;}};
 const unknown=o=>{if(!o)return false;descriptor(o);if(storageFault||reservationFault)return true;try{return journal.hasFamily(o)||unresolved.has(attentionKey(o));}catch{storageFault=true;return true;}};
 const clearPending=(o,id)=>{journal.clear(o,id);unresolved.delete(attentionKey(o));};
 let disposed=false,epoch=0,pending=null,review=null,expiry=null,unregister=null,notice=null;
 const root=doc.createElement('section'),heading=doc.createElement('h3'),description=doc.createElement('p'),status=doc.createElement('p'),summary=doc.createElement('p'),check=doc.createElement('button'),quiet=doc.createElement('button'),clear=doc.createElement('button'),reviewPanel=doc.createElement('div'),reviewText=doc.createElement('p'),confirm=doc.createElement('button'),cancel=doc.createElement('button'),reconcile=doc.createElement('button');
 root.setAttribute('aria-label','Initiative and temporary attention');heading.textContent='Initiative & attention';
 description.textContent='Quiet pauses Initiative openings for this session. Clearing temporary attention keeps Initiative output off; no old opening resumes. Durable Initiative preferences are not edited here.';
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 for(const button of [check,reconcile,quiet,clear,confirm,cancel])button.type='button';
 check.textContent='Check Initiative';quiet.textContent='Quiet this session';clear.textContent='Clear temporary attention';confirm.textContent='Apply session attention';cancel.textContent='Keep current attention';reviewPanel.hidden=true;reviewPanel.append(reviewText,confirm,cancel);reconcile.textContent='Reconcile attention';root.append(heading,description,summary,status,check,reconcile,quiet,clear,reviewPanel);anchor.append(root);
 const scope=(interactive=false)=>{
  try{
   if(disposed||doc.hidden||!anchor.isConnected||anchor.hidden||interactive&&anchor.closest('[hidden],[inert]')||doc.documentElement?.dataset.audienceProtected==='true'||authentication?.mode!=='local-password'||win.lifestreamAuth!==authentication||win.lifestreamUserContext!==controller||win.lifestreamShellScope!==projection||controller?.read!==read||controller?.readScopeState!==readState||projection?.readBindingMetadata!==readMetadata||room?.suspendInitiativeForScope!==stop||room?.readActivityScope!==activity||typeof stop!=='function'||typeof activity!=='function')return null;
   const o=capture(),s=o?.binding?.session,r=o?.relationship;
   if(!o||authentication.session!==s||o.binding.controller!==controller||o.projection!==projection||o.principalId!==o.effectiveUserId||s?.principalId!==o.principalId||s?.sessionId!==o.sessionId||!['principalId','sessionId','assistantId','profileId','endpointId','contextRef'].every(n=>uuid(o[n]))||!fields.filter(n=>!n.endsWith('Id')&&!['contextRef'].includes(n)).every(n=>integer(o[n]))||!uuid(r?.id)||r.userId!==o.principalId||r.status!=='active'||!integer(r.revision)||isCurrentOwner(o)!==true)return null;
   // null is the original server's explicit persistent-owner deadline. Missing
   // or malformed deadlines do not become an indefinite administration grant.
   if(s.adminExpiresAt!==null&&(!Number.isFinite(Date.parse(s.adminExpiresAt))||Date.parse(s.adminExpiresAt)<=Date.now()))return null;
   const a=activity.call(room);
   if(!a||a.ended||!['principalId','effectiveUserId','sessionId','assistantId','contextGeneration','endpointId','sessionRevision'].every(n=>a[n]===o[n])||a.relationshipId!==r.id)return null;
   return o;
  }catch{return null;}
 };
 const ticket=o=>({epoch,key:key(o),session:o.binding.session,envelope:o.binding.envelope});
 const same=t=>{const o=scope();return !!t&&!!o&&t.epoch===epoch&&t.key===key(o)&&t.session===o.binding.session&&t.envelope===o.binding.envelope;};
 // Unconfirmed remote results block repeat commands, but are not unsent edits.
 const dirty=()=>!!review||!!pending?.mutation;
 const render=()=>{const o=scope(true),allowed=!!o,blocked=!allowed||!!pending;if(allowed&&!pending&&unknown(o))status.textContent=storageFault||reservationFault?'Attention recovery storage is unavailable. No attention command can be sent.':notice??unconfirmedMessage;check.disabled=blocked;reconcile.disabled=blocked||!o||!descriptor(o); quiet.disabled=clear.disabled=blocked||unknown(o);confirm.disabled=blocked||!review||!same(review.ticket);cancel.disabled=!!pending;root.setAttribute('aria-busy',String(!!pending));};
 const clearReview=()=>{review=null;reviewPanel.hidden=true;reviewText.textContent='';};
 const armExpiry=o=>{clearTimeout(expiry);expiry=null;if(o.binding.session.adminExpiresAt!==null){expiry=setTimeout(invalidate,Math.min(2147483647,Math.max(0,Date.parse(o.binding.session.adminExpiresAt)-Date.now())));expiry.unref?.();}};
 const invalidate=()=>{notice=null;unregister?.();unregister=null;epoch++;pending?.abort.abort();pending=null;clearTimeout(expiry);expiry=null;clearReview();summary.textContent=unknownSummary;status.textContent='No session attention change has been requested in this view.';if(!disposed)unregister=draftCoordinator.register(draftOwner);render();};
 const request=async(o,body,mutation,receipt=false)=>{
  const operation={ticket:ticket(o),abort:new AbortController(),mutation};pending=operation;armExpiry(o);render();let timer;
  try{return await Promise.race([Promise.resolve().then(()=>{if(pending!==operation||!same(operation.ticket)||!scope(true))throw Error('Retired Initiative request');if(mutation){try{journal.reserve(o,body.mode,body.idempotencyKey);}catch(error){reservationFault=true;throw error;}unresolved.add(attentionKey(o));if(!same(operation.ticket)||!scope(true))throw Error('Retired attention reservation');}return api('/api/admin/v1/assistants/'+o.assistantId+'/relationships/'+o.relationship.id+(receipt?'/initiative/attention-receipts/v1':'/initiative/v1'),{method:'POST',body:JSON.stringify({schemaVersion:'1.0.0',...body}),signal:operation.abort.signal});}),new Promise((_,reject)=>{timer=setTimeout(()=>{operation.abort.abort();reject(Error('Initiative request deadline'));},6000);})]);}
  finally{clearTimeout(timer);if(pending===operation)pending=null;}
 };
 const refresh=async()=>{
  if(pending)return false;const o=scope(true);if(!o){if(!scope())invalidate();return false;}const t=ticket(o);clearReview();status.textContent='Checking Initiative…';
  try{const value=response(await request(o,{operation:'inspect'},false),o,'inspect');if(!same(t))return false;summary.textContent=(value.configured?'Saved Initiative level: '+value.level+' of 11.':'No active Initiative configuration is reported.')+' Recorded openings in this session: '+value.recordedOpenings+'. Temporary attention is not included in this snapshot.';status.textContent=unknown(o)?'The previous attention change remains unconfirmed. Inspection does not reconcile or repeat it.':'Initiative inspected. Output, microphone and durable preferences are unchanged.';return true;}
  catch{if(same(t))status.textContent='Initiative could not be checked. '+(unknown(o)?'The previous attention change remains unconfirmed. ':'')+'No attention command was sent by this check.';return false;}
  finally{if(same(t))render();else if(t.epoch===epoch)invalidate();}
 };
 const begin=mode=>{
  const o=scope(true);if(!o||pending||unknown(o))return false;review={mode,ticket:ticket(o)};reviewText.textContent=mode==='quiet'?'Stop current Initiative output and apply Quiet to this session until cleared or the host restarts?':'Stop current Initiative output and clear temporary attention for this session? Initiative output stays off and old openings do not resume.';reviewPanel.hidden=false;render();return true;
 };
 const save=async()=>{
  const r=review,o=scope(true);if(!r||!o||pending||unknown(o)||!same(r.ticket))return false;
  clearReview();const operation={ticket:r.ticket,abort:new AbortController(),mutation:true};pending=operation;armExpiry(o);render();
  let stopTimer,command,confirmed=false;
  try{
   const stopped=await Promise.race([Promise.resolve().then(()=>{if(pending!==operation||!same(r.ticket)||!scope(true))throw Error('Retired output request');return stop.call(room,o,operation.abort.signal);}),new Promise((_,reject)=>{stopTimer=setTimeout(()=>{operation.abort.abort();reject(Error('Output retirement deadline'));},6000);})]);clearTimeout(stopTimer);
   if(stopped!==true||pending!==operation||!same(r.ticket))throw Error('Output owner changed');
   pending=null;
   command={operation:'temporaryMode',idempotencyKey:crypto.randomUUID(),sessionId:o.sessionId,mode:r.mode,endsAt:null,dimensions:null};
   // A receipt is a point-in-time snapshot; a new attempt makes it stale even
   // when its reply is lost. Do not retain it as a current-mode claim.
   summary.textContent=unknownSummary;
   response(await request(o,command,true),o,'temporaryMode');confirmed=true;
   if(!same(r.ticket))return false;
   clearPending(o,command.idempotencyKey);
   status.textContent=r.mode==='quiet'?'Quiet confirmed for this session. It ends when cleared or the host restarts.':'Temporary attention cleared. Initiative output remains off; no old opening resumes.';return true;
  }catch(error){if(same(r.ticket)){if(confirmed)notice='The server confirmed the attention change, but the local recovery marker could not be cleared. Further attention changes remain blocked.';// HTTP refusal can follow a lost committed reply or transport retry; it is not proof of non-application.
   status.textContent=unknown(o)?notice??unconfirmedMessage:'The attention change was not confirmed. No temporary-mode command is sent if the original output owner cannot be stopped.';}return false;}
  finally{clearTimeout(stopTimer);if(pending===operation)pending=null;if(same(r.ticket))render();else if(r.ticket.epoch===epoch)invalidate();}
 };
 const recover=async()=>{
  const o=scope(true),row=o&&descriptor(o);if(!o||!row||pending)return false;const t=ticket(o);clearReview();status.textContent='Inspecting the previous attention processing marker…';
  try{
   const value=await request(o,{idempotencyKey:row.idempotencyKey,sessionId:row.sessionId,endpointId:row.endpointId,endpointRevision:row.endpointRevision,sessionRevision:row.sessionRevision,mode:row.mode},false,true);
   if(!same(t))return false;
   if(value?.schemaVersion!=='1.0.0'||value.relationshipId!==o.relationship.id||value.sessionId!==o.sessionId||['endpointId','endpointRevision','sessionRevision'].some(k=>value[k]!==row[k])||value.idempotencyKey!==row.idempotencyKey||value.mode!==row.mode||value.mutationDispatched!==false||!['recorded','unknown','unavailable'].includes(value.state)||!['quiet','clear','companionship'].includes(value.currentMode)||value.endsAt!==null&&(!Number.isFinite(Date.parse(value.endsAt))||Date.parse(value.endsAt)<=Date.now()))throw Error('Unverifiable attention receipt');
   if(value.state!=='recorded'){notice='The previous attention processing marker is '+value.state+'. It may still complete. No command was repeated; attention changes remain blocked.';status.textContent=notice;return false;}
   clearPending(o,row.idempotencyKey);
   summary.textContent='Current temporary attention: '+value.currentMode+(value.endsAt?' until '+value.endsAt:'.')+' This is a fresh host snapshot, not the historical command outcome. A host restart clears temporary modes.';
   status.textContent='The prior processing marker was found. Its original success or reply is not reconstructed. No attention command or output was sent. Review any new change explicitly.';return true;
  }catch{if(same(t)){notice='Attention could not be reconciled. The previous command remains fenced and was not repeated.';status.textContent=notice;}return false;}
  finally{if(same(t))render();else if(t.epoch===epoch)invalidate();}
 };
 reconcile.onclick=event=>event?.isTrusted===true?recover():false;
 check.onclick=event=>event?.isTrusted===true?refresh():false;quiet.onclick=event=>event?.isTrusted===true?begin('quiet'):false;clear.onclick=event=>event?.isTrusted===true?begin('clear'):false;confirm.onclick=event=>event?.isTrusted===true?save():false;cancel.onclick=()=>{if(!pending){clearReview();render();}};
 const draftOwner={id:'daily-initiative-attention',destination:'settings',scope:()=>{const o=scope();return o?key(o):null;},isDirty:dirty,discard:()=>{if(pending)return false;clearReview();render();},focus:()=>{if(scope())quiet.focus();}};
 for(const name of events)win.addEventListener(name,invalidate);
 const visibility=()=>{if(doc.hidden)invalidate();};doc.addEventListener('visibilitychange',visibility);
 const dispose=()=>{if(disposed)return;disposed=true;invalidate();unregister?.();for(const name of events)win.removeEventListener(name,invalidate);doc.removeEventListener('visibilitychange',visibility);win.removeEventListener('pagehide',dispose);root.remove();};win.addEventListener('pagehide',dispose);invalidate();
 return {refresh,invalidate,dispose,refreshControls:render,available:()=>!!scope(true),open({isCurrent=()=>true}={}){if(!isCurrent()||!scope(true))return false;render();root.scrollIntoView({block:'nearest'});check.focus();return isCurrent();}};
}
