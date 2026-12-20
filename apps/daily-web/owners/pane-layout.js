import {createPaneGeometryController} from './pane-geometry.js';

// This adapter only projects the original preference owner onto existing nodes.
export function installDailyPaneLayout({preferences,scope,geometry,resizeWidth,normalize,defaults,focusVisible,onModeChange=()=>{},onViewChange=()=>{},document:doc=globalThis.document,window:win=globalThis.window}){
 const shell=doc.querySelector('.daily-shell'),navigation=doc.getElementById('navigation'),conversation=doc.getElementById('conversation'),activity=doc.getElementById('activity');
 const separators={sidebarWidth:doc.getElementById('navigation-resize'),activityWidth:doc.getElementById('activity-resize')};
 const restore=doc.getElementById('show-activity'),hide=doc.getElementById('hide-activity'),reset=doc.getElementById('reset-layout'),closer=doc.getElementById('close-nav');
 let disposed=false,mode=null,pointer=null,controller;
 const releasePointer=()=>{const saved=pointer;pointer=null;if(saved)try{if(saved.node.hasPointerCapture?.(saved.id))saved.node.releasePointerCapture(saved.id);}catch{/* A retired pointer cannot keep a gesture alive. */}};
 const render=view=>{
  if(disposed)return;
  if(!controller?.dragging)releasePointer();
  const focused=doc.activeElement;
  if(!view.bindingAvailable||!view.activityExpanded)shell.classList.remove('show-activity','activity-expanded');
  const maximized=shell.classList.contains('activity-expanded')&&view.activityExpanded;
  const sidebar=view.navigationExpanded?view.sidebarWidth:64;
  shell.dataset.paneMode=view.mode;shell.dataset.activityVisible=String(view.activityExpanded);shell.classList.toggle('navigation-collapsed',!view.navigationExpanded);
  shell.style.gridTemplateColumns=maximized?`${sidebar}px minmax(0,1fr)`:`${sidebar}px ${view.separators.sidebarWidth.enabled?8:0}px minmax(0,1fr) ${view.separators.activityWidth.enabled?8:0}px ${view.activityExpanded?view.activityWidth:0}px`;
  navigation.style.gridColumn='1';conversation.style.gridColumn='3';activity.style.gridColumn=maximized?'2':'5';
  for(const [name,node] of Object.entries(separators)){
   const state=view.separators[name],enabled=state.enabled&&!maximized;node.hidden=!enabled;node.tabIndex=enabled?0:-1;node.setAttribute('aria-disabled',String(!enabled));node.setAttribute('aria-valuenow',String(Math.round(state.value)));
   if(state.min!==undefined){node.setAttribute('aria-valuemin',String(Math.round(state.min)));node.setAttribute('aria-valuemax',String(Math.round(state.max)));}node.style.gridColumn=name==='sidebarWidth'?'2':'4';
  }
  hide.disabled=reset.disabled=!view.bindingAvailable;
  closer.setAttribute('aria-label',view.mode!=='split'?'Open or close navigation':view.navigationExpanded?'Collapse navigation':'Expand navigation');
  if(mode!==view.mode){mode=view.mode;onModeChange(view.mode);}
  const activityOnly=view.activityExpanded&&(maximized||view.mode==='single'&&shell.classList.contains('show-activity'));
  const hiddenSeparator=Object.values(separators).some(node=>node===focused&&node.hidden);
  if(hiddenSeparator||activity.contains(focused)&&(!view.activityExpanded||view.mode==='single'&&!activityOnly)||conversation.contains(focused)&&activityOnly||navigation.contains(focused)&&focused?.getClientRects().length===0)
   focusVisible(activityOnly?[doc.querySelector('[data-tab][aria-selected="true"]'),doc.getElementById('back-conversation')]:[doc.getElementById('room-message'),restore,doc.getElementById('open-nav')]);
  onViewChange(view);
 };
 controller=createPaneGeometryController({preferences,scope,viewportWidth:()=>win.innerWidth,geometry,resizeWidth,normalize,defaults,onChange:render});
 const reflow=()=>{controller.cancel();releasePointer();return controller.refresh();};
 const invalidate=()=>{shell.classList.remove('show-activity','activity-expanded');return reflow();};
 const handlers=[];const on=(node,name,fn)=>{node.addEventListener(name,fn);handlers.push(()=>node.removeEventListener(name,fn));};
 for(const [name,node] of Object.entries(separators)){
  on(node,'keydown',event=>{const result=controller.key(name,event.key);if(result.handled)event.preventDefault();});
  on(node,'pointerdown',event=>{if(!controller.beginDrag(name,event))return;event.preventDefault();pointer={node,id:event.pointerId};try{node.setPointerCapture(event.pointerId);}catch{invalidate();}});
  on(node,'pointermove',event=>{if(!pointer||pointer.node!==node||pointer.id!==event.pointerId)return;controller.moveDrag(event);if(!controller.dragging)releasePointer();});
  on(node,'pointerup',event=>{if(pointer?.node===node&&pointer.id===event.pointerId){controller.endDrag(event);releasePointer();}});
  for(const type of ['pointercancel','lostpointercapture'])on(node,type,()=>invalidate());
 }
 const events=['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience'];
 for(const name of events)on(win,name,invalidate);on(win,'resize',reflow);on(win,'blur',reflow);on(doc,'visibilitychange',()=>doc.hidden?invalidate():reflow());
 controller.refresh();
 return {read:controller.read,refresh:controller.refresh,invalidate,
  toggleNavigation(){const view=controller.read();return controller.setPaneExpanded('navigation',!view.navigationExpanded);},
  showActivity(){const view=controller.read();if(!view.activityExpanded&&!controller.setPaneExpanded('activity',true))return false;shell.classList.add('show-activity');controller.refresh();if(controller.read().mode==='single')focusVisible([doc.querySelector('[data-tab][aria-selected="true"]'),doc.getElementById('back-conversation')]);return true;},
  hideActivity(){if(!controller.setPaneExpanded('activity',false))return false;shell.classList.remove('show-activity','activity-expanded');controller.refresh();restore.focus();return true;},
  reset(){const accepted=controller.resetLayout();if(accepted){shell.classList.remove('show-activity','activity-expanded');controller.refresh();reset.focus();}return accepted;},
  dispose(){if(disposed)return;disposed=true;controller.dispose();releasePointer();for(const stop of handlers)stop();}};
}
