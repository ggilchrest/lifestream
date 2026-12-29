import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,rm,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';

const executablePath=process.env.DESKTOP_ZOOM_TEST_BINARY;
test('400% browser zoom retains the editor and keyboard exit, including composed text',
 {skip:!executablePath||!process.env.PLAYWRIGHT_MODULE,timeout:120000},async t=>{
 const {workspaceBrowser}=await import('../apps/daily-web/test/fixtures/workspace-browser.mjs');
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
 const f=await workspaceBrowser(t);
 const root=await mkdtemp(join(tmpdir(),'daily-browser-zoom-'));
 const helper=join(root,'zoom');
 await mkdir(helper);
 // Browser zoom differs from a CSS transform, device scaling and pinch
 // zoom. Use the browser's tab-level control in this empty testing profile.
 // The extension has no host, history, content or data permissions.
 await writeFile(join(helper,'manifest.json'),JSON.stringify({
  manifest_version:3,name:'Disposable zoom check',version:'1.0',background:{service_worker:'worker.js'}}));
 await writeFile(join(helper,'worker.js'),'chrome.runtime.onInstalled.addListener(()=>{});');
 let context;
 try{
  context=await chromium.launchPersistentContext(join(root,'profile'),{
   executablePath,headless:true,viewport:null,permissions:[],
   args:['--window-size=1280,960','--disable-extensions-except='+helper,'--load-extension='+helper],
   ignoreDefaultArgs:['--disable-extensions']
  });
  const page=context.pages()[0]??await context.newPage();
  const chrome=context.serviceWorkers()[0]??await context.waitForEvent('serviceworker',{timeout:10000});
  await page.route('**/*',r=>r.request().url().startsWith(f.origin+'/')?r.continue():r.abort());
  const errors=[];
  page.on('pageerror',e=>errors.push(e.name));
  await f.enter(page,f.credentials);
  const stats=()=>page.evaluate(()=>({
   width:innerWidth,height:innerHeight,content:document.documentElement.scrollWidth,
   scale:devicePixelRatio,mode:document.querySelector('.daily-shell').dataset.paneMode}));
  const before=await stats();
  const input=page.locator('#room-message');
  const client=await context.newCDPSession(page);
  await input.focus();
  let sent=0;
  page.on('request',request=>{if(request.method()==='POST'&&request.url().includes('/turn'))sent++;});
  await client.send('Input.imeSetComposition',{text:'きょう',selectionStart:3,selectionEnd:3});
  await client.send('Input.insertText',{text:'今日'});
  await page.keyboard.insertText(' · שלום');
  const draft='今日 · שלום';
  assert.equal(await input.inputValue(),draft);
  const factor=await chrome.evaluate(async()=>{
   const tabs=await chrome.tabs.query({active:true});
   if(tabs.length!==1)throw Error('An isolated zoom tab is required.');
   await chrome.tabs.setZoom(tabs[0].id,4);
   return chrome.tabs.getZoom(tabs[0].id);
  });
  assert.ok(Math.abs(factor-4)<1e-10);
  await page.waitForFunction(scale=>devicePixelRatio>scale*3.9&&
   document.querySelector('.daily-shell').dataset.paneMode==='single',before.scale,{timeout:6000});
  const after=await stats();
  t.diagnostic(JSON.stringify({before,after,factor,version:context.browser()?.version()}));
  assert.ok(Math.abs(before.width-4*after.width)<=4);
  assert.equal(after.content,after.width);
  await page.locator('#skip-activity').focus();await page.keyboard.press('Enter');
  await page.locator('#tab-assistant').waitFor();await page.keyboard.press('End');
  assert.equal(await page.locator('#tab-desktop').getAttribute('aria-selected'),'true');
  await page.locator('#back-conversation').focus();await page.keyboard.press('Enter');
  await page.waitForFunction(()=>document.activeElement.id==='room-message');
  assert.equal(await input.inputValue(),draft);
  const visible=await input.evaluate(node=>{
   const rect=node.getBoundingClientRect();
   return rect.width>40&&rect.left>=0&&rect.right<=innerWidth&&rect.top>=0&&rect.bottom<=innerHeight;
  });
  assert.ok(visible,'The text editor must be reachable at 400% zoom.');
  assert.equal(sent,0);assert.deepEqual(errors,[]);
 }finally{
  try{await context?.close();}finally{await rm(root,{force:true,recursive:true});}
 }
});
