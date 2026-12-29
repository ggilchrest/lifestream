// Constructor-owned continuity metadata never grants current authority. A caller
// cannot select transient protection by supplying a reason string or DOM event.
const nativeUserContextDraftContinuity=new WeakMap(),nativeOwnerProofFailures=new WeakSet();
export function refuseNativeUserContextOwnerProof(message){const error=Error(message);nativeOwnerProofFailures.add(error);return error;}
export function readNativeUserContextDraftContinuity(controller){const entry=nativeUserContextDraftContinuity.get(controller);return entry&&Object.getOwnPropertyDescriptor(controller,'readScopeState')?.value===entry.method&&Object.getOwnPropertyDescriptor(controller,'read')?.value===entry.authorityMethod?entry.read():null;}
const draftOwnerKey=value=>value?JSON.stringify([value.contextRef,value.context.actorId,value.context.authenticatedSessionId,value.context.effectiveUserId,value.context.installationId,value.context.generation,value.context.authorityRevision]):null;

import {admitUnifiedDesktopProducer,unifiedDesktopConsumerPins} from '/daily/owners/unified-desktop-contracts.js';

const base='/api/auth/v1/user-context';
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const name=value=>typeof value==='string'&&value.length>0&&value.length<=256;
const datetime=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value)&&Number.isFinite(Date.parse(value));
const contextFields=['schemaVersion','actorId','effectiveUserId','authenticatedSessionId','installationId','authorityRevision','generation','issuedAt'];
const authenticationKey=auth=>auth?.mode==='local-password'&&auth.session?JSON.stringify([auth.session.principalId,auth.session.sessionId]):null;
const same=(a,b)=>!!a&&!!b&&a.contextRef===b.contextRef&&contextFields.every(key=>a.context[key]===b.context[key]);

export function admitUserContext(value,auth){
 const c=value?.context,s=auth?.session;
 if(!authenticationKey(auth)||!admitUnifiedDesktopProducer('effective-subject',value?.producerPin)||!c||Object.keys(c).length!==contextFields.length||!contextFields.every(key=>Object.hasOwn(c,key))||c.schemaVersion!=='1.0.0'||!['actorId','effectiveUserId','authenticatedSessionId','installationId'].every(key=>uuid(c[key]))||!Number.isSafeInteger(c.generation)||c.generation<0||!Number.isSafeInteger(c.authorityRevision)||c.authorityRevision<0||!datetime(c.issuedAt)||!uuid(value.contextRef)||c.actorId!==s.principalId||c.authenticatedSessionId!==s.sessionId||value.actor?.principalId!==c.actorId||value.effectiveUser?.principalId!==c.effectiveUserId||!name(value.actor.username)||!name(value.effectiveUser.username)||typeof value.actor.owner!=='boolean'||typeof value.actor.systemAdministrator!=='boolean'||value.impersonating!==(c.actorId!==c.effectiveUserId)||value.impersonating&&!value.actor.systemAdministrator)throw Error('The authenticated user context is unavailable.');
 return Object.freeze({producerPin:Object.freeze({...value.producerPin}),context:Object.freeze({...c}),contextRef:value.contextRef,actor:Object.freeze({principalId:c.actorId,username:value.actor.username,owner:value.actor.owner,systemAdministrator:value.actor.systemAdministrator}),effectiveUser:Object.freeze({principalId:c.effectiveUserId,username:value.effectiveUser.username}),impersonating:value.impersonating});
}

/** The host owns private view/capture cleanup and ordinary workspace loading. */
export function createUserContextController({api,authentication,resolveDirty=async()=>true,protect=()=>{},apply=()=>{},watch,newOperationId=()=>crypto.randomUUID(),window:win=globalThis.window}){
 let context=null,phase='unavailable',status='Sign in to open your workspace.',epoch=0,searchSequence=0,query='',users=[],nextCursor=null,disposed=false,busy=false,busyOperation=null,operationSequence=0,unknownOperation=null,watchStop=null,watchKey=null,knownAuthentication=authenticationKey(authentication());
 let observed={authentication:knownAuthentication,generation:-1,eventSequence:-1,revoked:false},draftContinuity=null;
 const listeners=new Set();
 /*BEGIN_NATIVE_DAILY5*/const scopeListeners=new Set();const emitScope=()=>{for(const listener of [...scopeListeners])try{listener(readScopeState());}catch{}};/*END_NATIVE_DAILY5*/
 const read=()=>!disposed&&['ready','loading'].includes(phase)&&knownAuthentication===authenticationKey(authentication())?context:null;
 const snapshot=()=>({phase,status,context,query,users:users.map(user=>({...user})),nextCursor,unknownOperation,busy:busy||phase==='loading',canSwitch:phase==='ready'&&!!read()?.actor.systemAdministrator});
 const emit=reason=>{/*BEGIN_NATIVE_DAILY5*/emitScope();/*END_NATIVE_DAILY5*/const state=snapshot();for(const listener of listeners)listener(state);if(win?.dispatchEvent&&win.CustomEvent)win.dispatchEvent(new win.CustomEvent('lifestream-user-context',{detail:{phase,context:read(),previous:context,reason}}));};
 const current=ticket=>!disposed&&ticket.epoch===epoch&&ticket.authentication===authenticationKey(authentication())&&ticket.authentication===knownAuthentication;
 const ticket=()=>({epoch,authentication:knownAuthentication});
 const stopWatch=()=>{watchStop?.();watchStop=null;watchKey=null;};
 const guard=async(reason,nextPhase='protected',transient=false)=>{
  const eligible=transient&&!!context&&context.context.actorId===authentication()?.session?.principalId&&context.context.authenticatedSessionId===authentication()?.session?.sessionId&&knownAuthentication===authenticationKey(authentication())&&!observed.revoked;
  draftContinuity=eligible?Object.freeze({kind:'transient',stage:'suspended',protectionEpoch:epoch+1,identity:draftContinuity?.identity??Object.freeze({}),ownerKey:draftContinuity?.ownerKey??draftOwnerKey(context)}):null;
  epoch++;searchSequence++;query='';users=[];nextCursor=null;phase=nextPhase;status=reason;emit(reason);
  const t=ticket();await protect({reason,previous:context});return t;
 };
 const admitted=async(value,t,authoritativeRead=false)=>{
  if(!current(t))return false;
  const next=admitUserContext(value,authentication());
  if(authoritativeRead&&!next.impersonating&&next.context.generation===observed.generation&&observed.revoked)
   observed={...observed,revoked:false};
  if(next.context.generation<observed.generation||next.context.generation===observed.generation&&observed.revoked)throw Error('A stale or revoked user context was withheld.');
  if(draftContinuity&&draftContinuity.ownerKey!==draftOwnerKey(next)){await guard('The authoritative owner changed. Previous private intent was retired.','checking');t=ticket();if(!current(t))return false;}
  if(next.context.generation>observed.generation)observed={...observed,generation:next.context.generation,revoked:false};
  if(draftContinuity)draftContinuity=Object.freeze({...draftContinuity,stage:'recovering'});
  // Loading receives its original immutable binding. It cannot publish after a
  // concurrent switch, authority event or different sign-in.
  if(authoritativeRead&&unknownOperation&&next.context.actorId===unknownOperation.actorId&&
   next.context.authenticatedSessionId===unknownOperation.authenticatedSessionId&&
   next.context.generation===unknownOperation.expectedGeneration+1&&next.context.effectiveUserId===unknownOperation.targetUserId)unknownOperation=null;
  t.contextValidated=true;context=next;phase='loading';/*BEGIN_NATIVE_DAILY5*/emitScope();/*END_NATIVE_DAILY5*/await apply(next,{isCurrent:()=>current(t)});
  if(!current(t))return false;
  phase='ready';if(draftContinuity)draftContinuity=Object.freeze({...draftContinuity,stage:'verified'});status=(next.impersonating?`Acting as ${next.effectiveUser.username}. Changes use this user’s ordinary workspace.`:'Your own workspace is ready.')+(unknownOperation?' An earlier switch outcome remains unknown; this check establishes only the current user context.':'');emit('Authoritative user context admitted.');
  startWatch();return true;
 };
 const observe=async(value)=>{
  if(disposed)return;
  let t=ticket();try{
   const next=admitUserContext(value,authentication());
   // The original stream also publishes current snapshots without an event.
   // An identical admitted binding changes no phase and never restores a view.
   if(!Object.hasOwn(value,'event')){
    if(next.context.generation<observed.generation||next.context.generation===observed.generation&&observed.revoked)return;
    if(current(t)&&same(context,next))return;
    await guard('User context snapshot changed. Check the authoritative context before resuming.');return;
   }
   const event=value.event;
   if(!event||Object.keys(event).length!==6||event.schemaVersion!=='1.0.0'||!uuid(event.eventId)||!Number.isSafeInteger(event.eventSequence)||event.eventSequence<0||!event.context||Object.keys(event.context).length!==contextFields.length||!contextFields.every(key=>event.context[key]===next.context[key])||!datetime(event.occurredAt)||!['contextChanged','authorizationRevoked'].includes(event.type))throw Error('Invalid context event.');
   if(next.context.generation<observed.generation||event.eventSequence<=observed.eventSequence||next.context.generation===observed.generation&&observed.revoked&&event.type!=='authorizationRevoked')return;
   observed={authentication:knownAuthentication,generation:next.context.generation,eventSequence:event.eventSequence,revoked:event.type==='authorizationRevoked'};
   if(phase==='ready'&&same(context,next)&&event.type==='contextChanged')return;
   busyOperation=null;busy=false;
   const protecting=guard('The shared sign-in changed user context. Previous private content is protected.');t=ticket();await protecting;
   if(event.type==='authorizationRevoked')return;
   await admitted(next,t);
  }catch{if(current(t))await guard('User context authority could not be verified. Check your account before resuming.').catch(()=>{});}
 };
 const startWatch=()=>{
  if(disposed||!read())return;
  const key=knownAuthentication;if(watchKey===key){watchStop?.recheck?.();return;}stopWatch();watchKey=key;
  const onValue=value=>{if(watchKey===key)void observe(value);},onUnavailable=()=>{if(watchKey===key)void guard('User context updates disconnected. Private content is protected until rechecked.','protected',true).catch(()=>{});},onAuthorityInvalid=()=>{if(watchKey===key)void guard('User context transport authority was rejected. Previous private intent was retired.').catch(()=>{});},onReconnect=()=>{if(watchKey===key&&phase!=='ready')void refresh();};
  if(watch){watchStop=watch({onContext:onValue,onUnavailable,onAuthorityInvalid,onReconnect,sessionId:context.context.authenticatedSessionId});return;}
  if(win?.EventSource){const events=new win.EventSource(base+'/events',{withCredentials:true});events.addEventListener('effective-context',event=>{try{onValue(JSON.parse(event.data));}catch{onAuthorityInvalid();}});events.onerror=onUnavailable;events.onopen=onReconnect;watchStop=()=>events.close();}
 };
 const refresh=async()=>{
  if(disposed||busy)return false;
  knownAuthentication=authenticationKey(authentication());if(observed.authentication!==knownAuthentication){observed={authentication:knownAuthentication,generation:-1,eventSequence:-1,revoked:false};draftContinuity=null;}let t,fetched=false;
  try{
   const protecting=guard(knownAuthentication?'Checking authoritative user context…':'Sign in to open your workspace.','checking',true);t=ticket();await protecting;
   if(!current(t))return false;
   if(!t.authentication){phase='unavailable';context=null;stopWatch();emit('Sign-in required.');return false;}
   const value=await api(base);fetched=true;
   return await admitted(value,t,true);
  }catch(error){if(t&&current(t)){if(fetched&&!t.contextValidated||nativeOwnerProofFailures.has(error)||error instanceof SyntaxError||[401,403,409,422,423].includes(error?.status)){await guard('User context authority was rejected. Previous private intent was retired.');t=ticket();}else if(draftContinuity){await guard('Workspace confirmation is temporarily unavailable. Private content remains protected.','protected',true);t=ticket();}phase='protected';status='User context is unavailable. Private content remains protected; check your account and retry.';emit(error?.status===401?'Authentication required.':'Context check failed.');}return false;}
 };
 const switchUser=async(targetPrincipalId,returning=false,display=null)=>{
  const original=read();if(busy||phase!=='ready'||!original||!uuid(targetPrincipalId)||!returning&&!original.actor.systemAdministrator)return false;
  if(targetPrincipalId===original.context.effectiveUserId)return true;
  const operation=++operationSequence;busyOperation=operation;busy=true;emit('Resolve unfinished work before switching.');const before=ticket();let t=before,submitted=false,attempt=null;
  try{
   if(!await resolveDirty({previous:original,targetPrincipalId})||!current(before)||!same(read(),original))return false;
   const protecting=guard('Switching user… Previous capture, output, input and private content are stopped.','switching');t=ticket();await protecting;
   if(!current(t))return false;
   const path=base+(returning?'/return':'/switch'),body={producerPin:unifiedDesktopConsumerPins['effective-subject'],request:{schemaVersion:'1.0.0',operationId:newOperationId(),operation:returning?'endContext':original.impersonating?'switchContext':'startContext',expectedGeneration:original.context.generation,payload:returning?{}:{targetUserId:targetPrincipalId}}};
   attempt=Object.freeze({operationId:body.request.operationId,actorId:original.context.actorId,effectiveUserId:original.context.effectiveUserId,targetUserId:targetPrincipalId,authenticatedSessionId:original.context.authenticatedSessionId,expectedGeneration:original.context.generation});
   submitted=true;const value=await api(path,{method:'POST',headers:{'x-lifestream-user-context':original.contextRef,...(display?{'x-lifestream-private-display':display}:{})},body:JSON.stringify(body)});
   if(!current(t))return false;
   const next=admitUserContext(value,authentication());if(next.context.effectiveUserId!==targetPrincipalId||next.context.generation<=original.context.generation)throw Error('The requested user switch was not confirmed.');
   return await admitted(next,t);
  }catch(error){if(current(t)){phase=!submitted||error?.status>=400&&error.status<500&&![408,425].includes(error.status)?'protected':'unknown';if(phase==='unknown')unknownOperation=attempt;status=phase==='unknown'?'Switch outcome is unknown. Check the authoritative context; no switch will be retried automatically.':'User switch was not admitted. Check the authoritative context before resuming.';emit('Switch confirmation unavailable.');}return false;}
  finally{if(busyOperation===operation){busyOperation=null;busy=false;if(!disposed)emit();}}
 };
 const search=async(value,more=false)=>{
  const original=read();if(busy||phase!=='ready'||!original?.actor.systemAdministrator)return [];
  const cursor=more?nextCursor:null;if(more&&!cursor)return snapshot().users;
  if(!more){query=String(value??'').slice(0,128);users=[];nextCursor=null;}const searchTicket=++searchSequence,t=ticket();status='Searching authorized users…';emit();
  try{const page=await api(base+'/users?q='+encodeURIComponent(query)+'&pageSize=50'+(cursor?'&cursor='+encodeURIComponent(cursor):''),{headers:{'x-lifestream-user-context':original.contextRef}});if(!current(t)||searchTicket!==searchSequence||!same(read(),original))return [];
   const result=page.result;
   if(!admitUnifiedDesktopProducer('effective-subject',page?.producerPin)||!result||Object.keys(result).length!==3||result.schemaVersion!=='1.0.0'||!Array.isArray(result.users)||result.users.length>50||!(result.nextCursor===null||typeof result.nextCursor==='string'&&result.nextCursor.length>0&&result.nextCursor.length<=2048)||result.users.some(user=>Object.keys(user).length!==3||!uuid(user.userId)||!name(user.displayName)||user.isSelf!==(user.userId===original.context.actorId)))throw Error('Authorized users are unavailable.');
   const received=result.users.map(user=>({principalId:user.userId,username:user.displayName}));users=more?[...users,...received.filter(user=>!users.some(old=>old.principalId===user.principalId))]:received;nextCursor=result.nextCursor;status=users.length?'Select a user to work in their ordinary workspace.':'No authorized users match.';emit();return snapshot().users;
  }catch(error){if(current(t)&&searchTicket===searchSequence){if(error?.status===403&&error.code==='administration_freshness_required'){users=[];nextCursor=null;status='Sign in again to refresh administration before searching other accounts. Your current user context is unchanged.';emit();}else if([401,403,409,423].includes(error?.status))await guard('User context authorization changed. Private content is protected until rechecked.');else{users=[];status='Authorized user search is unavailable. Retry without changing user.';emit();}}return [];}
 };
 const changedAuthentication=()=>{draftContinuity=null;const key=authenticationKey(authentication());if(key===knownAuthentication)return;knownAuthentication=key;observed={authentication:key,generation:-1,eventSequence:-1,revoked:false};unknownOperation=null;stopWatch();context=null;busyOperation=null;busy=false;void refresh();};
 const disconnected=()=>{void guard('Connection lost. Private context is protected until the current sign-in is checked.','protected',true).catch(()=>{});};
 const reconnected=()=>{void refresh();};
 for(const [event,listener] of [['lifestream-auth',changedAuthentication],['offline',disconnected],['online',reconnected]])win?.addEventListener?.(event,listener);
 const readScopeState=()=>Object.freeze({phase:disposed?'unavailable':phase,busy:disposed||busy||phase==='loading'});
 const controller={read,binding:read,snapshot,readScopeState,/*BEGIN_NATIVE_DAILY5*/subscribeScope(listener){scopeListeners.add(listener);try{listener(readScopeState());}catch{}return()=>scopeListeners.delete(listener);},/*END_NATIVE_DAILY5*/refresh,switchUser,targetUser:()=>read()?.context.effectiveUserId??null,returnToSelf:()=>{const original=read();return original?switchUser(original.context.actorId,true):Promise.resolve(false);},search,loadMore:()=>search(query,true),protect:reason=>guard(reason),subscribe(listener){listeners.add(listener);listener(snapshot());return()=>listeners.delete(listener);},dispose(){draftContinuity=null;nativeUserContextDraftContinuity.delete(controller);disposed=true;epoch++;/*BEGIN_NATIVE_DAILY5*/emitScope();scopeListeners.clear();/*END_NATIVE_DAILY5*/stopWatch();listeners.clear();for(const [event,listener] of [['lifestream-auth',changedAuthentication],['offline',disconnected],['online',reconnected]])win?.removeEventListener?.(event,listener);}};
 nativeUserContextDraftContinuity.set(controller,{method:controller.readScopeState,authorityMethod:controller.read,read:()=>disposed?null:draftContinuity});
 controller.ready=Promise.resolve(authentication()?.ready).then(refresh);
 return controller;
}

/** Root mounts this persistent region inside normal and fullscreen chrome. */
export function installUserContext({anchor,controller,document:doc=document}){
 const region=doc.createElement('section');region.className='user-context';region.setAttribute('aria-label','Authenticated user context');
 const actor=doc.createElement('p'),target=doc.createElement('strong'),status=doc.createElement('p'),back=doc.createElement('button'),check=doc.createElement('button'),details=doc.createElement('details'),summary=doc.createElement('summary'),form=doc.createElement('form'),label=doc.createElement('label'),input=doc.createElement('input'),search=doc.createElement('button'),self=doc.createElement('button'),results=doc.createElement('ul'),more=doc.createElement('button');more.type='button';more.textContent='More authorized users';more.hidden=true;
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');back.type='button';back.textContent='Return to my account';check.type='button';check.textContent='Check user context';summary.textContent='Switch user';details.append(summary);input.type='search';input.maxLength=128;input.autocomplete='off';label.textContent='Search authorized users';label.append(input);search.type='submit';search.textContent='Search users';form.append(label,search);self.type='button';self.textContent='My account';const privacy=doc.createElement('p');privacy.textContent='Choose a person only when this screen is private. This confirms the display for your sign-in. It does not sign you in as that person or enable their devices.';details.append(form,self,privacy,results,more);region.append(actor,target,back,check,status,details);anchor.append(region);
 const unsubscribe=controller.subscribe(state=>{const current=state.phase==='ready'?state.context:null;actor.textContent=current?`Signed in as ${current.actor.username}`:'No verified signed-in user';target.textContent=current?.impersonating?`Acting as ${current.effectiveUser.username}`:'My account';region.dataset.impersonating=String(current?.impersonating===true);region.dataset.phase=state.phase;status.textContent=state.status;back.hidden=!current?.impersonating;back.disabled=state.phase!=='ready'||state.busy;check.disabled=state.busy;details.hidden=!state.canSwitch;input.disabled=state.busy;search.disabled=state.busy;self.disabled=state.busy;more.hidden=!state.nextCursor;more.disabled=state.busy;input.value=state.query;results.replaceChildren();for(const user of state.users){const li=doc.createElement('li'),button=doc.createElement('button');button.type='button';const isSelf=user.principalId===current?.context.actorId;
    button.textContent=isSelf?user.username+' — My account':'Work privately as '+user.username;
    button.disabled=state.busy;button.onclick=event=>{
     if(isSelf)return controller.returnToSelf();
     if(!event?.isTrusted||doc.hidden||doc.documentElement.dataset.audienceProtected!=='false'||controller.read()!==current)return;
     const meta=doc.defaultView?.lifestreamShellScope?.readBindingMetadata?.();
     if(!meta||meta.principalId!==current.context.actorId||meta.effectiveUserId!==current.context.effectiveUserId||
       doc.defaultView?.lifestreamAuth?.session?.sessionId!==current.context.authenticatedSessionId||!uuid(meta.endpointId)){
       status.textContent='Check this display and your current account before switching.';return;
     }
     return controller.switchUser(user.principalId,false,[meta.endpointId,meta.endpointRevision,meta.sessionRevision].join('/'));
    };li.append(button);results.append(li);}});
 form.onsubmit=event=>{event.preventDefault();void controller.search(input.value);};back.onclick=()=>controller.returnToSelf();self.onclick=()=>controller.returnToSelf();check.onclick=()=>controller.refresh();more.onclick=()=>controller.loadMore();
 return {region,mountTo(container){container.append(region);},dispose(){unsubscribe();region.remove();}};
}
