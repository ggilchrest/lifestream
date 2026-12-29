import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {VoxCpmProvider} from '@lifestream/providers-voxcpm';
import {AudioSession} from '../src/runtime/audio.ts';
import {savedVoiceFixture} from './saved-voice-fixture.ts';

// Observe actual adapter POST bodies at a disposable loopback sidecar.
const spoken = ['The estimate is ~5 degrees.', 'Here is the chart.'];
const display = '| Display only |\n|---|\n| 005 |';
const settings = {
  description:'Synthetic private voice description', seed:43, deliveryMode:'explanation', pace:0.32, energy:0.68,
  reference:{sampleRateHz:16000, dataBase64:Buffer.alloc(64000,7).toString('base64'), transcript:'Synthetic private reference.', consent:true},
};

async function answer(t, {permission, fail = false,delayedWithdrawal=false} = {}) {
  const remote = await savedVoiceFixture();
  t.after(() => remote.close());
  remote.state.fail = fail;
  if(delayedWithdrawal)remote.state.delayMs=120;
  let outputCurrent=true;
  const {profile,requests} = remote;
  const tts = new VoxCpmProvider({
    baseUrl:profile.endpoint, voiceBundleKey:'synthetic-private-bundle', voiceBundleRevision:1,
    runtimeRevision:profile.runtimeVersion, modelRevision:profile.modelRevision, mappingRevision:profile.mappingRevision,
  });
  const sessionId = randomUUID(), assistantId = randomUUID(), endpointId = randomUUID(), audioInputId = randomUUID();
  const events = [], history = [], diagnostics = [];
  const socket = {readyState:1, send(raw){events.push(JSON.parse(raw));}, close(){}};
  const conversation = {read:()=>'[]', remember:entry=>history.push(entry), observe:entry=>history.push(entry)};
  const session = new AudioSession(socket, {
    tts, failureDiagnostic:record=>diagnostics.push(record),
    stt:{async *transcribe(){
      yield {kind:'data',payload:{type:'committed',text:'Show me the chart.'}};
      yield {kind:'terminal',outcome:'succeeded'};
    }},
    inference:{async *generate(){
      const units = [{version:'voice-response/1'}, ...spoken.map(text=>({channel:'speech',text})), {channel:'display',text:display}];
      for (const unit of units) yield {kind:'text',text:JSON.stringify(unit)+'\n'};
      yield {kind:'done'};
    }},
    outputLease:()=>({current:()=>true,release(){}}),
    resolveVoice:()=>({settings,voiceProfile:{voiceRef:'private-voice-id',revision:1},current:()=>outputCurrent}),
    prepare:()=>({
      assistantId, endpointId, isCurrent:()=>true, conversation,
      ...(permission ? {voiceDebugCurrent:()=>permission(requests)} : {}),
      runtimeSelfContext:{
        sourceRevision:'fixture',runtimeStatus:'ready',permissionState:'authenticatedSession',
        inputModalities:{text:'active',microphone:'activeForSession',visual:'notConfigured'},
        outputModalities:{text:'active',speechGeneration:'healthy',speechDelivery:'notObserved',presentation:'notConfigured'},
        endpointScope:'sessionEndpoint',audienceScope:'authenticatedSession',limitations:[],
      },
    }),
  }, sessionId);
  t.after(()=>session.close());
  const format = {encoding:'pcm_s16le',sampleRateHz:16000,channels:1};
  const send = message => session.message(JSON.stringify(message));
  await send({type:'start',request:{
    schemaVersion:'1.0.0', requestId:randomUUID(), correlationId:randomUUID(),
    sessionId, assistantId, endpointId, audioInputId, expectedSessionRevision:1, format, continuationMode:'ordered-v1',
  }});
  assert.equal(events[0]?.type,'accepted');
  await send({type:'frame',audioInputId,frame:{
    frameId:randomUUID(),sequence:0,format,sampleOffset:0,sampleCount:4800,dataBase64:Buffer.alloc(9600,4).toString('base64'),
  }});
  const pending=send({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800});
  if(delayedWithdrawal){
   for(let n=0;n<100&&!requests.length;n++)await new Promise(resolve=>setTimeout(resolve,5));
   assert.equal(requests.length,1);
   outputCurrent=false;session.invalidateIfStale();
   await pending;
   return {events,requests,history,debug:events.filter(e=>e.type==='voiceDebug')};
  }
  await pending;
  const terminal = events.findLast(e=>e.event?.payload.type==='terminal');
  assert.equal(terminal?.event.payload.state,fail?'failed':'completed');
  const debug = events.filter(e=>e.type==='voiceDebug');
  assert.doesNotMatch(JSON.stringify(diagnostics),/voiceDebug|estimate|private-bundle|private reference|private voice description/);
  return {events,debug,history,requests};
}

test('private voice debug matches each accepted VoxCPM2 POST after speech projection, without conditioning data',async t=>{
  const {events,debug,history,requests} = await answer(t,{permission:()=>true});
  const trace = events.find(e=>e.type==='turnStarted').interactionTraceId;
  const shown = events.filter(e=>e.event?.payload.type==='textDelta').map(e=>e.event.payload.text).join('');
  assert.equal(shown,spoken.join(' ')+'\n\n'+display);
  assert.deepEqual(requests.map(r=>r.text),['The estimate is approximately 5 degrees.',spoken[1]]);
  assert.equal(requests[0].voiceReference.transcript,settings.reference.transcript);
  assert.equal(requests[0].voiceDesign.description,settings.description);
  assert.deepEqual(debug,requests.map(({text,delivery})=>{
    const {segmentId,interactionId,deliveryMode,urgency,pace,energy} = delivery;
    assert.equal(interactionId,trace);
    return {type:'voiceDebug',interactionTraceId:trace,segmentId,input:{text,delivery:{deliveryMode,urgency,pace,energy}}};
  }));
  for (const event of debug) {
    const audio = events.find(e=>e.type==='audio'&&e.chunk.segmentId===event.segmentId);
    assert.ok(events.indexOf(event)<events.indexOf(audio));
  }
  assert.doesNotMatch(JSON.stringify(history),/voiceDebug|approximately|private-bundle|private reference|private voice description/);
});

test('voice debug requires current permission for every segment and leaves ordinary speech intact',async t=>{
  const cases = [
    {permission:undefined, expected:0},
    {permission:()=>false, expected:0},
    {permission:()=>{throw Error('Unavailable debug permission');}, expected:0},
    {permission:requests=>requests.length===1, expected:1},
  ];
  for (const {permission,expected} of cases) {
    const {events,requests,debug} = await answer(t,{permission});
    assert.equal(requests.length,2);
    assert.equal(events.filter(e=>e.type==='audio').length,2);
    assert.deepEqual(debug.map(e=>e.segmentId),requests.slice(0,expected).map(r=>r.delivery.segmentId));
  }
});

test('a rejected synthesis POST without preAudio never appears as accepted voice input',async t=>{
  const {requests,debug} = await answer(t,{permission:()=>true,fail:true});
  assert.ok(requests.length>0);
  assert.deepEqual(debug,[]);
});

test('replacing the selected voice during a delayed segment invalidates queued speech and its debug event',async t=>{
 const result=await answer(t,{permission:()=>true,delayedWithdrawal:true});
 assert.equal(result.debug.length,0);
 assert.equal(result.events.some(e=>e.type==='audio'),false);
 assert.equal(result.events.some(e=>e.problem?.code==='audio_input_scope_changed'),true);
 assert.doesNotMatch(JSON.stringify(result.history),/voiceDebug|private reference|private voice description/);
});
