import {Database,TelegramPairingRepository} from '@lifestream/storage-sqlite';
import assert from 'node:assert/strict';
import test,{type TestContext} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes,randomUUID} from 'node:crypto';
import {request as httpRequest} from 'node:http';
import {createLifestreamServer,type TelegramHostOptions} from '../src/index.ts';
import {loadProfile} from '../src/config/loader.ts';
import {configureReminders} from '../src/composition/reminders.ts';

async function fixture(t:TestContext,telegram?:TelegramHostOptions,phone=false){
 const dir=await mkdtemp(join(tmpdir(),'ls-subscribers-')),password=randomBytes(24).toString('hex'),installerToken=randomBytes(32).toString('hex');t.after(()=>rm(dir,{recursive:true,force:true}));const config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(dir,'data.sqlite'),artifactDirectory:join(dir,'artifacts')};
 let attempts=0;
 const reminders=()=>phone?configureReminders({people:[],displays:[]},config,{phonePush:{
   environment:'sandbox',topic:'org.example.synthetic',async send(){attempts++;return 'accepted';}
 }}):{};
 let app=createLifestreamServer({config,...reminders(),...(telegram?{telegram}:{}),localAuth:{stateDirectory:join(dir,'auth'),installerToken},audiencePrivacy:{sourceIds:[]}});await app.start();const port=app.address().port,base=`http://127.0.0.1:${port}`;t.after(()=>app.shutdown());
 const headers:Record<string,string>={origin:base,'content-type':'application/json'},request=(path:string,body?:unknown,override:Record<string,string>={})=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...headers,...override},...(body===undefined?{}:{body:JSON.stringify(body)})});
 const setup=await request('/api/auth/v1/setup',{username:'owner',password,installerToken});assert.equal(setup.status,201);headers.cookie=setup.headers.get('set-cookie')!.split(';')[0]!;const {session}=await setup.json();headers['x-lifestream-csrf']=session.csrfToken;
 const read=async(path:string,body?:unknown,status=200)=>{const r=await request(path,body),d=await r.json();assert.equal(r.status,status,JSON.stringify(d));return d;};
 await read('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',bindingKey:randomUUID(),...(phone?{endpointClass:'personalCompanion'}:{})});
 if(phone){
   const path='/api/runtime/v1/audience/personal-session',state=await read(path);
   const bound=await read('/api/runtime/v1/session-context');
   const opened=await read(path,{operation:'unlock',operationId:randomUUID(),declarationId:randomUUID(),
     expectedAudienceRevision:state.revision,expectedPersonalSessionEpoch:state.personalSessionEpoch,
     expectedSessionRevision:bound.revision,endpointId:bound.endpoint.endpointId,
     expectedEndpointRevision:bound.endpoint.configurationRevision});
   assert.equal(opened.privateAllowed,true);
 }else await read('/api/runtime/v1/audience',{mode:'solo',seconds:300});
 const assistant=await read('/api/admin/v1/assistants',{displayName:'Synthetic subscriber verification'},201),assistantId=assistant.assistantId;
 await read('/api/auth/v1/accounts',{username:'second',password},201);const {accounts}=await read('/api/auth/v1/accounts'),person=accounts.find((a:{username:string})=>a.username==='second').principalId;
 const path='/api/runtime/v1/channel-subscriptions?assistantId='+assistantId,draft=(principalId=person)=>({operation:'create',principalId,channel:'telegram',label:'Synthetic private chat',requestedConversations:true,requestedAlerts:true});
 return {base,headers,request,read,path,draft,person,session,password,assistantId,attempts:()=>attempts,databasePath:config.storage.databasePath,async restart(){await app.shutdown();app=createLifestreamServer({config,port,...reminders(),...(telegram?{telegram}:{}),localAuth:{stateDirectory:join(dir,'auth'),installerToken},audiencePrivacy:{sourceIds:[]}});await app.start();await read('/api/runtime/v1/audience',{mode:'solo',seconds:300});}};
}
test('authenticated subscriber configuration supports several people/destinations and survives actual server restart',async t=>{
 const f=await fixture(t);let d=await f.read(f.path);assert.equal(d.accounts.length,2);assert.deepEqual(d.subscriptions,[]);assert.equal(d.transportReady,false);
 for(const who of [f.person,f.session.principalId,f.person])d=await f.read(f.path,f.draft(who));assert.equal(d.subscriptions.length,3);assert.ok(d.subscriptions.every((x:{status:string})=>x.status==='unpaired'));await f.restart();d=await f.read(f.path);assert.equal(d.subscriptions.length,3);
 const one=d.subscriptions[0];d=await f.read(f.path,{operation:'disable',id:one.id,expectedRevision:one.revision});assert.equal(d.subscriptions.find((x:{id:string})=>x.id===one.id).requestedAlerts,false);assert.equal((await f.request(f.path,{operation:'remove',id:one.id,expectedRevision:one.revision})).status,409);
 await f.read(f.path,{operation:'remove',id:one.id,expectedRevision:2});assert.equal((await f.read(f.path)).subscriptions.find((x:{id:string})=>x.id===one.id).status,'removed');
});
test('owner, Assistant, origin, CSRF and recipient boundaries reject forged configuration without granting access',async t=>{
 const f=await fixture(t);assert.equal((await fetch(f.base+f.path)).status,403);assert.equal((await f.request(f.path,f.draft(),{'x-lifestream-csrf':'bad'})).status,403);assert.equal((await f.request(f.path,f.draft(),{origin:'http://foreign.invalid'})).status,403);assert.equal((await f.request(f.path.replace(/assistantId=.*/, 'assistantId='+randomUUID()))).status,403);assert.equal((await f.request(f.path,{...f.draft(),enabled:true})).status,422);assert.equal((await f.request(f.path,{...f.draft(),principalId:randomUUID()})).status,409);
 const login=await fetch(f.base+'/api/auth/v1/sign-in',{method:'POST',headers:{origin:f.base,'content-type':'application/json'},body:JSON.stringify({username:'second',password:f.password})});assert.equal(login.status,200);assert.equal((await f.request(f.path,undefined,{cookie:login.headers.get('set-cookie')!.split(';')[0]!})).status,403);assert.deepEqual((await f.read(f.path)).subscriptions,[]);
});
test('a delayed save cannot outlive private audience authorization',async t=>{
 const f=await fixture(t),body=JSON.stringify(f.draft());let req!:ReturnType<typeof httpRequest>;const done=new Promise<number|undefined>((resolve,reject)=>{req=httpRequest(f.base+f.path,{method:'POST',headers:{...f.headers,'content-length':Buffer.byteLength(body)}},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});req.on('error',reject);});t.after(()=>req.destroy());req.write(body.slice(0,1));await new Promise(r=>setTimeout(r,30));await f.read('/api/runtime/v1/audience',{mode:'shared',seconds:300});req.end(body.slice(1));assert.equal(await done,403);await f.read('/api/runtime/v1/audience',{mode:'solo',seconds:300});assert.deepEqual((await f.read(f.path)).subscriptions,[]);
});

test('members pair only their own assigned chats without administration or external activation',async t=>{
 const f=await fixture(t),created=await f.read(f.path,f.draft()),s=created.subscriptions[0],mine='/api/runtime/v1/my-channel-pairings';
 assert.deepEqual((await f.read(mine)).subscriptions,[]);assert.equal((await f.request(mine,{operation:'issue',id:s.id,expectedRevision:1,pairingRevision:0,botId:'9999'})).status,404);
 const login=await f.request('/api/auth/v1/sign-in',{username:'second',password:f.password});assert.equal(login.status,200);const member=await login.json();f.headers.cookie=login.headers.get('set-cookie')!.split(';')[0]!;f.headers['x-lifestream-csrf']=member.session.csrfToken;
 const list=await f.read(mine);assert.equal(list.subscriptions.length,1);assert.equal(list.transportReady,false);assert.equal((await f.request(f.path)).status,403);
 const issued=await f.read(mine,{operation:'issue',id:s.id,expectedRevision:1,pairingRevision:0,botId:'9999'});assert.ok(issued.issued.challenge);assert.equal((await f.read(mine)).issued,undefined);
 assert.equal((await f.request(mine,{operation:'claim',id:s.id,expectedRevision:1,chatId:'1234'})).status,422);assert.equal((await f.request(mine,{operation:'enable',id:s.id,expectedRevision:1})).status,422);
 const db=new Database({path:f.databasePath});t.after(()=>db.close());const pairs=new TelegramPairingRepository(db);assert.equal(pairs.claim('9999',issued.issued.challenge,{chatId:'1234',userId:'1234',privateChat:true,isBot:false,sentAt:Date.now()}),true);
 let pairing=(await f.read(mine)).subscriptions[0].pairing;assert.equal(pairing.state,'claimed');assert.equal((await f.request(mine,{operation:'confirm',id:s.id,expectedRevision:pairing.revision,claimId:pairing.claimId},{'x-lifestream-csrf':'wrong'})).status,403);
 pairing=(await f.read(mine,{operation:'confirm',id:s.id,expectedRevision:pairing.revision,claimId:pairing.claimId})).subscriptions[0].pairing;assert.equal(pairing.state,'paired');assert.equal(pairing.conversationsEnabled,false);assert.equal(pairing.alertsEnabled,false);
 assert.equal(db.connection.prepare('SELECT count(*) AS n FROM local_assistant_permissions WHERE principal_id=?').get(f.person)!.n,0);
 await f.read(mine,{operation:'revoke',id:s.id,expectedRevision:pairing.revision});assert.equal((await f.read(mine)).subscriptions[0].pairing.state,'revoked');assert.equal(pairs.binding('9999','1234','1234'),undefined);
});

test('configured channel performs a two-way canonical inference turn for a non-admin subscriber with no owner context',async t=>{
 let updates:Array<{updateId:number;messageId:number;chatId:string;userId:string;sentAt:number;text:string}>=[];const sent:Array<{chat:string;text:string}>=[];
 const telegram:TelegramHostOptions={botId:'9999',token:()=>undefined,enabled:()=>true,transport:{verify:async()=>{},updates:async offset=>{const messages=updates;updates=[];return {messages,nextOffset:Math.max(offset,...messages.map(m=>m.updateId+1))};},send:async(chat,text)=>{sent.push({chat,text});return {status:'accepted',messageId:31};}}};
 const f=await fixture(t,telegram),s=(await f.read(f.path,f.draft())).subscriptions[0],mine='/api/runtime/v1/my-channel-pairings',ownerHeaders={...f.headers};const login=await f.request('/api/auth/v1/sign-in',{username:'second',password:f.password}),member=await login.json();f.headers.cookie=login.headers.get('set-cookie')!.split(';')[0]!;f.headers['x-lifestream-csrf']=member.session.csrfToken;
 const issued=await f.read(mine,{operation:'issue',id:s.id,expectedRevision:1,pairingRevision:0,botId:'9999'});updates=[{updateId:1,messageId:1,chatId:'1234',userId:'1234',sentAt:Date.now(),text:'/start '+issued.issued.challenge}];
 let pairing;for(let i=0;i<80;i++){pairing=(await f.read(mine)).subscriptions[0].pairing;if(pairing.state==='claimed')break;await new Promise(r=>setTimeout(r,50));}assert.equal(pairing.state,'claimed');assert.deepEqual(sent,[]);
 pairing=(await f.read(mine,{operation:'confirm',id:s.id,expectedRevision:pairing.revision,claimId:pairing.claimId})).subscriptions[0].pairing;const result=await f.read(mine,{operation:'enable',id:s.id,expectedRevision:pairing.revision,conversations:true});assert.equal(result.subscriptions[0].pairing.conversationsEnabled,true);assert.equal(result.alertsAvailable,false);
 const ownerView=await (await f.request(f.path,undefined,ownerHeaders)).json();assert.equal(ownerView.transportReady,true);assert.equal(ownerView.transportConfigured,true);assert.deepEqual(ownerView.subscriptions[0].connection,{pairingState:'paired',conversationsEnabled:true,alertsEnabled:false,transportReady:true});assert.doesNotMatch(JSON.stringify(ownerView),/chatId|claimId|challenge|userId/);
 updates=[{updateId:2,messageId:2,chatId:'1234',userId:'1234',sentAt:Date.now(),text:'Synthetic channel greeting'}];for(let i=0;i<80&&!sent.length;i++)await new Promise(r=>setTimeout(r,50));assert.equal(sent.length,1);assert.equal(sent[0]!.chat,'1234');assert.match(sent[0]!.text,/Fixture response: Synthetic channel greeting/);
 const db=new Database({path:f.databasePath});t.after(()=>db.close());assert.equal(db.connection.prepare('SELECT COUNT(*) AS n FROM local_assistant_permissions WHERE principal_id=?').get(f.person)!.n,0);assert.equal(db.connection.prepare("SELECT state FROM telegram_deliveries WHERE update_id=2").get()!.state,'accepted');assert.equal(db.connection.prepare('SELECT COUNT(*) AS n FROM telegram_conversation_sessions').get()!.n,1);
 assert.equal((await f.request(f.path)).status,403);assert.equal((await f.request(mine,{operation:'enable',id:s.id,expectedRevision:result.subscriptions[0].pairing.revision,conversations:true,alerts:true})).status,422);
});

test('dedicated reminder registration and paired Telegram never activate generic iOS or Android subscriptions',async t=>{
  let calls=0;
  const telegram:TelegramHostOptions={enabled:()=>true,botId:'9999',token:()=>undefined,transport:{
    verify:async()=>{},updates:async offset=>({nextOffset:offset,messages:[]}),
    send:async()=>{calls++;return {status:'accepted',messageId:calls};},
  }};
  const f=await fixture(t,telegram,true);
  const body={version:1,operation:'register',expectedRevision:0,environment:'sandbox',
    topic:'org.example.synthetic',assistantId:f.assistantId,token:'44'.repeat(32)};
  const device=await f.read('/api/runtime/v1/reminder-device',body);
  assert.equal(device.registered,true);assert.equal(device.provider,'configured');
  const mine='/api/runtime/v1/my-channel-pairings';
  assert.deepEqual((await f.read(mine)).subscriptions,[]);
  const {id}=(await f.read(f.path,f.draft(f.session.principalId))).subscriptions[0];
  const issue=await f.read(mine,{operation:'issue',id,expectedRevision:1,pairingRevision:0,botId:'9999'});
  const db=new Database({path:f.databasePath});t.after(()=>db.close());
  const pairs=new TelegramPairingRepository(db);
  assert.ok(pairs.claim('9999',issue.issued.challenge,{chatId:'4321',userId:'4321',isBot:false,privateChat:true,sentAt:Date.now()}));
  const claim=(await f.read(mine)).subscriptions[0].pairing;
  const paired=await f.read(mine,{operation:'confirm',id,expectedRevision:claim.revision,claimId:claim.claimId});
  assert.equal(paired.subscriptions.length,1);
  assert.equal(paired.subscriptions[0].pairing.state,'paired');
  assert.equal(paired.alertsAvailable,false);
  for (const channel of ['ios-push','android-push']){
    const draft={...f.draft(f.session.principalId),channel,requestedConversations:false,label:'Deferred '+channel};
    const created=(await f.read(f.path,draft)).subscriptions.find((r:{channel:string})=>r.channel===channel);
    assert.equal(created.connection,null);
    const mobile=(await f.read(mine)).subscriptions.find((r:{channel:string})=>r.channel===channel);
    assert.equal(mobile.pairing,null);assert.equal(mobile.alert,null);
    assert.equal((await f.request(mine,{operation:'issue',id:mobile.id,expectedRevision:1,pairingRevision:0,botId:'9999'})).status,409);
    assert.equal((await f.request(mine,{operation:'alerts',id:mobile.id,expectedRevision:1,alerts:true})).status,409);
  }
  assert.equal(db.connection.prepare('SELECT count(*) n FROM reminder_devices').get()!.n,1);
  assert.equal(db.connection.prepare('SELECT count(*) n FROM telegram_pairings').get()!.n,1);
  assert.equal(calls+f.attempts(),0);
});
