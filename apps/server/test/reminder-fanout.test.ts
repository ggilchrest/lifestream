import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {createLifestreamServer} from '../src/index.ts';
import {loadProfile} from '../src/config/loader.ts';
import {configureReminders} from '../src/composition/reminders.ts';
import {apnsNotification} from '../src/composition/reminder-apns.ts';
import type {PushMessage,ReminderPush} from '../src/runtime/reminder-device.ts';

test('due reminders fan out by device, share one human acknowledgment and reconcile after restart',async t=>{
 let now=Date.parse('2026-01-15T12:00:00Z');t.mock.timers.enable({apis:['Date'],now});
 function advance(ms:number){now+=ms;}
 const dir=mkdtempSync(join(tmpdir(),'reminder-fanout-')),config=loadProfile('test');
 config.authority.authentication='local-password';config.storage={databasePath:join(dir,'fixture.sqlite'),artifactDirectory:join(dir,'artifacts')};
 const localAuth={stateDirectory:join(dir,'auth'),installerToken:randomUUID()};
 const opts={personalLists:true,mobileSchemaPlan:'calendar-consent/1' as const,config,localAuth};
 let app=createLifestreamServer(opts);await app.start();const port=app.address().port,origin='http://127.0.0.1:'+port;
 t.after(async()=>{await app.shutdown();rmSync(dir,{recursive:true,force:true});});
 const password=randomUUID();
 type Client={h:Record<string,string>;id:string;session:string;owner:string;endpoint:string};
 async function call(c:Client,path:string,body?:object){
   const res=await fetch(origin+path,{method:body?'POST':'GET',headers:{...c.h,origin,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
   return {status:res.status,text:await res.text()};
 }
 async function ok(c:Client,path:string,body?:object){const r=await call(c,path,body);assert(r.status>=200 && r.status<300,path+' '+r.status);return JSON.parse(r.text);}
 async function login(user:string,kind:'desktopCompanion'|'personalCompanion',key=randomUUID(),setup=false){
   const c:Client={h:{},id:randomUUID(),session:'',owner:'',endpoint:''};
   const r=await fetch(origin+'/api/auth/v1/'+(setup?'setup':'sign-in'),{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({username:user,password,...(setup?{installerToken:localAuth.installerToken}:{})})});
   assert.equal(r.status,setup?201:200);c.h.cookie=r.headers.get('set-cookie')!.split(';')[0]!;
   const {session}=await r.json();c.h['x-lifestream-csrf']=session.csrfToken;c.owner=session.principalId;c.session=session.sessionId;
   c.h['x-lifestream-user-context']=(await ok(c,'/api/auth/v1/user-context')).contextRef;
   c.endpoint=(await ok(c,'/api/runtime/v1/session-context',{expectedRevision:0,bindingKey:key,mode:'text',audienceScope:'authenticatedSession',endpointClass:kind})).endpoint.endpointId;
   return c;
 }
 const key=randomUUID(),owner=await login('owner','desktopCompanion',key,true);
 const second=await login('owner','desktopCompanion',key);assert.equal(second.endpoint,owner.endpoint);
 const wall=await login('owner','desktopCompanion'),phone=await login('owner','personalCompanion');
 const created=await ok(owner,'/api/admin/v1/assistants',{displayName:'Fixture'}),assistant=created.assistantId;
 await ok(owner,'/api/admin/v1/assistants/'+assistant+'/activate',{profileId:created.profile.profileId,expectedActiveRevision:null});
 const otherAccount=await call(owner,'/api/auth/v1/accounts',{username:'other',password});assert.equal(otherAccount.status,201);
 const other=await login('other','personalCompanion');
 await ok(owner,'/api/auth/v1/permissions',{principalId:other.owner,assistantId:assistant,administer:true});
 await app.shutdown();
 let place:string|undefined,firstAttempt=true;
 const pushes:PushMessage[]=[];const push:ReminderPush={environment:'sandbox',topic:'org.example.fixture',async send(_token,m){
   pushes.push(m);if(firstAttempt){firstAttempt=false;return 'retry';}return 'accepted';
 }};
 async function start(provider:ReminderPush|undefined){
   const opts2=configureReminders({displays:[{owner:owner.owner,assistantId:assistant,endpointId:owner.endpoint,place:'office',personal:true,fallback:true,privateOnly:true},
    {owner:owner.owner,assistantId:assistant,endpointId:wall.endpoint,place:'hall',personal:false,fallback:true}],people:[]},config,{now:()=>now,...(provider?{phonePush:provider}:{})});
   opts2.reminderHost.presence=async()=>place?{place,observed:now,current:()=>true}:undefined;
   app=createLifestreamServer({...opts,...opts2,port});await app.start();
   for(const c of [owner,second,wall,phone,other]){delete c.h['x-lifestream-user-context'];c.h['x-lifestream-user-context']=(await ok(c,'/api/auth/v1/user-context')).contextRef;}
 }
 async function native(c:Client,operation:string,key?:string){
   const program=process.env.REMINDER_SWIFT_PROBE;
   if(!program)return;
   const child=spawn(program,[assistant,c.id,operation,...(key?[key]:[])],{stdio:['pipe','pipe','inherit']});
   const exited=once(child,'exit');
   const timeout=setTimeout(()=>child.kill(),15000);let done=false;
   try{
     for await(const line of createInterface({input:child.stdout})){
       const request=JSON.parse(line);
       if(request.done){done=true;break;}
       assert(['/api/runtime/v1/reminder-device','/api/runtime/v1/reminder-display'].includes(request.path));
       child.stdin.write(JSON.stringify(await call(c,request.path,request.body))+'\n');
     }
     child.stdin.end();
     assert.equal((await exited)[0],0);assert(done);
   }finally{clearTimeout(timeout);child.kill();}
 }
 const dev=(c:Client,body:object)=>call(c,'/api/runtime/v1/reminder-device',{version:1,assistantId:assistant,...body});
 const reg={operation:'register',expectedRevision:0,environment:'sandbox',topic:push.topic,token:'2a'.repeat(32)};
 const poll=(c:Client,body:object={})=>ok(c,'/api/runtime/v1/reminder-display',{assistantId:assistant,clientId:c.id,...body});
 const chat=async(text:string)=>{const r=await call(owner,'/api/runtime/v1/messages',{assistantId:assistant,userInput:text,timeZone:'UTC',requestId:randomUUID()});assert.equal(r.status,200,r.text.slice(0,200));return r.text;};
 async function tick(){await (app as any).reminderHost.tick();await delay(12);}
 await start(undefined);assert.deepEqual((await poll(phone)).activeKeys,[]);await native(phone,'register');const registered=await dev(phone,reg);assert.equal(registered.status,200);
 assert.deepEqual(JSON.parse(registered.text),{version:1,revision:1,registered:true,provider:'unavailable'});
 assert.equal((await dev(owner,reg)).status,403);assert.equal((await dev(other,reg)).status,409);
 await app.shutdown();await start(push);
 assert.equal(JSON.parse((await dev(phone,reg)).text).provider,'configured');
 assert.equal((await dev(other,{...reg,token:randomBytes(32).toString('hex')})).status,200);
 await chat('Remind me at 1 PM to pack the parcel');advance(3600000);
 await poll(owner);await poll(wall);place='office';await tick();await tick();advance(2500);await tick();
 assert.equal(pushes.length,2);assert.equal(pushes[0]!.key,pushes[1]!.key);const occurrence=pushes[0]!.key;
 assert.deepEqual((await poll(wall)).activeKeys,[]);assert.deepEqual((await poll(other)).activeKeys,[]);
 assert.deepEqual((await poll(other,{dismiss:occurrence})).activeKeys,[]);
 const previous=await poll(second);assert.equal(previous.cards[0].key,occurrence);assert.equal(previous.cards[0].delivered,false);
 async function audience(audienceScope:string){
   const settings=await ok(second,'/api/runtime/v1/session-context');
   await ok(second,'/api/runtime/v1/session-context',{expectedRevision:settings.revision,bindingKey:key,mode:'text',audienceScope,endpointClass:'desktopCompanion'});
 }
 await audience('unknown');
 for(const action of [{},{shown:occurrence},{dismiss:occurrence}]){
   const denied=await call(second,'/api/runtime/v1/reminder-display',{assistantId:assistant,clientId:second.id,...action});
   assert.equal(denied.status,403);assert.deepEqual(JSON.parse(denied.text),{code:'display_unavailable'});
 }
 const stillOpen=await poll(phone);assert.deepEqual(stillOpen.activeKeys,[occurrence]);
 assert.equal(stillOpen.cards[0].delivered,false);
 await audience('authenticatedSession');const restored=await poll(second);
 assert.equal(restored.cards[0].key,occurrence);assert.equal(restored.cards[0].delivered,false);
 const competing=await Promise.all([poll(owner),poll(second)]);assert.equal(competing[0].cards.length+competing[1].cards.length,1);
 const keeper=competing[0].cards.length?owner:second;assert.equal((await poll(keeper,{shown:occurrence})).cards[0].delivered,true);
 assert.deepEqual((await poll(phone)).activeKeys,[occurrence]);
 await native(phone,'dismiss',occurrence);
 assert.deepEqual((await poll(phone,{dismiss:occurrence})).activeKeys,[]);
 assert.deepEqual((await poll(keeper,{shown:occurrence})).cards,[]);await tick();
 assert(pushes.some(m=>m.key===occurrence&&m.kind==='resolved'));assert.match(await chat('show my reminders list'),/pack the parcel/);
 await chat('Remind me at 2 PM to check the fixture');place=undefined;advance(3600000);
 await poll(owner);await poll(wall);await tick();
 const a=await poll(owner),b=await poll(wall),c=await poll(phone);assert.equal(a.cards.length,1);assert.equal(b.cards[0].key,a.cards[0].key);assert.equal(c.cards[0].key,a.cards[0].key);
 const k=a.cards[0].key;await poll(wall,{shown:k});
 await Promise.all([poll(wall,{dismiss:k}),poll(phone,{dismiss:k})]);
 await app.shutdown();await start(push);await native(phone,'empty');assert.deepEqual((await poll(phone,{shown:k})).activeKeys,[]);assert.deepEqual((await poll(owner)).cards,[]);
 await chat('snooze '+k.split('/')[0]+' for 10 minutes');advance(600001);await poll(wall);await tick();const later=(await poll(wall)).cards[0];assert(later&&later.key!==k);
 await poll(phone,{dismiss:k});assert((await poll(phone)).activeKeys.includes(later.key));
 await chat('done '+k.split('/')[0]);assert.deepEqual((await poll(wall)).activeKeys,[]);
 const revoked=await dev(phone,{operation:'unregister',expectedRevision:1});assert.equal(JSON.parse(revoked.text).registered,false);
 assert.equal((await dev(phone,reg)).status,409);assert.deepEqual((await poll(phone)).activeKeys,[]);
 const previousPushes=pushes.filter(m=>m.kind==='reminder').length;
 await chat('Remind me at 3 PM to test foreground delivery');
 advance(3600000);await poll(phone);await poll(owner);place='office';
 await tick();await tick();
 const foreground=(await poll(phone)).cards[0];
 assert(foreground);assert.match(JSON.stringify(foreground.surface),/personal reminder/i);
 assert(!JSON.stringify(foreground.surface).includes('foreground delivery'));
 assert.equal(pushes.filter(m=>m.kind==='reminder').length,previousPushes);
 assert.equal((await poll(owner)).cards[0]?.key,foreground.key);
 assert.deepEqual((await poll(owner,{dismiss:foreground.key})).activeKeys,[]);
 assert.deepEqual((await poll(phone)).activeKeys,[]);await native(phone,'empty');
 // A late provider rejection names only the exact registration generation
 // that sent the alert. A newer token must survive, including after restart.
 const firstToken={...reg,expectedRevision:2,token:'43'.repeat(32)};
 const tokenStatus=JSON.parse((await dev(phone,firstToken)).text);
 assert.equal(tokenStatus.revision,3);
 const beforeRotation=push.send;
 let completeOld:((outcome:'unregistered')=>void)|undefined,oldKey:string|undefined;
 push.send=async(token,message,signal)=>{
   if(message.kind==='reminder'&&token===firstToken.token){
     oldKey=message.key;
     return new Promise<'unregistered'>(resolve=>{completeOld=resolve;});
   }
   return beforeRotation(token,message,signal);
 };
 await chat('Remind me at 4 PM to rotate the test device');
 advance(3600000);await poll(owner);
 for(let attempt=0;attempt<6&&!completeOld;attempt++)await tick();
 assert.ok(completeOld&&oldKey,'a real scheduled alert must enter the held provider');
 assert.notEqual(oldKey,foreground.key);
 const latest={...firstToken,expectedRevision:3,token:'44'.repeat(32)};
 const rotation=JSON.parse((await dev(phone,latest)).text);
 assert.deepEqual(rotation,{version:1,revision:4,registered:true,provider:'configured'});
 completeOld('unregistered');
 await tick();await tick();
 const live=JSON.parse((await dev(phone,{operation:'status'})).text);
 assert.deepEqual(live,rotation);
 assert.equal(pushes.filter(m=>m.kind==='reminder'&&m.key===oldKey).length,1);
 assert.equal((await dev(phone,{operation:'unregister',expectedRevision:3})).status,409);
 const takeover=await poll(owner);
 assert.equal(takeover.cards[0]?.key,oldKey);
 assert.deepEqual((await poll(owner,{dismiss:oldKey})).activeKeys,[]);
 const sent=pushes.filter(m=>m.kind==='reminder').length;
 await tick();advance(60000);await tick();
 assert.equal(pushes.filter(m=>m.kind==='reminder').length,sent);
 await app.shutdown();await start(push);
 assert.deepEqual(JSON.parse((await dev(phone,{operation:'status'})).text),rotation);
 assert.deepEqual((await poll(phone)).activeKeys,[]);
 // A notification disposition and a live wall action race against the
 // same occurrence. An earlier displayed route cannot authorize a later room.
 place='hall';await chat('Remind me at 5 PM to compare receipts');
 advance(3600000);await poll(owner);await poll(wall);await poll(phone);await tick();
 const liveCard=(await poll(wall)).cards[0];
 assert.ok(liveCard);assert.equal(liveCard.delivered,false);
 const [itemId,revision]=liveCard.key.split('/');
 const complete=(clientId=wall.id)=>call(wall,'/api/runtime/v1/messages',{
   assistantId:assistant,userInput:'done '+itemId,requestId:randomUUID(),timeZone:'UTC',
   itemRevision:Number(revision),listSurfaceId:liveCard.surface[1].beginRendering.surfaceId,reminderClientId:clientId
 });
 assert.equal((await complete()).status,409);
 await poll(wall,{shown:liveCard.key});
 assert.equal((await complete(randomUUID())).status,409);
 place='office';assert.equal((await complete()).status,409);
 place='hall';
 for(const invalid of ['-'.repeat(36)+'/1','A'+itemId.slice(1)+'/1',itemId+'/9007199254740992',itemId+'/01']){
   const denied=await call(phone,'/api/runtime/v1/reminder-display',{assistantId:assistant,clientId:phone.id,dismiss:invalid});
   assert.equal(denied.status,422);
 }
 const [result]=await Promise.all([complete(),poll(phone,{dismiss:liveCard.key})]);
 assert.ok([200,409].includes(result.status));
 const final=app.database.connection.prepare('SELECT done,revision,delivery FROM personal_list_items WHERE id=?').get(itemId)!;
 assert.equal(final.done,result.status===200?1:0);
 assert.equal(final.revision,Number(revision)+(result.status===200?1:0));
 assert.equal(final.delivery,'acknowledged');
 assert.deepEqual((await poll(phone)).activeKeys,[]);
 assert.deepEqual((await poll(wall)).activeKeys,[]);
 assert.equal((await complete()).status,409);
 const notification=apnsNotification({version:1,kind:'reminder',key:k});assert(!notification.body.includes('fixture'));assert.equal(notification.headers['apns-push-type'],'alert');
 const clear=apnsNotification({version:1,kind:'resolved',key:k});assert.equal(clear.headers['apns-collapse-id'],notification.headers['apns-collapse-id']);assert.equal(clear.headers['apns-push-type'],'background');
});
