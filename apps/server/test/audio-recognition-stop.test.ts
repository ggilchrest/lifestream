import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {AudioSession, VOICE_TURN_DEADLINE_MS} from '../src/runtime/audio.ts';

function fixture() {
 const events:any[]=[];let enter!:()=>void,release!:()=>void,firstSignal:AbortSignal|undefined,recognitions=0,inferences=0,onCurrent=()=>{};
 const entered=new Promise<void>(resolve=>enter=resolve),gate=new Promise<void>(resolve=>release=resolve);
 const sessionId=randomUUID(),audioInputId=randomUUID();
 const inputFrame=()=>({frameId:randomUUID(),sequence:0,format:{encoding:'pcm_s16le',sampleRateHz:16000,channels:1},sampleOffset:0,sampleCount:4800,dataBase64:Buffer.alloc(9600).toString('base64')});
 const session=new AudioSession({readyState:1,send:raw=>events.push(JSON.parse(String(raw))),close(){}},{
  inputCurrent:()=>{onCurrent();return true;},
  stt:{async *transcribe(_request:any,_audio:any,signal:AbortSignal){
   if(++recognitions===1){firstSignal=signal;enter();await gate;yield {kind:'data',payload:{type:'committed',text:'CANCELED_LATE_TRANSCRIPT'}};}
   else yield {kind:'data',payload:{type:'committed',text:'Accepted successor.'}};
   yield {kind:'terminal',outcome:'succeeded'};
  }} as never,
  inference:{async *generate(){inferences++;yield {kind:'text',text:JSON.stringify({version:'voice-response/1'})+'\n'+JSON.stringify({channel:'speech',text:'Synthetic answer.'})+'\n'};yield {kind:'done'};}} as never,
  tts:{async *synthesize(request:any){yield {kind:'data',segmentId:request.segmentId,frame:{frameId:randomUUID(),sequence:0,format:request.format,sampleOffset:0,sampleCount:2,dataBase64:'AAAAAA=='}};yield {kind:'terminal',outcome:'succeeded'};}} as never
 },sessionId);
 const turn=async()=>{await session.message(JSON.stringify({type:'frame',audioInputId,frame:inputFrame()}));await session.message(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));};
 return {session,events,entered,release,turn,signal:()=>firstSignal,inferences:()=>inferences,onCurrent:(callback:()=>void)=>{onCurrent=callback;},
  start:()=>session.message(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId:randomUUID(),audioInputId,format:inputFrame().format}}))};
}

for(const cause of ['interrupt','successor','deadline'] as const)test(`late recognition after ${cause} cannot publish a canceled transcript; the next turn still works`,async t=>{
 const f=fixture();let pending:Promise<void>|undefined,next:Promise<void>|undefined;
 try{
  await f.start();if(cause==='deadline')t.mock.timers.enable({apis:['setTimeout']});pending=f.turn();await f.entered;
  const trace=f.events.find(e=>e.type==='turnStarted').interactionTraceId;
  if(cause==='interrupt')await f.session.message(JSON.stringify({type:'interrupt',interactionTraceId:trace,reason:'Synthetic Stop response'}));
  else if(cause==='successor'){next=f.turn();await new Promise<void>(resolve=>queueMicrotask(resolve));}
  else{t.mock.timers.tick(VOICE_TURN_DEADLINE_MS+1);t.mock.timers.reset();}
  assert.equal(f.signal()?.aborted,true);
  f.release();await pending;
  assert.equal(f.events.some(e=>e.type==='transcript'&&e.interactionTraceId===trace),false);
  assert.equal(f.events.some(e=>e.type==='audio'&&e.interactionTraceId===trace),false);
  const terminal=f.events.find(e=>e.event?.interactionTraceId===trace&&e.event.payload.type==='terminal').event.payload;
  assert.equal(terminal.state,cause==='deadline'?'failed':'interrupted');
  if(cause==='deadline')assert.equal(terminal.error.code,'audio_deadline_exceeded');
  if(next)await next;else await f.turn();
  assert.deepEqual(f.events.filter(e=>e.type==='transcript').map(e=>e.text),['Accepted successor.']);
  assert.equal(f.inferences(),1);
  assert.equal(f.events.findLast(e=>e.event?.payload.type==='terminal').event.payload.state,'completed');
 }finally{f.release();f.session.close();await pending;await next;}
});

test('recognition currentness callback cannot cancel the turn and then publish its caption',async()=>{
 const f=fixture();let pending:Promise<void>|undefined;
 try{
  await f.start();pending=f.turn();await f.entered;
  const trace=f.events.find(e=>e.type==='turnStarted').interactionTraceId;
  f.onCurrent(()=>{
   f.onCurrent(()=>{});
   assert.equal(f.signal()?.aborted,false);
   void f.session.message(JSON.stringify({type:'interrupt',interactionTraceId:trace,reason:'Synthetic callback Stop'}));
   assert.equal(f.signal()?.aborted,true);
  });
  f.release();await pending;
  assert.equal(f.events.some(e=>e.type==='transcript'&&e.interactionTraceId===trace),false);
  assert.equal(f.inferences(),0);
  assert.equal(f.events.find(e=>e.event?.interactionTraceId===trace&&e.event.payload.type==='terminal').event.payload.state,'interrupted');
  await f.turn();assert.deepEqual(f.events.filter(e=>e.type==='transcript').map(e=>e.text),['Accepted successor.']);
  assert.equal(f.inferences(),1);
 }finally{f.release();f.session.close();await pending;}
});

test('ordered prepared currentness cannot interrupt and still admit caption or history',async()=>{
 const events:any[]=[],remembered:any[]=[];const sessionId=randomUUID(),assistantId=randomUUID(),audioInputId=randomUUID(),endpointId=randomUUID();
 let canceled=false;
 const frame=()=>({frameId:randomUUID(),sequence:0,format:{encoding:'pcm_s16le' as const,sampleRateHz:16000,channels:1},sampleOffset:0,sampleCount:4800,dataBase64:Buffer.alloc(9600).toString('base64')});
 const session=new AudioSession({readyState:1,send:raw=>events.push(JSON.parse(String(raw))),close(){}},{
  stt:{async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Synthetic ordered input.'}};yield {kind:'terminal',outcome:'succeeded'};}} as never,
  inference:{async *generate(){yield {kind:'text',text:JSON.stringify({version:'voice-response/1'})+'\n'+JSON.stringify({channel:'speech',text:'Synthetic answer.'})+'\n'};yield {kind:'done'};}} as never,
  tts:{async *synthesize(request:any){yield {kind:'data',segmentId:request.segmentId,frame:{...frame(),format:request.format}};yield {kind:'terminal',outcome:'succeeded'};}} as never,
  prepare:input=>({assistantId,endpointId:input.endpointId,
   runtimeSelfContext:{sourceRevision:'synthetic',runtimeStatus:'ready',inputModalities:{text:'active',microphone:'activeForSession',visual:'activeForSession'},outputModalities:{text:'active',speechGeneration:'healthy',speechDelivery:'notObserved',presentation:'notConfigured'},endpointScope:'sessionEndpoint',audienceScope:'authenticatedSession',permissionState:'authenticatedSession',limitations:[]},
   conversation:{read:()=>'',remember:value=>remembered.push(value)},isCurrent:()=>{
    if(input.userInput&&!canceled){canceled=true;const trace=events.findLast(e=>e.type==='turnStarted').interactionTraceId;void session.message(JSON.stringify({type:'interrupt',interactionTraceId:trace,reason:'Synthetic callback Stop'}));}
    return true;
   }})
 },sessionId);
 const send=(message:unknown)=>session.message(JSON.stringify(message));
 const turn=async()=>{await send({type:'frame',audioInputId,frame:frame()});await send({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800});};
 try{
  await send({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,expectedSessionRevision:1,endpointId,audioInputId,format:frame().format,continuationMode:'ordered-v1'}});
  await turn();assert.equal(canceled,true);const abandoned=events.find(e=>e.type==='turnStarted').interactionTraceId;
  assert.ok(!events.some(e=>e.type==='transcript'&&e.interactionTraceId===abandoned));assert.equal(remembered.length,0);
  assert.equal(events.find(e=>e.event?.interactionTraceId===abandoned&&e.event.payload.type==='terminal').event.payload.state,'interrupted');
  await send({type:'continueInput',audioInputId,afterCommitSequence:1});await turn();
  assert.equal(events.filter(e=>e.type==='transcript').length,1);assert.ok(remembered.some(e=>e.role==='user'&&e.interactionId!==abandoned));
 }finally{session.close();}
});
