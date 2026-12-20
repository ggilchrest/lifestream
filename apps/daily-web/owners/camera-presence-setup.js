import {personalDailySessionCurrent,personalDailySessionKey} from './personal-session-policy.js';
// Dispatch fences only: no consent, identity or authoritative remote receipt store.
// Survive view remount/session replacement under the original loaded auth owner.
// Expired producer keys may execute again; this client never replays a mutation
// as a result lookup, even with the same key. Only opaque blocking markers remain.
const dispatchFences=new WeakMap(),stopDispatchFences=new WeakMap();
// Stop is a distinct HOST command. Its uncertainty must not replace or clear a
// prior enrollment/recognition/deletion fence; a lost Stop is independently final.
const fences=(auth,stop=false)=>{const owner=stop?stopDispatchFences:dispatchFences;let m=owner.get(auth);if(!m){m=new Map();owner.set(auth,m);}return m;};
const hasUnconfirmed=scope=>fences(scope[9]).has(scope[0])||fences(scope[9],true).has(scope[0]);
const route='/api/runtime/v1/camera-presence';
const fields=['version','state','configurationRevision','device','captureActive','physicalCapture','permission','observationActive','retentionPolicy','enrollment','recognition','capabilities'];
const capabilityFields=['prepare','confirm','sample','commit','start','stop','revoke'];
const exactKeys=(value,keys)=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));

// This projection is inspection, never permission, purpose consent or capture.
// Unsupported owner versions remain unavailable rather than becoming a grant.
export function readCameraPresenceSetupStatus(value){
 const readiness=value?.readiness;const statusFields=readiness===undefined?fields:[...fields,'readiness'];
 if(readiness!==undefined&&(!exactKeys(readiness,['configuration','dependencies'])||!['notConfigured','configured','unknown'].includes(readiness.configuration)||!['available','unavailable'].includes(readiness.dependencies)))throw Error('Camera setup readiness unavailable.');
 if(!exactKeys(value,statusFields)||value.version!==1||value.device!=='AnkerWork B600 Video Bar'||!['unavailable','inactive','observationReserved'].includes(value.state)||value.physicalCapture!=='notStarted'||!['unknown','denied','granted'].includes(value.permission)||!['unavailable','configured'].includes(value.retentionPolicy)||value.enrollment!=='notInspected'||!['notActivated','prepared'].includes(value.recognition)||typeof value.captureActive!=='boolean'||typeof value.observationActive!=='boolean'||!exactKeys(value.capabilities,capabilityFields)||capabilityFields.some(key=>typeof value.capabilities[key]!=='boolean')||['prepare','confirm','sample','commit','start'].some(key=>value.capabilities[key]))throw Error('Camera setup status unavailable.');
 const reserved=value.state==='observationReserved';
 if(value.state==='unavailable'?(value.configurationRevision!==null||value.captureActive||value.observationActive||value.permission!=='unknown'||value.retentionPolicy!=='unavailable'||value.recognition!=='notActivated'||capabilityFields.some(key=>value.capabilities[key])):(!Number.isSafeInteger(value.configurationRevision)||value.configurationRevision<1||value.captureActive!==reserved||value.observationActive!==reserved||value.retentionPolicy!=='configured'||value.recognition!==(reserved?'prepared':'notActivated')))throw Error('Camera setup status unavailable.');
 if(readiness?.configuration==='notConfigured'&&value.state!=='unavailable')throw Error('Camera setup readiness unavailable.');
 return Object.freeze({...value,...(readiness===undefined?{}:{readiness:Object.freeze({...readiness})}),capabilities:Object.freeze({...value.capabilities})});
}

const reviewFields=['version','state','configurationRevision','reviewRevision','device','permission','source','key','model','templateStorage','retentionExpiresAt','framePolicy','physicalProvenance','templateLimit','frameMaxBytes','frameLifetimeMs','observationLeaseMaxMs','capabilities'];
export function readCameraPresenceSetupReview(value){
 if(!exactKeys(value,reviewFields)||value.version!==1||value.device!=='AnkerWork B600 Video Bar'||!['unavailable','reviewable'].includes(value.state)||!['unknown','denied','granted'].includes(value.permission)||!['source','key','model'].every(key=>['available','unavailable'].includes(value[key]))||value.templateStorage!=='serverPrivateEncrypted'||value.framePolicy!=='transientServerProcessing'||value.physicalProvenance!=='unverified'||value.templateLimit!==1||value.frameMaxBytes!==2097152||value.frameLifetimeMs!==5000||value.observationLeaseMaxMs!==60000||!exactKeys(value.capabilities,['captureAndSave','startObservation'])||typeof value.capabilities.captureAndSave!=='boolean'||typeof value.capabilities.startObservation!=='boolean'||!(value.retentionExpiresAt===null||typeof value.retentionExpiresAt==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(value.retentionExpiresAt)&&Number.isFinite(Date.parse(value.retentionExpiresAt))))throw Error('Camera setup review unavailable.');
 if(value.state==='unavailable'?(value.configurationRevision!==null||value.reviewRevision!==null||value.permission!=='unknown'||['source','key','model'].some(key=>value[key]!=='unavailable')||value.retentionExpiresAt!==null||Object.values(value.capabilities).some(Boolean)):(!Number.isSafeInteger(value.configurationRevision)||value.configurationRevision<1||!Number.isSafeInteger(value.reviewRevision)||value.reviewRevision<1))throw Error('Camera setup review unavailable.');
 if(Object.values(value.capabilities).some(Boolean)&&(value.state!=='reviewable'||value.permission!=='granted'||['source','key','model'].some(key=>value[key]!=='available')||value.retentionExpiresAt===null))throw Error('Camera setup review unavailable.');
 return Object.freeze({...value,capabilities:Object.freeze({...value.capabilities})});
}
export function cameraPresenceReadinessText(value){
 const readiness=value.readiness;
 if(!readiness)return 'Host configuration and local software readiness are not reported by this status.';
 const configuration=readiness.configuration==='notConfigured'?'Camera presence is not configured on this host.':readiness.configuration==='configured'?'Host configuration is supplied; it does not establish camera permission, enrollment or observation.':'Host configuration readiness is not reported.';
 const dependencies=readiness.dependencies==='available'?'Required local software modules are available.':'Required local software modules are unavailable.';
 return configuration+' '+dependencies+' Device, identity, coverage and consent are not confirmed by software readiness.';
}
const receiptText={stored:'One identity sample was saved by the current owner. Automatic recognition has not been started by saving this sample.',supported:'The current owner returned supported recognition evidence. This is not physical provenance or coverage verification.',uncertain:'Recognition evidence is uncertain. No recognized identity is established here.',incomplete:'The current owner did not confirm a complete result. No saved sample or activation is claimed.',unavailable:'This operation is unavailable. No successful sample or activation is claimed.',observationReserved:'Recognition observation was reserved by the current owner. No physical sample or recognition result is claimed.',renewed:'The current observation renewal was acknowledged. No new recognition result is claimed.',stopped:'The current owner acknowledged stopping its session handles.',deleted:'The current owner acknowledged deleting its enrollment template. This does not erase separate records, exports or backups.',pending:'Deletion is pending. The template is not reported deleted.'};

export function installCameraPresenceSetup({anchor,api,context=()=>null,navigate,presenceBrowser=null,now=()=>performance.now(),newId=()=>crypto.randomUUID(),isCurrentOwner=()=>true,document:doc=document,window:win=window}){
 const authenticationOwner=win.lifestreamAuth,contextController=win.lifestreamUserContext;
 const ownerCurrent=()=>{try{return isCurrentOwner()===true;}catch{return false;}};
 anchor.className='camera-presence-setup';
 anchor.innerHTML='<h3>Camera presence setup</h3><p>Review the status for AnkerWork B600. Opening or skipping this step does not request camera permission, record a sample or enroll anyone.</p><p>Camera presence belongs to your signed-in account. Return to your own account before reviewing setup while acting as someone else.</p><button type="button" class="secondary" data-camera-setup-open>Set up AnkerWork B600</button><section data-camera-setup-content hidden><div class="actions"><button type="button" data-camera-setup-refresh>Refresh status</button><button type="button" class="secondary" data-camera-setup-skip>Skip for now</button><button type="button" class="secondary" data-camera-setup-conversation>Return to conversation</button></div><p data-camera-setup-status role="status" aria-live="polite"></p><dl data-camera-setup-facts></dl><p data-camera-setup-purposes>Identity enrollment, automatic recognition, conversation perception and proactive openings are separate purposes. No enrollment or activation step is available here.</p></section>';
 const actions=doc.createElement('section');actions.setAttribute('data-camera-setup-actions','');actions.hidden=presenceBrowser===null;
 actions.innerHTML='<p>Unconfirmed results must not be repeated. Status checks and reloading cannot establish what happened.</p><h4>Review and confirm camera purposes</h4><p data-camera-setup-review role="status">Setup prerequisites are unavailable until explicitly reviewed.</p><p>A confirmed capture-and-save processes one fresh frame transiently on this server and stores one encrypted identity template privately. It does not enable conversation perception or proactive openings.</p><label><input type="checkbox" data-camera-enrollment-consent> I consent to saving one identity sample for this account.</label><label><input type="checkbox" data-camera-recognition-consent> I separately consent to automatic recognition for this account.</label><div class="actions"><button type="button" data-camera-capture-save>Capture and save one sample</button><button type="button" data-camera-recognition-start>Start recognition</button><button type="button" data-camera-recognition-sample>Read one recognition frame</button><button type="button" data-camera-recognition-renew>Renew observation</button><button type="button" data-camera-stop>Stop camera presence</button></div><label><input type="checkbox" data-camera-delete-confirm> I confirm removal of this account’s enrollment template.</label><button type="button" data-camera-delete>Delete enrollment template</button><p data-camera-setup-receipt role="status">No saved sample, activation or deletion receipt is reported.</p>';
 anchor.querySelector('[data-camera-setup-content]').append(actions);
 if(presenceBrowser)anchor.querySelector('[data-camera-setup-purposes]').textContent='Identity enrollment and automatic recognition need separate explicit consent and current owner prerequisites. Conversation perception and proactive openings are not enabled here.';
 const $=selector=>anchor.querySelector(selector),content=$('[data-camera-setup-content]'),facts=$('[data-camera-setup-facts]'),status=$('[data-camera-setup-status]');
 let epoch=0,disposed=false,review=null,ownerStatus=null,statusScope=null,observation=null,busy=false,abort=null;
 const unavailable='Camera setup status is unavailable. This setup has not started capture. Permission, enrollment and retention details are not confirmed.';
 const readScope=()=>{
  if(disposed||!anchor.isConnected||anchor.hidden||anchor.closest('[hidden],[inert]')||doc.hidden||doc.documentElement.dataset.audienceProtected==='true'||!ownerCurrent())return null;
  const auth=win.lifestreamAuth,controller=win.lifestreamUserContext;
  /*BEGIN_CAMERA1_SCOPE*/const state=controller?.readScopeState?.(),selected=context?.(),authenticatedSession=auth?.session;const expires=personalDailySessionKey(authenticatedSession);if(auth!==authenticationOwner||controller!==contextController||auth?.mode!=='local-password'||!auth.session||typeof controller?.read!=='function'||state?.phase!=='ready'||state.busy!==false||!selected?.assistantId||!selected.profileId||!Number.isSafeInteger(selected.profileRevision)||selected.userContextOwner!==controller||!personalDailySessionCurrent(authenticatedSession))return null;/*END_CAMERA1_SCOPE*/
  const user=controller.read(),c=user?.context;
  if(!c||c.actorId!==auth.session.principalId||c.authenticatedSessionId!==auth.session.sessionId||c.effectiveUserId!==c.actorId||!Number.isSafeInteger(c.generation)||!Number.isSafeInteger(c.authorityRevision)||typeof user.contextRef!=='string')return null;
  /*BEGIN_CAMERA1_PROFILE_SCOPE*/const finalSelected=context?.(),finalUser=controller.read(),final=controller.readScopeState();if(disposed||!anchor.isConnected||anchor.hidden||anchor.closest('[hidden],[inert]')||doc.hidden||doc.documentElement?.dataset.audienceProtected==='true'||final.phase!=='ready'||final.busy!==false||finalUser!==user||win.lifestreamUserContext!==controller||win.lifestreamAuth!==auth||auth.session!==authenticatedSession||personalDailySessionKey(auth.session)!==expires||!personalDailySessionCurrent(auth.session)||auth.session?.principalId!==c.actorId||finalSelected?.assistantId!==selected.assistantId||finalSelected?.profileId!==selected.profileId||finalSelected?.profileRevision!==selected.profileRevision||finalSelected?.userContextOwner!==controller)return null;return [auth.session.principalId,auth.session.sessionId,c.effectiveUserId,c.generation,c.authorityRevision,user.contextRef,selected.assistantId,selected.profileId,selected.profileRevision,auth,authenticatedSession,controller,user,win.lifestreamShellScope,expires];/*END_CAMERA1_PROFILE_SCOPE*/
 };
 const equal=(a,b)=>!!a&&!!b&&a.length===b.length&&a.every((value,index)=>value===b[index]);
 const current=ticket=>!disposed&&ticket.epoch===epoch&&equal(ticket.scope,readScope())&&!disposed&&ticket.epoch===epoch;
 const controls=()=>{const scope=readScope(),allowed=!!scope,blocked=!!scope&&hasUnconfirmed(scope);for(const selector of ['[data-camera-setup-open]','[data-camera-setup-refresh]','[data-camera-setup-skip]','[data-camera-setup-conversation]'])$(selector).disabled=!allowed||busy;
  const configured=allowed&&equal(statusScope,scope)&&!busy&&!blocked&&presenceBrowser?.configured===true,valid=review?.state==='reviewable';
  $('[data-camera-capture-save]').disabled=!(configured&&valid&&review.capabilities.captureAndSave&&$('[data-camera-enrollment-consent]').checked);
  $('[data-camera-recognition-start]').disabled=!(configured&&valid&&review.capabilities.startObservation&&$('[data-camera-recognition-consent]').checked&&!observation);
  for(const selector of ['[data-camera-recognition-sample]','[data-camera-recognition-renew]'])$(selector).disabled=!(configured&&valid&&observation);
  $('[data-camera-stop]').disabled=!(allowed&&equal(statusScope,scope)&&!busy&&!fences(scope[9],true).has(scope[0])&&presenceBrowser&&ownerStatus?.capabilities.stop);
  $('[data-camera-delete]').disabled=!(allowed&&equal(statusScope,scope)&&!busy&&!blocked&&presenceBrowser&&ownerStatus?.capabilities.revoke&&$('[data-camera-delete-confirm]').checked);
 };
 const clear=()=>{facts.replaceChildren();status.textContent=unavailable;};
 const stopLocal=()=>{abort?.abort();abort=null;try{presenceBrowser?.stop();}catch{}};
 const clearActionFacts=()=>{review=null;ownerStatus=null;statusScope=null;observation=null;busy=false;for(const selector of ['[data-camera-enrollment-consent]','[data-camera-recognition-consent]','[data-camera-delete-confirm]'])$(selector).checked=false;$('[data-camera-setup-review]').textContent='Setup prerequisites are unavailable until explicitly reviewed.';const scope=readScope();$('[data-camera-setup-receipt]').textContent=scope&&hasUnconfirmed(scope)?unconfirmedText(scope):'No saved sample, activation or deletion receipt is reported.';};
 const invalidate=()=>{epoch++;stopLocal();clearActionFacts();content.hidden=true;clear();controls();};
 const row=(label,text)=>{const term=doc.createElement('dt'),value=doc.createElement('dd');term.textContent=label;value.textContent=text;facts.append(term,value);};
 const render=value=>{
  clear();
  row('Device','AnkerWork B600 Video Bar');
  row('Setup',value.state==='unavailable'?'Unavailable':value.state==='inactive'?'Inactive':'Observation lease reserved');
  row('Host readiness',cameraPresenceReadinessText(value));
  row('Physical capture','Owner reports capture not started. An observation lease is not proof of physical samples.');
  row('Camera permission',value.permission==='unknown'?'Unknown':value.permission==='denied'?'Denied by the current owner':'Granted according to the current owner; this is not purpose consent.');
  row('Identity enrollment',presenceBrowser?'Not inspected by this status. Only an actual current capture-and-save receipt can confirm saving.':'Not inspected. No identity enrollment is provided by this page.');
  row('Automatic recognition',value.recognition==='prepared'?'Preparation reported; recognition activation and consent are not established here.':'Not activated. Recognition consent is not reported.');
  row('Conversation perception','Separate purpose; not enabled or confirmed here.');
  row('Proactive openings','Separate current policy and output authority; not enabled or confirmed here.');
  row('Retention',value.retentionPolicy==='configured'?'Policy configured; duration and storage location are not reported.':'Policy, duration and storage location are unavailable.');
  row('Deletion',presenceBrowser?'No deletion receipt is reported by this status. Deletion requires its own confirmation and an actual owner receipt.':'No deletion receipt is reported. No deletion command is provided here.');
  status.textContent=value.state==='unavailable'?cameraPresenceReadinessText(value)+' '+unavailable:presenceBrowser?'Current read-only owner status. Explicit actions require their separate setup review and consent.':'Current read-only owner status. Enrollment and activation remain unavailable here.';
 };
 const refresh=async()=>{
  const scope=readScope();if(!scope){invalidate();return false;}
  stopLocal();clearActionFacts();const ticket={epoch:++epoch,scope};content.hidden=false;clear();status.textContent='Reading camera setup status…';$('[data-camera-setup-refresh]').disabled=true;
  try{const value=readCameraPresenceSetupStatus(await api(route));if(!current(ticket))return false;ownerStatus=value;statusScope=scope;render(value);
   if(presenceBrowser){review=null;$('[data-camera-setup-review]').textContent='Reading current setup prerequisites…';const next=readCameraPresenceSetupReview(await api(route+'/setup'));if(!current(ticket))return false;if(next.configurationRevision!==null&&next.configurationRevision!==value.configurationRevision)throw Error('Camera setup review changed.');review=next;$('[data-camera-setup-review]').textContent=next.state==='unavailable'?'Source, key, model, permission and retention prerequisites are not confirmed. Enrollment and recognition remain unavailable.':`Current setup review: permission ${next.permission}; source ${next.source}; key ${next.key}; model ${next.model}. Template storage: private encrypted server storage; limit one. Retention expires ${next.retentionExpiresAt??'at an unconfirmed time'}. Frames are processed transiently; physical provenance remains unverified.`;}
   return true;}
  catch{if(current(ticket))clear();return false;}
  finally{if(current(ticket))controls();}
 };
 const go=async(skip=false)=>{
  const scope=readScope();if(!scope)return false;const ticket={epoch:++epoch,scope};stopLocal();clearActionFacts();clear();content.hidden=true;
  const originalNavigate=navigate??((id,options)=>win.lifestreamUI?.navigate(id,options));
  if(!current(ticket))return false;
  if(skip)status.textContent='Skipped for now. No permission, enrollment or activation changed.';
  const result=await originalNavigate('conversation',{isCurrent:()=>current(ticket)});
  return result!==false&&current(ticket);
 };
 const closedId=()=>{const id=newId();if(typeof id!=='string'||!/^[-a-zA-Z0-9_]{16,80}$/.test(id))throw Error('Camera operation unavailable.');return id;};
 const receipt=(value,ticket,states,versioned=false)=>{if(!current(ticket))return false;const keys=versioned?['version','state','configurationRevision']:['state','configurationRevision'];if(!exactKeys(value,keys)||versioned&&value.version!==1||value.configurationRevision!==ownerStatus?.configurationRevision||!states.includes(value.state))throw Error('Camera receipt unavailable.');$('[data-camera-setup-receipt]').textContent=receiptText[value.state];return true;};
 const unknownText='The previous operation result is unconfirmed. No success or rollback is claimed. Capture, recognition and deletion remain blocked and no request will be repeated. A separate trusted Stop remains available when the current owner permits it. This result cannot be checked safely here; status checks and reloading cannot establish what happened.';
 const unconfirmedText=scope=>fences(scope[9],true).has(scope[0])?'The Stop result is unconfirmed. No Stop will be repeated. Camera actions remain blocked; any earlier operation remains unconfirmed. Status checks and reloading cannot establish what happened.':unknownText;
 const releaseFence=record=>{const m=fences(record.scope[9],record.kind==='stop');if(m.get(record.scope[0])===record.marker)m.delete(record.scope[0]);};
 const begin=(kind,scope,setup,body)=>{
  const m=fences(scope[9],kind==='stop');if(m.has(scope[0])||m.size>=32)return null;
  const record={kind,scope,setup,body,marker:Object.freeze({}),stage:'operation',observation, ticket:{epoch:++epoch,scope}};
  return record;
 };
 const phase=record=>{if(!record.phase){const mono=now();if(!Number.isFinite(mono)||mono<0)throw Error('Camera clock unavailable.');record.phase={mono};}};
 const post=async(record,path)=>{
  phase(record);if(!current(record.ticket))throw Error('Retired camera operation.');
  fences(record.scope[9],record.kind==='stop').set(record.scope[0],record.marker);
  return api(path,{method:'POST',body:JSON.stringify(record.body),signal:abort.signal});
 };
 const execute=async record=>{
  if(!record||busy||!current(record.ticket))return false;
  const controller=new AbortController();abort=controller;busy=true;controls();$('[data-camera-setup-receipt]').textContent='Waiting for the current owner’s operation result…';
  try{
   const {kind,setup}=record;
   if(['stop','revoke'].includes(kind)){
    const value=await post(record,route);if(!current(record.ticket))return false;
    const accepted=receipt(value,record.ticket,kind==='stop'?['stopped','unavailable']:['deleted','pending','incomplete','unavailable']);
    if(!accepted)return false;
    if(['pending','incomplete','unavailable'].includes(value.state)){if(kind==='stop')$('[data-camera-setup-receipt]').textContent=unconfirmedText(record.scope);return false;}
    if(['stopped','deleted'].includes(value.state))observation=null;releaseFence(record);if(kind==='stop'&&fences(record.scope[9]).has(record.scope[0]))$('[data-camera-setup-receipt]').textContent+=' An earlier camera operation remains unconfirmed. Stopping session handles does not confirm enrollment or deletion and does not roll back earlier effects. Capture, recognition and deletion remain blocked.';return true;
   }
   if(record.stage==='operation'){
    const result=await post(record,route+'/operations');if(!current(record.ticket))return false;
    if(!result||result.version!==1||result.configurationRevision!==setup.configurationRevision||result.reviewRevision!==setup.reviewRevision||!['unavailable','frameRequired','observationReserved','renewed'].includes(result.state)||Object.keys(result).some(key=>!['version','state','configurationRevision','reviewRevision','channel','observationId','sourceBinding'].includes(key)))throw Error('Camera operation unavailable.');
    if(result.state==='unavailable'){$('[data-camera-setup-receipt]').textContent=receiptText.unavailable+' Capture, recognition and deletion remain blocked because completion was not confirmed. A separate Stop remains available when the current owner permits it.';return false;}
    if(kind==='startObservation'){
     if(result.state!=='observationReserved'||typeof result.observationId!=='string'||!/^[a-f0-9]{64}$/.test(result.observationId)||!exactKeys(result.sourceBinding,['revision','token'])||!Number.isSafeInteger(result.sourceBinding.revision)||result.sourceBinding.revision<1||typeof result.sourceBinding.token!=='string'||!/^[a-f0-9]{64}$/.test(result.sourceBinding.token))throw Error('Camera observation unavailable.');
     observation=Object.freeze({id:result.observationId,sourceBinding:Object.freeze({...result.sourceBinding}),scope:Object.freeze(record.scope.slice()),configurationRevision:setup.configurationRevision,reviewRevision:setup.reviewRevision});$('[data-camera-setup-receipt]').textContent=receiptText.observationReserved;releaseFence(record);return true;
    }
    if(kind==='renewObservation'){if(result.state!=='renewed')throw Error('Camera renewal unavailable.');$('[data-camera-setup-receipt]').textContent=receiptText.renewed;releaseFence(record);return true;}
    if(result.state!=='frameRequired'||kind==='nextFrame'&&(result.observationId!==record.observation.id||observation!==record.observation))throw Error('Camera frame unavailable.');
    record.result=result;record.stage='native';record.phase=null;
   }
   phase(record);
   const frame=await presenceBrowser.captureAndSubmit({setup,result:record.result,...(kind==='nextFrame'?{observationSourceBinding:record.observation.sourceBinding}:{}),requestSentMonotonicMs:record.phase.mono,isCurrent:()=>current(record.ticket)&&(kind!=='nextFrame'||observation===record.observation),signal:controller.signal});
   if(!receipt(frame,record.ticket,kind==='captureAndSave'?['stored','incomplete','unavailable']:['supported','uncertain','unavailable'],true))return false;
   if(['incomplete','unavailable'].includes(frame.state)){$('[data-camera-setup-receipt]').textContent+=' Capture, recognition and deletion remain blocked because completion was not confirmed. A separate Stop remains available when the current owner permits it.';return false;}
   releaseFence(record);return true;
  }catch{if(current(record.ticket))$('[data-camera-setup-receipt]').textContent=unconfirmedText(record.scope);return false;}
  finally{controller.abort();if(abort===controller)abort=null;if(current(record.ticket)){busy=false;controls();}}
 };
 const operation=async(kind,event)=>{
  const scope=readScope();if(event?.isTrusted!==true||!scope||!equal(statusScope,scope)||busy||hasUnconfirmed(scope)||!presenceBrowser?.configured||!review||review.state!=='reviewable')return false;
  if(kind==='captureAndSave'&&(!review.capabilities.captureAndSave||!$('[data-camera-enrollment-consent]').checked)||kind==='startObservation'&&(!review.capabilities.startObservation||!$('[data-camera-recognition-consent]').checked||observation)||['nextFrame','renewObservation'].includes(kind)&&(!observation||!equal(observation.scope,scope)||observation.configurationRevision!==review.configurationRevision||observation.reviewRevision!==review.reviewRevision))return false;
  const body={operation:kind,expectedRevision:review.configurationRevision,reviewRevision:review.reviewRevision,idempotencyKey:closedId(),...(kind==='captureAndSave'?{enrollmentConsent:true,recognitionConsent:$('[data-camera-recognition-consent]').checked,confirmCaptureAndSave:true}:kind==='startObservation'?{recognitionConsent:true}:{observationId:observation.id})};
  return execute(begin(kind,scope,review,body));
 };
 const command=async(kind,event)=>{
  const scope=readScope();if(event?.isTrusted!==true||!scope||!equal(statusScope,scope)||busy||(kind==='stop'?fences(scope[9],true).has(scope[0]):hasUnconfirmed(scope))||!presenceBrowser||!ownerStatus?.capabilities[kind]||kind==='revoke'&&!$('[data-camera-delete-confirm]').checked)return false;
  stopLocal();return execute(begin(kind,scope,null,{operation:kind,expectedRevision:ownerStatus.configurationRevision,idempotencyKey:closedId()}));
 };
 for(const [selector,kind]of [['[data-camera-capture-save]','captureAndSave'],['[data-camera-recognition-start]','startObservation'],['[data-camera-recognition-sample]','nextFrame'],['[data-camera-recognition-renew]','renewObservation']])$(selector).onclick=event=>operation(kind,event);
 $('[data-camera-stop]').onclick=event=>command('stop',event);$('[data-camera-delete]').onclick=event=>command('revoke',event);
 for(const selector of ['[data-camera-enrollment-consent]','[data-camera-recognition-consent]','[data-camera-delete-confirm]'])$(selector).onchange=controls;
 $('[data-camera-setup-open]').onclick=refresh;$('[data-camera-setup-refresh]').onclick=refresh;
 $('[data-camera-setup-skip]').onclick=()=>go(true);$('[data-camera-setup-conversation]').onclick=()=>go(false);
 const events=['lifestream-auth','lifestream-user-context','lifestream-assistant','lifestream-session-context','lifestream-audience','lifestream-navigation','lifestream-settings-owner-presentation','hashchange'];
 for(const name of events)win.addEventListener(name,invalidate);doc.addEventListener('visibilitychange',invalidate);win.addEventListener('pagehide',invalidate);
 clear();controls();
 return {open:refresh,refresh,captureAndSave:event=>operation('captureAndSave',event),startRecognition:event=>operation('startObservation',event),sampleRecognition:event=>operation('nextFrame',event),renewObservation:event=>operation('renewObservation',event),stop:event=>command('stop',event),deleteEnrollment:event=>command('revoke',event),retire:invalidate,skip:()=>go(true),returnToConversation:()=>go(false),dispose(){if(disposed)return;disposed=true;invalidate();for(const name of events)win.removeEventListener(name,invalidate);doc.removeEventListener('visibilitychange',invalidate);win.removeEventListener('pagehide',invalidate);}};
}
