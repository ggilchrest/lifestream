import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {validateDeliveryRecord} from '../src/conversation-delivery.ts';
import {unifiedDesktopContractPin} from '../src/unified-desktop-contracts.ts';
import {admitUnifiedDesktopProducer} from '../../../apps/daily-web/owners/unified-desktop-contracts.js';

const pin=unifiedDesktopContractPin('conversation-delivery');
const base={schemaVersion:'1.0.0',conversationId:randomUUID(),contextGeneration:2,eventSequence:3};
const requestId=randomUUID();
const none={...base,requestId,turnId:null,state:null,modality:null,disposition:'unknown',effect:'none',
  revision:0,updatedAt:null,audioDelivery:'unobserved',retryAllowed:false};

test('delivery is versioned independently, closed and unambiguous about absence',()=>{
  assert.ok(admitUnifiedDesktopProducer('conversation-delivery',pin));
  assert.equal(admitUnifiedDesktopProducer('conversation-history',pin),false);
  const lookup={schemaVersion:'1.0.0',operation:'lookupSubmission',operationId:randomUUID(),payload:{conversationId:base.conversationId,requestId}};
  assert.equal(validateDeliveryRecord('DeliveryRequest',lookup,pin).valid,true);
  for(const pageSize of [1,50,100,101]){
    const request={...lookup,operation:'timelineSnapshot',payload:{conversationId:base.conversationId,direction:'older',pageSize}};
    assert.equal(validateDeliveryRecord('DeliveryRequest',request,pin).valid,pageSize<=100);
  }
  for(const invalid of [{...lookup,actorId:requestId},{...lookup,payload:{...lookup.payload,userId:requestId}},
    {...lookup,operation:'getOperation'},{...lookup,schemaVersion:'2.0.0'}])
    assert.equal(validateDeliveryRecord('DeliveryRequest',invalid,pin).valid,false);
  assert.equal(validateDeliveryRecord('Submission',none,pin).valid,true);
  for(const extra of [{retryAllowed:true},{state:'failed'},{disposition:'settled'},{effect:'committed'},{revision:1},{text:'leak'}])
    assert.equal(validateDeliveryRecord('Submission',{...none,...extra},pin).valid,false);
  assert.equal(validateDeliveryRecord('Submission',none,{...pin,digest:'0'.repeat(64)}).valid,false);
});
test('change pages require one sequential scope and the actual latest cursor',()=>{
  const event={...base,type:'conversationChanged',entry:null,occurredAt:new Date().toISOString(),eventId:randomUUID()};
  const page={...base,events:[event],next:3,hasMore:false};
  assert.equal(validateDeliveryRecord('HistoryChangesPage',page,pin).valid,true);
  for(const extra of [{events:[event,event]},{next:2},{hasMore:true},{events:[{...event,contextGeneration:4}]},
    {conversationId:randomUUID()},{events:[{...event,type:'redacted'}]}])
    assert.equal(validateDeliveryRecord('HistoryChangesPage',{...page,...extra},pin).valid,false);
});
