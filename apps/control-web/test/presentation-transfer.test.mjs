import test from 'node:test';
import assert from 'node:assert/strict';
import {readResourceBody,createPresentationLoadDeadline} from '../presentation-transfer.js';
const body=chunks=>new Response(new ReadableStream({start(c){for(const chunk of chunks)c.enqueue(chunk);c.close();}}));
test('bounded resource read returns only exact size, actual byte progress and intact bytes',async()=>{
 const a=new Uint8Array(1024*1024).fill(7),b=new Uint8Array(123).fill(17),observed=[];
 const bytes=await readResourceBody(body([a,b]),{bytes:a.length+b.length,onProgress:(...p)=>observed.push(p)},new AbortController().signal,()=>true);
 assert.deepEqual(new Uint8Array(bytes).slice(-123),b);assert.equal(bytes.byteLength,a.length+b.length);
 assert.deepEqual(observed,[[a.length,a.length+b.length],[a.length+b.length,a.length+b.length]]);
 for(const size of [a.length-1,a.length+1])await assert.rejects(readResourceBody(body([a]),{bytes:size,onProgress:()=>{}},undefined,()=>true),/size changed/);
});
test('read cancels on currentness loss and explicit abort before returning bytes',async()=>{
 const controller=new AbortController(),stream=body([new Uint8Array(1024*1024),new Uint8Array(1)]);let current=true;
 await assert.rejects(readResourceBody(stream,{bytes:1024*1024+1,onProgress:()=>current=false},controller.signal,()=>current),/owner changed/);
 const abort=new AbortController();abort.abort();await assert.rejects(readResourceBody(body([new Uint8Array(1)]),{bytes:1,onProgress:()=>assert.fail()},abort.signal,()=>true),{name:'AbortError'});
});
test('only meaningful progress extends initial thirty-second watchdog, and overall cap remains finite',t=>{
 t.mock.timers.enable({apis:['setTimeout']});let current=true;
 const item={manifest:{resources:[{bytes:64*1024*1024}]}};const controller=new AbortController(),reported=[];
 const d=createPresentationLoadDeadline(controller,[item],{current:()=>current,onProgress:(...args)=>reported.push(args)});
 try{t.mock.timers.tick(29000);d.progress(1024*1024,item.manifest.resources[0].bytes);t.mock.timers.tick(29000);assert(!controller.signal.aborted);d.progress(2*1024*1024,item.manifest.resources[0].bytes);t.mock.timers.tick(29000);assert(!controller.signal.aborted);d.progress(3*1024*1024,item.manifest.resources[0].bytes);t.mock.timers.tick(7000);assert(controller.signal.aborted);assert(d.timedOut);assert.equal(reported.length,3);}finally{d.dispose();}
});
test('stalled transfer, small resource, and owner retirement retain bounds',t=>{
 t.mock.timers.enable({apis:['setTimeout']});const item={manifest:{resources:[{bytes:64*1024*1024}]}};
 for(const [items,retire] of [[[item],false],[[],false],[[item],true]]){const controller=new AbortController(),d=createPresentationLoadDeadline(controller,items,{current:()=>!retire,onProgress:()=>{}});try{if(retire)d.progress(1024*1024,64*1024*1024);else t.mock.timers.tick(30000);assert(controller.signal.aborted);assert.equal(d.timedOut,!retire);}finally{d.dispose();}}
});
