// Disclosure selection changes only this authenticated logical session.
(() => {
  const panel = document.createElement('section');
  panel.className = 'card'; panel.id = 'session-context-panel'; panel.hidden = true;
  panel.innerHTML = `<h2>Conversation privacy</h2>
    <label for="session-audience">Personal details in replies</label>
    <select id="session-audience">
      <option value="authenticatedSession">Use my saved preferences</option>
      <option value="unknown">Keep replies general</option>
    </select>
    <div class="actions"><button id="session-context-apply" type="button">Save</button></div>
    <p id="session-feedback" role="status"></p>
    <details><summary>Technical details</summary>
      <p id="session-context-status"></p>
      <button id="session-context-refresh" type="button" class="secondary">Reload details</button>
      <pre id="session-context-details" class="context-inspector"></pre>
    </details>`;
  document.querySelector('#authentication-panel')?.after(panel);
  const get = id => panel.querySelector('#' + id);
  let revision = null, mode = 'text', epoch = 0;
  const bindingKey=()=>{const key='lifestream.endpoint-key.v1';let value=localStorage.getItem(key);if(!value){value=crypto.randomUUID();localStorage.setItem(key,value);}return value;};
  const render = value => {
    if(value.ended)get('session-feedback').textContent='This conversation has ended. Sign in again to start another here.';
    revision = value.revision;get('session-context-apply').disabled=!!value.ended;get('session-audience').disabled=!!value.ended;
    mode = value.endpoint?.inputModalities.includes('audio') ? 'audio' : 'text';
    get('session-audience').value = value.endpoint?.privacyClass === 'personal' ? 'authenticatedSession' : 'unknown';
    get('session-context-status').textContent = value.ended?'This conversation has ended. Sign in again to start a different conversation here.':`Session revision ${revision} · ${value.endpoint?.privacyClass === 'personal' ? 'Approved context allowed in this authenticated session' : 'Unknown audience: private context withheld'}. Physical speaker identity remains unverified.`;
    get('session-context-details').textContent = JSON.stringify({ runtimeSelfContext: value.runtimeSelfContext, limitations: value.limitations }, null, 2);
  };
  const refresh = async () => {
    const ticket = epoch, value = await window.lifestreamAuth.request('/api/runtime/v1/session-context');
    if (ticket === epoch) render(value);
  };
  const run = fn => async () => {
    const ticket=epoch;
    try { await fn(); }
    catch {
      if (ticket!==epoch)return;
      get('session-feedback').textContent='Could not update your privacy settings. Check your connection and try again.';
      if(fn!==refresh)await refresh().catch(()=>{});
    }
  };
  get('session-context-refresh').onclick = run(refresh);
  get('session-context-apply').onclick = run(async () => {
    if (revision === null) throw new Error('Current session state is unavailable.');
    const ticket = epoch;
    const value = await window.lifestreamAuth.request('/api/runtime/v1/session-context', { expectedRevision: revision, bindingKey: bindingKey(), mode, audienceScope: get('session-audience').value }, true);
    if (ticket !== epoch) return;
    render(value);
    get('session-feedback').textContent = 'Saved.';
    window.dispatchEvent(new CustomEvent('lifestream-session-context'));
  });
  const authChanged = () => {
    epoch++; revision = null; mode = 'text'; get('session-feedback').textContent='';
    get('session-context-details').textContent = ''; get('session-context-status').textContent = '';
    panel.hidden = window.lifestreamAuth.mode !== 'local-password' || !window.lifestreamAuth.session;
    if (!panel.hidden) void run(refresh)();
  };
  get('session-audience').onchange=()=>{get('session-feedback').textContent='';};
  window.addEventListener('lifestream-auth', authChanged);
  window.addEventListener('lifestream-session-context',run(refresh));
  void window.lifestreamAuth.ready.then(authChanged);
})();
