import {ordinaryControlPin} from '../../../packages/contracts/src/mobile-context-control-settlement.pin.ts';
import {calendarProductionLaunchOptions} from './fixtures/calendar-production-selection.mjs';
import {AssistantProfileRepository} from '../../../packages/storage-sqlite/src/assistant-profile.ts';
import {HealthPolicyOwner,healthPolicyContextIdentity} from '../src/runtime/mobile-context-policy-owner.ts';
import {healthProductionBackendOptions} from '../src/runtime/health-production-composition.ts';
import {healthSourceConsentPin,healthSourceConsentResponse,healthSourceConsentDigest} from '../../../packages/contracts/src/mobile-context-health-source-consent.ts';
import {healthPolicyPin,healthPolicyResponse} from '../../../packages/contracts/src/mobile-context-policy-owner.ts';
import {mobileContextPin} from '../../../packages/contracts/src/mobile-context.ts';
import test from 'node:test';import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {mkdtempSync,chmodSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';import {join} from 'node:path';
import {Duplex} from 'node:stream';import {IncomingMessage,ServerResponse,request as httpRequest} from 'node:http';
import {loadProfile} from '../src/config/loader.ts';import {audit,createAudit} from '../src/runtime/bounded-audit.mjs';
const auditRoot=mkdtempSync(join(tmpdir(),'health-production-audit-'));chmodSync(auditRoot,0o700);
Object.assign(audit,createAudit({root:auditRoot,timers:false}),{start(){}});
const {createLifestreamServer}=await import('../src/index.ts');
const sha=(b:Uint8Array)=>createHash('sha256').update(b).digest('hex');
// Actual original handlers/Auth/SQL/journal; only synthetic non-listening streams
// and address metadata are substituted. No policy/permission/readiness stubs.
export async function createHealthProductionFixture(ordinary=false,personalLists=false,assistantUiMode?:'disabled'){
 const root=mkdtempSync(join(tmpdir(),'health-original-policy-'));chmodSync(root,0o700);
 const config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'test.sqlite'),artifactDirectory:join(root,'artifacts')};
 const invalidations:unknown[]=[],transcript:unknown[]=[],installerToken=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex');
 const profile={environmentId:randomUUID(),destinationId:'synthetic-health-server',maximumRecordsPerHuman:100,maximumControlOperationsPerHuman:50,finite:{allowedDurationDays:[2,30],allowedAnchors:['sourceEnd','firstAuthoritativeImport'] as const}};
 const selected=calendarProductionLaunchOptions({mobileSchemaPlan:'calendar-consent/1',calendarSourceProfile:profileFor('calendar'),healthSourceProfile:profileFor('health')},profile.environmentId);
 function profileFor(kind:string){const {environmentId,...rest}=profile;return {...rest,destinationId:kind==='health'?profile.destinationId:'synthetic-calendar'};}
 const options={...selected,personalLists,...(assistantUiMode?{assistantUiMode}:{}),mobileSchemaPlan:'calendar-consent/1',config,sessionEnvironmentId:profile.environmentId,personalPhoneAccess:{mode:'authenticatedSession',authenticatedAfterMs:0},audiencePrivacy:{},historyRetention:{mode:'disabled'},historyStateRoot:root,localAuth:{stateDirectory:join(root,'auth'),installerToken}};
 // Explicit disposable empty-source provisioning through the ORIGINAL journal,
 // before selecting production availability. No grant and no runtime shortcut.
 const {mobileContext,...bootstrap}=options;const provisioning=createLifestreamServer(bootstrap as any);provisioning.admin.recovery.journal.enableSources('initializeEmpty');await provisioning.shutdown();


 let app=createLifestreamServer(options as any),owner:any;
 let origin='';
 const bindTransport=()=>{};
 const raw=async(method:string,path:string,headers:Record<string,string>,body:Buffer)=>{
  origin='http://127.0.0.1:'+app.address().port;
  const res=await fetch(origin+path,{method,headers:{'content-type':'application/json',origin,...headers},...(method==='GET'?{}:{body:body.toString('utf8')})});
  return {status:res.status,headers:Object.fromEntries(res.headers.entries()),body:Buffer.from(await res.arrayBuffer())};
 };
 const request=async(path:string,body?:unknown,extra:Record<string,string>={})=>{const r=await raw(body===undefined?'GET':'POST',path,{...(owner?{cookie:owner.cookie,'x-lifestream-csrf':owner.csrf,...(owner.contextRef?{'x-lifestream-user-context':owner.contextRef}:{})}:{}),...extra},body===undefined?Buffer.alloc(0):Buffer.from(JSON.stringify(body)));return {...r,json:()=>JSON.parse(r.body.toString('utf8'))};};
 try{
  await app.start();
  const setup=await request('/api/auth/v1/setup',{username:'synthetic-health-owner',password,installerToken});assert.equal(setup.status,201,setup.body.toString());const session=setup.json().session;owner={principalId:session.principalId,sessionId:session.sessionId,csrf:session.csrfToken,cookie:String(setup.headers['set-cookie']).split(';')[0],contextRef:''};
  if(ordinary){const provisioned=await request('/api/auth/v1/accounts',{username:'synthetic-source-human',password});assert.equal(provisioned.status,201,provisioned.body.toString());const signed=await request('/api/auth/v1/sign-in',{username:'synthetic-source-human',password,totp:''});assert.equal(signed.status,200,signed.body.toString());const session=signed.json().session;owner={principalId:session.principalId,sessionId:session.sessionId,csrf:session.csrfToken,cookie:String(signed.headers['set-cookie']).split(';')[0],contextRef:''};}
  const bindingKey=randomUUID();
  async function bindPhone(){
    owner.contextRef=(await request('/api/auth/v1/user-context')).json().contextRef;
    const initial=(await request('/api/runtime/v1/session-context')).json();
    const bound=await request('/api/runtime/v1/session-context',{expectedRevision:initial.revision,mode:'text',audienceScope:'authenticatedSession',endpointClass:'personalCompanion',bindingKey});
    assert.equal(bound.status,200,bound.body.toString());
    owner.contextRef=(await request('/api/auth/v1/user-context')).json().contextRef;
    return bound.json().endpoint.endpointId;
  }
  const endpointId=await bindPhone();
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
   async reopen(active=true){await app.shutdown();const {mobileContext,...inactive}=options;app=createLifestreamServer(active?{...options,mobileContext:{...options.mobileContext,sourceSafetyInitialization:'requireExisting'}} as any:{...inactive,mobileSchemaPlan:'calendar-consent/1'} as any);bindTransport();await app.start();
    owner=undefined;
    const signIn=await request('/api/auth/v1/sign-in',{username:ordinary?'synthetic-source-human':'synthetic-health-owner',password,totp:''});
    assert.equal(signIn.status,200);
    const session=signIn.json().session;
    owner={principalId:session.principalId,sessionId:session.sessionId,csrf:session.csrfToken,cookie:String(signIn.headers['set-cookie']).split(';')[0],contextRef:''};
    assert.equal(await bindPhone(),endpointId);
   },
   async close(){await app.shutdown();rmSync(root,{recursive:true,force:true});}
  };
 }catch(error){await app.shutdown();rmSync(root,{recursive:true,force:true});throw error;}
}

const consentRequest=(f:any,e:any,purpose='collection',expectedRevision=0,validity:any={kind:'untilRevoked'})=>({operationId:randomUUID(),expectedRevision,scope:f.consentScope(e,purpose),command:'requestSourceConsent',validity,reviewDeadlineAt:new Date(Date.now()+300000).toISOString()});
const consentApproval=(r:any,reserved:any)=>({operationId:randomUUID(),expectedRevision:r.expectedRevision,scope:r.scope,command:'approveSourceConsent',request:r,confirmationDigest:reserved.confirmationDigest,humanConfirmed:true});
async function approve(f:any,r:any){const reserved=await f.consent('requestApproval',r);assert.equal(reserved.kind,'reserved',JSON.stringify(reserved));const a=consentApproval(r,reserved);assert.equal((await f.consent('approve',a)).kind,'observed');const terminal=await f.consent('reconcile',a);assert.equal(terminal.kind,'terminal',JSON.stringify(terminal));assert.equal(terminal.binding.family,'healthSourceConsent');return {request:r,reserved,approval:a,terminal};}
async function prepared(f:any){const e=await f.enroll();await f.decide(f.mapping());await f.decide(f.retention(e));return e;}
test('first phone opt-in imports a synthetic sleep record and preserves the configured storage policy on retry',async()=>{
 const f=await createHealthProductionFixture();
 try{
  const e=await f.enroll();
  const setup=()=>f.request('/api/runtime/v1/mobile-context-policy',{schemaVersion:'1.0.0',operation:'preparePhoneStorage',category:'SleepSegment',enrollmentId:e.enrollmentId});
  assert.equal((await setup()).status,409);
  await approve(f,consentRequest(f,e));assert.equal((await setup()).status,409);
  await approve(f,consentRequest(f,e,'transmission'));
  assert.deepEqual((await setup()).json(),{ready:true});
  const before=f.checkpoint();assert.deepEqual((await setup()).json(),{ready:true});assert.deepEqual(before,f.checkpoint());
  const ingest=()=>f.mobile('ingest',{schemaVersion:'1.0.0',changes:[change]});const change=f.change(e);
  assert.equal((await ingest())[0].outcome,'accepted');assert.equal((await ingest())[0].outcome,'duplicate');assert.equal(f.checkpoint().records,1);
 }finally{await f.close();}
});

test('five Apple categories activate through the phone control protocol on loopback',async()=>{
 const f=await createHealthProductionFixture();
 try{
  const categories=['SleepSegment','heartRate','restingHeartRate','respiratoryRate','hrvSDNN'];
  let e:any;
  const control=async(action:any)=>{
   const target={principalId:f.owner.principalId,endpointId:f.endpointId,collector:'healthKit',enrollmentId:e?.enrollmentId??null,sourceNamespace:e?.sourceNamespace??null,expectedRevision:e?.revision??0};
   const payload={schemaVersion:'1.0.0',operationId:randomUUID(),target,action};
   const call=async(operation:string)=>(await f.request('/api/runtime/v1/mobile-context',{operation,payload,producerPin:ordinaryControlPin})).json();
   const observed=await call('control');assert.equal(observed.result?.kind,'observed',JSON.stringify(observed));
   const terminal=(await call('reconcile')).result;
   assert.equal(terminal.kind,'terminal');assert.equal(terminal.control.result.status,'applied');
   e=terminal.control.result.receipt.result.enrollment;
  };
  await control({kind:'enroll'});await control({kind:'bindSource',binding:{createNew:true}});
  await control({kind:'configure',state:'active',configuration:{categories,uses:[],assistantIds:[],collectionPaused:false,usePaused:true}});
  for(const category of categories){
   const d=await f.consent('describe',{category,enrollmentId:e.enrollmentId});assert.equal(d.kind,'descriptor');
   for(const purpose of ['collection','transmission']){
    const req=consentRequest(f,e,purpose);req.scope.category=category;await approve(f,req);
   }
   const res=await f.request('/api/runtime/v1/mobile-context-policy',{schemaVersion:'1.0.0',operation:'preparePhoneStorage',category,enrollmentId:e.enrollmentId});
   assert.equal(res.status,200,category);
  }
  const c=f.change(e);
  const result=await f.mobile('ingest',{schemaVersion:'1.0.0',changes:[c]});assert.equal(result[0].outcome,'accepted',JSON.stringify(result));
 }finally{await f.close();}
});

test('chat pages and an unrelated SQLite write complete while an import is running', async t=>{
 const f=await createHealthProductionFixture();
 try{
  const e=await f.enroll();
  for(const purpose of ['collection','transmission']) await approve(f,consentRequest(f,e,purpose));
  assert.equal((await f.request('/api/runtime/v1/mobile-context-policy',{schemaVersion:'1.0.0',operation:'preparePhoneStorage',category:'SleepSegment',enrollmentId:e.enrollmentId})).status,200);
  const changes=Array.from({length:16},()=>f.change(e)), payload={schemaVersion:'1.0.0',changes};
  const batch={producerPin:mobileContextPin,operation:'ingest',payload};
  const begin=performance.now();
  const incoming=f.request('/api/runtime/v1/mobile-context',batch);
  while(!(f.app as any).healthImports.worker && performance.now()-begin<2500)await new Promise(r=>setTimeout(r,5));
  assert.ok((f.app as any).healthImports.worker);
  const same=f.request('/api/runtime/v1/mobile-context',batch);
  const start=performance.now();
  for(const page of ['/daily/','/control/','/health/ready']){
   const r=await f.request(page);assert.equal(r.status,200,page);
  }
  f.app.database.durableTransaction(()=>f.app.database.exec('CREATE TABLE concurrent_chat_probe(id INTEGER PRIMARY KEY); INSERT INTO concurrent_chat_probe VALUES(1)'));
  assert.ok((f.app as any).healthImports.worker,'chat should finish before the import');
  const elapsed=performance.now()-start;
  const response=await incoming;assert.equal(response.status,200,response.body.toString());
  assert.deepEqual(response.json().result.map((v:any)=>v.outcome),changes.map(()=>'accepted'));
  assert.deepEqual((await same).json(),response.json());
  assert.equal(f.checkpoint().records,changes.length);
  t.diagnostic(`Both pages, readiness and a durable write took ${Math.round(elapsed)} ms during a ${Math.round(performance.now()-begin)} ms import`);
  const duplicate=await f.mobile('ingest',payload);
  assert.ok(duplicate.every((v:any)=>v.outcome==='duplicate'));assert.equal(f.checkpoint().records,changes.length);
  await f.reopen();
  const replay=await f.mobile('ingest',payload);assert.ok(replay.every((v:any)=>v.outcome==='duplicate'));
  const late={schemaVersion:'1.0.0',changes:[f.change(e)]};
  const interrupted=f.request('/api/runtime/v1/mobile-context',{...batch,payload:late});
  while(!(f.app as any).healthImports.worker)await new Promise(r=>setTimeout(r,5));
  (f.app as any).healthImports.stop();
  assert.equal((await interrupted).status,503);assert.equal(f.checkpoint().records,changes.length);
  await f.reopen();
  assert.equal((await f.mobile('ingest',late))[0].outcome,'accepted');
  assert.equal((await f.mobile('ingest',late))[0].outcome,'duplicate');
  const next=f.request('/api/runtime/v1/mobile-context',{...batch,payload:{...payload,changes:[f.change(e),f.change(e)]}});
  while(!(f.app as any).healthImports.worker) await new Promise(r=>setTimeout(r,5));
  const revoke={operationId:randomUUID(),expectedRevision:1,scope:f.consentScope(e,'collection'),command:'revokeSourceConsent'};
  assert.equal((await f.consent('revoke',revoke)).kind,'observed');
  assert.equal((await f.consent('reconcile',revoke)).kind,'terminal');
  assert.equal((await next).status,503);assert.equal(f.checkpoint().records,changes.length+1);
 }finally{await f.close();}
});

async function phoneImportFixture(){
 const f=await createHealthProductionFixture();
 try{
  const e=await f.enroll();
  for(const purpose of ['collection','transmission'])await approve(f,consentRequest(f,e,purpose));
  assert.equal((await f.request('/api/runtime/v1/mobile-context-policy',{schemaVersion:'1.0.0',operation:'preparePhoneStorage',category:'SleepSegment',enrollmentId:e.enrollmentId})).status,200);
  const send=(...changes:any[])=>f.request('/api/runtime/v1/mobile-context',{producerPin:mobileContextPin,operation:'ingest',payload:{schemaVersion:'1.0.0',changes}});
  const describe=()=>f.request('/api/runtime/v1/mobile-context-policy',{producerPin:healthSourceConsentPin,operation:'describe',payload:{category:'SleepSegment',enrollmentId:e.enrollmentId}});
  const count=(table:string)=>Number(f.app.database.connection.prepare('SELECT count(*) AS n FROM '+table).get()!.n);
  const journalPath=join(f.root,'auth','relationship-recovery','journal.json');
  const journal=()=>readFileSync(journalPath);
  return {f,e,send,describe,count,journal,journalPath};
 }catch(error){await f.close();throw error;}
}
test('reviewed orphan preserves the journal, consent and stored data and holds only one record',async()=>{
 const {f,e,send,describe,count,journal,journalPath}=await phoneImportFixture();
 try{
  const original=f.change(e), orphan=f.change(e);
  assert.equal((await send(original)).json().result[0].outcome,'accepted');
  const beforeDecisions=f.app.database.connection.prepare('SELECT * FROM mobile_context_policy_decisions ORDER BY scope_digest,revision').all();
  const initialRows=f.app.database.connection.prepare('SELECT * FROM mobile_context_records').all();
  const j=(f.app as any).admin.importJournal,queue=(f.app as any).healthImports;
  queue.recovery.stage=()=>{}; // Reproduce the previous release.
  const publish=j.publishImport.bind(j);
  j.publishImport=(a:string,b:string)=>{publish(a,b);throw Error('injected rollback');};
  assert.equal((await send(orphan)).status,503);
  await f.reopen();
  assert.equal(count('mobile_context_policy_records'),1);
  const saved=journal(),pins=JSON.parse(saved.toString()).sourceSafety.acceptedImports;
  assert.equal(pins.length,2);
  assert.notEqual((await describe()).json().result?.kind,'descriptor');
  await f.app.shutdown();
  const {execFileSync}=await import('node:child_process');
  const {fileURLToPath}=await import('node:url');
  const tool=fileURLToPath(new URL('../scripts/review-missing-health-proof.py',import.meta.url));
  const args=[tool,'--database',join(f.root,'test.sqlite'),'--journal',journalPath,'--expected-journal-sha256',sha(saved),'--apply'];
  execFileSync('python3',args);execFileSync('python3',args);
  await f.reopen();
  assert.deepEqual(journal(),saved);assert.deepEqual(f.app.database.connection.prepare('SELECT * FROM mobile_context_records').all(),initialRows);
  assert.deepEqual(f.app.database.connection.prepare('SELECT * FROM mobile_context_policy_decisions ORDER BY scope_digest,revision').all(),beforeDecisions);
  assert.equal((await describe()).json().result?.kind,'descriptor');
  const fresh=f.change(e),response=await send(orphan,fresh);
  assert.equal(response.status,200,response.body.toString());
  assert.deepEqual(response.json().result.map((v:any)=>v.outcome),['retryable','accepted']);
  assert.equal(count('mobile_context_records'),2);assert.equal(count('mobile_context_deliveries'),2);
  // A changed proof, missing hold, or an additional orphan must still block.
  f.app.database.connection.prepare("UPDATE mobile_context_reviewed_missing_import SET proof_digest=?").run('f'.repeat(64));
  assert.notEqual((await describe()).json().result?.kind,'descriptor');
 }finally{await f.close();}
});
for(const when of ['before','after']){
 test('cold recovery of a SQL rollback '+when+' journal publication',async()=>{
  const {f,e,send,describe,count,journal}=await phoneImportFixture();
  try{
   const item=f.change(e),j=(f.app as any).admin.importJournal,queue=(f.app as any).healthImports;
   const publish=j.publishImport.bind(j);
   j.publishImport=(a:string,b:string)=>{
    if(when==='after')publish(a,b);
    queue.recovery.recover=()=>{}; // No in-process cleanup is possible after a crash.
    throw Error('injected publication failure');
   };
   assert.equal((await send(item)).status,503);
   assert.equal(count('mobile_context_records'),0);assert.equal(count('mobile_context_deliveries'),0);
   assert.equal(count('health_import_pending_marker_commit'),1);
   const snapshot=journal();await f.reopen();
   assert.deepEqual(journal(),snapshot);
   assert.equal(count('health_import_pending_marker_commit'),0);
   assert.equal(count('mobile_context_policy_records'),when==='after'?1:0);
   assert.equal(count('mobile_context_records'),0);assert.equal(count('mobile_context_deliveries'),0);
   assert.equal((await describe()).json().result.kind,'descriptor');
   assert.equal((await send(item)).json().result[0].outcome,'accepted');
   assert.equal((await send(item)).json().result[0].outcome,'duplicate');
   assert.equal(count('mobile_context_records'),1);assert.equal(count('mobile_context_deliveries'),1);
   assert.equal(JSON.parse(journal().toString()).sourceSafety.acceptedImports.length,1);
  }finally{await f.close();}
 });
}

test('confirmed phone sharing fences scope and finishes after the HTTP client disconnects', async t => {
 const f=await createHealthProductionFixture();
 try {
  const path='/api/runtime/v1/mobile-context-policy';
  const categories=['SleepSegment','heartRate','restingHeartRate','respiratoryRate','hrvSDNN'];
  let e=await f.enroll();
  e=await f.mobile('configure',{enrollmentId:e.enrollmentId,expectedRevision:e.revision,state:'active',configuration:{...e.configuration,categories}});
  for(const category of categories)for(const purpose of ['collection','transmission']){
   const review=consentRequest(f,e,purpose);review.scope.category=category;await approve(f,review);
  }
  const post=async(route:string,body:unknown)=>{const r=await f.request(route,body);assert.ok(r.status<300,r.body.toString());return r.json();};
  const assistant=await post('/api/admin/v1/assistants',{displayName:'Fixture'});
  const assistantId=assistant.assistantId;
  await post('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:assistant.profile.profileId,expectedActiveRevision:null});
  await post('/api/admin/v1/assistants/'+assistantId+'/relationships',{});
  const payload={operation:'phoneAssistantSharing',enrollmentId:e.enrollmentId,assistantId};
  const db=()=>f.app.database.connection;
  const revision=()=>Number(db().prepare('SELECT revision FROM mobile_context_enrollments WHERE enrollment_id=?').get(e.enrollmentId)!.revision);
  const counts=()=>Number(db().prepare("SELECT count(*) n FROM mobile_context_policy_decisions WHERE json_extract(scope_json,'$.purpose')='answers'").get()!.n);
  const snapshot=()=>[revision(),counts(),Number(db().prepare('SELECT count(*) n FROM mobile_context_policy_operations').get()!.n)];
  const sharing=(action:string,extra={})=>f.request(path,{...payload,action,...extra});
  const status=async(expected:boolean)=>assert.deepEqual((await sharing('status')).json(),{enabled:expected,supportsConfirmedEnable:true});
  const freshSharingStatus=()=>new Promise<{enabled:boolean;supportsConfirmedEnable:boolean}>((resolve,reject)=>{
   const body=JSON.stringify({...payload,action:'status'});
   const request=httpRequest(new URL(path,f.origin),{
    method:'POST',agent:false,headers:{origin:f.origin,'content-type':'application/json',
     'content-length':Buffer.byteLength(body),cookie:f.owner.cookie,'x-lifestream-csrf':f.owner.csrf,
     'x-lifestream-user-context':f.owner.contextRef},
   },response=>{
    const chunks:Buffer[]=[];
    response.on('data',chunk=>chunks.push(chunk));
    response.on('error',reject);
    response.on('end',()=>{
     try{
      assert.equal(request.reusedSocket,false,'Status must come from an independent connection');
      assert.equal(response.statusCode,200);
      resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
     }catch(error){reject(error);}
    });
   });
   request.on('error',reject);
   request.end(body);
  });
  const tap=()=>({...payload,action:'confirmEnable',expectedPolicyRevision:revision(),categories:[...categories].reverse()});
  const confirm=async(body:object)=>{const r=await f.request(path,body);assert.equal(r.status,200,r.body.toString());assert.deepEqual(r.json(),{enabled:true});};
  const off=async()=>{assert.deepEqual((await sharing('disable')).json(),{enabled:false});await status(false);};
  const initial=snapshot();
  await status(false);
  for(const [change,code] of [
    [{expectedPolicyRevision:revision()+1},409],[{categories:categories.slice(1)},409],
    [{categories:[categories[0],...categories.slice(0,-1)]},422],[{enrollmentId:randomUUID()},409],
    [{assistantId:randomUUID()},403],[{expectedPolicyRevision:'1'},422],
  ] as const){assert.equal((await f.request(path,{...tap(),...change})).status,code);}
  assert.equal((await f.request(path,tap(),{'x-lifestream-csrf':'invalid'})).status,403);
  assert.deepEqual(snapshot(),initial);
  const start=performance.now(),original=tap();await confirm(original);await status(true);
  t.diagnostic('Fresh tap through status readback: '+Math.round(performance.now()-start)+' ms');
  assert.equal(counts(),5);
  const complete=snapshot();
  const stale=await f.request(path,original);assert.equal(stale.status,409);assert.equal(stale.json().code,'health_scope_changed');
  await confirm(tap());assert.deepEqual(snapshot(),complete);
  await off();const paused=snapshot();assert.equal((await f.request(path,original)).status,409);await status(false);assert.deepEqual(snapshot(),paused);
  for(const category of categories)assert.deepEqual((await sharing('allowCategory',{category})).json(),{approved:true});
  const approved=counts(),reuseAt=performance.now();await confirm(tap());assert.equal(counts(),approved);
  t.diagnostic('Tap reusing five existing approvals: '+Math.round(performance.now()-reuseAt)+' ms');
  await off();

  // Exercise an interrupted category commit and a retry against the same enrollment revision.
  const policy=f.app.admin.healthPolicyOwner as any,approveOne=policy.approvePhoneAnswer;
  let visited=0;
  policy.approvePhoneAnswer=function(...args:any[]){
   if(++visited===3)throw Error('health_consent_unconfirmed');
   return approveOne.apply(this,args);
  };
  const partial=counts(),retry=tap();
  try{assert.equal((await f.request(path,retry)).json().code,'health_consent_unconfirmed');}finally{policy.approvePhoneAnswer=approveOne;}
  assert.equal(counts(),partial+2);await status(false);
  await confirm(retry);assert.equal(counts(),partial+5);await off();

  // An independent client owns the socket. It can abort even during synchronous server work.
  const {Worker}=await import('node:worker_threads');
  for(const threshold of [1,5]){
   const starting=counts(),started=performance.now();
   const worker=new Worker(`
    const {workerData:d,parentPort}=require('node:worker_threads');
    const {DatabaseSync}=require('node:sqlite');
    const db=new DatabaseSync(d.db,{readOnly:true});
    const count=db.prepare("SELECT count(*) n FROM mobile_context_policy_decisions WHERE json_extract(scope_json,'$.purpose')='answers'");
    const enrollment=db.prepare("SELECT configuration_json FROM mobile_context_enrollments WHERE enrollment_id=?");
    const abort=new AbortController();
    let disconnected=false,closedGate=false,commits=0;
    const timer=setInterval(()=>{
      commits=count.get().n-d.starting;
      if(commits>=d.threshold){
        const cfg=JSON.parse(enrollment.get(d.tap.enrollmentId).configuration_json);
        closedGate=cfg.usePaused&&!cfg.assistantIds.includes(d.tap.assistantId);
        disconnected=true;abort.abort();
      }
    },5);
    fetch(d.origin+d.path,{method:'POST',headers:d.headers,body:JSON.stringify(d.tap),signal:abort.signal})
      .then(async r=>{await r.text();parentPort.postMessage({received:true});},
            err=>parentPort.postMessage({received:false,disconnected,closedGate,commits,reason:err.name}))
      .finally(()=>{clearInterval(timer);db.close();});
   `,{eval:true,execArgv:[],workerData:{db:join(f.root,'test.sqlite'),origin:f.origin,path,starting,threshold,tap:tap(),
    headers:{origin:f.origin,'content-type':'application/json',cookie:f.owner.cookie,'x-lifestream-csrf':f.owner.csrf,'x-lifestream-user-context':f.owner.contextRef}}});
   const [lost]=await (await import('node:events')).once(worker,'message');
   assert.deepEqual(lost,{received:false,disconnected:true,closedGate:true,commits:threshold,reason:'AbortError'});
   // A new status reader must work after idle fixture sockets are retired. The
   // intentionally disconnected mutation remains the only confirmation request.
   f.app.server.closeIdleConnections();
   const deadline=Date.now()+45000;
   while(!(await freshSharingStatus()).enabled){assert.ok(Date.now()<deadline);await new Promise(resolve=>setTimeout(resolve,40));}
   assert.equal(counts(),starting+5);
   const confirmed=snapshot();
   assert.deepEqual(await freshSharingStatus(),{enabled:true,supportsConfirmedEnable:true});
   assert.deepEqual(snapshot(),confirmed,'The independent status read leaves confirmed sharing unchanged');
   t.diagnostic('HTTP client aborted after '+threshold+' approval(s); fresh HTTP status enabled in '+Math.round(performance.now()-started)+' ms');
   await off();
  }

  const none=counts();
  const configured=async(uses:string[],assistantIds:string[],paused:boolean)=>f.mobile('configure',{
   enrollmentId:e.enrollmentId,expectedRevision:revision(),state:'active',
   configuration:{categories,uses,assistantIds,collectionPaused:false,usePaused:paused}});
  await configured(['proactive'],[],true);
  assert.equal((await f.request(path,tap())).json().code,'other_use_requires_separate_scope');assert.equal(counts(),none);
  await configured(['answers'],[],true);
  const before=snapshot(),wrong=await f.request('/api/auth/v1/accounts',{username:'other-owner',password:'Fixture-passphrase-for-another-owner-293744'});
  assert.equal(wrong.status,201);
  const sign=await f.request('/api/auth/v1/sign-in',{username:'other-owner',password:'Fixture-passphrase-for-another-owner-293744'});
  assert.equal(sign.status,200);const session=sign.json().session;
  const headers={cookie:sign.headers['set-cookie'].split(';')[0],'x-lifestream-csrf':session.csrfToken,'x-lifestream-user-context':''};
  const context=await f.raw('GET','/api/auth/v1/user-context',{cookie:headers.cookie},Buffer.alloc(0));
  assert.equal(context.status,200);
  headers['x-lifestream-user-context']=JSON.parse(context.body).contextRef;
  const initialSession=await f.request('/api/runtime/v1/session-context',undefined,headers);assert.equal(initialSession.status,200,initialSession.body.toString());
  const bind=await f.request('/api/runtime/v1/session-context',{expectedRevision:initialSession.json().revision,mode:'text',audienceScope:'authenticatedSession',endpointClass:'personalCompanion',bindingKey:randomUUID()},headers);
  assert.equal(bind.status,200,bind.body.toString());
  headers['x-lifestream-user-context']=(await f.request('/api/auth/v1/user-context',undefined,headers)).json().contextRef;
  assert.equal((await f.request(path,tap(),headers)).status,409);
  const loggedOut=await f.request('/api/auth/v1/sign-out',{},headers);assert.ok(loggedOut.status<300);
  assert.ok((await f.request(path,tap(),headers)).status>=400);
  assert.deepEqual(snapshot(),before);
 } finally {await f.close();}
});
test('stopping partial confirmed Health sharing fences replays and the Settings picker selects its own recipient', async()=>{
 const f=await createHealthProductionFixture();
 try{
  const e=await f.enroll();
  const profile=(await f.request('/api/admin/v1/assistants',{displayName:'Fixture'})).json();
  const assistantId=profile.assistantId;
  assert.equal((await f.request('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:profile.profile.profileId,expectedActiveRevision:null})).status,200);
  assert.ok((await f.request('/api/admin/v1/assistants/'+assistantId+'/relationships',{})).status<300);
  const call=(action:string,extra={})=>f.request('/api/runtime/v1/mobile-context-policy',{operation:'phoneAssistantSharing',enrollmentId:e.enrollmentId,assistantId,action,...extra});
  const reviewed={expectedPolicyRevision:e.revision,categories:e.configuration.categories};
  assert.deepEqual((await call('allowCategory',{category:'SleepSegment'})).json(),{approved:true});
  assert.deepEqual((await call('disable')).json(),{enabled:false});
  const state=()=>Number(f.app.database.connection.prepare("SELECT count(*) n FROM mobile_context_policy_decisions WHERE json_extract(scope_json,'$.purpose')='answers'").get()!.n);
  const stopped=state(),stale=await call('confirmEnable',reviewed);assert.equal(stale.status,409);assert.equal(stale.json().code,'health_scope_changed');
  assert.equal(state(),stopped);assert.equal((await call('status')).json().enabled,false);
  // The iPhone saves its new picker choice locally; the server still knows the previous chat.
  const other=(await f.request('/api/admin/v1/assistants',{displayName:'Other fixture'})).json();
  assert.equal((await f.request('/api/admin/v1/assistants/'+other.assistantId+'/activate',{profileId:other.profile.profileId,expectedActiveRevision:null})).status,200);
  const db=f.app.database.connection,now=new Date().toISOString(),id=randomUUID();
  db.prepare('INSERT INTO conversation_catalog(conversation_id,actor_id,effective_user_id,assistant_id,title,revision,created_at,last_activity_at,archived,pinned) VALUES(?,?,?,?,?,1,?,?,0,0)').run(id,f.owner.principalId,f.owner.principalId,other.assistantId,'Fixture',now,now);
  db.prepare('UPDATE sessions SET conversation_id=? WHERE id=?').run(id,f.owner.sessionId);
  const revision=Number(db.prepare('SELECT revision FROM mobile_context_enrollments WHERE enrollment_id=?').get(e.enrollmentId)!.revision);
  assert.ok((await f.request('/api/admin/v1/assistants/'+other.assistantId+'/relationships',{})).status<300);
  const otherStatus=()=>f.request('/api/runtime/v1/mobile-context-policy',{operation:'phoneAssistantSharing',action:'status',enrollmentId:e.enrollmentId,assistantId:other.assistantId});
  assert.equal((await otherStatus()).json().enabled,false);
  const granted=await call('confirmEnable',{...reviewed,expectedPolicyRevision:revision});
  assert.equal(granted.status,200,granted.body.toString());assert.deepEqual(granted.json(),{enabled:true});
  assert.equal((await call('status')).json().enabled,true);assert.equal((await otherStatus()).json().enabled,false);
  const config=JSON.parse(String(db.prepare('SELECT configuration_json FROM mobile_context_enrollments WHERE enrollment_id=?').get(e.enrollmentId)!.configuration_json));
  assert.deepEqual(config.assistantIds,[assistantId]);assert.equal(state(),stopped+1);
  assert.equal(db.prepare('SELECT conversation_id FROM sessions WHERE id=?').get(f.owner.sessionId)!.conversation_id,id);
 }finally{await f.close();}
});

async function activePreferenceAssistant(f:Awaited<ReturnType<typeof createHealthProductionFixture>>,name:string){
 const {assistantId,profile}= (await f.request('/api/admin/v1/assistants',{displayName:name})).json();
 assert.ok((await f.request('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:profile.profileId,expectedActiveRevision:null})).status<300);
 assert.ok((await f.request('/api/admin/v1/assistants/'+assistantId+'/relationships',{})).status<300);
 return assistantId as string;
}
test('durable phone preference grants the existing private fact with all uploads and provisioning held',async t=>{
 const f=await createHealthProductionFixture(false,true);
 try{
  const e=await prepared(f);
  for(const purpose of ['collection','transmission'])await approve(f,consentRequest(f,e,purpose));
  const change=f.change(e);assert.equal((await f.mobile('ingest',{schemaVersion:'1.0.0',changes:[change]}))[0].outcome,'accepted');
  // The scoped reader can encounter historical eligible JSON independently of
  // current admission. These four malformed shapes cannot enter via this route.
  const invalidRows=[{startAt:'2026-10-01T01:00:00.000Z',endAt:'2026-10-01T01:00:00.000Z'},
   {startAt:'2026-10-01T02:00:00.000Z',endAt:'2026-10-01T01:00:00.000Z'},{startAt:'not-a-time'},{stage:'napping'}];
  const invalid=invalidRows.map(patch=>{const item=f.change(e);return {...item,record:{...item.record,...patch}};});
  const rejected=await f.mobile('ingest',{schemaVersion:'1.0.0',changes:invalid});
  assert.deepEqual(rejected,invalidRows.map(()=>({eventId:null,outcome:'rejected',code:'invalid'})));
  assert.equal(f.checkpoint().records,1);
  const first=await activePreferenceAssistant(f,'Previous chat'),id=await activePreferenceAssistant(f,'Chosen in Settings');
  const db=f.app.database.connection,oldChat=randomUUID(),at=new Date().toISOString();
  db.prepare('INSERT INTO conversation_catalog(conversation_id,actor_id,effective_user_id,assistant_id,title,revision,created_at,last_activity_at,archived,pinned) VALUES(?,?,?,?,?,1,?,?,0,0)').run(oldChat,f.owner.principalId,f.owner.principalId,first,'Fixture',at,at);
  db.prepare('UPDATE sessions SET conversation_id=? WHERE id=?').run(oldChat,f.owner.sessionId);
  const path='/api/runtime/v1/mobile-context-policy',base={operation:'phoneHealthPreference',assistantId:id};
  const status=()=>f.request(path,{...base,action:'status'});
  const tap=(enabled:boolean,revision:number)=>({...base,action:'set',enabled,revision,requestId:randomUUID()});
  const on=tap(true,1),off=tap(false,3);
  const prompt=async(assistantId:string,pattern:RegExp,expected:boolean)=>{
   const app=f.app as any,provider=app.providers.inference,original=provider.generate,requests:string[]=[];
   const chosen=randomUUID(),actor=f.actor();
   app.database.connection.prepare('INSERT INTO conversation_catalog(conversation_id,actor_id,effective_user_id,assistant_id,title,revision,created_at,last_activity_at,archived,pinned) VALUES(?,?,?,?,?,1,?,?,0,0)').run(chosen,actor.principalId,actor.principalId,assistantId,'Fixture chat',at,at);
   app.database.connection.prepare('UPDATE sessions SET conversation_id=? WHERE id=?').run(chosen,actor.identity.sessionId);
   provider.generate=function(req:any,...args:any[]){requests.push(JSON.stringify(req));return original.apply(this,[req,...args]);};
   try{const reply=await f.request('/api/runtime/v1/messages',{assistantId,userInput:'How long was my recorded sleep on 2026-10-01?',fullPromptPreview:true});assert.equal(reply.status,200,reply.body.toString().slice(-500));assert.equal(requests.length,1);assert.equal(pattern.test(requests[0]!),expected,requests[0]?.slice(-1200));}
   finally{provider.generate=original;}
  };
  const fact=/asleepMinutes.{1,6}360/;
  await prompt(id,fact,false);
  const queue=(f.app as any).healthImports;queue.provision=async()=>{};
  assert.equal((await status()).json().effective,false);
  db.prepare('UPDATE sessions SET conversation_id=? WHERE id=?').run(oldChat,f.owner.sessionId);
  const start=performance.now(),accepted=await f.request(path,on);assert.equal(accepted.status,200,accepted.body.toString());
  assert.equal(accepted.json().effective,true);assert.equal(accepted.json().feed,'preparing');t.diagnostic('Accepted existing record grant in '+Math.round(performance.now()-start)+' ms');
  await prompt(id,fact,true);await prompt(first,fact,false);
  assert.equal((await f.request(path,on)).json().revision,1);
  assert.equal((await f.request(path,{...on,enabled:false})).status,409);
  assert.equal((await f.request(path,{...on,assistantId:randomUUID()})).status,403);
  assert.equal((await f.request(path,{...base,action:'status'},{'x-lifestream-csrf':'wrong'})).status,403);
  await f.reopen();  // Initial server process is gone; command and job remain.
  const until=Date.now()+85000;let state;
  do{state=(await status()).json();if(state.feed==='ready')break;await new Promise(r=>setTimeout(r,150));}while(Date.now()<until);
  assert.equal(state.feed,'ready',JSON.stringify(state));
  const later=f.change({...e,revision:state.source.revision});
  later.record.startAt='2026-10-01T12:00:00.000Z';later.record.endAt='2026-10-01T14:00:00.000Z';
  assert.equal((await f.mobile('ingest',{schemaVersion:'1.0.0',changes:[later]}))[0].outcome,'accepted');
  await prompt(id,/asleepMinutes.{1,6}120/,true);
  assert.equal((await f.request(path,off)).json().effective,false);
  await prompt(id,fact,false);
  assert.equal((await f.request(path,on)).json().code,'stale_preference');
  assert.equal((await f.request(path,off)).json().revision,3);
  assert.equal(f.checkpoint().records,2);
 }finally{await f.close();}
});
test('durable phone preference provisions a fresh HealthKit source and fences an interrupted On',async()=>{
 const f=await createHealthProductionFixture(false,true);
 try{
  const id=await activePreferenceAssistant(f,'Phone fixture'),path='/api/runtime/v1/mobile-context-policy';
  const message=(action:string,more={})=>f.request(path,{operation:'phoneHealthPreference',assistantId:id,action,...more});
  const on={enabled:true,revision:1,requestId:randomUUID()};
  const result=await message('set',on);assert.equal(result.status,200,result.body.toString());assert.equal(result.json().effective,true);
  const off=await message('set',{enabled:false,revision:2,requestId:randomUUID()});assert.equal(off.json().effective,false);
  await f.reopen();assert.equal((await message('set',on)).json().code,'stale_preference');assert.equal((await message('status')).json().feed,'off');
  await message('set',{enabled:true,revision:3,requestId:randomUUID()});
  const end=Date.now()+120000;let state;
  do{state=(await message('status')).json();if(state.feed==='ready')break;await new Promise(r=>setTimeout(r,250));}while(Date.now()<end);
  assert.equal(state.feed,'ready',JSON.stringify(state));assert.equal(state.source.categories.length,5);
  assert.equal(f.app.database.connection.prepare("SELECT count(*) AS n FROM mobile_context_enrollments WHERE collector='healthKit'").get()!.n,1);
 }finally{await f.close();}
});

test('durable phone preference includes the first private pulse during active provisioning and later imports',async()=>{
const f = await createHealthProductionFixture(false, true);
const path = '/api/runtime/v1/mobile-context-policy';
const categories = ['SleepSegment','heartRate','restingHeartRate','respiratoryRate','hrvSDNN'];
let phone:any, assistantId:string;
const importQueue=(f.app as any).healthImports;
const provisioning=typeof importQueue?.provision==='function'?importQueue:f.app.admin.healthPolicyOwner;
const method=provisioning===importQueue?'provision':'provisionPhone';
const originalProvision=provisioning[method];
if(process.env.HEALTH_FIXTURE_HOLD_FEED==='1') provisioning[method]=()=>{};
const request = async (url:string, body:any) => {
  const reply = await f.request(url, body);
  assert.ok(reply.status >= 200 && reply.status < 300, url+' '+reply.status+' '+String(reply.json().code ?? ''));
  return reply.json();
};
const pref = (action:string, details:Record<string,unknown>={}) => request(path, {operation:'phoneHealthPreference', assistantId, action, ...details});
const ingest = async (date:string, value:number) => {
  const row=f.app.database.connection.prepare('SELECT revision FROM mobile_context_enrollments WHERE enrollment_id=?').get(phone.enrollmentId);
  const event = f.change({...phone,revision:Number(row!.revision)});
  const pulse = {...event, recordType:'HealthMeasurement',record:{schemaVersion:'1.0.0',startAt:date+'T12:00:00.000Z',measure:'heartRate',
    unit:'beatsPerMinute',representation:'point',value,origin:'observed',coverage:'partial'}};
  const saved = await f.mobile('ingest',{schemaVersion:'1.0.0',changes:[pulse]});
  assert.equal(saved[0]?.outcome,'accepted',JSON.stringify(saved));
};
const total = () => Number(f.app.database.connection.prepare('SELECT count(*) AS n FROM mobile_context_records').get()!.n);
async function handle(op:string, input:any) {
  if (op==='setup') {
    phone=await prepared(f);
    phone=await f.mobile('configure',{enrollmentId:phone.enrollmentId,expectedRevision:phone.revision,state:'active',
      configuration:{...phone.configuration,categories}});
    for (const category of categories.slice(1)) {
      for (const choice of [f.mapping(),f.retention(phone)]) {
        choice.scope.category=category;
        await f.decide(choice);
      }
    }
    for (const category of categories) {
      for (const purpose of ['collection','transmission']) {
        const decision=consentRequest(f,phone,purpose);
        decision.scope.category=category;
        await approve(f,decision);
      }
    }
    const assistant=await request('/api/admin/v1/assistants',{displayName:'Test Assistant'});
    assistantId=assistant.assistantId;
    await request('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:assistant.profile.profileId,expectedActiveRevision:null});
    await request('/api/admin/v1/assistants/'+assistantId+'/relationships',{});
    await ingest('2026-10-01',73);
    assert.equal(total(),1);
    return {assistantId};
  }
  if (op==='preference') {
    assert.equal(input.assistantId,assistantId);
    return pref(input.action,input.action==='set'?{enabled:input.enabled, revision:input.revision, requestId:input.requestId}:{});
  }
  if(op==='verifyRecord') {
    const date=input.later?'2026-10-02':'2026-10-01';
    const value=input.later?81:73;
    const question='What was my heart rate on '+date+'?';
    // Capture only whether the isolated provider received the synthetic fact. A fresh conversation
    // for each question prevents earlier answer text in chat history from satisfying this check.
    const app=f.app as any,db=app.database.connection,actor=f.actor(),chat=randomUUID(),stamp=new Date().toISOString();
    db.prepare('INSERT INTO conversation_catalog(conversation_id,actor_id,effective_user_id,assistant_id,title,revision,created_at,last_activity_at,archived,pinned) VALUES(?,?,?,?,?,1,?,?,0,0)').run(chat,actor.principalId,actor.principalId,assistantId,'Synthetic test',stamp,stamp);
    db.prepare('UPDATE sessions SET conversation_id=? WHERE id=?').run(chat,actor.identity.sessionId);
    const provider=app.providers.inference,generate=provider.generate,observed:boolean[]=[], markers:any[]=[];
    const match=new RegExp('heartRate.{0,220}?'+value);
    provider.generate=function(req:any,...rest:any[]){
      const prompt=JSON.stringify(req);
      observed.push(match.test(prompt));markers.push({healthContext:prompt.includes('Shared Health records, UTC'),empty:prompt.includes('0 readable records'),measure:prompt.includes('heartRate ('),fact:prompt.includes('mean '+value)});
      return generate.apply(this,[req,...rest]);
    };
    try {
      const reply=await f.request('/api/runtime/v1/messages',{assistantId,userInput:question,fullPromptPreview:true});
      assert.equal(reply.status,200);
      assert.equal(observed.length,1,'A synthetic model request must run');
    } finally {provider.generate=generate;}
    const present=observed[0];
    if(input.expected!==present) {
      const state=await pref('status');
      throw Error('Private prompt still mismatched '+JSON.stringify({date,markers,feed:state.feed,effective:state.effective}));
    }
    return {present, records:total()};
  }
  if(op==='nextUpload') {
    if(process.env.HEALTH_FIXTURE_HOLD_FEED==='1')provisioning[method]=originalProvision;
    const deadline=Date.now()+30000;
    while ((await pref('status')).feed!=='ready') {
      assert.ok(Date.now()<deadline,'Collection feed did not become ready.');
      await new Promise(resolve=>setTimeout(resolve,100));
    }
    await ingest('2026-10-02',81);
    return {records:total()};
  }
  throw Error('Unknown synthetic fixture command');
}
try{
 await handle('setup',{});
 await handle('verifyRecord',{expected:false});
 const on={revision:1,enabled:true,requestId:randomUUID()};
 await pref('set',on);
 await handle('verifyRecord',{expected:true});
 await handle('nextUpload',{});
 await handle('verifyRecord',{expected:true,later:true});
 const queue=(f.app as any).healthImports,actor=f.actor(),id=assistantId!;
 const evidence=await queue.answer(actor,id,'What was my heart rate on 2026-10-01?',new AbortController().signal);
 assert.match(evidence.text,/mean 73/);assert.equal(evidence.current(),true);
 const cancelled=new AbortController();
 const pending=queue.answer(actor,id,'What was my heart rate on 2026-10-01?',cancelled.signal);
 cancelled.abort();
 await assert.rejects(pending);
 await assert.rejects(queue.answer(actor,id,'What was my heart rate on 2026-10-01?',cancelled.signal));
 const recovered=await queue.answer(actor,id,'What was my heart rate on 2026-10-01?',new AbortController().signal);
 assert.equal(recovered.text,evidence.text);assert.equal(recovered.current(),true);
 const writes=(async()=>{for(let day=3;day<=6;day++){await ingest('2026-10-0'+day,80+day);assert.equal(evidence.current(),true);}})();
 await Promise.all([writes,handle('verifyRecord',{expected:true})]);
 assert.ok(evidence.current(),'append-only imports invalidated an earlier fact');
 await pref('set',{revision:2,enabled:false,requestId:randomUUID()});
 assert.equal(evidence.current(),false);
 await handle('verifyRecord',{expected:false});
 assert.equal(total(),6);
}finally{await f.close();}
});

test('per-request answers confine the validation marker and retire independent authenticated workers',async()=>{
 const f=await createHealthProductionFixture(false,true);
 const {createRequire,syncBuiltinESMExports}=await import('node:module');
 const threads=createRequire(import.meta.url)('node:worker_threads');
 const Original=threads.Worker;
 const observed:{kind:string;marker:unknown;id:number;exit:Promise<number>;worker:any}[]=[];
 threads.Worker=class extends Original {
  constructor(file:any,options:any){
   super(file,options);
   if(String(file).includes('health-import-worker.')){
    const data=options?.workerData,kind=data?.kind??'import';
    observed.push({kind,marker:data?.healthAnswerValidation,id:this.threadId,
     exit:new Promise<number>(resolve=>this.once('exit',resolve)),worker:this});
   }
  }
 };
 syncBuiltinESMExports();
 try{
  const e=await prepared(f);
  for(const purpose of ['collection','transmission'])await approve(f,consentRequest(f,e,purpose));
  assert.equal((await f.mobile('ingest',{schemaVersion:'1.0.0',changes:[f.change(e)]}))[0].outcome,'accepted');
  const own=await activePreferenceAssistant(f,'Answer owner');
  const other=await activePreferenceAssistant(f,'Other answer assistant');
  const pref=await f.request('/api/runtime/v1/mobile-context-policy',{operation:'phoneHealthPreference',assistantId:own,action:'set',enabled:true,revision:1,requestId:randomUUID()});
  assert.equal(pref.status,200);assert.equal(pref.json().effective,true);
  const password=randomBytes(32).toString('hex');
  const member=await f.request('/api/auth/v1/accounts',{username:'second-synthetic-answer-principal',password});
  assert.equal(member.status,201);
  assert.equal((await f.request('/api/auth/v1/permissions',{principalId:member.json().principalId,assistantId:other,administer:true})).status,200);
  const sign=await f.request('/api/auth/v1/sign-in',{username:'second-synthetic-answer-principal',password,totp:''});
  assert.equal(sign.status,200);const session=sign.json().session;
  const headers={cookie:sign.headers['set-cookie'].split(';')[0],'x-lifestream-csrf':session.csrfToken,'x-lifestream-user-context':''};
  const context=await f.raw('GET','/api/auth/v1/user-context',{cookie:headers.cookie},Buffer.alloc(0));
  assert.equal(context.status,200);headers['x-lifestream-user-context']=JSON.parse(context.body.toString()).contextRef;
  const initial=await f.request('/api/runtime/v1/session-context',undefined,headers);assert.equal(initial.status,200);
  const bound=await f.request('/api/runtime/v1/session-context',{expectedRevision:initial.json().revision,mode:'text',audienceScope:'authenticatedSession',endpointClass:'personalCompanion',bindingKey:randomUUID()},headers);
  assert.equal(bound.status,200);
  headers['x-lifestream-user-context']=(await f.request('/api/auth/v1/user-context',undefined,headers)).json().contextRef;
  assert.ok((await f.request('/api/admin/v1/assistants/'+other+'/relationships',{},headers)).status<300);
  headers['x-lifestream-user-context']=(await f.request('/api/auth/v1/user-context',undefined,headers)).json().contextRef;
  f.owner.contextRef=(await f.request('/api/auth/v1/user-context')).json().contextRef;
  const app=f.app as any,auth=app.localAuth!,ctx=auth.bindContext(auth.hostSessionContext(session.sessionId),headers['x-lifestream-user-context']);
  const identity=healthPolicyContextIdentity(app.database,ctx),history=app.historyReadAccess(ctx);
  const foreign={principalId:session.principalId,endpointId:identity.endpointId,identity,
   current:()=>{try{auth.assertCurrent(ctx,false);return history.current()&&history.ordinarySelf()&&healthSourceConsentDigest(healthPolicyContextIdentity(app.database,ctx))===healthSourceConsentDigest(identity);}catch{return false;}},
   recipientAllowed:(assistant:string)=>history.current()&&history.authorize(assistant)&&app.audiencePermits(ctx)&&app.personalContextAllowed(assistant,session.principalId)&&app.admin.calendarSourceAnswersAllowed(assistant,session.principalId)};
  const actor=f.actor(),queue=app.healthImports,ask='How long was my recorded sleep on 2026-10-01?';
  assert.notEqual(actor.principalId,foreign.principalId);assert.ok(actor.recipientAllowed(own));assert.ok(foreign.recipientAllowed(other));
  const answers=()=>observed.filter(x=>x.kind==='answer');
  const ownPending=queue.answer(actor,own,ask,new AbortController().signal);
  const foreignPending=queue.answer(foreign,other,ask,new AbortController().signal);
  assert.equal(answers().length,2);
  assert.notEqual(answers()[0]!.id,answers()[1]!.id);
  await assert.rejects(queue.answer(actor,own,ask,new AbortController().signal),/health_answer_unavailable/);
  assert.equal(answers().length,2);
  const [allowed,empty]=await Promise.all([ownPending,foreignPending]);
  assert.match(allowed.text,/asleepMinutes.{1,6}360/);assert.match(empty.text,/0 readable records/);
  assert.doesNotMatch(empty.text,/asleepMinutes.{1,6}360/);
  assert.ok(allowed.current());assert.ok(empty.current());
  await Promise.all(answers().map(x=>x.exit));
  assert.ok(answers().every(x=>x.worker.threadId===-1));
  await assert.rejects(queue.answer(foreign,own,ask,new AbortController().signal),/health_answer_unavailable/);
  assert.equal(answers().length,2);
  const again=await queue.answer(actor,own,ask,new AbortController().signal);
  assert.equal(again.text,allowed.text);assert.equal(answers().length,3);
  await answers()[2]!.exit;
  assert.equal(new Set(answers().map(x=>x.id)).size,3);
  assert.equal(answers()[2]!.worker.threadId,-1);
  const cancelled=new AbortController();
  const pending=queue.answer(actor,own,ask,cancelled.signal);
  cancelled.abort();await assert.rejects(pending,/health_answer_interrupted/);
  await answers()[3]!.exit;assert.equal(answers()[3]!.worker.threadId,-1);
  const recovered=await queue.answer(actor,own,ask,new AbortController().signal);
  assert.equal(recovered.text,allowed.text);await answers()[4]!.exit;
  const closing=queue.answer(actor,own,ask,new AbortController().signal);
  const rejected=assert.rejects(closing,/health_answer_changed|health_answer_interrupted/);
  queue.stop();await rejected;await answers()[5]!.exit;
  assert.equal(again.current(),false);
  assert.equal(answers().length,6);
  assert.equal(new Set(answers().map(x=>x.id)).size,6);
  assert.ok(answers().every(x=>x.marker==='registered-roots-on-use/1'&&x.worker.threadId===-1));
  assert.ok(observed.some(x=>x.kind==='import'));
  assert.ok(observed.filter(x=>x.kind!=='answer').every(x=>x.marker===undefined));
 }finally{try{await f.close();}finally{threads.Worker=Original;syncBuiltinESMExports();}}
});

test('durable phone preference survives a lost HTTP receipt, a real outstanding worker, and legacy stop',async()=>{
 const f=await createHealthProductionFixture(false,true);
 try{
  const id=await activePreferenceAssistant(f,'Recovery'),path='/api/runtime/v1/mobile-context-policy',base={operation:'phoneHealthPreference',assistantId:id};
  const on={...base,action:'set',enabled:true,revision:1,requestId:randomUUID()};
  const http=await import('node:http'),policy=f.app.admin.healthPolicyOwner!,original=policy.preference.bind(policy);
  let drop=()=>{};
  policy.preference=(...args)=>{const value=original(...args);drop();return value;};
  await new Promise<void>((resolve,reject)=>{
   const req=http.request('http://127.0.0.1:'+f.app.address().port+path,{method:'POST',headers:{origin:'http://127.0.0.1:'+f.app.address().port,'content-type':'application/json',cookie:f.owner.cookie,'x-lifestream-csrf':f.owner.csrf,'x-lifestream-user-context':f.owner.contextRef}},()=>reject(Error('expected lost HTTP response')));
   req.once('error',()=>resolve());drop=()=>req.destroy(Error('synthetic lost acknowledgement'));req.end(JSON.stringify(on));
  });
  policy.preference=original;
  const queue=(f.app as any).healthImports;
  const until=Date.now()+10000;while(!queue.feedWorker&&Date.now()<until)await new Promise(r=>setTimeout(r,5));
  assert.ok(queue.feedWorker);
  assert.equal((await f.request(path,on)).json().revision,1);
  const off={...on,requestId:randomUUID(),revision:2,enabled:false};
  assert.equal((await f.request(path,off)).json().effective,false);
  while(queue.feedWorker)await new Promise(r=>setTimeout(r,15));
  assert.equal((await f.request(path,on)).json().code,'stale_preference');
  assert.equal((await f.request(path,{...off,requestId:on.requestId,revision:3})).json().code,'preference_conflict');
  assert.equal((await f.request(path,{...base,action:'status'})).json().feed,'off');
  const e=await f.enroll(),later={...on,revision:4,requestId:randomUUID()};
  assert.equal((await f.request(path,later)).json().effective,true);
  const legacy=(action:string)=>f.request(path,{operation:'phoneAssistantSharing',action,assistantId:id,enrollmentId:e.enrollmentId});
  assert.equal((await legacy('status')).json().enabled,true);
  assert.equal((await legacy('disable')).json().enabled,false);
  assert.equal((await f.request(path,{...base,action:'status'})).json().effective,false);
  assert.equal((await f.request(path,later)).json().code,'stale_preference');
 }finally{await f.close();}
});
for(const afterRename of [false,true])test('durable phone preference recovers interrupted policy publication '+afterRename,async()=>{
 const f=await createHealthProductionFixture(false,true);
 try{
  const id=await activePreferenceAssistant(f,'Crash fixture'),path='/api/runtime/v1/mobile-context-policy';
  const req=(action:string,more={})=>f.request(path,{operation:'phoneHealthPreference',assistantId:id,action,...more});
  const journal=f.app.admin.healthPolicyOwner!.journal,orig=journal.publishPhonePolicy.bind(journal);
  let interrupted=false;journal.publishPhonePolicy=(...args)=>{interrupted=true;if(afterRename)orig(...args);throw Error('injected worker publication interruption');};
  assert.equal((await req('set',{enabled:true,revision:1,requestId:randomUUID()})).json().effective,true);
  const limit=Date.now()+20000;while(!interrupted&&Date.now()<limit)await new Promise(r=>setTimeout(r,60));
  assert.equal(interrupted,true);
  assert.equal(f.app.database.connection.prepare('SELECT count(*) n FROM phone_health_policy_publication').get()!.n,1);
  await f.reopen();
  assert.equal(f.app.database.connection.prepare('SELECT count(*) n FROM phone_health_policy_publication').get()!.n,0);
  assert.equal((await req('status')).json().effective,true);
  assert.equal((await req('set',{enabled:false,revision:2,requestId:randomUUID()})).json().effective,false);
 }finally{await f.close();}
});

test('portable answer vectors preserve date, lineage, historical shapes and bounds', async () => { await import('./fixtures/portable-answer-vectors.mjs'); });

test('selected95 disabled public research preserves ordinary prepared sleep context on authenticated text and recognized voice',{timeout:45000},async()=>{
 const f=await createHealthProductionFixture(false,true,'disabled');
 const {WebSocket}=await import('ws');
 const {readSessionEndpoint}=await import('../src/runtime/session-context.ts');
 let socket:any;
 try{
  assert.equal(process.env.LIFESTREAM_GROUNDED_RESEARCH_CONFIG,undefined);
  const app=f.app as any,db=app.database.connection;
  assert.equal(app.assistantUiRuntime,undefined);
  assert.equal(db.prepare('SELECT count(*) n FROM schema_migrations').get().n,85);
  assert.equal(db.prepare('SELECT max(id) n FROM schema_migrations').get().n,95);
  assert.equal(db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name LIKE 'research_%'").get().n,0);
  const enrollment=await prepared(f);
  for(const purpose of ['collection','transmission'])await approve(f,consentRequest(f,enrollment,purpose));
  assert.equal((await f.mobile('ingest',{schemaVersion:'1.0.0',changes:[f.change(enrollment)]}))[0].outcome,'accepted');
  const assistantId=await activePreferenceAssistant(f,'Synthetic sleep recap');
  const preference={operation:'phoneHealthPreference',assistantId,action:'set',enabled:true,revision:1,requestId:randomUUID()};
  const enabled=await f.request('/api/runtime/v1/mobile-context-policy',preference);assert.equal(enabled.status,200);assert.equal(enabled.json().effective,true);
  const question='Give me a sleep recap for 2026-10-01.';
  const chosen=randomUUID(),at=new Date().toISOString();
  db.prepare('INSERT INTO conversation_catalog(conversation_id,actor_id,effective_user_id,assistant_id,title,revision,created_at,last_activity_at,archived,pinned) VALUES(?,?,?,?,?,1,?,?,0,0)').run(chosen,f.owner.principalId,f.owner.principalId,assistantId,'Synthetic sleep conversation',at,at);
  db.prepare('UPDATE sessions SET conversation_id=? WHERE id=?').run(chosen,f.owner.sessionId);
  const requests:string[]=[],reply='Your admitted sleep record shows six hours.';
  let voice=false;
  app.providers.inference={async *generate(req:any){requests.push(JSON.stringify(req));yield {kind:'text',text:voice?JSON.stringify({version:'voice-response/1'})+'\n'+JSON.stringify({channel:'speech',text:reply})+'\n':reply};yield {kind:'done'};}};
  const typed=await f.request('/api/runtime/v1/messages',{assistantId,conversationId:chosen,userInput:question});
  assert.equal(typed.status,200);assert.match(typed.body.toString(),/Your admitted sleep record shows six hours/);
  assert.equal(requests.length,1);assert.match(requests[0]!,/asleepMinutes.{1,6}360/);
  // An external-source request mentioning a private destination is not an
  // ordinary Health question and must not dispatch the prepared owner or model.
  const healthOwner=app.healthImports,answer=healthOwner.answer;let privateReads=0;
  healthOwner.answer=function(...args:any[]){privateReads++;return answer.apply(this,args);};
  try{const external=await f.request('/api/runtime/v1/messages',{assistantId,conversationId:chosen,userInput:'Search online for my sleep record.'});assert.equal(external.status,200);assert.match(external.body.toString(),/I do not have access to external sources for this request/);assert.equal(privateReads,0);assert.equal(requests.length,1);}finally{healthOwner.answer=answer;}
  voice=true;
  const spoken:string[]=[];
  app.providers.stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:question}};yield {kind:'terminal',outcome:'succeeded'};}};
  app.providers.tts={async *synthesize(input:any){spoken.push(input.text);yield {kind:'data',segmentId:input.segmentId,frame:{frameId:randomUUID(),sequence:0,format:input.format,sampleOffset:0,sampleCount:480,dataBase64:Buffer.alloc(960).toString('base64')}};yield {kind:'terminal',outcome:'succeeded'};}};
  const selected=readSessionEndpoint(app.database,f.owner.sessionId);
  const revised=await f.request('/api/runtime/v1/session-context',{expectedRevision:selected.revision,mode:'audio',audienceScope:'authenticatedSession',endpointClass:'personalCompanion'});
  assert.equal(revised.status,200,revised.body.toString());
  f.owner.contextRef=(await f.request('/api/auth/v1/user-context')).json().contextRef;
  const endpoint=readSessionEndpoint(app.database,f.owner.sessionId);
  const events:any[]=[],origin='http://127.0.0.1:'+app.address().port;
  socket=new WebSocket(origin.replace('http:','ws:')+'/api/runtime/v1/audio?userContextRef='+encodeURIComponent(f.owner.contextRef),{headers:{origin,cookie:f.owner.cookie}});
  socket.on('message',(raw:any)=>events.push(JSON.parse(raw)));
  await new Promise<void>((resolve,reject)=>{socket.once('open',resolve);socket.once('error',reject);});
  const audioInputId=randomUUID(),format={encoding:'pcm_s16le',sampleRateHz:16000,channels:1};
  socket.send(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId:f.owner.sessionId,assistantId,expectedSessionRevision:endpoint.revision,endpointId:endpoint.endpoint!.endpointId,audioInputId,format}}));
  const wait=async(check:()=>boolean)=>{for(let i=0;i<1000&&!check();i++)await new Promise(r=>setTimeout(r,10));assert.ok(check(),JSON.stringify(events));};
  await wait(()=>events.some(e=>e.type==='accepted'));
  socket.send(JSON.stringify({type:'frame',audioInputId,frame:{frameId:randomUUID(),sequence:0,format,sampleOffset:0,sampleCount:4800,dataBase64:Buffer.alloc(9600).toString('base64')}}));
  socket.send(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
  await wait(()=>events.some(e=>e.event?.payload.type==='terminal'));
  assert.equal(events.find(e=>e.event?.payload.type==='terminal').event.payload.state,'completed',JSON.stringify(events));
  assert.equal(requests.length,2);assert.match(requests[1]!,/asleepMinutes.{1,6}360/);
  assert.ok(requests.every(raw=>{const req=JSON.parse(raw);return !Object.hasOwn(req,'assistantUiTools')&&!Object.hasOwn(req,'assistantUiHistory');}));
  assert.deepEqual(spoken,[reply]);assert.equal(events.filter(e=>e.type==='groundedCitation').length,0);
  assert.equal(f.checkpoint().records,1);
 }finally{socket?.terminate();await f.close();}
});
