import {randomUUID} from 'node:crypto';
import {lines,readSamples} from '../../../../scripts/visual-speech-samples.mjs';

// All clocks and accounts below belong to the disposable browser run.
// The two fixtures use dedicated, offline loopback sessions.
export function pressurePlan(name='loopback'){
 if(!['loopback','loopback-baseline','loopback-no-full-suite','loopback-concurrent-suites',
  'loopback-slow-observer','loopback-constrained','loopback-foreground','loopback-foreground-competing'].includes(name))
  throw Error('Unsupported loopback desktop profile.');
 return {name,voice:name.startsWith('loopback-foreground'),slow:name==='loopback-slow-observer',
    competing:name==='loopback-foreground-competing',constrained:name==='loopback-constrained'};
}
const ok=value=>Number.isFinite(value)&&value>=0;
// Use the corresponding one-based input position even when the previous
// request is outstanding. Never put an exception, URL or response into a
// shared receipt. A rejected observer still counts as a failed attempt.
const outcomes=['completed','previousReplyActive','replyUnavailable','incompleteReply','challengeFailed'];
export async function observeChallenge(input,run){
 const start=performance.now();
 let outcome='completed';
 try{await run();}
 catch(error){
  const reason=error instanceof Error?error.message:'';
  outcome=reason==='Previous foreground reply has not settled.'?'previousReplyActive':
   reason==='A foreground reply was not settled.'?'replyUnavailable':
   reason==='Expected one complete foreground response.'?'incompleteReply':'challengeFailed';
 }
 return {input,outcome,elapsedMs:performance.now()-start};
}
export function challengeHistory(rows,target,limit,completed){
 if(!Array.isArray(rows)||rows.length!==target||rows.length>10000||
    !Number.isSafeInteger(limit)||limit<0)return null;
 let last=0;
 const failed=[];
 for(const row of rows){
  if(!row||Object.keys(row).length!==3||!Number.isSafeInteger(row.input)||row.input<=last||row.input>limit||
    !outcomes.includes(row.outcome)||!ok(row.elapsedMs))return null;
  last=row.input;
  if(row.outcome!=='completed')failed.push({input:row.input,outcome:row.outcome,elapsedMs:row.elapsedMs});
 }
 return target-failed.length===completed?{completed,failed}:null;
}

export function signalReport(name,network,observers,voice,target,resources){
 const plan=pressurePlan(name),issues=[];
 if(plan.constrained&&(!network.limitedPeers||network.bytesPerSecond!==160000||!network.limitedBytes)||
  !plan.constrained&&!plan.slow&&network.limitedPeers!==0)issues.push('networkLoad');
 if(plan.slow&&(target<=0||network.bytesPerSecond!==1000||network.limitedPeers!==target||
   network.retiredPeers!==target||!network.attemptedBytes||observers.length!==target||
   observers.some(x=>x.kept!==true||x.input!==false||x.frames!==0||!ok(x.ms)||x.ms>12000)))
    issues.push('observerIsolation');
 if(plan.voice&&(voice.length!==target||target<=0||voice.some(x=>
   !Number.isSafeInteger(x.expected)||x.expected<=0||x.received!==x.expected||x.samples!==x.expected||
   ![x.arrivalMs,x.renderMs,x.elapsedMs].every(ok)||x.arrivalMs>x.renderMs||x.renderMs>x.elapsedMs)))
    issues.push('speechLoad');
 // Sample totals can still match after a long scheduling stall.
 // Keep this distinct from missing samples and the desktop sound probe.
 if(plan.voice&&voice.some(x=>!ok(x.maxScheduledGapMs)||x.maxScheduledGapMs>250))issues.push('foregroundGap');
 if(plan.competing&&(resources?.failed!==false||!ok(resources.draws)||!ok(resources.reads)||
    resources.draws<target||resources.reads<target))issues.push('competingWork');
 return {name,network,target,voice,observers,resources,issues};
}

export function speechFrames(source,rate,width){
 if(!Buffer.isBuffer(source)||!source.length||source.length%2||![16000,48000].includes(rate)||
    !Number.isSafeInteger(width)||width<=0||width>rate/10)throw Error('Invalid fixture audio.');
 const format={encoding:'pcm_s16le',sampleRateHz:rate,channels:1},frames=[];
 for(let at=0;at<source.length;at+=width*2){
  const pcm=source.subarray(at,at+width*2);
  frames.push({frameId:randomUUID(),sequence:frames.length,format,sampleOffset:at/2,
   sampleCount:pcm.length/2,dataBase64:pcm.toString('base64')});
 }
 return frames;
}

// Explicit synthetic test only. Neither a microphone nor an external
// provider is available on this path. Deliver the prerecorded phrase via
// the real authenticated turn, synthesis queue and browser output owner.
export async function speechTrial(f,{directory,digest,owner=false,prepare,onCommit}={}){
 if(!directory||!/^[0-9a-f]{64}$/.test(digest??''))throw Error('Frozen local speech inventory required.');
 const read=await readSamples(directory,digest);
 const input=read(lines.prompt,16000),reply=read(lines.neutral,48000);
 let recognized=0,synthesized=0,stages,interrupting=false,measuring=false;
 const mark=name=>{if(stages&&stages[name]===undefined)stages[name]=performance.timeOrigin+performance.now();};
 const p=f.app.providers;
 const previous={stt:p.stt,inference:p.inference,tts:p.tts};
 const page=await f.open();
 const close=async()=>{try{await page.close();}finally{Object.assign(p,previous);}};
 try{
  await f.enter(page,owner?f.credentials:f.member);
  // Create and select the disposable participant's own conversation.
  await page.locator('#room-message:enabled').fill('Listening check');
  await page.locator('#room-send:enabled').click();
  await page.locator('#room-saved-timeline').getByText('Fixture response: Listening check',{exact:true}).waitFor({timeout:20000});
  Object.assign(p,{
   stt:{async *transcribe(_,frames){
    mark('recognitionAt');
    const data=[];
    for await(const item of frames)if(item.type==='frame')data.push(Buffer.from(item.frame.dataBase64,'base64'));
    if(!Buffer.concat(data).equals(input))throw Error('The fixture input was incomplete.');
    recognized++;mark('transcribedAt');
    yield {kind:'data',payload:{type:'committed',text:lines.prompt}};
    yield {kind:'terminal',outcome:'succeeded'};
   }},
   inference:{async *generate(request,context){
    if(!request?.sections?.some(section=>section.kind==='policy'&&section.sourceRef==='policy:spoken-v1')){yield* previous.inference.generate(request,context);return;}
    mark('requestAt');
    yield {kind:'text',text:JSON.stringify({version:'voice-response/1'})+'\n'};
    mark('firstTokenAt');
    yield {kind:'text',text:JSON.stringify({channel:'speech',text:lines.neutral})+'\n'};
    yield {kind:'done'};
   }},
   tts:{async *synthesize(request,signal){
    mark('synthesisAt');
    if(request.text.trim()!==lines.neutral||request.format.sampleRateHz!==48000)throw Error('Unexpected speech.');
    synthesized++;mark('firstPCMAt');
    for(const frame of speechFrames(reply,48000,2400)){
     if(interrupting&&frame.sequence===10){
      if(!signal.aborted)await new Promise(resolve=>{
       const stop=()=>{clearTimeout(wait);resolve();};
       const wait=setTimeout(()=>{signal.removeEventListener('abort',stop);resolve();},4500);
       signal.addEventListener('abort',stop,{once:true});
      });
      if(!signal.aborted)throw Error('Synthetic playback stop did not reach the producer.');
      mark('stopReachedAt');break;
     }
     yield {kind:'data',segmentId:request.segmentId,frame};
    }
    mark('producerEndAt');
    yield {kind:'terminal',outcome:'succeeded'};
   }}
  });
  const session=body=>page.evaluate(payload=>window.lifestreamAuth.request('/api/runtime/v1/session-context',
    payload,payload!==undefined,{headers:{'x-lifestream-user-context':window.lifestreamUserContext.read().contextRef}}),body);
  const endpoint=await session();
  await session({expectedRevision:endpoint.revision,
   bindingKey:await page.evaluate(()=>localStorage.getItem('lifestream.endpoint-key.v1')),
   mode:'audio',audienceScope:'authenticatedSession',endpointClass:'desktopCompanion'});
  await page.reload();await f.ready(page);
  const ready=await session();
  if(prepare)await prepare({page,endpoint:ready});
  const program=await page.evaluateHandle(installSpeech,{assistantId:f.assistantId,revision:ready.revision,
    endpointId:ready.endpoint.endpointId,expected:reply.length/2});
  let trials=0;
  return {close,async calibrate(){
   let best;
   for(let n=0;n<10;n++){
    const before=performance.timeOrigin+performance.now();
    const at=await page.evaluate(()=>performance.timeOrigin+performance.now());
    const after=performance.timeOrigin+performance.now(),rtt=after-before;
    if(!best||rtt<best.rtt)best={offset:(before+after)/2-at,rtt,uncertainty:rtt/2+1};
   }
   return best;
  },async turn(interrupt=false,offset=0){
   if(measuring)throw Error('Previous foreground reply has not settled.');
   measuring=true;
   try{
   trials++;interrupting=interrupt===true;stages={};
   const {committed,...report}=await program.evaluate((turn,data)=>turn(data),
     {frames:speechFrames(input,16000,1600),interrupt:interrupting});
   const at=committed+offset;onCommit?.(at);
   if(recognized!==trials||synthesized!==trials)throw Error('Expected one complete foreground response.');
   // The producer and the Playwright page share the loopback host clock.
   // Cross-process marks have millisecond resolution. Do not interpret
   // them as an acoustic measurement or a physically calibrated clock.
   return {...report,...Object.fromEntries(Object.entries(stages).map(([name,time])=>[name,time-at]))};
   }finally{measuring=false;}
  }};
 }catch(error){await close();throw error;}
}

async function installSpeech({assistantId,revision,endpointId,expected}){
 const {ConversationOutput}=await import('/daily/owners/conversation-output.js');
 const auth=window.lifestreamAuth.session;
 const url=new URL('/api/runtime/v1/audio',location.origin);
 url.protocol=location.protocol==='https:'?'wss:':'ws:';
 url.searchParams.set('userContextRef',window.lifestreamUserContext.read().contextRef);
 const id=()=>crypto.randomUUID(),audioInputId=id();
 const accepted=Promise.withResolvers();
 let active=null,problem,connected=false;
 const fail=code=>{
  problem=Error('Synthetic foreground audio failed during '+code);
  accepted.reject(problem);active?.done.reject(problem);
 };
 const output=new ConversationOutput({socketUrl:()=>url.href,onState(){},onComplete(){},
  onClosed(){if(connected)fail('disconnect');},onError:()=>fail('playback'),onStopped(){if(active?.trace&&active.stopAt===undefined)fail('stop');},
  onMessage(frame){
   if(frame.type==='accepted'){accepted.resolve();return true;}
   if(frame.type==='error'){fail(frame.problem?.code??'transport');return true;}
   if(frame.type==='turnStarted'){
    if(!active||active.trace){fail('turn identity');return true;}
    output.beginReply(frame.interactionTraceId);active.trace=frame.interactionTraceId;active.startedMs=performance.now()-active.at;return true;
   }
   if(active?.interrupt&&active.trace){
    if(frame.type==='stopPlayback'&&frame.interactionTraceId===active.trace){
     active.stopWireMs??=performance.now()-active.stopAt;return false;
    }
    if(frame.event?.payload?.type==='terminal'&&frame.event.interactionTraceId===active.trace){
     if(frame.event.payload.state!=='interrupted'||!Number.isFinite(active.stopWireMs))fail('interruption');
     else active.done.resolve();
     return false;
    }
    if(frame.type==='audio'&&active.stopAt!==undefined){
     if(frame.interactionTraceId!==active.trace)fail('late frame identity');
     active.late++;
     // The normal receiver must reject the retired trace itself.
     return false;
    }
   }
   if(frame.type==='audio'){
    if(!active||active.trace!==frame.interactionTraceId){fail('reply identity');return true;}
    active.arrivalMs??=performance.now()-active.at;
    active.received+=frame.chunk.frame.sampleCount;
   }
  },
  onReplyComplete(trace){
   if(!active||active.trace!==trace){fail('completion identity');return;}
   active.done.resolve();
  }
 });
 const receive=output.receive.bind(output);
 const retired=turn=>output.retired.has(turn.trace)&&output.turn===null&&
  !output.sources.size&&!output.playbackScheduledSamples&&!output.playbackSample().playing;
 output.receive=frame=>{
  const turn=active,late=turn?.interrupt&&turn.stopAt!==undefined&&frame.type==='audio';
  const result=receive(frame);
  if(late&&retired(turn))turn.retiredByPlayer++;
  return result;
 };
 await output.connect();connected=true;
 const create=output.audio.createBufferSource.bind(output.audio);
 output.audio.createBufferSource=()=>{
  const source=create(),start=source.start.bind(source);
  source.start=(at,...rest)=>{
   if(active){
    if(active.stopAt!==undefined)active.scheduledAfterStop++;
    if(active.next)active.maxScheduledGapMs=Math.max(active.maxScheduledGapMs,(at-active.next)*1000);
    active.next=at+source.buffer.duration;
    const turn=active;
    source.addEventListener('ended',()=>{if(turn.stopAt===undefined)turn.samples+=source.buffer.length;},{once:true});
   }
   return start(at,...rest);
  };
  return source;
 };
 addEventListener('lifestream-response-playback',({detail})=>{
  if(!active||active.trace!==detail.trace)return;
  if(detail.kind==='response-audio-stopped'&&active.stopAt!==undefined){
   active.stopLocalMs=detail.observedAt-active.stopAt;
  }
  if(detail.kind==='response-audio-rendered'&&active.renderMs===undefined){
   active.renderMs=detail.observedAt-active.at;
   if(active.interrupt){
    const turn=active;
    turn.timer=setTimeout(()=>{
     if(active!==turn||turn.trace!==output.turn?.trace){fail('interruption identity');return;}
     turn.stopAt=performance.now();output.stop('Synthetic interruption');
     if(output.playbackSample().playing||output.sources.size)fail('late playback');
    },75);
   }
  }
 });
 const send=data=>output.socket.send(JSON.stringify(data));
 const format={encoding:'pcm_s16le',sampleRateHz:16000,channels:1};
 const timeout=setTimeout(()=>fail('admission timeout'),8000);
 send({type:'start',request:{schemaVersion:'1.0.0',requestId:id(),correlationId:id(),sessionId:auth.sessionId,
   assistantId,expectedSessionRevision:revision,endpointId,audioInputId,format}});
 try{await accepted.promise;}finally{clearTimeout(timeout);}
 return async ({frames,interrupt})=>{
  if(problem)throw problem;
  if(active||!output.connected)throw Error('A foreground reply was not settled.');
  const turn=active={done:Promise.withResolvers(),expected,received:0,samples:0,maxScheduledGapMs:0,interrupt,late:0,retiredByPlayer:0,scheduledAfterStop:0};
  const wait=setTimeout(()=>fail('reply timeout'),10000);
  try{
   for(const frame of frames)send({type:'frame',audioInputId,frame});
   turn.at=performance.now();turn.committed=performance.timeOrigin+turn.at;
   send({type:'commitTurn',audioInputId,nextSequence:frames.length,sampleCount:frames.reduce((n,f)=>n+f.sampleCount,0)});
   await turn.done.promise;
   // The output owner and the counter observe the same ended event.
   await new Promise(resolve=>setTimeout(resolve,0));
   const {arrivalMs,renderMs,maxScheduledGapMs,received,samples}=turn;
   const stop=interrupt?{requestedMs:turn.stopAt-turn.at,localMs:turn.stopLocalMs,wireMs:turn.stopWireMs,lateFrames:turn.late,
    retiredByPlayer:turn.retiredByPlayer,scheduledAfterStop:turn.scheduledAfterStop,quietAfterStop:retired(turn)}:null;
   return {arrivalMs,renderMs,...(stop?{stop}:{}),committed:turn.committed,startedMs:turn.startedMs,elapsedMs:performance.now()-turn.at,received,samples,expected,maxScheduledGapMs};
  }finally{clearTimeout(wait);clearTimeout(turn.timer);active=null;}
 };
}


// Use an independent, signed-in Daily page and the actual presentation
// chooser. Count successful draws on only the synthetic Assistant canvas.
export async function competingWork(f){
 const page=await f.open();
 let worker;
 try{
  await page.addInitScript(()=>{
   let last=-1,frame=0;
   window.desktopDraws=0;
   const tick=()=>{frame++;requestAnimationFrame(tick);};
   requestAnimationFrame(tick);
   for(const method of ['drawArrays','drawElements']){
    const original=WebGL2RenderingContext.prototype[method];
    WebGL2RenderingContext.prototype[method]=function(...args){
     const result=original.apply(this,args);
     if(last!==frame&&this.canvas?.closest?.('#native-daily-display')&&this.canvas.getBoundingClientRect().width){
      last=frame;window.desktopDraws++;
     }
     return result;
    };
   }
  });
  await f.enter(page,f.credentials);
  await page.locator('#appearance-settings').click();
  const choices=page.locator('.daily-appearance-choices');
  await choices.locator('[data-apply]:enabled').waitFor();
  await choices.locator('[aria-label=Appearance]').selectOption('blue-sample');
  await choices.locator('[data-apply]').click();
  await choices.locator('[data-applied-status]').filter({hasText:/Showing Blue sample/}).waitFor();
  await page.keyboard.press('Escape');
  await page.waitForFunction(()=>window.desktopDraws>2);
  const {Worker}=await import('node:worker_threads');
  const {once}=await import('node:events');
  const counters=new Int32Array(new SharedArrayBuffer(8));
  // Reuse the synthetic visual-history pressure worker from the voice
  // comparison. Its data and its SQLite database are in memory only.
  worker=new Worker(new URL('../../../../scripts/visual-performance-local.mjs',import.meta.url),
    {workerData:counters.buffer});
  let failed=false;
  worker.on('error',()=>{failed=true;});
  const expect=async (phase,request)=>{
   const ack=once(worker,'message',{signal:AbortSignal.timeout(30000)});
   if(request)worker.postMessage(request);
   if((await ack)[0]!==phase)throw Error('Missing concurrent memory worker.');
  };
  await expect('ready');
  const sample=async()=>({draws:await page.evaluate(()=>window.desktopDraws),reads:Atomics.load(counters,1)});
  let start;
  return {
   async begin(){
    start=await sample();Atomics.store(counters,0,1);
    await expect('began','begin');
   },
   async finish(){
    Atomics.store(counters,0,0);await expect('ended','end');
    const end=await sample();
    return {failed,draws:end.draws-start.draws,reads:end.reads-start.reads};
   },
   async close(){
    try{
     if(failed)throw Error('Concurrent history load failed.');
     const done=once(worker,'exit',{signal:AbortSignal.timeout(5000)});
     worker.postMessage('close');await done;
    }finally{await worker.terminate();await page.close();}
   }
  };
 }catch(error){await worker?.terminate();await page.close();throw error;}
}
