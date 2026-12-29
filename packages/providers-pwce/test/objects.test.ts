import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {PwceObjectClient} from '../src/objects.ts';
import {objectFixture,siteRef,capture,selector} from './fixtures/objects.ts';
import {PWCE_OBJECT_BUNDLE as contract} from '../src/object-bundle.ts';

async function open(t:any){
 const f=objectFixture(),client=new PwceObjectClient(f.options);
 const session=await client.connect({identity:f.identity,siteRef,current:f.current});
 t.after(()=>session.close());
 return {...f,client,session};
}

test('stored reads use the qualified item and never send dispatcher credentials or start a frame',async t=>{
 const f=await open(t);
 const matches=await f.session.match('tool');
 assert.deepEqual(matches.candidates,[f.item]);
 const seen=await f.session.locate(f.item.itemRef,1000);
 assert.equal(seen.state,'unavailable');
 assert.deepEqual(seen.sightings,[]);
 assert.ok(f.calls.every(c=>!c.trusted));
 assert.equal(f.calls.filter(c=>c.body?.operation==='effect.propose').length,0);
 const previous=f.calls.length;
 await assert.rejects(f.session.locate('other',10));assert.equal(f.calls.length,previous);
 f.state.current=false;
 await assert.rejects(f.session.match('tool'));assert.equal(f.calls.length,previous);
});

test('drifted profiles, extra fields and altered response scope cannot enter the consumer',async()=>{
 for(const field of ['pin','echo','extra','target','authority','profile']){
  const f=objectFixture();
  f.state.pin=field!=='pin';
  f.state.tamper=value=>{
    if(field==='echo')value.endpointRef='other';
    if(field==='extra')value.result.mediaBytes='x';
    if(field==='target')value.result.sources[0].spaceRef='other';
    if(field==='authority')value.authorityContextRef=randomUUID();
    if(field==='profile')value.result.profileRef='other';
    return value;
  };
  await assert.rejects(new PwceObjectClient(f.options).connect({identity:f.identity,siteRef,current:f.current}));
  assert.ok(f.calls.every(c=>!c.trusted));
 }
});

test('an altered proposal is refused, and a lost approval result is checked without resending the effect',async t=>{
 const f=await open(t);
 f.state.tamper=v=>v.operation==='effect.propose'?{...v,result:{...v.result,requestDigest:'a'.repeat(64)}}:v;
 await assert.rejects(f.session.propose(capture,randomUUID()));
 f.state.tamper=v=>v;
 const review=await f.session.propose(capture,randomUUID());
 const approvalRef=randomUUID();
 const changed={...review,expiresAt:new Date(Date.now()+86400000).toISOString()};
 await assert.rejects(f.session.approve(changed,approvalRef));
 assert.equal(f.state.contact,0);
 f.state.drop=true;
 await assert.rejects(f.session.approve(review,approvalRef));
 assert.equal(f.state.contact,1);
 await assert.rejects(f.session.approve(review,approvalRef));
 const result=await f.session.status(review);
 assert.equal(result.state,'completed');assert.equal(result.output!.capability,capture.capability);
 assert.equal(f.state.contact,1);
 assert.equal(f.calls.filter(row=>row.trusted).length,1);
 assert.ok(f.calls.every(row=>row.trusted===(row.path===contract.routes.dispatch)));
 assert.doesNotMatch(JSON.stringify(f.calls.map(row=>row.body)),/token|trusted\.fixture/);
});

test('a watch rereads only the same selector on invalidation and closes with its owner',async t=>{
 const f=await open(t);
 const mutable=structuredClone(selector);
 const watch=await f.session.watch(mutable);
 mutable.externalEntityId='other';
 assert.equal(watch.reading?.items[0]?.value,'first');
 f.state.reading='second';
 await watch.poll();assert.equal(watch.reading?.items[0]?.value,'first');
 f.state.invalidated=true;
 await watch.poll();assert.equal(watch.reading?.items[0]?.value,'second');
 const reads=f.calls.filter(c=>c.body?.operation==='context.query');
 assert.equal(reads.length,2);assert.ok(reads.every(c=>c.body?.externalEntityId==='sensor.one'));
 f.state.current=false;
 await assert.rejects(watch.poll());assert.equal(watch.reading,null);
 await f.session.close();
 assert.ok(f.calls.some(c=>c.body?.operation==='watch.release'));
});

test('late capture and reinterpretation cannot survive context change and owner close',async t=>{
 const f=await open(t);
 const p=await f.session.propose(capture,randomUUID());
 f.state.hook=async operation=>{if(operation==='effect.dispatch')f.state.current=false;};
 await assert.rejects(f.session.approve(p,randomUUID()));
 await f.session.close();
 assert.equal(f.state.contact,1);
 assert.ok(f.calls.some(row=>row.body?.operation==='effect.cancel'));
});

test('read-only selections do not gain actions just because the producer advertises them',async t=>{
 const f=objectFixture();
 const session=await new PwceObjectClient({...f.options,enabled:['item.lookup']}).connect({identity:f.identity,siteRef,current:f.current});
 t.after(()=>session.close());
 assert.deepEqual(session.catalog.permitted,['item.lookup']);
 assert.deepEqual(session.catalog.sources,[]);
 await assert.rejects(session.propose(capture,randomUUID()));
 await assert.rejects(session.watch(selector));
 assert.equal(f.calls.filter(c=>c.path===contract.routes.dispatch).length,0);
});

test('a fresh check for a move bypasses a valid cached observation and cannot extend a withdrawn scope',async t=>{
 const f=await open(t);
 const watch=await f.session.watch(selector);
 f.state.reading='second';
 const value=await watch.requery();
 assert.equal(value?.items[0]?.value,'second');
 assert.equal(f.calls.filter(c=>c.body?.operation==='context.query').length,2);
 f.state.hook=async code=>{if(code==='context.query')f.state.current=false;};
 await assert.rejects(watch.requery());
 assert.equal(watch.reading,null);
});
