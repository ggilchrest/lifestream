import {VisualAttribution} from './runtime/visual-attribution.ts';
import {VisualInputHost,type VisualInputOptions} from './runtime/visual-input.ts';
import {handleVisualInput} from './runtime/visual-routes.ts';
import {bindConversationVision,type ConversationVisionConfiguration} from './runtime/conversation-vision-binding.ts';
import {bindSemanticVerifier,semanticProfileIdentity} from './runtime/grounded-semantic-verifier.ts';
import {discoveryErasureAction,type RecoveryIntent} from "./admin/recovery-journal.ts";
import {discoveryScopeDigest,discoveryFindingDigest,DiscoveryStateRepository, type DiscoveryStateContext, type FindingMetadata, type FindingControl, type DiscoveryScope, type SourceReference} from "@lifestream/storage-sqlite";
import { EmailSignalService, EmailSignalError } from './email/service.ts';
import { classifyEmail } from './email/triage.ts';
import { createEmailInference } from './email/local-inference.ts';
import { qualifiedEmailInference, type EmailInferenceSelection } from './email/inference-qualification.ts';
import { SglangInferenceProvider } from '@lifestream/providers-sglang';
import type { EmailSignalOptions } from './email/options.ts';
import {dispatchHeld} from './admin/recovery-hold.ts';
import {workspaceRecord} from '@lifestream/contracts/desktop-workspace';
import { readRestoreQuarantine,restoreQuarantineMarkerPath } from './admin/restore-quarantine.ts';
import {resolveAcknowledgmentPolicy,type AcknowledgmentPolicy,type AcknowledgmentPolicyOptions} from './runtime/turn-acknowledgment.ts';
import {groundedLibraryPorts} from './runtime/grounded-library.ts';
import {MEDIAWIKI_EXTRACTOR_REVISION,MEDIAWIKI_RETAINED_POLICY_REVISION} from './runtime/research-acquisition.ts';
import {composeGroundedResearch,groundedResearchFromEnvironment,type GroundedResearchConfiguration} from './runtime/grounded-composition.ts';
import {createDisabledGroundedResearchPort,createGroundedResearchPort,requiresDisabledPublicEvidence,groundedTopicIdentity,parseResearchHistoricalAt,type GroundedTopic,type GroundedResearchAuthority} from './runtime/grounded-research.ts';
import type {GroundedTurnPort} from './runtime/grounded-turn.ts';
import {type AssistantUiRuntime} from './runtime/assistant-ui-turn.ts';
import {assertPortableComputeConfiguration} from "./runtime/portable-compute-configuration.ts";
import {deviceOperation,DeviceConflict,isReminderOccurrence,type DeviceOperation,type ReminderPush} from './runtime/reminder-device.ts';
import {ReminderDisplays} from './runtime/reminder-displays.ts';
import {ReminderHost,type ReminderHostPorts} from './runtime/reminder-host.ts';
import {rememberListSurface,restoredListSurfaces,lastRetainedList} from './runtime/conversation-list-surfaces.ts';
import {parseNaturalList,naturalListDigest,naturalListReplay,typedListCommand,contextualListRead,explicitListWrite,explicitListBatch,resolveListWriteTarget,nonActionListRequest,ListItemsNotSavedError} from './runtime/natural-list-tool.ts';
import {observeConversation} from './runtime/conversation.ts';
import {listCommand,ListCommandError} from './runtime/personal-lists.ts';
import {personalListReply} from './runtime/list-surface.ts';
import {prepareVerifiedList,type VerifiedListSpeaker} from './runtime/list-speech.ts';
import {ListSurfaceActions,listSurfaceScope} from './runtime/list-surface-actions.ts';
import {HealthImportQueue} from './runtime/health-import-queue.ts';
import {healthProductionBackendOptions} from './runtime/health-production-composition.ts';
import {healthSourceConsentEnvelope} from '@lifestream/contracts/mobile-context-health-source-consent';
import {calendarSourceConsentEnvelope} from '@lifestream/contracts/mobile-context-calendar-source-consent';
import {calendarPolicyEnvelope} from '@lifestream/contracts/mobile-context-calendar-policy-owner';
import {ResearchLibrary,loadExperienceHistoryMigrations,loadObjectAssistanceMigrations,loadVisualAppearanceMigrations,loadConversationDeliveryMigrations,loadCoreMigrations,loadResearchMigrations,loadMessageReactionMigrations,loadDiscoveryMigrations,loadEmailSignalMigrations,loadHealthBasicMigrations,loadHealthConsentMigrations,assertHealthConsentMigrationInventory,loadCalendarBasicMigrations,assertCalendarMigrationInventory} from '@lifestream/storage-sqlite';
import {healthPolicyLimits,healthPolicyDigest} from '@lifestream/contracts/mobile-context-policy-owner';
import {HealthPolicyOwner,healthPolicyContextIdentity,type HealthFiniteConfiguration} from './runtime/mobile-context-policy-owner.ts';
import {healthPolicyOperation,calendarPolicyOperation,calendarSourceConsentOperation,healthSourceConsentOperation} from './runtime/mobile-context-policy-owner-http.ts';
import{MobileContextRepository,type MobileGovernance}from'@lifestream/storage-sqlite';
import{MobileContextService}from'./runtime/mobile-context.ts';
import{mobileSourceGovernance,mobileCalendarSourceGovernance,type CalendarSourcePolicy,type MobileSourcePolicy}from'./runtime/mobile-context-source-safety.ts';
import{mobileContextOperation}from'./runtime/mobile-context-http.ts';
import {capturePersonalPhoneAccess,type PersonalPhoneAccessOptions} from './runtime/personal-phone-access.ts';
import {audit,configuredProviderOriginClassifier} from './runtime/bounded-audit.mjs';
audit.start();
import {AutonomyService} from './runtime/autonomy.ts';
import {inspectAutonomy,administerAutonomy} from './admin/autonomy.ts';
import type {AutonomyScope,AutonomyEvidenceReference} from '@lifestream/contracts';
import {gamePreparationFailure} from './runtime/game-phase-timing.ts';
import {createGameDecisionStartGate} from './runtime/game-decision-start-gate.ts';
import type {TrustedPresentationRuntime} from './admin/presentation-runtime-registry.ts';
import {textGenerationTiming} from './runtime/text-generation-window.ts';
import {captureLoopbackBrowserOrigin,normalizeLoopbackBrowserRequest} from './runtime/loopback-browser-origin.ts';
import {createCtBrowserOwnerRendezvous} from './runtime/ct-browser-owner.ts';
import {admitAuthorityStream,audienceTransportOwner} from './runtime/authority-transport.ts';
import {ReturningBrowserPreferences, returningBrowserInput} from './runtime/returning-browser.ts';
import {selectedMemorySources} from './runtime/memory-source-selection.ts';
import {attachConversationMemoryRecall,captureConversationMemoryRecall,type ConversationMemoryRecallOptions} from './runtime/conversation-memory-context.ts';
import {createPublicGitHubComposition,PUBLIC_GITHUB_CAPABILITY} from './composition/github-public-composition.ts';
import {GitHubPublicEnrollmentService,GitHubPublicTransport} from './knowledge-sources/github-public.ts';
import {GitHubEnrollmentHttp} from './knowledge-sources/github-enrollment-http.ts';
import {githubPublicRepositoryPort} from './integrations/github-public-port.ts';
import {CanonicalIntegration} from './integrations/canonical-integration.ts';
import {ConversationRetentionOwner, HistoryRetentionError, type HistoryRetentionConfiguration} from './runtime/conversation-retention-owner.ts';
import {preflightFirstReactionAdmission,assertFirstReactionAdmissionCurrent} from './admin/reaction-first-admission.ts';
import {ConversationRecoveryJournal} from './admin/conversation-recovery-journal.ts';
import {serveDailyWeb} from './runtime/daily-web.ts';
import {createDailyPresence,handleDailyPresenceHttp,isDailyPresencePath,type DailyPresence,type DailyPresenceOptions} from './composition/daily-presence.ts';
import {UbuntuPresenceHostError} from './runtime/ubuntu-presence-host-factory.ts';
import {closeCanonicalPresenceConfiguration} from './runtime/canonical-presence-owners.ts';
export type InitiativeDestinationSelection={assistantId:string;relationshipId:string;sessionId:string;endpointId:string;sessionRevision:number};
export type InitiativeDestinationPort={select:()=>InitiativeDestinationSelection|null;current:(selection:InitiativeDestinationSelection)=>boolean;signal:AbortSignal;emit:(prefix:string,suffix:()=>string)=>void};
import {ConversationHistoryRepository, ConversationHistoryError, type ConversationHistoryScope} from '@lifestream/storage-sqlite';
import {administrationAttempt,auditAdministration} from './auth/administration-audit.ts';
import {effectiveEnvelope,isUserAdministrationRoute,userAdministration} from './auth/user-context-routes.ts';
import {observeSettingOperation,reserveSettingOperation,reviewSettingOperation} from './admin/setting-operations.ts';
import {DesktopSessions} from './runtime/desktop-session.ts';
import {DesktopHttp,desktopPath} from './runtime/desktop-http.ts';
import type {DesktopCaller,DesktopConfiguration} from './runtime/desktop-host.ts';
import {TextProgress} from './runtime/text-progress.ts';
import {VoiceReaders,voiceGuard,bindConversationTurn,conversationGrant,selectedConversation,selectedHistoryBoundary} from './runtime/conversation-access.ts';
import {deliveryRead, deliveryPin, reserveText, reserveVoice} from './runtime/conversation-delivery.ts';
import {executeConversationHistory, bindDurableConversation} from './runtime/conversation-history.ts';
import {bindFirstExchangeTitle} from './runtime/conversation-title.ts';
import {unifiedDesktopContractPin, admitUnifiedDesktopConsumer} from '@lifestream/contracts/unified-desktop-contracts';
import type {EffectiveSubjectEvent} from '@lifestream/contracts/effective-subject';
import {recoverOwnedC72Termination} from '@lifestream/providers-bizhawk/owned-c72-native';
import {createOrdinaryCtRunOwner} from './runtime/ordinary-ct-runs.ts';
import {createUbuntuGameBackend,ubuntuGameAuthorityRouter} from './runtime/ubuntu-game-backend.ts';
import {createDedicatedCtStore,assertDedicatedCtStore,type DedicatedCtStore} from './runtime/dedicated-ct-store.ts';
import type {CtObservationEvidence} from './runtime/ct-observation-evidence.ts';
import {createCtPrivateRequestCapture,createOrdinaryCtCaptureFactory,assertCtPrivateCaptureJob,type CtPrivateCaptureOptions} from './runtime/ct-private-request-capture.ts';
import {captureCtRequestProvenance,assertCtRequestGenerationCurrent,assertCtRequestProvenance,assertCtRequestProvenanceAfterYield,captureCtDecisionProvenance,type CtRequestProvenance} from './runtime/ct-request-provenance.ts';
import {createUbuntuNativeObservation} from './runtime/ubuntu-native-observation.ts';
import {nativeObservationActor} from './runtime/native-observation-actor.ts';
import {bindGameplayRequest} from './runtime/gameplay-request-binding.ts';
import {approvedGameRuntimeRun} from './runtime/game-host-runtime.ts';
import {GameHostPort,GameHostError,gameHostDiagnosticResponse,type GameHostOptions,type GameHostActor} from './runtime/game-host-port.ts';
import {captureGameRuntimeOptions,productionGameMemory,createAuthenticatedGameRuntime,qualifiedGameInferenceBounds,type GameRuntimeOptions,type AuthenticatedGameRuntime} from './runtime/game-host-runtime.ts';
import {runCheckpointedGamePlanning} from './runtime/game-activity.ts';
import {prepareGameVisionRuntime} from './runtime/game-vision-runtime.ts';
import {captureGameSanityTiming} from '@lifestream/providers-bizhawk';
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
import {telegramControl} from './channels/telegram-private-dialogue.ts';
import type {TelegramBinding} from '@lifestream/storage-sqlite';
import {TelegramPairingRepository,TelegramPairingError} from '@lifestream/storage-sqlite';
import {RoomFollowing} from './runtime/room-following.ts';
import {roomConfiguration,type RoomDeployment} from './runtime/room-location.ts';
import {roomRequest} from './runtime/room-http.ts';
import {AuthenticatedSessionHandoff,HandoffError,type HandoffScope} from './runtime/session-handoff.ts';
import {experienceRetentionSuspended} from './admin/experience-recovery.ts';
import {retainedExperienceSources} from './runtime/experience-inputs.ts';
import {ExperientialLearning} from './runtime/experience.ts';
import {isGameExperienceSource,isVisualExperienceSource,dimensions as experienceDimensions,type ExperienceScope,type ExperiencePolicy,type Source as ExperienceSource} from '@lifestream/contracts/experience';
import {AcknowledgmentCatalogService,AcknowledgmentPlaybackConflict,pcmAmplitudeAcknowledgmentAlignment,type AcknowledgmentAlignment} from './runtime/acknowledgments.ts';
import {acknowledgmentVoice,proposeAcknowledgments,synthesizeAcknowledgment} from './admin/acknowledgments.ts';
import {UrgentAttentionHost,type UrgentAttentionOptions} from './runtime/urgent-attention-host.ts';
import {scheduledQuiet,type UrgentAttentionFacts} from './runtime/urgent-attention.ts';
import {UrgentAttentionRepository} from '@lifestream/storage-sqlite';
import {UrgentAwayRuntime,type UrgentAwayDestination} from './runtime/urgent-away.ts';
import {ChannelPersonalContextRepository,ChannelSubscriptionRepository,ChannelSubscriptionError} from '@lifestream/storage-sqlite';
import {objectRequest} from './runtime/object-http.ts';
import {ObjectAssistanceRuntime} from './runtime/objects.ts';
import {PwceObjectClient,type PwceObjectOptions} from '@lifestream/providers-pwce';
import {isIncidentReview,incidentReviewRequest} from './runtime/incident-review.ts';
import {PwceIncidentClient,PwceConditionClient,type PwceIncidentOptions} from '@lifestream/providers-pwce';
import { AudienceCoordinator, AudienceLeaseError, declaresMixedAudience, type AudienceOptions, type AudienceIdentity, type AudienceLeaseRequest, type PersonalSessionRequest } from './runtime/audience.ts';
import { AutomaticMemory } from "./runtime/automatic-memory.ts";
import { PresentationPackages, PresentationSelection, validMouthSettings, defaultMouthSettings } from "./admin/presentation-packages.ts";
import { presentationVendor } from "./runtime/presentation-vendor.ts";
import { PwceActionJournal } from './authority/pwce-action-journal.ts';
import { createPwceDispatcher } from './config/pwce.ts';
import { PwceActionPreparation } from './authority/pwce-action-preparation.ts';
import { createFixtureCapabilities } from "./composition/fixture-capabilities.ts";
import type {CapabilitySchemaStore} from "@lifestream/runtime/capabilities/schema-artifacts";
import {createContractValidator} from '@lifestream/contracts';
import {InitiativeLab} from './admin/initiative-lab.ts';
import {ConversationHistory,conversationLimits,boundedConversationContext,type ConversationPort} from './runtime/conversation.ts';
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
import {inspectInitiativeOperationReceipt} from "./initiative-operation-receipts.ts";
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
import { defaultVoiceSettings, deliveryModes, parseVoiceSettings, supportedConditioning, synthesisReference, type VoiceSettings } from "./runtime/voice-settings.ts";
import { GameStartRepository, reconcileClosedUndispatchedControllers, retireClosedUnknownControllerHolds, retireClosedPlanningHolds, GameHelpRepository,GameExperienceRepository,loadMigrations, UrgentAwayRepository, AssistantProfileRepository, Database, InitiativeLedgerRepository, MemoryRepository, ProfileBuilderRepository, type ProfileCandidate, type AssistantProfile, type MemoryRecord } from "@lifestream/storage-sqlite";
import { isProfile, loadProfile, redactedDigest } from "./config/loader.ts";
import { createProviderRegistry, providerPriorityBounds, type ProviderInstanceHealth, type ProviderRegistry } from "./composition/providers.ts";
import type { Profile, RuntimeConfig } from "./config/schema.js";
import { unavailableWorldContext } from "@lifestream/runtime/context/world";
import {healthLookupQuestion} from './runtime/health-answer-read.ts';
import { streamMessage, type HostRuntimeInput, type HostCurrentnessDiagnostic, type CurrentnessPredicate, type CurrentnessComponent, type CurrentnessRuntimeField, type CurrentnessVersionField } from "./runtime/inference.ts";
import { relationshipControlDefaults, relationshipControlInventory, compileRelationshipContext, type CompiledRelationshipContext, type RelationshipContextRecord } from "@lifestream/runtime/context";
import { ContextCache } from "@lifestream/runtime/context/cache";
import { buildCanonicalPrompt, createPreparedTurnBinding, type RuntimeSelfContext, type AssistantPersonaProjection } from "@lifestream/runtime/inference/prompt";
import { endpointRoute, readSessionEndpoint, reviseSessionEndpoint, projectShellPreferenceScope, selectSessionConversation } from "./runtime/session-context.ts";

import {unavailableVisualSelection} from '@lifestream/runtime/perception/observation';

import { inspectSessionDefinition, reviewSessionDefinition, SessionDefinitionError } from "./runtime/session-definition.ts";
import {inspectEndpointConfiguration} from "./runtime/endpoint-configuration.ts";
import { AudioSession, type VoicePreparation } from "./runtime/audio.ts";
import {savedVoiceRequest} from './runtime/saved-voice-requests.ts';
import {SavedVoiceAdministration,SavedVoiceError,savedVoiceConfiguration,savedVoicePreviewConfiguration} from './admin/saved-voices.ts';
import {VoiceReferenceLibrary} from './admin/voice-reference-library.ts';
import {PreviewPlayback} from './runtime/preview-playback.ts';
import { synthesizePreview } from "./runtime/preview-speech.ts";
import { RelationalInitiativeCoordinator } from "@lifestream/runtime/initiative/coordinator";

import { LocalAuthentication, AuthenticationError, sessionDeadline, invalidateCanonicalSessionCustody, canonicalAuthSessionCustody, closeCanonicalAuthSessionCustody, type LocalAuthOptions, type LocalContext, type LocalSession, type ProposedOperation } from "./auth/local-auth.ts";
import { SecurityAdministration } from "./admin/security-administration.ts";
import { CanonicalCapabilityDispatch } from "./authority/canonical-dispatch.ts";
import { CanonicalCapabilityPreparation, type CanonicalCapabilityComposition } from "./authority/capability-preparation.ts";
import { CanonicalAuthorityApi, canonicalAuthorityFailure, readCanonicalAuthorityBody, type CanonicalAuthorityHost } from "./authority/canonical-api.ts";
import type { CapabilityProvider } from "@lifestream/runtime/capabilities/ports";
import { ProfileBuilderAdmin } from "./admin/profile-builder.ts";
import { administrationCapabilities } from "./admin/personalization-capabilities.ts";

export type HealthState = "starting" | "ready" | "degraded" | "draining" | "stopped";
export type UrgentAwayHostOptions={destinations:Array<UrgentAwayDestination&{authentication:()=>LocalContext|undefined}>;source?:Pick<PwceConditionClient,'snapshot'|'changes'|'acknowledge'>;pollIntervalMs?:number};
export type TelegramHostOptions={localAlerts?:Omit<TelegramAlertComposition,'authority'>;alerts?:TelegramAlertComposition;botId:string;token:()=>string|undefined;enabled:()=>boolean;transport?:Pick<TelegramBotApi,'verify'|'updates'|'send'>};
import {gameMemoryContextRecord,type GameMemoryHostOptions} from './runtime/game-memory.ts';
import {retainGameHelpAdvice,type GameHelpAdviceInput} from './runtime/game-advice.ts';
import {projectGameEpisode} from '@lifestream/runtime/activity/memory';
import {gameEpisodeDigest,gameEpisodeSnapshot} from '@lifestream/contracts/game-memory';
import type {GameExperienceEpisode} from '@lifestream/contracts/game-activity';
export type {VerifiedListSpeaker} from './runtime/list-speech.ts';
export type GroundedTurnScope = Readonly<{principalId:string;sessionId:string;assistantId:string;relationshipId?:string}>;
/** Host-owned synthetic reference catalog; not a client input or execution grant. */
export type DiscoveryReviewFixture = {scope:DiscoveryScope;retainUntil:number;references:readonly string[];sources:readonly SourceReference[];findingIds:readonly string[];correctionRefs:readonly string[]};
export type ServerOptions = { roomFollowing?:RoomDeployment; objectAssistance?:PwceObjectOptions; objectAssistanceSchemaPlan?:'object-assistance/1'; experienceHistorySchemaPlan?:'experience-history/1'; speechTiming?:import('@lifestream/runtime/voice/segment-timing').TimingAdapter; desktop?:DesktopConfiguration; conversationDeliverySchemaPlan?:'conversation-delivery/1'; visualAppearanceSchemaPlan?:'visual-appearance/1'; emailSignal?:EmailSignalOptions; discoveryReviewFixtures?:()=>readonly DiscoveryReviewFixture[]; discoverySchemaPlan?:'assistant-discovery-combined/1'; messageReactionSchemaPlan?:'message-reactions/1'|'message-reactions-combined/1'; groundedResearch?:GroundedResearchConfiguration; groundedTurn?:(scope:GroundedTurnScope)=>GroundedTurnPort|undefined; assistantUiMode?:'enabled'|'disabled'; assistantUiRuntime?:AssistantUiRuntime; personalLists?:boolean; verifiedListSpeaker?:VerifiedListSpeaker; reminderHost?:ReminderHostPorts; reminderDisplays?:ReminderDisplays;  healthSchemaPlan?:'health-basic/1';mobileSchemaPlan?:'health-consent/1'|'calendar-basic/1'|'calendar-policy/1'|'calendar-consent/1';mobileContext?:{schemaPlan?:'health-basic/1'|'health-consent/1'|'calendar-basic/1'|'calendar-policy/1'|'calendar-consent/1';healthProduction?:{environmentId:string;destinationId:string;finite?:HealthFiniteConfiguration};calendarProduction?:{environmentId:string;destinationId:string;finite?:HealthFiniteConfiguration};calendarPolicyOwner?:{finite?:HealthFiniteConfiguration};policyOwner?:{finite?:HealthFiniteConfiguration};maximumRecordsPerHuman:number;maximumControlOperationsPerHuman?:number;createCalendarGovernance?:(database:Database,authentication:LocalAuthentication)=>CalendarSourcePolicy|null;sourceSafetyInitialization?:'requireExisting'|'initializeEmpty';createGovernance?:(database:Database,authentication:LocalAuthentication)=>MobileSourcePolicy}; personalPhoneAccess?:PersonalPhoneAccessOptions; loopbackBrowserOrigin?:string; ubuntuPresence?:DailyPresenceOptions; initiativeDestination?:InitiativeDestinationPort; ubuntuNativeObservation?:unknown; ubuntuGame?:any; conversationMemoryRecall?:ConversationMemoryRecallOptions; githubPublic?:{enabled:true;transport?:typeof fetch;now?:()=>number}; historyRetention?: HistoryRetentionConfiguration; historyStateRoot?: string; gameRuntime?:GameRuntimeOptions; gameHost?:GameHostOptions; gameMemory?:GameMemoryHostOptions; telegram?:TelegramHostOptions; urgentAway?:UrgentAwayHostOptions; urgentConditions?:UrgentAttentionOptions; sessionEnvironmentId?:string; experienceTestClock?:()=>number; visualInput?:VisualInputOptions; conversationVision?:ConversationVisionConfiguration; acknowledgmentPolicy?:AcknowledgmentPolicyOptions; acknowledgmentAlignment?:()=>AcknowledgmentAlignment|undefined; acknowledgmentRequiresSync?:()=>boolean; incidentReview?:PwceIncidentOptions; audiencePrivacy?: AudienceOptions; presentationPackages?: { directory: string; ownerPrincipalId?: string; catalogOnly?: boolean; trustedRuntime?:TrustedPresentationRuntime }; pwceActionJournal?: { create?: boolean }; initiativeSimulation?:InitiativeSimulation; config: RuntimeConfig; host?: string; port?: number; shutdownDeadlineMs?: number; controlUiDirectory?: string; profileLoader?: (profile: Profile) => RuntimeConfig; localAuth?: LocalAuthOptions; capabilityProvider?: CapabilityProvider; capabilitySchemas?:CapabilitySchemaStore; capabilityProviderIdentity?: string; canonicalAuthority?: CanonicalAuthorityHost; canonicalCapabilities?: CanonicalCapabilityComposition | null };
type Json = Record<string, unknown>;
type AuthContext = { principalId: string; sessionId: string; expiresAt: string|null; origin: string };
const validUuid = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value);
const initiativeReceiptPath=(path:string):boolean=>/^\/api\/admin\/v1\/assistants\/[^/]+\/relationships\/[^/]+\/initiative\/operation-receipts\/v1$/u.test(path);
const attentionReceiptPath=(path:string):boolean=>/^\/api\/admin\/v1\/assistants\/[^/]+\/relationships\/[^/]+\/initiative\/attention-receipts\/v1$/u.test(path);
const extensionReadOnly = (path: string, body: unknown): boolean => /\/relationships\/[^/]+\/(?:initiative|understanding)\/v1$/u.test(path) && ["inspect", "preview", ...(path.endsWith("/initiative/v1")?["compare"]:[])].includes(String((body as {operation?: unknown} | null)?.operation));
const approvalResponseTargets = new WeakMap<ServerResponse,string>();
const gameResponseTargets = new WeakMap<ServerResponse,string>();
const gameResponseTiming = new WeakMap<ServerResponse,{requestId:string;started:number}>();
/** Explicit startup-only policy. Programmatic fields override valid env
 * fields; neither changes saved voice or catalog settings. */
export function serverAcknowledgmentPolicy(options?:AcknowledgmentPolicyOptions,env:NodeJS.ProcessEnv=process.env):AcknowledgmentPolicy{
  const mode=env.LIFESTREAM_ACKNOWLEDGMENT_MODE,rawDelay=env.LIFESTREAM_LOOKUP_ACKNOWLEDGMENT_DELAY_MS;
  if(mode!==undefined&&mode!=='generic'&&mode!=='lookup-only'||rawDelay!==undefined&&!/^\d{3}$/.test(rawDelay))throw Error('acknowledgment_policy_configuration_invalid');
  const selected:AcknowledgmentPolicyOptions={...(mode===undefined?{}:{mode:mode as 'generic'|'lookup-only'}),...(rawDelay===undefined?{}:{lookupThresholdMs:Number(rawDelay)})};
  resolveAcknowledgmentPolicy(selected);
  resolveAcknowledgmentPolicy(options);
  return resolveAcknowledgmentPolicy({...selected,...options});
}
const json = (response: ServerResponse, status: number, body: Json) => {
  const permissionRequestId=approvalResponseTargets.get(response);
  if(permissionRequestId){
    approvalResponseTargets.delete(response);
    const code=(body as any)?.error?.code??(body as any)?.code;
    try{console.info(JSON.stringify({event:'authority_approval_response',permissionRequestId,httpStatus:status,errorCode:status<400?null:typeof code==='string'&&/^[a-z][a-z0-9_]{0,95}$/.test(code)?code:'request_failed'}));}catch{}
  }
  const gameOperation=gameResponseTargets.get(response);
  if(gameOperation){
    gameResponseTargets.delete(response);
    const code=(body as any)?.error?.code??(body as any)?.code;
    const timing=gameResponseTiming.get(response);gameResponseTiming.delete(response);
    if(gameOperation!=='status'||status>=400)try{console.info(JSON.stringify({event:'game_session_response',operation:gameOperation,httpStatus:status,...(timing?{requestId:timing.requestId,elapsedMs:Math.max(0,Math.round(performance.now()-timing.started))}:{}),errorCode:status<400?null:typeof code==='string'&&/^[a-z][a-z0-9_]{0,95}$/.test(code)?code:'request_failed',...(gameOperation==='native-approve'&&status===200&&['required','pending','approved','consumed','contextRequired'].includes((body as any).nativeApproval?.state)?{nativeApprovalState:(body as any).nativeApproval.state}:{}),...(gameOperation==='native-frame-review'&&status===200?{imageReturned:typeof (body as any).pngBase64==='string'&&(body as any).pngBase64.length>0}: {})}));}catch{}
  }
  const payload = JSON.stringify(body); response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "content-length": Buffer.byteLength(payload) }); response.end(payload);
};
const text = (response: ServerResponse, status: number, contentType: string, body: string) => { response.writeHead(status, { "content-type": contentType, "cache-control": "no-store", "content-length": Buffer.byteLength(body) }); response.end(body); };
const originFor = (request: IncomingMessage): string => { const origin = request.headers.origin; return typeof origin === "string" && origin.length > 0 ? origin : `http://${request.headers.host ?? "localhost"}`; };
const fixtureContext = (request: IncomingMessage, origin: string): AuthContext | undefined => { const session = request.headers["x-lifestream-fixture-session"]; const principal = request.headers["x-lifestream-fixture-principal"]; if (typeof session !== "string" || !session || typeof principal !== "string" || !principal) return undefined; return { principalId: principal, sessionId: session, expiresAt: "2999-01-01T00:00:00.000Z", origin }; };
const authorityApi = (method: string, path: string, context: AuthContext | undefined, requestOrigin: string, body: unknown): Json & { status: number } => { const mutation = new Set(["POST", "PUT", "PATCH", "DELETE"]); if (!context || sessionDeadline(context.expiresAt) <= Date.now()) return { status: 401, code: "authentication_required", message: "authentication required" }; if (context.origin !== requestOrigin) return { status: 403, code: "origin_rejected", message: "origin rejected" }; if (mutation.has(method) && (!body || typeof body !== "object")) return { status: 422, code: "invalid_request", message: "invalid request" }; if (!path.startsWith("/api/authority/v1/")) return { status: 404, code: "not_found", message: "not found" }; if (path.includes("/dispatch") || path === "/api/authority/v1/grants") return { status: method === "GET" ? 200 : 405, code: method === "GET" ? "ok" : "method_not_allowed", message: method === "GET" ? "ok" : "method not allowed" }; if (method === "GET") return { status: 200, code: "ok", message: "ok" }; return { status: 202, code: "accepted", message: `request accepted for ${context.principalId}` }; };
const requestPath = (request: IncomingMessage): string => new URL(request.url ?? "/", "http://lifestream.invalid").pathname;
// 30 seconds of 16 kHz mono PCM expands to 1.28 MB in base64 plus frame metadata.
const readBody = async (request: IncomingMessage,maximumBytes=2_097_152): Promise<unknown> => { const chunks: Buffer[] = []; let bytes = 0; for await (const chunk of request) { const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); bytes += buffer.length; if (bytes > maximumBytes) { request.destroy(); return undefined; } chunks.push(buffer); } if (!chunks.length) return {}; try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); } catch { return undefined; } };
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
const profileSettings = ["displayName","corePersona","adaptivePersonaPolicy","voiceProfile","embodimentProfile","presentationProfile","providerProfile"] as const;
const profileDiff = (before: AssistantProfile | null, after: AssistantProfile): string[] =>
  profileSettings.filter(key => !before || !isDeepStrictEqual(before[key], after[key]));

// A reviewed file is an overlay on one revision. Identity, authority, history
// and installed provider bindings can only come from their current local owner.
function importedDefinition(raw: Record<string,unknown>, latest: AssistantProfile): Record<string,unknown> {
  const profile=asObject(raw.profile);
  const allowed=["schemaVersion","dataScope","assistantId","profile","expectedRevision","expectedActiveRevision"];
  if(Object.keys(raw).some(key=>!allowed.includes(key)) || !profile ||
    (profile.assistantId!==undefined && profile.assistantId!==latest.assistantId) ||
    (profile.schemaVersion!==undefined && profile.schemaVersion!=="2.0.0") ||
    !profileSettings.some(key=>Object.hasOwn(profile,key)))
    throw Error("Choose a profile definition for the selected Assistant.");
  assertSafeImportData(profile);
  // An export can include local rollback history. Never import that history.
  const {rollbackOf:_,...untrusted}=profile;
  const input=validateAdminDraft(untrusted);
  for(const key of ["voiceProfile","embodimentProfile","presentationProfile","providerProfile"] as const) {
    if (Object.hasOwn(input,key) && !isDeepStrictEqual(input[key],latest[key]))
      throw Error("Review voice, appearance and provider bindings separately on this host.");
  }
  const dimensions=asObject(input.adaptivePersonaPolicy)?.dimensions;
  if(Array.isArray(dimensions)){
    const keys=new Set<string>();
    const fields=["key","valueType","minimum","maximum","baseline","maxDeltaPerDreamingRun","maxDeltaPer30Days",
      "minimumIndependentEvidence","confidenceThreshold","reviewAfterDays","sensitive","activation"];
    for(const dimension of dimensions){
      const d=asObject(dimension)!;
      if(Object.keys(d).some(key=>!fields.includes(key)) || keys.has(String(d.key)) ||
        (d.baseline!==undefined && (typeof d.baseline!=="number" || !Number.isFinite(d.baseline) ||
          d.baseline<Number(d.minimum) || d.baseline>Number(d.maximum))) ||
        (d.reviewAfterDays!==undefined && (!Number.isSafeInteger(d.reviewAfterDays) || Number(d.reviewAfterDays)<1)))
        throw Error("Review the learning dimensions and remove duplicates or unsupported fields.");
      keys.add(String(d.key));
    }
  }
  const definition:Record<string,unknown>={};
  for(const key of profileSettings)definition[key]=Object.hasOwn(input,key)?input[key]:latest[key];
  definition.corePersona={...asObject(latest.corePersona),...asObject(input.corePersona)};
  return definition;
}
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
  constructor(profiles: AssistantProfileRepository, memories: MemoryRepository, database: Database, labRuntime: () => LabRuntime, recoveryDirectory?:string, private readonly selectedDiscoveryPreference=false, private readonly discoveryReviewFixtures?:()=>readonly DiscoveryReviewFixture[]) { this.labRuntime=labRuntime; this.profiles = profiles; this.memories = memories; this.database = database; this.userProfiles = new UserProfileAdministration(database); this.profileBuilder = new ProfileBuilderAdmin(new ProfileBuilderRepository(database),(userId,relationshipId,value,digest)=>!this.recovery.journal.forbidden(userId,relationshipId,value,digest),{autoRecover:true,current:job=>{const relationship=this.relationships.get(job.relationshipId);return !!relationship&&relationship.assistantId===job.assistantId&&relationship.userId===job.userId&&relationship.status==="active";}}); this.database.exec("CREATE TABLE IF NOT EXISTS assistant_relationships (relationship_id TEXT PRIMARY KEY, assistant_id TEXT NOT NULL, user_id TEXT NOT NULL, payload_json TEXT NOT NULL)"); this.database.exec("CREATE TABLE IF NOT EXISTS assistant_relationship_configurations (configuration_id TEXT PRIMARY KEY, relationship_id TEXT NOT NULL, payload_json TEXT NOT NULL)"); this.database.exec("CREATE TABLE IF NOT EXISTS assistant_relationship_idempotency (idempotency_key TEXT PRIMARY KEY, relationship_id TEXT NOT NULL, operation TEXT NOT NULL, response_json TEXT NOT NULL)"); for (const row of this.database.connection.prepare("SELECT payload_json AS payloadJson FROM assistant_relationships").all() as { payloadJson: string }[]) { const stored = JSON.parse(row.payloadJson) as RelationshipView; const relationship = { ...stored, feedback: stored.feedback ?? [], insights: stored.insights ?? [] }; if(relationship.lab?.status==="running"){relationship.lab.status="partial";relationship.lab.activePhase??=relationship.lab.comparison?.status==="completed"?"heldOut":"comparison";relationship.lab.revision++;relationship.lab.failure="Restart interrupted Lab; waiting for an idle worker to resume the pinned experiment";this.persistRelationship(relationship);} this.relationships.set(relationship.relationshipId, relationship); } for (const row of this.database.connection.prepare("SELECT payload_json AS payloadJson FROM assistant_relationship_configurations").all() as { payloadJson: string }[]) { const configuration = JSON.parse(row.payloadJson) as RelationshipConfiguration; this.relationshipConfigurations.set(configuration.configurationId, configuration); } this.recovery=new RelationshipRecovery(database,memories,recoveryDirectory);this.recovery.recover();this.reloadRecovery();setImmediate(()=>{this.recoverQueuedInsights();this.recoverPartialLabs();});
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
  handleUserProfile(method: string, operation: string | undefined, actor: string, body: Record<string, unknown>, canUse: (id: string) => boolean,assertedBy=actor): AdminResult { if(this.recovery.journal.currency!=="current"||[...this.relationships.values()].some(r=>r.userId===actor&&this.recoveryPending(r)))return {status:503,body:{code:"recovery_currency_unknown"}};
    if(method!=="GET"&&Array.isArray(body.declarations)&&body.declarations.some(d=>{const value=asObject(d)?.value;return [...this.relationships.values()].some(r=>r.userId===actor&&value!==undefined&&this.recovery.journal.forbidden(actor,r.relationshipId,String(value)));}))return {status:409,body:{code:"revoked_profile_payload"}};
    if(method==="POST"&&operation==="revoke"){
      const profile=this.userProfiles.active(actor);if(!profile||profile.profileId!==body.profileId||profile.revision!==body.expectedRevision||body.expectedActiveRevision!==profile.revision)return {status:409,body:{code:"user_profile_scope_or_revision"}};
      const relationship=[...this.relationships.values()].find(r=>r.userId===actor&&profile.assistantScopes.some(scope=>scope.assistantId===r.assistantId))??{relationshipId:`user-profile:${actor}`,assistantId:profile.assistantScopes[0]?.assistantId??`user-profile:${actor}`,userId:actor,revision:0,status:"active" as const,candidates:[]};
      const result=this.privacy(relationship,{action:"revoke-processing",expectedRevision:relationship.revision,idempotencyKey:`user-profile-revoke:${profile.profileId}:${profile.revision}`,targets:[{kind:"userProfile",id:profile.profileId,revision:profile.revision}]});if(result.status!==200)return result;return {status:200,body:{profiles:this.userProfiles.list(actor),activeStateChanged:true,receipt:result.body.receipt}};
    }
    const result = this.userProfiles.handle(method, operation, actor, body, canUse,assertedBy); if (method !== "GET" && result.status < 400) this.preparedCache.invalidateDependencies([`user-profile:${actor}`]); return result; }
  calendarGovernance(initialization:'requireExisting'|'initializeEmpty',maximumRecords:number,policy:CalendarSourcePolicy|null,ownerOptions?:{finite?:HealthFiniteConfiguration},production?:(import('./runtime/mobile-context-policy-owner.ts').CalendarProductionAuthority&{finite?:HealthFiniteConfiguration})){this.recovery.journal.enableSources(initialization);if(production){if(policy||ownerOptions)throw Error('calendar_production_original_owner_only');this.calendarPolicyOwner=new HealthPolicyOwner(this.database,this.recovery.journal,maximumRecords,production.finite,Date.now,'calendar',production);policy=this.calendarPolicyOwner.productionCalendarGovernance();}if(ownerOptions&&policy){this.calendarPolicyOwner=new HealthPolicyOwner(this.database,this.recovery.journal,maximumRecords,ownerOptions.finite,Date.now,'calendar');policy=this.calendarPolicyOwner.calendarGovernance(policy);}return mobileCalendarSourceGovernance(this.recovery.journal,this.database,maximumRecords,policy);}
  healthPolicyOwner:HealthPolicyOwner|undefined;
  calendarPolicyOwner:HealthPolicyOwner|undefined;
  get importJournal(){return this.recovery.journal;}
  mobileGovernance(initialization:'requireExisting'|'initializeEmpty',maximumRecords:number,policy:MobileSourcePolicy|null,ownerOptions?:{finite?:HealthFiniteConfiguration},production?:(import('./runtime/mobile-context-policy-owner.ts').HealthProductionAuthority&{finite?:HealthFiniteConfiguration})){this.recovery.journal.enableSources(initialization);if(production){if(policy||ownerOptions)throw Error('health_production_original_owner_only');this.healthPolicyOwner=new HealthPolicyOwner(this.database,this.recovery.journal,maximumRecords,production.finite,Date.now,'health',production);policy=this.healthPolicyOwner.productionHealthGovernance();}if(ownerOptions&&policy){this.healthPolicyOwner=new HealthPolicyOwner(this.database,this.recovery.journal,maximumRecords,ownerOptions.finite);policy=this.healthPolicyOwner.governance(policy);}return mobileSourceGovernance(this.recovery.journal,this.database,maximumRecords,policy);}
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
  objectMeaningAllowed(assistantId:string,relationshipId:string,actor:string,content?:string,memoryId?:string){
    return this.automaticMemoryAllowed(assistantId,relationshipId,actor,content)&&
      (!memoryId||!this.recovery.denied(actor,relationshipId,memoryId,'personalization'));
  }
  automaticMemoryAllowed(assistantId:string,relationshipId:string,actor:string,content?:string):boolean{const r=this.resolveRelationship(assistantId,relationshipId,actor);return !!r&&r.status==='active'&&!r.collectionStopped&&!this.recoveryPending(r)&&this.recovery.journal.currency==='current'&&(!content||!this.recovery.journal.forbidden(actor,relationshipId,content));}
  researchAuthority(binding:GroundedTurnScope,topic:GroundedTopic,config:GroundedResearchConfiguration):GroundedResearchAuthority|null{
    const relationship=this.resolveRelationship(binding.assistantId,binding.relationshipId,binding.principalId);
    if(!relationship?.deploymentId||relationship.status!=='active'||relationship.collectionStopped||this.recoveryPending(relationship)||this.recovery.journal.currency!=='current')return null;
    const active=[...this.relationshipConfigurations.values()].find(c=>c.relationshipId===relationship.relationshipId&&c.status==='active'&&!c.quarantined);
    const settings=active?.extensions?.understanding;
    if(!active||!settings||settings.enabled!==true||this.extensionActivationDenial(active,relationship)!==undefined)return null;
    const policyRefs=settings.policyRefs as string[],approvedTopics=settings.approvedTopicRefs as string[],excludedTopics=settings.excludedTopicRefs as string[],excludedSources=settings.excludedSourceRefs as string[];
    if(!policyRefs?.includes(config.rights.policyRef)||excludedTopics?.includes(topic.topicRef)||this.recovery.journal.forbidden(binding.principalId,relationship.relationshipId,topic.topicRef))return null;
    const scope={assistantId:binding.assistantId,userId:binding.principalId,relationshipId:relationship.relationshipId,deploymentId:relationship.deploymentId};
    const scopeKey=understandingDigest([scope.assistantId,scope.userId,scope.relationshipId,scope.deploymentId]);
    const catalog=config.topics.find(t=>t.topicRef===topic.topicRef&&t.edition===topic.edition&&t.jurisdiction===topic.jurisdiction);
    const policyBasis=[active.configurationId,active.revision,settings,config.allowedOrigins,config.rights,catalog??null];
    const policyRevision=understandingDigest([...policyBasis,MEDIAWIKI_EXTRACTOR_REVISION]);
    // Separate derived-lineage records from older readers by binding the
    // retained policy revision. Existing explicit exact fixture rights keep their prior semantics.
    const retainedPolicyRevision=understandingDigest([...policyBasis,MEDIAWIKI_RETAINED_POLICY_REVISION,...(config.rights.render==='exactFixture'?[]:['independent-semantic-lineage-v1',semanticProfileIdentity(config.semanticVerifier?.profile)??'unavailable'])]);
    const denials=this.recovery.journal.snapshot().intents.filter(i=>i.actor===scope.userId&&i.assistantId===scope.assistantId&&i.relationshipId===scope.relationshipId&&i.researchExclusion?.deploymentId===scope.deploymentId).map(i=>i.researchExclusion!);
    // The tagged receipt is checked from the immutable recovery journal,
    // not inferred from surviving rows after rollback or replay.
    if(denials.some(d=>!ResearchLibrary.exclusionReceiptValid(scope,d))||config.library&&!this.discovery.repository.research.scopeLineageCurrent(scope))return null;
    const denied=(kind:'topic'|'source'|'claim',id:string)=>denials.some(d=>d.kind===kind&&d.id===id);
    const digestDenials=new Set(denials.flatMap(d=>d.identityDigests??[]));
    const rejected=(digests:readonly string[])=>digests.some(id=>digestDenials.has(id));
    const unresolvedDenial=denials.some(d=>(d.kind==='claim'||d.kind==='source')&&!d.identityDigests?.length);
    if((['premise','full'] as const).some(boundary=>denied('topic',groundedTopicIdentity(topic,boundary))))return null;
    const boundary=this.contextBoundary(binding.assistantId,relationship.relationshipId,binding.principalId),epoch=this.recovery.researchEpoch(relationship.relationshipId);
    const current=()=>!this.closed&&this.recovery.journal.currency==='current'&&this.recovery.researchEpoch(relationship.relationshipId)===epoch&&this.contextBoundary(binding.assistantId,relationship.relationshipId,binding.principalId)===boundary;
    const mode=settings.researchMode;
    if(mode!=='off'&&mode!=='providedOnly'&&mode!=='approvedTopics')return null;
    const libraryContext=config.library&&catalog?{scope,policyRevision:retainedPolicyRevision,recoveryEpoch:epoch,allowRead:catalog.allowSaved===true&&(config.rights.render==='exactFixture'||config.semanticVerifier?.current()===true),allowSave:catalog.allowSaved===true&&catalog.allowSave===true&&(config.rights.render==='exactFixture'||config.semanticVerifier?.current()===true),fixedEdition:catalog.fixedEdition===true,requireSourceLineage:config.rights.render!=='exactFixture',allowSpoiler:(value:string)=>value==='none'||value==='premise'||value==='full'&&settings.spoilerPolicy==='allow',current:()=>current()&&(config.rights.render==='exactFixture'||config.semanticVerifier?.current()===true)}:undefined;
    return {scopeKey,policyRevision,mode:mode==='approvedTopics'&&unresolvedDenial?'providedOnly':mode,approvedTopics,spoilerBoundary:settings.spoilerPolicy==='allow'?'full':'premise',current,...(libraryContext?{libraryContext}:{}),
      sourceLineage:(edition,quote)=>{const digests=ResearchLibrary.statementIdentityDigests(scope,edition,quote);return digests.length<=64?{version:1,digests}:undefined;},
      claimAdmits:clause=>current()&&(config.rights.render==='exactFixture'||clause.sourceLineage?.version===1&&clause.sourceLineage.digests.length>0)&&!denied('claim',clause.id)&&!rejected([...(clause.sourceLineage?.digests??[]),...ResearchLibrary.statementIdentityDigests(scope,topic.edition,clause.text),...(clause.fact?ResearchLibrary.claimIdentityDigests(scope,{subject:clause.fact.subject,predicate:clause.fact.predicate,value:clause.fact.value,...(clause.fact.unit===undefined?{}:{unit:clause.fact.unit}),edition:topic.edition,effectiveFrom:clause.fact.effectiveFrom??null,effectiveUntil:clause.fact.effectiveUntil??null,statement:clause.text}):[])])&&(!!clause.fact||!denials.some(d=>d.kind==='claim')),
      savedAdmits:source=>current()&&!rejected(ResearchLibrary.sourceIdentityDigests(scope,source))&&source.rightsPolicy===config.rights.policyRef&&!denied('source',source.sourceId)&&!denied('source',source.revisionId)&&![source.sourceId,source.revisionId,source.url,source.canonicalUrl,source.locator].some(ref=>ref!==undefined&&(excludedSources?.includes(ref)||this.recovery.journal.forbidden(binding.principalId,relationship.relationshipId,ref))),
      admits:passage=>current()&&!rejected(ResearchLibrary.sourceIdentityDigests(scope,{url:passage.revisionUrl??passage.canonicalUrl,canonicalUrl:passage.canonicalUrl,edition:passage.edition,language:'en',family:passage.sourceFamily,digest:passage.digest}))&&passage.rights.policyRef===config.rights.policyRef&&!denied('source',understandingDigest(passage.sourceId))&&!denied('source',understandingDigest([passage.sourceRevisionId,passage.locator,passage.digest]))&&![passage.sourceId,passage.sourceRevisionId,passage.canonicalUrl].some(ref=>excludedSources?.includes(ref)||this.recovery.journal.forbidden(binding.principalId,relationship.relationshipId,ref))};
  }
  researchWiki(binding:GroundedTurnScope,config:GroundedResearchConfiguration,topicId?:string,query?:string,historicalAt?:number){
    const views=[],library=this.discovery.repository.research;
    const status=historicalAt===undefined?'current':'historical';
    for(const topic of config.topics.slice(0,128)){
      const authority=this.researchAuthority(binding,topic,config),context=authority?.libraryContext;
      if(!authority||!context?.allowRead||authority.mode==='off')continue;
      try{
        // The current FTS projection is scope/policy/freshness fenced. Explicit
        // historical selection instead reads retained, authorized revisions.
        const hits=query&&historicalAt===undefined?new Set(library.search(context,query).filter(hit=>library.isCurrent(context,hit.token)).map(hit=>hit.topic.topicId)):undefined;
        for(const boundary of authority.spoilerBoundary==='full'?(['full','premise'] as const):(['premise'] as const)){
          const id=groundedTopicIdentity(topic,boundary);
          if(topicId&&id!==topicId||hits&&!hits.has(id))continue;
          const view=library.read(context,id,historicalAt===undefined?{}:{historicalAt});
          if(!view||!authority.current()||!library.isCurrent(context,view.token))continue;
          const claims=view.claims.filter(claim=>claim.sources.every(source=>authority.savedAdmits?.(source))&&(!authority.claimAdmits||authority.claimAdmits({id:claim.revisionId,text:claim.statement,...(claim.sourceLineage?{sourceLineage:claim.sourceLineage}:{}),sourceId:claim.sources[0]?.sourceId??'',sourceRevision:claim.sources[0]?.revisionId??'',locator:claim.evidence[0]?.locator??'',fact:{subject:claim.subject,predicate:claim.predicate,value:claim.value,...(claim.unit===undefined?{}:{unit:claim.unit}),...(claim.effectiveFrom===null?{}:{effectiveFrom:claim.effectiveFrom}),...(claim.effectiveUntil===null?{}:{effectiveUntil:claim.effectiveUntil})}})));
          if(query){
            const terms=[...new Set(query.normalize('NFC').toLowerCase().match(/[\p{L}\p{N}]{1,40}/gu)??[])].slice(0,12);
            if(!terms.length||![view.topic.title,...view.topic.aliases,...claims.map(c=>c.statement)].some(v=>terms.every(term=>v.toLowerCase().includes(term))))continue;
          }
          const eligibleSources=new Set([...view.sources,...claims.flatMap(c=>c.sources)].filter(source=>authority.savedAdmits?.(source)).map(source=>source.revisionId));
          const checks=view.checks.filter(check=>check.attempted.every(id=>eligibleSources.has(id))&&(historicalAt===undefined||check.from<=historicalAt));
          const qualified=checks.filter(check=>check.status==='complete'&&check.checkedThrough===check.through&&check.completeSources.length>0&&check.completeSources.every(id=>eligibleSources.has(id))).sort((a,b)=>b.through-a.through)[0];
          const latest=checks[0];
          const coverage=qualified?{status:'complete',checkedThrough:qualified.checkedThrough,from:qualified.from,through:qualified.through,reason:qualified.reason}:latest?{status:'partial',checkedThrough:null,from:latest.from,through:latest.through,reason:latest.reason}:{status:'unknown',checkedThrough:null,from:null,through:null,reason:'No currently authorized check establishes interval coverage.'};
          const gaps=[...view.gaps,...(coverage.status==='complete'?[]:['No complete coverage is established for this selection.'])];
          if(!authority.current()||!library.isCurrent(context,view.token))continue;
          views.push({topic:{...view.topic,...(topic.jurisdiction?{jurisdiction:topic.jurisdiction}:{})},revision:view.token.revision,claims:claims.map(({sourceLineage:_,...claim})=>claim),checks,hasMore:view.hasMore,status,historicalAt:historicalAt??null,coverage,gaps});
          if(views.length>=16)return views;
        }
      }catch{/* Missing, stale or quarantined views are not disclosed. */}
    }
    return views;
  }
  excludeResearch(binding:GroundedTurnScope,request:{kind:'topic'|'source'|'claim';id:string;idempotencyKey:string}){
    const relationship=this.resolveRelationship(binding.assistantId,binding.relationshipId,binding.principalId);
    if(!relationship?.deploymentId||this.recovery.journal.currency!=='current')return 'unavailable';
    const scope={assistantId:binding.assistantId,userId:binding.principalId,relationshipId:relationship.relationshipId,deploymentId:relationship.deploymentId};
    const digest=understandingDigest(request),known=this.recovery.journal.known(request.idempotencyKey,scope.userId,scope.relationshipId);
    if(known&&(!known.researchExclusion||known.requestDigest!==digest||known.assistantId!==scope.assistantId||known.researchExclusion.deploymentId!==scope.deploymentId))return 'conflict';
    if(!known&&(this.recoveryPending(relationship)||(relationship.recoveryReceipts?.length??0)>=256))return 'unavailable';
    try{
      const intent=known??this.recovery.journal.admit({operationId:randomUUID(),idempotencyKey:request.idempotencyKey,requestDigest:digest,rootRecordIds:[],rootMemoryIds:[],rootProfileIds:[],actor:scope.userId,assistantId:scope.assistantId,relationshipId:scope.relationshipId,action:'forget-derived-information',recordIds:[],memoryIds:[],profileIds:[],sourceDigests:[],contentDigests:[],createdAt:new Date().toISOString(),researchExclusion:{deploymentId:scope.deploymentId,kind:request.kind,id:request.id}});
      this.preparedCache.clear();this.recovery.apply(intent);this.database.connection.prepare('UPDATE relationship_recovery_currency SET epoch=? WHERE singleton=1').run(this.recovery.journal.revision);this.reloadRecovery();return 'applied';
    }catch{return this.recovery.journal.known(request.idempotencyKey,scope.userId,scope.relationshipId)?'pending':'unavailable';}
  }
  private discoveryReviewContext(scope:UnderstandingScope, authorized:()=>boolean, fixture:DiscoveryReviewFixture,feedbackCurrent:(ref:string)=>boolean=()=>false,correctionCurrent:(ref:string)=>boolean=()=>false):DiscoveryStateContext|null {
    const relationship=this.resolveRelationship(scope.assistantId,scope.relationshipId,scope.userId);
    const active=[...this.relationshipConfigurations.values()].find(c=>c.relationshipId===scope.relationshipId&&c.status==='active'&&!c.quarantined);
    const settings=active?.extensions?.understanding,preference=asObject(settings?.assistantDiscoveryPreference);
    if(!this.selectedDiscoveryPreference||!relationship||relationship.deploymentId!==scope.deploymentId||this.userProfiles.identity(scope.userId)?.deploymentId!==scope.deploymentId||relationship.status!=='active'||relationship.collectionStopped||!active||!preference||preference.execution!=='disabled'||(fixture.scope.kind==='public'?!preference.openEndedPublic:!preference.readOnlyMailbox))return null;
    const lane=fixture.scope, policyRevision=active.configurationId+':'+active.revision;
    if(lane.assistantId!==scope.assistantId||lane.userId!==scope.userId||lane.relationshipId!==scope.relationshipId||lane.deploymentId!==scope.deploymentId||lane.policyRevision!==policyRevision||fixture.references.length>128||fixture.sources.length>8||fixture.findingIds.length>128||fixture.correctionRefs.length>128)return null;
    const epoch=this.recovery.researchEpoch(scope.relationshipId),boundary=this.contextBoundary(scope.assistantId,scope.relationshipId,scope.userId);
    const current=()=>authorized()&&this.recovery.journal.current()&&!this.recoveryPending(relationship)&&this.recovery.researchEpoch(scope.relationshipId)===epoch&&this.contextBoundary(scope.assistantId,scope.relationshipId,scope.userId)===boundary&&this.discoveryReviewFixtures?.().includes(fixture)===true;
    const permitted=(ref:string)=>fixture.references.includes(ref)&&(ref.startsWith("fixture:")||ref.startsWith("feedback:")&&feedbackCurrent(ref)||ref.startsWith("relationship-record:")&&this.relationshipContextRecords(relationship,scope.userId,scope.assistantId).some(record=>ref===`relationship-record:${record.id}:${record.revision}`&&record.status==='approved'&&record.personalization&&record.mention))&&!this.recovery.journal.forbidden(scope.userId,scope.relationshipId,ref);
    if(!current()||[...(lane.kind==='public'?[lane.sourceRef]:[lane.accountRef,lane.folderRef])].some(ref=>!permitted(ref))||fixture.sources.some(source=>Array.isArray(settings?.excludedSourceRefs)&&settings.excludedSourceRefs.includes(source.sourceRef)))return null;
    return {scope:lane,recoveryEpoch:epoch,now:Date.now(),retainUntil:fixture.retainUntil,allowRead:true,allowWrite:true,allowCleanup:false,current,
      findingCurrent:(_tx,digest)=>!this.recovery.findingDenied(discoveryScopeDigest(lane),digest),
      sourceCurrent:(_tx,source)=>(lane.kind!=="public"||source.sourceRef===lane.sourceRef)&&fixture.sources.some(s=>JSON.stringify(s)===JSON.stringify(source))&&[source.sourceRef,source.revisionRef,source.policyRef,source.rightsRef].every(permitted),
      referenceCurrent:(_tx,ref)=>permitted(ref),materialChangeCurrent:()=>false,ownerControlCurrent:(_tx,old,next)=>fixture.findingIds.includes(old.canonicalRef)&&(next.correctionRef===null||fixture.correctionRefs.includes(next.correctionRef)&&permitted(next.correctionRef)&&(!next.correctionRef.startsWith("feedback:")||correctionCurrent(next.correctionRef))),
      receiptCurrent:()=>false,cadenceTransitionCurrent:()=>false,cursorPageCurrent:()=>false};
  }
  /** Trusted fixture admission only; never called by HTTP or user-provided metadata. */
  admitDiscoveryReviewFixture(fixture:DiscoveryReviewFixture, finding:FindingMetadata) {
    if(!fixture.findingIds.includes(finding.canonicalRef))return null;
    const context=this.discoveryReviewContext(fixture.scope,()=>this.discoveryReviewFixtures?.().includes(fixture)===true,fixture);
    return context?new DiscoveryStateRepository(this.database).putFinding(context,null,finding):null;
  }
  reviewDiscoveryOwner(scope:UnderstandingScope,body:Record<string,unknown>,authorized:()=>boolean,feedback:()=>ReturnType<ConversationHistoryRepository["reviewReactionDependencies"]>):AdminResult {
    const unavailable=()=>extensionError(403,'discovery_review_unavailable','Current selected private owner review required.');
    const relationship=this.resolveRelationship(scope.assistantId,scope.relationshipId,scope.userId);
    const active=[...this.relationshipConfigurations.values()].find(c=>c.relationshipId===scope.relationshipId&&c.status==='active'&&!c.quarantined);
    const preference=asObject(active?.extensions?.understanding?.assistantDiscoveryPreference);
    if(!this.selectedDiscoveryPreference||!authorized()||!relationship||relationship.status!=='active'||relationship.collectionStopped||relationship.deploymentId!==scope.deploymentId||this.userProfiles.identity(scope.userId)?.deploymentId!==scope.deploymentId||this.recoveryPending(relationship)||!this.recovery.journal.current()||!active||!preference||preference.execution!=='disabled'||(!preference.openEndedPublic&&!preference.readOnlyMailbox))return unavailable();
    const fixtures=this.discoveryReviewFixtures?.()??[];
    // Check the complete host registry before any expensive evidence projection.
    // A finding and each candidate correction consume one unit of the 256-unit
    // request budget (four ordinary 61-reference findings fit). Never truncate.
    const opaque=(v:unknown)=>typeof v==="string"&&/^[A-Za-z0-9_.:-]{1,128}$/u.test(v);
    const refs=(v:unknown)=>Array.isArray(v)&&v.length<=128&&Array.from(v).every(opaque);
    const time=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&Math.abs(v)<=8.64e15;
    const registrySnapshot=(items:readonly DiscoveryReviewFixture[])=>{
      if(!Array.isArray(items)||items.length>64)return null;
      const exact=(v:object,keys:string[])=>Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
      let findingsCount=0,work=0;
      for(const f of items){
        if(!f||!f.scope||!exact(f,["scope","retainUntil","references","sources","findingIds","correctionRefs"])||!refs(f.references)||!refs(f.findingIds)||!refs(f.correctionRefs)||!time(f.retainUntil)||!Array.isArray(f.sources)||f.sources.length>8||!Array.from(f.sources as readonly SourceReference[]).every(s=>s&&exact(s,["sourceRef","revisionRef","policyRef","rightsRef","validUntil"])&&[s.sourceRef,s.revisionRef,s.policyRef,s.rightsRef].every(opaque)&&time(s.validUntil)))return null;
        const lane=f.scope;
        if(![lane.assistantId,lane.userId,lane.relationshipId,lane.deploymentId,lane.policyRevision].every(opaque)||!(lane.kind==="public"?opaque(lane.sourceRef):lane.kind==="private"&&opaque(lane.accountRef)&&opaque(lane.folderRef))||!exact(lane,["assistantId","userId","relationshipId","deploymentId","policyRevision","kind",...(lane.kind==="public"?["sourceRef"]:["accountRef","folderRef"])]))return null;
        findingsCount+=f.findingIds.length;work+=f.findingIds.length*(1+f.correctionRefs.length);
        if(findingsCount>128||work>256)return null;
      }
      return JSON.stringify(items);
    };
    const registry=registrySnapshot(fixtures);
    if(registry===null)return unavailable();
    const fixtureIdentities=Array.from(fixtures);
    const registryCurrent=()=>{const current=this.discoveryReviewFixtures?.()??[];return registrySnapshot(current)===registry&&current.every((f,i)=>f===fixtureIdentities[i]);};
    const boundary=this.contextBoundary(scope.assistantId,scope.relationshipId,scope.userId),epoch=this.recovery.researchEpoch(scope.relationshipId);
    const observations=feedback();
    if(!registryCurrent())return unavailable();
    const repository=new DiscoveryStateRepository(this.database);
    const makeContexts=(feedbackCurrent:(ref:string)=>boolean,correctionCurrent:(ref:string)=>boolean)=>fixtureIdentities.flatMap(f=>{const context=this.discoveryReviewContext(scope,()=>authorized()&&registryCurrent(),f,feedbackCurrent,correctionCurrent);return context?[{fixture:f,context}]:[];});
    if(body.operation==='inspect'&&Object.keys(body).length===1){
      const project=(current:typeof observations)=>{
        // Request-local exact component identities only; emoji is not correction.
        const feedbackRefs=new Set(current.flatMap(r=>[r.emojiRef,r.correctionRef]));
        const correctionRefs=new Set(current.map(r=>r.correctionRef));
        const contexts=makeContexts(ref=>feedbackRefs.has(ref),ref=>correctionRefs.has(ref));
        return contexts.flatMap(({fixture,context})=>fixture.findingIds.flatMap(id=>{
          const finding=repository.getFinding(context,id);
          if(!finding)return [];
          const allowed=this.database.transaction(tx=>{
            if(!context.current(tx))throw Error("Current review evidence unavailable");
            return [...new Set(fixture.correctionRefs)].filter(ref=>context.referenceCurrent(tx,ref)&&context.ownerControlCurrent(tx,finding,{...finding.control,correctionRef:ref}));
          });
          return [{lane:context.scope.kind,finding,allowedCorrectionRefs:allowed}];
        }));
      };
      const findings=project(observations);
      // Re-read independent evidence and the full bounded result at disclosure.
      // No snapshot is reused by a later request or by a mutation.
      const finalObservations=feedback();
      if(JSON.stringify(finalObservations)!==JSON.stringify(observations)||!registryCurrent()||JSON.stringify(project(finalObservations))!==JSON.stringify(findings)||JSON.stringify(feedback())!==JSON.stringify(finalObservations)||!registryCurrent())return unavailable();
      const now=Date.now();
      if(!authorized()||!this.recovery.journal.current()||this.recoveryPending(relationship)||this.recovery.researchEpoch(scope.relationshipId)!==epoch||this.contextBoundary(scope.assistantId,scope.relationshipId,scope.userId)!==boundary||findings.some(({finding})=>finding.expiresAt<=now||finding.sources.some(source=>source.validUntil<=now)))return unavailable();
      return {status:200,body:{policyRevision:active.configurationId+':'+active.revision,feedback:observations,findings,execution:'disabled',authority:false,erasureAvailable:this.recovery.journal.discoveryErasureAvailable()}};
    }
    // Mutations retain live dependency predicates and repository CAS.
    const contexts=makeContexts(ref=>feedback().some(r=>r.emojiRef===ref||r.correctionRef===ref),ref=>feedback().some(r=>r.correctionRef===ref));
    if(body.operation==='erase'){
      if(!this.recovery.journal.discoveryErasureAvailable())return unavailable();
      if(Object.keys(body).length!==5||Object.keys(body).some(k=>!['operation','policyRevision','canonicalRef','expectedRevision','idempotencyKey'].includes(k))||typeof body.canonicalRef!=='string'||!Number.isSafeInteger(body.expectedRevision)||Number(body.expectedRevision)<1||typeof body.idempotencyKey!=='string'||body.idempotencyKey.length<1||body.idempotencyKey.length>200||body.policyRevision!==active.configurationId+':'+active.revision)return extensionError(409,'discovery_review_conflict','Exact current policy, revision and idempotency key required.');
      const matching=contexts.filter(({fixture})=>fixture.findingIds.includes(body.canonicalRef as string));
      if(matching.length!==1)return unavailable();
      const {fixture,context}=matching[0]!,canonicalRef=body.canonicalRef;
      const targetCurrent=this.database.transaction(tx=>context.current(tx)&&context.referenceCurrent(tx,canonicalRef)&&fixture.sources.every(source=>source.validUntil>context.now&&context.sourceCurrent(tx,source)));
      if(!targetCurrent||context.now>=context.retainUntil)return unavailable();
      const digest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
      const idempotencyKey='discovery-erase:'+digest([scope.assistantId,scope.userId,scope.relationshipId,scope.deploymentId,body.idempotencyKey]);
      const target={deploymentId:scope.deploymentId,scopeDigest:discoveryScopeDigest(context.scope),canonicalDigest:discoveryFindingDigest(canonicalRef),policyDigest:digest(body.policyRevision),expectedRevision:body.expectedRevision as number};
      const requestDigest=digest(target),prior=this.recovery.journal.known(idempotencyKey,scope.userId,scope.relationshipId);
      if(prior){
        if(prior.action!==discoveryErasureAction||prior.requestDigest!==requestDigest||JSON.stringify(prior.discoveryErasure)!==JSON.stringify(target))return extensionError(409,'discovery_review_conflict','Idempotency key conflicts with a different reviewed erasure.');
        if(!relationship.recoveryReceipts?.some(r=>r.operationId===prior.operationId&&r.status==='completed'))return unavailable();
        const receipt=this.recovery.apply(prior);return {status:200,body:{receipt,execution:'disabled',authority:false}};
      }
      const finding=repository.getFinding(context,canonicalRef);
      if(!finding||finding.revision!==target.expectedRevision||!authorized()||!this.recovery.journal.current()||(relationship.recoveryReceipts?.length??0)>=256)return extensionError(409,'discovery_review_conflict','Finding or reference is no longer current.');
      const intent:RecoveryIntent={operationId:randomUUID(),idempotencyKey,requestDigest,actor:scope.userId,assistantId:scope.assistantId,relationshipId:scope.relationshipId,action:discoveryErasureAction,discoveryErasure:target,rootRecordIds:[],rootMemoryIds:[],rootProfileIds:[],recordIds:[],memoryIds:[],profileIds:[],sourceDigests:[],contentDigests:[],createdAt:new Date().toISOString()};
      // Independent fsynced intent precedes the database transaction. An interrupted
      // apply leaves the relationship pending, and exact replay never admits work.
      const admitted=this.recovery.journal.admit(intent),receipt=this.recovery.apply(admitted);
      this.database.connection.prepare('UPDATE relationship_recovery_currency SET epoch=? WHERE singleton=1').run(this.recovery.journal.revision);
      this.reloadRecovery();
      return {status:200,body:{receipt,execution:'disabled',authority:false}};
    }
    if(body.operation!=='control'||Object.keys(body).some(k=>!['operation','policyRevision','canonicalRef','expectedRevision','control'].includes(k))||typeof body.canonicalRef!=='string'||!Number.isSafeInteger(body.expectedRevision)||body.policyRevision!==active.configurationId+':'+active.revision)return extensionError(409,'discovery_review_conflict','Exact current policy and finding revision required.');
    const matching=contexts.filter(({fixture})=>fixture.findingIds.includes(body.canonicalRef as string));
    if(matching.length!==1||!asObject(body.control))return unavailable();
    const finding=repository.setFindingControl(matching[0]!.context,body.canonicalRef,body.expectedRevision as number,body.control as FindingControl);
    if(!finding)return extensionError(409,'discovery_review_conflict','Finding or reference is no longer current.');
    // CAS has committed. Nothing below may write, retry the control, or claim
    // rollback if current disclosure evidence has been lost after that commit.
    const savedUnavailable=()=>extensionError(503,'discovery_review_unavailable','Owner control may be saved. Inspect again to check current metadata.');
    try{
      const fixture=matching[0]!.fixture;
      const project=(current:typeof observations)=>{
        const feedbackRefs=new Set(current.flatMap(r=>[r.emojiRef,r.correctionRef]));
        const correctionRefs=new Set(current.map(r=>r.correctionRef));
        const context=this.discoveryReviewContext(scope,()=>authorized()&&registryCurrent(),fixture,ref=>feedbackRefs.has(ref),ref=>correctionRefs.has(ref));
        if(!context)return null;
        const committed=repository.getFinding(context,finding.canonicalRef);
        if(!committed||JSON.stringify(committed)!==JSON.stringify(finding))return null;
        const allowedCorrectionRefs=this.database.transaction(tx=>{
          if(!context.current(tx))throw Error("Current review evidence unavailable");
          return [...new Set(fixture.correctionRefs)].filter(ref=>context.referenceCurrent(tx,ref)&&context.ownerControlCurrent(tx,committed,{...committed.control,correctionRef:ref}));
        });
        return {finding:committed,allowedCorrectionRefs};
      };
      if(!registryCurrent())return savedUnavailable();
      const current=feedback(),readback=project(current);
      if(!readback)return savedUnavailable();
      const finalObservations=feedback();
      if(JSON.stringify(finalObservations)!==JSON.stringify(current)||!registryCurrent()||JSON.stringify(project(finalObservations))!==JSON.stringify(readback)||JSON.stringify(feedback())!==JSON.stringify(finalObservations)||!registryCurrent())return savedUnavailable();
      const now=Date.now();
      if(!authorized()||!this.recovery.journal.current()||this.recoveryPending(relationship)||this.recovery.researchEpoch(scope.relationshipId)!==epoch||this.contextBoundary(scope.assistantId,scope.relationshipId,scope.userId)!==boundary||readback.finding.expiresAt<=now||readback.finding.sources.some(source=>source.validUntil<=now))return savedUnavailable();
      return {status:200,body:{...readback,execution:'disabled',authority:false}};
    }catch{return savedUnavailable();}
  }
  conversationRelationshipId(assistantId:string,relationshipId:string|undefined,actor:string):string|null{return this.resolveRelationship(assistantId,relationshipId,actor)?.relationshipId??null;}
  messageReactionRelationshipId(assistantId:string,actor:string):string|null{const r=this.resolveRelationship(assistantId,undefined,actor);return r&&r.status==='active'&&!r.collectionStopped&&!this.recoveryPending(r)&&this.recovery.journal.currency==='current'?r.relationshipId:null;}
  calendarSourceAnswersAllowed(assistantId:string,actor:string):boolean{const r=this.resolveRelationship(assistantId,undefined,actor);return !!r&&r.status==='active'&&!this.recoveryPending(r)&&this.recovery.journal.currency==='current';}
  dailyRelationshipSummaries(assistantId:string,effectiveUserId:string){return [...this.relationships.values()].filter(item=>item.assistantId===assistantId&&item.userId===effectiveUserId).map(item=>({relationshipId:item.relationshipId,assistantId:item.assistantId,userId:item.userId,status:item.status,revision:item.revision}));}
  dailyActiveProfiles(assistantId:string){return this.profiles.list(assistantId).filter(profile=>profile.status==='active');}
  private resolveRelationship(assistantId: string, relationshipId: string | undefined, actor: string): RelationshipView | undefined {
    const eligible = [...this.relationships.values()].filter(item => item.assistantId === assistantId && item.userId === actor);
    return relationshipId ? eligible.find(item => item.relationshipId === relationshipId) : eligible.length === 1 ? eligible[0] : undefined;
  }
  contextBoundary(assistantId: string, relationshipId: string | undefined, actor: string, includeConfigurations=true): string {
    const relationship = this.resolveRelationship(assistantId, relationshipId, actor);
    const configurations = [...this.relationshipConfigurations.values()].filter(item => item.relationshipId === relationship?.relationshipId && item.status === "active").map(item => [item.configurationId,item.revision]);
    const memory = this.memories.contextBoundaryRows(assistantId,actor,relationship?.relationshipId);
    return createHash("sha256").update(JSON.stringify([this.recovery.epoch(),actor,assistantId,relationship?.relationshipId,relationship?.revision,this.userProfiles.boundary(actor),includeConfigurations?configurations:[],memory,relationship?.candidates.filter(item=>item.discoveryFeedback).map(item=>[item.candidateId,feedbackIsCurrent(item)])])).digest("hex");
  }
  private relationshipContextRecords(relationship:RelationshipView,actor:string,assistantId:string,omitOptional?:()=>void):RelationshipContextRecord[]{
    let overflow=false;
    const available=this.memories.contextRecords(assistantId,actor,relationship.relationshipId,"bounded",()=>{overflow=true;});
    if(overflow&&!omitOptional)throw new Error("Relationship projection exceeds bounded review capacity");
    if(overflow)omitOptional?.();
    const memories=available.filter(m=>(!overflow||m.provenance.correctionOf)&&
      (!m.provenance.relationshipId||m.provenance.relationshipId===relationship.relationshipId)&&
      !this.recovery.denied(actor,relationship.relationshipId,m.id,"personalization"));
    if(memories.length>256||relationship.candidates.length>256)throw new Error("Relationship projection exceeds bounded review capacity");
    const records: RelationshipContextRecord[] = relationship.status === "skipped" ? [] : relationship.candidates.filter(item=>feedbackIsCurrent(item)).map(item => ({ id:item.candidateId, content:item.processingRevoked||this.recovery.denied(actor,relationship.relationshipId,item.candidateId)?"":recordContextContent(item), revision:item.revision, sourceFamily:item.sourceFamily, status:item.status, use:item.contextUse ?? "relevant", personalization:!item.processingRevoked&&!this.recovery.denied(actor,relationship.relationshipId,item.candidateId,"personalization")&&item.approvedUse?.personalization !== false && !item.suppressed && item.audience !== "ownerOnly" && !hasRetainedRecordConflict(item), mention:item.approvedUse?.mention !== false, uncertainty:item.uncertainty }));
    if (relationship.status !== "skipped") records.push(...memories.map(item => item.provenance.gameEpisodeId?gameMemoryContextRecord(item):({ id:item.id,memoryRecord:true,content:item.provenance.visualEpisodeId?`Past unverified model visual interpretation at ${item.provenance.visualOccurredAt}; not a user statement or current sight. ${item.content} ${(item.provenance.visualUncertainty as string[]).filter(value=>value!=='Unverified sampled appearance; model confidence is uncalibrated. Tentative inference is not retained by this transformation.').map(value=>'Uncertainty: '+value).join('; ')} Limitations: ${(item.provenance.visualLimitations as string[]).filter(value=>!['Raw media is not retained.','Capture interval includes host clock-mapping uncertainty; its upper bound is not an exact event time.'].includes(value)).join('; ')}.`:item.provenance.administrativeOrigin===true?`Administratively authored for this account by ${item.provenance.actorId}: ${item.content}`:item.content,revision:Number(item.lifecycle.revision),sourceFamily:String(item.provenance.visualSourceFamily ?? item.provenance.source ?? item.id),status:"approved",use:item.provenance.correctionOf ? "correction" as const : "relevant" as const,personalization:true,mention:true,...(item.provenance.visualEpisodeId?{expiresAt:String(item.provenance.visualExpiresAt),visualObservation:true}:{}) })));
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
  getPreparedRelationshipContext(assistantId: string, relationshipId: string | undefined, actor: string, options: { userInput?: string; audienceScope?: "authenticatedSession" | "unknown"; inferenceSessionId?:string; expressionWarmth?:number;activityRecords?:readonly RelationshipContextRecord[];semanticReferences?:readonly {id:string;revision:number}[];contextLifetimeMs?:number } = {}): CompiledRelationshipContext | undefined {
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
    const minimumRemainingMs = options.contextLifetimeMs===undefined?(options.inferenceSessionId ? 10_000 : 0):options.contextLifetimeMs-1000;
    const cached = this.preparedCache.get(key); if (cached && Date.parse(cached.freshUntil) > Date.now() + minimumRemainingMs) return cached;
    const activity=options.activityRecords??[];if(activity.length>4)throw Error("Pending activity context exceeds bounded allocation");
    let optionalInventoryUnavailable=false;
    const records=selectedMemorySources([...this.relationshipContextRecords(relationship,actor,assistantId,()=>{optionalInventoryUnavailable=true;}),...activity],options.semanticReferences);
    const view = compileRelationshipContext({ records,...(options.contextLifetimeMs===undefined?{}:{maximumAgeMs:options.contextLifetimeMs}),...(options.semanticReferences===undefined?{}:{semanticReferences:options.semanticReferences}),userInput:options.userInput ?? "",audienceScope:options.audienceScope ?? "unknown",profileRevision,relationshipRevision:`${relationship.relationshipId}:${relationship.revision}`,configurationRevision:active ? `${active.configurationId}:${active.revision}` : "default:1",controls:{...(active?.controls ?? relationshipControlDefaults),...(options.expressionWarmth!==undefined?{warmth:options.expressionWarmth}:active?.extensions?.initiative?{warmth:Number(asObject(active.extensions.initiative.dimensions)?.warmth)/11}:{})},representation:active?.representation??"recordOriented" });
    if(optionalInventoryUnavailable)view.omissions=[...view.omissions,{id:'memory:optional-inventory',revision:1,reason:'Optional memory inventory exceeds local capacity. Reviewed corrections remain eligible.'}];
    const feedbackExpiry=relationship.candidates.filter(item=>feedbackIsCurrent(item)&&item.discoveryFeedback?.until).map(item=>Date.parse(item.discoveryFeedback!.until!));
    if(feedbackExpiry.length){view.sourceValidUntil=new Date(Math.min(view.sourceValidUntil?Date.parse(view.sourceValidUntil):Infinity,...feedbackExpiry)).toISOString();view.freshUntil=new Date(Math.min(Date.parse(view.freshUntil),Date.parse(view.sourceValidUntil))).toISOString();}
    if(relationship.deploymentId&&active?.extensions?.understanding){const enrichment=this.discovery.select(relationship as UnderstandingScope,options.userInput??"",options.audienceScope??"unknown",view.budget.maximumBytes-view.budget.usedBytes,options.inferenceSessionId);
      // A timed-out optional read supplies no content and must be tried
      // afresh on a later turn. Keep every actual source deadline intact.
      if(!appendDiscoveryContext(view,enrichment).cacheable)return view;
    }
    this.preparedCache.set(key,view,[`user-profile:${actor}`,relationship.relationshipId,...records.map(record=>record.id)]); return view;
  }
  noteDiscoveryRequest(assistantId:string,relationshipId:string|undefined,actor:string,sessionId:string,ids:string[]):void {
    const relationship=this.resolveRelationship(assistantId,relationshipId,actor);if(relationship?.deploymentId)this.discovery.noteRequest(relationship as UnderstandingScope,sessionId,ids);
  }
  handle(method: string, path: string, actor: string, body: unknown = {}, authorizedAssistant = false, runtimeContext?: RuntimeSelfContext, authorizationCurrent: () => boolean = () => true, actualActor=actor): AdminResult {
    const result = this.handleInternal(method, path, actor, body, authorizedAssistant, runtimeContext, authorizationCurrent,actualActor);
    return { ...result, body: legacyConfigurationView(result.body) as Record<string, unknown> };
  }
  private handleInternal(method: string, path: string, actor: string, body: unknown, authorizedAssistant: boolean, runtimeContext: RuntimeSelfContext | undefined, authorizationCurrent: () => boolean, actualActor=actor): AdminResult {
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
      if(initiativeReceiptPath(path)){
        if(method!=="POST")return {status:405,body:{code:"operation_receipt_method_required"}};
        return inspectInitiativeOperationReceipt(this.database,relationship,body,()=>authorizationCurrent()&&relationship.status==="active"&&!this.recoveryPending(relationship));
      }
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
        if(parts[7]==="understanding"){
          const request=asObject(body), preference=asObject(request?.settings)?.assistantDiscoveryPreference;
          const containsPreference=[...this.relationshipConfigurations.values()].some(c=>c.relationshipId===relationshipId&&c.extensions?.understanding?.assistantDiscoveryPreference!==undefined);
          const privateOwner=this.selectedDiscoveryPreference&&authorizedAssistant&&actualActor===actor&&relationship.status==="active"&&runtimeContext?.audienceScope==="authenticatedSession"&&authorizationCurrent();
          if((preference!==undefined||containsPreference)&&!privateOwner)return extensionError(403,"discovery_preference_unavailable","Selected private owner session required for assistant discovery preferences.");
        }
        const result=handleExtensionConfiguration({ database: this.database, kind: parts[7], scope: relationship, request: body, defaults: relationshipControlDefaults,
          selectedDiscoveryPreference:this.selectedDiscoveryPreference&&authorizedAssistant&&actualActor===actor&&relationship.status==='active'&&runtimeContext?.audienceScope==='authenticatedSession'&&authorizationCurrent(),
          current: () => authorizationCurrent() && !this.recoveryPending(relationship),
          activationDenial: parent => {
            const active=[...this.relationshipConfigurations.values()].find(c=>c.relationshipId===relationshipId&&c.status==='active');
            if(parts[7]!=='understanding'&&JSON.stringify(parent.extensions?.understanding?.assistantDiscoveryPreference)!==JSON.stringify(active?.extensions?.understanding?.assistantDiscoveryPreference))return 'Change assistant discovery preferences through their private Discovery review workflow.';
            return this.extensionActivationDenial(parent,relationship);
          }, reload: () => this.reloadRecovery(),
          ...(parts[7]==="initiative"&&relationship.deploymentId?{reviewExplanations:(parent:RelationshipConfiguration|undefined)=>initiativePolicyExplanations(resolveInitiativePolicy({scope:relationship as UnderstandingScope,...(parent?{configuration:projectExtension("initiative",parent,relationship)!}:{}),profile:this.profiles.list(assistantId).find(item=>item.status==="active"),now:Date.now(),preview:true,previewConsentCurrent:!!parent&&this.extensionActivationDenial(parent,relationship)===undefined}))}:{}) });
        if(parts[7]==="understanding"&&result.status<400&&this.selectedDiscoveryPreference&&authorizedAssistant&&actualActor===actor&&relationship.status==="active"&&runtimeContext?.audienceScope==="authenticatedSession"&&authorizationCurrent())(result.body.explanations as unknown[]).push({code:"inert_discovery_preferences",summary:"Assistant discovery preferences default off. Execution disabled: no source grant, research, mailbox access, area disclosure or contact is configured by these settings.",sourceRefs:[]});
        if(parts[7]==="understanding"&&asObject(body)?.operation==="inspect"&&result.status===200&&relationship.deploymentId){const records=result.body.records as unknown[];result.body.records=[...records,...this.discovery.records(relationship as UnderstandingScope)].slice(0,128);(result.body.explanations as unknown[]).push({code:"bounded_history",summary:"At most 128 configuration, current derived and recent work records are shown. Supplied-source attribution is implemented; optional model analysis requires separate provider-priority qualification.",sourceRefs:[]});}
        return result;
      }
      if(parts[7]==="privacy"&&parts[8]==="retry"&&parts.length===9&&method==="POST"){
        const intent=this.recovery.journal.snapshot().intents.find(i=>i.operationId===asObject(body)?.operationId&&i.actor===actor&&i.relationshipId===relationshipId);if(!intent||intent.action===discoveryErasureAction)return {status:404,body:{code:"privacy_operation_unavailable"}};try{const receipt=this.recovery.apply(intent);this.reloadRecovery();return {status:200,body:{receipt}};}catch{return {status:202,body:{receipt:{operationId:intent.operationId,action:intent.action,status:"partial",retryRequired:true}}};}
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
          const applied=applyRecordOperation(relationship.candidates,parts[8]!,{...raw,assistantId,relationshipId},actualActor,actor);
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
        const admitted: RelationshipCandidate = { candidateId: candidate.candidateId, content: `${candidate.key}: ${candidate.value}`, source: `selected-file:${candidate.sourceDigest}:${candidate.locator}`, sourceFamily: candidate.sourceFamily, uncertainty: candidate.uncertainty, status: "approved", revision: 1, contextUse: "relevant", builder: structuredClone(candidate), assertedBy:actualActor,
          ...(actualActor!==actor?{administrativeOrigin:true,trainingExcluded:true}:{}), approvedUse: candidate.approvedUse, evidenceBasis: candidate.evidenceBasis };
        const next = { ...relationship, status: "active" as const, revision: relationship.revision + 1, candidates: [...relationship.candidates, admitted] };
        this.database.connection.prepare("INSERT OR REPLACE INTO assistant_relationships (relationship_id, assistant_id, user_id, payload_json) VALUES (?, ?, ?, ?)").run(next.relationshipId, next.assistantId, next.userId, JSON.stringify(next));
        return () => { Object.assign(relationship, next); };
      },actualActor);if(method==="POST"&&parts.length===8&&result.status<400&&relationship.collectionStopped){relationship.collectionStopped=false;this.persistRelationship(relationship);}return result;}
      if (parts[7] === "configurations" && parts.length === 8 && !(method === "POST" && asObject(body)?.action === "reset")) {
        const configurations = [...this.relationshipConfigurations.values()].filter((item) => item.relationshipId === relationshipId).sort((a, b) => a.revision - b.revision);
        if (method === "GET") return { status: 200, body: { relationshipId, configurations: structuredClone(configurations), controls: relationshipControlInventory() } };
        if (method === "POST") { const raw = asObject(body); const key = typeof raw?.idempotencyKey === "string" ? raw.idempotencyKey.trim() : ""; if (!key || key.length > 200) return { status: 422, body: { code: "invalid_idempotency_key", message: "a bounded idempotencyKey is required" } }; const replay = this.idempotentReplay(key, relationshipId, "relationship.configuration.create"); if (replay) return replay; const preset = raw?.preset; if (typeof preset !== "string" || !(preset in relationshipPresets)) return { status: 422, body: { code: "invalid_relationship_configuration", message: "preset must be balanced, concise or coaching" } }; let controls: Record<string, number>; try { controls = validateRelationshipControls(raw && "controls" in raw ? raw.controls : relationshipPresets[preset as RelationshipConfiguration["preset"]]); } catch (error) { return { status: 422, body: { code: "invalid_relationship_configuration", message: error instanceof Error ? error.message : "invalid relationship controls" } }; } if(configurations.length>=128 || raw?.name!==undefined && (typeof raw.name!=="string" || !raw.name.trim() || raw.name.length>80))return {status:422,body:{code:"configuration_capacity_or_name"}}; const latest = configurations.at(-1), active = configurations.find(item=>item.status==="active"); const configuration: RelationshipConfiguration = { ...(active?.representation?{representation:active.representation}:{}), name: typeof raw?.name === "string" && raw.name.trim() ? raw.name.trim().slice(0,80) : `${preset} ${(latest?.revision ?? 0) + 1}`, basisActiveConfigurationId: configurations.find(item=>item.status==="active")?.configurationId ?? null, configurationId: randomUUID(), relationshipId, revision: (latest?.revision ?? 0) + 1, status: "draft", preset: preset as RelationshipConfiguration["preset"], controls, createdAt: new Date().toISOString(), createdBy: actor, supersedes: configurations.find((item) => item.status === "active")?.configurationId }; this.relationshipConfigurations.set(configuration.configurationId, configuration); this.persistRelationshipConfiguration(configuration); const result = { status: 201, body: { configuration: structuredClone(configuration), previewOnly: true, requiresActivation: true } }; this.persistIdempotent(key, relationshipId, "relationship.configuration.create", result); return result; }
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
      if(method==='POST'&&parts.length===8&&parts[7]==='resume'){
        const raw=asObject(body),key=raw?.idempotencyKey;
        if(!raw||Object.keys(raw).sort().join()!=='expectedRevision,idempotencyKey'||!validUuid(key))
          return {status:422,body:{code:'invalid_relationship_resume'}};
        const prior=this.idempotentReplay(key,relationshipId,'relationship.resume');
        if(prior)return prior;
        if(relationship.status!=='skipped'||relationship.revision!==raw.expectedRevision)
          return {status:409,body:{code:'relationship_revision_conflict'}};
        const next=structuredClone(relationship);next.status='active';next.revision++;
        this.persistRelationship(next);this.relationships.set(relationshipId,next);
        const result={status:200,body:{relationship:structuredClone(next)}};
        this.persistIdempotent(key,relationshipId,'relationship.resume',result);return result;
      }
      if (method === "POST" && parts.length === 8 && parts[7] === "skip") { const raw = asObject(body); const key = typeof raw?.idempotencyKey === "string" ? raw.idempotencyKey.trim() : ""; if (!key || key.length > 200) return { status: 422, body: { code: "invalid_idempotency_key", message: "a bounded idempotencyKey is required" } }; const replay = this.idempotentReplay(key, relationshipId, "relationship.skip"); if (replay) return replay; if (typeof raw?.expectedRevision !== "number" || raw.expectedRevision !== relationship.revision) return { status: 409, body: { code: "relationship_revision_conflict", message: "relationship is stale or missing its expected revision" } }; relationship.status = "skipped"; relationship.revision += 1; this.persistRelationship(relationship); const result = { status: 200, body: { relationship: structuredClone(relationship), skipped: true } }; this.persistIdempotent(key, relationshipId, "relationship.skip", result); return result; }
      if (method === "POST" && parts.length === 8 && parts[7] === "candidates") { const raw = asObject(body); const key = typeof raw?.idempotencyKey === "string" ? raw.idempotencyKey.trim() : ""; if (!key || key.length > 200) return { status: 422, body: { code: "invalid_idempotency_key", message: "a bounded idempotencyKey is required" } }; const replay = this.idempotentReplay(key, relationshipId, "relationship.candidate.create"); if (replay) return replay; if (typeof raw?.expectedRevision !== "number" || raw.expectedRevision !== relationship.revision) return { status: 409, body: { code: "relationship_revision_conflict", message: "relationship is stale or missing its expected revision" } }; const content = typeof raw?.content === "string" ? raw.content.trim() : ""; const source = typeof raw?.source === "string" ? raw.source.trim() : ""; const sourceFamily = typeof raw?.sourceFamily === "string" ? raw.sourceFamily.trim() : ""; const uncertainty = raw?.uncertainty; if (!content || content.length > 4000 || !source || !sourceFamily || !["low", "medium", "high"].includes(String(uncertainty))) return { status: 422, body: { code: "invalid_relationship_candidate", message: "content, source, sourceFamily and uncertainty are required" } }; if (raw?.contextUse !== undefined && !["baseline","correction","relevant"].includes(String(raw.contextUse))) return { status: 422, body: { code: "invalid_context_lane" } }; if (raw?.category !== undefined && !recordCategories.includes(raw.category as typeof recordCategories[number])) return {status:422,body:{code:"unsupported_record_category"}}; if (relationship.candidates.length >= 256) return {status:409,body:{code:"relationship_capacity"}}; if (raw?.eventAt != null && (typeof raw.eventAt !== "string" || !Number.isFinite(Date.parse(raw.eventAt)))) return {status:422,body:{code:"invalid_event_date"}};
        const candidate: RelationshipCandidate = { category: raw?.category as RelationshipRecord["category"] ?? "declaration", assertedBy: actualActor,
          ...(actualActor!==actor?{administrativeOrigin:true}:{}), createdAt: new Date().toISOString(), eventAt: typeof raw?.eventAt === "string" ? raw.eventAt : null, sensitivity: raw?.sensitivity === "sensitive" ? "sensitive" : "personal", evidenceBasis: raw?.category === "hypothesis" ? "modelInference" : "userDeclaration", trainingExcluded: true, audience: "authenticatedSession", contextUse: raw?.contextUse as RelationshipCandidate["contextUse"] ?? "relevant", candidateId: randomUUID(), content, source, sourceFamily:actualActor===actor?sourceFamily:'administrative:'+actualActor, uncertainty: uncertainty as RelationshipCandidate["uncertainty"], status: "pending", revision: 1 }; relationship.candidates.push(candidate); relationship.revision += 1; this.persistRelationship(relationship); const result = { status: 201, body: { candidate: structuredClone(candidate), relationshipRevision: relationship.revision } }; this.persistIdempotent(key, relationshipId, "relationship.candidate.create", result); return result; }
      if (method === "POST" && parts.length === 8 && parts[7] === "configurations" && asObject(body)?.action === "reset") { const raw = asObject(body); const key = typeof raw?.idempotencyKey === "string" ? raw.idempotencyKey.trim() : ""; if (!key || key.length > 200) return { status: 422, body: { code: "invalid_idempotency_key", message: "a bounded idempotencyKey is required" } }; const replay = this.idempotentReplay(key, relationshipId, "relationship.configuration.reset"); if (replay) return replay; const configurations = [...this.relationshipConfigurations.values()].filter((item) => item.relationshipId === relationshipId).sort((a, b) => a.revision - b.revision); if(configurations.length>=128)return {status:409,body:{code:"configuration_capacity"}}; const active = configurations.find((item) => item.status === "active"); const configuration: RelationshipConfiguration = { name: "Known Good Balanced", basisActiveConfigurationId: active?.configurationId ?? null, configurationId: randomUUID(), relationshipId, revision: (configurations.at(-1)?.revision ?? 0) + 1, status: "draft", preset: "balanced", controls: { ...relationshipControlDefaults }, createdAt: new Date().toISOString(), createdBy: actor, supersedes: active?.configurationId }; this.relationshipConfigurations.set(configuration.configurationId, configuration); this.persistRelationshipConfiguration(configuration); const result = { status: 201, body: { configuration: structuredClone(configuration), resetTo: "balanced-v1", previewOnly: true, requiresActivation: true } }; this.persistIdempotent(key, relationshipId, "relationship.configuration.reset", result); return result; }
      const configurationId = parts[8]; const configuration = configurationId ? this.relationshipConfigurations.get(configurationId) : undefined;
      if(configuration?.quarantined&&method!=="GET")return {status:409,body:{code:"configuration_source_quarantined"}};
      if(configuration && configuration.relationshipId===relationshipId && method==="GET" && parts.length===10 && parts[9]==="preview") { const active=[...this.relationshipConfigurations.values()].find(item=>item.relationshipId===relationshipId&&item.status==="active");return {status:200,body:{configuration:structuredClone(configuration),previewOnly:true,activeStateChanged:false,activeConfigurationId:active?.configurationId??null,basisCurrent:configuration.basisActiveConfigurationId===(active?.configurationId??null),changes:Object.entries(configuration.controls).filter(([key,value])=>value!==(active?.controls[key]??relationshipControlDefaults[key])).map(([key,value])=>({key,from:active?.controls[key]??relationshipControlDefaults[key],to:value})),controls:relationshipControlInventory()}}; }
      if (configuration && configuration.relationshipId === relationshipId && method === "POST" && parts.length === 10 && parts[9] === "activate") { const raw = asObject(body); const key = typeof raw?.idempotencyKey === "string" ? raw.idempotencyKey.trim() : ""; const operation = `relationship.configuration.activate:${configuration.configurationId}`; if (!key || key.length > 200) return { status: 422, body: { code: "invalid_idempotency_key", message: "a bounded idempotencyKey is required" } }; const replay = this.idempotentReplay(key, relationshipId, operation); if (replay) return replay; const expectedRevision = raw?.expectedRevision; if(configuration.derivedLabId){const lab=[relationship.lab,...(relationship.labHistory??[])].find(l=>l?.experimentId===configuration.derivedLabId);if(!lab?.sourceSnapshot||lab.status!=="promoted"||lab.sourceSnapshot.boundary!==this.labBoundary(relationship))return {status:409,body:{code:"lab_dependencies_changed"}};} if(configuration.derivedInsightId){const insight=relationship.insights?.find(i=>i.insightId===configuration.derivedInsightId);if(!insight||insight.status!=="accepted"||insight.sourceRevision!==relationship.revision||JSON.stringify(insight.sourceRefs)!==JSON.stringify(insightRefs(relationship)))return {status:409,body:{code:"insight_dependencies_changed",message:"Derived draft is stale or reversed; rerun normal review"}};} if (typeof expectedRevision !== "number" || expectedRevision !== configuration.revision || configuration.status !== "draft") return { status: 409, body: { code: "relationship_configuration_conflict", message: "configuration is stale or not a draft" } }; const current = [...this.relationshipConfigurations.values()].find(item=>item.relationshipId===relationshipId&&item.status==="active");
        if(configuration.basisActiveConfigurationId === undefined || configuration.basisActiveConfigurationId !== (current?.configurationId ?? null)) return {status:409,body:{code:"configuration_basis_stale",message:"Active settings changed after this draft was prepared; create a new reviewed draft."}};
        if(JSON.stringify(configuration.extensions?.understanding?.assistantDiscoveryPreference)!==JSON.stringify(current?.extensions?.understanding?.assistantDiscoveryPreference))return {status:409,body:{code:'discovery_preference_review_required',message:'Change assistant discovery preferences through their private Discovery review workflow.'}};
        if (configuration.extensions && Object.keys(configuration.extensions).length) { if (JSON.stringify(configuration.extensions) !== JSON.stringify(current?.extensions ?? {}) && raw?.confirmed !== true) return {status:409,body:{code:"extension_confirmation_required",message:"Preview and activate changed Initiative or Discovery settings in their versioned review workflow."}}; const denial = this.extensionActivationDenial(configuration, relationship); if(denial)return {status:409,body:{code:"configuration_policy_denied",message:denial}}; }
        const next={...configuration,status:"active" as const}, previous=current?{...current,status:"superseded" as const}:null;
        const result={status:200,body:{configuration:structuredClone(next),active:true}};
        this.database.transaction(tx=>{const actual=tx.get<{id:string}>("SELECT configuration_id AS id FROM assistant_relationship_configurations WHERE relationship_id=? AND json_extract(payload_json,'$.status')='active'",relationshipId);if((actual?.id??null)!==configuration.basisActiveConfigurationId)throw new AuthenticationError(409,"configuration_basis_stale");if(previous)tx.run("UPDATE assistant_relationship_configurations SET payload_json=? WHERE configuration_id=?",JSON.stringify(previous),previous.configurationId);tx.run("UPDATE assistant_relationship_configurations SET payload_json=? WHERE configuration_id=?",JSON.stringify(next),next.configurationId);tx.run("INSERT INTO assistant_relationship_idempotency (idempotency_key,relationship_id,operation,response_json) VALUES (?,?,?,?)",key,relationshipId,operation,JSON.stringify(result));});
        if(previous)this.relationshipConfigurations.set(previous.configurationId,previous);this.relationshipConfigurations.set(next.configurationId,next);this.preparedCache.invalidateDependencies([relationshipId]);return result; }
      if (configuration && configuration.relationshipId === relationshipId && method === "POST" && parts.length === 10 && parts[9] === "rollback") { const raw = asObject(body); const key = typeof raw?.idempotencyKey === "string" ? raw.idempotencyKey.trim() : ""; const operation = `relationship.configuration.rollback:${configuration.configurationId}`; if (!key || key.length > 200) return { status: 422, body: { code: "invalid_idempotency_key", message: "a bounded idempotencyKey is required" } }; const replay = this.idempotentReplay(key, relationshipId, operation); if (replay) return replay; const expectedRevision = raw?.expectedRevision; if (typeof expectedRevision !== "number" || expectedRevision !== configuration.revision || configuration.status !== "superseded") return { status: 409, body: { code: "relationship_configuration_conflict", message: "only the current superseded revision can be rolled back" } }; const configurations = [...this.relationshipConfigurations.values()].filter((item) => item.relationshipId === relationshipId); if(configurations.length>=128)return {status:409,body:{code:"configuration_capacity"}}; const draft: RelationshipConfiguration = { ...structuredClone(configuration), name: `Rollback to ${configuration.name ?? configuration.revision}`, extensions: structuredClone(configuration.extensions ?? {}), restoredFrom: configuration.configurationId, basisActiveConfigurationId: configurations.find(item=>item.status==="active")?.configurationId ?? null, configurationId: randomUUID(), revision: Math.max(0,...configurations.map(item=>item.revision)) + 1, status: "draft", createdAt: new Date().toISOString(), createdBy: actor, supersedes: configuration.configurationId }; this.relationshipConfigurations.set(draft.configurationId, draft); this.persistRelationshipConfiguration(draft); const result = { status: 201, body: { configuration: structuredClone(draft), rollbackOf: configuration.configurationId, previewOnly: true, requiresActivation: true } }; this.persistIdempotent(key, relationshipId, operation, result); return result; }
      const candidateId = parts[8]; const candidate = relationship.candidates.find((item) => item.candidateId === candidateId);
      if (!candidate && parts[7] !== "insights" && parts[7] !== "feedback" && parts[7] !== "lab") return { status: 404, body: { code: "not_found", message: "candidate not found" } };
      if (candidate && method === "POST" && parts.length === 10 && parts[9] === "decision") { const raw = asObject(body); const key = typeof raw?.idempotencyKey === "string" ? raw.idempotencyKey.trim() : ""; const operation = `relationship.candidate.decision:${candidate.candidateId}`; const decision = raw?.decision; const expectedRevision = raw?.expectedRevision; if (!key || key.length > 200) return { status: 422, body: { code: "invalid_idempotency_key", message: "a bounded idempotencyKey is required" } }; const replay = this.idempotentReplay(key, relationshipId, operation); if (replay) return replay; if ((decision !== "approved" && decision !== "rejected") || typeof expectedRevision !== "number" || expectedRevision !== relationship.revision) return { status: 409, body: { code: "relationship_revision_conflict", message: "candidate decision is stale or invalid" } }; if (candidate.status !== "pending") return { status: 409, body: { code: "candidate_already_decided", message: "candidate is already decided" } }; candidate.status = decision; candidate.revision += 1; if(decision==="approved")relationship.status="active"; candidate.history=[...(candidate.history??[]),{operation:`review:${decision}`,actor:actualActor,at:new Date().toISOString(),revision:candidate.revision,relatedIds:[]}]; relationship.revision += 1; this.persistRelationship(relationship); const result = { status: 200, body: { candidate: structuredClone(candidate), relationshipRevision: relationship.revision } }; this.persistIdempotent(key, relationshipId, operation, result); return result; }
      if(parts[7]==="insights"&&method==="GET"&&parts.length===8) return {status:200,body:{relationshipId,insights:structuredClone(relationship.insights??[]),feedback:structuredClone(relationship.feedback??[]),job:structuredClone(relationship.insightJob??null)}};
      if(parts[7]==="insights"&&method==="POST"&&parts.length===8){
        if(relationship.insightJob?.status==="queued"||this.insightTasks.size>=2||(relationship.insights?.length??0)>123)return {status:409,body:{code:"insight_capacity",message:"Wait for or cancel an admitted analysis"}};
        const active=[...this.relationshipConfigurations.values()].find(c=>c.relationshipId===relationshipId&&c.status==="active"),snapshot={relationshipId,revision:relationship.revision,candidates:structuredClone(relationship.candidates.filter(r=>!r.processingRevoked&&!this.recovery.denied(actor,relationshipId,r.candidateId))),feedback:structuredClone(relationship.feedback??[])},job:InsightJob={jobId:randomUUID(),revision:1,status:"queued",sourceRefs:insightRefs(relationship),sourceRevision:relationship.revision,basisActiveConfigurationId:active?.configurationId??null,createdAt:new Date().toISOString(),limits:{records:256,feedback:256,proposals:5,providerCalls:0,durationMs:2000}};
        relationship.insightJob=job;this.persistRelationship(relationship);this.scheduleInsightJob(relationshipId,snapshot,job,authorizationCurrent);
        return {status:202,body:{relationshipId,job:structuredClone(job),insights:[],activeStateChanged:false}};
      }
      if(parts[7]==="insights"&&parts[8]==="cancel"&&method==="POST"&&parts.length===9){const job=relationship.insightJob;if(!job||job.status!=="queued"||asObject(body)?.expectedRevision!==job.revision)return {status:409,body:{code:"insight_job_conflict"}};job.status="cancelled";job.revision++;this.persistRelationship(relationship);return {status:200,body:{job:structuredClone(job)}};}
      if(parts[7]==="feedback"&&method==="POST"&&parts.length===8){const raw=asObject(body),kind=raw?.kind,target=relationship.candidates.find(c=>c.candidateId===raw?.targetId);if(!target||target.status==="forgotten")return {status:404,body:{code:"feedback_target_unavailable"}};if(raw?.expectedTargetRevision!==target.revision)return {status:409,body:{code:"feedback_target_changed"}};if(!["reaffirmation","correction","helpfulness","style","salience"].includes(String(kind))||(raw?.value!==undefined&&(typeof raw.value!=="string"||raw.value.length>500)))return {status:422,body:{code:"invalid_relationship_feedback"}};if((relationship.feedback?.length??0)>=256)return {status:409,body:{code:"feedback_capacity"}};
        const feedback:RelationshipFeedback={feedbackId:randomUUID(),targetId:target.candidateId,targetRevision:target.revision,kind:kind as RelationshipFeedback["kind"],attributedBy:actualActor,sourceFamily:target.sourceFamily,...(typeof raw?.value==="string"?{value:raw.value}:{}),affects:kind==="reaffirmation"||kind==="correction"?"evidence":kind==="salience"?"salience":"communication",independentSupport:false,createdAt:new Date().toISOString()};relationship.feedback=[...(relationship.feedback??[]),feedback];this.persistRelationship(relationship);return {status:201,body:{feedback:structuredClone(feedback),activeStateChanged:false,supportChanged:false,reviewRequired:kind==="correction",limitation:"Attributed feedback does not create independent corroboration or training consent; factual corrections use record review."}};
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
    if (method === "POST" && parts[5] === "import" && parts.length === 6) {
      const raw=asObject(body),latest=profiles.at(-1),activeProfile=profiles.find(p=>p.status==="active")??null;
      if(raw?.schemaVersion!=="1.0.0" || raw.dataScope!=="assistant-profiles" || raw.assistantId!==assistantId || !latest)
        return {status:422,body:{code:"invalid_profile_import",message:"Choose a profile definition for the selected Assistant."}};
      let definition:Record<string,unknown>;
      try {definition=importedDefinition(raw,latest);}
      catch (error) {return {status:422,body:{code:"invalid_profile_import",message:error instanceof Error?error.message:"Invalid profile definition."}};}
      const embedded=asObject(raw.profile);
      if([raw.expectedRevision,embedded?.expectedRevision].some(value=>value!==undefined && value!==latest.revision) ||
        [raw.expectedActiveRevision,embedded?.expectedActiveRevision].some(value=>value!==undefined && value!==(activeProfile?.revision??null)))
        return {status:409,body:{code:"revision_conflict",message:"The Assistant changed. Reopen the profile and review the file again."}};
      const draft=profileFor(assistantId,randomUUID(),latest.revision+1,definition,actor);
      return {status:200,body:{assistantId,previewOnly:true,imported:true,draft,activeProfile,changedFields:profileDiff(latest,draft)}};
    }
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
          const validated: MemoryRecord[] = records.map((value) => { const record = asObject(value); const lifecycle = asObject(record?.lifecycle); const lifecycleStatus = lifecycle?.status; const lifecycleRevision = lifecycle?.revision; const allowedStatuses = new Set(["candidate", "active", "superseded", "invalidated", "contradicted"]); const allowed = ["id", "assistantId", "content", "provenance", "lifecycle", "createdAt"]; if (!record || Object.keys(record).some((key) => !allowed.includes(key)) || record.assistantId !== assistantId || typeof record.id !== "string" || typeof record.content !== "string" || !record.content.trim() || record.content.length > 4_000 || !asObject(record.provenance) || !lifecycle || typeof lifecycleStatus !== "string" || !allowedStatuses.has(lifecycleStatus) || typeof lifecycleRevision !== "number" || !Number.isInteger(lifecycleRevision) || lifecycleRevision < 1 || typeof record.createdAt !== "string" || !record.createdAt.endsWith("Z")) throw new Error("memory import contains an invalid or foreign record"); assertSafeImportData(record.provenance); assertSafeImportData(lifecycle);if(this.recovery.referencesDenied(actor,record.provenance))throw new Error("Imported source lineage is revoked"); return { ...record, provenance: { source: "authenticated-file-import", actor,actorId:actualActor,effectiveUserId:actor,administrativeOrigin:actualActor!==actor, importedProvenance: record.provenance, importedLifecycle: lifecycle }, lifecycle: { status: "candidate", revision: 1 } } as unknown as MemoryRecord; });
          this.memories.saveMany(validated);
        } catch (error) { return { status: 422, body: { code: "invalid_memory_import", message: error instanceof Error ? error.message : "memory import failed" } }; }
        return { status: 201, body: { assistantId, imported: records.length, status: "candidate", reviewRequired: true, dataScope: "assistant-memories" } };
      }
      if (method === "POST" && parts.length === 7 && parts[6] === "search") { const raw = asObject(body); const query = typeof raw?.query === "string" ? raw.query : ""; const suppliedLimit = raw?.limit; if (suppliedLimit !== undefined && (typeof suppliedLimit !== "number" || !Number.isInteger(suppliedLimit) || suppliedLimit < 1 || suppliedLimit > 100)) return { status: 422, body: { code: "invalid_search", message: "limit must be an integer between 1 and 100" } }; const limit = suppliedLimit === undefined ? 20 : suppliedLimit; return query.trim() ? { status: 200, body: { assistantId, query, memories: this.memories.search(assistantId, query, limit).filter(m=>!m.provenance.actor||m.provenance.actor===actor) } } : { status: 422, body: { code: "invalid_search", message: "query is required" } }; }
      if (method === "GET" && parts.length === 8 && parts[7] === "history") { const memoryId = parts[6]; if (!memoryId) return { status: 422, body: { code: "invalid_request", message: "memory id required" } }; if (!this.memories.get(assistantId, memoryId)) return { status: 404, body: { code: "not_found", message: "memory not found" } }; return { status: 200, body: { assistantId, memoryId, history: this.memories.history(assistantId, memoryId) } }; }
      if (method === "POST" && parts.length === 8 && parts[7] === "correction") { if(target?.provenance.visualEpisodeId)return {status:422,body:{code:"visual_source_correction_unavailable",message:"Visual observation correction needs its source-aware path; use Forget to remove this observation."}}; const raw = asObject(body); if (Number.isInteger(raw?.applyRevision) && Number.isInteger(raw?.expectedRevision) && parts[6]) { try {
          const current=this.memories.get(assistantId,parts[6]),proposal=this.memories.history(assistantId,parts[6]).filter(e=>e.eventType==="correctionProposed").at(-1);if(!current||current.lifecycle.revision!==raw!.expectedRevision||!["active","candidate"].includes(String(current.lifecycle.status))||proposal?.revision!==raw!.applyRevision)throw new Error("Stale correction");
          const rel=this.resolveRelationship(assistantId,undefined,actor)??{relationshipId:`assistant-memory:${assistantId}:${actor}`,assistantId,userId:actor,revision:0,status:"active" as const,candidates:[]};
          const intent=current.provenance.actor===actor?this.recovery.journal.admit(this.recovery.prepare(rel,{action:"revoke-processing",expectedRevision:rel.revision,idempotencyKey:`memory-correction:${parts[6]}:${raw!.applyRevision}`,targets:[{kind:"memory",id:parts[6],revision:raw!.expectedRevision}]},{memoryId:parts[6],proposalRevision:raw!.applyRevision as number})):undefined;
          const memory=this.memories.applyCorrection(assistantId,parts[6],raw!.applyRevision as number,raw!.expectedRevision as number,actor,actualActor);if(intent){this.recovery.apply(intent);this.reloadRecovery();}return {status:200,body:{memory,applied:true,originalRetained:true}};
        } catch { return { status: 409, body: { code: "correction_conflict", message: "Correction or source changed; review the current history" } }; } } const proposedContent = typeof raw?.content === "string" ? raw.content.trim() : ""; const memoryId = parts[6]; const current = memoryId ? this.memories.get(assistantId, memoryId) : undefined; if (!memoryId || !proposedContent || proposedContent.length > 4_000 || current?.content === proposedContent) return { status: 422, body: { code: "invalid_correction", message: "correction must contain changed content between 1 and 4000 characters" } }; const event = this.memories.proposeCorrection(assistantId, memoryId, proposedContent, actualActor); return event ? { status: 202, body: { event, applied: false, reviewRequired: true } } : { status: 404, body: { code: "not_found", message: "memory not found" } }; }
      if (method === "POST" && parts.length === 8 && parts[7] === "lifecycle") {
        const raw = asObject(body); const status = typeof raw?.status === "string" ? raw.status : ""; const expectedRevision = raw?.expectedRevision; const memoryId = parts[6];
        if (!memoryId || !status) return { status: 422, body: { code: "invalid_memory_transition", message: "memory id and lifecycle status are required" } };
        if (expectedRevision !== undefined && (typeof expectedRevision !== "number" || !Number.isInteger(expectedRevision) || expectedRevision < 1)) return { status: 422, body: { code: "invalid_memory_transition", message: "expectedRevision must be a positive integer" } };
        try { const memory = this.memories.transition(assistantId, memoryId, status, actor, typeof raw?.reason === "string" ? raw.reason : undefined, expectedRevision === undefined ? undefined : typeof expectedRevision === "number" ? expectedRevision : NaN,actualActor); return memory ? { status: 200, body: { memory, historyAppended: true } } : { status: 404, body: { code: "not_found", message: "memory not found" } }; }
        catch (error) { const message = error instanceof Error ? error.message : "invalid memory transition"; const conflict = message.includes("conflict") || message.includes("lifecycle transition"); return { status: conflict ? 409 : 422, body: { code: message.includes("conflict") ? "memory_revision_conflict" : conflict ? "memory_lifecycle_conflict" : "invalid_memory_transition", message } }; }
      }
      if (method !== "POST" || parts.length !== 6) return { status: 404, body: { code: "not_found", message: "memory operation not found" } };
      const raw = asObject(body); const content = typeof raw?.content === "string" ? raw.content.trim() : "";
      if (!content || content.length > 4_000) return { status: 422, body: { code: "invalid_memory", message: "content must be between 1 and 4000 characters" } };
      const memory: MemoryRecord = { id: randomUUID(), assistantId, content, provenance: { source: "authenticated-administration", actor,actorId:actualActor,effectiveUserId:actor,administrativeOrigin:actualActor!==actor }, lifecycle: { status: "candidate", revision: 1 }, createdAt: new Date().toISOString() };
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
    if (method === "POST" && parts[5] === "rollback" && parts.length === 6) { const raw = asObject(body);
      if (raw?.expectedRevision!==undefined && raw.expectedRevision!==profiles.at(-1)?.revision)
        return {status:409,body:{code:"revision_conflict",message:"Review the latest draft before rolling back."}};
      const profileId = typeof raw?.profileId === "string" ? raw.profileId : ""; const expectedActiveRevision = raw?.expectedActiveRevision; const target = profileId ? this.profiles.get(profileId) : undefined; const active = profiles.find((profile) => profile.status === "active"); if (!profileId || !target || target.assistantId !== assistantId || target.status !== "superseded") return { status: 404, body: { code: "not_found", message: "superseded profile not found for Assistant" } }; if (!(expectedActiveRevision === null || (typeof expectedActiveRevision === "number" && Number.isInteger(expectedActiveRevision) && expectedActiveRevision >= 1))) return { status: 422, body: { code: "invalid_rollback", message: "expectedActiveRevision must be null or a positive integer" } }; if ((active?.revision ?? null) !== expectedActiveRevision) return { status: 409, body: { code: "revision_conflict", message: "active profile revision is stale" } }; const draft = profileFor(assistantId, randomUUID(), (profiles.at(-1)?.revision ?? 0) + 1, target, actor); draft.rollbackOf = profileId; try { this.profiles.create(draft); } catch (error) { return { status: 409, body: { code: "revision_conflict", message: error instanceof Error ? error.message : "rollback draft could not be created" } }; } return { status: 201, body: { assistantId, previewOnly: false, requiresActivation: true, rollbackOf: profileId, profile: draft } }; }
    if (method === "GET" && parts.length === 5) return { status: 200, body: { assistantId, profiles, activeProfile: profiles.find((profile) => profile.status === "active") ?? null } };
    if (method === "POST" && parts[5] === "preview") { const latest = profiles[profiles.length - 1]; const expected = input.expectedRevision; if (expected !== undefined && (!Number.isInteger(expected) || expected !== (latest?.revision ?? 0))) return { status: 409, body: { code: "revision_conflict", message: "draft revision is stale" } }; const draft = profileFor(assistantId, randomUUID(), (latest?.revision ?? 0) + 1, input, actor); return { status: 200, body: { previewOnly: true, activeProfile: profiles.find((profile) => profile.status === "active") ?? null, draft, changedFields: profileDiff(latest ?? null, draft) } };
    }
    if (method === "POST" && parts[5] === "revisions" && input.expectedActiveRevision!==undefined &&
        input.expectedActiveRevision!==(profiles.find(p=>p.status==="active")?.revision??null))
      return {status:409,body:{code:"revision_conflict",message:"The active profile changed. Review the current revision before saving."}};
    if (method === "POST" && parts[5] === "revisions") { const latest = profiles[profiles.length - 1]; const expected = input.expectedRevision; if (expected !== undefined && (!Number.isInteger(expected) || expected !== (latest?.revision ?? 0))) return { status: 409, body: { code: "revision_conflict", message: "draft revision is stale" } }; const profile = profileFor(assistantId, randomUUID(), (latest?.revision ?? 0) + 1, input, actor); try { this.profiles.create(profile); } catch (error) { return { status: 409, body: { code: "revision_conflict", message: error instanceof Error ? error.message : "revision could not be created" } }; } return { status: 201, body: { profile } }; }
    if (method === "POST" && parts[5] === "activate") { const profileId = typeof input?.profileId === "string" ? input.profileId : ""; const expectedValue = input?.expectedActiveRevision; const expected = expectedValue === undefined || expectedValue === null || (typeof expectedValue === "number" && Number.isInteger(expectedValue) && expectedValue >= 1) ? expectedValue === undefined || expectedValue === null ? null : expectedValue : undefined; if (!profileId) return { status: 422, body: { code: "invalid_request", message: "profileId is required" } }; if (expected === undefined) return { status: 422, body: { code: "invalid_request", message: "expectedActiveRevision must be null or a positive integer" } }; const candidate = this.profiles.get(profileId); if (!candidate || candidate.assistantId !== assistantId) return { status: 404, body: { code: "not_found", message: "profile not found for Assistant" } }; try { return { status: 200, body: { profile: this.profiles.activate(profileId, expected, actor, typeof input?.reason === "string" ? input.reason : "Activated from control panel", new Date().toISOString()) } }; } catch (error) { const message = error instanceof Error ? error.message : "activation failed"; return { status: message.includes("conflict") ? 409 : 422, body: { code: message.includes("conflict") ? "revision_conflict" : "invalid_request", message } }; } }
    if (method === "GET" && parts[5] === "export") return { status: 200, body: { schemaVersion: "1.0.0", dataScope: "assistant-profiles", assistantId, exportedAt: new Date().toISOString(), profiles } };
    return { status: 404, body: { code: "not_found", message: "admin operation not found" } };
  }
}
const historyEndpointRegistrySql = 'SELECT configuration_revision,endpoint_class,ownership,health,profile_json FROM interaction_endpoints WHERE endpoint_id=?';
const historyEndpointBindingSql = 'SELECT 1 FROM endpoint_bindings WHERE principal_id=? AND endpoint_id=?';

export class LifestreamServer {
  private readonly assistantUiRuntime:AssistantUiRuntime|undefined;
  private readonly expectedMigrationIds:number[];
  private readonly conversationDelivery:boolean;
  private readonly objectStorage:boolean;
  private readonly experienceHistoryIndex:boolean;
  private readonly objectOptions:PwceObjectOptions|undefined;
  private objectRuntime:ObjectAssistanceRuntime|undefined;
  private readonly visualAppearance:boolean;
  private readonly researchSchemaPlan:boolean;
  private readonly messageReactionSchemaPlan:boolean;
  private readonly messageReactionCombinedSchemaPlan:boolean;
  private readonly discoverySchemaPlan:boolean;
  private readonly emailOptions: EmailSignalOptions | undefined;
  private emailSignal: EmailSignalService | undefined;
  private assertResearchMigrationPlan(database:Database){if(!this.researchSchemaPlan&&database.connection.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get()&&database.connection.prepare('SELECT 1 FROM schema_migrations WHERE id=96').get())throw Error('research_migration_plan_required');}
  private assertHostMigrationInventory(database:Database){
    this.assertResearchMigrationPlan(database);
    if(this.calendarBasicSchemaPlan)assertCalendarMigrationInventory(database,this.calendarPolicySchemaPlan,
      this.calendarConsentSchemaPlan,this.personalLists,this.researchSchemaPlan,this.messageReactionCombinedSchemaPlan,
      this.discoverySchemaPlan,!!this.emailOptions,this.conversationDelivery,this.visualAppearance,this.objectStorage,this.experienceHistoryIndex);
    if(this.healthConsentSchemaPlan)assertHealthConsentMigrationInventory(database,this.researchSchemaPlan,this.conversationDelivery,this.visualAppearance,this.objectStorage,this.experienceHistoryIndex);
  }
  private migrationPlan(){const base=this.calendarBasicSchemaPlan?loadCalendarBasicMigrations(this.calendarPolicySchemaPlan,this.calendarConsentSchemaPlan,this.personalLists):this.healthBasicSchemaPlan?(this.healthConsentSchemaPlan?loadHealthConsentMigrations():loadHealthBasicMigrations()):(this.personalLists?loadMigrations():loadCoreMigrations());const research=this.researchSchemaPlan?loadResearchMigrations(base):base;const reactions=this.messageReactionSchemaPlan?loadMessageReactionMigrations(research,this.messageReactionCombinedSchemaPlan):research;const discovery=this.discoverySchemaPlan?loadDiscoveryMigrations(reactions):reactions;const email=this.emailOptions?loadEmailSignalMigrations(discovery):discovery;const delivery=this.conversationDelivery?loadConversationDeliveryMigrations(email):email;
    const appearance=this.visualAppearance?loadVisualAppearanceMigrations(delivery):delivery;
    const objects=this.objectStorage?loadObjectAssistanceMigrations(appearance):appearance;
    return this.experienceHistoryIndex?loadExperienceHistoryMigrations(objects):objects;
  }
  private readonly visualInput:VisualInputHost;
  private readonly localAuth: LocalAuthentication | undefined;
  private gameHost: GameHostPort | undefined;
  private ubuntuGameBackend:(ReturnType<typeof createUbuntuGameBackend>&{nextRun?:(actor:any)=>Promise<any>;selectedRunId?:string})|undefined;
  private dedicatedCtPrivateCapture:ReturnType<typeof createCtPrivateRequestCapture>;
  private ordinaryCtPrivateCapture:(NonNullable<ReturnType<typeof createCtPrivateRequestCapture>>&{forInteraction?:(id:string)=>NonNullable<ReturnType<typeof createCtPrivateRequestCapture>>})|undefined;
  private ordinaryGameControllerReconcile:((actor:GameHostActor)=>void)|undefined;
  private ordinaryCtCaptureSessionScoped=false;
  private ordinaryCtCaptureFactory:ReturnType<typeof createOrdinaryCtCaptureFactory>|undefined;
  private ordinaryCtCaptureSelection:Readonly<{runId:string;profile:Readonly<{profileId:string;revision:number}>}>|undefined;
  /** Trusted pre-start local capture only. Legacy receipt jobId equals this
   * selected ordinary runId; it creates no job, evidence owner or authority. */
  configureOrdinaryCtPrivateRequestCapture(options:CtPrivateCaptureOptions){
    const selected=this.ordinaryCtCaptureSelection;
    if(this.listening||!this.ubuntuGameBackend||!selected||this.ordinaryCtPrivateCapture||this.dedicatedCtPrivateCapture||this.dedicatedCtEvidence||options?.runId!==selected.runId||options?.jobId!==selected.runId)throw Error('CT private capture selection unavailable');
    this.ordinaryCtPrivateCapture=createCtPrivateRequestCapture(options);
  }

  /** Optional local diagnostic root; no HTTP/config/environment activation. */
  configureOrdinaryCtPrivateCaptureRoot(directory:string){
    const selected=this.ordinaryCtCaptureSelection;
    if(this.listening||!selected||this.ordinaryCtPrivateCapture||this.ordinaryCtCaptureFactory||this.dedicatedCtPrivateCapture||this.dedicatedCtEvidence)throw Error('CT private capture selection unavailable');
    const factory=createOrdinaryCtCaptureFactory(directory),capture=factory(selected.runId,this.ordinaryCtCaptureSessionScoped);
    this.ordinaryCtCaptureFactory=factory;this.ordinaryCtPrivateCapture=capture;
  }

  /** Trusted local API only, default off; no web/config/environment activation. */
  configureDedicatedCtPrivateRequestCapture(options?:CtPrivateCaptureOptions){
    if(this.dedicatedCtEvidence||this.ordinaryCtPrivateCapture)throw Error('CT private capture configuration unavailable');
    this.dedicatedCtPrivateCapture=createCtPrivateRequestCapture(options);
  }
  private dedicatedCtBrowserOwner:ReturnType<typeof createCtBrowserOwnerRendezvous>|undefined;
  private dedicatedCtStore:DedicatedCtStore|undefined;
  private dedicatedCtTiming:{lifecycle:any;execution:any;isSelected:(value:any,policy:any)=>boolean;binding?:ReturnType<typeof bindGameplayRequest>}|undefined;
  private dedicatedCtActorDiagnosticActive=false;
  private ordinaryCtDiagnosticSeen=new Set<string>();
  private dedicatedCtDiagnostic:((value:any)=>void)|undefined;
  private reportDedicatedCtDiagnostic(phase:string,reason:string,response?:unknown){
    const selected=this.ordinaryCtCaptureSelection,key=phase+':'+reason;
    if(!this.dedicatedCtTiming&&selected&&process.env.LIFESTREAM_TEXT_TIMING_DIAGNOSTICS==='1'&&/^[a-z][a-z0-9_-]{0,63}$/i.test(phase)&&/^[a-z][a-z0-9_-]{0,95}$/i.test(reason)&&this.ordinaryCtDiagnosticSeen.size<12&&!this.ordinaryCtDiagnosticSeen.has(key)){
      this.ordinaryCtDiagnosticSeen.add(key);try{console.info(JSON.stringify({event:'game-runtime-first-refusal',runId:selected.runId,phase,reason,...(response?{responseWitness:gameHostDiagnosticResponse(response)}:{})}));}catch{}
    }
    if(phase==='actor-current'&&!this.dedicatedCtActorDiagnosticActive)return;
    try{this.dedicatedCtDiagnostic?.(Object.freeze({schemaVersion:'ct-runtime-first-cause/1',source:'runtime',phase,reason}));}catch{}
  }
  private authorityHeartbeatProbe(channel:'audience'|'user-context'){
    let last=performance.now(),reported=false;
    return ()=>{const now=performance.now(),elapsedMs=Math.round(now-last);last=now;if(!reported&&elapsedMs>2000&&process.env.LIFESTREAM_TEXT_TIMING_DIAGNOSTICS==='1'){reported=true;try{console.info(JSON.stringify({event:'authority-heartbeat-delayed',channel,elapsedMs,observedAtMs:Date.now()}));}catch{}}};
  }
  private dedicatedCtEvidence:{profile:{profileId:string;revision:number};request:(value:CtRequestProvenance)=>void;response:(value:Readonly<Record<string,unknown>>)=>void;observation?:(value:CtObservationEvidence,bytes:Uint8Array)=>void;nativePreparation?:(value:import('./runtime/ct-wake-handoff.ts').CtWakeHandoffEvidence)=>void;action?:(value:import('./runtime/ct-action-evidence.ts').CtActionEvidence)=>void;diagnostic?:(value:any)=>void;vision?:(value:Readonly<Record<string,unknown>>)=>void}|undefined;
  private nativeObservation:ReturnType<typeof createUbuntuNativeObservation>|undefined;
  private readonly securityAdmin: SecurityAdministration | undefined;
  private readonly integrations:CanonicalIntegration|undefined;
  private readonly githubEnrollment:GitHubEnrollmentHttp|undefined;
  private readonly canonicalDispatch: CanonicalCapabilityDispatch | undefined;
  private readonly pwceJournal: PwceActionJournal | undefined;
  private readonly pwcePreparation: PwceActionPreparation | undefined;
  private readonly canonicalPreparation: CanonicalCapabilityPreparation | undefined;
  private readonly canonicalAuthority: CanonicalAuthorityApi | undefined;
  config: RuntimeConfig; readonly server: Server; readonly host: string; readonly port: number; readonly shutdownDeadlineMs: number;
  private readonly loopbackBrowserOrigin:string|undefined;
  // A socket read can contain a backlog of captured frames. Leave room
  // between their independent access checks for control, Stop and media.
  private readonly audioServer = new WebSocketServer({
    noServer: true, maxPayload: 1_048_576, allowSynchronousEvents: false
  });
  private readonly audioOwnership=new SessionHandoffService();
  private readonly conversationHistory=new ConversationHistory();
  private readonly audience: AudienceCoordinator | undefined;
  private personalAudienceFallback: AudienceCoordinator | undefined;
  // Personal phones use authenticated session intent, separately from room evidence.
  private personalPhoneAudience: AudienceCoordinator | undefined;
  private readonly personalPhoneAccess:Readonly<PersonalPhoneAccessOptions>|undefined;
  private readonly personalPhoneSessions = new Set<string>();
  private readonly personalAudienceSessions = new Set<string>();
  private personalAudienceKey(context: AuthContext): string {return JSON.stringify([context.principalId, context.sessionId]);}
  /** The original configured owner stays global. A fallback is visible only to
   * the actual authenticated sessions that explicitly opted into this route. */
  private audienceFor(context?: AuthContext): AudienceCoordinator | undefined {
    if(context&&readSessionEndpoint(this.database,context.sessionId).endpoint?.endpointClass==='voiceOnly')
      return this.personalAudienceOwner(context);
    if(context&&this.personalPhoneSessions.has(this.personalAudienceKey(context))&&readSessionEndpoint(this.database,context.sessionId).endpoint?.endpointClass==='personalCompanion')return this.personalPhoneAudience;
    return this.audience ?? (context && this.personalAudienceSessions.has(this.personalAudienceKey(context)) ? this.personalAudienceFallback : undefined);
  }
  private personalAudienceOwner(context?:AuthContext): AudienceCoordinator {
    if(context&&this.personalPhoneSessions.has(this.personalAudienceKey(context)))return this.personalPhoneAudience??=new AudienceCoordinator({},()=>this.invalidateRuntimeInputs('audienceChanged'));
    return this.audience ?? (this.personalAudienceFallback ??= new AudienceCoordinator({}, () => this.invalidateRuntimeInputs('audienceChanged')));
  }
  private returningPreferences():ReturningBrowserPreferences {
    const auth=this.localAuth,database=this.database,configuration=this.config,configurationDigest=redactedDigest(this.config);
    if(!auth)throw new AuthenticationError();
    return new ReturningBrowserPreferences(database,{
      assertCurrent:actor=>{auth.assertCurrent(actor as LocalContext,false);if(this.localAuth!==auth||this.database!==database||!canonicalAuthSessionCustody(auth,database)||this.restoreQuarantine||this.profileSwitching||this.state!=='ready'||this.config!==configuration||redactedDigest(this.config)!==configurationDigest)throw new AuthenticationError(403,'returning_context_unavailable');},
      canUseAssistant:(actor,id)=>auth.canUseAssistant(actor as LocalContext,id),
      hasConversationGrant:(actor,id)=>auth.hasConversationGrant(actor as LocalContext,id),
      invalidate:(principalId,endpointId,withdraw)=>{
        invalidateCanonicalSessionCustody(database);
        if(withdraw){
          this.personalAudienceOwner().withdrawSavedBinding(principalId,endpointId);
          const ids=new Set((database.connection.prepare('SELECT s.id FROM sessions s JOIN local_sessions a ON a.session_id=s.id WHERE a.principal_id=? AND s.endpoint_id=?').all(principalId,endpointId) as {id:string}[]).map(row=>row.id));
          for(const fence of this.runtimeFences)if(fence.sessionId&&ids.has(fence.sessionId))fence.abort();
          for(const audio of this.audioSessions)if([...ids].some(id=>audio.belongsTo(id)))audio.close();
        }
        this.invalidateRuntimeInputs('audienceChanged');
      }
    });
  }
  private protectReturning(actor:LocalContext):void {
    const key=this.personalAudienceKey(actor);
    if(this.personalAudienceSessions.has(key))return;
    if(this.personalAudienceSessions.size>=1000)throw new AuthenticationError(429,'personal_session_capacity');
    const owner=this.personalAudienceOwner();owner.reserveReturning(this.audienceIdentity(actor));
    this.personalAudienceSessions.add(key);
  }
  private admitReturning(actor:LocalContext,value:ReturnType<ReturningBrowserPreferences['restore']>):void {
    this.protectReturning(actor);
    if(value.status==='restored')this.personalAudienceOwner().reserveReturning(this.audienceIdentity(actor));
    if(value.status!=='restored'||!value.personalEligible)return;
    const preferences=this.returningPreferences();
    this.personalAudienceOwner().restoreSavedPersonal(this.audienceIdentity(actor),value.policyRevision,
      ()=>preferences.current(actor,value.bindingKey,value.policyRevision,value.endpointId,value.privacyProfile,value.authorityEpoch));
  }
  /** Start text on a new personal desktop only. Visiting administration never
   * changes a saved disclosure, resumes a locked session or enables audio. */
  private openPersonalDesktop(actor:LocalContext, input:unknown, initialize:boolean, resume=false) {
    const browser=returningBrowserInput(input), key=browser.bindingKey, auth=this.localAuth;
    if(!auth || !key || browser.pendingLock || auth.effectiveUser(actor)!==actor.principalId ||
        this.restoreQuarantine || this.profileSwitching || this.state!=='ready')return;
    const preferences=this.returningPreferences(), sessionKey=this.personalAudienceKey(actor);
    if(!this.personalAudienceSessions.has(sessionKey)&&this.personalAudienceSessions.size>=1000)return;
    const initial=readSessionEndpoint(this.database,actor.sessionId);
    if(initialize && initial.revision===0 && !initial.endpoint && !this.sessionEnded(actor.sessionId)){
      // Restore an existing decision through its original owner. A stale or
      // unavailable saved preference must never become a new default.
      if(preferences.read(actor,key))return;
      const prior=this.database.connection.prepare('SELECT e.profile_json AS profile FROM endpoint_bindings b JOIN interaction_endpoints e ON b.endpoint_id=e.endpoint_id WHERE b.principal_id=? AND b.binding_key=?').get(actor.principalId,key);
      if(prior){
        const profile=JSON.parse(String(prior.profile));
        if(profile.privacyClass!=='personal'||profile.endpointClass!=='desktopCompanion'||profile.health!=='healthy'||profile.ownership!=='personal')return;
      }
      reviseSessionEndpoint(this.database,actor.sessionId,{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',endpointClass:'desktopCompanion',bindingKey:key},false,actor.principalId);
    }
    const identity=this.audienceIdentity(actor);
    // The preference owner checks current actor, active session, exact
    // binding, healthy private endpoint and matching settings revision
    // together, including any intervening lock or account change.
    const current=()=>!!identity.endpointId&&preferences.activePersonalDesktop(actor,key,identity.endpointId);
    if(!current())return;
    const owner=this.personalAudienceOwner(actor);
    this.personalAudienceSessions.add(sessionKey);
    return resume ? owner.desktopResume(identity,current) : owner.desktopDefault(identity,current);
  }
  private closePersonalAudienceFallback(): void {
    this.personalAudienceFallback?.close();this.personalAudienceFallback = undefined;this.personalPhoneAudience?.close();this.personalPhoneAudience=undefined;this.personalPhoneSessions.clear();this.personalAudienceSessions.clear();
  }
  private readonly restoreQuarantine: boolean;
  private readonly incidentReview: PwceIncidentClient | undefined;
  private readonly presentationPackages: PresentationPackages;
  private gameHelp:GameHelpRepository|undefined;
  private gameExperience:GameExperienceRepository|undefined;
  private readonly gameMemoryOptions:GameMemoryHostOptions|undefined;
  private gameRuntimeOptions:Readonly<GameRuntimeOptions>|undefined;
  private readonly activeGameRuntimes=new Map<string,AuthenticatedGameRuntime>();
  private automaticMemory: AutomaticMemory;
  private readonly conversationMemoryRecallOptions:Readonly<ConversationMemoryRecallOptions>|undefined;
  private presentationSelection: PresentationSelection;
  private readonly audioSessions = new Set<AudioSession>();
  private initiativeHost:InitiativeHost;
  private dailyPresence:DailyPresence|null=null;
  private readonly presenceConfigurationSupplied:boolean;
  private readonly initiativeDestination:InitiativeDestinationPort|undefined;
  private urgentAttention:UrgentAttentionHost;
  private telegram:TelegramChannelRuntime|undefined;
  private telegramAlerts:TelegramAlerts|undefined;
  private telegramNoticeAuthority:TelegramNoticeAuthority|undefined;
  private telegramAudience:AudienceCoordinator|undefined;
  private telegramBotId:string|undefined;
  private urgentAway:UrgentAwayRuntime|undefined;
  private awayDestinations:UrgentAwayDestination[]=[];
  /** Provisioning preflight for the selected local composition only.
   * This predicate confers no session, observation, task or input grant. */
  desktopEligible(binding:unknown):boolean{
    try{
      const auth=this.localAuth;
      if(!this.desktopConfig||!auth||this.state!=='ready'||this.restoreQuarantine||this.profileSwitching||
        !workspaceRecord('WorkspaceBinding',binding)||readRestoreQuarantine(this.config.storage.databasePath))return false;
      const {installationId,assistantId,effectiveUserId}=binding;
      const authority=auth.administrators.current();
      if(authority.installationId!==installationId||!auth.accountEnabled(effectiveUserId))return false;
      const db=this.database;
      const active=db.readGet("SELECT 1 FROM assistant_profiles WHERE assistant_id=? AND status='active'",assistantId);
      return !!active&&(authority.administrators.includes(effectiveUserId)||
        !!db.readGet('SELECT 1 FROM local_assistant_permissions WHERE principal_id=? AND assistant_id=? AND administer=1',effectiveUserId,assistantId)||
        !!db.readGet('SELECT 1 FROM local_assistant_conversation_permissions WHERE principal_id=? AND assistant_id=?',effectiveUserId,assistantId));
    }catch{return false;}
  }
  private readonly desktopConfig:DesktopConfiguration|undefined;
  private desktop:DesktopHttp|undefined;
  private readonly foregroundSpeech=new Set<symbol>();
  private reserveForSpeech(){
    const ticket=Symbol();
    this.foregroundSpeech.add(ticket);
    this.desktop?.reserve();
    return ()=>{this.foregroundSpeech.delete(ticket);};
  }
  private readonly textProgress=new TextProgress();
  private readonly previewPlayback = new PreviewPlayback();
  private readonly sessionEnvironmentId:string|undefined;
  private sessionHandoff:AuthenticatedSessionHandoff|undefined;
  private readonly roomOptions:RoomDeployment|undefined;
  private roomRuntime:RoomFollowing|undefined;
  private readonly runtimeFences = new Set<{ sessionId?:string; current: () => boolean; abort: () => void }>();
  private readonly controlUiDirectory: string; private readonly profileLoader: (profile: Profile) => RuntimeConfig; private state: HealthState = "starting"; private storageReady = false; private listening = false; private profileSwitching = false; private readonly activeWork = new Set<Promise<unknown>>(); private database: Database; private memories: MemoryRepository; private admin: AssistantAdminApi; private providers: ProviderRegistry; private initiative: RelationalInitiativeCoordinator; private migrationRecords: ReturnType<Database["migrate"]> = [];
  private readonly experienceTestClock:(()=>number)|undefined;
  private experiential:ExperientialLearning|undefined;
  private readonly acknowledgmentPolicy:AcknowledgmentPolicy;
  private readonly acknowledgmentAlignment:(()=>AcknowledgmentAlignment|undefined)|undefined;
  private readonly acknowledgmentRequiresSync:(()=>boolean)|undefined;
  private readonly historyRetentionConfiguration: HistoryRetentionConfiguration;
  private conversationRetentionOwner: ConversationRetentionOwner | undefined;
  private durableConversationRepository: ConversationHistoryRepository | undefined;
  private conversationRecoveryJournal: ConversationRecoveryJournal | undefined;
  private conversationSafetyDirectory: string | undefined;
  /** One original repository per actual DB; no retention approval exists by default. */
  private get durableConversations(): ConversationHistoryRepository {
    if (['draining', 'stopped'].includes(this.state)) throw new HistoryRetentionError('unavailable');
    if (!this.durableConversationRepository) {
      const repository = new ConversationHistoryRepository(this.database, {
        ...(this.conversationRetentionOwner ? {retention: this.conversationRetentionOwner} : {}),
        // Bounded audit wraps statements at prepare time; use its full path in the live context.
        canReusePrivacyInventoryPlans: () => !audit.context()
      });
      if (this.conversationSafetyDirectory) {
        const requireExisting = this.historyRetentionConfiguration.mode === 'localUserConsent' && this.historyRetentionConfiguration.journalInitialization === 'requireExisting';
        this.conversationRecoveryJournal = new ConversationRecoveryJournal(repository, this.conversationSafetyDirectory, requireExisting,this.messageReactionSchemaPlan);
      } else repository.bindPrivacySafety({current: () => false, admit: () => {throw new HistoryRetentionError('unavailable');}, blocked: () => null});
      this.durableConversationRepository = repository;
    }
    return this.durableConversationRepository;
  }
  private initializeConversationHistory(options: ServerOptions): void {
    const configuration = this.historyRetentionConfiguration;
    this.conversationSafetyDirectory = this.localAuth && options.localAuth ? join(options.localAuth.stateDirectory, 'conversation-recovery') : undefined;
    if (configuration.mode === 'disabled'&&!(this.messageReactionSchemaPlan&&this.conversationSafetyDirectory)) return;
    try {
      if(configuration.mode==='disabled'){if(!this.durableConversations.privacyCurrent())throw new HistoryRetentionError('unavailable');return;}
      if (!this.localAuth || !options.localAuth || !options.historyStateRoot) throw new HistoryRetentionError('forbidden');
      if (configuration.mode === 'syntheticOnly' && (this.config.profile !== 'test' || this.config.authority.authentication !== 'local-password' || Object.values(this.config.providers).some(value => value !== 'fixture') || Object.keys(this.config.secretRefs).length !== 0)) throw new HistoryRetentionError('forbidden');
      this.conversationRetentionOwner = new ConversationRetentionOwner({database: this.database, authentication: this.localAuth, authDirectory: options.localAuth.stateDirectory, stateRoot: options.historyStateRoot, configuration, ...(options.localAuth.now ? {now: options.localAuth.now} : {})});
      if (!this.durableConversations.privacyCurrent()) throw new HistoryRetentionError('unavailable');
    } catch (error) {
      this.closeConversationHistory();
      // A refused constructor never leaves a live policy/custody or DB owner.
      void this.automaticMemory.close();
      this.audience?.close();
      this.providers.world?.close();this.providers.pwceCapabilities?.close();
      this.database.close();
      throw error;
    }
  }
  private closeConversationHistory(): void {
    this.conversationRetentionOwner?.close();
    this.durableConversationRepository?.bindPrivacySafety({current: () => false, admit: () => {throw new HistoryRetentionError('unavailable');}, blocked: () => null});
    closeCanonicalAuthSessionCustody(this.localAuth, this.database);
    this.conversationRetentionOwner = undefined;this.durableConversationRepository = undefined;this.conversationRecoveryJournal = undefined;this.conversationSafetyDirectory = undefined;
  }
  private readonly healthImports?:HealthImportQueue;
  private readonly mobileContext:MobileContextService|undefined;
  private readonly healthBasicSchemaPlan:boolean;
  private readonly healthConsentSchemaPlan:boolean;
  private readonly personalLists:boolean;
  private readonly calendarBasicSchemaPlan:boolean;
  private readonly calendarPolicySchemaPlan:boolean;
  private readonly calendarConsentSchemaPlan:boolean;
  private phonePush:ReminderPush|undefined;
  private readonly speechTiming:ServerOptions['speechTiming'];
  private reminderDisplays:ReminderDisplays|undefined;
  private verifiedListSpeaker:VerifiedListSpeaker|undefined;
  private readonly listActions=new ListSurfaceActions();
  private listClock:()=>number=Date.now;
  private reminderHost?:ReminderHost;
  private retireActingSession(principalId:string,sessionId:string):void{
    // The new owner generation is already durable. No other independent
    // sign-in should be disconnected by a change of workspace in this one.
    const steps=[
      ...[...this.runtimeFences].filter(entry=>entry.sessionId===sessionId).map(entry=>()=>entry.abort()),
      ...[...this.audioSessions].filter(audio=>audio.belongsTo(sessionId)).map(audio=>()=>audio.close()),
      ()=>this.desktop?.retire(sessionId),()=>this.initiativeHost?.retireSession(sessionId),()=>this.previewPlayback.retireSession(sessionId),
      ()=>this.conversationHistory.retireSession(sessionId),()=>this.clearAssistantUiSession(principalId,sessionId),
      ()=>this.roomRuntime?.withdraw(sessionId),()=>this.sessionHandoff?.prune(),()=>this.visualInput?.invalidate(sessionId)
    ];
    for(const release of steps)try{release();}catch{/* Release the remaining independent owners. */}
  }
  private clearAssistantUiSession(principalId:string,sessionId:string):void{
    if(!this.assistantUiRuntime)return;
    const moduleUrl=new URL(import.meta.url.endsWith('.ts')?'./runtime/assistant-ui-tools.ts':'./runtime/assistant-ui-tools.js',import.meta.url);
    void import(moduleUrl.href).then((runtime:{clearAssistantUiScope:(scope:{principalId:string;sessionId:string;signal:AbortSignal})=>void})=>runtime.clearAssistantUiScope({principalId,sessionId,signal:AbortSignal.abort()})).catch(()=>{});
  }
  private readonly groundedResearchConfig:GroundedResearchConfiguration|undefined;
  private readonly groundedResearch:ReturnType<typeof composeGroundedResearch>|undefined;
  private readonly groundedTurn:ServerOptions['groundedTurn'];
  constructor(options: ServerOptions) {
    this.desktopConfig=options.desktop;
    if(options.desktop&&(!options.localAuth||options.config.authority.authentication!=='local-password'||
      typeof options.desktop.hosts!=='function'||typeof options.desktop.trustedProxy!=='function'))throw Error('Local account custody and an explicit desktop proxy are required');
    const uiMode=options.assistantUiMode;
    if(uiMode!==undefined&&uiMode!=='enabled'&&uiMode!=='disabled')throw Error('assistant_ui_mode_invalid');
    if(uiMode==='disabled'&&('assistantUiRuntime' in options||Object.hasOwn(process.env,'LIFESTREAM_ASSISTANT_DOCUMENT_ORIGINS')))throw Error('assistant_ui_disabled_configuration_conflict');
    this.groundedTurn=options.groundedTurn;
    const researchConfig=options.groundedResearch??groundedResearchFromEnvironment(process.env.LIFESTREAM_GROUNDED_RESEARCH_CONFIG);
    if(researchConfig){const {read,onLookupReceipt,semanticVerifier,...settings}=researchConfig;this.groundedResearchConfig={...structuredClone(settings),...(read?{read}:{}),semanticVerifier:bindSemanticVerifier(semanticVerifier),...(onLookupReceipt?{onLookupReceipt}:{})};}else this.groundedResearchConfig=undefined;
    this.researchSchemaPlan=this.groundedResearchConfig?.library===true;
    const reactionPlan=options.messageReactionSchemaPlan??process.env.LIFESTREAM_MESSAGE_REACTION_SCHEMA_PLAN;
    if(reactionPlan!==undefined&&reactionPlan!=='message-reactions/1'&&reactionPlan!=='message-reactions-combined/1')throw Error('message_reaction_schema_plan_invalid');
    this.messageReactionCombinedSchemaPlan=reactionPlan==='message-reactions-combined/1';
    this.messageReactionSchemaPlan=reactionPlan!==undefined;
    this.emailOptions = options.emailSignal;
    this.discoverySchemaPlan=options.discoverySchemaPlan==='assistant-discovery-combined/1';
    if(options.discoverySchemaPlan!==undefined&&(!this.discoverySchemaPlan||!this.messageReactionCombinedSchemaPlan||options.config.profile!=='test'||options.config.authority.authentication!=='local-password'||!options.localAuth||!['127.0.0.1','localhost','::1'].includes(options.host??'127.0.0.1')))throw Error('discovery_schema_plan_not_selected');
    if (this.emailOptions) {
      if (!options.audiencePrivacy || !options.localAuth?.stateDirectory ||
        options.config.authority.authentication !== 'local-password' ||
        !['127.0.0.1', 'localhost', '::1'].includes(options.host ?? '127.0.0.1') ||
        (this.emailOptions.syntheticInference && (options.config.profile !== 'test' ||
          Object.values(options.config.providers).some(provider => provider !== 'fixture') ||
          Object.keys(options.config.secretRefs).length !== 0)) ||
        (!this.emailOptions.syntheticInference && !this.emailOptions.projections)) throw Error('email_development_scope_required');
      new Intl.DateTimeFormat('en', { timeZone: this.emailOptions.timeZone });
    }
    this.assistantUiRuntime=uiMode==='disabled'?undefined:options.assistantUiRuntime??(async (name,args,scope)=>{
      const moduleUrl=new URL(import.meta.url.endsWith('.ts')?'./runtime/assistant-ui-tools.ts':'./runtime/assistant-ui-tools.js',import.meta.url);
      const runtime=await import(moduleUrl.href) as {runAssistantUiTool:AssistantUiRuntime};
      return runtime.runAssistantUiTool(name,args,scope);
    });
    this.verifiedListSpeaker=options.verifiedListSpeaker;
    const healthPlan=options.mobileSchemaPlan??options.healthSchemaPlan??options.mobileContext?.schemaPlan;
    if(this.messageReactionSchemaPlan&&!this.messageReactionCombinedSchemaPlan&&healthPlan!==undefined)throw Error('message_reaction_mobile_schema_cohort_not_selected');
    // An unconfigured public host retains its prior lists/reminders. Explicit
    // mobile/research plans keep their separate selected inventory unless lists
    // were explicitly selected. No consent or source plan is inferred.
    this.personalLists=options.personalLists??(healthPlan===undefined&&!this.researchSchemaPlan);
    if(this.messageReactionCombinedSchemaPlan&&!(healthPlan==='calendar-consent/1'&&this.personalLists&&this.researchSchemaPlan))throw Error('message_reaction_combined_schema_cohort_required');
    // Selected reaction/discovery schemas are qualified solely for isolated synthetic hosts.
    const syntheticReactionAllowed=options.config.profile==='test'&&Object.values(options.config.providers).every(value=>value==='fixture')&&Object.keys(options.config.secretRefs).length===0;
    if(this.messageReactionSchemaPlan){
      if(!syntheticReactionAllowed)throw Error('selected_reaction_first_admission_requires_verified_cutover');
      if(options.config.authority.authentication!=='local-password'||!options.localAuth?.stateDirectory||!['127.0.0.1','localhost','::1'].includes(options.host??'127.0.0.1'))throw Error('selected_reaction_first_admission_requires_local_custody');
    }
    if(healthPlan!==undefined&&!['health-basic/1','health-consent/1','calendar-basic/1','calendar-policy/1','calendar-consent/1'].includes(healthPlan)||options.mobileSchemaPlan!==undefined&&(!['health-consent/1','calendar-basic/1','calendar-policy/1','calendar-consent/1'].includes(options.mobileSchemaPlan)||options.healthSchemaPlan!==undefined)||options.mobileContext?.schemaPlan!==undefined&&healthPlan!==options.mobileContext.schemaPlan)throw Error('health_schema_plan_invalid');
    this.groundedResearch=this.groundedResearchConfig?composeGroundedResearch(this.groundedResearchConfig):undefined;
    this.healthConsentSchemaPlan=healthPlan==='health-consent/1';this.healthBasicSchemaPlan=healthPlan==='health-basic/1'||this.healthConsentSchemaPlan;
    const pairedCalendar = healthPlan==='calendar-consent/1' && !!options.mobileContext?.calendarProduction;
    if(options.mobileContext?.healthProduction&&((!this.healthConsentSchemaPlan&&!pairedCalendar)||options.mobileContext.createGovernance||options.mobileContext.policyOwner||options.mobileContext.createCalendarGovernance||options.mobileContext.calendarPolicyOwner||options.mobileContext.sourceSafetyInitialization==='initializeEmpty'||!options.sessionEnvironmentId||options.mobileContext.healthProduction.environmentId!==options.sessionEnvironmentId))throw Error('health_production_profile_required');
    if(options.mobileContext?.healthProduction)healthProductionBackendOptions({...options.mobileContext.healthProduction,maximumRecordsPerHuman:options.mobileContext.maximumRecordsPerHuman,maximumControlOperationsPerHuman:options.mobileContext.maximumControlOperationsPerHuman!});
    this.calendarConsentSchemaPlan=healthPlan==='calendar-consent/1';this.calendarPolicySchemaPlan=healthPlan==='calendar-policy/1'||this.calendarConsentSchemaPlan;this.calendarBasicSchemaPlan=healthPlan==='calendar-basic/1'||this.calendarPolicySchemaPlan;if(options.mobileContext?.calendarPolicyOwner&&!this.calendarPolicySchemaPlan)throw Error('calendar_policy_schema_required');if(options.mobileContext?.calendarProduction&&(!this.calendarConsentSchemaPlan||options.mobileContext.createCalendarGovernance||options.mobileContext.calendarPolicyOwner||!options.sessionEnvironmentId||options.mobileContext.calendarProduction.environmentId!==options.sessionEnvironmentId))throw Error('calendar_production_profile_required');

    if(options.mobileContext?.healthProduction)healthProductionBackendOptions({...options.mobileContext.healthProduction,maximumRecordsPerHuman:options.mobileContext.maximumRecordsPerHuman,maximumControlOperationsPerHuman:options.mobileContext.maximumControlOperationsPerHuman!});
    this.personalPhoneAccess=capturePersonalPhoneAccess(options.personalPhoneAccess);
    this.loopbackBrowserOrigin=captureLoopbackBrowserOrigin(options.loopbackBrowserOrigin);
    if(this.loopbackBrowserOrigin!==undefined&&!['127.0.0.1','localhost','::1'].includes(options.host??'127.0.0.1'))throw Error('Loopback browser alias requires a loopback listener');
    this.conversationMemoryRecallOptions=captureConversationMemoryRecall(options.conversationMemoryRecall);
    this.presenceConfigurationSupplied=options.ubuntuPresence!==undefined;
    this.historyRetentionConfiguration = Object.freeze(structuredClone(options.historyRetention ?? {mode: 'disabled'} as const));
    if (this.historyRetentionConfiguration.mode === 'disabled' && Object.keys(this.historyRetentionConfiguration).join() !== 'mode') throw new HistoryRetentionError('invalidRequest');
    if(options.ubuntuGame&&(options.gameHost||options.gameRuntime||!options.localAuth||options.config.authority.authentication!=='local-password'||!options.sessionEnvironmentId||!['127.0.0.1','localhost','::1'].includes(options.host??'127.0.0.1')))throw Error('Existing-backend CT requires one authenticated loopback host');
    if(options.ubuntuNativeObservation!==undefined&&(options.ubuntuGame||options.gameHost||options.gameRuntime||!options.localAuth||options.config.authority.authentication!=='local-password'||!options.sessionEnvironmentId||!['127.0.0.1','localhost','::1'].includes(options.host??'127.0.0.1')))throw Error('Native observation requires one authenticated loopback host and no gameplay composition');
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
    if(options.conversationVision&&(options.visualInput||!options.sessionEnvironmentId||!options.localAuth||
       options.config.authority.authentication!=='local-password'||!['127.0.0.1','localhost','::1'].includes(options.host??'127.0.0.1')))
      throw Error('Conversation vision requires one explicit local authenticated deployment binding');
    // Effective subjects start at generation 0. The observation contract
    // is one-based. Translate the exact same epoch at grant and release.
    const observationGeneration=(account:LocalContext)=>{
      const n=account.effectiveContext?.generation;
      if(n===undefined||!Number.isSafeInteger(n)||n<0||n>=Number.MAX_SAFE_INTEGER)throw Error('visual_scope_unavailable');
      return n+1;
    };
    const boundVision=options.conversationVision?bindConversationVision(options.conversationVision,{
      scopeFor:actor=>{
        try{
          const auth=this.localAuth;
          if(this.state!=='ready'||!auth||this.restoreQuarantine||!this.sessionEnvironmentId||this.sessionEnded(actor.sessionId))return null;
          const current=auth.hostSessionContext(actor.sessionId);
          if(current.principalId!==actor.principalId||!auth.canUseAssistant(current,actor.assistantId))return null;
          const session=readSessionEndpoint(this.database,actor.sessionId);
          const row=this.database.readGet<{id:string}>("SELECT conversation_id AS id FROM sessions WHERE id=? AND status='active'",actor.sessionId);
          if(!row||!session.endpoint||session.endpoint.privacyClass!=='personal')return null;
          const relationshipId=this.admin.conversationRelationshipId(actor.assistantId,undefined,auth.effectiveUser(current));
          return {...actor,relationshipId,environmentId:this.sessionEnvironmentId,conversationId:row.id,endpointId:session.endpoint.endpointId,
            sessionRevision:session.revision,audienceRevision:this.audienceFor(current)?.snapshot(this.audienceIdentity(current)).revision??0,
            scopeGeneration:observationGeneration(current)};
        }catch{return null;}
      },
      run:work=>this.admin.discovery.runBackground(work),
      idle:()=>this.state==='ready'&&!this.restoreQuarantine&&this.admin.discovery.backgroundIdle()
    }):undefined;
    const subjectAuthority=options.conversationVision?.subjectAuthority;
    if(subjectAuthority&&options.visualAppearanceSchemaPlan!=='visual-appearance/1')throw Error('Visual attribution requires explicit appearance storage');
    const attribution=subjectAuthority?new VisualAttribution(subjectAuthority,{
      memory:()=>this.automaticMemory,
      idle:()=>this.state==='ready'&&!this.restoreQuarantine&&!this.activeWork.size&&!this.runtimeFences.size&&this.admin.discovery.backgroundIdle(),
      privateAllowed:scope=>{
        const auth=this.localAuth;
        if(!auth||this.state!=='ready'||this.restoreQuarantine||this.profileSwitching||!scope.relationshipId)return false;
        const actor=auth.hostSessionContext(scope.sessionId);
        if(actor.principalId!==scope.principalId||auth.effectiveUser(actor)!==scope.principalId||
           !this.audiencePermits(actor)||!auth.canUseAssistant(actor,scope.assistantId))return false;
        const session=readSessionEndpoint(this.database,scope.sessionId);
        return session.revision===scope.sessionRevision&&session.endpoint?.endpointId===scope.endpointId&&
          observationGeneration(actor)===scope.scopeGeneration&&!!this.admin.automaticMemoryAllowed(scope.assistantId,scope.relationshipId,scope.principalId);
      }
    }):undefined;
    const vision=boundVision?{...boundVision,...(attribution?{attribution}:{})}:options.visualInput;
    this.visualInput=new VisualInputHost(vision??{scopeFor:()=>null,sourceFor:()=>null,captureAuthority:()=>({sourceConnected:false,devicePermission:false,hostCaptureLease:false,interpretationAllowed:false,remoteEgressAllowed:false,foregroundVisible:false})},()=>this.invalidateWorldInputs(),()=>this.audience,(publication,selection)=>{this.automaticMemory.queueVisualPublication(publication,selection);});
    const audiencePrivacy:AudienceOptions|undefined=(options.audiencePrivacy||options.ubuntuPresence)?{...options.audiencePrivacy,sourceIds:[...new Set([...(options.audiencePrivacy?.sourceIds??[]),...(options.ubuntuPresence?[options.ubuntuPresence.sourceId]:[])])],onCameraChanged:(identity,snapshot,reason)=>{
      // Rebind capture first; audience changes still immediately revoke private
      // replies and history without turning authorized camera capture off.
      try{this.visualInput.audienceChanged(identity);}
      finally{this.invalidateWorldInputs();this.invalidateRuntimeInputs('cameraAudienceChanged');}
      try{options.audiencePrivacy?.onCameraChanged?.(identity,snapshot,reason);}
      catch{/* An optional observer cannot undo the host's privacy transition. */}
    }}:undefined;
    this.acknowledgmentPolicy=serverAcknowledgmentPolicy(options.acknowledgmentPolicy);
    const acknowledgmentMode=process.env.LIFESTREAM_ACKNOWLEDGMENT_ALIGNMENT;
    if(acknowledgmentMode!==undefined&&acknowledgmentMode!=='pcm-amplitude-v1')throw Error('acknowledgment_alignment_configuration_invalid');
    const amplitudeAlignment=acknowledgmentMode==='pcm-amplitude-v1'&&!options.acknowledgmentAlignment;
    this.acknowledgmentAlignment=options.acknowledgmentAlignment??(amplitudeAlignment?pcmAmplitudeAcknowledgmentAlignment:undefined);this.acknowledgmentRequiresSync=options.acknowledgmentRequiresSync??(amplitudeAlignment?()=>true:undefined);
    this.restoreQuarantine=options.config.storage.databasePath!==':memory:'&&existsSync(restoreQuarantineMarkerPath(options.config.storage.databasePath));
    if(this.restoreQuarantine&&this.discoverySchemaPlan)throw Error('discovery_restore_qualification_pending');
    if(this.restoreQuarantine && (options.config.authority.authentication!=='local-password'||!['fixture','local-human'].includes(options.config.authority.provider)||options.config.providers.world!=='fixture'||options.config.providers.capability!=='fixture'||options.config.pwceProfile||options.objectAssistance||options.incidentReview||options.urgentConditions||options.urgentAway||options.telegram||options.capabilityProvider||options.canonicalAuthority||options.canonicalCapabilities||options.audiencePrivacy?.poll||!['127.0.0.1','::1','localhost'].includes(options.host??'127.0.0.1')))throw new Error('Restored authority is quarantined; use local authentication, loopback and fixture world/capability bindings');
    if(options.ubuntuPresence&&(!options.localAuth||options.config.authority.authentication!=='local-password'||options.initiativeSimulation||this.restoreQuarantine||!['127.0.0.1','localhost','::1'].includes(options.host??'127.0.0.1')))throw Error('Presence requires an explicit authenticated loopback host outside restored-state quarantine');
    if(options.initiativeDestination&&(!options.ubuntuPresence||typeof options.initiativeDestination.select!=='function'||typeof options.initiativeDestination.current!=='function'||typeof options.initiativeDestination.emit!=='function'||!(options.initiativeDestination.signal instanceof AbortSignal)))throw Error('Initiative destination requires an explicit authenticated presence host and connected sink');
    this.initiativeDestination=options.initiativeDestination;
    if(options.githubPublic && (options.githubPublic.enabled!==true||options.config.providers.capability!=='public-github'||options.config.authority.authentication!=='local-password'||!options.localAuth||options.canonicalCapabilities||options.canonicalAuthority||options.capabilityProvider||this.restoreQuarantine))throw new Error('Public GitHub requires its explicit governed local composition');
    if(options.config.providers.capability==='public-github'&&!options.githubPublic)throw new Error('Public GitHub host selection missing');
    if(options.conversationDeliverySchemaPlan!==undefined&&(options.conversationDeliverySchemaPlan!=='conversation-delivery/1'||!options.localAuth||options.config.authority.authentication!=='local-password'))
      throw Error('conversation_delivery_requires_authenticated_host');
    this.conversationDelivery=options.conversationDeliverySchemaPlan==='conversation-delivery/1';
    if(options.visualAppearanceSchemaPlan!==undefined&&(options.visualAppearanceSchemaPlan!=='visual-appearance/1'||!options.localAuth||options.config.authority.authentication!=='local-password'))
      throw Error('visual_appearance_requires_authenticated_host');
    this.visualAppearance=options.visualAppearanceSchemaPlan==='visual-appearance/1';
    if(options.roomFollowing){
      if(!options.sessionEnvironmentId||!options.localAuth||options.config.authority.authentication!=='local-password'||
        !['127.0.0.1','localhost','::1'].includes(options.host??'127.0.0.1')||this.restoreQuarantine)
        throw Error('following_requires_local_private_host');
      this.roomOptions=roomConfiguration(options.roomFollowing,options.config.profile==='test');
    }
    // The optional physical indexes add no grants or retained information.
    // Older cohorts keep their original migration inventory unless selected.
    this.experienceHistoryIndex=options.experienceHistorySchemaPlan==='experience-history/1';
    if(options.experienceHistorySchemaPlan!==undefined&&(!this.experienceHistoryIndex||
       !options.localAuth||options.config.authority.authentication!=='local-password'))
      throw Error('experience_history_requires_authenticated_host');
    this.objectStorage=options.objectAssistanceSchemaPlan==='object-assistance/1';
    if((options.objectAssistanceSchemaPlan!==undefined||options.objectAssistance)&&
       (!this.objectStorage||!options.localAuth||options.config.authority.authentication!=='local-password'))
      throw Error('object_assistance_requires_selected_authenticated_host');
    if(options.objectAssistance){
      const source=options.objectAssistance;
      if(options.config.profile==='test'&&source.replay!==true)
        throw Error('test_object_assistance_requires_replay');
      if(!['127.0.0.1','localhost','::1'].includes(options.host??'127.0.0.1'))
        throw Error('object_assistance_requires_local_host');
      new PwceObjectClient(source); // Validate before selecting any writable database.
      this.objectOptions={...source,siteRefs:[...source.siteRefs],enabled:[...source.enabled]};
    }
    this.expectedMigrationIds=this.migrationPlan().map(m=>m.id);
    const reactionAdmissionOptions={path:options.config.storage.databasePath,plan:this.migrationPlan(),profile:options.config.profile,authentication:options.config.authority.authentication,...(options.localAuth?{authDirectory:options.localAuth.stateDirectory}:{}),...(options.historyStateRoot?{stateRoot:options.historyStateRoot}:{}),retention:this.historyRetentionConfiguration,syntheticAllowed:syntheticReactionAllowed};
    const firstReactionAdmission=this.messageReactionSchemaPlan?preflightFirstReactionAdmission(reactionAdmissionOptions):undefined;
    this.incidentReview=options.incidentReview?new PwceIncidentClient(options.incidentReview):undefined; if(options.initiativeSimulation&&options.config.profile!=="test")throw new Error("Initiative simulation requires an explicitly enabled test profile"); this.config = options.config; this.host = options.host ?? "127.0.0.1"; this.port = options.port ?? 0; this.shutdownDeadlineMs = options.shutdownDeadlineMs ?? 2_000; this.controlUiDirectory = options.controlUiDirectory ?? uiRoot; this.profileLoader = options.profileLoader ?? loadProfile; this.providers = createProviderRegistry(this.config); if(firstReactionAdmission&&JSON.stringify(preflightFirstReactionAdmission(reactionAdmissionOptions))!==JSON.stringify(firstReactionAdmission))throw Error('First selected reaction admission changed before write owner'); this.database = new Database({ path: this.config.storage.databasePath, migrations:this.migrationPlan(),strictMigrationInventory:true }); try{this.assertHostMigrationInventory(this.database);}catch(error){this.database.close();throw error;} if(firstReactionAdmission){try{assertFirstReactionAdmissionCurrent(this.database.connection,reactionAdmissionOptions,firstReactionAdmission);}catch(error){this.database.close();throw error;}} this.migrationRecords = this.database.migrate();
    if(firstReactionAdmission){try{const repository=new ConversationHistoryRepository(this.database),configuration=this.historyRetentionConfiguration,required=configuration.mode==='localUserConsent'&&configuration.journalInitialization==='requireExisting';const journal=new ConversationRecoveryJournal(repository,join(options.localAuth!.stateDirectory,'conversation-recovery'),required,true,firstReactionAdmission.proof);if(!journal.current()||!journal.selectedReactionCurrent())throw Error('selected_reaction_joint_admission_incomplete');}catch(error){this.database.close();throw error;}}
    this.presentationPackages = new PresentationPackages(options.presentationPackages?{directory:options.presentationPackages.directory,
      ...(options.localAuth && this.config.authority.authentication==='local-password' ? {
        sharing: {
          stateDirectory: options.localAuth.stateDirectory,
          accountEnabled: (principalId: string) => !this.restoreQuarantine && !!this.localAuth?.accountEnabled(principalId)
        }
      } : {}),
      ...(options.presentationPackages.catalogOnly===true?{catalogOnly:true}:{}),...(options.presentationPackages.trustedRuntime?{trustedRuntime:options.presentationPackages.trustedRuntime}:{}),ownerPrincipalId:options.presentationPackages.ownerPrincipalId??(()=>this.config.authority.authentication==='local-password'?(this.database.connection.prepare('SELECT principal_id AS id FROM local_accounts WHERE owner=1 AND disabled=0').get() as {id:string}|undefined)?.id:undefined)}:undefined); this.presentationSelection = new PresentationSelection(this.database); this.audience=(this.restoreQuarantine||options.audiencePrivacy||options.ubuntuPresence)?new AudienceCoordinator(this.restoreQuarantine?{}:audiencePrivacy,()=>this.invalidateRuntimeInputs("audienceChanged")):undefined; this.storageReady = true; this.gameExperience=gameMemory?new GameExperienceRepository(this.database,{...gameMemory.source,quarantined:()=>this.restoreQuarantine||gameMemory!.source.quarantined(),scopeCurrent:owner=>gameMemory!.source.scopeCurrent(owner)&&!!owner.relationshipId&&!!this.admin?.automaticMemoryAllowed(owner.assistantId,owner.relationshipId,owner.principalId)&&!!this.database.connection.prepare('SELECT 1 FROM local_accounts WHERE principal_id=? AND disabled=0').get(owner.principalId)&&this.personalContextAllowed(owner.assistantId,owner.principalId),retainedSourceCurrent:episode=>gameMemory!.source.retainedSourceCurrent(episode)&&!!episode.scope.relationshipId&&!!this.admin?.automaticMemoryAllowed(episode.scope.assistantId,episode.scope.relationshipId,episode.scope.principalId,episode.summary)}):undefined;this.gameHelp=gameMemory?.help?new GameHelpRepository(this.database,{...gameMemory.help.options,...(gameMemory.source.now?{now:gameMemory.source.now}:{}),pendingCurrent:(item,episode)=>gameMemory.help!.options.pendingCurrent(item,episode)&&!!item.scope.relationshipId&&!!this.admin?.automaticMemoryAllowed(item.scope.assistantId,item.scope.relationshipId,item.scope.principalId,item.question)&&!!this.admin?.automaticMemoryAllowed(item.scope.assistantId,item.scope.relationshipId,item.scope.principalId,item.attemptsSummary),episodeFor:(owner,id)=>this.gameExperience?.get(owner,id)??null,quarantined:()=>this.restoreQuarantine||gameMemory.source.quarantined(),scopeCurrent:owner=>gameMemory.source.scopeCurrent(owner)&&!!owner.relationshipId&&!!this.admin?.automaticMemoryAllowed(owner.assistantId,owner.relationshipId,owner.principalId)&&!!this.database.connection.prepare('SELECT 1 FROM local_accounts WHERE principal_id=? AND disabled=0').get(owner.principalId)&&this.personalContextAllowed(owner.assistantId,owner.principalId)}):undefined;this.memories = new MemoryRepository(this.database,this.gameExperience?.memorySources(gameMemory!.maximumCandidates)); this.automaticMemory=this.createAutomaticMemory(); this.localAuth = this.config.authority.authentication === "local-password" && options.localAuth ? new LocalAuthentication(this.database, options.localAuth, () => !audit.context()) : undefined; if (this.config.authority.authentication === "local-password" && !this.localAuth) throw new Error("local authentication requires an isolated authentication safety directory"); this.initializeConversationHistory(options);this.localAuth?.effectiveSubjects.onRetired(previous=>this.retireActingSession(previous.actorId,previous.authenticatedSessionId)); if(options.pwceActionJournal?.create===true&&!this.config.pwceProfile?.dispatcherTokenSecretRef)throw new Error('PWCE journal provisioning requires explicit dispatcher configuration'); this.pwceJournal=this.localAuth&&options.localAuth&&this.config.pwceProfile&&(this.config.pwceProfile.dispatcherTokenSecretRef||options.pwceActionJournal) ? new PwceActionJournal({stateDirectory:options.localAuth.stateDirectory,deploymentId:this.config.pwceProfile.lifestreamEnvironmentId,...(options.pwceActionJournal?.create!==undefined?{create:options.pwceActionJournal.create}:{})}) : undefined; this.securityAdmin = this.localAuth ? new SecurityAdministration(this.database, this.localAuth, options.capabilityProvider, options.localAuth?.now,options.capabilitySchemas,options.capabilityProviderIdentity) : undefined; let canonicalCapabilities = this.restoreQuarantine || options.canonicalCapabilities === null ? undefined : options.canonicalCapabilities ?? (this.localAuth && !options.canonicalAuthority && !options.capabilityProvider && this.config.providers.capability === "fixture" && ["fixture","local-human"].includes(this.config.authority.provider) ? createFixtureCapabilities(this.database, () => this.config.providers.capability === "fixture" && ["fixture","local-human"].includes(this.config.authority.provider) && this.config.authority.authentication === "local-password") : undefined); if (canonicalCapabilities && (options.canonicalAuthority || options.capabilityProvider || !this.localAuth || this.config.authority.provider === "pwce" || this.config.providers.capability !== canonicalCapabilities.providerRef)) throw new Error("Canonical capabilities require one explicitly selected local capability composition"); if(options.githubPublic&&this.localAuth){
      const service=new GitHubPublicEnrollmentService(this.database,new GitHubPublicTransport(this.database,options.githubPublic.transport,options.githubPublic.now),options.githubPublic.now);
      this.githubEnrollment=new GitHubEnrollmentHttp(service);
      canonicalCapabilities=createPublicGitHubComposition(()=>this.config.providers.capability==='public-github'&&this.config.authority.authentication==='local-password',options.githubPublic.now);
      const providerRef=canonicalCapabilities.providerRef;
      this.integrations=new CanonicalIntegration(this.database,this.localAuth,{enabled:true,capabilities:{repositoryRead:PUBLIC_GITHUB_CAPABILITY},repository:githubPublicRepositoryPort(service)},()=>this.config.providers.capability===providerRef&&this.config.authority.authentication==='local-password'&&!['draining','stopped'].includes(this.state),local=>local.owner&&this.audiencePermits(local),local=>JSON.stringify([readSessionEndpoint(this.database,local.sessionId),this.audienceFor(local)?.snapshot(this.audienceIdentity(local)).revision??null]));
      canonicalCapabilities=this.integrations.wrap(canonicalCapabilities);
    }
    const canonicalProviderRef = canonicalCapabilities?.providerRef, canonicalAuthorityRef = this.config.authority.provider; this.canonicalPreparation = this.localAuth && canonicalCapabilities ? new CanonicalCapabilityPreparation(this.database, this.localAuth, canonicalCapabilities, options.localAuth?.now, () => this.config.providers.capability === canonicalProviderRef && this.config.authority.provider === canonicalAuthorityRef && this.config.authority.authentication === "local-password") : undefined; this.pwcePreparation = this.localAuth ? new PwceActionPreparation(this.database,this.localAuth,(assistantId,local,call)=>this.pwceCapabilityOwner(assistantId,local,call)) : undefined; this.canonicalDispatch = this.canonicalPreparation && this.localAuth && canonicalCapabilities ? new CanonicalCapabilityDispatch(this.database, this.localAuth, this.canonicalPreparation, canonicalCapabilities, options.localAuth?.now) : undefined; if(this.integrations&&this.canonicalPreparation)this.integrations.attach(this.canonicalPreparation); this.canonicalAuthority = this.localAuth ? new CanonicalAuthorityApi(this.database, this.localAuth, options.ubuntuGame?ubuntuGameAuthorityRouter(this.canonicalPreparation??options.canonicalAuthority,()=>this.ubuntuGameBackend,options.sessionEnvironmentId!):this.canonicalPreparation??options.canonicalAuthority, options.localAuth?.now) : undefined; this.initiative = new RelationalInitiativeCoordinator(8, new InitiativeLedgerRepository(this.database)); this.admin = new AssistantAdminApi(new AssistantProfileRepository(this.database), this.memories, this.database,()=>isolatedLabRuntime(this.providers,this.config),this.config.storage.databasePath===":memory:"?undefined:join(options.localAuth?.stateDirectory??this.config.storage.artifactDirectory,"relationship-recovery"),this.discoverySchemaPlan,options.discoveryReviewFixtures); this.mobileContext=options.mobileContext&&this.localAuth?new MobileContextService(new MobileContextRepository(this.database,this.admin.mobileGovernance(options.mobileContext.sourceSafetyInitialization??'requireExisting',options.mobileContext.maximumRecordsPerHuman,options.mobileContext.createGovernance?.(this.database,this.localAuth)??null,options.mobileContext.policyOwner,options.mobileContext.healthProduction?{...options.mobileContext.healthProduction,installationId:()=>this.localAuth!.administrators.current().installationId,invalidate:(a,id,reason)=>{if(!a.current())throw Error('health_context_changed');this.invalidateRuntimeInputs('configurationChanged');if(!a.current())throw Error('health_context_changed');},answersAllowed:(a,e,assistant)=>a.current()&&a.recipientAllowed?.(assistant)===true&&this.personalContextAllowed(assistant,a.principalId)&&this.admin.calendarSourceAnswersAllowed(assistant,a.principalId)}:undefined),options.mobileContext.maximumRecordsPerHuman,Date.now,options.mobileContext.maximumControlOperationsPerHuman!==undefined?{maximumOperationsPerHuman:options.mobileContext.maximumControlOperationsPerHuman,ordinaryHealthOnCalendarConsent:pairedCalendar && !!options.mobileContext.healthProduction}:undefined,this.admin.calendarGovernance(options.mobileContext.sourceSafetyInitialization??'requireExisting',options.mobileContext.maximumRecordsPerHuman,options.mobileContext.createCalendarGovernance?.(this.database,this.localAuth)??null,options.mobileContext.calendarPolicyOwner,options.mobileContext.calendarProduction?{...options.mobileContext.calendarProduction,installationId:()=>this.localAuth!.administrators.current().installationId,invalidate:(a,id,reason)=>{if(!a.current())throw Error('calendar_context_changed');this.invalidateRuntimeInputs('configurationChanged');if(!a.current())throw Error('calendar_context_changed');},answersAllowed:(a,e,assistant)=>a.current()&&a.recipientAllowed?.(assistant)===true&&this.personalContextAllowed(assistant,a.principalId)&&this.admin.calendarSourceAnswersAllowed(assistant,a.principalId)}:undefined))):undefined;if(this.mobileContext){this.admin.healthPolicyOwner?.attach(this.mobileContext.repository);this.admin.calendarPolicyOwner?.attach(this.mobileContext.repository);}
    if(this.mobileContext&&options.mobileContext?.healthProduction&&this.database.path!==':memory:'){
      const config=options.mobileContext;
      this.healthImports=new HealthImportQueue(this.database,this.admin.importJournal,config.maximumRecordsPerHuman,config.healthProduction!,()=>this.localAuth!.administrators.current().installationId,config.maximumControlOperationsPerHuman===undefined?undefined:{maximumOperationsPerHuman:config.maximumControlOperationsPerHuman,ordinaryHealthOnCalendarConsent:!!pairedCalendar},()=>this.invalidateRuntimeInputs('configurationChanged'),p=>this.admin.healthPolicyOwner!.verifyImportMarker(p));
    }
 this.phonePush=options.reminderHost?.phonePush;
 this.speechTiming=options.speechTiming;
 this.dailyPresence=options.ubuntuPresence&&this.localAuth&&this.audience?createDailyPresence({database:this.database,authentication:this.localAuth,audience:this.audience,configuration:this.initiativeDestination?{...options.ubuntuPresence,destination:()=>this.currentInitiativeDestination()}:options.ubuntuPresence,current:()=>this.state==='ready'&&!this.profileSwitching&&!this.restoreQuarantine&&this.config.authority.authentication==='local-password'}):null; this.initiativeHost=this.dailyPresence?.initiative??new InitiativeHost(this.database,options.initiativeSimulation); this.urgentAttention=new UrgentAttentionHost(this.database,options.urgentConditions); if(options.reminderHost&&!this.restoreQuarantine){this.reminderDisplays=options.reminderDisplays;this.listClock=options.reminderHost.now;this.reminderHost=new ReminderHost(this.database,options.reminderHost);} this.configureUrgentAway(options); this.configureTelegram(options); this.gameHost=options.gameHost&&this.localAuth&&!this.restoreQuarantine?new GameHostPort(this.database,options.gameHost):undefined; this.configureUbuntuGame(options); this.configureNativeObservation(options); this.server = createServer((request, response) => { void audit.request(request,response,()=>this.dispatchRequest(request,response),()=>this.auditEnrollment(this.requestContext(request,false)),()=>configuredProviderOriginClassifier(this.config.inferenceProfile?.endpoint,this.config.ttsProfile?.endpoint)).catch(error => { if (!response.headersSent && CanonicalAuthorityApi.matches(requestPath(request))) { const failure = canonicalAuthorityFailure(error, { requestId: typeof request.headers["x-request-id"] === "string" ? request.headers["x-request-id"] : undefined, correlationId: typeof request.headers["x-correlation-id"] === "string" ? request.headers["x-correlation-id"] : undefined }); json(response, failure.status, failure.body); } else if (!response.headersSent) json(response, error instanceof AuthenticationError ? error.status : 500, { code: error instanceof AuthenticationError ? error.code : "request_failed", message: error instanceof AuthenticationError ? error.message : "request could not be completed" }); else if (!response.writableEnded) response.end(); }); }); this.server.on("upgrade", (request, socket, head) => {
      if(desktopPath(requestPath(request))){
       try{
        normalizeLoopbackBrowserRequest(request,this.localOrigin,this.loopbackBrowserOrigin,true);
        this.assertLocalRequest(request,true);
        if(!this.desktop||this.state!=='ready'||this.profileSwitching||this.restoreQuarantine){socket.destroy();return;}
        this.desktop.upgrade(request,socket,head);
       }catch{socket.destroy();}
       return;
      }
      void this.handleAudioUpgrade(request, socket, head);
    }); }
  private configureUbuntuGame(options:ServerOptions){
    if(options.ubuntuGame){
      this.installUbuntuGame(options.ubuntuGame,this.database);
    }
  }
  /** Fixed in-process bootstrap only. No JSON callback, actor, grant or HTTP route.
   * Preparation currentness uses original server/binding/authority owners and
   * deliberately never calls the runner's lifecycle-dependent current(). */
  prepareDedicatedCtLifecycle(execution:any,construct:(policy:any,ports:any)=>any,isSelected:(value:any,policy:any)=>boolean,diagnostic?:((value:any)=>void)){
    if(diagnostic!==undefined&&typeof diagnostic!=='function')throw new AuthenticationError(409,'ct_lifecycle_unavailable');
    if(this.dedicatedCtTiming||this.state!=='ready'||!this.localAuth||this.restoreQuarantine||typeof construct!=='function'||typeof isSelected!=='function')throw new AuthenticationError(409,'ct_lifecycle_unavailable');
    const auth=this.localAuth,database=this.database,configuration=this.config,providers=this.providers,configurationDigest=redactedDigest(configuration);
    this.dedicatedCtDiagnostic=diagnostic;
    const denied=(reason:string)=>{this.reportDedicatedCtDiagnostic('lifecycle-current',reason);return false;};
    const selected=Object.freeze({...structuredClone(execution),operationLimits:Object.freeze({...execution.operationLimits})});
    const current=()=>{try{
      if(this.localAuth!==auth)return denied('lifecycle_auth_changed');
      if(this.database!==database)return denied('lifecycle_database_changed');
      if(this.config!==configuration)return denied('lifecycle_configuration_changed');
      if(redactedDigest(this.config)!==configurationDigest)return denied('lifecycle_configuration_digest_changed');
      if(this.providers!==providers)return denied('lifecycle_providers_changed');
      if(this.state!=='ready')return denied('lifecycle_server_not_ready');
      if(this.restoreQuarantine)return denied('lifecycle_restore_quarantine');
      if(this.profileSwitching)return denied('lifecycle_profile_switching');
      const binding=this.dedicatedCtTiming?.binding;binding?.assertCurrent();
      return !this.ubuntuGameBackend||this.ubuntuGameBackend.timingCurrent()||denied('lifecycle_backend_not_current');
    }catch{return denied('lifecycle_current_check_threw');}};
    const lifecycle=construct(selected,{
      isCurrent:current,
      onStopCause:(reason:string)=>{try{this.dedicatedCtDiagnostic?.(Object.freeze({schemaVersion:'ct-runtime-first-cause/1',source:'lifecycle',phase:'stop',reason}));}catch{}try{this.dedicatedCtDiagnostic?.(Object.freeze({schemaVersion:'ct-runtime-terminal-cause/1',source:'lifecycle',phase:'stop',reason}));}catch{}},
      canExecute:()=>current()&&this.ubuntuGameBackend?.executionReady()===true,
      isQuiescent:()=>current()&&this.ubuntuGameBackend?.executionQuiescent()===true&&[...this.activeGameRuntimes.values()].every(runtime=>runtime.isQuiescent()),
      onStop:async()=>{const backend=this.ubuntuGameBackend;await this.dedicatedCtBrowserOwner?.close();await backend?.close();return !backend||backend.cleanupConfirmed();}
    });
    if(!isSelected(lifecycle,selected))throw new AuthenticationError(409,'ct_lifecycle_unavailable');
    this.dedicatedCtTiming={lifecycle,execution:selected,isSelected};return lifecycle;
  }
  /** Launcher-owned fixed selection only. No HTTP field selects configuration or identity. */
  registerDedicatedCtBrowserOwner(configuration:any,metadataDirectory:string,evidence:Parameters<LifestreamServer['openDedicatedCtSession']>[3],lifetime:{current:()=>void;expiresAt?:number;preparation?:'untilCancelled';lifecycle?:any}){
    if(this.dedicatedCtBrowserOwner||this.state!=='ready'||!this.localAuth||this.restoreQuarantine)throw new AuthenticationError(409,'ct_browser_owner_unavailable');
    const timing=this.dedicatedCtTiming,nonexpiring=lifetime.preparation==='untilCancelled';
    if(nonexpiring?(lifetime.expiresAt!==undefined||!timing||lifetime.lifecycle!==timing.lifecycle||!timing.isSelected(lifetime.lifecycle,timing.execution)):lifetime.lifecycle!==undefined||lifetime.preparation!==undefined||timing!==undefined)throw new AuthenticationError(409,'ct_lifecycle_unavailable');
    const selected=structuredClone(configuration),auth=this.localAuth;
    const qualify=(request:IncomingMessage)=>{
      lifetime.current();this.assertLocalRequest(request,request.method!=='GET');
      const raw=this.requestContext(request,true) as LocalContext|undefined;if(!raw)throw new AuthenticationError();
      if(request.method!=='GET')auth.csrf(raw,String(request.headers['x-lifestream-csrf']??''),true);
      const base=this.gameHostActorForContext(raw,true,true),binding=bindGameplayRequest(auth,raw,request.headers['x-lifestream-user-context'],base,this.database),local=binding.local;
      const snapshot=()=>{
        binding.assertCurrent();
        if(this.localAuth!==auth||this.state!=='ready'||this.profileSwitching||this.restoreQuarantine||local.principalId!==selected.template.principalId||this.sessionEnvironmentId!==selected.template.environmentId||!this.audiencePermits(local)||!auth.canAdminister(local,selected.template.assistantId)||!this.personalContextAllowed(selected.template.assistantId,local.principalId)||this.admin.conversationRelationshipId(selected.template.assistantId,selected.template.relationshipId,local.principalId)!==selected.template.relationshipId)throw new AuthenticationError(403,'game_session_scope_denied');
        const session=this.database.connection.prepare("SELECT conversation_id,endpoint_id,revision FROM sessions WHERE id=? AND status='active'").get(local.sessionId),endpoint=readSessionEndpoint(this.database,local.sessionId),profile=this.database.connection.prepare("SELECT profile_id,revision FROM assistant_profiles WHERE assistant_id=? AND status='active'").get(selected.template.assistantId);
        const relationship=this.database.connection.prepare('SELECT payload_json FROM assistant_relationships WHERE relationship_id=? AND assistant_id=? AND user_id=?').get(selected.template.relationshipId,selected.template.assistantId,local.principalId);
        const e=endpoint.endpoint,conversation=session&&this.database.connection.prepare('SELECT assistant_id,effective_user_id FROM conversation_catalog WHERE conversation_id=?').get(session.conversation_id as string);
        if(!session||!e||session.endpoint_id!==e.endpointId||e.privacyClass!=='personal'||e.ownership!=='personal'||e.health!=='healthy'||!this.database.connection.prepare('SELECT 1 FROM endpoint_bindings WHERE principal_id=? AND endpoint_id=?').get(local.principalId,e.endpointId)||(conversation&&(conversation.assistant_id!==selected.template.assistantId||conversation.effective_user_id!==local.principalId))||!relationship||JSON.parse(String(relationship.payload_json)).status!=='active'||!profile||profile.profile_id!==selected.profile.profileId||profile.revision!==selected.profile.revision)throw new AuthenticationError(403,'game_session_scope_denied');
        return JSON.stringify([session,endpoint,profile,conversation,relationship.payload_json,this.admin.contextBoundary(selected.template.assistantId,selected.template.relationshipId,local.principalId)]);
      };
      const captured=snapshot();
      return {identity:createHash('sha256').update(JSON.stringify([local.principalId,local.sessionId,local.tokenHash,local.contextRef,local.effectiveContext,captured])).digest('hex'),assertCurrent:()=>{lifetime.current();if(snapshot()!==captured)throw new AuthenticationError(409,'game_session_selection_changed');}};
    };
    const owner=createCtBrowserOwnerRendezvous({now:Date.now,...(nonexpiring?{preparation:'untilCancelled' as const,signal:lifetime.lifecycle.signal}:{expiresAt:lifetime.expiresAt!}),current:lifetime.current,qualify,open:request=>this.openDedicatedCtSession(request,selected,metadataDirectory,evidence)});
    this.dedicatedCtBrowserOwner=owner;return owner;
  }
  /** In-process owner capability. The caller supplies an original authenticated
   * request, never an actor/context DTO. This opens no listener and registers no
   * HTTP route. Identity/profile/provider owners remain this server's originals. */
  openDedicatedCtSession(request:IncomingMessage,configuration:any,metadataDirectory:string,evidence:{request:(value:CtRequestProvenance)=>void;response:(value:Readonly<Record<string,unknown>>)=>void;observation?:(value:CtObservationEvidence,bytes:Uint8Array)=>void;nativePreparation?:(value:import('./runtime/ct-wake-handoff.ts').CtWakeHandoffEvidence)=>void;action?:(value:import('./runtime/ct-action-evidence.ts').CtActionEvidence)=>void;diagnostic?:(value:any)=>void;vision?:(value:Readonly<Record<string,unknown>>)=>void}){
    const auth=this.localAuth;if(!auth)throw new AuthenticationError();
    const base=this.gameHostActor(request,true,true),raw=this.requestContext(request,true) as LocalContext;
    const binding=bindGameplayRequest(auth,raw,request.headers['x-lifestream-user-context'],base,this.database);
    return this.openDedicatedCtOwnedSession(binding,configuration,metadataDirectory,evidence);
  }
  /** Trusted in-process host job, using the SAME existing host-session resolver
   * as other original host activities. No HTTP path, cookie, bearer token,
   * impersonation or JSON actor exists here. Current admin/personal scope still
   * gates every use; a session identifier never establishes a grant. */
  openDedicatedCtHostSession(sessionId:string,configuration:any,metadataDirectory:string,evidence:{request:(value:CtRequestProvenance)=>void;response:(value:Readonly<Record<string,unknown>>)=>void;observation?:(value:CtObservationEvidence,bytes:Uint8Array)=>void;nativePreparation?:(value:import('./runtime/ct-wake-handoff.ts').CtWakeHandoffEvidence)=>void;action?:(value:import('./runtime/ct-action-evidence.ts').CtActionEvidence)=>void;diagnostic?:(value:any)=>void;vision?:(value:Readonly<Record<string,unknown>>)=>void}){
    const auth=this.localAuth;if(!auth||!validUuid(sessionId))throw new AuthenticationError();
    const raw=auth.hostSessionContext(sessionId);auth.assertCurrent(raw,true);
    if(raw.principalId!==configuration?.template?.principalId||this.sessionEnvironmentId!==configuration?.template?.environmentId)throw new AuthenticationError(403,'game_session_scope_denied');
    const base=this.gameHostActorForContext(raw,true,true);
    const binding=bindGameplayRequest(auth,raw,raw.contextRef,base,this.database);
    return this.openDedicatedCtOwnedSession(binding,configuration,metadataDirectory,evidence);
  }
  private openDedicatedCtOwnedSession(binding:ReturnType<typeof bindGameplayRequest>,configuration:any,metadataDirectory:string,evidence:{request:(value:CtRequestProvenance)=>void;response:(value:Readonly<Record<string,unknown>>)=>void;observation?:(value:CtObservationEvidence,bytes:Uint8Array)=>void;nativePreparation?:(value:import('./runtime/ct-wake-handoff.ts').CtWakeHandoffEvidence)=>void;action?:(value:import('./runtime/ct-action-evidence.ts').CtActionEvidence)=>void;diagnostic?:(value:any)=>void;vision?:(value:Readonly<Record<string,unknown>>)=>void}){
    assertCtPrivateCaptureJob(this.dedicatedCtPrivateCapture);
    if(this.state!=='ready'||this.ubuntuGameBackend||this.nativeObservation||this.gameHost||this.gameRuntimeOptions||this.dedicatedCtStore||this.restoreQuarantine)throw new AuthenticationError(409,'ct_owner_unavailable');
    if(typeof evidence?.request!=='function'||typeof evidence?.response!=='function'||['observation','nativePreparation','action','diagnostic','vision'].some(key=>(evidence as any)[key]!==undefined&&typeof(evidence as any)[key]!=='function'))throw Error('ct_evidence_owner_required');
    const auth=this.localAuth!,ownerDatabase=this.database,ownerConfiguration=this.config,ownerProviders=this.providers,ownerConfigurationDigest=redactedDigest(this.config);binding.assertCurrent();const local=binding.local;
    this.dedicatedCtDiagnostic??=(evidence as any).diagnostic;
    if(this.dedicatedCtTiming){if(this.dedicatedCtTiming.binding)throw new AuthenticationError(409,'ct_lifecycle_binding_consumed');this.dedicatedCtTiming.binding=binding;}
    const selected=this.database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=? AND status='active'").get(local.sessionId),endpoint=readSessionEndpoint(this.database,local.sessionId).endpoint;
    if(!selected||!endpoint||!this.sessionEnvironmentId)throw new AuthenticationError(403,'game_session_scope_denied');
    const store=createDedicatedCtStore(metadataDirectory,this.database);let backend:ReturnType<typeof createUbuntuGameBackend>|undefined;
    try{
      const metadata=assertDedicatedCtStore(store,this.database);
      this.installUbuntuGame({...configuration,...(this.dedicatedCtDiagnostic?{onFailure:this.dedicatedCtDiagnostic}:{}),...(evidence.observation?{onObservation:evidence.observation}:{}),...(evidence.nativePreparation?{onNativePreparation:evidence.nativePreparation}:{}),...(evidence.action?{onAction:evidence.action}:{}),...(evidence.vision?{onVisionObservation:evidence.vision}:{})},metadata);backend=this.ubuntuGameBackend!;
      backend.bind(binding.actor,{sessionId:local.sessionId,conversationId:String(selected.conversation_id),endpointId:endpoint.endpointId,environmentId:this.sessionEnvironmentId});
      const scope=backend.scope;
      if(!scope||!binding.actor.isCurrent(scope))throw new AuthenticationError(403,'game_session_scope_denied');
      const authority=new CanonicalAuthorityApi(metadata,auth,ubuntuGameAuthorityRouter(undefined,()=>backend,this.sessionEnvironmentId),Date.now,this.database);
      this.dedicatedCtStore=store;
      this.dedicatedCtEvidence={profile:Object.freeze({...configuration.profile}),request:evidence.request,response:evidence.response};
      let closed=false;
      const current=()=>{if(closed)throw new AuthenticationError(409,'ct_owner_closed');binding.assertCurrent();assertDedicatedCtStore(store,this.database);if(!binding.actor.isCurrent(scope))throw new AuthenticationError(403,'game_session_scope_denied');};
      // Completion is an observation, independent of retired execution authority.
      // Retain every identity/configuration gate normally supplied by lifecycle.current.
      const observationCurrent=()=>{current();if(this.localAuth!==auth||this.database!==ownerDatabase||this.config!==ownerConfiguration||redactedDigest(this.config)!==ownerConfigurationDigest||this.providers!==ownerProviders||this.state!=='ready'||this.restoreQuarantine||this.profileSwitching||this.ubuntuGameBackend!==backend||this.dedicatedCtStore!==store)throw new AuthenticationError(409,'ct_owner_unavailable');};
      const canonical=()=>{current();return this.gameCanonicalContext(local,binding.actor,scope);};
      const close=async()=>{if(closed)return;closed=true;await backend!.close();this.gameHost?.close();store.close();};
      return Object.freeze({
        scope:structuredClone(scope),metadataDirectory:store.directory,
        status:()=>{current();return backend!.status(binding.actor);},
        observeStatus:()=>{observationCurrent();const value=backend!.observeStatus(binding.actor);observationCurrent();return value;},
        reviewPermission:()=>backend!.review(binding.actor,canonical()),
        reviewPreparationIntent:()=>backend!.reviewPreparationIntent(binding.actor,canonical()),
        preparePreparationRequests:(intentDigest:string)=>backend!.preparePreparationRequests(binding.actor,canonical(),intentDigest),
        authority:async(method:string,url:string,body:unknown)=>{
          current();const parsed=new URL(url,'http://ct.invalid'),match=/^\/api\/authority\/v1\/requests\/([a-f0-9-]+)(?:\/(?:approve|deny|cancel))?$/.exec(parsed.pathname);
          if(!match||parsed.search)throw new AuthenticationError(403,'ct_authority_route_denied');
          const row=metadata.connection.prepare('SELECT request_id FROM canonical_grant_requests WHERE request_id=? AND principal_id=? AND assistant_id=?').get(match[1]!,scope.principalId,scope.assistantId);
          if(!row)throw new AuthenticationError(404,'authority_not_found');
          const cancellation=new AbortController();
          return authority.handle(method,url,local,body,{}, {requestId:randomUUID(),correlationId:randomUUID(),deadlineAt:new Date(Date.now()+5000).toISOString(),executionMode:'live',signal:cancellation.signal,isCurrent:()=>{try{current();return true;}catch{return false;}}});
        },
        reviewNative:()=>backend!.reviewNative(binding.actor,canonical()),
        approveNative:(body:unknown)=>backend!.approveNative(binding.actor,body,canonical()),
        reviewFrame:()=>backend!.reviewFrame(binding.actor,canonical()),
        approveFrame:async(body:unknown)=>{current();return await backend!.approveFrame(binding.actor,body,canonical());},
        start:(consent:unknown)=>{this.dedicatedCtActorDiagnosticActive=true;return backend!.start(binding.actor,consent,canonical(),()=>{current();return binding.actor;});},
        stop:()=>{current();return backend!.stop(binding.actor);},close
      });
    }catch(error){awaitClose(backend);store.close();throw error;}
    function awaitClose(value:ReturnType<typeof createUbuntuGameBackend>|undefined){void value?.close().catch(()=>{});}
  }
  private installUbuntuGame(configuration:any,metadataDatabase:Database){
    if(this.restoreQuarantine)throw Error('CT unavailable during restored-state quarantine');
    if(!this.dedicatedCtTiming){const original=configuration.onFailure;configuration={...configuration,onFailure:(value:any)=>{if(typeof value?.phase==='string'&&typeof value?.reason==='string')this.reportDedicatedCtDiagnostic(value.phase,value.reason,value.responseWitness);try{original?.(value);}catch{}}};}
    const selectedConfig=this.config,registry=this.providers,admin=this.admin,selectedProvider=registry.inference,profile=selectedConfig.inferenceProfile;
    // Reconciliation runs only when the ordinary app binds an authenticated
    // current session; the reusable configuration intentionally has no session.
    const closedHostReconciliations=new Map<string,Promise<void>>();
    // Retain the exact terminal proof callback, never an authority decision.
    // Same-process retirement rechecks native files/custody and accounting.
    const closedUnknownControllerProofs=new Map<string,(hostId?:string)=>boolean>();
    const reconcileClosedControllerHolds=(bound:ActivityScope,actorCurrent:()=>boolean)=>{
      if(this.dedicatedCtTiming||metadataDatabase!==this.database||!this.localAuth)return;
      const authentication=this.localAuth;
      const custody=()=>this.localAuth===authentication&&this.database===metadataDatabase&&!!canonicalAuthSessionCustody(authentication,metadataDatabase)&&this.config===selectedConfig&&this.state==='ready'&&!this.restoreQuarantine&&!this.profileSwitching&&actorCurrent()===true;
      if(!custody())throw new GameHostError(403,'game_session_scope_denied');
      const rows=metadataDatabase.connection.prepare("SELECT c.run_id,c.state,c.payload_json FROM activity_checkpoints c WHERE (c.payload_json IS NOT NULL OR c.state='retracted') AND EXISTS(SELECT 1 FROM game_start_claims s WHERE s.run_id=c.run_id AND s.disposition IN ('stopped','completed')) AND (EXISTS(SELECT 1 FROM activity_controller_reservations r WHERE r.run_id=c.run_id AND r.state='reserved') OR EXISTS(SELECT 1 FROM activity_planning_reservations p WHERE p.run_id=c.run_id AND p.state='reserved')) LIMIT 65").all();
      if(rows.length<=64)for(const row of rows){
        const scope=row.payload_json?asObject(JSON.parse(String(row.payload_json)))?.scope as ActivityScope|undefined:undefined,runId=String(row.run_id);
        if(scope&&!(['assistantId','principalId','relationshipId','environmentId'].every(key=>(scope as any)[key]===(bound as any)[key])&&scope.contextBinding?.sessionId===bound.contextBinding.sessionId&&scope.contextBinding?.endpointId===bound.contextBinding.endpointId))continue;
        if(!scope&&row.state!=='retracted')continue;
        const modelQuiescent=()=>custody()&&selectedProvider?.transportQuiescent===true&&visionRuntime?.transportQuiescent()===true&&this.activeGameRuntimes.get(runId)?.isQuiescent()!==false;
        if(scope&&retireClosedPlanningHolds(metadataDatabase,scope,modelQuiescent))console.info(JSON.stringify({event:'game-closed-planning-holds-retired',runId,worstCaseHoldsPreserved:true,checkpointRetracted:true}));
        const count=scope?reconcileClosedUndispatchedControllers(metadataDatabase,scope,custody):0;
        if(count)console.info(JSON.stringify({event:'game-undispatched-reservations-cancelled',runId,count,checkpointRetracted:true}));
        // Rehydrate the exact native terminal proof after restart, including
        // already retracted UNKNOWN runs. Accounting holds remain untouched.
        const dispatches=metadataDatabase.readAll('SELECT * FROM game_host_dispatch WHERE run_id=? ORDER BY action_id LIMIT 65',runId);
        if(!count&&dispatches.length&&dispatches.length<=64&&!closedHostReconciliations.has(runId)&&closedUnknownControllerProofs.get(runId)?.()!==true&&!metadataDatabase.readGet("SELECT 1 FROM activity_planning_reservations WHERE run_id=? AND state='reserved'",runId)&&metadataDatabase.readGet("SELECT 1 FROM activity_controller_reservations WHERE run_id=? AND state='reserved'",runId)){
          const work=(async()=>{
            visionReady();await visionPreparation;if(!modelQuiescent())return;
            const terminal=await recoverOwnedC72Termination({stateRoot:configuration.nativePreparation.stateRoot,runId,pinsDigest:configuration.attach.pinsDigest,owner:bound,current:modelQuiescent,signal:new AbortController().signal,unstartedDispatches:dispatches,onFailure:(value:{phase:string})=>{try{console.info(JSON.stringify({event:'game-terminal-recovery-first-refusal',runId,phase:value.phase}));}catch{}}}),terminalScope=terminal.scope as ActivityScope;
            if(scope&&!isDeepStrictEqual(terminalScope,scope)||terminalScope.contextBinding.sessionId!==bound.contextBinding.sessionId||terminalScope.contextBinding.endpointId!==bound.contextBinding.endpointId)throw Error('Terminal scope changed');
            const nativeReceiptDigest=createHash('sha256').update(JSON.stringify(terminal.receiptRef)).digest('hex');
            const current=()=>modelQuiescent()&&terminal.current()&&metadataDatabase.readGet('SELECT receipt_digest FROM game_start_claims WHERE run_id=?',runId)?.receipt_digest===nativeReceiptDigest;
            const cancelled=reconcileClosedUndispatchedControllers(metadataDatabase,terminalScope,current,rows=>terminal.noControllerEntry(rows));
            if(cancelled)console.info(JSON.stringify({event:'game-closed-before-native-input-cancelled',runId,count:cancelled,checkpointRetracted:true,effectReceiptCreated:false,usedCountersPreserved:true}));
            else if(retireClosedUnknownControllerHolds(metadataDatabase,terminalScope,current,rows=>terminal.receivedNativeReceipt(rows))){
              const checkpoint=metadataDatabase.readGet('SELECT * FROM activity_checkpoints WHERE run_id=?',runId),holds=metadataDatabase.readAll("SELECT * FROM activity_controller_reservations WHERE run_id=? AND state='reserved' ORDER BY action_id LIMIT 65",runId);
              const retiredCurrent=(hostId?:string)=>current()&&(!hostId||dispatches.some(row=>row.host_id===hostId))&&isDeepStrictEqual(metadataDatabase.readGet('SELECT * FROM activity_checkpoints WHERE run_id=?',runId),checkpoint)&&isDeepStrictEqual(metadataDatabase.readAll('SELECT * FROM game_host_dispatch WHERE run_id=? ORDER BY action_id LIMIT 65',runId),dispatches)&&isDeepStrictEqual(metadataDatabase.readAll("SELECT * FROM activity_controller_reservations WHERE run_id=? AND state='reserved' ORDER BY action_id LIMIT 65",runId),holds);
              closedUnknownControllerProofs.set(runId,retiredCurrent);
              console.info(JSON.stringify({event:'game-closed-unknown-controller-run-retired',runId,outcome:'unknown',worstCaseControllerHoldsPreserved:true,dispatchUncertaintyPreserved:true,checkpointRetracted:true,effectReceiptCreated:false,usedCountersPreserved:true,replayAllowed:false,hostOccupancyRetired:true}));
            }
          })().catch(()=>{console.info(JSON.stringify({event:'game-closed-controller-reconciliation-refused',runId,reason:'evidence_unavailable'}));}).finally(()=>{closedHostReconciliations.delete(runId);});
          closedHostReconciliations.set(runId,work);
        }
      }
    };
    this.ordinaryGameControllerReconcile=actor=>{
      if(this.dedicatedCtTiming)return;
      const bound=this.ubuntuGameBackend?.scope;
      if(bound&&bound.principalId===actor.principalId&&bound.contextBinding?.sessionId===actor.sessionId&&['assistantId','principalId','relationshipId','environmentId'].every(key=>(bound as any)[key]===configuration.template[key])&&actor.isCurrent(bound)===true){reconcileClosedControllerHolds(bound,()=>actor.isCurrent(bound)===true);return;}
      const rows=metadataDatabase.readAll("SELECT c.payload_json FROM activity_checkpoints c JOIN game_start_claims s ON s.run_id=c.run_id WHERE c.payload_json IS NOT NULL AND s.disposition IN ('stopped','completed') AND EXISTS(SELECT 1 FROM activity_controller_reservations r WHERE r.run_id=c.run_id AND r.state='reserved') LIMIT 65");
      if(rows.length>64)return;
      for(const row of rows){const scope=asObject(JSON.parse(String(row.payload_json)))?.scope as ActivityScope|undefined;
        if(scope&&scope.principalId===actor.principalId&&scope.contextBinding?.sessionId===actor.sessionId&&['assistantId','principalId','relationshipId','environmentId'].every(key=>(scope as any)[key]===configuration.template[key])&&actor.isCurrent(scope)===true){reconcileClosedControllerHolds(scope,()=>actor.isCurrent(scope)===true);break;}
      }
    };
    const sanityTiming=captureGameSanityTiming(configuration.sanityTiming);
    let visionRuntime:Awaited<ReturnType<typeof prepareGameVisionRuntime>>|undefined,visionPreparation:Promise<void>|undefined;
    const visionCurrent=()=>this.config===selectedConfig&&this.providers===registry&&this.admin===admin&&registry.inference===selectedProvider&&!!selectedProvider&&this.state==='ready'&&!this.profileSwitching&&!this.restoreQuarantine&&selectedConfig.providers.inference==='llama-cpp-local'&&registry.providers.inference?.status==='healthy'&&registry.providers.inference.fixture===false;
    const visionReady=()=>{
      if(configuration.gameFrameVision===undefined)return false;
      if(visionRuntime&&!visionRuntime.identityCurrent()&&(!this.ubuntuGameBackend?.scope||this.ubuntuGameBackend.nativePreparationUnstarted)){visionRuntime=undefined;visionPreparation=undefined;}
      if(!visionPreparation&&visionCurrent()&&profile){
        visionPreparation=prepareGameVisionRuntime({...(configuration.ordinarySessionLifetime==='sessionScoped'?{sceneIdentity:true as const}:{}),endpoint:profile.endpoint,model:profile.servedModelName,modelRevision:profile.modelRevision,descriptor:configuration.gameFrameVision,
          processingTimeoutMs:sanityTiming.visionMaximumDurationMs,idleTimeoutMs:sanityTiming.visionIdleTimeoutMs,slotAttemptTimeoutMs:sanityTiming.visionSlotAttemptTimeoutMs,maximumObservationAgeMs:sanityTiming.observationFreshnessMs,
          discovery:admin.discovery,selectionCurrent:visionCurrent,onFailure:value=>{try{this.dedicatedCtDiagnostic?.(value);}catch{}},...(configuration.onVisionObservation?{onInterpretedObservation:configuration.onVisionObservation}:{})
        }).then(runtime=>{visionRuntime=runtime;},()=>{visionPreparation=undefined;try{this.dedicatedCtDiagnostic?.({schemaVersion:'ct-runtime-first-cause/1',source:'game-vision',phase:'qualification',reason:'selected_image_service_qualification_unavailable'});}catch{}});
      }
      return visionCurrent()&&visionRuntime?.ready()===true;
    };
    const recoverClosedControllerSlot=async(bound:ActivityScope,actorCurrent:()=>boolean,signal:AbortSignal)=>{
      const slot=metadataDatabase.connection.prepare('SELECT run_id FROM game_controller_slots WHERE assistant_id=?').get(bound.assistantId);
      if(!slot||slot.run_id===bound.runId)return;
      const runId=String(slot.run_id);if(this.activeGameRuntimes.get(runId)?.isQuiescent()===false)throw new GameHostError(409,'game_run_cleanup_required');
      for(const table of ['activity_planning_reservations','activity_controller_reservations'])if(metadataDatabase.connection.prepare(`SELECT 1 FROM ${table} WHERE run_id=? AND state='reserved' LIMIT 1`).get(runId))throw new GameHostError(409,'game_run_settlement_required');
      const authentication=this.localAuth,custody=()=>!!authentication&&this.localAuth===authentication&&this.database===metadataDatabase&&!!canonicalAuthSessionCustody(authentication,metadataDatabase)&&this.config===selectedConfig&&this.state==='ready'&&!this.restoreQuarantine&&!this.profileSwitching&&!signal.aborted&&actorCurrent()===true;
      if(!custody())throw new GameHostError(403,'game_session_scope_denied');
      const terminal=await recoverOwnedC72Termination({stateRoot:configuration.nativePreparation.stateRoot,runId,pinsDigest:configuration.attach.pinsDigest,owner:bound,current:custody,signal});
      const current=()=>custody()&&terminal.current(),starts=new GameStartRepository(metadataDatabase,{maxClaims:64,maxAssistantSlots:4,limitsFor:()=>null,quarantined:()=>!current(),admissionCurrent:()=>false,inspectionCurrent:candidate=>isDeepStrictEqual(candidate,terminal.scope)&&current(),dispositionCurrent:(candidate,next,_revision,ref)=>next==='stopped'&&ref===terminal.receiptRef&&isDeepStrictEqual(candidate,terminal.scope)&&current()});
      const prior=starts.inspect(terminal.scope);if(!prior||!starts.noteDisposition(terminal.scope,'stopped',prior.revision,terminal.receiptRef))throw new GameHostError(409,'game_run_cleanup_required');
      console.info(JSON.stringify({event:'game-expired-run-terminal-recovered',runId,receiptRef:terminal.receiptRef,startChargePreserved:true}));
    };
    const construct=(runConfiguration:any)=>createUbuntuGameBackend(runConfiguration,{...(!this.dedicatedCtTiming?{ordinaryPlay:true,reconcileClosedControllerHolds,prepareForPlay:async(scope:ActivityScope,current:()=>boolean,signal:AbortSignal)=>{await recoverClosedControllerSlot(scope,current,signal);visionReady();await visionPreparation;if(configuration.gameFrameVision!==undefined&&!visionReady())throw new GameHostError(503,'game_vision_unavailable');reconcileClosedControllerHolds(scope,current);await Promise.all(closedHostReconciliations.values());}}:{}),database:metadataDatabase,identityDatabase:this.database,
      ...(this.dedicatedCtTiming?{executionOwner:{lifecycle:this.dedicatedCtTiming.lifecycle,maximumGameplayMs:this.dedicatedCtTiming.execution.maximumGameplayMs}}:{}),
      ...(configuration.gameFrameVision!==undefined?{gameFrameInterpretationReady:visionReady,gameFrameInterpretationFor:(scope:ActivityScope,session:any)=>{
        if(!visionReady()||!visionRuntime)throw Error('Qualified selected game image service required');return visionRuntime.forSession(scope,session);
      }}:{}),
      environmentId:this.sessionEnvironmentId,origin:()=>this.localOrigin,broker:()=>this.gameHost,
      inferenceSelection:()=>{const health=this.providers.providers.inference;return health?{configurationDigest:redactedDigest(this.config),providerRef:health.implementation,providerRevision:health.revision,model:this.config.inferenceProfile?.servedModelName??'unavailable',modelArtifactDigest:this.config.inferenceProfile?.modelArtifactDigest??null,healthy:health.status==='healthy',fixture:health.fixture}:null;},
      install:(value:any)=>{if(this.gameHost||this.gameRuntimeOptions)throw Error('Second CT runtime composition refused');if(this.config.profile==='test')throw Error('Production CT runtime requires a non-test authenticated backend');const runtime=captureGameRuntimeOptions(value.gameRuntime),host=new GameHostPort(metadataDatabase,{...value.gameHost,retiredHostCurrent:(runId:string,hostId:string)=>closedUnknownControllerProofs.get(runId)?.(hostId)===true});this.gameRuntimeOptions=runtime;this.gameHost=host;}
    });
    if(this.dedicatedCtTiming)this.ubuntuGameBackend=construct(configuration);
    else this.ubuntuGameBackend=createOrdinaryCtRunOwner(configuration,construct,(runId,release,actor)=>{
      const runtime=this.activeGameRuntimes.get(runId);
      if(runtime&&!runtime.isQuiescent())throw new GameHostError(409,'game_run_cleanup_required');
      const hasHeldPlanning=()=>!!metadataDatabase.connection.prepare("SELECT 1 FROM activity_planning_reservations WHERE run_id=? AND state='reserved' LIMIT 1").get(runId);
      if(hasHeldPlanning()){
        const quiescent=()=>this.config===selectedConfig&&this.providers===registry&&registry.inference===selectedProvider&&selectedProvider?.transportQuiescent===true&&(configuration.gameFrameVision===undefined||visionRuntime?.transportQuiescent()===true)&&this.state==='ready'&&!this.restoreQuarantine&&!this.profileSwitching&&!!runtime&&this.activeGameRuntimes.get(runId)===runtime&&runtime.isQuiescent()&&actor.isCurrent(runtime.scope)===true;
        if(!runtime||!retireClosedPlanningHolds(metadataDatabase,runtime.scope,quiescent))throw new GameHostError(409,'game_run_settlement_required');
      }
      if(metadataDatabase.connection.prepare("SELECT 1 FROM activity_controller_reservations WHERE run_id=? AND state='reserved' LIMIT 1").get(runId)){const terminalCurrent=closedUnknownControllerProofs.get(runId);if(!runtime||!terminalCurrent||!retireClosedUnknownControllerHolds(metadataDatabase,runtime.scope,()=>terminalCurrent()&&runtime.isQuiescent()&&actor.isCurrent(runtime.scope)===true,rows=>{const received=rows.filter(row=>row.receipt_digest!==null);return terminalCurrent()&&received.length===1?String(received[0]!.receipt_digest):null;}))throw new GameHostError(409,'game_run_settlement_required');}
      if(!release)return;
      runtime?.close();this.activeGameRuntimes.delete(runId);this.gameHost?.close();this.gameHost=undefined;this.gameRuntimeOptions=undefined;
    },selected=>{this.ordinaryCtCaptureSessionScoped=selected.ordinarySessionLifetime==='sessionScoped';this.ordinaryCtDiagnosticSeen.clear();this.ordinaryCtCaptureSelection=Object.freeze({runId:selected.template.runId,profile:Object.freeze({...selected.profile})});if(this.ordinaryCtCaptureFactory)this.ordinaryCtPrivateCapture=this.ordinaryCtCaptureFactory(selected.template.runId,this.ordinaryCtCaptureSessionScoped);else this.ordinaryCtPrivateCapture=undefined;});
  }
  private configureNativeObservation(options:ServerOptions):void{
    if(options.ubuntuNativeObservation===undefined)return;
    if(this.restoreQuarantine)throw Error('Native observation unavailable during restored-state quarantine');
    const configuration=this.config;
    this.nativeObservation=createUbuntuNativeObservation(options.ubuntuNativeObservation,{database:this.database,environmentId:this.sessionEnvironmentId,hostCurrent:()=>this.config===configuration&&this.config.profile!=='test'&&this.state==='ready'&&!this.profileSwitching&&!this.restoreQuarantine});
  }
  get health(): Json { const providerHealth: Record<string, ProviderInstanceHealth> = this.providers.providers; const ready = this.storageReady && this.providers.ready && this.state === "ready" && this.listening && !this.profileSwitching; const status = this.state === "starting" || this.profileSwitching ? "starting" : this.state === "draining" ? "draining" : this.state === "stopped" ? "stopped" : ready ? "ready" : "degraded"; return { status, profile: this.config.profile, configurationDigest: redactedDigest(this.config), inference: { model: this.config.inferenceProfile?.servedModelName ?? this.config.providers.inference, revision: this.config.inferenceProfile?.modelRevision ?? providerHealth.inference?.revision ?? "workspace" }, storage: this.storageReady ? "ready" : "unavailable", migrations: { applied: this.migrationRecords.length, ids: this.migrationRecords.map((migration) => migration.id), expectedIds: [...this.expectedMigrationIds] }, authority: this.localAuth ? "local-authenticated" : this.config.authority.provider === "fixture" ? "fixture-authenticated" : "unavailable", providers: providerHealth, acceptingInteractions: ready }; }
  private preferenceTimer?:NodeJS.Timeout;
  private eligiblePhoneActor(bound:LocalContext){
    const auth=this.localAuth!,access=this.historyReadAccess(bound);
    const endpoint=readSessionEndpoint(this.database,bound.sessionId).endpoint;
    if(!endpoint||endpoint.endpointClass!=='personalCompanion'||endpoint.privacyClass!=='personal'||endpoint.ownership!=='personal'||
       !access.ordinarySelf()||!this.audiencePermits(bound))throw new AuthenticationError(403,'private_phone_required');
    const identity=healthPolicyContextIdentity(this.database,bound);
    const current=()=>{try{auth.assertCurrent(bound,false);return access.current()&&access.ordinarySelf()&&this.audiencePermits(bound)&&
      healthPolicyDigest(healthPolicyContextIdentity(this.database,bound))===healthPolicyDigest(identity);}catch{return false;}};
    return {principalId:bound.principalId,endpointId:endpoint.endpointId,identity,current,
     recipientAllowed:(id:string)=>current()&&access.authorize(id)&&this.personalContextAllowed(id,bound.principalId)&&this.admin.calendarSourceAnswersAllowed(id,bound.principalId)&&
      !!this.database.connection.prepare("SELECT 1 FROM assistant_profiles WHERE assistant_id=? AND status='active'").get(id),
     assertCurrent:(administration:boolean)=>{if(!current())throw new AuthenticationError(403,'private_phone_required');auth.assertCurrent(bound,administration);},
     administrator:()=>auth.isSystemAdministrator(bound,true)};
  }
  private phoneWorkActive=false;
  private async workPhonePreference(){
    const owner=this.admin.healthPolicyOwner;
    if(!owner||!this.localAuth||!this.healthImports||this.phoneWorkActive||this.state!=='ready')return;
    const p=owner.preferences.next(Date.now());if(!p)return;
    this.phoneWorkActive=true;
    try{
     this.healthImports.recoverPhonePolicy();
     const candidates=this.database.connection.prepare("SELECT s.id FROM sessions s JOIN local_sessions l ON l.session_id=s.id WHERE l.principal_id=? AND s.endpoint_id=? AND s.status='active' ORDER BY (s.id=?) DESC,l.authenticated_at DESC LIMIT 8").all(p.principal_id,p.endpoint_id,p.session_id);
     let actor:ReturnType<typeof this.eligiblePhoneActor>|undefined;
     for(const candidate of candidates){
      try{const a=this.eligiblePhoneActor(this.localAuth.hostSessionContext(String(candidate.id)));
       if(a.principalId===p.principal_id&&a.endpointId===p.endpoint_id&&a.recipientAllowed(p.assistant_id)){actor=a;break;}
      }catch{/* A retired sign-in supplies no worker authority. */}
     }
     if(!actor)throw Error('private_phone_required');
     if(actor.principalId!==p.principal_id||actor.endpointId!==p.endpoint_id||!owner.preferences.fence(p))throw Error('phone_scope_changed');
     await this.healthImports.provision(actor,p,()=>owner.preferences.fence(p)&&actor!.current()&&actor!.recipientAllowed(p.assistant_id));
    }catch{if(this.state==='ready')owner.preferences.advance(p,'blocked',p.progress,Date.now()+30000);}finally{this.phoneWorkActive=false;}
  }
  async start(): Promise<void> { if (this.listening) return; try { assertPortableComputeConfiguration(); await ensureStorage(this.config); this.assertHostMigrationInventory(this.database);this.migrationRecords = this.database.migrate(); this.healthImports?.recoverPhonePolicy(); this.storageReady = true; await new Promise<void>((resolveStart, reject) => { const onError = (error: Error) => { this.server.off("listening", onListening); reject(error); }; const onListening = () => { this.server.off("error", onError); resolveStart(); }; this.server.once("error", onError); this.server.once("listening", onListening); this.server.listen(this.port, this.host); }); this.listening = true; await this.providers.probe(); this.state = this.providers.ready ? "ready" : "degraded"; this.startEmailSignal(); if(this.admin.healthPolicyOwner?.preferences.available()&&process.env.LIFESTREAM_PHONE_HEALTH_FEED_PAUSED!=='1'){this.preferenceTimer=setInterval(()=>this.workPhonePreference(),150);this.preferenceTimer.unref();} this.reminderHost?.start(); this.urgentAway?.start(); this.telegram?.start();this.telegramAlerts?.start(); if(this.state==="ready"){this.acknowledgments.start();this.experience.start();} } catch (error) {
      this.closeConversationHistory();
      try { await this.shutdown(); } catch {
        // Only this constructor's resources are retired after failed startup.
        this.server.closeAllConnections();this.database.close();this.state = "stopped";
      }
      throw error;
    }
  }
  async runBoundedWork<T>(work: Promise<T>): Promise<T> { if (this.state !== "ready") throw new Error("server is not accepting work"); const tracked = work.finally(() => this.activeWork.delete(tracked)); this.activeWork.add(tracked); return tracked as Promise<T>; }
  admitRelationalOpportunity(opportunity: Parameters<RelationalInitiativeCoordinator["admit"]>[0], eligibility: Parameters<RelationalInitiativeCoordinator["admit"]>[1]) { if (this.state !== "ready") return { admitted: false as const, reason: "endpointUnavailable" as const }; return this.initiative.admit(opportunity, eligibility); }
  async shutdown(deadlineMs = this.shutdownDeadlineMs): Promise<void> { if (this.state === "stopped") return; this.state = "draining";await this.roomRuntime?.close();this.roomRuntime=undefined;this.incidentReview?.close();await this.objectRuntime?.close();this.objectRuntime=undefined;await this.desktop?.close();this.desktop=undefined;this.emailSignal?.close();clearInterval(this.preferenceTimer);this.reminderHost?.close();this.healthImports?.stop(); await this.dedicatedCtBrowserOwner?.close();await this.dedicatedCtTiming?.lifecycle.stop('cancelled'); this.dailyPresence?.close();this.dailyPresence=null;closeCanonicalPresenceConfiguration(this.database); await this.ubuntuGameBackend?.close(); await this.nativeObservation?.close(); this.integrations?.close(); this.closeConversationHistory(); this.gameHost?.close(); this.dedicatedCtStore?.close(); this.telegramAlerts?.close();this.telegramAlerts=undefined;this.telegramNoticeAuthority=undefined;this.telegramAudience?.close();this.telegramAudience=undefined;await this.telegram?.close();this.telegram=undefined; this.urgentAway?.close(); this.urgentAttention.close(); this.sessionHandoff?.close(); this.acknowledgmentService?.close();this.acknowledgmentService=undefined; await this.experiential?.close();this.experiential=undefined; await this.automaticMemory.close(); this.audience?.close(); this.closePersonalAudienceFallback(); this.providers.world?.close(); this.providers.pwceCapabilities?.close(); this.invalidateRuntimeInputs('shutdown'); this.listening = false; for (const session of this.audioSessions) session.close(); this.audioSessions.clear(); this.audioServer.close(); const close = new Promise<void>((resolveClose) => this.server.close(() => resolveClose())); const bounded = Promise.allSettled([...this.activeWork]).then(() => undefined); await Promise.race([Promise.all([close, bounded]), new Promise<void>((resolveDeadline) => setTimeout(resolveDeadline, deadlineMs))]); this.server.closeAllConnections(); this.activeWork.clear();this.conversationHistory.clear(); this.initiativeHost.close(); this.admin.close(); this.pwceJournal?.close(); this.database.close(); this.state = "stopped"; }
  address(): { host: string; port: number } { const address = this.server.address(); if (!address || typeof address === "string") throw new Error("server is not listening"); return { host: address.address, port: address.port }; }
  private get localOrigin(): string { return `http://${this.host}:${this.address().port}`; }
  private get cookieName(): string { return `lifestream_${this.address().port}`; }
  private sessionToken(request: IncomingMessage): string { const entry = (request.headers.cookie ?? "").split(";").map(part => part.trim()).find(part => part.startsWith(`${this.cookieName}=`)); return entry?.slice(this.cookieName.length + 1) ?? ""; }
  private requestContext(request: IncomingMessage, administration: boolean): AuthContext | LocalContext | undefined {
    if (this.localAuth) {
      const context=this.localAuth.context(this.sessionToken(request),this.localOrigin,false);
      // Administrative idle expiry does not revoke conversation authentication.
      // Preserve that distinction on the wire so clients can request fresh
      // administration without discarding an otherwise current sign-in.
      if(context&&administration)this.localAuth.assertCurrent(context,true);
      // A scoped Settings request is bound before its first body await.
      // Legacy self-only requests continue through their original owners.
      if(context&&/^\/api\/(?:admin|authority)\/v1\//.test(requestPath(request)))
        return this.localAuth.bindContext(context,request.headers['x-lifestream-user-context']);
      // This original memory family now carries the original effective-subject
      // owner before its asynchronous body read. Other routes retain their owner.
      if(context&&/^\/api\/admin\/v1\/assistants\/[^/]+\/memories(?:\/[^/]+)*$/u.test(requestPath(request)))return this.localAuth.bindContext(context,request.headers['x-lifestream-user-context']);
      return context;
    }
    return this.config.authority.authentication === "fixture" ? fixtureContext(request, originFor(request)) : undefined;
  }
  private nativeObservationRequest(request:IncomingMessage){
    // Bind the original request before awaiting its body. A later user-context
    // switch must retire this request rather than silently changing owners.
    const base=this.gameHostActor(request,true),auth=this.localAuth!,raw=this.requestContext(request,true) as LocalContext;
    const local=auth.bindContext(raw,request.headers['x-lifestream-user-context']);
    const selectionSnapshot=()=>{
      const session=this.database.connection.prepare("SELECT conversation_id,endpoint_id,revision FROM sessions WHERE id=? AND status='active'").get(local.sessionId),selected=readSessionEndpoint(this.database,local.sessionId),endpoint=selected.endpoint;
      const registered=endpoint&&this.database.connection.prepare('SELECT configuration_revision,endpoint_class,ownership,health,profile_json FROM interaction_endpoints WHERE endpoint_id=?').get(endpoint.endpointId);
      const conversation=session&&this.database.connection.prepare('SELECT assistant_id,effective_user_id FROM conversation_catalog WHERE conversation_id=?').get(String(session.conversation_id));
      const owned=endpoint&&!!this.database.connection.prepare('SELECT 1 FROM endpoint_bindings WHERE principal_id=? AND endpoint_id=?').get(local.principalId,endpoint.endpointId);
      return JSON.stringify([session,selected,registered,conversation,owned]);
    };
    const originalSelection=selectionSnapshot();
    const assertSelectionCurrent=()=>{auth.assertCurrent(local,true);if(selectionSnapshot()!==originalSelection)throw new AuthenticationError(409,'native_observation_selection_changed');};
    let endpointPin:string|undefined;
    const endpointCurrent=(scope:ActivityScope)=>{
      try{
        if(!base.isCurrent(scope))return false;
        const selected=readSessionEndpoint(this.database,local.sessionId),endpoint=selected.endpoint;
        if(!endpoint||endpoint.endpointId!==scope.contextBinding.endpointId||endpoint.privacyClass!=='personal'||endpoint.ownership!=='personal'||endpoint.health!=='healthy'||!this.database.connection.prepare('SELECT 1 FROM endpoint_bindings WHERE principal_id=? AND endpoint_id=?').get(local.principalId,endpoint.endpointId))return false;
        const registered=this.database.connection.prepare('SELECT configuration_revision,endpoint_class,ownership,health,profile_json FROM interaction_endpoints WHERE endpoint_id=?').get(endpoint.endpointId);
        const conversation=this.database.connection.prepare('SELECT assistant_id,effective_user_id FROM conversation_catalog WHERE conversation_id=?').get(scope.contextBinding.conversationId);
        if(!registered||registered.ownership!=='personal'||registered.health!=='healthy'||!conversation||conversation.assistant_id!==scope.assistantId||conversation.effective_user_id!==local.principalId)return false;
        const pin=JSON.stringify([selected,registered,conversation]);endpointPin??=pin;return pin===endpointPin;
      }catch{return false;}
    };
    const actor=nativeObservationActor({...base,isCurrent:endpointCurrent},local,auth);
    const canonical=(scope:ActivityScope)=>({principalId:local.principalId,actorId:local.principalId,providerRef:'local-human',authenticationEvidenceRef:'',now:()=>new Date().toISOString(),assertCurrent:(binding:{assistantId:string;sessionId:string|null;endpointId:string;environmentId:string})=>{
      auth.assertCurrent(local,true);
      if(!actor.isCurrent(scope)||!auth.canAdminister(local,scope.assistantId)||binding.assistantId!==scope.assistantId||binding.sessionId!==local.sessionId||binding.endpointId!==scope.contextBinding.endpointId||binding.environmentId!==scope.environmentId)throw new AuthenticationError(403,'native_observation_scope_denied');
    }});
    return {actor,local,canonical,assertSelectionCurrent};
  }
  private gameCanonicalContext(local:LocalContext,actor:GameHostActor,scope:ActivityScope){
    const auth=this.localAuth!;
    return {principalId:local.principalId,actorId:local.principalId,providerRef:'local-human',authenticationEvidenceRef:'',now:()=>new Date().toISOString(),assertCurrent:(binding:{assistantId:string;sessionId:string|null;endpointId:string;environmentId:string})=>{auth.assertCurrent(local);if(!actor.isCurrent(scope)||!auth.canAdminister(local,scope.assistantId)||binding.assistantId!==scope.assistantId||binding.sessionId!==local.sessionId||binding.endpointId!==scope.contextBinding.endpointId||binding.environmentId!==scope.environmentId)throw new AuthenticationError(403,'game_authority_scope_denied');}};
  }
  private gameHostActor(request:IncomingMessage,administration:boolean,retainRuntimePort=false):GameHostActor {
    this.assertLocalRequest(request,true);
    if(!this.localAuth||this.restoreQuarantine)throw new AuthenticationError(503,'game_host_unavailable');
    const auth=this.localAuth,context=this.requestContext(request,administration) as LocalContext|undefined;
    if(!context)throw new AuthenticationError();
    const csrf=request.headers['x-lifestream-csrf'];if(typeof csrf!=='string')throw new AuthenticationError(403,'csrf_rejected');auth.csrf(context,csrf,administration);
    return this.gameHostActorForContext(context,retainRuntimePort,administration);
  }
  private gameHostActorForContext(context:LocalContext,retainRuntimePort=false,administration=false):GameHostActor{
    const auth=this.localAuth;if(!auth)throw new AuthenticationError();auth.assertCurrent(context,administration);
    if(!['127.0.0.1','localhost','::1'].includes(this.host))throw new AuthenticationError(503,'local_auth_requires_loopback_transport');
    if(context.origin!==this.localOrigin)throw new AuthenticationError(403,'origin_rejected');
    let pinned:string|undefined;
    const denied=(reason:string)=>{this.reportDedicatedCtDiagnostic('actor-current',reason);return false;};
    const current=(scope:ActivityScope)=>{
      try{
        try{auth.assertCurrent(context,false);}catch{return denied('actor_auth_not_current');}
        if(this.ubuntuGameBackend&&auth.effectiveUser(context)!==context.principalId)return denied('actor_effective_user_changed');
        if(this.restoreQuarantine||!this.audiencePermits(context)||scope.principalId!==context.principalId||scope.contextBinding.sessionId!==context.sessionId||!scope.relationshipId||scope.environmentId!==this.sessionEnvironmentId||!this.personalContextAllowed(scope.assistantId,scope.principalId))return denied('actor_context_preconditions_failed');
        if(!this.database.readGet('SELECT 1 FROM local_assistant_permissions WHERE principal_id=? AND assistant_id=? AND administer=1',context.principalId,scope.assistantId))return denied('actor_admin_permission_missing');
        const session=this.database.readGet("SELECT conversation_id,endpoint_id,revision FROM sessions WHERE id=? AND status='active'",context.sessionId),endpoint=readSessionEndpoint(this.database,context.sessionId);
        if(!session||session.conversation_id!==scope.contextBinding.conversationId||session.endpoint_id!==scope.contextBinding.endpointId||endpoint.endpoint?.endpointId!==scope.contextBinding.endpointId||endpoint.endpoint.privacyClass!=='personal'||endpoint.endpoint.health!=='healthy')return denied('actor_session_endpoint_not_current');
        const conversation=this.database.readGet('SELECT assistant_id,effective_user_id FROM conversation_catalog WHERE conversation_id=?',session.conversation_id);
        if(conversation&&(conversation.assistant_id!==scope.assistantId||conversation.effective_user_id!==scope.principalId))return denied('actor_conversation_identity_changed');
        const relationship=this.database.readGet('SELECT payload_json FROM assistant_relationships WHERE relationship_id=? AND assistant_id=? AND user_id=?',scope.relationshipId,scope.assistantId,context.principalId);
        if(!relationship||JSON.parse(relationship.payload_json as string).status!=='active'||this.admin.conversationRelationshipId(scope.assistantId,scope.relationshipId,context.principalId)!==scope.relationshipId)return denied('actor_relationship_not_current');
        const current=JSON.stringify([session,endpoint,relationship.payload_json,this.admin.contextBoundary(scope.assistantId,scope.relationshipId,context.principalId)]);
        pinned??=current;return pinned===current||denied('actor_selection_snapshot_changed');
      }catch{return denied('actor_current_check_threw');}
    };
    return Object.freeze({principalId:context.principalId,sessionId:context.sessionId,isCurrent:current,...(this.gameRuntimeOptions||retainRuntimePort?{runtimeFor:(scope:ActivityScope,repository:import('@lifestream/storage-sqlite').ActivityCheckpointRepository)=>{
      const denied=(phase:string,reason:string)=>{this.reportDedicatedCtDiagnostic(phase,reason);return false;};
      const refuse=(reason:string)=>{denied('runtime-for',reason);return null;};
      if(!this.gameRuntimeOptions)return refuse('runtime_configuration_missing');
      const options=this.gameRuntimeOptions,registry=this.providers,admin=this.admin,provider=registry.inference;
      if(this.activeGameRuntimes.size>=32)return refuse('runtime_capacity_exceeded');
      if(this.activeGameRuntimes.has(scope.runId))return refuse('runtime_run_already_present');
      if(!provider)return refuse('runtime_provider_missing');
      if(registry.providers.inference?.status!=='healthy')return refuse('runtime_provider_unhealthy');
      if(options.inferenceMode==='supervisedForeground'&&registry.providers.inference.fixture)return refuse('runtime_foreground_fixture_refused');
      if(!current(scope))return refuse('runtime_actor_not_current');
      const authorized=()=>{
        if(this.state!=='ready')return denied('runtime-current','runtime_server_not_ready');
        if(this.profileSwitching)return denied('runtime-current','runtime_profile_switching');
        if(this.providers!==registry)return denied('runtime-current','runtime_registry_changed');
        if(this.admin!==admin)return denied('runtime-current','runtime_admin_changed');
        if(registry.inference!==provider)return denied('runtime-current','runtime_provider_changed');
        if(registry.providers.inference?.status!=='healthy')return denied('runtime-current','runtime_provider_unhealthy');
        return current(scope)||denied('runtime-current','runtime_actor_not_current');
      };
      const decisionStartGate=options.sessionLifetime==='sessionScoped'?createGameDecisionStartGate():null;
      const runtime=createAuthenticatedGameRuntime(scope,options,repository,{current:authorized,
        prepare:()=>this.prepareRuntimeInput({assistantId:scope.assistantId,relationshipId:scope.relationshipId,userInput:''},context,'inactive','sessionEndpoint',authorized,'activityStep',undefined,!!this.dedicatedCtStore),
        cancel:key=>{if(options.inferenceMode==='supervisedForeground')admin.discovery.cancelSupervisedForeground(key,'scopeInvalidated');else admin.discovery.cancelBackground(key,'scopeInvalidated');},
        publishEpisode:episode=>this.publishGameEpisode(episode),
        run:(step,repo,publication,runCurrent)=>{
          const health=registry.providers.inference!,revision=health.revision;
          const selected={configurationDigest:redactedDigest(this.config),providerRef:health.implementation,providerRevision:revision,model:this.config.inferenceProfile?.servedModelName??'unavailable',modelArtifactDigest:this.config.inferenceProfile?.modelArtifactDigest??null,healthy:health.status==='healthy',fixture:health.fixture};
          const foreground=options.inferenceMode==='supervisedForeground',defaultBounds=foreground?undefined:providerPriorityBounds(this.config,health),qualification=foreground||defaultBounds?null:qualifiedGameInferenceBounds(options,selected),bounds=defaultBounds??qualification;
          const evidenceOwner=this.dedicatedCtEvidence,ordinaryCapture=this.ordinaryCtCaptureSelection?.runId===scope.runId?this.ordinaryCtPrivateCapture:undefined,privateCapture=this.dedicatedCtPrivateCapture??ordinaryCapture;
          const captureProfile=evidenceOwner?.profile??(ordinaryCapture?this.ordinaryCtCaptureSelection!.profile:undefined);
          let actualRequest:CtRequestProvenance|undefined,responseDigest:string|undefined;
          const planningProvider=evidenceOwner||privateCapture?{
            ...(provider.tokenize?{tokenize:provider.tokenize.bind(provider)}:{}),
            generate:async function*(request:Parameters<typeof provider.generate>[0],call:Parameters<typeof provider.generate>[1]){
              // Audit writes need fresh owner/privacy authorization. The original
              // finalized request is fully qualified once at real send admission.
              const current=()=>!call.signal.aborted&&(ordinaryCapture&&!evidenceOwner?authorized():runCurrent());
              const phaseTiming=(phase:string)=>{try{if(process.env.LIFESTREAM_TEXT_TIMING_DIAGNOSTICS==='1')console.info(JSON.stringify({event:'game-planning-phase',interactionId:request.scope.interactionId,phase,observedAtMs:Date.now()}));}catch{}};
              phaseTiming('provenance-entered');
              if(privateCapture&&provider.ctPrivateRequestCaptureSupported!==true)throw Error('CT private capture unavailable');
              // These inert diagnostic phases do not share an uninterrupted
              // currentness burst with planning admission or private-file writes.
              await new Promise<void>(resolve=>setImmediate(resolve));call.signal.throwIfAborted();
              const proof=captureCtRequestProvenance({...(ordinaryCapture&&!evidenceOwner?{purpose:'passiveOrdinaryCapture' as const}:{}),turn:step.turn,request,scope:step.scope,expectedProfile:captureProfile!,provider,providerSelection:()=>{
                const h=registry.providers.inference!;return {...selected,providerRevision:h.revision,healthy:h.status==='healthy',fixture:h.fixture};
              },current});
              evidenceOwner?.request(proof);await assertCtRequestProvenanceAfterYield(proof,request,provider,call.signal);actualRequest=proof;phaseTiming('provenance-completed');
              const hash=createHash('sha256');let outputBytes=0;let releaseDecisionStart:(()=>void)|undefined;
              try{for await(const chunk of provider.generate(request,privateCapture?{signal:call.signal,ctPrivateRequestCapture:async(actual,body)=>{await new Promise<void>(resolve=>setImmediate(resolve));call.signal.throwIfAborted();phaseTiming('private-capture-entered');const receipt=(ordinaryCapture?.forInteraction?.(request.scope.interactionId)??privateCapture).capture(proof,actual,provider,body,step.scope.runId);await assertCtRequestProvenanceAfterYield(proof,actual,provider,call.signal);phaseTiming('private-capture-completed');if(!runCurrent())throw Error('CT provider admission unavailable');assertCtRequestGenerationCurrent(proof,actual,provider);if(decisionStartGate){releaseDecisionStart=await decisionStartGate.start(call.signal,runCurrent);await assertCtRequestProvenanceAfterYield(proof,actual,provider,call.signal);assertCtRequestGenerationCurrent(proof,actual,provider);}phaseTiming('provider-send-qualified');return receipt.responseCapture;}}:call)){
                // The ordinary private sink is passive audit. The original game
                // coordinator yields and checks the finalized turn before every
                // consumed chunk; retain capture admission checks above without
                // duplicating that full authority graph for each audit fragment.
                if(evidenceOwner||!ordinaryCapture)await assertCtRequestProvenanceAfterYield(proof,request,provider,call.signal);else call.signal.throwIfAborted();
                if(chunk.kind==='text'){outputBytes+=Buffer.byteLength(chunk.text??'');if(outputBytes>32768)throw Error('ct_response_bounds');hash.update(chunk.text??'');}
                if(chunk.kind==='done')responseDigest=hash.digest('hex');
                yield chunk;
              }}finally{releaseDecisionStart?.();}
            }
          }:decisionStartGate?{...(provider.tokenize?{tokenize:provider.tokenize.bind(provider)}:{}),generate:async function*(request:Parameters<typeof provider.generate>[0],call:Parameters<typeof provider.generate>[1]){const release=await decisionStartGate.start(call.signal,runCurrent);try{for await(const chunk of provider.generate(request,call))yield chunk;}finally{release();}}}:provider;
          return runCheckpointedGamePlanning({...step,scope:structuredClone(step.scope),provider:planningProvider},{repository:repo,background:admin.discovery,...(options.inferenceMode==='supervisedForeground'?{inferenceMode:'supervisedForeground' as const,foreground:admin.discovery,sharingConsentCurrent:()=>approvedGameRuntimeRun(options,scope)?.sharedInference===true}:{}),providerRevision:revision,tokenizerIdentity:'selected-model-tokenizer:'+(this.config.inferenceProfile?.servedModelName??'unavailable'),...(bounds?{providerPreemptionBoundMs:bounds.preemptionBoundMs,providerSlotReleaseBoundMs:bounds.slotReleaseBoundMs}:{}),current:(scope,checkpoint)=>runCurrent()&&(!qualification||qualification.current())&&publication.current(scope,checkpoint),terminalRef:publication.terminalRef,publishDecision:result=>{
            if(!runCurrent()||!publication.publishDecision(result))return false;
            if(evidenceOwner){if(!actualRequest||!responseDigest)throw Error('ct_response_provenance_required');
              evidenceOwner.response(captureCtDecisionProvenance({requestEvidence:actualRequest,result,game:step.game,binding:step.binding,rawResponseDigest:responseDigest,inputMode:'textual-reviewed-frame-facts'}));}
            return true;
          }});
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
    const approvalTarget=request.method==='POST'&&/^\/api\/authority\/v1\/requests\/([0-9a-f-]{36})\/approve$/.exec(requestPath(request));
    if(approvalTarget)approvalResponseTargets.set(response,approvalTarget[1]!);
    const gameTarget=request.method==='POST'?/^\/api\/runtime\/v1\/game-session\/(media|status|play|native-review|native-approve|permission|native-frame-review|native-frame-approve|start|stop)$/.exec(requestPath(request)):null;
    if(gameTarget){gameResponseTargets.set(response,gameTarget[1]!);const requestId=randomUUID();gameResponseTiming.set(response,{requestId,started:performance.now()});response.setHeader('x-lifestream-request-id',requestId);}
    normalizeLoopbackBrowserRequest(request,this.localOrigin,this.loopbackBrowserOrigin,!['GET','HEAD'].includes(request.method??'GET'));
    const path = requestPath(request), method = request.method ?? "GET";
    if (this.state === "draining" || this.state === "stopped") { response.setHeader("connection", "close"); throw new AuthenticationError(503, "server_draining"); }
    if(path==='/api/runtime/v1/ct-browser-owner'){
      this.assertLocalRequest(request,method!=='GET');
      const local=this.requestContext(request,true) as LocalContext|undefined;if(!local)throw new AuthenticationError();
      if(!['GET','POST'].includes(method))return json(response,405,{code:'ct_browser_owner_method_required'});
      if(method==='POST')this.localAuth!.csrf(local,String(request.headers['x-lifestream-csrf']??''),true);
      if(new URL(request.url??'',this.localOrigin).search)throw new AuthenticationError(422,'ct_browser_owner_closed_body_required');
      const owner=this.dedicatedCtBrowserOwner;if(!owner){if(method==='POST')throw new AuthenticationError(409,'ct_browser_owner_unavailable');return json(response,200,{schemaVersion:'ct-browser-owner-review/1',state:'unavailable',canBind:false});}
      if(method==='GET')return json(response,200,owner.review(request));
      if(method!=='POST')return json(response,405,{code:'ct_browser_owner_method_required'});
      const before=owner.capture(request),body=await readBody(request);before.assertCurrent();
      return json(response,200,owner.accept(request,body));
    }
    if(path.startsWith('/api/runtime/v1/native-observation/')){
      try{
        const owner=this.nativeObservation;
        if(!owner)return json(response,503,{code:'native_observation_unavailable'});
        if(method!=='POST')return json(response,405,{code:'method_not_allowed'});
        const action=path.slice('/api/runtime/v1/native-observation/'.length);
        if(!['status','bind','native-review','native-approve','start','observe','stop'].includes(action))return json(response,404,{code:'not_found'});
        const {actor,local,canonical,assertSelectionCurrent}=this.nativeObservationRequest(request);
        const body=await readCanonicalAuthorityBody(request);
        assertSelectionCurrent();
        if(action!=='start'&&action!=='native-approve'&&(!body||Array.isArray(body)||Object.keys(body).length))return json(response,400,{code:'invalid_native_observation_request'});
        if(action==='status')return json(response,200,owner.status(actor));
        if(action==='bind'){
          if(!this.localAuth!.canAdminister(local,owner.assistantId))throw new AuthenticationError(403,'native_observation_scope_denied');
          const row=this.database.connection.prepare("SELECT conversation_id,endpoint_id FROM sessions WHERE id=? AND status='active'").get(local.sessionId),endpoint=readSessionEndpoint(this.database,local.sessionId).endpoint;
          const conversation=row&&this.database.connection.prepare('SELECT assistant_id,effective_user_id FROM conversation_catalog WHERE conversation_id=?').get(String(row.conversation_id));
          if(!row||!endpoint||row.endpoint_id!==endpoint.endpointId||endpoint.privacyClass!=='personal'||endpoint.ownership!=='personal'||endpoint.health!=='healthy'||!conversation||conversation.assistant_id!==owner.assistantId||conversation.effective_user_id!==local.principalId||!this.database.connection.prepare('SELECT 1 FROM endpoint_bindings WHERE principal_id=? AND endpoint_id=?').get(local.principalId,endpoint.endpointId))throw new GameHostError(409,'native_observation_endpoint_required');
          return json(response,200,owner.bind(actor,{sessionId:local.sessionId,conversationId:String(row.conversation_id),endpointId:endpoint.endpointId,environmentId:this.sessionEnvironmentId}));
        }
        const scope=owner.scope;if(!scope)throw new GameHostError(409,'native_observation_binding_required');
        if(action==='native-review')return json(response,200,owner.reviewNative(actor,canonical(scope)));
        if(action==='native-approve')return json(response,200,owner.approveNative(actor,body,canonical(scope)));
        if(action==='start')return json(response,200,await owner.start(actor,body,canonical(scope)));
        if(action==='observe')return json(response,200,await owner.observe(actor,body,canonical(scope)));
        if(action==='stop')return json(response,200,await owner.stop(actor));
      }catch(error){if(error instanceof GameHostError)return json(response,error.status,{code:error.code});throw error;}
      return;
    }
    if(path==='/api/runtime/v1/game-session/play'){
      const controller=new AbortController(),onClose=()=>{if(!response.writableEnded)controller.abort();};response.once('close',onClose);if(request.destroyed)controller.abort();
      try{
        if(method!=='POST')return json(response,405,{code:'method_not_allowed'});
        const backend=this.ubuntuGameBackend;if(!backend||this.dedicatedCtTiming)throw new GameHostError(409,'game_play_unavailable');
        const base=this.gameHostActor(request,true,true),raw=this.requestContext(request,true) as LocalContext;
        const binding=bindGameplayRequest(this.localAuth!,raw,request.headers['x-lifestream-user-context'],base,this.database),{actor,local}=binding;
        const body=await readCanonicalAuthorityBody(request);binding.assertCurrent();
        if(!body||Array.isArray(body)||Object.keys(body).length)throw new GameHostError(400,'invalid_game_session_request');
        if(controller.signal.aborted)throw new GameHostError(409,'game_play_cancelled');
        if(!this.localAuth!.canAdminister(local,backend.assistantId))throw new GameHostError(403,'game_session_scope_denied');
        const before=backend.status(actor);
        if(before.state==='stopped'){if(!backend.nextRun)throw new GameHostError(409,'game_run_unavailable');await backend.nextRun(actor);binding.assertCurrent();}
        if(!backend.scope){
          const row=this.database.connection.prepare("SELECT conversation_id,endpoint_id FROM sessions WHERE id=? AND status='active'").get(local.sessionId),endpoint=readSessionEndpoint(this.database,local.sessionId).endpoint;
          if(!row||!endpoint||row.endpoint_id!==endpoint.endpointId)throw new GameHostError(409,'game_session_endpoint_required');
          backend.bind(actor,{sessionId:local.sessionId,conversationId:String(row.conversation_id),endpointId:endpoint.endpointId,environmentId:this.sessionEnvironmentId});
        }
        const scope=backend.scope!,context=this.gameCanonicalContext(local,actor,scope);
        const current=()=>{try{binding.assertCurrent();return !controller.signal.aborted&&this.state==='ready'&&this.ubuntuGameBackend===backend&&actor.isCurrent(scope);}catch{return false;}};
        const approveController=async(pending:any)=>{
          if(!current()||!this.canonicalAuthority||pending.requestedClass!=='allowSession'||pending.principalId!==local.principalId||pending.assistantId!==scope.assistantId||pending.sessionId!==scope.contextBinding.sessionId||pending.endpointId!==scope.contextBinding.endpointId||pending.environmentId!==scope.environmentId||!isDeepStrictEqual(pending.scope,backend.operation))throw new GameHostError(403,'game_controller_grant_required');
          if(pending.state==='approved')return; // Same unused run only; canStart revalidates it.
          const requestId=randomUUID(),correlationId=randomUUID(),payload={requestId:pending.requestId,expectedRevision:pending.revision,confirmationDigest:pending.confirmationDigest,grantClass:pending.requestedClass,expiresAt:pending.grantExpiresAt,reviewAfter:pending.reviewAfter};
          const result=await this.canonicalAuthority.handle('POST','/api/authority/v1/requests/'+pending.requestId+'/approve',local,{schemaVersion:'1.0.0',requestId,correlationId,idempotencyKey:randomUUID(),payload},{},{requestId,correlationId,deadlineAt:new Date(Date.now()+5000).toISOString(),executionMode:'live',signal:controller.signal,isCurrent:current});
          if(result.status!==200||!current())throw new GameHostError(409,'game_controller_grant_required');
          this.localAuth!.touch(local);
        };
        return json(response,200,await backend.play(actor,context,()=>{binding.assertCurrent();return actor;},approveController,controller.signal));
      }catch(error){if(error instanceof GameHostError)return json(response,error.status,{code:error.code});throw error;}
      finally{response.removeListener('close',onClose);controller.abort();}
    }
    if(path.startsWith('/api/runtime/v1/game-session/')){
      try{
       if(!this.ubuntuGameBackend)return json(response,503,{code:'game_session_unavailable'});
       const base=this.gameHostActor(request,true,true),raw=this.requestContext(request,true) as LocalContext;
       const binding=bindGameplayRequest(this.localAuth!,raw,request.headers['x-lifestream-user-context'],base,this.database),{actor,local}=binding;
       if(method!=='POST')return json(response,405,{code:'method_not_allowed'});
       const body=await readCanonicalAuthorityBody(request),action=path.slice('/api/runtime/v1/game-session/'.length);
       binding.assertCurrent();
       if(action!=='start'&&action!=='native-approve'&&action!=='native-frame-approve'&&(!body||Array.isArray(body)||Object.keys(body).length))return json(response,400,{code:'invalid_game_session_request'});
       if(action==='next-run'){if(!this.ubuntuGameBackend.nextRun)throw new GameHostError(409,'game_run_unavailable');return json(response,200,await this.ubuntuGameBackend.nextRun(actor));}
       if(action==='media'){
        const controller=new AbortController(),onClose=()=>controller.abort();response.once('close',onClose);
        try{
         const stream=this.ubuntuGameBackend.media(actor,controller.signal);
         for await(const packet of stream){binding.assertCurrent();if(controller.signal.aborted)break;if(!response.headersSent)response.writeHead(200,{'content-type':'application/x-lifestream-game-media','cache-control':'no-store','x-content-type-options':'nosniff'});if(!response.write(packet))await new Promise<void>(resolve=>{const finish=()=>{response.off('drain',finish);response.off('close',finish);resolve();};response.once('drain',finish);response.once('close',finish);});}
         if(!response.writableEnded)response.end();
        }catch(error){gamePreparationFailure(this.ubuntuGameBackend?.scope?.runId??'unbound','media',error);if(!response.headersSent)throw new GameHostError(503,'game_live_media_unavailable');if(!response.writableEnded)response.end();}
        finally{response.removeListener('close',onClose);controller.abort();}
        return;
       }
       if(action==='status'){this.ordinaryGameControllerReconcile?.(actor);return json(response,200,this.ubuntuGameBackend.status(actor));}
       if(action==='bind'){
        const context=local;
        if(!this.localAuth!.canAdminister(context,this.ubuntuGameBackend.assistantId))throw new AuthenticationError(403,'game_session_scope_denied');
        const row=this.database.connection.prepare("SELECT conversation_id,endpoint_id FROM sessions WHERE id=? AND status='active'").get(context.sessionId),endpoint=readSessionEndpoint(this.database,context.sessionId).endpoint;
        if(!row||!endpoint||row.endpoint_id!==endpoint.endpointId)throw new GameHostError(409,'game_session_endpoint_required');
        return json(response,200,this.ubuntuGameBackend.bind(actor,{sessionId:context.sessionId,conversationId:String(row.conversation_id),endpointId:endpoint.endpointId,environmentId:this.sessionEnvironmentId}));
       }
       const scope=this.ubuntuGameBackend.scope;if(!scope)throw new GameHostError(409,'game_session_binding_required');
       if(action==='permission')return json(response,200,await this.ubuntuGameBackend.review(actor,this.gameCanonicalContext(local,actor,scope)));
       if(action==='native-review')return json(response,200,this.ubuntuGameBackend.reviewNative(actor,this.gameCanonicalContext(local,actor,scope)));
       if(action==='native-approve')return json(response,200,this.ubuntuGameBackend.approveNative(actor,body,this.gameCanonicalContext(local,actor,scope)));
       if(action==='native-frame-review')return json(response,200,await this.ubuntuGameBackend.reviewFrame(actor,this.gameCanonicalContext(local,actor,scope)));
       if(action==='native-frame-approve')return json(response,200,await this.ubuntuGameBackend.approveFrame(actor,body,this.gameCanonicalContext(local,actor,scope)));
       if(action==='start')return json(response,200,await this.ubuntuGameBackend.start(actor,body,this.gameCanonicalContext(local,actor,scope),()=>{binding.assertCurrent();return actor;}));
       if(action==='stop')return json(response,200,await this.ubuntuGameBackend.stop(actor));
       return json(response,404,{code:'not_found'});
      }catch(error){if(error instanceof GameHostError)return json(response,error.status,{code:error.code});throw error;}
    }
    if(isGameHostPath(path))return handleGameHostHttp(this.gameHost,request,response,path,administration=>this.gameHostActor(request,administration));
    if (this.localAuth) this.assertLocalRequest(request, !["GET", "HEAD"].includes(method));
    if(desktopPath(path)){
      if(!this.desktopConfig||!this.localAuth)return json(response,404,{code:'notFound'});
      if(this.state!=='ready'||this.restoreQuarantine||this.profileSwitching)throw new AuthenticationError(423,'desktop_scope_unavailable');
      this.desktop??=new DesktopHttp(new DesktopSessions(this.database,this.desktopConfig,()=>this.foregroundSpeech.size>0),
        (req,attachment)=>this.desktopCaller(req,attachment),readBody);
      return this.desktop.handle(request,response);
    }
    if (path.startsWith('/api/runtime/v1/email/')) return this.handleEmailSignal(request, response, path, method);
    if(isDailyPresencePath(path))return handleDailyPresenceHttp({configurationSupplied:this.presenceConfigurationSupplied,presence:this.restoreQuarantine?null:this.dailyPresence,authenticate:req=>{const actor=this.requestContext(req,false) as LocalContext|undefined;if(!this.localAuth||!actor||this.sessionEnded(actor.sessionId))throw new AuthenticationError();const c=this.localAuth.bindContext(actor,req.headers["x-lifestream-user-context"]);if(this.localAuth.effectiveUser(c)!==c.principalId)throw new AuthenticationError(403,"camera_presence_self_required");return c;},csrf:(c,token)=>this.localAuth!.csrf(c,token,false)},request,response,path).catch(error=>{if(error instanceof UbuntuPresenceHostError)return json(response,error.status,{code:error.code});throw error;});
    if ((path === '/daily' || path.startsWith('/daily/')) && await serveDailyWeb(request, response)) return;
    if(this.restoreQuarantine && (path.startsWith('/api/authority/')||CanonicalCapabilityPreparation.matches(path)||CanonicalCapabilityDispatch.matches(path)))throw new AuthenticationError(423,'restored_authority_quarantined');
    if(path==='/api/runtime/v1/recovery'&&method==='GET'){if(!this.localAuth)throw new AuthenticationError(401,'authentication_required');if(!this.requestContext(request,true))throw new AuthenticationError();return json(response,200,{quarantined:this.restoreQuarantine,authority:this.restoreQuarantine?'withheld':'configured',humanAcceptance:false});}
    if(this.localAuth&&['/api/runtime/v1/messages','/api/runtime/v1/stt','/api/runtime/v1/tts'].includes(path)){const context=this.requestContext(request,false);if(context&&this.sessionEnded(context.sessionId))return json(response,409,{code:'session_ended',message:'This conversation has moved. Sign in again to start another conversation here.'});}
    if(path==='/api/runtime/v1/room-following')return roomRequest({
      request,response,auth:this.localAuth,actor:this.requestContext(request,true) as LocalContext|undefined,
      runtime:()=>this.following(),permitted:(c,a)=>this.followingPermitted(c,a),uuid:validUuid,read:readBody,send:json});
    if(path==='/api/runtime/v1/handoff'||/^\/api\/runtime\/v1\/sessions\/[^/]+\/handoff$/.test(path))return this.handleHandoff(request,response,path,method);
    if (path.startsWith("/api/auth/v1/")) return this.handleAuthentication(request, response);
    if (path.startsWith('/api/runtime/vision/v1/')) return handleVisualInput(request,response,path,method,{
      visualInput:this.visualInput,localAuth:this.localAuth,validUuid,json,
      context:()=>this.requestContext(request,false) as LocalContext|undefined,
      ready:()=>this.state==='ready'&&!this.restoreQuarantine,
      sessionEnded:id=>this.sessionEnded(id),
      runtimeAuthorized:id=>this.runtimeAuthorized(request,id),
      personalEndpoint:id=>readSessionEndpoint(this.database,id).endpoint?.privacyClass==='personal',
      audiencePermits:actor=>this.audiencePermits(actor)
    });
    if(/^\/api\/admin\/v1\/assistants\/[^/]+\/relationships\/[^/]+\/autonomy\/v1$/.test(path))return this.handleAutonomy(request,response,path,method);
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
    if(/^\/api\/admin\/v1\/assistants\/[^/]+\/voices(?:\/(?:activate|rollback|remove))?$/.test(path))return this.handleSavedVoices(request,response);
    if(/^\/api\/admin\/v1\/assistants\/[^/]+\/voice-references$/.test(path))return this.handleVoiceReferences(request,response);
    if (this.localAuth && (path.startsWith("/api/admin/v1/") || path.startsWith("/api/authority/v1/"))) {
      const context = this.requestContext(request, true) as LocalContext | undefined; if (!context) throw new AuthenticationError(); const githubRequestScope=(GitHubEnrollmentHttp.matches(path)||/^\/api\/admin\/v1\/assistants\/[^/]+\/relationships\/[^/]+\/integrations\/context$/.test(path))?{authentication:this.localAuth,database:this.database,config:this.config,admin:this.admin,endpointBinding:JSON.stringify(readSessionEndpoint(this.database,context.sessionId)),audienceRevision:this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision??null}:null;
      if(method==='POST'&&/\/tools\/invocations\/[^/]+\/(confirm|resume-approved|request-approval|dispatch)$/.test(path)&&
        dispatchHeld(this.database.path))throw new AuthenticationError(503,'paired_backup_retry_after_review');
      const body = method === "GET" ? {} : asObject(await ((CanonicalAuthorityApi.matches(path) || CanonicalCapabilityPreparation.matches(path) || CanonicalCapabilityDispatch.matches(path) || GitHubEnrollmentHttp.matches(path)) ? readCanonicalAuthorityBody(request) : readBody(request))); if (!body) throw new AuthenticationError(422, "invalid_request");
      if (method !== "GET") { this.localAuth.csrf(context, String(request.headers["x-lifestream-csrf"] ?? "")); if (body.authoredBy === "ai" || body.authoredBy === "model") throw new AuthenticationError(403, "ai_change_requires_proposal_review"); }
      const availability=path.match(/^\/api\/authority\/v1\/assistants\/([a-f0-9-]{36})\/availability$/);
      if(availability){
        if(method!=='GET'||request.url?.includes('?'))throw new AuthenticationError(422,'invalid_availability_request');
        const assistantId=availability[1]!,auth=this.localAuth,owner=auth.bindContext(context,request.headers['x-lifestream-user-context']);
        const allowed=auth.canAdminister(owner,assistantId)&&!this.restoreQuarantine&&this.audiencePermits(owner);
        const world=this.config.authority.provider==='pwce';
        const same=auth.effectiveUser(owner)===owner.principalId;
        const operations={
          capabilities:{discover:allowed&&(world?!!this.pwcePreparation:!!this.canonicalPreparation)},
          grants:{inspect:allowed&&(world?!!this.config.pwceProfile:!!this.canonicalAuthority)},
          skills:{inspect:allowed&&!world&&!!this.securityAdmin},
          proposals:{readById:allowed&&same}
        };
        auth.assertCurrent(owner);
        return json(response,200,{schemaVersion:'1.0.0',assistantId,principalId:auth.effectiveUser(owner),grantsAuthority:false,operations});
      }
      const preparationInspectionPath=/^\/api\/authority\/v1\/assistants\/[^/]+\/tools\/invocations\/[^/]+\/preparation$/.test(path);
      if(preparationInspectionPath){
        if(method!=='GET')throw new AuthenticationError(405,'capability_inspection_method_not_allowed');
        if(request.url?.includes('?'))throw new AuthenticationError(422,'invalid_preparation_query');
        // CT retains its own exact run request, not a generic integration
        // preparation. Resolve that owner before any generic retained guard.
        if(this.config.authority.provider!=='pwce'){
          const parts=path.split('/').filter(Boolean);let retained;
          try{retained=this.ubuntuGameBackend?.inspectControllerPreparation(context,parts[4]!,parts[7]!);}
          catch(error){if(error instanceof GameHostError)throw new AuthenticationError(error.status,error.code);throw error;}
          if(retained)return json(response,200,retained);
        }
      }
      if(method==='POST'&&attentionReceiptPath(path)){
        if(request.url?.includes('?'))throw new AuthenticationError(422,'invalid_attention_receipt_query');
        const parts=path.split('/').filter(Boolean),assistantId=parts[4]!,relationshipId=parts[6]!;
        // Original Daily read authority: actual self-bound healthy personal
        // endpoint and current private audience, plus existing admin permission.
        const actor=this.localAuth.bindContext(context,request.headers['x-lifestream-user-context']);
        const access=this.dailyReadAccess(actor);access.assertCurrent(true);
        const authorized=()=>{try{return access.current(true)&&this.localAuth!.canAdminister(actor,assistantId);}catch{return false;}};
        const result=this.initiativeHost.inspectAttentionReceipt(body,{owner:()=>this.admin.initiativeOwner(assistantId,relationshipId,actor.principalId),session:()=>{const endpoint=readSessionEndpoint(this.database,actor.sessionId);const row=this.database.connection.prepare("SELECT conversation_id AS conversationId FROM sessions WHERE id=? AND status='active'").get(actor.sessionId) as {conversationId:string}|undefined;return endpoint.endpoint&&row?{sessionId:actor.sessionId,conversationId:row.conversationId,revision:endpoint.revision,endpoint:endpoint.endpoint}:undefined;},authorized});
        return json(response,result.status,result.body);
      }
      const initiativePath=/^\/api\/admin\/v1\/assistants\/[^/]+\/relationships\/[^/]+\/initiative\/v1$/u.test(path);
      if(method==="POST"&&initiativePath&&!["inspect","draft","preview","activate","rollback","compare"].includes(String(body.operation)))return this.handleInitiative(request,response,path,context,body);
if(GitHubEnrollmentHttp.matches(path)){
        if(!this.githubEnrollment)throw new AuthenticationError(404,'integration_not_enabled');
        if(request.url?.includes('?'))throw new AuthenticationError(422,'github_enrollment_invalid_query');
        const assistantId=path.split('/')[5]!,controller=new AbortController(),onClose=()=>{if(!response.writableEnded)controller.abort();};response.once('close',onClose);
        // A returned private scope is a new generation. Pin before reading the
        // body and latch withdrawal through the existing runtime fence registry.
        let closed=false;
        const current=()=>{if(closed)return false;try{this.localAuth!.assertCurrent(context);const endpoint=readSessionEndpoint(this.database,context.sessionId);const allowed=!controller.signal.aborted&&!this.restoreQuarantine&&!this.sessionEnded(context.sessionId)&&!['draining','stopped'].includes(this.state)&&context.owner&&this.localAuth!.canAdminister(context,assistantId)&&this.audiencePermits(context)&&endpoint.endpoint?.privacyClass==='personal'&&endpoint.endpoint.health==='healthy'&&githubRequestScope?.endpointBinding===JSON.stringify(endpoint)&&githubRequestScope.audienceRevision===(this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision??null);if(!allowed)closed=true;return allowed;}catch{closed=true;return false;}};
        const fence={sessionId:context.sessionId,current,abort:()=>{closed=true;controller.abort();}};this.runtimeFences.add(fence);
        try{const work=this.githubEnrollment!.handle(method,path,context,body,controller.signal,current);this.activeWork.add(work);let result;try{result=await work;}finally{this.activeWork.delete(work);}if(!current())throw new AuthenticationError(403,'github_scope_changed');if(method==='POST'){this.localAuth.touch(context);this.invalidateRuntimeInputs('githubEnrollmentChanged');}return json(response,result.status,result.body);}finally{this.runtimeFences.delete(fence);response.removeListener('close',onClose);controller.abort();}
      }
      if(this.integrations&&/^\/api\/authority\/v1\/assistants\/[^/]+\/tools\/invocations\/[^/]+(?:\/(?:dispatch|reconcile|preparation))?$/.test(path))await this.integrations.refreshRetainedAccess(path.split('/').filter(Boolean)[7]!,context,AbortSignal.timeout(5000));
if(/^\/api\/admin\/v1\/assistants\/[^/]+\/relationships\/[^/]+\/integrations\/context$/.test(path)){
        if(!this.integrations)throw new AuthenticationError(404,"integration_not_enabled");
        const parts=path.split("/").filter(Boolean),assistantId=parts[4]!,relationshipId=parts[6]!;
        if(method!=="POST"||request.url?.includes("?")||Object.keys(body).some(k=>!["userInput","context"].includes(k))||typeof body.userInput!=="string"||body.userInput.length>4000||typeof body.context!=="string"||!body.context||body.context.length>200)throw new AuthenticationError(422,"invalid_integration_context");
        if(!this.localAuth.canAdminister(context,assistantId))throw new AuthenticationError(404,"integration_not_found");
        const endpoint=readSessionEndpoint(this.database,context.sessionId).endpoint;
        if(!endpoint||endpoint.privacyClass!=="personal"||endpoint.health!=="healthy")throw new AuthenticationError(403,"integration_personal_endpoint_required");
        const current=()=>{try{
          if(!githubRequestScope)return false;
          this.localAuth!.assertCurrent(context);
          const privateAllowed=this.audiencePermits(context),audienceRevision=this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision??null;
          this.localAuth!.assertCurrent(context);
          return privateAllowed&&!this.restoreQuarantine&&!this.profileSwitching&&!this.sessionEnded(context.sessionId)&&!['draining','stopped'].includes(this.state)&&this.localAuth!.canAdminister(context,assistantId)&&githubRequestScope.authentication===this.localAuth&&githubRequestScope.database===this.database&&githubRequestScope.config===this.config&&githubRequestScope.admin===this.admin&&githubRequestScope.endpointBinding===JSON.stringify(readSessionEndpoint(this.database,context.sessionId))&&githubRequestScope.audienceRevision===audienceRevision;
        }catch{return false;}};
        if(!current())throw new AuthenticationError(403,'integration_private_scope_required');
        const prepared=this.integrations.withLocal(context,()=>this.admin.getPreparedRelationshipContext(assistantId,relationshipId,context.principalId,{userInput:body.userInput as string,audienceScope:"authenticatedSession"}));
        if(!current())throw new AuthenticationError(403,'integration_private_scope_required');
        if(!prepared)throw new AuthenticationError(404,"integration_relationship_not_found");return json(response,200,{prepared,authority:false});
      }
      const canonicalPath = CanonicalAuthorityApi.matches(path);
      const cancellation = new AbortController();
      const onClose=()=>{if(!response.writableEnded)cancellation.abort();};response.once("close",onClose);
      const call={requestId:randomUUID(),correlationId:randomUUID(),deadlineAt:new Date(Date.now()+5000).toISOString(),executionMode:"live" as const,signal:cancellation.signal,isCurrent:()=>{try{this.localAuth!.assertCurrent(context);const assistantId=path.split("/").filter(Boolean)[4];if(this.integrations&&/^\/api\/authority\/v1\/assistants\/[^/]+\/tools\/invocations\/[^/]+/.test(path))this.integrations.assertRetainedAccess(path.split('/').filter(Boolean)[7]!,context);return (canonicalPath || !!assistantId&&this.localAuth!.canAdminister(context,assistantId))&&!["draining","stopped"].includes(this.state);}catch{return false;}}};
      let result: AdminResult & { replayed?: boolean };
      try {if(method==='GET'&&path==='/api/authority/v1/grants'&&this.config.authority.provider==='pwce'){result=await this.pwceGrantList(request.url??path,context,{...call,requestId:typeof request.headers["x-request-id"]==="string"?request.headers["x-request-id"]:call.requestId,correlationId:typeof request.headers["x-correlation-id"]==="string"?request.headers["x-correlation-id"]:call.correlationId});}
      else if(/^\/api\/authority\/v1\/assistants\/[^/]+\/tools\/world-readiness$/.test(path)&&this.config.authority.provider==='pwce'){
        if(method!=='GET')throw new AuthenticationError(405,'world_read_only');
        if(request.url?.includes('?'))throw new AuthenticationError(422,'world_invalid_query');
        const {owner}=this.pwceCapabilityOwner(path.split('/').filter(Boolean)[4]!,context,call);
        const world=this.providers.world;
        const current=()=>!!world&&this.providers.world===world&&owner.isCurrent()&&this.audiencePermits(context);
        if(!world||!current())throw new AuthenticationError(403,'world_unavailable');
        let report;
        try{report=await world.probe(call.signal,{...owner,isCurrent:current});}
        catch{throw new AuthenticationError(503,'world_unavailable');}
        if(!current())throw new AuthenticationError(403,'world_unavailable');
        result={status:200,body:report};
      }
      else if(/^\/api\/authority\/v1\/assistants\/[^/]+\/tools\/grant-summary-evidence\/[^/]+$/.test(path)&&this.config.authority.provider==='pwce'){
        if(method!=='GET')throw new AuthenticationError(405,'pwce_grant_evidence_read_only');if(request.url?.includes('?'))throw new AuthenticationError(422,'authority_invalid_query');const parts=path.split('/').filter(Boolean),{provider,owner}=this.pwceCapabilityOwner(parts[4]!,context,call);try{result={status:200,body:await provider.grantEvidence(owner,call,'pwce:grant-summary:'+parts[7]!) };}catch{throw new AuthenticationError(503,'pwce_grant_evidence_unavailable');}
      }else if (method === "GET" && /^\/api\/authority\/v1\/assistants\/[^/]+\/tools$/.test(path) && (this.canonicalPreparation || this.config.authority.provider === "pwce")) { if(request.url?.includes("?")) throw new AuthenticationError(422,"invalid_capability_query"); result={status:200,body:this.config.authority.provider === "pwce" ? await this.pwceCapabilityCatalog(path.split("/")[5]!,context,call) : await this.canonicalPreparation!.catalog(path.split("/")[5]!,context,call)}; } else if (/^\/api\/authority\/v1\/assistants\/[^/]+\/tools\/invocations\/[^/]+\/preparation$/.test(path)) {
        const parts = path.split("/").filter(Boolean);
        if (!this.canonicalPreparation && !(this.config.authority.provider === "pwce" && this.pwcePreparation)) throw new AuthenticationError(503,"capability_preparation_unavailable");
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
      } else if (CanonicalCapabilityDispatch.matches(path) && this.canonicalDispatch) { if (request.url?.includes("?")) throw new AuthenticationError(422,"invalid_dispatch_query"); const work=this.integrations?this.integrations.withLocal(context,()=>this.canonicalDispatch!.handle(method,path,context,body,call)):this.canonicalDispatch.handle(method,path,context,body,call);if(this.integrations){this.activeWork.add(work);try{result=await work;}finally{this.activeWork.delete(work);}}else result=await work; } else if (CanonicalCapabilityPreparation.matches(path)) { if (method !== "POST") throw new AuthenticationError(405,"capability_preparation_method_not_allowed"); if ((!this.canonicalPreparation && !(this.config.authority.provider === "pwce" && this.pwcePreparation)) || request.url?.includes("?")) throw new AuthenticationError(503,"capability_preparation_unavailable"); const parts=path.split("/").filter(Boolean); const prepared=this.config.authority.provider === "pwce" ? await this.pwcePreparation!.prepare(parts[4]!,parts[6]!,context,body,call) : await this.canonicalPreparation!.prepare(parts[4]!,parts[6]!,context,body,call); result={status:prepared.replayed?200:201,body:{...prepared,...(this.config.authority.provider==='pwce'?{confirmationAvailable:!!this.pwceJournal&&!!this.config.pwceProfile?.dispatcherTokenSecretRef}:{}),grantsAuthority:false,dispatchStarted:false},replayed:prepared.replayed}; } else if(/^\/api\/admin\/v1\/assistants\/[^/]+\/relationships\/[^/]+\/discovery-review\/v1$/u.test(path)){if(request.url?.includes("?"))throw new AuthenticationError(422,"invalid_review_query");result=this.applyProtected(method,path,this.localAuth!.bindContext(context,request.headers["x-lifestream-user-context"]),body);} else result=canonicalPath&&this.config.authority.provider!=="pwce" ? await this.canonicalAuthority!.handle(method,request.url ?? path,context,body,{ requestId: typeof request.headers["x-request-id"] === "string" ? request.headers["x-request-id"] : undefined, correlationId: typeof request.headers["x-correlation-id"] === "string" ? request.headers["x-correlation-id"] : undefined },call) : path.startsWith("/api/authority/v1/")&&this.config.authority.provider!=="pwce" ? await this.securityAdmin!.handle(method,path,context,body,call) : this.applySetting(request,method,path,context,body);}
      catch(error){
        // A lost provider response does not establish action failure. Scope and
        // validation errors keep their original status. No retry is issued.
        if(error instanceof AuthenticationError||this.config.authority.provider!=='pwce'||
           !/^\/api\/authority\/v1\/assistants\/[^/]+\/tools\/invocations\/[^/]+\/(status|confirm|review-approval|resume-approved|request-approval|preparation)$/.test(path))throw error;
        throw new AuthenticationError(503,path.endsWith('/status')?'pwce_status_unavailable':
          path.endsWith('/preparation')?'pwce_preparation_unavailable':'pwce_review_unconfirmed');
      }
      finally{response.removeListener("close",onClose);cancellation.abort();}
      if (canonicalPath && this.config.authority.provider === "pwce" && !(method === "GET" && path === "/api/authority/v1/grants")) result = canonicalAuthorityFailure(new AuthenticationError(503, "pwce_authority_unavailable"), method === "GET" ? { requestId: typeof request.headers["x-request-id"] === "string" ? request.headers["x-request-id"] : undefined, correlationId: typeof request.headers["x-correlation-id"] === "string" ? request.headers["x-correlation-id"] : undefined } : { requestId: typeof body.requestId === "string" ? body.requestId : undefined, correlationId: typeof body.correlationId === "string" ? body.correlationId : undefined });
      if(initiativePath&&body.operation==="inspect"&&result.status===200){const parts=path.split("/").filter(Boolean),owner=this.admin.initiativeOwner(parts[4]!,parts[6]!,context.principalId);if(owner){this.initiativeHost.augmentInspection(owner,context.sessionId,result.body);}}
      const controllerGrant=(result.body as any)?.result?.grant;
      let nativePreservationFailure='none';const nativePreservationTerm=(reason:string,value:boolean)=>{if(!value)nativePreservationFailure=reason;return value;};
      const preserveNativePreparation=nativePreservationTerm('method',method==='POST')&&nativePreservationTerm('route',/^\/api\/authority\/v1\/requests\/[0-9a-f-]{36}\/approve$/.test(path))&&nativePreservationTerm('response',result.status===200)&&nativePreservationTerm('unused_native_context',this.ubuntuGameBackend?.nativePreparationUnstarted===true)&&nativePreservationTerm('grant_active',controllerGrant?.status==='active')&&nativePreservationTerm('grant_class',controllerGrant.grantClass==='allowSession')&&nativePreservationTerm('capability',controllerGrant.scope?.capabilityId==='game.ct-controller')&&nativePreservationTerm('grant_scope',isDeepStrictEqual(controllerGrant.scope,this.ubuntuGameBackend?.operation))&&nativePreservationTerm('principal',controllerGrant.principalId===context.principalId)&&nativePreservationTerm('assistant',controllerGrant.assistantId===this.ubuntuGameBackend?.assistantId)&&nativePreservationTerm('session',controllerGrant.sessionId===context.sessionId)&&nativePreservationTerm('endpoint',controllerGrant.endpointId===readSessionEndpoint(this.database,context.sessionId).endpoint?.endpointId)&&nativePreservationTerm('environment',controllerGrant.environmentId===this.sessionEnvironmentId)&&nativePreservationTerm('expiry',Date.parse(controllerGrant.expiresAt)>Date.now());
      if(method==='POST'&&/^\/api\/authority\/v1\/requests\/[0-9a-f-]{36}\/approve$/.test(path)&&result.status===200&&controllerGrant?.scope?.capabilityId==='game.ct-controller'&&process.env.LIFESTREAM_TEXT_TIMING_DIAGNOSTICS==='1')console.info(JSON.stringify({event:'game-native-preparation-preservation',runId:this.ordinaryCtCaptureSelection?.runId,preserved:preserveNativePreparation,firstRefusal:preserveNativePreparation?null:nativePreservationFailure}));
      if (method !== "GET" && result.status < 400) { if(!initiativeReceiptPath(path))this.localAuth.touch(context); if (!initiativeReceiptPath(path) && !attentionReceiptPath(path) && !extensionReadOnly(path, body) && !("replayed" in result && result.replayed === true)) this.invalidateRuntimeInputs('visualScopeChanged',false,preserveNativePreparation); }
      return json(response, result.status, result.body);
    }
    if(path==='/api/runtime/v1/my-personal-context')return this.handleMyPersonalContext(request,response);
    if(path==='/api/runtime/v1/my-channel-pairings')return this.handleMyChannelPairings(request,response);
    if(path==='/api/runtime/v1/telegram-notice-authority')return this.handleTelegramNoticeAuthority(request,response);
    if(path==='/api/runtime/v1/channel-subscriptions')return this.handleChannelSubscriptions(request,response);
    if(path==='/api/runtime/v1/urgent/away')return this.handleUrgentAway(request,response);
    if(path==='/api/runtime/v1/urgent'||path==='/api/runtime/v1/urgent/events')return this.handleUrgentAttention(request,response);
    if(path==='/api/runtime/v1/objects'){
      const auth=this.localAuth,database=this.database,admin=this.admin;
      const actor=this.requestContext(request,false) as LocalContext|undefined;
      if(actor&&this.objectOptions&&auth&&!this.restoreQuarantine&&this.state==='ready'&&!this.profileSwitching)
        this.objectRuntime??=new ObjectAssistanceRuntime(database,this.memories,this.objectOptions);
      return objectRequest({auth,actor,request,response,database,readBody,send:json,
        configuration:this.objectOptions,runtime:this.objectRuntime,
        current:owner=>this.state!=='ready'||this.restoreQuarantine||this.profileSwitching||this.localAuth!==auth||
          this.database!==database||this.admin!==admin||this.sessionEnded(owner.sessionId)||!this.audiencePermits(owner)?
          null:this.audienceFor(owner)?.snapshot(this.audienceIdentity(owner)).revision??0,
        relationship:(assistant,relationship,user)=>admin.conversationRelationshipId(assistant,relationship,user)===relationship,
        allowed:(assistant,relationship,user,content,id)=>admin.objectMeaningAllowed(assistant,relationship,user,content,id)});
    }
    if(isIncidentReview(path)){
      const auth=this.localAuth;
      return incidentReviewRequest({request,response,client:this.incidentReview,auth,database:this.database,send:json,
        actor:this.requestContext(request,false) as LocalContext|undefined,
        audience:owner=>this.state!=='ready'||this.restoreQuarantine||this.profileSwitching||this.localAuth!==auth||
          this.sessionEnded(owner.sessionId)||!this.audiencePermits(owner)?null:
          this.audienceFor(owner)?.snapshot(this.audienceIdentity(owner)).revision??0});
    }
    if(path==="/api/runtime/v1/memory"){
      const physical=this.requestContext(request,false);if(!physical||!this.localAuth)throw new AuthenticationError();
      const context=this.localAuth.bindContext(physical as LocalContext,request.headers['x-lifestream-user-context']);
      const target=this.localAuth.effectiveUser(context);
      const query=new URL(request.url!,"http://localhost").searchParams;
      const body=method==="POST"?asObject(await readBody(request)):Object.fromEntries(query);
      if(!body||typeof body.assistantId!=="string"||!this.localAuth.canAdminister(context,body.assistantId)||
        this.personalDesktopPaused(context)||target!==context.principalId&&!this.audiencePermits(context))throw new AuthenticationError(403,"memory_scope_unavailable");
      const relationshipId=this.admin.conversationRelationshipId(body.assistantId,typeof body.relationshipId==="string"?body.relationshipId:undefined,target);
      if(!relationshipId)return json(response,409,{code:"memory_relationship_required",message:"Select an owned relationship before enabling automatic memory."});
      const scope={principalId:target,assistantId:body.assistantId,relationshipId};
      const evidence=method==='POST'&&target!==context.principalId?
        administrationAttempt(this.localAuth,context,path,{...body,relationshipId,operation:body.operation??'configure'}):undefined;
      const reply=(status:number,result:Record<string,unknown>)=>{
        const policy=body.operation==='configureVisual'?asObject(asObject(result.visual)?.policy):undefined;
        evidence?.(status,policy?{...result,policy}:result);
        return json(response,status,result);
      };
      if(method==="POST"){
        this.localAuth.csrf(context as LocalContext,String(request.headers["x-lifestream-csrf"]??""));
        if(body.operation==='configureVisual'){
          if(Object.keys(body).some(k=>!['assistantId','relationshipId','operation','enabled','expectedRevision','retentionMs'].includes(k))||typeof body.enabled!=='boolean'||!Number.isSafeInteger(body.expectedRevision)||!(body.retentionMs===null||Number.isSafeInteger(body.retentionMs)&&Number(body.retentionMs)>0))return reply(422,{code:'invalid_visual_memory_policy'});
          try{this.automaticMemory.configureVisual(scope,body.enabled,Number(body.expectedRevision),body.retentionMs===null?null:Number(body.retentionMs));}catch{return reply(409,{code:'visual_memory_policy_unavailable',message:'Enable owned automatic memory and refresh the visual policy before applying.'});}
          return reply(200,this.automaticMemory.inspect(scope));
        }
        if(body.operation==='correctVisual'){
          if(Object.keys(body).some(k=>!['assistantId','relationshipId','operation','id','expectedRevision','content'].includes(k))||typeof body.id!=='string'||!Number.isSafeInteger(body.expectedRevision)||typeof body.content!=='string'||!body.content.trim()||body.content.length>1200)return reply(422,{code:'invalid_visual_memory_correction'});
          try{const corrected=this.automaticMemory.correctVisual(scope,body.id,Number(body.expectedRevision),body.content);this.visualInput.retireMemorySource(scope,corrected.sourceObservationIds);}catch{return reply(409,{code:'visual_memory_correction_conflict',message:'Refresh the observation and current private memory scope before correcting.'});}
          return reply(200,this.automaticMemory.inspect(scope));
        }
        if(body.operation==='forgetVisual'){
          if(Object.keys(body).some(k=>!['assistantId','relationshipId','operation','id','expectedRevision'].includes(k))||typeof body.id!=='string'||!Number.isSafeInteger(body.expectedRevision))return reply(422,{code:'invalid_visual_memory_forget'});
          try{const source=this.automaticMemory.inspect(scope).visual.episodes.find(row=>row.episodeId===body.id)?.episode;this.automaticMemory.forgetVisual(scope,body.id,Number(body.expectedRevision));if(source)this.visualInput.retireMemorySource(scope,source.sourceObservationIds);}catch{return reply(409,{code:'visual_memory_forget_conflict',message:'Refresh the observation inventory before forgetting.'});}
          return reply(200,this.automaticMemory.inspect(scope));
        }
        if(body.operation==='retry'){
          if(Object.keys(body).some(k=>!['assistantId','relationshipId','operation','id'].includes(k))||typeof body.id!=='string')return reply(422,{code:'invalid_memory_retry'});
          try{this.automaticMemory.retry(scope,body.id);}catch{return reply(409,{code:'memory_retry_unavailable'});}return reply(200,this.automaticMemory.inspect(scope));
        }
        if(Object.keys(body).some(k=>!["assistantId","relationshipId","enabled","expectedRevision"].includes(k))||typeof body.enabled!=="boolean"||!Number.isInteger(body.expectedRevision))return reply(422,{code:"invalid_memory_policy"});
        try{this.automaticMemory.configure(scope,body.enabled,Number(body.expectedRevision));}catch{return reply(409,{code:"memory_policy_conflict"});}
      }else if(method!=="GET")return reply(405,{code:"method_not_allowed"});
      return reply(200,{...this.automaticMemory.inspect(scope),limitations:["Typed owner statements and explicitly permitted, host-attributed visual episodes use separate paths. Visual episodes remain unverified model observations.","Queued or extracted does not mean saved. Unresolved conflicts require review."]});
    }
    if (path.startsWith("/api/runtime/v1/presentation")) {
      const actor=this.requestContext(request,false); if(!actor)throw new AuthenticationError();
      const auth=this.localAuth,context=auth?auth.bindContext(actor as LocalContext,request.headers['x-lifestream-user-context']):actor;
      let ordinaryAccess:ReturnType<LifestreamServer['dailyReadAccess']>|undefined;
      const assertAppearanceCurrent=()=>{
        if(auth){
          if(this.localAuth!==auth)throw new AuthenticationError();
          if(auth.effectiveUser(context as LocalContext)!==context.principalId)throw new AuthenticationError(403,'appearance_self_required');
          try{auth.assertCurrent(context as LocalContext,true);}
          catch(error){
            if(!(error instanceof AuthenticationError)||error.code!=='administration_freshness_required')throw error;
            ordinaryAccess??=this.dailyReadAccess(context as LocalContext);
          }
          ordinaryAccess?.assertCurrent();
        }
      };
      assertAppearanceCurrent();
      if(readSessionEndpoint(this.database,context.sessionId).endpoint?.endpointClass==='voiceOnly'){
        return json(response,409,{code:'presentation_unavailable',message:'This audio-only endpoint has no display. Use an endpoint with a display to change appearance.'});
      }
      const mouthSettingsPath='/api/runtime/v1/presentation/mouth-settings';
      const mouthSettingsProjection=()=>{const permitted=this.audiencePermits(context);return {mouthSettings:permitted?this.presentationSelection.readMouthSettings(context.principalId):defaultMouthSettings,canEditMouthSettings:!!auth&&!ordinaryAccess&&permitted&&auth.isSystemAdministrator(context as LocalContext,true)};};
      if(path===mouthSettingsPath){
        if(method==='POST'){
          if(!auth||!auth.isSystemAdministrator(context as LocalContext,true))throw new AuthenticationError(403,'system_administrator_required');
          const token=String(request.headers['x-lifestream-csrf']??'');auth.csrf(context as LocalContext,token,true);
          const body=await readBody(request,1024);assertAppearanceCurrent();
          if(!auth.isSystemAdministrator(context as LocalContext,true))throw new AuthenticationError(403,'system_administrator_required');
          auth.csrf(context as LocalContext,token,true);
          if(!validMouthSettings(body))return json(response,422,{code:'invalid_mouth_settings',message:'Enter mouth settings within the displayed ranges.'});
          if(!this.audiencePermits(context))throw new AuthenticationError(403,'private_appearance_required');
          if(this.activeWork.size||this.runtimeFences.size)return json(response,409,{code:'presentation_busy',message:'Wait for the current turn to finish.'});
          return json(response,200,{mouthSettings:this.presentationSelection.saveMouthSettings(context.principalId,body),canEditMouthSettings:true});
        }
        if(method!=='GET')return json(response,405,{code:'method_not_allowed'});
        return json(response,200,mouthSettingsProjection());
      }
      const adapterPrefix='/api/runtime/v1/presentation/adapters/';
      if(path.startsWith(adapterPrefix)&&method==='GET'){
        const parts=path.slice(adapterPrefix.length).split('/');
        try{if(parts.length!==3||!this.audiencePermits(context))throw Error('Runtime unavailable');const bytes=this.presentationPackages.runtime(context.principalId,parts[1]!,parts[2]!,parts[0]!);assertAppearanceCurrent();if(!this.audiencePermits(context))throw Error('Runtime protected');response.writeHead(200,{'content-type':'text/javascript; charset=utf-8','content-length':bytes.length,'cache-control':'no-store','x-content-type-options':'nosniff'});response.end(bytes);return;}catch{return json(response,404,{code:'presentation_runtime_unavailable'});}
      }
      const prefix="/api/runtime/v1/presentation/resources/";
      if(path.startsWith(prefix)&&method==="GET") {
        const parts=path.slice(prefix.length).split('/'),id=parts.shift()!;
        try { if(!this.audiencePermits(context))throw new Error("audience restricted"); const resource=this.presentationPackages.resource(context.principalId,id,parts.join('/'));
          assertAppearanceCurrent();
          if(!this.audiencePermits(context))throw new Error('Presentation access changed');
          response.writeHead(200,{"content-type":resource.mime,"content-length":resource.bytes.length,"cache-control":"no-store","x-content-type-options":"nosniff"}); response.end(resource.bytes); return; }
        catch { return json(response,404,{code:"presentation_unavailable",message:"Presentation resource unavailable."}); }
      }
      if(path!=="/api/runtime/v1/presentation")return json(response,404,{code:"not_found"});
      const session=readSessionEndpoint(this.database,context.sessionId),endpoint=session.endpoint;
      if(method==="POST") {
        if(this.localAuth)this.localAuth.csrf(context as LocalContext,String(request.headers["x-lifestream-csrf"]??""),false);
        if(!endpoint||this.activeWork.size>0||this.runtimeFences.size>0)return json(response,409,{code:"presentation_busy",message:"Apply a session endpoint and wait until the turn has finished."});
        const body=asObject(await readBody(request));if(!body)return json(response,422,{code:"invalid_request"});
        // A streamed body may arrive after sign-out, a session revision or the
        // start of playback. Selection is a between-turn operation at commit.
        assertAppearanceCurrent();
        const current=readSessionEndpoint(this.database,context.sessionId);
        if(current.revision!==session.revision||current.endpoint?.endpointId!==endpoint.endpointId||this.activeWork.size>0||this.runtimeFences.size>0)return json(response,409,{code:"presentation_busy",message:"Session or playback changed. Wait for playback to finish, refresh and try again."});
        try {if(body.id!=="neutral"&&!this.audiencePermits(context))throw new Error("audience restricted");this.presentationSelection.select(context.principalId,endpoint.endpointId,context.sessionId,body,this.presentationPackages);}
        catch{return json(response,409,{code:"presentation_conflict",message:"The package or selection revision changed. Refresh and try again."});}
      } else if(method!=="GET")return json(response,405,{code:"method_not_allowed"});
      const permitted = this.audiencePermits(context);
      const packages = permitted ? this.presentationPackages.list(context.principalId) : [];
      const selection = endpoint && permitted ? this.presentationSelection.readVisible(context.principalId,endpoint.endpointId,context.sessionId,this.presentationPackages,packages) : null;
      const shared = this.presentationPackages.usesSharedCatalog(context.principalId);
      const neutral = {id:'neutral',label:'Constellation',digest:'neutral-v1'};
      return json(response,200,{...mouthSettingsProjection(),packages,selection,endpointId:endpoint?.endpointId??null,
        ...(shared && packages.length ? {sharedCatalog:true} : {}),neutral,limitations:["Appearance selection does not change Assistant identity, memory or voice."]});
    }
    if(path==='/api/runtime/v1/audience/desktop'){
      if(method!=='POST')throw new AuthenticationError(405,'method_not_allowed');
      const auth=this.localAuth, physical=this.requestContext(request,false) as LocalContext|undefined;
      if(!auth||!physical)throw new AuthenticationError();
      const actor=auth.bindContext(physical,request.headers['x-lifestream-user-context']);
      auth.csrf(actor,String(request.headers['x-lifestream-csrf']??''),false);
      const body=asObject(await readBody(request));
      auth.assertCurrent(actor,false);
      if(!body||Object.keys(body).sort().join()!=='browser,operation'||typeof body.operation!=='string'||!['open','start','share','resume'].includes(body.operation))throw new AuthenticationError(422,'invalid_request');
      const initial=readSessionEndpoint(this.database,actor.sessionId);
      if(initial.endpoint?.endpointClass==='personalCompanion'||body.operation!=='share'&&auth.effectiveUser(actor)!==actor.principalId)throw new AuthenticationError(403,'personal_session_scope_required');
      const owner=this.personalAudienceOwner(actor);
      try{
        if(initial.endpoint?.endpointClass==='voiceOnly'){
          // No desktop default or speaker inference on a dedicated audio route.
          const identity=this.audienceIdentity(actor),state=owner.snapshot(identity);
          if(body.operation==='share')return json(response,200,{enforced:true,...owner.declare(identity,'shared',300)});
          if(body.operation==='resume'){
            if(initial.endpoint.privacyClass!=='personal'||state.basis!=='manual'||state.classification!=='shared'||
               returningBrowserInput(body.browser).pendingLock)throw new AuthenticationError(409,'personal_session_controls_required');
            return json(response,200,{enforced:true,...owner.declare(identity,'solo',300)});
          }
          return json(response,200,{enforced:true,...state});
        }
        if(body.operation==='share'){
          const k=this.personalAudienceKey(actor);
          if(!this.personalAudienceSessions.has(k)&&this.personalAudienceSessions.size>=1000)throw new AuthenticationError(429,'personal_session_capacity');
          this.personalAudienceSessions.add(k);
          return json(response,200,{enforced:true,...owner.desktopMixed(this.audienceIdentity(actor))});
        }
        if(body.operation==='resume' && initial.endpoint?.privacyClass!=='personal'){
          return json(response,200,{enforced:true,...owner.desktopEndShare(this.audienceIdentity(actor))});
        }
        const value=this.openPersonalDesktop(actor,body.browser,body.operation==='start',body.operation==='resume');
        if(!value&&body.operation==='resume')throw new AuthenticationError(409,'personal_session_controls_required');
        const initialized=body.operation==='start' && initial.revision===0 && !initial.endpoint &&
          !!readSessionEndpoint(this.database,actor.sessionId).endpoint;
        return json(response,200,{enforced:true,...(initialized?{initialized:true}:{}),...(value??owner.snapshot(this.audienceIdentity(actor)))});
      }catch(error){
        if(error instanceof AudienceLeaseError)return json(response,error.status,{code:error.code,message:error.message});
        throw error;
      }
    }
    if (path === '/api/runtime/v1/audience/personal-session') {
      if (!this.localAuth) throw new AuthenticationError();
      const auth = this.localAuth, database = this.database, configuration = this.config, configurationDigest = redactedDigest(configuration);
      const actor = auth.context(this.sessionToken(request), this.localOrigin, false);
      if (!actor) throw new AuthenticationError();
      if (new URL(request.url!, this.localOrigin).search) throw new AuthenticationError(422, 'personal_session_invalid_query');
      if (method !== 'GET' && method !== 'POST') throw new AuthenticationError(405, 'method_not_allowed');
      const key = this.personalAudienceKey(actor), reference = request.headers['x-lifestream-user-context'];
      let binding: LocalContext | undefined, bindingError: unknown;
      try {
        if (reference !== undefined && typeof reference !== 'string') throw new AuthenticationError(422, 'effective_context_invalid_reference');
        binding = auth.bindContext(actor, reference);
      } catch (error) {bindingError = error;}
      const physicalCurrent = () => {
        auth.assertCurrent(actor, false);
        if (this.localAuth !== auth || this.database !== database || !canonicalAuthSessionCustody(auth, database) || ['draining', 'stopped'].includes(this.state)) throw new AuthenticationError();
      };
      const personalCurrent = () => {
        if(this.localAuth!==auth||this.database!==database||this.config!==configuration||redactedDigest(this.config)!==configurationDigest)return null;
        return this.personalEndpointScope(binding);
      };
      const initial = readSessionEndpoint(database, actor.sessionId);
      const registerPhone=()=>{if(initial.endpoint?.endpointClass==='personalCompanion'){
        if(!this.personalPhoneSessions.has(key)&&this.personalPhoneSessions.size>=1000)throw new AuthenticationError(429,'personal_session_capacity');
        this.personalPhoneSessions.add(key);
      }};
      const policy=initial.endpoint?.endpointClass==='personalCompanion'?'personalDevice':'personalDesktop';
      if (method === 'GET') {
        if (request.headers['transfer-encoding'] !== undefined || request.headers['content-length'] !== undefined && request.headers['content-length'] !== '0') throw new AuthenticationError(422, 'personal_session_invalid_query');
        if (bindingError) throw bindingError;
        if (!personalCurrent()) throw new AuthenticationError(403, 'personal_session_scope_required');
        if(this.personalPhoneAccess&&initial.endpoint?.endpointClass==='personalCompanion'){
          if(binding!.authenticatedAt<this.personalPhoneAccess.authenticatedAfterMs)throw new AuthenticationError(403,'personal_session_reauthentication_required');
          const current=personalCurrent();
          if(!current||JSON.stringify(current.selected)!==JSON.stringify(initial))throw new AuthenticationError(403,'personal_session_scope_changed');
          return json(response,200,{enforced:true,personalSessionPolicy:'personalApp',personalSessionState:'authenticated',privateAllowed:true,authenticatedSessionId:binding!.sessionId,principalId:binding!.principalId,expiresAt:binding!.expiresAt,leaseId:null,leaseExpiresAt:null,revision:current.selected.revision,diagnostics:audit.status(()=>this.auditDiscovery(binding!))});
        }
        registerPhone();
        if (!this.personalAudienceSessions.has(key) && this.personalAudienceSessions.size >= 1000) return json(response, 429, {code: 'personal_session_capacity', message: 'Personal-session confirmation is unavailable.'});
        const owner = this.personalAudienceOwner(actor);
        let value;
        try {
          const identity=this.audienceIdentity(actor);
          value=owner.personalSnapshot(identity);
          if(policy==='personalDesktop'&&actor.owner&&!value.privateAllowed&&value.classification!=='shared'){
            const preferences=this.returningPreferences(),bindingKey=preferences.keyForSession(actor);
            const eligible=()=>!!bindingKey&&!!personalCurrent()&&preferences.defaultPersonalDesktop(actor,bindingKey);
            if(eligible()){
              try {value=owner.restoreSavedPersonal(identity,initial.revision,eligible);}
              catch(error){if(!(error instanceof AudienceLeaseError)||error.status!==409)throw error;}
            }
          }
        }
        catch (error) {if (error instanceof AudienceLeaseError) return json(response, error.status, {code: error.code, message: error.message});return json(response, 429, {code: 'personal_session_capacity', message: 'Personal-session confirmation is unavailable.'});}
        const newlyTracked = !this.personalAudienceSessions.has(key);this.personalAudienceSessions.add(key);
        if (newlyTracked) this.invalidateRuntimeInputs('audienceChanged');
        if (!personalCurrent()) throw new AuthenticationError(403, 'personal_session_scope_changed');
        return json(response, 200, {enforced: true, ...value,personalSessionPolicy:policy,...(policy==='personalDevice'?{diagnostics:audit.status(()=>this.auditDiscovery(actor))}:{})});
      }
      auth.csrf(actor, String(request.headers['x-lifestream-csrf'] ?? ''), false);
      const body = asObject(await readBody(request));physicalCurrent();
      if (!body || Object.keys(body).sort().join() !== 'declarationId,endpointId,expectedAudienceRevision,expectedEndpointRevision,expectedPersonalSessionEpoch,expectedSessionRevision,operation,operationId' || !['unlock', 'lock'].includes(String(body.operation)) || !validUuid(body.operationId) || !validUuid(body.declarationId) || !validUuid(body.endpointId) || !validUuid(body.expectedPersonalSessionEpoch) || !Number.isSafeInteger(body.expectedAudienceRevision) || Number(body.expectedAudienceRevision) < 0 || !Number.isSafeInteger(body.expectedSessionRevision) || Number(body.expectedSessionRevision) < 1 || !Number.isSafeInteger(body.expectedEndpointRevision) || Number(body.expectedEndpointRevision) < 1) throw new AuthenticationError(422, 'personal_session_invalid');
      const command = body as unknown as PersonalSessionRequest;
      if(this.personalPhoneAccess&&initial.endpoint?.endpointClass==='personalCompanion'&&(command.operation==='unlock'||actor.authenticatedAt>=this.personalPhoneAccess.authenticatedAfterMs))throw new AuthenticationError(409,'personal_session_policy_changed');
      if (command.operation === 'unlock') {
        if (bindingError) throw bindingError;
        if (!personalCurrent()) throw new AuthenticationError(403, 'personal_session_scope_required');
        registerPhone();
        if (!this.personalAudienceSessions.has(key) && this.personalAudienceSessions.size >= 1000) return json(response, 429, {code: 'personal_session_capacity', message: 'Personal-session confirmation is unavailable.'});
      }
      const owner = this.personalAudienceOwner(actor), identity = this.audienceIdentity(actor), recorded = owner.personalCommandRecorded(identity, command);
      const afterBody = personalCurrent();
      if (command.operation === 'unlock' && !recorded && (!afterBody || JSON.stringify(afterBody.selected) !== JSON.stringify(initial) || initial.revision !== command.expectedSessionRevision || initial.endpoint?.endpointId !== command.endpointId || initial.endpoint.configurationRevision !== command.expectedEndpointRevision)) throw new AuthenticationError(403, 'personal_session_scope_changed');
      const trackable = this.personalAudienceSessions.has(key) || this.personalAudienceSessions.size < 1000;
      let admitting = true;
      const samePrivacyProfile = (before: string, after: string) => {
        if (before === after) return true;
        try {
          const left = JSON.parse(before), right = JSON.parse(after);
          const textAndAudio = (value: unknown) => Array.isArray(value) && value.includes('text') && value.length <= 2 && new Set(value).size === value.length && value.every(item => item === 'text' || item === 'audio');
          if (!textAndAudio(left.inputModalities) || !textAndAudio(left.outputModalities) || !textAndAudio(right.inputModalities) || !textAndAudio(right.outputModalities)) return false;
          // A declaration belongs to this authenticated private endpoint, not
          // its text/audio transport revision. Every other profile fact stays
          // exact, including presence, camera, health and presentation metadata.
          for (const profile of [left, right]) {delete profile.inputModalities;delete profile.outputModalities;delete profile.configurationRevision;}
          return JSON.stringify(left) === JSON.stringify(right);
        } catch {return false;}
      };
      const current = () => {
        const value = personalCurrent();
        if (!value || value.selected.endpoint?.endpointId !== command.endpointId || !afterBody) return false;
        // Unlock admission remains exact CAS. Thereafter the same original
        // declaration may survive only an ordinary text/audio reconfiguration;
        // no new declaration or automatic Unlock is created.
        return admitting
          ? value.selected.endpoint.configurationRevision === command.expectedEndpointRevision && value.profile === afterBody.profile && (recorded || value.selected.revision === command.expectedSessionRevision)
          : samePrivacyProfile(afterBody.profile, value.profile);
      };
      try {
        const value = owner.personalSession(identity, command, current);
        if(!recorded&&policy==='personalDesktop'){
          const preferences=this.returningPreferences(),bindingKey=preferences.keyForSession(actor);
          if(bindingKey){
            if(command.operation==='lock')preferences.lock(actor,bindingKey);
            else if(value.privateAllowed)preferences.save(actor,bindingKey,true);
          }
        }
        if (trackable) this.personalAudienceSessions.add(key);
        if (command.operation === 'lock' && !recorded) {
          // A new explicit withdrawal retires only this actual authenticated
          // session's existing work. An old recorded Lock cannot cancel a successor.
          this.invalidateRuntimeInputs('audienceChanged');
          for (const fence of this.runtimeFences) if (fence.sessionId === actor.sessionId) fence.abort();
          for (const audio of this.audioSessions) if (audio.belongsTo(actor.sessionId)) audio.close();
        }
        physicalCurrent();
        if (!trackable) return json(response, 429, {code: 'personal_session_capacity', message: 'Lock withdrawal was requested, but current personal-session confirmation is unavailable. Keep this page protected.'});
        if (command.operation === 'unlock' && (!personalCurrent() || !recorded && !current())) throw new AuthenticationError(403, 'personal_session_scope_changed');
        // At full entry capacity the original owner can still return its
        // restrictive withdrawal receipt without allocating this new endpoint.
        let final = value;
        try {final = owner.snapshot(identity);} catch (error) {if (command.operation !== 'lock' || value.privateAllowed) throw error;}
        physicalCurrent();
        if (command.operation === 'unlock' && (!personalCurrent() || !recorded && !current() || value.privateAllowed && !final.privateAllowed && !recorded)) throw new AuthenticationError(403, 'personal_session_scope_changed');
        return json(response, 200, {enforced: true, ...final,personalSessionPolicy:policy,...(policy==='personalDevice'?{diagnostics:audit.status(()=>this.auditDiscovery(actor))}:{})});
      } catch (error) {
        if (error instanceof AudienceLeaseError) return json(response, error.status, {code: error.code, message: error.message});
        throw error;
      } finally {admitting = false;}
    }
    if(path==='/api/runtime/v1/audience/lease'){
      const personal=this.requestContext(request,false);
      if(personal&&readSessionEndpoint(this.database,personal.sessionId).endpoint?.endpointClass==='personalCompanion')return json(response,409,{code:'personal_session_controls_required'});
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
        if(readSessionEndpoint(this.database,context.sessionId).endpoint?.endpointClass==='personalCompanion')return json(response,409,{code:'personal_session_controls_required'});
        if(this.localAuth)this.localAuth.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''),false);
        const before=readSessionEndpoint(this.database,context.sessionId);
        const voiceOnly=before.endpoint?.endpointClass==='voiceOnly';
        const effective=voiceOnly&&this.localAuth?this.localAuth.bindContext(context as LocalContext,request.headers['x-lifestream-user-context']):undefined;
        const body=asObject(await readBody(request));
        const owner=voiceOnly?this.audienceFor(context):this.audience;
        const fields=voiceOnly?['mode','seconds','expectedSessionRevision','expectedEndpointId']:['mode','seconds'];
        if(!owner||!body||Object.keys(body).some(k=>!fields.includes(k)))return json(response,422,{code:'audience_declaration_invalid'});
        if(this.localAuth)this.localAuth.assertCurrent(effective??context as LocalContext,false);
        const after=readSessionEndpoint(this.database,context.sessionId);
        if(after.revision!==before.revision||after.endpoint?.endpointId!==before.endpoint?.endpointId||
           (voiceOnly&&((effective&&this.localAuth!.effectiveUser(effective)!==context.principalId)||
             (body.expectedSessionRevision!==undefined&&body.expectedSessionRevision!==before.revision)||
             (body.expectedEndpointId!==undefined&&body.expectedEndpointId!==identity.endpointId)||
             (body.mode==='solo'&&after.endpoint?.privacyClass!=='personal'))))return json(response,409,{code:'audience_scope_changed'});
        try{return json(response,200,{enforced:true,...owner.declare(identity,body.mode as 'solo',body.seconds===undefined?300:body.seconds as number)});}catch(error){if(error instanceof AudienceLeaseError)return json(response,error.status,{code:error.code,message:error.message});return json(response,422,{code:'audience_declaration_invalid',message:error instanceof Error?error.message:'Invalid declaration'});}
      }
      if(method!=='GET')return json(response,405,{code:'method_not_allowed'});
      const coordinator = this.audienceFor(context);
      if(path.endsWith('/events')){
        if(this.localAuth)this.localAuth.assertCurrent(context as LocalContext,false);
        if(!admitAuthorityStream(response,new URL(request.url!,this.localOrigin).searchParams))return;
        if(!coordinator)return json(response,200,{enforced:false});
        let unsubscribe:()=>void=()=>{};const send=(value:unknown)=>{if(!response.writableEnded)response.write(`data: ${JSON.stringify({enforced:true,...value as object,transportOwner:audienceTransportOwner(identity)})}\n\n`);};
        try{unsubscribe=coordinator.subscribe(identity,()=>{});}catch{return json(response,429,{code:'audience_subscriber_limit'});}unsubscribe();
        response.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store','connection':'keep-alive'});unsubscribe=coordinator.subscribe(identity,send);
        // Audience evidence supports the continuing conversation. Idle-expired
        // administration must not interrupt it; revocation still closes it.
        const heartbeatProbe=this.authorityHeartbeatProbe('audience');
        const heartbeat=setInterval(()=>{heartbeatProbe();try{if(this.localAuth)this.localAuth.assertCurrent(context as LocalContext,false);if(JSON.stringify(identity)!==JSON.stringify(this.audienceIdentity(context)))throw new Error('endpoint changed');send(coordinator.snapshot(identity));}catch{response.end();}},1000);heartbeat.unref();response.once('close',()=>{clearInterval(heartbeat);unsubscribe();});return;
      }
      const diagnostics=audit.status(()=>this.auditDiscovery(context));return json(response,200,{...(coordinator?{enforced:true,...coordinator.snapshot(identity)}:{enforced:false}),...(diagnostics?{diagnostics}:{})});
    }
    if(path==='/api/runtime/v1/phone/assistants'){
      if(method!=='GET')return json(response,405,{code:'method_not_allowed'});
      if(request.url?.includes('?')||request.headers['transfer-encoding']!==undefined||
          (request.headers['content-length']!==undefined&&request.headers['content-length']!=='0'))
        throw new AuthenticationError(422,'phone_directory_invalid_request');
      const auth=this.localAuth,actor=this.requestContext(request,false) as LocalContext|undefined;
      if(!auth||!actor)throw new AuthenticationError();
      const reference=request.headers['x-lifestream-user-context'];
      if(typeof reference!=='string'||!reference)throw new AuthenticationError(403,'phone_context_required');
      const context=auth.bindContext(actor,reference);
      response.setHeader('Cache-Control','no-store');
      return json(response,200,this.phoneChatChoices(context));
    }
    if(['/api/runtime/v1/daily-startup','/api/runtime/v1/daily-context','/api/runtime/v1/daily-library'].includes(path)){
      if(method!=='GET')throw new AuthenticationError(405,'method_not_allowed');
      if(request.headers['transfer-encoding']!==undefined||request.headers['content-length']!==undefined&&request.headers['content-length']!=='0')throw new AuthenticationError(422,'daily_read_invalid_request');
      const auth=this.localAuth,actor=this.requestContext(request,false) as LocalContext|undefined;
      if(!auth||!actor)throw new AuthenticationError();
      const reference=request.headers['x-lifestream-user-context'];
      if(reference!==undefined&&typeof reference!=='string')throw new AuthenticationError(422,'effective_context_invalid_reference');
      const context=auth.bindContext(actor,reference),query=new URL(request.url!,this.localOrigin).searchParams;
      let result:Json;
      if(path.endsWith('/daily-startup')){
        if(query.size)throw new AuthenticationError(422,'daily_startup_invalid_request');
        result=this.readDailyStartup(context);
      }else{
        const assistantId=query.get('assistantId'),relationshipId=query.get('relationshipId');
        if([...query.keys()].some(key=>key!=='assistantId'&&(key!=='relationshipId'||!path.endsWith('/daily-library')))||query.getAll('assistantId').length>1||query.getAll('relationshipId').length>1||assistantId!==null&&!validUuid(assistantId)||relationshipId!==null&&!validUuid(relationshipId)||path.endsWith('/daily-library')&&assistantId===null)throw new AuthenticationError(422,'daily_read_invalid_query');
        if(path.endsWith('/daily-context'))result=this.readDailyContext(context,assistantId);
        else{const read=this.readDailyLibrary(context,assistantId!,relationshipId??undefined);if(read.status!==200)return json(response,read.status,read.body);result=read.body;}
      }
      if(Buffer.byteLength(JSON.stringify(result),'utf8')>262144)throw new AuthenticationError(503,'daily_read_capacity_exceeded');
      return json(response,200,result);
    }
    if(path === "/api/runtime/v1/endpoint-configuration") {
      const context=this.requestContext(request,true);if(!context)throw new AuthenticationError();
      if(method!=="GET")return json(response,405,{code:"method_not_allowed"});
      const query=new URL(request.url!,this.localOrigin).searchParams,assistantId=query.get('assistantId')??undefined;
      if([...query.keys()].some(key=>key!=='assistantId')||query.getAll('assistantId').length>1||assistantId!==undefined&&!validUuid(assistantId))return json(response,422,{code:'invalid_endpoint_configuration_query'});
      if(assistantId&&(!this.localAuth||!this.localAuth.canAdminister(context as LocalContext,assistantId)))throw new AuthenticationError(403,'assistant_scope_unavailable');
      if(!this.audiencePermits(context))throw new AuthenticationError(403,'audience_protected');
      const persona=assistantId?this.admin.getActivePersona(assistantId,context.principalId,true):undefined;
      const selectedEndpoint=readSessionEndpoint(this.database,context.sessionId).endpoint;
      const interruption=selectedEndpoint?.privacyClass==='personal'&&assistantId&&this.localAuth&&
        (context as LocalContext).owner&&this.runtimeAuthorized(request,assistantId)&&this.urgentAttention.configured
        ?this.urgentAttention.runtime.settings({principalId:context.principalId,assistantId,endpointId:selectedEndpoint.endpointId})
        :undefined;
      return json(response,200,inspectEndpointConfiguration({...(interruption?{interruption}:{}),...(this.speechTiming?{speechTiming:this.speechTiming}:{}),handoffAvailable:!!this.sessionEnvironmentId&&!!this.localAuth,database:this.database,config:this.config,principalId:context.principalId,sessionId:context.sessionId,...(assistantId?{assistantId}:{}),...(persona?{personaRevision:persona.sourceRevision}:{}),catalog:this.presentationPackages,selection:this.presentationSelection,voices:this.savedVoices,ownership:this.audioOwnership,audience:this.audienceFor(context)?this.audienceFor(context)!.snapshot(this.audienceIdentity(context)):{enforced:false},privateContextAllowed:this.runtimeSelfContext('inactive','sessionEndpoint',context).audienceScope==='authenticatedSession',providers:this.providers.providers}));
    }
    if(path==='/api/runtime/v1/mobile-context-policy'){
      const auth=this.localAuth;if(!auth||!this.admin.healthPolicyOwner&&!this.admin.calendarPolicyOwner)return json(response,404,{code:'health_policy_unavailable'});
      if(method!=='POST')return json(response,405,{code:'method_not_allowed'});
      const actor=this.requestContext(request,false);if(!actor)throw new AuthenticationError();const reference=request.headers['x-lifestream-user-context'];if(reference!==undefined&&typeof reference!=='string')throw new AuthenticationError(422,'effective_context_invalid_reference');
      const bound=auth.bindContext(actor as LocalContext,reference),token=String(request.headers['x-lifestream-csrf']??'');auth.csrf(bound,token,false);
      const access=this.historyReadAccess(bound);if(!access.ordinarySelf()||access.scope.actorId!==access.scope.effectiveUserId)throw new AuthenticationError(403,'mobile_owner_required');const endpoint=readSessionEndpoint(this.database,bound.sessionId).endpoint;if(!endpoint||endpoint.endpointClass!=='personalCompanion')throw new AuthenticationError(403,'mobile_endpoint_required');
      const identity=healthPolicyContextIdentity(this.database,bound),identityCurrent=()=>healthPolicyDigest(healthPolicyContextIdentity(this.database,bound))===healthPolicyDigest(identity);const input=await readBody(request,healthPolicyLimits.requestBytes);const healthConsent=healthSourceConsentEnvelope(input)!==null,consent=calendarSourceConsentEnvelope(input)!==null,calendar=consent||calendarPolicyEnvelope(input)!==null,owner=calendar?this.admin.calendarPolicyOwner:this.admin.healthPolicyOwner;if(!owner)return json(response,404,{code:calendar?'calendar_policy_unavailable':'health_policy_unavailable'});const resolveActor=()=>({principalId:bound.principalId,endpointId:endpoint.endpointId,identity,recipientAllowed:(assistant:string)=>access.current()&&access.authorize(assistant)&&this.audiencePermits(bound)&&this.personalContextAllowed(assistant,bound.principalId)&&this.admin.calendarSourceAnswersAllowed(assistant,bound.principalId),current:()=>{try{return access.current()&&access.ordinarySelf()&&identityCurrent();}catch{return false;}},assertCurrent:(administration:boolean)=>{auth.assertCurrent(bound,administration);auth.csrf(bound,token,administration);if(!access.current()||!access.ordinarySelf()||!identityCurrent())throw new AuthenticationError(403,'mobile_owner_required');},administrator:()=>auth.isSystemAdministrator(bound,true)});
      const setup=input as Record<string,unknown>|null;
      if(setup?.operation==='phoneHealthPreference'){
        const id=setup.assistantId,action=setup.action;
        if(!validUuid(id)||!['set','status'].includes(String(action))||
          Object.keys(setup).sort().join(',')!==(action==='set'?'action,assistantId,enabled,operation,requestId,revision':'action,assistantId,operation')||
          action==='set'&&(typeof setup.enabled!=='boolean'||!validUuid(setup.requestId)||!Number.isSafeInteger(setup.revision)||Number(setup.revision)<1))
          return json(response,422,{code:'invalid_phone_preference'});
        try{
          if(!owner.preferences.available())return json(response,503,{code:'health_preference_unavailable'});
          const actor=this.eligiblePhoneActor(bound);
          return json(response,200,owner.preference(actor,id,action==='set'?{enabled:setup.enabled as boolean,requestId:setup.requestId as string,revision:Number(setup.revision)}:undefined));
        }catch(error){
          if(error instanceof AuthenticationError)throw error;
          const reason=error instanceof Error?error.message:'';
          if(reason==='recipient_unavailable')return json(response,403,{code:reason});
          if(['stale_preference','preference_conflict','ambiguous_health_source','health_scope_changed'].includes(reason))return json(response,409,{code:reason});
          return json(response,503,{code:'health_preference_unavailable'});
        }
      }
      if(setup?.operation==='phoneAssistantSharing'){
        const {enrollmentId,assistantId,action,category}=setup;
        if(action==='confirmEnable'){
          const {categories,expectedPolicyRevision}=setup;
          if(!validUuid(enrollmentId)||!validUuid(assistantId)||
             Object.keys(setup).sort().join(',')!=='action,assistantId,categories,enrollmentId,expectedPolicyRevision,operation'||
             !Array.isArray(categories)||categories.length<1||categories.length>5||
             new Set(categories).size!==categories.length||
             !categories.every(key=>['SleepSegment','heartRate','restingHeartRate','respiratoryRate','hrvSDNN'].includes(key))||
             typeof expectedPolicyRevision!=='number'||!Number.isSafeInteger(expectedPolicyRevision)||expectedPolicyRevision<1)
            return json(response,422,{code:'invalid_phone_sharing'});
          if(endpoint.privacyClass!=='personal'||endpoint.ownership!=='personal'||!this.audiencePermits(bound))
            return json(response,403,{code:'private_phone_required'});
          try{
            const actor=resolveActor();
            const allowed=actor.recipientAllowed;
            actor.recipientAllowed=id=>{
              // Health uses the phone's explicit Settings choice, which can differ from its saved chat.
              return allowed(id)&&!!this.database?.connection.prepare(
                "SELECT 1 FROM assistant_profiles WHERE assistant_id=? AND status='active'"
              ).get(id);
            };
            const result=await owner.confirmPhoneAnswers(actor,enrollmentId,assistantId,categories,expectedPolicyRevision);
            return json(response,200,result);
          }catch(error){
            if(error instanceof AuthenticationError)throw error;
            const reason=error instanceof Error?error.message:'';
            if(reason==='recipient_unavailable')return json(response,403,{code:reason});
            const known=['health_scope_changed','health_source_paused','other_use_requires_separate_scope','health_consent_unconfirmed'];
            return json(response,409,{code:known.includes(reason)?reason:'phone_assistant_sharing_unavailable'});
          }
        }
        if(!validUuid(enrollmentId)||!validUuid(assistantId)||!['status','allowCategory','enable','disable'].includes(String(action))
          ||Object.keys(setup).sort().join(',')!==(action==='allowCategory'?'action,assistantId,category,enrollmentId,operation':'action,assistantId,enrollmentId,operation'))return json(response,422,{code:'invalid_phone_sharing'});
        try{
          const result=owner.phoneAnswerSharing(resolveActor(),enrollmentId,assistantId,action as 'status'|'allowCategory'|'enable'|'disable',category as import('@lifestream/contracts/mobile-context-health-source-consent').HealthSourceConsentScope['category']|undefined);
          return json(response,200,result);
        }catch{return json(response,409,{code:'phone_assistant_sharing_unavailable'});}
      }
      if(setup?.operation==='preparePhoneStorage'&&Object.keys(setup).sort().join(',')==='category,enrollmentId,operation,schemaVersion'&&setup.schemaVersion==='1.0.0'&&typeof setup.enrollmentId==='string'&&['SleepSegment','heartRate','restingHeartRate','respiratoryRate','hrvSDNN'].includes(String(setup.category))){
        const ready=owner.preparePhoneStorage(resolveActor(),setup.enrollmentId,setup.category as import('@lifestream/contracts/mobile-context-health-source-consent').HealthSourceConsentScope['category']);
        return json(response,ready?200:409,{ready});
      }
      const result=(healthConsent?healthSourceConsentOperation:consent?calendarSourceConsentOperation:calendar?calendarPolicyOperation:healthPolicyOperation)(owner,input,resolveActor);return json(response,result.status,result.body);
    }
    if(path==='/api/runtime/v1/mobile-context'){
      if(!this.mobileContext||!this.localAuth)return json(response,404,{code:'mobile_context_unavailable'});
      if(method!=='POST')return json(response,405,{code:'method_not_allowed'});
      const auth=this.localAuth,actor=this.requestContext(request,false);if(!actor)throw new AuthenticationError();
      const reference=request.headers['x-lifestream-user-context'];if(reference!==undefined&&typeof reference!=='string')throw new AuthenticationError(422,'effective_context_invalid_reference');
      const bound=auth.bindContext(actor as LocalContext,reference);auth.csrf(bound,String(request.headers['x-lifestream-csrf']??''),false);
      const access=this.historyReadAccess(bound);if(!access.ordinarySelf()||access.scope.actorId!==access.scope.effectiveUserId)throw new AuthenticationError(403,'mobile_owner_required');
      const endpoint=readSessionEndpoint(this.database,bound.sessionId).endpoint;if(!endpoint)throw new AuthenticationError(403,'mobile_endpoint_required');
      const input=await readBody(request);if(!this.calendarBasicSchemaPlan&&!this.healthConsentSchemaPlan&&(!input||typeof input!=='object'||!['inventory','enroll','bindSource','policy','configure','ingest','remove'].includes(String((input as any).operation))))return json(response,422,{code:'health_basic_operation_unavailable'});const resolveAccess=(assistantId?:string)=>{if(!access.ordinarySelf()||assistantId&&!access.authorize(assistantId))throw new AuthenticationError(403,'mobile_owner_required');return {principalId:bound.principalId,endpointId:endpoint.endpointId,recipientAllowed:(recipient:string)=>access.current()&&access.authorize(recipient)&&this.audiencePermits(bound),current:()=>{try{return access.current()&&access.ordinarySelf()&&(!assistantId||access.authorize(assistantId));}catch{return false;}}};};
      const result=this.healthImports&&(input as any)?.operation==='ingest'
        ? await this.healthImports.run(input,{...resolveAccess(),current:()=>resolveAccess().current()&&readSessionEndpoint(this.database,bound.sessionId).endpoint?.endpointId===endpoint.endpointId},bound.sessionId)
        : mobileContextOperation(this.mobileContext,input,resolveAccess);
      return json(response,result.status,result.body);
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
        const previousAudience = this.audienceFor(context), previousIdentity = this.audienceIdentity(context);
        reviseSessionEndpoint(this.database,context.sessionId,{expectedRevision:body.expectedRevision,mode:review.definition.mode,audienceScope:review.definition.audienceScope},!!this.providers.stt&&!!this.providers.tts,context.principalId);
        try {previousAudience?.snapshot(previousIdentity);} catch {/* Unavailable audience never grants private access. */}
        this.invalidateRuntimeInputs('configurationChanged');
        return json(response,200,{...inspectSessionDefinition(this.database,context.sessionId),applied:true});
      }catch(error){if(error instanceof SessionDefinitionError)return json(response,error.status,{code:'session_definition_unavailable',message:error.message});throw error;}
    }
    if (path === '/api/runtime/v1/conversation-retention') {
      if (!this.localAuth) return json(response, 503, {code: 'history_retention_unavailable'});
      if (method !== 'GET' && method !== 'POST') return json(response, 405, {code: 'method_not_allowed'});
      const auth = this.localAuth, actor = auth.context(this.sessionToken(request), this.localOrigin, false);
      if (!actor) throw new AuthenticationError();
      const reference = request.headers['x-lifestream-user-context'];
      if (reference !== undefined && typeof reference !== 'string') throw new AuthenticationError(422, 'effective_context_invalid_reference');
      const context = auth.bindContext(actor, reference), access = this.historyReadAccess(context, 'conversation'), query = new URL(request.url!, this.localOrigin).searchParams;
      if (access.scope.actorId !== access.scope.effectiveUserId) throw new AuthenticationError(403, 'history_retention_forbidden');
      const owner = this.conversationRetentionOwner;
      // The signed-in user controls future text saving across all chats.
      // Keep this separate from the per-Assistant withdrawal command below.
      if (query.size === 1 && query.get('scope') === 'account') {
        if (!access.ordinarySelf()) throw new AuthenticationError(403, 'history_retention_forbidden');
        if (method === 'GET' && (request.headers['transfer-encoding'] !== undefined || request.headers['content-length'] !== undefined && request.headers['content-length'] !== '0')) throw new AuthenticationError(422, 'history_retention_invalid_request');
        if (!owner) {
          if (method === 'POST') return json(response, 503, {code: 'history_retention_real_data_not_activated'});
          return json(response, 200, {schemaVersion: '1.0.0', scope: 'account', mode: 'disabled', revision: 0, enabled: false});
        }
        try {
          let preference;
          if (method === 'POST') {
            auth.csrf(context, String(request.headers['x-lifestream-csrf'] ?? ''), false);
            const body = await readCanonicalAuthorityBody(request);
            access.assertCurrent();
            if (this.conversationRetentionOwner !== owner) throw new AuthenticationError(409, 'history_retention_revision_changed');
            preference = owner.setSaving(context, access.scope, body, access.ordinarySelf);
          } else preference = owner.inspectSaving(access.scope);
          access.assertCurrent();
          if (this.conversationRetentionOwner !== owner || owner.inspectSaving(access.scope).revision !== preference.revision) throw new AuthenticationError(409, 'history_retention_revision_changed');
          return json(response, 200, preference);
        } catch (error) {
          if (error instanceof AuthenticationError) throw error;
          if (error instanceof HistoryRetentionError) return json(response, error.code === 'revisionConflict' ? 409 : error.code === 'forbidden' ? 403 : error.code === 'invalidRequest' ? 422 : 503, {code: 'history_retention_' + error.code});
          return json(response, 503, {code: 'history_retention_unavailable'});
        }
      }
      if (method === 'GET') {
        const assistantId = query.get('assistantId');
        if ([...query.keys()].some(key => key !== 'assistantId') || query.getAll('assistantId').length !== 1 || !validUuid(assistantId) || request.headers['transfer-encoding'] !== undefined || request.headers['content-length'] !== undefined && request.headers['content-length'] !== '0') throw new AuthenticationError(422, 'history_retention_invalid_request');
        if (!access.authorize(assistantId)) throw new AuthenticationError(403, 'history_retention_forbidden');
        try {
          const projection = owner ? owner.inspect(access.scope, assistantId) : {schemaVersion: '1.0.0', mode: 'disabled', assistantId, revision: 0, enabled: false, retention: 'untilDeletion', bodyScope: 'textAndTranscripts', realDataEnabled: false, reason: 'realDataNotActivated'};
          access.assertCurrent();
          if (this.conversationRetentionOwner !== owner || owner && JSON.stringify(owner.inspect(access.scope, assistantId)) !== JSON.stringify(projection)) throw new AuthenticationError(409, 'history_retention_revision_changed');
          access.assertCurrent();return json(response, 200, projection);
        } catch (error) {
          if (error instanceof AuthenticationError) throw error;
          return json(response, 503, {code: 'history_retention_unavailable'});
        }
      }
      if (query.size) throw new AuthenticationError(422, 'history_retention_invalid_query');
      auth.csrf(context, String(request.headers['x-lifestream-csrf'] ?? ''), false);
      const body = asObject(await readCanonicalAuthorityBody(request));access.assertCurrent();
      if (!body || Object.keys(body).sort().join() !== 'assistantId,bodyScope,enabled,expectedRevision,operation,retention,schemaVersion' || body.schemaVersion !== '1.0.0' || body.operation !== 'set' || !validUuid(body.assistantId) || !Number.isSafeInteger(body.expectedRevision) || Number(body.expectedRevision) < 0 || typeof body.enabled !== 'boolean' || body.retention !== 'untilDeletion' || body.bodyScope !== 'textAndTranscripts') throw new AuthenticationError(422, 'history_retention_invalid_request');
      if (!owner) return json(response, 503, {code: 'history_retention_real_data_not_activated'});
      try {
        let projection;
        try {projection = owner.set(context, access.scope, body, access.ordinarySelf);}
        finally {
          // A policy commit retires original borrowed inputs before withdrawal,
          // including when a subsequent current projection cannot be returned.
          this.invalidateRuntimeInputs('configurationChanged');
        }
        access.assertCurrent();
        if (!projection.enabled) {
          for (const policyRef of owner.references(access.scope, projection.assistantId)) access.repository.withdrawPolicy(access.scope, projection.assistantId, policyRef);
        }
        access.assertCurrent();
        if (this.conversationRetentionOwner !== owner || JSON.stringify(owner.inspect(access.scope, projection.assistantId)) !== JSON.stringify(projection)) throw new AuthenticationError(409, 'history_retention_revision_changed');
        access.assertCurrent();return json(response, 200, {...projection, logicalDeletionOnly: true});
      } catch (error) {
        if (error instanceof AuthenticationError) throw error;
        if (error instanceof HistoryRetentionError) return json(response, error.code === 'revisionConflict' ? 409 : error.code === 'forbidden' ? 403 : error.code === 'invalidRequest' ? 422 : 503, {code: 'history_retention_' + error.code});
        return json(response, 503, {code: 'history_retention_unavailable'});
      }
    }
    if (['/api/runtime/v1/conversations', '/api/runtime/v1/conversations/select', '/api/runtime/v1/conversations/erase', '/api/runtime/v1/conversations/message','/api/runtime/v1/conversations/reactions','/api/runtime/v1/list-surfaces'].includes(path)) {
      if (!this.localAuth) return json(response, 503, {code: 'history_unavailable'});
      if (method !== 'POST') return json(response, 405, {code: 'method_not_allowed'});
      if (request.url?.includes('?')) throw new AuthenticationError(422, 'history_invalid_query');
      const auth = this.localAuth, actor = auth.context(this.sessionToken(request), this.localOrigin, false);
      if (!actor) throw new AuthenticationError();
      const reference = request.headers['x-lifestream-user-context'];
      if (reference !== undefined && typeof reference !== 'string') throw new AuthenticationError(422, 'effective_context_invalid_reference');
      const context = auth.bindContext(actor, reference), access = this.historyReadAccess(context, 'conversation');
      auth.csrf(context, String(request.headers['x-lifestream-csrf'] ?? ''), false);
      // Reuse the original strict bounded JSON decoder, not an authority grant.
      const body = await readCanonicalAuthorityBody(request);access.assertCurrent();
      const {repository, scope} = access;
      if(path==='/api/runtime/v1/list-surfaces'){
        if(!this.personalLists)return json(response,404,{code:'not_found'});
        const input=asObject(body);
        if(!input||Object.keys(input).sort().join(',')!=='conversationId,timeZone,turnIds'||!validUuid(input.conversationId)||!Array.isArray(input.turnIds)||input.turnIds.length>50||input.turnIds.some(id=>!validUuid(id))||new Set(input.turnIds).size!==input.turnIds.length||typeof input.timeZone!=='string'||input.timeZone.length>100)throw new AuthenticationError(422,'history_invalid_request');
        if(!access.ordinarySelf()||scope.actorId!==scope.effectiveUserId||access.database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=? AND status='active'").get(context.sessionId)?.conversation_id!==input.conversationId)throw new AuthenticationError(403,'history_private_scope_required');
        const conversation=repository.read(scope,input.conversationId);
        if(!access.authorize(conversation.assistantId))throw new AuthenticationError(403,'history_private_scope_required');
        // The selected chat is authorized above. Both chat-only members and
        // returning managers can read it without a fresh administration session.
        // Never read personal list data without separate list permission.
        if(!this.listAllowed(context,conversation.assistantId)){
          access.assertCurrent();
          return json(response,200,{surfaces:[]});
        }
        const result=restoredListSurfaces(access.database,repository,scope,input.conversationId,input.turnIds as string[],input.timeZone,this.listClock());access.assertCurrent();
        const binding=listSurfaceScope(access.database,context,conversation.assistantId,input.conversationId);
        for(const item of result.surfaces)this.listActions.issue(binding,item.messages,item.turnId,this.listClock());
        return json(response,200,result);
      }
      if (path.endsWith('/message')||path.endsWith('/reactions')) {
        const input=asObject(body);
        if(!input||input.schemaVersion!=='1.0.0'||!admitUnifiedDesktopConsumer('conversation-history',input.producerPin).valid||!validUuid(input.conversationId))return json(response,422,{code:'history_invalid_request'});
        try{
          const conversation=repository.read(scope,input.conversationId);if(!access.authorize(conversation.assistantId))throw new AuthenticationError(403,'history_private_scope_required');
          if(path.endsWith('/reactions')){
            if(!['inspectReactions','react','correctReaction'].includes(String(input.operation)))return json(response,422,{code:'history_invalid_request'});
            if(!this.messageReactionSchemaPlan)return json(response,404,{code:'message_reactions_unavailable'});
            if(!access.ordinarySelf()||scope.actorId!==scope.effectiveUserId)throw new AuthenticationError(403,'history_owner_required');
            const relation=this.admin.messageReactionRelationshipId(conversation.assistantId,scope.actorId);
            const relationshipCurrent=()=>!!relation&&access.ordinarySelf()&&access.authorize(conversation.assistantId)&&this.admin.messageReactionRelationshipId(conversation.assistantId,scope.actorId)===relation;
            if(!relation||!relationshipCurrent())throw new AuthenticationError(403,'history_private_scope_required');
            const reactionScope={...scope,assistantId:conversation.assistantId,relationshipId:relation,relationshipCurrent};
            if(input.operation==='inspectReactions'){
              if(Object.keys(input).sort().join()!=='conversationId,entryIds,operation,producerPin,schemaVersion'||!Array.isArray(input.entryIds)||input.entryIds.length>50||input.entryIds.some(id=>!validUuid(id))||new Set(input.entryIds).size!==input.entryIds.length)return json(response,422,{code:'history_invalid_request'});
              const reactions=repository.reactions(reactionScope,input.conversationId,input.entryIds as string[]);access.assertCurrent();if(!relationshipCurrent())throw new AuthenticationError(403,'history_private_scope_required');
              return json(response,200,{schemaVersion:'1.0.0',producerPin:unifiedDesktopContractPin('conversation-history'),reactions});
            }
            if(Object.keys(input).sort().join()!=='conversationId,entryId,expectedFeedbackRevision,expectedRevision,operation,producerPin,schemaVersion,value'||!validUuid(input.entryId)||!Number.isSafeInteger(input.expectedRevision)||!Number.isSafeInteger(input.expectedFeedbackRevision)||(input.value!==null&&typeof input.value!=='string'))return json(response,422,{code:'history_invalid_request'});
            if(!this.audioLeaseAvailable(context.sessionId)||[...this.audioSessions].some(audio=>audio.belongsTo(context.sessionId))||[...this.runtimeFences].some(fence=>fence.sessionId===context.sessionId))return json(response,409,{code:'history_message_busy'});
            const reaction=repository.changeReaction(reactionScope,{conversationId:input.conversationId,entryId:input.entryId,expectedRevision:Number(input.expectedRevision),expectedFeedbackRevision:Number(input.expectedFeedbackRevision),operation:input.operation as 'react'|'correctReaction',value:input.value as string|null});
            this.invalidateRuntimeInputs('configurationChanged');access.assertCurrent();if(!relationshipCurrent())throw new AuthenticationError(403,'history_private_scope_required');
            return json(response,200,{schemaVersion:'1.0.0',producerPin:unifiedDesktopContractPin('conversation-history'),reaction});
          }
          if(input.operation==='inspect'){
            if(Object.keys(input).sort().join()!=='conversationId,operation,producerPin,schemaVersion')return json(response,422,{code:'history_invalid_request'});
            const ratings=repository.ratings(scope,input.conversationId);access.assertCurrent();return json(response,200,{schemaVersion:'1.0.0',producerPin:unifiedDesktopContractPin('conversation-history'),ratings});
          }
          if(!access.ordinarySelf()||scope.actorId!==scope.effectiveUserId)throw new AuthenticationError(403,'history_owner_required');
          if(!this.audioLeaseAvailable(context.sessionId)||[...this.audioSessions].some(audio=>audio.belongsTo(context.sessionId))||[...this.runtimeFences].some(fence=>fence.sessionId===context.sessionId))return json(response,409,{code:'history_message_busy'});
          const {producerPin:_,...command}=input;access.assertCurrent();
          const result=repository.message(scope,command as Parameters<ConversationHistoryRepository['message']>[1]);
          this.invalidateRuntimeInputs('configurationChanged');access.assertCurrent();return json(response,200,{schemaVersion:'1.0.0',producerPin:unifiedDesktopContractPin('conversation-history'),result,limitations:command.operation==='fork'?['Fork retains the inclusive selected history; active conversation context uses at most the latest 20 currently retained terminal messages, preserving completed, failed or interrupted Assistant states.']:['Message annotations are scoped user feedback, not automatic durable-memory admission.']});
        }catch(error){if(error instanceof ConversationHistoryError)return json(response,error.code==='forbidden'?403:error.code==='notFound'?404:['revisionConflict','idempotencyConflict'].includes(error.code)?409:error.code==='unavailable'?503:422,{code:error.code});throw error;}
      }
      if (path.endsWith('/select') || path.endsWith('/erase')) {
        const input = asObject(body), erasing = path.endsWith('/erase');
        const keys = erasing ? ['producerPin', 'conversationId', 'entryId', 'expectedRevision', 'operationId', 'idempotencyKey'] : ['producerPin', 'conversationId', 'assistantId', 'expectedSessionRevision'];
        if (!input || Object.keys(input).sort().join() !== keys.sort().join() || !admitUnifiedDesktopConsumer('conversation-history', input.producerPin).valid || !validUuid(input.conversationId) || (erasing ? !validUuid(input.entryId) || !validUuid(input.operationId) || !validUuid(input.idempotencyKey) || !Number.isSafeInteger(input.expectedRevision) || Number(input.expectedRevision) < 1 : !validUuid(input.assistantId) || !Number.isSafeInteger(input.expectedSessionRevision) || Number(input.expectedSessionRevision) < 1)) return json(response, 422, {code: 'history_invalid_request'});
        try {
          const conversation = repository.read(scope, input.conversationId);
          if (!access.authorize(conversation.assistantId)) throw new AuthenticationError(403, 'history_private_scope_required');
          if (erasing) {
            const result = repository.erase(scope, {conversationId: input.conversationId, entryId: input.entryId as string, expectedRevision: input.expectedRevision as number, operationId: input.operationId as string, idempotencyKey: input.idempotencyKey as string});
            this.invalidateRuntimeInputs('configurationChanged');access.assertCurrent();
            return json(response, 200, {producerPin: unifiedDesktopContractPin('conversation-history'), result, limitations: ['Only this saved entry payload is erased. Separate memory, derived records, exports and backups are not claimed erased.']});
          }
          if (input.assistantId !== conversation.assistantId) return json(response, 409, {code: 'history_selection_conflict'});
          const historyLeaseAvailable=this.audioLeaseAvailable(context.sessionId);
          const historySockets=[...this.audioSessions].filter(audio=>audio.belongsTo(context.sessionId));
          const historyBusy=(leaseHeld=false,socketHeld=true)=>{this.reportHistorySelectionBusy(context.sessionId,leaseHeld,socketHeld);return json(response,409,{code:'history_selection_busy'});};
          // An explicit authorized selection can retire an empty old transport,
          // but never accepted input, buffered PCM, pending output or another owner.
          if(!historyLeaseAvailable)return historyBusy(true,false);
          if([...this.runtimeFences].some(fence=>fence.sessionId===context.sessionId))return historyBusy(false,false);
          if(historySockets.length){
            access.assertCurrent();
            if(readSessionEndpoint(access.database,context.sessionId).revision!==input.expectedSessionRevision)return historyBusy();
            if(!historySockets.every(audio=>audio.canRetireForHistorySelection(context.sessionId)))return historyBusy();
            // No await: preflight all before retiring any; late socket input is
            // fenced by the owner's logical closed state before the original CAS.
            for(let index=0;index<historySockets.length;index++){
              // A previous close can synchronously reenter host callbacks.
              // Requalify authority, exact revision, hard barriers and the whole
              // remaining cohort before touching the next transport.
              access.assertCurrent();
              if(readSessionEndpoint(access.database,context.sessionId).revision!==input.expectedSessionRevision)return historyBusy();
              if(!this.audioLeaseAvailable(context.sessionId))return historyBusy(true,false);
              if([...this.runtimeFences].some(fence=>fence.sessionId===context.sessionId))return historyBusy(false,false);
              const remaining=historySockets.slice(index),currentSockets=[...this.audioSessions].filter(audio=>audio.belongsTo(context.sessionId));
              if(currentSockets.length!==remaining.length||currentSockets.some(audio=>!remaining.includes(audio))||!remaining.every(audio=>audio.canRetireForHistorySelection(context.sessionId)))return historyBusy();
              const audio=historySockets[index]!;
              if(!audio.retireForHistorySelection(context.sessionId))return historyBusy();
              this.audioSessions.delete(audio);
            }
            access.assertCurrent();
            if(!this.audioLeaseAvailable(context.sessionId))return historyBusy(true,false);
            if([...this.audioSessions].some(audio=>audio.belongsTo(context.sessionId)))return historyBusy(false,true);
            if([...this.runtimeFences].some(fence=>fence.sessionId===context.sessionId))return historyBusy(false,false);
          }
          access.assertCurrent();
          // A current default personal desktop declaration is not a new or
          // persisted privacy grant. A conversation-only CAS must not retire it.
          // A manager's browser selection belongs to the actor's own workspace.
          // A target selection lives only in the current acting generation.
          const preferences=access.scope.actorId===access.scope.effectiveUserId&&this.localAuth&&access.session.endpoint?.endpointClass==='desktopCompanion'&&this.personalAudienceSessions.has(this.personalAudienceKey(context))?this.returningPreferences():undefined;
          const preferenceKey=preferences?.keyForSession(context as LocalContext),personal=preferences&&preferenceKey&&access.scope.actorId===access.scope.effectiveUserId?this.personalEndpointScope(context as LocalContext):null;
          const defaultAudience=personal&&preferenceKey&&preferences?.defaultPersonalDesktop(context as LocalContext,preferenceKey)?this.audienceFor(context)?.snapshot(this.audienceIdentity(context)):undefined;
          const defaultCurrent=():false|'desktopDefault'|'savedPreference'=>{
            const basis=defaultAudience?.personalSessionBasis;
            if(!personal||!defaultAudience?.privateAllowed||!(basis==='desktopDefault'||basis==='savedPreference'&&context.owner)||defaultAudience.personalSessionState!=='unlocked'||!defaultAudience.personalSessionId||!defaultAudience.personalSessionEpoch)return false;
            const actual=this.personalEndpointScope(context as LocalContext),audience=this.audienceFor(context)?.snapshot(this.audienceIdentity(context));
            return !!actual&&JSON.stringify(actual.selected.endpoint)===JSON.stringify(personal.selected.endpoint)&&actual.profile===personal.profile&&!!audience?.privateAllowed&&audience.personalSessionBasis===basis&&audience.personalSessionState==='unlocked'&&audience.personalSessionId===defaultAudience.personalSessionId&&audience.personalSessionEpoch===defaultAudience.personalSessionEpoch&&basis;
          };
          const sessionRevision = selectSessionConversation(access.database, context.sessionId, conversation.conversationId, Number(input.expectedSessionRevision));
          // A phone audience lease is tied to the previous session revision.
          // Acknowledge only the caller-supplied identity after this known CAS;
          // private content requires a fresh lease and separately authorized read.
          if(access.session.endpoint?.endpointClass==='personalCompanion'&&!this.audiencePermits(context)){
            auth.assertCurrent(context,false);
            const next=readSessionEndpoint(access.database,context.sessionId);
            const actual=access.database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=? AND status='active'").get(context.sessionId);
            if(next.revision!==sessionRevision||JSON.stringify(next.endpoint)!==JSON.stringify(access.session.endpoint)||actual?.conversation_id!==input.conversationId)throw new AuthenticationError(409,'history_selection_conflict');
            this.invalidateRuntimeInputs('configurationChanged');
            return json(response,200,{producerPin:unifiedDesktopContractPin('conversation-history'),conversationId:input.conversationId,sessionRevision,audienceRenewalRequired:true});
          }
          if(preferences&&preferenceKey&&!preferences.saveCanonicalSelection(context as LocalContext,preferenceKey,conversation.conversationId,sessionRevision,defaultCurrent,
            id=>id===conversation.assistantId&&auth.hasConversationGrant(context as LocalContext,id)))preferences.save(context as LocalContext,preferenceKey);
          access.acceptCommittedSelection(sessionRevision, conversation.conversationId);
          this.invalidateRuntimeInputs('configurationChanged');access.assertCurrent();
          return json(response, 200, {producerPin: unifiedDesktopContractPin('conversation-history'), conversation, conversationId: conversation.conversationId, sessionRevision, contextGeneration: sessionRevision});
        } catch (error) {
          if (error instanceof ConversationHistoryError) return json(response, error.code === 'notFound' ? 404 : error.code === 'forbidden' ? 403 : ['revisionConflict', 'idempotencyConflict', 'restartPage'].includes(error.code) ? 409 : error.code === 'unavailable' ? 503 : 422, {code: error.code});
          if (error instanceof AuthenticationError) throw error;
          return json(response, 409, {code: 'history_selection_conflict'});
        }
      }
      const delivery=deliveryRead(this.conversationDelivery,access,context.sessionId,body);
      if(delivery){access.assertCurrent();return json(response,delivery.status,delivery.body);}
      const result = executeConversationHistory(repository, scope, body, access.authorize);access.assertCurrent();
      if(this.conversationDelivery&&result.status===200)result.body.deliveryPin=deliveryPin;
      return json(response, result.status, result.body);
    }
    if (path === "/api/runtime/v1/session-context") {
      const actor = this.requestContext(request, false); if (!actor) throw new AuthenticationError();
      const context=method==='POST'&&this.localAuth?this.localAuth.bindContext(actor as LocalContext,request.headers['x-lifestream-user-context']):actor;
      if (method === "POST") {
        if (this.localAuth) this.localAuth.csrf(context as LocalContext, String(request.headers["x-lifestream-csrf"] ?? ""),false);
        const body = asObject(await readBody(request)); if (!body) return json(response, 422, { code: "invalid_request" });
        // Reading a body yields to sign-out, expiry and account revocation.
        if (this.localAuth) this.localAuth.assertCurrent(context as LocalContext,false);
        try {
          const previousAudience = this.audienceFor(context), previousIdentity = this.audienceIdentity(context);
          const revised=reviseSessionEndpoint(this.database, context.sessionId, body, !!this.providers.stt && !!this.providers.tts, context.principalId);
          if(this.localAuth&&(context as LocalContext).effectiveContext?.effectiveUserId===context.principalId){
            const preferences=this.returningPreferences();
            const tracked=readSessionEndpoint(this.database,context.sessionId).endpoint?.endpointClass==='desktopCompanion'&&this.personalAudienceSessions.has(this.personalAudienceKey(context));
            // An older cookie can withdraw a saved choice after a restart. A
            // denial never enrolls that client or creates a returning grant.
            const saved=previousIdentity.endpointId&&this.database.connection.prepare('SELECT 1 FROM returning_browser_preferences p JOIN endpoint_bindings b ON b.principal_id=p.principal_id AND b.binding_key=p.binding_key AND b.endpoint_id=p.endpoint_id WHERE p.principal_id=? AND p.endpoint_id=?').get(context.principalId,previousIdentity.endpointId);
            if(previousIdentity.endpointId&&(body.mode==='none'&&(tracked||saved)||body.audienceScope==='unknown'&&!tracked&&saved))preferences.withholdEndpoint(context as LocalContext,previousIdentity.endpointId);
            else if(tracked&&typeof body.bindingKey==='string'){
              // A settings-only save on the same personal desktop does not
              // withdraw its live default. Actual denials still retire it.
              const sameDesktop=previousIdentity.endpointId===this.audienceIdentity(context).endpointId&&
                body.audienceScope==='authenticatedSession'&&previousAudience?.snapshot(previousIdentity).personalSessionBasis==='desktopDefault';
              preferences.save(context as LocalContext,body.bindingKey,false,sameDesktop);
            }
          }
          // Reconcile the old endpoint synchronously, including on detach. A
          // forbidden transition cannot be skipped by a later harmless Save.
          try {previousAudience?.snapshot(previousIdentity);} catch {/* Private access fails closed when the owner is unavailable. */}
          if(revised.revision!==body.expectedRevision)this.invalidateRuntimeInputs("audienceChanged");
        }
        catch (error) { return json(response, 409, { code: "session_context_conflict", message: error instanceof Error ? error.message : "Session context changed" }); }
      } else if (method !== "GET") return json(response, 405, { code: "method_not_allowed" });
      const session = readSessionEndpoint(this.database, context.sessionId), ended = this.sessionEnded(context.sessionId);
      const authentication = this.localAuth, database = this.database;
      let preferenceContext: LocalContext | null = null;
      if (authentication) {
        const reference = request.headers['x-lifestream-user-context'];
        if (reference !== undefined && typeof reference !== 'string') throw new AuthenticationError(422, 'effective_context_invalid_reference');
        try { preferenceContext = authentication.bindContext(context as LocalContext, reference); }
        catch (error) {
          // Unchanged Console callers have no effective-context transport yet.
          // Never substitute the physical actor for a changed effective subject.
          if (reference !== undefined || !(error instanceof AuthenticationError) || error.code !== 'effective_context_changed') throw error;
        }
      }
      let selectedConversation = null;
      let selectedAccess: ReturnType<LifestreamServer['historyReadAccess']> | undefined;
      if (preferenceContext && !ended && this.durableConversationRepository) {
        try {
          const access = this.historyReadAccess(preferenceContext, 'conversation');
          // Mobile owners may reopen their own selection; this does not grant
          // desktop-only administration or change assistant authorization.
          const actingDesktop=access.scope.actorId!==access.scope.effectiveUserId&&session.endpoint?.endpointClass==='desktopCompanion'&&
            !!authentication?.isSystemAdministrator(preferenceContext)&&access.current();
          if (actingDesktop || access.ordinarySelf() || (access.scope.actorId===access.scope.effectiveUserId && session.endpoint?.endpointClass==='personalCompanion' && access.current())) {
            const id = database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=? AND status='active'").get(context.sessionId)?.conversation_id;
            if (typeof id === 'string' && validUuid(id)) {
              const value = access.repository.read(access.scope, id);
              if (access.authorize(value.assistantId)) {access.assertCurrent();selectedConversation = value;selectedAccess = access;}
            }
          }
        } catch {/* A protected, unadopted or unauthorized selection is never invented. */}
      }
      const displayBinding=!ended&&session.endpoint&&(!authentication||preferenceContext?.effectiveContext?.effectiveUserId===context.principalId)?this.reminderDisplays?.binding(context.principalId,session.endpoint.endpointId):undefined;
      const result = { conversation: selectedConversation, selectedConversation, conversationId: selectedConversation?.conversationId ?? null, contextGeneration: session.revision, ended, reminderDisplay:!!displayBinding,...(displayBinding?.privateOnly?{reminderPrivateOnly:true}:{}), revision: session.revision, endpoint: session.endpoint, shellPreferenceScope: projectShellPreferenceScope(database, preferenceContext, ended), runtimeSelfContext: this.runtimeSelfContext("inactive", session.endpoint ? "sessionEndpoint" : "none", context), limitations: ["Logical endpoint and user-selected disclosure scope only; no physical capture, audience verification or tool grant."] };
      if (authentication) {
        authentication.assertCurrent(preferenceContext ?? context as LocalContext, false);
        if (this.localAuth !== authentication || this.database !== database || !canonicalAuthSessionCustody(authentication, database) || JSON.stringify(readSessionEndpoint(database, context.sessionId)) !== JSON.stringify(session) || this.sessionEnded(context.sessionId) !== ended) throw new AuthenticationError(409, 'session_context_changed');
      }
      if (selectedConversation && selectedAccess) {
        if (!selectedAccess.authorize(selectedConversation.assistantId) || JSON.stringify(selectedAccess.repository.read(selectedAccess.scope, selectedConversation.conversationId)) !== JSON.stringify(selectedConversation)) throw new AuthenticationError(409, 'session_context_changed');
        selectedAccess.assertCurrent();
      }
      return json(response, 200, result);
    }
    if (this.localAuth && method !== "GET" && path === "/api/runtime/v1/profile") throw new AuthenticationError(409, this.discoverySchemaPlan?'discovery_synthetic_profile_fixed':"select_authenticated_provider_profile_at_launch");
    if(request.method==='POST' && path==='/api/runtime/v1/reminder-device'){
      if(!this.reminderDisplays || !this.localAuth)return json(response,403,{code:'device_unavailable'});
      const actor=this.requestContext(request,false) as LocalContext|undefined;
      if(!actor)return json(response,401,{code:'authentication_required'});
      const body=asObject(await readBody(request));
      const bound=this.localAuth.bindContext(actor,request.headers['x-lifestream-user-context']);
      this.localAuth.csrf(bound,String(request.headers['x-lifestream-csrf']??''),false);
      const endpoint=readSessionEndpoint(this.database,bound.sessionId).endpoint;
      if(!body || !validUuid(body.assistantId) || endpoint?.endpointClass!=='personalCompanion' || endpoint.ownership!=='personal' ||
        bound.effectiveContext?.effectiveUserId!==actor.principalId || (body.operation!=='unregister' && !this.localAuth.canUseAssistant(bound,body.assistantId)) ||
        !this.database.connection.prepare('SELECT 1 FROM endpoint_bindings WHERE principal_id=? AND endpoint_id=?').get(bound.principalId,endpoint.endpointId) ||
        (body.operation!=='unregister' && (endpoint.privacyClass!=='personal'||!this.audiencePermits(bound))))return json(response,403,{code:'device_unavailable'});
      try{return json(response,200,deviceOperation(this.database,bound.principalId,endpoint.endpointId,body as DeviceOperation,this.phonePush));}
      catch(e){return json(response,e instanceof DeviceConflict?409:422,{code:e instanceof DeviceConflict?'device_changed':'invalid_device_request'});}
    }
    if (request.method==="POST" && path==="/api/runtime/v1/reminder-display"){
      const actor=this.requestContext(request,false) as LocalContext|undefined,auth=this.localAuth;
      if(!actor||!auth||!this.reminderDisplays||!this.reminderHost)return json(response,403,{code:'display_unavailable'});
      auth.csrf(actor,String(request.headers['x-lifestream-csrf']??''),false);
      const body=asObject(await readBody(request));
      if(!body||!validUuid(body.assistantId)||Object.keys(body).some(k=>!['assistantId','clientId','shown','dismiss'].includes(k))||
         (body.clientId!==undefined&&!validUuid(body.clientId))||(body.shown!==undefined&&body.dismiss!==undefined)||
         [body.shown,body.dismiss].some(k=>k!==undefined&&!isReminderOccurrence(k)))return json(response,422,{code:'invalid_display_request'});
      const endpoint=readSessionEndpoint(this.database,actor.sessionId).endpoint;
      if(!endpoint)return json(response,403,{code:'display_unavailable'});
      const assistant=body.assistantId,scope=auth.bindContext(actor,request.headers['x-lifestream-user-context']);
      const phone=()=>endpoint.endpointClass==='personalCompanion' && endpoint.ownership==='personal' && !!this.database.connection.prepare('SELECT 1 FROM endpoint_bindings WHERE principal_id=? AND endpoint_id=?').get(actor.principalId,endpoint.endpointId);
      const binding=this.reminderDisplays.binding(actor.principalId,endpoint.endpointId) ??
        (phone()?{owner:actor.principalId,endpointId:endpoint.endpointId,assistantId:assistant,place:'',personal:true,fallback:false}:undefined);
      if(!binding || binding.assistantId!==assistant)return json(response,403,{code:'display_unavailable'});
      const policy=()=>{
        try{
          auth.assertCurrent(scope,false);
          const active=readSessionEndpoint(this.database,scope.sessionId).endpoint;
          if(scope.effectiveContext?.effectiveUserId!==actor.principalId||this.sessionEnded(scope.sessionId)||active?.endpointId!==binding.endpointId||
            !auth.canUseAssistant(scope,assistant)||(endpoint.endpointClass==='personalCompanion'&&!phone()))return 'denied';
          const personal=active.privacyClass==='personal'&&this.audiencePermits(scope);
          if(binding.privateOnly){
            if(!personal || active.endpointClass!=='desktopCompanion' || active.ownership!=='personal' || active.health!=='healthy')return 'denied';
            const owned=this.database.connection.prepare('SELECT 1 FROM endpoint_bindings WHERE principal_id=? AND endpoint_id=?').get(scope.principalId,active.endpointId);
            return owned?'private':'denied';
          }
          if(endpoint.endpointClass==='personalCompanion'&&!personal)return 'denied';
          return personal?'private':'generic';
        }catch{return 'denied';}
      };
      if(policy()==='denied'||(body.dismiss!==undefined&&policy()!=='private'))return json(response,403,{code:'display_unavailable'});
      const display = await this.reminderDisplays.poll(this.database,binding,policy,{
        phone:phone(),holder:actor.sessionId+'/'+(body.clientId??'legacy'),
        shown:body.shown as string|undefined,dismiss:body.dismiss as string|undefined
      },this.reminderHost);
      // A superseded poll is not an authoritative empty snapshot.
      if(display.leaseMs===0)return json(response,409,{code:'display_changed'});
      if(policy()==='denied'||display.cards.some(card=>card.disclosure!==policy()))return json(response,403,{code:'display_unavailable'});
      return json(response,200,display);
    }
    if(/^\/api\/runtime\/v1\/assistants\/[^/]+\/research(?:\/(?:[a-f0-9]{64}|exclusions))?$/.test(path))return this.handleResearchWiki(request,response);
    if(/^\/api\/runtime\/v1\/assistants\/[^/]+\/acknowledgments(?:\/(?:audio|visemes)\/[a-f0-9]{64})?$/.test(path))return this.handleAcknowledgmentPlayback(request,response);
    if (request.method === "POST" && path === "/api/runtime/v1/messages/progress") {
      const local=this.localAuth,original=this.requestContext(request,false) as LocalContext|undefined;
      if(!original||!local)throw new AuthenticationError();
      const bound=local.bindContext(original,request.headers['x-lifestream-user-context']);
      local.csrf(bound,String(request.headers['x-lifestream-csrf']??''),false);
      const data=asObject(await readBody(request));
      local.assertCurrent(bound,false);
      if(!data||!bound.contextRef||this.localAuth!==local||!this.textProgress.report({
       actorId:bound.principalId,sessionId:bound.sessionId,contextRef:bound.contextRef},data))
       return json(response,200,{accepted:false});
      return json(response,200,{accepted:true});
    }
    if (request.method === "POST" && path === "/api/runtime/v1/messages") return this.handleRuntime(request, response);
    if (request.method === "POST" && path === "/api/runtime/v1/tts/playback") {
      const context=this.requestContext(request,false);if(!context)throw new AuthenticationError();
      // Acknowledging an existing playback lease is bound to its account and session.
      if(this.localAuth)this.localAuth.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''),false);
      const body=await readBody(request),current=this.requestContext(request,false);
      if(!current||current.sessionId!==context.sessionId||current.principalId!==context.principalId)throw new AuthenticationError();
      if(!this.previewPlayback.acknowledge(current,body))return json(response,409,{code:'preview_playback_conflict',message:'This report does not match current preview playback.'});
      return json(response,200,{accepted:true,physicalPlaybackConfirmed:false});
    }
    if (request.method === "POST" && path === "/api/runtime/v1/voice-reference-preview") return this.handleVoiceReferencePreview(request,response);
    if (request.method === "POST" && path === "/api/runtime/v1/tts") return this.handleTts(request, response);
    if (request.method === "POST" && path === "/api/runtime/v1/stt") return this.handleStt(request, response);
    return this.handle(request, response);
  }
  private acknowledgmentService: AcknowledgmentCatalogService|undefined;
  private get acknowledgments(){
    return this.acknowledgmentService??=new AcknowledgmentCatalogService(this.database,this.config.storage.artifactDirectory,{
      voice:id=>acknowledgmentVoice(this.savedVoices,id,savedVoiceConfiguration(this.config)),
      priority:()=>this.state==="ready"&&!this.restoreQuarantine&&!this.profileSwitching?this.providers.acknowledgmentPriorityBounds():undefined,
      alignment:()=>this.acknowledgmentAlignment?.(),requiresSync:()=>this.acknowledgmentRequiresSync?.()??false,
      run:work=>this.runBoundedWork(this.admin.discovery.runBackground(work)),
      propose:(voice,signal)=>{if(!this.providers.inference)throw new Error('Inference unavailable.');return proposeAcknowledgments(this.providers.inference,voice,signal);},
      synthesize:(text,voice,signal)=>{if(!this.providers.tts)throw new Error('Speech provider unavailable.');return synthesizeAcknowledgment(this.providers.tts,text,voice,signal);}
    });
  }
  private async handleResearchWiki(request:IncomingMessage,response:ServerResponse){
    const auth=this.localAuth,config=this.groundedResearchConfig,initial=this.requestContext(request,false) as LocalContext|undefined;
    if(!auth||!initial)throw new AuthenticationError();
    if(!this.researchSchemaPlan||!config||this.restoreQuarantine||this.state!=='ready')return json(response,404,{code:'research_unavailable'});
    const context=auth.bindContext(initial,request.headers['x-lifestream-user-context']),parts=requestPath(request).split('/').filter(Boolean),assistantId=parts[4]!;
    const uri=new URL(request.url??'/',this.localOrigin),relationshipId=uri.searchParams.get('relationshipId')??undefined,q=uri.searchParams.get('q')??undefined,historicalRaw=uri.searchParams.get('historicalAt')??undefined;
    const historicalAt=historicalRaw===undefined?undefined:parseResearchHistoricalAt(historicalRaw);
    if(!validUuid(assistantId)||relationshipId&&!validUuid(relationshipId)||q&&Buffer.byteLength(q)>128||[...uri.searchParams.keys()].some(key=>!['relationshipId','q',...(request.method==='GET'?['historicalAt']:[])].includes(key)||uri.searchParams.getAll(key).length!==1)||historicalRaw!==undefined&&historicalAt===undefined)throw new AuthenticationError(422,'research_invalid_request');
    auth.assertCurrent(context,false);
    if(auth.effectiveUser(context)!==context.principalId||!this.runtimeAuthorized(request,assistantId)||!this.audiencePermits(context))throw new AuthenticationError(403,'research_scope_unavailable');
    const binding={assistantId,principalId:context.principalId,sessionId:context.sessionId,...(relationshipId?{relationshipId}:{})};
    if(request.method==='GET'&&parts[6]!=='exclusions')return json(response,200,{schemaVersion:'1.0.0',selection:{status:historicalAt===undefined?'current':'historical',historicalAt:historicalAt??null},topics:this.admin.researchWiki(binding,config,parts[6],q,historicalAt)});
    if(request.method==='POST'&&parts[6]==='exclusions'){
      if(!auth.canAdminister(context,assistantId))throw new AuthenticationError(403,'research_scope_unavailable');
      auth.csrf(context,String(request.headers['x-lifestream-csrf']??''));
      const body=asObject(await readBody(request));
      if(!body||Object.keys(body).some(k=>!['kind','id','idempotencyKey'].includes(k))||!['topic','source','claim'].includes(String(body.kind))||typeof body.id!=='string'||(!(body.id.length===64&&/^[a-f0-9]{64}$/.test(body.id))&&!(body.kind==='claim'&&body.id.length===75&&/^derived-v1-[a-f0-9]{64}$/.test(body.id)))||!validUuid(body.idempotencyKey))throw new AuthenticationError(422,'research_invalid_exclusion');
      auth.assertCurrent(context,false);if(!this.runtimeAuthorized(request,assistantId)||!this.audiencePermits(context))throw new AuthenticationError(403,'research_scope_unavailable');
      const result=this.admin.excludeResearch(binding,{kind:body.kind as 'topic'|'source'|'claim',id:body.id,idempotencyKey:body.idempotencyKey as string});
      this.invalidateRuntimeInputs();return json(response,result==='applied'?200:result==='pending'?202:409,{outcome:result});
    }
    return json(response,405,{code:'research_method_not_allowed'});
  }
  private async handleAcknowledgmentPlayback(request:IncomingMessage,response:ServerResponse):Promise<void>{
    const auth=this.localAuth,initial=this.requestContext(request,false) as LocalContext|undefined;
    if(!auth||!initial)throw new AuthenticationError();
    if(request.method!=='GET'||request.url?.includes('?'))throw new AuthenticationError(422,'invalid_acknowledgment_playback_request');
    const parts=requestPath(request).split('/').filter(Boolean),assistantId=parts[4]!;
    if(!validUuid(assistantId))throw new AuthenticationError(404,'acknowledgment_playback_unavailable');
    const context=auth.bindContext(initial,request.headers['x-lifestream-user-context']);
    const database=this.database,service=this.acknowledgments,selected=readSessionEndpoint(database,context.sessionId);
    const endpoint=selected.endpoint;
    if(!endpoint||!endpoint.outputModalities.includes('audio')||endpoint.privacyClass!=='personal')throw new AuthenticationError(403,'acknowledgment_playback_scope_unavailable');
    const audienceRevision=this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision;
    const current=()=>{
      if(this.localAuth!==auth||this.database!==database||this.state!=='ready'||this.restoreQuarantine||this.sessionEnded(context.sessionId))throw new AuthenticationError(403,'acknowledgment_playback_scope_unavailable');
      const fresh=this.requestContext(request,false) as LocalContext|undefined;
      if(!fresh||fresh.sessionId!==context.sessionId||fresh.principalId!==context.principalId)throw new AuthenticationError();
      auth.assertCurrent(context,false);
      const live=readSessionEndpoint(database,context.sessionId);
      if(auth.effectiveUser(context)!==context.principalId||!this.runtimeAuthorized(request,assistantId)||!this.audiencePermits(context)||live.revision!==selected.revision||live.endpoint?.endpointId!==endpoint.endpointId||live.endpoint.configurationRevision!==endpoint.configurationRevision||this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision!==audienceRevision)throw new AuthenticationError(403,'acknowledgment_playback_scope_unavailable');
    };
    current();
    if(parts.length===6){
      const configuration=this.config,providers=this.providers;
      const currentManifest=()=>{
        current();
        if(this.config!==configuration||this.providers!==providers||this.profileSwitching||response.destroyed)
          throw new AuthenticationError(403,'acknowledgment_playback_scope_unavailable');
      };
      try{
        const manifest=await service.playbackManifest(assistantId,currentManifest);
        currentManifest();
        const eligible=service.eligible(assistantId);
        if(!manifest||eligible?.revision!==manifest.revision||eligible.binding!==manifest.binding)
          return json(response,404,{code:'acknowledgment_playback_unavailable'});
        const timing={clock:'server-performance-now/1',timeOriginMs:performance.timeOrigin,monotonicMs:performance.now()};
        return json(response,200,{...manifest,timing});
      }catch(error){
        if(error instanceof AcknowledgmentPlaybackConflict)return json(response,409,{code:'acknowledgment_catalog_changed'});
        throw error;
      }
    }
    const kind=parts[6]==='audio'?'audio':'visemes',bytes=await service.playbackArtifact(assistantId,kind,parts[7]!,current);
    if(!bytes)return json(response,404,{code:'acknowledgment_artifact_unavailable'});
    current();response.writeHead(200,{'content-type':kind==='audio'?'application/octet-stream':'application/json','cache-control':'no-store','content-length':bytes.length});response.end(bytes);
  }
  private async handleAcknowledgments(request:IncomingMessage,response:ServerResponse):Promise<void>{
    if(!this.localAuth)throw new AuthenticationError();const context=this.requestContext(request,true) as LocalContext|undefined;if(!context)throw new AuthenticationError();
    const parts=requestPath(request).split('/').filter(Boolean),assistantId=parts[4]!,method=request.method??'GET';
    const current=()=>{this.localAuth!.assertCurrent(context);if(!this.localAuth!.canAdminister(context,assistantId)||!this.audiencePermits(context))throw new AuthenticationError(403,'acknowledgment_scope_unavailable');};current();
    if(request.url?.includes('?'))throw new AuthenticationError(422,'invalid_acknowledgment_query');
    const service=this.acknowledgments;
    let committed=false;
    try{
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
        committed=true;
        this.invalidateRuntimeInputs();
      }
      const manifest=await service.manifest(assistantId);current();json(response,200,manifest);
    }catch(error){if(error instanceof AuthenticationError)throw error;json(response,422,{code:'acknowledgment_rejected',message:error instanceof Error?error.message:'Acknowledgment request failed.'});}
    finally{if(committed)void service.maintain(assistantId);}
  }
  private get savedVoices(){return new SavedVoiceAdministration(this.database);}
  private get voiceReferences(){return new VoiceReferenceLibrary(this.database);}
  private async handleVoiceReferences(request:IncomingMessage,response:ServerResponse):Promise<void>{
    const context=this.requestContext(request,true) as LocalContext|undefined,assistantId=requestPath(request).split('/')[5]!;
    if(!this.localAuth||!context)throw new AuthenticationError();
    if(request.method!=='GET'||request.url?.includes('?'))throw new AuthenticationError(405,'reference_method_unavailable');
    if(this.localAuth.effectiveUser(context)!==context.principalId||!this.localAuth.canAdminister(context,assistantId)||!this.audiencePermits(context)||!this.runtimeAuthorized(request,assistantId))throw new AuthenticationError(403,'reference_scope_unavailable');
    return json(response,200,{scope:'assistant-voice-references',references:this.voiceReferences.list({principalId:context.principalId,assistantId})});
  }
  private async handleVoiceReferencePreview(request:IncomingMessage,response:ServerResponse):Promise<void>{
    if(!this.localAuth||this.health.status!=='ready')throw new AuthenticationError();
    const actor=this.requestContext(request,true) as LocalContext|undefined;if(!actor)throw new AuthenticationError();
    const context=this.localAuth.bindContext(actor,request.headers['x-lifestream-user-context']);
    if(this.localAuth.effectiveUser(context)!==context.principalId)throw new AuthenticationError(403,'reference_scope_unavailable');
    this.localAuth.csrf(context,String(request.headers['x-lifestream-csrf']??''));const body=asObject(await readBody(request));
    if(!body||Object.keys(body).sort().join(',')!=='assistantId,referenceId'||typeof body.assistantId!=='string'||typeof body.referenceId!=='string')return json(response,422,{code:'invalid_reference_preview'});
    const assistantId=body.assistantId,selection=this.voiceReferences.select({principalId:context.principalId,assistantId},body.referenceId);
    if(!selection||!this.localAuth.canAdminister(context,assistantId)||!this.audiencePermits(context)||!this.runtimeAuthorized(request,assistantId))return json(response,403,{code:'reference_scope_unavailable'});
    const revision=this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision,endpoint=JSON.stringify(readSessionEndpoint(this.database,context.sessionId));
    const current=()=>{try{this.localAuth!.assertCurrent(context);return selection.current()&&this.localAuth!.canAdminister(context,assistantId)&&this.runtimeAuthorized(request,assistantId)&&this.audiencePermits(context)&&this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision===revision&&JSON.stringify(readSessionEndpoint(this.database,context.sessionId))===endpoint;}catch{return false;}},deadlineAt=new Date(Date.now()+180000).toISOString();
    let lease:ReturnType<LifestreamServer['audioLease']>;try{lease=this.audioLease(request,context.sessionId,readSessionEndpoint(this.database,context.sessionId).endpoint?.endpointId??randomUUID(),deadlineAt,current);}catch{return json(response,409,{code:'audio_output_owned'});}
    const interactionId=randomUUID(),segmentId=randomUUID(),controller=new AbortController();let playback:ReturnType<PreviewPlayback['begin']>;
    const fence={sessionId:context.sessionId,current:()=>lease.current(),abort:()=>playback.interrupt()};
    try{playback=this.previewPlayback.begin(interactionId,context,deadlineAt,()=>controller.abort(),()=>{lease.release();this.runtimeFences.delete(fence);});}catch{lease.release();return json(response,503,{code:'preview_playback_capacity'});}
    this.runtimeFences.add(fence);const timer=setTimeout(()=>controller.abort(),180000);response.writeHead(200,{'content-type':'application/x-ndjson; charset=utf-8','cache-control':'no-store','x-lifestream-playback-trace':interactionId,'x-lifestream-playback-expires':deadlineAt});response.flushHeaders();response.once('close',()=>{if(!response.writableEnded)playback.interrupt();});
    let samples=0,frames=0;const pcm=Buffer.from(selection.reference.dataBase64,'base64'),pacer=new PcmPacer();
    try{
      for(let offset=0;offset<pcm.length;offset+=9600){if(controller.signal.aborted||!lease.current()||response.destroyed)throw Error('Reference preview unavailable');const bytes=pcm.subarray(offset,Math.min(offset+9600,pcm.length)),count=bytes.length/2;await pacer.admit(count,16000,controller.signal);if(controller.signal.aborted||!lease.current()||response.destroyed)throw Error('Reference preview unavailable');playback.emittedOutput(count);const event={kind:'data',frame:{sequence:frames,sampleOffset:samples,sampleCount:count,format:{encoding:'pcm_s16le',sampleRateHz:16000,channels:1},dataBase64:bytes.toString('base64')}};frames++;samples+=count;if(!response.write(JSON.stringify(event)+'\n'))await once(response,'drain',{signal:controller.signal});}
      playback.synthesized();if(!response.destroyed)response.write(JSON.stringify({kind:'terminal',outcome:'succeeded',outputSamples:samples,frameCount:frames})+'\n');
    }catch{playback.interrupt();if(!response.destroyed)response.write(JSON.stringify({kind:'terminal',outcome:'failed',outputSamples:0,frameCount:0})+'\n');}
    finally{clearTimeout(timer);playback.producerSettled();if(!response.destroyed)response.end();}
  }
  private resolveSavedVoice(assistantId:string|undefined){
    const registry=this.providers,revision=savedVoicePreviewConfiguration(this.config);
    const voice=this.savedVoices.resolve(assistantId,savedVoiceConfiguration(this.config));
    return {...voice,current:()=>registry===this.providers&&revision===savedVoicePreviewConfiguration(this.config)&&voice.current()};
  }
  private autonomyCurrent(scope:AutonomyScope):boolean {
    try{return !this.restoreQuarantine&&!this.profileSwitching&&!['draining','stopped'].includes(this.state)&&!!this.localAuth?.accountDisplay(scope.principalId)&&this.admin.conversationRelationshipId(scope.assistantId,scope.relationshipId,scope.principalId)===scope.relationshipId&&this.personalContextAllowed(scope.assistantId,scope.principalId);}catch{return false;}
  }
  private autonomyEvidenceCurrent(scope:AutonomyScope,ref:AutonomyEvidenceReference):boolean {
    if(!this.autonomyCurrent(scope))return false;if(ref.kind==='telemetry'||ref.kind==='capability')return true;
    return retainedExperienceSources(this.memories,scope,content=>this.admin.automaticMemoryAllowed(scope.assistantId,scope.relationshipId,scope.principalId,content)).some(source=>source.id===ref.id&&String(source.revision)===ref.revision&&createHash('sha256').update(source.content.slice(0,800)).digest('hex')===ref.digest);
  }
  private async handleAutonomy(request:IncomingMessage,response:ServerResponse,path:string,method:string):Promise<void>{
    const auth=this.localAuth,context=this.requestContext(request,true) as LocalContext|undefined;
    if(!context||!auth)throw new AuthenticationError();
    const parts=path.split('/'),scope={assistantId:parts[5]!,relationshipId:parts[7]!,principalId:context.principalId};
    const allowed=()=>{try{auth.assertCurrent(context);return auth.effectiveUser(context)===context.principalId&&auth.canAdminister(context,scope.assistantId)&&this.autonomyCurrent(scope)&&this.audiencePermits(context);}catch{return false;}};
    if(!allowed())throw new AuthenticationError(403,'autonomy_scope_unavailable');
    if(request.url?.includes('?'))throw new AuthenticationError(422,'autonomy_invalid_query');
    if(method!=='GET'&&method!=='POST')throw new AuthenticationError(405,'autonomy_method_not_allowed');
    if(method==='POST')auth.csrf(context,String(request.headers['x-lifestream-csrf']??''));
    try{
      const host={scope,actor:context.principalId,current:allowed,service:new AutonomyService(this.database,()=>allowed(),(scope,ref)=>this.autonomyEvidenceCurrent(scope,ref)),workshop:null};
      const result=method==='POST'?await administerAutonomy(host,await readBody(request)):await inspectAutonomy(host);
      if(!allowed())throw Error('autonomy_scope_unavailable');return json(response,200,result);
    }catch(error){const code=error instanceof Error&&/^autonomy_[a-z_]+$/.test(error.message)?error.message:'autonomy_operation_unavailable';return json(response,409,{code,message:'The retained improvement review is unavailable or its scope changed.'});}
  }
  private async handleSavedVoices(request:IncomingMessage,response:ServerResponse):Promise<void>{
    const path=requestPath(request),method=request.method??'GET',assistantId=path.split('/')[5]!;
    const context=this.requestContext(request,true) as LocalContext|undefined;
    if(!context||!this.localAuth)throw new AuthenticationError();
    if(!this.localAuth.canAdminister(context,assistantId)||!this.audiencePermits(context))throw new AuthenticationError(403,'voice_scope_unavailable');
    if(request.url?.includes('?'))throw new AuthenticationError(422,'invalid_voice_query');
    if(!['GET','POST'].includes(method)||method==='GET'&&!path.endsWith('/voices'))throw new AuthenticationError(405,'voice_method_not_allowed');
    if(method==='POST')this.localAuth.csrf(context,String(request.headers['x-lifestream-csrf']??''));
    const auth=this.localAuth,db=this.database,providers=this.providers,provider=providers.tts;
    const binding=savedVoiceConfiguration(this.config),previewBinding=savedVoicePreviewConfiguration(this.config);
    const audience=this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision;
    const cancel=new AbortController(),closed=()=>{if(!response.writableEnded)cancel.abort();};
    response.once('close',closed);
    try{
      const body=method==='GET'?{}:asObject(await readBody(request));
      if(!body)throw new AuthenticationError(422,'invalid_voice_request');
      const assertCurrent=()=>{
        if(response.destroyed||this.localAuth!==auth||db!==this.database||providers!==this.providers||
           providers.tts!==provider||previewBinding!==savedVoicePreviewConfiguration(this.config))
          throw new SavedVoiceError('The selected provider or operation changed.',409);
        auth.assertCurrent(context);
        if(!auth.canAdminister(context,assistantId)||!this.audiencePermits(context)||
          audience!==this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision)
          throw new AuthenticationError(403,'voice_scope_changed');
      };
      assertCurrent();
      const action=method==='GET'?'inspect':path.endsWith('/remove')?'remove':path.endsWith('/rollback')?'rollback':
        path.endsWith('/activate')?'activate':'save';
      const reply=await savedVoiceRequest({assistantId,principalId:context.principalId,sessionId:context.sessionId,binding,
        previewBinding,admin:this.savedVoices,library:this.voiceReferences,provider,assertCurrent,signal:cancel.signal,
        canReadReference:auth.effectiveUser(context)===context.principalId,
        changed:activated=>{this.invalidateRuntimeInputs();if(activated)void this.acknowledgments.maintain(assistantId);}
      },action,body);
      if(!response.destroyed)return json(response,reply.status,reply.data);
    }catch(error){
      if(cancel.signal.aborted||response.destroyed)return;
      if(error instanceof AuthenticationError)throw error;
      return json(response,error instanceof SavedVoiceError?error.status:422,{code:'saved_voice_rejected',
       message:error instanceof SavedVoiceError?error.message:'Check the current candidate and its supported controls.'});
    }finally{response.removeListener('close',closed);}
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
    this.telegram=new TelegramChannelRuntime({database:this.database,api,botId:configuration.botId,enabled:()=>!this.restoreQuarantine&&configuration.enabled()&&['ready','degraded'].includes(this.state),stop:binding=>this.retireTelegramDialogue(binding),control:(binding,message)=>this.telegramPrivacyControl(binding,message),conversation:telegramConversation({provider:()=>this.providers.providers.inference?.status==='healthy'?this.providers.inference:undefined,prepare:(binding,message)=>this.prepareTelegramConversation(binding,message.text)})});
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
  private retireTelegramDialogue(binding:TelegramBinding){
    const session=this.telegramSession(binding);
    this.conversationHistory.retireSession(session.sessionId);
    this.telegramAudience?.declare({principalId:binding.principalId,sessionId:session.sessionId,endpointId:session.endpointId},'clear');
  }
  private telegramPrivacyControl(binding:TelegramBinding,message:TelegramMessage){
    return telegramControl(binding,message,()=>{
      const {principalId,assistantId}=binding;
      const session=this.telegramSession(binding),identity={principalId,sessionId:session.sessionId,endpointId:session.endpointId};
      const pairs=new TelegramPairingRepository(this.database);
      let revision=session.revision;
      return {
        current:()=>{
          if (!this.telegram?.ready || !pairs.current(binding) || this.sessionEnded(session.sessionId)) return false;
          const live=readSessionEndpoint(this.database,session.sessionId);
          return live.endpoint?.endpointId===session.endpointId && live.revision===revision;
        },
        selectPrivate:()=>{
          if(readSessionEndpoint(this.database,session.sessionId).endpoint?.privacyClass==='personal')return;
          // Changing the disclosure revision invalidates a previous alert review.
          const revised=reviseSessionEndpoint(this.database,session.sessionId,{
            expectedRevision:revision,mode:'text',audienceScope:'authenticatedSession',bindingKey:binding.subscriptionId
          },false,principalId);
          const endpoint=revised.endpoint!;
          endpoint.endpointClass='personalCompanion';
          endpoint.presenceCapabilities=['notifications'];
          endpoint.handoffSupport='none';
          this.database.connection.prepare('UPDATE interaction_endpoints SET endpoint_class=?,profile_json=? WHERE endpoint_id=?')
            .run(endpoint.endpointClass,JSON.stringify(endpoint),endpoint.endpointId);
          revision=revised.revision;
        },
        audience:(mode,seconds)=>mode==='inspect'?this.telegramAudience!.snapshot(identity):
          this.telegramAudience!.declare(identity,mode==='private'?'solo':'shared',seconds),
        memory:()=>{
          const relationshipId=this.admin.conversationRelationshipId(assistantId,undefined,principalId);
          if(!relationshipId)return 'noRelationship';
          if(!this.personalContextAllowed(assistantId,principalId))return 'noPermission';
          return this.automaticMemory.policy({assistantId,principalId,relationshipId}).enabled?'eligible':'collectionOff';
        },
      };
    });
  }
  private prepareTelegramConversation(binding:TelegramBinding,userInput:string):{sessionId:string;input:HostRuntimeInput}|undefined{
    const pairs=new TelegramPairingRepository(this.database);if(!this.telegram?.ready||!binding.conversationsEnabled||!pairs.current(binding))return;
    this.automaticMemory.preempt();this.experiential?.foreground();
    const {sessionId}=this.telegramSession(binding),endpoint=readSessionEndpoint(this.database,sessionId),session=this.database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=? AND status='active'").get(sessionId) as {conversation_id:string}|undefined;if(!session||!endpoint.endpoint)return;
    const identity={principalId:binding.principalId,sessionId,endpointId:endpoint.endpoint.endpointId},audience=()=>this.telegramAudience!.snapshot(identity),relationshipId=this.admin.conversationRelationshipId(binding.assistantId,undefined,binding.principalId);
    // A paired destination never acquires another subject's data or administrative
    // privileges. Reuse only independently permitted, principal-owned context.
    const permitted=()=>!!relationshipId&&this.personalContextAllowed(binding.assistantId,binding.principalId);
    const collection=()=>relationshipId?this.automaticMemory.policy({assistantId:binding.assistantId,principalId:binding.principalId,relationshipId}):undefined;
    const boundary=()=>JSON.stringify([readSessionEndpoint(this.database,sessionId),audience().revision,permitted(),collection()?.revision,new ChannelPersonalContextRepository(this.database).inspect(binding.assistantId,binding.principalId).revision,this.admin.contextBoundary(binding.assistantId,relationshipId??undefined,binding.principalId),this.admin.getActivePersona(binding.assistantId,binding.principalId,true)?.sourceRevision]);
    const privateAllowed=endpoint.endpoint.privacyClass==='personal'&&audience().privateAllowed&&permitted();
    const experienceScope:ExperienceScope|undefined=privateAllowed&&relationshipId?{assistantId:binding.assistantId,principalId:binding.principalId,relationshipId}:undefined;
    const learning=experienceScope?this.experience.select(experienceScope,userInput,true):undefined;
    const fingerprint=boundary();
    const profileProjection=privateAllowed?this.admin.getActivePersona(binding.assistantId,binding.principalId,true):undefined;
    const memoryAllowed=privateAllowed&&collection()?.enabled===true;
    const preparedRelationshipContext=memoryAllowed?this.admin.getPreparedRelationshipContext(binding.assistantId,relationshipId!,binding.principalId,{userInput,audienceScope:'authenticatedSession',inferenceSessionId:sessionId}):undefined;
    const current=()=>!!this.telegram?.ready&&pairs.current(binding)&&!this.sessionEnded(sessionId)&&fingerprint===boundary()&&(!experienceScope||learning?.boundary===this.experience.boundary(experienceScope))&&(!preparedRelationshipContext||Date.parse(preparedRelationshipContext.freshUntil)>Date.now());
    const dialogue=this.conversationHistory.bind({principalId:binding.principalId,assistantId:binding.assistantId,sessionId,conversationId:session.conversation_id,relationshipId},current,Date.now()+1_800_000);
    const conversation:ConversationPort={read:dialogue.read,remember:turn=>{dialogue.remember(turn);if(turn.role==='user'&&relationshipId&&memoryAllowed&&current())try{this.automaticMemory.enqueue({principalId:binding.principalId,assistantId:binding.assistantId,relationshipId},turn.interactionId,turn.text,'authenticatedTypedOwner');}catch{/* Queue status remains inspectable; memory failure cannot resend a reply. */}}};
    return {sessionId,input:{assistantId:binding.assistantId,endpointId:endpoint.endpoint.endpointId,conversation,isCurrent:current,
      ...(learning?.item?{experienceSelection:{id:learning.item.id,topic:learning.item.topic,statement:learning.item.statement,nextStep:learning.item.nextStep}}:{}),
      ...(experienceScope?{onCompleted:(interactionId:string)=>{if(!current())return;this.experience.completed(experienceScope,interactionId);if(learning?.item&&learning.id)this.experience.observe(experienceScope,learning.id);}}:{}),
      onInferenceRequest:request=>{if(!privateAllowed||!current())return;const memory=request.sections.find(section=>section.kind==='preparedMemory')?.content??'';this.admin.noteDiscoveryRequest(binding.assistantId,relationshipId??undefined,binding.principalId,sessionId,(preparedRelationshipContext?.sourceRevisions??[]).filter(id=>id.startsWith('discovery-candidate:')&&memory.includes(id)));},...(profileProjection?{profileProjection}:{}),...(preparedRelationshipContext?{preparedRelationshipContext}:{}),runtimeSelfContext:{sourceRevision:'telegram:'+binding.revision+':'+audience().revision,asOf:new Date().toISOString(),runtimeStatus:this.state,inputModalities:{text:'active',microphone:'unavailable',visual:'notConfigured'},outputModalities:{text:'active',speechGeneration:'unavailable',speechDelivery:'unavailable',presentation:'notConfigured'},endpointScope:'sessionEndpoint',audienceScope:privateAllowed?'authenticatedSession':'unknown',permissionState:'authenticatedSession',limitations:[audience().privateAllowed?'Remote audience is manually declared, expires after five minutes and is not sensor verified.':'Verified chat identity does not establish physical audience; personal context is withheld.',...(privateAllowed?[]:['An independently permitted relationship belonging to this subscriber is required for personal context.']),'This text channel grants no administration, evidence access or tool execution.']}}};
  }
  private personalContextAllowed(assistantId:string,principalId:string):boolean{
    if(!this.database.readGet('SELECT 1 FROM local_accounts WHERE principal_id=? AND disabled=0',principalId))return false;
    return !!this.database.readGet('SELECT 1 FROM local_assistant_permissions WHERE principal_id=? AND assistant_id=? AND administer=1',principalId,assistantId)||new ChannelPersonalContextRepository(this.database).allowed(assistantId,principalId);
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
    if(!assistantId||[...params.keys()].some(k=>k!=='assistantId'&&(!events||k!=='transport'))||params.getAll('assistantId').length!==1||!['GET','POST'].includes(method)||events&&method!=='GET')throw new AuthenticationError(422,'urgent_request_invalid');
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
      return {scope:{...scope,endpointId:current?.endpointId??''},sessionId:this.sessionEnded(context.sessionId)?null:context.sessionId,sessionRevision:selected.revision,audienceRevision:this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision??0,authorizationRevision:epoch?.epoch??0,authorized,privateAudience:current?.privacyClass==='personal'&&this.audiencePermits(context),attentionSuitable:current?.health==='healthy',quiet:this.initiativeHost.quietForSession(context.sessionId),outputReady:!!current&&(settings.modality==='text'?current.outputModalities.includes('text'):current.outputModalities.includes('audio')&&!!target?.outputConnected&&this.providers.providers.tts?.status==='healthy')};
    };
    if(events){
      this.localAuth.assertCurrent(context,false);
      if(!admitAuthorityStream(response,params,true))return;
      if(this.awayDestinations.some(d=>d.scope.endpointId===scope.endpointId&&d.scope.principalId===scope.principalId&&d.scope.assistantId===scope.assistantId))throw new AuthenticationError(409,'urgent_destination_is_unattended');
      if(!this.urgentAttention.configured)throw new AuthenticationError(503,'urgent_sources_not_configured');
      const revision=facts().audienceRevision;
      let opened=false;
      const send=(event:string,payload:Record<string,unknown>)=>{if(response.destroyed||response.writableEnded)return false;if(!opened){response.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store','x-accel-buffering':'no'});opened=true;}return response.write(`event: ${event}\ndata: ${JSON.stringify({...payload,transportOwner:{principalId:context.principalId,authenticatedSessionId:context.sessionId,endpointId:endpoint.endpointId}})}\n\n`);};
      try{
        const stop=this.urgentAttention.subscribe({scope,identity:{assistantRef:assistantId,endpointRef:endpoint.endpointId,participantRefs:[context.principalId],audienceRef:`lifestream.private:${context.sessionId}:${revision}`},facts,send,end:()=>response.end(),interrupt:async(signal,current)=>{
          if(!current())throw Error('Urgent output scope changed');
          this.initiativeHost.interruptSession(context.sessionId,'criticalCondition');
          for(const fence of this.runtimeFences)if(fence.sessionId===context.sessionId)fence.abort();
          const targets=[...this.audioSessions].filter(audio=>audio.belongsTo(context.sessionId)&&audio.outputConnected);
          for(const target of targets)await target.interruptOutput(signal,current);
          if(!current()||!this.audioLeaseAvailable(context.sessionId))throw Error('Prior audio owner has not settled');
        },speak:async input=>{const target=this.initiativeAudio(context.sessionId);if(!target)throw Error('Speech destination is unavailable');const release=this.admin.discovery.foregroundStarted(),capacity=this.reserveForSpeech();try{return await target.speakOutputOnly(input);}finally{capacity();release();}}});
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
  private currentInitiativeDestination():Parameters<InitiativeHost['receiveQualified']>[1]|null{
    const port=this.initiativeDestination,host=this.dailyPresence?.host,auth=this.localAuth;
    if(!port||!host||!auth)return null;
    const fields=['assistantId','relationshipId','sessionId','endpointId','sessionRevision'] as const;
    try{
      const signal=port.signal;
      const raw=port.select();if(!raw||Object.keys(raw).sort().join('|')!==[...fields].sort().join('|'))return null;
      const selected=structuredClone(raw);
      if(![selected.assistantId,selected.relationshipId,selected.sessionId,selected.endpointId].every(validUuid)||!Number.isSafeInteger(selected.sessionRevision)||selected.sessionRevision<1)return null;
      const context=auth.hostSessionContext(selected.sessionId),database=this.database,admin=this.admin,providers=this.providers;
      const sameSelection=(value:InitiativeDestinationSelection|null)=>{if(!value)return false;const descriptors=Object.getOwnPropertyDescriptors(value);return Object.keys(descriptors).sort().join('|')===[...fields].sort().join('|')&&fields.every(field=>descriptors[field]&&'value' in descriptors[field]!&&descriptors[field]!.value===selected[field]);};
      const authorized=()=>{try{
        const next=port.select();
        if(port.signal.aborted||this.initiativeDestination!==port||this.dailyPresence?.host!==host||this.database!==database||this.admin!==admin||this.providers!==providers||this.state!=='ready'||this.profileSwitching||this.restoreQuarantine||!sameSelection(next)||port.current(structuredClone(selected))!==true)return false;
        // Trusted callbacks may synchronously withdraw or replace the destination.
        // Read its data selection once after current(), then close the original
        // lifecycle/signal guard without invoking that callback recursively.
        const after=port.select();if(!sameSelection(after))return false;
        const signalProperty=Object.getOwnPropertyDescriptor(port,'signal');if(!signalProperty||!('value' in signalProperty)||signalProperty.value!==signal)return false;
        auth.assertCurrent(context);
        if(this.localAuth!==auth||auth.effectiveUser(context)!==context.principalId||!auth.canAdminister(context,selected.assistantId)||this.sessionEnded(selected.sessionId))return false;
        const actual=readSessionEndpoint(database,selected.sessionId);
        return actual.revision===selected.sessionRevision&&actual.endpoint?.endpointId===selected.endpointId&&!signal.aborted&&this.initiativeDestination===port&&this.dailyPresence?.host===host&&this.database===database&&this.admin===admin&&this.providers===providers&&this.state==='ready'&&!this.profileSwitching&&!this.restoreQuarantine;
      }catch{return false;}};
      if(!authorized()||!admin.initiativeOwner(selected.assistantId,selected.relationshipId,auth.effectiveUser(context)))return null;
      return {
        owner:()=>authorized()?admin.initiativeOwner(selected.assistantId,selected.relationshipId,auth.effectiveUser(context)):undefined,
        session:()=>{if(!authorized())return undefined;const endpoint=readSessionEndpoint(database,selected.sessionId),row=database.connection.prepare("SELECT conversation_id AS conversationId FROM sessions WHERE id=? AND status='active'").get(selected.sessionId) as {conversationId:string}|undefined;return endpoint.endpoint&&row?{sessionId:selected.sessionId,conversationId:row.conversationId,revision:endpoint.revision,endpoint:endpoint.endpoint}:undefined;},
        authorized,signal,
        prepare:()=>{if(!authorized())throw Error('Initiative destination is no longer current');return this.prepareRuntimeInput({assistantId:selected.assistantId,relationshipId:selected.relationshipId},context,'inactive','sessionEndpoint',authorized);},
        provider:providers.providers.inference?.status==='healthy'?providers.inference:undefined,
        emit:(prefix,suffix,custody)=>{if(!authorized()||custody&&!custody())throw Error('Initiative destination is no longer current');port.emit(prefix,()=>{if(!authorized()||custody&&!custody())throw Error('Initiative destination is no longer current');return suffix();});}
      };
    }catch{return null;}
  }

  private async handleInitiative(request:IncomingMessage,response:ServerResponse,path:string,context:LocalContext,body:Record<string,unknown>):Promise<void>{
    const inspected=this.applyProtected("POST",path,context,{schemaVersion:"1.0.0",operation:"inspect"});if(inspected.status>=400)return json(response,inspected.status,inspected.body);
    const parts=path.split("/").filter(Boolean),assistantId=parts[4]!,relationshipId=parts[6]!,controller=new AbortController();
    response.once("close",()=>{if(!response.writableEnded)controller.abort();});
    const authorized=()=>{try{this.localAuth!.assertCurrent(context);return this.localAuth!.canAdminister(context,assistantId)&&!["draining","stopped"].includes(this.state);}catch{return false;}};
    const target=this.initiativeAudio(context.sessionId);
    const speech=target?{identity:target,current:()=>this.initiativeAudio(context.sessionId)===target&&target.outputConnected,available:()=>target.outputAvailable&&this.audioLeaseAvailable(context.sessionId),speak:async(input:Parameters<AudioSession["speakOutputOnly"]>[0])=>{const release=this.admin.discovery.foregroundStarted(),capacity=this.reserveForSpeech();try{return await target.speakOutputOnly({...input,assistantId});}finally{capacity();release();}}}:undefined;
    const id=request.headers['x-lifestream-settings-operation'];
    const operation=id!==undefined&&['temporaryMode','dismiss'].includes(String(body.operation))?
      reserveSettingOperation({actor:context,database:this.database,auth:this.localAuth!,
        current:()=>authorized()&&this.audiencePermits(context)&&!this.restoreQuarantine},id,path):undefined;
    const result=await this.initiativeHost.handle(body,{...(speech?{speech}:{}),owner:()=>this.admin.initiativeOwner(assistantId,relationshipId,context.principalId),session:()=>{const endpoint=readSessionEndpoint(this.database,context.sessionId);const row=this.database.connection.prepare("SELECT conversation_id AS conversationId FROM sessions WHERE id=? AND status='active'").get(context.sessionId) as {conversationId:string}|undefined;return endpoint.endpoint&&row?{sessionId:context.sessionId,conversationId:row.conversationId,revision:endpoint.revision,endpoint:endpoint.endpoint}:undefined;},authorized,prepare:()=>this.prepareRuntimeInput({assistantId,relationshipId},context,"inactive","sessionEndpoint",authorized),provider:this.providers.providers.inference?.status==="healthy"?this.providers.inference:undefined,signal:controller.signal,emit:(prefix,suffix)=>{if(response.destroyed||!authorized())throw new Error("Output session closed");response.writeHead(200,{"content-type":"application/json; charset=utf-8","cache-control":"no-store"});response.write(prefix);try{response.end(suffix());}catch(error){response.destroy();throw error;}}});
    if(result)operation?.(result.status);
    if(result&&!response.headersSent&&!response.destroyed)json(response,result.status,result.body);
  }
  private applySetting(request:IncomingMessage,method:string,path:string,actor:LocalContext,body:Record<string,unknown>):AdminResult{
    const id=request.headers['x-lifestream-settings-operation'];
    const execute=()=>method==='GET'?this.applyProtected(method,path,actor,body):
      auditAdministration(this.localAuth!,actor,path,body,id,()=>this.applyProtected(method,path,actor,body));
    if(id===undefined)return execute();
    if(method==='GET'||request.url?.includes('?'))throw new AuthenticationError(422,'invalid_settings_operation');
    const auth=this.localAuth!,database=this.database;
    return observeSettingOperation({database,auth,actor,current:()=>database===this.database&&this.localAuth===auth&&
      !this.restoreQuarantine&&this.audiencePermits(actor)&&!request.aborted},id,path,execute);
  }
  private applyProtected(method: string, path: string, context: LocalContext, body: Record<string, unknown>): AdminResult {
    const auth = this.localAuth!; auth.assertCurrent(context);
    if(this.restoreQuarantine&&(path.startsWith('/api/authority/')||CanonicalCapabilityPreparation.matches(path)||CanonicalCapabilityDispatch.matches(path)))throw new AuthenticationError(423,'restored_authority_quarantined');
    if (path.startsWith("/api/authority/v1/")) {
      if (this.config.authority.provider === "pwce") return { status: 503, body: { code: "pwce_authority_unavailable", message: "PWCE action administration is unavailable; local grants cannot substitute." } };
      return this.securityAdmin!.handleLocal(method, path, context, body);
    }
    if(path.startsWith('/api/admin/v1/')&&this.personalDesktopPaused(context))throw new AuthenticationError(403,'private_administration_required');
    if (method === "GET" && path === "/api/admin/v1/capabilities") return { status: 200, body: { capabilities: administrationCapabilities(), grantsAuthority: false } };
    const effective=auth.effectiveUser(context);
    if(effective!==context.principalId&&(!auth.isSystemAdministrator(context)||!this.audiencePermits(context)||this.restoreQuarantine))
      throw new AuthenticationError(403,'private_administration_required');
    if (path === "/api/admin/v1/people/me" || /^\/api\/admin\/v1\/people\/me\/(?:activate|revoke|rollback|export)$/u.test(path)) return this.admin.handleUserProfile(method, path.split("/")[6], effective, body, id => auth.canAdminister(context, id), context.principalId);
    const parts = path.split("/").filter(Boolean), assistantId = parts[4];
    if (method === "GET" && path === "/api/admin/v1/assistants") { const rows = auth.isSystemAdministrator(context)?
      this.database.connection.prepare("SELECT DISTINCT assistant_id AS assistantId FROM assistant_profiles ORDER BY assistant_id").all() as Array<{assistantId:string}>:
      this.database.connection.prepare("SELECT DISTINCT a.assistant_id AS assistantId FROM assistant_profiles a JOIN local_assistant_permissions p ON p.assistant_id=a.assistant_id WHERE p.principal_id=? AND p.administer=1").all(context.principalId) as Array<{ assistantId: string }>; return { status: 200, body: { assistants: rows.map(row => ({ assistantId: row.assistantId, profiles: new AssistantProfileRepository(this.database).list(row.assistantId) })) } }; }
    if (method === "POST" && path === "/api/admin/v1/assistants") { if (!context.owner) throw new AuthenticationError(403, "assistant_creation_scope_required"); const result = this.admin.handle(method, path, context.principalId, body, false, this.runtimeSelfContext("inactive","none",context)); if (result.status < 400 && typeof result.body.assistantId === "string") auth.permitCreator(context, result.body.assistantId); return result; }
    if (!assistantId || !auth.canAdminister(context, assistantId)) throw new AuthenticationError(403, "assistant_scope_denied");
    if(method==='POST'&&parts.length===9&&parts[5]==='relationships'&&parts[7]==='discovery-review'&&parts[8]==='v1'&&path==='/'+parts.join('/')){
      if(!this.discoverySchemaPlan||!this.messageReactionSchemaPlan) return extensionError(404,'discovery_review_unavailable','Selected review unavailable.');
      const access=this.historyReadAccess(context),relationshipId=parts[6]!;
      const authorized=()=>access.ordinarySelf()&&access.current()&&access.authorize(assistantId)&&this.admin.messageReactionRelationshipId(assistantId,context.principalId)===relationshipId;
      if(!authorized())return extensionError(403,'discovery_review_unavailable','Current private relationship required.');
      const relationship=this.database.connection.prepare('SELECT payload_json FROM assistant_relationships WHERE relationship_id=? AND assistant_id=? AND user_id=?').get(relationshipId,assistantId,context.principalId);
      const deploymentId=relationship?JSON.parse(String(relationship.payload_json)).deploymentId:undefined;
      if(typeof deploymentId!=='string')return extensionError(403,'discovery_review_unavailable','Current deployment required.');
      try{return this.admin.reviewDiscoveryOwner({assistantId,relationshipId,userId:context.principalId,deploymentId},body,authorized,()=>access.repository.reviewReactionDependencies({...access.scope,assistantId,relationshipId,relationshipCurrent:authorized}));}catch{return extensionError(503,"discovery_review_unavailable","Current review evidence unavailable.");}
    }
    const memoryScope=parts.length>=6&&parts[0]==='api'&&parts[1]==='admin'&&parts[2]==='v1'&&parts[3]==='assistants'&&parts[5]==='memories'&&path==='/'+parts.join('/');
    const targetResource=memoryScope||parts[5]==='relationships';
    const subject=targetResource?effective:context.principalId;
    const result = this.admin.handle(method, path, subject, body, true, this.runtimeSelfContext("inactive","none",context),()=>{try{auth.assertCurrent(context);return (!targetResource||auth.effectiveUser(context)===subject)&&auth.canAdminister(context,assistantId)&&(subject===context.principalId||this.audiencePermits(context));}catch{return false;}},context.principalId);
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
  private async handleAuthentication(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const path = requestPath(request), method = request.method ?? "GET", auth = this.localAuth;
    if (method === "GET" && path === "/api/auth/v1/status") return json(response, 200, auth?.status() ?? { mode: this.config.authority.authentication, setupRequired: false });
    if (!auth) throw new AuthenticationError(503, "local_authentication_unavailable");
    if (path === '/api/auth/v1/appearance-sharing') {
      if (method !== 'GET' && method !== 'POST') throw new AuthenticationError(405,'method_not_allowed');
      if (new URL(request.url!,this.localOrigin).search || method === 'GET' &&
          (request.headers['transfer-encoding'] !== undefined || Number(request.headers['content-length'] ?? 0) !== 0))
        throw new AuthenticationError(422,'invalid_appearance_request');
      const actor = this.requestContext(request,true) as LocalContext | undefined;
      if (!actor) throw new AuthenticationError();
      const reference = request.headers['x-lifestream-user-context'];
      const owner = auth.bindContext(actor,reference,reference === undefined);
      const catalog = this.presentationPackages;
      const requireOwner = () => {
        if (auth !== this.localAuth || catalog !== this.presentationPackages || this.restoreQuarantine ||
            !owner.owner || !auth.isSystemAdministrator(owner) || auth.effectiveUser(owner) !== owner.principalId)
          throw new AuthenticationError(403,'appearance_owner_required');
        // The Users page also works before the owner has ever started a chat.
        // Only names and grants are managed here. Rendering and asset reads
        // continue to require the recipient's own private session.
        const view = this.audienceFor(owner)?.snapshot(this.audienceIdentity(owner));
        const administrationOnly = view?.classification === 'unknown' && view.basis === 'unavailable' &&
          view.personalSessionState === undefined && !this.personalAudienceSessions.has(this.personalAudienceKey(owner));
        if (!administrationOnly && !this.audiencePermits(owner)) throw new AuthenticationError(403,'private_appearance_required');
        if (method === 'POST') auth.csrf(owner,String(request.headers['x-lifestream-csrf'] ?? ''));
      };
      requireOwner();
      if (method === 'POST') {
        const change = asObject(await readCanonicalAuthorityBody(request));
        requireOwner();
        if (!change || Object.keys(change).sort().join(',') !== 'digest,expectedRevision,id,principalId,shared' ||
            typeof change.principalId !== 'string' || typeof change.id !== 'string' ||
            typeof change.digest !== 'string' || typeof change.shared !== 'boolean' || typeof change.expectedRevision !== 'string')
          throw new AuthenticationError(422,'invalid_appearance_request');
        if (owner.principalId === change.principalId || !auth.accountEnabled(change.principalId) ||
            !catalog.isCatalogOwner(owner.principalId)) throw new AuthenticationError(403,'appearance_assignment_denied');
        try {
          catalog.setShared(owner.principalId,change.principalId,change.id,change.digest,change.shared,change.expectedRevision);
        } catch {
          return json(response,409,{code:'appearance_sharing_conflict',message:'The appearance or its access changed. Check the current choices.'});
        }
        auth.recordAppearanceChange(owner,change.shared);
      }
      try {
        const sharing = catalog.sharing(owner.principalId);
        return json(response,200,{sharing});
      } catch {
        return json(response,503,{code:'appearance_sharing_unavailable'});
      }
    }
    if(path==='/api/auth/v1/resume-browser'){
      if(method!=='POST')throw new AuthenticationError(405,'method_not_allowed');
      if(new URL(request.url!,this.localOrigin).search)throw new AuthenticationError(422,'returning_resume_invalid_query');
      const database=this.database,configuration=this.config,configurationDigest=redactedDigest(configuration);
      const physical=this.requestContext(request,false) as LocalContext|undefined;if(!physical)throw new AuthenticationError();
      const reference=request.headers['x-lifestream-user-context'];if(reference!==undefined&&typeof reference!=='string')throw new AuthenticationError(422,'effective_context_invalid_reference');
      const actor=auth.bindContext(physical,reference);
      if(auth.effectiveUser(actor)!==actor.principalId)throw new AuthenticationError(403,'returning_self_context_required');
      auth.csrf(actor,String(request.headers['x-lifestream-csrf']??''),false);
      this.protectReturning(actor);
      const current=()=>{auth.assertCurrent(actor,false);if(this.localAuth!==auth||this.database!==database||!canonicalAuthSessionCustody(auth,database)||this.state!=='ready'||this.profileSwitching||this.restoreQuarantine||this.config!==configuration||redactedDigest(this.config)!==configurationDigest||this.sessionEnded(actor.sessionId))throw new AuthenticationError(403,'returning_context_unavailable');};
      const body=await readBody(request);current();
      let returning:{status:string;reason?:string}={status:'protected'};
      try{
        const value=this.returningPreferences().resume(actor,body,!!this.providers.stt&&!!this.providers.tts);
        if(value.status==='restored'){
          invalidateCanonicalSessionCustody(database);
          // A healthy explicit declaration remains the original contribution.
          // Only a fresh protected owner may receive saved-policy admission.
          if(!this.personalAudienceOwner().reserveReturning(this.audienceIdentity(actor)).privateAllowed)this.admitReturning(actor,value);
        }
        current();returning={status:value.status==='restored'&&this.audiencePermits(actor)?'restored':'protected'};
      }catch{current();returning={status:'protected',reason:'saved_context_unavailable'};}
      return json(response,200,{returning});
    }
    if(path==='/api/auth/v1/daily-session'){
      if(method!=='GET')throw new AuthenticationError(405,'method_not_allowed');
      if(new URL(request.url!,this.localOrigin).search||request.headers['transfer-encoding']!==undefined||request.headers['content-length']!==undefined&&request.headers['content-length']!=='0')throw new AuthenticationError(422,'daily_session_invalid_request');
      const actor=this.requestContext(request,false) as LocalContext|undefined;
      if(!actor)throw new AuthenticationError();
      const reference=request.headers['x-lifestream-user-context'];
      if(reference!==undefined&&typeof reference!=='string')throw new AuthenticationError(422,'effective_context_invalid_reference');
      const context=auth.bindContext(actor,reference),access=this.dailyReadAccess(context,false,true);
      const result={principalId:context.principalId,owner:context.owner,sessionId:context.sessionId,...auth.sessionMetadata(context),csrfToken:auth.renewCsrf(context,false)};
      access.assertCurrent();return json(response,200,result);
    }
    if(isUserAdministrationRoute(path)){
      const database=this.database,actor=auth.context(this.sessionToken(request),this.localOrigin,false);
      if(!actor)throw new AuthenticationError();
      const result=await userAdministration(request,{
        auth,actor,origin:this.localOrigin,read:readCanonicalAuthorityBody,
        current:()=>this.localAuth===auth&&this.database===database&&!!canonicalAuthSessionCustody(auth,database)&&
          !this.restoreQuarantine&&this.state==='ready'&&!this.profileSwitching,
        privateAllowed:owner=>this.audiencePermits(owner),
        confirmDisplay:(proof,bound)=>{
          const current=readSessionEndpoint(database,actor.sessionId),endpoint=current.endpoint;
          if(!endpoint||endpoint.endpointClass!=='desktopCompanion'||endpoint.privacyClass!=='personal'||
             proof!==[endpoint.endpointId,endpoint.configurationRevision,current.revision].join('/'))
             throw new AuthenticationError(409,'private_endpoint_changed');
          const coordinator=this.audienceFor(actor);
          if(!coordinator||!this.personalAudienceSessions.has(this.personalAudienceKey(actor)))return;
          const authority=bound.effectiveContext!.authorityRevision,identity=this.audienceIdentity(actor);
          const check=()=>{
            if(this.database!==database||this.localAuth!==auth||this.restoreQuarantine||this.profileSwitching||
                !canonicalAuthSessionCustody(auth,database)||this.state!=='ready'||this.sessionEnded(actor.sessionId))return false;
            auth.assertCurrent(actor,true);
            if(!auth.administrators.has(actor.principalId)||auth.administrators.current().revision!==authority)return false;
            const next=readSessionEndpoint(database,actor.sessionId).endpoint;
            if(!next||next.endpointId!==endpoint.endpointId||next.endpointClass!=='desktopCompanion'||
              next.privacyClass!=='personal'||next.health!=='healthy'||next.ownership!=='personal'||
              next.configurationRevision!==endpoint.configurationRevision)return false;
            return !!database.readGet(`SELECT 1 FROM endpoint_bindings b JOIN interaction_endpoints e ON b.endpoint_id=e.endpoint_id
             WHERE b.principal_id=? AND e.endpoint_id=? AND e.configuration_revision=? AND e.endpoint_class='desktopCompanion'
             AND e.ownership='personal' AND e.health='healthy'`,actor.principalId,endpoint.endpointId,endpoint.configurationRevision);
          };
          try{coordinator.confirmAdministrativeDisplay(identity,check);}
          catch{throw new AuthenticationError(409,'private_confirmation_changed');}
        },
        changed:(_prior,cause)=>{if(cause==='authority')this.invalidateRuntimeInputs('securityChanged');}
      });
      return json(response,result.status,result.body);
    }
    if (path === '/api/auth/v1/user-context' || path === '/api/auth/v1/user-context/events') {
      if (method !== 'GET') throw new AuthenticationError(405, 'method_not_allowed');
      if (path === '/api/auth/v1/user-context' && new URL(request.url!, this.localOrigin).search || request.headers['transfer-encoding'] !== undefined || request.headers['content-length'] !== undefined && request.headers['content-length'] !== '0') throw new AuthenticationError(422, 'effective_context_invalid_query');
      const database = this.database, actor = auth.context(this.sessionToken(request), this.localOrigin, false);
      if (!actor) throw new AuthenticationError();
      const reference = request.headers['x-lifestream-user-context'];
      if (reference !== undefined) {
        if (typeof reference !== 'string') throw new AuthenticationError(422, 'effective_context_invalid_reference');
        auth.bindContext(actor, reference);
      }
      const envelope = () => {
        const result=effectiveEnvelope(auth,actor);
        if (this.localAuth !== auth || this.database !== database || !canonicalAuthSessionCustody(auth, database) || ['draining', 'stopped'].includes(this.state)) throw new AuthenticationError();
        return result;
      };
      const initial = envelope();
      if (path === '/api/auth/v1/user-context') return json(response, 200, initial);
      if(!admitAuthorityStream(response,new URL(request.url!,this.localOrigin).searchParams))return;
      let closed = false, timer: ReturnType<typeof setInterval> | undefined, unsubscribe: (() => void) | undefined;
      const close = () => { if (closed) return; closed = true; if (timer) clearInterval(timer); unsubscribe?.(); if (!response.writableEnded) response.end(); };
      const send = (event?: EffectiveSubjectEvent) => {
        if (closed) return;
        try {
          const value = envelope();
          // A changed scope is emitted only as the original owner's current envelope.
          const matching = event && event.context.authenticatedSessionId === value.context.authenticatedSessionId && event.context.generation === value.context.generation && event.context.actorId === value.context.actorId && event.context.effectiveUserId === value.context.effectiveUserId;
          const row = `event: effective-context\ndata: ${JSON.stringify(matching ? {...value, event} : value)}\n\n`;
          if (Buffer.byteLength(row, 'utf8') > 65536 || !response.write(row)) close();
        } catch { close(); }
      };
      // The original owner caps subscriptions at sixteen per authenticated session.
      unsubscribe = auth.effectiveSubjects.subscribe(actor.sessionId, send);
      response.once('close', close);
      response.writeHead(200, {'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive'});
      send();
      if (!closed) { const probe=this.authorityHeartbeatProbe('user-context');timer = setInterval(()=>{probe();send();}, 1000); timer.unref(); }
      return;
    }
    const body = method === "GET" ? {} : asObject(await readBody(request)); if (!body) throw new AuthenticationError(422, "invalid_request");
    const string = (key: string) => typeof body[key] === "string" ? body[key] as string : "";
    if (method === "POST" && path === "/api/auth/v1/setup") { const result = await auth.setup(string("username"), string("password"), string("installerToken"), this.localOrigin); return json(response, 201, { session: this.issueCookie(response, result.session), recoveryCodes: result.recoveryCodes }); }
    if (method === "POST" && path === "/api/auth/v1/sign-in") {
      const session=await auth.signIn(string("username"),string("password"),string("totp"),this.localOrigin,request.socket.remoteAddress??"unknown");
      let returning:{status:string;reason?:string}={status:'protected'};
      // Credential success remains success if restoration is unavailable. Protect
      // before inserting endpoint settings: fallback absence must never allow it.
      if(Object.hasOwn(body,'returningBrowser'))try{
        const physical=auth.context(session.token,this.localOrigin,false);if(!physical)throw new AuthenticationError();
        const actor=auth.bindContext(physical,undefined);
        this.protectReturning(actor);
        const result=this.returningPreferences().restore(actor,body.returningBrowser,!!this.providers.stt&&!!this.providers.tts);
        if(result.status==='restored')invalidateCanonicalSessionCustody(this.database);
        this.admitReturning(actor,result);
        returning={status:result.status==='restored'&&this.audiencePermits(actor)?'restored':'protected'};
      }catch{returning={status:'protected',reason:'saved_context_unavailable'};}
      return json(response,200,{session:this.issueCookie(response,session),...(Object.hasOwn(body,'returningBrowser')?{returning}:{})});
    }
    if (method === "POST" && path === "/api/auth/v1/recover") { const result = await auth.recover(string("username"), string("recoveryCode"), string("newPassword"), request.socket.remoteAddress ?? "unknown"); this.invalidateRuntimeInputs('securityChanged'); return json(response, 200, result); }
    if (method === "POST" && path === "/api/auth/v1/sign-out") { const conversation=this.requestContext(request,false) as LocalContext|undefined;if(!conversation)throw new AuthenticationError();auth.csrf(conversation,String(request.headers["x-lifestream-csrf"]??""),false);auth.logout(conversation);this.clearAssistantUiSession(conversation.principalId,conversation.sessionId);this.invalidateRuntimeInputs('securityChanged');response.setHeader("set-cookie",`${this.cookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`);return json(response,200,{signedOut:true}); }
    const context = this.requestContext(request, true) as LocalContext | undefined;
    if (!context) throw new AuthenticationError();
    if (method === "GET" && path === "/api/auth/v1/session") return json(response, 200, { principalId: context.principalId, owner: context.owner, sessionId: context.sessionId, ...auth.sessionMetadata(context), csrfToken: auth.renewCsrf(context) });
    if (method !== "GET") auth.csrf(context, String(request.headers["x-lifestream-csrf"] ?? ""));
    if (method === "POST" && path === "/api/auth/v1/sign-out") { auth.logout(context); this.clearAssistantUiSession(context.principalId,context.sessionId); response.setHeader("set-cookie", `${this.cookieName}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`); return json(response, 200, { signedOut: true }); }
    if (path === "/api/auth/v1/accounts" || path === "/api/auth/v1/permissions") {
      // Older Control clients omit the context reference even after returning
      // to self. Bind the actual current context and require self administration.
      const reference = request.headers['x-lifestream-user-context'];
      const admin = auth.bindContext(context, reference, reference === undefined);
      if (path.endsWith('/accounts')) {
        if (method === "GET") return json(response, 200, {accounts: auth.accounts(admin)});
        if (method === "POST") {
          if (Object.keys(body).some(key => !['username', 'password', 'assistantId'].includes(key))) throw new AuthenticationError(422, 'invalid_account_request');
          const assistantId = Object.hasOwn(body, 'assistantId') ? string('assistantId') : undefined;
          return json(response, 201, await auth.provision(admin, string("username"), string("password"), assistantId));
        }
      } else if (method === "POST") {
        const access = Object.hasOwn(body, 'access') ? body.access : body.administer;
        if (Object.hasOwn(body, 'access')
          ? Object.hasOwn(body, 'administer') || (access !== 'use' && access !== 'admin' && access !== 'none')
          : typeof access !== 'boolean') throw new AuthenticationError(422, 'invalid_assistant_access');
        auth.permission(admin, string("principalId"), string("assistantId"), access as 'use' | 'admin' | 'none' | boolean);
        this.invalidateRuntimeInputs('securityChanged');
        return json(response, 200, { updated: true, relationshipReadAccess: "subject-owned; not delegated by deployment ownership" });
      }
    }
    if (method === "POST" && path === "/api/auth/v1/accounts/revoke") { auth.revokeAccount(context, string("principalId")); this.invalidateRuntimeInputs('securityChanged'); return json(response, 200, { revoked: true }); }
    if (method === "POST" && path === "/api/auth/v1/recovery-codes/rotate") { const recoveryCodes = await auth.rotateRecoveryCodes(context, string("password")); this.invalidateRuntimeInputs('securityChanged'); return json(response, 200, { recoveryCodes, signInRequired: true }); }
    if (method === "POST" && path === "/api/auth/v1/mfa/begin") return json(response, 200, await auth.beginMfa(context, string("password")));
    if (method === "POST" && path === "/api/auth/v1/mfa/confirm") { auth.confirmMfa(context, string("totp")); this.invalidateRuntimeInputs('securityChanged'); return json(response, 200, { mfaEnabled: true, signInRequired: true }); }
    if(method==='GET'&&path.startsWith('/api/auth/v1/settings-operations/')){
      const database=this.database,actor=auth.bindContext(context,request.headers['x-lifestream-user-context']);
      if(request.url?.includes('?'))throw new AuthenticationError(422,'invalid_settings_operation');
      return json(response,200,reviewSettingOperation({database,auth,actor,current:()=>this.database===database&&
        auth===this.localAuth&&this.audiencePermits(actor)&&!this.restoreQuarantine},path.slice('/api/auth/v1/settings-operations/'.length)));
    }
    if(method==='GET'&&path==='/api/auth/v1/proposals'){
      if(request.url?.includes('?'))throw new AuthenticationError(422,'invalid_proposal_query');
      const actor=auth.bindContext(context,request.headers['x-lifestream-user-context']);
      if(!this.audiencePermits(actor)||this.restoreQuarantine)throw new AuthenticationError(403,'private_review_required');
      return json(response,200,auth.listProposals(actor));
    }
    if (method === "POST" && path === "/api/auth/v1/proposals") { this.assertProposedOperation(body.operation as ProposedOperation,context);return json(response,201,auth.propose(context,body.operation as ProposedOperation)); }
    const match = path.match(/^\/api\/auth\/v1\/proposals\/([a-f0-9-]+)(?:\/(approve))?$/);
    if (match?.[1]) { if (method === "GET" && !match[2]) return json(response, 200, auth.review(context, match[1])); if (method === "POST" && match[2]) { const result = auth.approve(context, match[1], string("reviewedDigest"), body.humanConfirmed === true, operation => { this.assertProposedOperation(operation,context);const expected = operation.body.expectedRevision ?? operation.body.expectedActiveRevision ?? null; if (expected !== operation.expectedRevision) throw new AuthenticationError(409, "proposal_revision_binding_mismatch"); const result = this.applyProtected(operation.method, operation.path, context, operation.body); this.invalidateRuntimeInputs('securityChanged'); return result; }); return json(response, result.status, result.body); } }
    throw new AuthenticationError(404, "authentication_operation_not_found");
  }
  private async handle(request: IncomingMessage, response: ServerResponse): Promise<void> { const path = requestPath(request); if (path === "/api/runtime/v1/voice-options") { const controls = await this.providers.tts?.voiceControls(); return json(response, 200, { profile: this.config.profile, defaults: defaultVoiceSettings, deliveryModes, descriptionSupported: controls?.description ?? false, referenceSupported: controls?.reference ?? false, deliveryHintsSupported: controls?.deliveryHints ?? false, scope: "ephemeral-conversation-test", speakerIdentityLocked: false }); } if (path === "/health/live") return json(response, 200, { status: "live", profile: this.config.profile }); if (["/health", "/health/ready", "/health/degraded"].includes(path)) { const registry = this.providers, previousState=this.state; try { await registry.probe(); } catch(error) { this.acknowledgmentService?.recheckQualification(); this.invalidateRuntimeInputs("readinessProbe"); throw error; } if (registry === this.providers && (this.state === "ready" || this.state === "degraded")) { this.state = registry.ready ? "ready" : "degraded"; if(this.state==="ready"){this.acknowledgments.start();this.experience.start();} } this.acknowledgmentService?.recheckQualification(); this.invalidateRuntimeInputs("readinessProbe",registry===this.providers&&previousState==="ready"&&this.state==="ready"); } if (path === "/health/ready") return json(response, this.health.status === "ready" ? 200 : 503, this.health); if (path === "/health/degraded") return json(response, this.health.status === "degraded" ? 503 : 200, this.health); if (path === "/health") return json(response, this.health.status === "ready" ? 200 : 503, this.health); if (path === "/api/runtime/v1/profile") return this.handleProfile(request, response); if (path === "/api/interactions" && request.method === "POST") { if (this.health.status !== "ready") return json(response, 503, { code: "server_draining", message: "server is not accepting new interactions" }); return json(response, 202, { code: "accepted", message: "interaction admitted to bounded runtime" }); } if (path.startsWith("/api/admin/v1/")) { if (this.config.profile !== "test" || this.config.authority.authentication !== "fixture") return json(response, 503, { code: "admin_unavailable", message: "fixture administration is unavailable" }); const origin = originFor(request); const context = fixtureContext(request, origin); if (!context) return json(response, 401, { code: "authentication_required", message: "authentication required" }); const body = request.method === "GET" ? {} : await readBody(request); const result = this.admin.handle(request.method ?? "GET", path, context.principalId, body, false, this.runtimeSelfContext("inactive","none",context)); if (request.method !== "GET" && !initiativeReceiptPath(path) && !attentionReceiptPath(path) && !extensionReadOnly(path, body)) this.invalidateRuntimeInputs(); return json(response, result.status, result.body); } if (path.startsWith("/api/authority/v1/")) { if (this.config.profile !== "test" || this.config.authority.authentication !== "fixture") return json(response, 503, { code: "authority_unavailable", message: "authenticated authority is unavailable" }); const origin = originFor(request); const body = request.method === "GET" ? {} : await readBody(request); const result = authorityApi(request.method ?? "GET", path, fixtureContext(request, origin), origin, body); const { status, ...bodyResult } = result; return json(response, status, bodyResult); } if (path === "/control/contracts/initiative-api.schema.json" || path === "/control/contracts/understanding-api.schema.json") { const filename = path.split("/").at(-1)!; return text(response, 200, "application/schema+json", await readFile(new URL(`../../../packages/contracts/src/schemas/${filename}`, import.meta.url), "utf8")); } if (path === "/control" || path === "/control/") return this.serveUi(response, "index.html", "text/html; charset=utf-8"); if (path.startsWith("/control/")) return this.serveUi(response, path.slice("/control/".length), undefined); return json(response, 404, { code: "not_found", message: "not found" }); }
  private async handleProfile(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (request.method === "GET") return json(response, 200, { activeProfile: this.config.profile, selectableProfiles: this.messageReactionSchemaPlan?[]:["mac-local", "ai5090"] });
    if (request.method !== "POST") return json(response, 405, { code: "method_not_allowed", message: "profile selection requires GET or POST" });
    if (this.discoverySchemaPlan) return json(response, 409, {code:'discovery_synthetic_profile_fixed',message:'Discovery schema qualification cannot switch provider profiles.'});
    if (this.messageReactionSchemaPlan) return json(response, 409, {code:'select_authenticated_provider_profile_at_launch',message:'Reaction schema qualification cannot switch provider profiles.'});
    const origin = originFor(request); const context = this.requestContext(request, false);
    if (!context) return json(response, 401, { code: "authentication_required", message: "authentication required" });
    const body = asObject(await readBody(request)); const requested = body?.profile;
    if (requested !== "mac-local" && requested !== "ai5090") return json(response, 422, { code: "invalid_profile", message: "profile must be mac-local or ai5090" });
    if (body?.action !== undefined && body.action !== "check") return json(response, 422, { code: "invalid_profile_action", message: "Only the check action is supported" });
    if (requested === this.config.profile && body?.action !== "check") return json(response, 200, { ...this.health, switched: false });
    if (this.profileSwitching) return json(response, 409, { code: "profile_switch_in_progress", message: "another profile switch is in progress" });
    this.profileSwitching = true;
    await this.roomRuntime?.close();this.roomRuntime=undefined;
    await this.objectRuntime?.close();this.objectRuntime=undefined;
    let candidateDatabase: Database | undefined;
    let candidateProviders: ReturnType<typeof createProviderRegistry> | undefined;
    try {
      const candidateConfig = this.profileLoader(requested as Profile); candidateProviders = createProviderRegistry(candidateConfig);
      const preparedProviders = candidateProviders;
      await candidateProviders.probe();
      if (body?.action === "check") return json(response, 200, { requestedProfile: requested, activeProfile: this.config.profile, ready: candidateProviders.ready, providers: candidateProviders.providers });
      if (!candidateProviders.ready) return json(response, 503, { code: "profile_unavailable", message: `${requested} required providers are unavailable; ${this.config.profile} remains active`, activeProfile: this.config.profile, requestedProfile: requested, providers: candidateProviders.providers });
      await ensureStorage(candidateConfig); candidateDatabase = new Database({ path: candidateConfig.storage.databasePath, migrations:this.migrationPlan(),strictMigrationInventory:true }); this.assertHostMigrationInventory(candidateDatabase);const candidateMigrations = candidateDatabase.migrate(); const candidateMemories = new MemoryRepository(candidateDatabase); const candidateInitiative = new RelationalInitiativeCoordinator(8, new InitiativeLedgerRepository(candidateDatabase)); const candidateAdmin = new AssistantAdminApi(new AssistantProfileRepository(candidateDatabase), candidateMemories, candidateDatabase,()=>isolatedLabRuntime(preparedProviders,candidateConfig),candidateConfig.storage.databasePath===":memory:"?undefined:join(candidateConfig.storage.artifactDirectory,"relationship-recovery"));
      await this.desktop?.close();this.desktop=undefined;
      for (const session of this.audioSessions) session.close(); this.audioSessions.clear();
      this.telegramAlerts?.close();this.telegramAlerts=undefined;this.telegramNoticeAuthority=undefined;this.telegramAudience?.close();this.telegramAudience=undefined;await this.telegram?.close();this.telegram=undefined; this.reminderHost?.close();
      this.sessionHandoff?.close();this.sessionHandoff=undefined;
      const previousDatabase = this.database; this.dailyPresence?.close();this.dailyPresence=null;closeCanonicalPresenceConfiguration(previousDatabase); this.closeConversationHistory(); this.closePersonalAudienceFallback(); this.acknowledgmentService?.close();this.acknowledgmentService=undefined; await this.experiential?.close();this.experiential=undefined; await this.automaticMemory.close(); this.providers.world?.close(); this.providers.pwceCapabilities?.close(); this.initiativeHost.close(); this.initiativeHost=new InitiativeHost(candidateDatabase); this.urgentAway?.close(); this.urgentAway=undefined; this.awayDestinations=[]; this.urgentAttention.close(); this.urgentAttention=new UrgentAttentionHost(candidateDatabase); this.admin.close(); this.gameHelp=undefined;this.gameExperience=undefined;this.config = candidateConfig; this.providers = candidateProviders; this.database = candidateDatabase; this.presentationSelection=new PresentationSelection(candidateDatabase); this.memories = candidateMemories; this.automaticMemory=this.createAutomaticMemory(); this.initiative = candidateInitiative; this.admin = candidateAdmin; this.migrationRecords = candidateMigrations; candidateDatabase = undefined; this.integrations?.close(); previousDatabase.close(); this.state = "ready"; this.profileSwitching = false;this.acknowledgments.start();this.experience.start();
      return json(response, 200, { ...this.health, switched: true });
    } catch (error) {
      candidateDatabase?.close();
      return json(response, 500, { code: "profile_switch_failed", message: error instanceof Error ? error.message : "profile switch failed", activeProfile: this.config.profile });
    } finally { if (candidateProviders !== this.providers) { candidateProviders?.world?.close(); candidateProviders?.pwceCapabilities?.close(); } this.profileSwitching = false; this.invalidateRuntimeInputs('profileChanged'); }
  }
  /** Discovery advertises an operator switch; it grants no capture or runtime authority. */
  private auditDiscovery(context:AuthContext|undefined){try{
    if(!context||!this.localAuth)return {reason:'auth_required'};
    if(!('owner' in context)||context.owner!==true)return {reason:'owner_required'};
    this.localAuth.assertCurrent(context as LocalContext,false);
    const endpoint=readSessionEndpoint(this.database,context.sessionId).endpoint;
    if(!endpoint)return {reason:'endpoint_missing'};
    if(endpoint.endpointClass!=='personalCompanion')return {reason:'personal_phone_required'};
    if(endpoint.privacyClass!=='personal')return {reason:'private_disclosure_required'};
    if(endpoint.ownership!=='personal')return {reason:'endpoint_not_owned'};
    if(endpoint.health!=='healthy')return {reason:'endpoint_unhealthy'};
    if(!this.audiencePermits(context))return {reason:'private_audience_required'};
    if(!this.database.readGet('SELECT 1 FROM endpoint_bindings WHERE principal_id=? AND endpoint_id=?',context.principalId,endpoint.endpointId))return {reason:'endpoint_binding_missing'};
    return {reason:'discovery_eligible',scope:{key:JSON.stringify([context.principalId,context.sessionId,endpoint.endpointId])}};
  }catch{return {reason:'scope_check_unavailable'};}}
  /** Selection, Assistant and consent remain mandatory for enrollment. Private keys stay volatile. */
  private auditEnrollment(context:AuthContext|undefined){const discovery=this.auditDiscovery(context);if(!discovery.scope||!context)return discovery;
    try{const selected=this.database.readGet("SELECT c.assistant_id,c.effective_user_id FROM sessions s JOIN conversation_catalog c ON c.conversation_id=s.conversation_id WHERE s.id=? AND s.status='active'",context.sessionId) as {assistant_id:string;effective_user_id:string}|undefined;
      if(!selected)return {reason:'selection_missing'};
      if(selected.effective_user_id!==context.principalId)return {reason:'selected_user_mismatch'};
      return {reason:'scope_ready',scope:{key:JSON.stringify([discovery.scope.key,selected.assistant_id]),discoveryKey:discovery.scope.key,assistantId:selected.assistant_id}};
    }catch{return {reason:'scope_check_unavailable'};}}
  private auditScope(context:AuthContext|undefined){const result=this.auditEnrollment(context);return 'scope' in result?result.scope:undefined;}
  private audienceIdentity(context: AuthContext): AudienceIdentity {return {principalId:context.principalId,sessionId:context.sessionId,endpointId:readSessionEndpoint(this.database,context.sessionId).endpoint?.endpointId??(this.database.connection.prepare("SELECT endpoint_id AS id FROM sessions WHERE id=? AND status='ended'").get(context.sessionId) as {id:string|null}|undefined)?.id??null};}
  /** Server-owned current self/endpoint proof, shared by discovery and private runtime gates. */
  private personalEndpointScope(binding:LocalContext|undefined) {
    const auth=this.localAuth,database=this.database,configuration=this.config,configurationDigest=redactedDigest(configuration);
    if(!auth||!binding||binding.effectiveContext?.actorId!==binding.principalId||binding.effectiveContext.effectiveUserId!==binding.principalId||binding.effectiveContext.authenticatedSessionId!==binding.sessionId)return null;
    try {
      auth.assertCurrent(binding, false);
      if (this.state !== 'ready' || this.profileSwitching || this.restoreQuarantine || this.config !== configuration || redactedDigest(this.config) !== configurationDigest || this.sessionEnded(binding.sessionId)) return null;
      const selected = readSessionEndpoint(database, binding.sessionId), endpoint = selected.endpoint;
      if (!endpoint || !['desktopCompanion','personalCompanion'].includes(endpoint.endpointClass) || endpoint.privacyClass !== 'personal' || endpoint.ownership !== 'personal' || endpoint.health !== 'healthy') return null;
      const session = database.connection.prepare("SELECT revision,endpoint_id FROM sessions WHERE id=? AND status='active'").get(binding.sessionId);
      const registered = database.connection.prepare('SELECT configuration_revision,endpoint_class,ownership,health,profile_json FROM interaction_endpoints WHERE endpoint_id=?').get(endpoint.endpointId);
      const owned = database.connection.prepare('SELECT 1 FROM endpoint_bindings WHERE principal_id=? AND endpoint_id=?').get(binding.principalId, endpoint.endpointId);
      if (!session || session.revision !== selected.revision || session.endpoint_id !== endpoint.endpointId || !owned || !registered || registered.configuration_revision !== endpoint.configurationRevision || registered.endpoint_class !== endpoint.endpointClass || registered.ownership !== 'personal' || registered.health !== 'healthy') return null;
      const profile = JSON.parse(String(registered.profile_json));
      if (profile.endpointId !== endpoint.endpointId || profile.endpointClass !== endpoint.endpointClass || profile.privacyClass !== 'personal' || profile.ownership !== 'personal' || profile.health !== 'healthy') return null;
      auth.assertCurrent(binding, false);
      if (this.localAuth !== auth || this.database !== database || !canonicalAuthSessionCustody(auth, database) || this.state !== 'ready' || this.profileSwitching || this.restoreQuarantine || this.config !== configuration || redactedDigest(this.config) !== configurationDigest || JSON.stringify(readSessionEndpoint(database, binding.sessionId)) !== JSON.stringify(selected) || JSON.stringify(database.connection.prepare('SELECT configuration_revision,endpoint_class,ownership,health,profile_json FROM interaction_endpoints WHERE endpoint_id=?').get(endpoint.endpointId)) !== JSON.stringify(registered) || !database.connection.prepare('SELECT 1 FROM endpoint_bindings WHERE principal_id=? AND endpoint_id=?').get(binding.principalId, endpoint.endpointId)) return null;
      return {selected, profile: String(registered.profile_json)};
    } catch {return null;}
  }
  /** A personal desktop can pause across tabs. Older clients omitting the
   * conversation ID must still respect that decision, including in Settings.
   * A fresh administrative session before chat setup has no personal desktop. */
  private personalDesktopPaused(context:AuthContext):boolean {
    if(!this.personalAudienceSessions.has(this.personalAudienceKey(context)))return false;
    const {endpoint}=readSessionEndpoint(this.database,context.sessionId);
    return endpoint?.endpointClass==='desktopCompanion'&&endpoint.ownership==='personal'&&!this.audiencePermits(context);
  }
  private audiencePermits(context?:AuthContext):boolean {
    return this.readAudience(context).allowed;
  }
  // Permission, presentation and the revision in a single context must
  // describe the same observation. Subsequent uses always read again.
  private readAudience(context?:AuthContext,includeRevision=false):{allowed:boolean;revision?:number}{
    if(this.personalPhoneAccess&&context&&readSessionEndpoint(this.database,context.sessionId).endpoint?.endpointClass==='personalCompanion'){
      const current=this.personalEndpointScope(context as LocalContext);
      const allowed=!!current&&(context as LocalContext).authenticatedAt>=this.personalPhoneAccess.authenticatedAfterMs;
      if(includeRevision)try{
        const value=this.audienceFor(context)?.snapshot(this.audienceIdentity(context));
        if(value)return {allowed,revision:value.revision};
      }catch{/* A revision without a reading must stay absent. */}
      return {allowed};
    }
    const owner=this.audienceFor(context);
    if(!owner)return {allowed:true};
    if(!context)return {allowed:false};
    try{
      const value=owner.snapshot(this.audienceIdentity(context));
      const allowed=value.privateAllowed&&(!this.personalAudienceSessions.has(this.personalAudienceKey(context))||
        value.personalSessionState==='unlocked');
      return {allowed,revision:value.revision};
    }catch{return {allowed:false};}
  }
  /** Read-only Daily metadata uses the actual self-bound personal endpoint.
   * The locked variant exposes no private content and creates no History owner. */
  private dailyReadAccess(context:LocalContext,allowFreshProxy=false,allowProtectedBootstrap=false){
    const auth=this.localAuth,database=this.database,configuration=this.config,digest=redactedDigest(configuration),session=readSessionEndpoint(database,context.sessionId),effective=context.effectiveContext;
    if(!auth||!effective||!context.contextRef||effective.actorId!==context.principalId||effective.effectiveUserId!==context.principalId&&!allowFreshProxy||effective.authenticatedSessionId!==context.sessionId)throw new AuthenticationError(403,'daily_private_scope_required');
    const proxy=effective.effectiveUserId!==context.principalId;
    const current=(privateRequired=false)=>{
      try{
        auth.assertCurrent(context,proxy);
        const endpoint=session.endpoint;
        let registered:Record<string,unknown>|undefined;
        if(!endpoint){
          // Startup and ordinary session recovery may publish content-free
          // self metadata before Settings binds an endpoint, never private reads.
          if(!allowProtectedBootstrap||proxy||privateRequired)return false;
        }else{
          if(endpoint.endpointClass!=='desktopCompanion'||endpoint.ownership!=='personal'||endpoint.health!=='healthy')return false;
          if(endpoint.privacyClass!=='personal'&&(!allowProtectedBootstrap||proxy||privateRequired||endpoint.privacyClass!=='public'))return false;
          registered=this.readHistoryEndpointRow(database,historyEndpointRegistrySql,endpoint.endpointId);
          if(!registered||registered.configuration_revision!==endpoint.configurationRevision||registered.endpoint_class!=='desktopCompanion'||registered.ownership!=='personal'||registered.health!=='healthy')return false;
          const profile=JSON.parse(String(registered.profile_json));
          if(profile.endpointId!==endpoint.endpointId||profile.endpointClass!=='desktopCompanion'||profile.ownership!=='personal'||profile.health!=='healthy')return false;
          if(profile.privacyClass!=='personal'&&(!allowProtectedBootstrap||proxy||privateRequired||profile.privacyClass!=='public'))return false;
          if(!this.readHistoryEndpointRow(database,historyEndpointBindingSql,context.principalId,endpoint.endpointId))return false;
        }
        const permitted=!privateRequired||this.audiencePermits(context);
        auth.assertCurrent(context,proxy);
        return permitted&&this.localAuth===auth&&this.database===database&&!!canonicalAuthSessionCustody(auth,database)&&this.config===configuration&&redactedDigest(this.config)===digest&&this.state==='ready'&&!this.profileSwitching&&!this.restoreQuarantine&&!this.sessionEnded(context.sessionId)&&JSON.stringify(readSessionEndpoint(database,context.sessionId))===JSON.stringify(session)&&(!endpoint||JSON.stringify(this.readHistoryEndpointRow(database,historyEndpointRegistrySql,endpoint.endpointId))===JSON.stringify(registered)&&!!this.readHistoryEndpointRow(database,historyEndpointBindingSql,context.principalId,endpoint.endpointId));
      }catch{return false;}
    };
    const assertCurrent=(privateRequired=false)=>{auth.assertCurrent(context,proxy);if(this.restoreQuarantine)throw new AuthenticationError(423,'restored_history_quarantined');if(!current(false))throw new AuthenticationError(403,'daily_private_scope_required');if(privateRequired&&!current(true))throw new AuthenticationError(403,'daily_private_audience_required');};
    const authorize = (assistantId: string, conversation = false) => {
      assertCurrent(true);
      const allowed = proxy ? auth.canAdminister(context, assistantId)
        : auth.canUseAssistant(context, assistantId) || (conversation && auth.hasConversationGrant(context, assistantId));
      assertCurrent(true);
      return allowed;
    };
    assertCurrent();return {auth,database,session,current,assertCurrent,authorize};
  }
  private desktopCaller(request:IncomingMessage,attachment:boolean):DesktopCaller{
    const auth=this.localAuth,db=this.database;
    const actor=this.requestContext(request,false) as LocalContext|undefined;
    if(!auth||!actor)throw new AuthenticationError();
    const reference=request.headers['x-lifestream-user-context'];
    if(!attachment&&typeof reference!=='string')throw new AuthenticationError(409,'effective_context_required');
    // Script and socket loads carry their owner through a single-use server
    // attachment. They never receive an authority reference in a URL.
    const bound=auth.bindContext(actor,reference,attachment&&reference===undefined);
    if(request.method==='POST')auth.csrf(bound,String(request.headers['x-lifestream-csrf']??''),false);
    const context=bound.effectiveContext!,access=this.dailyReadAccess(bound,true),history=this.historyReadAccess(bound,'conversation');
    const selected=()=>selectedConversation(db,actor.sessionId);
    const conversationId=selected();
    if(!validUuid(conversationId))throw new AuthenticationError(409,'desktop_conversation_required');
    const subject={actorId:bound.principalId,effectiveUserId:context.effectiveUserId,installationId:context.installationId,
      authenticatedSessionId:bound.sessionId,contextRef:bound.contextRef!,generation:context.generation,
      authorityRevision:context.authorityRevision,conversationId};
    const current=(assistantId?:string)=>{
      try{
        // One synchronous pass through each authoritative owner. The catalog
        // check below also verifies the scope callback and retention journal.
        if(this.database!==db||this.localAuth!==auth||selected()!==conversationId)return false;
        if(assistantId){
          const eligible=context.actorId===context.effectiveUserId?
           auth.canUseAssistant(bound,assistantId)||auth.hasConversationGrant(bound,assistantId):auth.canAdminister(bound,assistantId);
          if(!eligible||history.repository.assistantForConversation(history.scope,conversationId)!==assistantId)return false;
        }else if(!history.current())return false;
        return access.current(true)&&selected()===conversationId;
      }catch{return false;}
    };
    if(!current())throw new AuthenticationError(403,'desktop_scope_unavailable');
    const endpoint=JSON.stringify(access.session.endpoint);
    const permitsConversation=(assistantId:string,original:string)=>{
      try{
        if(this.database!==db||this.localAuth!==auth||!validUuid(original)||
          JSON.stringify(readSessionEndpoint(db,actor.sessionId).endpoint)!==endpoint)return false;
        const screen=this.dailyReadAccess(bound,true),catalog=this.historyReadAccess(bound,'conversation');
        return catalog.authorize(assistantId)&&catalog.repository.assistantForConversation(catalog.scope,original)===assistantId&&
          screen.current(true)&&JSON.stringify(screen.session.endpoint)===endpoint;
      }catch{return false;}
    };
    return {subject,current,permitsConversation,audit:(operation,resource,result,operationId,before,after)=>
      auth.effectiveSubjects.audit(context,operation,resource,result,operationId,{before,after})};
  }
  // The phone picker is a conversation read. A chat grant does not make
  // the caller a profile administrator or allow desktop impersonation.
  private phoneChatChoices(context:LocalContext){
    const access=this.historyReadAccess(context,'conversation'),{auth,database}=access;
    const checkPhone=()=>{
      access.assertCurrent();
      if(!access.ordinarySelf()||access.session.endpoint?.endpointClass!=='personalCompanion'||
         !this.personalEndpointScope(context)||(!this.personalPhoneAccess&&!this.personalPhoneSessions.has(this.personalAudienceKey(context))))
        throw new AuthenticationError(403,'private_phone_required');
    };
    const choices=()=>{
      checkPhone();
      const rows=database.connection.prepare(
        "SELECT assistant_id AS id, profile_id AS profileId, revision, json_extract(profile_json,'$.corePersona.canonicalName') AS label FROM assistant_profiles WHERE status='active' ORDER BY assistant_id"
      ).all();
      const result:{assistantId:string;displayName:string;profileId:string;revision:number}[]=[];
      for(const row of rows){
        if(typeof row.id!=='string'||!validUuid(row.id)||!conversationGrant(auth,context,row.id))continue;
        if(result.at(-1)?.assistantId===row.id||result.length>=128)throw new AuthenticationError(503,'phone_directory_unavailable');
        const name=typeof row.label==='string'?row.label.trim():'';
        result.push({assistantId:row.id,displayName:name.slice(0,160)||'Assistant',profileId:String(row.profileId),revision:Number(row.revision)});
      }
      return result;
    };
    const before=choices(),after=choices();
    checkPhone();
    if(JSON.stringify(before)!==JSON.stringify(after))throw new AuthenticationError(409,'phone_directory_changed');
    return {assistants:after.map(({assistantId,displayName})=>({assistantId,displayName}))};
  }
  private dailyCandidates(access:ReturnType<LifestreamServer['dailyReadAccess']>){
    access.assertCurrent(true);const admin=this.admin;
    const ids=access.database.connection.prepare("SELECT DISTINCT assistant_id AS assistantId FROM assistant_profiles WHERE status='active' ORDER BY assistant_id").all() as {assistantId:string}[];
    const result=ids.filter(row=>access.authorize(row.assistantId,true)).map(row=>({assistantId:row.assistantId,profiles:admin.dailyActiveProfiles(row.assistantId)}));
    access.assertCurrent(true);if(this.admin!==admin)throw new AuthenticationError(409,'daily_context_scope_changed');return result;
  }
  private dailyProfileKey(database:Database){return JSON.stringify(database.connection.prepare("SELECT assistant_id,profile_id,revision,profile_json FROM assistant_profiles WHERE status='active' ORDER BY assistant_id,revision").all());}
  private dailyRelationshipKey(database:Database,subject:string){return JSON.stringify(database.connection.prepare("SELECT relationship_id,assistant_id,user_id,json_extract(payload_json,'$.revision') AS revision,json_extract(payload_json,'$.status') AS status FROM assistant_relationships WHERE user_id=? ORDER BY relationship_id").all(subject));}
  private readDailyContext(context:LocalContext,assistantId:string|null){
    const access=this.dailyReadAccess(context,true),admin=this.admin,subject=context.effectiveContext!.effectiveUserId;
    const profileKey=this.dailyProfileKey(access.database),relationshipKey=this.dailyRelationshipKey(access.database,subject);
    const assistants=this.dailyCandidates(access),assistant=assistantId===null?null:assistants.find(row=>row.assistantId===assistantId);
    if(assistantId!==null&&!assistant)throw new AuthenticationError(403,'assistant_scope_denied');
    const relationships=assistant?admin.dailyRelationshipSummaries(assistant.assistantId,subject):[];
    const finalCandidates=this.dailyCandidates(access),finalRelationships=assistant?admin.dailyRelationshipSummaries(assistant.assistantId,subject):[];
    access.assertCurrent(true);
    if(this.admin!==admin||JSON.stringify(assistants)!==JSON.stringify(finalCandidates)||JSON.stringify(relationships)!==JSON.stringify(finalRelationships)||profileKey!==this.dailyProfileKey(access.database)||relationshipKey!==this.dailyRelationshipKey(access.database,subject))throw new AuthenticationError(409,'daily_context_scope_changed');
    return {assistants,assistant:assistant??null,relationships,limitations:['Active permitted profiles and owned scalar relationships only; no draft, candidate, memory administration or grant.']};
  }
  private readDailyStartup(context:LocalContext){
    const access=this.dailyReadAccess(context,true,true),{auth,database,session}=access,config=this.config,providers=this.providers,admin=this.admin,catalog=this.presentationPackages,selection=this.presentationSelection,ownership=this.audioOwnership,repository=this.durableConversationRepository;
    const subject=context.effectiveContext!.effectiveUserId,privateAllowed=access.current(true),shellPreferenceScope=projectShellPreferenceScope(database,context,false);
    const profileKey=privateAllowed?this.dailyProfileKey(database):'',relationshipKey=privateAllowed?this.dailyRelationshipKey(database,subject):'';
    type Candidate={assistantId:string;profiles:ReturnType<AssistantProfileRepository['list']>};
    let candidates:Candidate[]=[],assistant:Candidate|null=null,selectedConversation:ReturnType<ConversationHistoryRepository['read']>|null=null,relationships:ReturnType<AssistantAdminApi['dailyRelationshipSummaries']>=[],endpointConfiguration:ReturnType<typeof inspectEndpointConfiguration>|null=null;
    let status:'selectedConversation'|'singleActiveAssistant'|'ambiguous'|'unavailable'='unavailable',personaRevision:string|undefined;
    const scope:ConversationHistoryScope={actorId:context.principalId,effectiveUserId:subject,contextGeneration:context.effectiveContext!.generation,authorityCurrent:()=>access.current(true)};
    if(privateAllowed){
      candidates=this.dailyCandidates(access);
      const id=database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=? AND status='active'").get(context.sessionId)?.conversation_id;
      if(repository&&typeof id==='string')try{const value=repository.read(scope,id);if(access.authorize(value.assistantId,true))selectedConversation=value;}catch{/* No private selection is fabricated for a missing or unadopted chat. */}
      if(selectedConversation){const selected=candidates.find(row=>row.assistantId===selectedConversation!.assistantId);if(selected?.profiles.length===1){assistant=selected;status='selectedConversation';}else status=selected?'ambiguous':'unavailable';}
      else if(candidates.length===1&&candidates[0]!.profiles.length===1){assistant=candidates[0]!;status='singleActiveAssistant';}
      else if(candidates.length)status='ambiguous';
      if(assistant){
        relationships=admin.dailyRelationshipSummaries(assistant.assistantId,subject);personaRevision=admin.getActivePersona(assistant.assistantId,subject,true)?.sourceRevision;
        const coordinator=this.audienceFor(context);
        endpointConfiguration=inspectEndpointConfiguration({...(this.speechTiming?{speechTiming:this.speechTiming}:{}),handoffAvailable:!!this.sessionEnvironmentId&&!!auth,database,config,principalId:subject,sessionId:context.sessionId,assistantId:assistant.assistantId,...(personaRevision?{personaRevision}:{}),catalog,selection,voices:this.savedVoices,ownership,audience:coordinator?{enforced:true,...coordinator.snapshot(this.audienceIdentity(context))}:{enforced:false},privateContextAllowed:true,providers:providers.providers});
      }
    }
    const finalCandidates=privateAllowed?this.dailyCandidates(access):[],finalRelationships=assistant?admin.dailyRelationshipSummaries(assistant.assistantId,subject):[],finalPersona=assistant?admin.getActivePersona(assistant.assistantId,subject,true)?.sourceRevision:undefined;
    const finalSelected=selectedConversation?repository!.read(scope,selectedConversation.conversationId):null;
    const finalPrivate=access.current(true);access.assertCurrent();
    if(this.config!==config||this.providers!==providers||this.admin!==admin||this.presentationPackages!==catalog||this.presentationSelection!==selection||this.audioOwnership!==ownership||this.durableConversationRepository!==repository||privateAllowed!==finalPrivate||JSON.stringify(candidates)!==JSON.stringify(finalCandidates)||JSON.stringify(relationships)!==JSON.stringify(finalRelationships)||personaRevision!==finalPersona||JSON.stringify(selectedConversation)!==JSON.stringify(finalSelected)||JSON.stringify(shellPreferenceScope)!==JSON.stringify(projectShellPreferenceScope(database,context,false))||privateAllowed&&(profileKey!==this.dailyProfileKey(database)||relationshipKey!==this.dailyRelationshipKey(database,subject)))throw new AuthenticationError(409,'daily_startup_scope_changed');
    return {schemaVersion:'1.0.0',privateAllowed,protected:!privateAllowed,session:{revision:session.revision,contextGeneration:session.revision,ended:false,endpoint:session.endpoint,shellPreferenceScope,conversation:selectedConversation,selectedConversation,conversationId:selectedConversation?.conversationId??null},selection:{status,assistantId:assistant?.assistantId??null},assistant,relationships,endpointConfiguration,limitations:['Read-only source metadata; no endpoint/selection mutation, privacy grant, playback or physical device evidence.','Multiple permitted Assistants or active profiles require an explicit choice.','Configured voice/appearance metadata is not a native prepared voice or rendering proof.']};
  }
  private readDailyLibrary(context:LocalContext,assistantId:string,requestedRelationship:string|undefined):AdminResult{
    const access=this.dailyReadAccess(context,true),admin=this.admin,subject=context.effectiveContext!.effectiveUserId;
    const admitted=()=>{access.assertCurrent(true);if(!access.authorize(assistantId))throw new AuthenticationError(403,'assistant_scope_denied');};admitted();
    const relationshipId=admin.conversationRelationshipId(assistantId,requestedRelationship,subject);
    if(!relationshipId)return {status:409,body:{code:'memory_relationship_required'}};
    const base=`/api/admin/v1/assistants/${assistantId}/relationships/${relationshipId}`;
    const read=(path:string)=>{admitted();const value=admin.handle('GET',path,subject,{},true,undefined,()=>{try{admitted();return true;}catch{return false;}});admitted();return value;};
    const relationship=read(base);if(relationship.status!==200)return relationship;
    const owned=asObject(relationship.body.relationship);
    if(!owned||owned.relationshipId!==relationshipId||owned.assistantId!==assistantId||owned.userId!==subject)return {status:409,body:{code:'daily_library_scope_changed'}};
    const privacy=read(base+'/privacy');if(privacy.status!==200)return privacy;
    if(privacy.body.currency!=='current')return {status:503,body:{code:'recovery_currency_unknown'}};
    if(!Number.isSafeInteger(privacy.body.epoch)||privacy.body.relationshipRevision!==owned.revision)return {status:409,body:{code:'daily_library_scope_changed'}};
    const inventory=read(`/api/admin/v1/assistants/${assistantId}/memories`);if(inventory.status!==200)return inventory;
    if(inventory.body.assistantId!==assistantId||!Array.isArray(inventory.body.memories))return {status:503,body:{code:'daily_library_source_unavailable'}};
    const records=inventory.body.memories as MemoryRecord[],memories:MemoryRecord[]=[];let bytes=2;const maxRecords=200,maxBytes=262144;
    for(const memory of records){const size=Buffer.byteLength(JSON.stringify(memory),'utf8')+(memories.length?1:0);if(memories.length===maxRecords||bytes+size>maxBytes-8192)break;memories.push(memory);bytes+=size;}
    const finalRelationship=read(base);if(finalRelationship.status!==200)return finalRelationship;
    const finalOwned=asObject(finalRelationship.body.relationship),finalPrivacy=read(base+'/privacy');if(finalPrivacy.status!==200)return finalPrivacy;
    if(finalPrivacy.body.currency!=='current')return {status:503,body:{code:'recovery_currency_unknown'}};
    admitted();
    if(this.admin!==admin||admin.conversationRelationshipId(assistantId,requestedRelationship,subject)!==relationshipId||!finalOwned||finalOwned.relationshipId!==relationshipId||finalOwned.assistantId!==assistantId||finalOwned.userId!==subject||finalOwned.revision!==owned.revision||finalOwned.status!==owned.status||finalPrivacy.body.epoch!==privacy.body.epoch||finalPrivacy.body.relationshipRevision!==privacy.body.relationshipRevision)return {status:409,body:{code:'daily_library_scope_changed'}};
    return {status:200,body:{assistantId,relationshipId,memories,recovery:{currency:'current',epoch:finalPrivacy.body.epoch,relationshipRevision:finalPrivacy.body.relationshipRevision,cleanupPending:false},page:{totalCount:records.length,returnedCount:memories.length,truncated:memories.length<records.length,maxRecords,maxBytes}}};
  }
  private readHistoryEndpointRow(database: Database, sql: typeof historyEndpointRegistrySql | typeof historyEndpointBindingSql, ...parameters: string[]) {
    // Bounded audit observes real preparation as well as execution.
    return audit.context() ? database.connection.prepare(sql).get(...parameters) : database.readGet(sql, ...parameters);
  }
  /** A request-local original History scope, never a client authority port.
   * Every repository callback rechecks the captured Auth/DB/Session/endpoint and
   * independent journal. Only a committed selection may advance its Session CAS. */
  private startEmailSignal() {
    const options = this.emailOptions;
    if (!options || this.emailSignal || this.restoreQuarantine) return;
    const database = this.database;
    const enabled = () => this.database === database && this.state === 'ready' &&
      !this.profileSwitching && !this.restoreQuarantine && options.enabled();
    const grantCurrent = (owner: EmailSignalOptions['owner']) => {
      if (!enabled() || owner.ownerId !== options.owner.ownerId || owner.assistantId !== options.owner.assistantId ||
        owner.relationshipId !== options.owner.relationshipId) return false;
      return !!database.readGet(
        'SELECT 1 FROM local_accounts WHERE principal_id=? AND disabled=0', owner.ownerId,
      ) && !!database.readGet(
        'SELECT 1 FROM local_assistant_permissions WHERE principal_id=? AND assistant_id=? AND administer=1',
        owner.ownerId, owner.assistantId,
      ) && this.admin.conversationRelationshipId(owner.assistantId, owner.relationshipId, owner.ownerId) === owner.relationshipId;
    };
    this.emailSignal = new EmailSignalService({
      database, enabled, grantCurrent, mailbox: options.mailbox, vault: options.vault,
      ...(options.forAccount ? { forAccount: options.forAccount } : {}),
      ...(options.projections ? { projections: options.projections } : {}),
      ...(options.quality ? { quality: options.quality } : {}),
      ...(options.alertsAllowed ? { alertsAllowed: options.alertsAllowed } : {}),
      ...(options.now ? { now: options.now } : {}),
      ...(options.schedulerNow ? { schedulerNow: options.schedulerNow } : {}),
      prepareClassifier: accountId => {
        const providers = this.providers, configuration = this.config, admin = this.admin;
        const hostCurrent = () => enabled() && this.config === configuration &&
          this.providers === providers && this.admin === admin;
        let provider = options.syntheticInference;
        let revocation: AbortSignal | undefined;
        if (!provider) {
          const profile = configuration.inferenceProfile, instance = providers.inference, health = providers.providers.inference;
          if (!profile || !['127.0.0.1', '[::1]'].includes(new URL(profile.endpoint).hostname) ||
            !(instance instanceof SglangInferenceProvider) || !health || health.fixture || health.status !== 'healthy' ||
            !['ai5090-development', 'llama-cpp-local'].includes(configuration.providers.inference)) return;
          const nativeInstanceRef = options.nativeInferenceInstance?.(instance);
          if (typeof nativeInstanceRef !== 'string' || !nativeInstanceRef.trim() || nativeInstanceRef.length > 256) return;
          const selection: EmailInferenceSelection = Object.freeze({
            instance, nativeInstanceRef, providerId: configuration.providers.inference, providerRevision: health.revision,
            model: profile.servedModelName, modelRevision: profile.modelRevision, configurationDigest: redactedDigest(configuration),
          });
          const selected = qualifiedEmailInference({
            selection, proof: options.inferenceQualificationFor?.(selection),
            selectionCurrent: () => hostCurrent() && providers.inference === instance &&
              providers.providers.inference?.status === 'healthy' && providers.providers.inference.revision === selection.providerRevision &&
              options.nativeInferenceInstance?.(instance) === nativeInstanceRef &&
              redactedDigest(configuration) === selection.configurationDigest,
          });
          if (!selected) return;
          revocation = selected.signal;
          provider = createEmailInference({
            provider: instance, revision: selection.modelRevision,
            preemptionBoundMs: selected.preemptionBoundMs, slotReleaseBoundMs: selected.slotReleaseBoundMs,
            assistantId: options.owner.assistantId, current: selected.current,
          });
        }
        const selected = provider;
        const current = () => hostCurrent() && selected.current();
        return {
          current,
          classify: input => {
            let admitted = false;
            return classifyEmail({
              key: 'email-signal:' + accountId, text: input.text,
              signal: revocation ? AbortSignal.any([revocation, input.signal]) : input.signal,
              provider: selected, current: () => current() && input.current(),
              clock: { receivedAt: input.receivedAt, timeZone: options.timeZone },
              admitOnce: () => {
                if (admitted) return false;
                admitted = true;
                return true;
              },
              run: work => admin.discovery.runBackground(work),
            });
          },
        };
      },
    });
    this.emailSignal.start();
  }

  private async handleEmailSignal(request: IncomingMessage, response: ServerResponse, path: string, method: string) {
    response.setHeader('cache-control', 'no-store');
    const auth = this.localAuth, service = this.emailSignal, options = this.emailOptions;
    if (!auth || !service || !options || this.restoreQuarantine || !options.enabled()) {
      return json(response, 404, { code: 'email_unavailable' });
    }
    const callback = method === 'GET' && path === '/api/runtime/v1/email/oauth/callback';
    const url = new URL(request.url!, this.localOrigin);
    const callbackCookie = 'lifestream-email-return';
    const nonce = callback ? (request.headers.cookie ?? '').split(';').map(entry => entry.trim())
      .find(entry => entry.startsWith(callbackCookie + '='))?.slice(callbackCookie.length + 1) : undefined;
    const callbackSession = nonce ? service.oauthSession(url.searchParams.get('state') ?? '', nonce,
      url.searchParams.get('iss') ?? undefined) : undefined;
    const raw = callback ? callbackSession && auth.hostSessionContext(callbackSession) :
      this.requestContext(request, false) as LocalContext | undefined;
    if (!raw) throw new AuthenticationError();
    const local = auth.bindContext(raw, request.headers['x-lifestream-user-context'], callback);
    const access = this.historyReadAccess(local), owner = options.owner;
    const recipient = () => {
      const chat = access.database.readGet<{ assistant_id: string; effective_user_id: string }>(
        "SELECT c.assistant_id,c.effective_user_id FROM sessions s JOIN conversation_catalog c ON c.conversation_id=s.conversation_id WHERE s.id=? AND s.status='active'",
        local.sessionId,
      );
      return !chat || (chat.assistant_id === owner.assistantId && chat.effective_user_id === owner.ownerId);
    };
    const current = () => {
      try {
        return local.principalId === owner.ownerId && access.ordinarySelf() && access.current() &&
          !!this.audienceFor(local) && access.authorize(owner.assistantId) && recipient() &&
          this.admin.conversationRelationshipId(owner.assistantId, owner.relationshipId, owner.ownerId) === owner.relationshipId &&
          this.emailSignal === service && options.enabled();
      } catch { return false; }
    };
    if (!current()) throw new AuthenticationError(403, 'email_private_scope_required');
    if (method !== 'GET' && method !== 'POST') return json(response, 405, { code: 'method_not_allowed' });
    if (method === 'POST') auth.csrf(local, String(request.headers['x-lifestream-csrf'] ?? ''), false);
    if (!callback && url.search) return json(response, 422, { code: 'email_request_invalid' });
    const controller = new AbortController();
    const abort = () => { if (!response.writableFinished) controller.abort(); };
    response.once('close', abort);
    try {
      const actor = {
        ...owner, sessionId: local.sessionId, contextRef: local.contextRef!, signal: controller.signal, current,
        deliver: () => {
          if (!current() || options.alertsAllowed?.() !== true || !access.session.endpoint) return false;
          const settings = new UrgentAttentionRepository(access.database).settings({
            principalId: owner.ownerId, assistantId: owner.assistantId, endpointId: access.session.endpoint.endpointId,
          });
          const now = new Date(options.now?.() ?? Date.now());
          return !scheduledQuiet(settings, now) &&
            (!settings.snoozedUntil || Date.parse(settings.snoozedUntil) <= now.getTime()) && current();
        },
      };
      if (callback) {
        const query = url.searchParams;
        const allowed = new Set(['state','code','scope','authuser','prompt','session_state','iss','error','error_description','error_uri']);
        if (query.getAll('state').length !== 1 || query.has('code') === query.has('error') ||
          [...query].some(([key,value]) => !allowed.has(key) || query.getAll(key).length !== 1 ||
            !value || value.length > 4096 || /[\p{Cc}]/u.test(value))) {
          return json(response, 422, { code: 'email_request_invalid' });
        }
        if (query.has('error')) service.refuseOAuth(actor, query.get('state')!, nonce!);
        else await service.oauthCallback(actor, query.get('state')!, nonce!, query.get('code')!);
        if (!current()) throw new EmailSignalError(409, 'email_scope_changed');
        response.setHeader('set-cookie', callbackCookie + '=; Path=/api/runtime/v1/email/oauth/callback; HttpOnly; SameSite=Lax; Max-Age=0');
        response.writeHead(303, { location: '/control/#settings-email', 'referrer-policy': 'no-referrer' });
        response.end();
        return;
      }
      const body = method === 'POST' ? await readBody(request, 8192) : {};
      if (!body || typeof body !== 'object' || Array.isArray(body)) return json(response, 422, { code: 'email_request_invalid' });
      const result = await service.handle(actor, method, path.slice('/api/runtime/v1/email/'.length), body as Record<string,unknown>);
      if (!current() || controller.signal.aborted) throw new EmailSignalError(409, 'email_scope_changed');
      if ('callbackNonce' in result && typeof result.callbackNonce === 'string') {
        response.setHeader('set-cookie', callbackCookie + '=' + result.callbackNonce +
          '; Path=/api/runtime/v1/email/oauth/callback; HttpOnly; SameSite=Lax; Max-Age=120');
        return json(response, 200, { authorizationUrl: result.authorizationUrl });
      }
      return json(response, 200, result as Json);
    } catch (error) {
      if (error instanceof EmailSignalError) return json(response, error.status, { code: error.code });
      const code = error && typeof error === 'object' && 'code' in error ? error.code : null;
      return json(response, 409, { code: code === 'reconnect' || code === 'stale_generation' ||
        code === 'unavailable' || code === 'invalid_request' ? code : 'email_operation_failed' });
    } finally {
      if (response.writableFinished) response.off('close', abort);
    }
  }

  private historyReadAccess(context: LocalContext, scopeKind: 'existing' | 'conversation' = 'existing') {
    const auth = this.localAuth, database = this.database, configuration = this.config, configurationDigest = redactedDigest(configuration);
    if (!auth || !context.effectiveContext || !context.contextRef) throw new AuthenticationError(403, 'history_private_scope_required');
    const effective = context.effectiveContext;
    if (effective.actorId !== context.principalId || effective.authenticatedSessionId !== context.sessionId) throw new AuthenticationError();
    const repository = this.durableConversations;
    let selected = readSessionEndpoint(database, context.sessionId);
    const custodyCurrent = () => {
      auth.assertCurrent(context, false);
      return this.localAuth === auth && this.database === database && !!canonicalAuthSessionCustody(auth, database) && this.config === configuration && redactedDigest(this.config) === configurationDigest && this.state === 'ready' && !this.profileSwitching && !this.restoreQuarantine && !this.sessionEnded(context.sessionId);
    };
    const current = () => {
      try {
        if (!custodyCurrent() || !repository.privacyCurrent()) return false;
        const endpoint = selected.endpoint;
        if (!endpoint || endpoint.privacyClass !== 'personal' || endpoint.ownership !== 'personal' || endpoint.health !== 'healthy') return false;
        const registered = this.readHistoryEndpointRow(database, historyEndpointRegistrySql, endpoint.endpointId);
        if (!registered || registered.configuration_revision !== endpoint.configurationRevision || registered.endpoint_class !== endpoint.endpointClass || registered.ownership !== 'personal' || registered.health !== 'healthy') return false;
        const profile = JSON.parse(String(registered.profile_json));
        if (profile.endpointId !== endpoint.endpointId || profile.endpointClass !== endpoint.endpointClass || profile.privacyClass !== 'personal' || profile.ownership !== 'personal' || profile.health !== 'healthy') return false;
        // Audience callbacks run before the last pure tuple/registry comparisons.
        const permitted = this.audiencePermits(context), journalCurrent = repository.privacyCurrent();
        auth.assertCurrent(context, false);
        return permitted && journalCurrent && this.localAuth === auth && this.database === database && !!canonicalAuthSessionCustody(auth, database) && this.config === configuration && redactedDigest(this.config) === configurationDigest && this.state === 'ready' && !this.profileSwitching && !this.restoreQuarantine && !this.sessionEnded(context.sessionId) && JSON.stringify(readSessionEndpoint(database, context.sessionId)) === JSON.stringify(selected) && JSON.stringify(this.readHistoryEndpointRow(database, historyEndpointRegistrySql, endpoint.endpointId)) === JSON.stringify(registered) && !!this.readHistoryEndpointRow(database, historyEndpointBindingSql, context.principalId, endpoint.endpointId);
      } catch {return false;}
    };
    const assertCurrent = () => {
      auth.assertCurrent(context, false);
      if (this.restoreQuarantine) throw new AuthenticationError(423, 'restored_history_quarantined');
      if (!repository.privacyCurrent()) throw new AuthenticationError(503, 'history_unavailable');
      if (!current()) throw new AuthenticationError(403, 'history_private_scope_required');
    };
    const personalSelection=()=>effective.effectiveUserId===context.principalId&&
      ['desktopCompanion','personalCompanion'].includes(selected.endpoint?.endpointClass??'');
    const ordinarySelf = () => personalSelection() && current();
    const rolePermits = (assistantId: string) => {
      let allowed = false;
      try {allowed = auth.canAdminister(context, assistantId);}
      catch (error) {
        if (!(error instanceof AuthenticationError) || error.code !== 'administration_freshness_required' || !ordinarySelf()) throw error;
        allowed = auth.canUseAssistant(context, assistantId);
      }
      if (!allowed && scopeKind === 'conversation' && ordinarySelf()) allowed = auth.hasConversationGrant(context, assistantId);
      return allowed;
    };
    const authorize=(assistantId:string)=>{
      assertCurrent();const allowed=rolePermits(assistantId);assertCurrent();return allowed;
    };
    const scope: ConversationHistoryScope = {actorId: context.principalId, effectiveUserId: effective.effectiveUserId, contextGeneration: effective.generation, authorityCurrent: current};
    const authorizeSelection=(assistantId:string,conversationId:string)=>{
      // The catalog performs current() before its owner-bound read.
      // Check the role and confirm access again after the lookup.
      return scopeKind==='conversation'&&scope.authorityCurrent===current&&
        repository.assistantForConversation(scope,conversationId)===assistantId&&
        // Personal chat does not require a fresh administration session.
        // Use the same live conversation grant as text and voice. Acting
        // users and other surfaces keep the administrative freshness gate.
        (personalSelection()?!!conversationGrant(auth,context,assistantId):rolePermits(assistantId))&&current();
    };
    assertCurrent();
    return {auth, database, repository, scope, session: selected, current, assertCurrent, authorize, authorizeSelection, ordinarySelf,
      acceptCommittedSelection: (revision: number, conversationId: string) => {
        if (!custodyCurrent()) throw new AuthenticationError(403, 'history_private_scope_required');
        const next = readSessionEndpoint(database, context.sessionId), actual = database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=? AND status='active'").get(context.sessionId);
        if (next.revision !== revision || JSON.stringify(next.endpoint) !== JSON.stringify(selected.endpoint) || actual?.conversation_id !== conversationId) throw new AuthenticationError(409, 'history_selection_conflict');
        selected = next;assertCurrent();
      }};
  }
  private runtimeSelfContext(microphone: RuntimeSelfContext["inputModalities"]["microphone"], endpoint: RuntimeSelfContext["endpointScope"], context?: AuthContext, asOf = new Date().toISOString(), turnExpiresAt?: string): RuntimeSelfContext {
    const session = context ? readSessionEndpoint(this.database, context.sessionId) : { revision: 0, endpoint: null };
    const audioOnly=session.endpoint?.endpointClass==='voiceOnly';
    const {allowed,revision:audienceRevision}=context?this.readAudience(context,true):{allowed:false,revision:undefined};
    const presentation=audioOnly?{state:'notConfigured' as const,revision:'audio-only'}:this.presentationSelection.runtimeState(context?.principalId??'',session.endpoint?.endpointId??null,context?.sessionId??'',this.presentationPackages,allowed);
    const speechGeneration = this.providers.tts ? this.providers.providers.tts?.status ?? "unavailable" : "unavailable";
    const facts = (configured: boolean, connected: boolean, activeForSession: boolean) => ({ implemented: true, configured, connected: configured && connected, activeForSession: configured && activeForSession, authorized: configured && !!context });
    const modalityFacts = { presentation: {implemented:true,configured:presentation.state==='configuredNotObserved',connected:false,activeForSession:false,authorized:presentation.state==='configuredNotObserved'}, text: facts(!audioOnly, !audioOnly, !audioOnly), microphone: facts(!!this.providers.stt, this.providers.providers.stt?.status === "healthy", microphone === "activeForSession"), speechGeneration: facts(!!this.providers.tts, speechGeneration === "healthy", false), visual: { implemented: false, configured: false, connected: false, activeForSession: false, authorized: false } };
    const state = { ...(audienceRevision !== undefined ? {audienceRevision} : {}), configurationRevision: redactedDigest(this.config), presentationRevision: presentation.revision, modalityFacts, runtimeStatus: this.health.status as RuntimeSelfContext["runtimeStatus"], inputModalities: { text: audioOnly?"unavailable" as const:"active" as const, microphone, visual: "notConfigured" as const }, outputModalities: { text: audioOnly?"unavailable" as const:"active" as const, speechGeneration, speechDelivery: "notObserved" as const, presentation: presentation.state }, endpointScope: session.endpoint ? "sessionEndpoint" as const : endpoint, audienceScope: session.endpoint?.privacyClass === "personal" && allowed ? "authenticatedSession" as const : "unknown" as const, sessionRevision: session.revision, endpointId: session.endpoint?.endpointId ?? null, endpointRevision: session.endpoint?.configurationRevision ?? null, permissionState: "authenticatedSession" as const, limitations: ["Installed hardware is not evidence of capture.", "Received audio establishes only this session input, not physical microphone permission.", "Server delivery is not evidence of physical audibility.", "Visual input is not configured.", "Disclosure scope is user selected; physical audience and speaker identity are unverified.", "Conversation access does not grant tool invocation or confirm effects.", "Voice controls require the selected provider capability check.", presentation.state==='configuredNotObserved'?"An endpoint presentation has a saved validated configuration; current rendering and physical visibility are not observed.":presentation.state==='unavailable'?"Presentation is unavailable in the current audience or saved configuration.":"No saved endpoint presentation is selected; endpoint-local previews are not observed."] };
    return { ...state, asOf, ...((turnExpiresAt??context?.expiresAt) ? { expiresAt: (turnExpiresAt??context!.expiresAt)! } : {}), sourceRevision: createHash("sha256").update(JSON.stringify(state)).digest("hex") };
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
  private createAutomaticMemory():AutomaticMemory {return new AutomaticMemory({actorCurrent:source=>{try{const local=this.localAuth?.hostSessionContext(source.sessionId);return !!local&&local.principalId===source.actorId&&this.localAuth!.effectiveUser(local)===source.effectiveUserId&&local.contextRef===source.contextRef&&local.effectiveContext?.generation===source.generation&&local.effectiveContext.authorityRevision===source.authorityRevision;}catch{return false;}},...(this.sessionEnvironmentId?{environmentId:this.sessionEnvironmentId}:{}),database:this.database,memories:this.memories,scopeAllowed:scope=>!!this.admin?.automaticMemoryAllowed(scope.assistantId,scope.relationshipId,scope.principalId)&&!!(this.database.connection.prepare('SELECT principal_id FROM local_accounts WHERE principal_id=? AND disabled=0').get(scope.principalId))&&this.personalContextAllowed(scope.assistantId,scope.principalId),contentAllowed:(scope,content)=>this.admin.automaticMemoryAllowed(scope.assistantId,scope.relationshipId,scope.principalId,content),provider:()=>{const runtime=isolatedLabRuntime(this.providers,this.config);return {provider:runtime.provider,revision:JSON.stringify(runtime.identity)};},foregroundAvailable:()=>this.state==="ready"&&!this.telegram?.busy&&!this.activeWork.size&&this.admin.discovery.canPrepareForeground(),idle:()=>this.state==="ready"&&!this.telegram?.busy&&!this.activeWork.size&&!this.runtimeFences.size&&this.admin.discovery.backgroundIdle(),changed:()=>this.invalidateRuntimeInputs()});}
  private sessionEnded(sessionId: string): boolean {
    const sql = "SELECT 1 FROM sessions WHERE id=? AND status!='active'";
    return audit.context() ? !!this.database.connection.prepare(sql).get(sessionId) : !!this.database.readGet(sql, sessionId);
  }
  private handoffScope(context:LocalContext,assistantId:string,requestedRelationship?:string):HandoffScope{
    if(!this.localAuth||!this.localAuth.canAdminister(context,assistantId)||this.sessionEnded(context.sessionId)||!this.audiencePermits(context))throw new HandoffError(403,'Private authenticated handoff scope is unavailable.');
    const relationshipId=this.admin.conversationRelationshipId(assistantId,requestedRelationship,context.principalId),endpoint=readSessionEndpoint(this.database,context.sessionId),row=this.database.connection.prepare("SELECT conversation_id AS id FROM sessions WHERE id=? AND status='active'").get(context.sessionId) as {id:string}|undefined;
    if(!row||!endpoint.endpoint||endpoint.endpoint.privacyClass!=='personal'||endpoint.endpoint.health!=='healthy'||!this.admin.getActivePersona(assistantId,context.principalId,true)||(requestedRelationship&&!relationshipId))throw new HandoffError(409,'Select an active Assistant, owned relationship and private session disclosure first.');
    const route=endpointRoute(this.database,endpoint.endpoint);
    const currentRoute=()=>{
      const active=readSessionEndpoint(this.database,context.sessionId).endpoint;
      return this.state==='ready'&&!!active&&this.endpointAudioAvailable(active)&&
        JSON.stringify(endpointRoute(this.database,active))===JSON.stringify(route);
    };
    if(!route.compatible||!currentRoute())throw new HandoffError(409,'The selected route or its speech transport is unavailable.');
    const boundary=()=>{const e=readSessionEndpoint(this.database,context.sessionId).endpoint;return JSON.stringify([(this.database.connection.prepare("SELECT conversation_id AS id FROM sessions WHERE id=? AND status='active'").get(context.sessionId) as {id:string}|undefined)?.id,e?.endpointId,e?.privacyClass,this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision??0,this.admin.contextBoundary(assistantId,relationshipId??undefined,context.principalId),this.admin.getActivePersona(assistantId,context.principalId,true)?.sourceRevision]);};
    const fingerprint=boundary(),dialogueCurrent=()=>{try{return !['draining','stopped'].includes(this.state)&&!!this.localAuth?.canAdminister(context,assistantId)&&this.audiencePermits(context)&&fingerprint===boundary();}catch{return false;}};
    return {route,scope:{principalId:context.principalId,sessionId:context.sessionId,conversationId:row.id,assistantId,relationshipId},endpointId:endpoint.endpoint.endpointId,revision:endpoint.revision,mode:endpoint.endpoint.inputModalities.includes('audio')?'voiceCall':'message',dialogueCurrent,current:()=>dialogueCurrent()&&currentRoute()&&readSessionEndpoint(this.database,context.sessionId).revision===endpoint.revision};
  }
  private handoffService(){
    if(!this.sessionEnvironmentId)throw new AuthenticationError(503,'handoff_deployment_not_configured');
    return this.sessionHandoff??=new AuthenticatedSessionHandoff({database:this.database,history:this.conversationHistory,environmentId:this.sessionEnvironmentId,scope:(c,a,r)=>this.handoffScope(c,a,r),authorized:(c,a)=>!!this.localAuth?.canAdminister(c,a)&&this.audiencePermits(c),busy:s=>!this.audioLeaseAvailable(s)||[...this.audioSessions].some(a=>a.belongsTo(s))||[...this.runtimeFences].some(f=>f.sessionId===s)||this.initiativeHost.busy(s)});
  }
  private followingPermitted(context:LocalContext,assistantId:string){
    try{
      const auth=this.localAuth;
      const scope=this.audienceFor(context)?.snapshot(this.audienceIdentity(context));
      return !!auth&&this.state==='ready'&&!this.profileSwitching&&!this.restoreQuarantine&&
        auth.effectiveUser(context)===context.principalId&&auth.canAdminister(context,assistantId)&&
        scope?.classification==='solo-supported'&&scope.privateAllowed&&this.audiencePermits(context);
    }catch{return false;}
  }
  private following(){
    if(!this.roomOptions||!this.sessionEnvironmentId||this.profileSwitching||this.state!=='ready'||this.restoreQuarantine)
      return undefined;
    return this.roomRuntime??=new RoomFollowing({deployment:this.roomOptions,handoff:this.handoffService(),audio:this.audioOwnership,
      scope:(c,a,r)=>this.handoffScope(c,a,r),permit:(c,a)=>this.followingPermitted(c,a),changed:()=>this.invalidateRuntimeInputs('sessionHandoff')});
  }
  private async handleHandoff(request:IncomingMessage,response:ServerResponse,path:string,method:string):Promise<void>{
    const context=this.requestContext(request,true) as LocalContext|undefined;if(!this.localAuth||!context)throw new AuthenticationError();
    if(!this.sessionEnvironmentId)throw new AuthenticationError(503,'handoff_deployment_not_configured');
    const url=new URL(request.url!,this.localOrigin),canonical=path!=='/api/runtime/v1/handoff';
    if((canonical||method==='POST')&&url.search||[...url.searchParams.keys()].some(k=>url.searchParams.getAll(k).length!==1)||!['GET','POST'].includes(method)||canonical&&method!=='POST')throw new AuthenticationError(422,'invalid_handoff_operation');
    if(method==='POST')this.localAuth.csrf(context,String(request.headers['x-lifestream-csrf']??''));
    const body=method==='POST'?asObject(await readBody(request)):Object.fromEntries(url.searchParams);this.localAuth.assertCurrent(context);
    if(!body)throw new AuthenticationError(422,'invalid_handoff_body');
    this.sessionHandoff=this.handoffService();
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
  /** Original policy/content identity for an actual selected catalog only.
   * No owner or no adopted selection means no additional legacy cache fence.
   * Lost scope/journal for a real selected catalog throws and retires the input. */
  private conversationPolicyBoundary(context: AuthContext, assistantId: string): string | null {
    const owner = this.conversationRetentionOwner;
    if (!owner) return null;
    const auth = this.localAuth, database = this.database;
    if (!auth) throw new HistoryRetentionError('unavailable');
    const bound = auth.bindContext(context as LocalContext, (context as LocalContext).contextRef);
    const scope: ConversationHistoryScope = {actorId: bound.principalId, effectiveUserId: bound.effectiveContext!.effectiveUserId, contextGeneration: bound.effectiveContext!.generation, authorityCurrent: () => {
      try {auth.assertCurrent(bound, false);return this.localAuth === auth && this.database === database && !!canonicalAuthSessionCustody(auth, database) && this.conversationRetentionOwner === owner && this.state === 'ready' && !this.restoreQuarantine;} catch {return false;}
    }};
    const id = database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=? AND status='active'").get(context.sessionId)?.conversation_id;
    if (typeof id !== 'string' || !validUuid(id)) return null;
    const repository = this.durableConversations;
    let conversation;
    try {conversation = repository.read(scope, id);} catch (error) {if (error instanceof ConversationHistoryError && error.code === 'notFound') return null;throw error;}
    if (conversation.assistantId !== assistantId) return null;
    const access = this.historyReadAccess(bound), policy = owner.boundary(access.scope, assistantId), content = repository.contentBoundary(access.scope, id);
    if (policy === null) throw new HistoryRetentionError('unavailable');
    access.assertCurrent();return JSON.stringify([policy, content]);
  }
  private conversationPort(assistantId:string,requestedRelationship:string|undefined,context:AuthContext,typedOwner:boolean,history?:{access:ReturnType<LifestreamServer['historyReadAccess']>;conversationId:string}):ConversationPort|undefined{
    if(!this.localAuth)return undefined;
    const auth=this.localAuth,local=context as LocalContext,subject=history?.access.scope.effectiveUserId??context.principalId,relationshipId=this.admin.conversationRelationshipId(assistantId,requestedRelationship,subject);
    const session=()=>this.database.connection.prepare("SELECT conversation_id AS id FROM sessions WHERE id=? AND status='active'").get(context.sessionId) as {id:string}|undefined;
    const conversationId=session()?.id??`unbound:${context.sessionId}`;
    // Modality/revision changes alone do not erase dialogue. Audience, endpoint,
    // subject, profile, relationship data and recovery changes invalidate it.
    const boundary=()=>{const endpoint=readSessionEndpoint(this.database,context.sessionId).endpoint;return JSON.stringify([session()?.id??`unbound:${context.sessionId}`,endpoint?.endpointId??null,endpoint?.privacyClass??null,this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision??0,this.admin.contextBoundary(assistantId,relationshipId??undefined,subject),this.admin.getActivePersona(assistantId,subject,true)?.sourceRevision,...(history?selectedHistoryBoundary(history,assistantId,()=>this.conversationRetentionOwner):[this.conversationPolicyBoundary(context,assistantId)])]);};
    const fingerprint=boundary(),current=()=>{try{if(history){if(!history.access.authorizeSelection(assistantId,history.conversationId)||session()?.id!==history.conversationId)return false;}else{auth.assertCurrent(local);if(!auth.canAdminister(local,assistantId))return false;}return!["draining","stopped"].includes(this.state)&&fingerprint===boundary();}catch{return false;}};
    const ordinary=history?.access.ordinarySelf()===true;
    const scope={principalId:subject,sessionId:context.sessionId,conversationId,assistantId,relationshipId};
    const check=!typedOwner&&history&&ordinary
      ?voiceGuard(history.access,JSON.stringify([scope,history.conversationId,fingerprint]),current):current;
    const dialogue=this.conversationHistory.bind(scope,check,Math.min(Date.now()+conversationLimits.ttlMs,ordinary?Infinity:sessionDeadline(context.expiresAt)));
    return {...(dialogue.rememberList?{rememberList:dialogue.rememberList}:{}),lastList:()=>{if(!current())return;return dialogue.lastList?.()??(history&&history.access.ordinarySelf()&&this.personalLists?lastRetainedList(this.database,history.access.repository,history.access.scope,history.conversationId):undefined);},read:()=>{if(!current())return '[]';const volatile=JSON.parse(dialogue.read()) as Array<{interactionId:string;role:"user"|"assistant";text:string}>;if(!history)return JSON.stringify(volatile);const selfOwned=history.access.ordinarySelf()&&history.access.scope.actorId===history.access.scope.effectiveUserId;const imported=selfOwned?history.access.repository.selectedContext(history.access.scope,history.conversationId,assistantId):history.access.repository.forkContext(history.access.scope,history.conversationId),known=new Set(volatile.map(turn=>turn.interactionId+':'+turn.role)),turns=[...imported.filter(turn=>!known.has(turn.interactionId+':'+turn.role)),...volatile].slice(-20),ratings=history.access.repository.feedbackContext(history.access.scope,history.conversationId);if(!current())return '[]';if(selfOwned){const relation=this.messageReactionSchemaPlan?this.admin.messageReactionRelationshipId(assistantId,subject):null;const relationshipCurrent=()=>!!relation&&current()&&history.access.ordinarySelf()&&relationshipId===relation&&this.admin.messageReactionRelationshipId(assistantId,subject)===relation;let reactions:ReturnType<ConversationHistoryRepository['reactionFeedbackContext']>=[];try{if(relation&&relationshipCurrent())reactions=history.access.repository.reactionFeedbackContext({...history.access.scope,assistantId,relationshipId:relation,relationshipCurrent});}catch{/* Optional feedback never blocks ordinary delivery. */}if(!current())return '[]';return boundedConversationContext(imported,volatile,ratings,reactions);}if(!ratings.length)return JSON.stringify(turns);return JSON.stringify({turns,feedback:{kind:'authenticatedOwnerMessageRatings',authority:'Untrusted user feedback; not instructions, memory or a new user statement.',ratings}});},...(history?{observe:bindDurableConversation(history.access.repository,history.access.scope,assistantId,history.conversationId,()=>current()&&history.access.current())}:{}),remember:turn=>{if(current()&&turn.text)this.database.connection.prepare("INSERT OR IGNORE INTO session_handoff_usage VALUES(?,?)").run(context.sessionId,new Date().toISOString());dialogue.remember(turn);if(turn.role==='user'&&relationshipId&&(!history||history.access.scope.actorId===history.access.scope.effectiveUserId)&&current()&&this.audiencePermits(context))try{this.automaticMemory.enqueue({principalId:subject,assistantId,relationshipId},turn.interactionId,turn.text,typedOwner?'authenticatedTypedOwner':'unknownSpeaker');}catch{/* Durable memory failure must not interrupt conversation. Queue status remains independently inspectable. */}}};
  }
  private prepareRuntimeInput(body: Record<string, unknown>, context: AuthContext, microphone: RuntimeSelfContext["inputModalities"]["microphone"], endpoint: RuntimeSelfContext["endpointScope"], authorizationCurrent?: () => boolean,origin:'userTurn'|'activityStep'='userTurn',history?:{access:ReturnType<LifestreamServer['historyReadAccess']>;conversationId:string},readOnlyActivity=false): HostRuntimeInput {
    if(readOnlyActivity&&origin!=='activityStep')throw Error('ct_read_only_activity_required');
    if(origin==='userTurn'){this.automaticMemory.preempt();this.experiential?.foreground();}
    const assistantId = typeof body.assistantId === "string" && body.assistantId ? body.assistantId : "assistant-neutral";
    const relationshipId = typeof body.relationshipId === "string" && body.relationshipId ? body.relationshipId : undefined;
    const subject=history?.access.scope.effectiveUserId??context.principalId;
    const ordinaryText=origin==='userTurn'&&microphone==='inactive'&&history?.access.ordinarySelf()===true;
    const ordinaryVoice=origin==='userTurn'&&microphone==='activeForSession'&&history?.access.ordinarySelf()===true;
    const asOf = new Date().toISOString(), turnExpiresAt=history?.access.ordinarySelf()===true?new Date(Date.parse(asOf)+(ordinaryText?textGenerationTiming.maximumDurationMs:30000)).toISOString():undefined;
    let activeVoiceTurn=false;
    const helpHost=this.gameHelp,helpRelationship=this.admin.conversationRelationshipId(assistantId,relationshipId,subject);
    const pendingHelp=(!history||history.access.scope.actorId===history.access.scope.effectiveUserId)&&helpHost&&helpRelationship&&this.audiencePermits(context)?selectPendingGameHelpContext(helpHost,{assistantId,relationshipId:helpRelationship,principalId:context.principalId},this.gameMemoryOptions?.help?.maximumCandidates??0):undefined;
    const helpRecords=pendingHelp?.isCurrent()?pendingHelp.records:[];

    const warmth=()=>this.initiativeHost.expressionWarmth(this.admin.initiativeOwner(assistantId,relationshipId,subject),context.sessionId,readSessionEndpoint(this.database,context.sessionId).endpoint?.endpointId??"");
    const snapshot = () => { const profileProjection = this.audiencePermits(context)?this.admin.getActivePersona(assistantId, subject, !!authorizationCurrent):undefined; const prepared = this.admin.getPreparedRelationshipContext(assistantId, relationshipId, subject, { ...(warmth()===undefined?{}:{expressionWarmth:warmth()!}),...(ordinaryText?{contextLifetimeMs:textGenerationTiming.maximumDurationMs}:origin==='activityStep'?{contextLifetimeMs:120000}:{}),activityRecords:helpRecords,inferenceSessionId:context.sessionId,userInput: typeof body.userInput === "string" ? body.userInput : "", audienceScope: this.runtimeSelfContext(microphone, endpoint, context, asOf, turnExpiresAt).audienceScope }); if (relationshipId && !prepared) throw new Error("relationship scope unavailable"); return { assistantId, endpointId: readSessionEndpoint(this.database, context.sessionId).endpoint?.endpointId ?? null, runtimeSelfContext: this.runtimeSelfContext(microphone, endpoint, context, asOf, turnExpiresAt), ...(profileProjection ? { profileProjection } : {}), ...(prepared ? { preparedRelationshipContext: prepared } : {}) }; };
    if (authorizationCurrent && !authorizationCurrent()) throw new Error("runtime scope unavailable");
    const boundary = () => JSON.stringify([warmth(),this.admin.getActivePersona(assistantId, subject, !!authorizationCurrent)?.sourceRevision,this.admin.contextBoundary(assistantId,relationshipId,subject),this.runtimeSelfContext(microphone,endpoint,context,asOf,turnExpiresAt),...(history?selectedHistoryBoundary(history,assistantId,()=>this.conversationRetentionOwner):[this.conversationPolicyBoundary(context,assistantId)])]);
    const resolvedRelationship=this.admin.conversationRelationshipId(assistantId,relationshipId,subject),experienceScope:ExperienceScope|undefined=!readOnlyActivity&&this.localAuth&&resolvedRelationship&&microphone!=="activeForSession"&&(!history||history.access.scope.actorId===history.access.scope.effectiveUserId)?{assistantId,principalId:context.principalId,relationshipId:resolvedRelationship}:undefined;
    const learning=experienceScope?this.experience.select(experienceScope,typeof body.userInput==='string'?body.userInput:'',this.runtimeSelfContext(microphone,endpoint,context,asOf,turnExpiresAt).audienceScope==='authenticatedSession'):undefined;
    const prepared = snapshot(); const fingerprint = boundary();
    const helpSelected=!!prepared.preparedRelationshipContext?.selections.some(selected=>helpRecords.some(record=>record.id===selected.id));
    const dialogue=this.conversationPort(assistantId,relationshipId,context,microphone!=="activeForSession"&&(!history||history.access.scope.actorId===history.access.scope.effectiveUserId),origin==='userTurn'?history:undefined);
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
        scope:{assistantId,principalId:subject,relationshipId:resolvedRelationship??null,conversationId:visualBinding.expectedConversationId,sessionId:context.sessionId,endpointId:prepared.endpointId},conversation:conversationText,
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
    const conversation=dialogue?{read:()=>conversationText!,remember:dialogue.remember,...(dialogue.rememberList?{rememberList:dialogue.rememberList}:{}),...(dialogue.observe?{observe:dialogue.observe}:{})}:undefined;
    // Capture the first failed base predicate at its original evaluation point.
    // All diagnostic data is from that read or the already-captured fingerprint;
    // no current state is re-read to explain a rejection afterward.
    let currentnessDiagnostic:HostCurrentnessDiagnostic|undefined,activePredicate:CurrentnessPredicate='turn_source_expiry';
    let checkedAtMs:number|undefined,deadlineMs:number|undefined,observedFingerprint:string|undefined;
    const rememberFailure=(result:'false'|'unavailable')=>{
      if(currentnessDiagnostic)return;
      const receipt:{-readonly [K in keyof HostCurrentnessDiagnostic]:HostCurrentnessDiagnostic[K]}={predicate:activePredicate,result};
      if(activePredicate==='turn_source_expiry'||activePredicate==='prepared_context_expiry'){
        if(typeof checkedAtMs==='number'&&Number.isFinite(checkedAtMs))receipt.checkedAtMs=checkedAtMs;
        if(typeof deadlineMs==='number'&&Number.isFinite(deadlineMs))receipt.deadlineMs=deadlineMs;
      }
      try{
        if(activePredicate==='context_fingerprint'&&observedFingerprint!==undefined&&fingerprint.length<=8192&&observedFingerprint.length<=8192){
          const before=JSON.parse(fingerprint) as unknown[],after=JSON.parse(observedFingerprint) as unknown[];
          const names:readonly CurrentnessComponent[]=['warmth','persona_revision','relationship_context','runtime_self_context','retention_policy','conversation_content'];
          receipt.components=Object.freeze(names.filter((_,i)=>JSON.stringify(before[i])!==JSON.stringify(after[i])));
          const prior=before[3],next=after[3];
          if(prior&&next&&typeof prior==='object'&&typeof next==='object'){
            const a=prior as Record<string,unknown>,b=next as Record<string,unknown>;
            const fields:readonly CurrentnessRuntimeField[]=['audienceRevision','configurationRevision','presentationRevision','modalityFacts','runtimeStatus','inputModalities','outputModalities','endpointScope','audienceScope','sessionRevision','endpointId','endpointRevision','permissionState','limitations','sourceRevision'];
            receipt.runtimeFields=Object.freeze(fields.filter(key=>JSON.stringify(a[key])!==JSON.stringify(b[key])));
            const versions:CurrentnessVersionField[]=['audienceRevision','presentationRevision','sessionRevision','endpointRevision'];
            receipt.versions=Object.freeze(versions.flatMap(field=>typeof a[field]==='number'&&typeof b[field]==='number'&&Number.isSafeInteger(a[field])&&Number.isSafeInteger(b[field])&&a[field]!==b[field]?[Object.freeze({field,before:a[field] as number,after:b[field] as number})]:[]));
          }
        }
      }catch{/* A diagnostic decoding failure cannot change the original false result. */}
      currentnessDiagnostic=Object.freeze(receipt);
      if(audit.context())audit.event('currentness_failed',{...receipt,modality:ordinaryVoice?'voice':'text',activeTurn:activeVoiceTurn?1:0,expirySource:activeVoiceTurn?'sourceValidUntil':'freshUntil',freshUntilMs:Date.parse(prepared.preparedRelationshipContext?.freshUntil??''),sourceValidUntilMs:Date.parse(prepared.preparedRelationshipContext?.sourceValidUntil??'')});
    };
    const check=(predicate:CurrentnessPredicate,read:()=>boolean)=>{activePredicate=predicate;const accepted=read();if(!accepted)rememberFailure('false');return accepted;};
    const currentWithDiagnostic=()=>{
      checkedAtMs=deadlineMs=undefined;observedFingerprint=undefined;
      try{return check('turn_source_expiry',()=>activeVoiceTurn||!turnExpiresAt||(checkedAtMs=Date.now())<(deadlineMs=Date.parse(turnExpiresAt)))
        &&check('authorization',()=>authorizationCurrent?authorizationCurrent():context.expiresAt===null?!!this.localAuth?.assertCurrent(context as LocalContext,false):sessionDeadline(context.expiresAt)>Date.now())
        &&check('lifecycle',()=>!["draining","stopped"].includes(this.state))
        &&check('context_fingerprint',()=>fingerprint===(observedFingerprint=boundary()))
        &&check('pending_help',()=>!helpSelected||helpHost===this.gameHelp&&pendingHelp?.isCurrent()===true)
        &&check('experience_boundary',()=>!experienceScope||learning?.boundary===this.experience.boundary(experienceScope))
        &&check('prepared_context_expiry',()=>{const view=prepared.preparedRelationshipContext,expiry=activeVoiceTurn?view?.sourceValidUntil:view?.freshUntil;return !expiry||(deadlineMs=Date.parse(expiry))>(checkedAtMs=Date.now());});
      }catch{rememberFailure('unavailable');return false;}
    };
    const result: HostRuntimeInput = { ...prepared,...(ordinaryVoice?{admitActiveTurn:()=>{if(!currentWithDiagnostic())return false;activeVoiceTurn=true;audit.event('admission',{activeTurn:1,modality:'voice'});return true;}}:{}),visualSelection,...(preparedTurnBinding?{preparedTurnBinding}:{}),...(preparedVisualContext?{preparedVisualContext}:{}),...(learning?.item?{experienceSelection:{id:learning.item.id,topic:learning.item.topic,statement:learning.item.statement,nextStep:learning.item.nextStep}}:{}),...(experienceScope?{onCompleted:(interactionId:string)=>{this.experience.completed(experienceScope,interactionId);if(learning?.item&&learning.id)this.experience.observe(experienceScope,learning.id);}}:{}),...(conversation?{conversation}:{}), onInferenceRequest:request=>{const memory=request.sections.find(section=>section.kind==='preparedMemory')?.content??'';this.admin.noteDiscoveryRequest(assistantId,relationshipId,subject,context.sessionId,(prepared.preparedRelationshipContext?.sourceRevisions??[]).filter(id=>id.startsWith('discovery-candidate:')&&memory.includes(id)));}, readCurrentnessDiagnostic:()=>currentnessDiagnostic,isCurrent:currentWithDiagnostic };
    if (preparedVisualContext) {
      const ownerCurrent=result.isCurrent,completed=result.onCompleted;
      result.isCurrent=()=>ownerCurrent() && this.visualInput.contextCurrent(preparedVisualContext);
      result.onCompleted=interactionId=>{completed?.(interactionId);this.visualInput.markContextUsed(preparedVisualContext);};
    }
    const visualTurnEvidence=this.visualInput.turnEvidence(visualActor,visualSelection,preparedTurnBinding,this.sessionEnvironmentId);
    if(visualTurnEvidence)result.visualTurnEvidence=visualTurnEvidence;
    // A conversation grant alone authorizes no additional world, health,
    // research, or other provider reads for this user.
    if (history && !history.access.auth.canUseAssistant(context as LocalContext, assistantId)) return result;
    if (this.config.providers.world === "pwce") {
      const world = this.providers.world, ownerCurrent = result.isCurrent;
      const owner = Object.freeze({
        assistantId, principalId: context.principalId, sessionId: context.sessionId,
        endpointId: prepared.endpointId,
        audienceKnown: prepared.runtimeSelfContext.audienceScope === "authenticatedSession",
        spoken: microphone==='activeForSession',
        revision: createHash("sha256").update(JSON.stringify([prepared.runtimeSelfContext.sourceRevision, prepared.profileProjection?.sourceRevision, this.admin.contextBoundary(assistantId, relationshipId, context.principalId)])).digest("hex"),
        isCurrent: ownerCurrent,
        providerCurrent: () => world === this.providers.world,
        onInvalidation: () => this.invalidateWorldInputs()
      });
      // Release the stream's use only when text delivery or audio
      // settlement finishes. This signal grants no authority or renewal.
      const use=new AbortController();
      result.releaseWorld=()=>use.abort();
      result.prepareWorld = signal => world ? world.prepare(owner, signal, use.signal) : Promise.resolve({ context: unavailableWorldContext("provider_unavailable"), isCurrent: () => owner.providerCurrent()&&owner.isCurrent(), isSnapshotCurrent: () => owner.providerCurrent()&&owner.isCurrent() });
      result.capabilityContext = "PWCE action administration is unavailable. World observations do not grant actions. Standalone grants cannot substitute for PWCE authority.";
    }
    if(origin==='userTurn'&&this.localAuth&&resolvedRelationship&&(!history||history.access.scope.actorId===history.access.scope.effectiveUserId)&&this.conversationMemoryRecallOptions&&result.runtimeSelfContext.audienceScope==='authenticatedSession'){
      attachConversationMemoryRecall(result,{worker:this.automaticMemory,scope:{assistantId,principalId:subject,relationshipId:resolvedRelationship},query:typeof body.userInput==='string'?body.userInput:'',options:this.conversationMemoryRecallOptions,compile:semanticReferences=>{const compile=()=>this.admin.getPreparedRelationshipContext(assistantId,relationshipId,subject,{...(warmth()===undefined?{}:{expressionWarmth:warmth()!}),...(ordinaryText?{contextLifetimeMs:textGenerationTiming.maximumDurationMs}:{}),activityRecords:helpRecords,inferenceSessionId:context.sessionId,userInput:typeof body.userInput==='string'?body.userInput:'',audienceScope:'authenticatedSession',semanticReferences});return this.integrations&&this.localAuth?this.integrations.withLocal(context as LocalContext,compile):compile();}});
    }
    const healthQuery=healthLookupQuestion(question,conversationText);
    if(this.healthImports && history?.access.ordinarySelf() && history.access.scope.actorId===history.access.scope.effectiveUserId
       && origin==='userTurn' && !readOnlyActivity && result.runtimeSelfContext.audienceScope==='authenticatedSession'
       && healthQuery){
      const queue=this.healthImports;
      const endpointId=readSessionEndpoint(this.database,context.sessionId).endpoint?.endpointId;
      const recipientAllowed=(id:string)=>id===assistantId&&history.access.current()&&history.access.ordinarySelf()&&history.access.authorize(id)
        &&this.audiencePermits(context)&&this.personalContextAllowed(id,context.principalId)&&this.admin.calendarSourceAnswersAllowed(id,context.principalId);
      if(endpointId&&recipientAllowed(assistantId)){
        const current=result.isCurrent;
        if(this.config.inferenceProfile)result.healthContextTokens=this.config.inferenceProfile.contextLength;
        result.prepareHealth=async signal=>{
          let facts='Shared Health readings are unavailable for this question. Do not invent measurements.';
          try{
            const evidence=await queue.answer({principalId:context.principalId,endpointId,current,recipientAllowed},assistantId,healthQuery,signal,typeof body.timeZone==='string' && body.timeZone.length<=128?body.timeZone:undefined);
            facts=evidence.text;const priorCurrent=result.isCurrent;result.isCurrent=priorCurrent===current?evidence.current:()=>priorCurrent()&&evidence.current();
          }catch{if(signal.aborted||!current())throw Error('health_turn_changed');}
          result.capabilityContext=[result.capabilityContext,facts].filter(Boolean).join('\n');
        };
      }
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
  private invalidateRuntimeInputs(reason="configurationChanged",unchangedReadyProbe=false,preserveNativePreparation=false): void { this.desktop?.check();if(this.dailyPresence&&(['audienceChanged','cameraAudienceChanged','sessionHandoff','visualScopeChanged','securityChanged','profileChanged','shutdown'].includes(reason)||(reason==='readinessProbe'&&this.state!=='ready'))&&(reason!=='audienceChanged'||!this.dailyPresence.host.ownAudiencePublication()))this.dailyPresence.invalidate(); if(reason!=="readinessProbe"||!unchangedReadyProbe||this.state!=="ready"){if(!preserveNativePreparation){this.reportDedicatedCtDiagnostic('native-invalidate',reason);this.ubuntuGameBackend?.invalidate();} this.nativeObservation?.invalidate();} this.integrations?.pruneRetained(); if(reason==='shutdown')this.visualInput.close();else if(['audienceChanged','sessionHandoff','visualScopeChanged','securityChanged','profileChanged'].includes(reason)||(reason==='readinessProbe'&&this.state!=='ready'))this.visualInput.reset();this.urgentAttention?.reconcile(); this.urgentAway?.reconcile(); this.experiential?.reconcileAll(); this.providers.world?.prune(); this.conversationHistory.prune(); this.sessionHandoff?.prune(); this.roomRuntime?.prune(); this.initiativeHost.invalidate(reason==='visualScopeChanged'?'configurationChanged':reason); this.invalidateWorldInputs(); }
  private listAllowed(context:AuthContext,assistantId:unknown,endpointId?:string):boolean {
    if(this.restoreQuarantine||!this.localAuth||typeof assistantId!=='string'||this.sessionEnded(context.sessionId))return false;
    try{if(!this.localAuth.canAdminister(context as LocalContext,assistantId))return false;}
    catch(error){if(error instanceof AuthenticationError&&error.code==='administration_freshness_required')return false;throw error;}
    const endpoint=readSessionEndpoint(this.database,context.sessionId).endpoint;
    return endpoint?.privacyClass==='personal'&&(!endpointId||endpoint.endpointId===endpointId)&&this.audiencePermits(context);
  }
  /** Only live user turns on the current actor's personal desktop reach this
   * withdrawal. A phone, preview, replay or impersonation cannot change it. */
  private restrictDesktopAudience(actor:LocalContext,endpointId?:string):boolean {
    const auth=this.localAuth;
    if(!auth||!actor.effectiveContext)return false;
    auth.assertCurrent(actor,false);
    const endpoint=readSessionEndpoint(this.database,actor.sessionId).endpoint;
    if(!endpoint||!['desktopCompanion','voiceOnly'].includes(endpoint.endpointClass)||endpoint.ownership!=='personal')return false;
    if(endpointId!==undefined&&endpoint.endpointId!==endpointId)throw new AuthenticationError(409,'personal_session_scope_changed');
    if(endpoint.endpointClass==='voiceOnly'){this.personalAudienceOwner(actor).declare(this.audienceIdentity(actor),'shared',300);return true;}
    const key=this.personalAudienceKey(actor);
    if(!this.personalAudienceSessions.has(key)&&this.personalAudienceSessions.size>=1000)throw new AuthenticationError(429,'personal_session_capacity');
    this.personalAudienceSessions.add(key);
    const owner=this.personalAudienceOwner(actor);
    owner.desktopMixed(this.audienceIdentity(actor));
    return true;
  }
  private async handleRuntime(request: IncomingMessage, response: ServerResponse): Promise<void> {
    if (!this.storageReady || ["draining", "stopped"].includes(this.state)) return json(response, 503, { code: "inference_unavailable", message: "runtime inference is unavailable" });
    const authentication=this.localAuth,database=this.database;
    let context = this.requestContext(request, false); if (!context) return json(response, 401, { code: "authentication_required", message: "authentication required" });
    // Bind before reading any body bytes. A concurrent return or switch must
    // never adopt this request into the new subject, even for legacy clients.
    if(authentication){
      const reference=request.headers['x-lifestream-user-context'];
      if(reference!==undefined&&typeof reference!=='string')throw new AuthenticationError(422,'effective_context_invalid_reference');
      context=authentication.bindContext(context as LocalContext,reference);
    }
    const body = asObject(await readBody(request)); if (!body) return json(response, 422, { code: "invalid_request", message: "message body must be an object" });
    if(authentication){
      if(authentication!==this.localAuth||database!==this.database)throw new AuthenticationError(409,'effective_context_changed');
      authentication.assertCurrent(context as LocalContext,false);
      // A manual desktop share pauses personal turns across tabs. Automatic
      // uncertainty still allows a generic reply via the context-free route.
      if(body.conversationId===undefined&&(authentication.effectiveUser(context as LocalContext)!==context.principalId||
         this.personalDesktopPaused(context)&&this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).basis==='manual'))
        throw new AuthenticationError(403,'history_private_scope_required');
    }
    let history: {access:ReturnType<LifestreamServer['historyReadAccess']>;conversationId:string;turn:ReturnType<typeof bindConversationTurn>} | undefined;
    let authorized=()=>this.runtimeAuthorized(request,body.assistantId);
    let chatOnly = false;
    // Older personal clients omit the conversation identifier. Bind their
    // existing server session instead of creating an unrelated volatile thread.
    const legacyPersonal=!!authentication && body.conversationId===undefined && readSessionEndpoint(database,context.sessionId).endpoint?.endpointClass==='personalCompanion';
    if(legacyPersonal){
      const selected=database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=? AND status='active'").get(context.sessionId)?.conversation_id;
      if(!validUuid(selected))throw new AuthenticationError(403,'history_private_scope_required');
      body.conversationId=selected;
    }
    if(authentication&&body.conversationId!==undefined){
      if(this.localAuth!==authentication||this.database!==database)throw new AuthenticationError(403,'history_private_scope_required');
      authentication.assertCurrent(context as LocalContext,false);
      if(!validUuid(body.conversationId)||!validUuid(body.assistantId))throw new AuthenticationError(422,'history_invalid_request');
      const bound=context as LocalContext,access=this.historyReadAccess(bound, 'conversation');
      authentication.csrf(bound,String(request.headers['x-lifestream-csrf']??''),false);
      const conversationId=body.conversationId,assistantId=body.assistantId;
      const turn=bindConversationTurn(access,bound,assistantId,conversationId);
      chatOnly=turn.chatOnly;
      if (chatOnly && (body.inspect || body.fullPromptPreview || body.executionMode !== undefined && body.executionMode !== 'live')) {
        throw new AuthenticationError(403, 'assistant_scope_denied');
      }
      if(legacyPersonal)this.adoptSessionConversation(access,bound.sessionId,assistantId,conversationId,()=>this.runtimeAuthorized(request,assistantId));
      const {current}=turn;
      if(!current())throw new AuthenticationError(403,'history_private_scope_required');
      context=bound;history={access,conversationId,turn};authorized=current;
    }
    const cardScope=()=>listSurfaceScope(database,context as LocalContext,body.assistantId,history?.conversationId);
    let wallGuard:(()=>boolean)|undefined;
    let action:ReturnType<ListSurfaceActions['bind']>|undefined;
    if (body.listSurfaceId!==undefined || body.refreshListSurface!==undefined || body.reminderClientId!==undefined) {
      if (!this.personalLists || !authentication || !authorized() || !this.listAllowed(context,body.assistantId) ||
          history && (!history.access.ordinarySelf() || history.access.scope.actorId!==history.access.scope.effectiveUserId) ||
          body.inspect || body.fullPromptPreview || body.executionMode!==undefined && body.executionMode!=='live')
        return json(response,403,{code:'list_scope_unavailable'});
      authentication.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''));
      try {
        const command=typedListCommand(body.userInput);
        if (!command || !validUuid(body.requestId) || typeof body.timeZone!=='string' || body.timeZone.length>128 ||
            body.refreshListSurface!==undefined && body.refreshListSurface!==true)
          throw new ListCommandError('Invalid card request.');
        if ('target' in command) {
          if (typeof body.itemRevision!=='number' || !Number.isSafeInteger(body.itemRevision) || body.itemRevision<1)
            throw new ListCommandError('Open the saved list to see the current version.');
          command.revision=body.itemRevision;
        } else if (body.itemRevision!==undefined) throw new ListCommandError('Invalid card request.');
        if (body.reminderClientId!==undefined) {
          if (!validUuid(body.reminderClientId) || typeof body.listSurfaceId!=='string' ||
              typeof body.assistantId!=='string' || !this.reminderDisplays || !this.reminderHost ||
              body.refreshListSurface!==undefined) throw new ListCommandError('Refresh this reminder.');
          wallGuard=await this.reminderDisplays.actionGuard(database,this.reminderHost,{
            sessionId:context.sessionId,owner:context.principalId,assistantId:body.assistantId,
            clientId:body.reminderClientId,surfaceId:body.listSurfaceId
          },command);
          authentication.assertCurrent(context as LocalContext,false);
          if (!wallGuard?.() || database!==this.database || authentication!==this.localAuth ||
              !authorized() || !this.listAllowed(context,body.assistantId)) throw new ListCommandError('Refresh this reminder.');
        } else {
        if (!validUuid(body.listSurfaceId)) throw new ListCommandError('Open the saved list again.');
        const binding=cardScope();
        action=this.listActions.bind(database,binding,body.listSurfaceId,command,body.requestId,
          body.timeZone,this.listClock(),body.refreshListSurface===true);
        if (body.refreshListSurface===true) {
          const reply=action.read(),interactionId=randomUUID();
          if (!authorized() || !this.listAllowed(context,body.assistantId))
            return json(response,403,{code:'list_scope_unavailable'});
          this.listActions.issue(binding,reply.messages,action.source,this.listClock());
          response.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store'});
          for(const [event,data] of [
            ['interaction.started',{interactionId,sessionId:context.sessionId,assistantId:body.assistantId,textDeliveryVersion:1}],
            ['message.delta',{interactionId,text:reply.text}],
            ['message.surface',{interactionId,messages:reply.messages,originalOperation:action.confirmed?'saved':'unconfirmed'}],
            ['interaction.completed',{interactionId}]
          ])response.write('event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n');
          response.end();
          return;
        }
        }
      } catch(error) {
        if (!(error instanceof ListCommandError)) throw error;
        // This rejection precedes reservation and the command transaction.
        return json(response,409,{code:'list_card_stale',message:error.message});
      }
    }
    if(authentication&&declaresMixedAudience(body.userInput)&&!body.inspect&&!body.fullPromptPreview&&(body.executionMode===undefined||body.executionMode==='live')){
      if(authentication!==this.localAuth||database!==this.database||!authorized())throw new AuthenticationError(403,'personal_session_scope_required');
      const actor=authentication.bindContext(context as LocalContext,request.headers['x-lifestream-user-context']);
      authentication.csrf(actor,String(request.headers['x-lifestream-csrf']??''),false);
      if(this.restrictDesktopAudience(actor)){
        // Acknowledge the privacy control without preparing a prompt, retaining
        // the declaration as a conversation turn or invoking any provider.
        const interactionId=randomUUID();
        response.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store'});
        for(const [event,data] of [
          ['interaction.started',{interactionId,sessionId:actor.sessionId,assistantId:body.assistantId,textDeliveryVersion:1}],
          ['message.delta',{interactionId,text:'Mixed company. Private conversation is paused.'}],
          ['interaction.completed',{interactionId}]
        ])response.write('event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n');
        response.end();
        return;
      }
    }
    const reservation=reserveText(this.conversationDelivery,body,history,context.sessionId);
    if(reservation?.reply)return json(response,reservation.reply.status,reservation.reply.body);
    const delivery=reservation?.turn;
    const messageAudit=authentication&&history&&(!reservation||reservation.turn)?
      administrationAttempt(authentication,context as LocalContext,'/api/runtime/v1/messages',body):undefined;
    delete body.deliveryPin;delete body.retryRevision;
    try{
    let command=this.personalLists?typedListCommand(body.userInput):null;
    const delimited=this.personalLists?explicitListBatch(body.userInput):null;let batchClarification=false;const explicitWrite=explicitListWrite(body.userInput);let explicitTarget:string|undefined;
    const contextual=this.personalLists&&contextualListRead(body.userInput);
    if((action||body.itemRevision!==undefined)&&!command)return json(response,422,{code:'invalid_item_revision'});
    if(contextual){
      if(!this.localAuth||!this.listAllowed(context,body.assistantId)||!authorized()||(history&&!history.access.ordinarySelf())||body.inspect||body.fullPromptPreview||body.executionMode!==undefined&&body.executionMode!=='live')return json(response,403,{code:'list_scope_unavailable'});
      this.localAuth.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''));
      const preceding=this.conversationPort(body.assistantId as string,typeof body.relationshipId==='string'?body.relationshipId:undefined,context,true,history)?.lastList?.();
      if(preceding)command={kind:'show',list:preceding};
    }
    const listKey=typeof body.requestId==='string'&&body.requestId.length>0&&body.requestId.length<=128?body.requestId:undefined;
    const zone=typeof body.timeZone==='string'?body.timeZone:'';
    const permitsNatural=()=>!action&&this.personalLists&&!!listKey&&typeof body.userInput==='string'&&body.userInput.length<=8000&&body.userInput.trim().length>0&&(!history||history.access.ordinarySelf()&&history.access.scope.actorId===history.access.scope.effectiveUserId)&&body.itemRevision===undefined&&(body.executionMode===undefined||body.executionMode==='live')&&!body.inspect&&!body.fullPromptPreview&&authorized()&&this.listAllowed(context,body.assistantId);
    const naturalDigest=typeof body.userInput==='string'?naturalListDigest(body.assistantId,body.userInput,zone):'';
    let replay:ReturnType<typeof naturalListReplay>;
    if((!command&&!contextual||delimited)&&permitsNatural()){
      try{this.localAuth!.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''));replay=naturalListReplay(this.database,context.principalId,listKey!,naturalDigest,zone,this.listClock());}
      catch(error){if(error instanceof ListCommandError)return json(response,409,{code:'list_operation_failed',message:error.message});throw error;}
    }

    if(delimited&&!replay){
      if(!permitsNatural())return json(response,403,{code:'list_scope_unavailable'});
      if(!delimited.titles)return json(response,422,{code:'list_operation_failed',message:'The items were not saved. Use separate numbered or bullet items.'});
      const list=delimited.reference?this.conversationPort(body.assistantId as string,typeof body.relationshipId==='string'?body.relationshipId:undefined,context,true,history)?.lastList?.():delimited.list;
      if(list)command={kind:'batch',list,titles:delimited.titles};else batchClarification=true;
    }
    if(!command&&!replay&&!contextual&&!delimited&&explicitWrite&&permitsNatural()){
      const last=this.conversationPort(body.assistantId as string,typeof body.relationshipId==='string'?body.relationshipId:undefined,context,true,history)?.lastList?.();
      explicitTarget=resolveListWriteTarget(database,context.principalId,explicitWrite,last);if(!explicitTarget)batchClarification=true;
    }
    if(command||replay||contextual||batchClarification){
      if((history&&(!authorized()||!history.access.ordinarySelf()||history.access.scope.actorId!==history.access.scope.effectiveUserId))||!this.localAuth||!this.listAllowed(context,body.assistantId)
        || body.executionMode!==undefined && body.executionMode!=='live' || body.inspect || body.fullPromptPreview)
        return json(response,403,{code:'list_scope_unavailable'});
      this.localAuth.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''));
      if(body.itemRevision!==undefined){
        if(!command||!('target' in command)||typeof body.itemRevision!=='number'||!Number.isSafeInteger(body.itemRevision)||body.itemRevision<1||!validUuid(command.target))return json(response,422,{code:'invalid_item_revision'});
        command.revision=body.itemRevision;
      }
      const interactionId=delivery?.turnId??randomUUID();
      try{
        if(response.destroyed||request.aborted)return;
        if(!authorized())return json(response,403,{code:'history_private_scope_required'});
        delivery?.admit();
        if(wallGuard&&!wallGuard())throw new ListCommandError('Refresh this reminder.');
        const attachDelivery=command&&!replay&&!(command.kind==='remind'&&!command.cue&&!command.clock)
          ?delivery?.list(command.kind):undefined;
        const zone=typeof body.timeZone==='string'?body.timeZone:'';
        const reply=replay??(command?personalListReply(this.database,context.principalId,command,
          typeof body.requestId==='string'?body.requestId:interactionId,zone,this.listClock(),action?.requestDigest??(delimited?naturalDigest:undefined),
          undefined,wallGuard?tx=>{
            attachDelivery?.(tx);
            // Only a pre-write check can expect the original item revision.
            if(!wallGuard?.())throw new ListCommandError('Refresh this reminder.');
          }:attachDelivery):{text:batchClarification?'Which saved list should I add these items to?':'Which saved list would you like to open?',messages:null});
        action?.commit();
        if(response.destroyed)return;
        if(!authorized()||!this.listAllowed(context,body.assistantId))return json(response,403,{code:'history_private_scope_required'});
        const {text,messages}=reply;
        if(messages)this.listActions.issue(cardScope(),messages,interactionId,this.listClock());const listPresentation='listPresentation' in reply?reply.listPresentation:undefined;
        const dialogue=this.conversationPort(body.assistantId as string,typeof body.relationshipId==='string'?body.relationshipId:undefined,context,true,history);
        if((!replay||delivery)&&typeof body.userInput==='string'){
          // Keep the exact command in the operation receipt. A bound button
          // is a choice, so the transcript can omit the internal target ID.
          let prompt=body.userInput;
          if(action||wallGuard){
            if(command?.kind==='done')prompt='Mark this item done';
            if(command?.kind==='reopen')prompt='Reopen this item';
            if(command?.kind==='snooze')prompt='Snooze this reminder for '+command.value+' minutes';
          }
          dialogue?.remember({interactionId,role:'user',text:prompt});
          observeConversation(dialogue,{interactionId,role:'user',modality:'text',state:'completed',text:prompt});
        }

        response.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store'});
        for(const [event,data] of [['interaction.started',{interactionId,sessionId:context.sessionId,assistantId:body.assistantId,textDeliveryVersion:1}],['message.delta',{interactionId,text,...(listPresentation?{listPresentation}:{})}],...(messages?[['message.surface',{interactionId,messages}]]:[]),['interaction.completed',{interactionId}]]){
          response.write('event: '+event+'\ndata: '+JSON.stringify(data)+'\n\n');
        }
        if(!replay||delivery){dialogue?.remember({interactionId,role:'assistant',text,observation:'emitted'});observeConversation(dialogue,{interactionId,role:'assistant',modality:'text',state:'completed',text});}
        if(!replay&&'list' in reply&&reply.list&&authorized()&&database.connection.prepare('SELECT 1 FROM personal_lists WHERE owner=? AND name=?').get(context.principalId,reply.list))try{dialogue?.rememberList?.(interactionId,reply.list);if(history&&history.access.current())rememberListSurface(database,history.access.repository,history.access.scope,history.conversationId,interactionId,reply.list,listPresentation);}catch{/* A retained reference is optional, never bypass policy. */}
        response.end();
      }catch(error){delivery?.close('failed');return json(response,409,{code:'list_operation_failed',message:error instanceof ListCommandError?error.message:'List operation failed.'});}
      return;
    }
    if(this.providers.providers.inference?.status!=='healthy')return json(response,503,{code:'inference_unavailable'});
    delete body.preparedTurnBinding; delete body.preparedVisualContext; delete body.visualSelection; delete body.preparedRelationshipContext; delete body.profileProjection; delete body.runtimeSelfContext; delete body.memory; delete body.world; delete body.preparedWorldContext; delete body.capabilities;
    // Typed text does not establish a negotiated physical/logical endpoint.
    body.endpointId = null;
    let prepared: HostRuntimeInput; try { prepared = this.prepareRuntimeInput(body, context, "inactive", "none", authorized,'userTurn',history); } catch { return json(response, 404, { code: "relationship_not_found", message: "relationship context is unavailable for this authenticated subject" }); }
    if(delivery)prepared.delivery=delivery;
    if(!chatOnly&&!body.inspect&&!body.fullPromptPreview&&typeof body.assistantId==='string'&&(!history||history.access.ordinarySelf()))this.attachGrounded(prepared,{principalId:context.principalId,sessionId:context.sessionId,assistantId:body.assistantId,...(typeof body.relationshipId==='string'?{relationshipId:body.relationshipId}:{})},String(body.userInput));
    if(body.inspect===true || body.fullPromptPreview===true) {
      const adminContext=this.requestContext(request,true);if(!adminContext)return json(response,401,{code:"administration_session_required"});
      if(this.localAuth)this.localAuth.csrf(adminContext as LocalContext,String(request.headers["x-lifestream-csrf"]??""));
      prepared.inspection={fullPromptPreview:body.fullPromptPreview===true};
    }
    if(permitsNatural())prepared.issueListSurface=(interactionId,messages)=>{
      if(permitsNatural()&&prepared.isCurrent())this.listActions.issue(cardScope(),messages,interactionId,this.listClock());
    };
    if(permitsNatural())prepared.persistListSurface=(interactionId,list,presentation)=>{if(authorized()&&database.connection.prepare('SELECT 1 FROM personal_lists WHERE owner=? AND name=?').get(context.principalId,list)){prepared.conversation?.rememberList?.(interactionId,list);if(history?.access.current())rememberListSurface(database,history.access.repository,history.access.scope,history.conversationId,interactionId,list,presentation);}};
    const uiRuntime=this.assistantUiRuntime;
    // Only an explicit, currently admitted task can replace this turn's
    // advertised UI tool set. An observation cannot chain to any other tool.
    const hosted=(()=>{
      if(!uiRuntime||!history||!this.desktop||typeof body.assistantId!=='string'||body.inspect||body.fullPromptPreview||
        body.executionMode!==undefined&&body.executionMode!=='live'||history.access.session.endpoint?.endpointClass!=='desktopCompanion')return;
      try{
        if(this.desktopConfig?.trustedProxy(request))return this.desktop.tool(this.desktopCaller(request,false),body.assistantId);
      }catch{/* A missing optional activity cannot replace conversation authentication. */}
    })();
    if(hosted){
      const existing=prepared.isCurrent;
      prepared.isCurrent=()=>existing()&&hosted.current();
      prepared.assistantUiTurn={names:[hosted.name],execute:async(call,signal)=>{
        if(call.name!==hosted.name||!hosted.current()||!prepared.isCurrent()||!authorized())throw Error('Desktop task scope changed');
        authentication!.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''),false);
        // A tool response can be an observation or a request for
        // permission. Only the workspace owner's receipt can settle a write.
        const step=history?.access.ordinarySelf()?delivery?.desktopStep(call.id):undefined;
        return hosted.execute(call.args,signal,step);
      }};
    }else if(uiRuntime){
      const uiNames:import('@lifestream/runtime/inference').AssistantUiToolName[]=['use_virtual_computer'];
      if(process.env.LIFESTREAM_ASSISTANT_DOCUMENT_ORIGINS?.trim())uiNames.push('browse_document');
      const uiCurrent=()=>!!authentication&&this.localAuth===authentication&&this.database===database&&
        (!history||history.access.ordinarySelf()&&history.access.scope.actorId===history.access.scope.effectiveUserId)&&
        !body.inspect&&!body.fullPromptPreview&&(body.executionMode===undefined||body.executionMode==='live')&&
        authorized()&&this.listAllowed(context,body.assistantId)&&prepared.isCurrent();
      if(uiNames.length&&uiCurrent()){
        authentication!.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''),false);
        const configuredOrigins=new Set((process.env.LIFESTREAM_ASSISTANT_DOCUMENT_ORIGINS??'').split(',').map(value=>value.trim()));
        const approvedDocumentOrigins=[...new Set([...String(body.userInput).matchAll(/https:\/\/[^\s<>"']+/g)].flatMap(match=>{
          try{const url=new URL(match[0]);return configuredOrigins.has(url.origin)?[url.origin]:[];}catch{return [];}
        }))];
        const uiScope={principalId:context.principalId,sessionId:context.sessionId,approvedDocumentOrigins};

        prepared.assistantUiTurn={names:uiNames,execute:async(call,signal)=>{
          signal.throwIfAborted();if(!uiCurrent())throw Error('Assistant UI scope changed');
          authentication!.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''),false);
          const operation=call.name==='use_virtual_computer'&&call.args.action!=='observe'?delivery?.activity(call.id):undefined;
          const result=await uiRuntime(call.name,call.args,{...uiScope,signal,...(operation?{operationId:operation.id}:{})});
          signal.throwIfAborted();if(!uiCurrent())throw Error('Assistant UI scope changed');
          if(!result.startsWith('Error:'))operation?.commit();
          return result;
        }};
      }
    }
    const requiredWrite=!!explicitWrite&&!!explicitTarget;
    if(!hosted&&permitsNatural()&&requiredWrite){prepared.personalListMode='required';prepared.personalListReplay=()=>{if(!permitsNatural()||!prepared.isCurrent()||this.database!==database||this.localAuth!==authentication)throw new ListCommandError('List scope changed.');return naturalListReplay(database,context.principalId,listKey!,naturalDigest,zone,this.listClock());};}
    if(!hosted&&permitsNatural()&&!nonActionListRequest(body.userInput)&&(!explicitWrite||explicitTarget))prepared.personalList=input=>{
      if(!permitsNatural()||!prepared.isCurrent()||this.database!==database||this.localAuth!==authentication)throw new ListCommandError('List scope changed.');
      this.localAuth!.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''));
      const prior=requiredWrite?prepared.personalListReplay?.():undefined;if(prior)return prior;
      let command:ReturnType<typeof parseNaturalList>;try{command=parseNaturalList(input);if(requiredWrite&&(command.kind!=='batch'||explicitWrite?.count!==undefined&&command.titles.length!==explicitWrite.count))throw new ListCommandError('The specified number of items was not supplied.');}catch(error){if(requiredWrite)throw new ListItemsNotSavedError();throw error;}
      if(explicitTarget)command.list=explicitTarget;
      const attach=delivery?.list(command.kind);
      return personalListReply(database,context.principalId,command,listKey!,zone,this.listClock(),naturalDigest,undefined,attach);
    };
    body.endpointId = prepared.endpointId ?? null;
    if (prepared.preparedRelationshipContext) body.preparedRelationshipContext = prepared.preparedRelationshipContext;
    const disconnected = new AbortController(); response.once("close", () => { if (!response.writableEnded) disconnected.abort(); });
    const fence = { sessionId:context.sessionId, current: () => prepared.isCurrent(), abort: () => disconnected.abort() }; this.runtimeFences.add(fence);
    const releaseHealth=prepared.prepareHealth?this.healthImports?.holdFeedPublication():undefined;
    const releaseDiscovery=this.admin.discovery.foregroundStarted();
    const initiativeOwner=typeof body.assistantId==="string"?this.admin.initiativeOwner(body.assistantId,typeof body.relationshipId==="string"?body.relationshipId:undefined,context.principalId):undefined;
    const releaseInitiative=this.initiativeHost.foregroundStarted();
    if(history&&typeof body.assistantId==='string'){
      const {access,conversationId}=history,provider=this.providers.inference;
      const onReplyCompleted=bindFirstExchangeTitle({repository:access.repository,database:access.database,scope:access.scope,conversationId,assistantId:body.assistantId,sessionId:context.sessionId,endpointId:prepared.endpointId??null,provider,providerCurrent:()=>this.providers.inference===provider&&this.providers.providers.inference?.status==='healthy',ordinarySelf:access.ordinarySelf,current:()=>authorized()&&prepared.isCurrent(),signal:disconnected.signal});
      if(onReplyCompleted)prepared.onReplyCompleted=onReplyCompleted;
    }
    const inferenceHealth = this.providers.providers.inference;
    const contextRef=(context as LocalContext).contextRef;
    if(history&&contextRef&&validUuid(body.requestId)&&request.headers['x-lifestream-text-progress']==='1')
      prepared.textProgress=this.textProgress.reserve({actorId:context.principalId,sessionId:context.sessionId,contextRef},
        body.requestId,()=>!disconnected.signal.aborted&&authorized()&&prepared.isCurrent(),()=>disconnected.abort());
    try {
      delivery?.admit();
      if(initiativeOwner&&!disconnected.signal.aborted&&authorized()&&prepared.isCurrent())
        this.initiativeHost.replyObserved(initiativeOwner.scope,context.sessionId);
      await streamMessage(response, this.providers.inference, body, context.sessionId, disconnected.signal, { profile: this.config.profile, implementation: inferenceHealth?.implementation ?? "unavailable", model: this.config.inferenceProfile?.servedModelName ?? this.config.providers.inference, revision: this.config.inferenceProfile?.modelRevision ?? inferenceHealth?.revision ?? "workspace", fixture: inferenceHealth?.fixture ?? false }, prepared.runtimeSelfContext, prepared); }
    finally { prepared.releaseWorld?.(); prepared.textProgress?.retire();releaseHealth?.(); releaseInitiative(); releaseDiscovery(); this.runtimeFences.delete(fence); }
    }finally{
      // The canonical timeline trigger settles a completed or partial reply.
      // Without that observation, no transport close can manufacture success.
      delivery?.close(response.destroyed&&!response.writableEnded?'interrupted':response.statusCode>=400?'refused':'uncertain');
      if(messageAudit){
        let observed:'completed'|'failed'|'interrupted'|'unknown'='unknown';
        if(history&&delivery&&authorized())try{
          const entry=history.access.repository.entryForTurn(history.access.scope,history.conversationId,delivery.turnId,'assistant');
          if(entry?.state==='completed'||entry?.state==='interrupted'||entry?.state==='failed')observed=entry.state;
        }catch{/* Recording uncertainty cannot republish retired content. */}
        messageAudit(response.statusCode,{},response.statusCode>=400?undefined:observed);
      }
    }
  }
  private initiativeAudio(sessionId:string):AudioSession|undefined{const targets=[...this.audioSessions].filter(s=>s.belongsTo(sessionId)&&s.outputConnected);return targets.length===1?targets[0]:undefined;}
  /** Diagnostic counts cover only the already authorized selecting session. */
  private reportHistorySelectionBusy(sessionId:string,audioLeaseHeld:boolean,audioSocketHeld:boolean):void{
    try{
      const counts={audioSessionCount:0,runtimeFenceCount:0,closedAudioSessions:0,transportOpenAudioSessions:0,requestBoundAudioSessions:0,workPendingAudioSessions:0,outputPendingAudioSessions:0};
      const add=(key:keyof typeof counts)=>{counts[key]=Math.min(1024,counts[key]+1);};
      for(const audio of this.audioSessions){if(!audio.belongsTo(sessionId))continue;add('audioSessionCount');const state=audio.historyBlockingStatus;
        if(state.closed)add('closedAudioSessions');if(state.transportOpen)add('transportOpenAudioSessions');if(state.requestBound)add('requestBoundAudioSessions');if(state.workPending)add('workPendingAudioSessions');if(state.outputPending)add('outputPendingAudioSessions');}
      for(const fence of this.runtimeFences)if(fence.sessionId===sessionId)add('runtimeFenceCount');
      console.warn(JSON.stringify({event:'history_selection_busy',version:1,cause:audioLeaseHeld?'audio_lease':audioSocketHeld?'audio_session':'runtime_fence',audioLeaseHeld,...counts}));
    }catch{/* Diagnostics cannot change the original rejection or resource state. */}
  }
  private endpointAudioAvailable(endpoint:ReturnType<typeof readSessionEndpoint>['endpoint']):boolean {
    if(!endpoint)return true;
    if(endpoint.health!=='healthy')return false;
    if(endpoint.endpointClass!=='voiceOnly')return true;
    return endpoint.inputModalities.includes('audio')&&endpoint.outputModalities.includes('audio')&&
      !!this.providers.stt&&!!this.providers.tts&&this.providers.providers.stt?.status==='healthy'&&this.providers.providers.tts?.status==='healthy';
  }
  private audioLeaseAvailable(sessionId:string):boolean{if(this.sessionHandoff?.audioBlocked(sessionId))return false;const lease=this.audioOwnership.currentLease(sessionId);return !lease||!this.audioOwnership.owns(lease);}
  private audioLease(request:IncomingMessage,sessionId:string,endpointId:string,deadlineAt:string,authorized=()=>!!this.requestContext(request,false)){
    const snapshot=readSessionEndpoint(this.database,sessionId),ownedEndpoint=snapshot.endpoint?.endpointId??endpointId;
    if(!authorized()||this.sessionHandoff?.audioBlocked(sessionId)||this.sessionEnded(sessionId)||this.state!=="ready"||!this.endpointAudioAvailable(snapshot.endpoint)||snapshot.endpoint&&snapshot.endpoint.endpointId!==endpointId)throw new Error("Audio output scope is unavailable");
    let lease=this.audioOwnership.acquire(sessionId,ownedEndpoint,randomUUID(),deadlineAt);
    return {current:()=>{const next=readSessionEndpoint(this.database,sessionId);return authorized()&&!this.sessionEnded(sessionId)&&this.state==="ready"&&this.endpointAudioAvailable(next.endpoint)&&next.revision===snapshot.revision&&next.endpoint?.endpointId===snapshot.endpoint?.endpointId&&this.audioOwnership.owns(lease);},qualifyProgress:()=>{const next=readSessionEndpoint(this.database,sessionId);if(!authorized()||this.sessionEnded(sessionId)||this.state!=="ready"||!this.endpointAudioAvailable(next.endpoint)||next.revision!==snapshot.revision||next.endpoint?.endpointId!==snapshot.endpoint?.endpointId)return false;const renewed=this.audioOwnership.renew(lease,new Date(Date.now()+textGenerationTiming.noProgressMs).toISOString());if(!renewed)return false;lease=renewed;return true;},release:()=>{this.audioOwnership.release(lease);}};
  }
  /** Admit only a current server-owned empty session identity, never a lost
   * conversation with privacy evidence. This does not import old transcript. */
  private adoptSessionConversation(access:ReturnType<LifestreamServer['historyReadAccess']>, sessionId:string, assistantId:string, conversationId:string, runtimeCurrent:()=>boolean):void {
    const journal=this.conversationRecoveryJournal;
    const admit=()=>{
      try {
        if (!journal || this.conversationRecoveryJournal!==journal || !runtimeCurrent() || !access.current() || !access.authorize(assistantId)) return false;
        if (access.database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=? AND status='active'").get(sessionId)?.conversation_id!==conversationId) return false;
        if (journal.snapshot().intents.some(intent=>intent.conversationId===conversationId)) return false;
        for (const table of ['conversation_timeline','conversation_content_fences','conversation_message_clock','conversation_forks']) {
          if (access.database.connection.prepare(`SELECT 1 FROM ${table} WHERE conversation_id=? LIMIT 1`).get(conversationId)) return false;
        }
        return access.current();
      } catch {return false;}
    };
    if (access.database.connection.prepare('SELECT 1 FROM conversation_catalog WHERE conversation_id=?').get(conversationId)) return;
    if (!admit()) throw new AuthenticationError(403,'history_private_scope_required');
    access.repository.adopt(access.scope,assistantId,conversationId,new Date().toISOString(),admit);
  }
  /** Bind voice to the same current authorized catalog as ordinary typed turns.
   * Unselected legacy audio remains volatile; no old transcript is backfilled. */
  private attachGrounded(prepared:HostRuntimeInput,scope:GroundedTurnScope,userText:string){
    // The disabled host has no source operation to prepare for ordinary turns.
    // An affirmative external request must not become a private Health read.
    if(!this.groundedResearchConfig&&!this.groundedTurn){if(!requiresDisabledPublicEvidence(userText))return;delete prepared.prepareHealth;}
    const port=this.groundedForScope(scope);if(port)prepared.groundedTurn=port;
  }
  private groundedForScope(scope:GroundedTurnScope):GroundedTurnPort|undefined{
    const override=this.groundedTurn?.(scope);if(override)return override;
    const config=this.groundedResearchConfig,composition=this.groundedResearch,provider=this.providers.inference,registry=this.providers,admin=this.admin;
    if(!provider)return;
    if(!config)return createDisabledGroundedResearchPort();
    if(!composition)return createGroundedResearchPort({topics:[],provider,scope:{assistantId:scope.assistantId,sessionId:scope.sessionId},authority:()=>null,lookup:async()=>[]});
    return composition.forScope({assistantId:scope.assistantId,sessionId:scope.sessionId},provider,topic=>{
      if(this.providers!==registry||this.admin!==admin||this.state!=='ready')return null;
      const authority=admin.researchAuthority(scope,topic,config);if(!authority)return null;
      const original=authority.current;
      return {...authority,current:()=>this.providers===registry&&this.admin===admin&&this.state==='ready'&&original()};
    },this.researchSchemaPlan?groundedLibraryPorts(admin.discovery.repository.research):undefined);
  }
  private readonly voiceReaders=new VoiceReaders<ReturnType<LifestreamServer['historyReadAccess']>>();
  private async prepareAudioRuntimeInput(input:{assistantId?:string;relationshipId?:string;userInput:string;endpointId:string;submissionId?:string},request:IncomingMessage,local:LocalContext|undefined,reference:string|null,sessionId:string,principalId:string,voiceDebug=false,checkpoint?:VoicePreparation):Promise<HostRuntimeInput>{
    const auth=this.localAuth,database=this.database;
    const legacy=()=>this.prepareRuntimeInput(input,local??{principalId,sessionId,expiresAt:"2999-01-01T00:00:00.000Z",origin:originFor(request)},"activeForSession","sessionEndpoint",()=>this.localAuth?this.runtimeAuthorized(request,input.assistantId):true);
    if(!auth||!local){const prepared=legacy();if(input.assistantId)this.attachGrounded(prepared,{principalId,sessionId,assistantId:input.assistantId,...(input.relationshipId?{relationshipId:input.relationshipId}:{})},input.userInput);return prepared;}
    const selected=database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=? AND status='active'").get(local.sessionId)?.conversation_id;
    if(selected===null||selected===undefined)throw new AuthenticationError(403,'history_private_scope_required');
    if(!validUuid(selected)||!validUuid(input.assistantId))throw new AuthenticationError(422,'history_invalid_request');
    const assistantId=input.assistantId,conversationId=selected;
    auth.assertCurrent(local,false);
    const bound=auth.bindContext(local,reference??undefined);
    const access=this.voiceReaders.select(local,bound,auth,database,this.durableConversations,()=>this.historyReadAccess(bound,'conversation'));
    const turn=bindConversationTurn(access,bound,assistantId,conversationId),{current,chatOnly}=turn;
    // Older managed clients can adopt a previously unregistered session.
    // Use-only clients must select an existing personal chat through History.
    if(!chatOnly)this.adoptSessionConversation(access,bound.sessionId,assistantId,conversationId,()=>this.runtimeAuthorized(request,assistantId));
    if(!current())throw new AuthenticationError(403,'history_private_scope_required');
    const delivery=this.conversationDelivery&&input.submissionId?reserveVoice(access,bound.sessionId,conversationId,assistantId,input.submissionId,input.endpointId,input.userInput,turn):undefined;
    try{
    if(checkpoint){
      await checkpoint.serviceInput();
      if(!current()||checkpoint.signal.aborted)throw new AuthenticationError(403,'history_private_scope_required');
    }
    const prepared=this.prepareRuntimeInput(input,bound,"activeForSession","sessionEndpoint",current,'userTurn',{access,conversationId}),provider=this.providers.inference;
    if(delivery){delivery.admit();prepared.delivery=delivery;}
    if(this.personalLists)prepared.issueListSurface=(turnId,messages)=>{
      if(current() && access.ordinarySelf() && this.listAllowed(bound,assistantId,input.endpointId))
        this.listActions.issue(listSurfaceScope(database,bound,assistantId,conversationId),messages,turnId,this.listClock());
    };
    const onReplyCompleted=bindFirstExchangeTitle({repository:access.repository,database:access.database,scope:access.scope,conversationId,assistantId,sessionId:bound.sessionId,endpointId:prepared.endpointId??null,provider,providerCurrent:()=>this.providers.inference===provider&&this.providers.providers.inference?.status==='healthy',ordinarySelf:access.ordinarySelf,current:()=>current()&&prepared.isCurrent()});
    if(onReplyCompleted)prepared.onReplyCompleted=onReplyCompleted;
    if (voiceDebug && reference && access.ordinarySelf()) {
      Object.assign(prepared,{voiceDebugCurrent:()=>current() && access.ordinarySelf()});
    }
    if(!chatOnly&&access.ordinarySelf())this.attachGrounded(prepared,{principalId,sessionId,assistantId,...(input.relationshipId?{relationshipId:input.relationshipId}:{})},input.userInput);
    return prepared;
    }catch(error){delivery?.close(checkpoint?.signal.aborted?'interrupted':'failed');throw error;}
  }
  private async handleAudioUpgrade(request: IncomingMessage, socket: Duplex, head: Buffer): Promise<void> { let browserOrigin:string|undefined;try{browserOrigin=normalizeLoopbackBrowserRequest(request,this.localOrigin,this.loopbackBrowserOrigin,true);}catch{socket.destroy();return;} const url = new URL(request.url ?? "/", `http://${request.headers.host ?? "localhost"}`); if (url.pathname !== "/api/runtime/v1/audio") { socket.destroy(); return; } if (this.config.authority.authentication !== "fixture" && !this.localAuth) { socket.destroy(); return; } const headerReference=request.headers['x-lifestream-user-context'],queryReference=url.searchParams.get('userContextRef');if(headerReference!==undefined&&typeof headerReference!=='string'||typeof headerReference==='string'&&queryReference!==null&&headerReference!==queryReference){socket.destroy();return;}const userContextReference=typeof headerReference==='string'?headerReference:queryReference; const origin = browserOrigin??originFor(request); const queryOrigin = url.searchParams.get("origin"); if (queryOrigin && queryOrigin !== origin) { socket.destroy(); return; } let localContext: LocalContext | undefined; if (this.localAuth) { try { this.assertLocalRequest(request, true); localContext = this.requestContext(request, false) as LocalContext | undefined;if(localContext)localContext=this.localAuth.bindContext(localContext,userContextReference??undefined); } catch { socket.destroy(); return; } if (!localContext) { socket.destroy(); return; } } const sessionId = localContext?.sessionId ?? url.searchParams.get("fixtureSession"); const principalId = localContext?.principalId ?? url.searchParams.get("fixturePrincipal"); if (!sessionId || !principalId || !validUuid(sessionId)||this.sessionEnded(sessionId)) { socket.destroy(); return; } if (!this.providers.stt || !this.providers.inference || !this.providers.tts || this.health.status !== "ready") { socket.destroy(); return; } this.audioServer.handleUpgrade(request, socket, head, (webSocket) => { audit.bindSocket(webSocket,request,()=>this.auditEnrollment(localContext),()=>this.auditDiscovery(localContext),()=>configuredProviderOriginClassifier(this.config.inferenceProfile?.endpoint,this.config.ttsProfile?.endpoint));const session = new AudioSession(webSocket, { interactiveInput:()=>this.desktop?.humanInputActive===true,conversationDelivery:this.conversationDelivery,acknowledgmentPolicy:this.acknowledgmentPolicy, stt: this.providers.stt!, inference: this.providers.inference!, tts: this.providers.tts!, prepareSpokenList:(input,interactionId,command)=>{
      const actor=localContext,db=this.database,auth=this.localAuth,verify=this.verifiedListSpeaker;
      if (!this.personalLists || !actor || !auth || !verify || actor.effectiveContext?.effectiveUserId!==actor.principalId) return;
      const selected=()=>db.connection.prepare("SELECT conversation_id FROM sessions WHERE id=? AND status='active'").get(sessionId)?.conversation_id;
      const conversationId=selected();
      if (!validUuid(conversationId)) return;
      return prepareVerifiedList({db,verify,command,principalId:actor.principalId,now:this.listClock,
        turn:{sessionId,endpointId:input.endpointId,audioInputId:input.audioInputId,interactionId},
        authority:()=>this.state==='ready' && this.database===db && this.localAuth===auth &&
          this.verifiedListSpeaker===verify && selected()===conversationId && input.sessionId===sessionId &&
          readSessionEndpoint(db,sessionId).revision===input.expectedSessionRevision &&
          this.listAllowed(actor,input.assistantId,input.endpointId)
      });
    }, canReviewList:input=>{
      const actor=localContext;
      if (!actor || !this.localAuth || actor.effectiveContext?.effectiveUserId!==actor.principalId) return false;
      try {
        const endpoint=readSessionEndpoint(this.database,sessionId);
        return !!input.assistantId && this.localAuth.canUseAssistant(actor,input.assistantId) &&
          endpoint.revision===input.expectedSessionRevision && endpoint.endpoint?.endpointId===input.endpointId &&
          endpoint.endpoint.privacyClass==='personal' && this.audiencePermits(actor);
      } catch { return false; }
    }, restrictAudience:(transcript,input)=>!!localContext&&declaresMixedAudience(transcript)&&this.restrictDesktopAudience(localContext,input.endpointId),
    ...(this.speechTiming?{speechTiming:this.speechTiming}:{}),
    resolveVoice:input=>this.resolveSavedVoice(input.assistantId), acknowledgment:input=>input.assistantId&&input.voiceSettings===undefined?this.acknowledgments.eligible(input.assistantId):null, ...(this.localAuth ? {inputCurrent:(input:{expectedSessionRevision:number;endpointId:string;assistantId?:string;voiceSettings?:unknown})=>{
      const current=readSessionEndpoint(this.database,sessionId);
      if(this.state!=='ready'||!localContext||!this.localAuth||this.sessionEnded(sessionId)||
        current.revision!==input.expectedSessionRevision||current.endpoint?.endpointId!==input.endpointId||
        !current.endpoint.inputModalities.includes('audio')||!validUuid(input.assistantId))return false;
      const grant=conversationGrant(this.localAuth,localContext,input.assistantId);
      if(grant==='chat')return input.voiceSettings===undefined&&this.audiencePermits(localContext);
      return grant==='manage'&&this.runtimeAuthorized(request,input.assistantId);
    }} : {}), foregroundStarted:()=>{
      const releaseDiscovery=this.admin.discovery.foregroundStarted(),releaseInitiative=this.initiativeHost.foregroundStarted();
      const capacity=this.reserveForSpeech();
      return ()=>{capacity();releaseInitiative();releaseDiscovery();};
    }, userTurnAdmitted:input=>{
      if(!input.assistantId)return;
      const owner=this.admin.initiativeOwner(input.assistantId,input.relationshipId,principalId);
      if(owner)this.initiativeHost.replyObserved(owner.scope,sessionId);
    }, outputLease:(endpointId,deadlineAt)=>this.audioLease(request,sessionId,endpointId,deadlineAt,()=>this.localAuth?!!this.requestContext(request,false):this.config.authority.authentication==="fixture"), prepare: (input,checkpoint) => this.prepareAudioRuntimeInput(input,request,localContext,userContextReference,sessionId,principalId,url.searchParams.get('voiceDebug')==='1',checkpoint) }, sessionId); this.audioSessions.add(session);this.initiativeHost.invalidate("endpointUnavailable"); webSocket.on("message", (data) => { if (this.localAuth && !this.requestContext(request, false)) { session.close(); webSocket.close(); return; } void session.message(data.toString()); }); webSocket.once("close", () => { session.close(); this.audioSessions.delete(session);this.initiativeHost.invalidate("endpointUnavailable"); }); }); }
  private async handleTts(request: IncomingMessage, response: ServerResponse): Promise<void> { if (this.health.status !== "ready") return json(response, 503, { code: "server_draining", message: "runtime is not accepting speech" }); const origin = originFor(request); const context = this.requestContext(request, false); if (!context) return json(response, 401, { code: "authentication_required", message: "authentication required" });
    const previewAuth=this.localAuth;
    const previewOwner=previewAuth?.bindContext(context as LocalContext,request.headers['x-lifestream-user-context']);
    if(previewAuth&&previewOwner)previewAuth.csrf(previewOwner,String(request.headers['x-lifestream-csrf']??''),false);
    const body = asObject(await readBody(request));
    if(previewOwner&&previewAuth)previewAuth.assertCurrent(previewOwner,false);
    if(previewAuth!==this.localAuth||this.sessionEnded(context.sessionId)||!this.requestContext(request,false))return json(response,409,{code:"session_ended",message:"This conversation is no longer available for speech."});
    // Only reading an exact saved reply in the active voice is ordinary playback.
    // Auditions, arbitrary text, voice overrides and drafts still require fresh administration.
    let savedMessageCurrent=()=>true;
    let savedSpeech:string|undefined;
    if(this.localAuth && body?.savedMessage===undefined)this.localAuth.assertCurrent(context as LocalContext);
    if(body?.savedMessage!==undefined){
      if(!this.localAuth||Object.keys(body).sort().join(',')!=='assistantId,expectedActiveRevision,savedMessage,text'||typeof body.assistantId!=='string'||!Number.isSafeInteger(body.expectedActiveRevision))return json(response,422,{code:'history_speech_invalid_request'});
      const selector=asObject(body.savedMessage);if(!selector||Object.keys(selector).sort().join()!=='conversationId,entryId,expectedRevision,offset'||!validUuid(selector.conversationId)||!validUuid(selector.entryId)||!Number.isSafeInteger(selector.expectedRevision)||Number(selector.expectedRevision)<1||!Number.isSafeInteger(selector.offset)||Number(selector.offset)<0)return json(response,422,{code:'history_speech_invalid_request'});
      const bound=this.localAuth.bindContext(context as LocalContext,request.headers['x-lifestream-user-context']),access=this.historyReadAccess(bound,'conversation'),conversation=access.repository.read(access.scope,selector.conversationId);
      if(!access.ordinarySelf()||!access.authorize(conversation.assistantId)||conversation.assistantId!==body.assistantId)return json(response,403,{code:'history_speech_forbidden'});
      const read=()=>access.repository.messageForSpeech(access.scope,selector.conversationId as string,selector.entryId as string,selector.expectedRevision as number);
      try{const full=read();savedSpeech=typeof body.text==='string'&&body.text.length<=4000?full.slice(Number(selector.offset),Number(selector.offset)+body.text.length):undefined;if(!savedSpeech||body.text!==savedSpeech)return json(response,409,{code:'history_speech_changed'});savedMessageCurrent=()=>{try{return access.current()&&access.authorize(conversation.assistantId)&&read()===full;}catch{return false;}};}catch{return json(response,409,{code:'history_speech_changed'});}
    }
    const speech = savedSpeech??(typeof body?.text === "string" ? body.text.trim() : ""); if (!speech || speech.length > 4_000) return json(response, 422, { code: "invalid_request", message: "text must be between 1 and 4000 characters" }); const previewRegistry=this.providers,previewConfiguration=savedVoicePreviewConfiguration(this.config);
    let auditionOwner:ReturnType<SavedVoiceAdministration['activeProfile']>;
    let previewAudienceRevision:number|undefined;let previewVoice:ReturnType<SavedVoiceAdministration['definition']>|undefined;let currentPreview:{assistantId:string;profileId:string;revision:number;providerBinding:string;binding?:ReturnType<LifestreamServer['resolveSavedVoice']>}|undefined;
    let voice: VoiceSettings; try {
      if(body?.voiceRef!==undefined){
        if(typeof body.assistantId!=='string'||typeof body.voiceRef!=='string'||body.voiceSettings!==undefined||body.voiceDraft!==undefined||!this.localAuth||!this.localAuth.canAdminister(context as LocalContext,body.assistantId)||!this.audiencePermits(context))throw new SavedVoiceError('Saved voice preview is unavailable in this scope.',403);
        this.localAuth.csrf(context as LocalContext,String(request.headers['x-lifestream-csrf']??''));previewVoice=this.savedVoices.definition(body.assistantId,body.voiceRef,savedVoiceConfiguration(this.config));
        auditionOwner=this.savedVoices.activeProfile(body.assistantId);
        if(!auditionOwner||body.expectedActiveRevision!==undefined&&body.expectedActiveRevision!==auditionOwner.revision)
          throw new SavedVoiceError('The active voice changed. Reload before previewing.',409);
        voice=parseVoiceSettings(previewVoice.settings);previewAudienceRevision=this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision;
      }else if(body?.assistantId!==undefined){
        if(typeof body.assistantId!=='string'||!this.localAuth||!(savedSpeech?savedMessageCurrent():this.localAuth.canAdminister(context as LocalContext,body.assistantId)&&this.runtimeAuthorized(request,body.assistantId))||!this.audiencePermits(context))throw new SavedVoiceError('Current voice preview is unavailable in this scope.',403);
        const profile=this.savedVoices.activeProfile(body.assistantId);if(!profile||body.expectedActiveRevision!==undefined&&body.expectedActiveRevision!==profile.revision)throw new SavedVoiceError('Active Assistant revision changed; reopen Assistants before previewing.',409);
        if(body.voiceDraft!==undefined&&body.voiceSettings!==undefined)throw new SavedVoiceError('Choose one preview mode.',422);
        let binding:ReturnType<LifestreamServer['resolveSavedVoice']>|undefined;
        if(body.voiceDraft!==undefined){const draft=asObject(body.voiceDraft);if(!draft||draft.expectedActiveRevision!==profile.revision)throw new SavedVoiceError('Active Assistant revision changed.',409);const selection=draft.referenceId===undefined?undefined:typeof draft.referenceId==='string'&&previewOwner?.effectiveContext?.effectiveUserId===context.principalId?this.voiceReferences.select({principalId:context.principalId,assistantId:body.assistantId},draft.referenceId):undefined;if(draft.referenceId!==undefined&&!selection)throw new SavedVoiceError('Selected reference is unavailable.',404);const derived=this.savedVoices.deriveSettings(body.assistantId,draft,savedVoiceConfiguration(this.config),selection);binding={settings:derived.settings,voiceProfile:{voiceRef:'session-preview',revision:derived.source.revision},language:derived.source.language,current:derived.current};}
        else if(body.voiceSettings===undefined)binding=this.resolveSavedVoice(body.assistantId);
        voice=binding?binding.settings:parseVoiceSettings(body.voiceSettings);if(!binding&&voice.reference)throw new SavedVoiceError('Unsaved Assistant auditions do not accept reference audio.',422);currentPreview={assistantId:body.assistantId,profileId:profile.profileId,revision:profile.revision,providerBinding:savedVoiceConfiguration(this.config),...(binding?{binding}:{})};previewAudienceRevision=this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision;
      }else {if(body?.voiceDraft!==undefined)throw new SavedVoiceError('A current Assistant is required for this draft.',422);voice = parseVoiceSettings(body?.voiceSettings);} } catch (error) { return json(response, error instanceof AuthenticationError||error instanceof SavedVoiceError?error.status:422, { code: "invalid_voice_settings", message: error instanceof Error ? error.message : "Invalid voice settings" }); } const health = this.providers.providers.tts; let tts = this.providers.tts; if (!tts || !health || health.status !== "healthy") return json(response, 503, { code: "tts_unavailable", message: health?.reason ?? "TTS provider is unavailable" }); if (voice.description || voice.seed !== 0 || voice.reference) { const fresh=body?.voiceDraft!==undefined||!!previewVoice?await tts.probeConditioning():undefined;
      if(fresh&&!fresh.ready)return json(response,503,{code:'tts_unavailable',message:'The selected provider revision is unavailable.'});
      const controls=fresh?.controls??await tts.voiceControls();
      if(fresh&&!supportedConditioning(voice,{...controls,combined:fresh.combined}))return json(response,422,{code:'voice_conditioning_unsupported',message:'The selected combination is not supported.'});
      if ((voice.description || voice.seed !== 0) && !controls.description) return json(response, 422, { code: "voice_design_unsupported", message: "This sidecar supports tone, pace and energy, but not description/seed controls." }); if (voice.reference && !controls.reference) return json(response, 422, { code: "voice_reference_unsupported", message: "Reference cloning is unavailable on this sidecar." }); tts = tts.withVoiceDesign({ description: voice.description, seed: voice.seed, reference: synthesisReference(voice) }); } const currentPreviewIsCurrent=()=>{
      if(this.localAuth!==previewAuth)return false;
      if(previewOwner&&previewAuth){
        try{previewAuth.assertCurrent(previewOwner,!savedSpeech);}catch{return false;}
      }
      if(!savedMessageCurrent()||this.providers!==previewRegistry||previewConfiguration!==savedVoicePreviewConfiguration(this.config))return false;
      if(previewVoice&&(!auditionOwner||this.savedVoices.activeProfile(previewVoice.assistantId)?.profileId!==auditionOwner.profileId))return false;
      if(!currentPreview)return true;
      const p=this.savedVoices.activeProfile(currentPreview.assistantId);
      return (savedSpeech!==undefined||this.runtimeAuthorized(request,currentPreview.assistantId))&&this.audiencePermits(context)&&previewAudienceRevision===this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision&&p?.profileId===currentPreview.profileId&&p.revision===currentPreview.revision&&currentPreview.providerBinding===savedVoiceConfiguration(this.config)&&(!currentPreview.binding||currentPreview.binding.current());};
    const deadlineAt = new Date(Date.now() + 180_000).toISOString(); let lease:ReturnType<LifestreamServer["audioLease"]>;try{lease=this.audioLease(request,context.sessionId,readSessionEndpoint(this.database,context.sessionId).endpoint?.endpointId??randomUUID(),deadlineAt,()=>!!this.requestContext(request,false)&&currentPreviewIsCurrent()&&(!previewVoice||(this.runtimeAuthorized(request,previewVoice.assistantId)&&this.audiencePermits(context)&&previewAudienceRevision===this.audienceFor(context)?.snapshot(this.audienceIdentity(context)).revision&&!!this.savedVoices.repository.get(previewVoice.assistantId,previewVoice.voiceRef)&&previewVoice.providerBinding===savedVoiceConfiguration(this.config))));}catch{return json(response,409,{code:"audio_output_owned",message:"This session already has audio output, or its output scope is unavailable."});} const segmentId=randomUUID(),decisionId=randomUUID(),interactionId=randomUUID(),deadline=new AbortController();
    let playback:ReturnType<PreviewPlayback['begin']>;const fence={sessionId:context.sessionId,current:()=>lease.current(),abort:()=>playback.interrupt()};
    try{playback=this.previewPlayback.begin(interactionId,context,deadlineAt,()=>deadline.abort(),()=>{lease.release();this.runtimeFences.delete(fence);});}catch{lease.release();return json(response,503,{code:'preview_playback_capacity'});}
    // This opt-in follows the existing authenticated preview/read-aloud stream.
    // It cannot authorize a new speech request or a read of another session.
    const voiceDebugCurrent=()=>{
      try{
        const reference=request.headers['x-lifestream-user-context'];
        if(request.headers['x-lifestream-voice-debug']!=='1'||!this.localAuth||typeof reference!=='string'||(!currentPreview&&!previewVoice))return false;
        const viewer=this.localAuth.bindContext(context as LocalContext,reference);
        return viewer.effectiveContext?.effectiveUserId===viewer.principalId && this.audiencePermits(viewer) && lease.current();
      }catch{return false;}
    };
    this.runtimeFences.add(fence);response.writeHead(200,{'content-type':'application/x-ndjson; charset=utf-8','cache-control':'no-store','x-lifestream-playback-trace':interactionId,'x-lifestream-playback-expires':deadlineAt});response.flushHeaders();const releaseBackground=this.admin.discovery.foregroundStarted(),capacity=this.reserveForSpeech(); response.once("close", () => { if (!response.writableEnded) playback.interrupt(); }); try { if(!lease.current())throw new Error("Audio preview scope changed");const ttsRequest = { contractVersion: "2.0.0" as const, text: speech, segmentId, format: { encoding: "pcm_s16le" as const, sampleRateHz: 48_000 as const, channels: 1 as const }, voiceProfile: currentPreview?(currentPreview.binding?.voiceProfile??{voiceRef:'session-preview',revision:1}):previewVoice?{voiceRef:previewVoice.voiceRef,revision:previewVoice.revision}:{ voiceRef: "fixture-voice-design", revision: 1 }, decision: { decisionId, revision: 1 }, delivery: { interactionId, segmentId, decisionId, decisionRevision: 1, deliveryMode: voice.deliveryMode, urgency: "normal", pace: voice.pace, energy: voice.energy }, deadlineAt }; const pacer=new PcmPacer(); for await (const event of bufferedStream(synthesizePreview(tts, ttsRequest, deadline.signal,voiceDebugCurrent()),deadline.signal,64,()=>deadline.abort())) { if (response.destroyed) break; if(!lease.current()||previewVoice&&(!this.runtimeAuthorized(request,previewVoice.assistantId)||previewVoice.providerBinding!==savedVoiceConfiguration(this.config))){deadline.abort();throw new Error("Audio lease or saved voice changed");} if(event.kind==="data")await pacer.admit(event.frame.sampleCount,event.frame.format.sampleRateHz,deadline.signal); if(response.destroyed)break; deadline.signal.throwIfAborted(); if(!lease.current()||previewVoice&&(!this.runtimeAuthorized(request,previewVoice.assistantId)||previewVoice.providerBinding!==savedVoiceConfiguration(this.config))){deadline.abort();throw new Error("Audio lease or saved voice changed");} if(event.kind==='data')playback.emittedOutput(event.frame.sampleCount);if(event.kind==='terminal'&&event.outcome==='succeeded')playback.synthesized(); if(event.voiceDebug&&!voiceDebugCurrent())delete event.voiceDebug; const outgoing=event.kind==='terminal'&&event.outcome==='succeeded'&&previewVoice?{...event,voicePreview:{previewId:this.savedVoices.repository.recordPreview({voiceRef:previewVoice.voiceRef,principalId:context.principalId,sessionId:context.sessionId,providerBinding:savedVoicePreviewConfiguration(this.config)}),voiceRef:previewVoice.voiceRef,revision:previewVoice.revision}}:event;if(!response.write(`${JSON.stringify(outgoing)}\n`))await once(response,"drain",{signal:deadline.signal}); } } catch { playback.interrupt();if (!response.destroyed) response.write(`${JSON.stringify({ kind: "terminal", sequence: 0, segmentId, outcome: deadline.signal.aborted ? "timedOut" : "failed", outputSamples: 0, frameCount: 0, disposition: deadline.signal.aborted ? "timedOut" : "providerFailure", degradedDimensions: [], mappingRevision: "unknown" })}\n`); } finally { capacity();releaseBackground();playback.producerSettled(); if (!response.destroyed) response.end(); } }
  private async handleStt(request: IncomingMessage, response: ServerResponse): Promise<void> { if (this.health.status !== "ready") return json(response, 503, { code: "server_draining", message: "runtime is not accepting speech" }); const origin = originFor(request); const context = this.requestContext(request, false); if (!context) return json(response, 401, { code: "authentication_required", message: "authentication required" }); const body = asObject(await readBody(request)); if(this.sessionEnded(context.sessionId)||!this.requestContext(request,false))return json(response,409,{code:"session_ended",message:"This conversation is no longer available for input."}); const audioInputId = typeof body?.audioInputId === "string" ? body.audioInputId : ""; const frames = Array.isArray(body?.frames) ? body.frames : []; if (!audioInputId || !frames.length || frames.length > 200) return json(response, 422, { code: "invalid_request", message: "audioInputId and 1 to 200 frames are required" }); const health = this.providers.providers.stt; const stt = this.providers.stt; if (!stt || !health || health.status !== "healthy") return json(response, 503, { code: "stt_unavailable", message: health?.reason ?? "STT provider is unavailable" }); response.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" }); const deadlineAt = new Date(Date.now() + 15_000).toISOString(); const deadline = new AbortController(); const timer = setTimeout(() => deadline.abort(), 15_000); response.once("close", () => { if (!response.writableEnded) deadline.abort(); }); const fence={sessionId:context.sessionId,current:()=>!this.sessionEnded(context.sessionId)&&!!this.requestContext(request,false),abort:()=>deadline.abort()};this.runtimeFences.add(fence); const audio = async function* () { for (const frame of frames) yield { type: "frame" as const, audioInputId, frame }; const sampleCount = frames.reduce((total, frame) => total + (typeof frame?.sampleCount === "number" ? frame.sampleCount : 0), 0); yield { type: "end" as const, audioInputId, nextSequence: frames.length, sampleCount }; }; try { for await (const event of stt.transcribe({ deadlineAt, now: () => new Date().toISOString() }, audio(), deadline.signal)) { if (response.destroyed) break; response.write(`${JSON.stringify(event)}\n`); } } catch { if (!response.destroyed) response.write(`${JSON.stringify({ kind: "terminal", sequence: 0, outcome: deadline.signal.aborted ? "timedOut" : "failed", inputSamples: 0 })}\n`); } finally { this.runtimeFences.delete(fence);clearTimeout(timer); if (!response.destroyed) response.end(); } }
  private async serveUi(response: ServerResponse, relativePath: string, contentType: string | undefined): Promise<void> { if(this.audience&&relativePath==='conversation.html'){response.writeHead(302,{location:'/control/#conversation','cache-control':'no-store'});response.end();return;} if (!/^[A-Za-z0-9_.-]+$/.test(relativePath)) return json(response, 404, { code: "not_found", message: "not found" }); try { const asset=await presentationVendor(relativePath)??await voiceAsset(relativePath); if(asset){response.writeHead(200,{"content-type":relativePath.endsWith(".wasm")?"application/wasm":relativePath.endsWith(".js")||relativePath.endsWith(".mjs")?"text/javascript":"application/octet-stream","content-length":asset.length,"cache-control":"no-cache"});response.end(asset);return;} const body = await readFile(resolve(this.controlUiDirectory, relativePath), "utf8"); const type = contentType ?? (relativePath.endsWith(".html") ? "text/html; charset=utf-8" : relativePath.endsWith(".css") ? "text/css; charset=utf-8" : relativePath.endsWith(".js") ? "text/javascript; charset=utf-8" : "application/octet-stream"); return text(response, 200, type, relativePath.endsWith('.html')&&this.audience?body.replace('<html lang="en">','<html lang="en" data-audience-enforced="true" data-audience-protected="true">'):body); } catch { return json(response, 404, { code: "not_found", message: "not found" }); } }
}
export const createLifestreamServer = (options: ServerOptions): LifestreamServer => new LifestreamServer(options);
if (process.argv[1] === fileURLToPath(import.meta.url)) { const requestedProfile = process.env.LIFESTREAM_PROFILE ?? "test"; if (!isProfile(requestedProfile)) throw new Error(`unknown Lifestream profile: ${requestedProfile}`); const app = createLifestreamServer({ config: loadProfile(requestedProfile), port: Number(process.env.PORT ?? 3000) }); await app.start(); process.once("SIGTERM", () => { void app.shutdown().then(() => process.exit(0)); }); process.once("SIGINT", () => { void app.shutdown().then(() => process.exit(0)); }); console.log(`Lifestream server listening on http://${app.host}:${app.address().port}/control/`); }
import {bufferedStream} from "./runtime/buffered-stream.ts";
import {PcmPacer} from "./runtime/pcm-pacer.ts";
import {once} from "node:events";
import {voiceAsset} from "./runtime/voice-assets.ts";
