// Only generic labels cross into the Conversation UI. Never read notification tokens here.
export function installReminderNotifications({native, owner, cards, settings, permission, enable, disable, conversation}) {
  let binding = null, generation = 0, timer = null, chain = Promise.resolve();
  const displayed = new Map(), receipted = new Set(), receiving = new Set();
  const current = () => owner()?.key === binding?.key && !!binding && !document.hidden;
  function clear() {
    generation++;
    if (binding) void native.reminderUpdate({operation:'invalidate'}).catch(() => {});
    clearTimeout(timer);
    binding = null;
    displayed.clear(); receipted.clear(); receiving.clear(); cards.replaceChildren();
    permission.textContent = '';
  }
  function apply(snapshot, ticket) {
    if (!current() || generation !== ticket) return;
    const authorized = ['authorized', 'provisional', 'ephemeral'].includes(snapshot.permission);
    const permissionLabels = {authorized:'Allowed', provisional:'Quiet delivery', ephemeral:'Temporary delivery', denied:'Off in iOS Settings', notDetermined:'Not requested'};
    permission.textContent = 'iOS notifications: ' + (permissionLabels[snapshot.permission] || 'Unavailable') +
      (snapshot.enabled ? snapshot.pushReady ? '. This phone is registered for server push.' : '. Server push is unavailable.' : '. Phone reminders are off.');
    enable.disabled = snapshot.permission === 'denied' || (snapshot.enabled && authorized);
    disable.disabled = !snapshot.enabled;
    if (!Array.isArray(snapshot.activeKeys) || !Array.isArray(snapshot.cards)) return;
    const active = new Set(snapshot.activeKeys);
    for (const [key,node] of displayed) if (!active.has(key)) {
      node.remove(); displayed.delete(key); receipted.delete(key); receiving.delete(key);
    }
    for (const card of snapshot.cards) {
      if (!active.has(card.key)) continue;
      if (card.delivered) receipted.add(card.key); else receipted.delete(card.key);
      if (displayed.has(card.key)) continue;
      const row = document.createElement('article'), label = document.createElement('p');
      label.textContent = 'A personal reminder is ready.';
      const button = document.createElement('button');
      button.type = 'button'; button.textContent = 'Dismiss reminder';
      button.onclick = () => { if (generation === ticket && current()) void perform('dismiss', card.key); };
      row.append(label, button); cards.append(row); displayed.set(card.key,row);
    }
    if (conversation.hidden || !cards.getClientRects().length) return;
    for (const [key,node] of displayed) {
      if (receipted.has(key) || receiving.has(key)) continue;
      receiving.add(key);
      requestAnimationFrame(() => requestAnimationFrame(async () => {
        try {
          const box = node.getBoundingClientRect();
          const visible = box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight && box.right > 0 && box.left < innerWidth;
          if (current() && ticket === generation && node.isConnected && !conversation.hidden && visible) {
            await perform('shown',key);
          }
        } finally { if (ticket === generation) receiving.delete(key); }
      }));
    }
  }
  function perform(operation, key) {
    const ticket = generation, bound = binding;
    const task = chain.then(async () => {
      if (!bound || !current() || ticket !== generation) return false;
      try {
        const result = await native.reminderUpdate({operation, assistantId:bound.assistantId, endpointId:bound.endpointId, principalId:bound.principalId, sessionId:bound.sessionId, ...(key ? {key} : {})});
        if (ticket !== generation || !current()) return false;
        if (operation === 'shown' && Array.isArray(result.cards) && !result.cards.some(card => card.key === key && !card.delivered)) receipted.add(key);
        apply(result, ticket);
        return true;
      } catch { if (ticket === generation) permission.textContent = 'Reminder status unavailable. This phone will retry.'; return false; }
    });
    chain = task.catch(() => false);
    return task;
  }
  function schedule() {
    clearTimeout(timer);
    if (binding && !document.hidden) timer = setTimeout(async () => { await perform('poll'); schedule(); }, 3000);
  }
  function sync() {
    const next = owner();
    if (next?.key === binding?.key) return;
    clear();
    if (!next || !native.reminderUpdate) return;
    binding = next; void perform('poll'); schedule();
  }
  enable.onclick = event => { if (event.isTrusted) void perform('enable'); };
  disable.onclick = event => { if (event.isTrusted) void perform('disable'); };
  settings.addEventListener('toggle', () => { if (settings.open) void perform('poll'); });
  return {
    sync, wake:() => { if (current()) void perform('poll'); },
    async revoke() {
      const old = binding;
      clear();
      if (!old) return;
      await chain;
      try { await native.reminderUpdate({operation:'revoke',assistantId:old.assistantId,endpointId:old.endpointId,principalId:old.principalId,sessionId:old.sessionId}); } catch { /* Sign-out must still work offline. */ }
    },
    clear
  };
}
