import {strict as assert} from 'node:assert';
import {test,type TestContext} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {Database} from '../src/database.ts';
import {ConversationHistoryRepository} from '../src/conversation-history.ts';
import {commitListDelivery,ConversationDeliveryRepository} from '../src/conversation-delivery.ts';
import {loadCoreMigrations,loadMigrations,loadConversationDeliveryMigrations} from '../src/migrations/index.ts';
import {validateDeliveryRecord} from '@lifestream/contracts/conversation-history';

function profile(t:TestContext){
  const root=mkdtempSync(join(tmpdir(),'turn-store-')),path=join(root,'app.sqlite');
  let authorized=true;
  const actorId=randomUUID(),scope={actorId,effectiveUserId:actorId,assistantId:randomUUID(),conversationId:randomUUID(),
    sessionId:randomUUID(),contextGeneration:3,authorityCurrent:()=>authorized};
  const open=()=>{
    const db=new Database({path,migrations:loadConversationDeliveryMigrations(loadMigrations()),strictMigrationInventory:true});
    db.migrate();
    const history=new ConversationHistoryRepository(db,{retention:{retain:()=>({policyRef:'fixture',retention:'untilDeletion',expiresAt:null}),current:()=>true}});
    const ledger=new ConversationDeliveryRepository(db,history);
    return {db,ledger,history};
  };
  let active=open();t.after(()=>{active.db.close();rmSync(root,{recursive:true,force:true});});
  active.history.adopt(scope,scope.assistantId,scope.conversationId,new Date().toISOString());
  const request={requestId:randomUUID(),modality:'text' as const,payload:{userInput:'Private fixture input',timeZone:'Etc/UTC'}};
  return {...active,scope,request,revoke:()=>{authorized=false;},restart:()=>{active.db.close();return active=open();}};
}

test('delivery is a single additive migration on selected history cohorts',()=>{
  for(const base of [loadCoreMigrations(),loadMigrations()]){
    const selected=loadConversationDeliveryMigrations(base);
    assert.deepEqual(selected.slice(0,-1),base);
    assert.deepEqual(loadConversationDeliveryMigrations(selected),selected);
    assert.throws(()=>loadConversationDeliveryMigrations([...base,{...selected.at(-1)!,digest:'bad'}]));
    assert.throws(()=>loadConversationDeliveryMigrations(base.filter(r=>r.id!==70)));
  }
});

test('reservation is atomic, duplicate-safe across restart and never a credential',t=>{
  const {ledger,scope,request,restart,revoke,db}=profile(t);
  const absent=ledger.lookup(scope,request.requestId);
  assert.equal(absent.disposition,'unknown');assert.equal(absent.retryAllowed,false);
  const before=ledger.reserve(scope,request);
  assert.equal(before.acquired,true);
  assert.deepEqual(ledger.reserve(scope,{...request,payload:{timeZone:'Etc/UTC',userInput:request.payload.userInput}}),
    {acquired:false,submission:before.submission});
  assert.throws(()=>ledger.reserve(scope,{...request,payload:{userInput:'altered'}}),/different submission/);
  assert.throws(()=>ledger.reserve(scope,{...request,modality:'voice'}),/different submission/);
  assert.equal(ledger.lookup({...scope,actorId:randomUUID()},request.requestId).turnId,null);
  assert.throws(()=>ledger.lookup({...scope,effectiveUserId:randomUUID()},request.requestId));
  const rows=db.connection.prepare('SELECT * FROM conversation_submissions').all();
  assert.equal(rows.length,1);
  assert.ok(!JSON.stringify(rows).includes(scope.sessionId)&&!JSON.stringify(rows).includes(request.payload.userInput));
  const current=restart().ledger;
  assert.deepEqual(current.reserve(scope,request),{acquired:false,submission:before.submission});
  assert.equal(current.unsettled(scope).items[0]?.requestId,request.requestId);
  assert.throws(()=>current.reserve(scope,{...request,retryRevision:1}));
  revoke();
  assert.throws(()=>current.lookup(scope,request.requestId));
  assert.throws(()=>current.reserve(scope,request));
});
test('only a proven pre-admission refusal permits a single explicit retry at that revision',t=>{
  const {ledger,scope,request}=profile(t);
  const original=ledger.reserve(scope,request);
  const endedAttempt=ledger.stopHandle(scope,request.requestId);
  const refusal=ledger.refuse(scope,request.requestId,original.submission.revision);
  assert.equal(refusal.retryAllowed,true);
  assert.equal(ledger.reserve(scope,request).acquired,false);
  const other={...scope,sessionId:randomUUID()};
  assert.equal(ledger.lookup(other,request.requestId).retryAllowed,false);
  const retry={...request,retryRevision:refusal.revision};
  assert.throws(()=>ledger.reserve(other,retry));
  const res=ledger.reserve(scope,retry);assert.equal(res.acquired,true);
  assert.equal(res.submission.turnId,original.submission.turnId);
  endedAttempt('failed');
  assert.equal(ledger.lookup(scope,request.requestId).disposition,'pending');
  assert.throws(()=>ledger.reserve(scope,retry));
  const stop=ledger.stopHandle(scope,request.requestId);stop('uncertain');stop('failed');
  assert.equal(ledger.lookup(scope,request.requestId).disposition,'unknown');
  assert.equal(ledger.lookup(scope,request.requestId).retryAllowed,false);
});
test('timeline events are bounded pointers, re-authorized and redacted even from the oldest cursor',t=>{
  const {db,ledger,history,request,scope,restart}=profile(t);
  const {turnId}=ledger.reserve(scope,request).submission;
  const id=scope.conversationId,entryId=randomUUID(),secret='Reply to erase';
  const observation={turnId:turnId!,entryId,speaker:'assistant' as const,modality:'text' as const,
    conversationId:id,occurredAt:new Date().toISOString(),attribution:'observedAssistantOutput' as const};
  history.observe(scope,{...observation,state:'accepted',expectedRevision:0});
  assert.equal(ledger.lookup(scope,request.requestId).state,'accepted');
  history.observe(scope,{...observation,state:'generating',text:secret,expectedRevision:1});
  assert.equal(ledger.lookup(scope,request.requestId).state,'generating');
  const finished=history.finish(scope,id,entryId,'interrupted',new Date().toISOString(),2);
  const result=ledger.lookup(scope,request.requestId);
  assert.equal(result.disposition,'settled');assert.equal(result.state,'interrupted');
  assert.equal(validateDeliveryRecord('Submission',result).valid,true);
  const first=ledger.changes(scope,3,0,2),second=ledger.changes(scope,3,first.next,2);
  assert.ok(first.hasMore);assert.equal(second.hasMore,false);
  assert.deepEqual([...first.events,...second.events].map(e=>e.eventSequence),[1,2,3,4]);
  assert.equal(validateDeliveryRecord('HistoryChangesPage',second).valid,true);
  assert.ok(JSON.stringify(second).includes(secret));
  assert.ok(!JSON.stringify(db.connection.prepare('SELECT * FROM conversation_delivery_events').all()).includes(secret));
  history.redact(scope,id,entryId,finished.revision);
  const fresh=restart();
  const page=fresh.ledger.changes(scope,3,0);
  assert.equal(page.events.at(-1)?.type,'redacted');
  assert.ok(!JSON.stringify(page).includes(secret));
  assert.equal(fresh.history.search(scope,scope.assistantId,secret).results.length,0);
  assert.throws(()=>fresh.ledger.changes(scope,4,0));
  assert.throws(()=>fresh.ledger.changes(scope,3,99));
  assert.throws(()=>fresh.ledger.changes(scope,3,0,101));
  fresh.db.connection.exec('DELETE FROM conversation_delivery_events WHERE event_sequence=3');
  assert.throws(()=>fresh.ledger.changes(scope,3,0),/Refresh/);
});
test('voice has one committed identity, and playback is an independent ordered observation',t=>{
  const {ledger,scope,request,history}=profile(t);
  const submission=ledger.reserve(scope,{...request,modality:'voice'}).submission;
  const id=request.requestId;
  assert.equal(submission.turnId,id);
  history.observe(scope,{entryId:randomUUID(),turnId:id,conversationId:scope.conversationId,speaker:'assistant',
    modality:'voice',state:'completed',occurredAt:new Date().toISOString(),expectedRevision:0});
  assert.equal(ledger.lookup(scope,id).audioDelivery,'unobserved');
  assert.throws(()=>ledger.playback(scope,id,'completed'));
  ledger.playback(scope,id,'started');ledger.playback(scope,id,'interrupted');
  const latest=ledger.lookup(scope,id);
  assert.equal(latest.state,'completed');assert.equal(latest.audioDelivery,'interrupted');
  assert.throws(()=>ledger.playback(scope,id,'completed'));
});
test('the list transaction is the only writer of a committed list receipt',t=>{
  const {db,request,ledger,scope,restart}=profile(t);
  const key=request.requestId;
  ledger.reserve(scope,request);
  ledger.beginEffect(scope,key,'list',key);
  assert.throws(()=>ledger.beginEffect(scope,key,'list',key));
  const commit=(abort:boolean)=>db.transaction(tx=>{
    tx.run('INSERT INTO personal_list_commands VALUES(?,?,?,?)',scope.actorId,key,'digest','Fixture');
    commitListDelivery(tx,scope.actorId,key);
    if(abort)throw Error('rolled back');
  });
  assert.throws(()=>commit(true));
  assert.equal(ledger.lookup(scope,key).effect,'pending');
  commit(false);
  const reopened=restart().ledger;
  assert.equal(reopened.reserve(scope,request).acquired,false);
  assert.equal(reopened.lookup(scope,key).effect,'committed');
  assert.equal(reopened.lookup(scope,key).disposition,'pending');
  assert.throws(()=>reopened.refuse(scope,key,1));
});
test('loss of authority rolls back admission and only allows metadata retirement for an existing request',t=>{
  const {db,request,scope,ledger,revoke}=profile(t);
  let count=0;
  assert.throws(()=>ledger.reserve({...scope,authorityCurrent:()=>++count<5},request));
  assert.equal(db.connection.prepare('SELECT COUNT(*) AS n FROM conversation_submissions').get()?.n,0);
  ledger.reserve(scope,request);
  const stop=ledger.stopHandle(scope,request.requestId);
  ledger.beginEffect(scope,request.requestId,'activity',randomUUID());
  revoke();stop('interrupted');
  const row=db.connection.prepare('SELECT disposition,effect FROM conversation_submissions').get();
  assert.equal(row?.effect,'unknown');assert.equal(row?.disposition,'unknown');
});


test('a delivery decision reads the Assistant and event sequence from one authorized row, with a final live check',t=>{
 const f=profile(t);
 let calls=0;
 const selected={...f.scope,authorityCurrent(){calls++;return true;}};
 const reserved=f.ledger.reserve(selected,f.request);
 assert.equal(reserved.acquired,true);
 // Three distinct reads. Each requires one admission in the catalog
 // and another current decision immediately afterwards.
 assert.equal(calls,6);
 assert.equal(reserved.submission.eventSequence,f.history.deliverySequence(f.scope,f.scope.conversationId));
 const fresh={...f.request,requestId:randomUUID()};
 let checks=0;
 assert.throws(()=>f.ledger.reserve({...f.scope,authorityCurrent:()=>++checks<6},fresh),/current|authority/i);
 assert.equal(f.db.connection.prepare('SELECT COUNT(*) AS n FROM conversation_submissions WHERE request_id=?')
  .get(fresh.requestId)?.n,0);
 f.revoke();assert.throws(()=>f.ledger.lookup(f.scope,f.request.requestId));
});

test('voice currentness never materializes indefinitely retained text to test expiry and still fences an expired grant',t=>{
  const {history,db,scope,revoke}=profile(t),id=scope.conversationId;
  const append=()=>{
    const entryId=randomUUID();
    history.observe(scope,{entryId,turnId:randomUUID(),conversationId:id,speaker:'assistant',state:'completed',
      modality:'text',occurredAt:new Date().toISOString(),attribution:'observedAssistantOutput',
      text:'A synthetic previous reply.',expectedRevision:0},scope.assistantId);
    return entryId;
  };
  const stable=append(),timed=append();
  const before=history.contentBoundary(scope,id);
  db.connection.prepare("UPDATE conversation_timeline SET retention_mode='untilExpiry', expires_at=? WHERE entry_id=?")
    .run('2000-01-01T00:00:00.000Z',timed);
  const seen:string[]=[];
  // Observe the exact rows delivered from SQLite into the expiry sweep.
  const reads=history as unknown as {all(sql:string,...args:unknown[]):Record<string,unknown>[]};
  const all=reads.all.bind(reads);
  t.mock.method(reads,'all',(sql:string,...args:unknown[])=>{
    const rows=all(sql,...args);
    if(/\bconversation_timeline\b/.test(sql))
      for(const row of rows)if('retained_text'in row)seen.push(String(row.entry_id));
    return rows;
  });
  assert.notEqual(history.contentBoundary(scope,id),before);
  assert.deepEqual(seen,[timed]);
  const stored=(key:string)=>db.readGet('SELECT content_state,retained_text FROM conversation_timeline WHERE entry_id=?',key);
  assert.equal(stored(stable)?.content_state,'retained');
  assert.equal(stored(timed)?.content_state,'unavailable');
  assert.equal(stored(timed)?.retained_text,null);
  const after=history.contentBoundary(scope,id);
  assert.equal(history.contentBoundary(scope,id),after);
  assert.deepEqual(seen,[timed]);
  history.redact(scope,id,stable,1);
  assert.notEqual(history.contentBoundary(scope,id),after);
  revoke();
  assert.throws(()=>history.contentBoundary(scope,id),/authority changed/);
});

test('history catch-up authorizes a bounded page and projects each changed entry once before release',t=>{
 const {history,scope,ledger}=profile(t);
 const id=scope.conversationId,expected=new Map<string,number>();
 for(let i=0;i<16;i++){
  const entryId=randomUUID(),turnId=randomUUID();
  const item={entryId,turnId,conversationId:id,modality:'voice' as const,speaker:'assistant' as const,
     occurredAt:new Date().toISOString(),attribution:'observedAssistantOutput' as const};
  history.observe(scope,{...item,state:'accepted',expectedRevision:0});
  history.observe(scope,{...item,state:'generating',text:'Synthetic reply',expectedRevision:1});
  const done=history.finish(scope,id,entryId,'completed',item.occurredAt,2);
  expected.set(entryId,done.revision);
 }
 let guards=0;
 const check={...scope,authorityCurrent(){guards++;return true;}};
 const records=history as unknown as {entry(...args:unknown[]):unknown};
 const projections=t.mock.method(records,'entry');
 const page=ledger.changes(check,scope.contextGeneration,0);
 assert.equal(page.events.length,48);
 assert.equal(page.next,48);assert.equal(page.hasMore,false);
 for(const event of page.events)assert.equal(event.entry?.revision,expected.get(event.entry!.entryId));
 assert.equal(projections.mock.callCount(),16);
 assert.ok(guards>=4&&guards<=8,'The page must not repeat all actor checks per pointer.');
 const total=guards;guards=0;
 const revoked={...scope,authorityCurrent(){guards++;return guards<total;}};
 assert.throws(()=>ledger.changes(revoked,scope.contextGeneration,0),/current|authority|scope/i);
 assert.equal(guards,total);
});

test('an erasure during a page read prevents publication of earlier text and the retry sees only the tombstone',t=>{
 const {history,scope,ledger}=profile(t),id=scope.conversationId;
 const entryId=randomUUID(),secret='Removed during paging';
 for(const key of [entryId,randomUUID()])history.observe(scope,{entryId:key,turnId:randomUUID(),conversationId:id,
   speaker:'assistant',state:'completed',modality:'text',occurredAt:new Date().toISOString(),
   attribution:'observedAssistantOutput',text:key===entryId?secret:'Another reply',expectedRevision:0},scope.assistantId);
 const records=history as unknown as {entry(...args:unknown[]):unknown};
 const project=records.entry.bind(records);
 let visited=0;
 t.mock.method(records,'entry',(...args:unknown[])=>{
   if(++visited===2)history.redact(scope,id,entryId,1);
   return project(...args);
 });
 assert.throws(()=>ledger.changes(scope,scope.contextGeneration,0),/Refresh|changed/);
 const fresh=ledger.changes(scope,scope.contextGeneration,0);
 assert.equal(fresh.events.at(-1)?.type,'redacted');
 assert.equal(JSON.stringify(fresh).includes(secret),false);
});

test('a byte-limited page stops before the first unsent pointer and resumes without a duplicate or a truncated body',t=>{
 const {history,scope,ledger}=profile(t),id=scope.conversationId;
 const expected=[];
 for(let i=0;i<12;i++){
  const entryId=randomUUID(),text=String(i).padStart(2,'0')+'r'.repeat(32766);
  expected.push([entryId,text]);
  history.observe(scope,{entryId,turnId:randomUUID(),conversationId:id,speaker:'assistant',state:'completed',
   modality:'text',occurredAt:new Date().toISOString(),attribution:'observedAssistantOutput',
   text,expectedRevision:0},scope.assistantId);
 }
 const received=[];
 let after=0,pages=0;
 for(;;){
  const part=ledger.changes(scope,scope.contextGeneration,after);
  assert.ok(part.next>after);assert.ok(Buffer.byteLength(JSON.stringify(part))<=262144);
  assert.equal(validateDeliveryRecord('HistoryChangesPage',part).valid,true);
  for(const event of part.events){
   const content=event.entry!.content;
   assert.equal(content.state,'retained');
   received.push([event.entry!.entryId,content.text]);
  }
  after=part.next;pages++;
  if(!part.hasMore)break;
 }
 assert.ok(pages>1);assert.deepEqual(received,expected);
});

test('the selected conversation uses one bounded read with current grant checks on both sides',t=>{
 const {history,scope}=profile(t);
 for(let i=0;i<22;i++){
  history.observe(scope,{entryId:randomUUID(),turnId:randomUUID(),conversationId:scope.conversationId,speaker:'assistant',
   state:'completed',modality:'text',occurredAt:new Date().toISOString(),attribution:'observedAssistantOutput',
   text:'Retained reply '+i,expectedRevision:0},scope.assistantId);
 }
 let calls=0,allowed=true;
 const bound={...scope,authorityCurrent:()=>{calls++;return allowed;}};
 const read=()=>history.selectedContext(bound,scope.conversationId,scope.assistantId);
 const fresh=read();
 assert.equal(fresh.length,20);assert.equal(fresh[0]?.text,'Retained reply 2');
 assert.equal(fresh.at(-1)?.text,'Retained reply 21');
 assert.equal(calls,2,'admission and final scope check for this bounded read');
 const owner=history as unknown as {entry(...args:unknown[]):unknown};
 const project=owner.entry.bind(owner);
 let visited=0;
 t.mock.method(owner,'entry',(...args:unknown[])=>{
  const value=project(...args);
  if(++visited===19)allowed=false;
  return value;
 });
 assert.throws(read,/authority/);
 assert.throws(read,/authority/);
});

test('retained prompt material is rejected when an earlier message is erased during projection',t=>{
 const {history,scope}=profile(t);
 const first=randomUUID();
 for(const key of [first,randomUUID()])history.observe(scope,{entryId:key,turnId:randomUUID(),conversationId:scope.conversationId,
   speaker:'assistant',state:'completed',modality:'text',occurredAt:new Date().toISOString(),
   attribution:'observedAssistantOutput',text:key===first?'Stale content':'Kept reply',expectedRevision:0},scope.assistantId);
 const project=history as unknown as {entry(...args:unknown[]):unknown};
 const entry=project.entry.bind(project);
 let visited=0;
 t.mock.method(project,'entry',(...args:unknown[])=>{
  if(++visited===2)history.redact(scope,scope.conversationId,first,1);
  return entry(...args);
 });
 const read=()=>history.selectedContext(scope,scope.conversationId,scope.assistantId);
 assert.throws(read,/changed|Refresh/);
 assert.deepEqual(read().map(row=>row.text),['Kept reply']);
});

test('a fork also refuses a stale projection, without mutating or importing the source chat',t=>{
 const {history,db,scope}=profile(t);
 const ids=[randomUUID(),randomUUID()];
 for(const key of ids)history.observe(scope,{entryId:key,turnId:randomUUID(),conversationId:scope.conversationId,
   speaker:'assistant',state:'completed',modality:'text',occurredAt:new Date().toISOString(),
   attribution:'observedAssistantOutput',text:key===ids[0]?'Only in original':'Second reply',expectedRevision:0},scope.assistantId);
 const fork=history.message(scope,{schemaVersion:'1.0.0',operation:'fork',entryId:ids[1]!,expectedRevision:1,
   conversationId:scope.conversationId,operationId:randomUUID(),idempotencyKey:randomUUID()}).conversationId!;
 const first=db.readGet('SELECT entry_id FROM conversation_timeline WHERE conversation_id=? ORDER BY ordinal LIMIT 1',fork)!.entry_id;
 const project=history as unknown as {entry(...args:unknown[]):unknown};
 const entry=project.entry.bind(project);let visited=0;
 t.mock.method(project,'entry',(...args:unknown[])=>{
  if(++visited===2)history.redact(scope,fork,String(first),1);
  return entry(...args);
 });
 const read=()=>history.forkContext(scope,fork);
 assert.throws(read,/changed|Refresh/);
 assert.deepEqual(read().map(row=>row.text),['Second reply']);
 assert.deepEqual(history.forkContext(scope,scope.conversationId),[]);
 assert.deepEqual(history.selectedContext(scope,scope.conversationId,scope.assistantId).map(row=>row.text),
  ['Only in original','Second reply']);
});
