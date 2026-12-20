import {createHealthFixture,sha,consentRequest,consentApproval,approve,prepared} from './health-production-fixture.ts';
import {registerHealthProductionCases} from './health-production-common-cases.ts';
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
import {Duplex} from 'node:stream';import {IncomingMessage,ServerResponse} from 'node:http';
import {loadProfile} from '../src/config/loader.ts';import {audit,createAudit} from '../src/runtime/bounded-audit.mjs';
const auditRoot=mkdtempSync(join(tmpdir(),'health-production-audit-'));chmodSync(auditRoot,0o700);
Object.assign(audit,createAudit({root:auditRoot,timers:false}),{start(){}});
const {createLifestreamServer}=await import('../src/index.ts');
export async function createHealthProductionFixture(ordinary=false,requestTimeout=5000){
 return createHealthFixture({createLifestreamServer,mobileSchemaPlan:'health-consent/1',allowedDurationDays:[2],allowMessages:true,requestTimeout,select:(profile:any)=>({mobileContext:healthProductionBackendOptions(profile)})},ordinary);
}

if(process.env.LIFESTREAM_HEALTH_PRODUCTION_DRIVER!=='1'){
 registerHealthProductionCases({createHealthProductionFixture,createLifestreamServer,consentRequest,consentApproval,approve,prepared});
}

test('phone switch includes previously imported measurements and sleep in private Assistant answers, and revokes access',async t=>{
 const f=await createHealthProductionFixture(false,30000);
 try{
  let e=await prepared(f);
  e=await f.mobile('configure',{enrollmentId:e.enrollmentId,expectedRevision:e.revision,state:'active',configuration:{...e.configuration,categories:['SleepSegment','heartRate','restingHeartRate','respiratoryRate','hrvSDNN']}});
  for(const category of e.configuration.categories.slice(1))for(const r of [f.mapping(),f.retention(e)]){r.scope.category=category;await f.decide(r);}
  for(const category of e.configuration.categories)for(const purpose of ['collection','transmission']){
   const r=consentRequest(f,e,purpose);r.scope.category=category;await approve(f,r);
  }
  const asleep=f.change(e),pulse={...f.change(e),recordType:'HealthMeasurement',record:{schemaVersion:'1.0.0',startAt:'2026-10-01T15:00:00.000Z',measure:'heartRate',unit:'beatsPerMinute',representation:'point',value:73,origin:'observed',coverage:'partial'}};
  const samples=e.configuration.categories.slice(2).map((measure:string)=>({...pulse,eventId:randomUUID(),source:{...pulse.source,upstreamId:randomUUID()},record:{...pulse.record,measure,unit:measure==='hrvSDNN'?'milliseconds':measure==='respiratoryRate'?'breathsPerMinute':'beatsPerMinute'}}));
  const receipts=await f.mobile('ingest',{schemaVersion:'1.0.0',changes:[asleep,pulse,...samples]});
  assert.deepEqual(receipts.map((r:any)=>r.outcome),Array(5).fill('accepted'));
  const assistantId=randomUUID(),app=f.app,auth=app.localAuth!;
  new AssistantProfileRepository(app.database).create({schemaVersion:'2.0.0',assistantId,profileId:randomUUID(),revision:1,status:'draft',createdBy:f.owner.principalId,createdAt:new Date().toISOString()});
  auth.permitCreator(auth.hostSessionContext(f.owner.sessionId),assistantId);
  assert.ok(app.admin.handle('POST',`/api/admin/v1/assistants/${assistantId}/relationships`,f.owner.principalId,{},true).status<400);
  const sharing=async(action:string,category?:string,recipient=assistantId)=>f.request('/api/runtime/v1/mobile-context-policy',{operation:'phoneAssistantSharing',action,enrollmentId:e.enrollmentId,assistantId:recipient,...(category?{category}:{})});
  assert.deepEqual((await sharing('status')).json(),{enabled:false,supportsConfirmedEnable:true});
  assert.equal((await sharing('enable')).status,409);
  assert.equal((await sharing('allowCategory','heartRate',randomUUID())).status,409);
  for(const category of e.configuration.categories)assert.deepEqual((await sharing('allowCategory',category)).json(),{approved:true});
  assert.deepEqual((await sharing('enable')).json(),{enabled:true});
  const bound=auth.bindContext(auth.hostSessionContext(f.owner.sessionId),f.owner.contextRef);
  const access=(app as any).historyReadAccess(bound);
  const actor={...f.actor(),recipientAllowed:(id:string)=>id===assistantId&&access.authorize(id)};
  const question='Compare my heart rate and sleep on 2026-10-01.';
  const stream=await f.request('/api/runtime/v1/messages',{assistantId,userInput:question,fullPromptPreview:true});
  assert.equal(stream.status,200,stream.body.toString().slice(-500));
  assert.match(stream.body.toString(),/heartRate.*73/);
  // Exercise all three original preparation owners through the authenticated
  // chat route. Only the memory/world read ports are deterministic fixtures;
  // Health still runs its governed worker against the imported fixture data.
  const owner=app as any,observations:string[]=[];
  const sourceCurrent={health:true,memory:true,world:true};let host:any;
  const originalPrepare=owner.prepareRuntimeInput.bind(owner);
  const prepare=t.mock.method(owner,'prepareRuntimeInput',(...args:any[])=>host=originalPrepare(...args));
  let release!:()=>void;const gate=new Promise<void>(resolve=>{release=resolve;});
  const enter=async(name:string)=>{observations.push(name);if(observations.length===3)release();await gate;observations.push(name+':released');};
  const watchdog=setTimeout(release,1000);
  const originalAnswer=owner.healthImports.answer.bind(owner.healthImports);
  const health=t.mock.method(owner.healthImports,'answer',async(...args:any[])=>{await enter('health');const evidence=await originalAnswer(...args);return {...evidence,current:()=>sourceCurrent.health&&evidence.current()};});
  const recall=t.mock.method(owner.automaticMemory,'conversationRecall',async()=>{await enter('memory');return {state:'empty',coverage:'fresh',reason:'synthetic',lease:{references:[],freshUntil:new Date(Date.now()+30000).toISOString(),providerCalls:0,isCurrent:()=>sourceCurrent.memory}};});
  const priorRecall=owner.conversationMemoryRecallOptions,priorWorld=owner.providers.world,priorMode=app.config.providers.world;
  owner.conversationMemoryRecallOptions={mode:'bounded',waitBudgetMs:10000,fallback:'ordinary-context',warmOnMiss:false};
  app.config.providers.world='pwce';
  owner.providers.world={prepare:async(owner:any)=>{assert.ok(owner.isCurrent());await enter('world');return {context:{content:'Synthetic qualified world input.',sourceRef:'fixture:world',sourceRevision:'fixture:1'},isCurrent:()=>sourceCurrent.world&&owner.isCurrent(),isSnapshotCurrent:()=>sourceCurrent.world&&owner.isCurrent()};},prune(){},close(){}};
  const originalGenerate=owner.providers.inference.generate.bind(owner.providers.inference);
  const generate=t.mock.method(owner.providers.inference,'generate',(...args:any[])=>{
   assert.ok(host.isCurrent());
   for(const key of ['health','memory','world'] as const){sourceCurrent[key]=false;assert.equal(host.isCurrent(),false,key+' fence lost');sourceCurrent[key]=true;assert.ok(host.isCurrent());}
   return originalGenerate(...args);
  });
  try{
   const overlapped=await f.request('/api/runtime/v1/messages',{assistantId,userInput:question,fullPromptPreview:true});
   console.info('Normal chat context overlap: '+observations.join(', '));
   assert.equal(overlapped.status,200,overlapped.body.toString().slice(-500));assert.match(overlapped.body.toString(),/interaction.completed/);
   assert.match(overlapped.body.toString(),/heartRate.*73/);assert.match(overlapped.body.toString(),/Synthetic qualified world input/);
   assert.deepEqual(observations.slice(0,3),['health','memory','world']);assert.equal(health.mock.callCount(),1);assert.equal(recall.mock.callCount(),1);assert.equal(generate.mock.callCount(),1);
  }finally{clearTimeout(watchdog);health.mock.restore();recall.mock.restore();prepare.mock.restore();generate.mock.restore();owner.conversationMemoryRecallOptions=priorRecall;owner.providers.world=priorWorld;app.config.providers.world=priorMode;}
  const view=await (app as any).healthImports.answer(actor,assistantId,question,new AbortController().signal);
  for(const metric of e.configuration.categories.slice(1))assert.ok(view.text.includes(metric));assert.match(view.text,/heartRate.*73/);assert.match(view.text,/asleepMinutes":360/);assert.equal(view.current(),true);
  assert.deepEqual((await sharing('disable')).json(),{enabled:false});
  assert.equal(view.current(),false);
  const off=await (app as any).healthImports.answer(actor,assistantId,question,new AbortController().signal);
  assert.doesNotMatch(off.text,/73|asleepMinutes/);
 }finally{await f.close();}
});
