/** Pure review of already admitted, benign findings. No authority, delivery, storage or clock ownership. */
export type LocalWindow = { days: readonly number[]; startMinute: number; endMinute: number };
export type FindingIdentity = { owner: string; purpose: string; canonicalId: string; revision: string };
export type Finding = FindingIdentity & {
  eventAt: number | null;
  actionDeadline: number;
  earliestUsefulAt: number;
  expiresAt: number;
  sourceValidUntil: number;
  sourceRevisionCurrent: boolean;
  interest: "supported" | "tentative" | "declined";
  importance: "supported" | "none";
  area: "fit" | "notApplicable" | "uncertain" | "outside";
  handled: boolean;
  materialChangeSinceHandled: boolean; // supplied by the finding owner, not inferred from a new listing
};
export type TimingEvidence = {
  /** Actual user interaction or explicit timing-feedback instant, not message creation/replay time.
   * A delayed reaction is not availability evidence unless the owner explicitly qualifies the timing meaning. */
  at: number; zone: string; session: string; permitted: boolean;
  kind: "initiated" | "positiveTiming" | "badTiming" | "topicCorrection" | "presence" | "silence";
};
export type TimingPolicy = {
  current: boolean; permitted: boolean; zone: string; zoneConfirmed: boolean;
  zoneConfirmedSince: number;
  contactHours: readonly LocalWindow[];
  quietHours: readonly LocalWindow[];
  preferredHours: readonly LocalWindow[] | null;
  learn: boolean;
  /** Complete, bounded owner-scoped view of current permitted evidence revisions; edits replace, clears withdraw. */
  history: readonly TimingEvidence[];
};
export type ReviewContext = {
  now: number; privateAudience: boolean; privateRoute: boolean;
  interaction: boolean; availabilityConfirmed: boolean;
  restrictionsClear: boolean; contactLimitsClear: boolean;
};
/** Current owner-scoped receipt view; a handled revision never becomes new because of a reaction edit. */
export type FindingReceipt = FindingIdentity & { status: "handled" | "ambiguous" };
export type Review = {
  disposition: "discard" | "verify" | "hold" | "consider";
  reason: string; nextEvaluationAt: number | null;
  authority: false;
};
const minute = 60_000;
const day = 24 * 60 * minute;
const week = 7 * day;
const weekMinutes = week / minute;
/** Computational input ceilings, not retention or contact policy. Oversized views fail closed; never truncate receipts. */
export const findingReviewBounds = Object.freeze({ windows: 64, evidence: 256, receipts: 256, offsetProbes: 256 });
const instant = (v: number) => Number.isSafeInteger(v) && Math.abs(v) <= 8.64e15;
function calendar(zone: string) {
  if (!zone || /^[+-]/u.test(zone)) return null;
  try {
    return new Intl.DateTimeFormat("en-US", { timeZone: zone, calendar: "iso8601",
      numberingSystem: "latn", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", weekday: "short", hourCycle: "h23" });
  } catch { return null; }
}
function local(cal: Intl.DateTimeFormat, at: number) {
  const p = Object.fromEntries(cal.formatToParts(at).map(({type,value}) => [type,value]));
  return { date: [p.year,p.month,p.day].join("-"),
    weekday: ["Sun","Mon","Tue","Wed","Thu","Fri","Sat"].indexOf(p.weekday ?? ""),
    minute: Number(p.hour) * 60 + Number(p.minute) };
}
function validWindows(windows: readonly LocalWindow[]) {
  return windows.length <= findingReviewBounds.windows && windows.every(w => w.days.length > 0 && w.days.length <= 7 && w.days.every(d => Number.isInteger(d) && d >= 0 && d <= 6)
    && Number.isInteger(w.startMinute) && Number.isInteger(w.endMinute)
    && w.startMinute >= 0 && w.startMinute < 1440 && w.endMinute > 0 && w.endMinute <= 1440
    && w.startMinute < w.endMinute);
}
function inWindows(windows: readonly LocalWindow[], l: ReturnType<typeof local>) {
  return windows.some(w => w.days.includes(l.weekday) && l.minute >= w.startMinute && l.minute < w.endMinute);
}
const weekend = (d: number) => d === 0 || d === 6;
export function sameFinding(a: FindingIdentity, b: FindingIdentity): boolean {
  return a.owner === b.owner && a.purpose === b.purpose && a.canonicalId === b.canonicalId;
}

/** One vote per comparable window per local day, and one positive vote per session; conflicting/negative timing evidence lowers the window's score.
 * Evidence is supplied already scoped by the host; explicit topic corrections do not enter timing. */
export function learnedPreferenceBasis(policy: TimingPolicy, now: number): { window: LocalWindow; supportingDays: number; negativeDays: number }[] {
  const cal = calendar(policy.zone);
  if (!cal || !policy.learn || !policy.current || !policy.permitted || !policy.zoneConfirmed
      || policy.history.length > findingReviewBounds.evidence || !validWindows(policy.contactHours) || !validWindows(policy.quietHours)
      || !instant(now) || !instant(policy.zoneConfirmedSince) || policy.zoneConfirmedSince > now) return [];
  const seenSessions = new Set<string>();
  const votes = new Map<string, { positive: Set<string>; negative: Set<string> }>();
  const history = [...policy.history].sort((a,b) => a.at-b.at);
  for (const e of history) {
    if (e.permitted !== true || e.zone !== policy.zone || !instant(e.at) || e.at > now
      || e.at < Math.max(now - 28 * day, policy.zoneConfirmedSince)
      || !["initiated","positiveTiming","badTiming"].includes(e.kind) || !e.session) continue;
    const l = local(cal,e.at);
    if (!inWindows(policy.contactHours,l) || inWindows(policy.quietHours,l)) continue;
    const key = String(Number(weekend(l.weekday))) + ":" + Math.floor(l.minute / 60);
    const bucket = votes.get(key) ?? {positive: new Set<string>(), negative: new Set<string>()};
    if (e.kind === "badTiming") bucket.negative.add(l.date);
    else if (!seenSessions.has(e.session)) {
      seenSessions.add(e.session);
      bucket.positive.add(l.date);
    }
    votes.set(key,bucket);
  }
  const result: { window: LocalWindow; supportingDays: number; negativeDays: number }[] = [];
  for (const group of [0,1]) {
    let best = -1, score = 0, supportingDays = 0, negativeDays = 0;
    for (let h = 0; h < 24; h++) {
      const v = votes.get(group + ":" + h);
      if (!v) continue;
      const support = [...v.positive].filter(d => !v.negative.has(d)).length;
      const rank = support - v.negative.size;
      if (support >= 3 && rank > score) { best = h; score = rank; supportingDays = support; negativeDays = v.negative.size; }
    }
    if (best >= 0) result.push({window:{days: group ? [0,6] : [1,2,3,4,5], startMinute: best*60,endMinute: (best+1)*60}, supportingDays, negativeDays});
  }
  return result;
}

export function learnedHours(policy: TimingPolicy, now: number): LocalWindow[] {
  return learnedPreferenceBasis(policy,now).map(b => b.window);
}

type Range = { start: number; end: number };
/** Normalize the weekly wall-clock intersection once, not once per UTC minute.
 * Each array is a difference map of local minutes, capped at 10081 entries. */
function weeklyRanges(contact: readonly LocalWindow[], quiet: readonly LocalWindow[], preference: readonly LocalWindow[]) {
  const mask = (windows: readonly LocalWindow[]) => {
    const delta = new Int16Array(weekMinutes + 1);
    for (const w of windows) for (const d of new Set(w.days)) {
      delta[d * 1440 + w.startMinute]!++;
      delta[d * 1440 + w.endMinute]!--;
    }
    return delta;
  };
  const a = mask(contact), q = mask(quiet), p = mask(preference);
  const allowed: Range[] = [], preferred: Range[] = [];
  let ca = 0, cq = 0, cp = 0, openAllowed = -1, openPreferred = -1;
  for (let i = 0; i <= weekMinutes; i++) {
    ca += a[i]!; cq += q[i]!; cp += p[i]!;
    const yes = i < weekMinutes && ca > 0 && cq === 0;
    const pref = yes && cp > 0;
    if (yes && openAllowed < 0) openAllowed = i;
    if (!yes && openAllowed >= 0) { allowed.push({start:openAllowed * minute,end:i * minute}); openAllowed = -1; }
    if (pref && openPreferred < 0) openPreferred = i;
    if (!pref && openPreferred >= 0) { preferred.push({start:openPreferred * minute,end:i * minute}); openPreferred = -1; }
  }
  return {allowed,preferred};
}
function nextInRange(ranges: readonly Range[], start: number, end: number, offset: number): number | null {
  if (ranges.length === 0 || start >= end) return null;
  // Unix epoch is Thursday; shift to a Sunday-based week before taking modulo.
  const localWeek = ((start + offset + 4 * day) % week + week) % week;
  let low = 0, high = ranges.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (ranges[mid]!.end <= localWeek) low = mid + 1; else high = mid;
  }
  const delta = low === ranges.length ? week - localWeek + ranges[0]!.start
    : Math.max(0,ranges[low]!.start - localWeek);
  const at = start + delta;
  return at < end ? at : null;
}

/** IANA offset segments: hourly probes (tzdb transitions are separated by more
 * than an hour), then binary search the changed offset boundary to a millisecond.
 * Local intervals are intersected with each actual UTC segment; skipped wall
 * minutes never exist, repeated ones may occur twice, including half-hour folds.
 * At most 256 offset probes, independent of the width of any contact window.
 * An exhausted/unsupported calendar returns uncertainty, never guessed times.
 * Host must run this in the bounded background lane, not the speech hot path.
 * Cold Intl initialization can exceed a 50ms CPU slice: prewarm off that lane,
 * qualify on the target host, yield between findings, and isolate/defer work
 * rather than invoke synchronously in a shared lane if the slice budget cannot be met. */
function candidateTimes(zone: string, start: number, limit: number, allowed: readonly Range[], preferred: readonly Range[]) {
  let first: number | null = null, chosen: number | null = null;
  if (allowed.length === 0 || start >= limit) return {first,chosen};
  try {
    const cal = new Intl.DateTimeFormat("en-US",{timeZone:zone,timeZoneName:"longOffset"});
    let probes = 0;
    const offsetAt = (at: number) => {
      if (++probes > findingReviewBounds.offsetProbes) throw new Error("offset budget");
      const name = cal.formatToParts(at).find(p => p.type === "timeZoneName")?.value;
      if (name === "GMT") return 0;
      const m = /^GMT([+-])(\d{2}):(\d{2})(?::(\d{2}))?$/u.exec(name ?? "");
      if (!m) throw new Error("calendar offset");
      return (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 3600 + Number(m[3]) * 60 + Number(m[4] ?? 0)) * 1000;
    };
    let segmentStart = start, previousProbe = start, current = offsetAt(start);
    const evaluate = (end: number) => {
      first ??= nextInRange(allowed,segmentStart,end,current);
      chosen ??= nextInRange(preferred,segmentStart,end,current);
      return chosen !== null || (first !== null && preferred.length === 0);
    };
    for (let probe = Math.min(start + 60 * minute,limit - 1); ; probe = Math.min(probe + 60 * minute,limit - 1)) {
      const next = offsetAt(probe);
      if (next !== current) {
        let lo = previousProbe, hi = probe;
        // The previous hourly probe had the current offset. Narrow to that hour.
        while (hi - lo > 1) {
          const mid = lo + Math.floor((hi - lo) / 2);
          if (offsetAt(mid) === current) lo = mid; else hi = mid;
        }
        if (evaluate(hi)) return {first,chosen};
        segmentStart = hi;
        current = next;
      }
      // The offset is constant through this probe; no need to inspect later
      // segments once the first eligible preferred instant has been found.
      if (evaluate(probe + 1)) return {first,chosen};
      segmentStart = probe + 1;
      previousProbe = probe;
      if (probe === limit - 1) return {first,chosen};
    }
  } catch { return null; }
}
/** Returns a review hint, not permission. All host checks must be independently repeated.
 * Windows are split at midnight by the caller; calendar search covers at most eight days. */
export function reviewFinding(f: Finding, p: TimingPolicy, c: ReviewContext, receipts: readonly FindingReceipt[]): Review {
  const out = (disposition: Review["disposition"], reason: string, nextEvaluationAt: number | null = null): Review =>
    ({disposition,reason,nextEvaluationAt,authority:false});
  if (p.current !== true || p.permitted !== true) return out("hold","permissionNotCurrent");
  if (![c.now,f.actionDeadline,f.earliestUsefulAt,f.expiresAt,f.sourceValidUntil].every(instant)
      || (f.eventAt !== null && !instant(f.eventAt)) || !f.owner || !f.purpose || !f.canonicalId || !f.revision)
    return out("verify","invalidMetadata");
  if (receipts.length > findingReviewBounds.receipts || p.history.length > findingReviewBounds.evidence) return out("hold","reviewInputBoundExceeded");
  if (f.handled || receipts.some(r => sameFinding(f,r) && r.status === "handled" && (r.revision === f.revision || f.materialChangeSinceHandled !== true)))
    return out("discard","alreadyHandled");
  if (receipts.some(r => sameFinding(f,r) && r.status === "ambiguous")) return out("hold","receiptUnresolved");
  if (c.now >= f.expiresAt) return out("discard","expired");
  if (c.now >= f.actionDeadline) return out("verify","deadlinePassed");
  if (f.sourceRevisionCurrent !== true || c.now >= f.sourceValidUntil) return out("verify","sourceNotCurrent");
  if (f.interest === "declined" || f.area === "outside") return out("discard","relevanceCorrection");
  if (f.area !== "fit" && f.area !== "notApplicable") return out("verify","areaUncertain");
  if (f.interest !== "supported" && f.importance !== "supported") return out("hold","relevanceInsufficient");
  const cal = calendar(p.zone);
  if (!cal || p.zoneConfirmed !== true || !validWindows(p.contactHours) || !validWindows(p.quietHours)
      || (p.preferredHours !== null && !validWindows(p.preferredHours))) return out("hold","timeRulesUncertain");
  const end = Math.min(f.actionDeadline,f.expiresAt,f.sourceValidUntil);
  const start = Math.max(c.now,f.earliestUsefulAt);
  const limit = Math.min(end,start + 8*day);
  const preferred = p.preferredHours ?? learnedHours(p,c.now);
  const ranges = weeklyRanges(p.contactHours,p.quietHours,preferred);
  const times = candidateTimes(p.zone,start,limit,ranges.allowed,ranges.preferred);
  if (!times) return out("hold","timeRulesUncertain");
  const {first,chosen} = times;
  if (first === null) return out("hold","noUsefulContactWindow", end > c.now ? end : null);
  // Sparse history is interaction-only; never infer a background route from activity.
  if (preferred.length === 0 && c.interaction !== true) return out("hold","awaitPrivateInteraction",end);
  const selected = chosen ?? first;
  if (selected > c.now) return out("hold", chosen === null ? "earliestPermittedWindow" : "preferredWindow",selected);
  if (c.privateAudience !== true || c.privateRoute !== true || c.availabilityConfirmed !== true
      || c.restrictionsClear !== true || c.contactLimitsClear !== true) return out("hold","currentRestrictions",end);
  if (chosen === null && preferred.length > 0 && c.interaction !== true) return out("hold","awaitPrivateInteraction",end);
  return out("consider",chosen !== null ? "preferredWindow" : "eligiblePrivateInteraction",c.now);
}
