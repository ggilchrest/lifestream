import {installDesktopViewer} from '/daily/owners/desktop-viewer.js';
const views=[['assistant','Assistant'],['browser','Browser'],['desktop','Desktop'],['bizhawk','BizHawk']];
let mountedCount=0;
const identifier=value=>typeof value==='string'&&value.length>0&&value.length<=256;
function binding(value){
 if(!value||value.protected===true||value.privateAllowed===false||!['actorId','effectiveUserId','authenticatedSessionId','contextRef'].every(key=>identifier(value[key]))||!['generation','authorityRevision'].every(key=>Number.isSafeInteger(value[key])&&value[key]>=0)||!['assistantId','conversationId','endpointId'].every(key=>value[key]===null||identifier(value[key])))return null;
 return Object.fromEntries(['actorId','effectiveUserId','authenticatedSessionId','contextRef','generation','authorityRevision','assistantId','conversationId','endpointId'].map(key=>[key,value[key]]));
}

/** Activity views consume authorized producing owners; local tabs never
 * manufacture a hosted session or grant control. */
export function installActivityWorkspace({anchor,fullscreenAnchor=anchor,scope,presentation,api=null,onExpanded=()=>{},document:doc=document,window:win=window}){
 const prefix='activity-workspace-'+(++mountedCount),previousTitle=anchor.querySelector('h2')?.id;
 let disposed=false,generation=0,scopeKey=null,selected='assistant',visible=true,expanded=false,request=null,ownedFullscreen=false,exitPromise=null,restoreFocus=null,invalidating=false,rendering=false,displayVisible=null,notice='';
 const tabs=new Map(),panels=new Map(),instances=new Map();let desktop=null,remoteRefreshKey=null,unsubscribeDesktop=null;
 const make=(tag,text)=>{const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
 if(doc.head&&!doc.head.querySelector('[data-activity-workspace-style]')){const css=make('link');css.rel='stylesheet';css.href=new URL('./activity-workspace.css',import.meta.url).href;css.dataset.activityWorkspaceStyle='';doc.head.append(css);}
 const root=make('section');root.className='activity-workspace';root.setAttribute('aria-label','Activity workspace');
 const title=make('h2','Activity');title.id=previousTitle||prefix+'-title';title.tabIndex=-1;
 const toolbar=make('div');toolbar.className='activity-workspace-toolbar';
 const expand=make('button','Expand activity'),fullscreen=make('button','Enter fullscreen'),fit=make('button','Fit display'),reset=make('button','Reset framing'),back=make('a','Return to Conversation');
 for(const control of [expand,fullscreen,fit,reset])control.type='button';back.href='#conversation';
 toolbar.append(expand,fullscreen,fit,reset,back);
 const tablist=make('div');tablist.className='activity-workspace-tabs';tablist.setAttribute('role','tablist');tablist.setAttribute('aria-label','Activity views');
 const status=make('p');status.className='activity-workspace-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 for(const [id,label]of views){const tab=make('button',label);tab.type='button';tab.id=prefix+'-tab-'+id;tab.dataset.activityTab=id;tab.setAttribute('role','tab');tab.setAttribute('aria-controls',prefix+'-panel-'+id);tablist.append(tab);tabs.set(id,tab);
  const panel=make('section');panel.id=prefix+'-panel-'+id;panel.dataset.activityPanel=id;panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',tab.id);panel.tabIndex=0;panel.hidden=true;
  const labelNode=make('label','Activity instance'),selector=make('select');selector.setAttribute('aria-label',label+' instance');selector.disabled=true;labelNode.append(selector);panel.append(labelNode);instances.set(id,selector);
  if(id!=='assistant'){const unavailable=make('p',label+' is not configured. No authorized '+label+' output or activity instances are available in this workspace.');unavailable.dataset.activityUnavailable=id;const empty=make('p','Control owner: unavailable. Stream freshness: no authorized stream. Conversation remains usable; opening this tab starts no application and transfers no control.');empty.dataset.activityEmpty=id;panel.append(unavailable,empty);}
  panels.set(id,panel);
 }
 const displayHost=make('div');displayHost.className='activity-assistant-display';displayHost.dataset.activityAssistantDisplay='';panels.get('assistant').append(displayHost);
 const description=make('p');description.dataset.activityPresentationStatus='';panels.get('assistant').append(description);
 const appearance=make('a','Appearance settings');appearance.href='#appearance';panels.get('assistant').append(appearance);
 root.append(title,tablist,toolbar,status,...panels.values());anchor.replaceChildren(root);
 // Move exactly the existing stage. No renderer or playback owner is created.
 presentation?.mountDisplay?.(displayHost);
 const current=ticket=>!disposed&&ticket.generation===generation&&ticket.key===scopeKey&&ticket.key===JSON.stringify(binding(scope()));
 const focusBack=()=>{if(restoreFocus?.isConnected&&!restoreFocus.disabled&&binding(scope()))restoreFocus.focus();restoreFocus=null;};
 const leaveFullscreen=()=>{if(doc.fullscreenElement!==fullscreenAnchor)return Promise.resolve();if(exitPromise)return exitPromise;try{exitPromise=Promise.resolve(doc.exitFullscreen?.()).catch(()=>{}).finally(()=>{exitPromise=null;});return exitPromise;}catch{return Promise.resolve();}};
 const setExpanded=(value,notify=true)=>{const changed=expanded!==!!value;expanded=!!value;root.dataset.expanded=String(expanded);expand.textContent=expanded?'Restore activity size':'Expand activity';expand.setAttribute('aria-expanded',String(expanded));if(notify&&changed)onExpanded(expanded);};
 const render=()=>{if(disposed||rendering||invalidating)return;rendering=true;try{const admitted=binding(scope()),allowed=!!admitted,assistantAvailable=allowed&&!!admitted.assistantId;
  for(const [id,tab]of tabs){tab.tabIndex=id===selected?0:-1;tab.setAttribute('aria-selected',String(id===selected));panels.get(id).hidden=!allowed||id!==selected;const option=make('option',id==='assistant'&&assistantAvailable?'Current Assistant display':'No authorized activity instances');option.value=id==='assistant'&&assistantAvailable?admitted.assistantId:'';instances.get(id).replaceChildren(option);
   if(id!=='assistant'&&desktop){const remote=desktop.snapshot(),kind=id==='bizhawk'?'game':id;const choices=remote.sessions.flatMap(item=>item.surfaces.filter(entry=>entry.kind===kind).map(entry=>({item,entry})));for(const {item,entry}of choices){const choice=make('option',entry.title+' · '+entry.availability);choice.value=item.sessionId+'/'+entry.surfaceId;instances.get(id).append(choice);}instances.get(id).disabled=!allowed||!choices.length||remote.busy||!!remote.pending;instances.get(id).value=remote.surface?.kind===kind?remote.session.sessionId+'/'+remote.surface.surfaceId:'';const missing=panels.get(id).querySelector('[data-activity-unavailable]');missing.hidden=choices.length>0;panels.get(id).querySelector('[data-activity-empty]').hidden=choices.length>0;}
  }
  if(desktop){if(selected!=='assistant')desktop.mountTo(panels.get(selected));const remote=desktop.snapshot(),kind=selected==='bizhawk'?'game':selected;desktop.setVisible(allowed&&selected!=='assistant'&&visible&&!doc.hidden&&(!remote.surface||remote.surface.kind===kind));}

  displayHost.hidden=!assistantAvailable;const nextVisible=assistantAvailable&&selected==='assistant'&&visible&&!doc.hidden;if(displayVisible!==nextVisible){displayVisible=nextVisible;presentation?.setDisplayVisible?.(nextVisible);}
  const state=presentation?.readDisplayState?.(),stateCurrent=!state?.scope||!!admitted&&['actorId','effectiveUserId','authenticatedSessionId','contextRef','generation','assistantId'].every(key=>state.scope[key]===admitted[key]);
  // Keep layout measurable for the single renderer, but never reveal an old
  // canvas while the new scope's display has not initialized.
  displayHost.dataset.displayReady=String(assistantAvailable&&stateCurrent&&!!state?.initialized&&!state?.contextLost&&state?.state!=='failed');
  description.textContent=!stateCurrent?'Assistant display is waiting for the current user context.':!assistantAvailable?'Select an Assistant in the current authorized workspace.':state?.contextLost?'Assistant display unavailable: graphics context lost. Conversation remains usable.':state?.state==='failed'?'Assistant display failed. Conversation remains usable; review Appearance settings to retry.':state?.pending?'Loading the selected appearance; no speech or input is started.':state?.initialized?'Assistant display · '+(['idle','listening','preparing','speaking','interrupted','working','waiting','failure'].includes(state.state)?state.state:'state unavailable')+(state.reducedMotion?' · reduced motion':''):'Assistant display is unavailable or not initialized. Conversation remains usable.';
  fit.disabled=reset.disabled=!assistantAvailable||!stateCurrent||selected!=='assistant'||!state?.initialized||!!state?.pending||!!state?.contextLost||state?.state==='failed';
  expand.disabled=!allowed;fullscreen.disabled=!allowed||doc.fullscreenElement!==fullscreenAnchor&&(!!request||typeof fullscreenAnchor.requestFullscreen!=='function');
  fullscreen.textContent=doc.fullscreenElement===fullscreenAnchor?'Exit fullscreen':'Enter fullscreen';
  if(!allowed)status.textContent='Activity is protected. Check the current user context before opening a view.';
  else if(!request)status.textContent=notice||(typeof fullscreenAnchor.requestFullscreen!=='function'?'Browser fullscreen is unavailable. Expand activity is still available.':selected==='assistant'?'Assistant presentation only. Appearance controls remain in Settings.':'No authorized '+views.find(([id])=>id===selected)[1]+' activity is attached; no control or live-output claim.');
 }finally{rendering=false;} };
 const invalidate=()=>{if(invalidating)return;invalidating=true;try{generation++;notice='';displayVisible=false;scopeKey=null;selected='assistant';for(const panel of panels.values())panel.hidden=true;displayHost.hidden=true;presentation?.setDisplayVisible?.(false);presentation?.clear?.();desktop?.clear();remoteRefreshKey=null;if(request)request.revoked=true;restoreFocus=null;setExpanded(false);void leaveFullscreen();}finally{invalidating=false;}};
 const refresh=()=>{if(disposed||invalidating||rendering)return;const key=JSON.stringify(binding(scope()));if(key!==scopeKey){invalidate();scopeKey=key;}render();if(desktop&&binding(scope())&&remoteRefreshKey!==key){remoteRefreshKey=key;void desktop.refresh();}};
 const choose=id=>{refresh();if(!binding(scope())||!tabs.has(id))return false;if(selected!==id)desktop?.releaseInput('tabChanged');selected=id;notice='';render();return true;};
 for(const [id,tab]of tabs){tab.onclick=()=>choose(id);tab.onkeydown=event=>{const keys=['ArrowLeft','ArrowRight','Home','End'];if(!keys.includes(event.key))return;event.preventDefault();const index=views.findIndex(([value])=>value===id),next=event.key==='Home'?0:event.key==='End'?views.length-1:(index+(event.key==='ArrowRight'?1:-1)+views.length)%views.length;if(choose(views[next][0]))tabs.get(views[next][0]).focus();};}
 expand.onclick=()=>{refresh();if(binding(scope())){notice='';setExpanded(!expanded);render();}};
 fit.onclick=()=>{refresh();if(!fit.disabled)presentation?.fitDisplay?.();};reset.onclick=()=>{refresh();if(!reset.disabled)presentation?.resetDisplay?.();};
 fullscreen.onclick=async()=>{refresh();if(doc.fullscreenElement===fullscreenAnchor){await leaveFullscreen();return;}if(fullscreen.disabled)return false;const attempt={generation,key:scopeKey,revoked:false};request=attempt;restoreFocus=fullscreen;status.textContent='Requesting browser fullscreen…';render();
  try{await fullscreenAnchor.requestFullscreen();if(attempt.revoked||!current(attempt)){await leaveFullscreen();return false;}return doc.fullscreenElement===fullscreenAnchor;}catch{if(current(attempt))notice='Fullscreen was not available. Expand activity is still available.';return false;}finally{if(request===attempt)request=null;render();if(!ownedFullscreen&&current(attempt))focusBack();}
 };
 const fullscreenChanged=()=>{if(doc.fullscreenElement===fullscreenAnchor){if(!binding(scope())||request?.revoked||request&&!current(request)){void leaveFullscreen();return;}ownedFullscreen=true;root.dataset.fullscreen='true';}else if(ownedFullscreen){ownedFullscreen=false;root.dataset.fullscreen='false';desktop?.releaseInput('fullscreenExit');focusBack();}render();};
 const protectedEvent=()=>refresh();
 const events=['lifestream-auth','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-user-context','lifestream-effective-subject','lifestream-audience'];for(const event of events)win.addEventListener(event,protectedEvent);
 doc.addEventListener('fullscreenchange',fullscreenChanged);const visibilityChanged=()=>refresh();doc.addEventListener('visibilitychange',visibilityChanged);
 if(typeof api==='function'){
  desktop=installDesktopViewer({anchor:panels.get('desktop'),api,scope,document:doc,window:win});
  unsubscribeDesktop=desktop.model.subscribe(()=>render());
  for(const [id,selector]of instances)if(id!=='assistant')selector.onchange=async()=>{const [sessionId,surfaceId]=selector.value.split('/');await desktop.select(sessionId,surfaceId);render();};
 }
 const unsubscribe=presentation?.subscribe?.(()=>{if(!disposed)refresh();});refresh();
 return {root,displayHost,desktop,refresh,setExpanded(value){setExpanded(value,false);},setVisible(value){visible=!!value;refresh();},clear:invalidate,snapshot:()=>({desktop:desktop?.snapshot()??null,tab:selected,expanded,fullscreen:doc.fullscreenElement===fullscreenAnchor,scope:binding(scope())}),dispose(){disposed=true;generation++;unsubscribeDesktop?.();desktop?.dispose();if(request)request.revoked=true;presentation?.setDisplayVisible?.(false);unsubscribe?.();setExpanded(false);void leaveFullscreen();for(const event of events)win.removeEventListener(event,protectedEvent);doc.removeEventListener('fullscreenchange',fullscreenChanged);doc.removeEventListener('visibilitychange',visibilityChanged);}};
}
