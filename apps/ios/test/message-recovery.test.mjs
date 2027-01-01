import test from 'node:test';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {readFile,writeFile} from 'node:fs/promises';
import {workspaceBrowser} from '../../daily-web/test/fixtures/workspace-browser.mjs';
import {bundleWeb} from '../scripts/build-web.mjs';

const runtime='/api/runtime/v1/',catalog=runtime+'conversations';
const question='Return the green notebook';
async function phone(t,{delivery=true}={}){
 const prior=process.env.PLAYWRIGHT_MODULE;
 if(!prior){process.env.PLAYWRIGHT_MODULE=import.meta.resolve('playwright');t.after(()=>{delete process.env.PLAYWRIGHT_MODULE;});}
 const f=await workspaceBrowser(t,{server:{host:'127.0.0.1',port:0,personalPhoneAccess:{mode:'authenticatedSession',authenticatedAfterMs:0},
  ...(delivery?{conversationDeliverySchemaPlan:'conversation-delivery/1'}:{})}});
 const page=await f.open();
 await page.setViewportSize({width:390,height:844});
 const api=page.context().request,base={origin:f.origin,'content-type':'application/json'};
 const signed=await api.post(f.origin+'/api/auth/v1/sign-in',{headers:base,data:f.member});
 assert.equal(signed.status(),200);
 const {session}=await signed.json();
 const headers={...base,'x-lifestream-csrf':session.csrfToken};
 const lookups=[],submissions=[],effects=[],pins=[];
 const mode={loseResponse:true,loseRequest:false,holdLookup:null,stop:null,replaceLookup:null};
 // Exercise the actual authenticated host and packaged controller. The
 // bridge can lose the response, including before the first progress event.
 async function request({path,method,body}){
  assert.ok(path.startsWith('/api/')&&new URL(path,f.origin).origin===f.origin);
  const input=body&&JSON.parse(body);
  if(path===catalog&&input.request?.operation==='lookupSubmission')lookups.push(input.request.payload);
  const result=await api.fetch(f.origin+path,{headers,method,...(body?{data:body}:{}),maxRedirects:0});
  const status=result.status(),text=await result.text();
  if(path==='/api/auth/v1/user-context'&&status===200)headers['x-lifestream-user-context']=JSON.parse(text).contextRef;
  if(path===catalog&&status===200&&JSON.parse(text).deliveryPin)pins.push(true);
  if(input?.request?.operation==='lookupSubmission'){
   if(mode.reportConnection)await page.evaluate(()=>window.reportToPhone({type:'connection',connection:{
    schemaVersion:'1.0.0',revision:2,state:'connected',reason:'verified'}}));
   if(mode.holdLookup)await mode.holdLookup;
   if(mode.replaceLookup)return {status,body:JSON.stringify(mode.replaceLookup(JSON.parse(text))),encoding:'utf8'};
  }
  return {status,body:text,encoding:'utf8'};
 }
 await page.exposeFunction('account',()=>({hasSession:true,account:{sessionId:session.sessionId,principalId:session.principalId},
  endpoint:f.origin,settings:JSON.stringify({assistantId:f.assistantId})}));
 await page.exposeFunction('requestNative',request);
 await page.exposeFunction('sendNative',async input=>{
  submissions.push(input);
  if(mode.loseRequest)throw Error('Synthetic network failure before admission');
  if(mode.stop){mode.onStart();await mode.stop;throw Error('Transport stopped before admission');}
  const sent=request({path:runtime+'messages',method:'POST',body:JSON.stringify({
   assistantId:input.assistantId,userInput:input.userInput,requestId:input.trace,timeZone:'UTC',
   ...(input.deliveryPin?{conversationId:input.conversationId,deliveryPin:input.deliveryPin}:{}),
   ...(input.retryRevision?{retryRevision:input.retryRevision}:{})
  })});
  if(mode.during){
   mode.finished=sent;
   await mode.during;
   throw Error('Disconnected while the reply was in progress');
  }
  const result=await sent;
  if(result.status!==200)throw Error('Test server did not accept the message');
  assert.match(result.body,/event: interaction.completed/);
  effects.push(input.trace);
  if(mode.reportConnection)await page.evaluate(()=>window.reportToPhone({type:'connection',connection:{
   schemaVersion:'1.0.0',revision:1,state:'disconnected',reason:'network_unavailable'}}));
  if(mode.loseResponse)throw Error('Synthetic lost response');
  return {trace:input.trace,text:'Fixture response: '+input.userInput};
 });
 const controller=fileURLToPath(new URL('../web/controller.js',import.meta.url));
 const entry=join(f.root,'phone-entry.js'),bundle=join(f.root,'phone.js');
 await writeFile(entry,'import {installApp} from '+JSON.stringify(controller)+';\n'+
  'window.finishedChecks=0;window.timelineReads=0;installApp({request:async input=>{const reply=await window.requestNative(input);'+
  'if(input.body&&JSON.parse(input.body)?.request?.operation==="page")window.timelineReads++;'+
  'if(input.body&&JSON.parse(input.body)?.request?.operation==="lookupSubmission")window.finishedChecks++;return reply;},'+
  'restoreConnection:window.account,sendText:window.sendNative,'+
  'addListener:async(_,f)=>{window.reportToPhone=f},snapshot:async()=>({active:false}),stop:async()=>({active:false}),'+
  'pendingPersonalLock:async()=>({state:"none",personalAppConfirmed:true}),cancelText:async()=>{},'+
  'saveSettings:async()=>{},healthSharingIntent:async()=>({state:"ready",revision:0})});');
 await bundleWeb({entryPoints:[entry],outfile:bundle});
 const files=new Map();
 for(const path of ['index.html','app.css','app.js']){
  files.set(path,await readFile(path==='app.js'?bundle:new URL('../web/'+path,import.meta.url)));
 }
 const origin=f.origin+'/test-mobile/';
 await page.route(origin+'**',r=>{
  const file=r.request().url().slice(origin.length);
  if(!files.has(file))return r.fulfill({status:404,body:''});
  return r.fulfill({body:files.get(file),contentType:{'app.js':'text/javascript','index.html':'text/html','app.css':'text/css'}[file]});
 });
 await page.goto(origin+'index.html');
 const input=page.locator('#text-input'),send=page.locator('#send-text');
 const post=async value=>{await input.fill(value);await send.click();};
 await page.locator('#status').filter({hasText:'Connected. Personal session open.'}).waitFor({state:'attached'});
 return {page,post,input,send,lookups,submissions,effects,pins,f,mode};
}

test('a lost mobile response finds the exact recorded reply without another submission',{timeout:60000},async t=>{
 const {page,post,lookups,submissions,effects,pins,f,mode}=await phone(t);
 mode.reportConnection=true;
 await post(question);
 const timeline=page.locator('#transcript');
 await timeline.getByText('Fixture response: '+question,{exact:true}).waitFor();
 assert.ok(pins.length>0);
 assert.equal(submissions[0]?.deliveryPin?.schemaVersion,'1.0.0');
 assert.equal(submissions.length,1);assert.deepEqual(effects,[submissions[0].trace]);
 assert.deepEqual(lookups,[{conversationId:submissions[0].conversationId,requestId:submissions[0].trace}]);
 await page.locator('#status').filter({hasText:'Reply recovered from saved history.'}).waitFor({state:'attached'});
 assert.equal(await timeline.locator('[data-role="user"]').count(),1);
 assert.equal(await timeline.locator('[data-role="assistant"]').count(),1);
 const desktop=await f.open();await f.enter(desktop,f.member);
 await desktop.goto(f.origin+'/daily/?conversation='+submissions[0].conversationId);await f.ready(desktop);
 const saved=desktop.locator('#room-saved-timeline');
 await saved.getByText('Fixture response: '+question,{exact:true}).waitFor();
 assert.equal(await saved.locator('[data-entry-id]').count(),2);
 await desktop.locator('#room-message:enabled').fill('Only on this desktop');
 assert.equal(await page.locator('#text-input').inputValue(),'');
 assert.deepEqual(f.errors,[]);
});
const readReferences=page=>page.evaluate(()=>Object.keys(sessionStorage)
 .filter(key=>key.startsWith('lifestream.pending-turn.v1/')).map(key=>sessionStorage.getItem(key)));

test('an unknown message can be checked after reload without reposting or losing a new draft',{timeout:60000},async t=>{
 const {page,post,lookups,submissions,effects,mode,input,send,f}=await phone(t);
 mode.loseRequest=true;
 await post(question);
 const check=page.getByRole('button',{name:'Check again',exact:true});
 const retry=page.getByRole('button',{name:'Retry original message'});
 await check.waitFor();
 await page.locator('#check-message:enabled').waitFor();
 assert.deepEqual(await readReferences(page),[submissions[0].trace]);
 assert.equal(await retry.count(),0);
 await page.reload();
 await page.locator('#check-message:enabled').waitFor();
 await input.fill('A separate unsent note');
 assert.equal(await send.isDisabled(),true);
 await check.click();await page.locator('#check-message:enabled').waitFor();
 assert.ok(lookups.length>=3);
 assert.ok(lookups.every(x=>x.requestId===submissions[0].trace&&x.conversationId===submissions[0].conversationId));
 assert.equal(submissions.length,1);assert.deepEqual(effects,[]);
 assert.equal(await input.inputValue(),'A separate unsent note');
 assert.equal(await retry.count(),0);
 await page.locator('#new-chat').click();
 assert.equal(await input.inputValue(),'');
 assert.equal(await check.count(),0);
 await input.fill('A new conversation');
 assert.ok(await send.isEnabled());
 assert.equal(submissions.length,1);assert.deepEqual(f.errors,[]);
});

async function checkRecoveryLayout(page){
 for(const [width,height]of [[320,320],[390,364],[320,568],[390,844]]){
  await page.setViewportSize({width,height});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const usable=await page.evaluate(()=>{
   const controls=['new-chat','toggle-conversation-top','check-message','retry-message','text-input'];
   return document.documentElement.scrollWidth<=innerWidth+1&&controls.every(id=>{
    const el=document.getElementById(id),b=el.getBoundingClientRect();
    return b.left>=-1&&b.top>=-1&&b.right<=innerWidth+1&&b.bottom<=innerHeight+1&&
     el.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2));
   });
  });
  assert.ok(usable,'Obscured recovery control at '+width+' × '+height);
 }
}

test('a recorded refusal permits an explicit retry with the same identity and no replacement draft',{timeout:60000},async t=>{
 const {page,post,submissions,effects,mode,input,f}=await phone(t);
 const health=f.app.providers.providers,previous=health.inference;
 const retry=page.getByRole('button',{name:'Retry original message'});
 try{
  health.inference=Object.freeze({...previous,status:'unavailable'});
  await post(question);await retry.waitFor();
  assert.equal(submissions.length,1);
  const original=page.locator('#transcript [data-role="user"]');
  assert.equal(await original.count(),1);
  assert.match(await original.innerText(),/not sent/i);
  assert.match(await original.innerText(),/Return the green notebook/);
  await checkRecoveryLayout(page);
  assert.equal(await input.inputValue(),'');
  // The phone verifies its connection again after a network error.
  // That refresh replaces the timeline before the retry is reviewed.
  const reads=await page.evaluate(()=>{
   const old=window.timelineReads;
   document.dispatchEvent(new Event('lifestream-native-resume'));
   return old;
  });
  await page.waitForFunction(old=>window.timelineReads>old,reads);
  await page.waitForFunction(()=>document.querySelector('#retry-message:enabled'));
  await original.filter({hasText:question}).waitFor({timeout:2600});
  assert.equal(await original.count(),1);
  assert.match(await original.innerText(),/not sent/i);
  // Programmatic clicks do not express a person's decision to retry.
  await retry.evaluate(button=>button.click());
  assert.equal(await retry.isEnabled(),true);
  assert.equal(submissions.length,1);
  await input.fill('Keep this separate');
  assert.equal(await retry.count(),0);
  await input.fill('');
 }finally{health.inference=previous;}
 mode.loseResponse=false;
 await retry.click();
 await page.locator('#transcript').getByText('Fixture response: '+question,{exact:true}).waitFor();
 assert.equal(submissions.length,2);assert.deepEqual(effects,[submissions[0].trace]);
 assert.equal(submissions[1].trace,submissions[0].trace);
 assert.equal(submissions[1].userInput,question);
 assert.equal(submissions[0].retryRevision,undefined);
 assert.ok(submissions[1].retryRevision>0);
 assert.equal(await page.locator('#message-recovery').isVisible(),false);
 assert.deepEqual(await readReferences(page),[]);
 assert.equal(await page.locator('#transcript [data-role="user"]').count(),1);
 assert.deepEqual(f.errors,[]);
});

test('a late phone lookup cannot paint the previous chat after choosing New chat',{timeout:60000},async t=>{
 const {page,post,mode,input,lookups,submissions,f}=await phone(t);
 let finish;
 mode.holdLookup=new Promise(resolve=>{finish=resolve;});
 try{
  await post(question);
  await page.locator('#check-message:disabled').waitFor();
  await page.locator('#new-chat').click();
  await input.fill('Private note for the new chat');
  assert.equal(await page.locator('#message-recovery').isVisible(),false);
 }finally{finish();}
 await page.waitForFunction(()=>window.finishedChecks===1&&document.querySelector('#send-text:enabled'));
 assert.equal(submissions.length,1);assert.equal(lookups.length,1);
 assert.equal(await input.inputValue(),'Private note for the new chat');
 assert.doesNotMatch(await page.locator('#transcript').innerText(),/green notebook/);
 assert.doesNotMatch(await page.locator('#status').textContent(),/recovered/);
 assert.deepEqual(f.errors,[]);
});

test('an older host can show history but cannot claim a missing send was verified',{timeout:60000},async t=>{
 const {page,post,lookups,submissions,f}=await phone(t,{delivery:false});
 await post(question);
 await page.locator('#status').filter({hasText:'Completion of this send is unconfirmed.'}).waitFor({state:'attached'});
 assert.equal(submissions.length,1);assert.equal(submissions[0].deliveryPin,undefined);
 assert.deepEqual(lookups,[]);assert.deepEqual(await readReferences(page),[]);
 assert.equal(await page.locator('#message-recovery').isVisible(),false);
 assert.deepEqual(f.errors,[]);
});

test('Stop during a phone send keeps the outcome checkable and does not resubmit',{timeout:60000},async t=>{
 const {page,post,mode,input,send,lookups,submissions,effects,f}=await phone(t);
 let finish,entered;
 const started=new Promise(resolve=>{entered=resolve;});
 mode.stop=new Promise(resolve=>{finish=resolve;});
 mode.onStart=entered;
 try{
  const call=post(question);
  await started;await call;
  await page.locator('#stop:visible').click();
 }finally{finish();}
 await page.locator('#check-message:enabled').waitFor();
 await input.fill('Another message');
 assert.equal(await send.isDisabled(),true);
 assert.equal(await page.locator('#retry-message').isVisible(),false);
 assert.equal(submissions.length,1);assert.equal(lookups.length,1);assert.equal(effects.length,0);
 assert.deepEqual(f.errors,[]);
});

test('changed request identity cannot settle a lost send and a later lock retires its read',{timeout:60000},async t=>{
 const {page,post,lookups,submissions,mode,f}=await phone(t);
 mode.replaceLookup=response=>({...response,result:{...response.result,requestId:randomUUID()}});
 await post(question);
 await page.locator('#check-message:enabled').waitFor();
 assert.equal(await page.locator('#retry-message').isVisible(),false);
 assert.doesNotMatch(await page.locator('#transcript').innerText(),/green notebook/);
 assert.doesNotMatch(await page.locator('#status').textContent(),/recovered/);
 assert.deepEqual(await readReferences(page),[submissions[0].trace]);
 mode.replaceLookup=null;
 let release;
 mode.holdLookup=new Promise(resolve=>{release=resolve;});
 try{
  await page.locator('#check-message').click();
  await page.locator('#check-message:disabled').waitFor();
  await page.evaluate(()=>window.reportToPhone({type:'personalSession',active:false,authoritative:true}));
  await page.locator('#message-recovery').waitFor({state:'hidden'});
 }finally{release();}
 await page.waitForFunction(()=>window.finishedChecks===2);
 assert.equal(await page.locator('#text-input').isDisabled(),true);
 assert.equal(await page.locator('#transcript').innerText(),'');
 assert.equal(await page.locator('#message-recovery').isVisible(),false);
 assert.equal(submissions.length,1);assert.equal(lookups.length,2);
 assert.deepEqual(f.errors,[]);
});

test('an in-progress phone submission survives reload with storage denied and is checked only on request',{timeout:60000},async t=>{
 const {page,post,mode,input,send,lookups,submissions,f}=await phone(t);
 const blockStorage=()=>{Object.defineProperty(window,'sessionStorage',{configurable:true,get(){throw Error('Storage denied');}});};
 await page.addInitScript(blockStorage);
 await page.evaluate(blockStorage);
 let release,started;
 const wait=new Promise(resolve=>{release=resolve;});
 mode.during=new Promise(resolve=>{started=resolve;});
 const original=f.app.providers.inference;
 let generations=0;
 f.app.providers.inference={...original,async *generate(...args){
  generations++;started();await wait;
  yield* original.generate(...args);
 }};
 try{
  await post(question);
  await page.locator('#message-recovery-note').filter({hasText:'still pending'}).waitFor();
  assert.equal(lookups.length,1);
  await page.reload();
  await page.locator('#message-recovery-note').filter({hasText:'still pending'}).waitFor();
  assert.equal(await page.locator('#retry-message').isVisible(),false);
  await input.fill('Keep this draft on the phone');
  assert.equal(await send.isDisabled(),true);
  assert.equal(submissions.length,1);
 }finally{release();f.app.providers.inference=original;}
 const result=await mode.finished;
 assert.equal(result.status,200);
 assert.match(result.body,/event: interaction.completed/);
 await page.getByRole('button',{name:'Check again',exact:true}).click();
 await page.locator('#transcript').getByText('Fixture response: '+question,{exact:true}).waitFor();
 assert.equal(await input.inputValue(),'Keep this draft on the phone');
 await page.locator('#send-text:enabled').waitFor();
 assert.equal(generations,1);
 assert.equal(submissions.length,1);
 assert.equal(lookups.length,2);
 assert.ok(lookups.every(x=>x.requestId===submissions[0].trace));
 assert.deepEqual(f.errors,[]);
});
