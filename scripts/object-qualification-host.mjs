// Disposable, synthetic-only Lifestream owner for the composition scenarios.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLifestreamServer} from '../apps/server/src/index.ts';
import {loadProfile} from '../apps/server/src/config/loader.ts';
import {PwceObjectClient} from '../packages/providers-pwce/src/objects.ts';
import {PWCE_OBJECT_BUNDLE} from '../packages/providers-pwce/src/object-bundle.ts';

if(!process.send)throw Error('Requires a disposable run controller');
process.umask(0o077);
const root=await mkdtemp(join(tmpdir(),'objects-private-'));
const auth={stateDirectory:join(root,'safety'),installerToken:randomUUID()};
const password=randomUUID();
const config=loadProfile('test');
config.authority.authentication='local-password';
config.storage={databasePath:join(root,'app.sqlite'),artifactDirectory:join(root,'artifacts')};
const path='/api/runtime/v1/objects';
let app,origin,headers,scope,actor,options,port,dropped=0,lose=false,session,watch;
const start=async()=>{
 app=createLifestreamServer({config,localAuth:auth,audiencePrivacy:{sourceIds:[]},
   sessionEnvironmentId:'80000000-1111-4111-8111-111111111111',...(port?{port}:{}),
   ...(options?{objectAssistance:options,objectAssistanceSchemaPlan:'object-assistance/1'}:{})});
 await app.start();port=app.address().port;origin='http://127.0.0.1:'+port;
};
const request=async(route,body)=>{
 const response=await fetch(origin+route,{headers,redirect:'error',signal:AbortSignal.timeout(14000),
  method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{})});
 return {status:response.status,data:await response.json(),response};
};
const api=async(route,body,status=200)=>{
 const result=await request(route,body);assert.equal(result.status,status);
 return result.data;
};
async function initialize(producer){
 if(producer){
  assert.equal(producer.physical,false);
  assert.deepEqual(producer.bundle,PWCE_OBJECT_BUNDLE);
  assert.match(producer.options.baseUrl,/^http:\/\/127\.0\.0\.1:\d+$/);
  assert.equal(producer.options.replay,true);
  options={...producer.options,fetchImpl:async(url,init)=>{
   const response=await fetch(url,init);
   if(lose&&new URL(url).pathname===PWCE_OBJECT_BUNDLE.routes.dispatch&&response.ok){
    await response.arrayBuffer();dropped++;lose=false;throw Error('Synthetic receipt loss');
   }
   return response;
  }};
 }
 await start();
 headers={origin,'content-type':'application/json'};
 const login=await request('/api/auth/v1/setup',{username:'owner',password,installerToken:auth.installerToken});
 assert.equal(login.status,201);
 headers.cookie=login.response.headers.get('set-cookie').split(';')[0];
 headers['x-lifestream-csrf']=login.data.session.csrfToken;
 const endpoint=await api('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',bindingKey:randomUUID()});
 const assistant=await api('/api/admin/v1/assistants',{displayName:'Sample Assistant'},201);
 const {assistantId}=assistant;
 await api('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:assistant.profile.profileId,expectedActiveRevision:null});
 const {relationship}=await api('/api/admin/v1/assistants/'+assistantId+'/relationships',{},201);
 scope={assistantId,relationshipId:relationship.relationshipId};
 actor={participantRef:login.data.session.principalId,assistantRef:assistantId};
 await api('/api/runtime/v1/audience',{mode:'solo',seconds:300});
 return {actor,endpointRef:endpoint.endpoint.endpointId};
}
const route=siteRef=>path+'?'+new URLSearchParams({...scope,siteRef:siteRef??'home.one'});
async function control({op,producer,siteRef,body,enabled}){
 if(op==='start'&&!app)return initialize(producer);
 if(!app)throw Error();
 if(op==='session')return {origin,username:'owner',password};
 if(op==='drop'){lose=true;return {};}
 if(op==='memory'){
  const current=await api('/api/runtime/v1/memory?'+new URLSearchParams(scope));
  const revision=current.policy.revision;
  const updated=await api('/api/runtime/v1/memory',{...scope,enabled,expectedRevision:revision});
  return {enabled:updated.policy.enabled};
 }
 if(op==='memories'){
  const {memories}=await api('/api/admin/v1/assistants/'+scope.assistantId+'/memories');
  const entries=memories.filter(entry=>entry.provenance.source==='reviewed-object-meaning');
  return {count:entries.length,qualified:entries.every(row=>row.provenance.objectRef?.startsWith('pwce:item:')),
    onlyMeaning:entries.every(row=>row.content==='assistant phrase for my workshop instrument'&&
      !/cam\.one|spaceRef|sourceRef|pwce:frame|observedAt|occurredAt|sighting/.test(JSON.stringify(row.provenance))),dropped};
 }
 if(op==='request'){
  const {status,data}=await request(route(siteRef),body);
  assert.doesNotMatch(JSON.stringify(data),/authorityContextRef|ownerBinding|dispatcherToken|fixture-frame-data|data:image/);
  return {status,data};
 }
 if(op==='startWatch'){
  const identity={assistantRef:actor.assistantRef,participantRefs:[actor.participantRef],endpointRef:'desk',audienceRef:'private'};
  session=await new PwceObjectClient(options).connect({identity,siteRef:'home.one',current:()=>!!app});
  watch=await session.watch({purpose:'currentReading',externalEntityId:'sensor.fixture',property:'state',maxAgeMs:60000});
  return {value:watch.reading.items[0].value};
 }
 if(op==='pollWatch')return {value:(await watch.poll()).items[0].value};
 if(op==='stopWatch'){await watch.close();await session.close();return {closed:watch.reading===null};}
 if(op==='restart'){await close();await start();return {restart:true};}
 if(op==='solo'||op==='shared'){
  const result=await api('/api/runtime/v1/audience',op==='solo'?{mode:'solo',seconds:300}:{mode:'shared'});
  return {allowed:result.privateAllowed};
 }
 throw Error('Unsupported test request');
}
async function close(){await session?.close();await app?.shutdown();app=null;}
let serial=Promise.resolve();
process.on('message',msg=>{
  serial=serial.then(async()=>{
    try{const result=await control(msg);if(process.connected)process.send({id:msg.id,result});}
    catch{if(process.connected)process.send({id:msg.id,error:'owner_fixture_failed'});}
  });
});
process.once('disconnect',async()=>{
  try{await serial;await close();}
  finally{await rm(root,{recursive:true,force:true});}
});
