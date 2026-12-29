import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {Database} from '../../../packages/storage-sqlite/src/database.ts';
import {loadCalendarBasicMigrations} from '../../../packages/storage-sqlite/src/mobile-calendar-migrations.ts';
import {prepareVerifiedList} from '../src/runtime/list-speech.ts';

test('speaker scope and time zone are bound once per utterance, even when an adapter mutates its response',t=>{
  const db=new Database({path:':memory:',migrations:loadCalendarBasicMigrations(true,true,true)});
  db.migrate();t.after(()=>db.close());
  const turn={sessionId:randomUUID(),endpointId:randomUUID(),audioInputId:randomUUID(),interactionId:randomUUID()};
  const input={db,turn,principalId:'owner',command:{kind:'add',title:'A',list:'B'},authority:()=>true,now:Date.now};
  const proof={...turn,principalId:'owner',timeZone:'UTC',current:()=>true};
  for(const key of [...Object.keys(turn),'principalId','timeZone']){
    const other=key==='timeZone'?'America/Chicago':randomUUID();
    const value={...proof};
    const grant=prepareVerifiedList({...input,verify:()=>value});
    assert.ok(grant);
    value[key]=other;
    assert.equal(grant.current(),false);
    value[key]=proof[key];
    assert.equal(grant.perform(()=>assert.fail('retired permission')),undefined);
  }
  for(const verify of [
    undefined,()=>undefined,()=>{throw Error('offline');},()=>({...proof,timeZone:''}),()=>({...proof,timeZone:'+02:00'}),
    ()=>({...proof,current:()=>Promise.resolve(true)}),()=>({...proof,current:()=>{throw Error('withdrawn');}}),
    ()=>({principalId:proof.principalId,timeZone:'UTC',current:()=>true})
  ])assert.equal(prepareVerifiedList({...input,verify}),undefined);
  let allowed=true;
  const permit=prepareVerifiedList({...input,authority:()=>allowed,verify:()=>proof});
  assert.equal(permit.perform(()=>{allowed=false;}),undefined);
  const count=()=>db.connection.prepare('SELECT count(*) n FROM personal_list_items').get().n;
  assert.equal(count(),0);
  const valid=prepareVerifiedList({...input,verify:()=>proof});
  assert.ok(valid.perform(()=>{}));
  assert.ok(valid.perform(()=>{}));
  assert.equal(count(),1);
});
