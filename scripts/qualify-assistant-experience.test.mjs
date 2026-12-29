import assert from "node:assert/strict";
import {test} from "node:test";
import {spawnSync} from "node:child_process";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {evaluateAssistant} from "./qualify-assistant-experience.mjs";

function fixture(){
  return {schema:"assistant-timing/1",environment:{
    hardware:"fixture",os:"synthetic",powerMode:"default",network:"loopback",audioFormat:"PCM16 mono",
    sourceRevision:"a".repeat(40),configurationDigest:"b".repeat(64),providerRevision:"fixture-v1",providerLocation:"in-process",
    provider:"scripted",endpoint:"simulated",concurrency:1,attempts:1,renderer:"absent"
  },attempts:[{
    traceId:"synthetic-opaque-identifier",temperature:"cold",kind:"ordinary",outcome:"completed",
    droppedSpeech:0,playbackGaps:0,duplicateOutput:0,
    milestones:["turn.commit","stt.request","stt.commit","prepared.start","prepared.end","inference.request",
      "inference.first-useful-token","segment.first","tts.request","tts.first-audio","playback.accepted","turn.end"]
      .map((name,reading)=>({name,reading,clockId:"local"}))
  }]};
}
test("empty uncorrelated runs cannot qualify",()=>{
  assert.throws(()=>evaluateAssistant({}),/assistant-timing/);
  assert.throws(()=>evaluateAssistant({...fixture(),attempts:[]}),/declared/);
  assert.throws(()=>evaluateAssistant({...fixture(),transcript:"unwanted data"}),/record/);
});
test("CLI distinguishes insufficient coverage, an unsuccessful attempt and malformed input",t=>{
  const dir=mkdtempSync(join(tmpdir(),"assistant-timing-")),file=join(dir,"input.json");
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const data=fixture();
  function run(expected){
    writeFileSync(file,JSON.stringify(data),{mode:0o600});
    const result=spawnSync(process.execPath,[fileURLToPath(new URL("./qualify-assistant-experience.mjs",import.meta.url)),file],{encoding:"utf8"});
    assert.equal(result.status,expected,result.stderr);
    assert.doesNotMatch(result.stdout+result.stderr,/synthetic-opaque-identifier|sensitive input/);
    return result.stdout;
  }
  const report=JSON.parse(run(2));
  assert.equal(report.cold.diagnostics.accepted.count,1);
  assert.equal(report.cold.metrics[1].summary,null);
  assert.equal(report.warm.attempts,0);
  data.attempts[0].outcome="timedOut";
  assert.equal(JSON.parse(run(1)).cold.outcomes.timedOut,1);
  data.attempts[0].text="sensitive input";
  assert.equal(run(3),"");
});
