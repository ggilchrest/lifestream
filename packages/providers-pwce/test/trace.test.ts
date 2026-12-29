import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {PwceTraceQueue} from '../src/trace.ts';
import type {PwceGatewayClient} from '../src/client.ts';

const event=()=>({version:'1.0.0',classification:'operational',durationMs:35,outcome:'completed',
  reason:'ok',correlationId:randomUUID(),sessionRef:randomUUID()});
function fixture(capacity=4) {
  const calls:Record<string,unknown>[]=[];
  let current=true,hold:Promise<void>|undefined,fail=false;
  const client={request:async (body:Record<string,unknown>)=>{
    calls.push(body);
    if(hold)await hold;
    if(fail)throw Error('private content');
    return {...body,traceBatchRef:randomUUID(),acceptedEventCount:(body.events as unknown[]).length,custody:"pwce_bounded_development"};
  }} as unknown as PwceGatewayClient;
  const queue=new PwceTraceQueue(client,{worldRef:'test',executionEnvironmentRef:'test',authorityContextRef:'a',
    authorityExpiresAt:new Date(Date.now()+60000).toISOString(),sessionId:'session',principalRef:'agent',environmentId:'environment',
    siteRef:'home.one',participantRefs:['one'],audienceRef:'private'},()=>current,{capacity});
  return {queue,calls,revoke:()=>{current=false;},fail:()=>{fail=true;},hold:(gate:Promise<void>)=>{hold=gate;}};
}
test('a trace batch is bounded, independent of the foreground and contains only reviewed fields',async()=>{
  const {queue,calls}=fixture();
  const input=event(),id=input.correlationId;
  assert.equal(queue.offer(input),true);input.reason='private';
  assert.equal(queue.offer(event()),true);
  assert.equal(calls.length,0);
  await queue.flush();
  assert.equal(calls.length,1);
  assert.equal(calls[0]?.operation,'trace.publish');
  assert.equal(calls[0]?.correlationId,id);
  assert.equal((calls[0]?.events as unknown[]).length,2);
  assert.ok(!JSON.stringify(calls[0]?.events).includes('private'));
  assert.equal(queue.stats().accepted,2);
  queue.close();
});
test('content, link, malformed identity and extra keys never reach the transport',async()=>{
  const {queue,calls}=fixture();
  for(const injection of [{link:'local'},{prompt:'private'},{rawMediaRef:'example'},{reason:'unlisted'},{durationMs:-1},
    {durationMs:0.01},{version:'2.0.0'},{classification:'private'},{correlationId:'link'},{sessionRef:'not-opaque'},{access:'sensitive'}])
    assert.equal(queue.offer({...event(),...injection}),false);
  await queue.flush();assert.equal(calls.length,0);
  assert.equal(queue.stats().dropped,11);queue.close();
});
test('full queue, authority loss and failure are counted without retry or delayed dispatch',async()=>{
  const f=fixture(1),blocking=Promise.withResolvers<void>();f.hold(blocking.promise);
  assert.ok(f.queue.offer(event()));
  assert.equal(f.queue.offer(event()),false);
  await new Promise<void>(r=>setImmediate(r));
  assert.equal(f.calls.length,1);
  assert.equal(f.queue.offer(event()),false);
  f.revoke();blocking.resolve();
  await f.queue.flush();
  assert.equal(f.queue.stats().dropped,3);
  assert.equal(f.queue.offer(event()),false);
  f.queue.close();
  const g=fixture();g.fail();g.queue.offer(event());await g.queue.flush();
  assert.equal(g.queue.stats().dropped,1);assert.equal(g.calls.length,1);g.queue.close();
});
