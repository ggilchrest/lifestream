import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Database,MemoryRepository,VisualMemoryRepository,loadMigrations,loadVisualAppearanceMigrations} from '@lifestream/storage-sqlite';
import {visualOwner,visualEpisode} from '../../../packages/storage-sqlite/test/fixtures/visual-episode.ts';
import {AutomaticMemory} from '../src/runtime/automatic-memory.ts';
import {prepareVisualHistory} from '../src/runtime/visual-history.ts';

const day=86400000;
function historyFixture(t,idle=false){
 let now=Date.UTC(2026,9,1,14),permitted=true;
 t.mock.method(Date,'now',()=>now);
 const db=new Database({path:':memory:',migrations:loadVisualAppearanceMigrations(loadMigrations())});db.migrate();
 const owner=visualOwner(),subjectRef='subject-controlled-1',repo=new VisualMemoryRepository(db);
 const memory=new AutomaticMemory({database:db,memories:new MemoryRepository(db),provider:()=>{throw Error('No generation during history selection');},
  idle:()=>idle,scopeAllowed:()=>permitted,contentAllowed:()=>permitted,changed:()=>{}});
 t.after(async()=>{await memory.close();db.close();});
 memory.configure(owner,true,0);
 memory.configureVisual(owner,true,0,35*day);
 const items=[];
 function add(hat='present',options={}){
  now+=options.advance??day;
  const {episode,admission}=visualEpisode(owner,repo.policy(owner),now,options.sessionId??randomUUID(),options.subject??subjectRef);
  // The fixture description is deliberately identical, even for a
  // counterexample. Only the independent structured judgment may vote.
  const assessment={observationId:episode.sourceObservationIds[0],observationRevision:1,headVisibility:options.head??'usable',hat};
  const result=repo.admit(owner,episode,{...admission,...(options.missing?{}:{appearance:assessment})});
  if(result.state==='retained')items.push(episode);
  return result;
 }
 const current=()=>({scope:{...owner,subjectRef},sourceFamily:randomUUID(),sessionId:randomUUID(),capturedAtMs:now-10,
  attribution:'verifiedBinding',headVisibility:'usable',hat:'notVisible',limitations:['Head only'],observationId:randomUUID(),freshUntilMs:now+5990});
 const read=(patch={},zone='America/Chicago')=>{
  now+=250;
  return prepareVisualHistory(memory,owner,{...current(),...patch},zone,()=>permitted);
 };
 return {owner,subjectRef,db,memory,repo,items,current,add,read,advance:ms=>now+=ms,revoke:()=>permitted=false};
}

test('complete owner history keeps contrary and occluded evidence and rechecks late changes at release',t=>{
 const f=historyFixture(t);
 for(let n=0;n<3;n++)assert.equal(f.add().state,'retained');
 const contrary=f.add('notVisible');
 f.add('unknown',{head:'occluded'});
 const outcome=f.read();
 assert.ok(outcome);
 const {result}=outcome;
 assert.equal(result.status,'qualified');
 assert.deepEqual([result.numerator,result.denominator,result.excluded.headUnusable],[3,4,1]);
 assert.equal(result.window.calendarTimeZone,'America/Chicago');
 assert.deepEqual(result.counterexamples,[contrary.episodeId]);
 assert.equal(result.dependencies.length,5);
 assert.equal(outcome.current(),true);
 f.add('notVisible',{advance:1});
 assert.equal(outcome.current(),false);
 assert.equal(f.read(),null);
});
for(const reason of ['incomplete','unknown','different','hidden','stale','wrong zone','same day','expired history','129 rows'])test('no personal comparison with '+reason,t=>{
 const f=historyFixture(t);
 for(let n=0;n<3;n++)f.add('present',{advance:reason==='same day'?1000:day});
 if(reason==='129 rows'){
  for(let n=3;n<128;n++)assert.equal(f.add('present',{advance:1000}).state,'retained');
  assert.equal(f.read()?.result.denominator,128);
  assert.equal(f.add('present',{advance:1000}).state,'retained');
 }
 const patch={};
 if(reason==='incomplete')f.add('notVisible',{missing:true});
 if(reason==='unknown')patch.attribution='unknown';
 if(reason==='different')patch.scope={...f.owner,subjectRef:'another'};
 if(reason==='hidden')patch.headVisibility='outOfFrame';
 if(reason==='stale')patch.freshUntilMs=Date.now();
 if(reason==='expired history')f.advance(31*day);
 assert.equal(f.read(patch,reason==='wrong zone'?'invalid/zone':'America/Chicago'),null);
});
for(const reason of ['correction','forget','consent','audience','time','rollback'])test('a prepared history cannot be reused after '+reason,t=>{
 const f=historyFixture(t);
 for(let n=0;n<3;n++)f.add();
 const prepared=f.read();
 assert.ok(prepared?.current());
 if(reason==='correction')f.memory.correctVisual(f.owner,f.items[0].episodeId,1,'No hat in that session.');
 if(reason==='forget')f.memory.forgetVisual(f.owner,f.items[1].episodeId,1);
 if(reason==='consent')f.memory.configureVisual(f.owner,false,1,null);
 if(reason==='audience')f.revoke();
 if(reason==='time')f.advance(6000);
 if(reason==='rollback')f.advance(-1);
 assert.equal(prepared.current(),false);
 f.advance(2);
 assert.equal(prepared.current(),false);
});
test('repeated captures do not create independent appearance opportunities',t=>{
 const f=historyFixture(t),sessionId=randomUUID();
 assert.equal(f.add('present',{sessionId}).state,'retained');
 for(let i=0;i<20;i++)assert.equal(f.add('present',{sessionId,advance:10}).state,'appearanceBound');
 assert.equal(f.items.length,1);
 assert.equal(f.read(),null);
});

import {VisualAttribution} from '../src/runtime/visual-attribution.ts';
function subjectFixture(t,requiresReview=false){
 const f=historyFixture(t,true);
 const actor={...f.owner,sessionId:randomUUID()};
 const scope={...actor,conversationId:randomUUID(),endpointId:randomUUID(),sessionRevision:2,audienceRevision:1,scopeGeneration:1,
  sourceBindingRef:'opaque-source',captureConfigurationRevision:1,environmentId:randomUUID()};
 const family=randomUUID(),policy={subjectRef:f.subjectRef,revision:1,calendarTimeZone:'America/Chicago',compare:true,allowConfirmation:true};
 const state={current:true,private:true,recognized:true,override:e=>e,review:requiresReview,idle:true};
 const service=new VisualAttribution({
  policy:()=>policy,
  assessment:ref=>state.override({reference:ref,sourceFamily:family,assessmentRef:'attestation:1',
    association:{kind:state.review?'awaitingConfirmation':'verifiedBinding',subjectRef:policy.subjectRef,basisRef:'binding:1'},
    visibility:'inView',headVisibility:'usable',hat:'notVisible',reason:'appearanceContinuity'}),
  current:()=>state.recognized
 },{memory:()=>f.memory,privateAllowed:()=>state.private,idle:()=>state.idle});
 t.after(()=>service.clear());
 let source;
 const publish=()=>{
  const now=Date.now();
  source={isCurrent:()=>state.current,freshUntilMs:now+5900,batch:{
   scope,leaseId:randomUUID(),requestId:randomUUID(),sequence:3,provider:{id:'controlled',version:'1.0.0'},
   capturedAtEarliestMs:now-100,capturedAtLatestMs:now-60,receivedAtMs:now-50,interpretedAtMs:now,
   observations:[{observationId:randomUUID(),frameIds:[randomUUID()],appearance:'The head is visible in this sample.',
    inference:'Do not retain this inference.',confidence:null,limitations:['Partial view.']}]}};
  service.publish(source);
  return source;
 };
 const episodes=()=>f.repo.inspect(f.owner,true).episodes;
 return {...f,actor,scope,state,policy,service,publish,episodes,select:()=>service.select(scope,source.batch.leaseId)};
}
test('one-use manual subject confirmation is pinned to the exact private event and relationship',async t=>{
 const f=subjectFixture(t,true);
 f.publish();
 const first=f.service.review(f.actor);
 assert.ok(first);
 assert.equal(f.service.review({...f.actor,sessionId:randomUUID()}),null);
 assert.equal(f.service.confirmSubject({...f.actor,principalId:randomUUID()},first),false);
 assert.equal(f.service.confirmSubject(f.actor,{...first,sourceRevision:2}),false);
 f.publish();
 assert.equal(f.service.confirmSubject(f.actor,first),false);
 await f.memory.tick();
 assert.equal(f.episodes().length,0);
 const review=f.service.review(f.actor);
 assert.ok(f.service.confirmSubject(f.actor,review));
 assert.equal(f.service.confirmSubject(f.actor,review),false);
 await f.memory.tick();
 const episode=f.episodes()[0]?.episode;
 assert.equal(episode?.observations[0].subject.binding,'userConfirmed');
 assert.equal(episode?.observations[0].subject.subjectRef,f.subjectRef);
 assert.doesNotMatch(JSON.stringify(episode),/Do not retain/);
 assert.equal(episode?.memoryRecordId,null);
});
for(const bad of ['binding','foreign','observation','revision','interval','digest','wrongSession','screen','consent','source','visibility','family'])test('an invalid or withdrawn '+bad+' cannot publish a subject',async t=>{
 const f=subjectFixture(t);
 f.state.override=e=>{
  if(bad==='foreign')e.association.subjectRef='other';
  if(bad==='observation')e.reference={...e.reference,observationId:randomUUID()};
  if(bad==='revision')e.reference={...e.reference,sourceRevision:2};
  if(bad==='interval')e.reference={...e.reference,earliestMs:Date.now()};
  if(bad==='digest')e.reference={...e.reference,sourceDigest:'f'.repeat(64)};
  if(bad==='wrongSession')e.reference={...e.reference,scope:{...e.reference.scope,sessionId:randomUUID()}};
  if(bad==='visibility')e.visibility='partlyOccluded';
  if(bad==='family')e.sourceFamily='merely-a-label';
  return e;
 };
 f.publish();
 if(bad==='binding')f.state.recognized=false;
 if(bad==='screen')f.state.private=false;
 if(bad==='consent')f.memory.configureVisual(f.owner,false,1,null);
 if(bad==='source')f.state.current=false;
 await f.memory.tick();
 assert.equal(f.episodes().length,0);
 assert.equal(f.select(),null);
});
test('automatic subject evidence is admitted in idle work, the resulting comparison refuses a later correction',async t=>{
 const f=subjectFixture(t);
 for(let n=0;n<3;n++)f.add();
 f.add('notVisible');f.advance(day);
 f.state.idle=false;f.publish();
 assert.equal(f.select(),null);
 f.state.idle=true;
 await f.memory.tick();
 assert.equal(f.episodes().length,5);
 const entry=f.episodes().find(item=>item.episode.scope.sessionId===f.scope.sessionId);
 assert.equal(entry.episode.observations[0].subject.binding,'authenticatedParticipant');
 assert.equal(entry.episode.observations[0].confidence,null);
 for(let i=0;i<30&&!f.select();i++)await new Promise(resolve=>setTimeout(resolve,15));
 const result=f.select();
 assert.equal(result?.status,'qualified');
 assert.equal(result.numerator,3);assert.equal(result.denominator,4);
 f.memory.correctVisual(f.owner,f.items[0].episodeId,1,'Correction to the original observation.');
 assert.equal(f.select(),null);
});

test('a non-UUID source family cannot produce a review action',t=>{
 const f=subjectFixture(t,true);
 f.state.override=e=>({...e,sourceFamily:'changing-caption'});
 f.publish();
 assert.equal(f.service.review(f.actor),null);
});
