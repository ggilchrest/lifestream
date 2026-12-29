// Disposable local owner for isolated endpoint qualification. Production
// modules never load the synthetic speech ports or this process controller.
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const {WebSocket}=createRequire(new URL('../apps/server/package.json',import.meta.url))('ws');
import {loadProfile} from '../apps/server/src/config/loader.ts';
import {createLifestreamServer} from '../apps/server/src/index.ts';

const format={encoding:'pcm_s16le',sampleRateHz:16000,channels:1};
const contextMarker='SYNTHETIC_BETWEEN_TURNS';
export async function createRoomQualification({roomFollowing,displayName='Fixture',user='owner',onPrompt,onSpeech,answer,world}={}){
 if(!process.send)throw Error('Local fixture controller required');
 const root=await mkdtemp(join(tmpdir(),'endpoints-'));
 const auth={stateDirectory:join(root,'safety'),installerToken:randomUUID()};
 const password=randomUUID(),sessionEnvironmentId=randomUUID();
 const config=loadProfile('test');
 config.authority.authentication='local-password';
 if(world)world(config,sessionEnvironmentId);
 config.storage={databasePath:join(root,'state.sqlite'),artifactDirectory:join(root,'artifacts')};
 let app,origin,assistantId,port,closing,interruptPending=false,transcript='Continue by voice.';
 const sockets=new Set();
 const diagnostics={inherited:false,inference:0,transcripts:0,syntheses:0};
 const start=async()=>{
  app=createLifestreamServer({config,sessionEnvironmentId,localAuth:auth,audiencePrivacy:{sourceIds:[]},
    ...(world?{pwceActionJournal:{create:!port}}:{}),...(port?{port}:{}),...(roomFollowing?{roomFollowing}:{})});
  await app.start();port=app.address().port;origin='http://127.0.0.1:'+port;
  // Use the installed test inference port and count actual submitted context.
  const provider=app.providers.inference;
  assert.equal(config.providers.inference,'fixture');
  const original=provider.generate.bind(provider);
  provider.generate=async function*(request,context){
   diagnostics.inference++;
   onPrompt?.(structuredClone(request.sections),structuredClone(request.scope));
   if(JSON.stringify(request.sections).includes(contextMarker)&&request.sections.at(-1)?.content!==contextMarker)
    diagnostics.inherited=true;
   const reply=answer?.(request.sections);
   if(reply===undefined){yield* original(request,context);return;}
   assert.ok(request.sections.some(s=>s.kind==='policy'&&s.sourceRef==='policy:spoken-v1'));
   if(context.signal.aborted)return;
   yield {kind:'text',text:JSON.stringify({version:'voice-response/1'})+'\n'};
   yield {kind:'text',text:JSON.stringify({channel:'speech',text:reply})+'\n'};
   yield {kind:'done'};
  };
  app.providers.stt={async *transcribe(_input,audio){
   let samples=0;
   for await(const event of audio)if(event.type==='frame')samples+=event.frame.sampleCount;
   assert.equal(samples,1600);diagnostics.transcripts++;
   yield {kind:'data',payload:{type:'committed',text:transcript}};
   yield {kind:'terminal',outcome:'succeeded'};
  }};
  app.providers.tts={async *synthesize(input,signal){
   diagnostics.syntheses++;
   onSpeech?.(structuredClone(input.delivery),input.text);
   yield {kind:'data',segmentId:input.segmentId,frame:{frameId:randomUUID(),sequence:0,sampleOffset:0,
    sampleCount:4800,format:input.format,dataBase64:Buffer.alloc(9600,4).toString('base64')}};
   // Hold synthesis after the first real frame so that interruption must
   // reach the provider signal, not just close an already finished socket.
   if(interruptPending&&!signal.aborted)await once(signal,'abort',{signal:AbortSignal.timeout(5000)});
   if(signal.aborted)diagnostics.aborts=(diagnostics.aborts??0)+1;
   yield {kind:'terminal',outcome:'succeeded'};
  }};
  for(const name of ['stt','tts'])app.providers.providers[name]={status:'healthy',fixture:true};
 };
 const stop=async()=>{
  for(const socket of sockets)socket.terminate();
  sockets.clear();await app?.shutdown();
 };
 const close=()=>closing??=(async()=>{
  try{await stop();}finally{await rm(root,{recursive:true,force:true});}
 })();
 async function login(setup){
  const headers={origin,'content-type':'application/json'};
  const send=(route,body)=>fetch(origin+route,{method:body?'POST':'GET',headers,signal:AbortSignal.timeout(8000),
    redirect:'error',...(body?{body:JSON.stringify(body)}:{})});
  const request=async(route,body)=>{
   const response=await send(route,body);
   return {status:response.status,body:await response.json()};
  };
  const ok=async(route,body,status=200)=>{
   const r=await request(route,body);
   assert.equal(r.status,status,'Fixture HTTP '+route.split('?')[0]+' '+r.status);return r.body;
  };
  const login=await send('/api/auth/v1/'+(setup?'setup':'sign-in'),{username:user,password,
    ...(setup?{installerToken:auth.installerToken}:{})});
  assert.equal(login.status,setup?201:200);
  headers.cookie=login.headers.get('set-cookie').split(';')[0];
  const {session}=await login.json();
  headers['x-lifestream-csrf']=session.csrfToken;
  if(setup){
   const created=await ok('/api/admin/v1/assistants',{displayName},201);
   assistantId=created.assistantId;
   await ok('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:created.profile.profileId,expectedActiveRevision:null});
  }
  const endpoint=await ok('/api/runtime/v1/session-context',{expectedRevision:0,mode:'audio',
    audienceScope:'authenticatedSession',bindingKey:randomUUID()});
  const privacy=(privateRoom=true)=>ok('/api/runtime/v1/audience',privateRoom?{mode:'solo',seconds:300}:{mode:'shared'});
  await privacy();
  const chat=async(text=contextMarker)=>{
   const reply=await send('/api/runtime/v1/messages',{assistantId,userInput:text});
   const events=await reply.text();
   return {status:reply.status,completed:events.includes('interaction.completed'),mixed:events.includes('Mixed company')};
  };
  const follow=body=>request('/api/runtime/v1/room-following?assistantId='+assistantId,body);
  const manual=body=>request('/api/runtime/v1/handoff'+(body?'':'?assistantId='+assistantId),body?{...body,assistantId}:undefined);
  const owner={principalId:session.principalId,sessionId:session.sessionId,assistantId,endpointId:endpoint.endpoint.endpointId};
  async function speak({input,play,present,interrupt=false,restricted=false,words='Continue by voice.'}={}){
   assert.equal(sockets.size,0);
   interruptPending=interrupt;transcript=words;
   const before=structuredClone(diagnostics);
   const aborts=diagnostics.aborts??0;
   const {sessionId,endpointId}=owner;
   const {revision}=await ok('/api/runtime/v1/session-context');
   const {contextRef}=await ok('/api/auth/v1/user-context');
   const socket=new WebSocket(origin.replace('http:','ws:')+'/api/runtime/v1/audio',{
     headers:{origin,cookie:headers.cookie,'x-lifestream-user-context':contextRef}});
   const events=[];
   socket.on('message',raw=>events.push(JSON.parse(raw.toString())));
   socket.on('error',()=>{});sockets.add(socket);
   const send=value=>socket.send(JSON.stringify(value));
   const expect=async predicate=>{
    for(let i=0;i<500;i++){
     const value=events.find(predicate);if(value)return value;
     if(events.some(e=>e.type==='error'||e.event?.payload?.state==='failed'))break;
     await wait(10);
    }
    throw Error('Fixture audio halted '+events.map(e=>e.type+'/'+(e.event?.payload?.state??e.problem?.code??'')).join(','));
   };
   try{
    await once(socket,'open',{signal:AbortSignal.timeout(4000)});
    const audioInputId=randomUUID();
    const refused=restricted?once(socket,'close',{signal:AbortSignal.timeout(3500)}):undefined;
    send({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),
      sessionId,expectedSessionRevision:revision,endpointId,assistantId,audioInputId,format}});
    if(refused){
     const [code,why]=await refused;
     assert.equal(code,1001);assert.equal(why.toString(),'audio session closed');
     assert.ok(events.every(e=>e.type==='error'&&e.problem?.code==='audio_input_scope_changed'));
     assert.deepEqual(diagnostics,before);
     assert.equal(app.audioOwnership.activeOwnerCount(sessionId),0);
     return {denied:true};
    }
    await expect(e=>e.type==='accepted');
    const frame=input?{...input,frameId:randomUUID()}:{frameId:randomUUID(),sequence:0,format,sampleOffset:0,sampleCount:1600,dataBase64:Buffer.alloc(3200,8).toString('base64')};
    send({type:'frame',audioInputId,frame});
    send({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:frame.sampleCount});
    const spoken=await expect(e=>e.type==='audio');
    assert.equal(spoken.chunk.timing.endpointId,endpointId);
    const trace=spoken.interactionTraceId;
    const sole=app.audioOwnership.currentLease(sessionId)?.ownerEndpointId===endpointId;
    const active=[...sides.values()].filter(c=>app.audioOwnership.activeOwnerCount(c.owner.sessionId)>0).length;
    if(play)await play(spoken.chunk);
    if(interrupt)send({type:'interrupt',interactionTraceId:trace,reason:'Human stop'});
    if(interrupt)await expect(e=>e.type==='stopPlayback'&&e.interactionTraceId===trace);
    const terminal=await expect(e=>e.event?.payload?.type==='terminal');
    const samples=events.filter(e=>e.type==='audio').reduce((n,e)=>n+e.chunk.frame.sampleCount,0);
    const receipt=present?.(events,trace);
    if(receipt){
     assert.equal(receipt.interactionTraceId,trace);assert.equal(receipt.type,'playbackSettled');
     assert.equal(receipt.receivedSamples,samples);assert.equal(receipt.outcome,interrupt?'stopped':'completed');
    }
    send(receipt??{type:'playbackSettled',interactionTraceId:trace,outcome:interrupt?'stopped':'completed',receivedSamples:samples});
    for(let i=0;i<250&&app.audioOwnership.currentLease(sessionId);i++)await wait(10);
    const settled=!app.audioOwnership.currentLease(sessionId);
    const interrupted=(diagnostics.aborts??0)===aborts+1&&terminal.event.payload.state==='interrupted';
    const stop=events.findIndex(e=>e.type==='stopPlayback'&&e.interactionTraceId===trace);
    const late=stop<0?0:events.slice(stop+1).filter(e=>e.type==='audio').length;
    return {sole,active,settled,samples,state:terminal.event.payload.state,interrupted,late,...diagnostics};
   }finally{
    if(socket.readyState===WebSocket.OPEN){
     const done=once(socket,'close',{signal:AbortSignal.timeout(2000)});socket.close();await done;
    }else socket.terminate();
    sockets.delete(socket);
   }
  }
  return {owner,chat,privacy,follow,manual,speak,api:ok,request};
 }
 const sides=new Map();
 try{
  await start();
  const source=await login(true),destination=await login(false);
  sides.set('source',source);sides.set('destination',destination);
  return {source,destination,close,async restart(){await stop();await start();}};
 }catch(error){await close();throw error;}
}
