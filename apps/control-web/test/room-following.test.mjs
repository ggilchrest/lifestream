import {test} from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {rooms} from '../../server/test/fixtures/room-sessions.ts';

test('Daily and Control explicitly approve one room move, withdraw it, and protect both screens',
 {skip:!process.env.PLAYWRIGHT_MODULE,timeout:70000},async t=>{
 // Real browser rendering and control heartbeat need an observable dwell window.
 // Keep short-gap and clock boundary cases deterministic in room-policy.test.ts.
 const f=await rooms(t,true,{pollMs:300,dwellMs:1400,hysteresisMs:500,cooldownMs:1500,maxAgeMs:8000,minimumConfidence:0.8}),errors=[];
 const directory=process.env.ROOM_GUIDE;
 const capture=async(page,id,selector='[data-room-panel]')=>{
  if(!directory)return;
  await page.locator(selector).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await page.screenshot({path:join(directory,'room-following-'+id+'.png'),animations:'disabled'});
 };
 const link=await f.source.request('/api/admin/v1/assistants/'+f.assistantId+'/relationships',{});
 assert.equal(link.status,201);
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
 const browser=await chromium.launch({channel:'chrome',headless:true});t.after(()=>browser.close());
 async function open(client,daily){
  const context=await browser.newContext({viewport:directory?{width:1440,height:900}:daily?{width:390,height:844}:{width:1280,height:960}});
  const [name,value]=client.cookie.split('=');
  await context.addCookies([{name,value,url:f.base,httpOnly:true,sameSite:'Strict'}]);
  const page=await context.newPage();
  page.setDefaultTimeout(9000);
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(f.base+(daily?'/daily/':'/control/#session'));
  await page.waitForFunction(()=>!!window.lifestreamAuth?.session&&document.documentElement.dataset.audienceProtected==='false');
  if(daily){
   await page.waitForFunction(()=>window.lifestreamUserContext?.readScopeState()?.phase==='ready');
   await page.locator('#room-message:enabled').fill('Continue our conversation in the next room.');
   await page.locator('#room-send').click();
   await page.locator('#room-message:enabled').waitFor();
   if(!directory)await page.locator('#open-nav').click();
   await page.locator('#open-settings').click();
   const dialog=page.locator('#native-settings-dialog');
   await dialog.locator('#session-mode:enabled').waitFor();
   await dialog.locator('#settings-advanced summary').first().click();
   await dialog.getByRole('searchbox',{name:'Search settings descriptions'}).fill('Continue on another device');
   await dialog.locator('button[data-settings-destination=session]').first().click();
  }else{
   await page.locator('[data-destination=session]').click();
   await page.locator('#assistant-list button').filter({hasText:'Synthetic room Assistant'}).click();
  }
  await page.locator('[data-handoff-refresh]').click();
  await page.locator('[data-room-refresh]').waitFor({timeout:3500});
  return page;
 }
 const target=await open(f.target,false),source=await open(f.source,true);
 const panel=page=>page.locator('[data-room-panel]');
 const button=(page,name)=>panel(page).getByRole('button',{name,exact:true});
 await capture(target,'01-off');
 await button(target,'Receive one automatic move').click();
 await panel(target).getByText(/Waiting for a reviewed move/).waitFor();
 await capture(target,'02-receive');
 const review=async()=>{
  await button(source,'Refresh rooms').click();
  const selector=panel(source).getByLabel('Receiving room');
  await selector.selectOption({label:'Hallway'});
  await capture(source,'03-select');
  await button(source,'Review automatic move').press('Enter');
  await panel(source).getByText(/The source conversation will end/).waitFor();
  assert.equal(f.state.reads,0);
  assert.doesNotMatch(await panel(source).textContent(),/Move 0 recent/);
  await panel(source).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  assert.ok(await source.locator('#workspace-dialog').evaluate(node=>
    node.querySelector('.dialog-header').getBoundingClientRect().top<=node.getBoundingClientRect().top+2),
    'scrolling conversation details must not leak above the sticky dialog title');
  assert.equal(await panel(source).evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);
 };
 await review();
 await capture(source,'04-review');
 await button(source,'Stop following').press('Enter');
 await panel(source).getByText(/Following is off/).waitFor();
 await review();
 f.select('shop');
 await button(source,'Allow one automatic move').press('Enter');
 await panel(source).getByText(/Current room confirmed/).waitFor();
 assert.ok(f.state.reads>=3);
 await capture(source,'05-wait');
 f.select('hall');
 try{await f.wait(()=>f.records().length===1);}catch(error){
  t.diagnostic(JSON.stringify({reads:f.state.reads,requeries:f.state.fresh,reservations:f.state.opened,
   ownerStage:(await f.source.follow()).status,privateErrors:errors.length}));
  throw error;
 }
 await target.locator('[data-handoff-refresh]').click();
 await target.locator('[data-handoff-status]').filter({hasText:/Conversation received/}).waitFor();
 await capture(target,'06-receipt','[data-handoff-status]');
 assert.equal(f.state.fresh,1);
 await button(target,'Receive one automatic move').waitFor({state:'hidden'});
 await f.target.request('/api/runtime/v1/audience',{mode:'shared'});
 await target.waitForFunction(()=>!document.querySelector('[data-room-panel]')?.textContent.includes('Hallway'));
 assert.deepEqual(errors,[]);
});
