import assert from "node:assert/strict";
import { test } from "node:test";
import { findingReviewBounds, learnedHours, learnedPreferenceBasis, reviewFinding, sameFinding, type Finding, type TimingPolicy, type ReviewContext } from "../src/initiative/finding-review.ts";
const at = (s: string) => Date.parse(s);
const days = [0,1,2,3,4,5,6];
const f: Finding = {owner:"synthetic",purpose:"event",canonicalId:"performance",revision:"1",
  eventAt:at("2027-03-10T19:00Z"), actionDeadline:at("2026-12-04T16:00Z"),
  earliestUsefulAt:at("2026-12-03T20:00Z"),expiresAt:at("2026-12-05T00:00Z"),
  sourceValidUntil:at("2026-12-05T00:00Z"), sourceRevisionCurrent:true,
  interest:"supported",importance:"none",area:"fit",handled:false,materialChangeSinceHandled:false};
const p: TimingPolicy = {current:true,permitted:true,zone:"America/Chicago",zoneConfirmed:true,
  zoneConfirmedSince:at("2026-11-01T00:00Z"),contactHours:[{days,startMinute:480,endMinute:1200}],
  quietHours:[],preferredHours:[{days,startMinute:540,endMinute:600}],learn:true,history:[]};
const c: ReviewContext = {now:at("2026-12-04T04:00Z"),privateAudience:true,privateRoute:true,
  interaction:true,availabilityConfirmed:true,restrictionsClear:true,contactLimitsClear:true};
test("overnight event waits until preferred local hour; restart re-evaluates current facts", () => {
  const r = reviewFinding(f,p,c,[]);
  assert.equal(r.nextEvaluationAt, at("2026-12-04T15:00Z"));
  assert.equal(r.disposition,"hold");
  const now = r.nextEvaluationAt!;
  assert.equal(reviewFinding(f,p,{...c,now},[]).disposition,"consider");
  assert.equal(reviewFinding({...f,sourceRevisionCurrent:false},p,{...c,now},[]).reason,"sourceNotCurrent");
  assert.equal(reviewFinding(f,{...p,permitted:false},{...c,now},[]).reason,"permissionNotCurrent");
});
test("deadline earlier than preference selects a private interaction only within permitted hours", () => {
  const deadline = {...f,actionDeadline:at("2026-12-04T14:30Z")};
  assert.equal(reviewFinding(deadline,p,c,[]).nextEvaluationAt,at("2026-12-04T14:00Z"));
  const now = at("2026-12-04T14:00Z");
  assert.equal(reviewFinding(deadline,p,{...c,now},[]).disposition,"consider");
  assert.equal(reviewFinding(deadline,p,{...c,now,interaction:false},[]).disposition,"hold");
  assert.equal(reviewFinding(deadline,p,{...c,now:deadline.actionDeadline},[]).reason,"deadlinePassed");
  assert.equal(reviewFinding(deadline,{...p,quietHours:[{days,startMinute:480,endMinute:540}]},c,[]).reason,"noUsefulContactWindow");
});
test("expiry, current route, audience, restrictions and contact limits cannot be bypassed", () => {
  const now = at("2026-12-04T15:00Z");
  for (const field of ["privateRoute","privateAudience","availabilityConfirmed","restrictionsClear","contactLimitsClear"] as const)
    assert.equal(reviewFinding(f,p,{...c,now,[field]:false},[]).disposition,"hold");
  assert.equal(reviewFinding({...f,expiresAt:now},p,{...c,now},[]).reason,"expired");
  assert.equal(reviewFinding(f,{...p,zoneConfirmed:false},{...c,now},[]).reason,"timeRulesUncertain");
});
test("three comparable days, not repeated evidence; explicit preference wins; timing correction distinct", () => {
  const history = [1,2,3].map(d => ({at:at("2026-12-0"+d+"T15:10Z"),zone:p.zone,session:String(d),permitted:true,kind:"initiated" as const}));
  const input = {...p,preferredHours:null,history};
  assert.equal(learnedPreferenceBasis(input,c.now)[0]?.supportingDays,3);
  assert.deepEqual(learnedHours(input,c.now),[{days:[1,2,3,4,5],startMinute:540,endMinute:600}]);
  assert.deepEqual(learnedHours({...input,history:[history[0]!,history[0]!,history[0]!] },c.now),[]);
  assert.deepEqual(learnedHours({...input,history:history.map(e=>({...e,session:"same"}))},c.now),[]);
  assert.deepEqual(learnedHours({...input,zoneConfirmedSince:c.now},c.now),[]);
  assert.deepEqual(learnedHours({...input,history:history.map(e=>({...e,kind:"presence"}))},c.now),[]);
  assert.deepEqual(learnedHours({...input,history:history.map(e=>({...e,kind:"silence"}))},c.now),[]);
  assert.equal(learnedHours({...input,history:[...history,{...history[0]!,kind:"topicCorrection"}]},c.now).length,1);
  assert.equal(learnedHours({...input,history:[...history,{...history[0]!,kind:"badTiming"}]},c.now).length,0);
  assert.equal(reviewFinding(f,{...input,preferredHours:[{days,startMinute:480,endMinute:540}]},c,[]).nextEvaluationAt,at("2026-12-04T14:00Z"));
  assert.equal(reviewFinding({...f,interest:"declined"},input,c,[]).reason,"relevanceCorrection");
});
test("DST skipped local hour cannot be chosen; repeated hour uses real UTC instants", () => {
  const spring = at("2027-03-14T07:00Z");
  const fall = at("2027-11-07T06:00Z");
  const create = (now:number) => ({...f,earliestUsefulAt:now,actionDeadline:now+5*3600000,expiresAt:now+5*3600000,sourceValidUntil:now+5*3600000});
  const policy = {...p,contactHours:[{days,startMinute:0,endMinute:360}],preferredHours:[{days,startMinute:120,endMinute:180}]};
  assert.equal(reviewFinding(create(spring),policy,{...c,now:spring},[]).reason,"eligiblePrivateInteraction");
  assert.equal(reviewFinding(create(fall),{...policy,preferredHours:[{days,startMinute:60,endMinute:120}]},{...c,now:fall},[]).disposition,"consider");
  assert.equal(reviewFinding(create(fall),{...policy,preferredHours:[{days,startMinute:60,endMinute:120}]},{...c,now:fall+3600000},[]).disposition,"consider");
});
test("canonical identity, not listing; handled revision is suppressed and ambiguous attempt held", () => {
  assert.equal(sameFinding(f,{...f,revision:"2"}),true);
  assert.equal(sameFinding(f,{...f,owner:"other"}),false);
  assert.equal(reviewFinding(f,p,c,[{...f,status:"handled"}]).reason,"alreadyHandled");
  assert.equal(reviewFinding({...f,revision:"2"},p,c,[{...f,status:"ambiguous"}]).reason,"receiptUnresolved");
  assert.equal(reviewFinding({...f,revision:"2"},p,c,[{...f,status:"handled"}]).reason,"alreadyHandled");
  assert.equal(reviewFinding({...f,revision:"2",materialChangeSinceHandled:true},p,c,[{...f,status:"handled"}]).reason,"preferredWindow");
  assert.equal(reviewFinding({...f,area:"uncertain"},p,c,[]).reason,"areaUncertain");
});

test("weekly intersections eliminate empty, fully quiet and disjoint preferred scans", () => {
  const deadline = c.now + 15*86400000;
  const finding = {...f,actionDeadline:deadline,expiresAt:deadline,sourceValidUntil:deadline};
  const window = {days,startMinute:480,endMinute:481};
  const base = {...p,contactHours:[window],quietHours:[],preferredHours:[window]};
  assert.equal(reviewFinding(finding,{...base,contactHours:[]},c,[]).reason,"noUsefulContactWindow");
  assert.equal(reviewFinding(finding,{...base,quietHours:[window]},c,[]).reason,"noUsefulContactWindow");
  assert.equal(reviewFinding(finding,{...base,preferredHours:[{days,startMinute:481,endMinute:482}]},c,[]).nextEvaluationAt,at("2026-12-04T14:00Z"));
  const exact = at("2026-12-04T14:00Z");
  assert.equal(reviewFinding(finding,base,{...c,now:exact+1},[]).nextEvaluationAt,exact+1);
  assert.equal(reviewFinding(finding,base,{...c,now:exact+60000},[]).nextEvaluationAt,exact+86400000);
});

test("one-minute windows on DST gap and fold boundaries, including half-hour and skipped-date shifts", () => {
  const fixture = (zone:string, now:number, startMinute:number, endMinute:number, expected:number, weekday?:number) => {
    const deadline = now+8*86400000;
    const finding = {...f,earliestUsefulAt:now,actionDeadline:deadline,expiresAt:deadline,sourceValidUntil:deadline};
    const window = {days:weekday === undefined ? days : [weekday],startMinute,endMinute};
    const policy = {...p,zone,contactHours:[window],preferredHours:[window]};
    assert.equal(reviewFinding(finding,policy,{...c,now},[]).nextEvaluationAt,expected);
  };
  // Transition exactly 1ms after an hourly probe; no invented missing hour.
  fixture("America/Chicago",at("2027-03-14T06:00Z")-1,180,181,at("2027-03-14T08:00Z"));
  fixture("America/Chicago",at("2027-03-14T07:00Z"),120,121,at("2027-03-15T07:00Z"));
  fixture("America/Chicago",at("2027-11-07T06:20Z"),90,91,at("2027-11-07T06:30Z"));
  fixture("America/Chicago",at("2027-11-07T06:31Z"),90,91,at("2027-11-07T07:30Z"));
  fixture("Australia/Lord_Howe",at("2027-04-03T14:50Z"),105,106,at("2027-04-03T15:15Z"));
  fixture("Pacific/Apia",at("2011-12-29T21:00Z"),0,1,at("2012-01-05T10:00Z"),5);
});

test("bounded current history and receipts refuse incomplete oversized views", () => {
  const evidence = {at:c.now,zone:p.zone,session:"s",permitted:true,kind:"positiveTiming" as const};
  const history = Array(findingReviewBounds.evidence+1).fill(evidence);
  assert.equal(reviewFinding(f,{...p,history},c,[]).reason,"reviewInputBoundExceeded");
  assert.deepEqual(learnedHours({...p,history},c.now),[]);
  const receipts = Array(findingReviewBounds.receipts+1).fill({...f,status:"handled"});
  assert.equal(reviewFinding(f,p,c,receipts).reason,"reviewInputBoundExceeded");
  assert.equal(reviewFinding(f,{...p,contactHours:Array(findingReviewBounds.windows+1).fill(p.contactHours[0])},c,[]).reason,"timeRulesUncertain");
  assert.equal(reviewFinding({...f,materialChangeSinceHandled:true},p,c,[{...f,status:"handled"}]).reason,"alreadyHandled");
});

test("maximal synthetic inputs have deterministic Intl probe ceiling", () => {
  const now = at("2027-03-14T07:00Z");
  const end = now+8*86400000;
  const finding = {...f,earliestUsefulAt:now,actionDeadline:end,expiresAt:end,sourceValidUntil:end};
  const window = {days:[0],startMinute:120,endMinute:121};
  const history = Array.from({length:findingReviewBounds.evidence},(_,i)=>({
    at:at("2027-03-07T08:00Z")-(i%3)*7*86400000,zone:p.zone,session:String(i),permitted:true,kind:"positiveTiming" as const
  }));
  const receipts = Array.from({length:findingReviewBounds.receipts},(_,i)=>({...f,canonicalId:"other-"+i,status:"handled" as const}));
  const policy = {...p,contactHours:Array(findingReviewBounds.windows).fill(window),
    quietHours:Array(findingReviewBounds.windows).fill({days,startMinute:121,endMinute:122}),preferredHours:null,history,learn:true};
  const prototype = Intl.DateTimeFormat.prototype;
  const original = prototype.formatToParts;
  let probes = 0;
  prototype.formatToParts = function(...args) { probes++; return original.apply(this,args); };
  try {
    const r = reviewFinding(finding,policy,{...c,now},receipts);
    assert.equal(r.nextEvaluationAt,at("2027-03-21T07:00Z"));
    assert.ok(probes <= findingReviewBounds.evidence+findingReviewBounds.offsetProbes, String(probes));
    assert.ok(probes >= findingReviewBounds.evidence+160, String(probes));
  } finally { prototype.formatToParts = original; }
});