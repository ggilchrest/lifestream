import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {administratorFixture,base,pin} from './fixtures/administrator-workspace.ts';

test('authenticated switching uses one generation across tabs, leaves another sign-in alone and restores the original chat',async t=>{
 const {owner,one,two,assistantId,login}=await administratorFixture(t);
 const separate=await login('fixture-owner');
 const start=owner.envelope,own=await owner.catalog('create',{assistantId,title:'Owner workspace'});
 await owner.select(assistantId,own.conversationId);
 const first=await owner.ok(base+'/users?q=fixture&pageSize=1');
 assert.deepEqual(first.producerPin,pin);
 assert.equal(first.result.users.length,1);
 assert.ok(first.result.nextCursor);
 const cursor=encodeURIComponent(first.result.nextCursor);
 const second=await owner.ok(base+'/users?q=fixture&pageSize=1&cursor='+cursor);
 assert.notEqual(second.result.users[0].userId,first.result.users[0].userId);
 assert.equal((await owner.send(base+'/users?q=other&pageSize=1&cursor='+cursor)).status,409);
 assert.equal((await owner.send(base+'/users?q=fixture&pageSize=1&cursor='+cursor+'.extra')).status,409);
 assert.equal((await owner.send(base+'/users?pageSize=51')).status,422);
 assert.equal((await owner.send(base+'/users?q=one&q=two')).status,422);
 assert.equal((await separate.send(base+'/users?q=fixture&pageSize=1&cursor='+cursor)).status,409);
 const request=owner.request(one);
 assert.equal((await owner.send(base+'/switch',request,{'x-lifestream-csrf':'no'})).status,403);
 assert.equal((await owner.send(base+'/switch',{...request,extra:true})).status,422);
 assert.equal((await owner.send(base+'/switch',{...request,producerPin:{...pin,digest:'0'.repeat(64)}})).status,409);
 assert.equal((await owner.send(base+'/switch',request,{'x-lifestream-user-context':randomUUID()})).status,409);
 assert.equal((await owner.send(base+'/return',request)).status,422);
 const lost=await owner.send(base+'/switch',request);assert.equal(lost.status,200,await lost.clone().text());await lost.body?.cancel();
 const proxy=await owner.read();
 assert.ok(proxy.impersonating);assert.equal(proxy.effectiveUser.principalId,one);assert.equal(proxy.context.actorId,owner.id);
 assert.equal(proxy.context.generation,1);assert.notEqual(proxy.contextRef,start.contextRef);
 assert.equal((await owner.send(base+'/users?q=fixture&pageSize=1&cursor='+cursor)).status,409);
 assert.deepEqual((await separate.read()).context.effectiveUserId,owner.id);
 assert.equal((await owner.send('/api/runtime/v1/session-context',undefined,{'x-lifestream-user-context':start.contextRef})).status,409);
 const target=await owner.catalog('create',{assistantId,title:'First workspace'});
 await owner.select(assistantId,target.conversationId);
 assert.equal((await owner.catalog('list',{assistantId,filter:'recent'})).conversations.length,1);
 const moved=await owner.change(two);assert.equal(moved.context.generation,2);
 assert.equal((await owner.catalog('list',{assistantId,filter:'recent'})).conversations.length,0);
 const back=await owner.change();assert.equal(back.context.generation,3);
 assert.equal(back.impersonating,false);assert.equal(back.effectiveUser.principalId,owner.id);
 assert.equal((await owner.ok('/api/runtime/v1/session-context')).conversationId,own.conversationId);
 const events=(await owner.ok(base+'/audit?operation=startContext&actorId='+owner.id)).events;
 assert.ok(events.some((event:{correlationId:string})=>event.correlationId===request.request.operationId));
 assert.doesNotMatch(JSON.stringify(events),/Owner workspace|First workspace|csrfToken|password|tokenHash/);
});

test('installation roles are distinct from Assistant management and survive reopening the same authority owner',async t=>{
 const f=await administratorFixture(t),{one,two,owner,assistantId}=f,other=await f.login('fixture-one');
 await owner.ok('/api/auth/v1/permissions',{principalId:one,assistantId,access:'admin'});
 assert.equal((await other.send(base+'/users')).status,403);
 assert.equal((await other.send(base+'/audit')).status,403);
 assert.equal((await other.send(base+'/switch',other.request(two))).status,403);
 const original=owner.roleRequest(one,true);
 assert.equal((await owner.send(base+'/roles',{...original,humanConfirmed:false})).status,422);
 assert.equal((await owner.send(base+'/roles',{...original,expectedRevision:99})).status,409);
 assert.equal((await owner.send(base+'/roles',owner.roleRequest(owner.id,false))).status,409);
 const grant=await owner.role(one,true);
 assert.equal(grant.revision,2);assert.equal(grant.enabled,true);
 await other.read();
 assert.equal(other.envelope.actor.owner,false);assert.equal(other.envelope.actor.systemAdministrator,true);
 const independent=await other.create('fixture-third');
 assert.ok(independent);assert.equal((await other.ok(base+'/roles')).members.includes(independent),false);
 await other.change(two);
 assert.equal((await other.send(base+'/roles',other.roleRequest(two,true))).status,403);
 await owner.role(one,false);
 assert.equal((await other.send(base+'/users')).status,409);
 const updated=await other.read();
 assert.equal(updated.effectiveUser.principalId,one);assert.equal(updated.actor.systemAdministrator,false);
 assert.equal((await other.send(base+'/switch',other.request(two))).status,403);
 await f.restart();
 const signed=await f.login('fixture-one');
 assert.equal(signed.envelope.context.generation,0);
 assert.equal(signed.envelope.actor.systemAdministrator,false);
 assert.equal((await signed.send(base+'/users')).status,403);
 const restored=await f.login('fixture-owner');
 assert.deepEqual((await restored.ok(base+'/roles')).members,[owner.id]);
});

test('target disable retires the session context and invalidates the prior generation before any further private read',async t=>{
 const {owner,one,login}=await administratorFixture(t);
 const independent=await login('fixture-owner');
 const proxy=await owner.change(one);
 const disabled=await independent.send('/api/auth/v1/accounts/revoke',{principalId:one});assert.equal(disabled.status,200);
 assert.equal((await owner.send('/api/runtime/v1/daily-startup')).status,409);
 const self=await owner.read();assert.equal(self.context.effectiveUserId,owner.id);
 assert.ok(self.context.generation>proxy.context.generation);
 assert.equal((await owner.send(base+'/switch',owner.request(one))).status,404);
});

test('one subject check reads each account once after resolution, including a distinct acting user',async t=>{
 const {app,owner,one}=await administratorFixture(t);
 const auth=(app as any).localAuth;
 const self=auth.hostSessionContext(owner.sessionId);
 const account=t.mock.method(auth.effectiveSubjects,'account');
 auth.assertCurrent(self,false);
 // One target lookup during resolution, one fresh check at final admission.
 assert.deepEqual(account.mock.calls.map((c:any)=>c.arguments[0]),[owner.id,owner.id]);
 await owner.change(one);
 assert.throws(()=>auth.assertCurrent(self,false));
 const acting=auth.hostSessionContext(owner.sessionId);
 account.mock.resetCalls();
 auth.assertCurrent(acting,false);
 assert.deepEqual(account.mock.calls.map((c:any)=>c.arguments[0]),[one,owner.id,one]);
 await owner.change();
 assert.throws(()=>auth.assertCurrent(acting,false));
});

test('role checks read all audit witnesses together on every admission and never lend a mutable grant',async t=>{
 const f=await administratorFixture(t),{one,owner}=f;
 const {readFileSync,writeFileSync}=await import('node:fs');
 const {join}=await import('node:path');
 const file=join(f.root,'auth','system-administrators.json');
 const prior=readFileSync(file);
 for(let i=0;i<6;i++)await owner.role(one,i%2===0);
 const auth=(f.app as any).localAuth,roles=auth.administrators,db=f.app.database;
 const actor=auth.hostSessionContext(owner.sessionId);
 const observed=roles.current();
 assert.equal(observed.operations.length,6);
 const ids=observed.operations.map((v:any)=>v.operationId);
 observed.administrators.push(one);observed.operations[0].context.actorId=one;
 const next=roles.current();
 assert.deepEqual(next.administrators,[owner.id]);
 assert.equal(next.operations[0].context.actorId,owner.id);
 const live=readFileSync(file);
 try{
  writeFileSync(file,JSON.stringify(next,null,2));
  assert.deepEqual(roles.current(),next);
  auth.assertCurrent(actor,false);
  writeFileSync(file,JSON.stringify({...next,administrators:[one]}));
  assert.throws(()=>roles.current(),{code:'administrator_safety_invalid'});
  writeFileSync(file,prior);
  assert.throws(()=>auth.assertCurrent(actor,false),{code:'administrator_authority_changed'});
 }finally{writeFileSync(file,live);}
 const changed=db.connection.prepare("UPDATE administration_audit SET outcome=? WHERE correlation_id=? AND outcome=?");
 for(const id of [ids[0],ids[2],ids[5]]){
  assert.equal(changed.run('unknown',id,'succeeded').changes,1);
  assert.throws(()=>auth.assertCurrent(actor,false),{code:'administrator_audit_projection_incomplete'});
  assert.equal(changed.run('succeeded',id,'unknown').changes,1);
  auth.assertCurrent(actor,false);
 }
 const reads=t.mock.method(db,'readGet');
 roles.current();
 const proofReads=()=>reads.mock.calls.filter((c:any)=>c.arguments[0].includes('administration_audit')).length;
 assert.equal(proofReads(),1);
 roles.current();
 assert.equal(proofReads(),2);
});
