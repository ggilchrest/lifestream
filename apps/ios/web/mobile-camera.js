import * as THREE from 'three';
import {dragRotation} from '../../control-web/presentation-motion.js';

export const defaultView=()=>({yaw:0,pitch:0,zoom:1,panX:0,panY:0});
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
export function adjustMobileView(view,{yaw=0,pitch=0,zoom=1,panX=0,panY=0}={}){
 if(![yaw,pitch,zoom,panX,panY].every(Number.isFinite)||zoom<=0)return false;
 view.yaw=(view.yaw+yaw)%(2*Math.PI);view.pitch=clamp(view.pitch+pitch,-.8,.8);view.zoom=clamp(view.zoom*zoom,.45,3);view.panX=clamp(view.panX+panX,-1,1);view.panY=clamp(view.panY+panY,-1,1);return true;
}
// Follow a centrally located generic pelvis/hip joint when a package does not
// declare its own motion anchor. This is camera-only and does not alter bones.
export function findBodyAnchor(value){
 value.root.updateMatrixWorld(true);const box=new THREE.Box3().setFromObject(value.root);if(box.isEmpty())return null;
 const size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3()),height=Math.max(size.y,.1);let best=null,score=Infinity;
 value.root.traverse(node=>{if(!node.isBone||!/(^|[^a-z])(?:hip|hips|pelvis)(?:[^a-z]|$)/i.test(node.name))return;
  const p=node.getWorldPosition(new THREE.Vector3()),relative=(p.y-box.min.y)/height;if(relative<.2||relative>.8)return;
  const n=Math.abs(p.x-center.x)/Math.max(size.x,.1)+Math.abs(p.z-center.z)/Math.max(size.z,.1)+Math.abs(relative-.55);if(n<score){score=n;best=node;}
 });return best;
}

// The default crop matches Daily. The authored option keeps the original mobile
// camera at rest; a build-owned, generic option chooses it without model names.
export function frameMobileCamera(camera,value,view,authored=false){
 value.root.updateMatrixWorld(true);
 // Skin bounds can cost tens of milliseconds. Compute once per loaded model;
 // translate them with the selected motion anchor as the animation moves.
 if(!value.mobileFrameBounds){
  value.root.traverse(node=>{if(node.isSkinnedMesh)node.computeBoundingBox();});
  const original=new THREE.Box3().setFromObject(value.root);if(original.isEmpty())return null;
  value.mobileFrameBounds={box:original,anchor:value.motionAnchor?.getWorldPosition(new THREE.Vector3())??null};
 }
 const box=value.mobileFrameBounds.box.clone();
 if(value.motionAnchor&&value.mobileFrameBounds.anchor)box.translate(value.motionAnchor.getWorldPosition(new THREE.Vector3()).sub(value.mobileFrameBounds.anchor));
 const size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3()),height=Math.max(size.y,.1),framing=value.manifest.framing;
 const yaw=(framing.yaw??0)+view.yaw,pitch=view.pitch,tangent=Math.tan(THREE.MathUtils.degToRad(camera.fov/2));
 const orbit=new THREE.Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
 const right=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw)),up=new THREE.Vector3().crossVectors(orbit,right);
 let target,fit;
 if(authored){target=new THREE.Vector3(center.x,box.min.y+height*framing.targetHeight,center.z);fit=Math.max(height,size.x/camera.aspect)/(2*tangent)*framing.distance;}
 else{
  const waist=new THREE.Vector3(center.x,box.min.y+height*.6,center.z);fit=.1;
  for(const x of [box.min.x,box.max.x])for(const y of [waist.y,box.max.y+height*.05])for(const z of [box.min.z,box.max.z]){
   const corner=new THREE.Vector3(x,y,z).sub(waist),depth=corner.dot(orbit);
   fit=Math.max(fit,(corner.dot(up)+tangent*depth)/(2*tangent),depth+Math.abs(corner.dot(right))/(camera.aspect*tangent),depth+.01);
  }
  target=waist.clone().addScaledVector(up,fit*tangent);
 }
 target.addScaledVector(right,view.panX*height).addScaledVector(up,view.panY*height);
 const distance=fit*view.zoom;camera.position.copy(target).addScaledVector(orbit,distance);camera.near=Math.max(.001,distance/1000);camera.far=Math.max(100,distance*10);camera.lookAt(target);camera.updateProjectionMatrix();
 return value.motionAnchor?.getWorldPosition(new THREE.Vector3())??null;
}

// Pointer capture is confined to the canvas. Cancellation, replacement, a third
// finger and lost capture end the gesture instead of reusing stale positions.
export function installMobileGestures(canvas,{adjust,reset,active=()=>true,toggleFullscreen,exitFullscreen,cancelTurn}){
 const points=new Map(),tapSlop=8,tapRadius=32,maxPressMs=250,maxIntervalMs=350;
 let single=null,taps=null;
 const cancel=()=>{points.clear();single=taps=null;cancelTurn?.();};
 const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
 const geometry=()=>{
  if(points.size!==2)return null;
  const [a,b]=points.values();
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:distance(a,b)};
 };
 const handlers={
  pointerdown:e=>{
   if(!active()||e.button!==0||points.size>=2||(!points.size&&e.isPrimary===false))return cancel();
   const point={x:e.clientX,y:e.clientY};
   // A pinch stays a pinch until both contacts lift, even if one trails off.
   if(points.size){single=taps=null;cancelTurn?.();}
   else single={...point,start:e.timeStamp,type:e.pointerType,dragging:false};
   points.set(e.pointerId,point);
   try{canvas.setPointerCapture?.(e.pointerId);}catch{}
   e.preventDefault();
  },
  pointermove:e=>{
   if(!active())return cancel();
   if(!points.has(e.pointerId))return;
   e.preventDefault();
   const before=geometry(),old=points.get(e.pointerId),next={x:e.clientX,y:e.clientY};
   points.set(e.pointerId,next);
   const after=geometry();
   if(before&&after&&before.d>1&&after.d>1)adjust({panX:-(after.x-before.x)/Math.max(canvas.clientWidth,1),panY:(after.y-before.y)/Math.max(canvas.clientHeight,1),zoom:before.d/after.d});
   else if(single){
    // Ignore tap jitter but apply the whole displacement once a drag begins.
    const from=single.dragging?old:single;
    if(!single.dragging&&distance(single,next)<=tapSlop)return;
    single.dragging=true;taps=null;
    adjust(dragRotation(next.x-from.x,next.y-from.y,canvas),{drag:true});
   }
  },
  pointerup:e=>{
   if(!active())return cancel();
   if(!points.delete(e.pointerId)||!single)return;
   const press=single,now=e.timeStamp;
   single=null;
   if(press.dragging||now-press.start>maxPressMs||distance(press,{x:e.clientX,y:e.clientY})>tapSlop){
    taps=null;return;
   }
   if(!taps||now-taps.last>maxIntervalMs||taps.type!==press.type||distance(taps,press)>tapRadius){
    taps={x:press.x,y:press.y,type:press.type,count:0};
   }
   taps.last=now;
   if(++taps.count===3){taps=null;toggleFullscreen?.();}
  },
  // A fullscreen change on pointerup can retarget the synthetic click to a
  // newly uncovered chat control. Only consume touches that began on canvas.
  touchend:e=>{if(e.cancelable)e.preventDefault();},
  pointercancel:cancel,
  // Normal implicit release also emits lostpointercapture after pointerup.
  lostpointercapture:e=>{if(points.has(e.pointerId))cancel();},
  keydown:e=>{
   if(!active())return cancel();
   if(e.key==='Enter'||e.key==='Escape'){
    const action=e.key==='Enter'?toggleFullscreen:exitFullscreen;
    if(action){e.preventDefault();cancel();if(!e.repeat)action();}
    return;
   }
   let change;
   if(e.key==='Home'){cancel();reset();e.preventDefault();return;}
   if(['+','=','-'].includes(e.key))change={zoom:e.key==='-'?1.12:1/1.12};
   else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(e.key)){
    const x=e.key==='ArrowLeft'?-.1:e.key==='ArrowRight'?.1:0,y=e.key==='ArrowUp'?-.1:e.key==='ArrowDown'?.1:0;
    change=e.shiftKey?{panX:-x,panY:y}:{yaw:x,pitch:y};
   }else return;
   cancel();adjust(change);e.preventDefault();
  }
 };
 for(const [name,handler] of Object.entries(handlers))canvas.addEventListener(name,handler);
 return {cancel,dispose(){cancel();for(const [name,handler] of Object.entries(handlers))canvas.removeEventListener(name,handler);}};
}
