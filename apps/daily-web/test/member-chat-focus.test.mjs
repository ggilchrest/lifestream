import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {test} from 'node:test';
import {createLifestreamServer} from '../../server/src/index.ts';
import {isolatedLocalAuthProfile} from '../../server/test/fixtures/local-auth-profile.ts';

// Some hosts announce visibility before restoring window focus. Keep the
// actual session, history and composer owners in the loop for both events.
async function restoreWindow(page) {
  return page.evaluate(() => {
    const disabled = () => ['room-message', 'room-send', 'room-mic-start'].map(id => document.getElementById(id).disabled);
    Object.defineProperty(document, 'hasFocus', {configurable:true, value:()=>false});
    window.dispatchEvent(new Event('blur'));
    Object.defineProperty(document, 'hidden', {configurable:true, value:true});
    document.dispatchEvent(new Event('visibilitychange'));
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
    const beforeFocus = disabled();
    delete document.hasFocus;
    window.dispatchEvent(new Event('focus'));
    return {beforeFocus, afterFocus:disabled()};
  });
}

test('a returning Assistant manager can start a chat and reply after focus returns', {
  skip:!process.env.PLAYWRIGHT_MODULE, timeout:45000
},async t=>{
  const old=process.umask(0o077);
  t.after(()=>process.umask(old));
  const {root:directory,config}=await isolatedLocalAuthProfile(t,'member-chat-focus-');
  const root=await realpath(directory);
  config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
  const installerToken=randomUUID(),password=randomUUID();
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
  const owner=await browser.newPage();
  await owner.goto(base+'/control/security.html');
  await owner.waitForFunction(()=>window.lifestreamAuth.mode==='local-password');
  const post=(path,body)=>owner.evaluate(({path,body})=>window.lifestreamAuth.request(path,body,true),{path,body});
  await post('/api/auth/v1/setup',{username:'test-owner',password:randomUUID(),installerToken});
  await owner.reload();
  await owner.waitForFunction(()=>!!window.lifestreamAuth.session);
  const {assistantId,profile}=await post('/api/admin/v1/assistants',{displayName:'Aspen'});
  await post('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:profile.profileId,expectedActiveRevision:null});
  const {principalId}=await post('/api/auth/v1/accounts',{username:'member',password});
  await post('/api/auth/v1/permissions',{assistantId,principalId,access:'admin'});

  const page=await browser.newPage();
  page.setDefaultTimeout(7500);
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  let sent=0;
  page.on('request',r=>{if(r.method()==='POST'&&r.url()===base+'/api/runtime/v1/messages')sent++;});
  await page.addInitScript(()=>{window.captures=0;navigator.mediaDevices.getUserMedia=()=>{window.captures++;throw Error('Unexpected capture');};});
  await page.goto(base+'/daily/');
  await page.locator('#auth-username').fill('member');
  await page.locator('#auth-password').fill(password);
  await page.locator('#auth-sign-in').click();
  await page.locator('#room-message:enabled').waitFor();
  await page.reload();
  await page.locator('#room-send:enabled').waitFor();
  const disabled=[true,true,true],enabled=[false,false,false];
  for(const [index,text] of ['Hello','Follow up'].entries()){
    await page.locator('#room-message').fill(text);
    assert.deepEqual(await restoreWindow(page),{beforeFocus:disabled,afterFocus:enabled});
    assert.equal(await page.locator('#room-message').inputValue(),text);
    assert.equal(sent,index);
    await page.locator('#room-send').click();
    await page.getByText('Fixture response: '+text,{exact:true}).first().waitFor();
    await page.locator('#room-send:enabled').waitFor();
    assert.equal(sent,index+1);
  }
  await page.reload();
  await page.locator('#room-send:enabled').waitFor();
  for(const text of ['Hello','Follow up'])await page.locator('#room-saved-timeline').getByText('Fixture response: '+text,{exact:true}).waitFor();
  const menu=page.locator('#session-menu');
  await menu.locator('summary').first().click();
  await menu.getByRole('button',{name:'Someone joined me'}).click();
  await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='true');
  assert.deepEqual(await restoreWindow(page),{beforeFocus:disabled,afterFocus:disabled});
  assert.equal(sent,2);
  assert.deepEqual(errors,[]);
  assert.equal(await page.evaluate(()=>window.captures),0);
});
