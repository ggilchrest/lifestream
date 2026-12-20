import {installCameraPresenceSetup,readCameraPresenceSetupStatus} from './camera-presence-setup.js';
import {createDailyPresenceActionAdapter} from './camera-presence-actions.js';
import {createNativeUbuntuPresenceCapture} from './camera-presence-native-client2.js';
import {installDailyPresenceNavigation} from './presence-setup-navigation.js';

const route='/api/runtime/v1/camera-presence';
const unavailable=()=>({id:'camera',state:'unavailable',basis:'unavailable'});
const token=value=>typeof value==='string'&&value.length>0&&value.length<=256;
const revision=value=>Number.isSafeInteger(value)&&value>=0;
const events=['lifestream-auth','lifestream-user-context','lifestream-assistant','lifestream-session-context','lifestream-audience','lifestream-navigation','lifestream-settings-owner-presentation','hashchange'];

// Root status stays behind the exact-owner navigation GET gate. Optional
// setup/actions use a separate current reviewed-owner port to the configured HOST.
export function installDailyPresenceOwnerBridge({anchor,api,capture,isCurrentOwner,context,requestNavigation,navigateConversation,enableActions=false,onAvailabilityChanged=()=>{},document:documentOption,doc=documentOption??globalThis.document,window:win=globalThis.window}){
 let disposed=false,epoch=0,sequence=0,statusSequence=0,registrationEpoch=0,registration=null,nav=null,owner=null,reviewIntent=null,lastAvailable=false;
 const navigationAnchor=doc.createElement('div'),reviewAnchor=doc.createElement('section');
 reviewAnchor.hidden=true;anchor.append(navigationAnchor,reviewAnchor);
 const visible=()=>!disposed&&anchor.isConnected&&!anchor.hidden&&!anchor.closest('[hidden],[inert]')&&!doc.hidden&&doc.documentElement?.dataset.audienceProtected!=='true';
 const current=scope=>{try{return visible()&&isCurrentOwner(scope)===true;}catch{return false;}};
 const caller=intent=>{try{return typeof intent?.isCurrent==='function'&&intent.isCurrent()===true;}catch{return false;}};
 const captured=()=>{
  try{const scope=capture();return scope&&typeof scope.binding==='object'&&scope.binding&&typeof scope.projection==='object'&&scope.projection&&
   ['principalId','sessionId','effectiveUserId','endpointId','assistantId','profileId','contextRef'].every(key=>token(scope[key]))&&scope.principalId===scope.effectiveUserId&&
   ['sessionRevision','endpointRevision','profileRevision','contextGeneration','authorityRevision','epoch'].every(key=>revision(scope[key]))&&current(scope)?scope:null;}catch{return null;}
 };
 const registered=()=>!!registration&&registration.owner===owner&&current(registration.captured);
 const notify=()=>{const available=registered();if(available!==lastAvailable){lastAvailable=available;try{onAvailabilityChanged();}catch{}}};
 // Retirement is intentionally only synchronous local visibility retirement.
 const retireSetupOwner=value=>{if(value===owner){reviewAnchor.hidden=true;owner?.retire();}};
 const invalidate=()=>{owner?.retire();epoch++;sequence++;statusSequence++;registrationEpoch++;registration=null;reviewAnchor.hidden=true;reviewIntent=null;nav?.invalidate();notify();};
 const readInitial=async intent=>{
  if(!caller(intent))return false;
  if(registered())return true;
  if(registration)invalidate();
  const scope=captured();if(!scope||!caller(intent))return false;
  const ticket={epoch,sequence:++sequence};
  const valid=()=>ticket.epoch===epoch&&ticket.sequence===sequence&&current(scope)&&caller(intent);
  try{
   if(!valid())return false;
   const value=await api(route);
   if(!valid())return false;
   const status=readCameraPresenceSetupStatus(value);
   if(!valid())return false;
   // Configured describes this supported metadata API, never a camera device.
   registration={owner,statusVersion:1,configured:true,revision:++registrationEpoch,captured:scope,configurationRevision:status.configurationRevision};
   nav.invalidate();notify();return valid()&&registered();
  }catch{
   if(ticket.epoch===epoch&&ticket.sequence===sequence)invalidate();
   return false;
  }
 };
 const readStatus=async(value,intent)=>{
  const retained=registration,readSequence=++statusSequence;
  const valid=()=>readSequence===statusSequence&&retained===registration&&value===owner&&registered()&&caller(intent);
  if(!valid())throw Error('Camera setup status unavailable.');
  let result;
  try{result=await api(route);}catch{
   if(readSequence===statusSequence&&retained===registration)invalidate();
   throw Error('Camera setup status unavailable.');
  }
  if(!valid())throw Error('Camera setup status unavailable.');
  let status;try{status=readCameraPresenceSetupStatus(result);}catch{if(readSequence===statusSequence&&retained===registration)invalidate();throw Error('Camera setup status unavailable.');}
  if(status.configurationRevision!==retained.configurationRevision){invalidate();throw Error('Camera setup status unavailable.');}
  if(!valid())throw Error('Camera setup status unavailable.');
  return status;
 };
 const actionCurrent=()=>!!enableActions&&registered()&&!reviewAnchor.hidden&&caller(reviewIntent);
 const actionApi=createDailyPresenceActionAdapter({api,isCurrent:actionCurrent,configurationRevision:()=>registration?.configurationRevision});
 const native=enableActions?createNativeUbuntuPresenceCapture({api:actionApi,document:doc}):null;
 owner=installCameraPresenceSetup({anchor:reviewAnchor,api:(path,options)=>path===route&&options===undefined?nav.readOwnerStatus(owner,path,options):enableActions?actionApi(path,options):nav.readOwnerStatus(owner,path,options),context,presenceBrowser:native,isCurrentOwner:()=>!enableActions||actionCurrent(),
  navigate:async(id,intent)=>{
   const active=reviewIntent,isCurrent=()=>active===reviewIntent&&caller(active)&&caller(intent)&&registered();
   if(id!=='conversation'||typeof navigateConversation!=='function'||!isCurrent())return false;
   try{const result=await navigateConversation({isCurrent});return result!==false&&isCurrent();}catch{return false;}
  },document:doc,window:win});
 nav=installDailyPresenceNavigation({anchor:navigationAnchor,capture,isCurrentOwner,
  getSetupOwner:()=>registered()?registration:null,isCurrentSetupOwner:value=>value===owner&&registered(),readStatus,
  navigate:async intent=>{
   if(typeof requestNavigation!=='function'||!caller(intent))return false;
   let opening=null;
   const accepted=await requestNavigation({from:'settings',to:'camera-presence',isCurrent:intent.isCurrent,proceed:()=>{
    if(!caller(intent)||!registered()||intent.owner!==owner||opening)return false;
    reviewIntent=intent;reviewAnchor.hidden=false;
    // The original draft coordinator invokes proceed synchronously and ignores
    // its return value. Retain the owner's read separately from draft consent.
    opening=(async()=>{try{return await owner.open();}catch{return false;}})();
   }});
   if(!opening||accepted===false||!caller(intent))return false;
   const opened=await opening;
   return opened!==false&&caller(intent);
  },retireSetupOwner,document:doc,window:win});
 const available=()=>{if(registration&&!registered())invalidate();const result=nav.available();notify();return result;};
 const readFact=async intent=>await readInitial(intent)?nav.readFact(intent):unavailable();
 const open=async intent=>await readInitial(intent)?nav.open(intent):false;
 const refresh=async(intent={isCurrent:()=>true})=>(await readFact(intent)).state!=='unavailable';
 const visibility=()=>invalidate();
 const dispose=()=>{if(disposed)return;disposed=true;invalidate();nav.dispose();owner.dispose();native?.dispose();for(const name of events)win.removeEventListener(name,invalidate);doc.removeEventListener('visibilitychange',visibility);win.removeEventListener('pagehide',dispose);navigationAnchor.remove();reviewAnchor.remove();};
 for(const name of events)win.addEventListener(name,invalidate);doc.addEventListener('visibilitychange',visibility);win.addEventListener('pagehide',dispose);
 return {available,readFact,refresh,open,invalidate,dispose,
  destination(id,family){available();const value=nav.destination(id,family);return value.state==='supported'?{state:'supported',open}:value;},
  snapshot(){available();return nav.snapshot();},
  readOwnerStatus(value,path,options){return nav.readOwnerStatus(value,path,options);}
 };
}
