import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {request as httpRequest} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {createLifestreamServer} from '../src/index.ts';
import {loadProfile} from '../src/config/loader.ts';

const path='/api/runtime/v1/audience/lease';
const secret=()=>`synthetic-${randomBytes(24).toString('hex')}`;
async function fixture(t,endpointClass='personalCompanion'){
 const root=await mkdtemp(join(tmpdir(),'ls-audience-lease-'));t.after(()=>rm(root,{recursive:true,force:true}));
 let now=Date.now(),authNow=now;const config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
 const installerToken=secret(),app=createLifestreamServer({config,localAuth:{stateDirectory:join(root,'auth'),installerToken,now:()=>authNow},audiencePrivacy:{sourceIds:[],now:()=>now}});await app.start();t.after(()=>app.shutdown());
 const base=`http://127.0.0.1:${app.address().port}`,headers:Record<string,string>={origin:base,'content-type':'application/json'};
 const request=(route:string,body?:unknown,extra:Record<string,string>={})=>fetch(base+route,{method:body===undefined?'GET':'POST',headers:{...headers,...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
 assert.equal((await request(path,{operation:'begin',leaseId:randomUUID(),expectedAudienceRevision:0})).status,401);
 const setup=await request('/api/auth/v1/setup',{username:'synthetic-owner',password:secret(),installerToken});assert.equal(setup.status,201);headers.cookie=setup.headers.get('set-cookie')!.split(';')[0]!;
 const {session}=await setup.json() as {session:{csrfToken:string;sessionId:string;principalId:string}};headers['x-lifestream-csrf']=session.csrfToken;
 assert.equal((await request('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',endpointClass,bindingKey:randomUUID()})).status,200);
 const personal='/api/runtime/v1/audience/personal-session';
 const snapshot=async()=>{const response=await request(personal);assert.equal(response.status,200,await response.clone().text());return response.json();};
 const binding=async()=>{const response=await request('/api/runtime/v1/session-context');assert.equal(response.status,200);return response.json();};
 const command=async(operation='unlock',declarationId=randomUUID())=>{const view=await snapshot(),selected=await binding();return {operation,operationId:randomUUID(),declarationId,expectedAudienceRevision:view.revision,expectedPersonalSessionEpoch:view.personalSessionEpoch,expectedSessionRevision:selected.revision,endpointId:selected.endpoint.endpointId,expectedEndpointRevision:selected.endpoint.configurationRevision};};
 return {app,request,snapshot,command,personal,base,headers,session,advance:(ms:number)=>{now+=ms;},expireAdministration:()=>{authNow+=1_800_000;}};
}
async function denied(response:Response,status:number,code:string){assert.equal(response.status,status,await response.clone().text());assert.equal((await response.json()).code,code);}
async function accepted(response:Response){assert.equal(response.status,200,await response.clone().text());return response.json();}
test('personal phone rejects retired automatic leases and uses explicit continuing-conversation intent',async t=>{
 const f=await fixture(t),initial=await f.snapshot();assert.equal(initial.privateAllowed,false);assert.equal(initial.personalSessionPolicy,'personalDevice');
 for(const operation of ['begin','renew','end'])await denied(await f.request(path,{operation,leaseId:randomUUID(),expectedAudienceRevision:initial.revision}),409,'personal_session_controls_required');
 assert.deepEqual(await f.snapshot(),initial);
 const body=await f.command();
 await denied(await f.request(f.personal,body,{'x-lifestream-csrf':'wrong'}),403,'csrf_rejected');
 await denied(await f.request(f.personal,{...body,declarationId:'not-a-random-uuid'}),422,'personal_session_invalid');
 await denied(await f.request(f.personal,{...body,seconds:300}),422,'personal_session_invalid');
 assert.deepEqual(await f.snapshot(),initial);
 const active=await accepted(await f.request(f.personal,body));assert.equal(active.personalSessionId,body.declarationId);assert.equal(active.privateAllowed,true);assert.equal(active.leaseId,null);assert.equal(active.expiresAt,null);
 const activity=()=>f.app.database.connection.prepare('SELECT admin_last_activity FROM local_sessions WHERE session_id=?').get(f.session.sessionId)!.admin_last_activity,original=activity();
 f.expireAdministration();await denied(await f.request('/api/auth/v1/session'),403,'administration_freshness_required');
 const continuing=await accepted(await f.request('/api/auth/v1/user-context'));assert.equal(continuing.context.authenticatedSessionId,f.session.sessionId);
 f.advance(25000);assert.equal((await f.snapshot()).privateAllowed,true,'Explicit intent has no heartbeat expiry');
 const lock=await f.command('lock',body.declarationId);assert.equal((await accepted(await f.request(f.personal,lock))).privateAllowed,false);assert.equal(activity(),original);
});
test('lease route rejects desktop endpoints and scope changes retire explicit phone intent',async t=>{
 const desktop=await fixture(t,'desktopCompanion');await denied(await desktop.request(path,{operation:'begin',leaseId:randomUUID(),expectedAudienceRevision:0}),403,'audience_lease_personal_endpoint_required');
 const phone=await fixture(t),body=await phone.command();assert.equal((await accepted(await phone.request(phone.personal,body))).privateAllowed,true);
 assert.equal((await phone.request('/api/runtime/v1/session-context',{expectedRevision:1,mode:'text',audienceScope:'unknown'})).status,200);
 await denied(await phone.request(phone.personal),403,'personal_session_scope_required');
 await denied(await phone.request(phone.personal,{...body,operationId:randomUUID()}),403,'personal_session_scope_required');
 assert.equal((await phone.request('/api/runtime/v1/session-context',{expectedRevision:2,mode:'text',audienceScope:'authenticatedSession'})).status,200);
 assert.equal((await phone.snapshot()).privateAllowed,false);assert.equal((await accepted(await phone.request(phone.personal,await phone.command()))).privateAllowed,true);
});
test('explicit replacement and privacy decisions cannot be overwritten by late commands',async t=>{
 const f=await fixture(t),one=await f.command(),opened=await accepted(await f.request(f.personal,one));
 const lock=await f.command('lock',one.declarationId);assert.equal((await accepted(await f.request(f.personal,lock))).privateAllowed,false);
 const two=await f.command(),second=await accepted(await f.request(f.personal,two));assert.equal(second.privateAllowed,true);
 assert.equal((await accepted(await f.request(f.personal,lock))).personalSessionId,two.declarationId);
 assert.equal((await accepted(await f.request(f.personal,one))).personalSessionId,two.declarationId);
 await denied(await f.request(path,{operation:'end',leaseId:one.declarationId,expectedAudienceRevision:opened.revision}),409,'personal_session_controls_required');
 await denied(await f.request('/api/runtime/v1/audience',{mode:'shared',seconds:300}),409,'personal_session_controls_required');
 assert.deepEqual(await f.snapshot(),second);
 assert.equal((await accepted(await f.request(f.personal,await f.command('lock',two.declarationId)))).privateAllowed,false);
});
async function delayed(f:Awaited<ReturnType<typeof fixture>>,t:any,body:unknown){
 const wire=JSON.stringify(body);let observed!:()=>void;const received=new Promise<void>(resolve=>{observed=resolve;});f.app.server.once('request',request=>request.once('data',observed));
 let send!:import('node:http').ClientRequest;const result=new Promise<{status:number;value:any}>((resolve,reject)=>{send=httpRequest(f.base+f.personal,{method:'POST',headers:{...f.headers,'content-length':String(Buffer.byteLength(wire))}},response=>{let raw='';response.on('data',chunk=>raw+=chunk);response.on('end',()=>resolve({status:response.statusCode!,value:JSON.parse(raw)}));});send.on('error',reject);});t.after(()=>send.destroy());
 send.write(wire.slice(0,10));await received;return {finish:()=>{send.end(wire.slice(10));return result;}};
}
test('a delayed explicit unlock rechecks revocation after reading its body',async t=>{
 const f=await fixture(t),pending=await delayed(f,t,await f.command());assert.equal((await f.request('/api/auth/v1/sign-out',{})).status,200);assert.equal((await pending.finish()).status,401);
 await denied(await f.request(f.personal),401,'authentication_required');
});
test('a delayed unlock cannot override a later Lock',async t=>{
 const f=await fixture(t),body=await f.command(),pending=await delayed(f,t,body);
 const locked=await accepted(await f.request(f.personal,await f.command('lock',body.declarationId)));assert.equal(locked.privateAllowed,false);
 const rejected=await pending.finish();assert.equal(rejected.status,409);assert.equal(rejected.value.code,'personal_session_retired');assert.deepEqual(await f.snapshot(),locked);
 assert.equal((await accepted(await f.request(f.personal,await f.command()))).privateAllowed,true);
});
test('sign-out retires active explicit intent and publishes loss before audience stream closes',async t=>{
 const f=await fixture(t),body=await f.command();assert.equal((await accepted(await f.request(f.personal,body))).privateAllowed,true);
 const stream=await f.request('/api/runtime/v1/audience/events?transport=shared-v1'),reader=stream.body!.getReader();t.after(()=>reader.cancel());
 assert.match(Buffer.from((await reader.read()).value!).toString(),new RegExp(body.declarationId));
 assert.equal((await f.request('/api/auth/v1/sign-out',{})).status,200);
 let received='';for(;;){const item=await reader.read();if(item.done)break;received+=Buffer.from(item.value).toString();}
 assert.match(received,/"personalSessionId":null/);assert.match(received,/"privateAllowed":false/);
});
