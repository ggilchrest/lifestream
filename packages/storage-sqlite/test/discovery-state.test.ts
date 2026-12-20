import assert from "node:assert/strict";
import test from "node:test";
import {mkdtempSync,rmSync,copyFileSync,readFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Database} from "../src/database.ts";
import {loadMigrations,loadResearchMigrations,migrationDigest} from "../src/migrations/index.ts";
import {DiscoveryStateRepository,discoveryStateBounds,discoveryFindingDigest,discoveryScopeDigest,type DiscoveryScope,type DiscoveryStateContext,type FindingMetadata,type FindingControl,type CadenceProposal,type CursorPageProof} from "../src/discovery-state.ts";
import {initializeWakeCadence,proposeWakeAttempt,proposeWakeOutcome,evaluateWakeReview,type WakePolicy,type WakeContext,type WakeCadence} from "../../runtime/src/initiative/wake-review.ts";
import {createMailboxObservationJob,type MailboxScope,type MailboxGrant,type MailboxObservationProvider} from "../../../apps/server/src/runtime/mailbox-observation-port.ts";

const hour=3600000,now=Date.parse("2026-12-03T04:00Z");
const owner={assistantId:"assistant-synthetic",userId:"owner-synthetic",relationshipId:"relationship-synthetic",deploymentId:"deployment-synthetic"};
const scope:DiscoveryScope={...owner,kind:"public",sourceRef:"public-culture",policyRevision:"public-policy-one"};
const privateScope:DiscoveryScope={...owner,kind:"private",accountRef:"private-account",folderRef:"private-folder",policyRevision:"private-policy-one"};
const recoveryEpoch="recovery-one";
const plan=()=>{
  // Draft fixture only: explicit supported/default+research 96 plan with 98
  // appended; 97 is owned by M1 and intentionally absent on this branch.
  const prior=loadResearchMigrations(loadMigrations());
  const sql=readFileSync(new URL("../src/migrations/0098_discovery_state.sql",import.meta.url),"utf8");
  return [...prior,{id:98,name:"discovery_state",digest:migrationDigest(sql),sql}];
};
const open=(path=":memory:")=>{const db=new Database({path,migrations:plan(),strictMigrationInventory:true});db.migrate();return db;};
const context=(change:Partial<DiscoveryStateContext>={}):DiscoveryStateContext=>({
  scope,recoveryEpoch,now,retainUntil:now+30*24*hour,allowRead:true,allowWrite:true,allowCleanup:true,
  current:()=>true,sourceCurrent:()=>true,referenceCurrent:()=>true,materialChangeCurrent:()=>true,ownerControlCurrent:()=>true,
  receiptCurrent:()=>true,cadenceTransitionCurrent:()=>true,cursorPageCurrent:()=>true,...change
});
const source={sourceRef:"venue-source",revisionRef:"listing-r1",policyRef:"source-policy-one",rightsRef:"rights-one",validUntil:now+24*hour};
const finding=(change:Partial<FindingMetadata>={}):FindingMetadata=>({
  canonicalRef:"canonical-event",materialRevision:"event-r1",purposeRef:"culture-interest",threadRef:null,threadRevision:null,
  sources:[source],factRefs:["fact-date"],interestRefs:["interest-reference"],obligationRefs:[],uncertainty:"qualified",areaRef:"chosen-area",
  eventAt:now+180*24*hour,actionAt:now+6*hour,actionDeadline:now+12*hour,earliestUsefulAt:now,lastUsefulAt:now+10*hour,
  expiresAt:now+24*hour,nextEvaluationAt:now+hour,zone:"America/Chicago",disposition:"deferred",reason:"waitingWindow",...change
});
const control:FindingControl={handled:false,muted:false,snoozedUntil:null,correctionRef:null};
const wakeScope=(s:DiscoveryScope)=>({ownerRef:s.userId,assistantRef:s.assistantId,relationshipRef:s.relationshipId,policyRevision:s.policyRevision,
  ...(s.kind==="public"?{kind:"public" as const,sourceRef:s.sourceRef}:{kind:"private" as const,accountRef:s.accountRef,folderRef:s.folderRef})});
const policy=(s=scope):WakePolicy=>({scope:wakeScope(s),enabled:true,permissionCurrent:true,intervalMs:s.kind==="public"?null:2*hour,
  minimumIntervalMs:hour,maximumIntervalMs:24*hour,maximumBackoffMs:48*hour,budgetAvailable:true,eligibleAfter:null});
const wakeContext=(at:number):WakeContext=>({owner:{ownerRef:owner.userId,assistantRef:owner.assistantId,relationshipRef:owner.relationshipId},
  now:at,current:true,foreground:false,resourcesAvailable:true,eligibleAfter:null});
function asProposal(value:ReturnType<typeof initializeWakeCadence>):CadenceProposal {
  assert.equal(value.status,"proposed");assert.ok(value.cadence);return value as CadenceProposal;
}
const cursorPage=(from:string|null,to:string,pageRef="page-one",caughtUp=false):CursorPageProof=>({
  scope:wakeScope(privateScope),pageRef,complete:true,coverage:"pageOnly",cursorAdvance:{from,to,caughtUp}
});

test("draft 98 is unselected; explicit fixture plan only, no implicit default migration",()=>{
  const defaultDb=new Database({path:":memory:"});
  try{
    assert.equal(defaultDb.migrate().some(m=>m.id===98),false);
    assert.equal(defaultDb.readGet("SELECT 1 FROM sqlite_master WHERE name='discovery_state_findings'"),undefined);
  }finally{defaultDb.close();}
  const db=open();try{
    assert.equal(db.migrate().some(m=>m.id===98),true);
    assert.equal(db.migrate().some(m=>m.id===97),false);
  }finally{db.close();}
});

test("actual SQLite persists canonical finding and exact pure cadence across closing and reopening",t=>{
  const dir=mkdtempSync(join(tmpdir(),"discovery-state-")),path=join(dir,"state.db");
  let db=open(path),repo=new DiscoveryStateRepository(db);
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true});});
  const changes:unknown[]=[];
  const release=db.observeTransactions((_tx,_result,_changes,owners)=>changes.push(...owners));
  const f=repo.putFinding(context(),null,finding())!;
  assert.equal(f.revision,1);
  const proposal=asProposal(initializeWakeCadence(policy(),wakeContext(now),true));
  assert.deepEqual(repo.saveCadence(context(),proposal,null)?.cadence,proposal.cadence);
  assert.equal(changes.length,2);
  assert.equal((changes[0] as {owner:string}).owner,"assistant_discovery");
  release();db.close();
  db=open(path);repo=new DiscoveryStateRepository(db);
  const c=context({now:now+hour});
  assert.deepEqual(repo.getFinding(c,f.canonicalRef),f);
  assert.deepEqual(repo.dueFindings(c),[f]);
  const persisted=repo.getCadence(c)!;
  assert.deepEqual(persisted.cadence,proposal.cadence);
  const exactRuntimeType:WakeCadence=persisted.cadence;
  assert.equal(evaluateWakeReview([{policy:policy(),cadence:exactRuntimeType}],[],wakeContext(now+hour)).nextEvaluationAt,now+6*hour);
  assert.equal(repo.saveCadence(c,proposal,null),null);
});

test("canonical identity CAS merges permitted corroboration; material change only trusted can reopen",t=>{
  const db=open();t.after(()=>db.close());const repo=new DiscoveryStateRepository(db),c=context();
  const f=repo.putFinding(c,null,finding())!;
  assert.equal(repo.putFinding(c,null,finding()),null);
  const second={...source,sourceRef:"corroborating-listing",revisionRef:"listing-r2"};
  const merged=repo.putFinding(c,f.revision,finding({sources:[second]}))!;
  assert.equal(merged.sources.length,2);
  assert.equal(repo.putFinding(c,f.revision,finding()),null);
  const handled=repo.setFindingControl(c,f.canonicalRef,merged.revision,{...control,handled:true,correctionRef:"owner-correction"})!;
  assert.equal(repo.dueFindings(context({now:now+hour})).length,0);
  const same=repo.putFinding(c,handled.revision,finding())!;
  assert.equal(same.control.handled,true);
  const changed=finding({materialRevision:"event-r2",actionDeadline:now+13*hour});
  assert.equal(repo.putFinding(context({materialChangeCurrent:()=>false}),same.revision,changed),null);
  const reopened=repo.putFinding(c,same.revision,changed)!;
  assert.equal(reopened.control.handled,false);
  assert.equal(reopened.control.correctionRef,"owner-correction");
  const snoozed=repo.setFindingControl(c,reopened.canonicalRef,reopened.revision,{...reopened.control,snoozedUntil:now+2*hour})!;
  assert.equal(repo.dueFindings(context({now:now+hour})).length,0);
  assert.equal(repo.dueFindings(context({now:now+2*hour}))[0]?.revision,snoozed.revision);
  assert.equal(repo.setFindingControl(context({now:now+2*hour,ownerControlCurrent:()=>false}),snoozed.canonicalRef,snoozed.revision,{...control,muted:true}),null);
  const muted=repo.setFindingControl(context({now:now+2*hour}),snoozed.canonicalRef,snoozed.revision,{...control,muted:true})!;
  const newer=repo.putFinding(context({now:now+2*hour}),muted.revision,finding({materialRevision:"event-r3"}))!;
  assert.equal(newer.control.muted,true);
  assert.equal(repo.dueFindings(context({now:now+2*hour})).length,0);
});

test("exact owner, deployment, independent private account/folder, policy and source currency",t=>{
  const db=open();t.after(()=>db.close());const repo=new DiscoveryStateRepository(db);
  const f=repo.putFinding(context(),null,finding())!;
  const privateFinding=finding({canonicalRef:"thread-one",threadRef:"thread-one",threadRevision:"thread-r1",areaRef:null,
    interestRefs:[],obligationRefs:["private-obligation-ref"],sources:[{...source,sourceRef:"private-message-ref"}]});
  assert.equal(repo.putFinding(context(),null,privateFinding),null);
  assert.equal(repo.putFinding(context({scope:privateScope}),null,finding()),null);
  assert.ok(repo.putFinding(context({scope:privateScope}),null,privateFinding));
  for(const change of [
    {scope:{...scope,userId:"other"}},{scope:{...scope,deploymentId:"different"}},{scope:{...scope,relationshipId:"other"}},
    {scope:{...scope,policyRevision:"new-policy"}},{recoveryEpoch:"new-recovery"},{current:()=>false},{allowRead:false},
    {sourceCurrent:()=>false},{referenceCurrent:()=>false},{now:now+24*hour},{retainUntil:now+hour}
  ])assert.equal(repo.getFinding(context(change),f.canonicalRef),null);
  assert.equal(repo.getFinding(context({scope:{...privateScope,accountRef:"other-account"}}),"thread-one"),null);
  assert.equal(repo.getFinding(context({scope:{...privateScope,folderRef:"other-folder"}}),"thread-one"),null);
  assert.ok(repo.getFinding(context({scope:privateScope}),"thread-one"));
  assert.equal(repo.getFinding(context({scope:privateScope}),f.canonicalRef),null);
  assert.equal(repo.dueFindings(context({now:now+10*hour})).length,0);
  assert.equal(repo.putFinding(context({current:()=>false}),f.revision,finding()),null);
});

test("no raw body or unapproved metadata, receipt links are not delivery outcomes; explicit erasure fence",t=>{
  const db=open();t.after(()=>db.close());const repo=new DiscoveryStateRepository(db),c=context();
  const raw={...finding(),body:"synthetic-prohibited-message-body"};
  assert.equal(repo.putFinding(c,null,raw),null);
  assert.equal(repo.putFinding(c,null,{...finding(),zone:"bad time zone"}),null);
  assert.equal(repo.putFinding(c,null,{...finding(),factRefs:["raw synthetic body with spaces"]}),null);
  assert.equal(repo.putFinding(c,null,{...finding(),sources:Array(discoveryStateBounds.sources+1).fill(source)}),null);
  const f=repo.putFinding(c,null,finding())!;
  const link={materialRevision:f.materialRevision,outreachRef:"outreach-owner-key",receiptRef:"existing-initiative-receipt"};
  assert.equal(repo.linkReceipt(context({receiptCurrent:()=>false}),f.canonicalRef,f.revision,link),null);
  const linked=repo.linkReceipt(c,f.canonicalRef,f.revision,link)!;
  assert.equal(linked.control.handled,false);
  assert.deepEqual(linked.receiptLinks,[link]);
  assert.equal(repo.linkReceipt(c,f.canonicalRef,f.revision,link),null);
  assert.deepEqual(repo.linkReceipt(c,f.canonicalRef,linked.revision,link),linked);
  const persisted=db.readGet<{payload_json:string}>("SELECT payload_json FROM discovery_state_findings")!.payload_json;
  assert.equal(persisted.includes("synthetic-prohibited-message-body"),false);
  assert.equal(persisted.includes('"delivered"'),false);
  assert.equal(repo.eraseFinding(c,f.canonicalRef,f.revision),false);
  assert.equal(repo.eraseFinding(c,f.canonicalRef,linked.revision),true);
  assert.equal(repo.getFinding(c,f.canonicalRef),null);
  assert.equal(repo.putFinding(c,null,finding()),null);
  assert.equal(db.readGet<{n:number}>("SELECT count(*) AS n FROM discovery_state_erasures")!.n,1);
});

test("cadence CAS uses existing reservation, unresolved attempt never replayed; current outcome/backoff",t=>{
  const db=open();t.after(()=>db.close());const repo=new DiscoveryStateRepository(db),p=policy();
  const first=asProposal(initializeWakeCadence(p,wakeContext(now),true));
  assert.ok(repo.saveCadence(context(),first,null));
  const at=first.cadence.nextDueAt,c=context({now:at});
  const claimed=asProposal(proposeWakeAttempt(p,first.cadence,wakeContext(at),0,"attempt-one",at+120000,true));
  assert.equal(repo.saveCadence(c,claimed,null),null);
  assert.equal(repo.saveCadence(context({now:at,cadenceTransitionCurrent:()=>false}),claimed,"reservation-one"),null);
  const pending=repo.saveCadence(c,claimed,"reservation-one")!;
  assert.deepEqual(pending.cadence,claimed.cadence);
  assert.equal(repo.saveCadence(c,claimed,"reservation-one"),null);
  assert.equal(evaluateWakeReview([{policy:p,cadence:repo.getCadence(c)!.cadence}],[],wakeContext(at)).reason,"awaitAttemptOutcome");
  const mail=policy(privateScope),mailInitial=asProposal(initializeWakeCadence(mail,wakeContext(now),true));
  assert.ok(repo.saveCadence(context({scope:privateScope}),mailInitial,null));
  const duplicate=asProposal(proposeWakeAttempt(mail,mailInitial.cadence,wakeContext(at),0,"attempt-one",at+120000,true));
  assert.equal(repo.saveCadence(context({scope:privateScope,now:at}),duplicate,"reservation-other"),null);
  const outcome=asProposal(proposeWakeOutcome(p,claimed.cadence,wakeContext(at+1),claimed.cadence.revision,"attempt-one","empty"));
  const finished=context({now:at+1});
  assert.equal(repo.saveCadence(finished,outcome,"reservation-other"),null);
  assert.equal(repo.saveCadence(context({now:at+1,current:()=>false}),outcome,"reservation-one"),null);
  assert.deepEqual(repo.saveCadence(finished,outcome,"reservation-one")?.cadence,outcome.cadence);
  assert.equal(repo.saveCadence(finished,outcome,"reservation-one"),null);
  assert.equal(repo.getCadence(finished)?.cadence.nextDueAt,at+1+12*hour);
  assert.equal(repo.getCadence(context({now:at-1})),null);
});

test("cursor CAS from actual synthetic complete observation; mismatches and partial never advance",async t=>{
  const db=open();t.after(()=>db.close());const repo=new DiscoveryStateRepository(db);
  const mailboxScope:MailboxScope={ownerRef:owner.userId,assistantRef:owner.assistantId,relationshipRef:owner.relationshipId,
    accountRef:"private-account",folderRef:"private-folder",policyRevision:privateScope.policyRevision};
  const g:MailboxGrant={...mailboxScope,enabled:true,cursor:null,custody:{policyRef:"custody",use:"referencesOnly",retain:"references"}};
  const provider:MailboxObservationProvider={async readPage(input){return new TextEncoder().encode(JSON.stringify({...input,complete:true,caughtUp:false,nextCursor:"cursor-one",threads:[]}));}};
  const result=await createMailboxObservationJob({...mailboxScope,cursor:null,deadlineAt:now+8000},g,provider,
    {signal:new AbortController().signal,current:()=>true,sourceAllowed:()=>true,now:()=>now}).readPage();
  assert.equal(result.outcome,"complete");assert.ok(result.cursorAdvance);
  const proof:CursorPageProof={scope:wakeScope(privateScope),pageRef:"admitted-page-one",complete:true,coverage:"pageOnly",cursorAdvance:result.cursorAdvance!};
  const c=context({scope:privateScope,cursorPageCurrent:(_tx,_prior,page)=>JSON.stringify(page)===JSON.stringify(proof)});
  assert.equal(repo.commitCursor(context(),null,proof),null);
  assert.equal(repo.commitCursor(c,null,{...proof,complete:false} as unknown as CursorPageProof),null);
  assert.equal(repo.commitCursor(context({scope:privateScope,current:()=>false}),null,proof),null);
  assert.deepEqual(repo.commitCursor(c,null,proof),{revision:1,cursor:"cursor-one",caughtUp:false,lastPageRef:"admitted-page-one"});
  assert.equal(repo.commitCursor(c,null,proof),null);
  assert.equal(repo.commitCursor(context({scope:privateScope}),1,proof),null);
  assert.equal(repo.commitCursor(context({scope:privateScope}),1,cursorPage("wrong","cursor-two","page-two")),null);
  const next=repo.commitCursor(context({scope:privateScope}),1,cursorPage("cursor-one","cursor-two","page-two",true))!;
  assert.equal(next.revision,2);
  assert.deepEqual(repo.getCursor(context({scope:privateScope})),next);
  assert.equal(repo.getCursor(context({scope:{...privateScope,folderRef:"different"}})),null);
  assert.equal(repo.getCursor(context({scope:privateScope,allowRead:false})),null);
});

test("owner cleanup retires expired metadata without resetting cadence or cursor; recovery fence rejects older backup",t=>{
  const dir=mkdtempSync(join(tmpdir(),"discovery-recovery-")),path=join(dir,"current.db"),backup=join(dir,"older.db");
  let authoritative=recoveryEpoch;
  const auth=(epoch:string,at=now,changes:Partial<DiscoveryStateContext>={})=>context({recoveryEpoch:epoch,now:at,current:()=>epoch===authoritative,...changes});
  let db=open(path),repo=new DiscoveryStateRepository(db);
  const f=repo.putFinding(auth(recoveryEpoch),null,finding())!;
  const erased=repo.putFinding(auth(recoveryEpoch),null,finding({canonicalRef:"erased-event"}))!;
  const p=asProposal(initializeWakeCadence(policy(),wakeContext(now),true));
  assert.ok(repo.saveCadence(auth(recoveryEpoch,now,{retainUntil:now+7*hour}),p,null));
  assert.ok(repo.commitCursor(auth(recoveryEpoch,now,{scope:privateScope,retainUntil:now+hour}),null,cursorPage(null,"cursor-one")));
  db.close();copyFileSync(path,backup);
  db=open(path);repo=new DiscoveryStateRepository(db);
  assert.equal(repo.getCursor(auth(recoveryEpoch,now,{scope:privateScope,retainUntil:now+hour}))?.cursor,"cursor-one");
  assert.equal(repo.eraseFinding(auth(recoveryEpoch),erased.canonicalRef,erased.revision),true);
  assert.equal(repo.pruneExpiredMetadata(auth(recoveryEpoch,now+hour,{scope:privateScope})),1);
  assert.equal(repo.getCursor(auth(recoveryEpoch,now+hour,{scope:privateScope})),null);
  assert.equal(repo.commitCursor(auth(recoveryEpoch,now+hour,{scope:privateScope}),null,cursorPage(null,"cursor-new")),null);
  assert.equal(repo.pruneExpiredMetadata(auth(recoveryEpoch,now+7*hour)),1);
  assert.equal(repo.saveCadence(auth(recoveryEpoch,now+7*hour),asProposal(initializeWakeCadence(policy(),wakeContext(now+7*hour),true)),null),null);
  assert.equal(repo.pruneExpiredFindings(auth(recoveryEpoch,now+24*hour)),1);
  assert.equal(repo.getFinding(auth(recoveryEpoch,now+24*hour),f.canonicalRef),null);
  authoritative="recovery-two";
  db.transaction(tx=>DiscoveryStateRepository.applyScopeRecoveryFence(tx,scope,authoritative,now+24*hour));
  db.close();
  const old=open(backup);t.after(()=>{old.close();rmSync(dir,{recursive:true,force:true});});
  const restored=new DiscoveryStateRepository(old);
  assert.equal(restored.getFinding(auth(recoveryEpoch),f.canonicalRef),null);
  assert.equal(restored.getFinding(auth(authoritative),f.canonicalRef),null);
  assert.equal(restored.getCadence(auth(authoritative)),null);
  old.transaction(tx=>DiscoveryStateRepository.applyFindingErasureFence(tx,scope,discoveryFindingDigest(erased.canonicalRef),authoritative,now));
  old.transaction(tx=>DiscoveryStateRepository.applyFindingErasureFence(tx,scope,discoveryFindingDigest(erased.canonicalRef),authoritative,now));
  assert.equal(restored.putFinding(auth(authoritative),null,finding({canonicalRef:erased.canonicalRef,materialRevision:"new-revision"})),null);
  assert.equal(restored.getFinding(auth(authoritative),f.canonicalRef),null);
  assert.equal(restored.getCadence(auth(authoritative)),null);
  assert.ok(restored.putFinding(auth(authoritative),null,finding({materialRevision:"event-r2"})));
});

test("scope row/finding caps and bounded owner cleanup refuse overflow without evicting other owners",t=>{
  const db=open();t.after(()=>db.close());const repo=new DiscoveryStateRepository(db),c=context();
  for(let i=0;i<discoveryStateBounds.findingsPerScope;i++)assert.ok(repo.putFinding(c,null,finding({canonicalRef:"event-"+i})));
  assert.equal(repo.putFinding(c,null,finding({canonicalRef:"overflow"})),null);
  const other=context({scope:{...scope,userId:"other-owner"}});
  assert.ok(repo.putFinding(other,null,finding()));
  assert.equal(repo.pruneExpiredFindings(context({now:now+24*hour}),1),1);
  assert.equal(db.readGet<{n:number}>("SELECT count(*) AS n FROM discovery_state_findings")!.n,discoveryStateBounds.findingsPerScope);
  assert.ok(repo.getFinding(other,finding().canonicalRef));
  assert.equal(repo.pruneExpiredFindings(context({now:now+24*hour}),discoveryStateBounds.cleanupBatch+1),0);
});
test('bounded host-only due inventory distinguishes stale evidence without disclosing it',()=>{
 const db=open(),repo=new DiscoveryStateRepository(db);
 try{
  const value=repo.putFinding(context(),null,finding({nextEvaluationAt:now}));assert.ok(value);
  const expected={digest:discoveryFindingDigest(value.canonicalRef),revision:value.revision};
  assert.deepEqual(repo.reviewDueReferences(context()),[{...expected,status:'current'}]);
  const stale=context({sourceCurrent:()=>false});assert.deepEqual(repo.dueFindings(stale),[]);
  assert.deepEqual(repo.reviewDueReferences(stale),[{...expected,status:'requiresReview'}]);
  assert.equal(repo.reviewDueReferences(context({current:()=>false})),null);
  assert.equal(repo.reviewDueReferences(context({recoveryEpoch:'different-epoch'})),null);
  assert.equal(repo.reviewDueReferences(context(),discoveryStateBounds.findingsPerScope+1),null);
 }finally{db.close();}
});

test("exact external individual erasure preserves other findings, controls, receipt links, cadence, cursor and scope epoch",t=>{
 const db=open();t.after(()=>db.close());const repo=new DiscoveryStateRepository(db),c=context({scope:privateScope});
 const first=repo.putFinding(c,null,finding({canonicalRef:"thread-one",threadRef:"thread-one",threadRevision:"thread-r1"}))!;
 const second=repo.putFinding(c,null,finding({canonicalRef:"thread-two",threadRef:"thread-two",threadRevision:"thread-r1"}))!;
 const controlled=repo.setFindingControl(c,second.canonicalRef,second.revision,{...control,handled:true,muted:true,correctionRef:"owner-correction"})!;
 const linked=repo.linkReceipt(c,second.canonicalRef,controlled.revision,{materialRevision:controlled.materialRevision,outreachRef:"fixture-outreach",receiptRef:"fixture-receipt"})!;
 const cadence=repo.saveCadence(c,asProposal(initializeWakeCadence(policy(privateScope),wakeContext(now),true)),null)!;
 const cursor=repo.commitCursor(c,null,cursorPage(null,"cursor-one"))!;
 const other=repo.putFinding(context(),null,finding())!;
 const key=discoveryScopeDigest(privateScope),digest=discoveryFindingDigest(first.canonicalRef),denied=context({scope:privateScope,findingCurrent:(_tx,d)=>d!==digest});
 assert.equal(repo.getFinding(denied,first.canonicalRef),null);assert.equal(repo.putFinding(denied,first.revision,finding({canonicalRef:"thread-one",threadRef:"thread-one",threadRevision:"thread-r1"})),null);
 const fence=()=>db.transaction(tx=>DiscoveryStateRepository.applyExactFindingErasureFence(tx,owner,key,digest,now));
 assert.throws(()=>db.transaction(tx=>DiscoveryStateRepository.applyExactFindingErasureFence(tx,{...owner,userId:"foreign"},key,digest,now)),/scope_mismatch/);
 fence();const scopeState=db.readGet("SELECT * FROM discovery_state_scopes WHERE scope_key=?",key);fence();assert.deepEqual(db.readGet("SELECT * FROM discovery_state_scopes WHERE scope_key=?",key),scopeState);
 assert.equal(repo.getFinding(c,first.canonicalRef),null);assert.equal(repo.putFinding(c,null,finding({canonicalRef:"thread-one",threadRef:"thread-one",threadRevision:"thread-r1"})),null);
 assert.deepEqual(repo.getFinding(c,second.canonicalRef),linked);assert.deepEqual(repo.getCadence(c),cadence);assert.deepEqual(repo.getCursor(c),cursor);assert.deepEqual(repo.getFinding(context(),other.canonicalRef),other);
 // A replay into an image before any scope was admitted must not create it.
 const missing=discoveryScopeDigest({...privateScope,folderRef:"not-admitted"});db.transaction(tx=>DiscoveryStateRepository.applyExactFindingErasureFence(tx,owner,missing,digest,now));assert.equal(db.readGet("SELECT 1 FROM discovery_state_scopes WHERE scope_key=?",missing),undefined);
});
