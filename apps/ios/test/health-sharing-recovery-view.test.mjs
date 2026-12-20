import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import test from 'node:test';

const web = new URL('../web/', import.meta.url);
const assets = new Map([
  ['/', ['index.html', 'text/html']], ['/app.css', ['app.css', 'text/css']],
  ['/health-sharing.js', ['health-sharing.js', 'text/javascript']],
  ['/settings-navigation.js', ['settings-navigation.js', 'text/javascript']]
]);

async function mount() {
  const {createHealthSharingView} = await import('/health-sharing.js');
  const {createSettingsNavigation} = await import('/settings-navigation.js');
  const el = id => document.getElementById(id);
  for (const id of ['session-panel', 'settings-pane', 'health-inventory-panel']) el(id).hidden = false;
  createSettingsNavigation().home();
  let owner = {key:'private-phone/a', assistantId:'a'};
  const inputs = [];
  const store = id => 'test.phone.health.' + id;
  const read = id => JSON.parse(sessionStorage.getItem(store(id))) ??
    {state:'ready', desiredEnabled:false, effectiveEnabled:false, revision:0};
  const write = (id, value) => { sessionStorage.setItem(store(id), JSON.stringify(value)); return value; };
  const native = new Proxy({
    async healthSharingIntent(input) {
      inputs.push(input);
      if (input.assistantId !== owner.assistantId) throw Error('Wrong Assistant');
      const current = read(input.assistantId);
      if (input.action === 'status') return current;
      const next = write(input.assistantId, {state:'pending', desiredEnabled:input.enabled,
        effectiveEnabled:current.effectiveEnabled, revision:current.revision + 1});
      return next;
    }
  }, { get(object, method) {
    if (method in object) return object[method];
    return () => { inputs.push({unexpected:method}); throw Error('Settings called the old multi-step setup'); };
  }});
  const view = createHealthSharingView({panel:el('health-inventory-panel'), toggle:el('share-health'),
    note:el('health-sharing-note'), native, owner:() => owner});
  window.trial = {inputs,
    // Server acceptance and delivery of newly collected records are independent in this fixture.
    accept() {
      const value = read(owner.assistantId);
      write(owner.assistantId, {...value, state:'ready', effectiveEnabled:value.desiredEnabled});
      return view.refresh();
    },
    selectOther() {
      view.invalidate();
      owner = {key:'private-phone/b', assistantId:'b'};
      return view.refresh();
    }
  };
}

async function openSettings(t) {
  const {chromium} = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
  const browser = await chromium.launch({channel:'chrome', headless:true});
  t.after(() => browser.close());
  const page = await browser.newPage({viewport:{width:390, height:844}});
  await page.route('http://health.test/**', async route => {
    const asset = assets.get(new URL(route.request().url()).pathname);
    if (!asset) return route.fulfill({status:204});
    return route.fulfill({contentType:asset[1], body:await readFile(new URL(asset[0], web))});
  });
  await page.goto('http://health.test/');
  await page.evaluate(mount);
  const open = () => page.locator('#health-inventory-panel summary').click();
  await open();
  const toggle = page.getByRole('switch', {name:'Sync and share Health records with my Assistant'});
  await toggle.waitFor();
  return {page, open, toggle, note:page.locator('#health-sharing-note')};
}

test('one switch stays usable while syncing is idle, with access visible as soon as the preference is accepted', async t => {
  const {page, toggle, note} = await openSettings(t);
  assert.equal(await page.locator('#health-inventory-panel input').count(), 1);
  await toggle.evaluate(el => el.dispatchEvent(new Event('change', {bubbles:true})));
  assert.ok(await page.evaluate(() => window.trial.inputs.every(input => input.action === 'status')));
  await toggle.click();
  await note.getByText(/Waiting for Lifestream to confirm Assistant access/).waitFor();
  assert.equal(await toggle.isChecked(), true);
  assert.equal(await toggle.isEnabled(), true);
  await page.evaluate(() => window.trial.accept());
  await note.getByText(/Your Assistant can use synced records in private chat/).waitFor();
  const changed = await page.evaluate(() => window.trial.inputs.filter(input => input.action !== 'status'));
  assert.deepEqual(changed, [{action:'set', assistantId:'a', enabled:true}]);
});

test('pending On survives closing Settings and a full reload; returning does not rerun setup', async t => {
  const {page, open, toggle, note} = await openSettings(t);
  await toggle.click();
  await page.locator('#settings-back').click();
  await open();
  await note.getByText(/Waiting for Lifestream/).waitFor();
  assert.equal(await toggle.isChecked(), true);
  await page.reload();
  await page.evaluate(mount);
  await open();
  await note.getByText(/Waiting for Lifestream/).waitFor();
  assert.equal(await toggle.isEnabled(), true);
  assert.equal(await toggle.isChecked(), true);
  assert.ok(await page.evaluate(() => window.trial.inputs.every(input => input.action === 'status')));
  await page.evaluate(() => window.trial.accept());
  await note.getByText(/^On\./).waitFor();
});

test('the user can turn Off during setup and changing Assistant reads the new scope', async t => {
  const {page, toggle, note} = await openSettings(t);
  await toggle.click();
  await toggle.click();
  await page.evaluate(() => window.trial.accept());
  await note.getByText(/^Off\./).waitFor();
  assert.equal(await toggle.isChecked(), false);
  await toggle.click();
  await page.evaluate(() => window.trial.accept());
  await note.getByText(/^On\./).waitFor();
  await page.evaluate(() => window.trial.selectOther());
  await note.getByText(/^Off\./).waitFor();
  assert.equal(await toggle.isChecked(), false);
  const writes = await page.evaluate(() => window.trial.inputs.filter(input => input.action !== 'status'));
  assert.deepEqual(writes.map(input => [input.assistantId, input.enabled]), [['a',true], ['a',false], ['a',true]]);
});
