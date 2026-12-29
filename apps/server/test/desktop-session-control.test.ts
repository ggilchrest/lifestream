import {strict as assert} from 'node:assert';
import {test,type TestContext} from 'node:test';
import {randomUUID as id} from 'node:crypto';
import {Database,DesktopSessionStore} from '@lifestream/storage-sqlite';
import type {OperationRequest} from '@lifestream/contracts/desktop-session';
import {DesktopControl} from '../src/runtime/desktop-control.ts';
import {type DesktopCaller} from '../src/runtime/desktop-host.ts';
import {binding,mockDesktop} from './fixtures/desktop-workspace.ts';

const flush=()=>new Promise(resolve=>setImmediate(resolve));
async function environment(t:TestContext){
 const db=new Database({path:':memory:'});db.migrate();
 let clock=Date.now(),allowed=true;
 const now=()=>clock;
 const b=binding(),f=mockDesktop(b,now),store=new DesktopSessionStore(db,now);
 const subject={actorId:id(),effectiveUserId:b.effectiveUserId,installationId:b.installationId,authenticatedSessionId:id(),
  contextRef:id(),generation:2,authorityRevision:5,conversationId:id()};
 const audit:string[]=[];
 const caller:DesktopCaller={subject,current:()=>allowed,audit:(op,_ref,result)=>{audit.push(op+'/'+result);}};
 const init=async()=>{
  const group=new DesktopControl({host:f.host,store,now,monotonic:now,invalidate(){},trusted:()=>true});
  await group.initialize();return group;
 };
 const group=await init();t.after(async()=>{f.controls.badRelease=false;delete f.controls.beforeFence;await group.close();db.close();});
 const route=(n=0)=>({clientInstanceId:id(),viewerId:id(),surfaceId:b.surfaces[n]!.surfaceId,current:()=>allowed});
 type Route=ReturnType<typeof route>;
 function request<R extends OperationRequest['operation']>(viewer:Route,operation:R,body:object={}){
  const session=group.session;
  const payload=operation==='takeOver'?{surfaceId:viewer.surfaceId}:
   operation==='transferHumanControl'?{destinationClientInstanceId:viewer.clientInstanceId}:body;
  return {schemaVersion:'1.0.0',operationId:id(),idempotencyKey:id(),sessionId:session.sessionId,resourceGroupId:b.resourceGroupId,
   clientInstanceId:viewer.clientInstanceId,expectedSessionEpoch:session.sessionEpoch,expectedOwnershipRevision:session.ownershipRevision,
   expectedControlEpoch:session.controlEpoch,operation,payload} as Extract<OperationRequest,{operation:R}>;
 }
 const input=()=>({leaseId:group.session.owner!.leaseId,controlEpoch:group.session.controlEpoch,ownershipRevision:group.session.ownershipRevision,
  sessionEpoch:group.session.sessionEpoch,sourceRevision:1,width:1024,height:720,sequence:1,input:{kind:'keyDown' as const,code:'ShiftLeft'}});
 const task=()=>({caller,current:()=>allowed,observed:()=>{},admission:{schemaVersion:'1.0.0' as const,taskId:id(),
  conversationId:subject.conversationId,surfaceId:b.surfaces[0]!.surfaceId,allowedOrigins:[],operations:['observe' as const],
  maxSteps:6,expiresAt:new Date(clock+60000).toISOString()}});
 return {b,...f,db,store,caller,route,task,group,init,request,input,audit,lose:()=>{allowed=false;},advance:(n:number)=>{clock+=n;}};
}
test('one control winner, held keys released, exact authenticated transfer and fresh return to the same Assistant',async t=>{
 const f=await environment(t),{group,caller,request}=f,a=f.route(),b=f.route(1);
 await group.startAssistant(f.task());
 assert.equal(group.session.state,'assistantControlled');
 const one=request(a,'takeOver'),two=request(b,'takeOver');
 const gate=Promise.withResolvers<void>();f.controls.beforeFence=()=>gate.promise;
 const accepted=group.transition(caller,one,a);
 assert.equal(group.session.state,'takeoverPending');
 assert.equal(group.session.owner,null);
 assert.equal(f.store.existing(caller.subject,one)?.status,'accepted');
 await assert.rejects(group.transition(caller,two,b),/staleEpoch|controlBusy/);
 gate.resolve();assert.equal((await accepted).status,'completed');
 assert.equal(group.session.owner?.clientInstanceId,a.clientInstanceId);
 const key=f.input();await group.input(a,key);
 await assert.rejects(group.input(a,key),/staleEpoch/);
 assert.equal(f.status.neutral,false);
 const transfer=request(b,'transferHumanControl');
 await assert.rejects(group.transition({...caller,subject:{...caller.subject,actorId:id()}},transfer,b),/notOwner/);
 assert.equal((await group.transition(caller,transfer,b)).status,'completed');
 assert.ok(f.status.neutral);await assert.rejects(group.input(a,{...key,sequence:2}));
 assert.equal((await group.transition(caller,request(b,'returnToAssistant'))).state,'assistantControlled');
 assert.equal(f.counters.observations,2);assert.equal(f.counters.inputs,1);assert.equal(f.counters.grants,4);
 assert.equal(f.controls.admissions.at(-1)?.actorId,caller.subject.actorId);
 assert.equal(f.audit.includes('desktop.takeOver/completed'),true);
});
test('expiry is monotonic, duplicate heartbeat never renews, and Stop cannot silently transfer control',async t=>{
 const f=await environment(t),{group,caller,request}=f,a=f.route();
 await group.transition(caller,request(a,'takeOver'),a);
 const body={leaseId:group.session.owner!.leaseId,sequence:1};
 f.advance(1000);
 const ack=await group.heartbeat(caller,request(a,'heartbeat',body));assert.equal(ack.status,'completed');
 await assert.rejects(group.heartbeat(caller,request(a,'heartbeat',body)),/staleEpoch/);
 f.advance(3000);group.check();
 await assert.rejects(group.heartbeat(caller,request(a,'heartbeat',{...body,sequence:2})));
 await flush();assert.equal(group.session.state,'paused');
 assert.equal(group.session.owner,null);assert.equal(f.counters.renewals,1);
 const next=await group.transition(caller,request(a,'takeOver'),a);assert.equal(next.status,'completed');
 const stopped=await group.transition(caller,request(a,'pause'));
 assert.equal(stopped.state,'paused');assert.equal(group.session.owner,null);
});
test('a revoked transition cannot install its delayed lease or leave any user at the controls',async t=>{
 const f=await environment(t),{group,caller}=f,a=f.route(),started=Promise.withResolvers<void>(),late=Promise.withResolvers<void>();
 f.controls.afterGrant=async()=>{started.resolve();await late.promise;};
 const action=group.transition(caller,f.request(a,'takeOver'),a);
 await started.promise;f.lose();group.check();late.resolve();
 assert.notEqual((await action).status,'completed');await flush();
 assert.equal(group.session.owner,null);assert.equal(f.status.leaseId,null);assert.equal(f.counters.inputs,0);
});
test('unconfirmed release enters recovery without a grant, and a new runtime never adopts an old active lease',async t=>{
 const f=await environment(t),{group,caller}=f,a=f.route();
 f.controls.badRelease=true;
 const request=f.request(a,'takeOver');
 const result=await group.transition(caller,request,a);assert.equal(result.status,'unknown');
 assert.equal(group.session.state,'recoveryRequired');assert.equal(group.session.owner,null);assert.equal(f.counters.grants,0);
 f.controls.badRelease=false;
 await group.transition(caller,f.request(a,'pause'));
 group.reconcile();assert.equal(f.store.lookup(caller.subject,group.session.sessionId,request.operationId)?.status,'rejected');
 await group.transition(caller,f.request(a,'takeOver'),a);
 const restarted=await f.init();assert.equal(restarted.session.state,'paused');
 assert.equal(restarted.session.owner,null);assert.equal(f.status.leaseId,null);
 await restarted.close();
});
