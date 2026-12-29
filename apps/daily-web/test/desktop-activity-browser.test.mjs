import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceBrowser} from './fixtures/workspace-browser.mjs';

const opt={skip:!process.env.PLAYWRIGHT_MODULE,timeout:90000};
test('native activity tabs keep one renderer, preserve drafts and have a distinct expanded fallback if fullscreen is denied',opt,async t=>{
 const f=await workspaceBrowser(t),{page}=f;
 const calls=[];
 page.on('request',r=>{if(r.method()==='POST'&&/desktop-|messages$/.test(r.url()))calls.push(new URL(r.url()).pathname);});
 await f.enter();
 const draft=page.locator('#room-message'),full=page.locator('#fullscreen-activity');
 await draft.fill('An unfinished thought');
 const pane=await page.locator('#activity').boundingBox();
 const renderer=await page.locator('#native-daily-display').elementHandle();
 await page.locator('#tab-browser').click();
 await page.getByText('Choose a conversation',{exact:true}).waitFor();
 assert.ok(await page.locator('#native-daily-display').isHidden());
 assert.ok(await page.locator('#assistant-tools').isHidden());
 assert.ok(await page.locator('#appearance-settings').isHidden());
 assert.equal(await page.locator('iframe').count(),0);
 await page.evaluate(()=>Object.defineProperty(document.querySelector('#activity'),'requestFullscreen',
  {configurable:true,value:()=>Promise.reject(new DOMException('test','NotAllowedError'))}));
 await full.click();
 await page.getByText('Fullscreen is unavailable here. Activity is expanded.').waitFor();
 assert.equal(await full.getAttribute('aria-pressed'),'false');
 assert.ok((await page.locator('#activity').boundingBox()).width>pane.width);
 assert.equal(await page.locator('#expand-activity').getAttribute('aria-pressed'),'true');
 await page.locator('#expand-activity').click();
 assert.equal((await page.locator('#activity').boundingBox()).width,pane.width);
 for(const width of [1440,1280,1024,768,390,320]){
  await page.setViewportSize({width,height:width<600?844:900});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  if(!await page.locator('#activity').isVisible())await page.locator('#show-activity').click();
  await page.locator('#tab-desktop').click();await page.locator('#workspace-state:visible').waitFor();
  const metrics=await page.evaluate(()=>({max:document.documentElement.scrollWidth,screen:innerWidth,
   activity:document.querySelector('#activity').getBoundingClientRect().width,
   controls:['#tab-desktop','#fullscreen-activity','#workspace-recheck'].map(id=>{
    const {left,right}=document.querySelector(id).getBoundingClientRect();return left>=0&&right<=innerWidth+1;
   })}));
  assert.equal(metrics.max,metrics.screen);assert.ok(metrics.controls.every(Boolean),JSON.stringify(metrics));
  if(width===320)await f.capture('activity-small');
  await page.locator('#tab-assistant').click();
  assert.ok(await renderer.evaluate(el=>el===document.querySelector('#native-daily-display')));
  assert.equal(await page.locator('#native-daily-display').count(),1);
  if(await page.locator('#back-conversation').isVisible())await page.locator('#back-conversation').click();
 }
 assert.equal(await draft.inputValue(),'An unfinished thought');
 assert.deepEqual(calls,[]);assert.deepEqual(f.errors,[]);
});

test('real fullscreen keeps both account labels and a keyboard route back, then restores the original geometry and focus',opt,async t=>{
 const f=await workspaceBrowser(t),{page}=f;
 await f.enter();
 await page.locator('#open-account').click();
 const users=page.locator('#workspace-accounts');
 await users.getByText('Switch user',{exact:true}).click();
 await users.getByRole('button',{name:'Search users'}).click();
 await users.getByRole('button',{name:'Work privately as '+f.member.username,exact:true}).click();
 await page.waitForFunction(()=>window.lifestreamUserContext.read()?.impersonating&&document.documentElement.dataset.audienceProtected==='false');
 const full=page.locator('#fullscreen-activity:enabled'),before=await page.locator('#activity').boundingBox();
 await page.locator('#tab-browser').click();
 await full.click();
 await page.waitForFunction(()=>document.fullscreenElement===document.querySelector('#activity'));
 const bar=page.locator('#fullscreen-identity');
 assert.match(await bar.innerText(),/fixture-owner.*Acting as fixture-member/);
 await bar.getByRole('button',{name:'Return to my account'}).waitFor();
 await f.capture('activity-fullscreen');
 await full.focus();await page.keyboard.press('Enter');
 await page.waitForFunction(()=>!document.fullscreenElement&&document.activeElement.id==='fullscreen-activity');
 assert.equal((await page.locator('#activity').boundingBox()).width,before.width);
 await full.click();await page.locator('#fullscreen-return:visible').click();
 await page.waitForFunction(()=>!document.fullscreenElement&&window.lifestreamUserContext.read()?.impersonating===false);
 assert.ok(await page.locator('#acting-context').isHidden());
 assert.equal(await page.locator('iframe').count(),0);
 assert.deepEqual(f.errors,[]);
});
