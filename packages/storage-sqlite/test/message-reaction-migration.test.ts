import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Database} from '../src/database.ts';
import {loadMigrations,loadCoreMigrations,loadResearchMigrations,loadMessageReactionMigrations} from '../src/migrations/index.ts';
import {loadHealthConsentMigrations} from '../src/mobile-health-migrations.ts';
import {loadCalendarBasicMigrations,assertCalendarMigrationInventory} from '../src/mobile-calendar-migrations.ts';

test('selected reaction migration preserves all prior inventory bytes and is explicit',()=>{
 const cohorts=[loadMigrations(),loadCoreMigrations(),loadResearchMigrations(),loadResearchMigrations(loadMigrations())];
 for(const plan of cohorts){const prior=structuredClone(plan),selected=loadMessageReactionMigrations(plan);assert.deepEqual(plan,prior);assert.deepEqual(selected.slice(0,-1),prior);assert.equal(selected.at(-1)!.id,97);assert.deepEqual(loadMessageReactionMigrations(selected),selected);}
 for(const plan of [loadHealthConsentMigrations(),loadCalendarBasicMigrations(true,true,true)]){const prior=structuredClone(plan);assert.throws(()=>loadMessageReactionMigrations(plan),/reaction_migration_cohort_not_selected/);assert.deepEqual(plan,prior);}
 assert.ok(!loadMigrations().some(row=>row.id===97));assert.ok(!loadResearchMigrations().some(row=>row.id===97));assert.ok(!loadHealthConsentMigrations().some(row=>row.id===97));assert.ok(!loadCalendarBasicMigrations(true,true,true).some(row=>row.id===97));
});
for(const prior of [loadCoreMigrations(),loadMigrations(),loadResearchMigrations(),loadResearchMigrations(loadMigrations())])test(`upgrade exact ${prior.at(-1)!.id} cohort (${prior.length} entries) to selected 97 and fence unsupported inventory`,t=>{
 const directory=mkdtempSync(join(tmpdir(),'reaction-upgrade-')),path=join(directory,'state.sqlite');let db=new Database({path,migrations:prior,strictMigrationInventory:true});t.after(()=>{db.close();rmSync(directory,{recursive:true,force:true});});
 const old=db.migrate();db.close();db=new Database({path,migrations:loadMessageReactionMigrations(prior),strictMigrationInventory:true});const selected=db.migrate();assert.deepEqual(selected.slice(0,-1),old);assert.equal(selected.at(-1)!.id,97);assert.equal(db.connection.prepare("SELECT name FROM sqlite_master WHERE name='conversation_message_reactions'").get()!.name,'conversation_message_reactions');assert.deepEqual(db.migrate(),selected);db.close();db=new Database({path,migrations:prior,strictMigrationInventory:true});assert.throws(()=>db.migrate(),/Migration 97 inventory mismatch/);
});

test('combined selector admits exactly calendar-consent lists research96 and preserves selected prefix',t=>{
 const base=loadCalendarBasicMigrations(true,true,true),prior=loadResearchMigrations(base),selected=loadMessageReactionMigrations(prior,true);assert.equal(base.length,85);assert.equal(prior.length,86);assert.equal(selected.length,87);assert.deepEqual(selected.slice(0,-1),prior);assert.deepEqual(loadMessageReactionMigrations(selected,true),selected);
 for(const unsupported of [base,loadResearchMigrations(loadCalendarBasicMigrations(true,true,false)),loadResearchMigrations(loadHealthConsentMigrations()),loadResearchMigrations(loadMigrations())])assert.throws(()=>loadMessageReactionMigrations(unsupported,true),/cohort_not_selected/);
 assert.throws(()=>loadMessageReactionMigrations(prior),/cohort_not_selected/);
 const directory=mkdtempSync(join(tmpdir(),'combined-reaction-upgrade-')),path=join(directory,'state.sqlite');let db=new Database({path,migrations:base,strictMigrationInventory:true});t.after(()=>{db.close();rmSync(directory,{recursive:true,force:true});});
 const before=db.migrate();assertCalendarMigrationInventory(db,true,true,true);db.close();db=new Database({path,migrations:prior,strictMigrationInventory:true});assertCalendarMigrationInventory(db,true,true,true,true);const intermediate=db.migrate();assert.deepEqual(intermediate.slice(0,-1),before);db.close();db=new Database({path,migrations:selected,strictMigrationInventory:true});assertCalendarMigrationInventory(db,true,true,true,true,true);const after=db.migrate();assert.deepEqual(after.slice(0,-1),intermediate);assertCalendarMigrationInventory(db,true,true,true,true,true);assert.deepEqual(db.migrate(),after);
 assert.throws(()=>assertCalendarMigrationInventory(db,true,true,true,true),/calendar_migration_inventory/);db.close();db=new Database({path,migrations:prior,strictMigrationInventory:true});assert.throws(()=>db.migrate(),/Migration 97 inventory mismatch/);
});
