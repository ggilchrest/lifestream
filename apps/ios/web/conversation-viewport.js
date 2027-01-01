import {installMobileGestures} from './mobile-camera.js';

// Keep the canvas, camera and transcript mounted. The normal layout still owns
// the restored size, including when the keyboard or orientation has changed.
export function installConversationViewport({getRenderer,onHide}){
 const pane=document.getElementById('main-pane');
 const top=document.getElementById('conversation-top');
 const toggle=document.getElementById('toggle-conversation-top');
 const close=document.getElementById('exit-avatar-fullscreen');
 const visible=()=>!document.hidden&&!pane.hidden&&!top.hidden;
 let closeTouch=null,handledExit=null;
 function fullscreen(enabled){
  closeTouch=null;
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
   adjust:(change,options)=>getRenderer()?.adjustView(change,options),
   cancelTurn:()=>getRenderer()?.cancelTurn?.(),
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
 // A WebView with a running render loop can deliver a short touch but
 // omit the follow-up click. Consume that touch on the original button
 // so hiding it cannot redirect a click to a newly revealed control.
 const matchingTouch=point=>closeTouch&&point&&point.identifier===closeTouch.id&&
  Math.hypot(point.clientX-closeTouch.x,point.clientY-closeTouch.y)<=8;
 // A delayed compatibility click may target the control that now
 // occupies the old exit button's position. Ignore just that click, never
 // an independent pointer action or a keyboard/assistive activation.
 const nextContact=()=>{handledExit=null;};
 document.addEventListener('touchstart',nextContact,{capture:true,passive:true});
 document.addEventListener('pointerdown',nextContact,true);
 document.addEventListener('click',event=>{
  const exit=handledExit;
  handledExit=null;
  if(!exit||!event.detail||event.timeStamp-exit.at>750)return;
  if(event.clientX<exit.box.left||event.clientX>exit.box.right||
     event.clientY<exit.box.top||event.clientY>exit.box.bottom)return;
  event.preventDefault();
  event.stopImmediatePropagation();
 },true);
 close.addEventListener('touchstart',event=>{
  const p=event.touches[0];
  closeTouch=!close.hidden&&visible()&&event.touches.length===1?
   {id:p.identifier,x:p.clientX,y:p.clientY}:null;
  if(closeTouch&&event.cancelable)event.preventDefault();
 },{passive:false});
 close.addEventListener('touchmove',event=>{
  if(event.touches.length!==1||!matchingTouch(event.touches[0]))closeTouch=null;
 },{passive:true});
 close.addEventListener('touchcancel',()=>{closeTouch=null;});
 close.addEventListener('touchend',event=>{
  const p=event.changedTouches[0];
  const tap=event.touches.length===0&&event.changedTouches.length===1&&matchingTouch(p);
  closeTouch=null;
  if(!event.cancelable)return;
  event.preventDefault();
  if(!tap||close.hidden||!visible())return;
  const box=close.getBoundingClientRect();
  if(p.clientX>=box.left&&p.clientX<=box.right&&p.clientY>=box.top&&p.clientY<=box.bottom){
   handledExit={box,at:event.timeStamp};
   exitFullscreen();
  }
 },{passive:false});
 // Mouse, keyboard and assistive technologies can still activate by click.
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
