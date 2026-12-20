// A view lease around the original CT control owner. No Bind, Start, permission,
// native preparation or consent action is invoked by mounting this adapter.
const references=['authOwner','authSession','contextOwner','envelope'];
const scalars=['epoch','assistantId','profileId','profileRevision','endpointId','endpointRevision','sessionRevision','conversationId','contextRef','contextGeneration','authorityRevision','relationshipId','relationshipRevision'];
const same=(a,b)=>!!a&&!!b&&[...references,...scalars].every(key=>a[key]===b[key]);
export function installDailyCtActivity({anchor,scope,request,installOwner,onChange=()=>{},window:win=globalThis.window,document:doc=globalThis.document}){
 let disposed=false,owner=null,ticket=null;
 const capture=()=>{try{return disposed?null:scope();}catch{return null;}};
 const retire=()=>{owner?.dispose();owner=null;ticket=null;anchor.hidden=true;onChange(false);};
 const refresh=()=>{
  if(disposed)return false;const next=capture();if(same(ticket,next)&&owner)return true;
  retire();if(!next)return false;ticket=next;
  const current=()=>!disposed&&same(ticket,next)&&same(capture(),next);
  const boundRequest=async(...args)=>{if(!current())throw Error('CT view changed.');const value=await request(...args);if(!current())throw Error('CT view changed.');return value;};
  anchor.hidden=false;
  const installed=installOwner({anchor,request:boundRequest,userContext:next.contextOwner,document:doc});
  if(!current()){installed.dispose();if(ticket===next)retire();return false;}
  owner=installed;onChange(true);return true;
 };
 const events=['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience'];
 for(const name of events)win.addEventListener(name,refresh);doc.addEventListener('visibilitychange',refresh);
 const dispose=()=>{if(disposed)return;disposed=true;for(const name of events)win.removeEventListener(name,refresh);doc.removeEventListener('visibilitychange',refresh);win.removeEventListener('pagehide',dispose);retire();};
 win.addEventListener('pagehide',dispose);anchor.hidden=true;
 return {refresh,invalidate:retire,dispose,get mounted(){return !!owner;}};
}
