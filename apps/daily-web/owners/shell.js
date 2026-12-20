/*BEGIN_NATIVE_CHAT1*/const nativeShellChatNodes=new WeakMap();
export function readNativeShellChatAnchors(owner){const read=nativeShellChatNodes.get(owner);return read?read():null;}
/*END_NATIVE_CHAT1*/import {installConversationHistory} from '/daily/owners/conversation-history.js';
import {installActivityWorkspace} from '/daily/owners/activity-workspace.js';
import {workspaceContextBinding} from '/daily/owners/workspace-context.js';
import {getSettingsDraftCoordinator} from '/daily/owners/settings-draft.js';
import { admitUnifiedDesktopProducer, unifiedDesktopConsumerPins } from '/daily/owners/unified-desktop-contracts.js';

const pin = unifiedDesktopConsumerPins['shell-preferences'];
const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const plain = value => value && Object.getPrototypeOf(value) === Object.prototype;
const exact = (value, keys) => plain(value) && Reflect.ownKeys(value).length === keys.length && keys.every(key => Object.getOwnPropertyDescriptor(value,key)?.value !== undefined);
const legacyPreferencePin=Object.freeze({schemaId:'https://lifestream.dev/contracts/shell-preferences/1.0.0',schemaVersion:'1.0.0',digest:'39a1844252e08d3cfa74836982b82e5095b31dc3331e28ffccc6089dd01b3b46'});
export const defaultShellPreferences = () => ({theme:'system',textScale:1,motion:'system',contrast:'system',keyboardHints:true,defaultView:'conversation',layout:{sidebarWidth:256,activityWidth:480,activityExpanded:true,navigationExpanded:true}});
export function shellPreferenceScope(value) {
  if (!exact(value,['actorId','effectiveUserId','endpointRef']) || !Object.values(value).every(uuid)) return null;
  return {actorId:value.actorId,effectiveUserId:value.effectiveUserId,endpointRef:value.endpointRef};
}
export function normalizeShellPreferences(value) {
  if (!exact(value,['theme','textScale','motion','contrast','keyboardHints','defaultView','layout']) || !exact(value.layout,['sidebarWidth','activityWidth','activityExpanded','navigationExpanded'])) return null;
  if (!['system','light','dark'].includes(value.theme) || !['system','reduced','full'].includes(value.motion) || !['system','normal','high'].includes(value.contrast) || !['conversation','history','memory','settings'].includes(value.defaultView)
      || typeof value.keyboardHints !== 'boolean' || typeof value.layout.activityExpanded !== 'boolean' || typeof value.layout.navigationExpanded !== 'boolean' || ![value.textScale,value.layout.sidebarWidth,value.layout.activityWidth].every(Number.isFinite)) return null;
  // The shell uses tighter usable layout bounds inside the producer's budgets.
  return {theme:value.theme,textScale:Math.max(.75,Math.min(2,value.textScale)),motion:value.motion,contrast:value.contrast,keyboardHints:value.keyboardHints,defaultView:value.defaultView,
    layout:{sidebarWidth:Math.round(Math.max(220,Math.min(320,value.layout.sidebarWidth))),activityWidth:Math.round(Math.max(420,Math.min(960,value.layout.activityWidth))),activityExpanded:value.layout.activityExpanded,navigationExpanded:value.layout.navigationExpanded}};
}
export function shellPaneGeometry(values, viewportWidth) {
  const width = Math.max(320,Number.isFinite(viewportWidth)?viewportWidth:320);
  const normalized = normalizeShellPreferences(values) ?? defaultShellPreferences(),layout=normalized.layout;
  const conversationMinimum=360*normalized.textScale,activityMinimum=420*normalized.textScale;
  const fits=sidebar=>width-sidebar-conversationMinimum-64-16>=activityMinimum;
  const mode=width>=1200&&fits(layout.sidebarWidth)?'split':width>=1024&&fits(64)?'compact':'single';
  const sidebarWidth=mode==='compact'?64:layout.sidebarWidth;
  return {mode,sidebarWidth,activityWidth:mode==='single'?Math.min(layout.activityWidth,width-32):Math.max(activityMinimum,Math.min(layout.activityWidth,width-sidebarWidth-conversationMinimum-64-16))};
}

// A restored preference can exceed this viewport. Resize from the pane the user
// actually sees so the first key or pointer movement changes its visible width.
export function shellPaneResizeWidth(values, viewportWidth, name, delta=0) {
  return shellPaneGeometry(values,viewportWidth)[name]+delta;
}

// Local persistence contains only the producing owner's presentation record and
// pin. No inferred endpoint, login identity, transcript or draft is persisted.
export function createShellPreferences({storage=null,now=()=>new Date().toISOString()}={}) {
  let scope=null,revision=0,values=defaultShellPreferences(),generation=0,persistence='sessionOnly';
  const key = () => scope ? `lifestream.shell-preferences.v1/${scope.actorId}/${scope.effectiveUserId}/${scope.endpointRef}` : null;
  const snapshot = () => ({values:structuredClone(values),scope:scope?{...scope}:null,revision,generation,persistence});
  const bind = (nextScope,producerPin=pin) => {
    generation++;scope=shellPreferenceScope(nextScope);revision=0;values=defaultShellPreferences();persistence='sessionOnly';
    if (!scope || !admitUnifiedDesktopProducer('shell-preferences',producerPin)) {scope=null;return snapshot();}
    try {
      const text=storage?.getItem(key());persistence=storage?'available':'sessionOnly';
      if (!text) return snapshot();
      if (text.length>4096) throw Error('Oversized preference record');
      const saved=JSON.parse(text),record=saved?.record;
      const legacy=exact(saved?.producerPin,['schemaId','schemaVersion','digest'])&&Object.keys(legacyPreferencePin).every(key=>saved.producerPin[key]===legacyPreferencePin[key]);
      if (!exact(saved,['producerPin','record']) || !(legacy||admitUnifiedDesktopProducer('shell-preferences',saved.producerPin)) || !exact(record,['schemaVersion','scope','revision','values','updatedAt']) || record.schemaVersion!==(legacy?'1.0.0':pin.schemaVersion)
          || JSON.stringify(shellPreferenceScope(record.scope))!==JSON.stringify(scope) || !Number.isSafeInteger(record.revision) || record.revision<0 || !/Z$/.test(record.updatedAt) || !Number.isFinite(Date.parse(record.updatedAt))) throw Error('Invalid preference record');
      let candidate=record.values;
      if(legacy){if(!exact(candidate,['theme','textScale','motion','contrast','keyboardHints','defaultView','layout'])||!exact(candidate.layout,['sidebarWidth','activityWidth','activityExpanded']))throw Error('Invalid legacy preference values');candidate={...candidate,layout:{...candidate.layout,navigationExpanded:true}};}
      if(!Number.isFinite(candidate?.textScale)||candidate.textScale<.75||candidate.textScale>2||!Number.isInteger(candidate?.layout?.sidebarWidth)||candidate.layout.sidebarWidth<200||candidate.layout.sidebarWidth>480||!Number.isInteger(candidate?.layout?.activityWidth)||candidate.layout.activityWidth<240||candidate.layout.activityWidth>960)throw Error('Saved preferences exceed producer budgets');
      const restored=normalizeShellPreferences(candidate);if(!restored)throw Error('Invalid presentation values');
      values=restored;revision=record.revision;
    } catch {values=defaultShellPreferences();revision=0;persistence='unavailable';}
    return snapshot();
  };
  const update = (nextValues,expectedGeneration=generation) => {
    if (expectedGeneration!==generation) return {accepted:false,...snapshot()};
    const normalized=normalizeShellPreferences(nextValues);if(!normalized)return {accepted:false,...snapshot()};
    if(revision===Number.MAX_SAFE_INTEGER)return {accepted:false,...snapshot()};
    values=normalized;
    revision++;
    if(scope&&storage){try{storage.setItem(key(),JSON.stringify({producerPin:pin,record:{schemaVersion:pin.schemaVersion,scope,revision,values,updatedAt:now()}}));persistence='saved';}catch{persistence='unavailable';}}
    return {accepted:true,...snapshot()};
  };
  const refresh = (nextScope,producerPin=pin,{invalidate=false}={}) => {
    const admitted=admitUnifiedDesktopProducer('shell-preferences',producerPin),next=admitted?shellPreferenceScope(nextScope):null;
    if(!invalidate&&admitted&&JSON.stringify(next)===JSON.stringify(scope))return snapshot();
    return bind(nextScope,producerPin);
  };
  return {bind,refresh,update,snapshot};
}

// Only a current response from the authenticated session owner may bind device
// preferences. A late read, unbinding or sign-out cannot retarget local storage.
export function createSessionPreferenceProjection({session=()=>null,effectiveContext=()=>null,effectiveContextRequired=()=>false,scopeState=()=>null,visible=()=>false}={}) {
  let generation=0,sequence=0,projection=null,bindingMetadata=null;
  const invalidate=()=>{generation++;sequence++;projection=null;bindingMetadata=null;};
  const contextKey=()=>JSON.stringify(effectiveContext());
  const begin=()=>({generation,sequence:++sequence,sessionId:session()?.sessionId,principalId:session()?.principalId,contextKey:contextKey()});
  const isCurrent=ticket=>{const current=session();return ticket.generation===generation&&ticket.sequence===sequence&&!!current&&ticket.sessionId===current.sessionId&&ticket.principalId===current.principalId&&ticket.contextKey===contextKey();};
  const accept=(value,ticket)=>{
    const current=session(),envelope=effectiveContext(),context=envelope?.context;if(!isCurrent(ticket))return false;bindingMetadata=null;
    if(effectiveContextRequired()&&!context){projection=null;return true;}
    const remote=value?.shellPreferenceScope,scope=shellPreferenceScope(remote?.scope);
    // Runtime session CAS revisions and effective-subject generations are separate.
    const revisionCurrent=Number.isSafeInteger(value?.revision)&&value.revision>=0&&value.contextGeneration===value.revision;
    projection=revisionCurrent&&!value.ended&&remote?.authenticatedSessionId===current.sessionId&&admitUnifiedDesktopProducer('shell-preferences',remote?.producerPin)&&scope?.actorId===current.principalId&&scope?.effectiveUserId===(context?.effectiveUserId??current.principalId)&&(!context||context.actorId===current.principalId&&context.authenticatedSessionId===current.sessionId)&&scope?.endpointRef===value?.endpoint?.endpointId?{scope,producerPin:remote.producerPin,authenticatedSessionId:current.sessionId,sessionRevision:value.revision,contextKey:contextKey()}:null;
    if(projection&&envelope&&context&&uuid(value.endpoint?.endpointId)&&Number.isSafeInteger(value.endpoint?.configurationRevision)&&value.endpoint.configurationRevision>=0){
      bindingMetadata={generation,sequence,session:current,envelope,context,response:value,endpoint:value.endpoint,actorId:context.actorId,effectiveUserId:context.effectiveUserId,installationId:context.installationId,authenticatedSessionId:context.authenticatedSessionId,contextRef:envelope.contextRef,contextGeneration:context.generation,authorityRevision:context.authorityRevision,endpointId:value.endpoint.endpointId,sessionRevision:value.revision,endpointRevision:value.endpoint.configurationRevision};
    }
    return true;
  };
  const read=()=>{const current=session();return current&&projection?.authenticatedSessionId===current.sessionId&&projection.scope.actorId===current.principalId&&projection.contextKey===contextKey()?structuredClone(projection):null;};
  const reject=ticket=>{if(!isCurrent(ticket))return false;invalidate();return true;};
  // Metadata only. This does not fetch, select an endpoint or grant authority.
  // The original accept owns all retained references; none leave this closure.
  const readBindingMetadata=()=>{
    const retained=bindingMetadata,startGeneration=generation,startSequence=sequence;
    if(!retained||retained.generation!==startGeneration||retained.sequence!==startSequence)return null;
    const capture=()=>{
      if(visible()!==true)return null;
      const beforeState=scopeState(),authentication=session(),envelope=effectiveContext(),context=envelope?.context,afterState=scopeState();
      if(beforeState?.phase!=='ready'||beforeState.busy!==false||afterState?.phase!=='ready'||afterState.busy!==false||authentication!==retained.session||envelope!==retained.envelope||context!==retained.context||!projection)return null;
      if(authentication.principalId!==retained.actorId||context.actorId!==retained.actorId||context.effectiveUserId!==retained.effectiveUserId||context.installationId!==retained.installationId||context.authenticatedSessionId!==retained.authenticatedSessionId||authentication.sessionId!==retained.authenticatedSessionId||envelope.contextRef!==retained.contextRef||context.generation!==retained.contextGeneration||context.authorityRevision!==retained.authorityRevision||projection.scope.actorId!==retained.actorId||projection.scope.endpointRef!==retained.endpointId||projection.sessionRevision!==retained.sessionRevision)return null;
      if(retained.response.endpoint!==retained.endpoint||retained.response.ended===true||retained.response.revision!==retained.sessionRevision||retained.endpoint.endpointId!==retained.endpointId||retained.endpoint.configurationRevision!==retained.endpointRevision)return null;
      if(!uuid(retained.actorId)||!uuid(retained.effectiveUserId)||!uuid(retained.endpointId)||!Number.isSafeInteger(retained.sessionRevision)||retained.sessionRevision<0||!Number.isSafeInteger(retained.endpointRevision)||retained.endpointRevision<0)return null;
      return {principalId:retained.actorId,effectiveUserId:retained.effectiveUserId,endpointId:retained.endpointId,sessionRevision:retained.sessionRevision,endpointRevision:retained.endpointRevision};
    };
    try{
      const first=capture(),second=capture();
      const finalVisible=visible();
      if(finalVisible!==true||!first||!second||Object.keys(first).some(key=>first[key]!==second[key])||bindingMetadata!==retained||generation!==startGeneration||sequence!==startSequence)return null;
      return Object.freeze(first);
    }catch{return null;}
  };
  return {begin,accept,read,readBindingMetadata,invalidate,isCurrent,reject};
}

// Layout boxes, rather than the absence of a hidden attribute alone, determine
// whether a control can receive useful focus (desktop switchers use display:none).
export function focusVisibleShellControl(candidates) {
  const target=candidates.find(element=>element&&!element.disabled&&!element.closest('[hidden],[inert]')&&element.getClientRects().length>0);
  target?.focus({preventScroll:true});
  return target??null;
}

export function shellDrawerTabTarget(controls,current,backwards=false) {
  const visible=controls.filter(element=>!element.disabled&&element.tabIndex>=0&&!element.closest('[hidden],[inert]')&&element.getClientRects().length>0);
  if(!visible.length)return null;const index=visible.indexOf(current);
  return visible[index<0?(backwards?visible.length-1:0):(index+(backwards?-1:1)+visible.length)%visible.length];
}

// Isolate siblings along the drawer's ancestor path, preserving any pre-existing
// inert state. The drawer stays nested in its existing owner navigation region.
export function isolateShellDrawer(drawer,root,excluded=[]) {
  const previous=new Map();let branch=drawer;
  while(branch&&branch!==root){const parent=branch.parentElement;if(!parent)break;for(const sibling of parent.children){if(sibling===branch||excluded.includes(sibling))continue;previous.set(sibling,sibling.inert);sibling.inert=true;}branch=parent;}
  return ()=>{for(const [element,inert] of previous)element.inert=inert;};
}

// Daily uses the same focus/isolation rules without installing the legacy shell.
export function installDailyNavigationDrawer({navigation,opener,closer,backdrop,fallback=()=>[],isNarrow,document:doc=document,window:win=window}) {
  let opened=false,disposed=false,release=null;
  const narrow=()=>isNarrow?isNarrow():win.matchMedia('(max-width:1023px)').matches;
  const close=({restoreFocus=true}={})=>{
    if(!opened)return;
    opened=false;navigation.classList.remove('open');backdrop.hidden=true;opener.setAttribute('aria-expanded','false');
    release?.();release=null;
    if(restoreFocus)focusVisibleShellControl([opener,closer,...fallback()]);
  };
  const open=()=>{
    if(disposed||!narrow())return false;
    if(opened)return true;
    opened=true;navigation.classList.add('open');backdrop.hidden=false;opener.setAttribute('aria-expanded','true');
    release=isolateShellDrawer(navigation,doc.body,[backdrop]);
    focusVisibleShellControl([closer,...navigation.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')]);
    return true;
  };
  const keydown=event=>{
    if(!opened)return;
    if(event.key==='Escape'){event.preventDefault();close();}
    else if(event.key==='Tab'){
      const target=shellDrawerTabTarget([...navigation.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')],doc.activeElement,event.shiftKey);
      if(target){event.preventDefault();target.focus();}
    }
  };
  const resize=()=>{if(opened&&!narrow())close();};
  opener.setAttribute('aria-controls',navigation.id);opener.setAttribute('aria-expanded','false');
  doc.addEventListener('keydown',keydown);win.addEventListener('resize',resize);
  return {open,close,dispose(){if(disposed)return;close({restoreFocus:false});disposed=true;doc.removeEventListener('keydown',keydown);win.removeEventListener('resize',resize);}};
}

// The activity pane shares the admitted conversation and canonical user context.
// A local Assistant display needs no fabricated hosted-session identity.
export function projectActivityWorkspaceScope({authentication,envelope,conversation,endpoint,privateAllowed=true,contextRequired=true,now=Date.now()}={}) {
  const session=authentication?.session;
  if(authentication?.mode!=='local-password'||!session||!privateAllowed||!conversation||conversation.ended||
    session.expiresAt&&(!Number.isFinite(Date.parse(session.expiresAt))||Date.parse(session.expiresAt)<=now))return null;
  const owner=workspaceContextBinding(envelope,session);
  if(!owner&&contextRequired)return null;
  const actorId=owner?.actorId??session.principalId,effectiveUserId=owner?.effectiveUserId??session.principalId,generation=owner?.generation??0;
  if(!uuid(actorId)||!uuid(effectiveUserId)||!uuid(session.sessionId)||!uuid(conversation.assistantId)||
    conversation.principalId!==actorId||conversation.effectiveUserId!==effectiveUserId||conversation.sessionId!==session.sessionId||conversation.contextGeneration!==generation||
    conversation.conversationId!==null&&!uuid(conversation.conversationId))return null;
  const endpointId=endpoint?.authenticatedSessionId===session.sessionId&&endpoint.scope?.actorId===actorId&&endpoint.scope.effectiveUserId===effectiveUserId&&
    admitUnifiedDesktopProducer('shell-preferences',endpoint.producerPin)?endpoint.scope.endpointRef:null;
  return {actorId,effectiveUserId,authenticatedSessionId:session.sessionId,assistantId:conversation.assistantId,conversationId:conversation.conversationId,
    endpointId:uuid(endpointId)?endpointId:null,contextRef:owner?.contextRef??null,generation,authorityRevision:owner?.authorityRevision??0};
}

export function installShell({workspace,scopeProvider=()=>null,conversationApi=null,conversationContext=()=>null,conversationRoom=null,activityScopeProvider=null,document:doc=document,window:win=window}={}) {
  const rail=doc.querySelector('.rail'),editor=doc.querySelector('.editor'),layout=doc.querySelector('.workspace');
  if(!workspace||!rail||!editor||!layout)return null;
  let storage=null;try{storage=win.localStorage;}catch{/* Layout remains usable without storage. */}
  const preferences=createShellPreferences({storage});
  doc.body.classList.add('unified-shell');
  conversationRoom?.presentUnifiedLayout?.();
  const brand=doc.querySelector('.app-brand');brand.replaceChildren();const wordmark=doc.createElement('strong');wordmark.textContent='Lifestream';brand.append(wordmark);
  const toolbar=doc.createElement('div');toolbar.className='shell-layout-controls';
  toolbar.innerHTML='<button type="button" class="secondary" data-shell-nav aria-controls="shell-navigation">Hide navigation</button><button type="button" class="secondary" data-shell-activity aria-controls="shell-activity">Hide activity</button><button type="button" class="quiet" data-shell-reset>Reset layout</button><div class="shell-region-switch" role="group" aria-label="Main region"><button type="button" data-shell-region="conversation" aria-pressed="true">Conversation</button><button type="button" data-shell-region="activity" aria-pressed="false">Activity</button></div>';
  brand.append(toolbar);
  const legacyToggle=rail.querySelector('.nav-toggle');if(legacyToggle){legacyToggle.dataset.shellNav='';legacyToggle.setAttribute('aria-controls','shell-navigation-region');toolbar.querySelector('[data-shell-nav]').replaceWith(legacyToggle);}
  rail.id='shell-navigation-region';
  const drawerClose=doc.createElement('button');drawerClose.type='button';drawerClose.className='secondary';drawerClose.textContent='Close navigation';drawerClose.hidden=true;rail.prepend(drawerClose);
  const shortcuts=doc.createElement('nav');shortcuts.id='shell-navigation';shortcuts.className='shell-primary-nav';shortcuts.setAttribute('aria-label','Workspace');
  shortcuts.innerHTML='<a href="#conversation" data-shell-route="conversation">Chats</a><a href="#assistants" data-shell-route="assistants">Assistants</a><a href="#library" data-shell-route="library">Library</a>';
  const historyAnchor=doc.createElement('div');historyAnchor.className='shell-conversation-history';shortcuts.append(historyAnchor);
  rail.prepend(shortcuts);
  const footer=doc.createElement('footer');footer.className='shell-account';
  footer.innerHTML='<a href="#preferences" data-shell-route="preferences">Get started</a><a href="#preferences" data-shell-route="preferences">Settings</a><a href="#account" data-shell-route="account">Account &amp; security</a><p data-shell-account></p><label for="shell-theme">Appearance<select id="shell-theme"><option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option></select></label><p data-shell-preferences role="status"></p>';
  const navigationScroll=doc.createElement('div');navigationScroll.className='shell-navigation-scroll';
  for(const child of [...rail.children])navigationScroll.append(child);
  rail.append(navigationScroll,footer);
  const compactNav=doc.createElement('nav');compactNav.className='shell-compact-nav';compactNav.setAttribute('aria-label','Workspace shortcuts');
  compactNav.innerHTML='<a href="#conversation" data-shell-route="conversation" aria-label="Chats" title="Chats">C</a><a href="#assistants" data-shell-route="assistants" aria-label="Assistants" title="Assistants">A</a><a href="#library" data-shell-route="library" aria-label="Library" title="Library">L</a><a href="#preferences" data-shell-route="preferences" aria-label="Settings" title="Settings">S</a><button type="button" class="secondary" data-shell-drawer aria-controls="shell-navigation-region" aria-label="All workspace views" title="All workspace views">…</button>';
  rail.before(compactNav);
  const backdrop=doc.createElement('button');backdrop.type='button';backdrop.className='shell-drawer-backdrop';backdrop.tabIndex=-1;backdrop.setAttribute('aria-label','Close navigation');backdrop.hidden=true;layout.before(backdrop);
  const activity=doc.createElement('aside');activity.id='shell-activity';activity.className='shell-activity';activity.setAttribute('aria-labelledby','shell-activity-title');
  activity.innerHTML='<h2 id="shell-activity-title">Activity</h2><div data-shell-activity-workspace></div><a href="#conversation" data-shell-route="conversation">Return to Conversation</a>';
  const separator = (name,label,controlled) => {const el=doc.createElement('div');el.className='shell-separator';el.dataset.shellResize=name;el.tabIndex=0;el.setAttribute('role','separator');el.setAttribute('aria-orientation','vertical');el.setAttribute('aria-label',label);el.setAttribute('aria-controls',controlled);return el;};
  const navSeparator=separator('sidebarWidth','Navigation width','shell-navigation-region'),activitySeparator=separator('activityWidth','Activity width','shell-activity');
  rail.after(navSeparator);editor.after(activitySeparator,activity);
  const skips=doc.createElement('div');skips.className='shell-skip-links';skips.innerHTML='<a class="skip-link" href="#shell-navigation">Skip to navigation</a><a class="skip-link" href="#shell-activity-title">Skip to activity</a>';brand.before(skips);shortcuts.tabIndex=-1;activity.querySelector('h2').tabIndex=-1;
  let drawerOpen=false,drawerOpener=null,drawerRelease=null,region='conversation',lastSession=null,disposed=false,lastMode=null,restoredPresentation=null,activityWorkspace=null,expandedBookmark=null,rendering=false,renderAgain=false;
  const presentationKey=context=>context?JSON.stringify([context.actorId,context.authenticatedSessionId,context.effectiveUserId]):null;
  const restoreRegion=()=>{const context=win.lifestreamUserContext?.read()?.context;if(restoredPresentation&&restoredPresentation.key===presentationKey(context)){region=restoredPresentation.region;const current=preferences.snapshot();if(restoredPresentation.values&&current.scope?.actorId===context.actorId&&current.scope.effectiveUserId===context.effectiveUserId&&current.scope.endpointRef===restoredPresentation.preferenceScope?.endpointRef&&JSON.stringify(current.values)!==JSON.stringify(restoredPresentation.values))preferences.update(restoredPresentation.values);}};
  const listeners=[];
  const on=(target,event,handler,capture=false)=>{target.addEventListener(event,handler,capture);listeners.push(()=>target.removeEventListener(event,handler,capture));};
  const media=win.matchMedia?.('(prefers-color-scheme: dark)');
  const render=()=>{
    if(rendering){renderAgain=true;return;}rendering=true;
    try{
    activityWorkspace?.refresh();
    const state=preferences.snapshot(),values=state.values,geometry=shellPaneGeometry(values,win.innerWidth),authenticated=win.lifestreamAuth?.mode!=='local-password'||!!win.lifestreamAuth.session,activityCollapsed=!values.layout.activityExpanded,navigationCollapsed=!values.layout.navigationExpanded;
    if((!authenticated||activityCollapsed)&&expandedBookmark){expandedBookmark=null;activityWorkspace?.setExpanded?.(false);}
    const maximized=!!expandedBookmark;
    layout.dataset.activityMaximized=String(maximized);
    if(lastMode!==geometry.mode){drawerOpen=false;lastMode=geometry.mode;}
    doc.documentElement.dataset.shellTheme=values.theme==='system'?(media?.matches?'dark':'light'):values.theme;
    doc.documentElement.dataset.shellMotion=values.motion;doc.documentElement.dataset.shellContrast=values.contrast;
    doc.documentElement.style.setProperty('--shell-text-scale',String(values.textScale));
    layout.style.setProperty('--shell-sidebar-width',`${geometry.sidebarWidth}px`);layout.style.setProperty('--shell-activity-width',`${geometry.activityWidth}px`);layout.style.setProperty('--shell-conversation-minimum',`${360*values.textScale}px`);
    layout.dataset.shellMode=geometry.mode;layout.dataset.navigationCollapsed=String(navigationCollapsed);layout.dataset.activityCollapsed=String(activityCollapsed);
    rail.hidden=!authenticated||maximized||(geometry.mode==='split'?navigationCollapsed:!drawerOpen);
    rail.classList.toggle('navigation-open',!rail.hidden);rail.classList.toggle('shell-drawer',geometry.mode!=='split');
    compactNav.hidden=!authenticated||maximized||geometry.mode!=='compact';backdrop.hidden=rail.hidden||geometry.mode==='split';
    drawerClose.hidden=backdrop.hidden;
    if(!backdrop.hidden&&!drawerRelease)drawerRelease=isolateShellDrawer(rail,doc.body,[backdrop]);else if(backdrop.hidden&&drawerRelease){drawerRelease();drawerRelease=null;}
    activity.hidden=!authenticated||activityCollapsed||(!maximized&&geometry.mode==='single'&&region!=='activity');
    editor.hidden=maximized||geometry.mode==='single'&&region==='activity'&&authenticated&&!activityCollapsed;
    navSeparator.hidden=maximized||geometry.mode!=='split'||rail.hidden;activitySeparator.hidden=maximized||geometry.mode==='single'||activity.hidden;
    activityWorkspace?.setVisible(!activity.hidden);
    toolbar.querySelector('[data-shell-nav]').textContent=rail.hidden?'Show navigation':'Hide navigation';toolbar.querySelector('[data-shell-nav]').setAttribute('aria-expanded',String(!rail.hidden));compactNav.querySelector('[data-shell-drawer]').setAttribute('aria-expanded',String(!rail.hidden));
    toolbar.querySelector('[data-shell-activity]').textContent=activityCollapsed?'Show activity':'Hide activity';toolbar.querySelector('[data-shell-activity]').setAttribute('aria-expanded',String(!activity.hidden));
    for(const button of toolbar.querySelectorAll('[data-shell-region]'))button.setAttribute('aria-pressed',String(button.dataset.shellRegion===region));
    toolbar.querySelector('[data-shell-region="conversation"]').textContent=workspace.currentDestination?.()==='conversation'?'Conversation':'Workspace';
    const destination=workspace.currentDestination?.();for(const link of [shortcuts,footer,compactNav].flatMap(container=>[...container.querySelectorAll('[data-shell-route]')])){if(link.dataset.shellRoute===destination)link.setAttribute('aria-current','page');else link.removeAttribute('aria-current');}
    for(const [el,value,min,max] of [[navSeparator,geometry.sidebarWidth,220,320],[activitySeparator,geometry.activityWidth,420,Math.max(420,win.innerWidth-geometry.sidebarWidth-440)]]){el.setAttribute('aria-valuenow',String(value));el.setAttribute('aria-valuemin',String(min));el.setAttribute('aria-valuemax',String(max));}
    footer.querySelector('#shell-theme').value=values.theme;
    footer.querySelector('[data-shell-account]').textContent=win.lifestreamAuth?.session?'Current signed-in account':'No local account is signed in';
    footer.querySelector('[data-shell-preferences]').textContent=state.persistence==='saved'?'Appearance saved for this user and endpoint.':state.persistence==='unavailable'?'Appearance storage is unavailable; this page remains usable.':state.scope?'Appearance applies to this user and endpoint.':'Appearance applies to this page. A verified endpoint binding is not available.';
    if((rail.hidden&&rail.contains(doc.activeElement))||(activity.hidden&&activity.contains(doc.activeElement))||(editor.hidden&&editor.contains(doc.activeElement))||(compactNav.hidden&&compactNav.contains(doc.activeElement))||(navSeparator.hidden&&doc.activeElement===navSeparator)||(activitySeparator.hidden&&doc.activeElement===activitySeparator)){
      const restore=rail.contains(doc.activeElement)?'[data-shell-nav]':activity.contains(doc.activeElement)?'[data-shell-activity]':'[data-shell-region="activity"]';
      focusVisibleShellControl([toolbar.querySelector(restore),toolbar.querySelector('[data-shell-reset]'),doc.querySelector('#page-title')]);
    }
    }finally{rendering=false;}
    if(renderAgain){renderAgain=false;render();}
  };
  const change=update=>{restoredPresentation=null;const state=preferences.snapshot(),values=state.values;update(values);preferences.update(values,state.generation);render();};
  const restoreActivityExpansion=()=>{if(!expandedBookmark)return;({region,drawerOpen}=expandedBookmark);expandedBookmark=null;activityWorkspace?.setExpanded?.(false);};
  const navigate=id=>{restoreActivityExpansion();region='conversation';drawerOpen=false;workspace.navigate(id);render();};
  on(doc,'click',event=>{const link=event.target.closest?.('[data-shell-route]');if(link){event.preventDefault();navigate(link.dataset.shellRoute);}},true);
  on(footer.querySelector('#shell-theme'),'change',event=>change(values=>{values.theme=event.target.value;}));
  const toggleNavigation=event=>{if(shellPaneGeometry(preferences.snapshot().values,win.innerWidth).mode==='split')change(values=>{values.layout.navigationExpanded=!values.layout.navigationExpanded;});else{if(!drawerOpen)drawerOpener=event.currentTarget;drawerOpen=!drawerOpen;}render();if(!rail.hidden)focusVisibleShellControl([drawerClose,shortcuts.querySelector('a'),rail]);else focusVisibleShellControl([drawerOpener,toolbar.querySelector('[data-shell-nav]')]);};
  const closeDrawer=()=>{if(!drawerOpen)return;drawerOpen=false;render();focusVisibleShellControl([drawerOpener,toolbar.querySelector('[data-shell-nav]')]);drawerOpener=null;};
  on(toolbar.querySelector('[data-shell-nav]'),'click',toggleNavigation);on(compactNav.querySelector('[data-shell-drawer]'),'click',toggleNavigation);on(backdrop,'click',closeDrawer);on(drawerClose,'click',closeDrawer);
  on(doc,'keydown',event=>{if(backdrop.hidden)return;if(event.key==='Escape'){event.preventDefault();closeDrawer();}else if(event.key==='Tab'){const target=shellDrawerTabTarget([...rail.querySelectorAll('a[href],button,input,select,textarea,[tabindex]')],doc.activeElement,event.shiftKey);if(target){event.preventDefault();target.focus();}}});
  on(toolbar.querySelector('[data-shell-activity]'),'click',()=>change(values=>{values.layout.activityExpanded=!values.layout.activityExpanded;if(values.layout.activityExpanded)region='activity';}));
  on(toolbar.querySelector('[data-shell-reset]'),'click',()=>{restoreActivityExpansion();drawerOpen=false;region='conversation';change(values=>{values.layout=defaultShellPreferences().layout;});});
  for(const button of toolbar.querySelectorAll('[data-shell-region]'))on(button,'click',()=>{restoreActivityExpansion();restoredPresentation=null;region=button.dataset.shellRegion;if(region==='activity')change(values=>{values.layout.activityExpanded=true;});else render();});
  const resize=(name,value)=>change(values=>{values.layout[name]=value;});
  for(const el of [navSeparator,activitySeparator]){
    const name=el.dataset.shellResize,min=name==='sidebarWidth'?220:420,max=()=>name==='sidebarWidth'?320:Math.max(420,win.innerWidth-shellPaneGeometry(preferences.snapshot().values,win.innerWidth).sidebarWidth-360*preferences.snapshot().values.textScale-80);
    on(el,'keydown',event=>{let value=shellPaneResizeWidth(preferences.snapshot().values,win.innerWidth,name);if(event.key==='Home')value=min;else if(event.key==='End')value=max();else if(['ArrowLeft','ArrowRight'].includes(event.key))value+=(event.key==='ArrowRight'?16:-16)*(name==='activityWidth'?-1:1);else return;event.preventDefault();resize(name,value);});
    on(el,'pointerdown',event=>{if(event.button!==0)return;event.preventDefault();const x=event.clientX,start=preferences.snapshot(),viewportWidth=win.innerWidth;el.setPointerCapture?.(event.pointerId);const move=e=>{if(preferences.snapshot().generation!==start.generation)return;resize(name,shellPaneResizeWidth(start.values,viewportWidth,name,(e.clientX-x)*(name==='activityWidth'?-1:1)));};const stop=()=>{el.removeEventListener('pointermove',move);el.removeEventListener('pointerup',stop);el.removeEventListener('pointercancel',stop);};el.addEventListener('pointermove',move);el.addEventListener('pointerup',stop);el.addEventListener('pointercancel',stop);});
  }
  const scopeChanged=event=>{const session=win.lifestreamAuth?.session?.sessionId??null,invalidate=session!==lastSession||event?.type==='lifestream-effective-subject';lastSession=session;let projection=null;try{projection=scopeProvider();}catch{/* Missing owner scope never removes navigation. */}const previous=preferences.snapshot(),current=preferences.refresh(projection?.scope??null,projection?.producerPin??pin,{invalidate});if(current.generation!==previous.generation){restoreActivityExpansion();drawerOpen=false;region='conversation';}restoreRegion();render();};
  on(win,'lifestream-auth',scopeChanged);on(win,'lifestream-effective-subject',scopeChanged);on(win,'lifestream-session-context',scopeChanged);
  on(win,'lifestream-shell-scope',scopeChanged);
  on(win,'lifestream-user-context',scopeChanged);on(win,'lifestream-assistant',scopeChanged);on(win,'lifestream-relationship',scopeChanged);
  on(win,'lifestream-navigation',()=>{restoreActivityExpansion();restoredPresentation=null;region='conversation';drawerOpen=false;render();});
  on(win,'lifestream-workspace-anchor',event=>{
    if(event.detail?.anchor==='shell-navigation'){drawerOpen=shellPaneGeometry(preferences.snapshot().values,win.innerWidth).mode!=='split';if(drawerOpen)drawerOpener=doc.activeElement;change(values=>{values.layout.navigationExpanded=true;});}
    else if(event.detail?.anchor==='shell-activity-title'){region='activity';change(values=>{values.layout.activityExpanded=true;});}
    else if(event.detail?.anchor==='page-title')region='conversation';
    render();
  });
  on(win,'resize',render);if(media?.addEventListener)on(media,'change',render);
  on(win,'lifestream-audience',scopeChanged);
  const history=conversationApi?installConversationHistory({anchor:historyAnchor,timelineAnchor:conversationRoom?.timelineAnchor,api:conversationApi,scope:()=>{const auth=win.lifestreamAuth,c=conversationContext(),envelope=win.lifestreamUserContext?.read(),inputState=win.lifestreamUserContext?.readScopeState?.();if(win.lifestreamUserContext&&(!envelope||inputState?.phase!=='ready'||inputState.busy!==false))return null;return auth?.mode==='local-password'&&auth.session&&c?.assistantId?{principalId:auth.session.principalId,effectiveUserId:envelope?.context.effectiveUserId??auth.session.principalId,contextGeneration:envelope?.context.generation??0,sessionId:auth.session.sessionId,assistantId:c.assistantId,privateAllowed:doc.documentElement.dataset.audienceProtected!=='true',actorName:envelope?.actor.username,effectiveUserName:envelope?.effectiveUser.username}:null;},navigate:async()=>{if(!await workspace.navigate('conversation'))return false;return getSettingsDraftCoordinator().requestNavigation({from:'conversation',to:'conversation-selection',proceed:()=>{region='conversation';drawerOpen=false;render();}});},document:doc,window:win,onSelection:selection=>{conversationRoom?.selectionChanged();/*BEGIN_NATIVE_DAILY_SESSION_REFRESH1*/if(selection)win.dispatchEvent(new win.CustomEvent('lifestream-session-projection-invalidated'));/*END_NATIVE_DAILY_SESSION_REFRESH1*/activityWorkspace?.refresh();}}):null;
  if(history)conversationRoom?.attachHistory(history);
  activityWorkspace=installActivityWorkspace({anchor:activity.querySelector('[data-shell-activity-workspace]'),scope:activityScopeProvider??(()=>projectActivityWorkspaceScope({authentication:win.lifestreamAuth,envelope:win.lifestreamUserContext?.read(),conversation:conversationRoom?.readActivityScope?.(),endpoint:scopeProvider(),privateAllowed:doc.documentElement.dataset.audienceProtected!=='true',contextRequired:!!win.lifestreamUserContext})),presentation:conversationRoom?.presentation,api:conversationApi,fullscreenAnchor:activity,onExpanded:expanded=>{if(expanded){if(!expandedBookmark)expandedBookmark={region,drawerOpen};drawerOpen=false;}else restoreActivityExpansion();render();},document:doc,window:win});
  scopeChanged();
  /*BEGIN_NATIVE_CHAT1*/const nativeChatShellOwner=/*END_NATIVE_CHAT1*/{preferences,history,activity:activityWorkspace,presentation:()=>({region,values:preferences.snapshot().values,preferenceScope:preferences.snapshot().scope}),restorePresentation({region:next,values,preferenceScope,context}){const key=presentationKey(context);if(!key||key!==presentationKey(win.lifestreamUserContext?.read()?.context))return false;restoredPresentation={key,region:next==='activity'?'activity':'conversation',...(values&&shellPreferenceScope(preferenceScope)?{values:normalizeShellPreferences(values),preferenceScope:shellPreferenceScope(preferenceScope)}:{})};restoreRegion();render();return true;},refreshScope:scopeChanged,dispose(){if(disposed)return;disposed=true;activityWorkspace?.dispose();history?.dispose();drawerRelease?.();for(const remove of listeners)remove();}};
/*BEGIN_NATIVE_CHAT1*/nativeShellChatNodes.set(nativeChatShellOwner,()=>disposed||nativeChatShellOwner.history!==history?null:Object.freeze({history:historyAnchor}));return nativeChatShellOwner;/*END_NATIVE_CHAT1*/
}

/*BEGIN_NATIVE_DAILY_PRODUCT12*/
// This creator owns one genuine installed History and its original Room.
// No caller can register an owner or mint a background-input binding.
export function installDailyShell({historyAnchor,room,api,context,document:doc=document,window:win=window}){
 if(!historyAnchor||historyAnchor.ownerDocument!==doc||!historyAnchor.isConnected||!room?.timelineAnchor)throw Error('The Daily conversation owners are unavailable.');
 let disposed=false;
 const scope=()=>{const auth=win.lifestreamAuth,envelope=win.lifestreamUserContext?.read(),state=win.lifestreamUserContext?.readScopeState(),selected=context();
  if(auth?.mode!=='local-password'||!auth.session||!envelope||state?.phase!=='ready'||state.busy!==false||!selected?.assistantId||envelope.context.actorId!==auth.session.principalId||envelope.context.authenticatedSessionId!==auth.session.sessionId)return null;
  return {principalId:auth.session.principalId,effectiveUserId:envelope.context.effectiveUserId,contextGeneration:envelope.context.generation,sessionId:auth.session.sessionId,assistantId:selected.assistantId,privateAllowed:doc.documentElement.dataset.audienceProtected!=='true',actorName:envelope.actor.username,effectiveUserName:envelope.effectiveUser.username};
 };
 let selectionMetadataPending=null,selectionMetadataQueued=false;
 const queueDailySelectionMetadata=()=>{
  if(disposed||selectionMetadataQueued||!selectionMetadataPending)return;
  const current=history.readBindingState(),expected=selectionMetadataPending;
  if(!historyAnchor.isConnected||historyAnchor.ownerDocument!==doc||!current||current.generation!==expected.generation||current.conversationId!==expected.conversationId){selectionMetadataPending=null;return;}
  if(current.busy||current.pending||history.readTimelineState().loading)return;
  selectionMetadataQueued=true;queueMicrotask(()=>{
   selectionMetadataQueued=false;if(disposed||selectionMetadataPending!==expected)return;
   const final=history.readBindingState();
   if(!historyAnchor.isConnected||historyAnchor.ownerDocument!==doc||!final||final.generation!==expected.generation||final.conversationId!==expected.conversationId){selectionMetadataPending=null;return;}
   if(final.busy||final.pending||history.readTimelineState().loading)return;
   selectionMetadataPending=null;win.dispatchEvent(new win.CustomEvent('lifestream-session-projection-invalidated'));
  });
 };
 const history=installConversationHistory({anchor:historyAnchor,timelineAnchor:room.timelineAnchor,api,scope,navigate:async()=>getSettingsDraftCoordinator().requestNavigation({from:'conversation',to:'conversation-selection',proceed:()=>{}}),document:doc,window:win,dailyView:true,conversationRoom:room,draftCoordinator:getSettingsDraftCoordinator(),onSelection:selection=>{room.selectionChanged();selectionMetadataPending=selection?{conversationId:selection.conversationId,generation:history.readBindingState()?.generation}:null;queueDailySelectionMetadata();}});
 const stopSelectionMetadata=history.subscribeBinding(queueDailySelectionMetadata);
 let storage=null;try{storage=win.localStorage;}catch{/* Local layout persistence is optional. */}
 const preferences=createShellPreferences({storage});
 const refreshScope=()=>{const projection=win.lifestreamShellScope?.read(),value=preferences.refresh(projection?.scope??null,projection?.producerPin??pin),v=value.values;doc.documentElement.dataset.theme=v.theme;doc.documentElement.style.setProperty('--shell-text-scale',String(v.textScale));};
 const owner={history,preferences,refreshScope,dispose(){if(disposed)return;disposed=true;selectionMetadataPending=null;stopSelectionMetadata();for(const name of events)win.removeEventListener(name,refreshScope);history.dispose();}};
 nativeShellChatNodes.set(owner,()=>disposed||Object.getOwnPropertyDescriptor(owner,'history')?.value!==history?null:Object.freeze({history:historyAnchor}));
 room.attachHistory(history);
 const events=['lifestream-shell-scope','lifestream-auth','lifestream-effective-subject'];for(const name of events)win.addEventListener(name,refreshScope);refreshScope();return owner;
}
/*END_NATIVE_DAILY_PRODUCT12*/
