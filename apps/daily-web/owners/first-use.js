// Only show a recovery action when the browser can't start a conversation.
// The server and the privacy owner independently decide whether to show chat.
export function installDailyFirstUse({anchor,authentication,controller,sessionSetup,isAdmitted,openAccount,document:doc=globalThis.document,window:win=globalThis.window}){
 const read=controller?.read,readScopeState=controller?.readScopeState,readSetup=sessionSetup?.read;
 const message=anchor?.querySelector('#daily-session-setup-message'),sessionButton=anchor?.querySelector('#daily-session-setup-open');
 if(!anchor||!message||!sessionButton||typeof read!=='function'||typeof readScopeState!=='function'||typeof readSetup!=='function'||typeof isAdmitted!=='function'||typeof controller.subscribeScope!=='function')return {render(){},dispose(){}};
 let disposed=false;
 const account=doc.createElement('button');account.type='button';account.textContent='Open account';account.setAttribute('data-first-use-account','');
 anchor.append(account);anchor.setAttribute('aria-label','Chat access');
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
  const owner=self(),stage=owner?readSetup.call(sessionSetup):null;
  const admitted=!!owner&&doc.documentElement.dataset.audienceProtected!=='true'&&stage==='configured'&&isAdmitted()===true;
  const after=self(),current=!!owner&&after?.session===owner.session&&after.envelope===owner.envelope;
  anchor.dataset.firstUseStage=!current?'unavailable':admitted?'ready':stage??'checking';
  // A configured but locked or shared desktop already has privacy controls.
  // Never display another setup workflow while the owner reconnects.
  const settings=current&&['unconfigured','withheld','unavailable'].includes(stage);
  account.hidden=!current||stage!=='ended';account.disabled=account.hidden;
  sessionButton.hidden=!settings;sessionButton.disabled=!settings;
  anchor.hidden=!settings&&account.hidden;
  message.textContent=anchor.hidden?'':stage==='withheld'?'Private chats are hidden on this browser.':stage==='unavailable'?'Chat settings could not be checked.':stage==='ended'?'Sign in again to start a chat.':'Choose how to chat on this browser.';
  sessionButton.textContent='Open chat settings';
 };
 account.onclick=()=>{if(!account.hidden&&self()&&readSetup.call(sessionSetup)==='ended')openAccount();};
 const events=['lifestream-auth','lifestream-user-context','lifestream-shell-scope','lifestream-audience'];
 for(const event of events)win.addEventListener(event,render);
 doc.addEventListener('visibilitychange',render);
 const unsubscribe=controller.subscribeScope(render);
 const dispose=()=>{if(disposed)return;disposed=true;unsubscribe();for(const event of events)win.removeEventListener(event,render);doc.removeEventListener('visibilitychange',render);win.removeEventListener('pagehide',dispose);anchor.hidden=true;account.onclick=null;};
 win.addEventListener('pagehide',dispose);render();
 return {render,dispose};
}
