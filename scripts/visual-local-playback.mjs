import {randomUUID} from 'node:crypto';

// A real Web Audio render graph connected only to an in-memory capture sink.
// No device permission is requested. No graph edge reaches a loudspeaker.
// Clocks below include local message transport; they are upper bounds for
// software render onset and stop rather than evidence of physical audibility.
export const processor=`
// Independent scheduled source. It is a diagnostic reference only and is
// never connected to the capture sink or the primary playback route.
class ReferencePCM extends AudioWorkletProcessor {
 constructor(){
  super();this.sample=null;
  this.port.onmessage=({data})=>{
   if(this.sample)this.sample.pcm.fill(0);
   this.sample=data;
  };
 }
 process(_inputs,outputs){
  const out=outputs[0][0],e=this.sample;
  if(e){
   for(let i=0;i<out.length;i++){
    const k=currentFrame+i-e.start;
    if(k>=0&&k<e.pcm.length)out[i]=e.pcm[k];
   }
   if(currentFrame+out.length>=e.start+e.pcm.length){e.pcm.fill(0);this.sample=null;}
  }
  return true;
 }
}
registerProcessor('reference-pcm',ReferencePCM);
class MeasurePCM extends AudioWorkletProcessor {
 constructor(){
  super();
  this.entry=null;
  this.idleStamp=null;this.idleContiguous=false;
  this.port.onmessage=({data})=>{
   if(data.op==='arm'){
    if(this.entry)this.port.postMessage({id:this.entry.id,kind:'duplicateOwner'});
    this.entry={id:data.id,start:data.start,pcm:data.pcm,first:null,mismatch:0,floatDifferences:0,peakDifference:0,observed:0,quiet:0,stopAt:Infinity,blocks:[],clockGaps:0,previousAt:null,referenceMismatch:0,cursor:0,clockInvalid:false,repeated:0,clockMismatches:0,corrections:[],pendingClock:false,settlingDiscontinuities:[],settlingBlocks:0};
   }
   if(data.op==='stop'&&this.entry?.id===data.id)this.entry.stopAt=data.at;
  };
 }
 process(inputs,outputs){
  const input=inputs[0]?.[0],output=outputs[0][0],e=this.entry;
  if(input)output.set(input);
  if(!e){
   const silent=!input||!input.some(sample=>sample!==0);
   this.idleContiguous=silent&&this.idleStamp!==null&&currentFrame===this.idleStamp+output.length;
   this.idleStamp=silent?currentFrame:null;
   return true;
  }
  // The first few callbacks after the asynchronous arm message are only
  // for settling. Both channels must be silent. Do not start the sample
  // cursor until the final four scheduled quanta before the waveform.
  if(e.previousAt===null&&currentFrame<e.start-4*output.length){
   if(!e.settlingBlocks)e.firstStamp=currentFrame;
   if(++e.settlingBlocks>12||output.some(sample=>sample!==0)||inputs[1]?.[0]?.some(sample=>sample!==0))
    e.clockInvalid=true;
   if(this.idleStamp!==null&&currentFrame!==this.idleStamp+output.length){
    e.settlingDiscontinuities.push({previous:this.idleStamp,stamp:currentFrame});
    if(currentFrame<this.idleStamp||currentFrame>this.idleStamp+4*output.length)e.clockInvalid=true;
   }
   this.idleContiguous=this.idleStamp!==null&&currentFrame===this.idleStamp+output.length;
   this.idleStamp=currentFrame;
   return true;
  }
  // Count the scheduled silent lead-in as well. At the boundary a repeated
  // browser stamp can label the first live input as the last silent block.
  if(e.previousAt===null){
   // A repeat can straddle the arm message itself. Only two immediately
   // preceding silent blocks can establish the missing clock baseline.
   const repeat=this.idleContiguous&&currentFrame===this.idleStamp&&currentFrame+output.length<e.start;
   if(repeat)e.previousAt=this.idleStamp;
   e.armedAt=currentFrame+(repeat?output.length:0);
   e.cursor=Math.min(0,e.armedAt-e.start);
   if(e.settlingBlocks){
    if(currentFrame>e.start-3*output.length)e.clockInvalid=true;
    if(this.idleStamp!==null&&currentFrame!==this.idleStamp+output.length){
     e.settlingDiscontinuities.push({previous:this.idleStamp,stamp:currentFrame});
     if(currentFrame<this.idleStamp||currentFrame>this.idleStamp+4*output.length)e.clockInvalid=true;
    }
   }
   e.firstStamp??=currentFrame;e.idleStamp=this.idleStamp;e.discontinuities=[];
   this.idleStamp=null;this.idleContiguous=false;
  }
  // Check the exact PCM stream in callback order. Independently audit the
  // engine's frame stamps and reference channel. Chromium can repeat a stamp
  // once, then jump by two blocks, despite rendering every sample in order.
  const expected=e.start+e.cursor,delta=currentFrame-expected;
  const stopped=expected>=e.stopAt;
  let loud=false,prior=0,next=0,changed=0,silent=0;
  if(e.previousAt!==null&&currentFrame!==e.previousAt+output.length){
   if(e.discontinuities.length<16)e.discontinuities.push({previous:e.previousAt,stamp:currentFrame,cursor:expected});
   e.clockGaps++;
  }
  if(e.pendingClock){
   if(delta!==0)e.clockInvalid=true;
   e.pendingClock=false;
  }
  if(delta!==0){
   if(delta===-output.length&&currentFrame===e.previousAt&&e.repeated<8){
    e.repeated++;e.pendingClock=true;
    e.corrections.push({previous:e.previousAt,stamp:currentFrame,cursor:expected});
   }else e.clockInvalid=true;
  }
  e.previousAt=currentFrame;
  const control=inputs[1]?.[0];
  for(let i=0;i<output.length;i++){
   const index=e.cursor+i,clockIndex=currentFrame+i-e.start;
   if(index<0){
    if(output[i]!==0)e.clockInvalid=true;
    continue;
   }
   if(index>=e.pcm.length)continue;
   const sample=output[i];
   if(!stopped){
    if(!input)e.clockInvalid=true;
    const clockSample=clockIndex<0?0:e.pcm[clockIndex];
    if(control?.[i]!==clockSample)e.referenceMismatch++;
    if(Math.round(sample*32768)!==Math.round(clockSample*32768))e.clockMismatches++;
   }
   if(!stopped&&sample!==e.pcm[index]){
    e.floatDifferences++;
    e.peakDifference=Math.max(e.peakDifference,Math.abs(sample-e.pcm[index])*32768);
    // Test the actual PCM16 representation, not the browser's internal
    // floating-point interpolator. Even one changed PCM16 value is a miss.
    const quantized=Math.round(sample*32768);
    if(quantized!==Math.round(e.pcm[index]*32768)){
     changed++;e.mismatch++;
     if(quantized===0)silent++;
     if(quantized===Math.round(e.pcm[index-output.length]*32768))prior++;
     if(quantized===Math.round(e.pcm[index+output.length]*32768))next++;
    }
   }
   if(Math.abs(sample)>=48/32768){
    loud=true;
    if(e.first===null){
     e.first=expected+i;
     this.port.postMessage({id:e.id,kind:'onset',audioFrame:e.first});
    }
   }
   e.observed++;
  }
  if(changed&&e.blocks.length<8)e.blocks.push({offset:e.cursor,changed,prior,next,silent,input:!!input});
  if(stopped)e.quiet=loud?0:e.quiet+1;
  e.cursor+=output.length;
  if(e.quiet>=2||e.cursor>=e.pcm.length){
   this.port.postMessage({id:e.id,kind:stopped&&e.quiet>=2?'stopped':'end',audioFrame:e.start+e.cursor,
    clockInvalid:e.clockInvalid||e.pendingClock||e.clockGaps!==2*e.repeated,
    timestampSampleDifferences:e.clockMismatches,repeatedClockBlocks:e.repeated,clockCorrections:e.corrections,
    idleStamp:e.idleStamp,firstStamp:e.firstStamp,discontinuities:e.discontinuities,
    settlingBlocks:e.settlingBlocks,settlingDiscontinuities:e.settlingDiscontinuities,
    leadSamples:e.start-e.armedAt,observed:e.observed,mismatch:e.mismatch,blocks:e.blocks,clockGaps:e.clockGaps,referenceMismatch:e.referenceMismatch,first:e.first,floatDifferences:e.floatDifferences,peakDifference:e.peakDifference});
   e.pcm.fill(0);this.entry=null;
  }
  return true;
 }
}
registerProcessor('measure-pcm',MeasurePCM);`;

export async function localPlayback(){
 if(!process.env.PLAYWRIGHT_MODULE)throw Error('Installed Playwright is required');
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
 const browser=await chromium.launch({channel:'chrome',headless:true});
 let pending=null,open=true;
 try{
  const page=await browser.newPage({permissions:[]});
  const url='http://127.0.0.1/isolated-measurement';
  await page.route('**/*',r=>r.request().url()===url?r.fulfill({status:200,contentType:'text/html',body:'<!doctype html><button>Start muted endpoint</button>'}):r.abort());
  await page.goto(url);
  await page.exposeFunction('recordLocalFrame',async event=>{
   const receiving=performance.now(),p=pending;
   if(!p||p.id!==event.id)return;
   if(event.kind==='onset'){
    if(p.onset!==null)return p.reject(Error('Duplicate waveform onset'));
    p.onset=receiving;
    if(p.interrupt)p.timer=setTimeout(async()=>{
     try{
      if(p!==pending)return;
      if(!await p.interrupt())throw Error('Stop not requested by host');
      if(p!==pending)return;
      await page.evaluate(id=>window.interruptSample(id),p.id);
     }catch(error){p.reject(error);}
    },110);
    return;
   }
   if(event.kind==='duplicateOwner'||p.onset===null||event.mismatch!==0||event.first===null||event.clockInvalid!==false||event.referenceMismatch!==0||event.leadSamples<384||
      (!p.interrupt&&(event.kind!=='end'||event.observed!==p.samples))||
      (p.interrupt&&event.kind!=='stopped'))return p.reject(Object.assign(Error('Invalid software render'),{renderFailure:{...event,onset:p.onset,finishedAt:receiving}}));
   p.resolve({firstAudioAt:p.onset,finishedAt:receiving,stoppedAt:p.interrupt?receiving:null,
    settlingBlocks:event.settlingBlocks,settlingDiscontinuities:event.settlingDiscontinuities,
    leadSamples:event.leadSamples,samples:event.observed,pcm16Differences:event.mismatch,referenceMismatch:event.referenceMismatch,clockGaps:event.clockGaps,
    repeatedClockBlocks:event.repeatedClockBlocks,timestampSampleDifferences:event.timestampSampleDifferences,
    clockCorrections:event.clockCorrections,firstStamp:event.firstStamp,idleStamp:event.idleStamp,discontinuities:event.discontinuities,clockInvalid:event.clockInvalid,floatDifferences:event.floatDifferences,peakPcm16Delta:event.peakDifference,onsetSample:event.first,endSample:event.audioFrame,underruns:0,duplicateOwners:0});
  });
  await page.evaluate(source=>{
   let context,worklet,sink,active,reference;
   document.querySelector('button').onclick=()=>{
    window.ready=(async()=>{
     context=new AudioContext({sampleRate:48000,latencyHint:'interactive'});
     await context.resume();
     const moduleURL=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
     try{await context.audioWorklet.addModule(moduleURL);}finally{URL.revokeObjectURL(moduleURL);}
     reference=new AudioWorkletNode(context,'reference-pcm',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[1]});
     worklet=new AudioWorkletNode(context,'measure-pcm',{numberOfInputs:2,numberOfOutputs:1,outputChannelCount:[1],channelCount:1,channelCountMode:'explicit'});
     reference.connect(worklet,0,1);
     sink=context.createMediaStreamDestination();worklet.connect(sink);
     worklet.port.onmessage=event=>{
      if(active?.id===event.data.id&&event.data.kind!=='onset'){
       active.source.disconnect();active=null;reference.port.postMessage(null);
      }
      void window.recordLocalFrame(event.data);
     };
     return {rate:context.sampleRate,latency:context.baseLatency};
    })();
   };
   window.startSample=({id,b64})=>{
    if(active||context.state!=='running')throw Error('Render owner unavailable');
    const bytes=Uint8Array.from(atob(b64),ch=>ch.charCodeAt(0));
    const samples=new Int16Array(bytes.buffer),buffer=context.createBuffer(1,samples.length,48000);
    const pcm=buffer.getChannelData(0);
    for(let n=0;n<samples.length;n++)pcm[n]=samples[n]/32768;
    bytes.fill(0);
    const source=context.createBufferSource();source.buffer=buffer;
    source.connect(worklet);active={id,source};
    const start=Math.ceil(context.currentTime*context.sampleRate/128+6)*128;
    reference.port.postMessage({start,pcm});
    worklet.port.postMessage({id,op:'arm',start,pcm});
    source.start(start/context.sampleRate);
   };
   window.interruptSample=id=>{
    if(active?.id!==id)throw Error('No current software playback');
    const at=Math.ceil(context.currentTime*context.sampleRate/128+3)*128;
    worklet.port.postMessage({op:'stop',id,at});
    active.source.stop(at/context.sampleRate);
   };
   window.closeEndpoint=async()=>{
    if(active){try{active.source.stop();}catch{}active.source.disconnect();}
    reference.disconnect();worklet.disconnect();
    for(const track of sink.stream.getTracks())track.stop();
    await context.close();
   };
  },processor);
  await page.getByRole('button').click();
  const info=await page.evaluate(()=>window.ready);
  if(info?.rate!==48000)throw Error('Unexpected audio render rate');
  return {info:{...info,engine:'Chromium '+browser.version(),sink:'muted-media-stream'},
   async play(pcm,interrupt=null){
    if(!open||pending||!Buffer.isBuffer(pcm)||pcm.length<2||pcm.length%2||pcm.length>48000*2*6)throw Error('Invalid or overlapping speech playback');
    const job={...Promise.withResolvers(),id:randomUUID(),samples:pcm.length/2,interrupt,onset:null};
    pending=job;
    const timer=setTimeout(()=>job.reject(Error('Render timeout')),8000);
    try{
     void page.evaluate(sample=>window.startSample(sample),{id:job.id,b64:pcm.toString('base64')}).catch(job.reject);
     return await job.promise;
    }finally{clearTimeout(timer);clearTimeout(job.timer);pending=null;}
   },
   async close(){open=false;pending?.reject(Error('Endpoint closed'));try{await page.evaluate(()=>window.closeEndpoint());}finally{await browser.close();}}
  };
 }catch(error){await browser.close();throw error;}
}
