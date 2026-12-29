import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { Database } from '../../../packages/storage-sqlite/src/database.ts';
import { loadCalendarBasicMigrations } from '../../../packages/storage-sqlite/src/mobile-calendar-migrations.ts';
import { executeList, listCommand } from '../src/runtime/personal-lists.ts';
import { ReminderDisplays } from '../src/runtime/reminder-displays.ts';
import { ReminderHost, personPlace, type Presence } from '../src/runtime/reminder-host.ts';

const nowAt = Date.parse('2027-01-07T22:00:00Z');
const location = { siteRef: 'fixture', subjectRef: 'fixture::person.a', property:'zone',
  value:'shop', eventTime:new Date(nowAt).toISOString(), freshnessState:'current',
  knowledgeState:'current', freshnessAccepted:true, freshnessMs:5000 };
const binding = {owner:'a', endpointId:'wall',assistantId:'assistant',place:'shop',personal:false,fallback:false};
const heldBy = {holder:'wall-session/tab-one'};

function store() {
  const db = new Database({migrations:loadCalendarBasicMigrations(true,true,true),path:':memory:'});
  db.migrate();
  return db;
}

test('location uses the shorter source or caller lifetime including the exact boundary', async () => {
  let now = nowAt, authorized = true;
  const read = async (age: number, extra = {}, hasMore = false, duplicate = false) => {
    const item = {...location, ...extra};
    const session = {queryContext:async()=>({value:{items:duplicate?[item,item]:[item],hasMore},
      expiresAt:new Date(nowAt+60000).toISOString(),isCurrent:()=>authorized})};
    return personPlace(session as unknown as Parameters<typeof personPlace>[0],'person.a','fixture','zone',
      new Map([['shop','shop']]),age,()=>now);
  };
  for (const [source,caller] of [[5000,30000],[30000,5000]] as const) {
    now = nowAt;
    const place = await read(caller, {freshnessMs:source});
    assert.equal(place?.place,'shop');
    now += 5000;
    assert.ok(place?.current());
    now += 1;
    assert.equal(place?.current(),false);
    assert.equal(await read(caller,{freshnessMs:source}),undefined);
  }
  now = nowAt;
  for (const override of [{freshnessMs:null},{freshnessMs:0},{freshnessMs:Infinity},
    {eventTime:'invalid'},{eventTime:new Date(nowAt+1).toISOString()},{siteRef:'wrong'},
    {freshnessState:'unknown'},{freshnessAccepted:false},{knowledgeState:'conflicted'},
    {contradictions:[{}]},{property:'device'},{subjectRef:'fixture::person.b'},{value:'other'}]) {
    assert.equal(await read(30000,override),undefined,JSON.stringify(override));
  }
  assert.equal(await read(30000,{},true),undefined);
  assert.equal(await read(30000,{},false,true),undefined);
  const authorizedNow=await read(30000);
  authorized=false;
  assert.equal(authorizedNow?.current(),false);
});

test('a queued wall route must be qualified again on issue, renewal, receipt, dismissal and restart', async t => {
  const db=store();
  t.after(()=>db.close());
  let now=nowAt, current=true, place='shop';
  const displays=new ReminderDisplays([binding],()=>now);
  const presence=async():Promise<Presence>=>({place,observed:nowAt,expiresAt:nowAt+5001,
    current:()=>current&&now<=nowAt+5000});
  const ports={now:()=>now,presence,endpoints:(owner:string)=>displays.endpoints(owner)};
  let host = new ReminderHost(db,ports);
  t.after(()=>host.close());
  const poll=(input={})=>displays.poll(db,binding,()=> 'private',{...heldBy,...input},host);
  const result=executeList(db,'a',listCommand('Remind me at 4 PM to check the glue-up')!,randomUUID(),'America/Chicago',now-60000);
  const item=result.items[0]!;
  const key=item.id+'/'+item.revision;
  await poll();
  await host.tick();
  place='hall';
  assert.deepEqual((await poll()).activeKeys,[]);
  place='shop';
  const first=await poll();
  assert.equal(first.cards.length,1);
  assert.equal(first.leaseMs,5001);
  assert.equal((await poll({holder:'wall-session/tab-two'})).cards.length,0);
  current=false;
  assert.deepEqual((await poll({shown:key})).cards,[]);
  assert.deepEqual((await poll({dismiss:key})).cards,[]);
  const target=()=>db.connection.prepare('SELECT * FROM reminder_targets WHERE item=?').get(item.id)!;
  assert.equal(target().shown_at,null);
  assert.equal(target().lease,null);
  host.close();
  host=new ReminderHost(db,ports);
  assert.deepEqual((await poll()).activeKeys,[]);
  current=true;
  now+=4999;
  const near=await poll({holder:'wall-session/tab-two'});
  assert.equal(near.leaseMs,2);
  assert.equal(near.cards[0]?.delivered,false);
  now+=2;
  assert.deepEqual((await poll({holder:'wall-session/tab-two',shown:key})).cards,[]);
  assert.equal(target().shown_at,null);
});

test('ambiguous rooms do not broadcast and a second batch after an owner failure still runs', async t=>{
  const db=store();
  t.after(()=>db.close());
  const displays=new ReminderDisplays([binding,{...binding,endpointId:'other'}],()=>nowAt);
  const host=new ReminderHost(db,{now:()=>nowAt,
    presence:async owner=>{
      if(owner!=='a')throw Error('missing person');
      return {place:'shop',observed:nowAt,current:()=>true};
    },endpoints:owner=>displays.endpoints(owner)});
  t.after(()=>host.close());
  for (let i=0;i<34;i++) executeList(db,i===33?'a':'b',listCommand('Remind me at 4 PM to check the fixture')!,
    randomUUID(),'America/Chicago',nowAt-60000);
  await displays.poll(db,binding,()=> 'private',heldBy,host);
  await displays.poll(db,displays.binding('a','other')!,()=> 'private',{holder:'other/tab'},host);
  await host.tick();
  await host.tick();
  const count=()=>db.connection.prepare('SELECT count(*) n FROM reminder_targets').get()!.n;
  assert.equal(count(),0);
  const item=db.connection.prepare('SELECT eligible FROM personal_list_items WHERE owner=?').get('a')!;
  assert.equal(item.eligible,1);
});

test('a repeated or missing local minute requires a choice and rejected input writes nothing',t=>{
  const db=store();
  t.after(()=>db.close());
  const schedule=(date:string,time:string,zone='America/Chicago')=>executeList(db,'a',
    listCommand('Remind me to check the parcel today at '+time)!,randomUUID(),zone,Date.parse(date));
  assert.throws(()=>schedule('2027-11-07T05:01Z','1:30 AM'),/twice|ambiguous/i);
  assert.throws(()=>schedule('2027-03-14T06:02Z','2:30 AM'),/time|clock/i);
  assert.throws(()=>schedule('2027-01-07T19:00Z','9 AM'),/future|time/);
  assert.throws(()=>schedule('2027-01-07T19:00Z','4 PM','wrong/time'),/zone/i);
  assert.equal(db.connection.prepare('SELECT count(*) n FROM personal_list_items').get()!.n,0);
  assert.equal(schedule('2027-03-14T06:02Z','3:30 AM').items[0]?.due_at,Date.parse('2027-03-14T08:30Z'));
});
