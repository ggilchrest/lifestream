import {createHealthFixture,sha,consentRequest,consentApproval,approve,prepared} from './health-production-fixture.ts';
import {registerHealthProductionCases} from './health-production-common-cases.ts';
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
import {Duplex} from 'node:stream';import {IncomingMessage,ServerResponse} from 'node:http';
import {loadProfile} from '../src/config/loader.ts';import {audit,createAudit} from '../src/runtime/bounded-audit.mjs';
const auditRoot=mkdtempSync(join(tmpdir(),'health-production-audit-'));chmodSync(auditRoot,0o700);
Object.assign(audit,createAudit({root:auditRoot,timers:false}),{start(){}});
const {createLifestreamServer}=await import('../src/index.ts');
export async function createHealthProductionFixture(ordinary=false){
 return createHealthFixture({createLifestreamServer,mobileSchemaPlan:'calendar-consent/1',allowedDurationDays:[2,30],allowMessages:false,requestTimeout:5000,select(profile:any){
  function profileFor(kind:string){const {environmentId,...rest}=profile;return {...rest,destinationId:kind==='health'?profile.destinationId:'synthetic-calendar'};}
  return calendarProductionLaunchOptions({mobileSchemaPlan:'calendar-consent/1',calendarSourceProfile:profileFor('calendar'),healthSourceProfile:profileFor('health')},profile.environmentId);
 }},ordinary);
}

if(process.env.LIFESTREAM_HEALTH_PRODUCTION_DRIVER!=='1'){
 registerHealthProductionCases({createHealthProductionFixture,createLifestreamServer,consentRequest,consentApproval,approve,prepared});
}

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
