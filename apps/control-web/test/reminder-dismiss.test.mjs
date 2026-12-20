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
