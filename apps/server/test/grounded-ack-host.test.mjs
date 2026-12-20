import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLifestreamServer,serverAcknowledgmentPolicy} from '../src/index.ts';
import {loadProfile} from '../src/config/loader.ts';
import {FixtureInferenceProvider} from '@lifestream/runtime/inference/fixture';
import {VoxCpmProvider} from '@lifestream/providers-voxcpm';
import {savedVoiceFixture} from './saved-voice-fixture.ts';

test('startup acknowledgment policy defaults to legacy generic and validates explicit lookup-only env/options',()=>{
  assert.deepEqual(serverAcknowledgmentPolicy(undefined,{}),{mode:'generic',lookupThresholdMs:400});
  assert.deepEqual(serverAcknowledgmentPolicy(undefined,{LIFESTREAM_ACKNOWLEDGMENT_MODE:'lookup-only',LIFESTREAM_LOOKUP_ACKNOWLEDGMENT_DELAY_MS:'150'}),{mode:'lookup-only',lookupThresholdMs:150});
  assert.deepEqual(serverAcknowledgmentPolicy({lookupThresholdMs:500},{LIFESTREAM_ACKNOWLEDGMENT_MODE:'lookup-only'}),{mode:'lookup-only',lookupThresholdMs:500});
  for(const env of [{LIFESTREAM_ACKNOWLEDGMENT_MODE:''},{LIFESTREAM_ACKNOWLEDGMENT_MODE:'always'},{LIFESTREAM_LOOKUP_ACKNOWLEDGMENT_DELAY_MS:'149'},{LIFESTREAM_LOOKUP_ACKNOWLEDGMENT_DELAY_MS:'501'},{LIFESTREAM_LOOKUP_ACKNOWLEDGMENT_DELAY_MS:'400.0'},{LIFESTREAM_LOOKUP_ACKNOWLEDGMENT_DELAY_MS:' 400'}])assert.throws(()=>serverAcknowledgmentPolicy(undefined,env),/acknowledgment/i);
  for(const options of [null,{mode:'always'},{lookupThresholdMs:149},{lookupThresholdMs:501},{lookupThresholdMs:400.5},{unknown:true}])assert.throws(()=>serverAcknowledgmentPolicy(options,{}),/acknowledgment/i);
});

test('ordinary authorized playback manifest adds bounded same-process calibration timestamp',{timeout:30000},async t=>{
  if(process.platform==='win32')return t.skip('Authentication safety-directory fsync requires pinned POSIX host.');
  const root=await mkdtemp(join(tmpdir(),'grounded-ack-host-'));
  const voice=await savedVoiceFixture(),config=loadProfile('test');
  config.providers.tts='voxcpm';config.ttsProfile=voice.profile;
  config.authority.authentication='local-password';config.storage={databasePath:':memory:',artifactDirectory:join(root,'artifacts')};
  const installerToken=randomBytes(32).toString('hex');
  const phrases=['I am listening.','Let me think.','One moment.','I hear you.','Let me consider that.'];
  t.mock.method(FixtureInferenceProvider.prototype,'generate',async function*(){yield {kind:'text',text:JSON.stringify(phrases)};yield {kind:'done'};});
 const qualifiedPriority={preemptionBoundMs:0,slotReleaseBoundMs:0,qualification:{signal:new AbortController().signal,expiresAt:Date.now()+60_000}};
 t.mock.method(VoxCpmProvider.prototype,'sharedBackgroundPriority',()=>qualifiedPriority);
 t.mock.method(FixtureInferenceProvider.prototype,'sharedBackgroundPriority',()=>qualifiedPriority);
  const app=createLifestreamServer({config,localAuth:{stateDirectory:join(root,'auth'),installerToken},audiencePrivacy:{},acknowledgmentPolicy:{mode:'lookup-only',lookupThresholdMs:160}});
  t.after(async()=>{try{await app.shutdown();}finally{await voice.close();await rm(root,{recursive:true,force:true});}});
  await app.start();
  app.providers.stt={async *transcribe(){assert.fail('manifest preload must not begin recognition');}};
  assert.deepEqual(app.acknowledgmentPolicy,{mode:'lookup-only',lookupThresholdMs:160});
  const base='http://127.0.0.1:'+app.address().port,headers={origin:base,'content-type':'application/json'};
  const call=(path,body,override={})=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...headers,...override},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const setup=await call('/api/auth/v1/setup',{username:'fixture-owner',password:'Synthetic-'+randomUUID(),installerToken});
  assert.equal(setup.status,201,await setup.clone().text());
  headers.cookie=setup.headers.get('set-cookie').split(';')[0];headers['x-lifestream-csrf']=(await setup.json()).session.csrfToken;
  const context=await call('/api/auth/v1/user-context');assert.equal(context.status,200);headers['x-lifestream-user-context']=(await context.json()).contextRef;
  const endpoint=await call('/api/runtime/v1/session-context',{expectedRevision:0,mode:'audio',audienceScope:'authenticatedSession',endpointClass:'desktopCompanion',bindingKey:randomUUID()});
  assert.ok(endpoint.ok,await endpoint.clone().text());
  const audience=await call('/api/runtime/v1/audience',{mode:'solo',seconds:300});assert.ok(audience.ok,await audience.clone().text());
  const api=async(path,body)=>{const response=await call(path,body);assert.ok(response.ok,await response.clone().text());return response.json();};
  const assistant=await api('/api/admin/v1/assistants',{displayName:'Synthetic manifest calibration'});
  await api('/api/admin/v1/assistants/'+assistant.assistantId+'/activate',{profileId:assistant.profile.profileId,expectedActiveRevision:null});
  const adminPath='/api/admin/v1/assistants/'+assistant.assistantId+'/acknowledgments',runtimePath='/api/runtime/v1/assistants/'+assistant.assistantId+'/acknowledgments';
  const initial=await api(adminPath);
  const unavailable=await call(runtimePath);assert.equal(unavailable.status,404,await unavailable.clone().text());assert.equal((await unavailable.json()).timing,undefined);
  await api(adminPath,{operation:'configure',expectedRevision:initial.revision,enabled:true,defaultTtlDays:5});
  let catalog;for(let i=0;i<150;i++){const response=await call(adminPath);catalog=await response.json();if(response.ok&&catalog.readyCount===5)break;if(!response.ok)assert.equal(catalog.message,'Catalog changed during manifest preparation.');await new Promise(r=>setTimeout(r,20));}
  assert.equal(catalog.readyCount,5);
  const before=performance.now(),response=await call(runtimePath),manifest=await response.json(),after=performance.now();
  assert.equal(response.status,200,JSON.stringify(manifest));
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.equal(manifest.clips.length,5);
  assert.deepEqual(Object.keys(manifest.timing).sort(),['clock','monotonicMs','timeOriginMs']);
  assert.equal(manifest.timing.clock,'server-performance-now/1');
  assert.equal(manifest.timing.timeOriginMs,performance.timeOrigin);
  assert.ok(manifest.timing.monotonicMs>=before&&manifest.timing.monotonicMs<=after);
  const denied=await call(runtimePath,undefined,{cookie:''});assert.equal(denied.status,401);
  assert.equal((await denied.json()).timing,undefined);
});

for(const mode of ['generic','lookup-only'])test('disabled research real cached acknowledgment '+mode,{timeout:30000},async t=>{
 const {WebSocket}=await import('ws'),{readSessionEndpoint}=await import('../src/runtime/session-context.ts');
 const root=await mkdtemp(join(tmpdir(),'disabled-ack-host-')),voice=await savedVoiceFixture(),config=loadProfile('test');
 config.providers.tts='voxcpm';config.ttsProfile=voice.profile;voice.state.distinctPcm=true;
 config.authority.authentication='local-password';config.storage={databasePath:':memory:',artifactDirectory:join(root,'artifacts')};
 const installerToken=randomBytes(32).toString('hex'),phrases=['I am listening.','Let me think.','One moment.','I hear you.','Let me consider that.'];
 t.mock.method(FixtureInferenceProvider.prototype,'generate',async function*(){yield {kind:'text',text:JSON.stringify(phrases)};yield {kind:'done'};});
 const qualifiedPriority={preemptionBoundMs:0,slotReleaseBoundMs:0,qualification:{signal:new AbortController().signal,expiresAt:Date.now()+60_000}};
 t.mock.method(VoxCpmProvider.prototype,'sharedBackgroundPriority',()=>qualifiedPriority);
 t.mock.method(FixtureInferenceProvider.prototype,'sharedBackgroundPriority',()=>qualifiedPriority);
 const app=createLifestreamServer({config,personalLists:true,mobileSchemaPlan:'calendar-consent/1',assistantUiMode:'disabled',localAuth:{stateDirectory:join(root,'auth'),installerToken},audiencePrivacy:{},acknowledgmentPolicy:{mode,lookupThresholdMs:150}});
 let socket;try{
  assert.equal(process.env.LIFESTREAM_GROUNDED_RESEARCH_CONFIG,undefined);assert.equal(app.groundedResearchConfig,undefined);assert.equal(app.assistantUiRuntime,undefined);
  await app.start();
  app.providers.stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Recap our morning conversation.'}};yield {kind:'terminal',outcome:'succeeded'};}};
  const base='http://127.0.0.1:'+app.address().port,headers={origin:base,'content-type':'application/json'};
  const call=(path,body)=>fetch(base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
  const setup=await call('/api/auth/v1/setup',{username:'fixture-owner',password:'Synthetic-'+randomUUID(),installerToken});assert.equal(setup.status,201);
  headers.cookie=setup.headers.get('set-cookie').split(';')[0];const {session}=await setup.json();headers['x-lifestream-csrf']=session.csrfToken;
  headers['x-lifestream-user-context']=(await(await call('/api/auth/v1/user-context')).json()).contextRef;
  const api=async(path,body)=>{const res=await call(path,body);assert.ok(res.ok,await res.clone().text());return res.json();};
  await api('/api/runtime/v1/session-context',{expectedRevision:0,mode:'audio',audienceScope:'authenticatedSession',endpointClass:'desktopCompanion',bindingKey:randomUUID()});
  await api('/api/runtime/v1/audience',{mode:'solo',seconds:300});
  const assistant=await api('/api/admin/v1/assistants',{displayName:'Synthetic cached acknowledgment'}),assistantId=assistant.assistantId;
  await api('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:assistant.profile.profileId,expectedActiveRevision:null});
  const adminPath='/api/admin/v1/assistants/'+assistantId+'/acknowledgments',initial=await api(adminPath);
  await api(adminPath,{operation:'configure',expectedRevision:initial.revision,enabled:true,defaultTtlDays:5});
  let catalog;for(let i=0;i<150;i++){const res=await call(adminPath);catalog=await res.json();if(res.ok&&catalog.readyCount===5)break;await new Promise(r=>setTimeout(r,20));}assert.equal(catalog.readyCount,5);
  const playbackPath='/api/runtime/v1/assistants/'+assistantId+'/acknowledgments';
  const preload=await api(playbackPath);assert.equal(preload.readyCount,5);
  for(const clip of preload.clips){
   const artifact=await call(playbackPath+'/audio/'+clip.audio.sha256);assert.equal(artifact.status,200);
   assert.equal((await artifact.arrayBuffer()).byteLength,clip.audio.bytes);
  }
  const preloadedTts=voice.requests.length;assert.equal(preloadedTts,5);
  let models=0;
  app.providers.inference={async *generate(){models++;await new Promise(resolve=>setTimeout(resolve,300));yield {kind:'text',text:JSON.stringify({version:'voice-response/1'})+'\n'+JSON.stringify({channel:'speech',text:'Here is the ordinary recap.'})+'\n'};yield {kind:'done'};}};
  const endpoint=readSessionEndpoint(app.database,session.sessionId),events=[];
  socket=new WebSocket(base.replace('http:','ws:')+'/api/runtime/v1/audio?userContextRef='+encodeURIComponent(headers['x-lifestream-user-context']),{headers:{origin:base,cookie:headers.cookie}});
  socket.on('message',raw=>events.push(JSON.parse(raw)));await new Promise((resolve,reject)=>{socket.once('open',resolve);socket.once('error',reject);});
  const audioInputId=randomUUID(),format={encoding:'pcm_s16le',sampleRateHz:16000,channels:1};
  socket.send(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId:session.sessionId,assistantId,expectedSessionRevision:endpoint.revision,endpointId:endpoint.endpoint.endpointId,audioInputId,format}}));
  const wait=async check=>{for(let i=0;i<500&&!check();i++)await new Promise(r=>setTimeout(r,10));assert.ok(check(),JSON.stringify(events));};
  await wait(()=>events.some(e=>e.type==='accepted'));
  socket.send(JSON.stringify({type:'frame',audioInputId,frame:{frameId:randomUUID(),sequence:0,format,sampleOffset:0,sampleCount:4800,dataBase64:Buffer.alloc(9600).toString('base64')}}));
  socket.send(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
  await wait(()=>events.some(e=>e.event?.payload.type==='terminal'));
  assert.equal(events.find(e=>e.event?.payload.type==='terminal').event.payload.state,'completed',JSON.stringify(events));
  assert.equal(models,1);assert.equal(events.filter(e=>e.type==='acknowledgment').length,mode==='generic'?1:0);assert.equal(events.filter(e=>e.type==='acknowledgmentRetired').length,mode==='generic'?1:0);
  assert.equal(voice.requests.length,preloadedTts+1,'the slow turn only synthesizes the answer');
  if(mode==='generic'){
   const offer=events.findIndex(e=>e.type==='acknowledgment');
   assert.ok(offer<events.findIndex(e=>e.type==='acknowledgmentRetired'));
   assert.equal(events[offer].catalog.revision,preload.revision);
   assert.equal(events[offer].catalog.binding,preload.binding);
  }
  assert.equal(events.filter(e=>e.type==='groundedCitation').length,0);
 }finally{socket?.terminate();await app.shutdown();await voice.close();await rm(root,{recursive:true,force:true});}
});
