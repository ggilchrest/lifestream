import {installDesktopViewer} from './desktop-viewer.js';

// Daily keeps its existing Assistant display, conversation owner and pane
// geometry. One controller owns all remote surfaces for this document.
export function installDailyActivities({scope,history,api,presentation,user,layout,selected,changeTab,
 returnAccount,showConversation,document:doc=document,window:win=window}){
 const get=id=>doc.getElementById(id),anchor=get('activity'),shell=doc.querySelector('.daily-shell');
 const remote=get('hosted-activity'),frame=get('workspace-view'),picker=get('workspace-instance'),
  label=get('workspace-selector'),empty=get('workspace-state'),headline=get('workspace-heading'),
  prompt=get('workspace-explanation'),retry=get('workspace-recheck'),conversation=get('workspace-conversation');
 const full=get('fullscreen-activity'),expand=get('expand-activity'),account=get('fullscreen-identity'),
   resume=get('resume-workspace'),chip=get('active-workspace-link'),layoutStatus=get('activity-layout-status');
 let ended=false,showing=false,identity=null,desired=null,revision=0,loading=false,remember=null;
 let fullscreenRequest=null,restore=null,priorExpanded=false;
 const subject=value=>value?JSON.stringify([value.actorId,value.authenticatedSessionId,value.effectiveUserId,
  value.contextRef,value.generation,value.authorityRevision,value.assistantId,value.endpointId]):null;
 const owner=()=>{const value=scope();return value?.privateAllowed&&value?.conversationId?value:null;};
 const same=(a,b)=>subject(a)===subject(b)&&a?.conversationId===b?.conversationId;
 const read=()=>{const value=owner();return !ended&&value?value:null;};
 const name=()=>selected()==='browser'?'Browser':'Desktop';
 const onScreen=()=>!doc.hidden&&anchor.getClientRects().length>0&&getComputedStyle(anchor).visibility!=='hidden';
 const viewer=installDesktopViewer({anchor:frame,api,scope:read,document:doc,window:win,
  onRefreshSelection:()=>update(true)});
 viewer.setVisible(false);
 const state=(title,body,action=null,execute=null)=>{
  empty.hidden=false;frame.hidden=true;
  get('workspace-chat').hidden=action==='Go to chat'||action==='Back to chat';
  headline.textContent=title;prompt.textContent=body;
  retry.hidden=!action;retry.textContent=action??'';retry.onclick=execute;
 };
 const modal=(message='')=>{layoutStatus.textContent=message;layoutStatus.hidden=!message;};
 const displayName=()=>history.readSelection()?.title||'Current chat';
 const updateIdentity=()=>{
  const envelope=user(),allowed=!!scope();
  account.hidden=doc.fullscreenElement!==anchor;
  get('fullscreen-account').textContent=!allowed?'Private details hidden':
   envelope?.impersonating?envelope.actor.username+' · Acting as '+envelope.effectiveUser.username:
    envelope?.actor?.username??'Private account';
  get('fullscreen-return').hidden=!envelope?.impersonating;
 };
 const describeLayout=()=>{
  const expanded=shell.classList.contains('activity-expanded'),open=doc.fullscreenElement===anchor;
  full.setAttribute('aria-pressed',String(open));
  expand.setAttribute('aria-pressed',String(expanded));
  full.setAttribute('aria-label',full.title=open?'Exit fullscreen':'Enter fullscreen');
  expand.setAttribute('aria-label',expand.title=expanded?'Restore activity size':'Expand activity');
  expand.disabled=open;
  updateIdentity();
 };
 const maximize=value=>{
  shell.classList.toggle('activity-expanded',value);
  layout.refresh();describeLayout();
 };
 const leaveFull=async()=>{
  fullscreenRequest=null;
  if(doc.fullscreenElement===anchor)try{await doc.exitFullscreen();}catch{modal('Use Escape to leave fullscreen.');}
 };
 const exitChange=()=>{
  if(ended)return;
  if(doc.fullscreenElement===anchor){
   if(!fullscreenRequest||!scope()||subject(scope())!==fullscreenRequest.subject){void leaveFull();return;}
   fullscreenRequest.entered=true;
   modal();full.focus({preventScroll:true});
  }else if(restore&&(!fullscreenRequest||fullscreenRequest.entered)){
   // A previous exit can be delivered while a new request is waiting
   // for native entry. Only retire a view that actually entered or
   // whose request was explicitly withdrawn.
   const target=restore;restore=null;fullscreenRequest=null;
   if(scope())maximize(priorExpanded);
   if(target.isConnected&&target.getClientRects().length)target.focus({preventScroll:true});
  }
  describeLayout();
 };
 const back=async()=>{
  await leaveFull();maximize(false);modal();showConversation();update();
 };
 full.onclick=async event=>{
  if(doc.fullscreenElement===anchor)return leaveFull();
  const s=scope();if(!event.isTrusted||!s||!onScreen()||fullscreenRequest)return;
  priorExpanded=shell.classList.contains('activity-expanded');
  const ticket=fullscreenRequest={subject:subject(s),entered:false};
  restore=full;
  try{
   if(typeof anchor.requestFullscreen!=='function')throw Error('Unsupported');
   await anchor.requestFullscreen();
   if(fullscreenRequest!==ticket||!scope()||subject(scope())!==ticket.subject){await leaveFull();return;}
   ticket.entered=true;
   // Entry and exit can both finish before the first change handler runs.
   if(doc.fullscreenElement!==anchor)exitChange();
  }catch{
   if(ended||fullscreenRequest!==ticket)return;
   fullscreenRequest=null;restore=null;
   if(scope()&&subject(scope())===ticket.subject){
    maximize(true);modal('Fullscreen is unavailable here. Activity is expanded.');
   }
  }
 };
 expand.onclick=()=>{modal();maximize(!shell.classList.contains('activity-expanded'));update();};
 get('back-conversation').onclick=back;get('workspace-chat').onclick=back;
 get('fullscreen-return').onclick=async()=>{await leaveFull();await returnAccount();};
 get('fit-assistant').onclick=()=>{if(selected()==='assistant'&&scope())presentation.fitDisplay();};
 get('reset-assistant').onclick=()=>{if(selected()==='assistant'&&scope())presentation.resetDisplay();};
 const exitKey=event=>{
  if(ended||event.key!=='Escape'||event.defaultPrevented||event.isComposing||doc.querySelector('dialog[open]')||get('session-menu').open)return;
  if(doc.fullscreenElement===anchor){event.preventDefault();void leaveFull();}
  else if(shell.classList.contains('activity-expanded')){event.preventDefault();maximize(false);expand.focus();}
 };
 doc.addEventListener('fullscreenchange',exitChange);
 win.addEventListener('keydown',exitKey);
 const waiting=(title='Checking private activity…')=>state(title,'You can keep using chat.');
 const retryRead=()=>void update(true);
 const track=status=>{
  const s=scope(),session=status.session;
  if(!s||subject(s)!==identity||status.protected)remember=null;
  else if(session?.state==='assistantControlled'&&status.surface){
   const link=status.conversationLinks[session.sessionId];
   if(!remember||remember.sessionId!==session.sessionId||remember.conversationId!==link)
    remember={key:identity,sessionId:session.sessionId,conversationId:link,tab:status.surface.kind};
  }else if(session&&session.sessionId===remember?.sessionId&&!['takeoverPending','returnPending','humanControlledActive'].includes(session.state))
    remember=null;
  chip.hidden=!remember||remember.key!==subject(s)||!s?.conversationId;
  get('active-workspace-label').textContent=chip.hidden?'':remember.tab==='browser'?'Browser task':'Desktop task';
  resume.textContent=remember?.conversationId===s?.conversationId?'Open activity':'Return to task chat';
 };
 const releaseView=viewer.model.subscribe(track);
 const choose=async(kind,desiredId,token,s)=>{
  if(ended||revision!==token||!same(s,read()))return;
  const snapshot=viewer.snapshot(),options=[];
  for(const item of snapshot.sessions)for(const surface of item.surfaces)if(surface.kind===kind)options.push({item,surface});
  label.hidden=options.length<2;picker.replaceChildren();
  for(const {item,surface} of options){
   const option=doc.createElement('option');
   option.value=item.sessionId;option.textContent=surface.title+' · '+item.workspaceId.slice(0,8);picker.append(option);
  }
  if(!options.length){
   state(name()+' is not configured','No authorized '+kind+' is available for this Assistant and account.','Check again',retryRead);return;
  }
  const choice=options.find(({item})=>item.sessionId===desiredId)??
   options.find(({item})=>snapshot.conversationLinks[item.sessionId]===s.conversationId)??options[0];
  const {item,surface}=choice;
  picker.value=item.sessionId;
  const linked=snapshot.conversationLinks[item.sessionId];
  if(linked!==s.conversationId){
   state('This activity belongs to another chat','Open its conversation to see the current task.','Open task chat',async()=>{
    if(revision!==token||!same(s,read())||viewer.snapshot().conversationLinks[item.sessionId]!==linked)return;
    if(await history.select(linked))update(true);
   });
   return;
  }
  const ok=await viewer.select(item.sessionId,surface.surfaceId);
  if(ended||revision!==token||!same(s,read()))return;
  if(!ok){
   state('The activity changed','Check the current workspace before continuing.','Refresh',retryRead);return;
  }
  empty.hidden=true;frame.hidden=false;get('workspace-chat').hidden=false;viewer.setVisible(true);
 };
 picker.onchange=()=>{const s=read();if(s)void choose(selected(),picker.value,revision,s);};
 const load=async(kind,s,token)=>{
  try{
   const ok=await viewer.refresh();
   if(ended||revision!==token||!same(s,read()))return;
   if(!ok){
    const unavailable=viewer.snapshot().message==='Hosting is not configured.';
    state(name()+(unavailable?' is not configured':' is unavailable'),unavailable?
     'Connect a managed workspace to watch tasks here. Chat is still available.':
     'A private connection could not be confirmed. Chat is still available.','Check again',retryRead);
    return;
   }
   await choose(kind,remember?.sessionId??viewer.snapshot().session?.sessionId,token,s);
  }catch{if(!ended&&revision===token)state('Could not open this activity','Check the connection and try again.','Retry',retryRead);}
  finally{loading=false;if(revision!==token&&!ended&&showing)queueMicrotask(()=>update(true));}
 };
 function update(force=false){
  if(ended)return;
  const kind=selected(),s=scope(),source=subject(s),visible=onScreen(),assistant=kind==='assistant';
  if(identity!==source){
   identity=source;remember=null;viewer.clear();desired=null;revision++;
   if(fullscreenRequest&&source!==fullscreenRequest.subject)void leaveFull();
  }
  const ready=!!s&&!doc.hidden;
  full.disabled=!ready;describeLayout();
  const p=presentation.readDisplayState();
  get('frame-assistant').hidden=!assistant||!ready||!p.initialized||p.contextLost||p.state==='failed';
  remote.hidden=assistant;get('assistant-preview').hidden=!assistant;
  const open=!assistant&&visible&&ready;
  if(!open){
   if(showing){revision++;desired=null;showing=false;viewer.setVisible(false);}
   if(!assistant)state('Activity protected','Use a private session to view this activity.');
   if(!s){conversation.textContent='';picker.replaceChildren();label.hidden=true;}
   return;
  }
  showing=true;
  const wanted=JSON.stringify([source,kind,s.conversationId]);
  conversation.textContent=s.conversationId?displayName():'No chat selected';
  if(desired===wanted&&!force)return;
  desired=wanted;revision++;
  if(!s.conversationId){
   viewer.clear();label.hidden=true;
   state('Choose a conversation','Select a saved chat or send a message to start one.','Go to chat',back);return;
  }
  if(win.location.protocol!=='https:'){
   state('Private connection required','Use your secure workspace address to open '+name()+'. You can keep chatting here.',
     'Back to chat',back);return;
  }
  if(loading)return;
  loading=true;waiting();
  void load(kind,s,revision);
 }
 resume.onclick=async()=>{
  const task=remember,s=scope();if(!task||subject(s)!==task.key)return;
  if(s.conversationId!==task.conversationId&&!await history.select(task.conversationId))return;
  if(subject(scope())!==task.key)return;
  layout.showActivity();changeTab(task.tab);update(true);
 };
 const refresh=()=>update(),onView=()=>{if(!ended)queueMicrotask(refresh);};
 const unbind=history.subscribeBinding(onView);
 const events=['lifestream-shell-scope','lifestream-user-context','lifestream-session-context','lifestream-audience','focus','resize'];
 for(const name of events)win.addEventListener(name,onView);
 doc.addEventListener('visibilitychange',refresh);
 return {update,onView,viewer,dispose(){
  if(ended)return;ended=true;revision++;unbind();releaseView();viewer.dispose();
  for(const name of events)win.removeEventListener(name,onView);
  doc.removeEventListener('visibilitychange',refresh);doc.removeEventListener('fullscreenchange',exitChange);win.removeEventListener('keydown',exitKey);
 }};
}
