import assert from 'node:assert/strict';import test from 'node:test';import {randomBytes,createHash} from 'node:crypto';import {mkdtemp,rm} from 'node:fs/promises';import {join} from 'node:path';import {tmpdir} from 'node:os';
import {createLifestreamServer} from '../src/index.ts';import {loadProfile} from '../src/config/loader.ts';import {FixtureInferenceProvider} from '@lifestream/runtime/inference/fixture';import {defaultTopics} from '@lifestream/contracts/experience';
const delay=(ms:number)=>new Promise(r=>setTimeout(r,ms));
import {fixtureEpisode} from '../../../packages/runtime/test/fixtures/game-memory.ts';
import {gameEpisodeFamilyKey} from '@lifestream/contracts/game-memory';
test('normal completed typed conversations and retained memory automatically reflect, persist and change later choice',async t=>{
 const root=await mkdtemp(join(tmpdir(),'experience-http-'));t.after(()=>rm(root,{recursive:true,force:true}));const original=FixtureInferenceProvider.prototype.generate,requests:any[]=[];
 FixtureInferenceProvider.prototype.generate=async function*(request,context){requests.push(request);if(request.scope.sessionId==='automatic-memory-worker'){const source=JSON.parse(request.sections.at(-1)!.content).source;yield {kind:'text',text:JSON.stringify({version:2,items:[{key:'project.'+createHash('sha256').update(source).digest('hex').slice(0,16),kind:'experiential',quote:source,meaning:source,stance:'assertion',uncertainty:[],relevance:'Useful attributed synthetic context',dependencies:[]}]})};yield {kind:'done'};return;}
 if(request.scope.sessionId.startsWith('experience:')){const data=JSON.parse(request.sections.at(-1)!.content),refs=data.sources.map((s:any)=>s.id),items=['reading','gardening'].map((topic,i)=>{const old=data.workspace.find((s:any)=>s.id===['a-reading','z-garden'][i]);return {id:['a-reading','z-garden'][i],expectedRevision:old?.revision??0,kind:'project',topic,statement:'Continue the '+topic+' project',nextStep:topic==='reading'?'Compare two essays':'Plan a soil comparison',uncertainty:'medium',sourceRefs:refs,disposition:'open'};});yield {kind:'text',text:JSON.stringify({recordType:'reflectionResult',decision:'change',conclusion:'Independent retained outcomes support next steps.',items,changes:data.episodes.length>=2&&!data.alreadyContributed[0]?.episodes.length?[{dimension:'attentionGardening',delta:.05,episodeRefs:data.episodes.map((e:any)=>e.id),confidence:.9,reason:'Independent outcomes'}]:[]})};yield {kind:'done'};return;}
 const memory=request.sections.find(s=>s.kind==='preparedMemory')!.content;yield {kind:'text',text:memory.includes('Selected eligible continuation')?(memory.includes('Plan a soil comparison')?'Compare soil in two beds, keeping water and light equal.':'Compare the argument in two nature essays.'):'Understood.'};yield {kind:'done'};
 };t.after(()=>{FixtureInferenceProvider.prototype.generate=original;});const clock={now:Date.now()},config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};const installerToken=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex'),options={config,experienceTestClock:()=>clock.now,localAuth:{stateDirectory:join(root,'safety'),installerToken}};let app=createLifestreamServer(options);await app.start();t.after(()=>app.shutdown());let base=`http://127.0.0.1:${app.address().port}`,cookie='',csrf='';const request=(path:string,body?:unknown)=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{origin:base,cookie,'content-type':'application/json','x-lifestream-csrf':csrf},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const setup=await request('/api/auth/v1/setup',{username:'synthetic',password,installerToken});cookie=setup.headers.get('set-cookie')!.split(';')[0]!;const owner=(await setup.json()).session;csrf=owner.csrfToken;
 const a=await (await request('/api/admin/v1/assistants',{displayName:'Synthetic learning Assistant',adaptivePersonaPolicy:{dimensions:[{key:'attentionGardening',valueType:'number',minimum:-1,maximum:1,maxDeltaPerDreamingRun:.05,sensitive:false,activation:'automatic'}]}})).json();assert.equal((await request(`/api/admin/v1/assistants/${a.assistantId}/activate`,{profileId:a.profile.profileId,expectedActiveRevision:null})).status,200);const rel=(await (await request(`/api/admin/v1/assistants/${a.assistantId}/relationships`,{})).json()).relationship,scope={assistantId:a.assistantId,relationshipId:rel.relationshipId},path=`/api/admin/v1/assistants/${a.assistantId}/relationships/${rel.relationshipId}/experience/v1`;
 let view=await (await request(path)).json();assert.equal(view.state.configuration.enabled,false);const configure=()=>({schemaVersion:'1.0.0',operation:'configure',expectedRevision:view.state.revision,enabled:true,frozen:false,retention:'sourceBound',topicPolicies:defaultTopics});assert.equal((await request(path,configure())).status,409,'missing retained processing policy fails closed');assert.equal((await request('/api/runtime/v1/memory',{...scope,enabled:true,expectedRevision:0})).status,200);view=await (await request(path)).json();const configured=await request(path,configure());assert.equal(configured.status,200,await configured.clone().text());view=await configured.json();assert.equal(view.state.scope.principalId,owner.principalId);assert.equal(view.state.configuration.enabled,true);assert.ok(view.state.configuration.processingPolicyRevision>0);assert.equal((await request('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession'})).status,200);
 const turn=async(userInput:string)=>{const response=await request('/api/runtime/v1/messages',{...scope,userInput});const text=await response.text();assert.match(text,/interaction.completed/,text);return text;};
 const retained= (quote:string)=>{
  const records=app.database.connection.prepare("SELECT provenance_json,lifecycle_json,content FROM memories WHERE assistant_id=? AND json_extract(provenance_json,'$.actor')=? AND json_extract(provenance_json,'$.relationshipId')=? AND json_extract(provenance_json,'$.evidenceQuote')=?").all(a.assistantId,owner.principalId,rel.relationshipId,quote);assert.equal(records.length,1,'Actual scoped v2 source was saved');
  const row=records[0]!,provenance=JSON.parse(String(row.provenance_json)),lifecycle=JSON.parse(String(row.lifecycle_json));assert.equal(provenance.transformation,'qualified-semantic-proposal-v2');assert.equal(provenance.epistemicStatus,'assertion');assert.equal(provenance.evidenceQuote,quote);assert.equal(provenance.proposedMeaning,quote);assert.equal(provenance.administrativeOrigin??false,false);assert.equal(provenance.actorId??owner.principalId,owner.principalId);assert.equal(provenance.effectiveUserId??owner.principalId,owner.principalId);assert.equal(provenance.source,'turn:'+provenance.sourceTurnRef);assert.equal(provenance.sourceFamily,'turn:'+provenance.sourceTurnRef);assert.equal(provenance.sourceDigest,createHash('sha256').update(JSON.stringify(quote)).digest('hex'));assert.equal(provenance.proposalVersion,2);assert.equal(provenance.policyRevision,1);assert.equal(lifecycle.status,'active');assert.equal(lifecycle.confidence,null);assert.match(String(row.content),/unverified interpretation/);
  assert.ok(app.database.connection.prepare('SELECT 1 FROM experience_turns WHERE turn_id=?').get(provenance.sourceTurnRef),'The actual completed turn was recorded');t.diagnostic(JSON.stringify({fixture:'saved-v2-owner-source',fields:Object.keys(provenance).sort(),actorBinding:Object.hasOwn(provenance,'actorId')?'explicit-self':'original-channel-or-legacy-self',administrativeOrigin:provenance.administrativeOrigin??false,sourceDigestMatchesExactTurn:true,sourceFamilyMatchesTurn:true,policyRevision:provenance.policyRevision,epistemicStatus:provenance.epistemicStatus,activeRevision:lifecycle.revision,confidence:lifecycle.confidence}));return provenance;
 };
 const waitFor=async(fn:()=>Promise<boolean>)=>{for(let n=0;n<100;n++){if(await fn())return;await delay(50);}assert.fail('bounded wait failed '+JSON.stringify({view,requests:requests.map(r=>r.scope.sessionId)}));};
 await turn('I enjoyed the gardening and reading projects on our first trial day.');await waitFor(async()=>{const v=await (await request('/api/runtime/v1/memory?'+new URLSearchParams(scope))).json();return v.jobs.some((j:any)=>j.state==='saved');});const genuine=retained('I enjoyed the gardening and reading projects on our first trial day.');
 // A caller can present the same apparent qualified metadata via ordinary import,
 // but its original provenance remains nested even after reviewed activation.
 const importedId=crypto.randomUUID(),memoryPath=`/api/admin/v1/assistants/${a.assistantId}/memories`,imported=await request(memoryPath+'/import',{dataScope:'assistant-memories',assistantId:a.assistantId,memories:[{id:importedId,assistantId:a.assistantId,content:`User assertion (unverified interpretation): ${genuine.proposedMeaning}\nEvidence: ${genuine.evidenceQuote}`,provenance:genuine,lifecycle:{status:'active',revision:2},createdAt:new Date().toISOString()}]});assert.equal(imported.status,201,await imported.clone().text());
 const activated=await request(memoryPath+'/'+importedId+'/lifecycle',{status:'active',expectedRevision:1});assert.equal(activated.status,200,await activated.clone().text());
 const {MemoryRepository}=await import('@lifestream/storage-sqlite'),{retainedExperienceSources}=await import('../src/runtime/experience-inputs.ts');const importedRecord=new MemoryRepository(app.database).get(a.assistantId,importedId)!;assert.equal(importedRecord.lifecycle.status,'active');assert.equal(importedRecord.provenance.source,'authenticated-file-import');assert.equal(importedRecord.provenance.transformation,undefined);assert.equal((importedRecord.provenance.importedProvenance as Record<string,unknown>).transformation,'qualified-semantic-proposal-v2');assert.ok(!retainedExperienceSources(new MemoryRepository(app.database),{assistantId:a.assistantId,principalId:owner.principalId,relationshipId:rel.relationshipId},()=>true).some(source=>source.id===importedId));
 await delay(1100);clock.now+=61000;await waitFor(async()=>{view=await (await request(path)).json();return view.state.items.length===2;});
 await turn('I enjoyed comparing garden soil and reading essays during our second independent trial day.');await waitFor(async()=>{const v=await (await request('/api/runtime/v1/memory?'+new URLSearchParams(scope))).json();return v.jobs.filter((j:any)=>j.state==='saved').length===2;});retained('I enjoyed comparing garden soil and reading essays during our second independent trial day.');await delay(1100);clock.now+=61000;await waitFor(async()=>{view=await (await request(path)).json();return view.state.imprints[0].value===.05;});// Foreground selection has an intentional 10ms fail-closed budget. A busy
 // source-suite process may correctly withhold the optional continuation.
 // Account for that exact outcome; do not mistake it for a semantic choice,
 // extend the runtime budget, or silently discard failed attempts.
 let answer='';const continuationAttempts:{selected:boolean;reason:string;skips:number}[]=[];
 for(let attempt=0;attempt<3;attempt++){
  const before=await (await request(path)).json();answer=await turn('What should we work on next?');view=await (await request(path)).json();
  const selected=/Compare soil in two beds/.test(answer);continuationAttempts.push({selected,reason:view.state.lastReason,skips:view.state.funnel.skips});
  if(selected)break;
  assert.equal(view.state.lastReason,'selection_deadline_exceeded',JSON.stringify(continuationAttempts));
  assert.ok(view.state.funnel.skips>before.state.funnel.skips,JSON.stringify(continuationAttempts));
  assert.match(answer,/Understood/,'Only the documented no-continuation response is eligible for a bounded retry.');
 }
 assert.match(answer,/Compare soil in two beds/,JSON.stringify(continuationAttempts));view=await (await request(path)).json();assert.equal(view.state.funnel.eligible,2);assert.equal(view.state.funnel.calls,2);assert.equal(view.state.funnel.outputs,1);assert.ok(view.selections.some((s:any)=>s.selected==='z-garden'&&s.observedOutput));assert.equal(requests.filter(r=>r.scope.sessionId.startsWith('experience:')).length,2);
 await app.shutdown();app=createLifestreamServer(options);await app.start();base=`http://127.0.0.1:${app.address().port}`;const login=await request('/api/auth/v1/sign-in',{username:'synthetic',password});assert.equal(login.status,200);cookie=login.headers.get('set-cookie')!.split(';')[0]!;csrf=(await login.json()).session.csrfToken;view=await (await request(path)).json();assert.equal(view.state.imprints[0].value,.05);assert.equal(view.state.items.length,2);
 assert.equal((await request(path,{schemaVersion:'1.0.0',operation:'configure',expectedRevision:view.state.revision,enabled:true,frozen:true,retention:'sourceBound',topicPolicies:defaultTopics})).status,200);const frozen=await turn('What should we work on next?');assert.doesNotMatch(frozen,/Compare soil/);assert.equal((await request(path,{...configure(),authority:true})).status,422);
});

// Each source below is actually saved by the installed v2 automatic-memory
// worker. The synthetic owner currentness port is explicitly scoped; the two
// HTTP tests exercise the actual enrolled actor/relationship and channel path.
async function v2ExperienceFixture(t:import('node:test').TestContext){
 const {Database,MemoryRepository}=await import('@lifestream/storage-sqlite'),{AutomaticMemory}=await import('../src/runtime/automatic-memory.ts'),{retainedExperienceSources}=await import('../src/runtime/experience-inputs.ts');
 const db=new Database({path:':memory:'});db.migrate();const memories=new MemoryRepository(db),owner={assistantId:crypto.randomUUID(),relationshipId:crypto.randomUUID(),principalId:crypto.randomUUID()};
 const foreignRelationship={...owner,relationshipId:crypto.randomUUID()},foreignPrincipal={...owner,principalId:crypto.randomUUID(),relationshipId:crypto.randomUUID()};const scopes=[owner,foreignRelationship,foreignPrincipal],proofs=new Map<string,import('../src/runtime/automatic-memory.ts').MemoryActorAttribution>();
 let mode:import('../src/runtime/automatic-memory.ts').SemanticMemoryCandidate['stance']='assertion',meaning='',calls=0,allowed=true;
 const same=(a:unknown,b:unknown)=>JSON.stringify(a)===JSON.stringify(b);
 const worker=new AutomaticMemory({database:db,memories,scopeAllowed:scope=>scopes.some(value=>value.principalId===scope.principalId&&value.assistantId===scope.assistantId&&value.relationshipId===scope.relationshipId),actorCurrent:proof=>same(proofs.get(proof.contextRef),proof),provider:()=>({revision:'synthetic-v2-selected',provider:{async *generate(request){calls++;const source=JSON.parse(request.sections.at(-1)!.content).source;yield {kind:'text',text:JSON.stringify({version:2,items:[{key:'experience.'+createHash('sha256').update(source).digest('hex').slice(0,16),kind:'experiential',quote:source,meaning,stance:mode,uncertainty:[],relevance:'Synthetic attributed source.',dependencies:[]}]})};yield {kind:'done'};}}}),idle:()=>true,changed:()=>{}});
 t.after(async()=>{await worker.close();db.close();});for(const scope of scopes)worker.configure(scope,true,0);
 const save=async(label:string,stance:typeof mode='assertion',scope=owner,actor:'owner'|'admin'|'channel'='owner')=>{
  mode=stance;const quote='I enjoyed the gardening project '+label+'.';meaning='MODEL_INTERPRETATION_'+label;const turn=crypto.randomUUID();
  const proof=actor==='channel'?undefined:{actorId:actor==='admin'?crypto.randomUUID():scope.principalId,effectiveUserId:scope.principalId,sessionId:crypto.randomUUID(),contextRef:crypto.randomUUID(),generation:1,authorityRevision:1};if(proof)proofs.set(proof.contextRef,proof);
  assert.equal(worker.enqueue(scope,turn,quote,actor==='admin'?'administrativeTypedActor':'authenticatedTypedOwner',proof).state,'queued');await worker.tick();
  const record=memories.contextRecords(scope.assistantId,scope.principalId,scope.relationshipId).find(r=>r.provenance.sourceTurnRef===turn);assert.ok(record,'actual qualified v2 candidate became retained');assert.equal(record.provenance.transformation,'qualified-semantic-proposal-v2');assert.equal(record.provenance.epistemicStatus,stance);assert.equal(record.provenance.evidenceQuote,quote);assert.equal(record.provenance.proposedMeaning,meaning);assert.equal(record.provenance.sourceFamily,'turn:'+turn);assert.equal(record.provenance.actor,scope.principalId);assert.equal(record.provenance.relationshipId,scope.relationshipId);assert.equal(record.lifecycle.confidence,null);
  if(proof){assert.equal(record.provenance.actorId,proof.actorId);assert.equal(record.provenance.effectiveUserId,scope.principalId);assert.equal(record.provenance.administrativeOrigin,actor==='admin');}
  return {record,quote,turn,scope};
 };
 const projected=()=>retainedExperienceSources(memories,owner,()=>allowed&&worker.policy(owner).enabled);
 return {db,memories,owner,foreignRelationship,foreignPrincipal,worker,save,projected,calls:()=>calls,withdraw:()=>{allowed=false;worker.configure(owner,false,1);}};
}
test('qualified v2 non-assertions, administrative and foreign sources cannot enter experiential reflection',async t=>{
 const f=await v2ExperienceFixture(t);
 for(const stance of ['advice','question','hypothesis','quoted','reported','joke'] as const)await f.save(stance,stance);
 await f.save('administrator','assertion',f.owner,'admin');await f.save('foreign-relationship','assertion',f.foreignRelationship);await f.save('foreign-principal','assertion',f.foreignPrincipal);
 assert.equal(f.calls(),9);assert.deepEqual(f.projected(),[],'Retained v2 records do not grant experiential eligibility by themselves');
});
test('v2 owner assertion evidence is exact, scoped and retires on provenance, revision, deletion or consent change',async t=>{
 const f=await v2ExperienceFixture(t),typed=await f.save('typed'),channel=await f.save('channel','assertion',f.owner,'channel'),before=f.projected();
 // A missing or different actual actor/scope, turn lineage, quote or selected
 // transformation is not the qualified exact retained source. Controlled
 // negative-only DB corruption never supplies positive source authority.
 const provenance=typed.record.provenance,replace=(patch:Record<string,unknown>)=>f.db.connection.prepare('UPDATE memories SET provenance_json=? WHERE id=?').run(JSON.stringify({...provenance,...patch}),typed.record.id);
 for(const patch of [{actor:crypto.randomUUID()},{relationshipId:crypto.randomUUID()},{actorId:crypto.randomUUID()},{effectiveUserId:crypto.randomUUID()},{administrativeOrigin:true},{sourceTurnRef:''},{source:'turn:foreign'},{sourceFamily:'turn:foreign'},{sourceDigest:'invalid'},{evidenceQuote:'unmatched source'},{proposalVersion:1},{epistemicStatus:'userStatement'},{sourceRevision:0},{policyRevision:0},{automaticMemoryKey:'invalid'},{transformation:'foreign-transformation'}]){
  replace(patch);assert.ok(!f.projected().some(source=>source.id===typed.record.id),JSON.stringify(patch));
 }replace({});
 assert.deepEqual(before.map(s=>s.id).sort(),[typed.record.id,channel.record.id].sort(),'Both exact owner attribution paths must produce eligible retained evidence');
 for(const saved of [typed,channel]){const source=before.find(v=>v.id===saved.record.id)!;assert.equal(source.family,'turn:'+saved.turn);assert.equal(source.revision,saved.record.lifecycle.revision);assert.ok(source.content.includes(saved.quote));assert.doesNotMatch(source.content,/MODEL_INTERPRETATION/,'The proposed meaning is not a user statement');assert.equal(source.digest,createHash('sha256').update(source.content).digest('hex'));}
 const {ExperienceRepository}=await import('@lifestream/storage-sqlite'),repo=new ExperienceRepository(f.db),policy={allowed:true,revision:1,dimensions:{}};repo.configure(f.owner,0,{enabled:true,frozen:false,retention:'sourceBound',topicPolicies:defaultTopics},policy);const job=repo.enqueue(f.owner,[before.find(s=>s.id===typed.record.id)!],'project',policy)!;assert.ok(job);assert.equal(repo.current(job),true);
 const retired=f.memories.transition(f.owner.assistantId,typed.record.id,'invalidated',f.owner.principalId,'synthetic withdrawal',typed.record.lifecycle.revision);assert.ok(retired);assert.equal(retired.lifecycle.revision,typed.record.lifecycle.revision+1);repo.reconcile(f.owner,f.projected(),policy);assert.equal(repo.current(job),false);assert.ok(!f.projected().some(s=>s.id===typed.record.id));assert.ok(repo.episodes(f.owner).some(e=>e.id===job.episodeRefs[0]&&e.state==='invalidated'));
 f.memories.forget(f.owner.assistantId,channel.record.id,f.owner.principalId);assert.deepEqual(f.projected(),[]);assert.equal(f.memories.get(f.owner.assistantId,channel.record.id)?.content??'','');
 const after=await f.save('after');assert.ok(f.projected().some(s=>s.id===after.record.id));f.withdraw();assert.deepEqual(f.projected(),[]);
});

test('optional experiential selection records the exact 10ms deadline miss and withholds a continuation',async t=>{
 const {Database}=await import('@lifestream/storage-sqlite'),{ExperientialLearning}=await import('../src/runtime/experience.ts');const db=new Database({path:':memory:'});db.migrate();t.after(()=>db.close());
 const scope={assistantId:crypto.randomUUID(),principalId:crypto.randomUUID(),relationshipId:crypto.randomUUID()},policy={allowed:true,revision:1,dimensions:{}};
 const service=new ExperientialLearning(db,{policy:()=>policy,sources:()=>[],provider:()=>{throw Error('No inference is permitted during selection.');},run:async()=>({state:'suppressed',reason:'unused',completedSteps:0}),idle:()=>false,changed:()=>{}});t.after(()=>service.close());
 service.repository.configure(scope,0,{enabled:true,frozen:false,retention:'sourceBound',topicPolicies:defaultTopics},policy);
 let calls=0;t.mock.method(performance,'now',()=>calls++===0?0:10);
 const selected=service.select(scope,'What should we work on next?',true);assert.equal(selected.item,null);assert.equal(selected.id,'');
 const state=service.repository.read(scope);assert.equal(state.lastReason,'selection_deadline_exceeded');assert.equal(state.funnel.skips,1);assert.equal(state.funnel.outputs,0);assert.deepEqual(service.repository.selections(scope),[]);
});

test('foreground arrival and source withdrawal fence an uncooperative reflection before publication',async t=>{
 const {Database}=await import('@lifestream/storage-sqlite'),{ExperientialLearning}=await import('../src/runtime/experience.ts'),{UnderstandingWorkCoordinator}=await import('@lifestream/runtime/understanding/coordinator');const db=new Database({path:':memory:'});db.migrate();t.after(()=>db.close());let now=Date.now(),sources:any[]=[{id:'retained-synthetic',revision:1,family:'turn:synthetic',digest:createHash('sha256').update('synthetic').digest('hex'),content:'I enjoyed a gardening project',occurredAt:new Date(now).toISOString()}];const scope={assistantId:crypto.randomUUID(),principalId:crypto.randomUUID(),relationshipId:crypto.randomUUID()},policy={allowed:true,revision:1,dimensions:{}},coordinator=new UnderstandingWorkCoordinator({now:()=>now,pressureAllowsWork:()=>true});let release!:()=>void,entered!:()=>void;const held=new Promise<void>(r=>release=r),started=new Promise<void>(r=>entered=r);const provider={tokenize:async()=>({count:40,identity:'fixture'}),async*generate(){entered();await held;yield {kind:'text' as const,text:JSON.stringify({recordType:'reflectionResult',decision:'change',conclusion:'Must never publish.',items:[{id:'late',expectedRevision:0,kind:'project',topic:'gardening',statement:'LATE_PRIVATE_ITEM',nextStep:'Must never be delivered',uncertainty:'medium',sourceRefs:['retained-synthetic'],disposition:'open'}],changes:[]})};yield {kind:'done' as const};}};
 const service=new ExperientialLearning(db,{policy:()=>policy,sources:()=>sources,provider:()=>({provider,revision:'synthetic',preemptionBoundMs:1,slotReleaseBoundMs:1}),run:work=>coordinator.run(work),idle:()=>coordinator.isIdle(),changed:()=>{},now:()=>now});t.after(()=>service.close());service.repository.configure(scope,0,{enabled:true,frozen:false,retention:'sourceBound',topicPolicies:defaultTopics},policy);service.repository.enqueue(scope,sources,'project',policy);now+=60001;const work=service.tick();await started;const finishForeground=coordinator.foregroundStarted();service.foreground();sources=[];service.reconcile(scope);release();await work;finishForeground();const view=service.inspect(scope);assert.equal(view.state.items.length,0);assert.equal(view.state.funnel.calls,1);assert.equal(view.state.funnel.published,0);assert.equal(view.jobs[0]!.state,'cancelled');assert.doesNotMatch(JSON.stringify(view),/LATE_PRIVATE_ITEM/);
});

test('idle visual reflection only collects evidence for supported workspace and fences late source withdrawal',async t=>{
 const {Database}=await import('@lifestream/storage-sqlite'),{ExperientialLearning}=await import('../src/runtime/experience.ts'),{UnderstandingWorkCoordinator}=await import('@lifestream/runtime/understanding/coordinator'),{visualEpisode}=await import('../../../packages/storage-sqlite/test/fixtures/visual-episode.ts');const db=new Database({path:':memory:'});db.migrate();t.after(()=>db.close());let now=Date.now(),idle=false;const scope={assistantId:crypto.randomUUID(),principalId:crypto.randomUUID(),relationshipId:crypto.randomUUID()},policy={allowed:true,revision:1,dimensions:{}},owner={id:'retained-garden-owner',revision:1,family:'turn:synthetic',digest:createHash('sha256').update('I am working on a gardening comparison.').digest('hex'),content:'I am working on a gardening comparison.',occurredAt:new Date(now).toISOString()};let sources:any[]=[owner];const coordinator=new UnderstandingWorkCoordinator({now:()=>now,pressureAllowsWork:()=>true});let release!:()=>void,entered!:()=>void;const held=new Promise<void>(r=>release=r),started=new Promise<void>(r=>entered=r);let captured:any;const provider={tokenize:async()=>({count:40,identity:'scripted-tokenizer'}),async*generate(request:any){captured=JSON.parse(request.sections.at(-1).content);entered();await held;yield {kind:'text' as const,text:JSON.stringify({recordType:'reflectionResult',decision:'change',conclusion:'LATE_VISUAL_REFLECTION',items:[{id:'garden',expectedRevision:1,kind:'project',topic:'gardening',statement:'LATE_VISUAL_ITEM',nextStep:'Ask whether the sampled garden was relevant',uncertainty:'high',sourceRefs:sources.map(s=>s.id),disposition:'open'}],changes:[]})};yield {kind:'done' as const};}};
 const service=new ExperientialLearning(db,{policy:()=>policy,sources:()=>sources,provider:()=>({provider,revision:'scripted',preemptionBoundMs:1,slotReleaseBoundMs:1}),run:work=>coordinator.run(work),idle:()=>idle,changed:()=>{},now:()=>now});t.after(()=>service.close());service.repository.configure(scope,0,{enabled:true,frozen:false,retention:'sourceBound',topicPolicies:defaultTopics},policy);const seed=service.repository.enqueue(scope,[owner],'project',policy)!;now+=60001;assert.ok(service.repository.admit(seed,'scripted'));service.repository.publish(seed,{recordType:'reflectionResult',decision:'change',conclusion:'Owner supports a project.',items:[{id:'garden',expectedRevision:0,kind:'project',topic:'gardening',statement:'Compare two garden beds',nextStep:'Ask about the planned comparison',uncertainty:'medium',sourceRefs:[owner.id],disposition:'open'}],changes:[]},policy,[owner]);service.repository.finish(seed,'published');
 const {episode}=visualEpisode(scope,{enabled:true,revision:1,retentionMs:86400000,retentionPolicyRef:'synthetic-retention'},now);episode.state='retained';episode.summary='Unverified sampled garden bed appearance.';episode.sourceDigest=createHash('sha256').update(JSON.stringify({scope:episode.scope,observations:episode.observations})).digest('hex');const content=JSON.stringify(episode),visual={id:'visual-episode:'+episode.episodeId,revision:1,family:'visual:'+episode.independenceKeys[0],digest:createHash('sha256').update(content).digest('hex'),content,occurredAt:episode.occurredAt};sources=[owner,visual];await service.tick();assert.equal(service.repository.read(scope).funnel.eligible,2);assert.equal(service.repository.read(scope).funnel.calls,0);const visualJob=service.repository.jobs(scope).find(j=>j.state==='queued')!;assert.equal(service.repository.episodes(scope).find(e=>e.id===visualJob.id)!.eligibleReason,'question');await service.tick();assert.equal(service.repository.read(scope).funnel.eligible,2,'same family is not admitted again');idle=true;now+=60001;const work=service.tick();await started;assert.equal(captured.sources.find((s:any)=>s.id===visual.id).family,visual.family);assert.equal(JSON.parse(captured.sources.find((s:any)=>s.id===visual.id).content).memoryRecordId,null);sources=[owner];service.reconcile(scope);release();await work;assert.equal(service.repository.current(visualJob),false);assert.equal(service.repository.read(scope).items[0]!.statement,'Compare two garden beds');assert.doesNotMatch(JSON.stringify(service.inspect(scope)),/LATE_VISUAL_ITEM|LATE_VISUAL_REFLECTION/);idle=false;service.repository.reset(scope,service.repository.read(scope).revision);sources=[owner,visual];const eligible=service.repository.read(scope).funnel.eligible;await service.tick();assert.equal(service.repository.read(scope).funnel.eligible,eligible,'a scene cannot manufacture an unsupported workspace question');
});

for(const cause of ['source','expiry','policy','foreground']as const)test('idle typed game reflection preserves origin and fences suspended '+cause,{timeout:15000},async t=>{
 const {Database}=await import('@lifestream/storage-sqlite'),{ExperientialLearning}=await import('../src/runtime/experience.ts'),{UnderstandingWorkCoordinator}=await import('@lifestream/runtime/understanding/coordinator');const db=new Database({path:':memory:'});db.migrate();t.after(()=>db.close());let now=Date.now(),idle=false;
 const e=fixtureEpisode(now);e.expiresAt=new Date(now+86400000).toISOString();const scope={principalId:e.scope.principalId,assistantId:e.scope.assistantId,relationshipId:e.scope.relationshipId},content=JSON.stringify(e),source={id:'game-episode:'+e.episodeId,revision:e.revision,family:'game:'+gameEpisodeFamilyKey(e),digest:createHash('sha256').update(content).digest('hex'),content,occurredAt:e.occurredFrom};let sources=[source],policy={allowed:true,revision:1,dimensions:{}};
 const coordinator=new UnderstandingWorkCoordinator({now:()=>now,pressureAllowsWork:()=>true});let release!:()=>void,entered!:()=>void;const held=new Promise<void>(r=>release=r),started=new Promise<void>(r=>entered=r);t.after(()=>release());let captured:any;
 const provider={tokenize:async()=>({count:40,identity:'scripted-tokenizer'}),async*generate(request:any){captured=request;entered();await held;yield {kind:'text' as const,text:JSON.stringify({recordType:'reflectionResult',decision:'change',conclusion:'LATE_GAME_REFLECTION',items:[{id:'game-gate',expectedRevision:0,kind:'question',topic:'games',statement:'LATE_GAME_ITEM',nextStep:'Ask about the past gate attempt',uncertainty:'high',sourceRefs:[source.id],disposition:'open'}],changes:[]})};yield {kind:'done' as const};}};
 const service=new ExperientialLearning(db,{policy:()=>policy,sources:()=>sources,provider:()=>({provider,revision:'scripted',preemptionBoundMs:1,slotReleaseBoundMs:1}),run:work=>coordinator.run(work),idle:()=>idle,changed:()=>{},now:()=>now});t.after(()=>service.close());service.repository.configure(scope,0,{enabled:true,frozen:false,retention:'sourceBound',topicPolicies:defaultTopics},policy);
 await service.tick();const job=service.repository.jobs(scope)[0]!;assert.equal(service.repository.read(scope).funnel.eligible,1);assert.equal(service.repository.read(scope).funnel.calls,0);assert.equal(service.repository.episodes(scope)[0]!.occurredAt,e.occurredFrom);assert.equal(db.connection.prepare('SELECT count(*) AS n FROM experience_turns').get()!.n,0);
 idle=true;now+=60001;const work=service.tick();await started;assert.equal(captured.sections.length,9);const input=JSON.parse(captured.sections.at(-1).content);assert.equal(input.sources[0].family,source.family);assert.equal(JSON.parse(input.sources[0].content).scope.timelineId,e.scope.timelineId);assert.deepEqual(input.eligibleAttentionChanges,[]);
 let finish:(()=>void)|undefined;if(cause==='source')sources=[];if(cause==='expiry')now=Date.parse(e.expiresAt);if(cause==='policy')policy={...policy,allowed:false,revision:2};if(cause==='foreground'){finish=coordinator.foregroundStarted();service.foreground();}
 service.reconcile(scope);release();await work;finish?.();const view=service.inspect(scope);assert.equal(view.state.funnel.calls,1);assert.equal(view.state.funnel.published,0);assert.equal(view.state.items.length,0);assert.doesNotMatch(JSON.stringify(view),/LATE_GAME_ITEM|LATE_GAME_REFLECTION/);
});
test('prepared continuations recheck retained source and current policy on use, including after restart',async t=>{
 const {Database}=await import('@lifestream/storage-sqlite');
 const {ExperientialLearning}=await import('../src/runtime/experience.ts');
 const {randomUUID}=await import('node:crypto');
 const root=await mkdtemp(join(tmpdir(),'experience-boundary-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const scope={assistantId:randomUUID(),principalId:randomUUID(),relationshipId:randomUUID()};
 const policy={allowed:true,revision:1,dimensions:{}};
 let now=Date.now(),sources=[{id:'s1',revision:1,family:'turn:a',content:'Working on gardening',occurredAt:new Date(now).toISOString(),digest:'1'.repeat(64)}];
 const open=()=>{
  const db=new Database({path:join(root,'db.sqlite')});
  db.migrate();
  const service=new ExperientialLearning(db,{now:()=>now,policy:()=>policy,sources:()=>sources,provider:()=>{throw Error('unexpected inference');},run:async()=>({state:'suppressed',reason:'unused',completedSteps:0}),idle:()=>false,changed:()=>{}});
  return {service,close:async()=>{await service.close();db.close();}};
 };
 let app=open();
 t.after(()=>app.close());
 const first=app.service.repository;
 first.configure(scope,0,{enabled:true,frozen:false,retention:'sourceBound',topicPolicies:defaultTopics},policy);
 const job=first.enqueue(scope,sources,'project',policy)!;
 now+=60001;
 assert.ok(first.admit(job,'fixture'));
 first.publish(job,{recordType:'reflectionResult',decision:'change',items:[{id:'project',expectedRevision:0,kind:'project',topic:'gardening',statement:'WITHDRAWN-PROJECT',nextStep:'Check plant height',uncertainty:'medium',sourceRefs:['s1'],disposition:'open'}],changes:[],conclusion:'WITHDRAWN-PROJECT'},policy,sources);
 first.finish(job,'published');
 const prior=app.service.boundary(scope);
 await app.close();
 app=open();
 assert.equal(app.service.boundary(scope),prior);
 sources=[{...sources[0]!,revision:2,digest:'2'.repeat(64),content:'Correction'}];
 assert.notEqual(app.service.boundary(scope),prior);
 assert.doesNotMatch(JSON.stringify(app.service.repository.read(scope)),/WITHDRAWN-PROJECT/);
 const current=app.service.boundary(scope);
 policy.allowed=false;
 assert.notEqual(app.service.boundary(scope),current);
 assert.equal(app.service.repository.read(scope).configuration.enabled,false);
 await app.close();
 app=open();
 assert.equal(app.service.select(scope,'What should we do next?',true).item,null);
 assert.doesNotMatch(JSON.stringify(app.service.inspect(scope)),/WITHDRAWN-PROJECT/);
});

test('a late persisted selection is withheld without a misleading selected receipt',async t=>{
 const {Database}=await import('@lifestream/storage-sqlite');
 const {ExperientialLearning}=await import('../src/runtime/experience.ts');
 const db=new Database({path:':memory:'});db.migrate();t.after(()=>db.close());
 const scope={assistantId:crypto.randomUUID(),principalId:crypto.randomUUID(),relationshipId:crypto.randomUUID()};
 const policy={allowed:true,revision:1,dimensions:{}};
 const app=new ExperientialLearning(db,{policy:()=>policy,sources:()=>[],provider:()=>{throw Error('unexpected provider');},run:async()=>({state:'suppressed',reason:'unused',completedSteps:0}),idle:()=>false,changed:()=>{}});
 t.after(()=>app.close());
 app.repository.configure(scope,0,{enabled:true,frozen:false,retention:'sourceBound',topicPolicies:defaultTopics},policy);
 const record=app.repository.recordSelection.bind(app.repository);
 let late=false;
 t.mock.method(app.repository,'recordSelection',(...args:Parameters<typeof record>)=>{const result=record(...args);late=true;return result;});
 t.mock.method(performance,'now',()=>late?10:0);
 const selected=app.select(scope,'What should we work on next?',true);
 assert.equal(selected.item,null);assert.equal(selected.id,'');
 assert.equal(app.repository.read(scope).funnel.skips,1);
 assert.deepEqual(app.repository.selections(scope),[]);
});
for(const event of ['freeze','forget','reset','wallRollback','late'] as const)test('held reflection cannot publish after '+event+' and recovery',async t=>{
 const {Database}=await import('@lifestream/storage-sqlite');
 const {ExperientialLearning}=await import('../src/runtime/experience.ts');
 const {UnderstandingWorkCoordinator}=await import('@lifestream/runtime/understanding/coordinator');
 const root=await mkdtemp(join(tmpdir(),'experience-cancellation-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const path=join(root,'db.sqlite');
 const scope={assistantId:crypto.randomUUID(),principalId:crypto.randomUUID(),relationshipId:crypto.randomUUID()};
 const policy={allowed:true,revision:1,dimensions:{attentionGardening:{minimum:-1,maximum:1,delta:.05}}};
 let now=Date.now(),calls=0;
 let sources=[1,2].map(n=>({id:'s'+n,revision:1,family:'turn:'+n,content:'I enjoyed gardening '+n+' and want to continue gardening.',occurredAt:new Date(now).toISOString(),digest:String(n).repeat(64)}));
 const started=Promise.withResolvers<void>(),held=Promise.withResolvers<void>();
 const coordinator=new UnderstandingWorkCoordinator({now:()=>now,pressureAllowsWork:()=>true});
 const episodeRefs:string[]=[];
 const provider={tokenize:async()=>({count:40,identity:'fixture'}),async*generate(){
  calls++;
  started.resolve();
  await held.promise;
  yield {kind:'text' as const,text:JSON.stringify({recordType:'reflectionResult',decision:'change',conclusion:'STALE_RESULT',
   items:[{id:'z',expectedRevision:0,kind:'project',topic:'gardening',statement:'STALE_RESULT',nextStep:'STALE_RESULT',uncertainty:'medium',sourceRefs:['s1','s2'],disposition:'open'}],
   changes:[{dimension:'attentionGardening',delta:.05,episodeRefs,confidence:.9,reason:'STALE_RESULT'}]})};
  yield {kind:'done' as const};
 }};
 const open=()=>{
  const db=new Database({path});
  db.migrate();
  const service=new ExperientialLearning(db,{now:()=>now,policy:()=>policy,sources:()=>sources,provider:()=>({provider,revision:'synthetic',preemptionBoundMs:1,slotReleaseBoundMs:1}),run:work=>coordinator.run(work),idle:()=>coordinator.isIdle(),changed:()=>{}});
  return {service,close:async()=>{await service.close();db.close();}};
 };
 const old=open(),repo=old.service.repository;
 const config={enabled:true,frozen:false,retention:'sourceBound' as const,topicPolicies:defaultTopics};
 repo.configure(scope,0,config,policy);
 for(const source of sources)episodeRefs.push(repo.enqueue(scope,[source],'project',policy)!.id);
 now+=59999;
 await old.service.tick();
 assert.equal(calls,0);
 now+=1;
 const work=old.service.tick();
 let restored:ReturnType<typeof open>|undefined;
 try{
  await Promise.race([started.promise,work.then(()=>assert.fail('provider was never admitted'))]);
  assert.equal(calls,1);
  if(event==='freeze')repo.configure(scope,repo.read(scope).revision,{...config,frozen:true},policy);
  if(event==='reset')repo.reset(scope,repo.read(scope).revision);
  if(event==='forget'){sources=[];old.service.reconcile(scope);}
  if(event==='wallRollback')now--;
  if(event==='late')now+=120000;
  // Reopen the same file before the previous process releases its stale result.
  if(event!=='late'&&event!=='wallRollback')restored=open();
  held.resolve();
  await work;
  restored??=open();
  const current=restored.service;
  if(event==='freeze')current.repository.configure(scope,current.repository.read(scope).revision,config,policy);
  const inspected=current.inspect(scope);
  assert.doesNotMatch(JSON.stringify(inspected),/STALE_RESULT/);
  assert.equal(inspected.state.funnel.calls,1);
  assert.equal(inspected.state.funnel.published,0);
  assert.ok(inspected.state.imprints.every(i=>i.learned===0));
  assert.equal(current.select(scope,'What should we work on next?',true).item,null);
 }finally{
  held.resolve();await work;await restored?.close();await old.close();
 }
});
test('an independent SQLite writer cannot occupy the conversation path for its general busy timeout',async t=>{
 const {Database}=await import('@lifestream/storage-sqlite');
 const {ExperientialLearning}=await import('../src/runtime/experience.ts');
 const root=await mkdtemp(join(tmpdir(),'experience-pressure-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const path=join(root,'db.sqlite');
 const db=new Database({path,busyTimeoutMs:250});db.migrate();t.after(()=>db.close());
 const writer=new Database({path});t.after(()=>writer.close());
 const scope={assistantId:crypto.randomUUID(),principalId:crypto.randomUUID(),relationshipId:crypto.randomUUID()};
 const policy={allowed:true,revision:1,dimensions:{}};
 const app=new ExperientialLearning(db,{policy:()=>policy,sources:()=>[],provider:()=>{throw Error('unexpected provider');},run:async()=>({state:'suppressed',reason:'unused',completedSteps:0}),idle:()=>false,changed:()=>{}});
 t.after(()=>app.close());
 app.repository.configure(scope,0,{enabled:true,frozen:false,retention:'sourceBound',topicPolicies:defaultTopics},policy);
 app.reconcile(scope);
 writer.exec('BEGIN IMMEDIATE');
 try{
  const before=performance.now();
  const selection=app.select(scope,'What should we work on next?',true);
  assert.ok(performance.now()-before<100,'must skip the optional lookup instead of waiting for the writer');
  assert.equal(selection.item,null);
  assert.equal(selection.id,'');
  assert.equal(selection.boundary,app.boundary(scope));
  assert.deepEqual(app.repository.selections(scope),[]);
 }finally{writer.exec('ROLLBACK');}
 assert.equal(db.connection.prepare('PRAGMA busy_timeout').get()?.timeout,250);
 assert.ok(app.select(scope,'What should we work on next?',true).id);
 assert.equal(db.connection.prepare('PRAGMA busy_timeout').get()?.timeout,250);
});

test('indexing retained experience history requires explicit local selection and never enables learning',async t=>{
 const root=await mkdtemp(join(tmpdir(),'experience-history-host-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const config=loadProfile('test');
 config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
 const plan={experienceHistorySchemaPlan:'experience-history/1' as const};
 assert.throws(()=>createLifestreamServer({config,...plan}),/experience_history_requires_authenticated_host/);
 config.authority.authentication='local-password';
 const localAuth={stateDirectory:join(root,'safety'),installerToken:randomBytes(32).toString('hex')};
 assert.throws(()=>createLifestreamServer({config,localAuth,experienceHistorySchemaPlan:'other' as never}),
  /experience_history_requires_authenticated_host/);
 const run=async(indexed:boolean)=>{
  const app=createLifestreamServer({config,localAuth,...(indexed?plan:{})});
  try{
   await app.start();
   assert.equal(!!app.database.readGet("SELECT 1 FROM schema_migrations WHERE id=103"),indexed);
   assert.equal(!!app.database.readGet("SELECT 1 FROM sqlite_schema WHERE name='experience_retained_summary'"),indexed);
   assert.equal(app.database.readGet('SELECT count(*) AS n FROM experience_state')?.n,0);
  }finally{await app.shutdown();}
 };
 await run(false);
 await run(true);
 await run(true);
});
