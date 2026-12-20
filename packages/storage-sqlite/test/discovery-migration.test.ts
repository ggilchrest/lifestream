import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Database} from '../src/database.ts';
import {loadMigrations,loadResearchMigrations,loadMessageReactionMigrations,loadDiscoveryMigrations} from '../src/migrations/index.ts';
import {loadCalendarBasicMigrations,assertCalendarMigrationInventory} from '../src/mobile-calendar-migrations.ts';
import {loadHealthConsentMigrations} from '../src/mobile-health-migrations.ts';

const research=loadResearchMigrations(loadCalendarBasicMigrations(true,true,true));
const reactions=loadMessageReactionMigrations(research,true);
const discovery=loadDiscoveryMigrations(reactions);

test('discovery 98 selection requires exact combined 97 and preserves all older bytes',()=>{
 assert.equal(discovery.length,88);
 assert.deepEqual(discovery.slice(0,-1),reactions);
 assert.deepEqual(loadDiscoveryMigrations(discovery),discovery);
 assert.equal(discovery.at(-1)!.id,98);
 for(const plan of [research,loadMigrations(),loadHealthConsentMigrations(),loadMessageReactionMigrations(loadMigrations()),[...reactions].reverse(),[...reactions.slice(0,-1),{...reactions.at(-1)!,sql:'invalid'}]])assert.throws(()=>loadDiscoveryMigrations(plan),/cohort_not_selected/);
});

test('populated combined 96/97 to 98 upgrade, restart and older writer refusal',t=>{
 const root=mkdtempSync(join(tmpdir(),'discovery-cohort-')),path=join(root,'state.sqlite');
 let db=new Database({path,migrations:research,strictMigrationInventory:true});
 t.after(()=>{db.close();rmSync(root,{recursive:true,force:true});});
 const initial=db.migrate();
 db.connection.prepare('INSERT INTO assistant_profiles VALUES (?,?,?,?,?,?)').run('synthetic-assistant','synthetic-profile',1,'active','{}','2026-12-03T00:00:00Z');
 db.close();db=new Database({path,migrations:reactions,strictMigrationInventory:true});
 assertCalendarMigrationInventory(db,true,true,true,true,true);
 const before=db.migrate();assert.deepEqual(before.slice(0,-1),initial);
 db.close();db=new Database({path,migrations:discovery,strictMigrationInventory:true});
 assertCalendarMigrationInventory(db,true,true,true,true,true,true);
 const after=db.migrate();assert.deepEqual(after.slice(0,-1),before);
 assert.equal(db.connection.prepare('SELECT profile_id FROM assistant_profiles').get()!.profile_id,'synthetic-profile');
 assert.equal(db.connection.prepare('SELECT count(*) AS n FROM discovery_state_scopes').get()!.n,0);
 db.close();db=new Database({path,migrations:discovery,strictMigrationInventory:true});
 assertCalendarMigrationInventory(db,true,true,true,true,true,true);assert.deepEqual(db.migrate(),after);
 assert.throws(()=>assertCalendarMigrationInventory(db,true,true,true,true,true),/calendar_migration_inventory/);
 db.close();db=new Database({path,migrations:reactions,strictMigrationInventory:true});
 assert.throws(()=>db.migrate(),/Migration 98 inventory mismatch/);
});
