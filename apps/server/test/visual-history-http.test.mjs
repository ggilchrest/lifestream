import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {createLifestreamServer} from '../src/index.ts';
import {isolatedLocalAuthProfile} from './fixtures/local-auth-profile.ts';
import {conversationFixtureProvider} from './fixtures/conversation-provider.ts';
import {attributedCamera} from './fixtures/conversation-vision.mjs';
import {VisualMemoryRepository} from '@lifestream/storage-sqlite';
import {visualEpisode} from '../../../packages/storage-sqlite/test/fixtures/visual-episode.ts';
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4//8/AwAI/AL+5gz/qwAAAABJRU5ErkJggg==','base64');
const day=86400000;

async function joinHost(t,{manual=false,enable=true,contrary=1}={}){
 const {root,config}=await isolatedLocalAuthProfile(t,'appearance-path-');
 const f=attributedCamera({manual}),installerToken=randomUUID();
 const app=createLifestreamServer({...f.server,config,localAuth:{stateDirectory:join(root,'auth'),installerToken}});
 await app.start();t.after(()=>app.shutdown());
 const origin='http://127.0.0.1:'+app.address().port;
 const headers={origin,'content-type':'application/json'};
 const request=(path,body,method='POST',extra={})=>fetch(origin+path,{method,headers:{...headers,...extra},...(body?{body:JSON.stringify(body)}:{})});
 const setup=await request('/api/auth/v1/setup',{username:'owner',password:randomUUID(),installerToken});
 assert.equal(setup.status,201);
 const actor=(await setup.json()).session;
 headers.cookie=setup.headers.get('set-cookie').split(';')[0];headers['x-lifestream-csrf']=actor.csrfToken;
 const {assistantId,profile}=await(await request('/api/admin/v1/assistants',{displayName:'Appearance review fixture'})).json();
 const assistant='/api/admin/v1/assistants/'+assistantId;
 assert.equal((await request(assistant+'/activate',{profileId:profile.profileId,expectedActiveRevision:null})).status,200);
 const {relationship}=await(await request(assistant+'/relationships',{})).json();
 const scope={assistantId,relationshipId:relationship.relationshipId};
 const owner={...scope,principalId:actor.principalId};
 assert.equal((await request('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',bindingKey:randomUUID()})).status,200);
 assert.equal((await request('/api/runtime/v1/audience',{mode:'solo',seconds:300})).status,200);
 const memory='/api/runtime/v1/memory',inspect=async()=>(await request(memory+'?'+new URLSearchParams(scope),null,'GET')).json();
 const sources=[];
 if(enable){
  assert.equal((await request(memory,{...scope,enabled:true,expectedRevision:0})).status,200);
  assert.equal((await request(memory,{...scope,operation:'configureVisual',enabled:true,expectedRevision:0,retentionMs:35*day})).status,200);
  for(let n=0;n<3+contrary;n++){
   const time=Date.now()-(n+1)*day,repo=new VisualMemoryRepository(app.database,()=>time);
   const {episode,admission}=visualEpisode(owner,repo.policy(owner),time,randomUUID(),f.subjectRef);
   const assessment={observationId:episode.sourceObservationIds[0],observationRevision:1,headVisibility:'usable',hat:n>=3?'notVisible':'present'};
   assert.equal(repo.admit(owner,episode,{...admission,appearance:assessment}).state,'retained');
   sources.push(episode);
  }
 }
 const route='/api/runtime/vision/v1/sessions/'+actor.sessionId+'/',wire={schemaVersion:'1.0.0',assistantId};
 const offered=await(await request(route+'browser-source',{...wire,supportedVersions:['1.0.0']})).json();
 assert.equal(offered.capabilities.available,true);
 const camera=await request(route+'camera',{...wire,action:'enable',idempotencyKey:randomUUID(),expectedRevision:offered.capabilities.camera.revision,
  endpointClockId:'endpoint',challengeId:offered.capabilities.negotiation.challenge.id,endpointReceivedMonotonicMs:performance.now()},'PUT');
 assert.equal(camera.status,200,await camera.clone().text());
 const {leaseId,clockMappingId}= (await camera.json()).camera;
 const frameId=randomUUID(),boundary='controlled-frame',meta={...wire,leaseId,endpointClockId:'endpoint',correlationId:randomUUID(),
  frames:[{frameId,clockMappingId,sequence:0,capturedMonotonicMs:performance.now(),mediaType:'image/png',sha256:createHash('sha256').update(png).digest('hex')}]};
 const body=Buffer.concat([Buffer.from('--'+boundary+'\r\nContent-Disposition: form-data; name="metadata"\r\nContent-Type: application/json\r\n\r\n'+JSON.stringify(meta)+'\r\n--'+boundary+'\r\nContent-Disposition: form-data; name="'+frameId+'"\r\nContent-Type: image/png\r\n\r\n'),png,Buffer.from('\r\n--'+boundary+'--\r\n')]);
 const response=await fetch(origin+route+'batches',{method:'POST',headers:{...headers,'content-type':'multipart/form-data; boundary='+boundary},body});
 assert.equal(response.status,200,await response.clone().text());
 assert.equal((await response.json()).result.status,'complete');
 const subject=(patch,extra)=>request(route+'subject',{...wire,...patch},'POST',extra);
 const inputs=[];
 const control={hold:null};
 app.providers.inference=conversationFixtureProvider({async *generate(input){
  const content=input.sections[7].content;inputs.push(input);
  const reply=content.includes('observedAppearanceHistory')?'Of the four observed sessions, a hat was visible in three.':'Current observation only.';
  if(control.hold){control.hold.started.resolve();await control.hold.gate.promise;}
  yield {kind:'text',text:reply};yield {kind:'done'};
 }});
 const turn=()=>request('/api/runtime/v1/messages',{...scope,userInput:'What am I wearing on my head today?'});
 const settle=async()=>{
  await app.automaticMemory.tick();
  const selected=()=>app.visualInput.options.attribution.select(app.visualInput.scope({sessionId:actor.sessionId,principalId:actor.principalId,assistantId}),leaseId);
  for(let i=0;i<35;i++){
   if(selected())return true;
   await delay(20);
  }
  return false;
 };
 return {...f,app,subject,inputs,control,sources,turn,request,scope,memory,inspect,settle};
}

test('a host-attributed window reaches the ordinary untrusted section with no raw source or identity label',async t=>{
 const f=await joinHost(t);
 assert.equal(await f.settle(),true);
 const inspection=await f.inspect();
 assert.equal(inspection.visual.episodes.length,5,JSON.stringify(inspection.visual.intakeReceipts));
 const current=inspection.visual.episodes.find(row=>!f.sources.some(e=>e.episodeId===row.episodeId)).episode;
 assert.equal(current.scope.scopeGeneration,1);
 assert.equal(current.observations[0].subject.binding,'authenticatedParticipant');
 const response=await f.turn();
 assert.equal(response.status,200);
 assert.match(await response.text(),/Of the four observed sessions/);
 const input=f.inputs.at(-1);
 assert.equal(input.sections.length,9);
 const section=input.sections[7];
 assert.equal(section.trusted,false);
 assert.match(section.content,/"support":3,"usableOpportunities":4,"contrary":1/);
 assert.equal(section.content.includes(f.subjectRef),false);
 assert.equal(section.content.includes(f.sources[0].episodeId),false);
 assert.doesNotMatch(section.content,/base64|image\/png/i);
});
test('an insufficient pattern permits the current observation but no historical comparison',async t=>{
 const f=await joinHost(t,{contrary:2});
 assert.equal(await f.settle(),false);
 const response=await f.turn();
 assert.match(await response.text(),/Current observation only/);
 assert.match(f.inputs.at(-1).sections[7].content,/head is in view/);
 assert.doesNotMatch(f.inputs.at(-1).sections[7].content,/observedAppearanceHistory/);
});

for(const reason of ['forget','correct','withdraw','owner','changePolicy','audience'])test('ordinary text prepared with a comparison is withheld after '+reason,{timeout:15000},async t=>{
 const f=await joinHost(t);
 assert.ok(await f.settle());
 const hold=f.control.hold={started:Promise.withResolvers(),gate:Promise.withResolvers()};
 const pending=f.turn();
 try{
  await Promise.race([hold.started.promise,pending.then(()=>assert.fail('turn did not reach the inference provider'))]);
  assert.match(f.inputs.at(-1).sections[7].content,/observedAppearanceHistory/);
  if(reason==='forget'||reason==='correct'){
   const request={...f.scope,operation:reason==='forget'?'forgetVisual':'correctVisual',id:f.sources[0].episodeId,expectedRevision:1,
    ...(reason==='correct'?{content:'Correction to the observation.'}:{})};
   const stale=await f.request(f.memory,{...request,expectedRevision:2});
   assert.equal(stale.status,409);
   const changed=await f.request(f.memory,request);
   assert.equal(changed.status,200,await changed.clone().text());
  }
  if(reason==='withdraw'){
   const denied=await f.request(f.memory,{...f.scope,operation:'configureVisual',expectedRevision:1,enabled:false,retentionMs:null});
   assert.equal(denied.status,200);
  }
  if(reason==='owner')f.state.authorized=false;
  if(reason==='changePolicy')f.state.policyRevision++;
  if(reason==='audience')assert.equal((await f.request('/api/runtime/v1/audience',{mode:'shared',seconds:300})).status,200);
 }finally{hold.gate.resolve();}
 const body=await(await pending).text();
 assert.doesNotMatch(body,/Of the four observed sessions|interaction\.completed/);
 assert.match(body,/stale|cancelled|scope_changed/i);
});
test('subject review grants only the exact selected observation and cannot be reused',async t=>{
 const f=await joinHost(t,{manual:true});
 const before=await f.inspect();assert.equal(before.visual.episodes.length,4);
 assert.equal((await f.subject({operation:'review'},{'x-lifestream-csrf':'missing'})).status,403);
 const review=await(await f.subject({operation:'review'})).json();
 assert.equal(review.status,'review');
 assert.match(review.description,/head is in view/);
 assert.equal(JSON.stringify(review).includes(f.subjectRef),false);
 const {reviewId,observationId,sourceRevision}=review;
 const confirmation={operation:'confirm',reviewId,observationId,sourceRevision};
 assert.equal((await f.subject({...confirmation,subjectRef:f.subjectRef})).status,422);
 assert.equal((await f.subject({...confirmation,sourceRevision:sourceRevision+1})).status,409);
 assert.equal((await f.subject({...confirmation,observationId:randomUUID()})).status,409);
 assert.equal((await(await f.subject(confirmation)).json()).status,'queued');
 assert.equal((await f.subject(confirmation)).status,409);
 assert.ok(await f.settle());
 const episode=(await f.inspect()).visual.episodes.find(item=>item.episode?.sourceObservationIds.includes(observationId)).episode;
 assert.equal(episode.observations[0].subject.binding,'userConfirmed');
 assert.equal(episode.observations[0].subject.subjectRef,f.subjectRef);
 assert.equal(episode.memoryRecordId,null);
});
test('login and a valid capture do not authorize memory review without both policies',async t=>{
 const f=await joinHost(t,{manual:true,enable:false});
 const response=await f.subject({operation:'review'});
 assert.equal(response.status,200);
 const body=await response.json();
 assert.deepEqual(body,{profile:'lifestream.conversational-vision.subject.v1',status:'unavailable'});
 await f.app.automaticMemory.tick();
 assert.equal((await f.inspect()).visual.episodes.length,0);
});
