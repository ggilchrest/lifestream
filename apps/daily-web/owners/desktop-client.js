import {installDesktopSound} from './desktop-audio.js';
// Native client mount. Only the streaming engine receives video/audio bytes.
// Local DOM events use the separately guarded human lease.
const body=document.body,viewerId=body.dataset.viewer,overlay=document.getElementById('viewer-input'),
  app=document.getElementById('app'),notice=document.getElementById('viewer-state');
const sound=body.dataset.audio==='true';
const width=Number(body.dataset.width),height=Number(body.dataset.height);
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const nativeWebSocket=window.WebSocket,write=nativeWebSocket.prototype.send;
const send=(event,extra={})=>parent.postMessage({type:'lifestream-desktop-viewer',viewerId,event,...extra},location.origin);
const path='/api/runtime/v1/desktop-viewers/'+viewerId;
let stream=null,binding=null,admission=null,ended=false,presented=false,sequence=0,lastPaint=performance.now(),lastReceipt=0;
let watch=null,video=null,motion=null,callback=0,geometry=null,attached=false;
const held=new Set(),shifted=new Set();
let stopSound;
const forward=input=>{
 if(!admission||ended||!stream||stream.readyState!==1||!presented)return false;
 if(stream.bufferedAmount>65536){protect('Video connection delayed. Reconnect to observe.');return false;}
 write.call(stream,'LS_INPUT_1 '+JSON.stringify({...admission,sequence:++sequence,width,height,input}));return true;
};
const release=()=>{
 cancelAnimationFrame(callback);callback=0;motion=null;
 if(admission&&held.size)forward({kind:'releaseAll'});
 held.clear();shifted.clear();
 admission=null;overlay.hidden=true;overlay.tabIndex=-1;
 try{document.exitPointerLock?.();}catch{/* no held pointer */}
};
function protect(message='This activity is protected.',event='disconnected'){
 if(ended)return;
 ended=true;stopSound?.();body.dataset.presented='false';release();clearInterval(watch);
 try{stream?.close();}catch{}
 try{if(video){video.pause();video.srcObject=null;}}catch{}
 for(const canvas of app.querySelectorAll('canvas'))try{canvas.width=0;canvas.height=0;}catch{}
 app.replaceChildren();notice.textContent=message;notice.hidden=false;
 send(event);
}
function fit(){
 const scale=Math.min(innerWidth/width,innerHeight/height);
 if(!Number.isFinite(scale)||scale<=0)return;
 const x=(innerWidth-width*scale)/2,y=(innerHeight-height*scale)/2;
 const next=[x,y,scale].join('/');
 if(geometry===next)return;
 if(geometry&&admission){release();send('geometryChanged');}
 geometry=next;
 body.style.setProperty('--activity-width','min(100vw,'+100*width/height+'vh)');
 body.style.setProperty('--activity-height','min(100vh,'+100*height/width+'vw)');
}
function aligned(source){
 if(!source)return false;
 const a=app.getBoundingClientRect(),r=source.getBoundingClientRect();
 return a.width>0&&a.height>0&&Math.abs(a.left-r.left)<=1&&Math.abs(a.top-r.top)<=1&&
  Math.abs(a.width-r.width)<=1&&Math.abs(a.height-r.height)<=1;
}
function frame(source){
 if(ended||!stream||stream.readyState!==1||document.hidden||!aligned(source))return;
 lastPaint=performance.now();
 if(!presented||lastPaint-lastReceipt>=800){lastReceipt=lastPaint;write.call(stream,'LS_PRESENTED_1');}
 if(!presented){
  presented=true;body.dataset.presented='true';notice.hidden=true;fit();send('connected');
  if(sound)window.postMessage({type:'pipelineControl',pipeline:'audio',enabled:true},location.origin);
 }
}
function monitor(){
 if(ended)return;
 const node=document.getElementById('videoStream');
 if(node&&node!==video){
  video=node;
  const callback=()=>{
   if(ended||node!==video)return;
   if(node.videoWidth===width&&node.videoHeight===height)frame(node);
   node.requestVideoFrameCallback?.(callback);
  };
  node.requestVideoFrameCallback?.(callback);
  node.addEventListener('error',()=>protect('The video decoder stopped.'));
 }
 if(performance.now()-lastPaint>(presented?3500:11000))protect('Waiting for fresh video. Reconnect to observe.');
}
async function mount(client){
 if(attached||ended||parent===window||location.protocol!=='https:'||!uuid(client)||!uuid(viewerId)||
    location.pathname!==path+'/client/'||width<1||height<1)throw Error('Unverified viewer');
 attached=true;binding=client;
 stopSound=installDesktopSound(window,sound,reason=>send(reason==='interrupted'?'soundInterrupted':'soundUnavailable'),
   delayed=>send(delayed?'soundDelayed':'soundDelayCleared'));
 // Only an audio-authorized attachment may start the playback pipeline.
 // Bind its socket to the one consumed attachment. No grant is in the URL.
 window.__SELKIES_STREAMING_MODE__='websockets';
 history.replaceState(null,'',location.pathname+'?socket_worker=false'+(sound?'':'#shared'));
 window.WebSocket=class ViewerSocket extends nativeWebSocket{
  constructor(address){
   const url=new URL(address);
   if(url.host!==location.host||url.protocol!=='wss:'||url.pathname!==path+'/client/api/websockets'||
    url.search!==(sound?'':'?role=viewer'))throw Error('Unexpected stream route');
   // The native viewer may try to reconnect synchronously during close.
   // Never construct a second transport or give it an active peer. A new
   // decoder requires a fresh attachment from the surrounding workspace.
   if(stream&&(ended||stream.readyState>=nativeWebSocket.CLOSING)){
    protect('Reconnect to watch the current view.');
    return stream;
   }
   if(stream||ended)throw Error('Viewer already attached');
   super('wss://'+location.host+path+'/stream','lifestream.v1.'+binding);
   stream=this;
   this.addEventListener('error',()=>protect('The private video connection failed.'));
   this.addEventListener('close',event=>{
    if(event.code===1013&&event.reason==='viewerCapacity')protect('Viewing paused. Try again later.','viewerCapacity');
    else protect('The private video connection closed.');
   });
   this.addEventListener('open',()=>{lastPaint=performance.now();});
  }
 };
 fit();watch=setInterval(monitor,150);
 await import(location.origin+path+'/client/selkies-core.js');
 monitor();
}
window.addEventListener('message',event=>{
 if(ended||event.origin!==location.origin)return;
 const data=event.data;
 if(event.source===window&&data?.type==='videoFresh'){
  requestAnimationFrame(()=>{
   if(ended)return;
   for(const id of ['videoCanvas','videoWorkerCanvas']){
    const canvas=document.getElementById(id);
    if(canvas?.width===width&&canvas.height===height&&aligned(canvas)){frame(canvas);break;}
   }
  });
  return;
 }
 if(event.source!==parent||data?.type!=='lifestream-desktop-viewer'||data.viewerId!==viewerId)return;
 if(data.action==='connect'&&!attached){void mount(data.clientInstanceId).catch(()=>protect('Could not start this viewer.'));return;}
 if(data.action==='releaseInputs'){release();return;}
 if(data.action!=='setInputEnabled')return;
 if(data.enabled!==true){release();return;}
 const a=data.lease;
 if(ended||!presented||!a||!uuid(a.leaseId)||a.clientInstanceId!==binding||
   !['sessionEpoch','controlEpoch','ownershipRevision','sourceRevision'].every(key=>Number.isSafeInteger(a[key])&&a[key]>=0))return;
 if(admission?.leaseId!==a.leaseId){release();sequence=0;}
 admission={leaseId:a.leaseId,sessionEpoch:a.sessionEpoch,controlEpoch:a.controlEpoch,
   ownershipRevision:a.ownershipRevision,sourceRevision:a.sourceRevision};
 overlay.hidden=false;overlay.tabIndex=0;overlay.focus({preventScroll:true});
});
const point=e=>{
 const r=overlay.getBoundingClientRect();
 if(!r.width||!r.height)return null;
 const x=Math.floor((e.clientX-r.left)*width/r.width),y=Math.floor((e.clientY-r.top)*height/r.height);
 return x>=0&&y>=0&&x<width&&y<height?{x,y}:null;
};
const lose=()=>{if(admission){release();send('geometryChanged');}};
function input(e,action){
 if(ended||!admission||!e.isTrusted||e.target!==overlay)return;
 e.preventDefault();e.stopImmediatePropagation();
 // A pointer or key can arrive between layout and the resize event.
 // Retire the old lease before accepting any action on new geometry.
 fit();
 if(admission&&!ended)action();
}
for(const kind of ['pointerdown','pointerup','pointermove','wheel']){
 window.addEventListener(kind,e=>input(e,()=>{
  const location=point(e);
  if(!location){if(kind==='pointerup')lose();return;}
  if(kind==='pointermove'){
   motion={kind:'move',...location};
   if(!callback)callback=requestAnimationFrame(()=>{callback=0;if(motion)forward(motion);motion=null;});
  }else if(kind==='wheel'){
   const delta=n=>Math.max(-2500,Math.min(2500,Math.round(n)));
   forward({kind:'wheel',...location,deltaX:delta(e.deltaX),deltaY:delta(e.deltaY)});
  }else if(e.button===0){
   motion=null;
   if(kind==='pointerdown'){held.add('pointer');overlay.setPointerCapture?.(e.pointerId);}
   else held.delete('pointer');
   forward({kind:kind==='pointerdown'?'down':'up',button:1,...location});
  }
 }),{capture:true,passive:false});
}
for(const kind of ['keydown','keyup']){
 window.addEventListener(kind,e=>input(e,()=>{
  if(e.code==='Escape'){lose();send('escape');return;}
  if(e.repeat||e.metaKey||e.altKey||!e.code)return;
  // Accessibility keyboards can report a capital letter without a
  // distinct Shift key event. Preserve its case in the native sequence.
  if(kind==='keydown'&&!e.shiftKey&&/^[A-Z]$/.test(e.key)&&e.code==='Key'+e.key&&
     !held.has('ShiftLeft')&&!held.has('ShiftRight')){
   shifted.add(e.code);forward({kind:'keyDown',code:'ShiftLeft'});
  }
  if(kind==='keydown')held.add(e.code);else held.delete(e.code);
  forward({kind:kind==='keydown'?'keyDown':'keyUp',code:e.code});
  if(kind==='keyup'&&shifted.delete(e.code)&&!shifted.size)forward({kind:'keyUp',code:'ShiftLeft'});
 }),true);
}
window.addEventListener('pointercancel',lose,true);
window.addEventListener('blur',lose);
window.addEventListener('resize',fit);
window.addEventListener('pagehide',()=>protect());
document.addEventListener('visibilitychange',()=>{if(document.hidden)protect();});
send('ready');
