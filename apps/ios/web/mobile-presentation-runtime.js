import {prepareMobileAppearance} from './mobile-appearance-transition.js';
import {PresentationRuntime} from '../../control-web/presentation-runtime.js';
import {MobileViewMotion} from './mobile-view-motion.js';
import {DragRotation} from '../../control-web/presentation-motion.js';
import {nativeSpeechClock} from '../../control-web/presentation-speech.js';
import {adjustMobileView,defaultView,findBodyAnchor,frameMobileCamera} from './mobile-camera.js';

export class MobilePresentationRuntime extends PresentationRuntime {
 get speechClock(){return nativeSpeechClock;}
 constructor(canvas,options){
  super(canvas,options);this.view=defaultView();this.rotationInput=new DragRotation();this.onViewChanged=options.onViewChanged??(()=>{});this.onViewReset=options.onViewReset??(()=>{});
  this.cancelGestures=options.cancelGestures;
  this.onVisibility=()=>{if(document.hidden)this.suspendView();else this.last=performance.now();};document.addEventListener('visibilitychange',this.onVisibility);
  this.frame(this.current);
 }
 prepare(item,signal){return prepareMobileAppearance(this,item,signal,(next,abort)=>super.prepare(next,abort));}
 commit(value){
  if(value===this.current)return;
  this.cancelGestures?.();this.cancelTurn();
  if(!value.motionAnchor&&this.currentItem?.mobileView!=='authored')value.motionAnchor=findBodyAnchor(value);
  // The shared commit restores the prior camera and view if the first draw fails.
  super.commit(value);
  this.viewMotion=null;
 }
 frame(value){if(!value)return;if(value.id==='neutral')return super.frame(value);this.view??=defaultView();this.motionAnchorAt=frameMobileCamera(this.camera,value,this.view,this.currentItem?.mobileView==='authored');}
 cancelTurn(){this.rotationInput?.clear();}
 advanceView(delta){
  if(this.reducedMotion.matches){this.cancelTurn();this.viewMotion=null;return;}
  const step=this.rotationInput?.step(delta);
  if(step)this.adjustView(step);
 }
 adjustView(change,{drag=false}={}){
  const value=this.current;
  if(this.disposed||this.contextLost||!value)return false;
  if(drag&&!this.reducedMotion.matches){this.rotationInput.add(this.view,change);return true;}
  const before={...this.view};
  if(!adjustMobileView(this.view,change))return false;
  if(value.adapter&&value.mobileFrameBounds&&!this.reducedMotion.matches&&
     ['panX','panY','yaw','pitch'].some(key=>this.view[key]!==before[key])){
   this.viewMotion??=new MobileViewMotion(value.mobileFrameBounds.box,before,this.camera);
  }
  this.frame(value);this.onViewChanged?.();return true;
 }
 updateAdapter(value,delta,motionEnabled){
  if(!motionEnabled)this.viewMotion=null;
  if(this.viewMotion)return this.viewMotion.update(value,this.view,this.camera,delta);
  value.adapter.update(delta,{motionEnabled});
 }
 suspendView(){
  this.cancelGestures?.();this.cancelTurn();this.viewMotion=null;
  this.current?.adapter?.suspend();
 }
 resetView(){
  if(this.disposed||this.contextLost||!this.current)return false;
  this.suspendView();this.view=defaultView();this.frame(this.current);this.onViewReset?.();return true;
 }
 setPhysicsSettings(values){
  const applied=super.setPhysicsSettings(values);
  if(applied)this.viewMotion=null;
  return applied;
 }
 motionAction(kind,arg){
  const applied=super.motionAction(kind,arg);
  if(applied&&kind!=='cycle')this.viewMotion=null;
  return applied;
 }
 pause(){this.cancelGestures?.();this.cancelTurn();this.viewMotion=null;super.pause();}
 dispose(){if(this.onVisibility)document.removeEventListener('visibilitychange',this.onVisibility);super.dispose();}
}
