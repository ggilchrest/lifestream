import {workspaceContextBinding} from './workspace-context.js';

const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const positive=value=>Number.isSafeInteger(value)&&value>0;
const invalid=()=>new Error('Current Assistant access details are unavailable.');
// Project only bounded scalar metadata. Profiles may also contain persona text;
// no other response field is retained or rendered by this owner.
export function projectDailyAssistantAccess(value,targetId,owner){
 const assistant=value?.assistant,profiles=assistant?.profiles,relationships=value?.relationships;
 if(!uuid(targetId)||assistant?.assistantId!==targetId||!Array.isArray(profiles)||profiles.length!==1||!Array.isArray(relationships)||relationships.length>128)throw invalid();
 const profile=profiles[0];
 if(profile?.assistantId!==targetId||!uuid(profile.profileId)||profile.status!=='active'||!positive(profile.revision))throw invalid();
 const ids=new Set();
 for(const r of relationships){if(!r||Object.keys(r).sort().join(',')!=='assistantId,relationshipId,revision,status,userId'||r.assistantId!==targetId||r.userId!==owner.effectiveUserId||!uuid(r.relationshipId)||ids.has(r.relationshipId)||!positive(r.revision)||typeof r.status!=='string'||r.status.length>24)throw invalid();ids.add(r.relationshipId);}
 const active=relationships.filter(r=>r.status==='active');if(active.length>1)throw invalid();
 return {actorId:owner.actorId,effectiveUserId:owner.effectiveUserId,assistantId:assistant.assistantId,profileId:profile.profileId,profileRevision:profile.revision,profileStatus:profile.status,relationship:active.length?{relationshipId:active[0].relationshipId,userId:active[0].userId,revision:active[0].revision,status:active[0].status}:null};
}

export function installDailyAssistantAccess({anchor,targetAssistantId,targetLabel,api,capture,isCurrentOwner,authentication,controller,dialog,document:doc=globalThis.document,window:win=globalThis.window}){
 const read=controller?.read,readState=controller?.readScopeState;
 const root=doc.createElement('section'),check=doc.createElement('button'),status=doc.createElement('p'),details=doc.createElement('details'),summary=doc.createElement('summary'),values=doc.createElement('dl');
 const label=typeof targetLabel==='string'?targetLabel.replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,80):'Assistant';
 check.type='button';check.textContent='View access details for '+(label||'Assistant');status.setAttribute('role','status');status.setAttribute('aria-live','polite');summary.textContent='Identifiers and revisions';details.append(summary,values);details.hidden=true;root.append(check,status,details);anchor.append(root);
 let disposed=false,generation=0,pending=null;
 const scope=()=>{
  try{
   if(disposed||doc.hidden||!anchor.isConnected||anchor.hidden||anchor.closest('[hidden],[inert]')||!dialog.open||win.lifestreamAuth!==authentication||authentication?.mode!=='local-password'||win.lifestreamUserContext!==controller||controller?.read!==read||controller?.readScopeState!==readState||typeof read!=='function'||typeof readState!=='function'||doc.documentElement.dataset.audienceProtected==='true')return null;
   const b=capture(),session=authentication.session;if(!b||b.session!==session||b.controller!==controller||!isCurrentOwner(b))return null;
   const state=readState.call(controller),envelope=read.call(controller),binding=workspaceContextBinding(envelope,session);
   if(state?.phase!=='ready'||state.busy!==false||envelope!==b.envelope||!binding||envelope.impersonating!==false||binding.actorId!==binding.effectiveUserId)return null;
   const after=readState.call(controller);if(after.phase!=='ready'||after.busy!==false||read.call(controller)!==envelope||authentication.session!==session||!isCurrentOwner(b))return null;
   return {binding:b,owner:binding};
  }catch{return null;}
 };
 const same=t=>{const now=scope();return !!now&&t.generation===generation&&['controller','session','envelope','epoch'].every(k=>now.binding[k]===t.binding[k])&&JSON.stringify(now.owner)===t.ownerKey;};
 const clear=()=>{details.hidden=true;details.open=false;values.replaceChildren();};
 const render=()=>{check.disabled=!!pending||!scope();root.setAttribute('aria-busy',String(!!pending));};
 const invalidate=()=>{generation++;pending?.abort.abort();pending=null;clear();status.textContent='Access details have not been checked in this current view.';if(!disposed)render();};
 const field=(name,value)=>{const term=doc.createElement('dt'),definition=doc.createElement('dd');term.textContent=name;definition.textContent=String(value);values.append(term,definition);};
 const inspect=async event=>{
  if(event?.isTrusted!==true||pending)return false;const current=scope();if(!current||!uuid(targetAssistantId))return false;
  const operation={binding:current.binding,ownerKey:JSON.stringify(current.owner),generation,abort:new AbortController()};pending=operation;clear();status.textContent='Checking current account access…';render();let timer;
  try{
   const value=await Promise.race([Promise.resolve().then(()=>{if(pending!==operation||!same(operation))throw invalid();return api('/api/runtime/v1/daily-context?assistantId='+encodeURIComponent(targetAssistantId),{signal:operation.abort.signal});}),new Promise((_,reject)=>{timer=setTimeout(()=>{operation.abort.abort();reject(invalid());},6000);})]);
   if(pending!==operation||!same(operation))return false;const projected=projectDailyAssistantAccess(value,targetAssistantId,current.owner);if(!same(operation))return false;
   field('Context','Your own account');field('Actor',projected.actorId);field('Effective user',projected.effectiveUserId);field('Assistant',projected.assistantId);field('Active profile',projected.profileId);field('Profile revision',projected.profileRevision);field('Profile status',projected.profileStatus);
   if(projected.relationship){field('Relationship',projected.relationship.relationshipId);field('Relationship user',projected.relationship.userId);field('Relationship revision',projected.relationship.revision);field('Relationship status',projected.relationship.status);}else field('Relationship','No active relationship is available for your account.');
   field('Checked at',new Date().toISOString());details.hidden=false;status.textContent=projected.relationship?'Private access was available for this read in your own account.':'Private access was available for this read. An active relationship is unavailable for your account.';return true;
  }catch(error){if(pending===operation&&same(operation)){clear();status.textContent=error?.status===401?'Sign in to view access details.':error?.status===403?'Private access or this Assistant is unavailable for your account.':error?.status===409?'Your account context changed. Reopen Assistants and check again.':'Current Assistant access details are unavailable.';}return false;}
  finally{clearTimeout(timer);if(pending===operation){pending=null;render();}}
 };
 check.onclick=inspect;
 const events=['lifestream-auth','lifestream-user-context','lifestream-audience','lifestream-shell-scope','lifestream-assistant','lifestream-session-context'];
 for(const name of events)win.addEventListener(name,invalidate);doc.addEventListener('visibilitychange',invalidate);dialog.addEventListener('close',invalidate);dialog.addEventListener('cancel',invalidate);
 const dispose=()=>{if(disposed)return;disposed=true;invalidate();for(const name of events)win.removeEventListener(name,invalidate);doc.removeEventListener('visibilitychange',invalidate);dialog.removeEventListener('close',invalidate);dialog.removeEventListener('cancel',invalidate);win.removeEventListener('pagehide',dispose);root.remove();};
 win.addEventListener('pagehide',dispose);invalidate();return {invalidate,dispose};
}
