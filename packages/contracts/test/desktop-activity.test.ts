import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID as id} from 'node:crypto';
import {activityRecord,activityPin,type ActivityRequest,type Observation} from '../src/desktop-activity.ts';

test('hosted action acceptance binds revision, action, tab and origin without accepting extra powers',()=>{
 const step:ActivityRequest={schemaVersion:'1.0.0',operationId:id(),clientInstanceId:id(),sessionId:id(),
   expectedSessionEpoch:2,expectedOwnershipRevision:1,operation:'step',
   payload:{taskId:id(),expectedRevision:1,action:{operation:'fill',targetId:id(),text:'Synthetic text'}}};
 assert.ok(activityRecord('ActivityRequest',step));
 for(const patch of [{payload:{...step.payload,authority:true}},{expectedSessionEpoch:-1},{actorId:id()},
  {payload:{...step.payload,action:{operation:'launch',application:'shell'}}}]){
   assert.ok(!activityRecord('ActivityRequest',{...step,...patch}));
 }
 assert.ok(!activityRecord('ActivityRequest',step,{...activityPin,digest:'f'.repeat(64)}));
 const tabId=id();
 const observation:Observation={application:'browser',trust:'untrustedPageData',capturedAt:new Date().toISOString(),revision:4,width:1024,
  height:720,notice:null,tabs:[{tabId,selected:true,url:'about:blank'}],
  page:{tabId,viewport:[1024,720],url:'about:blank',title:'Example',text:'Test',scroll:[0,0],targets:[]}};
 assert.ok(activityRecord('Observation',observation));
 for(const patch of [{tabs:[]},{notice:'authenticationNeedsHuman'},{width:0},{rawVideo:true}]){
  assert.ok(!activityRecord('Observation',{...observation,...patch}));
 }
});
