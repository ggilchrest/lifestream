import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {scene,settle,id} from './fixtures/bootstrap-context-draft-owner-join.mjs';
const reply='C'+'x'.repeat(640),question='Controlled explicitly submitted request';
const frame=(type,data)=>new TextEncoder().encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
async function fixture({initialText='C',ignoreAbort=false}={}){
 const f=await scene({retentionEnabled:true}),currency=await f.joinCurrencyOwners(),streams=[];
 let pending,finished=false,aborts=0,cancels=0;
 const send=(type,data,index=streams.length-1)=>streams[index].controller.enqueue(frame(type,data));
 f.setRequestHook((path,options)=>{
  if(path!=='/api/runtime/v1/messages')return null;
  const slot={trace:id(90+streams.length),closed:false,reply:nodes().at(-1)};
  assert.match(slot.reply.className,/room-turn assistant/);streams.push(slot);
  const body=new ReadableStream({start(controller){
   slot.controller=controller;send('interaction.started',{interactionId:slot.trace,assistantId:id(4),sessionId:id(2)});
   if(initialText)send('message.delta',{interactionId:slot.trace,text:initialText});
  },cancel(){cancels++;}});
  options.signal.addEventListener('abort',()=>{aborts++;if(!ignoreAbort&&!slot.closed){slot.closed=true;slot.controller.error(Error('Controlled original request abort'));}},{once:true});
  return {handled:true,value:new Response(body,{status:200})};
 });
 const nodes=()=>f.doc.getElementById('room-turns').children;
 // The fixture DOM stores only a node's own text. Browsers include text
 // from the child nodes produced by the Markdown renderer.
 const rendered=node=>node.children.length?node.children.map(rendered).join(''):node.textContent;
 const replyFor=index=>streams[index]?.reply;
 const result=(index=streams.length-1)=>({finished,aborts,cancels,protected:f.doc.documentElement.dataset.audienceProtected,
  state:replyFor(index)?.querySelector('.room-turn-state').textContent,
  text:replyFor(index)&&rendered(replyFor(index).querySelector('.room-turn-text')),
  status:f.doc.getElementById('room-status').textContent,messagePosts:streams.length});
 return {f,currency,nodes,result,send,sendBytes:bytes=>streams.at(-1).controller.enqueue(bytes),
  async start(){finished=false;const input=f.doc.getElementById('room-message');input.value=question;input.oninput();pending=f.doc.getElementById('room-message-form').onsubmit({preventDefault(){}}).then(()=>finished=true);await settle();return {pending};},
  end({completed=true,index=streams.length-1}={}){const slot=streams[index];if(slot.closed)return;if(completed)send('interaction.completed',{interactionId:slot.trace},index);slot.closed=true;slot.controller.close();},
  error(index=streams.length-1){const slot=streams[index];slot.closed=true;slot.controller.error(Error('Controlled network read interruption'));},
  async protect(){currency.hold();currency.disconnect();await settle();assert.equal(result().protected,'true');},
  async restore(){currency.release();await currency.refreshAudience();await settle();assert.equal(result().protected,'false');},
  async finished(){await pending;await settle();},
  async close(){currency.release();for(const slot of streams)if(!slot.closed){slot.closed=true;slot.controller.error(Error('Controlled cleanup'));}await settle();await f.close();if(pending)await pending;}
 };
}
test('late cadence preserves a valid self session, while an expired declaration protects it',async t=>{
 let elapsed=100;const wallTime=Date.now();
 t.mock.method(performance,'now',()=>elapsed);
 t.mock.method(Date,'now',()=>wallTime+elapsed);
 t.mock.timers.enable({apis:['setInterval']});
 const h=await fixture();
 try{
  await h.start();
  elapsed+=2501;t.mock.timers.tick(2600);await settle();
  assert.equal(h.result().protected,'false');
  assert.equal(h.result().text,'C');
  h.currency.emit({revision:2,expiresAt:new Date(wallTime+elapsed+100).toISOString()});
  elapsed+=100;t.mock.timers.tick(100);await settle();
  assert.equal(h.result().protected,'true');
  h.send('message.delta',{text:' withheld'});h.end();await settle();
  assert.equal(h.result().text,'C');
  h.currency.emit({revision:3,expiresAt:null});await h.finished();
  assert.equal(h.result().text,'C withheld');
  assert.equal(h.result().messagePosts,1);
 }finally{await h.close();}
});
for(const trigger of ['channel-error','finite-recheck'])test(`${trigger} pauses private text and resumes the same admitted interaction after fresh original currency`,async t=>{
 const h=await fixture();try{
  await h.start();const auth=h.f.win.lifestreamAuth,uc=h.f.originalUC,history=h.f.shell.history,shell=h.f.shell;
  assert.equal(h.result().text,'C');h.currency.hold();
  if(trigger==='channel-error')h.currency.disconnect();
  if(trigger==='finite-recheck')await h.currency.refreshAudience();
  await settle();assert.equal(h.result().protected,'true');assert.equal(history.readSelection(),null);assert.equal(history.readInputBinding().conversationId,id(5));
  h.send('message.delta',{text:reply.slice(1)});h.end();await settle();
  assert.equal(h.result().finished,false);assert.equal(h.result().text,'C','Received private text must not paint while protected');
  assert.equal(h.result().state,'Responding');assert.equal(h.result().aborts,0);assert.equal(h.result().messagePosts,1);
  await h.restore();await h.finished();
  assert.equal(h.result().text,reply);assert.equal(h.result().state,'Reply complete');assert.equal(h.result().messagePosts,1);assert.equal(h.result().aborts,0);assert.equal(h.result().cancels,0);
  assert.equal(h.f.win.lifestreamAuth,auth);assert.equal(h.f.originalUC,uc);assert.equal(h.f.shell.history,history);assert.equal(h.f.shell,shell);assert.equal(history.readInputBinding().conversationId,id(5));assert.equal(h.f.doc.getElementById('room-message').value,'');
 }finally{await h.close();}
});
test('no private Assistant text paints when the first response text arrives during temporary cover',async()=>{
 const h=await fixture({initialText:''});try{
  await h.start();await h.protect();h.send('message.delta',{text:reply});h.end();await settle();
  assert.equal(h.result().text,'');assert.equal(h.result().finished,false);await h.restore();await h.finished();assert.equal(h.result().text,reply);assert.equal(h.result().state,'Reply complete');
 }finally{await h.close();}
});
test('successful EOF during temporary cover waits for original display currency without losing completion',async()=>{
 const h=await fixture();try{
  await h.start();h.send('interaction.completed',{});await settle();await h.protect();h.end({completed:false});await settle();
  assert.equal(h.result().finished,false);assert.equal(h.result().state,'Responding');await h.restore();await h.finished();assert.equal(h.result().state,'Reply complete');assert.equal(h.result().messagePosts,1);
 }finally{await h.close();}
});
test('repeated cover cycles preserve newer unsent draft and never dispatch another message',async()=>{
 const h=await fixture();try{
  await h.start();const input=h.f.doc.getElementById('room-message');input.value='Newer unsent draft';input.oninput();
  for(const chunk of [' first',' second']){
   const before=h.result().text;await h.protect();h.send('message.delta',{text:chunk});await settle();assert.equal(h.result().text,before);await h.restore();await settle();assert.equal(h.result().text,before+chunk);
  }
  h.end();await h.finished();assert.equal(input.value,'Newer unsent draft');assert.equal(h.result().messagePosts,1);assert.equal(h.result().aborts,0);
 }finally{await h.close();}
});
for(const withdrawal of ['Lock','signout','UC-loss','revocation','profile','assistant','endpoint','auth-object','input-method'])test(`${withdrawal} during protected wait cancels the old transport and cannot reveal queued text`,async()=>{
 const h=await fixture();let originalInput;try{
  await h.start();const old=h.nodes()[1];await h.protect();h.send('message.delta',{text:' PRIVATE_QUEUED_OLD_TEXT'});await settle();assert.equal(h.result().finished,false);
  if(withdrawal==='Lock')h.currency.lock();
  if(withdrawal==='signout'){h.f.win.lifestreamAuth.session=null;h.f.event('lifestream-auth');}
  if(withdrawal==='UC-loss')h.f.watchCaptures.at(-1).onUnavailable();
  if(withdrawal==='profile'){h.f.changeProfile();h.f.event('lifestream-assistant');}
  if(withdrawal==='assistant'){h.f.ctx.assistantId=id(99);h.f.changeProfile();h.f.event('lifestream-assistant');}
  if(withdrawal==='revocation'){const value=structuredClone(h.f.envelope);value.event={schemaVersion:'1.0.0',eventId:id(72),eventSequence:1,context:structuredClone(value.context),occurredAt:'2026-10-20T00:00:00Z',type:'authorizationRevoked'};h.f.watchCaptures.at(-1).onContext(value);}
  if(withdrawal==='endpoint'){h.f.changeEndpoint();h.f.event('lifestream-shell-scope');assert.equal(old.querySelector('.room-turn-text').textContent,'C');await h.restore();}
  if(withdrawal==='auth-object'){h.f.win.lifestreamAuth={...h.f.win.lifestreamAuth};h.f.event('lifestream-auth');}
  if(withdrawal==='input-method'){originalInput=h.f.shell.history.readInputBinding;h.f.shell.history.readInputBinding=()=>({conversationId:id(5)});h.f.event('lifestream-shell-scope');}
  await settle();assert.equal(h.result().finished,true);assert.equal(h.result().aborts,1);assert.equal(old.querySelector('.room-turn-state').textContent,'Stopped');assert.equal(old.querySelector('.room-turn-text').textContent,'C');assert.equal(h.result().messagePosts,1);
 }finally{if(originalInput)h.f.shell.history.readInputBinding=originalInput;await h.close();}
});
test('explicit Stop cancels protected processing and a newer admitted turn receives no old chunks',async()=>{
 const h=await fixture({ignoreAbort:true});try{
  await h.start();const old=h.nodes()[1];await h.protect();h.send('message.delta',{text:' OLD_QUEUED_TEXT'},0);await settle();
  await h.f.doc.getElementById('room-stop').onclick({preventDefault(){}});await h.finished();assert.equal(h.result().aborts,1);assert.equal(old.querySelector('.room-turn-state').textContent,'Stopped');
  await h.restore();await h.start();h.send('message.delta',{text:' NEW_TURN_TEXT'},1);h.end({index:1});await h.finished();
  h.send('message.delta',{text:' OLD_LATE_TEXT'},0);h.end({index:0});await settle();
  assert.equal(h.result(1).text,'C NEW_TURN_TEXT');assert.equal(h.result(0).text,'C');assert.equal(old.querySelector('.room-turn-text').textContent,'C');assert.equal(h.result().messagePosts,2,'Only the two explicit submissions may send');
 }finally{await h.close();}
});
test('selecting another original conversation cancels old response before later chunks can paint',async()=>{
 const h=await fixture({ignoreAbort:true});try{
  await h.start();const old=h.nodes()[1];await h.protect();h.send('message.delta',{text:' queued before recovery'});await settle();await h.restore();
  await h.f.select(9);h.send('message.delta',{text:' PRIVATE_OLD_CONVERSATION'});h.end();await h.finished();await settle();
  assert.equal(h.f.shell.history.readInputBinding().conversationId,id(9));assert(!h.nodes().some(n=>n.querySelector('.room-turn-text').textContent.includes('PRIVATE_OLD_CONVERSATION')));assert.equal(old.querySelector('.room-turn-state').textContent,'Stopped');assert.equal(h.result().messagePosts,1);
 }finally{await h.close();}
});
test('a real network exception remains Failed and is never converted to successful completion',async()=>{
 const h=await fixture();try{
  await h.start();await h.protect();h.error();await h.finished();assert.equal(h.result().state,'Failed');assert.equal(h.result().text,'C');assert.equal(h.result().status,'Controlled network read interruption');assert.equal(h.result().messagePosts,1);assert.equal(h.result().aborts,0);
 }finally{await h.close();}
});
test('a real SSE error after protected queued text remains an error once original currency returns',async()=>{
 const h=await fixture();try{
  await h.start();await h.protect();h.send('message.delta',{text:reply.slice(1)});h.send('interaction.error',{code:'runtime_input_stale',message:'Controlled original server scope loss'});h.end({completed:false});await settle();assert.equal(h.result().text,'C');
  await h.restore();await h.finished();assert.equal(h.result().state,'Failed');assert.equal(h.result().status,'Controlled original server scope loss');assert.equal(h.result().text,reply);assert.equal(h.result().messagePosts,1);assert.equal(h.result().aborts,0);
 }finally{await h.close();}
});

test('successful resume and later cancellation release temporary window and visibility listeners',async()=>{
 const h=await fixture();try{
  await h.start();const names=['lifestream-audience','lifestream-shell-scope','lifestream-auth'];
  const baseline=names.map(name=>getEventListeners(h.f.win,name).length),visible=getEventListeners(h.f.doc,'visibilitychange').length;
  for(let n=0;n<3;n++){
   await h.protect();h.send('message.delta',{text:' controlled'});await settle();
   assert.deepEqual(names.map(name=>getEventListeners(h.f.win,name).length),baseline.map(count=>count+1));
   await h.restore();await settle();assert.deepEqual(names.map(name=>getEventListeners(h.f.win,name).length),baseline);assert.equal(getEventListeners(h.f.doc,'visibilitychange').length,visible);
  }
  await h.protect();h.send('message.delta',{text:' old pending'});await settle();h.currency.lock();await h.finished();
  assert.deepEqual(names.map(name=>getEventListeners(h.f.win,name).length),baseline);assert.equal(getEventListeners(h.f.doc,'visibilitychange').length,visible);
 }finally{await h.close();}
});
test('the original text display size limit still rejects queued oversized text without painting it',async()=>{
 const h=await fixture();try{
  await h.start();await h.protect();h.send('message.delta',{text:'x'.repeat(64000)});h.end();await settle();assert.equal(h.result().text,'C');
  await h.restore();await h.finished();assert.equal(h.result().state,'Failed');assert.equal(h.result().status,'Response exceeded its display limit.');assert.equal(h.result().text,'C');assert.equal(h.result().messagePosts,1);
 }finally{await h.close();}
});
test('missing completion after temporary protection remains a failed incomplete response',async()=>{
 const h=await fixture();try{
  await h.start();await h.protect();h.send('message.delta',{text:' partial'});h.end({completed:false});await settle();assert.equal(h.result().text,'C');
  await h.restore();await h.finished();assert.equal(h.result().state,'Failed');assert.equal(h.result().status,'Response ended without a successful completion.');assert.equal(h.result().messagePosts,1);
 }finally{await h.close();}
});

test('temporary cover across a split UTF8/SSE frame preserves decoder state without painting private suffix',async()=>{
 const h=await fixture();try{
  await h.start();const suffix=' é🙂 extra',bytes=frame('message.delta',{text:suffix}),cut=bytes.indexOf(0xc3)+1;assert(cut>0);
  h.sendBytes(bytes.slice(0,cut));await settle();assert.equal(h.result().text,'C');
  await h.protect();h.sendBytes(bytes.slice(cut));h.end();await settle();assert.equal(h.result().text,'C');assert.equal(h.result().finished,false);
  await h.restore();await h.finished();assert.equal(h.result().text,'C'+suffix);assert.equal(h.result().state,'Reply complete');assert.equal(h.result().messagePosts,1);
 }finally{await h.close();}
});
