import test from 'node:test';
import assert from 'node:assert/strict';
import {scene,settle,id,loaderRuns} from './fixtures/bootstrap-context-draft-owner-join.mjs';

async function fixture({retentionEnabled=true,voiceDebug}={}){
 const previous=new Map(),ports={contexts:[],processors:[],sources:[],sockets:[],probability:.9,modelFetches:0,permissionCalls:0,trackStops:0};
 class Node extends EventTarget{connect(node){return node;}disconnect(){}start(){}stop(){}}
 class Audio extends EventTarget{
  constructor(options={}){super();this.sampleRate=options.sampleRate??48000;this.currentTime=0;this.state='suspended';this.destination=new Node();ports.contexts.push(this);}
  async resume(){this.state='running';}async close(){this.state='closed';}
  createMediaStreamSource(){return new Node();}createScriptProcessor(){const node=new Node();ports.processors.push(node);return node;}createGain(){return Object.assign(new Node(),{gain:{value:1}});}
  createBuffer(_channels,size,rate){const data=new Float32Array(size);return {duration:size/rate,getChannelData:()=>data};}
  createBufferSource(){const node=new Node();ports.sources.push(node);return node;}
 }
 class Socket extends EventTarget{
  static OPEN=1;
  constructor(){super();this.readyState=0;this.bufferedAmount=0;this.sent=[];ports.sockets.push(this);queueMicrotask(()=>{this.readyState=1;this.dispatchEvent(new Event('open'));});}
  incoming(message){this.dispatchEvent(new MessageEvent('message',{data:JSON.stringify(message)}));}
  send(raw){const value=JSON.parse(raw);this.sent.push(value);if(value.type==='start')queueMicrotask(()=>this.incoming({type:'accepted',audioInputId:value.request.audioInputId}));}
  close(){this.readyState=3;this.dispatchEvent(new Event('close'));}
 }
 class Tensor{constructor(type,data,dims){Object.assign(this,{type,data,dims});}dispose(){}}
 const track=Object.assign(new EventTarget(),{stop(){ports.trackStops++;}});
 const bindings={AudioContext:Audio,WebSocket:Socket,navigator:{mediaDevices:{async getUserMedia(){ports.permissionCalls++;return {getTracks:()=>[track]};}}},ort:{env:{wasm:{}},Tensor,InferenceSession:{async create(){return {async run(input){return {output:{data:[ports.probability]},stateN:input.state};},async release(){}};}}},fetch:async url=>{assert.match(String(url),/silero_vad_v5\.onnx$/);ports.modelFetches++;return new Response(new Uint8Array(1));}};
 for(const [key,value]of Object.entries(bindings)){previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});}
 const f=await scene({retentionEnabled,voiceDebug});let saved=[];
 f.setRequestHook((path,options)=>{
  if(path==='/api/runtime/v1/session-context'){const value=f.readSessionDTO();value.endpoint.inputModalities=['text','audio'];value.endpoint.outputModalities=['text','audio'];return {handled:true,value};}
  if(path==='/api/runtime/v1/conversations'&&JSON.parse(options.body).request.operation==='page'){const conversationId=JSON.parse(options.body).request.payload.conversationId;return {handled:true,value:{producerPin:f.pins['conversation-history'],result:{schemaVersion:'1.0.0',conversationId,contextGeneration:f.originalUC.read().context.generation,eventSequence:1,entries:saved.filter(row=>row.conversationId===conversationId),nextCursor:null,previousCursor:null},limitations:[]}};}
  return null;
 });
 return {f,ports,setRows:rows=>{saved=rows;},async start(){await f.doc.getElementById('room-mic-start').onclick({isTrusted:true,preventDefault(){}});await settle();assert.equal(ports.permissionCalls,1);assert.equal(ports.processors.length,1,f.doc.getElementById('room-status').textContent);assert.match(f.doc.getElementById('room-mic-status').textContent,/Microphone on/);},async commit(expected=1){for(const probability of [...Array(8).fill(.9),...Array(14).fill(.1)]){ports.probability=probability;ports.processors[0].onaudioprocess({inputBuffer:{getChannelData:()=>new Float32Array(1024)}});await settle();}assert.equal(ports.sockets[0].sent.filter(m=>m.type==='commitTurn').length,expected);},async close(){await f.close();for(const [key,descriptor]of previous)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}};
}
const question='Controlled recognized voice turn',answer='Controlled generated voice reply',trace=id(90);
const rows=(turnId=trace)=>['human','assistant'].map((speaker,index)=>({conversationId:id(5),effectiveUserId:id(1),actorId:id(1),createdAt:'2026-10-20T00:00:00Z',entryId:id(91+index),turnId,order:index+1,speaker,modality:'voice',state:'completed',content:{state:'retained',text:index?answer:question}}));
function beginReply(h,turnId=trace,userText=question,replyText=answer){const socket=h.ports.sockets[0];socket.incoming({type:'turnStarted',interactionTraceId:turnId});socket.incoming({type:'transcript',interactionTraceId:turnId,state:'committed',text:userText});socket.incoming({type:'response',event:{interactionTraceId:turnId,payload:{type:'textDelta',text:replyText}}});return socket;}
async function reply(h,saved){
 const socket=beginReply(h);
 socket.incoming({type:'audio',interactionTraceId:trace,chunk:{segmentId:'controlled-segment',frame:{sequence:0,sampleOffset:0,sampleCount:480,format:{encoding:'pcm_s16le',sampleRateHz:48000,channels:1},dataBase64:Buffer.alloc(960).toString('base64')}}});
 h.setRows(saved);socket.incoming({type:'response',event:{interactionTraceId:trace,payload:{type:'terminal',state:'completed'}}});assert.equal(h.ports.sources.length,1);h.ports.contexts[0].currentTime=1;h.ports.sources[0].dispatchEvent(new Event('ended'));await settle();
}
const visible=f=>{const local=f.doc.getElementById('room-turns'),canonical=f.room.timelineAnchor.querySelector('[data-history="entries"]');return {local:local.children.filter(n=>!n.hidden&&!local.hidden),canonical:canonical.children.filter(n=>!n.hidden&&!canonical.hidden)};};
test('a revising transcript replaces one provisional line until the final voice contribution',async()=>{
 const h=await fixture();try{
  await h.start();await h.commit();const socket=h.ports.sockets[0];
  socket.incoming({type:'turnStarted',interactionTraceId:trace});
  const send=(n,text,state='provisional')=>socket.incoming({type:'transcript',interactionTraceId:trace,state,transcriptRevision:n,text});
  send(1,'First fragment');const first=visible(h.f).local[0];assert.ok(first);
  send(2,'Second fragment');send(1,'Too late');assert.equal(visible(h.f).local.length,1);
  assert.equal(visible(h.f).local[0],first);assert.equal(first.querySelector('.room-turn-text').textContent,'Second fragment');
  send(3,question,'committed');send(4,'After final');assert.equal(visible(h.f).local.length,1);
  assert.equal(first.querySelector('.room-turn-text').textContent,question);
  assert.deepEqual(h.f.shell.history.snapshot().entries,[]);
 }finally{await h.close();}
});
for(const mode of ['same-turn-canonical','no-canonical','different-turn-canonical'])test('original Room voice canonical display handoff: '+mode,async t=>{
 const h=await fixture();try{
  await h.start();await h.commit();await reply(h,mode==='no-canonical'?[]:rows(mode==='different-turn-canonical'?id(99):trace));assert.match(h.f.doc.getElementById('room-status').textContent,/Voice reply completed/);
  assert.equal(h.f.anchor.querySelector('[data-history="latest"]').hidden,true);
  const shown=visible(h.f);assert.equal(shown.canonical.length,mode==='no-canonical'?0:2);t.diagnostic(JSON.stringify({mode,visibleLocal:shown.local.length,visibleCanonical:shown.canonical.length,canonicalOwnerEntries:h.f.shell.history.snapshot().entries.length,permissionCalls:h.ports.permissionCalls,modelRequests:'one controlled one-byte boundary response; no model body read',originalLoader:loaderRuns.at(-1)}));
  assert.equal(shown.local.length+shown.canonical.length,mode==='different-turn-canonical'?4:2,'One completed voice pair must not render twice after its exact retained canonical rows arrive');
 }finally{await h.close();}
});

const load=async(h,saved)=>{h.setRows(saved);await h.f.shell.history.loadTimeline();await settle();return visible(h.f);};
const assertPair=(shown,local,canonical)=>{assert.equal(shown.local.length,local);assert.equal(shown.canonical.length,canonical);};
test('exact canonical generation receipt owns text while original voice playback remains pending',async()=>{
 const h=await fixture();try{await h.start();await h.commit();beginReply(h);assertPair(await load(h,rows()),0,2);assert.equal(h.ports.trackStops,0,'Canonical text handoff must not stop capture or claim playback');assert.equal(h.ports.sources.length,0);assert.equal(h.ports.sockets[0].sent.some(m=>m.type==='playbackSettled'&&m.outcome==='completed'),false);}finally{await h.close();}
});
for(const state of ['completed','interrupted','failed'])test('Stop keeps exact same-owner canonical '+state+' text without reviving capture',async()=>{
 const h=await fixture();try{await h.start();await h.commit();const socket=beginReply(h);await h.f.doc.getElementById('room-stop').onclick({preventDefault(){}});const canonical=rows();canonical[1]={...canonical[1],state,content:{state:'retained',text:state==='completed'?answer:'Controlled observed partial'}};assertPair(await load(h,canonical),0,2);socket.incoming({type:'response',event:{interactionTraceId:trace,payload:{type:'textDelta',text:'PRIVATE_LATE_AFTER_STOP'}}});await settle();assertPair(visible(h.f),0,2);assert.equal(h.ports.permissionCalls,1);assert.equal(h.ports.trackStops,1);assert.match(h.f.doc.getElementById('room-status').textContent,/Stopped/);assert.doesNotMatch(JSON.stringify(h.f.doc.getElementById('room-turns').children.map(n=>n.querySelector('.room-turn-text').textContent)),/PRIVATE_LATE/);}finally{await h.close();}
});
for(const change of ['different-turn','different-actor','different-modality','unavailable','redacted'])test('voice fallback is not retired by '+change+' canonical metadata',async()=>{
 const h=await fixture();try{await h.start();await h.commit();beginReply(h);let canonical=rows();if(change==='different-turn')canonical=rows(id(99));if(change==='different-actor')canonical=canonical.map(r=>({...r,actorId:id(77)}));if(change==='different-modality')canonical=canonical.map(r=>({...r,modality:'text'}));if(change==='unavailable'||change==='redacted')canonical=canonical.map(r=>({...r,content:{state:change}}));const shown=await load(h,canonical);assertPair(shown,2,change==='unavailable'?0:2);assert.deepEqual(shown.local.map(n=>n.querySelector('.room-turn-text').textContent),[question,answer]);}finally{await h.close();}
});
test('canonical voice handoff stays latched across later local chunks, redaction and paging',async()=>{
 const h=await fixture();try{await h.start();await h.commit();const socket=beginReply(h);assertPair(await load(h,rows()),0,2);socket.incoming({type:'response',event:{interactionTraceId:trace,payload:{type:'textDelta',text:' PRIVATE_LATE_LOCAL_ONLY'}}});assertPair(await load(h,rows().map(r=>({...r,content:{state:'redacted'}}))),0,2);assert.ok(h.f.doc.getElementById('room-turns').children.every(n=>n.querySelector('.room-turn-text').textContent===''));assertPair(await load(h,[]),0,0);socket.incoming({type:'response',event:{interactionTraceId:trace,payload:{type:'textDelta',text:' PRIVATE_RESURRECTION'}}});await settle();assertPair(visible(h.f),0,0);assert.ok(h.f.doc.getElementById('room-turns').children.every(n=>n.querySelector('.room-turn-text').textContent===''));}finally{await h.close();}
});
test('existing Saving off keeps live voice text without fabricated retained copies or consent writes',async()=>{
 const h=await fixture({retentionEnabled:false});try{await h.start();await h.commit();beginReply(h);assertPair(await load(h,rows().map(r=>({...r,content:{state:'unavailable'}}))),2,0);assert.match(h.f.room.timelineAnchor.querySelector('[data-history="timeline-status"]').textContent,/not saved/);assert.equal(h.f.calls.some(c=>c.path==='/api/runtime/v1/conversation-retention'&&c.options?.method==='POST'),false);}finally{await h.close();}
});
test('qualified barge-in keeps capture and hands off the old partial and next reply by separate canonical IDs',async()=>{
 const h=await fixture();try{await h.start();await h.commit();const socket=beginReply(h);await h.commit(2);assert.ok(socket.sent.some(m=>m.type==='interrupt'&&m.interactionTraceId===trace));socket.incoming({type:'response',event:{interactionTraceId:trace,payload:{type:'terminal',state:'interrupted'}}});const next=id(100),nextQuestion='Controlled next recognized turn',nextAnswer='Controlled next generated reply';beginReply(h,next,nextQuestion,nextAnswer);const prior=rows().map((r,i)=>i?{...r,state:'interrupted'}:r),current=rows(next).map((r,i)=>({...r,entryId:id(101+i),order:3+i,content:{state:'retained',text:i?nextAnswer:nextQuestion}}));assertPair(await load(h,[...prior,...current]),0,4);socket.incoming({type:'response',event:{interactionTraceId:trace,payload:{type:'textDelta',text:' PRIVATE_OLD_BARGE_REPLY'}}});await settle();assertPair(visible(h.f),0,4);assert.equal(h.ports.permissionCalls,1);assert.equal(h.ports.trackStops,0);}finally{await h.close();}
});
for(const change of ['Lock','profile','authentication','session','context','endpoint','conversation'])test('late old voice cannot change the display after '+change+' retirement',async()=>{
 const h=await fixture();try{await h.start();await h.commit();const socket=beginReply(h);
  if(change==='Lock'){h.f.doc.documentElement.dataset.audienceProtected='true';h.f.event('lifestream-audience',{cause:'manualLock',privateAllowed:false,sourcePrivateAllowed:false});}
  if(change==='profile'){h.f.changeProfile();h.f.event('lifestream-assistant');}
  if(change==='authentication'){h.f.win.lifestreamAuth={...h.f.win.lifestreamAuth};h.f.event('lifestream-auth');}
  if(change==='session'){h.f.win.lifestreamAuth.session={...h.f.win.lifestreamAuth.session};h.f.event('lifestream-auth');}
  if(change==='context'){h.f.win.lifestreamUserContext={...h.f.win.lifestreamUserContext};h.f.event('lifestream-user-context');}
  if(change==='endpoint'){h.f.changeEndpoint();h.f.event('lifestream-session-context');}
  if(change==='conversation')await h.f.select(9);
  await settle();const before=h.f.doc.getElementById('room-turns').children.map(n=>n.querySelector('.room-turn-text').textContent);
  socket.incoming({type:'response',event:{interactionTraceId:trace,payload:{type:'textDelta',text:' PRIVATE_LATE_OTHER_OWNER'}}});socket.incoming({type:'response',event:{interactionTraceId:trace,payload:{type:'terminal',state:'completed'}}});await settle();assert.deepEqual(h.f.doc.getElementById('room-turns').children.map(n=>n.querySelector('.room-turn-text').textContent),before);assert.equal(h.ports.permissionCalls,1);assert.equal(h.ports.trackStops,1);
 }finally{await h.close();}
});

test('matching in-progress canonical voice reply does not duplicate its live partial',async()=>{
 const h=await fixture();try{
  await h.start();await h.commit();const socket=beginReply(h);
  const canonical=rows();canonical[1]={...canonical[1],state:'generating'};
  const shown=await load(h,canonical);
  assert.equal(h.f.shell.history.snapshot().entries.length,2);
  assert.equal(shown.local.length,1,'Live assistant fallback stays while canonical generation is incomplete');
  assert.equal(shown.local.length+shown.canonical.length,2,'Same actual user/assistant turn should have only two visible messages');
  socket.incoming({type:'response',event:{interactionTraceId:trace,payload:{type:'textDelta',text:' Continued live partial'}}});await settle();
  const updated=visible(h.f);assert.equal(updated.local.length,1);assert.equal(updated.canonical.length,1);
  assert.equal(updated.local[0].querySelector('.room-turn-text').textContent,answer+' Continued live partial');
  const terminal=rows();terminal[1].content.text=answer+' Continued live partial';
  const final=await load(h,terminal);assert.equal(final.local.length,0);assert.equal(final.canonical.length,2);
 }finally{await h.close();}
});
test('matching unavailable nonterminal reply keeps the live fallback without a second placeholder',async()=>{
 const h=await fixture();try{
  await h.start();await h.commit();beginReply(h);
  const canonical=rows();canonical[1]={...canonical[1],state:'generating',content:{state:'unavailable'}};
  const shown=await load(h,canonical);assert.equal(shown.local.length,1);assert.equal(shown.canonical.length,1);
 }finally{await h.close();}
});
for(const speaker of ['human','assistant'])test('one-sided canonical receipt retires only the matching '+speaker+' local row',async()=>{
 const h=await fixture();try{
  await h.start();await h.commit();beginReply(h);
  const shown=await load(h,rows().filter(r=>r.speaker===speaker));
  assert.equal(shown.local.length,1);assert.equal(shown.canonical.length,1);
  assert.equal(shown.local[0].querySelector('.room-turn-text').textContent,speaker==='human'?answer:question);
 }finally{await h.close();}
});
for(const state of ['submitted','accepted','generating'])test('older '+state+' canonical fragment cannot replace or duplicate the newer live voice text',async()=>{
 const h=await fixture();try{await h.start();await h.commit();const socket=beginReply(h),canonical=rows();canonical[1]={...canonical[1],state,content:{state:'retained',text:'Controlled older saved fragment'}};
  assertPair(await load(h,canonical),1,1);const saved=h.f.shell.history.snapshot().entries[1];assert.equal(saved.state,state);assert.equal(saved.content.text,'Controlled older saved fragment');
  socket.incoming({type:'response',event:{interactionTraceId:trace,payload:{type:'textDelta',text:' Continued live partial'}}});await settle();assertPair(visible(h.f),1,1);assert.equal(visible(h.f).local[0].querySelector('.room-turn-text').textContent,answer+' Continued live partial');
  assertPair(await load(h,[]),1,0,'Paging the partial away must not retire the newer live text');const terminal=rows();terminal[1].content.text=answer+' Continued live partial';assertPair(await load(h,terminal),0,2);
 }finally{await h.close();}
});
for(const mismatch of ['turn','actor','modality','redaction'])test('in-progress canonical '+mismatch+' mismatch stays visible and cannot claim the local voice row',async()=>{
 const h=await fixture();try{await h.start();await h.commit();beginReply(h);const canonical=rows();canonical[1]={...canonical[1],state:'generating'};if(mismatch==='turn')canonical[1].turnId=id(99);if(mismatch==='actor')canonical[1].actorId=id(77);if(mismatch==='modality')canonical[1].modality='text';if(mismatch==='redaction')canonical[1].content={state:'redacted'};assertPair(await load(h,canonical),1,2);assert.equal(visible(h.f).local[0].querySelector('.room-turn-text').textContent,answer);}finally{await h.close();}
});
test('a one-sided generating receipt preserves both local messages without rendering a third row',async()=>{
 const h=await fixture();try{await h.start();await h.commit();beginReply(h);const canonical=rows().filter(r=>r.speaker==='assistant').map(r=>({...r,state:'generating'}));assertPair(await load(h,canonical),2,0);}finally{await h.close();}
});
test('suppressing an exact canonical partial preserves an unrelated assistant row and its speaker header',async()=>{
 const h=await fixture();try{await h.start();await h.commit();beginReply(h);const canonical=rows();canonical[1]={...canonical[1],state:'generating'};const unrelated={...rows(id(99))[1],entryId:id(93),order:3,content:{state:'retained',text:'Controlled unrelated canonical reply'}};const shown=await load(h,[...canonical,unrelated]);assertPair(shown,1,2);const node=shown.canonical.find(n=>n.dataset.entryId===id(93));assert.ok(node);const content=node.querySelector('.room-turn-text');assert.ok(content);assert.equal(content.textContent||content.children.map(child=>child.textContent).join(''),unrelated.content.text);assert.equal(node.querySelector('strong').hidden,false);}finally{await h.close();}
});
test('Lock between canonical render and queued partial projection cancels the old display work',async()=>{
 const h=await fixture();let remove;try{await h.start();await h.commit();beginReply(h);let locked=false;remove=h.f.shell.history.subscribe(state=>{if(!locked&&state.entries.some(r=>r.state==='generating')){locked=true;h.f.doc.documentElement.dataset.audienceProtected='true';h.f.event('lifestream-audience',{cause:'manualLock',privateAllowed:false,sourcePrivateAllowed:false});}});const canonical=rows();canonical[1]={...canonical[1],state:'generating'};try{await load(h,canonical);}catch(error){assert.equal(error.stale,true);}await settle();assert.equal(locked,true);assertPair(visible(h.f),0,0);assert.equal(h.ports.trackStops,1);assert.equal(h.ports.permissionCalls,1);}finally{remove?.();await h.close();}
});

test('a failed recognition keeps the next spoken turn connected and streaming',async()=>{
 const h=await fixture();
 try {
  await h.start();await h.commit();
  const socket=h.ports.sockets[0];
  socket.incoming({type:'turnStarted',interactionTraceId:trace});
  socket.incoming({type:'response',event:{interactionTraceId:trace,payload:{type:'terminal',state:'failed',error:{message:'No speech recognized'}}}});
  assert.equal(h.ports.trackStops,0);
  await h.commit(2);beginReply(h,id(109),'Next question','Next reply');
  const assistant=visible(h.f).local.at(-1);
  assert.equal(assistant.querySelector('.room-message-bubble').querySelector('.room-turn-text').textContent,'Next reply');
  assert.deepEqual(visible(h.f).local.map(row=>row.querySelector('.room-turn-text').textContent),['Next question','Next reply']);
  socket.incoming({type:'audio',interactionTraceId:id(109),chunk:{segmentId:'next-segment',frame:{sequence:0,sampleOffset:0,sampleCount:480,format:{encoding:'pcm_s16le',sampleRateHz:48000,channels:1},dataBase64:Buffer.alloc(960).toString('base64')}}});
  assert.equal(h.ports.sources.length,1);
  assert.equal(socket.readyState,1);
 } finally {await h.close();}
});

test('fast speech synthesis queues a full reply while live text and microphone stay available',async()=>{
 const h=await fixture();
 try {
  await h.start();await h.commit();
  const socket=beginReply(h),dataBase64=Buffer.alloc(9600).toString('base64');
  for(let sequence=0;sequence<60;sequence++){
   socket.incoming({type:'audio',interactionTraceId:trace,chunk:{segmentId:'burst',frame:{
    sequence,sampleOffset:sequence*4800,sampleCount:4800,format:{encoding:'pcm_s16le',sampleRateHz:48000,channels:1},dataBase64
   }}});
  }
  const scheduled=h.ports.sources.length;
  assert.ok(scheduled>0&&scheduled<60);
  assert.deepEqual(visible(h.f).local.map(row=>row.querySelector('.room-turn-text').textContent),[question,answer]);
  socket.incoming({type:'response',event:{interactionTraceId:trace,payload:{type:'terminal',state:'completed'}}});
  for(let i=0;i<60;i++){
   for(const audio of h.ports.contexts)audio.currentTime+=.1;
   h.ports.sources[i].dispatchEvent(new Event('ended'));
  }
  assert.equal(h.ports.sources.length,60);
  assert.equal(h.ports.trackStops,0);
  assert.ok(socket.sent.some(m=>m.type==='playbackSettled'&&m.outcome==='completed'&&m.receivedSamples===288000));
 }finally{await h.close();}
});

test('Voice Debug accepts only the active private voice turn and never fills from display deltas',async()=>{
 const received=[];
 const h=await fixture({voiceDebug:{begin:source=>(segment,input)=>received.push({source,segment,input}),clear(){}}});
 try{
  await h.start();await h.commit();const socket=beginReply(h);
  const input={text:'Speech only',delivery:{pace:0.4,energy:0.6,deliveryMode:'neutral',urgency:'normal'}};
  const incoming=interactionTraceId=>socket.incoming({type:'voiceDebug',interactionTraceId,segmentId:'part-1',input});
  incoming(id(60));assert.deepEqual(received,[]);
  incoming(trace);assert.deepEqual(received,[{source:'Voice reply',segment:'part-1',input}]);
  h.f.doc.documentElement.dataset.audienceProtected='true';
  incoming(trace);assert.equal(received.length,1);
 }finally{await h.close();}
});
