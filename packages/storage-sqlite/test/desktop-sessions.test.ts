import {test,type TestContext} from 'node:test';
import {strict as assert} from 'node:assert';
import {randomUUID as id} from 'node:crypto';
import {join} from 'node:path';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import type {DesktopSession,OperationRequest,OperationResult} from '@lifestream/contracts/desktop-session';
import {Database} from '../src/database.ts';
import {DesktopSessionStore} from '../src/desktop-sessions.ts';
function setup(t:TestContext){
 const root=mkdtempSync(join(tmpdir(),'desktop-ledger-'));
 let clock=Date.now();
 const open=()=>{const db=new Database({path:join(root,'local.sqlite')});db.migrate();return db;};
 let db=open(),store=new DesktopSessionStore(db,()=>clock);
 t.after(()=>{db.close();rmSync(root,{recursive:true,force:true});});
 const source={installationId:id(),runId:id(),processInstanceId:id()},client=id(),user=id();
 const subject={installationId:source.installationId,generation:1,authorityRevision:3,actorId:id(),effectiveUserId:user,
  contextRef:id(),authenticatedSessionId:id(),conversationId:id()};
 const surface={surfaceId:id(),sourceBindingId:id(),sourceRevision:2};
 const session:DesktopSession={schemaVersion:'1.0.0',sessionId:id(),assistantId:id(),effectiveUserId:user,workspaceId:id(),
  resourceGroupId:id(),endpointRef:id(),sessionEpoch:1,controlEpoch:1,ownershipRevision:1,state:'observing',owner:null,
  updatedAt:new Date(clock).toISOString(),surfaces:[{...surface,title:'Browser',reasonCode:null,kind:'browser',availability:'ready'}],
  capabilities:['observeVideo','keyboard'],health:{container:'ready',guard:'ready',display:'ready',source:'ready',stream:'ready',
   bridge:'ready',saveStorage:'ready',audio:'unavailable',reasonCodes:['audioUnavailable']}};
 const current=store.commit({source,session,before:null,type:'stateChanged'});
 function offer(){
  const viewerId=id(),expiresAt=clock+50000;
  const request:OperationRequest={schemaVersion:'1.0.0',operationId:id(),idempotencyKey:id(),sessionId:session.sessionId,
    clientInstanceId:client,resourceGroupId:session.resourceGroupId,operation:'attachViewer',expectedOwnershipRevision:1,
    expectedControlEpoch:1,expectedSessionEpoch:1,payload:{surfaceId:surface.surfaceId,audioRequested:false}};
  const result:OperationResult={schemaVersion:'1.0.0',operationId:request.operationId,status:'completed',sessionId:session.sessionId,
   state:session.state,ownershipRevision:1,controlEpoch:1,error:null,result:{viewerId,expiresAt:new Date(expiresAt).toISOString(),
    connectPath:'/api/runtime/v1/desktop-viewers/'+viewerId+'/stream',transport:'websocket',capabilities:['observeVideo']}};
  return {source,session,before:current,attach:{viewerId,expiresAt,...surface},command:{subject,request,result}};
 }
 return {subject,client,session,current,source,offer,get store(){return store;},get db(){return db;},
  now:()=>clock,advance:(ms:number)=>{clock+=ms;},restart:()=>{db.close();db=open();store=new DesktopSessionStore(db,()=>clock);}};
}

test('attachment reservation is atomic, exact client scoped, consumed once and its result remains visible for 24 hours',t=>{
 const f=setup(t),value=f.offer(),{client,session,subject}=f,{request,result}=value.command;
 f.store.commit(value);
 assert.deepEqual(f.store.existing(subject,request),result);
 assert.throws(()=>f.store.existing(subject,{...request,payload:{...request.payload,audioRequested:true}}),/idempotencyConflict/);
 assert.throws(()=>f.store.existing({...subject,generation:2},request));
 for(const key of ['actorId','effectiveUserId','contextRef','authenticatedSessionId','installationId','conversationId'])
  assert.equal(f.store.lookup({...subject,[key]:id()},session.sessionId,request.operationId),undefined);
 const consume=(clientId:string)=>f.store.consume(subject,session,value.attach.viewerId,clientId);
 assert.throws(()=>consume(id()),/forbidden/);
 assert.deepEqual(consume(client),value.attach);
 assert.throws(()=>consume(client),/forbidden/);
 f.restart();assert.throws(()=>consume(client),/forbidden/);
 f.advance(86400000);f.store.prune();assert.deepEqual(f.store.existing(subject,request),result);
 f.advance(1);f.store.prune();assert.equal(f.store.existing(subject,request),undefined);
});
test('failed grant publication rolls back operation, event and projection. Expiry and source changes fail closed',t=>{
 const f=setup(t),{source,session,current,subject,client}=f,attempt=f.offer();
 const wrong={...attempt,attach:{...attempt.attach,sourceRevision:1}};
 assert.throws(()=>f.store.commit({...wrong,type:'operationCompleted'}),/scopeChanged/);
 assert.equal(f.store.existing(subject,attempt.command.request),undefined);
 assert.deepEqual(f.store.group(source.installationId,session.resourceGroupId),current);
 f.store.commit(attempt);f.advance(50000);
 assert.throws(()=>f.store.consume(subject,session,attempt.attach.viewerId,client),/forbidden/);
 const next=f.offer();f.store.commit(next);
 const changed={...session,surfaces:session.surfaces.map(s=>({...s,sourceRevision:3}))};
 f.store.commit({source,before:current,session:changed,type:'sourceChanged'});
 assert.throws(()=>f.store.consume(subject,session,next.attach.viewerId,client),/sourceUnavailable/);
 assert.throws(()=>f.store.commit({source,before:current,session:changed,type:'sourceChanged'}),/revisionConflict/);
});
test('ordered event pages report truncation gaps and future cursors without releasing an older projection',t=>{
 const f=setup(t);let previous=f.current;
 for(let index=0;index<270;index++){
  f.advance(1);
  previous=f.store.commit({before:previous,source:f.source,type:'streamDegraded',session:{...f.session,updatedAt:new Date(f.now()).toISOString()}});
 }
 f.restart();
 const query=(after:number)=>f.store.events(f.session.sessionId,after,previous.sequence);
 for(const after of [0,previous.sequence+1]){
  const page=query(after);assert.ok(page.gap);assert.equal(page.sequence,271);assert.equal(page.events.length,0);
 }
 const page=query(20);assert.equal(page.gap,false);assert.equal(page.events.length,64);assert.equal(page.sequence,84);
 assert.equal(page.events[0]?.eventSequence,21);assert.equal(query(271).events.length,0);
});
