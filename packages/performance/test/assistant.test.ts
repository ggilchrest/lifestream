import assert from "node:assert/strict";
import test from "node:test";
import { benchmarkAssistant, type AssistantAttempt, type AssistantEnvironment } from "../src/assistant.ts";

const environment: AssistantEnvironment = {
  hardware:"synthetic",os:"fixture",powerMode:"fixed",network:"loopback",audioFormat:"PCM16 mono 48 kHz",
  sourceRevision:"a".repeat(40),configurationDigest:"b".repeat(64),providerRevision:"test-v1",providerLocation:"local",
  provider:"selected",endpoint:"acoustic",concurrency:1,attempts:61,renderer:"enabled"
};
function trial(i: number): AssistantAttempt {
  const slow=i>=41, interrupt=i>20 && !slow;
  const m=(name:string,reading:number)=>({name,reading,clockId:"fixture"});
  return {
    traceId:"turn-"+i,temperature:i?"warm":"cold",kind:slow?"slowTool":interrupt?"barge":"ordinary",
    outcome:interrupt?"interrupted":"completed",droppedSpeech:0,playbackGaps:0,duplicateOutput:0,
    milestones:[
      m("turn.commit",0),m("stt.request",5),m("stt.partial",15),m("stt.commit",70),
      m("prepared.start",80),m("prepared.end",95),m("inference.request",100),m("inference.first-token",101),
      ...(slow?[m("tool.started",120),m("cue.onset",270),m("tool.acknowledged",700),m("tool.result",1800)]:[]),
      m("inference.first-useful-token",slow?1900:450),m("segment.first",slow?1920:455),
      m("tts.request",slow?1921:460),m("tts.first-audio",slow?2000:600),m("playback.accepted",slow?2010:610),
      m("renderer.request",slow?2020:620),m("renderer.applied",slow?2070:670),
      m("playback.first-sample",slow?2190:710),m("playback.first-audible-word",slow?2200:900),
      ...(interrupt?[m("barge.detected",910),m("playback.stop-requested",940),m("playback.audible-stop",1060)]:[]),
      m("turn.end",2300)
    ]
  };
}
const cohort=()=>Array.from({length:environment.attempts},(_,i)=>trial(i));
test("six independent budgets retain cold, warm, cue, result and response observations",()=>{
  const result=benchmarkAssistant(environment,cohort());
  assert.equal(result.status,"withinMeasuredObjectives");
  assert.equal(result.listeningAcceptance,"notAssessed");
  assert.equal(result.cold.attempts,1);
  assert.equal(result.cold.metrics[0]?.summary?.p95,null);
  assert.deepEqual(result.warm.metrics.map(m=>m.summary?.p50),[450,900,150,700,15,50]);
  assert.deepEqual(result.warm.metrics.map(m=>m.summary?.count),[40,40,20,20,40,60]);
  assert.equal(result.warm.diagnostics.cue?.p50,270);
  assert.equal(result.warm.diagnostics.toolResult?.p50,1800);
  assert.equal(result.warm.diagnostics.queue?.p95,5);
  assert.equal(result.warm.diagnostics.stopRequested?.p95,30);
  assert.equal(result.warm.partialRecognition,60);
  assert.equal(result.warm.unexpected,0);
});
test("scripted, scheduled, skipped and censored attempts cannot supply absent timing proof",()=>{
  const rows=cohort();
  for (const r of rows) r.milestones=r.milestones.filter(m=>!m.name.includes("audible"));
  const r=benchmarkAssistant({...environment,provider:"scripted",endpoint:"scheduled"},rows);
  assert.equal(r.status,"incompleteEvidence");
  assert.ok(r.warm.metrics.every(m=>!m.qualified));
  assert.equal(r.warm.metrics[1]?.missing,40);
  assert.equal(r.warm.metrics[2]?.summary,null);
  assert.throws(()=>benchmarkAssistant({...environment,endpoint:"scheduled"},cohort()),/acoustic/);
  assert.throws(()=>benchmarkAssistant(environment,rows.slice(2)),/declared/);
  for(const [i,outcome] of (["failed","censored","timedOut","interrupted"] as const).entries()){
    rows[i+1]!.outcome=outcome;rows[i+1]!.milestones.length=1;
  }
  const partial=benchmarkAssistant(environment,rows);
  assert.equal(partial.status,"failed");
  assert.equal(partial.warm.unexpected,4);
  assert.equal(partial.warm.incompleteTraces,4);
  assert.equal(partial.warm.metrics[0]?.missing,4);
  assert.equal(partial.warm.metrics[0]?.qualified,false);
});
test("retain absolute failures, unobserved stages, dropped speech and duplicate output",()=>{
  const rows=cohort();
  for(const r of rows.slice(1,4))r.milestones.find(m=>m.name==="playback.first-audible-word")!.reading=1600;
  const miss=benchmarkAssistant(environment,rows);
  assert.equal(miss.status,"failed");
  assert.equal(miss.warm.metrics[1]?.summary?.p95,1600);
  assert.equal(miss.warm.metrics[1]?.aboveP95Ceiling,3);
  const other=cohort();
  other[1]!.milestones.pop();
  assert.equal(benchmarkAssistant(environment,other).status,"incompleteEvidence");
  other[3]!.droppedSpeech=3;other[4]!.duplicateOutput=1;other[0]!.playbackGaps=2;
  const result=benchmarkAssistant(environment,other);
  assert.equal(result.status,"failed");
  assert.deepEqual(result.warm.issues,{droppedSpeech:3,playbackGaps:0,duplicateOutput:1});
  assert.equal(result.cold.issues.playbackGaps,2);
});
test("refuse duplicates, mixed clocks, cross-turn events and payloads before reporting",()=>{
  for(const change of [
    (r:AssistantAttempt)=>{r.traceId="turn-0";},
    (r:AssistantAttempt)=>{r.milestones[1]!.clockId="other";},
    (r:AssistantAttempt)=>{r.milestones[3]!.reading=NaN;},
    (r:AssistantAttempt)=>{r.milestones[2]!.reading=4;},
    (r:AssistantAttempt)=>{r.milestones.push(r.milestones[0]!);},
    (r:AssistantAttempt)=>{r.milestones.splice(4,1);},
    (r:AssistantAttempt)=>{Object.assign(r.milestones[0]!,{rawAudio:"never store"});},
    (r:AssistantAttempt)=>{r.droppedSpeech=-1;},
    (r:AssistantAttempt)=>{r.kind="ordinary";r.milestones[6]!.name="barge.detected";}
  ]){
    const rows=cohort(); change(rows[2]!);
    assert.throws(()=>benchmarkAssistant(environment,rows));
  }
});
