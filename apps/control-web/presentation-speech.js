import {PropertyBinding} from 'three';

// Host-owned clock names; neither a manifest nor an incoming sample selects its host.
export const webSpeechClock='AudioContext.currentTime';
export const nativeSpeechClock='AVAudioPlayerNode.playerTime';

/** Data-only cue-to-pose mapping. Timing belongs to the active audio sample. */
export class SpeechMotion {
 constructor(root,clips,{cueSet,poses,transitionSeconds=.04}={}) {
  if(typeof cueSet!=='string'||!cueSet||cueSet.length>128||!poses||Array.isArray(poses)||typeof poses!=='object'||!Object.keys(poses).length||Object.keys(poses).length>32||!Number.isFinite(transitionSeconds)||transitionSeconds<0||transitionSeconds>.1)throw Error('Invalid speech mapping.');
  this.cueSet=cueSet;this.transitionSeconds=transitionSeconds;this.targets=new Map();this.poses=new Map();this.restCues=new Set();
  this.scope=null;this.previousOffset=null;this.cue=null;this.overlayApplied=false;
  const nodes=new Map();root.traverse(node=>{const values=nodes.get(node.name)??[];values.push(node);nodes.set(node.name,values);});
  for(const [cue,name] of Object.entries(poses)) {
   if(!/^[A-Za-z0-9_-]{1,32}$/.test(cue)||typeof name!=='string')throw Error('Invalid speech cue.');
   const matches=clips.filter(clip=>clip.name===name);if(matches.length!==1)throw Error('A speech pose is missing or ambiguous.');const clip=matches[0];
   if(!Number.isFinite(clip.duration)||clip.duration<=0||!clip.tracks.length||clip.tracks.length>192)throw Error('Invalid speech pose.');
   const pose=new Map();
   for(const track of clip.tracks) {
    const parsed=PropertyBinding.parseTrackName(track.name),property=parsed.propertyName,found=nodes.get(parsed.nodeName);
    if(parsed.objectName||parsed.propertyIndex!==undefined||!['position','quaternion','scale'].includes(property)||track.getValueSize()!==(property==='quaternion'?4:3)||pose.has(track.name)||track.values.some(value=>!Number.isFinite(value))||!track.times.length||track.times.length>2048||track.times.some((time,i)=>!Number.isFinite(time)||time<0||time>clip.duration||i>0&&time<=track.times[i-1]))throw Error('Unsupported speech track.');
    if(found?.length!==1)throw Error('A speech target is missing or ambiguous.');const node=found[0],values=track.createInterpolant().evaluate(clip.duration);if(values.some(value=>!Number.isFinite(value)))throw Error('Nonfinite speech pose.');const value=node[property].clone().fromArray(values);
    if(property==='quaternion'){if(value.length()<.001)throw Error('Invalid speech rotation.');value.normalize();}
    this.targets.set(track.name,{node,property});pose.set(track.name,value);
   }
   this.poses.set(cue,pose);
  }
  if(new Set([...this.targets.values()].map(x=>x.node)).size>64)throw Error('Speech target bound exceeded.');
  this.tracks=[...this.targets.keys()];
  // Sparse poses reset their other owned targets to the authored neutral pose.
  for(const target of this.targets.values()){
   const neutral=target.node[target.property];
   target.neutral=neutral.clone();target.saved=neutral.clone();target.from=neutral.clone();target.raw=neutral.clone();
  }
  for(const [cue,pose] of this.poses){
   let atRest=true;
   for(const [name,target] of this.targets){
    if(!pose.has(name))pose.set(name,target.neutral);
    if(!pose.get(name).equals(target.neutral))atRest=false;
   }
   if(atRest)this.restCues.add(cue);
  }
 }
 accepts(track){return track?.cueSet===this.cueSet&&Array.isArray(track.cues)&&track.cues.length>0&&track.cues.every(cue=>this.poses.has(cue.cue));}
 restore(){
  if(!this.overlayApplied)return;
  for(const {node,property,saved} of this.targets.values())node[property].copy(saved);
  this.overlayApplied=false;
 }
 beginFrame(){this.restore();}
 reset(){this.restore();this.scope=null;this.previousOffset=null;this.cue=null;}
 apply(sample,strength=1,settings,expectedClock=webSpeechClock){
  if(this.overlayApplied)throw Error('Speech motion requires beginFrame before another application.');
  // Existing PCM/1 samples without an explicit rate use their fixed wire
  // rate. An explicitly incompatible clock is never inferred from the mixer.
  const rate=sample?.sampleRateHz===undefined?48000:sample.sampleRateHz;
  const epoch=sample?.playbackEpoch??0;
  if(!sample?.playing||sample.muted||![16000,24000,48000].includes(rate)||
     !Number.isSafeInteger(epoch)||epoch<0||!Number.isFinite(strength)||strength<0||strength>1||(expectedClock!==webSpeechClock&&expectedClock!==nativeSpeechClock)||sample.clock!==expectedClock||sample.cueSet!==this.cueSet||!this.poses.has(sample.viseme)||!Number.isSafeInteger(sample.sampleOffset)||sample.sampleOffset<0||typeof sample.trace!=='string'||!sample.trace||typeof sample.segmentId!=='string'||!sample.segmentId){this.reset();return false;}
  const sameOutput=this.clockTrace===sample.trace&&this.outputOwner===sample.outputOwner;
  if(sameOutput&&epoch<this.playbackEpoch)return false;
  const fresh=!sameOutput||epoch!==this.playbackEpoch||this.rate!==rate||
    this.scope!==sample.trace||this.segment!==sample.segmentId||sample.sampleOffset<this.previousOffset;
  this.clockTrace=sample.trace;this.outputOwner=sample.outputOwner;
  this.rate=rate;this.playbackEpoch=epoch;
  if(fresh||this.cue!==sample.viseme){
   for(const target of this.targets.values()){
    const start=fresh?(settings?target.neutral:target.node[target.property]):target.raw;
    target.from.copy(start);
   }
   this.scope=sample.trace;this.segment=sample.segmentId;this.cue=sample.viseme;this.startedOffset=Number.isSafeInteger(sample.cueStartSample)&&sample.cueStartSample>=0&&sample.cueStartSample<=sample.sampleOffset
    ? sample.cueStartSample:sample.sampleOffset;
  }
  this.previousOffset=sample.sampleOffset;
  const responseMs=settings?(this.restCues.has(this.cue)?settings.releaseMs:settings.attackMs):0;
  // Amplitude smoothing can be longer. Schema 1.3 pose transitions have
  // their own upper bound, evaluated on the current segment's sample clock.
  const duration=Math.round(rate*Math.min(.1,Math.max(this.transitionSeconds,responseMs/1000)));
  const weight=duration?Math.min(1,(sample.sampleOffset-this.startedOffset)/duration):1,pose=this.poses.get(this.cue);
  for(const [name,{node,property,neutral,saved,from,raw}] of this.targets){
   const transform=node[property];saved.copy(transform);raw.copy(from);transform.copy(neutral);
   if(property==='quaternion'){raw.slerp(pose.get(name),weight);transform.slerp(raw,strength);}
   else{raw.lerp(pose.get(name),weight);transform.lerp(raw,strength);}
  }
  this.overlayApplied=true;
  return true;
 }
}
