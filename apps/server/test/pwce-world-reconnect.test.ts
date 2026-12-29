import test from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as pause} from 'node:timers/promises';
import {randomUUID} from 'node:crypto';
import {PwceWorldContext} from '../src/composition/pwce-world.ts';
import {EXPECTED_PWCE_ARTIFACTS,EXPECTED_PWCE_GENERATED_CLIENT_SHA256,EXPECTED_PWCE_PROFILE} from '@lifestream/providers-pwce';

const operations=['context.getPreparedInputs','context.query','evidence.get','events.subscribe','authority.evaluate','authority.authorizeDispatch',
  'authority.getGrants','capabilities.getSnapshot','capabilities.invoke','capabilities.getInvocation','trace.publish','health.get'];
async function until(check:()=>boolean,limit=1500){
  const deadline=performance.now()+limit;
  while(!check()&&performance.now()<deadline)await pause(4);
  assert.ok(check(),'bounded observation timed out');
}
function fixture(t:any,{sites=['home.one'],trace=false,budget=500,monotonic=()=>performance.now()}={}){
  const profile={endpoint:'http://qualified.synthetic.invalid',executionEnvironmentRef:'test' as const,worldRef:'world.test',
    siteRefs:sites,lifestreamEnvironmentId:'test',principalRef:'agent.fixture',tokenSecretRef:'none',timeoutMs:budget,
    maximumPromptBytes:8192,operationalTrace:trace};
  const requests:any[]=[],streams=new Map<string,ReadableStreamDefaultController<Uint8Array>>(),log:any[]=[];
  const state={reachable:true,current:true,secondary:true,shortSite:'',revision:1,downstream:false,refused:false,invalidations:0,
    async hold(_body:any){},trace:false};
  const frame=(event:any)=>new TextEncoder().encode('id: '+event.cursor+'\nevent: '+event.type+'\ndata: '+JSON.stringify(event)+'\n\n');
  function change(cursor:number,live=true,kind='context.invalidated'){
    state.revision++;
    const item={eventId:randomUUID(),cursor:String(cursor),type:kind,sourceRevision:String(cursor),
      affectedRef:'home.one::sensor.fixture',watch:{siteRefs:['home.one'],principalRefs:[]},occurredAt:new Date().toISOString(),
      correlationId:randomUUID(),reason:'changed'};
    log.push(item);
    if(live)streams.get('home.one')?.enqueue(frame(item));
  }
  const original=globalThis.fetch;
  t.mock.method(globalThis,'fetch',async(url:string,init:RequestInit={})=>{
    const path=new URL(String(url));
    if(path.origin!==profile.endpoint)return original(url,init);
    if(path.pathname.endsWith('/profile'))return Response.json({...EXPECTED_PWCE_PROFILE,schemaStatus:'published',operationCatalog:operations.map(operation=>({operation}))});
    if(path.pathname.endsWith('/bundle'))return Response.json({bundleId:EXPECTED_PWCE_PROFILE.bundleId,bundleVersion:'1.0.0',bundleDigest:EXPECTED_PWCE_PROFILE.schemaDigest,
      artifacts:EXPECTED_PWCE_ARTIFACTS,generatedClient:{path:'src/gateway/generated-client.js',sha256:EXPECTED_PWCE_GENERATED_CLIENT_SHA256}});
    const body=init.body?JSON.parse(String(init.body)):Object.fromEntries(path.searchParams);
    const op=path.pathname.split('/').at(-1);
    requests.push({op,...body});
    const denied=()=>Response.json({error:{code:'authority_context_invalidated'}},{status:401});
    if(op==='authority'){
      if(!state.secondary&&body.siteRefs.includes('home.two'))return denied();
      return Response.json({authorityContextRef:randomUUID(),siteRefs:body.siteRefs,expiresAt:new Date(Date.now()+60000).toISOString()});
    }
    if(!state.reachable)return Response.json({error:{code:'unavailable'}},{status:503});
    if(state.refused)return denied();
    if(op==='events'){
      const stream=new ReadableStream<Uint8Array>({
        start(controller){streams.set(body.siteRef,controller);controller.enqueue(new TextEncoder().encode(': gateway-replay\n\n'));},
        cancel(){streams.delete(body.siteRef);}
      });
      return new Response(stream,{headers:{'content-type':'text/event-stream'}});
    }
    const metadata={profileId:'pwce-agent-gateway.v1',profileVersion:'1.0.0',siteRef:body.siteRef,worldRef:body.worldRef,
      executionEnvironmentRef:body.executionEnvironmentRef,requestId:body.requestId,correlationId:body.correlationId};
    const last=log.at(-1)?.cursor??'0';
    if(body.operation==='events.subscribe'){
      const events=log.filter(x=>Number(x.cursor)>Number(body.afterCursor)&&x.watch.siteRefs.includes(body.siteRef));
      await state.hold(body);
      return Response.json({...metadata,principalRef:profile.principalRef,events,nextCursor:last,hasMore:false,resyncRequired:false});
    }
    if(body.operation==='trace.publish'){
      await state.hold(body);state.trace=true;
      return Response.json({...metadata,traceBatchRef:randomUUID(),acceptedEventCount:body.events.length,traceNamespace:body.traceNamespace,custody:'pwce_bounded_development'});
    }
    assert.equal(body.operation,'context.getPreparedInputs');
    const time=new Date().toISOString(),value=state.revision;
    await state.hold(body);
    return Response.json({...metadata,sourceRevision:String(value),evaluatedAt:time,knowledgeState:'known',invalidationCursor:last,sources:[],inputs:[
      {entityRef:body.siteRef+'::sensor.fixture',siteRef:body.siteRef,property:'state',value,knowledgeState:'current',basis:'observed',
       evidenceRefs:['record.fixture'],eventTime:time,recordedAt:time,freshnessMs:state.shortSite===body.siteRef?1600:60000,freshnessState:'current'}]});
  });
  const world=new PwceWorldContext(profile,'synthetic-agent-token',monotonic);
  t.after(()=>world.close());
  const owner={assistantId:randomUUID(),principalId:randomUUID(),sessionId:randomUUID(),endpointId:randomUUID(),
    revision:'revision.fixture',isCurrent:()=>state.current,audienceKnown:true,onInvalidation(){state.invalidations++;}};
  const prepare=()=>world.prepare(owner,new AbortController().signal);
  const readCount=()=>requests.filter(x=>x.operation==='context.getPreparedInputs').length;
  return {state,streams,world,change,prepare,requests,readCount,owner};
}
test('an interrupted stream resumes its actual cursor, fences output and reads fresh before reuse',async t=>{
  const f=fixture(t);
  const old=await f.prepare();
  await until(()=>f.streams.size===1);
  f.change(3);
  await until(()=>!old.isSnapshotCurrent());
  const prior=await f.prepare();
  assert.ok(prior.isSnapshotCurrent());
  f.streams.get('home.one')!.close();
  f.change(8,false);
  await until(()=>!prior.isSnapshotCurrent());
  const fresh=await f.prepare();
  assert.equal(fresh.context.sourceRef,'pwce:prepared-world');
  assert.equal(JSON.parse(fresh.context.content).slices[0].items[0].value,3);
  assert.equal(f.requests.filter(r=>r.op==='authority').length,1);
  assert.equal(f.requests.filter(r=>r.op==='events').at(-1).afterCursor,'3');
  assert.equal(f.readCount(),3);
  f.world.close();await until(()=>f.streams.size===0);
});
test('absence of authority at one site never disables or discloses an unrelated allowed site',async t=>{
  const f=fixture(t,{sites:['home.one','home.two']});f.state.secondary=false;
  const first=await f.prepare();
  assert.equal(first.context.sourceRef,'pwce:prepared-world');
  assert.ok(first.context.content.includes('home.one'));assert.ok(!first.context.content.includes('home.two'));
  assert.ok(JSON.parse(first.context.content).coverage==='partial');
  assert.equal(f.requests.filter(r=>r.operation==='context.getPreparedInputs'&&r.siteRef==='home.two').length,0);
});
test('a loss during an in-flight prepared response does not release any retired values',async t=>{
  const f=fixture(t),ready=Promise.withResolvers<void>(),gate=Promise.withResolvers<void>();
  f.state.hold=async body=>{if(body.operation==='context.getPreparedInputs'){ready.resolve();await gate.promise;}};
  const pending=f.prepare();
  try{
    await ready.promise;
    await until(()=>f.streams.size===1);
    f.streams.get('home.one')!.close();await until(()=>!!f.state.invalidations);
  }finally{gate.resolve();}
  const result=await pending;
  assert.equal(result.context.sourceRef,'pwce:context-unavailable');
  assert.doesNotMatch(result.context.content,/sensor.fixture/);
});
test('a lost binding retires streams after the bounded retry window and local conversation remains available',async t=>{
  const f=fixture(t);
  const old=await f.prepare();await until(()=>f.streams.size===1);
  f.state.reachable=false;
  f.streams.get('home.one')!.close();
  await until(()=>!old.isCurrent());
  const lost=await f.prepare();
  assert.equal(lost.context.sourceRef,'pwce:context-unavailable');
  assert.equal(lost.isCurrent(),true);
  await pause(250);
  assert.ok(f.requests.filter(r=>r.op==='events').length<=4);
  assert.equal(f.requests.filter(r=>r.operation==='capabilities.invoke').length,0);
  f.state.reachable=true;
  const recovered=await f.prepare();
  assert.equal(recovered.context.sourceRef,'pwce:prepared-world');
});
test('opted-in traces use a separate nonblocking transport and never include the reading',async t=>{
  const f=fixture(t,{trace:true}),gate=Promise.withResolvers<void>();
  f.state.hold=async body=>{if(body.operation==='trace.publish')await gate.promise;};
  try{
    const first=await f.prepare();
    assert.ok(first.isCurrent());
    await until(()=>f.requests.some(r=>r.operation==='trace.publish'));
    assert.ok(!f.state.trace);
    const trace=f.requests.find(r=>r.operation==='trace.publish');
    assert.ok(!JSON.stringify(trace.events).includes('sensor.fixture'));
    assert.equal(trace.events[0].classification,'operational');
  }finally{gate.resolve();}
});

test('losing one subscription during replay retires its earlier ticket even when the old read returns later',async t=>{
  const f=fixture(t),blocked=Promise.withResolvers<void>(),resume=Promise.withResolvers<void>();
  const first=await f.prepare();
  f.state.hold=async body=>{if(body.operation==='events.subscribe'){blocked.resolve();await resume.promise;}};
  const pending=f.prepare();
  try{
    await blocked.promise;
    f.streams.get('home.one')!.close();
    await until(()=>!first.isSnapshotCurrent());
  }finally{resume.resolve();}
  const result=await pending;
  assert.equal(result.context.sourceRef,'pwce:context-unavailable');
  assert.equal(f.requests.some(x=>x.operation==='trace.publish'),false);
  assert.equal(f.readCount(),1,'retired replay cannot start a new read');
  f.state.hold=async()=>{};
  assert.ok((await f.prepare()).isSnapshotCurrent());
  assert.equal(f.readCount(),2,'reconnect must perform a fresh read');
});

test('one broken secondary stream cannot provide a partial answer labelled as complete',async t=>{
  const f=fixture(t,{sites:['home.one','home.two'],budget:140});
  const unblock=Promise.withResolvers<void>();
  f.state.hold=async body=>{if(body.operation==='events.subscribe'&&body.siteRef==='home.two')await unblock.promise;};
  try{
    const result=await f.prepare();
    const data=JSON.parse(result.context.content);
    assert.equal(data.coverage,'partial');
    assert.deepEqual(data.slices.map((x:any)=>x.siteRefs),[['home.one']]);
    assert.ok(result.isSnapshotCurrent());
  }finally{unblock.resolve();}
});

test('one prepared site checks its live owner once per lease read and again at every output boundary',async t=>{
 const f=fixture(t);
 let calls=0;
 f.owner.isCurrent=()=>{calls++;return f.state.current;};
 const lease=await f.prepare();
 assert.equal(lease.context.sourceRef,'pwce:prepared-world');
 calls=0;
 assert.ok(lease.isCurrent());assert.equal(calls,1);
 assert.ok(lease.isSnapshotCurrent());assert.equal(calls,2);
 f.state.current=false;
 assert.equal(lease.isSnapshotCurrent(),false);
 assert.equal(lease.isCurrent(),false);
 f.state.current=true;
 assert.equal(lease.isSnapshotCurrent(),false,'a withdrawn stream requires new authority');
});

test('two requests for the same scope own separate currentness checks even when they share a stream',async t=>{
 const f=fixture(t);
 const first=await f.prepare();
 let current=true;
 const next=await f.world.prepare({...f.owner,isCurrent:()=>current},new AbortController().signal);
 assert.equal(next.context.sourceRef,'pwce:prepared-world');
 assert.ok(next.isCurrent());
 current=false;
 assert.equal(next.isCurrent(),false);
 assert.equal(next.isSnapshotCurrent(),false);
 assert.ok(first.isSnapshotCurrent());
 current=true;f.state.current=false;
 assert.equal(next.isCurrent(),false);
 assert.equal(next.isSnapshotCurrent(),false);
 assert.equal(first.isCurrent(),false);
});

test('refresh an aging subscription between settled turns using the processed cursor, never during output',async t=>{
 let now=0;
 const f=fixture(t,{monotonic:()=>now});
 const pending=()=>{const use=new AbortController();return {use,read:f.world.prepare(f.owner,new AbortController().signal,use.signal)};};
 const first=pending(),lease=await first.read;
 const streams=()=>f.requests.filter(r=>r.op==='events');
 assert.ok(lease.isCurrent());assert.equal(streams().length,1);
 now=25100;
 const overlap=pending(),second=await overlap.read;
 assert.ok(second.isCurrent());assert.ok(lease.isSnapshotCurrent());
 assert.equal(streams().length,1,'a second request cannot cut off an active reply');
 overlap.use.abort();first.use.abort();
 f.change(7);
 await until(()=>!!f.state.invalidations);
 const next=pending();
 const fresh=await next.read;
 assert.equal(fresh.context.sourceRef,'pwce:prepared-world');
 assert.ok(fresh.isCurrent());
 assert.equal(streams().length,2);
 assert.equal(streams()[1].afterCursor,'7');
 assert.equal(f.requests.filter(r=>r.op==='authority').length,1);
 assert.equal(f.readCount(),2,'the old cache cannot supply the new stream');
 assert.equal(lease.isCurrent(),false);
 assert.equal(f.streams.size,1);
 next.use.abort();
});

test('an interrupted rollover cannot publish a former lease or attempt an action',async t=>{
 let now=0;
 const f=fixture(t,{monotonic:()=>now});
 const use=new AbortController();
 const old=await f.world.prepare(f.owner,new AbortController().signal,use.signal);
 assert.ok(old.isSnapshotCurrent());
 use.abort();
 now=22000;f.state.reachable=false;
 const next=await f.world.prepare(f.owner,new AbortController().signal,new AbortController().signal);
 assert.equal(next.context.sourceRef,'pwce:context-unavailable');
 assert.equal(old.isSnapshotCurrent(),false);
 assert.equal(next.isCurrent(),true);
 assert.equal(f.requests.filter(r=>r.operation==='capabilities.invoke').length,0);
 f.state.reachable=true;const fresh=await f.prepare();
 assert.ok(fresh.isCurrent());assert.equal(fresh.context.sourceRef,'pwce:prepared-world');
});

test('a joined host and site check once at admission, then stay live across output and added owners',async t=>{
 const {prepareHostWorld,hostAdmissionCurrent}=await import('../src/runtime/inference.ts');
 const f=fixture(t);
 let calls=0;
 const owner=Object.freeze({...f.owner,isCurrent:()=>{calls++;return f.state.current;}});
 const input={assistantId:owner.assistantId,runtimeSelfContext:{} as any,isCurrent:owner.isCurrent,
  prepareWorld:(signal:AbortSignal)=>f.world.prepare(owner,signal)};
 await prepareHostWorld(input,new AbortController().signal);
 calls=0;
 assert.ok(input.isCurrent());assert.equal(calls,1);
 assert.ok(hostAdmissionCurrent(input));assert.equal(calls,2);
 const previous=input.isCurrent;
 input.isCurrent=()=>false;
 assert.equal(hostAdmissionCurrent(input),false,'a later owner is binding');
 input.isCurrent=previous;
 f.state.current=false;
 assert.equal(hostAdmissionCurrent(input),false);
 assert.equal(input.isCurrent(),false);
});

test('a different turn guard cannot be skipped by a shared channel or an unrelated provider',async t=>{
 const {prepareHostWorld,hostAdmissionCurrent}=await import('../src/runtime/inference.ts');
 const f=fixture(t);
 let allowed=true;
 const owner=Object.freeze({...f.owner});
 const input={assistantId:owner.assistantId,runtimeSelfContext:{} as any,isCurrent:()=>allowed,
  prepareWorld:(signal:AbortSignal)=>f.world.prepare(owner,signal)};
 await prepareHostWorld(input,new AbortController().signal);
 allowed=false;
 assert.equal(input.isCurrent(),false);assert.equal(hostAdmissionCurrent(input),false);
 allowed=true;
 f.state.current=false;
 assert.equal(hostAdmissionCurrent(input),false);
 const untrusted={...input,isCurrent:()=>true,prepareWorld:async()=>({context:{content:'',sourceRef:'test',sourceRevision:'1'},
  isCurrent:()=>true,isSnapshotCurrent:()=>false})};
 await prepareHostWorld(untrusted,new AbortController().signal);
 assert.equal(hostAdmissionCurrent(untrusted),false);
});

test('a provider change and a guard installed during admission both fence the original host turn',async t=>{
 const {prepareHostWorld,hostAdmissionCurrent}=await import('../src/runtime/inference.ts');
 const f=fixture(t);
 let provider=true,switchScope=false;
 const owner=Object.freeze({...f.owner,providerCurrent:()=>provider,isCurrent:()=>{
   if(switchScope)input.isCurrent=()=>false;
   return true;
 }});
 const input={assistantId:owner.assistantId,runtimeSelfContext:{} as any,isCurrent:owner.isCurrent,
  prepareWorld:(signal:AbortSignal)=>f.world.prepare(owner,signal)};
 await prepareHostWorld(input,new AbortController().signal);
 assert.ok(hostAdmissionCurrent(input));
 const original=input.isCurrent;
 switchScope=true;
 assert.equal(hostAdmissionCurrent(input),false);
 switchScope=false;input.isCurrent=original;
 provider=false;
 assert.equal(hostAdmissionCurrent(input),false);
 assert.equal(input.isCurrent(),false);
});

test('voice can continue locally when a current observation is about to expire and other sites stay independent',async t=>{
 const near=fixture(t);
 near.state.shortSite='home.one';
 const spoken=Object.freeze({...near.owner,spoken:true});
 const read=await near.world.prepare(spoken,new AbortController().signal);
 assert.equal(read.context.sourceRef,'pwce:context-unavailable');
 assert.equal(read.context.sourceRevision,'insufficient_lifetime');
 assert.ok(read.isSnapshotCurrent());
 assert.doesNotMatch(read.context.content,/home\.one|sensor\.fixture|record\.fixture/);
 const typed=await near.prepare();
 assert.equal(typed.context.sourceRef,'pwce:prepared-world','typed preparation has a separate output path');
 near.state.current=false;assert.equal(read.isSnapshotCurrent(),false);
});

test('a short-lived observation cannot enter voice context or hide a different qualified site',async t=>{
 const f=fixture(t,{sites:['home.one','home.two']});
 f.state.shortSite='home.one';
 const read=await f.world.prepare(Object.freeze({...f.owner,spoken:true}),new AbortController().signal);
 assert.ok(read.isSnapshotCurrent());
 assert.equal(read.context.sourceRef,'pwce:prepared-world');
 const body=JSON.parse(read.context.content);
 assert.equal(body.coverage,'partial');
 assert.equal(body.slices.length,1);assert.deepEqual(body.slices[0].siteRefs,['home.two']);
 assert.ok(!read.context.content.includes('home.one'));
 f.state.current=false;assert.equal(read.isCurrent(),false);
});
