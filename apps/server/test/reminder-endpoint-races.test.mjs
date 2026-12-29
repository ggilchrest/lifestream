import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {Database} from '../../../packages/storage-sqlite/src/database.ts';
import {loadCalendarBasicMigrations} from '../../../packages/storage-sqlite/src/mobile-calendar-migrations.ts';
import {executeList,listCommand} from '../src/runtime/personal-lists.ts';
import {ReminderDisplays} from '../src/runtime/reminder-displays.ts';
import {ReminderHost} from '../src/runtime/reminder-host.ts';

const start=Date.parse('2027-01-01T00:00:00Z');
function store(t) {
  const db=new Database({migrations:loadCalendarBasicMigrations(true,true,true),path:':memory:'});
  db.migrate();t.after(()=>db.close());return db;
}
function one(db) {
  return db.connection.prepare('SELECT * FROM personal_list_items').get();
}

test('a qualified departure survives restart but requires a strictly newer valid away observation',async t=>{
  const db=store(t);
  let now=start,presence;
  const destinations=[];
  const endpoint=(id,personal,phone=false)=>({id,personal,phone,fallback:!personal,place:'shop',
    disclosure:()=> 'private',present:async(key,surface,current)=>{
      assert.ok(current());destinations.push([id,key]);return true;
    }});
  const desktop=endpoint('desktop',true),phone=endpoint('phone',true,true),fallback=endpoint('wall',false);
  const create=()=>new ReminderHost(db,{now:()=>now,presence:async()=>presence,endpoints:()=>[desktop,phone,fallback]});
  let host=create();t.after(()=>host.close());
  const request=executeList(db,'a',listCommand('Remind me to go to the post office'),randomUUID(),'UTC',now);
  const tick=async(home,observed,extra={})=>{
    presence=home?{place:home,home,observed,current:()=>true,...extra}:undefined;
    await host.tick();
  };
  await tick('away',now);await tick('home',now+60000);
  assert.equal(one(db).seen_home_at,null);
  await tick('home',now);assert.equal(one(db).seen_home_at,start);
  host.close();host=create();
  now+=1000;
  for (const [kind,at,options] of [[undefined,now],['away',NaN],['away',start],['away',start-1],['away',now+1],
    ['away',now,{current:()=>false}],['away',now,{expiresAt:now}],['away',now,{current:()=>{throw Error('offline');}}]]){
    await tick(kind,at,options);
    assert.equal(one(db).eligible,0);
    assert.equal(destinations.length,0);
  }
  await tick('away',now);await tick('away',now);
  assert.equal(one(db).eligible,1);
  assert.equal(one(db).delivery,'delivered');
  const key=request.items[0].id+'/1';
  assert.deepEqual(destinations,[['desktop',key],['phone',key]]);
});

test('the same endpoint is offered once in a scan even when a receipt is lost',async t=>{
  const db=store(t),keys=[];
  const phone={id:'one',phone:true,personal:true,fallback:true,disclosure:()=> 'private',
    present:async(key)=>{keys.push(key);return keys.length>1;}};
  const host=new ReminderHost(db,{now:()=>start,presence:async()=>undefined,endpoints:()=>[phone,phone]});
  t.after(()=>host.close());
  const item=executeList(db,'a',{kind:'remind',title:'Read',clock:new Date(start).toISOString()},
    randomUUID(),'UTC',start-1000).items[0];
  await host.tick();
  assert.deepEqual(keys,[item.id+'/1']);
  assert.equal(one(db).delivery,'pending');
  await host.tick();await host.tick();
  assert.deepEqual(keys,[item.id+'/1',item.id+'/1']);
  assert.equal(one(db).delivery,'delivered');
});

test('a rendered wall card cannot win after phone dismissal or a room change, even with a held guard',async t=>{
  const db=store(t),wall={owner:'a',endpointId:'wall',place:'shop',assistantId:'assistant',personal:false,fallback:false};
  const phone={...wall,endpointId:'phone',place:'',personal:true};
  const displays=new ReminderDisplays([wall],()=>start);
  let fresh=true;
  const host=new ReminderHost(db,{now:()=>start,presence:async()=>({observed:start,place:'shop',current:()=>fresh}),
    endpoints:owner=>displays.endpoints(owner)});
  t.after(()=>host.close());
  const poll=(binding,other={})=>displays.poll(db,binding,()=> 'private',
    {holder:binding.endpointId+'/renderer',phone:binding===phone,...other},host);
  const item=executeList(db,'a',listCommand('Remind me to check glue'),randomUUID(),'UTC',start).items[0];
  const key=item.id+'/1';
  await poll(wall);await poll(phone);await host.tick();
  const view=(await poll(wall)).cards[0];assert.equal(view.key,key);
  const viewer={owner:'a',assistantId:'assistant',sessionId:'wall',clientId:'renderer',
    surfaceId:view.surface[1].beginRendering.surfaceId};
  const command={kind:'done',target:item.id,revision:1};
  const guard=()=>displays.actionGuard(db,host,viewer,command);
  assert.equal((await guard())(),false);
  await poll(wall,{shown:key});
  assert.equal((await displays.actionGuard(db,host,{...viewer,clientId:'other'},command))(),false);
  const held=await guard();assert.equal(held(),true);
  fresh=false;assert.equal(held(),false);
  fresh=true;
  const concurrent=await guard();assert.equal(concurrent(),true);
  await poll(phone,{dismiss:key});
  assert.equal(concurrent(),false);
  assert.equal(one(db).delivery,'acknowledged');assert.equal(one(db).done,0);
  assert.deepEqual((await poll(wall,{shown:key})).activeKeys,[]);
  assert.equal(db.connection.prepare('SELECT count(*) n FROM reminder_targets WHERE lease IS NOT NULL').get().n,0);
  const rescheduled=executeList(db,'a',{kind:'snooze',target:item.id,value:'10'},randomUUID(),'UTC',start);
  assert.equal(rescheduled.items[0].revision,2);
  await poll(phone,{dismiss:key});
  assert.equal(one(db).delivery,'pending');
  executeList(db,'a',{kind:'done',target:item.id},randomUUID(),'UTC',start);
  executeList(db,'a',{kind:'reopen',target:item.id},randomUUID(),'UTC',start);
  assert.equal(one(db).delivery,'inactive');
  assert.equal(one(db).trigger_kind,null);
});
