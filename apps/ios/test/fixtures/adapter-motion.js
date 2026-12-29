// Synthetic test-only adapter for a single named GLB track. It is never
// registered with the application. Packaging requires a separate host pin.
export const contract='world-delta.v1';
export function createPresentationAdapter({THREE,targetRoot,animationSources,worldDelta}){
 const mixer=new THREE.AnimationMixer(targetRoot);
 const state={clipId:null};
 let suspended=false,disposed=false,active;
 function playClip(id){
  if(disposed)throw Error('Disposed motion');
  const entry=animationSources.find(x=>x.sourceAnimationId===id);
  const clip=entry?.parsed.animations.find(x=>x.name===entry.clipName);
  if(!clip)throw Error('Missing external clip');
  active?.stop();
  active=mixer.clipAction(clip);
  active.clampWhenFinished=true;
  active.setLoop(THREE.LoopOnce,1).reset().play();
  suspended=false;state.clipId=id;
 }
 function playCycle(){playClip(worldDelta.cycle[0]);}
 playCycle();
 return {state,playClip,playCycle,
  pause(){suspended=true;},suspend(){suspended=true;},
  setSettings(){if(disposed)throw Error('Disposed motion');},
  seek(seconds){if(!disposed)mixer.setTime(seconds);},
  update(delta,{motionEnabled}){if(motionEnabled&&!suspended&&!disposed)mixer.update(delta);},
  dispose(){if(disposed)throw Error('Disposed twice');disposed=true;mixer.stopAllAction();mixer.uncacheRoot(targetRoot);}
 };
}
