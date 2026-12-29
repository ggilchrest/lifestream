import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {SglangInferenceProvider} from '../src/provider.ts';
import {buildCanonicalPrompt} from '../../runtime/src/inference/prompt.ts';
import type {AssistantUiToolName,InferenceRequest} from '@lifestream/runtime/inference';

test('served tool vocabulary separates a hosted browser or computer turn from unrelated operations',async t=>{
 const names:string[]=[],lists:string[][]=[];
 const server=createServer(async(req,res)=>{
  let text='';for await(const part of req)text+=part;
  const body=JSON.parse(text);
  const offered=body.tools[0].function;names.push(offered.name);
  lists.push(offered.parameters.properties.action.oneOf.map((entry:{properties:{operation:{const:string}}})=>entry.properties.operation.const));
  const call={index:0,id:'first',type:'function',function:{name:offered.name,arguments:JSON.stringify({
   action:{operation:'observe'},expectedRevision:0})}};
  const first={choices:[{index:0,delta:{tool_calls:[call]}}]},last={choices:[{index:0,delta:{},finish_reason:'tool_calls'}]};
  res.writeHead(200,{'content-type':'text/event-stream'});
  res.end('data: '+JSON.stringify(first)+'\n\ndata: '+JSON.stringify(last)+'\n\ndata: [DONE]\n\n');
 });
 server.listen(0,'127.0.0.1');await once(server,'listening');t.after(()=>server.close());
 const address=server.address();assert.ok(address&&typeof address==='object');
 const model=new SglangInferenceProvider({endpoint:'http://127.0.0.1:'+address.port,model:'local'});
 const request=buildCanonicalPrompt({assistantId:'a',sessionId:'s',interactionId:'i',endpointId:null,userInput:'Read the selected surface.'});
 async function run(assistantUiTools:AssistantUiToolName[],extra:Partial<InferenceRequest>={}){
  const chunks=[];for await(const item of model.generate({...request,assistantUiTools,...extra},
   {signal:new AbortController().signal}))chunks.push(item);
  return chunks;
 }
 for(const name of ['use_assistant_browser','use_assistant_computer'] as const){
  const output=await run([name]);
  assert.deepEqual(output.map(v=>v.kind),['assistantUiRequest','done']);
  assert.equal(output[0]?.assistantUi?.name,name);
  assert.equal((await run([name,'browse_document']))[0]?.error?.code,'invalid_canonical_request');
  assert.equal((await run([name],{personalListTool:true}))[0]?.error?.code,'invalid_canonical_request');
 }
 assert.deepEqual(names,['use_assistant_browser','use_assistant_computer']);
 assert.ok(lists[0]!.includes('navigate')&&!lists[0]!.includes('type'));
 assert.ok(lists[1]!.includes('save')&&!lists[1]!.includes('fill'));
});
