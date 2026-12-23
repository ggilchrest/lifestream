import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {test} from 'node:test';
import {createLifestreamServer} from '../../server/src/index.ts';
import {isolatedLocalAuthProfile} from '../../server/test/fixtures/local-auth-profile.ts';

const secret = () => randomBytes(24).toString('hex');
const enabled = !!process.env.PLAYWRIGHT_MODULE;

async function fixture(t) {
  const old = process.umask(0o077);
  t.after(() => process.umask(old));
  const {root:directory,config} = await isolatedLocalAuthProfile(t,'first-chat-');
  const root = await realpath(directory);
  config.storage = {databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
  const installerToken = secret(), password = secret();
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
  const owner = await browser.newPage();
  await owner.goto(base + '/control/security.html');
  await owner.waitForFunction(() => window.lifestreamAuth.mode === 'local-password');
  const post = (path,body) => owner.evaluate(({path,body}) => window.lifestreamAuth.request(path,body,true),{path,body});
  await post('/api/auth/v1/setup',{username:'synthetic-owner',password:secret(),installerToken});
  await owner.reload();
  await owner.waitForFunction(() => !!window.lifestreamAuth.session);
  const {assistantId,profile} = await post('/api/admin/v1/assistants',{displayName:'Aspen'});
  await post('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:profile.profileId,expectedActiveRevision:null});
  await owner.goto(base + '/control/security.html#people');
  await owner.locator('#security-provision').waitFor();
  await owner.getByLabel('Username',{exact:true}).fill('member');
  await owner.locator('#security-password').fill(password);
  await owner.getByRole('button',{name:'Create user',exact:true}).click();
  await owner.getByText('member can now sign in and chat with Aspen.').waitFor();
  const page = await browser.newPage({viewport:{width:1388,height:1000}});
  const errors = [];
  page.setDefaultTimeout(8000);
  page.on('pageerror',error=>errors.push(error.message));
  await page.addInitScript(()=>{window.captureRequests=0;navigator.mediaDevices.getUserMedia=async()=>{window.captureRequests++;throw Error('Unexpected capture');};});
  await page.goto(base + '/daily/');
  await page.locator('#auth-username').fill('member');
  await page.locator('#auth-password').fill(password);
  await page.locator('#auth-sign-in').click();
  return {page,owner,base,errors};
}

test('a new user goes directly from sign-in to sending a message, with no setup or microphone', {skip:!enabled,timeout:50000}, async t=>{
  const {page,errors} = await fixture(t);
  await page.locator('#room-message').fill('A short synthetic greeting');
  await page.locator('#room-send').click();
  const reply = page.getByText('Fixture response: A short synthetic greeting',{exact:true});
  await page.locator('#room-saved-timeline').getByText('Fixture response: A short synthetic greeting',{exact:true}).waitFor();
  assert.equal(await reply.first().isVisible(),true);
  if (process.env.DAILY_SETTINGS_SHOTS) await page.screenshot({path:join(process.env.DAILY_SETTINGS_SHOTS,'FirstChat.png')});
  assert.equal(await page.evaluate(()=>window.captureRequests),0);
  assert.doesNotMatch(await page.locator('body').innerText(),/Presence unverified|Use my approved context|Set up this sign-in|Unlock personal session/i);
  assert.equal(await page.locator('#daily-users').isHidden(),true);
  const menu = page.locator('#session-menu'), trigger = menu.locator('summary').first();
  await trigger.click();
  await menu.getByRole('button',{name:'Someone joined me'}).click();
  await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='true');
  await reply.first().waitFor({state:'hidden'});
  if (!await menu.evaluate(el=>el.open)) await trigger.click();
  await menu.getByRole('button',{name:'Resume private session'}).click();
  await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='false');
  await reply.first().waitFor();
  await page.reload();
  await reply.first().waitFor();
  await page.locator('#room-message').fill('After reloading');
  await page.locator('#room-send:enabled').waitFor();
  assert.deepEqual(errors,[]);
});
