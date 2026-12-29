/** A read-only preview of the endpoint's effective appearance. It reuses the
 * conversation renderer and paired playback clock without saving a selection. */
export class AcknowledgmentPresentation {
 constructor({anchor,api,context,playback,onFailure=()=>{},embedded=false}){
  Object.assign(this,{api,context,playback,onFailure,embedded});this.epoch=0;
  this.stage=document.createElement('div');this.stage.className='acknowledgment-preview';this.stage.hidden=true;
  this.stage.innerHTML='<canvas aria-label="Acknowledgment appearance preview"></canvas><span class="acknowledgment-preview-state">Preview</span>';anchor.append(this.stage);
 }
 active(){return (this.embedded?this.embedded.current():location.hash==='#voice')&&!document.hidden&&!!window.lifestreamAuth?.session&&document.documentElement.dataset.audienceProtected!=='true';}
 scope(){const c=this.context();return JSON.stringify([c?.assistantId,c?.profileId,c?.profileRevision,c?.relationship?.relationshipId]);}
 ownerCurrent(owner){return this.active()&&owner?.auth===window.lifestreamAuth&&owner.session===owner.auth.session&&owner.scope===this.scope();}
 mapped(){const r=this.runtime;return this.ownerCurrent(this.owner)&&r?.disposed===false&&!r.renderer.getContext().isContextLost()&&r.current?.id===this.owner.id&&r.current?.digest===this.owner.digest&&Object.keys(r.acknowledgmentMapping?.()??{}).length>0;}
 cancel(){this.epoch++;this.pending?.abort();this.pending=null;this.runtime?.current?.speechMotion?.reset();this.runtime?.applyState('idle');}
 dispose(){this.cancel();this.runtime?.dispose();this.runtime=null;this.key=null;this.owner=null;this.stage.hidden=true;}
 accepts(track){return this.mapped()&&this.runtime.acceptsAcknowledgmentTrack?.(track)===true;}
 async prepare(){
  this.cancel();const ticket=this.epoch,controller=this.pending=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);let prepared,renderer;const auth=window.lifestreamAuth,owner={auth,session:auth?.session,scope:this.scope()};
  const current=()=>{controller.signal.throwIfAborted();if(ticket!==this.epoch||!this.ownerCurrent(owner))throw new DOMException('Preview cancelled.','AbortError');};
  try{
   current();const value=await this.api('/api/runtime/v1/presentation',{signal:controller.signal});current();
   const selected=value.selection?.override??value.selection?.default;
   if(!selected)throw Error('No selected appearance. Choose Preview audio only, or apply a compatible appearance in Conversation.');
   const item=[value.neutral,...value.packages].find(x=>x.id===selected.id&&x.digest===selected.digest);
   if(!item||!value.endpointId||!this.context()?.assistantId)throw Error('The selected appearance is unavailable. Choose Preview audio only, or apply a compatible appearance in Conversation.');
   Object.assign(owner,{id:item.id,digest:item.digest,assistantId:this.context().assistantId,endpointId:value.endpointId});
   if(document.documentElement.dataset.audienceProtected==='true')throw Error('Private appearance preview requires a current private audience.');
   const key=JSON.stringify([this.context()?.assistantId,value.endpointId,item.id,item.digest]);
   if(this.key===key&&this.mapped())return true;
   const {PresentationRuntime}=await import('/daily/owners/presentation-runtime.js');current();
   this.runtime?.dispose();this.runtime=null;this.key=null;this.owner=owner;
   // A fresh canvas also recovers from a previous graphics-context loss.
   const old=this.stage.querySelector('canvas'),canvas=old.cloneNode(false);old.replaceWith(canvas);this.stage.hidden=false;
   renderer=this.runtime=new PresentationRuntime(canvas,{playback:this.playback,identity:()=>this.ownerCurrent(owner)&&this.owner===owner?{assistantId:owner.assistantId,endpointId:owner.endpointId}:null,onFailure:message=>{this.dispose();this.onFailure(message);}});
   prepared=await renderer.prepare(item,controller.signal);current();renderer.commit(prepared);prepared=null;await Promise.resolve();current();
   if(!this.mapped())throw Error('The selected appearance has no compatible timed mouth mapping. Choose Preview audio only, or apply a compatible appearance in Conversation.');
   this.key=key;return true;
  }catch(error){if(ticket===this.epoch)this.dispose();throw error;}
  finally{if(prepared)renderer?.release(prepared);clearTimeout(timer);if(this.pending===controller)this.pending=null;}
 }
}
