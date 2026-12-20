import test from 'node:test';
import assert from 'node:assert/strict';
import {scene,settle,id} from './fixtures/bootstrap-context-draft-owner-join.mjs';
const inputText='Controlled explicitly submitted core draft';
const held=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const messagePosts=f=>f.calls.filter(c=>c.path==='/api/runtime/v1/messages');
const event=(name,value)=>`event: ${name}\ndata: ${JSON.stringify(value)}\n\n`;
const reply=()=>new Response(event('interaction.started',{interactionId:id(91),assistantId:id(4),sessionId:id(2)})+event('message.delta',{text:'Controlled original-owner reply'})+event('interaction.completed',{}),{status:200,headers:{'content-type':'text/event-stream'}});
async function noSelection(){
 const f=await scene({retentionEnabled:true});const empty={...f.readSessionDTO(),conversationId:null,conversation:null};
 f.setRequestHook(path=>path==='/api/runtime/v1/session-context'?{handled:true,value:empty}:null);await f.shell.history.refresh();await settle();assert.equal(f.shell.history.readSelection(),null);assert.ok(f.shell.history.readBindingState());return {f,empty};
}
const submit=f=>{const input=f.doc.getElementById('room-message');input.value=inputText;input.oninput();return f.doc.getElementById('room-message-form').onsubmit({preventDefault(){}});};

test('stalled original selection GET settles within preparation budget and retains same-owner unsent text',async t=>{
 const {f,empty}=await noSelection(),gate=held();let reached=false,finished=false,pending;
 try{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});f.setRequestHook(async path=>{if(path==='/api/runtime/v1/session-context'){reached=true;await gate.promise;return {handled:true,value:empty};}return null;});
  pending=submit(f).then(()=>{finished=true;});await settle();assert.equal(reached,true);assert.equal(messagePosts(f).length,0);
  t.mock.timers.tick(6001);await settle();assert.equal(finished,true,'The repair deadline must include original History.refresh, not start after it returns');assert.equal(f.doc.getElementById('room-message').value,inputText);assert.match(f.doc.getElementById('room-status').textContent,/message was not sent/);assert.equal(messagePosts(f).length,0);
  gate.resolve();await pending;await settle();assert.equal(messagePosts(f).length,0,'A late read must never resume an expired explicit send');assert.equal(f.calls.some(c=>c.path==='/api/runtime/v1/conversations'&&JSON.parse(c.options.body).request.operation==='create'),false,'Late preparation must not continue to create a chat');assert.equal(f.doc.getElementById('room-message').value,inputText);
 }finally{gate.resolve();if(pending)await pending;await f.close();}
});
test('preparation timeout does not overwrite newer text typed while the original read is held',async t=>{
 const {f,empty}=await noSelection(),gate=held();let pending;
 try{t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});f.setRequestHook(async path=>path==='/api/runtime/v1/session-context'?(await gate.promise,{handled:true,value:empty}):null);pending=submit(f);await settle();const input=f.doc.getElementById('room-message');input.value='Newer unsent owner text';input.oninput();t.mock.timers.tick(6001);await settle();assert.equal(input.value,'Newer unsent owner text');assert.equal(messagePosts(f).length,0);gate.resolve();await pending;await settle();assert.equal(input.value,'Newer unsent owner text');assert.equal(messagePosts(f).length,0);}finally{gate.resolve();if(pending)await pending;await f.close();}
});
for(const change of ['Lock','profile','authentication'])test('expired predispatch preparation cannot restore or send after '+change,async t=>{
 const {f,empty}=await noSelection(),gate=held();let pending;
 try{t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});f.setRequestHook(async path=>path==='/api/runtime/v1/session-context'?(await gate.promise,{handled:true,value:empty}):null);pending=submit(f);await settle();if(change==='Lock'){f.doc.documentElement.dataset.audienceProtected='true';f.event('lifestream-audience',{cause:'manualLock',privateAllowed:false,sourcePrivateAllowed:false});}if(change==='profile'){f.changeProfile();f.event('lifestream-assistant');}if(change==='authentication'){f.win.lifestreamAuth.session={...f.win.lifestreamAuth.session};f.event('lifestream-auth');}t.mock.timers.tick(6001);await settle();assert.equal(messagePosts(f).length,0);assert.equal(f.doc.getElementById('room-message').value,'');gate.resolve();await pending;await settle();assert.equal(messagePosts(f).length,0);assert.equal(f.doc.getElementById('room-message').value,'');}finally{gate.resolve();if(pending)await pending;await f.close();}
});
test('ordinary selected conversation sends once and displays original streamed human and Assistant turns',async()=>{
 const f=await scene({retentionEnabled:true});try{f.setRequestHook(path=>path==='/api/runtime/v1/messages'?{handled:true,value:reply()}:null);await submit(f);await settle();assert.equal(messagePosts(f).length,1);assert.equal(JSON.parse(messagePosts(f)[0].options.body).userInput,inputText);assert.equal(f.doc.getElementById('room-message').value,'');const nodes=f.doc.getElementById('room-turns').children;assert.equal(nodes.length,2);assert.equal(nodes[0].querySelector('.room-turn-text').textContent,inputText);assert.equal(nodes[1].querySelector('.room-turn-text').textContent,'Controlled original-owner reply');}finally{await f.close();}
});
test('preparation budget never restores or repeats a message once its original transport has started',async t=>{
 const f=await scene({retentionEnabled:true}),gate=held();let pending,finished=false;
 try{t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});f.setRequestHook(async path=>path==='/api/runtime/v1/messages'?(await gate.promise,{handled:true,value:new Response('',{status:503})}):null);pending=submit(f).then(()=>{finished=true;});await settle();assert.equal(messagePosts(f).length,1);t.mock.timers.tick(6001);await settle();assert.equal(finished,false,'Selection preparation has finished; its deadline must not classify remote message outcome');assert.equal(f.doc.getElementById('room-message').value,'');gate.resolve();await pending;await settle();assert.equal(messagePosts(f).length,1);assert.equal(f.doc.getElementById('room-message').value,'');assert.match(f.doc.getElementById('room-status').textContent,/503/);}finally{gate.resolve();if(pending)await pending;await f.close();}
});
test('original selection-read rejection reports an error and keeps unsent text without a message POST',async()=>{
 const {f}=await noSelection();try{f.setRequestHook(path=>{if(path==='/api/runtime/v1/session-context')throw Error('Controlled selection metadata failure');return null;});await submit(f);await settle();assert.equal(messagePosts(f).length,0);assert.equal(f.doc.getElementById('room-message').value,inputText);assert.match(f.doc.getElementById('room-status').textContent,/selection metadata failure/);}finally{await f.close();}
});

test('pending original selection read provides visible feedback before any message dispatch',async()=>{
 const {f,empty}=await noSelection(),gate=held();let pending;
 try{f.setRequestHook(async path=>path==='/api/runtime/v1/session-context'?(await gate.promise,{handled:true,value:empty}):null);pending=submit(f);await settle();assert.match(f.doc.getElementById('room-status').textContent,/Connecting/);assert.equal(messagePosts(f).length,0);}finally{gate.resolve();if(pending)await pending;await f.close();}
});
