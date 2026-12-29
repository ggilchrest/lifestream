import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {defaultView,adjustMobileView,frameMobileCamera} from '../web/mobile-camera.js';
import {MobileViewMotion} from '../web/mobile-view-motion.js';

const near=(actual,expected)=>assert.ok(actual.distanceTo(expected)<1e-8,
 `expected ${expected.toArray()}, received ${actual.toArray()}`);

// Observe the actual world-space inputs a spring solver samples. No body
// animation, camera translation or fabricated secondary response is needed.
function fixture({yaw=0,initial={}}={}){
 const root=new THREE.Group(),hair=new THREE.Bone(),soft=new THREE.Bone();
 const mesh=new THREE.Mesh(new THREE.BoxGeometry(1,2,.6));
 root.position.set(2,0,-1);hair.position.set(.12,.82,-.15);soft.position.set(-.12,.42,.16);
 root.add(mesh,hair,soft);
 const view={...defaultView(),...initial},camera=new THREE.PerspectiveCamera(34,.66,.01,200);
 const value={root,manifest:{framing:{yaw,targetHeight:.5,distance:1}}};
 const frame=()=>frameMobileCamera(camera,value,view);
 frame();
 const motion=new MobileViewMotion(value.mobileFrameBounds.box,view,camera);
 const sample=()=>[hair,soft].map(node=>node.getWorldPosition(new THREE.Vector3()));
 const rest=sample();
 function step(change={},delta=1/60){
  assert.ok(adjustMobileView(view,change));frame();
  let sampled;
  value.adapter={update(dt,{motionEnabled}){
   assert.equal(dt,delta);assert.ok(motionEnabled);
   root.updateMatrixWorld(true);sampled=sample();
  }};
  motion.update(value,view,camera,delta);
  assert.ok(root.matrixWorldAutoUpdate);
  sample().forEach((point,i)=>near(point,rest[i]));
  return sampled;
 }
 return {step,root,rest,camera,hair,soft,motion,view,value};
}

test('screen-relative pan moves the whole rig together during physics only',()=>{
 const {step,rest}=fixture({yaw:Math.PI/2});
 const points=step({panX:-.25,panY:.1});
 for(const [i,p] of points.entries()){
  const delta=p.clone().sub(rest[i]);
  assert.ok(delta.z<0&&delta.y<0&&Math.abs(delta.x)<1e-8);
 }
 near(points[0].clone().sub(points[1]),rest[0].clone().sub(rest[1]));
 step().forEach((p,i)=>near(p,points[i]));
 step({panX:.25,panY:-.1}).forEach((p,i)=>near(p,rest[i]));
});

test('turning creates tangential motion on opposite sides of the pivot and stays continuous across yaw wrap',()=>{
 const {step,rest}=fixture({initial:{yaw:Math.PI*2-.01}});
 const points=step({yaw:.02});
 assert.ok(points[0].x>rest[0].x&&points[1].x<rest[1].x);
 for(const [i,p] of points.entries())assert.ok(p.distanceTo(rest[i])<.005);
 const tilt=step({pitch:.1});
 assert.ok(tilt[0].z>points[0].z);
});

for(const [kind,total] of [['panX',.24],['yaw',.6],['pitch',.2]]){
 test(`${kind} gives faster gestures greater target speed at 30, 60 and 120 Hz`,()=>{
  function peak(seconds,hz){
   const {step,rest}=fixture();
   let prior=rest,peak=0;
   for(let i=0;i<seconds*hz;i++){
    const points=step({[kind]:total/(seconds*hz)},1/hz);
    peak=Math.max(peak,...points.map((p,i)=>p.distanceTo(prior[i])*hz));
    prior=points;
   }
   return peak;
  }
  const reference=peak(.2,60);
  for(const hz of [30,60,120]){
   const fast=peak(.2,hz);
   assert.ok(fast>peak(.8,hz)*3.9);
   assert.ok(Math.abs(fast/reference-1)<.002);
  }
 });
}

test('resizing, zoom and continued dragging at a clamp add no impulse',()=>{
 const {step,camera,rest}=fixture({initial:{yaw:.5,pitch:.3,panX:1,panY:-.2}});
 camera.aspect=2;
 step({zoom:1.8,panX:.3}).forEach((p,i)=>near(p,rest[i]));
});

test('adapter errors cannot leave the rig transformed or erase the authored pose',()=>{
 const {motion,view,camera,value,root,hair,rest}=fixture();
 view.panX=.25;
 value.adapter={update(){
  hair.rotation.x=.2;
  throw Error('test failure');
 }};
 assert.throws(()=>motion.update(value,view,camera,.016),/test failure/);
 assert.ok(root.matrixWorldAutoUpdate);
 near(hair.getWorldPosition(new THREE.Vector3()),rest[0]);
 assert.ok(Math.abs(hair.rotation.x-.2)<1e-8);
});

// Bundle exactly as the phone does. A synthetic adapter records the pose at
// update time so the test fails if the shared animation loop bypasses iOS.
test('mobile renderer feeds gestures into the adapter and retires motion on reset, collapse and Reduce Motion',async t=>{
 const {bundleWeb}=await import('../scripts/build-web.mjs');
 const {fileURLToPath}=await import('node:url');
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');
 const {outputFiles}=await bundleWeb({entryPoints:[],write:false,stdin:{
  resolveDir:fileURLToPath(new URL('../web/',import.meta.url)),
  contents:`
   import * as T from 'three';
   import {installConversationViewport} from './conversation-viewport.js';
   import {MobilePresentationRuntime} from './mobile-presentation-runtime.js';
   const viewport=installConversationViewport({getRenderer:()=>runtime,onHide(){}});
   const runtime=new MobilePresentationRuntime(document.querySelector('canvas'),{cancelGestures:viewport.cancelGestures});
   cancelAnimationFrame(runtime.animation);
   const root=new T.Group(),joint=new T.Bone();
   joint.position.set(.2,.7,.15);root.add(joint,new T.Mesh(new T.BoxGeometry(1,2,.6)));
   const samples=[];
   const adapter={
    state:{clipId:'one'},
    update(dt,{motionEnabled}){samples.push([motionEnabled,...joint.getWorldPosition(new T.Vector3()).toArray()]);},
    suspend(){},dispose(){}
   };
   runtime.commit({id:'sample',root,adapter,manifest:{worldDelta:{transitionSeconds:0},framing:{distance:1,targetHeight:.5}}});
   document.getElementById('avatar').focus();
   window.tick=()=>{
    runtime.animate();cancelAnimationFrame(runtime.animation);
    return {sample:samples.at(-1),drawn:joint.getWorldPosition(new T.Vector3()).toArray(),view:{...runtime.view},moving:!!runtime.viewMotion};
   };
   window.failReplacement=()=>{
    const draw=runtime.renderer.render;
    runtime.renderer.render=()=>{throw Error('first draw failed');};
    const candidate=runtime.neutral();candidate.id='replacement';
    try{runtime.commit(candidate);}
    catch(error){return error.message;}
    finally{runtime.renderer.render=draw;runtime.release(candidate);}
   };
   window.retire=()=>runtime.dispose();
  `
 }});
 const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
 t.after(()=>browser.close());
 const page=await browser.newPage({offline:true,reducedMotion:'no-preference'});
 await page.setContent('<main id="main-pane"><section id="conversation-top"><canvas id="avatar" tabindex="0" style="width:180px;height:220px"></canvas><button id="exit-avatar-fullscreen" hidden></button></section><button id="toggle-conversation-top"></button></main>');
 await page.addScriptTag({content:outputFiles[0].text,type:'module'});
 await page.waitForFunction(()=>window.tick!==undefined,null,{timeout:10000});
 const tick=()=>page.evaluate(()=>window.tick());
 const rest=await tick();
 assert.deepEqual(rest.sample,[true,...rest.drawn]);
 await page.keyboard.press('ArrowRight');
 const moving=await tick();
 assert.notDeepEqual(moving.sample,rest.sample);
 assert.deepEqual(moving.drawn,rest.drawn);
 assert.equal(await page.evaluate(()=>window.failReplacement()),'first draw failed');
 assert.deepEqual(await tick(),moving);
 await page.keyboard.press('Home');
 assert.deepEqual(await tick(),rest);
 await page.keyboard.press('Shift+ArrowRight');
 const panned=await tick();
 assert.ok(panned.sample[1]>rest.sample[1]);
 await page.locator('#toggle-conversation-top').click();
 await page.locator('#toggle-conversation-top').click();
 const reopened=await tick();
 assert.deepEqual(reopened.view,panned.view);
 assert.deepEqual(reopened.sample,rest.sample);
 await page.locator('canvas').focus();
 await page.keyboard.press('ArrowLeft');
 await page.emulateMedia({reducedMotion:'reduce'});
 const reduced=await tick();
 assert.equal(reduced.moving,false);
 assert.deepEqual(reduced.sample,[false,...rest.drawn]);
 await page.evaluate(()=>window.retire());
});
