import test from 'node:test';
import assert from 'node:assert/strict';
import {pressureConditions,scoreTurns} from './turn-pressure-report.mjs';
const at={offset:0,uncertainty:1};
function sample(count=20){
 return Array.from({length:2*count+1},(_,ordinal)=>{
  const stop=ordinal>0&&ordinal%2===0;
  return {ordinal,phase:ordinal?'warm':'cold',kind:stop?'stop':'ordinary',outcome:stop?'interrupted':'completed',
   commitReceived:1,queueReleased:3,recognitionAt:5,transcribedAt:8,prepareStart:9,prepareEnd:28,preparedReads:1,preparedReadMs:7,
   memoryStart:29,memoryEnd:43,recall:'selected',references:1,worldStart:null,worldEnd:null,qualified:null,
   transport:[],requestAt:180,firstTokenAt:225,synthesisAt:269,firstPCMAt:320,arrivalMs:339,renderMs:425,
   elapsedMs:stop?540:1600,expected:48000,received:stop?6000:48000,samples:stop?3000:48000,maxScheduledGapMs:0,
   ...(stop?{stop:{requestedMs:500,localMs:1,wireMs:25,lateFrames:0,retiredByPlayer:0,scheduledAfterStop:0,quietAfterStop:true},stopReachedAt:512}:{})};
 });
}
const env={calibration:at,final:at,name:'standalone',history:2};
function connected(){
 const attempts=sample();
 for(const row of attempts){
  row.worldStart=48;row.worldEnd=112;row.qualified=true;
  const phases=row.ordinal===0?['profile','bundle','authority','subscription','read']:['profile','bundle','read'];
  row.transport=phases.map(route=>({route,at:62,durationMs:4,success:true}));
 }
 return attempts;
}
test('separate cold, warm, cancellation and LAN-independent measurements retain missing acoustic decisions',()=>{
 const result=scoreTurns(env,sample(),20);
 assert.deepEqual(result.issues,[]);assert.equal(result.interruptions.n,20);
 assert.equal(result.warm.n,20);assert.equal(result.cold.n,1);
 assert.equal(result.firstAudibleWordMs,null);assert.equal(result.audibleStopMs,null);
 assert.equal(result.providerAcceptance,false);assert.equal(result.physicalAcceptance,false);
 assert.equal(result.warm.gatewayMs.count,0);
 assert.equal(result.interruptions.producerStopMs.p95,12);
 assert.equal(result.warm.localPreparedReadMs.p95,7);
 assert.equal(result.warm.admissionAndQueueMs.p95,2);
});
test('a selected world, load, copy and every attempted response require their own evidence',()=>{
 const compare=(name,attempts)=>scoreTurns({...env,name},attempts,20);
 assert.ok(pressureConditions.includes('connected'));
 const report=compare('connected',connected());assert.deepEqual(report.issues,[]);
 assert.equal(report.cold.routes.authority.calls,1);assert.equal(report.warm.routes.authority.calls,0);
 assert.equal(report.warm.negotiationToHeadersMs.p95,8);
 for(const [name,reason] of [['worker','workerMissing'],['backup','backupMissing'],['history','historyMissing']])
  assert.ok(compare(name,connected()).issues.includes(reason));
 const bad=connected();bad[1].outcome='failed';bad[5].outcome='censored';
 bad[3].firstTokenAt=900;bad[4].qualified=false;bad[7].received=0;bad[9].transport[0].success=false;
 bad[12].stop.localMs=undefined;bad[13].maxScheduledGapMs=20;
 const broken=compare('connected',bad);
 for(const issue of ['incomplete','clockOrStage','gatewayMissing','audioAccounting','gatewayTransport','stopMissing','scheduledGap'])
  assert.ok(broken.issues.includes(issue),issue);
 assert.equal(broken.failed,1);assert.equal(broken.censored,1);
 assert.equal(broken.attempted,41);
 assert.throws(()=>compare('connected',bad.slice(1)));
 bad[6].ordinal=5;assert.throws(()=>compare('connected',bad));
 assert.ok(scoreTurns(env,sample(2),2).issues.includes('shortSeries'));
});

test('a refreshed inventory must be current on every connected turn, including interrupts',()=>{
 const rows=connected(),environment={...env,name:'connected',inventory:'refreshed'};
 for(const row of rows)row.worldState='current';
 const complete=scoreTurns(environment,rows,20);
 assert.equal(complete.world.current,41);assert.deepEqual(complete.issues,[]);
 rows[1].worldState='stale';rows[2].worldState='expiring';rows[2].qualified=false;
 const failed=scoreTurns(environment,rows,20);
 assert.equal(failed.world.expiring,1);assert.equal(failed.world.stale,1);
 assert.equal(failed.world.current,39);assert.ok(failed.issues.includes('currentInventoryMissing'));
 assert.ok(failed.issues.includes('gatewayMissing'));
 const natural=scoreTurns({...environment,inventory:'single'},rows,20);
 assert.equal(natural.world.expiring,1);
 assert.ok(!natural.issues.includes('currentInventoryMissing'));assert.ok(natural.issues.includes('gatewayMissing'));
 rows[0].worldState='unverified.free.text';
 assert.throws(()=>scoreTurns(environment,rows,20),/world state/);
 assert.throws(()=>scoreTurns({...environment,inventory:'other'},connected(),20),/inventory/);
});

test('late audio must reach the production receiver and remain unscheduled through terminal delivery',()=>{
 const attempts=sample();
 attempts[2].stop.lateFrames=3;attempts[2].stop.retiredByPlayer=3;
 const valid=scoreTurns(env,attempts,20);
 assert.deepEqual(valid.issues,[]);
 assert.equal(valid.packetsAfterStop,3);assert.equal(valid.packetsRetiredByPlayer,3);
 assert.equal(valid.scheduledAfterStop,0);
 for(const edit of [{retiredByPlayer:2},{retiredByPlayer:undefined},{scheduledAfterStop:1},
   {quietAfterStop:false},{quietAfterStop:undefined}]){
  const bad=structuredClone(attempts);
  Object.assign(bad[2].stop,edit);
  assert.ok(scoreTurns(env,bad,20).issues.includes('latePlayback'));
 }
});
