import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createSubmissionRecovery,deliveryPin,readDeliveryResult,transcriptRevision} from '../owners/conversation-delivery.js';

const owner={principalId:randomUUID(),effectiveUserId:randomUUID(),sessionId:randomUUID(),
  assistantId:randomUUID(),conversationId:randomUUID(),contextGeneration:1};
const message={requestId:randomUUID(),userInput:'synthetic private draft',conversationId:owner.conversationId};
const pos={schemaVersion:'1.0.0',conversationId:owner.conversationId,contextGeneration:1,eventSequence:5};
const held={...pos,turnId:randomUUID(),requestId:message.requestId,modality:'text',disposition:'pending',state:'submitted',
  effect:'none',audioDelivery:'unobserved',retryAllowed:false,updatedAt:new Date().toISOString(),revision:1};
const refusal={...held,disposition:'notAdmitted',state:'failed',retryAllowed:true,revision:2};
const envelope=result=>({producerPin:deliveryPin,result});
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('a submitted message checks its own outcome, keeps only a reference and requires a proved retry',async()=>{
 const store=new Map(),lookups=[],renders=[],completed=[];let status=held;
 const recovery=createSubmissionRecovery({read:()=>owner,storage:()=>({setItem:(k,v)=>store.set(k,v),getItem:k=>store.get(k),removeItem:k=>store.delete(k)}),
   send:async(op,args)=>{lookups.push([op,args]);return status;},show:v=>renders.push(v),settled:value=>completed.push(value)});
 const writer=recovery.begin(message);
 assert.deepEqual([...store.values()],[message.requestId]);
 writer.uncertain();await tick();
 assert.ok(recovery.waiting());assert.equal(recovery.retry(),null);
 assert.throws(()=>recovery.begin(message));
 assert.deepEqual(lookups,[['lookupSubmission',{requestId:message.requestId}]]);
 status=refusal;await recovery.check();assert.ok(renders.at(-1).retry);
 const retry=recovery.retry();assert.deepEqual(retry,{...message,retryRevision:2});
 const second=recovery.begin(retry);
 assert.throws(()=>recovery.begin(retry));assert.equal(recovery.retry(),null);
 second.duplicate(envelope({...held,state:'completed',disposition:'settled',revision:4}));
 assert.equal(completed.length,1);assert.equal(store.size,0);
 assert.equal(recovery.waiting(),false);
});
test('lost storage, changed identity and late delivery cannot activate or carry an old message',async()=>{
 const gate=Promise.withResolvers(),views=[];
 let scope=owner;
 const recovery=createSubmissionRecovery({read:()=>scope,send:()=>gate.promise,
   storage:()=>{throw Error('Quota');},show:v=>views.push(v),settled:()=>assert.fail('late result escaped')});
 recovery.begin(message).uncertain();
 scope={...owner,effectiveUserId:randomUUID(),contextGeneration:2};
 recovery.clear();gate.resolve(refusal);await tick();
 assert.equal(recovery.retry(),null);assert.equal(recovery.waiting(),false);assert.equal(views.at(-1),null);
});
test('the browser rejects invented delivery proof, changed identities, and cross-scope event positions',()=>{
 const check=result=>readDeliveryResult(envelope(result),owner,'lookupSubmission',message);
 assert.deepEqual(check(held),held);assert.deepEqual(check(refusal),refusal);
 for(const extra of [{turnId:null},{requestId:randomUUID()},{contextGeneration:0},{retryAllowed:true},{audioDelivery:'completed'},
    {state:'completed'},{revision:0},{token:'unexpected'},{conversationId:randomUUID()}])
   assert.throws(()=>check({...held,...extra}));
 const event={...pos,type:'conversationChanged',entry:null,occurredAt:new Date().toISOString(),eventId:randomUUID()};
 const receive=data=>readDeliveryResult(envelope({...pos,events:[event],next:5,hasMore:false,...data}),owner,'historyChanges',{after:4});
 assert.equal(receive({}).events.length,1);
 for(const change of [{hasMore:true},{next:3},{events:[{...event,eventSequence:4}]},{events:[{...event,contextGeneration:0}]},
   {events:[{...event,type:'redacted'}]},{events:[event,event]}])assert.throws(()=>receive(change));
});
test('transcript replacements stay provisional until one committed revision wins',()=>{
 const message={interactionTraceId:randomUUID(),state:'provisional',transcriptRevision:1,text:'Hello'};
 const first=transcriptRevision(null,message);
 assert.deepEqual(first,{revision:1,committed:false});
 assert.equal(transcriptRevision(first,message),null);
 const final=transcriptRevision(first,{...message,transcriptRevision:2,text:'Hello there',state:'committed'});
 assert.deepEqual(final,{revision:2,committed:true});
 assert.equal(transcriptRevision(final,{...message,transcriptRevision:3}),null);
 assert.equal(transcriptRevision(null,{...message,text:'x'.repeat(16001)}),null);
});
