import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {streamMessage} from '../src/runtime/inference.ts';

// Exercise actual HTTP chunk delivery and the actual host-side release marker.
// An optional list port is present for every turn; only the provider fixture
// determines whether it is invoked. Hold generation independently of HTTP.
for(const mode of ['ordinary','optional-list','required-list','read-only','health','stale'])test('partial SSE with optional tools: '+mode,{timeout:10000},async t=>{
 const assistantId=randomUUID(),sessionId=randomUUID(),controller=new AbortController();
 let release,entered,toolCalls=0,providerDone=false,current=true;
 const gate=new Promise(r=>release=r),ready=new Promise(r=>entered=r);
 const host={assistantId,isCurrent:()=>current,
  personalList:()=>{toolCalls++;return {text:'Committed list text.',messages:[],listPresentation:{intro:'Committed card',fallbackText:'Committed list text.'}};},
  ...(mode==='required-list'?{personalListMode:'required'}:{}),
  ...(mode==='health'?{prepareHealth:async()=>{}}:{})};
 const provider={async *generate(request){
  assert.equal(request.personalListTool,mode==='required-list'?'required':true);
  if(mode==='read-only')yield {kind:'capabilityRequest',capability:{name:'synthetic-read',input:{},effect:'read-only'}};
  if(mode!=='required-list')yield {kind:'text',text:'First ordinary words. '};
  else yield {kind:'text',text:'Uncommitted required write.'};
  entered();await gate;
  if(mode==='optional-list'||mode==='required-list')yield {kind:'personalListRequest',personalList:{kind:'synthetic'}};
  else yield {kind:'text',text:'Final words.'};
  providerDone=true;yield {kind:'done'};
 }};
 const server=createServer((req,res)=>{res.once('close',()=>{if(!res.writableEnded)controller.abort();});
  void streamMessage(res,provider,{assistantId,userInput:'Tell me something cheerful.'},sessionId,controller.signal,undefined,undefined,host);
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 t.after(()=>{release();controller.abort();server.closeAllConnections();server.close();});
 const response=await fetch('http://127.0.0.1:'+server.address().port);
 assert.equal(response.status,200);await ready;
 let pending='',frames=[];const decoder=new TextDecoder(),reader=response.body.getReader();
 const next=async()=>{const {value,done}=await reader.read();if(done)return false;pending+=decoder.decode(value,{stream:true});
  const parts=pending.split('\n\n');pending=parts.pop();for(const f of parts){const event=f.match(/^event: (.+)$/m)?.[1],payload=JSON.parse(f.match(/^data: (.+)$/m)[1]);frames.push({event,payload});}return true;};
 // Required-write text is suppressed by the existing host, so use the start
 // frame as its first observable boundary instead of awaiting a text frame.
 const first=mode==='required-list'?'interaction.started':'message.delta';
 while(!frames.some(f=>f.event===first))assert.equal(await next(),true);
 assert.equal(providerDone,false,'client consumed the first frame before generation terminal');
 assert.equal(toolCalls,0);assert.ok(!frames.some(f=>f.event==='interaction.completed'));
 const early=frames.filter(f=>f.event==='message.delta');
 if(mode==='required-list')assert.equal(early.length,0);
 else {
  assert.equal(early.length,1);
  assert.equal(early[0].payload.text,'First ordinary words. ');
  assert.equal(early[0].payload.delivery,['ordinary','optional-list','stale'].includes(mode)?'incrementalText':undefined);
 }
 if(mode==='stale')current=false;
 release();while(await next()){}
 const deltas=frames.filter(f=>f.event==='message.delta');
 if(mode==='stale'){
  assert.equal(deltas.length,1,'no stale second delta');assert.ok(frames.some(f=>f.event==='interaction.error'&&f.payload.code==='runtime_input_stale'));
  assert.ok(!frames.some(f=>f.event==='interaction.completed'));assert.equal(toolCalls,0);
 }else{
  assert.ok(frames.some(f=>f.event==='interaction.completed'));
  if(mode==='optional-list'||mode==='required-list'){
   assert.equal(toolCalls,1);assert.equal(deltas.at(-1).payload.delivery,undefined);assert.ok(deltas.at(-1).payload.listPresentation);
   assert.ok(frames.some(f=>f.event==='message.surface'));assert.ok(!deltas.some(f=>f.payload.text.includes('Uncommitted required write.')));
  }else{
   assert.equal(toolCalls,0);
   assert.equal(deltas.at(-1).payload.delivery,mode==='ordinary'?'incrementalText':undefined);
  }
 }
});
