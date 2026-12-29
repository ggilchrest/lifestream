import test from 'node:test';
import assert from 'node:assert/strict';
import {loadFrozenMedia} from './visual-media-freeze.mjs';
import {exerciseScene,scenarios} from './qualify-visual-local.mjs';
import {localVision,startUtterance} from './visual-local-audio.mjs';
import {lines} from './visual-speech-samples.mjs';

test('a normal spoken request still completes with no visual provider or observation',async()=>{
 const vision=localVision({enabled:false});
 const audio=await startUtterance(vision,{text:lines.prompt});
 try{
  const observed=await audio.commit();
  assert.equal(observed.spoken,lines.answer);
  assert.equal(observed.final.finalized.visualIncluded,false);
  assert.equal(observed.played,undefined);
  assert.equal(observed.settled.outcome,'completed');
 }finally{audio.close();vision.close();}
});
test('frozen software controls traverse the actual speech request and redacted replay',{skip:!process.env.VISION_DATA},async t=>{
 const media=await loadFrozenMedia(process.env.VISION_DATA,process.env.VISION_REGISTRATION_SHA256);
 for(const scenario of scenarios)await t.test(scenario,async()=>{
  const result=await exerciseScene({media,scenario,realtime:false});
  assert.equal(result.status,'pass',result.error);
  assert.equal(result.replay.metadataEqual,true);
  assert.ok(!JSON.stringify(result.input).includes(lines.input));
  assert.ok(result.evidence.every(item=>item.outcome==='completed'));
  if(scenario==='ordered'||scenario==='late'){
   const last=result.evidence.at(-1);
   assert.equal(last.spoken,lines.detail);
   assert.equal(last.selectedSource,result.observed.at(-1).id);
   assert.equal(last.preparedDigest,last.actualSectionDigest);
   assert.equal(result.observed.at(-1).frameDigests.length,3);
   assert.ok(!last.transcript.includes('cat'));
  }
 });
});
