import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {TextProgress} from '../src/runtime/text-progress.ts';

function fixture(){
 const ledger=new TextProgress(),requestId=randomUUID(),interactionId=randomUUID(),emitted:number[]=[];
 let current=true;
 const owner={actorId:randomUUID(),sessionId:randomUUID(),contextRef:randomUUID()};
 const stop=new AbortController();
 const stream=ledger.reserve(owner,requestId,()=>current,()=>stop.abort());
 const body={version:1,interactionId,requestId,operation:'received',through:5};
 stream.start(interactionId,value=>emitted.push(value));
 return {owner,body,stream,ledger,stop,emitted,change:()=>current=false};
}
test('stop retires every later unacknowledged suffix even when the HTTP disconnect is delayed',async()=>{
 const {ledger,owner,stream,body,stop,emitted}=fixture();
 stream.offer(5);assert.equal(ledger.report(owner,body),true);
 stream.offer(8);
 const pending=stream.settle(stop.signal);
 assert.ok(ledger.report(owner,{...body,operation:'stop'}));
 assert.equal(await pending,false);
 assert.equal(ledger.report(owner,{...body,through:8}),false);
 assert.ok(stop.signal.aborted);assert.deepEqual(emitted,[5]);
});
test('only current same-session, same-generation receipts for actual emitted boundaries can advance',async()=>{
 const {ledger,owner,stream,body,stop,emitted,change}=fixture();
 stream.offer(5);stream.offer(9);
 for(const key of Object.keys(owner))assert.equal(ledger.report({...owner,[key]:randomUUID()},body),false);
 for(const other of [{requestId:randomUUID()},{interactionId:randomUUID()},{through:1},{through:10},{version:2},{text:'invalid'}])
  assert.equal(ledger.report(owner,{...body,...other}),false);
 assert.ok(ledger.report(owner,body));assert.ok(ledger.report(owner,body));
 const pending=stream.settle(stop.signal);
 assert.ok(ledger.report(owner,{...body,through:9}));
 assert.equal(await pending,true);assert.deepEqual(emitted,[5,9]);
 assert.equal(ledger.report(owner,body),false);
 stream.offer(11);change();
 assert.equal(ledger.report(owner,{...body,through:11}),false);
 stream.retire();
 assert.equal(ledger.report(owner,{...body,operation:'stop'}),false);
 assert.deepEqual(emitted,[5,9]);
});
test('a buffered stream may settle only at provider completion, and a closed owner cannot receive a late receipt',async()=>{
 const {ledger,owner,stream,body,stop,emitted}=fixture();
 stream.offer(5);
 assert.equal(await stream.settle(stop.signal),true);
 assert.deepEqual(emitted,[]);stream.retire();
 assert.equal(ledger.report(owner,body),false);
});
