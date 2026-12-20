import {readCameraPresenceSetupStatus} from './camera-presence-setup.js';

const route='/api/runtime/v1/camera-presence';
const token=value=>typeof value==='string'&&value.length>0&&value.length<=256;
const revision=value=>Number.isSafeInteger(value)&&value>=0;
const object=value=>!!value&&typeof value==='object';
const events=['lifestream-auth','lifestream-user-context','lifestream-assistant','lifestream-session-context','lifestream-audience','lifestream-navigation','lifestream-settings-owner-presentation','hashchange'];
const unavailable=()=>({id:'camera',state:'unavailable',basis:'unavailable'});

// Registration and capture must come from the mounted owners, never a scope-ID
// lookup. Main keeps its existing authentication, privacy and draft authority.
// The registered read-only R12 owner's API MUST call readOwnerStatus below;
// navigate must preserve isCurrent across any draft decision and owner.open().
export function installDailyPresenceNavigation({anchor,capture=()=>null,isCurrentOwner=()=>false,getSetupOwner=()=>null,isCurrentSetupOwner=()=>false,readStatus,navigate,retireSetupOwner,document:doc=globalThis.document,window:win=globalThis.window}){
 let disposed=false,epoch=0,sequence=0,binding=null,fact=unavailable(),busy=false,active=null;
 const section=doc.createElement('section'),heading=doc.createElement('h3'),status=doc.createElement('p'),refreshButton=doc.createElement('button'),reviewButton=doc.createElement('button');
 heading.textContent='Camera presence';status.setAttribute('role','status');refreshButton.type=reviewButton.type='button';refreshButton.textContent='Refresh camera status';reviewButton.textContent='Review camera presence';section.append(heading,status,refreshButton,reviewButton);anchor.append(section);
 const retireNavigation=ticket=>{if(!ticket||ticket.retired)return;ticket.retired=true;try{retireSetupOwner(ticket.owner);}catch{}if(active===ticket)active=null;};
 const clear=()=>{epoch++;sequence++;fact=unavailable();busy=false;retireNavigation(active);};
 const admitted=()=>{
  try{
   if(disposed||!anchor.isConnected||anchor.hidden||anchor.closest('[hidden],[inert]')||doc.hidden||doc.documentElement?.dataset.audienceProtected==='true'||typeof readStatus!=='function'||typeof navigate!=='function'||typeof retireSetupOwner!=='function')return null;
   const scope=capture(),registration=getSetupOwner();
   if(!scope||!object(scope.binding)||!object(scope.projection)||!['principalId','sessionId','effectiveUserId','endpointId','assistantId','profileId','contextRef'].every(key=>token(scope[key]))||scope.principalId!==scope.effectiveUserId||!['sessionRevision','endpointRevision','profileRevision','contextGeneration','authorityRevision','epoch'].every(key=>revision(scope[key]))||isCurrentOwner(scope)!==true)return null;
   if(!registration||registration.configured!==true||registration.statusVersion!==1||!revision(registration.revision)||!object(registration.owner)||typeof registration.owner.open!=='function'||isCurrentSetupOwner(registration.owner)!==true)return null;
   return {scope,owner:registration.owner,revision:registration.revision,key:JSON.stringify(['principalId','sessionId','effectiveUserId','endpointId','assistantId','profileId','contextRef','sessionRevision','endpointRevision','profileRevision','contextGeneration','authorityRevision','epoch'].map(key=>scope[key]))};
  }catch{return null;}
 };
 const same=(a,b)=>!!a&&!!b&&a.owner===b.owner&&a.revision===b.revision&&a.key===b.key;
 const sync=()=>{const next=admitted();let priorCurrent=false;try{priorCurrent=!!binding&&isCurrentOwner(binding.scope)===true;}catch{}if(!same(binding,next)||!priorCurrent){clear();binding=next;}return binding;};
 const render=()=>{
  const ready=!!binding&&!disposed;refreshButton.disabled=!ready||busy;reviewButton.disabled=!ready||busy;
  status.textContent=fact.state==='missing'?'Current owner status reviewed. Enrollment and recognition are not confirmed.':'Camera setup status is unavailable. Review is available only when its current setup owner is registered.';
 };
 const valid=ticket=>{
  if(disposed||ticket.retired||ticket.epoch!==epoch)return false;
  let caller=false;try{caller=ticket.intent.isCurrent()===true;}catch{}
  if(!caller){if(active===ticket)retireNavigation(ticket);return false;}
  const next=admitted();let ownerCurrent=false;try{ownerCurrent=isCurrentOwner(ticket.binding.scope)===true;}catch{}
  if(same(ticket.binding,next)&&ownerCurrent)return true;
  if(active===ticket)retireNavigation(ticket);
  // A stale response must not remove a newer owner's facts or navigation.
  if(ticket.epoch===epoch){clear();binding=next;render();}
  return false;
 };
 const ticketFor=intent=>{const current=sync();render();if(!current||typeof intent?.isCurrent!=='function')return null;const ticket={binding:current,owner:current.owner,epoch,intent,retired:false};return valid(ticket)?ticket:null;};
 const read=async ticket=>{
  if(!valid(ticket))throw Error('Camera setup status unavailable.');
  try{const value=await readStatus(ticket.owner,{isCurrent:()=>valid(ticket)});if(!valid(ticket))throw Error();return readCameraPresenceSetupStatus(value);}
  catch{valid(ticket);throw Error('Camera setup status unavailable.');}
 };
 const readFact=async(intent)=>{
  const ticket=ticketFor(intent);if(!ticket)return unavailable();const readSequence=++sequence;busy=true;fact=unavailable();render();
  try{const value=await read(ticket);if(!valid(ticket)||readSequence!==sequence)return unavailable();fact=value.state==='unavailable'?unavailable():{id:'camera',state:'missing',basis:JSON.stringify([ticket.binding.revision,value.configurationRevision,value.state])};return {...fact};}
  catch{return unavailable();}
  finally{if(ticket.epoch===epoch&&readSequence===sequence){busy=false;render();}}
 };
 const refresh=async(intent={isCurrent:()=>true})=>(await readFact(intent)).state!=='unavailable';
 const open=async intent=>{
  const ticket=ticketFor(intent);if(!ticket)return false;retireNavigation(active);active=ticket;
  try{const result=await navigate({owner:ticket.owner,isCurrent:()=>valid(ticket)});if(!valid(ticket)||result===false){retireNavigation(ticket);return false;}return true;}
  catch{retireNavigation(ticket);return false;}
 };
 // The mounted R12 owner's injected API uses this gate, including its own
 // explicit Refresh button. No POST, /setup, frame, or capture API is exposed.
 const readOwnerStatus=async(owner,path,options)=>{
  const ticket=active;
  if(!ticket||ticket.owner!==owner||path!==route||options!==undefined||!valid(ticket))throw Error('Camera setup status unavailable.');
  return read(ticket);
 };
 const invalidate=()=>{clear();binding=admitted();render();};
 const visibility=()=>invalidate();
 const dispose=()=>{if(disposed)return;disposed=true;clear();binding=null;for(const name of events)win.removeEventListener(name,invalidate);doc.removeEventListener('visibilitychange',visibility);win.removeEventListener('pagehide',dispose);section.remove();};
 refreshButton.onclick=()=>refresh();reviewButton.onclick=()=>open({isCurrent:()=>true});
 for(const name of events)win.addEventListener(name,invalidate);doc.addEventListener('visibilitychange',visibility);win.addEventListener('pagehide',dispose);sync();render();
 return {available(){sync();render();return !!binding;},readFact,refresh,open,readOwnerStatus,invalidate,dispose,
  destination(id,settingsFamily){const camera=id==='camera'&&settingsFamily===undefined||id==='conversation'&&settingsFamily==='family-26';return camera&&this.available()?{state:'supported',open}:{state:'unavailable'};},
  snapshot(){sync();render();return {available:!!binding,busy,state:fact.state};}
 };
}
