const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const revision=value=>Number.isSafeInteger(value)&&value>=0;
const object=value=>!!value&&typeof value==='object';
const unavailable=()=>({id:'relationship',state:'unavailable',basis:'unavailable'});
const events=['lifestream-auth','lifestream-user-context','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience','lifestream-effective-subject'];

// These are the existing Console relationship list/start APIs. Only bounded
// metadata is retained here; candidate content and persona are never rendered.
function metadata(value,scope){
 if(value?.assistantId!==scope.assistantId||!Array.isArray(value.relationships)||value.relationships.length>1)throw Error();
 if(value.relationships.length===0)return Object.freeze({state:'pending',relationshipId:null,revision:null,pending:0});
 const row=value.relationships[0];
 if(!uuid(row?.relationshipId)||row.assistantId!==scope.assistantId||row.userId!==scope.effectiveUserId||!revision(row.revision)||row.revision<1||!['active','skipped'].includes(row.status)||!Array.isArray(row.candidates)||row.candidates.length>256||row.candidates.some(item=>!item||!['pending','approved','rejected','superseded','forgotten'].includes(item.status)))throw Error();
 return Object.freeze({state:row.status==='skipped'?'skipped':row.candidates.some(item=>item.status==='pending')?'pending':'started',relationshipId:row.relationshipId,revision:row.revision,pending:row.candidates.filter(item=>item.status==='pending').length});
}

export function installDailyRelationshipSetupNavigation({anchor,api,capture=()=>null,isCurrentOwner=()=>false,requestNavigation,navigateConversation,onChanged=()=>{},document:doc=globalThis.document,window:win=globalThis.window}){
 let disposed=false,epoch=0,sequence=0,openSequence=0,binding=null,checked=null,busy=false,reviewIntent=null,message='';
 const root=doc.createElement('section'),heading=doc.createElement('h3'),summary=doc.createElement('p'),review=doc.createElement('button'),panel=doc.createElement('section'),status=doc.createElement('p'),refreshButton=doc.createElement('button'),start=doc.createElement('button'),skip=doc.createElement('button'),skipReason=doc.createElement('p'),conversation=doc.createElement('button');
 root.setAttribute('aria-label','Relationship setup availability');heading.textContent='Relationship setup';summary.setAttribute('role','status');review.textContent='Review relationship setup';status.setAttribute('role','status');status.setAttribute('aria-live','polite');refreshButton.textContent='Refresh relationship setup';start.textContent='Start relationship review';skip.textContent='Skip bootstrap';conversation.textContent='Return to conversation';
 for(const button of [review,refreshButton,start,skip,conversation])button.type='button';panel.hidden=true;panel.append(status,refreshButton,start,skip,skipReason,conversation);root.append(heading,summary,review,panel);anchor.append(root);
 const visible=()=>!disposed&&anchor.isConnected&&!anchor.hidden&&!anchor.closest('[hidden],[inert]')&&!doc.hidden&&doc.documentElement?.dataset.audienceProtected!=='true';
 const captured=()=>{
  try{const scope=capture();return visible()&&scope&&scope.principalId===scope.effectiveUserId&&object(scope.binding)&&object(scope.projection)&&['principalId','sessionId','effectiveUserId','endpointId','assistantId','profileId','contextRef'].every(key=>uuid(scope[key]))&&['sessionRevision','endpointRevision','profileRevision','contextGeneration','authorityRevision','epoch'].every(key=>revision(scope[key]))&&isCurrentOwner(scope)===true?scope:null;}catch{return null;}
 };
 const scopeKey=scope=>scope?JSON.stringify(['principalId','sessionId','effectiveUserId','endpointId','assistantId','profileId','contextRef','sessionRevision','endpointRevision','profileRevision','contextGeneration','authorityRevision','epoch'].map(key=>scope[key])):null;
 const same=(a,b)=>!!a&&!!b&&a.projection===b.projection&&scopeKey(a)===scopeKey(b);
 const caller=intent=>{try{return intent?.isCurrent()===true;}catch{return false;}};
 const retire=()=>{epoch++;sequence++;openSequence++;checked=null;busy=false;reviewIntent=null;panel.hidden=true;message='';};
 const sync=()=>{const next=captured();let original=false;try{original=!!binding&&isCurrentOwner(binding)===true;}catch{}if(!same(binding,next)||!original){retire();binding=next;}return binding;};
 const current=ticket=>{
  if(disposed||ticket.epoch!==epoch||!caller(ticket.intent))return false;
  let original=false;try{original=isCurrentOwner(ticket.scope)===true;}catch{}
  return original&&same(ticket.scope,captured());
 };
 const retireStale=ticket=>{if(ticket.epoch===epoch){retire();binding=captured();render();}};
 const text=()=>!binding?'Relationship setup is unavailable. Use your own current account in an unprotected session to review it.':!checked?'Relationship setup is unavailable until explicitly checked.':checked.state==='skipped'?'Bootstrap was durably skipped in the existing owner. This view does not reactivate it.':checked.state==='pending'?checked.relationshipId?'Relationship setup has pending candidate review. Detailed intake review is unavailable in this view.':'Relationship setup is pending. No relationship review has been started.':'Relationship review is started. Existing accepted context stays unchanged.';
 function render(){
  const ready=!!binding&&!disposed;summary.textContent=text();status.textContent=message||text();root.setAttribute('aria-busy',String(busy));review.disabled=!ready||busy;refreshButton.disabled=!ready||busy;start.disabled=!ready||busy||!checked||checked.relationshipId!==null;conversation.disabled=!ready||busy||typeof navigateConversation!=='function';skip.disabled=true;
  skipReason.textContent=checked?.state==='skipped'?'Bootstrap is already skipped. Checklist “skip this reminder” changes only reminders.':checked?.relationshipId?'Durable bootstrap skip is unavailable here: it would change this existing active relationship and suppress its context. Checklist “skip this reminder” changes only reminders.':'Durable bootstrap skip requires an existing relationship. This view does not create one merely to skip it. You can skip the checklist reminder and keep using text conversation.';
 }
 const ticketFor=intent=>{const scope=sync();render();if(!scope||!caller(intent))return null;return {scope,intent,epoch};};
 const listPath=scope=>'/api/admin/v1/assistants/'+scope.assistantId+'/relationships';
 const fact=scope=>!checked?unavailable():{id:'relationship',state:checked.state==='pending'?'missing':'complete',basis:JSON.stringify([scope.effectiveUserId,scope.assistantId,checked.relationshipId,checked.revision,checked.state,checked.pending])};
 const load=async ticket=>{
  if(!current(ticket))throw Error();const result=await api(listPath(ticket.scope));if(!current(ticket))throw Error();return metadata(result,ticket.scope);
 };
 const readFact=async intent=>{
  const ticket=ticketFor(intent);if(!ticket||busy)return unavailable();const readSequence=++sequence;busy=true;checked=null;message='Checking relationship setup…';render();
  try{const next=await load(ticket);if(!current(ticket)||readSequence!==sequence)return unavailable();checked=next;message='';return fact(ticket.scope);}
  catch{if(ticket.epoch===epoch&&readSequence===sequence){checked=null;message='Relationship setup is unavailable. Your relationship was not changed.';}return unavailable();}
  finally{if(ticket.epoch===epoch&&readSequence===sequence){if(!current(ticket))retireStale(ticket);else{busy=false;render();}}}
 };
 const refresh=async(intent=reviewIntent)=>(await readFact(intent)).state!=='unavailable';
 const open=async intent=>{
  const ticket=ticketFor(intent);if(!ticket||typeof requestNavigation!=='function')return false;const navigation=++openSequence;let opening=null;
  const guarded={isCurrent:()=>navigation===openSequence&&current(ticket)};
  try{
   const accepted=await requestNavigation({from:'settings',to:'relationship-setup',isCurrent:guarded.isCurrent,proceed:()=>{
    if(opening||!guarded.isCurrent())return;reviewIntent=guarded;panel.hidden=false;opening=readFact(guarded);
   }});
   if(accepted===false||!opening||!guarded.isCurrent()){if(navigation===openSequence)retireStale(ticket);return false;}
   await opening;
   if(!guarded.isCurrent()){if(navigation===openSequence)retireStale(ticket);return false;}
   // A current read-only unavailable explanation can still be reviewed.
   return true;
  }catch{if(navigation===openSequence)retireStale(ticket);return false;}
 };
 const startReview=async()=>{
  const ticket=ticketFor(reviewIntent);if(!ticket||panel.hidden||busy||!checked||checked.relationshipId!==null)return false;const operation=++sequence;busy=true;message='Checking the current relationship before starting…';render();let sent=false;
  try{
   const latest=await load(ticket);if(!current(ticket)||operation!==sequence)return false;
   if(latest.relationshipId!==null){checked=latest;message='An existing relationship is available. It has not been changed.';return false;}
   // Original start API is idempotent by owner/Assistant and never overwrites
   // a relationship created elsewhere between this GET and the explicit POST.
   sent=true;const result=await api(listPath(ticket.scope),{method:'POST',body:'{}'});
   if(!current(ticket)||operation!==sequence)return false;
   const next=metadata({assistantId:ticket.scope.assistantId,relationships:[result?.relationship]},ticket.scope);
   if(next.relationshipId===null)throw Error();checked=next;message='Relationship review is available. No candidates, intake or persona were changed.';
   try{onChanged();}catch{}return true;
  }catch{if(ticket.epoch===epoch&&operation===sequence){checked=null;message=sent?'The start outcome is unconfirmed. Refresh this original account before taking another action.':'Relationship setup is unavailable. No start request was sent.';}return false;}
  finally{if(ticket.epoch===epoch&&operation===sequence){if(!current(ticket))retireStale(ticket);else{busy=false;render();}}}
 };
 const returnToConversation=async()=>{
  const ticket=ticketFor(reviewIntent);if(!ticket||busy||typeof navigateConversation!=='function')return false;
  try{if(!current(ticket))return false;const result=await navigateConversation({isCurrent:()=>current(ticket)});return result!==false&&current(ticket);}catch{return false;}
 };
 const invalidate=()=>{retire();binding=captured();render();};
 const dispose=()=>{if(disposed)return;disposed=true;retire();binding=null;for(const name of events)win.removeEventListener(name,invalidate);doc.removeEventListener('visibilitychange',invalidate);win.removeEventListener('pagehide',dispose);root.remove();};
 review.onclick=()=>open({isCurrent:()=>true});refreshButton.onclick=()=>refresh();start.onclick=startReview;conversation.onclick=returnToConversation;
 for(const name of events)win.addEventListener(name,invalidate);doc.addEventListener('visibilitychange',invalidate);win.addEventListener('pagehide',dispose);sync();render();
 return {available(){sync();render();return !!binding;},readFact,open,refresh,startReview,returnToConversation,invalidate,dispose,
  destination(id){return id==='relationship'&&this.available()?{state:'supported',open}:{state:'unavailable'};},
  snapshot(){sync();render();return {available:!!binding,state:checked?.state??'unavailable',busy,reviewOpen:!panel.hidden,durableSkipAvailable:false};}
 };
}
