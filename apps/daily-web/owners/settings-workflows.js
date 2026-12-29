import {settingsMigrations} from './settings-migration.js';
import {settingsScopeIdentity} from './settings-owner-router.js';
import {settingTransport} from './settings-operation.js';

// The search directory owns discovery only. Mount the selected owner in a
// scoped dialog and give it the same authenticated transport as the chat.
const standalone=new Set(['account','conversation','session','replyPreferences','discoveryPolicy','voiceCandidates','camera']);
const sections={self:'My profile',assistant:'Assistant',relationship:'Relationship',session:'This device',
  administration:'Installation administration',capabilities:'Assistant permissions'};
const element=(name,text)=>{const node=document.createElement(name);if(text!==undefined)node.textContent=text;return node;};
const message=error=>error?.status===404?'This service is unavailable in the selected host profile.':
  error?.status===409?'The saved version changed. Reload to see the current values.':
  error?.status===503?'This service is unavailable. Its existing settings are unchanged.':
  error?.message||'The current settings could not be read. Reopen the panel to try again.';
export function workflowAvailable(route,scope){
 const c=scope?.userContext?.context;
 if(!c||c.actorId!==scope.principalId||c.authenticatedSessionId!==scope.sessionId||!c.effectiveUserId)return false;
 const self=c.actorId===c.effectiveUserId&&scope.userContext.impersonating===false;
 if(route.name==='people')return self&&scope.userContext.actor?.systemAdministrator===true;
 if(route.name==='proposals')return self;
 if(route.scope==='self')return self||scope.userContext.impersonating===true&&scope.userContext.actor.systemAdministrator===true;
 if(!scope.assistantId)return false;
 if(route.scope==='relationship'&&(!scope.relationshipId||scope.relationshipUserId!==c.effectiveUserId))return false;
 if(route.scope==='session'&&!scope.endpointRef)return false;
 return true;
}

export function createSettingsWorkflows({read,api,context,openDialog,closeDialog,coordinator,refreshWorkspace,actions}){
 let active=null;
 const dialog=document.getElementById('workspace-dialog');
 function retire(){
  const old=active;active=null;
  if(!old)return;
  old.controller.abort();
  old.unregister?.();
  for(const clear of old.dispose.splice(0).reverse())try{clear();}catch{/* Releasing other scoped owners must still run. */}
  old.root.replaceChildren();old.root.remove();
  delete dialog.dataset.settingOwner;
 }
 const refused=record=>{
  if(active!==record)return;
  retire();
  const host=document.getElementById('dialog-content');
  if(dialog.open)host.replaceChildren(element('p','Settings access changed. Reopen Settings to check the current account.'));
 };
 const eventChanged=()=>{if(active&&!active.current())refused(active);};
 const events=['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-assistant',
  'lifestream-relationship','lifestream-audience','lifestream-session-context','lifestream-shell-scope'];
 for(const event of events)window.addEventListener(event,eventChanged);
 document.addEventListener('visibilitychange',eventChanged);
 dialog.addEventListener('close',()=>{if(!dialog.open)retire();});
 window.addEventListener('pagehide',()=>{retire();for(const event of events)window.removeEventListener(event,eventChanged);
  document.removeEventListener('visibilitychange',eventChanged);},{once:true});
 const open=async(route,intent)=>{
  const scope=read(),chosen=context(),identity=scope&&settingsScopeIdentity(scope);
  if(!workflowAvailable(route,scope)||!intent.isCurrent())return false;
  retire();
  const panel=openDialog(route.label);
  const root=element('section');root.className='setting-workflow';root.dataset.family=route.family;
  root.dataset.destination=route.destination;root.setAttribute('aria-label',route.label);
  const ticket=active={root,controller:new AbortController(),dispose:[],dirty:false,focus:null};
  const signal=ticket.controller.signal;
  const current=ticket.current=()=>{
   if(active!==ticket||!dialog.open||!root.isConnected||signal.aborted||document.hidden)return false;
   const next=read();
   return !!next&&next.userContext===scope.userContext&&next.scopeFence===scope.scopeFence&&
    ['profileId','profileRevision','relationshipId','endpointRevision','contextGeneration'].every(key=>next[key]===scope[key])&&
    settingsScopeIdentity(next)===identity&&workflowAvailable(route,next);
  };
  const who=route.scope==='administration'?scope.userContext.actor.username:scope.userContext.effectiveUser.username;
  const source=element('p',[sections[route.scope],who,route.scope!=='self'&&chosen?.displayName,
   route.scope!=='self'&&scope.profileRevision&&'Profile revision '+scope.profileRevision,
   route.scope==='relationship'&&chosen?.relationship?.revision&&'Relationship revision '+chosen.relationship.revision,
   route.scope==='session'&&scope.endpointRevision&&'Device revision '+scope.endpointRevision].filter(Boolean).join(' · '));
  source.className='workflow-owner';
  const status=element('p','Checking current values…');status.setAttribute('role','status');status.className='workflow-status';
  const recovery=element('div');recovery.className='workflow-recovery';recovery.hidden=true;
  const content=element('div');content.className='workflow-content';content.inert=true;
  root.append(source,status,recovery,content);panel.append(root);dialog.dataset.settingOwner=route.name;
  const show=(text,error=false)=>{if(!current())return;status.textContent=text;status.classList.toggle('error',error);};
  const run=task=>async event=>{
   event?.preventDefault();if(!current()||event&&event.isTrusted===false)return;
   const control=event?.currentTarget;if(control?.disabled)return;
   if(control?.tagName==='BUTTON')control.disabled=true;
   try{await task(event);}catch(error){show(message(error),true);}
   finally{if(current()&&control?.tagName==='BUTTON'&&control.isConnected)control.disabled=false;}
  };
  const button=(label,task)=>{const node=element('button',label);node.type='button';node.onclick=run(task);return node;};
  const check=button('Check operation',()=>transport.check());
  const reload=button('Reload current values',async()=>{
    if(!current())return;
    const reopen=()=>void open(route,{isCurrent:current,requestId:intent.requestId});
    await coordinator.requestNavigation({from:'setting-workflow',to:'reload',proceed:reopen});
  });
  const pending=element('span');recovery.append(pending,check,reload);
  let obsolete=false,loaded=false;
  const decorate=event=>{
   if(!current())return;
   if(event==='reload')obsolete=true;
   const receipt=transport.pending;
   root.setAttribute('aria-busy',String(transport.busy||!loaded));
   recovery.hidden=!receipt&&!obsolete;
   pending.textContent=receipt?'Operation '+receipt.operationId+' · '+(transport.busy?'checking':'outcome unconfirmed'):'';
   check.hidden=!receipt||!receipt.tracked;check.disabled=transport.busy;
   reload.hidden=!!receipt||!obsolete;
   // Retain the actual editor and prevent a duplicate action on an unknown write.
   content.inert=!loaded||!!receipt||obsolete;
  };
  const transport=settingTransport({api,scope,route,current,signal,show,retire:()=>refused(ticket),
    changed:decorate,onSaved:()=>{ticket.dirty=false;}});
  ticket.busy=()=>transport.busy;
  const listen=(node,name,listener,opts={})=>node.addEventListener(name,listener,{...opts,signal});
  const dirty=event=>{
   if(!current()||event.target?.matches?.('[type=search],[data-search-only]'))return;
   ticket.dirty=true;ticket.focus=event.target;
  };
  listen(content,'input',dirty);listen(content,'change',dirty);
  ticket.unregister=coordinator.register({id:'setting-workflow',destination:'setting-workflow',
   scope:()=>current()?identity:null,isDirty:()=>ticket.dirty||transport.busy,
   discard:()=>{if(transport.busy)return false;ticket.dirty=false;return true;},
   focus:()=>{if(current())(ticket.focus??status).focus();}});
  const owner={
   root:content,route,scope,context:()=>current()?chosen:null,api:transport.request,current,signal,listen,show,button,element,run,
   onDispose:fn=>{if(typeof fn==='function'){if(!current())fn();else ticket.dispose.push(fn);}},
   refreshWorkspace,actions,requestId:intent.requestId,
   changed:()=>{if(current())ticket.dirty=true;},
   done:text=>{if(current()){ticket.dirty=false;show(text);}}
  };
  try{
   const mount=route.scope==='administration'||route.scope==='capabilities'?
    (await import('./settings-administration.js')).mountAdministration:(await import('./settings-advanced.js')).mountAdvancedSettings;
   if(!current())return false;
   const target=await mount(owner);
   if(!current())return false;
   loaded=true;decorate();
   if(status.textContent==='Checking current values…')show('Current settings loaded.');
   const first=target?.isConnected?target:content.querySelector('input:not([disabled]):not([type=hidden]),select:not([disabled]),textarea:not([disabled]),button:not([disabled]),summary');
   if(first&&first.getClientRects().length&&!content.inert)first.focus({preventScroll:true});
   else{source.tabIndex=-1;source.focus({preventScroll:true});}
   panel.scrollTop=0;
   return true;
  }catch(error){
   if(!current())return false;
   loaded=true;decorate('reload');show(message(error),true);return true;
  }
 };
 const owners=Object.fromEntries(settingsMigrations.filter(item=>!standalone.has(item.name)).map(route=>[route.name,{
  label:route.label,state:'supported',available:()=>workflowAvailable(route,read()),open:intent=>open(route,intent)
 }]));
 return {owners,retire,active:()=>!!active,async requestClose(){
  const ticket=active;if(!ticket)return true;
  if(ticket.busy())return false;
  return coordinator.requestNavigation({from:'setting-workflow',to:'settings',proceed:()=>{if(active===ticket)closeDialog();}});
 }};
}
