import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';

function reachedAudioBoundary(callback, scheduled, rate){
 if(!Number.isFinite(callback)||!Number.isFinite(scheduled)||!Number.isFinite(rate)||
    callback<0||scheduled<0||rate<=0)return false;
 if(callback>=scheduled)return true;
 // A sample index divided by the rate and an offset added to currentTime
 // can round in opposite directions. Require the same sample AND a gap
 // no larger than floating point precision at the scheduled time.
 return Math.round(callback*rate)===Math.round(scheduled*rate)&&
  scheduled-callback<=Number.EPSILON*scheduled;
}
test('audio clock comparison accepts equivalent timestamps and still rejects an early callback',()=>{
 const scheduled=.24533333333333335,callback=.24533333333333332;
 assert.equal(reachedAudioBoundary(callback,scheduled,48000),true);
 for(const rate of [44100,48000]){
  assert.equal(reachedAudioBoundary(scheduled,scheduled,rate),true);
  assert.equal(reachedAudioBoundary(scheduled+1/rate,scheduled,rate),true);
  assert.equal(reachedAudioBoundary(scheduled-1/rate,scheduled,rate),false);
  assert.equal(reachedAudioBoundary(scheduled-.01/rate,scheduled,rate),false);
  assert.equal(reachedAudioBoundary(NaN,scheduled,rate),false);
  assert.equal(reachedAudioBoundary(scheduled,Infinity,rate),false);
 }
});

// Real browser output graph; synthetic source bytes and socket seam. Does not
// establish ordinary-route authorization or human audible-output acceptance.
test('Daily cache renders through WebAudio and retires before or during playback', {skip:!process.env.PLAYWRIGHT_MODULE,timeout:30000}, async t=>{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--autoplay-policy=no-user-gesture-required']});t.after(()=>browser.close());
 const page=await browser.newPage();
 await page.route('http://127.0.0.1:9/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/')return route.fulfill({contentType:'text/html',body:'<main>Controlled output graph</main>'});
  if(!['/daily/owners/acknowledgments.js','/daily/owners/acknowledgment-presentation.js','/daily/owners/conversation-output.js','/daily/owners/conversation-capture.js','/daily/owners/unified-desktop-contracts.js','/control/speech-gate.js'].includes(path))return route.abort();
  return route.fulfill({contentType:'text/javascript',body:await readFile(new URL(path.startsWith('/control/')?'../speech-gate.js':'../../daily-web/owners/'+path.split('/').pop(),import.meta.url))});
 });
 await page.goto('http://127.0.0.1:9/');
 const result=await page.evaluate(async()=>{
  const {ConversationOutput}=await import('/daily/owners/conversation-output.js'),{AcknowledgmentCache}=await import('/daily/owners/acknowledgments.js');
  const audio=new AudioContext();await audio.resume();
  const durationMs=1600,bytes=new ArrayBuffer(durationMs*96),data=new DataView(bytes);for(let i=0;i<bytes.byteLength/2;i++)data.setInt16(i*2,Math.round(3000*Math.sin(i/36)),true);
  const digest=async b=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',b)),x=>x.toString(16).padStart(2,'0')).join('');
  const sha=await digest(bytes),track={schemaVersion:'1.0.0',audioSha256:sha,durationMs,timeUnit:'ms',timeOrigin:'audio-start',cueSet:'fixture',analysisRevision:'fixture-rev',cues:[{startMs:0,endMs:durationMs,cue:'A'}]},trackBytes=new TextEncoder().encode(JSON.stringify(track)).buffer;
  const clip={id:'clip',audio:{format:'pcm_s16le',sampleRateHz:48000,channels:1,bytes:bytes.byteLength,durationMs,sha256:sha},synchronized:true,visemes:{sha256:await digest(trackBytes),bytes:trackBytes.byteLength,cueSet:track.cueSet,analysisRevision:track.analysisRevision}};
  const catalog={revision:1,binding:'fixture-voice',clipIds:['clip']};let current=true,downloads=0,accepts=true,manifestClip=clip,artifactTrack=trackBytes,timing={clock:'server-performance-now/1',timeOriginMs:1700000000000,monotonicMs:100};const events=[];for(const name of ['lifestream-response-playback','lifestream-acknowledgment-playback'])window.addEventListener(name,event=>events.push(event.detail));
  const output=new ConversationOutput({onStopped(){},onComplete(){},onState(){},onReplyAudio:event=>events.push(event)});output.audio=audio;output.socket={readyState:WebSocket.OPEN,send(){},close(){}};
  const cache=new AcknowledgmentCache({audio:()=>audio,current:()=>current,manifest:async()=>({schemaVersion:'1.0.0',enabled:true,...catalog,timing,clips:[manifestClip]}),artifact:async kind=>{downloads++;return kind==='audio'?bytes:artifactTrack;},mode:()=>({requiresSync:true,accepts:()=>accepts}),onMeasure:event=>events.push(event)});output.acknowledgments=cache;
  await cache.refresh();const before=downloads,calibration=cache.clockCalibration();
  const offer=trace=>output.receive({type:'acknowledgment',interactionTraceId:trace,outputGeneration:trace,catalog});
  const retire=(trace,reason)=>output.receive({type:'acknowledgmentRetired',interactionTraceId:trace,outputGeneration:trace,reason});
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  let misses=0;for(let i=0;i<20;i++){
   const trace='slow-'+i;output.beginReply(trace);offer(trace);offer(trace);
   const deadline=performance.now()+700;while(!events.some(e=>e.trace===trace&&e.kind==='acknowledgment-rendered')&&performance.now()<deadline)await delay(5);
   if(!events.some(e=>e.trace===trace&&e.kind==='acknowledgment-rendered'))misses++;
   retire(trace,'lookupSettled');retire(trace,'answerReady');retire(trace,'cancelled');if(cache.playing)throw Error('Cue not retired');
  }
  output.beginReply('fast');retire('fast','lookupSettled');offer('fast');const fastSilent=!cache.playing;
  output.beginReply('cancel');offer('cancel');retire('cancel','cancelled');offer('cancel');const cancelled=!cache.playing;
  output.beginReply('preempt');offer('preempt');await delay(30);retire('preempt','answerReady');const pcm=new Uint8Array(9600);for(let i=0;i<pcm.length/2;i++)new DataView(pcm.buffer).setInt16(i*2,2000,true);const answerFrame=trace=>({type:'audio',interactionTraceId:trace,chunk:{segmentId:'answer',frame:{format:{encoding:'pcm_s16le',sampleRateHz:48000,channels:1},sequence:0,sampleOffset:0,sampleCount:4800,dataBase64:btoa(String.fromCharCode(...pcm))}}});output.receive(answerFrame('preempt'));
  const scheduled=events.find(e=>e.kind==='response-audio-scheduled'&&e.trace==='preempt'),handoff=events.find(e=>e.kind==='acknowledgment-handoff-scheduled'&&e.trace==='preempt');const beforeAnswer=output.playbackSample();let rendered;const deadline=performance.now()+2500;while(!(rendered=events.find(e=>e.kind==='response-audio-rendered'&&e.trace==='preempt'))&&performance.now()<deadline)await delay(5);const sameCalibration=!!rendered&&[scheduled,handoff,rendered,events.find(e=>e.kind==='acknowledgment-rendered'&&e.trace==='preempt')].every(e=>e?.clockCalibration?.status==='calibrated'&&e.clockCalibration.serverTimeOriginMs===calibration.serverTimeOriginMs&&e.clockCalibration.localMinusServerMinMs===calibration.localMinusServerMinMs&&e.clockCalibration.localMinusServerMaxMs===calibration.localMinusServerMaxMs)&&calibration.rttMs>=0&&Math.abs(calibration.localMinusServerMaxMs-calibration.localMinusServerMinMs-calibration.rttMs)<.001;const preempted=!!scheduled&&!!handoff&&scheduled.audioTime===handoff.audioTime&&beforeAnswer.acknowledgment===true&&!!rendered&&rendered.observedAt>scheduled.observedAt&&!cache.sample().playing;
  let stopped;const stopDeadline=performance.now()+1000;while(!(stopped=events.find(e=>e.kind==='acknowledgment-stopped'&&e.trace==='preempt'))&&performance.now()<stopDeadline)await delay(5);
  const clock={rate:audio.sampleRate,answer:scheduled?.audioTime,handoff:handoff?.audioTime,
   stopped:stopped?.audioTime,callback:stopped?.callbackAudioTime};
  output.beginReply('cancel-answer');output.receive(answerFrame('cancel-answer'));const staleTap=output.turn.renderTap.tap.onaudioprocess;output.stop();staleTap({});await delay(1000);const noStaleAnswer=!events.some(e=>e.kind==='response-audio-rendered'&&e.trace==='cancel-answer')&&events.some(e=>e.kind==='response-audio-stopped'&&e.trace==='cancel-answer'&&e.scheduled&&!e.rendered);
  const {VoiceFrames,ConversationCapture}=await import('/daily/owners/conversation-capture.js');const capture=new ConversationCapture({output,current:()=>true,onBegin(){},onState(){},onError(){}});capture.stream={};const frames=new VoiceFrames({inputId:'fixture',playing:()=>false,send(){},onBegin(){},onCommit:m=>capture.recordCommit(m)});for(let turn=0;turn<2;turn++){for(let i=0;i<12;i++)frames.push(new Float32Array(512),1);for(let i=0;i<100;i++)frames.push(new Float32Array(512),0);}capture.receive({type:'turnStarted',interactionTraceId:'gate-one'});capture.receive({type:'turnStarted',interactionTraceId:'gate-two'});const gates=events.filter(e=>e.kind==='voice-gate-commit-bound'),fifo=gates.length===2&&gates[0].trace==='gate-one'&&gates[0].commitOrdinal===1&&gates[1].trace==='gate-two'&&gates[1].commitOrdinal===2&&gates.every(g=>g.lastVoicedFrameObservedAt<=g.gateCommitObservedAt&&g.gateCommitObservedAt<=g.turnStartedReceivedAt);
  output.beginReply('missing');cache.clear();offer('missing');const unavailable=!cache.playing;
  retire('preempt','cancelled');const staleIgnored=output.turn.trace==='missing';output.stop();const downloadsOnTurns=downloads-before;
  const q4={...track,cueSet:'lifestream-pcm-amplitude/1',analysisRevision:'rms-20ms-q4/1',cues:[{startMs:0,endMs:durationMs,cue:'medium'}]};
  const preload=async candidate=>{cache.clear();artifactTrack=new TextEncoder().encode(JSON.stringify(candidate)).buffer;manifestClip={...clip,visemes:{sha256:await digest(artifactTrack),bytes:artifactTrack.byteLength,cueSet:candidate.cueSet,analysisRevision:candidate.analysisRevision}};await cache.refresh();};
  await preload(q4);output.beginReply('amp-valid');offer('amp-valid');await delay(20);const amplitude=cache.sample(),paired=amplitude.playing&&amplitude.amplitudeCue==='medium'&&amplitude.amplitude===.1&&amplitude.viseme===null;
  accepts=false;const mappingRetired=!cache.sample().playing&&!cache.playing;output.beginReply('amp-no-mapping');offer('amp-no-mapping');const mappingDenied=!cache.playing;accepts=true;
  let invalidCount=0;for(const candidate of [{...q4,analysisRevision:'wrong'},{...q4,cueSet:'wrong'},{...q4,cues:[{startMs:0,endMs:durationMs,cue:'high'}]},{...q4,cues:[{startMs:20,endMs:durationMs,cue:'medium'}]},{...q4,cues:[{startMs:0,endMs:15,cue:'medium'},{startMs:15,endMs:durationMs,cue:'medium'}]}]){await preload(candidate);const trace='invalid-'+invalidCount;output.beginReply(trace);offer(trace);if(!cache.playing)invalidCount++;}
  output.stop();timing=undefined;await cache.refresh();const oldPeer=cache.clockCalibration().status==='uncalibrated';timing={clock:'wrong',timeOriginMs:1700000000000,monotonicMs:100};await cache.refresh();const invalidTiming=cache.clockCalibration().status==='uncalibrated';await audio.close();return {clock,sameCalibration,oldPeer,invalidTiming,fifo,noStaleAnswer,paired,mappingRetired,mappingDenied,invalidCount,misses,fastSilent,cancelled,preempted,unavailable,staleIgnored,downloadsOnTurns,scheduledSlow:events.filter(e=>e.kind==='acknowledgment-scheduled'&&e.trace.startsWith('slow-')).length};
 });
 const {clock,...actual}=result;
 assert.equal(clock.stopped,clock.handoff);
 assert.equal(clock.handoff,clock.answer);
 assert.ok(reachedAudioBoundary(clock.callback,clock.stopped,clock.rate),JSON.stringify(clock));
 assert.deepEqual(actual,{sameCalibration:true,oldPeer:true,invalidTiming:true,fifo:true,noStaleAnswer:true,paired:true,mappingRetired:true,mappingDenied:true,invalidCount:5,misses:0,fastSilent:true,cancelled:true,preempted:true,unavailable:true,staleIgnored:true,downloadsOnTurns:0,scheduledSlow:20});
});

for(const surface of ['daily','control'])test(surface+' cached cue rejects a withdrawn manifest and keeps newer playback on delayed failure',
 {skip:!process.env.PLAYWRIGHT_MODULE,timeout:35000},async t=>{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--autoplay-policy=no-user-gesture-required']});
 t.after(()=>browser.close());
 const page=await browser.newPage();
 await page.route('http://127.0.0.1:9/**',async route=>{
  const path=new URL(route.request().url()).pathname;
  if(path==='/')return route.fulfill({contentType:'text/html',body:'<main>Controlled acknowledgment session</main>'});
  if(!/^\/(?:control|daily\/owners)\/(?:acknowledgments|acknowledgment-presentation)\.js$/.test(path))return route.abort();
  const dir=path.startsWith('/control/')?'../':'../../daily-web/owners/';
  return route.fulfill({contentType:'text/javascript',body:await readFile(new URL(dir+path.split('/').at(-1),import.meta.url))});
 });
 await page.goto('http://127.0.0.1:9/');
 const actual=await page.evaluate(async surface=>{
  const {AcknowledgmentCache}=await import(surface==='daily'?'/daily/owners/acknowledgments.js':'/control/acknowledgments.js');
  const audio=new AudioContext();await audio.resume();
  const bytes=new ArrayBuffer(192000);
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),n=>n.toString(16).padStart(2,'0')).join('');
  const clip={id:'only',revision:1,audio:{sha256:digest,format:'pcm_s16le',sampleRateHz:48000,channels:1,bytes:bytes.byteLength,durationMs:2000},synchronized:false,visemes:null};
  let manifest={schemaVersion:'1.0.0',enabled:true,revision:1,binding:'fixture',assistantId:'A',clips:[clip]};
  let pending,stopPending,requests=0,eligible=true;
  const cache=new AcknowledgmentCache({audio:()=>audio,current:()=>eligible,mode:()=>({requiresSync:false}),
   manifest:async()=>pending??manifest,artifact:async()=>{requests++;return bytes;}});
  const token=()=>({binding:'fixture',revision:manifest.revision,clipIds:['only']});
  await cache.refresh();
  const started=cache.play('first',token());
  manifest={...manifest,enabled:false};
  await cache.refresh();
  const withdrawn=cache.playing===null&&!cache.play('after-disable',token());
  manifest={...manifest,enabled:true,revision:2};
  await cache.refresh();
  pending=new Promise((resolve,reject)=>{stopPending=()=>reject(new Error('Late retired fetch'));});
  const earlier=cache.refresh();pending=null;
  manifest={...manifest,revision:3};
  await cache.refresh();
  const played=cache.play('after-refresh',token());
  stopPending();await earlier;
  const newest=cache.snapshot?.revision===3&&cache.playing?.trace==='after-refresh';
  cache.stop();
  const before= requests;
  const duplicate=cache.play('after-refresh',token());
  const waiting=cache.play('queued-then-withdrawn',token(),{bufferOffset:.3});
  eligible=false;await cache.refresh();
  const cleared=cache.playing===null&&cache.snapshot===null&&cache.entries.size===0;
  const turnDownloads=requests-before;
  cache.clear();await audio.close();
  return {started,withdrawn,played,newest,duplicate,waiting,cleared,turnDownloads};
 },surface);
 assert.deepEqual(actual,{started:true,withdrawn:true,played:true,newest:true,duplicate:false,waiting:true,cleared:true,turnDownloads:0});
});
