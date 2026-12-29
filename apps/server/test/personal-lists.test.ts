import {loadCalendarBasicMigrations} from '../../../packages/storage-sqlite/src/mobile-calendar-migrations.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Database } from '../../../packages/storage-sqlite/src/database.ts';
import { listCommand, executeList } from '../src/runtime/personal-lists.ts';
import { ReminderHost } from '../src/runtime/reminder-host.ts';
import { listSurface } from '../src/runtime/list-surface.ts';

test('host restores a Windows reminder, retries a lost wall receipt, and acknowledges one display', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ls-list-')),
    path = join(dir, 'fixture.sqlite');
  let db = new Database({migrations:loadCalendarBasicMigrations(true,true,true), path });
  db.migrate();
  t.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  });
  let now = Date.parse('2026-11-24T21:59:00Z'),
    place = 'shop',
    fresh = true;
  const chat = (text: string, key: string = randomUUID(), owner = 'user') =>
    executeList(db, owner, listCommand(text)!, key, 'America/Chicago', now);
  const glue = chat('Add wood glue to my shopping list', 'one').items[0]!;
  assert.equal(chat('Add wood glue to my shopping list', 'one').items.length, 1);
  assert.equal(chat('Show my shopping list', undefined, 'other').items.length, 0);
  const controls = listSurface('shopping', [glue]);
  assert.match(JSON.stringify(controls), /"Button"/);
  chat('mark wood glue done');
  const reminder = chat('Remind me at 4 PM to check the glue-up').items[0]!;
  const displays = new Set<string>();
  let attempts = 0,
    privateDisplay = true;
  const host = () =>
    new ReminderHost(db, {
      now: () => now,
      presence: async (owner) =>
        owner === 'user'
          ? { place, home: place === 'home' ? 'home' : 'away', observed: now, current: () => fresh }
          : undefined,
      endpoints: () => [
        {
          id: 'wall',
          place: 'shop',
          personal: false,
          fallback: privateDisplay === false,
          disclosure: () => (privateDisplay ? 'private' : 'generic'),
          present: async (key, surface, current) => {
            assert.ok(current());
            assert.equal(JSON.stringify(surface).includes('glue-up'), privateDisplay);
            displays.add(key);
            return ++attempts !== 1;
          },
        },
      ],
    });
  let scheduler = host();
  await scheduler.tick();
  assert.equal(attempts, 0);
  now += 60000;
  fresh = false;
  await scheduler.tick();
  assert.equal(attempts, 0);
  fresh = true;
  await scheduler.tick();
  assert.equal(chat('show my reminders list').items[0]!.delivery, 'pending');
  scheduler.close();
  db.close();
  db = new Database({migrations:loadCalendarBasicMigrations(true,true,true), path });
  db.migrate();
  scheduler = host();
  await scheduler.tick();
  await scheduler.tick();
  assert.equal(attempts, 2);
  assert.equal(displays.size, 1);
  assert.equal(chat('show my reminders list').items[0]!.delivery, 'delivered');
  chat('done ' + reminder.id);
  assert.equal(chat('show my reminders list').items[0]!.delivery, 'acknowledged');
  assert.deepEqual(chat("What's left?").items, []);
  const parcel = chat('remind me to visit the post office').items.at(-1)!;
  place = 'home';
  await scheduler.tick();
  fresh = false;
  now += 60000;
  await scheduler.tick();
  assert.equal(attempts, 2);
  fresh = true;
  place = 'shop';
  privateDisplay = false;
  await scheduler.tick();
  assert.equal(attempts, 3);
  chat('snooze ' + parcel.id + ' for 10 minutes');
  now += 60000;
  await scheduler.tick();
  assert.equal(attempts, 3);
  chat('reschedule ' + parcel.id + ' to 6 PM');
  chat('cancel ' + parcel.id);
  now += 86400000;
  await scheduler.tick();
  assert.equal(attempts, 3);
  scheduler.close();
});

test('edit retries, reopening, cue corrections, invalid times and pagination preserve saved state', (t) => {
  const db = new Database({migrations:loadCalendarBasicMigrations(true,true,true), path: ':memory:' });
  db.migrate();
  t.after(() => db.close());
  const now = Date.parse('2026-11-24T18:00:00Z');
  const run = (text: string, key: string = randomUUID()) =>
    executeList(db, 'owner', listCommand(text)!, key, 'America/Chicago', now);
  run('Create a supplies list');
  run('Add hinges to my supplies list');
  run('Edit hinges to brass hinges', 'edit');
  assert.equal(run('Edit hinges to brass hinges', 'edit').items[0]!.title, 'brass hinges');
  assert.throws(() => run('Add screws to my supplies list', 'edit'), /conflict/);
  const job = run('Remind me to check glue tomorrow at 4 PM').items[0]!;
  for (const text of [
    'Remind me to check glue at 4 PM when I am in the shop',
    'Remind me to check glue next time I am in the shop at 4 PM',
  ]) {
    assert.deepEqual(listCommand(text), { kind: 'remind', clock: '4 PM', title: 'check glue' });
  }
  assert.equal(job.due_at, Date.parse('2026-11-25T22:00:00Z'));
  assert.throws(() => run('Remind me to check glue at not-a-time'), /time/);
  assert.equal(run('Reschedule ' + job.id + ' to next time in the garage').items[0]!.cue, 'garage');
  run('done ' + job.id);
  assert.equal(run('reopen ' + job.id).items[0]!.delivery, 'inactive');
  assert.equal(run("What's left on my reminders list?").items[0]!.id, job.id);
  for (let i = 0; i < 21; i++) run('Add pack ' + i + ' to my supplies list');
  const page = run('Show my supplies list');
  assert.equal(page.items.length, 20);
  assert.equal(run(page.next!).items.length, 2);
});

test('one saved spelling across typed requests, and exact revision controls cannot select a title', t => {
  const db = new Database({migrations:loadCalendarBasicMigrations(true,true,true),path:':memory:'});
  db.migrate();t.after(()=>db.close());
  const run=(command:Parameters<typeof executeList>[2],key:string=randomUUID())=>
    executeList(db,'owner',command,key,'UTC',Date.parse('2027-01-20T00:00:00Z'));
  run({kind:'create',list:'Materials'});
  const card=run({kind:'add',title:'Hooks',list:'materials'});
  assert.equal(card.heading,'Materials');
  assert.equal(run({kind:'show',list:'MATERIALS'}).heading,'Materials');
  const id=card.items[0]!.id;
  assert.throws(()=>run({kind:'done',target:'Hooks',revision:1}), /item/);
  run({kind:'add',title:id,list:'materials'});
  run({kind:'add',title:'Hooks',list:'spares'});
  assert.throws(()=>run({kind:'done',target:'Hooks'}), /one item/);
  const op={kind:'done' as const,target:id,revision:1};
  for (let i=0;i<2;i++) {
    const state=run(op,'same-click');
    assert.deepEqual(state.items.map(x=>[x.done,x.revision]),[[1,2],[0,1]]);
  }
  assert.throws(()=>run({...op,kind:'reopen'},'same-click'),/conflict/);
  assert.throws(()=>run(op),/changed/);
  assert.throws(()=>run({kind:'add',title:'   ',list:'materials'}));
  assert.throws(()=>run({kind:'edit',target:id,value:'\n',revision:2}));
  assert.deepEqual(run({kind:'show',list:'spares'}).items.map(x=>x.done),[0]);
});

test('an explicit date, ISO instant and inferred place use a qualified clock without silent rollover', t=>{
  const db = new Database({migrations:loadCalendarBasicMigrations(true,true,true),path:':memory:'});
  db.migrate();t.after(()=>db.close());
  const run=(clock:string,zone='America/Chicago')=>executeList(db,'owner',
    {kind:'remind',title:'check glue',clock,cue:'shop'},randomUUID(),zone,Date.parse('2027-01-20T12:00:00Z'));
  for(const zone of ['','+01:00','Mars/Olympus'])
    assert.throws(()=>run('2027-05-01T18:00:00.000Z',zone),/zone/);
  assert.throws(()=>run('2027-03-14 2:30 AM'),/exist/);
  assert.throws(()=>run('2027-11-07 1:30 AM'),/twice/);
  assert.throws(()=>run('2027-02-29 4:00 PM'),/date/);
  assert.throws(()=>run('2027-01-01 9:00 AM'),/future/);
  assert.throws(()=>run('today 5 AM'),/future/);
  assert.equal(db.connection.prepare('SELECT COUNT(*) n FROM personal_list_commands').get()!.n,0);
  const card=run('2027-03-14 4 PM');
  assert.equal(card.items.length,1);
  assert.equal(card.items[0]!.due_at,Date.parse('2027-03-14T21:00:00Z'));
  assert.equal(card.items[0]!.cue,null);
  assert.match(card.text,/4:00\s?PM/);
  assert.deepEqual(listCommand('Remind me to check glue next time I leave home at 4 PM'),
    {kind:'remind',title:'check glue',clock:'4 PM'});
  assert.deepEqual(listCommand('Remind me to check glue on 2027-03-14 at 4 PM'),
    {kind:'remind',title:'check glue',clock:'2027-03-14 4 PM'});
  assert.equal(listCommand('Remind me to finish the workshop notes')?.kind,'remind');
  assert.equal((listCommand('Remind me to finish the workshop notes') as {cue?:string}).cue,undefined);
});

test('in-transaction authority withdrawal rolls back both the item and command, including a batch', t=>{
  const db=new Database({migrations:loadCalendarBasicMigrations(true,true,true),path:':memory:'});
  db.migrate();t.after(()=>db.close());
  const run=(key:string,authority:()=>boolean)=>executeList(db,'owner',
    {kind:'batch',list:'Fixtures',titles:['first','second']},key,'UTC',Date.now(),undefined,authority);
  const key=randomUUID();
  const size=(table:string)=>db.connection.prepare('SELECT count(*) n FROM '+table).get()!.n;
  assert.throws(()=>run(key,()=>size('personal_list_items')===0),/access changed/);
  for(const table of ['personal_lists','personal_list_commands','personal_list_items'])assert.equal(size(table),0);
  for(let i=0;i<2;i++)assert.equal(run(key,()=>true).items.length,2);
  assert.equal(size('personal_list_commands'),1);
});
