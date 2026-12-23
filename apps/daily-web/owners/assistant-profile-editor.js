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
 // Never activate unrelated edits from an older, unreviewed draft.
 const latest=value.profiles.reduce((a,b)=>a.revision>b.revision?a:b);
 const profile=active[0],persona=profile.corePersona;
 // The original revisions API cannot preserve arbitrary top-level extensions.
 const supported=new Set(['schemaVersion','assistantId','profileId','revision','status','createdAt','createdBy','rollbackOf','displayName','corePersona','adaptivePersonaPolicy','voiceProfile','embodimentProfile','presentationProfile','providerProfile']);
 if(!['adaptivePersonaPolicy','voiceProfile','embodimentProfile','presentationProfile','providerProfile'].every(key=>Object.hasOwn(profile,key))||Object.keys(profile).some(key=>!supported.has(key)))throw Object.assign(Error('Unsupported profile fields'),{code:unpreservableFields});
 if(!['active','draft'].includes(latest.status)||!persona||typeof profile.displayName!=='string'||typeof persona.canonicalName!=='string'||typeof persona.identityStatement!=='string'||!['values','prohibitions','relationshipBoundaries','styleBoundaries'].every(k=>Array.isArray(persona[k])&&persona[k].length&&persona[k].every(x=>typeof x==='string'&&x.trim())))throw Error('Incomplete editable profile');
 return {profile:copy(profile),latest:copy(latest)};
}
export function profileDraftBody(profile,fields){
 const displayName=fields.displayName.trim(),canonicalName=fields.canonicalName.trim(),identityStatement=fields.identityStatement.trim(),styleBoundaries=fields.styleBoundaries.split('\n').map(s=>s.trim()).filter(Boolean);
 if(!displayName||displayName.length>80||!canonicalName||canonicalName.length>120||!identityStatement||identityStatement.length>4000||!styleBoundaries.length||styleBoundaries.some(s=>s.length>1000))throw Error('Complete the name, identity and style fields within their limits.');
 const body={displayName,corePersona:{...copy(profile.corePersona),canonicalName,identityStatement,styleBoundaries},expectedRevision:profile.revision};
 for(const key of ['adaptivePersonaPolicy','voiceProfile','embodimentProfile','presentationProfile','providerProfile'])if(Object.hasOwn(profile,key))body[key]=copy(profile[key]);
 return body;
}
export function installDailyAssistantProfileEditor({anchor,targetAssistantId,api,capture,isCurrentOwner,authentication,controller,dialog,draftCoordinator,captureActivation,onSaved,document:doc=globalThis.document,window:win=globalThis.window}){
 const read=controller?.read,readState=controller?.readScopeState;
 const root=doc.createElement('section'),form=doc.createElement('div'),status=doc.createElement('p');
 root.className='assistant-editor';form.className='assistant-fields';
 status.setAttribute('role','status');form.hidden=true;
 const inputs={};
 for(const [key,label,multiline,max] of [
  ['displayName','Display name',false,80],['canonicalName','Name used in replies',false,120],
  ['identityStatement','Identity and purpose',true,4000],['styleBoundaries','Speaking style',true,null]
 ]){
  const wrapper=doc.createElement('label'),input=doc.createElement(multiline?'textarea':'input');
  wrapper.textContent=label;
  if(max)input.maxLength=max;
  if(multiline)input.rows=2;
  input.name=key;wrapper.append(input);form.append(wrapper);inputs[key]=input;
  if(key==='styleBoundaries'){
   const hint=doc.createElement('small');hint.textContent='One instruction per line.';wrapper.append(hint);
  }
 }
 const actions=doc.createElement('div'),save=doc.createElement('button'),retry=doc.createElement('button');
 actions.className='assistant-save';save.type=retry.type='button';
 save.textContent='Save';save.className='assistant-save-button';retry.hidden=true;
 actions.append(status,retry,save);root.append(form,actions);anchor.append(root);
 let disposed=false,generation=0,pending=null,baseline=null,latest=null,loadedTicket=null,retrySave=null,conflict=false;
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
 const dirty=()=>!!pending?.write&&!pending.confirmed||!!baseline&&same(loadedTicket,false)&&JSON.stringify(fields())!==JSON.stringify(stored(baseline));
 const render=()=>{
  const current=same(loadedTicket),blocked=!!pending||!current||!!retrySave||conflict;
  for(const input of Object.values(inputs))input.disabled=blocked;
  save.hidden=!baseline||!!retrySave||conflict;save.disabled=blocked||!dirty();
  retry.hidden=!!pending||!scope()||!!baseline&&!retrySave&&!conflict;
  retry.textContent=conflict?'Reload profile':retrySave?'Retry save':'Try again';
  root.setAttribute('aria-busy',String(!!pending));
 };
 const fill=()=>{if(baseline)for(const [key,value] of Object.entries(stored(baseline)))inputs[key].value=value;render();};
 const invalidate=()=>{
  generation++;pending?.abort.abort();pending=baseline=latest=loadedTicket=retrySave=null;conflict=false;
  for(const input of Object.values(inputs))input.value='';
  form.hidden=true;status.textContent='';draftCoordinator.invalidate();if(!disposed)render();
 };
 const draftOwner={id:'daily-profile-'+targetAssistantId,destination:'assistants',
  scope:()=>!pending&&same(loadedTicket,false)?JSON.stringify([loadedTicket.ownerKey,loadedTicket.binding.epoch,generation,baseline?.revision]):null,
  isDirty:dirty,discard:()=>{if(pending||!same(loadedTicket,false))return false;fill();queueMicrotask(()=>{if(!disposed)render();});return true;},
  focus:()=>inputs.displayName.focus()};
 const unregister=draftCoordinator.register(draftOwner);
 for(const input of Object.values(inputs))input.addEventListener('input',()=>{
  if(same(loadedTicket)&&!pending){status.textContent=dirty()?'Saving updates this Assistant for everyone.':'';render();}
 });

 const base='/api/admin/v1/assistants/'+targetAssistantId;
 const current=op=>pending===op&&same(op.ticket);
 const call=async(op,suffix='',body=null)=>{
  if(!current(op))throw Error('Profile no longer selected');
  let timer;
  try{
   const value=await Promise.race([
    api(base+suffix,{...(body?{method:'POST',body:JSON.stringify(body)}:{}),signal:op.abort.signal}),
    new Promise((_,reject)=>{timer=setTimeout(()=>{op.abort.abort();reject(Error('Profile request timed out'));},6000);})
   ]);
   if(!current(op))throw Error('Profile no longer selected');
   return value;
  }finally{clearTimeout(timer);}
 };
 const load=async()=>{
  const t=ticket();if(!t||pending||!uuid(targetAssistantId))return;
  const op={ticket:t,abort:new AbortController()};pending=op;
  status.textContent='Loading profile…';render();
  try{
   const checked=checkedProfile(await call(op),targetAssistantId);
   if(!current(op))return;
   baseline=checked.profile;latest=checked.latest;loadedTicket=t;retrySave=null;conflict=false;
   form.hidden=false;fill();status.textContent='';
  }catch(error){
   if(current(op)){
    if(error.status===403||error.status===401){invalidate();status.textContent='Profile editing is unavailable for this account.';}
    else status.textContent=error.code===unpreservableFields?'This profile needs to be edited in the control room.':'Couldn’t load the profile.';
   }
  }finally{if(pending===op){pending=null;render();}}
 };
 const matches=(p,body)=>p?.assistantId===targetAssistantId&&uuid(p.profileId)&&p.revision===body.expectedRevision+1&&
  ['displayName','corePersona','adaptivePersonaPolicy','voiceProfile','embodimentProfile','presentationProfile','providerProfile']
   .every(key=>JSON.stringify(p[key])===JSON.stringify(body[key]));
 const stale=()=>Object.assign(Error('Changed profile'),{status:409});
 const saveProfile=async event=>{
  if(event?.isTrusted!==true||pending||!same(loadedTicket)||conflict||!dirty())return;
  let change=retrySave;
  if(!change)try{
   change={body:{...profileDraftBody(baseline,fields()),expectedRevision:latest.revision},draftId:null};
  }catch{status.textContent='Complete both names, identity and speaking style. Use at most 1,000 characters per style instruction.';return;}
  const op={ticket:loadedTicket,write:true,abort:new AbortController()};
  const handoff=captureActivation?.(),expectedActiveRevision=baseline.revision;
  pending=op;status.textContent='Saving…';render();
  try{
   let confirmed;
   if(retrySave){
    // A lost response could mean either request committed. Read first. Only
    // resume the same changes under the original account and active profile.
    const fresh=checkedProfile(await call(op),targetAssistantId);
    const ours=p=>matches(p,change.body)&&p.createdBy===op.ticket.binding.session.principalId&&
      (!change.draftId||change.draftId===p.profileId);
    if(ours(fresh.profile))confirmed=fresh.profile;
    else if(fresh.profile.profileId!==baseline.profileId)throw stale();
    else if(fresh.latest.status==='draft'&&ours(fresh.latest))change.draftId=fresh.latest.profileId;
    else if(change.draftId||fresh.latest.profileId!==latest.profileId)throw stale();
   }
   if(!confirmed&&!change.draftId){
    const {profile}=await call(op,'/revisions',change.body);
    if(!matches(profile,change.body)||profile.status!=='draft')throw Error('Unverified saved profile');
    change.draftId=profile.profileId;
   }
   if(!confirmed){
    const {profile}=await call(op,'/activate',{profileId:change.draftId,expectedActiveRevision});
    if(!matches(profile,change.body)||profile.profileId!==change.draftId||profile.status!=='active')throw Error('Unverified active profile');
    confirmed=profile;
   }
   if(!current(op))return;
   op.confirmed=true;retrySave=null;baseline=latest=copy(confirmed);fill();status.textContent='Saved.';
   onSaved?.(confirmed.displayName);
   if(typeof handoff==='function')await handoff(Object.freeze({assistantId:targetAssistantId,profileId:confirmed.profileId,
    profileRevision:confirmed.revision,voiceRef:confirmed.voiceProfile??null,expectedActiveRevision}));
  }catch(error){
   if(!current(op)||op.confirmed)return;
   if(error.status===401||error.status===403){invalidate();status.textContent='Sign in again to edit this profile.';}
   else if(error.status===409){conflict=true;retrySave=null;status.textContent='The profile changed elsewhere. Reload to discard your edits and review the latest profile.';}
   else if(error.status===422&&!change.draftId){status.textContent='Check the profile fields and save again.';}
   else {retrySave=change;status.textContent='Couldn’t confirm the save. Retry to check what was saved and finish the update.';}
  }finally{if(pending===op){pending=null;render();}}
 };
 save.onclick=saveProfile;
 retry.onclick=event=>event.isTrusted&&(retrySave?saveProfile(event):load());
 const events=['lifestream-auth','lifestream-user-context','lifestream-audience','lifestream-shell-scope','lifestream-assistant','lifestream-session-context'];
 for(const name of events)win.addEventListener(name,invalidate);
 doc.addEventListener('visibilitychange',invalidate);dialog.addEventListener('close',invalidate);
 const dispose=()=>{
  if(disposed)return;disposed=true;invalidate();unregister();
  for(const name of events)win.removeEventListener(name,invalidate);
  doc.removeEventListener('visibilitychange',invalidate);dialog.removeEventListener('close',invalidate);win.removeEventListener('pagehide',dispose);root.remove();
 };
 win.addEventListener('pagehide',dispose);void load();
 return {dispose,invalidate,available:()=>!!scope()};
}
