// Account chrome describes authentication, never private-content permission.
// A successful sign-in closes only after the original context owner has loaded
// and admitted that same session; an Assistant or unlocked audience is separate.
export function installDailyAccountSessionProjection({authentication,controller,dialog,name,initial,detail,status,document:doc=globalThis.document,window:win=globalThis.window}){
 let disposed=false,observed=null,pending=null,lastStatus=null;
 const retry=status?doc.createElement('button'):null;
 if(retry){retry.type='button';retry.className='secondary';retry.textContent='Try again';retry.hidden=true;retry.onclick=()=>authentication.session?controller.refresh():authentication.retryConnection?.();status.after(retry);}
 const key=session=>session&&typeof session.principalId==='string'&&typeof session.sessionId==='string'?JSON.stringify([session.principalId,session.sessionId]):null;
 const render=()=>{
  if(disposed)return;
  const session=authentication.session,current=key(session),state=controller.readScopeState(),envelope=controller.read(),verdict=authentication.authenticationStatus??'checking';
  if(current!==observed){observed=current;pending=current;}
  const admitted=!!current&&state.phase==='ready'&&state.busy===false&&envelope?.context.actorId===session.principalId&&envelope.context.authenticatedSessionId===session.sessionId&&controller.read()===envelope&&authentication.session===session;
  const identified=admitted&&(!envelope.impersonating||!doc.hidden&&doc.documentElement?.dataset.audienceProtected==='false');
  name.textContent=identified?envelope.effectiveUser.username:'Your account';initial.textContent=identified?envelope.effectiveUser.username.slice(0,1):'?';
  detail.textContent=!current?(verdict==='checking'?'Checking account…':verdict==='unauthenticated'?'Sign in':verdict==='setupRequired'?'Set up account':'Connection unavailable'):admitted?(envelope.impersonating?'Acting as':'Signed in'):['checking','loading'].includes(state.phase)?'Signed in · Connecting…':'Signed in · Reconnecting…';
  if(retry){retry.textContent=current?'Try again':'Retry connection';retry.hidden=current?admitted||state.busy||['checking','loading'].includes(state.phase):verdict!=='unavailable';retry.disabled=current?state.busy:verdict==='checking';}
  const statusKey=JSON.stringify([current,state.phase,state.busy,verdict]);
  if(status&&current&&statusKey!==lastStatus&&authentication.lastAuthentication!=='setup')status.textContent=admitted?'Signed in.':state.busy||['checking','loading'].includes(state.phase)?'Signed in. Opening your workspace…':'You are signed in, but your workspace could not be loaded. Try again.';
  if(status&&!current&&statusKey!==lastStatus&&verdict!=='setupRequired')status.textContent=verdict==='checking'?'Checking local authentication…':verdict==='unauthenticated'?'Sign in to continue.':'Could not check your sign-in. Retry connection.';
  lastStatus=statusKey;
  if(!current){if(authentication.mode==='local-password'&&['unauthenticated','setupRequired'].includes(verdict)&&!doc.hidden&&!dialog.open)dialog.showModal();return;}
  if(admitted&&pending===current){pending=null;if(authentication.lastAuthentication!=='setup'&&dialog.open)dialog.close();}
 };
 const unsubscribe=controller.subscribeScope(render);win.addEventListener('lifestream-auth',render);win.addEventListener('lifestream-audience',render);doc.addEventListener('visibilitychange',render);
 return {render,dispose(){if(disposed)return;disposed=true;unsubscribe();retry?.remove();win.removeEventListener('lifestream-auth',render);win.removeEventListener('lifestream-audience',render);doc.removeEventListener('visibilitychange',render);}};
}
