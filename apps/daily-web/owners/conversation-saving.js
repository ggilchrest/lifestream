const policyPath = '/api/runtime/v1/conversation-retention';

function sameOwner(left, right) {
  return !!left && !!right && left.key === right.key && left.history === right.history;
}

function validProjection(value, owner) {
  return value?.schemaVersion === '1.0.0' && value.assistantId === owner.assistantId &&
    ['disabled', 'syntheticOnly', 'localUserConsent'].includes(value.mode) &&
    Number.isSafeInteger(value.revision) && value.revision >= 0 &&
    typeof value.enabled === 'boolean' && value.retention === 'untilDeletion' &&
    value.bodyScope === 'textAndTranscripts';
}

export function installDailySavingChoice({root, api, scope, retire, onPending, document:doc, window:win}) {
  root.innerHTML = '<p role="status"></p>' +
    '<button type="button" data-saving-action="stop" aria-controls="daily-saving-confirmation" aria-expanded="false" hidden>Stop saving</button>' +
    '<button type="button" data-saving-action="check" hidden>Check saving status</button>' +
    '<div id="daily-saving-confirmation" data-saving-confirmation role="group" aria-label="Confirm saving change" hidden>' +
    '<p></p><button type="button" data-saving-action="confirm">Stop saving and delete saved text</button>' +
    '<button type="button" data-saving-action="cancel">Cancel</button></div>';
  const action = name => root.querySelector('[data-saving-action="' + name + '"]');
  const notice = root.querySelector('[role="status"]');
  const stop = action('stop'), check = action('check'), confirm = action('confirm');
  const panel = root.querySelector('[data-saving-confirmation]');
  const details = panel.querySelector('p');
  let owner = null, policy = null, confirmation = null, pending = null;
  let uncertain = null, deletion = null, sequence = 0, disposed = false;
  let status = 'Saving status is protected.', canCheck = false;

  const readOwner = () => disposed || doc.hidden || !doc.hasFocus() || !root.isConnected ? null : scope();
  const current = captured => sameOwner(captured, readOwner());
  const canStop = () => policy?.mode === 'localUserConsent' && (policy.enabled || sameOwner(uncertain, owner)) && !pending;
  function render() {
    notice.textContent = status;
    stop.hidden = !canStop();
    check.hidden = !canCheck || !!pending;
    panel.hidden = !confirmation;
    details.textContent = confirmation ? 'Stop saving new messages and delete saved message text and transcripts for this Assistant?' : '';
    stop.setAttribute('aria-expanded', String(!!confirmation));
  }
  function reset(next) {
    sequence++;
    owner = next;
    policy = confirmation = null;
    if (next && !sameOwner(uncertain, next)) uncertain = null;
    if (next && !sameOwner(deletion?.owner, next)) deletion = null;
    canCheck = false;
    status = next ? 'Checking saving status…' : 'Saving status is protected.';
    render();
  }
  function displayPolicy() {
    if (policy.mode === 'localUserConsent' && policy.enabled) {
      status = 'New messages are saved until you delete them.';
    } else if (sameOwner(deletion?.owner, owner) && deletion.revision === policy.revision && !policy.enabled) {
      status = 'Saving is off. Deletion of saved message text was confirmed by the server.';
    } else if (sameOwner(uncertain, owner) && !policy.enabled) {
      status = 'Saving is off. Saved text deletion is unconfirmed.';
    } else {
      status = 'New message text is not saved.';
    }
    canCheck = false;
    render();
  }

  async function refresh() {
    const captured = readOwner();
    if (!captured) {
      reset(null);
      return;
    }
    if (!sameOwner(owner, captured)) reset(captured);
    if (pending) return;
    const read = ++sequence;
    try {
      const value = await api(policyPath + '?assistantId=' + encodeURIComponent(captured.assistantId));
      if (read !== sequence || !current(captured)) return;
      if (!validProjection(value, captured)) throw Error('Invalid saving status.');
      if (confirmation && confirmation.revision !== value.revision) confirmation = null;
      policy = value;
      displayPolicy();
    } catch {
      if (read !== sequence || !current(captured)) return;
      policy = confirmation = null;
      status = 'Saving status could not be checked.';
      canCheck = true;
      render();
    }
  }
  stop.onclick = event => {
    if (!event.isTrusted || !canStop() || !current(owner)) return;
    confirmation = {owner, revision:policy.revision};
    render();
    confirm.focus?.();
  };
  action('cancel').onclick = event => {
    if (!event.isTrusted || !confirmation) return;
    confirmation = null;
    render();
    stop.focus?.();
  };
  check.onclick = event => {
    if (event.isTrusted && !pending) return refresh();
  };
  confirm.onclick = async event => {
    const choice = confirmation;
    if (!event.isTrusted || !choice || !canStop() || choice.revision !== policy.revision || !current(choice.owner)) return;
    sequence++;
    pending = choice;
    const commandSequence = sequence;
    confirmation = deletion = null;
    uncertain = choice.owner;
    canCheck = false;
    status = 'Stopping saving…';
    onPending(true);
    render();
    try {
      retire(choice.owner);
      const value = await api(policyPath, {method:'POST', body:JSON.stringify({
        schemaVersion:'1.0.0', operation:'set', assistantId:choice.owner.assistantId, expectedRevision:choice.revision,
        enabled:false, retention:'untilDeletion', bodyScope:'textAndTranscripts',
      })});
      if (sequence !== commandSequence || !current(choice.owner)) return;
      if (!validProjection(value, choice.owner) || value.mode !== 'localUserConsent' || value.enabled ||
          value.revision !== choice.revision + 1 || value.logicalDeletionOnly !== true) throw Error('Withdrawal was not confirmed.');
      retire(choice.owner);
      uncertain = null;
      policy = value;
      deletion = {owner:choice.owner, revision:value.revision};
      displayPolicy();
    } catch {
      if (sequence !== commandSequence || !current(choice.owner)) return;
      policy = null;
      status = 'Stopping saving was not confirmed. Check the current saving status before trying again.';
      canCheck = true;
    } finally {
      if (pending === choice) {
        pending = null;
        onPending(false);
        if (sequence !== commandSequence || !current(choice.owner)) void refresh();
        else render();
      }
    }
  };
  const events = ['lifestream-auth', 'lifestream-assistant', 'lifestream-user-context', 'lifestream-effective-subject',
    'lifestream-audience', 'lifestream-session-context', 'lifestream-shell-scope', 'focus', 'blur'];
  for (const name of events) win.addEventListener(name, refresh);
  doc.addEventListener('visibilitychange', refresh);
  win.addEventListener('pagehide', () => {
    disposed = true;
    reset(null);
    for (const name of events) win.removeEventListener(name, refresh);
    doc.removeEventListener('visibilitychange', refresh);
  }, {once:true});
  render();
  void refresh();
}
