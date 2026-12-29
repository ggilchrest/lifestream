import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID as id} from 'node:crypto';
import {availability,measure} from './qualify-desktop-container.mjs';

test('an authorized separate surface cannot inherit another user, display, audio, storage, guard or input route',()=>{
 const source={kind:'browser',surfaceId:id(),sourceBindingId:id()};
 const binding={schemaVersion:'1.0.0',installationId:id(),assistantId:id(),effectiveUserId:id(),endpointRef:id(),
  workspaceId:id(),resourceGroupId:id(),transferPolicy:'disabled',surfaces:[{...source,view:true,audio:false,control:false,assistant:true}]};
 const snapshot={schemaVersion:'1.0.0',resourceGroupId:binding.resourceGroupId,runId:id(),processInstanceId:id(),sessionEpoch:1,
  controlEpoch:0,ownershipRevision:0,lastTransitionId:null,leaseId:null,observedAt:new Date().toISOString(),neutral:true,
  recoveryRequired:false,health:{container:'ready',display:'ready',source:'ready',bridge:'ready',guard:'ready',
    audio:'ready',saveStorage:'ready',stream:'ready',reasonCodes:[]},
  surfaces:[{...source,sourceRevision:1,ready:true,isolated:true,streamReady:true,audioReady:true,adapterReady:true,
    width:1024,height:720,reasonCode:null}]};
 const normal=availability(binding,snapshot)[0];
 assert.deepEqual(normal,{kind:'browser',view:true,control:false,audio:false,automation:true});
 for(const key of ['guard','saveStorage','bridge','display','source','container']){
  const current=availability(binding,{...snapshot,health:{...snapshot.health,[key]:'unavailable'}})[0];
  assert.equal(current.automation,false);
 }
 for(const key of ['surfaceId','sourceBindingId']){
  const wrong=availability(binding,{...snapshot,surfaces:[{...snapshot.surfaces[0],[key]:id()}]})[0];
  assert.equal(wrong.automation,false);assert.equal(wrong.view,false);
 }
 assert.deepEqual(availability(binding,{...snapshot,resourceGroupId:id()}),[]);
 assert.deepEqual(availability(binding,{...snapshot,surfaces:[{...snapshot.surfaces[0],isolated:false}]}),[]);
 const noStream=availability(binding,{...snapshot,surfaces:[{...snapshot.surfaces[0],streamReady:false}]})[0];
 assert.equal(noStream.automation,true);assert.equal(noStream.view,false);
});
test('candidate performance refuses surrogate timing, missing evidence and every exceeded limit',()=>{
 const fixture={clock:'measuredOffset',offsetMs:4,durationMs:600000,hardware:'ubuntu-x86-64',network:'stableLan',
   realAudio:true,realDisplay:true,speechWithinBudget:true,motionFps:25,maxAudioGapMs:250,audioSkewMs:-100,
   inputToDisplayMs:new Array(200).fill(150),frameAgeMs:new Array(200).fill(250)};
 assert.equal(measure(fixture).qualified,true);
 for(const fail of [{inputToDisplayMs:fixture.inputToDisplayMs.slice(1)},{frameAgeMs:new Array(200).fill(251)},
  {clock:'serverEnqueue'},{offsetMs:null},{realDisplay:false},{hardware:'emulated'},{network:'degraded'},
  {realAudio:false},{speechWithinBudget:false},{durationMs:599999},{motionFps:24},{maxAudioGapMs:251},{audioSkewMs:-101}]){
  assert.equal(measure({...fixture,...fail}).qualified,false);
 }
});
