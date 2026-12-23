import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {test} from 'node:test';
import {createLifestreamServer} from '../../server/src/index.ts';
import {isolatedLocalAuthProfile} from '../../server/test/fixtures/local-auth-profile.ts';

test('Assistant preview resizes in place and leaves Voice Debug, privacy and the activity tabs usable', {
  skip: !process.env.PLAYWRIGHT_MODULE, timeout: 50000
}, async t => {
  const mask = process.umask(0o077);
  t.after(() => process.umask(mask));
  const {root, config} = await isolatedLocalAuthProfile(t, 'daily-preview-');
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
  const page = await browser.newPage({viewport:{width:1388,height:900}, colorScheme:'light'});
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

  const stage = page.locator('#activity-panel'), preview = page.locator('#assistant-preview');
  const canvas = preview.locator('canvas'), toggle = page.locator('#toggle-assistant-preview');
  const voice = page.getByRole('tabpanel',{name:'Voice Debug'});
  const tools = page.getByRole('tablist',{name:'Assistant tools'});
  await canvas.waitFor();
  const original = await canvas.elementHandle();
  const fit = () => page.waitForFunction(() => {
    const c = document.querySelector('#assistant-preview canvas');
    return c?.clientHeight > 0 && c.height === c.clientHeight && c.width === c.clientWidth;
  });
  const assertLayout = async (height, expected) => {
    await fit();
    const rect = await preview.boundingBox(), parent = await stage.boundingBox();
    assert.ok(Math.abs(rect.height - expected) < 1, 'Unexpected preview height '+rect.height);
    assert.ok(Math.abs(rect.width - parent.width) < 1);
    assert.ok(Math.abs(rect.height - (await canvas.boundingBox()).height) < 1);
    assert.ok(await original.evaluate(node => node === document.querySelector('#assistant-preview canvas')));
    const button = await toggle.boundingBox();
    assert.ok(button.y+button.height <= rect.y+rect.height && rect.y+rect.height-button.y-button.height <= 12);
    assert.ok(parent.y+parent.height <= height);
    assert.equal(await stage.evaluate(el => el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight), true);
  };
  assert.deepEqual(await tools.getByRole('tab').allTextContents(), ['Voice Debug']);
  await tools.getByRole('tab',{name:'Voice Debug',selected:true}).waitFor();
  await voice.waitFor();
  assert.equal(await voice.locator('#voice-debug').count(),1);
  assert.equal(await toggle.locator('svg').count(), 1);
  await assertLayout(900,300);
  await capture('Preview');
  await toggle.press('Enter');
  await page.getByRole('button',{name:'Collapse Assistant preview',expanded:true}).waitFor();
  assert.equal(await voice.count(),0);
  await assertLayout(900,(await stage.boundingBox()).height);
  assert.ok(await page.locator('#conversation').isVisible());
  await capture('PreviewFull');
  await toggle.press('Space');
  await page.getByRole('button',{name:'Expand Assistant preview',expanded:false}).waitFor();
  await assertLayout(900,300);
  await page.locator('#tab-browser').click();
  assert.equal(await toggle.isVisible(),false);
  assert.equal(await tools.count(),0);
  await page.locator('#tab-assistant').click();
  await voice.waitFor();
  await page.emulateMedia({colorScheme:'dark'});
  await page.setViewportSize({width:390,height:844});
  await page.locator('#show-activity').click();
  await assertLayout(844,844/3);
  await capture('PreviewNarrow');
  await page.setViewportSize({width:320,height:568});
  await assertLayout(568,208);
  await page.locator('#presence').click();
  const popover = await page.locator('.session-popover').boundingBox();
  const narrow = await stage.boundingBox();
  assert.ok(popover.x >= narrow.x && popover.x+popover.width <= narrow.x+narrow.width);
  await page.locator('#presence').click();
  await page.setViewportSize({width:390,height:844});
  await toggle.click();
  await assertLayout(844,(await stage.boundingBox()).height);
  await toggle.click();
  await page.setViewportSize({width:667,height:375});
  await assertLayout(375,Math.max(132,(await stage.boundingBox()).height-128));
  await voice.evaluate(el => {
    const content = document.createElement('div');
    content.textContent = 'Test details '.repeat(400);
    el.append(content);
    el.scrollTop = 200;
  });
  assert.ok(await voice.evaluate(el => el.scrollTop > 0 && el.clientWidth >= el.scrollWidth));
  await voice.evaluate(el => { el.lastElementChild.remove(); el.scrollTop = 0; });
  await capture('PreviewShort');
  await page.locator('#presence').click();
  await page.getByRole('button',{name:'Someone joined me'}).waitFor();
  assert.equal(await page.evaluate(() => window.captureRequests),0);
  assert.deepEqual(errors,[]);
});
