import * as THREE from 'three';
import {animationLoops} from './presentation-state.js';

// Finite clip selection has no native crossfade. Interpolate only the
// adapter's declared joints, then give the solver its original pose back
// before the next evaluation. This keeps the displayed blend out of physics.
function loopTransition(root,recipe,physics){
 const seconds=recipe.transitionSeconds;
 if(!root||!(seconds>0))return null;
 const names=new Set([...Object.values(recipe.boneMap),...physics.hairBones,...physics.softBones]);
 const tracks=[];
 root.traverse(node=>{
  if(!node.isBone||!names.has(node.name))return;
  for(const key of ['position','quaternion','scale']){
   const value=node[key];
   tracks.push({value,from:value.clone(),solved:value.clone(),rotation:key==='quaternion'});
  }
 });
 let elapsed=seconds,painted=false;
 function restore(){
  if(!painted)return;
  for(const track of tracks)track.value.copy(track.solved);
  painted=false;root.updateMatrixWorld(true);
 }
 return {
  start(){
   for(const track of tracks)track.from.copy(track.value);
   restore();elapsed=0;
  },
  restore,
  cancel(){restore();elapsed=seconds;},
  apply(delta){
   if(elapsed>=seconds)return;
   elapsed+=delta;
   if(elapsed>=seconds)return;
   const t=elapsed/seconds,weight=1-t*t*(3-2*t);
   for(const {value,solved,from,rotation} of tracks){
    solved.copy(value);
    if(rotation)value.slerp(from,weight);else value.lerp(from,weight);
   }
   painted=true;root.updateMatrixWorld(true);
  }
 };
}

// Use the trusted adapter's exact, finite clip commands. Its unrestricted
// cycle can enter a different stance, even during the last frame of a loop.
export function bindAnimationLoops(adapter,manifest,sources,root,physics){
 const loops=animationLoops(manifest);
 const {animations,cycle}=manifest.worldDelta;
 const ids=loops.flatMap(loop=>loop.members);
 if(!loops.length||new Set(loops.map(loop=>loop.id)).size!==loops.length||
    new Set(ids).size!==ids.length||ids.length!==animations.length||ids.length!==cycle.length)
  throw Error('Incomplete or ambiguous animation loop.');
 const durations=new Map(sources.map(({sourceAnimationId,parsed,clipName})=>{
  const matches=parsed.animations.filter(c=>c.name===clipName);
  const duration=matches[0]?.duration;
  if(matches.length!==1||!Number.isFinite(duration)||duration<=0)throw Error('Invalid animation duration.');
  return [sourceAnimationId,duration];
 }));
 const timelines=new Map();
 for(const loop of loops){
  let duration=0;
  const parts=loop.members.map(id=>{
   if(!durations.has(id))throw Error('Missing animation segment.');
   const start=duration;duration+=durations.get(id);
   return {id,start,end:duration};
  });
  timelines.set(loop.id,{id:loop.id,parts,duration});
 }
 const idle=animations.find(c=>c.clipName===manifest.animations?.idle)?.sourceAnimationId??cycle[0];
 const defaultLoopId=loops.find(loop=>loop.members.includes(idle)).id;
 const transition=loopTransition(root,manifest.worldDelta,physics);
 let selected=defaultLoopId,loop=null,part=null,time=0,paused=false;
 function playLoop(id){
  const next=timelines.get(id);
  if(!next)throw Error('Unknown animation loop.');
  if(loop)transition?.start();
  adapter.playClip(next.parts[0].id);
  transition?.apply(0);
  selected=id;loop=next;part=next.parts[0];time=0;paused=false;
 }
 function locate(seconds){
  return loop.parts.find(p=>seconds<p.end)??loop.parts.at(-1);
 }
 playLoop(defaultLoopId);
 return {
  loops,defaultLoopId,playLoop,
  get state(){
   const raw=adapter.state;
   return loop?{...raw,loopId:selected,time,duration:loop.duration,playing:!paused,cycle:true}:raw;
  },
  // Exact previews and package validation must still exercise each raw clip.
  playClip(id){transition?.cancel();adapter.playClip(id);loop=null;},
  playCycle(){playLoop(selected);},
  pause(){transition?.cancel();adapter.pause();paused=true;},
  seek(seconds){
   if(!loop)return adapter.seek(seconds);
   if(!Number.isFinite(seconds)||seconds<0||seconds>loop.duration)throw Error('Invalid loop time.');
   transition?.cancel();
   const next=locate(seconds);
   if(next!==part)adapter.playClip(next.id);
   adapter.seek(seconds-next.start);
   if(paused)adapter.pause();
   part=next;time=seconds;
  },
  update(delta,options){
   if(!loop||paused||options?.motionEnabled===false){
    transition?.cancel();return adapter.update(delta,options);
   }
   if(!Number.isFinite(delta)||delta<0)throw Error('Invalid frame delta.');
   const next=time+delta;
   if(next<part.end){
    transition?.restore();adapter.update(delta,options);time=next;transition?.apply(delta);return;
   }
   // Retain sub-frame time on a boundary. A long frame cannot iterate
   // indefinitely or expose an intermediate clip from a different loop.
   time=next%loop.duration;part=locate(time);
   transition?.start();
   adapter.playClip(part.id);
   adapter.update(time-part.start,options);
   transition?.apply(time-part.start);
  },
  get settings(){return adapter.settings;},
  setSettings(values){transition?.cancel();return adapter.setSettings(values);},
  suspend(){transition?.cancel();return adapter.suspend();},
  diagnostics(){return adapter.diagnostics?.();},
  dispose(){transition?.cancel();return adapter.dispose();}
 };
}

// A shuffled cycle avoids starving a clip and repeating at a cycle boundary.
export class ShuffleAnimations {
 constructor(random=Math.random){this.random=random;this.key='';this.bag=[];}
 next(names,previous=null){
  const key=JSON.stringify(names);if(key!==this.key){this.key=key;this.bag=[];}
  if(!names.length)return null;
  if(!this.bag.length){this.bag=[...names];for(let i=this.bag.length-1;i>0;i--){const j=Math.min(i,Math.max(0,Math.floor(this.random()*(i+1))));[this.bag[i],this.bag[j]]=[this.bag[j],this.bag[i]];}if(this.bag.length>1&&this.bag.at(-1)===previous)[this.bag[0],this.bag[this.bag.length-1]]=[this.bag.at(-1),this.bag[0]];}
  return this.bag.pop();
 }
}

// Local presentation only. This never drives speech, inference or audience truth.
export class AnimationPlaylist {
 constructor(value,{enabled=()=>true,random=Math.random}={}){
  this.value=value;this.enabled=enabled;this.shuffle=new ShuffleAnimations(random);this.current=null;this.remaining=0;this.fallbacks=new Map();this.retiring=[];this.transition=value.manifest.transitionSeconds??.2;
  for(const entry of value.manifest.animationLibrary??[])value.actions.get(entry.clip)?.setEffectiveWeight(1);
  for(const entry of value.manifest.animationLibrary??[])if(entry.blendMode==='additive')value.actions.get(entry.clip).blendMode=THREE.AdditiveAnimationBlendMode;
 }
 idleFallback(name){
  const idle=this.value.manifest.animations.idle;if(!idle||name===idle||!this.enabled(idle))return null;
  if(!this.fallbacks.has(name)){
   const base=this.value.actions.get(idle)?.getClip(),owned=new Set(this.value.actions.get(name).getClip().tracks.map(t=>t.name));
   const additive=this.value.manifest.animationLibrary?.find(item=>item.clip===name)?.blendMode==='additive';
   const tracks=base?.tracks.filter(t=>additive||!owned.has(t.name));
   this.fallbacks.set(name,tracks?.length?this.value.mixer.clipAction(new THREE.AnimationClip('fallback-'+name,base.duration,tracks)):null);
  }
  return this.fallbacks.get(name);
 }
 retire(action,immediate=false){if(!action)return;if(immediate||!this.transition)action.stop();else{action.fadeOut(this.transition);this.retiring.push({action,remaining:this.transition});}}
 choose(name){
  const previous=this.action,previousFallback=this.fallback;
  this.retire(previous,this.current&&!this.enabled(this.current));this.retire(previousFallback,!this.enabled(this.value.manifest.animations.idle));
  this.current=name;this.action=name?this.value.actions.get(name):null;this.fallback=name?this.idleFallback(name):null;
  for(const action of [this.action,this.fallback].filter(Boolean)){
   this.retiring=this.retiring.filter(item=>item.action!==action);
   action.reset().setEffectiveWeight(1).setEffectiveTimeScale(1);action.setLoop(action===this.fallback?THREE.LoopRepeat:THREE.LoopOnce,action===this.fallback?Infinity:1);action.clampWhenFinished=action===this.action;
   if(previous&&this.transition)action.fadeIn(this.transition);action.play();
  }
  this.remaining=this.action?Math.max(2,this.action.getClip().duration):0;
 }
 update(delta,{paused=false}={}){
  const names=(this.value.manifest.animationLibrary??[]).map(item=>item.clip).filter(name=>this.enabled(name));
  for(const [name,action]of this.value.actions)if(!this.enabled(name))action.stop();
  if(!this.enabled(this.value.manifest.animations.idle)){for(const action of this.fallbacks.values())action?.stop();this.fallback=null;}
  if(!names.length){this.choose(null);for(const item of this.retiring)item.action.stop();this.retiring=[];this.value.mixer.update(0);return;}
  if(this.current&&!names.includes(this.current)){this.choose(this.shuffle.next(names,this.current));}
  if(paused)return;
  const elapsed=Math.max(0,Number.isFinite(delta)?delta:0);
  for(const item of this.retiring){item.remaining-=elapsed;if(item.remaining<=0)item.action.stop();}this.retiring=this.retiring.filter(item=>item.remaining>0);
  this.remaining-=elapsed;if(!this.current||this.remaining<=0)this.choose(this.shuffle.next(names,this.current));
  // Re-enabling idle adds the missing body fallback without restarting the pose.
  if(!this.fallback){this.fallback=this.idleFallback(this.current);this.fallback?.reset().setLoop(THREE.LoopRepeat,Infinity).setEffectiveWeight(1).play();}
 }
 dispose(){this.action?.stop();this.fallback?.stop();for(const item of this.retiring)item.action.stop();for(const action of this.fallbacks.values())if(action){action.stop();this.value.mixer.uncacheAction(action.getClip());}this.fallbacks.clear();this.retiring=[];this.current=null;}
}
