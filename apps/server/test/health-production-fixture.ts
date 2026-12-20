import {AssistantProfileRepository} from '../../../packages/storage-sqlite/src/assistant-profile.ts';
import {HealthPolicyOwner,healthPolicyContextIdentity} from '../src/runtime/mobile-context-policy-owner.ts';
import {healthProductionBackendOptions} from '../src/runtime/health-production-composition.ts';
import {healthSourceConsentPin,healthSourceConsentResponse,healthSourceConsentDigest} from '../../../packages/contracts/src/mobile-context-health-source-consent.ts';
import {healthPolicyPin,healthPolicyResponse} from '../../../packages/contracts/src/mobile-context-policy-owner.ts';
import {mobileContextPin} from '../../../packages/contracts/src/mobile-context.ts';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {mkdtempSync,chmodSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Duplex} from 'node:stream';import {IncomingMessage,ServerResponse} from 'node:http';
import {loadProfile} from '../src/config/loader.ts';import {audit,createAudit} from '../src/runtime/bounded-audit.mjs';

export const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
// Actual original handlers/Auth/SQL/journal; only synthetic non-listening streams
// and address metadata are substituted. No policy/permission/readiness stubs.
export async function createHealthFixture({createLifestreamServer,mobileSchemaPlan,allowedDurationDays,select,allowMessages,requestTimeout}:any,ordinary=false){
 const root=mkdtempSync(join(tmpdir(),'health-original-policy-'));chmodSync(root,0o700);
 const config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'test.sqlite'),artifactDirectory:join(root,'artifacts')};
 const invalidations:unknown[]=[],transcript:unknown[]=[],installerToken=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex');
 const profile={environmentId:randomUUID(),destinationId:'synthetic-health-server',maximumRecordsPerHuman:100,maximumControlOperationsPerHuman:50,finite:{allowedDurationDays,allowedAnchors:['sourceEnd','firstAuthoritativeImport'] as const}};
 const selected=select(profile);
 const options={...selected,mobileSchemaPlan,config,sessionEnvironmentId:profile.environmentId,personalPhoneAccess:{mode:'authenticatedSession',authenticatedAfterMs:0},audiencePrivacy:{},historyRetention:{mode:'disabled'},historyStateRoot:root,localAuth:{stateDirectory:join(root,'auth'),installerToken}};
 // Explicit disposable empty-source provisioning through the ORIGINAL journal,
 // before selecting production availability. No grant and no runtime shortcut.
 const {mobileContext,...bootstrap}=options;const provisioning=createLifestreamServer(bootstrap as any);provisioning.admin.recovery.journal.enableSources('initializeEmpty');await provisioning.shutdown();


 let app=createLifestreamServer(options as any),owner:any;
 const origin='http://127.0.0.1:52997';
 const bindTransport=()=>{app.address=()=>({host:'127.0.0.1',port:52997});app.server.listen=(()=>{queueMicrotask(()=>app.server.emit('listening'));return app.server;}) as any;};bindTransport();
 const raw=async(method:string,path:string,headers:Record<string,string>,body:Buffer)=>{
  assert.ok(['/api/auth/v1/accounts','/api/auth/v1/sign-in','/api/auth/v1/setup','/api/auth/v1/user-context','/api/runtime/v1/session-context','/api/runtime/v1/mobile-context','/api/runtime/v1/mobile-context-policy'].includes(path)||(allowMessages&&path==='/api/runtime/v1/messages'),'closed synthetic driver route');
  assert.ok(body.length<=262144);const socket=new Duplex({read(){},write(_chunk,_encoding,done){done();}});Object.defineProperty(socket,'remoteAddress',{value:'127.0.0.1'});
  const req=new IncomingMessage(socket as any);req.method=method;req.url=path;req.httpVersion='1.1';req.httpVersionMajor=1;req.httpVersionMinor=1;req.complete=true;req.headers={host:'127.0.0.1:52997',origin,'content-type':'application/json',...headers,'content-length':String(body.length)};req.rawHeaders=Object.entries(req.headers).flatMap(([k,v])=>[k,String(v)]);
  const res=new ServerResponse(req),chunks:Buffer[]=[];res.assignSocket(socket as any);
  const write=res.write.bind(res),end=res.end.bind(res);
  res.write=((chunk:any,...args:any[])=>{chunks.push(Buffer.from(chunk));return (write as any)(chunk,...args);}) as any;
  res.end=((chunk?:any,...args:any[])=>{if(chunk!==undefined&&chunk!==null)chunks.push(Buffer.from(chunk));return (end as any)(chunk,...args);}) as any;
  const response=await new Promise<{status:number;headers:Record<string,unknown>;body:Buffer}>((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('synthetic_handler_timeout:'+path)),requestTimeout);res.once('finish',()=>{clearTimeout(timer);resolve({status:res.statusCode,headers:res.getHeaders(),body:Buffer.concat(chunks)});});res.once('error',reject);app.server.emit('request',req,res);req.push(body);req.push(null);});socket.destroy();
  transcript.push({method,path,requestBodyBase64:body.toString('base64'),status:response.status,responseBodyBase64:response.body.toString('base64')});return response;
 };
 const request=async(path:string,body?:unknown,extra:Record<string,string>={})=>{const r=await raw(body===undefined?'GET':'POST',path,{...(owner?{cookie:owner.cookie,'x-lifestream-csrf':owner.csrf,...(owner.contextRef?{'x-lifestream-user-context':owner.contextRef}:{})}:{}),...extra},body===undefined?Buffer.alloc(0):Buffer.from(JSON.stringify(body)));return {...r,json:()=>JSON.parse(r.body.toString('utf8'))};};
 try{
  await app.start();
  const setup=await request('/api/auth/v1/setup',{username:'synthetic-health-owner',password,installerToken});assert.equal(setup.status,201,setup.body.toString());const session=setup.json().session;owner={principalId:session.principalId,sessionId:session.sessionId,csrf:session.csrfToken,cookie:String(setup.headers['set-cookie']).split(';')[0],contextRef:''};
  if(ordinary){const provisioned=await request('/api/auth/v1/accounts',{username:'synthetic-source-human',password});assert.equal(provisioned.status,201,provisioned.body.toString());const signed=await request('/api/auth/v1/sign-in',{username:'synthetic-source-human',password,totp:''});assert.equal(signed.status,200,signed.body.toString());const session=signed.json().session;owner={principalId:session.principalId,sessionId:session.sessionId,csrf:session.csrfToken,cookie:String(signed.headers['set-cookie']).split(';')[0],contextRef:''};}
  owner.contextRef=(await request('/api/auth/v1/user-context')).json().contextRef;
  const initial=(await request('/api/runtime/v1/session-context')).json();const bound=await request('/api/runtime/v1/session-context',{expectedRevision:initial.revision,mode:'text',audienceScope:'authenticatedSession',endpointClass:'personalCompanion',bindingKey:randomUUID()});assert.equal(bound.status,200,bound.body.toString());const endpointId=bound.json().endpoint.endpointId;
  owner.contextRef=(await request('/api/auth/v1/user-context')).json().contextRef;
  const mobile=async(operation:string,payload:any)=>{const r=await request('/api/runtime/v1/mobile-context',{producerPin:mobileContextPin,operation,payload});assert.equal(r.status,200,r.body.toString());return r.json().result;};
  const callPolicy=async(operation:string,payload:any,extra:any={})=>{const r=await request('/api/runtime/v1/mobile-context-policy',{producerPin:healthPolicyPin,operation,payload,...extra});assert.equal(r.status,200,r.body.toString());assert.ok(healthPolicyResponse(r.json()));return r.json().result;};
  const decide=async(r:any)=>{const preview=await callPolicy('preview',r);assert.equal(preview.kind,'ready',JSON.stringify(preview));assert.equal((await callPolicy('apply',r,{previewDigest:preview.digest})).kind,'observed');const terminal=await callPolicy('reconcile',r);assert.equal(terminal.kind,'terminal');assert.equal(terminal.binding.family,'healthPolicy');return terminal;};
  return {get app(){return app;},root,origin,owner,endpointId,request,raw,mobile,callPolicy,decide,transcript,invalidations,
   profile,
   actor(){const auth=app.localAuth!,context=auth.bindContext(auth.hostSessionContext(owner.sessionId),owner.contextRef),identity=healthPolicyContextIdentity(app.database,context),history=(app as any).historyReadAccess(context),same=()=>healthSourceConsentDigest(healthPolicyContextIdentity(app.database,context))===healthSourceConsentDigest(identity);return {principalId:owner.principalId,endpointId:identity.endpointId,identity,current:()=>{try{auth.assertCurrent(context,false);return history.current()&&history.ordinarySelf()&&same();}catch{return false;}},assertCurrent:(admin:boolean)=>{auth.assertCurrent(context,admin);auth.csrf(context,owner.csrf,admin);assert.ok(same());},administrator:()=>auth.isSystemAdministrator(context,true),recipientAllowed:(assistant:string)=>history.current()&&history.authorize(assistant)&&(app as any).audiencePermits(context)&&(app as any).personalContextAllowed(assistant,owner.principalId)&&app.admin.calendarSourceAnswersAllowed(assistant,owner.principalId)};},
   consentScope:(e:any,purpose='collection')=>({kind:'sourceConsent',principalId:owner.principalId,collector:'healthKit',sourceNamespace:e.sourceNamespace,category:'SleepSegment',installationId:app.localAuth!.administrators.current().installationId,environmentId:profile.environmentId,destinationId:profile.destinationId,purpose,recipient:null}),
   async consent(operation:string,payload:any){const response=await request('/api/runtime/v1/mobile-context-policy',{producerPin:healthSourceConsentPin,operation,payload});assert.equal(response.status,200,response.body.toString());assert.ok(healthSourceConsentResponse(response.json()),response.body.toString());return response.json().result;},
   async enroll(){let e=await mobile('enroll',{collector:'healthKit'});e=await mobile('bindSource',{enrollmentId:e.enrollmentId,expectedRevision:e.revision,binding:{createNew:true}});return mobile('configure',{enrollmentId:e.enrollmentId,expectedRevision:e.revision,state:'active',configuration:{categories:['SleepSegment'],uses:[],assistantIds:[],collectionPaused:false,usePaused:true}});},
   mapping:()=>({operationId:randomUUID(),command:'approveMapping',expectedRevision:0,scope:{kind:'classification',category:'SleepSegment'},classification:'personal'}),
   retention:(e:any,choice:any={mode:'indefinite'},expectedRevision=0)=>({operationId:randomUUID(),command:'setRawRetention',expectedRevision,mappingRevision:1,scope:{kind:'rawRetention',principalId:owner.principalId,collector:'healthKit',sourceNamespace:e.sourceNamespace,category:'SleepSegment'},choice}),
   change(e:any,upstreamId=randomUUID()){return {schemaVersion:'1.0.0',eventId:randomUUID(),enrollmentId:e.enrollmentId,expectedPolicyRevision:e.revision,source:{collector:'healthKit',namespace:e.sourceNamespace,upstreamId},collectedAt:new Date().toISOString(),mappingVersion:'1.0.0',operation:'upsert',recordType:'SleepSegment',record:{schemaVersion:'1.0.0',startAt:'2026-10-01T00:00:00.000Z',endAt:'2026-10-01T06:00:00.000Z',stage:'coreLight',classification:'measured'}};},
   checkpoint(){return {sql:sha(readFileSync(config.storage.databasePath)),journal:sha(readFileSync(app.admin.recovery.journal.directory+'/journal.json')),records:Number(app.database.connection.prepare('SELECT count(*) n FROM mobile_context_records').get()!.n)};},
   async reopen(active=true){await app.shutdown();const {mobileContext,...inactive}=options;app=createLifestreamServer(active?{...options,mobileContext:{...options.mobileContext,sourceSafetyInitialization:'requireExisting'}} as any:{...inactive,mobileSchemaPlan} as any);bindTransport();await app.start();},
   async close(){await app.shutdown();rmSync(root,{recursive:true,force:true});}
  };
 }catch(error){await app.shutdown();rmSync(root,{recursive:true,force:true});throw error;}
}

export const consentRequest=(f:any,e:any,purpose='collection',expectedRevision=0,validity:any={kind:'untilRevoked'})=>({operationId:randomUUID(),expectedRevision,scope:f.consentScope(e,purpose),command:'requestSourceConsent',validity,reviewDeadlineAt:new Date(Date.now()+300000).toISOString()});
export const consentApproval=(r:any,reserved:any)=>({operationId:randomUUID(),expectedRevision:r.expectedRevision,scope:r.scope,command:'approveSourceConsent',request:r,confirmationDigest:reserved.confirmationDigest,humanConfirmed:true});
export async function approve(f:any,r:any){const reserved=await f.consent('requestApproval',r);assert.equal(reserved.kind,'reserved',JSON.stringify(reserved));const a=consentApproval(r,reserved);assert.equal((await f.consent('approve',a)).kind,'observed');const terminal=await f.consent('reconcile',a);assert.equal(terminal.kind,'terminal',JSON.stringify(terminal));assert.equal(terminal.binding.family,'healthSourceConsent');return {request:r,reserved,approval:a,terminal};}
export async function prepared(f:any){const e=await f.enroll();await f.decide(f.mapping());await f.decide(f.retention(e));return e;}
