const pendingCheckMs = 2500;
const states = new Set(['ready', 'pending', 'actionRequired', 'unavailable']);
const reasons = new Map([
  ['private_context_required', 'Open your private phone session to change Health sharing.'],
  ['scope_ineligible', 'Health sharing is unavailable for this Assistant in the current phone session.'],
  ['protected_storage_unavailable', 'This phone cannot read its saved Health setting right now.'],
  ['ambiguous_health_source', 'Lifestream found more than one Health source for this phone.'],
  ['healthkit_unavailable', 'Apple Health is unavailable on this phone.'],
  ['healthkit_action_required', 'Check Apple Health permissions for new records.'],
  ['feed_blocked', 'New records cannot sync yet.']
]);

function validSnapshot(value) {
  return value && states.has(value.state) && Number.isSafeInteger(value.revision) && value.revision >= 0 &&
    [value.desiredEnabled, value.effectiveEnabled].every(flag => flag === null || typeof flag === 'boolean');
}

function settingText({state, desiredEnabled, effectiveEnabled, reason}) {
  if (state === 'unavailable') return reasons.get(reason) ?? 'The Health setting is unavailable in this session.';
  if (state === 'actionRequired') {
    const access = effectiveEnabled === true ? 'Your Assistant can use synced records in private chat.'
      : effectiveEnabled === false ? 'Assistant access is off.' : 'Assistant access has not been confirmed.';
    return access + ' ' + (reasons.get(reason) ?? 'Open your private phone session to check this setting.');
  }
  let access;
  if (state === 'pending' && desiredEnabled === true && effectiveEnabled !== true) {
    access = 'On for this phone. Waiting for Lifestream to confirm Assistant access.';
  } else if (state === 'pending' && desiredEnabled === false && effectiveEnabled !== false) {
    access = 'Off for this phone. Waiting for Lifestream to confirm that access is off.';
  } else if (effectiveEnabled === true) {
    access = 'On. Your Assistant can use synced records in private chat. New records sync when you open Lifestream.';
  } else if (effectiveEnabled === false) {
    access = 'Off. Your Assistant cannot use these Health records in private chat.';
  } else {
    access = 'Checking the saved setting. You can choose whether to sync and share now.';
  }
  return access;
}

export function createHealthSharingView({panel, toggle, note, native, owner}) {
  let generation = 0;
  let localSave;
  let refreshAfterSave = false;
  let snapshot;
  let timer;

  function isVisible() {
    return panel.open && !panel.closest('[hidden]');
  }

  function current(ticket, identity) {
    return ticket === generation && isVisible() && owner()?.key === identity.key;
  }

  function unavailable(message) {
    toggle.hidden = true;
    toggle.disabled = true;
    toggle.checked = false;
    note.textContent = message;
  }

  function invalidate() {
    generation++;
    clearTimeout(timer);
    localSave = null;
    refreshAfterSave = false;
    snapshot = null;
    unavailable('');
  }

  function scheduleCheck() {
    clearTimeout(timer);
    timer = setTimeout(refresh, pendingCheckMs);
  }

  function render(value) {
    if (!validSnapshot(value)) {
      unavailable('This phone could not read the Health setting.');
      return;
    }
    // Native returns revision zero when the private scope is unavailable.
    if (value.state === 'unavailable') {
      snapshot = null;
      unavailable(settingText(value));
      return;
    }
    if (snapshot && value.revision < snapshot.revision) {
      scheduleCheck();
      return;
    }
    snapshot = value;
    const choice = value.state === 'ready' ? value.effectiveEnabled : value.desiredEnabled ?? value.effectiveEnabled;
    toggle.checked = choice === true;
    toggle.hidden = value.state === 'ready' && choice === null;
    toggle.disabled = toggle.hidden;
    const message = settingText(value);
    if (note.textContent !== message) note.textContent = message;
    if (value.state === 'pending') scheduleCheck();
  }

  async function refresh() {
    if (!isVisible()) return;
    if (localSave) {
      refreshAfterSave = true;
      return;
    }
    clearTimeout(timer);
    const ticket = ++generation;
    const identity = owner();
    if (!identity?.assistantId) {
      unavailable('Select an Assistant in your private phone session to use Health sharing.');
      return;
    }
    try {
      const value = await native.healthSharingIntent({action:'status', assistantId:identity.assistantId});
      if (current(ticket, identity)) render(value);
    } catch {
      if (current(ticket, identity)) unavailable('This phone could not read the Health setting.');
    }
  }

  toggle.addEventListener('change', async event => {
    const identity = owner();
    if (!event.isTrusted || !identity?.assistantId || !isVisible() || toggle.disabled) return;
    clearTimeout(timer);
    const ticket = ++generation;
    const desired = toggle.checked;
    localSave = ticket;
    note.textContent = 'Saving your choice on this phone…';
    try {
      // The native owner persists the choice before replying. Uploads have a separate lifecycle.
      const value = await native.healthSharingIntent({action:'set', assistantId:identity.assistantId, enabled:desired});
      if (current(ticket, identity)) render(value);
    } catch {
      if (!current(ticket, identity)) return;
      // A preceding tap may already have been saved even if this one failed.
      const saved = await native.healthSharingIntent({action:'status', assistantId:identity.assistantId}).catch(() => null);
      if (!current(ticket, identity)) return;
      if (validSnapshot(saved)) render(saved);
      else unavailable('This phone could not read the saved Health setting.');
      if (validSnapshot(saved) && saved.desiredEnabled !== desired && !toggle.disabled) {
        note.textContent = 'This phone could not save your choice. Try the switch again.';
      }
    } finally {
      if (localSave === ticket) {
        localSave = null;
        if (refreshAfterSave) {
          refreshAfterSave = false;
          void refresh();
        }
      }
    }
  });

  panel.addEventListener('toggle', () => { if (panel.open) void refresh(); else invalidate(); });
  return {invalidate, refresh};
}
