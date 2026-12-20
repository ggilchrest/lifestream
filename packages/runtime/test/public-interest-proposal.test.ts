import assert from "node:assert/strict";
import { test } from "node:test";
import { selectPublicInterestProposal, type ProposalInput, type ProjectionRef, type InterestProjection, type TrustedProposalMetadata, type MaterialRepeat } from "../src/understanding/public-interest-proposal.ts";

const hour = 3600000;
const now = 24 * hour;
const ref = (n: number, revision = 1): ProjectionRef => ({id: `00000000-0000-4000-8000-${String(n).padStart(12,"0")}`, revision, validUntil: now + hour});
const interest = (subject: InterestProjection["subject"], n = 2): InterestProjection => ({...ref(n), subject, basis: "explicit", relevance: 0.9});
const fixture = (): ProposalInput => ({now, policy: {mode: "openEnded", current: true, publicEnabled: true, sourceAllowed: true, scope: ref(1), area: ref(3), allowedDomains: ["music"], excludedTopics: [], corrections: []},
  interests: [interest("orchestralMusic")], jobsUsed: 0, jobsLimit: 8, concurrent: 0, foreground: false, requestLimit: 4, requestCost: 2, explorationEnabled: true,
  coverage: {music: 0, culture: 0, food: 0}, attempts: []});

test("cold local proposal uses current public music interest and separate coarse area reference, no event or watch", () => {
  const i = fixture();
  const result = selectPublicInterestProposal(i);
  assert.equal(result.status, "proposalOnly");
  if (result.status !== "proposalOnly") return;
  assert.equal(result.format, "performance");
  assert.match(result.question, /public performances.*orchestral music/);
  assert.deepEqual(result.area, ref(3));
  assert.deepEqual(result.evidence, ref(2));
  assert.equal(result.maxRequests, 2);
  assert.equal(result.nextEligibleAt, now + 6 * hour);
  assert.equal(result.purpose, "publicInterestExploration");
});

test("format correction leaves underlying subject eligible; exploration rotates to a related benign domain", () => {
  const i = fixture();
  i.policy.allowedDomains = ["food", "culture"];
  i.interests = [interest("gameCulture", 4), interest("japaneseCulture", 5)];
  i.coverage = {music: 0, culture: 3, food: 0};
  i.policy.corrections = [{...ref(6), subject: "gameCulture", format: "fanfiction"}];
  const selected = selectPublicInterestProposal(i);
  assert.equal(selected.status, "proposalOnly");
  if (selected.status !== "proposalOnly") return;
  assert.equal(selected.format, "restaurant");
  assert.equal(selected.domain, "food");
  assert.equal(selected.subject, "japaneseCulture");
  assert.equal(selected.reason, "rotated");
  i.explorationEnabled = false;
  const familiar = selectPublicInterestProposal(i);
  assert.equal(familiar.status, "proposalOnly");
  if (familiar.status === "proposalOnly") assert.equal(familiar.domain, "culture");
  i.explorationEnabled = true;
  i.interests = [interest("gameCulture",4)];
  const game = selectPublicInterestProposal(i);
  assert.equal(game.status, "proposalOnly");
  if (game.status === "proposalOnly") assert.notEqual(game.format,"fanfiction");
  i.policy.corrections = [{...ref(6), subject: "gameCulture", format: "all"}];
  assert.deepEqual(selectPublicInterestProposal(i), {status: "noWork", reason: "noViableCandidate"});
});

test("tentative reaction remains tentative, withdrawal does not erase explicit correction and silence adds no evidence", () => {
  const i = fixture();
  i.interests = [{...interest("orchestralMusic"), basis: "tentativeReaction"}];
  i.policy.corrections = [{...ref(6), subject: "orchestralMusic", format: "performance"}];
  const r = selectPublicInterestProposal(i);
  assert.equal(r.status, "proposalOnly");
  if (r.status === "proposalOnly") {assert.equal(r.basis,"tentativeReaction");assert.equal(r.format,"recording");}
  i.interests = [];
  assert.deepEqual(selectPublicInterestProposal(i), {status:"noWork",reason:"noViableCandidate"});
  i.interests = [{...interest("orchestralMusic"), basis: "silence" as never}];
  assert.equal(selectPublicInterestProposal(i).status,"noWork");
  i.interests = [interest("orchestralMusic")];
  const explicit = selectPublicInterestProposal(i);
  assert.equal(explicit.status,"proposalOnly");
  if (explicit.status === "proposalOnly") assert.equal(explicit.format,"recording");
});

test("no arbitrary labels, coordinates, account or message text; no area use unless current", () => {
  const i = fixture();
  i.interests = [{...interest("gameMusic"), subject:"private client message" as never}, {...interest("gameMusic"),id:"private-account"}];
  assert.equal(selectPublicInterestProposal(i).status,"noWork");
  i.interests = [interest("gameMusic")];
  i.policy.area = {...ref(3),id:"12.345, 45.678"};
  assert.equal(selectPublicInterestProposal(i).status,"noWork");
  delete i.policy.area;
  const r = selectPublicInterestProposal(i);
  assert.equal(r.status,"proposalOnly");
  if (r.status === "proposalOnly") {assert.equal(r.format,"recording");assert.equal(r.area,undefined);}
});

test("repeat and backoff fence the same question even with reaction churn; explicit changed evidence may reopen later", () => {
  const i = fixture();
  i.policy.corrections = [{...ref(6),subject:"all",format:"recording"}];
  i.attempts = [{subject:"orchestralMusic",format:"performance",areaId:ref(3).id,evidenceId:ref(2).id,evidenceRevision:1,attemptedAt:now-7*hour,nextEligibleAt:now-hour,outcome:"empty"}];
  i.interests = [{...interest("orchestralMusic"),revision:2}];
  assert.equal(selectPublicInterestProposal(i).status,"noWork");
  i.attempts = [{...i.attempts[0]!,attemptedAt:now-13*hour}];
  const r = selectPublicInterestProposal(i);
  assert.equal(r.status,"proposalOnly");
  if (r.status === "proposalOnly") assert.equal(r.reason,"evidenceChanged");
  i.interests = [{...i.interests[0]!,basis:"tentativeReaction"}];
  assert.equal(selectPublicInterestProposal(i).status,"noWork");
});

test("old modes are delegated unchanged, scope, currentness and independent source policy fail closed", () => {
  for(const mode of ["providedOnly","approvedTopics"] as const) {
    const i = fixture(); i.policy.mode = mode;
    assert.deepEqual(selectPublicInterestProposal(i),{status:"noWork",reason:"legacyMode"});
  }
  for(const bit of ["publicEnabled","current","sourceAllowed"] as const) {
    const i = fixture(); i.policy[bit] = false;
    assert.deepEqual(selectPublicInterestProposal(i),{status:"noWork",reason:"scopeUnavailable"});
  }
  const i = fixture(); i.interests = [{...interest("gameMusic"),validUntil:now}];
  assert.equal(selectPublicInterestProposal(i).status,"noWork");
});

test("daily and concurrent caps, configured cost ceiling, foreground priority and no quota to spend", () => {
  for(const change of [{jobsUsed:8,jobsLimit:99},{jobsUsed:2,jobsLimit:2},{concurrent:1},{requestCost:5,requestLimit:99},{requestCost:3,requestLimit:2},{foreground:true}]) {
    assert.deepEqual(selectPublicInterestProposal({...fixture(),...change}),{status:"noWork",reason:"budgetOrPriority"});
  }
  assert.equal(selectPublicInterestProposal({...fixture(),interests:[]}).status,"noWork");
});

const catalogFixture = () => {
  const i = fixture();
  const subject = `catalog:${ref(11).id}` as const;
  i.policy.allowedDomains = ["culture", "food"];
  i.interests = [{...interest(subject), subjectRevision: 2}];
  const trusted: TrustedProposalMetadata = {scope:ref(1), repeatReasons:[], catalog:[{...ref(11,2), provenance:"reviewedPublicCatalog", classification:"nonPersonalPublicTopic", label:"coastal cooking traditions", review:ref(12), formats:[{domain:"culture",format:"exhibition",related:false},{domain:"food",format:"restaurant",related:true}]}]};
  return {i, trusted, subject};
};

test("reviewed host catalog adds an opaque new public topic, not a watch, with bounded formats and area", () => {
  const {i,trusted,subject} = catalogFixture();
  assert.equal(selectPublicInterestProposal(i).status,"noWork");
  i.coverage = {music:0,culture:3,food:0};
  const r = selectPublicInterestProposal(i,trusted);
  assert.equal(r.status,"proposalOnly");
  if (r.status !== "proposalOnly") return;
  assert.equal(r.subject,subject); assert.equal(r.format,"restaurant");
  assert.match(r.question,/coastal cooking traditions/); assert.deepEqual(r.catalogSubject,ref(11,2));
  assert.deepEqual(r.catalogReview,ref(12)); assert.deepEqual(r.area,ref(3));
  i.policy.corrections = [{...ref(13),subject,format:"restaurant"}];
  const alternative = selectPublicInterestProposal(i,trusted);
  assert.equal(alternative.status,"proposalOnly");
  if (alternative.status === "proposalOnly") assert.equal(alternative.format,"exhibition");
  i.policy.excludedTopics = [subject];
  assert.equal(selectPublicInterestProposal(i,trusted).status,"noWork");
});

test("catalog fails closed on unsupported provenance, revisions, expiry, nonpublic shape, scope and bounds", () => {
  const {i,trusted} = catalogFixture();
  const c = trusted.catalog[0]!;
  for (const change of [{provenance:"model" as never},{classification:"private" as never},{label:"https://example.invalid"},{label:"name@example.invalid"},{label:"12.3, 45.6"},{label:"a".repeat(65)},{validUntil:now},{review:{...c.review,validUntil:now}},{revision:3},{formats:[{domain:"food",format:"exhibition",related:false}] as typeof c.formats}]) {
    assert.equal(selectPublicInterestProposal(i,{...trusted,catalog:[{...c,...change}]}).status,"noWork");
  }
  for (const metadata of [{...trusted,scope:ref(99)},{...trusted,scope:ref(1,2)},{...trusted,catalog:[c,c]},{...trusted,catalog:Array(33).fill(c)}]) assert.equal(selectPublicInterestProposal(i,metadata).status,"noWork");
  i.policy.allowedDomains=["food"]; delete i.policy.area;
  assert.equal(selectPublicInterestProposal(i,trusted).status,"noWork");
  i.policy.area=ref(3); i.interests=[{...i.interests[0]!,basis:"tentativeReaction"}];
  const r=selectPublicInterestProposal(i,trusted);
  assert.equal(r.status,"proposalOnly"); if(r.status==="proposalOnly") assert.equal(r.basis,"tentativeReaction");
  i.interests=[]; assert.equal(selectPublicInterestProposal(i,trusted).status,"noWork");
});

test("a second generic catalog subject uses only the reviewed benign format and retains budget and old mode fences", () => {
  const i=fixture(); const subject=`catalog:${ref(31).id}` as const;
  i.interests=[{...interest(subject),subjectRevision:1}]; delete i.policy.area;
  const trusted:TrustedProposalMetadata={scope:ref(1),repeatReasons:[],catalog:[{...ref(31),provenance:"reviewedPublicCatalog",classification:"nonPersonalPublicTopic",label:"woodwind instrument traditions",review:ref(32),formats:[{domain:"music",format:"recording",related:false}]}]};
  const r=selectPublicInterestProposal(i,trusted);
  assert.equal(r.status,"proposalOnly"); if(r.status==="proposalOnly") {assert.equal(r.format,"recording");assert.match(r.question,/woodwind instrument traditions/);assert.equal(r.area,undefined);}
  assert.equal(selectPublicInterestProposal({...i,jobsUsed:8},trusted).status,"noWork");
  for(const mode of ["providedOnly","approvedTopics"] as const) assert.deepEqual(selectPublicInterestProposal({...i,policy:{...i.policy,mode}},trusted),{status:"noWork",reason:"legacyMode"});
});

const repeatFixture = (kind: MaterialRepeat["kind"]) => {
  const i=fixture();
  i.policy.corrections=[{...ref(6),subject:"all",format:"recording"}];
  i.attempts=[{subject:"orchestralMusic",format:"performance",areaId:ref(3).id,areaRevision:1,evidenceId:ref(2).id,evidenceRevision:1,attemptedAt:now-13*hour,nextEligibleAt:now-hour,outcome:"covered",materialBaseline:{kind,id:ref(20).id,revision:1}}];
  const base={provenance:"trustedPublicMetadata" as const,subject:"orchestralMusic" as const,format:"performance" as const,areaId:ref(3).id,areaRevision:1,priorAttemptAt:now-13*hour,evidence:ref(20,2),observedAt:now-hour,savedFindingDue:false};
  const reason:MaterialRepeat=kind==="coverageStale"?{...base,kind,staleSince:now-hour}:kind==="windowApproaching"?{...base,kind,windowAt:now+hour}:{...base,kind};
  const trusted:TrustedProposalMetadata={scope:ref(1),catalog:[],repeatReasons:[reason]};
  return {i,trusted,reason};
};

test("current material announcement, stale coverage and approaching window can reopen exact prior question after backoff", () => {
  for(const kind of ["announcementChanged","coverageStale","windowApproaching"] as const){
    const {i,trusted,reason}=repeatFixture(kind);
    assert.equal(selectPublicInterestProposal(i).status,"noWork");
    const result=selectPublicInterestProposal(i,trusted);
    assert.equal(result.status,"proposalOnly");
    if(result.status==="proposalOnly"){assert.equal(result.reason,kind);assert.deepEqual(result.materialEvidence,reason.evidence);}
    i.attempts=[{...i.attempts[0]!,nextEligibleAt:now+hour}];
    assert.equal(selectPublicInterestProposal(i,trusted).status,"noWork");
  }
});

test("material repeat rejects unrelated, expired, stale, changed-reaction and failed-attempt metadata; saved finding due stays with host", () => {
  const {i,trusted,reason}=repeatFixture("announcementChanged");
  for(const change of [{provenance:"model" as never},{subject:"gameMusic" as const},{subjectRevision:2},{format:"recording" as const},{areaId:ref(99).id},{areaRevision:2},{priorAttemptAt:now-14*hour},{evidence:ref(99,2)},{evidence:ref(20,1)},{evidence:{...ref(20,2),validUntil:now}},{observedAt:now+hour},{observedAt:now-14*hour},{savedFindingDue:true}]) {
    assert.equal(selectPublicInterestProposal(i,{...trusted,repeatReasons:[{...reason,...change}]}).status,"noWork");
  }
  assert.equal(selectPublicInterestProposal(i,{...trusted,repeatReasons:Array(65).fill(reason)}).status,"noWork");
  i.policy.area=ref(3,2); assert.equal(selectPublicInterestProposal(i,trusted).status,"noWork"); i.policy.area=ref(3);
  i.interests=[{...i.interests[0]!,revision:2,basis:"tentativeReaction"}];
  assert.equal(selectPublicInterestProposal(i).status,"noWork");
  i.attempts=[{...i.attempts[0]!,outcome:"incomplete"}];
  assert.equal(selectPublicInterestProposal(i,trusted).status,"noWork");
  i.attempts=[{...i.attempts[0]!,outcome:"covered"}];
  i.interests=[{...i.interests[0]!,basis:"explicit"}];
  assert.equal(selectPublicInterestProposal(i,{...trusted,repeatReasons:[{...reason,savedFindingDue:true}]}).status,"noWork");
  const stale=repeatFixture("coverageStale");
  assert.equal(selectPublicInterestProposal(stale.i,{...stale.trusted,repeatReasons:[{...stale.reason,kind:"coverageStale",staleSince:now-14*hour}]}).status,"noWork");
  const window=repeatFixture("windowApproaching");
  for(const windowAt of [now,now+8*24*hour]) assert.equal(selectPublicInterestProposal(window.i,{...window.trusted,repeatReasons:[{...window.reason,kind:"windowApproaching",windowAt}]}).status,"noWork");
});
