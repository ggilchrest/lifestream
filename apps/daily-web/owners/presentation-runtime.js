import {installWebPhysics} from './presentation-plot-physics.js';
import {createConstellation,updateConstellation,frameConstellation,presentConstellationTransition,retireConstellation,acknowledgmentMapping,acceptsAcknowledgmentTrack} from "/control/constellation.js";
import {normalizeMouthSettings} from '/control/presentation-mouth-settings.js';
import {preparePresentation,applyPresentationFrame,releasePresentation,commitPresentation} from '/control/presentation-core.js';
export {disposePresentation} from '/control/presentation-core.js';
import {sampleFaceMotion,ViewMotion,DragRotation,dragRotation} from '/control/presentation-motion.js';
import * as THREE from 'three';
import { GLTFLoader } from '/control/GLTFLoader.js';
import { RoomEnvironment } from '/control/RoomEnvironment.js';
import {AnimationPlaylist} from '/control/animation-playlist.js';
import { BehaviorController } from '/control/behavior-controller.js';
import {animationForState,stateForPresentation,presentationStates} from '/control/presentation-state.js';

export class PresentationRuntime {
 constructor(canvas,{onFailure=()=>{},playback=()=>null,identity=()=>null,onState=()=>{},retrieveResource,animationEnabled=()=>true,randomAnimations=false,visible=true,onDiagnostic=()=>{}}={}) {
  this.onDiagnostic=onDiagnostic;this.preparationDiagnostic=null;this.randomAnimations=randomAnimations;this.animationEnabled=animationEnabled;this.identity=identity;this.onState=onState;this.retrieveResource=retrieveResource;this.interaction='idle';this.motionStartedAt=performance.now();this.reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');this.motionPreference=this.reducedMotion.matches;
  this.onFailure=onFailure;this.playback=playback;this.generation=0;this.state='idle';this.disposed=false;this.visible=visible;this.contextLost=false;this.pending=null;this.frames=[];this.view={yaw:0,pitch:0,zoom:1,panX:0,panY:0};
  this.renderer=new THREE.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'low-power'});
  this.renderer.setPixelRatio(Math.min(devicePixelRatio,1.5));this.renderer.outputColorSpace=THREE.SRGBColorSpace;this.renderer.toneMapping=THREE.ACESFilmicToneMapping;
  this.scene=new THREE.Scene();this.scene.background=new THREE.Color('#111f2e');this.camera=new THREE.PerspectiveCamera(34,1,.01,2000);
  // Bound reflection-map work so software graphics keep workspace controls responsive.
  const room=new RoomEnvironment(),pmrem=new THREE.PMREMGenerator(this.renderer);this.environment=pmrem.fromScene(room,.04,.1,100,{size:64});room.dispose();pmrem.dispose();this.scene.environment=this.environment.texture;this.scene.environmentIntensity=.3;
  this.scene.add(new THREE.HemisphereLight(0xeaf2ff,0x6b6060,.3));
  for(const [color,power,position] of [[0xfff0e4,1.8,[2.5,4,4]],[0xe4edff,.8,[-3,2.5,3]],[0xffffff,1.5,[1,3,-3]]]){const light=new THREE.DirectionalLight(color,power);light.position.set(...position);this.scene.add(light);}
  this.resize=new ResizeObserver(()=>this.size());this.resize.observe(canvas);this.size();
  this.lost=event=>{event.preventDefault();this.contextLost=true;this.pause();this.onFailure('Display paused after graphics context loss. Text and speech remain available. Use Restart display to retry.');};canvas.addEventListener('webglcontextlost',this.lost);this.installViewInput(canvas);
  this.commit(this.neutral());this.last=performance.now();this.animate();
 }
 size(){this.invalidateFrame();const canvas=this.renderer.domElement,width=Math.max(1,canvas.clientWidth),height=Math.max(1,canvas.clientHeight);this.renderer.setSize(width,height,false);this.camera.aspect=width/height;this.camera.updateProjectionMatrix();if(this.current)this.frame(this.current);}
 fitDisplay(){if(this.disposed||this.contextLost)return false;this.size();return true;}
 resetDisplay(){
  if(this.disposed||this.contextLost)return false;
  this.cancelViewInput?.();this.viewMotion=null;this.current?.adapter?.suspend();
  this.view={yaw:0,pitch:0,zoom:1,panX:0,panY:0};this.endPreview();this.size();return true;
 }
 adjustView({yaw=0,pitch=0,zoom=1,panX=0,panY=0}={}){
  if(this.disposed||this.contextLost||!this.visible||!this.current||![yaw,pitch,zoom,panX,panY].every(Number.isFinite)||zoom<=0)return false;
  const view=this.view,before={...view},value=this.current;
  view.yaw=(view.yaw+yaw)%(2*Math.PI);
  view.pitch=Math.max(-.8,Math.min(.8,view.pitch+pitch));
  view.zoom=Math.max(.45,Math.min(3,view.zoom*zoom));
  view.panX=Math.max(-1,Math.min(1,view.panX+panX));
  view.panY=Math.max(-1,Math.min(1,view.panY+panY));
  if(value.adapter&&value.viewBounds&&!this.reducedMotion.matches&&
     ['yaw','pitch','panX','panY'].some(k=>before[k]!==view[k])){
   this.viewMotion??=new ViewMotion(value.viewBounds.box,before,this.camera);
  }
  this.frame(value);return true;
 }
 installViewInput(canvas){
  canvas.tabIndex=0;
  canvas.setAttribute('aria-label','Assistant appearance. Drag to rotate. Shift-drag or right-drag to pan. Scroll to zoom. Arrow keys rotate, Shift-arrow keys pan, plus and minus zoom, Home resets.');
  const rotation=new DragRotation();
  let drag=null;
  const finish=()=>{
   const id=drag?.id;drag=null;
   if(id!==undefined&&canvas.hasPointerCapture?.(id))canvas.releasePointerCapture(id);
  };
  const cancel=this.cancelViewInput=()=>{finish();rotation.clear();};
  this.advanceView=delta=>{
   if(this.reducedMotion.matches){rotation.clear();this.viewMotion=null;return;}
   const step=rotation.step(delta);
   if(step)this.adjustView(step);
  };
  const handlers={
   pointerdown:event=>{
    if(!event.isTrusted||!this.visible||this.disposed||this.contextLost||drag||![0,2].includes(event.button))return;
    drag={id:event.pointerId,x:event.clientX,y:event.clientY,current:this.current,pan:event.shiftKey||event.button===2};
    try{canvas.setPointerCapture?.(event.pointerId);}catch{cancel();return;}
    event.preventDefault();
   },
   pointermove:event=>{
    if(!event.isTrusted||!drag||event.pointerId!==drag.id||drag.current!==this.current)return;
    const x=event.clientX-drag.x,y=event.clientY-drag.y;
    drag.x=event.clientX;drag.y=event.clientY;
    if(drag.pan){
     // Moving the camera target left moves the subject right. Scale the
     // drag at the target depth so panning also follows the cursor at zoom.
     const units=this.panSpan/Math.max(1,canvas.clientHeight);
     this.adjustView({panX:-x*units,panY:y*units});
    }else{
     const turn=dragRotation(x,y,canvas);
     if(this.reducedMotion.matches)this.adjustView(turn);
     else rotation.add(this.view,turn);
    }
   },
   pointerup:event=>{if(event.pointerId===drag?.id)finish();},
   pointercancel:event=>{if(event.pointerId===drag?.id)cancel();},
   lostpointercapture:event=>{if(event.pointerId===drag?.id)cancel();},
   contextmenu:event=>event.preventDefault(),
   wheel:event=>{if(!event.isTrusted||!this.visible)return;event.preventDefault();this.adjustView({zoom:Math.exp(Math.max(-200,Math.min(200,event.deltaY))*.002)});},
   keydown:event=>{
    if(!event.isTrusted||!this.visible)return;
    if(event.key==='Home'){event.preventDefault();this.resetDisplay();return;}
    let change;
    if(['+','=','-'].includes(event.key))change={zoom:event.key==='-'?1.12:1/1.12};
    else if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)){
     const x=event.key==='ArrowLeft'?-.1:event.key==='ArrowRight'?.1:0;
     const y=event.key==='ArrowUp'?-.1:event.key==='ArrowDown'?.1:0;
     change=event.shiftKey?{panX:-x,panY:y}:{yaw:x,pitch:y};
    }else return;
    event.preventDefault();cancel();this.adjustView(change);
   }
  };
  for(const [name,handler] of Object.entries(handlers))canvas.addEventListener(name,handler,name==='wheel'?{passive:false}:undefined);
  window.addEventListener('blur',cancel);
  this.removeViewInput=()=>{cancel();window.removeEventListener('blur',cancel);for(const [name,handler]of Object.entries(handlers))canvas.removeEventListener(name,handler);};
 }
 setVisible(visible){if(this.disposed)return false;const next=visible===true;if(next===this.visible)return true;this.visible=next;if(!next){this.cancelViewInput();this.viewMotion=null;updateConstellation(this.current,null,null,true);this.current?.adapter?.suspend();this.invalidateFrame();this.endPreview();this.current?.faceMotion?.reset();this.current?.speechMotion?.reset();cancelAnimationFrame(this.animation);this.animation=null;}else if(!this.contextLost){this.last=performance.now();this.size();this.animate();}return true;}
 acknowledgmentMapping(){return acknowledgmentMapping(this);}
 acceptsAcknowledgmentTrack(track){return acceptsAcknowledgmentTrack(this,track);}
 neutral(selected=false){return createConstellation(THREE,selected);}
 async prepare(item,signal,onProgress) {
  if(!item||item.id==='neutral'){const value=this.neutral(true);if(!await value.ready){this.release(value);throw Error('Bundled Constellation is unavailable.');}if(signal?.aborted){this.release(value);signal.throwIfAborted();}return value;}
  const timings=Object.fromEntries(['fetch','hash','parse','adapter'].map(k=>[k,{count:0,durationMs:0}]));this.preparationDiagnostic={schemaVersion:'presentation-diagnostic/1',stage:'fetch',code:'pending',timings};
  const observe=detail=>{const row=timings[detail.stage];if(!row||row.count>=1024)return;row.count++;row.durationMs=Math.min(600000,row.durationMs+detail.durationMs);this.preparationDiagnostic={schemaVersion:'presentation-diagnostic/1',stage:detail.stage,code:detail.code,durationMs:detail.durationMs,...(detail.httpStatus?{httpStatus:detail.httpStatus}:{}),timings};try{this.onDiagnostic?.(this.readPreparationDiagnostic());}catch{/* Diagnostic observers cannot fail preparation. */}};
  let physicsBytes;
  const value=await preparePresentation(item,{signal,onStage:observe,randomAnimations:this.randomAnimations,animationEnabled:clip=>this.animationEnabled(clip),createLoader:manager=>new GLTFLoader(manager),retrieveAdapter:async(approved,signal)=>{if(!this.retrieveResource)throw Error('Authenticated motion runtime transport is unavailable.');return this.retrieveResource(`/api/runtime/v1/presentation/adapters/world-delta.v1/${encodeURIComponent(approved.id)}/${approved.digest}`,signal);},retrieveResource:async(resource,signal)=>{
   // Host-owned authenticated routing. The shared core cannot select another source.
   const route=`/api/runtime/v1/presentation/resources/${encodeURIComponent(item.id)}/${resource.path.split('/').map(encodeURIComponent).join('/')}`;
   let bytes;
   if(this.retrieveResource)bytes=await this.retrieveResource(route,signal,onProgress?{bytes:resource.bytes,onProgress}:undefined);
   else{
    const response=await fetch(route,{signal,credentials:'same-origin',cache:'no-store'});
    if(!response.ok)throw Error('A package resource is unavailable.');
    bytes=await (onProgress?readResourceBody(response,{bytes:resource.bytes,onProgress},signal):response.arrayBuffer());
   }
   if(resource.path===item.manifest.physics?.profileResource)physicsBytes=bytes;
   return bytes;
  }});
  // Only consult the already checked bytes after the shared loader has
  // authenticated the entire package, including its motion adapter.
  if(value.adapter&&physicsBytes){
   try{installWebPhysics(value,JSON.parse(new TextDecoder().decode(physicsBytes)));}
   catch{/* A missing optional comparison must not displace the approved player. */}
  }
  return value;
 }
 setPhysicsSolver(name){
  if(this.disposed||this.contextLost||!this.current?.adapter?.selectSolver)return false;
  return this.current.adapter.selectSolver(name);
 }
 readPreparationDiagnostic(){return this.preparationDiagnostic?structuredClone(this.preparationDiagnostic):null;}
 setPhysicsSettings(values){if(this.disposed||this.contextLost||!this.current?.adapter)return false;this.current.adapter.setSettings(values);this.viewMotion=null;return true;}
 motionAction(kind,arg){if(this.disposed||this.contextLost||!this.current?.adapter||this.playback()?.playing)return false;const a=this.current.adapter;if(kind==='clip')a.playClip(arg);else if(kind==='loop')a.playLoop(arg);else if(kind==='cycle')a.playLoop(a.defaultLoopId);else if(kind==='pause')a.pause();else if(kind==='seek')a.seek(arg);else return false;this.viewMotion=null;return true;}
 release(value){releasePresentation(value);}
 setMouthSettings(settings){this.mouthSettings=normalizeMouthSettings(settings);if(this.current)this.current.mouthSettings=this.mouthSettings;}
 commit(value){
  value.mouthSettings=this.mouthSettings??normalizeMouthSettings();
  commitPresentation(this,value,presentConstellationTransition);
  this.cancelViewInput?.();this.viewMotion=null;
 }
 frame(value){
  if(value.id==='neutral'&&frameConstellation(THREE,this.camera,value))return;
  this.invalidateFrame();value.root.updateMatrixWorld(true);
  // A moving skinned pose is not a new camera fit. Sample its bounds once
  // and translate the reference box with the authored tracking anchor.
  if(!value.viewBounds){
   value.root.traverse(n=>{if(n.isSkinnedMesh)n.computeBoundingBox();});
   const box=new THREE.Box3().setFromObject(value.root);if(box.isEmpty())return;
   value.viewBounds={box,anchor:value.motionAnchor?.getWorldPosition(new THREE.Vector3())??null};
  }
  const box=value.viewBounds.box.clone();
  if(value.motionAnchor&&value.viewBounds.anchor)box.translate(value.motionAnchor.getWorldPosition(new THREE.Vector3()).sub(value.viewBounds.anchor));
  const size=box.getSize(new THREE.Vector3()),center=box.getCenter(new THREE.Vector3()),height=Math.max(size.y,.1);
  const yaw=(value.manifest.framing.yaw??0)+this.view.yaw,pitch=this.view.pitch,tangent=Math.tan(THREE.MathUtils.degToRad(this.camera.fov/2));
  const orbit=new THREE.Vector3(Math.sin(yaw)*Math.cos(pitch),Math.sin(pitch),Math.cos(yaw)*Math.cos(pitch));
  // Pan along the current camera plane, including the authored orientation.
  // World X/Y becomes view depth or reverses direction after an orbit.
  const right=new THREE.Vector3(Math.cos(yaw),0,-Math.sin(yaw)),up=new THREE.Vector3().crossVectors(orbit,right);
  // Daily owns the default composition, independently of package full-body
  // framing. Anchor the upper-body crop at the lower edge and fit the upper
  // bounds with headroom, accounting for perspective depth and narrow views.
  const waist=new THREE.Vector3(center.x,box.min.y+height*.6,center.z);let fit=.1;
  for(const x of [box.min.x,box.max.x])for(const y of [waist.y,box.max.y+height*.05])for(const z of [box.min.z,box.max.z]){
   const corner=new THREE.Vector3(x,y,z).sub(waist),depth=corner.dot(orbit);
   fit=Math.max(fit,(corner.dot(up)+tangent*depth)/(2*tangent),depth+Math.abs(corner.dot(right))/(this.camera.aspect*tangent),depth+.01);
  }
  const distance=fit*this.view.zoom,target=waist.clone().addScaledVector(up,fit*tangent).addScaledVector(right,this.view.panX*height).addScaledVector(up,this.view.panY*height);
  this.panSpan=2*distance*tangent/height;
  this.camera.position.copy(target).addScaledVector(orbit,distance);this.camera.near=Math.max(.001,distance/1000);this.camera.far=Math.max(100,distance*10);this.camera.lookAt(target);this.camera.updateProjectionMatrix();this.motionAnchorAt=value.motionAnchor?.getWorldPosition(new THREE.Vector3())??null;
 }

 followMotionAnchor(value){if(!value?.motionAnchor)return;const current=value.motionAnchor.getWorldPosition(new THREE.Vector3());if(this.motionAnchorAt)this.camera.position.add(current.clone().sub(this.motionAnchorAt));this.motionAnchorAt=current;}
 applyState(state){this.endPreview();this.interaction=['idle','listening','preparing','generating','speaking','working','waiting','error','interrupted'].includes(state)?state:'idle';this.semanticKey=null;}
 preview(state){if(!presentationStates.includes(state)||this.disposed||this.playback()?.playing)throw new Error('Animation preview is unavailable.');if(this.current?.adapter){const mapping=animationForState(this.current.manifest,state),clip=this.current.manifest.worldDelta.animations.find(a=>a.clipName===mapping.clip);if(!clip)throw Error('No exact animation is mapped.');this.current.adapter.playClip(clip.sourceAnimationId);this.adapterPreview=true;this.previewState={state,until:performance.now()+5000};this.renderState(state);return {...this.mapping};}this.facePreview=null;if(this.current?.playlist){this.current.playlist.dispose();delete this.current.playlist;this.playlistPreview=true;}this.previewState={state,until:performance.now()+5000};this.renderState(state);return {...this.mapping};}
 previewFace(mode){if(!['blink','left','right','up','down','center'].includes(mode)||this.disposed||this.playback()?.playing)throw Error('Face preview is unavailable.');if(!(mode==='blink'?this.current?.manifest.face?.blink:this.current?.manifest.face?.gaze))throw Error('This appearance has no '+(mode==='blink'?'blink':'gaze')+' mapping.');this.endPreview();this.facePreview={mode,until:performance.now()+5000};return mode;}
 endPreview(){if(this.adapterPreview&&this.current?.adapter)this.current.adapter.playCycle();this.adapterPreview=false;if(this.playlistPreview&&this.current){this.current.action?.stop();this.current.action=null;this.current.playlist=new AnimationPlaylist(this.current,{enabled:clip=>this.animationEnabled(clip)});}this.playlistPreview=false;this.previewState=null;this.facePreview=null;this.semanticKey=null;}
 renderState(state){const value=this.current;if(!value)return;if(value.adapter){this.state=state;this.mapping={requested:state,effective:'library',clip:value.adapter.state.clipId,degraded:false,transitionSeconds:value.manifest.worldDelta.transitionSeconds};return;}if(value.playlist){this.state=state;this.mapping={requested:state,effective:'library',clip:value.playlist.current,degraded:false,transitionSeconds:value.manifest.transitionSeconds??.2};return;}for(const [clip,action] of value.actions??[])if(!this.animationEnabled(clip))action.stop();this.state=state;const mapping=this.mapping=animationForState(value.manifest,state),enabled=!mapping.clip||this.animationEnabled(mapping.clip),action=enabled?value.actions?.get(mapping.clip):undefined;if(this.reducedMotion.matches&&!this.previewState&&value.action&&enabled)return;if(action!==value.action){const previous=value.action;if(!enabled||mapping.transitionSeconds===0)previous?.stop();else previous?.fadeOut(mapping.transitionSeconds);if(action){action.reset().setEffectiveWeight(1);if(previous&&mapping.transitionSeconds>0)action.fadeIn(mapping.transitionSeconds);action.play();}value.action=action;}}
 animate(){if(this.disposed||!this.visible||this.contextLost)return;this.animation=requestAnimationFrame(()=>this.animate());const now=performance.now(),delta=Math.min(.05,(now-this.last)/1000);this.last=now;if(document.hidden||this.renderer.domElement.getClientRects().length===0){this.cancelViewInput();this.viewMotion=null;updateConstellation(this.current,null,null,true);this.current?.adapter?.suspend();this.invalidateFrame();return;}const value=this.current,identity=this.identity(),sample=BehaviorController.playback(this.playback(),identity);updateConstellation(value,sample,identity,this.reducedMotion.matches);if(this.motionPreference!==this.reducedMotion.matches){this.motionPreference=this.reducedMotion.matches;if(this.motionPreference)this.constellationFade?.cancel();this.endPreview();}
  this.advanceView(delta);
  if(identity?.assistantId&&identity?.endpointId){
   const scope=JSON.stringify(identity);if(scope!==this.behaviorScope){this.behaviorScope=scope;this.behavior=new BehaviorController({...identity,stateId:crypto.randomUUID(),interactionTraceId:sample?.trace??crypto.randomUUID()});this.semanticKey=null;}
   const signature=JSON.stringify([this.interaction,!!sample?.playing,sample?.trace??null]);
   if(signature!==this.semanticKey||sample?.playing&&now-(this.semanticAt??0)>1000){this.semanticKey=signature;this.semanticAt=now;this.semantic=this.behavior.update({interaction:this.interaction==='interrupted'?'idle':this.interaction,audioPlaying:!!sample?.playing,interrupted:this.interaction==='interrupted',attention:this.interaction==='idle'?'none':'participant',affect:{valence:0,arousal:0,confidence:1},now:new Date().toISOString(),...(sample?.trace?{interactionTraceId:sample.trace}:{})});}
   this.semantic=this.behavior.current(new Date().toISOString());
  }
  if(this.previewState&&(now>=this.previewState.until||sample?.playing)||this.facePreview&&(now>=this.facePreview.until||sample?.playing))this.endPreview();
  this.renderState(this.previewState?.state??(this.semantic?stateForPresentation(this.semantic):'idle'));this.onState(this.state,this.semantic,{...this.mapping,preview:!!this.previewState,facePreview:this.facePreview?.mode??null,reducedMotion:this.reducedMotion.matches,bodyMotionPaused:this.reducedMotion.matches&&!this.previewState,face:{blink:!!value?.manifest.face?.blink,gaze:!!value?.manifest.face?.gaze}});
  const mode=this.facePreview?.mode,face=value?.faceMotion?(mode?{blink:mode==='blink'?1:0,gazeX:mode==='left'?-1:mode==='right'?1:0,gazeY:mode==='up'?1:mode==='down'?-1:0}:sampleFaceMotion((now-this.motionStartedAt)/1000,{blink:value.manifest.face?.blink,attention:this.interaction==='idle'?'none':'participant',reducedMotion:this.reducedMotion.matches})):null;
  // A state observer can synchronously interrupt or replace the owner.
  // Sample the active clock again only while audio was playing.
  if(this.disposed||this.contextLost||this.current!==value)return;
  const recheckPlayback=()=>this.disposed||this.contextLost||this.current!==value?null:BehaviorController.playback(this.playback(),this.identity());
  const prepareView=()=>{if(!this.disposed&&!this.contextLost&&this.current===value)this.followMotionAnchor(value);};
  const bodyMotion=!this.reducedMotion.matches||!!this.previewState;
  const applyBody=value?.adapter&&this.viewMotion&&bodyMotion
   ?()=>this.viewMotion.update(value,this.view,this.camera,delta):undefined;
  applyPresentationFrame(value,{sample,recheckPlayback,prepareView,delta,bodyMotion,applyBody,face});
  if(this.disposed||this.contextLost||this.current!==value)return;
  this.draw(value,now);}
 // The builtin neutral has no animated body. Reuse only its unchanged pixels;
 // state/playback sampling above continues, and loaded motion always draws.
 invalidateFrame(){this.staticRenderedValue=null;}
 draw(value,now){if(value.id==='neutral'&&value.imageReady&&this.staticRenderedValue===value&&this.staticRenderedGlow===value.glow.material.opacity)return false;const staticFrame=value.staticBody===true&&!value.mixer&&!value.playlist&&!value.faceMotion&&!value.speechMotion&&!value.mouthAction&&!value.mouthMixer&&!value.motionAnchor&&!(value.actions?.size>0)&&Number.isFinite(value.mouth?.scale?.y);const mouthScale=value.mouth?.scale?.y;
  if(staticFrame&&this.staticRenderedValue===value&&this.staticRenderedMouth===mouthScale)return false;
  this.renderer.render(this.scene,this.camera);this.staticRenderedValue=staticFrame||value.id==='neutral'&&value.imageReady?value:null;this.staticRenderedMouth=mouthScale;this.staticRenderedGlow=value.glow?.material.opacity;
  this.frames.push(Math.max(0,now-(this.renderedAt??now)));this.renderedAt=now;if(this.frames.length>600)this.frames.shift();return true;}
 pause(){this.cancelViewInput?.();this.viewMotion=null;retireConstellation(this);this.current?.adapter?.suspend();this.invalidateFrame();this.endPreview();this.current?.faceMotion?.reset();this.current?.speechMotion?.reset();cancelAnimationFrame(this.animation);this.current?.mixer?.stopAllAction();if(this.current?.mouth?.node)this.current.mouth.node.morphTargetInfluences[this.current.mouth.index]=0;this.state='failure';}
 dispose(){if(this.disposed)return;this.disposed=true;this.pause();this.resize.disconnect();this.removeViewInput?.();this.renderer.domElement.removeEventListener('webglcontextlost',this.lost);this.release(this.current);this.environment.dispose();this.renderer.dispose();}
}
