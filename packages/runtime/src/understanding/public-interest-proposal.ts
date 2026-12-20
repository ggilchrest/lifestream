/** Pure, inert proposal policy. Only the trusted owner can supply current scoped
 * projections and admit work later. No raw text, provider, scheduler or delivery port.
 * Built-ins are the default; a separate trusted host projection can extend them. */
const labels = {
  orchestralMusic: "orchestral music", gameMusic: "video game music",
  folkMusic: "folk music", regionalCuisine: "regional cuisine",
  culinaryCulture: "culinary culture", traditionalCrafts: "traditional crafts",
  gameCulture: "video game culture", japaneseCulture: "Japanese culture",
} as const;
type BuiltinInterest = keyof typeof labels;
export type PublicInterest = BuiltinInterest | `catalog:${string}`;
export type PublicDomain = "music" | "culture" | "food";
export type PublicFormat = "performance" | "recording" | "exhibition" | "restaurant" | "article" | "fanfiction";
// Domain, format, public question fragment, area required, related-domain exploration.
type Template = readonly [PublicDomain, PublicFormat, string, boolean, boolean?];
const music = [
  ["music", "performance", "upcoming public performances", true],
  ["music", "recording", "new recordings", false],
] as const satisfies readonly Template[];
const culture = [
  ["culture", "exhibition", "public exhibitions", true],
  ["culture", "article", "public cultural coverage", false],
] as const satisfies readonly Template[];
const food = ["food", "restaurant", "new regional restaurants", true] as const satisfies Template;
const relatedFood = ["food", "restaurant", "new regional restaurants", true, true] as const satisfies Template;
const templates: Record<BuiltinInterest, readonly Template[]> = {
  orchestralMusic: music, gameMusic: music, folkMusic: music,
  regionalCuisine: [food, ...culture], culinaryCulture: [food, ...culture],
  traditionalCrafts: culture, gameCulture: [...culture, ["culture", "fanfiction", "public fanfiction releases", false]],
  japaneseCulture: [...culture, relatedFood],
};
const domains: readonly PublicDomain[] = ["music", "culture", "food"];
const formats: readonly PublicFormat[] = ["performance", "recording", "exhibition", "restaurant", "article", "fanfiction"];
export type ProjectionRef = { id: string; revision: number; validUntil: number };
export type InterestProjection = ProjectionRef & { subject: PublicInterest; subjectRevision?: number; basis: "explicit" | "tentativeReaction" | "tentativeObservation"; relevance: number };
/** This contract is supplied only by the trusted host after semantic review of
 * non-personal public labels. A string shape or claimed provenance is NOT review. */
export type ReviewedPublicSubject = ProjectionRef & {
  provenance: "reviewedPublicCatalog"; classification: "nonPersonalPublicTopic";
  label: string; review: ProjectionRef;
  formats: readonly {domain: PublicDomain; format: PublicFormat; related: boolean}[];
};
type MaterialKind = "announcementChanged" | "coverageStale" | "windowApproaching";
type MaterialBaseline = {kind: MaterialKind; id: string; revision: number};
export type MaterialRepeat = {
  provenance: "trustedPublicMetadata"; subject: PublicInterest; subjectRevision?: number; format: PublicFormat; areaId?: string; areaRevision?: number;
  priorAttemptAt: number; evidence: ProjectionRef; observedAt: number;
  savedFindingDue: boolean;
} & ({kind: "announcementChanged"} | {kind: "coverageStale"; staleSince: number} | {kind: "windowApproaching"; windowAt: number});
/** Separate trust boundary, not client/model/user input. Snapshot must be supplied
 * by the owner adapter; the adapter remains responsible for actual verification. */
export type TrustedProposalMetadata = {scope: ProjectionRef; catalog: readonly ReviewedPublicSubject[]; repeatReasons: readonly MaterialRepeat[]};
export type PublicCorrection = ProjectionRef & { subject: PublicInterest | "all"; format: PublicFormat | "all" };
export type ProposalScope = {
  mode: "providedOnly" | "approvedTopics" | "openEnded";
  publicEnabled: boolean; current: boolean; sourceAllowed: boolean;
  scope: ProjectionRef; area?: ProjectionRef; // only an opaque, separately permitted coarse public area; never a location string
  allowedDomains: readonly PublicDomain[]; excludedTopics: readonly PublicInterest[];
  corrections: readonly PublicCorrection[];
};
export type Attempt = {
  subject: PublicInterest; subjectRevision?: number; format: PublicFormat; areaId?: string; areaRevision?: number;
  attemptedAt: number; nextEligibleAt: number; evidenceId: string; evidenceRevision: number;
  outcome: "empty" | "incomplete" | "covered";
  materialBaseline?: MaterialBaseline;
};
export type ProposalInput = {
  now: number; policy: ProposalScope; interests: readonly InterestProjection[];
  jobsUsed: number; jobsLimit: number; concurrent: number; foreground: boolean;
  requestLimit: number; requestCost: number; explorationEnabled: boolean;
  coverage: Readonly<Record<PublicDomain, number>>; attempts: readonly Attempt[];
};
export type InterestProposal = {
  status: "proposalOnly"; subject: PublicInterest; domain: PublicDomain; format: PublicFormat;
  question: string; area?: ProjectionRef; scope: ProjectionRef; evidence: ProjectionRef;
  basis: InterestProjection["basis"]; purpose: "publicInterestExploration";
  maxRequests: number; reason: "uncovered" | "rotated" | "evidenceChanged" | MaterialKind;
  catalogSubject?: ProjectionRef; catalogReview?: ProjectionRef; materialEvidence?: ProjectionRef;
  nextEligibleAt: number;
};
export type ProposalDecision = InterestProposal | { status: "noWork"; reason: "legacyMode" | "scopeUnavailable" | "invalidProjection" | "budgetOrPriority" | "noViableCandidate" };
const interval = 6 * 60 * 60 * 1000;
const opaque = (id: unknown): id is string => typeof id === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
const integer = (n: number) => Number.isSafeInteger(n) && n >= 0;
const ref = (r: ProjectionRef, now: number) => opaque(r.id) && integer(r.revision) && r.revision > 0 && integer(r.validUntil) && r.validUntil > now;
const copy = (r: ProjectionRef): ProjectionRef => ({id: r.id, revision: r.revision, validUntil: r.validUntil});
const known = (s: PublicInterest): s is BuiltinInterest => Object.hasOwn(labels, s);
const catalogKey = (id: string): PublicInterest => `catalog:${id}`;
const validSubject = (s: PublicInterest) => known(s) || (typeof s === "string" && s.startsWith("catalog:") && opaque(s.slice(8)));
const fixedTemplates: readonly Template[] = [...music, ...culture, food, ["culture", "fanfiction", "public fanfiction releases", false]];
const materialKinds: readonly MaterialKind[] = ["announcementChanged", "coverageStale", "windowApproaching"];
// Secondary syntax fence only. The trusted catalog reviewer must establish the
// actual public non-personal meaning; no title, address, URL or free-form question.
const safeLabel = (s: string) => typeof s === "string" && s.length >= 3 && s.length <= 64 && /^[a-z]+(?:[ -][a-z]+){0,6}$/.test(s);
const validCatalog = (c: ReviewedPublicSubject, now: number) => ref(c, now) && ref(c.review, now) && c.provenance === "reviewedPublicCatalog" && c.classification === "nonPersonalPublicTopic" && safeLabel(c.label) &&
  c.formats.length > 0 && c.formats.length <= fixedTemplates.length && c.formats.every(f => typeof f.related === "boolean" && fixedTemplates.some(t => t[0] === f.domain && t[1] === f.format)) &&
  new Set(c.formats.map(f => f.format)).size === c.formats.length;
const validBaseline = (b: MaterialBaseline) => materialKinds.includes(b.kind) && opaque(b.id) && integer(b.revision) && b.revision > 0;
function materialMatch(r: MaterialRepeat, a: Attempt, now: number, area: ProjectionRef | undefined, subjectRevision: number | undefined): boolean {
  const b = a.materialBaseline;
  if (!b || a.outcome === "incomplete" || r.provenance !== "trustedPublicMetadata" || r.savedFindingDue !== false || !ref(r.evidence, now) || r.kind !== b.kind || r.evidence.id !== b.id || r.evidence.revision <= b.revision ||
      r.subject !== a.subject || r.subjectRevision !== a.subjectRevision || a.subjectRevision !== subjectRevision || r.format !== a.format || r.areaId !== a.areaId || r.areaRevision !== a.areaRevision || a.areaRevision !== area?.revision ||
      r.priorAttemptAt !== a.attemptedAt || !integer(r.observedAt) || r.observedAt <= a.attemptedAt || r.observedAt > now) return false;
  switch (r.kind) {
    case "announcementChanged": return true;
    case "coverageStale": return integer(r.staleSince) && r.staleSince > a.attemptedAt && r.staleSince <= r.observedAt;
    case "windowApproaching": return integer(r.windowAt) && r.windowAt > now && r.windowAt - now <= 7 * 24 * 60 * 60 * 1000;
    default: return false;
  }
}
const no = (reason: Extract<ProposalDecision, {status: "noWork"}>["reason"]): ProposalDecision => ({status: "noWork", reason});

/** It is deliberately not an exact-topic planner: legacy modes are delegated unchanged.
 * Host must resolve refs, confirm revocation/currentness and apply independent grants.
 * Evidence already withdrawn (including cleared reaction) must not be in the snapshot. */
export function selectPublicInterestProposal(input: ProposalInput, trusted?: TrustedProposalMetadata): ProposalDecision {
  const {policy: p, now} = input;
  if (p.mode !== "openEnded") return no("legacyMode");
  if (p.publicEnabled !== true || p.current !== true || p.sourceAllowed !== true || !ref(p.scope, now)) return no("scopeUnavailable");
  if (!integer(now) || now > Number.MAX_SAFE_INTEGER - interval || input.interests.length > 64 || p.corrections.length > 64 || input.attempts.length > 256 ||
      p.allowedDomains.length > domains.length || p.excludedTopics.length > 64 ||
      p.allowedDomains.some(d => !domains.includes(d)) || p.excludedTopics.some(s => !validSubject(s)) ||
      p.corrections.some(c => !ref(c, now) || (c.subject !== "all" && !validSubject(c.subject)) || (c.format !== "all" && !formats.includes(c.format))) ||
      (p.area !== undefined && !ref(p.area, now)) || domains.some(d => !integer(input.coverage[d])) ||
      input.attempts.some(a => !validSubject(a.subject) || !formats.includes(a.format) || (a.areaId !== undefined && !opaque(a.areaId)) ||
        (a.areaRevision !== undefined && (a.areaId === undefined || !integer(a.areaRevision) || a.areaRevision < 1)) || (a.subjectRevision !== undefined && (!integer(a.subjectRevision) || a.subjectRevision < 1)) ||
        !integer(a.attemptedAt) || a.attemptedAt > now || !integer(a.nextEligibleAt) || a.nextEligibleAt < a.attemptedAt || !opaque(a.evidenceId) || !integer(a.evidenceRevision) ||
        !["empty", "incomplete", "covered"].includes(a.outcome) || (a.materialBaseline !== undefined && !validBaseline(a.materialBaseline)))) return no("invalidProjection");
  if (trusted && (!ref(trusted.scope, now) || trusted.scope.id !== p.scope.id || trusted.scope.revision !== p.scope.revision || trusted.catalog.length > 32 || trusted.repeatReasons.length > 64 || new Set(trusted.catalog.map(c => c.id)).size !== trusted.catalog.length)) return no("invalidProjection");
  const catalog = new Map((trusted?.catalog ?? []).filter(c => validCatalog(c, now)).map(c => [catalogKey(c.id), c]));
  if (![input.jobsUsed, input.jobsLimit, input.concurrent, input.requestLimit, input.requestCost].every(integer) || input.foreground !== false ||
      input.concurrent !== 0 || input.jobsUsed >= Math.min(8, input.jobsLimit) || input.requestCost < 1 || input.requestCost > Math.min(4, input.requestLimit)) return no("budgetOrPriority");
  const candidates: {proposal: InterestProposal; coverage: number; relevance: number}[] = [];
  for (const e of input.interests) {
    // An unknown label is never serialized. Only approved vocabulary and explicit
    // or current tentative evidence can support a proposal. Silence is not a basis.
    const c = catalog.get(e.subject);
    const builtin = known(e.subject) ? e.subject : undefined;
    if ((!builtin && (!c || e.subjectRevision !== c.revision)) || !ref(e, now) || !["explicit", "tentativeReaction", "tentativeObservation"].includes(e.basis) ||
        !Number.isFinite(e.relevance) || e.relevance < 0.5 || e.relevance > 1 || p.excludedTopics.includes(e.subject)) continue;
    const subjectTemplates: readonly Template[] = builtin ? templates[builtin] : c!.formats.map(f => {
      const t = fixedTemplates.find(t => t[0] === f.domain && t[1] === f.format)!;
      return [t[0], t[1], t[2], t[3], f.related];
    });
    for (const [domain, format, objective, local, related] of subjectTemplates) {
      if (!p.allowedDomains.includes(domain) || (local && !p.area) || (related && !input.explorationEnabled) ||
          p.corrections.some(c => (c.subject === "all" || c.subject === e.subject) && (c.format === "all" || c.format === format))) continue;
      const area = local ? p.area : undefined;
      const previous = input.attempts.filter(a => a.subject === e.subject && a.format === format && a.areaId === area?.id);
      // Empty/incomplete runs retain the longer owner backoff even if evidence
      // changes. After backoff a new explicit revision of the same evidence can
      // reopen a question; arbitrary new observations cannot reset repetition.
      if (previous.some(a => now < Math.max(a.nextEligibleAt, a.attemptedAt + interval * (a.outcome === "covered" ? 1 : 2)))) continue;
      const explicitChange = previous.every(a => e.basis === "explicit" && e.id === a.evidenceId && e.revision > a.evidenceRevision);
      const latest = previous.reduce<Attempt | undefined>((best,a) => !best || a.attemptedAt > best.attemptedAt ? a : best, undefined);
      // A saved finding due is a host reevaluation, not a duplicate search.
      if (latest && trusted?.repeatReasons.some(r => r.savedFindingDue === true && r.subject === latest.subject && r.format === latest.format && r.areaId === latest.areaId && r.priorAttemptAt === latest.attemptedAt && ref(r.evidence, now))) continue;
      const material = latest && previous.filter(a => a.attemptedAt === latest.attemptedAt).length === 1 ? trusted?.repeatReasons.find(r => materialMatch(r, latest, now, area, c?.revision)) : undefined;
      if (latest && !explicitChange && !material) continue;
      const reason = latest ? explicitChange ? "evidenceChanged" : material!.kind : input.explorationEnabled && domains.some(d => p.allowedDomains.includes(d) && input.coverage[d] > input.coverage[domain]) ? "rotated" : "uncovered";
      candidates.push({proposal: {status: "proposalOnly", subject: e.subject, domain, format,
        question: `What ${objective} relate to ${builtin ? labels[builtin] : c!.label}?`, ...(area ? {area: copy(area)} : {}), scope: copy(p.scope), evidence: copy(e), basis: e.basis,
        ...(c ? {catalogSubject: copy(c), catalogReview: copy(c.review)} : {}), ...(material && !explicitChange ? {materialEvidence: copy(material.evidence)} : {}),
        purpose: "publicInterestExploration", maxRequests: input.requestCost, reason, nextEligibleAt: now + interval},
        coverage: input.coverage[domain], relevance: e.relevance * (e.basis === "explicit" ? 1 : 0.7)});
    }
  }
  candidates.sort((a,b) => (input.explorationEnabled ? a.coverage - b.coverage : 0) || b.relevance - a.relevance || a.proposal.subject.localeCompare(b.proposal.subject) || a.proposal.format.localeCompare(b.proposal.format) || a.proposal.evidence.id.localeCompare(b.proposal.evidence.id) || b.proposal.evidence.revision - a.proposal.evidence.revision);
  return candidates[0]?.proposal ?? no("noViableCandidate");
}
