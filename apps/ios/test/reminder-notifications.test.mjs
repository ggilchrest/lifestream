import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';

test('phone renderer separates visible receipts and human disposition, retaining cards across lost leases and failures', async () => {
  const browser = await chromium.launch({channel:'chrome',headless:true});
  try {
    const page = await browser.newPage({viewport:{width:390,height:844}});
    const source = await readFile(new URL('../web/reminder-notifications.js',import.meta.url),'utf8');
    await page.setContent('<section id="conversation"><div id="cards"></div></section><details id="settings"><summary>Notifications</summary><p id="permission"></p><button id="enable">Enable</button><button id="disable">Disable</button></details>');
    await page.addScriptTag({type:'module',content:source+'\nwindow.installReminderView = installReminderNotifications;'});
    await page.waitForFunction(()=>window.installReminderView);
    await page.evaluate(()=>{
      window.calls=[];document.querySelector('#conversation').style.visibility='hidden';
      window.owner={key:'first-session',principalId:'example-owner',sessionId:'example-session',assistantId:'example-assistant',endpointId:'example-endpoint'};
      const key='30303030-3030-4030-8030-303030303030/1';
      window.data={permission:'notDetermined',enabled:false,provider:'unavailable',pushCapable:false,activeKeys:[key],cards:[{key,delivered:false}]};
      window.view=window.installReminderView({
        native:{reminderUpdate:async body=>{
          window.calls.push(body);
          if(window.fail) throw Error('synthetic offline');
          if(body.operation==='shown') window.data.cards.forEach(card=>card.delivered=true);
          if(body.operation==='dismiss') { window.data.activeKeys=[]; window.data.cards=[]; }
          if(body.operation==='enable') Object.assign(window.data,{permission:'authorized',enabled:true});
          if(body.operation==='disable') Object.assign(window.data,{enabled:false});
          return structuredClone(window.data);
        }},
        owner:()=>window.owner,...Object.fromEntries(['cards','settings','permission','enable','disable','conversation'].map(n=>[n,document.getElementById(n)]))
      });
      window.view.sync();
    });
    const dismiss=page.getByRole('button',{name:'Dismiss reminder'});
    await page.locator('#cards article').waitFor({state:'attached'});
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(done)))));
    assert.deepEqual(await page.evaluate(()=>calls.map(x=>x.operation)),['poll'],'invisible row is not a display receipt');
    await page.evaluate(()=>{document.querySelector('#conversation').style.visibility='visible';window.view.wake()});
    await dismiss.waitFor();
    await page.waitForFunction(()=>calls.some(x=>x.operation==='shown'));
    assert.deepEqual(await page.evaluate(()=>calls.map(x=>x.operation)),['poll','poll','shown']);
    for(const bad of [{activeKeys:[]},{activeKeys:['invalid']},{activeKeys:['same','same']},{activeKeys:[],cards:[{key:'missing',delivered:false}]}]){
      const previous=await page.evaluate(invalid=>{
        const previous=window.data;window.data={...previous,...invalid};window.view.wake();return previous;
      },bad);
      await page.waitForFunction(()=>document.querySelector('#permission').textContent.includes('unavailable'));
      assert.equal(await dismiss.count(),1,'a malformed snapshot cannot retire a visible reminder');
      await page.evaluate(previous=>{window.data=previous;window.view.wake()},previous);
      await page.waitForFunction(()=>document.querySelector('#permission').textContent.includes('Not requested'));
    }
    await page.evaluate(()=>{window.data.cards=[];window.fail=true;window.view.wake()});
    await page.waitForFunction(()=>document.querySelector('#permission').textContent.includes('unavailable'));
    assert.equal(await dismiss.count(),1);
    await page.evaluate(()=>{window.fail=false;window.view.wake()});
    await page.waitForFunction(()=>document.querySelector('#permission').textContent.includes('Not requested'));
    assert.equal(await dismiss.count(),1);
    await page.locator('summary').click();
    await page.locator('#enable').click();
    await page.waitForFunction(()=>document.querySelector('#permission').textContent.includes('Server push is unavailable'));
    await page.locator('#disable').click();
    await page.waitForFunction(()=>document.querySelector('#permission').textContent.includes('Phone reminders are off'));
    await dismiss.click();
    await dismiss.waitFor({state:'detached'});
    assert.equal(await page.evaluate(()=>calls.filter(x=>x.operation==='dismiss').length),1);
    await page.evaluate(()=>{window.owner={...owner,key:'next',sessionId:'next-session'};window.view.sync()});
    await page.waitForFunction(()=>calls.some(x=>x.operation==='poll'&&x.sessionId==='next-session'));
    assert.equal(await page.evaluate(()=>calls.some(x=>x.operation==='dismiss'&&x.sessionId==='next-session')),false);
    await page.evaluate(()=>{window.owner=null;window.view.clear()});
    assert.equal(await dismiss.count(),0);
  } finally { await browser.close(); }
});
