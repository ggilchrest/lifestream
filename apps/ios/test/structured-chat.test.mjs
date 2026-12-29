import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {bundleWeb} from '../scripts/build-web.mjs';
import {listSurface} from '../../server/src/runtime/list-surface.ts';
import {unifiedDesktopConsumerPins} from '../../daily-web/owners/unified-desktop-contracts.js';

test('the bundled phone keeps an unrelated draft through an interrupted card action and one scope-bound refresh',
  {timeout:60000},async t=>{
  const bundle=await bundleWeb({entryPoints:[fileURLToPath(new URL('../web/controller.js',import.meta.url))],write:false});
  const browser=await chromium.launch({channel:'chrome',headless:true});t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:320,height:640}});
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  page.setDefaultTimeout(10000);
  const html=await readFile(new URL('../web/index.html',import.meta.url),'utf8');
  const css=await readFile(new URL('../web/app.css',import.meta.url),'utf8');
  await page.route('**/*',r=>{
    const url=new URL(r.request().url());
    if(url.origin!=='https://fixture.invalid') return r.abort();
    if(url.pathname==='/controller.js')return r.fulfill({contentType:'text/javascript',body:bundle.outputFiles[0].text});
    if(url.pathname.endsWith('.css')) return r.fulfill({contentType:'text/css',body:css});
    if(url.pathname!=='/')return r.abort();
    return r.fulfill({contentType:'text/html',body:html.replace(/<script type="module"[^>]*><\/script>/,'')});
  });
  await page.goto('https://fixture.invalid/');
  const item={id:randomUUID(),title:'A narrow card for a saved task',revision:1,done:0,due_at:null};
  const first=listSurface('Supplies',[item]),second=listSurface('Supplies',[{...item,revision:2,done:1}]);
  await page.evaluate(async({first,second,pin})=>{
    const {installApp}=await import('/controller.js');
    const principal=crypto.randomUUID(),session=crypto.randomUUID(),assistant=crypto.randomUUID();
    const selected={conversationId:crypto.randomUUID(),assistantId:assistant,effectiveUserId:principal,title:'Saved conversation'};
    const endpoint={endpointId:crypto.randomUUID(),endpointClass:'personalCompanion',privacyClass:'personal',
      ownership:'personal',inputModalities:['audio'],configurationRevision:1};
    const ok=value=>({status:200,body:JSON.stringify(value)});
    const gate=Promise.withResolvers();
    window.release=gate.resolve;
    window.requests=[];
    installApp({
      restoreConnection:async()=>({hasSession:true,endpoint:'https://fixture.invalid',
        account:{principalId:principal,sessionId:session},settings:JSON.stringify({assistantId:assistant})}),
      pendingPersonalLock:async()=>({state:'none',personalAppConfirmed:true}),snapshot:async()=>({active:false}),
      addListener:async(_,fn)=>{window.updateSession=fn;},cancelText:async()=>{},stop:async()=>({active:false}),
      saveSettings:async()=>{},healthSharingIntent:async()=>({state:'ready',revision:0}),
      sendText:async input=>{
        window.requests.push(input);
        const common={trace:input.trace,interactionTraceId:crypto.randomUUID(),text:'Supplies'};
        if(!input.listSurfaceId)return {...common,surface:first};
        if(input.refreshListSurface)return {...common,surface:second,originalOperation:'saved'};
        await gate.promise;
        throw Error('Reply interrupted');
      },
      request:async({path,body})=>{
        if(path.endsWith('/session-context'))return ok({revision:1,endpoint,selectedConversation:selected});
        if(path.endsWith('/personal-session'))return ok({enforced:true,personalSessionPolicy:'personalApp',
          personalSessionState:'authenticated',privateAllowed:true,principalId:principal,authenticatedSessionId:session,
          leaseId:null,leaseExpiresAt:null,expiresAt:null,revision:1});
        if(path==='/api/runtime/v1/phone/assistants')return ok({assistants:[{assistantId:assistant,displayName:'Example Assistant'}]});
        if(path.endsWith('/conversations')){
          if(JSON.parse(body).request.operation==='list')return ok({producerPin:pin,result:{conversations:[selected]}});
          return ok({producerPin:pin,result:{conversationId:selected.conversationId,entries:[]}});
        }
        return ok({});
      }
    });
  },{first,second,pin:unifiedDesktopConsumerPins['conversation-history']});
  const input=page.locator('#text-input'),draft='Leave this draft in place';
  await input.fill('Show my supplies list');
  await page.locator('#send-text:enabled').click();
  const controls=page.locator('.list-surface').getByRole('button',{name:'Done',exact:true});
  const done=controls.first();
  await done.waitFor();
  await input.fill('Show it again');
  await page.locator('#send-text:enabled').click();
  await controls.nth(1).waitFor();
  await input.fill(draft);
  await done.focus();await page.keyboard.press('Enter');
  await page.waitForFunction(()=>window.requests.length===3);
  const pending=await page.locator('#transcript').innerText();
  assert.match(pending,/Mark this item done/);
  assert.ok(!pending.includes(item.id));
  assert.equal(await done.isDisabled(),true);
  await done.evaluate(button=>button.click());
  assert.equal(await input.inputValue(),draft);
  await page.evaluate(()=>window.release());
  const reopen=page.locator('.list-surface').getByRole('button',{name:'Reopen',exact:true});
  await reopen.waitFor();
  assert.equal(await input.inputValue(),draft);
  const requests=await page.evaluate(()=>window.requests);
  assert.equal(await controls.count(),0,'obsolete Done must disappear from all copies of the item');
  assert.equal(requests.length,4);
  assert.equal(requests[2].listSurfaceId,first[1].beginRendering.surfaceId);
  assert.equal(requests[2].userInput,'done '+item.id);
  assert.equal(requests[2].itemRevision,1);
  assert.deepEqual(requests[3],{...requests[2],refreshListSurface:true});
  assert.ok(requests.every(request=>!JSON.stringify(request).includes(draft)));
  assert.ok(await reopen.evaluate(el=>el.getBoundingClientRect().right<=innerWidth));
  await page.evaluate(()=>window.updateSession({type:'personalSession',active:false,authoritative:true}));
  await reopen.waitFor({state:'detached'});
  assert.equal(await input.inputValue(),'');
  assert.deepEqual(errors,[]);
});
