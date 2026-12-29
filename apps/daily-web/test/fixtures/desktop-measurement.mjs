// Install only on the dedicated synthetic test page. The observer retains
// decoded counters, signal levels and timestamps, never frames or audio.
import {playbackWindows} from './desktop-playback-clock.mjs';
export function instrumentViewer(meterSource){
 if(!location.pathname.match(/^\/api\/runtime\/v1\/desktop-viewers\/[a-f0-9-]+\/client\/$/))return;
 const data=window.motionMeter={markers:[],keys:[],sound:[],connections:[],method:'unavailable',
  initial:Date.now(),attempts:0,errors:0,stampMiss:0,clockErrors:0,blocks:[],decodes:[]};
 addEventListener('keydown',event=>{
  if(event.code==='KeyQ'&&!event.repeat&&event.isTrusted)
   data.keys.push(performance.timeOrigin+event.timeStamp);
 },true);
 // A separate test observer uses its own fixed worklet. The stream
 // decoder still uses the application's verified playback module.
 let lastStats;
 setInterval(()=>{
  const current=window.stream_stats?.latest;
  if(!current||data.decodes.length>=1000||current.t===lastStats||!Number.isFinite(current.t)||
     !Number.isFinite(current.decode_ms)||current.decode_ms<0)return;
  lastStats=current.t;data.decodes.push([current.t,current.decode_ms]);
 },250);
 const attachMeter=window.AudioWorklet?.prototype.addModule;
 const original=AudioNode.prototype.connect,monitored=new WeakSet();
 const measure=async node=>{
  if(!meterSource||document.body?.dataset.audio!=='true')return;
  const source=URL.createObjectURL(new Blob([meterSource],{type:'text/javascript'}));
  try{
   const audio=node.context;
   await attachMeter.call(audio.audioWorklet,source);
   // An AudioContext can start rendering before its first output timestamp.
   // Wait before creating sequence zero. No block from the measured stream
   // may be dropped, renumbered or assigned a substitute timestamp.
   const valid=stamp=>Number.isFinite(stamp?.contextTime)&&stamp.contextTime>0&&
    Number.isFinite(stamp.performanceTime)&&stamp.performanceTime>0;
   const entered=performance.now();
   while(!valid(audio.getOutputTimestamp())){
    if(audio.state==='closed'||performance.now()-entered>=1000)throw Error('No output clock');
    await new Promise(resolve=>setTimeout(resolve,10));
   }
   data.clockWaitMs=performance.now()-entered;
   const clock=new AudioWorkletNode(audio,'synthetic-level',{numberOfOutputs:1,outputChannelCount:[1]});
   clock.onprocessorerror=()=>data.clockErrors++;
   clock.port.onmessage=({data:block})=>{
    if(data.blocks.length>=9000)return;
    const stamp=audio.getOutputTimestamp();
    if(!valid(stamp)){data.clockErrors++;return;}
    const {contextTime,performanceTime}=stamp;
    data.blocks.push({...block,context:contextTime,wall:performance.timeOrigin+performanceTime,
      // Diagnostic only. Never subtract an estimate from measured skew.
      aheadMs:(audio.currentTime-contextTime)*1000+performanceTime-performance.now(),
      deviceMs:Number.isFinite(audio.outputLatency)?audio.outputLatency*1000:null,
      queued:window.currentAudioBufferDuration,underrun:window.currentAudioUnderrunSamples,
      skipped:window.currentAudioDropped,dropped:window.currentAudioWorkletDropped});
   };
   original.call(node,clock);original.call(clock,audio.destination);
  }catch{data.clockErrors++;}
  finally{URL.revokeObjectURL(source);}
 };
 AudioNode.prototype.connect=function(...args){
  const result=original.apply(this,args);
  if(args[0]===this.context.destination&&!monitored.has(this)){
   monitored.add(this);
   void measure(this);
   const level=this.context.createAnalyser(),buffer=new Float32Array(512);
   level.fftSize=buffer.length;
   original.call(this,level);
   data.connections.push({sampleRate:this.context.sampleRate,latency:this.context.baseLatency,
    output:this.context.sinkId?.type==='none'?'browser-silent':'default'});
   setInterval(()=>{
    if(this.context.state!=='running'||data.sound.length>=85000)return;
    level.getFloatTimeDomainData(buffer);
    let peak=0;
    for(const value of buffer)peak=Math.max(peak,Math.abs(value));
    data.sound.push([Date.now(),Math.round(peak*10000)]);
   },15);
  }
  return result;
 };
 const probe=document.createElement('canvas');probe.width=960;probe.height=184;
 const ctx=probe.getContext('2d',{willReadFrequently:true,alpha:false});
 let previous,origin=null;
 function sample(source,when,decode){
  if(!source||!ctx||data.markers.length>=60000)return;
  data.attempts++;
  try{
   if(origin===null){
    // Browser chrome (including automation disclosure) can offset the
    // viewport. Locate the paired finder pattern without hiding that UI.
    ctx.drawImage(source,32,0,96,184,0,0,96,184);
    const test=ctx.getImageData(0,0,96,184).data;
    let start=0,end=0;
    for(let row=1;row<160;row++){
     let ok=true;
     for(let i=0;i<8;i++){
      const k=(row*96+12*i+6)*4;
      if((test[k]-test[k+24*96*4])*((173>>i)&1?1:-1)<105){ok=false;break;}
     }
     if(ok){if(!start)start=row;end=row;}else if(start)break;
    }
    if(end-start<10){data.stampMiss++;return;}
    origin=Math.round((start+end)/2)-12;
   }
   ctx.drawImage(source,32,origin,960,48,0,0,960,48);
   const pixels=ctx.getImageData(0,0,960,48).data,bytes=new Uint8Array(10);
   for(let i=0;i<80;i++){
    const index=(12*960+i*12+6)*4,diff=pixels[index]-pixels[index+24*960*4];
    if(Math.abs(diff)<105){origin=null;data.stampMiss++;return;}
    if(diff>0)bytes[i>>3]|=1<<(i%8);
   }
   if(bytes[0]!==173||bytes.reduce((n,b)=>n^b,94)!==0){data.stampMiss++;return;}
   const view=new DataView(bytes.buffer);
   const frame=view.getUint16(5);
   if(frame===previous)return;
   previous=frame;
   const age=(Math.trunc(when)-view.getUint32(1))|0;
   const word=view.getUint16(7);
   data.markers.push([when,age,frame,word&511,word>>>10,!!(word&512),decode]);
  }catch{data.errors++;}
 }
 let video;
 const examine=()=>{
  const stream=document.querySelector('#videoStream');
  if(stream?.videoWidth===1024&&stream.requestVideoFrameCallback&&!stream.hidden&&stream.getBoundingClientRect().width){
   if(video!==stream){
    video=stream;
    data.method='requestVideoFrameCallback';
    const render=(_,detail)=>{
     if(stream!==video)return;
     sample(stream,performance.timeOrigin+Math.max(performance.now(),detail.expectedDisplayTime),detail.processingDuration*1000);
     stream.requestVideoFrameCallback(render);
    };
    stream.requestVideoFrameCallback(render);
   }
  }else{
   video=null;
   const canvas=document.querySelector('#videoCanvas');
   if(canvas?.width===1024){
    data.method='displayCanvas';
    sample(canvas,performance.timeOrigin+performance.now());
   }
  }
  requestAnimationFrame(examine);
 };
 requestAnimationFrame(examine);
}

// A pulse contains a distinct tone for each of eight successive beats.
// Only the level and crossing count for each 5ms interval are retained.
// The interval between recurrences of an identity is eight seconds.
export function matchSignals(pictures,sound,started,ended,step){
 const visual=[],audio=[];
 for(const [at,id,source] of pictures){
  const prev=visual.at(-1);
  if(!prev||prev.id!==id||at-prev.at>500)visual.push({at,id,source});
 }
 for(const [at,peak,count] of sound){
  if(peak<=1050)continue;
  let current=audio.at(-1);
  if(!current||at-current.at>250){
   current={at,counts:[]};audio.push(current);
  }
  current.counts.push(count);
 }
 const interior=at=>at>=started+500&&at<ended-500;
 let unmatchedAudio=0;
 const delta=[];
 for(const {at,counts} of audio){
  const middle=counts.slice(1,-1).sort((a,b)=>a-b);
  const freq=middle[Math.floor(middle.length/2)]*1000/step;
  const id=Math.round((freq-200)/400);
  const target=counts.length>=5&&id>=1&&id<=8&&Math.abs(freq-(id*400+200))<=150&&
   visual.find(v=>v.id===id&&Math.abs(v.at-at)<3500);
  if(!target){if(interior(at))unmatchedAudio++;continue;}
  if(target.used!==undefined){
   if(Math.abs(target.used-target.at)<=Math.abs(at-target.at)){
    if(interior(at))unmatchedAudio++;
    continue;
   }
   if(interior(target.used))unmatchedAudio++;
  }
  target.used=at;
 }
 const pulseTimes=[];
 for(const {at,id,source,used} of visual){
  if(used!==undefined&&(interior(at)||interior(used))){
   delta.push(used-at);
   if(Number.isFinite(source))pulseTimes.push({id,source,presented:at,rendered:used});
  }
 }
 return {delta,pulseTimes,videoCount:visual.length,soundCount:audio.length,unmatchedAudio,
   unmatchedVideo:visual.filter(v=>v.used===undefined&&interior(v.at)).length};
}

export function samples(raw,calibration,started=raw.initial,ended=Date.now()){
 const {keys,method,connections,attempts,errors,stampMiss}=raw;
 const markers=raw.markers.filter(([time])=>time>=started&&time<=ended);
 const sampled=raw.sound.filter(([time])=>time>=started&&time<=ended);
 let worklet=null,invalid=false,backwardSteps=0,forwardSteps=0,largestStepMs=0;
 if(raw.blocks?.length){
  let prior;
  for(const block of raw.blocks){
   const offset=block.wall-block.context*1000;
   if(prior!==undefined&&Number.isFinite(offset)){
    if(offset-prior>30)forwardSteps++;
    if(offset-prior< -30)backwardSteps++;
    largestStepMs=Math.max(largestStepMs,Math.abs(offset-prior));
   }
   prior=offset;
  }
  try{worklet=playbackWindows(raw.blocks);}catch{invalid=true;}
 }
 const sound=invalid?[]:worklet?worklet.filter(([time])=>time>=started&&time<=ended):sampled;
 const firstSample=invalid?[]:worklet??raw.sound;
 let last=started,observerGapMs=0;
 for(const [time,peak] of sampled)if(peak>65){observerGapMs=Math.max(observerGapMs,time-last);last=time;}
 observerGapMs=Math.max(observerGapMs,ended-last);
 const {offsetMs}=calibration;
 const frames=[],inputs=[],keyToSourceMs=[],sourceToViewerMs=[],soundMarks=[],pictureMarks=[],coded=[];
 let sourceDrops=0,lastFrame,lastBeat=null;
 for(const [when,age,frame,count,id,on] of markers){
  if(on&&id>=1&&id<=8)coded.push([when,id,Math.trunc(when)-age]);
  if(lastFrame!==undefined)sourceDrops+=Math.max(0,((frame-lastFrame+65536)%65536)-1);
  lastFrame=frame;
  frames.push(age+offsetMs);
  const stamp=Math.trunc(when)-age,beat=Math.floor(stamp/1000);
  if(beat!==lastBeat&&stamp%1000<120){pictureMarks.push(when);lastBeat=beat;}
  if(count>0&&count<=keys.length&&inputs[count-1]===undefined){
   inputs[count-1]=when-keys[count-1];
   // One matched optical effect. The whole interval uses the viewer
   // clock. The two diagnostic legs also depend on the host offset.
   if(count>1){
    sourceToViewerMs[count-1]=age+offsetMs;
    keyToSourceMs[count-1]=inputs[count-1]-sourceToViewerMs[count-1];
   }
  }
 }
 const gapWindows=[];
 let lastPlay=started,maxGapMs=0,active=false,observations=0;
 for(const [time,peak] of sound){
  if(peak>65){
   observations++;
   if(lastPlay)maxGapMs=Math.max(maxGapMs,time-lastPlay);
   if(time-lastPlay>50&&gapWindows.length<300)gapWindows.push({atMs:Math.round(lastPlay-started),durationMs:Math.round(time-lastPlay)});
   lastPlay=time;
  }
  if(!active&&peak>1050)soundMarks.push(time);
  active=peak>700;
 }
 maxGapMs=Math.max(maxGapMs,ended-lastPlay);
 // Compare interior pulses only. No adjacent flash exists beyond either
 // measurement boundary, so report those leading/trailing beats separately.
 const signalWindowMs=worklet?1000*raw.blocks[0].width/raw.blocks[0].rate:null;
 const signals=worklet?matchSignals(coded,sound,started,ended,signalWindowMs):null;
 const skew=signals?signals.delta.map(Math.abs):soundMarks.filter(t=>t>=started+500&&t<ended-500)
  .map(at=>Math.min(...pictureMarks.map(when=>Math.abs(when-at)))).filter(Number.isFinite);
 const frameDecodeMs=markers.map(row=>row[6]).filter(Number.isFinite);
 const decodeMs=(raw.decodes??[]).filter(([at])=>at>=started&&at<=ended).map(([,ms])=>ms);
 const rejected=[];
 let lastDrop;
 for(const row of raw.blocks??[]){
  if(!Number.isFinite(row.skipped))continue;
  if(row.skipped>lastDrop&&rejected.length<500)
   rejected.push({atMs:Math.round(row.wall-started),skipped:row.skipped-lastDrop,bufferMs:row.queued});
  lastDrop=row.skipped;
 }
 const observed=key=>{
  const values=(raw.blocks??[]).map(row=>row[key]).filter(Number.isFinite).sort((a,b)=>a-b);
  const at=p=>values[Math.ceil(p*values.length)-1]??null;
  return {count:values.length,p50:at(.5),p95:at(.95),max:at(1)};
 };
 return {method,connections,attempts,errors,stampMiss,sourceDrops,observations,
  soundClock:invalid?'invalid':worklet?'outputTimestamp':'frameObserver',clockErrors:(raw.clockErrors??0)+Number(invalid),
  clockDiagnostics:{backwardSteps,forwardSteps,largestStepMs,waitMs:raw.clockWaitMs??null,
   graphLeadMs:observed('aheadMs'),deviceEstimateMs:observed('deviceMs')},observerGapMs,
  renderJumps:raw.blocks?.filter(row=>row.gapFrames>0).length??0,
  missedRenderMs:raw.blocks?.reduce((total,row)=>total+row.gapFrames*1000/row.rate,0)??0,
  signalWindowMs,signals,gapWindows,decodeMs,frameDecodeMs,
  queueMs:observed('queued'),
  soundMarkers:signals?.soundCount??soundMarks.length,videoMarkers:signals?.videoCount??pictureMarks.length,soundSamples:sound.length,
  inputCount:keys.length-1,frames,inputs:inputs.slice(1).filter(Number.isFinite),skew,
  keyToSourceMs:keyToSourceMs.filter(Number.isFinite),sourceToViewerMs:sourceToViewerMs.filter(Number.isFinite),
  startupInputMs:raw.markers.find(row=>row[3]===1)?.[0]-keys[0],
  startupSoundMs:firstSample.find(row=>row[1]>65)?.[0]-keys[0],
  preDecodeDrops:lastDrop??null,dropWindows:rejected,decoderUnderruns:raw.decoderUnderruns??null,decoderDrops:raw.decoderDrops??null,
  firstDisplay:markers.at(0)?.[0]??null,lastDisplay:markers.at(-1)?.[0]??null,
  firstSource:markers.at(0)?.[2]??null,lastSource:markers.at(-1)?.[2]??null,
  firstCount:markers.at(0)?.[3]??null,lastCount:markers.at(-1)?.[3]??null,
  maxGapMs:observations>0?maxGapMs:null,peak:sound.reduce((max,[,value])=>Math.max(max,value),0)};
}


// Runs on the private synthetic viewer. Save bounded numeric checkpoints
// while that frame still exists. Do not promote a partial run to a score.
export function partialProgress(node,started){
 const data=node.ownerDocument.defaultView.motionMeter;
 const frames=data.markers.filter(m=>m[0]>=started);
 const keys=data.keys,seen=new Set(),latency=[];
 let last=started,longestFrame=0;
 for(const [at,,,_count] of frames){
  longestFrame=Math.max(longestFrame,at-last);last=at;
  if(_count>1&&_count<=keys.length&&!seen.has(_count)){
   latency.push(at-keys[_count-1]);seen.add(_count);
  }
 }
 latency.sort((a,b)=>a-b);
 let signal=started,gap=0;
 for(const {at,rate,width,peaks,wall,context} of data.blocks){
  const offset=wall-context*1000;
  for(let i=0;i<peaks.length;i++){
   const time=offset+(at+width*i)*1000/rate;
   if(time>=started&&peaks[i]>65){gap=Math.max(gap,time-signal);signal=time;}
  }
 }
 return {elapsedMs:Date.now()-started,inputs:keys.length-1,visible:seen.size,frames:frames.length,
  p95InputMs:latency[Math.ceil(latency.length*.95)-1]??null,longestFrameMs:longestFrame,
  observedGapMs:gap,lastFrameMs:last-started,lastSignalMs:signal-started,clockErrors:data.clockErrors};
}


// The decoder is not the final viewport. Independently read the marker
// from a screenshot of the actual on-screen pane, including clipping and
// any transforms. Only the counter leaves this synthetic test.
export async function visibleCounter(page){
 const png=await page.locator('iframe[data-desktop-viewer]').screenshot({scale:'css'});
 return page.evaluate(async encoded=>{
  const b=Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0));
  const frame=await createImageBitmap(new Blob([b],{type:'image/png'}));
  const {width,height}=frame;
  const canvas=document.createElement('canvas');
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.drawImage(frame,0,0);frame.close();
  const pixels=ctx.getImageData(0,0,width,height).data;
  const dx=width/1024,dy=height/720;
  for(let y=1;y<height/4;y++){
   const bits=new Uint8Array(10);
   const other=y+Math.round(24*dy);
   let i=0;
   for(;i<80;i++){
    const x=Math.floor((38+12*i)*dx);
    const contrast=pixels[(width*y+x)*4]-pixels[(width*other+x)*4];
    if(Math.abs(contrast)<110)break;
    if(contrast>0)bits[i>>3]|=1<<(i&7);
   }
   if(i===80&&bits[0]===173&&bits.reduce((v,n)=>v^n,94)===0)return new DataView(bits.buffer).getUint16(7)&511;
  }
  return null;
 },png.toString('base64'));
}

// Serializing every nested worklet interval via the test driver's object
// protocol can monopolize its event loop for longer than an input lease.
// Make one immutable snapshot in the viewer, then yield between small
// transfers. This changes neither the recording window nor renewal rules.
export async function collectMeasurement(input){
 const payload=await input.evaluateHandle(node=>{
  const view=node.ownerDocument.defaultView;
  if(!view?.motionMeter)throw Error('Viewer measurement unavailable.');
  return JSON.stringify({...view.motionMeter,decoderUnderruns:view.currentAudioUnderrunSamples,
    decoderDrops:view.currentAudioWorkletDropped});
 });
 try{
  const length=await payload.evaluate(data=>data.length);
  if(!Number.isSafeInteger(length)||length<=0||length>16*1024*1024)throw Error('Invalid measurement length.');
  const chunks=[];
  for(let offset=0;offset<length;offset+=131072){
   const end=Math.min(length,offset+131072);
   const part=await payload.evaluate((data,[start,stop])=>data.slice(start,stop),[offset,end]);
   if(typeof part!=='string'||part.length!==end-offset)throw Error('Incomplete measurement transfer.');
   chunks.push(part);
  }
  return JSON.parse(chunks.join(''));
 }finally{await payload.dispose();}
}

// This callback runs in the viewer. A silent first buffer or slower startup
// can delay creation of the native output. Wait for a real observation
// after the startup key, for up to eight seconds. Never shorten
// the later scoring window or skip a failed clock to obtain a score.
export async function initialPlaybackClock(node){
 const win=node.ownerDocument.defaultView;
 const meter=win.motionMeter,start=win.performance.now();
 while(meter&&meter.clockErrors===0&&meter.blocks.length===0&&win.performance.now()-start<8000)
  await new Promise(resolve=>win.setTimeout(resolve,25));
 return {ready:meter?.blocks[0]?.sequence===0&&meter.clockErrors===0,waitedMs:win.performance.now()-start};
}

export function outputMode(name='default'){
 if(!['default','browser-silent'].includes(name))throw Error('Unknown desktop measurement output.');
 return name;
}

// Only the dedicated test page can request a synthetic browser output.
// A browser that cannot supply that output must fail the selected trial.
// The application and foreground Assistant use their normal audio owners.
export function selectViewerOutput(name){
 if(name!=='browser-silent'||!/^\/api\/runtime\/v1\/desktop-viewers\/[a-f0-9-]+\/client\/$/.test(location.pathname))return;
 const Native=window.AudioContext;
 window.AudioContext=class SilentOutput extends Native{
  constructor(options){
   super({...options,sinkId:{type:'none'}});
   if(this.sinkId?.type!=='none'){
    void this.close();
    throw Error('The selected silent output is unavailable.');
   }
  }
 };
}
