import assert from 'node:assert/strict';
import {randomBytes, randomUUID} from 'node:crypto';
import {realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {test} from 'node:test';
import {createLifestreamServer} from '../../server/src/index.ts';
import {isolatedLocalAuthProfile} from '../../server/test/fixtures/local-auth-profile.ts';

const secret = () => randomBytes(24).toString('hex');
const options = {skip:!process.env.PLAYWRIGHT_MODULE, timeout:60000};

async function fixture(t) {
  const old = process.umask(0o077);
  t.after(() => process.umask(old));
  const {root:directory, config} = await isolatedLocalAuthProfile(t, 'assistant-settings-');
  const root = await realpath(directory);
  config.storage = {databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
  const installerToken = secret(), password = secret();
  const app = createLifestreamServer({
    config, localAuth:{stateDirectory:join(root,'auth'), installerToken},
    historyRetention:{mode:'localUserConsent', retention:'untilDeletion', journalInitialization:'initializeEmpty'},
    historyStateRoot:root, audiencePrivacy:{sourceIds:[]}, sessionEnvironmentId:randomUUID()
  });
  await app.start();
  const base = 'http://127.0.0.1:' + app.address().port;
  const {chromium} = await import(process.env.PLAYWRIGHT_MODULE);
  const browser = await chromium.launch({channel:'chrome', headless:true});
  t.after(async () => { await browser.close(); await app.shutdown(); });
  const owner = await browser.newPage();
  await owner.goto(base + '/control/security.html');
  await owner.waitForFunction(() => window.lifestreamAuth.mode === 'local-password');
  const api = (path,body) => owner.evaluate(({path,body}) => window.lifestreamAuth.request(path,body,body !== undefined),{path,body});
  await api('/api/auth/v1/setup',{username:'demo-owner',password,installerToken});
  await owner.reload();
  await owner.waitForFunction(() => !!window.lifestreamAuth.session);
  const add = async (displayName, active=true) => {
    const {assistantId, profile} = await api('/api/admin/v1/assistants',{displayName});
    if (active) await api('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:profile.profileId, expectedActiveRevision:null});
    return assistantId;
  };
  const start = async (member=false) => {
    const page = await browser.newPage({viewport:{width:1388,height:920}}),errors=[],writes=[],profiles=[];
    page.setDefaultTimeout(9000);
    page.on('pageerror',error => {errors.push(error.message);t.diagnostic(error.message);});
    page.on('request',r=>{
      const path = new URL(r.url()).pathname;
      if (path.startsWith('/api/admin/v1/assistants/')) (r.method()==='POST'?writes:profiles).push(path);
    });
    await page.goto(base+'/daily/');
    await page.locator('#auth-username').fill(member?'member':'demo-owner');
    await page.locator('#auth-password').fill(password);
    await page.locator('#auth-sign-in').click();
    await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='false'&&window.lifestreamUserContext?.readScopeState()?.phase==='ready');
    const open=async()=>{
      await page.locator('#open-settings').click();
      await page.locator('#open-assistants').click();
      await page.locator('.assistant-settings').waitFor();
    };
    await open();
    return {page, errors, writes, profiles, open};
  };
  return {api, add, start, password};
}

test('a single Assistant opens a formatted editor, one Save updates the active profile, and a chat user cannot edit',options,async t=>{
  const {api,add,start,password}=await fixture(t);
  const id=await add('Olive');
  await add('Unfinished',false);
  const path='/api/admin/v1/assistants/'+id;
  // Another client's pending changes must never be promoted by Save here.
  await api(path+'/revisions',{displayName:'Different draft',expectedRevision:1,corePersona:{values:['Separate draft value.']}});
  const {page,errors,writes}=await start();
  const editor=page.locator('.assistant-settings');
  assert.equal(await editor.locator('.assistant-picker select').count(),0);
  assert.equal(await editor.locator('.assistant-picker strong').textContent(),'Olive');
  const name=editor.getByLabel('Display name');
  await name.waitFor();
  assert.equal(await name.inputValue(),'Olive');
  assert.doesNotMatch(await editor.innerText(),/revision|View access details|Different draft|Unfinished/iu);
  assert.equal(await editor.getByText('Preview current voice').isVisible(),false);
  if(process.env.ASSISTANT_CAPTURE)await page.screenshot({path:join(process.env.ASSISTANT_CAPTURE,'desktop.png')});
  await page.setViewportSize({width:390,height:820});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  if(process.env.ASSISTANT_CAPTURE)await page.screenshot({path:join(process.env.ASSISTANT_CAPTURE,'mobile.png')});
  assert.equal(await editor.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
  await name.fill('Olive Pine');
  const activated=page.waitForResponse(r=>r.url().endsWith('/activate')&&r.status()===200);
  await editor.getByRole('button',{name:'Save',exact:true}).click();
  await activated;
  assert.deepEqual(writes,[path+'/revisions',path+'/activate']);
  const {activeProfile}=await api(path);
  assert.equal(activeProfile.displayName,'Olive Pine');
  assert.deepEqual(activeProfile.corePersona.values,["Respect the user's agency."]);
  assert.deepEqual(errors,[]);
  await api('/api/auth/v1/accounts',{username:'member',password,assistantId:id});
  const member=await start(true);
  assert.equal(await member.page.locator('.assistant-settings strong').textContent(),'Olive Pine');
  assert.equal(await member.page.locator('.assistant-editor').count(),0);
  assert.deepEqual(member.profiles,[]);
  assert.deepEqual(member.errors,[]);
});

test('choosing another Assistant guards edits and retrying a lost activation only checks the saved profile',options,async t=>{
  const {api,add,start}=await fixture(t);
  await add('Olive');
  const id=await add('Cedar'),path='/api/admin/v1/assistants/'+id;
  const {page,errors,writes}=await start();
  const picker=page.locator('.assistant-picker select'), editor=page.locator('.assistant-editor');
  assert.deepEqual(await picker.locator('option').allTextContents(),['Cedar','Olive']);
  const name=editor.getByLabel('Display name');
  await name.fill('Cedar Bay');
  await picker.selectOption({label:'Olive'});
  await page.getByRole('button',{name:'Keep editing'}).click();
  assert.equal(await name.inputValue(),'Cedar Bay');
  assert.equal(await picker.inputValue(),id);
  await page.route('**/activate',async route=>{await route.fetch();await route.abort('failed');},{times:1});
  await editor.getByRole('button',{name:'Save',exact:true}).click();
  await editor.getByRole('button',{name:'Retry save'}).click();
  await editor.getByText('Saved.',{exact:true}).waitFor();
  assert.deepEqual(writes,[path+'/revisions',path+'/activate']);
  assert.equal((await api(path)).activeProfile.displayName,'Cedar Bay');
  await picker.selectOption({label:'Olive'});
  await page.waitForFunction(()=>document.querySelector('.assistant-editor input')?.value==='Olive');
  await page.getByRole('button',{name:'Use for chat'}).click();
  await page.waitForFunction(()=>document.querySelector('#assistant-name').textContent==='Olive'&&!document.querySelector('#workspace-dialog').open);
  assert.deepEqual(errors,[]);
});

test('a concurrent edit cannot be overwritten and a lost response to a draft write does not repeat it',options,async t=>{
  const {api,add,start}=await fixture(t);
  const id=await add('Willow'),path='/api/admin/v1/assistants/'+id;
  const {page,errors,writes}=await start();
  const editor=page.locator('.assistant-editor'),name=editor.getByLabel('Display name');
  await name.fill('My first edit');
  const other=await api(path+'/revisions',{displayName:'Another editor',expectedRevision:1});
  await api(path+'/activate',{profileId:other.profile.profileId,expectedActiveRevision:1});
  await editor.getByRole('button',{name:'Save',exact:true}).click();
  await editor.getByText(/changed elsewhere/).waitFor();
  assert.equal((await api(path)).activeProfile.displayName,'Another editor');
  assert.equal(await name.inputValue(),'My first edit');
  await editor.getByRole('button',{name:'Reload profile'}).click();
  await page.waitForFunction(()=>document.querySelector('.assistant-editor input')?.value==='Another editor');
  await name.fill('My second edit');
  await page.route('**/revisions',async route=>{await route.fetch();await route.abort('failed');},{times:1});
  await editor.getByRole('button',{name:'Save',exact:true}).click();
  await editor.getByRole('button',{name:'Retry save'}).click();
  await editor.getByText('Saved.',{exact:true}).waitFor();
  assert.equal((await api(path)).activeProfile.displayName,'My second edit');
  assert.deepEqual(writes,[path+'/revisions',path+'/revisions',path+'/activate']);
  assert.deepEqual(errors,[]);
});
