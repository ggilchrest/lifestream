import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {PwceIncidentClient} from '../src/incidents.ts';
import {EXPECTED_PWCE_INCIDENT_BUNDLE as contract} from '../src/incident-bundle.ts';
import {EXPECTED_PWCE_PROFILE,EXPECTED_PWCE_ARTIFACTS,EXPECTED_PWCE_GENERATED_CLIENT_SHA256} from '../src/client.ts';
const operations=['context.getPreparedInputs','context.query','evidence.get','events.subscribe','authority.evaluate','authority.authorizeDispatch','authority.getGrants','capabilities.getSnapshot','capabilities.invoke','capabilities.getInvocation','trace.publish','health.get'];
const profile={...EXPECTED_PWCE_PROFILE,schemaStatus:'published',operationCatalog:operations.map(operation=>({operation}))},core={bundleId:profile.bundleId,bundleVersion:profile.bundleVersion,bundleDigest:profile.schemaDigest,artifacts:EXPECTED_PWCE_ARTIFACTS,generatedClient:{path:'src/gateway/generated-client.js',sha256:EXPECTED_PWCE_GENERATED_CLIENT_SHA256}};
const identity=()=>({assistantRef:'assistant.one',endpointRef:'endpoint.one',participantRefs:['owner'],audienceRef:'solo'});
import {EXPECTED_PWCE_REVIEW_BUNDLE as companion} from '../src/incident-review-bundle.ts';

function source(){
 const bytes=Buffer.from('synthetic media'),now=new Date().toISOString();
 const calls:{path:string;body:Record<string,unknown>|null}[]=[];
 const item={evidenceRef:'pwce:incident:'+randomUUID(),siteRef:'home.one',zoneRef:'zone.demo',eventClass:'door.open',
  state:'ready',occurredAt:now,lastTriggerAt:now,windowStart:now,windowEnd:now,expiresAt:new Date(Date.now()+86400000).toISOString(),
  summary:'Synthetic incident.',media:{sha256:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length,
   mime:'image/png',actualStart:now,actualEnd:now},limitations:[]};
 const state={current:true,grant:true,drift:false,wrong:false,malformed:false,ms:2500,hook:async(_path:string)=>{}};
 const client=new PwceIncidentClient({baseUrl:'http://fixture',token:'synthetic-incident-token',worldRef:'world.test',
  siteRef:'home.one',replay:true,fetchImpl:async(url,init)=>{
   const path=new URL(String(url)).pathname,body=init?.body?JSON.parse(String(init.body)):null;
   calls.push({path,body});await state.hook(path);
   if(path===contract.routes.bundle)return Response.json(contract);
   if(path===companion.routes.bundle)return Response.json(state.drift?{...companion,bundleVersion:'2.0.0'}:companion);
   if(path==='/gateway/v1/profile')return Response.json(profile);
   if(path==='/gateway/v1/bundle')return Response.json(core);
   if(path==='/gateway/v1/authority')return Response.json({authorityContextRef:randomUUID()});
   if(path===contract.routes.query)return Response.json({profileId:contract.profileId,profileVersion:contract.profileVersion,incidents:[item]});
   if(path===companion.routes.current){
    assert.equal(new Headers(init?.headers).get('x-pwce-review-contract'),companion.bundleDigest);
    assert.equal(body.operation,'incident.review.current');
    assert.equal(body.metadataDigest,createHash('sha256').update(JSON.stringify([item])).digest('hex'));
    return Response.json({profileId:companion.profileId,profileVersion:companion.profileVersion,mediaAllowed:state.grant,
      metadataDigest:state.wrong?'0'.repeat(64):body.metadataDigest,validForMs:state.ms,...(state.malformed?{raw:'withhold'}:{})});
   }
   if(path===contract.routes.media)return new Response(bytes,{headers:{'content-type':item.media.mime,
    'content-length':String(bytes.length),'x-pwce-content-sha256':item.media.sha256}});
   throw Error('Unexpected incident route');
  }});
 const current=()=>state.current;
 return {client,current,state,calls,item,open:()=>client.openReview(identity(),current)};
}

test('status reuses the original authority and never redownloads the media or reveals a grant',async()=>{
 const f=source(),view=await f.open(),{revision}=view.review;
 assert.equal(view.incidents.length,1);assert.equal(view.review.mediaAllowed,true);
 for(let n=0;n<3;n++){
  const checked=await f.client.checkReview(revision,identity(),f.current);
  assert.ok(checked.validForMs>0&&checked.validForMs<=2500);assert.equal(checked.current,true);
 }
 assert.equal(f.calls.filter(c=>c.path===contract.routes.query).length,1);
 assert.equal(f.calls.filter(c=>c.path===contract.routes.media).length,0);
 assert.doesNotMatch(JSON.stringify(view),/authorityContextRef|token|metadataDigest/);
 const media=await f.client.reviewMedia(revision,f.item.evidenceRef,identity(),f.current);
 assert.equal(media.bytes.toString(),'synthetic media');
 assert.equal(f.calls.filter(c=>c.path===contract.routes.media).length,1);
 assert.equal(f.calls.filter(c=>c.path==='/gateway/v1/authority').length,1);
 assert.equal(new Set(f.calls.map(c=>c.body?.authorityContextRef).filter(Boolean)).size,1);
});

test('changed audience, endpoint, participant or Assistant cannot use a retained view',async()=>{
 const f=source(),{review}=await f.open();
 for(const change of [{audienceRef:'other'},{participantRefs:['other']},{endpointRef:'other'},{assistantRef:'other'}]){
  const before=f.calls.length;
  await assert.rejects(f.client.checkReview(review.revision,{...identity(),...change},f.current));
  assert.equal(f.calls.length,before);
 }
 await assert.rejects(f.client.reviewMedia(review.revision,'pwce:incident:'+randomUUID(),identity(),f.current));
 assert.equal(f.calls.filter(c=>c.path===contract.routes.media).length,0);
});

test('a withheld grant permits metadata alone, and a withdrawn or expired view cannot be resurrected',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()});
 const f=source();f.state.grant=false;const {review}=await f.open();
 assert.equal(review.mediaAllowed,false);
 await assert.rejects(f.client.reviewMedia(review.revision,f.item.evidenceRef,identity(),f.current));
 assert.equal(f.calls.filter(c=>c.path===contract.routes.media).length,0);
 const g=source();g.state.ms=2000;const view=await g.open();
 t.mock.timers.tick(2001);
 await assert.rejects(g.client.checkReview(view.review.revision,identity(),g.current));
 assert.equal(g.calls.filter(c=>c.path===companion.routes.current).length,1);
});

test('loss of scope, revoked media during download, stale pin and changed or malformed check cannot expose a clip',async()=>{
 for(const option of ['drift','wrong','malformed'] as const){
  const f=source();f.state[option]=true;await assert.rejects(f.open());
  assert.equal(f.calls.filter(c=>c.path===contract.routes.media).length,0);
 }
 for(const option of ['current','grant'] as const){
  const f=source(),{review}=await f.open();
  f.state.hook=async path=>{if(path===contract.routes.media)f.state[option]=false;};
  await assert.rejects(f.client.reviewMedia(review.revision,f.item.evidenceRef,identity(),f.current));
  f.state[option]=true;
  await assert.rejects(f.client.checkReview(review.revision,identity(),f.current));
 }
});

test('a held status reply and cancellation cannot extend a short view',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.now()});
 const f=source();f.state.ms=2000;const {review}=await f.open();
 f.state.hook=async path=>{if(path===companion.routes.current)t.mock.timers.tick(2050);};
 await assert.rejects(f.client.checkReview(review.revision,identity(),f.current));
 const g=source(),view=await g.open();
 await assert.rejects(g.client.checkReview(view.review.revision,identity(),g.current,AbortSignal.abort()));
});
