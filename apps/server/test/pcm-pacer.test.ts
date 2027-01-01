import test from 'node:test';
import assert from 'node:assert/strict';
import {PcmPacer} from '../src/runtime/pcm-pacer.ts';
test('pacer enforces rate, packet bound, elapsed delivery and abortable backpressure',async()=>{
  const controller=new AbortController(),pacer=new PcmPacer();
  await assert.rejects(pacer.admit(1,0,controller.signal));
  await assert.rejects(pacer.admit(48001,48000,controller.signal));
  const start=performance.now();for(let i=0;i<17;i++)await pacer.admit(4800,48000,controller.signal);
  assert.ok(performance.now()-start>=75,'lookahead must be paced, not dumped');
  const pending=pacer.admit(4800,48000,controller.signal);controller.abort();await assert.rejects(pending);
});

test('the interactive budget is abortable and ordinary playback keeps its original lookahead',async()=>{
 for(const mode of ['ordinary','interactiveDesktop']as const){
  const pacer=new PcmPacer(mode),controller=new AbortController();
  await pacer.admit(24000,48000,controller.signal);
  const packet=pacer.admit(4800,48000,controller.signal);
  // Let both transport queues drain before interrupting the longer
  // backpressure wait. An ordinary reply is already admitted by then.
  setImmediate(()=>setImmediate(()=>setImmediate(()=>controller.abort())));
  if(mode==='interactiveDesktop')await assert.rejects(packet,{name:'AbortError'});
  else await packet;
 }
});

test('a queued two-hop Stop is observed before the first packet and before resuming a delayed provider',async()=>{
 for(const first of [true,false]){
  const controller=new AbortController(),pacer=new PcmPacer();
  if(!first)await pacer.admit(480,48000,controller.signal);
  setImmediate(()=>setImmediate(()=>controller.abort()));
  await assert.rejects(pacer.admit(480,48000,controller.signal),{name:'AbortError'});
 }
});
