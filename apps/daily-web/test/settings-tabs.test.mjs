import assert from 'node:assert/strict';
import {randomBytes, randomUUID} from 'node:crypto';
import {realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {test} from 'node:test';
import {createLifestreamServer} from '../../server/src/index.ts';
import {isolatedLocalAuthProfile} from '../../server/test/fixtures/local-auth-profile.ts';

const secret = () => randomBytes(24).toString('hex');

test('Daily keeps the same Settings dialog and tabs at desktop and phone widths', {
  skip: !process.env.PLAYWRIGHT_MODULE, timeout:60000
}, async t => {
  const mask = process.umask(0o077);
  t.after(() => process.umask(mask));
  const {root:directory, config} = await isolatedLocalAuthProfile(t,'daily-settings-');
  const root = await realpath(directory);
  config.storage = {databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
  const installerToken = secret();
  const app = createLifestreamServer({
    config, localAuth:{stateDirectory:join(root,'auth'), installerToken},
    historyRetention:{mode:'localUserConsent',retention:'untilDeletion',journalInitialization:'initializeEmpty'},
    historyStateRoot:root, audiencePrivacy:{sourceIds:[]}, sessionEnvironmentId:randomUUID()
  });
  await app.start();
  const base = 'http://127.0.0.1:' + app.address().port;
  const {chromium} = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({channel:'chrome',headless:true});
  t.after(async () => { await browser.close(); await app.shutdown(); });
  const page = await browser.newPage({viewport:{width:1388,height:900}});
  page.setDefaultTimeout(8000);
  const errors=[];
  page.on('pageerror',error=>{errors.push(error.message);t.diagnostic(error.message);});
  const capture=async name=>{
    if(process.env.DAILY_SETTINGS_SHOTS)await page.screenshot({path:join(process.env.DAILY_SETTINGS_SHOTS,name+'.png')});
  };
  await page.goto(base+'/control/security.html');
  await page.waitForFunction(() => window.lifestreamAuth?.mode==='local-password');
  const post=(path,body)=>page.evaluate(({path,body})=>window.lifestreamAuth.request(path,body,true),{path,body});
  await post('/api/auth/v1/setup',{username:'synthetic-owner',password:secret(),installerToken});
  await page.reload();
  await page.waitForFunction(()=>!!window.lifestreamAuth.session);
  const {assistantId,profile}=await post('/api/admin/v1/assistants',{displayName:'Aspen'});
  await post('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:profile.profileId,expectedActiveRevision:null});
  await post('/api/admin/v1/assistants/'+assistantId+'/relationships',{});
  const memberPassword=secret();
  await post('/api/auth/v1/accounts',{username:'chat-user',password:memberPassword,assistantId});
  await page.goto(base+'/daily/');
  await page.waitForFunction(()=>window.lifestreamUserContext?.readScopeState()?.phase==='ready'&&document.documentElement.dataset.audienceProtected==='false');
  await page.locator('#open-settings').click();
  const dialog=page.locator('#native-settings-dialog'), tabs=dialog.getByRole('tablist');
  await dialog.evaluate(el=>{window.settingsClosed=0;el.addEventListener('close',()=>window.settingsClosed++);});
  async function checkTab(name) {
    await tabs.getByRole('tab',{name,selected:true}).waitFor();
    assert.deepEqual(await tabs.getByRole('tab').allTextContents(),['General','Assistants','Library']);
    const panel=dialog.getByRole('tabpanel',{name});
    await panel.waitFor();
    await capture(name+(await page.viewportSize()).width);
    assert.equal(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
    assert.equal(await page.evaluate(()=>window.settingsClosed),0);
    assert.equal(await dialog.evaluate(el=>el.matches(':modal')),true);
  }
  await dialog.locator('#session-mode:enabled').waitFor();
  await checkTab('General');
  assert.equal(await dialog.locator('[data-daily-settings-host]').isVisible(),false);
  assert.equal(await dialog.getByRole('button',{name:'Saved research'}).isVisible(),false);
  await dialog.getByLabel('Theme').selectOption('dark');
  const privacy=dialog.getByLabel('Private chats on this browser');
  await privacy.selectOption('unknown');
  await tabs.getByRole('tab',{name:'Library'}).click();
  await page.getByRole('button',{name:'Keep editing'}).click();
  assert.equal(await privacy.inputValue(),'unknown');
  await privacy.selectOption('authenticatedSession');
  await tabs.getByRole('tab',{name:'Assistants'}).click();
  await dialog.locator('.assistant-editor').waitFor();
  await checkTab('Assistants');
  const name=dialog.getByLabel('Display name');
  await name.fill('Aspen Tree');
  await tabs.getByRole('tab',{name:'Library'}).click();
  await page.getByRole('button',{name:'Keep editing'}).click();
  assert.equal(await name.inputValue(),'Aspen Tree');
  await name.fill('Aspen');
  await tabs.getByRole('tab',{name:'Library'}).click();
  await dialog.getByRole('button',{name:'Refresh Library'}).waitFor();
  await checkTab('Library');
  await dialog.getByText('No saved memories yet.').waitFor();
  assert.doesNotMatch(await dialog.innerText(),/tombstones|Check recorded cleanup|Check current memory records/i);
  await dialog.getByText('Cleanup history',{exact:true}).click();
  await dialog.getByRole('button',{name:'Check recorded cleanup'}).waitFor();
  assert.equal(await dialog.getByRole('button',{name:'Check current memory records'}).count(),0);
  await dialog.getByText('Cleanup history',{exact:true}).click();
  await dialog.getByRole('button',{name:'Discovery review'}).click();
  await dialog.getByRole('button',{name:'Inspect current discovery review'}).waitFor();
  assert.equal(await tabs.isVisible(),true);
  await dialog.getByRole('button',{name:'Back to Library'}).click();
  await dialog.getByText('No saved memories yet.').waitFor();
  await page.setViewportSize({width:390,height:844});
  await checkTab('Library');
  await tabs.getByRole('tab',{name:'Library'}).press('Home');
  await checkTab('General');
  assert.equal(await dialog.getByLabel('Theme').inputValue(),'dark');
  const top=(await tabs.boundingBox()).y;
  await dialog.locator('#settings-advanced summary').first().click();
  await dialog.locator('[data-daily-settings-host]').waitFor();
  const search=dialog.getByRole('searchbox',{name:'Search settings descriptions'});
  await search.fill('audience');
  await dialog.getByRole('button',{name:'Open Privacy & devices'}).click();
  assert.equal(await privacy.evaluate(el=>el===document.activeElement),true);
  await dialog.locator('#settings-general').evaluate(el=>{el.scrollTop=el.scrollHeight;});
  assert.equal((await tabs.boundingBox()).y,top);
  await tabs.getByRole('tab',{name:'General'}).press('ArrowRight');
  await dialog.locator('.assistant-editor').waitFor();
  await checkTab('Assistants');
  // A late response from the previous tab cannot re-open or overwrite General.
  let resume,started;
  const pending=new Promise(resolve=>{resume=resolve;});
  const requested=new Promise(resolve=>{started=resolve;});
  await page.route('**/daily-library?*',async route=>{
    const response=await route.fetch();
    started();
    await pending;
    await route.fulfill({response}).catch(()=>{});
  },{times:1});
  await tabs.getByRole('tab',{name:'Library'}).click();
  await requested;
  await tabs.getByRole('tab',{name:'General'}).click();
  resume();
  await tabs.getByRole('tab',{name:'General',selected:true}).waitFor();
  assert.equal(await page.locator('#workspace-dialog').evaluate(el=>el.open),false);
  assert.equal(await page.evaluate(()=>window.settingsClosed),0);
  await dialog.getByRole('button',{name:'Close settings'}).click();
  await dialog.waitFor({state:'hidden'});
  const member=await browser.newPage({viewport:{width:1388,height:900}});
  member.setDefaultTimeout(8000);
  member.on('pageerror',error=>errors.push(error.message));
  const reads=[];
  member.on('request',request=>{
    const path=new URL(request.url()).pathname;
    if(path.includes('/memories')||path.includes('/research'))reads.push(path);
  });
  await member.goto(base+'/daily/');
  await member.locator('#auth-username').fill('chat-user');
  await member.locator('#auth-password').fill(memberPassword);
  await member.locator('#auth-sign-in').click();
  await member.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='false'&&document.getElementById('assistant-name').textContent==='Aspen');
  await member.locator('#open-settings').click();
  await member.locator('#settings-advanced summary').first().click();
  assert.equal(await member.locator('.settings-admin').isVisible(),false);
  await member.getByRole('tab',{name:'Library'}).click();
  await member.getByText('No library is available for this Assistant.').waitFor();
  assert.equal(await member.getByRole('button',{name:'Saved research'}).isVisible(),false);
  assert.equal(await member.getByRole('button',{name:'Check current memory records'}).isVisible(),false);
  await member.getByRole('tab',{name:'General'}).click();
  await member.getByRole('tab',{name:'General',selected:true}).waitFor();
  assert.deepEqual(reads,[]);
  assert.deepEqual(errors,[]);
});
