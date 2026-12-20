import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { buildCanonicalPrompt } from '@lifestream/runtime/inference/prompt';
import { SglangInferenceProvider } from '../../../packages/providers-sglang/src/provider.ts';
import { assistantUiArgs, generateAssistantUiReply } from '../src/runtime/assistant-ui-turn.ts';
import type {AssistantUiToolCall, InferenceChunk,InferenceProvider} from '@lifestream/runtime/inference';

const request=()=>buildCanonicalPrompt({assistantId:'a',sessionId:'s',interactionId:'i',endpointId:null,userInput:'Read the documentation and follow its reference link.'});
const call=(url:string,id='call_1'):AssistantUiToolCall=>({name:'browse_document',id,args:{url}});
const context=()=>({signal:new AbortController().signal});
test('strict arguments exclude arbitrary computer actions, unsafe URLs and oversized desktop text',()=>{
  for(const url of ['file:///etc/passwd','http://localhost','https://user:password@docs.python.org/','https://docs.python.org/#x'])assert.equal(assistantUiArgs(call(url)),false);
  assert.equal(assistantUiArgs(call('https://docs.python.org/3/')),true);
  assert.equal(assistantUiArgs(call('https://docs.python.org/?private=secret')),false);
  assert.equal(assistantUiArgs({name:'use_virtual_computer',id:'x',args:{action:'open',app:'terminal'}}),false);
  assert.equal(assistantUiArgs({name:'use_virtual_computer',id:'x',args:{action:'click',target:'notes.editor'}}),true);
  assert.equal(assistantUiArgs({name:'use_virtual_computer',id:'s',args:{action:'observe',text:'extra'}}),false);
  assert.equal(assistantUiArgs({name:'use_virtual_computer',id:'s',args:{action:'type',text:'ÃƒÆ’Ã‚Â©'.repeat(2049)}}),false);
  assert.equal(assistantUiArgs({name:'use_virtual_computer',id:'s',args:{action:'type',text:'hello'}}),true);
});

test('native HTTP wire: two documentation calls, tool results as separate tool messages, no third tool schema and one final reply',async t=>{
  const bodies:any[]=[];
  const server=createServer(async(req,res)=>{
    let raw='';for await(const part of req)raw+=part;const body=JSON.parse(raw);bodies.push(body);
    const event=(payload:unknown)=>'data: '+JSON.stringify(payload)+'\n\n';
    if(bodies.length<=2){
      const url=bodies.length===1?'https://docs.python.org/3/':'https://docs.python.org/3/tutorial/';
      res.end((bodies.length===1?event({choices:[{delta:{content:'I will look up the page. '}}]}):'')+event({choices:[{delta:{tool_calls:[{index:0,id:'call_'+bodies.length,type:'function',function:{name:'browse_document',arguments:JSON.stringify({url})}}]}}]})+
        event({choices:[{delta:{},finish_reason:'tool_calls'}]})+'data: [DONE]\n\n');
    }else res.end(event({choices:[{delta:{content:'The tutorial page was read.'}}]})+'data: [DONE]\n\n');
  });
  await new Promise<void>(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});
  const provider=new SglangInferenceProvider({model:'fixture-wire',endpoint:'http://127.0.0.1:'+(server.address() as {port:number}).port});
  const calls:AssistantUiToolCall[]=[],out:InferenceChunk[]=[];
  for await(const chunk of generateAssistantUiReply(provider,{...request(),personalListTool:true},context(),{names:['browse_document','use_virtual_computer'],async execute(c){calls.push(c);return 'UNTRUSTED document result '+calls.length;}},()=>true,()=>{}))out.push(chunk);
  assert.deepEqual(out.map(x=>x.kind),['text','text','done']);assert.equal(out[0]!.text,'I will look up the page. ');assert.equal(out[1]!.text,'The tutorial page was read.');
  assert.equal(calls.length,2);assert.equal(bodies.length,3);
  assert.deepEqual(bodies[0].tools.map((x:any)=>x.function.name),['manage_personal_list','browse_document','use_virtual_computer']);
  assert.equal(bodies[0].tool_choice,'auto');assert.deepEqual(bodies[1].tools.map((x:any)=>x.function.name),['browse_document']);
  assert.equal(bodies[0].parallel_tool_calls,false);
  assert.equal(bodies[1].messages.at(-1).role,'tool');assert.equal(bodies[1].messages.at(-1).tool_call_id,'call_1');
  assert.equal(bodies[2].messages.at(-1).content,'UNTRUSTED document result 2');assert.equal(bodies[2].tools,undefined);
});

test('malformed, unadmitted, truncated and cancelled calls cannot execute; invalid args return bounded error',async()=>{
  let executed=0;
  const valid=call('https://docs.python.org/3/');
  const run=async(chunks:InferenceChunk[],allowed=true)=>{
    const provider:InferenceProvider={async *generate(){yield* chunks;}};
    const out=[];for await(const c of generateAssistantUiReply(provider,request(),context(),{names:['browse_document'],async execute(){executed++;return 'ok';}},()=>allowed,()=>{}))out.push(c);
    return out;
  };
  const use={kind:'assistantUiRequest' as const,assistantUi:valid};
  const output=await run([use]);assert.equal(output[0]?.error?.code,'missing_provider_terminal');
  await assert.rejects(run([use,{kind:'done'}],false));
  await assert.rejects(run([{kind:'assistantUiRequest',assistantUi:{...valid,name:'use_virtual_computer',args:{action:'observe'}}},{kind:'done'}]));
  await assert.rejects(run([{kind:'text',text:'x'.repeat(513)},use,{kind:'done'}]));
  await assert.rejects(run([use,{kind:'text',text:'unexpected after tool'},{kind:'done'}]));
  assert.equal(executed,0);
  const controller=new AbortController();
  const cancelled:InferenceProvider={async *generate(){yield use;yield {kind:'done'};}};
  const out=generateAssistantUiReply(cancelled,request(),{signal:controller.signal},{names:['browse_document'],async execute(){controller.abort();return 'ok';}},()=>true,()=>{});
  await assert.rejects(async()=>{for await(const _ of out){}},/abort/i);
  const invalid:InferenceProvider={async *generate(r){if(!r.assistantUiHistory?.length){yield {kind:'assistantUiRequest',assistantUi:call('file:///etc/passwd')};yield {kind:'done'};}else{assert.match(r.assistantUiHistory[0]!.result,/invalid tool arguments/);yield {kind:'text',text:'Not permitted'};yield {kind:'done'};}}};
  const result=[];for await(const c of generateAssistantUiReply(invalid,request(),context(),{names:['browse_document'],async execute(){executed++;return 'ok';}},()=>true,()=>{}))result.push(c);
  assert.equal(executed,0);assert.equal(result[0]!.text,'Not permitted');
});

test('ordinary text is delivered before its terminal, with two independent auto-selected capabilities and lists on the first request',async()=>{
  let release!:()=>void;
  const held=new Promise<void>(r=>release=r);
  const provider:InferenceProvider={async *generate(req){
    assert.deepEqual(req.assistantUiTools,['browse_document','use_virtual_computer']);
    assert.equal(req.personalListTool,true);
    yield {kind:'text',text:'First token'};
    await held;
    yield {kind:'text',text:' final token'};yield {kind:'done'};
  }};
  const iter=generateAssistantUiReply(provider,{...request(),personalListTool:true},context(),{names:['browse_document','use_virtual_computer'],async execute(){throw Error('Unexpected execution');}},()=>true,()=>{})[Symbol.asyncIterator]();
  const first=await iter.next();
  assert.equal(first.value.text,'First token'); release();
  assert.equal((await iter.next()).value.text,' final token');assert.equal((await iter.next()).value.kind,'done');
});
test('four closed virtual desktop actions, no cross-domain tools after selection, then final reply',async()=>{
  const actions=[{action:'observe'},{action:'open',app:'notes'},{action:'click',target:'notes.editor'},{action:'type',text:'A local note'}];
  let executions=0;
  const provider:InferenceProvider={async *generate(req){
    const n=req.assistantUiHistory?.length??0;
    if(n===0)assert.deepEqual(req.assistantUiTools,['browse_document','use_virtual_computer']);
    else if(n<4)assert.deepEqual(req.assistantUiTools,['use_virtual_computer']);
    else assert.deepEqual(req.assistantUiTools,[]);
    if(n<4)yield {kind:'assistantUiRequest',assistantUi:{name:'use_virtual_computer',id:'vc_'+n,args:actions[n]!}};
    else yield {kind:'text',text:'The note is present.'};
    yield {kind:'done'};
  }};
  const output=[];
  for await(const c of generateAssistantUiReply(provider,request(),context(),{names:['browse_document','use_virtual_computer'],async execute(call){assert.deepEqual(call.args,actions[executions++]);return 'visible fixture desktop state';}},()=>true,()=>{}))output.push(c);
  assert.equal(executions,4);assert.deepEqual(output.map(c=>c.kind),['text','done']);
});
