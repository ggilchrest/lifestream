import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceBrowser, clickActivityFullscreen} from './fixtures/workspace-browser.mjs';

const opt={skip:!process.env.PLAYWRIGHT_MODULE,timeout:90000};
test('viewer setup waits for a private account check and cannot adopt a different conversation',opt,async t=>{
 const {message,preparePrivateViewer}=await import('./fixtures/private-viewer.mjs');
 const f=await workspaceBrowser(t,{server:{conversationDeliverySchemaPlan:'conversation-delivery/1'}}),{page}=f;
 await f.enter();
 await message(page,'A waiting viewer');
 await page.locator('#room-message:enabled').waitFor();
 const original=await page.evaluate(()=>({
  context:window.lifestreamUserContext.read().context,
  conversationId:window.lifestreamShell.history.readSelection().conversationId
 }));
 let release;
 const hold=new Promise(resolve=>{release=resolve;});
 const path=f.origin+'/api/auth/v1/user-context';
 await page.route(path,async route=>{await hold;await route.continue();},{times:1});
 const asked=page.waitForRequest(request=>request.url()===path);
 const checking=page.evaluate(()=>window.lifestreamUserContext.refresh());
 let admitted=false;
 try{
  await asked;
  const waiting=preparePrivateViewer(page,original).then(()=>{admitted=true;});
  await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='true');
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  assert.equal(admitted,false);
  assert.equal(await page.locator('iframe[data-desktop-viewer]').count(),0);
  release();
  assert.equal(await checking,true);
  await waiting;
  assert.equal(admitted,true);
 }finally{release();await checking;}
 await assert.rejects(preparePrivateViewer(page,{...original,conversationId:crypto.randomUUID()}),/original conversation/);
 assert.deepEqual(f.errors,[]);
});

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

async function openMember(f){
 const {page}=f;
 await f.enter();
 await page.locator('#open-account').click();
 const users=page.locator('#workspace-accounts');
 await users.getByText('Switch user',{exact:true}).click();
 await users.getByRole('button',{name:'Search users'}).click();
 await users.getByRole('button',{name:'Work privately as '+f.member.username,exact:true}).click();
 await page.waitForFunction(()=>window.lifestreamUserContext.read()?.impersonating&&document.documentElement.dataset.audienceProtected==='false');
}

async function expectAccountExit(page,id){
 const bar=page.locator('#'+id);
 await bar.waitFor({state:'visible'});
 const label=await bar.innerText();
 assert.ok(label.includes('fixture-owner')&&label.includes('fixture-member'));
 await bar.getByRole('button',{name:'Return to my account'}).waitFor();
 // Allow the native fullscreen transition to finish before measuring.
 await page.waitForFunction(id=>{
  const area=document.getElementById(id);
  return [area,area.querySelector('button')].every(el=>{
   const b=el.getBoundingClientRect();
   return b.width>0&&b.height>0&&b.left>=0&&b.top>=0&&b.right<=innerWidth+1&&b.bottom<=innerHeight+1;
  });
 },id);
}

test('denied fullscreen keeps both identities and a working account exit after expansion',opt,async t=>{
 const f=await workspaceBrowser(t),{page}=f;
 await openMember(f);
 await page.locator('#tab-browser').click();
 await page.evaluate(()=>Object.defineProperty(document.getElementById('activity'),'requestFullscreen',
  {configurable:true,value:()=>Promise.reject(new DOMException('test','NotAllowedError'))}));
 await page.locator('#fullscreen-activity:enabled').click();
 await page.getByText('Fullscreen is unavailable here. Activity is expanded.').waitFor();
 assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false);
 assert.equal(await page.locator('#expand-activity').getAttribute('aria-pressed'),'true');
 await expectAccountExit(page,'acting-context');
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('#expand-activity').getAttribute('aria-pressed'),'false');
 assert.equal(await page.evaluate(()=>document.activeElement?.id),'expand-activity');
 await page.setViewportSize({width:320,height:640});
 await expectAccountExit(page,'acting-context');
 await page.locator('#return-account').click();
 await page.waitForFunction(()=>window.lifestreamUserContext.read()?.impersonating===false);
 assert.ok(await page.locator('#acting-context').isHidden());
 assert.deepEqual(f.errors,[]);
});

test('real fullscreen keeps both account labels and a keyboard route back, then restores the original geometry and focus',opt,async t=>{
 const f=await workspaceBrowser(t,{nativeFullscreen:true}),{page}=f;
 await openMember(f);
 const full=page.locator('#fullscreen-activity:enabled'),before=await page.locator('#activity').boundingBox();
 await page.locator('#tab-browser').click();
 await clickActivityFullscreen(page);
 await page.waitForFunction(()=>document.fullscreenElement===document.querySelector('#activity'));
 const bar=page.locator('#fullscreen-identity');
 assert.match(await bar.innerText(),/fixture-owner.*Acting as fixture-member/);
 await expectAccountExit(page,'fullscreen-identity');
 await f.capture('activity-fullscreen');
 await full.focus();await page.keyboard.press('Enter');
 await page.waitForFunction(()=>!document.fullscreenElement&&document.activeElement.id==='fullscreen-activity');
 assert.equal((await page.locator('#activity').boundingBox()).width,before.width);
 await clickActivityFullscreen(page);await page.locator('#fullscreen-return:visible').click();
 await page.waitForFunction(()=>!document.fullscreenElement&&window.lifestreamUserContext.read()?.impersonating===false);
 assert.ok(await page.locator('#acting-context').isHidden());
 assert.equal(await page.locator('iframe').count(),0);
 assert.deepEqual(f.errors,[]);
});

test('a delayed exit notification cannot cancel the next private fullscreen entry',opt,async t=>{
 const f=await workspaceBrowser(t,{nativeFullscreen:true}),{page}=f;
 await openMember(f);
 await page.locator('#tab-browser').click();
 await clickActivityFullscreen(page);
 await expectAccountExit(page,'fullscreen-identity');
 // Use native requests, trusted clicks and actual keyboard exit. Hold just
 // the exit notification until the next request has already been made.
 await page.evaluate(()=>{
  const button=document.querySelector('#fullscreen-activity');
  document.addEventListener('fullscreenchange',function hold(event){
   if(document.fullscreenElement)return;
   document.removeEventListener('fullscreenchange',hold,true);
   event.stopImmediatePropagation();
   window.exitObserved=true;
   button.addEventListener('click',()=>{
    window.exitDeliveredDuringEntry=!document.fullscreenElement;
    document.dispatchEvent(new Event('fullscreenchange'));
   },{once:true});
  },true);
 });
 await page.locator('#fullscreen-activity').focus();
 await page.keyboard.press('Enter');
 await page.waitForFunction(()=>window.exitObserved&&!document.fullscreenElement);
 await clickActivityFullscreen(page);
 assert.equal(await page.evaluate(()=>window.exitDeliveredDuringEntry),true);
 await page.waitForFunction(()=>document.fullscreenElement===document.getElementById('activity')&&
  document.getElementById('fullscreen-activity').getAttribute('aria-pressed')==='true');
 await expectAccountExit(page,'fullscreen-identity');
 await page.locator('#fullscreen-return:visible').click();
 await page.waitForFunction(()=>!document.fullscreenElement&&window.lifestreamUserContext.read()?.impersonating===false);
 assert.equal(await page.locator('iframe').count(),0);
 assert.deepEqual(f.errors,[]);
});

test('privacy protection exits a real fullscreen view even if entry completion is delayed',opt,async t=>{
 const f=await workspaceBrowser(t,{nativeFullscreen:true}),{page}=f;
 await openMember(f);
 await page.locator('#tab-browser').click();
 // Keep the native entry and fullscreenchange. Delay only the caller's
 // completion so the original account can be withdrawn in between.
 await page.evaluate(()=>{
  const activity=document.getElementById('activity');
  const enter=activity.requestFullscreen.bind(activity);
  activity.requestFullscreen=async()=>{
   await enter();
   await new Promise(resolve=>{window.releaseEntry=resolve;});
  };
 });
 await clickActivityFullscreen(page);
 await page.waitForFunction(()=>document.fullscreenElement===document.getElementById('activity')&&!!window.releaseEntry);
 await expectAccountExit(page,'fullscreen-identity');
 try{
  await page.evaluate(()=>window.lifestreamUserContext.protect('Manual protection'));
  await page.waitForFunction(()=>!document.fullscreenElement&&document.documentElement.dataset.audienceProtected==='true');
 }finally{await page.evaluate(()=>window.releaseEntry());}
 await page.waitForFunction(()=>document.getElementById('fullscreen-identity').hidden);
 assert.equal(await page.evaluate(()=>!!document.fullscreenElement),false);
 assert.equal(await page.locator('#fullscreen-activity').isDisabled(),true);
 assert.doesNotMatch(await page.locator('body').innerText(),/fixture-owner|fixture-member/);
 assert.deepEqual(f.errors,[]);
});
