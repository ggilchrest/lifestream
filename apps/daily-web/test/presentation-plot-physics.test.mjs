import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as THREE from 'three';
import {createPlotPhysics} from '../owners/plotphysics-solver.js';
import {installWebPhysics} from '../owners/presentation-plot-physics.js';

test('the paired solver reproduces the PlotPhysics browser preset for both sides',()=>{
 // Reference frames from the upstream PB.make(best, side, 1) browser demo.
 const expected=[
  [-.003463463929288287,.016001047945144738,.001015754400482168],
  [-.0006881386707679216,.015410838539225088,-.00022512201686506153]
 ];
 for(const [index,side] of [-1,1].entries()){
  const solver=createPlotPhysics(side);
  solver.reset([0,0,0],[1,0,0,0,1,0,0,0,1]);
  let frame;
  for(let i=1;i<=35;i++){
   const t=i/60,u=.24*Math.sin(t*5.1),c=Math.cos(u),s=Math.sin(u);
   frame=solver.frame([.05*Math.sin(t*2.5),.035*Math.cos(t*12),.12*Math.sin(t*3)],[c,0,s,0,1,0,-s,0,c],1/60);
  }
  assert.ok(frame.every((x,i)=>Math.abs(x-expected[index][i])<1e-10));
 }
 assert.throws(()=>createPlotPhysics(0));
});

function fixture(){
 const root=new THREE.Group(),body=new THREE.Bone(),hair=new THREE.Bone();
 root.add(body);body.add(hair);hair.name='Hair';
 const soft=[-1,1].map((side,i)=>{
  const pivot=new THREE.Bone(),joint=new THREE.Bone(),tip=new THREE.Bone();
  body.add(pivot);pivot.add(joint);joint.add(tip);
  joint.name='Joint'+i;
  tip.position.set(side*.05,.01,.17);
  return joint;
 });
 const profile={softBones:soft.map(v=>v.name),hairBones:[hair.name]};
 const baseline={hair:true,hairIntensity:.8,collision:true,collisionIntensity:1.2,soft:true,softIntensity:1};
 const native={settings:{...baseline},state:{time:0,playing:true},closed:0,
  setSettings(next){this.settings={...next};},
  update(dt){
   assert.ok(soft.every(n=>n.position.length()<1e-10),'preview offsets must not feed the native solver');
   this.state.time+=dt;
   if(this.settings.hair)hair.rotation.x=.1;
  },
  suspend(){},pause(){this.state.playing=false;},seek(at){this.state.time=at;},
  playLoop(){this.state.playing=true;},playCycle(){},playClip(){},dispose(){this.closed++;}
 };
 const model={root,manifest:{framing:{yaw:0}},adapter:native};
 const frame=(enabled=true)=>model.adapter.update(1/60,{motionEnabled:enabled});
 const clear=()=>assert.ok(soft.every(n=>n.position.length()<1e-10));
 const impulse=()=>{frame();body.position.x+=.025;frame();};
 return {root,body,hair,soft,model,profile,native,baseline,frame,clear,impulse};
}

test('switching affects only the soft pair, keeps animation time and restores the current solver immediately',()=>{
 const {model,profile,native,baseline,frame,hair,soft,body,clear}=fixture();
 assert.equal(installWebPhysics(model,profile),true);
 const a=model.adapter;
 assert.equal(a.solver,'current');assert.deepEqual(native.settings,baseline);
 frame();clear();const time=a.state.time;
 assert.equal(a.selectSolver('other'),false);assert.equal(a.solver,'current');
 assert.equal(a.selectSolver('plotphysics'),true);
 assert.equal(a.state.time,time);assert.deepEqual(a.settings,baseline);
 assert.deepEqual(native.settings,{...baseline,soft:false});
 frame();body.position.x=.03;frame();
 assert.ok(soft.every(n=>n.position.length()>.0001&&n.position.length()<=.08));
 assert.ok(Math.abs(hair.rotation.x-.1)<1e-8);
 const at=a.state.time;
 a.selectSolver('current');clear();assert.equal(a.state.time,at);
 assert.deepEqual(native.settings,baseline);frame();clear();
 a.selectSolver('plotphysics');frame();clear();
 a.dispose();a.dispose();assert.equal(native.closed,1);
 assert.equal(a.selectSolver('plotphysics'),false);
});

test('pose changes, reduced motion, stopping and suspension retire old displacements',()=>{
 for(const action of ['pause','suspend','seek','playLoop','playClip','playCycle','dispose','reduced','disabled','zero']){
  const {model,profile,impulse,soft,clear,frame,baseline}=fixture();
  installWebPhysics(model,profile);
  const a=model.adapter;
  a.selectSolver('plotphysics');impulse();assert.ok(soft[0].position.length()>.001);
  if(action==='reduced')frame(false);
  else if(action==='disabled'||action==='zero'){
   a.setSettings({...baseline,soft:action!=='disabled',softIntensity:action==='zero'?0:1});
   impulse();
  }else a[action](0);
  clear();
 }
});

test('missing or ambiguous pairs retain the original player, and an invalid frame restores it',()=>{
 for(const change of [
  x=>x.profile.softBones.pop(),x=>x.profile.softBones.push('Other'),
  x=>x.profile.softBones[0]='Missing',x=>x.profile.softBones[1]=x.profile.softBones[0],
  x=>x.soft[0].children[0].position.copy(x.soft[1].children[0].position),
  x=>x.root.add(x.soft[0].clone())
 ]){
  const x=fixture();change(x);assert.equal(installWebPhysics(x.model,x.profile),false);assert.equal(x.native,x.model.adapter);
 }
 const x=fixture();installWebPhysics(x.model,x.profile);
 const a=x.model.adapter;
 a.selectSolver('plotphysics');x.impulse();x.body.scale.setScalar(0);x.frame();
 x.clear();assert.equal(a.solver,'current');assert.equal(a.solverFailed,true);
 assert.deepEqual(x.native.settings,x.baseline);
});

test('the web picker switches immediately for this view only and refuses synthetic or stale changes',
 {skip:!process.env.PLAYWRIGHT_MODULE,timeout:45000},async t=>{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
 const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!=='http://127.0.0.1:19193')return route.abort();
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<div id="motion"></div>'});
  if(!/^\/presentation-physics-(controls|preferences)\.js$/.test(url.pathname))return route.abort();
  return route.fulfill({contentType:'text/javascript',body:await readFile(new URL('../owners'+url.pathname,import.meta.url))});
 });
 await page.goto('http://127.0.0.1:19193/');
 await page.evaluate(async()=>{
  const {installPresentationPhysicsControls}=await import('/presentation-physics-controls.js');
  const scope={actorId:crypto.randomUUID(),effectiveUserId:crypto.randomUUID(),endpointRef:crypto.randomUUID(),packageId:'test',packageDigest:'a'.repeat(64),modelDigest:'b'.repeat(64),profileDigest:'c'.repeat(64)};
  const owner={scope},adapter={solver:'current',state:{duration:2,time:.5},settings:{soft:true,softIntensity:1},loops:[],selectSolver(v){this.solver=v;}};
  const model={id:'test',digest:scope.packageDigest,manifest:{sourceVariant:{modelSha256:scope.modelDigest},physics:{profileSha256:scope.profileDigest}},adapter};
  window.changes=[];window.live=true;
  const controls=installPresentationPhysicsControls({anchor:document.getElementById('motion'),storage:localStorage,capture:()=>owner,isCurrent:()=>window.live,readModel:()=>model,
   setSettings:v=>{adapter.settings=v;return true;},setSolver:v=>{window.changes.push(v);adapter.selectSolver(v);return true;}});
  controls.refresh();window.refresh=()=>controls.refresh();
 });
 const select=page.getByRole('combobox',{name:'Physics solver'});
 assert.equal(await select.inputValue(),'current');
 await select.selectOption('plotphysics');
 assert.deepEqual(await page.evaluate(()=>window.changes),[]);
 assert.equal(await select.inputValue(),'current');
 // Type-ahead selects the option with a native change on macOS as well.
 await select.press('p');
 assert.deepEqual(await page.evaluate(()=>window.changes),['plotphysics']);
 assert.equal(await page.evaluate(()=>localStorage.length),0);
 await page.getByText('Reset physics defaults',{exact:true}).click();
 assert.equal(await select.inputValue(),'current');
 await page.evaluate(()=>{window.live=false;window.refresh();});
 assert.equal(await select.isDisabled(),true);
 assert.deepEqual(await page.evaluate(()=>window.changes),['plotphysics','current']);
 assert.deepEqual(errors,[]);
});
