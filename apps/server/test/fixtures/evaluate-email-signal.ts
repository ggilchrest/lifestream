import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {SglangInferenceProvider} from '@lifestream/providers-sglang';
import {UnderstandingWorkCoordinator} from '@lifestream/runtime/understanding/coordinator';
import {createEmailInference} from '../../dist/email/local-inference.js';
import {classifyEmail,EMAIL_EXCERPT_LIMIT,measureEmailQuality,type EmailInference} from '../../dist/email/triage.js';
import {deterministicEmailTriage,emailExamples,REFERENCE_CLOCK} from './email-signal-demo.ts';

const [endpoint,model,revision,protocol='sglang']=process.argv.slice(2);
const heldBytes=await readFile(new URL('email-coverage-cases.json',import.meta.url));
const casesSha256=createHash('sha256').update(heldBytes).digest('hex');
assert.equal(casesSha256,'fc831c340542b4e0c76be57f6bad5e84e5a6bbff029b5d6cd90b78425b1bcf13');
type Example={name:string;text:string;actionable:boolean;deadline:string|null;urgent:boolean;expectedAction?:string|null};
const held=JSON.parse(heldBytes.toString()) as {clock:string;timeZone:string;rows:Array<{
  id:string;before:string;filler:string;repeat:number;after:string;tail:string;tailRepeat:number;
  actionable:boolean;deadline:string|null;urgent:boolean;expectedAction:string|null;
}>};
assert.equal(held.clock,REFERENCE_CLOCK);
const examples:Example[]=held.rows.map(row=>({
  ...row,name:row.id,text:row.before+row.filler.repeat(row.repeat)+row.after+row.tail.repeat(row.tailRepeat),
}));
const coordinator=new UnderstandingWorkCoordinator({pressureAllowsWork:()=>true});
let provider:EmailInference;
if(!endpoint){
  provider={revision:'synthetic-email-v1',preemptionBoundMs:0,slotReleaseBoundMs:0,current:()=>true,
    classify:async(excerpt,signal)=>{signal.throwIfAborted();return deterministicEmailTriage(excerpt);}};
}else{
  const url=new URL(endpoint);
  if(url.protocol!=='http:'||!['127.0.0.1','[::1]'].includes(url.hostname)||url.username||
      url.password||url.search||url.hash||!model||!revision||!['sglang','llama.cpp'].includes(protocol)||
      process.env.LIFESTREAM_TEXT_TIMING_DIAGNOSTICS==='1')throw Error('A private loopback diagnostic with an explicit model revision is required');
  const local=new SglangInferenceProvider({endpoint,model,...(protocol==='llama.cpp'?{protocol}:{})});
  provider=createEmailInference({provider:local,revision,assistantId:randomUUID(),current:()=>true,
    preemptionBoundMs:0,slotReleaseBoundMs:0});
}

async function evaluate(group:readonly Example[]) {
  const rows=[];
  for(const example of group){
    const started=performance.now();
    let calls=0,characters=0;
    const bounded:EmailInference={...provider,classify:async(text,signal,limit)=>{
      characters=text.length;
      if(++calls>1||characters>EMAIL_EXCERPT_LIMIT)throw Error('mail_input_budget');
      return provider.classify(text,signal,limit);
    }};
    const result=await classifyEmail({
      key:'synthetic-email-evaluation:'+example.name,provider:bounded,text:example.text,
      clock:{receivedAt:REFERENCE_CLOCK,timeZone:held.timeZone},signal:AbortSignal.timeout(10_000),
      current:()=>true,admitOnce:()=>true,run:work=>coordinator.run({...work,sharedInference:false}),
    }).catch(()=>undefined);
    const coverage=result?.coverage;
    const action=coverage?.action;
    const selected=action&&example.text.slice(action.start,action.end);
    const exact=!!(action && coverage && coverage.start<=action.start && action.end<=coverage.end &&
      example.expectedAction && selected===example.expectedAction);
    rows.push({...example,...(result?{result}:{}),calls,characters,exact,
      truncated:example.text.length>EMAIL_EXCERPT_LIMIT,elapsedMs:Math.round(performance.now()-started)});
  }
  const cases=rows.map(r=>({
    name:r.name,classification:r.result?.classification??'failed',elapsedMs:r.elapsedMs,calls:r.calls,
    providerCharacters:r.characters,partial:r.result?.coverage?.partial??null,exactAction:r.exact,
    ...(r.result?.coverage?.action?{actionRange:[r.result.coverage.action.start,r.result.coverage.action.end]}:{}),
  }));
  return {
    results:{...measureEmailQuality(rows),
      partial:rows.filter(r=>r.result?.coverage?.partial).length,
      reviewOnly:rows.filter(r=>r.result?.classification==='review').length,
      incorrectUrgency:rows.filter(r=>!!r.result&&(r.result.classification==='urgent')!==r.urgent).length,
      wrongAction:rows.filter(r=>r.result?.coverage?.action&&!r.exact).length,
      actionableWithoutExactEvidence:rows.filter(r=>r.actionable&&!r.exact).length,
      maximumProviderCharacters:Math.max(...rows.map(r=>r.characters))},
    cases,
  };
}
const reference=await evaluate(emailExamples.map(row=>({...row,expectedAction:
  row.name==='Hidden action'?'Please send the volunteer schedule.':
  row.name==='Northfield'?'Please confirm by 4 PM today so we can hold that window for you.':
  row.name==='Ambiguous'?'Could you look at this when you have time?':
  row.name==='Uncertain time'?'Can you confirm by 4 PM?':null})));
const heldOut=await evaluate(examples);
console.log(JSON.stringify({mode:endpoint?'isolated-local-diagnostic':'deterministic',revision:provider.revision,
  clock:REFERENCE_CLOCK,excerptLimit:EMAIL_EXCERPT_LIMIT,deadlineMs:10_000,casesSha256,...reference,heldOut}));
