import {assertPortableComputeConfiguration} from "./runtime/portable-compute-configuration.ts";
import {ReminderDisplays} from './runtime/reminder-displays.ts';
import {ReminderHost,type ReminderHostPorts} from './runtime/reminder-host.ts';
import {listCommand,ListCommandError} from './runtime/personal-lists.ts';
import {personalListReply} from './runtime/list-surface.ts';
import {GameHostPort,type GameHostOptions,type GameHostActor} from './runtime/game-host-port.ts';
import {captureGameRuntimeOptions,productionGameMemory,createAuthenticatedGameRuntime,qualifiedGameInferenceBounds,type GameRuntimeOptions,type AuthenticatedGameRuntime} from './runtime/game-host-runtime.ts';
import {runCheckpointedGamePlanning} from './runtime/game-activity.ts';
import {isDeepStrictEqual} from 'node:util';
import {handleGameHostHttp,isGameHostPath} from './runtime/game-host-http.ts';
import type {ActivityScope} from '@lifestream/contracts/game-activity';
import {boundedGameDataSnapshot} from '@lifestream/contracts/game-journal';
import {selectPendingGameHelpContext} from './runtime/game-help-context.ts';
import {TelegramNoticeAuthority} from './channels/telegram-notice-authority.ts';
import {TelegramAlerts,type TelegramAlertComposition,type TelegramAlertSession} from './channels/telegram-alerts.ts';
import {TelegramBotApi,type TelegramMessage} from './channels/telegram-api.ts';
import {TelegramChannelRuntime} from './channels/telegram-runtime.ts';
import {telegramConversation} from './channels/telegram-conversation.ts';
import type {TelegramBinding} from '@lifestream/storage-sqlite';
import {TelegramPairingRepository,TelegramPairingError} from '@lifestream/storage-sqlite';
import {AuthenticatedSessionHandoff,HandoffError,type HandoffScope} from './runtime/session-handoff.ts';
import {experienceRetentionSuspended} from './admin/experience-recovery.ts';
import {retainedExperienceSources} from './runtime/experience-inputs.ts';
import {ExperientialLearning} from './runtime/experience.ts';
import {isGameExperienceSource,isVisualExperienceSource,dimensions as experienceDimensions,type ExperienceScope,type ExperiencePolicy,type Source as ExperienceSource} from '@lifestream/contracts/experience';
import {AcknowledgmentCatalogService,type AcknowledgmentAlignment} from './runtime/acknowledgments.ts';
import {acknowledgmentVoice,proposeAcknowledgments,synthesizeAcknowledgment} from './admin/acknowledgments.ts';
import {UrgentAttentionHost,type UrgentAttentionOptions} from './runtime/urgent-attention-host.ts';
import type {UrgentAttentionFacts} from './runtime/urgent-attention.ts';
import {UrgentAwayRuntime,type UrgentAwayDestination} from './runtime/urgent-away.ts';
import {ChannelPersonalContextRepository,ChannelSubscriptionRepository,ChannelSubscriptionError} from '@lifestream/storage-sqlite';
import {PwceIncidentClient,PwceConditionClient,type PwceIncidentOptions} from '@lifestream/providers-pwce';
import { AudienceCoordinator, AudienceLeaseError, type AudienceOptions, type AudienceIdentity, type AudienceLeaseRequest } from './runtime/audience.ts';
import { AutomaticMemory } from "./runtime/automatic-memory.ts";
import { PresentationPackages, PresentationSelection } from "./admin/presentation-packages.ts";
import { presentationVendor } from "./runtime/presentation-vendor.ts";
import { PwceActionJournal } from './authority/pwce-action-journal.ts';
import { createPwceDispatcher } from './config/pwce.ts';
import { PwceActionPreparation } from './authority/pwce-action-preparation.ts';
import { createFixtureCapabilities } from "./composition/fixture-capabilities.ts";
import type {CapabilitySchemaStore} from "@lifestream/runtime/capabilities/schema-artifacts";
import {createContractValidator} from '@lifestream/contracts';
import {InitiativeLab} from './admin/initiative-lab.ts';
import {ConversationHistory,type ConversationPort} from './runtime/conversation.ts';
import {SessionHandoffService} from "@lifestream/runtime/endpoints/handoff";
import {InitiativeHost,type InitiativeOwner,type InitiativeSimulation} from './runtime/initiative-host.ts';
import {resolveInitiativePolicy,initiativePolicyExplanations,initiativeSettingsError} from "./admin/initiative-policy.ts";
import {favoriteSupport,evidenceDependency} from './admin/discovery-preference.ts';
import {appendDiscoveryContext} from './admin/discovery-selection.ts';
import {createDiscoveryFeedback,feedbackIsCurrent} from "./admin/discovery-feedback.ts";
import { extensionError } from "./relationship-extensions.ts";
import { understandingDigest } from "@lifestream/storage-sqlite";
import { DiscoveryAdministration } from "./admin/understanding.ts";
import type { UnderstandingScope } from "@lifestream/storage-sqlite";
import { projectExtension, handleExtensionConfiguration, legacyConfigurationView, type RelationshipConfiguration } from "./relationship-extensions.ts";
import {recoveryDigest} from "./admin/recovery-journal.ts";
import {RelationshipRecovery,type RecoveryRelationship} from "./admin/relationship-recovery.ts";
import {readinessView,applyReadiness,routeReadiness,exportReadiness,type RelationshipReadiness} from "./admin/relationship-readiness.ts";
import { prepareRelationshipLab, executeRelationshipLab, assertLabPromotion, type RelationshipLab, type LabRuntime, type LabSnapshot } from "./admin/relationship-lab.ts";
import { analyzeRelationship, insightRefs, reviewInsight, type RelationshipFeedback, type RelationshipInsight, type InsightJob } from "./admin/relationship-insights.ts";
import { UserProfileAdministration } from "./admin/user-profile.ts";
import { hasRetainedRecordConflict, recordContextContent, applyRecordOperation, recordOverview, recordCategories, RecordOperationError, type RelationshipRecord } from "./admin/relationship-records.ts";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { Duplex } from "node:stream";
import { access, mkdir, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash, randomUUID } from "node:crypto";
import { dirname, resolve, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";
import { defaultVoiceSettings, deliveryModes, parseVoiceSettings, type VoiceSettings } from "./runtime/voice-settings.ts";
import { GameHelpRepository,GameExperienceRepository,loadMigrations, UrgentAwayRepository, AssistantProfileRepository, Database, InitiativeLedgerRepository, MemoryRepository, ProfileBuilderRepository, type ProfileCandidate, type AssistantProfile, type MemoryRecord } from "@lifestream/storage-sqlite";
import { isProfile, loadProfile, redactedDigest } from "./config/loader.ts";
import { createProviderRegistry, providerPriorityBounds, type ProviderInstanceHealth, type ProviderRegistry } from "./composition/providers.ts";
import type { Profile, RuntimeConfig } from "./config/schema.js";
import { unavailableWorldContext } from "@lifestream/runtime/context/world";
import { streamMessage, type HostRuntimeInput } from "./runtime/inference.ts";
import { relationshipControlDefaults, relationshipControlInventory, compileRelationshipContext, type CompiledRelationshipContext, type RelationshipContextRecord } from "@lifestream/runtime/context";
import { ContextCache } from "@lifestream/runtime/context/cache";
import { buildCanonicalPrompt, createPreparedTurnBinding, type RuntimeSelfContext, type AssistantPersonaProjection } from "@lifestream/runtime/inference/prompt";
import { readSessionEndpoint, reviseSessionEndpoint } from "./runtime/session-context.ts";
import {VisualInputHost,VisualInputRequestError,VisualUploadError,parseVisualCapabilities,parseVisualCamera,parseVisualBatch,type VisualInputOptions,type VisualActor} from './runtime/visual-input.ts';
import {readVisualMultipart,VisualMultipartError} from './runtime/visual-multipart.ts';
import {VisualAdmissionError} from '@lifestream/runtime/perception/admission';
import {unavailableVisualSelection} from '@lifestream/runtime/perception/observation';
import {validateVisualInput,visualInputWireProfile,visualInputSchemaVersion} from '@lifestream/contracts/visual-input';
import { inspectSessionDefinition, reviewSessionDefinition, SessionDefinitionError } from "./runtime/session-definition.ts";
import {inspectEndpointConfiguration} from "./runtime/endpoint-configuration.ts";
import { AudioSession } from "./runtime/audio.ts";
import {SavedVoiceAdministration,SavedVoiceError,voiceSummary,savedVoiceConfiguration} from './admin/saved-voices.ts';
import {PreviewPlayback} from './runtime/preview-playback.ts';
import { synthesizePreview } from "./runtime/preview-speech.ts";
import { RelationalInitiativeCoordinator } from "@lifestream/runtime/initiative/coordinator";

import { LocalAuthentication, AuthenticationError, type LocalAuthOptions, type LocalContext, type LocalSession, type ProposedOperation } from "./auth/local-auth.ts";
import { SecurityAdministration } from "./admin/security-administration.ts";
import { CanonicalCapabilityDispatch } from "./authority/canonical-dispatch.ts";
import { CanonicalCapabilityPreparation, type CanonicalCapabilityComposition } from "./authority/capability-preparation.ts";
import { CanonicalAuthorityApi, canonicalAuthorityFailure, readCanonicalAuthorityBody, type CanonicalAuthorityHost } from "./authority/canonical-api.ts";
import type { CapabilityProvider } from "@lifestream/runtime/capabilities/ports";
import { ProfileBuilderAdmin } from "./admin/profile-builder.ts";
import { administrationCapabilities } from "./admin/personalization-capabilities.ts";

export type HealthState = "starting" | "ready" | "degraded" | "draining" | "stopped";
export type UrgentAwayHostOptions={destinations:Array<UrgentAwayDestination&{authentication:()=>LocalContext|undefined}>;source?:Pick<PwceConditionClient,'snapshot'|'changes'>;pollIntervalMs?:number};
export type TelegramHostOptions={localAlerts?:Omit<TelegramAlertComposition,'authority'>;alerts?:TelegramAlertComposition;botId:string;token:()=>string|undefined;enabled:()=>boolean;transport?:Pick<TelegramBotApi,'verify'|'updates'|'send'>};
import {gameMemoryContextRecord,type GameMemoryHostOptions} from './runtime/game-memory.ts';
import {retainGameHelpAdvice,type GameHelpAdviceInput} from './runtime/game-advice.ts';
import {projectGameEpisode} from '@lifestream/runtime/activity/memory';
import {gameEpisodeDigest,gameEpisodeSnapshot} from '@lifestream/contracts/game-memory';
import type {GameExperienceEpisode} from '@lifestream/contracts/game-activity';
export type VerifiedListSpeaker=(turn:{sessionId:string;endpointId:string;audioInputId:string;interactionId:string})=>{principalId:string;timeZone:string;current:()=>boolean}|undefined;
export type ServerOptions = { verifiedListSpeaker?:VerifiedListSpeaker; reminderHost?:ReminderHostPorts; reminderDisplays?:ReminderDisplays; gameRuntime?:GameRuntimeOptions; gameHost?:GameHostOptions; gameMemory?:GameMemoryHostOptions; telegram?:TelegramHostOptions; urgentAway?:UrgentAwayHostOptions; urgentConditions?:UrgentAttentionOptions; sessionEnvironmentId?:string; experienceTestClock?:()=>number; visualInput?:VisualInputOptions; acknowledgmentAlignment?:()=>AcknowledgmentAlignment|undefined; acknowledgmentRequiresSync?:()=>boolean; incidentReview?:PwceIncidentOptions; audiencePrivacy?: AudienceOptions; presentationPackages?: { directory: string; ownerPrincipalId?: string; catalogOnly?: boolean }; pwceActionJournal?: { create?: boolean }; initiativeSimulation?:InitiativeSimulation; config: RuntimeConfig; host?: string; port?: number; shutdownDeadlineMs?: number; controlUiDirectory?: string; profileLoader?: (profile: Profile) => RuntimeConfig; localAuth?: LocalAuthOptions; capabilityProvider?: CapabilityProvider; capabilitySchemas?:CapabilitySchemaStore; capabilityProviderIdentity?: string; canonicalAuthority?: CanonicalAuthorityHost; canonicalCapabilities?: CanonicalCapabilityComposition | null };
type Json = Record<string, unknown>;
type AuthContext = { principalId: string; sessionId: string; expiresAt: string; origin: string };
const validUuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value);
const extensionReadOnly = (path: string, body: unknown): boolean => /\/relationships\/[^/]+\/(?:initiative|understanding)\/v1$/u.test(path) && ["inspect", "preview", ...(path.endsWith("/initiative/v1")?["compare"]:[])].includes(String((body as {operation?: unknown} | null)?.operation));
const json = (response: ServerResponse, status: number, body: Json) => { const payload = JSON.stringify(body); response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "content-length": Buffer.byteLength(payload) }); response.end(payload); };
const text = (response: ServerResponse, status: number, contentType: string, body: string) => { response.writeHead(status, { "content-type": contentType, "cache-control": "no-store", "content-length": Buffer.byteLength(body) }); response.end(body); };
const originFor = (request: IncomingMessage): string => { const origin = request.headers.origin; return typeof origin === "string" && origin.length > 0 ? origin : `http://${request.headers.host ?? "localhost"}`; };
const fixtureContext = (request: IncomingMessage, origin: string): AuthContext | undefined => { const session = request.headers["x-lifestream-fixture-session"]; const principal = request.headers["x-lifestream-fixture-principal"]; if (typeof session !== "string" || !session || typeof principal !== "string" || !principal) return undefined; return { principalId: principal, sessionId: session, expiresAt: "2999-01-01T00:00:00.000Z", origin }; };
const authorityApi = (method: string, path: string, context: AuthContext | undefined, requestOrigin: string, body: unknown): Json & { status: number } => { const mutation = new Set(["POST", "PUT", "PATCH", "DELETE"]); if (!context || Date.parse(context.expiresAt) <= Date.now()) return { status: 401, code: "authentication_required", message: "authentication required" }; if (context.origin !== requestOrigin) return { status: 403, code: "origin_rejected", message: "origin rejected" }; if (mutation.has(method) && (!body || typeof body !== "object")) return { status: 422, code: "invalid_request", message: "invalid request" }; if (!path.startsWith("/api/authority/v1/")) return { status: 404, code: "not_found", message: "not found" }; if (path.includes("/dispatch") || path === "/api/authority/v1/grants") return { status: method === "GET" ? 200 : 405, code: method === "GET" ? "ok" : "method_not_allowed", message: method === "GET" ? "ok" : "method not allowed" }; if (method === "GET") return { status: 200, code: "ok", message: "ok" }; return { status: 202, code: "accepted", message: `request accepted for ${context.principalId}` }; };
const requestPath = (request: IncomingMessage): string => new URL(request.url ?? "/", "http://lifestream.invalid").pathname;
// 30 seconds of 16 kHz mono PCM expands to 1.28 MB in base64 plus frame metadata.
const readBody = async (request: IncomingMessage): Promise<unknown> => { const chunks: Buffer[] = []; let bytes = 0; for await (const chunk of request) { const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); bytes += buffer.length; if (bytes > 2_097_152) { request.destroy(); return undefined; } chunks.push(buffer); } if (!chunks.length) return {}; try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return undefined; } };
const readVisualJson = async (request: IncomingMessage): Promise<unknown> => {
  if (!/^application\/json(?:;\s*charset=utf-8)?$/iu.test(String(request.headers['content-type'] ?? '')) || request.headers['content-encoding']) throw new AuthenticationError(415,'visual_content_type_unsupported');
  const length=Number(request.headers['content-length']);
  if (request.headers['content-length'] !== undefined && (!Number.isSafeInteger(length) || length < 0 || length > 1_048_576)) throw new AuthenticationError(413,'visual_body_too_large');
  const chunks:Buffer[]=[];let size=0;
  for await (const chunk of request) {const bytes=Buffer.isBuffer(chunk)?chunk:Buffer.from(chunk);size+=bytes.length;if(size>1_048_576)throw new AuthenticationError(413,'visual_body_too_large');chunks.push(bytes);}
  if (!size) throw new VisualInputRequestError();
  try{return JSON.parse(Buffer.concat(chunks,size).toString('utf8')) as unknown;}catch{throw new VisualInputRequestError();}
};
const visualAdmissionStatus = (reason:VisualAdmissionError['reason']):number => reason==='permission_denied'?403:reason==='stale_revision'||reason==='stale_lease'||reason==='scope_changed'?409:reason==='frame_oversize'?413:reason==='rate_limited'?429:reason==='deadline'?504:reason==='unconfigured'||reason==='source_unavailable'||reason==='provider_unavailable'||reason==='foreground_priority'||reason==='lease_conflict'?503:422;
const ensureStorage = async (config: RuntimeConfig) => { if (config.storage.databasePath !== ":memory:") { await mkdir(dirname(resolve(config.storage.databasePath)), { recursive: true }); await access(dirname(resolve(config.storage.databasePath))); } await mkdir(resolve(config.storage.artifactDirectory), { recursive: true }); await access(resolve(config.storage.artifactDirectory)); };
const uiRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../control-web");
type AdminResult = { status: number; body: Record<string, unknown> };
type RelationshipCandidate = RelationshipRecord;
type RelationshipView = RecoveryRelationship;

const relationshipPresets: Record<RelationshipConfiguration["preset"], Record<string, number>> = { balanced: { ...relationshipControlDefaults }, concise: { ...relationshipControlDefaults, directness: 0.7, verbosity: 0.2, explanationLevel: 0.3, examples: 0.2, callbackFrequency: 0.1 }, coaching: { ...relationshipControlDefaults, warmth: 0.7, explanationLevel: 0.8, examples: 0.8, challenge: 0.7, verbosity: 0.7 } };
const validateRelationshipControls = (value: unknown): Record<string, number> => { const input = asObject(value); if(!input)throw new Error("relationship controls require a supported object"); const controls = { ...relationshipControlDefaults }; for (const [key, raw] of Object.entries(input)) { if (!(key in relationshipControlDefaults) || typeof raw !== "number" || !Number.isFinite(raw) || raw < 0 || raw > 1) throw new Error("relationship controls must use supported values between 0 and 1"); controls[key] = raw; } return controls; };

const asObject = (value: unknown): Record<string, unknown> | undefined => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
const profileFor = (assistantId: string, profileId: string, revision: number, input: Record<string, unknown>, actor: string): AssistantProfile => { const displayName = typeof input.displayName === "string" && input.displayName.trim() ? input.displayName.trim() : "Example Assistant"; const suppliedPersona = asObject(input.corePersona); const corePersona = { canonicalName: displayName, identityStatement: "A user-authored Assistant.", values: ["Respect the user's agency."], prohibitions: ["Do not claim authority the Assistant does not have."], relationshipBoundaries: ["Keep the relationship clear and user-directed."], styleBoundaries: ["Stay honest about uncertainty and capability limits."], ...suppliedPersona }; return { schemaVersion: "2.0.0", assistantId, profileId, revision, status: "draft", createdAt: new Date().toISOString(), createdBy: actor, displayName, corePersona, adaptivePersonaPolicy: input.adaptivePersonaPolicy ?? { dimensions: [] }, voiceProfile: input.voiceProfile ?? null, embodimentProfile: input.embodimentProfile ?? null, presentationProfile: input.presentationProfile ?? null, providerProfile: input.providerProfile ?? { inference: "fixture", memory: "fixture", stt: "fixture", tts: "fixture", renderer: "fixture" } }; };
const forbiddenAdminKey = /(?:secret|token|password|credential|apiKey|privateKey)/iu;
const forbiddenImportKey = /(?:secret|token|password|credential|apiKey|privateKey|^grant$|^grants$|^authority$)/iu;
const assertSafeImportData = (value: unknown): void => { if (!value || typeof value !== "object") return; for (const [key, child] of Object.entries(value)) { if (forbiddenImportKey.test(key)) throw new Error("memory import contains credentials or authority data"); assertSafeImportData(child); } };
const validateAdminDraft = (value: unknown): Record<string, unknown> => {
  const input = asObject(value);
  if (!input) throw new Error("administration draft must be an object");
  const walk = (entry: unknown): void => { if (!entry || typeof entry !== "object") return; for (const [key, child] of Object.entries(entry)) { if (forbiddenAdminKey.test(key)) throw new Error("secret-bearing administration fields are not accepted"); walk(child); } };
  walk(input);
  const supported = ["displayName", "corePersona", "adaptivePersonaPolicy", "voiceProfile", "embodimentProfile", "presentationProfile", "providerProfile", "expectedRevision", "profileId", "expectedActiveRevision", "reason", "schemaVersion", "assistantId", "revision", "status", "createdAt", "createdBy"];
  if (Object.keys(input).some((key) => !supported.includes(key))) throw new Error("unsupported administration field");
  if (input.displayName !== undefined && (typeof input.displayName !== "string" || !input.displayName.trim() || input.displayName.trim().length > 80)) throw new Error("displayName must be a non-empty string of at most 80 characters");
  if (input.corePersona !== undefined) { const persona = asObject(input.corePersona); const supportedPersona = ["canonicalName", "identityStatement", "values", "prohibitions", "relationshipBoundaries", "styleBoundaries"]; if (!persona || Object.keys(persona).some((key) => !supportedPersona.includes(key))) throw new Error("corePersona must be an object with supported fields"); for (const key of ["canonicalName", "identityStatement"]) if (persona[key] !== undefined && (typeof persona[key] !== "string" || !persona[key].trim() || persona[key].length > (key === "canonicalName" ? 120 : 4_000))) throw new Error(`${key} must be a non-empty bounded string`); for (const key of ["values", "prohibitions", "relationshipBoundaries", "styleBoundaries"]) if (persona[key] !== undefined && (!Array.isArray(persona[key]) || persona[key].length === 0 || persona[key].some((value) => typeof value !== "string" || !value.trim() || value.length > 1_000))) throw new Error(`${key} must be a non-empty list of bounded strings`); }
  if (input.adaptivePersonaPolicy !== undefined) { const policy = asObject(input.adaptivePersonaPolicy); if (!policy || Object.keys(policy).some((key) => key !== "dimensions") || !Array.isArray(policy.dimensions)) throw new Error("adaptivePersonaPolicy must contain a dimensions list"); for (const candidate of policy.dimensions) { const dimension = asObject(candidate); const key = dimension?.key; const valueType = dimension?.valueType; const minimum = dimension?.minimum; const maximum = dimension?.maximum; if (!dimension || typeof key !== "string" || !/^[a-z][a-zA-Z0-9]{0,63}$/u.test(key) || valueType !== "number" || typeof minimum !== "number" || !Number.isFinite(minimum) || typeof maximum !== "number" || !Number.isFinite(maximum) || minimum > maximum || (dimension.maxDeltaPerDreamingRun !== undefined && (typeof dimension.maxDeltaPerDreamingRun !== "number" || !Number.isFinite(dimension.maxDeltaPerDreamingRun) || dimension.maxDeltaPerDreamingRun <= 0)) || (['maxDeltaPer30Days','confidenceThreshold','minimumIndependentEvidence'].some(k=>dimension[k]!==undefined&&(typeof dimension[k]!=="number"||!Number.isFinite(dimension[k])||Number(dimension[k])<0))) || (dimension.minimumIndependentEvidence!==undefined&&(!Number.isInteger(dimension.minimumIndependentEvidence)||Number(dimension.minimumIndependentEvidence)<2||Number(dimension.minimumIndependentEvidence)>256)) || (dimension.confidenceThreshold!==undefined&&Number(dimension.confidenceThreshold)>1) || (dimension.sensitive !== undefined && typeof dimension.sensitive !== "boolean") || (dimension.activation !== undefined && dimension.activation !== "automatic" && dimension.activation !== "humanApproval") || (dimension.sensitive === true && dimension.activation !== "humanApproval")) throw new Error("adaptive persona dimensions must be bounded and well formed"); } }
  return input;
};
const profileDiff = (before: AssistantProfile | null, after: AssistantProfile): string[] => {
  if (!before) return Object.keys(after).filter((key) => !["assistantId", "profileId", "revision", "status", "createdAt", "createdBy"].includes(key));
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
};
const isolatedLabRuntime=(providers:ProviderRegistry,config:RuntimeConfig):LabRuntime=>{if(!providers.inference)throw new Error("Selected inference provider unavailable");const priority=providerPriorityBounds(config,providers.providers.inference);return {provider:providers.inference,identity:{implementation:providers.providers.inference!.implementation,model:config.inferenceProfile?.model??"fixture",revision:config.inferenceProfile?.modelRevision??"workspace",configurationDigest:redactedDigest(config),fixture:providers.providers.inference!.fixture},...(priority??{})};};
const initiativeComparisonValidator=createContractValidator();
let pwceGrantValidator:ReturnType<typeof createContractValidator>|undefined;
class AssistantAdminApi {
  private readonly initiativeLab=new InitiativeLab();
  readonly discovery: DiscoveryAdministration;
  private readonly recovery:RelationshipRecovery;
  private readonly labTasks = new Map<string,AbortController>();
  private readonly labRuntime: () => LabRuntime;
  private closed = false;
  private readonly insightTasks = new Set<string>();
  private readonly profiles: AssistantProfileRepository;
  private readonly memories: MemoryRepository;
  private readonly database: Database;
  private readonly preparedCache = new ContextCache<CompiledRelationshipContext>(64);
  private readonly profileBuilder: ProfileBuilderAdmin;
  readonly userProfiles: UserProfileAdministration;
  private readonly relationships = new Map<string, RelationshipView>();
  private readonly relationshipConfigurations = new Map<string, RelationshipConfiguration>();
  constructor(profiles: AssistantProfileRepository, memories: MemoryRepository, database: Database, labRuntime: () => LabRuntime, recoveryDirectory?:string) { this.labRuntime=labRuntime; this.profiles = profiles; this.memories = memories; this.database = database; this.userProfiles = new UserProfileAdministration(database); this.profileBuilder = new ProfileBuilderAdmin(new ProfileBuilderRepository(database),(userId,relationshipId,value,digest)=>!this.recovery.journal.forbidden(userId,relationshipId,value,digest),{autoRecover:true,current:job=>{const relationship=this.relationships.get(job.relationshipId);return !!relationship&&relationship.assistantId===job.assistantId&&relationship.userId===job.userId&&relationship.status==="active";}}); this.database.exec("CREATE TABLE IF NOT EXISTS assistant_relationships (relationship_id TEXT PRIMARY KEY, assistant_id TEXT NOT NULL, user_id TEXT NOT NULL, payload_json TEXT NOT NULL)"); this.database.exec("CREATE TABLE IF NOT EXISTS assistant_relationship_configurations (configuration_id TEXT PRIMARY KEY, relationship_id TEXT NOT NULL, payload_json TEXT NOT NULL)"); this.database.exec("CREATE TABLE IF NOT EXISTS assistant_relationship_idempotency (idempotency_key TEXT PRIMARY KEY, relationship_id TEXT NOT NULL, operation TEXT NOT NULL, response_json TEXT NOT NULL)"); for (const row of this.database.connection.prepare("SELECT payload_json AS payloadJson FROM assistant_relationships").all() as { payloadJson: string }[]) { const stored = JSON.parse(row.payloadJson) as RelationshipView; const relationship = { ...stored, feedback: stored.feedback ?? [], insights: stored.insights ?? [] }; if(relationship.lab?.status==="running"){relationship.lab.status="partial";relationship.lab.activePhase??=relationship.lab.comparison?.status==="completed"?"heldOut":"comparison";relationship.lab.revision++;relationship.lab.failure="Restart interrupted Lab; waiting for an idle worker to resume the pinned experiment";this.persistRelationship(relationship);} this.relationships.set(relationship.relationshipId, relationship); } for (const row of this.database.connection.prepare("SELECT payload_json AS payloadJson FROM assistant_relationship_configurations").all() as { payloadJson: string }[]) { const configuration = JSON.parse(row.payloadJson) as RelationshipConfiguration; this.relationshipConfigurations.set(configuration.configurationId, configuration); } this.recovery=new RelationshipRecovery(database,memories,recoveryDirectory);this.recovery.recover();this.reloadRecovery();setImmediate(()=>{this.recoverQueuedInsights();this.recoverPartialLabs();});
    this.discovery=new DiscoveryAdministration(database,{
      preferenceRefs:(scope,topic)=>{const relationship=this.resolveRelationship(scope.assistantId,scope.relationshipId,scope.userId);if(!relationship||this.recoveryPending(relationship)||this.recovery.journal.currency!=='current')return [];return this.relationshipContextRecords(relationship,scope.userId,scope.assistantId).flatMap(record=>{const owner=relationship.candidates.find(item=>item.candidateId===record.id);if(!owner||record.status!=='approved'||!record.personalization||!record.mention)return [];const item={ref:`relationship-record:${record.id}:${record.revision}`,revision:record.revision,content:record.content,basis:owner.evidenceBasis??'unknown'};return favoriteSupport([topic],[item],[evidenceDependency(item)]).length?[item.ref]:[];});},
      configuration:(scope,id)=>{const value=this.relationshipConfigurations.get(id);return value?.relationshipId===scope.relationshipId?structuredClone(value):undefined;},
      snapshot:scope=>({boundary:this.contextBoundary(scope.assistantId,scope.relationshipId,scope.userId),configuration:[...this.relationshipConfigurations.values()].find(c=>c.relationshipId===scope.relationshipId&&c.status==="active"&&!c.quarantined)}),
      evidenceAllowed:(scope,refs)=>{const relationship=this.resolveRelationship(scope.assistantId,scope.relationshipId,scope.userId);if(!relationship||this.recoveryPending(relationship)||this.recovery.journal.currency!=="current")return false;const records=this.relationshipContextRecords(relationship,scope.userId,scope.assistantId);return refs.every(ref=>records.some(record=>(record.id===ref||relationship.candidates.some(item=>item.candidateId===record.id)&&`relationship-record:${record.id}:${record.revision}`===ref)&&record.status==="approved"&&record.personalization&&record.mention));},
      sourceAllowed:(scope,value)=>!this.recovery.journal.forbidden(scope.userId,scope.relationshipId,value),
      analysis:()=>{const runtime=this.labRuntime();return {provider:runtime.provider,identity:understandingDigest(runtime.identity),preemptionBoundMs:runtime.preemptionBoundMs,slotReleaseBoundMs:runtime.slotReleaseBoundMs};},
      evidence:(scope,refs)=>{const relationship=this.resolveRelationship(scope.assistantId,scope.relationshipId,scope.userId);if(!relationship||this.recoveryPending(relationship)||this.recovery.journal.currency!=="current")return [];const current=this.relationshipContextRecords(relationship,scope.userId,scope.assistantId);return refs.flatMap(ref=>{const record=current.find(record=>(record.id===ref||relationship.candidates.some(item=>item.candidateId===record.id)&&`relationship-record:${record.id}:${record.revision}`===ref)&&record.status==="approved"&&record.personalization&&record.mention);if(!record)return [];const owner=relationship.candidates.find(item=>item.candidateId===record.id);return [{ref,revision:record.revision,content:record.content,basis:owner?.evidenceBasis??"unknown",sourceFamily:record.sourceFamily,coverage:owner?.builder?"partial" as const:"unknown" as const}];});},
      suppressCandidate:(scope,target,request)=>this.suppressDiscoveryCandidate(scope,target,request),rejectHypothesis:(scope,target,request)=>this.rejectDiscoveryHypothesis(scope,target,request),forget:(scope,refs,request)=>this.forgetDiscovery(scope,refs,request),feedback:(scope,request)=>this.recordDiscoveryFeedback(scope,request),changed:()=>this.preparedCache.clear()
    });
  }
  private recordDiscoveryFeedback(scope:UnderstandingScope,request:Record<string,unknown>):{recordRef:string;replay:boolean} {
    const relationship=this.resolveRelationship(scope.assistantId,scope.relationshipId,scope.userId);
    if(!relationship||relationship.collectionStopped||this.recoveryPending(relationship)||this.recovery.journal.currency!=="current")throw new Error("Current evidence collection or privacy state does not permit feedback admission.");
    const key=String(request.idempotencyKey),binding=`discovery-feedback:${understandingDigest([scope,request])}`;
    const result=this.database.transaction(tx=>{
      const prior=tx.get<{relationshipId:string;operation:string;response:string}>("SELECT relationship_id AS relationshipId,operation,response_json AS response FROM assistant_relationship_idempotency WHERE idempotency_key=?",key);
      if(prior){if(prior.relationshipId!==scope.relationshipId||prior.operation!==binding)throw new Error("Feedback retry identity conflicts with another request.");const response=JSON.parse(prior.response);if(typeof response.recordRef!=="string")throw new Error("Feedback replay was removed by a current privacy decision.");return {recordRef:response.recordRef,replay:true};}
      const stored=tx.get<{payload:string}>("SELECT payload_json AS payload FROM assistant_relationships WHERE relationship_id=?",scope.relationshipId);
      if(!stored||JSON.parse(stored.payload).revision!==relationship.revision)throw new Error("Evidence changed; refresh before recording feedback.");
      const record=createDiscoveryFeedback(relationship.candidates,scope,request);
      if(this.recovery.denied(scope.userId,scope.relationshipId,record.derivedFrom![0]!)||this.recovery.journal.forbidden(scope.userId,scope.relationshipId,record.content))throw new Error("Current source restrictions deny this feedback.");
      const next={...relationship,revision:relationship.revision+1,candidates:[...relationship.candidates,record]},recordRef=`relationship-record:${record.candidateId}:${record.revision}`;
      tx.run("UPDATE assistant_relationships SET payload_json=? WHERE relationship_id=?",JSON.stringify(next),scope.relationshipId);
      tx.run("INSERT INTO assistant_relationship_idempotency (idempotency_key,relationship_id,operation,response_json) VALUES (?,?,?,?)",key,scope.relationshipId,binding,JSON.stringify({recordRef}));
      return {recordRef,replay:false};
    });this.reloadRecovery();return result;
  }
  private suppressDiscoveryCandidate(scope:UnderstandingScope,target:import('./admin/recovery-journal.ts').CandidateSuppression|undefined,request:Record<string,unknown>):"missing"|"applied"|"pending"|"conflict" {
    const key=String(request.idempotencyKey),digest=understandingDigest(request),known=this.recovery.journal.known(key,scope.userId,scope.relationshipId);
    if(known&&(!known.candidateSuppression||known.requestDigest!==digest||known.assistantId!==scope.assistantId||known.candidateSuppression.deploymentId!==scope.deploymentId))return 'conflict';
    if(!known&&!target)return 'missing';
    try{
      const relationship=this.resolveRelationship(scope.assistantId,scope.relationshipId,scope.userId);if(!relationship||(relationship.recoveryReceipts?.length??0)>=256&&!known)throw new Error('Relationship rejection receipt capacity reached');
      const intent=known??this.recovery.journal.admit({operationId:randomUUID(),idempotencyKey:key,requestDigest:digest,rootRecordIds:[],rootMemoryIds:[],rootProfileIds:[],actor:scope.userId,assistantId:scope.assistantId,relationshipId:scope.relationshipId,action:'revoke-processing',recordIds:[],memoryIds:[],profileIds:[],sourceDigests:[],contentDigests:[],createdAt:new Date().toISOString(),candidateSuppression:target!});
      this.preparedCache.clear();this.recovery.apply(intent);this.database.connection.prepare('UPDATE relationship_recovery_currency SET epoch=? WHERE singleton=1').run(this.recovery.journal.revision);this.reloadRecovery();return 'applied';
    }catch(error){if(this.recovery.journal.known(key,scope.userId,scope.relationshipId))return 'pending';throw new Error(error instanceof Error?error.message:'Candidate suppression was not recorded');}
  }
  private rejectDiscoveryHypothesis(scope:UnderstandingScope,target:import('./admin/recovery-journal.ts').HypothesisRejection|undefined,request:Record<string,unknown>):"missing"|"applied"|"pending"|"conflict" {
    const key=String(request.idempotencyKey),digest=understandingDigest(request),known=this.recovery.journal.known(key,scope.userId,scope.relationshipId);
    if(known&&(!known.hypothesisRejection||known.requestDigest!==digest||known.assistantId!==scope.assistantId||known.hypothesisRejection.deploymentId!==scope.deploymentId))return 'conflict';
    if(!known&&!target)return 'missing';
    try{
      const relationship=this.resolveRelationship(scope.assistantId,scope.relationshipId,scope.userId);if(!relationship||(relationship.recoveryReceipts?.length??0)>=256&&!known)throw new Error('Relationship rejection receipt capacity reached');
      const intent=known??this.recovery.journal.admit({operationId:randomUUID(),idempotencyKey:key,requestDigest:digest,rootRecordIds:[],rootMemoryIds:[],rootProfileIds:[],actor:scope.userId,assistantId:scope.assistantId,relationshipId:scope.relationshipId,action:'revoke-processing',recordIds:[],memoryIds:[],profileIds:[],sourceDigests:[],contentDigests:[],createdAt:new Date().toISOString(),hypothesisRejection:target!});
      this.preparedCache.clear();this.recovery.apply(intent);this.database.connection.prepare('UPDATE relationship_recovery_currency SET epoch=? WHERE singleton=1').run(this.recovery.journal.revision);this.reloadRecovery();return 'applied';
    }catch(error){if(this.recovery.journal.known(key,scope.userId,scope.relationshipId))return 'pending';throw new Error(error instanceof Error?error.message:'Hypothesis rejection was not recorded');}
  }
  private forgetDiscovery(scope:UnderstandingScope,targets:{refs:string[];contentDigests:string[]}|undefined,request:Record<string,unknown>):"missing"|"applied"|"pending"|"conflict" {
    const key=String(request.idempotencyKey),digest=understandingDigest(request);
    const known=this.recovery.journal.known(key,scope.userId,scope.relationshipId);
    if(known&&known.requestDigest!==digest)return "conflict";
    if(!known&&!targets)return "missing";
    try {
      const intent=known??this.recovery.journal.admit({operationId:randomUUID(),idempotencyKey:key,requestDigest:digest,rootRecordIds:[],rootMemoryIds:[],rootProfileIds:[],actor:scope.userId,assistantId:scope.assistantId,relationshipId:scope.relationshipId,action:request.decision==="excludeSource"?"delete-source":"forget-derived-information",recordIds:[],memoryIds:[],profileIds:[],sourceDigests:[],contentDigests:[...targets!.refs.map(recoveryDigest),...targets!.contentDigests],createdAt:new Date().toISOString()});
      this.preparedCache.clear();this.recovery.apply(intent);this.database.connection.prepare("UPDATE relationship_recovery_currency SET epoch=? WHERE singleton=1").run(this.recovery.journal.snapshot().epoch);this.reloadRecovery();return "applied";
    }catch{return "pending";}
  }
  private recoveryPending(relationship:RelationshipView):boolean {return this.recovery.pending(relationship); }
  private reloadRecovery():void {this.preparedCache.clear();for(const row of this.database.connection.prepare("SELECT payload_json FROM assistant_relationships").all() as {payload_json:string}[]){const r=JSON.parse(row.payload_json) as RelationshipView;this.relationships.set(r.relationshipId,r);}for(const row of this.database.connection.prepare("SELECT payload_json FROM assistant_relationship_configurations").all() as {payload_json:string}[]){const c=JSON.parse(row.payload_json) as RelationshipConfiguration;this.relationshipConfigurations.set(c.configurationId,c);}}
  private privacy(relationship:RelationshipView,raw:Record<string,unknown>):AdminResult {
    try {const known=typeof raw.idempotencyKey==="string"?this.recovery.journal.known(raw.idempotencyKey,relationship.userId,relationship.relationshipId):undefined;
      if(known&&known.requestDigest!==recoveryDigest(JSON.stringify({action:raw.action,expectedRevision:raw.expectedRevision,targets:raw.targets})))return {status:409,body:{code:"privacy_idempotency_conflict"}};
      const intent=known??this.recovery.journal.admit(this.recovery.prepare(relationship,raw));this.preparedCache.clear();for(const lab of [relationship.lab,...(relationship.labHistory??[])])if(lab)this.labTasks.get(lab.experimentId)?.abort();
      try {const receipt=this.recovery.apply(intent);this.database.connection.prepare("UPDATE relationship_recovery_currency SET epoch=? WHERE singleton=1").run(this.recovery.journal.snapshot().epoch);this.reloadRecovery();return {status:200,body:{receipt,relationship:structuredClone(this.relationships.get(relationship.relationshipId))}};}
      catch {return {status:202,body:{receipt:{operationId:intent.operationId,action:intent.action,status:"partial",retryRequired:true,affectedUse:"withheld by durable current intent",limitation:"Retry the same idempotency identity to complete owner-local cleanup. External copies are not erased."}}};}
    }catch(error){return {status:409,body:{code:"privacy_scope_or_revision",message:error instanceof Error?error.message:"Privacy operation rejected"}};}
  }
  private persistRelationship(relationship: RelationshipView): void { this.preparedCache.invalidateDependencies([relationship.relationshipId]); this.database.transaction((tx) => tx.run("INSERT OR REPLACE INTO assistant_relationships (relationship_id, assistant_id, user_id, payload_json) VALUES (?, ?, ?, ?)", relationship.relationshipId, relationship.assistantId, relationship.userId, JSON.stringify(relationship))); }
  private persistRelationshipConfiguration(configuration: RelationshipConfiguration): void { if (!configuration.extensions && configuration.basisActiveConfigurationId) configuration.extensions = structuredClone(this.relationshipConfigurations.get(configuration.basisActiveConfigurationId)?.extensions ?? {}); this.preparedCache.invalidateDependencies([configuration.relationshipId]); this.database.transaction((tx) => tx.run("INSERT OR REPLACE INTO assistant_relationship_configurations (configuration_id, relationship_id, payload_json) VALUES (?, ?, ?)", configuration.configurationId, configuration.relationshipId, JSON.stringify(configuration))); }
  private extensionActivationDenial(parent: RelationshipConfiguration, relationship: RelationshipView): string | undefined {
    if (parent.quarantined || this.recoveryPending(relationship)) return "Current privacy cleanup or quarantine withholds this configuration.";
    if (parent.derivedLabId) { const lab = [relationship.lab, ...(relationship.labHistory ?? [])].find(item => item?.experimentId === parent.derivedLabId); if (!lab?.sourceSnapshot || lab.status !== "promoted" || lab.sourceSnapshot.boundary !== this.labBoundary(relationship)) return "The Lab source changed; review current evidence."; }
    if (parent.derivedInsightId) { const insight = relationship.insights?.find(item => item.insightId === parent.derivedInsightId); if (!insight || insight.status !== "accepted" || insight.sourceRevision !== relationship.revision || JSON.stringify(insight.sourceRefs) !== JSON.stringify(insightRefs(relationship))) return "The insight source changed; review current evidence."; }
    const settings = parent.extensions?.initiative;
    if(settings){const invalid=initiativeSettingsError(settings);if(invalid)return invalid;
      if(relationship.deploymentId){const policy=resolveInitiativePolicy({scope:relationship as UnderstandingScope,configuration:projectExtension("initiative",parent,relationship)!,profile:this.profiles.list(relationship.assistantId).find(item=>item.status==="active"),now:Date.now(),preview:true});if(policy.reasons.includes("contextRestricted")||policy.reasons.includes("invalidScope"))return "Initiative values exceed or conflict with the Assistant's declared numeric bounds. Review the dimensions and profile.";}
    }
    if (settings && Array.isArray(settings.consentRefs) && settings.consentRefs.some(ref => typeof ref !== "string" || !relationship.candidates.some(record => record.candidateId === ref && record.status === "approved" && !record.processingRevoked && !record.suppressed && !this.recovery.denied(relationship.userId, relationship.relationshipId, record.candidateId)))) return "Initiative consent references must resolve to currently approved, available relationship records.";
    return undefined;
  }
  private idempotentReplay(key: string, relationshipId: string, operation: string): AdminResult | undefined { const row = this.database.connection.prepare("SELECT relationship_id AS relationshipId, operation, response_json AS responseJson FROM assistant_relationship_idempotency WHERE idempotency_key = ?").get(key) as { relationshipId: string; operation: string; responseJson: string } | undefined; if (!row) return undefined; if (row.relationshipId !== relationshipId || row.operation !== operation) return { status: 409, body: { code: "idempotency_key_conflict", message: "idempotency key was already used for another relationship operation" } }; return JSON.parse(row.responseJson) as AdminResult; }
  private persistIdempotent(key: string, relationshipId: string, operation: string, result: AdminResult): void { this.database.transaction((tx) => tx.run("INSERT INTO assistant_relationship_idempotency (idempotency_key, relationship_id, operation, response_json) VALUES (?, ?, ?, ?)", key, relationshipId, operation, JSON.stringify(result))); }
  private recoverQueuedInsights(): void {
    if(this.closed||this.insightTasks.size>=2)return;
    for(const relationship of this.relationships.values()){
      const job=relationship.insightJob;
      if(!job||job.status!=="queued"||this.insightTasks.size>=2)continue;
      const current=()=>{const live=this.relationships.get(relationship.relationshipId);return !this.closed&&!!live&&live.status==="active"&&!this.recoveryPending(live)&&this.recovery.journal.currency==='current'&&live.revision===job.sourceRevision&&JSON.stringify(insightRefs(live))===JSON.stringify(job.sourceRefs);};
      this.scheduleInsightJob(relationship.relationshipId,{relationshipId:relationship.relationshipId,revision:job.sourceRevision,candidates:structuredClone(relationship.candidates.filter(r=>!r.processingRevoked&&!this.recovery.denied(relationship.userId,relationship.relationshipId,r.candidateId))),feedback:structuredClone(relationship.feedback??[])},job,current);
    }
  }
  private scheduleInsightJob(relationshipId:string,snapshot:{relationshipId:string;revision:number;candidates:RelationshipRecord[];feedback?:RelationshipFeedback[]},job:InsightJob,authorizationCurrent:()=>boolean): void {
    if(this.closed||this.insightTasks.has(job.jobId)||this.insightTasks.size>=2)return;
    this.insightTasks.add(job.jobId);
    setImmediate(()=>{const started=performance.now();try{
      if(this.closed)return;const current=this.relationships.get(relationshipId);if(current?.insightJob?.jobId!==job.jobId||current.insightJob.status!=="queued")return;
      if(!authorizationCurrent()||current.revision!==job.sourceRevision||JSON.stringify(insightRefs(current))!==JSON.stringify(job.sourceRefs))throw new Error("Analysis sources or authorization changed");
      const proposals=analyzeRelationship(snapshot,job.basisActiveConfigurationId);if(performance.now()-started>job.limits.durationMs)throw new Error("Analysis time limit exceeded");
      const next=structuredClone(current);next.insights=[...(current.insights??[]),...proposals];next.insightJob={...job,status:"completed",revision:job.revision+1,completedAt:new Date().toISOString(),elapsedMs:performance.now()-started};this.persistRelationship(next);this.relationships.set(relationshipId,next);
    }catch(error){const current=this.relationships.get(relationshipId);if(!this.closed&&current?.insightJob?.jobId===job.jobId&&current.insightJob.status==="queued"){current.insightJob={...job,status:"failed",revision:job.revision+1,failure:error instanceof Error?error.message:"Analysis failed",elapsedMs:performance.now()-started};this.persistRelationship(current);}}finally{this.insightTasks.delete(job.jobId);this.recoverQueuedInsights();}});
  }
  handleUserProfile(method: string, operation: string | undefined, actor: string, body: Record<string, unknown>, canUse: (id: string) => boolean): AdminResult { if(this.recovery.journal.currency!=="current"||[...this.relationships.values()].some(r=>r.userId===actor&&this.recoveryPending(r)))return {status:503,body:{code:"recovery_currency_unknown"}};
    if(method!=="GET"&&Array.isArray(body.declarations)&&body.declarations.some(d=>{const value=asObject(d)?.value;return [...this.relationships.values()].some(r=>r.userId===actor&&value!==undefined&&this.recovery.journal.forbidden(actor,r.relationshipId,String(value)));}))return {status:409,body:{code:"revoked_profile_payload"}};
    if(method==="POST"&&operation==="revoke"){
      const profile=this.userProfiles.active(actor);if(!profile||profile.profileId!==body.profileId||profile.revision!==body.expectedRevision||body.expectedActiveRevision!==profile.revision)return {status:409,body:{code:"user_profile_scope_or_revision"}};
      const relationship=[...this.relationships.values()].find(r=>r.userId===actor&&profile.assistantScopes.some(scope=>scope.assistantId===r.assistantId))??{relationshipId:`user-profile:${actor}`,assistantId:profile.assistantScopes[0]?.assistantId??`user-profile:${actor}`,userId:actor,revision:0,status:"active" as const,candidates:[]};
      const result=this.privacy(relationship,{action:"revoke-processing",expectedRevision:relationship.revision,idempotencyKey:`user-profile-revoke:${profile.profileId}:${profile.revision}`,targets:[{kind:"userProfile",id:profile.profileId,revision:profile.revision}]});if(result.status!==200)return result;return {status:200,body:{profiles:this.userProfiles.list(actor),activeStateChanged:true,receipt:result.body.receipt}};
    }
    const result = this.userProfiles.handle(method, operation, actor, body, canUse); if (method !== "GET" && result.status < 400) this.preparedCache.invalidateDependencies([`user-profile:${actor}`]); return result; }
  close(): void { for(const controller of this.labTasks.values())controller.abort();this.closed = true; this.initiativeLab.close(); this.discovery.close(); this.profileBuilder.close(); }
  getActivePersona(assistantId: string, actor: string, authorizedAssistant = false): AssistantPersonaProjection | undefined {
    if(this.recovery.journal.currency!=="current")return undefined;
    const profiles = this.profiles.list(assistantId);
    if (!authorizedAssistant && !profiles.some((profile) => profile.createdBy === actor)) return undefined;
    const active = profiles.find((profile) => profile.status === "active"); if (!active) return undefined;
    const policy = asObject(active.adaptivePersonaPolicy); const dimensions = Array.isArray(policy?.dimensions) ? policy.dimensions : [];
    const allowed = new Set(dimensions.map((dimension) => asObject(dimension)?.key));
    const adaptations = (this.database.connection.prepare("SELECT id, dimension_key AS dimension, proposed_value AS value, evidence_json AS evidence FROM persona_adaptations WHERE assistant_id = ? AND status = 'active' ORDER BY created_at, id").all(assistantId) as { id: string; dimension: string; value: number; evidence: string }[]).filter((adaptation) => allowed.has(adaptation.dimension) && asObject(JSON.parse(adaptation.evidence))?.profileRevision === active.revision).map(({ id, dimension, value }) => ({ id, dimension, value }));
    return { sourceRef: `assistant-profile:${active.profileId}`, sourceRevision: `${active.revision}:adaptations:${createHash("sha256").update(JSON.stringify(adaptations)).digest("hex")}`, corePersona: JSON.stringify(active.corePersona), adaptivePersona: JSON.stringify({ policy: policy ?? { dimensions: [] }, activeAdaptations: adaptations }) };
  }
  initiativeOwner(assistantId:string,relationshipId:string|undefined,actor:string):InitiativeOwner|undefined {
    const relationship=this.resolveRelationship(assistantId,relationshipId,actor);
    if(!relationship?.deploymentId||relationship.status!=="active"||this.recoveryPending(relationship)||this.recovery.journal.currency!=="current")return undefined;
    const parent=[...this.relationshipConfigurations.values()].find(c=>c.relationshipId===relationship.relationshipId&&c.status==="active"&&!c.quarantined),configuration=parent?projectExtension("initiative",parent,relationship):undefined,profile=this.profiles.list(assistantId).find(p=>p.status==="active");
    const evidenceRefs=relationship.candidates.filter(item=>feedbackIsCurrent(item)&&item.status==="approved"&&!item.processingRevoked&&!this.recovery.denied(actor,relationship.relationshipId,item.candidateId,"personalization")&&item.approvedUse?.personalization!==false&&!item.suppressed&&item.audience!=="ownerOnly"&&!hasRetainedRecordConflict(item)&&item.approvedUse?.mention!==false).flatMap(item=>[item.candidateId,`relationship-record:${item.candidateId}:${item.revision}`]);
    evidenceRefs.push(...this.memories.contextRecordIds(assistantId,actor).filter(id=>!this.recovery.denied(actor,relationship.relationshipId,id,"personalization")));
    return {scope:{assistantId,userId:actor,relationshipId:relationship.relationshipId,deploymentId:relationship.deploymentId},...(configuration?{configuration}:{}),...(profile?{profile}:{}),boundary:JSON.stringify([this.contextBoundary(assistantId,relationshipId,actor),this.getActivePersona(assistantId,actor,true)?.sourceRevision]),consentCurrent:!!parent&&this.extensionActivationDenial(parent,relationship)===undefined,evidenceRefs};
  }
  automaticMemoryAllowed(assistantId:string,relationshipId:string,actor:string,content?:string):boolean{const r=this.resolveRelationship(assistantId,relationshipId,actor);return !!r&&r.status==='active'&&!r.collectionStopped&&!this.recoveryPending(r)&&this.recovery.journal.currency==='current'&&(!content||!this.recovery.journal.forbidden(actor,relationshipId,content));}
  conversationRelationshipId(assistantId:string,relationshipId:string|undefined,actor:string):string|null{return this.resolveRelationship(assistantId,relationshipId,actor)?.relationshipId??null;}
  private resolveRelationship(assistantId: string, relationshipId: string | undefined, actor: string): RelationshipView | undefined {
    const eligible = [...this.relationships.values()].filter(item => item.assistantId === assistantId && item.userId === actor);
    return relationshipId ? eligible.find(item => item.relationshipId === relationshipId) : eligible.length === 1 ? eligible[0] : undefined;
  }
  contextBoundary(assistantId: string, relationshipId: string | undefined, actor: string, includeConfigurations=true): string {
    const relationship = this.resolveRelationship(assistantId, relationshipId, actor);
    const configurations = [...this.relationshipConfigurations.values()].filter(item => item.relationshipId === relationship?.relationshipId && item.status === "active").map(item => [item.configurationId,item.revision]);
    const memory = this.memories.contextBoundaryRows(assistantId,actor);
    return createHash("sha256").update(JSON.stringify([this.recovery.epoch(),actor,assistantId,relationship?.relationshipId,relationship?.revision,this.userProfiles.boundary(actor),includeConfigurations?configurations:[],memory,relationship?.candidates.filter(item=>item.discoveryFeedback).map(item=>[item.candidateId,feedbackIsCurrent(item)])])).digest("hex");
  }
  private relationshipContextRecords(relationship:RelationshipView,actor:string,assistantId:string):RelationshipContextRecord[]{
    const memories = this.memories.contextRecords(assistantId,actor).filter(m=>(!m.provenance.relationshipId||m.provenance.relationshipId===relationship.relationshipId)&&!this.recovery.denied(actor,relationship.relationshipId,m.id,"personalization")); if (memories.length > 256 || relationship.candidates.length > 256) throw new Error("Relationship projection exceeds bounded review capacity");
    const records: RelationshipContextRecord[] = relationship.status === "skipped" ? [] : relationship.candidates.filter(item=>feedbackIsCurrent(item)).map(item => ({ id:item.candidateId, content:item.processingRevoked||this.recovery.denied(actor,relationship.relationshipId,item.candidateId)?"":recordContextContent(item), revision:item.revision, sourceFamily:item.sourceFamily, status:item.status, use:item.contextUse ?? "relevant", personalization:!item.processingRevoked&&!this.recovery.denied(actor,relationship.relationshipId,item.candidateId,"personalization")&&item.approvedUse?.personalization !== false && !item.suppressed && item.audience !== "ownerOnly" && !hasRetainedRecordConflict(item), mention:item.approvedUse?.mention !== false, uncertainty:item.uncertainty }));
    if (relationship.status !== "skipped") records.push(...memories.map(item => item.provenance.gameEpisodeId?gameMemoryContextRecord(item):({ id:item.id,memoryRecord:true,content:item.provenance.visualEpisodeId?`Past unverified model visual interpretation at ${item.provenance.visualOccurredAt}; not a user statement or current sight. ${item.content} ${(item.provenance.visualUncertainty as string[]).filter(value=>value!=='Unverified sampled appearance; model confidence is uncalibrated. Tentative inference is not retained by this transformation.').map(value=>'Uncertainty: '+value).join('; ')} Limitations: ${(item.provenance.visualLimitations as string[]).filter(value=>!['Raw media is not retained.','Capture interval includes host clock-mapping uncertainty; its upper bound is not an exact event time.'].includes(value)).join('; ')}.`:item.content,revision:Number(item.lifecycle.revision),sourceFamily:String(item.provenance.visualSourceFamily ?? item.provenance.source ?? item.id),status:"approved",use:item.provenance.correctionOf ? "correction" as const : "relevant" as const,personalization:true,mention:true,...(item.provenance.visualEpisodeId?{expiresAt:String(item.provenance.visualExpiresAt),visualObservation:true}:{}) })));
    records.push(...this.userProfiles.records(actor, assistantId).filter(r=>!this.recovery.denied(actor,relationship.relationshipId,r.id.split(":")[1]!,"personalization")));
    return records;
  }
  private labBoundary(relationship:RelationshipView):string{return createHash("sha256").update(JSON.stringify([this.contextBoundary(relationship.assistantId,relationship.relationshipId,relationship.userId,false),this.getActivePersona(relationship.assistantId,relationship.userId,true)?.sourceRevision])).digest("hex");}
  private labSnapshot(relationship:RelationshipView,selfContext:RuntimeSelfContext):LabSnapshot{
    const active=[...this.relationshipConfigurations.values()].find(c=>c.relationshipId===relationship.relationshipId&&c.status==="active"),profileProjection=this.getActivePersona(relationship.assistantId,relationship.userId,true);
    return {boundary:this.labBoundary(relationship),records:this.relationshipContextRecords(relationship,relationship.userId,relationship.assistantId),profileRevision:profileProjection?.sourceRevision??"unselected",relationshipRevision:`${relationship.relationshipId}:${relationship.revision}`,configurationRevision:active?`${active.configurationId}:${active.revision}`:"default:1",configurationId:active?.configurationId??null,controls:{...(active?.controls??relationshipControlDefaults)},representation:active?.representation??"recordOriented",...(profileProjection?{profileProjection}:{}),selfContext:{...structuredClone(selfContext),endpointScope:"none",endpointId:null,limitations:[...selfContext.limitations,"Isolated Lab: no physical input, speech delivery, tools or memory mutation."]},assistantId:relationship.assistantId,relationshipId:relationship.relationshipId,subjectId:relationship.userId};
  }
  private recoverPartialLabs(): void {
    if(this.closed||this.labTasks.size)return;
    for(const relationship of this.relationships.values()){
      const lab=relationship.lab;if(!lab||lab.status!=="partial"||!lab.activePhase||this.labTasks.size)continue;
      const current=()=>{const live=this.relationships.get(relationship.relationshipId),activeId=[...this.relationshipConfigurations.values()].find(c=>c.relationshipId===relationship.relationshipId&&c.status==="active")?.configurationId??null;return !this.closed&&!!live&&live.status==="active"&&this.recovery.journal.currency==='current'&&live.lab?.experimentId===lab.experimentId&&this.labBoundary(live)===lab.sourceSnapshot.boundary&&activeId===lab.sourceSnapshot.configurationId;};
      this.scheduleLabExecution(relationship.relationshipId,lab,lab.activePhase,current);
    }
  }
  private scheduleLabExecution(relationshipId:string,lab:RelationshipLab,phase:'comparison'|'heldOut',authorizationCurrent:()=>boolean): void {
    if(this.closed||this.labTasks.has(lab.experimentId))return;
    const controller=new AbortController(),snapshot=structuredClone(lab);this.labTasks.set(lab.experimentId,controller);lab.status="running";lab.activePhase=phase;lab.revision++;this.persistRelationship(this.relationships.get(relationshipId)!);
    const current=()=>{const rel=this.relationships.get(relationshipId),activeId=[...this.relationshipConfigurations.values()].find(c=>c.relationshipId===relationshipId&&c.status==="active")?.configurationId??null;const valid=!this.closed&&authorizationCurrent()&&rel?.lab?.experimentId===lab.experimentId&&rel.lab.status==="running"&&this.labBoundary(rel)===snapshot.sourceSnapshot.boundary&&activeId===snapshot.sourceSnapshot.configurationId;if(!valid)controller.abort();return valid;};
    setImmediate(()=>{void executeRelationshipLab(snapshot,this.labRuntime(),phase,controller.signal,current,result=>{const rel=this.relationships.get(relationshipId);if(!rel||!current())return;const field=phase==="comparison"?"comparison":"heldOut";const comparison=rel.lab![field]??{experimentId:lab.experimentId,status:"partial" as const,resultCount:0,results:[],heldOutExcluded:phase==="comparison"?lab.heldOutScenarioIds:[],variability:{},limitations:[]};comparison.results.push(result);comparison.resultCount=comparison.results.filter(r=>r.status!=="failed").length;rel.lab![field]=comparison;this.persistRelationship(rel);}).then(comparison=>{const rel=this.relationships.get(relationshipId);if(this.closed||rel?.lab?.experimentId!==lab.experimentId||rel.lab.status!=="running")return;if(!current()){rel.lab.status="cancelled";rel.lab.failure="Lab dependencies or authorization became stale; no automatic replay is permitted";delete rel.lab.activePhase;rel.lab.revision++;this.persistRelationship(rel);return;}rel.lab[phase==="comparison"?"comparison":"heldOut"]=comparison;rel.lab.status=comparison.status;delete rel.lab.activePhase;rel.lab.revision++;this.persistRelationship(rel);}).catch(()=>{const rel=this.relationships.get(relationshipId);if(!this.closed&&rel?.lab?.experimentId===lab.experimentId&&rel.lab.status==="running"){rel.lab.status="failed";rel.lab.failure="Pinned Lab execution failed; review retained partial results";delete rel.lab.activePhase;rel.lab.revision++;this.persistRelationship(rel);}}).finally(()=>this.labTasks.delete(lab.experimentId));});
  }
  getPreparedRelationshipContext(assistantId: string, relationshipId: string | undefined, actor: string, options: { userInput?: string; audienceScope?: "authenticatedSession" | "unknown"; inferenceSessionId?:string; expressionWarmth?:number;activityRecords?:readonly RelationshipContextRecord[] } = {}): CompiledRelationshipContext | undefined {
    if(this.recovery.journal.currency!=="current")return undefined;
    const ownedRelationship = this.resolveRelationship(assistantId, relationshipId, actor);
    if (!ownedRelationship && (relationshipId || this.userProfiles.boundary(actor) === "unmapped")) return undefined;
    const relationship: RelationshipView = ownedRelationship ?? {relationshipId:`user-profile-subset:${assistantId}:${actor}`,assistantId,userId:actor,revision:0,status:"active",candidates:[]};
    const active = [...this.relationshipConfigurations.values()].find(item => item.relationshipId === relationship.relationshipId && item.status === "active" && !item.quarantined && !this.recoveryPending(relationship));
    const profile = this.profiles.list(assistantId).find(item => item.status === "active");
    const profileRevision = `${profile?.profileId ?? "unselected"}:${profile?.revision ?? 0};user-profile:${this.userProfiles.boundary(actor)}`;
    const key = createHash("sha256").update(JSON.stringify([this.contextBoundary(assistantId,relationshipId,actor),profileRevision,options,relationship.deploymentId?this.discovery.selectionRevision(relationship as UnderstandingScope,options.inferenceSessionId):0])).digest("hex");
    // Rebuild near-expiry cache entries before admitting a normal inference turn.
    // Actual feedback expiry below and active-turn invalidation remain authoritative.
    const minimumRemainingMs = options.inferenceSessionId ? 10_000 : 0;
    const cached = this.preparedCache.get(key); if (cached && Date.parse(cached.freshUntil) > Date.now() + minimumRemainingMs) return cached;
    const activity=options.activityRecords??[];if(activity.length>4)throw Error("Pending activity context exceeds bounded allocation");
    const records=[...this.relationshipContextRecords(relationship,actor,assistantId),...activity];
    const view = compileRelationshipContext({ records,userInput:options.userInput ?? "",audienceScope:options.audienceScope ?? "unknown",profileRevision,relationshipRevision:`${relationship.relationshipId}:${relationship.revision}`,configurationRevision:active ? `${active.configurationId}:${active.revision}` : "default:1",controls:{...(active?.controls ?? relationshipControlDefaults),...(options.expressionWarmth!==undefined?{warmth:options.expressionWarmth}:active?.extensions?.initiative?{warmth:Number(asObject(active.extensions.initiative.dimensions)?.warmth)/11}:{})},representation:active?.representation??"recordOriented" });
    const feedbackExpiry=relationship.candidates.filter(item=>feedbackIsCurrent(item)&&item.discoveryFeedback?.until).map(item=>Date.parse(item.discoveryFeedback!.until!));
    if(feedbackExpiry.length)view.freshUntil=new Date(Math.min(Date.parse(view.freshUntil),...feedbackExpiry)).toISOString();
    if(relationship.deploymentId&&active?.extensions?.understanding){const enrichment=this.discovery.select(relationship as UnderstandingScope,options.userInput??"",options.audienceScope??"unknown",view.budget.maximumBytes-view.budget.usedBytes,options.inferenceSessionId);appendDiscoveryContext(view,enrichment);}
    this.preparedCache.set(key,view,[`user-profile:${actor}`,relationship.relationshipId,...records.map(record=>record.id)]); return view;
  }
  noteDiscoveryRequest(assistantId:string,relationshipId:string|undefined,actor:string,sessionId:string,ids:string[]):void {
    const relationship=this.resolveRelationship(assistantId,relationshipId,actor);if(relationship?.deploymentId)this.discovery.noteRequest(relationship as UnderstandingScope,sessionId,ids);
  }
  handle(method: string, path: string, actor: string, body: unknown = {}, authorizedAssistant = false, runtimeContext?: RuntimeSelfContext, authorizationCurrent: () => boolean = () => true): AdminResult {
    const result = this.handleInternal(method, path, actor, body, authorizedAssistant, runtimeContext, authorizationCurrent);
    return { ...result, body: legacyConfigurationView(result.body) as Record<string, unknown> };
  }
  private handleInternal(method: string, path: string, actor: string, body: unknown, authorizedAssistant: boolean, runtimeContext: RuntimeSelfContext | undefined, authorizationCurrent: () => boolean): AdminResult {
    if (method === "GET" && path === "/api/admin/v1/capabilities") return { status: 200, body: { capabilities: administrationCapabilities(), grantsAuthority: false } };
    const parts = path.split("/").filter(Boolean);
    if(this.recovery.journal.currency!=="current"&&parts[7]!=="privacy")return {status:503,body:{code:"recovery_currency_unknown",message:"Stored state quarantined until current recovery safety evidence is restored. Ordinary unpersonalized conversation remains available."}};
    if (parts[0] !== "api" || parts[1] !== "admin" || parts[2] !== "v1" || parts[3] !== "assistants") return { status: 404, body: { code: "not_found", message: "not found" } };
    let input: Record<string, unknown> = {};
    if (parts[5] !== "memories" && parts[5] !== "adaptations" && parts[5] !== "import" && parts[5] !== "relationships") {
      try { input = validateAdminDraft(body); } catch (error) { return { status: 422, body: { code: "invalid_draft", message: error instanceof Error ? error.message : "invalid administration draft" } }; }
    }
    if (method === "POST" && parts.length === 4) { const assistantId = randomUUID(); const profile = profileFor(assistantId, randomUUID(), 1, input, actor); this.profiles.create(profile); return { status: 201, body: { assistantId, activeRevision: null, profile } }; }
    const assistantId = parts[4];
    if (!assistantId) return { status: 422, body: { code: "invalid_request", message: "assistant id required" } };
    const profiles = this.profiles.list(assistantId);
    if (!profiles.length || !(authorizedAssistant || profiles.some((profile) => profile.createdBy === actor))) return { status: 404, body: { code: "not_found", message: "assistant not found" } };
    if (parts[5] === "relationships") {
      if (method === "GET" && parts.length === 6) return { status: 200, body: { assistantId, relationships: [...this.relationships.values()].filter((item) => item.assistantId === assistantId && item.userId === actor).map((item) => structuredClone(item)) } };
      if (method === "POST" && parts.length === 6) { const raw = asObject(body); if (!raw || Object.keys(raw).some(key=>key!=="userId") || (raw.userId !== undefined && (typeof raw.userId!=="string" || !raw.userId.trim()))) return {status:422,body:{code:"unsupported_relationship_identity",message:"One authenticated subject is required; group identity is unsupported"}}; const userId = typeof raw.userId === "string" ? raw.userId : actor; if (userId !== actor) return { status: 403, body: { code: "relationship_scope_denied", message: "relationship scope is not owned by this session" } }; const existing = [...this.relationships.values()].find(item=>item.assistantId===assistantId&&item.userId===actor); if(existing)return {status:200,body:{relationship:structuredClone(existing)}}; const identity = validUuid(actor) ? this.userProfiles.establish(actor) : null; const relationship: RelationshipView = { ...(identity ? {deploymentId:identity.deploymentId} : {}), relationshipId: randomUUID(), assistantId, userId, revision: 1, status: "active", candidates: [], feedback: [], insights: [] }; this.relationships.set(relationship.relationshipId, relationship); this.persistRelationship(relationship); return { status: 201, body: { relationship: structuredClone(relationship) } }; }
      const relationshipId = parts[6]; const relationship = relationshipId ? this.relationships.get(relationshipId) : undefined;
      if (!relationship || relationship.assistantId !== assistantId || relationship.userId !== actor) return { status: 404, body: { code: "not_found", message: "relationship not found" } };
      if (!relationshipId) return { status: 404, body: { code: "not_found", message: "relationship not found" } };
      if(this.recoveryPending(relationship)&&parts[7]!=="privacy"&&!(parts[7]==="understanding"&&parts[8]==="v1"&&["forgetTopic","excludeSource","rejectHypothesis","suppressCandidate"].includes(String(asObject(body)?.decision))))return {status:503,body:{code:"privacy_cleanup_pending",message:"Affected use is withheld. Retry the recorded privacy operation to complete cleanup."}};
      if ((parts[7] === "initiative" || parts[7] === "understanding") && parts[8] === "v1" && parts.length === 9 && method === "POST") {
        if(parts[7]==="initiative"&&asObject(body)?.operation==="compare"){
          const request=asObject(body)!;
          if(!initiativeComparisonValidator.validate('https://lifestream.dev/contracts/initiative-api/1.0.0#/$defs/ComparisonRequest',request).valid)return extensionError(422,'invalid_extension_request','Unsupported comparison request.');
          const parent=this.relationshipConfigurations.get(String(request.configurationId));
          if(!parent||parent.relationshipId!==relationshipId||parent.quarantined||!parent.extensions?.initiative)return extensionError(404,'configuration_unavailable','Select an available Initiative revision in this relationship.');
          if(!authorizationCurrent())return extensionError(403,'current_scope_required','Current authorization is required.');
          try{
            const entry=this.initiativeLab.readOrStart(JSON.stringify([actor,assistantId,relationshipId,parent.configurationId]),this.contextBoundary(assistantId,relationshipId,actor),parent.extensions.initiative);
            if(entry.error)return extensionError(409,'initiative_lab_failed',entry.error);
            const report=entry.report;
            return {status:report?200:202,body:{schemaVersion:'1.0.0',relationshipId,operation:'compare',activeConfigurationId:([...this.relationshipConfigurations.values()].find(c=>c.relationshipId===relationshipId&&c.status==="active"&&!c.quarantined)?.configurationId??null),records:report?.records??[],explanations:report?[...report.explanations,{code:'initiative_lab_basis',summary:`Selected revision ${parent.revision}; hypothetical settings projection only. Reference permissions are synthetic. Current live consent, Assistant bounds, speech and model quality require their own verification.`,sourceRefs:[`relationship-configuration:${parent.configurationId}:${parent.revision}`,`settings:${entry.settingsDigest}`]}]:[{code:'initiative_lab_running',summary:'Pinned synthetic comparison is running in isolated storage. Check results shortly. No live output or settings change occurs.',sourceRefs:[]}],activeStateChanged:false,executionMode:'simulation',nextCursor:null,delivery:null}};
          }catch{return extensionError(409,'initiative_lab_busy','One isolated Initiative comparison is already running. Retry after it finishes.');}
        }
        if(parts[7]==="understanding" && !["inspect","draft","preview","activate","rollback"].includes(String(asObject(body)?.operation))) {
          if(!relationship.deploymentId)return extensionError(409,"identity_mapping_required","A current deployment identity is required.");
          return this.discovery.handle(relationship as UnderstandingScope,body,authorizationCurrent);
        }
        const result=handleExtensionConfiguration({ database: this.database, kind: parts[7], scope: relationship, request: body, defaults: relationshipControlDefaults,
          current: () => authorizationCurrent() && !this.recoveryPending(relationship),
          activationDenial: parent => this.extensionActivationDenial(parent, relationship), reload: () => this.reloadRecovery(),
          ...(parts[7]==="initiative"&&relationship.deploymentId?{reviewExplanations:(parent:RelationshipConfiguration|undefined)=>initiativePolicyExplanations(resolveInitiativePolicy({scope:relationship as UnderstandingScope,...(parent?{configuration:projectExtension("initiative",parent,relationship)!}:{}),profile:this.profiles.list(assistantId).find(item=>item.status==="active"),now:Date.now(),preview:true,previewConsentCurrent:!!parent&&this.extensionActivationDenial(parent,relationship)===undefined}))}:{}) });
        if(parts[7]==="understanding"&&asObject(body)?.operation==="inspect"&&result.status===200&&relationship.deploymentId){const records=result.body.records as unknown[];result.body.records=[...records,...this.discovery.records(relationship as UnderstandingScope)].slice(0,128);(result.body.explanations as unknown[]).push({code:"bounded_history",summary:"At most 128 configuration, current derived and recent work records are shown. Supplied-source attribution is implemented; optional model analysis requires separate provider-priority qualification.",sourceRefs:[]});}
        return result;
      }
      if(parts[7]==="privacy"&&parts[8]==="retry"&&parts.length===9&&method==="POST"){
        const intent=this.recovery.journal.snapshot().intents.find(i=>i.operationId===asObject(body)?.operationId&&i.actor===actor&&i.relationshipId===relationshipId);if(!intent)return {status:404,body:{code:"privacy_operation_unavailable"}};try{const receipt=this.recovery.apply(intent);this.reloadRecovery();return {status:200,body:{receipt}};}catch{return {status:202,body:{receipt:{operationId:intent.operationId,action:intent.action,status:"partial",retryRequired:true}}};}
      }
      if(parts[7]==="privacy"&&parts[8]==="preview"&&parts.length===9&&method==="POST"){try{return {status:200,body:{preview:this.recovery.prepare(relationship,asObject(body)??{}),effectsApplied:false}};}catch(error){return {status:409,body:{code:"privacy_preview_rejected",message:error instanceof Error?error.message:"Invalid privacy preview"}};}}
      if(parts[7]==="privacy"&&parts.length===8){if(method==="GET")return {status:200,body:this.recovery.view(relationship)};if(method==="POST")return this.privacy(relationship,asObject(body)??{});}
      if(method!=="GET"&&parts[7]==="profile-builder"){
        const raw=asObject(body)??{},uploads=Array.isArray(raw.files)?raw.files:[];
        if(relationship.collectionStopped&&parts.length!==8&&!["cancel","review","admit"].includes(parts[parts.length-1]!))return {status:409,body:{code:"collection_stopped"}};
        if(uploads.some(value=>{const u=asObject(value);return typeof u?.content==="string"&&this.recovery.journal.forbidden(actor,relationshipId,u.content,createHash("sha256").update(u.content).digest("hex"));}))return {status:409,body:{code:"revoked_source_import"}};
      }
      if(parts[7]==="candidates"&&method==="POST"&&parts.length===8&&typeof asObject(body)?.content==="string"&&this.recovery.journal.forbidden(actor,relationshipId,asObject(body)!.content as string))return {status:409,body:{code:"revoked_source_import"}};
      if(parts[7]==="readiness"){
        try {
          if(method==="GET"&&parts.length===8)return {status:200,body:readinessView(relationship)};
          if(method==="GET"&&parts.length===10&&parts[8]==="datasets")return {status:200,body:{dataset:exportReadiness(relationship,parts[9]!)}};
          if(method==="POST"&&parts.length===9){const raw=asObject(body)??{};
            if(parts[8]==="route"||parts[8]==="simulate-route")return {status:200,body:routeReadiness(relationship,String(raw.artifactId),String(raw.artifactRevision),runtimeContext?.audienceScope==="authenticatedSession"?"private":"unknown",parts[8]==="simulate-route"&&raw.syntheticOnly===true)};
            const key=typeof raw.idempotencyKey==="string"?raw.idempotencyKey:"",operation=`readiness:${parts[8]}`;if(!key||key.length>200)return {status:422,body:{code:"invalid_idempotency_key"}};
            const replay=this.idempotentReplay(key,relationshipId,operation);if(replay)return replay;
            const applied=applyReadiness(relationship,parts[8]!,raw),next={...relationship,...applied.owner},result={status:200,body:applied.result};
            this.database.transaction(tx=>{tx.run("UPDATE assistant_relationships SET payload_json=? WHERE relationship_id=?",JSON.stringify(next),relationshipId);tx.run("INSERT INTO assistant_relationship_idempotency (idempotency_key,relationship_id,operation,response_json) VALUES (?,?,?,?)",key,relationshipId,operation,JSON.stringify(result));});this.relationships.set(relationshipId,next);this.preparedCache.invalidateDependencies([relationshipId]);return result;
          }
        }catch(error){return {status:409,body:{code:"readiness_rejected",message:error instanceof Error?error.message:"Readiness operation rejected"}};}
        return {status:404,body:{code:"not_found"}};
      }
      if (parts[7] === "records" && method === "GET" && parts.length === 8) return { status: 200, body: { relationship: structuredClone(relationship), overview: recordOverview(relationship.candidates), identity: this.userProfiles.identity(actor), contract: relationship.deploymentId ? {schemaVersion:"1.0.0",relationshipId,assistantId,userId:actor,deploymentId:relationship.deploymentId,revision:relationship.revision,lifecycle:relationship.status==="active"?"active":"draft",recordRefs:relationship.candidates.map(item=>`relationship-record:${item.candidateId}:${item.revision}`),configurationRevision:[...this.relationshipConfigurations.values()].find(item=>item.relationshipId===relationshipId&&item.status==="active")?.revision??1,profileSubsetRefs:this.userProfiles.records(actor,assistantId).map(item=>`${item.id}:${item.revision}`),consentRefs:[],sourceBoundary:[`authenticated-principal:${actor}`]} : null, legacyMapping:relationship.deploymentId?"explicit":"unmapped historical or fixture scope", activeConfiguration: [...this.relationshipConfigurations.values()].find(item=>item.relationshipId===relationshipId&&item.status==="active") ?? null } };
      if (parts[7] === "export" && method === "GET" && parts.length === 8) return { status: 200, body: { scope: { assistantId, userId: actor, relationshipId }, relationship: structuredClone(relationship), grantsIncluded: false, externalCopiesRevocable: false } };
      if (parts[7] === "records" && parts[9] === "operations" && parts.length === 10 && method === "POST") {
        const raw=asObject(body) ?? {}, key=typeof raw.idempotencyKey === "string" ? raw.idempotencyKey : "";
        if (!key || key.length > 200) return {status:422,body:{code:"invalid_idempotency_key"}};
        const operation=`record:${parts[8]}:${String(raw.operation)}`, replay=this.idempotentReplay(key,relationshipId,operation); if(replay)return replay;
        if(raw.expectedRevision!==relationship.revision)return {status:409,body:{code:"relationship_revision_conflict"}};
        if(raw.operation==="forget")return this.privacy(relationship,{action:"forget-derived-information",expectedRevision:raw.expectedRevision,idempotencyKey:key,targets:[{kind:"record",id:parts[8],revision:raw.expectedRecordRevision}]});
        try {
          const applied=applyRecordOperation(relationship.candidates,parts[8]!,{...raw,assistantId,relationshipId},actor);
          const sourceIntent=["correct","supersede","split","merge"].includes(String(raw.operation))?this.recovery.journal.admit(this.recovery.prepare(relationship,{action:"revoke-processing",expectedRevision:relationship.revision,idempotencyKey:`source-change:${createHash("sha256").update(key).digest("hex")}`,targets:[{kind:"record",id:parts[8],revision:raw.expectedRecordRevision},...(raw.operation==="merge"?[{kind:"record",id:raw.otherRecordId,revision:raw.otherRecordRevision}]:[])]})):undefined;
          const next={...relationship,candidates:applied.records,revision:relationship.revision+1};
          const result={status:200,body:{relationship:structuredClone(next),affectedIds:applied.affectedIds}};
          this.database.transaction(tx=>{tx.run("UPDATE assistant_relationships SET payload_json=? WHERE relationship_id=?",JSON.stringify(next),relationshipId);tx.run("INSERT INTO assistant_relationship_idempotency (idempotency_key,relationship_id,operation,response_json) VALUES (?,?,?,?)",key,relationshipId,operation,JSON.stringify(result));});
          this.relationships.set(relationshipId,next);this.preparedCache.invalidateDependencies([relationshipId,...applied.affectedIds]);if(sourceIntent){this.recovery.apply(sourceIntent);this.reloadRecovery();return {status:200,body:{...result.body,relationship:structuredClone(this.relationships.get(relationshipId))}};}return result;
        } catch(error) { if(error instanceof RecordOperationError)return {status:error.status,body:{code:"record_operation_rejected",message:error.message}};throw error; }
      }
      if (parts[7] === "profile-builder") { const result=this.profileBuilder.handle(method, parts.slice(8), actor, { userId: actor, assistantId, relationshipId, revision: relationship.revision }, body, (candidate) => {
        if(this.recovery.journal.forbidden(actor,relationshipId,candidate.value,candidate.sourceDigest))throw new Error("Current source tombstone denies stale admission");
        const existing = relationship.candidates.find((item) => item.candidateId === candidate.candidateId);
        if (existing) {
          const reviewedRevision = candidate.revision - (candidate.status === "admitted" ? 1 : 0);
          if (existing.status !== "approved" || existing.revision !== 1 || existing.builder?.revision !== reviewedRevision || existing.builder.sourceDigest !== candidate.sourceDigest) throw new Error("Target candidate changed after admission; stale bootstrap cannot restore it");
          return;
        }
        if (candidate.status === "admitted") throw new Error("An admitted target was removed; bootstrap cannot recreate forgotten context");
        const admitted: RelationshipCandidate = { candidateId: candidate.candidateId, content: `${candidate.key}: ${candidate.value}`, source: `selected-file:${candidate.sourceDigest}:${candidate.locator}`, sourceFamily: candidate.sourceFamily, uncertainty: candidate.uncertainty, status: "approved", revision: 1, contextUse: "relevant", builder: structuredClone(candidate), approvedUse: candidate.approvedUse, evidenceBasis: candidate.evidenceBasis };
        const next = { ...relationship, status: "active" as const, revision: relationship.revision + 1, candidates: [...relationship.candidates, admitted] };
        this.database.connection.prepare("INSERT OR REPLACE INTO assistant_relationships (relationship_id, assistant_id, user_id, payload_json) VALUES (?, ?, ?, ?)").run(next.relationshipId, next.assistantId, next.userId, JSON.stringify(next));
        return () => { Object.assign(relationship, next); };
      });if(method==="POST"&&parts.length===8&&result.status<400&&relationship.collectionStopped){relationship.collectionStopped=false;this.persistRelationship(relationship);}return result;}
      if (parts[7] === "configurations" && parts.length === 8 && !(method === "POST" && asObject(body)?.action === "reset")) {
        const configurations = [...this.relationshipConfigurations.values()].filter((item) => item.relationshipId === relationshipId).sort((a, b) => a.revision - b.revision);
        if (method === "GET") return { status: 200, body: { relationshipId, configurations: structuredClone(configurations), controls: relationshipControlInventory() } };
        if (method === "POST") { const raw = asObject(body); const key = typeof raw?.idempotencyKey === "string" ? raw.idempotencyKey.trim() : ""; if (!key || key.length > 200) return { status: 422, body: { code: "invalid_idempotency_key", message: "a bounded idempotencyKey is required" } }; const replay = this.idempotentReplay(key, relationshipId, "relationship.configuration.create"); if (replay) return replay; const preset = raw?.preset; if (typeof preset !== "string" || !(preset in relationshipPresets)) return { status: 422, body: { code: "invalid_relationship_configuration", message: "preset must be balanced, concise or coaching" } }; let controls: Record<string, number>; try { controls = validateRelationshipControls(raw && "controls" in raw ? raw.controls : relationshipPresets[preset as RelationshipConfiguration["preset"]]); } catch (error) { return { status: 422, body: { code: "invalid_relationship_configuration", message: error instanceof Error ? error.message : "invalid relationship controls" } }; } if(configurations.length>=128 || raw?.name!==undefined && (typeof raw.name!=="string" || !raw.name.trim() || raw.name.length>80))return {status:422,body:{code:"configuration_capacity_or_name"}}; const latest = configurations.at(-1); const configuration: RelationshipConfiguration = { name: typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim().slice(0,80) : `${preset} ${(latest?.revision ?? 0) + 1}`, basisActiveConfigurationId: configurations.find(item=>item.status==="active")?.configurationId ?? null, configurationId: randomUUID(), relationshipId, revision: (latest?.revision ?? 0) + 1, status: "draft", preset: preset as RelationshipConfiguration["preset"], controls, createdAt: new Date().toISOString(), createdBy: actor, supersedes: configurations.find((item) => item.status === "active")?.configurationId }; this.relationshipConfigurations.set(configuration.configurationId, configuration); this.persistRelationshipConfiguration(configuration); const result = { status: 201, body: { configuration: structuredClone(configuration), previewOnly: true, requiresActivation: true } }; this.persistIdempotent(key, relationshipId, "relationship.configuration.create", result); return result; }
      }
      if (parts[7] === "effective-context" && method === "GET" && parts.length === 8) {
        const active = [...this.relationshipConfigurations.values()].find(item=>item.relationshipId===relationshipId&&item.status==="active") ?? null;
        const view = this.getPreparedRelationshipContext(assistantId,relationshipId,actor,{audienceScope:runtimeContext?.audienceScope ?? "unknown"})!;
        return {status:200,body:{relationshipId,activeConfiguration:active,approvedBaseline:view.selections.filter(item=>item.lane!=="relevant"),omissions:view.omissions,sourceRevisions:view.sourceRevisions,compilerRevision:view.compilerRevision,representationRevision:view.representationRevision,budget:view.budget,freshUntil:view.freshUntil,limitations:[...view.limitations,"No task is supplied to this metadata-only view; inspect an explicit request to observe task-dependent selection."]}};
      }
      if (parts[7] === "effective-request" && method === "POST" && parts.length === 8) {
        const raw=asObject(body),userInput=typeof raw?.userInput==="string"&&raw.userInput.trim()?raw.userInput.trim():"Inspector preview request";
        const view=this.getPreparedRelationshipContext(assistantId,relationshipId,actor,{userInput,audienceScope:runtimeContext?.audienceScope ?? "unknown"})!;
        const profileProjection=this.getActivePersona(assistantId,actor,authorizedAssistant);
        const request=buildCanonicalPrompt({assistantId,sessionId:`inspector-${actor}`,interactionId:randomUUID(),endpointId:runtimeContext?.endpointId ?? null,userInput,preparedRelationshipContext:view,...(runtimeContext?{runtimeSelfContext:runtimeContext}:{}),...(profileProjection?{profileProjection}: {})});
        return {status:200,body:{relationshipId,preparedRequest:{scope:request.scope,manifest:request.manifest,preparedMemory:request.manifest.sections.find(section=>section.kind==="preparedMemory"),selections:view.selections,omissions:view.omissions,compilerRevision:view.compilerRevision,representationRevision:view.representationRevision,budget:view.budget},observedInferenceResponse:false,limitations:view.limitations}};
      }
      if (method === "GET" && parts.length === 7) return { status: 200, body: { relationship: structuredClone(relationship) } };
      if (method === "POST" && parts.length === 8 && parts[7] === "skip") { const raw = asObject(body); const key = typeof raw?.idempotencyKey === "string" ? raw.idempotencyKey.trim() : ""; if (!key || key.length > 200) return { status: 422, body: { code: "invalid_idempotency_key", message: "a bounded idempotencyKey is required" } }; const replay = this.idempotentReplay(key, relationshipId, "relationship.skip"); if (replay) return replay; if (typeof raw?.expectedRevision !== "number" || raw.expectedRevision !== relationship.revision) return { status: 409, body: { code: "relationship_revision_conflict", message: "relationship is stale or missing its expected revision" } }; relationship.status = "skipped"; relationship.revision += 1; this.persistRelationship(relationship); const result = { status: 200, body: { relationship: structuredClone(relationship), skipped: true } }; this.persistIdempotent(key, relationshipId, "relationship.skip", result); return result; }
      if (method === "POST" && parts.length === 8 && parts[7] === "candidates") { const raw = asObject(body); const key = typeof raw?.idempotencyKey === "string" ? raw.idempotencyKey.trim() : ""; if (!key || key.length > 200) return { status: 422, body: { code: "invalid_idempotency_key", message: "a bounded idempotencyKey is required" } }; const replay = this.idempotentReplay(key, relationshipId, "relationship.candidate.create"); if (replay) return replay; if (typeof raw?.expectedRevision !== "number" || raw.expectedRevision !== relationship.revision) return { status: 409, body: { code: "relationship_revision_conflict", message: "relationship is stale or missing its expected revision" } }; const content = typeof raw?.content === "string" ? raw.content.trim() : ""; const source = typeof raw?.source === "string" ? raw.source.trim() : ""; const sourceFamily = typeof raw?.sourceFamily === "string" ? raw.sourceFamily.trim() : ""; const uncertainty = raw?.uncertainty; if (!content || content.length > 4000 || !source || !sourceFamily || !["low", "medium", "high"].includes(String(uncertainty))) return { status: 422, body: { code: "invalid_relationship_candidate", message: "content, source, sourceFamily and uncertainty are required" } }; if (raw?.contextUse !== undefined && !["baseline","correction","relevant"].includes(String(raw.contextUse))) return { status: 422, body: { code: "invalid_context_lane" } }; if (raw?.category !== undefined && !recordCategories.includes(raw.category as typeof recordCategories[number])) return {status:422,body:{code:"unsupported_record_category"}}; if (relationship.candidates.length >= 256) return {status:409,body:{code:"relationship_capacity"}}; if (raw?.eventAt != null && (typeof raw.eventAt !== "string" || !Number.isFinite(Date.parse(raw.eventAt)))) return {status:422,body:{code:"invalid_event_date"}};
        const candidate: RelationshipCandidate = { category: raw?.category as RelationshipRecord["category"] ?? "declaration", assertedBy: actor, createdAt: new Date().toISOString(), eventAt: typeof raw?.eventAt === "string" ? raw.eventAt : null, sensitivity: raw?.sensitivity === "sensitive" ? "sensitive" : "personal", evidenceBasis: raw?.category === "hypothesis" ? "modelInference" : "userDeclaration", trainingExcluded: true, audience: "authenticatedSession", contextUse: raw?.contextUse as RelationshipCandidate["contextUse"] ?? "relevant", candidateId: randomUUID(), content, source, sourceFamily, uncertainty: uncertainty as RelationshipCandidate["uncertainty"], status: "pending", revision: 1 }; relationship.candidates.push(candidate); relationship.revision += 1; this.persistRelationship(relationship); const result = { status: 201, body: { candidate: structuredClone(candidate), relationshipRevision: relationship.revision } }; this.persistIdempotent(key, relationshipId, "relationship.candidate.create", result); return result; }
      if (method === "POST" && parts.length === 8 && parts[7] === "configurations" && asObject(body)?.action === "reset") { const raw = asObject(body); const key = typeof raw?.idempotencyKey === "string" ? raw.idempotencyKey.trim() : ""; if (!key || key.length > 200) return { status: 422, body: { code: "invalid_idempotency_key", message: "a bounded idempotencyKey is required" } }; const replay = this.idempotentReplay(key, relationshipId, "relationship.configuration.reset"); if (replay) return replay; const configurations = [...this.relationshipConfigurations.values()].filter((item) => item.relationshipId === relationshipId).sort((a, b) => a.revision - b.revision); if(configurations.length>=128)return {status:409,body:{code:"configuration_capacity"}}; const active = configurations.find((item) => item.status === "active"); const configuration: RelationshipConfiguration = { name: "Known Good Balanced", basisActiveConfigurationId: active?.configurationId ?? null, configurationId: randomUUID(), relationshipId, revision: (configurations.at(-1)?.revision ?? 0) + 1, status: "draft", preset: "balanced", controls: { ...relationshipControlDefaults }, createdAt: new Date().toISOString(), createdBy: actor, supersedes: active?.configurationId }; this.relationshipConfigurations.set(configuration.configurationId, configuration); this.persistRelationshipConfiguration(configuration); const result = { status: 201, body: { configuration: structuredClone(configuration), resetTo: "balanced-v1", previewOnly: true, requiresActivation: true } }; this.persistIdempotent(key, relationshipId, "relationship.configuration.reset", result); return result; }
      const configurationId = parts[8]; const configuration = configurationId ? this.relationshipConfigurations.get(configurationId) : undefined;
      if(configuration?.quarantined&&method!=="GET")return {status:409,body:{code:"configuration_source_quarantined"}};
      if(configuration && configuration.relationshipId===relationshipId && method==="GET" && parts.length===10 && parts[9]==="preview") { const active=[...this.relationshipConfigurations.values()].find(item=>item.relationshipId===relationshipId&&item.status==="active");return {status:200,body:{configuration:structuredClone(configuration),previewOnly:true,activeStateChanged:false,activeConfigurationId:active?.configurationId??null,basisCurrent:configuration.basisActiveConfigurationId===(active?.configurationId??null),changes:Object.entries(configuration.controls).filter(([key,value])=>value!==(active?.controls[key]??relationshipControlDefaults[key])).map(([key,value])=>({key,from:active?.controls[key]??relationshipControlDefaults[key],to:value})),controls:relationshipControlInventory()}}; }
      if (configuration && configuration.relationshipId === relationshipId && method === "POST" && parts.length === 10 && parts[9] === "activate") { const raw = asObject(body); const key = typeof raw?.idempotencyKey === "string" ? raw.idempotencyKey.trim() : ""; const operation = `relationship.configuration.activate:${configuration.configurationId}`; if (!key || key.length > 200) return { status: 422, body: { code: "invalid_idempotency_key", message: "a bounded idempotencyKey is required" } }; const replay = this.idempotentReplay(key, relationshipId, operation); if (replay) return replay; const expectedRevision = raw?.expectedRevision; if(configuration.derivedLabId){const lab=[relationship.lab,...(relationship.labHistory??[])].find(l=>l?.experimentId===configuration.derivedLabId);if(!lab?.sourceSnapshot||lab.status!=="promoted"||lab.sourceSnapshot.boundary!==this.labBoundary(relationship))return {status:409,body:{code:"lab_dependencies_changed"}};} if(configuration.derivedInsightId){const insight=relationship.insights?.find(i=>i.insightId===configuration.derivedInsightId);if(!insight||insight.status!=="accepted"||insight.sourceRevision!==relationship.revision||JSON.stringify(insight.sourceRefs)!==JSON.stringify(insightRefs(relationship)))return {status:409,body:{code:"insight_dependencies_changed",message:"Derived draft is stale or reversed; rerun normal review"}};} if (typeof expectedRevision !== "number" || expectedRevision !== configuration.revision || configuration.status !== "draft") return { status: 409, body: { code: "relationship_configuration_conflict", message: "configuration is stale or not a draft" } }; const current = [...this.relationshipConfigurations.values()].find(item=>item.relationshipId===relationshipId&&item.status==="active");
        if(configuration.basisActiveConfigurationId === undefined || configuration.basisActiveConfigurationId !== (current?.configurationId ?? null)) return {status:409,body:{code:"configuration_basis_stale",message:"Active settings changed after this draft was prepared; create a new reviewed draft."}};
        if (configuration.extensions && Object.keys(configuration.extensions).length) { if (JSON.stringify(configuration.extensions) !== JSON.stringify(current?.extensions ?? {}) && raw?.confirmed !== true) return {status:409,body:{code:"extension_confirmation_required",message:"Preview and activate changed Initiative or Discovery settings in their versioned review workflow."}}; const denial = this.extensionActivationDenial(configuration, relationship); if(denial)return {status:409,body:{code:"configuration_policy_denied",message:denial}}; }
        const next={...configuration,status:"active" as const}, previous=current?{...current,status:"superseded" as const}:null;
        const result={status:200,body:{configuration:structuredClone(next),active:true}};
        this.database.transaction(tx=>{const actual=tx.get<{id:string}>("SELECT configuration_id AS id FROM assistant_relationship_configurations WHERE relationship_id=? AND json_extract(payload_json,'$.status')='active'",relationshipId);if((actual?.id??null)!==configuration.basisActiveConfigurationId)throw new AuthenticationError(409,"configuration_basis_stale");if(previous)tx.run("UPDATE assistant_relationship_configurations SET payload_json=? WHERE configuration_id=?",JSON.stringify(previous),previous.configurationId);tx.run("UPDATE assistant_relationship_configurations SET payload_json=? WHERE configuration_id=?",JSON.stringify(next),next.configurationId);tx.run("INSERT INTO assistant_relationship_idempotency (idempotency_key,relationship_id,operation,response_json) VALUES (?,?,?,?)",key,relationshipId,operation,JSON.stringify(result));});
        if(previous)this.relationshipConfigurations.set(previous.configurationId,previous);this.relationshipConfigurations.set(next.configurationId,next);this.preparedCache.invalidateDependencies([relationshipId]);return result; }
      if (configuration && configuration.relationshipId === relationshipId && method === "POST" && parts.length === 10 && parts[9] === "rollback") { const raw = asObject(body); const key = typeof raw?.idempotencyKey === "string" ? raw.idempotencyKey.trim() : ""; const operation = `relationship.configuration.rollback:${configuration.configurationId}`; if (!key || key.length > 200) return { status: 422, body: { code: "invalid_idempotency_key", message: "a bounded idempotencyKey is required" } }; const replay = this.idempotentReplay(key, relationshipId, operation); if (replay) return replay; const expectedRevision = raw?.expectedRevision; if (typeof expectedRevision !== "number" || expectedRevision !== configuration.revision || configuration.status !== "superseded") return { status: 409, body: { code: "relationship_configuration_conflict", message: "only the current superseded revision can be rolled back" } }; const configurations = [...this.relationshipConfigurations.values()].filter((item) => item.relationshipId === relationshipId); if(configurations.length>=128)return {status:409,body:{code:"configuration_capacity"}}; const draft: RelationshipConfiguration = { ...structuredClone(configuration), name: `Rollback to ${configuration.name ?? configuration.revision}`, extensions: structuredClone(configuration.extensions ?? {}), restoredFrom: configuration.configurationId, basisActiveConfigurationId: configurations.find(item=>item.status==="active")?.configurationId ?? null, configurationId: randomUUID(), revision: Math.max(0,...configurations.map(item=>item.revision)) + 1, status: "draft", createdAt: new Date().toISOString(), createdBy: actor, supersedes: configuration.configurationId }; this.relationshipConfigurations.set(draft.configurationId, draft); this.persistRelationshipConfiguration(draft); const result = { status: 201, body: { configuration: structuredClone(draft), rollbackOf: configuration.configurationId, previewOnly: true, requiresActivation: true } }; this.persistIdempotent(key, relationshipId, operation, result); return result; }
      const candidateId = parts[8]; const candidate = relationship.candidates.find((item) => item.candidateId === candidateId);
      if (!candidate && parts[7] !== "insights" && parts[7] !== "feedback" && parts[7] !== "lab") return { status: 404, body: { code: "not_found", message: "candidate not found" } };
      if (candidate && method === "POST" && parts.length === 10 && parts[9] === "decision") { const raw = asObject(body); const key = typeof raw?.idempotencyKey === "string" ? raw.idempotencyKey.trim() : ""; const operation = `relationship.candidate.decision:${candidate.candidateId}`; const decision = raw?.decision; const expectedRevision = raw?.expectedRevision; if (!key || key.length > 200) return { status: 422, body: { code: "invalid_idempotency_key", message: "a bounded idempotencyKey is required" } }; const replay = this.idempotentReplay(key, relationshipId, operation); if (replay) return replay; if ((decision !== "approved" && decision !== "rejected") || typeof expectedRevision !== "number" || expectedRevision !== relationship.revision) return { status: 409, body: { code: "relationship_revision_conflict", message: "candidate decision is stale or invalid" } }; if (candidate.status !== "pending") return { status: 409, body: { code: "candidate_already_decided", message: "candidate is already decided" } }; candidate.status = decision; candidate.revision += 1; if(decision==="approved")relationship.status="active"; candidate.history=[...(candidate.history??[]),{operation:`review:${decision}`,actor,at:new Date().toISOString(),revision:candidate.revision,relatedIds:[]}]; relationship.revision += 1; this.persistRelationship(relationship); const result = { status: 200, body: { candidate: structuredClone(candidate), relationshipRevision: relationship.revision } }; this.persistIdempotent(key, relationshipId, operation, result); return result; }
      if(parts[7]==="insights"&&method==="GET"&&parts.length===8) return {status:200,body:{relationshipId,insights:structuredClone(relationship.insights??[]),feedback:structuredClone(relationship.feedback??[]),job:structuredClone(relationship.insightJob??null)}};
      if(parts[7]==="insights"&&method==="POST"&&parts.length===8){
        if(relationship.insightJob?.status==="queued"||this.insightTasks.size>=2||(relationship.insights?.length??0)>123)return {status:409,body:{code:"insight_capacity",message:"Wait for or cancel an admitted analysis"}};
        const active=[...this.relationshipConfigurations.values()].find(c=>c.relationshipId===relationshipId&&c.status==="active"),snapshot={relationshipId,revision:relationship.revision,candidates:structuredClone(relationship.candidates.filter(r=>!r.processingRevoked&&!this.recovery.denied(actor,relationshipId,r.candidateId))),feedback:structuredClone(relationship.feedback??[])},job:InsightJob={jobId:randomUUID(),revision:1,status:"queued",sourceRefs:insightRefs(relationship),sourceRevision:relationship.revision,basisActiveConfigurationId:active?.configurationId??null,createdAt:new Date().toISOString(),limits:{records:256,feedback:256,proposals:5,providerCalls:0,durationMs:2000}};
        relationship.insightJob=job;this.persistRelationship(relationship);this.scheduleInsightJob(relationshipId,snapshot,job,authorizationCurrent);
        return {status:202,body:{relationshipId,job:structuredClone(job),insights:[],activeStateChanged:false}};
      }
      if(parts[7]==="insights"&&parts[8]==="cancel"&&method==="POST"&&parts.length===9){const job=relationship.insightJob;if(!job||job.status!=="queued"||asObject(body)?.expectedRevision!==job.revision)return {status:409,body:{code:"insight_job_conflict"}};job.status="cancelled";job.revision++;this.persistRelationship(relationship);return {status:200,body:{job:structuredClone(job)}};}
      if(parts[7]==="feedback"&&method==="POST"&&parts.length===8){const raw=asObject(body),kind=raw?.kind,target=relationship.candidates.find(c=>c.candidateId===raw?.targetId);if(!target||target.status==="forgotten")return {status:404,body:{code:"feedback_target_unavailable"}};if(raw?.expectedTargetRevision!==target.revision)return {status:409,body:{code:"feedback_target_changed"}};if(!["reaffirmation","correction","helpfulness","style","salience"].includes(String(kind))||(raw?.value!==undefined&&(typeof raw.value!=="string"||raw.value.length>500)))return {status:422,body:{code:"invalid_relationship_feedback"}};if((relationship.feedback?.length??0)>=256)return {status:409,body:{code:"feedback_capacity"}};
        const feedback:RelationshipFeedback={feedbackId:randomUUID(),targetId:target.candidateId,targetRevision:target.revision,kind:kind as RelationshipFeedback["kind"],attributedBy:actor,sourceFamily:target.sourceFamily,...(typeof raw?.value==="string"?{value:raw.value}:{}),affects:kind==="reaffirmation"||kind==="correction"?"evidence":kind==="salience"?"salience":"communication",independentSupport:false,createdAt:new Date().toISOString()};relationship.feedback=[...(relationship.feedback??[]),feedback];this.persistRelationship(relationship);return {status:201,body:{feedback:structuredClone(feedback),activeStateChanged:false,supportChanged:false,reviewRequired:kind==="correction",limitation:"Attributed feedback does not create independent corroboration or training consent; factual corrections use record review."}};
      }
      if(parts[7]==="feedback"&&method==="POST"&&parts.length===10&&parts[9]==="reverse"){const feedback=relationship.feedback?.find(f=>f.feedbackId===parts[8]);if(!feedback||feedback.reversedAt)return {status:409,body:{code:"feedback_conflict"}};feedback.reversedAt=new Date().toISOString();this.persistRelationship(relationship);return {status:200,body:{feedback:structuredClone(feedback),activeStateChanged:false}};}
      if(parts[7]==="insights"&&method==="POST"&&parts.length===10&&parts[9]==="decision"){
        const raw=asObject(body),insight=relationship.insights?.find(i=>i.insightId===parts[8]);if(!insight||!["accepted","rejected","reversed"].includes(String(raw?.decision)))return {status:422,body:{code:"invalid_insight_decision"}};
        const configurations=[...this.relationshipConfigurations.values()].filter(c=>c.relationshipId===relationshipId),active=configurations.find(c=>c.status==="active");
        try{const next=reviewInsight(insight,relationship,active?.configurationId??null,raw!.decision as "accepted"|"rejected"|"reversed",raw?.expectedRevision);let draft:RelationshipConfiguration|undefined;
          if(next.status==="accepted"&&next.proposedControls){if(configurations.length>=128)throw new Error("Configuration capacity reached");draft={configurationId:randomUUID(),relationshipId,revision:Math.max(0,...configurations.map(c=>c.revision))+1,status:"draft",name:"Insight: reviewed communication preference",preset:"balanced",controls:{...(active?.controls??relationshipControlDefaults),...next.proposedControls},basisActiveConfigurationId:active?.configurationId??null,derivedInsightId:next.insightId,createdAt:new Date().toISOString(),createdBy:actor};next.configurationId=draft.configurationId;}
          if(next.status==="reversed"&&active&&next.configurationId===active.configurationId){if(configurations.length>=128)throw new Error("Configuration capacity reached");const prior=configurations.find(c=>c.configurationId===next.basisActiveConfigurationId);draft={configurationId:randomUUID(),relationshipId,revision:Math.max(0,...configurations.map(c=>c.revision))+1,status:"draft",name:"Reverse reviewed insight",preset:prior?.preset??"balanced",controls:{...(prior?.controls??relationshipControlDefaults)},basisActiveConfigurationId:active.configurationId,createdAt:new Date().toISOString(),createdBy:actor};next.reversalConfigurationId=draft.configurationId;}
          const updated=structuredClone(relationship);updated.insights=updated.insights!.map(i=>i.insightId===next.insightId?next:i);this.database.transaction(tx=>{tx.run("UPDATE assistant_relationships SET payload_json=? WHERE relationship_id=?",JSON.stringify(updated),relationshipId);if(draft){draft.extensions=structuredClone(this.relationshipConfigurations.get(draft.basisActiveConfigurationId??"")?.extensions??{});tx.run("INSERT INTO assistant_relationship_configurations VALUES (?,?,?)",draft.configurationId,relationshipId,JSON.stringify(draft));}});this.relationships.set(relationshipId,updated);if(draft)this.relationshipConfigurations.set(draft.configurationId,draft);return {status:200,body:{insight:structuredClone(next),configuration:draft?structuredClone(draft):null,activeStateChanged:false,requiresNormalReview:!!draft}};
        }catch(error){return {status:409,body:{code:"insight_conflict",message:error instanceof Error?error.message:"Insight review conflict"}};}
      }
      if(parts[7]==="lab"&&method==="GET"&&parts.length===8)return {status:200,body:{relationshipId,lab:structuredClone(relationship.lab??null),history:(relationship.labHistory??[]).map(l=>({experimentId:l.experimentId,status:l.status,revision:l.revision})),runtime:this.labRuntime().identity}};
      if(parts[7]==="lab"&&method==="GET"&&parts.length===10&&parts[8]==="experiments"){const lab=[relationship.lab,...(relationship.labHistory??[])].find(l=>l?.experimentId===parts[9]);return lab?{status:200,body:{lab:structuredClone(lab)}}:{status:404,body:{code:"lab_not_found"}};}
      if(parts[7]==="lab"&&method==="POST"&&parts.length===8){try{
        if(!runtimeContext||runtimeContext.audienceScope!=="authenticatedSession")return {status:403,body:{code:"lab_audience_scope_required",message:"Set the current session audience before transmitting scoped evaluation context"}};
        if(relationship.lab?.status==="running"||(relationship.labHistory?.length??0)>=7)return {status:409,body:{code:"lab_capacity"}};
        const lab=prepareRelationshipLab(this.labSnapshot(relationship,runtimeContext),asObject(body)??{},this.labRuntime().identity),next=structuredClone(relationship);next.labHistory=[...(next.labHistory??[]),...(next.lab?[next.lab]:[])];next.lab=lab;this.persistRelationship(next);this.relationships.set(relationshipId,next);return {status:201,body:{lab:structuredClone(lab),activeStateChanged:false}};
      }catch(error){return {status:422,body:{code:"invalid_relationship_lab",message:error instanceof Error?error.message:"Lab preparation failed"}};}}
      if(parts[7]==="lab"&&method==="POST"&&parts.length===9&&["run","resume","held-out"].includes(parts[8]!)){
        const lab=relationship.lab,raw=asObject(body),phase=parts[8]==="held-out"||raw?.phase==="heldOut"?"heldOut":"comparison";
        if(!lab?.sourceSnapshot||raw?.expectedRevision!==lab.revision||this.labTasks.size||!(["prepared","partial"].includes(lab.status)||(phase==="heldOut"&&lab.status==="completed"&&!lab.heldOut)))return {status:409,body:{code:"lab_state_conflict",message:"Review the current prepared or partial Lab before running"}};
        const activeId=()=>[...this.relationshipConfigurations.values()].find(c=>c.relationshipId===relationshipId&&c.status==="active")?.configurationId??null;
        if(!authorizationCurrent()||this.labBoundary(relationship)!==lab.sourceSnapshot.boundary||activeId()!==lab.sourceSnapshot.configurationId)return {status:409,body:{code:"lab_dependencies_changed"}};
        if(phase==="heldOut"&&lab.comparison?.status!=="completed")return {status:409,body:{code:"comparison_required"}};
        lab.activePhase=phase;this.scheduleLabExecution(relationshipId,lab,phase,authorizationCurrent);
        return {status:202,body:{lab:structuredClone(lab),phase,activeStateChanged:false}};
      }
      if(parts[7]==="lab"&&method==="POST"&&parts.length===9&&parts[8]==="cancel"){const lab=relationship.lab;if(!lab||lab.revision!==asObject(body)?.expectedRevision||lab.status!=="running")return {status:409,body:{code:"lab_state_conflict"}};this.labTasks.get(lab.experimentId)?.abort();lab.status="cancelled";delete lab.activePhase;lab.revision++;this.persistRelationship(relationship);return {status:200,body:{lab:structuredClone(lab)}};}
      if(parts[7]==="lab"&&method==="POST"&&parts.length===9&&parts[8]==="decision"){
        const lab=relationship.lab,raw=asObject(body);if(!lab||lab.status==="running"||raw?.expectedRevision!==lab.revision||!["promoted","rejected"].includes(String(raw?.decision))||["promoted","rejected"].includes(lab.status))return {status:409,body:{code:"lab_review_conflict"}};
        try{let draft:RelationshipConfiguration|undefined;if(raw!.decision==="promoted"){assertLabPromotion(lab,this.labBoundary(relationship),actor,raw!.expectedRevision);const configurations=[...this.relationshipConfigurations.values()].filter(c=>c.relationshipId===relationshipId),active=configurations.find(c=>c.status==="active");if(configurations.length>=128||(active?.configurationId??null)!==lab.sourceSnapshot.configurationId)throw new Error("Configuration changed or capacity reached");draft={configurationId:randomUUID(),relationshipId,revision:Math.max(0,...configurations.map(c=>c.revision))+1,name:"Lab: reviewed candidate",status:"draft",preset:"balanced",controls:{...lab.candidateControls},representation:lab.candidateRepresentation,derivedLabId:lab.experimentId,basisActiveConfigurationId:active?.configurationId??null,createdBy:actor,createdAt:new Date().toISOString()};}
        const updated=structuredClone(relationship),next=updated.lab!;next.status=raw!.decision as "promoted"|"rejected";next.revision++;if(draft){next.configurationId=draft.configurationId;next.promotion={kind:"relationshipConfiguration",representation:lab.candidateRepresentation,controlKeys:Object.keys(lab.candidateControls).filter(k=>lab.candidateControls[k]!==lab.sourceSnapshot.controls[k]),promptOrWeightsChanged:false};}this.database.transaction(tx=>{tx.run("UPDATE assistant_relationships SET payload_json=? WHERE relationship_id=?",JSON.stringify(updated),relationshipId);if(draft){draft.extensions=structuredClone(this.relationshipConfigurations.get(draft.basisActiveConfigurationId??"")?.extensions??{});tx.run("INSERT INTO assistant_relationship_configurations VALUES (?,?,?)",draft.configurationId,relationshipId,JSON.stringify(draft));}});this.relationships.set(relationshipId,updated);if(draft)this.relationshipConfigurations.set(draft.configurationId,draft);return {status:200,body:{lab:structuredClone(next),configuration:draft??null,activeStateChanged:false,requiresNormalReview:!!draft}};
        }catch(error){return {status:409,body:{code:"lab_promotion_denied",message:error instanceof Error?error.message:"Lab promotion denied"}};}
      }
      return { status: 404, body: { code: "not_found", message: "relationship operation not found" } };
    }
    if (method === "POST" && parts[5] === "import" && parts.length === 6) { const raw = asObject(body); const imported = asObject(raw?.profile); if (raw?.schemaVersion !== "1.0.0" || raw.dataScope !== "assistant-profiles" || raw.assistantId !== assistantId || !imported) return { status: 422, body: { code: "invalid_profile_import", message: "assistant-profiles scope, matching assistantId, and a profile object are required" } }; let definition: Record<string, unknown>; try { definition = validateAdminDraft(imported); } catch (error) { return { status: 422, body: { code: "invalid_profile_import", message: error instanceof Error ? error.message : "invalid profile definition" } }; } const latest = profiles[profiles.length - 1]; const expected = raw.expectedRevision ?? definition.expectedRevision; if (expected !== undefined && (!Number.isInteger(expected) || expected !== (latest?.revision ?? 0))) return { status: 409, body: { code: "revision_conflict", message: "imported profile revision is stale" } }; const draft = profileFor(assistantId, randomUUID(), (latest?.revision ?? 0) + 1, definition, actor); return { status: 200, body: { assistantId, previewOnly: true, imported: true, draft, activeProfile: profiles.find((profile) => profile.status === "active") ?? null, changedFields: profileDiff(latest ?? null, draft) } }; }
    if (parts[5] === "memories") {
      const relation=this.resolveRelationship(assistantId,undefined,actor),privacyRaw=asObject(body);
      if(method!=="GET"&&relation){const contents=[privacyRaw?.content,...(Array.isArray(privacyRaw?.memories)?privacyRaw.memories.map(v=>asObject(v)?.content):[])];if(contents.some(v=>typeof v==="string"&&this.recovery.journal.forbidden(actor,relation.relationshipId,v)))return {status:409,body:{code:"revoked_source_import"}};}
      const target=parts[6]&&!["search","export","import"].includes(parts[6])?this.memories.get(assistantId,parts[6]):undefined;if(target?.provenance.actor&&target.provenance.actor!==actor)return {status:404,body:{code:"not_found"}};

      if (method === "GET" && parts.length === 6) return { status: 200, body: { assistantId, memories: this.memories.list(assistantId).filter(m=>!m.provenance.actor||m.provenance.actor===actor) } };
      if (method === "GET" && parts.length === 7 && parts[6] === "export") return { status: 200, body: { schemaVersion: "1.0.0", dataScope: "assistant-memories", retentionAndDeletion: { policy: "operator-managed", corrections: "append-only", externalCopiesAndBackups: "not-erased-by-export-or-correction" }, assistantId, exportedAt: new Date().toISOString(), memories: this.memories.list(assistantId).filter(m=>!m.provenance.actor||m.provenance.actor===actor) } };
      if (method === "POST" && parts.length === 7 && parts[6] === "import") {
        const raw = asObject(body); const records = Array.isArray(raw?.memories) ? raw.memories : [];
        if (raw?.dataScope !== "assistant-memories" || raw.assistantId !== assistantId) return { status: 422, body: { code: "invalid_memory_import", message: "assistant-memories scope and matching assistantId are required" } };
        if (!records.length || records.length > 1000) return { status: 422, body: { code: "invalid_memory_import", message: "1 to 1000 memories are required" } };
        try {
          const validated: MemoryRecord[] = records.map((value) => { const record = asObject(value); const lifecycle = asObject(record?.lifecycle); const lifecycleStatus = lifecycle?.status; const lifecycleRevision = lifecycle?.revision; const allowedStatuses = new Set(["candidate", "active", "superseded", "invalidated", "contradicted"]); const allowed = ["id", "assistantId", "content", "provenance", "lifecycle", "createdAt"]; if (!record || Object.keys(record).some((key) => !allowed.includes(key)) || record.assistantId !== assistantId || typeof record.id !== "string" || typeof record.content !== "string" || !record.content.trim() || record.content.length > 4_000 || !asObject(record.provenance) || !lifecycle || typeof lifecycleStatus !== "string" || !allowedStatuses.has(lifecycleStatus) || typeof lifecycleRevision !== "number" || !Number.isInteger(lifecycleRevision) || lifecycleRevision < 1 || typeof record.createdAt !== "string" || !record.createdAt.endsWith("Z")) throw new Error("memory import contains an invalid or foreign record"); assertSafeImportData(record.provenance); assertSafeImportData(lifecycle);if(this.recovery.referencesDenied(actor,record.provenance))throw new Error("Imported source lineage is revoked"); return { ...record, provenance: { source: "authenticated-file-import", actor, importedProvenance: record.provenance, importedLifecycle: lifecycle }, lifecycle: { status: "candidate", revision: 1 } } as unknown as MemoryRecord; });
          this.memories.saveMany(validated);
        } catch (error) { return { status: 422, body: { code: "invalid_memory_import", message: error instanceof Error ? error.message : "memory import failed" } }; }
        return { status: 201, body: { assistantId, imported: records.length, status: "candidate", reviewRequired: true, dataScope: "assistant-memories" } };
      }
      if (method === "POST" && parts.length === 7 && parts[6] === "search") { const raw = asObject(body); const query = typeof raw?.query === "string" ? raw.query : ""; const suppliedLimit = raw?.limit; if (suppliedLimit !== undefined && (typeof suppliedLimit !== "number" || !Number.isInteger(suppliedLimit) || suppliedLimit < 1 || suppliedLimit > 100)) return { status: 422, body: { code: "invalid_search", message: "limit must be an integer between 1 and 100" } }; const limit = suppliedLimit === undefined ? 20 : suppliedLimit; return query.trim() ? { status: 200, body: { assistantId, query, memories: this.memories.search(assistantId, query, limit).filter(m=>!m.provenance.actor||m.provenance.actor===actor) } } : { status: 422, body: { code: "invalid_search", message: "query is required" } }; }
      if (method === "GET" && parts.length === 8 && parts[7] === "history") { const memoryId = parts[6]; if (!memoryId) return { status: 422, body: { code: "invalid_request", message: "memory id required" } }; if (!this.memories.get(assistantId, memoryId)) return { status: 404, body: { code: "not_found", message: "memory not found" } }; return { status: 200, body: { assistantId, memoryId, history: this.memories.history(assistantId, memoryId) } }; }
      if (method === "POST" && parts.length === 8 && parts[7] === "correction") { if(target?.provenance.visualEpisodeId)return {status:422,body:{code:"visual_source_correction_unavailable",message:"Visual observation correction needs its source-aware path; use Forget to remove this observation."}}; const raw = asObject(body); if (Number.isInteger(raw?.applyRevision) && Number.isInteger(raw?.expectedRevision) && parts[6]) { try {
          const current=this.memories.get(assistantId,parts[6]),proposal=this.memories.history(assistantId,parts[6]).filter(e=>e.eventType==="correctionProposed").at(-1);if(!current||current.lifecycle.revision!==raw!.expectedRevision||!["active","candidate"].includes(String(current.lifecycle.status))||proposal?.revision!==raw!.applyRevision)throw new Error("Stale correction");
          const rel=this.resolveRelationship(assistantId,undefined,actor)??{relationshipId:`assistant-memory:${assistantId}:${actor}`,assistantId,userId:actor,revision:0,status:"active" as const,candidates:[]};
          const intent=current.provenance.actor===actor?this.recovery.journal.admit(this.recovery.prepare(rel,{action:"revoke-processing",expectedRevision:rel.revision,idempotencyKey:`memory-correction:${parts[6]}:${raw!.applyRevision}`,targets:[{kind:"memory",id:parts[6],revision:raw!.expectedRevision}]})):undefined;
          const memory=this.memories.applyCorrection(assistantId,parts[6],raw!.applyRevision as number,raw!.expectedRevision as number,actor);if(intent){this.recovery.apply(intent);this.reloadRecovery();}return {status:200,body:{memory,applied:true,originalRetained:true}};
        } catch { return { status: 409, body: { code: "correction_conflict", message: "Correction or source changed; review the current history" } }; } } const proposedContent = typeof raw?.content === "string" ? raw.content.trim() : ""; const memoryId = parts[6]; const current = memoryId ? this.memories.get(assistantId, memoryId) : undefined; if (!memoryId || !proposedContent || proposedContent.length > 4_000 || current?.content === proposedContent) return { status: 422, body: { code: "invalid_correction", message: "correction must contain changed content between 1 and 4000 characters" } }; const event = this.memories.proposeCorrection(assistantId, memoryId, proposedContent, actor); return event ? { status: 202, body: { event, applied: false, reviewRequired: true } } : { status: 404, body: { code: "not_found", message: "memory not found" } }; }
      if (method === "POST" && parts.length === 8 && parts[7] === "lifecycle") {
        const raw = asObject(body); const status = typeof raw?.status === "string" ? raw.status : ""; const expectedRevision = raw?.expectedRevision; const memoryId = parts[6];
        if (!memoryId || !status) return { status: 422, body: { code: "invalid_memory_transition", message: "memory id and lifecycle status are required" } };
        if (expectedRevision !== undefined && (typeof expectedRevision !== "number" || !Number.isInteger(expectedRevision) || expectedRevision < 1)) return { status: 422, body: { code: "invalid_memory_transition", message: "expectedRevision must be a positive integer" } };
        try { const memory = this.memories.transition(assistantId, memoryId, status, actor, typeof raw?.reason === "string" ? raw.reason : undefined, expectedRevision === undefined ? undefined : typeof expectedRevision === "number" ? expectedRevision : NaN); return memory ? { status: 200, body: { memory, historyAppended: true } } : { status: 404, body: { code: "not_found", message: "memory not found" } }; }
        catch (error) { const message = error instanceof Error ? error.message : "invalid memory transition"; const conflict = message.includes("conflict") || message.includes("lifecycle transition"); return { status: conflict ? 409 : 422, body: { code: message.includes("conflict") ? "memory_revision_conflict" : conflict ? "memory_lifecycle_conflict" : "invalid_memory_transition", message } }; }
      }
      if (method !== "POST" || parts.length !== 6) return { status: 404, body: { code: "not_found", message: "memory operation not found" } };
      const raw = asObject(body); const content = typeof raw?.content === "string" ? raw.content.trim() : "";
      if (!content || content.length > 4_000) return { status: 422, body: { code: "invalid_memory", message: "content must be between 1 and 4000 characters" } };
      const memory: MemoryRecord = { id: randomUUID(), assistantId, content, provenance: { source: "authenticated-administration", actor }, lifecycle: { status: "candidate", revision: 1 }, createdAt: new Date().toISOString() };
      this.memories.save(memory); return { status: 201, body: { memory, status: "candidate", previewOnly: false } };
    }
    if (parts[5] === "adaptations") {
      if (method === "GET" && parts.length === 6) {
        const adaptations = this.database.connection.prepare("SELECT id, assistant_id AS assistantId, dimension_key AS dimensionKey, prior_value AS priorValue, proposed_value AS proposedValue, status, evidence_json AS evidence, created_at AS createdAt FROM persona_adaptations WHERE assistant_id = ? ORDER BY created_at, id").all(assistantId) as { id: string; assistantId: string; dimensionKey: string; priorValue: number; proposedValue: number; status: string; evidence: string; createdAt: string }[];
        return { status: 200, body: { assistantId, adaptations: adaptations.map((adaptation) => { const storedEvidence = JSON.parse(adaptation.evidence) as unknown; const evidenceObject = asObject(storedEvidence); return { ...adaptation, evidence: Array.isArray(storedEvidence) ? storedEvidence : Array.isArray(evidenceObject?.references) ? evidenceObject.references : [], createdBy: typeof evidenceObject?.createdBy === "string" ? evidenceObject.createdBy : undefined }; }) } };
      }
      if (method === "GET" && parts.length === 8 && parts[7] === "history") { const adaptationId = parts[6]; if (!adaptationId) return { status: 422, body: { code: "invalid_request", message: "adaptation id required" } }; const events = this.database.connection.prepare("SELECT adaptation_id AS adaptationId, assistant_id AS assistantId, revision, event_type AS eventType, payload_json AS payload, occurred_at AS occurredAt FROM persona_adaptation_events WHERE adaptation_id = ? AND assistant_id = ? ORDER BY revision").all(adaptationId, assistantId) as { adaptationId: string; assistantId: string; revision: number; eventType: string; payload: string; occurredAt: string }[]; return events.length ? { status: 200, body: { assistantId, adaptationId, history: events.map((event) => ({ ...event, payload: JSON.parse(event.payload) })) } } : { status: 404, body: { code: "not_found", message: "adaptation not found" } }; }
      if (method === "POST" && parts.length === 6) {
        const raw = asObject(body); const dimensionKey = typeof raw?.dimensionKey === "string" ? raw.dimensionKey.trim() : ""; const priorValue = raw?.priorValue; const proposedValue = raw?.proposedValue; const evidence = Array.isArray(raw?.evidence) ? raw.evidence : [];
        const activeProfile = profiles.find(profile => profile.status === "active"); const dimensions = asObject(activeProfile?.adaptivePersonaPolicy)?.dimensions; const dimension = Array.isArray(dimensions) ? dimensions.find((candidate) => asObject(candidate)?.key === dimensionKey) : undefined; const dimensionObject = asObject(dimension);
        if (!dimensionKey || typeof priorValue !== "number" || !Number.isFinite(priorValue) || typeof proposedValue !== "number" || !Number.isFinite(proposedValue) || priorValue === proposedValue || evidence.length === 0 || evidence.length > 50 || evidence.some((reference) => typeof reference !== "string" || reference.trim().length === 0 || reference.length > 500 || forbiddenImportKey.test(reference))) return { status: 422, body: { code: "invalid_adaptation", message: "a changed dimension value and 1 to 50 safe evidence references are required" } };
        if (!dimensionObject) return { status: 422, body: { code: "invalid_adaptation", message: "dimension is not declared by the active persona policy" } };
        if (dimensionObject && (dimensionObject.valueType !== "number" || typeof dimensionObject.minimum !== "number" || typeof dimensionObject.maximum !== "number" || priorValue < dimensionObject.minimum || priorValue > dimensionObject.maximum || proposedValue < dimensionObject.minimum || proposedValue > dimensionObject.maximum || (typeof dimensionObject.maxDeltaPerDreamingRun === "number" && Math.abs(proposedValue - priorValue) > dimensionObject.maxDeltaPerDreamingRun) || (dimensionObject.sensitive === true && dimensionObject.activation !== "humanApproval"))) return { status: 422, body: { code: "invalid_adaptation", message: "proposal exceeds the declared persona bounds" } };
        const adaptation = { id: randomUUID(), assistantId, dimensionKey, priorValue, proposedValue, status: "proposed", evidence, createdAt: new Date().toISOString(), createdBy: actor };
        this.database.transaction((tx) => { tx.run("INSERT INTO persona_adaptations (id, assistant_id, dimension_key, prior_value, proposed_value, status, evidence_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)", adaptation.id, assistantId, dimensionKey, priorValue, proposedValue, "proposed", JSON.stringify({ references: evidence, createdBy: actor, profileRevision: activeProfile?.revision }), adaptation.createdAt); tx.run("INSERT INTO persona_adaptation_events (adaptation_id, assistant_id, revision, event_type, payload_json, occurred_at) VALUES (?, ?, ?, ?, ?, ?)", adaptation.id, assistantId, 1, "created", JSON.stringify({ status: "proposed", references: evidence, actor }), adaptation.createdAt); });
        return { status: 201, body: { adaptation } };
      }
      if (method === "POST" && parts.length === 8 && parts[7] === "decision") {
        const adaptationId = parts[6]; const raw = asObject(body); const decision = typeof raw?.status === "string" ? raw.status : ""; const expectedStatus = typeof raw?.expectedStatus === "string" ? raw.expectedStatus : undefined;
        if (!adaptationId || !new Set(["active", "rejected", "reversed"]).has(decision)) return { status: 422, body: { code: "invalid_adaptation_decision", message: "a supported decision is required" } };
        if (raw?.expectedStatus !== undefined && expectedStatus === undefined) return { status: 422, body: { code: "invalid_adaptation_decision", message: "expectedStatus must be a string when provided" } };
        const current = this.database.connection.prepare("SELECT id, assistant_id AS assistantId, status, dimension_key AS dimensionKey, prior_value AS priorValue, proposed_value AS proposedValue, evidence_json AS evidence FROM persona_adaptations WHERE id = ? AND assistant_id = ?").get(adaptationId, assistantId) as { id: string; assistantId: string; status: string; dimensionKey: string; priorValue: number; proposedValue: number; evidence: string } | undefined;
        if (!current) return { status: 404, body: { code: "not_found", message: "adaptation not found" } };
        if (expectedStatus !== undefined && expectedStatus !== current.status) return { status: 409, body: { code: "adaptation_conflict", message: "adaptation status is stale" } };
        if (current.status === "reversed" || current.status === "rejected") return { status: 409, body: { code: "adaptation_conflict", message: "adaptation is already terminal" } };
        if (!((current.status === "proposed" && (decision === "active" || decision === "rejected")) || (current.status === "active" && decision === "reversed"))) return { status: 409, body: { code: "adaptation_conflict", message: "invalid adaptation lifecycle transition" } };
        if (decision === "active") {
          const active = profiles.find(profile => profile.status === "active");
          const dimensions = asObject(active?.adaptivePersonaPolicy)?.dimensions;
          const dimension = Array.isArray(dimensions) ? asObject(dimensions.find(item => asObject(item)?.key === current.dimensionKey)) : undefined;
          const evidence = asObject(JSON.parse(current.evidence));
          const latest = this.database.connection.prepare("SELECT proposed_value AS value FROM persona_adaptations WHERE assistant_id=? AND dimension_key=? AND status='active' ORDER BY created_at DESC, id DESC LIMIT 1").get(assistantId, current.dimensionKey) as { value: number } | undefined;
          if (!dimension || evidence?.profileRevision !== active?.revision || dimension.valueType !== "number" || typeof dimension.minimum !== "number" || typeof dimension.maximum !== "number" || current.proposedValue < dimension.minimum || current.proposedValue > dimension.maximum || (typeof dimension.maxDeltaPerDreamingRun === "number" && Math.abs(current.proposedValue-current.priorValue) > dimension.maxDeltaPerDreamingRun) || (latest && latest.value !== current.priorValue)) return { status: 409, body: { code: "adaptation_conflict", message: "Active persona policy or adaptation value changed; propose and review again" } };
        }
        const occurredAt = new Date().toISOString(); try { this.database.transaction((tx) => { const revision = (tx.get<{ revision: number }>("SELECT COALESCE(MAX(revision), 0) + 1 AS revision FROM persona_adaptation_events WHERE adaptation_id = ? AND assistant_id = ?", adaptationId, assistantId)?.revision ?? 2); tx.run("UPDATE persona_adaptations SET status = ? WHERE id = ? AND assistant_id = ? AND status = ?", decision, adaptationId, assistantId, current.status); if ((tx.get<{ changes: number }>("SELECT changes() AS changes")?.changes ?? 0) !== 1) throw new Error("adaptation status conflict"); tx.run("INSERT INTO persona_adaptation_events (adaptation_id, assistant_id, revision, event_type, payload_json, occurred_at) VALUES (?, ?, ?, ?, ?, ?)", adaptationId, assistantId, revision, "decision", JSON.stringify({ status: decision, actor }), occurredAt); }); } catch (error) { const message = error instanceof Error ? error.message : "adaptation decision failed"; return { status: 409, body: { code: "adaptation_conflict", message } }; }
        return { status: 200, body: { adaptationId, assistantId, status: decision, decidedBy: actor } };
      }
      return { status: 404, body: { code: "not_found", message: "adaptation operation not found" } };
    }
    if (method === "POST" && parts[5] === "rollback" && parts.length === 6) { const raw = asObject(body); const profileId = typeof raw?.profileId === "string" ? raw.profileId : ""; const expectedActiveRevision = raw?.expectedActiveRevision; const target = profileId ? this.profiles.get(profileId) : undefined; const active = profiles.find((profile) => profile.status === "active"); if (!profileId || !target || target.assistantId !== assistantId || target.status !== "superseded") return { status: 404, body: { code: "not_found", message: "superseded profile not found for Assistant" } }; if (!(expectedActiveRevision === null || (typeof expectedActiveRevision === "number" && Number.isInteger(expectedActiveRevision) && expectedActiveRevision >= 1))) return { status: 422, body: { code: "invalid_rollback", message: "expectedActiveRevision must be null or a positive integer" } }; if ((active?.revision ?? null) !== expectedActiveRevision) return { status: 409, body: { code: "revision_conflict", message: "active profile revision is stale" } }; const draft = profileFor(assistantId, randomUUID(), (profiles.at(-1)?.revision ?? 0) + 1, target, actor); draft.rollbackOf = profileId; try { this.profiles.create(draft); } catch (error) { return { status: 409, body: { code: "revision_conflict", message: error instanceof Error ? error.message : "rollback draft could not be created" } }; } return { status: 201, body: { assistantId, previewOnly: false, requiresActivation: true, rollbackOf: profileId, profile: draft } }; }
    if (method === "GET" && parts.length === 5) return { status: 200, body: { assistantId, profiles, activeProfile: profiles.find((profile) => profile.status === "active") ?? null } };
    if (method === "POST" && parts[5] === "preview") { const latest = profiles[profiles.length - 1]; const expected = input.expectedRevision; if (expected !== undefined && (!Number.isInteger(expected) || expected !== (latest?.revision ?? 0))) return { status: 409, body: { code: "revision_conflict", message: "draft revision is stale" } }; const draft = profileFor(assistantId, randomUUID(), (latest?.revision ?? 0) + 1, input, actor); return { status: 200, body: { previewOnly: true, activeProfile: profiles.find((profile) => profile.status === "active") ?? null, draft, changedFields: profileDiff(latest ?? null, draft) } };
    }
    if (method === "POST" && parts[5] === "revisions") { const latest = profiles[profiles.length - 1]; const expected = input.expectedRevision; if (expected !== undefined && (!Number.isInteger(expected) || expected !== (latest?.revision ?? 0))) return { status: 409, body: { code: "revision_conflict", message: "draft revision is stale" } }; const profile = profileFor(assistantId, randomUUID(), (latest?.revision ?? 0) + 1, input, actor); try { this.profiles.create(profile); } catch (error) { return { status: 409, body: { code: "revision_conflict", message: error instanceof Error ? error.message : "revision could not be created" } }; } return { status: 201, body: { profile } }; }
    if (method === "POST" && parts[5] === "activate") { const profileId = typeof input?.profileId === "string" ? input.profileId : ""; const expectedValue = input?.expectedActiveRevision; const expected = expectedValue === undefined || expectedValue === null || (typeof expectedValue === "number" && Number.isInteger(expectedValue) && expectedValue >= 1) ? expectedValue === undefined || expectedValue === null ? null : expectedValue : undefined; if (!profileId) return { status: 422, body: { code: "invalid_request", message: "profileId is required" } }; if (expected === undefined) return { status: 422, body: { code: "invalid_request", message: "expectedActiveRevision must be null or a positive integer" } }; const candidate = this.profiles.get(profileId); if (!candidate || candidate.assistantId !== assistantId) return { status: 404, body: { code: "not_found", message: "profile not found for Assistant" } }; try { return { status: 200, body: { profile: this.profiles.activate(profileId, expected, actor, typeof input?.reason === "string" ? input.reason : "Activated from control panel", new Date().toISOString()) } }; } catch (error) { const message = error instanceof Error ? error.message : "activation failed"; return { status: message.includes("conflict") ? 409 : 422, body: { code: message.includes("conflict") ? "revision_conflict" : "invalid_request", message } }; } }
    if (method === "GET" && parts[5] === "export") return { status: 200, body: { schemaVersion: "1.0.0", dataScope: "assistant-profiles", assistantId, exportedAt: new Date().toISOString(), profiles } };
    return { status: 404, body: { code: "not_found", message: "admin operation not found" } };
  }
}
export class LifestreamServer {
  private readonly expectedMigrationIds=loadMigrations().map(m=>m.id);
  private readonly visualInput:VisualInputHost;
  private readonly localAuth: LocalAuthentication | undefined;
  private readonly gameHost: GameHostPort | undefined;
  private readonly securityAdmin: SecurityAdministration | undefined;
  private readonly canonicalDispatch: CanonicalCapabilityDispatch | undefined;
  private readonly pwceJournal: PwceActionJournal | undefined;
  private readonly pwcePreparation: PwceActionPreparation | undefined;
  private readonly canonicalPreparation: CanonicalCapabilityPreparation | undefined;
  private readonly canonicalAuthority: CanonicalAuthorityApi | undefined;
  config: RuntimeConfig; readonly server: Server; readonly host: string; readonly port: number; readonly shutdownDeadlineMs: number;
  private readonly audioServer = new WebSocketServer({ noServer: true, maxPayload: 1_048_576 });
  private readonly audioOwnership=new SessionHandoffService();
  private readonly conversationHistory=new ConversationHistory();
  private readonly audience: AudienceCoordinator | undefined;
  private readonly restoreQuarantine: boolean;
  private readonly incidentReview: PwceIncidentClient | undefined;
  private readonly presentationPackages: PresentationPackages;
  private gameHelp:GameHelpRepository|undefined;
  private gameExperience:GameExperienceRepository|undefined;
  private readonly gameMemoryOptions:GameMemoryHostOptions|undefined;
  private readonly gameRuntimeOptions:Readonly<GameRuntimeOptions>|undefined;
  private readonly activeGameRuntimes=new Map<string,AuthenticatedGameRuntime>();
  private automaticMemory: AutomaticMemory;
  private presentationSelection: PresentationSelection;
  private readonly audioSessions = new Set<AudioSession>();
  private initiativeHost:InitiativeHost;
  private urgentAttention:UrgentAttentionHost;
  private telegram:TelegramChannelRuntime|undefined;
  private telegramAlerts:TelegramAlerts|undefined;
  private telegramNoticeAuthority:TelegramNoticeAuthority|undefined;
  private telegramAudience:AudienceCoordinator|undefined;
  private telegramBotId:string|undefined;
  private urgentAway:UrgentAwayRuntime|undefined;
  private awayDestinations:UrgentAwayDestination[]=[];
  private readonly previewPlayback = new PreviewPlayback();
  private readonly sessionEnvironmentId:string|undefined;
  private sessionHandoff:AuthenticatedSessionHandoff|undefined;
  private readonly runtimeFences = new Set<{ sessionId?:string; current: () => boolean; abort: () => void }>();
  private readonly controlUiDirectory: string; private readonly profileLoader: (profile: Profile) => RuntimeConfig; private state: HealthState = "starting"; private storageReady = false; private listening = false; private profileSwitching = false; private readonly activeWork = new Set<Promise<unknown>>(); private database: Database; private memories: MemoryRepository; private admin: AssistantAdminApi; private providers: ProviderRegistry; private initiative: RelationalInitiativeCoordinator; private migrationRecords: ReturnType<Database["migrate"]> = [];
  private readonly experienceTestClock:(()=>number)|undefined;
  private experiential:ExperientialLearning|undefined;
  private readonly acknowledgmentAlignment:(()=>AcknowledgmentAlignment|undefined)|undefined;
  private readonly acknowledgmentRequiresSync:(()=>boolean)|undefined;
  private reminderDisplays:ReminderDisplays|undefined;
  private verifiedListSpeaker:VerifiedListSpeaker|undefined;
  private listClock:()=>number=Date.now;
  private reminderHost?:ReminderHost;
  constructor(options: ServerOptions) {
    this.verifiedListSpeaker=options.verifiedListSpeaker;
    if(options.gameRuntime&&(options.config.profile==='test'||!options.gameHost||options.gameMemory||options.config.authority.authentication!=='local-password'||!options.localAuth||!['127.0.0.1','localhost','::1'].includes(options.host??'127.0.0.1')))throw Error('Production game runtime requires separate authenticated loopback host composition');
    this.gameRuntimeOptions=options.gameRuntime?captureGameRuntimeOptions(options.gameRuntime):undefined;
    if(options.gameMemory&&(options.config.profile!=='test'||options.config.authority.authentication!=='local-password'||!options.localAuth||!['127.0.0.1','localhost','::1'].includes(options.host??'127.0.0.1')))throw Error('Game memory source injection requires isolated loopback local-auth tests');
    const selectedGameMemory=options.gameMemory??(this.gameRuntimeOptions?productionGameMemory(this.gameRuntimeOptions):undefined);
    const qualifiedGameMemory=selectedGameMemory&&this.gameRuntimeOptions?{...selectedGameMemory,source:{...selectedGameMemory.source,publicationCurrent:(episode:GameExperienceEpisode)=>{const runtime=this.activeGameRuntimes.get(episode.scope.runId);return !!runtime&&isDeepStrictEqual(runtime.scope,episode.scope)&&runtime.isCurrent()&&selectedGameMemory.source.publicationCurrent(episode);}}}:selectedGameMemory;
    const gameMemory=qualifiedGameMemory?Object.freeze({...qualifiedGameMemory,source:Object.freeze({...qualifiedGameMemory.source}),...(qualifiedGameMemory.help?{help:Object.freeze({...qualifiedGameMemory.help,options:Object.freeze({...qualifiedGameMemory.help.options}),...(qualifiedGameMemory.help.reply?{reply:Object.freeze({...qualifiedGameMemory.help.reply})}:{})})}:{})}):undefined;
    if(gameMemory?.help&&(!Number.isSafeInteger(gameMemory.help.maximumCandidates)||gameMemory.help.maximumCandidates<1||gameMemory.help.maximumCandidates>4))throw Error("Bounded pending help allocation required");
    this.gameMemoryOptions=gameMemory;
    if(options.sessionEnvironmentId!==undefined&&!validUuid(options.sessionEnvironmentId))throw Error("A valid composition-supplied session environment ID is required");this.sessionEnvironmentId=options.sessionEnvironmentId;
    if(options.experienceTestClock&&options.config.profile!=='test')throw Error('Experience clock injection requires test profile');this.experienceTestClock=options.experienceTestClock;
    if(options.visualInput&&(options.config.profile!=='test'||options.config.authority.authentication!=='local-password'||!options.localAuth||!['127.0.0.1','localhost','::1'].includes(options.host??'127.0.0.1')))throw Error('Visual provider and source injection requires isolated loopback local-auth tests');
    this.visualInput=new VisualInputHost(options.visualInput??{scopeFor:()=>null,sourceFor:()=>null,captureAuthority:()=>({sourceConnected:false,devicePermission:false,hostCaptureLease:false,interpretationAllowed:false,remoteEgressAllowed:false,foregroundVisible:false})},()=>this.invalidateWorldInputs(),()=>this.audience,(publication,selection)=>{this.automaticMemory.queueVisualPublication(publication,selection);});
    const audiencePrivacy:AudienceOptions|undefined=options.audiencePrivacy?{...options.audiencePrivacy,onCameraChanged:(identity,snapshot,reason)=>{
      // Rebind capture first; audience changes still immediately revoke private
      // replies and history without turning authorized camera capture off.
      try{this.visualInput.audienceChanged(identity);}
      finally{this.invalidateWorldInputs();this.invalidateRuntimeInputs('cameraAudienceChanged');}
      try{options.audiencePrivacy?.onCameraChanged?.(identity,snapshot,reason);}
      catch{/* An optional observer cannot undo the host's privacy transition. */}
    }}:undefined;
    this.acknowledgmentAlignment=options.acknowledgmentAlignment;this.acknowledgmentRequiresSync=options.acknowledgmentRequiresSync;
    this.restoreQuarantine=options.config.storage.databasePath!==':memory:'&&existsSync(join(dirname(options.config.storage.databasePath),'restore-quarantine.json'));
    if(this.restoreQuarantine && (options.config.authority.authentication!=='local-password'||!['fixture','local-human'].includes(options.config.authority.provider)||options.config.providers.world!=='fixture'||options.config.providers.capability!=='fixture'||options.config.pwceProfile||options.incidentReview||options.urgentConditions||options.urgentAway||options.telegram||options.capabilityProvider||options.canonicalAuthority||options.canonicalCapabilities||options.audiencePrivacy?.poll||!['127.0.0.1','::1','localhost'].includes(options.host??'127.0.0.1')))throw new Error('Restored authority is quarantined; use local authentication, loopback and fixture world/capability bindings');
    this.incidentReview=options.incidentReview?new PwceIncidentClient(options.incidentReview):undefined; if(options.initiativeSimulation&&options.config.profile!=="test")throw new Error("Initiative simulation requires an explicitly enabled test profile"); this.config = options.config; this.host = options.host ?? "127.0.0.1"; this.port = options.port ?? 0; this.shutdownDeadlineMs = options.shutdownDeadlineMs ?? 2_000; this.controlUiDirectory = options.controlUiDirectory ?? uiRoot; this.profileLoader = options.profileLoader ?? loadProfile; this.providers = createProviderRegistry(this.config); this.database = new Database({ path: this.config.storage.databasePath }); this.migrationRecords = this.database.migrate(); this.presentationPackages = new PresentationPackages(options.presentationPackages?{directory:options.presentationPackages.directory,...(options.presentationPackages.catalogOnly===true?{catalogOnly:true}:{}),ownerPrincipalId:options.presentationPackages.ownerPrincipalId??(()=>this.config.authority.authentication==='local-password'?(this.database.connection.prepare('SELECT principal_id AS id FROM local_accounts WHERE owner=1 AND disabled=0').get() as {id:string}|undefined)?.id:undefined)}:undefined); this.presentationSelection = new PresentationSelection(this.database); this.audience=(this.restoreQuarantine||options.audiencePrivacy)?new AudienceCoordinator(this.restoreQuarantine?{}:audiencePrivacy,()=>this.invalidateRuntimeInputs("audienceChanged")):undefined; this.storageReady = true; this.gameExperience=gameMemory?new GameExperienceRepository(this.database,{...gameMemory.source,quarantined:()=>this.restoreQuarantine||gameMemory!.source.quarantined(),scopeCurrent:owner=>gameMemory!.source.scopeCurrent(owner)&&!!owner.relationshipId&&!!this.admin?.automaticMemoryAllowed(owner.assistantId,owner.relationshipId,owner.principalId)&&!!this.database.connection.prepare('SELECT 1 FROM local_accounts WHERE principal_id=? AND disabled=0').get(owner.principalId)&&this.personalContextAllowed(owner.assistantId,owner.principalId),retainedSourceCurrent:episode=>gameMemory!.source.retainedSourceCurrent(episode)&&!!episode.scope.relationshipId&&!!this.admin?.automaticMemoryAllowed(episode.scope.assistantId,episode.scope.relationshipId,episode.scope.principalId,episode.summary)}):undefined;this.gameHelp=gameMemory?.help?new GameHelpRepository(this.database,{...gameMemory.help.options,...(gameMemory.source.now?{now:gameMemory.source.now}:{}),pendingCurrent:(item,episode)=>gameMemory.help!.options.pendingCurrent(item,episode)&&!!item.scope.relationshipId&&!!this.admin?.automaticMemoryAllowed(item.scope.assistantId,item.scope.relationshipId,item.scope.principalId,item.question)&&!!this.admin?.automaticMemoryAllowed(item.scope.assistantId,item.scope.relationshipId,item.scope.principalId,item.attemptsSummary),episodeFor:(owner,id)=>this.gameExperience?.get(owner,id)??null,quarantined:()=>this.restoreQuarantine||gameMemory.source.quarantined(),scopeCurrent:owner=>gameMemory.source.scopeCurrent(owner)&&!!owner.relationshipId&&!!this.admin?.automaticMemoryAllowed(owner.assistantId,owner.relationshipId,owner.principalId)&&!!this.database.connection.prepare('SELECT 1 FROM local_accounts WHERE principal_id=? AND disabled=0').get(owner.principalId)&&this.personalContextAllowed(owner.assistantId,owner.principalId)}):undefined;this.memories = new MemoryRepository(this.database,this.gameExperience?.memorySources(gameMemory!.maximumCandidates)); this.automaticMemory=this.createAutomaticMemory(); this.localAuth = this.config.authority.authentication === "local-password" && options.localAuth ? new LocalAuthentication(this.database, options.localAuth) : undefined; if (this.config.authority.authentication === "local-password" && !this.localAuth) throw new Error("local authentication requires an isolated authentication safety directory"); if(options.pwceActionJournal?.create===true&&!this.config.pwceProfile?.dispatcherTokenSecretRef)throw new Error('PWCE journal provisioning requires explicit dispatcher configuration'); this.pwceJournal=this.localAuth&&options.localAuth&&this.config.pwceProfile&&(this.config.pwceProfile.dispatcherTokenSecretRef||options.pwceActionJournal) ? new PwceActionJournal({stateDirectory:options.localAuth.stateDirectory,deploymentId:this.config.pwceProfile.lifestreamEnvironmentId,...(options.pwceActionJournal?.create!==undefined?{create:options.pwceActionJournal.create}:{})}) : undefined; this.securityAdmin = this.localAuth ? new SecurityAdministration(this.database, this.localAuth, options.capabilityProvider, options.localAuth?.now,options.capabilitySchemas,options.capabilityProviderIdentity) : undefined; const canonicalCapabilities = this.restoreQuarantine || options.canonicalCapabilities === null ? undefined : options.canonicalCapabilities ?? (this.localAuth && !options.canonicalAuthority && !options.capabilityProvider && this.config.providers.capability === "fixture" && ["fixture","local-human"].includes(this.config.authority.provider) ? createFixtureCapabilities(this.database, () => this.config.providers.capability === "fixture" && ["fixture","local-human"].includes(this.config.authority.provider) && this.config.authority.authentication === "local-password") : undefined); if (canonicalCapabilities && (options.canonicalAuthority || options.capabilityProvider || !this.localAuth || this.config.authority.provider === "pwce" || this.config.providers.capability !== canonicalCapabilities.providerRef)) throw new Error("Canonical capabilities require one explicitly selected local capability composition"); const canonicalProviderRef = canonicalCapabilities?.providerRef, canonicalAuthorityRef = this.config.authority.provider; this.canonicalPreparation = this.localAuth && canonicalCapabilities ? new CanonicalCapabilityPreparation(this.database, this.localAuth, canonicalCapabilities, options.localAuth?.now, () => this.config.providers.capability === canonicalProviderRef && this.config.authority.provider === canonicalAuthorityRef && this.config.authority.authentication === "local-password") : undefined; this.pwcePreparation = this.localAuth ? new PwceActionPreparation(this.database,this.localAuth,(assistantId,local,call)=>this.pwceCapabilityOwner(assistantId,local,call)) : undefined; this.canonicalDispatch = this.canonicalPreparation && this.localAuth && canonicalCapabilities ? new CanonicalCapabilityDispatch(this.database, this.localAuth, this.canonicalPreparation, canonicalCapabilities, options.localAuth?.now) : undefined; this.canonicalAuthority = this.localAuth ? new CanonicalAuthorityApi(this.database, this.localAuth, this.canonicalPreparation ?? options.canonicalAuthority, options.localAuth?.now) : undefined; this.initiative = new RelationalInitiativeCoordinator(8, new InitiativeLedgerRepository(this.database)); this.admin = new AssistantAdminApi(new AssistantProfileRepository(this.database), this.memories, this.database,()=>isolatedLabRuntime(this.providers,this.config),this.config.storage.databasePath===":memory:"?undefined:join(options.localAuth?.stateDirectory??this.config.storage.artifactDirectory,"relationship-recovery")); this.initiativeHost=new InitiativeHost(this.database,options.initiativeSimulation); this.urgentAttention=new UrgentAttentionHost(this.database,options.urgentConditions); if(options.reminderHost&&!this.restoreQuarantine){this.reminderDisplays=options.reminderDisplays;this.listClock=options.reminderHost.now;this.reminderHost=new ReminderHost(this.database,options.reminderHost);} this.configureUrgentAway(options); this.configureTelegram(options); this.gameHost=options.gameHost&&this.localAuth&&!this.restoreQuarantine?new GameHostPort(this.database,options.gameHost):undefined; this.server = createServer((request, response) => { void this.dispatchRequest(request, response).catch(error => { if (!response.headersSent && CanonicalAuthorityApi.matches(requestPath(request))) { const failure = canonicalAuthorityFailure(error, { requestId: typeof request.headers["x-request-id"] === "string" ? request.headers["x-request-id"] : undefined, correlationId: typeof request.headers["x-correlation-id"] === "string" ? request.headers["x-correlation-id"] : undefined }); json(response, failure.status, failure.body); } else if (!response.headersSent) json(response, error instanceof AuthenticationError ? error.status : 500, { code: error instanceof AuthenticationError ? error.code : "request_failed", message: error instanceof AuthenticationError ? error.message : "request could not be completed" }); else if (!response.writableEnded) response.end(); }); }); this.server.on("upgrade", (request, socket, head) => { void this.handleAudioUpgrade(request, socket, head); }); }
  get health(): Json { const providerHealth: Record<string, ProviderInstanceHealth> = this.providers.providers; const ready = this.storageReady && this.providers.ready && this.state === "ready" && this.listening && !this.profileSwitching; const status = this.state === "starting" || this.profileSwitching ? "starting" : this.state === "draining" ? "draining" : this.state === "stopped" ? "stopped" : ready ? "ready" : "degraded"; return { status, profile: this.config.profile, configurationDigest: redactedDigest(this.config), inference: { model: this.config.inferenceProfile?.servedModelName ?? this.config.providers.inference, revision: this.config.inferenceProfile?.modelRevision ?? providerHealth.inference?.revision ?? "workspace" }, storage: this.storageReady ? "ready" : "unavailable", migrations: { applied: this.migrationRecords.length, ids: this.migrationRecords.map((migration) => migration.id), expectedIds: [...this.expectedMigrationIds] }, authority: this.localAuth ? "local-authenticated" : this.config.authority.provider === "fixture" ? "fixture-authenticated" : "unavailable", providers: providerHealth, acceptingInteractions: ready }; }
  async start(): Promise<void> { if (this.listening) return; assertPortableComputeConfiguration(); await ensureStorage(this.config); this.migrationRecords = this.database.migrate(); this.storageReady = true; await new Promise<void>((resolveStart, reject) => { const onError = (error: Error) => { this.server.off("listening", onListening); reject(error); }; const onListening = () => { this.server.off("error", onError); resolveStart(); }; this.server.once("error", onError); this.server.once("listening", onListening); this.server.listen(this.port, this.host); }); this.listening = true; await this.providers.probe(); this.state = this.providers.ready ? "ready" : "degraded"; this.reminderHost?.start(); this.urgentAway?.start(); this.telegram?.start();this.telegramAlerts?.start(); if(this.state==="ready"){this.acknowledgments.start();this.experience.start();} }
  async runBoundedWork<T>(work: Promise<T>): Promise<T> { if (this.state !== "ready") throw new Error("server is not accepting work"); const tracked = work.finally(() => this.activeWork.delete(tracked)); this.activeWork.add(tracked); return tracked as Promise<T>; }
  admitRelationalOpportunity(opportunity: Parameters<RelationalInitiativeCoordinator["admit"]>[0], eligibility: Parameters<RelationalInitiativeCoordinator["admit"]>[1]) { if (this.state !== "ready") return { admitted: false as const, reason: "endpointUnavailable" as const }; return this.initiative.admit(opportunity, eligibility); }
  async shutdown(deadlineMs = this.shutdownDeadlineMs): Promise<void> { if (this.state === "stopped") return; this.state = "draining"; this.reminderHost?.close(); this.gameHost?.close(); this.telegramAlerts?.close();this.telegramAlerts=undefined;this.telegramNoticeAuthority=undefined;this.telegramAudience?.close();this.telegramAudience=undefined;await this.telegram?.close();this.telegram=undefined; this.urgentAway?.close(); this.urgentAttention.close(); this.sessionHandoff?.close(); this.acknowledgmentService?.close();this.acknowledgmentService=undefined; await this.experiential?.close();this.experiential=undefined; await this.automaticMemory.close(); this.audience?.close(); this.providers.world?.close(); this.providers.pwceCapabilities?.close(); this.invalidateRuntimeInputs('shutdown'); this.listening = false; for (const session of this.audioSessions) session.close(); this.audioSessions.clear(); this.audioServer.close(); const close = new Promise<void>((resolveClose) => this.server.close(() => resolveClose())); const bounded = Promise.allSettled([...this.activeWork]).then(() => undefined); await Promise.race([Promise.all([close, bounded]), new Promise<void>((resolveDeadline) => setTimeout(resolveDeadline, deadlineMs))]); this.server.closeAllConnections(); this.activeWork.clear();this.conversationHistory.clear(); this.initiativeHost.close(); this.admin.close(); this.pwceJournal?.close(); this.database.close(); this.state = "stopped"; }
  address(): { host: string; port: number } { const address = this.server.address(); if (!address || typeof address === "string") throw new Error("server is not listening"); return { host: address.address, port: address.port }; }
  private get localOrigin(): string { return `http://${this.host}:${this.address().port}`; }
  private get cookieName(): string { return `lifestream_${this.address().port}`; }
  private sessionToken(request: IncomingMessage): string { const entry = (request.headers.cookie ?? "").split(";").map(part => part.trim()).find(part => part.startsWith(`${this.cookieName}=`)); return entry?.slice(this.cookieName.length + 1) ?? ""; }
  private requestContext(request: IncomingMessage, administration: boolean): AuthContext | LocalContext | undefined {
    if (this.localAuth) return this.localAuth.context(this.sessionToken(request), this.localOrigin, administration);
    return this.config.authority.authentication === "fixture" ? fixtureContext(request, originFor(request)) : undefined;
  }
  private gameHostActor(request:IncomingMessage,administration:boolean):GameHostActor {
    this.assertLocalRequest(request,true);
    if(!this.localAuth||this.restoreQuarantine)throw new AuthenticationError(503,'game_host_unavailable');
    const auth=this.localAuth,context=this.requestContext(request,administration) as LocalContext|undefined;
    if(!context)throw new AuthenticationError();
    const csrf=request.headers['x-lifestream-csrf'];if(typeof csrf!=='string')throw new AuthenticationError(403,'csrf_rejected');auth.csrf(context,csrf,administration);
    let pinned:string|undefined;
    const current=(scope:ActivityScope)=>{
      try{
        auth.assertCurrent(context,false);
        if(this.restoreQuarantine||!this.audiencePermits(context)||scope.principalId!==context.principalId||scope.contextBinding.sessionId!==context.sessionId||!scope.relationshipId||scope.environmentId!==this.sessionEnvironmentId||!this.personalContextAllowed(scope.assistantId,scope.principalId))return false;
        if(!this.database.connection.prepare('SELECT 1 FROM local_assistant_permissions WHERE principal_id=? AND assistant_id=? AND administer=1').get(context.principalId,scope.assistantId))return false;
        const session=this.database.connection.prepare("SELECT conversation_id,endpoint_id,revision FROM sessions WHERE id=? AND status='active'").get(context.sessionId),endpoint=readSessionEndpoint(this.database,context.sessionId);
        if(!session||session.conversation_id!==scope.contextBinding.conversationId||session.endpoint_id!==scope.contextBinding.endpointId||endpoint.endpoint?.endpointId!==scope.contextBinding.endpointId||endpoint.endpoint.privacyClass!=='personal'||endpoint.endpoint.health!=='healthy')return false;
        const relationship=this.database.connection.prepare('SELECT payload_json FROM assistant_relationships WHERE relationship_id=? AND assistant_id=? AND user_id=?').get(scope.relationshipId,scope.assistantId,context.principalId);
        if(!relationship||JSON.parse(relationship.payload_json as string).status!=='active'||this.admin.conversationRelationshipId(scope.assistantId,scope.relationshipId,context.principalId)!==scope.relationshipId)return false;
        const current=JSON.stringify([session,endpoint,relationship.payload_json,this.admin.contextBoundary(scope.assistantId,scope.relationshipId,context.principalId)]);
        pinned??=current;return pinned===current;
      }catch{return false;}
    };
    return Object.freeze({principalId:context.principalId,sessionId:context.sessionId,isCurrent:current,...(this.gameRuntimeOptions?{runtimeFor:(scope:ActivityScope,repository:import('@lifestream/storage-sqlite').ActivityCheckpointRepository)=>{
      const options=this.gameRuntimeOptions!,registry=this.providers,admin=this.admin,provider=registry.inference;
      if(this.activeGameRuntimes.size>=32||this.activeGameRuntimes.has(scope.runId)||!provider||registry.providers.inference?.status!=='healthy'||!current(scope))return null;
      const authorized=()=>this.state==='ready'&&!this.profileSwitching&&this.providers===registry&&this.admin===admin&&registry.inference===provider&&registry.providers.inference?.status==='healthy'&&current(scope);
      const runtime=createAuthenticatedGameRuntime(scope,options,repository,{current:authorized,
        prepare:()=>this.prepareRuntimeInput({assistantId:scope.assistantId,relationshipId:scope.relationshipId,userInput:''},context,'inactive','sessionEndpoint',authorized,'activityStep'),
        cancel:key=>{admin.discovery.cancelBackground(key,'scopeInvalidated');},
        publishEpisode:episode=>this.publishGameEpisode(episode),
        run:(step,repo,publication,runCurrent)=>{
          const health=registry.providers.inference!,revision=health.revision;
          const selected={configurationDigest:redactedDigest(this.config),providerRef:health.implementation,providerRevision:revision,model:this.config.inferenceProfile?.servedModelName??'unavailable',modelArtifactDigest:this.config.inferenceProfile?.modelArtifactDigest??null,healthy:health.status==='healthy',fixture:health.fixture};
          const defaultBounds=providerPriorityBounds(this.config,health),qualification=defaultBounds?null:qualifiedGameInferenceBounds(options,selected),bounds=defaultBounds??qualification;
          return runCheckpointedGamePlanning({...step,scope:structuredClone(step.scope),provider},{repository:repo,background:admin.discovery,providerRevision:revision,tokenizerIdentity:'selected-model-tokenizer:'+(this.config.inferenceProfile?.servedModelName??'unavailable'),...(bounds?{providerPreemptionBoundMs:bounds.preemptionBoundMs,providerSlotReleaseBoundMs:bounds.slotReleaseBoundMs}:{}),current:(scope,checkpoint)=>authorized()&&runCurrent()&&(!qualification||qualification.current())&&publication.current(scope,checkpoint),terminalRef:publication.terminalRef,publishDecision:result=>authorized()&&runCurrent()&&publication.publishDecision(result)});
        }});
      if(runtime)this.activeGameRuntimes.set(scope.runId,runtime);return runtime;
    }}:{})});
  }
  private runtimeAuthorized(request: IncomingMessage, assistantId: unknown): boolean {
    const context = this.requestContext(request, false);
    if (!context||this.sessionEnded(context.sessionId)) return false;
    if (!this.localAuth || typeof assistantId !== "string" || !assistantId) return true;
    return !!this.database.connection.prepare("SELECT 1 FROM local_assistant_permissions WHERE principal_id=? AND assistant_id=? AND administer=1").get(context.principalId, assistantId);
  }
  private assertLocalRequest(request: IncomingMessage, mutation: boolean): void {
    if (request.headers.host !== new URL(this.localOrigin).host || (request.headers.origin !== undefined && request.headers.origin !== this.localOrigin) || (mutation && request.headers.origin !== this.localOrigin)) throw new AuthenticationError(403, "origin_rejected");
    if (!["127.0.0.1", "localhost", "::1"].includes(this.host)) throw new AuthenticationError(503, "local_auth_requires_loopback_transport");
  }
  private pwceCapabilityOwner(assistantId: string, local: LocalContext, call: import("@lifestream/runtime/capabilities/ports").CapabilityCallContext) {
    this.localAuth!.assertCurrent(local);
    if (!this.localAuth!.canAdminister(local, assistantId)) throw new AuthenticationError(403,"assistant_scope_denied");
    const provider=this.providers.pwceCapabilities;
    const snapshot=()=>({ endpoint:readSessionEndpoint(this.database,local.sessionId), session:this.database.connection.prepare("SELECT conversation_id,interaction_id FROM sessions WHERE id=? AND status='active'").get(local.sessionId) as {conversation_id:string;interaction_id:string}|undefined });
    const owned=snapshot(),endpoint=owned.endpoint.endpoint;
    if(!provider||!endpoint||endpoint.privacyClass!=="personal"||endpoint.health!=="healthy"||!owned.session)throw new AuthenticationError(503,"pwce_capability_scope_unavailable");
    const source=JSON.stringify(owned),configuration=JSON.stringify(this.config.pwceProfile);
    const owner={assistantId,principalId:local.principalId,sessionId:local.sessionId,endpointId:endpoint.endpointId,conversationId:owned.session.conversation_id,interactionTraceId:owned.session.interaction_id,audienceKnown:true,revision:createHash("sha256").update(source).digest("hex"),isCurrent:()=>{
      try{this.localAuth!.assertCurrent(local);return call.isCurrent()&&this.localAuth!.canAdminister(local,assistantId)&&this.providers.pwceCapabilities===provider&&this.config.providers.world==="pwce"&&this.config.providers.capability==="pwce"&&this.config.authority.provider==="pwce"&&JSON.stringify(this.config.pwceProfile)===configuration&&JSON.stringify(snapshot())===source;}catch{return false;}
    }};
    return {provider,owner};
  }
  private async pwceCapabilityCatalog(assistantId: string, local: LocalContext, call: import("@lifestream/runtime/capabilities/ports").CapabilityCallContext) {
    const {provider,owner}=this.pwceCapabilityOwner(assistantId,local,call);
    try{return {...await provider.discover(owner,call),preparationAvailable:true,confirmationAvailable:!!this.pwceJournal&&!!this.config.pwceProfile?.dispatcherTokenSecretRef,limitation:"PWCE owns permissions and action approval. Read current permissions or prepare the exact action for review; execution requires separate configured dispatch custody."};}catch{throw new AuthenticationError(503,"pwce_capability_discovery_unavailable");}
  }
  private async pwceGrantList(rawUrl:string,local:LocalContext,call:import("@lifestream/runtime/capabilities/ports").CapabilityCallContext){
    const url=new URL(rawUrl,'http://lifestream.invalid');
    for(const key of url.searchParams.keys())if(!['assistantId','states','limit','cursor'].includes(key)||url.searchParams.getAll(key).length!==1)throw new AuthenticationError(422,'authority_invalid_query');
    const payload={assistantId:url.searchParams.get('assistantId'),states:url.searchParams.has('states')?url.searchParams.get('states')!.split(','):[],page:{limit:url.searchParams.has('limit')?Number(url.searchParams.get('limit')):50,cursor:url.searchParams.get('cursor')}};
    const normalized={schemaVersion:'1.0.0',requestId:call.requestId,correlationId:call.correlationId,idempotencyKey:null,payload};
    if(!(pwceGrantValidator??=createContractValidator()).validate('https://lifestream.dev/contracts/runtime-api/1.0.0#/$defs/ListAuthorityGrantsRequest',normalized).valid||payload.states.length||payload.page.cursor!==null)throw new AuthenticationError(422,'pwce_grant_query_unsupported');
    const {provider,owner}=this.pwceCapabilityOwner(payload.assistantId!,local,call),result=await provider.getGrants(owner,call,{states:[],page:payload.page});
    if(result.outcome.status!=='succeeded')throw new AuthenticationError(503,'pwce_grants_unavailable');
    const body={schemaVersion:'1.0.0',requestId:result.requestId,correlationId:result.correlationId,status:'succeeded',sourceRevision:result.outcome.payload.sourceRevision,result:result.outcome.payload,error:null};
    if(!(pwceGrantValidator??=createContractValidator()).validate('https://lifestream.dev/contracts/runtime-api/1.0.0#/$defs/ListAuthorityGrantsResponse',body).valid)throw new AuthenticationError(503,'pwce_grants_unavailable');
    return {status:200,body};
  }
  private issueCookie(response: ServerResponse, session: LocalSession): Record<string, unknown> { response.setHeader("set-cookie", `${this.cookieName}=${session.token}; Path=/; HttpOnly; SameSite=Strict`); const { token: _token, ...publicSession } = session; return publicSession; }
  private async dispatchRequest(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = requestPath(request), method = request.method ?? "GET";
    if (this.state === "draining" || this.state === "stopped") { response.setHeader("connection", "close"); throw new AuthenticationError(503, "server_draining"); }
    if(isGameHostPath(path))return handleGameHostHttp(this.gameHost,request,response,path,administration=>this.gameHostActor(request,administration));
    if (this.localAuth) this.assertLocalRequest(request, !["GET", "HEAD"].includes(method));
    if(this.restoreQuarantine && (path.startsWith('/api/authority/')||CanonicalCapabilityPreparation.matches(path)||CanonicalCapabilityDispatch.matches(path)))throw new AuthenticationError(423,'restored_authority_quarantined');
    if(path==='/api/runtime/v1/recovery'&&method==='GET'){if(!this.localAuth)throw new AuthenticationError(401,'authentication_required');if(!this.requestContext(request,true))throw new AuthenticationError();return json(response,200,{quarantined:this.restoreQuarantine,authority:this.restoreQuarantine?'withheld':'configured',humanAcceptance:false});}
    if(this.localAuth&&['/api/runtime/v1/messages','/api/runtime/v1/stt','/api/runtime/v1/tts'].includes(path)){const context=this.requestContext(request,false);if(context&&this.sessionEnded(context.sessionId))return json(response,409,{code:'session_ended',message:'This conversation has moved. Sign in again to start another conversation here.'});}
    if(path==='/api/runtime/v1/handoff'||/^\/api\/runtime\/v1\/sessions\/[^/]+\/handoff$/.test(path))return this.handleHandoff(request,response,path,method);
    if (path.startsWith("/api/auth/v1/")) return this.handleAuthentication(request, response);
    if (path.startsWith('/api/runtime/vision/v1/')) return this.handleVisualInput(request,response,path,method);
    if(/^\/api\/admin\/v1\/assistants\/[^/]+\/relationships\/[^/]+\/experience\/v1$/.test(path)){
      const context=this.requestContext(request,true) as LocalContext|undefined;if(!context||!this.localAuth)throw new AuthenticationError();const parts=path.split('/'),scope={assistantId:parts[5]!,relationshipId:parts[7]!,principalId:context.principalId};
      if(!this.localAuth.canAdminister(context,scope.assistantId)||this.admin.conversationRelationshipId(scope.assistantId,scope.relationshipId,context.principalId)!==scope.relationshipId||!this.audiencePermits(context))throw new AuthenticationError(403,'experience_scope_unavailable');if(request.url?.includes('?'))throw new AuthenticationError(422,'experience_invalid_query');
      if(method==='POST'){this.localAuth.csrf(context,String(request.headers['x-lifestream-csrf']??''));const body=asObject(await readBody(request));if(!createContractValidator().validate('https://lifestream.dev/contracts/experiential-learning/1.0.0#/$defs/Request',body).valid)throw new AuthenticationError(422,'experience_invalid_request');try{this.experience.reconcile(scope);const expected=Number(body!.expectedRevision),repo=this.experience.repository;
        if(body!.operation==='configure')repo.configure(scope,expected,{enabled:body!.enabled as boolean,frozen:body!.frozen as boolean,retention:'sourceBound',topicPolicies:body!.topicPolicies as import('@lifestream/contracts/experience').State['configuration']['topicPolicies']},this.experiencePolicy(scope));
        else if(body!.operation==='seed')repo.seed(scope,expected,body!.dimension as import('@lifestream/contracts/experience').Dimension,Number(body!.value),this.experiencePolicy(scope));
        else if(body!.operation==='reverse')repo.reverse(scope,expected,String(body!.lineageId));else repo.reset(scope,expected);this.invalidateRuntimeInputs();
      }catch(error){return json(response,409,{code:'experience_conflict',message:error instanceof Error?error.message:'Experience revision changed.'});}}
      else if(method!=='GET')throw new AuthenticationError(405,'experience_method_not_allowed');const inspected=this.experience.inspect(scope);if(!createContractValidator().validate('https://lifestream.dev/contracts/experiential-learning/1.0.0#/$defs/Response',inspected).valid)throw Error('Invalid experience inspection');return json(response,200,inspected);
    }
    if(/^\/api\/admin\/v1\/assistants\/[^/]+\/acknowledgments(?:\/(?:audio|visemes)\/[a-f0-9]{64})?$/.test(path))return this.handleAcknowledgments(request,response);
    if(/^\/api\/admin\/v1\/assistants\/[^/]+\/voices(?:\/(?:activate|remove))?$/.test(path))return this.handleSavedVoices(request,response);
    if (this.localAuth && (path.startsWith("/api/admin/v1/") || path.startsWith("/api/authority/v1/"))) {
      const context = this.requestContext(request, true) as LocalContext | undefined; if (!context) throw new AuthenticationError();
      const body = method === "GET" ? {} : asObject(await ((CanonicalAuthorityApi.matches(path) || CanonicalCapabilityPreparation.matches(path) || CanonicalCapabilityDispatch.matches(path)) ? readCanonicalAuthorityBody(request) : readBody(request))); if (!body) throw new AuthenticationError(422, "invalid_request");
      if (method !== "GET") { this.localAuth.csrf(context, String(request.headers["x-lifestream-csrf"] ?? "")); if (body.authoredBy === "ai" || body.authoredBy === "model") throw new AuthenticationError(403, "ai_change_requires_proposal_review"); }
      const initiativePath=/^\/api\/admin\/v1\/assistants\/[^/]+\/relationships\/[^/]+\/initiative\/v1$/u.test(path);
      if(method==="POST"&&initiativePath&&!["inspect","draft","preview","activate","rollback","compare"].includes(String(body.operation)))return this.handleInitiative(request,response,path,context,body);
      const canonicalPath = CanonicalAuthorityApi.matches(path);
      const cancellation = new AbortController();
      const onClose=()=>{if(!response.writableEnded)cancellation.abort();};response.once("close",onClose);
      const call={requestId:randomUUID(),correlationId:randomUUID(),deadlineAt:new Date(Date.now()+5000).toISOString(),executionMode:"live" as const,signal:cancellation.signal,isCurrent:()=>{try{this.localAuth!.assertCurrent(context);const assistantId=path.split("/").filter(Boolean)[4];return (canonicalPath || !!assistantId&&this.localAuth!.canAdminister(context,assistantId))&&!["draining","stopped"].includes(this.state);}catch{return false;}}};
      let result: AdminResult & { replayed?: boolean };
      try {if(method==='GET'&&path==='/api/authority/v1/grants'&&this.config.authority.provider==='pwce'){result=await this.pwceGrantList(request.url??path,context,{...call,requestId:typeof request.headers["x-request-id"]==="string"?request.headers["x-request-id"]:call.requestId,correlationId:typeof request.headers["x-correlation-id"]==="string"?request.headers["x-correlation-id"]:call.correlationId});}
      else if(/^\/api\/authority\/v1\/assistants\/[^/]+\/tools\/grant-summary-evidence\/[^/]+$/.test(path)&&this.config.authority.provider==='pwce'){
        if(method!=='GET')throw new AuthenticationError(405,'pwce_grant_evidence_read_only');if(request.url?.includes('?'))throw new AuthenticationError(422,'authority_invalid_query');const parts=path.split('/').filter(Boolean),{provider,owner}=this.pwceCapabilityOwner(parts[4]!,context,call);try{result={status:200,body:await provider.grantEvidence(owner,call,'pwce:grant-summary:'+parts[7]!) };}catch{throw new AuthenticationError(503,'pwce_grant_evidence_unavailable');}
      }else if (method === "GET" && /^\/api\/authority\/v1\/assistants\/[^/]+\/tools$/.test(path) && (this.canonicalPreparation || this.config.authority.provider === "pwce")) { if(request.url?.includes("?")) throw new AuthenticationError(422,"invalid_capability_query"); result={status:200,body:this.config.authority.provider === "pwce" ? await this.pwceCapabilityCatalog(path.split("/")[5]!,context,call) : await this.canonicalPreparation!.catalog(path.split("/")[5]!,context,call)}; } else if (/^\/api\/authority\/v1\/assistants\/[^/]+\/tools\/invocations\/[^/]+\/preparation$/.test(path)) {
        if (method !== "GET") throw new AuthenticationError(405,"capability_inspection_method_not_allowed");
        if (request.url?.includes("?")) throw new AuthenticationError(422,"invalid_preparation_query");
        if (!this.canonicalPreparation && !(this.config.authority.provider === "pwce" && this.pwcePreparation)) throw new AuthenticationError(503,"capability_preparation_unavailable");
        const parts = path.split("/").filter(Boolean);
        result = { status: 200, body: this.config.authority.provider === "pwce" ? {...await this.pwcePreparation!.inspect(parts[4]!,parts[7]!,context,call),confirmationAvailable:!!this.pwceJournal&&!!this.config.pwceProfile?.dispatcherTokenSecretRef} : await this.canonicalPreparation!.inspect(parts[4]!, parts[7]!, context, call) };
      } else if (/^\/api\/authority\/v1\/assistants\/[^/]+\/tools\/invocations\/[^/]+\/status$/.test(path)&&this.config.authority.provider==='pwce') {
        if(method!=='GET')throw new AuthenticationError(405,'pwce_status_method_not_allowed');
        if(request.url?.includes('?'))throw new AuthenticationError(422,'invalid_status_query');
        if(!this.pwcePreparation||!this.pwceJournal)throw new AuthenticationError(503,'pwce_journal_unavailable');
        const parts=path.split('/').filter(Boolean);result={status:200,body:await this.pwcePreparation.readStatus(parts[4]!,parts[7]!,context,call,this.pwceJournal),replayed:true};
      } else if (/^\/api\/authority\/v1\/assistants\/[^/]+\/tools\/invocations\/[^/]+\/confirm$/.test(path)&&this.config.authority.provider==='pwce') {
        if(method!=='POST')throw new AuthenticationError(405,'pwce_confirmation_method_not_allowed');
        if(request.url?.includes('?'))throw new AuthenticationError(422,'invalid_confirmation_query');
        if(!this.pwcePreparation||!this.pwceJournal)throw new AuthenticationError(503,'pwce_dispatch_not_configured');
        const dispatcher=createPwceDispatcher(this.config);if(!dispatcher)throw new AuthenticationError(503,'pwce_dispatch_not_configured');
        const parts=path.split('/').filter(Boolean);
        result={status:200,body:await this.pwcePreparation.dispatchConfirmed(parts[4]!,parts[7]!,context,String(request.headers['x-lifestream-csrf']??''),body,call,this.pwceJournal,dispatcher)};
      } else if (/^\/api\/authority\/v1\/assistants\/[^/]+\/tools\/invocations\/[^/]+\/request-approval$/.test(path) && this.config.authority.provider==='pwce') {
        if(method!=='POST')throw new AuthenticationError(405,'pwce_approval_method_not_allowed');
        if(request.url?.includes('?'))throw new AuthenticationError(422,'invalid_approval_query');
        if(!this.pwcePreparation||!this.pwceJournal)throw new AuthenticationError(503,'pwce_dispatch_not_configured');
        const dispatcher=createPwceDispatcher(this.config);if(!dispatcher)throw new AuthenticationError(503,'pwce_dispatch_not_configured');
        const parts=path.split('/').filter(Boolean);result={status:200,body:await this.pwcePreparation.requestProviderApproval(parts[4]!,parts[7]!,context,String(request.headers['x-lifestream-csrf']??''),body,call,this.pwceJournal,dispatcher)};
      } else if (/^\/api\/authority\/v1\/assistants\/[^/]+\/tools\/invocations\/[^/]+\/(review-approval|resume-approved)$/.test(path) && this.config.authority.provider==='pwce') {
        if(method!=='POST')throw new AuthenticationError(405,'pwce_approval_method_not_allowed');
        if(request.url?.includes('?'))throw new AuthenticationError(422,'invalid_approval_query');
        if(!this.pwcePreparation||!this.pwceJournal)throw new AuthenticationError(503,'pwce_journal_unavailable');
        const resume=path.endsWith('/resume-approved'),dispatcher=resume?createPwceDispatcher(this.config):undefined;if(resume&&!dispatcher)throw new AuthenticationError(503,'pwce_dispatch_not_configured');
        const parts=path.split('/').filter(Boolean);result={status:200,body:await this.pwcePreparation.reviewApproved(parts[4]!,parts[7]!,context,String(request.headers['x-lifestream-csrf']??''),body,call,this.pwceJournal,dispatcher)};
      } else if (CanonicalCapabilityDispatch.matches(path) && this.canonicalDispatch) { if (request.url?.includes("?")) throw new AuthenticationError(422,"invalid_dispatch_query"); result=await this.canonicalDispatch.handle(method,path,context,body,call); } else if (CanonicalCapabilityPreparation.matches(path)) { if (method !== "POST") throw new AuthenticationError(405,"capability_preparation_method_not_allowed"); if ((!this.canonicalPreparation && !(this.config.authority.provider === "pwce" && this.pwcePreparation)) || request.url?.includes("?")) throw new AuthenticationError(503,"capability_preparation_unavailable"); const parts=path.split("/").filter(Boolean); const prepared=this.config.authority.provider === "pwce" ? await this.pwcePreparation!.prepare(parts[4]!,parts[6]!,context,body,call) : await this.canonicalPreparation!.prepare(parts[4]!,parts[6]!,context,body,call); result={status:prepared.replayed?200:201,body:{...prepared,...(this.config.authority.provider==='pwce'?{confirmationAvailable:!!this.pwceJournal&&!!this.config.pwceProfile?.dispatcherTokenSecretRef}:{}),grantsAuthority:false,dispatchStarted:false},replayed:prepared.replayed}; } else result=canonicalPath&&this.config.authority.provider!=="pwce" ? await this.canonicalAuthority!.handle(method,request.url ?? path,context,body,{ requestId: typeof request.headers["x-request-id"] === "string" ? request.headers["x-request-id"] : undefined, correlationId: typeof request.headers["x-correlation-id"] === "string" ? request.headers["x-correlation-id"] : undefined },call) : path.startsWith("/api/authority/v1/")&&this.config.authority.provider!=="pwce" ? await this.securityAdmin!.handle(method,path,context,body,call) : this.applyProtected(method,path,context,body);}
      finally{response.removeListener("close",onClose);cancellation.abort();}
      if (canonicalPath && this.config.authority.provider === "pwce" && !(method === "GET" && path === "/api/authority/v1/grants")) result = canonicalAuthorityFailure(new AuthenticationError(503, "pwce_authority_unavailable"), method === "GET" ? { requestId: typeof request.headers["x-request-id"] === "string" ? request.headers["x-request-id"] : undefined, correlationId: typeof request.headers["x-correlation-id"] === "string" ? request.headers["x-correlation-id"] : undefined } : { requestId: typeof body.requestId === "string" ? body.requestId : undefined, correlationId: typeof body.correlationId === "string" ? body.correlationId : undefined });
      if(initiativePath&&body.operation==="inspect"&&result.status===200){const parts=path.split("/").filter(Boolean),owner=this.admin.initiativeOwner(parts[4]!,parts[6]!,context.principalId);if(owner){this.initiativeHost.augmentInspection(owner,context.sessionId,result.body);}}
      if (method !== "GET" && result.status < 400) { this.localAuth.touch(context); if (!extensionReadOnly(path, body) && !("replayed" in result && result.replayed === true)) this.invalidateRuntimeInputs('visualScopeChanged'); }
      return json(response, result.status, result.body);
    }
    if(path==='/api/runtime/v1/my-personal-context')return this.handleMyPersonalContext(request,response);
    if(path==='/api/runtime/v1/my-channel-pairings')return this.handleMyChannelPairings(request,response);
    if(path==='/api/runtime/v1/telegram-notice-authority')return this.handleTelegramNoticeAuthority(request,response);
    if(path==='/api/runtime/v1/channel-subscriptions')return this.handleChannelSubscriptions(request,response);
    if(path==='/api/runtime/v1/urgent/away')return this.handleUrgentAway(request,response);
    if(path==='/api/runtime/v1/urgent'||path==='/api/runtime/v1/urgent/events')return this.handleUrgentAttention(request,response);
    if(path==='/api/runtime/v1/incidents'||path==='/api/runtime/v1/incidents/media'){
      if(method!=='GET')throw new AuthenticationError(405,'incident_review_read_only');
      const context=this.requestContext(request,false) as LocalContext|undefined;if(!context||!this.localAuth)throw new AuthenticationError();
      if(!this.incidentReview)throw new AuthenticationError(503,'incident_review_not_configured');
      const params=new URL(request.url!,'http://localhost').searchParams,assistantId=params.get('assistantId'),evidenceRef=params.get('evidenceRef'),session=readSessionEndpoint(this.database,context.sessionId),endpoint=session.endpoint;
      if([...params.keys()].some(k=>!['assistantId','evidenceRef'].includes(k))||!assistantId||!this.localAuth.canAdminister(context,assistantId)||!endpoint||endpoint.privacyClass!=='personal'||!this.database.connection.prepare('SELECT 1 FROM local_accounts WHERE principal_id=? AND owner=1 AND disabled=0').get(context.principalId)||!this.audiencePermits(context))throw new AuthenticationError(403,'incident_review_private_scope_required');
      const revision=this.audience?.snapshot(this.audienceIdentity(context)).revision,fingerprint=JSON.stringify(session);
      const current=()=>{try{this.localAuth!.assertCurrent(context);return this.localAuth!.canAdminister(context,assistantId)&&this.audiencePermits(context)&&this.audience?.snapshot(this.audienceIdentity(context)).revision===revision&&JSON.stringify(readSessionEndpoint(this.database,context.sessionId))===fingerprint;}catch{return false;}};
      const identity={assistantRef:assistantId,endpointRef:endpoint.endpointId,participantRefs:[context.principalId],audienceRef:'lifestream.private:'+context.sessionId+':'+String(revision??0)},controller=new AbortController(),closed=()=>controller.abort();response.once('close',closed);
      try{if(path.endsWith('/media')){if(!evidenceRef)throw new AuthenticationError(422,'incident_reference_required');const result=await this.incidentReview.media(evidenceRef,identity,current,controller.signal);if(!current())throw new AuthenticationError(403,'incident_review_scope_changed');response.writeHead(200,{'content-type':result.mime,'content-length':result.bytes.length,'cache-control':'no-store','x-content-type-options':'nosniff'});response.end(result.bytes);return;}
       if(evidenceRef)throw new AuthenticationError(422,'incident_list_query_invalid');return json(response,200,await this.incidentReview.list(identity,current,controller.signal));
      }catch(error){if(error instanceof AuthenticationError)throw error;return json(response,503,{code:'incident_evidence_unavailable',message:'Incident evidence is unavailable or its current scope changed. Refresh after checking the source.'});}
      finally{response.removeListener('close',closed);controller.abort();}
    }
    if(path==="/api/runtime/v1/memory"){
      const context=this.requestContext(request,false);if(!context||!this.localAuth)throw new AuthenticationError();
      const query=new URL(request.url!,"http://localhost").searchParams;
      const body=method==="POST"?asObject(await readBody(request)):Object.fromEntries(query);
      if(!body||typeof body.assistantId!=="string"||!this.localAuth.canAdminister(context as LocalContext,body.assistantId))throw new AuthenticationError(403,"memory_scope_unavailable");
      const relationshipId=this.admin.conversationRelationshipId(body.assistantId,typeof body.relationshipId==="string"?body.relationshipId:undefined,context.principalId);
      if(!relationshipId)return json(response,409,{code:"memory_relationship_required",message:"Select an owned relationship before enabling automatic memory."});
      const scope={principalId:context.principalId,assistantId:body.assistantId,relationshipId};
      if(method==="POST"){
        this.localAuth.csrf(context as LocalContext,String(request.headers["x-lifestream-csrf"]??""));
        if(body.operation==='configureVisual'){
          if(Object.keys(body).some(k=>!['assistantId','relationshipId','operation','enabled','expectedRevision','retentionMs'].includes(k))||typeof body.enabled!=='boolean'||!Number.isSafeInteger(body.expectedRevision)||!(body.retentionMs===null||Number.isSafeInteger(body.retentionMs)&&Number(body.retentionMs)>0))return json(response,422,{code:'invalid_visual_memory_policy'});
          try{this.automaticMemory.configureVisual(scope,body.enabled,Number(body.expectedRevision),body.retentionMs===null?null:Number(body.retentionMs));}catch{return json(response,409,{code:'visual_memory_policy_unavailable',message:'Enable owned automatic memory and refresh the visual policy before applying.'});}
          return json(response,200,this.automaticMemory.inspect(scope));
        }
        if(body.operation==='correctVisual'){
          if(Object.keys(body).some(k=>!['assistantId','relationshipId','operation','id','expectedRevision','content'].includes(k))||typeof body.id!=='string'||!Number.isSafeInteger(body.expectedRevision)||typeof body.content!=='string'||!body.content.trim()||body.content.length>1200)return json(response,422,{code:'invalid_visual_memory_correction'});
          try{const corrected=this.automaticMemory.correctVisual(scope,body.id,Number(body.expectedRevision),body.content);this.visualInput.retireMemorySource(scope,corrected.sourceObservationIds);}catch{return json(response,409,{code:'visual_memory_correction_conflict',message:'Refresh the observation and current private memory scope before correcting.'});}
          return json(response,200,this.automaticMemory.inspect(scope));
        }
        if(body.operation==='forgetVisual'){
          if(Object.keys(body).some(k=>!['assistantId','relationshipId','operation','id','expectedRevision'].includes(k))||typeof body.id!=='string'||!Number.isSafeInteger(body.expectedRevision))return json(response,422,{code:'invalid_visual_memory_forget'});
          try{const source=this.automaticMemory.inspect(scope).visual.episodes.find(row=>row.episodeId===body.id)?.episode;this.automaticMemory.forgetVisual(scope,body.id,Number(body.expectedRevision));if(source)this.visualInput.retireMemorySource(scope,source.sourceObservationIds);}catch{return json(response,409,{code:'visual_memory_forget_conflict',message:'Refresh the observation inventory before forgetting.'});}
          return json(response,200,this.automaticMemory.inspect(scope));
        }
        if(body.operation==='retry'){
          if(Object.keys(body).some(k=>!['assistantId','relationshipId','operation','id'].includes(k))||typeof body.id!=='string')return json(response,422,{code:'invalid_memory_retry'});
          try{this.automaticMemory.retry(scope,body.id);}catch{return json(response,409,{code:'memory_retry_unavailable'});}return json(response,200,this.automaticMemory.inspect(scope));
        }
        if(Object.keys(body).some(k=>!["assistantId","relationshipId","enabled","expectedRevision"].includes(k))||typeof body.enabled!=="boolean"||!Number.isInteger(body.expectedRevision))return json(response,422,{code:"invalid_memory_policy"});
        try{this.automaticMemory.configure(scope,body.enabled,Number(body.expectedRevision));}catch{return json(response,409,{code:"memory_policy_conflict"});}
      }else if(method!=="GET")return json(response,405,{code:"method_not_allowed"});
      return json(response,200,{...this.automaticMemory.inspect(scope),limitations:["Typed owner statements and explicitly permitted, host-attributed visual episodes use separate paths. Visual episodes remain unverified model observations.","Queued or extracted does not mean saved. Unresolved conflicts require review."]});
    }
    if (path.startsWith("/api/runtime/v1/presentation")) {
      const context=this.requestContext(request,false); if(!context)throw new AuthenticationError();
      const prefix="/api/runtime/v1/presentation/resources/";
      if(path.startsWith(prefix)&&method==="GET") {
        const parts=path.slice(prefix.length).split('/'),id=parts.shift()!;
        try { if(!this.audiencePermits(context))throw new Error("audience restricted"); const resource=this.presentationPackages.resource(context.principalId,id,parts.join('/')); response.writeHead(200,{"content-type":resource.mime,"content-length":resource.bytes.length,"cache-control":"no-store","x-content-type-options":"nosniff"}); response.end(resource.bytes); return; }
        catch { return json(response,404,{code:"presentation_unavailable",message:"Presentation resource unavailable."}); }
      }
      if(path!=="/api/runtime/v1/presentation")return json(response,404,{code:"not_found"});
      const session=readSessionEndpoint(this.database,context.sessionId),endpoint=session.endpoint;
      if(method==="POST") {
        if(this.localAuth)this.localAuth.csrf(context as LocalContext,String(request.headers["x-lifestream-csrf"]??""));
        if(!endpoint||this.activeWork.size>0||this.runtimeFences.size>0)return json(response,409,{code:"presentation_busy",message:"Apply a session endpoint and wait until the turn has finished."});
        const body=asObject(await readBody(request));if(!body)return json(response,422,{code:"invalid_request"});
        // A streamed body may arrive after sign-out, a session revision or the
        // start of playback. Selection is a between-turn operation at commit.
        if(this.localAuth)this.localAuth.assertCurrent(context as LocalContext);
        const current=readSessionEndpoint(this.database,context.sessionId);
        if(current.revision!==session.revision||current.endpoint?.endpointId!==endpoint.endpointId||this.activeWork.size>0||this.runtimeFences.size>0)return json(response,409,{code:"presentation_busy",message:"Session or playback changed. Wait for playback to finish, refresh and try again."});
        try {if(body.id!=="neutral"&&!this.audiencePermits(context))throw new Error("audience restricted");this.presentationSelection.select(context.principalId,endpoint.endpointId,context.sessionId,body,this.presentationPackages);}
        catch{return json(response,409,{code:"presentation_conflict",message:"The package or selection revision changed. Refresh and try again."});}
      } else if(method!=="GET")return json(response,405,{code:"method_not_allowed"});
      return json(response,200,{packages:this.audiencePermits(context)?this.presentationPackages.list(context.principalId):[],selection:endpoint&&this.audiencePermits(context)?this.presentationSelection.read(context.principalId,endpoint.endpointId,context.sessionId):null,endpointId:endpoint?.endpointId??null,neutral:{id:"neutral",label:"Neutral reference",digest:"neutral-v1"},limitations:["Appearance selection does not change Assistant identity, memory or voice."]});
    }
    if(path==='/api/runtime/v1/audience/lease'){
      // Native liveness is an authenticated personal-phone capability. It does
      // not replace the bounded manual declaration API used by other clients.
      const context=this.localAuth?this.requestContext(request,false) as LocalContext|undefined:undefined;
      if(!context)throw new AuthenticationError();
      if(method!=='POST')return json(response,405,{code:'method_not_allowed'});
      this.localAuth!.csrf(context,String(request.headers['x-lifestream-csrf']??''),false);
      const session=readSessionEndpoint(this.database,context.sessionId),identity=this.audienceIdentity(context);
      const body=asObject(await readBody(request));this.localAuth!.assertCurrent(context,false);
      const current=()=>{
        this.localAuth!.assertCurrent(context,false);
        const selected=readSessionEndpoint(this.database,context.sessionId);
        return selected.revision===session.revision&&selected.endpoint?.endpointId===identity.endpointId&&selected.endpoint?.endpointClass==='personalCompanion'&&selected.endpoint.privacyClass==='personal'&&!this.sessionEnded(context.sessionId);
      };
      if(!current())throw new AuthenticationError(403,'audience_lease_personal_endpoint_required');
      if(!this.audience)return json(response,503,{code:'audience_lease_unavailable'});
      try{return json(response,200,{enforced:true,...this.audience.lease(identity,body as AudienceLeaseRequest,current)});}
      catch(error){if(error instanceof AudienceLeaseError)return json(response,error.status,{code:error.code,message:error.message});throw error;}
    }
    if (path === "/api/runtime/v1/audience" || path === "/api/runtime/v1/audience/events") {
      const context=this.requestContext(request,false);if(!context)throw new AuthenticationError();
      const identity=this.audienceIdentity(context);
      if(method==='POST'&&path==='/api/runtime/v1/audience'){
        if(this.localAuth)this.localAuth.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''),false);
        const body=asObject(await readBody(request));if(!this.audience||!body||Object.keys(body).some(k=>!['mode','seconds'].includes(k)))return json(response,422,{code:'audience_declaration_invalid'});
        if(this.localAuth)this.localAuth.assertCurrent(context as LocalContext,false);
        try{return json(response,200,{enforced:true,...this.audience.declare(identity,body.mode as 'solo',body.seconds===undefined?300:body.seconds as number)});}catch(error){return json(response,422,{code:'audience_declaration_invalid',message:error instanceof Error?error.message:'Invalid declaration'});}
      }
      if(method!=='GET')return json(response,405,{code:'method_not_allowed'});
      if(path.endsWith('/events')){
        if(!this.audience)return json(response,200,{enforced:false});
        let unsubscribe:()=>void=()=>{};const send=(value:unknown)=>{if(!response.writableEnded)response.write(`data: ${JSON.stringify({enforced:true,...value as object})}\n\n`);};
        try{unsubscribe=this.audience.subscribe(identity,()=>{});}catch{return json(response,429,{code:'audience_subscriber_limit'});}unsubscribe();
        response.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store','connection':'keep-alive'});unsubscribe=this.audience.subscribe(identity,send);
        // Audience evidence supports the continuing conversation. Idle-expired
        // administration must not interrupt it; revocation still closes it.
        const heartbeat=setInterval(()=>{try{if(this.localAuth)this.localAuth.assertCurrent(context as LocalContext,false);if(JSON.stringify(identity)!==JSON.stringify(this.audienceIdentity(context)))throw new Error('endpoint changed');send(this.audience!.snapshot(identity));}catch{response.end();}},1000);heartbeat.unref();response.once('close',()=>{clearInterval(heartbeat);unsubscribe();});return;
      }
      return json(response,200,this.audience?{enforced:true,...this.audience.snapshot(identity)}:{enforced:false});
    }
    if(path === "/api/runtime/v1/endpoint-configuration") {
      const context=this.requestContext(request,true);if(!context)throw new AuthenticationError();
      if(method!=="GET")return json(response,405,{code:"method_not_allowed"});
      const query=new URL(request.url!,this.localOrigin).searchParams,assistantId=query.get('assistantId')??undefined;
      if([...query.keys()].some(key=>key!=='assistantId')||query.getAll('assistantId').length>1||assistantId!==undefined&&!validUuid(assistantId))return json(response,422,{code:'invalid_endpoint_configuration_query'});
      if(assistantId&&(!this.localAuth||!this.localAuth.canAdminister(context as LocalContext,assistantId)))throw new AuthenticationError(403,'assistant_scope_unavailable');
      if(!this.audiencePermits(context))throw new AuthenticationError(403,'audience_protected');
      const persona=assistantId?this.admin.getActivePersona(assistantId,context.principalId,true):undefined;
      return json(response,200,inspectEndpointConfiguration({handoffAvailable:!!this.sessionEnvironmentId&&!!this.localAuth,database:this.database,config:this.config,principalId:context.principalId,sessionId:context.sessionId,...(assistantId?{assistantId}:{}),...(persona?{personaRevision:persona.sourceRevision}:{}),catalog:this.presentationPackages,selection:this.presentationSelection,voices:this.savedVoices,ownership:this.audioOwnership,audience:this.audience?this.audience.snapshot(this.audienceIdentity(context)):{enforced:false},privateContextAllowed:this.runtimeSelfContext('inactive','sessionEndpoint',context).audienceScope==='authenticatedSession',providers:this.providers.providers}));
    }
    if (path === "/api/runtime/v1/session-definition") {
      const context=this.requestContext(request,true);if(!context)throw new AuthenticationError();
      if(new URL(request.url??"/",originFor(request)).search)return json(response,422,{code:'invalid_session_definition_query'});
      if(!this.audiencePermits(context))throw new AuthenticationError(403,'audience_protected');
      if(method==='GET')return json(response,200,inspectSessionDefinition(this.database,context.sessionId));
      if(method!=='POST')return json(response,405,{code:'method_not_allowed'});
      if(this.localAuth)this.localAuth.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''));
      const body=asObject(await readBody(request));if(!body)return json(response,422,{code:'invalid_session_definition'});
      if(!this.requestContext(request,true))throw new AuthenticationError();
      if(!this.audiencePermits(context))throw new AuthenticationError(403,'audience_protected');
      try{
        const review=reviewSessionDefinition({database:this.database,sessionId:context.sessionId,principalId:context.principalId,audioConfigured:!!this.providers.stt&&!!this.providers.tts,boundary:this.runtimeSelfContext('inactive','sessionEndpoint',context).sourceRevision,body});
        if(body.operation==='preview')return json(response,200,review);
        reviseSessionEndpoint(this.database,context.sessionId,{expectedRevision:body.expectedRevision,mode:review.definition.mode,audienceScope:review.definition.audienceScope},!!this.providers.stt&&!!this.providers.tts,context.principalId);this.invalidateRuntimeInputs('configurationChanged');
        return json(response,200,{...inspectSessionDefinition(this.database,context.sessionId),applied:true});
      }catch(error){if(error instanceof SessionDefinitionError)return json(response,error.status,{code:'session_definition_unavailable',message:error.message});throw error;}
    }
    if (path === "/api/runtime/v1/session-context") {
      const context = this.requestContext(request, false); if (!context) throw new AuthenticationError();
      if (method === "POST") {
        if (this.localAuth) this.localAuth.csrf(context as LocalContext, String(request.headers["x-lifestream-csrf"] ?? ""));
        const body = asObject(await readBody(request)); if (!body) return json(response, 422, { code: "invalid_request" });
        // Reading a body yields to sign-out, expiry and account revocation.
        if (this.localAuth) this.localAuth.assertCurrent(context as LocalContext);
        try { reviseSessionEndpoint(this.database, context.sessionId, body, !!this.providers.stt && !!this.providers.tts, context.principalId); this.invalidateRuntimeInputs("audienceChanged"); }
        catch (error) { return json(response, 409, { code: "session_context_conflict", message: error instanceof Error ? error.message : "Session context changed" }); }
      } else if (method !== "GET") return json(response, 405, { code: "method_not_allowed" });
      const session = readSessionEndpoint(this.database, context.sessionId);
      return json(response, 200, { ended:this.sessionEnded(context.sessionId), reminderDisplay:!!session.endpoint&&!!this.reminderDisplays?.binding(context.principalId,session.endpoint.endpointId), revision: session.revision, endpoint: session.endpoint, runtimeSelfContext: this.runtimeSelfContext("inactive", session.endpoint ? "sessionEndpoint" : "none", context), limitations: ["Logical endpoint and user-selected disclosure scope only; no physical capture, audience verification or tool grant."] });
    }
    if (this.localAuth && method !== "GET" && path === "/api/runtime/v1/profile") throw new AuthenticationError(409, "select_authenticated_provider_profile_at_launch");
    if (method==="POST" && path==="/api/runtime/v1/reminder-display"){
      const actor=this.requestContext(request,false) as LocalContext|undefined;
      if(!actor||!this.localAuth||!this.reminderDisplays)return json(response,403,{code:'display_unavailable'});
      this.localAuth.csrf(actor,String(request.headers['x-lifestream-csrf']??''));
      const body=asObject(await readBody(request));
      const endpoint=readSessionEndpoint(this.database,actor.sessionId).endpoint;
      const binding=endpoint&&this.reminderDisplays.binding(actor.principalId,endpoint.endpointId);
      if(!binding||!body||body.assistantId!==binding.assistantId||body.shown!==undefined&&(typeof body.shown!=='string'||body.shown.length>100))return json(response,403,{code:'display_unavailable'});
      const policy=()=>{
        try{
          this.localAuth!.assertCurrent(actor);
          const active=readSessionEndpoint(this.database,actor.sessionId).endpoint;
          if(this.sessionEnded(actor.sessionId)||active?.endpointId!==binding.endpointId||!this.localAuth!.canAdminister(actor,binding.assistantId))return 'denied';
          return active.privacyClass==='personal'&&this.audiencePermits(actor)?'private':'generic';
        }catch{return 'denied';}
      };
      if(policy()==='denied')return json(response,403,{code:'display_unavailable'});
      return json(response,200,{cards:this.reminderDisplays.poll(this.database,binding,policy,body.shown as string|undefined)});
    }
    if (request.method === "POST" && path === "/api/runtime/v1/messages") return this.handleRuntime(request, response);
    if (request.method === "POST" && path === "/api/runtime/v1/tts/playback") {
      const context=this.requestContext(request,false);if(!context)throw new AuthenticationError();
      if(this.localAuth)this.localAuth.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''));
      const body=await readBody(request),current=this.requestContext(request,false);
      if(!current||current.sessionId!==context.sessionId||current.principalId!==context.principalId)throw new AuthenticationError();
      if(!this.previewPlayback.acknowledge(current,body))return json(response,409,{code:'preview_playback_conflict',message:'This report does not match current preview playback.'});
      return json(response,200,{accepted:true,physicalPlaybackConfirmed:false});
    }
    if (request.method === "POST" && path === "/api/runtime/v1/tts") return this.handleTts(request, response);
    if (request.method === "POST" && path === "/api/runtime/v1/stt") return this.handleStt(request, response);
    return this.handle(request, response);
  }
  private acknowledgmentService: AcknowledgmentCatalogService|undefined;
  private get acknowledgments(){
    return this.acknowledgmentService??=new AcknowledgmentCatalogService(this.database,this.config.storage.artifactDirectory,{
      voice:id=>acknowledgmentVoice(this.savedVoices,id,savedVoiceConfiguration(this.config)),
      priority:()=>providerPriorityBounds(this.config,this.providers.providers.inference),
      alignment:()=>this.acknowledgmentAlignment?.(),requiresSync:()=>this.acknowledgmentRequiresSync?.()??false,
      run:work=>this.runBoundedWork(this.admin.discovery.runBackground(work)),
      propose:(voice,signal)=>{if(!this.providers.inference)throw new Error('Inference unavailable.');return proposeAcknowledgments(this.providers.inference,voice,signal);},
      synthesize:(text,voice,signal)=>{if(!this.providers.tts)throw new Error('Speech provider unavailable.');return synthesizeAcknowledgment(this.providers.tts,text,voice,signal);}
    });
  }
  private async handleAcknowledgments(request:IncomingMessage,response:ServerResponse):Promise<void>{
    if(!this.localAuth)throw new AuthenticationError();const context=this.requestContext(request,true) as LocalContext|undefined;if(!context)throw new AuthenticationError();
    const parts=requestPath(request).split('/').filter(Boolean),assistantId=parts[4]!,method=request.method??'GET';
    const current=()=>{this.localAuth!.assertCurrent(context);if(!this.localAuth!.canAdminister(context,assistantId)||!this.audiencePermits(context))throw new AuthenticationError(403,'acknowledgment_scope_unavailable');};current();
    if(request.url?.includes('?'))throw new AuthenticationError(422,'invalid_acknowledgment_query');
    try{
      const service=this.acknowledgments;
      if(parts.length===8&&method==='GET'){
        const {catalog}=service.current(assistantId),kind=parts[6],sha=parts[7]!;
        if(!['audio','visemes'].includes(kind!)||!catalog.clips.some(c=>(kind==='audio'?c.audio.sha256:c.visemes?.sha256)===sha))throw new AuthenticationError(404,'acknowledgment_artifact_unavailable');
        const bytes=await service.bytes(sha);current();if(service.current(assistantId).catalog.revision!==catalog.revision)throw new AuthenticationError(409,'acknowledgment_catalog_changed');
        response.writeHead(200,{'content-type':kind==='audio'?'application/octet-stream':'application/json','cache-control':'no-store','content-length':bytes.length});response.end(bytes);return;
      }
      if(parts.length!==6||!['GET','POST'].includes(method))throw new AuthenticationError(405,'acknowledgment_method_unavailable');
      if(method==='POST'){
        this.localAuth.csrf(context,String(request.headers['x-lifestream-csrf']??''));const body=asObject(await readBody(request));current();if(!body||!Number.isInteger(body.expectedRevision))throw new AuthenticationError(422,'invalid_acknowledgment_edit');
        service.current(assistantId);
        if(body.operation==='configure'&&Object.keys(body).every(k=>['operation','enabled','defaultTtlDays','expectedRevision'].includes(k)))service.repository.configure(assistantId,body.expectedRevision as number,body.enabled as boolean,body.defaultTtlDays as number);
        else if(body.operation==='edit'&&Object.keys(body).every(k=>['operation','id','clipRevision','expiresAt','expectedRevision'].includes(k))&&typeof body.id==='string'&&Number.isInteger(body.clipRevision)&&(typeof body.expiresAt==='string'||body.expiresAt===null))service.repository.edit(assistantId,body.expectedRevision as number,body.id,body.clipRevision as number,body.expiresAt);
        else throw new AuthenticationError(422,'invalid_acknowledgment_edit');
        this.invalidateRuntimeInputs();
      }
      const manifest=await service.manifest(assistantId);current();json(response,200,manifest);if(method==='POST')void service.maintain(assistantId);
    }catch(error){if(error instanceof AuthenticationError)throw error;json(response,422,{code:'acknowledgment_rejected',message:error instanceof Error?error.message:'Acknowledgment request failed.'});}
  }
  private get savedVoices(){return new SavedVoiceAdministration(this.database);}
  private resolveSavedVoice(assistantId:string|undefined){const binding=savedVoiceConfiguration(this.config),voice=this.savedVoices.resolve(assistantId,binding);return {...voice,current:()=>binding===savedVoiceConfiguration(this.config)&&voice.current()};}
  private async handleSavedVoices(request:IncomingMessage,response:ServerResponse):Promise<void>{
    const path=requestPath(request),method=request.method??'GET',assistantId=path.split('/')[5]!;
    const context=this.requestContext(request,true) as LocalContext|undefined;
    if(!context||!this.localAuth)throw new AuthenticationError();
    if(!this.localAuth.canAdminister(context,assistantId)||!this.audiencePermits(context))throw new AuthenticationError(403,'voice_scope_unavailable');
    if(request.url?.includes('?'))throw new AuthenticationError(422,'invalid_voice_query');
    if(!['GET','POST'].includes(method)||method==='GET'&&(path.endsWith('/activate')||path.endsWith('/remove')))throw new AuthenticationError(405,'voice_method_not_allowed');
    if(method==='POST')this.localAuth.csrf(context,String(request.headers['x-lifestream-csrf']??''));
    const body=method==='GET'?{}:asObject(await readBody(request));if(!body)throw new AuthenticationError(422,'invalid_voice_request');
    try{
      const providers=this.providers;if(method==='POST'&&!path.endsWith('/remove'))await providers.probe();if(providers!==this.providers)throw new SavedVoiceError('Provider configuration changed.',409);
      const controls=await this.providers.tts?.voiceControls()??{description:false,reference:false};this.localAuth.assertCurrent(context);
      if(!this.localAuth.canAdminister(context,assistantId)||!this.audiencePermits(context))throw new AuthenticationError(403,'voice_scope_changed');
      const binding=savedVoiceConfiguration(this.config),admin=this.savedVoices;
      if(method==='GET')return json(response,200,{...admin.inspect(assistantId,binding),controls,deliveryModes});
      if(path.endsWith('/remove')){if(Object.keys(body).some(k=>!['voiceRef','expectedRevision'].includes(k))||typeof body.voiceRef!=='string'||!Number.isInteger(body.expectedRevision))throw new SavedVoiceError('Choose the current candidate revision.');admin.repository.remove(assistantId,body.voiceRef,body.expectedRevision as number);this.invalidateRuntimeInputs();return json(response,200,admin.inspect(assistantId,binding));}
      if(this.providers.providers.tts?.status!=='healthy')return json(response,503,{code:'tts_unavailable',message:'The selected voice provider is unavailable.'});
      if(path.endsWith('/activate')){const profile=admin.activate(assistantId,context.principalId,context.sessionId,body,binding);this.invalidateRuntimeInputs();void this.acknowledgments.maintain(assistantId);return json(response,200,{profile,...admin.inspect(assistantId,binding)});}
      const voice=admin.create(assistantId,body,binding,controls);return json(response,201,{voice:voiceSummary(voice),...admin.inspect(assistantId,binding)});
    }catch(error){if(error instanceof AuthenticationError)throw error;return json(response,error instanceof SavedVoiceError?error.status:422,{code:'saved_voice_rejected',message:error instanceof Error?error.message:'Saved voice request failed.'});}
  }
  /** Trusted composition supplies an existing independently authorized destination.
   * No HTTP input can create a provider, authority scope, session or route. */
  private configureUrgentAway(options:ServerOptions):void{
    if(!options.urgentAway)return;
    if(!this.localAuth||!options.urgentConditions||this.restoreQuarantine)throw Error('Unattended urgent delivery requires local authentication and configured conditions');
    const configured=this.config;
    this.awayDestinations=options.urgentAway.destinations.map(destination=>{
      const scope=structuredClone(destination.scope),capabilityScope=structuredClone(destination.capabilityScope);
      const authenticated=()=>{
        const local=destination.authentication();if(!local)throw Error('Away authentication unavailable');
        this.localAuth!.assertCurrent(local,false);
        const endpoint=readSessionEndpoint(this.database,capabilityScope.sessionId);
        const mode=this.database.connection.prepare('SELECT mode FROM session_endpoint_settings WHERE session_id=?').get(capabilityScope.sessionId) as {mode:string}|undefined;
        const permitted=this.database.connection.prepare('SELECT 1 FROM local_assistant_permissions WHERE principal_id=? AND assistant_id=? AND administer=1').get(scope.principalId,scope.assistantId);
        const active=new AssistantProfileRepository(this.database).list(scope.assistantId).find(profile=>profile.status==='active');
        if(this.config!==configured||!['ready','degraded'].includes(this.state)||!local.owner||local.principalId!==scope.principalId||local.sessionId!==capabilityScope.sessionId||capabilityScope.assistantId!==scope.assistantId||capabilityScope.endpointId!==scope.endpointId||endpoint.endpoint?.endpointId!==scope.endpointId||mode?.mode!=='text'||!permitted||!active)throw Error('Away owner or message session unavailable');
        return {local,endpoint};
      };
      return {...destination,scope,capabilityScope,current:()=>{try{authenticated();return destination.current();}catch{return false;}},facts:()=>{
        const {local,endpoint}=authenticated(),facts=destination.facts();
        const account=this.database.connection.prepare('SELECT epoch FROM local_accounts WHERE principal_id=?').get(local.principalId) as {epoch:number};
        if(facts.scope.principalId!==scope.principalId||facts.scope.assistantId!==scope.assistantId||facts.scope.endpointId!==scope.endpointId||facts.sessionId!==local.sessionId||facts.sessionRevision!==endpoint.revision||facts.authorizationRevision!==account.epoch)throw Error('Away current facts do not match their owner');
        // privateAudience describes the independently approved redacted recipient
        // contract. The local room's presence and manual-solo setting grant nothing.
        return {...facts,scope,authorized:facts.authorized&&destination.current()};
      }};
    });
    this.urgentAway=new UrgentAwayRuntime(this.database,{runtime:this.urgentAttention.runtime,source:options.urgentAway.source??new PwceConditionClient(options.urgentConditions),destinations:this.awayDestinations,...(options.urgentAway.pollIntervalMs===undefined?{}:{pollIntervalMs:options.urgentAway.pollIntervalMs})});
  }
  private configureTelegram(options:ServerOptions){
    if(!options.telegram)return;
    if(!this.localAuth||this.restoreQuarantine||options.telegram.transport&&this.config.profile!=='test')throw Error('Telegram requires local authentication and an explicit transport composition');
    this.telegramBotId=options.telegram.botId;const configuration=options.telegram,api=configuration.transport??new TelegramBotApi(configuration);
    this.telegramAudience=new AudienceCoordinator({},()=>this.telegram?.reconcile());
    this.telegram=new TelegramChannelRuntime({database:this.database,api,botId:configuration.botId,enabled:()=>!this.restoreQuarantine&&configuration.enabled()&&['ready','degraded'].includes(this.state),control:(binding,message)=>this.telegramPrivacyControl(binding,message),conversation:telegramConversation({provider:()=>this.providers.providers.inference?.status==='healthy'?this.providers.inference:undefined,prepare:(binding,message)=>this.prepareTelegramConversation(binding,message.text)})});
    if(configuration.alerts&&configuration.localAlerts)throw Error('Choose one Telegram authority composition');
    if(configuration.localAlerts&&!this.sessionEnvironmentId)throw Error('Telegram notice grants require a stable local deployment identity');
    if(configuration.localAlerts)this.telegramNoticeAuthority=new TelegramNoticeAuthority({database:this.database,auth:this.localAuth,environmentId:this.sessionEnvironmentId!,session:binding=>this.telegramSession(binding),assistantAvailable:id=>!!this.admin.getActivePersona(id,'',true)});
    const alerts=configuration.localAlerts?{...configuration.localAlerts,authority:(binding:TelegramBinding,session:TelegramAlertSession)=>this.telegramNoticeAuthority!.authority(binding,session)}:configuration.alerts;
    if(alerts){
      if(!options.urgentConditions)throw Error('Telegram alerts require configured condition bindings');
      this.telegramAlerts=new TelegramAlerts({...alerts,database:this.database,api,botId:configuration.botId,ready:()=>!!this.telegram?.ready,session:binding=>this.telegramSession(binding),assistantAvailable:id=>!!this.admin.getActivePersona(id,'',true),runtime:this.urgentAttention.runtime});
    }
  }
  private telegramSession(binding:TelegramBinding):TelegramAlertSession{
    if(!new TelegramPairingRepository(this.database).current(binding))throw Error('Telegram binding changed');
    let row=this.database.connection.prepare('SELECT binding_revision,session_id FROM telegram_conversation_sessions WHERE subscription_id=?').get(binding.subscriptionId) as {binding_revision:number;session_id:string}|undefined;
    if(!row||row.binding_revision!==binding.revision){
      if(row)this.database.connection.prepare("UPDATE sessions SET status='ended',revision=revision+1 WHERE id=?").run(row.session_id);
      const sessionId=randomUUID();reviseSessionEndpoint(this.database,sessionId,{expectedRevision:0,mode:'text',audienceScope:'unknown',bindingKey:binding.subscriptionId},false,binding.principalId);
      const endpoint=readSessionEndpoint(this.database,sessionId).endpoint!;endpoint.endpointClass='personalCompanion';endpoint.presenceCapabilities=['notifications'];endpoint.handoffSupport='none';this.database.connection.prepare('UPDATE interaction_endpoints SET endpoint_class=?,profile_json=? WHERE endpoint_id=?').run(endpoint.endpointClass,JSON.stringify(endpoint),endpoint.endpointId);
      this.database.connection.prepare('INSERT INTO telegram_conversation_sessions VALUES(?,?,?) ON CONFLICT(subscription_id) DO UPDATE SET binding_revision=excluded.binding_revision,session_id=excluded.session_id').run(binding.subscriptionId,binding.revision,sessionId);row={binding_revision:binding.revision,session_id:sessionId};
    }
    const endpoint=readSessionEndpoint(this.database,row.session_id);if(!endpoint.endpoint||this.sessionEnded(row.session_id))throw Error('Telegram session unavailable');
    return {sessionId:row.session_id,endpointId:endpoint.endpoint.endpointId,revision:endpoint.revision};
  }
  private telegramPrivacyControl(binding:TelegramBinding,message:TelegramMessage){
    const command=message.text.trim();if(!['/private','/shared','/privacy'].includes(command))return;
    const session=this.telegramSession(binding),identity={principalId:binding.principalId,sessionId:session.sessionId,endpointId:session.endpointId};
    const remaining=Math.min(300,Math.floor((message.sentAt+300000-Date.now())/1000));
    if(command==='/private'&&remaining<=0)return {text:'That privacy declaration has expired. Send /private again only when you alone can see this chat.',current:()=>new TelegramPairingRepository(this.database).current(binding)};
    if(command==='/private'&&readSessionEndpoint(this.database,session.sessionId).endpoint?.privacyClass!=='personal'){
      // Explicit disclosure selection is separate from the expiring audience claim.
      // A changed session revision also invalidates any old notification grant.
      const revised=reviseSessionEndpoint(this.database,session.sessionId,{expectedRevision:session.revision,mode:'text',audienceScope:'authenticatedSession',bindingKey:binding.subscriptionId},false,binding.principalId);
      const endpoint=revised.endpoint!;endpoint.endpointClass='personalCompanion';endpoint.presenceCapabilities=['notifications'];endpoint.handoffSupport='none';this.database.connection.prepare('UPDATE interaction_endpoints SET endpoint_class=?,profile_json=? WHERE endpoint_id=?').run(endpoint.endpointClass,JSON.stringify(endpoint),endpoint.endpointId);
    }
    const audience=command==='/privacy'?this.telegramAudience!.snapshot(identity):this.telegramAudience!.declare(identity,command==='/private'?'solo':'shared',Math.max(1,remaining));
    const text=audience.privateAllowed?`You declared that only you can see this chat until ${audience.expiresAt}. Your own previously approved personal context and automatic-memory policy may apply. This is a manual declaration, not sensor verification. Send /shared to withhold personal context now.`:'Personal context is withheld: this chat audience is shared or unknown. Send /private only when you alone can see this chat; that declaration lasts five minutes. /privacy checks this state.';
    return {text,current:()=>new TelegramPairingRepository(this.database).current(binding)&&this.telegramAudience?.snapshot(identity).revision===audience.revision};
  }
  private prepareTelegramConversation(binding:TelegramBinding,userInput:string):{sessionId:string;input:HostRuntimeInput}|undefined{
    const pairs=new TelegramPairingRepository(this.database);if(!this.telegram?.ready||!binding.conversationsEnabled||!pairs.current(binding))return;
    this.automaticMemory.preempt();this.experiential?.foreground();
    const {sessionId}=this.telegramSession(binding),endpoint=readSessionEndpoint(this.database,sessionId),session=this.database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=? AND status='active'").get(sessionId) as {conversation_id:string}|undefined;if(!session||!endpoint.endpoint)return;
    const identity={principalId:binding.principalId,sessionId,endpointId:endpoint.endpoint.endpointId},audience=()=>this.telegramAudience!.snapshot(identity),relationshipId=this.admin.conversationRelationshipId(binding.assistantId,undefined,binding.principalId);
    // A paired destination never acquires another subject's data or administrative
    // privileges. Reuse only independently permitted, principal-owned context.
    const permitted=()=>!!relationshipId&&this.personalContextAllowed(binding.assistantId,binding.principalId);
    const boundary=()=>JSON.stringify([readSessionEndpoint(this.database,sessionId),audience().revision,permitted(),new ChannelPersonalContextRepository(this.database).inspect(binding.assistantId,binding.principalId).revision,this.admin.contextBoundary(binding.assistantId,relationshipId??undefined,binding.principalId),this.admin.getActivePersona(binding.assistantId,binding.principalId,true)?.sourceRevision]);
    const privateAllowed=endpoint.endpoint.privacyClass==='personal'&&audience().privateAllowed&&permitted();
    const experienceScope:ExperienceScope|undefined=privateAllowed&&relationshipId?{assistantId:binding.assistantId,principalId:binding.principalId,relationshipId}:undefined;
    const learning=experienceScope?this.experience.select(experienceScope,userInput,true):undefined;
    const fingerprint=boundary();
    const profileProjection=privateAllowed?this.admin.getActivePersona(binding.assistantId,binding.principalId,true):undefined;
    const preparedRelationshipContext=privateAllowed?this.admin.getPreparedRelationshipContext(binding.assistantId,relationshipId!,binding.principalId,{userInput,audienceScope:'authenticatedSession',inferenceSessionId:sessionId}):undefined;
    const current=()=>!!this.telegram?.ready&&pairs.current(binding)&&!this.sessionEnded(sessionId)&&fingerprint===boundary()&&(!experienceScope||learning?.boundary===this.experience.boundary(experienceScope))&&(!preparedRelationshipContext||Date.parse(preparedRelationshipContext.freshUntil)>Date.now());
    const dialogue=this.conversationHistory.bind({principalId:binding.principalId,assistantId:binding.assistantId,sessionId,conversationId:session.conversation_id,relationshipId},current,Date.now()+1_800_000);
    const conversation:ConversationPort={read:dialogue.read,remember:turn=>{dialogue.remember(turn);if(turn.role==='user'&&relationshipId&&privateAllowed&&current())try{this.automaticMemory.enqueue({principalId:binding.principalId,assistantId:binding.assistantId,relationshipId},turn.interactionId,turn.text,'authenticatedTypedOwner');}catch{/* Queue status remains inspectable; memory failure cannot resend a reply. */}}};
    return {sessionId,input:{assistantId:binding.assistantId,endpointId:endpoint.endpoint.endpointId,conversation,isCurrent:current,
      ...(learning?.item?{experienceSelection:{id:learning.item.id,topic:learning.item.topic,statement:learning.item.statement,nextStep:learning.item.nextStep}}:{}),
      ...(experienceScope?{onCompleted:(interactionId:string)=>{if(!current())return;this.experience.completed(experienceScope,interactionId);if(learning?.item&&learning.id)this.experience.observe(experienceScope,learning.id);}}:{}),
      onInferenceRequest:request=>{if(!privateAllowed||!current())return;const memory=request.sections.find(section=>section.kind==='preparedMemory')?.content??'';this.admin.noteDiscoveryRequest(binding.assistantId,relationshipId??undefined,binding.principalId,sessionId,(preparedRelationshipContext?.sourceRevisions??[]).filter(id=>id.startsWith('discovery-candidate:')&&memory.includes(id)));},...(profileProjection?{profileProjection}:{}),...(preparedRelationshipContext?{preparedRelationshipContext}:{}),runtimeSelfContext:{sourceRevision:'telegram:'+binding.revision+':'+audience().revision,asOf:new Date().toISOString(),runtimeStatus:this.state,inputModalities:{text:'active',microphone:'unavailable',visual:'notConfigured'},outputModalities:{text:'active',speechGeneration:'unavailable',speechDelivery:'unavailable',presentation:'notConfigured'},endpointScope:'sessionEndpoint',audienceScope:privateAllowed?'authenticatedSession':'unknown',permissionState:'authenticatedSession',limitations:[audience().privateAllowed?'Remote audience is manually declared, expires after five minutes and is not sensor verified.':'Verified chat identity does not establish physical audience; personal context is withheld.',...(privateAllowed?[]:['An independently permitted relationship belonging to this subscriber is required for personal context.']),'This text channel grants no administration, evidence access or tool execution.']}}};
  }
  private personalContextAllowed(assistantId:string,principalId:string):boolean{
    if(!this.database.connection.prepare('SELECT 1 FROM local_accounts WHERE principal_id=? AND disabled=0').get(principalId))return false;
    return !!this.database.connection.prepare('SELECT 1 FROM local_assistant_permissions WHERE principal_id=? AND assistant_id=? AND administer=1').get(principalId,assistantId)||new ChannelPersonalContextRepository(this.database).allowed(assistantId,principalId);
  }
  private stopSubscriberCollection(assistantId:string,principalId:string):void{
    const relationshipId=this.admin.conversationRelationshipId(assistantId,undefined,principalId);if(!relationshipId)return;
    const scope={assistantId,principalId,relationshipId},policy=this.automaticMemory.policy(scope);if(policy.enabled)this.automaticMemory.configure(scope,false,policy.revision);
    this.automaticMemory.preempt();this.experiential?.foreground();
  }
  private async handleMyPersonalContext(request:IncomingMessage,response:ServerResponse):Promise<void>{
    if(!this.localAuth||this.restoreQuarantine)throw new AuthenticationError(503,'personal_context_unavailable');
    const method=request.method??'GET',params=new URL(request.url!,'http://localhost').searchParams,assistantId=params.get('assistantId');
    if(!assistantId||!validUuid(assistantId)||params.getAll('assistantId').length!==1||[...params.keys()].some(k=>k!=='assistantId')||!['GET','POST'].includes(method))throw new AuthenticationError(422,'personal_context_invalid');
    const context=this.requestContext(request,true) as LocalContext|undefined;if(!context)throw new AuthenticationError();
    const current=()=>{this.localAuth!.assertCurrent(context);if(!this.audiencePermits(context)||readSessionEndpoint(this.database,context.sessionId).endpoint?.privacyClass!=='personal')throw new AuthenticationError(403,'personal_context_private_audience_required');};current();
    const repository=new ChannelPersonalContextRepository(this.database),principalId=context.principalId;
    if(this.localAuth.canAdminister(context,assistantId))throw new AuthenticationError(409,'use_existing_owned_relationship_memory_controls');
    if(!new ChannelSubscriptionRepository(this.database).listForPrincipal(principalId).some(s=>s.assistantId===assistantId))throw new AuthenticationError(404,'personal_context_unavailable');
    let relationshipId=this.admin.conversationRelationshipId(assistantId,undefined,principalId);
    const ownMemories=()=>this.memories.list(assistantId).filter(m=>m.provenance.actor===principalId&&m.provenance.relationshipId===relationshipId);
    const privacy=()=>relationshipId?this.admin.handle('GET',`/api/admin/v1/assistants/${assistantId}/relationships/${relationshipId}/privacy`,principalId,{},true).body:undefined;
    const inspect=()=>({assistantId,permission:repository.inspect(assistantId,principalId),eligible:repository.eligible(assistantId,principalId),relationshipId:relationshipId??null,relationshipRevision:privacy()?.relationshipRevision??null,privacyReceipts:((privacy()?.receipts??[]) as {operationId:string;action:string;status:string;retryRequired:boolean}[]).map(r=>({operationId:r.operationId,action:r.action,status:r.status,retryRequired:r.retryRequired})),memory:relationshipId?this.automaticMemory.inspect({assistantId,principalId,relationshipId}):null,memories:relationshipId?ownMemories():[],grantsAdministration:false});
    if(method==='GET')return json(response,200,inspect());
    this.localAuth.csrf(context,String(request.headers['x-lifestream-csrf']??''));const body=asObject(await readBody(request));current();
    if(!body)throw new AuthenticationError(422,'personal_context_invalid');
    const exact=(keys:string[])=>{if(Object.keys(body).sort().join(',')!==keys.sort().join(','))throw new AuthenticationError(422,'personal_context_invalid');};
    if(body.operation==='consent'){
      exact(['operation','enabled','expectedRevision']);if(typeof body.enabled!=='boolean'||!Number.isSafeInteger(body.expectedRevision))throw new AuthenticationError(422,'personal_context_invalid');
      const permission=repository.inspect(assistantId,principalId);if(permission.revision!==body.expectedRevision||body.enabled&&(!permission.ownerAllowed||!repository.eligible(assistantId,principalId)))throw new AuthenticationError(409,'personal_context_permission_changed');
      if(body.enabled&&!relationshipId){const r=this.admin.handle('POST',`/api/admin/v1/assistants/${assistantId}/relationships`,principalId,{},true);if(r.status>=400)return json(response,r.status,r.body);relationshipId=this.admin.conversationRelationshipId(assistantId,undefined,principalId);}
      repository.consent(assistantId,principalId,Number(body.expectedRevision),body.enabled);this.stopSubscriberCollection(assistantId,principalId);
    }else{
      if(!relationshipId)throw new AuthenticationError(409,'personal_context_relationship_required');
      const scope={assistantId,principalId,relationshipId};
      if(body.operation==='collection'){
        exact(['operation','enabled','expectedRevision']);if(typeof body.enabled!=='boolean'||!Number.isSafeInteger(body.expectedRevision))throw new AuthenticationError(422,'personal_context_invalid');
        if(body.enabled&&!repository.allowed(assistantId,principalId))throw new AuthenticationError(403,'personal_context_consent_required');
        try{this.automaticMemory.configure(scope,body.enabled,Number(body.expectedRevision));}catch{throw new AuthenticationError(409,'personal_context_policy_changed');}
      }else if(body.operation==='correct'||body.operation==='applyCorrection'){
        exact(body.operation==='correct'?['operation','id','content','expectedRevision']:['operation','id','applyRevision','expectedRevision']);
        const memory=ownMemories().find(m=>m.id===body.id);if(!memory)throw new AuthenticationError(404,'personal_context_memory_unavailable');
        if(memory.lifecycle.revision!==body.expectedRevision)throw new AuthenticationError(409,'personal_context_memory_changed');
        const result=this.admin.handle('POST',`/api/admin/v1/assistants/${assistantId}/memories/${memory.id}/correction`,principalId,body.operation==='correct'?{content:body.content}:{applyRevision:body.applyRevision,expectedRevision:body.expectedRevision},true);
        this.invalidateRuntimeInputs();return json(response,result.status,result.body);
      }else if(body.operation==='retryPrivacy'){
        exact(['operation','operationId']);if(typeof body.operationId!=='string'||!validUuid(body.operationId))throw new AuthenticationError(422,'personal_context_invalid');
        const result=this.admin.handle('POST',`/api/admin/v1/assistants/${assistantId}/relationships/${relationshipId}/privacy/retry`,principalId,{operationId:body.operationId},true);this.invalidateRuntimeInputs();return json(response,result.status,result.body);
      }else if(body.operation==='forgetPreview'||body.operation==='forget'){
        exact(['operation','id','expectedRevision','relationshipRevision','idempotencyKey']);
        const memory=ownMemories().find(m=>m.id===body.id);if(!memory)throw new AuthenticationError(404,'personal_context_memory_unavailable');
        const raw={action:'forget-derived-information',expectedRevision:body.relationshipRevision,idempotencyKey:body.idempotencyKey,targets:[{kind:'memory',id:memory.id,revision:body.expectedRevision}]};
        const result=this.admin.handle('POST',`/api/admin/v1/assistants/${assistantId}/relationships/${relationshipId}/privacy${body.operation==='forgetPreview'?'/preview':''}`,principalId,raw,true);this.invalidateRuntimeInputs();return json(response,result.status,result.body);
      }else throw new AuthenticationError(422,'personal_context_invalid');
    }
    this.invalidateRuntimeInputs();this.telegram?.reconcile();this.localAuth.touch(context);current();return json(response,200,inspect());
  }
  private async handleMyChannelPairings(request:IncomingMessage,response:ServerResponse):Promise<void>{
    if(!this.localAuth||this.restoreQuarantine)throw new AuthenticationError(503,'channel_pairing_unavailable');
    if(request.url?.includes('?')||!['GET','POST'].includes(request.method??'GET'))throw new AuthenticationError(422,'channel_pairing_request_invalid');
    const context=this.requestContext(request,true) as LocalContext|undefined;if(!context)throw new AuthenticationError();
    const subscriptions=new ChannelSubscriptionRepository(this.database),pairings=new TelegramPairingRepository(this.database);
    const inspect=()=>({personalContextAvailable:true,schemaVersion:'1.0.0',transportReady:!!this.telegram?.ready,conversationsAvailable:!!this.telegram?.ready,configuredBotId:this.telegramBotId??null,alertsAvailable:!!this.telegramAlerts?.available(),subscriptions:subscriptions.listForPrincipal(context.principalId).map(s=>({...s,independentlyAdministered:this.localAuth!.canAdminister(context,s.assistantId),alert:s.channel==='telegram'?this.telegramAlerts?.recipient(context.principalId,s.id)??null:null,pairing:s.channel==='telegram'&&s.status==='unpaired'?pairings.inspect(s.assistantId,s.id,context.principalId):null}))});
    if(request.method==='GET')return json(response,200,inspect());
    this.localAuth.csrf(context,String(request.headers['x-lifestream-csrf']??''));const body=asObject(await readBody(request));this.localAuth.assertCurrent(context);
    if(!body||typeof body.operation!=='string'||typeof body.id!=='string'||!Number.isSafeInteger(body.expectedRevision))throw new AuthenticationError(422,'channel_pairing_request_invalid');
    const expected=body.operation==='issue'?['operation','id','expectedRevision','botId','pairingRevision']:body.operation==='confirm'?['operation','id','expectedRevision','claimId']:body.operation==='enable'?['operation','id','expectedRevision','conversations']:body.operation==='alerts'?['operation','id','expectedRevision','alerts']:body.operation==='acknowledge'?['operation','id','expectedRevision','deliveryId']:body.operation==='revoke'?['operation','id','expectedRevision']:[];
    if(Object.keys(body).sort().join(',')!==expected.sort().join(','))throw new AuthenticationError(422,'channel_pairing_request_invalid');
    const subscription=subscriptions.listForPrincipal(context.principalId).find(s=>s.id===body.id);if(!subscription)throw new AuthenticationError(404,'channel_pairing_not_found');
    try{let issued;
      if(body.operation==='issue'){if(typeof body.botId!=='string')throw new TelegramPairingError();issued=pairings.issue(subscription.assistantId,subscription.id,context.principalId,Number(body.expectedRevision),body.botId,body.pairingRevision as number);}
      else if(body.operation==='confirm'){if(typeof body.claimId!=='string')throw new TelegramPairingError();pairings.confirm(subscription.assistantId,subscription.id,context.principalId,Number(body.expectedRevision),body.claimId);}
      else if(body.operation==='enable'||body.operation==='alerts'){
        const prior=pairings.inspect(subscription.assistantId,subscription.id,context.principalId),isAlert=body.operation==='alerts',enabled=isAlert?body.alerts:body.conversations;
        if(typeof enabled!=='boolean'||enabled&&(prior.botId!==this.telegramBotId||(isAlert?!this.telegramAlerts?.canEnable(subscription.id):!this.telegram?.ready)))throw new TelegramPairingError();
        pairings.enable(subscription.assistantId,subscription.id,context.principalId,Number(body.expectedRevision),isAlert?prior.conversationsEnabled:enabled,isAlert?enabled:prior.alertsEnabled);
      }
      else if(body.operation==='acknowledge'){if(!this.telegramAlerts||typeof body.deliveryId!=='string')throw new TelegramPairingError();try{this.telegramAlerts.acknowledge(context.principalId,subscription.id,body.deliveryId,Number(body.expectedRevision));}catch{throw new TelegramPairingError();}}
      else pairings.revoke(subscription.assistantId,subscription.id,context.principalId,Number(body.expectedRevision));
      this.telegram?.reconcile();this.telegramAlerts?.reconcile();this.localAuth.touch(context);return json(response,200,{...inspect(),...(issued?{issued}:{} )});
    }catch(error){if(error instanceof TelegramPairingError)throw new AuthenticationError(409,'channel_pairing_changed');throw error;}
  }
  private async handleTelegramNoticeAuthority(request:IncomingMessage,response:ServerResponse):Promise<void>{
    if(!this.localAuth||!this.telegramNoticeAuthority||this.restoreQuarantine)throw new AuthenticationError(503,'telegram_notice_authority_unavailable');
    const method=request.method??'GET',params=new URL(request.url!,'http://localhost').searchParams,assistantId=params.get('assistantId'),subscriptionId=params.get('subscriptionId'),local=this.requestContext(request,true) as LocalContext|undefined;
    if(!assistantId||!subscriptionId||[...params.keys()].some(k=>!['assistantId','subscriptionId'].includes(k))||params.getAll('assistantId').length!==1||params.getAll('subscriptionId').length!==1||!['GET','POST'].includes(method))throw new AuthenticationError(422,'telegram_notice_authority_invalid_request');
    const current=()=>{if(!local?.owner||!this.localAuth!.canAdminister(local,assistantId)||!this.audiencePermits(local))throw new AuthenticationError(403,'telegram_notice_authority_owner_required');};current();
    const binding=()=>{const b=new TelegramPairingRepository(this.database).activeBindings(this.telegramBotId??'').find(b=>b.subscriptionId===subscriptionId&&b.assistantId===assistantId&&b.alertsEnabled);if(!b)throw new AuthenticationError(409,'telegram_notice_subscriber_consent_required');return b;};
    if(method==='GET')return json(response,200,this.telegramNoticeAuthority.inspect(binding(),local!));
    this.localAuth.csrf(local!,String(request.headers['x-lifestream-csrf']??''));const body=asObject(await readBody(request));current();
    if(!body)throw new AuthenticationError(422,'telegram_notice_authority_invalid_request');
    const keys=Object.keys(body).sort().join(',');
    try{
      const b=binding();let pending;
      if(body.operation==='request'&&keys==='expiresAt,operation,reviewAfter'&&typeof body.expiresAt==='string'&&typeof body.reviewAfter==='string')pending=this.telegramNoticeAuthority.request(b,local!,{expiresAt:body.expiresAt,reviewAfter:body.reviewAfter});
      else if(body.operation==='approve'&&keys==='confirmationDigest,expectedRevision,operation,requestId'&&typeof body.requestId==='string'&&typeof body.confirmationDigest==='string'&&Number.isSafeInteger(body.expectedRevision))this.telegramNoticeAuthority.approve(b,local!,{requestId:body.requestId,expectedRevision:body.expectedRevision as number,confirmationDigest:body.confirmationDigest});
      else if(body.operation==='cancel'&&keys==='expectedRevision,operation,requestId'&&typeof body.requestId==='string'&&Number.isSafeInteger(body.expectedRevision))this.telegramNoticeAuthority.cancel(b,local!,body.requestId,body.expectedRevision as number);
      else if(body.operation==='revoke'&&keys==='expectedRevision,grantId,operation'&&typeof body.grantId==='string'&&Number.isSafeInteger(body.expectedRevision))this.telegramNoticeAuthority.revoke(b,local!,body.grantId,body.expectedRevision as number);
      else throw new AuthenticationError(422,'telegram_notice_authority_invalid_request');
      current();this.telegramAlerts?.reconcile();return json(response,200,{...this.telegramNoticeAuthority.inspect(b,local!),...(pending?{request:pending}:{}),humanAcceptance:false});
    }catch(error){if(error instanceof AuthenticationError)throw error;throw new AuthenticationError(409,'telegram_notice_authority_scope_or_review_changed');}
  }
  private async handleChannelSubscriptions(request:IncomingMessage,response:ServerResponse):Promise<void>{
    if(!this.localAuth||this.restoreQuarantine)throw new AuthenticationError(503,'channel_configuration_unavailable');
    const method=request.method??'GET',params=new URL(request.url!,'http://localhost').searchParams,assistantId=params.get('assistantId');
    if(!assistantId||params.getAll('assistantId').length!==1||[...params.keys()].some(k=>k!=='assistantId')||!['GET','POST'].includes(method))throw new AuthenticationError(422,'channel_request_invalid');
    const context=this.requestContext(request,true) as LocalContext|undefined;
    const current=()=>{if(!context?.owner||!this.runtimeAuthorized(request,assistantId)||!this.audiencePermits(context))throw new AuthenticationError(403,'channel_owner_scope_required');this.localAuth!.assertCurrent(context);};
    current();const repository=new ChannelSubscriptionRepository(this.database);
    const inspect=()=>({schemaVersion:'1.0.0',subscriptions:repository.list(assistantId).map(s=>{
      let connection=null;if(s.channel==='telegram'&&s.status==='unpaired')try{const p=new TelegramPairingRepository(this.database).inspect(s.assistantId,s.id,s.principalId);connection={pairingState:p.state,conversationsEnabled:p.conversationsEnabled,alertsEnabled:p.alertsEnabled,transportReady:!!this.telegram?.ready&&p.botId===this.telegramBotId};}catch{/* An inactive recipient cannot expose or enable a connection. */}
      return {...s,connection,independentlyAdministered:!!this.database.connection.prepare('SELECT 1 FROM local_assistant_permissions WHERE principal_id=? AND assistant_id=? AND administer=1').get(s.principalId,assistantId),personalContext:new ChannelPersonalContextRepository(this.database).inspect(assistantId,s.principalId)};
    }),accounts:this.localAuth!.accounts(context!).filter(a=>a.disabled===0).map(a=>({principalId:a.principalId,username:a.username})),transportConfigured:!!this.telegramBotId,transportReady:!!this.telegram?.ready,pairingAvailable:true,alertCompositionConfigured:!!this.telegramAlerts,alertGrantConfigurationAvailable:!!this.telegramNoticeAuthority,humanAcceptance:false});
    if(method==='GET')return json(response,200,inspect());
    this.localAuth.csrf(context!,String(request.headers['x-lifestream-csrf']??''));
    const body=asObject(await readBody(request));current();
    if(!body)throw new AuthenticationError(422,'channel_request_invalid');
    try{if(body.operation==='personalContext'){
      if(Object.keys(body).sort().join(',')!=='allowed,expectedRevision,operation,principalId'||typeof body.principalId!=='string'||typeof body.allowed!=='boolean'||!Number.isSafeInteger(body.expectedRevision)||!repository.list(assistantId).some(s=>s.principalId===body.principalId))throw new AuthenticationError(422,'personal_context_invalid');
      if(this.database.connection.prepare('SELECT 1 FROM local_assistant_permissions WHERE principal_id=? AND assistant_id=? AND administer=1').get(body.principalId,assistantId))throw new AuthenticationError(409,'use_existing_owned_relationship_memory_controls');
      try{new ChannelPersonalContextRepository(this.database).owner(assistantId,body.principalId,Number(body.expectedRevision),body.allowed);}catch{throw new AuthenticationError(409,'personal_context_permission_changed');}
      this.stopSubscriberCollection(assistantId,body.principalId);this.invalidateRuntimeInputs();
    }else repository.apply(assistantId,context!.principalId,body);this.telegram?.reconcile();this.telegramAlerts?.reconcile();this.localAuth.touch(context!);return json(response,200,inspect());}
    catch(error){if(error instanceof ChannelSubscriptionError)throw new AuthenticationError(error.code==='invalid'?422:error.code==='not_found'?404:409,'channel_'+error.code);throw error;}
  }
  private async handleUrgentAway(request:IncomingMessage,response:ServerResponse):Promise<void>{
    if(!this.localAuth||this.restoreQuarantine)throw new AuthenticationError(503,'urgent_away_unavailable');
    const method=request.method??'GET',params=new URL(request.url!,'http://localhost').searchParams,assistantId=params.get('assistantId');
    if(!assistantId||[...params.keys()].some(k=>k!=='assistantId')||params.getAll('assistantId').length!==1||!['GET','POST'].includes(method))throw new AuthenticationError(422,'urgent_away_request_invalid');
    const context=this.requestContext(request,true) as LocalContext|undefined;
    if(!context?.owner||!this.runtimeAuthorized(request,assistantId)||!this.audiencePermits(context))throw new AuthenticationError(403,'urgent_away_owner_scope_required');
    const destinations=this.awayDestinations.filter(d=>d.scope.principalId===context.principalId&&d.scope.assistantId===assistantId);
    const inspect=()=>({configured:!!this.urgentAway||!!this.telegramAlerts,destinations:[...destinations.map(d=>({destinationRef:d.destinationRef,destinationRevision:d.revision,...this.urgentAttention.runtime.inspect(d.scope),worker:this.urgentAway!.inspect(d.scope)})),...(this.telegramAlerts?.inspectOwner(assistantId,context.principalId)??[])],humanAcceptance:false});
    if(method==='GET')return json(response,200,inspect());
    this.localAuth.csrf(context,String(request.headers['x-lifestream-csrf']??''));
    const body=asObject(await readBody(request));if(!body)throw new AuthenticationError(422,'urgent_away_request_invalid');
    this.localAuth.assertCurrent(context);if(!this.runtimeAuthorized(request,assistantId)||!this.audiencePermits(context))throw new AuthenticationError(403,'urgent_away_owner_scope_changed');
    const {operation,destinationRef,...payload}=body,channel=typeof destinationRef==='string'?this.telegramAlerts?.ownerRoute(assistantId,context.principalId,destinationRef):undefined,destination=destinations.find(d=>d.destinationRef===destinationRef)??(channel?{destinationRef:channel.binding.subscriptionId,scope:channel.scope}:undefined);
    if(!destination)throw new AuthenticationError(404,'urgent_away_destination_not_found');
    try{
      if(operation==='configure'){
        if(payload.modality!=='text')throw Error('Away notifications require text');
        this.urgentAttention.runtime.configure(destination.scope,payload as Parameters<UrgentAttentionHost['runtime']['configure']>[1]);
      }else if(operation==='control'){
        if(payload.action==='acknowledge')throw Error('Use the away transport acknowledgment');
        this.urgentAttention.runtime.control(destination.scope,payload as Parameters<UrgentAttentionHost['runtime']['control']>[1]);
      }else if(operation==='acknowledge'){
        if(destination.scope.principalId!==context.principalId)throw Error('Only the recipient may acknowledge this delivery');
        if(Object.keys(payload).sort().join(',')!=='deliveryId,expectedRevision'||typeof payload.deliveryId!=='string'||!Number.isSafeInteger(payload.expectedRevision))throw Error('Invalid away acknowledgment');
        const repository=new UrgentAwayRepository(this.database),record=repository.get(payload.deliveryId);
        if(!record||record.destinationRef!==destination.destinationRef)throw Error('Unknown away delivery');
        repository.acknowledge(destination.scope,payload.deliveryId,payload.expectedRevision as number,new Date().toISOString());
      }else throw Error('Unknown away operation');
      this.localAuth.assertCurrent(context);this.localAuth.touch(context);this.urgentAway?.reconcile();this.telegramAlerts?.reconcile();return json(response,200,inspect());
    }catch{throw new AuthenticationError(409,'urgent_away_operation_rejected');}
  }
  private async handleUrgentAttention(request:IncomingMessage,response:ServerResponse):Promise<void>{
    if(!this.localAuth||this.restoreQuarantine)throw new AuthenticationError(503,'urgent_attention_unavailable');
    const method=request.method??'GET',events=requestPath(request).endsWith('/events'),params=new URL(request.url!,'http://localhost').searchParams,assistantId=params.get('assistantId');
    if(!assistantId||[...params.keys()].some(k=>k!=='assistantId')||params.getAll('assistantId').length!==1||!['GET','POST'].includes(method)||events&&method!=='GET')throw new AuthenticationError(422,'urgent_request_invalid');
    const body=method==='POST'?asObject(await readBody(request)):undefined;
    const receipt=body?.operation==='receipt',administration=!events&&!receipt;
    const context=this.requestContext(request,administration) as LocalContext|undefined;
    if(!context||!context.owner||!this.runtimeAuthorized(request,assistantId))throw new AuthenticationError(403,'urgent_owner_scope_required');
    if(method==='POST')this.localAuth.csrf(context,String(request.headers['x-lifestream-csrf']??''),administration);
    const session=readSessionEndpoint(this.database,context.sessionId),endpoint=session.endpoint;
    if(!endpoint||endpoint.privacyClass!=='personal'||!this.audiencePermits(context)||this.sessionEnded(context.sessionId))throw new AuthenticationError(403,'urgent_private_destination_required');
    const scope={principalId:context.principalId,assistantId,endpointId:endpoint.endpointId};
    if(this.awayDestinations.some(d=>d.scope.endpointId===scope.endpointId&&d.scope.principalId===scope.principalId&&d.scope.assistantId===scope.assistantId))throw new AuthenticationError(409,'urgent_destination_is_unattended');
    const facts=():UrgentAttentionFacts=>{
      const selected=readSessionEndpoint(this.database,context.sessionId),current=selected.endpoint;
      let authorized=false;try{this.localAuth!.assertCurrent(context,false);authorized=this.runtimeAuthorized(request,assistantId)&&context.owner&&['ready','degraded'].includes(this.state);}catch{/* Revocation fails closed. */}
      const epoch=this.database.connection.prepare('SELECT epoch FROM local_accounts WHERE principal_id=?').get(context.principalId) as {epoch:number}|undefined;
      const settings=this.urgentAttention.runtime.settings(scope),target=this.initiativeAudio(context.sessionId);
      return {scope:{...scope,endpointId:current?.endpointId??''},sessionId:this.sessionEnded(context.sessionId)?null:context.sessionId,sessionRevision:selected.revision,audienceRevision:this.audience?.snapshot(this.audienceIdentity(context)).revision??0,authorizationRevision:epoch?.epoch??0,authorized,privateAudience:current?.privacyClass==='personal'&&this.audiencePermits(context),attentionSuitable:current?.health==='healthy',quiet:this.initiativeHost.quietForSession(context.sessionId),outputReady:!!current&&(settings.modality==='text'?current.outputModalities.includes('text'):current.outputModalities.includes('audio')&&!!target?.outputConnected&&this.providers.providers.tts?.status==='healthy')};
    };
    if(events){
      if(this.awayDestinations.some(d=>d.scope.endpointId===scope.endpointId&&d.scope.principalId===scope.principalId&&d.scope.assistantId===scope.assistantId))throw new AuthenticationError(409,'urgent_destination_is_unattended');
      if(!this.urgentAttention.configured)throw new AuthenticationError(503,'urgent_sources_not_configured');
      const revision=facts().audienceRevision;
      let opened=false;
      const send=(event:string,payload:Record<string,unknown>)=>{if(response.destroyed||response.writableEnded)return false;if(!opened){response.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store','x-accel-buffering':'no'});opened=true;}return response.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);};
      try{
        const stop=this.urgentAttention.subscribe({scope,identity:{assistantRef:assistantId,endpointRef:endpoint.endpointId,participantRefs:[context.principalId],audienceRef:`lifestream.private:${context.sessionId}:${revision}`},facts,send,end:()=>response.end(),interrupt:async(signal,current)=>{
          if(!current())throw Error('Urgent output scope changed');
          this.initiativeHost.interruptSession(context.sessionId,'criticalCondition');
          for(const fence of this.runtimeFences)if(fence.sessionId===context.sessionId)fence.abort();
          const targets=[...this.audioSessions].filter(audio=>audio.belongsTo(context.sessionId)&&audio.outputConnected);
          for(const target of targets)await target.interruptOutput(signal,current);
          if(!current()||!this.audioLeaseAvailable(context.sessionId))throw Error('Prior audio owner has not settled');
        },speak:async input=>{const target=this.initiativeAudio(context.sessionId);if(!target)throw Error('Speech destination is unavailable');const release=this.admin.discovery.foregroundStarted();try{return await target.speakOutputOnly(input);}finally{release();}}});
        response.once('close',stop);return;
      }catch{if(opened){response.end();return;}throw new AuthenticationError(409,'urgent_destination_occupied');}
    }
    if(method==='GET')return json(response,200,this.urgentAttention.inspect(scope));
    if(!body)throw new AuthenticationError(422,'urgent_request_invalid');
    try{
      if(body.operation==='receipt'){this.urgentAttention.receipt(scope,context.sessionId,body);return json(response,200,{accepted:true,humanAcknowledged:false});}
      const {operation,...payload}=body;
      if(operation==='configure')this.urgentAttention.runtime.configure(scope,payload as Parameters<UrgentAttentionHost['runtime']['configure']>[1]);
      else if(operation==='control')this.urgentAttention.runtime.control(scope,payload as Parameters<UrgentAttentionHost['runtime']['control']>[1]);
      else throw Error('Unknown urgent operation');
      this.localAuth.assertCurrent(context);this.localAuth.touch(context);this.urgentAttention.reconcile();return json(response,200,this.urgentAttention.inspect(scope));
    }catch(error){throw new AuthenticationError(409,error instanceof Error&&error.message.includes('revision')?'urgent_revision_conflict':'urgent_operation_rejected');}
  }
  private async handleInitiative(request:IncomingMessage,response:ServerResponse,path:string,context:LocalContext,body:Record<string,unknown>):Promise<void>{
    const inspected=this.applyProtected("POST",path,context,{schemaVersion:"1.0.0",operation:"inspect"});if(inspected.status>=400)return json(response,inspected.status,inspected.body);
    const parts=path.split("/").filter(Boolean),assistantId=parts[4]!,relationshipId=parts[6]!,controller=new AbortController();
    response.once("close",()=>{if(!response.writableEnded)controller.abort();});
    const authorized=()=>{try{this.localAuth!.assertCurrent(context);return this.localAuth!.canAdminister(context,assistantId)&&!["draining","stopped"].includes(this.state);}catch{return false;}};
    const target=this.initiativeAudio(context.sessionId);
    const speech=target?{identity:target,current:()=>this.initiativeAudio(context.sessionId)===target&&target.outputConnected,available:()=>target.outputAvailable&&this.audioLeaseAvailable(context.sessionId),speak:async(input:Parameters<AudioSession["speakOutputOnly"]>[0])=>{const release=this.admin.discovery.foregroundStarted();try{return await target.speakOutputOnly({...input,assistantId});}finally{release();}}}:undefined;
    const result=await this.initiativeHost.handle(body,{...(speech?{speech}:{}),owner:()=>this.admin.initiativeOwner(assistantId,relationshipId,context.principalId),session:()=>{const endpoint=readSessionEndpoint(this.database,context.sessionId);const row=this.database.connection.prepare("SELECT conversation_id AS conversationId FROM sessions WHERE id=? AND status='active'").get(context.sessionId) as {conversationId:string}|undefined;return endpoint.endpoint&&row?{sessionId:context.sessionId,conversationId:row.conversationId,revision:endpoint.revision,endpoint:endpoint.endpoint}:undefined;},authorized,prepare:()=>this.prepareRuntimeInput({assistantId,relationshipId},context,"inactive","sessionEndpoint",authorized),provider:this.providers.providers.inference?.status==="healthy"?this.providers.inference:undefined,signal:controller.signal,emit:(prefix,suffix)=>{if(response.destroyed||!authorized())throw new Error("Output session closed");response.writeHead(200,{"content-type":"application/json; charset=utf-8","cache-control":"no-store"});response.write(prefix);try{response.end(suffix());}catch(error){response.destroy();throw error;}}});
    if(result&&!response.headersSent&&!response.destroyed)json(response,result.status,result.body);
  }
  private applyProtected(method: string, path: string, context: LocalContext, body: Record<string, unknown>): AdminResult {
    const auth = this.localAuth!; auth.assertCurrent(context);
    if(this.restoreQuarantine&&(path.startsWith('/api/authority/')||CanonicalCapabilityPreparation.matches(path)||CanonicalCapabilityDispatch.matches(path)))throw new AuthenticationError(423,'restored_authority_quarantined');
    if (path.startsWith("/api/authority/v1/")) {
      if (this.config.authority.provider === "pwce") return { status: 503, body: { code: "pwce_authority_unavailable", message: "PWCE action administration is unavailable; local grants cannot substitute." } };
      return this.securityAdmin!.handleLocal(method, path, context, body);
    }
    if (method === "GET" && path === "/api/admin/v1/capabilities") return { status: 200, body: { capabilities: administrationCapabilities(), grantsAuthority: false } };
    if (path === "/api/admin/v1/people/me" || /^\/api\/admin\/v1\/people\/me\/(?:activate|revoke|rollback|export)$/u.test(path)) return this.admin.handleUserProfile(method, path.split("/")[6], context.principalId, body, id => auth.canAdminister(context, id));
    const parts = path.split("/").filter(Boolean), assistantId = parts[4];
    if (method === "GET" && path === "/api/admin/v1/assistants") { const rows = this.database.connection.prepare("SELECT DISTINCT a.assistant_id AS assistantId FROM assistant_profiles a JOIN local_assistant_permissions p ON p.assistant_id=a.assistant_id WHERE p.principal_id=? AND p.administer=1").all(context.principalId) as Array<{ assistantId: string }>; return { status: 200, body: { assistants: rows.map(row => ({ assistantId: row.assistantId, profiles: new AssistantProfileRepository(this.database).list(row.assistantId) })) } }; }
    if (method === "POST" && path === "/api/admin/v1/assistants") { if (!context.owner) throw new AuthenticationError(403, "assistant_creation_scope_required"); const result = this.admin.handle(method, path, context.principalId, body, false, this.runtimeSelfContext("inactive","none",context)); if (result.status < 400 && typeof result.body.assistantId === "string") auth.permitCreator(context, result.body.assistantId); return result; }
    if (!assistantId || !auth.canAdminister(context, assistantId)) throw new AuthenticationError(403, "assistant_scope_denied");
    const result = this.admin.handle(method, path, context.principalId, body, true, this.runtimeSelfContext("inactive","none",context),()=>{try{auth.assertCurrent(context);return auth.canAdminister(context,assistantId);}catch{return false;}});
    if(method==='POST'&&result.status<400&&parts.length===6&&parts[5]==='activate')void this.acknowledgments.maintain(assistantId);
    return result;
  }
  private assertProposedOperation(operation: ProposedOperation, context: LocalContext): void {
    if(!operation || operation.method!=="POST" || !operation.body || typeof operation.body!=="object")throw new AuthenticationError(422,"unsupported_proposed_operation");
    const parts=operation.path.split("/").filter(Boolean),body=operation.body,assistantId=parts[4];
    if(operation.path==="/api/admin/v1/assistants"){if(operation.expectedRevision!==null || !context.owner)throw new AuthenticationError(403,"assistant_creation_scope_required");return;}
    if(!assistantId || !this.localAuth!.canAdminister(context,assistantId))throw new AuthenticationError(403,"assistant_scope_denied");
    let actual:number|null|undefined;
    if(parts[1]==="admin" && parts[3]==="assistants" && parts.length===6 && ["activate","rollback"].includes(parts[5]!)){
      if(body.expectedActiveRevision!==operation.expectedRevision)throw new AuthenticationError(409,"proposal_revision_binding_mismatch");
      actual=(this.database.connection.prepare("SELECT revision FROM assistant_profiles WHERE assistant_id=? AND status='active'").get(assistantId) as {revision:number}|undefined)?.revision??null;
    }else if(parts[1]==="admin" && parts[3]==="assistants" && parts.length===6 && ["revisions","preview"].includes(parts[5]!)){
      if(body.expectedRevision!==operation.expectedRevision)throw new AuthenticationError(409,"proposal_revision_binding_mismatch");
      actual=(this.database.connection.prepare("SELECT MAX(revision) AS revision FROM assistant_profiles WHERE assistant_id=?").get(assistantId) as {revision:number|null}|undefined)?.revision??null;
    }else if(parts[1]==="authority" && parts[3]==="assistants" && parts.length===8 && parts[5]==="grants" && parts[7]==="decision"){
      if(body.expectedRevision!==operation.expectedRevision)throw new AuthenticationError(409,"proposal_revision_binding_mismatch");
      actual=(this.database.connection.prepare("SELECT revision FROM authority_grants WHERE id=? AND assistant_id=? AND principal_id=?").get(parts[6]!,assistantId,context.principalId) as {revision:number}|undefined)?.revision;
    }else if(parts[1]==="authority" && parts[3]==="assistants" && parts.length===8 && parts[5]==="skills" && ["activate","revisions"].includes(parts[7]!)){
      if(body.expectedRevision!==operation.expectedRevision)throw new AuthenticationError(409,"proposal_revision_binding_mismatch");
      actual=(this.database.connection.prepare("SELECT COALESCE((SELECT MAX(h.revision) FROM local_skill_revisions h WHERE h.skill_id=s.skill_id),s.revision) AS revision FROM skills s WHERE s.skill_id=? AND s.assistant_id=?").get(parts[6]!,assistantId) as {revision:number}|undefined)?.revision;
    }else throw new AuthenticationError(422,"unsupported_proposed_operation");
    if(actual===undefined || actual!==operation.expectedRevision)throw new AuthenticationError(409,"proposal_target_revision_changed");
  }
  private async handleVisualInput(request:IncomingMessage,response:ServerResponse,path:string,method:string):Promise<void> {
    const match=/^\/api\/runtime\/vision\/v1\/sessions\/([^/]+)\/(capabilities|camera|batches)$/u.exec(path);
    if(!match||!validUuid(match[1]))throw new AuthenticationError(404,'visual_route_not_found');
    const sessionId=match[1],operation=match[2];
    if(method!==(operation==='camera'?'PUT':'POST'))throw new AuthenticationError(405,'visual_method_not_allowed');
    if(request.url?.includes('?'))throw new AuthenticationError(422,'visual_query_unsupported');
    if(!this.localAuth)throw new AuthenticationError(401,'authentication_required');
    const context=this.requestContext(request,false) as LocalContext|undefined;
    if(!context)throw new AuthenticationError(401,'authentication_required');
    if(context.sessionId!==sessionId)throw new AuthenticationError(403,'visual_session_scope_denied');
    this.localAuth.csrf(context,String(request.headers['x-lifestream-csrf']??''),false);
    const actorFor=(assistantId:string,stop=false):VisualActor=>{
      const fresh=this.requestContext(request,false) as LocalContext|undefined;
      if(!fresh||fresh.sessionId!==sessionId||fresh.principalId!==context.principalId)throw new AuthenticationError(401,'authentication_required');
      this.localAuth!.assertCurrent(fresh,false);
      const actor={principalId:fresh.principalId,sessionId,assistantId};
      if(!stop){
        if(this.sessionEnded(sessionId))throw new AuthenticationError(409,'visual_session_ended');
        if(!this.runtimeAuthorized(request,assistantId))throw new AuthenticationError(403,'assistant_scope_denied');
        const endpoint=readSessionEndpoint(this.database,sessionId).endpoint;
        if(!endpoint||endpoint.privacyClass!=='personal'||(!this.audiencePermits(fresh)&&!this.visualInput.cameraAudienceConfigured(actor)))throw new AuthenticationError(403,'visual_audience_scope_denied');
      }
      return actor;
    };
    const sendVisual=(kind:'capabilitiesResponse'|'cameraResponse'|'batchResponse',payload:Json,actor:VisualActor,leaseId?:string|null)=>{
      const envelope={...payload,schemaVersion:visualInputSchemaVersion,wireProfile:visualInputWireProfile};
      if(!validateVisualInput(kind,envelope).valid){
        if(leaseId){try{this.visualInput.camera(actor,{action:'stop',leaseId,expectedRevision:0,idempotencyKey:randomUUID()});}catch{/* Exact lease may already have ended. */}}
        return json(response,500,{code:'visual_response_invalid'});
      }
      return json(response,200,envelope);
    };
    try {
      if(operation==='capabilities'){
        const input=parseVisualCapabilities(await readVisualJson(request));
        const actor=actorFor(input.assistantId),capabilities=this.visualInput.capabilities(actor,input.supportedVersions);
        return sendVisual('capabilitiesResponse',capabilities,actor,capabilities.camera.leaseId);
      }
      if(operation==='camera'){
        const input=parseVisualCamera(await readVisualJson(request));
        const actor=actorFor(input.assistantId,input.action==='stop');
        if(input.action!=='stop'&&this.state!=='ready')throw new AuthenticationError(503,'visual_runtime_unavailable');
        const camera=this.visualInput.camera(actor,input);
        return sendVisual('cameraResponse',{camera},actor,camera.leaseId);
      }
      const upload=this.visualInput.openUpload(sessionId);
      let admittedLease:{actor:VisualActor;leaseId:string}|undefined;
      const disconnected=()=>{
        if(response.writableEnded)return;
        upload.cancel();
        // A delayed disconnect must never stop a newer lease for this session.
        if(admittedLease){
          try{this.visualInput.camera(admittedLease.actor,{action:'stop',leaseId:admittedLease.leaseId,expectedRevision:0,idempotencyKey:randomUUID()});}catch{/* Already withdrawn or replaced. */}
        }
      };
      request.once('aborted',disconnected);
      response.once('close',disconnected);
      try{
        const parsed=await readVisualMultipart(request,{...upload.limits,signal:upload.signal});
        try{
          const input=parseVisualBatch(parsed.metadata),actor=actorFor(input.assistantId);
          if(this.state!=='ready')throw new AuthenticationError(503,'visual_runtime_unavailable');
          if(parsed.parts.size!==input.frames.length||input.frames.some(frame=>parsed.parts.get(frame.frameId)?.mediaType!==frame.mediaType))throw new VisualInputRequestError();
          const bytes=new Map([...parsed.parts].map(([id,part])=>[id,part.bytes]));
          admittedLease={actor,leaseId:input.leaseId};
          if(response.destroyed||upload.signal.aborted){disconnected();return;}
          const receipt=await this.visualInput.batch(actor,input,bytes,()=>{parsed.dispose();upload.release();});
          actorFor(input.assistantId);
          if(!response.destroyed)return sendVisual('batchResponse',receipt,actor,input.leaseId);
        }finally{parsed.dispose();}
      }finally{request.off('aborted',disconnected);response.off('close',disconnected);upload.release();}
    }catch(error){
      if(response.destroyed)return;
      if(error instanceof VisualInputRequestError)return json(response,error.status,{code:error.code});
      if(error instanceof VisualUploadError)return json(response,error.status,{code:error.code});
      if(error instanceof VisualMultipartError){
        if(!request.complete){response.setHeader('connection','close');response.once('finish',()=>request.destroy());}
        return json(response,error.status,{code:error.code});
      }
      if(error instanceof VisualAdmissionError)return json(response,visualAdmissionStatus(error.reason),{code:error.reason});
      throw error;
    }
  }
  private async handleAuthentication(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = requestPath(request), method = request.method ?? "GET", auth = this.localAuth;
    if (method === "GET" && path === "/api/auth/v1/status") return json(response, 200, auth?.status() ?? { mode: this.config.authority.authentication, setupRequired: false });
    if (!auth) throw new AuthenticationError(503, "local_authentication_unavailable");
    const body = method === "GET" ? {} : asObject(await readBody(request)); if (!body) throw new AuthenticationError(422, "invalid_request");
    const string = (key: string) => typeof body[key] === "string" ? body[key] as string : "";
    if (method === "POST" && path === "/api/auth/v1/setup") { const result = await auth.setup(string("username"), string("password"), string("installerToken"), this.localOrigin); return json(response, 201, { session: this.issueCookie(response, result.session), recoveryCodes: result.recoveryCodes }); }
    if (method === "POST" && path === "/api/auth/v1/sign-in") { const session = await auth.signIn(string("username"), string("password"), string("totp"), this.localOrigin, request.socket.remoteAddress ?? "unknown"); return json(response, 200, { session: this.issueCookie(response, session) }); }
    if (method === "POST" && path === "/api/auth/v1/recover") { const result = await auth.recover(string("username"), string("recoveryCode"), string("newPassword"), request.socket.remoteAddress ?? "unknown"); this.invalidateRuntimeInputs('securityChanged'); return json(response, 200, result); }
    if (method === "POST" && path === "/api/auth/v1/sign-out") { const conversation=this.requestContext(request,false) as LocalContext|undefined;if(!conversation)throw new AuthenticationError();auth.csrf(conversation,String(request.headers["x-lifestream-csrf"]??""),false);auth.logout(conversation);this.invalidateRuntimeInputs('securityChanged');response.setHeader("set-cookie",`${this.cookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);return json(response,200,{signedOut:true}); }
    const context = this.requestContext(request, true) as LocalContext | undefined;
    if (!context) throw new AuthenticationError();
    if (method === "GET" && path === "/api/auth/v1/session") return json(response, 200, { principalId: context.principalId, owner: context.owner, sessionId: context.sessionId, adminExpiresAt: context.expiresAt, csrfToken: auth.renewCsrf(context) });
    if (method !== "GET") auth.csrf(context, String(request.headers["x-lifestream-csrf"] ?? ""));
    if (method === "POST" && path === "/api/auth/v1/sign-out") { auth.logout(context); response.setHeader("set-cookie", `${this.cookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`); return json(response, 200, { signedOut: true }); }
    if (path === "/api/auth/v1/accounts") { if (method === "GET") return json(response, 200, { accounts: auth.accounts(context) }); if (method === "POST") return json(response, 201, await auth.provision(context, string("username"), string("password"))); }
    if (method === "POST" && path === "/api/auth/v1/permissions") { auth.permission(context, string("principalId"), string("assistantId"), body.administer === true); this.invalidateRuntimeInputs('securityChanged'); return json(response, 200, { updated: true, relationshipReadAccess: "subject-owned; not delegated by deployment ownership" }); }
    if (method === "POST" && path === "/api/auth/v1/accounts/revoke") { auth.revokeAccount(context, string("principalId")); this.invalidateRuntimeInputs('securityChanged'); return json(response, 200, { revoked: true }); }
    if (method === "POST" && path === "/api/auth/v1/recovery-codes/rotate") { const recoveryCodes = await auth.rotateRecoveryCodes(context, string("password")); this.invalidateRuntimeInputs('securityChanged'); return json(response, 200, { recoveryCodes, signInRequired: true }); }
    if (method === "POST" && path === "/api/auth/v1/mfa/begin") return json(response, 200, await auth.beginMfa(context, string("password")));
    if (method === "POST" && path === "/api/auth/v1/mfa/confirm") { auth.confirmMfa(context, string("totp")); this.invalidateRuntimeInputs('securityChanged'); return json(response, 200, { mfaEnabled: true, signInRequired: true }); }
    if (method === "POST" && path === "/api/auth/v1/proposals") { this.assertProposedOperation(body.operation as ProposedOperation,context);return json(response,201,auth.propose(context,body.operation as ProposedOperation)); }
    const match = path.match(/^\/api\/auth\/v1\/proposals\/([a-f0-9-]+)(?:\/(approve))?$/);
    if (match?.[1]) { if (method === "GET" && !match[2]) return json(response, 200, auth.review(context, match[1])); if (method === "POST" && match[2]) { const result = auth.approve(context, match[1], string("reviewedDigest"), body.humanConfirmed === true, operation => { this.assertProposedOperation(operation,context);const expected = operation.body.expectedRevision ?? operation.body.expectedActiveRevision ?? null; if (expected !== operation.expectedRevision) throw new AuthenticationError(409, "proposal_revision_binding_mismatch"); const result = this.applyProtected(operation.method, operation.path, context, operation.body); this.invalidateRuntimeInputs('securityChanged'); return result; }); return json(response, result.status, result.body); } }
    throw new AuthenticationError(404, "authentication_operation_not_found");
  }
  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> { const path = requestPath(request); if (path === "/api/runtime/v1/voice-options") { const controls = await this.providers.tts?.voiceControls(); return json(response, 200, { profile: this.config.profile, defaults: defaultVoiceSettings, deliveryModes, descriptionSupported: controls?.description ?? false, referenceSupported: controls?.reference ?? false, scope: "ephemeral-conversation-test", speakerIdentityLocked: false }); } if (path === "/health/live") return json(response, 200, { status: "live", profile: this.config.profile }); if (["/health", "/health/ready", "/health/degraded"].includes(path)) { const registry = this.providers; await registry.probe(); if (registry === this.providers && (this.state === "ready" || this.state === "degraded")) { this.state = registry.ready ? "ready" : "degraded"; if(this.state==="ready"){this.acknowledgments.start();this.experience.start();} } this.invalidateRuntimeInputs("readinessProbe"); } if (path === "/health/ready") return json(response, this.health.status === "ready" ? 200 : 503, this.health); if (path === "/health/degraded") return json(response, this.health.status === "degraded" ? 503 : 200, this.health); if (path === "/health") return json(response, this.health.status === "ready" ? 200 : 503, this.health); if (path === "/api/runtime/v1/profile") return this.handleProfile(request, response); if (path === "/api/interactions" && request.method === "POST") { if (this.health.status !== "ready") return json(response, 503, { code: "server_draining", message: "server is not accepting new interactions" }); return json(response, 202, { code: "accepted", message: "interaction admitted to bounded runtime" }); } if (path.startsWith("/api/admin/v1/")) { if (this.config.profile !== "test" || this.config.authority.authentication !== "fixture") return json(response, 503, { code: "admin_unavailable", message: "fixture administration is unavailable" }); const origin = originFor(request); const context = fixtureContext(request, origin); if (!context) return json(response, 401, { code: "authentication_required", message: "authentication required" }); const body = request.method === "GET" ? {} : await readBody(request); const result = this.admin.handle(request.method ?? "GET", path, context.principalId, body, false, this.runtimeSelfContext("inactive","none",context)); if (request.method !== "GET" && !extensionReadOnly(path, body)) this.invalidateRuntimeInputs(); return json(response, result.status, result.body); } if (path.startsWith("/api/authority/v1/")) { if (this.config.profile !== "test" || this.config.authority.authentication !== "fixture") return json(response, 503, { code: "authority_unavailable", message: "authenticated authority is unavailable" }); const origin = originFor(request); const body = request.method === "GET" ? {} : await readBody(request); const result = authorityApi(request.method ?? "GET", path, fixtureContext(request, origin), origin, body); const { status, ...bodyResult } = result; return json(response, status, bodyResult); } if (path === "/control/contracts/initiative-api.schema.json" || path === "/control/contracts/understanding-api.schema.json") { const filename = path.split("/").at(-1)!; return text(response, 200, "application/schema+json", await readFile(new URL(`../../../packages/contracts/src/schemas/${filename}`, import.meta.url), "utf8")); } if (path === "/control" || path === "/control/") return this.serveUi(response, "index.html", "text/html; charset=utf-8"); if (path.startsWith("/control/")) return this.serveUi(response, path.slice("/control/".length), undefined); return json(response, 404, { code: "not_found", message: "not found" }); }
  private async handleProfile(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method === "GET") return json(response, 200, { activeProfile: this.config.profile, selectableProfiles: ["mac-local", "ai5090"] });
    if (request.method !== "POST") return json(response, 405, { code: "method_not_allowed", message: "profile selection requires GET or POST" });
    const origin = originFor(request); const context = this.requestContext(request, false);
    if (!context) return json(response, 401, { code: "authentication_required", message: "authentication required" });
    const body = asObject(await readBody(request)); const requested = body?.profile;
    if (requested !== "mac-local" && requested !== "ai5090") return json(response, 422, { code: "invalid_profile", message: "profile must be mac-local or ai5090" });
    if (body?.action !== undefined && body.action !== "check") return json(response, 422, { code: "invalid_profile_action", message: "Only the check action is supported" });
    if (requested === this.config.profile && body?.action !== "check") return json(response, 200, { ...this.health, switched: false });
    if (this.profileSwitching) return json(response, 409, { code: "profile_switch_in_progress", message: "another profile switch is in progress" });
    this.profileSwitching = true;
    let candidateDatabase: Database | undefined;
    let candidateProviders: ReturnType<typeof createProviderRegistry> | undefined;
    try {
      const candidateConfig = this.profileLoader(requested as Profile); candidateProviders = createProviderRegistry(candidateConfig);
      const preparedProviders = candidateProviders;
      await candidateProviders.probe();
      if (body?.action === "check") return json(response, 200, { requestedProfile: requested, activeProfile: this.config.profile, ready: candidateProviders.ready, providers: candidateProviders.providers });
      if (!candidateProviders.ready) return json(response, 503, { code: "profile_unavailable", message: `${requested} required providers are unavailable; ${this.config.profile} remains active`, activeProfile: this.config.profile, requestedProfile: requested, providers: candidateProviders.providers });
      await ensureStorage(candidateConfig); candidateDatabase = new Database({ path: candidateConfig.storage.databasePath }); const candidateMigrations = candidateDatabase.migrate(); const candidateMemories = new MemoryRepository(candidateDatabase); const candidateInitiative = new RelationalInitiativeCoordinator(8, new InitiativeLedgerRepository(candidateDatabase)); const candidateAdmin = new AssistantAdminApi(new AssistantProfileRepository(candidateDatabase), candidateMemories, candidateDatabase,()=>isolatedLabRuntime(preparedProviders,candidateConfig),candidateConfig.storage.databasePath===":memory:"?undefined:join(candidateConfig.storage.artifactDirectory,"relationship-recovery"));
      for (const session of this.audioSessions) session.close(); this.audioSessions.clear();
      this.telegramAlerts?.close();this.telegramAlerts=undefined;this.telegramNoticeAuthority=undefined;this.telegramAudience?.close();this.telegramAudience=undefined;await this.telegram?.close();this.telegram=undefined; this.reminderHost?.close(); const previousDatabase = this.database; this.acknowledgmentService?.close();this.acknowledgmentService=undefined; await this.experiential?.close();this.experiential=undefined; await this.automaticMemory.close(); this.providers.world?.close(); this.providers.pwceCapabilities?.close(); this.initiativeHost.close(); this.initiativeHost=new InitiativeHost(candidateDatabase); this.urgentAway?.close(); this.urgentAway=undefined; this.awayDestinations=[]; this.urgentAttention.close(); this.urgentAttention=new UrgentAttentionHost(candidateDatabase); this.admin.close(); this.gameHelp=undefined;this.gameExperience=undefined;this.config = candidateConfig; this.providers = candidateProviders; this.database = candidateDatabase; this.presentationSelection=new PresentationSelection(candidateDatabase); this.memories = candidateMemories; this.automaticMemory=this.createAutomaticMemory(); this.initiative = candidateInitiative; this.admin = candidateAdmin; this.migrationRecords = candidateMigrations; candidateDatabase = undefined; previousDatabase.close(); this.state = "ready"; this.profileSwitching = false;this.acknowledgments.start();this.experience.start();
      return json(response, 200, { ...this.health, switched: true });
    } catch (error) {
      candidateDatabase?.close();
      return json(response, 500, { code: "profile_switch_failed", message: error instanceof Error ? error.message : "profile switch failed", activeProfile: this.config.profile });
    } finally { if (candidateProviders !== this.providers) { candidateProviders?.world?.close(); candidateProviders?.pwceCapabilities?.close(); } this.profileSwitching = false; this.invalidateRuntimeInputs('profileChanged'); }
  }
  private audienceIdentity(context: AuthContext): AudienceIdentity {return {principalId:context.principalId,sessionId:context.sessionId,endpointId:readSessionEndpoint(this.database,context.sessionId).endpoint?.endpointId??(this.database.connection.prepare("SELECT endpoint_id AS id FROM sessions WHERE id=? AND status='ended'").get(context.sessionId) as {id:string|null}|undefined)?.id??null};}
  private audiencePermits(context?:AuthContext):boolean{return !this.audience||!!context&&this.audience.snapshot(this.audienceIdentity(context)).privateAllowed;}
  private runtimeSelfContext(microphone: RuntimeSelfContext["inputModalities"]["microphone"], endpoint: RuntimeSelfContext["endpointScope"], context?: AuthContext, asOf = new Date().toISOString()): RuntimeSelfContext {
    const session = context ? readSessionEndpoint(this.database, context.sessionId) : { revision: 0, endpoint: null };
    const presentation=this.presentationSelection.runtimeState(context?.principalId??'',session.endpoint?.endpointId??null,context?.sessionId??'',this.presentationPackages,!!context&&this.audiencePermits(context));
    const speechGeneration = this.providers.tts ? this.providers.providers.tts?.status ?? "unavailable" : "unavailable";
    const facts = (configured: boolean, connected: boolean, activeForSession: boolean) => ({ implemented: true, configured, connected: configured && connected, activeForSession: configured && activeForSession, authorized: configured && !!context });
    const modalityFacts = { presentation: {implemented:true,configured:presentation.state==='configuredNotObserved',connected:false,activeForSession:false,authorized:presentation.state==='configuredNotObserved'}, text: facts(true, true, true), microphone: facts(!!this.providers.stt, this.providers.providers.stt?.status === "healthy", microphone === "activeForSession"), speechGeneration: facts(!!this.providers.tts, speechGeneration === "healthy", false), visual: { implemented: false, configured: false, connected: false, activeForSession: false, authorized: false } };
    const state = { ...(this.audience&&context?{audienceRevision:this.audience.snapshot(this.audienceIdentity(context)).revision}:{}), configurationRevision: redactedDigest(this.config), presentationRevision: presentation.revision, modalityFacts, runtimeStatus: this.health.status as RuntimeSelfContext["runtimeStatus"], inputModalities: { text: "active" as const, microphone, visual: "notConfigured" as const }, outputModalities: { text: "active" as const, speechGeneration, speechDelivery: "notObserved" as const, presentation: presentation.state }, endpointScope: session.endpoint ? "sessionEndpoint" as const : endpoint, audienceScope: session.endpoint?.privacyClass === "personal" && this.audiencePermits(context) ? "authenticatedSession" as const : "unknown" as const, sessionRevision: session.revision, endpointId: session.endpoint?.endpointId ?? null, endpointRevision: session.endpoint?.configurationRevision ?? null, permissionState: "authenticatedSession" as const, limitations: ["Installed hardware is not evidence of capture.", "Received audio establishes only this session input, not physical microphone permission.", "Server delivery is not evidence of physical audibility.", "Visual input is not configured.", "Disclosure scope is user selected; physical audience and speaker identity are unverified.", "Conversation access does not grant tool invocation or confirm effects.", "Voice controls require the selected provider capability check.", presentation.state==='configuredNotObserved'?"An endpoint presentation has a saved validated configuration; current rendering and physical visibility are not observed.":presentation.state==='unavailable'?"Presentation is unavailable in the current audience or saved configuration.":"No saved endpoint presentation is selected; endpoint-local previews are not observed."] };
    return { ...state, asOf, ...(context ? { expiresAt: context.expiresAt } : {}), sourceRevision: createHash("sha256").update(JSON.stringify(state)).digest("hex") };
  }
  private experiencePolicy(scope:ExperienceScope,forRetention=false):ExperiencePolicy{
    const memory=this.automaticMemory.policy(scope),profile=new AssistantProfileRepository(this.database).list(scope.assistantId).find(p=>p.status==='active');
    const allowed=(memory.enabled||forRetention&&!!this.restoreQuarantine&&experienceRetentionSuspended(this.database,scope,memory.revision))&&this.admin.automaticMemoryAllowed(scope.assistantId,scope.relationshipId,scope.principalId)&&this.personalContextAllowed(scope.assistantId,scope.principalId);
    const revision=parseInt(createHash('sha256').update(JSON.stringify([memory.revision,profile?.profileId,profile?.revision,new ChannelPersonalContextRepository(this.database).inspect(scope.assistantId,scope.principalId).revision])).digest('hex').slice(0,7),16)+1;
    const result:ExperiencePolicy={allowed,revision,dimensions:{}};const declared=asObject(profile?.adaptivePersonaPolicy)?.dimensions;
    for(const key of experienceDimensions){const d=Array.isArray(declared)?asObject(declared.find(x=>asObject(x)?.key===key)):undefined;if(d&&d.valueType==='number'&&d.sensitive!==true&&d.activation==='automatic'&&typeof d.minimum==='number'&&typeof d.maximum==='number'&&d.minimum<=0&&d.maximum>=0)result.dimensions[key]={minimum:Math.max(-1,d.minimum),maximum:Math.min(1,d.maximum),delta:Math.min(.05,typeof d.maxDeltaPerDreamingRun==='number'?d.maxDeltaPerDreamingRun:.05),rolling:Math.min(.20,typeof d.maxDeltaPer30Days==='number'?d.maxDeltaPer30Days:.20),minimumEvidence:Math.max(2,typeof d.minimumIndependentEvidence==='number'?d.minimumIndependentEvidence:2),confidence:typeof d.confidenceThreshold==='number'?d.confidenceThreshold:0};}
    return result;
  }
  private experienceSources(scope:ExperienceScope):ExperienceSource[]{
    const memory=this.automaticMemory.policy(scope),episodes=this.automaticMemory.retainedVisualEpisodes(scope),game=this.gameExperience;
    let gameEpisodes:GameExperienceEpisode[]=[];try{gameEpisodes=game?.inspect(scope).flatMap(row=>row.episode?[row.episode]:[])??[];}catch{}
    let sources=retainedExperienceSources(this.memories,scope,content=>this.admin.automaticMemoryAllowed(scope.assistantId,scope.relationshipId,scope.principalId,content),episodes,gameEpisodes,(this.experienceTestClock??Date.now)());
    if(this.automaticMemory.policy(scope).revision!==memory.revision||!this.admin.automaticMemoryAllowed(scope.assistantId,scope.relationshipId,scope.principalId))return [];
    if(episodes.length&&!this.automaticMemory.visualEpisodesCurrent(scope,episodes,memory.revision))sources=sources.filter(source=>!isVisualExperienceSource(source));
    try{if(game!==this.gameExperience||gameEpisodes.some(episode=>{const current=game?.get(scope,episode.episodeId);return !current||gameEpisodeDigest(current)!==gameEpisodeDigest(episode);}))sources=sources.filter(source=>!isGameExperienceSource(source));}catch{sources=sources.filter(source=>!isGameExperienceSource(source));}
    return sources;
  }
  private get experience():ExperientialLearning{return this.experiential??=new ExperientialLearning(this.database,{...(this.experienceTestClock?{now:this.experienceTestClock}:{}),policy:s=>this.experiencePolicy(s),retentionPolicy:s=>this.experiencePolicy(s,true),sources:s=>this.experienceSources(s),provider:()=>{const runtime=isolatedLabRuntime(this.providers,this.config);return {provider:runtime.provider,revision:JSON.stringify(runtime.identity),...(runtime.preemptionBoundMs===undefined?{}:{preemptionBoundMs:runtime.preemptionBoundMs}),...(runtime.slotReleaseBoundMs===undefined?{}:{slotReleaseBoundMs:runtime.slotReleaseBoundMs})};},run:work=>this.admin.discovery.runBackground(work),idle:()=>this.state==='ready'&&!this.telegram?.busy&&this.automaticMemory.isIdle()&&this.admin.discovery.backgroundIdle(),changed:()=>this.invalidateRuntimeInputs()});}
  publishGameEpisode(raw:GameExperienceEpisode):{state:'retained'|'unavailable';memoryId:string|null}{
    const host=this.gameExperience,options=this.gameMemoryOptions;
    if(!host||!options||this.state!=='ready'||this.profileSwitching||this.restoreQuarantine)return {state:'unavailable',memoryId:null};
    let episode:GameExperienceEpisode|null;
    try{episode=gameEpisodeSnapshot(raw,(options.source.now??Date.now)());if(!episode||!host.admit(episode))return {state:'unavailable',memoryId:null};}catch{return {state:'unavailable',memoryId:null};}
    const owner={principalId:episode.scope.principalId,assistantId:episode.scope.assistantId,relationshipId:episode.scope.relationshipId};
    try{
      const retained=host.get(owner,episode.episodeId);if(!retained)return {state:'unavailable',memoryId:null};
      const estimate=options.estimate(retained);if(!estimate)return {state:'retained',memoryId:null};
      const current=()=>this.gameExperience===host&&this.state==='ready'&&!this.profileSwitching&&!!host.get(owner,episode.episodeId);
      const projection=projectGameEpisode({episode:retained,memoryId:randomUUID(),estimate,nowMs:(options.source.now??Date.now)()},current);if(!projection)return {state:'retained',memoryId:null};
      const candidate=this.memories.saveGameProjection(projection),active=this.memories.activateGameCandidate(owner.assistantId,candidate.id,owner.principalId,1);if(!active||!current())return {state:'retained',memoryId:null};
      return {state:'retained',memoryId:active.id};
    }catch{return {state:'retained',memoryId:null};}
  }
  /** Trusted publication host only, not an HTTP/model route or delivery effect. */
  publishGameHelp(raw:Parameters<GameHelpRepository['queue']>[0]):{state:'retained'|'unavailable'}{
    const host=this.gameHelp;if(!host||this.state!=='ready'||this.profileSwitching||this.restoreQuarantine)return {state:'unavailable'};
    try{const copy=boundedGameDataSnapshot(raw,32768) as typeof raw|null;if(!copy)return {state:'unavailable'};raw=copy;if(!host.queue(raw)||host!==this.gameHelp||!host.get({principalId:raw.item.scope.principalId,assistantId:raw.item.scope.assistantId,relationshipId:raw.item.scope.relationshipId},raw.item.helpId))return {state:'unavailable'};this.invalidateRuntimeInputs();return {state:'retained'};}catch{return {state:'unavailable'};}
  }
  /** Explicit host-selected authenticated answer only; no public/model route,
   * generic capture, channel delivery or native lifecycle effect. */
  publishGameHelpAdvice(raw:GameHelpAdviceInput){
    const host=this.gameHelp,options=this.gameMemoryOptions,reply=options?.help?.reply;
    const unavailable=()=>({state:'unavailable' as const,reply:null,playAuthority:false as const,resumeAuthority:false as const,sendAuthority:false as const});
    if(!host||!options||!reply||this.state!=='ready'||this.profileSwitching||this.restoreQuarantine)return unavailable();
    const result=retainGameHelpAdvice(raw,{...reply,help:host,memories:this.memories,...(options.source.now?{now:options.source.now}:{}),memoryPolicy:owner=>this.automaticMemory.policy(owner),scopeCurrent:(owner,content)=>host===this.gameHelp&&options===this.gameMemoryOptions&&this.state==='ready'&&!this.profileSwitching&&!this.restoreQuarantine&&options.source.quarantined()===false&&options.source.scopeCurrent(owner)&&this.admin.automaticMemoryAllowed(owner.assistantId,owner.relationshipId,owner.principalId,content)&&!!this.database.connection.prepare('SELECT 1 FROM local_accounts WHERE principal_id=? AND disabled=0').get(owner.principalId)&&this.personalContextAllowed(owner.assistantId,owner.principalId)});
    if(result.state==='retained')this.invalidateRuntimeInputs();return result;
  }
  private createAutomaticMemory():AutomaticMemory {return new AutomaticMemory({...(this.sessionEnvironmentId?{environmentId:this.sessionEnvironmentId}:{}),database:this.database,memories:this.memories,scopeAllowed:scope=>!!this.admin?.automaticMemoryAllowed(scope.assistantId,scope.relationshipId,scope.principalId)&&!!(this.database.connection.prepare('SELECT principal_id FROM local_accounts WHERE principal_id=? AND disabled=0').get(scope.principalId))&&this.personalContextAllowed(scope.assistantId,scope.principalId),contentAllowed:(scope,content)=>this.admin.automaticMemoryAllowed(scope.assistantId,scope.relationshipId,scope.principalId,content),provider:()=>{const runtime=isolatedLabRuntime(this.providers,this.config);return {provider:runtime.provider,revision:JSON.stringify(runtime.identity)};},idle:()=>this.state==="ready"&&!this.telegram?.busy&&!this.activeWork.size&&!this.runtimeFences.size&&this.admin.discovery.backgroundIdle(),changed:()=>this.invalidateRuntimeInputs()});}
  private sessionEnded(sessionId:string):boolean{return !!this.database.connection.prepare("SELECT 1 FROM sessions WHERE id=? AND status!='active'").get(sessionId);}
  private handoffScope(context:LocalContext,assistantId:string,requestedRelationship?:string):HandoffScope{
    if(!this.localAuth||!this.localAuth.canAdminister(context,assistantId)||this.sessionEnded(context.sessionId)||!this.audiencePermits(context))throw new HandoffError(403,'Private authenticated handoff scope is unavailable.');
    const relationshipId=this.admin.conversationRelationshipId(assistantId,requestedRelationship,context.principalId),endpoint=readSessionEndpoint(this.database,context.sessionId),row=this.database.connection.prepare("SELECT conversation_id AS id FROM sessions WHERE id=? AND status='active'").get(context.sessionId) as {id:string}|undefined;
    if(!row||!endpoint.endpoint||endpoint.endpoint.privacyClass!=='personal'||endpoint.endpoint.health!=='healthy'||!this.admin.getActivePersona(assistantId,context.principalId,true)||(requestedRelationship&&!relationshipId))throw new HandoffError(409,'Select an active Assistant, owned relationship and private session disclosure first.');
    const boundary=()=>{const e=readSessionEndpoint(this.database,context.sessionId).endpoint;return JSON.stringify([(this.database.connection.prepare("SELECT conversation_id AS id FROM sessions WHERE id=? AND status='active'").get(context.sessionId) as {id:string}|undefined)?.id,e?.endpointId,e?.privacyClass,this.audience?.snapshot(this.audienceIdentity(context)).revision??0,this.admin.contextBoundary(assistantId,relationshipId??undefined,context.principalId),this.admin.getActivePersona(assistantId,context.principalId,true)?.sourceRevision]);};
    const fingerprint=boundary(),dialogueCurrent=()=>{try{return !['draining','stopped'].includes(this.state)&&!!this.localAuth?.canAdminister(context,assistantId)&&this.audiencePermits(context)&&fingerprint===boundary();}catch{return false;}};
    return {scope:{principalId:context.principalId,sessionId:context.sessionId,conversationId:row.id,assistantId,relationshipId},endpointId:endpoint.endpoint.endpointId,revision:endpoint.revision,mode:endpoint.endpoint.inputModalities.includes('audio')?'voiceCall':'message',dialogueCurrent,current:()=>dialogueCurrent()&&readSessionEndpoint(this.database,context.sessionId).revision===endpoint.revision};
  }
  private async handleHandoff(request:IncomingMessage,response:ServerResponse,path:string,method:string):Promise<void>{
    const context=this.requestContext(request,true) as LocalContext|undefined;if(!this.localAuth||!context)throw new AuthenticationError();
    if(!this.sessionEnvironmentId)throw new AuthenticationError(503,'handoff_deployment_not_configured');
    const url=new URL(request.url!,this.localOrigin),canonical=path!=='/api/runtime/v1/handoff';
    if((canonical||method==='POST')&&url.search||[...url.searchParams.keys()].some(k=>url.searchParams.getAll(k).length!==1)||!['GET','POST'].includes(method)||canonical&&method!=='POST')throw new AuthenticationError(422,'invalid_handoff_operation');
    if(method==='POST')this.localAuth.csrf(context,String(request.headers['x-lifestream-csrf']??''));
    const body=method==='POST'?asObject(await readBody(request)):Object.fromEntries(url.searchParams);this.localAuth.assertCurrent(context);
    if(!body)throw new AuthenticationError(422,'invalid_handoff_body');
    this.sessionHandoff??=new AuthenticatedSessionHandoff({database:this.database,history:this.conversationHistory,environmentId:this.sessionEnvironmentId,scope:(c,a,r)=>this.handoffScope(c,a,r),authorized:(c,a)=>!!this.localAuth?.canAdminister(c,a)&&this.audiencePermits(c),busy:s=>!this.audioLeaseAvailable(s)||[...this.audioSessions].some(a=>a.belongsTo(s))||[...this.runtimeFences].some(f=>f.sessionId===s)||this.initiativeHost.busy(s)});
    try{
      if(canonical){const result=this.sessionHandoff.execute(context,path.split('/')[5]!,body);this.invalidateRuntimeInputs('sessionHandoff');return json(response,result.status,result.body);}
      if(!this.audiencePermits(context))throw new HandoffError(403,'Choose Only me before inspecting private handoff state.');
      if(Object.keys(body).some(k=>!['assistantId','relationshipId',...(method==='POST'?['operation','destinationReadinessId']:[])].includes(k))||typeof body.assistantId!=='string'||!validUuid(body.assistantId)||body.relationshipId!==undefined&&(typeof body.relationshipId!=='string'||!validUuid(body.relationshipId))||!this.localAuth.canAdminister(context,body.assistantId))throw new HandoffError(422,'A current Assistant and optional owned relationship are required.');
      const assistantId=body.assistantId,relationshipId=body.relationshipId as string|undefined;
      if(method==='GET')return json(response,200,this.sessionHandoff.inspect(context,assistantId,relationshipId));
      if(body.operation==='ready'&&body.destinationReadinessId===undefined)return json(response,200,this.sessionHandoff.receive(context,assistantId,relationshipId));
      if(body.operation==='cancel'&&body.destinationReadinessId===undefined){this.sessionHandoff.cancel(context);return json(response,200,{cancelled:true});}
      if(body.operation==='prepare'&&typeof body.destinationReadinessId==='string')return json(response,200,this.sessionHandoff.prepare(context,assistantId,relationshipId,body.destinationReadinessId));
      throw new HandoffError(422,'Use ready, cancel or prepare with a ready destination.');
    }catch(error){if(error instanceof HandoffError)return json(response,error.status,{code:'handoff_unavailable',message:error.message});throw error;}
  }
  private conversationPort(assistantId:string,requestedRelationship:string|undefined,context:AuthContext,typedOwner:boolean):ConversationPort|undefined{
    if(!this.localAuth)return undefined;
    const auth=this.localAuth,local=context as LocalContext,relationshipId=this.admin.conversationRelationshipId(assistantId,requestedRelationship,context.principalId);
    const session=()=>this.database.connection.prepare("SELECT conversation_id AS id FROM sessions WHERE id=? AND status='active'").get(context.sessionId) as {id:string}|undefined;
    const conversationId=session()?.id??`unbound:${context.sessionId}`;
    // Modality/revision changes alone do not erase dialogue. Audience, endpoint,
    // subject, profile, relationship data and recovery changes invalidate it.
    const boundary=()=>{const endpoint=readSessionEndpoint(this.database,context.sessionId).endpoint;return JSON.stringify([session()?.id??`unbound:${context.sessionId}`,endpoint?.endpointId??null,endpoint?.privacyClass??null,this.audience?.snapshot(this.audienceIdentity(context)).revision??0,this.admin.contextBoundary(assistantId,relationshipId??undefined,context.principalId),this.admin.getActivePersona(assistantId,context.principalId,true)?.sourceRevision]);};
    const fingerprint=boundary(),current=()=>{try{auth.assertCurrent(local);return auth.canAdminister(local,assistantId)&&!["draining","stopped"].includes(this.state)&&fingerprint===boundary();}catch{return false;}};
    const dialogue=this.conversationHistory.bind({principalId:context.principalId,sessionId:context.sessionId,conversationId,assistantId,relationshipId},current,Date.parse(context.expiresAt));
    return {read:dialogue.read,remember:turn=>{if(current()&&turn.text)this.database.connection.prepare("INSERT OR IGNORE INTO session_handoff_usage VALUES(?,?)").run(context.sessionId,new Date().toISOString());dialogue.remember(turn);if(turn.role==='user'&&relationshipId&&current()&&this.audiencePermits(context))try{this.automaticMemory.enqueue({principalId:context.principalId,assistantId,relationshipId},turn.interactionId,turn.text,typedOwner?'authenticatedTypedOwner':'unknownSpeaker');}catch{/* Durable memory failure must not interrupt conversation. Queue status remains independently inspectable. */}}};
  }
  private prepareRuntimeInput(body: Record<string, unknown>, context: AuthContext, microphone: RuntimeSelfContext["inputModalities"]["microphone"], endpoint: RuntimeSelfContext["endpointScope"], authorizationCurrent?: () => boolean,origin:'userTurn'|'activityStep'='userTurn'): HostRuntimeInput {
    if(origin==='userTurn'){this.automaticMemory.preempt();this.experiential?.foreground();}
    const assistantId = typeof body.assistantId === "string" && body.assistantId ? body.assistantId : "assistant-neutral";
    const relationshipId = typeof body.relationshipId === "string" && body.relationshipId ? body.relationshipId : undefined;
    const asOf = new Date().toISOString();
    const helpHost=this.gameHelp,helpRelationship=this.admin.conversationRelationshipId(assistantId,relationshipId,context.principalId);
    const pendingHelp=helpHost&&helpRelationship&&this.audiencePermits(context)?selectPendingGameHelpContext(helpHost,{assistantId,relationshipId:helpRelationship,principalId:context.principalId},this.gameMemoryOptions?.help?.maximumCandidates??0):undefined;
    const helpRecords=pendingHelp?.isCurrent()?pendingHelp.records:[];

    const warmth=()=>this.initiativeHost.expressionWarmth(this.admin.initiativeOwner(assistantId,relationshipId,context.principalId),context.sessionId,readSessionEndpoint(this.database,context.sessionId).endpoint?.endpointId??"");
    const snapshot = () => { const profileProjection = this.audiencePermits(context)?this.admin.getActivePersona(assistantId, context.principalId, !!authorizationCurrent):undefined; const prepared = this.admin.getPreparedRelationshipContext(assistantId, relationshipId, context.principalId, { ...(warmth()===undefined?{}:{expressionWarmth:warmth()!}),activityRecords:helpRecords,inferenceSessionId:context.sessionId,userInput: typeof body.userInput === "string" ? body.userInput : "", audienceScope: this.runtimeSelfContext(microphone, endpoint, context, asOf).audienceScope }); if (relationshipId && !prepared) throw new Error("relationship scope unavailable"); return { assistantId, endpointId: readSessionEndpoint(this.database, context.sessionId).endpoint?.endpointId ?? null, runtimeSelfContext: this.runtimeSelfContext(microphone, endpoint, context, asOf), ...(profileProjection ? { profileProjection } : {}), ...(prepared ? { preparedRelationshipContext: prepared } : {}) }; };
    if (authorizationCurrent && !authorizationCurrent()) throw new Error("runtime scope unavailable");
    const boundary = () => JSON.stringify([warmth(),this.admin.getActivePersona(assistantId, context.principalId, !!authorizationCurrent)?.sourceRevision,this.admin.contextBoundary(assistantId,relationshipId,context.principalId),this.runtimeSelfContext(microphone,endpoint,context,asOf)]);
    const resolvedRelationship=this.admin.conversationRelationshipId(assistantId,relationshipId,context.principalId),experienceScope:ExperienceScope|undefined=this.localAuth&&resolvedRelationship&&microphone!=="activeForSession"?{assistantId,principalId:context.principalId,relationshipId:resolvedRelationship}:undefined;
    const learning=experienceScope?this.experience.select(experienceScope,typeof body.userInput==='string'?body.userInput:'',this.runtimeSelfContext(microphone,endpoint,context,asOf).audienceScope==='authenticatedSession'):undefined;
    const prepared = snapshot(); const fingerprint = boundary();
    const helpSelected=!!prepared.preparedRelationshipContext?.selections.some(selected=>helpRecords.some(record=>record.id===selected.id));
    const dialogue=this.conversationPort(assistantId,relationshipId,context,microphone!=="activeForSession");
    // One host preparation pins ordinary dialogue and visual text together.
    // Perception is never awaited here and its text is never remembered as a turn.
    const conversationText=dialogue?.read();
    const question=typeof body.userInput==='string'?body.userInput.slice(0,8000):'';
    const visualActor={principalId:context.principalId,sessionId:context.sessionId,assistantId};
    const visualBinding={expectedConversationId:(this.database.connection.prepare("SELECT conversation_id AS id FROM sessions WHERE id=? AND status='active'").get(context.sessionId) as {id:string}|undefined)?.id??'',expectedRelationshipId:resolvedRelationship??null};
    const visualAllowed=this.audiencePermits(context)||this.visualInput.cameraAudienceConfigured(visualActor);
    const visualAvailability=visualAllowed?this.visualInput.contextAvailability(visualActor,visualBinding):null;
    if (visualAvailability) {
      const state=prepared.runtimeSelfContext;
      prepared.runtimeSelfContext={...state,inputModalities:{...state.inputModalities,visual:'activeForSession'},
        modalityFacts:{...state.modalityFacts,visual:{implemented:true,configured:true,connected:true,activeForSession:true,authorized:true}},
        limitations:[...state.limitations.filter(value=>value!=='Visual input is not configured.'),'Visual availability was observed at this preparation time. Describe a scene only when this reply includes eligible visual observations; availability alone supplies no scene content or continuous sight, physical audience or identity.'],
        sourceRevision:createHash('sha256').update(JSON.stringify([state.sourceRevision,visualAvailability.sourceRevision,visualAvailability.expiresAtMs])).digest('hex')};
    }
    const preparedTurnBinding=conversationText!==undefined && visualBinding.expectedConversationId
      ? createPreparedTurnBinding({viewId:randomUUID(),revision:1,invalidationKey:createHash('sha256').update(fingerprint).digest('hex'),
        scope:{assistantId,principalId:context.principalId,relationshipId:resolvedRelationship??null,conversationId:visualBinding.expectedConversationId,sessionId:context.sessionId,endpointId:prepared.endpointId},conversation:conversationText,
        sourceRevisions:{runtime:prepared.runtimeSelfContext.sourceRevision,
          ...(prepared.profileProjection?{persona:prepared.profileProjection.sourceRevision}:{}),
          ...(prepared.preparedRelationshipContext?{relationship:prepared.preparedRelationshipContext.relationshipRevision,configuration:prepared.preparedRelationshipContext.configurationRevision}:{}),
          ...(visualAvailability?{visual:String(visualAvailability.sourceRevision)}:{})}}) : undefined;
    const visualSelection=preparedTurnBinding && visualAllowed
      ? this.visualInput.selectContext(visualActor,{...visualBinding,
        viewId:preparedTurnBinding.viewId,revision:preparedTurnBinding.revision,invalidationKey:preparedTurnBinding.invalidationKey,conversation:preparedTurnBinding.conversation,
        explicitQuestion:/\b(?:can you see|do you see|what (?:do you see|am I (?:holding|wearing)|is (?:this|visible))|look at|camera|in (?:the|this) (?:image|picture|frame))\b/iu.test(question),
        allowAside:question.trim().length>0,topic:question}) : unavailableVisualSelection('scope_unavailable');
    const preparedVisualContext=visualSelection.view;
    const conversation=dialogue?{read:()=>conversationText!,remember:dialogue.remember}:undefined;
    const result: HostRuntimeInput = { ...prepared,visualSelection,...(preparedTurnBinding?{preparedTurnBinding}:{}),...(preparedVisualContext?{preparedVisualContext}:{}),...(learning?.item?{experienceSelection:{id:learning.item.id,topic:learning.item.topic,statement:learning.item.statement,nextStep:learning.item.nextStep}}:{}),...(experienceScope?{onCompleted:(interactionId:string)=>{this.experience.completed(experienceScope,interactionId);if(learning?.item&&learning.id)this.experience.observe(experienceScope,learning.id);}}:{}),...(conversation?{conversation}:{}), onInferenceRequest:request=>{const memory=request.sections.find(section=>section.kind==='preparedMemory')?.content??'';this.admin.noteDiscoveryRequest(assistantId,relationshipId,context.principalId,context.sessionId,(prepared.preparedRelationshipContext?.sourceRevisions??[]).filter(id=>id.startsWith('discovery-candidate:')&&memory.includes(id)));}, isCurrent: () => { try { return (authorizationCurrent ? authorizationCurrent() : Date.parse(context.expiresAt) > Date.now()) && !["draining", "stopped"].includes(this.state) && fingerprint === boundary() && (!helpSelected||helpHost===this.gameHelp&&pendingHelp?.isCurrent()===true) && (!experienceScope||learning?.boundary===this.experience.boundary(experienceScope)) && (!prepared.preparedRelationshipContext || Date.parse(prepared.preparedRelationshipContext.freshUntil) > Date.now()); } catch { return false; } } };
    if (preparedVisualContext) {
      const ownerCurrent=result.isCurrent,completed=result.onCompleted;
      result.isCurrent=()=>ownerCurrent() && this.visualInput.contextCurrent(preparedVisualContext);
      result.onCompleted=interactionId=>{completed?.(interactionId);this.visualInput.markContextUsed(preparedVisualContext);};
    }
    const visualTurnEvidence=this.visualInput.turnEvidence(visualActor,visualSelection,preparedTurnBinding,this.sessionEnvironmentId);
    if(visualTurnEvidence)result.visualTurnEvidence=visualTurnEvidence;
    if (this.config.providers.world === "pwce") {
      const world = this.providers.world, ownerCurrent = result.isCurrent;
      const owner = {
        assistantId, principalId: context.principalId, sessionId: context.sessionId,
        endpointId: prepared.endpointId,
        audienceKnown: prepared.runtimeSelfContext.audienceScope === "authenticatedSession",
        revision: createHash("sha256").update(JSON.stringify([prepared.runtimeSelfContext.sourceRevision, prepared.profileProjection?.sourceRevision, this.admin.contextBoundary(assistantId, relationshipId, context.principalId)])).digest("hex"),
        isCurrent: () => world === this.providers.world && ownerCurrent(),
        onInvalidation: () => this.invalidateWorldInputs()
      };
      result.prepareWorld = signal => world ? world.prepare(owner, signal) : Promise.resolve({ context: unavailableWorldContext("provider_unavailable"), isCurrent: owner.isCurrent, isSnapshotCurrent: owner.isCurrent });
      result.capabilityContext = "PWCE action administration is unavailable. World observations do not grant actions. Standalone grants cannot substitute for PWCE authority.";
    }
    return result;
  }
  private invalidateWorldInputs(): void {
    const stopping=this.state==='draining'||this.state==='stopped';
    // Visual expiry can notify after shutdown has closed the listener/database.
    // Unavailable authority fails closed; one broken predicate must not leave
    // another response or audio endpoint emitting under stale context.
    for(const fence of this.runtimeFences){
      let current=false;try{current=!stopping&&fence.current();}catch{/* Unavailable scope is not current. */}
      if(!current)try{fence.abort();}catch{/* Reconcile every remaining fence. */}
    }
    for(const session of this.audioSessions){
      try{if(stopping)session.close();else session.invalidateIfStale();}
      catch{try{session.close();}catch{/* Continue closing other audio endpoints. */}}
    }
  }
  private invalidateRuntimeInputs(reason="configurationChanged"): void { if(reason==='shutdown')this.visualInput.close();else if(['audienceChanged','sessionHandoff','visualScopeChanged','securityChanged','profileChanged'].includes(reason)||(reason==='readinessProbe'&&this.state!=='ready'))this.visualInput.reset();this.urgentAttention?.reconcile(); this.urgentAway?.reconcile(); this.experiential?.reconcileAll(); this.providers.world?.prune(); this.conversationHistory.prune(); this.sessionHandoff?.prune(); this.initiativeHost.invalidate(reason); this.invalidateWorldInputs(); }
  private listAllowed(context:AuthContext,assistantId:unknown,endpointId?:string):boolean {
    if(this.restoreQuarantine||!this.localAuth||typeof assistantId!=='string'||this.sessionEnded(context.sessionId)||
       !this.localAuth.canAdminister(context as LocalContext,assistantId))return false;
    const endpoint=readSessionEndpoint(this.database,context.sessionId).endpoint;
    return endpoint?.privacyClass==='personal'&&(!endpointId||endpoint.endpointId===endpointId)&&this.audiencePermits(context);
  }
  private async handleRuntime(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!this.storageReady || ["draining", "stopped"].includes(this.state)) return json(response, 503, { code: "inference_unavailable", message: "runtime inference is unavailable" });
    const context = this.requestContext(request, false); if (!context) return json(response, 401, { code: "authentication_required", message: "authentication required" });
    const body = asObject(await readBody(request)); if (!body) return json(response, 422, { code: "invalid_request", message: "message body must be an object" });
    const command=listCommand(body.userInput);
    if(command){
      if(!this.localAuth||!this.listAllowed(context,body.assistantId)
        || body.executionMode!==undefined && body.executionMode!=='live' || body.inspect || body.fullPromptPreview)
        return json(response,403,{code:'list_scope_unavailable'});
      this.localAuth.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''));
      if(body.itemRevision!==undefined){
        if(!('target' in command)||typeof body.itemRevision!=='number'||!Number.isSafeInteger(body.itemRevision))return json(response,422,{code:'invalid_item_revision'});
        command.revision=body.itemRevision;
      }
      const interactionId=randomUUID();
      try{
        const zone=typeof body.timeZone==='string'?body.timeZone:'';
        const {text,messages}=personalListReply(this.database,context.principalId,command,
          typeof body.requestId==='string'?body.requestId:interactionId,zone,this.listClock());
        response.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store'});
        for(const [event,data] of [['interaction.started',{interactionId,sessionId:context.sessionId,assistantId:body.assistantId}],['message.delta',{interactionId,text}],['message.surface',{interactionId,messages}],['interaction.completed',{interactionId}]]){
          response.write('event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n');
        }
        response.end();
      }catch(error){return json(response,409,{code:'list_operation_failed',message:error instanceof ListCommandError?error.message:'List operation failed.'});}
      return;
    }
    if(this.providers.providers.inference?.status!=='healthy')return json(response,503,{code:'inference_unavailable'});
    delete body.preparedTurnBinding; delete body.preparedVisualContext; delete body.visualSelection; delete body.preparedRelationshipContext; delete body.profileProjection; delete body.runtimeSelfContext; delete body.memory; delete body.world; delete body.preparedWorldContext; delete body.capabilities;
    // Typed text does not establish a negotiated physical/logical endpoint.
    body.endpointId = null;
    let prepared: HostRuntimeInput; try { prepared = this.prepareRuntimeInput(body, context, "inactive", "none", () => this.runtimeAuthorized(request, body.assistantId)); } catch { return json(response, 404, { code: "relationship_not_found", message: "relationship context is unavailable for this authenticated subject" }); }
    if(body.inspect===true || body.fullPromptPreview===true) {
      const adminContext=this.requestContext(request,true);if(!adminContext)return json(response,401,{code:"administration_session_required"});
      if(this.localAuth)this.localAuth.csrf(adminContext as LocalContext,String(request.headers["x-lifestream-csrf"]??""));
      prepared.inspection={fullPromptPreview:body.fullPromptPreview===true};
    }
    body.endpointId = prepared.endpointId ?? null;
    if (prepared.preparedRelationshipContext) body.preparedRelationshipContext = prepared.preparedRelationshipContext;
    const disconnected = new AbortController(); response.once("close", () => { if (!response.writableEnded) disconnected.abort(); });
    const fence = { sessionId:context.sessionId, current: () => prepared.isCurrent(), abort: () => disconnected.abort() }; this.runtimeFences.add(fence);
    const releaseDiscovery=this.admin.discovery.foregroundStarted();
    const initiativeOwner=typeof body.assistantId==="string"?this.admin.initiativeOwner(body.assistantId,typeof body.relationshipId==="string"?body.relationshipId:undefined,context.principalId):undefined;
    const releaseInitiative=this.initiativeHost.foregroundStarted(initiativeOwner?{scope:initiativeOwner.scope,sessionId:context.sessionId}:undefined);
    const inferenceHealth = this.providers.providers.inference;
    try { await streamMessage(response, this.providers.inference, body, context.sessionId, disconnected.signal, { profile: this.config.profile, implementation: inferenceHealth?.implementation ?? "unavailable", model: this.config.inferenceProfile?.servedModelName ?? this.config.providers.inference, revision: this.config.inferenceProfile?.modelRevision ?? inferenceHealth?.revision ?? "workspace", fixture: inferenceHealth?.fixture ?? false }, prepared.runtimeSelfContext, prepared); }
    finally { releaseInitiative(); releaseDiscovery(); this.runtimeFences.delete(fence); }
  }
  private initiativeAudio(sessionId:string):AudioSession|undefined{const targets=[...this.audioSessions].filter(s=>s.belongsTo(sessionId)&&s.outputConnected);return targets.length===1?targets[0]:undefined;}
  private audioLeaseAvailable(sessionId:string):boolean{const lease=this.audioOwnership.currentLease(sessionId);return !lease||!this.audioOwnership.owns(lease);}
  private audioLease(request:IncomingMessage,sessionId:string,endpointId:string,deadlineAt:string,authorized=()=>!!this.requestContext(request,false)){
    const snapshot=readSessionEndpoint(this.database,sessionId),ownedEndpoint=snapshot.endpoint?.endpointId??endpointId;
    if(!authorized()||this.sessionEnded(sessionId)||this.state!=="ready"||snapshot.endpoint&&snapshot.endpoint.endpointId!==endpointId)throw new Error("Audio output scope is unavailable");
    const lease=this.audioOwnership.acquire(sessionId,ownedEndpoint,randomUUID(),deadlineAt);
    return {current:()=>{const next=readSessionEndpoint(this.database,sessionId);return authorized()&&!this.sessionEnded(sessionId)&&this.state==="ready"&&next.revision===snapshot.revision&&next.endpoint?.endpointId===snapshot.endpoint?.endpointId&&this.audioOwnership.owns(lease);},release:()=>{this.audioOwnership.release(lease);}};
  }
  private async handleAudioUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> { const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`); if (url.pathname !== "/api/runtime/v1/audio") { socket.destroy(); return; } if (this.config.authority.authentication !== "fixture" && !this.localAuth) { socket.destroy(); return; } const origin = originFor(request); const queryOrigin = url.searchParams.get("origin"); if (queryOrigin && queryOrigin !== origin) { socket.destroy(); return; } let localContext: LocalContext | undefined; if (this.localAuth) { try { this.assertLocalRequest(request, true); localContext = this.requestContext(request, false) as LocalContext | undefined; } catch { socket.destroy(); return; } if (!localContext) { socket.destroy(); return; } } const sessionId = localContext?.sessionId ?? url.searchParams.get("fixtureSession"); const principalId = localContext?.principalId ?? url.searchParams.get("fixturePrincipal"); if (!sessionId || !principalId || !validUuid(sessionId)||this.sessionEnded(sessionId)) { socket.destroy(); return; } if (!this.providers.stt || !this.providers.inference || !this.providers.tts || this.health.status !== "ready") { socket.destroy(); return; } this.audioServer.handleUpgrade(request, socket, head, (webSocket) => { const session = new AudioSession(webSocket, { stt: this.providers.stt!, inference: this.providers.inference!, tts: this.providers.tts!, prepareSpokenList:(input,interactionId,command)=>{
      const proof=this.verifiedListSpeaker?.({sessionId,endpointId:input.endpointId,audioInputId:input.audioInputId,interactionId});
      if(!localContext||!proof||proof.principalId!==localContext.principalId||!proof.current()||!this.listAllowed(localContext,input.assistantId,input.endpointId))return;
      return ()=>{
        if(!proof.current()||!this.listAllowed(localContext!,input.assistantId,input.endpointId))throw Error('Verified speaker or audience changed.');
        return personalListReply(this.database,localContext!.principalId,command,interactionId,proof.timeZone,this.listClock());
      };
    }, resolveVoice:input=>this.resolveSavedVoice(input.assistantId), acknowledgment:input=>input.assistantId&&input.voiceSettings===undefined?this.acknowledgments.eligible(input.assistantId):null, ...(this.localAuth ? {inputCurrent:(input:{expectedSessionRevision:number;endpointId:string;assistantId?:string})=>{const current=readSessionEndpoint(this.database,sessionId);return this.state==="ready"&&this.runtimeAuthorized(request,input.assistantId)&&current.revision===input.expectedSessionRevision&&current.endpoint?.endpointId===input.endpointId&&current.endpoint.inputModalities.includes("audio");}} : {}), foregroundStarted:input=>{const releaseDiscovery=this.admin.discovery.foregroundStarted(),owner=input.assistantId?this.admin.initiativeOwner(input.assistantId,input.relationshipId,principalId):undefined;const releaseInitiative=this.initiativeHost.foregroundStarted(owner?{scope:owner.scope,sessionId}:undefined);return ()=>{releaseInitiative();releaseDiscovery();};}, outputLease:(endpointId,deadlineAt)=>this.audioLease(request,sessionId,endpointId,deadlineAt,()=>this.localAuth?!!this.requestContext(request,false):this.config.authority.authentication==="fixture"), prepare: (input) => this.prepareRuntimeInput(input, localContext ?? { principalId, sessionId, expiresAt: "2999-01-01T00:00:00.000Z", origin }, "activeForSession", "sessionEndpoint", () => this.localAuth ? this.runtimeAuthorized(request, input.assistantId) : true) }, sessionId); this.audioSessions.add(session);this.initiativeHost.invalidate("endpointUnavailable"); webSocket.on("message", (data) => { if (this.localAuth && !this.requestContext(request, false)) { session.close(); webSocket.close(); return; } void session.message(data.toString()); }); webSocket.once("close", () => { session.close(); this.audioSessions.delete(session);this.initiativeHost.invalidate("endpointUnavailable"); }); }); }
  private async handleTts(request: IncomingMessage, response: ServerResponse): Promise<void> { if (this.health.status !== "ready") return json(response, 503, { code: "server_draining", message: "runtime is not accepting speech" }); const origin = originFor(request); const context = this.requestContext(request, false); if (!context) return json(response, 401, { code: "authentication_required", message: "authentication required" }); if(this.localAuth)this.localAuth.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??'')); const body = asObject(await readBody(request)); if(this.sessionEnded(context.sessionId)||!this.requestContext(request,false))return json(response,409,{code:"session_ended",message:"This conversation is no longer available for speech."}); const speech = typeof body?.text === "string" ? body.text.trim() : ""; if (!speech || speech.length > 4_000) return json(response, 422, { code: "invalid_request", message: "text must be between 1 and 4000 characters" }); let previewAudienceRevision:number|undefined;let previewVoice:ReturnType<SavedVoiceAdministration['definition']>|undefined;
    let voice: VoiceSettings; try {
      if(body?.voiceRef!==undefined){
        if(typeof body.assistantId!=='string'||typeof body.voiceRef!=='string'||body.voiceSettings!==undefined||!this.localAuth||!this.localAuth.canAdminister(context as LocalContext,body.assistantId)||!this.audiencePermits(context))throw new SavedVoiceError('Saved voice preview is unavailable in this scope.',403);
        this.localAuth.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''));previewVoice=this.savedVoices.definition(body.assistantId,body.voiceRef,savedVoiceConfiguration(this.config));voice=parseVoiceSettings(previewVoice.settings);previewAudienceRevision=this.audience?.snapshot(this.audienceIdentity(context)).revision;
      }else voice = parseVoiceSettings(body?.voiceSettings); } catch (error) { return json(response, error instanceof AuthenticationError||error instanceof SavedVoiceError?error.status:422, { code: "invalid_voice_settings", message: error instanceof Error ? error.message : "Invalid voice settings" }); } const health = this.providers.providers.tts; let tts = this.providers.tts; if (!tts || !health || health.status !== "healthy") return json(response, 503, { code: "tts_unavailable", message: health?.reason ?? "TTS provider is unavailable" }); if (voice.description || voice.seed !== 0 || voice.reference) { const controls = await tts.voiceControls(); if ((voice.description || voice.seed !== 0) && !controls.description) return json(response, 422, { code: "voice_design_unsupported", message: "This sidecar supports tone, pace and energy, but not description/seed controls." }); if (voice.reference && !controls.reference) return json(response, 422, { code: "voice_reference_unsupported", message: "Reference cloning is unavailable on this sidecar." }); tts = tts.withVoiceDesign({ description: voice.description, seed: voice.seed, reference: voice.reference }); } const deadlineAt = new Date(Date.now() + 180_000).toISOString(); let lease:ReturnType<LifestreamServer["audioLease"]>;try{lease=this.audioLease(request,context.sessionId,readSessionEndpoint(this.database,context.sessionId).endpoint?.endpointId??randomUUID(),deadlineAt,()=>!!this.requestContext(request,false)&&(!previewVoice||(this.runtimeAuthorized(request,previewVoice.assistantId)&&this.audiencePermits(context)&&previewAudienceRevision===this.audience?.snapshot(this.audienceIdentity(context)).revision&&!!this.savedVoices.repository.get(previewVoice.assistantId,previewVoice.voiceRef)&&previewVoice.providerBinding===savedVoiceConfiguration(this.config))));}catch{return json(response,409,{code:"audio_output_owned",message:"This session already has audio output, or its output scope is unavailable."});} const segmentId=randomUUID(),decisionId=randomUUID(),interactionId=randomUUID(),deadline=new AbortController();
    let playback:ReturnType<PreviewPlayback['begin']>;const fence={sessionId:context.sessionId,current:()=>lease.current(),abort:()=>playback.interrupt()};
    try{playback=this.previewPlayback.begin(interactionId,context,deadlineAt,()=>deadline.abort(),()=>{lease.release();this.runtimeFences.delete(fence);});}catch{lease.release();return json(response,503,{code:'preview_playback_capacity'});}
    this.runtimeFences.add(fence);response.writeHead(200,{'content-type':'application/x-ndjson; charset=utf-8','cache-control':'no-store','x-lifestream-playback-trace':interactionId,'x-lifestream-playback-expires':deadlineAt});response.flushHeaders();const releaseBackground=this.admin.discovery.foregroundStarted(); response.once("close", () => { if (!response.writableEnded) playback.interrupt(); }); try { const ttsRequest = { contractVersion: "2.0.0" as const, text: speech, segmentId, format: { encoding: "pcm_s16le" as const, sampleRateHz: 48_000 as const, channels: 1 as const }, voiceProfile: previewVoice?{voiceRef:previewVoice.voiceRef,revision:previewVoice.revision}:{ voiceRef: "fixture-voice-design", revision: 1 }, decision: { decisionId, revision: 1 }, delivery: { interactionId, segmentId, decisionId, decisionRevision: 1, deliveryMode: voice.deliveryMode, urgency: "normal", pace: voice.pace, energy: voice.energy }, deadlineAt }; const pacer=new PcmPacer(); for await (const event of bufferedStream(synthesizePreview(tts, ttsRequest, deadline.signal),deadline.signal,64,()=>deadline.abort())) { if (response.destroyed) break; if(!lease.current()||previewVoice&&(!this.runtimeAuthorized(request,previewVoice.assistantId)||previewVoice.providerBinding!==savedVoiceConfiguration(this.config))){deadline.abort();throw new Error("Audio lease or saved voice changed");} if(event.kind==="data")await pacer.admit(event.frame.sampleCount,event.frame.format.sampleRateHz,deadline.signal); if(!lease.current()||previewVoice&&(!this.runtimeAuthorized(request,previewVoice.assistantId)||previewVoice.providerBinding!==savedVoiceConfiguration(this.config))){deadline.abort();throw new Error("Audio lease or saved voice changed");} if(event.kind==='data')playback.emittedOutput(event.frame.sampleCount);if(event.kind==='terminal'&&event.outcome==='succeeded')playback.synthesized(); const outgoing=event.kind==='terminal'&&event.outcome==='succeeded'&&previewVoice?{...event,voicePreview:{previewId:this.savedVoices.repository.recordPreview({voiceRef:previewVoice.voiceRef,principalId:context.principalId,sessionId:context.sessionId,providerBinding:previewVoice.providerBinding}),voiceRef:previewVoice.voiceRef,revision:previewVoice.revision}}:event;if(!response.write(`${JSON.stringify(outgoing)}\n`))await once(response,"drain",{signal:deadline.signal}); } } catch { playback.interrupt();if (!response.destroyed) response.write(`${JSON.stringify({ kind: "terminal", sequence: 0, segmentId, outcome: deadline.signal.aborted ? "timedOut" : "failed", outputSamples: 0, frameCount: 0, disposition: deadline.signal.aborted ? "timedOut" : "providerFailure", degradedDimensions: [], mappingRevision: "unknown" })}\n`); } finally { releaseBackground();playback.producerSettled(); if (!response.destroyed) response.end(); } }
  private async handleStt(request: IncomingMessage, response: ServerResponse): Promise<void> { if (this.health.status !== "ready") return json(response, 503, { code: "server_draining", message: "runtime is not accepting speech" }); const origin = originFor(request); const context = this.requestContext(request, false); if (!context) return json(response, 401, { code: "authentication_required", message: "authentication required" }); const body = asObject(await readBody(request)); if(this.sessionEnded(context.sessionId)||!this.requestContext(request,false))return json(response,409,{code:"session_ended",message:"This conversation is no longer available for input."}); const audioInputId = typeof body?.audioInputId === "string" ? body.audioInputId : ""; const frames = Array.isArray(body?.frames) ? body.frames : []; if (!audioInputId || !frames.length || frames.length > 200) return json(response, 422, { code: "invalid_request", message: "audioInputId and 1 to 200 frames are required" }); const health = this.providers.providers.stt; const stt = this.providers.stt; if (!stt || !health || health.status !== "healthy") return json(response, 503, { code: "stt_unavailable", message: health?.reason ?? "STT provider is unavailable" }); response.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" }); const deadlineAt = new Date(Date.now() + 15_000).toISOString(); const deadline = new AbortController(); const timer = setTimeout(() => deadline.abort(), 15_000); response.once("close", () => { if (!response.writableEnded) deadline.abort(); }); const fence={sessionId:context.sessionId,current:()=>!this.sessionEnded(context.sessionId)&&!!this.requestContext(request,false),abort:()=>deadline.abort()};this.runtimeFences.add(fence); const audio = async function* () { for (const frame of frames) yield { type: "frame" as const, audioInputId, frame }; const sampleCount = frames.reduce((total, frame) => total + (typeof frame?.sampleCount === "number" ? frame.sampleCount : 0), 0); yield { type: "end" as const, audioInputId, nextSequence: frames.length, sampleCount }; }; try { for await (const event of stt.transcribe({ deadlineAt, now: () => new Date().toISOString() }, audio(), deadline.signal)) { if (response.destroyed) break; response.write(`${JSON.stringify(event)}\n`); } } catch { if (!response.destroyed) response.write(`${JSON.stringify({ kind: "terminal", sequence: 0, outcome: deadline.signal.aborted ? "timedOut" : "failed", inputSamples: 0 })}\n`); } finally { this.runtimeFences.delete(fence);clearTimeout(timer); if (!response.destroyed) response.end(); } }
  private async serveUi(response: ServerResponse, relativePath: string, contentType: string | undefined): Promise<void> { if(this.audience&&relativePath==='conversation.html'){response.writeHead(302,{location:'/control/#conversation','cache-control':'no-store'});response.end();return;} if (!/^[A-Za-z0-9_.-]+$/.test(relativePath)) return json(response, 404, { code: "not_found", message: "not found" }); try { const asset=await presentationVendor(relativePath)??await voiceAsset(relativePath); if(asset){response.writeHead(200,{"content-type":relativePath.endsWith(".wasm")?"application/wasm":relativePath.endsWith(".js")||relativePath.endsWith(".mjs")?"text/javascript":"application/octet-stream","content-length":asset.length,"cache-control":"no-cache"});response.end(asset);return;} const body = await readFile(resolve(this.controlUiDirectory, relativePath), "utf8"); const type = contentType ?? (relativePath.endsWith(".html") ? "text/html; charset=utf-8" : relativePath.endsWith(".css") ? "text/css; charset=utf-8" : relativePath.endsWith(".js") ? "text/javascript; charset=utf-8" : "application/octet-stream"); return text(response, 200, type, relativePath.endsWith('.html')&&this.audience?body.replace('<html lang="en">','<html lang="en" data-audience-enforced="true" data-audience-protected="true">'):body); } catch { return json(response, 404, { code: "not_found", message: "not found" }); } }
}
export const createLifestreamServer = (options: ServerOptions): LifestreamServer => new LifestreamServer(options);
if (process.argv[1] === fileURLToPath(import.meta.url)) { const requestedProfile = process.env.LIFESTREAM_PROFILE ?? "test"; if (!isProfile(requestedProfile)) throw new Error(`unknown Lifestream profile: ${requestedProfile}`); const app = createLifestreamServer({ config: loadProfile(requestedProfile), port: Number(process.env.PORT ?? 3000) }); await app.start(); process.once("SIGTERM", () => { void app.shutdown().then(() => process.exit(0)); }); process.once("SIGINT", () => { void app.shutdown().then(() => process.exit(0)); }); console.log(`Lifestream server listening on http://${app.host}:${app.address().port}/control/`); }
import {bufferedStream} from "./runtime/buffered-stream.ts";
import {PcmPacer} from "./runtime/pcm-pacer.ts";
import {once} from "node:events";
import {voiceAsset} from "./runtime/voice-assets.ts";
