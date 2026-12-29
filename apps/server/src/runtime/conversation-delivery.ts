import {createHash} from 'node:crypto';
import {ConversationDeliveryRepository,ConversationHistoryError,
  type ConversationHistoryScope,type ConversationHistoryRepository,type Database,type Transaction,type DesktopTurn,
  type DeliveryScope,type SubmissionReservation} from '@lifestream/storage-sqlite';
import {validateDeliveryRecord,type DeliveryRecord,type DeliveryRequest} from '@lifestream/contracts/conversation-history';
import {admitUnifiedDesktopConsumer,unifiedDesktopContractPin} from '@lifestream/contracts/unified-desktop-contracts';

const pin=unifiedDesktopContractPin('conversation-delivery');
export const deliveryPin=pin;
type Selection=ReturnType<typeof import('./conversation-access.ts').bindConversationTurn>;
type Reply={status:number;body:Record<string,unknown>};
type Context={
  repository:ConversationHistoryRepository;database:Database;scope:ConversationHistoryScope;
  authorize:(assistantId:string)=>boolean;assertCurrent:()=>void;
};
const failure=(status:number,code:string):Reply=>({status,body:{producerPin:pin,code}});
const response=(kind:DeliveryRecord,result:unknown):Reply=>validateDeliveryRecord(kind,result,pin).valid?
  {status:200,body:{producerPin:pin,result}}:failure(503,'unavailable');
function refused(error:unknown){
  if(!(error instanceof ConversationHistoryError))throw error;
  const code=error.code;
  return failure(code==='forbidden'?403:code==='notFound'?404:code==='unavailable'?503:code==='backpressure'?429:
    ['revisionConflict','idempotencyConflict','restartPage'].includes(code)?409:422,code);
}
function records(access:Context){
  return new ConversationDeliveryRepository(access.database,access.repository);
}
function bind(access:Context,sessionId:string,conversationId:string,assistantId:string,selection:Selection|'read'):DeliveryScope{
  const current=()=>selection==='read'?access.authorize(assistantId):
   selection?.deliveryCurrent(access,sessionId,conversationId,assistantId)===true;
  if(!current())throw new ConversationHistoryError('forbidden','Assistant access lost.');
  return {...access.scope,sessionId,conversationId,assistantId,authorityCurrent:current};
}

/** Called only after the same bounded decoder, CSRF and private-history
 * admission as all other conversation operations. Mutations are never replayed. */
export function deliveryRead(enabled:boolean,access:Context,sessionId:string,body:unknown):Reply|undefined{
  if(!body||typeof body!=='object')return;
  const envelope=body as {producerPin?:{schemaId?:string};request?:{operation?:string}};
  if(envelope.producerPin?.schemaId!==pin.schemaId&&
    !['lookupSubmission','unsettledSubmissions','historyChanges','timelineSnapshot'].includes(String(envelope.request?.operation)))return;
  if(!enabled)return {status:409,body:{code:'delivery_unavailable'}};
  if(!admitUnifiedDesktopConsumer('conversation-delivery',envelope.producerPin).valid)return failure(409,'unsupportedVersion');
  if(Object.keys(body).sort().join()!=='producerPin,request'||!validateDeliveryRecord('DeliveryRequest',envelope.request,pin).valid)
    return failure(422,'invalidRequest');
  const request=envelope.request as DeliveryRequest,id=request.payload.conversationId;
  try{
    const assistantId=access.repository.assistantForConversation(access.scope,id);
    const scope=bind(access,sessionId,id,assistantId,'read'),repo=records(access);
    let result:Reply;
    switch(request.operation){
      case 'lookupSubmission':result=response('Submission',repo.lookup(scope,request.payload.requestId));break;
      case 'unsettledSubmissions':result=response('UnsettledPage',repo.unsettled(scope,request.payload.after));break;
      case 'timelineSnapshot':result=response('TimelineSnapshotPage',access.repository.timelineSnapshot(scope,id,
        request.payload.direction,request.payload.pageSize,request.payload.cursor));break;
      case 'historyChanges':result=response('HistoryChangesPage',repo.changes(scope,request.payload.contextGeneration,
        request.payload.after,request.payload.pageSize));break;
    }
    if(!scope.authorityCurrent())return failure(403,'forbidden');
    return result;
  }catch(error){return refused(error);}
}

export type TurnDelivery={
  turnId:string;admit:()=>void;list:(kind:string)=>((tx:Transaction)=>void)|undefined;
  activity:(operation:string)=>{id:string;commit:()=>void};
  desktopStep:(operation:string)=>DesktopTurn;
  close:(outcome:'uncertain'|'interrupted'|'failed'|'refused')=>void;
  playback:(phase:'interrupted'|'completed')=>void;
};
type Decision={turn:TurnDelivery;reply?:never}|{turn?:never;reply:Reply};

function own(repo:ConversationDeliveryRepository,scope:DeliveryScope,input:SubmissionReservation):Decision {
  const {submission,acquired}=repo.reserve(scope,input);
  if(!acquired)return {reply:response('Submission',submission)};
  const turnId=submission.turnId!,id=input.requestId,retire=repo.stopHandle(scope,id);
  let started=false,closed=false,sequence=0;
  const admit=()=>{if(closed||!scope.authorityCurrent())throw Error('Submission retired');started=true;};
  const childId=(operation:string)=>{
    admit();
    const digest=createHash('sha256').update(JSON.stringify([turnId,sequence++,operation])).digest('hex');
    return [digest.slice(0,8),digest.slice(8,12),'5'+digest.slice(13,16),'8'+digest.slice(17,20),digest.slice(20,32)].join('-');
  };
  return {turn:{
    turnId,admit,
    list:kind=>{
      admit();
      if(['show','left','overview'].includes(kind))return;
      return tx=>{admit();repo.attachList(tx,scope,id);};
    },
    desktopStep:operation=>{
      const operationId=childId(operation);
      return {operationId,turnId,reserveSave:tx=>{
        admit();repo.attachDesktop(tx,scope,id,operationId);
      }};
    },
    activity:operation=>{
      const child=childId(operation);
      repo.beginEffect(scope,id,'activity',child);
      return {id:child,commit:()=>repo.activityReceipt(scope,id,child)};
    },
    close:reason=>{
      if(closed)return;closed=true;
      if(reason==='refused'&&!started){
        try{repo.refuse(scope,id,submission.revision);return;}catch{/* A changed authority cannot encode a retry permission. */}
      }
      // Already settled facts win. Unknown effects and unavailable storage
      // cannot be translated to a denial or permission to submit again.
      try{retire(reason==='refused'?'uncertain':reason);}catch{/* The original reservation remains unresolved. */}
    },
    playback:phase=>{
      try{
        if(phase==='completed')repo.playback(scope,id,'started');
        repo.playback(scope,id,phase);
      }catch{/* Failure to qualify endpoint evidence is never guessed. */}
    }
  }};
}
export function reserveText(enabled:boolean,body:Record<string,unknown>,history:{access:Context;conversationId:string;turn:Selection}|undefined,
  sessionId:string):Decision|undefined{
  const {deliveryPin:offered,retryRevision,requestId,...payload}=body;
  if(offered===undefined&&retryRevision===undefined&&(!enabled||!history||typeof requestId!=='string'||
    !/^[0-9a-f-]{36}$/.test(requestId)||body.inspect||body.fullPromptPreview||body.executionMode&&body.executionMode!=='live'))return;
  if(!enabled)return {reply:{status:409,body:{code:'delivery_unavailable'}}};
  if((offered!==undefined||retryRevision!==undefined)&&!admitUnifiedDesktopConsumer('conversation-delivery',offered).valid)
    return {reply:failure(409,'unsupportedVersion')};
  if(!history||typeof body.assistantId!=='string'||typeof requestId!=='string'||typeof body.userInput!=='string'||
    !body.userInput.trim()||body.inspect||body.fullPromptPreview||body.executionMode&&body.executionMode!=='live'||
    retryRevision!==undefined&&typeof retryRevision!=='number')return {reply:failure(422,'invalidRequest')};
  try{
    const scope=bind(history.access,sessionId,history.conversationId,body.assistantId,history.turn);
    return own(records(history.access),scope,{requestId,modality:'text',payload,...(retryRevision!==undefined?{retryRevision}:{})});
  }catch(error){return {reply:refused(error)};}
}
export function reserveVoice(access:Context,sessionId:string,conversationId:string,assistantId:string,
  traceId:string,endpointId:string,transcript:string,selection:Selection):TurnDelivery{
  const scope=bind(access,sessionId,conversationId,assistantId,selection);
  const decision=own(records(access),scope,{requestId:traceId,modality:'voice',payload:{endpointId,transcript}});
  if(!decision.turn)throw new ConversationHistoryError('idempotencyConflict','This utterance has already been admitted.');
  return decision.turn;
}
