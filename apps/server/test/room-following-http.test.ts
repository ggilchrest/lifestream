import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import {rooms,rules} from './fixtures/room-sessions.ts';

// The HTTP cases need several separate observations before a requery.
// Use a cadence that survives a busy test host. Exact gap rejection is
// covered independently with explicit observation times in room-policy.
const networkRules={...rules,pollMs:300,dwellMs:1000,hysteresisMs:400};

test('following stays disabled without a deployment and cannot use ordinary handoff consent',async t=>{
 const none=await rooms(t,false);
 assert.equal((await none.source.step()).available,false);
 assert.equal((await none.target.follow({operation:'receive'})).status,409);
 assert.equal((await none.target.handoff('ready')).status,200);
 const f=await rooms(t,true,networkRules);
 assert.equal((await f.source.step()).enabled,false);
 const manual=await(await f.target.handoff('ready')).json();
 assert.equal((await f.source.follow({operation:'review',readinessId:manual.readinessId})).status,409);
 const ready=(await f.target.step('receive')).receiving;
 assert.equal((await f.source.handoff('prepare',{destinationReadinessId:ready.readinessId})).status,409);
 assert.equal((await f.source.follow({operation:'enable',transferId:ready.readinessId})).status,409);
 assert.equal((await f.source.follow({operation:'review',readinessId:ready.readinessId,personId:'other'})).status,422);
 assert.equal((await f.source.follow({operation:'review',readinessId:ready.readinessId},{'x-lifestream-csrf':'wrong'})).status,403);
 assert.equal(f.state.reads,0);
});
test('explicit idle move re-reads location once, binds the receipt, and leaves speech off',async t=>{
 const f=await rooms(t,true,networkRules);
 assert.match(await(await f.send()).text(),/interaction.completed/);
 const before=f.app.database.connection.prepare('SELECT conversation_id FROM sessions WHERE id=?').get(f.source.sessionId);
 const transferId=await f.arm();
 const beforeMove=f.state.reads;
 f.select('hall');
 await f.wait(()=>f.state.reads>beforeMove);
 assert.equal((await f.source.step()).stage,'dwelling');
 await delay(230);assert.equal(f.records().length,0);
 await f.wait(()=>f.records().length===1);
 const receipt=JSON.parse(f.records()[0].response_json);
 assert.equal(f.records()[0].idempotency_key,transferId);
 assert.equal(receipt.result.handoffId,transferId);assert.equal(receipt.result.reason.code,'reviewed_room_following');
 assert.equal(receipt.result.destinationSession.conversationId,before.conversation_id);
 assert.equal(receipt.result.destinationSession.audioOwnerEndpointId,null);
 assert.equal(receipt.result.destinationSession.endpointId,f.to);
 assert.doesNotMatch(JSON.stringify(f.records()),/SYNTHETIC_ROOM_CONTEXT|Workshop|Hallway|My test profile/);
 assert.equal(f.state.fresh,1);assert.equal(f.state.closed,1);assert.equal(f.state.active,false);
 assert.equal((await f.send()).status,409);
 assert.notEqual((await f.source.follow({operation:'enable',transferId})).status,200);
 await f.restart();await f.target.privateView();
 assert.equal((await f.target.step()).enabled,false);assert.equal(f.records().length,1);
});
for(const fault of ['withdraw','shared','wrongPerson','stale','busy','receiver','revision','requery','reservation','interrupted']){
 test('no automatic move after '+fault,async t=>{
  const f=await rooms(t,true,networkRules);
  if(fault==='interrupted')f.app.database.connection.exec("CREATE TRIGGER break_record BEFORE INSERT ON session_handoff_records BEGIN SELECT RAISE(ABORT,'synthetic audit failure'); END;");
  if(fault==='requery')f.state.onCheck=async()=>{f.select('shop');};
  if(fault==='reservation')f.state.blocked=true;
  const transferId=await f.arm();
  const beforeMove=f.state.reads;
  f.select('hall',fault==='wrongPerson'?{externalEntityId:'other'}:fault==='stale'?{until:Date.now()-10}:{});
  await f.wait(()=>f.state.reads>beforeMove);
  if(!['wrongPerson','stale'].includes(fault))assert.equal((await f.source.step()).stage,'dwelling');
  if(fault==='shared')await f.target.request('/api/runtime/v1/audience',{mode:'shared'});
  if(fault==='receiver')f.state.down=true;
  if(fault==='revision')f.state.revision++;
  if(fault==='withdraw')await f.target.step('withdraw');
  if(fault==='busy')f.app.audioOwnership.acquire(f.target.sessionId,f.to,randomUUID(),new Date(Date.now()+4000).toISOString());
  if(fault==='requery'||fault==='interrupted'){
   await f.wait(()=>f.state.closed>0);
   assert.equal(f.state.reservationAttempts,1);
   assert.equal(f.state.fresh,1);
  }else if(fault==='reservation'){
   await f.wait(()=>f.state.reservationAttempts>0);
   assert.equal(f.state.opened,0);
   assert.equal(f.state.fresh,0);
  }else await delay(networkRules.dwellMs+2*networkRules.pollMs);
  assert.equal(f.records().length,0);
  assert.equal(f.state.active,false);assert.equal(f.state.opened,f.state.closed);
  if(fault==='interrupted'){
   assert.ok(f.app.sessionHandoff.audioBlocked(f.source.sessionId));
   assert.ok(f.app.sessionHandoff.audioBlocked(f.target.sessionId));
   assert.equal((await(await f.source.handoff()).json()).ownershipReconciled,true);
   assert.equal(f.app.sessionHandoff.audioBlocked(f.source.sessionId),false);
  }
  if(fault==='withdraw')assert.equal((await f.source.follow({operation:'enable',transferId})).status,409);
  assert.equal((await f.source.request('/api/runtime/v1/session-context')).status,200);
 });
}

test('withdrawal during a held final location read releases the silent reservation immediately',async t=>{
 const f=await rooms(t,true,networkRules);
 const held=Promise.withResolvers<void>();t.after(()=>held.resolve());
 f.state.onCheck=()=>held.promise;
 const transferId=await f.arm();f.select('hall');
 await f.wait(()=>f.state.fresh===1);
 assert.equal(f.state.active,true);
 const wrong=await f.target.follow({operation:'keep',leaseId:transferId});
 assert.equal(wrong.status,409);
 await f.source.step('withdraw');
 await f.wait(()=>!f.state.active);
 held.resolve();await delay(100);
 assert.equal(f.state.closed,1);assert.equal(f.records().length,0);
});
test('neither a replayed enable nor a lost heartbeat extends the receiving interval',async t=>{
 const f=await rooms(t,true,networkRules);
 const transferId=await f.arm();
 assert.equal((await f.source.follow({operation:'enable',transferId})).status,409);
 await delay(6150);
 assert.equal((await f.target.step()).receiving,null);
 assert.equal((await f.source.step()).enabled,false);
 f.select('hall');await delay(660);
 assert.equal(f.records().length,0);
 assert.equal((await f.source.follow({operation:'keep',leaseId:transferId})).status,409);
 const manual=await(await f.target.handoff('ready')).json();
 assert.equal((await f.source.handoff('prepare',{destinationReadinessId:manual.readinessId})).status,200);
});
