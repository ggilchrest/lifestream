import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';

// Exact original runtime methods, with real pinned Three geometry, camera and
// projection math. No WebGL context/renderer, private model or pixels are used.
const source=readFileSync(new URL('../owners/presentation-runtime.js',import.meta.url),'utf8');
const method=(name,next)=>{const start=source.indexOf('\n '+name+'('),end=source.indexOf('\n '+next+'(',start);assert.ok(start>0&&end>start);return new Function('THREE','return ({'+source.slice(start,end)+'}).'+name)(THREE);};
const frame=method('frame','followMotionAnchor'),adjustView=method('adjustView','installViewInput'),resetDisplay=method('resetDisplay','adjustView');
function fixture({yaw=0,pitch=0,manifestYaw=0,aspect=1}={}){
 const root=new THREE.Group(),mesh=new THREE.Mesh(new THREE.BoxGeometry(1,2,.5),new THREE.MeshBasicMaterial());root.add(mesh);
 const value={root,manifest:{framing:{distance:1,targetHeight:.5,yaw:manifestYaw}}};
 const runtime={camera:new THREE.PerspectiveCamera(34,aspect,.01,2000),current:value,view:{yaw,pitch,zoom:1,panX:0,panY:0},visible:true,disposed:false,contextLost:false,invalidations:0,previewsEnded:0,invalidateFrame(){this.invalidations++;},endPreview(){this.previewsEnded++;},frame,adjustView,resetDisplay,size(){this.frame(this.current);}};
 const project=()=>{runtime.camera.updateMatrixWorld(true);return new THREE.Vector3(0,0,0).project(runtime.camera);};
 frame.call(runtime,value);return {runtime,value,project,close(){mesh.geometry.dispose();mesh.material.dispose();}};
}
const near=(actual,expected,label)=>assert.ok(Math.abs(actual-expected)<1e-10,`${label}: ${actual} versus ${expected}`);
for(const {name,yaw,pitch,manifestYaw} of [{name:'front',yaw:0,pitch:0},{name:'quarter-turn',yaw:Math.PI/2,pitch:0},{name:'back',yaw:Math.PI,pitch:0},{name:'negative-side',yaw:-Math.PI/2,pitch:0},{name:'tilted-side',yaw:Math.PI/2,pitch:.6},{name:'tilted-front',yaw:0,pitch:-.6},{name:'authored-yaw',yaw:.4,pitch:.5,manifestYaw:1.1}]){
 test(`camera-plane pan preserves horizontal/vertical projection at ${name}`,()=>{
  const f=fixture({yaw,pitch,manifestYaw});try{
   const {camera}=f.runtime;
   const before=f.project(),start=camera.position.clone(),viewDirection=camera.getWorldDirection(new THREE.Vector3());
   // The upper-body framing places the origin below the viewport center and
   // recomputes the fit distance for each orbit. Project the known pan length
   // at the original model depth instead of assuming a centered, front view.
   const depth=start.clone().negate().dot(viewDirection);
   const scale=.2*2/(depth*Math.tan(THREE.MathUtils.degToRad(camera.fov/2)));
   assert.ok(depth>0);
   assert.equal(f.runtime.adjustView({panX:.2}),true);
   const horizontal=f.project();
   near(horizontal.x-before.x,-scale/camera.aspect,'horizontal screen displacement');
   near(horizontal.y-before.y,0,'no vertical drift');
   near(camera.position.clone().sub(start).dot(viewDirection),0,'pan must not move along view depth');
   f.runtime.view.panX=0;f.runtime.frame(f.value);
   assert.equal(f.runtime.adjustView({panY:.2}),true);
   const vertical=f.project();
   near(vertical.x-before.x,0,'no horizontal drift');
   near(vertical.y-before.y,-scale,'vertical screen displacement');
   near(camera.position.clone().sub(start).dot(viewDirection),0,'vertical pan does not change depth');
  }finally{f.close();}
 });
}
test('combined orbit pan and zoom remain finite, bounded and reset through the original methods',()=>{
 const f=fixture({yaw:Math.PI/2,pitch:.6,aspect:1.7}),neutral=fixture({aspect:1.7});try{
  assert.equal(f.runtime.adjustView({panX:3,panY:-3,zoom:20,pitch:2}),true);assert.equal(f.runtime.view.panX,1);assert.equal(f.runtime.view.panY,-1);assert.equal(f.runtime.view.zoom,3);assert.equal(f.runtime.view.pitch,.8);assert.ok(f.project().toArray().every(Number.isFinite));
  assert.equal(f.runtime.resetDisplay(),true);assert.deepEqual(f.runtime.view,{yaw:0,pitch:0,zoom:1,panX:0,panY:0});near(f.project().distanceTo(neutral.project()),0,'original reset framing');assert.equal(f.runtime.previewsEnded,1);
 }finally{f.close();neutral.close();}
});
test('original hidden, disposed, lost-context and invalid-input guards do not move the camera',()=>{
 for(const state of [{visible:false},{disposed:true},{contextLost:true}]){const f=fixture();try{Object.assign(f.runtime,state);const before=f.runtime.camera.position.clone();assert.equal(f.runtime.adjustView({panX:.2}),false);assert.ok(f.runtime.camera.position.equals(before));}finally{f.close();}}
 for(const change of [{panX:NaN},{panY:Infinity},{zoom:0}]){const f=fixture();try{const before=f.runtime.camera.position.clone();assert.equal(f.runtime.adjustView(change),false);assert.ok(f.runtime.camera.position.equals(before));}finally{f.close();}}
});
