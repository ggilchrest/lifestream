// Presentation metadata only. Owner APIs remain the authority for every field,
// supported operation, revision, preview and activation.
const routes = [
 ['conversation','Conversation','Interact / Conversation'],['profile','Assistant profile','Assistants / Identity'],
 ['voice','Saved voice','Assistants / Voice'],['person','My profile','Manage / My profile'],
 ['relationship','Relationship setup','Assistants / Relationship / Setup'],['intake','Import & review','Memory / Import'],
 ['records','Records','Memory / Records'],['settings','Settings & replies','Assistants / Relationship / Conversation'],
 ['initiative','Initiative & attention','Assistants / Relationship / Initiative'],['discovery','Understanding & discovery','Discoveries and Relationship / Discovery'],
 ['insights','Insights & feedback','Memory / Insights & feedback'],['lab','Relationship Lab','Diagnostics / Relationship Lab'],
 ['readiness','Readiness','Diagnostics / Datasets & readiness'],['privacy','Privacy & recovery','Settings / Privacy & data'],
 ['session','Privacy & devices','Protect / Privacy & devices'],['account','My account','Protect / My account'],
 ['memory','Assistant memory','Memory / Assistant memory'],['adaptations','Persona proposals','Assistants / Changes & proposals'],
 ['capabilities','Capabilities & actions','Approvals / Requests, grants and history'],['people','Users','Administration / Users'],
 ['skills','Skills','Administration / Skills'],['proposals','Proposed changes','Approvals / Configuration proposals']
];
export const settingsRoutes=Object.freeze(routes.map(([id,label,placement],index)=>Object.freeze({id,label,placement,href:index<18?'#'+id:'/control/security.html#'+id,external:index>=18})));
const families=[
 ['Identity and learning topics','Name, identity, presentation and profile revision review.','profile','assistant','identity persona learning rollback export'],
 ['Voice candidates','Generate, compare and explicitly activate saved voice candidates.','voice','assistant','speech language delivery pace energy audition'],
 ['Response cues','Acknowledgment clips and readiness remain bound to the active voice.','voice','assistant','acknowledgment catalog viseme audio'],
 ['My profile','Edit your profile and choose what to share.','person','self','personal shared context declaration sensitivity revoke rollback export'],
 ['Relationship setup','Start, resume or skip review; separately approve candidates.','relationship','assistant','onboarding source uncertainty review'],
 ['Import and review','Review selected files and approve what to import.','intake','relationship','collection extraction source correction'],
 ['Records and evidence','Search records in their owner; review lifecycle and corrections.','records','relationship','annotation conflict split merge suppress forget'],
 ['Reply preferences','12 editable and 27 fixed or unsupported controls; save draft, preview, activate.','settings','relationship','formality directness warmth humor verbosity explanation examples challenge terminology personalization callback relevance'],
 ['Context inspection','Explicit ordinary request, temporary prompt disclosure, budget and observed reply.','settings','relationship','diagnostics prompt cancel clear inclusion omissions'],
 ['Initiative policy','33 schema leaf fields; shared relationship revision and explicit preview.','initiative','relationship','proactiveness openings attention cadence consent adaptation'],
 ['Discovery policy','29 schema leaf fields; approved topics, source restrictions and bounded budgets.','discovery','relationship','research spoiler depth exploration enrichment'],
 ['Experience and learning','Topic treatment, authored seeds, unfinished items and reversible changes.','discovery','relationship','freeze imprints lineage jobs reset'],
 ['Insights and feedback','Five lenses, evidence and separately reviewed interventions.','insights','relationship','support counterevidence feedback'],
 ['Relationship experiments','Isolated comparisons and explicit promotion of a reviewed draft.','lab','relationship','synthetic real held-out scenario experiments'],
 ['Datasets and readiness','Review consent, dataset splits and export eligibility.','readiness','relationship','artifact registration compare dataset'],
 ['Privacy and recovery','Preview exact versioned targets for six distinct privacy operations.','privacy','relationship','retention deletion cleanup retry receipts external copies'],
 ['Privacy & devices','Choose whether to show private chats on this browser.','session','account','private shared only me audience pause resume chat browser'],
 ['Effective device configuration','Read-only identity, voice, presentation and source revision summary.','session','session','endpoint device inheritance effective'],
 ['Session settings','Review chat mode and device settings before applying changes.','session','session','download import export diagnostics mode JSON preview definition'],
 ['Continue on another device','Review a manual handoff or allow one automatic move between private rooms.','session','session','transfer cancel receiver destination receipts room following'],
 ['My account','Manage sign-in, security and recovery.','account','account','password MFA sign out recovery authentication'],
 ['Memory and persona changes','Memory lifecycle and separately reviewed expression proposals.','memory','assistant','adaptations proposal approval correction history reverse'],
 ['Automatic memory policy','Separate memory and visual-memory consent, retention and job review.','conversation','relationship','visual retry correction forget whole day'],
 ['Conversation audio','Message, microphone, reply stop and explicitly enabled output.','conversation','session','speech sensitivity audio acknowledgment composer'],
 ['Temporary attention','Temporary quiet dimensions, expiry and opening history.','conversation','session','warmth curiosity follow through persistence dismiss'],
 ['Appearance and camera','Presentation preview and separately visible camera capture controls.','conversation','session','face animation inherit restart camera stop'],
 ['Notifications','Durable urgent-attention rules and separate session listening controls.','conversation','session','quiet hours time zone snooze bypass urgency'],
 ['Connections and channels','Destinations, subscriptions, pairing and revocation remain distinct.','conversation','session','away two way transport opt in integrations'],
 ['Requests and grants','Scoped provider-defined review, grant history and revocation.','capabilities','capabilities','approvals duration expiry permissions'],
 ['Users and administration','Create users, manage Assistant access and review proposed changes.','people','administration','skills proposals roles assignment add new user'],
 ['Outcomes and diagnostics','Contextual incident evidence, request timing and source-job review.','discovery','relationship','incidents expression workflow cancel candidate dispositions failed memory extraction retry processing']
];
export const settingsControlFamilies=Object.freeze(families.map(([label,help,destination,scope,synonyms],index)=>Object.freeze({id:'family-'+(index+1),inventoryRow:index+1,label,help,destination,scope,synonyms,relatedDestinations:index===21?Object.freeze(['memory','adaptations']):index===29?Object.freeze(['people','skills','proposals']):Object.freeze([destination])})));
export const settingsFieldNames=Object.freeze({reply:Object.freeze(["formality","directness","warmth","humor","verbosity","explanationLevel","examples","challenge","terminology","personalizationIntensity","callbackFrequency","relevanceThreshold","continuity","permittedTopics","repeatCooldown","representationPreset","baselineAllocation","episodeAllocation","semanticAllocation","proceduralAllocation","compression","contextBudget","sourcePriority","independenceThreshold","reviewThreshold","decay","revalidation","corroboration","perKindSalience","cadence","candidateVolume","enabledLenses","adaptationLimits","automaticAdmission","variant","cohort","resourceLimits","datasetRevision","adapterIdentity"]),initiative:Object.freeze(["preset","proactiveness","dimensions.initiative","dimensions.warmth","dimensions.curiosity","dimensions.followThrough","dimensions.persistence","allowedContexts","endpointIds","allowedModalities","allowedKinds","consentRefs","tuning.openingsPerHour","tuning.openingsPerDay","tuning.minimumGapSeconds","tuning.checkInIntervalSeconds","tuning.arrivalDwellSeconds","tuning.meaningfulAbsenceSeconds","tuning.arrivalTtlSeconds","tuning.checkInTtlSeconds","tuning.followUpTtlSeconds","tuning.pendingPerRelationship","tuning.pendingPerRuntime","tuning.generationCallsPerOpportunity","tuning.concurrentSocialCalls","tuning.generationMaxTokens","tuning.generationDeadlineSeconds","tuning.inferenceCallsPerRelationshipHour","tuning.inferenceCallsPerRuntimeHour","tuning.automaticRetries","tuning.dedupRetentionSeconds","adaptation.enabled","adaptation.maximumDeferralSeconds"]),discovery:Object.freeze(["enabled","researchMode","researchDepth","approvedTopicRefs","policyRefs","excludedSourceRefs","excludedTopicRefs","spoilerPolicy","progressBoundaryRef","explorationShare","budget.jobsPerDay","budget.pendingJobsPerRuntime","budget.concurrentJobs","budget.externalRequestsPerJob","budget.documentsPerJob","budget.inputBytesPerJob","budget.sourceTokensPerJob","budget.jobDeadlineSeconds","budget.fetchDeadlineSeconds","budget.analysisCallsPerJob","budget.outputTokensPerCall","budget.automaticRetries","budget.workerCpuChunkMs","budget.workerMemoryMiB","budget.pendingJobTtlSeconds","budget.briefFreshnessSeconds","budget.enrichmentTokens","budget.selectedItems","budget.optionalSelectionDeadlineMs"])});
export const settingsFieldInventories=Object.freeze({reply:Object.freeze({editable:12,fixedOrUnsupported:27,total:39}),initiative:Object.freeze({leafFields:33}),discovery:Object.freeze({leafFields:29})});
// The supplied query is never combined with owner response bodies, identifiers,
// values, users, records, transcripts or secrets.
export function searchSettingsMetadata(query,eligible=()=>true,project=item=>item){
 const terms=String(query??'').trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
 return settingsControlFamilies.map(project).filter(item=>{if(!item)return false;const routeMetadata=item.relatedDestinations.map(id=>{const route=settingsRoutes.find(item=>item.id===id);return `${route.label} ${route.placement} ${route.id}`;}).join(' ');const fields=item.inventoryRow===8?settingsFieldNames.reply:item.inventoryRow===10?settingsFieldNames.initiative:item.inventoryRow===11?settingsFieldNames.discovery:[];const fieldMetadata=fields.map(key=>key+' '+key.replace(/([a-z])([A-Z])/g,'$1 $2').replaceAll('.',' ')).join(' ');return eligible(item)&&terms.every(term=>`${item.label} ${item.help} ${item.synonyms} ${routeMetadata} ${fieldMetadata}`.toLocaleLowerCase().includes(term));});
}
