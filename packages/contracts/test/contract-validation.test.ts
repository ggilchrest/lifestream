import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import test from "node:test";
import { createContractValidator } from "../src/validator.ts";

const expectedSchemaIds = [
  "https://lifestream.dev/contracts/assistant-profile/2.0.0",
  "https://lifestream.dev/contracts/capability-snapshot/2.0.0",
  "https://lifestream.dev/contracts/conversation-delivery/1.0.0",
  "https://lifestream.dev/contracts/conversation-history/1.0.0",
  "https://lifestream.dev/contracts/conversational-vision/1.0.0",
  "https://lifestream.dev/contracts/desktop-activity/1.0.0",
  "https://lifestream.dev/contracts/desktop-session/1.0.0",
  "https://lifestream.dev/contracts/desktop-workspace/1.0.0",
  "https://lifestream.dev/contracts/dreaming/1.0.0",
  "https://lifestream.dev/contracts/effective-subject/1.0.0",
  "https://lifestream.dev/contracts/embodiment-state/1.0.0",
  "https://lifestream.dev/contracts/experiential-learning/1.0.0",
  "https://lifestream.dev/contracts/human-authority-decision/2.0.0",
  "https://lifestream.dev/contracts/human-authority-grant/1.0.0",
  "https://lifestream.dev/contracts/initiative-api/1.0.0",
  "https://lifestream.dev/contracts/initiative-attention-receipt/1.0.0",
  "https://lifestream.dev/contracts/initiative-operation-receipt/1.0.0",
  "https://lifestream.dev/contracts/interaction-trace-event/2.0.0",
  "https://lifestream.dev/contracts/local-game-activity/1.0.0",
  "https://lifestream.dev/contracts/memory-operations/1.0.0",
  "https://lifestream.dev/contracts/memory-record/2.0.0",
  "https://lifestream.dev/contracts/mobile-context-calendar-choices/1.0.0",
  "https://lifestream.dev/contracts/mobile-context-calendar-context/1.0.0",
  "https://lifestream.dev/contracts/mobile-context-calendar-conversation/1.0.0",
  "https://lifestream.dev/contracts/mobile-context-calendar-delivery/1.0.0",
  "https://lifestream.dev/contracts/mobile-context-calendar-policy-owner/1.0.0",
  "https://lifestream.dev/contracts/mobile-context-calendar-selected-delivery/1.0.0",
  "https://lifestream.dev/contracts/mobile-context-calendar-settings-control/1.0.0",
  "https://lifestream.dev/contracts/mobile-context-calendar-source-consent/1.0.0",
  "https://lifestream.dev/contracts/mobile-context-calendar/1.0.0",
  "https://lifestream.dev/contracts/mobile-context-control-settlement/1.0.0",
  "https://lifestream.dev/contracts/mobile-context-control/1.0.0",
  "https://lifestream.dev/contracts/mobile-context-health-source-consent/1.0.0",
  "https://lifestream.dev/contracts/mobile-context-interpretation/1.0.0",
  "https://lifestream.dev/contracts/mobile-context-inventory/1.0.0",
  "https://lifestream.dev/contracts/mobile-context-policy-owner/1.0.0",
  "https://lifestream.dev/contracts/mobile-context/1.0.0",
  "https://lifestream.dev/contracts/personal-understanding/1.0.0",
  "https://lifestream.dev/contracts/prepared-context/1.0.0",
  "https://lifestream.dev/contracts/prepared-context/2.0.0",
  "https://lifestream.dev/contracts/progress-checkpoint/1.0.0",
  "https://lifestream.dev/contracts/protocol-common/1.0.0",
  "https://lifestream.dev/contracts/provider-messages/1.0.0",
  "https://lifestream.dev/contracts/relational-initiative/1.0.0",
  "https://lifestream.dev/contracts/relationship-administration/1.0.0",
  "https://lifestream.dev/contracts/relationship/1.0.0",
  "https://lifestream.dev/contracts/requirement-traceability/1.0.0",
  "https://lifestream.dev/contracts/runtime-api/1.0.0",
  "https://lifestream.dev/contracts/shell-preferences/1.1.0",
  "https://lifestream.dev/contracts/skill/1.0.0",
  "https://lifestream.dev/contracts/understanding-api/1.0.0",
  "https://lifestream.dev/contracts/user-profile/1.0.0",
  "https://lifestream.dev/contracts/visual-input-http/1.0.0"
];

test("compiles every exported schema and rejects unknown schema IDs", () => {
  const validator = createContractValidator();
  assert.deepEqual([...validator.schemaIds()].sort(),expectedSchemaIds);
  assert.equal(validator.validate("unknown", {}).valid, false);
});

test("approved relationship export is byte-bound and retains both prepared-context versions", () => {
  const lock = JSON.parse(readFileSync(new URL("../../../spec-lock.json", import.meta.url), "utf8")) as { additionalExports: Array<{ artifacts: Array<{ publicPath: string; schemaId: string; sha256: string }> }> };
  const validator = createContractValidator();
  const artifacts = lock.additionalExports[0]!.artifacts;
  assert.equal(artifacts.length, 5);
  for (const artifact of artifacts) {
    const bytes = readFileSync(new URL(`../../../${artifact.publicPath}`, import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), artifact.sha256);
    assert.equal(JSON.parse(bytes.toString()).$id, artifact.schemaId);
    assert.ok(validator.schemaIds().includes(artifact.schemaId));
    assert.equal(validator.validate(artifact.schemaId, {}).valid, false);
  }
  assert.ok(validator.schemaIds().includes("https://lifestream.dev/contracts/prepared-context/1.0.0"));
  assert.ok(validator.schemaIds().includes("https://lifestream.dev/contracts/prepared-context/2.0.0"));
});

// Public synthetic inputs; private structural fixtures are not exported.
test("approved extension exports compile and reject forged or unknown request fields", () => {
  const validator = createContractValidator();
  const receipt = JSON.parse(readFileSync(new URL("../../../implementation/evidence/S083-S084-SCHEMA-EXPORT-2.json", import.meta.url), "utf8")) as { artifacts: Array<{ path: string; schemaId: string; sha256: string }> };
  for (const artifact of receipt.artifacts) {
    const bytes = readFileSync(new URL(`../../../${artifact.path}`, import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), artifact.sha256);
    assert.ok(validator.schemaIds().includes(artifact.schemaId));
  }
  for (const api of ["initiative-api", "understanding-api"]) {
    const id = `https://lifestream.dev/contracts/${api}/1.0.0`;
    const request = { schemaVersion: "1.0.0", operation: "inspect" };
    assert.equal(validator.validate(id, request).valid, true);
    for (const extra of [{ authority: true }, { subjectId: "another-user" }, { schemaVersion: "2.0.0" }, { operation: "enableLive" }]) {
      assert.equal(validator.validate(id, { ...request, ...extra }).valid, false);
    }
  }
});

test("shared compiled schemas keep caller results, schema lists and inputs independent", () => {
  const first=createContractValidator(),second=createContractValidator(),id="https://lifestream.dev/contracts/understanding-api/1.0.0";
  const invalid={schemaVersion:"1.0.0",operation:"inspect",privatePayload:"SYNTHETIC_PRIVATE_VALUE"},before=JSON.stringify(invalid);
  const failure=first.validate(id,invalid),saved=structuredClone(failure);
  assert.equal(failure.valid,false);assert.doesNotMatch(JSON.stringify(failure),/SYNTHETIC_PRIVATE_VALUE/);
  assert.equal(second.validate(id,{schemaVersion:"1.0.0",operation:"inspect"}).valid,true);assert.deepEqual(failure,saved);assert.equal(JSON.stringify(invalid),before);
  failure.errors[0]!.message="caller mutation";assert.notEqual(second.validate(id,invalid).errors[0]!.message,"caller mutation");
  const ids=first.schemaIds();ids.splice(0);assert.deepEqual([...second.schemaIds()].sort(),expectedSchemaIds);
  first.validate=()=>({valid:true,errors:[]});assert.equal(second.validate('unknown',{}).valid,false);
});


test('experiential schema is exactly exported and rejects authority, unknown variants and over-bound learning',()=>{
 const lock=JSON.parse(readFileSync(new URL('../../../spec-lock.json',import.meta.url),'utf8')),entry=lock.additionalExports.find((x:{slice:string})=>x.slice==='LS-S086');assert.equal(entry.artifacts.length,1);const artifact=entry.artifacts[0],bytes=readFileSync(new URL('../../../'+artifact.publicPath,import.meta.url));assert.equal(createHash('sha256').update(bytes).digest('hex'),artifact.sha256);
 const v=createContractValidator(),id=artifact.schemaId,reset={schemaVersion:'1.0.0',operation:'reset',expectedRevision:0};assert.equal(v.validate(id,reset).valid,true);for(const change of [{authority:true},{operation:'train'},{expectedRevision:-1},{schemaVersion:'2.0.0'}])assert.equal(v.validate(id,{...reset,...change}).valid,false);
 const change={dimension:'attentionGardening',delta:.05,episodeRefs:['episode-a','episode-b'],confidence:.8,reason:'Synthetic independent outcomes'};assert.equal(v.validate(id+'#/$defs/ChangeProposal',change).valid,true);for(const patch of [{delta:.05001},{dimension:'protectedTraitAversion'},{unreviewedCoreChange:true}])assert.equal(v.validate(id+'#/$defs/ChangeProposal',{...change,...patch}).valid,false);
});

// Exact approval covers schemas only. These tests author synthetic public inputs locally.
test('historical Phase 16 and reviewed selected game export retain exact bytes and compile every definition',()=>{
 const lock=JSON.parse(readFileSync(new URL('../../../spec-lock.json',import.meta.url),'utf8'));
 const entry=lock.additionalExports.find((e:any)=>e.artifacts?.some((a:any)=>a.schemaId==='https://lifestream.dev/contracts/conversational-vision/1.0.0'));
 assert.equal(entry.artifacts.length,2);const v=createContractValidator();let count=0;
 for(const a of entry.artifacts){const bytes=readFileSync(new URL('../../../'+a.publicPath,import.meta.url)),schema=JSON.parse(bytes.toString());const expected=a.schemaId==='https://lifestream.dev/contracts/local-game-activity/1.0.0'?'7f8b3419c1b674991f4f7dcdfacf70f061e80c7107a5b73c3f39bf9f2badc490':a.sha256;assert.equal(createHash('sha256').update(bytes).digest('hex'),expected);assert.ok(v.schemaIds().includes(a.schemaId));for(const name of Object.keys(schema.$defs)){assert.equal(v.validate(a.schemaId+'#/$defs/'+name,{}).errors.some(e=>e.keyword==='schema'),false);count++;}}
 assert.equal(count,64);
});
