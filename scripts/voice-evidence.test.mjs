import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {VoiceEvidence,accountForVoiceInputs} from './voice-evidence.mjs';
test('failed assertion retains partial PCM, events, exact text and failure report',()=>{
  const root=mkdtempSync(join(tmpdir(),'voice-evidence-test-'));
  try {
    const evidence=new VoiceEvidence('fixture',root),record=evidence.startCase('original',{text:'Preserve the full original request.',totalDeadlineMs:60000});
    evidence.event(record,{kind:'data',frame:{dataBase64:'AAABAA==',sampleOffset:0,sampleCount:2}});
    evidence.event(record,{kind:'terminal',outcome:'timedOut'});
    evidence.finish('failed',new Error('original deadline exceeded'));
    const report=JSON.parse(readFileSync(join(evidence.directory,'result.json')));
    assert.equal(report.outcome,'failed');assert.equal(report.cases[0].samples,2);
    assert.equal(report.cases[0].configuration.totalDeadlineMs,60000);
    assert.equal(readFileSync(join(evidence.directory,'original.pcm')).length,4);
    assert.match(readFileSync(join(evidence.directory,'original.events.ndjson'),'utf8'),/timedOut/);
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('one completed turn cannot mask missing input, duplicate scheduling or an unfinished last turn',()=>{
 const turn={id:'A',referenceSpeechEndMs:10,state:'completed',firstScheduledMs:12,audioFrames:2,transcript:'Synthetic'};
 const data={inputs:[{endMs:10}],turns:[turn],interrupts:[],lateScheduled:0};
 assert.equal(accountForVoiceInputs(data,/Synthetic/).complete,true);
 assert.equal(accountForVoiceInputs({...data,inputs:[{endMs:10},{endMs:11}]}).missing,1);
 for(const change of [{maxGapSeconds:0.03},{firstScheduledMs:null},{referenceSpeechEndMs:11},{state:'failed'},
   {state:'interrupted'},{state:undefined},{audioFrames:0},{transcript:undefined}]){
   const changed={...data,inputs:[...data.inputs,{endMs:15}],turns:[turn,{...turn,id:'B',referenceSpeechEndMs:15,...change}]};
   assert.equal(accountForVoiceInputs(changed,/Synthetic/).complete,false);
 }
 assert.equal(accountForVoiceInputs({...data,turns:[turn,turn]}).duplicates,1);
 assert.equal(accountForVoiceInputs({...data,turns:[{...turn,state:'interrupted'}],interrupts:[{id:'A'}]}).complete,true);
 assert.equal(accountForVoiceInputs({...data,lateScheduled:1}).complete,false);
 assert.equal(accountForVoiceInputs({...data,inputs:[],turns:[]}).complete,false);
});
