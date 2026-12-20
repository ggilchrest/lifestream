import test from 'node:test';
import assert from 'node:assert/strict';
import {streamMessage} from '../src/runtime/inference.ts';
import {SglangInferenceProvider} from '../../../packages/providers-sglang/src/provider.ts';

function response(){let output='',status;return {get output(){return output;},get status(){return status;},destroyed:false,writableEnded:false,writeHead(code){status=code;},write(value){output+=value;},end(){this.writableEnded=true;}};}
const wire='data: '+JSON.stringify({id:'chatcmpl-context-fixture',choices:[{delta:{content:'synthetic reply'},finish_reason:null}]})+'\n\ndata: '+JSON.stringify({id:'chatcmpl-context-fixture',choices:[{delta:{},finish_reason:'stop'}]})+'\n\ndata: [DONE]\n\n';

test('actual chat wire repeats the stable policy/persona prefix and carries fresh context behind it',async t=>{
 const bodies=[];t.mock.method(globalThis,'fetch',async(_url,options)=>{bodies.push(JSON.parse(options.body));return new Response(wire,{headers:{'content-type':'text/event-stream'}});});
 const provider=new SglangInferenceProvider({endpoint:'http://synthetic.invalid',model:'synthetic',protocol:'llama.cpp'});
 for(const turn of ['first','second']){
  const res=response(),host={assistantId:'fixture',isCurrent:()=>true,profileProjection:{sourceRef:'fixture:profile',sourceRevision:'1',corePersona:'Stable core persona.',adaptivePersona:'Stable adaptive persona.'}};await streamMessage(res,provider,{userInput:turn,conversation:'conversation '+turn,memory:'memory '+turn,world:'world '+turn,capabilities:'capability '+turn},'synthetic-session',new AbortController().signal,undefined,undefined,host);
  assert.equal(res.status,200);assert.match(res.output,/interaction.completed/);
 }
 await provider.drainTransportCleanups();assert.equal(bodies.length,2);
 const [a,b]=bodies.map(body=>body.messages);
 const marker='[interactionState; trusted]';
 assert.equal(a[0].role,'system');assert.equal(a[0].content.split(marker)[0],b[0].content.split(marker)[0]);assert.match(a[0].content.split(marker)[0],/\[adaptivePersona; trusted\]/);assert.match(a[0].content.split(marker)[0],/Stable core persona\.[\s\S]*Stable adaptive persona\./);assert.notEqual(a[0].content,b[0].content);
 for(const [messages,turn,other] of [[a,'first','second'],[b,'second','first']]){
  assert.equal(messages[1].role,'user');for(const section of ['memory','world','capability','conversation']){assert.ok(messages[1].content.includes(section+' '+turn));assert.ok(!messages[1].content.includes(section+' '+other));}
 }
});

test('failed preparation cancels independent sibling work and never invokes model or remembers the user',async()=>{
 const res=response(),outer=new AbortController();let worldAborted=false,memoryAborted=false,invoked=false,remembered=false;
 const wait=(signal,mark)=>new Promise((resolve,reject)=>{if(signal.aborted){mark();reject(Error('cancelled'));return;}signal.addEventListener('abort',()=>{mark();reject(Error('cancelled'));},{once:true});});
 const host={assistantId:'fixture',isCurrent:()=>true,runtimeSelfContext:{},conversation:{read:()=>'',remember:()=>{remembered=true;}},prepareHealth:async()=>{throw Error('fixture failure');},prepareMemory:signal=>wait(signal,()=>{memoryAborted=true;}),prepareWorld:signal=>wait(signal,()=>{worldAborted=true;})};
 await streamMessage(res,{async *generate(){invoked=true;yield {kind:'done'};}},{userInput:'synthetic question'},'synthetic-session',outer.signal,undefined,undefined,host);
 assert.equal(res.status,409);assert.equal(memoryAborted,true);assert.equal(worldAborted,true);assert.equal(invoked,false);assert.equal(remembered,false);
});
