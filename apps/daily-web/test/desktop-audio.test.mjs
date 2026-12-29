import {test} from 'node:test';
import assert from 'node:assert/strict';
import {refreshPlaybackStatus,installDesktopSound} from '../owners/desktop-audio.js';

function clock(){
 const jobs=new Map(),sent=[];
 let at=0,id=0;
 const win={performance:{now:()=>at},setTimeout(fn,ms){jobs.set(++id,{fn,ms});return id;},clearTimeout(n){jobs.delete(n);}};
 const port=Object.assign(new EventTarget(),{postMessage:data=>sent.push(data)});
 const sample=durationMs=>port.dispatchEvent(new MessageEvent('message',{data:{type:'audioBufferSize',durationMs}}));
 const tick=()=>{
  assert.equal(jobs.size,1);
  const [n,{fn,ms}]=[...jobs][0];
  assert.ok(ms>=10&&ms<=40);jobs.delete(n);at+=ms;fn();
 };
 const audio=Object.assign(new EventTarget(),{state:'running'});
 return {port,win,sample,tick,sent,jobs,audio,reset(){at+=500;}};
}

test('a full playback queue is checked promptly until drained without changing decoder admission',()=>{
 const c=clock();
 const dispose=refreshPlaybackStatus(c.win,c.audio,c.port);
 c.sample(60);c.sample(null);c.sample(NaN);c.sample(-10);assert.equal(c.jobs.size,0);
 c.sample(80);c.sample(80);c.tick();
 assert.deepEqual(c.sent,[{type:'getBufferSize'}]);
 assert.equal(c.jobs.size,0,'No outstanding request can build a second timer.');
 c.sample(80);c.tick();assert.equal(c.sent.length,2);
 c.sample(60);assert.equal(c.jobs.size,0);
 c.sample(270);assert.equal(c.jobs.size,1);
 c.sample(40);assert.equal(c.jobs.size,0);
 c.sample(80);dispose();dispose();assert.equal(c.jobs.size,0);
 c.sample(80);assert.equal(c.jobs.size,0);
});
test('a permanently full or suspended worklet cannot produce an unbounded control loop',()=>{
 const c=clock();
 const dispose=refreshPlaybackStatus(c.win,c.audio,c.port);
 for(let i=0;i<200;i++){c.sample(270);if(c.jobs.size)c.tick();}
 assert.ok(c.sent.length>=2&&c.sent.length<=16);
 c.reset();c.sample(80);assert.equal(c.jobs.size,1);
 c.audio.state='suspended';c.audio.dispatchEvent(new Event('statechange'));
 assert.equal(c.jobs.size,0);
 c.sample(80);assert.equal(c.jobs.size,0);
 c.audio.state='running';c.sample(80);assert.equal(c.jobs.size,1);
 c.audio.state='closed';c.audio.dispatchEvent(new Event('statechange'));
 assert.equal(c.jobs.size,0);
 dispose();
});
test('a silent viewer has no playback observer and cannot start a decoder',async()=>{
 let calls=0;
 class AudioWorklet{async addModule(){calls++;}}
 class AudioWorkletNode{}
 const win={AudioWorklet,AudioWorkletNode};
 const stop=installDesktopSound(win,false,()=>assert.fail('unexpected permission'));
 assert.equal(win.AudioWorkletNode,AudioWorkletNode);
 await assert.rejects(new AudioWorklet().addModule('data:text/javascript;charset=utf-8,invalid'));
 assert.equal(calls,0);stop();
});


test('the playback monitor cannot install for an unverified module or attach after withdrawal',()=>{
 let calls=0;
 class AudioWorklet{async addModule(){}}
 class AudioWorkletNode{constructor(){calls++;}}
 const win={AudioWorklet,AudioWorkletNode};
 const stop=installDesktopSound(win,true,()=>{});
 const candidate={audioWorklet:new AudioWorklet()};
 assert.throws(()=>new win.AudioWorkletNode(candidate,'audio-frame-processor'),/not admitted/);
 stop();
 assert.throws(()=>new win.AudioWorkletNode(candidate,'audio-frame-processor'),/not admitted/);
 assert.equal(calls,0);
});

test('an interrupted output is retired once without starting a suspended browser or reviving old sound',async()=>{
 const {watchPlaybackLifetime}=await import('../owners/desktop-audio.js');
 for(const fault of ['interrupted','suspended','closed','processorerror','retired']){
  const context=Object.assign(new EventTarget(),{state:'suspended'}),node=new EventTarget();
  const reports=[];
  const stop=watchPlaybackLifetime(context,node,reason=>reports.push(reason));
  const state=next=>{context.state=next;context.dispatchEvent(new Event('statechange'));};
  state('suspended');assert.deepEqual(reports,[],'wait for the initial audio gesture');
  state('running');state('running');assert.deepEqual(reports,[]);
  if(fault==='retired')stop();
  else if(fault==='processorerror')node.dispatchEvent(new Event('processorerror'));
  else state(fault);
  state('running');state('suspended');node.dispatchEvent(new Event('processorerror'));stop();stop();
  assert.deepEqual(reports,fault==='retired'?[]:[fault==='processorerror'?'decoder':'interrupted']);
 }
});

test('an output delay warning only follows the active audio owner and never exposes device information',async()=>{
 const {watchPlaybackLifetime}=await import('../owners/desktop-audio.js');
 const context=Object.assign(new EventTarget(),{state:'suspended',outputLatency:.25});
 const port=new EventTarget(),node=Object.assign(new EventTarget(),{port});
 const alerts=[],lost=[];
 const end=watchPlaybackLifetime(context,node,r=>lost.push(r),(...args)=>alerts.push(args));
 const measure=ms=>{
  context.outputLatency=ms/1000;
  port.dispatchEvent(new MessageEvent('message',{data:{type:'audioBufferSize',durationMs:32}}));
 };
 measure(165);assert.deepEqual(alerts,[]);
 context.state='running';context.dispatchEvent(new Event('statechange'));
 assert.deepEqual(alerts,[[true]]);
 measure(160);measure(NaN);measure(0);measure(-50);
 assert.deepEqual(alerts,[[true]],'an unavailable estimate must never claim recovery');
 measure(100);measure(8);assert.deepEqual(alerts,[[true],[false]]);
 context.outputLatency=.19;context.dispatchEvent(new Event('sinkchange'));
 assert.deepEqual(alerts,[[true],[false],[true]]);assert.deepEqual(lost,[]);
 context.state='interrupted';context.dispatchEvent(new Event('statechange'));
 context.state='running';measure(28);end();
 assert.deepEqual(lost,['interrupted']);assert.equal(alerts.length,3);
});
