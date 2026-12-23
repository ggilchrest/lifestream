import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {fixture} from '../../server/test/fixtures/personal-phone-host.mjs';

test('a member without chat access gets one specific next step and can chat after a grant', {
 skip:!process.env.PLAYWRIGHT_MODULE,timeout:45000
},async t=>{
 const f=await fixture();t.after(()=>f.close());
 const credentials={username:'synthetic-unassigned',password:randomUUID()};
 const post=async(path,data)=>{
  const response=await f.request(path,data);
  assert.equal(response.ok,true,path+' '+response.status);
  return response.json();
 };
 const {principalId}=await post('/api/auth/v1/accounts',credentials);
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
 const browser=await chromium.launch({channel:'chrome',headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1350,height:920}}),errors=[];
 page.setDefaultTimeout(10000);
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto('http://127.0.0.1:'+f.app.address().port+'/daily/');
 await page.locator('#auth-username').fill(credentials.username);
 await page.locator('#auth-password').fill(credentials.password);
 await page.locator('#auth-sign-in').click();
 const prompt=page.locator('#context-action');
 await prompt.getByText(/Ask your administrator for chat access/).waitFor();
 assert.equal(await page.locator('#room-message').isVisible(),false);
 assert.equal(await prompt.getByRole('button').count(),1);
 assert.doesNotMatch(await page.locator('body').innerText(),/Presence unverified|Private .*protected|Unlock personal session|Use my approved context/i);
 const assistant=await post('/api/admin/v1/assistants',{displayName:'Synthetic chat'});
 const {assistantId,profile}=assistant;
 await post('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:profile.profileId,expectedActiveRevision:null});
 await post('/api/auth/v1/permissions',{principalId,assistantId,access:'use'});
 if(await prompt.isVisible())await prompt.getByRole('button',{name:'Check access'}).click();
 await prompt.waitFor({state:'hidden'});
 await page.locator('#room-message:enabled').fill('Hello');
 await page.locator('#room-send:enabled').waitFor();
 assert.doesNotMatch(await page.locator('body').innerText(),/Private .*protected|Ask your administrator for chat access/i);
 assert.deepEqual(errors,[]);
});
