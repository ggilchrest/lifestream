import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {Database,MemoryRepository,loadCoreMigrations,loadObjectAssistanceMigrations} from '@lifestream/storage-sqlite';
import type {ObjectReview,ObjectStatus} from '@lifestream/providers-pwce';
import {ObjectApprovals,type ObjectOwner} from '../src/runtime/object-approval.ts';
import {ObjectMemory} from '../src/runtime/object-memory.ts';

function fixture(t:any){
 const database=new Database({path:':memory:',migrations:loadObjectAssistanceMigrations(loadCoreMigrations())});
 database.migrate();t.after(()=>database.close());
 const memories=new MemoryRepository(database);
 const state={current:true,allowed:true,now:Date.now()};
 const hash=(v:unknown)=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
 const owner:ObjectOwner={assistantId:'assistant',principalId:'user',relationshipId:'mine',contextKey:'a'.repeat(64),
  siteRef:'home.one',worldRef:'world',profileRef:'profile',current:()=>state.current,allowed:()=>state.allowed};
 const memoryKey=hash([owner.principalId,owner.assistantId,owner.relationshipId]);
 database.connection.prepare('INSERT INTO automatic_memory_policies VALUES (?,?,?,?,1,1,?)')
  .run(memoryKey,owner.principalId,owner.assistantId,owner.relationshipId,new Date(state.now).toISOString());
 const journal=new ObjectApprovals(database,()=>state.now),memory=new ObjectMemory(database,memories,journal);
 const review=():ObjectReview=>({actionRef:randomUUID(),reviewRef:randomUUID(),capability:'world.enrollItem',
   requestDigest:hash(randomUUID()),snapshotDigest:'e'.repeat(64),snapshotRef:randomUUID(),grantRevision:4,
   expiresAt:new Date(state.now+8000).toISOString(),candidates:[],targets:[],disposition:'approvalRequired'});
 const approved=(value:ObjectReview,meaning?:string)=>{
   const saved=journal.offer(owner,value,meaning);
   const started=journal.approve(owner,value,saved.revision,meaning);
   const time=new Date(state.now).toISOString();
   const receipt:ObjectStatus={actionRef:value.actionRef,approvalRef:started.approvalRef!,requestDigest:value.requestDigest,
    capability:value.capability,state:'completed',reason:'complete',progress:{sources:0,frames:0},startedAt:time,endedAt:time,
    output:{capability:'world.enrollItem',result:{
     item:{itemRef:'pwce:item:'+randomUUID(),revision:1,label:'blue caliper',siteRef:owner.siteRef},
     sighting:{spaceRef:'shop',siteRef:owner.siteRef,sourceRef:'camera',evidenceRef:randomUUID(),occurredAt:time,recordedAt:time,
       basis:'observed',uncertainty:'unconfirmed'}}}};
   journal.observe(owner,receipt);
   return receipt;
 };
 const all=()=>JSON.stringify(database.connection.prepare('SELECT * FROM object_action_receipts').all());
 return {owner,journal,memory,memories,review,approved,state,all,database};
}
const meaning='The tool I inherited from my mentor';

test('review is one use, exact and context-bound with no private text or location persisted in the receipt',t=>{
 const f=fixture(t);const view=f.review();
 const row=f.journal.offer(f.owner,view,meaning);
 assert.equal(row.association,'requested');assert.doesNotMatch(f.all(),/mentor|caliper/);
 assert.throws(()=>f.journal.approve(f.owner,view,row.revision,'changed'));
 assert.throws(()=>f.journal.approve(f.owner,{...view,requestDigest:'a'.repeat(64)},row.revision,meaning));
 assert.throws(()=>f.journal.approve({...f.owner,contextKey:'b'.repeat(64)},view,row.revision,meaning));
 const approval=f.journal.approve(f.owner,view,row.revision,meaning);
 assert.equal(approval.state,'submitted');assert.ok(approval.approvalRef);
 assert.throws(()=>f.journal.approve(f.owner,view,row.revision,meaning));
 f.state.now+=9000;
 assert.equal(f.journal.read(f.owner,view.actionRef).state,'submitted');
 f.state.current=false;assert.throws(()=>f.journal.read(f.owner,view.actionRef));
});
test('an interrupted memory write can retry the association once without repeating the physical effect',t=>{
 const f=fixture(t),result=f.approved(f.review(),meaning);
 assert.equal(f.journal.read(f.owner,result.actionRef).association,'pending');
 const save=f.memories.admitAutomatic.bind(f.memories);
 f.memories.admitAutomatic=()=>{throw Error('Synthetic disk failure');};
 assert.equal(f.memory.associate(f.owner,result,meaning),'pending');
 assert.deepEqual(f.memories.list('assistant'),[]);
 f.memories.admitAutomatic=save;
 assert.throws(()=>f.memory.associate(f.owner,result,'something else'));
 assert.equal(f.memory.associate(f.owner,result,meaning),'saved');
 assert.equal(f.memory.associate(f.owner,result,meaning),'saved');
 assert.equal(f.memories.list('assistant').length,1);
 const [record]=f.memories.contextRecords('assistant','user','mine');
 assert.equal(record!.content,meaning);assert.doesNotMatch(JSON.stringify(record),/camera|shop|frame|mediaRef/);
 assert.doesNotMatch(f.all(),/mentor|shop|camera|pwce:item/);
 const resolved=f.memory.resolve(f.owner,'where is the tool I inherited from my mentor?');
 assert.equal(resolved.length,1);
 assert.equal(resolved[0]!.itemRef,record!.provenance.objectRef);
 assert.deepEqual(f.memory.resolve({...f.owner,relationshipId:'someone'},meaning),[]);
 f.memories.forget('assistant',record!.id,'user');
 assert.deepEqual(f.memory.resolve(f.owner,meaning),[]);
 assert.equal(f.memory.associate(f.owner,result,meaning),'forgotten');
 assert.equal(f.memories.contextRecords('assistant','user','mine').length,0);
});

test('consent can be withheld or withdrawn at any point without removing the independent PWCE record',t=>{
 const f=fixture(t);
 const without=f.approved(f.review());
 assert.equal(f.memory.associate(f.owner,without,undefined),'none');
 const pending=f.approved(f.review(),meaning);
 f.database.exec('UPDATE automatic_memory_policies SET enabled=0, revision=2');
 assert.equal(f.journal.read(f.owner,pending.actionRef).association,'withheld');
 assert.equal(f.memory.associate(f.owner,pending,meaning),'withheld');
 f.database.exec('UPDATE automatic_memory_policies SET enabled=1, revision=3');
 assert.equal(f.memory.associate(f.owner,pending,meaning),'withheld');
 assert.deepEqual(f.memories.list('assistant'),[]);
 assert.equal(f.journal.read(f.owner,pending.actionRef).state,'completed');
 f.state.allowed=false;
 assert.throws(()=>f.journal.offer(f.owner,f.review(),meaning));
 const physical=f.approved(f.review());
 assert.equal(f.journal.read(f.owner,physical.actionRef).state,'completed');
});

test('an expired or declined proposal cannot be approved later, even under the same account',t=>{
 const f=fixture(t),review=f.review();
 const saved=f.journal.offer(f.owner,review,meaning);
 const denied=f.journal.decline(f.owner,review,saved.revision);
 assert.equal(denied.state,'declined');
 assert.throws(()=>f.journal.approve(f.owner,review,denied.revision,meaning));
 const next=f.review(),row=f.journal.offer(f.owner,next);
 f.state.now+=9000;
 assert.throws(()=>f.journal.approve(f.owner,next,row.revision));
 assert.equal(f.journal.read(f.owner,next.actionRef).state,'expired');
});

test('ambiguous personal descriptions remain separate and scope withdrawal suppresses both',t=>{
 const f=fixture(t);
 for(const note of [meaning,meaning+' at school']){
   const result=f.approved(f.review(),note);
   assert.equal(f.memory.associate(f.owner,result,note),'saved');
 }
 assert.equal(f.memory.resolve(f.owner,'tool from my mentor').length,2);
 f.state.allowed=false;
 assert.deepEqual(f.memory.resolve(f.owner,meaning),[]);
});
