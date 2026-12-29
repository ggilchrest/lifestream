import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';

for(const surface of ['control','daily'])test(surface+' private reminder clears on audience change and remote dismissal',{skip:!process.env.PLAYWRIGHT_MODULE},async t=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
  const browser=await chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage();
  const key=randomUUID()+'/1',assistant=randomUUID(),events=[];
  let open=true,shown=false;
  await page.exposeFunction('fixturePoll',action=>{
    if(action.shown){assert.equal(action.shown,key);shown=true;events.push('shown');}
    if(action.dismiss){assert.equal(action.dismiss,key);open=false;events.push('dismiss');}
    return {version:1,activeKeys:open?[key]:[],cards:open?[{key,delivered:shown,disclosure:'private',surface:[
      {surfaceUpdate:{surfaceId:key,components:[{id:'text',component:{Text:{text:{literalString:'Fixture reminder'}}}}]}},
      {beginRendering:{surfaceId:key,root:'text'}}]}]:[]};
  });
  await page.route('http://localhost/**',async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/')return route.fulfill({contentType:'text/html',body:'<main></main>'});
    const match=/^\/(control|daily\/owners)\/([a-z0-9.-]+\.js)$/.exec(path);
    if(!match)return route.abort();
    const dir=match[1]==='control'?'..':'../../daily-web/owners';
    await route.fulfill({path:fileURLToPath(new URL(dir+'/'+match[2],import.meta.url)),contentType:'text/javascript'});
  });
  await page.goto('http://localhost/#conversation');
  await page.evaluate(async ({assistantId,surface})=>{
    window.lifestreamAuth={mode:'local-password',session:{sessionId:'fixture-session',principalId:'fixture-owner'},ready:Promise.resolve()};
    const {installConversationRoom}=await import(surface==='control'?'/control/conversation-room.js':'/daily/owners/conversation-room.js');
    const api=async(path,options)=>{
      if(path.endsWith('/session-context'))return {revision:1,reminderDisplay:true,reminderPrivateOnly:true,runtimeSelfContext:{audienceScope:'authenticatedSession'}};
      if(path.endsWith('/reminder-display'))return window.fixturePoll(JSON.parse(options.body));
      return {};
    };
    installConversationRoom({anchor:document.querySelector('main'),api,context:()=>({assistantId,displayName:'Fixture',relationship:null})});
  },{assistantId:assistant,surface});
  const card=page.getByRole('region',{name:'Reminders'}).locator('article');
  const dismiss=card.getByRole('button',{name:'Dismiss'});
  await dismiss.waitFor({timeout:9000});
  await page.waitForFunction(()=>!document.querySelector('[aria-label="Reminders"] button')?.disabled);
  assert.deepEqual(events,['shown']);
  await page.evaluate(()=>{document.documentElement.dataset.audienceProtected='true';});
  await card.waitFor({state:'detached',timeout:1000});
  assert.deepEqual(events,['shown']);
  await page.evaluate(()=>{delete document.documentElement.dataset.audienceProtected;});
  await dismiss.waitFor();await dismiss.click();await card.waitFor({state:'detached'});
  assert.deepEqual(events,['shown','dismiss']);
  open=true;shown=false;await dismiss.waitFor();
  await page.waitForFunction(()=>!document.querySelector('[aria-label="Reminders"] button')?.disabled);
  open=false;await card.waitFor({state:'detached',timeout:7000});
  assert.deepEqual(events,['shown','dismiss','shown']);
});

// A shared display is allowed a server-supplied generic card while protected.
// It must not accept a private snapshot from the preceding audience, including
// the first poll when the reminder area is still empty.
async function wallFixture(t,surface) {
  const {chromium,webkit}=await import(process.env.PLAYWRIGHT_MODULE);
  const engine=process.env.DESKTOP_TEST_ENGINE==='webkit'?webkit:chromium;
  const browser=await engine.launch({headless:true,...(engine===webkit?{}:
    process.env.DESKTOP_BROWSER_PATH?{executablePath:process.env.DESKTOP_BROWSER_PATH}:{channel:'chrome'})});
  t.diagnostic(engine.name()+' '+browser.version());
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:880,height:600}});
  page.setDefaultTimeout(7000);
  await page.route('http://localhost/**',route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==='/')return route.fulfill({contentType:'text/html',body:
      '<style>[aria-label=Reminders]{position:fixed;top:40px;left:50px;width:430px;z-index:2}'+
      '[aria-label=Reminders] article{background:white;border:1px solid black;padding:8px}</style><main></main>'});
    const match=/^\/(control|daily\/owners)\/([a-z0-9.-]+\.js)$/.exec(path);
    if(!match)return route.abort();
    const dir=match[1]==='control'?'..':'../../daily-web/owners';
    return route.fulfill({path:fileURLToPath(new URL(dir+'/'+match[2],import.meta.url)),contentType:'text/javascript'});
  });
  await page.goto('http://localhost/#conversation');
  await page.evaluate(async ({assistantId,surface,key})=>{
    window.lifestreamAuth={mode:'local-password',session:{sessionId:'fixture-session',principalId:'fixture-owner'},ready:Promise.resolve()};
    const {installConversationRoom}=await import(surface==='control'?'/control/conversation-room.js':'/daily/owners/conversation-room.js');
    const nativeInterval=window.setInterval;
    const gate=window.probe={shown:[],dismissed:[],requests:0,disclosure:'private',key};
    // Manually drive the normal renderer timer. Preserve the two actual paints.
    window.setInterval=(fn,ms,...rest)=>{
      if(ms===1500){gate.step=fn;return 0;}
      return nativeInterval(fn,ms,...rest);
    };
    const api=async(path,options)=>{
      if(path.endsWith('/session-context'))return {revision:1,reminderDisplay:true,runtimeSelfContext:{audienceScope:'authenticatedSession'}};
      if(!path.endsWith('/reminder-display'))return {};
      const {shown,dismiss}=JSON.parse(options.body);
      gate.requests++;
      if(shown)gate.shown.push(shown);
      if(dismiss)gate.dismissed.push(dismiss);
      const disclosure=gate.disclosure;
      const literalString=disclosure==='generic'&&!gate.wrongBody?'A personal reminder is ready':'Private fixture title';
      const card={key,disclosure,delivered:gate.shown.length>0,surface:[
       {surfaceUpdate:{surfaceId:key,components:[{id:'text',component:{Text:{text:{literalString}}}}]}},
       {beginRendering:{surfaceId:key,root:'text'}}]};
      if(gate.hold)await new Promise(resolve=>{gate.resume=resolve;});
      if(gate.stale)return {version:1,activeKeys:[],cards:[card]};
      return {version:1,activeKeys:[key],cards:[card],leaseMs:5400};
    };
    installConversationRoom({anchor:document.querySelector('main'),api,context:()=>({assistantId,displayName:'Fixture',relationship:null})});
    window.setInterval=nativeInterval;
    gate.frame=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    gate.advance=async()=>{gate.step();await gate.frame();};
  },{assistantId:randomUUID(),key:randomUUID()+'/1',surface});
  await page.waitForFunction(()=>typeof window.probe.step==='function');
  await page.evaluate(()=>window.probe.frame());
  return page;
}

for(const surface of ['control','daily']){
 test(surface+' ignores delayed private offers while protected and can still render an authorized generic notice',
  {skip:!process.env.PLAYWRIGHT_MODULE},async t=>{
   const page=await wallFixture(t,surface);
   const card=page.locator('[aria-label="Reminders"] article');
   await page.evaluate(()=>{window.probe.hold=true;window.probe.step();});
   await page.waitForFunction(()=>!!window.probe.resume);
   await page.evaluate(async()=>{
    document.documentElement.dataset.audienceProtected='true';
    await Promise.resolve();window.probe.hold=false;window.probe.resume();await window.probe.frame();
   });
   assert.equal(await card.count(),0,'The private offer was withdrawn before it arrived.');
   assert.deepEqual(await page.evaluate(()=>window.probe.shown),[]);
   // A current server poll also cannot override the local cover.
   await page.evaluate(()=>window.probe.advance());
   assert.equal(await card.count(),0,'No private title behind a protected audience.');
   assert.deepEqual(await page.evaluate(()=>window.probe.shown),[]);
   await page.evaluate(async()=>{
    window.probe.disclosure='generic';window.probe.wrongBody=true;
    await window.probe.advance();
   });
   assert.equal(await card.count(),0,'A generic flag cannot make a private title public.');
   assert.deepEqual(await page.evaluate(()=>window.probe.shown),[]);
   await page.evaluate(async()=>{window.probe.wrongBody=false;await window.probe.advance();});
   assert.equal(await card.isVisible(),true);
   assert.equal(await card.textContent(),'A personal reminder is ready');
   assert.equal(await card.locator('button').count(),0);
   assert(await page.evaluate(()=>window.probe.shown.length===1&&window.probe.shown[0]===window.probe.key));
   await page.evaluate(async()=>{
    delete document.documentElement.dataset.audienceProtected;
    window.probe.disclosure='private';
    // The request overlaps the change. Its old generation cannot publish.
    await window.probe.advance();
   });
   assert.equal(await card.count(),0);
   await page.evaluate(()=>window.probe.advance());
   assert.match(await card.innerText(),/Private fixture title/);
   await page.evaluate(async()=>{
    const old=document.querySelector('[aria-label="Reminders"] button');
    document.documentElement.dataset.audienceProtected='true';old.click();
    await window.probe.frame();
   });
   assert.equal(await card.count(),0);
   assert.deepEqual(await page.evaluate(()=>window.probe.dismissed),[]);
  });

 test(surface+' reports a reminder as shown only for a visible current card and releases a withdrawn key',
  {skip:!process.env.PLAYWRIGHT_MODULE},async t=>{
   const page=await wallFixture(t,surface);
   const wall=page.locator('[aria-label="Reminders"]');
   await wall.evaluate(node=>node.style.top='1200px');
   await page.evaluate(()=>window.probe.advance());
   assert.equal(await wall.locator('article').count(),1);
   assert.deepEqual(await page.evaluate(()=>window.probe.shown),[],'Offscreen reminder was never presented.');
   await wall.evaluate(node=>{node.style.top='30px';node.style.opacity='0';});
   await page.evaluate(()=>window.probe.advance());
   assert.deepEqual(await page.evaluate(()=>window.probe.shown),[],'A transparent ancestor prevents presentation.');
   await wall.evaluate(node=>{
    node.style.opacity='1';
    const overlay=document.createElement('div');overlay.id='fixture-cover';
    overlay.style.cssText='position:fixed;inset:0;background:white;z-index:5';document.body.append(overlay);
   });
   await page.evaluate(()=>window.probe.advance());
   assert.deepEqual(await page.evaluate(()=>window.probe.shown),[],'A covered card cannot count as shown.');
   await page.evaluate(async()=>{
     document.getElementById('fixture-cover').remove();
     await window.probe.advance();await window.probe.advance();
   });
   assert(await page.evaluate(()=>window.probe.shown.length===1&&window.probe.shown[0]===window.probe.key));
   assert.equal(await wall.getByRole('button',{name:'Dismiss'}).isEnabled(),true);
   const before=await page.evaluate(()=>window.probe.requests);
   await page.evaluate(async()=>{
    window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
    await window.probe.advance();
   });
   assert.equal(await wall.locator('article').count(),0);
   assert.equal(await page.evaluate(()=>window.probe.requests),before);
   await page.evaluate(async()=>{
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    await window.probe.advance();
   });
   assert.equal(await wall.locator('article').count(),1);
   assert.equal(await page.evaluate(()=>window.probe.requests),before+1);
   await page.evaluate(async()=>{window.probe.stale=true;await window.probe.advance()});
   assert.equal(await wall.locator('article').count(),0);
   assert.equal(await page.evaluate(()=>window.probe.shown.length),1);
  });
}
