import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import * as playlist from '../animation-playlist.js';
import {adapterAnimationChoices} from '../../ios/web/animation-preferences.js';

function fixture(){
 const animations=['Rest01_0','Rest01_1','Rest01_2','Rest02_0','Rest02_1','Rest02_2']
  .map((clipName,i)=>({sourceAnimationId:'source-'+i,clipName,playback:'finite-once-clamp'}));
 const cycle=animations.map(x=>x.sourceAnimationId);
 const families=[{id:'Rest01',members:cycle.slice(0,3)},{id:'Rest02',members:cycle.slice(3)}];
 const manifest={schemaVersion:'1.5.0',animations:{idle:'Rest01_0'},worldDelta:{animations,cycle,families}};
 const sources=animations.map((a,i)=>({...a,parsed:{animations:[{name:a.clipName,duration:[.25,.5,.75][i%3]}]}}));
 const history=[];
 const adapter={
  state:{},settings:{hair:true},
  playClip(id){
   const clip=sources.find(a=>a.sourceAnimationId===id);
   assert.ok(clip);history.push(id);
   this.state={clipId:id,playing:true,cycle:false,time:0,duration:clip.parsed.animations[0].duration};
  },
  playCycle(){assert.fail('The unrestricted cycle crosses families');},
  pause(){this.state.playing=false;},
  seek(time){assert.ok(time>=0&&time<=this.state.duration);this.state.time=time;},
  update(seconds,{motionEnabled=true}={}){
   const s=this.state;
   if(!s.playing||!motionEnabled)return;
   s.time=Math.min(s.time+seconds,s.duration);
   if(s.time>=s.duration)s.playing=false;
  },
  suspend(){},setSettings(v){this.settings=v;},dispose(){this.closed=true;}
 };
 return {adapter,history,manifest,sources,bind:()=>playlist.bindAnimationLoops(adapter,manifest,sources)};
}

test('the phone offers whole authored loops and never exposes a partial or unauthorized loop',()=>{
 const {manifest}=fixture();
 assert.deepEqual(adapterAnimationChoices({manifest}).map(x=>x.label),['Rest01','Rest02']);
 manifest.worldDelta.cycle.pop();
 assert.deepEqual(adapterAnimationChoices({manifest}).map(x=>x.label),['Rest01']);
});

test('idle repeats from the mapped family, then the selected loop stays isolated for many wraps',()=>{
 const {bind,history,adapter,manifest}=fixture();
 manifest.animations.idle='Rest02_1';
 const player=bind();assert.equal(player.state.loopId,'Rest02');
 for(let n=0;n<120;n++)player.update(.05,{motionEnabled:true});
 assert.deepEqual(history.slice(0,12),Array(4).fill(manifest.worldDelta.families[1].members).flat());
 assert.ok(history.every(id=>manifest.worldDelta.families[1].members.includes(id)));
 history.length=0;player.playLoop('Rest01');
 for(let n=0;n<120;n++)player.update(.05,{motionEnabled:true});
 assert.deepEqual(history.slice(0,12),Array(4).fill(manifest.worldDelta.families[0].members).flat());
 assert.ok(history.every(id=>manifest.worldDelta.families[0].members.includes(id)));
 const before=history.length;
 assert.throws(()=>player.playLoop('source-5'));assert.equal(history.length,before);
 player.setSettings({hair:false});assert.equal(adapter.settings.hair,false);
 player.dispose();assert.equal(adapter.closed,true);
});

test('ordered IDs, fractional frame carry, seek and pause apply to the entire selected loop',()=>{
 const {manifest,bind,adapter}=fixture();
 manifest.worldDelta.families[1].members=['source-4','source-3','source-5'];
 const player=bind();player.playLoop('Rest02');
 assert.equal(player.state.duration,1.5);
 player.seek(.48);player.update(.04,{motionEnabled:true});
 assert.equal(player.state.clipId,'source-3');
 assert.ok(Math.abs(adapter.state.time-.02)<1e-8);
 assert.ok(Math.abs(player.state.time-.52)<1e-8);
 player.pause();player.seek(1.48);player.update(.05,{motionEnabled:true});
 assert.equal(player.state.clipId,'source-5');assert.equal(player.state.time,1.48);
 assert.equal(player.state.playing,false);
 assert.throws(()=>player.seek(1.51));assert.throws(()=>player.seek(NaN));
 player.playLoop('Rest02');player.seek(1.48);
 player.update(.05,{motionEnabled:false});assert.equal(player.state.time,1.48);
 player.update(.05,{motionEnabled:true});assert.equal(player.state.clipId,'source-4');
 assert.ok(Math.abs(player.state.time-.03)<1e-8);
});

test('a precise preview stays finite and returns to the previously selected loop',()=>{
 const {bind}=fixture();const player=bind();
 player.playLoop('Rest02');player.playClip('source-1');
 for(let i=0;i<50;i++)player.update(.05,{motionEnabled:true});
 assert.equal(player.state.clipId,'source-1');assert.equal(player.state.playing,false);
 player.playCycle();assert.equal(player.state.loopId,'Rest02');assert.equal(player.state.clipId,'source-3');
 player.playLoop(player.defaultLoopId);assert.equal(player.state.loopId,'Rest01');
});

test('invalid membership, unavailable sources or zero duration cannot open a combined cycle',()=>{
 for(const change of [f=>{f.manifest.worldDelta.cycle.pop();},f=>{f.manifest.worldDelta.families[0].members[0]='source-5';},
  f=>{f.sources.pop();},f=>{f.sources[1].parsed.animations[0].duration=0;}]){
  const f=fixture();change(f);assert.throws(f.bind);assert.deepEqual(f.history,[]);
 }
});

test('authored transitions blend only owned transforms and never feed that blend back to the solver',()=>{
 const {adapter,manifest,sources}=fixture();
 const root=new THREE.Group(),joint=new THREE.Bone(),face=new THREE.Bone();
 joint.name='Rig';face.name='Other';root.add(joint,face);
 Object.assign(manifest.worldDelta,{transitionSeconds:.2,boneMap:{source:'Rig'}});
 const play=adapter.playClip.bind(adapter),read=[];
 adapter.playClip=id=>{
  play(id);
  const x=id==='source-0'?0:1;
  joint.position.x=face.position.x=x;
  joint.rotation.y=x;
 };
 adapter.update=()=>read.push(joint.position.x);
 const player=playlist.bindAnimationLoops(adapter,manifest,sources,root,{hairBones:[],softBones:[]});
 player.seek(.24);
 player.update(.02,{motionEnabled:true});
 assert.equal(player.state.clipId,'source-1');
 assert.ok(joint.position.x>0&&joint.position.x<.02);
 assert.ok(joint.rotation.y>0&&joint.rotation.y<.02);
 assert.equal(face.position.x,1);
 for(let i=0;i<5;i++)player.update(.04,{motionEnabled:true});
 assert.equal(joint.position.x,1);
 assert.ok(read.length===6&&read.every(x=>x===1));
 player.seek(1.49);player.update(.02,{motionEnabled:true});
 assert.equal(player.state.clipId,'source-0');
 assert.ok(joint.position.x>.98);
 player.suspend();assert.equal(joint.position.x,0);
});

test('the actual Daily canvas pans with the mouse, damps rotation, drives physics and keeps the chosen loop',
 {skip:!process.env.PLAYWRIGHT_MODULE,timeout:90000},async t=>{
 const {readFile}=await import('node:fs/promises');
 const {presentationVendor}=await import('../../server/src/runtime/presentation-vendor.ts');
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
 const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1100,height:900},reducedMotion:'no-preference'});
 const errors=[];
 page.on('pageerror',err=>errors.push(err.message));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());
  if(url.origin!=='http://127.0.0.1:19190')return route.abort();
  if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<script type="importmap">{"imports":{"three":"/control/three.module.js"}}</script><canvas style="width:640px;height:450px"></canvas><div id="panel"></div>'});
  const parts=url.pathname.split('/');
  if(!['control','daily'].includes(parts[1])||!url.pathname.endsWith('.js'))return route.abort();
  const file=parts.slice(2).join('/');
  const local=parts[1]==='daily'?new URL('../../daily-web/',import.meta.url):new URL('../',import.meta.url);
  const body=await presentationVendor(file)??await readFile(new URL(file,local));
  return route.fulfill({contentType:'text/javascript',body});
 });
 await page.goto('http://127.0.0.1:19190/');
 const f=fixture();
 await page.evaluate(async({manifest,sources})=>{
  const T=await import('three');
  const {PresentationRuntime}=await import('/daily/owners/presentation-runtime.js');
  const {installPresentationPhysicsControls}=await import('/daily/owners/presentation-physics-controls.js');
  const {bindAnimationLoops}=await import('/control/animation-playlist.js');
  const samples=[],played=[];
  const runtime=new PresentationRuntime(document.querySelector('canvas'));
  cancelAnimationFrame(runtime.animation);
  const root=new T.Group(),bone=new T.Bone();
  bone.position.set(.14,.82,.11);
  root.add(bone,new T.Mesh(new T.BoxGeometry(1,2,.6),new T.MeshBasicMaterial()));
  const sample=()=>bone.getWorldPosition(new T.Vector3()).toArray();
  const raw={
   state:{},playClip(id){played.push(id);this.state.clipId=id;},
   update(dt,{motionEnabled}){samples.push({enabled:motionEnabled,xyz:sample()});},
   suspend(){},pause(){},seek(){},setSettings(){},dispose(){}
  };
  manifest.framing={yaw:0};manifest.sourceVariant={modelSha256:'b'.repeat(64)};
  manifest.physics={profileSha256:'c'.repeat(64)};
  const model={id:'sample',digest:'a'.repeat(64),root,manifest,adapter:bindAnimationLoops(raw,manifest,sources)};
  runtime.commit(model);
  const scope={actorId:crypto.randomUUID(),effectiveUserId:crypto.randomUUID(),endpointRef:crypto.randomUUID(),packageId:model.id,packageDigest:model.digest,modelDigest:manifest.sourceVariant.modelSha256,profileDigest:manifest.physics.profileSha256};
  const owner={scope};
  let active=true,controls;
  window.bindControls=()=>{
   controls?.dispose();
   controls=installPresentationPhysicsControls({anchor:document.querySelector('#panel'),storage:localStorage,
    capture:()=>owner,isCurrent:t=>active&&t===owner,readModel:()=>runtime.current,
    setSettings:v=>runtime.setPhysicsSettings(v),playLoop:id=>runtime.motionAction('loop',id),
    pause:()=>runtime.motionAction('pause'),seek:x=>runtime.motionAction('seek',x)});
   controls.refresh();
  };
  window.bindControls();
  window.snapshot=(frames=1)=>{
   for(let n=0;n<frames;n++){runtime.last=performance.now()-1000/60;runtime.animate();cancelAnimationFrame(runtime.animation);}
   const camera=runtime.camera;camera.updateMatrixWorld(true);
   const point=new T.Vector3(0,.2,0).project(camera);
   return {sample:samples.at(-1),drawn:sample(),view:{...runtime.view},x:point.x*320,y:-point.y*225,
    moving:!!runtime.viewMotion,loop:model.adapter.state.loopId,played:played.slice(-4)};
  };
  window.invalidate=()=>{active=false;controls.refresh();};
  window.reopen=()=>{
   runtime.motionAction('cycle');
   document.querySelector('#panel').hidden=true;
   window.bindControls();
   document.querySelector('#panel').hidden=false;
  };
  window.stopFixture=()=>{controls.dispose();runtime.dispose();};
 },{manifest:f.manifest,sources:f.sources});
 const tick=(n=1)=>page.evaluate(frames=>window.snapshot(frames),n);
 const select=page.getByRole('combobox',{name:'Appearance animation'});
 assert.deepEqual(await select.locator('option').allTextContents(),['Rest01','Rest02']);
 await select.selectOption({label:'Rest02'});
 await page.getByRole('button',{name:'Play loop'}).click();
 assert.equal((await tick()).loop,'Rest02');
 await page.evaluate(()=>window.reopen());
 assert.equal(await select.inputValue(),'Rest02');
 assert.equal((await tick()).loop,'Rest02');
 await page.getByRole('button',{name:'Use default loop'}).click();
 assert.equal((await tick()).loop,'Rest01');
 await page.locator('canvas').focus();
 const rest=await tick();
 const drag=async(button,x,y)=>{
  await page.mouse.move(260,180);await page.mouse.down({button});
  await page.mouse.move(260+x,180+y,{steps:5});await page.mouse.up({button});
 };
 await drag('right',45,27);
 const panned=await tick();
 assert.ok(Math.abs(panned.x-rest.x-45)<.05&&Math.abs(panned.y-rest.y-27)<.05);
 assert.ok(panned.moving&&panned.sample.xyz[0]>rest.sample.xyz[0]&&panned.sample.xyz[1]<rest.sample.xyz[1]);
 assert.deepEqual(panned.drawn,rest.drawn);
 await page.keyboard.press('Home');
 await page.keyboard.down('Shift');await drag('left',-46,-20);await page.keyboard.up('Shift');
 const left=await tick();assert.ok(left.x<rest.x&&left.y<rest.y);
 await page.keyboard.press('Home');await page.keyboard.press('Shift+ArrowRight');
 assert.ok((await tick()).x>rest.x);
 await page.keyboard.press('Home');await drag('left',80,60);
 const turn=await tick();
 assert.ok(turn.moving&&turn.view.yaw<0&&turn.view.yaw>-.2&&turn.view.pitch>0&&turn.view.pitch<.1);
 assert.notDeepEqual(turn.sample.xyz,rest.sample.xyz);assert.deepEqual(turn.drawn,rest.drawn);
 const settled=await tick(30);
 assert.ok(Math.abs(settled.view.yaw+.25)<.001&&Math.abs(settled.view.pitch-.12)<.001);
 await drag('left',25,30);await page.keyboard.press('Home');
 assert.deepEqual((await tick(3)).view,rest.view);
 await page.emulateMedia({reducedMotion:'reduce'});
 await drag('left',50,20);
 const reduced=await tick();
 assert.equal(reduced.moving,false);assert.equal(reduced.sample.enabled,false);
 assert.deepEqual(reduced.drawn,rest.drawn);
 await page.evaluate(()=>window.invalidate());
 assert.equal(await select.locator('option').count(),0);
 await page.evaluate(()=>window.stopFixture());
 assert.deepEqual(errors,[]);
});
