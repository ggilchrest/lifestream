import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {createLifestreamServer} from '../src/index.ts';
import {isolatedLocalAuthProfile} from './fixtures/local-auth-profile.ts';
import {cameraFixture} from './fixtures/conversation-vision.mjs';

async function open(t){
 const {root,config}=await isolatedLocalAuthProfile(t,'conversation-vision-');
 const fixture=cameraFixture(),installerToken=randomUUID();
 const app=createLifestreamServer({...fixture.server,config,localAuth:{stateDirectory:join(root,'auth'),installerToken}});
 await app.start();
 t.after(()=>app.shutdown());
 const origin='http://127.0.0.1:'+app.address().port;
 const headers={origin,'content-type':'application/json'};
 const request=(path,body,method='POST',extra={})=>fetch(origin+path,{method,headers:{...headers,...extra},...(body?{body:JSON.stringify(body)}:{})});
 const setup=await request('/api/auth/v1/setup',{username:'owner',password:randomUUID(),installerToken});
 assert.equal(setup.status,201);
 headers.cookie=setup.headers.get('set-cookie').split(';')[0];
 const session=(await setup.json()).session;
 headers['x-lifestream-csrf']=session.csrfToken;
 const {assistantId,profile}=await(await request('/api/admin/v1/assistants',{displayName:'Camera fixture'})).json();
 assert.equal((await request('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:profile.profileId,expectedActiveRevision:null})).status,200);
 assert.equal((await request('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',bindingKey:randomUUID()})).status,200);
 assert.equal((await request('/api/runtime/v1/audience',{mode:'solo',seconds:300})).status,200);
 const path='/api/runtime/vision/v1/sessions/'+session.sessionId+'/';
 const common={schemaVersion:'1.0.0',assistantId};
 const capability={...common,supportedVersions:['1.0.0']};
 const camera=(action,offer,leaseId)=>request(path+'camera',{...common,action,idempotencyKey:randomUUID(),
  expectedRevision:offer?.camera?.revision??0,...(leaseId?{leaseId}:{}),...(action==='stop'?{}:{challengeId:offer.negotiation.challenge.id,
  endpointClockId:'fixture-clock',endpointReceivedMonotonicMs:performance.now()})},'PUT');
 const offer=async()=>{
  const response=await request(path+'browser-source',capability);
  assert.equal(response.status,200,await response.clone().text());
  return response.json();
 };
 return {...fixture,app,request,session,path,offer,camera,common,capability};
}

test('only a current authenticated companion request receives the selected source',async t=>{
 const f=await open(t),url=f.path+'browser-source';
 for(const [response,status] of [
  [await f.request(url,f.capability,'POST',{cookie:''}),401],
  [await f.request(url,f.capability,'POST',{'x-lifestream-csrf':'missing'}),403],
  [await f.request(url.replace(f.session.sessionId,randomUUID()),f.capability),403],
  [await f.request(url,{...f.capability,deviceId:'supplied'}),422],
  [await f.request(url+'?override=yes',f.capability),422],
  [await f.request(url,null,'GET'),405]]){
   assert.equal(response.status,status);assert.doesNotMatch(await response.text(),/Sample camera|synthetic-canvas/);
  }
 const legacy=await(await f.request(f.path+'capabilities',f.capability)).json();
 assert.ok(legacy.available);assert.ok(!('source' in legacy));
 const offered=await f.offer();
 assert.equal(offered.capabilities.negotiation.profile,'lifestream.conversational-vision.v1');
 assert.equal(offered.source.deviceDigest,f.source.deviceDigest);
 assert.doesNotMatch(JSON.stringify(offered),/synthetic-canvas|exclusive-resource|source-reference|fencingToken/);
 assert.deepEqual(f.events,[]);
});
test('enable, renewal, stale stop and source loss release only the bound resource through the real server',async t=>{
 const f=await open(t);
 const establish=async()=>{
  const first=await f.offer();
  const response=await f.camera('enable',first.capabilities);
  assert.equal(response.status,200,await response.clone().text());
  return (await response.json()).camera;
 };
 const original=await establish();
 assert.equal(original.captureActive,true);
 assert.equal(original.currentObservationUsable,false);
 const next=await f.offer();
 const renewed=await f.camera('renew',next.capabilities,original.leaseId);
 assert.equal(renewed.status,200,await renewed.clone().text());
 assert.notEqual((await renewed.json()).camera.clockMappingId,original.clockMappingId);
 assert.equal((await f.camera('stop',null,original.leaseId)).status,200);
 const successor=await establish();
 assert.notEqual(original.leaseId,successor.leaseId);
 assert.equal((await(await f.camera('stop',null,original.leaseId)).json()).camera.leaseId,successor.leaseId);
 f.control.permission='denied';
 const withdrawn=await f.offer();
 assert.equal(withdrawn.source.permission,'denied');
 assert.equal(withdrawn.capabilities.camera.captureActive,false);
 assert.deepEqual(f.events,['reserved','renewed','released','reserved','released']);
 const denied=await f.camera('enable',withdrawn.capabilities);
 assert.equal(denied.status,403);
});
test('deployment-camera configuration rejects a second owner and requires a scoped local environment',async t=>{
 const {root,config}=await isolatedLocalAuthProfile(t,'camera-invalid-');
 const options={...cameraFixture().server,config,localAuth:{stateDirectory:join(root,'auth'),installerToken:randomUUID()}};
 for(const patch of [{visualInput:{}},{sessionEnvironmentId:undefined},{host:'0.0.0.0'}]){
  assert.throws(()=>createLifestreamServer({...options,...patch}),/loopback|deployment binding|local|host/i);
 }
});
