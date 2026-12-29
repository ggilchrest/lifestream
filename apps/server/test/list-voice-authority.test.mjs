import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {rmSync} from 'node:fs';
import {fixture,settle,auditFixtureRoot,isolatedAudit} from './fixtures/personal-phone-host.mjs';

for (const mode of ['unknown','another input','another endpoint','timed','stale','verified','ordered','ordered denied']) {
  test('spoken lists over authenticated WebSocket with '+mode,{timeout:30000},async t=>{
    const ordered=mode.startsWith('ordered'),timed=mode==='timed';
    let owner,turnBinding,alive=true,checks=0,calls=0;
    const f=await fixture({endpointClass:ordered?'personalCompanion':'desktopCompanion',
      verifiedListSpeaker(turn){
        calls++;
        turnBinding={...turn};
        if (mode==='unknown'||mode==='ordered denied') return;
        return {...turn,principalId:owner.principalId,timeZone:'America/Chicago',
          ...(mode==='another input'?{audioInputId:randomUUID()}:{}),
          ...(mode==='another endpoint'?{endpointId:randomUUID()}:{}),
          current:()=>{checks++;return alive;}};
      }
    });
    t.after(()=>f.close());
    owner=f.owner;
    const text=timed?'Remind me to check supplies tomorrow at 4 PM':'Add paper to my supplies list';
    f.app.providers.stt={async *transcribe(_context,audio){
      for await(const _ of audio){}
      yield {kind:'data',payload:{type:'committed',text}};
      if(mode==='stale')alive=false;
      yield {kind:'terminal',outcome:'succeeded'};
    }};
    const c=await f.connect(owner.contextRef,ordered?{continuationMode:'ordered-v1'}:{});
    await c.start();c.turn();await c.complete();await settle();
    const finals=c.events.filter(e=>e.type==='transcript');
    assert.equal(finals.length,1);
    assert.equal(finals[0].text,text);
    assert.equal(calls,1);
    assert.equal(turnBinding.sessionId,owner.sessionId);
    assert.equal(turnBinding.interactionId,finals[0].interactionTraceId);
    assert.equal(turnBinding.audioInputId,c.events.find(e=>e.type==='accepted').audioInputId);
    assert.equal(f.calls.inference,0);
    const db=f.app.database.connection;
    const items=db.prepare('SELECT * FROM personal_list_items').all();
    const saved=mode==='verified'||mode==='ordered'||timed;
    assert.equal(items.length,saved?1:0,mode);
    assert.equal(db.prepare('SELECT count(*) n FROM personal_list_commands').get().n,saved?1:0);
    const surfaces=c.events.filter(e=>e.type==='listSurface');
    assert.equal(surfaces.length,saved?1:0);
    assert.equal(finals[0].reviewListRequest===true,!saved);
    if(!saved){
      const reply=c.events.filter(e=>e.event?.payload.type==='textDelta').map(e=>e.event.payload.text).join('');
      assert.match(reply,/review/i);
      assert.doesNotMatch(reply,/supplies|paper/i);
      return;
    }
    assert.ok(checks>=2);
    assert.equal(items[0].owner,owner.principalId);
    if(timed){
      const local=new Intl.DateTimeFormat('en-US',{timeZone:'America/Chicago',hour:'numeric',hourCycle:'h23'}).format(items[0].due_at);
      assert.equal(local,'16');
      assert.equal(items[0].trigger_kind,'time');
    }
    const action=surfaces[0].messages[1].beginRendering;
    assert.ok(action.surfaceId);
    if(mode==='verified'){
      c.socket.close();await settle();
      const response=await f.request('/api/runtime/v1/messages',{assistantId:f.assistantId,conversationId:f.conversationId,
        timeZone:'UTC',requestId:randomUUID(),listSurfaceId:action.surfaceId,itemRevision:1,userInput:'done '+items[0].id});
      assert.equal(response.status,200,await response.clone().text());
      assert.equal(db.prepare('SELECT done FROM personal_list_items').get().done,1);
    }
  });
}
test.after(()=>{isolatedAudit.close();rmSync(auditFixtureRoot,{force:true,recursive:true});});
