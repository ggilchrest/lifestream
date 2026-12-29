import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {mkdtempSync,rmSync} from 'node:fs';
import {Database} from '../src/database.ts';
import {loadCoreMigrations,loadMigrations,loadConversationDeliveryMigrations,loadObjectAssistanceMigrations,
 loadResearchMigrations,loadVisualAppearanceMigrations} from '../src/migrations/index.ts';
import {loadCalendarBasicMigrations,assertCalendarMigrationInventory} from '../src/mobile-calendar-migrations.ts';
import {loadHealthConsentMigrations,assertHealthConsentMigrationInventory} from '../src/mobile-health-migrations.ts';

const plans={default:loadMigrations(),core:loadCoreMigrations(),health:loadHealthConsentMigrations(),
 calendar:loadCalendarBasicMigrations(true,true,true),
 combined:loadVisualAppearanceMigrations(loadConversationDeliveryMigrations(loadResearchMigrations(loadCalendarBasicMigrations(true,true,true))))};
for(const [name,plan]of Object.entries(plans))test('selected item review storage preserves '+name+' rows and rejects stale readers',t=>{
 const directory=mkdtempSync(join(tmpdir(),'object-migration-'));
 const path=join(directory,'app.sqlite');
 let database=new Database({path,migrations:plan,strictMigrationInventory:true});
 t.after(()=>{database.close();rmSync(directory,{recursive:true,force:true});});
 const before=database.migrate();
 assert.equal(before.some(row=>row.id===102),false);
 database.exec("INSERT INTO memories VALUES('prior','assistant','previous content','{}','{}','2026-01-01')");
 const selected=loadObjectAssistanceMigrations(plan);
 const reopen=(migrations:typeof plan)=>{database.close();database=new Database({path,migrations,strictMigrationInventory:true});};
 reopen(selected);
 const after=database.migrate();assert.deepEqual(after.slice(0,-1),before);assert.equal(after.at(-1)?.id,102);
 assert.equal(database.readGet('SELECT content FROM memories')?.content,'previous content');
 database.connection.prepare(`INSERT INTO object_action_receipts
  (action_ref,scope_key,context_key,site_ref,capability,request_digest,review_ref,expires_at,updated_at,state,approval_ref)
  VALUES('a',?,?,'site.one','world.searchForObject',?,'review',200,100,'outcomeUnknown','approved')`).run('a'.repeat(64),'b'.repeat(64),'c'.repeat(64));
 if(name==='calendar'||name==='combined'){
  const extra=name==='combined';
  assert.doesNotThrow(()=>assertCalendarMigrationInventory(database,true,true,true,extra,false,false,false,extra,extra,true));
  assert.throws(()=>assertCalendarMigrationInventory(database,true,true,true,extra,false,false,false,extra,extra));
 }
 if(name==='health'){
  assert.doesNotThrow(()=>assertHealthConsentMigrationInventory(database,false,false,false,true));
  assert.throws(()=>assertHealthConsentMigrationInventory(database));
 }
 reopen(plan);assert.throws(()=>database.migrate(),/inventory mismatch/);
 reopen(selected);assert.deepEqual(database.migrate(),after);
 assert.equal(database.readGet('SELECT state FROM object_action_receipts')?.state,'outcomeUnknown');
 assert.equal(database.readGet('SELECT count(*) AS n FROM memories')?.n,1);
 assert.deepEqual(loadObjectAssistanceMigrations(selected),selected);
 assert.throws(()=>loadObjectAssistanceMigrations([...selected,{...selected.at(-1)!}]));
 assert.throws(()=>loadObjectAssistanceMigrations([...plan,{...selected.at(-1)!,digest:'wrong'}]));
 assert.throws(()=>loadObjectAssistanceMigrations(plan.slice(1)));
});
