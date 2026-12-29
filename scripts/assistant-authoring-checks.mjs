import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {isDeepStrictEqual as same} from 'node:util';
import assert from 'node:assert/strict';
import {createLifestreamServer} from '../apps/server/src/index.ts';
import {loadProfile} from '../apps/server/src/config/loader.ts';
import {presentationFixture} from '../apps/server/test/fixtures/presentation.ts';
import {savedVoiceFixture} from '../apps/server/test/saved-voice-fixture.ts';
import {defaultVoiceSettings} from '../apps/server/src/runtime/voice-settings.ts';
import {discardPreview} from './preview-settlement.mjs';

// Disposable profiles, a generated presentation and a loopback speech
// protocol fixture. Neither usable credentials nor assets leave this owner.
export async function authorProfile({account,profile}){
 const checks=[],pass=(id,condition)=>{assert.equal(condition,true,id);checks.push(id);};
 const root=await mkdtemp(join(tmpdir(),'qualification-author-'));
 const art=presentationFixture(),speech=await savedVoiceFixture();
 let app;
 try{
  const config=loadProfile('test');
  config.authority.authentication='local-password';
  config.providers.tts='voxcpm';config.ttsProfile=speech.profile;
  config.storage={databasePath:join(root,'state.sqlite'),artifactDirectory:join(root,'artifacts')};
  const installerToken=randomUUID(),password=randomUUID(),other=randomUUID(),bindingKey=randomUUID();
  const options={config,localAuth:{stateDirectory:join(root,'safety'),installerToken},audiencePrivacy:{sourceIds:[]},
    presentationPackages:{directory:art.root}};
  let origin;
  async function start(){
   app=createLifestreamServer(options);await app.start();
   origin='http://127.0.0.1:'+app.address().port;
  }
  await start();
  async function login(enroll=false,member=false){
   const headers={origin,'content-type':'application/json'};
   const request=(path,body)=>fetch(origin+path,{method:body?'POST':'GET',headers,signal:AbortSignal.timeout(8000),
     ...(body?{body:JSON.stringify(body)}:{})});
   const api=async(path,body,expected=200)=>{
    const result=await request(path,body);
    assert.equal(result.status,expected,'Unexpected response to '+path.split('/').at(-1));
    return result.json();
   };
   const auth=await request('/api/auth/v1/'+(enroll?'setup':'sign-in'),{
    username:member?account.viewer:account.operator,password:member?other:password,...(enroll?{installerToken}:{})});
   assert.equal(auth.status,enroll?201:200);
   const {session}=await auth.json();
   headers.cookie=auth.headers.get('set-cookie').split(';')[0];headers['x-lifestream-csrf']=session.csrfToken;
   await api('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',
    bindingKey:member?randomUUID():bindingKey});
   await api('/api/runtime/v1/audience',{mode:'solo',seconds:300});
   return {api,request,session,headers};
  }
  const owner=await login(true);
  await owner.api('/api/auth/v1/accounts',{username:account.viewer,password:other},201);
  const second=await login(false,true);
  const providers={inference:'fixture',memory:'fixture',stt:'fixture',tts:'voxcpm',renderer:'fixture'};
  const routes='/api/admin/v1/assistants',screen='/api/runtime/v1/presentation';
  const {assistantId,profile:original}=await owner.api(routes,{displayName:profile.name,providerProfile:providers},201);
  const base=routes+'/'+assistantId,voices=base+'/voices';
  const activate=(profileId,expectedActiveRevision)=>owner.api(base+'/activate',{profileId,expectedActiveRevision});
  const active=async()=> (await owner.api(base)).activeProfile;
  await activate(original.profileId,null);
  pass('provider',same((await active()).providerProfile,providers)&&app.health.status==='ready');
  const blocked=await second.request(base+'/revisions',{displayName:'Unavailable',expectedRevision:1});
  pass('insufficient-access',blocked.status===403&&(await owner.api(base)).profiles.length===1);
  const item=(await owner.api(screen)).packages[0];assert.equal(item.id,art.manifest.id);
  const selection={scope:'default',id:item.id,digest:item.digest,expectedRevision:0};
  await owner.api(screen,selection);
  const visual=await owner.api(screen);
  pass('presentation',visual.selection.default.digest===item.digest&&visual.selection.default.id===item.id);
  const rejected=await owner.request(screen,{...selection,expectedRevision:1,digest:'0'.repeat(64)});
  pass('invalid-package',rejected.status===409&&same((await owner.api(screen)).selection,visual.selection));
  const personal=(await second.api(screen)).packages;
  const resource=await second.request(screen+'/resources/'+item.id+'/model.gltf');
  pass('private-assets',personal.length===0&&[403,404].includes(resource.status));

  const description='Quiet synthetic comparison';
  const {voice}=await owner.api(voices,{label:'Synthetic voice',language:'en',settings:{...defaultVoiceSettings,description,seed:4}},201);
  const preview=await owner.request('/api/runtime/v1/tts',{assistantId,voiceRef:voice.voiceRef,text:'Test one sentence.'});
  assert.equal(preview.status,200);
  const events=(await preview.text()).trim().split('\n').map(line=>JSON.parse(line));
  assert.equal(events.at(-1).outcome,'succeeded');await discardPreview(preview,events,origin,owner.headers);
  assert.equal((await active()).revision,1);
  const choice={voiceRef:voice.voiceRef,expectedVoiceRevision:voice.revision,expectedReferenceSha256:null,expectedActiveRevision:1};
  speech.state.ready=false;
  await owner.api(voices+'/activate',choice,503);
  assert.equal((await active()).revision,1);
  speech.state.ready=true;await owner.api(voices+'/activate',choice);
  const voiced=await active();
  pass('voice',voiced.revision===2&&voiced.voiceProfile===voice.voiceRef&&speech.requests[0].voiceDesign.description===description);
  const dimension={key:'warmth',valueType:'number',minimum:0,maximum:1,maxDeltaPerDreamingRun:0.1,sensitive:false,activation:'humanApproval'};
  const definition={expectedRevision:2,expectedActiveRevision:2,displayName:profile.name+' reviewed',voiceProfile:voice.voiceRef,
   providerProfile:providers,corePersona:{...original.corePersona,identityStatement:'Keep the answer '+profile.persona+'.'},
   adaptivePersonaPolicy:{dimensions:[dimension]}};
  await owner.api(base+'/preview',{...definition,adaptivePersonaPolicy:{dimensions:[{...dimension,minimum:2}]}},422);
  const reviewed=await owner.api(base+'/preview',definition);
  pass('persona-bounds',same(reviewed.draft.adaptivePersonaPolicy.dimensions,[dimension]));
  pass('compare',reviewed.previewOnly&&reviewed.changedFields.includes('corePersona')&&(await active()).revision===2);
  const {profile:draft}=await owner.api(base+'/revisions',definition,201);
  await owner.api(base+'/revisions',definition,409);
  pass('stale-draft',(await owner.api(base)).profiles.length===3&&(await active()).revision===2);
  await activate(draft.profileId,2);
  pass('activate',(await active()).profileId===draft.profileId);
  const saved=await owner.api(base+'/export');
  pass('export',saved.dataScope==='assistant-profiles'&&saved.profiles.length===3&&
    !/password|accessToken|installerToken|model\.gltf|Quiet synthetic comparison/.test(JSON.stringify(saved)));
  const candidate={schemaVersion:'1.0.0',assistantId,dataScope:saved.dataScope,expectedRevision:3,expectedActiveRevision:3,
    profile:{...saved.profiles.at(-1),displayName:profile.name+' imported'}};
  await owner.api(base+'/import',{...candidate,profile:{...candidate.profile,grants:['invalid']}},422);
  const review=await owner.api(base+'/import',candidate);
  assert.ok(review.imported&&review.previewOnly&&review.changedFields.includes('displayName'));
  assert.equal((await active()).revision,3);
  const {profile:imported}=await owner.api(base+'/revisions',{...definition,expectedRevision:3,expectedActiveRevision:3,
    displayName:review.draft.displayName,corePersona:review.draft.corePersona},201);
  await activate(imported.profileId,3);
  pass('import',(await active()).displayName===candidate.profile.displayName);
  const rollback=await owner.api(base+'/rollback',{profileId:draft.profileId,expectedRevision:4,expectedActiveRevision:4},201);
  assert.equal((await active()).revision,4);
  await activate(rollback.profile.profileId,4);
  const result=await active();
  pass('rollback',result.revision===5&&result.displayName===draft.displayName&&result.voiceProfile===voice.voiceRef);
  await app.shutdown();await start();
  const fresh=await login();
  const recovered=await fresh.api(base);
  pass('second-sign-in',fresh.session.sessionId!==owner.session.sessionId&&same(result,recovered.activeProfile)&&
    (await fresh.api(voices)).activeVoiceRef===voice.voiceRef&&(await fresh.api(screen)).selection.default.digest===item.digest);
  return {checks,profiles:recovered.profiles.length,inference:providers.inference,previewCalls:speech.requests.length,sharedResources:personal.length};
 }finally{
  try{await app?.shutdown();}finally{await speech.close();art.close();await rm(root,{recursive:true,force:true});}
 }
}
