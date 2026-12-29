import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {processor} from './visual-local-playback.mjs';

// Feed the actual worklet implementation controlled render blocks. The second
// node follows the browser's frame stamp. The first input is the sample stream
// independently observed at the sink. No sound hardware or user data is used.
function run(stamps,{offset,missing,corrupt,referenceError,lead=0,idle=[]}={}) {
  const events=[],processors=new Map();
  const env={
    currentFrame:0,AudioWorkletProcessor:class {
      constructor(){this.port={postMessage:event=>events.push(event)};}
    },
    registerProcessor:(name,ctor)=>processors.set(name,ctor),
  };
  vm.runInNewContext(processor,env);
  const measure=new (processors.get('measure-pcm'))();
  const reference=new (processors.get('reference-pcm'))();
  const pcm=Float32Array.from({length:128*8-15},(_,i)=>(512+i)/32768);
  const start=128*3;
  for(const stamp of idle) {
    env.currentFrame=start+stamp*128;
    measure.process([[],[new Float32Array(128)]],[[new Float32Array(128)]]);
  }
  measure.port.onmessage({data:{op:'arm',start,id:'synthetic',pcm:pcm.slice()}});
  reference.port.onmessage({data:{start,pcm:pcm.slice()}});
  stamps.forEach((stamp,tick)=>{
    const n=tick-lead;
    env.currentFrame=start+stamp*128;
    const control=new Float32Array(128),samples=new Float32Array(128);
    reference.process([],[[control]]);
    if(n===referenceError)control[20]=0;
    const from=128*(offset?.[n]??n);
    if(n>=0)samples.set(pcm.subarray(from,from+128));
    if(n===corrupt)samples[31]+=1/32768;
    measure.process([n===missing?[]:[samples],[control]],[[new Float32Array(128)]]);
  });
  assert.equal(events.length,2);
  assert.equal(events[0].kind,'onset');
  return events[1];
}
const ordinary=[0,1,2,3,4,5,6,7],repeat=[0,1,2,2,4,5,6,7];
test('a repeated frame timestamp may recover only with the complete ordered PCM16 sequence',()=>{
  const clean=run(ordinary);
  assert.equal(clean.observed,1009);
  assert.equal(clean.mismatch,0);
  assert.equal(clean.clockGaps,0);
  assert.equal(clean.clockInvalid,false);
  const recovered=run(repeat);
  assert.equal(recovered.observed,clean.observed);
  assert.equal(recovered.mismatch,0);
  assert.equal(recovered.referenceMismatch,0);
  assert.equal(recovered.repeatedClockBlocks,1);
  assert.equal(recovered.timestampSampleDifferences,128);
  assert.equal(recovered.clockGaps,2);
  assert.equal(recovered.clockInvalid,false);
  assert.equal(recovered.clockCorrections[0].cursor-recovered.clockCorrections[0].stamp,128);
});
test('one changed sample, missing input, omitted or repeated PCM and a bad reference remain visible',()=>{
  for(const stamps of [ordinary,repeat]){
    assert.equal(run(stamps,{corrupt:3}).mismatch,1);
    assert.equal(run(stamps,{missing:3}).clockInvalid,true);
    assert.equal(run(stamps,{referenceError:3}).referenceMismatch,1);
    assert.equal(run(stamps,{offset:{3:2}}).mismatch,128);
    assert.equal(run(stamps,{offset:{3:4}}).mismatch,128);
  }
});
test('a clock cannot skip forward, stall or finish with an unresolved repeat',()=>{
  for(const stamps of [[0,1,2,4,4,5,6,7],[0,1,1,1,4,5,6,7],[0,1,2,3,4,5,6,6]]){
    const result=run(stamps);
    assert.equal(result.clockInvalid,true);
  }
});

test('pre-roll establishes the cursor before the first audible block and detects early or missing PCM',()=>{
  const stamps=[-3,-2,-1,-1,1,2,3,4,5,6,7];
  const recovered=run(stamps,{lead:3});
  assert.equal(recovered.observed,1009);
  assert.equal(recovered.clockGaps,2);
  assert.equal(recovered.referenceMismatch,0);
  assert.equal(recovered.clockInvalid,false);
  assert.equal(recovered.mismatch,0);
  const missing=run(stamps,{lead:3,missing:0});
  assert.equal(missing.clockInvalid,true);
  const early=run(stamps,{lead:3,corrupt:-1});
  assert.ok(early.clockInvalid||early.mismatch>0);
});

test('the first armed callback can repeat only the immediately preceding silent stamp',()=>{
  const stamps=[-3,-1,0,1,2,3,4,5,6,7];
  const setup={lead:2,idle:[-5,-4,-3]};
  const recovered=run(stamps,setup);
  assert.equal(recovered.leadSamples,256);
  assert.equal(recovered.observed,1009);
  assert.equal(recovered.repeatedClockBlocks,1);
  assert.equal(recovered.clockGaps,2);
  assert.equal(recovered.clockInvalid,false);
  assert.equal(recovered.referenceMismatch,0);
  assert.equal(recovered.mismatch,0);
  assert.equal(run(stamps,{...setup,corrupt:0}).mismatch,1);
  assert.equal(run(stamps,{...setup,corrupt:-2}).clockInvalid,true);
  assert.equal(run(stamps,{...setup,missing:0}).clockInvalid,true);
});

test('the silent startup interval cannot shift or conceal a single registered sample',()=>{
  // Two observed clock stalls at the message boundary, then five full
  // silent quanta before the scheduled first PCM sample.
  const stamps=[-8,-5,-4,-3,-2,-1,0,1,2,3,4,5,6,7];
  const setup={lead:6,idle:[-9,-8,-8]};
  const ok=run(stamps,setup);
  assert.equal(ok.clockInvalid,false);
  assert.equal(ok.referenceMismatch,0);
  assert.equal(ok.mismatch,0);
  assert.equal(ok.observed,1009);
  assert.equal(ok.settlingDiscontinuities.length,2);
  assert.equal(ok.leadSamples,512);
  for(const variant of [{corrupt:-6},{corrupt:-5},{corrupt:0},{offset:{0:1}},{missing:0}]){
    const bad=run(stamps,{...setup,...variant});
    assert.ok(bad.clockInvalid||bad.mismatch>0);
  }
});

test('a silent clock repeat may finish with three complete quanta remaining',()=>{
  const result=run([-6,-5,-5,-3,-2,-1,0,1,2,3,4,5,6,7],{lead:6});
  assert.equal(result.leadSamples,384);
  assert.equal(result.observed,1009);
  assert.equal(result.clockInvalid,false);
  assert.equal(result.settlingDiscontinuities.length,2);
  assert.equal(result.referenceMismatch,0);
  assert.equal(result.mismatch,0);
});
