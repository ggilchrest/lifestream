import test from "node:test";
import assert from "node:assert/strict";
import {mapPwceHealth,readPwceHealth} from "../src/health.ts";
import type {PwceGatewayClient} from "../src/client.ts";

const b={worldRef:"fixture",executionEnvironmentRef:"test" as const,requestId:"request",correlationId:"correlation",siteRefs:["primary"],
  authorityContextRef:"authority",authorityExpiresAt:"2027-01-07T22:00:00Z",now:Date.parse("2027-01-07T21:55:00Z")};
const {worldRef,executionEnvironmentRef,requestId,correlationId}=b;
const source={siteRef:"primary",sourceRef:"sensor.one",status:"online",lastEventTime:"2027-01-07T21:54:55Z",lastStatusReason:"state_synced"};
const reply={worldRef,executionEnvironmentRef,requestId,correlationId,profileId:"pwce-agent-gateway.v1",profileVersion:"1.0.0",
  stateRevision:7,status:"healthy",evaluatedAt:"2027-01-07T21:55:00Z",sourceCount:1,unavailableSourceCount:0,offlineSourceCount:0,sources:[source]};
test("source transport, observation time and authority remain distinct",()=>{
  const once=mapPwceHealth(reply,b);
  assert.equal(once.sources[0]?.transport,"snapshot");
  assert.equal(once.sources[0]?.lastEventTime,source.lastEventTime);
  assert.equal(Object.hasOwn(once,"canDispatch"),false);
  const live=mapPwceHealth({...reply,sources:[{...source,lastStatusReason:"live_events_connected"}]},b);
  assert.equal(live.sources[0]?.transport,"subscribed");
  assert.equal(mapPwceHealth({...reply,status:"unknown",sources:[],sourceCount:0},b).status,"missing");
  const limited=mapPwceHealth({...reply,status:"degraded",unavailableSourceCount:1,offlineSourceCount:1,
    sources:[{...source,status:"offline",lastStatusReason:"undisclosable"}]},b);
  assert.equal(limited.sources[0]?.transport,"offline");
  assert.ok(!JSON.stringify(limited).includes("undisclosable"));
});

test("missing or substituted health scope never leaks hidden source names or aggregates",()=>{
  for(const data of [{profileId:"alternate"},{worldRef:"other"},{correlationId:"changed"},
    {sourceCount:2},{status:"degraded"},{sources:[source,source],sourceCount:2},
    {sources:[{...source,siteRef:"hidden"}]},{sources:[{...source,status:"broken"}]},
    {sources:[{...source,lastEventTime:"2027-01-07"}]},{unavailableSourceCount:1}])
    assert.throws(()=>mapPwceHealth({...reply,...data},b),e=>e instanceof Error&&!e.message.includes("hidden"));
  assert.throws(()=>mapPwceHealth(reply,{...b,now:Date.parse(b.authorityExpiresAt)}));
});

test("withdrawn owners and cancellation during health selection discard a delayed successful report",async()=>{
  let current=true;
  const control=new AbortController();
  const client={request:async(payload:Record<string,unknown>)=>{
    assert.equal(payload.operation,"health.get");
    assert.equal(payload.siteRef,"primary");
    assert.equal(payload.authorityContextRef,b.authorityContextRef);
    assert.equal(payload.audienceRef,"private");
    current=false;
    return {...reply,requestId:payload.requestId,correlationId:payload.correlationId};
  }} as unknown as PwceGatewayClient;
  const input={...b,authorityExpiresAt:new Date(Date.now()+10000).toISOString(),audienceRef:"private"};
  await assert.rejects(readPwceHealth(client,input,()=>current,control.signal),{code:"scope_unavailable"});
  control.abort();
  await assert.rejects(readPwceHealth(client,input,()=>true,control.signal));
});
