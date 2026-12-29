import {test,type TestContext} from 'node:test';
import {strict as assert} from 'node:assert';
import {randomUUID as id} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {unifiedDesktopContractPin} from '@lifestream/contracts/unified-desktop-contracts';
import {activityRecord,activityPin,type ActivityResult} from '@lifestream/contracts/desktop-activity';
import type {InferenceRequest} from '@lifestream/runtime/inference';
import type {DesktopHost} from '../src/runtime/desktop-host.ts';
import {administratorFixture} from './fixtures/administrator-workspace.ts';
import {mockDesktop,binding} from './fixtures/desktop-workspace.ts';
const site='https://approved.invalid';
const prefix='/api/runtime/v1/desktop-';
async function prepare(t:TestContext){
 const hosts:DesktopHost[]=[];
 let allowed=true;
 const f=await administratorFixture(t,{desktop:{hosts:()=>hosts,trustedProxy:()=>true,taskOrigins:()=>allowed?[site]:[]}});
 const {owner,assistantId}=f,desktop=mockDesktop(binding(owner.id,assistantId,owner.envelope.context.installationId));
 const created=await owner.catalog('create',{assistantId,title:'Only this thread'});
 const conversationId=created.conversationId;
 await owner.select(assistantId,conversationId);
 hosts.push(desktop.host);
 const current=async()=>(await owner.ok(prefix+'sessions?assistantId='+assistantId)).sessions[0];
 const initial=await current(),sessionId=initial.sessionId;
 const clientInstanceId=(await owner.ok(prefix+'clients',{})).clientInstanceId;
 const path=prefix+'sessions/'+sessionId+'/tasks';
 const build=async(operation:string,payload:object)=>{
  const s=await current();
  return {producerPin:activityPin,request:{schemaVersion:'1.0.0',sessionId,clientInstanceId,operationId:id(),
    expectedOwnershipRevision:s.ownershipRevision,expectedSessionEpoch:s.sessionEpoch,operation,payload}};
 };
 const invoke=async(body:object):Promise<ActivityResult>=>{
  const value=await owner.ok(path,body);assert.deepEqual(value.producerPin,activityPin);
  assert.ok(activityRecord('ActivityResult',value.result));return value.result;
 };
 const act=async(operation:string,payload:object)=>invoke(await build(operation,payload));
 const options={surfaceId:initial.surfaces[0].surfaceId,humanConfirmed:true,origin:site};
 const inspect=()=>act('inspect',{});
 const tabId=id(),field=id(),submit=id();
 let revision=100,count=0,unknown=false;
 const view=()=>({revision:++revision,application:'browser',width:1024,height:720,capturedAt:new Date().toISOString(),notice:null,
  trust:'untrustedPageData',page:{text:'Opaque sample data',title:'Example',url:site+'/note',tabId,scroll:[0,0],viewport:[1024,720],
   targets:[{kind:'field',targetId:field,label:'Example',disabled:false,focused:true,text:'Private field input',rect:[3,3,15,15]},
    {kind:'submit',targetId:submit,label:'Record',disabled:false,focused:false,rect:[20,20,40,40]}]},
  tabs:[{tabId,selected:true,url:site+'/note'}]});
 const effectId=id();
 desktop.host.execute=async packet=>{
  assert.equal(packet.leaseId,desktop.status.leaseId);
  const step=packet.step;
  const remaining={stepsRemaining:24-(++desktop.counters.actions)};
  if(step.action.operation==='activate'){
   assert.equal(step.action.targetId,submit);
   if(!packet.approval)return {...remaining,confirmation:{label:'Record',url:site+'/record',effectId,method:'POST',revision}};
   count++;
   return {...remaining,effect:{effectId,status:unknown?'unknown':'committed'},observation:view()};
  }
  return {...remaining,observation:view()};
 };
 return {...f,...desktop,act,build,invoke,inspect,current,path,options,field,submit,conversationId,effectId,view,
  disable:()=>{allowed=false;},makeUnknown:()=>{unknown=true;},count:()=>count};
}

test('a named user task has an explicit origin, receipt, approval, owner-only steps and no private contents in durable controls',async t=>{
 const f=await prepare(t);
 assert.ok(!(await f.inspect()).activity);
 assert.equal((await f.act('begin',{...f.options,origin:'https://other.invalid'})).status,'rejected');
 assert.equal(f.counters.grants,0);
 const original=await f.build('begin',f.options);
 const begun=await f.invoke(original);
 assert.equal(begun.activity?.state,'active');
 assert.equal((await f.invoke(original)).activity?.taskId,begun.activity?.taskId);
 assert.equal(f.counters.grants,1);
 const taskId=begun.activity!.taskId;
 const step=(action:object,expectedRevision:number)=>f.act('step',{taskId,action,expectedRevision});
 assert.equal((await step({operation:'save',file:'Example.txt'},1)).reason,'unsupportedCapability');
 const filled=await step({operation:'fill',targetId:f.field,text:'Only inside the live form'},1);
 const revision=filled.activity!.observation!.revision;
 assert.equal((await step({operation:'activate',targetId:f.submit},1)).reason,'revisionConflict');
 const staged=await step({operation:'activate',targetId:f.submit},revision);
 assert.equal(staged.activity!.state,'awaitingApproval');
 assert.equal(staged.activity?.confirmation?.method,'POST');assert.equal(f.count(),0);
 const review={taskId,expectedRevision:revision,humanConfirmed:true,effectId:f.effectId};
 assert.equal((await f.act('approve',{...review,effectId:id()})).reason,'revisionConflict');assert.equal(f.count(),0);
 const approved=await f.build('approve',review);
 assert.equal((await f.invoke(approved)).activity?.effect?.status,'committed');
 assert.equal((await f.invoke(approved)).status,'completed');assert.equal(f.count(),1);
 assert.equal((await f.act('resolve',{targetOperationId:approved.request.operationId})).status,'completed');
 assert.equal((await f.owner.send(f.path,{...approved,request:{...approved.request,payload:{...review,effectId:id()}}})).status,409);
 const db=new DatabaseSync(join(f.root,'app.sqlite'),{readOnly:true});
 try{
  const journal=JSON.stringify(db.prepare('SELECT * FROM desktop_operations').all());
  assert.doesNotMatch(journal,/Private field|Only inside|Opaque sample|approved.invalid/);
 }finally{db.close();}
 await f.act('stop',{taskId});assert.equal((await f.current()).state,'paused');
});
test('unknown submission withholds every subsequent effect, and denial never calls a sender',async t=>{
 const f=await prepare(t);
 for(const choice of ['deny','approve']){
  const taskId=(await f.act('begin',f.options)).activity!.taskId;
  const state=await f.inspect();
  const observed=await f.act('step',{taskId,expectedRevision:state.activity!.observation!.revision,action:{operation:'observe'}});
  const expectedRevision=observed.activity!.observation!.revision;
  await f.act('step',{taskId,expectedRevision,action:{operation:'activate',targetId:f.submit}});
  f.makeUnknown();
  const request=await f.build(choice,{taskId,expectedRevision,effectId:f.effectId,...(choice==='approve'?{humanConfirmed:true}:{})});
  const result=await f.invoke(request);
  if(choice==='deny'){assert.equal(f.count(),0);assert.equal(result.status,'completed');continue;}
  assert.equal(result.status,'unknown');assert.equal((await f.invoke(request)).status,'unknown');
  assert.equal(f.count(),1);
  assert.equal((await f.owner.send(f.path,await f.build('begin',f.options))).status,409);
  assert.equal(f.count(),1);
 }
});
test('regular chat advertises only a current hosted tool and never exposes private field content to the provider',async t=>{
 const f=await prepare(t);const active=await f.act('begin',f.options);assert.equal(active.status,'completed');
 const seen:InferenceRequest[]=[];
 const provider=(f.app as unknown as {providers:{inference:unknown}}).providers;
 provider.inference={async *generate(request:InferenceRequest){
  seen.push(request);
  if(!request.assistantUiHistory?.length&&request.assistantUiTools?.includes('use_assistant_browser')){
   yield {kind:'assistantUiRequest',assistantUi:{name:'use_assistant_browser',id:'observe_page',args:{action:{operation:'observe'},expectedRevision:0}}};
  }else yield {kind:'text',text:'The current form is open.'};
  yield {kind:'done'};
 }};
 const msg={assistantId:f.assistantId,conversationId:f.conversationId,requestId:id(),userInput:'What is on this page?'};
 const response=await f.owner.send('/api/runtime/v1/messages',msg);
 assert.match(await response.text(),/The current form is open/);
 assert.deepEqual(seen[0]?.assistantUiTools,['use_assistant_browser']);
 assert.equal(seen[0]?.personalListTool,undefined);assert.equal(f.counters.actions,1);
 const history=JSON.stringify(seen[1]?.assistantUiHistory);
 assert.match(history,/untrustedWorkspaceData/);assert.doesNotMatch(history,/Private field input/);
 f.disable();
 const state=await f.inspect();assert.equal(state.activity?.observation,null);
});

test('a new chat can link to its own earlier task without taking its frames, stopping it or inheriting its actions',async t=>{
 const f=await prepare(t);
 const first=(await f.act('begin',f.options)).activity!;
 assert.equal(first.state,'active');
 const before=f.status.leaseId;
 const other=await f.owner.catalog('create',{assistantId:f.assistantId,title:'A second thread'});
 await f.owner.select(f.assistantId,other.conversationId);
 const view=await f.owner.ok(prefix+'sessions?assistantId='+f.assistantId);
 assert.equal(view.positions[0].conversationId,f.conversationId);
 assert.equal(view.sessions[0].state,'assistantControlled');
 assert.equal(f.status.leaseId,before);
 const clientInstanceId=(await f.owner.ok(prefix+'clients',{})).clientInstanceId;
 const request=await f.build('step',{taskId:first.taskId,expectedRevision:1,action:{operation:'observe'}});
 request.request.clientInstanceId=clientInstanceId;
 assert.equal((await f.owner.send(f.path,request)).status,403);
 await f.owner.select(f.assistantId,f.conversationId);
 assert.equal((await f.inspect()).activity?.state,'active');
 assert.equal(f.status.leaseId,before);assert.equal(f.counters.grants,1);
});

const submitted=unifiedDesktopContractPin('conversation-delivery');
async function delivery(f:Awaited<ReturnType<typeof prepare>>,requestId:string){
 const value=await f.owner.ok('/api/runtime/v1/conversations',{producerPin:submitted,
   request:{schemaVersion:'1.0.0',operation:'lookupSubmission',operationId:id(),
    payload:{conversationId:f.conversationId,requestId}}});
 return value.result;
}

test('chat records a browser review without claiming an effect, even after an independent approval',async t=>{
 const f=await prepare(t);
 const active=await f.act('begin',f.options);
 assert.equal(active.status,'completed');
 const provider=(f.app as any).providers;
 provider.inference={async *generate(request:InferenceRequest){
  const prior=request.assistantUiHistory??[];
  if(!prior.length)yield {kind:'assistantUiRequest',assistantUi:{id:'observe',name:'use_assistant_browser',
   args:{action:{operation:'observe'},expectedRevision:0}}};
  else if(prior.length===1){
   const view=JSON.parse(prior[0]!.result).view;
   yield {kind:'assistantUiRequest',assistantUi:{id:'submit',name:'use_assistant_browser',
    args:{action:{operation:'activate',targetId:f.submit},expectedRevision:view.revision}}};
  }else{
   assert.equal(JSON.parse(prior[1]!.result).status,'needsHumanApproval');
   yield {kind:'text',text:'Waiting for your approval.'};
  }
  yield {kind:'done'};
 }};
 const requestId=id();
 const msg={assistantId:f.assistantId,conversationId:f.conversationId,requestId,deliveryPin:submitted,userInput:'Prepare a review.'};
 const first=await f.owner.send('/api/runtime/v1/messages',msg);
 assert.match(await first.text(),/Waiting for your approval/);
 const held=await f.inspect();
 assert.equal(held.activity?.state,'awaitingApproval');assert.equal(f.count(),0);
 const record=await delivery(f,requestId);
 assert.equal(record.state,'completed');assert.equal(record.effect,'none');
 const retry=await f.owner.send('/api/runtime/v1/messages',msg);
 await retry.text();assert.equal(f.counters.actions,2);assert.equal(f.count(),0);
 const review={taskId:held.activity!.taskId,effectId:f.effectId,expectedRevision:held.activity!.confirmation!.revision,humanConfirmed:true};
 const approve=await f.build('approve',review);
 assert.equal((await f.invoke(approve)).activity?.effect?.status,'committed');
 await f.invoke(approve);assert.equal(f.count(),1);
 assert.equal((await delivery(f,requestId)).effect,'none','only the separate human operation committed a submission');
 const log=(f.app as any).database.readAll("SELECT request_json FROM desktop_operations WHERE json_extract(request_json,'$.turnId')=?",record.turnId);
 assert.equal(log.length,2);
 assert.ok(!JSON.stringify(log).includes('Private field input'));
});

test('a reloaded owner can check an unresolved submission by its original effect without resending',async t=>{
 const f=await prepare(t),taskId=(await f.act('begin',f.options)).activity!.taskId;
 const seen=await f.act('step',{taskId,expectedRevision:1,action:{operation:'observe'}});
 const expectedRevision=seen.activity!.observation!.revision;
 await f.act('step',{taskId,expectedRevision,action:{operation:'activate',targetId:f.submit}});
 f.makeUnknown();
 const approval=await f.build('approve',{taskId,expectedRevision,effectId:f.effectId,humanConfirmed:true});
 assert.equal((await f.invoke(approval)).status,'unknown');
 const fresh=(await f.owner.ok(prefix+'clients',{})).clientInstanceId;
 const check=async()=>{
  const read=await f.build('inspect',{});
  read.request.clientInstanceId=fresh;
  return f.invoke(read);
 };
 let lookups=0;
 f.host.outcome=async(_surface,effectId)=>{
  assert.equal(effectId,f.effectId);lookups++;
  return {effectId,status:'unknown'};
 };
 const unknown=await check();
 assert.equal(unknown.status,'unknown');assert.equal(unknown.reason,'outcomeUnknown');
 assert.equal(lookups,1);assert.equal(f.count(),1);
 assert.equal((await f.owner.send(f.path,await f.build('begin',f.options))).status,409);
 const another=await f.login('fixture-owner');
 await another.select(f.assistantId,f.conversationId);
 const outsider=await f.build('inspect',{});
 outsider.request.clientInstanceId=(await another.ok(prefix+'clients',{})).clientInstanceId;
 const separate=(await another.ok(f.path,outsider)).result;
 assert.equal(separate.status,'rejected');
 assert.equal(separate.reason,'recoveryRequired');
 assert.equal(separate.activity,null);assert.equal(lookups,1);
 f.host.outcome=async()=>{throw Error('temporarily unavailable');};
 assert.equal((await check()).status,'unknown');
 assert.equal(f.count(),1);
 const both=Promise.withResolvers<void>();
 f.host.outcome=async(_surface,effectId)=>{
  assert.equal(effectId,f.effectId);
  if(++lookups===3)both.resolve();
  await both.promise;
  return {effectId,status:'committed'};
 };
 const answers=await Promise.all([check(),check()]);
 for(const known of answers){
  assert.equal(known.status,'completed');assert.equal(known.activity?.effect?.status,'committed');
 }
 assert.equal(lookups,3);assert.equal(f.count(),1);
 assert.equal((await f.invoke(approval)).status,'completed');assert.equal(f.count(),1);
 assert.equal((await f.act('begin',f.options)).status,'completed');
});

for(const outcome of ['committed','denied','unknown','unconfirmed'] as const)
test('a hosted save is reconciled only from the original operation · '+outcome,async t=>{
 const f=await prepare(t),windowId=id(),db=(f.app as any).database;
 const original=f.host.grant.bind(f.host);
 let revision=0,writes=0;
 const editor=()=>({revision:++revision,application:'editor',width:1024,height:720,capturedAt:new Date().toISOString(),
   window:{id:windowId,name:'Inventory.txt',documentRevision:revision,focused:true,dirty:false,modal:false,
    geometry:[0,0,960,640],length:0,text:''}});
 f.host.grant=async(...args)=>({...await original(...args),observation:editor()});
 const {surfaceId}=(await f.current()).surfaces.find((s:any)=>s.kind==='desktop');
 const task=await f.act('begin',{surfaceId,origin:null,humanConfirmed:true});
 assert.equal(task.status,'completed');
 let target:string|undefined;
 f.host.execute=async packet=>{
  const stepsRemaining=24-(++f.counters.actions);
  const observation=editor();
  if(packet.step.action.operation!=='save')return {stepsRemaining,observation};
  writes++;target=packet.step.operationId;
  if(outcome==='denied')throw Object.assign(Error('file is read only'),{code:'forbidden'});
  if(outcome==='unconfirmed')return {stepsRemaining,observation};
  return {stepsRemaining,observation,effect:{effectId:target,status:outcome}};
 };
 (f.app as any).providers.inference={async *generate(request:InferenceRequest){
  const history=request.assistantUiHistory??[];
  if(!history.length)yield {kind:'assistantUiRequest',assistantUi:{name:'use_assistant_computer',id:'observe',
   args:{action:{operation:'observe'},expectedRevision:0}}};
  else if(history.length===1)yield {kind:'assistantUiRequest',assistantUi:{name:'use_assistant_computer',id:'save',
   args:{action:{operation:'save',file:'Inventory.txt'},expectedRevision:JSON.parse(history[0]!.result).view.revision}}};
  else yield {kind:'text',text:'Check the visible workspace for the outcome.'};
  yield {kind:'done'};
 }};
 const requestId=id(),msg={assistantId:f.assistantId,conversationId:f.conversationId,
   deliveryPin:submitted,requestId,userInput:'Save my changes.'};
 const send=async()=>{const response=await f.owner.send('/api/runtime/v1/messages',msg);await response.text();};
 await send();assert.equal(writes,1);assert.ok(target);
 const result=await delivery(f,requestId);
 assert.equal(result.effect,outcome==='committed'?'committed':outcome==='denied'?'none':'unknown');
 const row=db.readGet('SELECT request_json FROM desktop_operations WHERE operation_id=?',target);
 assert.equal(JSON.parse(row.request_json).turnId,result.turnId);
 assert.doesNotMatch(row.request_json,/Inventory|Save my changes/);
 await send();assert.equal(writes,1);
 if(outcome==='unknown'||outcome==='unconfirmed'){
  assert.equal(result.retryAllowed,false);
  assert.equal(result.disposition,'unknown');
  f.host.outcome=async(_surface,effectId)=>{
   assert.equal(effectId,target);
   return {effectId,status:outcome==='unknown'?'committed':'denied'};
  };
  await f.inspect();
  const after=await delivery(f,requestId);
  assert.equal(after.effect,outcome==='unknown'?'committed':'none');
  assert.equal(after.retryAllowed,false);
  assert.equal(after.state,result.state,'effect recovery cannot invent a finished reply');
  await send();assert.equal(writes,1);
 }
});
