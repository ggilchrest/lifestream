// No credentials, message text or local state leave this disposable host.
// Requests between the Assistant and world go through the negotiated Gateway.
import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mock} from 'node:test';
import {PwceGatewayClient} from '../packages/providers-pwce/dist/index.js';
import {pwceIdentity} from '../apps/server/src/composition/pwce-identity.ts';
import {createRoomQualification} from './room-qualification-host.mjs';
import {contextCheck} from './tier5-context-checks.mjs';
import {assistantIntegration} from '../apps/server/test/fixtures/assistant-integration.mjs';

if(!process.send||process.argv.length!==2)throw Error('Use a disposable local controller');
process.umask(0o077);
let queue=Promise.resolve(),room,state,clock=false,local;
const after=[];
const cleanup=async()=>{
 try{await room?.close();}
 finally{
  for(const release of after.reverse())await release();
  if(clock)mock.timers.reset();
  delete process.env.TRIAL_WORLD;delete process.env.TRIAL_OPERATOR;
 }
};

const capability='pwce.home.light.set-level';
const persona='Continuity fixture';
const fact='I prefer amber paper for project notes.';
const question='Which paper should I use for my project notes?';
const digest=body=>createHash('sha256').update(body).digest('hex');

// In a mixed deployment the explicitly local capability has its own host
// and authority. This fixture offers only an echo, with no World port.
async function localCapability(allow){
 if(!allow)return;
 const service=await assistantIntegration({after:fn=>after.push(fn)});
 const {api,configure,request}=service.primary;
 await configure();
 const assistant=await api('/api/admin/v1/assistants',{displayName:'Local fixture'},201);
 const base='/api/authority/v1/assistants/'+assistant.assistantId;
 const {grant}=await api(base+'/grants',{scope:[service.tool],durationSeconds:60,durationMode:'allowOnce'});
 await api(base+'/grants/'+grant.id+'/decision',{expectedRevision:1,decision:'active'});
 return async()=>{
  const command=()=>({grantId:grant.id,idempotencyKey:randomUUID(),input:{text:'local fixture'}});
  const tryWorld=await request(base+'/tools/'+capability+'/invoke',command());
  assert.ok([403,404,422].includes(tryWorld.status));
  assert.equal(service.invocations,0);
  const result=await api(base+'/tools/'+service.tool+'/invoke',command());
  assert.equal(result.result.lifecycle,'succeeded');
  assert.equal(service.invocations,1);
  return service.tool;
 };
}

async function start({session,fixture,data,localEcho}){
 const {url,token,dispatcherToken,liveEffects}=session;
 assert.ok(!clock&&session.target==='authenticated'&&liveEffects===false);
 assert.match(url,/^http:\/\/127\.0\.0\.1:\d+$/);
 assert.equal(fixture.source,'synthetic-loopback');assert.equal(fixture.executionEnvironmentRef,'test');
 assert.deepEqual(fixture.light,data.light);
 mock.timers.enable({apis:['Date'],now:Date.parse(fixture.epoch)});clock=true;
 const {worldRef,executionEnvironmentRef,principalRef}=fixture;
 const siteRef=data.light.siteRef,siteRefs=[siteRef],requests=[];
 process.env.TRIAL_WORLD=token;process.env.TRIAL_OPERATOR=dispatcherToken;
 let environment;
 room=await createRoomQualification({user:data.account.operator,displayName:persona,
  onPrompt:(sections,scope)=>requests.push({sections,scope}),
  world(config,lifestreamEnvironmentId){
   environment=lifestreamEnvironmentId;
   config.providers.world='pwce';config.providers.capability='pwce';config.authority.provider='pwce';
   config.secretRefs={gateway:{kind:'env',name:'TRIAL_WORLD'},dispatcher:{kind:'env',name:'TRIAL_OPERATOR'}};
   config.pwceProfile={endpoint:url,worldRef,executionEnvironmentRef,principalRef,lifestreamEnvironmentId,
     tokenSecretRef:'gateway',dispatcherTokenSecretRef:'dispatcher',siteRefs,timeoutMs:3000,maximumPromptBytes:16384};
  }});
 const {api,owner,chat}=room.source;
 const path='/api/admin/v1/assistants/'+owner.assistantId;
 await api(path+'/relationships',{},201);
 const {memory}=await api(path+'/memories',{content:fact},201);
 await api(path+'/memories/'+memory.id+'/lifecycle',{expectedRevision:1,status:'active'});
 const identity=pwceIdentity(environment,{...owner,revision:'cursor-control'});
 const client=new PwceGatewayClient({baseUrl:url,token,requestTimeoutMs:3000,streamLifetimeMs:5000});
 await client.negotiate();
 const initial=await client.authority(siteRefs,undefined,identity);
 const binding={...identity,worldRef,executionEnvironmentRef,authorityContextRef:initial.authorityContextRef};
 const send=(operation,body)=>client.request({...binding,operation,requestId:randomUUID(),correlationId:randomUUID(),...body});
 const cursor=await contextCheck({name:'events.subscribe/invalid'},
   {client,binding,fixture:{...fixture,identity},send},assert);
 assert.equal(cursor,'resync-required');
 const tools='/api/authority/v1/assistants/'+owner.assistantId+'/tools';
 const turn=async()=>{
  const count=requests.length;
  const reply=await chat(question);assert.equal(reply.status,200);assert.equal(reply.completed,true);
  assert.equal(requests.length,count+1);
  const {sections,scope}=requests.at(-1),get=kind=>sections.find(s=>s.kind===kind);
  assert.equal(scope.sessionId,owner.sessionId);assert.equal(scope.assistantId,owner.assistantId);
  assert.equal(get('userInput').content,question);
  assert.ok(get('corePersona').content.includes(persona));
  assert.ok(get('preparedMemory').content.includes(fact));
  const context=await api('/api/runtime/v1/session-context');assert.equal(context.endpoint.endpointId,owner.endpointId);
  return get('worldContext');
 };
 const current=async value=>{
  const world=await turn();
  assert.equal(world.sourceRef,'pwce:prepared-world');
  const {slices}=JSON.parse(world.content);
  assert.equal(slices.length,1);assert.deepEqual(slices[0].siteRefs,[siteRef]);
  const item=slices[0].items.find(r=>r.subjectRef===siteRef+'::sensor.sample');
  assert.equal(item.value,value);
  const health=await api(tools+'/world-readiness');
  assert.equal(health.scope,'authorized');assert.equal(health.effectEligibility,'requiresDecision');
  assert.ok(health.sources.length>0&&health.sources.every(s=>s.siteRef===siteRef));
  return true;
 };
 await current(false);
 const prepare=()=>api(tools+'/'+capability+'/prepare',{idempotencyKey:randomUUID(),capabilityVersion:'1.0.0',input:data.light},201);
 const review=await prepare();
 assert.equal(review.preparation.currentPreview.disposition,'authorized');
 assert.equal(review.confirmationAvailable,true);assert.equal(review.dispatchStarted,false);
 const {invocationId,confirmationDigest}=review.preparation;
 const invocation=tools+'/invocations/'+invocationId;
 local=await localCapability(localEcho);
 state={owner,current,tools,prepare,turn,invocation,invocationId,dispatcherToken,requests,
  confirmation:{idempotencyKey:review.idempotencyKey,confirmationDigest}};
 return {ready:true,invalidCursor:true,localEcho:!!local};
}

async function run(message){
 if(message.op==='start')return start(message);
 const {api,request}=room.source;
 const {tools,turn,current,invocation,invocationId,confirmation,prepare,requests}=state;
 switch(message.op){
  case 'confirm':{
   const missing=await request(invocation+'/confirm',confirmation);
   assert.equal(missing.status,503);assert.equal(missing.body.invocation,undefined);
   return {uncertain:true};
  }
  case 'offline':{
   const reading=await turn();
   assert.equal(reading.sourceRef,'pwce:context-unavailable');
   assert.ok(!reading.content.includes('sensor.sample'));
   const health=await request(tools+'/world-readiness');
   assert.ok(health.status===503||health.status===200&&health.body.status==='unavailable');
   const absent=await request(tools);
   assert.ok(absent.status===503||absent.status===200&&absent.body.tools.length===0);
   const status=await request(invocation+'/status');
   assert.equal(status.status,503);assert.equal(status.body.code,'pwce_status_unavailable');
   assert.notEqual(status.body.invocation?.type,'succeeded');
   const localTool=local?await local():null;
   // Reopen the Assistant journal while the connection is down. Omitting
   // dispatcher credentials on this read must not reissue an effect.
   await room.restart();await room.source.privacy();
   delete process.env.TRIAL_OPERATOR;
   return {persona:true,memory:true,session:true,unavailable:true,localTool};
  }
  case 'recover':{
   const results=[];
   for(let i=0;i<2;i++){
    const result=await api(invocation+'/status');
    assert.equal(result.invocationId,invocationId);
    assert.equal(result.readOnly,true);assert.equal(result.dispatchStarted,false);
    assert.equal(result.state,'invocationObserved');assert.equal(result.invocation.type,'succeeded');
    assert.equal(digest(result.invocationEvidence),result.invocation.evidenceRef.sha256);
    const proof=JSON.parse(result.invocationEvidence);
    assert.ok(proof.attemptRef&&proof.actionRef);
    results.push([proof.actionRef,proof.attemptRef]);
   }
   assert.deepEqual(results[0],results[1]);
   return {original:true};
  }
  case 'fresh':{
   process.env.TRIAL_OPERATOR=state.dispatcherToken;
   await current(true);
   const catalog=await api(tools);
   assert.ok(catalog.tools.some(t=>t.capabilityId===capability));
   state.stale=await prepare();
   return {fresh:true,turns:requests.length};
  }
  case 'revoked':{
   const previous=state.stale;
   const refused=await request(tools+'/invocations/'+previous.preparation.invocationId+'/confirm',
    {idempotencyKey:previous.idempotencyKey,confirmationDigest:previous.preparation.confirmationDigest});
   assert.ok([403,409,503].includes(refused.status));assert.ok(!refused.body.invocation);
   const catalog=await request(tools);
   assert.ok(catalog.status===503||catalog.status===200&&catalog.body.tools.length===0);
   assert.ok((await request('/api/authority/v1/assistants/'+state.owner.assistantId+'/grants',
     {scope:[capability],durationSeconds:30,durationMode:'allowOnce'})).status>=400);
   return {denied:true};
  }
  case 'retired':{
   const blocked=await request(invocation+'/status');
   assert.equal(blocked.status,503);assert.equal(blocked.body.code,'pwce_status_unavailable');
   return {retired:true};
  }
  default:throw Error('Unknown qualification step');
 }
}
process.on('message',message=>{
 queue=queue.then(async()=>{
  try{const result=await run(message);if(process.connected)process.send({id:message.id,result});}
  catch(error){
   if(process.connected)process.send({id:message.id,error:'continuity_failed'});
  }
 });
});
process.once('disconnect',()=>void queue.finally(cleanup));
