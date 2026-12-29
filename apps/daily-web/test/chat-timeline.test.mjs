import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {test} from 'node:test';
import {createLifestreamServer} from '../../server/src/index.ts';
import {isolatedLocalAuthProfile} from '../../server/test/fixtures/local-auth-profile.ts';

test('the latest message shortcut follows the reader and live replies become saved bubbles', {
  skip:!process.env.PLAYWRIGHT_MODULE, timeout:45000
},async t=>{
  const old=process.umask(0o077);
  t.after(()=>process.umask(old));
  const {root:directory,config}=await isolatedLocalAuthProfile(t,'chat-timeline-');
  const root=await realpath(directory);
  config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
  const installerToken=randomUUID();
  const app=createLifestreamServer({
    config,localAuth:{stateDirectory:join(root,'auth'),installerToken},
    historyRetention:{mode:'localUserConsent',retention:'untilDeletion',journalInitialization:'initializeEmpty'},
    historyStateRoot:root,audiencePrivacy:{sourceIds:[]},sessionEnvironmentId:randomUUID()
  });
  await app.start();
  let browser;
  t.after(async()=>{await browser?.close();await app.shutdown();});
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
  browser=await chromium.launch({channel:'chrome',headless:true});
  const base='http://127.0.0.1:'+app.address().port;
  const page=await browser.newPage({viewport:{width:1388,height:880}});
  page.setDefaultTimeout(7500);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/control/security.html');
  await page.waitForFunction(()=>window.lifestreamAuth.mode==='local-password');
  const post=(path,body)=>page.evaluate(({path,body})=>window.lifestreamAuth.request(path,body,true),{path,body});
  await post('/api/auth/v1/setup',{username:'test-owner',password:randomUUID(),installerToken});
  await page.reload();
  await page.waitForFunction(()=>!!window.lifestreamAuth.session);
  const {assistantId,profile}=await post('/api/admin/v1/assistants',{displayName:'Aspen'});
  await post('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:profile.profileId,expectedActiveRevision:null});

  await page.goto(base+'/daily/');
  const pane=page.locator('.daily-dialogue .room-scroll-body');
  const jump=page.getByRole('button',{name:'Jump to latest message',includeHidden:true});
  const saved=page.locator('#room-saved-timeline');
  const local=page.locator('#room-turns');
  const send=async(text,where=saved)=>{
    await page.locator('#room-message:enabled').fill(text);
    await page.locator('#room-send:enabled').click();
    await where.getByText('Fixture response: '+text,{exact:true}).waitFor();
    await page.locator('#room-send:enabled').waitFor();
  };
  const atBottom=()=>page.waitForFunction(()=>{
    const p=document.querySelector('.daily-dialogue .room-scroll-body');
    return p.scrollHeight-p.clientHeight-p.scrollTop<=4;
  });
  const scroll=async position=>pane.evaluate(async(p,value)=>{
    p.scrollTop=value==='bottom'?p.scrollHeight:value==='partial'?p.scrollTop-50:0;
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  },position);

  await send('Hello');
  assert.equal(await jump.count(),1);
  assert.equal(await jump.isVisible(),false);
  for(let i=1;i<=4;i++){
    await send('Reply '+i+'. '+'This is a synthetic conversation. '.repeat(6).trim());
    await atBottom();
    assert.equal(await jump.isVisible(),false);
  }
  assert.equal(await local.locator('li:not([hidden])').count(),0);
  assert.doesNotMatch(await pane.innerText(),/Some message text is saved|Reply complete|Latest messages/);
  // Choose an older entry part-way down the pane so wrapping before it
  // matters. A pixel scrollTop alone cannot keep it in place after resize.
  await pane.evaluate(node=>node.style.overflowAnchor='none'); // Engines without native scroll anchoring.
  const focal=saved.locator('[data-entry-id]').nth(4);
  const delta=()=>focal.evaluate(node=>node.getBoundingClientRect().top-node.closest('.room-scroll-body').getBoundingClientRect().top);
  const frame=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  await focal.evaluate(node=>node.scrollIntoView({block:'start'}));
  await frame();
  const offset=await delta();
  await jump.waitFor();
  const draft=page.locator('#room-message');
  await draft.fill('Preserve this selection');
  await draft.evaluate(input=>input.setSelectionRange(9,13));
  await page.locator('#activity-resize').press('End');
  await frame();
  assert.ok(Math.abs(await delta()-offset)<2,'anchor after changing preview size: '+await delta());
  await page.locator('#open-settings').click();
  await page.keyboard.press('Escape');
  await frame();
  assert.ok(Math.abs(await delta()-offset)<2,'anchor after returning from settings');
  assert.deepEqual(await draft.evaluate(input=>[input.value,input.selectionStart,input.selectionEnd]),['Preserve this selection',9,13]);
  await draft.fill('');
  await scroll('bottom');
  await scroll('partial');
  assert.equal(await jump.isVisible(),false);
  await scroll('top');
  await jump.waitFor();
  const rect=await jump.boundingBox(),scrollRect=await pane.boundingBox(),composer=await page.locator('.daily-dialogue .composer-area').boundingBox();
  assert(Math.abs(rect.x+rect.width/2-scrollRect.x-scrollRect.width/2)<3);
  assert(rect.y+rect.height<composer.y&&composer.y-rect.y<80);
  await scroll('bottom');
  await jump.waitFor({state:'hidden'});

  await scroll('top');
  await jump.waitFor();
  const text='One more reply';
  await send(text,local);
  const reply=local.locator('li.assistant:not([hidden])');
  assert.doesNotMatch(await reply.innerText(),/Reply complete/);
  const metadata=await reply.evaluate(node=>{
    const bubble=node.querySelector('.room-message-bubble');
    return {
      heading:getComputedStyle(bubble.querySelector(':scope > strong')).fontSize,
      separateTime:node.querySelector(':scope > time').getBoundingClientRect().top>=bubble.getBoundingClientRect().bottom,
    };
  });
  assert.equal(metadata.heading,await saved.locator('.room-message-bubble > strong').last().evaluate(node=>getComputedStyle(node).fontSize));
  assert.equal(metadata.separateTime,true);
  await jump.click();
  await saved.getByText('Fixture response: '+text,{exact:true}).waitFor();
  await atBottom();
  assert.equal(await jump.isVisible(),false);
  assert.equal(await local.locator('li:not([hidden])').count(),0);
  assert.deepEqual(errors,[]);
});
