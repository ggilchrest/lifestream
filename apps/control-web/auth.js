(() => {
  const state = { mode: 'unknown', session: null, ready: null };
  const panel = document.createElement('section'); panel.className = 'card'; panel.id = 'authentication-panel';
  panel.innerHTML = '<h2>Local sign-in</h2><form id="auth-form" novalidate><label>Account name<input id="auth-username" autocomplete="username" minlength="3" maxlength="64"></label><label><span id="auth-password-label">Password</span><input id="auth-password" type="password" autocomplete="current-password"></label><label id="auth-totp-label">Authenticator code (six digits, if enrolled)<input id="auth-totp" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}"></label><label id="auth-installer-label">Installer setup token<input id="auth-installer-token" type="password" autocomplete="off"></label><div class="actions"><button id="auth-sign-in" type="submit">Sign in</button><button id="auth-setup" type="button">Enroll first Owner</button><button id="auth-recover" type="button" class="quiet">Recover Owner</button></div><label id="auth-recovery-label" hidden>One recovery code<input id="auth-recovery-code" type="password" autocomplete="off"></label><button id="auth-recovery-cancel" type="button" class="quiet" hidden>Back to sign in</button><p id="auth-status" role="status" aria-live="polite" aria-atomic="true" tabindex="-1">Checking local authentication…</p></form><div class="actions" id="auth-session-actions" hidden><button id="auth-sign-out" type="button">Sign out</button><button id="auth-mfa-begin" type="button">Set up authenticator</button><button id="auth-mfa-confirm" type="button" hidden>Confirm authenticator</button><button id="auth-rotate-codes" type="button">Replace recovery codes</button><a href="/control/security.html?from=account#people" data-admin-users hidden>Users</a></div><p id="auth-secret-guidance" hidden>Save these recovery codes privately. They will not appear in ordinary account listings. Recovery consumes the used code and returns one replacement; other unused codes remain available.</p><pre id="auth-recovery-codes" hidden></pre><p id="auth-mfa-seed" hidden></p>';
  document.querySelector('main').prepend(panel);
  panel.querySelector('#auth-form .actions').before(panel.querySelector('#auth-recovery-label'));
  const signInForm=panel.querySelector('#auth-form');
  const security=document.createElement('details');
  security.className='account-options';
  security.innerHTML='<summary>Account security</summary><p>Enter your password to set up an authenticator or replace recovery codes.</p>';
  const connections=document.createElement('details');
  connections.className='account-options';
  connections.innerHTML='<summary>Chat connections</summary>';
  const passwordLabel=panel.querySelector('#auth-password').parentElement, codeLabel=panel.querySelector('#auth-totp-label');
  panel.append(security,connections);
  security.append(...['auth-mfa-begin','auth-mfa-confirm','auth-rotate-codes','auth-mfa-seed'].map(id=>panel.querySelector('#'+id)));
  signInForm.after(panel.querySelector('#auth-status'));
  // Session discovery can finish after the page is interactive. Do not
  // accept an enrollment draft that the first account render would erase.
  signInForm.hidden = security.hidden = connections.hidden = true;
  // Control moves the panel into its final view after loading its modules.
  // Reparenting a focused password input would discard the pending keystroke.
  let accountKnown=false, placed=!document.body.classList.contains('control-app');
  const displayControls=()=>{
    if(!accountKnown||!placed)return;
    signInForm.hidden=!!state.session;
    security.hidden=connections.hidden=!state.session;
  };
  const settled=()=>{placed=true;displayControls();};
  window.addEventListener('lifestream-control-view',settled,{once:true});
  window.addEventListener('lifestream-control-unavailable',settled,{once:true});
  const updateAccount=()=>{
    const session=state.session;
    panel.querySelector('h2').textContent=session?'Your account':'Local sign-in';
    accountKnown=true;
    displayControls();
    if(session){
      security.querySelector('p').after(passwordLabel,codeLabel);
      $('auth-rotate-codes').hidden=!session.owner;
    } else {
      $('auth-installer-label').before(passwordLabel,codeLabel);
      security.open=connections.open=false;
      $('auth-password').value=$('auth-totp').value='';
      $('auth-mfa-confirm').hidden=$('auth-mfa-seed').hidden=true;
      $('auth-mfa-seed').textContent='';
    }
    const showUsers=allowed=>{
      for (const link of document.querySelectorAll('[data-admin-users]'))link.hidden=!allowed;
    };
    showUsers(!!session?.owner);
    if(session&&!session.owner)void request('/api/auth/v1/user-context').then(value=>{
      if(state.session===session&&value.actor?.principalId===session.principalId&&value.actor.systemAdministrator===true)showUsers(true);
    }).catch(()=>{});
  };
  window.addEventListener('lifestream-auth',updateAccount);
  if(!document.body.classList.contains('security-page'))void import('./my-channels.js').then(({installMyChannels})=>installMyChannels({anchor:connections,identity:()=>state.session?.sessionId,api:async(path,options={})=>{const response=await fetch(path,{...options,headers:{'content-type':'application/json','x-lifestream-csrf':state.session?.csrfToken??''}}),body=await response.json();if(!response.ok)throw Error(body.message??'Connection settings unavailable.');return body;}}));

  const $ = id => document.getElementById(id), message = (value, focus = false) => { const status=$('auth-status'); status.textContent=value; if(focus){status.focus({preventScroll:true});status.scrollIntoView({block:'nearest',behavior:'instant'});} };
  let recovering=false, busy=false;
  const recoveryMode = enabled => { recovering=enabled; $('auth-recovery-label').hidden=!enabled; $('auth-recovery-cancel').hidden=!enabled; $('auth-totp-label').hidden=enabled; $('auth-sign-in').hidden=enabled||state.setupRequired; $('auth-password-label').textContent=enabled?'New password (12 to 1,024 characters)':'Password'; $('auth-password').autocomplete=enabled?'new-password':'current-password'; if(!enabled)$('auth-recovery-code').value=''; };
  const validate = operation => {
    const username=$('auth-username').value,password=$('auth-password').value;
    if(!username.trim())throw Error('Enter your account name.');
    if(operation==='setup'&&!/^[a-zA-Z0-9][a-zA-Z0-9_.-]{2,63}$/.test(username))throw Error('Enter an account name of 3–64 letters, numbers, dots, underscores or hyphens, starting with a letter or number.');
    if(!password)throw Error(operation==='recover'?'Enter a new password of at least 12 characters.':'Enter your password.');
    if([...password].length>1024)throw Error('Use at most 1,024 characters.');
    if(operation==='setup'){
      if([...password].length<12)throw Error('Use at least 12 characters.');
      if(!$('auth-installer-token').value.trim())throw Error('Enter your installer setup token.');
    }else if(operation==='recover'){
      if([...password].length<12)throw Error('Your new password must contain at least 12 characters.');
      if(!$('auth-recovery-code').value.trim())throw Error('Enter one unused recovery code from this server.');
    }else if($('auth-totp').value&&!/^\d{6}$/.test($('auth-totp').value))throw Error('Enter a six-digit authenticator code, or leave it blank if none is enrolled. For a saved recovery code, choose Recover Owner.');
  };
  const failure = (error, operation) => { if(error.code==='authentication_attempt_limit')return 'Too many attempts. Wait 15 minutes before trying again.'; if(error.code==='authentication_required')return operation==='recover'?'Recovery failed. Check the account name and an unused recovery code from this server.':'Sign-in failed. Check your account name, password and authenticator code if enrolled.'; if(error.code==='invalid_account')return 'Enter an account name of 3–64 letters, numbers, dots, underscores or hyphens, starting with a letter or number.'; if(error.code==='password_too_short')return 'Use at least 12 characters.'; if(error.code==='password_too_long')return 'Use at most 1,024 characters.'; return error.message||'The request failed. Check your connection and try again.'; };
  const recoveryNotice=document.createElement('p');recoveryNotice.id='restore-quarantine-notice';recoveryNotice.setAttribute('role','status');recoveryNotice.hidden=true;recoveryNotice.className="card recovery-notice";const recoveryAnchor=document.querySelector(".notice");if(recoveryAnchor)recoveryAnchor.after(recoveryNotice);else panel.before(recoveryNotice);let recoverySession;
  window.addEventListener('lifestream-auth',()=>{const id=state.session?.sessionId;if(!id){recoverySession=undefined;recoveryNotice.hidden=true;return;}if(recoverySession===id)return;recoverySession=id;void request('/api/runtime/v1/recovery').then(value=>{if(state.session?.sessionId!==id)return;recoveryNotice.hidden=!value.quarantined;recoveryNotice.textContent=value.quarantined?'Restored copy: device actions are quarantined. Audience starts unknown and automatic memory needs fresh approval. Review recovery evidence before resuming live bindings.':'';}).catch(()=>{if(state.session?.sessionId===id){recoveryNotice.hidden=false;recoveryNotice.textContent='Recovery status is unavailable. Reconnect before reviewing restored authority.';}});});
  const announce = () => window.dispatchEvent(new CustomEvent('lifestream-auth', { detail: state }));
  const render = () => { const local = state.mode === 'local-password'; panel.hidden = !local; $('auth-installer-label').hidden = !state.setupRequired; $('auth-setup').hidden = !state.setupRequired; $('auth-sign-in').hidden = state.setupRequired || recovering; $('auth-session-actions').hidden = !state.session; const workspace = document.querySelector('.workspace'); if (workspace) workspace.hidden = local && !state.session; const notice = document.querySelector('.notice'); if (notice) {notice.hidden=local;notice.textContent='Test environment';} announce(); };
  const request = async (path, body, protectedOperation = false) => { const requestSession=state.session?.sessionId; const headers = { 'content-type': 'application/json' }; if (protectedOperation) headers['x-lifestream-csrf'] = state.session?.csrfToken || ''; const response = await fetch(path, { method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); const result = await response.json(); if (!response.ok) { if ((response.status === 401 || result.code==='administration_freshness_required' || result.error?.code==='administration_freshness_required') && requestSession && requestSession===state.session?.sessionId) { state.session = null; render(); message('Sign in again to continue managing settings.'); } const error = new Error(result.error?.message || result.message || result.code || 'Authentication request failed.'); error.status = response.status; error.code = result.error?.code || result.code; throw error; } return result; };
  const showCodes = codes => { $('auth-secret-guidance').hidden = false; $('auth-recovery-codes').hidden = false; $('auth-recovery-codes').textContent = codes.join('\n'); };
  const credentials = () => ({ username: $('auth-username').value, password: $('auth-password').value, totp: $('auth-totp').value });
  const run = (fn, operation) => async event => { event?.preventDefault(); if(busy)return; busy=true; const buttons=[...panel.querySelectorAll('button')]; const disabled=buttons.map(button=>button.disabled); buttons.forEach(button=>{button.disabled=true;}); try { await fn(); } catch (error) { message(failure(error,operation??(recovering?'recover':'signin')),true); } finally { busy=false;buttons.forEach((button,index)=>{button.disabled=disabled[index];}); } };
  const signIn = async () => { validate('signin');message('Signing in…',true);try { const result = await request('/api/auth/v1/sign-in', credentials()); state.session = result.session; message('Signed in.'); render(); } finally { $('auth-password').value='';$('auth-totp').value=''; } };
  const recover = async () => { validate('recover');message('Checking recovery code…',true);const result = await request('/api/auth/v1/recover', { username: $('auth-username').value, recoveryCode: $('auth-recovery-code').value.trim(), newPassword: $('auth-password').value }); state.session = null; $('auth-password').value = ''; $('auth-totp').value=''; recoveryMode(false);showCodes(result.recoveryCodes);render();message('Recovery complete. All old sessions were revoked. Save the replacement code and sign in with the new password.',true); };
  $('auth-form').onsubmit = run(async () => { if(recovering)await recover();else await signIn(); });
  $('auth-setup').onclick = run(async () => { validate('setup'); const result = await request('/api/auth/v1/setup', { ...credentials(), installerToken: $('auth-installer-token').value }); state.session = result.session; state.setupRequired = false; $('auth-password').value = ''; $('auth-installer-token').value = ''; showCodes(result.recoveryCodes); message('Owner enrolled. Save the recovery codes before continuing.'); render(); });
  $('auth-recover').onclick = run(async () => { if(!recovering){recoveryMode(true);$('auth-password').value='';$('auth-totp').value='';message('Enter your account, one unused recovery code from this server and a new password, then choose Recover Owner again. The lost password and authenticator are not required.',true);return;}await recover(); },'recover');
  $('auth-recovery-cancel').onclick = () => { recoveryMode(false);$('auth-password').value='';message('Sign in with your account and password. Leave the authenticator code blank if none is enrolled.',true); };
  $('auth-sign-out').onclick = run(async () => { await request('/api/auth/v1/sign-out', {}, true); state.session = null; $('auth-recovery-codes').textContent = ''; $('auth-recovery-codes').hidden = true; $('auth-mfa-seed').textContent = ''; render(); $('auth-username').value='';message('Signed out.'); });
  $('auth-mfa-begin').onclick = run(async () => { const result = await request('/api/auth/v1/mfa/begin', { password: $('auth-password').value }, true); $('auth-password').value = ''; $('auth-mfa-seed').hidden = false; $('auth-mfa-seed').textContent = `Enter this secret in your offline authenticator: ${result.secret}. SHA-1, 6 digits, 30 seconds. Then enter its current code above.`; $('auth-mfa-confirm').hidden = false; message('Authenticator setup is pending confirmation.'); });
  $('auth-mfa-confirm').onclick = run(async () => { await request('/api/auth/v1/mfa/confirm', { totp: $('auth-totp').value }, true); state.session = null; $('auth-totp').value = ''; $('auth-mfa-seed').textContent = ''; $('auth-mfa-seed').hidden = true; $('auth-mfa-confirm').hidden = true; render(); message('Authenticator enrolled; all sessions were revoked. Sign in with password and a fresh authenticator code.'); });
  $('auth-rotate-codes').onclick = run(async () => { const result = await request('/api/auth/v1/recovery-codes/rotate', { password: $('auth-password').value }, true); state.session = null; $('auth-password').value = ''; showCodes(result.recoveryCodes); render(); message('New codes replace all previous codes. Save them, then sign in again.'); });
  state.ready = (async () => { const status = await request('/api/auth/v1/status'); state.mode = status.mode; state.setupRequired = status.setupRequired; if (state.mode === 'local-password' && !state.setupRequired) { try { state.session = await request('/api/auth/v1/session'); } catch { /* The sign-in form remains available. */ } } render(); message(state.setupRequired ? 'Enter the installer token to enroll exactly one Owner.' : state.session ? 'Signed in locally.' : 'Sign in to administer your scoped Assistants.'); })().catch(error=>{state.mode='local-password';render();message('Could not check authentication. '+failure(error)+ ' Reload this page to retry.',true);});
  state.request = request; state.expired = () => { state.session = null; render(); message('Administration expired. Sign in and review changes again; no pending change was submitted.'); };
  window.lifestreamAuth = state;
})();
