import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createLifestreamServer } from "../src/index.ts";
import { loadConfig } from "../src/config/loader.ts";
import { ProviderRegistry } from "../src/composition/providers.ts";
import { extensionSettings } from "../../../tests/fixtures/extension-settings.ts";

const config = (root: string) => loadConfig({ defaults: { profile: "test", providers: { inference: "fixture", memory: "fixture", stt: "fixture", tts: "fixture", world: "fixture", capability: "fixture", renderer: "fixture", clock: "fixture" }, storage: { databasePath: join(root, "data", "state.sqlite"), artifactDirectory: join(root, "artifacts") }, authority: { provider: "fixture", authentication: "fixture" }, secretRefs: {} }, profile: {}, environment: {}, cli: {} });

test('readiness refreshes after a provider outage and recovery; liveness does not probe', async t => {
  const root = await mkdtemp(join(tmpdir(), 'lifestream-fresh-health-'));
  t.after(() => rm(root, {recursive:true, force:true}));
  let available = true, calls = 0;
  t.mock.method(ProviderRegistry.prototype, 'probe', async function(this: ProviderRegistry) {
    calls++;
    this.providers.inference = {...this.providers.inference, required:true, status:available?'healthy':'unavailable'};
  });
  const app = createLifestreamServer({config:config(root)}); await app.start(); t.after(() => app.shutdown());
  const base = `http://127.0.0.1:${app.address().port}`;
  available = false;
  const before = calls; assert.equal((await fetch(`${base}/health/live`)).status, 200); assert.equal(calls, before);
  const down = await fetch(`${base}/health`); assert.equal(down.status, 503); assert.equal((await down.json() as any).providers.inference.status, 'unavailable');
  available = true;
  const up = await fetch(`${base}/health/ready`); assert.equal(up.status, 200); assert.equal((await up.json() as any).status, 'ready');
});

test("relationship configuration reset and rollback create reviewable drafts", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-relationship-reset-")); t.after(async () => rm(root, { recursive: true, force: true }));
  const app = createLifestreamServer({ config: config(root) }); await app.start(); t.after(() => app.shutdown()); const base = `http://127.0.0.1:${app.address().port}`; const auth = { "content-type": "application/json", "x-lifestream-fixture-session": "relationship-reset", "x-lifestream-fixture-principal": "human", origin: base };
  const created = await (await fetch(`${base}/api/admin/v1/assistants`, { method: "POST", headers: auth, body: JSON.stringify({ displayName: "Reset Fixture" }) })).json() as { assistantId: string };
  const relationship = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/relationships`, { method: "POST", headers: auth, body: JSON.stringify({ userId: "human" }) })).json() as { relationship: { relationshipId: string } };
  const path = `${base}/api/admin/v1/assistants/${created.assistantId}/relationships/${relationship.relationship.relationshipId}`;
  const first = await (await fetch(`${path}/configurations`, { method: "POST", headers: auth, body: JSON.stringify({ preset: "balanced", idempotencyKey: "config-create-1" }) })).json() as { configuration: { configurationId: string; revision: number } };
  await fetch(`${path}/configurations/${first.configuration.configurationId}/activate`, { method: "POST", headers: auth, body: JSON.stringify({ expectedRevision: first.configuration.revision, idempotencyKey: "config-activate-1" }) });
  const second = await (await fetch(`${path}/configurations`, { method: "POST", headers: auth, body: JSON.stringify({ preset: "coaching", idempotencyKey: "config-create-2" }) })).json() as { configuration: { configurationId: string; revision: number } };
  await fetch(`${path}/configurations/${second.configuration.configurationId}/activate`, { method: "POST", headers: auth, body: JSON.stringify({ expectedRevision: second.configuration.revision, idempotencyKey: "config-activate-2" }) });
  const rollback = await fetch(`${path}/configurations/${first.configuration.configurationId}/rollback`, { method: "POST", headers: auth, body: JSON.stringify({ expectedRevision: first.configuration.revision, idempotencyKey: "config-rollback-1" }) }); assert.equal(rollback.status, 201); const rollbackBody = await rollback.json() as { rollbackOf: string; previewOnly: boolean; configuration: { status: string; preset: string } }; assert.equal(rollbackBody.rollbackOf, first.configuration.configurationId); assert.equal(rollbackBody.previewOnly, true); assert.equal(rollbackBody.configuration.status, "draft"); assert.equal(rollbackBody.configuration.preset, "balanced");
  const reset = await fetch(`${path}/configurations`, { method: "POST", headers: auth, body: JSON.stringify({ action: "reset", idempotencyKey: "config-reset-1" }) }); assert.equal(reset.status, 201); const resetBody = await reset.json() as { resetTo: string; configuration: { status: string; preset: string } }; assert.equal(resetBody.resetTo, "balanced-v1"); assert.equal(resetBody.configuration.status, "draft"); assert.equal(resetBody.configuration.preset, "balanced");
});

test("relationship configuration and effective-context inspection stay scoped and revision checked", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-relationship-config-")); t.after(async () => rm(root, { recursive: true, force: true }));
  const app = createLifestreamServer({ config: config(root) }); await app.start(); t.after(() => app.shutdown()); const base = `http://127.0.0.1:${app.address().port}`; const auth = { "content-type": "application/json", "x-lifestream-fixture-session": "relationship-config", "x-lifestream-fixture-principal": "human", origin: base };
  const created = await (await fetch(`${base}/api/admin/v1/assistants`, { method: "POST", headers: auth, body: JSON.stringify({ displayName: "Configuration Fixture" }) })).json() as { assistantId: string };
  const relationship = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/relationships`, { method: "POST", headers: auth, body: JSON.stringify({ userId: "human" }) })).json() as { relationship: { relationshipId: string } };
  const path = `${base}/api/admin/v1/assistants/${created.assistantId}/relationships/${relationship.relationship.relationshipId}`;
  const draftResponse = await fetch(`${path}/configurations`, { method: "POST", headers: auth, body: JSON.stringify({ preset: "concise", controls: { verbosity: 0.15 }, idempotencyKey: "config-inspect-create-1" }) }); assert.equal(draftResponse.status, 201); const draft = await draftResponse.json() as { configuration: { configurationId: string; revision: number; status: string; controls: Record<string, number> } }; assert.equal(draft.configuration.status, "draft"); assert.equal(draft.configuration.controls.verbosity, 0.15);
  const draftReplay = await fetch(`${path}/configurations`, { method: "POST", headers: auth, body: JSON.stringify({ preset: "coaching", idempotencyKey: "config-inspect-create-1" }) }); assert.equal(draftReplay.status, 201); assert.equal((await draftReplay.json() as { configuration: { configurationId: string } }).configuration.configurationId, draft.configuration.configurationId);
  const inspector = await (await fetch(`${path}/effective-context`, { headers: auth })).json() as { activeConfiguration: unknown; limitations: string[] }; assert.equal(inspector.activeConfiguration, null); assert.ok(inspector.limitations.some((item) => item.includes("not causal proof")));
  assert.equal((await fetch(`${path}/configurations/${draft.configuration.configurationId}/activate`, { method: "POST", headers: auth, body: JSON.stringify({ expectedRevision: draft.configuration.revision - 1, idempotencyKey: "config-inspect-activate-stale" }) })).status, 409);
  assert.equal((await fetch(`${path}/configurations/${draft.configuration.configurationId}/activate`, { method: "POST", headers: auth, body: JSON.stringify({ expectedRevision: draft.configuration.revision, idempotencyKey: "config-inspect-activate-1" }) })).status, 200);
  assert.equal((await fetch(`${path}/configurations/${draft.configuration.configurationId}/activate`, { method: "POST", headers: auth, body: JSON.stringify({ expectedRevision: draft.configuration.revision - 1, idempotencyKey: "config-inspect-activate-1" }) })).status, 200);
  const active = await (await fetch(`${path}/effective-context`, { headers: auth })).json() as { activeConfiguration: { preset: string } }; assert.equal(active.activeConfiguration.preset, "concise");
});

test("fixture package exposes distinct health states, UI, and authenticated authority", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-server-"));
  t.after(async () => rm(root, { recursive: true, force: true }));
  const app = createLifestreamServer({ config: config(root) });
  await app.start();
  t.after(() => app.shutdown());
  const base = `http://127.0.0.1:${app.address().port}`;
  assert.equal((await fetch(`${base}/health/live`)).status, 200);
  assert.equal((await fetch(`${base}/health/ready`)).status, 200);
  const health = await (await fetch(`${base}/health/ready`)).json() as { migrations: { ids: number[]; expectedIds: number[] }; providers: Record<string, { implementation: string; fixture: boolean }> };
  assert.deepEqual(health.migrations.ids, [1, 2, 3, 4, 5, 6, 7, 8, 9, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 57, 58, 59, 60, 61, 62, 63, 64, 65, 66,67,68,69,70,71,72,73,74,75,76,77,91,92,94,95]);
  assert.deepEqual(health.migrations.expectedIds, health.migrations.ids);
  assert.equal(health.providers.inference.implementation, "@lifestream/providers-fixture");
  assert.equal(health.providers.inference.fixture, true);
  assert.equal((await fetch(`${base}/api/runtime/v1/profile`)).status, 200);
  const conversation = await fetch(`${base}/control/conversation.html`);
  assert.equal(conversation.status, 200);
  assert.equal(conversation.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal((await fetch(`${base}/api/authority/v1/requests`, { method: "POST", body: "{}" })).status, 401);
  assert.equal((await fetch(`${base}/api/runtime/v1/tts`, { method: "POST", body: "{}" })).status, 401);
  assert.equal((await fetch(`${base}/api/runtime/v1/stt`, { method: "POST", body: "{}" })).status, 401);
  assert.equal((await fetch(`${base}/api/authority/v1/requests`, { method: "POST", headers: { "x-lifestream-fixture-session": "s1", "x-lifestream-fixture-principal": "human", origin: base }, body: "{}" })).status, 202);
});

test("fixture Assistant administration persists revisions and requires authority", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-admin-"));
  t.after(async () => rm(root, { recursive: true, force: true }));
  const app = createLifestreamServer({ config: config(root) }); await app.start(); t.after(() => app.shutdown());
  const base = `http://127.0.0.1:${app.address().port}`; const auth = { "content-type": "application/json", "x-lifestream-fixture-session": "s1", "x-lifestream-fixture-principal": "human", origin: base };
  assert.equal((await fetch(`${base}/api/admin/v1/assistants`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })).status, 401);
  const createdResponse = await fetch(`${base}/api/admin/v1/assistants`, { method: "POST", headers: auth, body: JSON.stringify({ displayName: "Example Assistant" }) }); assert.equal(createdResponse.status, 201);
  const created = await createdResponse.json() as { assistantId: string; profile: { profileId: string } };
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/activate`, { method: "POST", headers: auth, body: JSON.stringify({ profileId: created.profile.profileId, expectedActiveRevision: null }) })).status, 200);
  const revisionResponse = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/revisions`, { method: "POST", headers: auth, body: JSON.stringify({ displayName: "Updated Assistant", adaptivePersonaPolicy: { dimensions: [{ key: "warmth", valueType: "number", minimum: 0, maximum: 1, maxDeltaPerDreamingRun: 0.1, sensitive: false, activation: "automatic" }] } }) }); assert.equal(revisionResponse.status, 201);
  const revision = await revisionResponse.json() as { profile: { profileId: string; revision: number; corePersona: { canonicalName: string; values: string[]; prohibitions: string[] } } }; assert.equal(revision.profile.revision, 2); assert.equal(revision.profile.corePersona.canonicalName, "Updated Assistant"); assert.ok(revision.profile.corePersona.values.length > 0); assert.ok(revision.profile.corePersona.prohibitions.length > 0);
  const activatedResponse = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/activate`, { method: "POST", headers: auth, body: JSON.stringify({ profileId: revision.profile.profileId, expectedActiveRevision: 1 }) }); assert.equal(activatedResponse.status, 200);
  const afterActivation = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}`, { headers: auth })).json() as { profiles: { profileId: string; status: string }[] }; assert.equal(afterActivation.profiles.find((profile) => profile.profileId === created.profile.profileId)?.status, "superseded");
  const exported = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/export`, { headers: auth })).json() as { dataScope: string; assistantId: string; profiles: unknown[] }; assert.equal(exported.dataScope, "assistant-profiles"); assert.equal(exported.assistantId, created.assistantId); assert.equal(exported.profiles.length, 2);
  const importedPreview = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/import`, { method: "POST", headers: auth, body: JSON.stringify({ schemaVersion: "1.0.0", dataScope: "assistant-profiles", assistantId: created.assistantId, expectedRevision: 2, profile: { displayName: "Imported preview", corePersona: { identityStatement: "A reviewed imported definition." } } }) }); assert.equal(importedPreview.status, 200); const importedPreviewBody = await importedPreview.json() as { previewOnly: boolean; imported: boolean; draft: { displayName: string }; changedFields: string[] }; assert.equal(importedPreviewBody.previewOnly, true); assert.equal(importedPreviewBody.imported, true); assert.equal(importedPreviewBody.draft.displayName, "Imported preview"); assert.ok(importedPreviewBody.changedFields.includes("displayName"));
  const exportedProfilePreview = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/import`, { method: "POST", headers: auth, body: JSON.stringify({ schemaVersion: "1.0.0", dataScope: "assistant-profiles", assistantId: created.assistantId, expectedRevision: 2, profile: exported.profiles[1] }) }); assert.equal(exportedProfilePreview.status, 200);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/import`, { method: "POST", headers: auth, body: JSON.stringify({ schemaVersion: "1.0.0", dataScope: "assistant-profiles", assistantId: created.assistantId, expectedRevision: 1, profile: { displayName: "Stale import" } }) })).status, 409);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/import`, { method: "POST", headers: auth, body: JSON.stringify({ schemaVersion: "1.0.0", dataScope: "assistant-profiles", assistantId: created.assistantId, profile: { apiKey: "not-accepted" } }) })).status, 422);
  const preview = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/preview`, { method: "POST", headers: auth, body: JSON.stringify({ displayName: "Preview only", expectedRevision: 2 }) }); assert.equal(preview.status, 200);
  const previewBody = await preview.json() as { previewOnly: boolean; draft: { displayName: string }; changedFields: string[] }; assert.equal(previewBody.previewOnly, true); assert.equal(previewBody.draft.displayName, "Preview only"); assert.ok(previewBody.changedFields.includes("displayName"));
  const unchanged = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}`, { headers: auth })).json() as { profiles: unknown[] }; assert.equal(unchanged.profiles.length, 2, "preview must not persist a revision");
  const previewMemories = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories`, { headers: auth })).json() as { memories: unknown[] }; assert.deepEqual(previewMemories.memories, [], "preview must not mutate conversational memory");
  const memoryResponse = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories`, { method: "POST", headers: auth, body: JSON.stringify({ content: "Prefers concise answers" }) }); assert.equal(memoryResponse.status, 201);
  const memoryBody = await memoryResponse.json() as { memory: { id: string; assistantId: string; content: string; lifecycle: { status: string; revision: number }; provenance: { actor: string } } }; assert.equal(memoryBody.memory.assistantId, created.assistantId); assert.equal(memoryBody.memory.lifecycle.status, "candidate"); assert.equal(memoryBody.memory.provenance.actor, "human");
  const transitionResponse = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/${memoryBody.memory.id}/lifecycle`, { method: "POST", headers: auth, body: JSON.stringify({ status: "active", expectedRevision: 1, reason: "Human reviewed" }) }); assert.equal(transitionResponse.status, 200);
  const transitioned = await transitionResponse.json() as { memory: { lifecycle: { status: string; revision: number } }; historyAppended: boolean }; assert.equal(transitioned.memory.lifecycle.status, "active"); assert.equal(transitioned.memory.lifecycle.revision, 2); assert.equal(transitioned.historyAppended, true);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/${memoryBody.memory.id}/lifecycle`, { method: "POST", headers: auth, body: JSON.stringify({ status: "candidate", expectedRevision: 2 }) })).status, 409);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/${memoryBody.memory.id}/lifecycle`, { method: "POST", headers: auth, body: JSON.stringify({ status: "contradicted", expectedRevision: 1 }) })).status, 409);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/${memoryBody.memory.id}/lifecycle`, { method: "POST", headers: auth, body: JSON.stringify({ status: "contradicted", expectedRevision: "1" }) })).status, 422);
  const history = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/${memoryBody.memory.id}/history`, { headers: auth })).json() as { history: { revision: number; eventType: string }[] }; assert.deepEqual(history.history.map((event) => [event.revision, event.eventType]), [[1, "created"], [2, "lifecycleChanged"]]);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/unknown-memory/history`, { headers: auth })).status, 404);
  const correction = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/${memoryBody.memory.id}/correction`, { method: "POST", headers: auth, body: JSON.stringify({ content: "Prefers short answers" }) }); assert.equal(correction.status, 202); const correctionBody = await correction.json() as { applied: boolean; reviewRequired: boolean; event: { revision: number; eventType: string } }; assert.equal(correctionBody.applied, false); assert.equal(correctionBody.reviewRequired, true); assert.deepEqual([correctionBody.event.revision, correctionBody.event.eventType], [3, "correctionProposed"]);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/${memoryBody.memory.id}/correction`, { method: "POST", headers: auth, body: JSON.stringify({ content: "Prefers concise answers" }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/${memoryBody.memory.id}/lifecycle`, { method: "POST", headers: auth, body: JSON.stringify({ status: "contradicted", expectedRevision: 2 }) })).status, 200);
  const postCorrectionHistory = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/${memoryBody.memory.id}/history`, { headers: auth })).json() as { history: { revision: number; eventType: string }[] }; assert.deepEqual(postCorrectionHistory.history.map((event) => [event.revision, event.eventType]), [[1, "created"], [2, "lifecycleChanged"], [3, "correctionProposed"], [4, "lifecycleChanged"]]);
  const unchangedMemory = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories`, { headers: auth })).json() as { memories: { content: string }[] }; assert.equal(unchangedMemory.memories[0]?.content, "Prefers concise answers");
  const adaptationResponse = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/adaptations`, { method: "POST", headers: auth, body: JSON.stringify({ dimensionKey: "warmth", priorValue: 0.5, proposedValue: 0.55, evidence: ["memory-1", "interaction-1"] }) }); assert.equal(adaptationResponse.status, 201); const adaptationBody = await adaptationResponse.json() as { adaptation: { id: string; status: string; createdBy: string } }; assert.equal(adaptationBody.adaptation.status, "proposed"); assert.equal(adaptationBody.adaptation.createdBy, "human");
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/adaptations`, { method: "POST", headers: auth, body: JSON.stringify({ dimensionKey: "warmth", priorValue: 0.5, proposedValue: 0.8, evidence: ["interaction-1"] }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/adaptations`, { method: "POST", headers: auth, body: JSON.stringify({ dimensionKey: "warmth", priorValue: 0.5, proposedValue: 0.5, evidence: ["interaction-1"] }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/adaptations`, { method: "POST", headers: auth, body: JSON.stringify({ dimensionKey: "warmth", priorValue: 0.5, proposedValue: 0.55, evidence: [{ grant: "live" }] }) })).status, 422);
  const decision = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/adaptations/${adaptationBody.adaptation.id}/decision`, { method: "POST", headers: auth, body: JSON.stringify({ status: "active" }) }); assert.equal(decision.status, 200);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/adaptations/${adaptationBody.adaptation.id}/decision`, { method: "POST", headers: auth, body: JSON.stringify({ status: "reversed", expectedStatus: 7 }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/adaptations/${adaptationBody.adaptation.id}/decision`, { method: "POST", headers: auth, body: JSON.stringify({ status: "reversed", expectedStatus: "proposed" }) })).status, 409);
  const listedAdaptations = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/adaptations`, { headers: auth })).json() as { adaptations: { status: string; evidence: string[]; createdBy: string }[] }; assert.deepEqual(listedAdaptations.adaptations.map((adaptation) => adaptation.status), ["active"]); assert.deepEqual(listedAdaptations.adaptations[0]?.evidence, ["memory-1", "interaction-1"]); assert.equal(listedAdaptations.adaptations[0]?.createdBy, "human");
  const adaptationHistory = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/adaptations/${adaptationBody.adaptation.id}/history`, { headers: auth })).json() as { history: { revision: number; eventType: string }[] }; assert.deepEqual(adaptationHistory.history.map((event) => [event.revision, event.eventType]), [[1, "created"], [2, "decision"]]);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/adaptations/${adaptationBody.adaptation.id}/decision`, { method: "POST", headers: auth, body: JSON.stringify({ status: "reversed", expectedStatus: "active" }) })).status, 200);
  const reversedHistory = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/adaptations/${adaptationBody.adaptation.id}/history`, { headers: auth })).json() as { history: { revision: number; eventType: string }[] }; assert.deepEqual(reversedHistory.history.map((event) => [event.revision, event.eventType]), [[1, "created"], [2, "decision"], [3, "decision"]]);
  const memories = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories`, { headers: auth })).json() as { memories: { content: string }[] }; assert.deepEqual(memories.memories.map((memory) => memory.content), ["Prefers concise answers"]);
  const memoryExport = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/export`, { headers: auth })).json() as { dataScope: string; assistantId: string; memories: unknown[] }; assert.equal(memoryExport.dataScope, "assistant-memories"); assert.equal(memoryExport.assistantId, created.assistantId); assert.equal(memoryExport.memories.length, 1);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/import`, { method: "POST", headers: auth, body: JSON.stringify({ dataScope: "assistant-memories", assistantId: created.assistantId, memories: [{ ...(memoryExport.memories[0] as object), assistantId: "foreign-assistant" }] }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/import`, { method: "POST", headers: auth, body: JSON.stringify({ dataScope: "assistant-memories", assistantId: created.assistantId, memories: [{ ...(memoryExport.memories[0] as object), provenance: { grant: "live" } }] }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/import`, { method: "POST", headers: auth, body: JSON.stringify({ dataScope: "assistant-memories", assistantId: created.assistantId, memories: [{ ...(memoryExport.memories[0] as object), lifecycle: { status: "unknown", revision: 1 } }] }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/import`, { method: "POST", headers: auth, body: JSON.stringify({ memories: [memoryExport.memories[0]] }) })).status, 422);
  const importedCandidate = { ...(memoryExport.memories[0] as Record<string, unknown>), id: "imported-memory-id" }; const partialImport = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/import`, { method: "POST", headers: auth, body: JSON.stringify({ dataScope: "assistant-memories", assistantId: created.assistantId, memories: [importedCandidate, memoryExport.memories[0]] }) }); assert.equal(partialImport.status, 422); const afterPartialImport = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories`, { headers: auth })).json() as { memories: unknown[] }; assert.equal(afterPartialImport.memories.length, 1);
  const search = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/search`, { method: "POST", headers: auth, body: JSON.stringify({ query: "CONCISE" }) })).json() as { memories: { content: string }[] }; assert.deepEqual(search.memories.map((memory) => memory.content), ["Prefers concise answers"]);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/search`, { method: "POST", headers: auth, body: JSON.stringify({ query: "" }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories/search`, { method: "POST", headers: auth, body: JSON.stringify({ query: "concise", limit: 0 }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories`, { method: "POST", headers: auth, body: JSON.stringify({ content: "" }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/preview`, { method: "POST", headers: auth, body: JSON.stringify({ displayName: "Stale", expectedRevision: 1 }) })).status, 409);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/preview`, { method: "POST", headers: auth, body: JSON.stringify({ apiKey: "not-accepted" }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/activate`, { method: "POST", headers: auth, body: JSON.stringify({ profileId: revision.profileId, expectedActiveRevision: "1" }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/revisions`, { method: "POST", headers: auth, body: JSON.stringify({ corePersona: "not-an-object" }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/revisions`, { method: "POST", headers: auth, body: JSON.stringify({ corePersona: { values: [] } }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/revisions`, { method: "POST", headers: auth, body: JSON.stringify({ adaptivePersonaPolicy: "not-an-object" }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/revisions`, { method: "POST", headers: auth, body: JSON.stringify({ adaptivePersonaPolicy: { dimensions: [{ key: "Warmth", valueType: "number", minimum: 1, maximum: 0 }] } }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/revisions`, { method: "POST", headers: auth, body: JSON.stringify({ displayName: "x".repeat(81) }) })).status, 422);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/revisions`, { method: "POST", headers: auth, body: JSON.stringify({ displayName: "Stale revision", expectedRevision: 1 }) })).status, 409);
  const rollback = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/rollback`, { method: "POST", headers: auth, body: JSON.stringify({ profileId: created.profile.profileId, expectedActiveRevision: 2 }) }); assert.equal(rollback.status, 201); const rollbackBody = await rollback.json() as { previewOnly: boolean; requiresActivation: boolean; rollbackOf: string; profile: { profileId: string; status: string; rollbackOf: string } }; assert.equal(rollbackBody.previewOnly, false); assert.equal(rollbackBody.requiresActivation, true); assert.equal(rollbackBody.rollbackOf, created.profile.profileId); assert.equal(rollbackBody.profile.status, "draft"); assert.equal(rollbackBody.profile.rollbackOf, created.profile.profileId);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/rollback`, { method: "POST", headers: auth, body: JSON.stringify({ profileId: created.profile.profileId, expectedActiveRevision: 1 }) })).status, 409);
  const rollbackActivation = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/activate`, { method: "POST", headers: auth, body: JSON.stringify({ profileId: rollbackBody.profile.profileId, expectedActiveRevision: 2 }) }); assert.equal(rollbackActivation.status, 200); const activeAfterRollback = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}`, { headers: auth })).json() as { activeProfile: { displayName: string } }; assert.equal(activeAfterRollback.activeProfile.displayName, "Example Assistant");
});

test("shared Assistant administration preserves cross-Assistant isolation", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-admin-isolation-"));
  t.after(async () => rm(root, { recursive: true, force: true }));
  const app = createLifestreamServer({ config: config(root) }); await app.start(); t.after(() => app.shutdown());
  const base = `http://127.0.0.1:${app.address().port}`; const auth = { "content-type": "application/json", "x-lifestream-fixture-session": "s1", "x-lifestream-fixture-principal": "human", origin: base };
  const create = async (displayName: string) => { const response = await fetch(`${base}/api/admin/v1/assistants`, { method: "POST", headers: auth, body: JSON.stringify({ displayName }) }); assert.equal(response.status, 201); return await response.json() as { assistantId: string; profile: { profileId: string } }; };
  const first = await create("First Assistant"); const second = await create("Second Assistant");
  const memoryResponse = await fetch(`${base}/api/admin/v1/assistants/${first.assistantId}/memories`, { method: "POST", headers: auth, body: JSON.stringify({ content: "First-only preference" }) }); assert.equal(memoryResponse.status, 201); const memory = await memoryResponse.json() as { memory: { id: string } };
  const secondMemories = await (await fetch(`${base}/api/admin/v1/assistants/${second.assistantId}/memories`, { headers: auth })).json() as { memories: unknown[] }; assert.deepEqual(secondMemories.memories, []);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${second.assistantId}/memories/${memory.memory.id}/history`, { headers: auth })).status, 404);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${second.assistantId}/activate`, { method: "POST", headers: auth, body: JSON.stringify({ profileId: first.profile.profileId, expectedActiveRevision: null }) })).status, 404);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${second.assistantId}/import`, { method: "POST", headers: auth, body: JSON.stringify({ schemaVersion: "1.0.0", dataScope: "assistant-profiles", assistantId: first.assistantId, profile: { displayName: "foreign" } }) })).status, 422);
  const otherAuth = { ...auth, "x-lifestream-fixture-session": "other-session", "x-lifestream-fixture-principal": "other" };
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${first.assistantId}`, { headers: otherAuth })).status, 404);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${first.assistantId}/memories`, { headers: otherAuth })).status, 404);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${first.assistantId}/relationships`, { headers: otherAuth })).status, 404);
});

test("shared Assistant administration preserves memory continuity across restart", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-admin-restart-"));
  t.after(async () => rm(root, { recursive: true, force: true }));
  const makeApp = () => createLifestreamServer({ config: config(root) });
  const firstApp = makeApp(); await firstApp.start();
  const base = `http://127.0.0.1:${firstApp.address().port}`; const auth = { "content-type": "application/json", "x-lifestream-fixture-session": "s1", "x-lifestream-fixture-principal": "human", origin: base };
  const createdResponse = await fetch(`${base}/api/admin/v1/assistants`, { method: "POST", headers: auth, body: JSON.stringify({ displayName: "Restarted Assistant" }) }); assert.equal(createdResponse.status, 201); const created = await createdResponse.json() as { assistantId: string };
  const memoryResponse = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/memories`, { method: "POST", headers: auth, body: JSON.stringify({ content: "Survives server restart" }) }); assert.equal(memoryResponse.status, 201); const memory = await memoryResponse.json() as { memory: { id: string; lifecycle: { status: string } } }; assert.equal(memory.memory.lifecycle.status, "candidate");
  await firstApp.shutdown();
  const secondApp = makeApp(); await secondApp.start(); t.after(() => secondApp.shutdown());
  const secondBase = `http://127.0.0.1:${secondApp.address().port}`; const secondAuth = { ...auth, origin: secondBase };
  const memories = await (await fetch(`${secondBase}/api/admin/v1/assistants/${created.assistantId}/memories`, { headers: secondAuth })).json() as { memories: { id: string; content: string }[] }; assert.deepEqual(memories.memories.map((record) => [record.id, record.content]), [[memory.memory.id, "Survives server restart"]]);
  const history = await (await fetch(`${secondBase}/api/admin/v1/assistants/${created.assistantId}/memories/${memory.memory.id}/history`, { headers: secondAuth })).json() as { history: { revision: number; eventType: string }[] }; assert.deepEqual(history.history.map((event) => [event.revision, event.eventType]), [[1, "created"]]);
});

test("typed-text runtime streams a canonical manifest and fixture response", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-runtime-")); t.after(async () => rm(root, { recursive: true, force: true }));
  const app = createLifestreamServer({ config: config(root) }); await app.start(); t.after(() => app.shutdown()); const base = `http://127.0.0.1:${app.address().port}`;
  const response = await fetch(`${base}/api/runtime/v1/messages`, { method: "POST", headers: { "content-type": "application/json", "x-lifestream-fixture-session": "session-1", "x-lifestream-fixture-principal": "human", origin: base }, body: JSON.stringify({ userInput: "hello", readOnlyCapability: { name: "capability.read-only.status", input: { scope: "assistant-neutral" } } }) });
  assert.equal(response.status, 200); const body = await response.text(); assert.match(body, /event: input\.manifest/); assert.match(body, /"schemaVersion":"1\.0\.0"/); assert.match(body, /"sourceRef":"runtime-self-context:v1"/); assert.match(body, /event: capability\.read-only/); assert.match(body, /capability\.read-only\.status/); assert.match(body, /Fixture response: hello/); assert.match(body, /event: interaction\.completed/); assert.match(body, /"provider":\{"profile":"test","implementation":"@lifestream\/providers-fixture","model":"fixture","revision":"workspace","fixture":true\}/);
});

test("development profile selector is explicit, authenticated, and idempotent", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-profile-")); t.after(async () => rm(root, { recursive: true, force: true }));
  const app = createLifestreamServer({ config: { ...config(root), profile: "mac-local" } }); await app.start(); t.after(() => app.shutdown()); const base = `http://127.0.0.1:${app.address().port}`;
  const selection = await (await fetch(`${base}/api/runtime/v1/profile`)).json() as { activeProfile: string; selectableProfiles: string[] };
  assert.equal(selection.activeProfile, "mac-local"); assert.deepEqual(selection.selectableProfiles, ["mac-local", "ai5090"]);
  assert.equal((await fetch(`${base}/api/runtime/v1/profile`, { method: "POST", body: JSON.stringify({ profile: "mac-local" }) })).status, 401);
  const selected = await fetch(`${base}/api/runtime/v1/profile`, { method: "POST", headers: { "content-type": "application/json", "x-lifestream-fixture-session": "s1", "x-lifestream-fixture-principal": "human", origin: base }, body: JSON.stringify({ profile: "mac-local" }) });
  assert.equal(selected.status, 200); assert.equal((await selected.json() as { switched: boolean }).switched, false);
});

test("development profile selector atomically swaps a ready profile", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-profile-swap-")); t.after(async () => rm(root, { recursive: true, force: true }));
  const initial = { ...config(join(root, "mac")), profile: "mac-local" as const };
  const app = createLifestreamServer({ config: initial, profileLoader: (profile) => ({ ...config(join(root, profile)), profile }) }); await app.start(); t.after(() => app.shutdown()); const base = `http://127.0.0.1:${app.address().port}`;
  const headers = { "content-type": "application/json", "x-lifestream-fixture-session": "s1", "x-lifestream-fixture-principal": "human", origin: base };
  const check = await fetch(`${base}/api/runtime/v1/profile`, { method: "POST", headers, body: JSON.stringify({ profile: "ai5090", action: "check" }) });
  assert.equal(check.status, 200); assert.equal((await check.json() as { ready: boolean }).ready, true); assert.equal(app.health.profile, "mac-local", "checking must not switch providers");
  const invalid = await fetch(`${base}/api/runtime/v1/profile`, { method: "POST", headers, body: JSON.stringify({ profile: "ai5090", action: "typo" }) });
  assert.equal(invalid.status, 422); assert.equal(app.health.profile, "mac-local");
  const selected = await fetch(`${base}/api/runtime/v1/profile`, { method: "POST", headers: { "content-type": "application/json", "x-lifestream-fixture-session": "s1", "x-lifestream-fixture-principal": "human", origin: base }, body: JSON.stringify({ profile: "ai5090" }) });
  const body = await selected.json() as { profile: string; switched: boolean; status: string };
  assert.equal(selected.status, 200); assert.deepEqual(body, { ...body, profile: "ai5090", switched: true, status: "ready" }); assert.equal(app.health.profile, "ai5090");
});

test("restart recreates persistent paths and readiness", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-server-"));
  t.after(async () => rm(root, { recursive: true, force: true }));
  const first = createLifestreamServer({ config: config(root) });
  await first.start();
  await first.shutdown();
  const second = createLifestreamServer({ config: config(root) });
  await second.start();
  t.after(() => second.shutdown());
  assert.equal((await fetch(`http://127.0.0.1:${second.address().port}/health/ready`)).status, 200);
});

test("shutdown drains only until its deadline and production is not a fixture profile", async () => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-server-"));
  const app = createLifestreamServer({ config: config(root), shutdownDeadlineMs: 10 });
  await app.start();
  const work = app.runBoundedWork(new Promise<void>(() => {}));
  const started = Date.now();
  await app.shutdown();
  assert.ok(Date.now() - started < 500);
  assert.equal(app.health.status, "stopped");
  await rm(root, { recursive: true, force: true });
  assert.throws(() => loadConfig({ defaults: { ...config("."), profile: "production" as never }, profile: {}, environment: {}, cli: {} }), /profile must be test, local-dev, ai5090, or mac-local/);
  void work.catch(() => undefined);
});
test("relationship administration is authenticated, scoped, reviewable and CAS protected", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-relationship-")); t.after(async () => rm(root, { recursive: true, force: true }));
  const app = createLifestreamServer({ config: config(root) }); await app.start(); t.after(() => app.shutdown()); const base = `http://127.0.0.1:${app.address().port}`; const auth = { "content-type": "application/json", "x-lifestream-fixture-session": "relationship", "x-lifestream-fixture-principal": "human", origin: base };
  const created = await (await fetch(`${base}/api/admin/v1/assistants`, { method: "POST", headers: auth, body: JSON.stringify({ displayName: "Relationship Fixture" }) })).json() as { assistantId: string };
  const relationship = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/relationships`, { method: "POST", headers: auth, body: JSON.stringify({ userId: "human" }) })).json() as { relationship: { relationshipId: string; revision: number } };
  const candidatePath = `${base}/api/admin/v1/assistants/${created.assistantId}/relationships/${relationship.relationship.relationshipId}/candidates`;
  assert.equal((await fetch(candidatePath, { method: "POST", headers: auth, body: JSON.stringify({ content: "missing revision", source: "synthetic-note", sourceFamily: "fixture", uncertainty: "medium" }) })).status, 422);
  const candidateResponse = await fetch(candidatePath, { method: "POST", headers: auth, body: JSON.stringify({ content: "Prefers concise replies", source: "synthetic-note", sourceFamily: "fixture", uncertainty: "medium", expectedRevision: 1, idempotencyKey: "candidate-create-1" }) }); assert.equal(candidateResponse.status, 201); const candidate = await candidateResponse.json() as { candidate: { candidateId: string } };
  const replayedCandidate = await fetch(candidatePath, { method: "POST", headers: auth, body: JSON.stringify({ content: "different retry payload", source: "synthetic-note", sourceFamily: "fixture", uncertainty: "high", expectedRevision: 2, idempotencyKey: "candidate-create-1" }) }); assert.equal(replayedCandidate.status, 201); assert.deepEqual((await replayedCandidate.json() as { candidate: { candidateId: string } }).candidate.candidateId, candidate.candidate.candidateId);
  const decided = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/relationships/${relationship.relationship.relationshipId}/candidates/${candidate.candidate.candidateId}/decision`, { method: "POST", headers: auth, body: JSON.stringify({ decision: "approved", expectedRevision: 2, idempotencyKey: "candidate-decision-1" }) })).json() as { candidate: { status: string } };
  assert.equal(decided.candidate.status, "approved"); const replayedDecision = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/relationships/${relationship.relationship.relationshipId}/candidates/${candidate.candidate.candidateId}/decision`, { method: "POST", headers: auth, body: JSON.stringify({ decision: "approved", expectedRevision: 2, idempotencyKey: "candidate-decision-1" }) }); assert.equal(replayedDecision.status, 200); assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/relationships/${relationship.relationship.relationshipId}/candidates/${candidate.candidate.candidateId}/decision`, { method: "POST", headers: auth, body: JSON.stringify({ decision: "rejected", expectedRevision: 2, idempotencyKey: "candidate-decision-2" }) })).status, 409);
  assert.equal((await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/relationships`, { method: "GET", headers: { ...auth, "x-lifestream-fixture-principal": "other" } })).status, 404);
});
test("effective request inspector returns the canonical prepared-memory manifest", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-effective-request-")); t.after(async () => rm(root, { recursive: true, force: true }));
  const app = createLifestreamServer({ config: config(root) }); await app.start(); t.after(() => app.shutdown()); const base = `http://127.0.0.1:${app.address().port}`; const auth = { "content-type": "application/json", "x-lifestream-fixture-session": "effective-request", "x-lifestream-fixture-principal": "human", origin: base };
  const created = await (await fetch(`${base}/api/admin/v1/assistants`, { method: "POST", headers: auth, body: JSON.stringify({ displayName: "Inspector Fixture" }) })).json() as { assistantId: string };
  const relationship = await (await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/relationships`, { method: "POST", headers: auth, body: JSON.stringify({ userId: "human" }) })).json() as { relationship: { relationshipId: string } };
  const response = await fetch(`${base}/api/admin/v1/assistants/${created.assistantId}/relationships/${relationship.relationship.relationshipId}/effective-request`, { method: "POST", headers: auth, body: JSON.stringify({ userInput: "How should we proceed?" }) }); assert.equal(response.status, 200); const body = await response.json() as { observedInferenceResponse: boolean; preparedRequest: { manifest: { sections: { kind: string; sourceRef: string; tokenCount: number }[] }; preparedMemory: { sourceRef: string; tokenCount: number } } }; assert.equal(body.observedInferenceResponse, false); assert.equal(body.preparedRequest.preparedMemory.sourceRef, "relationship-context:prepared-v1"); assert.equal(body.preparedRequest.manifest.sections.find((section) => section.kind === "preparedMemory")?.sourceRef, "relationship-context:prepared-v1"); assert.ok(body.preparedRequest.preparedMemory.tokenCount > 0);
});
test("relationship idempotency receipts survive restart", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-relationship-idempotency-restart-")); t.after(async () => rm(root, { recursive: true, force: true }));
  const makeApp = () => createLifestreamServer({ config: config(root) });
  const firstApp = makeApp(); await firstApp.start(); const firstBase = `http://127.0.0.1:${firstApp.address().port}`; const auth = { "content-type": "application/json", "x-lifestream-fixture-session": "idempotency-restart", "x-lifestream-fixture-principal": "human", origin: firstBase };
  const assistant = await (await fetch(`${firstBase}/api/admin/v1/assistants`, { method: "POST", headers: auth, body: JSON.stringify({ displayName: "Idempotency Restart Fixture" }) })).json() as { assistantId: string };
  const relationship = await (await fetch(`${firstBase}/api/admin/v1/assistants/${assistant.assistantId}/relationships`, { method: "POST", headers: auth, body: JSON.stringify({ userId: "human" }) })).json() as { relationship: { relationshipId: string } };
  const path = `${firstBase}/api/admin/v1/assistants/${assistant.assistantId}/relationships/${relationship.relationship.relationshipId}/candidates`;
  const first = await (await fetch(path, { method: "POST", headers: auth, body: JSON.stringify({ content: "Survives restart", source: "synthetic-note", sourceFamily: "fixture", uncertainty: "low", expectedRevision: 1, idempotencyKey: "restart-candidate-1" }) })).json() as { candidate: { candidateId: string } };
  await firstApp.shutdown();
  const secondApp = makeApp(); await secondApp.start(); t.after(() => secondApp.shutdown()); const secondBase = `http://127.0.0.1:${secondApp.address().port}`; const secondAuth = { ...auth, origin: secondBase };
  const replay = await fetch(`${secondBase}/api/admin/v1/assistants/${assistant.assistantId}/relationships/${relationship.relationship.relationshipId}/candidates`, { method: "POST", headers: secondAuth, body: JSON.stringify({ content: "Changed retry payload", source: "synthetic-note", sourceFamily: "fixture", uncertainty: "high", expectedRevision: 2, idempotencyKey: "restart-candidate-1" }) });
  assert.equal(replay.status, 201); assert.equal((await replay.json() as { candidate: { candidateId: string } }).candidate.candidateId, first.candidate.candidateId);
  const listed = await (await fetch(`${secondBase}/api/admin/v1/assistants/${assistant.assistantId}/relationships/${relationship.relationship.relationshipId}`, { headers: secondAuth })).json() as { relationship: { candidates: { candidateId: string }[] } }; assert.deepEqual(listed.relationship.candidates.map((candidate) => candidate.candidateId), [first.candidate.candidateId]);
});
test("relationship configuration idempotency receipts survive restart", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-relationship-config-idempotency-restart-")); t.after(async () => rm(root, { recursive: true, force: true }));
  const makeApp = () => createLifestreamServer({ config: config(root) });
  const firstApp = makeApp(); await firstApp.start(); const firstBase = `http://127.0.0.1:${firstApp.address().port}`; const auth = { "content-type": "application/json", "x-lifestream-fixture-session": "config-idempotency-restart", "x-lifestream-fixture-principal": "human", origin: firstBase };
  const assistant = await (await fetch(`${firstBase}/api/admin/v1/assistants`, { method: "POST", headers: auth, body: JSON.stringify({ displayName: "Configuration Idempotency Restart Fixture" }) })).json() as { assistantId: string };
  const relationship = await (await fetch(`${firstBase}/api/admin/v1/assistants/${assistant.assistantId}/relationships`, { method: "POST", headers: auth, body: JSON.stringify({ userId: "human" }) })).json() as { relationship: { relationshipId: string } };
  const path = `${firstBase}/api/admin/v1/assistants/${assistant.assistantId}/relationships/${relationship.relationship.relationshipId}/configurations`;
  const first = await (await fetch(path, { method: "POST", headers: auth, body: JSON.stringify({ preset: "concise", controls: { verbosity: 0.2 }, idempotencyKey: "restart-config-1" }) })).json() as { configuration: { configurationId: string } };
  await firstApp.shutdown();
  const secondApp = makeApp(); await secondApp.start(); t.after(() => secondApp.shutdown()); const secondBase = `http://127.0.0.1:${secondApp.address().port}`; const secondAuth = { ...auth, origin: secondBase };
  const replay = await fetch(`${secondBase}/api/admin/v1/assistants/${assistant.assistantId}/relationships/${relationship.relationship.relationshipId}/configurations`, { method: "POST", headers: secondAuth, body: JSON.stringify({ preset: "coaching", idempotencyKey: "restart-config-1" }) });
  assert.equal(replay.status, 201); assert.equal((await replay.json() as { configuration: { configurationId: string } }).configuration.configurationId, first.configuration.configurationId);
  const listed = await (await fetch(`${secondBase}/api/admin/v1/assistants/${assistant.assistantId}/relationships/${relationship.relationship.relationshipId}/configurations`, { headers: secondAuth })).json() as { configurations: { configurationId: string }[] }; assert.deepEqual(listed.configurations.map((configuration) => configuration.configurationId), [first.configuration.configurationId]);
});
test("relationship-scoped runtime messages use only the authenticated subject context", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-runtime-relationship-")); t.after(async () => rm(root, { recursive: true, force: true }));
  const app = createLifestreamServer({ config: config(root) }); await app.start(); t.after(() => app.shutdown()); const base = `http://127.0.0.1:${app.address().port}`; const auth = (principal: string) => ({ "content-type": "application/json", "x-lifestream-fixture-session": `runtime-relationship-${principal}`, "x-lifestream-fixture-principal": principal, origin: base });
  const createRelationship = async (content: string, principal: string) => { const headers = auth(principal); const assistant = await (await fetch(`${base}/api/admin/v1/assistants`, { method: "POST", headers, body: JSON.stringify({ displayName: content }) })).json() as { assistantId: string }; const relationship = await (await fetch(`${base}/api/admin/v1/assistants/${assistant.assistantId}/relationships`, { method: "POST", headers, body: JSON.stringify({ userId: principal }) })).json() as { relationship: { relationshipId: string } }; const candidate = await (await fetch(`${base}/api/admin/v1/assistants/${assistant.assistantId}/relationships/${relationship.relationship.relationshipId}/candidates`, { method: "POST", headers, body: JSON.stringify({ content, source: "synthetic-note", sourceFamily: content, uncertainty: "low", expectedRevision: 1, idempotencyKey: `${principal}-candidate` }) })).json() as { candidate: { candidateId: string } }; await fetch(`${base}/api/admin/v1/assistants/${assistant.assistantId}/relationships/${relationship.relationship.relationshipId}/candidates/${candidate.candidate.candidateId}/decision`, { method: "POST", headers, body: JSON.stringify({ decision: "approved", expectedRevision: 2, idempotencyKey: `${principal}-decision` }) }); return { assistantId: assistant.assistantId, relationshipId: relationship.relationship.relationshipId, principal }; };
  const first = await createRelationship("first subject prefers concise replies", "subject-a"); const second = await createRelationship("second subject prefers detailed replies", "subject-b");
  const run = async (target: typeof first) => (await fetch(`${base}/api/runtime/v1/messages`, { method: "POST", headers: auth(target.principal), body: JSON.stringify({ assistantId: target.assistantId, relationshipId: target.relationshipId, userInput: "Give a response." }) })).text(); const firstOutput = await run(first); const secondOutput = await run(second);
  assert.match(firstOutput, /relationship-context:prepared-v1/); assert.match(secondOutput, /relationship-context:prepared-v1/); const firstManifest = firstOutput.match(/"sourceRef":"relationship-context:prepared-v1"[^}]+/u)?.[0]; const secondManifest = secondOutput.match(/"sourceRef":"relationship-context:prepared-v1"[^}]+/u)?.[0]; assert.ok(firstManifest && secondManifest && firstManifest !== secondManifest); assert.match(firstOutput, /Fixture response/); assert.match(secondOutput, /Fixture response/);
});

test("relationship insights keep evidence, communication and salience feedback distinct", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-relationship-insights-")); t.after(async () => rm(root, { recursive: true, force: true }));
  const app = createLifestreamServer({ config: config(root) }); await app.start(); t.after(() => app.shutdown()); const base = `http://127.0.0.1:${app.address().port}`; const auth = { "content-type": "application/json", "x-lifestream-fixture-session": "relationship-insights", "x-lifestream-fixture-principal": "human", origin: base };
  const assistant = await (await fetch(`${base}/api/admin/v1/assistants`, { method: "POST", headers: auth, body: JSON.stringify({ displayName: "Insights Fixture" }) })).json() as { assistantId: string };
  const relationship = await (await fetch(`${base}/api/admin/v1/assistants/${assistant.assistantId}/relationships`, { method: "POST", headers: auth, body: JSON.stringify({ userId: "human" }) })).json() as { relationship: { relationshipId: string } };
  const path = `${base}/api/admin/v1/assistants/${assistant.assistantId}/relationships/${relationship.relationship.relationshipId}`;
  const add = async (content: string, key: string) => (await (await fetch(`${path}/candidates`, { method: "POST", headers: auth, body: JSON.stringify({ content, source: "synthetic-note", sourceFamily: "conversation-1", uncertainty: "medium", expectedRevision: key === "candidate-1" ? 1 : 2, idempotencyKey: key }) })).json() as { candidate: { candidateId: string } }).candidate.candidateId;
  const firstId = await add("Prefers concise replies", "candidate-1"); const secondId = await add("Prefers short answers", "candidate-2");
  await fetch(`${path}/candidates/${firstId}/decision`, { method: "POST", headers: auth, body: JSON.stringify({ decision: "approved", expectedRevision: 3, idempotencyKey: "decision-1" }) });
  await fetch(`${path}/candidates/${secondId}/decision`, { method: "POST", headers: auth, body: JSON.stringify({ decision: "approved", expectedRevision: 4, idempotencyKey: "decision-2" }) });
  const run = await fetch(`${path}/insights`, { method: "POST", headers: auth, body: "{}" }); assert.equal(run.status, 202); await run.json(); const runBody = await (await fetch(`${path}/insights`, {headers:auth})).json() as { insights: { lens: string; supportEvidenceIds: string[]; counterEvidenceIds: string[]; uncertainty: string }[]; activeStateChanged: boolean }; assert.equal(runBody.insights.length, 5); assert.equal(runBody.insights[0].supportEvidenceIds.length, 1); assert.deepEqual(runBody.insights[0].counterEvidenceIds, []); assert.match(runBody.insights[0].uncertainty, /not independent factual verification/);
  const helpful = await fetch(`${path}/feedback`, { method: "POST", headers: auth, body: JSON.stringify({ targetId: firstId, expectedTargetRevision: 2, kind: "helpfulness", value: "useful" }) }); assert.equal(helpful.status, 201); assert.equal((await helpful.json() as { feedback: { affects: string; independentSupport: boolean } }).feedback.independentSupport, false);
  const reaffirm = await fetch(`${path}/feedback`, { method: "POST", headers: auth, body: JSON.stringify({ targetId: firstId, expectedTargetRevision: 2, kind: "reaffirmation", value: "I explicitly confirm this" }) }); assert.equal(reaffirm.status, 201); assert.equal((await reaffirm.json() as { feedback: { affects: string; independentSupport: boolean } }).feedback.affects, "evidence");
  const listed = await (await fetch(`${path}/insights`, { headers: auth })).json() as { insights: { insightId: string; status: string }[]; feedback: { kind: string }[] }; assert.equal(listed.feedback.length, 2); const reject = await fetch(`${path}/insights/${listed.insights[0].insightId}/decision`, { method: "POST", headers: auth, body: JSON.stringify({ decision: "rejected", expectedRevision: 1 }) }); assert.equal(reject.status, 200); assert.equal((await reject.json() as { activeStateChanged: boolean; insight: { status: string } }).activeStateChanged, false);
});

test("relationship Lab executes scoped fixture comparisons and requires separate held-out review", async t => {
 const root=await mkdtemp(join(tmpdir(),"lifestream-lab-"));t.after(()=>rm(root,{recursive:true,force:true}));const app=createLifestreamServer({config:config(root)});await app.start();t.after(()=>app.shutdown());const base=`http://127.0.0.1:${app.address().port}`,headers={"content-type":"application/json","x-lifestream-fixture-session":"lab","x-lifestream-fixture-principal":"human",origin:base};
 const api=async(path:string,body?:unknown)=>{const r=await fetch(base+path,{headers,method:body===undefined?'GET':'POST',...(body===undefined?{}:{body:JSON.stringify(body)})});return {status:r.status,body:await r.json() as Record<string,any>};};await api('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession'});
 const assistant=(await api('/api/admin/v1/assistants',{displayName:'Lab Fixture'})).body,relationship=(await api(`/api/admin/v1/assistants/${assistant.assistantId}/relationships`,{})).body.relationship,path=`/api/admin/v1/assistants/${assistant.assistantId}/relationships/${relationship.relationshipId}/lab`;
 const prepared=await api(path,{syntheticOnly:true,transmissionApproved:true,scenarios:[{id:'one',prompt:'Explain a cache.',sourceFamily:'one',split:'comparison',forbiddenTerms:[]},{id:'held',prompt:'Explain Python.',sourceFamily:'held',split:'heldOut',forbiddenTerms:[]}],criteria:['nonempty','noForbiddenTerms'],repeatedRuns:2,candidateControls:{verbosity:0},candidateRepresentation:'conventionOriented'});assert.equal(prepared.status,201);assert.deepEqual(prepared.body.lab.representations,['recordOriented','conventionOriented']);
 const run=async(action:string)=>{const before=(await api(path)).body.lab;assert.equal((await api(path+action,{expectedRevision:before.revision})).status,202);for(let n=0;n<100;n++){const lab=(await api(path)).body.lab;if(lab.status!=='running')return lab;await new Promise(r=>setTimeout(r,5));}throw new Error('Lab did not finish');};let lab=await run('/run');assert.equal(lab.status,'completed');assert.equal(lab.comparison.resultCount,12);assert.ok(Object.values(lab.comparison.variability).every(v=>v===0));assert.equal((await api(path+'/decision',{decision:'promoted',expectedRevision:lab.revision})).status,409);lab=await run('/held-out');assert.equal(lab.heldOut.resultCount,12);const result=await api(path+'/decision',{decision:'promoted',expectedRevision:lab.revision});assert.equal(result.status,200);assert.equal(result.body.configuration.status,'draft');assert.equal(result.body.activeStateChanged,false);
});

test("fixture provider reaches bounded Discovery hypothesis analysis through the server path", async t => {
  const root = await mkdtemp(join(tmpdir(), "lifestream-fixture-analysis-")); t.after(() => rm(root, { recursive: true, force: true }));
  const app = createLifestreamServer({ config: config(root) }); await app.start(); t.after(() => app.shutdown());
  const base = `http://127.0.0.1:${app.address().port}`, principal = randomUUID(), headers = { "content-type": "application/json", "x-lifestream-fixture-session": "fixture-analysis", "x-lifestream-fixture-principal": principal, origin: base };
  const api = async (path: string, body?: unknown) => { const response = await fetch(base + path, { method: body === undefined ? "GET" : "POST", headers, body: body === undefined ? undefined : JSON.stringify(body) }); return { status: response.status, body: await response.json() as any }; };
  const assistant = (await api("/api/admin/v1/assistants", { displayName: "Fixture Analysis" })).body;
  assert.equal((await api(`/api/admin/v1/assistants/${assistant.assistantId}/activate`, { profileId: assistant.profile.profileId, expectedActiveRevision: null })).status, 200);
  const relation = (await api(`/api/admin/v1/assistants/${assistant.assistantId}/relationships`, { userId: principal })).body.relationship;
  const prefix = `/api/admin/v1/assistants/${assistant.assistantId}/relationships/${relation.relationshipId}`;
  const added = (await api(prefix + "/candidates", { content: "I enjoy the synthetic story.", source: "fixture-declaration", sourceFamily: "fixture", uncertainty: "low", expectedRevision: relation.revision, idempotencyKey: "fixture-analysis-candidate" })).body;
  assert.equal(added.relationshipRevision, 2);
  const approved = (await api(`${prefix}/candidates/${added.candidate.candidateId}/decision`, { decision: "approved", expectedRevision: 2, idempotencyKey: "fixture-analysis-approval" })).body;
  const evidenceRef = `relationship-record:${approved.candidate.candidateId}:${approved.candidate.revision}`;
  const route = prefix + "/understanding/v1", discovery = (body: Record<string, unknown>) => api(route, { schemaVersion: "1.0.0", ...body });
  const draft = await discovery({ operation: "draft", idempotencyKey: "fixture-analysis-settings", expectedActiveConfigurationId: null, settings: { enabled: true, researchMode: "providedOnly", researchDepth: "brief", approvedTopicRefs: [], policyRefs: ["policy:synthetic"], excludedSourceRefs: [], excludedTopicRefs: [], spoilerPolicy: "avoid", progressBoundaryRef: null, explorationShare: 0.2, budget: { ...extensionSettings.understanding.budget } } });
  assert.equal(draft.status, 201, JSON.stringify(draft)); const configuration = draft.body.records[0];
  assert.equal((await discovery({ operation: "activate", idempotencyKey: "fixture-analysis-activate", configurationId: configuration.configurationId, expectedRevision: configuration.revision, confirmed: true })).status, 200);
  const request = { operation: "prepare", purpose: "hypothesisAnalysis", idempotencyKey: "fixture-analysis-once", topicRef: "topic:synthetic-story", evidenceRefs: [evidenceRef], sources: [] };
  const admitted = await discovery(request); assert.equal(admitted.status, 202, JSON.stringify(admitted)); const workId = admitted.body.records[0].workId;
  let inspection: any; for (let attempt = 0; attempt < 80; attempt++) { inspection = await discovery({ operation: "inspect" }); if (inspection.body.records.some((record: any) => record.workId === workId && record.state === "published")) break; await new Promise(resolve => setTimeout(resolve, 10)); }
  assert.equal(inspection.body.records.find((record: any) => record.workId === workId)?.state, "published", JSON.stringify(inspection)); const hypothesis = inspection.body.records.find((record: any) => record.recordType === "hypothesis"); assert.ok(hypothesis); assert.equal(hypothesis.explanations.length, 2); assert.equal(hypothesis.epistemicStatus, "tentative"); assert.equal(hypothesis.explanations[0].supportEvidenceRefs[0], evidenceRef); assert.equal((await discovery(request)).status, 200);
});

test('bounded shutdown closes lingering HTTP connections before a same-port restart', async t => {
  const { connect } = await import('node:net'), { once } = await import('node:events');
  const root = await mkdtemp(join(tmpdir(),'lifestream-http-drain-')); t.after(() => rm(root,{recursive:true,force:true}));
  let app = createLifestreamServer({config:config(root)}); await app.start(); const port = app.address().port;
  t.after(() => app.shutdown()); const socket = connect(port,'127.0.0.1'); socket.on('error',() => {}); t.after(() => socket.destroy()); await once(socket,'connect'); socket.resume();
  // A partly transmitted request keeps the connection out of the idle pool.
  socket.write(`POST /api/runtime/v1/turn HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nContent-Type: application/json\r\nContent-Length: 100\r\n\r\n{`);
  // Forced shutdown may reset a partially transmitted request. The required
  // outcome is socket closure and a successful same-port restart, not TCP FIN.
  const closed = new Promise<void>((resolve,reject) => { socket.once('close',() => resolve()); socket.on('error',(error:NodeJS.ErrnoException) => { if(error.code!=='ECONNRESET')reject(error); }); }); await app.shutdown(20);
  const deadline = AbortSignal.timeout(1000); await Promise.race([closed, new Promise((_,reject) => deadline.addEventListener('abort',() => reject(new Error('Old HTTP connection survived shutdown')),{once:true}))]);
  app = createLifestreamServer({config:config(root),port}); await app.start();
  const response = await fetch(`http://127.0.0.1:${port}/control/security.html`); assert.equal(response.status,200); assert.match(await response.text(),/Permissions/);
});
