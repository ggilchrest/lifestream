import test from 'node:test';
import assert from 'node:assert/strict';
import {scene,settle,id} from './fixtures/bootstrap-context-draft-owner-join.mjs';

const question='Controlled one-send request',prefix='Controlled local prefix';
const finalAnswer='Controlled saved final response differs from local prefix',trace=id(90);
const interruptedAnswer='C'+'x'.repeat(640);
const event=(type,data)=>`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`;
const rows=(state='completed',turnId=trace,assistantText=finalAnswer)=>['human','assistant'].map((speaker,n)=>({
 conversationId:id(5),effectiveUserId:id(1),actorId:id(1),createdAt:'2026-10-20T01:00:00Z',
 entryId:id(91+n),turnId,order:n+1,speaker,modality:'text',state:n?state:'completed',
 revision:1,content:{state:'retained',text:n?assistantText:question}
}));
const localNodes=f=>f.doc.getElementById('room-turns').children;
const text=node=>node.querySelector('.room-turn-text').textContent;
// The fixture Element does not aggregate descendant textContent like a DOM
// element. The same semantic message container holds plain or Markdown text.
const messageText=node=>{const content=node.querySelector('.room-turn-text');assert.ok(content);return content.textContent||content.children.map(child=>child.textContent).join('');};
const visible=f=>{
 const local=f.doc.getElementById('room-turns'),canonical=f.room.timelineAnchor.querySelector('[data-history="entries"]');
 return {local:local.children.filter(n=>!n.hidden&&!local.hidden),canonical:canonical.children.filter(n=>!n.hidden&&!canonical.hidden)};
};
async function fixture({partial=true,partialText=prefix,start='valid'}={}){
 const f=await scene({retentionEnabled:true});let saved=[],stream,closed=false,aborts=0;
 const emit=(type,data)=>stream.enqueue(new TextEncoder().encode(event(type,data)));
 f.setRequestHook((path,options)=>{
  if(path==='/api/runtime/v1/messages'){
   const body=new ReadableStream({start(controller){
    stream=controller;
    if(start!=='missing')emit('interaction.started',{
     interactionId:start==='invalid-id'?'invalid':trace,assistantId:start==='foreign-assistant'?id(99):id(4),sessionId:id(2)
    });
    if(partial)emit('message.delta',{interactionId:trace,text:partialText});
    options.signal.addEventListener('abort',()=>{
     aborts++;if(!closed){closed=true;controller.error(Error('Controlled transport abort'));}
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
  pageCalls:()=>f.calls.filter(c=>c.path==='/api/runtime/v1/conversations'&&JSON.parse(c.options.body).request.operation==='page').length,
  submit(){const input=f.doc.getElementById('room-message');input.value=question;input.oninput();return f.doc.getElementById('room-message-form').onsubmit({preventDefault(){}});},
  async finish(mode='missing-completion'){
   if(!stream||closed)return;
   if(mode==='error')emit('interaction.error',{code:'controlled_error',message:'Controlled stream failure'});
   if(mode==='completed'||mode==='completed-then-read-error'){
    emit('interaction.completed',{interactionId:trace});await settle();
   }
   closed=true;
   if(mode==='read-error'||mode==='completed-then-read-error')stream.error(Error('Controlled reader interruption'));
   else stream.close();
  },
  async load(value){saved=value;await f.shell.history.loadTimeline();await settle();return visible(f);},
  async close(){if(stream&&!closed){closed=true;stream.error(Error('Controlled cleanup'));}await settle();await f.close();}
 };
}
async function settled(h,mode='missing-completion'){
 const pending=h.submit();await settle();await h.finish(mode);await pending;await settle();
}

for(const mode of ['missing-completion','read-error','error','completed-then-read-error'])test(`one no-Stop send with ${mode} yields to its exact saved terminal identity`,async t=>{
 const h=await fixture();try{
  await settled(h,mode);assert.deepEqual(visible(h.f).local.map(text),[question,prefix]);
  assert.equal(localNodes(h.f)[1].querySelector('.room-turn-state').textContent,'Failed');
  const shown=await h.load(rows());
  t.diagnostic(JSON.stringify({visibleLocal:shown.local.length,visibleCanonical:shown.canonical.length,
   messagePosts:h.posts().length,transportAborts:h.aborts(),savedTurnIds:h.f.shell.history.snapshot().entries.map(r=>r.turnId)}));
  assert.equal(shown.local.length,0);assert.deepEqual(shown.canonical.map(messageText),[question,finalAnswer]);
  assert(localNodes(h.f).every(n=>n.hidden&&text(n)===''),'Borrowed local text is wiped, never copied into saved history');
  assert.equal(localNodes(h.f)[1].querySelector('.room-turn-state').textContent,'Failed','Saved receipt must not relabel failed local transport as completed');
  assert.equal(h.f.shell.history.snapshot().entries[1].state,'completed');
  assert.equal(h.posts().length,1);assert.equal(h.aborts(),0);assert.equal(h.f.doc.getElementById('room-message').value,'');
  assert.equal(h.f.room.timelineAnchor.querySelectorAll('[data-history-erase-entry]').length,2);
 }finally{await h.close();}
});

for(const state of ['interrupted','failed'])test(`settled transport can yield to an exact saved ${state} partial without pretending completion`,async()=>{
 const h=await fixture();try{
  await settled(h);const shown=await h.load(rows(state));assert.equal(shown.local.length,0);
  assert.equal(shown.canonical.length,2);assert.equal(h.f.shell.history.snapshot().entries[1].state,state);
 }finally{await h.close();}
});

test('an already-published receipt is reconciled on stream settlement without another history read',async()=>{
 const h=await fixture();let pending;try{
  pending=h.submit();await settle();await h.load(rows());const reads=h.pageCalls();
  assert.deepEqual(visible(h.f).local.map(text),[question,prefix],'Active transport keeps the observed local display');
  await h.finish('read-error');await pending;await settle();
  assert.equal(visible(h.f).local.length,0);assert.equal(visible(h.f).canonical.length,2);
  assert.equal(h.pageCalls(),reads);assert.equal(h.posts().length,1);assert.equal(h.aborts(),0);
 }finally{await h.close();if(pending)await pending;}
});

for(const mode of ['missing-completion','error','read-error'])test(`${mode} without a receipt preserves observed local fallback and cannot replay or restore the sent draft`,async()=>{
 const h=await fixture();try{
  await settled(h,mode);await h.load([]);assert.deepEqual(visible(h.f).local.map(text),[question,prefix]);
  assert.equal(h.posts().length,1);assert.equal(h.aborts(),0);assert.equal(h.f.doc.getElementById('room-message').value,'');
 }finally{await h.close();}
});

for(const speaker of ['human','assistant'])test(`one saved ${speaker} row retires only the matching settled speaker`,async()=>{
 const h=await fixture();try{
  await settled(h);const shown=await h.load(rows().filter(r=>r.speaker===speaker));
  assert.deepEqual(shown.local.map(text),[speaker==='human'?prefix:question]);assert.equal(shown.canonical.length,1);
 }finally{await h.close();}
});

for(const variant of ['other-turn','voice','other-actor','other-effective-user'])test(`${variant} with identical text cannot impersonate a settled text receipt`,async()=>{
 const h=await fixture();try{
  await settled(h);const saved=rows().map(r=>({...r,content:{state:'retained',text:r.speaker==='human'?question:prefix},
   ...({'other-turn':{turnId:id(95)},voice:{modality:'voice'},'other-actor':{actorId:id(95)},'other-effective-user':{effectiveUserId:id(95)}}[variant])}));
  if(variant==='other-effective-user')await assert.rejects(h.load(saved),/Invalid or foreign timeline entry/);
  else await h.load(saved);
  assert.deepEqual(visible(h.f).local.map(text),[question,prefix]);
 }finally{await h.close();}
});

for(const state of ['submitted','accepted','generating'])test(`saved ${state} Assistant content keeps the settled observed Assistant fallback`,async()=>{
 const h=await fixture();try{
  await settled(h);const shown=await h.load(rows(state));assert.deepEqual(shown.local.map(text),[prefix]);
 }finally{await h.close();}
});

for(const content of ['unavailable','redacted'])test(`${content} canonical content cannot retire observed settled text`,async()=>{
 const h=await fixture();try{
  await settled(h);await h.load(rows().map(r=>({...r,content:{state:content}})));
  assert.deepEqual(visible(h.f).local.map(text),[question,prefix]);
 }finally{await h.close();}
});

for(const start of ['missing','invalid-id','foreign-assistant'])test(`${start} started metadata cannot bind settled text to a canonical turn`,async()=>{
 const h=await fixture({start});try{
  await settled(h);await h.load(rows());assert.deepEqual(visible(h.f).local.map(text),[question,prefix]);
 }finally{await h.close();}
});

test('a failed send before any observed Assistant text still retires its matching observed user row',async()=>{
 const h=await fixture({partial:false});try{
  await settled(h);await h.load(rows());assert.equal(localNodes(h.f)[0].hidden,true);assert.equal(text(localNodes(h.f)[0]),'');
  assert.equal(text(localNodes(h.f)[1]),'');assert.equal(localNodes(h.f)[1].hidden,true,'Exact receipt also retires the empty started placeholder');assert.equal(visible(h.f).local.length,0);assert.equal(visible(h.f).canonical.length,2);assert.equal(h.posts().length,1);
 }finally{await h.close();}
});

test('ordinary successful completion retains its exact canonical handoff',async()=>{
 const h=await fixture();try{
  await settled(h,'completed');assert.equal(localNodes(h.f)[1].querySelector('.room-turn-state').textContent,'Reply complete');
  const shown=await h.load(rows());assert.equal(shown.local.length,0);assert.equal(shown.canonical.length,2);
  assert.equal(h.posts().length,1);assert.equal(h.aborts(),0);
 }finally{await h.close();}
});

test('later redaction and empty pages cannot resurrect retired settled text',async()=>{
 const h=await fixture();try{
  await settled(h);await h.load(rows());await h.load(rows().map(r=>({...r,revision:2,content:{state:'redacted'}})));await h.load([]);
  assert.equal(visible(h.f).local.length,0);assert(localNodes(h.f).every(n=>n.hidden&&text(n)===''));assert.equal(h.posts().length,1);
 }finally{await h.close();}
});

test('a newer unsent draft survives transport failure and canonical handoff',async()=>{
 const h=await fixture();let pending;try{
  pending=h.submit();await settle();const input=h.f.doc.getElementById('room-message');input.value='New unsent draft';input.oninput();
  await h.finish('read-error');await pending;await h.load(rows());
  assert.equal(input.value,'New unsent draft');assert.equal(h.posts().length,1);assert.equal(h.aborts(),0);
 }finally{await h.close();if(pending)await pending;}
});

test('replacing public History.snapshot cannot fabricate a settled text receipt',async()=>{
 const h=await fixture(),history=h.f.shell.history,original=history.snapshot;try{
  await settled(h);history.snapshot=()=>({...original(),entries:rows()});history.restoreDisplay();await settle();
  assert.deepEqual(visible(h.f).local.map(text),[question,prefix]);
 }finally{history.snapshot=original;await h.close();}
});

for(const change of ['profile','authentication','protected-context'])test(`${change} turnover blocks old settled-text display provenance`,async t=>{
 t.mock.timers.enable({apis:['setInterval']});
 const h=await fixture();try{
  await settled(h);const original=[...localNodes(h.f)];
  if(change==='profile')h.f.changeProfile();else if(change==='authentication')h.f.win.lifestreamAuth={...h.f.win.lifestreamAuth};else h.f.protectContext();
  if(change==='protected-context')await assert.rejects(h.load(rows()),error=>error.stale===true);else await h.load(rows());
  assert(original.every(n=>!n.hidden));assert.deepEqual(original.map(text),[question,prefix]);
  if(change==='authentication'){
   t.mock.timers.tick(100);await settle();
   assert.equal(h.f.doc.documentElement.dataset.audienceProtected,'true');
   await assert.rejects(h.load(rows()),error=>error.stale===true);
   assert.equal(h.posts().length,1);
  }
 }finally{await h.close();}
});

test('one-character failed local prefix retires only after its exact terminal saved turn arrives',async()=>{
 const h=await fixture({partialText:finalAnswer.slice(0,1)});try{
  await settled(h,'read-error');assert.equal(text(localNodes(h.f)[1]).length,1);
  assert.equal(localNodes(h.f)[1].querySelector('.room-turn-state').textContent,'Failed');
  const shown=await h.load(rows());assert.equal(shown.local.length,0);assert.equal(shown.canonical.length,2);
  assert.equal(messageText(shown.canonical[1]),finalAnswer);assert.equal(h.posts().length,1);assert.equal(h.aborts(),0);
 }finally{await h.close();}
});

test('empty failed placeholder with no saved Assistant receipt stays local and cannot claim a handoff',async()=>{
 const h=await fixture({partial:false});try{
  await settled(h);await h.load(rows().filter(r=>r.speaker==='human'));
  assert.equal(localNodes(h.f)[1].hidden,false);assert.equal(text(localNodes(h.f)[1]),'');
  assert.equal(localNodes(h.f)[1].querySelector('.room-turn-state').textContent,'Failed');
 }finally{await h.close();}
});

for(const arrival of ['before-error','after-error'])test(`one-character failed local text yields to exact 641-character interrupted receipt ${arrival}`,async()=>{
 const h=await fixture({partialText:finalAnswer.slice(0,1)});let pending;try{
  pending=h.submit();await settle();assert.equal(text(localNodes(h.f)[1]).length,1);
  if(arrival==='before-error'){
   await h.load(rows('interrupted',trace,interruptedAnswer));assert.equal(visible(h.f).local.length,2,'Active local stream is preserved');
  }
  await h.finish('read-error');await pending;await settle();
  if(arrival==='after-error')await h.load(rows('interrupted',trace,interruptedAnswer));
  const shown=visible(h.f);assert.equal(shown.local.length,0);assert.equal(shown.canonical.length,2);
  assert.equal(h.f.shell.history.snapshot().entries[1].state,'interrupted');
  assert.equal(messageText(shown.canonical[1]),interruptedAnswer);assert.equal(interruptedAnswer.length,641);
  assert.equal(localNodes(h.f)[1].querySelector('.room-turn-state').textContent,'Failed');
  assert(localNodes(h.f).every(n=>n.hidden&&text(n)===''));assert.equal(h.posts().length,1);assert.equal(h.aborts(),0);
 }finally{await h.close();if(pending)await pending;}
});

for(const speaker of ['human','assistant'])test(`one ${speaker} receipt in an interrupted pair retires only its failed one-character turn counterpart`,async()=>{
 const h=await fixture({partialText:finalAnswer.slice(0,1)});try{
  await settled(h,'read-error');const shown=await h.load(rows('interrupted',trace,interruptedAnswer).filter(r=>r.speaker===speaker));
  assert.deepEqual(shown.local.map(text),[speaker==='human'?finalAnswer.slice(0,1):question]);assert.equal(shown.canonical.length,1);
 }finally{await h.close();}
});

test('an interrupted receipt for a different turn cannot retire a failed one-character prefix',async()=>{
 const h=await fixture({partialText:finalAnswer.slice(0,1)});try{
  await settled(h,'read-error');await h.load(rows('interrupted',id(95),interruptedAnswer));
  assert.deepEqual(visible(h.f).local.map(text),[question,finalAnswer.slice(0,1)]);assert.equal(h.posts().length,1);
 }finally{await h.close();}
});

test('an interrupted receipt cannot borrow a changed private owner to retire failed one-character text',async()=>{
 const h=await fixture({partialText:finalAnswer.slice(0,1)});try{
  await settled(h,'read-error');h.f.win.lifestreamAuth={...h.f.win.lifestreamAuth};await h.load(rows('interrupted',trace,interruptedAnswer));
  assert.deepEqual(visible(h.f).local.map(text),[question,finalAnswer.slice(0,1)]);assert.equal(h.posts().length,1);
 }finally{await h.close();}
});

for(const phase of ['interrupted','failed'])test('an empty settled placeholder yields to one exact saved '+phase+' status without a body',async()=>{
 const h=await fixture({partial:false});
 try{
  await settled(h,'read-error');
  const entries=rows(phase);entries[1].content={state:'unavailable'};
  const shown=await h.load(entries);
  assert.equal(shown.local.length,0);assert.equal(shown.canonical.length,2);
  assert.equal(localNodes(h.f)[1].hidden,true);
  assert.equal(shown.canonical[1].querySelector('.room-turn-state').textContent,phase==='failed'?'Failed · incomplete':'Interrupted');
  assert.equal(h.f.shell.history.snapshot().entries[1].content.state,'unavailable');
  assert.equal(h.posts().length,1);
 }finally{await h.close();}
});

test('another user, turn, modality or in-progress record cannot replace an empty local interruption',async()=>{
 const h=await fixture({partial:false});
 try{
  await settled(h,'read-error');
  for(const change of [{actorId:id(97)},{turnId:id(98)},{modality:'voice'},{state:'generating'},{speaker:'human'}]){
   const entry={...rows('interrupted')[1],content:{state:'unavailable'},...change};
   const shown=await h.load([entry]);
   assert.ok(shown.local.includes(localNodes(h.f)[1]));
  }
  assert.equal(h.posts().length,1);
 }finally{await h.close();}
});
