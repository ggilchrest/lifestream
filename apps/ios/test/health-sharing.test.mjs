import test from 'node:test';
import assert from 'node:assert/strict';
import {createHealthSharingView} from '../web/health-sharing.js';

const saved = (desiredEnabled, effectiveEnabled, revision, state = 'ready', reason) =>
  ({state, desiredEnabled, effectiveEnabled, revision, reason});
const off = saved(false, false, 0);
const on = saved(true, true, 1);
const settled = () => new Promise(resolve => setImmediate(resolve));

function held() {
  let deliver;
  const result = new Promise(resolve => { deliver = resolve; });
  return {result, deliver};
}

function screen(t, bridge) {
  const panel = Object.assign(new EventTarget(), {open:true, closest:() => null});
  let change;
  const toggle = {addEventListener(name, listener) { if (name === 'change') change = listener; }}, note = {};
  let owner = {key:'phone/a', assistantId:'a'};
  const inputs = [];
  const view = createHealthSharingView({panel, toggle, note, owner:() => owner, native:{
    async healthSharingIntent(input) { inputs.push(input); return bridge(input); }
  }});
  t.after(view.invalidate);
  return {panel, toggle, note, inputs, ...view,
    choose(enabled) { toggle.checked = enabled; void change({isTrusted:true}); },
    select(next) { view.invalidate(); owner = next; return view.refresh(); }};
}

test('one local write records the tap and the switch remains usable before acknowledgment', async t => {
  const first = held(), second = held();
  const ui = screen(t, input => input.action === 'status' ? off : input.enabled ? first.result : second.result);
  await ui.refresh();
  ui.choose(true);
  assert.equal(ui.toggle.checked, true);
  assert.equal(ui.toggle.disabled, false);
  ui.choose(false);
  second.deliver(saved(false, false, 2));
  await settled();
  first.deliver(on);
  await settled();
  assert.equal(ui.toggle.checked, false);
  assert.match(ui.note.textContent, /^Off\./);
  assert.deepEqual(ui.inputs, [
    {action:'status', assistantId:'a'}, {action:'set', assistantId:'a', enabled:true}, {action:'set', assistantId:'a', enabled:false}
  ]);
});

test('pending access is distinct from effective access and a late read cannot undo the tap', async t => {
  const oldStatus = held();
  let reads = 0;
  const ui = screen(t, input => input.action === 'set' ? saved(true, false, 1, 'pending') : ++reads === 1 ? off : oldStatus.result);
  await ui.refresh();
  const oldRead = ui.refresh();
  ui.choose(true);
  await settled();
  oldStatus.deliver(off);
  await oldRead;
  assert.equal(ui.toggle.checked, true);
  assert.match(ui.note.textContent, /Waiting for Lifestream to confirm Assistant access/);
});

test('the last applied revision wins when refresh returns an obsolete snapshot', async t => {
  let current = saved(false, false, 3);
  const ui = screen(t, () => current);
  await ui.refresh();
  current = saved(true, true, 2);
  await ui.refresh();
  assert.equal(ui.toggle.checked, false);
  assert.match(ui.note.textContent, /^Off\./);
});

test('a confirmation event during the local save is read as soon as that save returns', async t => {
  const write = held();
  let status = off;
  const ui = screen(t, input => input.action === 'set' ? write.result : status);
  await ui.refresh();
  ui.choose(true);
  status = on;
  await ui.refresh();
  write.deliver(saved(true, false, 1, 'pending'));
  await settled();
  assert.match(ui.note.textContent, /^On\./);
  assert.equal(ui.inputs.filter(input => input.action === 'set').length, 1);
});

test('a late result from a prior private session or Assistant cannot reappear', async t => {
  const old = held();
  const ui = screen(t, input => input.assistantId === 'a' ? old.result : off);
  const outstanding = ui.refresh();
  await ui.select({key:'phone/b', assistantId:'b'});
  old.deliver(on);
  await outstanding;
  assert.equal(ui.toggle.checked, false);
  await ui.select(null);
  assert.equal(ui.toggle.hidden, true);
  ui.choose(true);
  assert.ok(ui.inputs.every(input => input.action === 'status'));
});

test('an upload permission issue preserves confirmed access to saved records', async t => {
  let current = saved(true, true, 4, 'actionRequired', 'healthkit_action_required');
  const ui = screen(t, () => current);
  await ui.refresh();
  assert.equal(ui.toggle.checked, true);
  assert.equal(ui.toggle.disabled, false);
  assert.match(ui.note.textContent, /can use synced records.*Apple Health permissions/);
  current = saved(null, null, 0, 'unavailable', 'private_context_required');
  await ui.refresh();
  assert.equal(ui.toggle.hidden, true);
  assert.match(ui.note.textContent, /private phone session/);
});

test('a confirmed revocation after a saved On shows Off and accepts a fresh single tap', async t => {
  const ui = screen(t, input => input.action === 'set' ? saved(true, true, 9) : saved(true, false, 8));
  await ui.refresh();
  assert.equal(ui.toggle.checked, false);
  assert.match(ui.note.textContent, /^Off\./);
  ui.choose(true);
  await settled();
  assert.equal(ui.toggle.checked, true);
  assert.match(ui.note.textContent, /^On\./);
  assert.equal(ui.inputs.filter(input => input.action === 'set').length, 1);
});

test('a new private phone can set a choice while its first server snapshot is pending', async t => {
  const ui = screen(t, input => input.action === 'set' ? saved(true, null, 1, 'pending') : saved(null, null, 0, 'pending'));
  await ui.refresh();
  assert.equal(ui.toggle.hidden, false);
  assert.equal(ui.toggle.disabled, false);
  assert.doesNotMatch(ui.note.textContent, /^Off\./);
  ui.choose(true);
  await settled();
  assert.equal(ui.toggle.checked, true);
  assert.match(ui.note.textContent, /Waiting/);
});

test('unreadable private storage, malformed snapshots, and failed local writes never assert a grant', async t => {
  let result = saved(null, null, 0, 'unavailable', 'protected_storage_unavailable');
  const ui = screen(t, input => {
    if (input.action === 'set') throw Error('fixture failure');
    return result;
  });
  await ui.refresh();
  assert.equal(ui.toggle.disabled, true);
  result = {state:'ready', desiredEnabled:true, effectiveEnabled:'yes', revision:0};
  await ui.refresh();
  assert.equal(ui.toggle.hidden, true);
  result = off;
  await ui.refresh();
  ui.choose(true);
  await settled();
  assert.equal(ui.toggle.checked, false);
  assert.equal(ui.toggle.disabled, false);
  assert.match(ui.note.textContent, /could not save/);
});
