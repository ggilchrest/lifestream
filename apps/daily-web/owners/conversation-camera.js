import {installObservationReview} from './visual-memory.js';
import {ConversationCamera} from '/control/conversation-camera.js';
import {browserCameraCapture} from './conversation-camera-broker.js';

// The only user entry is the conversation's camera action. No startup device
// reads. The indicator and Stop live in chat, outside the dismissible menu.
export function installDailyCamera({anchor,api,scope,admitted,refresh}){
 anchor.innerHTML='<div class="camera-info"><strong data-title></strong><p data-state role="status"></p><small data-scope></small></div><div class="camera-actions"><button type="button" data-check>Check again</button><button type="button" data-enable>Enable camera</button><button type="button" data-stop>Stop camera</button><button type="button" data-close aria-label="Close camera controls">Close</button></div>';
 const part=name=>anchor.querySelector('[data-'+name+']');
 const visible=()=>anchor.isConnected&&!anchor.hidden&&!document.hidden&&document.hasFocus()&&
  !anchor.closest('[inert]')&&!!anchor.getClientRects().length&&!document.querySelector('dialog[open]')&&
  navigator.onLine!==false&&!!admitted();
 let generation=0,starting=false,review;
 function paint(value){
  const busy=starting||value.phase==='checking'||value.phase==='requesting',live=value.captureActive;
  anchor.dataset.phase=starting?'checking':value.phase;
  anchor.dataset.interpreting=String(value.interpreting===true);
  anchor.dataset.usable=String(value.currentObservationUsable===true);
  const source=live||value.available||value.phase==='requesting'?value.source:'Camera for this chat';
  const route=value.interpretation==='configuredRemote'?'Approved remote interpretation':'Local interpretation';
  part('title').textContent=live?'Camera on · '+source:source;
  const progress=live&&value.interpreting?'Waiting for interpretation. ':'';
  part('state').textContent=starting?'Checking this session…':live?progress+(value.currentObservationUsable?'Current visual context available.':'No current visual context.'):value.message;
  part('scope').textContent=value.interpretation?route+' · Visible context for this chat only.':'Separate from your microphone. Text and voice stay available.';
  part('check').hidden=live||busy||value.available;
  part('enable').hidden=live||busy||!value.available;
  part('stop').hidden=!busy&&!live;
  part('close').hidden=live||busy;
  review?.paint(value);
 }
 const camera=new ConversationCamera({api,scope,visible,capture:browserCameraCapture(),onState:paint});
 review=installObservationReview({anchor,camera,visible});
 function retire(message,hide=true){
  generation++;
  starting=false;
  if(hide)anchor.hidden=true;
  return camera.stop(message);
 }
 async function open(){
  if(!admitted())return;
  anchor.hidden=false;
  if(camera.lease||camera.operation||starting){part('stop').focus();return;}
  const request=++generation;
  starting=true;
  paint(camera.snapshot);
  part('stop').focus();
  try{
   const session=await refresh();
   if(request!==generation)return;
   if(!visible())return retire('Camera off.');
   if(!session?.endpoint||session.ended||session.endpoint.privacyClass!=='personal'){
    return retire('Choose a personal chat endpoint in Settings before enabling the camera.',false);
   }
   starting=false;
   await camera.check();
  }catch{
   if(request===generation)void retire('Could not check camera availability. You can still use chat.',false);
  }finally{
   if(request===generation){
    starting=false;paint(camera.snapshot);
    if(!anchor.hidden)part(camera.snapshot.available?'enable':'check').focus();
   }
  }
 }
 part('check').onclick=()=>void open();
 part('enable').onclick=()=>{
  if(!visible()||!camera.snapshot.available)return;
  void camera.enable();
  part('stop').focus();
 };
 part('stop').onclick=()=>{
  void retire('Camera off. Check availability to enable it again.',false);
  part('check').focus();
 };
 part('close').onclick=()=>{void retire('Camera off.');document.getElementById('conversation-menu')?.focus();};
 const leaving=()=>{if(!anchor.hidden)void retire('Camera off because the conversation changed.');};
 for(const event of ['offline','pagehide','blur','lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-relationship','lifestream-assistant','lifestream-session-context','lifestream-session-projection-invalidated'])window.addEventListener(event,leaving);
 document.addEventListener('visibilitychange',()=>{if(document.hidden)leaving();});
 window.addEventListener('lifestream-audience',event=>{if(event.detail?.privateAllowed!==true)leaving();});
 window.addEventListener('lifestream-navigation',event=>{if(event.detail?.destination!=='conversation')leaving();});
 new MutationObserver(()=>{if(!anchor.hidden&&!visible())leaving();}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['open','inert','data-audience-protected']});
 return {open,stop:message=>retire(message)};
}
