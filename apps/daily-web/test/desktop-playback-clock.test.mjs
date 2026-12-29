import assert from 'node:assert/strict';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
import {playbackProbe,playbackWindows} from './fixtures/desktop-playback-clock.mjs';

test('one synthetic playback level per five milliseconds, with silent output and no raw samples',()=>{
 for(const rate of [44100,48000]){
  let Meter;
  const records=[];
  const scope={sampleRate:rate,currentFrame:0,AudioWorkletProcessor:class {
   port={postMessage:value=>records.push(structuredClone(value))};
  },registerProcessor(name,processor){
   assert.equal(name,'synthetic-level');Meter=processor;
  }};
  runInNewContext(playbackProbe,scope);
  const meter=new Meter();
  const block=new Float32Array(128).fill(0.023456),loud=new Float32Array(128).fill(-0.24321);
  while(scope.currentFrame<rate*.24){
   const input=scope.currentFrame>rate*.16?[]:scope.currentFrame>rate*.08?[block,loud]:[block];
   const output=new Float32Array(128);
   assert.equal(meter.process([input],[[output]]),true);scope.currentFrame+=128;
   assert.ok(output.every(n=>n===0));
  }
  assert.equal(records.length,2);
  assert.equal(records[0].at,0);
  assert.equal(records[1].at,records[0].width*20);
  const samples=records.flatMap(row=>row.peaks);
  assert.equal(samples.length,40);assert.equal(samples[0],235);assert.equal(samples[22],2432);
  assert.equal(samples.at(-1),0);
  assert.deepEqual(Object.keys(records[0]).sort(),['at','cycles','gapFrames','peaks','rate','sequence','width']);
 }
});

test('a delayed observer cannot turn continuous rendered samples into a fake audio gap',()=>{
 const first=100000,blocks=Array.from({length:12},(_,i)=>({
  at:i*4800,width:240,rate:48000,sequence:i,gapFrames:0,cycles:Array(20).fill(3),peaks:Array(20).fill(230),
  // Four batches arrive at once, well after rendering. The rendering
  // clock remains independent of the delivery time of those messages.
  wall:first+(Math.floor(i/4)+1)*400,context:(Math.floor(i/4)+1)*.4
 }));
 const values=playbackWindows(blocks);
 assert.equal(values.length,240);
 assert.ok(values.every(([time,level],i)=>Math.abs(time-(first+i*5))<.001&&level===230));
 const silent=structuredClone(blocks);silent[5].peaks.fill(0);
 assert.equal(playbackWindows(silent).filter(([,p])=>p===0).length,20);
 const paused=structuredClone(blocks);
 for(const entry of paused.slice(8))entry.wall+=700;
 const clock=playbackWindows(paused);
 assert.ok(clock[160][0]-clock[159][0]>700);
 for(const edit of [v=>v[6].at++,v=>v[0].peaks.pop(),v=>v[1].cycles.pop(),v=>v[3].cycles[1]=-1,v=>v[0].sequence++,v=>v[3].gapFrames++,v=>v[8].rate=44100,v=>v[5].wall=NaN,v=>v[4].context=-1]){
  const changed=structuredClone(blocks);edit(changed);assert.throws(()=>playbackWindows(changed));
 }
 assert.throws(()=>playbackWindows([]));
});


test('a discontinuity in browser render quanta remains a gap and never hides missing messages',()=>{
 let Meter;
 const records=[];
 const env={sampleRate:48000,currentFrame:0,AudioWorkletProcessor:class{
  port={postMessage:value=>records.push({...structuredClone(value),wall:100000+env.currentFrame/48,context:env.currentFrame/48000})};
 },registerProcessor(_,type){Meter=type;}};
 runInNewContext(playbackProbe,env);
 const level=new Meter(),input=new Float32Array(128).fill(.025);
 const render=n=>{for(let i=0;i<n;i++){
  level.process([[input]],[[new Float32Array(128)]]);env.currentFrame+=128;
 }};
 render(17);env.currentFrame+=256;render(54);
 env.currentFrame+=14464;render(80);
 const values=playbackWindows(records);
 assert.ok(records.some(x=>x.gapFrames>=256&&x.gapFrames<496));
 assert.ok(records.some(x=>x.gapFrames>=14464));
 assert.ok(values.some(([time],i)=>i>0&&time-values[i-1][0]>300));
 assert.throws(()=>playbackWindows(records.filter((_,i)=>i!==1)));
 assert.throws(()=>playbackWindows(records.slice(1)));
});


test('a pulse only matches its own flash once, with missing and extra signals reported',async()=>{
 const {matchSignals}=await import('./fixtures/desktop-measurement.mjs');
 const pictures=[[1000,1],[1020,1],[2000,2],[3000,3],[4000,4],[5000,5]];
 const pulse=(start,beat,step=5)=>Array.from({length:22},(_,i)=>[start+i*step,2300,Math.round((beat*400+200)*step/1000)]);
 const audio=[...pulse(1095,1),...pulse(1910,2),...pulse(3120,3),...pulse(4010,5),...pulse(5060,5)];
 const result=matchSignals(pictures,audio,0,6000,5);
 assert.deepEqual(result.delta,[95,-90,120,60]);
 assert.equal(result.unmatchedAudio,1);assert.equal(result.unmatchedVideo,1);
 assert.equal(result.videoCount,5);assert.equal(result.soundCount,5);
 const later=matchSignals([[5010,1],[13010,1]],pulse(13015,1),0,15000,5);
 assert.deepEqual(later.delta,[5]);assert.equal(later.unmatchedVideo,1);
 const clipped=matchSignals([[2000,3]],pulse(1990,3).slice(0,3),0,3000,5);
 assert.equal(clipped.unmatchedVideo,1);assert.equal(clipped.unmatchedAudio,1);
 const interrupted=matchSignals([[2000,3]],pulse(1990,3).filter((_,i)=>i<5||i>14),0,3000,5);
 assert.deepEqual(interrupted.delta,[-10]);
});


test('an invalid clock cannot hide a measured input or be used as a successful audio score',async()=>{
 const {samples}=await import('./fixtures/desktop-measurement.mjs');
 const blocks=Array.from({length:20},(_,i)=>({rate:48000,at:i*4800,width:240,gapFrames:0,sequence:i,
  peaks:Array(20).fill(230),cycles:Array(20).fill(3),context:i*.1,wall:1000+i*100-(i===10?60:0)}));
 assert.throws(()=>playbackWindows(blocks),/backwards/);
 const trial=samples({keys:[0,1111],sound:[[1000,250]],markers:[[1100,30,0,1],[1200,30,1,2]],
  initial:0,blocks},{offsetMs:0},1000,2800);
 assert.equal(trial.soundClock,'invalid');assert.equal(trial.clockErrors,1);
 assert.equal(trial.clockDiagnostics.backwardSteps,1);
 assert.deepEqual(trial.inputs,[89]);assert.equal(trial.maxGapMs,null);
 assert.equal(trial.observations,0);
});

test('the meter starts sequence zero only after the output clock exists and still rejects loss during playback',async()=>{
 const {instrumentViewer}=await import('./fixtures/desktop-measurement.mjs');
 const origin=103000;
 for(const offered of [true,false]){
  let elapsed=0,clock,reads=0;
  const hardware={audioWorklet:{},destination:{},createAnalyser:()=>({}),
   getOutputTimestamp(){
    reads++;
    return offered&&reads>=4&&reads!==6?{contextTime:elapsed/1000,performanceTime:elapsed}:{contextTime:0,performanceTime:0};
   }};
  class AudioNode{context=hardware;connect(){}}
  const env={
   AudioNode,AudioWorklet:class{async addModule(){}},AudioWorkletNode:class extends AudioNode{
    port={};constructor(){super();clock=this;}
   },
   performance:{timeOrigin:origin,now:()=>elapsed},
   document:{body:{dataset:{audio:'true'}},createElement:()=>({getContext(){}})},
   location:{pathname:'/api/runtime/v1/desktop-viewers/aaaa-bbbb/client/'},
   Blob,URL,setInterval(){},setTimeout(callback,ms){elapsed+=ms;queueMicrotask(callback);},
   requestAnimationFrame(){},addEventListener(){}
  };
  runInNewContext('('+instrumentViewer.toString()+')("synthetic")',Object.assign(env,{window:env}));
  new AudioNode().connect(hardware.destination);
  await new Promise(resolve=>setImmediate(resolve));
  const data=env.motionMeter;
  if(!offered){
   assert.equal(clock,undefined);
   assert.equal(data.clockErrors,1);assert.ok(elapsed>=500&&elapsed<3000);
   continue;
  }
  assert.ok(clock);
  assert.equal(reads,4,'the observer must wait for a nonzero timestamp before starting its sequence');
  clock.port.onmessage({data:{sequence:0}});
  assert.equal(data.blocks[0].sequence,0);assert.equal(data.clockErrors,0);
  clock.port.onmessage({data:{sequence:1}});
  assert.equal(data.clockErrors,1);assert.equal(data.blocks.length,1);
 }
});

test('an audible attachment waits for its first observation without hiding a missing or erroneous clock',async()=>{
 const {initialPlaybackClock}=await import('./fixtures/desktop-measurement.mjs');
 for(const mode of ['immediate','late','never','broken','invalid']){
  let ms=0;
  const meter={blocks:[],clockErrors:0};
  const tick=()=>{
   if(mode==='immediate'||mode==='late'&&ms>=1650)meter.blocks=[{sequence:0}];
   if(mode==='broken'&&ms>=1500)meter.clockErrors=1;
   if(mode==='invalid')meter.blocks=[{sequence:1}];
  };
  tick();
  const win={motionMeter:meter,performance:{now:()=>ms},setTimeout(callback,gap){
   ms+=gap;tick();queueMicrotask(callback);
  }};
  const result=await initialPlaybackClock({ownerDocument:{defaultView:win}});
  assert.equal(result.ready,mode==='immediate'||mode==='late');
  assert.equal(result.waitedMs,ms);
  assert.ok(ms<=8050);
  if(mode==='late')assert.ok(ms>=1650&&ms<1800);
  if(mode==='broken')assert.ok(ms<1600);
 }
});

test('diagnostics separate reported output latency and source time without changing scored skew',async()=>{
 const {matchSignals,samples}=await import('./fixtures/desktop-measurement.mjs');
 const tone=Array.from({length:22},(_,i)=>[1154+i*5,2300,3]);
 const match=matchSignals([[1100,1,1081],[1116,1,1098]],tone,0,2200,5);
 assert.deepEqual(match.delta,[54]);
 assert.deepEqual(match.pulseTimes,[{id:1,source:1081,presented:1100,rendered:1154}]);
 const blocks=[{at:0,width:240,rate:48000,sequence:0,gapFrames:0,context:.015,wall:1000,
  peaks:Array(20).fill(230),cycles:Array(20).fill(3),aheadMs:56,deviceMs:50}];
 const data=samples({keys:[0],markers:[],blocks,sound:[]},{offsetMs:0},950,1600);
 assert.equal(data.clockDiagnostics.graphLeadMs.p95,56);
 assert.equal(data.clockDiagnostics.deviceEstimateMs.p50,50);
 assert.equal(data.clockDiagnostics.graphLeadMs.count,1);
});

test('the optional silent output is confined to a synthetic viewer and fails on a browser ignoring the selection',async()=>{
 const {selectViewerOutput,outputMode}=await import('./fixtures/desktop-measurement.mjs');
 assert.equal(outputMode(), 'default');
 assert.equal(outputMode('browser-silent'),'browser-silent');
 assert.throws(()=>outputMode('other'));
 for(const selected of ['default','browser-silent']){
  for(const viewer of [false,true]){
   for(const honors of [false,true]){
    let closed=0;
    class Native{
     constructor(options){this.sinkId=honors?options?.sinkId:'';this.sampleRate=options.sampleRate;}
     close(){closed++;}
    }
    const env={AudioContext:Native,location:{pathname:viewer?'/api/runtime/v1/desktop-viewers/0123-abcd/client/':'/daily/'}};
    runInNewContext('('+selectViewerOutput.toString()+')('+JSON.stringify(selected)+')',Object.assign(env,{window:env}));
    if(!viewer||selected==='default'){assert.equal(env.AudioContext,Native);continue;}
    const open=()=>new env.AudioContext({sampleRate:48000});
    if(!honors){assert.throws(open,/silent output/i);assert.equal(closed,1);}
    else {assert.equal(open().sinkId.type,'none');assert.equal(open().sampleRate,48000);}
   }
  }
 }
});
