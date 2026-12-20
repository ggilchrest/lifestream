// Session CAS remains local; Daily also saves an authorized browser preference.
(() => {
  const panel = document.createElement('section');
  panel.className = 'card'; panel.id = 'session-context-panel'; panel.hidden = true;
  const dailyView=document.body.hasAttribute('data-native-daily-product'),setupAuthentication=window.lifestreamAuth;
  let setupMetadata=null,setupController=null,setupRead=null,setupReadScopeState=null;
  panel.innerHTML = dailyView?'<h2>Privacy and audio</h2><p>Save your privacy and audio choices for this browser. Returning sign-in restores your approved choice. Withhold and Lock keep private context protected. These settings never start the microphone or camera.</p><label for="session-mode">Mode<select id="session-mode" aria-describedby="session-mode-help" disabled><option value="text">Text</option><option value="audio">Text and voice</option></select></label><p id="session-mode-help">Your saved mode returns when you sign in on this browser. The microphone starts only when you choose Voice in the conversation.</p><label for="session-audience">Conversation context<select id="session-audience"><option value="" disabled>Choose for this sign-in</option><option value="unknown">Withhold private context</option><option value="authenticatedSession">Use my approved context</option></select></label><div class="actions"><button id="session-context-apply" type="button">Save session settings</button><button id="session-context-refresh" type="button">Check current settings</button></div><p id="session-context-status" role="status"></p>': '<h2>Session disclosure</h2><p>Choose whether this session may use your approved relationship context. The choice applies to this sign-in, including tabs sharing it. Other sign-ins on this device choose separately; saved Appearance defaults can still be shared. This does not identify nearby people, start a microphone, play audio or grant tools.</p><label for="session-audience">Audience<select id="session-audience"><option value="unknown">Unknown / shared — withhold private context</option><option value="authenticatedSession">My authenticated session — allow approved context</option></select></label><div class="actions"><button id="session-context-apply" type="button">Apply Session Disclosure</button><button id="session-context-refresh" type="button" class="secondary">Refresh Session State</button></div><p id="session-context-status" role="status"></p><details><summary>Runtime self-context and limitations</summary><pre id="session-context-details" class="context-inspector"></pre></details>';
  const dailySessionHost=document.querySelector('[data-daily-session-host]');if(dailySessionHost)dailySessionHost.append(panel);else document.querySelector('#authentication-panel')?.after(panel);
  const get = id => panel.querySelector('#' + id);
  const setupPrompt=dailyView?document.createElement('section'):null;
  if(setupPrompt){
    setupPrompt.id='daily-session-setup-prompt';setupPrompt.hidden=true;
    setupPrompt.innerHTML='<p id="daily-session-setup-message" role="status"></p><button id="daily-session-setup-open" type="button" class="secondary">Set up this sign-in</button>';
    document.querySelector('[data-daily-privacy-host]')?.append(setupPrompt);
    setupPrompt.querySelector('button').onclick=()=>window.dispatchEvent(new CustomEvent('lifestream-open-session-settings'));
  }
  const renderSetupPrompt=value=>{
    if(!setupPrompt)return;
    const missing=value?.ended===false&&value.endpoint===null,withheld=value?.ended===false&&value.endpoint?.privacyClass==='public';
    setupPrompt.hidden=!missing&&!withheld;
    setupPrompt.querySelector('p').textContent=missing?'This sign-in has no saved session settings. Choose your conversation context in Settings before using Unlock.':withheld?'This sign-in is set to withhold private context. Review session settings if you want to change that choice.':'';
    setupPrompt.querySelector('button').textContent=missing?'Set up this sign-in':'Review session settings';
  };
  // Content-free self metadata only. The private projection/checklist retain
  // their own admission gates; this reader cannot authorize private activity.
  if(dailyView)Object.defineProperty(window,'lifestreamDailySessionSetup',{value:Object.freeze({read(){
    const saved=setupMetadata,authentication=setupAuthentication,controller=window.lifestreamUserContext;
    if(!projection||!saved||window.lifestreamAuth!==authentication||authentication.session!==saved.session||controller!==saved.controller||controller?.read!==saved.read||controller?.readScopeState!==saved.readScopeState||document.hidden)return null;
    const envelope=controller.read(),state=controller.readScopeState(),session=authentication.session,c=envelope?.context;
    if(envelope!==saved.envelope||state?.phase!=='ready'||state.busy!==false||!session||envelope.impersonating!==false||c?.actorId!==session.principalId||c.effectiveUserId!==session.principalId||c.authenticatedSessionId!==session.sessionId)return null;
    if(controller.read!==saved.read||controller.readScopeState!==saved.readScopeState||controller.read()!==envelope||controller.readScopeState().phase!=='ready'||controller.readScopeState().busy!==false||authentication.session!==session||window.lifestreamUserContext!==controller||window.lifestreamAuth!==authentication)return null;
    return saved.stage;
  }})});
  let revision = null, mode = 'text', epoch = 0,ownerRequestSequence=0,lastAuthentication=null,lastSettings=null;
  let projection=null;const projectionReady=import('/daily/owners/shell.js').then(({createSessionPreferenceProjection})=>{projection=createSessionPreferenceProjection({session:()=>window.lifestreamAuth.session,effectiveContext:()=>window.lifestreamUserContext?.read()??null,effectiveContextRequired:()=>!!window.lifestreamUserContext,scopeState:()=>window.lifestreamUserContext?.readScopeState()??null,visible:()=>!document.hidden&&document.documentElement.dataset.audienceProtected!=='true'});window.lifestreamShellScope=projection;return projection;}).catch(()=>null);
  // Publish only this original owner's completion, never a substitute projection.
  Object.defineProperty(window,'lifestreamShellScopeReady',{value:projectionReady});
  const announceScope=()=>window.dispatchEvent(new CustomEvent('lifestream-shell-scope'));
  const bindingKey=()=>{const key='lifestream.endpoint-key.v1';let value=localStorage.getItem(key);if(!value){value=crypto.randomUUID();localStorage.setItem(key,value);}return value;};
  // This owner protects local form edits only. It never saves an inactive draft
  // or admits private content; setup must work before the ordinary Unlock.
  let sessionDraftBase=null,draftCoordinator=null,draftCoordinatorMethods=null,unregisterDraft=null,draftDisposed=false,pendingSave=null,lastCheckedSessionStatus='',speechTransportConfigured=null;
  const sessionDraftOwner=()=>{
    const controller=window.lifestreamUserContext,session=setupAuthentication.session;
    if(!dailyView||draftDisposed||document.hidden||panel.hidden||window.lifestreamAuth!==setupAuthentication||setupAuthentication.mode!=='local-password'||!session||!controller||controller!==setupController||controller.read!==setupRead||controller.readScopeState!==setupReadScopeState)return null;
    const state=setupReadScopeState.call(controller),envelope=setupRead.call(controller),c=envelope?.context;
    if(state?.phase!=='ready'||state.busy!==false||!envelope||c?.actorId!==session.principalId||c.authenticatedSessionId!==session.sessionId||typeof c.effectiveUserId!=='string')return null;
    const after=setupReadScopeState.call(controller);
    if(controller.read!==setupRead||controller.readScopeState!==setupReadScopeState||setupRead.call(controller)!==envelope||after.phase!=='ready'||after.busy!==false||setupAuthentication.session!==session||window.lifestreamAuth!==setupAuthentication||window.lifestreamUserContext!==controller)return null;
    return {controller,session,envelope,epoch};
  };
  const sameSessionDraft=base=>{const owner=sessionDraftOwner();return !!base&&!!owner&&['controller','session','envelope','epoch'].every(key=>owner[key]===base.owner[key]);};
  const draftMethodsCurrent=()=>!!draftCoordinator&&draftCoordinator.register===draftCoordinatorMethods.register&&draftCoordinator.requestNavigation===draftCoordinatorMethods.requestNavigation;
  const sessionDirty=()=>sameSessionDraft(sessionDraftBase)&&(!!pendingSave||get('session-mode').value!==sessionDraftBase.mode||get('session-audience').value!==sessionDraftBase.audienceScope);
  const renderSpeechAvailability=()=>{if(!dailyView)return;get('session-mode').querySelector('[value="audio"]').disabled=speechTransportConfigured!==true;get('session-mode-help').textContent=speechTransportConfigured===true?'Speech transport is configured. Your saved mode returns when you sign in on this browser. This does not establish device permission or start the microphone.':speechTransportConfigured===false?'Text and voice is unavailable because speech transport is not configured. Choose Text to save changes. Your saved mode has not changed.':'Speech transport availability has not been checked. Choose Text or check current settings. Your saved mode has not changed.';};
  const renderSessionDraftControls=()=>{if(!dailyView)return;const editable=!pendingSave&&sameSessionDraft(sessionDraftBase);get('session-mode').disabled=!editable;get('session-audience').disabled=!editable;get('session-context-apply').disabled=!editable||revision===null||(get('session-mode').value==='audio'&&speechTransportConfigured!==true);renderSpeechAvailability();};
  const renderSessionDraftStatus=()=>{if(dailyView&&!pendingSave&&sameSessionDraft(sessionDraftBase))get('session-context-status').textContent=sessionDirty()?'Unsaved session settings. Save them in this form, or keep editing or discard before leaving.':lastCheckedSessionStatus;};
  if(dailyView)for(const name of ['session-mode','session-audience'])get(name).addEventListener('change',()=>{renderSessionDraftStatus();renderSessionDraftControls();});
  const retireSessionDraft=()=>{sessionDraftBase=null;pendingSave=null;speechTransportConfigured=null;if(dailyView){get('session-mode').value='text';get('session-audience').value='';get('session-mode').disabled=true;get('session-audience').disabled=true;get('session-context-apply').disabled=true;renderSpeechAvailability();}draftCoordinator?.invalidate();};
  const sessionDraft={id:'daily-session-settings',destination:'settings',scope(){if(!draftMethodsCurrent()||!sameSessionDraft(sessionDraftBase))return null;const b=sessionDraftBase,c=b.owner.envelope.context;return JSON.stringify([b.owner.session.principalId,b.owner.session.sessionId,b.owner.envelope.contextRef,c.effectiveUserId,c.installationId,c.generation,c.authorityRevision,b.revision,b.owner.epoch]);},isDirty:sessionDirty,discard(){if(pendingSave||!draftMethodsCurrent()||!sameSessionDraft(sessionDraftBase))return false;get('session-mode').value=sessionDraftBase.mode;get('session-audience').value=sessionDraftBase.audienceScope;renderSessionDraftStatus();renderSessionDraftControls();return true;},focus(){if(sameSessionDraft(sessionDraftBase))get('session-audience').focus();}};
  const sessionDraftReady=dailyView?import('/daily/owners/settings-draft.js').then(({getSettingsDraftCoordinator})=>{if(draftDisposed)return;draftCoordinator=getSettingsDraftCoordinator();draftCoordinatorMethods={register:draftCoordinator.register,requestNavigation:draftCoordinator.requestNavigation};unregisterDraft=draftCoordinator.register(sessionDraft);}):Promise.resolve();
  if(dailyView){document.addEventListener('visibilitychange',()=>{if(document.hidden)draftCoordinator?.invalidate();renderSessionDraftControls();});window.addEventListener('pagehide',()=>{draftDisposed=true;epoch++;ownerRequestSequence++;sessionDraftBase=null;unregisterDraft?.();unregisterDraft=null;});}
  const captureSetupMetadata=(value,stage)=>{
    const controller=window.lifestreamUserContext;
    if(!setupController&&controller){setupController=controller;setupRead=controller.read;setupReadScopeState=controller.readScopeState;}
    if(!controller||controller!==setupController||controller.read!==setupRead||controller.readScopeState!==setupReadScopeState)return null;
    return {session:setupAuthentication.session,controller,read:setupRead,readScopeState:setupReadScopeState,envelope:setupRead.call(controller),stage:stage??(value.ended?'ended':!value.endpoint?'unconfigured':value.endpoint.privacyClass==='public'?'withheld':value.endpoint.privacyClass==='personal'?'configured':null)};
  };
  const render = value => {
    const facts=value.runtimeSelfContext?.modalityFacts,microphone=facts?.microphone?.configured,speech=facts?.speechGeneration?.configured;speechTransportConfigured=microphone===true&&speech===true?true:microphone===false||speech===false?false:null;
    const local=sameSessionDraft(sessionDraftBase)&&sessionDirty()&&value.revision===sessionDraftBase.revision?{mode:get('session-mode').value,audienceScope:get('session-audience').value}:null;
    setupMetadata=captureSetupMetadata(value);
    renderSetupPrompt(value);
    revision = value.revision;get('session-context-apply').disabled=!!value.ended;get('session-audience').disabled=!!value.ended;
    mode = value.endpoint?.inputModalities.includes('audio') ? 'audio' : 'text';
    if(dailyView){get('session-mode').value=mode;get('session-mode').disabled=!!value.ended;}
    get('session-audience').value = dailyView&&!value.endpoint?'':value.endpoint?.privacyClass === 'personal' ? 'authenticatedSession' : 'unknown';
    lastSettings={revision,mode,audienceScope:get('session-audience').value,authentication:authenticationIdentity()};
    const draftOwner=sessionDraftOwner();sessionDraftBase=draftOwner&&!value.ended?{owner:draftOwner,revision,mode,audienceScope:lastSettings.audienceScope}:null;
    if(local&&sessionDraftBase){get('session-mode').value=local.mode;get('session-audience').value=local.audienceScope;}
    get('session-context-status').textContent = dailyView?(value.ended?'This conversation has ended. Sign in to continue.':!value.endpoint?'Session settings have not been saved for this sign-in. Choose a conversation context and save.':value.endpoint.privacyClass==='public'?'Private context is withheld for this sign-in. Your choice stays in effect until you change and save it.':mode==='audio'?'Text and voice are configured. Unlock only when this desktop is private. The microphone starts only when you choose Voice.':'Text is configured. Unlock only when this desktop is private.'):value.ended?'This conversation has ended. Sign in again to start a different conversation here.':`Session revision ${revision} · ${value.endpoint?.privacyClass === 'personal' ? 'Approved context allowed in this authenticated session' : 'Unknown audience: private context withheld'}. Physical speaker identity remains unverified.`;
    lastCheckedSessionStatus=get('session-context-status').textContent;renderSessionDraftStatus();renderSessionDraftControls();
    if(!dailyView)get('session-context-details').textContent = JSON.stringify({ runtimeSelfContext: value.runtimeSelfContext, limitations: value.limitations }, null, 2);
  };
  const refresh = async (/*BEGIN_NATIVE_DAILY_SESSION_REFRESH1*/admitted=()=>true/*END_NATIVE_DAILY_SESSION_REFRESH1*/) => {
    const ticket = epoch;setupMetadata=captureSetupMetadata(null,'checking');await Promise.all([projectionReady,sessionDraftReady]);if(/*BEGIN_NATIVE_DAILY_SESSION_REFRESH1*/!admitted()||/*END_NATIVE_DAILY_SESSION_REFRESH1*/ticket!==epoch)return;const ownerTicket=++ownerRequestSequence,scopeTicket=projection?.begin()??null;
    try{const value = await window.lifestreamAuth.request('/api/runtime/v1/session-context');if (/*BEGIN_NATIVE_DAILY_SESSION_REFRESH1*/admitted()&&/*END_NATIVE_DAILY_SESSION_REFRESH1*/ticket === epoch&&ownerTicket===ownerRequestSequence&&(!projection||projection.accept(value,scopeTicket))){render(value);announceScope();}}
    catch(error){if(ticket===epoch)throw {error,scopeTicket,ownerTicket};}
  };
  const run = fn => async () => { const ticket=epoch;try { await fn(); } catch (failure) {if(ticket!==epoch||(failure.ownerTicket!==undefined&&failure.ownerTicket!==ownerRequestSequence)||(failure.scopeTicket&&!projection?.reject(failure.scopeTicket)))return;const error=failure.error??failure;if(error.localInput===true){get('session-context-status').textContent=error.message;return;}revision = null;setupMetadata=captureSetupMetadata(null,'unavailable');renderSetupPrompt(null);if(!failure.scopeTicket)projection?.invalidate();announceScope(); get('session-context-status').textContent = `${error.message} Refresh session state before applying again.`;renderSessionDraftControls(); } };
  get('session-context-refresh').onclick = async()=>{if(!dailyView)return run(refresh)();await sessionDraftReady;if(!draftMethodsCurrent()||draftDisposed)return;let checked;const accepted=await draftCoordinator.requestNavigation({from:'settings',to:'session-settings-check',proceed:()=>{checked=run(refresh)();}});if(accepted)await checked;};
  get('session-context-apply').onclick = run(async () => {
    if(pendingSave||draftDisposed)return;
    if (revision === null) throw new Error('Current session state is unavailable.');
    const desiredMode=dailyView?get('session-mode').value:mode,audienceScope=get('session-audience').value;
    if(!['text','audio'].includes(desiredMode))throw Object.assign(new Error('Choose a supported session mode.'),{localInput:true});
    if(dailyView&&desiredMode==='audio'&&speechTransportConfigured!==true)throw Object.assign(new Error(speechTransportConfigured===false?'Text and voice is unavailable because speech transport is not configured. Choose Text.':'Voice transport availability has not been checked. Check current settings or choose Text.'),{localInput:true});
    if(!['unknown','authenticatedSession'].includes(audienceScope))throw Object.assign(new Error('Choose whether this sign-in should withhold or use approved context.'),{localInput:true});
    if(dailyView&&lastSettings&&lastSettings.revision===revision&&lastSettings.authentication===authenticationIdentity()&&projection?.read()&&lastSettings.mode===desiredMode&&lastSettings.audienceScope===audienceScope){get('session-context-status').textContent='Your settings are already up to date.';return;}
    const previousRevision=revision, ticket = epoch,ownerTicket=++ownerRequestSequence;
    const saveRequest={ticket,ownerTicket};pendingSave=saveRequest;renderSessionDraftControls();try{
    projection?.invalidate();announceScope();const scopeTicket=projection?.begin()??null;
    let value;try{value = await window.lifestreamAuth.request('/api/runtime/v1/session-context', { expectedRevision: revision, bindingKey: bindingKey(), mode:desiredMode, audienceScope }, true);}catch(error){throw {error,scopeTicket,ownerTicket};}
    if (ticket !== epoch||ownerTicket!==ownerRequestSequence) return;
    if(projection&&!projection.accept(value,scopeTicket))return;render(value);announceScope();
    if(value.revision!==previousRevision)window.dispatchEvent(new CustomEvent('lifestream-session-context'));
    }finally{if(pendingSave===saveRequest){pendingSave=null;renderSessionDraftStatus();renderSessionDraftControls();}}
  });
  const authenticationIdentity=()=>JSON.stringify([window.lifestreamAuth.mode,window.lifestreamAuth.session?.principalId??null,window.lifestreamAuth.session?.sessionId??null,window.lifestreamUserContext?.read()?.contextRef??null]);
  const authChanged = () => {
    const authentication=authenticationIdentity();
    if(authentication===lastAuthentication){if(!panel.hidden)return run(refresh)();return;}lastAuthentication=authentication;
    retireSessionDraft();epoch++; revision = null; mode = 'text';lastSettings=null;setupMetadata=null;renderSetupPrompt(null);
    projection?.invalidate();announceScope();
    if(!dailyView)get('session-context-details').textContent = ''; get('session-context-status').textContent = '';
    panel.hidden = window.lifestreamAuth.mode !== 'local-password' || !window.lifestreamAuth.session;
    if (!panel.hidden)return run(refresh)();
  };
  let readyMetadataRead=null,readyMetadataAgain=false;
  const reconcileReady=()=>{
    const state=window.lifestreamUserContext?.readScopeState();
    if(state?.phase!=='ready'||state.busy!==false||!window.lifestreamUserContext.read()||!window.lifestreamAuth.session)return Promise.resolve();
    if(authenticationIdentity()===lastAuthentication&&revision!==null)return Promise.resolve();
    if(readyMetadataRead){readyMetadataAgain=true;return readyMetadataRead;}
    readyMetadataRead=Promise.resolve(authChanged()).finally(()=>{readyMetadataRead=null;if(readyMetadataAgain){readyMetadataAgain=false;void reconcileReady();}});return readyMetadataRead;
  };
  window.addEventListener('lifestream-auth', authChanged);
  window.addEventListener('lifestream-effective-subject',authChanged);
  window.addEventListener('lifestream-user-context',event=>{if(event.detail?.phase==='ready'){void reconcileReady();return;}if(!['ready','loading'].includes(event.detail?.phase)){retireSessionDraft();epoch++;revision=null;setupMetadata=null;renderSetupPrompt(null);projection?.invalidate();announceScope();if(!dailyView)get('session-context-details').textContent='';get('session-context-status').textContent='User context is protected. Reconcile before changing disclosure.';}});
  /*BEGIN_NATIVE_DAILY_SESSION_REFRESH1*/
  // A saved-conversation selection changes native session CAS, not disclosure.
  // Retire stale metadata immediately and coalesce only actual selection events.
  let selectionQueued=false,selectionRunning=false,selectionPending=false,selectionEpoch=0,selectionSequence=0;
  const queueSelectionRefresh=()=>{
    if(selectionQueued||selectionRunning||!selectionPending)return;
    selectionQueued=true;
    queueMicrotask(async()=>{
      selectionQueued=false;
      if(!selectionPending)return;
      selectionPending=false;
      const ticket=selectionEpoch,sequence=selectionSequence;
      if(ticket!==epoch||sequence!==ownerRequestSequence)return;
      const authentication=window.lifestreamAuth,session=authentication?.session,contextOwner=window.lifestreamUserContext,envelope=contextOwner?.read();
      const admitted=()=>{
        const state=contextOwner?.readScopeState();
        return !!projection&&!!session&&!!envelope&&authentication===window.lifestreamAuth&&authentication.mode==='local-password'&&session===authentication.session&&contextOwner===window.lifestreamUserContext&&envelope===contextOwner.read()&&state?.phase==='ready'&&state.busy===false&&!panel.hidden&&!document.hidden&&ticket===epoch;
      };
      selectionRunning=true;
      try{await run(async()=>{try{await refresh(admitted);}catch(failure){if(admitted())throw failure;}})();}
      finally{selectionRunning=false;queueSelectionRefresh();}
    });
  };
  window.addEventListener('lifestream-session-projection-invalidated',()=>{
    revision=null;setupMetadata=null;ownerRequestSequence++;projection?.invalidate();announceScope();
    selectionEpoch=epoch;selectionSequence=ownerRequestSequence;selectionPending=true;
    queueSelectionRefresh();
  });
  /*END_NATIVE_DAILY_SESSION_REFRESH1*/
  window.addEventListener('lifestream-session-context',run(refresh));
  void window.lifestreamAuth.ready.then(authChanged);
})();
