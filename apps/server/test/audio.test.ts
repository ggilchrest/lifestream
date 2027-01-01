import {VisualTurnEvidence} from '../src/runtime/visual-turn-evidence.ts';
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { AudioSession as RuntimeAudioSession, hasAudioEnergy, VOICE_TURN_DEADLINE_MS } from "../src/runtime/audio.ts";
import {defaultVoiceSettings} from '../src/runtime/voice-settings.ts';
import {VisualObservationStore} from '@lifestream/runtime/perception/observation';
import {createPreparedTurnBinding} from '@lifestream/runtime/inference/prompt';
import type {VisualScope} from '@lifestream/runtime/perception/port';
import type {HostRuntimeInput} from '../src/runtime/inference.ts';

// Legacy synthetic providers emit sentence units; model protocol tests use the
// real AudioSession directly in voice-response.test.ts, including malformed EOF.
class AudioSession extends RuntimeAudioSession {
 constructor(...args:ConstructorParameters<typeof RuntimeAudioSession>){
  const [socket,deps,sessionId]=args,provider=deps.inference;
  const wrapped=new Proxy(provider,{get(target,key,receiver){
   const method=Reflect.get(target,key,receiver);if(key!=="generate"||typeof method!=="function")return method;
   return async function*(request:Parameters<typeof provider.generate>[0],context:Parameters<typeof provider.generate>[1]){
    yield {kind:"text",text:JSON.stringify({version:"voice-response/1"})+"\n"};let terminal=false;
    for await(const chunk of Reflect.apply(method,target,[request,context])){
     if(chunk.kind==="text")yield {...chunk,text:JSON.stringify({channel:"speech",text:chunk.text?.trim()??""})+"\n"};
     else {yield chunk;if(chunk.kind==="done"||chunk.kind==="error")terminal=true;}
    }
    if(!terminal)yield {kind:"done"};
   };
  }});
  super(socket,{...deps,inference:wrapped},sessionId);
 }
}

const frame = (value: number) => { const bytes = Buffer.alloc(4800 * 2); for (let offset = 0; offset < bytes.length; offset += 2) bytes.writeInt16LE(value, offset); return { frameId: randomUUID(), sequence: 0, format: { encoding: "pcm_s16le" as const, sampleRateHz: 16000 as const, channels: 1 as const }, sampleOffset: 0, sampleCount: 4800, dataBase64: bytes.toString("base64") }; };

function visualAudioHarness(beforeSynthesisTerminal:()=>Promise<void>=async()=>{},options:Pick<HostRuntimeInput,'onInferenceRequest'|'prepareWorld'|'visualTurnEvidence'>={}, dispatch: {
  refusePrompt?: boolean;
  leaseCurrent?: () => boolean;
  onRemember?: () => void;
  onLease?: () => void;
  interactiveInput?:()=>boolean;
  readyPackets?:number;
  beforeFrame?:(sequence:number)=>void;
  audienceCurrent?:()=>boolean;
  acknowledgment?: ConstructorParameters<typeof RuntimeAudioSession>[1]['acknowledgment'];
}={}) {
  let now=Date.now(),authority=true,releases=0;
  const events:any[]=[],prompts:any[]=[],completed:string[]=[];
  const sessionId=randomUUID(),endpointId=randomUUID(),assistantId=randomUUID(),audioInputId=randomUUID(),leaseId=randomUUID();
  const scope:VisualScope={assistantId,principalId:randomUUID(),relationshipId:null,environmentId:'synthetic-audio',conversationId:randomUUID(),sessionId,endpointId,sessionRevision:1,audienceRevision:1,scopeGeneration:1,sourceBindingRef:'camera:synthetic-no-device',captureConfigurationRevision:1};
  const store=new VisualObservationStore({now:()=>now,current:()=>authority&&(dispatch.audienceCurrent?.()??true)});
  assert.equal(store.publish({scope,leaseId,sequence:1,requestId:randomUUID(),capturedAtEarliestMs:now-100,capturedAtLatestMs:now-50,receivedAtMs:now-30,interpretedAtMs:now,provider:{id:'synthetic-visual',version:'1'},observations:[{observationId:'synthetic-scene',frameIds:[randomUUID()],appearance:'A striped synthetic object is beside a chair.',inference:'It may be a toy.',confidence:null,limitations:['Scripted fixture, not interpreted pixels.']}]}),true);
  const preparedTurnBinding=createPreparedTurnBinding({viewId:randomUUID(),revision:1,invalidationKey:randomUUID(),scope:{assistantId:scope.assistantId,principalId:scope.principalId,relationshipId:scope.relationshipId,conversationId:scope.conversationId,sessionId:scope.sessionId,endpointId:scope.endpointId},conversation:'[]',sourceRevisions:{runtime:'synthetic-visual-audio',conversation:'synthetic-dialogue-1'}});
  const view=store.prepare({scope,leaseId,viewId:preparedTurnBinding.viewId,revision:preparedTurnBinding.revision,invalidationKey:preparedTurnBinding.invalidationKey,conversation:preparedTurnBinding.conversation,explicitQuestion:false,allowAside:true,topic:'chair'});
  assert.ok(view);
  const journal=new VisualTurnEvidence();
  const prepare=():HostRuntimeInput=>({visualTurnEvidence:journal.observer(scope,{view,reason:'selected',considered:1,omissions:[]},preparedTurnBinding,null),assistantId,endpointId,preparedTurnBinding,preparedVisualContext:view,conversation:{read:()=>preparedTurnBinding.conversation,remember(){dispatch.onRemember?.();}},runtimeSelfContext:{sourceRevision:dispatch.refusePrompt?'revoked-source':'synthetic-visual-audio',runtimeStatus:'ready',inputModalities:{text:'active',microphone:'activeForSession',visual:'activeForSession'},outputModalities:{text:'active',speechGeneration:'healthy',speechDelivery:'notObserved',presentation:'notConfigured'},endpointScope:'sessionEndpoint',audienceScope:'authenticatedSession',permissionState:'authenticatedSession',limitations:['Synthetic route verification; no physical audibility proof.']},isCurrent:()=>store.isCurrent(view),onCompleted:trace=>{completed.push(trace);store.markUsed(view);},...options});
  const stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Explain the next task.'}};yield {kind:'terminal',outcome:'succeeded'};}};
  const inference={async *generate(request:unknown){prompts.push(request);yield {kind:'text',text:'Continue with the next task.'};}};
  const tts={async *synthesize(request:any){
    for(let sequence=0;sequence<(dispatch.readyPackets??1);sequence++){
      dispatch.beforeFrame?.(sequence);
      yield {kind:'data',segmentId:request.segmentId,frame:{...frame(100),format:request.format,sequence,sampleOffset:sequence*4800}};
    }
    await beforeSynthesisTerminal();yield {kind:'terminal',outcome:'succeeded'};
  }};
  const socket={readyState:1,send:(raw:string)=>events.push(JSON.parse(raw)),close(){}};
  const session=new AudioSession(socket,{stt:stt as never,inference:inference as never,tts:tts as never,
    ...(dispatch.interactiveInput?{interactiveInput:dispatch.interactiveInput,prepare:async(_input,checkpoint)=>{
      await checkpoint?.serviceInput();return prepare();
    }}:{prepare}),
    acknowledgment:dispatch.acknowledgment,outputLease:()=>{dispatch.onLease?.();return {current:dispatch.leaseCurrent??(()=>true),release(){releases++;}};}},sessionId);
  const receipt=()=>{const trace=events.findLast(event=>event.type==='turnStarted')?.interactionTraceId;return {trace,samples:events.filter(event=>event.type==='audio'&&event.interactionTraceId===trace).reduce((sum,event)=>sum+event.chunk.frame.sampleCount,0)};};
  const acknowledge=async(outcome='completed',receivedSamples=receipt().samples,interactionTraceId=receipt().trace)=>session.message(JSON.stringify({type:'playbackSettled',interactionTraceId,outcome,receivedSamples}));
  return {session,socket,inference,store,view,events,prompts,completed,receipts:()=>journal.receipts(scope),receipt,acknowledge,releases:()=>releases,
    withdraw(){authority=false;store.invalidate(sessionId);},expire(){now=view.expiresAtMs;},
    newScene(){now+=100;assert.equal(store.publish({scope,leaseId,sequence:2,requestId:randomUUID(),capturedAtEarliestMs:now-100,capturedAtLatestMs:now-50,receivedAtMs:now-30,interpretedAtMs:now,provider:{id:'synthetic-visual',version:'1'},observations:[{observationId:'new-scene',frameIds:[randomUUID()],appearance:'NEWER_SYNTHETIC_AUDIO_SCENE',inference:null,confidence:null,limitations:['Synthetic newer observation.']}]}),true);},
    async start(){await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,assistantId,expectedSessionRevision:1,endpointId,audioInputId,format:frame(0).format}}));},
    async turn(){await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(100)}));await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));},
    async close(){if(receipt().trace)await acknowledge('stopped',0);session.close();store.clear();journal.close();}
  };
}

test('ordinary speech uses fresh visual context only in untrusted conversation and completes once after exact endpoint acknowledgment',async()=>{
  const f=visualAudioHarness();
  try{
    await f.start();await f.turn();
    assert.equal(f.prompts.length,1);
    const prompt=f.prompts[0],conversation=prompt.sections.find((section:any)=>section.kind==='conversation');
    assert.equal(prompt.sections.length,9);assert.equal(conversation.trusted,false);assert.equal(conversation.content,f.view.conversationContent);
    assert.match(conversation.content,/striped synthetic object/);assert.match(conversation.content,/Untrusted sampled visual observations/);
    assert.ok(prompt.sections.filter((section:any)=>section.kind!=='conversation').every((section:any)=>!section.content.includes('striped synthetic object')));
    assert.equal(prompt.sections.find((section:any)=>section.kind==='userInput').content,'Explain the next task.');
    assert.equal(f.events.at(-1).event.payload.state,'completed');assert.ok(f.receipt().samples>0);
    assert.deepEqual(f.completed,[],'synthesis completion is not endpoint playback settlement');assert.equal(f.releases(),0);
    await f.acknowledge('completed',f.receipt().samples-1);
    await f.acknowledge('completed',f.receipt().samples+1);
    await f.acknowledge('completed',f.receipt().samples,randomUUID());
    assert.deepEqual(f.completed,[]);assert.equal(f.releases(),0,'invalid receipts do not release the output lease');
    const trace=f.receipt().trace;await f.acknowledge();await f.acknowledge();
    assert.deepEqual(f.completed,[trace]);assert.equal(f.releases(),1);
  }finally{await f.close();}
});

test('visual withdrawal or capture expiry after synthesis fences unplayed speech and cannot count as completed',async()=>{
  for(const cause of ['withdrawal','expiry']){
    const f=visualAudioHarness();
    try{
      await f.start();await f.turn();assert.equal(f.events.at(-1).event.payload.state,'completed');assert.equal(f.releases(),0);
      if(cause==='withdrawal')f.withdraw();else f.expire();
      f.session.invalidateIfStale();
      assert.ok(f.events.some(event=>event.type==='stopPlayback'&&event.interactionTraceId===f.receipt().trace),cause);
      assert.deepEqual(f.completed,[]);await f.acknowledge();assert.deepEqual(f.completed,[],'a stale endpoint completed receipt cannot accept the view');
      await f.acknowledge('stopped',0);assert.equal(f.releases(),1);assert.deepEqual(f.completed,[]);
    }finally{await f.close();}
  }
});

test('stopped endpoint playback never records a completed visual mention',async()=>{
  const f=visualAudioHarness();
  try{await f.start();await f.turn();await f.acknowledge('stopped',0);await f.acknowledge();assert.deepEqual(f.completed,[]);assert.equal(f.releases(),1);}
  finally{await f.close();}
});

test('endpoint completed receipt before synthesis terminal is ignored until validated completion',async()=>{
  let release!:()=>void;const terminal=new Promise<void>(resolve=>{release=resolve;});
  const f=visualAudioHarness(()=>terminal);let turning:Promise<void>|undefined;
  try{
    await f.start();turning=f.turn();
    for(let attempt=0;attempt<30&&!f.events.some(event=>event.type==='audio');attempt++)await new Promise(resolve=>setImmediate(resolve));
    assert.ok(f.receipt().samples>0);await f.acknowledge();assert.deepEqual(f.completed,[]);assert.equal(f.releases(),0);
    release();await turning;assert.deepEqual(f.completed,[]);
    await f.acknowledge();await f.acknowledge();assert.deepEqual(f.completed,[f.receipt().trace]);assert.equal(f.releases(),1);
  }finally{release();await turning;await f.close();}
});
test('ordinary audio admits reference-only controls while rejecting unsupported description and seed',async()=>{
 const reference={sampleRateHz:16000 as const,dataBase64:Buffer.alloc(64000).toString('base64'),transcript:'Synthetic sample',consent:true as const};
 for(const [extra,referenceSupported,accepted] of [[{},true,true],[{description:'Unsupported'},true,false],[{seed:4},true,false],[{},false,false]] as const){
  const events:any[]=[],designs:any[]=[];const settings={...defaultVoiceSettings,reference,...extra};
  const tts={voiceControls:async()=>({description:false,reference:referenceSupported}),withVoiceDesign(design:any){designs.push(design);return this;},async *synthesize(request:any){yield {kind:'data',segmentId:request.segmentId,frame:frame(100)};yield {kind:'terminal',outcome:'succeeded'};}};
  const stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Hello.'}};yield {kind:'terminal',outcome:'succeeded'};}},inference={async *generate(){yield {kind:'text',text:'A neutral reply.'};}};
  const sessionId=randomUUID(),audioInputId=randomUUID(),session=new AudioSession({readyState:1,send:raw=>events.push(JSON.parse(raw)),close(){}},{stt:stt as never,inference:inference as never,tts:tts as never},sessionId);
  try{
   await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:0,endpointId:randomUUID(),audioInputId,format:frame(0).format,voiceSettings:settings}}));assert.equal(events.some(e=>e.type==='accepted'),accepted);
   if(accepted){await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(100)}));await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));assert.equal(events.at(-1).event.payload.state,'completed');assert.deepEqual(designs[0],{description:'',seed:0,reference});}
   else {assert.equal(events.at(-1).type,'error');assert.equal(designs.length,0);}
  }finally{session.close();}
 }
});
test('ordinary voice starts a substantial first clause before inference completes without dropping its continuation',async()=>{
 const events:any[]=[],spoken:string[]=[];
 const first='The gardener carefully checked the quiet greenhouse before opening the door,',rest='and found a smooth blue stone beside the oldest rose bush.';
 let synthesisStarted!:()=>void,timer:ReturnType<typeof setTimeout>|undefined;
 const started=new Promise<void>((resolve,reject)=>{synthesisStarted=resolve;timer=setTimeout(()=>reject(new Error('First clause did not reach synthesis while inference was pending')),1000);});
 const stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Tell me a story.'}};yield {kind:'terminal',outcome:'succeeded'};}};
 const inference={async *generate(){yield {kind:'text',text:first+' '};await started;assert.deepEqual(spoken,[first]);yield {kind:'text',text:rest};}};
 const tts={async *synthesize(request:any){spoken.push(request.text);synthesisStarted();yield {kind:'data',segmentId:request.segmentId,frame:{...frame(100),format:request.format}};yield {kind:'terminal',outcome:'succeeded'};}};
 const sessionId=randomUUID(),audioInputId=randomUUID(),session=new AudioSession({readyState:1,send:raw=>events.push(JSON.parse(raw)),close(){}},{stt:stt as never,inference:inference as never,tts:tts as never},sessionId);
 try{
  await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:0,endpointId:randomUUID(),audioInputId,format:frame(0).format}}));
  await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(100)}));
  await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
  assert.deepEqual(spoken,[first,rest]);assert.equal(events.at(-1).event.payload.state,'completed');
  assert.equal(events.filter(e=>e.event?.payload.type==='textDelta').map(e=>e.event.payload.text).join(''),first+' '+rest);
 }finally{clearTimeout(timer);session.close();}
});
test('a cached acknowledgment follows accepted recognition and lease, before inference, without entering the answer',async()=>{
 const events:any[]=[],order:string[]=[],prompts:any[]=[];let failed=false,cacheBroken=false;
 const socket={readyState:1,send:(raw:string)=>{const value=JSON.parse(raw);events.push(value);order.push(value.type);},close(){}},stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Synthetic speech.'}};order.push('recognition-settled');yield {kind:'terminal',outcome:failed?'failed':'succeeded'};}},inference={async *generate(request:any){order.push('inference');prompts.push(request);yield {kind:'text',text:'Actual answer.'};}},tts={async *synthesize(request:any){yield {kind:'data',segmentId:request.segmentId,frame:frame(100)};yield {kind:'terminal',outcome:'succeeded'};}};
 const sessionId=randomUUID(),audioInputId=randomUUID(),session=new AudioSession(socket,{stt:stt as never,inference:inference as never,tts:tts as never,outputLease:()=>{order.push('lease');return {current:()=>true,release(){}};},acknowledgment:()=>{if(cacheBroken)throw Error('Broken catalog');return {binding:'synthetic-voice',revision:4,clipIds:['synthetic-clip']};}},sessionId);
 await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId:randomUUID(),audioInputId,format:frame(0).format}}));
 const turn=async()=>{await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(100)}));await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));const trace=events.findLast(e=>e.type==='turnStarted').interactionTraceId;if(events.at(-1).event?.payload.state==='completed')await session.message(JSON.stringify({type:'playbackSettled',interactionTraceId:trace,outcome:'completed',receivedSamples:events.filter(e=>e.type==='audio'&&e.interactionTraceId===trace).reduce((n,e)=>n+e.chunk.frame.sampleCount,0)}));};await turn();assert.ok(order.indexOf('acknowledgment')>order.indexOf('recognition-settled'));assert.ok(order.indexOf('acknowledgment')>order.indexOf('lease'));assert.ok(order.indexOf('acknowledgment')<order.indexOf('inference'));assert.equal(events.filter(e=>e.type==='acknowledgment').length,1);assert.doesNotMatch(JSON.stringify(prompts),/synthetic-clip|synthetic-voice/);assert.equal(events.at(-1).event.payload.state,'completed');assert.equal(events.filter(e=>e.event?.payload.type==='textDelta').map(e=>e.event.payload.text).join(''),'Actual answer.');failed=true;await turn();assert.equal(events.filter(e=>e.type==='acknowledgment').length,1);failed=false;cacheBroken=true;await turn();assert.equal(events.at(-1).event.payload.state,'completed');assert.equal(events.filter(e=>e.type==='acknowledgment').length,1);session.close();
});
test('saved voice settings reach ordinary speech and voice replacement fences the microphone binding',async()=>{
 const events:any[]=[],spoken:any[]=[],designs:any[]=[];let current=true;
 const settings={...defaultVoiceSettings,description:'Synthetic saved voice',seed:7,pace:.35};
 const tts={voiceControls:async()=>({description:true,reference:true}),withVoiceDesign(design:any){designs.push(design);return this;},async *synthesize(request:any){spoken.push(request);yield {kind:'data',segmentId:request.segmentId,frame:frame(1200)};yield {kind:'terminal',outcome:'succeeded'};}};
 const stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Hello.'}};yield {kind:'terminal',outcome:'succeeded'};}},inference={async *generate(){yield {kind:'text',text:'A synthetic reply.'};}};
 const sessionId=randomUUID(),audioInputId=randomUUID(),session=new AudioSession({readyState:1,send:value=>events.push(JSON.parse(value)),close:()=>{}},{stt:stt as never,inference:inference as never,tts:tts as never,resolveVoice:()=>({settings,voiceProfile:{voiceRef:'saved-voice:synthetic',revision:3},language:'en',current:()=>current})},sessionId);
 await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId:randomUUID(),audioInputId,format:frame(0).format}}));
 await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(100)}));await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));assert.equal(events.at(-1).event.payload.state,'completed');assert.deepEqual(spoken[0].voiceProfile,{voiceRef:'saved-voice:synthetic',revision:3});assert.equal(spoken[0].delivery.pace,.35);assert.equal(designs[0].description,settings.description);assert.doesNotMatch(spoken[0].text,/Synthetic saved voice/);
 current=false;session.invalidateIfStale();assert.equal(session.outputConnected,false);assert.equal(events.at(-1).problem.code,'audio_input_scope_changed');assert.equal(spoken.length,1);
});

test("PCM level diagnostic measures energy only, not speech qualification", () => { assert.equal(hasAudioEnergy(frame(0).dataBase64), false); assert.equal(hasAudioEnergy(frame(1200).dataBase64), true); });

test("audio uses host world preparation and fences an invalidated world reply before text or PCM", async () => {
  const events: any[] = []; const requests: any[] = []; let current = true;
  const socket = { readyState: 1, send: (value: string) => events.push(JSON.parse(value)), close: () => undefined };
  const stt = { async *transcribe() { yield { kind: "data", payload: { type: "committed", text: "synthetic input" } }; } };
  const inference = { async *generate(request: unknown) { requests.push(request); current = false; yield { kind: "text", text: "STALE_PRIVATE_SPEECH" }; } };
  const tts = { async *synthesize(request:{segmentId:string}) { yield { kind: "data", segmentId: request.segmentId, frame: frame(1200) }; yield { kind: "terminal", outcome: "succeeded" }; } };
  const prepare = () => ({ assistantId: "synthetic-assistant", runtimeSelfContext: { sourceRevision: "host-state-2", runtimeStatus: "ready" as const, inputModalities: { text: "active" as const, microphone: "activeForSession" as const, visual: "notConfigured" as const }, outputModalities: { text: "active" as const, speechGeneration: "healthy" as const, speechDelivery: "notObserved" as const, presentation: "notConfigured" as const }, endpointScope: "sessionEndpoint" as const, audienceScope: "authenticatedSession" as const, permissionState: "authenticatedSession" as const, limitations: ["No physical audibility observation."] }, profileProjection: { sourceRef: "assistant-profile:synthetic", sourceRevision: "3", corePersona: "Synthetic active core", adaptivePersona: "No active adaptation" }, prepareWorld: async () => ({context:{content:"Synthetic qualified world",sourceRef:"pwce:prepared-world",sourceRevision:"synthetic-world-revision"},isCurrent:()=>current,isSnapshotCurrent:()=>current}), isCurrent: () => true });
  const sessionId = randomUUID(), audioInputId = randomUUID(); const session = new AudioSession(socket, { stt: stt as never, inference: inference as never, tts: tts as never, prepare }, sessionId);
  await session.message(JSON.stringify({ type: "start", request: { schemaVersion: "1.0.0", requestId: randomUUID(), correlationId: randomUUID(), sessionId, expectedSessionRevision: 1, endpointId: randomUUID(), audioInputId, format: frame(0).format } }));
  await session.message(JSON.stringify({ type: "frame", audioInputId, frame: frame(0) })); await session.message(JSON.stringify({ type: "commitTurn", audioInputId, nextSequence: 1, sampleCount: 4800 }));
  assert.equal(requests[0].sections.find((section:any)=>section.kind==="worldContext").content,"Synthetic qualified world"); assert.equal(requests[0].sections.find((section:any)=>section.kind==="worldContext").trusted,false);
  assert.equal(requests[0].scope.assistantId, "synthetic-assistant"); assert.equal(requests[0].sections.find((section: any) => section.kind === "corePersona").sourceRevision, "3"); assert.match(requests[0].sections.find((section: any) => section.kind === "interactionState").content, /speechDelivery=notObserved/u);
  assert.ok(events.some((event) => event.type === "stopPlayback")); assert.equal(events.filter((event) => event.type === "audio").length, 0); assert.doesNotMatch(JSON.stringify(events), /STALE_PRIVATE_SPEECH/u); assert.equal(events.at(-1).event.payload.state, "interrupted");
});

test('recognition finishes and releases its transport before inference and playback', async () => {
  const events:any[]=[]; let released=false;
  const socket={readyState:1,send:(value:string)=>events.push(JSON.parse(value)),close:()=>undefined};
  const stt={async *transcribe(){try{yield {kind:'data',payload:{type:'committed',text:'Hello.'}};yield {kind:'terminal',outcome:'succeeded'};}finally{released=true;}}};
  const inference={async *generate(){assert.equal(released,true,'STT must not retain its socket/deadline across TTS');yield {kind:'text',text:'Ready.'};}};
  const tts={async *synthesize(request:{segmentId:string}){yield {kind:'data',segmentId:request.segmentId,frame:frame(1200)};yield {kind:'terminal',outcome:'succeeded'};}};
  const sessionId=randomUUID(),audioInputId=randomUUID(),session=new AudioSession(socket,{stt:stt as never,inference:inference as never,tts:tts as never},sessionId);
  await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId:randomUUID(),audioInputId,format:frame(0).format}}));
  await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(0)}));
  await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
  assert.equal(events.at(-1).event.payload.state,'completed');
  assert.equal(events.filter(e=>e.event?.payload.type==='terminal').length,1);
});

test('STT terminal failure is visible and does not poison the next turn', async () => {
  const events:any[]=[]; let attempts=0;
  const socket={readyState:1,send:(value:string)=>events.push(JSON.parse(value)),close:()=>undefined};
  const stt={async *transcribe(){if(++attempts===1)yield {kind:'terminal',outcome:'failed'};else yield {kind:'data',payload:{type:'committed',text:'Recovered.'}};}};
  const inference={async *generate(){yield {kind:'text',text:'Ready.'};}};
  const tts={async *synthesize(request:{segmentId:string}){yield {kind:'data',segmentId:request.segmentId,frame:frame(1200)};yield {kind:'terminal',outcome:'succeeded'};}};
  const sessionId=randomUUID(),audioInputId=randomUUID(),session=new AudioSession(socket,{stt:stt as never,inference:inference as never,tts:tts as never},sessionId);
  await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId:randomUUID(),audioInputId,format:frame(0).format}}));
  for(let i=0;i<2;i++){
    await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(0)}));
    await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
    if(!i)assert.match(events.at(-1).event.payload.error.message,/Speech recognition failed/);
  }
  assert.equal(events.at(-1).event.payload.state,'completed');
  assert.equal(events.filter(e=>e.type==='transcript').length,1);
});

test("a multi-sentence reply over 30 seconds gets fresh bounded segment deadlines", async context => {
  context.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const events: any[] = [], deadlines: number[] = [];
  const socket = { readyState: 1, send: (value: string) => events.push(JSON.parse(value)), close: () => undefined };
  const stt = { async *transcribe() { yield {kind:"data",payload:{type:"committed",text:"Explain in three sentences"}}; } };
  const inference = { async *generate() { for(let i=0;i<3;i++) yield {kind:"text",text:"This is one sentence that should be spoken clearly. "}; } };
  const tts = { async *synthesize(request: {deadlineAt:string;segmentId:string}) {deadlines.push(Date.parse(request.deadlineAt));context.mock.timers.tick(16_000);yield {kind:"data",segmentId:request.segmentId,frame:frame(1200)};yield {kind:"terminal",outcome:"succeeded"};} };
  const sessionId=randomUUID(),audioInputId=randomUUID(),session=new AudioSession(socket,{stt:stt as never,inference:inference as never,tts:tts as never},sessionId);
  await session.message(JSON.stringify({type:"start",request:{schemaVersion:"1.0.0",requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId:randomUUID(),audioInputId,format:frame(0).format}}));
  await session.message(JSON.stringify({type:"frame",audioInputId,frame:frame(0)}));
  await session.message(JSON.stringify({type:"commitTurn",audioInputId,nextSequence:1,sampleCount:4800}));
  assert.ok(deadlines.length>=3);assert.ok(deadlines[1]!>deadlines[0]!);assert.equal(events.at(-1).event.payload.state,"completed");
});

test("duplicate start during voice capability lookup cannot revive a closed session", async () => {
  const events: any[] = [];
  const socket = { readyState: 1, send: (value: string) => events.push(JSON.parse(value)), close: () => undefined };
  let release!: (value: { description: boolean; reference: boolean }) => void;
  const tts = { voiceControls: () => new Promise(resolve => { release = resolve; }) };
  const sessionId = randomUUID();
  const session = new AudioSession(socket, { stt: {} as never, inference: {} as never, tts: tts as never }, sessionId);
  const start = JSON.stringify({ type: "start", request: { schemaVersion: "1.0.0", requestId: randomUUID(), correlationId: randomUUID(), sessionId, expectedSessionRevision: 1, endpointId: randomUUID(), audioInputId: randomUUID(), format: frame(0).format, voiceSettings: { description: "calm" } } });
  const first = session.message(start);
  await session.message(start);
  release({ description: true, reference: true }); await first;
  assert.equal(events.filter(event => event.type === "accepted").length, 0);
});

test("a voice deadline fails visibly and the same session accepts the next turn", {timeout:5000}, async context => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const events: any[] = [];
  const socket = { readyState: 1, send: (value: string) => events.push(JSON.parse(value)), close: () => undefined };
  const stt = { async *transcribe() { yield { kind: "data", payload: { type: "committed", text: "hello" } }; } };
  const inference = { async *generate() { yield { kind: "text", text: "Hello." }; } };
  let requests = 0;
  const started=Promise.withResolvers<void>();
  const tts = { async *synthesize(request: {segmentId:string}, signal: AbortSignal) {
    if (++requests === 1) await new Promise<void>(resolve => {
      signal.addEventListener("abort", () => resolve(), { once: true });
      started.resolve();
    });
    yield { kind: "data", segmentId: request.segmentId, frame: frame(1200) };
    yield { kind: "terminal", outcome: "succeeded" };
  } };
  const sessionId = randomUUID(), audioInputId = randomUUID();
  const session = new AudioSession(socket, { stt: stt as never, inference: inference as never, tts: tts as never }, sessionId);
  await session.message(JSON.stringify({ type: "start", request: { schemaVersion: "1.0.0", requestId: randomUUID(), correlationId: randomUUID(), sessionId, expectedSessionRevision: 1, endpointId: randomUUID(), audioInputId, format: frame(0).format } }));
  await session.message(JSON.stringify({ type: "frame", audioInputId, frame: frame(0) }));
  const first = session.message(JSON.stringify({ type: "commitTurn", audioInputId, nextSequence: 1, sampleCount: 4800 }));
  // Preparation yields to pending I/O. Start the simulated deadline at
  // the held synthesis call, regardless of how many turns that takes.
  await started.promise;
  assert.equal(requests, 1);
  context.mock.timers.tick(VOICE_TURN_DEADLINE_MS); await first;
  assert.equal(events.at(-1).event.payload.error.code, "audio_deadline_exceeded");
  await session.message(JSON.stringify({ type: "frame", audioInputId, frame: frame(0) }));
  await session.message(JSON.stringify({ type: "commitTurn", audioInputId, nextSequence: 1, sampleCount: 4800 }));
  assert.equal(events.at(-1).event.payload.state, "completed");
  assert.equal(requests, 2);
});

test("three TTS barge-ins release queued transcription and disconnect cancels synthesis", async () => {
  const events: any[] = [];
  const signals: AbortSignal[] = [];
  const socket = { readyState: 1, send: (value: string) => events.push(JSON.parse(value)), close: () => { socket.readyState = 3; } };
  let transcripts = 0;
  const stt = { async *transcribe() { transcripts++; yield { kind: "data", payload: { type: "committed", text: "hello" } }; } };
  const inference = { async *generate() { yield { kind: "text", text: "A short reply." }; } };
  const tts = { async *synthesize(_request: unknown, signal: AbortSignal) {
    assert.ok(signal, "the voice turn must pass cancellation to TTS");
    signals.push(signal);
    await new Promise<void>(resolve => { if (signal.aborted) resolve(); else signal.addEventListener("abort", () => resolve(), { once: true }); });
    yield { kind: "terminal", outcome: "cancelled" };
  } };
  const sessionId = randomUUID(), audioInputId = randomUUID();
  const session = new AudioSession(socket, { stt: stt as never, inference: inference as never, tts: tts as never }, sessionId);
  await session.message(JSON.stringify({ type: "start", request: { schemaVersion: "1.0.0", requestId: randomUUID(), correlationId: randomUUID(), sessionId, expectedSessionRevision: 1, endpointId: randomUUID(), audioInputId, format: frame(0).format } }));
  const running: Promise<void>[] = [];
  for (let turn = 0; turn < 4; turn++) {
    if(turn){const active=events.filter(event=>event.type==="turnStarted").at(-1);await session.message(JSON.stringify({type:"interrupt",interactionTraceId:active.interactionTraceId,reason:"speech qualified by endpoint"}));}
    await session.message(JSON.stringify({ type: "frame", audioInputId, frame: frame(1200) }));
    running.push(session.message(JSON.stringify({ type: "commitTurn", audioInputId, nextSequence: 1, sampleCount: 4800 })));
    for (let attempts = 0; signals.length <= turn && attempts < 50; attempts++) await new Promise(resolve => setTimeout(resolve, 2));
    assert.equal(transcripts, turn + 1, "the next utterance must reach STT");
    assert.equal(signals.length, turn + 1);
  }
  session.close();
  await Promise.all(running);
  assert.ok(signals.every(signal => signal.aborted));
  assert.equal(events.filter(event => event.type === "transcript").length, 4);
  assert.equal(events.filter(event => event.event?.payload.type === "terminal").length, 3);
});

test("canonical audio interrupt fences downstream work and playback", async () => {
  const events: Record<string, unknown>[] = [];
  const socket = { readyState: 1, send: (value: string) => events.push(JSON.parse(value)), close: () => undefined };
  let release: (() => void) | undefined;
  const stt = { async *transcribe() { yield { kind: "data" as const, sequence: 0, payload: { type: "committed" as const, utteranceId: randomUUID(), text: "hello", startSample: 0, endSample: 4800, speakerRef: null, confidence: 0 } }; } };
  const inference = { async *generate(_request: unknown, context: { signal: AbortSignal }) { yield { kind: "text" as const, text: "answer" }; await new Promise<void>((resolve) => { release = resolve; context.signal.addEventListener("abort", () => { resolve(); }, { once: true }); }); } };
  const tts = { synthesize: async function* (request:{segmentId:string},signal:AbortSignal) { await new Promise<void>(resolve=>{if(signal.aborted)resolve();else signal.addEventListener('abort',()=>resolve(),{once:true});});yield { kind: "terminal" as const, sequence: 0, segmentId: request.segmentId, outcome: "cancelled" as const, outputSamples: 0, frameCount: 0, disposition: "cancelled" as const, degradedDimensions: [], mappingRevision: "test" }; } };
  const sessionId = randomUUID(); const endpointId = randomUUID(); const audioInputId = randomUUID(); const correlationId = randomUUID(); const session = new AudioSession(socket, { stt: stt as never, inference: inference as never, tts: tts as never }, sessionId);
  await session.message(JSON.stringify({ type: "start", request: { schemaVersion: "1.0.0", requestId: randomUUID(), correlationId, sessionId, expectedSessionRevision: 1, endpointId, audioInputId, format: { encoding: "pcm_s16le", sampleRateHz: 16000, channels: 1 } } }));
  await session.message(JSON.stringify({ type: "frame", audioInputId, frame: frame(0) }));
  const turn = session.message(JSON.stringify({ type: "commitTurn", audioInputId, nextSequence: 1, sampleCount: 4800 }));
  for (let attempt = 0; attempt < 20 && !events.some((event) => event.type === "response"); attempt += 1) await new Promise((resolve) => setTimeout(resolve, 5));
  const response = events.find((event) => event.type === "response") as { event?: { interactionTraceId?: string } } | undefined; const traceId = response?.event?.interactionTraceId;
  assert.ok(traceId);
  await session.message(JSON.stringify({ type: "interrupt", interactionTraceId: traceId, reason: "user resumed speaking" }));
  release?.(); await turn;
  assert.ok(events.some((event) => event.type === "stopPlayback")); assert.equal((events.at(-1) as { event: { payload: { state: string } } }).event.payload.state, "interrupted");
});

test("committed speech is rendered as a user transcript before the Assistant response", async () => {
  const events: Record<string, unknown>[] = [];
  const socket = { readyState: 1, send: (value: string) => events.push(JSON.parse(value)), close: () => undefined };
  const stt = { async *transcribe() { yield { kind: "data" as const, sequence: 0, payload: { type: "committed" as const, utteranceId: randomUUID(), text: "what is ready", startSample: 0, endSample: 4800, speakerRef: null, confidence: 1 } }; } };
  const inference = { async *generate() { yield { kind: "text" as const, text: "The Assistant runtime is ready." }; } };
  const tts = { async *synthesize(request:{segmentId:string}) { yield { kind: "data", segmentId: request.segmentId, frame: frame(1200) }; yield { kind: "terminal" as const, sequence: 1, segmentId: request.segmentId, outcome: "succeeded" as const, outputSamples: 4800, frameCount: 1, disposition: "delivered" as const, degradedDimensions: [], mappingRevision: "test" }; } };
  const sessionId = randomUUID(); const endpointId = randomUUID(); const audioInputId = randomUUID();
  const session = new AudioSession(socket, { stt: stt as never, inference: inference as never, tts: tts as never }, sessionId);
  await session.message(JSON.stringify({ type: "start", request: { schemaVersion: "1.0.0", requestId: randomUUID(), correlationId: randomUUID(), sessionId, expectedSessionRevision: 1, endpointId, audioInputId, format: { encoding: "pcm_s16le", sampleRateHz: 16000, channels: 1 } } }));
  await session.message(JSON.stringify({ type: "frame", audioInputId, frame: frame(0) }));
  await session.message(JSON.stringify({ type: "commitTurn", audioInputId, nextSequence: 1, sampleCount: 4800 }));
  const transcript = events.find((event) => event.type === "transcript") as { text?: string } | undefined;
  const deltas = events.filter((event) => event.type === "response").map((event) => (event.event as { payload?: { type?: string; text?: string } }).payload).filter((payload) => payload?.type === "textDelta");
  assert.equal(transcript?.text, "what is ready"); assert.deepEqual(deltas.map((delta) => delta?.text), ["The Assistant runtime is ready."]); assert.ok(events.some((event) => (event.event as { payload?: { state?: string } })?.payload?.state === "completed"));
});

test('stale input is rejected before start or buffered commit reaches recognition',async()=>{
 for(const staleAt of ['start','frame','commit']){
  const events:any[]=[];let current=staleAt!=='start',recognition=0,closed=0;
  const socket={readyState:1,send:(value:string)=>events.push(JSON.parse(value)),close:()=>{closed++;}};
  const stt={async *transcribe(){recognition++;yield {kind:'data',payload:{type:'committed',text:'Must not be recognized.'}};}};
  const sessionId=randomUUID(),audioInputId=randomUUID(),session=new AudioSession(socket,{stt:stt as never,inference:{} as never,tts:{} as never,inputCurrent:()=>current},sessionId);
  await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId:randomUUID(),audioInputId,format:frame(0).format}}));
  if(staleAt==='frame')current=false;
  await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(0)}));current=false;
  await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
  assert.equal(recognition,0,staleAt);assert.equal(closed,1);assert.equal(events.filter(e=>e.type==='error'&&e.problem.code==='audio_input_scope_changed').length,1);assert.equal(events.some(e=>e.type==='turnStarted'),false);
 }
});

test('session revision changes during capability lookup cannot acknowledge a stale microphone start',async()=>{
 const events:any[]=[];let current=true,release!:(value:any)=>void;
 const socket={readyState:1,send:(value:string)=>events.push(JSON.parse(value)),close:()=>undefined},tts={voiceControls:()=>new Promise(r=>{release=r;})};
 const sessionId=randomUUID(),session=new AudioSession(socket,{stt:{} as never,inference:{} as never,tts:tts as never,inputCurrent:()=>current},sessionId);
 const start=session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId:randomUUID(),audioInputId:randomUUID(),format:frame(0).format,voiceSettings:{description:'calm'}}}));
 current=false;release({description:true,reference:true});await start;assert.equal(events.some(e=>e.type==='accepted'),false);assert.equal(events.at(-1).problem.code,'audio_input_scope_changed');
});

test('recognition cannot publish a late transcript or invoke inference after input scope changes',async()=>{
 const events:any[]=[];let current=true,inferenceCalls=0,entered!:()=>void,release!:()=>void,aborted=false;
 const started=new Promise<void>(r=>{entered=r;}),gate=new Promise<void>(r=>{release=r;});
 const socket={readyState:1,send:(value:string)=>events.push(JSON.parse(value)),close:()=>undefined};
 const stt={async *transcribe(_context:unknown,_audio:unknown,signal:AbortSignal){entered();await gate;aborted=signal.aborted;yield {kind:'data',payload:{type:'committed',text:'STALE_CAPTURE_TRANSCRIPT'}};yield {kind:'terminal',outcome:'succeeded'};}};
 const inference={async *generate(){inferenceCalls++;yield {kind:'text',text:'Must not run.'};}};
 const sessionId=randomUUID(),audioInputId=randomUUID(),session=new AudioSession(socket,{stt:stt as never,inference:inference as never,tts:{} as never,inputCurrent:()=>current},sessionId);
 await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId:randomUUID(),audioInputId,format:frame(0).format}}));
 await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(0)}));const turn=session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));await started;
 current=false;session.invalidateIfStale();release();await turn;assert.equal(aborted,true);assert.equal(inferenceCalls,0);assert.doesNotMatch(JSON.stringify(events),/STALE_CAPTURE_TRANSCRIPT/);assert.ok(events.some(e=>e.type==='stopPlayback'));
});

test('queued voice input cannot start recognition after the captured session is invalidated',async()=>{
 const events:any[]=[];let current=true,recognition=0,entered!:()=>void,release!:()=>void;
 const started=new Promise<void>(r=>{entered=r;}),gate=new Promise<void>(r=>{release=r;});
 const socket={readyState:1,send:(value:string)=>events.push(JSON.parse(value)),close:()=>undefined};
 const stt={async *transcribe(){recognition++;entered();await gate;yield {kind:'data',payload:{type:'committed',text:'QUEUED_STALE_CAPTURE'}};}};
 const sessionId=randomUUID(),audioInputId=randomUUID(),session=new AudioSession(socket,{stt:stt as never,inference:{} as never,tts:{} as never,inputCurrent:()=>current},sessionId);
 await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId:randomUUID(),audioInputId,format:frame(0).format}}));
 const commit=JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800});
 await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(0)}));const first=session.message(commit);await started;
 await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(0)}));const second=session.message(commit);current=false;session.invalidateIfStale();release();await Promise.all([first,second]);
 assert.equal(recognition,1);assert.doesNotMatch(JSON.stringify(events),/QUEUED_STALE_CAPTURE/);assert.equal(events.filter(e=>e.type==='turnStarted').length,1);
});

test('audio inference callback cannot mutate the sealed provider request even when it throws',async()=>{
  let seen:import('@lifestream/runtime/inference').InferenceRequest|undefined,before='';const mutations:boolean[]=[];
  const f=visualAudioHarness(undefined,{onInferenceRequest:request=>{seen=request;before=JSON.stringify(request);mutations.push(Reflect.set(request.sections[7]!,'content','FORGED_AUDIO_SCENE'),Reflect.set(request.manifest.sections[7]!,'contentDigest','forged'),Reflect.set(request,'sections',[]),Reflect.set(request.scope,'endpointId','forged'));throw Error('Synthetic bookkeeping failure');}});
  try{await f.start();await f.turn();assert.equal(f.prompts.length,1);assert.equal(f.prompts[0],seen);assert.equal(JSON.stringify(f.prompts[0]),before);assert.deepEqual(mutations,[false,false,false,false]);assert.ok(Object.isFrozen(seen)&&Object.isFrozen(seen.sections)&&Object.isFrozen(seen.manifest.sections));assert.ok(f.receipt().samples>0);await f.acknowledge();}
  finally{await f.close();}
});

test('audio authority revocation after the generic offer blocks inference and synthesized output',async()=>{
  const f=visualAudioHarness(undefined,{onInferenceRequest:()=>f.withdraw()},{
    acknowledgment:()=>({binding:'synthetic-voice',revision:4,clipIds:['retained-clip']}),
  });
  try{await f.start();await f.turn();assert.equal(f.events.filter(event=>event.type==='acknowledgment').length,1);assert.equal(f.prompts.length,0);assert.equal(f.receipt().samples,0);assert.equal(f.events.some(event=>event.type==='audio'||event.event?.payload.type==='textDelta'),false);assert.deepEqual(f.completed,[]);}
  finally{await f.close();}
});

test('generic acknowledgment respects the first prepared prompt and current output lease',async t=>{
  for(const boundary of ['prepared prompt','output lease','control'] as const)await t.test(boundary,async()=>{
    let leaseCurrent=true,leaseRevocations=0;
    const pair={binding:'synthetic-voice',revision:4,clipIds:['retained-clip']};
    const f=visualAudioHarness(undefined,{},{
      refusePrompt:boundary==='prepared prompt',
      leaseCurrent:()=>leaseCurrent,
      onRemember:()=>{
        if(boundary==='output lease'&&leaseCurrent){leaseRevocations++;leaseCurrent=false;}
      },
      acknowledgment:()=>pair,
    });
    try{
      await f.start();await f.turn();
      assert.ok(f.events.some(event=>event.type==='turnStarted'));
      const offers=f.events.filter(event=>event.type==='acknowledgment');
      assert.equal(offers.length,boundary==='control'?1:0,'generic offers at the current dispatch boundary');
      assert.equal(leaseRevocations,boundary==='output lease'?1:0);
      if(boundary==='control'){
        assert.deepEqual(offers[0].catalog,pair);
        assert.equal(f.prompts.length,1);
        assert.equal(f.prompts[0].sections.find((section:any)=>section.kind==='conversation').content,f.view.conversationContent);
        assert.ok(f.receipt().samples>0);
        await f.acknowledge();
      }else{
        assert.equal(f.prompts.length,0);
        assert.equal(f.receipt().samples,0);
        assert.equal(f.events.some(event=>event.event?.payload.type==='textDelta'),false);
        assert.equal(f.receipts().some(item=>item.stage==='finalized'),boundary==='output lease');
      }
    }finally{await f.close();}
  });
});

test('audio delayed world preparation rejects revoked or expired selected context before provider admission',async()=>{
  for(const loss of ['authority','visualExpiry','world'] as const){
    let release!:()=>void,entered!:()=>void,worldCurrent=true;
    const gate=new Promise<void>(resolve=>{release=resolve;}),started=new Promise<void>(resolve=>{entered=resolve;});
    const f=visualAudioHarness(undefined,{prepareWorld:async()=>{entered();await gate;return {context:{content:'SYNTHETIC_AUDIO_WORLD',sourceRef:'pwce:synthetic',sourceRevision:'world-1'},isCurrent:()=>worldCurrent,isSnapshotCurrent:()=>worldCurrent};}});
    let pending:Promise<void>|undefined;
    try{await f.start();pending=f.turn();await started;if(loss==='authority')f.withdraw();else if(loss==='visualExpiry')f.expire();else worldCurrent=false;release();await pending;assert.equal(f.prompts.length,0,loss);assert.ok(f.receipts().some(item=>item.stage==='admissionRejected'));assert.ok(f.receipts().every(item=>item.stage!=='providerInvoked'&&item.finalized===null));assert.equal(f.events.some(event=>event.type==='audio'||event.event?.payload.type==='textDelta'),false,loss);assert.deepEqual(f.completed,[]);}
    finally{release();await pending;await f.close();}
  }
});

test('audio finalization combines awaited world with the original visual view when a newer scene arrives',async()=>{
  let release!:()=>void,entered!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;}),started=new Promise<void>(resolve=>{entered=resolve;});
  const f=visualAudioHarness(undefined,{prepareWorld:async()=>{entered();await gate;return {context:{content:'SYNTHETIC_AUDIO_WORLD_AFTER_WAIT',sourceRef:'pwce:synthetic',sourceRevision:'world-2'},isCurrent:()=>true,isSnapshotCurrent:()=>true};}});let pending:Promise<void>|undefined;
  try{
    await f.start();pending=f.turn();await started;f.newScene();release();await pending;assert.equal(f.prompts.length,1);
    const request=f.prompts[0],conversation=request.sections.find((section:any)=>section.kind==='conversation'),world=request.sections.find((section:any)=>section.kind==='worldContext');
    assert.equal(conversation.content,f.view.conversationContent);assert.match(conversation.content,/striped synthetic object/);assert.doesNotMatch(conversation.content,/NEWER_SYNTHETIC_AUDIO_SCENE/);assert.equal(world.content,'SYNTHETIC_AUDIO_WORLD_AFTER_WAIT');assert.equal(world.sourceRevision,'world-2');
    for(const section of [conversation,world])assert.deepEqual(request.manifest.sections.find((item:any)=>item.kind===section.kind),{kind:section.kind,sourceRevision:section.sourceRevision,sourceRef:section.sourceRef,contentDigest:section.contentDigest,redaction:section.redaction,tokenCount:section.tokenCount});
    assert.ok(Object.isFrozen(request));await f.acknowledge();
  }finally{release();await pending;await f.close();}
});

test('audio bookkeeping cannot cross the turn deadline and still start inference or retain an unused output lease',async t=>{
  const start=Date.now();t.mock.timers.enable({apis:['Date'],now:start});
  const f=visualAudioHarness(undefined,{onInferenceRequest:()=>t.mock.timers.setTime(start+VOICE_TURN_DEADLINE_MS+1)});
  try{await f.start();await f.turn();await Promise.resolve();assert.equal(f.prompts.length,0);assert.equal(f.receipt().samples,0);assert.equal(f.releases(),1);assert.match(JSON.stringify(f.events),/audio_deadline_exceeded/);assert.equal(f.events.some(event=>event.type==='audio'||event.event?.payload.type==='textDelta'),false);}
  finally{await f.close();}
});

test('audio visual receipts distinguish framed completion, synthesis and exact endpoint software acknowledgment',async()=>{
  const f=visualAudioHarness();
  try{
    await f.start();await f.turn();
    assert.equal(f.receipts().find(item=>item.stage==='generationEnded')!.outcome,'completed');
    assert.ok(f.receipts().some(item=>item.stage==='synthesisCompleted'));
    assert.ok(f.receipts().every(item=>!item.endpointAcknowledged));
    const included=f.receipts().find(item=>item.stage==='providerInvoked')!;
    assert.equal(included.finalized!.conversationSectionDigest,f.prompts[0].sections[7].contentDigest);
    assert.equal(included.lineage.selected!.requestId,f.view.requestId);
    await f.acknowledge('completed',f.receipt().samples-1);await f.acknowledge('completed',f.receipt().samples+1);await f.acknowledge('completed',f.receipt().samples,randomUUID());
    assert.ok(f.receipts().every(item=>!item.endpointAcknowledged));
    await f.acknowledge();await f.acknowledge();
    const settled=f.receipts().filter(item=>item.stage==='endpointSettled');assert.equal(settled.length,1);assert.equal(settled[0]!.outcome,'completed');assert.equal(settled[0]!.endpointAcknowledged,true);assert.equal(settled[0]!.receivedSamples,f.receipt().samples);
    assert.doesNotMatch(JSON.stringify(f.receipts()),/striped synthetic object|Continue with the next task|Explain the next task/);
  }finally{await f.close();}
});

test('audio visual receipts reject callback revocation and fence stale playback without completed acknowledgment',async()=>{
  for(const mode of ['callback','expiry','withdrawal'] as const){
    const f=visualAudioHarness(undefined,mode==='callback'?{onInferenceRequest:()=>f.withdraw()}:{});
    try{
      await f.start();await f.turn();
      if(mode==='callback'){
        assert.equal(f.prompts.length,0);assert.ok(f.receipts().some(item=>item.stage==='admissionRejected'));
        assert.ok(f.receipts().every(item=>item.stage!=='providerInvoked'&&item.stage!=='outputEmitted'));
      }else{
        if(mode==='expiry')f.expire();else f.withdraw();f.session.invalidateIfStale();
        await f.acknowledge();assert.ok(f.receipts().every(item=>!(item.stage==='endpointSettled'&&item.outcome==='completed')));
        assert.ok(f.receipts().some(item=>item.stage==='playbackFenced'&&item.outcome==='invalidated'));
        await f.acknowledge('stopped',0);assert.equal(f.receipts().filter(item=>item.stage==='endpointSettled'&&item.outcome==='stopped').length,1);
      }
    }finally{await f.close();}
  }
});

test('audio visual evidence does not report skipped socket writes and observer failures cannot stop speech',async()=>{
  const skipped=visualAudioHarness();
  try{await skipped.start();skipped.socket.readyState=3;await skipped.turn();assert.equal(skipped.prompts.length,1);assert.ok(skipped.receipts().every(item=>item.stage!=='outputEmitted'&&!item.endpointAcknowledged));assert.equal(skipped.receipts().find(item=>item.stage==='turnEnded')!.outcome,'disconnected');}finally{await skipped.close();}
  const broken=visualAudioHarness(undefined,{visualTurnEvidence:()=>new Proxy({} as never,{get:()=>()=>{throw Error('observer');}})});
  try{await broken.start();await broken.turn();assert.equal(broken.prompts.length,1);assert.ok(broken.events.some(item=>item.type==='audio'));await broken.acknowledge();assert.equal(broken.completed.length,1);}finally{await broken.close();}
});

test('audio provider lookup failure is distinct from actual invocation',async()=>{
  const f=visualAudioHarness();try{
    Object.defineProperty(f.inference,'generate',{get(){throw Error('PRIVATE_AUDIO_LOOKUP');}});await f.start();await f.turn();
    assert.ok(f.receipts().some(item=>item.stage==='admissionRejected'&&item.outcome==='provider_unavailable'));
    assert.ok(f.receipts().every(item=>item.stage!=='providerInvoked'&&item.stage!=='generationEnded'&&!item.endpointAcknowledged));assert.doesNotMatch(JSON.stringify(f.receipts()),/PRIVATE_AUDIO_LOOKUP/);
  }finally{await f.close();}
});

test('ordinary conversation projects both explicit saved reference modes without changing stored transcript',async()=>{
 for(const mode of ['reference','continuation'] as const){
  const events:any[]=[],designs:any[]=[],reference={sampleRateHz:16000 as const,dataBase64:Buffer.alloc(64000,9).toString('base64'),transcript:'Synthetic source',consent:true as const},settings={...defaultVoiceSettings,seed:9,reference,conditioningMode:mode};
  const tts={voiceControls:async()=>({description:true,reference:true}),withVoiceDesign(v:any){designs.push(v);return this;},async *synthesize(request:any){yield {kind:'data',segmentId:request.segmentId,frame:frame(1200)};yield {kind:'terminal',outcome:'succeeded'};}},stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Hello.'}};yield {kind:'terminal',outcome:'succeeded'};}},inference={async *generate(){yield {kind:'text',text:'Synthetic reply.'};}},sessionId=randomUUID(),audioInputId=randomUUID();
  const session=new AudioSession({readyState:1,send:value=>events.push(JSON.parse(value)),close:()=>{}},{stt:stt as never,inference:inference as never,tts:tts as never,resolveVoice:()=>({settings,voiceProfile:{voiceRef:'saved-voice:synthetic',revision:1},language:'en',current:()=>true})},sessionId);
  await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId:randomUUID(),audioInputId,format:frame(0).format}}));await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(100)}));await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));assert.equal(events.at(-1).event.payload.state,'completed');assert.equal(designs[0].reference.transcript,mode==='reference'?'':'Synthetic source');assert.equal(designs[0].reference.dataBase64,reference.dataBase64);assert.equal(settings.reference.transcript,'Synthetic source');session.close();
 }
});
import {TurnAcknowledgment,LOOKUP_ACKNOWLEDGMENT_THRESHOLD_MS,resolveAcknowledgmentPolicy,type AcknowledgmentPolicyOptions} from '../src/runtime/turn-acknowledgment.ts';
test('reentrant currentness retirement wins before generic and lookup cue offers',()=>{
 for(const mode of ['generic','lookup-only'] as const)for(const reason of ['cancelled','lookupSettled','answerReady'] as const){
  let now=0,offers=0,retirements=0,callback=()=>{};
  const cue:TurnAcknowledgment=new TurnAcknowledgment({
   current:()=>{cue.retire(reason);return true;},
   offer:()=>{offers++;return true;},retire:()=>{retirements++;},
   clock:{now:()=>now,schedule(fn){callback=fn;return {cancel(){}};}}
  },{mode});
  if(mode==='generic')cue.generic();
  else{cue.generic();assert.equal(offers,0);cue.start();now=LOOKUP_ACKNOWLEDGMENT_THRESHOLD_MS;callback();}
  assert.equal(cue.phase,'retired',mode);assert.equal(offers,0,mode);assert.equal(retirements,0,mode);
  cue.generic();cue.start();callback();assert.equal(offers,0,mode);
 }
});
test('acknowledgment policy keeps legacy defaults and rejects invalid operator configuration',()=>{
 assert.deepEqual(resolveAcknowledgmentPolicy(),{mode:'generic',lookupThresholdMs:400});
 for(const threshold of [150,275,500]){
  let now=0,offers=0,callback=()=>{},scheduled=0;
  const cue=new TurnAcknowledgment({current:()=>true,offer:()=>{offers++;return true;},retire:()=>{},clock:{now:()=>now,schedule(fn,delay){callback=fn;scheduled=delay;return {cancel(){}};}}},{mode:'lookup-only',lookupThresholdMs:threshold});
  cue.generic();assert.equal(offers,0);cue.start();assert.equal(scheduled,threshold);
  now=threshold-1;callback();assert.equal(offers,0);assert.equal(scheduled,1);
  now=threshold;callback();cue.generic();callback();assert.equal(offers,1);
 }
 for(const invalid of [{lookupThresholdMs:149},{lookupThresholdMs:501},{lookupThresholdMs:200.5},{lookupThresholdMs:NaN},{lookupThresholdMs:Infinity},{lookupThresholdMs:'200'},{mode:'typo'},{unknown:true},null,[]])assert.throws(()=>resolveAcknowledgmentPolicy(invalid as never),/Invalid acknowledgment/);
});
test('old peer ignores cue retirement; lookup-only policy suppresses direct and fast offers and uses configured threshold',async()=>{
 const cases:{name:string;policy?:AcknowledgmentPolicyOptions;lookupMs?:number;expected:number}[]=[
  {name:'legacy default direct',expected:1},
  {name:'explicit generic direct',policy:{mode:'generic'},expected:1},
  {name:'lookup-only direct',policy:{mode:'lookup-only'},expected:0},
  {name:'lookup-only fast',policy:{mode:'lookup-only',lookupThresholdMs:150},lookupMs:10,expected:0},
  {name:'lookup-only configured slow',policy:{mode:'lookup-only',lookupThresholdMs:150},lookupMs:270,expected:1},
  {name:'lookup-only default threshold',policy:{mode:'lookup-only'},lookupMs:270,expected:0},
  {name:'lookup-only upper threshold',policy:{mode:'lookup-only',lookupThresholdMs:500},lookupMs:270,expected:0}
 ];
 for(const scenario of cases){
  const events:any[]=[],legacyEvents:any[]=[];let dispatches=0,catalogReads=0,releases=0,lookupAt=0,offerAt=0,lookupsEnabled=scenario.lookupMs!==undefined;
  const assistantId=randomUUID(),sessionId=randomUUID(),audioInputId=randomUUID();
  const socket={readyState:1,send(raw:string){const event=JSON.parse(raw);events.push(event);if(event.type==='acknowledgment')offerAt=performance.now();if(event.type!=='acknowledgmentRetired')legacyEvents.push(event);},close(){}};
  const stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Synthetic question.'}};yield {kind:'terminal',outcome:'succeeded'};}};
  const inference={async *generate(){yield {kind:'text',text:'Direct answer.'};}};
  const tts={async *synthesize(request:any){yield {kind:'data',segmentId:request.segmentId,frame:{...frame(100),format:request.format}};yield {kind:'terminal',outcome:'succeeded'};}};
  const session=new AudioSession(socket,{stt:stt as never,inference:inference as never,tts:tts as never,...(scenario.policy?{acknowledgmentPolicy:scenario.policy}:{}),
   outputLease:()=>({current:()=>true,release(){releases++;}}),
   acknowledgment:()=>{catalogReads++;return {revision:1,binding:'synthetic',clipIds:['clip']};},
   prepare:input=>({assistantId,endpointId:input.endpointId,isCurrent:()=>true,
    runtimeSelfContext:{sourceRevision:'synthetic',runtimeStatus:'ready',inputModalities:{text:'active',microphone:'activeForSession',visual:'activeForSession'},outputModalities:{text:'active',speechGeneration:'healthy',speechDelivery:'notObserved',presentation:'notConfigured'},endpointScope:'sessionEndpoint',audienceScope:'authenticatedSession',permissionState:'authenticatedSession',limitations:[]},
    groundedTurn:{async start({current,lookupStarted,lookupSettled}){
      if(!lookupsEnabled)return null;dispatches++;lookupAt=performance.now();lookupStarted?.();await new Promise(resolve=>setTimeout(resolve,scenario.lookupMs));lookupSettled?.();
      return {isCurrent:current,async *generate(){yield {kind:'text',text:'Checked answer.'};yield {kind:'done'};}};
    }}})},sessionId);
  try{
   await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId:randomUUID(),audioInputId,format:frame(0).format}}));
   const turn=async()=>{await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(100)}));await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));const trace=legacyEvents.findLast(e=>e.type==='turnStarted').interactionTraceId,samples=legacyEvents.filter(e=>e.type==='audio'&&e.interactionTraceId===trace).reduce((n,e)=>n+e.chunk.frame.sampleCount,0);
    assert.ok(samples>0,scenario.name);assert.equal(legacyEvents.at(-1).event.payload.state,'completed',scenario.name);
    // Old peer acknowledges only substantive PCM, never the cue or retirement.
    await session.message(JSON.stringify({type:'playbackSettled',interactionTraceId:trace,outcome:'completed',receivedSamples:samples}));};
   await turn();assert.equal(dispatches,lookupsEnabled?1:0,scenario.name);assert.equal(catalogReads,scenario.expected,scenario.name);assert.equal(events.filter(e=>e.type==='acknowledgment').length,scenario.expected,scenario.name);
   assert.equal(events.filter(e=>e.type==='acknowledgmentRetired').length,scenario.expected,scenario.name);
   if(lookupsEnabled&&scenario.expected){assert.ok(offerAt-lookupAt>=150);assert.ok(offerAt-lookupAt<270);console.info(JSON.stringify({fixture:'configured-cue',thresholdMs:150,offerAfterLookupMs:Math.round((offerAt-lookupAt)*10)/10}));}
   lookupsEnabled=false;await turn();assert.equal(releases,2,scenario.name);
   assert.equal(events.filter(e=>e.type==='acknowledgment').length,scenario.expected+(scenario.policy?.mode==='lookup-only'?0:1),scenario.name);
  }finally{session.close();}
 }
});
test('lookup cue monotonic clock, settlement wins same-tick decision and one allowance',()=>{
 for(const timing of [0,399,400,401] as const){
  let now=0,current=true,callback:()=>void=()=>{},offered=0,retired=0;
  const cue=new TurnAcknowledgment({current:()=>current,offer:()=>{offered++;return true;},retire:()=>{retired++;},clock:{now:()=>now,schedule(fn){callback=fn;return {cancel(){}};}}});
  cue.start();now=timing;
  if(timing<=LOOKUP_ACKNOWLEDGMENT_THRESHOLD_MS)cue.retire('lookupSettled');
  callback();cue.generic();cue.start();cue.retire('lookupSettled');callback();cue.retire('cancelled');
  assert.equal(offered,timing===401?1:0);assert.equal(retired,offered);
  current=false;
 }
});
test('lookup cues follow an admitted recognized turn, do not wait for answer and never consume a second generic allowance',async()=>{
 for(const mode of ['fast','slow','cancel-before','cancel-after','broken','revoked','warm','denied','queued'] as const){
  const events:any[]=[],times:{kind:string;at:number}[]=[],ttsInputs:string[]=[];let leaseCurrent=true,evidenceCurrent=true;let catalogReads=0,dispatches=0;
  const assistantId=randomUUID();
  const record=(kind:string)=>times.push({kind,at:performance.now()});
  const socket={readyState:1,send(raw:string){const value=JSON.parse(raw);events.push(value);record(value.type);},close(){}};
  const stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Describe the synthetic fixture.'}};yield {kind:'terminal',outcome:'succeeded'};}};
  const inference={async *generate(){record('unapproved-inference');yield {kind:'text',text:'Unapproved synthetic draft.'};}};
  const tts={async *synthesize(request:any){ttsInputs.push(request.text);if(mode==='queued'){record('evidence-revoked');evidenceCurrent=false;}yield {kind:'data',segmentId:request.segmentId,frame:{...frame(100),format:request.format}};yield {kind:'terminal',outcome:'succeeded'};}};
  const sessionId=randomUUID(),audioInputId=randomUUID(),session=new AudioSession(socket,{
   stt:stt as never,inference:inference as never,tts:tts as never,
   outputLease:()=>({current:()=>leaseCurrent,release(){}}),
   prepare:input=>({assistantId,endpointId:input.endpointId,isCurrent:()=>true,
    runtimeSelfContext:{sourceRevision:'synthetic',runtimeStatus:'ready',inputModalities:{text:'active',microphone:'activeForSession',visual:'activeForSession'},outputModalities:{text:'active',speechGeneration:'healthy',speechDelivery:'notObserved',presentation:'notConfigured'},endpointScope:'sessionEndpoint',audienceScope:'authenticatedSession',permissionState:'authenticatedSession',limitations:[]},
    prepareHealth:async()=>{record('context-start');if(mode==='slow')await new Promise(resolve=>setTimeout(resolve,580));record('context-settled');},
   groundedTurn:{start:async({signal,interactionId,current,lookupStarted,lookupSettled})=>{
    const turn={isCurrent:()=>evidenceCurrent&&current(),citationFor:()=>mode==='denied'?undefined:({clauseId:'checked',sourceId:'fixture',sourceRevision:'1',locator:'paragraph-1',title:'Fixture',url:'https://example.invalid/fixture'}),async *generate(){record('inference');yield {kind:'text' as const,text:mode==='denied'?'I have no verified evidence.':'A synthetic result.'};yield {kind:'done' as const};}};
    if(mode==='warm'||mode==='denied'||mode==='queued')return turn;
    lookupStarted?.();dispatches++;record('lookup-start');await new Promise<void>(resolve=>{
    const timer=setTimeout(()=>{record('lookup-settled');lookupSettled?.();resolve();},mode==='fast'||dispatches>1?10:530);
    signal.addEventListener('abort',()=>{clearTimeout(timer);record('lookup-cancelled');lookupSettled?.();resolve();},{once:true});
    if(dispatches===1&&(mode==='cancel-before'||mode==='cancel-after'))setTimeout(()=>void session.message(JSON.stringify({type:'interrupt',interactionTraceId:interactionId,reason:'synthetic'})),mode==='cancel-before'?30:460);
    if(mode==='revoked')setTimeout(()=>{leaseCurrent=false;},30);
   });return turn;}}}),
   acknowledgment:()=>{catalogReads++;if(mode==='broken')throw Error('Unavailable');return {revision:1,binding:'synthetic',clipIds:['clip']};}
  },sessionId);
  await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId:randomUUID(),audioInputId,format:frame(0).format,continuationMode:'ordered-v1'}}));
  await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(100)}));
  await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
  const offers=events.filter(e=>e.type==='acknowledgment'),retires=events.filter(e=>e.type==='acknowledgmentRetired');
  assert.equal(dispatches,['warm','denied','queued'].includes(mode)?0:1,mode);assert.equal(offers.length,mode==='slow'||mode==='cancel-after'?1:0,mode);assert.equal(retires.length,offers.length,mode);
  assert.equal(catalogReads,mode==='slow'||mode==='cancel-after'||mode==='broken'?1:0,mode);
  assert.ok(!times.some(t=>t.kind==='unapproved-inference'));assert.doesNotMatch(JSON.stringify(events),/Unapproved synthetic draft/);
  if(mode==='slow'){const get=(kind:string)=>times.find(t=>t.kind===kind)!.at;assert.ok(get('lookup-start')<=get('context-start'));assert.ok(get('lookup-start')<get('acknowledgment'));assert.ok(get('acknowledgment')<get('context-settled'));assert.ok(get('acknowledgment')<get('lookup-settled'));assert.ok(get('lookup-settled')<get('audio'));assert.equal(offers[0].outputGeneration,offers[0].interactionTraceId);assert.equal(retires[0].reason,'lookupSettled');}
  if(mode.startsWith('cancel')||mode==='revoked'||mode==='queued')assert.equal(events.filter(e=>e.type==='audio').length,0,mode);else {assert.ok(events.some(e=>e.type==='audio'),mode);assert.equal(events.some(e=>e.type==='groundedCitation'&&e.clauseId==='checked'),mode!=='denied',mode);const text=events.filter(e=>e.event?.payload.type==='textDelta').map(e=>e.event.payload.text).join('');assert.equal(ttsInputs.join(' '),text);}
  const origin=(times.find(t=>t.kind==='lookup-start')??times.find(t=>t.kind==='context-start'))!.at;console.info(JSON.stringify({fixture:'lookup-cue',mode,clock:'performance.now',events:times.filter(t=>['lookup-start','context-start','context-settled','acknowledgment','acknowledgmentRetired','lookup-settled','lookup-cancelled','audio','inference','evidence-revoked'].includes(t.kind)).map(t=>({kind:t.kind,relativeMs:Math.round((t.at-origin)*10)/10}))}));
  if(mode.startsWith('cancel')){
   const abandoned=events.find(e=>e.type==='turnStarted').interactionTraceId;
   await session.message(JSON.stringify({type:'continueInput',audioInputId,afterCommitSequence:1}));
   await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(100)}));
   await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
   assert.equal(dispatches,2);assert.equal(events.filter(e=>e.type==='acknowledgment').length,offers.length);
   const next=events.findLast(e=>e.type==='turnStarted').interactionTraceId;assert.notEqual(next,abandoned);
   assert.ok(events.some(e=>e.type==='audio'&&e.interactionTraceId===next));assert.ok(!events.some(e=>e.type==='audio'&&e.interactionTraceId===abandoned));
  }
  session.close();
 }
});
test('an admitted entrant or count loss stops queued private playback before an endpoint can claim completion',async t=>{
 const {AudienceCoordinator}=await import('../src/runtime/audience.ts');
 for(const reason of ['entrant','obstructed','countLoss','expired'] as const){
  let now=Date.now(),mono=1000,privateRevision:number|undefined;
  const changes:{at:number;classification:string}[]=[];
  const stops:{at:number;trace:string}[]=[];
  const guard=new AudienceCoordinator({
   sourceIds:['independent'],cameraSourceIds:['camera'],now:()=>now,monotonicMs:()=>mono,
   onCameraChanged:(_who,view)=>{
    if(privateRevision!==undefined&&!view.privateAllowed){
     changes.push({at:performance.now(),classification:view.classification});
     f.session.invalidateIfStale();
    }
   }
  },()=>{});
  const f=visualAudioHarness(undefined,{},{
   audienceCurrent:()=>privateRevision===undefined||guard.snapshot(identity).revision===privateRevision&&guard.snapshot(identity).privateAllowed
  });
  const {scope,leaseId}=f.view;
  const identity={sessionId:scope.sessionId,principalId:scope.principalId,endpointId:scope.endpointId};
  const binding={sourceId:'camera',sourceBindingRef:scope.sourceBindingRef,configurationRevision:scope.captureConfigurationRevision,leaseId,captureEpoch:randomUUID()};
  const time=(delta=0)=>new Date(now+delta).toISOString();
  const observation=(sequence:number)=>({evidenceRef:randomUUID(),sequence,value:'one' as const,capturedAtEarliest:time(-40),
   capturedAtLatest:time(-30),interpretedAt:time(),expiresAt:time(1960),declaredFieldOfView:'Front camera only',
   coverage:'frameOnly' as const,confidence:null,limitations:['Synthetic count, no identification'],uncertaintyReasons:[]});
  const send=f.socket.send;
  f.socket.send=event=>{const v=JSON.parse(event);if(v.type==='stopPlayback')stops.push({at:performance.now(),trace:v.interactionTraceId});return send(event);};
  try{
   guard.beginCamera(identity,binding);
   mono+=100;now+=100;
   assert.ok(guard.observeCamera(identity,binding,observation(0)));
   const established=guard.requalifyCamera(identity,{binding,expectedAudienceRevision:guard.snapshot(identity).revision,
    ownerEvidence:{sourceId:'independent',evidenceRef:randomUUID(),endpointId:scope.endpointId,principalId:scope.principalId,
     observedAt:time(),expiresAt:time(4000),coverageKnown:true,ownerPresent:true,occupants:1}});
   assert.equal(established.privateAllowed,true);
   privateRevision=established.revision;
   await f.start();await f.turn();
   assert.ok(f.receipt().samples>0);
   assert.equal(f.releases(),0);
   assert.equal(stops.length,0);
   const step=reason==='expired'?1960:1000;
   mono+=step;now+=step;
   const admitted=performance.now();
   if(reason==='countLoss')guard.withdrawCameraEvidence(identity,binding);
   else if(reason==='expired')guard.tick();
   else assert.ok(guard.observeCamera(identity,binding,{...observation(1),value:reason==='entrant'?'multiple':'uncertain',
    coverage:reason==='entrant'?'frameOnly':'obstructed',uncertaintyReasons:reason==='entrant'?[]:['View obstructed']}));
   assert.ok(changes.length&&stops.length,reason);
   assert.equal(guard.snapshot(identity).privateAllowed,false);
   assert.equal(stops[0]!.trace,f.receipt().trace);
   const restrictionMs=changes[0]!.at-admitted,stopRequestMs=stops[0]!.at-admitted;
   assert.ok(restrictionMs>=0&&restrictionMs<=100,reason);
   assert.ok(stopRequestMs>=restrictionMs);
   await f.acknowledge();
   assert.deepEqual(f.completed,[],'stale completed playback cannot establish delivery');
   await f.acknowledge('stopped',0);
   assert.equal(f.releases(),1);
   assert.ok(f.receipts().some(r=>r.stage==='playbackFenced'));
   assert.ok(!f.receipts().some(r=>r.stage==='endpointSettled'&&r.outcome==='completed'));
   mono++;now++;
   assert.equal(guard.observeCamera(identity,binding,observation(2)),true);
   assert.equal(guard.snapshot(identity).privateAllowed,false,'one person in view is insufficient to return to private');
   t.diagnostic(JSON.stringify({reason,syntheticCaptureToCountMs:reason==='countLoss'||reason==='expired'?null:40,restrictionMs,stopRequestMs,physicalStopMs:null}));
  }finally{await f.close();guard.close();}
 }
});

test('review a spoken command only in a permitted personal audience when verification changes after recognition',async()=>{
 for(const privateReview of [false,true]) {
  const events:any[]=[];
  const socket={readyState:1,send:(raw:string)=>events.push(JSON.parse(raw)),close(){}};
  const transcript='Add paper to my supplies list';
  let eligible=true,commits=0;
  const stt={async *transcribe(){
   yield {kind:'data',payload:{type:'committed',text:transcript}};
   eligible=false;
   yield {kind:'terminal',outcome:'succeeded'};
  }};
  const tts={async *synthesize(input:{segmentId:string}){
   yield {kind:'data',segmentId:input.segmentId,frame:frame(900)};
   yield {kind:'terminal',outcome:'succeeded',segmentId:input.segmentId};
  }};
  const sessionId=randomUUID(),audioInputId=randomUUID();
  const session=new AudioSession(socket,{stt:stt as never,tts:tts as never,inference:{} as never,
    canReviewList:()=>privateReview,prepareSpokenList:(_request,_trace,command)=>{
      assert.equal(command.kind,'add');assert.equal(eligible,true);
      return {current:()=>eligible,perform(admit){if(eligible){admit();commits++;}return undefined;}};
    }},sessionId);
  await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),
    correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId:randomUUID(),audioInputId,format:frame(0).format}}));
  await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(0)}));
  await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
  assert.equal(commits,0);
  const finals=events.filter(e=>e.type==='transcript');
  assert.equal(finals.length,1);
  assert.equal(finals[0].reviewListRequest===true,privateReview);
  assert.equal(events.some(e=>e.type==='listSurface'),false);
  assert.ok(events.some(e=>e.event?.payload.state==='completed'));
 }
});

for(const point of ['admission','firstChunk','readyTail'] as const)
 test('foreground input can withdraw a ready speech producer before '+point,async()=>{
  let withdrew=false;
  const pending=()=>setImmediate(()=>{withdrew=true;f.withdraw();});
  const f=visualAudioHarness(undefined,{onInferenceRequest(){if(point==='admission')pending();}});
  f.inference.generate=async function*(request:unknown){
   f.prompts.push(request);
   if(point==='firstChunk')pending();
   if(point==='readyTail'){
    yield {kind:'text',text:'Before withdrawal'};
    pending();
   }
   yield {kind:'text',text:'Answer after withdrawal.'};
  };
  try{
   await f.start();await f.turn();
   await new Promise<void>(resolve=>setImmediate(resolve));
   assert.ok(withdrew);
   assert.equal(f.prompts.length,point==='admission'?0:1);
   const text=f.events.filter(event=>event.event?.payload.type==='textDelta').map(event=>event.event.payload.text).join('');
   assert.equal(text,point==='readyTail'?'Before withdrawal':'');
   assert.equal(f.receipt().samples,0);
   assert.ok(f.events.some(event=>event.event?.payload.type==='terminal'&&event.event.payload.state!=='completed'));
  }finally{await f.close();}
 });

test('a queued Stop at the first inference result wins before text or speech can play',async()=>{
 const f=visualAudioHarness();
 let stopped:Promise<void>|undefined;
 f.inference.generate=async function*(request:unknown){
  f.prompts.push(request);
  setImmediate(()=>{stopped=f.session.message(JSON.stringify({type:'interrupt',interactionTraceId:f.receipt().trace}));});
  yield {kind:'text',text:'Late response should not play.'};
 };
 try{
  await f.start();await f.turn();
  await new Promise<void>(resolve=>setImmediate(resolve));assert.ok(stopped);await stopped;
  assert.equal(f.prompts.length,1);assert.equal(f.receipt().samples,0);
  assert.equal(f.events.some(event=>event.event?.payload.type==='textDelta'),false);
  assert.ok(f.events.some(event=>event.event?.payload.type==='terminal'&&event.event.payload.state==='interrupted'));
 }finally{await f.close();}
});

test('a queued Stop also retires additional display and speech units from the same model chunk',async()=>{
 const events:any[]=[],sessionId=randomUUID(),audioInputId=randomUUID();
 const stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Multiple sentences.'}};yield {kind:'terminal',outcome:'succeeded'};}};
 const inference={async *generate(){
  const units=[{version:'voice-response/1'},{channel:'speech',text:'First part'},
   {channel:'speech',text:'Part queued after the stop.'}];
  yield {kind:'text',text:units.map(row=>JSON.stringify(row)).join('\n')+'\n'};yield {kind:'done'};
 }};
 const tts={async *synthesize(input:any){
  yield {kind:'data',segmentId:input.segmentId,frame:{...frame(100),format:input.format}};
  yield {kind:'terminal',outcome:'succeeded'};
 }};
 let queued=false;
 const session=new RuntimeAudioSession({readyState:1,send:raw=>{
  const value=JSON.parse(raw);events.push(value);
  if(!queued&&value.event?.payload.type==='textDelta'){
   queued=true;
   setImmediate(()=>{void session.message(JSON.stringify({type:'interrupt',interactionTraceId:value.event.interactionTraceId}));});
  }
 },close(){}},{stt:stt as never,inference:inference as never,tts:tts as never},sessionId);
 try{
  await session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),
   correlationId:randomUUID(),sessionId,expectedSessionRevision:0,endpointId:randomUUID(),audioInputId,format:frame(0).format}}));
  await session.message(JSON.stringify({type:'frame',audioInputId,frame:frame(100)}));
  await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
  assert.equal(queued,true);
  assert.deepEqual(events.filter(v=>v.event?.payload.type==='textDelta').map(v=>v.event.payload.text),['First part']);
  assert.equal(events.filter(v=>v.type==='audio').length,0);
  assert.ok(events.some(v=>v.event?.payload.type==='terminal'&&v.event.payload.state==='interrupted'));
 }finally{session.close();}
});

test('a withdrawal forwarded by the local desktop edge reaches the speech owner before release',async()=>{
 const f=visualAudioHarness();
 let reached=false;
 f.inference.generate=async function*(request:unknown){
  f.prompts.push(request);
  // The edge receives the event first. Forwarding it to the application
  // puts the second read in a later poll cycle.
  setImmediate(()=>setImmediate(()=>{reached=true;f.withdraw();}));
  yield {kind:'text',text:'This queued reply should be retired.'};
 };
 try{
  await f.start();await f.turn();
  await new Promise<void>(done=>setImmediate(()=>setImmediate(done)));
  assert.ok(reached);
  assert.equal(f.prompts.length,1);
  assert.equal(f.events.some(event=>event.type==='audio'||event.event?.payload.type==='textDelta'),false);
  assert.ok(f.events.some(event=>event.event?.payload.type==='terminal'&&event.event.payload.state!=='completed'));
 }finally{await f.close();}
});

test('a queued scope withdrawal on playback acquisition cannot enter uncommitted speech into dialogue',async()=>{
 let messages=0,cleared=false;
 const f=visualAudioHarness(undefined,{},{
  onLease(){setImmediate(()=>{cleared=true;f.withdraw();});},
  onRemember(){messages++;}
 });
 try{
  await f.start();await f.turn();
  assert.ok(cleared);assert.equal(messages,0);assert.equal(f.prompts.length,0);
  assert.equal(f.receipt().samples,0);
  assert.ok(f.events.some(event=>event.event?.payload.type==='terminal'&&event.event.payload.state!=='completed'));
 }finally{await f.close();}
});

test('voice startup gives a competing controller time to deliver Stop at each preparation boundary',async()=>{
 for(const stopAt of [1,2,3,0]){
  let checks=0,remembered=0,stop:Promise<void>|undefined;
  const f=visualAudioHarness(undefined,{},{
   onRemember:()=>{remembered++;},
   interactiveInput:()=>{
    if(++checks===stopAt)queueMicrotask(()=>{
     stop=f.session.message(JSON.stringify({type:'interrupt',interactionTraceId:f.receipt().trace}));
    });
    return true;
   }
  });
  try{
   await f.start();await f.turn();
   if(stopAt){
    assert.ok(stop);await stop;
    assert.equal(checks,stopAt);
    assert.equal(remembered,0);assert.equal(f.prompts.length,0);assert.equal(f.receipt().samples,0);
    assert.ok(f.events.some(event=>event.event?.payload.type==='terminal'&&event.event.payload.state==='interrupted'));
   }else{
    assert.equal(checks,3,'no extra polling delay for text or playback frames');
    assert.equal(f.prompts.length,1);assert.equal(f.receipt().samples,4800);
   }
  }finally{await f.close();}
 }
});

test('active desktop control spreads a ready voice burst without changing the reply or rechecking the hint',async()=>{
 let checks=0;
 const f=visualAudioHarness(undefined,{},{readyPackets:8,interactiveInput:()=>++checks===3});
 try{
  await f.start();
  const before=performance.now();
  await f.turn();
  const elapsed=performance.now()-before;
  const audio=f.events.filter(e=>e.type==='audio').map(e=>e.chunk.frame);
  assert.deepEqual(audio.map(x=>x.sequence),[0,1,2,3,4,5,6,7]);
  assert.deepEqual(audio.map(x=>x.sampleOffset),audio.map((_,i)=>i*4800));
  assert.equal(f.receipt().samples,38400);
  assert.equal(checks,3);
  assert.ok(elapsed>=425,'a 700 ms final packet offset must respect the interactive lookahead');
  await f.acknowledge();
  assert.deepEqual(f.completed,[f.receipt().trace]);
 }finally{await f.close();}
});

test('withdrawal during a paced voice reply prevents the queued tail reaching the desktop',async()=>{
 let valid=true,packets=0;
 const f=visualAudioHarness(undefined,{},{readyPackets:9,interactiveInput:()=>true,leaseCurrent:()=>valid});
 const send=f.socket.send;
 let timer:ReturnType<typeof setTimeout>|undefined;
 f.socket.send=message=>{
  if(JSON.parse(message).type==='audio'&&++packets===1)timer=setTimeout(()=>{valid=false;},25);
  send(message);
 };
 try{
  await f.start();await f.turn();
  assert.equal(valid,false);
  assert.ok(packets>=1&&packets<9);
  assert.equal(f.receipt().samples,packets*4800);
  assert.equal(f.completed.length,0);
  assert.ok(f.events.some(e=>e.event?.payload.type==='terminal'&&e.event.payload.state!=='completed'));
 }finally{clearTimeout(timer);await f.close();}
});

for(const reason of ['stop','audience']as const){
 test('a pending '+reason+' change at speech synthesis wins before the first ready packet',async()=>{
  let observed=false,stop:Promise<void>|undefined;
  const f=visualAudioHarness(undefined,{},{beforeFrame(sequence){
   assert.equal(sequence,0);
   // The local edge forwards Stop through a second I/O queue.
   setImmediate(()=>setImmediate(()=>{
    observed=true;
    if(reason==='audience')f.withdraw();
    else stop=f.session.message(JSON.stringify({type:'interrupt',interactionTraceId:f.receipt().trace}));
   }));
  }});
  try{
   await f.start();await f.turn();
   await new Promise<void>(resolve=>setImmediate(()=>setImmediate(resolve)));
   await stop;
   assert.ok(observed);
   assert.equal(f.receipt().samples,0);
   assert.equal(f.completed.length,0);
   assert.ok(f.events.some(e=>e.event?.payload.type==='terminal'&&e.event.payload.state!=='completed'));
  }finally{await f.close();}
 });
}
