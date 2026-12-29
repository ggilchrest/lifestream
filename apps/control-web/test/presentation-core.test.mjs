import assert from 'node:assert/strict';
import test from 'node:test';
import * as THREE from 'three';
import {loadPresentationAsset,preparePresentation,createPresentation,applyPresentationFrame,releasePresentation,disposePresentation} from '../presentation-core.js';
const digest=async bytes=>Buffer.from(await crypto.subtle.digest('SHA-256',bytes)).toString('hex');
function fixture(){
 const root=new THREE.Group(),mouth=new THREE.Bone(),body=new THREE.Bone();mouth.name='Mouth';body.name='Body';root.add(mouth,body);
 const animations=[new THREE.AnimationClip('open',1,[new THREE.VectorKeyframeTrack('Mouth.scale',[0,1],[1,1,1,1,6,1])]),new THREE.AnimationClip('body',1,[new THREE.VectorKeyframeTrack('Body.position',[0,1],[0,0,0,1,0,0])])];
 const manifest={animations:{idle:'body',mouthAmplitude:'open'},speech:{cueSet:'bounded',poses:{A:'open'},transitionSeconds:0}};
 return {root,mouth,body,animations,manifest};
}
const cue={playing:true,amplitude:.1,clock:'AudioContext.currentTime',trace:'turn',segmentId:'speech',sampleOffset:0,cueSet:'bounded',viseme:'A'};
test('shared core preserves clip identities, exact cue-to-amplitude handoff and reduced-motion body freeze',()=>{
 const f=fixture(),value=createPresentation({scene:f.root,animations:f.animations},f.manifest);value.actions.get('body').play();
 assert.equal(value.actions.get('body').getClip(),f.animations[1]);
 applyPresentationFrame(value,{sample:cue,delta:.25});assert.equal(f.body.position.x,.25);
 applyPresentationFrame(value,{sample:{...cue,sampleOffset:4800},delta:.1,bodyMotion:false});
 const open=f.mouth.scale.y;assert.ok(open>1&&open<6);
 applyPresentationFrame(value,{sample:{playing:true,amplitude:.05,trace:'turn'},delta:.25,bodyMotion:false});
 assert.ok(f.mouth.scale.y>1&&f.mouth.scale.y<open);assert.equal(f.body.position.x,.25);
 applyPresentationFrame(value,{sample:{playing:false},delta:.25});assert.equal(f.mouth.scale.y,1);assert.equal(f.body.position.x,.5);
 releasePresentation(value);assert.equal(value.mixer.stats.actions.inUse,0);
});
test('a short burst opens gradually, sustained vowels stay distinct, and stop closes the mouth',()=>{
 const render=(hz,amplitude,settings)=>{
  const value={mouth:new THREE.Object3D(),mouthSettings:settings};
  const frame=playing=>applyPresentationFrame(value,{sample:{playing,amplitude,trace:'turn'},delta:1/hz});
  frame(true);const attack=value.mouth.scale.y;
  for(let i=1;i<hz;i++)frame(true);
  const held=value.mouth.scale.y;frame(false);assert.equal(value.mouth.scale.y,1);
  return {attack,held};
 };
 const quiet=render(60,.035),vowel=render(60,.22),loud=render(60,.6);
 assert.ok(quiet.held>1&&quiet.held<vowel.held&&vowel.held<loud.held&&loud.held<7.5);
 assert.ok(loud.attack<vowel.held);assert.equal(render(60,.008).held,1);
 assert.ok(Math.abs(render(30,.22).held-render(120,.22).held)<1e-8);
 const calm=render(60,.6,{maxOpen:.35,attackMs:190,releaseMs:220});
 assert.ok(calm.held<4.5&&calm.attack<loud.attack);
});
test('private host adapters share restore/body/speech/face ownership order using one clock snapshot',()=>{
 const order=[],sample={playing:true,time:1.125};let seen;
 applyPresentationFrame({faceMotion:{beginFrame(){order.push('restore-face');},apply(value){order.push('face');assert.equal(value.blink,1);}},speechMotion:{beginFrame(){order.push('restore-speech');}}},{sample,face:{blink:1},applyBody:value=>{order.push('body');seen=value;},applySpeech:value=>{order.push('speech');assert.equal(value,seen);}});
 assert.deepEqual(order,['restore-face','restore-speech','body','speech','face']);assert.equal(seen,sample);
});
test('parsed resources are disposed when cancellation wins after asynchronous parse',async()=>{
 const root=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial()),abort=new AbortController();let disposed=0,finish;
 root.geometry.addEventListener('dispose',()=>disposed++);const pending=loadPresentationAsset({signal:abort.signal,retrieve:()=>new ArrayBuffer(0),parse:()=>new Promise(resolve=>{finish=resolve;})});
 await new Promise(resolve=>setImmediate(resolve));abort.abort();finish({scene:root});await assert.rejects(pending,{name:'AbortError'});assert.equal(disposed,1);
 let retrieved=false;await assert.rejects(loadPresentationAsset({signal:abort.signal,retrieve:()=>{retrieved=true;},parse(){}}),{name:'AbortError'});assert.equal(retrieved,false);
});
test('declared resource integrity and dependency allowlist reject unapproved bytes before parsing',async()=>{
 const bytes=new TextEncoder().encode('synthetic'),f=fixture(),manifest={...f.manifest,model:'model.glb',resources:[{path:'model.glb',bytes:bytes.byteLength,sha256:await digest(bytes),mime:'model/gltf-binary'}]};let manager,parses=0;
 const options={retrieveResource:async()=>bytes,createLoader:value=>{manager=value;return {parseAsync:async()=>{parses++;return {scene:f.root,animations:f.animations};}};}};
 const value=await preparePresentation({manifest,label:'fixture'},options);assert.equal(value.root,f.root);assert.throws(()=>manager.resolveURL('https://foreign.invalid/asset'),/undeclared/);assert.ok(manager.resolveURL('model.glb').startsWith('blob:'));releasePresentation(value);
 for(const resource of [{...manifest.resources[0],bytes:1},{...manifest.resources[0],sha256:'0'.repeat(64)}]){await assert.rejects(preparePresentation({manifest:{...manifest,resources:[resource]}},options),/changed/);}
 assert.equal(parses,1);
});
test('failed texture resolution disposes prepared geometry and revokes bounded object URLs',async()=>{
 const f=fixture(),mesh=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());f.root.add(mesh);let disposed=0;mesh.geometry.addEventListener('dispose',()=>disposed++);
 const bytes=new Uint8Array([0]),manifest={...f.manifest,model:'model.glb',resources:[{path:'model.glb',bytes:1,sha256:await digest(bytes),mime:'model/gltf-binary'}]};
 const original=URL.revokeObjectURL,revoked=[];URL.revokeObjectURL=url=>{revoked.push(url);original(url);};
 try{await assert.rejects(preparePresentation({manifest},{retrieveResource:()=>bytes,createLoader:manager=>({parseAsync:async()=>{manager.onError('fixture');return {scene:f.root,animations:f.animations};}})}),/texture/);assert.equal(disposed,1);assert.equal(revoked.length,1);}finally{URL.revokeObjectURL=original;}
});
test('shared disposal releases unique geometry, materials, bitmap and texture once across meshes',()=>{
 const root=new THREE.Group(),geometry=new THREE.BoxGeometry(),material=new THREE.MeshBasicMaterial(),texture=new THREE.Texture();let geometries=0,materials=0,textures=0,bitmaps=0;
 texture.source.data={close(){bitmaps++;}};material.map=texture;root.add(new THREE.Mesh(geometry,material),new THREE.Mesh(geometry,material));geometry.addEventListener('dispose',()=>geometries++);material.addEventListener('dispose',()=>materials++);texture.addEventListener('dispose',()=>textures++);
 const value={root};releasePresentation(value);releasePresentation(value);assert.deepEqual([geometries,materials,textures,bitmaps],[1,1,1,1]);disposePresentation(null);
});
test('opted-in library playback honors enabled clips, reduced motion and release without changing desktop defaults',()=>{
 const make=()=>{const f=fixture();f.manifest.animationLibrary=[{clip:'body',label:'Body'}];return f;};
 const desktop=make(),normal=createPresentation({scene:desktop.root,animations:desktop.animations},desktop.manifest);assert.equal(normal.playlist,undefined);releasePresentation(normal);
 const f=make();let enabled=true;const value=createPresentation({scene:f.root,animations:f.animations},f.manifest,{randomAnimations:true,animationEnabled:()=>enabled});assert.ok(value.playlist);
 applyPresentationFrame(value,{delta:.25});assert.equal(value.playlist.current,'body');assert.equal(f.body.position.x,.25);
 const remaining=value.playlist.remaining;applyPresentationFrame(value,{delta:8,bodyMotion:false});assert.equal(f.body.position.x,.25);assert.equal(value.playlist.remaining,remaining);
 enabled=false;applyPresentationFrame(value,{delta:0,bodyMotion:false});assert.equal(value.playlist.current,null);assert.equal(f.body.position.x,0);
 enabled=true;applyPresentationFrame(value,{delta:.1});assert.equal(value.playlist.current,'body');releasePresentation(value);assert.equal(value.mixer.stats.actions.inUse,0);assert.equal(value.playlist.current,null);
});
test('motion anchor requires exactly one scene node and retains authored translations',()=>{
 const f=fixture();f.manifest.framing={motionAnchor:'Body'};const value=createPresentation({scene:f.root,animations:f.animations},f.manifest);assert.equal(value.motionAnchor,f.body);value.actions.get('body').play();applyPresentationFrame(value,{delta:.5});assert.equal(value.motionAnchor.position.x,.5);releasePresentation(value);
 for(const ambiguous of [false,true]){const f=fixture();f.manifest.framing={motionAnchor:'Anchor'};if(ambiguous)for(let i=0;i<2;i++){const node=new THREE.Group();node.name='Anchor';f.root.add(node);}assert.throws(()=>createPresentation({scene:f.root,animations:f.animations},f.manifest),/motion anchor.*missing or ambiguous/i);}
});

test('shared core selects native render timing only through the host and leaves amplitude fallback intact',()=>{
 const f=fixture(),value=createPresentation({scene:f.root,animations:f.animations},f.manifest),native={...cue,clock:'AVAudioPlayerNode.playerTime'};
 applyPresentationFrame(value,{sample:native,delta:.1,speechClock:'AVAudioPlayerNode.playerTime'});assert.equal(value.speechMotion.scope,'turn');
 applyPresentationFrame(value,{sample:{...native,sampleOffset:4800},delta:.1,speechClock:'AVAudioPlayerNode.playerTime'});assert.equal(value.speechMotion.previousOffset,4800);assert.ok(f.mouth.scale.y>1);
 applyPresentationFrame(value,{sample:{...native,sampleOffset:9600},delta:.1});assert.equal(value.speechMotion.scope,null);assert.ok(value.mouthLevel>0);assert.ok(f.mouth.scale.y>1,'amplitude remains driven by actual playback sample');
 applyPresentationFrame(value,{sample:{...cue,sampleOffset:4800},delta:.1});assert.equal(value.speechMotion.scope,'turn');
 applyPresentationFrame(value,{sample:{playing:false},delta:.1,speechClock:'AVAudioPlayerNode.playerTime'});assert.equal(value.speechMotion.scope,null);assert.equal(f.mouth.scale.y,1);releasePresentation(value);
});

test('a failed first frame leaves the replacement with the caller and restores the current scene, camera and view',async()=>{
 const {commitPresentation}=await import('../presentation-core.js');
 const previous={id:'first',root:new THREE.Group()},next={id:'second',root:new THREE.Group()};
 const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera();
 camera.position.set(3,2,1);scene.background=new THREE.Color('#223344');scene.add(previous.root);
 const released=[],rendered=[];
 const runtime={current:previous,camera,scene,state:'listening',view:{zoom:1.5},renderer:{
    domElement:{dataset:{constellationVisible:'true'}},render(){rendered.push(runtime.current.id);}},
    release:value=>released.push(value.id),invalidateFrame(){},endPreview(){},
    renderState(state){this.state=state;},frame(){this.camera.position.set(9,8,7);}};
 assert.throws(()=>commitPresentation(runtime,next,()=>{
  runtime.renderer.domElement.dataset.constellationVisible='false';
  scene.background.set('#ff0000');
  assert.deepEqual(released,[]);
  throw Error('Synthetic draw failed');
 }),/draw failed/);
 assert.equal(previous.root.parent,scene);assert.equal(next.root.parent,null);
 assert.equal(runtime.current,previous);assert.equal(runtime.state,'listening');
 assert.equal(runtime.view.zoom,1.5);assert.deepEqual(camera.position.toArray(),[3,2,1]);
 assert.equal(scene.background.getHexString(),'223344');
 assert.deepEqual(rendered,['first']);assert.deepEqual(released,[]);
 assert.equal(runtime.renderer.domElement.dataset.constellationVisible,'true');
 // The caller owns failed candidates. On success the old value is
 // released by the runtime, once and only after the transition.
 commitPresentation(runtime,next,()=>assert.deepEqual(released,[]));
 assert.deepEqual(released,['first']);assert.equal(runtime.current,next);
 assert.equal(previous.root.parent,null);
 assert.equal(next.root.parent,scene);
});
test('a loss or retirement during a replacement never restores old pixels',async()=>{
 const {commitPresentation}=await import('../presentation-core.js');
 for(const cause of ['disposed','contextLost']){
  const previous={id:'prior',root:new THREE.Group()},next={id:'next',root:new THREE.Group()};
  const scene=new THREE.Scene(),camera=new THREE.PerspectiveCamera();
  scene.add(previous.root);
  let rendered=false;
  const runtime={current:previous,camera,scene,state:'idle',renderer:{domElement:{dataset:{}},render(){rendered=true;}},
   release(){},endPreview(){},renderState(){},frame(){runtime[cause]=true;}};
  assert.throws(()=>commitPresentation(runtime,next,()=>{rendered=true;}),/retired/);
  assert.equal(rendered,false);assert.equal(next.root.parent,null);
 }
});

test('body callbacks cannot publish a cue that was withdrawn during animation',()=>{
 const f=fixture(),value=createPresentation({scene:f.root,animations:f.animations},f.manifest);
 let live=true,reads=0;
 applyPresentationFrame(value,{sample:cue,delta:.1,
  applyBody:()=>{live=false;},
  recheckPlayback:()=>{reads++;return live?cue:{playing:false,amplitude:0};}});
 assert.equal(reads,1);
 assert.equal(value.speechMotion.scope,null);assert.equal(value.mouthLevel,0);
 assert.equal(f.mouth.scale.y,1);
 releasePresentation(value);
});

test('the final draw sees the latest playback sample after a synchronous view update and advances the body only once',()=>{
 const f=fixture(),value=createPresentation({scene:f.root,animations:f.animations},f.manifest);
 let bodySteps=0,playback=cue;
 const initial={...cue,sampleOffset:0,cueStartSample:0,playbackEpoch:1,outputOwner:'endpoint-slot',voiceRevision:1};
 playback=initial;
 const reference=fixture(),once=createPresentation({scene:reference.root,animations:reference.animations},reference.manifest);
 const newest={...initial,sampleOffset:1200};
 applyPresentationFrame(once,{sample:newest,delta:.02});
 applyPresentationFrame(value,{sample:initial,delta:.02,applyBody:()=>bodySteps++,
  recheckPlayback:()=>playback,prepareView:()=>{playback=newest;}});
 assert.equal(bodySteps,1);
 assert.equal(value.speechMotion.previousOffset,1200);
 assert.equal(value.mouthLevel,once.mouthLevel,'an updated sample must not integrate amplitude twice');
 assert.equal(f.mouth.scale.y,reference.mouth.scale.y);
 releasePresentation(value);releasePresentation(once);
});

for(const reason of ['stop','mute','clock','owner','voice','rewind'])test('withdrawal before render clears the pose and preserves gaze · '+reason,()=>{
 const f=fixture(),value=createPresentation({scene:f.root,animations:f.animations},f.manifest);
 let live={...cue,outputOwner:'original',playbackEpoch:2,voiceRevision:3,sampleOffset:4800,cueStartSample:0};
 const change={stop:{playing:false},mute:{muted:true},clock:{clock:'other'},owner:{outputOwner:'other'},
  voice:{voiceRevision:4},rewind:{playbackEpoch:1}}[reason];
 let gaze=0,saved;
 value.faceMotion={
  beginFrame(){if(saved!==undefined)gaze=saved;saved=undefined;},
  apply({gazeX}){assert.equal(saved,undefined);saved=gaze;gaze+=gazeX;},
  reset(){this.beginFrame();}
 };
 applyPresentationFrame(value,{sample:live,delta:.1,face:{gazeX:.3},recheckPlayback:()=>live,
  prepareView:()=>{live={...live,...change};}});
 assert.equal(value.speechMotion.cue,null);
 assert.equal(value.mouthLevel,0);
 assert.equal(f.mouth.scale.y,1);
 assert.equal(gaze,.3,'eye motion remains independent and applied exactly once');
 releasePresentation(value);
});

for(const stage of ['body','view'])test(stage+' cannot swap playback owners under a reused interaction identifier',()=>{
 for(const change of [{outputOwner:'different'},{clock:'other'},{playbackEpoch:3},{playbackEpoch:1},
   {adapterId:'changed'},{adapterRevision:4},{mappingRevision:'other'},{voiceRevision:5},{sampleRateHz:24000}]){
  const f=fixture(),value=createPresentation({scene:f.root,animations:f.animations},f.manifest);
  const sample={...cue,playbackEpoch:2,outputOwner:'screen',voiceRevision:4,
   adapterId:'ordinary',adapterRevision:3,mappingRevision:'known',sampleRateHz:48000};
  let output=sample;
  const swap=()=>{output={...sample,...change};};
  applyPresentationFrame(value,{sample,delta:.08,applyBody:()=>{if(stage==='body')swap();},
   prepareView:()=>{if(stage==='view')swap();},recheckPlayback:()=>output});
  assert.equal(value.speechMotion.cue,null,Object.keys(change)[0]);
  assert.equal(value.mouthLevel,0);assert.equal(f.mouth.scale.y,1);
  releasePresentation(value);
 }
});

test('a renderer retired during animation cannot touch a released speech or framing adapter',()=>{
 const pose={};
 let overlays=0;
 const draw=()=>applyPresentationFrame(pose,{sample:cue,delta:.05,
  applyBody:()=>{pose.released=true;},applySpeech:()=>overlays++,prepareView:()=>overlays++});
 draw();draw();assert.equal(overlays,0);
});
