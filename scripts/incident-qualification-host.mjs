// Isolated owner requests through the genuine HTTP session and endpoint.
// The local run controller receives counts and states, never media or logins.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {loadProfile} from '../apps/server/src/config/loader.ts';
import {createLifestreamServer} from '../apps/server/src/index.ts';
import {EXPECTED_PWCE_REVIEW_BUNDLE as companion} from '../packages/providers-pwce/src/incident-review-bundle.ts';

if(!process.send)throw Error('Requires a disposable run controller');
process.umask(0o077);
const root=await mkdtemp(join(tmpdir(),'fixture-owner-'));
const auth={stateDirectory:join(root,'safety'),installerToken:randomUUID()};
const path='/api/runtime/v1/incidents';
let app,headers,origin,query,ticket,ref;
async function request(route,body,view){
 return fetch(origin+route,{headers:{...headers,...(view?{'x-lifestream-incident-review':ticket}:{})},
   method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(7000),redirect:'error'});
}
async function api(route,body,status=200){
 const response=await request(route,body);assert.equal(response.status,status);return response.json();
}
async function start({baseUrl,siteRef,worldRef,token,reviewDigest,liveEffects}){
 assert.match(baseUrl,/^http:\/\/127\.0\.0\.1:\d+$/);assert.equal(liveEffects,false);
 assert.equal(reviewDigest,companion.bundleDigest);
 const config=loadProfile('test');
 config.authority.authentication='local-password';
 config.storage={databasePath:join(root,'app.sqlite'),artifactDirectory:join(root,'artifacts')};
 app=createLifestreamServer({config,localAuth:auth,audiencePrivacy:{sourceIds:[]},
   incidentReview:{baseUrl,token,siteRef,worldRef,replay:true}});
 await app.start();origin='http://127.0.0.1:'+app.address().port;
    headers={origin,'content-type':'application/json'};
    const response=await request('/api/auth/v1/setup',{username:'owner',password:randomUUID(),installerToken:auth.installerToken});
    assert.equal(response.status,201);
    headers.cookie=response.headers.get('set-cookie').split(';')[0];
    headers['x-lifestream-csrf']=(await response.json()).session.csrfToken;
    await api('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',bindingKey:randomUUID()});
    const actor=await api('/api/admin/v1/assistants',{displayName:'Fixture'},201);
    await api('/api/admin/v1/assistants/'+actor.assistantId+'/activate',{profileId:actor.profile.profileId,expectedActiveRevision:null});

 query='?assistantId='+actor.assistantId;
 await api('/api/runtime/v1/audience',{mode:'solo',seconds:300});
}
async function close(){await app?.shutdown();}
async function control({op,producer}){
 if(op==='start'&&!app){await start(producer);return {ready:true};}
 assert.ok(app);
 if(op==='view'){
   const data=await api(path+query+'&review=current');
   assert.ok(data.replay);assert.equal(data.incidents.length,1);
   assert.doesNotMatch(JSON.stringify(data),/authorityContextRef|metadataDigest|base64|cookie|token/);
   ticket=data.review.revision;ref=data.incidents[0].evidenceRef;
   const item=data.incidents[0];
   assert.ok(data.review.validForMs>0&&data.review.validForMs<=2500);
   return {state:item.state,allowed:data.review.mediaAllowed,still:item.media?.mime==='image/png'&&item.media.actualStart===item.media.actualEnd};
 }
 if(op==='share'||op==='solo'){
   const {privateAllowed}=await api('/api/runtime/v1/audience',op==='solo'?{mode:'solo',seconds:300}:{mode:'shared'});
   return {privateAllowed};
 }
 if(op==='current'||op==='media'){
   const response=await request(path+'/'+op+query+(op==='media'?'&evidenceRef='+encodeURIComponent(ref):''),undefined,true);
   if(op==='media'&&response.ok){
     const bytes=Buffer.from(await response.arrayBuffer());
     assert.equal(response.headers.get('content-type'),'image/png');assert.equal(response.headers.get('cache-control'),'no-store');
     assert.equal(bytes.readUInt32BE(16),32);assert.equal(bytes.readUInt32BE(20),32);
     bytes.fill(0);
   }else{
     const data=await response.json();
     if(response.ok)assert.equal(data.current,true);
     assert.doesNotMatch(JSON.stringify(data),/Synthetic door|agent\.fixture|authorityContext|base64|token/);
   }
   return {status:response.status};
 }
 throw Error('Unknown operation');
}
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
