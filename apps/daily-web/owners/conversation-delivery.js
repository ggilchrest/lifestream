import {admitUnifiedDesktopProducer,unifiedDesktopConsumerPins} from './unified-desktop-contracts.js';

export const deliveryPin=unifiedDesktopConsumerPins['conversation-delivery'];
const uuid=x=>typeof x==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(x);
const integer=x=>Number.isSafeInteger(x)&&x>=0;
const exact=(value,keys)=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&
  Object.keys(value).sort().join()===keys.split(' ').sort().join();
const invalid=()=>Object.assign(Error('Message status could not be confirmed. Check again.'),{invalidDelivery:true});
const position='schemaVersion conversationId contextGeneration eventSequence';
const states=['submitted','accepted','generating','interrupted','failed','completed'];
const terminal=s=>['interrupted','failed','completed'].includes(s);

function validSubmission(s,owner,id){
 if(!exact(s,position+' requestId turnId revision modality state disposition retryAllowed effect audioDelivery updatedAt')||
   s.schemaVersion!=='1.0.0'||s.conversationId!==owner.conversationId||s.contextGeneration!==owner.contextGeneration||
   !integer(s.eventSequence)||!uuid(s.requestId)||s.requestId!==id||!integer(s.revision)||typeof s.retryAllowed!=='boolean'||
   !['unknown','pending','notAdmitted','settled'].includes(s.disposition)||!['none','pending','unknown','committed'].includes(s.effect)||
   !['unobserved','started','interrupted','completed'].includes(s.audioDelivery))return false;
 if(s.turnId===null)return s.state===null&&s.revision===0&&s.modality===null&&s.disposition==='unknown'&&
   s.effect==='none'&&s.audioDelivery==='unobserved'&&!s.retryAllowed&&s.updatedAt===null;
 if(!uuid(s.turnId)||s.revision===0||!Number.isFinite(Date.parse(s.updatedAt))||!states.includes(s.state)||
   !['text','voice'].includes(s.modality)||s.modality==='text'&&s.audioDelivery!=='unobserved')return false;
 if(s.disposition==='notAdmitted')return s.state==='failed'&&s.effect==='none'&&s.audioDelivery==='unobserved';
 if(s.retryAllowed)return false;
 if(s.disposition==='pending')return !terminal(s.state)&&s.effect!=='unknown';
 return s.disposition==='unknown'||terminal(s.state)&&['none','committed'].includes(s.effect);
}
export function readDeliveryResult(envelope,owner,operation,payload) {
 const page=envelope?.result;
 if(!admitUnifiedDesktopProducer('conversation-delivery',envelope?.producerPin)||!exact(envelope,'producerPin result')||
   !page||page.schemaVersion!=='1.0.0'||page.conversationId!==owner.conversationId||
   page.contextGeneration!==owner.contextGeneration||!integer(page.eventSequence))throw invalid();
 if(operation==='lookupSubmission'){
   if(!validSubmission(page,owner,payload.requestId))throw invalid();
 }else if(operation==='unsettledSubmissions'){
   if(!exact(page,position+' items next')||!Array.isArray(page.items)||page.items.length>50||
      page.next!==null&&(!integer(page.next)||page.next<=(payload.after??0))||
      new Set(page.items.map(x=>x?.requestId)).size!==page.items.length||
      page.items.some(x=>!validSubmission(x,owner,x?.requestId)||x.turnId===null||
        x.disposition==='settled'||x.eventSequence!==page.eventSequence))throw invalid();
 }else if(operation==='historyChanges'){
   if(!exact(page,position+' events next hasMore')||!Array.isArray(page.events)||
      page.events.length>Math.min(payload.pageSize??50,100)||page.next!==payload.after+page.events.length||
      page.next>page.eventSequence||page.hasMore!==(page.next<page.eventSequence)||page.hasMore&&!page.events.length||
      new Set(page.events.map(x=>x?.eventId)).size!==page.events.length)throw invalid();
   for(const [i,event] of page.events.entries()){
     if(!exact(event,position+' eventId type entry occurredAt')||!uuid(event.eventId)||event.schemaVersion!=='1.0.0'||
       event.conversationId!==page.conversationId||event.contextGeneration!==page.contextGeneration||
       event.eventSequence!==payload.after+i+1||!Number.isFinite(Date.parse(event.occurredAt))||
       !['conversationChanged','entryReplaced','redacted'].includes(event.type))throw invalid();
     if(event.type==='conversationChanged'){if(event.entry!==null)throw invalid();continue;}
     const row=event.entry;
     if(!row||row.schemaVersion!=='1.0.0'||!uuid(row.turnId)||!uuid(row.entryId)||!uuid(row.actorId)||
        row.effectiveUserId!==owner.effectiveUserId||row.conversationId!==page.conversationId||
        !integer(row.order)||row.order<1||!integer(row.revision)||row.revision<1||!states.includes(row.state)||
        !['human','assistant','system'].includes(row.speaker)||!['text','voice'].includes(row.modality)||
        !Number.isFinite(Date.parse(row.createdAt))||!Number.isFinite(Date.parse(row.updatedAt))||
        !['retained','redacted','unavailable'].includes(row.content?.state)||
        (row.content.state==='retained'?(event.type==='redacted'||typeof row.content.text!=='string'||row.content.text.length>32768):row.content.text!==undefined))throw invalid();
   }
 }else throw invalid();
 return page;
}

// Keep the original payload only while this authorized document is live.
// The per-tab recovery marker contains an opaque request ID only. A lost
// response can be checked after reload without persisting or reposting text.
export function createSubmissionRecovery({read,send,show,settled,storage}) {
 let active=null,epoch=0;
 const namespace=scope=>'lifestream.pending-turn.v1/'+JSON.stringify([scope.principalId,scope.effectiveUserId,
   scope.contextGeneration,scope.sessionId,scope.assistantId,scope.conversationId]);
 const key=()=>{const s=read();return s&&uuid(s.conversationId)?namespace(s):null;};
 const current=record=>active===record&&record?.key===key();
 const publish=record=>{if(!current(record))return;
   const status=record.status;
   show({checking:record.checking,status,retry:!!record.payload&&status?.retryAllowed===true&&
     status.disposition==='notAdmitted'&&!record.checking});
 };
 const forget=record=>{try{if(storage()?.getItem(record.key)===record.id)storage().removeItem(record.key);}catch{/* storage unavailable */}};
 const clear=()=>{++epoch;active=null;show(null);};
 const resolve=(record,result)=>{
   if(!current(record)||result.requestId!==record.id||result.revision<(record.status?.revision??0))return false;
   record.status=result;
   if(result.disposition==='settled'){
     forget(record);clear();settled(result);return true;
   }
   if(result.disposition==='notAdmitted'&&!record.payload){forget(record);clear();settled(result);return true;}
   return false;
 };
 const check=async()=>{
   const record=active;
   if(!record||!current(record)||record.checking||record.posting)return;
   record.checking=true;publish(record);
   try{const result=await send('lookupSubmission',{requestId:record.id});
     resolve(record,result);
   }catch{if(current(record))record.status=null;}
   finally{record.checking=false;publish(record);}
 };
 const restore=async()=>{
   const expected=key(),seq=++epoch;
   if(!expected||active?.key===expected)return;
   active=null;show(null);
   let id;
   try{id=storage()?.getItem(expected);}catch{/* A server reservation can still be found. */}
   let status=null;
   if(!uuid(id)){
     try{
       let after=0;
       for(let n=0;n<20;n++){
         const page=await send('unsettledSubmissions',{after});
         if(seq!==epoch||expected!==key()||active)return;
         status=page.items.find(item=>item.disposition!=='notAdmitted');
         if(status||page.next===null)break;
         after=page.next;
       }
       if(!status)return;
       id=status.requestId;
     }catch{return;}
   }
   if(seq!==epoch||expected!==key()||active)return;
   active={id,key:expected,status,checking:false,posting:false};
   if(status)publish(active);else await check();
 };
 return {clear,check,restore,
   waiting(){return !!active&&current(active)&&!active.posting;},
   retry(){
     if(!active||!current(active)||active.checking||active.posting||!active.payload||
       active.status?.disposition!=='notAdmitted'||!active.status.retryAllowed)return null;
     return {...active.payload,retryRevision:active.status.revision};
   },
   begin(payload){
     const expected=key();
     if(!expected||!uuid(payload.requestId)||active&&current(active)&&
       (active.id!==payload.requestId||!payload.retryRevision||active.status?.revision!==payload.retryRevision||
        active.status?.retryAllowed!==true||active.posting||active.checking))throw invalid();
     ++epoch;
     const record=active={key:expected,id:payload.requestId,payload:{...payload},posting:true,checking:false,status:null};
     try{storage()?.setItem(expected,record.id);}catch{/* No weaker storage fallback. */}
     show(null);
     return {
       complete(){if(active!==record)return;forget(record);clear();},
       uncertain(){if(active!==record)return;record.posting=false;publish(record);void check();},
       duplicate(envelope){
         if(!current(record))return;
         const result=readDeliveryResult(envelope,read(),'lookupSubmission',{requestId:record.id});
         record.posting=false;if(!resolve(record,result))publish(record);
       }
     };
   }};
}

// Provisional text has a bounded, replace-only lifetime. A late revision
// cannot change an already committed user turn or create a second one.
export function transcriptRevision(prior,message) {
 const revision=message.transcriptRevision??1;
 if(!uuid(message.interactionTraceId)||!['provisional','committed'].includes(message.state)||
    !integer(revision)||revision<1||typeof message.text!=='string'||message.text.length>16000||
    prior&&(prior.committed||revision<=prior.revision))return null;
 return {revision,committed:message.state==='committed'};
}
