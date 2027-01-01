import {createPresentationLoadDeadline,watchSharedAppearances} from '/control/presentation-transfer.js';
import {personalDailySessionCurrent,personalDailySessionKey} from './personal-session-policy.js';
/*BEGIN_NATIVE_MEDIA1*/const nativePresentationPublishers=new WeakMap();
export function readNativePresentationProjection(owner){try{return nativePresentationPublishers.get(owner)?.()??null;}catch{return null;}}

// Closed scalar capture. Canonical authority additionally requires the Control
// creator's exact constructor-return key; this helper is never exported.
const nativeMediaUuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const nativeMediaRevision=value=>Number.isSafeInteger(value)&&value>=0;
const nativeMediaOwn=(value,key)=>{const d=Object.getOwnPropertyDescriptor(value,key);if(!d||!Object.hasOwn(d,'value'))throw Error('nativeMediaScalarUnavailable');return d.value;};
const nativeCaptureMediaOwner=(selected,anchor,win,doc)=>{
 try{
  const authentication=win.lifestreamAuth,authenticatedSession=authentication?.session,controller=selected?.userContextOwner;
  if(!anchor?.isConnected||anchor.ownerDocument!==doc||doc.hidden||doc.documentElement.dataset.audienceProtected==='true'||anchor.closest('[inert]')||authentication?.mode!=='local-password'||!authenticatedSession||!controller||controller!==win.lifestreamUserContext)return null;
  const sessionPolicyKey=personalDailySessionKey(authenticatedSession);
  if(!personalDailySessionCurrent(authenticatedSession))return null;
  const state=controller.readScopeState(),value=controller.read(),effective=value?.context;
  if(state?.phase!=='ready'||state.busy!==false||!value||!effective)return null;
  const projected={principalId:nativeMediaOwn(effective,'actorId'),effectiveUserId:nativeMediaOwn(effective,'effectiveUserId'),installationId:nativeMediaOwn(effective,'installationId'),contextGeneration:nativeMediaOwn(effective,'generation'),authorityRevision:nativeMediaOwn(effective,'authorityRevision'),assistantId:nativeMediaOwn(selected,'assistantId'),profileId:nativeMediaOwn(selected,'profileId'),profileRevision:nativeMediaOwn(selected,'profileRevision')};
  if(!['principalId','effectiveUserId','installationId','assistantId','profileId'].every(key=>nativeMediaUuid(projected[key]))||!['contextGeneration','authorityRevision','profileRevision'].every(key=>nativeMediaRevision(projected[key]))||projected.principalId!==authenticatedSession.principalId||nativeMediaOwn(effective,'authenticatedSessionId')!==authenticatedSession.sessionId)return null;
  const finalState=controller.readScopeState();
  if(finalState?.phase!=='ready'||finalState.busy!==false||controller.read()!==value||controller!==win.lifestreamUserContext||authentication!==win.lifestreamAuth||authentication.session!==authenticatedSession||personalDailySessionKey(authenticatedSession)!==sessionPolicyKey||!personalDailySessionCurrent(authenticatedSession)||doc.hidden||doc.documentElement.dataset.audienceProtected==='true'||!anchor.isConnected||anchor.ownerDocument!==doc||anchor.closest('[inert]'))return null;
  return {authentication,authenticatedSession,controller,value,projected};
 }catch{return null;}
};
const nativeSameMediaOwner=(a,b)=>!!a&&!!b&&a.authentication===b.authentication&&a.authenticatedSession===b.authenticatedSession&&a.controller===b.controller&&a.value===b.value&&Object.keys(a.projected).every(key=>a.projected[key]===b.projected[key]);
/*END_NATIVE_MEDIA1*/import {getSettingsDraftCoordinator} from '/daily/owners/settings-draft.js';
// Presentation is optional. A package or GPU failure never disables conversation controls.
export function installPresentation({anchor,api,busy,playback,identity,dailyView=false,draftCoordinator=getSettingsDraftCoordinator(),loadRuntime=()=>import('/daily/owners/presentation-runtime.js'),loadMotionControls=()=>import('/daily/owners/presentation-physics-controls.js'),document:doc=document,window:win=window}) {/*BEGIN_NATIVE_MEDIA1*/let nativePresentationLoadedOwner=null,nativePresentationRetired=false,nativePresentationReading=false;/*END_NATIVE_MEDIA1*/
 const section=doc.createElement('section');section.className='presentation-panel';section.setAttribute('aria-label','Assistant appearance');
 const motionPreview='<details class="presentation-preview"><summary>Preview animations</summary><p class="muted">Preview the applied appearance for five seconds. No speech is generated and no settings are saved.</p><label>Animation state<select aria-label="Animation preview state"><option value="idle">Idle</option><option value="listening">Listening</option><option value="preparing">Preparing</option><option value="speaking">Speaking motion only</option><option value="interrupted">Interrupted</option><option value="working">Working</option><option value="waiting">Waiting</option><option value="failure">Failure</option></select></label><div class="actions"><button type="button" class="secondary" data-preview>Preview animation</button><button type="button" class="secondary" data-end-preview>End preview</button></div><p role="status" data-preview-status>Preview is off.</p><label>Face motion<select aria-label="Face preview motion"><option value="blink">Blink</option><option value="left">Look left</option><option value="right">Look right</option><option value="up">Look up</option><option value="down">Look down</option><option value="center">Look forward</option></select></label><button type="button" class="secondary" data-face-preview>Preview face motion</button><p class="muted">Preview uses only the available motion mappings. Camera access stays off.</p></details>';
 section.innerHTML=dailyView?'<div class="presentation-stage"><canvas aria-label="Assistant presentation"></canvas><span class="presentation-state">Idle</span></div><p role="status" class="muted">Checking your saved appearance.</p><div class="daily-appearance-choices"><label>Appearance<select aria-label="Appearance"></select></label><label>Save for<select aria-label="Appearance scope"><option value="default">This device</option><option value="session">This sign-in only</option></select></label><button type="button" data-apply disabled>Use appearance</button><button type="button" data-inherit disabled>Use device default</button><p data-selection-status></p><p data-applied-status role="status"></p><button type="button" data-restart>Restart display</button><p data-motion-status class="muted"></p>'+motionPreview+'</div>':'<div class="presentation-stage"><canvas aria-label="Assistant presentation"></canvas><span class="presentation-state">Idle</span></div><div class="presentation-controls"><label>Appearance<select aria-label="Appearance"><option value="neutral">Constellation</option></select></label><label>Apply to<select aria-label="Appearance scope"><option value="default">This endpoint</option><option value="session">This session only</option></select></label><div class="actions"><button type="button" data-apply>Apply appearance</button><button type="button" class="secondary" data-refresh>Refresh appearances</button><button type="button" class="secondary" data-restart>Restart display</button><button type="button" class="secondary" data-inherit disabled>Use endpoint default</button></div><p role="status" class="muted">Constellation · appearance does not change identity or voice.</p><p class="muted" data-selection-status></p><p class="muted" data-motion-status></p>'+motionPreview+'</div>';
 anchor.querySelector('.room-layout').prepend(section);
 const stage=section.querySelector('.presentation-stage');let canvas=stage.querySelector('canvas');stage.hidden=true;
 const select=section.querySelector('[aria-label="Appearance"]'),scope=section.querySelector('[aria-label="Appearance scope"]'),status=section.querySelector('[role="status"]'),button=section.querySelector('[data-apply]');
 const choices=dailyView?section.querySelector('.daily-appearance-choices'):null;
 const appliedStatus=section.querySelector('[data-applied-status]');
 const previewStatus=section.querySelector('[data-preview-status]'),inherit=section.querySelector('[data-inherit]'),selectionStatus=section.querySelector('[data-selection-status]'),motionStatus=section.querySelector('[data-motion-status]');
 if(choices)choices.remove();
 const describe=mapping=>mapping.degraded?(mapping.effective==='idle'?'uses the idle animation fallback':'has no mapped animation'):'uses its declared animation';
 let acknowledgmentOwnerKey=null,rendererOwner=null,physicsControls=null,physicsControlsLoading=null;
 let runtime,snapshot,epoch=0,refreshSequence=0,pending=null,effective='neutral',effectiveDigest='neutral-v1',initializing,restoreDeferred=false,settling=false,displayVisible=false,displayError=null,reportedState='idle';
 const listeners=new Set();let lastReport=null,lastDiagnostic=null;
 const safeDuration=value=>Number.isFinite(value)?Math.min(600000,Math.max(0,Math.round(value))):0;
 const diagnostic=(stage,code,{durationMs=0,httpStatus,timings}={})=>{
  const stages=['init','fetch','hash','parse','adapter','commit'],codes=['ok','pending','aborted','timeout','retired','init_failed','fetch_failed','hash_failed','parse_failed','adapter_failed','commit_failed','resource_size_mismatch','resource_digest_mismatch','responseJsonInvalid'];
  if(!stages.includes(stage)||!(codes.includes(code)||/^http_[45][0-9]{2}$/.test(code)))return null;
  const safeTimings={};for(const key of ['fetch','hash','parse','adapter'])if(timings?.[key])safeTimings[key]={count:Number.isSafeInteger(timings[key].count)?Math.min(1024,Math.max(0,timings[key].count)):0,durationMs:safeDuration(timings[key].durationMs)};
  lastDiagnostic={schemaVersion:'presentation-diagnostic/1',stage,code,durationMs:safeDuration(durationMs),...(Number.isInteger(httpStatus)&&httpStatus>=100&&httpStatus<=599?{httpStatus}:{}),timings:safeTimings};
  try{if(typeof win.CustomEvent==='function')win.dispatchEvent(new win.CustomEvent('lifestream-presentation-diagnostic',{detail:structuredClone(lastDiagnostic)}));}catch{/* Observers never control rendering or cleanup. */}return lastDiagnostic;
 };
 const diagnosticNotice=value=>{if(!value)return 'Appearance loading could not be completed.';const advice=value.code==='timeout'?'Loading exceeded the time allowed for this appearance.':value.code==='http_401'||value.code==='http_403'?'Check your private session access before trying again.':value.stage==='init'||value.stage==='commit'?'This device could not initialize or display the appearance.':'The appearance could not be prepared; review the loading diagnostic before trying again.';return `Loading stage: ${value.stage}; code: ${value.code}. ${advice}`;};
 const ownerBinding=()=>{const auth=win.lifestreamAuth,context=win.lifestreamUserContext?.read()?.context,c=identity?.();return {actorId:auth?.session?.principalId??null,authenticatedSessionId:auth?.session?.sessionId??null,effectiveUserId:context?.effectiveUserId??auth?.session?.principalId??null,generation:context?.generation??0,contextRef:win.lifestreamUserContext?.read()?.contextRef??null,assistantId:c?.assistantId??null,relationshipId:c?.relationshipId??null,profileId:c?.profileId??null,profileRevision:c?.profileRevision??null};};
 const ownerKey=()=>JSON.stringify(ownerBinding());
 // A retained display is not display permission. This private identity is used
 // only to avoid disposing the same renderer for an owned chat selection.
 const rendererMetadataAvailable=value=>!!value&&nativeMediaUuid(value.endpointId)&&Number.isSafeInteger(value.endpointRevision)&&value.endpointRevision>0&&Number.isSafeInteger(value.sessionRevision)&&value.sessionRevision>0;
 const captureRendererOwner=()=>{
  if(!dailyView)return null;
  try{
   const authentication=win.lifestreamAuth,session=authentication?.session,uc=win.lifestreamUserContext,projection=win.lifestreamShellScope,envelope=uc?.read(),phase=uc?.readScopeState(),binding=ownerBinding();
   const metadata=projection?.readBindingMetadata?.();
   if(authentication?.mode!=='local-password'||!session||!envelope||phase?.phase!=='ready'||phase.busy!==false||!rendererMetadataAvailable(metadata)||metadata.principalId!==session.principalId||metadata.effectiveUserId!==envelope.context.effectiveUserId||envelope.context.actorId!==session.principalId||envelope.context.authenticatedSessionId!==session.sessionId||!nativeMediaUuid(binding.assistantId)||!nativeMediaUuid(binding.profileId)||!Number.isSafeInteger(binding.profileRevision)||binding.profileRevision<1)return null;
   const finalBinding=ownerBinding(),finalMetadata=projection.readBindingMetadata(),finalPhase=uc.readScopeState(),finalEnvelope=uc.read();
   if(!rendererMetadataAvailable(finalMetadata)||metadata.endpointId!==finalMetadata.endpointId||metadata.endpointRevision!==finalMetadata.endpointRevision||metadata.sessionRevision!==finalMetadata.sessionRevision||metadata.principalId!==finalMetadata.principalId||metadata.effectiveUserId!==finalMetadata.effectiveUserId||JSON.stringify(binding)!==JSON.stringify(finalBinding)||finalPhase?.phase!=='ready'||finalPhase.busy!==false||finalEnvelope!==envelope||win.lifestreamAuth!==authentication||authentication.session!==session||win.lifestreamUserContext!==uc||win.lifestreamShellScope!==projection||doc.documentElement.dataset.audienceProtected==='true')return null;
   return {authentication,session,uc,envelope,projection,key:JSON.stringify(binding),endpointId:metadata.endpointId,endpointRevision:metadata.endpointRevision};
  }catch{return null;}
 };
 const capturePhysicsOwner=()=>{
  const owner=captureRendererOwner(),model=runtime?.current;if(!dailyView||!owner||!model?.adapter||pending||busy()||doc.hidden||doc.documentElement.dataset.audienceProtected==='true')return null;
  return {owner,renderer:runtime,model,epoch,scope:{actorId:owner.authentication.session.principalId,effectiveUserId:owner.envelope.context.effectiveUserId,endpointRef:owner.endpointId,packageId:model.id,packageDigest:model.digest,modelDigest:model.manifest.sourceVariant.modelSha256,profileDigest:model.manifest.physics.profileSha256}};
 };
 const samePhysicsOwner=ticket=>{const now=capturePhysicsOwner();return !!now&&!!ticket&&now.renderer===ticket.renderer&&now.model===ticket.model&&now.epoch===ticket.epoch&&['authentication','session','uc','envelope','projection','key','endpointId','endpointRevision'].every(k=>now.owner[k]===ticket.owner[k]);};
 const ensurePhysicsControls=()=>{
  if(!dailyView)return Promise.resolve(null);if(physicsControls)return Promise.resolve(physicsControls);if(physicsControlsLoading)return physicsControlsLoading;const ticket=epoch,key=ownerKey();
  physicsControlsLoading=loadMotionControls().then(({installPresentationPhysicsControls})=>{if(ticket!==epoch||key!==ownerKey())throw Error('Appearance controls owner changed.');let storage=null;try{storage=win.localStorage;}catch{}const call=(kind,arg,owner,model)=>samePhysicsOwner(owner)&&model===runtime.current&&runtime.motionAction(kind,arg);physicsControls=installPresentationPhysicsControls({anchor:choices,document:doc,storage,capture:capturePhysicsOwner,isCurrent:samePhysicsOwner,readModel:()=>runtime?.current??null,setSettings:(values,owner,model)=>samePhysicsOwner(owner)&&model===runtime.current&&runtime.setPhysicsSettings(values),setSolver:(name,owner,model)=>samePhysicsOwner(owner)&&model===runtime.current&&runtime.setPhysicsSolver(name),playLoop:(id,owner,model)=>call('loop',id,owner,model),pause:(_arg,owner,model)=>call('pause',null,owner,model),seek:(seconds,owner,model)=>call('seek',seconds,owner,model)});draftCoordinator.register(physicsControls.draftOwner);return physicsControls;}).finally(()=>{physicsControlsLoading=null;});return physicsControlsLoading;
 };
 const preserveForConversation=()=>{
  const retained=rendererOwner,ticket=epoch,current=captureRendererOwner();
  return !!runtime&&!runtime.disposed&&!pending&&!!retained&&!!current&&['authentication','session','uc','envelope','projection','key','endpointId','endpointRevision'].every(key=>retained[key]===current[key])&&rendererOwner===retained&&epoch===ticket;
 };
 const isDisplayVisible=()=>displayVisible&&!doc.hidden&&(!dailyView||doc.documentElement.dataset.audienceProtected!=='true')&&stage.isConnected!==false&&!stage.closest('[hidden],[inert]');
 const readDisplayState=()=>({scope:ownerBinding(),visible:isDisplayVisible(),initialized:!!runtime&&!runtime.disposed,pending:!!pending,state:displayError?'failed':runtime&&!runtime.disposed?(isDisplayVisible()?reportedState:'paused'):'unavailable',label:runtime?.current?.label??'Neutral display unavailable',reducedMotion:runtime?.reducedMotion?.matches??null,contextLost:runtime?.renderer?.getContext?.().isContextLost?.()??false,message:status.textContent,diagnostic:lastDiagnostic?structuredClone(lastDiagnostic):null});
 const publish=()=>{if(dailyView)stage.querySelector('.presentation-state').hidden=!!displayError||!runtime||runtime.disposed;const value=readDisplayState(),signature=JSON.stringify(value);if(signature===lastReport)return;lastReport=signature;
  if(appliedStatus){
   const label=!choiceCurrent()?'':displayError||value.contextLost?'Display unavailable. Restart the display or continue in chat.':
    !value.initialized?'Display has not started.':!value.visible?'Display paused.':
    'Showing '+value.label+(value.pending?' while the new appearance loads.':'.');
   if(appliedStatus.textContent!==label)appliedStatus.textContent=label;
  }
  for(const listener of listeners)listener(structuredClone(value));};
 const say=text=>{status.textContent=dailyView&&displayError?'':text;publish();};
 const initialize=()=>{
  if(runtime&&!runtime.disposed)return Promise.resolve(runtime);
  if(initializing)return initializing;
  const ticket=epoch,key=ownerKey(),initStarted=performance.now();
  const current=()=>ticket===epoch&&key===ownerKey()&&!!win.lifestreamAuth?.session&&(!win.lifestreamUserContext||!!win.lifestreamUserContext.read());
  const loading=Promise.resolve().then(loadRuntime).then(({PresentationRuntime})=>{
   if(!current())throw new Error('Display scope is no longer current.');
   const created=new PresentationRuntime(canvas,{visible:isDisplayVisible(),playback,onDiagnostic:detail=>{if(current())diagnostic(detail.stage,detail.code,detail);},retrieveResource:(route,signal,resourceProgress)=>api(route,{responseType:'arrayBuffer',signal,cache:'no-store',...(resourceProgress?{resourceProgress}:{})}),identity:()=>({assistantId:identity?.()?.assistantId,endpointId:snapshot?.endpointId}),onFailure:text=>{if(!current())return;displayError=text;canvas.hidden=true;say(text);},onState:(state,_semantic,mapping)=>{
    if(!current())return;reportedState=state;physicsControls?.refresh();
    const motion=mapping?.reducedMotion?(mapping?.preview||mapping?.facePreview?'Reduced motion on · explicit five-second preview. End preview stops it.':'Reduced motion on · automatic body and face motion paused. Playback-driven mouth movement remains available.'):'Standard motion · using this display’s accessibility preference.';
    if(motionStatus&&motionStatus.textContent!==motion)motionStatus.textContent=motion;
    stage.querySelector('.presentation-state').textContent=mapping?.facePreview?'Face preview: '+mapping.facePreview:(mapping?.preview?'Preview: ':'')+state;
    if(previewStatus&&mapping?.facePreview)previewStatus.textContent=`Face preview ${mapping.facePreview}: uses its declared mapping. No speech is generated.`;
    else if(previewStatus&&mapping?.preview)previewStatus.textContent=`Preview ${state}: ${describe(mapping)}. No speech is generated.`;
    else if(previewStatus&&(previewStatus.textContent.startsWith('Preview ')||previewStatus.textContent.startsWith('Face preview ')))previewStatus.textContent='Preview ended. Following the conversation again.';
    publish();
   }});
   if(!current()){created.dispose();throw new Error('Display scope is no longer current.');}
   diagnostic('init','ok',{durationMs:performance.now()-initStarted});runtime=created;acknowledgmentOwnerKey=key;runtime.setMouthSettings?.(snapshot?.mouthSettings);rendererOwner=captureRendererOwner();displayError=null;canvas.hidden=false;publish();return created;
  }).catch(error=>{if(current()){diagnostic('init','init_failed',{durationMs:performance.now()-initStarted});displayError='Display unavailable. Conversation and speech remain available. '+diagnosticNotice(lastDiagnostic);canvas.hidden=true;say(displayError);}throw error;}).finally(()=>{if(initializing===loading)initializing=null;});
  initializing=loading;return loading;
 };
 const savedItem=(value=snapshot,inheritDefault=false)=>{
  const selected=(!inheritDefault&&value?.selection?.override)||value?.selection?.default;
  if(!selected)return value?.neutral;
  return [value.neutral,...value.packages].find(item=>item.id===selected.id&&item.digest===selected.digest);
 };
 const selectionSummary=()=>{
  inherit.disabled=!snapshot?.endpointId||!snapshot.selection?.override||!!pending;
  if(!snapshot){selectionStatus.textContent='';return;}
  const label=selection=>selection?[snapshot.neutral,...snapshot.packages].find(item=>item.id===selection.id&&item.digest===selection.digest)?.label??'Unavailable saved appearance':'Constellation';
  if(dailyView){selectionStatus.textContent=snapshot.selection?.override?`This sign-in: ${label(snapshot.selection.override)}. Device default: ${label(snapshot.selection.default)}.`:`Using device default: ${label(snapshot.selection?.default)}.`;return;}
  selectionStatus.textContent=snapshot.selection?.override?`Session override: ${label(snapshot.selection.override)}. Endpoint default: ${label(snapshot.selection.default)}. Saving an endpoint default keeps this session override.`:`Using endpoint default: ${label(snapshot.selection?.default)}. No session override.`;
 };
 const refreshShared=()=>void refresh().catch(()=>say('Could not check shared appearances.'));
 const shared=watchSharedAppearances({
  active:item=>!!pending||item.id===effective&&item.digest===effectiveDigest,
  visible:()=>isDisplayVisible()&&choiceCurrent(),
  read:signal=>api('/api/runtime/v1/presentation',{signal}),
  refresh:refreshShared,
  retire:()=>{clear();refreshShared();}
 });
 const refresh=async()=>{
  if(!win.lifestreamAuth.session||win.lifestreamUserContext&&!win.lifestreamUserContext.read())return;const ticket=epoch,key=ownerKey(),sequence=++refreshSequence,/*BEGIN_NATIVE_MEDIA1*/nativeLoadOwner=nativeCaptureMediaOwner(identity?.(),anchor,win,doc),/*END_NATIVE_MEDIA1*/value=await (async()=>{const started=performance.now();try{return await api('/api/runtime/v1/presentation');}catch(error){if(ticket===epoch&&key===ownerKey()){const status=Number.isInteger(error?.status)&&error.status>=100&&error.status<=599?error.status:null;diagnostic('fetch',error?.bodyDecodeCode==='responseJsonInvalid'?'responseJsonInvalid':status&&status>=400?'http_'+status:'fetch_failed',{durationMs:performance.now()-started,...(status?{httpStatus:status}:{})});}throw error;}})();if(ticket!==epoch||key!==ownerKey()||sequence!==refreshSequence)return;
  if(!shared.accept(value))return;
  const old=select.value,dirty=!!snapshot&&old!==(savedItem()?.id??'neutral');snapshot=value;runtime?.setMouthSettings?.(snapshot.mouthSettings);/*BEGIN_NATIVE_MEDIA1*/nativePresentationLoadedOwner=nativeSameMediaOwner(nativeLoadOwner,nativeCaptureMediaOwner(identity?.(),anchor,win,doc))?nativeLoadOwner:null;/*END_NATIVE_MEDIA1*/{select.replaceChildren();for(const item of [value.neutral,...value.packages]){const option=doc.createElement('option');option.value=item.id;option.textContent=item.id==='neutral'?'Constellation':item.label;select.add(option);}
  const selected=value.selection?.override??value.selection?.default;if(dirty&&!([value.neutral,...value.packages].some(item=>item.id===old))){const option=doc.createElement('option');option.value=old;option.textContent='Unavailable draft appearance — choose an available appearance';select.add(option);}select.value=dirty?old:[value.neutral,...value.packages].some(p=>p.id===selected?.id)?selected.id:'neutral';if(!select.value)select.value='neutral';button.disabled=!value.endpointId;selectionSummary();}
  if(!isDisplayVisible())return;await initialize();if(ticket!==epoch||key!==ownerKey()||sequence!==refreshSequence)return;const item=savedItem();
  if(canvas.hidden&&isDisplayVisible()&&!displayError)canvas.hidden=false;
  if(!item){say('Saved appearance changed or is unavailable. The current display is retained; choose and apply an available appearance explicitly.');return;}
  if(runtime?.current?.id==='neutral')runtime.current.selected=item.id==='neutral';
  if(item.id!==effective||item.digest!==effectiveDigest){if(busy()){restoreDeferred=true;say('Saved appearance will return when the current turn or microphone setup finishes.');}else await apply(false);}
 };
 // Only a saved selection interrupted by conversation activity is retried.
 // Privacy/scope cleanup cancels it; a bad package never enters a retry loop.
 const settle=()=>{
  if(!restoreDeferred||settling)return;settling=true;const ticket=epoch;
  queueMicrotask(()=>{settling=false;if(ticket!==epoch||!restoreDeferred||pending||busy()||!win.lifestreamAuth.session||!isDisplayVisible())return;restoreDeferred=false;void apply(false).catch(()=>{if(ticket===epoch)say(lastDiagnostic?diagnosticNotice(lastDiagnostic):'The saved appearance could not be restored. Check your private session access.');});});
 };
 const acknowledgmentCurrent=()=>{const item=savedItem();return choiceCurrent()&&isDisplayVisible()&&!displayError&&!pending&&!selectionWriteUnconfirmed&&acknowledgmentOwnerKey===ownerKey()&&!!item&&runtime?.current?.id===item.id&&runtime.current.digest===item.digest;};
 const choiceCurrent=()=>!dailyView||!doc.hidden&&doc.documentElement.dataset.audienceProtected!=='true'&&!!win.lifestreamAuth.session&&win.lifestreamUserContext?.readScopeState?.().phase==='ready'&&win.lifestreamUserContext.readScopeState().busy===false&&!!win.lifestreamUserContext.read();
 let selectionWriteUnconfirmed=false;
 const apply=async(save=true,clearOverride=false)=>{if(save&&!choiceCurrent())throw Error('Private appearance is protected.');
  if(busy())throw new Error('Wait until the current turn and speech finish before changing appearance.');
  if(pending)throw new Error('An appearance is already loading.');
  restoreDeferred=false;const ticket=epoch,key=ownerKey(),chosenScope=scope.value;
  const requested=clearOverride?savedItem(snapshot,true):save?[snapshot?.neutral,...snapshot?.packages??[]].find(item=>item?.id===select.value):savedItem();
  if(!requested)throw new Error('Saved appearance changed or is unavailable. Choose an available appearance and apply it explicitly.');
  const target=save&&!clearOverride&&chosenScope==='default'&&snapshot.selection?.override?savedItem():requested;
  if(!target)throw new Error('The session override changed or is unavailable. Reapply it or use an available endpoint default first.');
  const revision=clearOverride||chosenScope==='session'?snapshot.selection?.override?.revision??snapshot.selection?.overrideRevision??0:snapshot.selection?.default?.revision??0;
  let loadingStage='init',commitStarted=0;const controller=pending=new AbortController(),prepared=new Set();
  const deadline=createPresentationLoadDeadline(controller,[requested,...(target.id!==requested.id||target.digest!==requested.digest?[target]:[])],{enabled:dailyView,current:()=>ticket===epoch&&key===ownerKey()&&choiceCurrent(),onProgress:(received,total)=>say(`Loading appearance resource: ${Math.floor(received/total*100)}% · Current appearance stays visible.`)});
  const onProgress=deadline.progress;button.disabled=true;selectionSummary();publish();let renderer,savedResponse=null,rendering=false,savedNotice=null;
  const saveSelection=async()=>{
   if(ticket!==epoch||key!==ownerKey()||!choiceCurrent()||busy())throw Error('The session changed before the appearance could be saved.');
   const endpointId=snapshot?.endpointId,body=clearOverride?{operation:'clearSessionOverride',expectedRevision:revision}:{scope:chosenScope,id:requested.id,digest:requested.digest,expectedRevision:revision};
   selectionWriteUnconfirmed=true;let next;try{next=await api('/api/runtime/v1/presentation',{method:'POST',body:JSON.stringify(body)});}catch(error){if(Number.isInteger(error?.status)&&error.status>=400&&error.status<500&&error.status!==408)selectionWriteUnconfirmed=false;throw error;}
   if(ticket!==epoch||key!==ownerKey()||!choiceCurrent()||next?.endpointId!==endpointId)throw Error('The session changed before the appearance could be applied.');
   if(!shared.accept(next))throw Error('Appearance access changed.');snapshot=next;runtime?.setMouthSettings?.(snapshot.mouthSettings);const accepted=savedItem();
   if(!accepted||accepted.id!==target.id||accepted.digest!==target.digest)throw Error('The effective selection changed during the save. Current display retained; refresh appearances before continuing.');
   savedResponse=next;selectionWriteUnconfirmed=false;selectionSummary();
  };
  const savedCurrent=()=>{
   if(!savedResponse||snapshot!==savedResponse||ticket!==epoch)return false;
   const currentKey=ownerKey(),allowed=choiceCurrent(),accepted=savedItem();
   return allowed&&currentKey===key&&ticket===epoch&&snapshot===savedResponse&&accepted?.id===target.id&&accepted.digest===target.digest;
  };
  try{
   // Saving a validated preference is independent of this device's graphics.
   // Automatic restoration never writes; only this explicit Daily action does.
   if(dailyView&&save){await saveSelection();if(busy()){if(savedCurrent())savedNotice='Appearance saved. Display will update after the current turn.';return;}}
   rendering=true;lastDiagnostic=null;renderer=await initialize();say(`Loading ${requested.label}… Current appearance stays visible.`);if(target.manifest?.schemaVersion==='1.5.0')await ensurePhysicsControls();
   loadingStage='fetch';const requestedCandidate=await renderer.prepare(requested,controller.signal,onProgress);prepared.add(requestedCandidate);
   let candidate=requestedCandidate;
   if(target.id!==requested.id||target.digest!==requested.digest){candidate=null;if(target.id!==effective||target.digest!==effectiveDigest){candidate=await renderer.prepare(target,controller.signal,onProgress);prepared.add(candidate);}}
   rendering=false;
   controller.signal.throwIfAborted();if(ticket!==epoch||key!==ownerKey()||dailyView&&save&&!savedCurrent())throw new Error('The conversation changed while loading. Try again between turns.');
   if(busy()){if(!save){restoreDeferred=true;say('Saved appearance will return when the current turn or microphone setup finishes.');return;}throw new Error('The conversation changed while loading. Try again between turns.');}
   if(save&&!savedResponse){
    if(!choiceCurrent())throw Error('Private appearance is protected.');
    const body=clearOverride?{operation:'clearSessionOverride',expectedRevision:revision}:{scope:chosenScope,id:requested.id,digest:requested.digest,expectedRevision:revision};
    const next=await api('/api/runtime/v1/presentation',{method:'POST',body:JSON.stringify(body)});if(ticket!==epoch||key!==ownerKey()||!choiceCurrent())throw new Error('The session changed before the appearance could be applied.');if(!shared.accept(next))throw Error('Appearance access changed.');snapshot=next;runtime?.setMouthSettings?.(snapshot.mouthSettings);if(busy())throw new Error('Selection saved; wait until the turn finishes, then refresh appearances.');
    const accepted=savedItem();if(!accepted||accepted.id!==target.id||accepted.digest!==target.digest)throw new Error('The effective selection changed during the save. Current display retained; refresh appearances before continuing.');
   }
   if(candidate&&snapshot?.sharedCatalog&&(!await shared.confirm(target,snapshot.endpointId,controller.signal)||
    controller.signal.aborted||ticket!==epoch||renderer!==runtime||key!==ownerKey()||!choiceCurrent()||busy()))
    throw Error('Appearance access changed.');
   if(candidate){loadingStage='commit';commitStarted=performance.now();renderer.commit(candidate);diagnostic('commit','ok',{durationMs:performance.now()-commitStarted,timings:renderer.readPreparationDiagnostic?.()?.timings});prepared.delete(candidate);effective=target.id;effectiveDigest=target.digest;}
   say(dailyView?target.label:`${target.label} · ${target.manifest?.speech?'Timed mouth cues for compatible acknowledgments; ':''}${target.manifest?.capabilities.lipSync==='amplitude'||target.id==='neutral'?'Amplitude-driven mouth; no phoneme timing':'No live mouth mapping'}.`);
   if(clearOverride)select.value=target.id;
  }catch(error){
   if((rendering||loadingStage==='commit')&&ticket===epoch&&key===ownerKey()){
    const retired=ticket!==epoch||key!==ownerKey()||!choiceCurrent(),details=loadingStage==='commit'?{durationMs:performance.now()-commitStarted,timings:renderer?.readPreparationDiagnostic?.()?.timings}:loadingStage==='fetch'?renderer?.readPreparationDiagnostic?.():null;
    diagnostic(details?.stage??loadingStage,retired?'retired':deadline.timedOut?'timeout':details?.code&&details.code!=='ok'&&details.code!=='pending'?details.code:loadingStage==='commit'?'commit_failed':'init_failed',details??{});
   }
   if(dailyView&&save&&(rendering||loadingStage==='commit')&&savedCurrent()){
    savedNotice='Appearance saved. Display unavailable on this device. '+diagnosticNotice(lastDiagnostic);
    return;
   }
   if(ticket===epoch)say(lastDiagnostic?diagnosticNotice(lastDiagnostic):'The appearance could not be applied. Check the current private session and try again.');throw error;
  }
  finally{for(const candidate of prepared)renderer?.release(candidate);deadline.dispose();if(pending===controller)pending=null;physicsControls?.refresh();publish();if(ticket===epoch){button.disabled=!snapshot?.endpointId||!choiceCurrent();selectionSummary();if(savedNotice&&savedCurrent())selectionStatus.textContent=savedNotice;settle();}}
 };
 const run=fn=>()=>{const ticket=epoch;return Promise.resolve().then(fn).catch(error=>{if(ticket===epoch)say(lastDiagnostic?diagnosticNotice(lastDiagnostic):'The appearance could not be applied. Check the current private session and try again.');});};let quietRead=null,quietOwner=null,quietAgain=false;
 const refreshQuietly=()=>{
  if(!dailyView){const ticket=epoch;return refresh().catch(()=>{if(ticket===epoch)say(lastDiagnostic?diagnosticNotice(lastDiagnostic):'Appearances could not be refreshed. Check your private session access.');});}
  const key=ownerKey();if(quietRead){if(key!==quietOwner)quietAgain=true;return quietRead;}
  const ticket=epoch;quietOwner=key;
  quietRead=Promise.resolve().then(refresh).catch(()=>{if(ticket===epoch)say(lastDiagnostic?diagnosticNotice(lastDiagnostic):'Appearances could not be refreshed. Check your private session access.');}).finally(()=>{quietRead=null;if(quietAgain){quietAgain=false;void refreshQuietly();}});
  return quietRead;
 };button.onclick=run(()=>apply());inherit.onclick=run(()=>apply(true,true));if(!dailyView)section.querySelector('[data-refresh]').onclick=run(refresh);
 const surface=choices??section;
 const previewCommand=(mode,selector)=>run(async()=>{
  if(!choiceCurrent()||busy()||pending||!isDisplayVisible())throw Error('Finish the turn and open the Assistant before previewing.');
  const token=epoch,owner=ownerKey();
  const prepared=await initialize();
  if(token!==epoch||owner!==ownerKey()||!isDisplayVisible()||!choiceCurrent()||busy()||pending||prepared!==runtime)return;
  const selected=surface.querySelector(selector).value;
  try{
   if(mode==='face')runtime.previewFace(selected);
   else{
    const mapping=runtime.preview(selected);
    previewStatus.textContent='Preview '+selected+' · '+describe(mapping);
   }
   say(runtime.current.label+' · Preview only. Your settings and voice are unchanged.');
  }catch{previewStatus.textContent='This appearance has no matching motion. Choose a supported state.';}
 });
 const animatePreview=surface.querySelector('[data-preview]');
 if(animatePreview){
  animatePreview.onclick=previewCommand('body','[aria-label="Animation preview state"]');
  surface.querySelector('[data-face-preview]').onclick=previewCommand('face','[aria-label="Face preview motion"]');
  surface.querySelector('[data-end-preview]').onclick=()=>{runtime?.endPreview();previewStatus.textContent='Preview ended. Following the conversation again.';};
 }
 draftCoordinator.register({id:'appearance-selection',destination:'appearance',scope:()=>dailyView&&!choiceCurrent()?null:JSON.stringify([win.lifestreamUserContext?.read?.()?.contextRef,currentContext,snapshot?.endpointId]),isDirty:()=>!!snapshot&&(!!pending||selectionWriteUnconfirmed||select.value!==(savedItem()?.id??'neutral')||dailyView&&scope.value!=='default'),discard:()=>{if(pending||selectionWriteUnconfirmed||dailyView&&!choiceCurrent())return false;select.value=savedItem()?.id??'neutral';if(dailyView)scope.value='default';selectionSummary();return true;},focus:()=>select.focus()});
 const clear=()=>{shared.clear();selectionWriteUnconfirmed=false;physicsControls?.clear();/*BEGIN_NATIVE_MEDIA1*/nativePresentationLoadedOwner=null;/*END_NATIVE_MEDIA1*/if(motionStatus)motionStatus.textContent='';if(previewStatus)previewStatus.textContent='Preview is off.';epoch++;refreshSequence++;restoreDeferred=false;pending?.abort();pending=null;snapshot=null;effective='neutral';effectiveDigest='neutral-v1';runtime?.dispose();runtime=null;acknowledgmentOwnerKey=null;rendererOwner=null;initializing=null;displayError=null;reportedState='idle';lastDiagnostic=null;canvas.hidden=true;stage.querySelector('.presentation-state').textContent='Display unavailable';{button.disabled=true;selectionSummary();const option=doc.createElement('option');option.textContent='Constellation';option.value='neutral';select.replaceChildren(option);select.value='neutral';}say(dailyView?(doc.documentElement.dataset.audienceProtected==='true'?'Private appearance is protected.':!win.lifestreamAuth.session?'Sign in to view your saved appearance.':'Checking your saved appearance.'):'Sign in and apply a session endpoint to choose an appearance.');};
 const contextKey=()=>{const value=identity?.();return JSON.stringify([value?.assistantId??null,value?.relationshipId??null,value?.profileId??null,value?.profileRevision??null]);};
 let currentContext=contextKey(),currentOwner=ownerKey();
 for(const event of ['lifestream-assistant','lifestream-relationship'])win.addEventListener(event,()=>{const next=contextKey();if(next===currentContext)return;currentContext=next;currentOwner=ownerKey();clear();refreshQuietly();});
 for(const event of ['lifestream-user-context','lifestream-auth'])win.addEventListener(event,()=>{const next=ownerKey();if(next===currentOwner)return;currentOwner=next;currentContext=contextKey();clear();refreshQuietly();});
 win.addEventListener('lifestream-session-context',()=>{currentOwner=ownerKey();currentContext=contextKey();clear();refreshQuietly();});
 const release=()=>{physicsControls?.clear();epoch++;refreshSequence++;restoreDeferred=false;pending?.abort();pending=null;runtime?.dispose();runtime=null;acknowledgmentOwnerKey=null;rendererOwner=null;initializing=null;effective='neutral';effectiveDigest='neutral-v1';};
 const restart=surface.querySelector('[data-restart]');
 if(restart)restart.onclick=run(async()=>{
  if(!choiceCurrent()||busy()||pending)throw Error('Finish the turn and return to your private session before restarting the display.');
  release();
  const token=epoch,key=ownerKey();
  const old=canvas;canvas=old.cloneNode(false);old.replaceWith(canvas);
  canvas.hidden=true;displayError=null;lastDiagnostic=null;publish();
  await refresh();
  if(token===epoch&&key===ownerKey()&&choiceCurrent()&&runtime&&!displayError){
   say('Display restarted. '+(runtime.current?.label??'Constellation'));
   selectionSummary();
  }
 });
 for(const event of ['hashchange','lifestream-navigation'])win.addEventListener(event,()=>{if(isDisplayVisible())refreshQuietly();});
 win.addEventListener('lifestream-audience',event=>{
  if(!dailyView){clear();if(event.detail?.privateAllowed&&isDisplayVisible())refreshQuietly();return;}
  const uc=win.lifestreamUserContext,phase=uc?.readScopeState?.();
  const sameOwner=ownerKey()===currentOwner&&!!win.lifestreamAuth.session&&(!uc||phase?.phase==='ready'&&phase.busy===false&&!!uc.read());
  const temporary=event.detail?.cause==='temporaryUnavailable'||event.detail?.cause==='temporaryRestored'&&event.detail?.sourcePrivateAllowed===true;
  if(sameOwner&&(temporary||event.detail?.privateAllowed===true)){
   // Cover/pause the existing owner. Source currency alone never grants display.
   runtime?.setVisible(isDisplayVisible());publish();if(event.detail.privateAllowed===true&&isDisplayVisible())refreshQuietly();return;
  }
  clear();if(event.detail?.privateAllowed&&isDisplayVisible())refreshQuietly();
 });
 doc.addEventListener('visibilitychange',()=>{
  // Keep a shared model covered until the next visible catalog read.
  if(doc.hidden&&snapshot?.sharedCatalog)canvas.hidden=true;
  runtime?.setVisible(isDisplayVisible());publish();if(isDisplayVisible())refreshQuietly();
 });
 win.addEventListener('pagehide',()=>{clear();release();});
/*BEGIN_NATIVE_MEDIA1*/

win.addEventListener('pagehide',()=>{nativePresentationRetired=true;});
const registerNativePresentationOwner=owner=>{
 nativePresentationPublishers.set(owner,()=>{
  if(nativePresentationRetired||nativePresentationReading)return null;nativePresentationReading=true;
  try{
   const ticket=epoch,value=snapshot,loaded=nativePresentationLoadedOwner,before=nativeCaptureMediaOwner(identity?.(),anchor,win,doc);
   if(!value||!nativeSameMediaOwner(loaded,before)||!nativeMediaUuid(value.endpointId))return null;
   const selected=value.selection?.override??value.selection?.default??null,selectionScope=value.selection?.override?'session':value.selection?.default?'default':'none';
   if(selected&&(typeof selected.id!=='string'||selected.id.length>128||typeof selected.digest!=='string'||selected.digest.length>128||!nativeMediaRevision(selected.revision)))return null;
   const available=selected?value.neutral?.id===selected.id&&value.neutral?.digest===selected.digest||Array.isArray(value.packages)&&value.packages.length<=256&&value.packages.some(item=>item.id===selected.id&&item.digest===selected.digest):false;
   const projected={...before.projected,endpointId:value.endpointId,selectionScope,presentationId:selected?.id??null,presentationDigest:selected?.digest??null,presentationRevision:selected?.revision??null,selectionAvailable:available===true,displayVisible:isDisplayVisible(),initialized:!!runtime&&!runtime.disposed,loading:!!pending,state:displayError?'failed':runtime&&!runtime.disposed?'configuredNotObserved':'unavailable'};
   const after=nativeCaptureMediaOwner(identity?.(),anchor,win,doc),lastSelected=value.selection?.override??value.selection?.default??null;
   if(!nativeSameMediaOwner(before,after)||value.endpointId!==projected.endpointId||lastSelected!==selected||selected&&(selected.id!==projected.presentationId||selected.digest!==projected.presentationDigest||selected.revision!==projected.presentationRevision)||doc.hidden||!anchor.isConnected)return null;
   if(nativePresentationRetired||epoch!==ticket||snapshot!==value||nativePresentationLoadedOwner!==loaded)return null;
   return Object.freeze(projected);
  }catch{return null;}finally{nativePresentationReading=false;}
 });return owner;
};
/*END_NATIVE_MEDIA1*/ return /*BEGIN_NATIVE_MEDIA1*/registerNativePresentationOwner(/*END_NATIVE_MEDIA1*/{refresh:run(refresh),clear,settle,preserveForConversation,
  mountChoices(host){if(!dailyView||!host||typeof host.append!=='function'||!choiceCurrent())return false;host.append(choices);physicsControls?.refresh();selectionSummary();button.disabled=!snapshot?.endpointId||!!pending;void refreshQuietly();return true;},
  mountDisplay(host){if(!host||typeof host.append!=='function')throw Error('An Assistant display host is required.');host.append(stage);stage.hidden=!displayVisible;runtime?.setVisible(isDisplayVisible());publish();return stage;},
  setDisplayVisible(value){if(value!==true&&snapshot?.sharedCatalog)canvas.hidden=true;const changed=displayVisible!==(value===true);displayVisible=value===true;stage.hidden=!displayVisible;runtime?.setVisible(isDisplayVisible());publish();if(isDisplayVisible()&&(changed||!runtime&&!initializing)&&!displayError)refreshQuietly();return isDisplayVisible();},
  adjustDisplay(change){if(!isDisplayVisible()||!runtime||displayError)return false;return runtime.adjustView(change);},
  fitDisplay(){if(!runtime||!isDisplayVisible()||displayError)return false;const result=runtime.fitDisplay();publish();return result!==false;},
  resetDisplay(){if(!runtime||!isDisplayVisible()||displayError)return false;const result=runtime.resetDisplay();publish();return result!==false;},
  readDisplayState,subscribe(listener){listeners.add(listener);listener(structuredClone(readDisplayState()));return()=>listeners.delete(listener);},
  acknowledgmentMapping(){return acknowledgmentCurrent()?runtime.acknowledgmentMapping?.():undefined;},
  acceptsSpeech(track){return acknowledgmentCurrent()&&runtime?.acceptsAcknowledgmentTrack?.(track)===true;},
  state(value){reportedState=value;stage.querySelector('.presentation-state').textContent=value;runtime?.applyState(value);publish();settle();},get pending(){return !!pending;}}/*BEGIN_NATIVE_MEDIA1*/)/*END_NATIVE_MEDIA1*/;
}
