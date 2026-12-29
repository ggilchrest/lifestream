import assert from 'node:assert/strict';
import test,{type TestContext} from 'node:test';
import {randomUUID} from 'node:crypto';
import {AsyncLocalStorage} from 'node:async_hooks';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Database} from '@lifestream/storage-sqlite';
import {UnderstandingWorkCoordinator} from '@lifestream/runtime/understanding/coordinator';
import {AcknowledgmentCatalogService,acknowledgmentPhrases,validateAcknowledgmentTrack,pcmAmplitudeAcknowledgmentAlignment,PCM_AMPLITUDE_CUE_SET,PCM_AMPLITUDE_ANALYSIS_REVISION,type AcknowledgmentAlignment,type AcknowledgmentVoice} from '../src/runtime/acknowledgments.ts';
import {DiscoveryAdministration} from '../src/admin/understanding.ts';
import {defaultVoiceSettings} from '../src/runtime/voice-settings.ts';
import {createLifestreamServer} from '../src/index.ts';
import {loadProfile} from '../src/config/loader.ts';
import {FixtureInferenceProvider} from '@lifestream/runtime/inference/fixture';
import {VoxCpmProvider} from '@lifestream/providers-voxcpm';
import {savedVoiceFixture} from './saved-voice-fixture.ts';
import {randomBytes,createHash} from 'node:crypto';

const phrases=['I am listening.','Let me think.','One moment.','I hear you.','Let me consider that.','Hmm.','I see.','All right.','Let me take a look.','Okay.'];
async function setup(t:any,paired=false){
 const root=await mkdtemp(join(tmpdir(),'ack-catalog-'));const cleanup:Array<()=>void>=[];const onCleanup=(close:()=>void)=>cleanup.push(close);t.after(async()=>{try{for(const close of cleanup.reverse())close();}finally{await rm(root,{recursive:true,force:true});}});const db=new Database({path:join(root,'state.sqlite')});db.migrate();let closed=false;const closeDatabase=()=>{if(!closed){db.close();closed=true;}};onCleanup(closeDatabase);
 const state={now:Date.parse('2026-09-01T10:00:00Z'),binding:'voice-1',llm:0,tts:0,alignment:0,fail:false,failAlignment:false,beforePublish:undefined as undefined|(()=>void),analysis:'analysis-1',pressure:true,current:true};
 const coordinator=new UnderstandingWorkCoordinator({now:()=>state.now,pressureAllowsWork:()=>state.pressure});
 const alignment=():AcknowledgmentAlignment=>({cueSet:'fixture-open-rest',analysisRevision:state.analysis,cues:['open','rest'],align:async(_audio,metadata)=>{state.alignment++;if(state.failAlignment)throw Error('alignment failed');return {schemaVersion:'1.0.0',cueSet:'fixture-open-rest',analysisRevision:state.analysis,timeUnit:'ms',timeOrigin:'audio-start',audioSha256:metadata.sha256,durationMs:metadata.durationMs,cues:[{startMs:0,endMs:metadata.durationMs,cue:'open'}]};}});
 const lease=()=>({owner:{},signal:new AbortController().signal,expiresAt:Date.now()+60_000});
 const inference=lease(),speech=lease();
 const host={now:()=>state.now,voice:()=>({settings:{...defaultVoiceSettings},voiceProfile:{voiceRef:'saved-voice:fixture',revision:1},binding:state.binding,language:'en',current:()=>state.current}),priority:()=>({preemptionBoundMs:0,slotReleaseBoundMs:0,inference,speech}),run:coordinator.run.bind(coordinator),propose:async()=>{state.llm++;return phrases;},synthesize:async(text:string)=>{state.tts++;if(state.fail)throw Error('synthesis failed');state.beforePublish?.();return Buffer.alloc(9600,phrases.indexOf(text)+1);},...(paired?{alignment,requiresSync:()=>true}:{} )};
 const service=new AcknowledgmentCatalogService(db,root,host);onCleanup(()=>service.close());const c=service.current('assistant').catalog;service.repository.configure('assistant',c.revision,true,5);
 return {root,db,state,service,host,coordinator,alignment,closeDatabase,onCleanup};
}
test('catalog generation publishes five complete pairs, survives restart and repairs only missing tracks',async t=>{
 const {state,service,host,root,closeDatabase,onCleanup}=await setup(t,true);await service.maintain('assistant');let m=await service.manifest('assistant');assert.equal(m.readyCount,5);assert.equal(m.synchronizedReadyCount,5);assert.equal(state.llm,1);assert.equal(state.tts,5);
 const oldBinding=m.binding;assert.ok(service.eligible('assistant'));state.analysis='analysis-2';assert.equal(service.eligible('assistant'),null,'analysis changes fence the published manifest before repair');assert.notEqual((await service.manifest('assistant')).binding,oldBinding);
 const previous=m.clips.map(c=>({id:c.id,audio:c.audio,expiresAt:c.expiresAt}));service.close();closeDatabase();const reopened=new Database({path:join(root,'state.sqlite')});reopened.migrate();onCleanup(()=>reopened.close());const restarted=new AcknowledgmentCatalogService(reopened,root,host);onCleanup(()=>restarted.close());state.analysis='analysis-2';await restarted.maintain('assistant');m=await restarted.manifest('assistant');assert.equal(state.tts,5);assert.equal(state.llm,1);assert.equal(state.alignment,10);assert.deepEqual(m.clips.map(c=>({id:c.id,audio:c.audio,expiresAt:c.expiresAt})),previous);
});
test('overdue clips remain ready, one oldest rotates per UTC day across concurrency, restart and missed days',async t=>{
 const {state,service,host,root,closeDatabase,onCleanup}=await setup(t,true);await service.maintain('assistant');const original=service.repository.get('assistant')!,oldest=[...original.clips].sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id))[0]!;
 state.now+=6*86400000;assert.equal((await service.manifest('assistant')).readyCount,5);await Promise.all([service.maintain('assistant'),service.maintain('assistant')]);let c=service.repository.get('assistant')!;assert.equal(c.clips.length,5);assert.ok(!c.clips.some(x=>x.id===oldest.id));assert.equal(state.tts,6);const ids=c.clips.map(x=>x.id);
 service.close();closeDatabase();const reopened=new Database({path:join(root,'state.sqlite')});reopened.migrate();onCleanup(()=>reopened.close());const restarted=new AcknowledgmentCatalogService(reopened,root,host);onCleanup(()=>restarted.close());await restarted.maintain('assistant');assert.deepEqual(restarted.repository.get('assistant')!.clips.map(x=>x.id),ids);state.now+=10*86400000;await restarted.maintain('assistant');c=restarted.repository.get('assistant')!;assert.equal(c.clips.length,5);assert.equal(state.tts,7);assert.equal(c.clips.filter(x=>ids.includes(x.id)).length,4);
});
test('failed synthesis or alignment and concurrent pin retain the old usable pool',async t=>{
 const {state,service}=await setup(t,true);await service.maintain('assistant');const original=service.repository.get('assistant')!,ids=original.clips.map(x=>x.id);state.now+=6*86400000;
 state.fail=true;await service.maintain('assistant');assert.deepEqual(service.repository.get('assistant')!.clips.map(x=>x.id),ids);state.fail=false;state.failAlignment=true;await service.maintain('assistant');assert.equal((await service.manifest('assistant')).synchronizedReadyCount,5);assert.deepEqual(service.repository.get('assistant')!.clips.map(x=>x.id),ids);state.failAlignment=false;
 const oldest=[...original.clips].sort((a,b)=>a.createdAt.localeCompare(b.createdAt)||a.id.localeCompare(b.id))[0]!;state.beforePublish=()=>{state.beforePublish=undefined;const c=service.repository.get('assistant')!;service.repository.edit('assistant',c.revision,oldest.id,oldest.revision,null,state.now);};await service.maintain('assistant');const next=service.repository.get('assistant')!;assert.deepEqual(next.clips.map(x=>x.id),ids);assert.equal(next.clips.find(x=>x.id===oldest.id)?.expiresAt,null);assert.equal(next.lastSweepDay,null);
});
test('missing audio refills only deficits; voice changes fence favorites; disabled catalogs do no work',async t=>{
 const {state,service,root}=await setup(t);await service.maintain('assistant');const old=service.repository.get('assistant')!;await writeFile(join(root,'acknowledgments',old.clips[0]!.audio.sha256),'broken');await rm(join(root,'acknowledgments',old.clips[1]!.audio.sha256));assert.equal((await service.manifest('assistant')).readyCount,3);
 await service.maintain('assistant');assert.equal((await service.manifest('assistant')).readyCount,5);assert.equal(state.tts,7);let c=service.repository.get('assistant')!;service.repository.edit('assistant',c.revision,c.clips[0]!.id,c.clips[0]!.revision,null,state.now);state.binding='voice-2';assert.equal((await service.manifest('assistant')).readyCount,0);await service.maintain('assistant');assert.equal((await service.manifest('assistant')).readyCount,5);assert.equal(state.tts,12);c=service.repository.get('assistant')!;service.repository.configure('assistant',c.revision,false,10);state.now+=20*86400000;await service.maintain('assistant');assert.equal(state.tts,12);
});
test('foreground admission suppresses maintenance and aborts work already preparing audio',async t=>{
 const {service,state,coordinator,host}=await setup(t);let release=coordinator.foregroundStarted();await service.maintain('assistant');assert.equal(state.llm,0);assert.equal(state.tts,0);release();
 const synthesize=host.synthesize;
 let entered!:()=>void,finish!:()=>void;const started=new Promise<void>(r=>{entered=r;}),settled=new Promise<void>(r=>{finish=r;});
 let cancelled=false;Object.assign(host,{synthesize:async(_text:string,_voice:unknown,signal:AbortSignal)=>{
  state.tts++;signal.addEventListener('abort',()=>{cancelled=true;},{once:true});entered();
  await settled;return Buffer.alloc(9600);
 }});
 const pending=service.maintain('assistant');await started;release=coordinator.foregroundStarted();
 try{
  assert.ok(cancelled);assert.equal(coordinator.canPrepareForeground(),false,'the app must retain its background slot until cancellation settles');
 }finally{finish();await pending;}
 assert.ok(coordinator.canPrepareForeground());
 assert.equal((await service.manifest('assistant')).readyCount,0);release();
 host.synthesize=synthesize;await service.maintain('assistant');assert.equal((await service.manifest('assistant')).readyCount,5);
});
test('foreground cancels proposal before TTS and releases the coordinator for refill',async t=>{
 const {service,state,host,coordinator}=await setup(t);
 const original=host.propose;
 let entered!:()=>void;const started=new Promise<void>(resolve=>{entered=resolve;});
 Object.assign(host,{propose:async(_voice:unknown,signal:AbortSignal)=>{
  entered();await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));
  return phrases;
 }});
 const pending=service.maintain('assistant');await started;
 const release=coordinator.foregroundStarted();await pending;
 const stopped=await service.manifest('assistant');
 assert.equal(stopped.maintenance,'foregroundPreempted');assert.equal(stopped.readyCount,0);assert.equal(state.tts,0);
 assert.ok(coordinator.canPrepareForeground());release();
 host.propose=original;await service.maintain('assistant');
 assert.equal((await service.manifest('assistant')).readyCount,5);
});
for(const change of ['voice','pressure','priority'] as const)test(`proposal cannot cross a ${change} change into TTS`,async t=>{
 const {service,state,host,coordinator}=await setup(t);
 const priority=host.priority;
 host.propose=async()=>{
  if(change==='voice')state.current=false;
  if(change==='pressure')state.pressure=false;
  if(change==='priority')Object.assign(host,{priority:()=>undefined});
  return phrases;
 };
 await service.maintain('assistant');
 assert.equal(state.tts,0);assert.equal(service.repository.get('assistant')!.clips.length,0);
 state.current=true;state.pressure=true;host.priority=priority;
 assert.ok(coordinator.isIdle());
});
test('administration preserves indefinite expiry and rejects stale and invalid edits',async t=>{
 const {service,state}=await setup(t);await service.maintain('assistant');let c=service.repository.get('assistant')!,clip=c.clips[0]!;assert.throws(()=>service.repository.configure('assistant',c.revision,true,0));assert.throws(()=>service.repository.configure('assistant',c.revision,true,1.5));c=service.repository.edit('assistant',c.revision,clip.id,clip.revision,null,state.now);assert.equal(c.clips[0]!.expiresAt,null);assert.throws(()=>service.repository.edit('assistant',c.revision,clip.id,clip.revision,'remove',state.now));clip=c.clips[0]!;c=service.repository.edit('assistant',c.revision,clip.id,clip.revision,new Date(state.now+86400000).toISOString(),state.now);assert.notEqual(c.clips[0]!.expiresAt,null);c=service.repository.edit('assistant',c.revision,clip.id,c.clips[0]!.revision,'remove',state.now);assert.equal(c.clips.length,4);await service.maintain('assistant');assert.equal((await service.manifest('assistant')).readyCount,5);
});
test('proposal and viseme validation reject duplicate, action-success and malformed timing claims',()=>{
 assert.deepEqual(acknowledgmentPhrases(['I am listening.','I am listening.','Done.','I saved your file.','Everything is safe.','I will do it.','x '.repeat(9)+'.','[bad].']),['I am listening.']);
 const audio={sha256:'a'.repeat(64),bytes:9600,format:'pcm_s16le' as const,sampleRateHz:48000 as const,channels:1 as const,durationMs:100},alignment={cueSet:'set',analysisRevision:'rev',cues:['open']},track={schemaVersion:'1.0.0',cueSet:'set',analysisRevision:'rev',timeUnit:'ms',timeOrigin:'audio-start',audioSha256:audio.sha256,durationMs:100,cues:[{startMs:0,endMs:100,cue:'open'}]};assert.ok(validateAcknowledgmentTrack(track,audio,alignment));
 for(const patch of [{audioSha256:'b'.repeat(64)},{timeOrigin:'request-start'},{cueSet:'other'},{cues:[{startMs:0,endMs:101,cue:'open'}]},{cues:[{startMs:NaN,endMs:10,cue:'open'}]},{cues:[{startMs:0,endMs:80,cue:'open'},{startMs:60,endMs:90,cue:'open'}]}])assert.throws(()=>validateAcknowledgmentTrack({...track,...patch},audio,alignment));
});
test('authenticated catalog APIs prepare in the background and fence audience, revisions and foreign artifacts',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ack-http-'));let app:ReturnType<typeof createLifestreamServer>|undefined;const fixture=await savedVoiceFixture();const original=FixtureInferenceProvider.prototype.generate,requests:any[]=[];t.after(async()=>{try{await app?.shutdown();}finally{FixtureInferenceProvider.prototype.generate=original;await fixture.close();await rm(root,{recursive:true,force:true});}});
 FixtureInferenceProvider.prototype.generate=async function*(request){requests.push(request);yield {kind:'text',text:JSON.stringify(phrases)};yield {kind:'done'};};
 fixture.state.distinctPcm=true;
 const config=loadProfile('test');config.providers.tts='voxcpm';config.ttsProfile=fixture.profile;config.authority.authentication='local-password';config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
 const installerToken=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex');
 const options={config,audiencePrivacy:{},localAuth:{stateDirectory:join(root,'safety'),installerToken},acknowledgmentAlignment:pcmAmplitudeAcknowledgmentAlignment,acknowledgmentRequiresSync:()=>true,personalLists:true,mobileSchemaPlan:'calendar-consent/1' as const,assistantUiMode:'disabled' as const};
 app=createLifestreamServer(options);await app.start();
 let base=`http://127.0.0.1:${app.address().port}`,cookie='',csrf='';const call=(path:string,body?:unknown,headers={})=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{origin:base,cookie,'content-type':'application/json','x-lifestream-csrf':csrf,...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const privateSession=async(response:Response,expectedStatus:number)=>{
  assert.equal(response.status,expectedStatus,await response.clone().text());
  cookie=response.headers.get('set-cookie')!.split(';')[0]!;csrf=(await response.json()).session.csrfToken;
  const endpoint=await (await call('/api/runtime/v1/session-context')).json();
  assert.equal((await call('/api/runtime/v1/session-context',{expectedRevision:endpoint.revision,mode:'text',audienceScope:'authenticatedSession'})).status,200);
  assert.equal((await call('/api/runtime/v1/audience',{mode:'solo',seconds:300})).status,200);
 };
 const schema=async()=>{
  const readiness=await call('/health/ready');assert.equal(readiness.status,200);
  const {migrations}=await readiness.json();assert.equal(migrations.applied,85);assert.equal(Math.max(...migrations.ids),95);
 };
 await schema();
 await privateSession(await call('/api/auth/v1/setup',{username:'synthetic-owner',password,installerToken}),201);
 const a=await (await call('/api/admin/v1/assistants',{displayName:'Synthetic acknowledgment Assistant'})).json(),assistantPath=`/api/admin/v1/assistants/${a.assistantId}`;
 assert.equal((await call(assistantPath+'/activate',{profileId:a.profile.profileId,expectedActiveRevision:null})).status,200);
 const voicePath=assistantPath+'/voices',description='Synthetic saved voice',voiceResponse=await call(voicePath,{label:'Fixture voice',language:'en',settings:{...defaultVoiceSettings,description,seed:4}});
 assert.equal(voiceResponse.status,201,await voiceResponse.clone().text());const {voice}=await voiceResponse.json();
 assert.equal((await call(voicePath+'/activate',{voiceRef:voice.voiceRef,expectedVoiceRevision:voice.revision,expectedReferenceSha256:null,expectedActiveRevision:1})).status,200);
 const path=assistantPath+'/acknowledgments';let state=await (await call(path)).json();assert.equal(state.enabled,false);assert.equal(state.readyCount,0);assert.equal(requests.length,0);
 const enable={operation:'configure',expectedRevision:state.revision,enabled:true,defaultTtlDays:5};assert.equal((await call(path,enable,{'x-lifestream-csrf':'wrong'})).status,403);
 const blocked=await call(path,enable);assert.equal(blocked.status,200);assert.equal((await blocked.json()).maintenance,'providerPriorityUnverified');
 let firstEnable=await (await call(path)).json();
 assert.equal(firstEnable.enabled,true);assert.equal(firstEnable.readyCount,0);
 assert.equal(firstEnable.maintenance,'providerPriorityUnverified');assert.equal(requests.length,0);assert.equal(fixture.requests.length,0);
 // Synthetic qualification applies only to this loopback adapter exercise.
 let speechPriority={preemptionBoundMs:0,slotReleaseBoundMs:251};
 const speechQualification={signal:new AbortController().signal,expiresAt:Date.now()+60_000};
 const modelQualification={signal:new AbortController().signal,expiresAt:Date.now()+60_000};
 t.mock.method(VoxCpmProvider.prototype,'sharedBackgroundPriority',()=>({...speechPriority,qualification:speechQualification}));
 let modelPriority:{preemptionBoundMs:number;slotReleaseBoundMs:number}|undefined={preemptionBoundMs:0,slotReleaseBoundMs:0};
 t.mock.method(FixtureInferenceProvider.prototype,'sharedBackgroundPriority',()=>modelPriority&&({...modelPriority,qualification:modelQualification}));
 const checkBlocked=async()=>{
  const response=await call(path,{...enable,expectedRevision:firstEnable.revision});
  assert.equal(response.status,200);firstEnable=await response.json();
  assert.equal(firstEnable.maintenance,'providerPriorityUnverified');assert.equal(firstEnable.readyCount,0);
  assert.equal(requests.length,0);assert.equal(fixture.requests.length,0);
 };
 await checkBlocked();
 speechPriority={preemptionBoundMs:0,slotReleaseBoundMs:0};
 modelPriority=undefined;await checkBlocked();
 modelPriority={preemptionBoundMs:11,slotReleaseBoundMs:0};await checkBlocked();
 modelPriority={preemptionBoundMs:0,slotReleaseBoundMs:0};
 const started=performance.now();
 assert.equal((await call(path,{...enable,expectedRevision:firstEnable.revision})).status,200);
 for(let i=0;i<100;i++){state=await (await call(path)).json();if(state.readyCount===5)break;await new Promise(r=>setTimeout(r,20));}assert.equal(state.readyCount,5);assert.equal(state.synchronizedReadyCount,5);assert.equal(state.alignment,'configured');assert.equal(requests.length,1);assert.equal(fixture.requests.length,5);assert.doesNotMatch(JSON.stringify(state),/voiceDesign|dataBase64|transcript|Synthetic acknowledgment Assistant/);
 assert.equal(new Set(state.clips.map((clip:any)=>clip.audio.sha256)).size,5);
 assert.ok(fixture.requests.every(request=>request.voiceDesign.description===description&&request.voiceDesign.seed===4));
 t.diagnostic(`Synthetic HTTP first fill 0 → 5 in ${Math.round(performance.now()-started)} ms`);
 const request=requests[0];for(const kind of ['preparedMemory','worldContext','conversation'])assert.doesNotMatch(request.sections.find((s:any)=>s.kind===kind).content,/Synthetic acknowledgment/);assert.equal(request.scope.assistantId,'acknowledgment-catalog');
 const artifact=path+'/audio/'+state.clips[0].audio.sha256;assert.equal((await call(artifact)).status,200);assert.equal((await call(path+'/audio/'+'a'.repeat(64))).status,404);assert.equal((await call(path,enable)).status,422,'stale config cannot overwrite new catalog');
 const oldIds=state.clips.map((clip:any)=>clip.id);const {activeProfileRevision}=await (await call(voicePath)).json();
 const revised=await (await call(assistantPath+'/revisions',{...a.profile,expectedRevision:activeProfileRevision,displayName:'Revised synthetic Assistant'})).json();
 assert.equal((await call(assistantPath+'/activate',{profileId:revised.profile.profileId,expectedActiveRevision:activeProfileRevision})).status,200);
 for(let i=0;i<100;i++){state=await (await call(path)).json();if(state.readyCount===5&&!state.clips.some((clip:any)=>oldIds.includes(clip.id)))break;await new Promise(r=>setTimeout(r,20));}
 assert.equal(state.readyCount,5);assert.ok(!state.clips.some((clip:any)=>oldIds.includes(clip.id)),'general profile activation refills without an hourly wait');assert.equal(fixture.requests.length,10);
 const persisted=state.clips;
 await app.shutdown();app=createLifestreamServer(options);await app.start();base=`http://127.0.0.1:${app.address().port}`;
 await schema();
 await privateSession(await call('/api/auth/v1/sign-in',{username:'synthetic-owner',password}),200);
 assert.deepEqual((await (await call(path)).json()).clips,persisted);assert.equal(fixture.requests.length,10);
 await call('/api/runtime/v1/audience',{mode:'shared',seconds:300});assert.equal((await call(path)).status,403);assert.equal((await call(artifact)).status,403);await call('/api/auth/v1/sign-out',{});assert.equal((await call(path)).status,401);
});

test('acknowledgment synthesis projects both saved modes and retains source reference',async()=>{
 const {synthesizeAcknowledgment}=await import('../src/admin/acknowledgments.ts');for(const mode of ['reference','continuation'] as const){const reference={sampleRateHz:16000 as const,dataBase64:Buffer.alloc(64000,9).toString('base64'),transcript:'Synthetic source',consent:true as const},settings={...defaultVoiceSettings,seed:9,reference,conditioningMode:mode},designs:any[]=[],provider:any={withVoiceDesign(v:any){designs.push(v);return this;},async *synthesizeAcknowledgment(){yield {kind:'data',frame:{sequence:0,sampleOffset:0,sampleCount:10,format:{encoding:'pcm_s16le',sampleRateHz:48000,channels:1},dataBase64:Buffer.alloc(20).toString('base64')}};yield {kind:'terminal',outcome:'succeeded',frameCount:1,outputSamples:10};}};await synthesizeAcknowledgment(provider,'Listening.',{settings,voiceProfile:{voiceRef:'synthetic',revision:1},binding:'fixture',language:'en',current:()=>true},new AbortController().signal);assert.equal(designs[0].reference.transcript,mode==='reference'?'':'Synthetic source');assert.equal(designs[0].reference.dataBase64,reference.dataBase64);assert.equal(settings.reference.transcript,'Synthetic source');}
});
test('ordinary playback projection is narrow, current, digest checked and never refills',async t=>{
 const {service,state,root}=await setup(t,true);await service.maintain('assistant');let scope=true;
 const check=()=>{if(!scope)throw Error('revoked');};
 const m=await service.playbackManifest('assistant',check);assert.ok(m);assert.equal(m.readyCount,5);assert.equal(m.synchronizedReadyCount,5);
 assert.equal(new Set(m.clips.map(c=>c.audio.sha256)).size,5);assert.ok(m.clips.every(c=>!('text' in c)&&c.audio.sampleRateHz===48000&&c.audio.channels===1));
 const c=m.clips[0]!;assert.equal((await service.playbackArtifact('assistant','audio',c.audio.sha256,check))?.length,c.audio.bytes);
 assert.equal((await service.playbackArtifact('assistant','visemes',c.visemes!.sha256,check))?.length,c.visemes!.bytes);
 assert.equal(await service.playbackArtifact('assistant','audio','f'.repeat(64),check),null);
 let scopeChecks=0;await assert.rejects(service.playbackArtifact('assistant','audio',c.audio.sha256,()=>{if(++scopeChecks===2)throw Error('revoked during read');}),/revoked/);
 scope=false;await assert.rejects(service.playbackManifest('assistant',check),/revoked/);scope=true;
 await writeFile(join(root,'acknowledgments',c.audio.sha256),'corrupt');assert.equal(await service.playbackArtifact('assistant','audio',c.audio.sha256,check),null);
 assert.equal((await service.playbackManifest('assistant',check))?.readyCount,4);
 state.binding='voice-replaced';assert.equal(await service.playbackArtifact('assistant','audio',m.clips[1]!.audio.sha256,check),null);assert.equal(await service.playbackManifest('assistant',check),null);
 assert.equal(state.tts,5);assert.equal(state.llm,1);assert.equal(service.repository.get('assistant')!.binding,'voice-1','ordinary playback cannot mutate saved catalog');
});

test('explicit PCM amplitude catalog pairs five distinct real energy tracks and fences mapping races',async t=>{
 const {service,host,state}=await setup(t,true);
 const amplitude=pcmAmplitudeAcknowledgmentAlignment();
 let alignment:AcknowledgmentAlignment|undefined=amplitude;
 host.alignment=()=>alignment!;
 host.synthesize=async text=>{
  state.tts++;const bytes=Buffer.alloc(7680),offset=phrases.indexOf(text)+1;
  for(let i=0;i<3840;i++)bytes.writeInt16LE([0,1000,4000,10000][Math.floor(i/960)]!+offset,i*2);
  return bytes;
 };
 await service.maintain('assistant');
 const manifest=await service.playbackManifest('assistant',()=>{});assert.ok(manifest);
 assert.equal(manifest.readyCount,5);assert.equal(manifest.synchronizedReadyCount,5);assert.equal(new Set(manifest.clips.map(c=>c.audio.sha256)).size,5);
 for(const clip of manifest.clips){
  assert.equal(clip.visemes?.cueSet,PCM_AMPLITUDE_CUE_SET);assert.equal(clip.visemes?.analysisRevision,PCM_AMPLITUDE_ANALYSIS_REVISION);
  const audio=await service.playbackArtifact('assistant','audio',clip.audio.sha256,()=>{}),raw=await service.playbackArtifact('assistant','visemes',clip.visemes!.sha256,()=>{});
  assert.ok(audio&&raw);assert.equal(createHash('sha256').update(raw).digest('hex'),clip.visemes!.sha256);
  const track=JSON.parse(raw.toString());assert.deepEqual(track,await amplitude.align(audio,clip.audio,new AbortController().signal));
  assert.deepEqual(track.cues,[{startMs:0,endMs:20,cue:'rest'},{startMs:20,endMs:40,cue:'low'},{startMs:40,endMs:60,cue:'medium'},{startMs:60,endMs:80,cue:'high'}]);
  assert.throws(()=>validateAcknowledgmentTrack({...track,cues:track.cues.slice(1)},clip.audio,amplitude));
  assert.throws(()=>validateAcknowledgmentTrack({...track,cues:track.cues.map((cue:any,index:number)=>index===0?{...cue,cue:'phoneme-A'}:cue)},clip.audio,amplitude));
  assert.throws(()=>validateAcknowledgmentTrack({...track,analysisRevision:'different'},clip.audio,amplitude));
  await assert.rejects(amplitude.align(audio,{...clip.audio,sha256:'0'.repeat(64)},new AbortController().signal),/binding/);
  const controller=new AbortController();controller.abort();await assert.rejects(amplitude.align(audio,clip.audio,controller.signal),/cancelled/);
 }
 const originalBytes=service.bytes.bind(service);let replaced=false;
 service.bytes=async(...args)=>{const bytes=await originalBytes(...args);if(!replaced){replaced=true;alignment={...amplitude,analysisRevision:'different'};}return bytes;};
 assert.equal(await service.playbackManifest('assistant',()=>{}),null,'an alignment change withholds the manifest');
 assert.equal(service.eligible('assistant'),null);
 assert.equal(await service.playbackArtifact('assistant','visemes',manifest.clips[0]!.visemes!.sha256,()=>{}),null);
 assert.equal(state.tts,5,'mapping race and playback do not synthesize');
});

test('cached PCM repair is independent of shared provider bounds but generation is not',async t=>{
 const {service,host,state,root,db,closeDatabase,onCleanup}=await setup(t,true);
 state.now=Date.now();
 host.alignment=()=>undefined as unknown as AcknowledgmentAlignment;
 await service.maintain('assistant');const before=service.repository.get('assistant')!;
 const amplitude=pcmAmplitudeAcknowledgmentAlignment();host.alignment=()=>amplitude;
 host.priority=()=>undefined as unknown as ReturnType<typeof host.priority>;
 state.llm=state.tts=0;
 const discovery=new DiscoveryAdministration(db,{snapshot:()=>({boundary:'synthetic',configuration:undefined}),evidenceAllowed:()=>false,sourceAllowed:()=>false,forget:()=> 'missing',changed:()=>{}});onCleanup(()=>discovery.close());host.run=discovery.runBackground.bind(discovery);
 await service.maintain('assistant');let m=await service.manifest('assistant');assert.equal(m.readyCount,5);assert.equal(m.synchronizedReadyCount,5);
 assert.deepEqual(m.clips.map(({id,audio,text,createdAt,expiresAt})=>({id,audio,text,createdAt,expiresAt})),before.clips.map(({id,audio,text,createdAt,expiresAt})=>({id,audio,text,createdAt,expiresAt})));
 assert.equal(state.llm,0);assert.equal(state.tts,0);
 discovery.close();service.close();closeDatabase();const reopened=new Database({path:join(root,'state.sqlite')});reopened.migrate();onCleanup(()=>reopened.close());const restarted=new AcknowledgmentCatalogService(reopened,root,host);onCleanup(()=>restarted.close());
 assert.equal((await restarted.manifest('assistant')).synchronizedReadyCount,5);
 const restartedDiscovery=new DiscoveryAdministration(reopened,{snapshot:()=>({boundary:'synthetic',configuration:undefined}),evidenceAllowed:()=>false,sourceAllowed:()=>false,forget:()=> 'missing',changed:()=>{}});onCleanup(()=>restartedDiscovery.close());host.run=restartedDiscovery.runBackground.bind(restartedDiscovery);
 const due=restarted.repository.get('assistant')!;restarted.repository.update('assistant',due.revision,c=>{c.clips[0]!.expiresAt=new Date(state.now-1).toISOString();});await restarted.maintain('assistant');m=await restarted.manifest('assistant');assert.equal(m.synchronizedReadyCount,5);assert.equal(m.maintenance,'providerPriorityUnverified');assert.equal(restarted.repository.get('assistant')!.lastSweepDay,null);
 const c=restarted.repository.get('assistant')!,clip=c.clips[0]!;restarted.repository.edit('assistant',c.revision,clip.id,clip.revision,'remove',state.now);await restarted.maintain('assistant');m=await restarted.manifest('assistant');assert.equal(m.readyCount,4);assert.equal(m.synchronizedReadyCount,4);assert.equal(m.maintenance,'providerPriorityUnverified');assert.equal(state.llm,0);assert.equal(state.tts,0);
});

test('local PCM repair rejects same-label injected aligners',async t=>{
 const {service,host,state}=await setup(t,true);host.alignment=()=>undefined as unknown as AcknowledgmentAlignment;await service.maintain('assistant');
 const before=service.repository.get('assistant')!,amplitude=pcmAmplitudeAcknowledgmentAlignment();let invoked=0;
 host.alignment=()=>({...amplitude,align:async(...args)=>{invoked++;return amplitude.align(...args);}});
 host.priority=()=>undefined as unknown as ReturnType<typeof host.priority>;
 await service.maintain('assistant');assert.equal(invoked,0);assert.deepEqual(service.repository.get('assistant'),before);assert.equal((await service.manifest('assistant')).maintenance,'providerPriorityUnverified');
});

for(const race of ['foreground','cancel','pressure','deadline','voice','revoked','mapping','disable','remove','replace','audio','close','cas','pin','extend'] as const)test('bounded local PCM repair: '+race,async t=>{
 const {service,host,state,coordinator,root}=await setup(t,true);
 host.alignment=()=>undefined as unknown as AcknowledgmentAlignment;
 host.synthesize=async text=>{state.tts++;return Buffer.alloc(288000,phrases.indexOf(text)+1);};
 await service.maintain('assistant');const before=service.repository.get('assistant')!,target=before.clips[0]!;
 const amplitude=pcmAmplitudeAcknowledgmentAlignment();host.alignment=()=>amplitude;host.priority=()=>undefined as unknown as ReturnType<typeof host.priority>;state.llm=state.tts=0;
 let release:(()=>void)|undefined,changed=false,inLocalStage=false;
 const originalBytes=service.bytes.bind(service);service.bytes=async(...args)=>{const bytes=await originalBytes(...args);if(race==='foreground'&&inLocalStage&&!changed){setImmediate(()=>{changed=true;release=coordinator.foregroundStarted();});}return bytes;};
 const originalRun=host.run;
 // Observe the real coordinator's first stage, not a mocked publication.
 host.run=work=>originalRun({...work,steps:work.steps.map((step,index)=>async signal=>{
   if(index!==0||changed)return step(signal);
   if(race==='foreground'){inLocalStage=true;try{return await step(signal);}finally{inLocalStage=false;}}
   if(race==='cas'){changed=true;const update=service.repository.update.bind(service.repository);service.repository.update=(assistant,revision,change)=>{service.repository.update=update;update(assistant,revision,c=>{c.clips[1]!.expiresAt=null;c.clips[1]!.revision++;});return update(assistant,revision,change);};return step(signal);}
   const pending=step(signal);void pending.catch(()=>{});
   // Newly arriving work, while the max-length local stage is awaiting I/O.
   await new Promise<void>(resolve=>setImmediate(resolve));
   changed=true;
   const c=service.repository.get('assistant')!,member=c.clips[0]!;
   switch(race){
    case 'cancel':assert.ok(coordinator.cancel('acknowledgment:assistant'));break;
    case 'pressure':state.pressure=false;break;
    case 'deadline':state.now+=45001;break;
    case 'voice':state.binding='replaced';break;
    case 'revoked':state.current=false;break;
    case 'mapping':host.alignment=()=>({...amplitude});break;
    case 'disable':service.repository.configure('assistant',c.revision,false,5);break;
    case 'remove':service.repository.edit('assistant',c.revision,member.id,member.revision,'remove',state.now);break;
    case 'replace':service.repository.update('assistant',c.revision,x=>{x.clips[0]!.audio={...x.clips[1]!.audio};});break;
    case 'audio':await pending;await writeFile(join(root,'acknowledgments',target.audio.sha256),'corrupt');break;
    case 'close':service.close();break;
    case 'pin':service.repository.edit('assistant',c.revision,member.id,member.revision,null,state.now);break;
    case 'extend':service.repository.edit('assistant',c.revision,member.id,member.revision,new Date(state.now+10*86400000).toISOString(),state.now);break;
   }
   return pending;
 })});
 try{await service.maintain('assistant');}finally{release?.();}
 assert.ok(changed);assert.equal(state.llm,0);assert.equal(state.tts,0);
 const after=service.repository.get('assistant')!,member=after.clips.find(c=>c.id===target.id);
 if(race==='pin'||race==='extend'){
   assert.ok(member?.visemes);assert.equal(member.expiresAt,race==='pin'?null:new Date(state.now+10*86400000).toISOString());assert.deepEqual(member.audio,target.audio);assert.equal(member.revision,target.revision+2);
 }else assert.equal(member?.visemes,undefined);
 assert.equal(after.lastSweepDay,before.lastSweepDay);
});

test('ordinary server catalog repairs cached PCM with unverified provider priority',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ack-local-host-')),fixture=await savedVoiceFixture(),config=loadProfile('test');
 config.providers.tts='voxcpm';config.ttsProfile=fixture.profile;config.authority.authentication='local-password';config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
 const installerToken=randomBytes(32).toString('hex'),previous=process.env.LIFESTREAM_ACKNOWLEDGMENT_ALIGNMENT;
 process.env.LIFESTREAM_ACKNOWLEDGMENT_ALIGNMENT='pcm-amplitude-v1';
 let app:ReturnType<typeof createLifestreamServer>|undefined;
 t.after(async()=>{try{await app?.shutdown();}finally{if(previous===undefined)delete process.env.LIFESTREAM_ACKNOWLEDGMENT_ALIGNMENT;else process.env.LIFESTREAM_ACKNOWLEDGMENT_ALIGNMENT=previous;await fixture.close();await rm(root,{recursive:true,force:true});}});
 let llm=0;t.mock.method(FixtureInferenceProvider.prototype,'generate',async function*(){llm++;yield {kind:'done' as const};});
 app=createLifestreamServer({config,audiencePrivacy:{},localAuth:{stateDirectory:join(root,'safety'),installerToken}});await app.start();
 const base='http://127.0.0.1:'+app.address().port,headers:Record<string,string>={origin:base,'content-type':'application/json'};
 const call=async(path:string,body?:unknown)=>{const response=await fetch(base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});assert.ok(response.ok,await response.clone().text());return response;};
 const setup=await call('/api/auth/v1/setup',{username:'synthetic-owner',password:randomBytes(32).toString('hex'),installerToken});headers.cookie=setup.headers.get('set-cookie')!.split(';')[0]!;headers['x-lifestream-csrf']=(await setup.json()).session.csrfToken;
 await call('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession'});await call('/api/runtime/v1/audience',{mode:'solo',seconds:300});
 const assistant=await (await call('/api/admin/v1/assistants',{displayName:'Synthetic cached PCM'})).json(),id=assistant.assistantId;
 await call('/api/admin/v1/assistants/'+id+'/activate',{profileId:assistant.profile.profileId,expectedActiveRevision:null});
 // Synthetic provider health only; the unmodified host computes unavailable
 // shared bounds, and no model/provider traffic is allowed during repair.
 const registry=app['providers'];registry.providers.inference={...registry.providers.inference!,fixture:false};
 const {providerPriorityBounds}=await import('../src/composition/providers.ts');assert.equal(providerPriorityBounds(config,registry.providers.inference),undefined);
 const service=app['acknowledgments'],catalog=service.current(id).catalog,dir=join(config.storage.artifactDirectory,'acknowledgments');await import('node:fs/promises').then(fs=>fs.mkdir(dir,{recursive:true}));
 const clips=[];
 for(let i=0;i<5;i++){
   const audio=Buffer.alloc(288000,i+1),sha256=createHash('sha256').update(audio).digest('hex');await writeFile(join(dir,sha256),audio);
   clips.push({id:'synthetic-'+i,revision:1,text:phrases[i]!,createdAt:new Date(Date.now()-1000).toISOString(),expiresAt:new Date(Date.now()+86400000).toISOString(),audio:{sha256,bytes:audio.length,format:'pcm_s16le' as const,sampleRateHz:48000 as const,channels:1 as const,durationMs:3000}});
 }
 const seeded=service.repository.update(id,catalog.revision,c=>{c.clips=clips;c.enabled=true;});
 await service.maintain(id);
 const manifest=await (await call('/api/admin/v1/assistants/'+id+'/acknowledgments')).json();
 assert.equal(manifest.readyCount,5);assert.equal(manifest.synchronizedReadyCount,5);assert.equal(llm,0);assert.equal(fixture.requests.length,0);
 const completed=service.repository.get(id)!;assert.deepEqual(completed.clips.map(({visemes,revision,...clip})=>clip),seeded.clips.map(({visemes,revision,...clip})=>clip));assert.equal(completed.lastSweepDay,seeded.lastSweepDay);
 for(const clip of completed.clips){assert.ok(clip.visemes);assert.equal((await service.bytes(clip.visemes.sha256)).length,clip.visemes.bytes);}
 const playback=await service.playbackManifest(id,()=>{});assert.ok(playback);assert.equal(playback.synchronizedReadyCount,5);
 await app.shutdown();app=createLifestreamServer({config,audiencePrivacy:{},localAuth:{stateDirectory:join(root,'safety'),installerToken}});await app.start();
 const reopened=await app['acknowledgments'].manifest(id);assert.equal(reopened.synchronizedReadyCount,5);assert.deepEqual(reopened.clips.map(c=>c.visemes),completed.clips.map(c=>c.visemes));assert.equal(llm,0);assert.equal(fixture.requests.length,0);
});

function pauseCatalogCall() {
 const entered=Promise.withResolvers<AbortSignal>();
 const release=Promise.withResolvers<void>();
 return {
  entered:entered.promise,
  release:()=>release.resolve(),
  async pause(signal:AbortSignal){
   entered.resolve(signal);
   await release.promise;
  },
 };
}

function prepareQualifiedCatalog(fixture:Awaited<ReturnType<typeof setup>>,t:TestContext) {
 const {host}=fixture;
 const now=Date.now();
 const evidence=(provider:'inference'|'speech')=>{
  const controller=new AbortController();
  return {owner:{provider},signal:controller.signal,expiresAt:now+60_000,controller};
 };
 const pair={inference:evidence('inference'),speech:evidence('speech')};
 const revoked=()=>pair.inference.signal.aborted||pair.speech.signal.aborted;
 let unavailable=false;
 Object.assign(host,{priority:()=>unavailable||revoked()?undefined:{
  preemptionBoundMs:0,slotReleaseBoundMs:0,
  inference:{...pair.inference},speech:{...pair.speech},
 }});
 const renewed=['Understood.','Got it.','Give me a moment.','Thanks for sharing.','Let me take a moment.'];
 const synthesis:string[]=[];
 const original=host.synthesize;
 let proposalCount=0;
 const propose=t.mock.method(host,'propose',async()=>++proposalCount===1?phrases:renewed);
 Object.assign(host,{synthesize:async(text:string)=>{
  synthesis.push(text);
  if(renewed.includes(text))return Buffer.alloc(9600,64+renewed.indexOf(text));
  return original(text);
 }});
 return {pair,evidence,renewed,propose,synthesis,unavailable:()=>{unavailable=true;},restore:()=>{
  pair.inference=evidence('inference');
  pair.speech=evidence('speech');
  unavailable=false;
 }};
}

test('qualification regression: stable pair survives fresh evidence wrappers for all five clips',async t=>{
 const fixture=await setup(t,true),q=prepareQualifiedCatalog(fixture,t);
 await fixture.service.maintain('assistant');
 const manifest=await fixture.service.manifest('assistant');
 assert.equal(manifest.synchronizedReadyCount,5);
 assert.equal(q.propose.mock.callCount(),1);
 assert.deepEqual(q.synthesis,phrases.slice(0,5));
});

for(const loss of ['speech owner replacement','speech expiry renewal','speech revocation','speech expiry','missing speech evidence'] as const){
 test('qualification regression: '+loss+' during synthesis fences the batch',async t=>{
  if(loss==='speech expiry')t.mock.timers.enable({apis:['Date']});
  const fixture=await setup(t,true),q=prepareQualifiedCatalog(fixture,t);
  const {host,service}=fixture;
  const checkpoint=pauseCatalogCall(),original=host.synthesize;
  let expiry:AbortController|undefined;
  let restoreTimeout:(()=>void)|undefined;
  if(loss==='speech expiry'){
   q.pair.speech.expiresAt=Date.now()+1_000;
   expiry=new AbortController();
   const timeout=expiry;
   const expiryTimer=t.mock.method(AbortSignal,'timeout',(milliseconds:number)=>{
    assert.equal(milliseconds,1_000);
    return timeout.signal;
   });
   restoreTimeout=()=>expiryTimer.mock.restore();
  }
  Object.assign(host,{synthesize:async(text:string,_voice:AcknowledgmentVoice,signal:AbortSignal)=>{
   if(q.synthesis.length===0)await checkpoint.pause(signal);
   return original(text);
  }});
  const active=service.maintain('assistant');
  const signal=await Promise.race([checkpoint.entered,active.then(()=>assert.fail('synthesis never started'))]);
  try{
   assert.equal(signal.aborted,false);
   switch(loss){
    case 'speech owner replacement':
     q.pair.speech={...q.pair.speech,owner:{provider:'speech'}};
     break;
    case 'speech expiry renewal':
     q.pair.speech={...q.pair.speech,expiresAt:q.pair.speech.expiresAt+60_000};
     break;
    case 'speech revocation':
     q.pair.speech.controller.abort();
     break;
    case 'speech expiry':
     t.mock.timers.tick(1_000);
     expiry!.abort(new DOMException('Qualification expired','TimeoutError'));
     break;
    case 'missing speech evidence':
     q.unavailable();
     service.recheckQualification?.();
     break;
   }
   assert.equal(signal.aborted,loss==='speech revocation'||loss==='speech expiry'||loss==='missing speech evidence',
    'explicit revocation, delivered expiry and a readiness recheck cancel before the provider returns');
  }finally{
   checkpoint.release();
   await active;
   restoreTimeout?.();
  }
  assert.equal((await service.manifest('assistant')).readyCount,0);
  assert.equal(q.propose.mock.callCount(),1);
  assert.deepEqual(q.synthesis,[phrases[0]]);
  q.restore();
  await service.maintain('assistant');
  assert.equal(q.propose.mock.callCount(),2);
  assert.deepEqual(q.synthesis.slice(1),q.renewed);
  assert.deepEqual((await service.manifest('assistant')).clips.map(clip=>clip.text),q.renewed);
 });
}

for(const provider of ['speech','inference'] as const){
 test('qualification regression: replacing '+provider+' at alignment retains the first two clips',async t=>{
  const fixture=await setup(t,true),q=prepareQualifiedCatalog(fixture,t);
  const {host,service,alignment}=fixture;
  const checkpoint=pauseCatalogCall();
  const aligner=alignment();
  host.alignment=()=>({...aligner,align:async(audio,metadata,signal)=>{
   if(q.synthesis.length===3)await checkpoint.pause(signal);
   return aligner.align(audio,metadata,signal);
  }});
  const active=service.maintain('assistant');
  const signal=await Promise.race([checkpoint.entered,active.then(()=>assert.fail('third clip never reached alignment'))]);
  const retained=service.repository.get('assistant')!.clips;
  try{
   assert.equal(retained.length,2);
   q.pair[provider]=q.evidence(provider);
   assert.equal(signal.aborted,false,'an unobserved replacement is detected on return');
  }finally{
   checkpoint.release();
   await active;
  }
  assert.deepEqual(service.repository.get('assistant')!.clips,retained);
  assert.deepEqual(q.synthesis,phrases.slice(0,3));
  assert.equal(q.propose.mock.callCount(),1);
  await service.maintain('assistant');
  assert.equal(q.propose.mock.callCount(),2);
  assert.deepEqual(q.synthesis.slice(3),q.renewed.slice(0,3));
  assert.deepEqual(service.repository.get('assistant')!.clips.slice(0,2),retained);
  assert.equal((await service.manifest('assistant')).synchronizedReadyCount,5);
 });
}

test('qualification regression: one missing provider blocks preparation until a complete pair is available',async t=>{
 const fixture=await setup(t,true),q=prepareQualifiedCatalog(fixture,t);
 const {service}=fixture;
 q.unavailable();
 await service.maintain('assistant');
 const blocked=await service.manifest('assistant');
 assert.equal(blocked.maintenance,'providerPriorityUnverified');
 assert.equal(blocked.readyCount,0);
 assert.equal(q.propose.mock.callCount(),0);
 assert.deepEqual(q.synthesis,[]);
 q.restore();
 await service.maintain('assistant');
 assert.equal(q.propose.mock.callCount(),1);
 assert.equal((await service.manifest('assistant')).synchronizedReadyCount,5);
});

for(const outcome of ['compatible append','continued churn','disable','remove'] as const){
 test('playback refresh regression: '+outcome,async t=>{
  const {service,host,alignment,state,coordinator}=await setup(t,true);
  const aligner=alignment();
  host.alignment=()=>aligner;
  const second=pauseCatalogCall(),third=pauseCatalogCall(),fourth=pauseCatalogCall();
  const synthesize=host.synthesize;
  let calls=0;
  Object.assign(host,{synthesize:async(text:string,_voice:AcknowledgmentVoice,signal:AbortSignal)=>{
   const pause=[undefined,second,third,fourth][calls++];
   if(pause)await pause.pause(signal);
   return synthesize(text);
  }});
  const upkeep=service.maintain('assistant');
  const finished=upkeep.then(()=>assert.fail('upkeep finished before the expected publication barrier'));
  // Also settle this rejection when a case intentionally disables the catalog.
  void finished.catch(()=>{});
  const manifestRead=Promise.withResolvers<void>(),artifactRead=Promise.withResolvers<void>();
  const allowManifest=Promise.withResolvers<void>(),allowArtifact=Promise.withResolvers<void>();
  const retryRead=Promise.withResolvers<void>(),allowRetry=Promise.withResolvers<void>();
  let attempts=0;
  try{
   await Promise.race([second.entered,finished]);
   const scope=()=>{};
   const original=await service.playbackManifest('assistant',scope);
   assert.equal(original?.readyCount,1);
   const first=original!.clips[0]!;
   const context=new AsyncLocalStorage<'manifest'|'artifact'>();
   const bytes=service.bytes.bind(service);
   t.mock.method(service,'bytes',async(digest:string,maximum?:number)=>{
    if(digest===first.audio.sha256){
     if(context.getStore()==='manifest'){
      attempts++;
      if(attempts===1){manifestRead.resolve();await allowManifest.promise;}
      if(attempts===2&&outcome==='continued churn'){retryRead.resolve();await allowRetry.promise;}
     }
     if(context.getStore()==='artifact'){artifactRead.resolve();await allowArtifact.promise;}
    }
    return bytes(digest,maximum);
   });
   const manifest=context.run('manifest',()=>service.playbackManifest('assistant',scope));
   const observed=manifest.then(result=>({result,error:null}),error=>({result:null,error}));
   const artifact=context.run('artifact',()=>service.playbackArtifact('assistant','audio',first.audio.sha256,scope));
   await Promise.all([
    Promise.race([manifestRead.promise,observed.then(()=>assert.fail('manifest returned before its held read'))]),
    Promise.race([artifactRead.promise,artifact.then(()=>assert.fail('artifact returned before its held read'))]),
   ]);
   if(outcome==='disable'){
    service.repository.configure('assistant',original!.revision,false,5);
   }else if(outcome==='remove'){
    service.repository.edit('assistant',original!.revision,first.id,first.revision,'remove',state.now);
   }else{
    second.release();
    await Promise.race([third.entered,finished]);
   }
   allowArtifact.resolve();
   assert.equal(await artifact,null,'the held audio read must be fenced');
   allowManifest.resolve();
   if(outcome==='continued churn'){
    const startedRetry=await Promise.race([retryRead.promise.then(()=>true),observed.then(()=>false)]);
    if(startedRetry){
     third.release();
     await Promise.race([fourth.entered,finished]);
    }
   }
   allowRetry.resolve();
   const {result,error}=await observed;
   if(outcome==='compatible append'){
    assert.ifError(error);
    assert.equal(result?.revision,original!.revision+1);
    assert.equal(result?.readyCount,2);
    assert.equal(result?.binding,original!.binding);
    assert.deepEqual(result?.clips[0],first);
    assert.equal(attempts,2);
    assert.equal((await service.playbackArtifact('assistant','audio',first.audio.sha256,scope))?.length,first.audio.bytes);
    const before=[state.llm,calls];
    const releaseForeground=coordinator.foregroundStarted();
    releaseForeground();
    assert.deepEqual([state.llm,calls],before,'foreground admission and playback do not generate extra cues');
   }else if(outcome==='continued churn'){
    assert.equal(error?.constructor.name,'AcknowledgmentPlaybackConflict');
    assert.equal(attempts,2);
    assert.equal(await service.playbackArtifact('assistant','audio',first.audio.sha256,scope),null);
   }else{
    assert.ifError(error);
    assert.equal(result,null);
    assert.equal(attempts,1);
    assert.equal(await service.playbackArtifact('assistant','audio',first.audio.sha256,scope),null);
   }
  }finally{
   allowManifest.resolve();
   allowArtifact.resolve();
   allowRetry.resolve();
   second.release();
   third.release();
   fourth.release();
   await upkeep;
  }
 });
}

test('playback refresh regression: authenticated GET returns the compatible append on its first response',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ack-playback-http-'));
 const fixture=await savedVoiceFixture();
 fixture.state.distinctPcm=true;
 const proposals=t.mock.method(FixtureInferenceProvider.prototype,'generate',async function*(){
  yield {kind:'text',text:JSON.stringify(phrases)};
  yield {kind:'done'};
 });
 const evidence=()=>({signal:new AbortController().signal,expiresAt:Date.now()+60_000});
 const bounds={preemptionBoundMs:0,slotReleaseBoundMs:0};
 const inference={...bounds,qualification:evidence()},speech={...bounds,qualification:evidence()};
 let speechQualified=false;
 t.mock.method(FixtureInferenceProvider.prototype,'sharedBackgroundPriority',()=>inference);
 t.mock.method(VoxCpmProvider.prototype,'sharedBackgroundPriority',()=>speechQualified?speech:bounds);

 const second=pauseCatalogCall(),third=pauseCatalogCall();
 const amplitude=pcmAmplitudeAcknowledgmentAlignment();
 let aligned=0;
 const alignment={...amplitude,async align(audio:Uint8Array,metadata:Parameters<typeof amplitude.align>[1],signal:AbortSignal){
  const hold=[undefined,second,third][aligned++];
  if(hold)await hold.pause(signal);
  return amplitude.align(audio,metadata,signal);
 }};
 const config=loadProfile('test');
 config.providers.tts='voxcpm';
 config.ttsProfile=fixture.profile;
 config.authority.authentication='local-password';
 config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
 const installerToken=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex');
 const app=createLifestreamServer({config,audiencePrivacy:{},localAuth:{stateDirectory:join(root,'safety'),installerToken},
  acknowledgmentAlignment:()=>alignment,acknowledgmentRequiresSync:()=>true});
 const readEntered=Promise.withResolvers<void>(),allowRead=Promise.withResolvers<void>();
 t.after(async()=>{
  allowRead.resolve();second.release();third.release();
  try{await app.shutdown();}finally{await fixture.close();await rm(root,{recursive:true,force:true});}
 });
 await app.start();
 app['providers'].stt={async *transcribe(){throw Error('Playback preload must not start recognition');}};
 const base=`http://127.0.0.1:${app.address().port}`;
 let cookie='',csrf='',userContext='';
 const call=(path:string,body?:unknown)=>fetch(base+path,{
  method:body===undefined?'GET':'POST',
  headers:{origin:base,cookie,'content-type':'application/json','x-lifestream-csrf':csrf,
   ...(userContext?{'x-lifestream-user-context':userContext}:{})},
  ...(body===undefined?{}:{body:JSON.stringify(body)}),
 });
 const read=async(path:string,body?:unknown,status=200)=>{
  const response=await call(path,body);
  const data=await response.text();
  assert.equal(response.status,status,data);
  return JSON.parse(data);
 };
 const owner=await call('/api/auth/v1/setup',{username:'synthetic-owner',password,installerToken});
 assert.equal(owner.status,201);
 cookie=owner.headers.get('set-cookie')!.split(';')[0]!;
 csrf=(await owner.json()).session.csrfToken;
 const endpoint=await read('/api/runtime/v1/session-context');
 await read('/api/runtime/v1/session-context',{expectedRevision:endpoint.revision,mode:'audio',
  audienceScope:'authenticatedSession',endpointClass:'desktopCompanion',bindingKey:randomUUID()});
 await read('/api/runtime/v1/audience',{mode:'solo',seconds:300});
 userContext=(await read('/api/auth/v1/user-context')).contextRef;
 const {assistantId,profile}=await read('/api/admin/v1/assistants',{displayName:'Synthetic playback catalog'},201);
 const assistant='/api/admin/v1/assistants/'+assistantId;
 await read(assistant+'/activate',{profileId:profile.profileId,expectedActiveRevision:null});
 const {voice}=await read(assistant+'/voices',{label:'Synthetic catalog voice',language:'en',settings:{...defaultVoiceSettings}},201);
 await read(assistant+'/voices/activate',{voiceRef:voice.voiceRef,expectedVoiceRevision:voice.revision,expectedReferenceSha256:null,expectedActiveRevision:1});
 const path=assistant+'/acknowledgments';
 const runtime='/api/runtime/v1/assistants/'+assistantId+'/acknowledgments';
 const catalog=await read(path);
 const enable={operation:'configure',enabled:true,defaultTtlDays:5};
 const unqualified=await read(path,{...enable,expectedRevision:catalog.revision});
 const service=app['acknowledgments'];
 await service['active'];
 assert.equal(unqualified.maintenance,'providerPriorityUnverified');
 assert.equal(proposals.mock.callCount(),0);
 assert.equal(fixture.requests.length,0);
 speechQualified=true;
 await read(path,{...enable,expectedRevision:unqualified.revision});
 const upkeep=service['active'];
 assert(upkeep);
 const waitFor=async(barrier:ReturnType<typeof pauseCatalogCall>)=>{
  await Promise.race([barrier.entered,upkeep.then(()=>assert.fail('upkeep ended before the clip reached alignment'))]);
 };
 await waitFor(second);
 const original=await read(runtime);
 assert.equal(original.readyCount,1);
 const clip=original.clips[0];
 const bytes=service.bytes.bind(service);
 let attempts=0;
 t.mock.method(service,'bytes',async(digest:string,maximum?:number)=>{
  if(digest===clip.audio.sha256&&++attempts===1){readEntered.resolve();await allowRead.promise;}
  return bytes(digest,maximum);
 });
 const pending=call(runtime);
 await Promise.race([readEntered.promise,pending.then(()=>assert.fail('manifest did not reach the held read'))]);
 second.release();
 await waitFor(third);
 allowRead.resolve();
 const response=await pending;
 const body=await response.text();
 assert.equal(response.status,200,body);
 const manifest=JSON.parse(body);
 assert.equal(manifest.binding,original.binding);
 assert.equal(manifest.revision,original.revision+1);
 assert.equal(manifest.synchronizedReadyCount,2);
 assert.deepEqual(manifest.clips[0],clip);
 assert.equal(attempts,2);
 assert.equal(proposals.mock.callCount(),1);
 assert.equal(fixture.requests.length,3,'reading the manifest admits no extra provider calls');
 third.release();
 await upkeep;
});

test('crossing midnight during synthesis spends only the publication day rotation allowance',async t=>{
 const {state,service}=await setup(t,true);
 await service.maintain('assistant');
 const initial=service.repository.get('assistant')!;
 state.now=Date.parse('2026-09-09T23:59:59.900Z');
 state.beforePublish=()=>{state.beforePublish=undefined;state.now+=250;};
 await service.maintain('assistant');
 const after=service.repository.get('assistant')!;
 assert.equal(after.lastSweepDay,'2026-09-10');
 assert.equal(after.clips.filter(c=>initial.clips.some(prev=>prev.id===c.id)).length,4);
 await service.maintain('assistant');
 assert.deepEqual(service.repository.get('assistant')!.clips,after.clips);
 state.now=Date.parse('2026-09-09T23:59:50.000Z');
 await service.maintain('assistant');
 assert.deepEqual(service.repository.get('assistant')!.clips,after.clips,'a backward clock cannot grant an old sweep');
 state.now=Date.parse('2026-09-10T03:00:00.000Z');
 await service.maintain('assistant');
 assert.deepEqual(service.repository.get('assistant')!.clips,after.clips);
});

test('maintenance reaches the next bounded catalog page and keeps disabled Assistants out',async t=>{
 const {service,state,host}=await setup(t);
 const names=Array.from({length:130},(_,i)=>'catalog-'+String(i).padStart(3,'0'));
 for(const id of names){
  const catalog=service.repository.ensure(id,state.binding);
  service.repository.configure(id,catalog.revision,id!==names[1],5);
 }
 const voices=new Set<string>(),voice=host.voice;
 Object.assign(host,{voice:(id:string)=>{voices.add(id);return voice();},priority:()=>undefined});
 await service.maintain();
 assert.ok(voices.has(names.at(-1)!));
 assert.equal(voices.has(names[1]!),false);
 assert.equal(voices.size,130);
 assert.equal(state.llm,0);assert.equal(state.tts,0);
});
