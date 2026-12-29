export type PwceKnowledgeState = "current" | "stale" | "unknown" | "conflicted" | "unavailable" | "notDetected";
export type PwceContextMode = "prepared" | "current" | "history" | "asOf" | "explain" | "search";
export type PwceExecutionMode = "normal" | "live" | "test" | "replay" | "simulation" | "dry-run";
export type PwceContradiction = { readonly evidenceRef: string; readonly sourceRef: string; readonly eventTime: string; readonly value?: unknown };
export type PwceWorldItem = {
  readonly itemRef: string; readonly property: string; readonly value?: unknown;
  readonly knowledgeState: PwceKnowledgeState; readonly basis: "observed" | "derived" | null;
  readonly sourceRevision: string; readonly evidenceRefs: readonly string[]; readonly limitations: readonly string[];
  readonly subjectRef?: string; readonly siteRef?: string; readonly sourceRef?: string;
  readonly eventTime?: string; readonly recordedAt?: string; readonly freshnessMs?: number | null;
  readonly freshnessState?: "current" | "stale" | "unknown"; readonly freshnessAccepted?: boolean;
  readonly ageMs?: number; readonly quality?: string; readonly unit?: string; readonly confidence?: number; readonly confidenceMeaning?: string;
  readonly projectionRevision?: string; readonly sourceRevisionKind?: "producerRevision" | "evidenceIntegrity";
  readonly validUntil?: string; readonly reason?: string; readonly contradictions?: readonly PwceContradiction[];
};
export type LifestreamWorldContextSlice = {
  readonly profileId: "lifestream-pwce.v1"; readonly worldRef: string; readonly environmentRef: string;
  readonly siteRefs: readonly string[]; readonly authorityContextRef: string; readonly sourceRevision: string;
  readonly asOf: string; readonly items: readonly PwceWorldItem[]; readonly limitations: readonly string[];
};
export type PwceResponseBinding = {
  readonly worldRef: string; readonly executionEnvironmentRef: PwceExecutionMode;
  readonly siteRefs: readonly string[]; readonly authorityContextRef: string; readonly authorityExpiresAt: string;
  readonly requestId: string; readonly correlationId: string;
  readonly maxItems?: number; readonly maxBytes?: number; readonly now?: number;
};
export type PwceQueryDetail = "summary" | "standard" | "evidence";
export type PwceContextMappingRequest = PwceResponseBinding & {
  readonly from?: string; readonly to?: string; readonly detail?: PwceQueryDetail; readonly text?: string;
  /** Only a separately negotiated meaning can make a numeric score useful. */
  readonly confidenceMeaning?: string;
  readonly mode: PwceContextMode; readonly subjectRef?: string; readonly subjectsBySite?: Readonly<Record<string, string>>; readonly property?: string; readonly asOf?: string;
};
export type PwceQualifiedSlice = LifestreamWorldContextSlice & {
  readonly detail?: PwceQueryDetail; readonly queryMode: PwceContextMode; readonly evaluatedAt: string; readonly receivedAt: string;
  readonly authorityExpiresAt: string; readonly requestId: string; readonly correlationId: string;
  readonly sliceRef?: string; readonly invalidationCursor: string; readonly knowledgeState: string;
  readonly history: readonly PwceWorldItem[];
  readonly matches: readonly { readonly subjectRef: string; readonly siteRef: string; readonly displayName?: string }[];
  readonly sources: readonly { readonly sourceRef: string; readonly status: string; readonly lastStatusReason?: string | null; readonly lastEventTime?: string | null }[];
  readonly hasMore: boolean; readonly nextCursor: string | null;
};

export class PwceMappingError extends Error {
  readonly code: "invalid_response" | "scope_mismatch" | "limit_exceeded" | "authority_expired";
  constructor(code: PwceMappingError["code"]) {
    super(`PWCE context mapping failed (${code})`); this.name = "PwceMappingError"; this.code = code;
  }
}
function fail(code: PwceMappingError["code"] = "invalid_response"): never { throw new PwceMappingError(code); }
const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : fail();
const text = (value: unknown, maximum = 512): string => typeof value === "string" && value.length > 0 && value.length <= maximum ? value : fail();
const strings = (value: unknown, maximum = 128): string[] => list(value, maximum).map(item => text(item, 2048));
const list = (value: unknown, maximum: number): unknown[] => {
  if (!Array.isArray(value)) return fail();
  if (value.length > maximum) return fail("limit_exceeded");
  return value;
};
const stamp = (value: unknown): string => {
  const source = text(value, 64);
  if (!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3}0*)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(source) || !Number.isFinite(Date.parse(source))) return fail();
  const [year, month, day] = source.slice(0, 10).split("-").map(Number);
  const calendar = new Date(0); calendar.setUTCFullYear(year!, month! - 1, day!);
  if (calendar.getUTCFullYear() !== year || calendar.getUTCMonth() + 1 !== month || calendar.getUTCDate() !== day) return fail();
  return source;
};
const revision = (value: unknown): string => typeof value === "number" && Number.isSafeInteger(value) && value >= 0 ? String(value) : text(value);
const same = (actual: unknown, expected: string): void => { if (actual !== expected) fail("scope_mismatch"); };
const optionalText = (value: unknown): string | undefined => value === undefined ? undefined : text(value);
const modeValues = ["prepared", "current", "history", "asOf", "explain", "search"];
const executionModes = ["normal", "live", "test", "replay", "simulation", "dry-run"];
const states = ["current", "stale", "unknown", "conflicted", "unavailable", "notDetected"];

/** Existing typed projection helper, retained for callers of the original profile. */
export function mapPwceSlice(input: Omit<LifestreamWorldContextSlice, "profileId" | "items"> & { items: readonly PwceWorldItem[] }): LifestreamWorldContextSlice {
  if (!input.worldRef || !input.environmentRef || !input.authorityContextRef || !input.sourceRevision) throw new Error("incomplete PWCE context binding");
  for(const row of [input,...input.items])for(const key of ['watchRefs','mediaRefs']){
    const entries=object(row)[key];
    if(entries!==undefined&&list(entries,100).length)fail();
  }
  return { ...structuredClone(input), profileId: "lifestream-pwce.v1" };
}

function envelope(value: unknown, binding: PwceResponseBinding) {
  const now = binding.now ?? Date.now();
  if (!Number.isFinite(now) || Date.parse(stamp(binding.authorityExpiresAt)) <= now) fail("authority_expired");
  text(binding.authorityContextRef, 128); text(binding.worldRef, 128);
  text(binding.requestId, 128); text(binding.correlationId, 128);
  if (!executionModes.includes(binding.executionEnvironmentRef)) fail("scope_mismatch");
  const sites = strings(binding.siteRefs, 32);
  if (!sites.length || new Set(sites).size !== sites.length) fail("scope_mismatch");
  const maxItems = binding.maxItems ?? 50, maxBytes = binding.maxBytes ?? 262_144;
  if (!Number.isInteger(maxItems) || maxItems < 1 || maxItems > 100 || !Number.isInteger(maxBytes) || maxBytes < 256 || maxBytes > 262_144) fail("limit_exceeded");
  let encoded: string | undefined;
  try { encoded = JSON.stringify(value); } catch { return fail(); }
  if (encoded === undefined) return fail();
  if (Buffer.byteLength(encoded, "utf8") > maxBytes) fail("limit_exceeded");
  // Own the read projection: subsequent input mutation cannot rewrite evidence.
  const response = object(JSON.parse(encoded));
  same(response.profileId, "pwce-agent-gateway.v1"); same(response.profileVersion, "1.0.0");
  same(response.worldRef, binding.worldRef); same(response.executionEnvironmentRef, binding.executionEnvironmentRef);
  same(response.requestId, binding.requestId); same(response.correlationId, binding.correlationId);
  // The current producer binds authority at request admission, not by echoing it.
  // If a later response does echo authority, it may not contradict that request.
  if (response.authorityContextRef !== undefined) same(response.authorityContextRef, binding.authorityContextRef);
  return { response, sites, maxItems, now };
}

function site(value: unknown, sites: readonly string[]): string {
  const result = text(value);
  if (!sites.includes(result)) fail("scope_mismatch");
  return result;
}
function rootSites(response: Record<string, unknown>, sites: readonly string[]): void {
  const actual = response.siteRefs === undefined ? [text(response.siteRef)] : strings(response.siteRefs, 32);
  if (actual.length !== sites.length || new Set(actual).size !== actual.length || actual.some(value => !sites.includes(value))) fail("scope_mismatch");
  if (response.siteRef !== undefined && (actual.length !== 1 || response.siteRef !== actual[0])) fail("scope_mismatch");
}
function projections(input: Record<string, unknown>, sites: readonly string[], sourceRevision: string, expected: PwceContextMappingRequest, historical = false): PwceWorldItem {
  const subjectRef = text(input.entityRef), property = text(input.property);
  const siteRef = site(input.siteRef, sites);
  const expectedSubject = expected.subjectsBySite?.[siteRef] ?? expected.subjectRef;
  if (expectedSubject !== undefined) same(subjectRef, expectedSubject);
  if (expected.property !== undefined) same(property, expected.property);
  const knowledgeState = historical ? "unknown" : text(input.knowledgeState) as PwceKnowledgeState;
  if (!states.includes(knowledgeState)) fail();
  const basis = historical ? "observed" : input.basis === undefined && ["unknown", "unavailable", "notDetected"].includes(knowledgeState) ? null : input.basis;
  if (basis !== null && basis !== "observed" && basis !== "derived") fail();
  const evidenceRefs = historical ? [text(input.observationRef)] : strings(input.evidenceRefs ?? []);
  if (knowledgeState === "current" && (!Object.hasOwn(input, "value") || basis === null || !evidenceRefs.length)) fail();
  const item: PwceWorldItem = {
    itemRef: historical ? text(input.observationRef) : subjectRef, subjectRef, siteRef, property,
    ...(Object.hasOwn(input, "value") ? { value: input.value } : {}), knowledgeState, basis, sourceRevision, evidenceRefs,
    limitations: [...strings(input.limitations ?? []), ...(historical ? ["Historical observation; this is not a current world-state claim."] : [])],
  };
  for (const optional of ["mediaRefs", "watchRefs"]) if (input[optional] !== undefined && list(input[optional], 100).length) fail();
  const result = item as { -readonly [K in keyof PwceWorldItem]: PwceWorldItem[K] };
  result.sourceRevisionKind = "producerRevision";
  if (input.revision !== undefined) result.projectionRevision = revision(input.revision);
  for (const field of ["sourceRef", "quality", "unit", "reason"] as const) if (input[field] !== undefined) result[field] = text(input[field]);
  for (const field of ["eventTime", "recordedAt", "validUntil"] as const) if (input[field] !== undefined) result[field] = stamp(input[field]);
  for (const field of ["freshnessMs", "ageMs", "confidence"] as const) {
    const value = input[field];
    if (value === undefined) continue;
    if (field === "freshnessMs" && value === null) { result.freshnessMs = null; continue; }
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || (field === "confidence" && value > 1)) fail();
    if (field === "confidence") {
      if (expected.confidenceMeaning === undefined) continue;
      const meaning = text(expected.confidenceMeaning, 256);
      if (!meaning.trim()) fail();
      if (input.confidenceMeaning !== undefined) same(input.confidenceMeaning, meaning);
      result.confidenceMeaning = meaning;
    }
    result[field] = value;
  }
  if (input.freshnessState !== undefined) {
    if (!["current", "stale", "unknown"].includes(String(input.freshnessState))) fail();
    result.freshnessState = input.freshnessState as "current" | "stale" | "unknown";
  }
  if (input.freshnessAccepted !== undefined) {
    if (typeof input.freshnessAccepted !== "boolean") fail();
    result.freshnessAccepted = input.freshnessAccepted;
  }
  result.contradictions = list(input.contradictions ?? [], 100).map(candidate => {
    const entry = object(candidate), evidenceRef = text(entry.observationRef);
    if (!evidenceRefs.includes(evidenceRef)) fail();
    return { evidenceRef, sourceRef: text(entry.sourceRef), eventTime: stamp(entry.eventTime), ...(Object.hasOwn(entry, "value") ? { value: entry.value } : {}) };
  });
  if (knowledgeState === "conflicted" && result.contradictions.length < 2) fail();
  return result;
}

function boundedResult<T>(value: T, binding: PwceResponseBinding): T {
  if (Buffer.byteLength(JSON.stringify(value), "utf8") > (binding.maxBytes ?? 262_144)) fail("limit_exceeded");
  if (Date.parse(binding.authorityExpiresAt) <= (binding.now ?? Date.now())) fail("authority_expired");
  return value;
}

/** Map authenticated Gateway read results, never a canonical PWCE record store. */
export function mapPwceContextResponse(value: unknown, request: PwceContextMappingRequest): PwceQualifiedSlice {
  const { response, sites, maxItems, now } = envelope(value, request);
  if (!modeValues.includes(request.mode)) fail();
  for (const optional of ["mediaRefs", "watchRefs"]) if (response[optional] !== undefined && list(response[optional], 100).length) fail();
  rootSites(response, sites);
  if (sites.length > 1 && request.mode !== "current") fail("scope_mismatch");
  const detail = request.detail ?? "standard";
  if (!["summary", "standard", "evidence"].includes(detail)) fail();
  if (response.detail !== undefined || detail !== "standard") same(response.detail, detail);
  if (request.mode === "search" && request.text !== undefined) same(response.query, request.text);
  if (!["prepared", "search"].includes(request.mode)) {
    same(response.property, text(request.property));
    if (sites.length === 1) same(response.entityRef, text(request.subjectsBySite?.[sites[0]!] ?? request.subjectRef));
    else {
      const subjects = object(request.subjectsBySite);
      if (Object.keys(subjects).length !== sites.length || Object.keys(subjects).some(key => !sites.includes(key))) fail("scope_mismatch");
      for (const requestedSite of sites) text(subjects[requestedSite]);
    }
  }
  const sourceRevision = revision(response.sourceRevision ?? response.revision);
  if (request.mode === "prepared" && response.revision !== undefined && revision(response.revision) !== sourceRevision) fail();
  const evaluatedAt = stamp(response.evaluatedAt);
  const asOf = request.mode === "asOf" ? stamp(response.asOf) : evaluatedAt;
  if (request.mode === "asOf" && Date.parse(asOf) !== Date.parse(stamp(request.asOf))) fail("scope_mismatch");
  const knowledgeState = text(response.knowledgeState);
  if (![...states, "known"].includes(knowledgeState)) fail();
  const invalidationCursor = text(response.invalidationCursor, 128);
  if (!/^\d+$/.test(invalidationCursor)) fail();
  if (response.hasMore !== undefined && typeof response.hasMore !== "boolean") fail();
  const hasMore = response.hasMore === true;
  const nextCursor = response.nextCursor == null ? null : text(response.nextCursor, 512);
  if (["history", "asOf"].includes(request.mode) && hasMore !== (nextCursor !== null)) fail();
  if (!["history", "asOf", "prepared"].includes(request.mode) && (hasMore || nextCursor !== null)) fail();
  const inherited = { siteRef: sites.length === 1 ? sites[0] : undefined, entityRef: response.entityRef, property: response.property };
  const map = (raw: unknown, historical = false) => projections({ ...inherited, ...object(raw) }, sites, sourceRevision, request, historical);
  let items: PwceWorldItem[] = [], history: PwceWorldItem[] = [];
  const matches: { subjectRef: string; siteRef: string; displayName?: string }[] = [];
  const sources: { sourceRef: string; status: string; lastStatusReason?: string | null; lastEventTime?: string | null }[] = [];
  if (request.mode === "prepared") {
    items = list(response.inputs, maxItems).map(item => map(item));
    for (const raw of list(response.sources, 100)) {
      const entry = object(raw);
      const source = { sourceRef: text(entry.sourceRef), status: text(entry.status) } as (typeof sources)[number];
      if (entry.siteRef !== undefined) site(entry.siteRef, sites);
      if (entry.lastStatusReason !== undefined) source.lastStatusReason = entry.lastStatusReason === null ? null : text(entry.lastStatusReason, 2048);
      if (entry.lastEventTime !== undefined) source.lastEventTime = entry.lastEventTime === null ? null : stamp(entry.lastEventTime);
      sources.push(source);
    }
  } else if (request.mode === "search") {
    for (const raw of list(response.matches, maxItems)) {
      const entry = object(raw), displayName = optionalText(entry.displayName);
      matches.push({ subjectRef: text(entry.entityRef), siteRef: site(entry.siteRef, sites), ...(displayName === undefined ? {} : { displayName }) });
    }
  } else if (request.mode === "history" || request.mode === "asOf") {
    history = list(response.observations, maxItems).map(item => map(item, true));
    const from = request.from === undefined ? -Infinity : Date.parse(stamp(request.from));
    const to = request.mode === "asOf" ? Date.parse(asOf) : request.to === undefined ? Infinity : Date.parse(stamp(request.to));
    if (from > to || (hasMore && history.length === 0)) fail();
    const seen = new Set<string>();
    let prior = from;
    for (const entry of history) {
      const at = Date.parse(stamp(entry.eventTime));
      if (seen.has(entry.itemRef) || at < prior || at > to) fail("scope_mismatch");
      seen.add(entry.itemRef);
      prior = at;
    }
    if (request.mode === "asOf") {
      if (response.selected !== undefined) {
        if (["unknown", "conflicted", "unavailable", "notDetected"].includes(knowledgeState)) fail();
        const selected = object(response.selected);
        if (response.eventTime !== undefined) same(selected.eventTime, stamp(response.eventTime));
        const selectedAt = Date.parse(stamp(selected.eventTime));
        if (selectedAt > to || selectedAt < prior) fail("scope_mismatch");
        const evidenceRefs = strings(response.evidenceRefs);
        if (!evidenceRefs.includes(text(selected.observationRef))) fail();
        items = [map({ ...response, ...selected, evidenceRefs })];
      } else if (knowledgeState === "conflicted") items = [map(response)];
      else if (knowledgeState !== "unknown" && knowledgeState !== "unavailable" && knowledgeState !== "notDetected") fail();
    }
  } else items = response.items === undefined ? [map(response)] : list(response.items, maxItems).map(item => map(item));
  if (request.mode === "current" || request.mode === "explain") {
    const actual = new Set(items.map(item => item.siteRef));
    if (items.length !== sites.length || sites.some(site => !actual.has(site))) fail("scope_mismatch");
  }
  return boundedResult({
    ...(request.mode === "prepared" ? {} : { detail }),
    profileId: "lifestream-pwce.v1" as const, worldRef: request.worldRef, environmentRef: request.executionEnvironmentRef,
    siteRefs: [...sites], authorityContextRef: request.authorityContextRef, authorityExpiresAt: request.authorityExpiresAt,
    requestId: request.requestId, correlationId: request.correlationId, sourceRevision,
    queryMode: request.mode, evaluatedAt, receivedAt: new Date(now).toISOString(), asOf,
    ...(response.sliceRef === undefined ? {} : { sliceRef: text(response.sliceRef) }),
    invalidationCursor, knowledgeState, items, history, matches, sources, hasMore, nextCursor,
    limitations: strings(response.limitations ?? []),
  }, request);
}

export type PwceMappedEvidence = {
  readonly status: "known" | "unknown"; readonly worldRef: string; readonly environmentRef: string;
  readonly authorityContextRef: string; readonly authorityExpiresAt: string; readonly requestId: string; readonly correlationId: string;
  readonly evidenceRef: string; readonly limitations: readonly string[]; readonly item?: PwceWorldItem;
  readonly integrity?: Readonly<Record<string, string>>; readonly integrityStatus?: "producerReported";
  readonly transformationRefs?: readonly string[]; readonly dataClassification?: string; readonly reason?: string;
  readonly observationWorldId?: string;
  readonly observationEnvironment?: Readonly<Record<string, string>>;
  readonly provenance?: Readonly<Record<string, string | readonly string[]>>;
};
/** Evidence lookup needs its own currently authorized request; a reference is not permission. */
export function mapPwceEvidenceResponse(value: unknown, request: PwceResponseBinding & { readonly evidenceRef: string }): PwceMappedEvidence {
  const { response, sites } = envelope(value, request);
  for(const key of ['watchRefs','mediaRefs'])if(response[key]!==undefined&&list(response[key],100).length)fail();
  const evidenceRef = text(request.evidenceRef);
  if (response.status !== "known" && response.status !== "unknown") fail();
  const base: PwceMappedEvidence = { status: response.status, worldRef: request.worldRef, environmentRef: request.executionEnvironmentRef,
    authorityContextRef: request.authorityContextRef, authorityExpiresAt: request.authorityExpiresAt,
    requestId: request.requestId, correlationId: request.correlationId, evidenceRef, limitations: strings(response.limitations ?? []) };
  if (response.status === "unknown") { if (response.evidence !== undefined) fail(); return boundedResult({ ...base, ...(response.reason === undefined ? {} : { reason: text(response.reason) }) }, request); }
  const record = object(response.evidence), payload = object(record.payload), integrity = object(response.integrity);
  same(record.recordId, evidenceRef); same(record.recordKind, "observation");
  same(record.sourceId, text(response.sourceRef)); same(record.eventTime, stamp(response.eventTime)); same(record.recordedAt, stamp(response.recordedAt));
  const reportedIntegrity = Object.fromEntries(["schemeId", "schemeVersion", "covers", "value"].map(key => [key, text(integrity[key])]));
  const originalIntegrity = object(record.integrity);
  for (const [key, entry] of Object.entries(reportedIntegrity)) same(originalIntegrity[key], entry);
  const item = projections({ ...payload, observationRef: evidenceRef, sourceRef: response.sourceRef, eventTime: response.eventTime, recordedAt: response.recordedAt }, sites, reportedIntegrity.value!, { ...request, mode: "history" }, true);
  const metadata: { observationWorldId?: string; observationEnvironment?: Record<string, string>; provenance?: Record<string, string | string[]> } = {};
  if (record.worldId !== undefined) metadata.observationWorldId = text(record.worldId);
  if (record.environment !== undefined) {
    const environment = object(record.environment);
    metadata.observationEnvironment = Object.fromEntries(["environmentId", "environmentClass", "executionMode"].map(key => [key, text(environment[key])]));
  }
  const transformationRefs = strings(response.transformationRefs);
  if (record.provenance !== undefined) {
    const original = object(record.provenance), provenance: Record<string, string | string[]> = {};
    for (const key of ["producerId", "processId", "processVersion", "providerRef", "sourceRegistrationVersion", "configurationVersion"]) if (original[key] !== undefined) provenance[key] = text(original[key]);
    for (const key of ["inputRefs", "authorityRefs", "transformationRefs"]) if (original[key] !== undefined) provenance[key] = strings(original[key]);
    if (JSON.stringify(provenance.transformationRefs) !== JSON.stringify(transformationRefs)) fail();
    metadata.provenance = provenance;
  }
  const dataClassification = text(response.dataClassification);
  if (record.dataClassification !== undefined) same(record.dataClassification, dataClassification);
  return boundedResult({ ...base, ...metadata, item: { ...item, sourceRevisionKind: "evidenceIntegrity" as const }, integrity: reportedIntegrity, integrityStatus: "producerReported" as const, transformationRefs, dataClassification }, request);
}

type ObjectBinding = {
  readonly profileId:string; readonly profileVersion:string; readonly worldRef:string; readonly siteRef:string;
  readonly authorityExpiresAt:string; readonly now?:number;
};
type ReferenceBinding = ObjectBinding & {
  readonly ownerBinding:string; readonly recipientRef:string; readonly purpose:string; readonly selectorRevision?:string;
};
const hex=(s:unknown)=>/^[0-9a-f]{64}$/.test(text(s,64))?s as string:fail();
const localKey=(s:unknown)=>/^[a-zA-Z0-9][a-zA-Z0-9_.:-]{0,127}$/.test(text(s,128))?s as string:fail();
function opaque(s:unknown,kind:'item'|'watch'|'frame'){
 const value=text(s,96),prefix='pwce:'+kind+':';
 if(!value.startsWith(prefix)||!/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value.slice(prefix.length)))fail();
 return value;
}
function only(value:unknown,allowed:string[]){
 const row=object(value);
 if(Object.keys(row).some(key=>!allowed.includes(key)))fail();
 return row;
}
function bindObjects(expected:ObjectBinding){
 const now=expected.now??Date.now(),until=Date.parse(stamp(expected.authorityExpiresAt));
 same(expected.profileId,'pwce-object-assistance.v1');same(expected.profileVersion,'1.0.1');
 localKey(expected.worldRef);localKey(expected.siteRef);
 if(!Number.isFinite(now)||now>=until)fail('authority_expired');
 return {now,until};
}

/** Only for the separately pinned object profile after envelope and schema
 * validation. Main context and evidence transports still reject references. */
export function mapPwceObjectReferences(value:unknown,expected:ReferenceBinding){
 const {now,until}=bindObjects(expected);
 const root=only(value,['mediaRefs','watchRefs']);
 const seen=new Set<string>();
 const admit=(entry:Record<string,unknown>,id:string)=>{
  if(seen.has(id))fail();
  seen.add(id);
  same(entry.purpose,text(expected.purpose));same(entry.ownerBinding,hex(expected.ownerBinding));
  const expiresAt=stamp(entry.expiresAt),expiry=Date.parse(expiresAt);
  if(expiry<=now||expiry>until)fail('authority_expired');
  return expiresAt;
 };
 const mediaRefs=list(root.mediaRefs??[],8).map(value=>{
  const entry=only(value,['mediaRef','sourceRef','spaceRef','siteRef','ownerBinding','expiresAt',
   'purpose','integrity','use','acquiredAt','limitations']);
  const mediaRef=opaque(entry.mediaRef,'frame'),expiresAt=admit(entry,mediaRef);
  same(entry.siteRef,expected.siteRef);
  const use=only(entry.use,['classification','recipientRef','retention']);
  same(use.classification,'private');same(use.retention,'ephemeral');same(use.recipientRef,localKey(expected.recipientRef));
  const acquired=Date.parse(stamp(entry.acquiredAt));
  if(acquired>now||Date.parse(expiresAt)-acquired>30000||!['enrollment','identification'].includes(expected.purpose))fail();
  hex(entry.integrity);strings(entry.limitations,8);
  return Object.freeze({mediaRef,sourceRef:localKey(entry.sourceRef),spaceRef:localKey(entry.spaceRef),
   siteRef:expected.siteRef,purpose:expected.purpose,expiresAt});
 });
 const watchRefs=list(root.watchRefs??[],16).map(value=>{
  const entry=only(value,['watchRef','selectorRevision','ownerBinding','expiresAt','purpose','state','remainingEvents']);
  const watchRef=opaque(entry.watchRef,'watch'),expiresAt=admit(entry,watchRef);
  const selectorRevision=hex(expected.selectorRevision);
  same(entry.selectorRevision,selectorRevision);same(entry.state,'active');
  if(!['currentReading','roomFollowing'].includes(expected.purpose)||Date.parse(expiresAt)-now>60000||
   typeof entry.remainingEvents!=='number'||!Number.isInteger(entry.remainingEvents)||entry.remainingEvents<1||entry.remainingEvents>64)fail();
  return Object.freeze({watchRef,selectorRevision,purpose:expected.purpose,expiresAt});
 });
 return Object.freeze({mediaRefs:Object.freeze(mediaRefs),watchRefs:Object.freeze(watchRefs)});
}

export function mapPwceItemSighting(value:unknown,expected:ObjectBinding & {itemRef:string;maxAgeMs:number}){
 const {now,until}=bindObjects(expected);
 const row=only(value,['siteRef','itemRef','revision','state','evaluatedAt','validUntil','sightings','limitations']);
 same(row.siteRef,expected.siteRef);same(row.itemRef,opaque(expected.itemRef,'item'));
 if(typeof row.revision!=='number'||!Number.isSafeInteger(row.revision)||row.revision<1||
  !Number.isSafeInteger(expected.maxAgeMs)||expected.maxAgeMs<1||expected.maxAgeMs>86400000)fail();
 const evaluatedAt=stamp(row.evaluatedAt),evaluated=Date.parse(evaluatedAt);
 let cutoff=Math.min(Date.parse(stamp(row.validUntil)),until);
 if(evaluated>now||now>=cutoff||cutoff>evaluated+5000)fail('authority_expired');
 const limitations=strings(row.limitations,8);
 const sightings=list(row.sightings,8).map(s=>{
  const item=only(s,['siteRef','spaceRef','sourceRef','evidenceRef','occurredAt','recordedAt','basis','uncertainty']);
  same(item.siteRef,expected.siteRef);
  const occurredAt=stamp(item.occurredAt),recordedAt=stamp(item.recordedAt);
  if(Date.parse(occurredAt)>Date.parse(recordedAt)||Date.parse(recordedAt)>evaluated||
    !['observed','humanCorrected','derived'].includes(text(item.basis))||
    !['reported','unconfirmed','conflicting'].includes(text(item.uncertainty)))fail();
  return Object.freeze({siteRef:expected.siteRef,spaceRef:localKey(item.spaceRef),sourceRef:localKey(item.sourceRef),
   evidenceRef:localKey(item.evidenceRef),occurredAt,recordedAt,basis:text(item.basis),uncertainty:text(item.uncertainty)});
 });
 if(new Set(sightings.map(item=>item.evidenceRef)).size!==sightings.length)fail();
 const places=[...new Set(sightings.map(item=>item.spaceRef))];
 const first=sightings[0];
 let state=row.state;
 if(!first&&state!=='unavailable'||first&&state==='unavailable')fail();
 if(first){
  if(sightings.some(item=>item.occurredAt!==first.occurredAt||(item.uncertainty==='conflicting')!==(state==='conflicted'))||
    (places.length>1)!==(state==='conflicted'))fail();
  if(state==='current'){
   const expiry=Date.parse(first.occurredAt)+expected.maxAgeMs;
   if(now>=expiry)state='lastKnown';
   else cutoff=Math.min(cutoff,expiry);
  }
 }
 let description:string;
 switch(state){
  case 'current':description='Most recent reading at '+first!.occurredAt+' places it in '+first!.spaceRef+'.';break;
  case 'lastKnown':description='Last seen in '+first!.spaceRef+' at '+first!.occurredAt+'. Its current location is unknown.';break;
  case 'conflicted':description='Reports at '+first!.occurredAt+' disagree between '+places.join(', ')+'.';break;
  case 'unavailable':description='No authorized sighting is available.';break;
  default:return fail();
 }
 return Object.freeze({worldRef:expected.worldRef,siteRef:expected.siteRef,itemRef:expected.itemRef,
  revision:row.revision,evaluatedAt,validUntil:new Date(cutoff).toISOString(),state,description,
  sightings:Object.freeze(sightings),limitations:Object.freeze(limitations)});
}
