import type { BackgroundResult, BackgroundWork } from '@lifestream/runtime/understanding/coordinator';
import type { EmailLocation, EmailTriage } from './contract.ts';
import {EMAIL_EXCERPT_LIMIT,selectEmailExcerpt,type EmailSelection} from './excerpt.ts';
export {EMAIL_EXCERPT_LIMIT,selectEmailExcerpt};

export type EmailQualityObservation = {
  location: EmailLocation;
  result?: EmailTriage;
  truncated?: boolean;
};

const ACTION_VERB = '(?:confirm|respond|reply|review|decide|approve|send|submit|complete|register|pay)';
const ACTION_OBJECT = "(?:receipt|availability|(?:the|this|that|your|our|my|a|an)\\s+(?:(?!(?:is|are|was|were|be|has|have|had|will|can|could|would|should|by|before|at|on|in|for|and|or|to|that|which)\\b)[a-z]+(?:[-'][a-z]+)?\\s+){0,2}(?:window|appointment|booking|schedule|agenda|draft|proof|proposal|form|payment|plan|request|document|report|file|drawing|details|estimate|budget|invoice|application|contract|agreement|reservation|order|selection|registration))";
const RELATIVE_DEADLINE = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm) today$/iu;
const CITED_TIME = /\b(?:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z|\d{1,2}(?::\d{2})?\s*(?:am|pm) today)\b/giu;
const MENTIONED_CLOCK = /\b(?:\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z|\d{1,2}(?::\d{2})?\s*(?:am|pm))\b/giu;
const ZONE_CONTEXT = /\b(?:time[ -]?zone|UTC|GMT|[ECMP][SD]T|JST|IST|CET|CEST|BST|[AN]E[SD]T)\b|\b(?:Pacific|Eastern|Central|Mountain|Atlantic|local) (?:standard |daylight )?time\b|(?<![\w\d])[+-]\d{2}:?\d{2}\b|\b(?:Africa|America|Antarctica|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc|US|Canada)\/[a-z_+-]+(?:\/[a-z_+-]+)?\b|\b(?:all|these|those|the) times? (?:above |below |in this (?:email|message) )?(?:are|were|is|use|mean)\b/iu;
const CITY_TIME = /\b(?:(?:in|use|using) [A-Z][a-z]+(?: [A-Z][a-z]+){0,2}|[A-Z][a-z]+ [A-Z][a-z]+) (?:local )?times?\b/u;
const SHORT_ZONE = /\b(?:PT|ET|CT|MT|AT|BST)\b/u;
const CORRECTED_CLOCK = /\b(?:correction|make that|instead|actually|moved to|revised to)\b[^.!?;]{0,64}\b\d{1,2}(?::\d{2})?\s*(?:am|pm)\b/iu;
const REPLACEMENT_TIME = /(?:^|[.!?;]\s+)\s*(?:correction\s*[:,]?\s*|actually\s*,?\s*|instead\s*,\s*|make that\s+)(?:\p{L}+\s+){0,5}(?:today|tomorrow|next\s+\p{L}+|\d{4}-\d{2}-\d{2})\b/iu;
const SUPERSEDED_DEADLINE = new RegExp(
  `\\b(?:deadline|due date|cutoff)(?<plural>s)?\\s+(?:for (?<object>${ACTION_OBJECT})\\s+)?(?:(?:has|have|had|was|were|is|are)\\s+)?(?:been\\s+)?(?:(?:[a-z]+ly|now|just|already|also)\\s+){0,2}(?:moved|changed|rescheduled|extended|postponed|revised)\\b`, 'giu',
);
const DEADLINE_SUBJECT = new RegExp(`(?:^|[.!?]\\s+)\\s*(${ACTION_OBJECT})\\s+$`, 'iu');
const STANDALONE_CHANGE_END = /^(?:\s+to\s+(?:today|tomorrow|\d{4}-\d{2}-\d{2}))?\s*(?:$|\.(?!\s+(?:as|so)\s+(?:was|were|is|are|has|have|had)\b)(?=\s|$))/iu;
const DEADLINE_TOPICS = [
  /\b(?:invoice|payment|budget|estimate)$/iu,
  /\b(?:plan|agenda|schedule)$/iu,
  /\b(?:proof|draft)$/iu,
  /\b(?:appointment|booking|reservation)$/iu,
];
const POLITE_REQUEST = '(?:(?:can|could|would) you(?:\\s+please)?|please)';
const INITIAL_SALUTATION = /^\s*(?:(?:[Hh]i|[Hh]ello|[Dd]ear|[Hh]ey)(?:[ \t]+\p{Lu}[\p{L}'’-]{0,23}){0,2},\s+|[B-HJ-Z],\s+(?=(?:[Pp]lease|[Cc]an you|[Cc]ould you|[Ww]ould you)\b))/u;
const PERSONAL_ACTION = new RegExp(
  `\\b${POLITE_REQUEST}\\s+(?:confirm|respond|reply|review|look at|decide|approve|choose|let (?:me|us) know)\\b`, 'iu',
);
const REQUEST_BEFORE_INSTANT = new RegExp(
  `(?:^|[.!?]\\s+)\\s*(?:(?<purpose>to (?:hold|keep|reserve|secure) (?:your|our|the|a) [a-z]+, )?(?:${POLITE_REQUEST}\\s+)?|(?<need>(?:we|i) need your ))(?<verb>${ACTION_VERB})(?:\\s+(?<object>${ACTION_OBJECT}))?\\s+(?<connector>by|before|no later than)\\s*$`, 'iu',
);
const WITHDRAWN_REQUEST = new RegExp(
  `\\b(?:do not|don['’]t(?: need to)?|no need to|no longer need to|need not|not required to)\\s+(?:please\\s+)?${ACTION_VERB}\\b`, 'iu',
);
const PURPOSE = /^(?:\s+|\s*,\s+)so (?:we|i|you|they) (?:can|could|will) (?:hold|keep|reserve|schedule) (?:that|the|this|your|our) (?:window|slot|booking|appointment)(?: for (?:you|us|them))?(?=\s*[.!?]|\s*$)/iu;
const FOLLOWING_CLAUSE = /^(?:\s*[,;]\s+|\s+)(?:(?:so(?: that)?|because|and)\s+(?:i|we|you|they|it|he|she|this|that|the)\s+\p{L}|and\s+(?:please\s+)?(?:include|specify|tell|attach|add|provide)\s+\p{L})/iu;
const DISREGARDED_REQUEST = /(?:\b(?:please|you (?:can|may|should))\s+|(?:^|[.!?;]\s+)\s*)(?:disregard|ignore)\s+(?:this|that|the|my|our)\s+(?:(previous|earlier)\s+)?(?:(following|pasted|copied|forwarded|quoted)\s+)?(?:request|deadline|due date)\b/giu;
const WAIVED_ACTION = /\bno (?:action|response|reply|confirmation) (?:(is|was) )?(?:required|needed|necessary|expected)\b|\b(?:action|response|reply|confirmation) (is|was) (?:not|no longer) (?:required|needed|necessary|expected)\b/giu;
const PRIOR_WAIVER = /^\s+for (?:the|an?|our|your) (?:archived|previous|earlier|old|prior) [\p{L} -]{1,48}$/iu;
const DISPLAY_CONTINUATION = /^\s+(?:to (?:hold|keep|reserve|secure) (?:the|your|our|a) [\p{L} -]{1,40}|with (?:your|the) (?:[\p{L}-]+ ){0,4}[\p{L}-]+|whether (?:you|we|they|the [\p{L}-]+) (?:can|could|will|would) [\p{L}\d :'-]{1,100})(?=[.!?](?:\s|$)|\s*$)/iu;
const COPIED_REQUEST_CONTEXT = /\b(?:below|following|pasted|copied|forwarded|quoted)\b/iu;
const PROMOTIONAL_CONTENT = /\b(?:shop now|sale ends|promo code|limited[- ]time offer|buy now|click (?:here|to claim))\b/iu;
const QUOTED_REQUEST_CONTEXT = /\b(?:(?:forwarded|original) message\b|(?:forwarded|copied|pasted|quoted) (?:below|request)\b|(?:said|wrote|asked)\s*:|from\s*:.*\bsubject\s*:)/iu;

function requestBeforeInstant(prefix: string) {
  const match = REQUEST_BEFORE_INSTANT.exec(prefix.replace(INITIAL_SALUTATION, ''));
  if (!match?.groups) return undefined;
  const { verb, object, need, purpose, connector } = match.groups;
  if (need && (object || verb?.toLowerCase() !== 'reply')) return undefined;
  return { text: match[0], verb, object, connector, displayOnly: !!(need || purpose) };
}

function supersedesRequest(suffix: string, object: string | undefined) {
  const topic = DEADLINE_TOPICS.findIndex(pattern => pattern.test(object ?? ''));
  return [...suffix.matchAll(SUPERSEDED_DEADLINE)].some(match => {
    const subject = DEADLINE_SUBJECT.exec(suffix.slice(0, match.index))?.[1];
    const remainder = suffix.slice(match.index + match[0].length);
    if (match.groups?.plural || !STANDALONE_CHANGE_END.test(remainder)) return true;
    if (topic < 0 || (subject && match.groups?.object)) return true;
    const other = subject ?? match.groups?.object ?? '';
    return !DEADLINE_TOPICS.some(pattern => pattern.test(other)) ||
      other.split(/\s+/u).some(word => DEADLINE_TOPICS[topic]!.test(word));
  });
}

function deadlineEnds(suffix: string, truncated: boolean) {
  if (truncated) return false;
  if (!suffix.trim()) return true;
  const terminal = /^[.!?](?:\s+|$)/u.exec(suffix.trimStart());
  if (terminal) {
    const next = suffix.trimStart().slice(terminal[0].length);
    return !next || (/^\p{L}[\p{L}'’-]*(?:[\s,.!]|$)/u.test(next) &&
      !/^(?:[A-Z]{2,5}\b|(?:I am|I'm|We are|We're) (?:in|on)\b)/u.test(next));
  }
  // A connector can introduce a separate clause, but cannot qualify the cited time.
  return FOLLOWING_CLAUSE.test(suffix) &&
    !new RegExp(MENTIONED_CLOCK.source, 'iu').test(suffix.split(/[.!?](?:\s|$)/u, 1)[0]!);
}

export interface EmailInference {
  revision: string;
  preemptionBoundMs: number;
  slotReleaseBoundMs: number;
  current(): boolean;
  classify(excerpt: string, signal: AbortSignal, deadlineAt?:number): Promise<string>;
}

function relativeDeadline(evidence: string, receivedAt: string, timeZone: string) {
  const request = RELATIVE_DEADLINE.exec(evidence);
  if (!request || !Number.isFinite(Date.parse(receivedAt))) return undefined;
  const hour = Number(request[1]);
  const minute = Number(request[2] ?? '0');
  if (hour < 1 || hour > 12 || minute > 59) return undefined;
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  const received = Object.fromEntries(formatter.formatToParts(Date.parse(receivedAt)).map(part => [part.type, part.value]));
  const targetHour = hour % 12 + (request[3]?.toLowerCase() === 'pm' ? 12 : 0);
  const utc = Date.UTC(Number(received.year), Number(received.month) - 1, Number(received.day), targetHour, minute);
  const expected = { year: received.year, month: received.month, day: received.day,
    hour: String(targetHour).padStart(2, '0'), minute: String(minute).padStart(2, '0') };
  const matches: number[] = [];
  for (let offset = -14 * 60; offset <= 14 * 60; offset += 15) {
    const at = utc + offset * 60_000;
    const parts = Object.fromEntries(formatter.formatToParts(at).map(part => [part.type, part.value]));
    if (Object.entries(expected).every(([part, value]) => parts[part] === value)) matches.push(at);
  }
  if (matches.length !== 1) return undefined;
  return new Date(matches[0]!).toISOString();
}

function reason(excerpt: string, action: string | undefined, deliveryWindow: boolean) {
  const request = action ?? PERSONAL_ACTION.exec(excerpt)?.[0] ?? '';
  if (/\bconfirm\b/iu.test(request)) {
    return action && deliveryWindow
      ? 'Confirm the proposed delivery window by the requested time' : 'A confirmation is requested';
  }
  if (/\b(?:review|look at)\b/iu.test(request)) return 'A review is requested';
  if (/\b(?:decide|approve|choose)\b/iu.test(request)) return 'A decision is requested';
  if (/\b(?:respond|reply|let (?:me|us) know)\b/iu.test(request)) return 'A response is requested';
  return 'Review this message for a possible personal action';
}

export function cleanEmailExcerpt(text: string) {
  return selectEmailExcerpt(text).excerpt;
}

export function parseEmailTriage(output: string, excerpt: string,
  clock?: { receivedAt: string; timeZone: string; truncated?: boolean }): EmailTriage {
  if (output.length > 512) throw Error('invalid_triage');
  const value: unknown = JSON.parse(output);
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('invalid_triage');
  const { classification, deadline } = value as Record<string, unknown>;
  if (Object.keys(value).length !== 2 ||
    (classification !== 'briefing' && classification !== 'urgent' && classification !== 'no_signal') ||
    (deadline !== null && (typeof deadline !== 'string' || deadline.length > 160))) {
    throw Error('invalid_triage');
  }
  const personalRequest = /\b(?:please|could you|can you)\s+(?:confirm|respond|reply|review|decide|approve|look at)\b/iu.test(excerpt);
  if (classification === 'no_signal' || (!personalRequest && /\b(?:shop now|sale ends|promo code)\b/iu.test(excerpt))) {
    return { classification: 'no_signal', deadline: null };
  }
  const evidence = deadline && excerpt.includes(deadline) ? deadline : null;
  const offset = evidence === null ? -1 : excerpt.indexOf(evidence);
  const zoneUnclear = ZONE_CONTEXT.test(excerpt) || CITY_TIME.test(excerpt) || SHORT_ZONE.test(excerpt);
  const corrected = CORRECTED_CLOCK.test(excerpt);
  const clocks = [...excerpt.matchAll(MENTIONED_CLOCK)];
  const safeDisplay = clock && !clock.truncated && excerpt.length < EMAIL_EXCERPT_LIMIT &&
    !zoneUnclear && !corrected && !PROMOTIONAL_CONTENT.test(excerpt) && !QUOTED_REQUEST_CONTEXT.test(excerpt);
  const objectOmitted = deadline !== null && evidence === null;
  // Only an omitted briefing date or a verbatim citation missing the direct object may use the source clock.
  const recover = safeDisplay && clocks.length === 1 &&
    ((classification === 'briefing' && deadline === null) || objectOmitted);
  const source = recover ? excerpt : evidence;
  const matches = source && (recover || offset === excerpt.lastIndexOf(source)) ? [...source.matchAll(CITED_TIME)] : [];
  const candidate = matches.length === 1 ? matches[0] : undefined;
  const cited = candidate?.[0];
  const boundary = (recover ? 0 : offset) + (candidate?.index ?? 0);
  const bareLocal = cited !== undefined && RELATIVE_DEADLINE.test(cited);
  const conflictingClaim = cited && clocks.some(time => time.index !== boundary &&
    requestBeforeInstant(excerpt.slice(0, time.index)));
  const action = cited ? requestBeforeInstant(excerpt.slice(0, boundary)) : undefined;
  const suffix = cited ? excerpt.slice(boundary + cited.length) : '';
  const objectMatches = !objectOmitted || (recover && action?.object &&
    deadline === `${action.verb} ${action.connector} ${cited}`);
  const ordinaryEnd = deadlineEnds(suffix, clock?.truncated === true);
  const continuation = ordinaryEnd ? undefined : DISPLAY_CONTINUATION.exec(suffix)?.[0];
  const displayOnly = !!(objectOmitted || action?.displayOnly || continuation);
  const displayAllowed = safeDisplay && (!continuation || !/\b(?:if|unless|provided that)\b/iu.test(continuation));
  const linked = action &&
    objectMatches && !conflictingClaim && !corrected && !REPLACEMENT_TIME.test(suffix) &&
    !supersedesRequest(suffix, action.object) && (ordinaryEnd || continuation) &&
    (!bareLocal || !zoneUnclear) && (!displayOnly || displayAllowed);
  const iso = linked && cited ? (Number.isFinite(Date.parse(cited)) && new Date(cited).toISOString() === cited
    ? cited : clock ? relativeDeadline(cited, clock.receivedAt, clock.timeZone) : undefined) : undefined;
  // A later direct request can be independent unless the withdrawal points to copied text.
  const actionStart = action ? boundary - action.text.length : -1;
  const disregarded = [...excerpt.matchAll(DISREGARDED_REQUEST)].some(match => {
    const withdrawalEnd = match.index + match[0].length;
    return !match[1] || match[2] || withdrawalEnd > actionStart ||
      COPIED_REQUEST_CONTEXT.test(excerpt.slice(withdrawalEnd, actionStart));
  });
  const waived = [...excerpt.matchAll(WAIVED_ACTION)].some(match => {
    const end = match.index + match[0].length;
    return (match[1] ?? match[2])?.toLowerCase() !== 'was' || end > actionStart ||
      !PRIOR_WAIVER.test(excerpt.slice(end, actionStart));
  });
  const closed = WITHDRAWN_REQUEST.test(excerpt) || disregarded || waived ||
    /\b(?:request (?:was |is )?(?:cancelled|canceled|closed)|already (?:closed|expired|confirmed|completed)|no longer (?:available|required))\b/iu.test(excerpt);
  const eligible = iso && (!clock || Date.parse(iso) >= Date.parse(clock.receivedAt)) && !closed;
  const deliveryWindow = /\bthe delivery window\b/iu.test(action?.text ?? '') ||
    /\bwindow\b/iu.test(PURPOSE.exec(suffix)?.[0] ?? '');
  return { classification: classification === 'urgent' && (!eligible || displayOnly) ? 'briefing' : classification,
    deadline: eligible ? iso : null,
    ...(clock ? { why: closed ? 'The request may have been withdrawn' : reason(excerpt, eligible ? action?.text : undefined, deliveryWindow) } : {}) };
}

/** Keep the model's confidence separate from evidence of an actual request.
 * A partial read cannot prove urgency, a deadline or a confident dismissal. */
export function qualifyEmailSelection(output:string,selection:EmailSelection,
  clock?:{receivedAt:string;timeZone:string}):EmailTriage {
  const {excerpt,coverage,unsafe}=selection;
  const parsed=parseEmailTriage(output,excerpt,clock?{...clock,truncated:coverage.partial}:undefined);
  if(coverage.partial){
    const action=coverage.action;
    if(!unsafe && action){
      return {classification:'briefing',deadline:null,coverage,
        why:'The sender asks you to '+action.verb+'. Review the original for full context.'};
    }
    return {classification:'review',deadline:null,coverage,
      why:'Only part of this email was checked. Review the original for possible requests.'};
  }
  if(unsafe || !excerpt.trim())return {classification:'no_signal',deadline:null,coverage};
  return {...parsed,coverage};
}

export async function classifyEmail(input: {
  key: string;
  text: string;
  clock?: { receivedAt: string; timeZone: string };
  signal: AbortSignal;
  current: () => boolean;
  admitOnce: () => boolean;
  provider: EmailInference;
  run: (work: BackgroundWork<EmailTriage>) => Promise<BackgroundResult>;
}): Promise<EmailTriage | undefined> {
  const { provider } = input;
  const deadlineAt=Date.now()+10_000;
  const limit=AbortSignal.timeout(10_000);
  const current = () => !input.signal.aborted && !limit.aborted && Date.now()<deadlineAt && input.current() && provider.current();
  if(!current())return;
  const selection=selectEmailExcerpt(input.text);
  let output: EmailTriage | undefined;
  const result = await input.run({
    key: input.key,
    deadlineAt,
    current,
    admitOnce: input.admitOnce,
    priority: 'P2',
    sharedInference: true,
    providerPreemptionBoundMs: provider.preemptionBoundMs,
    providerSlotReleaseBoundMs: provider.slotReleaseBoundMs,
    steps: [async signal => {
      const combined = AbortSignal.any([signal,input.signal,limit]);
      combined.throwIfAborted();
      if(!current())throw Error('email_inference_retired');
      const output=selection.unsafe||!selection.excerpt.trim()?
        '{"classification":"no_signal","deadline":null}':
        await provider.classify(selection.excerpt,combined,deadlineAt);
      combined.throwIfAborted();
      return qualifyEmailSelection(output,selection,input.clock);
    }],
    publish(value) {
      if (!current()) return false;
      output = value;
      return true;
    },
  });
  return result.state === 'published' && current() ? output : undefined;
}

export function measureEmailQuality(rows: readonly {
  actionable: boolean;
  deadline: string | null;
  urgent: boolean;
  result?: EmailTriage;
  truncated?: boolean;
}[]) {
  const legitimate = rows.filter(row => row.actionable).length;
  const surfaced = (row: typeof rows[number]) => row.result !== undefined &&
    ['briefing','urgent'].includes(row.result.classification) &&
    (!row.truncated || !!row.result.coverage?.action);
  const missed = rows.filter(row => row.actionable && !surfaced(row)).length;
  return {
    total: rows.length,
    legitimate,
    missed,
    missRate: legitimate ? missed / legitimate : null,
    missedDeadlines: rows.filter(row => row.deadline !== null && row.deadline !== row.result?.deadline).length,
    unsupportedDeadlines: rows.filter(row => row.result?.deadline && row.deadline !== row.result.deadline).length,
    noiseShortlisted: rows.filter(row => !row.actionable && surfaced(row)).length,
    falseUrgent: rows.filter(row => !row.urgent && row.result?.classification === 'urgent').length,
    failed: rows.filter(row => !row.result).length,
    truncated: rows.filter(row => row.truncated).length,
  };
}

export function validateEmailPreviewQuality(
  report: { previewRef: string; legitimate: number; missed: number } | undefined,
  previewRef: string,
  scanned: number,
) {
  if (!report || report.previewRef !== previewRef || !Number.isSafeInteger(report.legitimate) ||
    !Number.isSafeInteger(report.missed) || report.legitimate < 1 || report.legitimate > scanned ||
    report.missed < 0 || report.missed > report.legitimate) return;
  return { missed: report.missed, legitimate: report.legitimate };
}
