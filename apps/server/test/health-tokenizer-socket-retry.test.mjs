import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {streamMessage} from '../src/runtime/inference.ts';
import {SglangInferenceProvider} from '../../../packages/providers-sglang/src/provider.ts';
import {buildCanonicalPrompt} from '../../../packages/runtime/src/inference/prompt.ts';

for(const mode of ['ordinary','socket-retry','withdrawn','world-withdrawn','cancelled','second-socket','http-error','invalid-count','unopted'])test('Health tokenizer pre-header transport: '+mode,async t=>{
 const controller=new AbortController();let current=true,world=true,warmSocket,firstSocket,secondSocket;
 let tokens=0,chat=0,headers=0;const bodies=[];
 const server=createServer(async(req,res)=>{
  let body='';for await(const part of req)body+=part;
  if(req.url==='/v1/chat/completions'){
   chat++;res.writeHead(200,{'content-type':'text/event-stream'});res.end('data: {"choices":[{"delta":{"content":"Synthetic reply"}}]}\n\ndata: [DONE]\n\n');return;
  }
  assert.equal(req.url,'/v1/tokenize');tokens++;bodies.push(body);
  if(tokens===1){warmSocket=req.socket;}
  else if(tokens===2){
   firstSocket=req.socket;
   if(mode==='http-error'){headers++;res.writeHead(503);res.end();return;}
   if(mode==='invalid-count'){headers++;res.end(JSON.stringify({count:9,tokens:[1]}));return;}
   if(mode!=='ordinary'){
    if(mode==='withdrawn')current=false;
    if(mode==='world-withdrawn')world=false;
    if(mode==='cancelled')controller.abort();
    req.socket.destroy();return; // actual pre-header, reused connection closure
   }
  }else{
   secondSocket=req.socket;
   if(mode==='second-socket'){req.socket.destroy();return;}
  }
  headers++;res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({count:3,tokens:[1,2,3]}));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>{server.closeAllConnections();server.close();});
 const provider=new SglangInferenceProvider({endpoint:'http://127.0.0.1:'+server.address().port,model:'synthetic'});
 // Establish a genuine keep-alive connection on the same selected provider.
 const warm=buildCanonicalPrompt({assistantId:'fixture',sessionId:'fixture',interactionId:'fixture',endpointId:null,userInput:'synthetic warm token count'});
 assert.equal((await provider.tokenize(warm,{signal:controller.signal})).count,3);
 await new Promise(resolve=>setImmediate(resolve));
 if(mode==='unopted'){
  await assert.rejects(provider.tokenize(warm,{signal:controller.signal}),e=>e instanceof TypeError&&e.cause?.code==='UND_ERR_SOCKET');
  assert.equal(tokens,2);assert.equal(firstSocket,warmSocket);assert.equal(chat,0);return;
 }
 const events=[],response={destroyed:false,writableEnded:false,writeHead(){},write(x){events.push(x)},end(){this.writableEnded=true}};
 const host={assistantId:'fixture',prepareHealth:async()=>{},healthContextTokens:4096,isCurrent:()=>current,admitWorld:()=>world};
 await streamMessage(response,provider,{assistantId:'fixture',userInput:'synthetic health question'},'fixture',controller.signal,undefined,undefined,host);
 assert.equal(firstSocket,warmSocket,'the first scoped attempt must use the established warm connection');
 const succeeds=mode==='ordinary'||mode==='socket-retry';
 const retries=mode==='socket-retry'||mode==='second-socket';
 assert.equal(tokens,retries?3:2);
 assert.equal(chat,succeeds?1:0);
 assert.equal(events.some(x=>x.startsWith('event: interaction.completed')),succeeds);
 assert.equal(events.some(x=>x.startsWith('event: interaction.error')),!succeeds);
 if(retries){assert.notEqual(secondSocket,firstSocket);assert.equal(bodies[1],bodies[2],'retry must count exactly the same request');}
 if(mode==='socket-retry')assert.equal(headers,2);
 if(mode==='second-socket')assert.equal(headers,1);
 if(mode==='cancelled')assert.match(events.join(''),/"code":"cancelled"/);
 if(['withdrawn','world-withdrawn','second-socket','http-error','invalid-count'].includes(mode))assert.match(events.join(''),/"code":"tokenizer_unavailable"/);
});