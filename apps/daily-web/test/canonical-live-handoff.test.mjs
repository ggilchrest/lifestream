import test from 'node:test';
import assert from 'node:assert/strict';
import {scene,settle,id} from './fixtures/daily-owners.mjs';

const input='Repeated synthetic question',answer='Repeated synthetic answer';
const localRows=f=>f.anchor.querySelector('#room-turns').children;
const visibleLocal=f=>localRows(f).filter(node=>!node.hidden);
const localText=node=>node.querySelector('.room-turn-text').textContent;
const canonicalRows=f=>f.room.timelineAnchor.querySelector('[data-history="entries"]').children;
const renderedTexts=f=>[...canonicalRows(f).filter(node=>!node.hidden).map(localText),...visibleLocal(f).map(localText)];
const row=(turnId,speaker,n,content={state:'retained',text:speaker==='human'?input:answer},extra={})=>({conversationId:id(5),effectiveUserId:id(1),actorId:id(1),createdAt:'2026-10-15T00:00:00Z',entryId:id(n),turnId,order:n,speaker,modality:'text',state:'completed',revision:1,content,...extra});
const pair=(turnId,n=50)=>[row(turnId,'human',n),row(turnId,'assistant',n+1)];
async function fixture(){
 const f=await scene({retentionEnabled:true});let entries=[],nextTurn=30,mode='completed',stream,finishStream;
 const wrap=result=>({handled:true,value:{producerPin:f.pins['conversation-history'],result:{schemaVersion:'1.0.0',...result},limitations:[]}});
 const event=(kind,value)=>`event: ${kind}\ndata: ${JSON.stringify(value)}\n\n`;
 let pageHook=null;
 f.setRequestHook((path,options)=>{
  if(path==='/api/runtime/v1/conversations'){
   const request=JSON.parse(options.body).request;
   if(request.operation==='page'){if(pageHook)return pageHook(request);return wrap({conversationId:id(5),contextGeneration:1,eventSequence:1,entries:structuredClone(entries),nextCursor:null,previousCursor:null});}
  }
  if(path==='/api/runtime/v1/messages'){
   const turnId=id(nextTurn++),encoder=new TextEncoder();
   const start=event('interaction.started',{interactionId:turnId,assistantId:id(4),sessionId:id(2)})+event('message.delta',{text:answer});
   stream=new ReadableStream({start(controller){controller.enqueue(encoder.encode(start));finishStream=()=>{finishStream=null;controller.enqueue(encoder.encode(event(mode==='failed'?'interaction.error':'interaction.completed',mode==='failed'?{message:'Synthetic failed interaction'}:{})));controller.close();};if(mode!=='streaming')finishStream();}});
   return {handled:true,value:new Response(stream,{status:200,headers:{'content-type':'text/event-stream'}})};
  }
  return null;
 });
 const submit=async()=>{const text=f.anchor.querySelector('#room-message');text.value=input;await f.anchor.querySelector('#room-message-form').onsubmit({preventDefault(){}});await settle();};
 return {...f,submit,setEntries:value=>{entries=value;},setMode:value=>{mode=value;},finish:()=>finishStream?.(),setPageHook:value=>{pageHook=value;},wrap,page:()=>f.shell.history.loadTimeline()};
}

test('the first completed message replaces a cached empty page without clicking Latest messages',async()=>{
 const f=await fixture();try{
  await f.page();await settle();
  assert.equal(canonicalRows(f).length,0);
  f.setEntries(pair(id(30)));
  await f.submit();
  assert.equal(canonicalRows(f).length,2);
  assert.equal(visibleLocal(f).length,0);
  assert.deepEqual(renderedTexts(f),[input,answer]);
  assert.equal(f.room.timelineAnchor.querySelectorAll('[data-history-erase-entry]').length,2);
 }finally{await f.close();}
});

test('a populated chat follows replies into saved history without a jump prompt',async()=>{
 const f=await fixture();try{
  f.setEntries(pair(id(29)));await f.page();await settle();
  f.setEntries([...pair(id(29)),...pair(id(30),52)]);
  await f.submit();
  assert.equal(canonicalRows(f).length,4);
  assert.equal(visibleLocal(f).length,0);
  assert.equal(f.anchor.querySelector('[data-history="latest"]').hidden,true);
 }finally{await f.close();}
});

for(const method of ['jump','scroll'])test('reading back preserves the current page until returning to the latest reply by '+method,async()=>{
 const f=await fixture();try{
  const pane=f.anchor.querySelector('.room-scroll-body'),latest=f.anchor.querySelector('[data-history="latest"]');
  pane.scrollHeight=1500;
  f.setEntries(pair(id(29)));await f.page();await settle();
  assert.equal(pane.scrollTop,1000);
  pane.scrollTop=100;pane.dispatchEvent(new Event('scroll'));
  assert.equal(latest.hidden,true,'latest bubble still in view');
  pane.getBoundingClientRect=()=>({top:-520,bottom:-20});
  pane.scrollTop=50;pane.dispatchEvent(new Event('scroll'));
  assert.equal(latest.hidden,false);
  f.setEntries([...pair(id(29)),...pair(id(30),52)]);
  await f.submit();
  assert.equal(pane.scrollTop,50);
  assert.equal(canonicalRows(f).length,2);
  assert.deepEqual(visibleLocal(f).map(localText),[input,answer]);
  assert.equal(latest.hidden,false);
  if(method==='jump')await latest.onclick({preventDefault(){}});
  else{pane.scrollTop=1000;pane.dispatchEvent(new Event('scroll'));}
  await settle();
  assert.equal(canonicalRows(f).length,4);
  assert.equal(visibleLocal(f).length,0);
  assert.equal(pane.scrollTop,1000);
  assert.equal(latest.hidden,true);
 }finally{await f.close();}
});

test('a newer-page cursor alone never displays a jump prompt, and loading hides it',async()=>{
 const f=await fixture();try{
  const pane=f.anchor.querySelector('.room-scroll-body'),latest=f.anchor.querySelector('[data-history="latest"]');
  const page=previousCursor=>f.wrap({conversationId:id(5),contextGeneration:1,eventSequence:1,entries:pair(id(29)),nextCursor:null,previousCursor});
  pane.scrollHeight=1500;
  f.setPageHook(()=>page('newer'));await f.page();await settle();
  assert.equal(latest.hidden,true);
  pane.scrollTop=10;pane.dispatchEvent(new Event('scroll'));
  assert.equal(latest.hidden,false);
  let finish;
  f.setPageHook(()=>new Promise(resolve=>{finish=resolve;}));
  const jump=latest.onclick({preventDefault(){}});await settle();
  assert.equal(latest.hidden,true);
  finish(page(null));await jump;await settle();
  assert.equal(latest.hidden,true);
  assert.equal(pane.scrollTop,1000);
 }finally{await f.close();}
});

test('a mix of retained and unavailable entries needs no timeline banner',async()=>{
 const f=await fixture();try{
  const rows=pair(id(29));rows[0].content={state:'unavailable'};
  f.setEntries(rows);await f.page();await settle();
  assert.equal(canonicalRows(f).length,2);
  assert.equal(f.room.timelineAnchor.querySelector('[data-history="timeline-status"]').textContent,'');
 }finally{await f.close();}
});

test('completed live human and Assistant hand off once to exact retained canonical rows with saved-text controls',async()=>{
 const f=await fixture();try{
  await f.submit();assert.deepEqual(visibleLocal(f).map(localText),[input,answer]);
  f.setEntries(pair(id(30)));await f.page();await settle();
  assert.deepEqual(renderedTexts(f),[input,answer]);assert.equal(visibleLocal(f).length,0);assert.equal(canonicalRows(f).length,2);
  assert.equal(f.room.timelineAnchor.querySelectorAll('[data-history-erase-entry]').length,2,'Canonical deletion controls remain the displayed owner');
  assert(localRows(f).every(node=>node.hidden&&localText(node)===''),'Handed-off local nodes must wipe borrowed text');
 }finally{await f.close();}
});

test('identical text in distinct interactions hands off by turn identity, never by content equality',async()=>{
 const f=await fixture();try{
  await f.submit();await f.submit();assert.equal(visibleLocal(f).length,4);
  f.setEntries(pair(id(30)));await f.page();await settle();assert.equal(visibleLocal(f).length,2);assert.deepEqual(renderedTexts(f),[input,answer,input,answer]);
  f.setEntries([...pair(id(30)),...pair(id(31),52)]);await f.page();await settle();assert.equal(visibleLocal(f).length,0);assert.deepEqual(renderedTexts(f),[input,answer,input,answer]);
 }finally{await f.close();}
});

test('canonical redaction and later empty pages cannot resurrect handed-off volatile text',async()=>{
 const f=await fixture();try{
  await f.submit();const original=pair(id(30));f.setEntries(original);await f.page();await settle();assert.equal(visibleLocal(f).length,0);
  f.setEntries(original.map(entry=>({...entry,revision:2,content:{state:'redacted'}})));await f.page();await settle();assert.equal(visibleLocal(f).length,0);assert(!renderedTexts(f).includes(input));assert(!renderedTexts(f).includes(answer));
  f.setEntries([]);await f.page();await settle();assert.equal(visibleLocal(f).length,0);assert(localRows(f).every(node=>localText(node)===''));
 }finally{await f.close();}
});

test('unavailable canonical content keeps current local-only display rather than claiming a saved handoff',async()=>{
 const f=await fixture();try{
  await f.submit();f.setEntries(pair(id(30)).map(entry=>({...entry,content:{state:'unavailable'}})));await f.page();await settle();assert.deepEqual(visibleLocal(f).map(localText),[input,answer]);assert.equal(canonicalRows(f).length,0,'Unavailable duplicates stay omitted while original live text is displayed');
 }finally{await f.close();}
});

test('one canonical speaker hands off only its counterpart, leaving the other local speaker visible',async()=>{
 const f=await fixture();try{
  await f.submit();f.setEntries([row(id(30),'assistant',51)]);await f.page();await settle();assert.deepEqual(visibleLocal(f).map(localText),[input]);assert.deepEqual(renderedTexts(f),[answer,input]);
 }finally{await f.close();}
});

test('cross-conversation page is rejected and cannot hide current local text',async()=>{
 const f=await fixture();try{
  await f.submit();f.setEntries(pair(id(30)).map(entry=>({...entry,conversationId:id(99)})));await assert.rejects(f.page(),/Invalid or foreign timeline entry/);assert.deepEqual(visibleLocal(f).map(localText),[input,answer]);
 }finally{await f.close();}
});

test('active streams keep local display and settled failures yield to exact retained terminal history',async()=>{
 for(const mode of ['streaming','failed']){
  const f=await fixture();let submitted;try{
   f.setMode(mode);if(mode==='streaming'){submitted=f.submit();await settle();assert.equal(visibleLocal(f).length,2);}else await f.submit();
   f.setEntries(pair(id(30)));await f.page();await settle();if(mode==='streaming')assert.deepEqual(visibleLocal(f).map(localText),[input,answer],'An active stream keeps its original display');else{assert.equal(visibleLocal(f).length,0);assert.deepEqual(renderedTexts(f),[input,answer],'Settled failed transport yields to its exact saved terminal rows');}
   if(mode==='streaming'){f.finish();await submitted;await settle();await f.page();await settle();assert.equal(visibleLocal(f).length,0,'Successful terminal permits later source-owned handoff');}
  }finally{if(submitted){f.finish();await submitted.catch(()=>{});}await f.close();}
 }
});

test('a page completing after current owner protection cannot hand off old-scope local nodes',async()=>{
 const f=await fixture();let release;try{
  await f.submit();f.setPageHook(()=>new Promise(resolve=>{release=()=>resolve(f.wrap({conversationId:id(5),contextGeneration:1,eventSequence:1,entries:pair(id(30)),nextCursor:null,previousCursor:null}));}));
  const pending=f.page().catch(error=>error);await settle();assert.equal(typeof release,'function');f.protectContext();release();assert.equal((await pending).stale,true);assert.deepEqual(visibleLocal(f).map(localText),[input,answer]);
 }finally{release?.();await f.close();}
});

test('replacing the public snapshot method cannot impersonate canonical retained provenance',async()=>{
 const f=await fixture(),h=f.shell.history,original=h.snapshot;try{
  await f.submit();h.snapshot=()=>({...original(),entries:pair(id(30))});h.restoreDisplay();await settle();assert.deepEqual(visibleLocal(f).map(localText),[input,answer]);
 }finally{h.snapshot=original;await f.close();}
});


for(const afterAppend of [false,true])test(`adjacent visible local speakers regroup when canonical handoff occurs ${afterAppend?'after':'before'} the next send`,async()=>{
 const f=await fixture();try{
  await f.submit();if(afterAppend)await f.submit();
  f.setEntries([row(id(30),'assistant',51)]);await f.page();await settle();
  assert.equal(localRows(f)[1].hidden,true);assert.equal(localText(localRows(f)[1]),'','Retired borrowed text stays wiped');
  if(!afterAppend)await f.submit();
  const visible=visibleLocal(f);
  assert.deepEqual(visible.map(localText),[input,input,answer]);
  assert.deepEqual(visible.map(node=>node.classList.contains('speaker-grouped')),[false,true,false]);
  assert.deepEqual(visible.map(node=>node.querySelector('strong').hidden),[false,true,false]);
  assert.deepEqual(visible.map(node=>node.querySelector('time').hidden),[true,false,false]);
  f.setEntries([]);await f.page();await settle();
  assert.equal(localRows(f)[1].hidden,true);assert.equal(localText(localRows(f)[1]),'','Empty canonical page never resurrects retired text');
  assert.deepEqual(visibleLocal(f).map(node=>node.classList.contains('speaker-grouped')),[false,true,false]);
  f.setEntries([row(id(30),'human',50)]);await f.page();await settle();
  assert.deepEqual(visibleLocal(f).map(localText),[input,answer]);
  assert.deepEqual(visibleLocal(f).map(node=>node.classList.contains('speaker-grouped')),[false,false],'First remaining speaker starts a new group');
  assert.deepEqual(visibleLocal(f).map(node=>node.querySelector('strong').hidden),[false,false]);
  assert.deepEqual(visibleLocal(f).map(node=>node.querySelector('time').hidden),[false,false]);
 }finally{await f.close();}
});
