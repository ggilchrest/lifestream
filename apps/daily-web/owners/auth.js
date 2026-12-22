(() => {
  const state = { mode: 'unknown', session: null, ready: null, authenticationStatus: 'checking' };
  const dailyView=document.body?.hasAttribute?.('data-native-daily-product')===true;
  const panel = document.createElement('section'); panel.className = 'card'; panel.id = 'authentication-panel';
  panel.innerHTML = '<h2>Local sign-in</h2><form id="auth-form" novalidate><label>Account name<input id="auth-username" autocomplete="username" minlength="3" maxlength="64"></label><label><span id="auth-password-label">Password</span><input id="auth-password" type="password" autocomplete="current-password"></label><label id="auth-totp-label">Authenticator code (six digits, if enrolled)<input id="auth-totp" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}"></label><label id="auth-installer-label">Installer setup token<input id="auth-installer-token" type="password" autocomplete="off"></label><div class="actions"><button id="auth-sign-in" type="submit">Sign in</button><button id="auth-setup" type="button">Enroll first Owner</button><button id="auth-recover" type="button" class="quiet">Recover Owner</button></div><label id="auth-recovery-label" hidden>One recovery code<input id="auth-recovery-code" type="password" autocomplete="off"></label><button id="auth-recovery-cancel" type="button" class="quiet" hidden>Back to sign in</button><p id="auth-status" role="status" aria-live="polite" aria-atomic="true" tabindex="-1">Checking local authentication…</p></form><div class="actions" id="auth-session-actions" hidden><button id="auth-sign-out" type="button">Sign out</button><a id="daily-users" hidden href="/control/security.html?from=daily#people">Users</a><details id="auth-account-security"><summary>Account security</summary><button id="auth-mfa-begin" type="button">Set up authenticator</button><button id="auth-mfa-confirm" type="button" hidden>Confirm authenticator</button><button id="auth-rotate-codes" type="button">Replace recovery codes</button><a href="/control/security.html?from=daily#capabilities">Permissions</a></details></div><p id="auth-secret-guidance" hidden>Save these recovery codes privately. They will not appear in ordinary account listings. Recovery consumes the used code and returns one replacement; other unused codes remain available.</p><pre id="auth-recovery-codes" hidden></pre><p id="auth-mfa-seed" hidden></p>';
  (document.querySelector('[data-daily-auth-host]')??document.querySelector('main')).prepend(panel);
  panel.querySelector('#auth-form .actions').before(panel.querySelector('#auth-recovery-label'));
  const passwordField=panel.querySelector('#auth-password')?.parentElement,totpField=panel.querySelector('#auth-totp-label');
  if(dailyView){panel.querySelector('h2').textContent='Checking account';panel.querySelector('h2').after(panel.querySelector('#auth-status'));panel.querySelector('#auth-form').hidden=true;}
  let channels,credentialEpoch=0,contextState;
  const boundContext=()=>window.lifestreamUserContext?.read?.();
  const clearSecrets=()=>{credentialEpoch++;for(const id of ['auth-password','auth-totp','auth-installer-token','auth-recovery-code'])document.getElementById(id).value='';for(const id of ['auth-recovery-codes','auth-mfa-seed']){const node=document.getElementById(id);node.textContent='';node.hidden=true;}document.getElementById('auth-secret-guidance').hidden=true;document.getElementById('auth-mfa-confirm').hidden=true;channels?.clear();};
  window.addEventListener('lifestream-user-context',event=>{const detail=event.detail,next=JSON.stringify([detail?.phase,detail?.context?.contextRef??null]);if (dailyView) $('daily-users').hidden=state.session?.owner!==true && detail?.context?.actor?.systemAdministrator!==true;
    if(next===contextState)return;contextState=next;if(detail?.previous?.impersonating||detail?.phase==='switching'||detail?.phase==='protected'||detail?.phase==='unknown'||detail?.context?.impersonating)clearSecrets();else{credentialEpoch++;channels?.clear();}});
  void import('/daily/owners/my-channels.js').then(({installMyChannels})=>{channels=installMyChannels({anchor:panel,identity:()=>{const c=boundContext();return c?JSON.stringify([state.session?.sessionId,c.contextRef,c.context.effectiveUserId,c.context.generation]):null;},api:async(path,options={})=>{const c=boundContext(),ticket=credentialEpoch;if(!c)throw Error('Check the current user context before opening connections.');const response=await fetch(path,{...options,credentials:'same-origin',headers:{...options.headers,'content-type':'application/json','x-lifestream-csrf':state.session?.csrfToken??'','x-lifestream-user-context':c.contextRef}}),body=await response.json();if(ticket!==credentialEpoch||boundContext()?.contextRef!==c.contextRef)throw Error('The previous user context changed.');if(!response.ok)throw Object.assign(Error('Connection settings unavailable.'),{status:response.status});return body;}});});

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
  const recoveryNotice=document.createElement('p');recoveryNotice.id='restore-quarantine-notice';recoveryNotice.setAttribute('role','status');recoveryNotice.hidden=true;recoveryNotice.className="card recovery-notice";const recoveryAnchor=document.querySelector(".notice");if(recoveryAnchor)recoveryAnchor.after(recoveryNotice);else panel.before(recoveryNotice);let recoverySession,ordinaryBootstrapSession;
  window.addEventListener('lifestream-auth',()=>{const id=state.session?.sessionId;if(!id){recoverySession=undefined;ordinaryBootstrapSession=undefined;recoveryNotice.hidden=true;return;}if(recoverySession===id)return;recoverySession=id;if(dailyView){recoveryNotice.hidden=true;return;}if(state.session===ordinaryBootstrapSession){recoveryNotice.hidden=false;recoveryNotice.textContent='Recovery status requires fresh administration. Your ordinary conversation remains available.';return;}void request('/api/runtime/v1/recovery').then(value=>{if(state.session?.sessionId!==id)return;recoveryNotice.hidden=!value.quarantined;recoveryNotice.textContent=value.quarantined?'Restored copy: device actions are quarantined. Audience starts unknown and automatic memory needs fresh approval. Review recovery evidence before resuming live bindings.':'';}).catch(()=>{if(state.session?.sessionId===id){recoveryNotice.hidden=false;recoveryNotice.textContent='Recovery status is unavailable. Reconnect before reviewing restored authority.';}});});
  const announce = () => window.dispatchEvent(new CustomEvent('lifestream-auth', { detail: state }));
  const render = () => { const local = state.mode === 'local-password'; panel.hidden = !local; $('auth-installer-label').hidden = !state.setupRequired; $('auth-setup').hidden = !state.setupRequired; $('auth-sign-in').hidden = state.setupRequired || recovering; $('auth-session-actions').hidden = !state.session; if(dailyView){$('auth-form').hidden=!!state.session||!['unauthenticated','setupRequired'].includes(state.authenticationStatus);panel.querySelector('h2').textContent=state.session?'Signed in':state.authenticationStatus==='checking'?'Checking account':state.authenticationStatus==='unavailable'?'Account unavailable':'Local sign-in';const security=$('auth-account-security'); $('daily-users').hidden=state.session?.owner!==true && boundContext()?.actor?.systemAdministrator!==true;if(passwordField&&totpField){if(state.session){security.querySelector('summary').after(passwordField,totpField);}else{$('auth-installer-label').before(passwordField,totpField);security.open=false;}}} const workspace = document.querySelector('.workspace'); if (workspace) workspace.hidden = local && !state.session; const notice = document.querySelector('.notice'); if (notice) notice.textContent = local ? 'Local authentication. Assistant permissions remain scoped. Only a current server-authorized system administrator context can act for another user.' : 'Explicit fixture administration for synthetic development checks.'; announce(); };
  const request = async (path, body, protectedOperation = false, options = {}) => { const requestSession=state.session?.sessionId,ticket=credentialEpoch; const headers = { ...options.headers, 'content-type': 'application/json' }; if (protectedOperation) headers['x-lifestream-csrf'] = state.session?.csrfToken || ''; const response = await fetch(path, { ...options, method: body === undefined ? 'GET' : 'POST', credentials: 'same-origin', headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }); const result = await response.json();if(ticket!==credentialEpoch||requestSession!==state.session?.sessionId)throw Object.assign(Error('The authentication or user context changed. Review the current account before continuing.'),{code:'authentication_context_changed'}); if (!response.ok) { if (response.status === 401 && (result.error?.code??result.code)!=='administration_freshness_required' && requestSession && requestSession===state.session?.sessionId) { clearSecrets();state.session = null;state.authenticationStatus='unauthenticated';render(); } const error = new Error(result.error?.message || result.message || result.code || 'Authentication request failed.'); error.status = response.status; error.code = result.error?.code || result.code;error.path=path;throw error; } return result; };
  const showCodes = codes => { $('auth-secret-guidance').hidden = false; $('auth-recovery-codes').hidden = false; $('auth-recovery-codes').textContent = codes.join('\n'); };
  const credentials = () => ({ username: $('auth-username').value, password: $('auth-password').value, totp: $('auth-totp').value });
  const returningBrowser = () => {
    // This key selects server-owned preferences only after authentication. It
    // never supplies identity, disclosure, or an Unlock declaration.
    try {
      const storage=window.localStorage;
      if(!storage)return {bindingKey:null,pendingLock:true};
      const saved=storage.getItem('lifestream.endpoint-key.v1');
      const bindingKey=typeof saved==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(saved)?saved:null;
      // Carry only a negative signal. A pending command from an older sign-in
      // cannot disappear merely because this sign-in receives a fresh UUID.
      try {
        const raw=storage.getItem('lifestream.personal-session.pending-locks.v1');
        if(raw===null)return {bindingKey,pendingLock:false};
        if(raw.length>32768)return {bindingKey,pendingLock:true};
        const rows=JSON.parse(raw);
        return {bindingKey,pendingLock:!Array.isArray(rows)||rows.length!==0};
      } catch { return {bindingKey,pendingLock:true}; }
    } catch { return {bindingKey:null,pendingLock:true}; }
  };
  // Rejoin the existing saved-browser handshake only after the same admitted
  // owner returns. A window focus event is not a permission or retry signal.
  let lastResumeOwner=null,resumeWanted=null,resumeQueued=null,resumeAttempt=null,negativeResumeEpoch=0,resumeClosed=false,resumeSources=null;
  const resumeUuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
  const currentResumeSources=()=>{
    if(resumeClosed||!dailyView)return null;
    const uc=window.lifestreamUserContext,projection=window.lifestreamShellScope;
    const readers=object=>object&&['read','readScopeState'].map(key=>Object.getOwnPropertyDescriptor(object,key)?.value);
    const contextReaders=readers(uc),projectionReader=projection&&Object.getOwnPropertyDescriptor(projection,'read')?.value;
    if(!resumeSources&&uc&&projection&&contextReaders?.every(fn=>typeof fn==='function')&&typeof projectionReader==='function')resumeSources={uc,projection,read:contextReaders[0],readScopeState:contextReaders[1],readProjection:projectionReader};
    return resumeSources&&uc===resumeSources.uc&&projection===resumeSources.projection&&contextReaders?.[0]===resumeSources.read&&contextReaders?.[1]===resumeSources.readScopeState&&projectionReader===resumeSources.readProjection?resumeSources:null;
  };
  const resumeOwner=()=>{
    try{
      const sources=currentResumeSources();if(!sources)return null;
      const session=state.session,{uc,projection}=sources;
      const before=sources.readScopeState.call(uc),envelope=sources.read.call(uc),context=envelope?.context,binding=sources.readProjection.call(projection),after=sources.readScopeState.call(uc);
      if(resumeClosed||!dailyView||window.lifestreamAuth!==state||state.mode!=='local-password'||!session||before?.phase!=='ready'||before.busy!==false||after?.phase!=='ready'||after.busy!==false||!context||!binding||context.actorId!==session.principalId||context.effectiveUserId!==context.actorId||context.authenticatedSessionId!==session.sessionId||binding.authenticatedSessionId!==session.sessionId||binding.scope?.actorId!==context.actorId||binding.scope.effectiveUserId!==context.effectiveUserId||![context.actorId,context.authenticatedSessionId,context.installationId,envelope.contextRef,binding.scope.endpointRef].every(resumeUuid)||!Number.isSafeInteger(binding.sessionRevision)||binding.sessionRevision<1)return null;
      if(currentResumeSources()!==sources||sources.read.call(uc)!==envelope||state.session!==session||JSON.stringify(sources.readProjection.call(projection))!==JSON.stringify(binding)||currentResumeSources()!==sources)return null;
      return {session,uc,projection,envelope,actorId:context.actorId,sessionId:context.authenticatedSessionId,effectiveUserId:context.effectiveUserId,installationId:context.installationId,contextRef:envelope.contextRef,generation:context.generation,authorityRevision:context.authorityRevision,endpointId:binding.scope.endpointRef,sessionRevision:binding.sessionRevision,projectionContextKey:binding.contextKey};
    }catch{return null;}
  };
  const sameResumeOwner=(a,b,exact=false)=>!!a&&!!b&&['session','uc','projection','actorId','sessionId','effectiveUserId','installationId','contextRef','generation','authorityRevision','endpointId','sessionRevision','projectionContextKey',...(exact?['envelope']:[])].every(key=>a[key]===b[key]);
  const drainResume=()=>{
    if(resumeAttempt||!resumeQueued)return;
    const owner=resumeQueued;resumeQueued=null;if(!sameResumeOwner(owner,resumeOwner(),true))return;
    const input=returningBrowser();if(!input.bindingKey)return;
    const controller=new AbortController(),attempt={owner,controller,negativeEpoch:negativeResumeEpoch,input:JSON.stringify(input)};resumeAttempt=attempt;
    const timeout=setTimeout(()=>controller.abort(),5000);
    void request('/api/auth/v1/resume-browser',input,true,{headers:{'x-lifestream-user-context':owner.contextRef},signal:controller.signal}).then(value=>{
      if(resumeAttempt===attempt&&!controller.signal.aborted&&attempt.negativeEpoch===negativeResumeEpoch&&sameResumeOwner(owner,resumeOwner(),true)&&JSON.stringify(returningBrowser())===attempt.input&&!input.pendingLock&&value?.returning?.status==='restored')window.dispatchEvent(new CustomEvent('lifestream-browser-resumed'));
    }).catch(()=>{}).finally(()=>{clearTimeout(timeout);if(resumeAttempt===attempt){resumeAttempt=null;drainResume();}});
  };
  const observeResume=()=>{
    const sources=currentResumeSources(),scope=sources?.readScopeState.call(sources.uc),owner=resumeOwner();
    if(!owner){
      if(sources&&scope&&typeof scope.phase==='string'&&lastResumeOwner&&scope.phase!=='ready'){resumeWanted??=lastResumeOwner;resumeAttempt?.controller.abort();}
      return;
    }
    if(lastResumeOwner&&!sameResumeOwner(lastResumeOwner,owner)){resumeWanted=null;resumeQueued=null;resumeAttempt?.controller.abort();return;}
    const wanted=resumeWanted;lastResumeOwner=owner;
    if(!wanted)return;
    resumeWanted=null;if(!sameResumeOwner(wanted,owner))return;
    if(resumeAttempt&&sameResumeOwner(resumeAttempt.owner,owner,true))return;
    resumeQueued=owner;drainResume();
  };
  const denyResume=()=>{negativeResumeEpoch++;resumeWanted=null;resumeQueued=null;resumeAttempt?.controller.abort();};
  window.addEventListener('lifestream-user-context',observeResume);
  window.addEventListener('lifestream-shell-scope',observeResume);
  window.addEventListener('lifestream-audience',event=>{if(event.detail?.cause==='manualLock')denyResume();});
  window.addEventListener('storage',event=>{if(event.key==='lifestream.personal-session.pending-locks.v1')denyResume();});
  window.addEventListener('lifestream-auth',()=>{if(lastResumeOwner?.session!==state.session){denyResume();lastResumeOwner=null;}});
  window.addEventListener('pagehide',()=>{resumeClosed=true;denyResume();lastResumeOwner=null;});
  const run = (fn, operation) => async event => { event?.preventDefault(); if(busy)return; busy=true;const ticket=credentialEpoch; const buttons=[...panel.querySelectorAll('button')]; const disabled=buttons.map(button=>button.disabled); buttons.forEach(button=>{button.disabled=true;}); try { await fn(); } catch (error) { if(ticket===credentialEpoch)message(failure(error,operation??(recovering?'recover':'signin')),true); } finally { busy=false;buttons.forEach((button,index)=>{button.disabled=disabled[index];}); } };
  // The server may initialize text for a new personal desktop. A saved
  // withhold, pending Lock or existing session always takes precedence.
  const startDesktop = async session => {
    if (!dailyView || !session || window.Capacitor?.isNativePlatform?.()) return;
    try {
      const browser=returningBrowser();
      if (browser.pendingLock) return;
      if (!browser.bindingKey) {
        if (localStorage.getItem('lifestream.endpoint-key.v1')!==null) return;
        browser.bindingKey=crypto.randomUUID();
        localStorage.setItem('lifestream.endpoint-key.v1',browser.bindingKey);
      }
      await request('/api/runtime/v1/audience/desktop',{operation:'start',browser},true);
    } catch { /* Keep the protected session available for explicit configuration. */ }
  };
  const signIn = async () => { validate('signin');message('Signing in…',true);try { const result = await request('/api/auth/v1/sign-in', {...credentials(),...(dailyView?{returningBrowser:returningBrowser()}:{})}); state.session = result.session;await startDesktop(result.session);if(state.session!==result.session)return;state.authenticationStatus='authenticated'; state.lastAuthentication='signin'; message(dailyView?'Signed in. Opening your workspace…':'Signed in. Administration expires after 30 minutes without Human activity.'); render(); } finally { $('auth-password').value='';$('auth-totp').value=''; } };
  const recover = async () => { validate('recover');message('Checking recovery code…',true);const result = await request('/api/auth/v1/recover', { username: $('auth-username').value, recoveryCode: $('auth-recovery-code').value.trim(), newPassword: $('auth-password').value }); state.session = null;state.authenticationStatus='unauthenticated'; $('auth-password').value = ''; $('auth-totp').value=''; recoveryMode(false);showCodes(result.recoveryCodes);render();message('Recovery complete. All old sessions were revoked. Save the replacement code and sign in with the new password.',true); };
  const setup = async () => { validate('setup');const result = await request('/api/auth/v1/setup', { ...credentials(), installerToken: $('auth-installer-token').value }); state.session = result.session;state.authenticationStatus='authenticated'; state.lastAuthentication='setup'; state.setupRequired = false; $('auth-password').value = ''; $('auth-installer-token').value = ''; showCodes(result.recoveryCodes); message('Owner enrolled. Save the recovery codes before continuing.'); render(); };
  $('auth-form').onsubmit = run(async () => { if(recovering)await recover();else if(state.setupRequired)await setup();else await signIn(); });
  $('auth-setup').onclick = run(setup,'setup');
  $('auth-recover').onclick = run(async () => { if(!recovering){recoveryMode(true);$('auth-password').value='';$('auth-totp').value='';message('Enter your account, one unused recovery code from this server and a new password, then choose Recover Owner again. The lost password and authenticator are not required.',true);return;}await recover(); },'recover');
  $('auth-recovery-cancel').onclick = () => { recoveryMode(false);$('auth-password').value='';message('Sign in with your account and password. Leave the authenticator code blank if none is enrolled.',true); };
  $('auth-sign-out').onclick = run(async () => { const signingOut=state.session;let confirmed=false;try{await request('/api/auth/v1/sign-out', {}, true);confirmed=true;}finally{if(signingOut&&state.session===signingOut){clearSecrets();state.session=null;state.authenticationStatus='unauthenticated';render();message(confirmed?'Signed out.':'Signed out here. Server confirmation is unavailable.');}} });
  $('auth-mfa-begin').onclick = run(async () => { const result = await request('/api/auth/v1/mfa/begin', { password: $('auth-password').value }, true); $('auth-password').value = ''; $('auth-mfa-seed').hidden = false; $('auth-mfa-seed').textContent = `Enter this secret in your offline authenticator: ${result.secret}. SHA-1, 6 digits, 30 seconds. Then enter its current code above.`; $('auth-mfa-confirm').hidden = false; message('Authenticator setup is pending confirmation.'); });
  $('auth-mfa-confirm').onclick = run(async () => { await request('/api/auth/v1/mfa/confirm', { totp: $('auth-totp').value }, true); state.session = null;state.authenticationStatus='unauthenticated'; $('auth-totp').value = ''; $('auth-mfa-seed').textContent = ''; $('auth-mfa-seed').hidden = true; $('auth-mfa-confirm').hidden = true; render(); message('Authenticator enrolled; all sessions were revoked. Sign in with password and a fresh authenticator code.'); });
  $('auth-rotate-codes').onclick = run(async () => { const result = await request('/api/auth/v1/recovery-codes/rotate', { password: $('auth-password').value }, true); state.session = null;state.authenticationStatus='unauthenticated'; $('auth-password').value = ''; showCodes(result.recoveryCodes); render(); message('New codes replace all previous codes. Save them, then sign in again.'); });
  let bootstrapAttempt=null;
  const bootstrap=()=>{
    if(bootstrapAttempt)return bootstrapAttempt.promise;
    const attempt={epoch:credentialEpoch,session:state.session,promise:null};bootstrapAttempt=attempt;
    const current=()=>bootstrapAttempt===attempt&&attempt.epoch===credentialEpoch&&attempt.session===state.session;
    attempt.promise=Promise.resolve().then(async()=>{try{
    const status=await request('/api/auth/v1/status');if(!current())return false;state.mode=status.mode;state.setupRequired=status.setupRequired;
    let bootstrapContextRef=null;
    if(state.mode==='local-password'&&!state.setupRequired){
        let session;
        try{session=await request('/api/auth/v1/session');}
        catch(error){
          if(!(error.status===401&&error.code==='authentication_required'||error.status===403&&error.code==='administration_freshness_required'))throw error;
          const current=await request('/api/auth/v1/user-context');
          if(typeof current?.contextRef!=='string')throw Error('The current account context is unavailable.');
          bootstrapContextRef=current.contextRef;
          session=await request('/api/auth/v1/daily-session',undefined,false,{headers:{'x-lifestream-user-context':bootstrapContextRef}});
          ordinaryBootstrapSession=session;
        }
        if(!current())return false;state.session=session;attempt.session=session;
        if(dailyView&&state.session){
          // Finish the existing-cookie handshake before publishing readiness.
          // Browser fields select a server-owned record or carry a Lock only.
          if(bootstrapContextRef===null){const current=await request('/api/auth/v1/user-context');if(typeof current?.contextRef!=='string')throw Error('The current account context is unavailable.');bootstrapContextRef=current.contextRef;}
          await request('/api/auth/v1/resume-browser',returningBrowser(),true,{headers:{'x-lifestream-user-context':bootstrapContextRef}});
          if(current()) await startDesktop(session);
        }
    }
    if(!current())return false;
    state.authenticationStatus=state.session?'authenticated':state.setupRequired?'setupRequired':'unavailable';
    render();message(state.setupRequired?'Enter the installer token to enroll exactly one Owner.':state.session?'Signed in locally.':'Sign in to administer your scoped Assistants.');
    return true;
    }catch(error){
      if(!current())return false;
      const unauthenticated=error.status===401&&error.code==='authentication_required'&&['/api/auth/v1/session','/api/auth/v1/user-context','/api/auth/v1/daily-session','/api/auth/v1/resume-browser'].includes(error.path);
      state.mode='local-password';state.authenticationStatus=state.session?'authenticated':unauthenticated?'unauthenticated':'unavailable';render();
      message(state.session?'You are signed in, but the connection could not be checked.':unauthenticated?'Sign in to continue.':'Could not check your sign-in. Retry connection.');return false;
    }}).finally(()=>{
      if(bootstrapAttempt!==attempt)return;
      bootstrapAttempt=null;
      // A retired check has finished, so it is no longer a pending verdict.
      // Preserve any session the original owner already admitted.
      if(state.authenticationStatus==='checking'){
        state.authenticationStatus=state.session?'authenticated':'unavailable';render();
        message(state.session?'You are signed in, but the connection could not be checked.':'Could not check your sign-in. Retry connection.');
      }
    });
    state.authenticationStatus='checking';message('Checking local authentication…');if(state.mode!=='unknown')render();return attempt.promise;
  };
  state.retryConnection=()=>bootstrapAttempt?bootstrapAttempt.promise:!state.session&&state.authenticationStatus==='unavailable'?bootstrap():Promise.resolve(false);
  state.ready=bootstrap().then(()=>{});
  state.request = request; state.clearSecrets=clearSecrets;state.expired = error => {if(error?.code==='administration_freshness_required'){message('Sign in again before changing account security. Your ordinary session remains signed in.');return;}clearSecrets(); state.session = null;state.authenticationStatus='unauthenticated'; render(); message('Your sign-in expired or was revoked. Sign in again to continue.'); };
  window.lifestreamAuth = state;
})();
