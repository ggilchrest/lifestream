import assert from 'node:assert/strict';
import test from 'node:test';
import { SegmentTiming, inspectTiming, type TimingAdapter, type TimingIdentity } from '../src/voice/segment-timing.ts';

const identity={interactionTraceId:'turn',endpointId:'phone',outputOwner:'lease',voiceRevision:7};
const session={id:'synthetic-alignment',revision:3,cueSet:'face.v1',mappingRevision:'mapping-3',configurationRef:'local-test',
  sampleRates:[16000,24000,48000],toleranceMs:5,calibrationMs:2};
function adapter(edit?:(request:TimingIdentity)=>object):TimingAdapter {
 return {...session,health:()=> 'ready',observe(request){
   const start=request.sampleOffset;
   return {...request,measuredSample:start+Math.round(.002*request.sampleRateHz),
    cues:[{cue:'open',startSample:start,endSample:start+request.sampleCount}],...edit?.(request)};
 }};
}
const input={segmentId:'first',frameId:'f1',sampleOffset:0,sampleRateHz:24000,sampleCount:2400};

test('an adapter receives only current segment metadata and reports measured error against declared tolerance',()=>{
 const seen:TimingIdentity[]=[];
 const timing=new SegmentTiming(identity,adapter(r=>{seen.push(r);return {};}));
 for (const rate of session.sampleRates){
   const segmentId='speech-'+rate;
   for(let i=0;i<10;i++){
     const frame={...input,segmentId,sampleOffset:i*rate/10,sampleRateHz:rate,sampleCount:rate/10,frameId:'f'+i};
     const result=timing.frame(frame);
     assert.equal(result.mode,'timed');
     assert.equal(result.offsetMs,0);assert.equal(result.driftMs,0);
     assert.equal(result.voiceRevision,7);assert.equal(result.outputOwner,'lease');
     assert.deepEqual(result.cues,[{cue:'open',startSample:frame.sampleOffset,endSample:frame.sampleOffset+frame.sampleCount}]);
   }
 }
 assert.equal(seen.length,30);assert.ok(seen.every(r=>!('text' in r)&&!('dataBase64' in r)));
 timing.retire();assert.throws(()=>timing.frame(input),/retired/);assert.equal(seen.length,30);
});

test('wrong owner, segment, revision, sample range, and time origin cannot supply mouth poses',()=>{
 for(const change of [
  {endpointId:'other'},{outputOwner:'previous'},{interactionTraceId:'old'},{voiceRevision:8},
  {frameId:'late'},{segmentId:'retired'},{sampleRateHz:16000},{sampleOffset:5},{sampleCount:1200},
  {mappingRevision:'foreign'},{cueSet:'wrong'},{timeOrigin:'wall'},{measuredSample:5000},
  {cues:[{cue:'open',startSample:50,endSample:40}]},
  {cues:[{cue:'open',startSample:0,endSample:2400},{cue:'close',startSample:1,endSample:6}]},
  {cues:new Array(65).fill({cue:'x',startSample:0,endSample:1})}]){
  const result=new SegmentTiming(identity,adapter(()=>change)).frame(input);
  assert.equal(result.mode,'amplitude');assert.deepEqual(result.cues,[]);assert.ok(result.reason);
 }
});

test('projection restarts at the new segment and rejects an earlier segment, unannounced rewinds and a changed sample rate',()=>{
 const clock=new SegmentTiming(identity,adapter());
 clock.frame(input);
 assert.throws(()=>clock.frame({...input,sampleOffset:2400,sampleRateHz:48000}),/clock/);
 assert.throws(()=>clock.frame(input),/clock/);
 assert.equal(clock.frame({...input,segmentId:'second'}).mode,'timed');
 assert.throws(()=>clock.frame(input),/retired/);
});

test('the provider cannot qualify amplitude as alignment or continue drift after its tolerance is exceeded',()=>{
 const source=adapter(q=>({measuredSample:q.sampleOffset+(q.sampleOffset===0?144:-48)}));
 const clock=new SegmentTiming(identity,source);
 assert.equal(clock.frame(input).offsetMs,4);
 const degraded=clock.frame({...input,sampleOffset:2400,frameId:'f2'});
 assert.equal(degraded.reason,'clockDrift');assert.equal(degraded.driftMs,-8);
 assert.equal(clock.frame({...input,sampleOffset:4800,frameId:'f3'}).mode,'amplitude');
 assert.equal(inspectTiming(undefined,48000).timedSpeech,false);
 assert.equal(new SegmentTiming(identity).frame(input).mode,'amplitude');
 for(const invalid of [
  {...source,toleranceMs:null},{...source,health:()=> 'unavailable' as const},
  {...source,sampleRates:[16000]},{...source,observe(){throw Error('private failure');}}]){
   const value=new SegmentTiming(identity,invalid).frame(input);
   assert.equal(value.mode,'amplitude');assert.doesNotMatch(JSON.stringify(value),/private failure/);
 }
});
