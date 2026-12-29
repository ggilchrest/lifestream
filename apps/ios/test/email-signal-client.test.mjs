import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import test from 'node:test';
import {bundleWeb} from '../scripts/build-web.mjs';
import {unifiedDesktopConsumerPins} from '../../daily-web/owners/unified-desktop-contracts.js';

test('phone controller reads private email without retiring voice and drops a late claim and original',
  {skip: !process.env.PLAYWRIGHT_MODULE, timeout: 45000}, async t => {
    const html = (await readFile(new URL('../web/index.html', import.meta.url), 'utf8'))
      .replace(/<script[^>]+src="[^"]*app\.js"[^>]*><\/script>/, '');
    const bundle = await bundleWeb({entryPoints: [fileURLToPath(new URL('../web/controller.js', import.meta.url))], write: false});
    const css = await readFile(new URL('../web/app.css', import.meta.url));
    const server = createServer((req, res) => {
      const asset = {'/': ['text/html', html], '/controller.js': ['text/javascript', bundle.outputFiles[0].contents], '/app.css': ['text/css', css]}[req.url];
      res.writeHead(asset ? 200 : 404, {'content-type': asset?.[0] ?? 'text/plain'});
      res.end(asset?.[1]);
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => server.close());
    const {chromium} = await import(process.env.PLAYWRIGHT_MODULE);
    const browser = await chromium.launch({headless: true,...(process.env.PLAYWRIGHT_CHANNEL?{channel:process.env.PLAYWRIGHT_CHANNEL}:{})});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 390, height: 844}, colorScheme: 'dark'});
    const principalId = randomUUID(), assistantId = randomUUID(), secondAssistantId = randomUUID(), conversationId = randomUUID();
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.evaluate(async ({principalId,assistantId,secondAssistantId,conversationId,pin}) => {
      const {installApp} = await import('/controller.js');
      const account = {sessionId: 'synthetic-phone-session', principalId};
      const selectedConversation = {assistantId,conversationId,effectiveUserId:principalId,title:'Synthetic chat'};
      const endpoint = {endpointId:'synthetic-endpoint',endpointClass:'personalCompanion',privacyClass:'personal',ownership:'personal',inputModalities:['audio']};
      const signal = {id:'s1',accountId:'a1',accountLabel:'HostGator · Personal',sender:'Northfield Workshop dispatch-and-delivery-coordination@example.test',
        subject:'Delivery window confirmation for the Northfield installation and site-access team',why:'Confirm by 4 PM to keep tomorrow’s delivery slot.',
        receivedAt:'2026-12-20T14:36:00Z',deadline:'2026-12-20T22:00:00Z',classification:'urgent',alert:true};
      const calls = [];
      let notify, releaseAck, releaseOriginal, originals = 0;
      const response = payload => ({status:200,body:JSON.stringify(payload)});
      const native = {
        addListener(_, listener){notify=listener;return Promise.resolve({remove:async()=>{}});},
        restoreConnection:async()=>({hasSession:true,account}),
        pendingPersonalLock:async()=>({state:'none',personalAppConfirmed:true}),
        snapshot:async()=>({}),
        saveSettings:async()=>({}),
        stop:async()=>{calls.push('stop');},
        stopAudioProbe:async()=>{calls.push('stopAudioProbe');},
        request:async ({path,method,body})=>{
          if(path.startsWith('/api/runtime/v1/email/')){
            calls.push({path,method,body:body&&JSON.parse(body)});
            if(path.endsWith('/signals')){
              return response({signals:[signal]});
            }
            if(path.endsWith('/acknowledge')){await new Promise(resolve=>{releaseAck=resolve;});return response({alert:true});}
            if(path.endsWith('/original')){
              if(++originals>1)await new Promise(resolve=>{releaseOriginal=resolve;});
              return response({...signal,text:'Synthetic original'});
            }
          }
          if(path.endsWith('/audience/personal-session'))return response({personalSessionPolicy:'personalApp',personalSessionState:'authenticated',privateAllowed:true,
            enforced:true,principalId,authenticatedSessionId:account.sessionId,revision:1,expiresAt:null,leaseId:null,leaseExpiresAt:null});
          if(path.endsWith('/session-context'))return response({revision:1,endpoint,selectedConversation});
          if(path.endsWith('/conversations'))return response({producerPin:pin,result:{conversationId,entries:[],nextCursor:null}});
          if(path==='/api/runtime/v1/phone/assistants')return response({assistants:[{assistantId,displayName:'Example Assistant'},{assistantId:secondAssistantId,displayName:'Other Assistant'}]});
          return response({});
        },
      };
      window.phoneEmailFixture = {
        calls, voice:()=>notify({type:'state',state:{active:true,phase:'Listening'}}),
        retire:()=>notify({type:'personalSession',active:false}),
        release:()=>{releaseAck?.();releaseOriginal?.();},
      };
      installApp(native);
    }, {principalId,assistantId,secondAssistantId,conversationId,pin:unifiedDesktopConsumerPins['conversation-history']});
    const surface = page.locator('#phone-email-signals');
    await surface.getByRole('heading',{name:/Delivery window confirmation/}).waitFor();
    await page.evaluate(()=>window.phoneEmailFixture.voice());
    const evidence = process.env.LIFESTREAM_UI_EVIDENCE_DIR;
    const capture = async name => {
      if (!evidence) return;
      const options = {path:join(evidence,name),animations:'disabled',timeout:10000};
      try {await page.screenshot(options);}
      catch(error){if(!String(error).includes('Page.captureScreenshot'))throw error;await page.screenshot(options);}
    };
    await surface.scrollIntoViewIfNeeded();
    await capture('email-phone-signal-dark.png');
    await page.emulateMedia({colorScheme:'light'});
    await capture('email-phone-signal-light.png');
    const originalButton=surface.getByRole('button',{name:'Show original'});
    const [primary, important, notImportant]=await Promise.all([originalButton,
      surface.getByRole('button',{name:'Important',exact:true}),surface.getByRole('button',{name:'Not important',exact:true})].map(button=>button.boundingBox()));
    assert.ok(primary.y<important.y && Math.abs(important.y-notImportant.y)<2);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await originalButton.focus();
    await page.keyboard.press('Enter');
    const original = page.getByRole('dialog',{name:'Original email'});
    await original.getByText('Synthetic original').waitFor();
    assert.ok(await original.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await capture('email-phone-original-light.png');
    await page.emulateMedia({colorScheme:'dark'});
    await capture('email-phone-original-dark.png');
    await page.keyboard.press('Escape');
    assert.equal(await originalButton.evaluate(el=>el===document.activeElement),true);
    await surface.getByRole('button',{name:'Show original'}).click();
    await page.waitForFunction(()=>window.phoneEmailFixture.calls.filter(call=>call.path?.endsWith('/original')).length===2);
    assert.equal(await original.getByRole('status').count(),1);
    const calls = await page.evaluate(()=>window.phoneEmailFixture.calls);
    assert.deepEqual(calls,[
      {path:'/api/runtime/v1/email/signals',method:'GET',body:undefined},
      {path:'/api/runtime/v1/email/acknowledge',method:'POST',body:{accountId:'a1',signalId:'s1'}},
      {path:'/api/runtime/v1/email/original',method:'POST',body:{accountId:'a1',signalId:'s1'}},
      {path:'/api/runtime/v1/email/original',method:'POST',body:{accountId:'a1',signalId:'s1'}},
    ]);
    await page.evaluate(next=>{
      const selector=document.querySelector('#assistant');
      selector.value=next;
      selector.dispatchEvent(new Event('change'));
    },secondAssistantId);
    await surface.waitFor({state:'hidden'});
    assert.equal(await page.getByText(/Northfield Workshop/).count(),0);
    await page.evaluate(()=>{window.phoneEmailFixture.retire();window.phoneEmailFixture.release();});
    await surface.waitFor({state:'hidden'});
    assert.equal(await page.getByRole('dialog',{name:'Original email'}).count(),0);
    assert.equal(await page.getByText('Synthetic original').count(),0);
    assert.equal(await page.getByText('Urgent email signal available in this private session.').count(),0);
    assert.equal((await page.evaluate(()=>window.phoneEmailFixture.calls)).length,4);
  });
