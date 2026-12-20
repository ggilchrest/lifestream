import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Database,ConversationHistoryRepository} from '@lifestream/storage-sqlite';
import {audit} from '../dist/runtime/bounded-audit.mjs';
import {ConversationHistory} from '../dist/runtime/conversation.js';

const tracked = sql => sql.includes('COUNT(*) FROM conversation_catalog') || sql.includes('FROM conversation_content_fences ORDER BY entry_id');
const open = path => {
  const db=new Database({path});
  db.migrate();
  return db;
};

test('privacy inventory preserves real audit preparation and execution after warmup and in nested contexts',()=>{
  const db=open(':memory:'), events=[], preparations=[];
  const originalEvent=audit.event;
  const prepare=DatabaseSync.prototype.prepare;
  DatabaseSync.prototype.prepare=function(sql,...args){
    if(tracked(sql))preparations.push(sql);
    return Reflect.apply(prepare,this,[sql,...args]);
  };
  const repository=new ConversationHistoryRepository(db,{canReusePrivacyInventoryPlans:()=>!audit.context()});
  let nestedValue;
  let nested=false;
  const outer={fixture:'outer'},inner={fixture:'inner'};
  try{
    const inventory=repository.privacyInventory();
    assert.deepEqual(repository.privacyInventory(),inventory);
    const warmPreparations=preparations.length;
    audit.event=(name,data)=>{
      if(name!=='database')return;
      events.push([audit.context()?.fixture,data.operation]);
      if(data.operation==='get'&&!nested){
        nested=true;
        nestedValue=audit.runContext(inner,()=>repository.privacyInventory());
      }
    };
    assert.deepEqual(audit.runContext(outer,()=>repository.privacyInventory()),inventory);
    assert.deepEqual(nestedValue,inventory);
    assert.deepEqual(events,[
      ['outer','prepare'],['outer','get'],
      ['inner','prepare'],['inner','get'],['inner','prepare'],['inner','all'],
      ['outer','prepare'],['outer','all'],
    ]);
    assert.equal(preparations.length,warmPreparations+4);
    events.length=0;
    assert.deepEqual(repository.privacyInventory(),inventory);
    assert.deepEqual(events,[]);
    assert.equal(preparations.length,warmPreparations+4);
    assert.equal(warmPreparations,2);
  }finally{DatabaseSync.prototype.prepare=prepare;audit.event=originalEvent;db.close();}
});

test('privacy inventory keeps both live records and the first failure, including rollback and reopen',t=>{
  const root=mkdtempSync(join(tmpdir(),'privacy-inventory-'));
  const path=join(root,'test.sqlite');
  let db=open(path);
  t.after(()=>{if(db.connection.isOpen)db.close();rmSync(root,{recursive:true,force:true});});
  const actorId=randomUUID(),scope={actorId,effectiveUserId:actorId,contextGeneration:0};
  const assistant=randomUUID();
  const baseline=new ConversationHistoryRepository(db);
  let candidate=new ConversationHistoryRepository(db,{canReusePrivacyInventoryPlans:()=>true});
  const empty=baseline.privacyInventory();
  assert.deepEqual(candidate.privacyInventory(),empty);
  assert.equal(empty.fresh,true);
  const conversationId=randomUUID(),entryId=randomUUID(),turnId=randomUUID(),at=new Date().toISOString();
  candidate.adopt(scope,assistant,conversationId,at);
  candidate.observe(scope,{conversationId,entryId,turnId,speaker:'human',modality:'voice',state:'completed',occurredAt:at,expectedRevision:0},assistant);
  assert.equal(candidate.privacyInventory().fresh,false);
  assert.deepEqual(candidate.privacyInventory(),baseline.privacyInventory());
  const insert=tx=>tx.run('INSERT INTO conversation_content_fences VALUES(?,?,?,?,?)',entryId,conversationId,1,'redacted',at);
  const rollback=Error('test rollback');
  assert.throws(()=>db.transaction(tx=>{
    insert(tx);
    assert.deepEqual(candidate.privacyInventory(),baseline.privacyInventory());
    assert.deepEqual(candidate.privacyInventory().fences.map(row=>({...row})),[{entryId,conversationId,revision:1,reason:'redacted'}]);
    throw rollback;
  }),error=>error===rollback);
  assert.deepEqual(candidate.privacyInventory().fences,[]);
  db.transaction(insert);
  const committed=baseline.privacyInventory();
  assert.deepEqual(candidate.privacyInventory(),committed);
  db.close();
  db=open(path);
  candidate=new ConversationHistoryRepository(db,{canReusePrivacyInventoryPlans:()=>true});
  assert.deepEqual(candidate.privacyInventory(),committed);
  const second=open(':memory:');
  try{
    const other=new ConversationHistoryRepository(second,{canReusePrivacyInventoryPlans:()=>true}).privacyInventory();
    assert.notEqual(other.identity,committed.identity);
    assert.deepEqual(other.fences,[]);
  }finally{second.close();}
  const original=db.readGet;
  let reads=0, laterReads=0;
  const failure=Error('first execution failure');
  db.readGet=function(...args){if(tracked(args[0])){reads++;throw failure;}return Reflect.apply(original,this,args);};
  db.readAll=()=>{laterReads++;assert.fail('fence read after count failure');};
  assert.throws(()=>candidate.privacyInventory(),error=>error===failure);
  assert.deepEqual([reads,laterReads],[1,0]);
});

test('history keeps exact callback order and retirement across a denial update and expiry',()=>{
  function scenario(reuse){
    const db=open(':memory:');
    try{
      const repository=new ConversationHistoryRepository(db,{canReusePrivacyInventoryPlans:()=>reuse});
      const actorId=randomUUID(),scope={actorId,effectiveUserId:actorId,contextGeneration:0};
      const conversationId=randomUUID(),assistantId=randomUUID(),entryId=randomUUID(),turnId=randomUUID();
      const at=new Date().toISOString();
      repository.adopt(scope,assistantId,conversationId,at);
      repository.observe(scope,{conversationId,entryId,turnId,speaker:'human',modality:'voice',state:'completed',occurredAt:at,expectedRevision:0},assistantId);
      const callbacks=[];
      let now=100,measuring=false,allowed=true;
      const history=new ConversationHistory(()=>now);
      try{
        const binding={principalId:actorId,sessionId:'test',conversationId,assistantId,relationshipId:null};
        const first=history.bind(binding,()=>{
          if(measuring){callbacks.push('first');if(allowed)repository.redact(scope,conversationId,entryId,1);}
          return allowed;
        },200);
        const second=history.bind(binding,()=>{
          if(measuring)callbacks.push('second');
          return repository.privacyInventory().fences.length===0;
        },300);
        const reader=history.bind(binding,()=>{if(measuring)callbacks.push('reader');return true;},300);
        first.remember({interactionId:'first',role:'user',text:'first survives'});
        second.remember({interactionId:'second',role:'assistant',text:'second denied'});
        measuring=true;
        const visible=JSON.parse(reader.read());
        now=200;
        const expired=JSON.parse(reader.read());
        allowed=false;measuring=false;
        first.remember({interactionId:'first',role:'user',text:'expired'});
        second.remember({interactionId:'second',role:'assistant',text:'retired'});
        return {callbacks,visible,expired,after:JSON.parse(reader.read()),fences:repository.privacyInventory().fences.map(({revision,reason})=>({revision,reason}))};
      }finally{history.clear();}
    }finally{db.close();}
  }
  const baseline=scenario(false);
  assert.deepEqual(scenario(true),baseline);
  assert.deepEqual(baseline,{callbacks:['first','second','reader','reader'],visible:[{interactionId:'first',role:'user',text:'first survives'}],
    expired:[],after:[],fences:[{revision:1,reason:'redacted'}]});
});
