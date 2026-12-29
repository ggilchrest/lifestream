// In-process current-revision producer. Requests pass through the original
// non-listening HTTP, local account, policy and SQLite owners. No SSH, live
// device, authored source records, archive claims or remote authentication.
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createHealthFixture} from '../../../server/test/health-production-fixture.ts';
import {calendarProductionLaunchOptions} from '../../../server/test/fixtures/calendar-production-selection.mjs';
import {audit,createAudit} from '../../../server/src/runtime/bounded-audit.mjs';

export async function matchedMobileServer(t){
 const root=await mkdtemp(join(tmpdir(),'ios-local-audit-'));
 const previous=Object.getOwnPropertyDescriptors(audit);
 Object.assign(audit,createAudit({root,timers:false}),{start(){}});
 let host,drop=false;
 async function close(){
  const active=host;host=undefined;drop=false;
  if(active)await active.close();
 }
 t.after(async()=>{
  await close();
  for(const key of Object.keys(audit))if(!Object.hasOwn(previous,key))delete audit[key];
  Object.defineProperties(audit,previous);
  await rm(root,{recursive:true,force:true});
 });
 const {createLifestreamServer}=await import('../../../server/src/index.ts');
 const select=({environmentId,...health})=>calendarProductionLaunchOptions({
  mobileSchemaPlan:'calendar-consent/1',healthSourceProfile:health,
  calendarSourceProfile:{...health,destinationId:'synthetic-calendar'}
 },environmentId);
 async function ask(frame){
  if(frame.command==='close'){await close();return {kind:'closed'};}
  if(frame.command==='open'){
   assert.equal(host,undefined);
   host=await createHealthFixture({createLifestreamServer,mobileSchemaPlan:'calendar-consent/1',
    allowedDurationDays:[2,30],select,allowMessages:false,requestTimeout:10000});
   assert.equal(host.app.server.listening,false);
   if(frame.case==='policyReadyWithoutConsent')await host.decide(host.mapping());
   return {kind:'opened',transportOrigin:host.origin,syntheticIdentity:{...host.owner,endpointId:host.endpointId}};
  }
  assert.ok(host);
  assert.equal(host.app.server.listening,false);
  if(frame.command==='fault'){
   assert.equal(frame.mode,'hideNextCompletedResponse');assert.equal(drop,false);
   drop=true;return {kind:'faultArmed'};
  }
  if(frame.command==='checkpoint')return {kind:'checkpoint',...host.checkpoint(),listening:host.app.server.listening};
  assert.equal(frame.command,'request');
  const headers=Object.fromEntries(frame.headers.map(([k,v])=>[k.toLowerCase(),v]));
  assert.equal(headers.origin,host.origin);
  const result=await host.raw(frame.method,frame.path,headers,Buffer.from(frame.bodyBase64,'base64'));
  if(drop){drop=false;return {kind:'responseHidden'};}
  return {kind:'response',status:result.status,bodyBase64:result.body.toString('base64'),
   headers:Object.entries(result.headers).flatMap(([key,value])=>[value].flat().map(item=>[key,String(item)]))};
 }
 return {ask,close,retention:enrollment=>host.decide(host.retention(enrollment)),get host(){return host;}};
}
