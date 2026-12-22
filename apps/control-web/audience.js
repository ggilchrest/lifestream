// Administration does not require a conversation or a declaration of solitude.
// An actual audience restriction, device lock or lost connection still wins.
(() => {
  const root = document.documentElement;
  if (root.dataset.audienceEnforced !== 'true') return;
  const auth = window.lifestreamAuth;
  const panel = document.createElement('section');
  panel.className = 'control-privacy';
  panel.hidden = true;
  panel.setAttribute('aria-label', 'Screen privacy');
  panel.innerHTML = '<span data-audience-status role="status"></span><button type="button" class="secondary" data-audience-shared>Someone joined me</button><button type="button" data-audience-resume>Resume private session</button><a href="/daily/" hidden>Review privacy in Daily</a>';
  document.querySelector('main').prepend(panel);
  const status = panel.querySelector('[data-audience-status]');
  const share = panel.querySelector('[data-audience-shared]');
  const resume = panel.querySelector('[data-audience-resume]');
  const settings = panel.querySelector('a');
  let events, snapshot, epoch = 0, heartbeat = 0, nativeLocked = false, closed = false;
  let lastKey, retry, changing = false, sharePending = false;
  const browser = (create = false) => {
    try {
      const storageKey = 'lifestream.endpoint-key.v1';
      let bindingKey = localStorage.getItem(storageKey);
      if (create && !bindingKey) {
        bindingKey = crypto.randomUUID();
        localStorage.setItem(storageKey, bindingKey);
      }
      const pending = JSON.parse(localStorage.getItem('lifestream.personal-session.pending-locks.v1') ?? '[]');
      return {bindingKey, pendingLock: !Array.isArray(pending) || pending.length !== 0};
    } catch { return {bindingKey:null, pendingLock:true}; }
  };
  const show = (value, reason) => {
    const active = !!auth.session && !document.hidden && !nativeLocked && !closed;
    // An unconfigured conversation has no private runtime access. It need not
    // hide the signed-in administrator's user list and configuration controls.
    const displayOnly = value?.enforced === true && value.classification === 'unknown' &&
      value.basis === 'unavailable' && value.personalSessionState === undefined;
    const allowed = active && !sharePending && !browser().pendingLock &&
      (value?.privateAllowed === true || displayOnly);
    const shared = value?.classification === 'shared';
    root.dataset.audienceProtected = String(!allowed);
    const runtimeReady = allowed && value?.privateAllowed === true && !snapshot?.privateAllowed;
    snapshot = value;
    panel.hidden = !active;
    share.hidden = !allowed && !sharePending;
    share.textContent = sharePending ? 'Retry shared mode' : 'Someone joined me';
    resume.hidden = allowed || !shared || value.basis !== 'manual' || sharePending;
    settings.hidden = allowed || !value || shared || sharePending;
    status.textContent = reason || (allowed ? '' : sharePending ? 'Hidden here. Shared mode could not be confirmed.' :
      shared ? 'Shared mode. Private content is hidden.' : 'This session is locked. Private content is hidden.');
    const key = JSON.stringify([allowed, auth.session?.sessionId]);
    if (key === lastKey && runtimeReady) window.dispatchEvent(new Event('lifestream-session-file-ready'));
    if (key !== lastKey) {
      lastKey = key;
      window.dispatchEvent(new CustomEvent('lifestream-audience', {detail:{privateAllowed:allowed, classification:value?.classification ?? 'unknown'}}));
      if (!allowed) for (const dialog of document.querySelectorAll('dialog[open]')) dialog.close();
    }
  };
  const stop = () => {
    epoch++;
    clearTimeout(retry);
    events?.close();
    events = null;
    heartbeat = 0;
  };
  const unavailable = () => {
    stop();
    show(null,'Reconnecting. Private content is hidden.');
    if (!closed && auth.session && !document.hidden && !nativeLocked) retry = setTimeout(refresh, 2500);
  };
  const refresh = async (operation = 'open') => {
    stop();
    const ticket = epoch, session = auth.session;
    if (!session || document.hidden || nativeLocked || closed) { show(null); return; }
    if (operation === 'share') sharePending = true;
    if (!snapshot || operation === 'share') show(null,'Checking screen privacy…');
    try {
      const value = await auth.request('/api/runtime/v1/audience/desktop',{operation,browser:browser(true)},true);
      if (ticket !== epoch || auth.session !== session) return;
      if (operation === 'start' && value.initialized === true) {
        window.dispatchEvent(new CustomEvent('lifestream-session-context'));
        return;
      }
      if (value.classification === 'shared') sharePending = false;
      show(value);
      heartbeat = performance.now();
      events = window.lifestreamAuthorityTransport.openAudience(null);
      events.onmessage = event => {
        if (ticket !== epoch || auth.session !== session) return;
        try {
          const result = JSON.parse(event.data);
          if (result.classification === 'shared') sharePending = false;
          heartbeat = performance.now();
          show(result);
        } catch { unavailable(); }
      };
      events.onerror = () => { if (ticket === epoch) unavailable(); };
    } catch (error) {
      if (ticket !== epoch) return;
      if (operation === 'resume' && [403,409].includes(error.status)) {
        show(snapshot,'Private mode is unavailable. Review your privacy settings in Daily.');
        settings.hidden = false;
        retry = setTimeout(refresh, 2500);
        return;
      }
      unavailable();
    }
  };
  const change = async operation => {
    if (changing) return;
    changing = true;
    share.disabled = resume.disabled = true;
    try { await refresh(operation); }
    finally { changing = false; share.disabled = resume.disabled = false; }
  };
  share.onclick = () => change('share');
  resume.onclick = () => change('resume');
  let sessionId, inConversation = false;
  const onConversationPage = () => location.hash === '#conversation' && !window.Capacitor?.isNativePlatform?.();
  window.addEventListener('lifestream-control-view', () => {
    const selected = onConversationPage();
    if (selected && !inConversation && auth.session && !changing && !sharePending) void refresh('start');
    inConversation = selected;
  });
  const signedIn = () => {
    const next = auth.session?.sessionId;
    if (next === sessionId) return;
    sessionId = next;
    sharePending = false;
    inConversation = onConversationPage();
    show(null);
    void refresh(inConversation ? 'start' : 'open');
  };
  window.addEventListener('lifestream-auth', signedIn);
  window.addEventListener('lifestream-session-context', () => { show(null); void refresh(); });
  window.addEventListener('storage', event => {
    if (!event.key || event.key === 'lifestream.personal-session.pending-locks.v1') { show(null); void refresh(); }
  });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { stop(); show(null); }
    else void refresh();
  });
  window.lifestreamDesktop?.onPrivacyLock?.(locked => {
    nativeLocked = locked;
    if (locked) { stop(); show(null); }
    else void refresh();
  });
  const timer = setInterval(() => {
    if (heartbeat && (performance.now()-heartbeat > 3000 || snapshot?.expiresAt && Date.parse(snapshot.expiresAt)<=Date.now())) unavailable();
  }, 250);
  window.addEventListener('pagehide', () => { closed = true; stop(); show(null); clearInterval(timer); });
  window.addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
  void auth.ready.then(signedIn);
})();
