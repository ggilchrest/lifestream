// Original profile revision APIs; edits stay in this view until explicit Save.
import {workspaceContextBinding} from '/daily/owners/workspace-context.js';
const uuid=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(v);
const copy=value=>structuredClone(value);
const unpreservableFields=Symbol('profile-editor-unpreservable-fields');
export function checkedProfile(value,assistantId){
 if(value?.assistantId!==assistantId||!Array.isArray(value.profiles)||!value.profiles.length)throw Error('Invalid profile response');
 const ids=new Set(),revisions=new Set();
 for(const p of value.profiles){
  if(p.assistantId!==assistantId||!uuid(p.profileId)||!Number.isSafeInteger(p.revision)||p.revision<1||!['active','draft','superseded','retired'].includes(p.status)||ids.has(p.profileId)||revisions.has(p.revision))throw Error('Invalid profile owner');
  ids.add(p.profileId);revisions.add(p.revision);
 }
 const active=value.profiles.filter(p=>p.status==='active');if(active.length!==1)throw Error('Active profile unavailable');
 const latest=value.profiles.reduce((a,b)=>a.revision>b.revision?a:b),persona=latest.corePersona;
 // The original revisions API cannot preserve arbitrary top-level extensions.
 const supported=new Set(['schemaVersion','assistantId','profileId','revision','status','createdAt','createdBy','rollbackOf','displayName','corePersona','adaptivePersonaPolicy','voiceProfile','embodimentProfile','presentationProfile','providerProfile']);
 if(!['adaptivePersonaPolicy','voiceProfile','embodimentProfile','presentationProfile','providerProfile'].every(key=>Object.hasOwn(latest,key))||Object.keys(latest).some(key=>!supported.has(key)))throw Object.assign(Error('Unsupported profile fields'),{code:unpreservableFields});
 if(!['active','draft'].includes(latest.status)||!persona||typeof latest.displayName!=='string'||typeof persona.canonicalName!=='string'||typeof persona.identityStatement!=='string'||!['values','prohibitions','relationshipBoundaries','styleBoundaries'].every(k=>Array.isArray(persona[k])&&persona[k].length&&persona[k].every(x=>typeof x==='string'&&x.trim())))throw Error('Incomplete editable profile');
 return {profile:copy(latest),activeRevision:active[0].revision};
}
export function profileDraftBody(profile,fields){
 const displayName=fields.displayName.trim(),canonicalName=fields.canonicalName.trim(),identityStatement=fields.identityStatement.trim(),styleBoundaries=fields.styleBoundaries.split('\n').map(s=>s.trim()).filter(Boolean);
 if(!displayName||displayName.length>80||!canonicalName||canonicalName.length>120||!identityStatement||identityStatement.length>4000||!styleBoundaries.length||styleBoundaries.some(s=>s.length>1000))throw Error('Complete the name, identity and style fields within their limits.');
 const body={displayName,corePersona:{...copy(profile.corePersona),canonicalName,identityStatement,styleBoundaries},expectedRevision:profile.revision};
 for(const key of ['adaptivePersonaPolicy','voiceProfile','embodimentProfile','presentationProfile','providerProfile'])if(Object.hasOwn(profile,key))body[key]=copy(profile[key]);
 return body;
}
export function installDailyAssistantProfileEditor({anchor,targetAssistantId,api,capture,isCurrentOwner,authentication,controller,dialog,draftCoordinator,captureActivation,document:doc=globalThis.document,window:win=globalThis.window}){
 const read=controller?.read,readState=controller?.readScopeState,root=doc.createElement('section'),heading=doc.createElement('h3'),load=doc.createElement('button'),status=doc.createElement('p'),form=doc.createElement('div');
 heading.textContent='Assistant profile';load.type='button';load.textContent='Edit profile';status.setAttribute('role','status');form.hidden=true;
 const help=doc.createElement('p');help.textContent='Display name labels this Assistant. Identity name and description shape its identity in replies. Personality instructions use one speaking-style instruction per line. Save creates an inactive revision; activate it separately after reviewing.';
 const inputs={};for(const [key,label,multiline,max] of [['displayName','Display name',false,80],['canonicalName','Name used in replies',false,120],['identityStatement','Description and identity',true,4000],['styleBoundaries','Personality and speaking style — one instruction per line',true,null]]){const wrapper=doc.createElement('label'),input=doc.createElement(multiline?'textarea':'input');wrapper.textContent=label;if(max)input.maxLength=max;if(multiline)input.rows=3;input.name=key;wrapper.append(input);form.append(wrapper);inputs[key]=input;}
 const save=doc.createElement('button'),activate=doc.createElement('button');save.type=activate.type='button';save.textContent='Save inactive revision';activate.textContent='Activate reviewed revision';form.append(save,activate);root.append(heading,load,help,status,form);anchor.append(root);
 let disposed=false,generation=0,pending=null,baseline=null,activeRevision=null,loadedTicket=null,uncertain=false;
 const scope=(interactive=true)=>{
  try{
   if(disposed||doc.hidden||!anchor.isConnected||anchor.hidden||anchor.closest('[hidden]')||interactive&&anchor.closest('[inert]')||!dialog.open||win.lifestreamAuth!==authentication||authentication?.mode!=='local-password'||win.lifestreamUserContext!==controller||controller?.read!==read||controller?.readScopeState!==readState||typeof read!=='function'||typeof readState!=='function'||doc.documentElement.dataset.audienceProtected==='true')return null;
   const b=capture(),session=authentication.session;if(!b||b.session!==session||b.controller!==controller||!isCurrentOwner(b))return null;
   const state=readState.call(controller),envelope=read.call(controller),binding=workspaceContextBinding(envelope,session);
   if(state?.phase!=='ready'||state.busy!==false||envelope!==b.envelope||!binding||envelope.impersonating!==false||binding.actorId!==binding.effectiveUserId)return null;
   const after=readState.call(controller);if(after.phase!=='ready'||after.busy!==false||read.call(controller)!==envelope||authentication.session!==session||!isCurrentOwner(b))return null;
   return {binding:b,owner:binding};
  }catch{return null;}
 };
 const ticket=()=>{const s=scope();return s?{binding:s.binding,ownerKey:JSON.stringify(s.owner),generation}:null;};
 const same=(t,interactive=true)=>{const now=scope(interactive);return !!t&&!!now&&generation===t.generation&&['controller','session','envelope','epoch'].every(k=>now.binding[k]===t.binding[k])&&JSON.stringify(now.owner)===t.ownerKey;};
 const fields=()=>Object.fromEntries(Object.entries(inputs).map(([key,input])=>[key,input.value]));
 const stored=p=>({displayName:p.displayName,canonicalName:p.corePersona.canonicalName,identityStatement:p.corePersona.identityStatement,styleBoundaries:p.corePersona.styleBoundaries.join('\n')});
 const dirty=()=>!!pending&&!pending.confirmed||!!baseline&&same(loadedTicket,false)&&JSON.stringify(fields())!==JSON.stringify(stored(baseline));
 const render=()=>{const current=same(loadedTicket),blocked=!!pending||!current||uncertain;load.disabled=!!pending||!scope();for(const input of Object.values(inputs))input.disabled=blocked;save.disabled=blocked||!dirty();activate.disabled=blocked||dirty()||baseline?.status!=='draft';root.setAttribute('aria-busy',String(!!pending));};
 const fill=()=>{if(baseline)for(const [key,value] of Object.entries(stored(baseline)))inputs[key].value=value;render();};
 const invalidate=()=>{generation++;pending?.abort.abort();pending=null;baseline=null;activeRevision=null;loadedTicket=null;uncertain=false;for(const input of Object.values(inputs))input.value='';form.hidden=true;status.textContent='Profile editing needs a current private account. Reopen Edit profile after it is ready.';draftCoordinator.invalidate();if(!disposed)render();};
 const draftOwner={id:'daily-profile-'+targetAssistantId,destination:'assistants',scope:()=>!pending&&same(loadedTicket,false)?JSON.stringify([loadedTicket.ownerKey,loadedTicket.binding.epoch,generation,baseline?.revision]):null,isDirty:dirty,discard:()=>{if(pending||!same(loadedTicket,false))return false;fill();queueMicrotask(()=>{if(!disposed)render();});return true;},focus:()=>inputs.displayName.focus()};
 const unregister=draftCoordinator.register(draftOwner);
 for(const input of Object.values(inputs))input.addEventListener('input',()=>{if(same(loadedTicket)&&!pending){status.textContent='Unsaved profile edits. Save an inactive revision or keep editing.';render();}});
 const operation=async(kind,event)=>{
  if(event?.isTrusted!==true||pending||!uuid(targetAssistantId))return false;
  const t=ticket();if(!t||kind!=='load'&&(!same(loadedTicket)||uncertain))return false;
  if(kind==='load'&&dirty())return false;if(kind==='activate'&&(dirty()||baseline?.status!=='draft'))return false;
  let body;try{if(kind==='save')body=profileDraftBody(baseline,fields());if(kind==='activate')body={profileId:baseline.profileId,expectedActiveRevision:activeRevision};}catch{status.textContent='Complete the name, identity and style fields within their limits.';return false;}
  let handoff=null;if(kind==='activate')try{const captured=captureActivation?.();if(typeof captured==='function')handoff=captured;}catch{}
  const op={abort:new AbortController(),ticket:t,dispatched:false};pending=op;render();let timer;
  try{
   const value=await Promise.race([Promise.resolve().then(()=>{if(pending!==op||!same(t))throw Error('Retired profile owner');op.dispatched=true;return api('/api/admin/v1/assistants/'+targetAssistantId+(kind==='save'?'/revisions':kind==='activate'?'/activate':''),{...(kind==='load'?{}:{method:'POST',body:JSON.stringify(body)}),signal:op.abort.signal});}),new Promise((_,reject)=>{timer=setTimeout(()=>{op.abort.abort();reject(Error('Profile request deadline'));},6000);})]);
   if(pending!==op||!same(t))return false;
   if(kind==='load'){const checked=checkedProfile(value,targetAssistantId);baseline=checked.profile;activeRevision=checked.activeRevision;loadedTicket=t;uncertain=false;form.hidden=false;fill();status.textContent='Editing saved revision '+baseline.revision+'. Active revision '+activeRevision+'. Changes are not active until explicitly activated.';}
   else if(kind==='save'){
    const p=value?.profile;if(!p||p.assistantId!==targetAssistantId||!uuid(p.profileId)||p.revision!==baseline.revision+1||p.status!=='draft'||JSON.stringify(p.corePersona)!==JSON.stringify(body.corePersona)||p.displayName!==body.displayName)throw Error('Unverified saved revision');
    for(const key of ['adaptivePersonaPolicy','voiceProfile','embodimentProfile','presentationProfile','providerProfile'])if(Object.hasOwn(body,key)&&JSON.stringify(p[key])!==JSON.stringify(body[key]))throw Error('Changed preserved profile field');
    baseline=copy(p);fill();status.textContent='Inactive revision '+p.revision+' saved. Review it, then activate explicitly.';
   }else{
    const p=value?.profile;if(!p||p.profileId!==baseline.profileId||p.assistantId!==targetAssistantId||p.revision!==baseline.revision||p.status!=='active'||p.displayName!==baseline.displayName||JSON.stringify(p.corePersona)!==JSON.stringify(baseline.corePersona))throw Error('Unverified active revision');
    for(const key of ['adaptivePersonaPolicy','voiceProfile','embodimentProfile','presentationProfile','providerProfile'])if(JSON.stringify(p[key])!==JSON.stringify(baseline[key]))throw Error('Changed preserved active profile field');
    op.confirmed=true;clearTimeout(timer);baseline=copy(p);activeRevision=p.revision;fill();status.textContent='Revision '+p.revision+' is active. Reopen Assistants and choose this profile to refresh the current conversation view.';
    if(handoff){
     let refreshed=false;try{refreshed=await handoff(Object.freeze({assistantId:targetAssistantId,profileId:p.profileId,profileRevision:p.revision,voiceRef:p.voiceProfile??null,expectedActiveRevision:body.expectedActiveRevision}))===true;}catch{}
     if(same(t))status.textContent=refreshed?'Revision '+p.revision+' is active and the current Assistant refreshed.':'Revision '+p.revision+' is active. The current view was kept; reopen Assistants and choose this profile when ready.';
    }
   }
   return true;
  }catch(error){if(pending===op&&same(t)){if(kind!=='load'&&op.dispatched){uncertain=true;status.textContent='The profile change could not be confirmed. Close this editor and reopen it to check saved revisions before making another change.';}else status.textContent=error?.code===unpreservableFields?'This profile includes fields this editor cannot preserve. Nothing was changed.':error?.status===401?'Sign in to edit profiles.':error?.status===403?'Profile editing is unavailable for this account.':error?.status===409?'The profile changed. Reopen the editor before continuing.':'The profile could not be loaded.';}return false;}
  finally{clearTimeout(timer);if(pending===op){pending=null;render();}}
 };
 load.onclick=e=>operation('load',e);save.onclick=e=>operation('save',e);activate.onclick=e=>operation('activate',e);
 const events=['lifestream-auth','lifestream-user-context','lifestream-audience','lifestream-shell-scope','lifestream-assistant','lifestream-session-context'];for(const name of events)win.addEventListener(name,invalidate);doc.addEventListener('visibilitychange',invalidate);dialog.addEventListener('close',invalidate);
 const dispose=()=>{if(disposed)return;disposed=true;invalidate();unregister();for(const name of events)win.removeEventListener(name,invalidate);doc.removeEventListener('visibilitychange',invalidate);dialog.removeEventListener('close',invalidate);win.removeEventListener('pagehide',dispose);root.remove();};win.addEventListener('pagehide',dispose);render();return {dispose,invalidate,available:()=>!!scope()};
}
