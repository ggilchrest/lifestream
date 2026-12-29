import {createPresentationLoadDeadline,watchSharedAppearances} from './presentation-transfer.js';
import {defaultMouthSettings,validMouthSettings} from './presentation-mouth-settings.js';
// Presentation is optional. A package or GPU failure never disables conversation controls.
export function installPresentation({anchor,api,busy,playback,identity}) {
 const section=document.createElement('section');section.className='presentation-panel';section.setAttribute('aria-label','Assistant appearance');
 section.innerHTML='<div class="presentation-stage"><canvas aria-label="Assistant presentation"></canvas><span class="presentation-state">Idle</span></div><div class="presentation-controls"><label>Appearance<select aria-label="Appearance"><option value="neutral">Constellation</option></select></label><label>Apply to<select aria-label="Appearance scope"><option value="default">This endpoint</option><option value="session">This session only</option></select></label><div class="actions"><button type="button" data-apply>Apply appearance</button><button type="button" class="secondary" data-refresh>Refresh appearances</button><button type="button" class="secondary" data-restart>Restart display</button><button type="button" class="secondary" data-inherit disabled>Use endpoint default</button></div><p role="status" class="muted">Constellation · appearance does not change identity or voice.</p><p class="muted" data-selection-status></p><p class="muted" data-motion-status></p><details class="presentation-preview"><summary>Preview animations</summary><p class="muted">Preview the applied appearance for five seconds. No speech is generated and no settings are saved.</p><label>Animation state<select aria-label="Animation preview state"><option value="idle">Idle</option><option value="listening">Listening</option><option value="preparing">Preparing</option><option value="speaking">Speaking motion only</option><option value="interrupted">Interrupted</option><option value="working">Working</option><option value="waiting">Waiting</option><option value="failure">Failure</option></select></label><div class="actions"><button type="button" class="secondary" data-preview>Preview animation</button><button type="button" class="secondary" data-end-preview>End preview</button></div><p role="status" data-preview-status>No preview running. Phoneme alignment is not provided.</p><label>Face motion<select aria-label="Face preview motion"><option value="blink">Blink</option><option value="left">Look left</option><option value="right">Look right</option><option value="up">Look up</option><option value="down">Look down</option><option value="center">Look forward</option></select></label><button type="button" class="secondary" data-face-preview>Preview face motion</button><p class="muted">Uses declared blink/gaze mappings. End preview stops either preview. Ambient motion respects reduced-motion preferences; no camera or gaze sensing is used.</p></details></div>';
 const setup=anchor.querySelector('.room-setup');
 if(setup)setup.after(section);else anchor.querySelector('.room-layout').append(section);
 const mouthPanel=document.createElement('fieldset');mouthPanel.hidden=true;mouthPanel.innerHTML='<legend>Lip-sync settings</legend><p class="muted">Saved for your account across devices. Applies to playback-driven mouth motion, including Constellation.</p><label>Maximum mouth opening (0-1)<input data-mouth="maxOpen" type="number" min="0" max="1" step="any" required></label><label>Opening response (ms)<input data-mouth="attackMs" type="number" min="10" max="250" step="any" required></label><label>Closing response (ms)<input data-mouth="releaseMs" type="number" min="20" max="500" step="any" required></label><div class="actions"><button type="button" data-mouth-save>Save lip-sync settings</button><button type="button" class="secondary" data-mouth-reset>Reset lip-sync defaults</button></div><p role="status" data-mouth-status></p>';section.querySelector('.presentation-controls').append(mouthPanel);
 const mouthInputs=[...mouthPanel.querySelectorAll('[data-mouth]')],mouthStatus=mouthPanel.querySelector('[data-mouth-status]'),mouthButtons=[...mouthPanel.querySelectorAll('button')];let mouthSaving=false,mouthVersion=0;
 const syncMouth=()=>{mouthPanel.hidden=snapshot?.canEditMouthSettings!==true;for(const input of mouthInputs)input.value=(snapshot?.mouthSettings??defaultMouthSettings)[input.dataset.mouth];runtime?.setMouthSettings(snapshot?.mouthSettings);};
 const saveMouth=async(reset=false)=>{if(mouthSaving||!snapshot?.canEditMouthSettings)return;const ticket=epoch;if(busy()||pending)throw Error('Wait until the current turn and appearance loading finish.');if(!reset&&mouthInputs.some(input=>!input.reportValidity()))return;const settings=reset?defaultMouthSettings:Object.fromEntries(mouthInputs.map(input=>[input.dataset.mouth,input.valueAsNumber]));mouthSaving=true;mouthVersion++;for(const button of mouthButtons)button.disabled=true;mouthStatus.textContent='Saving...';try{const result=await api('/api/runtime/v1/presentation/mouth-settings',{method:'POST',body:JSON.stringify(settings)});if(ticket!==epoch||!snapshot)return;if(!validMouthSettings(result?.mouthSettings)||result.canEditMouthSettings!==true)throw Error('The server did not confirm the settings.');snapshot={...snapshot,...result};syncMouth();mouthStatus.textContent=reset?'Defaults restored and saved.':'Lip-sync settings saved.';}catch(error){if(ticket===epoch)mouthStatus.textContent='Settings were not confirmed: '+error.message;}finally{mouthVersion++;mouthSaving=false;for(const button of mouthButtons)button.disabled=false;if(ticket!==epoch&&window.lifestreamAuth.session)void refresh().catch(error=>say(error.message));}};
 for(const [selector,reset] of [['[data-mouth-save]',false],['[data-mouth-reset]',true]])mouthPanel.querySelector(selector).onclick=()=>void saveMouth(reset).catch(error=>{mouthStatus.textContent=error.message;});
 const select=section.querySelector('[aria-label="Appearance"]'),scope=section.querySelector('[aria-label="Appearance scope"]'),status=section.querySelector('[role="status"]'),button=section.querySelector('[data-apply]');
 const previewStatus=section.querySelector('[data-preview-status]'),inherit=section.querySelector('[data-inherit]'),selectionStatus=section.querySelector('[data-selection-status]'),motionStatus=section.querySelector('[data-motion-status]');
 const describe=mapping=>mapping.degraded?(mapping.effective==='idle'?'uses the idle animation fallback':'has no mapped animation'):'uses its declared animation';
 let acknowledgmentOwner=null,acknowledgmentSelectionUnconfirmed=false,runtime,snapshot,epoch=0,pending=null,effective='neutral',effectiveDigest='neutral-v1',initializing,restoreDeferred=false,settling=false;
 const say=text=>{status.textContent=text;};
 const initialize=()=>{const ticket=epoch;return initializing??=import('./presentation-runtime.js').then(({PresentationRuntime})=>{if(ticket!==epoch||location.hash!=='#conversation'||document.hidden)throw new Error('Display is no longer active.');acknowledgmentOwner={session:window.lifestreamAuth?.session,assistantId:identity?.()?.assistantId,endpointId:snapshot?.endpointId};return runtime=new PresentationRuntime(section.querySelector('canvas'),{playback,identity:()=>({assistantId:identity?.()?.assistantId,endpointId:snapshot?.endpointId}),onFailure:say,onState:(state,_semantic,mapping)=>{const motion=mapping?.reducedMotion?(mapping?.preview||mapping?.facePreview?'Reduced motion on · explicit five-second preview. End preview stops it.':'Reduced motion on · automatic body and face motion paused. Playback-driven mouth movement remains available.'):'Standard motion · using this display’s accessibility preference.';if(motionStatus.textContent!==motion)motionStatus.textContent=motion;section.querySelector('.presentation-state').textContent=mapping?.facePreview?'Face preview: '+mapping.facePreview:(mapping?.preview?'Preview: ':'')+state;if(mapping?.facePreview)previewStatus.textContent=`Face preview ${mapping.facePreview}: uses its declared mapping. No speech is generated.`;else if(mapping?.preview)previewStatus.textContent=`Preview ${state}: ${describe(mapping)}. No speech is generated.`;else if(previewStatus.textContent.startsWith('Preview ')||previewStatus.textContent.startsWith('Face preview '))previewStatus.textContent='Preview ended. Following the conversation again.';}});}).catch(error=>{initializing=null;throw error;});};
 const savedItem=(value=snapshot,inheritDefault=false)=>{
  const selected=(!inheritDefault&&value?.selection?.override)||value?.selection?.default;
  if(!selected)return value?.neutral;
  return [value.neutral,...value.packages].find(item=>item.id===selected.id&&item.digest===selected.digest);
 };
 const selectionSummary=()=>{
  inherit.disabled=!snapshot?.endpointId||!snapshot.selection?.override||!!pending;
  if(!snapshot){selectionStatus.textContent='';return;}
  const label=selection=>selection?[snapshot.neutral,...snapshot.packages].find(item=>item.id===selection.id&&item.digest===selection.digest)?.label??'Unavailable saved appearance':'Constellation';
  selectionStatus.textContent=snapshot.selection?.override?`Session override: ${label(snapshot.selection.override)}. Endpoint default: ${label(snapshot.selection.default)}. Saving an endpoint default keeps this session override.`:`Using endpoint default: ${label(snapshot.selection?.default)}. No session override.`;
 };
 const refreshShared=()=>void refresh().catch(()=>say('Could not check shared appearances.'));
 const shared=watchSharedAppearances({
  active:item=>!!pending||item.id===effective&&item.digest===effectiveDigest,
  visible:()=>location.hash==='#conversation'&&!document.hidden&&document.documentElement.dataset.audienceProtected!=='true',
  read:signal=>api('/api/runtime/v1/presentation',{signal}),
  refresh:refreshShared,
  retire:()=>{
   clear();
   // Disposing GPU resources may leave the last frame on the old canvas.
   const canvas=section.querySelector('canvas');
   canvas.replaceWith(canvas.cloneNode(false));
   refreshShared();
  }
 });
 const refresh=async()=>{
  if(!window.lifestreamAuth.session||mouthSaving)return;const ticket=epoch,mouthTicket=mouthVersion,value=await api('/api/runtime/v1/presentation');if(ticket!==epoch||mouthTicket!==mouthVersion)return;
  if(!shared.accept(value))return;
  snapshot=value;acknowledgmentSelectionUnconfirmed=false;syncMouth();const old=select.value;select.replaceChildren();for(const item of [value.neutral,...value.packages]){const option=document.createElement('option');option.value=item.id;option.textContent=item.id==='neutral'?'Constellation':item.label;select.add(option);}
  const selected=value.selection?.override??value.selection?.default;select.value=[value.neutral,...value.packages].some(p=>p.id===selected?.id)?selected.id:old||'neutral';if(!select.value)select.value='neutral';button.disabled=!value.endpointId;selectionSummary();
  if(location.hash!=='#conversation'||document.hidden)return;await initialize();if(ticket!==epoch)return;runtime.setMouthSettings(snapshot?.mouthSettings);const item=savedItem();
  if(!item){say('Saved appearance changed or is unavailable. The current display is retained; choose and apply an available appearance explicitly.');return;}
  if(runtime?.current?.id==='neutral')runtime.current.selected=item.id==='neutral';
  if(item.id!==effective||item.digest!==effectiveDigest){if(busy()){restoreDeferred=true;say('Saved appearance will return when the current turn or microphone setup finishes.');}else await apply(false);}
 };
 // Only a saved selection interrupted by conversation activity is retried.
 // Privacy/scope cleanup cancels it; a bad package never enters a retry loop.
 const settle=()=>{
  if(!restoreDeferred||settling)return;settling=true;const ticket=epoch;
  queueMicrotask(()=>{settling=false;if(ticket!==epoch||!restoreDeferred||pending||busy()||!window.lifestreamAuth.session||location.hash!=='#conversation'||document.hidden)return;restoreDeferred=false;void apply(false).catch(error=>{if(ticket===epoch)say(error.message);});});
 };
 const apply=async(save=true,clearOverride=false)=>{
  if(busy())throw new Error('Wait until the current turn and speech finish before changing appearance.');
  if(pending||mouthSaving)throw new Error('An appearance or lip-sync setting is already loading.');
  restoreDeferred=false;const ticket=epoch,chosenScope=scope.value;
  const requested=clearOverride?savedItem(snapshot,true):save?[snapshot?.neutral,...snapshot?.packages??[]].find(item=>item?.id===select.value):savedItem();
  if(!requested)throw new Error('Saved appearance changed or is unavailable. Choose an available appearance and apply it explicitly.');
  const target=save&&!clearOverride&&chosenScope==='default'&&snapshot.selection?.override?savedItem():requested;
  if(!target)throw new Error('The session override changed or is unavailable. Reapply it or use an available endpoint default first.');
  const revision=clearOverride||chosenScope==='session'?snapshot.selection?.override?.revision??snapshot.selection?.overrideRevision??0:snapshot.selection?.default?.revision??0;
  const controller=pending=new AbortController(),prepared=new Set();
  const deadline=createPresentationLoadDeadline(controller,[requested,...(target.id!==requested.id||target.digest!==requested.digest?[target]:[])],{current:()=>ticket===epoch&&!!window.lifestreamAuth.session&&location.hash==='#conversation'&&!document.hidden,onProgress:(received,total)=>say(`Loading appearance resource: ${Math.floor(received/total*100)}% · Current appearance stays visible.`)});button.disabled=true;selectionSummary();let renderer;
  try{
   renderer=await initialize();say(`Loading ${requested.label}… Current appearance stays visible.`);
   const requestedCandidate=await renderer.prepare(requested,controller.signal,deadline.progress);prepared.add(requestedCandidate);
   let candidate=requestedCandidate;
   if(target.id!==requested.id||target.digest!==requested.digest){candidate=null;if(target.id!==effective||target.digest!==effectiveDigest){candidate=await renderer.prepare(target,controller.signal,deadline.progress);prepared.add(candidate);}}
   controller.signal.throwIfAborted();if(ticket!==epoch)throw new Error('The conversation changed while loading. Try again between turns.');
   if(busy()){if(!save){restoreDeferred=true;say('Saved appearance will return when the current turn or microphone setup finishes.');return;}throw new Error('The conversation changed while loading. Try again between turns.');}
   if(save){
    const body=clearOverride?{operation:'clearSessionOverride',expectedRevision:revision}:{scope:chosenScope,id:requested.id,digest:requested.digest,expectedRevision:revision};
    acknowledgmentSelectionUnconfirmed=true;const next=await api('/api/runtime/v1/presentation',{method:'POST',body:JSON.stringify(body)});if(ticket!==epoch)throw new Error('The session changed before the appearance could be applied.');if(!shared.accept(next))throw Error('Appearance access changed.');snapshot=next;acknowledgmentSelectionUnconfirmed=false;syncMouth();if(busy())throw new Error('Selection saved; wait until the turn finishes, then refresh appearances.');
    const accepted=savedItem();if(!accepted||accepted.id!==target.id||accepted.digest!==target.digest)throw new Error('The effective selection changed during the save. Current display retained; refresh appearances before continuing.');
   }
   if(candidate&&snapshot?.sharedCatalog&&(!await shared.confirm(target,snapshot.endpointId,controller.signal)||
    controller.signal.aborted||ticket!==epoch||renderer!==runtime||busy()))throw Error('Appearance access changed.');
   if(candidate){renderer.commit(candidate);prepared.delete(candidate);effective=target.id;effectiveDigest=target.digest;}
   say(`${target.label} · ${target.manifest?.speech?'Timed mouth cues for compatible acknowledgments; ':''}${target.manifest?.capabilities.lipSync==='amplitude'||target.id==='neutral'?'Amplitude-driven mouth; no phoneme timing':'No live mouth mapping'}.`);
   if(clearOverride)select.value=target.id;
  }catch(error){if(ticket===epoch)say(`Requested ${requested.label}; current appearance retained. ${error.message}`);throw error;}
  finally{for(const candidate of prepared)renderer?.release(candidate);deadline.dispose();if(pending===controller)pending=null;if(ticket===epoch){button.disabled=!snapshot?.endpointId;selectionSummary();settle();}}
 };
 const run=fn=>()=>void fn().catch(error=>say(error.message));section.querySelector('[data-refresh]').onclick=run(refresh);button.onclick=run(()=>apply());inherit.onclick=run(()=>apply(true,true));
 section.querySelector('[data-preview]').onclick=run(async()=>{if(busy()||pending)throw new Error('Wait until the turn and appearance loading finish before previewing.');await initialize();if(busy()||pending)throw new Error('The conversation changed; preview was not started.');const state=section.querySelector('[aria-label="Animation preview state"]').value,mapping=runtime.preview(state);say(`${runtime.current.label} · appearance does not change identity or voice.`);previewStatus.textContent=`Preview ${state}: ${describe(mapping)}. No speech is generated.`;});
 section.querySelector('[data-face-preview]').onclick=run(async()=>{if(busy()||pending)throw new Error('Wait until the turn and appearance loading finish before previewing.');await initialize();if(busy()||pending)throw new Error('The conversation changed; preview was not started.');runtime.previewFace(section.querySelector('[aria-label="Face preview motion"]').value);say(`${runtime.current.label} · appearance does not change identity or voice.`);});
 section.querySelector('[data-end-preview]').onclick=()=>{runtime?.endPreview();previewStatus.textContent='Preview ended. Following the conversation again.';};
 const clear=()=>{shared.clear();motionStatus.textContent='';previewStatus.textContent='No preview running.';epoch++;restoreDeferred=false;pending?.abort();pending=null;snapshot=null;effective='neutral';effectiveDigest='neutral-v1';runtime?.dispose();runtime=null;acknowledgmentOwner=null;initializing=null;syncMouth();mouthStatus.textContent='';button.disabled=true;selectionSummary();select.replaceChildren(new Option('Constellation','neutral'));say('Sign in and apply a session endpoint to choose an appearance.');};
 const contextKey=()=>{const value=identity?.();return JSON.stringify([value?.assistantId??null,value?.relationshipId??null]);};
 let currentContext=contextKey();
 for(const event of ['lifestream-assistant','lifestream-relationship'])window.addEventListener(event,()=>{const next=contextKey();if(next===currentContext)return;currentContext=next;clear();void refresh().catch(error=>say(error.message));});
 for(const event of ['lifestream-auth','lifestream-session-context'])window.addEventListener(event,()=>{currentContext=contextKey();clear();void refresh().catch(error=>say(error.message));});
 const release=()=>{epoch++;restoreDeferred=false;pending?.abort();pending=null;runtime?.dispose();runtime=null;acknowledgmentOwner=null;initializing=null;effective='neutral';effectiveDigest='neutral-v1';};
 section.querySelector('[data-restart]').onclick=run(async()=>{if(busy())throw new Error('Wait until the turn finishes before restarting the display.');release();const old=section.querySelector('canvas'),fresh=old.cloneNode(false);old.replaceWith(fresh);await refresh();say('Display restarted. '+(runtime?.current?.label??'Constellation'));});
 window.addEventListener('hashchange',()=>{if(location.hash==='#conversation')void refresh().catch(error=>say(error.message));else release();});
 window.addEventListener('lifestream-audience',event=>{clear();if(event.detail?.privateAllowed&&location.hash==='#conversation')void refresh().catch(error=>say(error.message));});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)release();else if(location.hash==='#conversation')void refresh().catch(error=>say(error.message));});
 window.addEventListener('pagehide',()=>{clear();release();});
 const acknowledgmentCurrent=()=>{const item=savedItem();return !!window.lifestreamAuth?.session&&location.hash==='#conversation'&&!document.hidden&&document.documentElement.dataset.audienceProtected!=='true'&&!pending&&!acknowledgmentSelectionUnconfirmed&&acknowledgmentOwner?.session===window.lifestreamAuth.session&&acknowledgmentOwner?.assistantId===identity?.()?.assistantId&&acknowledgmentOwner?.endpointId===snapshot?.endpointId&&!!item&&runtime?.current?.id===item.id&&runtime.current.digest===item.digest;};
 return {refresh:run(refresh),clear,settle,acknowledgmentMapping(){return acknowledgmentCurrent()?runtime.acknowledgmentMapping?.():undefined;},acceptsSpeech(track){return acknowledgmentCurrent()&&runtime?.acceptsAcknowledgmentTrack?.(track)===true;},state(value){section.querySelector('.presentation-state').textContent=value;runtime?.applyState(value);settle();},get pending(){return !!pending;}};
}
