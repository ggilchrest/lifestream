// A user-requested recheck delegates to the native context owner. Readiness here
// never grants private display permission or changes an outstanding Lock.
export function installDailyUserContextCheck({anchor,controller,authentication,window:win=window}){
 const doc=anchor.ownerDocument,section=doc.createElement('section'),status=doc.createElement('p'),button=doc.createElement('button');
 section.className='card user-context-check';section.setAttribute('aria-label','User context connection');
 status.setAttribute('role','status');button.type='button';button.textContent='Check user context';section.append(status,button);anchor.append(section);
 let disposed=false,pending=false;
 const current=()=>!disposed&&win.lifestreamUserContext===controller&&win.lifestreamAuth===authentication;
 const render=()=>{
  if(disposed)return;
  const state=controller.readScopeState(),signedIn=current()&&!!authentication.session;
  section.hidden=!signedIn||state.phase==='ready'&&!pending&&doc.documentElement.dataset.audienceProtected==='false';
  button.disabled=!signedIn||pending||state.busy||doc.hidden;
  status.textContent=pending||state.busy||state.phase==='checking'?'Checking user context…':state.phase==='ready'?'User context is ready.':'User context is unavailable. Private content remains protected.';
 };
 const check=async()=>{
  if(!current()||!authentication.session||pending||controller.readScopeState().busy||doc.hidden)return false;
  // The native controller's checking phase is intentionally separate from its
  // switch-user busy state. Coalesce this affordance while its refresh awaits.
  pending=true;render();
  try{return await controller.refresh();}catch{return false;}
  finally{pending=false;render();}
 };
 button.onclick=check;
 const unsubscribe=controller.subscribeScope(render);
 for(const event of ['lifestream-auth','lifestream-audience'])win.addEventListener(event,render);
 doc.addEventListener('visibilitychange',render);render();
 return {dispose(){if(disposed)return;disposed=true;unsubscribe();button.onclick=null;button.disabled=true;for(const event of ['lifestream-auth','lifestream-audience'])win.removeEventListener(event,render);doc.removeEventListener('visibilitychange',render);section.remove();}};
}
