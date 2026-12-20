/** Pure UTC wake review and proposed CAS transitions only. The existing Discovery/
 * Initiative host owns durable storage, admission, budgets, resource leases,
 * candidate creation (fresh <=10 minutes), and all execution. No timers or calls. */
export type WakeOwner = {ownerRef:string;assistantRef:string;relationshipRef:string};
export type WakeScope = WakeOwner & {policyRevision:string} & (
  {kind:"public";sourceRef:string} | {kind:"private";accountRef:string;folderRef:string});
export const defaultPublicCadenceMs=6*60*60*1000;
export const wakeReviewBounds=Object.freeze({lanes:64,findings:128,maxBackoffSteps:8});
/** Numeric interval bounds are supplied by the trusted, approved host policy.
 * The six-hour public default is not a private-mailbox cadence or permission. */
export type WakePolicy = {
  scope:WakeScope;enabled:boolean;permissionCurrent:boolean;
  intervalMs:number|null;minimumIntervalMs:number;maximumIntervalMs:number;maximumBackoffMs:number;
  budgetAvailable:boolean;eligibleAfter:number|null;
};
export type WakeOutcome = "useful"|"noWork"|"empty"|"incomplete"|"failure"|"cancelled";
export type WakeAttempt = {id:string;startedAt:number;expiresAt:number;dueAt:number;outcome:null|WakeOutcome;finishedAt:number|null};
export type WakeCadence = {
  scope:WakeScope;revision:number;recordedAt:number;nextDueAt:number;lastAttempt:WakeAttempt|null;backoffStep:number;
};
export type SavedFindingWake = {
  scope:WakeScope;findingRef:string;revision:string;nextEvaluationAt:number;
  actionDeadline:number;expiresAt:number;current:boolean;permitted:boolean;handled:boolean;
  /** Trusted host projection: current evidence permits local review without a read.
   * Absence is conservative; it does not waive the external budget check. */
  requiresExternalRead?:boolean;
};
export type WakeContext = {
  owner:WakeOwner;now:number;current:boolean;foreground:boolean;resourcesAvailable:boolean;
  /** Optional trusted time for reconsideration of a blocked resource, not a timer. */
  eligibleAfter:number|null;
};
export type WakeLane = {policy:WakePolicy;cadence:WakeCadence|null};
export type WakeHint =
  | {kind:"periodic";scope:WakeScope;cadenceRevision:number;dueAt:number}
  | {kind:"finding";scope:WakeScope;findingRef:string;findingRevision:string;dueAt:number;actionDeadline:number};
export type WakeReview = {disposition:"due"|"defer"|"hold";reason:string;nextEvaluationAt:number|null;hint:WakeHint|null;authority:false};
export type CadenceTransition = {status:"proposed"|"denied";reason:string;expectedRevision:number|null;cadence:WakeCadence|null;authority:false};

const instant=(n:unknown):n is number=>typeof n==="number"&&Number.isSafeInteger(n)&&Math.abs(n)<=8.64e15;
const positive=(n:number)=>Number.isSafeInteger(n)&&n>0;
const ref=(s:unknown):s is string=>typeof s==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/u.test(s);
const sameOwner=(a:WakeOwner,b:WakeOwner)=>a.ownerRef===b.ownerRef&&a.assistantRef===b.assistantRef&&a.relationshipRef===b.relationshipRef;
const validOwner=(o:WakeOwner)=>ref(o.ownerRef)&&ref(o.assistantRef)&&ref(o.relationshipRef);
const validScope=(s:WakeScope)=>validOwner(s)&&ref(s.policyRevision)&&(
  s.kind==="public"?ref(s.sourceRef):s.kind==="private"&&ref(s.accountRef)&&ref(s.folderRef));
const scopeKey=(s:WakeScope)=>JSON.stringify([s.ownerRef,s.assistantRef,s.relationshipRef,s.kind,...(s.kind==="public"?[s.sourceRef]:[s.accountRef,s.folderRef])]);
const sameScope=(a:WakeScope,b:WakeScope)=>scopeKey(a)===scopeKey(b)&&a.policyRevision===b.policyRevision;
const copyScope=(s:WakeScope):WakeScope=>({
  ownerRef:s.ownerRef,assistantRef:s.assistantRef,relationshipRef:s.relationshipRef,policyRevision:s.policyRevision,
  ...(s.kind==="public"?{kind:"public",sourceRef:s.sourceRef}:{kind:"private",accountRef:s.accountRef,folderRef:s.folderRef})
});
const add=(at:number,delta:number):number|null=>instant(at+delta)?at+delta:null;
function interval(p:WakePolicy):number|null {
  const value=p.intervalMs===null?(p.scope.kind==="public"?defaultPublicCadenceMs:null):p.intervalMs;
  if(value===null||!positive(value)||!positive(p.minimumIntervalMs)||!positive(p.maximumIntervalMs)
    ||!positive(p.maximumBackoffMs)||p.minimumIntervalMs>p.maximumIntervalMs||value<p.minimumIntervalMs
    ||value>p.maximumIntervalMs||p.maximumBackoffMs<value)return null;
  return value;
}
const future=(value:number|null,now:number)=>value!==null&&instant(value)&&value>now?value:null;
const earlier=(a:number|null,b:number|null)=>a===null?b:b===null?a:Math.min(a,b);
const validContext=(c:WakeContext)=>validOwner(c.owner)&&instant(c.now)&&(c.eligibleAfter===null||instant(c.eligibleAfter));
const validPolicy=(p:WakePolicy,c:WakeContext)=>validScope(p.scope)&&sameOwner(p.scope,c.owner)
  &&(p.eligibleAfter===null||instant(p.eligibleAfter));
function validCadence(s:WakeCadence,p:WakePolicy):boolean {
  if(!sameScope(s.scope,p.scope)||!Number.isSafeInteger(s.revision)||s.revision<0||!instant(s.recordedAt)||!instant(s.nextDueAt)
    ||!Number.isInteger(s.backoffStep)||s.backoffStep<0||s.backoffStep>wakeReviewBounds.maxBackoffSteps)return false;
  const a=s.lastAttempt;
  return a===null?s.backoffStep===0&&s.nextDueAt>s.recordedAt:ref(a.id)&&instant(a.startedAt)&&instant(a.expiresAt)&&a.expiresAt>a.startedAt&&a.expiresAt-a.startedAt<=86400000&&instant(a.dueAt)&&a.dueAt<=a.startedAt
    &&(a.outcome===null?a.finishedAt===null&&s.recordedAt===a.startedAt&&s.nextDueAt===a.dueAt:
      ["useful","noWork","empty","incomplete","failure","cancelled"].includes(a.outcome)
      &&instant(a.finishedAt)&&a.finishedAt>=a.startedAt&&s.recordedAt===a.finishedAt&&s.nextDueAt>a.finishedAt);
}
function gate(p:WakePolicy,c:WakeContext,requiresExternalRead=true):string|null {
  if(!validContext(c)||!validPolicy(p,c))return "invalidScopeOrPolicy";
  if(c.current!==true||p.permissionCurrent!==true)return "permissionNotCurrent";
  if(p.enabled!==true)return "disabled";
  if(interval(p)===null&&!(p.scope.kind==="private"&&p.intervalMs===null))return "invalidCadencePolicy";
  if(c.foreground!==false)return "foreground";
  if(c.resourcesAvailable!==true)return "resourcesUnavailable";
  if(requiresExternalRead&&p.budgetAvailable!==true)return "budgetUnavailable";
  if((future(c.eligibleAfter,c.now)!==null)||(future(p.eligibleAfter,c.now)!==null))return "notYetEligible";
  return null;
}
function deferUntil(p:WakePolicy,c:WakeContext):number|null {
  const a=future(c.eligibleAfter,c.now),b=future(p.eligibleAfter,c.now);
  // Both restrictions must have lifted by the proposed review time.
  return a===null?b:b===null?a:Math.max(a,b);
}
const denied=(reason:string,expectedRevision:number|null):CadenceTransition=>({status:"denied",reason,expectedRevision,cadence:null,authority:false});
const proposed=(reason:string,expectedRevision:number|null,cadence:WakeCadence):CadenceTransition=>({status:"proposed",reason,expectedRevision,cadence,authority:false});

/** Only the host's explicit missing-state CAS may initialize a cadence.
 * A disabled, stale or existing persisted cadence is not silently reset. */
export function initializeWakeCadence(p:WakePolicy,c:WakeContext,confirmedMissing:boolean):CadenceTransition {
  if(confirmedMissing!==true)return denied("existingStateMustBeLoaded",null);
  if(!validContext(c)||!validPolicy(p,c)||interval(p)===null)return denied("invalidScopeOrPolicy",null);
  if(c.current!==true||p.permissionCurrent!==true||p.enabled!==true)return denied("permissionNotCurrentOrDisabled",null);
  const due=add(c.now,interval(p)!);
  return due===null?denied("invalidClock",null):proposed("initialCadence",null,{
    scope:copyScope(p.scope),revision:0,recordedAt:c.now,nextDueAt:due,lastAttempt:null,backoffStep:0});
}

/** One hint at most. Persisted cadence/finding times are read verbatim, even
 * after a long outage. An unresolved admitted attempt is never replayed.
 * Host must supply a complete bounded owner-scoped view, not truncate it. */
export function evaluateWakeReview(lanes:readonly WakeLane[],findings:readonly SavedFindingWake[],c:WakeContext):WakeReview {
  const out=(disposition:WakeReview["disposition"],reason:string,nextEvaluationAt:number|null=null,hint:WakeHint|null=null):WakeReview=>
    ({disposition,reason,nextEvaluationAt,hint,authority:false});
  if(!validContext(c)||c.current!==true)return out("hold","ownerNotCurrent");
  if(lanes.length>wakeReviewBounds.lanes||findings.length>wakeReviewBounds.findings)return out("hold","inputBoundExceeded");
  const byScope=new Map<string,WakeLane>();
  for(const lane of lanes){
    if(!validPolicy(lane.policy,c)||byScope.has(scopeKey(lane.policy.scope)))return out("hold","invalidOrDuplicateLane");
    byScope.set(scopeKey(lane.policy.scope),lane);
  }
  const foundKeys=new Set<string>();
  for(const f of findings){
    const key=JSON.stringify([scopeKey(f.scope),f.findingRef]);
    if(!validScope(f.scope)||!sameOwner(f.scope,c.owner)||!ref(f.findingRef)||!ref(f.revision)
      ||!instant(f.nextEvaluationAt)||!instant(f.actionDeadline)||!instant(f.expiresAt)||(f.requiresExternalRead!==undefined&&typeof f.requiresExternalRead!=="boolean")||foundKeys.has(key))
      return out("hold","invalidOrDuplicateFinding");
    foundKeys.add(key);
  }
  if(c.foreground!==false||c.resourcesAvailable!==true)
    return out("defer",c.foreground!==false?"foreground":"resourcesUnavailable",future(c.eligibleAfter,c.now));
  let eligibleNext:number|null=null,blockedNext:number|null=null,blockedReason="noEligibleWork",periodic:Extract<WakeHint,{kind:"periodic"}>|null=null,finding:Extract<WakeHint,{kind:"finding"}>|null=null;
  let reason="noEligibleWork";
  for(const lane of lanes){
    const p=lane.policy,s=lane.cadence;
    const blocked=gate(p,c);
    if(blocked){
      if(["budgetUnavailable","notYetEligible","foreground","resourcesUnavailable"].includes(blocked)){
        const retry=deferUntil(p,c);if(retry!==null&&(blockedNext===null||retry<blockedNext)){blockedNext=retry;blockedReason=blocked;}
      }
      reason=blocked;continue;
    }
    if(interval(p)===null){reason="cadenceNotConfigured";continue;}
    if(!s){reason="missingPersistedCadence";continue;}
    if(!validCadence(s,p)){reason="cadenceNotCurrent";continue;}
    if(c.now<s.recordedAt){reason="clockReversed";continue;}
    if(s.lastAttempt?.outcome===null){reason=c.now>=s.lastAttempt.expiresAt?"attemptExpiredNeedsReconciliation":"awaitAttemptOutcome";continue;}
    if(s.nextDueAt>c.now){eligibleNext=earlier(eligibleNext,s.nextDueAt);continue;}
    // One due occurrence, regardless of how many periodic intervals were missed.
    if(!periodic||s.nextDueAt<periodic.dueAt)periodic={kind:"periodic",scope:copyScope(s.scope),cadenceRevision:s.revision,dueAt:s.nextDueAt};
  }
  for(const f of findings){
    const lane=byScope.get(scopeKey(f.scope));
    if(!lane||!sameScope(f.scope,lane.policy.scope)||gate(lane.policy,c,f.requiresExternalRead!==false)||f.current!==true||f.permitted!==true||f.handled!==false)continue;
    if(lane.cadence&&(!validCadence(lane.cadence,lane.policy)||c.now<lane.cadence.recordedAt||lane.cadence.lastAttempt?.outcome===null))continue; // current host owns active/recovery work
    const end=Math.min(f.actionDeadline,f.expiresAt);
    if(c.now>=end){reason="findingExpiredOrDeadlinePassed";continue;}
    if(f.nextEvaluationAt>=end){reason="findingTimingNeedsReview";continue;}
    if(f.nextEvaluationAt>c.now){eligibleNext=earlier(eligibleNext,f.nextEvaluationAt);continue;}
    if(!finding||f.nextEvaluationAt<finding.dueAt||(f.nextEvaluationAt===finding.dueAt&&f.actionDeadline<finding.actionDeadline))
      finding={kind:"finding",scope:copyScope(f.scope),findingRef:f.findingRef,findingRevision:f.revision,dueAt:f.nextEvaluationAt,actionDeadline:f.actionDeadline};
  }
  // Prefer a due saved item over catch-up exploration; a future saved item
  // contributes its exact earlier wake time without firing before it is due.
  const due=finding??periodic;
  if(due)return out("due",due.kind==="finding"?"savedFindingDue":"periodicDue",c.now,due);
  if(eligibleNext!==null&&(blockedNext===null||eligibleNext<=blockedNext))return out("defer","notDue",eligibleNext);
  if(blockedNext!==null)return out("defer",blockedReason,blockedNext);
  return out("hold",reason);
}

/** Called only after the existing host has explicitly admitted one bounded
 * evaluation. Attempt IDs must be unique/idempotent in the existing host ledger;
 * this bounded projection keeps only the last attempt. A proposed state is not
 * an admission, reservation or transaction. */
export function proposeWakeAttempt(p:WakePolicy,s:WakeCadence,c:WakeContext,expectedRevision:number,attemptId:string,attemptExpiresAt:number,hostAdmitted:boolean):CadenceTransition {
  const b=gate(p,c);
  if(b)return denied(b,expectedRevision);
  if(interval(p)===null||!validCadence(s,p)||s.revision!==expectedRevision||s.revision>=Number.MAX_SAFE_INTEGER)return denied("cadenceCASMismatch",expectedRevision);
  if(hostAdmitted!==true||!ref(attemptId)||!instant(attemptExpiresAt)||attemptExpiresAt<=c.now||attemptExpiresAt-c.now>86400000)return denied("hostAdmissionRequired",expectedRevision);
  if(s.lastAttempt?.id===attemptId||s.lastAttempt?.outcome===null)return denied("attemptAlreadyRecordedOrUnresolved",expectedRevision);
  if(c.now<s.recordedAt)return denied("clockReversed",expectedRevision);
  if(c.now<s.nextDueAt)return denied("notDue",expectedRevision);
  return proposed("attemptRecorded",expectedRevision,{scope:copyScope(s.scope),revision:s.revision+1,recordedAt:c.now,nextDueAt:s.nextDueAt,
    lastAttempt:{id:attemptId,dueAt:s.nextDueAt,startedAt:c.now,expiresAt:attemptExpiresAt,outcome:null,finishedAt:null},backoffStep:s.backoffStep});
}

/** Terminal accounting only; no retry is generated. A new later due hint still
 * needs fresh host admission/current consent/budget, with a new attempt identity.
 * No outcome from revoked or mismatched policy state may publish a new cadence. */
export function proposeWakeOutcome(p:WakePolicy,s:WakeCadence,c:WakeContext,expectedRevision:number,attemptId:string,outcome:WakeOutcome):CadenceTransition {
  if(!validContext(c)||!validPolicy(p,c)||c.current!==true||p.permissionCurrent!==true||p.enabled!==true)return denied("permissionNotCurrentOrDisabled",expectedRevision);
  if(interval(p)===null||!validCadence(s,p)||s.revision!==expectedRevision||s.revision>=Number.MAX_SAFE_INTEGER)return denied("cadenceCASMismatch",expectedRevision);
  const a=s.lastAttempt;
  if(!a||a.id!==attemptId||a.outcome!==null)return denied("attemptNotPending",expectedRevision);
  if(c.now<a.startedAt)return denied("clockReversed",expectedRevision);
  if(c.now>=a.expiresAt&&outcome!=="failure"&&outcome!=="cancelled")return denied("attemptExpired",expectedRevision);
  if(!["useful","noWork","empty","incomplete","failure","cancelled"].includes(outcome))return denied("invalidOutcome",expectedRevision);
  const base=interval(p)!;
  const step=outcome==="useful"?0:Math.min(wakeReviewBounds.maxBackoffSteps,s.backoffStep+1);
  // Compute the bounded duration without overflow. All non-useful outcomes back off;
  // the prior read is not retried and no claim is made about topic coverage.
  const multiplier=2**step;
  const delay=base>Math.floor(p.maximumBackoffMs/multiplier)?p.maximumBackoffMs:base*multiplier;
  const due=add(c.now,delay);
  if(due===null)return denied("invalidClock",expectedRevision);
  return proposed(outcome==="useful"?"ordinaryCadence":"boundedBackoff",expectedRevision,{
    scope:copyScope(s.scope),revision:s.revision+1,recordedAt:c.now,nextDueAt:due,backoffStep:step,
    lastAttempt:{...a,outcome,finishedAt:c.now}});
}
