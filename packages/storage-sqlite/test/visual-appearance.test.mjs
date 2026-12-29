import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Database} from '../src/database.ts';
import {loadCoreMigrations,loadMigrations,loadConversationDeliveryMigrations,loadVisualAppearanceMigrations} from '../src/migrations/index.ts';
import {readVisualAppearance,visualAppearanceRevision} from '../src/visual-appearance.ts';
import {VisualMemoryRepository,visualEpisodeSourceDigest} from '../src/visual-memory.ts';
import {visualOwner,visualEpisode} from './fixtures/visual-episode.ts';

function setup(t,plan=loadVisualAppearanceMigrations(loadMigrations())){
 const clock={now:Date.UTC(2026,10,1,12)};
 t.mock.method(Date,'now',()=>clock.now);
 const db=new Database({path:':memory:',migrations:plan,strictMigrationInventory:true});db.migrate();t.after(()=>db.close());
 const repo=new VisualMemoryRepository(db),owner=visualOwner(),policy=repo.configure(owner,true,0,40*86400000);
 const make=()=>{
  const {admission,episode}=visualEpisode(owner,policy,clock.now);
  const assessment={observationId:episode.observations[0].observationId,observationRevision:1,headVisibility:'usable',hat:'present'};
  return {episode,admission:{...admission,appearance:assessment}};
 };
 const read=id=>repo.inspect(owner,true).episodes.find(item=>item.episodeId===id)?.episode;
 return {db,clock,owner,policy,repo,make,read};
}
test('only the exact selected appearance tail can migrate a populated predecessor and reopen',async t=>{
 const root=await mkdtemp(join(tmpdir(),'vision-ledger-'));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const path=join(root,'test.sqlite'),base=loadConversationDeliveryMigrations(loadMigrations());
 assert.ok(!base.some(m=>m.id===101));
 const open=migrations=>new Database({path,migrations,strictMigrationInventory:true});
 const old=open(base);old.migrate();
 const owner=visualOwner(),repo=new VisualMemoryRepository(old);repo.configure(owner,true,0,86400000);
 old.close();
 const plan=loadVisualAppearanceMigrations(base);
 assert.deepEqual(loadVisualAppearanceMigrations(plan),plan);
 assert.throws(()=>loadVisualAppearanceMigrations([...plan,plan.at(-1)]));
 assert.throws(()=>loadVisualAppearanceMigrations([...base,{...plan.at(-1),digest:'f'.repeat(64)}]));
 assert.throws(()=>loadVisualAppearanceMigrations(base.filter(m=>m.id!==60)));
 for(let i=0;i<2;i++){
  const current=open(plan);current.migrate();
  assert.equal(new VisualMemoryRepository(current).policy(owner).enabled,true);
  assert.equal(visualAppearanceRevision(current,owner),1);current.close();
 }
 const incompatible=open(base);
 assert.throws(()=>incompatible.migrate(),/inventory|unknown|unregistered|not selected/i);
 incompatible.close();
 assert.ok(!loadCoreMigrations().some(m=>m.id===101));
});
test('a structured assessment cannot be attached without the plan or to a different observation',t=>{
 const basic=setup(t,loadMigrations()),one=basic.make();
 assert.equal(basic.repo.admit(basic.owner,one.episode,one.admission).state,'invalidEpisode');
 assert.equal(basic.repo.inspect(basic.owner,true).episodes.length,0);
});
test('head visibility, source identity and closed assessment keys are checked before the atomic write',t=>{
 const f=setup(t);
 for(const patch of [{observationId:randomUUID()},{observationRevision:2},{headVisibility:'occluded'},{hat:'probably'},{confidence:1}]){
  const {episode,admission}=f.make();
  assert.equal(f.repo.admit(f.owner,episode,{...admission,appearance:{...admission.appearance,...patch}}).state,'invalidEpisode');
 }
 const item=f.make();
 item.episode.observations[0].visibility='partlyOccluded';
 item.episode.sourceDigest=visualEpisodeSourceDigest(item.episode);
 assert.equal(f.repo.admit(f.owner,item.episode,item.admission).state,'invalidEpisode');
 assert.equal(f.repo.inspect(f.owner,true).episodes.length,0);
});
for(const reason of ['correct','forget','expire','withdraw','quarantine'])test('source '+reason+' atomically erases the structured assessment and retires history',t=>{
 const f=setup(t),{episode,admission}=f.make(),id=episode.episodeId;
 assert.equal(f.repo.admit(f.owner,episode,admission).state,'retained');
 const current=f.read(id),proof=visualAppearanceRevision(f.db,f.owner);
 assert.deepEqual(readVisualAppearance(f.db,current),admission.appearance);
 assert.equal(readVisualAppearance(f.db,{...current,revision:2}),null);
 assert.equal(readVisualAppearance(f.db,{...current,sourceDigest:'a'.repeat(64)}),null);
 assert.throws(()=>f.db.exec("UPDATE visual_appearance_assessments SET hat='notVisible'"));
 if(reason==='correct')f.repo.correct(f.owner,id,1,'That appearance was incorrect.');
 if(reason==='forget')f.repo.forget(f.owner,id,1);
 if(reason==='expire'){f.clock.now+=40*86400000;f.repo.sweep();}
 if(reason==='withdraw')f.repo.configure(f.owner,false,1,null);
 if(reason==='quarantine')f.repo.quarantine();
 assert.equal(readVisualAppearance(f.db,current),null);
 assert.ok(visualAppearanceRevision(f.db,f.owner)>proof);
 assert.equal(f.db.readGet('SELECT count(*) AS n FROM visual_appearance_assessments').n,0);
});
test('assessment and source fences roll back together if the assessment insert fails',t=>{
 const f=setup(t),item=f.make();
 f.db.exec("CREATE TRIGGER hold_assessment BEFORE INSERT ON visual_appearance_assessments BEGIN SELECT RAISE(ABORT,'test-held'); END");
 assert.throws(()=>f.repo.admit(f.owner,item.episode,item.admission),/test-held/);
 assert.equal(f.repo.inspect(f.owner,true).episodes.length,0);
 f.db.exec('DROP TRIGGER hold_assessment');
 assert.equal(f.repo.admit(f.owner,item.episode,item.admission).state,'retained');
});

test('the selected visual tail coexists with Calendar, Health, research, lists and delivery without admitting a different plan',async t=>{
 const {loadCalendarBasicMigrations,assertCalendarMigrationInventory}=await import('../src/mobile-calendar-migrations.ts');
 const {loadHealthConsentMigrations,assertHealthConsentMigrationInventory}=await import('../src/mobile-health-migrations.ts');
 const {loadResearchMigrations,loadDiscoveryMigrations,loadMessageReactionMigrations,loadEmailSignalMigrations}=await import('../src/migrations/index.ts');
 const calendar=loadEmailSignalMigrations(loadDiscoveryMigrations(loadMessageReactionMigrations(loadResearchMigrations(loadCalendarBasicMigrations(true,true,true)),true)));
 const health=loadResearchMigrations(loadHealthConsentMigrations());
 for(const base of [calendar,health]){
  const {db}=setup(t,loadVisualAppearanceMigrations(loadConversationDeliveryMigrations(base)));
  const check=selected=>base===calendar?assertCalendarMigrationInventory(db,true,true,true,true,true,true,true,true,selected):assertHealthConsentMigrationInventory(db,true,true,selected);
  assert.doesNotThrow(()=>check(true));
  assert.throws(()=>check(false));
  db.connection.prepare('UPDATE schema_migrations SET digest=? WHERE id=101').run('a'.repeat(64));
  assert.throws(()=>check(true),/visual_appearance_inventory/);
 }
});
