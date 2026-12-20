import {approvalGatewayFixture as fixture} from './pwce-approval-gateway-fixture.mjs';
import {PwceActionJournal} from '../apps/server/src/authority/pwce-action-journal.ts';
import {verifyPwceApprovalEvidence} from '../packages/providers-pwce/src/approval-evidence.ts';
import {canonicalJson} from '../packages/runtime/src/capabilities/schema-validation.ts';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {PwceGatewayClient} from '../packages/providers-pwce/src/client.ts';

const cleanup=[];let checks=0;
try{
 const f=await fixture({after:fn=>cleanup.push(fn)});
 let posts=0,mutate=null;const client=new PwceGatewayClient({baseUrl:f.baseUrl,token:f.token,fetchImpl:async(url,init)=>{if(init.method==='POST'){posts++;assert.ok(String(url).endsWith('/approval-recovery'));assert.equal(init.headers['X-PWCE-Dispatcher-Token'],undefined);}const response=await fetch(url,init);if(mutate&&String(url).endsWith('/approval-recovery')){const body=await response.json();mutate(body.approvalEvidence);return Response.json(body);}return response;}});
 const read=async()=>{const {authorityContextRef,operation,profileId,profileVersion,approvalProfileId,approvalProfileVersion,...input}=f.query();return client.recoverApproval(authorityContextRef,input);};
 assert.equal((await read()).status,'unknown');checks++;
 const {profileId:_p,profileVersion:_v,requestId:_r,correlationId:_c,worldRef:_w,executionEnvironmentRef:_e,...snapshotBody}=f.snapshot;
 const hash=value=>createHash('sha256').update(canonicalJson(value)).digest('hex');
 const expectation={producerKey:f.request.idempotencyKey,prepared:{input:{siteRef:f.request.siteRef,targetEntityId:f.request.targetEntityId,parameters:f.request.parameters},approval:{required:true,reference:null}},catalog:{snapshot:{issuedAt:snapshotBody.issuedAt,expiresAt:snapshotBody.expiresAt},producerSnapshotRef:snapshotBody.snapshotRef,producerRevision:snapshotBody.sourceRevision,producerDigest:hash(snapshotBody),binding:{authorityContextRef:f.scope.authorityContextRef,principalRef:'agent.fixture',siteRefs:['home.one'],worldRef:f.scope.worldRef,executionEnvironmentRef:f.scope.executionEnvironmentRef,identity:{assistantRef:f.scope.assistantRef,endpointRef:f.scope.endpointRef,participantRefs:f.scope.participantRefs,audienceRef:f.scope.audienceRef}}}};
 const verify=proof=>verifyPwceApprovalEvidence(proof,expectation,new AbortController().signal);
 const journalRoot=await mkdtemp(join(tmpdir(),'pwce-approval-joined-')),journalOptions={stateDirectory:journalRoot,deploymentId:randomUUID()};
 let journal=new PwceActionJournal({...journalOptions,create:true});cleanup.push(async()=>{journal.close();await rm(journalRoot,{recursive:true,force:true});});
 const invocationId=randomUUID(),intent={producerKey:f.request.idempotencyKey,invocationId,expectation,request:{payload:{invocationId}},confirmationDigest:'a'.repeat(64)};
 assert.equal(journal.approvals.reserve(intent),true);
 const requested=await f.send('/dispatch',f.request,f.dispatchHeaders);assert.equal(requested.status,200,JSON.stringify(requested.body));
 // Discard the request reply. Restart recovers by original key, never resends.
 journal.close();journal=new PwceActionJournal(journalOptions);assert.equal(journal.approvals.reserve(intent),false);assert.equal(journal.approvals.read(intent.producerKey).latest,null);checks++;

 const pending=(await read()).approvalEvidence;await verify(pending);journal.approvals.observe(intent.producerKey,JSON.stringify(pending));checks++;
assert.equal(pending.status,'pending');assert.equal(pending.humanProof,null);assert.equal(pending.requestKey,f.request.idempotencyKey);checks++;
 const humanProof={principalRef:'human.synthetic',authenticationMethod:'password',authenticatedAt:f.clock().toISOString(),verifiedAt:f.clock().toISOString()};
 await f.approvals.approve({approvalRef:pending.approvalRef,approvedBy:humanProof.principalRef,confirmationDigest:pending.confirmationDigest,humanProof});
 const approved=(await read()).approvalEvidence;await verify(approved);journal.approvals.observe(intent.producerKey,JSON.stringify(approved));journal.close();journal=new PwceActionJournal(journalOptions);await verify(JSON.parse(journal.approvals.read(intent.producerKey).latest.proofJson));assert.equal(journal.approvals.read(intent.producerKey).observationCount,2);checks++;assert.equal(approved.status,'approved');assert.deepEqual(approved.humanProof,humanProof);assert.equal(approved.snapshot.snapshotJson,pending.snapshot.snapshotJson);assert.equal(approved.confirmationDigest,pending.confirmationDigest);checks++;
 f.advance(125000);const expired=(await read()).approvalEvidence;assert.deepEqual(expired,approved);await verify(expired);checks++;assert.ok(Date.parse(expired.expiresAt)<f.clock().valueOf());checks++;
 for(const alter of [e=>e.requestKey='foreign',e=>e.requestFingerprint='foreign',e=>e.snapshot.snapshotRef=randomUUID(),e=>e.review.request.gatewayScope.worldRef='world.foreign',e=>e.review.request.gatewayScope.participantRefs.reverse(),e=>e.review.request.executionEnvironmentRef='live']){mutate=alter;await assert.rejects(read(),/original terms differ/);checks++;}mutate=null;
 const resign=p=>{p.snapshot.sha256=createHash('sha256').update(p.snapshot.snapshotJson).digest('hex');p.confirmationDigest=hash({review:p.review,snapshotSha256:p.snapshot.sha256,expiresAt:p.expiresAt});};
 for(const alter of [p=>p.snapshot.snapshotJson+=' ',p=>p.confirmationDigest='0'.repeat(64),p=>{p.review.request.parameters.level=0.2;resign(p);},p=>{const snap=JSON.parse(p.snapshot.snapshotJson);snap.scope[0]=randomUUID();p.snapshot.snapshotJson=JSON.stringify(snap);resign(p);},p=>{const snap=JSON.parse(p.snapshot.snapshotJson);snap.snapshot.sourceRevision++;p.snapshot.snapshotJson=JSON.stringify(snap);resign(p);},p=>p.humanProof.principalRef='foreign',p=>p.humanProof.verifiedAt=new Date(Date.parse(p.approvedAt)+1000).toISOString(),p=>p.humanProof.authenticatedAt=new Date(Date.parse(p.humanProof.verifiedAt)+1000).toISOString(),p=>p.approvedAt=new Date(Date.parse(p.createdAt)-1000).toISOString(),p=>{p.expiresAt=p.createdAt;resign(p);},p=>{p.status='pending';},p=>p.extra=true,p=>{p.review.effectSummary='Different action';resign(p);}]){const changed=structuredClone(approved);alter(changed);await assert.rejects(verify(changed),{code:'invalid_approval_evidence'});checks++;}
 const controller=new AbortController();controller.abort();await assert.rejects(verifyPwceApprovalEvidence(approved,expectation,controller.signal),{code:'invalid_approval_evidence'});checks++;
 const isolated=structuredClone(approved),original=structuredClone(expectation),verification=verifyPwceApprovalEvidence(isolated,original,new AbortController().signal);isolated.review.request.parameters.level=0.1;original.producerKey='changed';assert.deepEqual(await verification,approved);checks++;
 assert.equal(journal.admissions.read(intent.producerKey),undefined);assert.equal(journal.invocations.read(invocationId),undefined);checks++;
 const state=await f.store.load();assert.equal(Object.keys(state.approvals).length,1);assert.equal(Object.keys(state.actions).length,0);assert.equal(f.calls(),0);assert.equal(f.checks(),0);assert.equal(f.reconciles(),0);assert.equal(posts,10);checks++;
 console.log(JSON.stringify({fixture:true,liveEffects:false,checksPassed:checks,recoveryPosts:posts,targetCalls:f.calls(),scope:'Real PWCE HTTP producer with Lifestream approval recovery client; synthetic Human proof injected through producer service, no Studio or host acceptance'}));
}finally{for(const fn of cleanup.reverse())await fn();}
