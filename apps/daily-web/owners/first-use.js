// A navigation guide, never a private-content or device admission owner.
export function installDailyFirstUse({anchor,authentication,controller,sessionSetup,isAdmitted,openAccount,document:doc=globalThis.document,window:win=globalThis.window}){
 const read=controller?.read,readScopeState=controller?.readScopeState,readSetup=sessionSetup?.read;
 const message=anchor?.querySelector('#daily-session-setup-message'),sessionButton=anchor?.querySelector('#daily-session-setup-open');
 if(!anchor||!message||!sessionButton||typeof read!=='function'||typeof readScopeState!=='function'||typeof readSetup!=='function'||typeof isAdmitted!=='function'||typeof controller.subscribeScope!=='function')return {render(){},dispose(){}};
 let disposed=false,observedSession=null,observedContext=null,paused=false;
 const heading=doc.createElement('h2');heading.textContent='Get ready for your conversation';
 const explanation=doc.createElement('p');explanation.textContent='Account and session settings are separate from private access. Nothing here starts a microphone, camera or playback.';
 const account=doc.createElement('button');account.type='button';account.textContent='Review your account';account.setAttribute('data-first-use-account','');
 const back=doc.createElement('button');back.type='button';back.textContent='Back';back.setAttribute('data-first-use-back','');
 const resume=doc.createElement('button');resume.type='button';resume.textContent='Resume setup';resume.setAttribute('data-first-use-resume','');
 anchor.prepend(heading);anchor.append(explanation,account,back,resume);anchor.setAttribute('aria-label','Conversation setup');
 const original=()=>!disposed&&anchor.isConnected&&win.lifestreamAuth===authentication&&win.lifestreamUserContext===controller&&controller.read===read&&controller.readScopeState===readScopeState&&win.lifestreamDailySessionSetup===sessionSetup&&sessionSetup?.read===readSetup;
 const self=()=>{
  if(!original()||doc.hidden)return null;
  const session=authentication.session,envelope=read.call(controller),state=readScopeState.call(controller),c=envelope?.context;
  if(authentication.mode!=='local-password'||!session||!envelope||envelope.impersonating!==false||state?.phase!=='ready'||state.busy!==false||c?.actorId!==session.principalId||c.effectiveUserId!==session.principalId||c.authenticatedSessionId!==session.sessionId)return null;
  if(!original()||authentication.session!==session||read.call(controller)!==envelope)return null;
  return {session,envelope};
 };
 const render=()=>{
  if(disposed)return;
  if(authentication.session!==observedSession){observedSession=authentication.session;observedContext=null;paused=false;}
  let owner=self();const stage=owner?readSetup.call(sessionSetup):null;
  const after=self();if(!after||after.session!==owner?.session||after.envelope!==owner?.envelope)owner=null;
  if(owner){const c=owner.envelope.context,key=JSON.stringify([owner.envelope.contextRef,c.actorId,c.authenticatedSessionId,c.effectiveUserId,c.installationId,c.generation,c.authorityRevision]);if(key!==observedContext){observedContext=key;paused=false;}}
  // Only the original private owner may end this stage. No cached stage grants
  // readiness, restores a selection, opens a dialog or refreshes the checklist.
  const admitted=!!owner&&doc.documentElement.dataset.audienceProtected!=='true'&&stage==='configured'&&isAdmitted()===true&&self()?.session===owner.session&&read.call(controller)===owner.envelope;
  anchor.dataset.firstUseStage=admitted?'ready':!owner?'unavailable':paused?'paused':stage??'checking';
  anchor.hidden=!original()||doc.hidden||!authentication.session||!owner||admitted;
  message.textContent=paused?'Setup paused. Your saved choices have not changed. Resume whenever you choose.':stage==='unconfigured'?'1. Account connected. 2. Choose privacy and audio for this sign-in. 3. Choose Unlock only when this desktop is private.':stage==='withheld'?'Private context is withheld by your saved choice. You can review it in session settings; returning here never changes it.':stage==='configured'?'Your session settings are saved. Choose Unlock when this desktop is private. Optional setup is available in Settings after private access is ready.':stage==='unavailable'?'Current session settings could not be checked. Open session settings and choose Check current settings to try again.':stage==='ended'?'This conversation has ended. Review your account to continue.':'Checking current session settings. Your private content remains protected.';
  sessionButton.hidden=paused||stage==='ended';sessionButton.disabled=!owner||!['unconfigured','withheld','configured','unavailable'].includes(stage);
  sessionButton.textContent=stage==='unconfigured'?'Set up this sign-in':'Review session settings';
  account.disabled=!owner;back.hidden=paused;back.disabled=!owner;resume.hidden=!paused;resume.disabled=!owner;
 };
 account.onclick=()=>{if(self())openAccount();};
 back.onclick=()=>{if(!self())return;paused=true;render();};
 resume.onclick=()=>{if(!self())return;paused=false;render();};
 const events=['lifestream-auth','lifestream-user-context','lifestream-shell-scope','lifestream-audience'];
 for(const event of events)win.addEventListener(event,render);
 doc.addEventListener('visibilitychange',render);
 const unsubscribe=controller.subscribeScope(render);
 const dispose=()=>{if(disposed)return;disposed=true;unsubscribe();for(const event of events)win.removeEventListener(event,render);doc.removeEventListener('visibilitychange',render);win.removeEventListener('pagehide',dispose);anchor.hidden=true;account.onclick=back.onclick=resume.onclick=null;};
 win.addEventListener('pagehide',dispose);render();
 return {render,dispose};
}
