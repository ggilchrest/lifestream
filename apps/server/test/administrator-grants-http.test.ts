import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,prepared,envelope} from './fixtures/canonical-capability.ts';
import {unifiedDesktopContractPin} from '@lifestream/contracts/unified-desktop-contracts';

const base='/api/auth/v1/user-context',requests='/api/authority/v1/requests',grants='/api/authority/v1/grants';
async function fixture(t:TestContext){
 const f=await setup(t);
 const before=await f.send(base);
 const owner=before.body.actor.principalId,sessionId=before.body.context.authenticatedSessionId;
 const account=await f.send('/api/auth/v1/accounts',{username:'selected-member',password:randomUUID()});
 assert.equal(account.status,201);
 const subject=account.body.principalId;
 let current=before.body;
 f.headers['x-lifestream-user-context']=current.contextRef;
 const switchAccount=async(target?:string)=>{
  const result=await f.send(base+(target?'/switch':'/return'),{producerPin:unifiedDesktopContractPin('effective-subject'),
   request:{schemaVersion:'1.0.0',operationId:randomUUID(),operation:target?'startContext':'endContext',
    expectedGeneration:current.context.generation,payload:target?{targetUserId:target}:{}}});
  assert.equal(result.status,200);current=result.body;
  f.headers['x-lifestream-user-context']=current.contextRef;
 };
 await switchAccount(subject);
 const pending=async()=>{
  const input=f.body(),p=await prepared(f,input);
  const created=await f.create(p);assert.equal(created.status,201,JSON.stringify(created.body));
  assert.equal(created.body.result.principalId,subject);assert.equal(created.body.result.sessionId,sessionId);
  return {p,input,item:created.body.result};
 };
 const authorize=async()=>{
  const {p,input,item}=await pending(),approved=await f.approve(item);
  assert.equal(approved.status,200,JSON.stringify(approved.body));
  const grant=approved.body.result.grant;
  const route=f.path.replace('synthetic.echo/prepare','invocations/'+p.request.invocationId+'/dispatch');
  return {grant,p,input,approved,dispatch:()=>f.send(route,{grantId:grant.grantId,idempotencyKey:input.idempotencyKey})};
 };
 return {...f,owner,subject,sessionId,switchAccount,pending,authorize};
}
test('named approval records the target, real approving administrator and session. A separate counted dispatch is required',async t=>{
 const f=await fixture(t),{grant,dispatch,approved}=await f.authorize();
 assert.equal(grant.issuedBy,f.owner);assert.equal(grant.principalId,f.subject);assert.equal(grant.sessionId,f.sessionId);
 assert.equal(f.calls(),0);
 const row=f.db.connection.prepare('SELECT payload_json FROM canonical_authority_artifacts WHERE reference=?').get(grant.authenticationEvidenceRef);
 const proof=JSON.parse(String(row?.payload_json));
 assert.equal(proof.principalId,f.owner);assert.equal(proof.sessionId,f.sessionId);
 assert.equal(proof.binding.effectiveUserId,f.subject);assert.equal(proof.binding.generation,1);
 assert.equal(proof.authenticationEvidenceRef,grant.authenticationEvidenceRef);
 const view=await f.send(grants+'/'+grant.grantId);
 assert.equal(view.status,200);assert.equal(view.body.result.eligible,true);
 assert.equal(view.body.result.events[0].actorRef,f.owner);
 const log=await f.send(base+'/audit?correlationId='+approved.body.correlationId);
 assert.ok(log.body.events.some((event:{actorId:string;effectiveUserId:string;outcome:string})=>
   event.actorId===f.owner&&event.effectiveUserId===f.subject&&event.outcome==='succeeded'));
 const result=await dispatch();
 assert.equal(result.status,200,JSON.stringify(result.body));assert.equal(f.calls(),1);
 assert.equal(result.body.decision.principalId,f.subject);
 assert.equal((await dispatch()).body.replayed,true);assert.equal(f.calls(),1);
});
test('leaving the acting generation makes a prior approval unusable even when the same target is selected again',async t=>{
 const f=await fixture(t),{grant,dispatch}=await f.authorize(),previous=f.headers['x-lifestream-user-context']!;
 await f.switchAccount();
 assert.notEqual((await f.send(grants+'/'+grant.grantId)).status,200);
 assert.equal((await f.send(grants+'/'+grant.grantId,undefined,{'x-lifestream-user-context':previous})).status,409);
 assert.notEqual((await dispatch()).status,200);
 await f.switchAccount(f.subject);
 const previousGrant=await f.send(grants+'/'+grant.grantId);
 assert.equal(previousGrant.status,200);assert.equal(previousGrant.body.result.eligible,false);
 assert.notEqual((await dispatch()).status,200);assert.equal(f.calls(),0);
 const revoked=await f.send(grants+'/'+grant.grantId+'/revoke',envelope({grantId:grant.grantId,expectedRevision:grant.revision,
  reason:{code:'human_revoked',summary:'Explicit test withdrawal'}}));
 assert.equal(revoked.status,200,JSON.stringify(revoked.body));
 assert.equal(revoked.body.result.grant.status,'revoked');assert.equal(f.calls(),0);
});
test('review cannot submit its own issuer or change grant terms, and denial and cancellation produce no grant',async t=>{
 const f=await fixture(t);
 for(const decision of ['deny','cancel']){
  const {item}=await f.pending();
  const review={requestId:item.requestId,expectedRevision:item.revision,confirmationDigest:item.confirmationDigest,
    grantClass:item.requestedClass,expiresAt:item.grantExpiresAt,reviewAfter:item.reviewAfter};
  const path=requests+'/'+item.requestId;
  assert.equal((await f.send(path+'/approve',envelope({...review,issuedBy:f.subject}))).status,422);
  assert.equal((await f.send(path+'/approve',envelope({...review,grantClass:'allowSession'}))).status,409);
  const reply=await f.send(path+'/'+decision,envelope({requestId:item.requestId,expectedRevision:item.revision,confirmationDigest:item.confirmationDigest,
   reason:{code:'human_declined',summary:'Reviewed by operator'}}));
  assert.equal(reply.status,200,JSON.stringify(reply.body));assert.equal(reply.body.result.grant,null);
 }
 assert.equal(f.calls(),0);
});
