import test from "node:test";
import assert from "node:assert/strict";
import { PwceContextSession } from "../src/context-session.ts";
import { EXPECTED_PWCE_ARTIFACTS, EXPECTED_PWCE_GENERATED_CLIENT_SHA256, EXPECTED_PWCE_PROFILE, PwceGatewayClient } from "../src/client.ts";

const operations = ["context.getPreparedInputs", "context.query", "evidence.get", "events.subscribe", "authority.evaluate", "authority.authorizeDispatch", "authority.getGrants", "capabilities.getSnapshot", "capabilities.invoke", "capabilities.getInvocation", "trace.publish", "health.get"];
function fixture(maxBytes = 262144) {
  const now = new Date().toISOString();
  const scope = { worldRef: "world.fixture", executionEnvironmentRef: "replay" as const, authorityContextRef: "authority.fixture", authorityExpiresAt: new Date(Date.now() + 60_000).toISOString(), siteRef: "home.one", principalRef: "agent.one", sessionId: "session.one", environmentId: "lifestream.test", assistantRef: "assistant.one", endpointRef: "endpoint.one", participantRefs: ["participant.one"], audienceRef: "audience.one" };
  const events: Record<string, unknown>[] = [], calls: Record<string, unknown>[] = [];
  let current = true;
  const controls: { intercept?: (request: Record<string, unknown>, response: Record<string, unknown>) => unknown; replayError?: string; stream?: ReadableStream<Uint8Array> } = {};
  const client = new PwceGatewayClient({ baseUrl: "http://fixture", token: "synthetic-session-token", fetchImpl: async (url, init) => {
    if (String(url).endsWith("profile")) return Response.json({ ...EXPECTED_PWCE_PROFILE, schemaStatus: "published", operationCatalog: operations.map(operation => ({ operation })) });
    if (String(url).endsWith("bundle")) return Response.json({ bundleId: EXPECTED_PWCE_PROFILE.bundleId, bundleVersion: EXPECTED_PWCE_PROFILE.bundleVersion, bundleDigest: EXPECTED_PWCE_PROFILE.schemaDigest, artifacts: EXPECTED_PWCE_ARTIFACTS, generatedClient: { path: "src/gateway/generated-client.js", sha256: EXPECTED_PWCE_GENERATED_CLIENT_SHA256 } });
    if (String(url).includes("/events?")) return new Response(controls.stream, { headers: { "Content-Type": "text/event-stream" } });
    const input = JSON.parse(String(init?.body)); calls.push(input);
    const metadata = { profileId: EXPECTED_PWCE_PROFILE.profileId, profileVersion: EXPECTED_PWCE_PROFILE.profileVersion, requestId: input.requestId, correlationId: input.correlationId, worldRef: input.worldRef, executionEnvironmentRef: input.executionEnvironmentRef };
    let response: Record<string, unknown>;
    if (input.operation === "events.subscribe") {
      if (controls.replayError) return Response.json({ error: { code: controls.replayError } }, { status: 401 });
      response = { ...metadata, siteRef: scope.siteRef, principalRef: scope.principalRef, events: events.filter(event => Number(event.cursor) > Number(input.afterCursor)), nextCursor: String(events.length), hasMore: false, resyncRequired: false };
    } else if (input.operation === "evidence.get") response = { ...metadata, status: "unknown", reason: "evidence_not_found" };
    else response = { ...metadata, siteRef: scope.siteRef, sourceRevision: `revision.${events.length}`, revision: `revision.${events.length}`, evaluatedAt: now, invalidationCursor: String(events.length), knowledgeState: "known", inputs: [{ entityRef: "home.one::sensor.flag", property: "state", siteRef: scope.siteRef, knowledgeState: "current", basis: "observed", evidenceRefs: ["observation.one"], value: false, eventTime: now, recordedAt: now, sourceRef: "source.one", freshnessMs: 60_000, freshnessState: "current", revision: 1, limitations: [] }], sources: [], hasMore: false, limitations: [] };
    await controls.intercept?.(input, response);
    return Response.json(response);
  } });
  const addEvent = () => { const cursor = String(events.length + 1); const event = { eventId: `event.${cursor}`, type: "context.invalidated", cursor, sourceRevision: cursor, affectedRef: "home.one::sensor.flag", watch: { siteRefs: ["home.one"], principalRefs: [] }, reason: "observation_accepted", occurredAt: now, correlationId: "correlation.event" }; events.push(event); return event; };
  const session = new PwceContextSession(client, scope, { isCurrent: () => current, maximumAgeMs: 30_000, maxBytes });
  return { session, client, scope, calls, controls, addEvent, changeOwner: () => { current = false; } };
}

test("mapped prepared reads reuse cache only after a fresh scoped authority replay check", async () => {
  const f = fixture(); const first = await f.session.getPreparedInputs(), second = await f.session.getPreparedInputs();
  assert.equal(first.value.items[0]?.value, false); assert.equal(second.isCurrent(), true);
  assert.equal(f.calls.filter(call => call.operation === "context.getPreparedInputs").length, 1);
  assert.equal(f.calls.filter(call => call.operation === "events.subscribe").length, 3);
  for (const call of f.calls) { assert.equal(call.audienceRef, "audience.one"); assert.equal(call.executionEnvironmentRef, "replay"); assert.equal(call.authorityContextRef, "authority.fixture"); assert.equal(call.siteRef, "home.one"); }
  f.addEvent(); const refreshed = await f.session.getPreparedInputs();
  assert.equal(first.isCurrent(), false); assert.equal(refreshed.isCurrent(), true);
  assert.equal(f.calls.filter(call => call.operation === "context.getPreparedInputs").length, 2); f.session.close();
});

test("an invalidation during the read rejects its late response without an automatic retry", async () => {
  const f = fixture();
  f.controls.intercept = input => { if (input.operation === "context.getPreparedInputs") { f.addEvent(); delete f.controls.intercept; } };
  await assert.rejects(f.session.getPreparedInputs(), { code: "read_invalidated" });
  assert.equal(f.calls.filter(call => call.operation === "context.getPreparedInputs").length, 1);
  assert.equal(f.session.status().entries, 0);
  assert.equal((await f.session.getPreparedInputs()).isCurrent(), true); f.session.close();
});

test("owner changes and revoked authority cannot return a cached or late scoped result", async () => {
  for (const change of ["owner", "authority"]) {
    const f = fixture(); const first = await f.session.getPreparedInputs();
    if (change === "owner") f.changeOwner(); else f.controls.replayError = "authority_context_invalidated";
    await assert.rejects(f.session.getPreparedInputs()); assert.equal(first.isCurrent(), false); assert.equal(f.session.status().usable, false);
  }
  const f = fixture(); f.controls.intercept = input => { if (input.operation === "context.getPreparedInputs") f.changeOwner(); };
  await assert.rejects(f.session.getPreparedInputs()); assert.equal(f.session.status().entries, 0);
});

test("evidence references are reauthorized on every expansion and never cached as facts", async () => {
  const f = fixture(); const first = await f.session.getEvidence("missing"); const second = await f.session.getEvidence("missing");
  assert.equal(first.value.status, "unknown"); assert.equal(second.isCurrent(), true); assert.equal(f.session.status().entries, 0);
  assert.equal(f.calls.filter(call => call.operation === "evidence.get").length, 2);
  f.addEvent(); await f.session.getPreparedInputs(); assert.equal(first.isCurrent(), false); f.session.close();
});

test("foreign or malformed replay metadata fails closed before any context request", async () => {
  for (const change of [{ principalRef: "other" }, { worldRef: "other" }, { requestId: "other" }, { events: null }, { nextCursor: "invalid" }, { hasMore: true }]) {
    const f = fixture(); f.controls.intercept = (input, response) => { if (input.operation === "events.subscribe") Object.assign(response, change); };
    await assert.rejects(f.session.getPreparedInputs()); assert.equal(f.calls.filter(call => call.operation === "context.getPreparedInputs").length, 0); f.session.close();
  }
});

test("query input cannot replace host authority, operation, site or audience", async () => {
  const f = fixture();
  for (const extra of [{ operation: "capabilities.invoke" }, { authorityContextRef: "other" }, { siteRef: "other" }, { audienceRef: "other" }, { token: "other" }]) await assert.rejects(f.session.queryContext({ mode: "current", ...extra } as any));
  assert.equal(f.calls.length, 0); f.session.close();
});

test("stream invalidations affect the same read cache and ending the stream clears it", async () => {
  const f = fixture(); const lease = await f.session.getPreparedInputs(); const event = f.addEvent();
  let cancelled = false;
  f.controls.stream = new ReadableStream({ start(controller) { controller.enqueue(new TextEncoder().encode(`id: ${event.cursor}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`)); }, cancel() { cancelled = true; } });
  const subscription = f.session.subscribeInvalidations(); assert.deepEqual((await subscription.next()).value, { disposition: "invalidated" }); assert.equal(lease.isCurrent(), false);
  await subscription.return(undefined); assert.equal(cancelled, true); assert.equal(f.session.status().refreshRequired, true); f.session.close();
});

test("cancellation fences an ignored-abort late response without publishing cache data", async () => {
  const f = fixture(); const abort = new AbortController();
  let release!: () => void; const pending = new Promise<void>(resolve => { release = resolve; });
  let entered!: () => void; const ready = new Promise<void>(resolve => { entered = resolve; });
  f.controls.intercept = async input => { if (input.operation === "context.getPreparedInputs") { entered(); await pending; } };
  const result = f.session.getPreparedInputs(abort.signal); await ready; abort.abort(); await assert.rejects(result); release();
  await new Promise(resolve => setImmediate(resolve)); assert.equal(f.session.status().entries, 0); f.session.close();
});

test('a longer validity bound never extends a current observation past source or caller age', async t => {
  const at=Date.parse("2027-01-07T21:59:59.000Z");
  t.mock.timers.enable({apis:["Date"],now:at});
  const f=fixture();
  f.controls.intercept=(input,response)=>{
    if(input.operation!=="context.query") return;
    Object.assign(response,{
      entityRef:"home.one::sensor.flag",property:"state",knowledgeState:"current",basis:"observed",
      value:"shop",evidenceRefs:["evidence.one"],eventTime:new Date(at).toISOString(),
      freshnessState:"current",freshnessAccepted:true,freshnessMs:8000,validUntil:new Date(at+20000).toISOString()
    });
  };
  try {
    const query={mode:"current" as const,externalEntityId:"sensor.flag",property:"state",allowStale:false};
    const a=await f.session.queryContext({...query,maxAgeMs:5000});
    const b=await f.session.queryContext({...query,maxAgeMs:16000});
    t.mock.timers.setTime(at+5000);
    assert.equal(a.isCurrent(),true);
    t.mock.timers.setTime(at+5001);
    assert.equal(a.isCurrent(),false);
    assert.equal(b.isCurrent(),true);
    t.mock.timers.setTime(at+8001);
    assert.equal(b.isCurrent(),false);
  } finally {f.session.close();}
});

const selector={externalEntityId:"sensor.flag",property:"state"};
const basic={mode:"current" as const,...selector};

test('mode, bounds and time validation precede replay, cache and network access',async()=>{
  const f=fixture();
  for(const invalid of [
    {mode:"current"},{...basic,property:""},{...basic,allowStale:1},
    {...basic,from:"2026-01-01T00:00:00Z"},{...basic,limit:0},{...basic,limit:101},
    {...basic,maxAgeMs:-1},{...basic,maxAgeMs:2592000001},{...basic,maxBytes:255},
    {...basic,maxBytes:262145},{...basic,detail:"full"},{...basic,detail:null},
    {...basic,asOf:"2027-01-07T21:55:00Z"},{...basic,cursor:"bad"},
    {...selector,mode:"history",cursor:"x".repeat(513)},{...selector,mode:"history",allowStale:true},
    {mode:"search",text:"x".repeat(257)},{mode:"search",cursor:"earlier"},
    {mode:"search",text:12},{...selector,mode:"search",text:"room"},
    {...selector,mode:"asOf"},{...selector,mode:"asOf",asOf:"2027-01-07T00:00:00"},
    {...selector,mode:"history",from:"2025-02-29T21:55:00Z"},
    {...selector,mode:"history",from:"2027-01-07T22:01:00Z",to:"2027-01-07T16:00:00-06:00"},
    {...selector,mode:"history",to:"2027-01-07T22:01:00.0001Z"}
  ]){
    await assert.rejects(f.session.queryContext(invalid as any),{code:"invalid_cache_input"});
    assert.equal(f.calls.length,0);
  }
  f.session.close();
});

test('history normalizes time zone equivalents and keys detail, page and byte ceiling independently',async()=>{
  const f=fixture(8192);
  const when="2027-01-07T21:55:00.000Z";
  f.controls.intercept=(input,response)=>{
    if(input.operation!=="context.query")return;
    Object.assign(response,{entityRef:"home.one::sensor.flag",property:"state",knowledgeState:"current",observations:[
      {value:false,observationRef:"item",eventTime:when,recordedAt:when,sourceRef:"source.fixture"}
    ],detail:input.detail??"standard"});
  };
  const query={...selector,mode:"history" as const,from:when,to:when,limit:100,detail:"standard" as const,maxBytes:16384};
  const first=await f.session.queryContext(query);
  assert.equal(first.value.history[0]?.value,false);
  await f.session.queryContext({...query,from:"2027-01-07T15:55:00-06:00"});
  const calls=()=>f.calls.filter(c=>c.operation==="context.query");
  assert.equal(calls().length,1);
  assert.equal(calls()[0]?.from,when);
  assert.equal(calls()[0]?.maxBytes,8192);
  await f.session.queryContext({...query,detail:"evidence"});
  await f.session.queryContext({...query,cursor:"a".repeat(512)});
  await f.session.queryContext({...query,maxBytes:4096});
  assert.equal(calls().length,4);
  await assert.rejects(f.session.queryContext({...query,maxBytes:256}),{code:"limit_exceeded"});
  assert.equal(calls().at(-1)?.maxBytes,256);
  assert.equal(calls().length,5);
  f.session.close();
});

test('one multi-site current result is fenced by every selected binding without a shared cache',async()=>{
  const f=fixture();
  let valid=true;
  const scope={...f.scope,siteRef:"home.two"};
  const peer=new PwceContextSession(f.client,scope,{isCurrent:()=>valid});
  const other=new PwceContextSession(f.client,{...scope,audienceRef:"audience.other"},{isCurrent:()=>true});
  f.controls.intercept=(input,response)=>{
    if(input.operation==="events.subscribe"){response.siteRef=input.siteRef;return;}
    if(input.operation!=="context.query")return;
    assert.equal(input.siteRef,undefined);
    assert.deepEqual(input.siteRefs,["home.one","home.two"]);
    delete response.siteRef;
    response.siteRefs=input.siteRefs;response.property="state";
    response.items=input.siteRefs.map((siteRef,i)=>({siteRef,entityRef:siteRef+"::sensor.flag",property:"state",knowledgeState:"current",
      value:i===1,basis:"observed",evidenceRefs:["one"],freshnessMs:30000,eventTime:new Date().toISOString()}));
  };
  await assert.rejects(f.session.queryCurrentAcrossSites([other],basic));
  await assert.rejects(f.session.queryCurrentAcrossSites([peer,peer],basic));
  await assert.rejects(f.session.queryCurrentAcrossSites([peer],{...basic,mode:"history"}));
  assert.equal(f.calls.length,0);
  const read=await f.session.queryCurrentAcrossSites([peer],basic);
  assert.deepEqual(read.value.items.map(x=>x.value),[false,true]);
  assert.equal(read.isCurrent(),true);
  assert.equal(f.session.status().entries,0);assert.equal(peer.status().entries,0);
  valid=false;
  assert.equal(read.isCurrent(),false);assert.equal(read.isSnapshotCurrent(),false);
  for(const s of [other,peer,f.session])s.close();
});

test('a quiet scope reports transport readiness without granting a cache lease',async()=>{
  const f=fixture(),ready=Promise.withResolvers<void>(),abort=new AbortController();
  f.controls.stream=new ReadableStream({start(controller){controller.enqueue(new TextEncoder().encode(": gateway-replay\n\n"));}});
  const watch=f.session.subscribeInvalidations(abort.signal,ready.resolve);
  const pending=watch.next().catch(()=>undefined);
  try{
    await Promise.race([ready.promise,new Promise((_,reject)=>setTimeout(()=>reject(Error("No readiness")),200).unref())]);
    assert.equal(f.session.status().entries,0);
    assert.equal(f.session.status().refreshRequired,true);
  } finally { abort.abort();await pending;f.session.close(); }
});

function revocation(f:ReturnType<typeof fixture>){
  const event=f.addEvent();
  Object.assign(event,{type:"authority.invalidated",watch:{siteRefs:[],principalRefs:["agent.one"]},
    affectedRef:"agent.one",reason:"grant_revision_changed"});
  return event;
}
test("an authenticated fresh binding treats retired grant notices as history and later ones as terminal",async()=>{
  const f=fixture();revocation(f);
  const result=await f.session.getPreparedInputs();
  assert.ok(result.isCurrent());assert.equal(f.session.status().cursor,"1");
  assert.equal(f.calls.filter(c=>c.operation==="context.getPreparedInputs").length,1);
  revocation(f);
  await assert.rejects(f.session.getPreparedInputs());
  assert.equal(result.isCurrent(),false);
  assert.equal(f.session.status().usable,false);
  assert.equal(f.calls.filter(c=>c.operation==="context.getPreparedInputs").length,1);
});
test("initial sync cannot ignore denied replay, late authority loss or a notice for someone else",async()=>{
  for(const mode of ["denied","late","foreign"]){
    const f=fixture();
    if(mode==="denied"){
      revocation(f);f.controls.replayError="authority_context_invalidated";
    }else if(mode==="foreign"){
      Object.assign(revocation(f),{watch:{siteRefs:[],principalRefs:["other"]}});
    }else f.controls.intercept=input=>{if(input.operation==="context.getPreparedInputs")revocation(f);};
    await assert.rejects(f.session.getPreparedInputs());
    assert.equal(f.session.status().entries,0);
    if(mode!=="foreign")assert.equal(f.session.status().usable,false);
    f.session.close();
  }
});

test('a new turn may bypass a short-lived cache hit while retaining replay and the original snapshot fences',async()=>{
 const f=fixture();
 try{
  const first=await f.session.getPreparedInputs();
  const next=await f.session.getPreparedInputs(undefined,30000);
  assert.equal(f.calls.filter(call=>call.operation==='context.getPreparedInputs').length,2);
  assert.equal(f.calls.filter(call=>call.operation==='events.subscribe').length,4);
  assert.equal(next.isCurrent(),true);assert.equal(first.isCurrent(),false);
  assert.equal(first.isSnapshotCurrent(),true);
  f.addEvent();
  await f.session.getPreparedInputs(undefined,800);
  assert.equal(next.isSnapshotCurrent(),false);
  assert.equal(first.isSnapshotCurrent(),false);
 }finally{f.session.close();}
});

test('each replay request takes eligibility and cursor from one live status reading',async t=>{
 const f=fixture();
 const cache=(f.session as unknown as {cache:{status:()=>unknown}}).cache;
 const status=t.mock.method(cache,'status');
 try{
  await f.session.getPreparedInputs();
  // Call entry and the pre/post read replay each require one live status.
  assert.equal(status.mock.callCount(),3);
  const before=f.calls.length;
  f.changeOwner();
  await assert.rejects(f.session.getPreparedInputs());
  assert.equal(f.calls.length,before);
 }finally{f.session.close();}
});
