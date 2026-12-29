import test from 'node:test';
import assert from 'node:assert/strict';
import {getEventListeners} from 'node:events';
import {scene,settle,id} from './fixtures/bootstrap-context-draft-owner-join.mjs';

const held=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const click=f=>f.doc.getElementById('room-mic-start').onclick({isTrusted:true,preventDefault(){}});
const audioDTO=f=>{const value=f.readSessionDTO();value.endpoint.inputModalities=['text','audio'];value.endpoint.outputModalities=['text','audio'];return value;};
async function setup({connect=false,beforePlayback}={}){
 const previous=new Map(),counts={created:0,closed:0,sockets:0,microphones:0},permission=held();
 class SilentAudio extends EventTarget{constructor(){super();this.ordinal=++counts.created;this.state='suspended';}async resume(){if(beforePlayback)await beforePlayback(this.ordinal);if(this.state!=='closed')this.state='running';}async close(){if(this.state!=='closed')counts.closed++;this.state='closed';}}
 class Socket extends EventTarget{
  static OPEN=1;
  constructor(){super();counts.sockets++;if(!connect)throw Error('Controlled transport unavailable.');this.readyState=0;queueMicrotask(()=>{this.readyState=1;this.dispatchEvent(new Event('open'));});}
  close(){this.readyState=3;this.dispatchEvent(new Event('close'));}
  send(){throw Error('No microphone frames or protocol writes are allowed in this fixture.');}
 }
 for(const [key,value]of Object.entries({AudioContext:SilentAudio,WebSocket:Socket,navigator:{mediaDevices:{getUserMedia(){counts.microphones++;return permission.promise;}}}})){
  previous.set(key,Object.getOwnPropertyDescriptor(globalThis,key));Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
 }
 const f=await scene({retentionEnabled:true});f.actionStart=f.calls.length;
 return {f,counts,permission,async close(){await f.close();for(const [key,descriptor]of previous)if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}};
}
const noDispatch=f=>assert.equal(f.calls.slice(f.actionStart).some(c=>c.path==='/api/runtime/v1/messages'||c.path==='/api/runtime/v1/conversations/select'||c.path==='/api/runtime/v1/session-context'&&c.options?.method==='POST'||c.path==='/api/runtime/v1/conversations'&&JSON.parse(c.options.body).request.operation==='create'),false);

test('Voice initial metadata stall expires at six seconds, reports progress and closes the silent prime',async t=>{
 const {f,counts,close}=await setup(),gate=held();let pending,finished=false;
 try{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
  f.setRequestHook(async path=>path==='/api/runtime/v1/session-context'?(await gate.promise,{handled:true,value:audioDTO(f)}):null);
  pending=click(f).then(()=>{finished=true;});await settle();
  assert.match(f.doc.getElementById('room-status').textContent,/Connecting/);assert.equal(f.doc.getElementById('room-mic-start').disabled,true);assert.equal(f.doc.getElementById('room-send').disabled,true);
  t.mock.timers.tick(5999);await settle();assert.equal(finished,false);t.mock.timers.tick(2);await settle();
  assert.equal(finished,true);assert.equal(counts.closed,1);assert.match(f.doc.getElementById('room-status').textContent,/timed out/);assert.equal(f.doc.getElementById('room-mic-start').disabled,false);assert.equal(f.doc.getElementById('room-send').disabled,false);
  gate.resolve();await pending;await settle();assert.equal(counts.sockets,0);assert.equal(counts.microphones,0);noDispatch(f);
 }finally{gate.resolve();if(pending)await pending;await close();}
});

test('Voice has one preparation budget across both original metadata reads',async t=>{
 const {f,counts,close}=await setup(),first=held(),second=held();let pending,finished=false,reads=0;
 try{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
  f.setRequestHook(async path=>{if(path==='/api/runtime/v1/session-context'){await (++reads===1?first:second).promise;return {handled:true,value:audioDTO(f)};}return null;});
  pending=click(f).then(()=>{finished=true;});await settle();t.mock.timers.tick(4000);first.resolve();await settle();assert.equal(reads,2);
  t.mock.timers.tick(2001);await settle();assert.equal(finished,true);assert.equal(counts.closed,1);second.resolve();await pending;await settle();assert.equal(counts.sockets,0);assert.equal(counts.microphones,0);noDispatch(f);
 }finally{first.resolve();second.resolve();if(pending)await pending;await close();}
});

test('elapsed preparation cannot advance to a technical write before the timer callback runs',async t=>{
 const {f,counts,close}=await setup(),gate=held();let pending,posts=0;
 try{
  const now=Date.now();t.mock.timers.enable({apis:['setTimeout','Date'],now});f.win.localStorage.setItem('lifestream.endpoint-key.v1',id(77));const value=audioDTO(f);value.endpoint.inputModalities=['text'];
  f.setRequestHook(async(path,options)=>{if(path==='/api/runtime/v1/session-context'){if(options?.method==='POST'){posts++;throw Error('Controlled forbidden late technical write');}await gate.promise;return {handled:true,value};}return null;});
  pending=click(f);await settle();t.mock.timers.setTime(now+6001);gate.resolve();await pending;await settle();assert.equal(posts,0);assert.match(f.doc.getElementById('room-status').textContent,/timed out/);assert.equal(counts.closed,1);assert.equal(counts.sockets,0);assert.equal(counts.microphones,0);noDispatch(f);
 }finally{gate.resolve();if(pending)await pending;await close();}
});

test('Voice timeout covers original History.refresh and a late read cannot create a chat',async t=>{
 const {f,counts,close}=await setup(),gate=held();let pending,finished=false,reads=0;
 try{
  const empty={...audioDTO(f),conversationId:null,conversation:null};f.setRequestHook(path=>path==='/api/runtime/v1/session-context'?{handled:true,value:empty}:null);await f.shell.history.refresh();await settle();assert.equal(f.shell.history.readSelection(),null);f.actionStart=f.calls.length;
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});f.setRequestHook(async path=>{if(path==='/api/runtime/v1/session-context'){if(++reads>1)await gate.promise;return {handled:true,value:empty};}return null;});
  pending=click(f).then(()=>{finished=true;});await settle();assert.ok(reads>=2);t.mock.timers.tick(6001);await settle();assert.equal(finished,true);assert.equal(counts.closed,1);
  gate.resolve();await pending;await settle();assert.equal(counts.sockets,0);assert.equal(counts.microphones,0);noDispatch(f);
 }finally{gate.resolve();if(pending)await pending;await close();}
});

test('expired Voice completion cannot close or enable a newer explicit preparation',async t=>{
 const {f,counts,close}=await setup(),old=held(),next=held();let first,second,reads=0,secondFinished=false;
 try{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});f.setRequestHook(async path=>{if(path==='/api/runtime/v1/session-context'){await (++reads===1?old:next).promise;return {handled:true,value:audioDTO(f)};}return null;});
  first=click(f);await settle();t.mock.timers.tick(6001);await settle();assert.equal(counts.closed,1);
  second=click(f).then(()=>{secondFinished=true;});await settle();assert.equal(counts.created,2);assert.equal(counts.closed,1);old.resolve();await first;await settle();assert.equal(secondFinished,false);assert.equal(counts.closed,1);assert.match(f.doc.getElementById('room-status').textContent,/Connecting/);
  t.mock.timers.tick(6001);await settle();assert.equal(secondFinished,true);assert.equal(counts.closed,2);next.resolve();await second;await settle();assert.equal(counts.sockets,0);assert.equal(counts.microphones,0);noDispatch(f);
 }finally{old.resolve();next.resolve();if(first)await first;if(second)await second;await close();}
});

for(const change of ['Stop','Lock','hidden','profile','authentication','session','context','endpoint','session-context'])test('held Voice preparation retires on '+change+' and never resumes after its late read',async()=>{
 const {f,counts,close}=await setup(),gate=held();let pending,finished=false,reads=0,stopping;
 try{
  f.setRequestHook(async path=>{if(path==='/api/runtime/v1/session-context'){if(++reads===1)await gate.promise;return {handled:true,value:audioDTO(f)};}return null;});pending=click(f).then(()=>{finished=true;});await settle();
  if(change==='Stop')stopping=f.doc.getElementById('room-stop').onclick({preventDefault(){}});
  if(change==='Lock'){f.doc.documentElement.dataset.audienceProtected='true';f.event('lifestream-audience',{cause:'manualLock',privateAllowed:false,sourcePrivateAllowed:false});}
  if(change==='hidden'){f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));}
  if(change==='profile'){f.changeProfile();f.event('lifestream-assistant');}
  if(change==='authentication'){f.win.lifestreamAuth={...f.win.lifestreamAuth};f.event('lifestream-auth');}
  if(change==='session'){f.win.lifestreamAuth.session={...f.win.lifestreamAuth.session};f.event('lifestream-auth');}
  if(change==='context'){f.win.lifestreamUserContext={...f.win.lifestreamUserContext};f.event('lifestream-user-context');}
  if(change==='endpoint'){f.changeEndpoint();f.event('lifestream-shell-scope');}
  if(change==='session-context')f.event('lifestream-session-context');
  await settle();assert.equal(finished,true,'Cancellation must settle without waiting for the held transport');assert.equal(counts.closed,1);
  gate.resolve();await pending;if(stopping)await stopping;await settle();assert.equal(counts.sockets,0);assert.equal(counts.microphones,0);noDispatch(f);
 }finally{gate.resolve();if(pending)await pending;if(stopping)await stopping;await close();}
});

test('ordinary read failure reports its original error and clears busy without opening transport',async()=>{
 const {f,counts,close}=await setup();try{f.setRequestHook(path=>{if(path==='/api/runtime/v1/session-context')throw Error('Controlled voice metadata failure');return null;});await click(f);await settle();assert.match(f.doc.getElementById('room-status').textContent,/Controlled voice metadata failure/);assert.equal(counts.closed,1);assert.equal(f.doc.getElementById('room-send').disabled,false);assert.equal(counts.sockets,0);assert.equal(counts.microphones,0);noDispatch(f);}finally{await close();}
});

test('timed out technical audio setup is never replayed or treated as a rolled back server change',async t=>{
 const {f,counts,close}=await setup(),gate=held();let pending,finished=false,posts=0,contextEvents=0;
 try{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});f.win.localStorage.setItem('lifestream.endpoint-key.v1',id(77));const initial=audioDTO(f);initial.endpoint.inputModalities=['text'];const committed=audioDTO(f);committed.revision++;committed.endpoint.configurationRevision++;
  f.win.addEventListener('lifestream-session-context',()=>contextEvents++);f.setRequestHook(async(path,options)=>{if(path==='/api/runtime/v1/session-context'){if(options?.method==='POST'){posts++;await gate.promise;return {handled:true,value:committed};}return {handled:true,value:initial};}return null;});
  pending=click(f).then(()=>{finished=true;});await settle();assert.equal(posts,1);t.mock.timers.tick(6001);await settle();assert.equal(finished,true);assert.equal(counts.closed,1);assert.match(f.doc.getElementById('room-status').textContent,/No microphone was started/);
  gate.resolve();await pending;await settle();assert.equal(posts,1);assert.equal(contextEvents,1,'Original committed technical metadata notification remains intact');assert.equal(counts.sockets,0);assert.equal(counts.microphones,0);assert.equal(f.calls.some(c=>c.path==='/api/runtime/v1/messages'),false);
 }finally{gate.resolve();if(pending)await pending;await close();}
});

test('repeated failed Voice preparations remove their own listeners and timers',async t=>{
 const {f,counts,close}=await setup();try{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});const names=['lifestream-shell-scope','lifestream-audience','lifestream-user-context','lifestream-auth','lifestream-assistant','lifestream-relationship','lifestream-effective-subject','lifestream-session-context','lifestream-navigation','hashchange','blur','pagehide'];const listeners=()=>names.map(name=>getEventListeners(f.win,name).length).concat(getEventListeners(f.doc,'visibilitychange').length),before=listeners();
  f.setRequestHook(path=>{if(path==='/api/runtime/v1/session-context')throw Error('Controlled metadata refusal');return null;});
  for(let i=0;i<3;i++){await click(f);await settle();assert.deepEqual(listeners(),before);}
  assert.equal(counts.created,3);assert.equal(counts.closed,3);t.mock.timers.tick(6001);await settle();assert.match(f.doc.getElementById('room-status').textContent,/Controlled metadata refusal/);assert.equal(counts.sockets,0);assert.equal(counts.microphones,0);noDispatch(f);
 }finally{await close();}
});

test('ready Voice still requires a trusted gesture and its preparation deadline does not expire microphone permission',async t=>{
 const {f,counts,permission,close}=await setup({connect:true});let pending;
 try{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});f.setRequestHook(path=>path==='/api/runtime/v1/session-context'?{handled:true,value:audioDTO(f)}:null);
  await f.doc.getElementById('room-mic-start').onclick({isTrusted:false});await settle();assert.equal(counts.created,0);
  pending=click(f);await settle();assert.equal(counts.sockets,1);assert.equal(counts.microphones,1);assert.equal(counts.closed,0);
  t.mock.timers.tick(6001);await settle();assert.equal(counts.closed,0,'The setup budget ends before original connection/capture permission handling');
  permission.reject(Error('Controlled permission refusal'));await pending;await settle();assert.match(f.doc.getElementById('room-status').textContent,/Controlled permission refusal/);assert.equal(counts.closed,1);assert.equal(counts.sockets,1);assert.equal(counts.microphones,1);noDispatch(f);
 }finally{permission.reject(Error('Controlled cleanup'));if(pending)await pending;await close();}
});

for(const reason of ['timeout','stop'])test('suspended browser output releases chat on '+reason+' and never captures on a late resume',async t=>{
 const blocked=held();
 const {f,counts,close,permission}=await setup({connect:true,beforePlayback:i=>i===1?blocked.promise:undefined});
 let first,retry,finished=false;
 try{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
  f.setRequestHook(path=>path==='/api/runtime/v1/session-context'?{handled:true,value:audioDTO(f)}:null);
  first=click(f).then(()=>{finished=true;});await settle();
  assert.equal(finished,false);assert.equal(counts.sockets,0);
  assert.equal(f.doc.getElementById('room-send').disabled,true);
  if(reason==='timeout'){
   t.mock.timers.tick(4999);await settle();assert.equal(finished,false);
   t.mock.timers.tick(2);
  }else await f.doc.getElementById('room-stop').onclick({preventDefault(){}});
  await settle();
  assert.equal(finished,true);assert.equal(counts.closed,1);
  assert.equal(counts.sockets,0);assert.equal(counts.microphones,0);
  assert.equal(f.doc.getElementById('room-send').disabled,false);
  if(reason==='timeout')assert.match(f.doc.getElementById('room-status').textContent,/audio.*timed out/i);
  retry=click(f);await settle();
  assert.equal(counts.sockets,1);assert.equal(counts.microphones,1);
  blocked.resolve();await first;await settle();
  assert.equal(counts.closed,1);assert.equal(counts.sockets,1);assert.equal(counts.microphones,1);
  permission.reject(Error('Controlled retry denial'));await retry;
  assert.equal(counts.closed,2);
 }finally{
  permission.resolve({getTracks:()=>[]});
  blocked.resolve();if(first)await first;
  if(retry)await retry;await close();
 }
});

test('after permission a stalled input clock releases the acquired track and does not restart it',async t=>{
 const gate=held();
 const {f,counts,close,permission}=await setup({connect:true,beforePlayback:i=>i===2?gate.promise:undefined});
 let pending,finished=false,stopped=false;
 try{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:Date.now()});
  f.setRequestHook(path=>path==='/api/runtime/v1/session-context'?{handled:true,value:audioDTO(f)}:null);
  pending=click(f).then(()=>{finished=true;});await settle();
  assert.equal(counts.microphones,1);assert.equal(counts.created,1);
  t.mock.timers.tick(20000);await settle();assert.equal(finished,false);
  permission.resolve({getTracks:()=>[{stop(){stopped=true;}}]});await settle();
  assert.equal(counts.created,2);assert.equal(stopped,false);
  t.mock.timers.tick(5001);await settle();
  assert.equal(finished,true);assert.equal(stopped,true);assert.equal(counts.closed,2);
  assert.equal(f.doc.getElementById('room-send').disabled,false);
  gate.resolve();await pending;await settle();
  assert.equal(counts.sockets,1);assert.equal(counts.microphones,1);
 }finally{
  permission.resolve({getTracks:()=>[]});gate.resolve();if(pending)await pending;await close();
 }
});
