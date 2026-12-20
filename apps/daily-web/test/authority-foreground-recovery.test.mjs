import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// Declared synthetic transport ports only. The production adapter runs unchanged;
// no real authentication, server, private state, browser or native runtime is used.
const source=readFileSync(process.env.CT_AUTHORITY_TRANSPORT_SOURCE??new URL('../owners/authority-transport.js',import.meta.url),'utf8');
const protocol='daily-authority/1';
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
function fixture(){
 const win=new EventTarget(),doc=new EventTarget(),workers=[];doc.hidden=false;win.document=doc;
 let time=10000,tick=null,available=true,soft=0,hard=0,opened=0;
 class Clock extends Date{static now(){return time;}}
 win.location={pathname:'/daily/'};
 win.lifestreamAuth={mode:'local-password',session:{principalId:id(1),sessionId:id(2)}};
 win.lifestreamUserContext={read:()=>available?{context:{actorId:id(1),authenticatedSessionId:id(2),installationId:id(3)}}:null};
 win.SharedWorker=class{
  constructor(url,options){this.url=url;this.options=options;this.messages=[];this.port={postMessage:m=>this.messages.push(m),start(){},close(){}};workers.push(this);}
  message(value){this.port.onmessage({data:{protocol,...value}});}
 };
 runInNewContext(source,{window:win,Event,EventTarget,MessageEvent,crypto:globalThis.crypto,queueMicrotask,structuredClone,Date:Clock,setInterval:fn=>{tick=fn;return 1;},clearInterval:()=>{tick=null;}});
 const api=win.lifestreamAuthorityTransport;
 const stop=api.watchUserContext({sessionId:id(2),onContext(){},onUnavailable(){available=false;soft++;},onAuthorityInvalid(){available=false;hard++;},onReconnect(){opened++;}});
 const ready=()=>workers.at(-1).message({op:'ready',failureClassification:'source-v2',workerEpoch:id(90)});
 ready();
 return{win,doc,workers,api,stop,ready,soft:()=>soft,hard:()=>hard,opened:()=>opened,
  advance(ms){time+=ms;tick?.();},elapse(ms){time+=ms;},tick(){tick?.();},
  currentSub:()=>workers.at(-1).messages.findLast(m=>m.op==='subscribe'&&m.channel==='user-context'),
  close(){stop();win.dispatchEvent(new Event('pagehide'));}};
}

test('foreground rechecks the original UC facade after silent retirement while UC is protected',()=>{
 const f=fixture();try{
  const old=f.workers[0];f.advance(5500);
  assert.equal(f.soft(),1);assert.equal(f.win.lifestreamUserContext.read(),null);
  f.win.dispatchEvent(new Event('focus'));
  assert.equal(f.workers.length,2,'ordinary foreground must reconnect the existing UC facade without requiring a valid new UC capture');
  assert.equal(f.workers[1].url,old.url);assert.deepEqual({...f.workers[1].options},{...old.options});
  f.ready();const sub=f.currentSub();assert.ok(sub);
  assert.equal(sub.owner.actorId,id(1));assert.equal(sub.owner.sessionId,id(2));
  f.workers[1].message({op:'open',id:sub.id});assert.equal(f.opened(),1);
 }finally{f.close();}
});

test('returning visible rechecks after retirement but hidden focus does not',()=>{
 const f=fixture();try{
  f.doc.hidden=true;f.advance(5500);f.win.dispatchEvent(new Event('focus'));assert.equal(f.workers.length,1);
  f.doc.hidden=false;f.doc.dispatchEvent(new Event('visibilitychange'));assert.equal(f.workers.length,2);
 }finally{f.close();}
});

test('foreground recovery never replays urgent work and source hard failures still protect',()=>{
 const f=fixture();try{
  const urgent=f.api.openUrgent('/api/runtime/v1/urgent/events?assistantId='+id(8));urgent.onerror=()=>{};
  f.advance(5500);f.win.dispatchEvent(new Event('focus'));f.ready();
  assert.equal(f.workers.length,2);
  assert.equal(f.workers.at(-1).messages.filter(m=>m.op==='subscribe'&&m.channel==='urgent').length,0);
  const sub=f.currentSub();f.workers.at(-1).message({op:'unavailable',id:sub.id,code:'owner_changed'});
  assert.equal(f.hard(),1);assert.equal(f.opened(),0);
 }finally{f.close();}
});

test('foreground uses original recheck on a live port after an upstream failure',()=>{
 const f=fixture();try{
  const sub=f.currentSub();f.workers[0].message({op:'unavailable',id:sub.id,code:'unavailable'});
  assert.equal(f.soft(),1);assert.equal(f.win.lifestreamUserContext.read(),null);
  f.win.dispatchEvent(new Event('focus'));
  assert.equal(f.workers.length,1,'no alternate worker or stream is introduced');
  assert.equal(f.workers[0].messages.filter(m=>m.op==='recheck'&&m.id===sub.id).length,1);
  assert.equal(f.opened(),0,'foreground is a request for proof, never authority');
 }finally{f.close();}
});

test('foreground retires overdue port before recheck when its timer has not run',()=>{
 const f=fixture();try{
  f.elapse(5500);assert.equal(f.soft(),0,'overdue timer has not fired');
  f.win.dispatchEvent(new Event('focus'));
  assert.equal(f.workers.length,2,'foreground must apply the existing five-second stale-port fence before recheck');
  assert.equal(f.soft(),1);f.ready();assert.ok(f.currentSub());
  f.tick();assert.equal(f.workers.length,2,'later overdue timer must not detach the newly opened original worker');
 }finally{f.close();}
});

test('retired document cannot reopen a worker on later foreground events',()=>{
 const f=fixture();f.close();f.win.dispatchEvent(new Event('focus'));f.doc.dispatchEvent(new Event('visibilitychange'));assert.equal(f.workers.length,1);
});
