// Only the checked-in probes can talk to this fixture. They drive the native
// transport through stdin/stdout and the server never binds a socket.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {lstat,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {approve,consentRequest} from '../../../server/test/health-production-fixture.ts';
import {ordinaryControlPin} from '../../../../packages/contracts/src/mobile-context-control-settlement.pin.ts';
import {compileCurrentContext,encode,runCurrentStage} from './matched-context.mjs';
import {matchedMobileServer} from './matched-mobile-server.mjs';

const labels={
 'existing-source':'native existing',
 'remote-control':'native remote',
 'configured-settings':'configured',
 observation:'observation'
};
const sleep='SleepSegment';
const sourceRoute='/api/runtime/v1/mobile-context';
const forbidden=['enroll','bindSource','configure','requestApproval','approve','revoke','ingestSelected'];

// Optional retained *data* can extend these runs. Do not load a driver,
// executable, credentials, user data or unpinned snapshot from the archive.
export async function pinnedData(path,expected,target){
 const stat=await lstat(path);
 assert.ok(stat.isFile()&&stat.size>0&&stat.size<=1024*1024,'Expected a small regular file');
 const bytes=await readFile(path);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),expected,'Wrong synthetic fixture');
 JSON.parse(bytes.toString('utf8'));
 await writeFile(target,bytes,{mode:0o400,flag:'wx'});
 return target;
}

export async function healthTransactions(t,group){
 const label=labels[group];
 assert.ok(label);
 const name='native-health-'+group,controlBundle=['remote-control','configured-settings'].includes(group);
 const {binary,work}=await compileCurrentContext(t,name,{controlBundle});
 const server=await matchedMobileServer(t);
 const environment={};
 const storage=process.env.IOS_MATCHED_HEALTH_STORAGE,wire=process.env.IOS_MATCHED_HEALTH_WIRE;
 if(storage)environment.HEALTH_EXISTING_STORAGE_FIXTURE=await pinnedData(storage,
  'bee36e6ca2521cf354ebca83cdfb6107feb284ac3fcea43ef92156f1c5f6aa28',join(work,'retained.json'));
 if(wire&&group==='remote-control')environment.HEALTH_REMOTE_VECTORS=await pinnedData(wire,
  '40129dcb0664add4407bc0a6091c58f8e6040603d902e2154c28144f290881f0',join(work,'wire-vectors.json'));

 let opened,selected,disabled,stages=0,hidden=0,requests=0;
 const retained=new Set();
 const path=key=>join(work,key+'.json');
 async function setPolicy(enrollment){
  const host=server.host;
  assert.equal(enrollment.principalId,host.owner.principalId);
  assert.equal(enrollment.collector,'healthKit');
  assert.ok(enrollment.sourceNamespace);
  if(selected){
   assert.equal(enrollment.enrollmentId,selected.enrollmentId);
   assert.equal(enrollment.sourceNamespace,selected.sourceNamespace);
  }
  selected=enrollment;
  for(const category of enrollment.configuration.categories){
   if(retained.has(category))continue;
   if(category!==sleep){
    const mapping=host.mapping();
    mapping.scope.category=category;
    await host.decide(mapping);
   }
   const policy=host.retention(enrollment);
   policy.scope.category=category;
   await host.decide(policy);
   retained.add(category);
  }
 }

 // Fixture preparation goes through the ordinary control, receipt and policy
 // handlers. No SQL rows, grant outcomes or responses are manufactured.
 async function open(categories){
  await server.close();
  selected=undefined;retained.clear();
  opened=await server.ask({command:'open',case:categories?'policyReadyWithoutConsent':'deniedUnconfigured'});
  if(!categories)return;
  const host=server.host;
  async function apply(action,e){
   const payload={schemaVersion:'1.0.0',operationId:randomUUID(),
    target:{principalId:host.owner.principalId,endpointId:host.endpointId,collector:'healthKit',
     enrollmentId:e?.enrollmentId??null,sourceNamespace:e?.sourceNamespace??null,expectedRevision:e?.revision??0},action};
   const send=async operation=>{
    const reply=await host.request(sourceRoute,{producerPin:ordinaryControlPin,operation,payload});
    assert.equal(reply.status,200);
    return reply.json().result;
   };
   assert.equal((await send('control')).kind,'observed');
   const receipt=await send('reconcile');
   assert.equal(receipt.kind,'terminal');
   return receipt.control.result.receipt.result.enrollment;
  }
  const created=await apply({kind:'enroll'});
  const bound=await apply({kind:'bindSource',binding:{createNew:true}},created);
  await setPolicy(await apply({kind:'configure',state:'active',configuration:{categories,
   uses:[],assistantIds:[],collectionPaused:false,usePaused:true}},bound));
  assert.equal(host.checkpoint().records,0);
 }

 async function grant(category,withhold=false){
  assert.ok(retained.has(category));
  const host=server.host;
  for(const purpose of ['collection','transmission']){
   const request=consentRequest(host,selected,purpose);
   request.scope.category=category;
   const inspect=()=>host.consent('inspect',request.scope);
   const initial=await inspect();
   assert.equal(initial.consentState,'absent');
   request.expectedRevision=initial.revision;
   if(withhold)assert.equal((await host.consent('requestApproval',request)).kind,'reserved');
   else await approve(host,request);
   assert.equal((await inspect()).consentState,withhold?'absent':'valid');
  }
 }

 async function revoke(category){
  const host=server.host;
  const scope={...host.consentScope(selected,'transmission'),category};
  const before=await host.consent('inspect',scope);
  assert.equal(before.consentState,'valid');
  const payload={scope,operationId:randomUUID(),expectedRevision:before.revision,command:'revokeSourceConsent'};
  assert.equal((await host.consent('revoke',payload)).kind,'observed');
  assert.equal((await host.consent('reconcile',payload)).kind,'terminal');
  assert.equal((await host.consent('inspect',scope)).consentState,'revoked');
  assert.equal((await host.consent('inspect',{...scope,purpose:'collection'})).consentState,'valid');
 }

 async function stage(stage,key=stage,options={}){
  if(stage==='disabled')disabled??=await compileCurrentContext(t,name,{disabled:true,controlBundle});
  const program=options.program??(stage==='disabled'?disabled.binary:binary);
  const actions=[],operations=[];
  let checkpoints=0;
  async function ask(frame){
   if(frame.command==='prepareConsent'){
    assert.equal(group,'configured-settings');assert.equal(frame.category,'heartRate');
    assert.equal(frame.withhold,stage==='withheld');
    await grant(frame.category,frame.withhold);
    return {kind:'fixturePrepared'};
   }
   if(frame.command==='revokeConsent'){
    assert.ok(['revoked-before-local-confirm','policy-denied','revoked-queued'].includes(stage));
    await revoke(frame.category);
    return {kind:'fixtureRevoked'};
   }
   assert.ok(['request','fault','checkpoint'].includes(frame.command));
   if(frame.command==='checkpoint')checkpoints++;
   if(frame.command!=='request')return server.ask(frame);
   const message=JSON.parse(Buffer.from(frame.bodyBase64,'base64').toString()||'{}');
   const op=message.operation;
   operations.push(op??frame.path);
   assert.ok(!forbidden.includes(op),'No legacy control or implicit consent');
   if(op==='control'){
    assert.equal(frame.path,sourceRoute);
    assert.deepEqual(message.producerPin,ordinaryControlPin);
    assert.ok(group==='remote-control'||group==='configured-settings');
    const kind=message.payload.action.kind;
    if(group==='configured-settings')assert.equal(kind,'configure');
    actions.push(kind);
   }
   const reply=await server.ask(frame);
   if(group==='configured-settings'&&op==='reconcile'&&reply.bodyBase64){
    const body=JSON.parse(Buffer.from(reply.bodyBase64,'base64'));
    const enrollment=body.result?.control?.result?.receipt?.result?.enrollment;
    if(enrollment)await setPolicy(enrollment);
   }
   return reply;
  }
  const result=await runCurrentStage({binary:program,opened,state:path(key),stage,ask,label,
   environment:{...environment,...(selected?{HEALTH_SELECTED_SOURCE:encode(selected)}:{})}});
  assert.equal(checkpoints,1,'Each probe must check the non-listening server');
  assert.equal(server.host.app.server.listening,false);
  const records=server.host.checkpoint().records;
  if(group==='remote-control'||group==='existing-source')assert.equal(records,0);
  if(group==='remote-control')assert.deepEqual(actions,options.actions??[],stage+' control submissions');
  if(group==='observation'){
   const uploads=operations.filter(op=>op==='ingest').length;
   if(['policy-denied','session-never','revoked-queued'].includes(stage))assert.equal(uploads,0);
   if(stage==='session-never')assert.equal(operations.at(-1),'/api/runtime/v1/session-context');
   if(stage==='auth-never'){
    // The held user-context response belongs to rearming after one upload.
    assert.equal(uploads,1);
    assert.deepEqual(operations.slice(-3),['ingest','/api/runtime/v1/session-context','/api/auth/v1/user-context']);
   }
   if(stage==='network-never'){
    assert.equal(uploads,1);
    assert.equal(operations.at(-1),'ingest');
   }
  }
  if(options.records!==undefined)assert.equal(records,options.records,stage+' stored records');
  if(options.hidden!==undefined)assert.equal(result.hidden,options.hidden,stage+' lost replies');
  stages++;requests+=result.count;hidden+=result.hidden;
  t.diagnostic(group+'/'+stage+' passed ('+result.count+' requests, '+records+' records)');
 }
 async function reopen(){
  const host=server.host,before=host.checkpoint();
  await host.reopen();
  assert.equal(host.app.server.listening,false);
  assert.equal(host.checkpoint().records,before.records);
 }
 async function finish(){
  await server.close();
  assert.ok(stages>0&&requests>=stages);
  t.diagnostic(JSON.stringify({group,stages,requests,hidden,storage:!!storage,wire:!!environment.HEALTH_REMOTE_VECTORS}));
 }
 return {open,grant,stage,reopen,finish,binary,work,path,storage,wire,server,
  get selected(){return selected;},get opened(){return opened;}};
}
