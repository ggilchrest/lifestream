import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {join} from 'node:path';
import {createLifestreamServer} from '../src/index.ts';
import {savedVoiceFixture} from './saved-voice-fixture.ts';
import {isolatedLocalAuthProfile} from './fixtures/local-auth-profile.ts';
import {VoiceReferenceLibrary} from '../src/admin/voice-reference-library.ts';

async function open(t:TestContext){
 const remote=await savedVoiceFixture();t.after(remote.close);
 remote.profile.mappingRevision='voxcpm2-map-3';
 const {root,config}=await isolatedLocalAuthProfile(t,'voice-choice-');
 config.providers.tts='voxcpm';config.ttsProfile=remote.profile;
 const installerToken=randomUUID(),app=createLifestreamServer({config,audiencePrivacy:{sourceIds:[]},
  localAuth:{installerToken,stateDirectory:join(root,'safety')}});
 await app.start();t.after(()=>app.shutdown());
 const base='http://127.0.0.1:'+app.address().port;
 const headers:Record<string,string>={origin:base,'content-type':'application/json'};
 const post=(path:string,data?:unknown,signal?:AbortSignal)=>fetch(base+path,{headers,
   ...(data!==undefined?{method:'POST',body:JSON.stringify(data)}:{}),signal:signal??AbortSignal.timeout(8000)});
 const setup=await post('/api/auth/v1/setup',{username:'fixture-owner',password:randomUUID(),installerToken});
 const {session}=await setup.json();headers.cookie=setup.headers.get('set-cookie')!.split(';')[0]!;
 headers['x-lifestream-csrf']=session.csrfToken;
 headers['x-lifestream-user-context']=(await (await post('/api/auth/v1/user-context')).json()).contextRef;
 const endpoint=await post('/api/runtime/v1/session-context',{expectedRevision:0,bindingKey:randomUUID(),
   mode:'text',endpointClass:'desktopCompanion',audienceScope:'authenticatedSession'});
 assert.equal(endpoint.status,200);
 const {assistantId,profile}=await (await post('/api/admin/v1/assistants',{displayName:'Voice sample'})).json();
 const path='/api/admin/v1/assistants/'+assistantId;
 assert.equal((await post(path+'/activate',{profileId:profile.profileId,expectedActiveRevision:null})).status,200);
 headers['x-lifestream-user-context']=(await (await post('/api/auth/v1/user-context')).json()).contextRef;
 assert.equal((await post('/api/runtime/v1/audience',{mode:'solo',seconds:300})).status,200);
 const check=await post(path+'/voices');assert.equal(check.status,200,await check.clone().text());
 const library=new VoiceReferenceLibrary(app.database);
 const ref=library.ingest({assistantId,principalId:session.principalId},
  {label:'Studio reference',pcm:Buffer.alloc(64000,4),transcript:'Private sample text',consent:true,provenanceKey:'fixture:studio'});
 const voices=path+'/voices';
 const draft={sourceVoiceRef:null,expectedSourceRevision:1,expectedActiveRevision:1,referenceId:ref.id,
  conditioningMode:'reference',pace:.5,energy:.4,deliveryMode:'neutral',description:'Relaxed',seed:8};
 return {remote,post,voices,assistantId,draft,read:async()=> (await post(voices)).json()};
}
const waitFor=async(fn:()=>boolean)=>{
 for(let i=0;i<200&&!fn();i++)await delay(10);
 assert.ok(fn(),'Expected the controlled request to start');
};

test('the exact selected provider can remove combined support without deleting a candidate or changing the active voice',async t=>{
 const {remote,post,voices,read,draft}=await open(t);
 const initial=await read();
 assert.equal(initial.conditioning.combined,true);
 const saved=await post(voices,{label:'Combination',...draft});
 assert.equal(saved.status,201);const data=await saved.json();
 assert.doesNotMatch(JSON.stringify(data),/Private sample text|dataBase64/);
 assert.equal(data.activeVoiceRef,null);
 const voice=data.voice;
 const selection={expectedActiveRevision:1,voiceRef:voice.voiceRef,expectedVoiceRevision:voice.revision,
  expectedReferenceSha256:voice.settings.reference.sha256};
 remote.state.combined=false;
 assert.equal((await read()).conditioning.combined,false);
 assert.equal((await post(voices+'/activate',selection)).status,422);
 assert.equal((await post(voices,{label:'Unsupported',...draft})).status,422);
 remote.state.combined=true;remote.state.wrongRevision=true;
 const unavailable=await read();
 assert.equal(unavailable.conditioning.ready,false);assert.equal(unavailable.voices.length,1);
 assert.equal((await post(voices+'/activate',selection)).status,503);
 remote.state.wrongRevision=false;
 assert.equal((await read()).activeProfileRevision,1);
 const concurrent=await Promise.all([post(voices+'/activate',selection),post(voices+'/activate',selection)]);
 assert.deepEqual(concurrent.map(r=>r.status).sort(),[200,409]);
 const active=await read();
 assert.equal(active.activeVoiceRef,voice.voiceRef);
 assert.equal(active.rollback.voiceRef,null);
 assert.equal((await post(voices+'/rollback',{...active.rollback,expectedActiveRevision:1})).status,409);
 assert.equal((await post(voices+'/rollback',active.rollback)).status,200);
 const last=await read();
 assert.equal(last.activeProfileRevision,3);assert.equal(last.activeVoiceRef,null);
 assert.equal(last.rollback.voiceRef,voice.voiceRef);
 assert.equal(remote.requests.length,0);
});
test('losing the writer while the selected voice probe is in flight cannot save a candidate',async t=>{
 const {remote,post,voices,read}=await open(t);
 const before=remote.state.capabilityReads;
 remote.state.capabilityDelayMs=400;
 const controller=new AbortController();
 const saving=post(voices,{label:'Canceled',language:'en',settings:{}},controller.signal);
 await waitFor(()=>remote.state.capabilityReads>before);
 controller.abort();
 await assert.rejects(saving);
 await delay(550);
 remote.state.capabilityDelayMs=0;
 assert.equal((await read()).voices.length,0);
});
test('a delayed audition is withdrawn when the active voice changes and cannot publish a successful old receipt',async t=>{
 const {remote,post,voices,read,assistantId}=await open(t);
 const stored=await post(voices,{label:'Candidate',language:'en',settings:{}});
 assert.equal(stored.status,201);const {voice}=await stored.json();
 remote.state.delayMs=650;
 const preview=post('/api/runtime/v1/tts',{assistantId,voiceRef:voice.voiceRef,text:'Only this preview text.'});
 await waitFor(()=>remote.requests.length>0);
 const activate=await post(voices+'/activate',{voiceRef:voice.voiceRef,expectedActiveRevision:1,
  expectedVoiceRevision:voice.revision,expectedReferenceSha256:null});
 assert.equal(activate.status,200);
 const body=await (await preview).text();
 assert.doesNotMatch(body,/voicePreview|"kind":"data"/);
 assert.equal((await read()).activeVoiceRef,voice.voiceRef);
});
