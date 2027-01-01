import {createSubmissionRecovery,deliveryPin,readDeliveryResult} from '../../daily-web/owners/conversation-delivery.js';
import {readReactionViews,validReactionView} from '../../daily-web/owners/message-reactions.js';
import {admitUnifiedDesktopProducer,unifiedDesktopConsumerPins} from '../../daily-web/owners/unified-desktop-contracts.js';
const pin=unifiedDesktopConsumerPins['conversation-history'];
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(x);
const stale=()=>Error('Conversation or privacy state changed.');

// A valid history response can advertise the delivery companion. Both
// contracts and the current signed-in subject must match before using it.
export function mobileDeliveryGeneration(value,session){
 const c=value?.context;
 if(!session||!admitUnifiedDesktopProducer('effective-subject',value?.producerPin)||
    value.impersonating!==false||!uuid(session.principalId)||!uuid(session.sessionId)||
    c?.actorId!==session.principalId||c.effectiveUserId!==session.principalId||
    c.authenticatedSessionId!==session.sessionId||!Number.isSafeInteger(c.generation)||c.generation<0)return null;
 return c.generation;
}

export function createMobileSubmissionRecovery({read,api,show,settled,storage}){
 // The shared owner persists only a scoped request reference. It never
 // resubmits during restore or a status check.
 const send=async(operation,payload)=>{
  const scope=read();
  if(!scope||!['lookupSubmission','unsettledSubmissions'].includes(operation))throw stale();
  const args={...payload,conversationId:scope.conversationId};
  const value=await api('/api/runtime/v1/conversations',{producerPin:deliveryPin,request:{
   schemaVersion:'1.0.0',operationId:crypto.randomUUID(),operation,payload:args}});
  if(JSON.stringify(read())!==JSON.stringify(scope))throw stale();
  return readDeliveryResult(value,scope,operation,args);
 };
 return createSubmissionRecovery({read,send,show,settled,storage});
}

// All authority and retention decisions belong to the server. This owner holds
// only bounded, foreground presentation state; it never retries an unknown write.
export function createMobileHistory({api,owner,current,afterSelect=async()=>{},id=()=>crypto.randomUUID()}){
 let generation=0,pending=null;
 const invalidate=()=>{generation++;};
 const ticket=()=>{const value=owner();if(!value||!uuid(value.assistantId)||!uuid(value.principalId))throw stale();return {generation,value};};
 const valid=t=>t.generation===generation&&current(t.value);
 const check=t=>{if(!valid(t))throw stale();};
 const envelope=(operation,payload,write=false)=>({producerPin:pin,request:{schemaVersion:'1.0.0',operation,operationId:id(),...(write?{idempotencyKey:id()}:{}),payload}});
 const call=async(body,t)=>{const response=await api('/api/runtime/v1/conversations',body);check(t);if(!admitUnifiedDesktopProducer('conversation-history',response?.producerPin))throw Error('Conversation history is incompatible.');if(response.error)throw Error('Conversation history is unavailable.');
  if(body.request.operation==='page')t.delivery=admitUnifiedDesktopProducer('conversation-delivery',response.deliveryPin);
  return response.result;
 };
 const summary=(v,t)=>v&&uuid(v.conversationId)&&v.assistantId===t.value.assistantId&&v.effectiveUserId===t.value.principalId&&typeof v.title==='string'&&v.title.length<=160;
 async function timeline(conversationId,cursor,t){
  const page=await call(envelope('page',{conversationId,direction:'older',pageSize:50,...(cursor?{cursor}:{})}),t);
  if(page?.conversationId!==conversationId||!Array.isArray(page.entries)||page.entries.length>50||page.entries.some(e=>e.conversationId!==conversationId||e.effectiveUserId!==t.value.principalId||!uuid(e.entryId)||!['human','assistant','system'].includes(e.speaker)||!['text','voice'].includes(e.modality)||!['retained','redacted','unavailable'].includes(e.content?.state)||e.content.state==='retained'&&(typeof e.content.text!=='string'||e.content.text.length>32768)))throw Error('Invalid conversation history.');
  const ids=new Set(), turns=new Set();
  for(const entry of page.entries){
   if(ids.has(entry.entryId))throw Error('Duplicate history entry.');
   ids.add(entry.entryId);
   if(entry.modality==='text'&&entry.speaker==='assistant'&&uuid(entry.turnId)){
    if(turns.has(entry.turnId))throw Error('Ambiguous saved turn.');
    turns.add(entry.turnId);
   }
  }
  const next=page.nextCursor??null;if(next!==null&&(typeof next!=='string'||next.length>2048||next===cursor))throw Error('Invalid history cursor.');
  let entries=page.entries;const turnIds=entries.filter(entry=>entry.speaker==='assistant'&&entry.modality==='text'&&entry.state==='completed'&&entry.content.state==='retained'&&uuid(entry.turnId)).map(entry=>entry.turnId);
  if(turnIds.length){try{
   const reply=await api('/api/runtime/v1/list-surfaces',{conversationId,turnIds,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone});check(t);
   if(Array.isArray(reply?.surfaces)&&reply.surfaces.length<=turnIds.length&&new Set(reply.surfaces.map(row=>row.turnId)).size===reply.surfaces.length&&reply.surfaces.every(row=>turnIds.includes(row.turnId)&&Array.isArray(row.messages)&&row.messages.length<=4)&&JSON.stringify(reply).length<=512*1024){const surfaces=new Map(reply.surfaces.map(row=>[row.turnId,row]));entries=entries.map(entry=>entry.speaker==='assistant'&&surfaces.has(entry.turnId)?{...entry,listSurface:surfaces.get(entry.turnId).messages,listPresentation:surfaces.get(entry.turnId).listPresentation}:entry);}
  }catch{check(t);/* Older server or unavailable surface: retain the admitted text only. */}}
  try{const views=await readReactionViews(entries,async request=>{const response=await api('/api/runtime/v1/conversations/reactions',{schemaVersion:'1.0.0',producerPin:pin,conversationId,...request});check(t);if(!admitUnifiedDesktopProducer('conversation-history',response?.producerPin))throw Error('Invalid reaction producer.');return response;});entries=entries.map(row=>({...row,reaction:views.get(row.entryId)??null}));}catch{check(t);}
  return {entries,cursor:next,...(t.delivery?{delivery:true}:{})};
 }
 // The server owns retention and the selected chat. This operation reads only:
 // no create/select, inference request or optimistic history append.
 async function readSelected(expected=null){
  const t=ticket(),session=await api('/api/runtime/v1/session-context');check(t);
  const selected=session.selectedConversation;
  if(session.ended||!Number.isSafeInteger(session.revision))throw stale();
  if(!selected)return null;
  if(selected.effectiveUserId!==t.value.principalId)throw stale();
  if(selected.assistantId!==t.value.assistantId)return null;
  if(!summary(selected,t)||expected&&selected.conversationId!==expected)throw stale();
  const page=await timeline(selected.conversationId,null,t);
  const after=await api('/api/runtime/v1/session-context');check(t);
  if(after.ended||after.revision!==session.revision||!summary(after.selectedConversation,t)||after.selectedConversation.conversationId!==selected.conversationId)throw stale();
  return {selected,...page};
 }
 async function older(conversationId,cursor){const t=ticket();if(!uuid(conversationId)||typeof cursor!=='string'||!cursor||cursor.length>2048)throw Error('No older messages are available.');const session=await api('/api/runtime/v1/session-context');check(t);if(session.selectedConversation?.conversationId!==conversationId||!summary(session.selectedConversation,t))throw stale();return timeline(conversationId,cursor,t);}
 async function listAll(){
  const t=ticket(),items=[],ids=new Set();
  for(const filter of ['pinned','recent','archived']){let cursor=null;const cursors=new Set();do{const result=await call(envelope('list',{assistantId:t.value.assistantId,filter,pageSize:50,...(cursor?{cursor}:{})}),t);if(!Array.isArray(result?.conversations)||result.conversations.length>50||!result.conversations.every(v=>summary(v,t)))throw Error('Invalid conversation list.');for(const item of result.conversations)if(!ids.has(item.conversationId)){ids.add(item.conversationId);items.push(item);if(items.length>1000)throw Error('Conversation list is too large.');}cursor=result.nextCursor??null;if(cursor!==null&&(typeof cursor!=='string'||cursor.length>2048||cursors.has(cursor)))throw Error('Invalid history cursor.');if(cursor)cursors.add(cursor);}while(cursor);}
  return items;
 }
 async function view(){
  const t=ticket(),session=await api('/api/runtime/v1/session-context');check(t);
  if(session.ended||!Number.isSafeInteger(session.revision))throw stale();
  const conversations=[],seen=new Set();let cursor=null;
  do{const list=await call(envelope('list',{assistantId:t.value.assistantId,filter:'recent',pageSize:50,...(cursor?{cursor}:{})}),t);
   if(!Array.isArray(list?.conversations)||list.conversations.length>50||!list.conversations.every(v=>summary(v,t))||conversations.length+list.conversations.length>1000)throw Error('Invalid conversation list.');
   conversations.push(...list.conversations);cursor=list.nextCursor??null;if(cursor!==null&&(typeof cursor!=='string'||cursor.length>2048||seen.has(cursor)))throw Error('Invalid conversation list cursor.');if(cursor)seen.add(cursor);
  }while(cursor);
  const candidate=session.selectedConversation,selected=candidate&&summary(candidate,t)?candidate:null;
  if(candidate&&candidate.effectiveUserId!==t.value.principalId)throw Error('The selected conversation belongs to a different account.');
  const page=selected?await timeline(selected.conversationId,null,t):{entries:[],cursor:null};
  let reconciliation=null,reconciledConversationId=null;
  if(pending?.kind==='creation'){
   const result=await call(envelope('getOperation',{targetOperationId:pending.operationId}),t);
   if(result?.operationId!==pending.operationId||!['completed','rejected','accepted','unknown'].includes(result.status))throw Error('Conversation creation status could not be confirmed.');
   if(result.status==='completed'){
    if(!uuid(result.conversationId)||!conversations.some(item=>item.conversationId===result.conversationId))throw Error('Created conversation could not be confirmed.');
    reconciliation='created';reconciledConversationId=result.conversationId;pending=null;
   }else if(result.status==='rejected'||result.status==='unknown'&&pending.definitiveResponse){reconciliation='not_created';pending=null;}
   else reconciliation='pending';
  }else if(pending?.kind==='selection'){
   if(selected?.conversationId===pending.conversationId){reconciliation='selected';pending=null;}
   else if(pending.definitiveResponse){reconciliation='not_selected';pending=null;}
   else reconciliation='pending';
  }
  return {session,list:conversations,selected,...page,reconciliation,reconciledConversationId};
 }
 async function select(conversationId){
  if(pending)throw Error('Reopen conversations to confirm the previous change.');const t=ticket();if(!uuid(conversationId))throw Error('Choose a conversation.');
  const session=await api('/api/runtime/v1/session-context');check(t);if(!Number.isSafeInteger(session.revision)||session.ended)throw stale();
  pending={kind:'selection',conversationId};
  const body={producerPin:pin,conversationId,assistantId:t.value.assistantId,expectedSessionRevision:session.revision};let result;
  try{for(let attempt=0;;attempt++){try{result=await api('/api/runtime/v1/conversations/select',body);break;}catch(error){if(error.status===409&&error.code==='history_selection_busy'&&attempt===0){await new Promise(resolve=>setTimeout(resolve,250));check(t);continue;}throw error;}}}catch(error){if(pending?.kind==='selection'&&error.status===409&&error.code==='history_selection_busy'){pending=null;throw Error('The previous conversation is still stopping. Try selecting again.');}if(pending?.kind==='selection'&&Number.isInteger(error.status)&&error.status>=400&&error.status<500&&![408,425].includes(error.status))pending.definitiveResponse=true;throw error;}check(t);
  if(!admitUnifiedDesktopProducer('conversation-history',result?.producerPin)||result.conversationId!==conversationId||!Number.isSafeInteger(result.sessionRevision)||result.sessionRevision<session.revision||(!result.audienceRenewalRequired&&!summary(result.conversation,t)))throw Error('Conversation selection could not be confirmed.');
  await afterSelect();check(t);const state=await readSelected(conversationId);if(state?.selected?.conversationId!==conversationId){pending={kind:'selection',conversationId};throw Error('The selected conversation could not be confirmed.');}pending=null;return state;
 }
 async function create(title){
  if(pending)throw Error('Reopen conversations to confirm the previous change.');const t=ticket();title=title.trim();if(!title||title.length>160)throw Error('Enter a conversation name.');
  const body=envelope('create',{assistantId:t.value.assistantId,title},true);pending={kind:'creation',operationId:body.request.operationId};
  let result;try{result=await call(body,t);}catch(error){if(pending?.kind==='creation'&&Number.isInteger(error.status)&&error.status>=400&&error.status<500&&![408,425].includes(error.status))pending.definitiveResponse=true;throw error;}if(result?.status!=='completed'||!uuid(result.conversationId))throw Error('Conversation creation could not be confirmed.');
  pending=null;return select(result.conversationId);
 }
 async function changeReaction(entry,operation,value){
  const t=ticket();if(!validReactionView(entry.reaction))throw stale();const session=await api('/api/runtime/v1/session-context');check(t);
  if(!summary(session.selectedConversation,t)||session.selectedConversation.conversationId!==entry.conversationId)throw stale();
  const result=await api('/api/runtime/v1/conversations/reactions',{schemaVersion:'1.0.0',producerPin:pin,conversationId:entry.conversationId,entryId:entry.entryId,expectedRevision:entry.revision,expectedFeedbackRevision:entry.reaction.revision,operation,value});check(t);
  if(!admitUnifiedDesktopProducer('conversation-history',result?.producerPin)||!validReactionView(result.reaction)||result.reaction.entryId!==entry.entryId||result.reaction.revision!==entry.reaction.revision+1)throw Error('Feedback outcome not confirmed.');
  return result.reaction;
 }
 return {view,readSelected,listAll,select,create,older,changeReaction,invalidate,isPending:()=>!!pending};
}
