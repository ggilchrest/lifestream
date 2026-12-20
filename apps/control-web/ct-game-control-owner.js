import {installCtGameControl} from './ct-game-control.js';

/** Consume the existing admitted user-context controller and existing
 * createOwnerAuthenticationRequest transport. No context admission, account
 * selection, unlocking, binding, Start or permission approval is performed. */
export function installCtGameControlOwner({anchor,request,userContext,document:doc=globalThis.document}){
 for(const method of ['read','readScopeState','subscribeScope','subscribe'])if(typeof userContext?.[method]!=='function')throw Error('Current canonical user-context owner required');
 if(typeof request!=='function')throw Error('Existing authenticated request owner required');
 let disposed=false,control=null,selectedKey=null;
 const key=()=>{try{
  const state=userContext.readScopeState(),value=userContext.read(),c=value?.context;
  if(state?.phase!=='ready'||state.busy||!c||value.impersonating!==false||c.actorId!==c.effectiveUserId||value.actor?.principalId!==c.actorId||!c.authenticatedSessionId||!value.contextRef)return null;
  return JSON.stringify([value.contextRef,c]);
 }catch{return null;}};
 const retire=()=>{control?.dispose();control=null;selectedKey=null;};
 const refresh=()=>{
  if(disposed)return;const next=key();if(next&&next===selectedKey)return;
  retire();if(!next)return;selectedKey=next;
  const installed=installCtGameControl({anchor,request,document:doc,current:()=>!disposed&&key()===next});
  if(disposed||key()!==next){installed.dispose();if(selectedKey===next)selectedKey=null;return;}
  control=installed;
 };
 const offScope=userContext.subscribeScope(refresh),off=userContext.subscribe(refresh);
 refresh();
 return {get control(){return control;},refresh,dispose(){if(disposed)return;disposed=true;offScope();off();retire();}};
}
