import {Matrix3,Matrix4,Quaternion,Vector3} from 'three';
import {createPlotPhysics} from './plotphysics-solver.js';
import {defaultPhysicsSettings} from './presentation-physics-preferences.js';

// Only two explicitly declared joints are eligible. Some rigs put both
// pivots on the sternum, so use their distinct tips to identify the sides.
function pairFor(root,profile,yaw){
 const names=profile?.softBones;
 if(!Array.isArray(names)||names.length!==2||new Set(names).size!==2)return null;
 const pair=[];
 root.traverse(node=>{if(node.isBone&&names.includes(node.name))pair.push(node);});
 if(pair.length!==2||pair[0].name===pair[1].name||pair.some(n=>!n.parent))return null;
 const ancestors=new Set();
 for(let n=pair[0].parent;n;n=n.parent)ancestors.add(n);
 let chest=pair[1].parent;
 while(chest&&!ancestors.has(chest))chest=chest.parent;
 if(!chest||pair[0].getObjectById(pair[1].id)||pair[1].getObjectById(pair[0].id))return null;
 root.updateWorldMatrix(true,true);
 const axis=new Vector3(1,0,0).applyAxisAngle(new Vector3(0,1,0),yaw);
 const up=new Vector3(0,1,0);
 const side=pair[0].getWorldPosition(new Vector3()).sub(pair[1].getWorldPosition(new Vector3()));
 if(side.length()<.001){
  const ends=pair.map(n=>n.children.filter(c=>c.isBone&&c.position.lengthSq()>1e-10));
  if(ends.some(list=>list.length!==1))return null;
  ends[0][0].getWorldPosition(side).sub(ends[1][0].getWorldPosition(new Vector3()));
 }
 if(!(side.length()>.001)||Math.abs(side.normalize().y)>.5)return null;
 side.y=0;side.normalize();
 if(!(Math.abs(side.dot(axis))>.5))return null;
 if(side.dot(axis)<0){pair.reverse();side.negate();}
 // Calibrate once, before user input. Preserve the common ancestor's
 // animated orientation and the temporary gesture transform during a step.
 const basis=new Matrix4().makeBasis(side,up,new Vector3().crossVectors(side,up));
 const localBasis=chest.getWorldQuaternion(new Quaternion()).invert().multiply(new Quaternion().setFromRotationMatrix(basis));
 return {pair,chest,localBasis};
}

// PlotPhysics's Combined model returns a displacement in a local, metre-
// based frame. One side reads the mirrored frame. Convert the two offsets
// back into parent space before touching either joint.
function displacement({pair,chest,localBasis}){
 const origin=new Vector3(),rotation=new Quaternion(),matrix=new Matrix3(),frame=new Matrix4();
 const inverse=new Matrix3(),other=new Vector3();
 const nodes=pair.map((joint,i)=>({
  joint,base:new Vector3(),delta:new Vector3(),side:i===0?1:-1,solver:createPlotPhysics(i===0?1:-1)
 }));
 let painted=false,primed=false;
 function restore(){
  if(!painted)return;
  for(const n of nodes){
   n.joint.position.copy(n.base);
   n.joint.updateMatrix();n.joint.updateMatrixWorld(true);
  }
  painted=false;
 }
 function step(dt,intensity){
  pair[0].getWorldPosition(origin).add(pair[1].getWorldPosition(other)).multiplyScalar(.5);
  chest.getWorldQuaternion(rotation).multiply(localBasis).normalize();
  const p=origin.toArray(),r=matrix.setFromMatrix4(frame.makeRotationFromQuaternion(rotation)).transpose().toArray();
  if(!p.every(Number.isFinite)||!r.every(Number.isFinite))throw Error('Invalid physics frame.');
  for(const n of nodes){
   if(!primed)n.solver.reset(p,r);
   // The approved profile has no arm driver. Use the upstream neutral input.
   const [x,y,z]=n.solver.frame(p,r,dt);
   n.delta.set(n.side*x,y,z).applyQuaternion(rotation).multiplyScalar(intensity);
   if(!Number.isFinite(n.delta.lengthSq()))throw Error('Invalid physics displacement.');
   inverse.setFromMatrix4(n.joint.parent.matrixWorld);
   if(!(Math.abs(inverse.determinant())>1e-12))throw Error('Invalid physics transform.');
   // Keep a discontinuity or extreme user gesture within 8 cm in the
   // metre-based display frame, before converting to local rig units.
   n.delta.clampLength(0,.08).applyMatrix3(inverse.invert());
   if(!Number.isFinite(n.delta.lengthSq()))throw Error('Invalid local displacement.');
   n.base.copy(n.joint.position);
  }
  primed=painted=true;
  for(const n of nodes){
   n.joint.position.add(n.delta);
   n.joint.updateMatrix();n.joint.updateMatrixWorld(true);
  }
 }
 return {restore,step,reset(){restore();primed=false;}};
}

// This wrapper belongs to Daily only. Native hair and collision stay live.
// The two solvers never drive the same soft joints in the same frame.
export function installWebPhysics(model,profile){
 const base=model.adapter;
 if(!base)return false;
 const rig=pairFor(model.root,profile,model.manifest.framing?.yaw??0);
 if(!rig)return false;
 let active=null,failed=false,disposed=false;
 let settings={...defaultPhysicsSettings(),...base.settings};
 function select(name){
  if(disposed||!['current','plotphysics'].includes(name))return false;
  if((name==='plotphysics')===!!active)return true;
  const next=name==='plotphysics'?displacement(rig):null;
  active?.reset();
  base.setSettings(next?{...settings,soft:false}:settings);
  active=next;failed=false;return true;
 }
 const resetBefore=method=>(...args)=>{active?.reset();return base[method](...args);};
 model.adapter={
  loops:base.loops,defaultLoopId:base.defaultLoopId,
  get state(){return base.state;},
  get settings(){return {...settings};},
  get solver(){return active?'plotphysics':'current';},
  get solverFailed(){return failed;},
  selectSolver:select,
  setSettings(values){
   const next={...settings,...values};
   active?.reset();
   base.setSettings(active?{...next,soft:false}:next);
   settings=next;
  },
  playLoop:resetBefore('playLoop'),playClip:resetBefore('playClip'),playCycle:resetBefore('playCycle'),
  suspend:resetBefore('suspend'),seek:resetBefore('seek'),pause:resetBefore('pause'),
  diagnostics:()=>base.diagnostics?.(),
  update(delta,options){
   active?.restore();
   base.update(delta,options);
   if(!active)return;
   if(!settings.soft||!(settings.softIntensity>0)||options?.motionEnabled===false||
      base.state.playing===false||!(delta>0&&delta<=.1)){
    active.reset();return;
   }
   try{active.step(delta,settings.softIntensity);}
   catch{
    select('current');failed=true;
   }
  },
  dispose(){if(disposed)return;disposed=true;active?.reset();active=null;base.dispose();}
 };
 return true;
}
