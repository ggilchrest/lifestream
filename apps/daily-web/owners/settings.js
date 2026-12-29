import {settingsRoutes,searchSettingsMetadata} from './settings-routes.js';
import {admitUnifiedDesktopProducer} from './unified-desktop-contracts.js';

const denied=error=>[401,403,423].includes(error?.status);
const text=value=>typeof value==='string'&&value.length>0?value:null;
// Internal scope keys are fences, never search metadata or displayed values.
function normalize(value){
 if(!value||!text(value.principalId)||!text(value.sessionId))return null;
 const envelope=value.userContext,context=envelope?.context;
 if(Object.hasOwn(value,'userContext')&&!envelope)return null;
 return {principalId:value.principalId,sessionId:value.sessionId,assistantId:text(value.assistantId),relationshipId:text(value.relationshipId),relationshipUserId:text(value.relationshipUserId),effectiveUserId:text(context?.effectiveUserId??value.effectiveUserId)??value.principalId,endpointRef:text(value.endpointRef),contextGeneration:Number.isSafeInteger(value.contextGeneration)?value.contextGeneration:null,effectiveGeneration:Number.isSafeInteger(context?.generation)?context.generation:null,contextRef:text(envelope?.contextRef),scopeFence:value.scopeFence??null};
}
function admitContext(value,selected){const c=value?.context;return admitUnifiedDesktopProducer('effective-subject',value?.producerPin)&&c?.schemaVersion==='1.0.0'&&c.actorId===selected.principalId&&c.authenticatedSessionId===selected.sessionId&&c.effectiveUserId===selected.effectiveUserId&&value.actor?.principalId===c.actorId&&value.effectiveUser?.principalId===c.effectiveUserId&&typeof value.actor.systemAdministrator==='boolean'&&typeof value.impersonating==='boolean'&&value.impersonating===(c.actorId!==c.effectiveUserId)&&(!value.impersonating||value.actor.systemAdministrator===true)&&Number.isSafeInteger(c.generation)&&c.generation>=0&&Number.isSafeInteger(c.authorityRevision)&&c.authorityRevision>=0&&text(c.installationId)&&text(value.contextRef)&&(selected.effectiveGeneration===null||selected.effectiveGeneration===c.generation)&&(!selected.contextRef||selected.contextRef===value.contextRef);}
export function createSettingsDirectory({api,scope,navigate,navigateExternal=async()=>false}){
 let generation=0,key=null,admitted=null,query='',status='Sign in to view your settings directory.',availability={},disposed=false,sequence=0,setupFacts=[],lastDevice=null;
 const listeners=new Set(),scopeKey=()=>JSON.stringify(normalize(scope())),emit=()=>{for(const fn of listeners)fn(snapshot());};
 const current=ticket=>!disposed&&ticket.generation===generation&&ticket.key===scopeKey()&&ticket.key===key;
 const eligible=item=>item.scope==='administration'?(availability.authority===true||availability.skills===true||availability.proposals===true):availability[item.scope]===true;
 const project=item=>item.inventoryRow===30&&availability.authority!==true?{...item,label:'Skills and configuration proposals',destination:availability.skills===true?'skills':'proposals',help:'Owner-backed Skill revisions and exact-change review.',synonyms:'skills proposals revision review',relatedDestinations:item.relatedDestinations.filter(id=>id==='skills'?availability.skills===true:id==='proposals'?availability.proposals===true:false)}:item;
 const snapshot=()=>({generation,query,status,authenticated:!!admitted,hasAssistant:availability.assistant===true,availability:{...availability},results:searchSettingsMetadata(query,eligible,project),unavailableScopes:['self','assistant','relationship','session','authority'].filter(kind=>availability[kind]!==true)});
 const reset=message=>{generation++;sequence++;key=scopeKey();admitted=null;availability={};query='';setupFacts=[];status=message;emit();};
 const sync=()=>{if(key!==scopeKey())reset('Scope changed. Check availability for your current account and selected Assistant.');};
 const refresh=async()=>{
  sync();const selected=normalize(scope()),ticket={generation,key,sequence:++sequence};
  if(!selected){reset('Sign in to view your settings directory.');return false;}
  status='Checking current account and selected owner availability…';emit();
  try{
   const actor=await api('/api/auth/v1/session');
   if(!current(ticket)||ticket.sequence!==sequence)return false;
   if(actor?.principalId!==selected.principalId||actor?.sessionId!==selected.sessionId){reset('Account changed. Settings are unavailable until the current scope is checked.');return false;}
   const context=await api('/api/auth/v1/user-context');if(!current(ticket)||ticket.sequence!==sequence)return false;
   if(!admitContext(context,selected)){reset('Effective-user context could not be verified. Settings remain unavailable.');return false;}
   let runtimeSetup=null;const next={account:true,authority:context.actor.systemAdministrator===true},facts=new Map(),basis=JSON.stringify([selected.principalId,selected.sessionId,selected.effectiveUserId,context.context.generation,context.contextRef,selected.assistantId]);const fact=(id,state,revision)=>facts.set(id,{id,state,basis:basis+':'+JSON.stringify(revision)});const publishFacts=()=>{setupFacts=['profile','relationship','device','voice','appearance','privacy','pairing','notifications'].map(id=>facts.get(id)??{id,state:'unavailable',basis:basis+':unavailable'});};
   try{const body=await api('/api/admin/v1/people/me');if(!current(ticket)||ticket.sequence!==sequence)return false;next.self=Array.isArray(body?.profiles)&&(body.identity===null||body.identity?.principalId===selected.effectiveUserId);if(next.self){const active=body.profiles.find(item=>item.status==='active'&&item.userId===(body.identity?.userId??selected.effectiveUserId)&&Number.isSafeInteger(item.revision)&&typeof item.profileId==='string');fact('profile',active?'complete':'missing',active?[active.profileId,active.revision]:null);}}
   catch(error){if(!current(ticket)||ticket.sequence!==sequence)return false;if(denied(error))throw error;next.self=false;}
   const probes=[];
   if(selected.assistantId)probes.push(['assistant',`/api/admin/v1/assistants/${encodeURIComponent(selected.assistantId)}`,body=>body?.assistantId===selected.assistantId]);
   if(selected.assistantId&&selected.relationshipId&&selected.relationshipUserId===selected.effectiveUserId)probes.push(['relationship',`/api/admin/v1/assistants/${encodeURIComponent(selected.assistantId)}/relationships/${encodeURIComponent(selected.relationshipId)}`,body=>body?.relationship?.relationshipId===selected.relationshipId&&body.relationship.userId===selected.effectiveUserId]);
   if(selected.assistantId)probes.push(['owner-administration',`/api/authority/v1/assistants/${encodeURIComponent(selected.assistantId)}/availability`,body=>{if(body?.schemaVersion!=='1.0.0'||body.assistantId!==selected.assistantId||body.principalId!==selected.effectiveUserId||body.grantsAuthority!==false)return false;next.capabilities=body.operations?.capabilities?.discover===true||body.operations?.grants?.inspect===true;next.skills=body.operations?.skills?.inspect===true;next.proposals=body.operations?.proposals?.readById===true;return true;}]);
   probes.push(['session','/api/runtime/v1/session-context',body=>{const remote=body?.shellPreferenceScope;return !!body&&!body.ended&&['unknown','authenticatedSession'].includes(body.runtimeSelfContext?.audienceScope)&&Number.isSafeInteger(body.revision)&&body.revision>=0&&body.contextGeneration===body.revision&&remote?.authenticatedSessionId===selected.sessionId&&remote.scope?.actorId===selected.principalId&&remote.scope?.effectiveUserId===selected.effectiveUserId&&admitUnifiedDesktopProducer('shell-preferences',remote.producerPin)&&typeof body.endpoint?.endpointId==='string'&&remote.scope?.endpointRef===body.endpoint.endpointId&&(!selected.endpointRef||selected.endpointRef===body.endpoint.endpointId)&&(selected.contextGeneration===null||selected.contextGeneration===body.contextGeneration); }]);
   let scopedDenied=false;
   const checkProbes=batch=>Promise.all(batch.map(async([kind,path,accept])=>{
    try{const body=await api(path);if(current(ticket)&&ticket.sequence===sequence&&!scopedDenied){next[kind]=accept(body);if(next[kind]&&kind==='relationship'){const r=body.relationship;fact('relationship',['active','skipped'].includes(r.status)&&Number.isSafeInteger(r.revision)?'complete':'unavailable',[r.relationshipId,r.revision,r.status]);}if(next[kind]&&kind==='session'){runtimeSetup=body.runtimeSelfContext;const device={scopeBasis:basis,endpoint:body.endpoint.endpointId,revision:body.revision};fact('device',Number.isSafeInteger(device.revision)?lastDevice?.scopeBasis===device.scopeBasis&&(lastDevice.endpoint!==device.endpoint||lastDevice.revision!==device.revision)?'changed':'complete':'unavailable',[device.endpoint,device.revision]);lastDevice=device;}}}
    catch(error){if(current(ticket)&&ticket.sequence===sequence){
      // This exact privacy denial follows the notifications owner's separate
      // authority check. Keep that optional setup step unavailable without
      // discarding fresh, independently checked relationship/session owners.
      if(kind==='setup-notifications'&&error?.status===403&&error.code==='urgent_private_destination_required'){next[kind]=false;return;}
      if(error?.status===403){if(!scopedDenied){scopedDenied=true;ticket.generation=++generation;query='';availability={account:true,self:next.self===true,authority:next.authority===true};for(const id of facts.keys())if(id!=='profile')facts.delete(id);publishFacts();admitted=selected;status='Selected owner access is unavailable. Search was cleared; checked account and personal settings remain available.';emit();}return;}if(denied(error)){reset('Access is no longer available. Cached settings search was cleared.');throw error;}if(!scopedDenied)next[kind]=false;}}
   }));
   await checkProbes(probes);
   if(!current(ticket)||ticket.sequence!==sequence)return false;
   if(!scopedDenied&&next.assistant===true&&next.session===true){
     const assistant='/api/admin/v1/assistants/'+encodeURIComponent(selected.assistantId),setupProbes=[
       ['setup-voice',assistant+'/voices',body=>{if(body?.scope!=='saved-assistant-voice'||typeof body.providerBinding!=='string'||!body.providerBinding||!Array.isArray(body.voices)||body.voices.length>16||!Array.isArray(body.deliveryModes))return false;const selectedVoice=body.voices.find(item=>item.voiceRef===body.activeVoiceRef),configured=runtimeSetup?.modalityFacts?.speechGeneration?.configured===true;fact('voice',!configured?'unavailable':body.activeVoiceRef?selectedVoice?.compatible===true&&Number.isSafeInteger(selectedVoice.revision)&&selectedVoice.revision>=0&&Number.isSafeInteger(body.activeProfileRevision)?'complete':'unavailable':Number.isSafeInteger(body.activeProfileRevision)?'complete':'missing',[body.providerBinding,body.activeProfileRevision,selectedVoice?.voiceRef??null,selectedVoice?.revision??null,configured]);return true;}],
       ['setup-appearance','/api/runtime/v1/presentation',body=>{if(body?.endpointId!==lastDevice?.endpoint||lastDevice?.scopeBasis!==basis||typeof body?.endpointId!=='string'||!body.neutral||!Array.isArray(body.packages)||!body.selection)return false;const chosen=body.selection.override??body.selection.default,known=chosen&&Number.isSafeInteger(chosen.revision)&&chosen.revision>=0&&[body.neutral,...body.packages].some(item=>item.id===chosen.id&&item.digest===chosen.digest);fact('appearance',chosen?known?'complete':'unavailable':'missing',[body.endpointId,chosen?.id??null,chosen?.digest??null,chosen?.revision??null,body.selection.overrideRevision??null]);return true;}],
       ['setup-pairing','/api/runtime/v1/my-channel-pairings',body=>{if(body?.schemaVersion!=='1.0.0'||typeof body.transportReady!=='boolean'||!Array.isArray(body.subscriptions)||body.subscriptions.length>64||body.subscriptions.some(item=>item.principalId!==selected.effectiveUserId||!Number.isSafeInteger(item.revision)||item.revision<0))return false;const rows=body.subscriptions.filter(item=>item.assistantId===selected.assistantId);fact('pairing',!body.transportReady?'unavailable':rows.some(item=>item.status==='unpaired'&&item.pairing?.state==='paired')?'complete':'missing',rows.map(item=>[item.id,item.revision,item.status,item.pairing?.revision??null,item.pairing?.state??null]));return true;}],
       ['setup-notifications','/api/runtime/v1/urgent?'+new URLSearchParams({assistantId:selected.assistantId}),body=>{if(typeof body?.configured!=='boolean'||!Number.isSafeInteger(body.settings?.revision)||body.settings.revision<0||!Array.isArray(body.settings.rules))return false;fact('notifications',body.configured?body.settings.revision>0?'complete':'missing':'unavailable',[body.configured,body.settings.revision]);return true;}]
     ];
     if(next.relationship===true)setupProbes.push(['setup-privacy',assistant+'/relationships/'+encodeURIComponent(selected.relationshipId)+'/privacy',body=>{if(!['current','missing','stale','invalid'].includes(body?.currency)||!Number.isSafeInteger(body.epoch)||body.epoch<0||!Number.isSafeInteger(body.relationshipRevision)||body.relationshipRevision<0||!Array.isArray(body.actions)||!body.actions.length)return false;fact('privacy',body.currency==='current'?'complete':'unavailable',[body.currency,body.epoch,body.relationshipRevision]);return true;}]);
     await checkProbes(setupProbes);
   }
   if(!current(ticket)||ticket.sequence!==sequence)return false;
   if(scopedDenied)return false;
   next.relationship=next.assistant===true&&next.relationship===true;
   next.session=next.assistant===true&&next.session===true;
   publishFacts();admitted=selected;availability=next;status='Search control descriptions only. Existing owners check supported controls and every operation. Account security and installation authority remain bound to the real actor.';emit();return true;
  }catch(error){if(current(ticket)&&ticket.sequence===sequence){if(denied(error))reset('Access is no longer available. Cached settings search was cleared.');else{admitted=null;availability={};status='Settings availability could not be checked. Retry without changing any settings.';emit();}}return false;}
 };
 return {
  snapshot,subscribe(fn){listeners.add(fn);fn(snapshot());return()=>listeners.delete(fn);},refresh,
  readSetup(){sync();return admitted&&key===scopeKey()?setupFacts.map(item=>({...item})):[];},
  scopeIsCurrent(){return !disposed&&!!admitted&&key===scopeKey();},
  search(value){sync();query=String(value??'').slice(0,200);emit();return snapshot().results;},
  invalidate(){reset('Scope changed. Check availability for your current account and selected Assistant.');},
  async open(familyId,destination,requestId=null){sync();const family=snapshot().results.find(item=>item.id===familyId);if(!family||!eligible(family))return false;const route=settingsRoutes.find(item=>item.id===(destination??family.destination));if(!route||!family.relatedDestinations.includes(route.id))return false;const ticket={generation,key},isCurrent=()=>current(ticket)&&eligible(family);const result=route.external?await navigateExternal(route.href,{isCurrent,requestId,settingsFamily:family.id}):await navigate(route.id,{isCurrent,requestId,settingsFamily:family.id});return result!==false&&isCurrent();},
  dispose(){disposed=true;generation++;listeners.clear();}
 };
}

export function installSettings({anchor,api,scope,navigate,navigateExternal,canRefresh=()=>false,document:doc=document,window:win=window}){
 const model=createSettingsDirectory({api,scope,navigate,navigateExternal});
 const heading=doc.createElement('h2');heading.textContent='Find a setting';
 const label=doc.createElement('label');label.textContent='Search settings descriptions';
 const query=doc.createElement('input');query.type='search';query.maxLength=200;query.id='settings-directory-query';label.setAttribute('for',query.id);label.append(query);
 const scopeHeader=doc.createElement('p'),status=doc.createElement('p');status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 const refresh=doc.createElement('button');refresh.type='button';refresh.textContent='Check current availability';
 const results=doc.createElement('div');results.setAttribute('aria-label','Settings search results');
 const limitation=doc.createElement('p');limitation.textContent='No setting is changed here. Temporary microphone, output, camera and audience controls remain in their existing session owners. Missing owners and unverified administration remain unavailable; no account or Assistant is selected automatically.';
 anchor.replaceChildren(heading,scopeHeader,label,refresh,status,results,limitation);
 const unsubscribe=model.subscribe(state=>{
  query.value=state.query;query.disabled=!state.authenticated;const effective=scope()?.userContext;scopeHeader.textContent=state.authenticated?(effective?.impersonating?'Acting as '+effective.effectiveUser.username+' · real administrator '+effective.actor.username:state.hasAssistant?'Your authenticated account · explicitly selected Assistant':'Your authenticated account · no Assistant selected'):'No checked authenticated scope';status.textContent=state.status;
  results.replaceChildren();
  for(const family of state.results){const section=doc.createElement('section'),title=doc.createElement('h3'),help=doc.createElement('p');title.textContent=family.label;help.textContent=family.help;section.append(title,help);for(const destination of family.relatedDestinations){const route=settingsRoutes.find(item=>item.id===destination),button=doc.createElement('button');button.type='button';button.textContent='Open '+route.label;button.dataset.settingsFamily=family.id;button.dataset.settingsDestination=destination;button.onclick=async()=>{button.disabled=true;try{await model.open(family.id,destination);}finally{if(button.isConnected)button.disabled=false;}};section.append(button);}results.append(section);}
  if(!state.results.length){const empty=doc.createElement('p');empty.textContent=state.authenticated?'No available control descriptions match. Select an authorized Assistant or check availability.':'Settings search is unavailable until authentication and owner scope are checked.';results.append(empty);}
 });
 query.oninput=()=>model.search(query.value);refresh.onclick=()=>model.refresh();
 const events=['lifestream-auth','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience','lifestream-effective-subject','lifestream-user-context'];
 const recheckEvents=new Set(['lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-user-context']);
 let recheck=0,disposed=false;
 const changed=event=>{
  model.invalidate();const ticket=++recheck;
  // Clear immediately, then recheck the current owner after all scope listeners
  // have invalidated their panels. Authority loss never schedules a recheck.
  if(recheckEvents.has(event.type)&&canRefresh())queueMicrotask(()=>{
   if(!disposed&&ticket===recheck&&canRefresh())void model.refresh();
  });
 };for(const event of events)win.addEventListener(event,changed);
 return {model,refresh:model.refresh,dispose(){disposed=true;recheck++;unsubscribe();for(const event of events)win.removeEventListener(event,changed);model.dispose();}};
}
