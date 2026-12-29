import {test,type TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {realpath,mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {unifiedDesktopContractPin} from '@lifestream/contracts/unified-desktop-contracts';
import {validateDeliveryRecord,type Submission,type DeliveryRequest} from '@lifestream/contracts/conversation-history';
import {createLifestreamServer} from '../dist/index.js';
import {loadProfile} from '../dist/config/loader.js';

const deliveryPin=unifiedDesktopContractPin('conversation-delivery'),history=unifiedDesktopContractPin('conversation-history');
const messages='/api/runtime/v1/messages',catalog='/api/runtime/v1/conversations';
const tick=()=>new Promise<void>(resolve=>setImmediate(resolve));

async function fixture(t:TestContext,enable=true){
  const mask=process.umask(0o077);
  const root=await mkdtemp(join(await realpath(tmpdir()),'submission-http-')),config=loadProfile('test');
  config.storage={databasePath:join(root,'app.sqlite'),artifactDirectory:join(root,'artifacts')};
  config.authority.authentication='local-password';
  const auth={stateDirectory:join(root,'auth'),installerToken:randomUUID()},credentials={username:'demo-owner',password:randomUUID()};
  const make=()=>createLifestreamServer({config,localAuth:auth,historyStateRoot:root,
    historyRetention:{mode:'localUserConsent',retention:'untilDeletion',journalInitialization:'initializeEmpty'},
    ...(enable?{conversationDeliverySchemaPlan:'conversation-delivery/1'}:{})});
  let app=make(),headers:Record<string,string>={},origin='',revision=0;
  t.after(async()=>{await app.shutdown();await rm(root,{recursive:true,force:true});process.umask(mask);});
  const request=(path:string,body?:unknown,extra:Record<string,string>={},signal?:AbortSignal)=>
    fetch(origin+path,{headers:{'content-type':'application/json',origin,...headers,...extra},signal:signal??AbortSignal.timeout(15000),
      ...(body!==undefined?{method:'POST',body:JSON.stringify(body)}:{})});
  const ok=async(path:string,body?:unknown)=>{
    const res=await request(path,body);
    assert.ok(res.ok,path+' '+res.status+' '+await res.clone().text());return res.json();
  };
  const login=async(setup:boolean)=>{
    await app.start();
    origin='http://127.0.0.1:'+app.address().port;headers={};
    const r=await request('/api/auth/v1/'+(setup?'setup':'sign-in'),{...credentials,...(setup?{installerToken:auth.installerToken}:{})});
    assert.ok(r.ok,await r.clone().text());
    headers={cookie:r.headers.get('set-cookie')!.split(';')[0]!,'x-lifestream-csrf':(await r.json()).session.csrfToken};
    headers['x-lifestream-user-context']=(await ok('/api/auth/v1/user-context')).contextRef;
    revision=(await ok('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',
      endpointClass:'desktopCompanion',bindingKey:randomUUID()})).revision;
  };
  await login(true);
  const {assistantId,profile}=await ok('/api/admin/v1/assistants',{displayName:'Sample'});
  await ok('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:profile.profileId,expectedActiveRevision:null});
  headers['x-lifestream-user-context']=(await ok('/api/auth/v1/user-context')).contextRef;
  await ok('/api/runtime/v1/conversation-retention',{assistantId,schemaVersion:'1.0.0',operation:'set',
    expectedRevision:0,enabled:true,retention:'untilDeletion',bodyScope:'textAndTranscripts'});
  const created=await ok(catalog,{producerPin:history,request:{schemaVersion:'1.0.0',operation:'create',operationId:randomUUID(),
    idempotencyKey:randomUUID(),payload:{assistantId,title:'Synthetic thread'}}});
  assert.deepEqual(created.deliveryPin,enable?deliveryPin:undefined);
  const conversationId=created.result.conversationId as string;
  revision=(await ok('/api/runtime/v1/session-context')).revision;
  const select=()=>ok(catalog+'/select',{producerPin:history,conversationId,assistantId,expectedSessionRevision:revision});
  await select();
  const envelope=(operation:DeliveryRequest['operation'],data:object)=>({producerPin:deliveryPin,request:{
    schemaVersion:'1.0.0',operationId:randomUUID(),operation,payload:{conversationId,...data}}});
  const lookup=async(requestId:string):Promise<Submission>=>{
    const value=await ok(catalog,envelope('lookupSubmission',{requestId}));
    assert.deepEqual(value.producerPin,deliveryPin);
    assert.equal(validateDeliveryRecord('Submission',value.result,deliveryPin).valid,true);return value.result;
  };
  const page=async()=>(await ok(catalog,envelope('timelineSnapshot',{direction:'older',pageSize:100}))).result;
  const send=(userInput:string)=>({deliveryPin,requestId:randomUUID(),assistantId,conversationId,timeZone:'America/Chicago',userInput});
  return {request,ok,envelope,lookup,page,send,conversationId,get app(){return app;},
    count:(table:'personal_list_items'|'personal_list_commands'|'conversation_submissions')=>{
      const db=new DatabaseSync(config.storage.databasePath,{readOnly:true});
      try{return db.prepare('SELECT COUNT(*) AS n FROM '+table).get()?.n;}finally{db.close();}
    },
    restart:async()=>{await app.shutdown();app=make();await login(false);await select();}};
}

test('one streaming writer, one duplicate receipt and read-only recovery after a process reopen',{timeout:40000},async t=>{
  const f=await fixture(t),msg=f.send('Find all the sample words');
  const [a,b]=await Promise.all([f.request(messages,msg),f.request(messages,msg)]);
  for(const res of [a,b])assert.equal(res.status,200,await res.clone().text());
  const [stream,receipt]=a.headers.get('content-type')?.includes('event-stream')?[a,b]:[b,a];
  const wire=await stream.text();
  assert.match(wire,/event: interaction.completed/);
  const started=JSON.parse(wire.match(/event: interaction.started\ndata: (.*)/)![1]!);
  assert.equal((await receipt.json()).result.turnId,started.interactionId);
  const result=await f.lookup(msg.requestId);
  assert.equal(result.state,'completed');assert.equal(result.disposition,'settled');
  assert.equal(result.turnId,started.interactionId);
  assert.equal((await f.request(messages,{...msg,userInput:'changed'})).status,409);
  assert.equal((await f.request(messages,{...msg,retryRevision:result.revision})).status,409);
  const page=await f.page();
  assert.deepEqual(page.entries.map((e:{turnId:string})=>e.turnId),[result.turnId,result.turnId]);
  const changes=(await f.ok(catalog,f.envelope('historyChanges',{contextGeneration:result.contextGeneration,after:0}))).result;
  assert.ok(validateDeliveryRecord('HistoryChangesPage',changes,deliveryPin).valid);
  assert.equal(changes.next,page.eventSequence);
  await f.restart();
  const recovered=await f.lookup(msg.requestId);
  assert.equal(recovered.turnId,result.turnId);assert.equal(recovered.disposition,'settled');
  const replay=await f.ok(messages,msg);
  assert.equal(replay.result.turnId,result.turnId);
  assert.equal((await f.page()).entries.length,2);assert.equal(f.count('conversation_submissions'),1);
});

test('losing the reply after a committed list write cannot cause a second item',{timeout:40000},async t=>{
  const f=await fixture(t),msg=f.send('Add wood glue to my shopping list');
  const res=await f.request(messages,msg);
  assert.equal(res.status,200,await res.clone().text());
  await res.body!.cancel();await f.restart();
  const result=await f.lookup(msg.requestId);
  assert.equal(result.effect,'committed');
  const duplicate=await f.ok(messages,msg);assert.equal(duplicate.result.turnId,result.turnId);
  assert.equal(f.count('personal_list_items'),1);assert.equal(f.count('personal_list_commands'),1);
  assert.equal((await f.page()).entries.length,2);
});

test('pre-admission failure, absent evidence and stale scopes never authorize a blind retry',{timeout:30000},async t=>{
  const f=await fixture(t),msg=f.send('Add wood glue to my shopping list');
  const wrong={...msg,deliveryPin:{...deliveryPin,digest:'0'.repeat(64)}};
  assert.equal((await f.request(messages,wrong)).status,409);
  const before=await f.lookup(msg.requestId);
  assert.equal(before.disposition,'unknown');assert.equal(before.retryAllowed,false);
  const invalid={...msg,itemRevision:'unknown'};
  assert.equal((await f.request(messages,invalid)).status,422);
  const receipt=await f.lookup(msg.requestId);assert.equal(receipt.disposition,'notAdmitted');
  assert.equal(receipt.retryAllowed,true);
  const body=f.envelope('lookupSubmission',{requestId:msg.requestId});
  for(const [header,status] of [['x-lifestream-csrf',403],['x-lifestream-user-context',409]] as const){
    assert.equal((await f.request(catalog,body,{[header]:randomUUID()})).status,status);
  }
  assert.equal((await f.request(catalog,{...body,principalId:randomUUID()})).status,422);
  assert.equal((await f.request(catalog,f.envelope('historyChanges',{after:0,contextGeneration:receipt.contextGeneration+1}))).status,409);
  assert.equal((await f.request(messages,{...invalid,retryRevision:receipt.revision})).status,422);
  assert.equal((await f.request(messages,{...invalid,retryRevision:receipt.revision})).status,409);
  assert.equal(f.count('personal_list_items'),0);
});

test('an interrupted response stays partial and cannot be restarted by a duplicate',{timeout:30000},async t=>{
  const f=await fixture(t),msg=f.send('Keep this answer brief');
  const gate=Promise.withResolvers<void>();let calls=0;
  const providers=(f.app as unknown as {providers:{inference:unknown}}).providers;
  providers.inference={async *generate(){calls++;yield {kind:'text',text:'First part. '};await gate.promise;
    yield {kind:'text',text:'Late result.'};yield {kind:'done'};}};
  const controller=new AbortController();
  try{
    const res=await f.request(messages,msg,{},controller.signal);
    const reader=res.body!.getReader();
    let wire='';
    while(!wire.includes('message.delta')){
      const part=await reader.read();
      if(part.done)break;
      wire+=new TextDecoder().decode(part.value);
    }
    assert.match(wire,/message.delta/);
    controller.abort();
    for(let i=0;i<40;i++)await tick();
  }finally{gate.resolve();}
  await new Promise(resolve=>setTimeout(resolve,40));
  const result=await f.lookup(msg.requestId);
  assert.equal(result.state,'interrupted');assert.equal(result.disposition,'settled');
  await f.ok(messages,msg);assert.equal(calls,1);
  const page=await f.page();assert.equal(page.entries.length,2);
  assert.doesNotMatch(JSON.stringify(page),/Late result/);
});

test('a legacy host advertises no reconciliation or automatic fallback',{timeout:20000},async t=>{
  const f=await fixture(t,false),msg=f.send('Do not submit');
  assert.equal((await f.request(messages,msg)).status,409);
  assert.equal((await f.request(catalog,f.envelope('lookupSubmission',{requestId:msg.requestId}))).status,409);
  const {deliveryPin:unused,...original}=msg;
  const response=await f.request(messages,original);assert.equal(response.status,200);
  assert.match(await response.text(),/interaction.completed/);
});

test('progress receipts reject a generated but undisplayed suffix on Stop and keep the exact prior text after restart',{timeout:30000},async t=>{
 const f=await fixture(t),msg=f.send('Please answer slowly');
 const gate=Promise.withResolvers<void>(),outcome=Promise.withResolvers<void>();
 const providers=(f.app as unknown as {providers:{inference:unknown}}).providers;
 providers.inference={async *generate(){yield {kind:'text',text:'Admitted'};await gate.promise;
   yield {kind:'text',text:' Late hidden words'};await outcome.promise;yield {kind:'done'};}};
 const res=await f.request(messages,msg,{'x-lifestream-text-progress':'1'});
 try{
  const reader=res.body!.getReader(),decoder=new TextDecoder();
  let wire='';
  const read=async(text:string)=>{
   while(!wire.includes(text)){
    const part=await reader.read();assert.equal(part.done,false);
    wire+=decoder.decode(part.value,{stream:true});
   }
  };
  await read('Admitted');
  const {interactionId,receiptVersion}=JSON.parse(wire.match(/event: interaction.started\ndata: (.*)/)![1]!);
  assert.equal(receiptVersion,1);
  const ack={version:1,operation:'received',interactionId,requestId:msg.requestId,through:8};
  const route=messages+'/progress';
  assert.equal((await f.request(route,ack,{'x-lifestream-csrf':'wrong'})).status,403);
  assert.equal((await f.request(route,ack,{'x-lifestream-user-context':randomUUID()})).status,409);
  assert.equal((await f.ok(route,{...ack,through:99})).accepted,false);
  assert.equal((await f.ok(route,ack)).accepted,true);
  gate.resolve();
  await read('Late hidden words');
  const partial=JSON.stringify(await f.page());
  assert.match(partial,/Admitted/);assert.doesNotMatch(partial,/Late hidden words/);
  assert.equal((await f.ok(route,{...ack,operation:'stop'})).accepted,true);
  outcome.resolve();
  while(!(await reader.read()).done){/* drain the cancelled response */}
  assert.equal((await f.ok(route,ack)).accepted,false);
 }finally{gate.resolve();outcome.resolve();}
 const result=await f.lookup(msg.requestId);assert.equal(result.state,'interrupted');
 await f.restart();
 assert.equal((await f.lookup(msg.requestId)).state,'interrupted');
 const restored=JSON.stringify(await f.page());assert.match(restored,/Admitted/);assert.doesNotMatch(restored,/Late hidden words/);
});

test('restored controls use current revisions and disappear with their retained source',{timeout:40000},async t=>{
  const f=await fixture(t);
  const surface=async(response:Response)=>{
    const wire=await response.text();
    assert.equal(response.status,200,wire);
    return JSON.parse(wire.match(/event: message.surface\ndata: (.*)/)![1]!);
  };
  const first=await surface(await f.request(messages,f.send('Add pins to my supplies list')));
  const read=()=>f.ok('/api/runtime/v1/list-surfaces',{
    conversationId:f.conversationId,turnIds:[first.interactionId],timeZone:'America/Chicago'});
  const old=(await read()).surfaces[0];
  const target=old.messages[0].surfaceUpdate.components.find((n:any)=>n.component.Button)
    .component.Button.action.context[0].value.literalString;
  assert.notEqual(old.messages[0].surfaceUpdate.surfaceId,first.messages[0].surfaceUpdate.surfaceId);
  const prior={...f.send('done '+target),listSurfaceId:old.messages[0].surfaceUpdate.surfaceId,itemRevision:1};
  const current={...f.send('done '+target),listSurfaceId:first.messages[0].surfaceUpdate.surfaceId,itemRevision:1};
  const [a,b]=await Promise.all([f.request(messages,prior),f.request(messages,current)]);
  assert.deepEqual([a.status,b.status].sort(),[200,409]);
  const winner=a.status===200?prior:current,loser=winner===current?prior:current;
  const result=await f.lookup(winner.requestId);
  assert.equal(result.effect,'committed');
  const denied=await f.lookup(loser.requestId);
  assert.deepEqual([denied.state,denied.disposition,denied.effect,denied.retryAllowed],
    ['failed','settled','none',false]);
  const count=f.count('conversation_submissions');
  const refreshed=await surface(await f.request(messages,{...winner,refreshListSurface:true}));
  assert.equal(refreshed.originalOperation,'saved');
  const stale=await surface(await f.request(messages,{...loser,refreshListSurface:true}));
  assert.equal(stale.originalOperation,'unconfirmed');
  assert.match(JSON.stringify(stale),/Reopen/);
  assert.equal(f.count('conversation_submissions'),count);
  assert.equal(f.count('personal_list_commands'),2);
  const restored=(await read()).surfaces[0];
  const before=await f.page();
  const actions=before.entries.filter((row:any)=>row.speaker==='human').map((row:any)=>row.content.text);
  assert.deepEqual(actions,['Add pins to my supplies list','Mark this item done']);
  assert.ok(!actions.join(' ').includes(target));
  const entry=before.entries.find((row:any)=>row.speaker==='assistant'&&row.turnId===first.interactionId);
  await f.ok(catalog+'/erase',{producerPin:history,conversationId:f.conversationId,entryId:entry.entryId,
    expectedRevision:entry.revision,operationId:randomUUID(),idempotencyKey:randomUUID()});
  assert.deepEqual((await read()).surfaces,[]);
  const retired=await f.request(messages,{...f.send('reopen '+target),itemRevision:2,
    listSurfaceId:restored.messages[0].surfaceUpdate.surfaceId});
  assert.equal(retired.status,409);
  assert.equal(f.count('personal_list_commands'),2);
  await f.restart();
  const saved=await surface(await f.request(messages,f.send('Show my supplies list')));
  assert.match(JSON.stringify(saved),/pins \(done\)/);
  assert.equal(f.count('personal_list_items'),1);
  // A manually typed command stays verbatim, even when it names an item by ID.
  const typed='reopen '+target;
  assert.equal((await f.request(messages,f.send(typed))).status,200);
  assert.equal((await f.page()).entries.filter((row:any)=>row.speaker==='human').at(-1).content.text,typed);
});
