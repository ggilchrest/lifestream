import {readDeliveryResult} from './conversation-delivery.js';
import {appendReactionControls,readReactionViews,validReactionView} from './message-reactions.js';
import {createSavedMessageReadAloud} from './saved-message-read-aloud.js';
import {renderMessageContent} from './message-markdown.js';
import {listPresentation,listDisplayText} from './list-presentation.js';
import {readNativeUserContextDraftContinuity} from '/daily/owners/user-context.js';
/*BEGIN_NATIVE_VOICE_INPUT11*/const nativeHistoryInputReaders=new WeakMap(),nativeHistoryDraftHolds=new WeakMap();
export function readNativeHistoryInputBinding(owner,anchor){const entry=nativeHistoryInputReaders.get(owner),method=owner&&Object.getOwnPropertyDescriptor(owner,'readInputBinding');return entry&&entry.anchor===anchor&&method?.value===entry.method?entry.read():null;}
export function watchNativeHistoryInputBinding(owner,anchor,listener){const entry=nativeHistoryInputReaders.get(owner),method=owner&&Object.getOwnPropertyDescriptor(owner,'readInputBinding');return entry&&entry.anchor===anchor&&method?.value===entry.method?entry.watch(listener):()=>{};}
// Constructor-owned suspension metadata never admits display/input/HTTP.
export function readNativeHistoryDraftHold(owner,anchor){const entry=nativeHistoryInputReaders.get(owner);return entry&&entry.anchor===anchor&&Object.entries(entry.methods).every(([name,method])=>Object.getOwnPropertyDescriptor(owner,name)?.value===method)?entry.held():null;}
/*END_NATIVE_VOICE_INPUT11*/
import {readNativeDailyPendingSelectionRepair,readNativeDailyLocalTurnDisplay,watchNativeDailyLocalTurnDisplay,reconcileNativeDailyCanonicalTurnDisplay,resumeNativeDailyContextDraft} from '/daily/owners/conversation-room.js';
import {admitUnifiedDesktopProducer,unifiedDesktopConsumerPins} from '/daily/owners/unified-desktop-contracts.js';

const pin=unifiedDesktopConsumerPins['conversation-history'];
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
const clone=value=>structuredClone(value);
/*BEGIN_NATIVE_LONG_CHAT1*/const timelinePageSize=50,timelinePageBudget=256*1024,timelineEntryLimit=200,timelineCacheBudget=1024*1024;const timelineBytes=value=>new TextEncoder().encode(JSON.stringify(value)).byteLength;/*END_NATIVE_LONG_CHAT1*/
const mutation=new Set(['create','rename','pin','unpin','archive','restore']);
const authorityDenied=error=>[401,403,423].includes(error.status)||['unauthenticated','forbidden','scopeChanged'].includes(error.code);
const definite=error=>error.status>=400&&error.status<500&&![408,425].includes(error.status);
const terminalAssistant=entry=>entry.speaker==='assistant'&&['completed','interrupted','failed'].includes(entry.state);
const stale=()=>Object.assign(Error('Conversation context changed.'),{stale:true});

export function conversationEntrySpeaker(entry,scope){
 if(entry.speaker!=='human')return entry.speaker==='assistant'?'Assistant':'System';
 if(entry.modality==='voice')return 'Voice speaker (unverified)';
 if(entry.actorId!==entry.effectiveUserId)return `Sent by administrator ${entry.actorId===scope?.principalId&&scope?.actorName?scope.actorName:'(identity in details)'} for ${scope?.effectiveUserName??'this user'}`;
 return entry.effectiveUserId===scope?.principalId?'You':scope?.effectiveUserName??'User';
}

// The HTTP owner retains records. This adapter keeps only bounded view/draft state
// in this page and never supplies a retention decision or an effective identity.
export function createConversationHistory({api,scope, navigate=async()=>true,id=()=>crypto.randomUUID(),contextOwner=()=>globalThis.window?.lifestreamUserContext,verifyTemporaryDraft=()=>'different'}){
 let key='',generation=0,operationEpoch=0,disposed=false,session=null,pending=null,writeBusy=false,selectionBusy=false,selectionPending=null,jumpSequence=0;
 let deliveryOffered=false,deliverySequence=null,deliveryRead=0;
 let state={selected:null,lists:{pinned:[],recent:[],archived:[]},cursors:{},entries:[],timelineCursor:null,/*BEGIN_NATIVE_LONG_CHAT1*/timelineNewerCursor:null,timelineCacheBytes:0,timelineLoading:false,timelineFailure:null,timelineNewerAvailable:false/*END_NATIVE_LONG_CHAT1*/,search:null,limitations:[],status:'Sign in and select an Assistant.',busy:false,pending:false};
 const listeners=new Set(),sequence=new Map(),drafts=new Map();
 const invalidProofErrors=new WeakSet(),invalidProof=message=>{const error=Error(message);invalidProofErrors.add(error);return error;};
 /*BEGIN_NATIVE_LONG_CHAT1*/let timelinePages=[],timelineBusy=false;/*BEGIN_NATIVE_SAVED_TEXT_DELETE2*/const erasedViews=new Map();/*END_NATIVE_SAVED_TEXT_DELETE2*//*END_NATIVE_LONG_CHAT1*/
 /*BEGIN_NATIVE_DAILY5*/const bindingListeners=new Set();const emitBinding=()=>{for(const listener of [...bindingListeners])try{listener(readBindingState());}catch{}};/*END_NATIVE_DAILY5*/
 const base=()=>{const value=scope();return value&&uuid(value.principalId)&&uuid(value.sessionId)&&uuid(value.assistantId)&&value.privateAllowed!==false&&uuid(value.effectiveUserId??value.principalId)&&Number.isSafeInteger(value.contextGeneration??0)&&(value.contextGeneration??0)>=0?{principalId:value.principalId,effectiveUserId:value.effectiveUserId??value.principalId,contextGeneration:value.contextGeneration??0,sessionId:value.sessionId,assistantId:value.assistantId}:null;};
 /*BEGIN_NATIVE_VOICE_INPUT11*/
 let displayWithheld=false,draftHold=null;
 const inputBase=()=>{const value=scope();return value&&uuid(value.principalId)&&uuid(value.sessionId)&&uuid(value.assistantId)&&uuid(value.effectiveUserId??value.principalId)&&Number.isSafeInteger(value.contextGeneration??0)&&(value.contextGeneration??0)>=0?{principalId:value.principalId,effectiveUserId:value.effectiveUserId??value.principalId,contextGeneration:value.contextGeneration??0,sessionId:value.sessionId,assistantId:value.assistantId}:null;};
 const inputSelection=()=>{const g=generation,k=key,owner=inputBase(),selected=state.selected;if(disposed||draftHold||!k||JSON.stringify(owner)!==k||!selected||!uuid(selected.conversationId)||selected.assistantId!==owner.assistantId||selected.effectiveUserId!==owner.effectiveUserId||!Number.isSafeInteger(selected.revision)||selected.revision<1)return null;const value={generation:g,busy:writeBusy||selectionBusy,pending:!!pending||!!selectionPending,conversationId:selected.conversationId,conversationRevision:selected.revision,assistantId:selected.assistantId,effectiveUserId:selected.effectiveUserId};const finalKey=JSON.stringify(inputBase());return !disposed&&g===generation&&k===key&&selected===state.selected&&finalKey===k&&selected.conversationId===value.conversationId&&selected.revision===value.conversationRevision&&selected.assistantId===value.assistantId&&selected.effectiveUserId===value.effectiveUserId&&value.busy===(writeBusy||selectionBusy)&&value.pending===(!!pending||!!selectionPending)?Object.freeze(value):null;};
 const readInputBinding=()=>{const value=inputSelection();return value&&!value.busy&&!value.pending?value:null;};
 const displayState=()=>!draftHold&&!displayWithheld&&key&&JSON.stringify(base())===key?state:{generation,busy:writeBusy||selectionBusy,pending:!!pending||!!selectionPending,selected:null,lists:{pinned:[],recent:[],archived:[]},cursors:{},entries:[],timelineCursor:null,timelineNewerCursor:null,timelineCacheBytes:0,timelineLoading:false,timelineFailure:null,timelineNewerAvailable:false,search:null,limitations:[],status:'Private history display protected.',inputSelection:inputSelection()};
 const withholdDisplay=()=>{displayWithheld=true;emit();};
 const restoreDisplay=()=>{if(!draftHold&&key&&JSON.stringify(base())===key){displayWithheld=false;emit();}};
 /*END_NATIVE_VOICE_INPUT11*/
 const draftRefreshPermit=Symbol('original finite suspended-history refresh');
 const current=ticket=>!disposed&&ticket.operationEpoch===operationEpoch&&ticket.generation===generation&&ticket.key===key&&JSON.stringify(base())===key;
 const ticket=permit=>{if(draftHold&&permit!==draftRefreshPermit||!key||key!==JSON.stringify(base()))throw stale();return {key,generation,operationEpoch,owner:JSON.parse(key)};};
 const emit=()=>{state.generation=generation;state.busy=writeBusy||selectionBusy;state.pending=!!pending||!!selectionPending;/*BEGIN_NATIVE_DAILY5*/emitBinding();/*END_NATIVE_DAILY5*/for(const listener of listeners)listener(clone(displayState()));};
 const summary=(value,t)=>{if(!value||value.schemaVersion!=='1.0.0'||!uuid(value.conversationId)||value.assistantId!==t.owner.assistantId||value.effectiveUserId!==t.owner.effectiveUserId||typeof value.title!=='string'||value.title.length>256||!Number.isSafeInteger(value.revision)||value.revision<1||typeof value.archived!=='boolean'||typeof value.pinned!=='boolean')throw invalidProof('Invalid or foreign conversation record.');return value;};
 const request=(operation,payload)=>({schemaVersion:'1.0.0',operation,operationId:id(),payload,...(mutation.has(operation)?{idempotencyKey:id()}:{})});
 const callApi=async(path,options,t)=>{let response;try{response=await api(path,options);}catch(error){if(!current(t))throw stale();if(authorityDenied(error)||draftHold&&[409,422].includes(error?.status))invalidate();throw error;}if(!current(t))throw stale();return response;};
 const send=async(req,t)=>{const response=await callApi('/api/runtime/v1/conversations',{method:'POST',body:JSON.stringify({producerPin:pin,request:req})},t);if(!admitUnifiedDesktopProducer('conversation-history',response?.producerPin))throw invalidProof('Conversation history producer is incompatible.');if(response.error){const error=Object.assign(Error(response.error.message),{code:response.error.code});if(authorityDenied(error))invalidate();throw error;}if(!response.result||response.result.schemaVersion!=='1.0.0')throw invalidProof('Invalid history response.');deliveryOffered=admitUnifiedDesktopProducer('conversation-delivery',response.deliveryPin);state.limitations=Array.isArray(response.limitations)?response.limitations.filter(v=>typeof v==='string').slice(0,20):[];return response.result;};
 const latest=async(channel,work,permit)=>{const t=ticket(permit),n=(sequence.get(channel)??0)+1;sequence.set(channel,n);let value;try{value=await work(t);}catch(error){if(!current(t)||sequence.get(channel)!==n)throw stale();throw error;}if(!current(t)||sequence.get(channel)!==n)throw stale();return {value,t};};
 const operationResult=(result,req)=>{if(result.operationId!==req.operationId||!['accepted','completed','rejected','unknown'].includes(result.status))throw invalidProof('Invalid operation result.');if(result.status==='rejected')throw Object.assign(Error(result.error?.message??'Change rejected.'),{status:422,code:result.error?.code});return result;};
 const selectionChanged=value=>{deliveryRead++;deliverySequence=null;/*BEGIN_NATIVE_LONG_CHAT1*/timelinePages=[];timelineBusy=false;state.timelineCacheBytes=0;state.timelineLoading=false;state.timelineFailure=null;state.timelineNewerAvailable=false;state.timelineNewerCursor=null;/*END_NATIVE_LONG_CHAT1*/state.selected=value;state.matchEntryId=null;state.entries=[];state.timelineCursor=null;sequence.set('timeline',(sequence.get('timeline')??0)+1);emit();};
 const read=async(conversationId,t)=>summary(await send(request('read',{conversationId}),t),t);
 const loadList=async(filter,append=false,permit)=>{const cursor=append?state.cursors[filter]:null;if(append&&!cursor)return;const {value,t}=await latest('list:'+filter,t=>send(request('list',{assistantId:t.owner.assistantId,filter,pageSize:25,cursor}),t),permit);if(!Array.isArray(value.conversations)||value.conversations.length>100||!(value.nextCursor===null||typeof value.nextCursor==='string'))throw invalidProof('Invalid catalog page.');const items=value.conversations.map(v=>summary(v,t));if(items.some(v=>filter==='archived'?!v.archived:v.archived||filter==='pinned'&&!v.pinned||filter==='recent'&&v.pinned))throw invalidProof('Invalid catalog filter.');const joined=append?[...state.lists[filter],...items]:items;state.lists[filter]=[...new Map(joined.map(v=>[v.conversationId,v])).values()].slice(-1000);state.cursors[filter]=value.nextCursor;emit();};
 /*BEGIN_NATIVE_LONG_CHAT1*/
 const loadTimeline=async(options=false,permit)=>{
  const incremental=options===true||!!options&&typeof options==='object',direction=options&&typeof options==='object'?options.direction:'older';
  if(!['older','newer'].includes(direction))throw invalidProof('Invalid timeline direction.');
  const conversationId=state.selected?.conversationId,cursor=incremental?(direction==='older'?state.timelineCursor:state.timelineNewerCursor):null;
  if(!conversationId||incremental&&(!cursor||timelineBusy))return false;
  const t=ticket(permit),n=(sequence.get('timeline')??0)+1;sequence.set('timeline',n);timelineBusy=true;state.timelineLoading=true;state.timelineFailure=null;emit();
  try{
   const value=await send(request('page',{conversationId,direction,pageSize:timelinePageSize,cursor}),t);
   if(!current(t)||sequence.get('timeline')!==n||state.selected?.conversationId!==conversationId)throw stale();
   if(value.conversationId!==conversationId||value.contextGeneration!==t.owner.contextGeneration||!Number.isSafeInteger(value.eventSequence)||value.eventSequence<0||!Array.isArray(value.entries)||value.entries.length>timelinePageSize||timelineBytes(value)>timelinePageBudget)throw invalidProof('Invalid or oversized timeline page.');
   for(const entry of value.entries){if(entry.conversationId!==conversationId||entry.effectiveUserId!==t.owner.effectiveUserId||!uuid(entry.actorId)||!Number.isFinite(Date.parse(entry.createdAt))||!uuid(entry.entryId)||!uuid(entry.turnId)||!Number.isSafeInteger(entry.order)||!['human','assistant','system'].includes(entry.speaker)||!['text','voice'].includes(entry.modality)||!['submitted','accepted','generating','interrupted','failed','completed'].includes(entry.state)||!['retained','redacted','unavailable'].includes(entry.content?.state)||entry.content.state==='retained'&&(typeof entry.content.text!=='string'||entry.content.text.length>32768))throw invalidProof('Invalid or foreign timeline entry.');}
   const validCursor=v=>v===null||typeof v==='string'&&v.length>0&&v.length<=2048;
   if(!validCursor(value.nextCursor)||!validCursor(value.previousCursor)||new Set(value.entries.map(e=>e.entryId)).size!==value.entries.length||value.entries.some((entry,i)=>i>0&&entry.order<=value.entries[i-1].order))throw invalidProof('Invalid timeline cursor or ordering.');
   if(incremental&&value.entries.length&&state.entries.length&&(direction==='older'?value.entries.at(-1).order>=state.entries[0].order:value.entries[0].order<=state.entries.at(-1).order))throw invalidProof('Timeline pages overlapped; refresh saved messages before continuing.');
   // Restore only source-linked retained assistant turns from the selected chat.
   // An older backend may not provide this optional read; ordinary text survives.
   const turnIds=value.entries.filter(entry=>entry.speaker==='assistant'&&entry.modality==='text'&&entry.state==='completed'&&entry.content.state==='retained').map(entry=>entry.turnId);
   if(turnIds.length){
    try{const reply=await callApi('/api/runtime/v1/list-surfaces',{method:'POST',body:JSON.stringify({conversationId,turnIds,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone})},t);if(!current(t)||sequence.get('timeline')!==n||state.selected?.conversationId!==conversationId)throw stale();
     if(Array.isArray(reply?.surfaces)&&reply.surfaces.length<=turnIds.length&&new Set(reply.surfaces.map(row=>row.turnId)).size===reply.surfaces.length&&reply.surfaces.every(row=>turnIds.includes(row.turnId)&&Array.isArray(row.messages)&&row.messages.length<=4)&&timelineBytes(reply)<=timelineCacheBudget/2){const surfaces=new Map(reply.surfaces.map(row=>[row.turnId,row]));value.entries=value.entries.map(entry=>{const row=surfaces.get(entry.turnId);return entry.speaker==='assistant'&&entry.content.state==='retained'&&row?{...entry,listSurface:row.messages,listPresentation:listPresentation(row.listPresentation,entry.content.text)}:entry;});}
    }catch(error){if(!current(t)||sequence.get('timeline')!==n||state.selected?.conversationId!==conversationId)throw stale();}
   }
   const page={/*BEGIN_NATIVE_SAVED_TEXT_DELETE2*/requestCursor:cursor,requestDirection:direction,/*END_NATIVE_SAVED_TEXT_DELETE2*/entries:/*BEGIN_NATIVE_SAVED_TEXT_DELETE2*/value.entries.map(maskErasedEntry)/*END_NATIVE_SAVED_TEXT_DELETE2*/,bytes:timelineBytes(value),olderCursor:direction==='older'?value.nextCursor:value.previousCursor,newerCursor:direction==='older'?value.previousCursor:value.nextCursor};
   const pages=incremental?(direction==='older'?[page,...timelinePages]:[...timelinePages,page]):[page];
   if(incremental&&!value.entries.length){if(direction==='older'){state.timelineCursor=null;if(timelinePages[0])timelinePages[0].olderCursor=null;}else{state.timelineNewerCursor=null;if(timelinePages.at(-1))timelinePages.at(-1).newerCursor=null;}return true;}
   while(pages.reduce((count,p)=>count+p.entries.length,0)>timelineEntryLimit||pages.reduce((count,p)=>count+p.bytes,0)>timelineCacheBudget){if(direction==='older')pages.pop();else pages.shift();}
   timelinePages=pages;state.entries=pages.flatMap(p=>p.entries);/*BEGIN_NATIVE_SAVED_TEXT_DELETE3*/const visibleIds=new Set(state.entries.map(entry=>entry.entryId));for(const [entryId,status] of erasedViews)if(status==='completed'&&!visibleIds.has(entryId))erasedViews.delete(entryId);/*END_NATIVE_SAVED_TEXT_DELETE3*/state.timelineCursor=pages[0]?.olderCursor??null;state.timelineNewerCursor=pages.at(-1)?.newerCursor??null;state.timelineCacheBytes=pages.reduce((count,p)=>count+p.bytes,0);
   if(!incremental){state.timelineNewerAvailable=false;deliverySequence=value.eventSequence;}
   try{const feedback=await callApi('/api/runtime/v1/conversations/message',{method:'POST',body:JSON.stringify({schemaVersion:'1.0.0',producerPin:pin,operation:'inspect',conversationId})},t);if(!current(t)||sequence.get('timeline')!==n)throw stale();if(!admitUnifiedDesktopProducer('conversation-history',feedback?.producerPin)||!Array.isArray(feedback.ratings)||feedback.ratings.length>10000||feedback.ratings.some(row=>!uuid(row.entryId)||!['good','bad'].includes(row.rating)))throw invalidProof('Invalid message feedback.');state.feedbackUnavailable=false;const ratings=new Map(feedback.ratings.map(row=>[row.entryId,row.rating]));for(const page of timelinePages)page.entries=page.entries.map(row=>({...row,feedback:{rating:ratings.get(row.entryId)??null}}));state.entries=timelinePages.flatMap(page=>page.entries);}catch(error){if(!current(t))throw stale();state.feedbackUnavailable=true;}
   try{
    const views=await readReactionViews(state.entries,async request=>{const response=await callApi('/api/runtime/v1/conversations/reactions',{method:'POST',body:JSON.stringify({schemaVersion:'1.0.0',producerPin:pin,conversationId,...request})},t);if(!current(t)||sequence.get('timeline')!==n)throw stale();if(!admitUnifiedDesktopProducer('conversation-history',response?.producerPin))throw invalidProof('Invalid reaction producer.');return response;});
    for(const page of timelinePages)page.entries=page.entries.map(row=>({...row,reaction:views.get(row.entryId)??null}));
   }catch(error){if(!current(t)||sequence.get('timeline')!==n)throw stale();for(const page of timelinePages)page.entries=page.entries.map(row=>({...row,reaction:null}));}
   state.entries=timelinePages.flatMap(page=>page.entries);
   return true;
  }catch(error){if(current(t)&&sequence.get('timeline')===n&&!error.stale)state.timelineFailure=incremental?direction:'latest';throw error;}
  finally{if(current(t)&&sequence.get('timeline')===n){timelineBusy=false;state.timelineLoading=false;emit();}}
 };
 /*END_NATIVE_LONG_CHAT1*/
 const refreshLists=permit=>Promise.all(['pinned','recent','archived'].map(filter=>loadList(filter,false,permit)));
 const selectBound=async(conversationId,t)=>{sequence.set('context',(sequence.get('context')??0)+1);const context=await callApi('/api/runtime/v1/session-context',undefined,t);if(!current(t))throw stale();if(context.ended||!Number.isSafeInteger(context.revision)||session&&context.revision<session.revision)throw invalidProof('The current session is unavailable.');const response=await callApi('/api/runtime/v1/conversations/select',{method:'POST',body:JSON.stringify({producerPin:pin,conversationId,assistantId:t.owner.assistantId,expectedSessionRevision:context.revision})},t);if(!current(t))throw stale();if(!admitUnifiedDesktopProducer('conversation-history',response.producerPin)||response.conversationId!==conversationId||(!Number.isSafeInteger(response.sessionRevision)||response.sessionRevision<context.revision))throw invalidProof('Invalid conversation selection.');session={...context,revision:response.sessionRevision,conversationId,conversation:summary(response.conversation,t)};selectionChanged(session.conversation);await loadTimeline();};
 const select=async conversationId=>{if(writeBusy||selectionBusy||pending||selectionPending)throw invalidProof('Resolve the pending conversation change first.');const t=ticket();selectionBusy=true;emit();try{if(!await navigate())return false;if(!current(t))throw stale();await selectBound(conversationId,t);return true;}catch(error){if(!current(t))throw stale();if(!definite(error)){selectionPending=conversationId;selectionChanged(null);state.status='Selection outcome is not confirmed. Reconcile the current server session before sending.';emit();}throw error;}finally{if(current(t)){selectionBusy=false;emit();}}};
 /*BEGIN_NATIVE_SAVED_TEXT_DELETE2*/
 const maskErasedEntry=entry=>{const mask=erasedViews.get(entry.entryId);return mask?{...entry,content:{state:mask==='completed'?'redacted':'unavailable'},reaction:null,feedback:null,erasePending:mask!=='completed'}:entry;};
 const hideErasedText=(entryId,status)=>{
  erasedViews.set(entryId,status);for(const page of timelinePages)page.entries=page.entries.map(maskErasedEntry);
  state.entries=state.entries.map(maskErasedEntry);state.search=null;sequence.set('search',(sequence.get('search')??0)+1);
 };
 const sendErase=async(body,t)=>{
  if(!current(t)||t.generation!==generation||t.key!==key||state.selected?.conversationId!==body.conversationId)throw stale();
  const response=await callApi('/api/runtime/v1/conversations/erase',{method:'POST',body:JSON.stringify(body)},t);
  if(!admitUnifiedDesktopProducer('conversation-history',response?.producerPin))throw invalidProof('Conversation history producer is incompatible.');
  if(response.error){const error=Object.assign(Error('Saved text deletion was not confirmed.'),{code:response.error.code});if(authorityDenied(error))invalidate();throw error;}
  if(response.result?.schemaVersion!=='1.0.0')throw invalidProof('Invalid saved text deletion response.');
  return response.result;
 };
 const finishErase=(work,result,t)=>{
  if(!current(t)||state.selected?.conversationId!==work.body.conversationId)throw stale();
  operationResult(result,work.request);
  if(result.status!=='completed'){
   pending=work;state.status='Saved text deletion is not confirmed. Reconcile before another change.';emit();return false;
  }
  if(result.conversationId!==work.body.conversationId||!Number.isSafeInteger(result.revision)||result.revision<1)throw invalidProof('Invalid saved text deletion receipt.');
  hideErasedText(work.body.entryId,'completed');pending=null;
  state.selected={...state.selected,revision:result.revision};
  state.status='This entry’s saved text was deleted. Its metadata remains. Personal memory is separate.';emit();return true;
 };
 const eraseEntry=async(entryId,reviewedRevision,confirm)=>{
  if(writeBusy||selectionBusy||pending||selectionPending||timelineBusy)throw invalidProof('Resolve the pending conversation change first.');
  const t=ticket(),conversationId=state.selected?.conversationId;
  if(t.owner.principalId!==t.owner.effectiveUserId||!uuid(conversationId)||!uuid(entryId)||!Number.isSafeInteger(reviewedRevision)||reviewedRevision<1||typeof confirm!=='function')throw invalidProof('Saved text deletion is unavailable in this context.');
  const page=timelinePages.find(p=>p.entries.some(e=>e.entryId===entryId));
  const shown=page?.entries.find(e=>e.entryId===entryId);
  if(!shown||shown.content?.state!=='retained'||shown.revision!==reviewedRevision||erasedViews.size>=200)throw invalidProof('Refresh and review this saved entry before deleting its text.');
  writeBusy=true;emit();let work;
  try{
   const reviewed=await send(request('page',{conversationId,direction:page.requestDirection,pageSize:timelinePageSize,cursor:page.requestCursor}),t);
   if(!current(t)||state.selected?.conversationId!==conversationId)throw stale();
   if(reviewed.conversationId!==conversationId||reviewed.contextGeneration!==t.owner.contextGeneration||!Array.isArray(reviewed.entries)||reviewed.entries.length>timelinePageSize||timelineBytes(reviewed)>timelinePageBudget)throw invalidProof('Invalid saved entry review.');
   const matches=reviewed.entries.filter(e=>e.entryId===entryId),entry=matches[0];
   if(matches.length!==1||entry.conversationId!==conversationId||entry.effectiveUserId!==t.owner.effectiveUserId||entry.actorId!==shown.actorId||entry.content?.state!=='retained'||entry.revision!==reviewedRevision||typeof entry.content.text!=='string'||entry.content.text!==shown.content.text)throw Object.assign(Error('This saved entry changed. Refresh and review before deleting its text.'),{status:409,code:'revisionConflict'});
   const accepted=await confirm(Object.freeze({revision:entry.revision}));
   if(!current(t)||state.selected?.conversationId!==conversationId)throw stale();
   if(accepted!==true)return false;
   const body={producerPin:pin,conversationId,entryId,expectedRevision:entry.revision,operationId:id(),idempotencyKey:id()};
   work={erase:true,body,request:{operationId:body.operationId}};
   hideErasedText(entryId,'pending');state.status='Saved text deletion is awaiting confirmation.';emit();
   return finishErase(work,await sendErase(body,t),t);
  }catch(error){
   if(!current(t))throw stale();
   if(work){
    if(!definite(error)){pending=work;state.status='Saved text deletion is not confirmed. Its text is hidden here; reconcile the original request.';}
    else state.status=error.status===409?'This entry changed before deletion. Its text is hidden here; refresh and review.':'Saved text deletion was rejected. Refresh and review this entry.';
    emit();
   }
   throw error;
  }finally{if(current(t)){writeBusy=false;emit();}}
 };
 // Message writes use the same current history owner as deletion. A transport
 // uncertainty latches this owner: ordinary refresh never silently repeats it.
 let messageUncertain=false;
 const reactionAction=async(entry,operation,value)=>{
  if(writeBusy||selectionBusy||pending||selectionPending||messageUncertain)throw invalidProof('Resolve the current message change first.');
  const t=ticket(),conversationId=state.selected?.conversationId,row=state.entries.find(item=>item.entryId===entry.entryId);
  if(!row||row.conversationId!==conversationId||row.revision!==entry.revision||row.reaction?.revision!==entry.reaction?.revision||!validReactionView(row.reaction)||t.owner.principalId!==t.owner.effectiveUserId)throw stale();
  writeBusy=true;emit();
  try{const response=await callApi('/api/runtime/v1/conversations/reactions',{method:'POST',body:JSON.stringify({schemaVersion:'1.0.0',producerPin:pin,conversationId,entryId:entry.entryId,expectedRevision:entry.revision,expectedFeedbackRevision:entry.reaction.revision,operation,value})},t);if(!current(t))throw stale();if(!admitUnifiedDesktopProducer('conversation-history',response?.producerPin)||!validReactionView(response.reaction)||response.reaction.entryId!==entry.entryId||response.reaction.revision!==entry.reaction.revision+1)throw invalidProof('Feedback outcome not confirmed.');}
  finally{if(current(t)){writeBusy=false;await loadTimeline();emit();}}
 };
 const messageAction=async(operation,entryId,expectedRevision,value)=>{
  if(messageUncertain||writeBusy||selectionBusy||pending||selectionPending)throw invalidProof('Resolve the unconfirmed message change before another change.');
  const t=ticket(),conversationId=state.selected?.conversationId;
  const entry=state.entries.find(item=>item.entryId===entryId);
  if(t.owner.principalId!==t.owner.effectiveUserId||!entry||entry.conversationId!==conversationId||entry.effectiveUserId!==t.owner.effectiveUserId||entry.content?.state!=='retained'||entry.revision!==expectedRevision||!Number.isSafeInteger(expectedRevision)||expectedRevision<1)throw invalidProof('Refresh and review this saved message before changing it.');
  if(!['edit','rate','fork'].includes(operation)||operation==='edit'&&(entry.speaker!=='human'||entry.state!=='completed'||entry.actorId!==t.owner.principalId||typeof value!=='string'||!value.trim()||value.length>32768)||operation==='rate'&&(!terminalAssistant(entry)||!['good','bad',null].includes(value))||operation==='fork'&&!terminalAssistant(entry)&&!(entry.speaker==='human'&&entry.state==='completed'))throw invalidProof('This message action is unavailable.');
  const body={schemaVersion:'1.0.0',producerPin:pin,operation,conversationId,entryId,expectedRevision,operationId:id(),idempotencyKey:id(),...(operation==='edit'?{text:value}:operation==='rate'?{rating:value}:{})};
  writeBusy=true;emit();let sent=false;
  try{
   if(!current(t)||state.selected?.conversationId!==conversationId)throw stale();
   sent=true;const response=await callApi('/api/runtime/v1/conversations/message',{method:'POST',body:JSON.stringify(body)},t);
   if(!admitUnifiedDesktopProducer('conversation-history',response?.producerPin))throw invalidProof('Conversation message producer is incompatible.');
   const result=operationResult(response.result,body);
   if(result.status!=='completed'||!uuid(result.conversationId)||!Number.isSafeInteger(result.revision)||result.revision<1||operation!=='fork'&&result.conversationId!==conversationId)throw invalidProof('Message change was not confirmed.');
   // A confirmed write stays confirmed even if the following view read fails.
   sent=false;
   if(operation!=='fork'){state.selected={...state.selected,revision:result.revision};try{await loadTimeline();}catch(error){if(!current(t))throw stale();state.status='Message change saved; refresh messages to see its current view.';}}
   else {try{await refreshLists();}catch{}}
   state.status=operation==='edit'?'Message edit saved. Later messages were kept; nothing was resent.':operation==='rate'?'Message feedback saved.':'Chat fork created through this message.';emit();return result;
  }catch(error){if(current(t)&&sent&&!definite(error)){messageUncertain=true;state.messageWriteUnconfirmed=true;state.status='Message change outcome is unconfirmed. No repeat request will be sent from this owner.';emit();}throw error;}
  finally{if(current(t)){writeBusy=false;emit();}}
 };
 const reconcileErase=async()=>{
  if(!pending?.erase||writeBusy||selectionBusy)return;
  const t=ticket(),work=pending;writeBusy=true;emit();
  try{const result=await send(request('getOperation',{targetOperationId:work.body.operationId}),t);operationResult(result,work.request);
   if(result.status==='unknown'){pending={...work,retry:true};state.status='No confirmed deletion result. Retry the same deletion explicitly; its request identity is preserved.';emit();return false;}
   return finishErase(work,result,t);
  }catch(error){if(current(t)&&definite(error)){pending=null;state.status='Deletion reconciliation was rejected. Refresh and review this entry.';emit();}throw error;}
  finally{if(current(t)){writeBusy=false;emit();}}
 };
 const retryErase=async()=>{
  if(!pending?.erase||!pending.retry||writeBusy||selectionBusy)return;
  const t=ticket(),work=pending;writeBusy=true;emit();
  try{return finishErase(work,await sendErase(work.body,t),t);}
  catch(error){if(!current(t))throw stale();if(definite(error)){pending=null;state.status='Saved text deletion was rejected. Refresh and review this entry.';emit();}throw error;}
  finally{if(current(t)){writeBusy=false;emit();}}
 };
 /*END_NATIVE_SAVED_TEXT_DELETE2*/
 const finishMutation=async(req,result,t)=>{operationResult(result,req);if(result.status!=='completed'){pending={request:req};state.status='Change outcome is not confirmed. Reconcile before making another change.';emit();return false;}pending=null;try{await refreshLists();if(!current(t))throw stale();if(req.operation==='create'){if(!uuid(result.conversationId))throw invalidProof('Created conversation ID is missing.');try{await selectBound(result.conversationId,t);}catch(error){if(!current(t))throw stale();if(!definite(error)){selectionPending=result.conversationId;selectionChanged(null);}throw error;}}else if(state.selected?.conversationId===req.payload.conversationId){const value=await read(req.payload.conversationId,t);state.selected=value;emit();}state.status='Conversation change saved.';}catch(error){if(!current(t))throw stale();state.status=`Conversation change saved; view refresh failed: ${error.message}`;}emit();return true;};
 const mutate=async(operation,conversationId,title,reviewedRevision)=>{if(writeBusy||selectionBusy||pending||selectionPending)throw invalidProof('Resolve the pending conversation change first.');const t=ticket();if(!mutation.has(operation))throw invalidProof('Unsupported conversation change.');if(['create','rename'].includes(operation)&&(!title?.trim()||title.trim().length>200))throw invalidProof('Use a title of 1–200 characters.');let record;if(operation!=='create'){const reviewed=reviewedRevision??state.lists.pinned.concat(state.lists.recent,state.lists.archived).find(v=>v.conversationId===conversationId)?.revision??(state.selected?.conversationId===conversationId?state.selected.revision:undefined);record=await read(conversationId,t);if(!Number.isSafeInteger(reviewed)||record.revision!==reviewed)throw Object.assign(Error('Conversation changed since this control was shown. Refresh and review before changing it.'),{status:409,code:'revisionConflict'});}if(!current(t)||writeBusy||selectionBusy)throw stale();writeBusy=true;emit();let req;try{if(operation==='create'&&!await navigate())return false;if(!current(t))throw stale();req=request(operation,operation==='create'?{assistantId:t.owner.assistantId,title:title.trim()}:{conversationId,expectedRevision:record.revision,...(operation==='rename'?{title:title.trim()}:{})});const result=await send(req,t);return await finishMutation(req,result,t);}catch(error){if(current(t)&&req&&!definite(error)){pending={request:req};state.status='Change outcome is not confirmed. Reconcile the original request.';emit();}throw error;}finally{if(current(t)){writeBusy=false;emit();}}};
 const reconcile=async()=>{/*BEGIN_NATIVE_SAVED_TEXT_DELETE2*/if(pending?.erase)return reconcileErase();/*END_NATIVE_SAVED_TEXT_DELETE2*/if(selectionPending&&!writeBusy&&!selectionBusy){const t=ticket();await refresh();if(!current(t))throw stale();selectionPending=null;state.status='Current server conversation reconciled.';emit();return true;}if(!pending||writeBusy||selectionBusy)return;const t=ticket(),original=pending.request;writeBusy=true;emit();try{const result=await send(request('getOperation',{targetOperationId:original.operationId}),t);operationResult(result,original);if(result.status==='unknown'){state.status='No confirmed result. Retry the same change explicitly; its request identity is preserved.';pending={request:original,retry:true};emit();return false;}return await finishMutation(original,result,t);}catch(error){if(current(t)&&definite(error)){pending=null;emit();}throw error;}finally{if(current(t)){writeBusy=false;emit();}}};
 const retry=async()=>{/*BEGIN_NATIVE_SAVED_TEXT_DELETE2*/if(pending?.erase)return retryErase();/*END_NATIVE_SAVED_TEXT_DELETE2*/if(!pending?.retry||writeBusy||selectionBusy)return;const t=ticket(),req=pending.request;writeBusy=true;emit();try{return await finishMutation(req,await send(req,t),t);}catch(error){if(!current(t))throw stale();if(definite(error)){pending=null;state.status=error.message;emit();}throw error;}finally{if(current(t)){writeBusy=false;emit();}}};
 const search=async(query,append=false)=>{query=query.trim();if(!query||query.length>512)throw invalidProof('Use a search of 1–512 characters.');const cursor=append&&state.search?.query===query?state.search.nextCursor:null;const {value}=await latest('search',t=>send(request('search',{assistantId:t.owner.assistantId,query,pageSize:25,cursor}),t));if(!['available','unavailable'].includes(value.state)||!Array.isArray(value.results)||value.results.length>50||value.results.some(v=>!uuid(v.conversationId)||typeof v.excerpt!=='string'||v.excerpt.length>4000))throw invalidProof('Invalid search result.');/*BEGIN_NATIVE_SAVED_TEXT_DELETE2*/const visibleResults=value.results.filter(hit=>!hit.entryId||!erasedViews.has(hit.entryId));/*END_NATIVE_SAVED_TEXT_DELETE2*/state.search={...value,query,results:append?[...(state.search?.results??[]),...visibleResults]:visibleResults};emit();};
 const selectHit=async hit=>{if(!await select(hit.conversationId))return false;if(!hit.entryId)return true;for(let count=0;count<100&&!state.entries.some(e=>e.entryId===hit.entryId)&&state.timelineCursor;count++)await loadTimeline(true);if(state.selected?.conversationId!==hit.conversationId)throw stale();if(state.entries.some(e=>e.entryId===hit.entryId)){state.matchEntryId=hit.entryId;state.matchJump=++jumpSequence;state.status='Matching saved entry loaded.';}else{state.matchEntryId=null;state.status='Matching entry is unavailable in this bounded timeline view; no jump was made.';}emit();return true;};
 // A retention withdrawal retires only borrowed content views, not catalog
 // identity, unsent drafts or pending metadata operations. Old reads cannot
 // republish a body after this boundary; a fresh latest read owns the next view.
 const retireRenderedContent=()=>{
  sequence.set('timeline',(sequence.get('timeline')??0)+1);
  sequence.set('search',(sequence.get('search')??0)+1);
  timelinePages=[];timelineBusy=false;state.entries=[];state.search=null;
  state.timelineCursor=null;state.timelineNewerCursor=null;state.timelineCacheBytes=0;
  state.timelineLoading=false;state.timelineFailure=null;state.timelineNewerAvailable=false;
  emit();
 };
 const invalidate=()=>{deliveryOffered=false;deliverySequence=null;deliveryRead++;operationEpoch++;draftHold=null;displayWithheld=false;/*BEGIN_NATIVE_SAVED_TEXT_DELETE2*/erasedViews.clear();/*END_NATIVE_SAVED_TEXT_DELETE2*//*BEGIN_NATIVE_LONG_CHAT1*/timelinePages=[];timelineBusy=false;/*END_NATIVE_LONG_CHAT1*/generation++;key='';session=null;pending=null;selectionPending=null;writeBusy=false;selectionBusy=false;drafts.clear();sequence.clear();state={selected:null,lists:{pinned:[],recent:[],archived:[]},cursors:{},entries:[],timelineCursor:null,/*BEGIN_NATIVE_LONG_CHAT1*/timelineNewerCursor:null,timelineCacheBytes:0,timelineLoading:false,timelineFailure:null,timelineNewerAvailable:false/*END_NATIVE_LONG_CHAT1*/,search:null,limitations:[],status:'Private conversation history is unavailable in this context.',busy:false,pending:false};emit();};
 // Drop borrowed partial recovery views between finite checks, retaining only
 // the existing bounded intent map and scalar continuity. This is logical
 // retirement, not a claim about VM memory erasure.
 const dropTemporaryViews=()=>{operationEpoch++;displayWithheld=true;retireRenderedContent();session=null;state.selected=null;state.lists={pinned:[],recent:[],archived:[]};state.cursors={};state.limitations=[];emit();};
 const protectTemporaryContext=()=>{
  const controller=contextOwner(),proof=readNativeUserContextDraftContinuity(controller);
  if(!proof||proof.stage==='verified')return false;
  if(draftHold){
   if(draftHold.controller!==controller||draftHold.identity!==proof.identity||draftHold.ownerKey!==proof.ownerKey)return false;
   if(draftHold.protectionEpoch===proof.protectionEpoch)return true;
   draftHold.protectionEpoch=proof.protectionEpoch;
  }else{
   if(!key||!state.selected||!session||writeBusy||selectionBusy||pending||selectionPending)return false;
   draftHold={controller,identity:proof.identity,protectionEpoch:proof.protectionEpoch,ownerKey:proof.ownerKey,key,generation,conversationId:state.selected.conversationId,conversationRevision:state.selected.revision,assistantId:state.selected.assistantId,effectiveUserId:state.selected.effectiveUserId,sessionRevision:session.revision,endpointId:session.endpoint?.endpointId,endpointRevision:session.endpoint?.configurationRevision};
  }
  dropTemporaryViews();return true;
 };
 const refresh=async({force=false,preserveTimeline=false,followingReply=null}={})=>{
  try{
  const controller=contextOwner(),proof=readNativeUserContextDraftContinuity(controller);
  if(proof&&proof.stage!=='verified'){if(!protectTemporaryContext())invalidate();return;}
  if(draftHold&&(!proof||proof.identity!==draftHold.identity||proof.ownerKey!==draftHold.ownerKey||proof.protectionEpoch!==draftHold.protectionEpoch||controller!==draftHold.controller)){invalidate();return;}
  const next=JSON.stringify(base());if(next==='null'){
   // UC can verify before Audience/session recovery. Identical scalar ownership
   // permits only continued masking: no request, input or read admission.
   if(draftHold&&JSON.stringify(inputBase())===draftHold.key){dropTemporaryViews();return;}
   invalidate();return;
  }
  if(next!==key||force){invalidate();key=next;}
  if(writeBusy||selectionBusy)return;
  const permit=draftHold?draftRefreshPermit:undefined;
  const replyPage=followingReply&&{id:state.selected?.conversationId,read:sequence.get('timeline')};
  const {value,t}=await latest('context',t=>callApi('/api/runtime/v1/session-context',undefined,t),permit);
  if(!value||typeof value!=='object')throw invalidProof('Invalid session confirmation.');
  if(session&&value.revision<session.revision)throw stale();
  if(value.ended||value.runtimeSelfContext?.audienceScope!=='authenticatedSession'){invalidate();return;}
  if(!Number.isSafeInteger(value.revision))throw invalidProof('Invalid session revision.');
  if(draftHold&&(value.ended!==false||value.revision!==draftHold.sessionRevision||value.endpoint?.endpointId!==draftHold.endpointId||value.endpoint?.configurationRevision!==draftHold.endpointRevision||value.conversationId!==draftHold.conversationId||value.conversation?.conversationId!==draftHold.conversationId||value.conversation?.revision!==draftHold.conversationRevision||value.conversation?.assistantId!==draftHold.assistantId||value.conversation?.effectiveUserId!==draftHold.effectiveUserId)){
   // A remote edit or deletion invalidates the old draft proof. Only a
   // newly authorized read of the same selected conversation can reopen it.
   const fresh=deliveryOffered&&value.ended===false&&value.revision===draftHold.sessionRevision&&
    value.endpoint?.endpointId===draftHold.endpointId&&value.endpoint?.configurationRevision===draftHold.endpointRevision&&
    value.conversationId===draftHold.conversationId&&value.conversation?.conversationId===draftHold.conversationId&&
    value.conversation?.assistantId===draftHold.assistantId&&value.conversation?.effectiveUserId===draftHold.effectiveUserId&&
    value.conversation.revision>draftHold.conversationRevision;
   invalidate();
   if(fresh&&JSON.stringify(base())===t.key)return refresh();
   return;
  }
  session=value;
  if(value.conversation&&value.conversation.assistantId===t.owner.assistantId){const selected=summary(value.conversation,t);if(state.selected?.conversationId!==selected.conversationId)selectionChanged(selected);else state.selected=selected;}else if(state.selected)selectionChanged(null);
  await refreshLists(permit);if(!current(t))throw stale();
  // A manual history read or scroll during the list requests takes
  // precedence over the automatic handoff of a completed reply.
  const newerRead=replyPage&&replyPage.id===state.selected?.conversationId&&replyPage.read!==sequence.get('timeline');
  if(state.selected&&!newerRead){
   const keepPage=followingReply?!followingReply()&&state.entries.length>0:preserveTimeline&&timelinePages.length>0;
   if(keepPage)state.timelineNewerAvailable=true;else await loadTimeline(false,permit);
  }
  if(!current(t))throw stale();
  if(draftHold){
   const result=verifyTemporaryDraft({...draftHold});
   if(result==='pending'){dropTemporaryViews();return;}
   if(result!=='same'){invalidate();return;}
   draftHold=null;displayWithheld=false;
  }
  state.status=state.selected?'Saved conversation selected.':'Choose a saved conversation or start a new chat.';emit();
  }catch(error){if(draftHold){if(invalidProofErrors.has(error)||error instanceof SyntaxError||[401,403,409,422,423].includes(error?.status))invalidate();else if(!error.stale)dropTemporaryViews();}throw error;}
 };

 const readBindingState=()=>{
  const ticket=generation,originalKey=key,owner=base();
  if(disposed||draftHold||!originalKey||JSON.stringify(owner)!==originalKey)return null;
  const selected=state.selected;
  const value={generation:ticket,busy:writeBusy||selectionBusy||state.busy===true,pending:!!pending||!!selectionPending||state.pending===true,conversationId:selected?.conversationId??null,conversationRevision:selected?.revision??null,assistantId:selected?.assistantId??null,effectiveUserId:selected?.effectiveUserId??null};
  if(disposed||ticket!==generation||originalKey!==key)return null;
  return Object.freeze(value);
 };
 /*BEGIN_NATIVE_LONG_CHAT1*/
 const readTimelineState=()=>{
  const g=generation,k=key,available=!disposed&&!draftHold&&!!k&&JSON.stringify(base())===k;
  const value={available,loading:available&&timelineBusy,failure:available?(state.timelineFailure??null):null,olderAvailable:available&&!!state.timelineCursor,newerAvailable:available&&!!state.timelineNewerCursor,busy:available&&(writeBusy||selectionBusy),pending:available&&(!!pending||!!selectionPending),entryCount:available?state.entries.length:0,cacheBytes:available?(state.timelineCacheBytes??0):0};
  return g===generation&&k===key?Object.freeze(value):Object.freeze({available:false,loading:false,failure:null,olderAvailable:false,newerAvailable:false,busy:false,pending:false,entryCount:0,cacheBytes:0});
 };
 /*END_NATIVE_LONG_CHAT1*/
 const readDeliveryScope=()=>{
  const owner=base(),selected=state.selected;
  if(!deliveryOffered||disposed||draftHold||displayWithheld||!selected||!owner||JSON.stringify(owner)!==key||
     selected.assistantId!==owner.assistantId||selected.effectiveUserId!==owner.effectiveUserId)return null;
  return {...owner,conversationId:selected.conversationId};
 };
 const queryDelivery=async(operation,payload)=>{
  const owner=readDeliveryScope(),t=ticket();
  if(!owner||!['lookupSubmission','unsettledSubmissions','historyChanges'].includes(operation))throw stale();
  const args={...payload,conversationId:owner.conversationId};
  const envelope=await callApi('/api/runtime/v1/conversations',{method:'POST',body:JSON.stringify({
    producerPin:unifiedDesktopConsumerPins['conversation-delivery'],request:request(operation,args)})},t);
  if(!current(t)||JSON.stringify(readDeliveryScope())!==JSON.stringify(owner))throw stale();
  return readDeliveryResult(envelope,owner,operation,args);
 };
 const catchUp=async(follow=()=>true)=>{
  const owner=readDeliveryScope();
  if(!owner||timelineBusy||writeBusy||selectionBusy||selectionPending||pending||messageUncertain||deliverySequence===null)return;
  const token=ticket(),n=++deliveryRead,manual=sequence.get('timeline'),start=deliverySequence;
  const active=()=>current(token)&&n===deliveryRead&&manual===sequence.get('timeline')&&!writeBusy&&!timelineBusy&&
    !selectionBusy&&!pending&&!selectionPending&&readDeliveryScope()?.conversationId===owner.conversationId;
  // Readers can move during this request. A later manual page read or scope
  // transition always wins over an automatic refresh.
  let after=start,changed=false,needSnapshot=false;
  const replacements=new Map();
  try{
   for(let step=0;step<24;step++){
    const page=await queryDelivery('historyChanges',{after,contextGeneration:owner.contextGeneration,pageSize:50});
    if(!active())return;
    for(const event of page.events){
     changed=true;
     const entry=event.entry;
     if(!entry){needSnapshot=true;continue;}
     if((replacements.get(entry.entryId)?.revision??0)<entry.revision)replacements.set(entry.entryId,entry);
    }
    after=page.next;
    if(!page.hasMore)break;
    if(step===23)throw Object.assign(Error('Snapshot required.'),{status:409});
   }
  }catch(error){
   if(!active()||error.stale)return;
   if(error.status===409||error.invalidDelivery){
    state.search=null;state.entries=[];timelinePages=[];deliverySequence=null;emit();
    await loadTimeline();return;
   }
   throw error;
  }
  if(!changed||!active())return;
  state.search=null;
  const visible=new Set(state.entries.map(row=>row.entryId));
  let appended=false;
  for(const entry of replacements.values())if(!visible.has(entry.entryId)&&entry.order>(state.entries.at(-1)?.order??0))appended=true;
  // Remove changed snippets and rich surfaces before any later network call.
  // A newer tombstone also dominates the original cached content.
  for(const page of timelinePages){
   page.entries=page.entries.map(old=>{
    const next=replacements.get(old.entryId);
    return next&&next.revision>old.revision?maskErasedEntry(next):old;
   });
   page.bytes=timelineBytes(page.entries);
  }
  state.entries=timelinePages.flatMap(p=>p.entries);
  state.timelineCacheBytes=timelinePages.reduce((count,p)=>count+p.bytes,0);
  deliverySequence=after;
  if(appended)state.timelineNewerAvailable=true;
  if(state.timelineCacheBytes>timelineCacheBudget){timelinePages=[];state.entries=[];deliverySequence=null;}
  emit();
  if(!active())return;
  if(deliverySequence===null||follow()&&(appended||needSnapshot||replacements.size))await loadTimeline();
  if(!current(token)||n!==deliveryRead||state.selected?.conversationId!==owner.conversationId)return;
  const selection=await read(owner.conversationId,token);
  if(!current(token)||n!==deliveryRead||state.selected?.conversationId!==owner.conversationId)return;
  if(selection.revision>=state.selected.revision)state.selected=selection;
  await refreshLists();
 };
 const draftKey=()=>state.selected?.conversationId;
 const controller={readDeliveryScope,queryDelivery,catchUp,
  savedNavigationReady:()=>!!session&&!session.ended&&!writeBusy&&!selectionBusy&&!pending&&!selectionPending&&
    !draftHold&&!displayWithheld&&!!key&&JSON.stringify(base())===key,messageAction,reactionAction,readInputBinding,withholdDisplay,restoreDisplay,protectTemporaryContext,recheckTemporaryContext:()=>draftHold?refresh():undefined,retireRenderedContent,/*BEGIN_NATIVE_SAVED_TEXT_DELETE2*/eraseEntry,/*END_NATIVE_SAVED_TEXT_DELETE2*//*BEGIN_NATIVE_LONG_CHAT1*/readTimelineState,/*END_NATIVE_LONG_CHAT1*/refresh,loadList,loadTimeline,select,selectHit,create:title=>mutate('create',null,title),mutate,search,reconcile,retry,invalidate,
  readBindingState,/*BEGIN_NATIVE_DAILY5*/subscribeBinding(listener){bindingListeners.add(listener);try{listener(readBindingState());}catch{}return()=>bindingListeners.delete(listener);},/*END_NATIVE_DAILY5*/readSelection:()=>!draftHold&&!selectionPending&&key===JSON.stringify(base())?clone(state.selected):null,
  snapshot:()=>clone(displayState()),subscribe(listener){listeners.add(listener);listener(clone(displayState()));return()=>listeners.delete(listener);},
  writeDraft(text,scroll=0){if(draftHold)throw stale();ticket();const selected=draftKey();if(!selected)return;if(!drafts.has(selected)&&drafts.size>=1000){const clean=[...drafts].find(([,value])=>!value.text);if(clean)drafts.delete(clean[0]);else throw invalidProof('The page draft limit is full. Discard an unsent draft before starting another.');}drafts.set(selected,{text:String(text).slice(0,4000),scroll:Number.isFinite(scroll)?Math.max(0,scroll):0});},
  readDraft(){return !draftHold&&key===JSON.stringify(base())?clone(drafts.get(draftKey())??{text:'',scroll:0}):{text:'',scroll:0};},
  dispose(){invalidate();disposed=true;/*BEGIN_NATIVE_DAILY5*/emitBinding();bindingListeners.clear();/*END_NATIVE_DAILY5*/listeners.clear();}};
 nativeHistoryDraftHolds.set(controller,()=>{const proof=readNativeUserContextDraftContinuity(contextOwner());return !disposed&&draftHold&&proof?.identity===draftHold.identity&&proof.ownerKey===draftHold.ownerKey&&proof.protectionEpoch===draftHold.protectionEpoch?Object.freeze({...draftHold}):null;});
 return controller;
}

export function installConversationHistory({anchor,timelineAnchor,api,scope,navigate,document:doc=globalThis.document,window:win=globalThis.window,onSelection=()=>{},dailyView=false,conversationRoom=null,draftCoordinator=null}){
 const model=createConversationHistory({api,scope,navigate,contextOwner:()=>win.lifestreamUserContext,verifyTemporaryDraft:candidate=>resumeNativeDailyContextDraft(conversationRoom,installedHistoryOwner,anchor,candidate)});
 anchor.innerHTML='<button type="button" data-history="new">New chat</button><label>New chat title<input data-history="new-title" maxlength="200" value="New chat"></label><form data-history="search-form"><label>Search chats<input data-history="query" type="search" maxlength="512" required></label><button type="submit">Search chats</button></form><p data-history="status" role="status" aria-live="polite"></p><button type="button" data-history="refresh">Refresh chats</button><button type="button" data-history="reconcile" hidden>Reconcile pending change</button><button type="button" data-history="retry" hidden>Retry same change</button><div data-history="search"></div><details class="chat-thread-section" open><summary><span aria-hidden="true">⌖</span> Pinned</summary><div data-history="pinned"></div><button type="button" data-history="more-pinned">More pinned chats</button></details><details class="chat-thread-section" open><summary><span aria-hidden="true">◷</span> Recent</summary><div data-history="recent"></div><button type="button" data-history="more-recent">More recent chats</button></details><details><summary>Archived chats</summary><div data-history="archived"></div><button type="button" data-history="more-archived">More archived chats</button></details>';
 if(timelineAnchor)timelineAnchor.innerHTML=dailyView?'<p data-history="timeline-status" role="status"></p><button type="button" data-history="older">Older messages</button><ol data-history="entries" aria-label="Messages"></ol><button type="button" data-history="newer" hidden>Newer messages</button><button type="button" data-history="latest" aria-label="Jump to latest message" title="Jump to latest message" hidden><svg aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"></path></svg></button><button type="button" data-history="timeline-retry" hidden>Retry loading messages</button>':'<h4 data-history="title">Saved conversation</h4><p data-history="timeline-status" role="status"></p><button type="button" data-history="older">Load older messages</button><ol data-history="entries" aria-label="Saved conversation timeline"></ol><button type="button" data-history="newer" hidden>Load newer messages</button><button type="button" data-history="latest" hidden>Load latest messages</button><button type="button" data-history="timeline-retry" hidden>Retry loading messages</button><p data-history="limitations" class="muted"></p>';
 const dailyNodes=dailyView?new Map([...anchor.querySelectorAll("[data-history]")].map(node=>[node.dataset.history,node])):null;
 const get=name=>dailyNodes?dailyNodes.get(name):anchor.querySelector(`[data-history="${name}"]`),timeline=name=>timelineAnchor?.querySelector(`[data-history="${name}"]`);
 let removeLocalTurnDisplay=null,installedHistoryOwner=null,selectedId=null,disposed=false,inputScope='',renameDrafts=new Map(),focusedJump=null,renderGeneration=null;
 const run=fn=>async event=>{event?.preventDefault();try{return await fn();}catch(error){if(!error.stale&&!disposed&&scope()?.privateAllowed!==false)get('status').textContent=error.message;}};
 const button=(text,action)=>{const node=doc.createElement('button');node.type='button';node.textContent=text;node.onclick=run(action);return node;};
 let editing=null;
 const readAloudBinding=conversationRoom?.readSavedMessageBinding,readAloudCare=conversationRoom?.canPreviewResponseCue;
 const readAloud=dailyView&&conversationRoom?createSavedMessageReadAloud({api,room:conversationRoom,onChange:()=>{if(!disposed)render(model.snapshot());},document:doc,window:win,current:(entry,binding)=>{const now=readAloudBinding?.call(conversationRoom);return conversationRoom.readSavedMessageBinding===readAloudBinding&&conversationRoom.canPreviewResponseCue===readAloudCare&&now?.assistantId===binding?.assistantId&&now?.profileRevision===binding?.profileRevision&&actionCurrent(entry,{generation:binding?.generation});}}):null;
 const actionCurrent=(entry,state)=>!disposed&&!doc.hidden&&scope()?.privateAllowed!==false&&timelineAnchor?.isConnected&&!timelineAnchor.closest('[hidden],[inert]')&&model.snapshot().generation===state.generation&&model.readSelection()?.conversationId===entry.conversationId&&model.snapshot().entries.some(row=>row.entryId===entry.entryId&&row.revision===entry.revision&&row.state===entry.state&&row.content?.state==='retained'&&row.content.text===entry.content.text);
 const clearEdit=()=>{editing=null;render(model.snapshot());return true;};
 const unregisterDraft=draftCoordinator?.register({id:'daily-message-edit',destination:'conversation',scope:()=>editing?JSON.stringify([editing.generation,editing.entry.conversationId,editing.entry.entryId,editing.entry.revision]):null,isDirty:()=>!!editing&&editing.text!==editing.entry.content.text,discard:clearEdit,focus:()=>timelineAnchor?.querySelector('[data-message-edit]')?.focus()});
 const messageIcon=(node,label)=>{const paths={'Copy message':'M9 9h12v12H9z M5 15H3V3h12v2','Edit message':'M4 20l1-5L17 3l4 4L9 19z M14 6l4 4','Good response':'M7 21H3V9h4 M7 9l5-7h2v7h6l1 2-3 10H7z','Bad response':'M7 3H3v12h4 M7 15l5 7h2v-7h6l1-2-3-10H7z','Read aloud':'M3 9h4l5-5v16l-5-5H3z M16 8c3 2 3 6 0 8 M19 4c6 4 6 12 0 16','Stop read aloud':'M5 5h14v14H5z','Fork chat from this message':'M6 3v12c0 4 12 4 12-2V3 M3 6l3-3 3 3 M15 6l3-3 3 3','Delete saved text':'M3 6h18 M8 6V3h8v3 M5 6l1 15h12l1-15 M10 10v7 M14 10v7'};node.innerHTML='<svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[label]+'"></path></svg>';};
 const appendMessageActions=(node,entry,state,blocked)=>{
  const actions=doc.createElement('div');actions.className='room-message-actions';actions.setAttribute('role','group');actions.setAttribute('aria-label','Message actions');
  const action=(label,glyph,fn)=>{const control=button(glyph,()=>fn());control.className='message-icon-button';messageIcon(control,label);control.title=label;control.setAttribute('aria-label',label);control.disabled=blocked||state.timelineLoading;control.onclick=async event=>{if(event?.isTrusted!==true||!actionCurrent(entry,state))return;await run(fn)(event);};actions.append(control);return control;};
  action('Copy message','⧉',async()=>{if(!win.navigator?.clipboard?.writeText)throw Error('Clipboard access is unavailable in this browser.');await win.navigator.clipboard.writeText(entry.content.text);});
  const own=scope()?.principalId===entry.effectiveUserId,writeReady=own&&Number.isSafeInteger(entry.revision)&&entry.revision>0;
  if(writeReady&&entry.speaker==='human'&&entry.state==='completed'&&entry.actorId===scope()?.principalId)action('Edit message','✎',()=>{if(editing)return;editing={entry:clone(entry),generation:state.generation,text:entry.content.text};render(model.snapshot());});
  if(writeReady&&terminalAssistant(entry)){
   for(const [rating,label,glyph] of [['good','Good response','♡'],['bad','Bad response','♧']]){const control=action(label,glyph,()=>model.messageAction('rate',entry.entryId,entry.revision,entry.feedback?.rating===rating?null:rating));control.setAttribute('aria-pressed',String(entry.feedback?.rating===rating));control.disabled=control.disabled||state.feedbackUnavailable===true;if(state.feedbackUnavailable)control.title=label+' — current feedback unavailable';}
   action(readAloud?.isPlaying(entry)?'Stop read aloud':'Read aloud','♬',()=>{if(readAloud?.isPlaying(entry))return readAloud.stop();const binding=readAloudBinding?.call(conversationRoom);if(!readAloud||!binding)throw Error('Read aloud is unavailable in this session.');return readAloud.play(entry,{...binding,generation:state.generation}).then(done=>{if(!done)throw Error('Read aloud stopped or could not complete. No settings changed.');});});
   action('Fork chat from this message','⑂',async()=>{const popup=win.open?.('about:blank','_blank');if(!popup)throw Error('Allow a new window to fork this chat.');try{popup.opener=null;const result=await model.messageAction('fork',entry.entryId,entry.revision);if(!actionCurrent(entry,state)){popup.close?.();return;}popup.location.href=new URL('/daily/?conversation='+encodeURIComponent(result.conversationId),win.location?.href??globalThis.location.href).href;}catch(error){popup.close?.();throw error;}});
  }
  node.append(actions);
  if(writeReady&&terminalAssistant(entry))appendReactionControls(node,entry,{document:doc,current:()=>actionCurrent(entry,state),disabled:blocked||state.timelineLoading,change:(operation,value)=>model.reactionAction(entry,operation,value),onError:error=>{void run(()=>{throw error;})();}});
  if(editing?.entry.entryId===entry.entryId){
   if(editing.generation!==state.generation||editing.entry.revision!==entry.revision){editing=null;return;}
   const form=doc.createElement('form'),input=doc.createElement('textarea');form.className='room-message-edit';input.setAttribute('data-message-edit','');input.setAttribute('aria-label','Edit saved message');input.maxLength=32768;input.value=editing.text;input.oninput=()=>{if(editing)editing.text=input.value;};
   const help=doc.createElement('p');help.textContent='Save edits this message only. Later messages and the original revision stay in history; nothing is resent.';
   const save=button('Save edit',async()=>{if(!actionCurrent(entry,state)||!editing)return;const text=editing.text;await model.messageAction('edit',entry.entryId,entry.revision,text);editing=null;render(model.snapshot());});save.onclick=async event=>{if(event?.isTrusted===true&&actionCurrent(entry,state))await run(async()=>{await model.messageAction('edit',entry.entryId,entry.revision,editing.text);editing=null;render(model.snapshot());})(event);};
   const cancel=button('Cancel',clearEdit);save.disabled=cancel.disabled=blocked;form.append(input,help,save,cancel);form.onsubmit=event=>event.preventDefault();node.append(form);
  }
 };
 /*BEGIN_NATIVE_LONG_CHAT1*/
 const timelineScroll=timelineAnchor?.closest('.room-scroll-body')??timelineAnchor;
 let previousScroll=timelineScroll?.scrollTop??0,programmaticScroll=false,removeTimelineScroll=null;
 let followLatest=true,scrollConversation=null,readingAnchor=null;
 const latestButton=timeline('latest');
 if(dailyView&&latestButton)timelineScroll.closest('.daily-dialogue')?.querySelector('.composer-area')?.prepend(latestButton);
 let scrolledUp=false,canJump=false,hasNewerPage=false,hasNewerMessages=false;
 const nearBottom=()=>timelineScroll.scrollHeight-timelineScroll.clientHeight-timelineScroll.scrollTop<=4;
 const awayFromLatest=()=>{
  if(!scrolledUp||!canJump||disposed||doc.hidden||!timelineScroll.clientHeight||timelineScroll.scrollHeight<=timelineScroll.clientHeight+4)return false;
  // The newest reply can still be live during the saved history handoff.
  const live=timelineScroll.querySelector('.daily-local-turns');
  const lastLive=live&&!live.hidden?[...live.children].findLast(node=>!node.hidden):null;
  if(!lastLive&&hasNewerPage)return true;
  if(nearBottom())return false;
  const last=lastLive??timeline('entries').lastElementChild;
  if(!last)return false;
  const bounds=timelineScroll.getBoundingClientRect(),bubble=(last.querySelector('.room-message-bubble')??last).getBoundingClientRect();
  return bubble.top>=bounds.bottom;
 };
 const updateJump=()=>{if(dailyView&&latestButton)latestButton.hidden=!awayFromLatest();};
 const scrollToLatest=()=>{
  if(!dailyView||!timelineScroll?.clientHeight||disposed)return;
  if(followLatest){
   timelineScroll.scrollTop=Math.max(0,timelineScroll.scrollHeight-timelineScroll.clientHeight);
   previousScroll=timelineScroll.scrollTop;
  }
  updateJump();
 };
 const visibleTimelineAnchor=()=>{
  if(!timelineScroll||!timelineAnchor?.isConnected)return null;
  const bounds=timelineScroll.getBoundingClientRect();
  for(const node of timeline('entries')?.children??[]){const rect=node.getBoundingClientRect();if(rect.bottom>bounds.top&&rect.top<bounds.bottom)return {entryId:node.dataset.entryId,offset:rect.top-bounds.top};}
  return null;
 };
 const restoreTimelineAnchor=saved=>{
  if(!saved||!timelineScroll)return;
  const node=[...timeline('entries').children].find(n=>n.dataset.entryId===saved.entryId);if(!node)return;
  const delta=node.getBoundingClientRect().top-timelineScroll.getBoundingClientRect().top-saved.offset;
  if(delta){programmaticScroll=true;timelineScroll.scrollTop+=delta;previousScroll=timelineScroll.scrollTop;queueMicrotask(()=>{programmaticScroll=false;});}
 };
 // A resize observer runs after line wrapping. Remember the last position
 // that the reader actually chose, including on engines without scroll anchoring.
 const rememberReader=()=>{
  if(!dailyView||followLatest||!selectedId){readingAnchor=null;return;}
  if(timelineScroll?.clientHeight)readingAnchor=visibleTimelineAnchor();
 };
 const reflowReader=()=>{
  if(disposed||!dailyView||!timelineScroll?.clientHeight)return;
  if(!followLatest&&readingAnchor&&selectedId===scrollConversation)restoreTimelineAnchor(readingAnchor);
  scrollToLatest();
 };
 /*END_NATIVE_LONG_CHAT1*/
 const render=state=>{
  void readAloud?.reconcile();
  const conversationId=state.selected?.conversationId;
  if(dailyView&&conversationId&&conversationId!==scrollConversation){
   scrollConversation=conversationId;readingAnchor=null;
   scrolledUp=false;followLatest=true;
  }
  let jumpFocused=false;/*BEGIN_NATIVE_LONG_CHAT1*/const keptAnchor=(!dailyView||!followLatest)&&state.generation===renderGeneration&&state.selected?.conversationId===selectedId?visibleTimelineAnchor():null;/*END_NATIVE_LONG_CHAT1*/
  if(renderGeneration!==state.generation){renderGeneration=state.generation;editing=null;renameDrafts.clear();get('query').value='';get('new-title').value='New chat';}
  const active=doc.activeElement,activeRename=active?.isConnected!==false?active?.getAttribute?.('data-history-rename'):null,selection=activeRename?{start:active.selectionStart,end:active.selectionEnd}:null;if(activeRename&&Object.values(state.lists).some(list=>list.some(v=>v.conversationId===activeRename)))renameDrafts.set(activeRename,active.value);
  const available=!!scope()&&scope().privateAllowed!==false,blocked=state.busy||state.pending||state.messageWriteUnconfirmed===true||!available;get('status').textContent=state.messageWriteUnconfirmed?'Message change outcome is unconfirmed. No repeat request will be sent from this owner.':dailyView&&['Saved conversation selected.','Choose a saved conversation or start a new chat.','Private history display protected.','Private conversation history is unavailable in this context.','Sign in and select an Assistant.'].includes(state.status)?'':state.status;for(const name of ['new','refresh'])get(name).disabled=state.busy||!available;get('new').disabled=blocked;get('reconcile').hidden=!state.pending;get('reconcile').disabled=state.busy;get('retry').hidden=!state.pending||!state.status.includes('Retry the same');get('retry').disabled=state.busy;
  for(const filter of ['pinned','recent','archived']){const container=get(filter);container.replaceChildren();for(const record of state.lists[filter]){const item=doc.createElement('div');item.append(button(record.title,async()=>{
    if(await model.select(record.conversationId)&&dailyView&&
      model.readSelection()?.conversationId===record.conversationId){
     readingAnchor=null;scrolledUp=false;followLatest=true;scrollToLatest();
    }
   }));item.children[0].setAttribute('aria-pressed',String(state.selected?.conversationId===record.conversationId));item.children[0].disabled=blocked;const rename=doc.createElement('form'),title=doc.createElement('input');title.dataset.historyRename=record.conversationId;title.value=renameDrafts.get(record.conversationId)??record.title;title.oninput=()=>renameDrafts.set(record.conversationId,title.value);title.maxLength=200;title.setAttribute('aria-label',`Rename ${record.title}`);const renameAction=async()=>{renameDrafts.set(record.conversationId,title.value);const saved=await model.mutate('rename',record.conversationId,title.value,record.revision);if(saved){renameDrafts.delete(record.conversationId);render(model.snapshot());}};rename.append(title,button('Rename',renameAction));rename.onsubmit=run(renameAction);item.append(rename,button(record.archived?'Restore':record.pinned?'Unpin':'Pin',()=>model.mutate(record.archived?'restore':record.pinned?'unpin':'pin',record.conversationId,undefined,record.revision)));if(!record.archived)item.append(button('Archive',()=>model.mutate('archive',record.conversationId,undefined,record.revision)));for(const b of item.querySelectorAll('button'))b.disabled=blocked;if(dailyView){item.className='chat-row-native';const actions=doc.createElement('details'),menu=doc.createElement('summary');menu.textContent='Chat options';menu.setAttribute('aria-label','Options for '+record.title);actions.append(menu);while(item.children.length>1)actions.append(item.children[1]);item.append(actions);}container.append(item);}if(!container.children.length)container.textContent=dailyView?(filter==='recent'?'No chats yet.':''):'No chats in this list.';get('more-'+filter).hidden=!state.cursors[filter];get('more-'+filter).disabled=state.busy;}
  get('search').replaceChildren();if(state.search){if(state.search.state==='unavailable')get('search').textContent='Search is unavailable for this context.';else{for(const hit of state.search.results){const node=button(`${hit.excerpt} · ${hit.occurredAt}`,async()=>{
    const selected=await model.selectHit(hit);
    if(dailyView&&selected&&!disposed&&!doc.hidden&&scope()?.privateAllowed===true&&
      model.readSelection()?.conversationId===hit.conversationId){
     get('search').dispatchEvent(new CustomEvent('lifestream-chat-found'));
    }
   });node.disabled=blocked;get('search').append(node);}if(!state.search.results.length)get('search').textContent='No matching chats.';if(state.search.nextCursor)get('search').append(button('More search results',()=>model.search(state.search.query,true)));}}
  if(timelineAnchor){if(dailyView)reconcileNativeDailyCanonicalTurnDisplay(conversationRoom,installedHistoryOwner,anchor);if(!dailyView)timeline('title').textContent=state.selected?.title??'Saved conversation';timeline('entries').replaceChildren();const localTurns=dailyView?readNativeDailyLocalTurnDisplay(conversationRoom,installedHistoryOwner,anchor):null;for(const entry of state.entries){if(dailyView&&entry.content.state==='unavailable'&&!entry.erasePending&&localTurns?.some(turn=>turn.conversationId===entry.conversationId&&turn.turnId===entry.turnId&&turn.speaker===entry.speaker))continue;const node=doc.createElement('li');node.dataset.entryId=entry.entryId;node.tabIndex=-1;if(dailyView)node.dataset.speaker=entry.speaker;const label=doc.createElement('strong');label.textContent=dailyView?conversationEntrySpeaker(entry,scope()):`${conversationEntrySpeaker(entry,scope())} · ${entry.modality} · ${entry.state}`;const content=doc.createElement('div');content.className='room-turn-text';renderMessageContent(content,entry.content.state==='retained'?entry.content.text:entry.content.state==='redacted'?'Content redacted.':'Content unavailable.',{markdown:entry.speaker==='assistant'&&entry.content.state==='retained',document:doc});const time=doc.createElement('time');time.setAttribute('datetime',entry.createdAt);time.setAttribute('aria-label',entry.createdAt);time.textContent=dailyView?new Date(entry.createdAt).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}):`${new Date(entry.createdAt).toLocaleString()} (${entry.createdAt})`;if(dailyView){const bubble=doc.createElement('div');bubble.className='room-message-bubble';bubble.append(label,content);
   if(entry.state!=='completed'){
    const lifecycle=doc.createElement('span');lifecycle.className='room-turn-state';
    lifecycle.textContent=({submitted:'Submitted',accepted:'Accepted',generating:'Generating…',
      interrupted:entry.content.state==='retained'&&entry.content.text?'Interrupted · partial reply':'Interrupted',failed:'Failed · incomplete'})[entry.state]??'Incomplete';
    node.append(bubble,lifecycle,time);
   }else node.append(bubble,time);
   time.title=new Date(entry.createdAt).toLocaleString();}else node.append(label,time,content);if(dailyView){const previous=timeline('entries').lastElementChild,grouped=previous?.dataset.speaker===entry.speaker&&previous.querySelector('strong')?.textContent===label.textContent;label.hidden=grouped;node.classList.toggle('speaker-grouped',grouped);if(grouped&&previous.querySelector('time'))previous.querySelector('time').hidden=true;}if(dailyView&&entry.content.state==='retained')appendMessageActions(node,entry,state,blocked);/*BEGIN_NATIVE_SAVED_TEXT_DELETE2*/if(entry.erasePending){const pendingText=doc.createElement('p');pendingText.textContent='Saved text deletion is not confirmed.';node.append(pendingText);}else if(entry.content.state==='retained'&&Number.isSafeInteger(entry.revision)&&entry.revision>0&&scope()?.principalId===entry.effectiveUserId){const erase=doc.createElement('button');erase.type='button';erase.className='message-icon-button';messageIcon(erase,'Delete saved text');erase.title='Delete saved text';erase.setAttribute('aria-label','Delete saved text');erase.setAttribute('data-history-erase-entry','');erase.disabled=blocked||state.timelineLoading;erase.onclick=async event=>{if(event?.isTrusted!==true)return;await run(()=>{if(disposed||doc.hidden||!timelineAnchor.isConnected||timelineAnchor.closest('[hidden],[inert]'))return false;return model.eraseEntry(entry.entryId,entry.revision,({revision})=>{if(disposed||doc.hidden||!timelineAnchor.isConnected||timelineAnchor.closest('[hidden],[inert]'))return false;return win.confirm(`Delete this entry’s saved text (revision ${revision})? Its metadata stays. Personal memory is separate.`);});})(event);};if(dailyView){const actions=node.querySelector('.room-message-actions')??doc.createElement('div');actions.className='room-message-actions';actions.append(erase);node.append(actions);}else node.append(erase);}/*END_NATIVE_SAVED_TEXT_DELETE2*/if(!dailyView&&entry.actorId!==entry.effectiveUserId){const detail=doc.createElement('details'),summary=doc.createElement('summary'),identities=doc.createElement('p');summary.textContent='Attribution details';identities.textContent=`Actual actor: ${entry.actorId} · Effective user: ${entry.effectiveUserId}`;detail.append(summary,identities);node.append(detail);}timeline('entries').append(node);if(dailyView&&entry.speaker==='assistant'&&entry.state==='completed'&&entry.content.state==='retained'&&!entry.erasePending&&entry.listSurface&&conversationRoom?.renderSavedList?.(entry.listSurface,node,entry.conversationId)&&entry.listPresentation)renderMessageContent(content,listDisplayText(entry.content.text,entry.listPresentation,'card'),{markdown:true,document:doc});if(entry.entryId===state.matchEntryId&&state.matchJump!==focusedJump){node.focus();node.scrollIntoView({block:'nearest'});focusedJump=state.matchJump;jumpFocused=true;}}timeline('timeline-status').textContent=dailyView?(state.timelineFailure?'Messages could not be loaded. Retry to continue.':state.timelineLoading?'Loading messages…':state.entries.length&&state.entries.every(entry=>entry.content.state==='unavailable')?'Message text is not saved.':'') :state.selected?state.timelineLoading?'Loading saved messages…':state.timelineFailure?'Messages could not be loaded. Your current view is kept; retry or refresh.':state.entries.length?'Scroll up to load older saved messages. Older and newer controls move through this window without deleting saved messages.':(dailyView?'No saved messages yet.':'No saved entries. New local replies are shown separately.'):(dailyView?'Send a message to start your conversation.':'Select or create a conversation to send text or voice replies.');timeline('older').hidden=!state.timelineCursor;/*BEGIN_NATIVE_LONG_CHAT1*/timeline('older').disabled=blocked||state.timelineLoading;timeline('newer').hidden=!state.timelineNewerCursor;timeline('newer').disabled=blocked||state.timelineLoading;hasNewerPage=!!state.timelineNewerCursor;
   hasNewerMessages=state.timelineNewerAvailable||hasNewerPage;
   canJump=!!conversationId&&!blocked&&!state.timelineLoading&&!state.timelineFailure;
   if(!dailyView)latestButton.hidden=!hasNewerMessages;
   latestButton.disabled=blocked||state.timelineLoading;timeline('timeline-retry').hidden=!state.timelineFailure;timeline('timeline-retry').disabled=blocked||state.timelineLoading;if(jumpFocused){
    // A short chat can show both the match and its last turn. Waiting for
    // a scroll event in that case would strand the next reply off-screen.
    followLatest=!hasNewerPage&&nearBottom();
    scrolledUp=!followLatest;
   }
   else if(dailyView&&followLatest)scrollToLatest();
   else restoreTimelineAnchor(keptAnchor);
   updateJump();
   /*END_NATIVE_LONG_CHAT1*/if(!dailyView)timeline('limitations').textContent=state.limitations.join(' ');}
  if(activeRename&&!jumpFocused){const restored=anchor.querySelector(`[data-history-rename="${activeRename}"]`);restored?.focus({preventScroll:true});if(restored&&Number.isInteger(selection.start))restored.setSelectionRange?.(selection.start,selection.end);}
  const binding=model.readSelection()??state.inputSelection??null;if(selectedId!==binding?.conversationId){selectedId=binding?.conversationId;onSelection(binding);}
  if(timelineAnchor)rememberReader();
 };
 const unsubscribe=model.subscribe(render);
 let watched=null,refreshInFlight=false;
 const restoreUnsettled=()=>{
  const scope=model.readDeliveryScope();
  if(!dailyView||disposed||doc.hidden||!scope||model.readTimelineState().loading){if(!scope)watched=null;return;}
  const owner=JSON.stringify(scope);
  if(owner===watched)return;
  watched=owner;
  queueMicrotask(()=>{if(!disposed&&watched===owner)void conversationRoom?.restoreSubmissions?.();});
 };
 const watchDelivery=model.subscribe(restoreUnsettled);
 get('new').onclick=run(()=>model.create(get('new-title').value));get('refresh').onclick=run(()=>model.refresh());get('reconcile').onclick=run(()=>model.reconcile());get('retry').onclick=run(()=>model.retry());get('search-form').onsubmit=run(()=>model.search(get('query').value));for(const filter of ['pinned','recent','archived'])get('more-'+filter).onclick=run(()=>model.loadList(filter,true));if(timelineAnchor)timeline('older').onclick=run(()=>{followLatest=false;return model.loadTimeline(true);});
 /*BEGIN_NATIVE_LONG_CHAT1*/
 if(timelineAnchor){
  timeline('newer').onclick=run(()=>model.loadTimeline({direction:'newer'}));
  latestButton.onclick=run(async()=>{
   if(dailyView&&(latestButton.hidden||!canJump||scope()?.privateAllowed!==true))return;
   scrolledUp=false;followLatest=true;
   if(!dailyView||hasNewerMessages)await model.loadTimeline();
   scrollToLatest();
  });
  timeline('timeline-retry').onclick=run(()=>{const state=model.readTimelineState();if(!state.available||!state.failure)return;return model.loadTimeline(state.failure==='latest'?false:{direction:state.failure});});
  const upScroll=()=>{
   const top=timelineScroll.scrollTop,up=top<previousScroll;
   if(dailyView&&!programmaticScroll&&top!==previousScroll){
    // Removing the activity link can move the browser's scroll anchor
    // down just as a new reply grows. That movement isn't a request to
    // read older turns. Keep following until the reader goes up.
    followLatest=!hasNewerPage&&(nearBottom()||followLatest&&!up);
    if(followLatest){
     const catchUp=scrolledUp&&canJump&&hasNewerMessages&&scope()?.privateAllowed===true;
     scrolledUp=false;
     if(catchUp)void run(()=>model.loadTimeline())();
    }else if(up&&canJump)scrolledUp=true;
    rememberReader();updateJump();
   }
   previousScroll=top;
   const visibility=scope();if(!up||programmaticScroll||disposed||doc.hidden||!timelineAnchor.isConnected||timelineAnchor.closest('[hidden],[inert]')||!visibility||visibility.privateAllowed===false)return;
   const bounds=timelineScroll.getBoundingClientRect(),entries=timeline('entries').getBoundingClientRect(),state=model.readTimelineState();
   if(entries.top<bounds.bottom&&entries.bottom>bounds.top&&entries.top>=bounds.top-96&&state.available&&state.olderAvailable&&!state.loading&&!state.failure&&!state.busy&&!state.pending)void run(()=>model.loadTimeline(true))();
  };
  timelineScroll.addEventListener('scroll',upScroll,{passive:true});
  // Saved history and streaming bubbles grow in separate children of the same pane.
  const resize=dailyView&&win.ResizeObserver?new win.ResizeObserver(reflowReader):null;
  if(resize){
   resize.observe(timelineScroll);
   for(const child of timelineScroll.children)resize.observe(child);
  }
  removeTimelineScroll=()=>{resize?.disconnect();timelineScroll.removeEventListener('scroll',upScroll);if(dailyView)latestButton.remove();};
 }
 /*END_NATIVE_LONG_CHAT1*/
 const listeners=[];const on=(name,fn)=>{win.addEventListener(name,fn);listeners.push(()=>win.removeEventListener(name,fn));};
 const refresh=run(()=>{if(dailyView&&scope()?.privateAllowed===false&&model.readInputBinding()){model.withholdDisplay();return;}const next=JSON.stringify(scope());if(next!==inputScope){inputScope=next;renameDrafts.clear();get('query').value='';get('new-title').value='New chat';}return model.refresh();});for(const name of ['lifestream-auth','lifestream-assistant','lifestream-session-context'])on(name,refresh);on('lifestream-shell-scope',run(()=>{const proof=readNativeUserContextDraftContinuity(win.lifestreamUserContext);if(proof?.stage==='verified')return model.recheckTemporaryContext();}));on('lifestream-user-context',run(()=>{const proof=readNativeUserContextDraftContinuity(win.lifestreamUserContext);if(proof?.stage==='verified')return model.recheckTemporaryContext();if(proof){if(!model.protectTemporaryContext())model.invalidate();}else if(win.lifestreamUserContext?.readScopeState()?.phase!=='ready')model.invalidate();}));
 on('lifestream-audience',event=>{if(dailyView&&event.detail?.cause==='temporaryRestored'&&event.detail?.privateAllowed!==true&&event.detail?.sourcePrivateAllowed===true&&!disposed&&(readNativeDailyPendingSelectionRepair(conversationRoom,installedHistoryOwner,anchor)||anchor.isConnected&&anchor.ownerDocument===doc&&(model.readInputBinding()||readNativeHistoryDraftHold(installedHistoryOwner,anchor)))){model.withholdDisplay();return;}if(event.detail?.cause==='temporaryUnavailable'){model.withholdDisplay();return;}if(event.detail?.cause==='temporaryRestored'&&event.detail.privateAllowed===true){model.restoreDisplay();void refresh();return;}model.invalidate();renameDrafts.clear();get('query').value='';get('new-title').value='New chat';if(scope()?.privateAllowed!==false)void refresh();});
 const catchUp=async()=>{
  if(refreshInFlight||!dailyView||disposed||doc.hidden||!model.readDeliveryScope()||conversationRoom?.submissionInFlight?.())return;
  refreshInFlight=true;
  try{await model.catchUp(()=>followLatest);}catch(error){
   if(!error.stale&&!disposed&&model.readDeliveryScope())get('status').textContent='History update unavailable. Refresh to check again.';
  }finally{refreshInFlight=false;}
 };
 const resume=()=>{restoreUnsettled();void catchUp();};
 // An offline event can retire the entire history owner before the verified
 // account returns. In that case there is no draft hold left to recheck.
 // Wait for both original gates and rebuild from a read-only snapshot once.
 let reconnect=false;
 const reconnectHistory=()=>{
  if(!reconnect||disposed||doc.hidden||!dailyView)return;
  const next=scope();
  if(!next||next.privateAllowed!==true||win.lifestreamUserContext?.readScopeState()?.phase!=='ready')return;
  reconnect=false;
  if(!model.readBindingState()&&!readNativeHistoryDraftHold(installedHistoryOwner,anchor))void refresh();
  else resume();
 };
 on('online',()=>{reconnect=true;queueMicrotask(reconnectHistory);});
 for(const name of ['lifestream-user-context','lifestream-audience','lifestream-shell-scope','focus'])
  on(name,()=>{if(reconnect)queueMicrotask(reconnectHistory);});
 on('focus',resume);
 doc.addEventListener?.('visibilitychange',resume);listeners.push(()=>doc.removeEventListener?.('visibilitychange',resume));
 const interval=dailyView&&win.setInterval?.(catchUp,12000);
 if(interval)listeners.push(()=>win.clearInterval?.(interval));
 on('lifestream-effective-subject',()=>{model.invalidate();renameDrafts.clear();get('query').value='';get('new-title').value='New chat';if(scope()?.privateAllowed!==false)void refresh();});
 on('lifestream-conversation-written',event=>run(async()=>{
  if(scope()?.privateAllowed===false&&model.readInputBinding()){model.withholdDisplay();return;}
  // Replace completed replies at the bottom. Keep older pages in place
  // when reading back or while a failed reply still has local status.
  const completed=dailyView&&['text','voice'].includes(event.detail?.modality);
  await model.refresh(/*BEGIN_NATIVE_LONG_CHAT1*/completed?{followingReply:()=>followLatest}:{preserveTimeline:true}/*END_NATIVE_LONG_CHAT1*/);
 })(event));on('pagehide',()=>model.invalidate());
 let requestedConversation=null;try{const candidate=new URL(win.location?.href??globalThis.location.href).searchParams.get('conversation');if(uuid(candidate))requestedConversation=candidate;}catch{}
 // Auth can finish before the selected Assistant and private endpoint are
 // bound. Consume a saved URL once, under that initial authenticated account.
 const initialSession=win.lifestreamAuth?.session;
 let opening=false;
 const openSaved=()=>{
  if(!requestedConversation||disposed||opening||!model.savedNavigationReady())return;
  if(initialSession&&win.lifestreamAuth?.session?.sessionId!==initialSession.sessionId){requestedConversation=null;return;}
  const binding=model.readBindingState(),owner=scope();
  if(!binding||!owner||owner.privateAllowed===false)return;
  opening=true;
  queueMicrotask(()=>{
   opening=false;
   if(!requestedConversation||disposed||!model.savedNavigationReady()||
      binding.generation!==model.readBindingState()?.generation||JSON.stringify(owner)!==JSON.stringify(scope()))return;
   const target=requestedConversation;requestedConversation=null;
   if(model.readSelection()?.conversationId!==target)void run(()=>model.select(target))();
  });
 };
 if(requestedConversation)listeners.push(model.subscribe(openSaved));
 void Promise.resolve(win.lifestreamAuth?.ready).then(async()=>{await refresh();if(requestedConversation)openSaved();});
 installedHistoryOwner={...model,dispose(){disposed=true;watchDelivery();readAloud?.dispose();unregisterDraft?.();editing=null;removeLocalTurnDisplay?.();removeLocalTurnDisplay=null;/*BEGIN_NATIVE_LONG_CHAT1*/removeTimelineScroll?.();/*END_NATIVE_LONG_CHAT1*/unsubscribe();for(const remove of listeners)remove();model.dispose();}};
 nativeHistoryInputReaders.set(installedHistoryOwner,{anchor,method:model.readInputBinding,watch:listener=>disposed?()=>{}:model.subscribeBinding(listener),read:()=>disposed||!anchor.isConnected||anchor.ownerDocument!==doc?null:model.readInputBinding(),methods:Object.fromEntries(['readInputBinding','readBindingState','readDraft','snapshot','protectTemporaryContext'].map(name=>[name,model[name]])),held:()=>disposed||!anchor.isConnected||anchor.ownerDocument!==doc?null:nativeHistoryDraftHolds.get(model)?.()??null});if(dailyView)removeLocalTurnDisplay=watchNativeDailyLocalTurnDisplay(conversationRoom,installedHistoryOwner,anchor,()=>{if(!disposed)render(model.snapshot());});return installedHistoryOwner;
}
