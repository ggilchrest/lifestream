import {installMobileGestures} from './mobile-camera.js';

// Keep the canvas, camera and transcript mounted. The normal layout still owns
// the restored size, including when the keyboard or orientation has changed.
export function installConversationViewport({getRenderer,onHide}){
 const pane=document.getElementById('main-pane');
 const top=document.getElementById('conversation-top');
 const toggle=document.getElementById('toggle-conversation-top');
 const close=document.getElementById('exit-avatar-fullscreen');
 const visible=()=>!document.hidden&&!pane.hidden&&!top.hidden;
 function fullscreen(enabled){
  if(enabled&&!visible())return;
  if(enabled===!close.hidden)return;
  document.body.classList.toggle('avatar-fullscreen',enabled);
  close.hidden=!enabled;
  if(!document.hidden)document.getElementById('avatar').focus({preventScroll:true});
 }
 const exitFullscreen=()=>fullscreen(false);
 const toggleFullscreen=()=>fullscreen(close.hidden);

 // The neutral canvas can be shown before WebGL is ready or after a lock.
 // A replacement must never inherit an unfinished tap or pointer capture.
 function bind(canvas){
  return installMobileGestures(canvas,{
   active:visible,toggleFullscreen,exitFullscreen,
   adjust:change=>getRenderer()?.adjustView(change),
   reset:()=>getRenderer()?.resetView()
  });
 }
 let gestures=bind(document.getElementById('avatar'));
 function replaceCanvas(){
  exitFullscreen();
  gestures.dispose();
  const canvas=document.getElementById('avatar'),replacement=canvas.cloneNode(false);
  canvas.replaceWith(replacement);
  gestures=bind(replacement);
 }
 function suspend(){
  exitFullscreen();
  gestures.cancel();
  getRenderer()?.suspendView();
  onHide();
 }
 close.onclick=exitFullscreen;
 toggle.onclick=()=>{
  if(!top.hidden)suspend();
  top.hidden=!top.hidden;
  toggle.setAttribute('aria-expanded',String(!top.hidden));
  toggle.setAttribute('aria-label',top.hidden?'Expand top section':'Collapse top section');
 };
 document.addEventListener('keydown',event=>{
  if(event.key==='Escape'&&!close.hidden){event.preventDefault();exitFullscreen();}
 });
 return {get visible(){return visible();},cancelGestures:()=>gestures.cancel(),exitFullscreen,replaceCanvas,suspend};
}
