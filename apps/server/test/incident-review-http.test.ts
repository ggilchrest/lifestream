import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';

import {EXPECTED_PWCE_INCIDENT_BUNDLE as contract} from '../../../packages/providers-pwce/src/incident-bundle.ts';
import {EXPECTED_PWCE_PROFILE,EXPECTED_PWCE_ARTIFACTS,EXPECTED_PWCE_GENERATED_CLIENT_SHA256} from '../../../packages/providers-pwce/src/client.ts';
const operations=['context.getPreparedInputs','context.query','evidence.get','events.subscribe','authority.evaluate','authority.authorizeDispatch','authority.getGrants','capabilities.getSnapshot','capabilities.invoke','capabilities.getInvocation','trace.publish','health.get'];
const profile={...EXPECTED_PWCE_PROFILE,schemaStatus:'published',operationCatalog:operations.map(operation=>({operation}))},core={bundleId:profile.bundleId,bundleVersion:profile.bundleVersion,bundleDigest:profile.schemaDigest,artifacts:EXPECTED_PWCE_ARTIFACTS,generatedClient:{path:'src/gateway/generated-client.js',sha256:EXPECTED_PWCE_GENERATED_CLIENT_SHA256}};
import {EXPECTED_PWCE_REVIEW_BUNDLE as companion} from '../../../packages/providers-pwce/src/incident-review-bundle.ts';
import {createLifestreamServer} from '../src/index.ts';
import {loadProfile} from '../src/config/loader.ts';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';

async function fixture(t:any){
  const directory=await mkdtemp(join(tmpdir(),'ls-incident-http-'));t.after(()=>rm(directory,{recursive:true,force:true}));
  const config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(directory,'state.sqlite'),artifactDirectory:join(directory,'artifacts')};
  const password=randomBytes(24).toString('hex'),installerToken=randomBytes(32).toString('hex');let clock=Date.now();

 const bytes=Buffer.from('synthetic media'),now=new Date().toISOString();
 const calls:{path:string;body:Record<string,unknown>|null}[]=[];
 const item={evidenceRef:'pwce:incident:'+randomUUID(),siteRef:'home.one',zoneRef:'zone.demo',eventClass:'door.open',
  state:'ready',occurredAt:now,lastTriggerAt:now,windowStart:now,windowEnd:now,expiresAt:new Date(Date.now()+86400000).toISOString(),
  summary:'Synthetic incident.',media:{sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,
   mime:'image/png',actualStart:now,actualEnd:now},limitations:[]};
 const state={current:true,grant:true,drift:false,wrong:false,malformed:false,ms:2500,hook:async(_path:string)=>{}};
 const options={baseUrl:'http://fixture',token:'synthetic-incident-token',worldRef:'world.test',
  siteRef:'home.one',replay:true,fetchImpl:async(url:URL|RequestInfo,init?:RequestInit)=>{
   const path=new URL(String(url)).pathname,body=init?.body?JSON.parse(String(init.body)):null;
   calls.push({path,body});await state.hook(path);
   if(path===contract.routes.bundle)return Response.json(contract);
   if(path===companion.routes.bundle)return Response.json(state.drift?{...companion,bundleVersion:'2.0.0'}:companion);
   if(path==='/gateway/v1/profile')return Response.json(profile);
   if(path==='/gateway/v1/bundle')return Response.json(core);
   if(path==='/gateway/v1/authority')return Response.json({authorityContextRef:randomUUID()});
   if(path===contract.routes.query)return Response.json({profileId:contract.profileId,profileVersion:contract.profileVersion,incidents:[item]});
   if(path===companion.routes.current){
    assert.equal(new Headers(init?.headers).get('x-pwce-review-contract'),companion.bundleDigest);
    assert.equal(body.operation,'incident.review.current');
    assert.equal(body.metadataDigest,createHash('sha256').update(JSON.stringify([item])).digest('hex'));
    return Response.json({profileId:companion.profileId,profileVersion:companion.profileVersion,mediaAllowed:state.grant,
      metadataDigest:state.wrong?'0'.repeat(64):body.metadataDigest,validForMs:state.ms,...(state.malformed?{raw:'withhold'}:{})});
   }
   if(path===contract.routes.media)return new Response(bytes,{headers:{'content-type':item.media.mime,
    'content-length':String(bytes.length),'x-pwce-content-sha256':item.media.sha256}});
   throw Error('Unexpected incident route');
  }};
 const app=createLifestreamServer({config,localAuth:{stateDirectory:join(directory,'auth'),installerToken,now:()=>clock},
   audiencePrivacy:{sourceIds:[]},incidentReview:options});
  await app.start();t.after(()=>app.shutdown());const base=`http://127.0.0.1:${app.address().port}`;
  const client=async(username='owner',selectedPassword=password,setup=false)=>{
    const headers:Record<string,string>={origin:base,'content-type':'application/json'};
    const request=(path:string,body?:unknown,extra:Record<string,string>={})=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...headers,...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const enrolled=await request('/api/auth/v1/'+(setup?'setup':'sign-in'),{username,password:selectedPassword,...(setup?{installerToken}:{})});assert.equal(enrolled.status,setup?201:200);
    headers.cookie=enrolled.headers.get('set-cookie')!.split(';')[0]!;const {session}=await enrolled.json();headers['x-lifestream-csrf']=session.csrfToken;
    const read=async(path:string,body?:unknown,status=200)=>{const response=await request(path,body),value=await response.json();assert.equal(response.status,status,JSON.stringify(value));return value;};
    const endpoint=await read('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',bindingKey:randomUUID()});await read('/api/runtime/v1/audience',{mode:'solo',seconds:300});
    return {headers,request,read,session,endpoint};
  };
  const owner=await client('owner',password,true),created=await owner.read('/api/admin/v1/assistants',{displayName:'Synthetic incident Assistant'},201),assistantId=created.assistantId;
  await owner.read(`/api/admin/v1/assistants/${assistantId}/activate`,{profileId:created.profile.profileId,expectedActiveRevision:null});

 const path='/api/runtime/v1/incidents',query='?assistantId='+assistantId;
 const view=()=>owner.read(path+query+'&review=current');
 const confirmed=(revision:string)=>({'x-lifestream-incident-review':revision});
 const check=(revision:string)=>owner.request(path+'/current'+query,undefined,confirmed(revision));
 const download=(revision:string)=>owner.request(path+'/media'+query+'&evidenceRef='+encodeURIComponent(item.evidenceRef),undefined,confirmed(revision));
 return {app,base,client,owner,path,query,item,calls,state,check,download,view,confirmed,advance:(ms:number)=>{clock+=ms;}};
}
test('the private owner can review from the same personal endpoint and the old v1 list remains available',async t=>{
 const f=await fixture(t);
 assert.equal((await f.owner.read(f.path+f.query)).incidents.length,1);
 const result=await f.view();
 assert.equal(result.review.mediaAllowed,true);
 const ref=result.review.revision;
 assert.equal((await f.check(ref)).status,200);
 assert.doesNotMatch(JSON.stringify(result),/authorityContext|token|metadataDigest/);
 const media=await f.download(ref);
 assert.equal(media.status,200);assert.equal(media.headers.get('cache-control'),'no-store');
 assert.equal(await media.text(),'synthetic media');
 const other=await f.client();
 const rejected=await other.request(f.path+'/current'+f.query,undefined,f.confirmed(ref));
 assert.ok([403,409].includes(rejected.status));
 assert.doesNotMatch(await rejected.text(),/Synthetic incident|authorityContext/);
 assert.equal((await f.owner.request(f.path+f.query+'&review=current&review=current')).status,422);
 assert.equal((await f.owner.request(f.path+f.query+'&review=current',undefined,{'x-lifestream-user-context':randomUUID()})).status,409);
 assert.equal((await f.owner.request(f.path+f.query,{})).status,405);
});

test('a switched audience retires review even after returning to a personal endpoint',async t=>{
 const f=await fixture(t);
 const ref=(await f.view()).review.revision;
 await f.owner.read('/api/runtime/v1/audience',{mode:'shared'});
 assert.equal((await f.download(ref)).status,403);
 await f.owner.read('/api/runtime/v1/audience',{mode:'solo',seconds:300});
 assert.equal((await f.check(ref)).status,409);
 assert.equal(f.calls.filter(c=>c.path===contract.routes.media).length,0);
 const next=await f.view();assert.notEqual(next.review.revision,ref);
 f.state.grant=false;
 assert.equal((await f.check(next.review.revision)).status,409);
 const denied=await f.view();
 assert.equal(denied.review.mediaAllowed,false);
 assert.equal((await f.download(denied.review.revision)).status,409);
 assert.equal(f.calls.filter(c=>c.path===contract.routes.media).length,0);
});

test('a private HTTP response cannot complete after logout during the producer read',async t=>{
 const f=await fixture(t);const ref=(await f.view()).review.revision;
 let release!:()=>void,entered!:()=>void;
 const held=new Promise<void>(resolve=>{release=resolve;});
 const started=new Promise<void>(resolve=>{entered=resolve;});
 f.state.hook=async path=>{if(path===contract.routes.media){entered();await held;}};
 const pending=f.download(ref);
 try{
   await Promise.race([started,pending.then(()=>assert.fail('media was not requested'))]);
   await f.owner.read('/api/auth/v1/sign-out',{});
 } finally {release();}
 const result=await pending;
 assert.equal(result.status,403);assert.doesNotMatch(await result.text(),/synthetic media/);
 assert.equal((await f.check(ref)).status,401);
});
