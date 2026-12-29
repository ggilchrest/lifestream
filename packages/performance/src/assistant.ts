import { percentile } from "./benchmark.ts";
import { calculateLatency, type Milestone } from "../../runtime/src/performance/metrics.ts";

export type AssistantEnvironment = {
  hardware: string; os: string; powerMode: string; network: string; audioFormat: string;
  sourceRevision: string; configurationDigest: string; providerRevision: string; providerLocation: string;
  provider: "scripted" | "selected"; endpoint: "simulated" | "scheduled" | "acoustic";
  concurrency: number; attempts: number; renderer: "enabled" | "absent";
};
export type AssistantAttempt = {
  traceId: string; temperature: "cold" | "warm"; kind: "ordinary" | "slowTool" | "barge";
  outcome: "completed" | "interrupted" | "failed" | "timedOut" | "censored";
  droppedSpeech: number; playbackGaps: number; duplicateOutput: number;
  milestones: Milestone[];
};

const objectives = {
  firstUsefulToken: [450, 800], firstAudibleWord: [900, 1500], audibleStop: [150, 250],
  toolAcknowledgment: [700, 1200], preparedRead: [15, 40], rendererApplied: [50, 100]
} as const;
type Objective = keyof typeof objectives;
const objectiveNames = Object.keys(objectives) as Objective[];
const speechPath = ["turn.commit", "stt.request", "stt.commit", "prepared.start", "prepared.end", "inference.request",
  "inference.first-useful-token", "segment.first", "tts.request", "tts.first-audio", "playback.accepted"];
const stages = new Set([...speechPath, "stt.partial", "inference.first-token", "playback.first-sample",
  "playback.first-audible-word", "barge.detected", "playback.stop-requested", "playback.audible-stop",
  "tool.started", "tool.offered", "tool.acknowledged", "tool.result", "cue.onset", "renderer.request", "renderer.applied", "turn.end"]);
const count = (n: number) => Number.isSafeInteger(n) && n >= 0;
const label = (s: string) => typeof s === "string" && s.trim().length > 0 && s.length <= 256;
const shape = (o: object, names: string[]) => !!o && typeof o === "object" && !Array.isArray(o) &&
  Object.keys(o).length === names.length && names.every(k => Object.hasOwn(o,k));

function distribution(values: number[]) {
  return values.length ? {
    count: values.length, min: Math.min(...values), max: Math.max(...values), p50: percentile(values, 50),
    p95: values.length >= 20 ? percentile(values, 95) : null
  } : null;
}
function measure(env: AssistantEnvironment, attempt: AssistantAttempt) {
  if (!shape(attempt, ["traceId","temperature","kind","outcome","droppedSpeech","playbackGaps","duplicateOutput","milestones"]) ||
      !label(attempt.traceId) || !["cold","warm"].includes(attempt.temperature) ||
      !["ordinary","slowTool","barge"].includes(attempt.kind) ||
      !["completed","interrupted","failed","timedOut","censored"].includes(attempt.outcome) ||
      ![attempt.droppedSpeech,attempt.playbackGaps,attempt.duplicateOutput].every(count) ||
      !Array.isArray(attempt.milestones) || attempt.milestones.length > stages.size)
    throw Error("invalid or unbounded Assistant trial");
  const marks = new Map<string,number>();
  for (const mark of attempt.milestones) {
    if (!shape(mark, ["name","reading","clockId"]) || !stages.has(mark.name) || !label(mark.clockId) || marks.has(mark.name))
      throw Error("unknown or repeated milestone");
    marks.set(mark.name, mark.reading);
  }
  const latency = calculateLatency(attempt.milestones);
  const has = (name: string) => marks.has(name);
  const delta = (a: string,b: string) => has(a) && has(b) ? marks.get(b)! - marks.get(a)! : null;
  const order = [...marks.keys()];
  const before = (a: string,b: string) => {
    if (has(b) && (!has(a) || order.indexOf(a) >= order.indexOf(b))) throw Error("milestone out of order: " + b);
  };
  if (attempt.milestones[0]?.name !== "turn.commit" ||
      (has("turn.end") && attempt.milestones.at(-1)?.name !== "turn.end"))
    throw Error("turn boundary is not monotonic");
  for (let i=1; i<speechPath.length; i++) before(speechPath[i-1]!,speechPath[i]!);
  if (has("stt.partial")) { before("stt.request","stt.partial"); before("stt.partial","stt.commit"); }
  if (has("inference.first-token")) {
    before("inference.request","inference.first-token"); before("inference.first-token","inference.first-useful-token");
  }
  before("playback.accepted","playback.first-sample");
  before("playback.first-sample","playback.first-audible-word");
  before("playback.accepted","barge.detected");
  before("barge.detected","playback.stop-requested"); before("barge.detected","playback.audible-stop");
  before("renderer.request","renderer.applied");
  before("tool.started","tool.offered"); before("tool.started","tool.acknowledged"); before("tool.started","tool.result");
  if (has("tool.acknowledged")) before("tool.acknowledged","tool.result");
  if ((attempt.kind !== "slowTool" && (has("tool.started") || has("tool.result"))) ||
      (attempt.kind !== "barge" && has("barge.detected")) ||
      (env.renderer === "absent" && has("renderer.request"))) throw Error("milestone outside declared profile");
  if (env.endpoint !== "acoustic" && (has("playback.first-audible-word") || has("playback.audible-stop")))
    throw Error("acoustic observations required for audible claims");
  if (has("playback.first-audible-word")) before("playback.first-audible-word","barge.detected");
  const completed = attempt.outcome === (attempt.kind === "barge" ? "interrupted" : "completed");
  const allStages = speechPath.every(has) && has("turn.end") &&
    (attempt.kind !== "slowTool" || has("tool.result")) && (attempt.kind !== "barge" || has("playback.stop-requested"));
  return {
    trace: attempt, completed, allStages, partial: has("stt.partial"),
    firstUsefulToken: latency.ttft, firstAudibleWord: latency.ttfsw,
    audibleStop: delta("barge.detected","playback.audible-stop"),
    toolAcknowledgment: delta("turn.commit","tool.acknowledged"),
    preparedRead: delta("prepared.start","prepared.end"),
    rendererApplied: delta("renderer.request","renderer.applied"),
    queue: delta("turn.commit","stt.request"), recognition: delta("stt.request","stt.commit"),
    firstSegment: latency.firstSegment, synthesis: delta("tts.request","tts.first-audio"),
    accepted: delta("turn.commit","playback.accepted"), firstSample: latency.firstSample,
    stopRequested: delta("barge.detected","playback.stop-requested"),
    offered: delta("turn.commit","tool.offered"), cue: delta("turn.commit","cue.onset"), toolResult: delta("turn.commit","tool.result")
  };
}

/** Score each declared attempt once. Timing alone cannot establish release or listening acceptance. */
export function benchmarkAssistant(env: AssistantEnvironment, attempts: AssistantAttempt[]) {
  if (!shape(env, ["hardware","os","powerMode","network","audioFormat","sourceRevision","configurationDigest",
      "providerRevision","providerLocation","provider","endpoint","concurrency","attempts","renderer"]) ||
      ![env.hardware,env.os,env.powerMode,env.network,env.audioFormat,env.providerRevision,env.providerLocation].every(label) ||
      !/^[a-f0-9]{40}$/.test(env.sourceRevision) || !/^[a-f0-9]{64}$/.test(env.configurationDigest) ||
      !["scripted","selected"].includes(env.provider) || !["simulated","scheduled","acoustic"].includes(env.endpoint) ||
      !["enabled","absent"].includes(env.renderer) || !count(env.concurrency) || !env.concurrency ||
      !Array.isArray(attempts) || !attempts.length || attempts.length > 5000 || env.attempts !== attempts.length)
    throw Error("complete bounded environment and declared attempts required");
  const trials = attempts.map(t => measure(env,t));
  if (new Set(trials.map(t => t.trace.traceId)).size !== trials.length) throw Error("duplicate trace");
  function summarize(temperature: "cold" | "warm") {
    const rows = trials.filter(r => r.trace.temperature === temperature);
    const metrics = objectiveNames.map(name => {
      const selected = rows.filter(({trace:t}) =>
        name === "toolAcknowledgment" ? t.kind === "slowTool" : name === "audibleStop" ? t.kind === "barge" :
        name === "rendererApplied" ? env.renderer === "enabled" : t.kind !== "slowTool");
      // Include observations from incomplete attempts even when a later stage failed.
      const values = selected.flatMap(r => r[name] === null ? [] : [r[name]]);
      const summary = distribution(values);
      const [p50,p95] = objectives[name];
      const excess = summary !== null && (summary.p50 > p50 || (summary.p95 !== null && summary.p95 > p95));
      const eligible = env.provider === "selected" &&
        (!["firstAudibleWord","audibleStop"].includes(name) || env.endpoint === "acoustic");
      const complete = !!summary && summary.p95 !== null && summary.count === selected.length &&
        selected.every(r => r.completed && r.allStages);
      return { name, attempts: selected.length, missing: selected.length-values.length, summary,
        limitsMs: {p50,p95}, aboveP95Ceiling: values.filter(v=>v>p95).length,
        objective: excess ? "miss" : complete ? "within" : "incomplete",
        qualified: temperature === "warm" && eligible && complete && !excess };
    });
    const diagnostics = Object.fromEntries((["queue","recognition","firstSegment","synthesis","accepted","firstSample",
      "stopRequested","offered","cue","toolResult"] as const).map(name=>[name,distribution(rows.flatMap(r=>r[name]===null?[]:[r[name]]))]));
    const issues = {droppedSpeech:0, playbackGaps:0, duplicateOutput:0};
    for (const {trace:t} of rows) {
      issues.droppedSpeech+=t.droppedSpeech; issues.playbackGaps+=t.playbackGaps; issues.duplicateOutput+=t.duplicateOutput;
    }
    return {attempts:rows.length, ordinary:rows.filter(r=>r.trace.kind==="ordinary").length, outcomes:Object.fromEntries(["completed","failed","timedOut","interrupted","censored"]
        .map(k=>[k,rows.filter(r=>r.trace.outcome===k).length])),
      unexpected:rows.filter(r=>!r.completed).length, partialRecognition:rows.filter(r=>r.partial).length,
      incompleteTraces:rows.filter(r=>!r.allStages).length, issues, metrics, diagnostics};
  }
  const warm=summarize("warm"),cold=summarize("cold");
  const failures = [cold,warm].some(r => r.unexpected || Object.values(r.issues).some(n=>n>0));
  const status = failures || warm.metrics.some(m=>m.objective==="miss") ? "failed" :
    cold.attempts && !cold.incompleteTraces && warm.ordinary>=20 && !warm.incompleteTraces && warm.metrics.every(m=>m.qualified) ? "withinMeasuredObjectives" : "incompleteEvidence";
  return { status, environment: structuredClone(env), method: "nearest-rank; p95 requires 20 observations",
    cold, warm, listeningAcceptance: "notAssessed" };
}
