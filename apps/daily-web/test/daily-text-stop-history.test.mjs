import test from 'node:test';
import assert from 'node:assert/strict';
import {scene,settle,id} from './fixtures/bootstrap-context-draft-owner-join.mjs';

const question='Controlled stopped text question',answer='Controlled emitted partial reply',trace=id(90);
const event=(type,data)=>`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
const rows=(state='interrupted',turnId=trace)=>['human','assistant'].map((speaker,n)=>({
 conversationId:id(5),effectiveUserId:id(1),actorId:id(1),createdAt:'2026-10-20T01:00:00Z',
 entryId:id(91+n),turnId,order:n+1,speaker,modality:'text',state:n?state:'completed',
 revision:1,content:{state:'retained',text:n?answer:question}
}));
const localNodes=f=>f.doc.getElementById('room-turns').children;
const text=node=>node.querySelector('.room-turn-text').textContent;
const visible=f=>{
 const local=f.doc.getElementById('room-turns'),canonical=f.room.timelineAnchor.querySelector('[data-history="entries"]');
 return {local:local.children.filter(n=>!n.hidden&&!local.hidden),canonical:canonical.children.filter(n=>!n.hidden&&!canonical.hidden)};
};
async function fixture({ignoreAbort=false,partial=true}={}){
 const f=await scene({retentionEnabled:true});let saved=[],stream,closed=false,aborts=0;
 const emit=(type,data)=>stream.enqueue(new TextEncoder().encode(event(type,data)));
 f.setRequestHook((path,options)=>{
  if(path==='/api/runtime/v1/messages'){
   const body=new ReadableStream({start(controller){
    stream=controller;emit('interaction.started',{interactionId:trace,assistantId:id(4),sessionId:id(2)});
    if(partial)emit('message.delta',{text:answer});
    options.signal.addEventListener('abort',()=>{
     aborts++;if(!ignoreAbort&&!closed){closed=true;controller.error(Error('Controlled explicit transport abort'));}
    },{once:true});
   }});
   return {handled:true,value:new Response(body,{status:200,headers:{'content-type':'text/event-stream'}})};
  }
  if(path==='/api/runtime/v1/conversations'&&JSON.parse(options.body).request.operation==='page'){
   const conversationId=JSON.parse(options.body).request.payload.conversationId;
   return {handled:true,value:{producerPin:f.pins['conversation-history'],result:{schemaVersion:'1.0.0',
    conversationId,contextGeneration:f.originalUC.read().context.generation,eventSequence:1,
    entries:saved.filter(r=>r.conversationId===conversationId),nextCursor:null,previousCursor:null},limitations:[]}};
  }
  return null;
 });
 return {f,aborts:()=>aborts,posts:()=>f.calls.filter(c=>c.path==='/api/runtime/v1/messages'),
  submit(){const input=f.doc.getElementById('room-message');input.value=question;input.oninput();return f.doc.getElementById('room-message-form').onsubmit({preventDefault(){}});},
  async stop(){await f.doc.getElementById('room-stop').onclick({preventDefault(){}});await settle();},
  finish(){if(stream&&!closed){emit('interaction.completed',{});closed=true;stream.close();}},
  emit,
  async load(value){saved=value;await f.shell.history.loadTimeline();await settle();return visible(f);},
  async close(){if(stream&&!closed){closed=true;stream.error(Error('Controlled cleanup'));}await settle();await f.close();}
 };
}
async function stopped(h){const pending=h.submit();await settle();await h.stop();await pending;}

for(const state of ['interrupted','failed','completed'])test(`explicit text Stop hands off only to its exact saved ${state} pair`,async t=>{
 const h=await fixture();try{
  await stopped(h);const shown=await h.load(rows(state));
  t.diagnostic(JSON.stringify({visibleLocal:shown.local.length,visibleCanonical:shown.canonical.length,
   canonicalOwnerEntries:h.f.shell.history.snapshot().entries.length,messagePosts:h.posts().length,transportAborts:h.aborts()}));
  assert.equal(shown.local.length,0);assert.equal(shown.canonical.length,2);
  assert.equal(h.f.shell.history.snapshot().entries[1].state,state,'Display handoff cannot rewrite canonical lifecycle');
  assert(localNodes(h.f).every(n=>n.hidden&&text(n)===''),'Retired copies must wipe borrowed text');
  assert.equal(h.posts().length,1);assert.equal(h.aborts(),1);assert.equal(h.f.doc.getElementById('room-message').value,'');
  assert.equal(h.f.room.timelineAnchor.querySelectorAll('[data-history-erase-entry]').length,2);
 }finally{await h.close();}
});

test('no canonical receipt after Stop preserves observed local fallback without resending',async()=>{
 const h=await fixture();try{
  await stopped(h);const shown=await h.load([]);
  assert.deepEqual(shown.local.map(text),[question,answer]);assert.equal(shown.canonical.length,0);assert.equal(h.posts().length,1);
 }finally{await h.close();}
});

test('ordinary successful text completion retains its existing exact canonical handoff',async()=>{
 const h=await fixture();let pending;try{
  pending=h.submit();await settle();h.finish();await pending;const shown=await h.load(rows('completed'));
  assert.equal(shown.local.length,0);assert.equal(shown.canonical.length,2);assert.equal(h.posts().length,1);assert.equal(h.aborts(),0);
 }finally{await h.close();if(pending)await pending;}
});

for(const speaker of ['human','assistant'])test(`one saved ${speaker} row retires only its stopped local counterpart`,async()=>{
 const h=await fixture();try{
  await stopped(h);const shown=await h.load(rows().filter(r=>r.speaker===speaker));
  assert.deepEqual(shown.local.map(text),[speaker==='human'?answer:question]);assert.equal(shown.canonical.length,1);
 }finally{await h.close();}
});

for(const variant of ['other-turn','voice','other-actor','other-effective-user'])test(`a ${variant} receipt cannot retire stopped text`,async()=>{
 const h=await fixture();try{
  await stopped(h);
  const saved=rows().map(r=>({...r,...({'other-turn':{turnId:id(95)},voice:{modality:'voice'},
   'other-actor':{actorId:id(95)},'other-effective-user':{effectiveUserId:id(95)}}[variant])}));
  if(variant==='other-effective-user')await assert.rejects(h.load(saved),/Invalid or foreign timeline entry/);
  else await h.load(saved);
  assert.deepEqual(visible(h.f).local.map(text),[question,answer]);assert.equal(h.posts().length,1);
 }finally{await h.close();}
});

for(const state of ['submitted','accepted','generating'])test(`a retained ${state} Assistant row cannot retire its stopped text copy`,async()=>{
 const h=await fixture();try{
  await stopped(h);const shown=await h.load(rows(state));assert.deepEqual(shown.local.map(text),[answer]);
 }finally{await h.close();}
});

for(const content of ['unavailable','redacted'])test(`${content} content cannot claim a stopped text handoff`,async()=>{
 const h=await fixture();try{
  await stopped(h);await h.load(rows().map(r=>({...r,content:{state:content}})));
  assert.deepEqual(visible(h.f).local.map(text),[question,answer]);
 }finally{await h.close();}
});

test('redaction, empty pages and repeated Stop cannot resurrect retired stopped text',async()=>{
 const h=await fixture();try{
  await stopped(h);await h.load(rows());await h.stop();
  await h.load(rows().map(r=>({...r,revision:2,content:{state:'redacted'}})));await h.load([]);
  assert.equal(visible(h.f).local.length,0);assert(localNodes(h.f).every(n=>n.hidden&&text(n)===''));assert.equal(h.posts().length,1);
 }finally{await h.close();}
});

test('a newer unsent draft survives Stop and History handoff without replaying the stopped send',async()=>{
 const h=await fixture();let pending;try{
  pending=h.submit();await settle();const input=h.f.doc.getElementById('room-message');input.value='New unsent draft';input.oninput();
  await h.stop();await pending;await h.load(rows());
  assert.equal(input.value,'New unsent draft');assert.equal(h.posts().length,1);assert.equal(h.aborts(),1);
 }finally{await h.close();if(pending)await pending;}
});

test('late stream chunks after Stop cannot repopulate handed-off text or complete the old request',async()=>{
 const h=await fixture({ignoreAbort:true});let pending;try{
  pending=h.submit();await settle();await h.stop();await h.load(rows());
  h.emit('message.delta',{text:' Unwanted late chunk'});h.finish();await pending;await settle();
  assert.equal(visible(h.f).local.length,0);assert(localNodes(h.f).every(n=>n.hidden&&text(n)===''));
  assert.equal(h.posts().length,1);assert.equal(h.aborts(),1);
 }finally{await h.close();if(pending)await pending;}
});

test('replacing the public History snapshot cannot fabricate a stopped text receipt',async()=>{
 const h=await fixture(),history=h.f.shell.history,original=history.snapshot;try{
  await stopped(h);history.snapshot=()=>({...original(),entries:rows()});history.restoreDisplay();await settle();
  assert.deepEqual(visible(h.f).local.map(text),[question,answer]);
 }finally{history.snapshot=original;await h.close();}
});

test('owner protection blocks saved stopped-text handoff',async()=>{
 const h=await fixture();try{
  await stopped(h);const original=[...localNodes(h.f)];h.f.protectContext();await assert.rejects(h.load(rows()),error=>error.stale===true);
  assert(original.every(n=>!n.hidden));assert.deepEqual(original.map(text),[question,answer]);
 }finally{await h.close();}
});

for(const change of ['profile','authentication'])test(`a changed ${change} owner cannot admit old text into the Stop handoff`,async t=>{
 t.mock.timers.enable({apis:['setInterval']});
 const h=await fixture();let pending;try{
  pending=h.submit();await settle();
  if(change==='profile')h.f.changeProfile();else h.f.win.lifestreamAuth={...h.f.win.lifestreamAuth};
  // Test the binding check before the independent 100 ms audience
  // watcher runs, and the actual protection after it observes the change.
  await h.stop();await pending;await h.load(rows());
  assert.deepEqual(visible(h.f).local.map(text),[question,answer]);assert.equal(h.posts().length,1);
  if(change==='authentication'){
   t.mock.timers.tick(100);await settle();
   assert.equal(h.f.doc.documentElement.dataset.audienceProtected,'true');
   await assert.rejects(h.load(rows()),error=>error.stale===true);
   assert.equal(h.posts().length,1);
  }
 }finally{await h.close();if(pending)await pending;}
});

test('an empty stopped turn keeps its status until the corresponding unavailable interruption arrives',async()=>{
 const h=await fixture({partial:false});
 try{
  await stopped(h);
  assert.equal(localNodes(h.f)[1].hidden,false);
  const entries=rows();entries[1].content={state:'unavailable'};
  const shown=await h.load(entries);
  assert.equal(shown.local.length,0);assert.equal(shown.canonical.length,2);
  assert.equal(shown.canonical[1].querySelector('.room-turn-state').textContent,'Interrupted');
  assert.equal(h.posts().length,1);assert.equal(h.aborts(),1);
 }finally{await h.close();}
});
