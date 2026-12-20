import test from 'node:test';
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import {RelationshipRecovery} from '../../../apps/server/src/admin/relationship-recovery.ts';
import {MemoryRepository} from '../src/memory.ts';
import {RecoveryJournal} from '../../../apps/server/src/admin/recovery-journal.ts';
import assert from 'node:assert/strict';
import {Database} from '../src/database.ts';
import {loadResearchMigrations} from '../src/migrations/index.ts';
import {loadCalendarBasicMigrations,assertCalendarMigrationInventory} from '../src/mobile-calendar-migrations.ts';
import {compileDiscoveryCandidates} from '../../../apps/server/src/admin/discovery-candidates.ts';
import {ResearchLibrary,type ResearchContext,type ResearchBatch} from '../src/research-library.ts';

const DAY=86400000,START=Date.UTC(2026,0,1);
function fixture(){
 const db=new Database({path:':memory:',migrations:loadResearchMigrations(loadCalendarBasicMigrations(true,true,true))});
 const rows=db.migrate();let now=START;
 const auth:ResearchContext={scope:{assistantId:'a',userId:'u',relationshipId:'r',deploymentId:'d'},policyRevision:'p1',recoveryEpoch:'current:0',allowRead:true,allowSave:true,fixedEdition:true,current:()=>true};
 const lib=new ResearchLibrary(db,()=>now);
 const batch:ResearchBatch={
  topic:{topicId:'topic-1',title:'Quartz original edition',aliases:['Quartz'],edition:'original',language:'en',purpose:'answer',boundary:'none'},
  sources:[{sourceId:'source-1',revisionId:'source-rev-1',family:'publisher-a',publisher:'Synthetic Publisher A',title:'Fixture edition manual',url:'https://example.test/manual',locator:'section 1',edition:'original',language:'en',sourceType:'manual',publishedAt:null,updatedAt:null,retrievedAt:START,checkedAt:START,digest:'a'.repeat(64),extractor:'fixture-v1',rightsPolicy:'synthetic-derived-license',rightsUntil:null,rights:'derived'}],
  claims:[{claimId:'claim-1',revisionId:'claim-rev-1',statement:'The quartz key opens the north door.',subject:'quartz key',predicate:'opens',value:'north door',edition:'original',effectiveFrom:null,effectiveUntil:null,asOf:START,checkedAt:START,uncertainty:'source assertion',spoilerClass:'none',epistemicClass:'source assertion',verificationMode:'on_change',nextCheckAt:null,usableUntil:null,purgeAfter:null}],
  evidence:[{claimRevision:'claim-rev-1',sourceRevision:'source-rev-1',locator:'section 1',stance:'support',disposition:'paraphrased',entailment:'manual states door identity'}],
  check:{checkId:'check-1',from:START-DAY,through:START,checkedThrough:START,attempted:['publisher-a'],completeSources:['publisher-a'],status:'complete',completedAt:START,reason:'fixture'}
 };
 return {db,rows,lib,auth,batch,advance:(ms:number)=>now+=ms};
}
test('upgrade from populated schema 95 is additive, exact and repeatable',()=>{
 const root=mkdtempSync(join(tmpdir(),'research-95-')),path=join(root,'state.sqlite'),old=loadCalendarBasicMigrations(true,true,true);
 let db=new Database({path,migrations:old});
 try{const before=db.migrate();assert.equal(before.at(-1)?.id,95);assert.equal(before.length,85);
  db.exec("INSERT INTO mobile_context_enrollments VALUES('e','p','x',NULL,'eventKit',7,'unbound','{}','synthetic',NULL)");
  const data=db.readAll('SELECT * FROM mobile_context_enrollments');db.close();
  const plan=loadResearchMigrations(old);db=new Database({path,migrations:plan});
  assertCalendarMigrationInventory(db,true,true,true,true);
  const upgraded=db.migrate();assert.equal(upgraded.length,86);assert.equal(upgraded.at(-1)?.id,96);assert.equal(upgraded.at(-1)?.digest,plan.at(-1)?.digest);
  assertCalendarMigrationInventory(db,true,true,true,true);assert.throws(()=>assertCalendarMigrationInventory(db,true,true,true));
  assert.deepEqual(db.migrate(),upgraded);
  assert.deepEqual(db.readAll('SELECT * FROM mobile_context_enrollments'),data);
  assert.deepEqual(db.readAll('SELECT id,name,digest,applied_at AS appliedAt FROM schema_migrations WHERE id<=95 ORDER BY id'),before);
  assert.deepEqual(db.connection.prepare('PRAGMA foreign_key_check').all(),[]);
  db.connection.prepare("INSERT INTO research_projection_fts(research_projection_fts,rank) VALUES('integrity-check',1)").run();
 }finally{db.close();rmSync(root,{recursive:true,force:true});}
});
test('fixed edition survives three years offline with unchanged verification, replay and scope fencing',()=>{
 const f=fixture();try{
 const token=f.lib.snapshot(f.auth,f.batch.topic.topicId),committed=f.lib.commit(f.auth,token,f.batch);
 assert.deepEqual(f.lib.commit(f.auth,token,f.batch),committed);
 f.advance(365*3*DAY);f.lib.cleanupExpired();
 const view=f.lib.read(f.auth,f.batch.topic.topicId)!;assert.equal(view.claims.length,1);assert.equal(view.claims[0]?.checkedAt,START);
 assert.equal(view.claims[0]?.sources[0]?.url,'https://example.test/manual');
 assert.equal(f.lib.search({...f.auth,scope:{...f.auth.scope,userId:'other'}},'Quartz').length,0);
 assert.equal(f.lib.read({...f.auth,scope:{...f.auth.scope,userId:'other'}},f.batch.topic.topicId),undefined);
 assert.throws(()=>f.lib.commit({...f.auth,allowSave:false},token,f.batch),/research_unavailable/);
 assert.equal(f.lib.isCurrent(f.auth,view.token),true);
 }finally{f.db.close();}
});
test('partial coverage cannot advance complete interval; mutable claim deadlines fence queued output and historical view qualifies',()=>{
 const f=fixture();try{
 const cl=f.batch.claims[0]!;Object.assign(cl,{verificationMode:'time_bounded',nextCheckAt:START+DAY,usableUntil:START+DAY,purgeAfter:START+DAY*7});
 f.batch.check.status='partial';f.batch.check.completeSources=[];f.batch.check.checkedThrough=null;
 f.lib.commit(f.auth,f.lib.snapshot(f.auth,f.batch.topic.topicId),f.batch);
 const queued=f.lib.read(f.auth,f.batch.topic.topicId)!;assert.equal(queued.claims.length,1);assert.equal(queued.checks[0]?.checkedThrough,null);
 f.advance(DAY);assert.equal(f.lib.isCurrent(f.auth,queued.token),false);assert.equal(f.lib.read(f.auth,f.batch.topic.topicId)!.claims.length,0);
 const historical=f.lib.read(f.auth,f.batch.topic.topicId,{historicalAt:START})!;assert.equal(historical.claims[0]?.status,'historical');assert.equal(historical.claims[0]?.checkedAt,START);
 }finally{f.db.close();}
});
test('atomic failure, rights and scoped source exclusion fence replay and queued answers',()=>{
 const f=fixture();try{
 const t=f.lib.snapshot(f.auth,f.batch.topic.topicId);const wrong=structuredClone(f.batch);wrong.sources[0]!.rights='metadata';
 assert.throws(()=>f.lib.commit(f.auth,t,wrong));assert.equal(f.lib.read(f.auth,f.batch.topic.topicId),undefined);
 f.lib.commit(f.auth,t,f.batch);const queued=f.lib.read(f.auth,f.batch.topic.topicId)!;
 f.auth.recoveryEpoch='current:1';
 assert.equal(f.lib.isCurrent(f.auth,queued.token),false);
 f.db.transaction(tx=>ResearchLibrary.applyExclusion(tx,f.auth.scope,{kind:'source',id:'source-1'},f.auth.recoveryEpoch,START));
 assert.equal(f.lib.read(f.auth,f.batch.topic.topicId)!.claims.length,0);
 assert.equal(f.lib.search(f.auth,'north door').length,0);assert.equal(f.db.readGet<{n:number}>("SELECT count(*) n FROM research_projection_fts WHERE research_projection_fts MATCH 'north'")?.n,0);
 const retry=structuredClone(f.batch);retry.check.checkId='check-2';
 assert.throws(()=>f.lib.commit(f.auth,f.lib.snapshot(f.auth,f.batch.topic.topicId),retry));
 assert.equal(f.db.readGet<{n:number}>('SELECT count(*) n FROM research_edges')?.n,0);
 }finally{f.db.close();}
});

test('owner-local recovery journal fences older populated backup before replay and removes excluded dependent data after replay',async()=>{
 const root=mkdtempSync(join(tmpdir(),'research-restore-')),plan=loadResearchMigrations(),f=fixture();
 const path=join(root,'live.sqlite'),backup=join(root,'old.sqlite'),journalDirectory=join(root,'journal');
 let db=new Database({path,migrations:plan});db.migrate();db.exec('CREATE TABLE assistant_relationships (relationship_id TEXT PRIMARY KEY, assistant_id TEXT NOT NULL,user_id TEXT NOT NULL,payload_json TEXT NOT NULL)');
 try{
  let journal=new RecoveryJournal(db,journalDirectory);
  const scope={assistantId:randomUUID(),userId:randomUUID(),relationshipId:randomUUID(),deploymentId:randomUUID()};
  const relationship={...scope,revision:1,status:'active',candidates:[]};db.connection.prepare('INSERT INTO assistant_relationships VALUES (?,?,?,?)').run(scope.relationshipId,scope.assistantId,scope.userId,JSON.stringify(relationship));
  const ctx:ResearchContext={...f.auth,scope,recoveryEpoch:'current:0',current:()=>journal.currency==='current'};
  let lib=new ResearchLibrary(db,()=>START);
  lib.commit(ctx,lib.snapshot(ctx,f.batch.topic.topicId),f.batch);
  await db.backup(backup);
  const intent=journal.admit({operationId:randomUUID(),idempotencyKey:randomUUID(),requestDigest:'a'.repeat(64),actor:scope.userId,assistantId:scope.assistantId,relationshipId:scope.relationshipId,action:'delete-source',researchExclusion:{deploymentId:scope.deploymentId,kind:'source',id:'source-1'},rootRecordIds:[],rootMemoryIds:[],rootProfileIds:[],recordIds:[],memoryIds:[],profileIds:[],sourceDigests:[],contentDigests:[],createdAt:new Date(START).toISOString()});
  ctx.recoveryEpoch='current:1';
  assert.throws(()=>lib.read(ctx,f.batch.topic.topicId)); // interruption after admission
  db.transaction(tx=>ResearchLibrary.applyExclusion(tx,scope,intent.researchExclusion!,ctx.recoveryEpoch,START));
  assert.equal(lib.read(ctx,f.batch.topic.topicId)!.claims.length,0);
  db.close();db=new Database({path:backup,migrations:plan});db.migrate();journal=new RecoveryJournal(db,journalDirectory);
  assert.equal(journal.snapshot().intents.length,1);
  lib=new ResearchLibrary(db,()=>START);
  assert.throws(()=>lib.read(ctx,f.batch.topic.topicId)); // restored payload withheld
  assert.throws(()=>lib.search(ctx,'north door')); // old FTS also withheld
  const recovery=new RelationshipRecovery(db,new MemoryRepository(db),journalDirectory);assert.equal(recovery.pending(relationship as never),true);assert.equal(recovery.researchEpoch(scope.relationshipId),'current:1');assert.equal(recovery.researchEpoch('unrelated'),'current:0');recovery.recover();
  assert.equal(db.readGet<{epoch:number}>('SELECT epoch FROM relationship_recovery_currency WHERE singleton=1')?.epoch,1);
  assert.equal(lib.read(ctx,f.batch.topic.topicId)!.claims.length,0);
  assert.equal(lib.search(ctx,'north door').length,0);assert.equal(db.readGet<{n:number}>("SELECT count(*) n FROM research_projection_fts WHERE research_projection_fts MATCH 'north'")?.n,0);
  db.connection.prepare("INSERT INTO research_projection_fts(research_projection_fts,rank) VALUES('integrity-check',1)").run();
  const retry=structuredClone(f.batch);retry.check.checkId='check-retry';
  assert.throws(()=>lib.commit(ctx,lib.snapshot(ctx,retry.topic.topicId),retry));
 }finally{db.close();f.db.close();rmSync(root,{recursive:true,force:true});}
});
test('conflicting values stay visibly disputed, mirrored bytes do not count as independent support',()=>{
 const f=fixture();try{
  const src=f.batch.sources[0]!,claim=f.batch.claims[0]!;
  f.batch.sources.push({...src,sourceId:'mirror',revisionId:'mirror-r',family:'mirror'});
  f.batch.sources.push({...src,sourceId:'other',revisionId:'other-r',family:'other',digest:'b'.repeat(64)});
  f.batch.claims.push({...claim,claimId:'claim-2',revisionId:'claim-r2',value:'south door',statement:'The quartz key opens the south door.'});
  f.batch.evidence.push({...f.batch.evidence[0]!,sourceRevision:'mirror-r'});
  f.batch.evidence.push({...f.batch.evidence[0]!,claimRevision:'claim-r2',sourceRevision:'other-r'});
  f.lib.commit(f.auth,f.lib.snapshot(f.auth,f.batch.topic.topicId),f.batch);
  const claims=f.lib.read(f.auth,f.batch.topic.topicId)!.claims;assert.equal(claims.length,2);assert.ok(claims.every(c=>c.status==='conflict'));assert.equal(claims.find(c=>c.claimId==='claim-1')?.families.length,1);
 }finally{f.db.close();}
});
test('a hard source rights deadline and observed backward clock jump cannot renew use',()=>{
 const f=fixture();try{
  f.batch.sources[0]!.rightsUntil=START+DAY;
  f.lib.commit(f.auth,f.lib.snapshot(f.auth,f.batch.topic.topicId),f.batch);
  const token=f.lib.read(f.auth,f.batch.topic.topicId)!.token;
  f.advance(DAY);assert.equal(f.lib.isCurrent(f.auth,token),false);
  assert.equal(f.lib.read(f.auth,f.batch.topic.topicId)!.claims.length,0);
  f.lib.cleanupExpired();f.advance(-DAY);assert.throws(()=>f.lib.read(f.auth,f.batch.topic.topicId));
 }finally{f.db.close();}
});
test('scoped FTS indexes labels and current checked statements only; no raw evidence or foreign-scope hit',()=>{
 const f=fixture();try{
  f.batch.topic.aliases.push('Opaline artifact');f.batch.evidence[0]!.entailment='Synthetic passage marker NEVERINDEX';
  f.batch.claims[0]!.spoilerClass='premise';f.auth.allowSpoiler=s=>s==='premise';
  const token=f.lib.snapshot(f.auth,f.batch.topic.topicId);f.lib.commit(f.auth,token,f.batch);
  assert.equal(f.lib.search(f.auth,'opaline artifact').length,1);
  assert.equal(f.lib.search(f.auth,'north door quartz').length,1);
  assert.equal(f.lib.search(f.auth,'NEVERINDEX').length,0);
  assert.equal(f.lib.search({...f.auth,allowSpoiler:()=>false},'north door').length,0);
  assert.equal(f.lib.search({...f.auth,scope:{...f.auth.scope,userId:'other'}},'opaline').length,0);
  assert.equal(f.lib.search({...f.auth,policyRevision:'new-policy'},'opaline').length,0);
  assert.throws(()=>f.lib.search({...f.auth,recoveryEpoch:'current:1'},'opaline'));
  const replacement=structuredClone(f.batch);replacement.sources=[];replacement.claims[0]!.revisionId='claim-rev-2';replacement.claims[0]!.supersedes='claim-rev-1';replacement.claims[0]!.statement='The quartz key opens the east door.';replacement.claims[0]!.value='east door';replacement.evidence[0]!.claimRevision='claim-rev-2';replacement.check.checkId='check-2';
  f.lib.commit(f.auth,f.lib.snapshot(f.auth,replacement.topic.topicId),replacement);
  assert.equal(f.lib.search(f.auth,'north door').length,0);
  assert.equal(f.lib.search(f.auth,'east door').length,1);
  assert.equal(f.db.readGet<{n:number}>("SELECT count(*) n FROM research_projection_fts WHERE research_projection_fts MATCH 'north'")?.n,0);
  f.db.transaction(tx=>ResearchLibrary.purgeRelationship(tx,f.auth.scope.relationshipId));
  assert.equal(f.lib.search(f.auth,'opaline').length,0);
  assert.equal(f.db.readGet<{n:number}>("SELECT count(*) n FROM research_projection_fts WHERE research_projection_fts MATCH 'east'")?.n,0);
  f.db.connection.prepare("INSERT INTO research_projection_fts(research_projection_fts,rank) VALUES('integrity-check',1)").run();
 }finally{f.db.close();}
});

test('FTS claim deadlines are fenced before cleanup and index text is removed after cleanup',()=>{
 const f=fixture();try{
  f.batch.sources[0]!.rightsUntil=START+DAY;
  f.lib.commit(f.auth,f.lib.snapshot(f.auth,f.batch.topic.topicId),f.batch);
  assert.equal(f.lib.search(f.auth,'north door').length,1);
  f.advance(DAY);assert.equal(f.lib.search(f.auth,'north door').length,0);
  f.lib.cleanupExpired();assert.equal(f.db.readGet<{n:number}>("SELECT count(*) n FROM research_projection_fts WHERE research_projection_fts MATCH 'north'")?.n,0);
 }finally{f.db.close();}
});

test('ephemeral schema-compatible TopicBrief works with existing compiler and is fenced on exclusion',()=>{
 const f=fixture();try{
  f.auth.scope={assistantId:randomUUID(),userId:randomUUID(),relationshipId:randomUUID(),deploymentId:randomUUID()};
  f.lib.commit(f.auth,f.lib.snapshot(f.auth,f.batch.topic.topicId),f.batch);
  const projection=f.lib.briefProjection(f.auth,f.batch.topic.topicId,'configuration:fixture')!;
  assert.ok(projection);assert.equal(projection.brief.recordType,'topicBrief');
  assert.equal(compileDiscoveryCandidates(projection.brief,'a'.repeat(64),START).length,1);
  assert.ok(f.lib.isCurrent(f.auth,projection.token));
  f.auth.recoveryEpoch='current:1';f.db.transaction(tx=>ResearchLibrary.applyExclusion(tx,f.auth.scope,{kind:'claim',id:'claim-1'},f.auth.recoveryEpoch,START));
  assert.equal(f.lib.isCurrent(f.auth,projection.token),false);
  assert.equal(f.lib.briefProjection(f.auth,f.batch.topic.topicId,'configuration:fixture'),undefined);
  assert.equal(f.db.readGet<{n:number}>("SELECT count(*) n FROM understanding_artifacts")?.n,0);
 }finally{f.db.close();}
});
test('reidentified claim and source identities cannot resurrect removed content, with scope-local digests',()=>{
 const f=fixture();try{
  const old=structuredClone(f.batch);f.lib.commit(f.auth,f.lib.snapshot(f.auth,old.topic.topicId),old);
  f.auth.recoveryEpoch='current:1';f.db.transaction(tx=>ResearchLibrary.applyExclusion(tx,f.auth.scope,{kind:'claim',id:'claim-1'},f.auth.recoveryEpoch,START));
  const renamed=structuredClone(old);renamed.claims[0]!.claimId='new-claim';renamed.claims[0]!.revisionId='new-revision';renamed.claims[0]!.statement='  THE QUARTZ KEY OPENS THE NORTH DOOR. ';renamed.evidence[0]!.claimRevision='new-revision';renamed.check.checkId='retry-claim';
  assert.throws(()=>f.lib.commit(f.auth,f.lib.snapshot(f.auth,old.topic.topicId),renamed));
  renamed.claims[0]!.statement='Key opens north';assert.throws(()=>f.lib.commit(f.auth,f.lib.snapshot(f.auth,old.topic.topicId),renamed));
  f.auth.recoveryEpoch='current:2';f.db.transaction(tx=>ResearchLibrary.applyExclusion(tx,f.auth.scope,{kind:'source',id:'source-1'},f.auth.recoveryEpoch,START));
  renamed.claims=[];renamed.evidence=[];renamed.check.checkId='retry-source';renamed.sources[0]!.revisionId='new-source-rev';renamed.sources[0]!.sourceId='new-source';renamed.sources[0]!.url='https://example.test/mirror';
  assert.throws(()=>f.lib.commit(f.auth,f.lib.snapshot(f.auth,old.topic.topicId),renamed));
  const other={...f.auth,scope:{...f.auth.scope,relationshipId:'other',userId:'other'},recoveryEpoch:'current:0'};
  assert.doesNotThrow(()=>f.lib.commit(other,f.lib.snapshot(other,old.topic.topicId),old));
  assert.equal(f.lib.read(other,old.topic.topicId)!.claims.length,1);
 }finally{f.db.close();}
});
test('cold relationship purge fences pre-admission token; current identity unique independent of topic and caller ID',()=>{
 const f=fixture();try{
  const t=f.lib.snapshot(f.auth,f.batch.topic.topicId);
  f.db.transaction(tx=>ResearchLibrary.purgeRelationship(tx,f.auth.scope.relationshipId,'current:1'));
  assert.throws(()=>f.lib.commit(f.auth,t,f.batch));
  f.auth.recoveryEpoch='current:1';assert.equal(f.lib.isCurrent(f.auth,t),false);
  f.lib.commit(f.auth,f.lib.snapshot(f.auth,f.batch.topic.topicId),f.batch);
  const second=structuredClone(f.batch);second.claims[0]!.claimId='new-id';second.claims[0]!.revisionId='new-rev';second.claims[0]!.subject=' QUARTZ  KEY ';second.evidence[0]!.claimRevision='new-rev';second.check.checkId='new-check';
  assert.throws(()=>f.lib.commit(f.auth,f.lib.snapshot(f.auth,second.topic.topicId),second));
  second.topic.topicId='another-topic';assert.throws(()=>f.lib.commit(f.auth,f.lib.snapshot(f.auth,second.topic.topicId),second));
  assert.equal(f.lib.read(f.auth,f.batch.topic.topicId)!.claims.length,1);
 }finally{f.db.close();}
});
test('journal-captured source identity blocks restore preceding first source row',async()=>{
 const root=mkdtempSync(join(tmpdir(),'research-pre-row-')),path=join(root,'live.sqlite'),backup=join(root,'old.sqlite'),journalDirectory=join(root,'journal'),plan=loadResearchMigrations(),f=fixture();
 let db=new Database({path,migrations:plan});db.migrate();db.exec('CREATE TABLE assistant_relationships (relationship_id TEXT PRIMARY KEY, assistant_id TEXT NOT NULL,user_id TEXT NOT NULL,payload_json TEXT NOT NULL)');
 try{
  const journal=new RecoveryJournal(db,journalDirectory),scope={assistantId:randomUUID(),userId:randomUUID(),relationshipId:randomUUID(),deploymentId:randomUUID()},relationship={...scope,revision:1,status:'active',candidates:[]};
  db.connection.prepare('INSERT INTO assistant_relationships VALUES (?,?,?,?)').run(scope.relationshipId,scope.assistantId,scope.userId,JSON.stringify(relationship));
  const ctx={...f.auth,scope,current:()=>true};await db.backup(backup);
  let lib=new ResearchLibrary(db,()=>START);
  f.batch.sources[0]!.canonicalUrl='https://example.test/manual';f.batch.sources[0]!.url='https://example.test/revision/1';
  lib.commit(ctx,lib.snapshot(ctx,f.batch.topic.topicId),f.batch);
  const intent=journal.admit({operationId:randomUUID(),idempotencyKey:randomUUID(),requestDigest:'a'.repeat(64),actor:scope.userId,assistantId:scope.assistantId,relationshipId:scope.relationshipId,action:'delete-source',researchExclusion:{deploymentId:scope.deploymentId,kind:'source',id:'source-1'},rootRecordIds:[],rootMemoryIds:[],rootProfileIds:[],recordIds:[],memoryIds:[],profileIds:[],sourceDigests:[],contentDigests:[],createdAt:new Date(START).toISOString()});
  assert.equal(intent.researchExclusion?.identityDigests?.length,3);
  assert.deepEqual(intent.researchExclusion!.identityDigests,[...ResearchLibrary.sourceIdentityDigests(scope,f.batch.sources[0]!)].sort());
  const claimIntent=journal.admit({...intent,operationId:randomUUID(),idempotencyKey:randomUUID(),requestDigest:'b'.repeat(64),researchExclusion:{deploymentId:scope.deploymentId,kind:'claim',id:'claim-1'}});
  assert.deepEqual(claimIntent.researchExclusion!.identityDigests,[...ResearchLibrary.claimIdentityDigests(scope,f.batch.claims[0]!)].sort());
  db.close();db=new Database({path:backup,migrations:plan});db.migrate();
  const recovery=new RelationshipRecovery(db,new MemoryRepository(db),journalDirectory);assert.equal(recovery.pending(relationship as never),true);recovery.recover();
  ctx.recoveryEpoch=recovery.researchEpoch(scope.relationshipId);lib=new ResearchLibrary(db,()=>START);
  assert.equal(db.readGet<{n:number}>('SELECT count(*) n FROM research_identity_denials')?.n,5);
  const renamed=structuredClone(f.batch);renamed.sources[0]!.sourceId='source-2';renamed.sources[0]!.revisionId='source-rev-2';renamed.sources[0]!.url='https://example.test/revision/2';renamed.sources[0]!.digest='b'.repeat(64);renamed.evidence[0]!.sourceRevision='source-rev-2';renamed.check.checkId='retry-source';
  assert.throws(()=>lib.commit(ctx,lib.snapshot(ctx,renamed.topic.topicId),renamed));
  renamed.sources[0]!.canonicalUrl='https://example.test/independent';renamed.sources[0]!.url='https://example.test/independent';renamed.claims[0]!.claimId='renamed-claim';renamed.claims[0]!.revisionId='renamed-claim-rev';renamed.evidence[0]!.claimRevision='renamed-claim-rev';assert.throws(()=>lib.commit(ctx,lib.snapshot(ctx,renamed.topic.topicId),renamed));
  assert.equal(lib.read(ctx,renamed.topic.topicId),undefined);
 }finally{db.close();f.db.close();rmSync(root,{recursive:true,force:true});}
});
test('cold relationship journal purge restores fence even when older backup has no research row',async()=>{
 const root=mkdtempSync(join(tmpdir(),'research-cold-restore-')),path=join(root,'live.sqlite'),backup=join(root,'old.sqlite'),journalDirectory=join(root,'journal'),plan=loadResearchMigrations(),f=fixture();
 let db=new Database({path,migrations:plan});db.migrate();
 db.exec('CREATE TABLE assistant_relationships (relationship_id TEXT PRIMARY KEY, assistant_id TEXT NOT NULL,user_id TEXT NOT NULL,payload_json TEXT NOT NULL); CREATE TABLE assistant_relationship_configurations (configuration_id TEXT PRIMARY KEY, relationship_id TEXT NOT NULL,payload_json TEXT NOT NULL); CREATE TABLE assistant_relationship_idempotency (idempotency_key TEXT PRIMARY KEY, relationship_id TEXT NOT NULL,operation TEXT NOT NULL,response_json TEXT NOT NULL)');
 try{
  const journal=new RecoveryJournal(db,journalDirectory),scope={assistantId:randomUUID(),userId:randomUUID(),relationshipId:randomUUID(),deploymentId:randomUUID()},relationship={...scope,revision:1,status:'active',candidates:[]};
  db.connection.prepare('INSERT INTO assistant_relationships VALUES (?,?,?,?)').run(scope.relationshipId,scope.assistantId,scope.userId,JSON.stringify(relationship));
  const ctx={...f.auth,scope,current:()=>true};await db.backup(backup);
  const token=new ResearchLibrary(db,()=>START).snapshot(ctx,f.batch.topic.topicId);
  journal.admit({operationId:randomUUID(),idempotencyKey:randomUUID(),requestDigest:'a'.repeat(64),actor:scope.userId,assistantId:scope.assistantId,relationshipId:scope.relationshipId,action:'revoke-processing',rootRecordIds:[],rootMemoryIds:[],rootProfileIds:[],recordIds:[],memoryIds:[],profileIds:[],sourceDigests:[],contentDigests:[],createdAt:new Date(START).toISOString()});
  db.close();db=new Database({path:backup,migrations:plan});db.migrate();
  const recovery=new RelationshipRecovery(db,new MemoryRepository(db),journalDirectory);assert.equal(recovery.pending(relationship as never),true);recovery.recover();
  const lib=new ResearchLibrary(db,()=>START);
  assert.equal(db.readGet<{n:number}>('SELECT count(*) n FROM research_relationship_fences')?.n,1);
  assert.throws(()=>lib.commit(ctx,token,f.batch));
  ctx.recoveryEpoch=recovery.researchEpoch(scope.relationshipId);assert.equal(lib.isCurrent(ctx,token),false);
  assert.equal(lib.read(ctx,f.batch.topic.topicId),undefined);
 }finally{db.close();f.db.close();rmSync(root,{recursive:true,force:true});}
});
test('sentence constituents fence re-grouped transient claims, existing projections, and pre-row backup recovery',async()=>{
 const root=mkdtempSync(join(tmpdir(),'research-sentence-denial-')),path=join(root,'live.sqlite'),backup=join(root,'older.sqlite'),journalDirectory=join(root,'journal'),plan=loadResearchMigrations(),f=fixture();
 let db=new Database({path,migrations:plan});db.migrate();db.exec('CREATE TABLE assistant_relationships (relationship_id TEXT PRIMARY KEY, assistant_id TEXT NOT NULL,user_id TEXT NOT NULL,payload_json TEXT NOT NULL)');
 try{
  const journal=new RecoveryJournal(db,journalDirectory),scope={assistantId:randomUUID(),userId:randomUUID(),relationshipId:randomUUID(),deploymentId:randomUUID()},relationship={...scope,revision:1,status:'active',candidates:[]};
  db.connection.prepare('INSERT INTO assistant_relationships VALUES (?,?,?,?)').run(scope.relationshipId,scope.assistantId,scope.userId,JSON.stringify(relationship));
  const ctx={...f.auth,scope,current:()=>true},other={...ctx,scope:{...scope,userId:randomUUID(),relationshipId:randomUUID()}};
  const A='The crystal glows in the hall.',B='The castle bell rings at dawn.',C='The river flows west.';
  const group=(id:string,statement:string):ResearchBatch=>{
   const batch=structuredClone(f.batch),cl=batch.claims[0]!;
   Object.assign(cl,{claimId:id,revisionId:id+'-revision',statement,subject:'fixture topic',predicate:'source-statement:'+id,value:statement});
   batch.evidence[0]!.claimRevision=cl.revisionId;batch.evidence[0]!.disposition='quoted';batch.check.checkId=id+'-check';return batch;
  };
  const ab=group('group-ab',A+' '+B),bc=group('group-bc',B+' '+C),singletonB=group('single-b',B),singletonC=group('single-c',C),topic=ab.topic.topicId;
  let lib=new ResearchLibrary(db,()=>START);
  lib.commit(ctx,lib.snapshot(ctx,topic),bc);lib.commit(other,lib.snapshot(other,topic),bc);
  const lateToken=lib.snapshot(ctx,topic);
  await db.backup(backup); // Contains overlapping B.C but not excluded A.B.
  lib.commit(ctx,lib.snapshot(ctx,topic),ab);
  assert.equal(lib.search(ctx,'castle bell').length,1);
  const intent=journal.admit({operationId:randomUUID(),idempotencyKey:randomUUID(),requestDigest:'a'.repeat(64),actor:scope.userId,assistantId:scope.assistantId,relationshipId:scope.relationshipId,action:'delete-source',researchExclusion:{deploymentId:scope.deploymentId,kind:'claim',id:'group-ab'},rootRecordIds:[],rootMemoryIds:[],rootProfileIds:[],recordIds:[],memoryIds:[],profileIds:[],sourceDigests:[],contentDigests:[],createdAt:new Date(START).toISOString()});
  const denials=new Set(intent.researchExclusion!.identityDigests);
  assert.ok(denials.has(ResearchLibrary.statementIdentityDigest(scope,ab.topic.edition,A)));
  assert.ok(denials.has(ResearchLibrary.statementIdentityDigest(scope,ab.topic.edition,B)));
  // The same primitive is used by the authenticated transient claimAdmits path.
  const transientAdmits=(statement:string)=>!ResearchLibrary.statementIdentityDigests(scope,ab.topic.edition,statement).some(d=>denials.has(d));
  assert.equal(transientAdmits(bc.claims[0]!.statement),false);assert.equal(transientAdmits(B),false);assert.equal(transientAdmits(C),true);
  assert.throws(()=>ResearchLibrary.statementIdentityDigests(scope,ab.topic.edition,'x'.repeat(1025)));
  ctx.recoveryEpoch='current:1';db.transaction(tx=>ResearchLibrary.applyExclusion(tx,scope,intent.researchExclusion!,ctx.recoveryEpoch,START));
  assert.equal(lib.read(ctx,topic)!.claims.length,0);assert.equal(lib.search(ctx,'castle bell').length,0);assert.equal(lib.briefProjection(ctx,topic,'configuration:fixture'),undefined);
  assert.equal(lib.search(other,'castle bell').length,1);
  assert.throws(()=>lib.commit(ctx,lib.snapshot(ctx,topic),{...bc,check:{...bc.check,checkId:'new-bc'}}));
  assert.throws(()=>lib.commit(ctx,lib.snapshot(ctx,topic),singletonB));
  db.close();db=new Database({path:backup,migrations:plan});db.migrate();
  const recovery=new RelationshipRecovery(db,new MemoryRepository(db),journalDirectory);assert.equal(recovery.pending(relationship as never),true);
  lib=new ResearchLibrary(db,()=>START);assert.throws(()=>lib.read(ctx,topic));recovery.recover();
  assert.equal(lib.read(ctx,topic)!.claims.length,0);assert.equal(lib.search(ctx,'castle bell').length,0);
  assert.equal(lib.briefProjection(ctx,topic,'configuration:fixture'),undefined);
  assert.throws(()=>lib.commit(ctx,lateToken,ab));
  assert.throws(()=>lib.commit(ctx,lib.snapshot(ctx,topic),{...bc,check:{...bc.check,checkId:'restored-bc'}}));
  assert.throws(()=>lib.commit(ctx,lib.snapshot(ctx,topic),singletonB));
  lib.commit(ctx,lib.snapshot(ctx,topic),singletonC);
  assert.deepEqual(lib.read(ctx,topic)!.claims.map(c=>c.statement),[C]);
  assert.equal(lib.read(ctx,topic)!.claims[0]!.evidence[0]!.disposition,'quoted');
  assert.equal(lib.search(ctx,'river flows').length,1);assert.equal(lib.search(ctx,'castle bell').length,0);
  assert.equal(lib.search(other,'castle bell').length,1);
  db.connection.prepare("INSERT INTO research_projection_fts(research_projection_fts,rank) VALUES('integrity-check',1)").run();
 }finally{db.close();f.db.close();rmSync(root,{recursive:true,force:true});}
});
test('derived source lineage fences alternate checked wording after journal recovery',async()=>{
 const root=mkdtempSync(join(tmpdir(),'research-derived-lineage-')),path=join(root,'live.sqlite'),backup=join(root,'older.sqlite'),journalDirectory=join(root,'journal'),plan=loadResearchMigrations(),f=fixture();
 let db=new Database({path,migrations:plan});db.migrate();db.exec('CREATE TABLE assistant_relationships (relationship_id TEXT PRIMARY KEY, assistant_id TEXT NOT NULL,user_id TEXT NOT NULL,payload_json TEXT NOT NULL)');
 try{
  const journal=new RecoveryJournal(db,journalDirectory),scope={assistantId:randomUUID(),userId:randomUUID(),relationshipId:randomUUID(),deploymentId:randomUUID()},relationship={...scope,revision:1,status:'active',candidates:[]};
  db.connection.prepare('INSERT INTO assistant_relationships VALUES (?,?,?,?)').run(scope.relationshipId,scope.assistantId,scope.userId,JSON.stringify(relationship));
  const ctx={...f.auth,scope,requireSourceLineage:true,policyRevision:'derived-v1'};
  const source='The baker put the finished bread on the counter.';
  const lineage={version:1 as const,digests:ResearchLibrary.statementIdentityDigests(scope,f.batch.topic.edition,source)};
  const tagged=(id:string)=>'derived-v1-'+createHash('sha256').update(id).digest('hex');
  const alternate=(id:string,statement:string):ResearchBatch=>{const batch=structuredClone(f.batch),revisionId=tagged(id+'-revision');Object.assign(batch.claims[0]!,{claimId:tagged(id),revisionId,statement,value:statement,predicate:'statement:'+id,sourceLineage:lineage});batch.evidence[0]!.claimRevision=revisionId;batch.check.checkId=id+'-check';return batch;};
  const a=alternate('render-a','The baker placed the baked loaf on the worktop.'),b=alternate('render-b','The completed loaf was set onto the counter by the baker.'),topic=a.topic.topicId;
  let lib=new ResearchLibrary(db,()=>START);
  const missing=structuredClone(a);delete missing.claims[0]!.sourceLineage;assert.throws(()=>lib.commit(ctx,lib.snapshot(ctx,topic),missing));assert.throws(()=>lib.commit({...ctx,requireSourceLineage:false},lib.snapshot(ctx,topic),missing));
  const malformed=structuredClone(a);malformed.claims[0]!.sourceLineage={version:1,digests:[]};assert.throws(()=>lib.commit(ctx,lib.snapshot(ctx,topic),malformed));
  lib.commit(ctx,lib.snapshot(ctx,topic),b);await db.backup(backup);
  assert.throws(()=>lib.read({...ctx,policyRevision:'p1'},topic),'older policy cannot disclose derived records');
  lib.commit(ctx,lib.snapshot(ctx,topic),a);
  assert.equal(lib.read(ctx,topic)!.claims.length,2);
  const intent=journal.admit({operationId:randomUUID(),idempotencyKey:randomUUID(),requestDigest:'a'.repeat(64),actor:scope.userId,assistantId:scope.assistantId,relationshipId:scope.relationshipId,action:'delete-source',researchExclusion:{deploymentId:scope.deploymentId,kind:'claim',id:a.claims[0]!.claimId},rootRecordIds:[],rootMemoryIds:[],rootProfileIds:[],recordIds:[],memoryIds:[],profileIds:[],sourceDigests:[],contentDigests:[],createdAt:new Date(START).toISOString()});
  assert.ok(lineage.digests.every(d=>intent.researchExclusion!.identityDigests!.includes(d)));
  assert.equal(ResearchLibrary.exclusionReceiptValid(scope,intent.researchExclusion!),true);
  assert.equal(ResearchLibrary.exclusionReceiptValid(scope,{...intent.researchExclusion!,identityDigests:intent.researchExclusion!.identityDigests!.slice(0,-1)}),false);
  ctx.recoveryEpoch='current:1';db.transaction(tx=>ResearchLibrary.applyExclusion(tx,scope,intent.researchExclusion!,ctx.recoveryEpoch,START));
  assert.equal(lib.read(ctx,topic)!.claims.length,0);assert.throws(()=>lib.commit(ctx,lib.snapshot(ctx,topic),{...b,check:{...b.check,checkId:'again-b'}}));
  db.close();db=new Database({path:backup,migrations:plan});db.migrate();
  const recovery=new RelationshipRecovery(db,new MemoryRepository(db),journalDirectory);assert.equal(recovery.pending(relationship as never),true);recovery.recover();
  lib=new ResearchLibrary(db,()=>START);assert.equal(lib.read(ctx,topic)!.claims.length,0);assert.equal(lib.search(ctx,'counter').length,0);
  assert.throws(()=>lib.commit(ctx,lib.snapshot(ctx,topic),{...b,check:{...b.check,checkId:'restored-b'}}));
 }finally{db.close();f.db.close();rmSync(root,{recursive:true,force:true});}
});

test('legacy tagged exclusion without completion receipt fences the affected scope across restore',async()=>{
 const root=mkdtempSync(join(tmpdir(),'research-legacy-tagged-')),path=join(root,'live.sqlite'),backup=join(root,'older.sqlite'),journalDirectory=join(root,'journal'),plan=loadResearchMigrations(),f=fixture();
 let db=new Database({path,migrations:plan});db.migrate();db.exec('CREATE TABLE assistant_relationships (relationship_id TEXT PRIMARY KEY, assistant_id TEXT NOT NULL,user_id TEXT NOT NULL,payload_json TEXT NOT NULL)');
 try{
  const journal=new RecoveryJournal(db,journalDirectory),scope={assistantId:randomUUID(),userId:randomUUID(),relationshipId:randomUUID(),deploymentId:randomUUID()},relationship={...scope,revision:1,status:'active',candidates:[]};
  db.connection.prepare('INSERT INTO assistant_relationships VALUES (?,?,?,?)').run(scope.relationshipId,scope.assistantId,scope.userId,JSON.stringify(relationship));
  const ctx={...f.auth,scope,requireSourceLineage:true,policyRevision:'derived-v1'},other={...f.auth,scope:{...scope,userId:randomUUID(),relationshipId:randomUUID()}};
  const original='The gardener repotted the fern in a clay container.';
  const statement='The gardener moved the fern to a clay pot.',id='derived-v1-'+'1'.repeat(64),revisionId='derived-v1-'+'2'.repeat(64);
  const batch=structuredClone(f.batch);Object.assign(batch.claims[0]!,{claimId:id,revisionId,statement,value:statement,sourceLineage:{version:1,digests:ResearchLibrary.statementIdentityDigests(scope,batch.topic.edition,original)}});batch.evidence[0]!.claimRevision=revisionId;
  let lib=new ResearchLibrary(db,()=>START);lib.commit(other,lib.snapshot(other,f.batch.topic.topicId),f.batch);await db.backup(backup);
  lib.commit(ctx,lib.snapshot(ctx,batch.topic.topicId),batch);
  const current=journal.admit({operationId:randomUUID(),idempotencyKey:randomUUID(),requestDigest:'a'.repeat(64),actor:scope.userId,assistantId:scope.assistantId,relationshipId:scope.relationshipId,action:'delete-source',researchExclusion:{deploymentId:scope.deploymentId,kind:'claim',id:revisionId},rootRecordIds:[],rootMemoryIds:[],rootProfileIds:[],recordIds:[],memoryIds:[],profileIds:[],sourceDigests:[],contentDigests:[],createdAt:new Date(START).toISOString()});
  assert.equal(ResearchLibrary.exclusionReceiptValid(scope,current.researchExclusion!),true);
  // A synthetic prior-version journal captured only the rendered identity keys.
  const legacy=journal.snapshot(),{sourceLineage:_,...oldClaim}=batch.claims[0]!;
  legacy.intents[0]!.researchExclusion={...current.researchExclusion!,identityDigests:[...ResearchLibrary.claimIdentityDigests(scope,oldClaim)].sort()};
  assert.equal(ResearchLibrary.exclusionReceiptValid(scope,legacy.intents[0]!.researchExclusion!),false);
  writeFileSync(join(journalDirectory,'journal.json'),JSON.stringify(legacy));
  db.close();db=new Database({path:backup,migrations:plan});db.migrate();
  // Model the ordinary persisted receipt of the prior reader, which did not
  // recognize the source-lineage completion requirement.
  const priorReceipt={operationId:current.operationId,action:current.action,status:'completed',artifacts:[{owner:'research-library',id:revisionId,disposition:'payloadRemovedAndReplayFenced'}],retryRequired:false,limitations:[]};
  db.connection.prepare('UPDATE assistant_relationships SET payload_json=? WHERE relationship_id=?').run(JSON.stringify({...relationship,recoveryReceipts:[priorReceipt]}),scope.relationshipId);
  const recovery=new RelationshipRecovery(db,new MemoryRepository(db),journalDirectory);recovery.recover();
  ctx.recoveryEpoch=recovery.researchEpoch(scope.relationshipId);lib=new ResearchLibrary(db,()=>START);
  assert.throws(()=>lib.snapshot(ctx,batch.topic.topicId));assert.throws(()=>lib.read(ctx,batch.topic.topicId));assert.equal(lib.scopeLineageCurrent(ctx.scope),false);assert.equal(lib.scopeLineageCurrent(other.scope),true);
  assert.equal(lib.read(other,f.batch.topic.topicId)!.claims[0]!.statement,f.batch.claims[0]!.statement);
  assert.deepEqual(recovery.journal.snapshot().intents[0]!.researchExclusion,legacy.intents[0]!.researchExclusion,'replay must never manufacture a receipt');
  db.close();db=new Database({path:backup,migrations:plan});db.migrate();lib=new ResearchLibrary(db,()=>START);assert.throws(()=>lib.read(ctx,batch.topic.topicId));assert.equal(lib.read(other,f.batch.topic.topicId)!.claims.length,1);
 }finally{db.close();f.db.close();rmSync(root,{recursive:true,force:true});}
});
