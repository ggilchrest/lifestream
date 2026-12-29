import test from 'node:test';
import assert from 'node:assert/strict';
import {ConversationOutput as Daily} from '../owners/conversation-output.js';
import {ConversationOutput as Control} from '../../control-web/conversation-output.js';
import {BehaviorController} from '../../../packages/runtime/src/embodiment/controller.ts';
import {SegmentTiming} from '../../../packages/runtime/src/voice/segment-timing.ts';

function fixture(t,Output){
 const original=globalThis.WebSocket;globalThis.WebSocket={OPEN:1};
 const output=new Output({onStopped(){},onState(){},onComplete(){}});
 t.after(()=>{try{output.stop();}finally{globalThis.WebSocket=original;}});
 const scheduled=[],sent=[];
 output.socket={readyState:1,send:raw=>sent.push(JSON.parse(raw))};
 const audio=output.audio={state:'running',currentTime:1,destination:{},
  createBuffer(_channels,n,rate){const samples=new Float32Array(n);return {duration:n/rate,getChannelData:()=>samples};},
  createBufferSource(){return {connect(){},disconnect(){},addEventListener(name,fn){if(name==='ended')this.end=fn;},
   start(at){scheduled.push({at,ended:this.end});},stop(){}};}
 };
 const identity={interactionTraceId:'turn',endpointId:'original',outputOwner:'slot',voiceRevision:7};
 const adapter={id:'synchronous-test',revision:1,cueSet:'fixture-1',mappingRevision:'one',
  configurationRef:'local',sampleRates:[48000],calibrationMs:0,toleranceMs:2,health:()=> 'ready',
  observe:input=>({...input,measuredSample:input.sampleOffset,
   cues:[{cue:'vowel',startSample:input.sampleOffset,endSample:input.sampleOffset+4800}]})};
 const clock=new SegmentTiming(identity,adapter);
 output.beginReply('turn');
 const feed=(segmentId,sequence=0,edit={})=>{
  const frameId=segmentId+'-'+sequence,sampleOffset=sequence*4800;
  const timing={...clock.frame({segmentId,frameId,sampleRateHz:48000,sampleOffset,sampleCount:4800}),...edit};
  output.receive({type:'audio',interactionTraceId:'turn',chunk:{segmentId,timing,
   frame:{frameId,sampleOffset,sampleCount:4800,sequence,format:{sampleRateHz:48000,encoding:'pcm_s16le',channels:1},
    dataBase64:Buffer.alloc(9600,8).toString('base64')}}});
 };
 const view=(at,endpointId='original')=>{
  audio.currentTime=at;
  return BehaviorController.playback(output.playbackSample(),{endpointId});
 };
 return {audio,output,scheduled,feed,view,sent};
}

for(const [name,Output] of [['Daily',Daily],['Control',Control]]){
 test(name+' keeps scheduled frames on their segment clock through buffering, a silent gap and cancellation',t=>{
  const {audio,output,scheduled,feed,view}=fixture(t,Output);
  feed('one');feed('one',1);feed('two');
  const start=scheduled[0].at;
  const first=view(start+.01);
  assert.equal(first.segmentId,'one');assert.equal(first.playing,true);assert.equal(first.viseme,'vowel');
  assert.equal(first.cueStartSample,0);assert.equal(first.sampleRateHz,48000);
  assert.ok(Math.abs(first.sampleOffset-480)<=1);
  assert.equal(view(start+.01).sampleOffset,first.sampleOffset);
  assert.equal(view(start+.011,'other').playing,false,'handoff withdraws the old playback sample');
  const second=view(scheduled[1].at+.03);
  assert.equal(second.cueStartSample,4800);
  assert.equal(second.playbackEpoch,first.playbackEpoch);
  const next=view(scheduled[2].at+.01);
  assert.equal(next.segmentId,'two');assert.ok(Math.abs(next.sampleOffset-480)<=1);
  assert.equal(view(scheduled[2].at+.24).playing,false);
  audio.currentTime+=.21;feed('two',1);
  const rebound=view(scheduled[3].at+.01);
  assert.ok(rebound.playbackEpoch>next.playbackEpoch);
  assert.ok(Math.abs(rebound.sampleOffset-5280)<=1);
  output.stop('Mute');
  assert.equal(view(scheduled[3].at+.02).playing,false);
  for(const {ended} of scheduled)ended();
  assert.equal(output.playbackSample().playing,false);
 });
 test(name+' keeps audio but refuses a late timed cue, unknown mapping and changed profile',t=>{
  const {scheduled,feed,view}=fixture(t,Output);
  feed('one');feed('one',1,{frameId:'foreign'});feed('one',2,{voiceRevision:8});
  feed('one',3,{mappingRevision:'old'});feed('one',4,{cues:[{cue:'wrong',startSample:-1,endSample:2}]});
  assert.equal(view(scheduled[0].at+.03).viseme,'vowel');
  for(const {at} of scheduled.slice(1)){
   const sample=view(at+.03);assert.equal(sample.playing,true);assert.ok(sample.amplitude>0);
   assert.ok(!sample.viseme);assert.equal(sample.timingMode,'amplitude');
  }
 });
}
test('Daily preserves metadata when a later segment is received before buffered frames are scheduled',t=>{
 const {output,scheduled,feed,view}=fixture(t,Daily);
 for(let i=0;i<38;i++)feed('first',i);
 feed('second');
 const queued=output.turn.pendingAudio.length;assert.ok(queued>1);
 const count=scheduled.length;
 view(scheduled[count-1].at+.01);
 scheduled[0].ended();
 assert.equal(output.turn.pendingAudio.length,0);
 assert.equal(view(scheduled[count].at+.03).segmentId,'first');
 assert.equal(view(scheduled.at(-1).at+.03).segmentId,'second');
});
