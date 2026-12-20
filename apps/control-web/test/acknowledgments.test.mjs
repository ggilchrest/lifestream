import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {createLifestreamServer} from '../../server/src/index.ts';
import {AcknowledgmentCatalogService} from '../../server/src/runtime/acknowledgments.ts';
import {loadProfile} from '../../server/src/config/loader.ts';
import {savedVoiceFixture} from '../../server/test/saved-voice-fixture.ts';
import {presentationVendor} from '../../server/src/runtime/presentation-vendor.ts';
import {FixtureInferenceProvider} from '../../../packages/runtime/dist/inference/fixture.js';
import {VoxCpmProvider} from '../../../packages/providers-voxcpm/dist/provider.js';

test('expired acknowledgment polling skips optional cues without expiring the conversation or renewing administration',{skip:!process.env.PLAYWRIGHT_MODULE,timeout:45000},async t=>{
 const root=await mkdtemp(join(tmpdir(),'ack-idle-'));let now=Date.now();
 const config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
 const installerToken=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex');
 const app=createLifestreamServer({config,localAuth:{stateDirectory:join(root,'safety'),installerToken,now:()=>now},audiencePrivacy:{sourceIds:[]}});t.after(async()=>{try{await app.shutdown();}finally{await rm(root,{recursive:true,force:true});}});await app.start();
 // Silence is injected at the device seam; no physical capture or provider call.
 app.providers.stt={async *transcribe(){throw Error('Silent capture must not invoke recognition');}};app.providers.tts={};
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({...(process.env.PLAYWRIGHT_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE}:{channel:'chrome'}),headless:true,args:['--disable-webgl','--disable-webgl2']});t.after(()=>browser.close());const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
 await page.addInitScript(()=>{window.audienceMessages=0;const NativeSharedWorker=SharedWorker;window.SharedWorker=class extends NativeSharedWorker{constructor(...args){super(...args);this.port.addEventListener('message',event=>{const v=event.data;if(v?.op==='event'&&v.type==='message'){try{const d=JSON.parse(v.data);if(typeof d.privateAllowed==='boolean'&&typeof d.classification==='string')window.audienceMessages++;}catch{}}});}};navigator.mediaDevices.getUserMedia=async()=>{const audio=new AudioContext();await audio.resume();const source=audio.createMediaStreamDestination();window.syntheticCapture=source.stream;return source.stream;};});
 const base=`http://127.0.0.1:${app.address().port}`;await page.goto(base+'/control/');await page.waitForFunction(()=>window.lifestreamUI);await page.locator('#auth-username').fill('synthetic-owner');await page.locator('#auth-password').fill(password);await page.locator('#auth-installer-token').fill(installerToken);await page.locator('#auth-setup').click();await page.waitForFunction(()=>window.lifestreamAuth.session);
 const assistantId=await page.evaluate(async()=>{const r=(p,b)=>window.lifestreamAuth.request(p,b,b!==undefined),a=await r('/api/admin/v1/assistants',{displayName:'Synthetic idle conversation'});await r(`/api/admin/v1/assistants/${a.assistantId}/activate`,{profileId:a.profile.profileId,expectedActiveRevision:null});await r('/api/runtime/v1/session-context',{expectedRevision:0,bindingKey:(localStorage.getItem('lifestream.endpoint-key.v1')||(localStorage.setItem('lifestream.endpoint-key.v1',crypto.randomUUID()),localStorage.getItem('lifestream.endpoint-key.v1'))),mode:'audio',audienceScope:'authenticatedSession'});return a.assistantId;});
 await page.reload();await page.waitForFunction(()=>window.lifestreamUI);await page.locator('[data-audience-solo]').click();await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='false');await page.locator('[data-destination=conversation]').click();const beforeStart=await page.evaluate(()=>window.audienceMessages);await page.waitForFunction(before=>window.audienceMessages>=before+2&&document.documentElement.dataset.audienceProtected==='false',beforeStart);await page.locator('#room-mic-start').click();await page.waitForFunction(()=>document.querySelector('#room-mic-status').textContent.startsWith('Microphone on'));
 const sessionId=await page.evaluate(()=>window.lifestreamAuth.session.sessionId),activity=()=>app.database.connection.prepare('SELECT admin_last_activity FROM local_sessions WHERE session_id=?').get(sessionId).admin_last_activity,originalActivity=activity();
 const audienceMessages=await page.evaluate(()=>window.audienceMessages);now+=1_800_000;
 const ordinaryCatalog=page.waitForResponse(r=>r.url()===base+`/api/runtime/v1/assistants/${assistantId}/acknowledgments`);
 await page.locator('#room-ack-audio-only').check();await ordinaryCatalog;await page.locator('#room-ack-status').filter({hasText:'Acknowledgments unavailable; ordinary replies continue.'}).waitFor();
 await page.waitForFunction(before=>window.audienceMessages>=before+2,audienceMessages);assert.equal(await page.locator('html').getAttribute('data-audience-protected'),'false');
 assert.equal(await page.evaluate(()=>window.lifestreamAuth.session?.sessionId),sessionId,'Optional catalog expiry must not sign out the conversation');
 assert.equal(await page.locator('#room-mic-stop').isEnabled(),true);assert.equal(await page.evaluate(()=>window.syntheticCapture.getAudioTracks()[0].readyState),'live');assert.equal(activity(),originalActivity);
 const protectedEdit=await page.evaluate(async id=>{const r=await fetch(`/api/admin/v1/assistants/${id}/revisions`,{method:'POST',headers:{'content-type':'application/json','x-lifestream-csrf':window.lifestreamAuth.session.csrfToken},body:JSON.stringify({expectedRevision:1,displayName:'Expired edit must fail'})});return r.status;},assistantId);assert.equal(protectedEdit,403);assert.equal(activity(),originalActivity);
 await page.locator('#room-message').fill('Continue this synthetic conversation after administration expiry.');await page.locator('#room-send').click();await page.locator('#room-status').filter({hasText:'Reply completed'}).waitFor();assert.match(await page.locator('.room-turn.assistant').textContent(),/Fixture response/);assert.equal(activity(),originalActivity);
 await page.locator('[data-audience-shared]').click();await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='true');assert.equal(await page.evaluate(()=>window.syntheticCapture.getAudioTracks()[0].readyState),'ended');
 await page.locator('[data-audience-solo]').click();await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='false');await page.locator('#room-mic-start').click();await page.waitForFunction(()=>document.querySelector('#room-mic-status').textContent.startsWith('Microphone on'));assert.equal(activity(),originalActivity);assert.equal(await page.evaluate(()=>window.lifestreamAuth.session?.sessionId),sessionId);
 await page.locator('[data-destination=account]').click();await page.locator('#auth-sign-out').click();await page.waitForFunction(()=>!window.lifestreamAuth.session);assert.equal(await page.evaluate(()=>window.syntheticCapture.getAudioTracks()[0].readyState),'ended');assert.deepEqual(errors,[]);
});

async function interruptedMicrophone(t, {captureLifecycle=false}={}){
 const root=await mkdtemp(join(tmpdir(),'ack-mic-interrupted-'));
 const config=loadProfile('test');config.authority.authentication='local-password';
 config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
 const installerToken=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex');
 const app=createLifestreamServer({config,localAuth:{stateDirectory:join(root,'safety'),installerToken},audiencePrivacy:{sourceIds:[]}});
 t.after(async()=>{try{await app.shutdown();}finally{await rm(root,{recursive:true,force:true});}});
 await app.start();
 let recognition=0,synthesis=0;
 app.providers.stt={async *transcribe(_context,audio){
  recognition++;
  let capturedFrames=0;
  for await(const message of audio)if(message.type==='frame')capturedFrames++;
  assert.ok(capturedFrames>0,'Recognition received synthetic frames');
  yield {kind:'data',payload:{type:'committed',text:'Synthetic microphone positive control.'}};
  yield {kind:'terminal',outcome:'succeeded'};
 }};
 app.providers.tts={withoutAdmissionRetries(){return this;},async *synthesize(request){
  synthesis++;
  const sampleCount=4800;
  yield {kind:'data',segmentId:request.segmentId,frame:{frameId:randomBytes(16).toString('hex'),sequence:0,format:request.format,sampleOffset:0,sampleCount,dataBase64:Buffer.alloc(sampleCount*2).toString('base64')},mappingRevision:'synthetic-playback:1'};
  yield {kind:'terminal',outcome:'succeeded',outputSamples:sampleCount,frameCount:1,mappingRevision:'synthetic-playback:1',degradedDimensions:[]};
 }};
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
 const browser=await chromium.launch({...(process.env.PLAYWRIGHT_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE}:{channel:'chrome'}),headless:true,...(captureLifecycle?{args:['--disable-webgl','--disable-webgl2']}: {})});
 t.after(()=>browser.close());
 const page=await browser.newPage(),errors=[];
 page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(12000);
 // Feed deterministic detector output through the real capture, voice gate and transport.
 await page.route('**/vad-stream.js',route=>route.fulfill({contentType:'text/javascript',body:`
  export class VadStream {
   static async create(onFrame){
    const vad=new VadStream();
    window.feedSyntheticVoice=(count,probability)=>{
     if(!vad.closed)for(let i=0;i<count;i++)onFrame(new Float32Array(512).fill(.02),probability);
    };
    return vad;
   }
   push(){}
   close(){this.closed=true;}
  }
 `}));
 await page.addInitScript(()=>{
  window.ort={};
  const state=window.interruptedMic={attempts:0,heartbeat:0,streams:[],messages:[],audioStarts:0,release:null};
  const NativeSharedWorker=SharedWorker;
  window.SharedWorker=class extends NativeSharedWorker {
   constructor(...args){
    super(...args);
    this.port.addEventListener('message',event=>{
     const value=event.data;
     if(value?.op==='event'&&value.type==='message'){
      try{const data=JSON.parse(value.data);if(typeof data.privateAllowed==='boolean'&&typeof data.classification==='string')state.heartbeat++;}catch{}
     }
    });
   }
  };
  const send=WebSocket.prototype.send;
  WebSocket.prototype.send=function(value){
   if(typeof value==='string'){try{state.messages.push(JSON.parse(value).type);}catch{}}
   return send.call(this,value);
  };
  const start=AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start=function(...args){state.audioStarts++;return start.apply(this,args);};
  navigator.mediaDevices.getUserMedia=async()=>{
   const attempt=++state.attempts;
   const audio=new AudioContext();await audio.resume();
   const stream=audio.createMediaStreamDestination().stream;
   state.streams.push(stream);
   if(attempt===1)await new Promise(resolve=>{state.release=resolve;});
   return stream;
  };
 });
 const base='http://127.0.0.1:'+app.address().port;
 await page.goto(base+'/control/');await page.waitForFunction(()=>window.lifestreamUI);
 await page.locator('#auth-username').fill('synthetic-owner');await page.locator('#auth-password').fill(password);
 await page.locator('#auth-installer-token').fill(installerToken);await page.locator('#auth-setup').click();
 await page.waitForFunction(()=>window.lifestreamAuth.session);
 await page.evaluate(async()=>{
  const request=(path,body)=>window.lifestreamAuth.request(path,body,true);
  const assistant=await request('/api/admin/v1/assistants',{displayName:'Synthetic interrupted conversation'});
  await request('/api/admin/v1/assistants/'+assistant.assistantId+'/activate',{profileId:assistant.profile.profileId,expectedActiveRevision:null});
  const key=localStorage.getItem('lifestream.endpoint-key.v1')||crypto.randomUUID();
  localStorage.setItem('lifestream.endpoint-key.v1',key);
  await request('/api/runtime/v1/session-context',{expectedRevision:0,bindingKey:key,mode:'audio',audienceScope:'authenticatedSession'});
 });
 await page.reload();await page.waitForFunction(()=>window.lifestreamUI);
 await page.locator('[data-audience-solo]').click();
 await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='false');
 await page.locator('[data-destination=conversation]').click();
 const waitForAudience=async()=>{
  const before=await page.evaluate(()=>interruptedMic.heartbeat);
  await page.waitForFunction(before=>interruptedMic.heartbeat>=before+2&&document.documentElement.dataset.audienceProtected==='false',before);
 };
 await waitForAudience();
 await page.locator('#room-message').fill('Unsaved draft from the old audience');
 const mic=page.locator('#room-mic-start');
 await mic.click();
 await page.waitForFunction(()=>typeof interruptedMic.release==='function');
 await page.locator('[data-audience-shared]').click();
 await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='true');
 await page.evaluate(()=>{const release=interruptedMic.release;interruptedMic.release=null;release();});
 await page.waitForFunction(()=>interruptedMic.streams[0].getAudioTracks()[0].readyState==='ended');
 assert.equal(await page.locator('#room-mic-status').textContent(),'Microphone off');
 assert.equal(await page.locator('#room-message').inputValue(),'');
 assert.equal(await page.locator('.room-turn').count(),0);
 assert.equal(await page.evaluate(()=>interruptedMic.attempts),1);
 assert.deepEqual(await page.evaluate(()=>interruptedMic.messages.filter(v=>['start','frame','commitTurn'].includes(v))),[]);
 assert.equal(await page.evaluate(()=>interruptedMic.audioStarts),0);
 assert.equal(recognition,0);assert.equal(synthesis,0);assert.deepEqual(errors,[]);
 const restore=async()=>{
 await page.locator('[data-audience-solo]').click();
 await waitForAudience();
 assert.equal(await page.evaluate(()=>interruptedMic.attempts),1);
 assert.equal(await page.locator('#room-mic-status').textContent(),'Microphone off');
 assert.equal(await mic.isEnabled(),true);
 await mic.click();
 await page.waitForFunction(()=>document.querySelector('#room-mic-status').textContent.startsWith('Microphone on'));
 assert.equal(await page.evaluate(()=>interruptedMic.attempts),2);
 assert.deepEqual(await page.evaluate(()=>interruptedMic.messages.filter(v=>['start','frame','commitTurn'].includes(v))),['start']);
 assert.equal(await page.evaluate(()=>interruptedMic.streams[1].getAudioTracks()[0].readyState),'live');
 assert.equal(recognition,0);assert.equal(synthesis,0);assert.deepEqual(errors,[]);
 };
 return {page,errors,restore,counts:()=>({recognition,synthesis})};
}

test('normal rendering discards interrupted microphone startup before audience restoration',{skip:!process.env.PLAYWRIGHT_MODULE,timeout:45000},async t=>{
 await interruptedMicrophone(t);
});

test('capture lifecycle restores the audience without restarting the interrupted microphone',{skip:!process.env.PLAYWRIGHT_MODULE,timeout:45000},async t=>{
 const {page,errors,restore,counts}=await interruptedMicrophone(t,{captureLifecycle:true});
 await restore();
 // The explicit new capture is the positive control for every previously silent boundary.
 await page.evaluate(()=>{window.feedSyntheticVoice(7,.95);window.feedSyntheticVoice(26,.05);});
 await page.locator('.room-turn-state').filter({hasText:'Voice playback finished locally'}).waitFor();
 const sent=await page.evaluate(()=>({
  voice:interruptedMic.messages.filter(v=>['start','frame','commitTurn'].includes(v)),
  audioStarts:interruptedMic.audioStarts,
 }));
 assert.equal(sent.voice[0],'start');
 assert.ok(sent.voice.includes('frame'));
 assert.ok(sent.voice.includes('commitTurn'));
 assert.ok(sent.audioStarts>0);
 assert.equal(counts().recognition,1);
 assert.ok(counts().synthesis>0);
 await page.locator('#room-mic-stop').click();
 assert.equal(await page.evaluate(()=>interruptedMic.streams[1].getAudioTracks()[0].readyState),'ended');
 assert.deepEqual(errors,[]);
});


test('rendered acknowledgment cache uses paired audio clock, skips cold/stale work and yields to answer audio',{skip:!process.env.PLAYWRIGHT_MODULE},async t=>{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({...(process.env.PLAYWRIGHT_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE}:{channel:'chrome'}),headless:true});t.after(()=>browser.close());const page=await browser.newPage();
 await page.route('http://127.0.0.1:9/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!name)return route.fulfill({contentType:'text/html',body:'<main><h1>Synthetic acknowledgment playback</h1><div id="mouth">Ready</div></main>'});if(!['acknowledgments.js','acknowledgment-presentation.js','conversation-output.js'].includes(name))return route.abort();return route.fulfill({contentType:'text/javascript',body:await readFile(new URL('../'+name,import.meta.url))});});await page.goto('http://127.0.0.1:9/');
 const result=await page.evaluate(async()=>{
  const {AcknowledgmentCache}=await import('/acknowledgments.js'),{ConversationOutput}=await import('/conversation-output.js'),audio=new AudioContext();await audio.resume();const hash=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
  const bytes=new Uint8Array(96000);for(let i=0;i<48000;i++)new DataView(bytes.buffer).setInt16(i*2,1200,true);const sha=await hash(bytes),track={schemaVersion:'1.0.0',cueSet:'fixture-open-rest',analysisRevision:'fixture-1',timeUnit:'ms',timeOrigin:'audio-start',audioSha256:sha,durationMs:1000,cues:[{startMs:0,endMs:300,cue:'open'},{startMs:300,endMs:1000,cue:'rest'}]},trackBytes=new TextEncoder().encode(JSON.stringify(track)),trackSha=await hash(trackBytes);
  let downloads=0,current=true,requiresSync=true;const clips=['one','two'].map(id=>({id,text:'Synthetic cue.',audio:{format:'pcm_s16le',sampleRateHz:48000,channels:1,bytes:bytes.length,durationMs:1000,sha256:sha},synchronized:true,visemes:{sha256:trackSha,bytes:trackBytes.length,cueSet:track.cueSet,analysisRevision:track.analysisRevision}}));let manifest={schemaVersion:'1.0.0',assistantId:'synthetic',revision:1,binding:'saved-voice-revision',enabled:true,clips};const measurements=[];
  const output=new ConversationOutput({onStopped(){},onComplete(){},onState(){},onReplyAudio:e=>measurements.push(e)});output.socket={readyState:WebSocket.OPEN,send(){},close(){}};output.audio=audio;
  const cache=new AcknowledgmentCache({audio:()=>audio,current:()=>current,manifest:async()=>manifest,artifact:async kind=>{downloads++;return (kind==='audio'?bytes:trackBytes).buffer.slice(0);},mode:()=>({requiresSync,accepts:t=>t.cueSet===track.cueSet}),onMeasure:e=>measurements.push(e)});output.acknowledgments=cache;
  const token=()=>({revision:manifest.revision,binding:manifest.binding,clipIds:manifest.clips.map(c=>c.id)});
  const cold=cache.play('cold',token());await cache.refresh();const before=downloads;output.beginReply('spoken-one');output.receive({type:'acknowledgment',interactionTraceId:'spoken-one',catalog:token()});const first=cache.playing.entry.clip.id;const once=cache.play('spoken-one',token());cache.stop();
  output.beginReply('spoken-two');cache.play('spoken-two',token(),{bufferOffset:.2});const second=cache.playing.entry.clip.id,beforeStart=cache.sample();const playbackDeadline=performance.now()+3000;let during=cache.sample();while((!during.playing||during.sampleOffset===0||!measurements.some(e=>e.kind==='acknowledgment-rendered'&&e.trace==='spoken-two'))&&performance.now()<playbackDeadline){await new Promise(r=>setTimeout(r,10));during=cache.sample();}document.querySelector('#mouth').textContent=during.viseme;const savedEnded=cache.playing.source.onended,segment=cache.playing.segmentId;
  const pcm=new Uint8Array(9600);output.receive({type:'audio',interactionTraceId:'spoken-two',chunk:{segmentId:'answer-segment',frame:{format:{encoding:'pcm_s16le',sampleRateHz:48000,channels:1},sequence:0,sampleOffset:0,sampleCount:4800,dataBase64:btoa(String.fromCharCode(...pcm))}}});const preempted=cache.playing?.handoffAt===output.playbackFrames[0]?.start,replySources=output.sources.size;savedEnded();const lateCannotRevive=cache.playing===null;
  output.stop();const silent=!cache.sample().playing,noDownloadsOnTurn=downloads===before;
  const offer=(trace,catalog=token())=>output.receive({type:'acknowledgment',interactionTraceId:trace,outputGeneration:trace,catalog});
  output.beginReply('ready-race');
  output.receive({type:'audio',interactionTraceId:'ready-race',chunk:{segmentId:'ready-answer',frame:{format:{encoding:'pcm_s16le',sampleRateHz:48000,channels:1},sequence:0,sampleOffset:0,sampleCount:4800,dataBase64:btoa(String.fromCharCode(...pcm))}}});
  offer('ready-race');const readySkipped=!!cache.playing;
  output.beginReply('cancelled-race');
  output.receive({type:'acknowledgmentRetired',interactionTraceId:'cancelled-race',outputGeneration:'cancelled-race',reason:'cancelled'});
  offer('cancelled-race');const cancelledSkipped=!!cache.playing;
  const old=token();manifest={...manifest,revision:2,binding:'rotated-voice-revision'};await cache.refresh();
  output.beginReply('retired');offer('retired',old);const retiredSkipped=!!cache.playing;
  manifest={...manifest,revision:3,clips:clips.map(c=>({...c,synchronized:false,visemes:null}))};await cache.refresh();const degradedSkipped=cache.play('degraded',token());requiresSync=false;const explicitFallback=cache.play('fallback',token());cache.clear();current=false;const afterLogout=cache.play('logout',token());output.close();
  return {cold,once,first,second,beforeStart,during,preempted,replySources,lateCannotRevive,silent,noDownloadsOnTurn,readySkipped,cancelledSkipped,retiredSkipped,degradedSkipped,explicitFallback,afterLogout,measurements,segment};
 });
 assert.equal(result.cold,false);assert.equal(result.once,false);assert.notEqual(result.first,result.second);assert.equal(result.beforeStart.playing,false);assert.equal(result.during.clock,'AudioContext.currentTime');assert.equal(result.during.viseme,result.during.sampleOffset/48<300?'open':'rest');assert.ok(result.during.sampleOffset>0);assert.equal(result.preempted,true);assert.equal(result.replySources,1);assert.equal(result.lateCannotRevive,true);assert.equal(result.silent,true);assert.equal(result.noDownloadsOnTurn,true);for(const key of ['readySkipped','cancelledSkipped','retiredSkipped','degradedSkipped','afterLogout'])assert.equal(result[key],false);assert.equal(result.explicitFallback,true);assert.equal(result.measurements.filter(e=>e.kind==='acknowledgment-scheduled').length,3);assert.ok(result.measurements.some(e=>e.kind==='acknowledgment-rendered'&&e.trace==='spoken-two'));assert.equal(result.measurements.some(e=>['ready-race','cancelled-race','retired'].includes(e.trace)&&e.kind.startsWith('acknowledgment-')),false);assert.equal(result.measurements.filter(e=>e.kind==='response-audio-scheduled').length,2);
});

test('acknowledgment administration covers enablement, preview, stop, pin, finite expiry, removal and restart',{skip:!process.env.PLAYWRIGHT_MODULE},async t=>{
 const root=await mkdtemp(join(tmpdir(),'ack-ui-'));
 const fixture=await savedVoiceFixture();
 fixture.state.frames=30; // 3 seconds at 48 kHz, the supported catalog limit.
 fixture.state.distinctPcm=true;
 let proposals=0;
 t.mock.method(FixtureInferenceProvider.prototype,'generate',async function*(){
  proposals++;
  yield {kind:'text',text:JSON.stringify(['I am listening.','Let me think.','One moment.','I hear you.','Let me consider that.','Hmm.','I see.','All right.','Let me take a look.','Okay.'])};
  yield {kind:'done'};
 });
 const qualifications=new WeakMap();
 for(const Provider of [VoxCpmProvider,FixtureInferenceProvider]){
  const original=Provider.prototype.sharedBackgroundPriority;
  t.mock.method(Provider.prototype,'sharedBackgroundPriority',function(){
   return qualifications.get(this)??original.call(this);
  });
 }
 function qualify(provider,controller){
  const evidence={preemptionBoundMs:0,slotReleaseBoundMs:0,qualification:{signal:controller.signal,expiresAt:Date.now()+120_000}};
  qualifications.set(provider,evidence);
  return evidence;
 }
 const speechEvidence=new AbortController(),inferenceEvidence=new AbortController();
 const counts=()=>({proposals,synthesis:fixture.requests.length});
 const assertCounts=(proposals,synthesis)=>assert.deepEqual(counts(),{proposals,synthesis});
 const latest=new WeakMap(),maintain=AcknowledgmentCatalogService.prototype.maintain;
 t.mock.method(AcknowledgmentCatalogService.prototype,'maintain',function(...args){
  const upkeep=maintain.apply(this,args);
  latest.set(this,upkeep);
  return upkeep;
 });
 const settled=async()=>{
  let previous;
  let upkeep=latest.get(app.acknowledgments);
  assert(upkeep,'application must have scheduled upkeep');
  while(upkeep!==previous){
   previous=upkeep;
   await upkeep;
   upkeep=latest.get(app.acknowledgments);
  }
 };
 const config=loadProfile('test');
 config.providers.tts='voxcpm';
 config.ttsProfile=fixture.profile;
 config.authority.authentication='local-password';
 config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
 const installerToken=randomBytes(32).toString('hex'),password='Synthetic-acknowledgment-password-1';
 const localAuth={stateDirectory:join(root,'safety'),installerToken};
 let app=createLifestreamServer({config,localAuth});
 t.after(async()=>{try{await app.shutdown();}finally{
  speechEvidence.abort();inferenceEvidence.abort();
  await fixture.close();await rm(root,{recursive:true,force:true});
 }});
 await app.start();
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
 const browser=await chromium.launch({...(process.env.PLAYWRIGHT_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE}:{channel:'chrome'}),
  headless:true,args:['--disable-webgl','--disable-webgl2']});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:1000}}),errors=[],posts=[];
 const catalogRequest=req=>/\/api\/admin\/v1\/assistants\/[^/]+\/acknowledgments$/u.test(new URL(req.url()).pathname);
 page.on('pageerror',error=>errors.push(error.message));
 page.on('request',req=>{if(catalogRequest(req)&&req.method()==='POST')posts.push(req.postDataJSON());});
 page.setDefaultTimeout(12000);
 await page.addInitScript(()=>{
  const sources=new WeakSet(),start=AudioBufferSourceNode.prototype.start,stop=AudioBufferSourceNode.prototype.stop;
  window.catalogPreviewAudio={started:0,stopped:0};
  AudioBufferSourceNode.prototype.start=function(...args){
   const result=start.apply(this,args);
   sources.add(this);window.catalogPreviewAudio.started++;
   return result;
  };
  AudioBufferSourceNode.prototype.stop=function(...args){
   const result=stop.apply(this,args);
   if(sources.delete(this))window.catalogPreviewAudio.stopped++;
   return result;
  };
 });
 const enter=async(setup=false)=>{
  await page.goto(`http://127.0.0.1:${app.address().port}/control/#voice`);
  await page.waitForFunction(()=>window.lifestreamUI);
  await page.evaluate(()=>window.lifestreamAuth.ready);
  await page.locator('#auth-username').fill('synthetic-owner');
  await page.locator('#auth-password').fill(password);
  if(setup)await page.locator('#auth-installer-token').fill(installerToken);
  await page.locator(setup?'#auth-setup':'#auth-sign-in').click();
  await page.waitForFunction(()=>window.lifestreamAuth.session);
 };
 const panel=page.locator('.acknowledgment-admin'),status=panel.locator('[role=status]');
 const enabled=panel.getByRole('checkbox');
 const save=panel.getByRole('button',{name:'Save acknowledgment settings'});
 const rows=panel.locator('[data-clips] article'),first=rows.first();
 const refresh=async()=>{
  const [response]=await Promise.all([page.waitForResponse(r=>catalogRequest(r.request())&&r.request().method()==='GET'),
   panel.getByRole('button',{name:'Refresh acknowledgments',exact:true}).click()]);
  assert.equal(response.status(),200);
  const manifest=await response.json();
  await status.filter({hasText:`${manifest.readyCount}/5 audio clips`}).waitFor();
  return manifest;
 };
 const committed=async(action,operation)=>{
  const prior=posts.length;
  await page.evaluate(()=>{window.ackMutationComplete=false;window.addEventListener('lifestream-acknowledgments',()=>{window.ackMutationComplete=true;},{once:true});});
  const [response]=await Promise.all([page.waitForResponse(r=>catalogRequest(r.request())&&r.request().method()==='POST'),action()]);
  assert.equal(response.status(),200);
  const manifest=await response.json();
  await page.waitForFunction(()=>window.ackMutationComplete);
  assert.equal(posts.length,prior+1);
  assert.equal(posts[prior].operation,operation);
  return manifest;
 };
 const unqualified=async(label)=>{
  const manifest=await committed(()=>save.click(),'configure');
  await settled();
  assert.equal(manifest.enabled,true);
  assert.equal(manifest.maintenance,'providerPriorityUnverified',label);
  assert.equal(manifest.readyCount,0);
  await status.filter({hasText:'Provider priority is not verified'}).waitFor();
  assertCounts(0,0);
  t.diagnostic(label+' '+JSON.stringify(counts()));
 };
 const restart=async()=>{
  await app.shutdown();
  app=createLifestreamServer({config,localAuth});
  await app.start();
  await settled();
  await page.context().clearCookies();
  await enter();
  await page.locator('[data-destination=voice]').click();
  return refresh();
 };

 await enter(true);
 await page.evaluate(async()=>{
  const r=(p,b)=>window.lifestreamAuth.request(p,b,b!==undefined);
  const a=await r('/api/admin/v1/assistants',{displayName:'Synthetic catalog review'});
  await r(`/api/admin/v1/assistants/${a.assistantId}/activate`,{profileId:a.profile.profileId,expectedActiveRevision:null});
 });
 await page.reload();
 await page.waitForFunction(()=>window.lifestreamUI);
 await page.locator('[data-destination=voice]').click();
 const initial=await refresh();
 assert.equal(initial.enabled,false);assert.equal(initial.readyCount,0);assertCounts(0,0);
 await enabled.check();await panel.locator('[name=days]').fill('7');
 await unqualified('neither qualified');
 const {tts,inference}=app.providers;
 assert(tts instanceof VoxCpmProvider);
 assert(inference instanceof FixtureInferenceProvider);
 assert.deepEqual(inference.sharedBackgroundPriority(),{preemptionBoundMs:0,slotReleaseBoundMs:0});
 const speech=qualify(tts,speechEvidence);
 await unqualified('speech only, inference retains bare numeric bounds');
 qualifications.delete(tts);
 const model=qualify(inference,inferenceEvidence);
 await unqualified('inference only');
 qualifications.set(tts,speech);
 assert.notEqual(speech.qualification.signal,model.qualification.signal);
 assert.equal(tts.sharedBackgroundPriority(),speech);
 assert.equal(inference.sharedBackgroundPriority(),model);
 await committed(()=>save.click(),'configure');
 await settled();
 const prepared=await refresh();
 assert.equal(prepared.readyCount,5);
 assert.equal(new Set(prepared.clips.map(clip=>clip.audio.sha256)).size,5);
 assertCounts(1,5);
 t.diagnostic('both qualified, five distinct clips '+JSON.stringify(counts()));

 const beforePreview=await page.evaluate(()=>({...window.catalogPreviewAudio}));
 await first.getByRole('button',{name:'Preview audio only',exact:true}).click();
 await status.filter({hasText:'Playing audio-only'}).waitFor();
 await panel.getByRole('button',{name:'Stop acknowledgment preview'}).click();
 await status.filter({hasText:'Acknowledgment preview stopped.'}).waitFor();
 assert.deepEqual(await page.evaluate(()=>window.catalogPreviewAudio),{started:beforePreview.started+1,stopped:beforePreview.stopped+1});
 await committed(()=>first.getByRole('button',{name:'Keep indefinitely'}).click(),'edit');
 await first.locator('p').filter({hasText:'Kept indefinitely'}).waitFor();
 await committed(()=>first.getByRole('button',{name:'Restore finite expiry'}).click(),'edit');
 assert.doesNotMatch(await first.locator('p').textContent(),/Kept indefinitely/);
 await committed(()=>first.getByRole('button',{name:'Extend by default lifetime'}).click(),'edit');
 await committed(()=>first.getByRole('button',{name:'Keep indefinitely'}).click(),'edit');
 await first.locator('p').filter({hasText:'Kept indefinitely'}).waitFor();
 if(process.env.ACK_SCREENSHOT){
  await panel.scrollIntoViewIfNeeded();await page.screenshot({path:process.env.ACK_SCREENSHOT,fullPage:true});
  await page.setViewportSize({width:390,height:844});await panel.scrollIntoViewIfNeeded();
  await page.screenshot({path:process.env.ACK_SCREENSHOT.replace('.png','-mobile.png'),fullPage:true});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.setViewportSize({width:1440,height:1000});
 }
 await page.reload();
 await page.waitForFunction(()=>window.lifestreamUI);
 assert.equal((await refresh()).defaultTtlDays,7);
 await first.locator('p').filter({hasText:'Kept indefinitely'}).waitFor();
 const removed=await committed(()=>first.getByRole('button',{name:'Remove acknowledgment'}).click(),'edit');
 assert.equal(removed.readyCount,4);
 await settled();
 assert.equal((await refresh()).readyCount,5);
 assertCounts(2,6);
 t.diagnostic('removal and qualified refill '+JSON.stringify(counts()));

 await enabled.uncheck();await committed(()=>save.click(),'configure');
 speechEvidence.abort();inferenceEvidence.abort();
 const disabled=await restart();
 assert.equal(disabled.enabled,false);assert.equal(disabled.readyCount,5);assert.equal(disabled.defaultTtlDays,7);
 assertCounts(2,6);
 t.diagnostic('disabled catalog survived restart '+JSON.stringify(counts()));
 await enabled.check();await committed(()=>save.click(),'configure');
 const underfilled=await committed(()=>first.getByRole('button',{name:'Remove acknowledgment'}).click(),'edit');
 assert.equal(underfilled.enabled,true);assert.equal(underfilled.readyCount,4);
 await settled();
 assertCounts(2,6);
 const restarted=await restart();
 assert.equal(restarted.enabled,true);assert.equal(restarted.readyCount,4);assert.equal(restarted.defaultTtlDays,7);
 assert.deepEqual(restarted.clips,underfilled.clips);
 assert.equal(restarted.maintenance,'providerPriorityUnverified');
 await status.filter({hasText:'Provider priority is not verified'}).waitFor();
 assertCounts(2,6);
 assert.deepEqual(posts.map(post=>post.operation),
  ['configure','configure','configure','configure','edit','edit','edit','edit','edit','configure','configure','edit']);
 assert.deepEqual(errors,[]);
 t.diagnostic('enabled underfilled catalog survived fresh unqualified restart; 12 real POSTs '+JSON.stringify(counts()));
});


test('Saved Voice preview uses the selected renderer and fences stop, fallback, navigation and late preparation',{skip:!process.env.PLAYWRIGHT_MODULE,timeout:45000},async t=>{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({...(process.env.PLAYWRIGHT_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE}:{channel:'chrome'}),headless:true,args:['--mute-audio','--autoplay-policy=no-user-gesture-required']});t.after(()=>browser.close());const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('http://127.0.0.1:9/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!name)return route.fulfill({contentType:'text/html',body:'<script type="importmap">{"imports":{"three":"/three.module.js"}}</script><style>canvas{width:400px;height:310px}[hidden]{display:none}</style><main></main>'});if(!/^[a-zA-Z0-9_.-]+$/.test(name))return route.abort();return route.fulfill({contentType:'text/javascript',body:await presentationVendor(name)??await readFile(new URL('../'+name,import.meta.url))});});await page.goto('http://127.0.0.1:9/#voice');
 await page.evaluate(async()=>{
  const {installAcknowledgmentAdministration}=await import('/acknowledgments.js'),{PresentationRuntime}=await import('/presentation-runtime.js');window.lifestreamAuth={session:{}};
  const hash=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
  const binary=new Float32Array([-.2,0,0,.2,0,0,0,.1,0,0,1,1,1,1,1,6,1,1,1,1,1,1,1]);
  const model={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:'Mouth',mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{uri:'poses.bin',byteLength:binary.byteLength}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:8},{buffer:0,byteOffset:44,byteLength:24},{buffer:0,byteOffset:68,byteLength:24}],accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[-.2,0,0],max:[.2,.1,0]},{bufferView:1,componentType:5126,count:2,type:'SCALAR',min:[0],max:[1]},{bufferView:2,componentType:5126,count:2,type:'VEC3'},{bufferView:3,componentType:5126,count:2,type:'VEC3'}],animations:['open','rest'].map((name,i)=>({name,channels:[{sampler:0,target:{node:0,path:'scale'}}],samplers:[{input:1,output:2+i,interpolation:'LINEAR'}]}))};
  const files=new Map([['model.gltf',new TextEncoder().encode(JSON.stringify(model))],['poses.bin',new Uint8Array(binary.buffer)]]),pcm=new Uint8Array(192000);for(let i=0;i<pcm.length/2;i++)new DataView(pcm.buffer).setInt16(i*2,1200,true);
  const audioSha=await hash(pcm),track={schemaVersion:'1.0.0',cueSet:'synthetic-preview',analysisRevision:'test-1',audioSha256:audioSha,timeUnit:'ms',timeOrigin:'audio-start',durationMs:2000,cues:[{startMs:0,endMs:1000,cue:'A'},{startMs:1000,endMs:2000,cue:'X'}]},trackBytes=new TextEncoder().encode(JSON.stringify(track)),trackSha=await hash(trackBytes);
  const item={id:'synthetic',digest:'synthetic-digest',label:'Synthetic cue appearance',manifest:{model:'model.gltf',animations:{mouthAmplitude:'open'},framing:{distance:1.2,targetHeight:.5},capabilities:{lipSync:'amplitude'},speech:{cueSet:'synthetic-preview',poses:{A:'open',X:'rest'},transitionSeconds:0},resources:await Promise.all([...files].map(async([path,bytes])=>({path,bytes:bytes.byteLength,sha256:await hash(bytes),mime:'application/octet-stream'})))}};
  const clip={id:'one',revision:1,text:'I am listening.',expiresAt:null,audio:{sha256:audioSha,bytes:pcm.length,durationMs:2000,format:'pcm_s16le',sampleRateHz:48000,channels:1},synchronized:true,visemes:{sha256:trackSha,bytes:trackBytes.length,cueSet:track.cueSet,analysisRevision:track.analysisRevision}};
  const amplitudeTrack={...track,cueSet:'lifestream-pcm-amplitude/1',analysisRevision:'rms-20ms-q4/1',cues:[{startMs:0,endMs:2000,cue:'low'}]},wrongAmplitudeTrack={...amplitudeTrack,cues:[{startMs:0,endMs:2000,cue:'high'}]};
  const amplitudeBytes=new TextEncoder().encode(JSON.stringify(amplitudeTrack)),wrongAmplitudeBytes=new TextEncoder().encode(JSON.stringify(wrongAmplitudeTrack)),amplitudeSha=await hash(amplitudeBytes),wrongAmplitudeSha=await hash(wrongAmplitudeBytes);
  const amplitudeClip=(wrong=false)=>({...clip,visemes:{sha256:wrong?wrongAmplitudeSha:amplitudeSha,bytes:(wrong?wrongAmplitudeBytes:amplitudeBytes).byteLength,cueSet:amplitudeTrack.cueSet,analysisRevision:amplitudeTrack.analysisRevision}});
  window.previewFixture={amplitude:false,wrongAmplitude:false,starts:0,stops:0,frames:[],runtimes:[],pending:false,release:null,incompatible:false,requests:[]};const f=window.previewFixture,fetchOriginal=fetch,sourceOriginal=AudioContext.prototype.createBufferSource,animate=PresentationRuntime.prototype.animate,prepare=PresentationRuntime.prototype.prepare;
  AudioContext.prototype.createBufferSource=function(){const node=sourceOriginal.call(this),start=node.start.bind(node),stop=node.stop.bind(node);node.start=(...args)=>{f.starts++;return start(...args);};node.stop=(...args)=>{f.stops++;return stop(...args);};return node;};
  PresentationRuntime.prototype.animate=function(){if(!f.runtimes.includes(this))f.runtimes.push(this);animate.call(this);if(this.current?.speechMotion)f.frames.push({sample:this.playback(),scale:this.current.root.getObjectByName('Mouth').scale.y});};
  PresentationRuntime.prototype.prepare=async function(...args){const result=await prepare.apply(this,args);if(f.pending)await new Promise(resolve=>{f.release=resolve;});return result;};
  window.fetch=(url,options)=>{const name=String(url).split('/').pop();if(String(url).includes('/presentation/resources/'))return Promise.resolve(new Response(files.get(name)));if(name===audioSha)return Promise.resolve(new Response(pcm));if(name===trackSha)return Promise.resolve(new Response(trackBytes));if(name===amplitudeSha)return Promise.resolve(new Response(amplitudeBytes));if(name===wrongAmplitudeSha)return Promise.resolve(new Response(wrongAmplitudeBytes));return fetchOriginal(url,options);};
  const api=async(path,options)=>{f.requests.push({path,method:options?.method??'GET'});if(path==='/api/runtime/v1/presentation')return {endpointId:'synthetic-endpoint',selection:{override:f.amplitude?{id:'neutral',digest:'neutral-v1'}:{id:item.id,digest:item.digest}},neutral:{id:'neutral',digest:'neutral-v1'},packages:[item]};return {schemaVersion:'1.0.0',revision:1,binding:'synthetic',enabled:true,defaultTtlDays:5,readyCount:1,synchronizedReadyCount:1,maintenance:'publishedCurrentRevision',clips:[f.amplitude?amplitudeClip(f.wrongAmplitude):f.incompatible?{...clip,synchronized:false,visemes:null}:clip]};};
  window.admin=installAcknowledgmentAdministration({anchor:document.querySelector('main'),api,context:()=>({assistantId:'synthetic-assistant'})});window.admin.refresh();
 });
 const panel=page.locator('.acknowledgment-admin'),play=panel.getByRole('button',{name:'Preview acknowledgment',exact:true}),audioOnly=panel.getByRole('button',{name:'Preview audio only',exact:true}),stop=panel.getByRole('button',{name:'Stop acknowledgment preview',exact:true});
 await play.click();await page.waitForFunction(()=>previewFixture.frames.some(f=>f.sample.viseme==='A'&&f.scale>1.05));assert.match(await panel.locator('[role=status]').textContent(),/Playing paired/);await stop.click();await page.waitForFunction(()=>previewFixture.frames.at(-1).sample.playing===false&&previewFixture.frames.at(-1).scale===1);assert.equal(await page.evaluate(()=>previewFixture.starts),1);
 await audioOnly.click();await panel.locator('[role=status]').filter({hasText:'Playing audio-only'}).waitFor();assert.equal(await page.locator('.acknowledgment-preview').isVisible(),false);assert.equal(await page.evaluate(()=>previewFixture.runtimes.every(r=>r.disposed)),true);await stop.click();
 await page.evaluate(()=>{previewFixture.incompatible=true;admin.clear();admin.refresh();});await play.click();await panel.locator('[role=status]').filter({hasText:'compatible audio and mouth-cue pair is unavailable'}).waitFor();assert.equal(await page.evaluate(()=>previewFixture.starts),2);await audioOnly.click();await panel.locator('[role=status]').filter({hasText:'Playing audio-only'}).waitFor();await stop.click();
 await page.evaluate(()=>{previewFixture.incompatible=false;previewFixture.pending=true;admin.clear();admin.refresh();});await play.click();await page.waitForFunction(()=>typeof previewFixture.release==='function');await stop.click();await page.evaluate(()=>{previewFixture.release();previewFixture.release=null;});await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>previewFixture.starts),3);assert.equal(await page.evaluate(()=>previewFixture.runtimes.at(-1).current.label==='Constellation'&&previewFixture.runtimes.at(-1).current.id==='neutral'),true);
 await page.evaluate(()=>{previewFixture.pending=false;admin.clear();admin.refresh();});await play.click();await panel.locator('[role=status]').filter({hasText:'Playing paired'}).waitFor();await page.evaluate(()=>{location.hash='#account';});await page.waitForFunction(()=>previewFixture.runtimes.every(r=>r.disposed));assert.equal(await page.locator('.acknowledgment-preview').isVisible(),false);
 await page.evaluate(()=>new Promise(resolve=>{window.addEventListener('hashchange',resolve,{once:true});location.hash='#voice';}));await page.evaluate(()=>{previewFixture.pending=true;admin.clear();});await panel.getByRole('button',{name:'Refresh acknowledgments',exact:true}).click();await play.click();await page.waitForFunction(()=>typeof previewFixture.release==='function');await page.evaluate(()=>{window.dispatchEvent(new CustomEvent('lifestream-audience',{detail:{privateAllowed:false}}));previewFixture.release();});await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>previewFixture.starts),4);assert.equal(await page.evaluate(()=>previewFixture.runtimes.every(r=>r.disposed)),true);assert.equal(await page.locator('.acknowledgment-preview').isVisible(),false);assert.equal(await page.evaluate(()=>previewFixture.requests.some(r=>r.method!=='GET')),false);assert.deepEqual(errors,[]);
 // Actual selected Constellation must accept an integrity-bound PCM envelope
 // and visibly brighten its real renderer, but never play a forged class.
 await page.evaluate(()=>{previewFixture.pending=false;previewFixture.amplitude=true;previewFixture.wrongAmplitude=false;admin.clear();admin.refresh();});
 await play.click();await panel.locator('[role=status]').filter({hasText:'Playing paired'}).waitFor();await page.waitForFunction(()=>previewFixture.runtimes.at(-1).current.glow?.material.opacity>0);assert.equal(await page.evaluate(()=>previewFixture.starts),5);await stop.click();await page.waitForFunction(()=>previewFixture.runtimes.at(-1).current.glow?.material.opacity===0);
 await page.evaluate(()=>{previewFixture.wrongAmplitude=true;admin.clear();admin.refresh();});await play.click();await panel.locator('[role=status]').filter({hasText:'compatible audio and mouth-cue pair is unavailable'}).waitFor();assert.equal(await page.evaluate(()=>previewFixture.starts),5);
});
