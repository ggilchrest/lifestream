import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {readFile} from 'node:fs/promises';
import {presentationVendor} from '../../server/src/runtime/presentation-vendor.ts';
import {SpeechMotion,webSpeechClock,nativeSpeechClock} from '../presentation-speech.js';
function fixture(transitionSeconds=.04){const root=new THREE.Group(),mouth=new THREE.Bone(),body=new THREE.Bone(),eye=new THREE.Bone();mouth.name='Mouth';body.name='Body';eye.name='Eye';root.add(mouth,body,eye);const clips=[new THREE.AnimationClip('open',1,[new THREE.VectorKeyframeTrack('Mouth.position',[0,1],[0,0,0,0,-1,0])]),new THREE.AnimationClip('rest',1,[new THREE.VectorKeyframeTrack('Mouth.position',[0,1],[0,0,0,0,0,0])])],configuration={cueSet:'neutral-two-poses',poses:{A:'open',X:'rest'},transitionSeconds};return {root,mouth,body,eye,clips,configuration,motion:new SpeechMotion(root,clips,configuration)};}
const sample=(offset,cue='A',extra={})=>({playing:true,clock:'AudioContext.currentTime',trace:'active',segmentId:'audio',sampleOffset:offset,cueSet:'neutral-two-poses',viseme:cue,...extra});
test('mouth transitions follow only the actual audio sample clock and restore the current body pose',()=>{const f=fixture();for(const offset of [0,480,960,1440,1920]){f.motion.beginFrame();f.body.position.x=3;f.eye.rotation.y=.2;assert.equal(f.motion.apply(sample(offset)),true);assert.ok(Math.abs(f.mouth.position.y+offset/1920)<1e-6);assert.equal(f.body.position.x,3);assert.equal(f.eye.rotation.y,.2);}f.motion.beginFrame();f.motion.apply(sample(2400,'X'));assert.equal(f.mouth.position.y,-1);f.motion.beginFrame();f.motion.apply(sample(4320,'X'));assert.equal(f.mouth.position.y,0);f.motion.reset();assert.equal(f.mouth.position.y,0);});
test('paused samples do not advance transitions with elapsed wall time or repeated render frames',()=>{const f=fixture();f.motion.apply(sample(0));for(let i=0;i<100;i++){f.motion.beginFrame();f.motion.apply(sample(960));assert.equal(f.mouth.position.y,-.5);}f.motion.reset();assert.equal(f.mouth.position.y,0);});
test('silence, mismatched cue sets, unknown cues and invalid clocks preserve amplitude fallback',()=>{const f=fixture(0);for(const value of [null,sample(0,'A',{playing:false}),sample(0,'A',{clock:'request-start'}),sample(0,'A',{cueSet:'other'}),sample(0,'bad'),sample(-1),sample(1.5),sample(0,'A',{trace:null})]){f.motion.beginFrame();f.mouth.position.y=-.3;assert.equal(f.motion.apply(value),false);assert.equal(f.mouth.position.y,-.3);}assert.equal(f.motion.accepts({cueSet:'neutral-two-poses',cues:[{cue:'A'},{cue:'X'}]}),true);assert.equal(f.motion.accepts({cueSet:'other',cues:[{cue:'A'}]}),false);assert.equal(f.motion.accepts({cueSet:'neutral-two-poses',cues:[{cue:'Z'}]}),false);});
test('new audio identity and rewound sample offsets discard prior transitions',()=>{const f=fixture();f.motion.apply(sample(0));f.motion.beginFrame();f.motion.apply(sample(1920));assert.equal(f.mouth.position.y,-1);f.motion.beginFrame();f.motion.apply(sample(0,'A',{trace:'new'}));assert.equal(f.mouth.position.y,0);f.motion.beginFrame();f.motion.apply(sample(1920,'A',{trace:'new'}));assert.equal(f.mouth.position.y,-1);f.motion.beginFrame();f.motion.apply(sample(480,'A',{trace:'new'}));assert.equal(f.mouth.position.y,0);});
test('repeated application requires frame restoration and reset clears owned transforms',()=>{const f=fixture(0);f.motion.apply(sample(0));assert.equal(f.mouth.position.y,-1);assert.throws(()=>f.motion.apply(sample(1)),/beginFrame/);f.motion.reset();assert.equal(f.mouth.position.y,0);assert.equal(f.motion.scope,null);});
test('missing clips, ambiguous targets and unsupported transform tracks fail closed',()=>{const f=fixture();assert.throws(()=>new SpeechMotion(f.root,[],f.configuration),/missing/);assert.throws(()=>new SpeechMotion(f.root,[...f.clips,f.clips[0]],f.configuration),/ambiguous/);const duplicate=f.mouth.clone();f.root.add(duplicate);assert.throws(()=>new SpeechMotion(f.root,f.clips,f.configuration),/ambiguous/);f.root.remove(duplicate);const bad=new THREE.AnimationClip('open',1,[new THREE.NumberKeyframeTrack('Mouth.visible',[0,1],[1,0])]);assert.throws(()=>new SpeechMotion(f.root,[bad,f.clips[1]],f.configuration),/track/);assert.throws(()=>new SpeechMotion(f.root,f.clips,{...f.configuration,transitionSeconds:1}),/mapping/);});

test('nonfinite, reversed and oversized pose timelines fail before rendering',()=>{for(const times of [[0,NaN],[0,Infinity],[1,0],[0,0],[-1,1],Array.from({length:2049},(_,i)=>i/2048)]){const f=fixture();f.clips[0].tracks[0].times=new Float32Array(times);assert.throws(()=>new SpeechMotion(f.root,f.clips,f.configuration),/track/);}});


test('real renderer consumes cached paired cues on the audio clock and yields mouth control to the answer',{skip:!process.env.PLAYWRIGHT_MODULE},async t=>{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({channel:'chrome',headless:true,args:['--autoplay-policy=no-user-gesture-required']});t.after(()=>browser.close());const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('http://127.0.0.1:9/**',async route=>{const name=new URL(route.request().url()).pathname.slice(1);if(!name)return route.fulfill({contentType:'text/html',body:'<script type="importmap">{"imports":{"three":"/three.module.js"}}</script><canvas style="width:400px;height:400px"></canvas>'});if(!/^[a-zA-Z0-9_.-]+$/.test(name))return route.abort();const body=await presentationVendor(name)??await readFile(new URL('../'+name,import.meta.url));return route.fulfill({contentType:'text/javascript',body});});await page.goto('http://127.0.0.1:9/');
 const result=await page.evaluate(async()=>{
  const {PresentationRuntime}=await import('/presentation-runtime.js'),{AcknowledgmentCache}=await import('/acknowledgments.js'),{ConversationOutput}=await import('/conversation-output.js');
  const hash=async bytes=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(x=>x.toString(16).padStart(2,'0')).join('');
  const binary=new Float32Array([-.2,0,0,.2,0,0,0,.1,0,0,1,1,1,1,1,6,1,1,1,1,1,1,1]);
  const model={asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:'Mouth',mesh:0}],meshes:[{primitives:[{attributes:{POSITION:0}}]}],buffers:[{uri:'poses.bin',byteLength:binary.byteLength}],bufferViews:[{buffer:0,byteOffset:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:8},{buffer:0,byteOffset:44,byteLength:24},{buffer:0,byteOffset:68,byteLength:24}],accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[-.2,0,0],max:[.2,.1,0]},{bufferView:1,componentType:5126,count:2,type:'SCALAR',min:[0],max:[1]},{bufferView:2,componentType:5126,count:2,type:'VEC3'},{bufferView:3,componentType:5126,count:2,type:'VEC3'}],animations:['open','rest'].map((name,i)=>({name,channels:[{sampler:0,target:{node:0,path:'scale'}}],samplers:[{input:1,output:2+i,interpolation:'LINEAR'}]}))};
  const files=new Map([['model.gltf',new TextEncoder().encode(JSON.stringify(model))],['poses.bin',new Uint8Array(binary.buffer)]]),nativeFetch=fetch;window.fetch=(url,options)=>String(url).startsWith('/api/runtime/v1/presentation/resources/')?Promise.resolve(new Response(files.get(String(url).split('/').pop()))):nativeFetch(url,options);
  const manifest={schemaVersion:'1.3.0',version:'synthetic',model:'model.gltf',framing:{distance:1.2,targetHeight:.5},animations:{mouthAmplitude:'open'},capabilities:{lipSync:'amplitude',facialAnimation:false},speech:{cueSet:'neutral-two-poses',poses:{A:'open',X:'rest'},transitionSeconds:0},resources:await Promise.all([...files].map(async([path,bytes])=>({path,bytes:bytes.byteLength,sha256:await hash(bytes),mime:'application/octet-stream'})))};
  const audio=new AudioContext();await audio.resume();const output=new ConversationOutput({onState(){},onStopped(){},onComplete(){}});output.audio=audio;output.socket={readyState:WebSocket.OPEN,send(){},close(){}};
  // Observe the exact audio-clock snapshot used for this pose. Sampling again at
  // render time can cross audio onset or a cue boundary after the pose was applied.
  let renderedSample;
  const runtime=new PresentationRuntime(document.querySelector('canvas'),{identity:()=>({endpointId:'rendered'}),playback:()=>renderedSample=output.playbackSample()});runtime.commit(await runtime.prepare({id:'synthetic',label:'Synthetic cue geometry',manifest}));const mouth=runtime.current.root.getObjectByName('Mouth');
  const retained=runtime.current;let failedReplacement=false;try{await runtime.prepare({id:'synthetic',label:'Invalid replacement',manifest:{...manifest,resources:manifest.resources.map((resource,i)=>i?resource:{...resource,sha256:'0'.repeat(64)})}});}catch{failedReplacement=true;}const failedReplacementRetainsModel=failedReplacement&&runtime.current===retained&&retained.root.parent===runtime.scene;
  const canceled=new AbortController();canceled.abort();let cancellationDenied=false;try{await runtime.prepare({id:'synthetic',manifest},canceled.signal);}catch(error){cancellationDenied=error.name==='AbortError';}const cancellationRetainsModel=cancellationDenied&&runtime.current===retained&&retained.root.parent===runtime.scene;
  const pcm=new Uint8Array(115200),view=new DataView(pcm.buffer);for(let i=0;i<pcm.length/2;i++)view.setInt16(i*2,1200,true);const sha=await hash(pcm),track={schemaVersion:'1.0.0',cueSet:'neutral-two-poses',analysisRevision:'synthetic-1',timeUnit:'ms',timeOrigin:'audio-start',audioSha256:sha,durationMs:1200,cues:[{startMs:0,endMs:600,cue:'A'},{startMs:600,endMs:1200,cue:'X'}]},trackBytes=new TextEncoder().encode(JSON.stringify(track));
  const clip={id:'synthetic',audio:{format:'pcm_s16le',sampleRateHz:48000,channels:1,bytes:pcm.length,durationMs:1200,sha256:sha},synchronized:true,visemes:{sha256:await hash(trackBytes),bytes:trackBytes.length,cueSet:track.cueSet,analysisRevision:track.analysisRevision}},catalog={schemaVersion:'1.0.0',revision:1,binding:'synthetic',enabled:true,clips:[clip]},token={revision:1,binding:'synthetic',clipIds:['synthetic']};let downloads=0;
  const cache=new AcknowledgmentCache({audio:()=>audio,current:()=>true,manifest:async()=>catalog,artifact:async kind=>{downloads++;return (kind==='audio'?pcm:trackBytes).buffer.slice(0);},mode:()=>({requiresSync:true,accepts:t=>runtime.current.speechMotion?.accepts(t)===true})});output.acknowledgments=cache;await cache.refresh();const before=downloads,frames=[],render=runtime.renderer.render.bind(runtime.renderer);runtime.renderer.render=(...args)=>{const sample=renderedSample;const buffer=output.playbackFrames?.find(x=>x.coordinates?.frameId===sample?.frameId);
   const errorMs=sample?.trace==='ordinary'&&buffer?
    (audio.currentTime-buffer.start)*1000-(sample.sampleOffset-sample.frameOffset)*1000/sample.sampleRateHz:null;
   frames.push({sample,scale:mouth.scale.y,cue:runtime.current?.speechMotion?.cue,errorMs});render(...args);};
  const wait=async condition=>{const until=performance.now()+4000;while(!condition()){if(performance.now()>until)throw Error('Renderer playback phase timed out');await new Promise(r=>setTimeout(r,10));}};
  output.beginReply('first');const played=cache.play('first',token,{bufferOffset:.2});const beforeStart=cache.sample();
  await wait(()=>frames.some(f=>f.sample.viseme==='A'&&f.scale>1));
  await wait(()=>frames.some(f=>f.sample.viseme==='X'&&f.scale===1));
  const openFrames=frames.filter(f=>f.sample.viseme==='A'),restFrames=frames.filter(f=>f.sample.viseme==='X');
  output.stop();await wait(()=>frames.at(-1).sample.playing===false&&mouth.scale.y===1);
  output.beginReply('second');cache.play('second',token);await wait(()=>frames.at(-1).sample.trace==='second'&&frames.at(-1).sample.viseme==='A');const lateEnded=cache.playing.source.onended;
  const answer=new Uint8Array(9600),answerView=new DataView(answer.buffer);for(let i=0;i<answer.length/2;i++)answerView.setInt16(i*2,2048,true);output.receive({type:'audio',interactionTraceId:'second',chunk:{segmentId:'answer',frame:{format:{encoding:'pcm_s16le',sampleRateHz:48000,channels:1},sequence:0,sampleOffset:0,sampleCount:4800,dataBase64:btoa(String.fromCharCode(...answer))}}});lateEnded();await wait(()=>frames.some(f=>f.sample.trace==='second'&&f.sample.playing&&!f.sample.acknowledgment));const answerFrames=frames.filter(f=>f.sample.trace==='second'&&f.sample.playing&&!f.sample.acknowledgment);
  output.stop();await wait(()=>mouth.scale.y===1);
  // The actual Web Audio clock controls aligned ordinary output separately
  // from the cached pair above. No request-time or render timer drives poses.
  output.beginReply('ordinary');
  const sendTimed=i=>{
   const first=i<8,frameId='frame-'+i,sampleOffset=i*4800;
   const timing={interactionTraceId:'ordinary',endpointId:'rendered',outputOwner:'program-one',segmentId:'segment',
    frameId,sampleOffset,sampleRateHz:48000,sampleCount:4800,voiceRevision:7,adapterId:'test',adapterRevision:1,
    timeOrigin:'segment-start',mappingRevision:'current',cueSet:track.cueSet,mode:'timed',offsetMs:0,driftMs:0,toleranceMs:5,
    cues:[{cue:first?'A':'X',startSample:first?0:38400,endSample:first?38400:76800}]};
   output.receive({type:'audio',interactionTraceId:'ordinary',chunk:{segmentId:'segment',timing,
    frame:{frameId,format:{encoding:'pcm_s16le',sampleRateHz:48000,channels:1},sequence:i,sampleOffset,
     sampleCount:4800,dataBase64:btoa(String.fromCharCode(...answer))}}});
  };
  for(let i=0;i<16;i++)sendTimed(i);
  await wait(()=>frames.some(f=>f.sample.trace==='ordinary'&&f.cue==='A'&&f.scale>1));
  await wait(()=>frames.some(f=>f.sample.trace==='ordinary'&&f.cue==='X'&&f.scale===1));
  const ordinary=frames.filter(f=>f.sample.trace==='ordinary'&&f.cue);
  output.stop('Interruption');const retired=frames.length;
  sendTimed(0);
  await wait(()=>frames.length>retired+3);
  const afterStop=frames.slice(retired);
  // A state observer can retire the output during a frame. Check the pose
  // that is actually submitted, including the frame of the interruption.
  const withdrawals=[];
  for(const name of ['onState','followMotionAnchor']){
   const trace='withdrawn-'+name;
   output.beginReply(trace);let withdrawalFrame=-1;
   const original=runtime[name];
   runtime[name]=function(...args){
    const result=original.apply(this,args);
    if(renderedSample?.playing&&renderedSample.trace===trace&&withdrawalFrame<0){
     withdrawalFrame=frames.length;output.stop('Owner changed during render');
    }
    return result;
   };
   for(let i=0;i<4;i++){
    const frameId=trace+'-'+i,sampleOffset=i*4800;
    const timing={interactionTraceId:trace,endpointId:'rendered',outputOwner:'later-slot',segmentId:'later',
     frameId,sampleOffset,sampleRateHz:48000,sampleCount:4800,voiceRevision:7,adapterId:'test',adapterRevision:1,
     timeOrigin:'segment-start',mappingRevision:'current',cueSet:track.cueSet,mode:'timed',offsetMs:0,driftMs:0,
     toleranceMs:5,cues:[{cue:'A',startSample:0,endSample:19200}]};
    output.receive({type:'audio',interactionTraceId:trace,chunk:{segmentId:'later',timing,
     frame:{frameId,format:{encoding:'pcm_s16le',sampleRateHz:48000,channels:1},sequence:i,sampleOffset,
      sampleCount:4800,dataBase64:btoa(String.fromCharCode(...answer))}}});
   }
   await wait(()=>withdrawalFrame>=0&&frames.length>withdrawalFrame+2);
   withdrawals.push({name,frames:frames.length-withdrawalFrame,latePoses:frames.slice(withdrawalFrame).filter(f=>f.cue||f.scale!==1).length});
   runtime[name]=original;
  }
  const latePoses=withdrawals.reduce((total,item)=>total+item.latePoses,0);
  const noDownloadsOnTurn=downloads===before,lateCannotRevive=cache.playing===null,unknownRejected=!runtime.current.speechMotion.accepts({...track,cues:[{cue:'unknown'}]});runtime.dispose();output.close();return {played,beforeStart,openFrames,restFrames,answerFrames,ordinary,afterStop,latePoses,withdrawals,noDownloadsOnTurn,lateCannotRevive,unknownRejected,failedReplacementRetainsModel,cancellationRetainsModel,errors:[]};
 });
 assert.equal(result.played,true);assert.equal(result.beforeStart.playing,false);assert.ok(result.openFrames.length&&result.restFrames.length&&result.answerFrames.length);
 for(const f of result.openFrames){assert.ok(f.scale>=1&&f.scale<6);assert.ok(f.sample.sampleOffset<28800);assert.equal(f.sample.clock,'AudioContext.currentTime');}
 assert.ok(result.openFrames.some(f=>f.scale>1));assert.equal(result.restFrames.at(-1).scale,1);
 assert.ok(result.answerFrames.every(f=>f.scale>1&&f.scale<6),'ordinary audio retakes the mouth on its first rendered frame');
 assert.deepEqual(result.withdrawals.map(item=>item.name),['onState','followMotionAnchor']);
 assert.ok(result.withdrawals.every(item=>item.frames>=3));
 assert.equal(result.latePoses,0,'the renderer must recheck ownership at the moment it applies a pose');
 assert.ok(result.ordinary.length>1);
 for(const {sample:s,cue} of result.ordinary){
  assert.equal(cue,s.sampleOffset<38400?'A':'X');assert.equal(s.clock,webSpeechClock);
 }
 assert.ok(result.afterStop.every(f=>!f.sample.playing&&f.scale===1&&!f.cue),'Stop leaves zero retired poses');
 const offsets=result.ordinary.map(f=>f.errorMs);
 assert.ok(offsets.every(Number.isFinite));
 const tolerance=result.ordinary[0].sample.timing.toleranceMs;
 const drift=offsets.map(v=>v-offsets[0]);
 t.diagnostic(JSON.stringify({measurement:'Web Audio sample to render submission, synthetic cue source',
  ordinaryFrames:offsets.length,retiredFrames:result.afterStop.length,retiredApplications:result.latePoses,withdrawals:result.withdrawals,
  declaredToleranceMs:tolerance,firstOffsetMs:offsets[0],maxAbsoluteOffsetMs:Math.max(...offsets.map(Math.abs)),
  maxAbsoluteDriftMs:Math.max(...drift.map(Math.abs)),outsideTolerance:offsets.filter((v,i)=>Math.abs(v)>tolerance||Math.abs(drift[i])>tolerance).length,
  physicalOutput:false}));
 assert.equal(result.noDownloadsOnTurn,true);assert.equal(result.lateCannotRevive,true);assert.equal(result.unknownRejected,true);assert.equal(result.failedReplacementRetainsModel,true);assert.equal(result.cancellationRetainsModel,true);assert.deepEqual(errors,[]);
});

test('only the host-selected render clock drives timed poses on web and native',()=>{
 for(const clock of [webSpeechClock,nativeSpeechClock]){
  const f=fixture(),read=(offset,extra={})=>sample(offset,'A',{clock,...extra});
  assert.equal(f.motion.apply(read(0),1,undefined,clock),true);f.motion.beginFrame();assert.equal(f.motion.apply(read(960),1,undefined,clock),true);assert.equal(f.mouth.position.y,-.5);
  for(const bad of [read(1920,{clock:clock===webSpeechClock?nativeSpeechClock:webSpeechClock}),read(1920,{clock:'dataPlayedBack callbacks'}),read(1920,{clock:'request-start'}),read(-1),read(.5),read(Number.MAX_SAFE_INTEGER+1),read(1920,{trace:''}),read(1920,{segmentId:''}),read(1920,{cueSet:'other'}),read(1920,{viseme:'unknown'})]){f.motion.beginFrame();assert.equal(f.motion.apply(bad,1,undefined,clock),false);assert.equal(f.mouth.position.y,0);assert.equal(f.motion.scope,null);}
  f.motion.beginFrame();assert.equal(f.motion.apply(read(0),1,undefined,clock),true);f.motion.beginFrame();f.motion.apply(read(1920),1,undefined,clock);assert.equal(f.mouth.position.y,-1);
  f.motion.beginFrame();f.motion.apply(read(480),1,undefined,clock);assert.equal(f.mouth.position.y,0,'rewind cannot reuse prior transition');f.motion.beginFrame();f.motion.apply(read(2400),1,undefined,clock);assert.equal(f.mouth.position.y,-1);
  f.motion.beginFrame();f.motion.apply(read(0,{segmentId:'new-segment'}),1,undefined,clock);assert.equal(f.mouth.position.y,0);f.motion.beginFrame();f.motion.apply(read(1920,{segmentId:'new-segment'}),1,undefined,clock);assert.equal(f.mouth.position.y,-1);f.motion.beginFrame();f.motion.apply(read(0,{trace:'new-turn'}),1,undefined,clock);assert.equal(f.mouth.position.y,0);
  f.motion.reset();assert.equal(f.motion.apply(read(0,{clock:'arbitrary'}),1,undefined,'arbitrary'),false);
 }
 const browser=fixture(0);assert.equal(browser.motion.apply(sample(0,'A',{clock:nativeSpeechClock})),false,'web host does not accept native timing by default');
});

for (const rate of [16000,24000,48000]){
 test('pose interpolation uses segment samples at '+rate+' Hz and never exceeds 100 ms',()=>{
  const f=fixture(.04), apply=(at,cue='A',settings)=>{f.motion.beginFrame();assert.equal(f.motion.apply(sample(at,cue,{sampleRateHz:rate}),1,settings),true);return f.mouth.position.y;};
  assert.equal(apply(0),0);assert.equal(apply(rate*.02),-.5);assert.equal(apply(rate*.04),-1);
  const slow={attackMs:250,releaseMs:500};
  assert.equal(apply(rate*.05,'X',slow),-1);
  assert.equal(apply(rate*.10,'X',slow),-.5);
  assert.equal(apply(rate*.15,'X',slow),0);
  assert.equal(apply(rate*.16,'A',slow),0);
  assert.equal(apply(rate*.26,'A',slow),-1);
  f.motion.reset();assert.equal(f.mouth.position.y,0);
 });
}
test('retired playback epochs cannot move a replacement and an invalid rate never starts the overlay',()=>{
 const f=fixture(.04);
 for(const rate of [0,1000,44100,48000.01,NaN]){
  f.motion.beginFrame();assert.equal(f.motion.apply(sample(480,'A',{sampleRateHz:rate})),false);
 }
 const play=(offset,epoch,extra={})=>{f.motion.beginFrame();return f.motion.apply(sample(offset,'A',{playbackEpoch:epoch,sampleRateHz:24000,outputOwner:'test-owner',...extra}));};
 assert.ok(play(0,1));assert.ok(play(960,1));assert.equal(f.mouth.position.y,-1);
 assert.ok(play(2400,2));assert.equal(f.mouth.position.y,0,'buffer restart rebases the transition');
 assert.equal(play(2900,1),false);
 assert.equal(f.mouth.position.y,0,'a retired callback cannot reopen the mouth');
 assert.ok(play(3360,2));assert.equal(f.mouth.position.y,-1);
 f.motion.beginFrame();assert.equal(f.motion.apply(sample(3420,'A',{muted:true})),false);
 assert.equal(f.mouth.position.y,0);
});
