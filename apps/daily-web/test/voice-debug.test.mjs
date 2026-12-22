import {savedVoiceFixture} from '../../server/test/saved-voice-fixture.ts';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {test} from 'node:test';
import {createLifestreamServer} from '../../server/src/index.ts';
import {isolatedLocalAuthProfile} from '../../server/test/fixtures/local-auth-profile.ts';

test('Voice Debug displays only actual VoxCPM2 requests for this private desktop, then clears on privacy change', {
  skip: !process.env.PLAYWRIGHT_MODULE, timeout: 50000
}, async t => {
  const mask = process.umask(0o077);
  t.after(() => process.umask(mask));
  const {root, config} = await isolatedLocalAuthProfile(t, 'daily-speech-request-');
  const provider=await savedVoiceFixture();
  t.after(provider.close);
  config.providers.tts='voxcpm';
  config.ttsProfile=provider.profile;
  const installerToken = randomUUID();
  const app = createLifestreamServer({
    config, localAuth:{stateDirectory:join(root,'auth'), installerToken},
    historyRetention:{mode:'localUserConsent',retention:'untilDeletion',journalInitialization:'initializeEmpty'},
    historyStateRoot:root, audiencePrivacy:{sourceIds:[]}, sessionEnvironmentId:randomUUID()
  });
  await app.start();
  let browser;
  t.after(async () => { await browser?.close(); await app.shutdown(); });
  const {chromium} = await import(process.env.PLAYWRIGHT_MODULE);
  browser = await chromium.launch({channel:'chrome',headless:true});
  const base = 'http://127.0.0.1:' + app.address().port;
  const page = await browser.newPage({viewport:{width:1388,height:900}, colorScheme:'dark'});
  const errors = [];
  page.on('pageerror', error => { errors.push(error.message); t.diagnostic(error.message); });
  page.setDefaultTimeout(8000);
  const capture = async name => {
    if (process.env.DAILY_SETTINGS_SHOTS) await page.screenshot({path:join(process.env.DAILY_SETTINGS_SHOTS, name+'.png')});
  };
  await page.addInitScript(() => {
    window.captureRequests = 0;
    navigator.mediaDevices.getUserMedia = async () => { window.captureRequests++; throw Error('Unexpected capture'); };
  });
  await page.goto(base + '/control/security.html');
  await page.waitForFunction(() => window.lifestreamAuth?.mode==='local-password');
  const post = (path, body) => page.evaluate(({path,body}) => window.lifestreamAuth.request(path,body,true),{path,body});
  await post('/api/auth/v1/setup',{username:'synthetic-owner',password:randomUUID(),installerToken});
  await page.reload();
  await page.waitForFunction(() => !!window.lifestreamAuth.session);
  const {assistantId, profile} = await post('/api/admin/v1/assistants',{displayName:'Aspen'});
  await post('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:profile.profileId,expectedActiveRevision:null});
  await page.goto(base + '/daily/');
  await page.locator('#room-message:enabled').waitFor();

  const panel=page.locator('#voice-debug');
  await panel.getByText('No speech requests yet').waitFor();
  await page.locator('#room-message').fill('Hello there!');
  await page.locator('#room-send').click();
  await page.locator('#room-saved-timeline').getByText('Fixture response: Hello there!',{exact:true}).waitFor();
  assert.equal(await panel.locator('code').count(),0);
  await page.locator('#room-saved-timeline li[data-speaker=assistant]').hover();
  await page.getByRole('button',{name:'Read aloud',exact:true}).click();
  await panel.locator('code').first().waitFor();
  const check=async (request)=>{
    const {deliveryMode,urgency,pace,energy}=request.delivery;
    const expected={text:request.text,delivery:{deliveryMode,urgency,pace,energy}};
    assert.equal(await panel.locator('code').first().textContent(),JSON.stringify(expected,null,2));
    assert.ok(await panel.locator('.vox-key').count()>=5);
    assert.ok(await panel.locator('.vox-number').count()>=2);
    assert.ok(await panel.locator('.vox-string').count()>=3);
  };
  await check(provider.requests[0]);
  await page.getByRole('button',{name:'Read aloud',exact:true}).waitFor();
  await capture('VoiceDebugDaily');
  await page.locator('#open-settings').click();
  await page.locator('#open-assistants').click();
  await page.locator('.assistant-voice summary').click();
  const count=provider.requests.length;
  await page.getByRole('button',{name:'Preview current voice'}).click();
  await page.locator('[data-current-voice-preview]').getByText(/finished locally/).waitFor();
  await page.getByRole('button',{name:'Close settings'}).click();
  await panel.getByText('Voice preview',{exact:true}).waitFor();
  await check(provider.requests[count]);
  assert.equal(await page.evaluate(()=>window.captureRequests),0);
  await page.locator('#presence').click();
  await page.getByRole('button',{name:'Someone joined me'}).click();
  await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='true');
  assert.equal(await panel.locator('code').count(),0);
  assert.equal((await panel.textContent()).includes(provider.requests[count].text),false);
  assert.deepEqual(errors,[]);
});
