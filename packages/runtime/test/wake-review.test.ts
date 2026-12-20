import assert from "node:assert/strict";
import test from "node:test";
import {defaultPublicCadenceMs,wakeReviewBounds,initializeWakeCadence,evaluateWakeReview,proposeWakeAttempt,proposeWakeOutcome,
  type WakeOwner,type WakeScope,type WakePolicy,type WakeContext,type WakeCadence,type SavedFindingWake,type WakeLane,type WakeOutcome} from "../src/initiative/wake-review.ts";

const hour=3600000;
const now=Date.parse("2026-12-03T04:00Z");
const owner:WakeOwner={ownerRef:"synthetic-owner",assistantRef:"synthetic-assistant",relationshipRef:"synthetic-relationship"};
const publicScope:WakeScope={...owner,policyRevision:"public-v1",kind:"public",sourceRef:"culture-synthetic"};
const privateScope:WakeScope={...owner,policyRevision:"mail-v1",kind:"private",accountRef:"account-synthetic",folderRef:"folder-synthetic"};
const p:WakePolicy={scope:publicScope,enabled:true,permissionCurrent:true,intervalMs:null,
  minimumIntervalMs:hour,maximumIntervalMs:24*hour,maximumBackoffMs:48*hour,budgetAvailable:true,eligibleAfter:null};
const mail:WakePolicy={...p,scope:privateScope,intervalMs:2*hour};
const c:WakeContext={owner,now,current:true,foreground:false,resourcesAvailable:true,eligibleAfter:null};
const cAt=(at:number,change:Partial<WakeContext>={}):WakeContext=>({...c,now:at,...change});
const initial=(policy:WakePolicy=p,at=now)=>initializeWakeCadence(policy,cAt(at),true).cadence!;
const lane=(policy:WakePolicy,cadence:WakeCadence|null):WakeLane=>({policy,cadence});
const claim=(policy:WakePolicy,s:WakeCadence,time:number,id="attempt-1")=>proposeWakeAttempt(policy,s,cAt(time),s.revision,id,time+120000,true).cadence!;
const finish=(policy:WakePolicy,s:WakeCadence,time:number,outcome:WakeOutcome)=>proposeWakeOutcome(policy,s,cAt(time),s.revision,s.lastAttempt!.id,outcome).cadence!;
const saved=(changes:Partial<SavedFindingWake>={}):SavedFindingWake=>({
  scope:publicScope,findingRef:"synthetic-concert",revision:"event-r1",nextEvaluationAt:now+hour,
  actionDeadline:now+3*hour,expiresAt:now+24*hour,current:true,permitted:true,handled:false,...changes
});

test("closed-chat metadata needs no incoming event; default six hours and explicit missing-state CAS",()=>{
  const state=initial();
  assert.equal(defaultPublicCadenceMs,6*hour);
  assert.equal(state.nextDueAt,now+6*hour);
  assert.equal(initializeWakeCadence(p,c,false).reason,"existingStateMustBeLoaded");
  assert.equal(initializeWakeCadence({...p,enabled:false},c,true).status,"denied");
  const first=evaluateWakeReview([lane(p,state)],[],c);
  assert.equal(first.disposition,"defer");
  assert.equal(first.nextEvaluationAt,state.nextDueAt);
  const due=evaluateWakeReview([lane(p,state)],[],cAt(state.nextDueAt));
  assert.equal(due.disposition,"due");
  assert.equal(due.hint?.kind,"periodic");
  assert.equal(due.authority,false);
  assert.equal(state.lastAttempt,null);
});

test("persisted restart cadence does not reset; missed periodic occurrences coalesce once",()=>{
  const original=initial();
  const recovered:WakeCadence=JSON.parse(JSON.stringify(original));
  const restart=now+7*24*hour;
  const r=evaluateWakeReview([lane(p,recovered)],[],cAt(restart));
  assert.equal(r.hint?.dueAt,original.nextDueAt);
  assert.equal(r.nextEvaluationAt,restart);
  assert.equal(proposeWakeAttempt(p,recovered,cAt(restart),0,"attempt-1",restart+120000,false).reason,"hostAdmissionRequired");
  const pending=claim(p,recovered,restart);
  assert.equal(evaluateWakeReview([lane(p,pending)],[],cAt(restart)).reason,"awaitAttemptOutcome");
  const after=finish(p,pending,restart+1000,"useful");
  assert.equal(after.nextDueAt,restart+1000+6*hour);
  assert.equal(evaluateWakeReview([lane(p,after)],[],cAt(restart+1000)).nextEvaluationAt,after.nextDueAt);
  assert.equal(recovered.revision,0);
});

test("saved finding earliest due and deadline outrank periodic; no overdue urgency or stale source",()=>{
  const s=initial();
  const f=saved();
  const before=evaluateWakeReview([lane(p,s)],[f],c);
  assert.equal(before.nextEvaluationAt,f.nextEvaluationAt);
  const due=evaluateWakeReview([lane(p,s)],[f],cAt(f.nextEvaluationAt));
  assert.equal(due.hint?.kind,"finding");
  assert.equal(due.hint?.dueAt,f.nextEvaluationAt);
  if(due.hint?.kind==="finding")assert.equal(due.hint.actionDeadline,f.actionDeadline);
  const missed=evaluateWakeReview([lane(p,s)],[f],cAt(f.actionDeadline));
  assert.equal(missed.disposition,"defer");
  assert.equal(missed.nextEvaluationAt,s.nextDueAt);
  assert.equal(evaluateWakeReview([lane(p,s)],[saved({nextEvaluationAt:f.actionDeadline})],c).nextEvaluationAt,s.nextDueAt);
  for(const change of [{current:false},{permitted:false},{handled:true},{expiresAt:now+hour}]){
    assert.notEqual(evaluateWakeReview([lane(p,s)],[saved(change)],cAt(now+hour)).hint?.kind,"finding");
  }
  const earlier=saved({findingRef:"earlier",nextEvaluationAt:now+hour,actionDeadline:now+2*hour});
  const tied=evaluateWakeReview([lane(p,s)],[f,earlier],cAt(now+hour));
  assert.equal(tied.hint?.kind==="finding"?tied.hint.findingRef:null,"earlier");
  const periodicDue=initial(p,now-6*hour);
  assert.equal(evaluateWakeReview([lane(p,periodicDue)],[saved({nextEvaluationAt:now})],c).hint?.kind,"finding");
});

test("no-work, empty, incomplete and failure carry bounded backoff; useful resets",()=>{
  let state=initial();
  for(const [i,outcome] of (["noWork","empty","incomplete","failure","failure","cancelled"] as const).entries()){
    const at=state.nextDueAt;
    const a=claim(p,state,at,"attempt-"+i);
    state=finish(p,a,at+1,outcome);
    assert.equal(state.lastAttempt?.outcome,outcome);
    assert.equal(state.nextDueAt,at+1+Math.min(p.maximumBackoffMs,6*hour*(2**(i+1))));
    assert.equal(evaluateWakeReview([lane(p,state)],[],cAt(at+1)).disposition,"defer");
  }
  const finished=finish(p,claim(p,state,state.nextDueAt,"fresh"),state.nextDueAt+1,"useful");
  assert.equal(finished.backoffStep,0);
  assert.equal(finished.nextDueAt,finished.recordedAt+6*hour);
  assert.equal(evaluateWakeReview([],[],c).reason,"noEligibleWork");
});

test("foreground, resource, independent budget and revocation gates do not create work or reset states",()=>{
  const s=initial(p,now-6*hour);
  const pastDue=lane(p,s);
  const foreground=evaluateWakeReview([pastDue],[],cAt(now,{foreground:true,eligibleAfter:now+1000}));
  assert.equal(foreground.reason,"foreground");
  assert.equal(foreground.nextEvaluationAt,now+1000);
  assert.equal(foreground.hint,null);
  assert.equal(evaluateWakeReview([pastDue],[],cAt(now,{resourcesAvailable:false})).reason,"resourcesUnavailable");
  assert.equal(evaluateWakeReview([lane({...p,permissionCurrent:false},s)],[],c).reason,"permissionNotCurrent");
  assert.equal(evaluateWakeReview([pastDue],[],cAt(now,{current:false})).reason,"ownerNotCurrent");
  const budget=evaluateWakeReview([lane({...p,budgetAvailable:false,eligibleAfter:now+hour},s)],[],c);
  assert.equal(budget.reason,"budgetUnavailable");
  assert.equal(budget.nextEvaluationAt,now+hour);
  assert.equal(proposeWakeAttempt({...p,budgetAvailable:false},s,c,0,"x",now+1000,true).reason,"budgetUnavailable");
  const privateState=initial(mail,now-2*hour);
  const other=evaluateWakeReview([lane({...p,budgetAvailable:false},s),lane(mail,privateState)],[],c);
  assert.equal(other.hint?.scope.kind,"private");
  assert.equal(evaluateWakeReview([lane({...p,enabled:false},s),lane(mail,privateState)],[],c).hint?.scope.kind,"private");
  assert.equal(evaluateWakeReview([pastDue,lane({...mail,enabled:false,intervalMs:null},null)],[],c).hint?.scope.kind,"public");
  assert.equal(evaluateWakeReview([pastDue,lane({...mail,intervalMs:1},null)],[],c).hint?.scope.kind,"public");
  assert.equal(evaluateWakeReview([lane({...mail,intervalMs:null},null)],[],c).reason,"cadenceNotConfigured");
});

test("clock reversal, expired pending attempts, stale scope and CAS prevent replay or late useful outcome",()=>{
  const s=initial(p,now-6*hour);
  const pending=claim(p,s,now);
  assert.equal(evaluateWakeReview([lane(p,pending)],[],cAt(now-1)).reason,"clockReversed");
  assert.equal(proposeWakeOutcome(p,pending,cAt(now-1),pending.revision,"attempt-1","useful").reason,"clockReversed");
  const late=now+120000;
  assert.equal(evaluateWakeReview([lane(p,pending)],[],cAt(late)).reason,"attemptExpiredNeedsReconciliation");
  assert.equal(proposeWakeOutcome(p,pending,cAt(late),pending.revision,"attempt-1","useful").reason,"attemptExpired");
  const reconciled=finish(p,pending,late,"cancelled");
  assert.equal(proposeWakeOutcome(p,reconciled,cAt(late),pending.revision,"attempt-1","cancelled").reason,"cadenceCASMismatch");
  assert.equal(proposeWakeOutcome(p,reconciled,cAt(late),reconciled.revision,"attempt-1","cancelled").reason,"attemptNotPending");
  assert.equal(proposeWakeOutcome({...p,permissionCurrent:false},pending,cAt(now+1),pending.revision,"attempt-1","useful").status,"denied");
  assert.equal(evaluateWakeReview([lane({...p,scope:{...publicScope,policyRevision:"public-v2"}},s)],[],c).reason,"cadenceNotCurrent");
  assert.equal(evaluateWakeReview([lane(p,initial())],[],cAt(now-1)).reason,"clockReversed");
});

test("bounds, invalid cadence policies, duplicate scope/finding and foreign owner fail closed",()=>{
  const state=initial();
  assert.equal(initializeWakeCadence({...p,intervalMs:hour-1},c,true).status,"denied");
  assert.equal(initializeWakeCadence({...p,intervalMs:25*hour},c,true).status,"denied");
  assert.equal(initializeWakeCadence({...p,maximumBackoffMs:hour},c,true).status,"denied");
  assert.equal(initializeWakeCadence({...mail,intervalMs:null},c,true).status,"denied");
  assert.equal(evaluateWakeReview(Array(wakeReviewBounds.lanes+1).fill(lane(p,state)),[],c).reason,"inputBoundExceeded");
  assert.equal(evaluateWakeReview([lane(p,state)],Array(wakeReviewBounds.findings+1).fill(saved()),c).reason,"inputBoundExceeded");
  assert.equal(evaluateWakeReview([lane(p,state),lane(p,state)],[],c).reason,"invalidOrDuplicateLane");
  assert.equal(evaluateWakeReview([lane(p,state)],[saved(),saved()],c).reason,"invalidOrDuplicateFinding");
  const foreign={...p,scope:{...publicScope,relationshipRef:"other"}};
  assert.equal(evaluateWakeReview([lane(foreign,null)],[],c).reason,"invalidOrDuplicateLane");
});

test('fresh saved finding requiring no external read can be reviewed with exhausted read budget only',()=>{
 const policy={...p,budgetAvailable:false},at=now+hour,record=initial(policy),f=saved({requiresExternalRead:false});
 const decision=evaluateWakeReview([lane(policy,record)],[f],cAt(at));
 assert.equal(decision.hint?.kind,'finding');assert.equal(decision.authority,false);
 for(const requiresExternalRead of [true,undefined])assert.notEqual(evaluateWakeReview([lane(policy,record)],[{...f,requiresExternalRead}],cAt(at)).hint?.kind,'finding');
 for(const change of [{foreground:true},{resourcesAvailable:false},{current:false}])assert.notEqual(evaluateWakeReview([lane(policy,record)],[f],cAt(at,change)).hint?.kind,'finding');
 assert.notEqual(evaluateWakeReview([lane({...policy,permissionCurrent:false},record)],[f],cAt(at)).hint?.kind,'finding');
 assert.notEqual(evaluateWakeReview([lane({...policy,enabled:false},record)],[f],cAt(at)).hint?.kind,'finding');
});
