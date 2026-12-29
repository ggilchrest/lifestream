import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {EXPECTED_PWCE_ARTIFACTS,EXPECTED_PWCE_GENERATED_CLIENT_SHA256,EXPECTED_PWCE_PROFILE,PwceGatewayClient} from '../src/client.ts';
import {contributeVisualStatus} from '../src/visual-contribution.ts';
const operations=['context.getPreparedInputs','context.query','evidence.get','events.subscribe','authority.evaluate','authority.authorizeDispatch','authority.getGrants','capabilities.getSnapshot','capabilities.invoke','capabilities.getInvocation','trace.publish','health.get'];
const profile={...EXPECTED_PWCE_PROFILE,schemaStatus:'published',operationCatalog:operations.map(operation=>({operation}))};
const bundle={bundleId:profile.bundleId,bundleVersion:profile.bundleVersion,bundleDigest:profile.schemaDigest,artifacts:EXPECTED_PWCE_ARTIFACTS,generatedClient:{path:'src/gateway/generated-client.js',sha256:EXPECTED_PWCE_GENERATED_CLIENT_SHA256}};
function fixture(){
 const calls:Record<string,unknown>[]=[],controller=new AbortController();
 const state={current:true,withhold:false,change:''};
 const client=new PwceGatewayClient({baseUrl:'http://fixture',token:'synthetic',fetchImpl:async(url,options)=>{
  if(String(url).endsWith('/profile'))return Response.json(profile);
  if(String(url).endsWith('/bundle'))return Response.json(bundle);
  const payload=JSON.parse(String(options?.body));calls.push(payload);
  if(state.withhold)controller.abort();
  const {requestId,correlationId,worldRef,executionEnvironmentRef,traceNamespace}=payload;
  return Response.json({profileId:profile.profileId,profileVersion:profile.profileVersion,requestId,correlationId,worldRef,executionEnvironmentRef,
   traceNamespace,traceBatchRef:randomUUID(),acceptedEventCount:1,custody:'pwce_bounded_development',...(state.change?{[state.change]:'incorrect'}:{})});
 }});
 const grant={purpose:'visualDiagnostics' as const,authorityContextRef:'authority',worldRef:'world',siteRef:'site',executionEnvironmentRef:'simulation' as const,current:()=>state.current,signal:controller.signal};
 const event={kind:'batchAdmitted' as const,authority:false as const,coverage:'bounded_best_effort' as const,observationId:'PRIVATE-ID',frames:['PRIVATE-SAMPLE'],text:'PRIVATE-CAPTION'};
 return {state,grant,calls,client,event};
}
test('the published trace transport accepts only projected counts and cannot establish world custody',async()=>{
 const f=fixture();
 assert.equal((await contributeVisualStatus(undefined,'diagnostics',[f.event],f.grant)).status,'notSent');
 assert.equal((await contributeVisualStatus(f.client,'diagnostics',[f.event])).status,'notSent');
 assert.equal((await contributeVisualStatus(f.client,'finding',[f.event],f.grant)).status,'unsupported');
 assert.equal(f.calls.length,0);
 const receipt=await contributeVisualStatus(f.client,'diagnostics',[f.event,f.event],f.grant);
 assert.deepEqual(receipt,{status:'telemetryOnly',canonicalObservation:false,externalAssertion:false,humanAssertion:false,grantsAuthority:false});
 assert.equal(f.calls.length,1);
 assert.equal(f.calls[0]!.operation,'trace.publish');
 assert.deepEqual(f.calls[0]!.events,[{type:'visual.resourceCounts',counts:{batchAdmitted:2},coverage:'bounded_best_effort',authority:false}]);
 assert.doesNotMatch(JSON.stringify(f.calls),/PRIVATE-|observationId|frameId|synthetic/);
 await assert.rejects(f.client.request({operation:'visual.finding'}),/not advertised/);
 assert.equal(f.calls.length,1);
});
test('stale, altered or missing telemetry custody never becomes canonical evidence',async()=>{
 const f=fixture();f.state.current=false;
 assert.equal((await contributeVisualStatus(f.client,'diagnostics',[f.event],f.grant)).status,'notSent');
 assert.equal(f.calls.length,0);
 f.state.current=true;
 for(const field of ['requestId','correlationId','worldRef','executionEnvironmentRef','traceNamespace','acceptedEventCount','custody']){
  f.state.change=field;
  const receipt=await contributeVisualStatus(f.client,'diagnostics',[f.event],f.grant);
  assert.equal(receipt.status,'unconfirmed');assert.equal(receipt.canonicalObservation,false);
 }
 f.state.withhold=true;
 assert.equal((await contributeVisualStatus(f.client,'diagnostics',[f.event],f.grant)).status,'unconfirmed');
 assert.equal(f.calls.length,8,'no implicit retry');
});
