import * as THREE from 'three';

// The phone orbits the camera, so a stationary rig normally produces no
// velocity in the world-space spring solver. Express the rig in the original
// camera's frame during the solve only. All joints and colliders move together.
// Zoom, aspect changes, auto-fit and animated camera tracking are not impulses.
export class MobileViewMotion {
 constructor(bounds,view,camera){
  const height=bounds.max.y-bounds.min.y;
  // Tilt about the upper torso to keep a short peek from swinging the
  // head around a hip-height pivot.
  this.center=bounds.getCenter(new THREE.Vector3());
  this.center.y=bounds.min.y+height*.76;
  // A screen-width drag can pan an entire body height. Couple a fraction
  // of that travel so normal drags don't immediately hit the joint limits.
  this.travel=height*.07;
  this.origin={...view};
  this.orientation=camera.quaternion.clone();
  this.rotation=new THREE.Quaternion();
  this.offset=new THREE.Vector3();
  this.pivot=new THREE.Vector3();
  this.transform=new THREE.Matrix4();
  this.saved=new THREE.Matrix4();
 }
 update({root,adapter},view,camera,delta){
  // A fixed simulation frame between ticks lets the existing integrator
  // respond to distance per unit time, including a stop or reversal.
  const rotation=this.rotation.copy(camera.quaternion).invert().premultiply(this.orientation);
  const offset=this.offset.set(this.origin.panX-view.panX,this.origin.panY-view.panY,0)
   .multiplyScalar(this.travel).applyQuaternion(this.orientation);
  const transform=this.transform.makeRotationFromQuaternion(rotation);
  offset.add(this.center).sub(this.pivot.copy(this.center).applyQuaternion(rotation));
  transform.setPosition(offset);

  // Never change the local rest pose used to bind a new clip. Restore world
  // matrices before evaluating face, speech, camera tracking or drawing.
  root.updateWorldMatrix(true,false);
  const automatic=root.matrixWorldAutoUpdate;
  this.saved.copy(root.matrixWorld);
  try{
   root.matrixWorldAutoUpdate=false;
   root.matrixWorld.premultiply(transform);
   root.updateMatrixWorld(true);
   adapter.update(delta,{motionEnabled:true});
  }finally{
   root.matrixWorldAutoUpdate=automatic;
   root.matrixWorld.copy(this.saved);
   root.updateMatrixWorld(true);
  }
 }
}
