import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,randomUUID} from 'node:crypto';
import {request as httpRequest} from 'node:http';
import {WebSocket} from 'ws';
import {setTimeout as delay} from 'node:timers/promises';
import {createContractValidator} from '@lifestream/contracts';
import {createLifestreamServer} from '../src/index.ts';
import {loadProfile} from '../src/config/loader.ts';
import {FixtureInferenceProvider} from '@lifestream/runtime/inference/fixture';

async function fixture(t:any){
 const root=await mkdtemp(join(tmpdir(),'ls-handoff-'));t.after(()=>rm(root,{recursive:true,force:true}));const config=loadProfile('test');config.storage={databasePath:join(root,'state.sqlite'),artifactDirectory:join(root,'artifacts')};config.authority.authentication='local-password';const password=randomBytes(24).toString('hex'),installerToken=randomBytes(32).toString('hex'),sessionEnvironmentId=randomUUID(),options={config,sessionEnvironmentId,localAuth:{stateDirectory:join(root,'auth'),installerToken},audiencePrivacy:{sourceIds:[]}};
 let app=createLifestreamServer(options);await app.start();t.after(()=>app.shutdown());const port=app.address().port,base=`http://127.0.0.1:${port}`;
 type Client={headers:Record<string,string>;sessionId:string;principalId:string;request:(path:string,body?:unknown,headers?:Record<string,string>)=>Promise<Response>};
 const client=async(setup=false,username='owner',clientPassword=password):Promise<Client>=>{
  const headers:Record<string,string>={origin:base,'content-type':'application/json'};const request=(path:string,body?:unknown,extra={})=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...headers,...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const response=await request('/api/auth/v1/'+(setup?'setup':'sign-in'),{username,password:clientPassword,...(setup?{installerToken}:{})});assert.equal(response.status,setup?201:200);headers.cookie=response.headers.get('set-cookie')!.split(';')[0]!;const {session}=await response.json();headers['x-lifestream-csrf']=session.csrfToken;return {headers,sessionId:session.sessionId,principalId:session.principalId,request};
 };
 const source=await client(true);const created=await(await source.request('/api/admin/v1/assistants',{displayName:'Synthetic handoff Assistant'})).json(),assistantId=created.assistantId;assert.equal((await source.request(`/api/admin/v1/assistants/${assistantId}/activate`,{profileId:created.profile.profileId,expectedActiveRevision:null})).status,200);
 const configure=async(c:Client,bindingKey=randomUUID())=>{assert.equal((await c.request('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',bindingKey})).status,200);assert.equal((await c.request('/api/runtime/v1/audience',{mode:'solo',seconds:300})).status,200);};await configure(source);
 const handoff=(c:Client,operation:string,extra={})=>c.request('/api/runtime/v1/handoff',{assistantId,operation,...extra});
 const inspect=(c:Client)=>c.request('/api/runtime/v1/handoff?assistantId='+assistantId);
 const ready=async(c:Client)=>{const r=await handoff(c,'ready');assert.equal(r.status,200,await r.clone().text());return r.json();};
 const prepare=async(target:Client)=>{const r=await ready(target),p=await handoff(source,'prepare',{destinationReadinessId:r.readinessId});assert.equal(p.status,200,await p.clone().text());return p.json();};
 const commit=(review:any,headers={})=>source.request(`/api/runtime/v1/sessions/${source.sessionId}/handoff`,review.request,headers);
 return {get app(){return app;},config,base,source,client,configure,assistantId,handoff,inspect,ready,prepare,commit,sessionEnvironmentId,restart:async()=>{await app.shutdown();app=createLifestreamServer({...options,port});await app.start();}};
}

test('authenticated linked-session handoff transfers bounded dialogue once and preserves destination choices',{timeout:15000},async t=>{
 const f=await fixture(t),target=await f.client();await f.configure(target);
 const response=await f.source.request('/api/runtime/v1/messages',{assistantId:f.assistantId,userInput:'SYNTHETIC_HANDOFF_ORCHID'});assert.equal(response.status,200);assert.match(await response.text(),/interaction.completed/);
 const sourceBefore=(f.app as any).database.connection.prepare('SELECT * FROM sessions WHERE id=?').get(f.source.sessionId),targetBefore=await(await target.request('/api/runtime/v1/session-context')).json();
 const reviewed=await f.prepare(target);assert.ok(reviewed.dialogueEntries>=1);assert.doesNotMatch(JSON.stringify(reviewed),/SYNTHETIC_HANDOFF_ORCHID/);assert.equal((await f.commit(reviewed,{'x-lifestream-csrf':'wrong'})).status,403);
 const result=await f.commit(reviewed),body=await result.json();assert.equal(result.status,200,JSON.stringify(body));assert.equal(createContractValidator().validate('https://lifestream.dev/contracts/runtime-api/1.0.0#/$defs/HandoffResponse',body).valid,true);
 assert.equal(body.result.destinationSession.conversationId,sourceBefore.conversation_id);assert.equal(body.result.destinationSession.sessionId,target.sessionId);assert.equal(body.result.destinationSession.environmentId,f.sessionEnvironmentId);assert.equal(body.result.authorization.grantsTransferred,false);assert.equal(body.result.newLease,null);
 assert.equal((await f.commit(reviewed)).status,200,'exact lost-response replay');assert.equal((await f.commit({...reviewed,request:{...reviewed.request,correlationId:randomUUID()}})).status,409);
 const after=await(await target.request('/api/runtime/v1/session-context')).json();assert.equal(after.revision,targetBefore.revision+1);assert.equal(after.endpoint.endpointId,targetBefore.endpoint.endpointId);assert.equal(after.endpoint.privacyClass,targetBefore.endpoint.privacyClass);
 for(const path of ['messages','tts','stt'])assert.equal((await f.source.request('/api/runtime/v1/'+path,{assistantId:f.assistantId,userInput:'ended'})).status,409);
 assert.equal((await f.source.request('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession'})).status,409);
 assert.equal((await f.handoff(target,'ready')).status,409,'transferred destination is no longer unused');
 let sections='';t.mock.method(FixtureInferenceProvider.prototype,'generate',async function*(request:any){sections=JSON.stringify(request.sections);yield {kind:'text',text:'Synthetic continued reply.'};yield {kind:'done'};});
 const continued=await target.request('/api/runtime/v1/messages',{assistantId:f.assistantId,userInput:'Continue here.'});assert.match(await continued.text(),/interaction.completed/);assert.match(sections,/SYNTHETIC_HANDOFF_ORCHID/);
 const rows=(f.app as any).database.connection.prepare('SELECT * FROM session_handoff_records').all();assert.equal(rows.length,1);assert.doesNotMatch(JSON.stringify(rows),/SYNTHETIC_HANDOFF_ORCHID/);assert.equal((f.app as any).database.connection.prepare('SELECT count(*) AS n FROM automatic_memory_work').get().n,0,'history import does not enqueue memory');
 await f.restart();await f.source.request('/api/runtime/v1/audience',{mode:'solo',seconds:300});assert.equal((await f.commit(reviewed)).status,200,'durable receipt replay after restart');await target.request('/api/runtime/v1/audience',{mode:'solo',seconds:300});sections='';await(await target.request('/api/runtime/v1/messages',{assistantId:f.assistantId,userInput:'After restart.'})).text();assert.doesNotMatch(sections,/SYNTHETIC_HANDOFF_ORCHID/,'handoff does not silently persist raw dialogue');
});

test('handoff rejects changed privacy, busy endpoints, forged review and reused destinations',{timeout:15000},async t=>{
 const f=await fixture(t),target=await f.client();await f.configure(target);
 const same=await f.ready(f.source);assert.equal((await f.handoff(f.source,'prepare',{destinationReadinessId:same.readinessId})).status,409);
 const ready=await f.ready(target);assert.equal((await f.handoff(f.source,'prepare',{destinationReadinessId:randomUUID()})).status,409);assert.equal((await f.handoff(f.source,'prepare',{destinationReadinessId:ready.readinessId,principalId:randomUUID()})).status,422);
 await f.handoff(target,'cancel');assert.equal((await f.handoff(f.source,'prepare',{destinationReadinessId:ready.readinessId})).status,409);
 const stale=await f.prepare(target);await target.request('/api/runtime/v1/audience',{mode:'shared'});const failed=await f.commit(stale);assert.equal(failed.status,409);const failure=await failed.json();assert.equal(failure.status,'failed');assert.equal(createContractValidator().validate('https://lifestream.dev/contracts/runtime-api/1.0.0#/$defs/HandoffResponse',failure).valid,true);
 assert.equal((await(await f.source.request('/api/runtime/v1/session-context')).json()).revision,1);await target.request('/api/runtime/v1/audience',{mode:'solo',seconds:300});
 const review=await f.prepare(target),lease=(f.app as any).audioOwnership.acquire(target.sessionId,(await(await target.request('/api/runtime/v1/session-context')).json()).endpoint.endpointId,randomUUID(),new Date(Date.now()+60000).toISOString());assert.equal((await f.commit(review)).status,409);(f.app as any).audioOwnership.release(lease);
 let enter:()=>void=()=>{},release:()=>void=()=>{};const entered=new Promise<void>(r=>{enter=r;}),gate=new Promise<void>(r=>{release=r;});t.after(release);t.mock.method(FixtureInferenceProvider.prototype,'generate',async function*(){enter();await gate;yield {kind:'text',text:'Synthetic held turn.'};yield {kind:'done'};});
 const r=await f.ready(target),pending=f.source.request('/api/runtime/v1/messages',{assistantId:f.assistantId,userInput:'A held synthetic turn.'});await entered;assert.equal((await f.handoff(f.source,'prepare',{destinationReadinessId:r.readinessId})).status,409);release();await(await pending).text();
 await(await target.request('/api/runtime/v1/messages',{assistantId:f.assistantId,userInput:'Destination now used.'})).text();assert.equal((await f.handoff(target,'ready')).status,409);
});

test('handoff audit failure rolls back both sessions and volatile dialogue',{timeout:15000},async t=>{
 const f=await fixture(t),target=await f.client();await f.configure(target);await(await f.source.request('/api/runtime/v1/messages',{assistantId:f.assistantId,userInput:'SYNTHETIC_ROLLBACK_ORCHID'})).text();const review=await f.prepare(target),db=(f.app as any).database.connection;
 db.exec("CREATE TRIGGER synthetic_handoff_failure BEFORE INSERT ON session_handoff_records BEGIN SELECT RAISE(ABORT,'synthetic audit failure'); END;");assert.equal((await f.commit(review)).status,503);assert.equal(db.prepare('SELECT status FROM sessions WHERE id=?').get(f.source.sessionId).status,'active');assert.equal(db.prepare('SELECT revision FROM sessions WHERE id=?').get(target.sessionId).revision,1);assert.equal(db.prepare('SELECT count(*) AS n FROM session_handoff_records').get().n,0);db.exec('DROP TRIGGER synthetic_handoff_failure');
 const server=f.app as any;
 const own=(session:string)=>server.audioLease({},session,db.prepare('SELECT endpoint_id FROM sessions WHERE id=?').get(session).endpoint_id,new Date(Date.now()+60000).toISOString(),()=>true);
 assert.throws(()=>own(f.source.sessionId),/unavailable/,'uncertain transfer withholds the old source');
 assert.throws(()=>own(target.sessionId),/unavailable/,'uncertain transfer withholds the receiver');
 const state=await f.inspect(f.source);assert.equal(state.status,200);
 assert.equal((await state.json()).ownershipReconciled,true,'read back the two unchanged sessions after rollback');
 const original=own(f.source.sessionId);assert.ok(original.current());original.release();
 let input='';t.mock.method(FixtureInferenceProvider.prototype,'generate',async function*(request:any){input=JSON.stringify(request.sections);yield {kind:'text',text:'Retained source.'};yield {kind:'done'};});await(await f.source.request('/api/runtime/v1/messages',{assistantId:f.assistantId,userInput:'Continue at source.'})).text();assert.match(input,/SYNTHETIC_ROLLBACK_ORCHID/);
 const fresh=await f.prepare(target);assert.equal((await f.commit(fresh)).status,200);
});

test('two reviewed sources cannot both commit into one destination; readiness does not survive restart',{timeout:15000},async t=>{
 const f=await fixture(t),target=await f.client(),other=await f.client();await f.configure(target);await f.configure(other);
 const r=await f.ready(target),first=await(await f.handoff(f.source,'prepare',{destinationReadinessId:r.readinessId})).json(),second=await(await f.handoff(other,'prepare',{destinationReadinessId:r.readinessId})).json();
 assert.equal((await f.commit(first)).status,200);const failed=await other.request(`/api/runtime/v1/sessions/${other.sessionId}/handoff`,second.request);assert.equal(failed.status,409);assert.equal((await failed.json()).status,'failed');assert.equal((f.app as any).database.connection.prepare('SELECT status FROM sessions WHERE id=?').get(other.sessionId).status,'active');
 const next=await f.client();await f.configure(next);const ready=await f.ready(next);await f.restart();await other.request('/api/runtime/v1/audience',{mode:'solo',seconds:300});assert.equal((await f.handoff(other,'prepare',{destinationReadinessId:ready.readinessId})).status,409);await next.request('/api/runtime/v1/audience',{mode:'solo',seconds:300});assert.equal((await(await f.inspect(next)).json()).ready,null);
});

test('handoff rechecks source dialogue and endpoint identity',{timeout:15000},async t=>{
 const f=await fixture(t),target=await f.client();await f.configure(target);const first=await f.prepare(target);await(await f.source.request('/api/runtime/v1/messages',{assistantId:f.assistantId,userInput:'A later accepted turn invalidates that review.'})).text();assert.equal((await f.commit(first)).status,409);
 const sourceBinding=(f.app as any).database.connection.prepare('SELECT binding_key FROM endpoint_bindings WHERE endpoint_id=(SELECT endpoint_id FROM sessions WHERE id=?)').get(f.source.sessionId).binding_key;
 const sameEndpoint=await f.client();await f.configure(sameEndpoint,sourceBinding);const ready=await f.ready(sameEndpoint);assert.equal((await f.handoff(f.source,'prepare',{destinationReadinessId:ready.readinessId})).status,409);
});

test('ordinary Assistant administrator loses reviewed and held handoff access when its grant is revoked',{timeout:15000},async t=>{
 const f=await fixture(t),password=randomBytes(24).toString('hex');
 const account=await f.source.request('/api/auth/v1/accounts',{username:'assistant-admin',password});assert.equal(account.status,201);const {principalId}=await account.json();
 const permission=async(administer:boolean)=>{assert.equal((await f.source.request('/api/auth/v1/permissions',{principalId,assistantId:f.assistantId,administer})).status,200);};await permission(true);
 const source=await f.client(false,'assistant-admin',password),target=await f.client(false,'assistant-admin',password);await f.configure(source);await f.configure(target);
 const auth=(f.app as any).localAuth,db=(f.app as any).database.connection;
 assert.equal(auth.isSystemAdministrator(auth.hostSessionContext(source.sessionId)),false);assert.equal(auth.canAdminister(auth.hostSessionContext(source.sessionId),f.assistantId),true);
 const prepare=async()=>{const ready=await f.ready(target),response=await f.handoff(source,'prepare',{destinationReadinessId:ready.readinessId});assert.equal(response.status,200);return response.json();};
 const review=await prepare(),path=`/api/runtime/v1/sessions/${source.sessionId}/handoff`,body=JSON.stringify(review.request);
 // Hold the real HTTP body after the original CSRF/context checks. Revocation
 // must be evaluated again before committing either session or its receipt.
 let entered!:()=>void,bodyRead!:()=>void,settled!:(status:number)=>void;
 const admitted=new Promise<void>(r=>entered=r),reading=new Promise<void>(r=>bodyRead=r),status=new Promise<number>(r=>settled=r);
 const observe=(request:any)=>{if(request.url===path){entered();request.once('data',bodyRead);}};(f.app as any).server.on('request',observe);
 const pending=httpRequest(f.base+path,{method:'POST',headers:{...source.headers,'transfer-encoding':'chunked'}},response=>{response.resume();response.on('end',()=>settled(response.statusCode!));});pending.on('error',()=>settled(0));t.after(()=>{pending.destroy();(f.app as any).server.off('request',observe);});
 pending.flushHeaders();await admitted;pending.write(body.slice(0,8));await reading;await permission(false);pending.end(body.slice(8));assert.equal(await status,403,'body admitted before revocation cannot commit afterward');
 assert.equal(auth.canAdminister(auth.hostSessionContext(source.sessionId),f.assistantId),false);assert.equal((await source.request(path,review.request)).status,403,'stale reviewed request remains denied');assert.equal((await f.inspect(target)).status,422);
 assert.equal(db.prepare('SELECT status FROM sessions WHERE id=?').get(source.sessionId).status,'active');assert.equal(db.prepare('SELECT revision FROM sessions WHERE id=?').get(target.sessionId).revision,1);assert.equal(db.prepare('SELECT count(*) AS n FROM session_handoff_records').get().n,0);
 await permission(true);const fresh=await prepare();assert.equal((await source.request(path,fresh.request)).status,200,'restored scoped grant permits a newly reviewed handoff');
});

test('enrolled system-wide Owner retains handoff access after only its Assistant grant is removed',{timeout:15000},async t=>{
 const f=await fixture(t),target=await f.client();await f.configure(target);const auth=(f.app as any).localAuth,context=auth.hostSessionContext(f.source.sessionId);
 assert.equal(context.principalId,auth.enrollmentPrincipal());assert.equal(auth.isSystemAdministrator(context),true);const review=await f.prepare(target);
 assert.equal((await f.source.request('/api/auth/v1/permissions',{principalId:f.source.principalId,assistantId:f.assistantId,administer:false})).status,200);
 assert.equal((f.app as any).database.connection.prepare('SELECT administer FROM local_assistant_permissions WHERE principal_id=? AND assistant_id=?').get(f.source.principalId,f.assistantId).administer,0);
 assert.equal(auth.canAdminister(auth.hostSessionContext(f.source.sessionId),f.assistantId),true);assert.equal((await f.inspect(target)).status,200);assert.equal((await f.commit(review)).status,200);
});

test('Assistant administration permission does not delegate another principal’s handoff or receipts',{timeout:15000},async t=>{
 const f=await fixture(t),guestPassword=randomBytes(24).toString('hex'),provisioned=await f.source.request('/api/auth/v1/accounts',{username:'guest',password:guestPassword});assert.equal(provisioned.status,201);const guestId=(await provisioned.json()).principalId;assert.equal((await f.source.request('/api/auth/v1/permissions',{principalId:guestId,assistantId:f.assistantId,administer:true})).status,200);
 const signed=await f.source.request('/api/auth/v1/sign-in',{username:'guest',password:guestPassword}),signedBody=await signed.json(),headers={origin:f.base,'content-type':'application/json',cookie:signed.headers.get('set-cookie')!.split(';')[0]!,'x-lifestream-csrf':signedBody.session.csrfToken};const guest={sessionId:signedBody.session.sessionId,principalId:guestId,headers,request:(path:string,body?:unknown)=>fetch(f.base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})})};await f.configure(guest);const ready=await f.ready(guest);assert.equal((await(await f.inspect(f.source)).json()).destinations.length,0);assert.equal((await f.handoff(f.source,'prepare',{destinationReadinessId:ready.readinessId})).status,409);
 const target=await f.client();await f.configure(target);const review=await f.prepare(target);assert.equal((await f.commit(review)).status,200);assert.deepEqual((await(await f.inspect(guest)).json()).records,[]);assert.equal((await guest.request(`/api/runtime/v1/sessions/${f.source.sessionId}/handoff`,review.request)).status,403);
});

test('input bodies arriving after the source ended cannot open speech or transcription',{timeout:15000},async t=>{
 const f=await fixture(t),target=await f.client();await f.configure(target);const review=await f.prepare(target),pending=[];
 for(const path of ['tts','stt']){
  let responseStatus:(status:number)=>void=()=>{},started:()=>void=()=>{};const status=new Promise<number>(r=>{responseStatus=r;}),entered=new Promise<void>(r=>{started=r;});(f.app as any).server.once('request',started);
  const request=httpRequest(f.base+'/api/runtime/v1/'+path,{method:'POST',headers:{...f.source.headers,'transfer-encoding':'chunked'}},response=>{response.resume();response.on('end',()=>responseStatus(response.statusCode!));});request.on('error',()=>responseStatus(0));t.after(()=>request.destroy());request.flushHeaders();await entered;pending.push({request,status});
 }
 assert.equal((await f.commit(review)).status,200);for(const {request,status} of pending){request.end(JSON.stringify({text:'Late speech.',audioInputId:randomUUID(),frames:[{sampleCount:1}]}));assert.equal(await status,409);}
});

test('reviewed private handoff ends a visual session and only the fresh voice-only session can acquire playback',async t=>{
 const f=await fixture(t),app=f.app as any,target=await f.client();
 app.providers.stt={};app.providers.tts={};
 app.providers.providers.stt={status:'healthy',fixture:true};app.providers.providers.tts={status:'healthy',fixture:true};
 const path='/api/runtime/v1/session-context',inspect='/api/runtime/v1/endpoint-configuration?assistantId='+f.assistantId;
 const response=await target.request(path,{expectedRevision:0,mode:'audio',endpointClass:'voiceOnly',audienceScope:'authenticatedSession',bindingKey:randomUUID()});
 assert.equal(response.status,200,await response.clone().text());
 const ready=await response.json();
 assert.equal(ready.runtimeSelfContext.outputModalities.text,'unavailable');
 assert.equal(ready.runtimeSelfContext.outputModalities.presentation,'notConfigured');
 assert.equal((await target.request('/api/runtime/v1/audience',{mode:'solo',seconds:300})).status,200);
 const details=await (await target.request(inspect)).json();
 assert.equal(details.presentation.required,false);
 assert.equal(details.presentation.renderer,'none');assert.equal(details.presentation.source,'audioOnly');
 assert.equal(details.speechTiming.fallback,'audioOnly');
 assert.equal(details.effective.route.value.endpointId,ready.endpoint.endpointId);
 assert.equal(details.effective.device.value.physicalReadiness,'notObserved');
 assert.equal(details.effective.device.compatible,true);
 assert.equal((await target.request('/api/runtime/v1/presentation',{id:'neutral',scope:'default',digest:'neutral-v1',expectedRevision:0})).status,409);
 const started=await f.source.request('/api/runtime/v1/messages',{assistantId:f.assistantId,userInput:'A private handoff fixture.'});
 assert.equal(started.status,200);await started.text();
 const db=app.database.connection;
 const before=db.prepare('SELECT conversation_id,endpoint_id FROM sessions WHERE id=?').get(f.source.sessionId);
 const review=await f.prepare(target);
 assert.equal(review.destinationRoute.endpointClass,'voiceOnly');
 assert.equal(review.destinationRoute.revision,ready.endpoint.configurationRevision);
 assert.deepEqual(review.destinationRoute.output,['audio']);
 const old=app.audioOwnership.acquire(f.source.sessionId,before.endpoint_id,randomUUID(),new Date(Date.now()+60000).toISOString());
 assert.equal((await f.commit(review)).status,409,'a newly occupied source forbids transfer');
 app.audioOwnership.release(old);
 const transportReview=await f.prepare(target);
 const tts=app.providers.tts;app.providers.tts=undefined;
 assert.equal((await f.commit(transportReview)).status,409,'a receiver that lost speech cannot take a private conversation');
 app.providers.tts=tts;
 const staleDisclosure=await target.request('/api/runtime/v1/audience',{mode:'solo',seconds:300,
  expectedEndpointId:ready.endpoint.endpointId,expectedSessionRevision:0});
 assert.equal(staleDisclosure.status,409);
 const selected=await f.prepare(target);
 const completed=await f.commit(selected);assert.equal(completed.status,200,await completed.clone().text());
 const record=(await completed.json()).result;
 assert.equal(record.destinationSession.mode,'voiceCall');
 assert.equal(record.destinationSession.conversationId,before.conversation_id);
 assert.equal(record.destinationSession.assistantId,f.assistantId);
 assert.equal(record.destinationSession.audioOwnerEndpointId,null);
 assert.equal(record.newLease,null);
 const expires=new Date(Date.now()+60000).toISOString();
 assert.throws(()=>app.audioLease({},f.source.sessionId,before.endpoint_id,expires,()=>true),/unavailable/);
 const current=app.audioLease({},target.sessionId,ready.endpoint.endpointId,expires,()=>true);
 assert.equal(current.current(),true);
 assert.throws(()=>app.audioLease({},target.sessionId,ready.endpoint.endpointId,expires,()=>true));
 assert.equal(app.audioOwnership.release(old),false);assert.equal(current.current(),true);
 assert.equal((await f.commit(selected)).status,200,'a missing response is reconciled from the exact receipt');
 assert.equal(current.current(),true);
 current.release();
 // A real, authenticated receiver must be able to continue with speech.
 // Dispatch synthetic PCM via the transport and keep the actual history,
 // moderation, queue, handoff and endpoint ownership paths in the loop.
 app.providers.stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Continue here by voice.'}};yield {kind:'terminal',outcome:'succeeded'};}};
 app.providers.tts={async *synthesize(input:any){
  yield {kind:'data',segmentId:input.segmentId,frame:{frameId:randomUUID(),sequence:0,sampleOffset:0,
   sampleCount:4800,format:input.format,dataBase64:Buffer.alloc(9600,4).toString('base64')}};
  yield {kind:'terminal',outcome:'succeeded'};
 }};
 let inherited=false;
 t.mock.method(FixtureInferenceProvider.prototype,'generate',async function*(request:any){
  inherited=JSON.stringify(request.sections).includes('A private handoff fixture.');
  yield {kind:'text',text:JSON.stringify({version:'voice-response/1'})+'\n'+JSON.stringify({channel:'speech',text:'An audible continuation.'})+'\n'};
  yield {kind:'done'};
 });
 const reference=(await(await target.request('/api/auth/v1/user-context')).json()).contextRef;
 const socket=new WebSocket(f.base.replace('http:','ws:')+'/api/runtime/v1/audio',{
   headers:{origin:f.base,cookie:target.headers.cookie!,'x-lifestream-user-context':reference}
 });
 t.after(()=>socket.close());
 const events:any[]=[];
 socket.on('message',raw=>events.push(JSON.parse(raw.toString())));
 await new Promise<void>((resolve,reject)=>{socket.once('open',resolve);socket.once('error',reject);});
 async function expect(predicate:(value:any)=>boolean){
  for(let i=0;i<400;i++){
   const found=events.find(predicate);if(found)return found;
   if(events.some(e=>e.type==='error'||e.event?.payload?.state==='failed'))break;
   await delay(10);
  }
  assert.fail('Receiver protocol stopped at '+events.map(e=>e.type+'/'+(e.event?.payload?.state??e.problem?.code??'')).join(','));
 }
 const audioInputId=randomUUID(),format={encoding:'pcm_s16le',sampleRateHz:16000,channels:1};
 socket.send(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId:target.sessionId,
  expectedSessionRevision:record.destinationSession.revision,endpointId:ready.endpoint.endpointId,assistantId:f.assistantId,audioInputId,format}}));
 await expect(e=>e.type==='accepted');
 const audioFrame={frameId:randomUUID(),sequence:0,format,sampleOffset:0,sampleCount:1600,dataBase64:Buffer.alloc(3200,8).toString('base64')};
 socket.send(JSON.stringify({type:'frame',audioInputId,frame:audioFrame}));
 socket.send(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:1600}));
 const terminal=await expect(e=>e.event?.payload?.type==='terminal');
 assert.equal(terminal.event.payload.state,'completed');
 assert.equal(inherited,true,'the receiving voice turn has the transferred conversation');
 const spoken=await expect(e=>e.type==='audio');
 assert.equal(spoken.chunk.timing.endpointId,ready.endpoint.endpointId);
 assert.equal(app.audioOwnership.currentLease(f.source.sessionId),undefined);
 assert.equal(app.audioOwnership.currentLease(target.sessionId).ownerEndpointId,ready.endpoint.endpointId);
 socket.send(JSON.stringify({type:'playbackSettled',interactionTraceId:spoken.interactionTraceId,outcome:'completed',receivedSamples:4800}));
 for(let n=0;n<200&&app.audioOwnership.currentLease(target.sessionId);n++)await delay(10);
 assert.equal(app.audioOwnership.currentLease(target.sessionId),undefined);
 socket.close();await f.restart();
 assert.equal((await (await target.request(path)).json()).endpoint.endpointClass,'voiceOnly');
 assert.equal((f.app as any).audioOwnership.currentLease(target.sessionId),undefined);
});

test('receiver health and the reviewed logical route revision are live handoff conditions',async t=>{
 const f=await fixture(t),target=await f.client();
 await f.configure(target);
 const db=(f.app as any).database.connection,endpoint=(await(await target.request('/api/runtime/v1/session-context')).json()).endpoint;
 const before=db.prepare('SELECT conversation_id FROM sessions WHERE id=?').get(target.sessionId).conversation_id;
 const reviewed=await f.prepare(target);
 db.prepare("UPDATE interaction_endpoints SET health='unavailable' WHERE endpoint_id=?").run(endpoint.endpointId);
 assert.equal((await f.commit(reviewed)).status,409,'lost receiver cannot take the conversation');
 assert.equal(db.prepare('SELECT conversation_id FROM sessions WHERE id=?').get(target.sessionId).conversation_id,before);
 db.prepare("UPDATE interaction_endpoints SET health='healthy' WHERE endpoint_id=?").run(endpoint.endpointId);
 const fresh=await f.prepare(target);
 db.prepare('UPDATE interaction_endpoints SET configuration_revision=configuration_revision+1 WHERE endpoint_id=?').run(endpoint.endpointId);
 assert.equal((await f.commit(fresh)).status,409,'an old review cannot follow an unpublished change in the endpoint route');
 assert.equal(db.prepare('SELECT status FROM sessions WHERE id=?').get(f.source.sessionId).status,'active');
 assert.equal(db.prepare('SELECT conversation_id FROM sessions WHERE id=?').get(target.sessionId).conversation_id,before);
});
