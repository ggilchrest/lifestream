import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {bundleWeb} from '../scripts/build-web.mjs';

async function phone(t){
 const dir=await mkdtemp(join(tmpdir(),'chat-startup-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const entry=join(dir,'entry.js'),controller=fileURLToPath(new URL('../web/controller.js',import.meta.url));
 const contracts=fileURLToPath(new URL('../../daily-web/owners/unified-desktop-contracts.js',import.meta.url));
 await writeFile(entry,`import {installApp} from ${JSON.stringify(controller)};
 import {unifiedDesktopConsumerPins} from ${JSON.stringify(contracts)};
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const principal=id(1),session=id(2),assistant=id(3);
 const chat=n=>({conversationId:id(n),effectiveUserId:principal,assistantId:assistant,
  title:n===9?'New chat':'Saved fixture '+n,lastActivityAt:'2026-12-25T06:12:00Z'});
 let selected=chat(4),seq=1,event,release,releasePage,hold=true,writes=[],inputs=[];
 let bound=true,voice='allowed',resumeVoice,choices='current';
 const modes=[],starts=[],directory=[];
 const ok=x=>({status:200,body:JSON.stringify(x)});
 const endpoint={endpointId:id(5),endpointClass:'personalCompanion',privacyClass:'personal',ownership:'personal',inputModalities:['text','audio'],outputModalities:['text','audio'],configurationRevision:1};
 window.probe={start:()=>release(),page:()=>{hold=false;releasePage?.()},caught:()=>!!releasePage,noChat:()=>{selected=null},withdraw:()=>event({type:'personalSession',active:false,authoritative:true}),writes,inputs};
 Object.assign(window.probe,{modes,starts,directory,choices:v=>{choices=v},voice:v=>{voice=v},resumeVoice:()=>resumeVoice(),
  textOnly:fresh=>{bound=!fresh;hold=false;endpoint.inputModalities=['text'];endpoint.outputModalities=['text'];voice='refuse'}});
 installApp({
 start:async input=>{starts.push(input.request.expectedSessionRevision);return {active:true,phase:'Listening'}},
 restoreConnection:()=>new Promise(resolve=>release=()=>resolve({hasSession:true,endpoint:'https://fixture.invalid',account:{principalId:principal,sessionId:session},settings:JSON.stringify({assistantId:assistant})})),
 pendingPersonalLock:async()=>({state:'none',personalAppConfirmed:true}),snapshot:async()=>({active:false}),addListener:async(_,f)=>{event=f},
 cancelText:async()=>{},stop:async()=>({active:false}),saveSettings:async()=>{},healthSharingIntent:async()=>({state:'ready',revision:0}),
 sendText:async input=>{inputs.push([input.conversationId,input.userInput]);return {trace:input.trace,interactionTraceId:crypto.randomUUID(),text:'Fixture reply'}},
 request:async({path,body})=>{
  if(path.endsWith('/user-context'))return ok({});
  if(path.endsWith('/session-context')){
   if(body){
    const {mode,expectedRevision,endpointClass,bindingKey,audienceScope}=JSON.parse(body);
    modes.push(mode);
    if(expectedRevision!==seq||audienceScope!=='authenticatedSession'||(!bound&&(!bindingKey||endpointClass!=='personalCompanion'))||
       (bound&&(endpointClass||bindingKey)))throw Error('Invalid endpoint change');
    if(mode==='audio'){
     if(voice==='refuse')return {status:409,body:JSON.stringify({code:'session_context_conflict',message:'Audio transport is not configured'})};
     if(voice==='delay')await new Promise(resolve=>resumeVoice=resolve);
     if(voice==='replaced')endpoint.endpointId=id(8);
     if(voice!=='unchanged'){endpoint.inputModalities=['text','audio'];endpoint.outputModalities=['text','audio'];}
    }
    bound=true;endpoint.configurationRevision=++seq;
   }
   return ok({revision:seq,endpoint:bound?endpoint:null,selectedConversation:selected});
  }
  if(path.endsWith('/personal-session'))return ok({enforced:true,personalSessionPolicy:'personalApp',personalSessionState:'authenticated',privateAllowed:true,principalId:principal,authenticatedSessionId:session,leaseId:null,leaseExpiresAt:null,expiresAt:null,revision:seq});
  if(path==='/api/runtime/v1/phone/assistants'){
   directory.push('chat');
   if(choices==='legacy')return {status:404,body:'{}'};
   if(choices==='denied')return {status:403,body:'{}'};
   if(choices==='withdrawn')return ok({assistants:[]});
   return ok({assistants:[{assistantId:assistant,displayName:'Example Assistant'}]});
  }
  if(path==='/api/admin/v1/assistants'){
   directory.push('admin');
   return ok({assistants:[{assistantId:assistant,profiles:[
    {assistantId:assistant,status:'active',displayName:'Live name'},
    {assistantId:assistant,status:'draft',displayName:'Unpublished name'}
   ]}]});
  }
  const pin=unifiedDesktopConsumerPins['conversation-history'];
  if(path.endsWith('/conversations/select')){writes.push('select');selected=chat(9);seq++;return ok({producerPin:pin,conversationId:selected.conversationId,sessionRevision:seq,conversation:selected})}
  if(path.endsWith('/conversations')){const {request:{operation}}=JSON.parse(body);
   if(operation==='list')return {status:503,body:'{}'};
   if(operation==='create'){writes.push('create');return ok({producerPin:pin,result:{status:'completed',conversationId:id(9)}})}
   const old=selected;
   if(hold)await new Promise(resolve=>releasePage=resolve);
   return ok({producerPin:pin,result:{conversationId:old.conversationId,entries:[]}});
  }return ok({});
 }});
 `);
 await bundleWeb({entryPoints:[entry],outfile:join(dir,'app.js')});
 const browser=await chromium.launch({channel:'chrome',headless:true});t.after(()=>browser.close());
 const html=await readFile(new URL('../web/index.html',import.meta.url),'utf8');
 return async()=>{
  const page=await browser.newPage();
  await page.route('https://fixture.invalid/**',r=>r.fulfill({contentType:'text/html',body:html.replace(/<script type="module"[^>]*><\/script>/,'').replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/,'').replace(/<link rel="stylesheet"[^>]*>/,'')}));
  await page.goto('https://fixture.invalid');await page.addScriptTag({path:join(dir,'app.js')});
  return page;
 };
}

test('drafts can be edited before private restore, selected history survives a failed roster and explicit New chat fences a late page',{timeout:90000},async t=>{
 const open=await phone(t);
 for(const mode of ['saved','empty','new-during-restore']){
  const page=await open();
  const input=page.locator('#text-input'),arrow=page.getByRole('button',{name:'Send message'});
  await input.fill('alpha');await input.press('Enter');await input.press('Enter');await input.pressSequentially('beta');
  assert.equal(await input.inputValue(),'alpha\n\nbeta');assert.equal(await arrow.isDisabled(),true);
  await page.evaluate(m=>{if(m==='empty')window.probe.noChat();window.probe.start()},mode);
  if(mode!=='empty')await page.waitForFunction(()=>window.probe.caught());
  if(mode==='new-during-restore')await page.getByRole('button',{name:'New chat',exact:true}).click();
  await page.evaluate(()=>window.probe.page());
  await page.waitForFunction(()=>!document.querySelector('#send-text').disabled);
  assert.equal(await page.locator('#history-list').inputValue(),mode==='saved'?'00000000-0000-4000-8000-000000000004':'');
  assert.deepEqual(await page.evaluate(()=>[window.probe.writes,window.probe.inputs]),[[],[]]);
  await arrow.click();await page.waitForFunction(()=>window.probe.inputs.length===1);
  assert.deepEqual(await page.evaluate(()=>window.probe.inputs),[['00000000-0000-4000-8000-00000000000'+(mode==='saved'?4:9),'alpha\n\nbeta']]);
  assert.deepEqual(await page.evaluate(()=>window.probe.writes),mode==='saved'?[]:['create','select']);
  const label=await page.locator('#history-list option:checked').textContent();
  if(mode==='saved')assert.equal(label,'Saved fixture 4');
  else assert.match(label,/^Saved chat · /,'a saved default title differs from the New chat action');
  await input.fill('Scoped draft');await page.evaluate(()=>window.probe.withdraw());assert.equal(await input.inputValue(),'');
  await page.close();
 }
});

test('phone picker limits the old directory to missing routes and retires a withdrawn selection',{timeout:90000},async t=>{
 const open=await phone(t);
 for(const scenario of ['legacy','denied','withdrawn']){
  const page=await open();
  await page.evaluate(mode=>{
   if(mode!=='withdrawn')window.probe.noChat();
   window.probe.textOnly(false);window.probe.choices(mode);window.probe.start();
  },scenario);
  await page.waitForFunction(()=>window.probe.directory.length>0&&!document.querySelector('#connection button').disabled);
  const paths=await page.evaluate(()=>window.probe.directory);
  const choices=page.locator('#assistant option');
  if(scenario==='legacy'){
   assert.deepEqual(paths,['chat','admin']);
   assert.deepEqual(await choices.allTextContents(),['Choose an Assistant','Live name']);
  }else{
   assert.deepEqual(paths,['chat']);
   assert.deepEqual(await choices.allTextContents(),['Choose an Assistant']);
   assert.equal(await page.locator('#assistant').inputValue(),'');
   await page.locator('#text-input').fill('No recipient');
   assert.ok(await page.locator('#send-text').isDisabled());
  }
  await page.close();
 }
});

test('new and returning phone sessions support text without voice and only negotiate audio on request',{timeout:90000},async t=>{
 const open=await phone(t);
 for(const fresh of [true,false]){
  const page=await open();
  const input=page.locator('#text-input'),send=page.locator('#send-text'),voice=page.locator('#start');
  await page.evaluate(fresh=>{window.probe.textOnly(fresh);window.probe.start()},fresh);
  await page.waitForFunction(()=>/Connected|unavailable|not configured/i.test(document.querySelector('#status').textContent));
  const modes=()=>page.evaluate(()=>window.probe.modes);
  const starts=()=>page.evaluate(()=>window.probe.starts);
  const setup=fresh?['text']:[];
  assert.deepEqual(await modes(),setup);
  await input.fill('Hold this question');
  await page.locator('#send-text:enabled').waitFor();
  await voice.click();
  await page.locator('#status').filter({hasText:/voice is unavailable/i}).waitFor();
  assert.deepEqual(await starts(),[]);
  assert.deepEqual(await modes(),[...setup,'audio']);
  assert.equal(await input.inputValue(),'Hold this question');
  await send.click();
  await page.waitForFunction(()=>window.probe.inputs.length===1);
  await page.locator('#start:enabled').waitFor();
  assert.deepEqual(await modes(),[...setup,'audio']);
  assert.equal(await page.evaluate(()=>window.probe.inputs[0][1]),'Hold this question');
  await page.evaluate(()=>window.probe.voice('allowed'));
  await voice.click();
  await page.waitForFunction(()=>window.probe.starts.length===1);
  assert.deepEqual(await starts(),[fresh?3:2]);
  assert.deepEqual(await modes(),[...setup,'audio','audio']);
  await page.close();
 }
});

test('a stale, unconfirmed or stopped audio change cannot start the phone microphone',{timeout:90000},async t=>{
 const open=await phone(t);
 for(const outcome of ['stop','withdraw','unchanged','replaced']){
  const page=await open();
  await page.evaluate(mode=>{
   window.probe.textOnly(false);window.probe.start();
   window.probe.voice(['stop','withdraw'].includes(mode)?'delay':mode);
  },outcome);
  await page.locator('#start:enabled').click();
  await page.waitForFunction(()=>window.probe.modes.length===1);
  if(outcome==='unchanged'){
   await page.locator('#status').filter({hasText:/voice is unavailable/i}).waitFor();
  }else if(outcome==='replaced'){
   await page.locator('#status').filter({hasText:/connection changed/i}).waitFor();
   assert.ok(await page.locator('#send-text').isDisabled());
  }else{
   if(outcome==='stop')await page.locator('#stop').click();
   else await page.evaluate(()=>window.probe.withdraw());
   await page.evaluate(()=>window.probe.resumeVoice());
   await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  }
  assert.deepEqual(await page.evaluate(()=>window.probe.starts),[]);
  await page.close();
 }
});
