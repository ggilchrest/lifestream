import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {PwceGatewayClient,EXPECTED_PWCE_PROFILE,EXPECTED_PWCE_ARTIFACTS,EXPECTED_PWCE_GENERATED_CLIENT_SHA256} from '../src/client.ts';
const operations=['context.getPreparedInputs','context.query','evidence.get','events.subscribe','authority.evaluate','authority.authorizeDispatch','authority.getGrants','capabilities.getSnapshot','capabilities.invoke','capabilities.getInvocation','trace.publish','health.get'];
const profile={...EXPECTED_PWCE_PROFILE,schemaStatus:'published',operationCatalog:operations.map(operation=>({operation}))};
const coreBundle={bundleId:profile.bundleId,bundleVersion:profile.bundleVersion,bundleDigest:profile.schemaDigest,artifacts:EXPECTED_PWCE_ARTIFACTS,generatedClient:{path:'src/gateway/generated-client.js',sha256:EXPECTED_PWCE_GENERATED_CLIENT_SHA256}};
export const recoveryInput=()=>({requestId:randomUUID(),correlationId:randomUUID(),worldRef:'world.personal.v1',executionEnvironmentRef:'test',assistantRef:'assistant.synthetic',endpointRef:'endpoint.synthetic',participantRefs:['participant.synthetic'],audienceRef:'audience.synthetic',deadline:new Date(Date.now()+30000).toISOString(),idempotencyKey:'original.producer.key',requestFingerprint:'{"original":true}',originalSnapshotRef:randomUUID()});

// Reuse only negotiation setup. Each caller supplies its own response shape
// and independently pins the read-only route and header in registerRecoveryCases.
export function recoveryFixture({bundlePath,bundle,respond},options={}){
 const calls=[],state={drift:false,mutate:()=>{},hook:async()=>{}};
 const client=new PwceGatewayClient({baseUrl:'http://fixture',token:'synthetic-recovery-token',...options,fetchImpl:async(url,init)=>{
  const path=new URL(url).pathname;calls.push({path,init});await state.hook(path,init);
  if(path==='/gateway/v1/profile')return Response.json(profile);
  if(path==='/gateway/v1/bundle')return Response.json(coreBundle);
  if(path===bundlePath)return Response.json(state.drift?{...bundle,bundleDigest:'0'.repeat(64)}:bundle);
  const response=respond(path,init);state.mutate(response);return Response.json(response);
 }});
 return {client,calls,state};
}



// Each caller supplies its independent fixture and exact contract expectations.
export function registerRecoveryCases({fixture,input,recover,route,bundlePath,header,operation,profileId,profileVersion,recoveryBundle}) {
test('recovery negotiates exact contracts and sends only Agent authentication on its read-only route',async()=>{
 const f=fixture(),request=input(),context=randomUUID(),result=await recover(f.client,context,request);assert.equal(result.status,'unknown');const sent=f.calls.find(call=>call.init.method==='POST');assert.equal(sent.path,route);assert.equal(sent.init.headers[header],recoveryBundle.bundleDigest);assert.equal(sent.init.headers.Authorization,'Bearer synthetic-recovery-token');assert.equal(sent.init.headers['X-PWCE-Dispatcher-Token'],undefined);
 const body=JSON.parse(sent.init.body);assert.equal(body.authorityContextRef,context);assert.equal(body.operation,operation);assert.equal(body.idempotencyKey,request.idempotencyKey);assert.ok(f.calls.every(call=>!call.path.endsWith('/dispatch')&&!call.path.endsWith('/request')));
});

test('caller fields cannot replace recovery identity or credentials and invalid input causes no I/O',async()=>{
 for(const field of ['operation','authorityContextRef','token','profileId','profileVersion',profileId,profileVersion]){const f=fixture();await assert.rejects(recover(f.client,randomUUID(),{...input(),[field]:'forged'}),/cannot replace/);assert.equal(f.calls.length,0);}
 for(const change of [r=>r.idempotencyKey='',r=>r.requestFingerprint='x'.repeat(32769),r=>r.participantRefs=['same','same'],r=>r.extra=true]){const f=fixture(),request=input();change(request);await assert.rejects(recover(f.client,randomUUID(),request));assert.equal(f.calls.length,0);}
});

test('an incompatible recovery manifest prevents the lookup itself',async()=>{
 const f=fixture();f.state.drift=true;await assert.rejects(recover(f.client,randomUUID(),input()),/bundle is incompatible/);assert.equal(f.calls.filter(call=>call.init.method==='POST').length,0);
});

test('malformed and foreign recovery responses cannot cross the client boundary',async()=>{
 for(const mutate of [r=>r.extra=true,r=>r.status='known',r=>r.requestId=randomUUID(),r=>r.worldRef='world.other',r=>r[profileVersion]='2.0.0']){const f=fixture();f.state.mutate=mutate;await assert.rejects(recover(f.client,randomUUID(),input()),/recovery response/);assert.equal(f.calls.filter(call=>call.init.method==='POST').length,1);}
});

test('caller mutation during negotiation cannot change the retained lookup identity',async()=>{
 const f=fixture(),request=input(),before=structuredClone(request);let release,entered;const gate=new Promise(resolve=>{release=resolve;}),ready=new Promise(resolve=>{entered=resolve;});
 f.state.hook=async path=>{if(path==='/gateway/v1/profile'){entered();await gate;}};
 const pending=recover(f.client,randomUUID(),request);await ready;request.idempotencyKey='changed';request.participantRefs.push('foreign');release();await pending;
 const body=JSON.parse(f.calls.find(call=>call.init.method==='POST').init.body);assert.equal(body.idempotencyKey,before.idempotencyKey);assert.deepEqual(body.participantRefs,before.participantRefs);
});

test('cancellation and the single call deadline prevent late lookup after negotiation',async()=>{
 const cancelled=fixture(),controller=new AbortController();cancelled.state.hook=async path=>{if(path===bundlePath)controller.abort();};await assert.rejects(recover(cancelled.client,randomUUID(),input(),controller.signal));assert.equal(cancelled.calls.filter(call=>call.init.method==='POST').length,0);
 const f=fixture({requestTimeoutMs:30});f.state.hook=async()=>new Promise(()=>{});await assert.rejects(recover(f.client,randomUUID(),input()),{code:'deadline_exceeded'});assert.equal(f.calls.filter(call=>call.init.method==='POST').length,0);
});
}
