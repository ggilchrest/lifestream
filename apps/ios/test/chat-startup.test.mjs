import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {bundleWeb} from '../scripts/build-web.mjs';

test('drafts can be edited before private restore, selected history survives a failed roster and explicit New chat fences a late page',{timeout:90000},async t=>{
 const dir=await mkdtemp(join(tmpdir(),'chat-startup-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const entry=join(dir,'entry.js'),controller=fileURLToPath(new URL('../web/controller.js',import.meta.url));
 const contracts=fileURLToPath(new URL('../../daily-web/owners/unified-desktop-contracts.js',import.meta.url));
 await writeFile(entry,`import {installApp} from ${JSON.stringify(controller)};
 import {unifiedDesktopConsumerPins} from ${JSON.stringify(contracts)};
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const principal=id(1),session=id(2),assistant=id(3);
 const chat=n=>({conversationId:id(n),effectiveUserId:principal,assistantId:assistant,title:'Saved fixture '+n});
 let selected=chat(4),seq=1,event,release,releasePage,hold=true,writes=[],inputs=[];
 const ok=x=>({status:200,body:JSON.stringify(x)});
 const endpoint={endpointId:id(5),endpointClass:'personalCompanion',privacyClass:'personal',ownership:'personal',inputModalities:['audio'],configurationRevision:1};
 window.probe={start:()=>release(),page:()=>{hold=false;releasePage?.()},caught:()=>!!releasePage,noChat:()=>{selected=null},withdraw:()=>event({type:'personalSession',active:false,authoritative:true}),writes,inputs};
 installApp({
 restoreConnection:()=>new Promise(resolve=>release=()=>resolve({hasSession:true,endpoint:'https://fixture.invalid',account:{principalId:principal,sessionId:session},settings:JSON.stringify({assistantId:assistant})})),
 pendingPersonalLock:async()=>({state:'none',personalAppConfirmed:true}),snapshot:async()=>({active:false}),addListener:async(_,f)=>{event=f},
 cancelText:async()=>{},stop:async()=>({active:false}),saveSettings:async()=>{},healthSharingIntent:async()=>({state:'ready',revision:0}),
 sendText:async input=>{inputs.push([input.conversationId,input.userInput]);return {trace:input.trace,interactionTraceId:crypto.randomUUID(),text:'Fixture reply'}},
 request:async({path,body})=>{
  if(path.endsWith('/user-context'))return ok({});
  if(path.endsWith('/session-context'))return ok({revision:seq,endpoint,selectedConversation:selected});
  if(path.endsWith('/personal-session'))return ok({enforced:true,personalSessionPolicy:'personalApp',personalSessionState:'authenticated',privateAllowed:true,principalId:principal,authenticatedSessionId:session,leaseId:null,leaseExpiresAt:null,expiresAt:null,revision:seq});
  if(path.endsWith('/assistants'))return ok({assistants:[{assistantId:assistant}]});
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
 for(const mode of ['saved','empty','new-during-restore']){
  const page=await browser.newPage();
  await page.route('https://fixture.invalid/**',r=>r.fulfill({contentType:'text/html',body:html.replace(/<script type="module"[^>]*><\/script>/,'').replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/,'').replace(/<link rel="stylesheet"[^>]*>/,'')}));
  await page.goto('https://fixture.invalid');await page.addScriptTag({path:join(dir,'app.js')});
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
  await input.fill('Scoped draft');await page.evaluate(()=>window.probe.withdraw());assert.equal(await input.inputValue(),'');
  await page.close();
 }
});
