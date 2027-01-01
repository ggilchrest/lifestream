import {emailPath,mountEmailSignals} from '../../daily-web/owners/email-signal.js';
import {showListReply} from './conversation-render.js';
import {installReminderNotifications} from './reminder-notifications.js';
import {renderChatSurface,chatAction,cardPrompt} from '../../control-web/chat-surface.js';
import {createConnectionIndicator} from './connection-indicator.js';
import {persistMobileAppearanceSelection,commitMobileAppearance} from './mobile-appearance-transition.js';
import {shareOptionalCapture} from './optional-capture-share.js';
import {appendReactionControls} from '../../daily-web/owners/message-reactions.js';
import {createMobileHistory,createMobileSubmissionRecovery,mobileDeliveryGeneration} from './conversation-history.js';
import {deliveryPin} from '../../daily-web/owners/conversation-delivery.js';
import {presentTypedReply,appendConversationMessage,trackConversationViewport} from './conversation-render.js';
import {bundledAppearances,bundledResource} from './bundled-appearances.js';
import {animationKey,animationChoices,adapterAnimationChoices,resolveAppearance} from './animation-preferences.js';
import {renderActivity} from './activity.js';
import {assertMobilePresentation} from './presentation-limits.js';
import {installConversationViewport} from './conversation-viewport.js';
import {MobilePresentationRuntime} from './mobile-presentation-runtime.js';
import {acknowledgmentMapping} from './acknowledgment-mapping.js';
import {createVoiceSettings} from './voice-settings.js';
import {createHealthSharingView} from './health-sharing.js';
import {createHealthSyncProgress} from './health-sync-progress.js';
import {createSettingsNavigation} from './settings-navigation.js';
import {createCalendarReconnectView} from './calendar-reconnect-view.js';

// The view owns no microphone, PCM queue, credential storage or background worker.
export function installApp(native) {
 const $=id=>document.getElementById(id);
 const connectionIndicator=createConnectionIndicator($('connection-indicator'),$('connection-label'));
 const healthProgress=createHealthSyncProgress({panel:$('health-sync-progress'),label:$('health-sync-label'),bar:$('health-sync-bar'),toggle:$('show-health-progress'),snapshot:()=>native.snapshot()});
 let diagnosticEnabled=false,lastCameraDiagnostic=0;
 const log=event=>{if(diagnosticEnabled&&typeof native.logDiagnostic==='function')void native.logDiagnostic({event}).catch(()=>{});};
 const cameraLog=()=>{if(!diagnosticEnabled)return;const now=performance.now();if(now-lastCameraDiagnostic>=1000){lastCameraDiagnostic=now;log('camera_changed');}};
 let session=null,context=null,catalog=null,renderer=null,nativeState={},epoch=0,privateAllowed=false,starting=false,refreshing=false,expires=0,startGeneration=0,appearanceLoad=null,history=null,historyBusy=false,historyCursor=null,historyConversation=null;
 let newChat=true,needsChatResolution=false,chatsLoaded=false;
 let selectionReady=false, explicitDraft=false, rosterJob=null, selectedRead=0, offline=false;
 let backgroundDraft=null;
 let deliveryGeneration=null,deliveryAvailable=false,deliveryView=null,recovery=null,restorePending=null,deliveryResult=null;
 function resetDelivery(){
  deliveryAvailable=false;deliveryResult=null;restorePending=null;recovery?.clear();
 }
 function deliveryScope(){
  const selected=context?.selectedConversation;
  if(!deliveryAvailable||deliveryGeneration===null||!session||!privateAllowed||document.hidden||userLocked||
     pendingLock||!selectionReady||!historyConversation||selected?.conversationId!==historyConversation||
     selected.assistantId!==$('assistant').value||selected.effectiveUserId!==session.principalId||
     !context.endpoint?.endpointId||!personalSnapshot)return null;
  return {principalId:session.principalId,sessionId:session.sessionId,effectiveUserId:session.principalId,
   contextGeneration:deliveryGeneration,assistantId:selected.assistantId,conversationId:historyConversation,
   endpointId:context.endpoint.endpointId,revision:context.revision,audience:textAudienceKey(personalSnapshot),epoch};
 }
 function renderRecovery(){
  const panel=$('message-recovery'),state=deliveryView;
  const shown=!!state&&recovery?.waiting()===true;
  panel.hidden=!shown;
  const note=$('message-recovery-note'),check=$('check-message'),retry=$('retry-message');
  if(!shown){note.textContent='';retry.hidden=true;return;}
  const hasDraft=!!$('text-input').value;
  const label=state.checking?'Checking the previous message…':state.retry?
   (hasDraft?'Keep your draft or clear it to retry the previous message.':'The previous message was not accepted.'):
   state.status?.disposition==='pending'?'The previous message is still pending.':'The previous send is unconfirmed. Check again or start a new chat.';
  if(note.textContent!==label)note.textContent=label;
  check.disabled=state.checking||!!textState.busy||historyBusy||offline;
  retry.hidden=!state.retry||hasDraft||!reviewedMessage();retry.disabled=check.disabled;
 }
 function restoreDelivery(){
  if(!deliveryScope()||textState.busy||recovery.waiting())return;
  const ticket=restorePending={};
  void recovery.restore().finally(()=>{if(ticket===restorePending){restorePending=null;controls();}});
 }

 const drafts=new Map();
 function draftKey(chat){const scope=draftScope();return scope&&JSON.stringify([scope,chat]);}
 function changeDraft(chat){
  if(!selectionReady||historyConversation===chat)return;
  const key=draftKey(historyConversation);
  if(!key)return;
  const input=$('text-input');
  if(input.value)drafts.set(key,input.value);else drafts.delete(key);
  if(drafts.size>16)drafts.delete(drafts.keys().next().value);
  input.value=drafts.get(draftKey(chat))??'';
 }
 const draftScope=()=>session&&context?.endpoint?.endpointId&&$('assistant').value
  ? JSON.stringify([savedIdentity,session.principalId,session.sessionId,context.endpoint.endpointId,$('assistant').value]) : null;
 function clearChatChoice(){
  resetDelivery();
  selectedRead++;selectionReady=false;explicitDraft=false;rosterJob=null;
 }
 function rememberBackgroundDraft(){
  const scope=draftScope();
  if(privateAllowed&&scope)backgroundDraft={scope,explicitDraft,conversation:historyConversation,text:$('text-input').value};
 }
 function resumeDraftChoice(){
  if(!backgroundDraft||!privateAllowed||!draftScope())return;
  if(backgroundDraft.scope!==draftScope()){backgroundDraft=null;return;}
  if(backgroundDraft.explicitDraft)beginNewChat(false);
 }
 function restoreDraftText(){
  if(!backgroundDraft||!selectionReady)return;
  if(backgroundDraft.scope===draftScope()&&backgroundDraft.conversation===historyConversation&&!$('text-input').value)
   $('text-input').value=backgroundDraft.text;
  backgroundDraft=null;
 }
 let personalGeneration=0,personalSnapshot=null,userLocked=false,pendingLock=null,pendingLockBody=null,unresolvedElsewhere=false,personalAppConfirmed=false;
 const selections=new Map();let disabledAnimations={},physicsPreferences={},loopPreferences={},rememberedAssistant='',connectionGeneration=0,restoring=false,savedIdentity='',textGeneration=0,textState={},audienceGeneration=0,declaringAudience=0,audienceLeaseId=null,probeActive=false,probeGeneration=0,probeMode='media';
const settingsNavigation=createSettingsNavigation();
 let emailScopeKey=null;
 const email=mountEmailSignals({root:$('phone-email-signals'),
  request:(operation,body)=>api(emailPath+operation,body),
  scope:emailScope,
 });
 function updateEmail() {
  const next=emailScope();
  if(next===emailScopeKey)return;
  emailScopeKey=next;
  email.retire();
  if(next!==null)void email.sync();
 }
 function emailScope() {
  return session&&privateAllowed&&(!personalSnapshot?.expiresAt||Date.parse(personalSnapshot.expiresAt)>Date.now())&&!document.hidden&&$('settings-pane').hidden&&$('assistant').value&&context&&!declaringAudience&&historyConversation
   &&context.selectedConversation?.conversationId===historyConversation
   &&context.selectedConversation.assistantId===$('assistant').value
   &&context.selectedConversation.effectiveUserId===session.principalId
   ? JSON.stringify([session.principalId,session.sessionId,epoch,$('assistant').value,context.revision,textAudienceKey(personalSnapshot),historyConversation])
   : null;
 }
 const viewport=installConversationViewport({getRenderer:()=>renderer,onHide:()=>withdrawAcknowledgmentMapping()});
 const pane=(settings,account=false)=>{
  if(settings){viewport.suspend();log('settings_opened');}
  $(settings?'status-settings':'status-home').append($('status'));$('settings-pane').hidden=!settings;$('main-pane').hidden=settings;$('open-settings').hidden=settings;$('open-settings').setAttribute('aria-expanded',String(settings));if(settings){$('sign-in-options').open=account||!session;settingsNavigation.home();if(account||!session)settingsNavigation.account();healthSharing.refresh();}else{healthSharing.invalidate();$('open-settings').focus();}showHealthProgress();updateEmail();window.scrollTo({top:0,behavior:'instant'});};
 const saveSettings=()=>native.saveSettings({settings:JSON.stringify({assistantId:$('assistant').value,selections:Object.fromEntries(selections),disabledAnimations,physicsPreferences,loopPreferences,forceServerTranscription:$('force-server-transcription').checked})}).then(value=>{log('settings_saved');return value;},error=>{log('settings_failed');throw error;});
 const loadSettings=raw=>{selections.clear();disabledAnimations={};physicsPreferences={};loopPreferences={};rememberedAssistant='';$('force-server-transcription').checked=false;try{const value=JSON.parse(raw??'{}');$('force-server-transcription').checked=value.forceServerTranscription===true;if(typeof value.assistantId==='string')rememberedAssistant=value.assistantId;for(const [id,item] of Object.entries(value.selections??{}).slice(0,100))if(typeof item?.id==='string'&&typeof item?.digest==='string')selections.set(id,{id:item.id,digest:item.digest});for(const [id,off] of Object.entries(value.disabledAnimations??{}).slice(0,200))if(off===true)disabledAnimations[id]=true;for(const [key,index] of Object.entries(value.loopPreferences??{}).slice(0,100))if(Number.isInteger(index)&&index>=0&&index<32)loopPreferences[key]=index;for(const [key,p] of Object.entries(value.physicsPreferences??{}).slice(0,100))if(p&&['hair','soft','collision'].every(k=>typeof p[k]==='boolean'))physicsPreferences[key]={hair:p.hair,soft:p.soft,collision:p.collision};}catch{/* Invalid old preferences use safe defaults. */}};
 const animations=item=>{
  $('animation-options').replaceChildren();$('animation-selector-controls').hidden=true;$('animation-selector').replaceChildren();
  if(item.manifest?.schemaVersion==='1.5.0'&&renderer?.current?.adapter){
   const choices=adapterAnimationChoices(item),player=renderer.current.adapter;
   const selector=$('animation-selector');
   for(const loop of choices)selector.add(new Option(loop.label,loop.id));
   const selected=choices[loopPreferences[physicsKey(item)]];
   if(selected&&selected.id!==player.state.loopId)player.playLoop(selected.id);
   selector.value=player.state.loopId??player.defaultLoopId;
   $('animation-library-hint').hidden=true;
   $('animation-selector-controls').hidden=!choices.length;
   $('animation-status').textContent=choices.length?'Choose a loop and tap Play loop. Its parts repeat in order. Reduce Motion still applies.':'No selectable animations are available for this appearance.';
   controls();return;
  }
  $('animation-library-hint').hidden=false;
  const clips=animationChoices(item);
  const summary=()=>{$('animation-status').textContent=clips.length?`${clips.filter(x=>!disabledAnimations[animationKey(item,x.clip)]).length} of ${clips.length} animations enabled. Enabled animations play in a shuffled cycle.`:'This appearance has no bundled animations.';};summary();
  for(const {clip,label:name,group} of clips){const label=document.createElement('label');label.className='check';const input=document.createElement('input');input.type='checkbox';input.checked=!disabledAnimations[animationKey(item,clip)];input.onchange=run(async()=>{const key=animationKey(item,clip),before=disabledAnimations[key];if(input.checked)delete disabledAnimations[key];else disabledAnimations[key]=true;summary();try{await saveSettings();status('Animation preference saved on this phone.');}catch(error){if(before)disabledAnimations[key]=true;else delete disabledAnimations[key];input.checked=!before;summary();throw error;}});label.append(input,document.createTextNode(group?`${group} · ${name}`:name));$('animation-options').append(label);}
 };
 const physicsKey=item=>JSON.stringify([item?.id,item?.digest]);
 const physicsSettings=value=>({hair:value.hair,soft:value.soft,collision:value.collision,hairIntensity:1,softIntensity:1,collisionIntensity:1});
 function updatePhysics(item){
  const supported=!!renderer?.current?.adapter&&item?.manifest?.schemaVersion==='1.5.0'&&!!item.manifest.physics;
  $('physics-options').hidden=!supported;$('physics-status').textContent=supported?'Supported visual physics are enabled for this appearance.':'This appearance has no supported physics profile.';
  if(!supported)return;const values=physicsPreferences[physicsKey(item)]??{hair:true,soft:true,collision:true};for(const key of ['hair','soft','collision'])$('physics-'+key).checked=values[key];
  if(!renderer.setPhysicsSettings(physicsSettings(values)))throw Error('Physics could not be applied.');
 }
 for(const key of ['hair','soft','collision'])$('physics-'+key).onchange=runPhysics;
 async function runPhysics(){if(!renderer?.current?.adapter||!privateAllowed)return;log('physics_changed');const target=renderer,ticket=epoch,item=target.currentItem,values=Object.fromEntries(['hair','soft','collision'].map(k=>[k,$('physics-'+k).checked])),key=physicsKey(item),before=physicsPreferences[key];try{if(!target.setPhysicsSettings(physicsSettings(values)))throw Error('Physics could not be applied.');physicsPreferences[key]=values;await saveSettings();if(target===renderer&&ticket===epoch&&privateAllowed)$('physics-status').textContent='Visual physics settings saved on this phone.';}catch(error){if(before)physicsPreferences[key]=before;else delete physicsPreferences[key];if(target===renderer&&ticket===epoch&&privateAllowed){updatePhysics(item);status(error.message);}}}
 const status=text=>{
  $('status').textContent=text;
  if(!$('settings-pane').hidden)$('status-settings').hidden=false;
 };
 const api=async(path,body)=>{
  const result=await native.request({path,method:body===undefined?'GET':'POST',...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})});
  let value;try{value=JSON.parse(result.body);}catch{throw Error('Unexpected server response.');}
  if(result.status>=400){const error=Error(value.error?.message??value.message??value.code??'Request unavailable.');error.status=result.status;const code=value.code??value.error?.code;if(['history_selection_busy','personal_session_reauthentication_required'].includes(code))error.code=code;throw error;}return value;
 };
 const voiceSettings=createVoiceSettings({native,api,owner:()=>session&&privateAllowed&&!document.hidden&&!$('settings-pane').hidden&&!nativeState.active&&!starting&&!textState.busy?{session,epoch,assistantId:$('assistant').value}:null,current:job=>!!session&&job.session===session&&job.epoch===epoch&&privateAllowed&&!document.hidden&&!$('settings-pane').hidden&&job.assistantId===$('assistant').value&&!nativeState.active&&!starting&&!textState.busy,view:{editor:$('voice-editor'),load:$('voice-load'),message:$('voice-message'),reference:$('voice-reference'),referencePreview:$('voice-reference-preview'),previewText:$('voice-preview-text'),seed:$('voice-seed'),seedHint:$('voice-seed-hint'),conditioning:$('voice-conditioning'),selected:$('voice-selected'),delivery:$('voice-delivery'),pace:$('voice-pace'),energy:$('voice-energy'),label:$('voice-label'),save:$('voice-save'),reset:$('voice-reset'),draftPreview:$('voice-draft-preview'),savedPreview:$('voice-saved-preview'),stop:$('voice-stop'),candidates:$('voice-candidates'),activate:$('voice-activate')}});
 const healthOwner=()=>session && privateAllowed && context?.endpoint?.endpointId && !document.hidden
  ? {key:JSON.stringify([savedIdentity,session.principalId,session.sessionId,context.endpoint.endpointId,$('assistant').value]),assistantId:$('assistant').value,endpointId:context.endpoint.endpointId,revision:context.revision} : null;
 const reminderView=installReminderNotifications({native,owner:()=>{
  const bound=healthOwner();
  return bound?.assistantId && context.endpoint.privacyClass==='personal' && context.endpoint.ownership==='personal' && context.endpoint.endpointClass==='personalCompanion'
   ? {...bound,principalId:session.principalId,sessionId:session.sessionId} : null;
 },cards:$('phone-reminder-cards'),settings:$('reminder-settings'),permission:$('reminder-permission'),enable:$('enable-reminders'),disable:$('disable-reminders'),conversation:$('phone-reminder-cards').closest('section.conversation')});
 const healthSharing=createHealthSharingView({panel:$('health-inventory-panel'),toggle:$('share-health'),note:$('health-sharing-note'),native,owner:healthOwner});
 function showHealthProgress() {
  const healthPanel = $('health-inventory-panel'), progress = $('health-sync-progress');
  let view = null;
  if (healthOwner()) {
   if ($('settings-pane').hidden) view = 'home';
   else if (healthPanel.open) view = 'settings';
  }
  if (view === 'home' && progress.parentElement !== $('main-pane')) $('main-pane').prepend(progress);
  if (view === 'settings' && progress.parentElement !== healthPanel) healthPanel.append(progress);
  healthProgress.setView(view);
 }
 $('health-inventory-panel').addEventListener('toggle', showHealthProgress);
 let healthOwnerKey=null;

 const calendarConnections=createCalendarReconnectView({root:$('calendar-reconnect'),native,owner:()=>session&&privateAllowed&&context?.endpoint?.endpointId&&!document.hidden&&!$('settings-pane').hidden?{session,epoch,endpointId:context.endpoint.endpointId,revision:context.revision}:null,current:job=>!!session&&job.session===session&&job.epoch===epoch&&job.endpointId===context?.endpoint?.endpointId&&job.revision===context?.revision&&privateAllowed&&!document.hidden&&!$('settings-pane').hidden});
 const invalidateConnectionViews=()=>{calendarConnections.invalidate()};
 let textTurn=null;
 const textAudienceKey=v=>v?JSON.stringify([v.personalSessionPolicy,v.revision,v.personalSessionId,v.personalSessionEpoch]):null;
 function clearTypedTurn(remove=false){
  if(remove&&textTurn){
   [...$('transcript').children].find(el=>el.dataset.role==='user'&&el.dataset.trace===textTurn.trace)?.remove();
  }
  if(textTurn?.row){
   if(remove)textTurn.row.remove();
   else{
    textTurn.row.querySelector('.list-surface')?.remove();
    presentTypedReply($('transcript'),textTurn.trace,textTurn.fullText??textTurn.row.querySelector('p').textContent,'interrupted');
   }
  }
  textTurn=null;
 }
 function sameTurn(turn){
  return !!turn&&turn===textTurn&&privateAllowed&&!document.hidden&&turn.generation===textGeneration&&
   session===turn.owner&&$('assistant').value===turn.assistant&&historyConversation===turn.chat&&
   context?.selectedConversation?.conversationId===turn.chat&&context?.revision===turn.revision&&
   context?.endpoint?.endpointId===turn.endpoint&&textAudienceKey(personalSnapshot)===turn.audience;
 }
 function withdrawTyped(){
  if(!textTurn)return;
  if(textTurn.delivery)recovery.clear();
  clearTypedTurn(true);textGeneration++;textState={};void native.cancelText().catch(()=>{});
 }
 const setContext=value=>{
  if(context?.endpoint?.endpointId&&context.endpoint.endpointId!==value?.endpoint?.endpointId){
   protect();
  }
  if(historyConversation && context?.selectedConversation?.conversationId===historyConversation&&value?.selectedConversation?.conversationId!==historyConversation){
   $('transcript').replaceChildren();historyConversation=null;historyCursor=null;
  }
  if(textTurn&&(value?.selectedConversation?.conversationId!==textTurn.chat||
  value?.endpoint?.endpointId!==textTurn.endpoint||value?.revision!==textTurn.revision))withdrawTyped();if(context?.endpoint?.endpointId!==value?.endpoint?.endpointId||context?.revision!==value?.revision)invalidateConnectionViews();context=value;updateEmail();};
 let mouthSettings,acknowledgmentMouthMappingId,acknowledgmentRenderer,acknowledgmentCapability,acknowledgmentGeneration,acknowledgmentScope;
 const withdrawAcknowledgmentMapping=()=>{const id=acknowledgmentMouthMappingId;acknowledgmentMouthMappingId=undefined;acknowledgmentRenderer=null;acknowledgmentCapability=null;acknowledgmentGeneration=null;acknowledgmentScope=null;if(id)void native.withdrawAcknowledgmentMapping?.({id}).catch(()=>{});};
 document.addEventListener('visibilitychange',()=>{if(document.hidden)withdrawAcknowledgmentMapping();});
 window.addEventListener('pagehide',withdrawAcknowledgmentMapping);
 const currentAcknowledgmentMapping=()=>acknowledgmentMapping(renderer,{visible:!document.hidden&&viewport.visible,privateAllowed,selectedId:$("appearance").value,loading:!!appearanceLoad});
 const currentAcknowledgmentScope=()=>JSON.stringify([session?.sessionId,$("assistant").value,context?.endpoint?.endpointId,context?.revision]);
 function checkAcknowledgmentMapping(){
  if(acknowledgmentMouthMappingId&&(acknowledgmentRenderer!==renderer?.current||acknowledgmentGeneration!==epoch||acknowledgmentScope!==currentAcknowledgmentScope()||JSON.stringify(currentAcknowledgmentMapping())!==acknowledgmentCapability))withdrawAcknowledgmentMapping();
 }
 matchMedia('(prefers-reduced-motion: reduce)').addEventListener?.('change',checkAcknowledgmentMapping);
 const clearDisplay=()=>{withdrawAcknowledgmentMapping();epoch++;appearanceLoad?.abort();appearanceLoad=null;renderer?.dispose();renderer=null;mouthSettings=undefined;viewport.replaceCanvas();$('transcript').replaceChildren();$('intro').hidden=false;};
 const protect=(background=false)=>{personalGeneration++;email.retire();emailScopeKey=null;if(!background){backgroundDraft=null;drafts.clear();}clearChatChoice();clearTypedTurn(true);reminderView.clear();healthSharing.invalidate();healthOwnerKey=null;healthProgress.setView(null);invalidateConnectionViews();personalAppConfirmed=false;voiceSettings.invalidate();log('privacy_protected');history?.invalidate();needsChatResolution=false;historyBusy=false;historyCursor=null;historyConversation=null;newChat=true;chatsLoaded=false;$('history-list').replaceChildren(new Option('New chat',''));$('history-older').hidden=true;$('history-status').textContent='';if(textState.busy)void native.cancelText().catch(()=>{});textGeneration++;textState={};$('text-input').value='';privateAllowed=false;expires=0;clearDisplay();catalog=null;$('animation-options').replaceChildren();$('physics-options').hidden=true;$('animation-selector-controls').hidden=true;$('animation-selector').replaceChildren();$('physics-status').textContent='Available for appearances with a supported physics profile.';$('animation-status').textContent='Only me activates when you open the app, start listening or send a message.';$('appearance').replaceChildren(new Option('Constellation','neutral'));for(let i=1;i<$('assistant').options.length;i++)$('assistant').options[i].textContent=`Assistant ${i}`;$('privacy').textContent='Unknown/shared · private context withheld';};
 let automaticAppearance=null;
 const controls=()=>{
  updateEmail();
  reminderView.sync();
  const key=healthOwner()?.key ?? null;
  if(key!==healthOwnerKey){healthOwnerKey=key;healthProgress.setView(null);healthSharing.invalidate();if(key&&!$('settings-pane').hidden)healthSharing.refresh();}
  showHealthProgress();
  $('health-inventory-panel').hidden=!session||!privateAllowed;$('calendar-connections-panel').hidden=!session||!privateAllowed;
  const active=!!nativeState.active,busy=!!textState.busy||!!appearanceLoad,historyUnavailable=historyBusy||!!history?.isPending()||needsChatResolution;renderActivity(nativeState,textState);
  $('refresh').disabled=!!appearanceLoad;
  // Loading a saved appearance does not own the chat or start recording.
  // An explicit appearance change keeps its existing cancellation controls.
  const foregroundBusy=!!textState.busy||!!appearanceLoad&&appearanceLoad!==automaticAppearance;
  $('history-list').disabled=userLocked||!!pendingLock||!session||active||starting||foregroundBusy||restoring||historyBusy;
  $('history-older').disabled=!privateAllowed||active||starting||foregroundBusy||historyBusy||!historyCursor;
  $('history-older').hidden=!historyCursor;
  if(history?.isPending())$('history-status').textContent='The last change is unconfirmed. Open the chat selector to check it.';
  if(probeActive){$('input-status').textContent=probeMode==='conversation'?'Test mic (no capture)':'Off';$('input-light').dataset.state=probeMode==='conversation'?'ready':'off';$('output-status').textContent='Local audio test';$('output-light').dataset.state='playing';$('audio-detail').textContent='Local test follows the system audio route. Microphone samples are never read, saved or sent.';}
  $('text-input').disabled=active||starting||!!textState.busy||userLocked||document.hidden;
  renderRecovery();
  $('send-text').disabled=$('text-input').disabled||!!restorePending||!!recovery?.waiting()||offline||!session||!privateAllowed||!selectionReady||
   historyUnavailable||!$('assistant').value||!$('text-input').value.trim();
  $('new-chat').disabled=active||starting||!!textState.busy||historyUnavailable||userLocked||document.hidden;
  $('composer-state').textContent=!deliveryView&&$('text-input').value.trim()&&$('send-text').disabled&&!textState.busy
   ? (offline||!privateAllowed?'Waiting for a private connection.':'Waiting for the chat to be ready.') : '';
  $('connection').querySelector('button').disabled=restoring;
  for(const id of ['physics-hair','physics-soft','physics-collision'])$(id).disabled=busy||!renderer?.current?.adapter||!privateAllowed;
  for(const id of ['animation-selector','animation-play','animation-auto'])$(id).disabled=busy||!renderer?.current?.adapter||!privateAllowed||!!nativeState.playing;
  $('start').disabled=!!restorePending||!!recovery?.waiting()||restoring||userLocked||!!pendingLock||document.hidden||!session||!$('assistant').value||active||starting||busy||historyUnavailable;
  $('stop').disabled=!active&&!starting&&!foregroundBusy&&!probeActive;
  $('finish-speech').hidden=!nativeState.canFinishSpeech;$('finish-speech').disabled=!nativeState.canFinishSpeech;
  $('start').hidden=active||starting||foregroundBusy||probeActive;$('stop').hidden=!$('start').hidden;
  $('probe-stop').disabled=!probeActive;for(const id of ['probe-media','probe-conversation'])$(id).disabled=restoring;
  for(const id of ['assistant','background','force-server-transcription'])$(id).disabled=active||starting||busy||!session;
  for(const id of ['appearance','apply-appearance'])$(id).disabled=active||starting||busy||!session||!privateAllowed;
  $('sign-out').hidden=!session;$('session-panel').hidden=!session;$('session-privacy').hidden=!session;$('unlock-session').hidden=!session||privateAllowed||personalSnapshot?.personalSessionPolicy==='personalApp';$('lock-session').hidden=!session||personalSnapshot?.personalSessionPolicy==='personalApp';$('unlock-session').disabled=!!pendingLock;$('pending-lock-notice').hidden=!unresolvedElsewhere;
 };
 const run=fn=>async event=>{event?.preventDefault();try{await fn();}catch(error){if(error.code==='personal_session_reauthentication_required'){pane(true,true);status('Sign in again to open your personal session. The previous server session is not automatically revoked.');}else status(pendingLock?.mismatch?'Locked on this phone. The previous server session may still be open; its withdrawal must be confirmed before this phone can unlock.':pendingLock?'Locked on this phone. Server confirmation is pending. Retry Lock when connected.':error.status>=500?'Connection unavailable. Your conversation is unchanged. Retry when connected.':error.message);}finally{controls();}};
 trackConversationViewport($('transcript'));
 function message(role,text,trace,append=false,groupVoice=false){
  if(document.hidden||!privateAllowed)return;
  if(nativeState.active&&selectionReady)selectedRead++;
  appendConversationMessage($('transcript'),{role,text,trace,append,groupVoice});
 }

 async function render(item){
  if(!privateAllowed||document.hidden)return;assertMobilePresentation(item);const ticket=epoch;
  log('avatar_load');renderer??=new MobilePresentationRuntime($('avatar'),{cancelGestures:viewport.cancelGestures,onViewChanged:cameraLog,onViewReset:()=>log('camera_reset'),playback:()=>nativeState,identity:()=>({assistantId:$('assistant').value,endpointId:context?.endpoint?.endpointId}),onFailure:message=>{status(message);if(renderer?.contextLost){viewport.exitFullscreen();withdrawAcknowledgmentMapping();}},retrieveResource:bundledResource,randomAnimations:true,animationEnabled:clip=>!disabledAnimations[animationKey(renderer?.currentItem??{id:'neutral',digest:'neutral-v1'},clip)]});
  renderer.setMouthSettings(mouthSettings);
  const target=renderer,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);
  automaticAppearance=appearanceLoad=controller;
  try{
   controls();
   const value=await target.prepare(item,controller.signal);
   if(controller.signal.aborted||appearanceLoad!==controller||target!==renderer||ticket!==epoch||!privateAllowed||document.hidden){
    target.release(value);return;
   }
   target.currentItem=item;target.commit(value);animations(item);updatePhysics(item);log('avatar_ready');$('intro').hidden=true;
  }catch(error){log('avatar_failed');throw error;}
  finally{
   clearTimeout(timer);
   if(automaticAppearance===controller)automaticAppearance=null;
   if(appearanceLoad===controller){appearanceLoad=null;controls();}
  }
 }
 async function appearances(){
  if(!privateAllowed)return;
  const ticket=epoch;
  // The bundled avatar can load immediately, including with an offline or older server.
  void api('/api/runtime/v1/presentation/mouth-settings').then(value=>{
   if(ticket===epoch&&privateAllowed){mouthSettings=value?.mouthSettings;renderer?.setMouthSettings(mouthSettings);}
  }).catch(()=>{});
  const value=await bundledAppearances();if(ticket!==epoch||!privateAllowed)return;
  catalog=value;$('appearance').replaceChildren();for(const item of [catalog.neutral,...catalog.packages])$('appearance').add(new Option(item.id==='neutral'?'Constellation':item.label,item.id));
  const saved=selections.get($('assistant').value);
  const {item,migrated}=resolveAppearance(catalog,saved,disabledAnimations);
  if(migrated){selections.set($('assistant').value,{id:item.id,digest:item.digest});await saveSettings();if(ticket!==epoch||!privateAllowed)return;}
  if(!item){status('Saved appearance is unavailable. Choose an available appearance.');return}
  $('appearance').value=item.id;await render(item);
 }
 const personalValue=value=>value?.personalSessionPolicy==='personalDevice'&&['unlocked','locked'].includes(value.personalSessionState)&&typeof value.privateAllowed==='boolean'&&typeof value.personalSessionEpoch==='string'&&Number.isSafeInteger(value.revision)&&value.expiresAt===null&&value.leaseId===null;
 const personalAppValue=value=>value?.personalSessionPolicy==='personalApp'&&value.personalSessionState==='authenticated'&&value.enforced===true&&value.privateAllowed===true&&value.principalId===session?.principalId&&value.authenticatedSessionId===session?.sessionId&&Number.isSafeInteger(value.revision)&&value.revision>=0&&(value.expiresAt===null||(typeof value.expiresAt==='string'&&Number.isFinite(Date.parse(value.expiresAt))&&Date.parse(value.expiresAt)>Date.now()))&&value.leaseId===null&&value.leaseExpiresAt===null;
 async function checkPersonalSession(isCurrent,unlock=false,observed=null){
  const value=observed??await api('/api/runtime/v1/audience/personal-session');if(!isCurrent())return null;
  if(!personalValue(value)&&!personalAppValue(value)){protect();throw Error('This server has not confirmed personal-phone session support.');}
  if(textTurn && textTurn.audience!==textAudienceKey(value))withdrawTyped();
  personalSnapshot=value;
  if(personalAppValue(value)){if(value.revision!==context?.revision){protect();throw Error('The personal session changed. Reconnect and try again.');}const admitted=await native.pendingPersonalLock();if(!isCurrent())return null;personalAppConfirmed=admitted.personalAppConfirmed===true;unresolvedElsewhere=admitted.unresolvedElsewhere===true;if(pendingLock||!personalAppConfirmed||admitted.state!=='none'){protect();return null;}privateAllowed=true;userLocked=false;$('privacy').textContent='Personal session open';return value;}
  if(pendingLock){protect();return null;}
  if(value.personalSessionState==='unlocked'&&value.privateAllowed){privateAllowed=true;userLocked=false;$('privacy').textContent='Personal session open';return value;}
  if(!unlock){userLocked=true;protect();return null;}
  if(pendingLock)throw Error('Confirm the requested Lock before opening a new session.');
  const opened=await api('/api/runtime/v1/audience/personal-session',{operation:'unlock',operationId:crypto.randomUUID(),declarationId:crypto.randomUUID(),expectedAudienceRevision:value.revision,expectedPersonalSessionEpoch:value.personalSessionEpoch,expectedSessionRevision:context.revision,endpointId:context.endpoint.endpointId,expectedEndpointRevision:context.endpoint.configurationRevision});
  if(!isCurrent())return null;
  if(!personalValue(opened)||opened.personalSessionState!=='unlocked'||opened.privateAllowed!==true){protect();throw Error('Personal session Unlock was not confirmed.');}
  personalSnapshot=opened;privateAllowed=true;userLocked=false;$('privacy').textContent='Personal session open';return opened;
 }
 const voiceUnavailable='Voice is unavailable on this server. You can still type.';
 const hasVoice=endpoint=>[endpoint?.inputModalities,endpoint?.outputModalities].every(modes=>Array.isArray(modes)&&modes.includes('audio'));
 const personalPhone=endpoint=>endpoint?.endpointClass==='personalCompanion'&&endpoint.privacyClass==='personal'&&endpoint.ownership==='personal';
 // Deliberate actions refresh state once. No room declaration, renewal or polling.
 async function activatePersonalSession(ownsRequest,{unlock=false,configure=false,voice=false}={}){
  // A current connection can still hold a response from *before* a Lock,
  // visibility change or authoritative withdrawal. Invalidate that response
  // even if its session and endpoint IDs have not changed.
  let generation=personalGeneration;
  const isCurrent=()=>generation===personalGeneration&&ownsRequest()&&!document.hidden;
  try{
   const subject=await api('/api/auth/v1/user-context');if(!isCurrent())return null;
   const nextGeneration=mobileDeliveryGeneration(subject,session);
   if(nextGeneration!==deliveryGeneration)resetDelivery();
   deliveryGeneration=nextGeneration;
   // Reconcile exact old-session withdrawals before mutating endpoint bindings.
   const before=await native.pendingPersonalLock();if(!isCurrent())return null;
   if(before.state==='matching'||(before.state==='mismatch'&&!(unlock&&configure))){
    const beforePolicy=await api('/api/runtime/v1/audience/personal-session');if(!isCurrent())return null;
    if(personalAppValue(beforePolicy)){
     const confirmed=await native.pendingPersonalLock();if(!isCurrent())return null;
     if(!confirmed.personalAppConfirmed || confirmed.state!=='none'){protect();throw Error('A withdrawal for this current session remains unconfirmed. Sign out and sign in again.');}
    }else if(before.state==='matching'){
     pendingLockBody=before.body;pendingLock=JSON.parse(before.body);userLocked=true;protect();generation=personalGeneration;
     const locked=await api('/api/runtime/v1/audience/personal-session',pendingLockBody);if(!isCurrent())return null;
     if(!personalValue(locked)||locked.privateAllowed!==false||locked.personalSessionState!=='locked')throw Error('The requested Lock is still unconfirmed.');pendingLock=null;pendingLockBody=null;
    }else{pendingLock={mismatch:true};protect();throw Error('The previous server session may still be open. Sign in again to use this phone.');}
   }else if(before.state!=='none'&&!(before.state==='mismatch'&&unlock&&configure))throw Error('Pending Lock state is unavailable.');
   let current=await api('/api/runtime/v1/session-context');if(!isCurrent())return null;
   if(current.endpoint?.endpointClass!=='personalCompanion'){
    if(!configure){protect();throw Error('The selected endpoint changed. Reconnect this personal phone.');}
    // Reading a chat and restoring a draft must also work on text-only hosts.
    current=await api('/api/runtime/v1/session-context',{expectedRevision:current.revision,bindingKey:crypto.randomUUID(),endpointClass:'personalCompanion',mode:'text',audienceScope:'authenticatedSession'});
   }else if(voice&&!hasVoice(current.endpoint)){
    const id=current.endpoint.endpointId;
    if(!personalPhone(current.endpoint)||!id||id!==context?.endpoint?.endpointId){
     protect();throw Error('The phone connection changed. Reconnect before using voice.');
    }
    try{
     current=await api('/api/runtime/v1/session-context',{expectedRevision:current.revision,mode:'audio',audienceScope:'authenticatedSession'});
    }catch(error){
     if(!isCurrent())return null;
     if(error.status===409&&error.message==='Audio transport is not configured')throw Error(voiceUnavailable);
     throw error;
    }
    if(!isCurrent())return null;
    if(!personalPhone(current.endpoint)||current.endpoint.endpointId!==id){
     protect();throw Error('The phone connection changed. Reconnect before using voice.');
    }
    if(!hasVoice(current.endpoint))throw Error(voiceUnavailable);
   }
   if(!isCurrent())return null;setContext(current);
   if(!personalPhone(current.endpoint)){protect();throw Error('This endpoint is not your personal phone.');}
   let observed=await api('/api/runtime/v1/audience/personal-session');if(!isCurrent())return null;
   const pending=await native.pendingPersonalLock();if(!isCurrent())return null;unresolvedElsewhere=pending.unresolvedElsewhere===true;personalAppConfirmed=pending.personalAppConfirmed===true;if(personalAppValue(observed)&&!personalAppConfirmed){protect();throw Error(pending.state==='matching'?'A withdrawal for this current session remains unconfirmed. Sign out and sign in again.':'This phone could not confirm the current personal session.');}controls();
   if(pending.state==='mismatch'){pendingLock={mismatch:true};userLocked=true;protect();throw Error('Locked on this phone. The previous server session may still be open. This Lock will not be replayed under another session; its withdrawal remains unconfirmed.');}
   if(pending.state==='matching'){
    if(personalAppValue(observed)){pendingLock={mismatch:true};protect();throw Error('A withdrawal for this current session remains unconfirmed. Sign out and sign in again.');}
    pendingLockBody=pending.body;pendingLock=JSON.parse(pending.body);userLocked=true;protect();generation=personalGeneration;
    const locked=await api('/api/runtime/v1/audience/personal-session',pendingLockBody);if(!isCurrent())return null;
    if(!personalValue(locked)||locked.privateAllowed!==false||locked.personalSessionState!=='locked')throw Error('The requested Lock is still unconfirmed.');
    pendingLock=null;pendingLockBody=null;observed=null;
   }else if(pending.state!=='none')throw Error('Pending Lock state is unavailable.');
   if(pending.state==='none'&&personalAppValue(observed)){pendingLock=null;pendingLockBody=null;}
   const value=await checkPersonalSession(isCurrent,unlock,observed);if(!value||!isCurrent())return null;return current;
  }catch(error){
   if(isCurrent()&&(error.status===401||error.status===403)){userLocked=true;protect();}
   if(isCurrent()&&error.status!==401&&error.status!==403)status('Connection unavailable. Your conversation is unchanged. Retry when connected.');
   throw error;
  }
 }
 async function phoneChoices(isCurrent){
  let result,legacy=false;
  try{
   result=await api('/api/runtime/v1/phone/assistants');
  }catch(error){
   // Older hosts expose only the profiles this person can manage. Never
   // substitute that route for a denial, an expired session or a timeout.
   if(error.status!==404||!isCurrent())throw error;
   legacy=true;result=await api('/api/admin/v1/assistants');
  }
  if(!Array.isArray(result?.assistants)||result.assistants.length>128)throw Error('Assistant choices are unavailable.');
  const ids=new Set(),choices=[];
  for(const item of result.assistants){
   const id=item?.assistantId;
   if(typeof id!=='string'||!/^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i.test(id)||ids.has(id))
    throw Error('Assistant choices changed. Refresh and try again.');
   ids.add(id);
   let name=item.displayName;
   if(legacy){
    const active=item.profiles?.filter(p=>p?.status==='active'&&p.assistantId===id);
    if(active?.length!==1)continue;
    name=active[0].corePersona?.canonicalName??active[0].displayName??'Assistant';
   }
   if(typeof name!=='string'||!name.trim()||name.length>160)throw Error('Assistant choices are unavailable.');
   choices.push(new Option(name,id));
  }
  return {choices,legacy};
 }
 async function refresh(){
  if(!session||refreshing)return;refreshing=true;
  try{
   const identity=session, initialEpoch=epoch, current=await api('/api/runtime/v1/session-context');
   if(identity!==session||initialEpoch!==epoch||document.hidden)return;
   setContext(current);if(!await checkPersonalSession(()=>identity===session&&initialEpoch===epoch&&!document.hidden))return;
   const ticket=epoch,isCurrent=()=>identity===session&&ticket===epoch&&privateAllowed&&!document.hidden;
   const retireChoice=()=>{
    protect();
    $('assistant').replaceChildren(new Option('Choose an Assistant',''));
    status('Your Assistant access changed. Check your sign-in and choose an available Assistant.');
   };
   let directory;
   try{directory=await phoneChoices(isCurrent);}
   catch(error){
    if(isCurrent()&&(error.status===401||error.status===403))retireChoice();
    throw error;
   }
   if(!isCurrent())return;
   const {choices,legacy}=directory;
   const old=$('assistant').value||rememberedAssistant;
   // A selection from an earlier read does not survive a newer refusal.
   // Never silently route a pending draft to the sole remaining account.
   if(!legacy&&$('assistant').value&&!choices.some(option=>option.value===old)){
    retireChoice();return;
   }
   $('assistant').replaceChildren(new Option('Choose an Assistant',''),...choices);
   if(legacy&&context?.selectedConversation?.assistantId===old&&context.selectedConversation.effectiveUserId===identity.principalId&&privateAllowed&&
      !Array.from($('assistant').options).some(option=>option.value===old))$('assistant').add(new Option('Selected Assistant',old));
   $('assistant').value=old;if(!old&&$('assistant').options.length===2)$('assistant').selectedIndex=1;
   if(privateAllowed&&!renderer&&!appearanceLoad)void appearances().catch(error=>{
    if(identity===session&&ticket===epoch)$('animation-status').textContent='Appearance unavailable. '+error.message;
   });
  }finally{refreshing=false;controls();}
 }
 const refreshDisplay=()=>{if(!renderer)void refresh().catch(error=>{$('animation-status').textContent='Appearance unavailable. '+error.message;});};
 async function bindSession(account,ticket,freshSignIn=false){
  if(ticket!==connectionGeneration)return;
  if(session&&(session.principalId!==account?.principalId||session.sessionId!==account?.sessionId))protect();
  if(!account?.sessionId)throw Error('Server did not return a session.');
  invalidateConnectionViews();session=account;const audience=await activatePersonalSession(()=>ticket===connectionGeneration,{unlock:freshSignIn,configure:true});
  if(ticket!==connectionGeneration)return;
  if(!audience){pane(false);return;}
  // The selected server summary already binds the private owner and Assistant.
  // A failed or slow auxiliary roster cannot erase that verified destination.
  const selected=audience.selectedConversation;
  const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
  let earlyRead;
  if(selected?.effectiveUserId===session.principalId&&uuid(selected.assistantId)&&uuid(selected.conversationId)&&
     (!rememberedAssistant||selected.assistantId===rememberedAssistant)&&typeof selected.title==='string'&&selected.title.length<=160){
   const picker=$('assistant');
   if(!Array.from(picker.options).some(option=>option.value===selected.assistantId))picker.add(new Option('Selected Assistant',selected.assistantId));
   picker.value=selected.assistantId;
   earlyRead=openCurrentChat();
  }
  if(earlyRead)void refresh().catch(()=>{});
  else await refresh();
  if(ticket!==connectionGeneration||document.hidden||!privateAllowed)return;
  if(!$('settings-pane').hidden)pane(false);
  await (earlyRead??openCurrentChat());
  if(ticket===connectionGeneration&&privateAllowed){log('connection_restore_done');status('Connected. Personal session open.');}
 }
 async function restore(){
  if(restoring)return;invalidateConnectionViews();log('connection_restore_start');
  const ticket=++connectionGeneration;startGeneration++;starting=false;restoring=true;if(!session){personalSnapshot=null;protect();}controls();
  try{
   const saved=await native.restoreConnection();if(ticket!==connectionGeneration)return;
   if(saved.endpoint){$('server').value=saved.endpoint;$('username').value=saved.username??'';savedIdentity=JSON.stringify([saved.endpoint,saved.username??'']);loadSettings(saved.settings);}
   $('retry-connection').hidden=!saved.hasSession&&!saved.hasSavedCredentials;
   if(saved.authState==='offline')throw Error('Check your private server and VPN connection.');
   if(saved.authState==='needsOneTimeCode'){pane(true,true);status('Your previous sign-in used an authenticator code. Sign in with a fresh code if required; otherwise leave it blank.');return;}
   if(!saved.hasSession){status(saved.endpoint?'Saved server and account restored. Sign in once to enable automatic sign-in.':'Connect to your existing private Assistant server in Settings.');return;}
   status('Reconnecting to your saved server…');await bindSession(saved.account??await api('/api/auth/v1/session'),ticket);$('retry-connection').hidden=true;
  }catch(error){if(ticket!==connectionGeneration)return;log('connection_restore_failed');if(error.code==='personal_session_reauthentication_required'){personalSnapshot=null;protect();pane(true,true);status('Sign in again to open your personal session. The previous server session is not automatically revoked.');}else if(error.status===401||error.status===403){session=null;personalSnapshot=null;protect();await native.forgetSession();$('retry-connection').hidden=true;status('Your saved session expired or was revoked. Sign in again in Settings.');}else{status('Saved connection is currently unavailable. Open Settings to reconnect. '+error.message);}}
  finally{if(ticket===connectionGeneration){restoring=false;controls();}}
 }
 const diagnosticStatus=async()=>{if(typeof native.diagnosticsStatus!=='function'){$('verbose-diagnostics').disabled=true;$('share-diagnostics').disabled=true;$('clear-diagnostics').disabled=true;return;}const value=await native.diagnosticsStatus();diagnosticEnabled=value.enabled===true;$('audit-indicator').hidden=value.auditActive!==true&&value.auditStopping!==true;$('audit-indicator').textContent=value.auditStopping?'Diagnostic capture may still be stopping.':value.auditContent?'Diagnostic session enabled; foreground speech content and audio may be recorded.':'Diagnostic session enabled. Start foreground listening to capture.';$('verbose-diagnostics').checked=diagnosticEnabled;$('verbose-diagnostics-status').textContent=value.storageError?'Diagnostics storage is unavailable on this phone.':`${diagnosticEnabled?'Diagnostics are on':'Diagnostics are off'} · ${Number.isSafeInteger(value.count)?value.count:0} events stored.`;};
 $('verbose-diagnostics').onchange=run(async()=>{const value=await native.setDiagnosticsEnabled({enabled:$('verbose-diagnostics').checked});diagnosticEnabled=value.enabled===true;await diagnosticStatus();});
 $('share-audit-diagnostics').onclick=run(async()=>{const button=$('share-audit-diagnostics');button.disabled=true;try{await shareOptionalCapture(native,$('audit-share-status'));}finally{button.disabled=false;}});
 $('share-diagnostics').onclick=run(async()=>{const notice=$('routine-share-status'),button=$('share-diagnostics');button.disabled=true;notice.textContent='Preparing diagnostic log…';try{const result=await native.shareDiagnostics();notice.textContent=result.shared?'Diagnostic log shared.':'Sharing cancelled.';}catch(error){const allowed=['There are no diagnostic events to share yet.','The diagnostic file could not be prepared on this device.','Open the app and close other panels before sharing diagnostics.'];notice.textContent=allowed.includes(error?.message)?error.message:'Could not open diagnostic sharing. Try again.';}finally{button.disabled=false;}});
 $('clear-diagnostics').onclick=run(async()=>{await native.clearDiagnostics();await diagnosticStatus();});
 void diagnosticStatus().catch(()=>{$('verbose-diagnostics-status').textContent='Diagnostics are unavailable.';});
 $('open-settings').onclick=run(async()=>{if(probeActive)await native.stopAudioProbe();pane(true);});$('close-settings').onclick=run(async()=>{invalidateConnectionViews();voiceSettings.invalidate();if(probeActive)await native.stopAudioProbe();pane(false);});
 $('retry-connection').onclick=run(restore);
 $('connection').onsubmit=run(async()=>{
  await reminderView.revoke();log('sign_in_start');const ticket=++connectionGeneration;restoring=true;startGeneration++;personalSnapshot=null;protect();session=null;context=null;controls();
  try{
   const endpoint=$('server').value.trim().replace(/\/$/,''),username=$('username').value.trim().toLowerCase(),identity=JSON.stringify([endpoint,username]);
   if(identity!==savedIdentity)loadSettings('{}');savedIdentity=identity;$('assistant').replaceChildren(new Option('Choose an Assistant',''));
   await native.configure({endpoint,username});$('retry-connection').hidden=true;
   let account;try{account=await api('/api/auth/v1/sign-in',{username,password:$('password').value,...($('totp').value?{totp:$('totp').value}:{})});}finally{$('password').value='';$('totp').value='';}
   $('retry-connection').hidden=false;await bindSession(account.session,ticket,true);log('sign_in_done');$('retry-connection').hidden=true;
  }catch(error){log('sign_in_failed');if(ticket===connectionGeneration){session=null;protect();}throw error;}finally{if(ticket===connectionGeneration)restoring=false;}
 });
 $('start').onclick=run(async()=>{
  const ticket=++startGeneration,owner=session;
  const currentRequest=()=>ticket===startGeneration&&!!owner&&session===owner&&!document.hidden;
  starting=true;textState={};controls();try{
   const admitted=await activatePersonalSession(currentRequest,{voice:true});
   if(!admitted||!currentRequest()||!privateAllowed)return;
   const current=await ensureChat(currentRequest);
   if(!current||!currentRequest()||!privateAllowed)return;
   if(!personalPhone(current.endpoint)||current.endpoint.endpointId!==admitted.endpoint.endpointId){
    protect();throw Error('The phone connection changed. Reconnect before using voice.');
   }
   if(!hasVoice(current.endpoint))throw Error(voiceUnavailable);
   const mapping=currentAcknowledgmentMapping();
   acknowledgmentMouthMappingId=mapping?crypto.randomUUID():undefined;acknowledgmentRenderer=mapping?renderer.current:null;acknowledgmentCapability=JSON.stringify(mapping);acknowledgmentGeneration=epoch;acknowledgmentScope=currentAcknowledgmentScope();
   nativeState=await native.start({request:{...mapping,acknowledgmentMouthMappingId,sessionId:session.sessionId,expectedSessionRevision:current.revision,endpointId:current.endpoint.endpointId,assistantId:$('assistant').value},background:$('background').checked,forceServerTranscription:$('force-server-transcription').checked});status(nativeState.phase??'Connecting native audio…');refreshDisplay();
  }finally{if(ticket===startGeneration)starting=false;}
 });
 $('finish-speech').onclick=run(async()=>{nativeState=await native.finishUtterance();status('Transcribing your speech…');});
 $('stop').onclick=run(async()=>{
  const interrupted=textTurn?.delivery;
  appearanceLoad?.abort();clearTypedTurn();startGeneration++;textGeneration++;textState={};starting=false;
  // Stop the native task first. Cancellation cannot determine whether
  // the host accepted this message. Keep only the status check available.
  try{nativeState=await native.stop();chatsLoaded=false;status('Conversation stopped. Microphone and playback are off.');}
  finally{interrupted?.uncertain();}
 });
 const localProbe=mode=>run(async()=>{
  const ticket=++probeGeneration;startGeneration++;textGeneration++;starting=false;textState={};probeActive=true;probeMode=mode;controls();
  $('probe-status').textContent='Stopping the conversation for a local audio test…';
  try{await native.startAudioProbe({mode});}catch(error){if(ticket===probeGeneration){probeActive=false;$('probe-status').textContent=error.message;}throw error;}
 });
 $('probe-media').onclick=localProbe('media');$('probe-conversation').onclick=localProbe('conversation');
 $('probe-stop').onclick=run(async()=>{probeGeneration++;await native.stopAudioProbe();probeActive=false;});
 $('copy-audio-diagnostics').onclick=run(async()=>{try{await native.copyAudioDiagnostics();$('diagnostics-copy-status').textContent='Diagnostics copied on this phone. Clipboard copy expires in 5 minutes.';}catch(error){$('diagnostics-copy-status').textContent=error.message;throw error;}});
 history=createMobileHistory({api,owner:()=>session&&privateAllowed&&!document.hidden?{session,principalId:session.principalId,assistantId:$('assistant').value,epoch}:null,current:value=>session===value.session&&privateAllowed&&!document.hidden&&epoch===value.epoch&&$('assistant').value===value.assistantId,afterSelect:async()=>{const ticket=epoch,identity=session;const ready=await activatePersonalSession(()=>ticket===epoch&&identity===session&&!document.hidden);if(!ready)throw Error('The selected conversation could not restore its private audience.');}});
 const renderHistoryEntry=entry=>{
  const assistant=entry.speaker==='assistant', retained=entry.content.state==='retained';
  message(assistant?'assistant':'user',retained?entry.content.text:'[Message unavailable under current history settings]',entry.entryId,false,!assistant&&entry.modality==='voice');
  const row=$('transcript').lastElementChild;
  if(assistant&&entry.modality==='text'&&row?.dataset.trace===entry.entryId){
   const identified=typeof entry.turnId==='string'&&/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(entry.turnId);
   const lifecycle=identified?entry.state:null;
   if(identified)row.dataset.turnId=entry.turnId;
   row.dataset.replyState=['submitted','accepted','generating','interrupted','failed','completed'].includes(lifecycle)?lifecycle:'unknown';
   row.firstChild.textContent=lifecycle==='completed'?'Assistant':
    lifecycle==='interrupted'?'Assistant · interrupted reply':lifecycle==='failed'?'Assistant · failed reply':
    ['submitted','accepted','generating'].includes(lifecycle)?'Assistant · reply pending':'Assistant · saved reply (completion unconfirmed)';
   if(retained&&lifecycle==='completed'&&entry.listSurface&&entry.conversationId===historyConversation)
    showListReply(row,entry.content.text,entry.listPresentation,target=>showChatSurface(target,entry.listSurface,session,$('assistant').value,entry.conversationId),{restored:true});
  }
  if(assistant&&retained&&row?.dataset.trace===entry.entryId){const generation=epoch,identity=session,conversation=historyConversation;const current=()=>privateAllowed&&!document.hidden&&session===identity&&epoch===generation&&historyConversation===conversation&&row.isConnected;
   appendReactionControls(row,entry,{document,current,disabled:historyBusy||!!nativeState.active||!!textState.busy,change:async(operation,value)=>{if(!current()||historyBusy||nativeState.active||textState.busy)throw Error('Conversation changed.');historyBusy=true;controls();try{await history.changeReaction(entry,operation,value);}finally{historyBusy=false;controls();if(current())await recoverSelected(conversation);}},onError:error=>{if(current())$('history-status').textContent=error.message;}});
  }
 };
 const chatTime=new Intl.DateTimeFormat(undefined,{dateStyle:'short',timeStyle:'short'});
 const savedChatLabel=chat=>{
  const time=Date.parse(chat.lastActivityAt);
  const label=chat.title==='New chat'?(Number.isFinite(time)?'Saved chat · '+chatTime.format(time):'Saved chat'):chat.title;
  return label+(chat.archived?' (archived)':'');
 };
 const showHistory=result=>{
  if(historyConversation!==result.selected?.conversationId)resetDelivery();
  deliveryAvailable=result.delivery===true;
  changeDraft(result.selected?.conversationId??null);
  historyCursor=result.cursor;historyConversation=result.selected?.conversationId??null;
  if(result.selected){
   const picker=$('history-list'), chat=result.selected;
   if(!Array.from(picker.options).some(option=>option.value===chat.conversationId))picker.add(new Option(savedChatLabel(chat),chat.conversationId));
   picker.value=chat.conversationId;
  }
  selectionReady=true;restoreDraftText();
  $('transcript').replaceChildren();for(const entry of result.entries)renderHistoryEntry(entry);
  $('history-status').textContent='';
  renderUnsentPreview();presentDeliveryResult(result);restoreDelivery();controls();
 };
 async function recoverSelected(expected=null){
  // Saved history can omit content by design. A foreground check while
  // talking must not replace a current live exchange with those placeholders.
  if(!privateAllowed||document.hidden||!session||!$('assistant').value||historyBusy||history.isPending()||textState.busy||explicitDraft||(nativeState.active&&selectionReady))return;
  const read=++selectedRead, generation=textGeneration, identity=session, assistant=$('assistant').value;
  const current=()=>read===selectedRead&&generation===textGeneration&&session===identity&&
   assistant===$('assistant').value&&!document.hidden&&privateAllowed&&!textState.busy&&!explicitDraft;
  try{
   const view=await history.readSelected(expected);
   if(!current())return;
   if(!view){
    if(!expected){newChat=true;showHistory({selected:null,entries:[],cursor:null});$('history-list').value='';}
    return;
   }
   newChat=false;showHistory(view);return view;
  }catch(error){
   if(current()&&!expected){selectionReady=false;$('history-status').textContent='Saved chat unavailable. Retry or start a new chat.';controls();}
  }
 }
 async function openCurrentChat(){
  resumeDraftChoice();
  if(!privateAllowed||document.hidden)return;
  void loadChats();
  if(explicitDraft){restoreDraftText();controls();return;}
  await recoverSelected();
 }
 async function loadChats(){
  if(!session||rosterJob||historyBusy||nativeState.active||starting||textState.busy)return;
  const identity=session,job=rosterJob={},ticket=epoch,assistant=$('assistant').value;
  const current=()=>rosterJob===job&&session===identity&&ticket===epoch&&$('assistant').value===assistant&&privateAllowed&&!document.hidden;
  try{
   if(!privateAllowed){if(!await activatePersonalSession(()=>session===identity&&!document.hidden))return;}
   if(history.isPending()){
    const state=await history.view();if(!current())return;
    needsChatResolution=['created','pending'].includes(state.reconciliation);
    if(needsChatResolution)$('history-status').textContent='Select a chat to confirm the previous change.';
    else if(state.reconciliation==='selected'){newChat=false;explicitDraft=false;showHistory(state);}
   }
   const list=await history.listAll();if(!current())return;
   const picker=$('history-list'),selectedOption=Array.from(picker.options).find(option=>option.value===historyConversation);
   picker.replaceChildren(new Option('New chat',''));
   for(const item of list)picker.add(new Option(savedChatLabel(item),item.conversationId));
   if(selectedOption&&!list.some(item=>item.conversationId===historyConversation))picker.add(selectedOption);
   picker.value=historyConversation??'';chatsLoaded=true;
  }catch{
   if(current()&&!selectionReady)$('history-status').textContent='Saved chats unavailable. Retry or start a new chat.';
  }finally{if(rosterJob===job)rosterJob=null;controls();}
 }
 function beginNewChat(focus=true){
  if(focus)backgroundDraft=null;
  if(history.isPending()||needsChatResolution||historyBusy)return;
  resetDelivery();changeDraft(null);withdrawTyped();selectedRead++;textGeneration++;explicitDraft=true;selectionReady=true;newChat=true;
  historyCursor=null;historyConversation=null;$('history-list').value='';
  $('transcript').replaceChildren();$('history-status').textContent='';controls();
  if(focus)$('text-input').focus();
 }
 $('new-chat').onclick=()=>beginNewChat();
 async function ensureChat(isCurrent){
  if(history.isPending()||needsChatResolution)throw Error('Confirm the previous chat change before continuing.');
  if(!selectionReady)throw Error('Wait for your saved chat or choose New chat.');
  if(!newChat)return await api('/api/runtime/v1/session-context');
  historyBusy=true;declaringAudience++;log('history_create');controls();try{const result=await history.create('New chat');if(!isCurrent()){needsChatResolution=true;chatsLoaded=false;throw Error('The chat was created after the request stopped. Select a chat before continuing.');}explicitDraft=false;newChat=false;needsChatResolution=false;selectionReady=false;showHistory(result);log('history_create_done');return await api('/api/runtime/v1/session-context');}catch(error){log('history_create_failed');throw error;}finally{declaringAudience--;historyBusy=false;controls();}
 }
 $('history-list').onfocus=()=>{if((!chatsLoaded||history.isPending()||!privateAllowed)&&!historyBusy&&!nativeState.active&&!starting&&!textState.busy)void loadChats();};
 $('history-list').onchange=run(async()=>{withdrawTyped();textGeneration++;const id=$('history-list').value;if(!id){if(needsChatResolution||history.isPending())throw Error('Select a chat to resolve the previous change.');beginNewChat();return;}if(!privateAllowed)throw Error('Open the selector to restore a private session.');historyBusy=true;declaringAudience++;controls();try{const result=await history.select(id);explicitDraft=false;newChat=false;needsChatResolution=false;showHistory(result);}catch(error){$('history-status').textContent='Chat selection could not be confirmed. Open the selector to check it.';throw error;}finally{declaringAudience--;historyBusy=false;controls();}});
 $('history-older').onclick=run(async()=>{if(!historyCursor||!historyConversation||historyBusy)return;historyBusy=true;controls();try{const page=await history.older(historyConversation,historyCursor);historyCursor=page.cursor;$('transcript').replaceChildren();for(const entry of page.entries)renderHistoryEntry(entry);$('history-status').textContent='';}finally{historyBusy=false;controls();}});
 const selectLoop=useDefault=>run(async()=>{
  const target=renderer,item=target?.currentItem,player=target?.current?.adapter,ticket=epoch;
  if(!player||!item||!privateAllowed||document.hidden||appearanceLoad)return;
  const selector=$('animation-selector'),key=physicsKey(item),saved=loopPreferences;
  const id=useDefault?player.defaultLoopId:selector.value;
  const index=player.loops.findIndex(loop=>loop.id===id);
  if(index<0)throw Error('Choose an available animation loop.');
  if(!target.motionAction('loop',id))throw Error('Animation is unavailable while speech is playing.');
  log(useDefault?'animation_automatic':'animation_selected');
  selector.value=id;saved[key]=index;
  const current=()=>target===renderer&&ticket===epoch&&player===renderer.current?.adapter&&privateAllowed&&saved===loopPreferences;
  try{
   await saveSettings();
   if(current())$('animation-status').textContent='Loop saved for this appearance on this phone.';
  }catch{
   if(current())$('animation-status').textContent='Loop selected for now. This phone could not save it.';
  }
 });
 $('animation-play').onclick=selectLoop(false);
 $('animation-auto').onclick=selectLoop(true);
 $('text-input').oninput=controls;
 function showChatSurface(target,messages,owner,assistantId,conversationId=historyConversation){
  return renderChatSurface(target,messages,(name,item,revision)=>{
   if(textState.busy||historyBusy||!target.isConnected||historyConversation!==conversationId||session!==owner||!privateAllowed||document.hidden||$('assistant').value!==assistantId)return;
   return run(()=>sendTextTurn({source:target,payload:chatAction(messages,name,item,revision)}))();
  },$('transcript'));
 }
 // A foreground refresh can replace the timeline while a receipt is
 // being checked. Only the current conversation can restore a preview.
 function reviewedMessage(){
  const original=recovery?.retry(),row=$('transcript').querySelector('[data-unsent-preview]');
  return original&&row?.dataset.trace===original.requestId&&row.querySelector('p')?.textContent===original.userInput?original:null;
 }
 function renderUnsentPreview(){
  $('transcript').querySelector('[data-unsent-preview]')?.remove();
  const original=deliveryView?.retry&&recovery.retry();
  if(!original)return;
  message('user',original.userInput,original.requestId);
  const row=$('transcript').lastElementChild;
  if(row?.dataset.trace!==original.requestId)return;
  row.dataset.unsentPreview='true';
  row.querySelector('strong').textContent='You · not sent';
 }
 function presentDeliveryResult(view){
  const pending=deliveryResult;
  if(!pending)return;
  deliveryResult=null;
  if(pending.generation!==textGeneration||JSON.stringify(deliveryScope())!==pending.scope)return;
  const {result}=pending;
  if(result.disposition==='notAdmitted')status('The previous message was not accepted.');
  else if(result.state==='completed'){
   const entry=view.entries.find(row=>row.speaker==='assistant'&&row.turnId===result.turnId&&row.modality===result.modality);
   textState={complete:true};
   status(entry?.state==='completed'&&entry.content.state==='retained'?'Reply recovered from saved history.':'The reply completed. Saved text is unavailable.');
  }else status('The previous reply was interrupted or failed.');
 }
 recovery=createMobileSubmissionRecovery({
  api,read:deliveryScope,storage:()=>window.sessionStorage,
  show:state=>{
   deliveryView=state;renderUnsentPreview();controls();
   if(state&&!state.checking&&textState.error)status('Review the previous message below.');
  },
  settled:result=>{
   const scope=deliveryScope();
   if(!scope||scope.conversationId!==result.conversationId)return;
   // A simultaneous connection refresh can win the history read. Let
   // the admitted rendering publish the outcome exactly once.
   const pending=deliveryResult={result,scope:JSON.stringify(scope),generation:textGeneration};
   void recoverSelected(scope.conversationId).then(()=>{
    if(deliveryResult===pending&&pending.generation===textGeneration&&JSON.stringify(deliveryScope())===pending.scope)
     status('Message status received. Reopen the chat to check saved history.');
   });
  }
 });
 $('check-message').onclick=run(()=>recovery.check());
 $('retry-message').onclick=event=>{
  if(!event.isTrusted||event.currentTarget.disabled||event.currentTarget.hidden||!deliveryScope())return;
  const retry=reviewedMessage();
  if(!retry||$('text-input').value)return;
  return run(()=>sendTextTurn(null,retry))(event);
 };
 $('text-chat').onsubmit=run(()=>sendTextTurn());
 async function sendTextTurn(action,retry=null){
  if(restorePending||recovery.waiting()&&!retry)return;
  const source=action?.source,prompt=retry?.userInput??action?.payload.userInput??$('text-input').value;if(!prompt.trim()||textState.busy)return;
  if(!session||!$('assistant').value||offline||!selectionReady||!privateAllowed||historyBusy||nativeState.active||starting)throw Error('Stop listening and select an Assistant before sending text.');
  const ticket=++textGeneration,trace=retry?.requestId??crypto.randomUUID(),assistantId=$('assistant').value,owner=session;
  let payload,attempt;
  deliveryResult=null;textState={busy:true};controls();status('Checking the current conversation…');
  try{const current=await activatePersonalSession(()=>ticket===textGeneration&&!!session&&!document.hidden);if(!current||ticket!==textGeneration||!privateAllowed||document.hidden)return;const bound=await ensureChat(()=>ticket===textGeneration&&session===owner&&!document.hidden);
   if(ticket!==textGeneration||!privateAllowed||document.hidden||session!==owner)return;
   setContext(bound);
   const selected=bound?.selectedConversation;
   if(!selected||selected.conversationId!==historyConversation||selected.assistantId!==assistantId||selected.effectiveUserId!==owner.principalId)throw Error('Select your private chat before sending.');
   textTurn={generation:ticket,trace,owner,assistant:assistantId,chat:selected.conversationId,endpoint:bound.endpoint?.endpointId,revision:bound.revision,audience:textAudienceKey(personalSnapshot)};
   if(source&&!source.isConnected){clearTypedTurn(true);return;}
   // Structured list buttons already reconcile through their exact
   // operation. Ordinary messages use the advertised delivery companion.
   const negotiated=!action&&deliveryScope();
   if(retry&&(!negotiated||reviewedMessage()?.requestId!==trace||retry.conversationId!==selected.conversationId||
     retry.assistantId!==assistantId||$('text-input').value))throw Error('The original message cannot be retried here.');
   payload=retry??{assistantId,conversationId:selected.conversationId,userInput:prompt,trace,...action?.payload,
    ...(negotiated?{requestId:trace,deliveryPin}:{})};
   if(negotiated){
    attempt=recovery.begin(payload);
    textTurn.delivery=attempt;
   }
   message('user',cardPrompt(action?.payload,prompt),trace);
   if(!action){$('text-input').value='';drafts.delete(draftKey(historyConversation));}
   status('Sending text to your Assistant…');refreshDisplay();
   const result=await native.sendText(payload);
   if(!sameTurn(textTurn)||textTurn.trace!==trace)return;
   if(result.trace!==trace||(textTurn.interaction&&textTurn.interaction!==result.interactionTraceId)||typeof result.text!=='string')throw Error('The text response did not match this message.');
   attempt?.complete();
   const row=presentTypedReply($('transcript'),trace,result.text,'completed');textTurn=null;
   if(result.surface&&row){
    const shown=showListReply(row,result.text,result.listPresentation,target=>showChatSurface(target,result.surface,owner,assistantId));
    if(shown&&source?.isConnected)showChatSurface(source,result.surface,owner,assistantId);
   }
   textState={complete:true};chatsLoaded=false;status('Text reply received. Microphone remains off.');
  }catch(error){if(ticket!==textGeneration)return;
   // Only the native client's recognized pre-inference rejection is safe to
   // return to the draft. Unknown failures may already have been admitted.
   if(error.code==='list_scope_unavailable'&&sameTurn(textTurn)){
    attempt?.complete();
    clearTypedTurn(true);
    for(const card of $('transcript').querySelectorAll('.list-surface'))card.remove();
    if(!action&&!$('text-input').value){$('text-input').value=prompt;drafts.set(draftKey(historyConversation),prompt);}
    textState={error:true};status('Private lists are unavailable. You can keep chatting.');return;
   }
   if(source?.isConnected&&payload?.listSurfaceId&&sameTurn(textTurn)&&
      !['runtime_context_changed','text_scope_changed','personal_session_reauthentication_required'].includes(error.code)){
    const original=textTurn;
    try{
     const latest=await native.sendText({...payload,refreshListSurface:true});
     if(!sameTurn(original))return;
     if(latest.trace===trace&&latest.surface&&source.isConnected&&
        ['saved','unconfirmed'].includes(latest.originalOperation)&&showChatSurface(source,latest.surface,owner,assistantId)){
      clearTypedTurn(true);textState={complete:true};chatsLoaded=false;
      status(latest.originalOperation==='saved'?'Saved. The list has been refreshed.':'Review the current list before trying again.');
      return;
     }
    }catch{/* Read back saved history next. Never recreate the command. */}
    if(!sameTurn(original))return;
    if(source.isConnected)source.textContent='Open the saved list to check the result.';
   }
   if(attempt&&sameTurn(textTurn)&&!['runtime_context_changed','text_scope_changed','list_items_not_saved'].includes(error.code)){
    clearTypedTurn(true);textState={error:true};
    attempt.uncertain();return;
   }
   if(attempt){if(error.code==='text_scope_changed')recovery.clear();else attempt.complete();}
   if(!action&&error.code==='runtime_context_changed'&&session===owner&&privateAllowed&&!document.hidden&&$('assistant').value===assistantId&&!$('text-input').value){
    $('text-input').value=prompt;
    [...$('transcript').children].find(entry=>entry.dataset.role==='user'&&entry.dataset.trace===trace)?.remove();
   }
   const recover=textTurn?.chat,interaction=textTurn?.interaction;
   const stale=error.code==='text_scope_changed';
   if(error.code==='list_items_not_saved')textTurn?.row?.remove();
   clearTypedTurn(stale);
   textState={error:true};
   if(recover&&!stale&&error.code!=='runtime_context_changed')void recoverSelected(recover).then(view=>{
    if(!view||ticket!==textGeneration||session!==owner||!privateAllowed||document.hidden||$('assistant').value!==assistantId||historyConversation!==recover)return;
    // History can restore the timeline while the server's explicit list outcome remains authoritative.
    if(error.code==='list_items_not_saved'){status(error.message);return;}
    const row=interaction&&view.entries.find(e=>e.speaker==='assistant'&&e.modality==='text'&&e.turnId===interaction);
    if(row?.state==='completed'){textState={complete:true};status('Reply recovered from saved history.');}
    else if(row?.state==='interrupted'||row?.state==='failed')status('Saved history shows an incomplete reply.');
    else status('Saved history checked. Completion of this send is unconfirmed.');
    controls();
   });
   throw error;}
  finally{if(ticket===textGeneration){textState.busy=false;controls();}}
 }
 $('force-server-transcription').onchange=run(async()=>{const chosen=$('force-server-transcription').checked;try{await saveSettings();status('Transcription preference saved on this phone.');}catch(error){$('force-server-transcription').checked=!chosen;throw error;}});
 $('background').onchange=run(()=>native.setBackgroundPolicy({enabled:$('background').checked}));
 $('routes').onclick=run(()=>native.routePicker());
 $('refresh').onclick=run(refresh);
 $('assistant').onchange=run(async()=>{updateEmail();withdrawTyped();textGeneration++;textState={};clearChatChoice();drafts.clear();backgroundDraft=null;$('text-input').value='';await reminderView.revoke();voiceSettings.invalidate();history.invalidate();historyCursor=null;historyConversation=null;newChat=true;chatsLoaded=false;$('history-list').replaceChildren(new Option('New chat',''));rememberedAssistant=$('assistant').value;await saveSettings();clearDisplay();if(privateAllowed){await openCurrentChat();await appearances();}});
 $('apply-appearance').onclick=run(async()=>{
  log('avatar_load');if(appearanceLoad)throw Error('An appearance is already loading.');if(nativeState.active||starting||!privateAllowed)throw Error('Stop listening and review your audience before changing appearance.');
  const item=[catalog.neutral,...catalog.packages].find(x=>x.id===$('appearance').value);if(!item)throw Error('Choose an available appearance.');
  if(!renderer)throw Error('Refresh the display before applying an appearance.');assertMobilePresentation(item);
  const target=renderer,ticket=epoch,controller=appearanceLoad=new AbortController(),timer=setTimeout(()=>controller.abort(),30000);let candidate,saved=false;controls();status('Loading appearance…');
  try{
   candidate=await target.prepare(item,controller.signal);controller.signal.throwIfAborted();
   if(target!==renderer||target.disposed||target.contextLost||ticket!==epoch||!privateAllowed||nativeState.active||starting)throw Error('The display or conversation changed while loading.');
   if(ticket!==epoch||!privateAllowed||document.hidden)throw Error('The audience changed while loading.');
   await persistMobileAppearanceSelection(selections,$('assistant').value,item,saveSettings);saved=true;commitMobileAppearance(target,item,candidate,controller.signal,()=>target===renderer&&ticket===epoch&&privateAllowed&&!document.hidden&&!nativeState.active&&!starting);candidate=null;animations(item);updatePhysics(item);log('avatar_ready');$('intro').hidden=true;status('Appearance applied and saved on this phone.');
  }catch(error){log('avatar_failed');if(!saved&&ticket===epoch&&privateAllowed&&!document.hidden){animations({id:'neutral'});updatePhysics({id:'neutral'});throw Error('Appearance could not be loaded. A neutral display is shown; your saved choice is unchanged. Choose an appearance and retry.');}throw error;}finally{if(candidate)target.release(candidate);clearTimeout(timer);if(appearanceLoad===controller)appearanceLoad=null;}
 });
 $('sign-out').onclick=run(async()=>{
  await reminderView.revoke();log('sign_out');connectionGeneration++;startGeneration++;starting=false;personalSnapshot=null;protect();await native.stop();let remoteFailed=false;try{await api('/api/auth/v1/sign-out',{});}catch{remoteFailed=true;}finally{session=null;nativeState={};$('retry-connection').hidden=true;await native.forgetSession();pane(true);status(remoteFailed?'Signed out on this phone. The server was unavailable; its session could not be revoked.':'Signed out. Server and account details are remembered.');}
 });
 let reconnectPending=false, resuming=false;
 const eventListener=native.addListener('event',event=>{
  if(event.type==='textProgress'){
   if(sameTurn(textTurn)&&event.trace===textTurn.trace&&typeof event.interactionTraceId==='string'&&typeof event.text==='string'&&event.text.length<=64000){
    if(textTurn.interaction && event.interactionTraceId!==textTurn.interaction)return;
    textTurn.interaction=event.interactionTraceId;
    textTurn.fullText=event.text;
    textTurn.row=presentTypedReply($('transcript'),textTurn.trace,event.text,'streaming');
    if(textTurn.row&&event.surface)showListReply(textTurn.row,event.text,event.listPresentation,target=>{
     if(!showChatSurface(target,event.surface,textTurn.owner,textTurn.assistant,textTurn.chat))return false;
     target.inert=true;return true;
    });
    status('Receiving reply…');
   }
  }else if(event.type==='healthSyncProgress'){healthProgress.update(event.progress)}
  else if(event.type==='healthSharingIntentChanged'){void healthSharing.refresh()}
  else if(event.type==='connection'){
   if(connectionIndicator.update(event.connection)){
    if(['network_unavailable','service_unavailable'].includes(event.connection.reason))offline=true;
    else if(event.connection.reason==='verified')offline=false;
    controls();
    if(['signed_out','authentication_required'].includes(event.connection.reason)&&session){
     userLocked=true;protect();controls();
    }else if(offline)reconnectPending=true;
    else if(event.connection.reason==='verified'&&reconnectPending&&!restoring&&!resuming&&!textState.busy&&!document.hidden){
     reconnectPending=false;void resume().catch(()=>{});
    }
   }
  }
  else if(event.type==='audit'){$('audit-indicator').hidden=event.active!==true&&event.stopping!==true;$('audit-indicator').textContent=event.stopping?'Diagnostic capture may still be stopping.':event.contentEnabled?'Diagnostic session enabled; foreground speech content and audio may be recorded.':'Diagnostic session enabled. Start foreground listening to capture.';}
  else if(event.type==='audioProbe'){probeActive=event.active===true;if(event.mode==='media'||event.mode==='conversation')probeMode=event.mode;$('probe-status').textContent=String(event.status??'').slice(0,500);$('probe-detail').textContent=String(event.diagnostics??'').slice(0,2000);$('probe-detail').hidden=!$('probe-detail').textContent;controls();}
  else if((event.type==='audience'||event.type==='personalSession')&&!event.active){
   startGeneration++;starting=false;
   if(event.authoritative===true||event.type==='personalSession'){
    // UIKit and visibilitychange can arrive in either order. Only a temporary
    // suspension can preserve a draft. Locks and withdrawals always clear it.
    const suspended=event.type==='personalSession'&&event.suspension==='background'&&
     !event.authoritative&&!pendingLock&&(!userLocked||!!backgroundDraft);
    // A failed network check can leave the private view temporarily locked.
    // Preserve only the already hidden note until this same owner returns.
    if(suspended&&!userLocked)rememberBackgroundDraft();
    userLocked=true;personalSnapshot=null;protect(suspended);
   }
   status(event.reason??'Conversation transport stopped.');controls();
  }
  else if(event.type==='state'){
   checkAcknowledgmentMapping();nativeState=event.state;$('route').textContent=event.state.route||'System route';if(!textState.busy)status(event.state.phase);
   renderer?.applyState(event.state.playing?'speaking':event.state.active?'listening':'idle');
   if(event.state.authorizationLost===true){userLocked=true;personalSnapshot=null;protect();}controls();
  }else if(event.type==='reminderRefresh'){reminderView.wake();
  }else if(event.type==='listSurface'){
   if(privateAllowed&&!document.hidden&&session){
    const entry=[...$('transcript').children].find(x=>x.dataset.role==='assistant'&&x.dataset.trace===event.trace);
    if(entry)showChatSurface(entry.lastElementChild,event.messages,session,$('assistant').value);
   }
  }else if(event.type==='transcript'){message('user',event.text,event.trace,false,true);if(event.reviewListRequest===true&&privateAllowed&&!document.hidden&&!$('text-input').value)$('text-input').value=event.text;}else if(event.type==='textDelta')message('assistant',event.text,event.trace,true);
 });
 // Reconcile after listener registration so early native restore events are not lost.
 void Promise.resolve(eventListener).then(()=>native.snapshot()).then(value=>connectionIndicator.update(value.connection)).catch(()=>connectionIndicator.unavailable());
 $('unlock-session').onclick=run(async()=>{
  if(!session||pendingLock)return;
  const owner=session,ticket=connectionGeneration;
  const current=()=>ticket===connectionGeneration&&session===owner&&!document.hidden;
  if(!await activatePersonalSession(current,{unlock:true})||!current()||!privateAllowed)return;
  await refresh();
  if(!current()||!privateAllowed)return;
  await openCurrentChat();
  if(current()&&privateAllowed)status('Personal session unlocked. Tap Start when ready.');
 });
 $('lock-session').onclick=run(async()=>{
  const identity=session,saved=personalSnapshot,selected=context,connection=connectionGeneration;
  userLocked=true;startGeneration++;starting=false;protect();
  if(!identity||!saved||!selected?.endpoint){controls();await native.stop();return;}
  pendingLock??={operation:'lock',operationId:crypto.randomUUID(),declarationId:saved.personalSessionId??crypto.randomUUID(),expectedAudienceRevision:saved.revision,expectedPersonalSessionEpoch:saved.personalSessionEpoch,expectedSessionRevision:selected.revision,endpointId:selected.endpoint.endpointId,expectedEndpointRevision:selected.endpoint.configurationRevision};
  pendingLockBody??=JSON.stringify(pendingLock);
  const request=pendingLockBody;
  const current=()=>connection===connectionGeneration&&session===identity&&request===pendingLockBody;
  controls();
  // A failed audio stop must not prevent the server withdrawal.
  let stopped=true;
  try{await native.stop();}catch{stopped=false;}
  if(!current())return;
  try{
   const locked=await api('/api/runtime/v1/audience/personal-session',request);
   if(!current())return;
   if(!personalValue(locked)||locked.privateAllowed!==false||locked.personalSessionState!=='locked')throw Error('Lock is unconfirmed.');
   personalGeneration++;personalSnapshot=locked;pendingLock=null;pendingLockBody=null;
   status(stopped?'Personal session locked.':'Personal session locked. Check the microphone and playback on this phone.');
  }catch{
   if(current())status('Locked on this phone. Retry Lock when connected to confirm the server withdrawal.');
  }
 });
 async function resume(){
  if(resuming||restoring||document.hidden)return;
  resuming=true;
  const generation=personalGeneration;
  try{
   const next=await native.snapshot();if(generation!==personalGeneration||document.hidden)return;
   nativeState=next;connectionIndicator.update(nativeState.connection);controls();
   if(!session){await restore();return;}
   const identity=session,ticket=connectionGeneration;
   const current=()=>session===identity&&ticket===connectionGeneration&&!document.hidden;
   if(!await activatePersonalSession(current)||!current())return;
   if($('assistant').value){void refresh().catch(()=>{});await openCurrentChat();}
   else{await refresh();if(current())await openCurrentChat();}
  }finally{resuming=false;}
 }
 const updateComposerViewport=()=>{const viewport=window.visualViewport;const inset=viewport?Math.max(0,window.innerHeight-viewport.height-viewport.offsetTop):0;document.documentElement.style.setProperty('--keyboard-inset',`${Math.round(inset)}px`);
  document.documentElement.dataset.shortChat=String(window.innerHeight-inset<=460);
  document.documentElement.style.setProperty('--chat-height',`${Math.max(0,Math.round(window.innerHeight-inset))}px`);};
 window.visualViewport?.addEventListener('resize',updateComposerViewport);window.visualViewport?.addEventListener('scroll',updateComposerViewport);window.addEventListener('resize',updateComposerViewport);updateComposerViewport();
 document.addEventListener('lifestream-native-resume',()=>{void resume().catch(error=>status(error.message));});
 document.addEventListener('visibilitychange',()=>{
  if(document.hidden){rememberBackgroundDraft();probeGeneration++;probeActive=false;void native.stopAudioProbe?.().catch(()=>{});protect(true);}
  else void resume().catch(error=>status(error.message));
 });
 window.addEventListener('pagehide',()=>{probeGeneration++;probeActive=false;void native.stopAudioProbe?.().catch(()=>{});protect();});
 controls();status('Restoring saved connection…');void restore();
 return {refresh,api,get state(){return {session,privateAllowed,nativeState}}};
}
