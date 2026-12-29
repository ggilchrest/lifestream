import test from 'node:test';
import assert from 'node:assert/strict';
import {measureSession} from '../../../scripts/qualify-assistant-fixture.mjs';
import {evaluateAssistant} from '../../../scripts/qualify-assistant-experience.mjs';
const record=attempts=>({
  schema:'assistant-timing/1',environment:{
    hardware:'fixture',os:'test',powerMode:'unspecified',network:'loopback',audioFormat:'PCM mono',
    sourceRevision:'a'.repeat(40),configurationDigest:'b'.repeat(64),providerRevision:'fixture-v1',providerLocation:'in process',
    provider:'scripted',endpoint:'simulated',concurrency:1,attempts:attempts.length,renderer:'absent'
  },attempts
});

test('AudioSession binds prepared, inference, synthesis and interruption to a single trace without claiming audibility',async()=>{
  const attempts=await measureSession(['ordinary','barge','slowTool','ordinary']);
  assert.deepEqual(attempts.map(t=>t.outcome),['completed','interrupted','completed','completed']);
  const report=evaluateAssistant(record(attempts));
  assert.equal(report.status,'incompleteEvidence');
  assert.equal(report.cold.incompleteTraces,0);
  assert.equal(report.warm.unexpected,0);
  assert.equal(report.warm.incompleteTraces,0);
  assert.equal(report.warm.diagnostics.offered.count,1);
  assert.equal(report.warm.diagnostics.toolResult.count,1);
  assert.equal(report.warm.diagnostics.cue,null);
  assert.equal(report.warm.diagnostics.stopRequested.count,1);
  assert.equal(report.warm.diagnostics.accepted.count,3);
  for(const name of ['audibleStop','firstAudibleWord','toolAcknowledgment','rendererApplied'])
    assert.equal(report.warm.metrics.find(item=>item.name===name)?.summary,null);
  assert.doesNotMatch(JSON.stringify(attempts),/Describe|synthetic reply|base64|password/i);
});
test('a synthesis outage keeps the attempted request and the missing output',async()=>{
  const attempts=await measureSession(['ordinary'],{synthesisOutage:true});
  const report=evaluateAssistant(record(attempts));
  assert.equal(report.status,'failed');
  assert.equal(report.cold.outcomes.failed,1);
  assert.equal(report.cold.issues.droppedSpeech,1);
  assert.equal(report.cold.diagnostics.accepted,null);
  assert.equal(report.cold.incompleteTraces,1);
  assert.equal(report.cold.metrics[0].summary.count,1);
});
