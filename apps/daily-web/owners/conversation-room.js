import {installReminderWall} from '/control/reminder-wall.js';
import {createSubmissionRecovery,deliveryPin,transcriptRevision} from './conversation-delivery.js';
import {installDailySavingChoice} from './conversation-saving.js';
import {renderChatSurface,chatAction,cardPrompt,readSavedCard} from './chat-surface.js';
import {listPresentation,listDisplayText} from './list-presentation.js';
import {renderMessageContent} from './message-markdown.js';
import {isPersonalDailyPersistentSession,personalDailySessionCurrent,personalDailySessionKey} from './personal-session-policy.js';
import {readNativeUserContextDraftContinuity} from '/daily/owners/user-context.js';
const nativeDailyContextDraftResumers=new WeakMap();
export function resumeNativeDailyContextDraft(room,history,historyAnchor,candidate){try{return nativeDailyContextDraftResumers.get(room)?.(history,historyAnchor,candidate)??'different';}catch{return 'different';}}
// Constructor-only current pending selection metadata; never an input/display grant.
const nativeDailyPendingSelectionReaders=new WeakMap(),nativeDailyLocalTurnDisplayReaders=new WeakMap(),nativeDailyLocalTurnDisplayWatches=new WeakMap(),nativeDailyCanonicalTurnReconcilers=new WeakMap();
export function readNativeDailyPendingSelectionRepair(room,history,historyAnchor){try{return nativeDailyPendingSelectionReaders.get(room)?.(history,historyAnchor)===true;}catch{return false;}}
export function readNativeDailyLocalTurnDisplay(room,history,historyAnchor){try{return nativeDailyLocalTurnDisplayReaders.get(room)?.(history,historyAnchor)??null;}catch{return null;}}
export function watchNativeDailyLocalTurnDisplay(room,history,historyAnchor,listener){try{return nativeDailyLocalTurnDisplayWatches.get(room)?.(history,historyAnchor,listener)??(()=>{});}catch{return ()=>{};}}
export function reconcileNativeDailyCanonicalTurnDisplay(room,history,historyAnchor){try{return nativeDailyCanonicalTurnReconcilers.get(room)?.(history,historyAnchor)===true;}catch{return false;}}
/*BEGIN_NATIVE_MEDIA1*/const nativeRoomMediaPublishers=new WeakMap();
export function readNativeRoomOwnerProjection(owner){try{return nativeRoomMediaPublishers.get(owner)?.()??null;}catch{return null;}}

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
/*END_NATIVE_MEDIA1*/// Derived scalar publication; membership exists only inside this constructor module.
const nativeRoomCarePublishers=new WeakMap();
const nativeRoomCareEpochs=new WeakMap();
export function readConversationRoomCareScope(owner,userContextOwner,historyOwner){
 try{const publish=nativeRoomCarePublishers.get(owner);return publish?publish(userContextOwner,historyOwner):null;}catch{return null;}
}
export function createConversationRoomCareBinding(owner,userContextOwner,historyOwner){
 const publish=nativeRoomCarePublishers.get(owner),readEpoch=nativeRoomCareEpochs.get(owner);
 if(!publish||!readEpoch)return null;
 const initial=publish(userContextOwner,historyOwner);if(!initial)return null;
 const entryEpoch=readEpoch();let retired=false;
 const read=()=>{
  if(retired||readEpoch()!==entryEpoch){retired=true;return null;}
  const value=publish(userContextOwner,historyOwner);
  if(retired||readEpoch()!==entryEpoch||!value||Object.keys(initial).some(key=>initial[key]!==value[key])){retired=true;return null;}
  return value;
 };
 return Object.freeze({read,readOwner(){return read()?owner:null;},retire(){retired=true;}});
}
import {getSettingsDraftCoordinator} from '/daily/owners/settings-draft.js';
import {AcknowledgmentCache} from '/daily/owners/acknowledgments.js';
import {installIncidentReview} from '/daily/owners/incidents.js';
import { installAutomaticMemory } from "/daily/owners/automatic-memory.js";
import { installPresentation } from "/daily/owners/presentation.js";
import {ConversationOutput} from '/daily/owners/conversation-output.js';
import {ConversationCapture} from '/daily/owners/conversation-capture.js';
import {readNativeHistoryInputBinding,watchNativeHistoryInputBinding,readNativeHistoryDraftHold} from '/daily/owners/conversation-history.js';
import {readNativeShellChatAnchors} from '/daily/owners/shell.js';
import {installConversationCamera} from '/control/conversation-camera.js';
import {installUrgentAttention} from '/daily/owners/urgent-attention.js';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dimensions=['initiative','warmth','curiosity','followThrough','persistence'];
const pretty=value=>String(value??'Unknown').replace(/([a-z])([A-Z])/g,'$1 $2').replace(/^./,c=>c.toUpperCase());
export function installConversationRoom({anchor,api,context,cameraCapture=null,dailyView=false,voiceDebug=null}){
 anchor.innerHTML=dailyView?`<div class="room-layout daily-room-layout"><section class="room-dialogue daily-dialogue" aria-label="Conversation"><div class="timeline room-scroll-body"><section id="room-saved-timeline" aria-label="Conversation history"></section><ol id="room-turns" class="room-turns daily-local-turns" aria-label="Current conversation"></ol></div><div class="composer-area"><div id="room-recovery" hidden><span id="room-recovery-label" role="status"></span><button type="button" id="room-check">Check again</button><button type="button" id="room-retry" hidden>Retry original message</button></div><p id="room-status" class="conversation-status" role="status" aria-live="polite"></p><p id="room-mic-status" class="daily-voice-status" role="status"></p><form id="room-message-form" class="composer native-composer"><textarea id="room-message" rows="1" maxlength="4000" aria-label="Message your Assistant" placeholder="Message your assistant" required></textarea><button id="room-mic-start" type="button" class="icon-button" aria-label="Voice" title="Voice" data-icon="mic"></button><button id="room-send" type="submit" class="icon-button send" aria-label="Send message" title="Send message" data-icon="up"></button><button id="room-stop" type="button" class="icon-button" aria-label="Stop microphone, response and speech" title="Stop microphone, response and speech" data-icon="stop"></button></form></div></section></div>`:`<div class="room-layout"><section class="room-dialogue" aria-label="Conversation"><div class="section-head"><h3>Talk with your Assistant</h3><span class="status draft" id="room-output-state">Openings off</span></div><p id="room-scope" class="muted">Select an Assistant.</p><p id="room-status" role="status" aria-live="polite"></p><section id="room-saved-timeline" aria-label="Saved conversation"></section><h4>Replies in this page</h4><p class="muted">Local replies below are separate from the saved timeline. Retention is shown on each saved entry.</p><ol id="room-turns" class="room-turns" aria-label="Conversation turns"><li class="muted" data-room-empty>No messages in this page session.</li></ol><form id="room-message-form"><label for="room-message">Your message<textarea id="room-message" rows="3" maxlength="4000" required placeholder="Type a reply…"></textarea></label><div class="actions"><button id="room-send" type="submit">Send message</button><button id="room-stop" type="button" class="secondary">Stop response & speech</button></div></form><p class="muted">The microphone stays off until you start it. With capture on, sustained speech interrupts playback and becomes your next reply. This page displays up to 100 turns. The signed-in session keeps bounded recent context for up to 30 minutes across microphone reconnections. Scope changes and forgetting invalidate that context; automatic memory follows the approved setup scope below.</p><div class="room-microphone"><div class="actions"><button id="room-mic-start" type="button" class="secondary">Start microphone</button><button id="room-mic-stop" type="button" class="secondary" disabled>Stop microphone</button></div><p id="room-mic-status" role="status">Microphone off</p><details><summary>Speech detection</summary><label for="room-sensitivity">Speech sensitivity<input id="room-sensitivity" type="range" min="0" max="100" value="50"></label><p class="muted">Balanced by default. Lower values require stronger speech evidence; higher values admit softer speech. Audio remains in a bounded local buffer until speech qualifies.</p></details></div></section>
 <details class="room-setup" aria-label="Session output" open><summary>Output for this session</summary><p id="room-disclosure" class="muted">Refresh to read the current session.</p><a href="#session">Conversation privacy →</a><label for="room-modality">Opening output<select id="room-modality"><option value="text">Text in this conversation</option><option value="speech">Speech and its transcript</option></select></label><div class="actions"><button id="room-enable" type="button">Enable selected output</button><button id="room-disable" type="button" class="secondary">Turn openings off</button></div><p class="muted">Readiness does not opt you in or start the microphone. Your reviewed Initiative settings still decide whether an opening is allowed. Speech uses the configured voice; prosodic warmth is not supported by its current mapping.</p><a href="#initiative">Review Initiative settings →</a><p id="room-timing" class="muted" role="status">No pending timing adjustment.</p><label><input id="room-ack-audio-only" type="checkbox"> Allow audio-only acknowledgments for this session</label><p class="muted" id="room-ack-status">Acknowledgments need compatible mouth timing for the selected appearance. Other cues are skipped unless audio-only fallback is explicitly allowed. Manage the catalog in Saved voice.</p><details><summary>Temporary attention</summary><p>These controls apply only to the current session. Durable settings stay unchanged.</p><div class="actions"><button id="room-quiet" type="button">Quiet for this session</button><button id="room-clear-mode" type="button" class="secondary">Clear temporary mode</button></div><form id="room-companionship"><h4>Temporary companionship</h4><div class="room-dimensions">${dimensions.map(d=>`<label for="room-${d}">${pretty(d)}<input id="room-${d}" type="number" min="0" max="11" step="1" value="0" required></label>`).join('')}</div><label for="room-minutes">End after<select id="room-minutes"><option value="15">15 minutes</option><option value="30" selected>30 minutes</option><option value="60">1 hour</option></select></label><p class="muted">Requires existing consent, allowed output and the Assistant’s protected bounds. Clearing or expiry does not replay old opportunities.</p><button type="submit">Apply temporary companionship</button></form></details></details></div>
 <details class="room-simulation" hidden><summary>Synthetic opening test</summary><p>Choose a prepared case, enable its output here, then run it. These are simulated events; this form cannot establish identity, physical arrival, audience or consent.</p><form id="room-simulate"><div id="room-catalog" hidden><label for="room-case">Prepared synthetic case<select id="room-case"><option value="">Choose a case…</option></select></label><p id="room-case-status" role="status"></p><div class="actions"><button id="room-case-enable" type="button">Enable case output</button><button id="room-sources-refresh" type="button" class="secondary">Refresh prepared cases</button></div><p id="room-case-output-status" role="status">Openings off</p></div><details id="room-source-details" open><summary>Prepared source details</summary><div class="form-grid"><label for="room-source">Host occurrence ID<input id="room-source" required maxlength="200" autocomplete="off"></label><label for="room-kind">Prepared occurrence kind<select id="room-kind"><option value="availableCheckIn">Available check-in</option><option value="arrivalReturn">Arrival or return</option><option value="groundedFollowUp">Grounded follow-up</option></select></label></div><label for="room-topic">Prepared topic reference (if supplied by the host)<input id="room-topic" maxlength="200" autocomplete="off"></label></details><p class="muted">The host must already bind this occurrence to the signed-in synthetic subject and session. Suppression is a valid result; nothing will be retried or sent through another channel.</p><button id="room-run" type="submit">Run this synthetic opening</button></form></details>
 <section class="room-history" aria-label="Opening history"><div class="section-head"><h3>Recent openings</h3><button id="room-refresh" type="button" class="secondary">Refresh session & history</button></div><p id="room-history-status" class="muted">No history loaded. Refresh does not replay speech or text.</p><label for="room-opportunity">Inspect an opportunity<select id="room-opportunity"><option value="">No opportunities</option></select></label><div id="room-outcome"></div></section>`;
 const $=id=>anchor.querySelector('#room-'+id),auth=()=>window.lifestreamAuth;
 const compact=matchMedia('(max-width:1050px)'),setup=anchor.querySelector('.room-setup');let unifiedLayout=false;
 if(!dailyView){setup.open=!compact.matches;compact.addEventListener('change',()=>{if(!unifiedLayout)setup.open=!compact.matches;});}
 // The shell installs after this owner. Reparent the existing nodes once; keep
 // the same form, listeners, disclosure and capture controls in their owner.
 const presentUnifiedLayout=()=>{
  if(unifiedLayout||dailyView)return;unifiedLayout=true;setup.open=false;
  const dialogue=anchor.querySelector('.room-dialogue'),form=$('message-form'),scroll=document.createElement('div');scroll.className='room-scroll-body';
  for(const child of [...dialogue.children])if(child!==form)scroll.append(child);
  dialogue.prepend(scroll);
 };
 let recovery=null,explicitRetry=null;
 let historyOwner=null,initialHistoryOwner=null,initialHistorySnapshot=null;
 /*BEGIN_NATIVE_DAILY5*/const nativeCareListeners=new Set();const notifyNativeCare=()=>{for(const listener of [...nativeCareListeners])try{listener();}catch{}};/*END_NATIVE_DAILY5*/
 let epoch=0,scopeKey='',session=null,configuration=null,readyMode=null,request=null,records=[],expressionNotes=[],history=[],busy=false,catalogEnabled=false,catalog=[];
 let dailySavingSetting=false;
 let capture,urgent,voiceScope=null,voiceEpoch=0,voiceDisplayOwner=null;const voiceTurns=new Map(),transcriptTurns=new Map();
 const deliveries=new Map();
 const automaticMemory=dailyView?null:installAutomaticMemory({anchor,api,context});
 if(!dailyView)installIncidentReview({anchor,api,context});
 const presentation=installPresentation({anchor,api,dailyView,identity:()=>({assistantId:context()?.assistantId,relationshipId:context()?.relationship?.relationshipId??null/*BEGIN_NATIVE_MEDIA1*/,profileId:context()?.profileId,profileRevision:context()?.profileRevision,userContextOwner:context()?.userContextOwner/*END_NATIVE_MEDIA1*/}),busy:()=>busy||!!output?.turn||!!capture?.pending||!!capture?.speaking,playback:()=>output?.playbackSample()});
 const focusCurrent=()=>document.hasFocus()||dailyView&&isPersonalDailyPersistentSession(auth().session);
 const scope=()=>{const c=context(),s=auth().session,effective=window.lifestreamUserContext?.read()?.context;if(auth().mode!=='local-password'||!s||!c?.assistantId||window.lifestreamUserContext&&!effective)throw new Error('Sign in and select an Assistant first.');return {assistantId:c.assistantId,relationshipId:c.relationship?.relationshipId??null,sessionId:s.sessionId,principalId:s.principalId,effectiveUserId:effective?.effectiveUserId??s.principalId,contextGeneration:effective?.generation??0,conversationId:historyOwner?.readSelection()?.conversationId??null};};
 const cameraScope=()=>{
  if(session?.ended||Date.parse(auth().session?.expiresAt??'')<=Date.now())throw Error('This conversation has ended.');
  return {...scope(),endpointId:session?.endpoint?.endpointId??null,sessionRevision:session?.revision??null};
 };
 const camera=dailyView?cameraCapture?.install({scope:cameraScope,api,refresh:()=>refreshSession()})??null:
   installConversationCamera({anchor:anchor.querySelector('.room-dialogue'),api,capture:cameraCapture,scope:cameraScope});
 const route=s=>{if(!s.relationshipId)throw new Error('Select a relationship before enabling Initiative. Ordinary typed messages remain available.');return `/api/admin/v1/assistants/${s.assistantId}/relationships/${s.relationshipId}/initiative/v1`;};
 const same=(s,ticket)=>{try{return epoch===ticket&&JSON.stringify(scope())===JSON.stringify(s);}catch{return false;}};
 // A deliberate audio mode change invalidates the old private session
 // projection. Preserve only a short-lived instruction for the same owner.
 // It cannot open a socket, grant permission or resume capture.
 let audioNotice=null;
 const audioHint='Audio is ready. Choose Voice again to turn on the microphone.';
 const updateAudioHint=()=>{
  if(!dailyView||!audioNotice)return;
  const note=audioNotice,metadata=window.lifestreamShellScope?.readBindingMetadata?.();
  if(Date.now()>=note.until||document.hidden||auth()?.session?.sessionId!==note.sessionId){
   audioNotice=null;return;
  }
  if(!metadata||busy||dailyPreparation||capture?.active||$('mic-start').disabled)return;
  const owner=dailyOwner();
  if(!owner||metadata.endpointId!==note.endpointId||metadata.endpointRevision!==note.revision||
    draftNamespace(owner.envelope)!==note.namespace||owner.assistantId!==note.assistantId)return;
  if(!$('status').textContent||$('status').textContent==='Connecting voice…')status(audioHint);
 };
 const status=(text,error=false)=>{$('status').textContent=text;$('status').classList.toggle('error',error);};
 const state=text=>{presentation.state(text==='Playing speech'?'preparing':text==='Speech stopped'?'interrupted':'idle');if(!dailyView){$('output-state').textContent=text;$('case-output-status').textContent=text;}};
 const renderDisclosure=()=>{if(dailyView)return;const allowed=session?.runtimeSelfContext?.audienceScope==='authenticatedSession'&&document.documentElement.dataset.audienceProtected!=='true';$('disclosure').textContent=session?`Session revision ${session.revision} · ${allowed?'Approved context allowed':'Private context withheld for the current session or audience'}.`:'Private context withheld until the current session and audience are confirmed.';};
 const call=(body,s=scope(),signal)=>api(route(s),{method:'POST',...(signal?{signal}:{}),body:JSON.stringify({schemaVersion:'1.0.0',...body})});
 const renderBusy=()=>{/*BEGIN_NATIVE_DAILY5*/notifyNativeCare();/*END_NATIVE_DAILY5*/if(!dailyView)for(const name of ['enable','case-enable','run','send','refresh','sources-refresh'])$(name).disabled=busy||!!session?.ended&&['enable','case-enable','run','send'].includes(name)||(['run','case-enable'].includes(name)&&catalogEnabled&&!$('source').value)||(['enable','case-enable','run'].includes(name)&&!!(capture?.pending||capture?.speaking||output?.turn));// An admitted user can precede the first private history snapshot. Do not
  // accept text into a field about to be replaced by a restored conversation.
  const unbound=dailyView&&historyOwner?.savedNavigationReady?.()===false;
  if(dailyView)$('message').disabled=!dailyOwner()||unbound;$('send').disabled=unbound||busy||!!recovery?.waiting()||!!session?.ended||(dailyView?dailySavingSetting||!!dailyPreparation||!!dailyTextPreparation||!dailyOwner():!historyOwner?.readSelection());$('mic-start').disabled=unbound||!!session?.ended||busy||capture?.active===true||(dailyView?dailySavingSetting||!!dailyPreparation||!!dailyTextPreparation||!dailyOwner():!historyOwner?.readSelection());if(!dailyView)$('mic-stop').disabled=!busy&&!capture?.active;else updateAudioHint();presentation.settle();};
 /*BEGIN_BACKGROUND_VOICE11*/
 let backgroundVoiceOwner=null,backgroundVoiceRelease=null;
 const historyInput=history=>{const shell=window.lifestreamShell,descriptor=shell&&Object.getOwnPropertyDescriptor(shell,'history');if(!descriptor||descriptor.value!==history||history!==initialHistoryOwner)return null;const nodes=readNativeShellChatAnchors(shell),anchor=nodes?.history;if(!anchor)return null;const input=readNativeHistoryInputBinding(history,anchor);return input?{shell,anchor,input,method:Object.getOwnPropertyDescriptor(history,'readInputBinding')?.value}:null;};
 const captureBackgroundVoice=(value,s,ticket)=>{
  try{
   const authentication=auth(),authenticatedSession=authentication?.session,userContextOwner=window.lifestreamUserContext,envelope=userContextOwner?.read?.(),phase=userContextOwner?.readScopeState?.(),c=context(),endpoint=value?.endpoint,history=historyOwner,binding=historyInput(history);
   if(document.hidden||!focusCurrent()||!anchor.isConnected||anchor.ownerDocument!==document||!capture?.active||!output.connected||!same(s,ticket)||authentication?.mode!=='local-password'||!authenticatedSession||phase?.phase!=='ready'||phase.busy!==false||!envelope||c?.userContextOwner!==userContextOwner||!nativeMediaUuid(c.profileId)||!Number.isSafeInteger(c.profileRevision)||c.profileRevision<1||value!==session||value.ended===true||value.conversationId!==s.conversationId||value.runtimeSelfContext?.audienceScope!=='authenticatedSession'||endpoint?.endpointClass!=='desktopCompanion'||endpoint.privacyClass!=='personal'||endpoint.ownership!=='personal'||endpoint.health!=='healthy'||!nativeMediaUuid(endpoint.endpointId)||!Number.isSafeInteger(endpoint.configurationRevision)||endpoint.configurationRevision<1||!Number.isSafeInteger(value.revision)||value.revision<1||document.documentElement.dataset.audienceProtected==='true'||!binding||binding.input.conversationId!==s.conversationId||binding.input.assistantId!==s.assistantId||binding.input.effectiveUserId!==s.effectiveUserId)return null;
   if(envelope.context?.actorId!==authenticatedSession.principalId||envelope.context.authenticatedSessionId!==authenticatedSession.sessionId||envelope.context.effectiveUserId!==s.effectiveUserId||envelope.context.generation!==s.contextGeneration||userContextOwner.read()!==envelope)return null;
   const owner={authentication,authenticatedSession,userContextOwner,envelope,endpointId:endpoint.endpointId,endpointRevision:endpoint.configurationRevision,sessionRevision:value.revision,profileId:c.profileId,profileRevision:c.profileRevision,scope:s,ticket,history,shell:binding.shell,historyAnchor:binding.anchor,inputMethod:binding.method,historyGeneration:binding.input.generation,conversationRevision:binding.input.conversationRevision};
   const finalBinding=historyInput(history),sameScope=same(s,ticket),finalPhase=userContextOwner.readScopeState(),finalEnvelope=userContextOwner.read(),finalAuth=auth(),finalContext=context(),finalSession=session,finalEndpoint=session?.endpoint;
   return sameScope&&finalBinding&&finalBinding.shell===owner.shell&&finalBinding.anchor===owner.historyAnchor&&finalBinding.method===owner.inputMethod&&finalBinding.input.generation===owner.historyGeneration&&finalBinding.input.conversationId===s.conversationId&&finalBinding.input.conversationRevision===owner.conversationRevision&&finalBinding.input.assistantId===s.assistantId&&finalBinding.input.effectiveUserId===s.effectiveUserId&&finalPhase?.phase==='ready'&&finalPhase.busy===false&&finalAuth===authentication&&finalAuth.session===authenticatedSession&&finalEnvelope===envelope&&window.lifestreamUserContext===userContextOwner&&finalContext?.userContextOwner===userContextOwner&&finalContext.assistantId===s.assistantId&&(finalContext.relationship?.relationshipId??null)===s.relationshipId&&finalContext.profileId===owner.profileId&&finalContext.profileRevision===owner.profileRevision&&c.profileId===owner.profileId&&c.profileRevision===owner.profileRevision&&finalSession===value&&!finalSession.ended&&finalSession.revision===owner.sessionRevision&&finalSession.conversationId===s.conversationId&&finalSession.runtimeSelfContext?.audienceScope==='authenticatedSession'&&finalEndpoint?.endpointId===owner.endpointId&&finalEndpoint.configurationRevision===owner.endpointRevision&&finalEndpoint.endpointClass==='desktopCompanion'&&finalEndpoint.privacyClass==='personal'&&finalEndpoint.ownership==='personal'&&finalEndpoint.health==='healthy'&&historyOwner===history&&epoch===ticket&&capture?.active&&output.connected&&!document.hidden&&focusCurrent()&&document.documentElement.dataset.audienceProtected!=='true'?owner:null;
  }catch{return null;}
 };
 const backgroundVoiceCurrent=()=>{
  try{
   const owner=backgroundVoiceOwner;if(!owner||!capture?.active||!output.connected||!anchor.isConnected||anchor.ownerDocument!==document||epoch!==owner.ticket||auth()!==owner.authentication||auth().session!==owner.authenticatedSession||window.lifestreamUserContext!==owner.userContextOwner||historyOwner!==owner.history)return false;
   const phase=owner.userContextOwner.readScopeState(),envelope=owner.userContextOwner.read(),c=context(),endpoint=session?.endpoint,binding=historyInput(owner.history),effective=envelope?.context;
   if(phase?.phase!=='ready'||phase.busy!==false||envelope!==owner.envelope||c?.userContextOwner!==owner.userContextOwner||c.assistantId!==owner.scope.assistantId||(c.relationship?.relationshipId??null)!==owner.scope.relationshipId||c.profileId!==owner.profileId||c.profileRevision!==owner.profileRevision||effective?.actorId!==owner.authenticatedSession.principalId||effective.authenticatedSessionId!==owner.authenticatedSession.sessionId||effective.effectiveUserId!==owner.scope.effectiveUserId||effective.generation!==owner.scope.contextGeneration||!session||session.ended||session.revision!==owner.sessionRevision||session.conversationId!==owner.scope.conversationId||session.runtimeSelfContext?.audienceScope!=='authenticatedSession'||!endpoint||endpoint.endpointId!==owner.endpointId||endpoint.configurationRevision!==owner.endpointRevision||endpoint.endpointClass!=='desktopCompanion'||endpoint.privacyClass!=='personal'||endpoint.ownership!=='personal'||endpoint.health!=='healthy'||!binding||binding.shell!==owner.shell||binding.anchor!==owner.historyAnchor||binding.method!==owner.inputMethod||binding.input.generation!==owner.historyGeneration||binding.input.conversationId!==owner.scope.conversationId||binding.input.assistantId!==owner.scope.assistantId||binding.input.effectiveUserId!==owner.scope.effectiveUserId)return false;
   const finalBinding=historyInput(owner.history),finalPhase=owner.userContextOwner.readScopeState(),finalEnvelope=owner.userContextOwner.read(),finalAuth=auth(),finalContext=context(),finalSession=session,finalEndpoint=session?.endpoint,finalEffective=finalEnvelope?.context;
   return backgroundVoiceOwner===owner&&finalPhase?.phase==='ready'&&finalPhase.busy===false&&finalEnvelope===envelope&&finalEnvelope===owner.envelope&&finalAuth===owner.authentication&&finalAuth.session===owner.authenticatedSession&&window.lifestreamUserContext===owner.userContextOwner&&finalContext?.userContextOwner===owner.userContextOwner&&finalContext.assistantId===owner.scope.assistantId&&(finalContext.relationship?.relationshipId??null)===owner.scope.relationshipId&&finalContext.profileId===owner.profileId&&finalContext.profileRevision===owner.profileRevision&&c.profileId===owner.profileId&&c.profileRevision===owner.profileRevision&&finalEffective?.actorId===owner.authenticatedSession.principalId&&finalEffective.authenticatedSessionId===owner.authenticatedSession.sessionId&&finalEffective.effectiveUserId===owner.scope.effectiveUserId&&finalEffective.generation===owner.scope.contextGeneration&&historyOwner===owner.history&&finalBinding?.shell===owner.shell&&finalBinding.anchor===owner.historyAnchor&&finalBinding.method===owner.inputMethod&&finalBinding.input.generation===owner.historyGeneration&&finalBinding.input.conversationId===owner.scope.conversationId&&finalBinding.input.conversationRevision===binding.input.conversationRevision&&finalBinding.input.assistantId===owner.scope.assistantId&&finalBinding.input.effectiveUserId===owner.scope.effectiveUserId&&!!finalSession&&!finalSession.ended&&finalSession.revision===owner.sessionRevision&&finalSession.conversationId===owner.scope.conversationId&&finalSession.runtimeSelfContext?.audienceScope==='authenticatedSession'&&finalEndpoint?.endpointId===owner.endpointId&&finalEndpoint.configurationRevision===owner.endpointRevision&&finalEndpoint.endpointClass==='desktopCompanion'&&finalEndpoint.privacyClass==='personal'&&finalEndpoint.ownership==='personal'&&finalEndpoint.health==='healthy'&&epoch===owner.ticket&&capture?.active&&output.connected&&anchor.isConnected&&anchor.ownerDocument===document;
  }catch{return false;}
 };
 const watchBackgroundVoice=()=>{backgroundVoiceRelease?.();backgroundVoiceRelease=null;const owner=backgroundVoiceOwner;if(owner)backgroundVoiceRelease=watchNativeHistoryInputBinding(owner.history,owner.historyAnchor,()=>{if(backgroundVoiceOwner===owner&&!backgroundVoiceCurrent()){backgroundVoiceOwner=null;capture.stop();renderBusy();}});};
 const voiceScopeCurrent=()=>backgroundVoiceOwner?backgroundVoiceCurrent():!!voiceScope&&same(voiceScope,voiceEpoch);
 /*BEGIN_NATIVE_DAILY_INTERACTION12*/
 const dailyPreparationRecords=new WeakMap();let dailyPreparation=null,dailyTextPreparation=null,dailyDeferredDraft=null,dailyDraftBinding=null;
 const dailyOwner=()=>{
  const authentication=auth(),authenticatedSession=authentication?.session,uc=window.lifestreamUserContext,state=uc?.readScopeState(),envelope=uc?.read(),c=context(),shell=window.lifestreamShell,h=historyOwner,descriptor=shell&&Object.getOwnPropertyDescriptor(shell,'history');
  if(!dailyView||document.hidden||(!focusCurrent())||!anchor.isConnected||anchor.ownerDocument!==document||document.documentElement.dataset.audienceProtected==='true'||authentication?.mode!=='local-password'||!authenticatedSession||!uc||state?.phase!=='ready'||state.busy!==false||!envelope||c?.userContextOwner!==uc||!nativeMediaUuid(c.assistantId)||!nativeMediaUuid(c.profileId)||!Number.isSafeInteger(c.profileRevision)||c.profileRevision<1||h!==initialHistoryOwner||descriptor?.value!==h||!h)return null;
  const nodes=readNativeShellChatAnchors(shell),binding=h.readBindingState(),finalState=uc.readScopeState(),finalEnvelope=uc.read(),after=context();
  if(!nodes?.history||nodes.history.ownerDocument!==document||!nodes.history.isConnected||!binding||envelope.context.actorId!==authenticatedSession.principalId||envelope.context.authenticatedSessionId!==authenticatedSession.sessionId||binding.assistantId&&binding.assistantId!==c.assistantId||binding.effectiveUserId&&binding.effectiveUserId!==envelope.context.effectiveUserId||finalState.phase!=='ready'||finalState.busy!==false||finalEnvelope!==envelope||authentication.session!==authenticatedSession||uc!==window.lifestreamUserContext||shell!==window.lifestreamShell||Object.getOwnPropertyDescriptor(shell,'history')?.value!==h||historyOwner!==h||after?.assistantId!==c.assistantId||after.profileId!==c.profileId||after.profileRevision!==c.profileRevision||after.userContextOwner!==uc)return null;
  return {authentication,authenticatedSession,uc,envelope,assistantId:c.assistantId,profileId:c.profileId,profileRevision:c.profileRevision,history:h,historyAnchor:nodes.history,shell,generation:binding.generation};
 };
 const dailyOwnerSame=record=>{const next=dailyOwner();return !!next&&['authentication','authenticatedSession','uc','envelope','assistantId','profileId','profileRevision','history','historyAnchor','shell','generation'].every(k=>next[k]===record.owner[k]);};
 // Keep only identity metadata here. Unsent text remains owned by History's
 // original draft map; source cover never grants read/send/media authority.
 const draftNamespace=envelope=>JSON.stringify([envelope.contextRef,envelope.context.actorId,envelope.context.authenticatedSessionId,envelope.context.effectiveUserId,envelope.context.installationId,envelope.context.generation,envelope.context.authorityRevision]);
 const rememberDailyDraft=()=>{
  if(!dailyView)return;const owner=dailyOwner(),projection=window.lifestreamShellScope,metadata=projection?.readBindingMetadata?.(),binding=owner&&historyInput(owner.history)?.input;
  dailyDraftBinding=owner&&metadata&&binding?.conversationId&&binding.generation===owner.generation&&dailyOwnerSame({owner})?{owner,projection,endpointId:metadata.endpointId,endpointRevision:metadata.endpointRevision,sessionRevision:metadata.sessionRevision,conversationId:binding.conversationId,conversationRevision:binding.conversationRevision,inputMethod:Object.getOwnPropertyDescriptor(owner.history,'readInputBinding')?.value,historyMethods:Object.fromEntries(['readInputBinding','readBindingState','readDraft','snapshot','protectTemporaryContext'].map(key=>[key,Object.getOwnPropertyDescriptor(owner.history,key)?.value])),metadataMethod:Object.getOwnPropertyDescriptor(projection,'readBindingMetadata')?.value,namespace:draftNamespace(owner.envelope)}:null;
 };
 const dailyDraftCurrent=(record,covered=false)=>{
  if(!record||record!==dailyDraftBinding||!dailyView||document.hidden||!anchor.isConnected||anchor.ownerDocument!==document)return false;
  const {owner}=record,authentication=auth(),uc=window.lifestreamUserContext,state=uc?.readScopeState(),envelope=uc?.read(),c=context(),projection=window.lifestreamShellScope,binding=historyInput(owner.history)?.input,metadata=projection?.readBindingMetadata?.();
  if(authentication!==owner.authentication||authentication.session!==owner.authenticatedSession||uc!==owner.uc||state?.phase!=='ready'||state.busy!==false||envelope!==owner.envelope||draftNamespace(envelope)!==record.namespace||c?.userContextOwner!==uc||c.assistantId!==owner.assistantId||c.profileId!==owner.profileId||c.profileRevision!==owner.profileRevision||projection!==record.projection||!binding||binding.generation!==owner.generation||binding.conversationId!==record.conversationId||binding.assistantId!==owner.assistantId||binding.effectiveUserId!==envelope.context.effectiveUserId||metadata&&metadata.endpointId!==record.endpointId)return false;
  const finalState=uc.readScopeState(),finalEnvelope=uc.read(),finalContext=context();
  if(record!==dailyDraftBinding||authentication!==auth()||authentication.session!==owner.authenticatedSession||uc!==window.lifestreamUserContext||finalState?.phase!=='ready'||finalState.busy!==false||finalEnvelope!==envelope||draftNamespace(finalEnvelope)!==record.namespace||finalContext?.userContextOwner!==uc||finalContext.assistantId!==owner.assistantId||finalContext.profileId!==owner.profileId||finalContext.profileRevision!==owner.profileRevision||window.lifestreamShellScope!==projection||historyOwner!==owner.history)return false;
  return covered||!!metadata&&document.documentElement.dataset.audienceProtected!=='true'&&dailyOwnerSame({owner});
 };
 // A sealed existing hold can survive currency cover, but is never a current
 // input binding. Public event fields cannot create it or authorize restoration.
 const dailyDraftPending=record=>{
  if(!record||record!==dailyDraftBinding||!dailyView||!anchor.isConnected||anchor.ownerDocument!==document)return false;
  const owner=record.owner,uc=window.lifestreamUserContext,proof=readNativeUserContextDraftContinuity(uc),held=readNativeHistoryDraftHold(owner.history,owner.historyAnchor),authentication=auth(),projection=window.lifestreamShellScope,c=context();
  return !!held&&!!proof&&record.continuity===proof.identity&&held.identity===proof.identity&&held.controller===uc&&held.protectionEpoch===proof.protectionEpoch&&held.ownerKey===record.namespace&&proof.ownerKey===record.namespace&&held.generation===owner.generation&&held.conversationId===record.conversationId&&held.conversationRevision===record.conversationRevision&&held.assistantId===owner.assistantId&&held.endpointId===record.endpointId&&held.endpointRevision===record.endpointRevision&&held.sessionRevision===record.sessionRevision&&authentication===owner.authentication&&authentication.session===owner.authenticatedSession&&uc===owner.uc&&historyOwner===owner.history&&window.lifestreamShell===owner.shell&&Object.getOwnPropertyDescriptor(owner.shell,'history')?.value===owner.history&&readNativeShellChatAnchors(owner.shell)?.history===owner.historyAnchor&&projection===record.projection&&Object.getOwnPropertyDescriptor(projection,'readBindingMetadata')?.value===record.metadataMethod&&Object.entries(record.historyMethods).every(([name,method])=>Object.getOwnPropertyDescriptor(owner.history,name)?.value===method)&&(!c||c.userContextOwner===uc&&c.assistantId===owner.assistantId&&c.profileId===owner.profileId&&c.profileRevision===owner.profileRevision);
 };
 // Classic privacy listeners can cover History before this Room receives the
 // outer UC event. Latch only an already owned record; this grants no input.
 const latchDailyDraftContinuity=(record,proof)=>{
  if(!record||record!==dailyDraftBinding||!dailyView||!proof||proof.kind!=='transient'||!['suspended','recovering'].includes(proof.stage)||proof.ownerKey!==record.namespace||record.continuity&&record.continuity!==proof.identity||!anchor.isConnected||anchor.ownerDocument!==document)return false;
  const owner=record.owner,uc=window.lifestreamUserContext,authentication=auth(),shell=window.lifestreamShell,projection=window.lifestreamShellScope,c=context();
  if(authentication!==owner.authentication||authentication?.mode!=='local-password'||authentication.session!==owner.authenticatedSession||uc!==owner.uc||historyOwner!==owner.history||owner.history!==initialHistoryOwner||shell!==owner.shell||Object.getOwnPropertyDescriptor(shell,'history')?.value!==owner.history||readNativeShellChatAnchors(shell)?.history!==owner.historyAnchor||!owner.historyAnchor.isConnected||owner.historyAnchor.ownerDocument!==document||projection!==record.projection||Object.getOwnPropertyDescriptor(projection,'readBindingMetadata')?.value!==record.metadataMethod||Object.entries(record.historyMethods).some(([name,method])=>Object.getOwnPropertyDescriptor(owner.history,name)?.value!==method)||Object.getOwnPropertyDescriptor(owner.history,'snapshot')?.value!==initialHistorySnapshot||c&&(c.userContextOwner!==uc||c.assistantId!==owner.assistantId||c.profileId!==owner.profileId||c.profileRevision!==owner.profileRevision))return false;
  // All original method and anchor identities are checked before this read.
  if(owner.history.snapshot()?.generation!==owner.generation||record!==dailyDraftBinding||readNativeUserContextDraftContinuity(uc)!==proof||authentication!==auth()||authentication.session!==owner.authenticatedSession||uc!==window.lifestreamUserContext||shell!==window.lifestreamShell||projection!==window.lifestreamShellScope)return false;
  record.continuity=proof.identity;return true;
 };
 const restoreDailyDraft=()=>{
  const record=dailyDraftBinding,proof=readNativeUserContextDraftContinuity(window.lifestreamUserContext);if(record?.continuity&&proof?.identity===record.continuity&&(proof.stage!=='verified'||!historyInput(record.owner.history)))return;if(!dailyDraftCurrent(record)){if(!dailyDraftCurrent(record,true))dailyDraftBinding=null;return;}
  const draft=record.owner.history.readDraft();if(!dailyDraftCurrent(record))return;
  if(!$('message').value){$('message').value=draft.text;$('turns').scrollTop=draft.scroll;}rememberDailyDraft();
 };
 const draftDisplayContinuity=Symbol('same owned unsent draft during metadata cover');
 window.addEventListener('lifestream-shell-scope',()=>{if(dailyDraftBinding&&document.documentElement.dataset.audienceProtected!=='true')queueMicrotask(restoreDailyDraft);});
 const cancelDailyPreparation=()=>{dailyDeferredDraft=null;if(dailyTextPreparation){dailyTextPreparation.retired=true;dailyTextPreparation.cancelRepair?.();}const record=dailyPreparation&&dailyPreparationRecords.get(dailyPreparation);dailyPreparation=null;if(record){record.cancelled=true;record.cancelSetup?.();record.cancelRepair?.();output.cancelPrime(record.prime);if(epoch===record.roomEpoch)busy=false;}};
 const preserveDailyPrime=()=>{const record=dailyPreparation&&dailyPreparationRecords.get(dailyPreparation);return record&&!record.cancelled&&record.stage==='selecting'&&dailyOwnerSame(record)?record.prime:null;};
 // Retaining a submitted input during metadata repair is not permission to send.
 // Only this constructor's existing pending transaction may use scalar owner identity.
 const dailyPendingOwnerSame=record=>{
  if(record!==dailyTextPreparation&&record!==dailyDeferredDraft&&dailyPreparationRecords.get(dailyPreparation)!==record||record.retired||record.cancelled||document.hidden||(!focusCurrent())||!anchor.isConnected||anchor.ownerDocument!==document)return false;
  const owner=record.owner,authentication=auth(),uc=window.lifestreamUserContext,state=uc?.readScopeState(),envelope=uc?.read(),c=context(),shell=window.lifestreamShell;
  if(authentication!==owner.authentication||authentication.session!==owner.authenticatedSession||uc!==owner.uc||state?.phase!=='ready'||state.busy!==false||envelope!==owner.envelope||c?.assistantId!==owner.assistantId||c.profileId!==owner.profileId||c.profileRevision!==owner.profileRevision||c.userContextOwner!==uc||shell!==owner.shell||historyOwner!==owner.history||historyOwner!==initialHistoryOwner||Object.getOwnPropertyDescriptor(shell,'history')?.value!==owner.history)return false;
  const nodes=readNativeShellChatAnchors(shell),finalState=uc.readScopeState(),finalEnvelope=uc.read(),finalContext=context();
  return nodes?.history===owner.historyAnchor&&nodes.history.isConnected&&nodes.history.ownerDocument===document&&finalState?.phase==='ready'&&finalState.busy===false&&finalEnvelope===envelope&&authentication===auth()&&authentication.session===owner.authenticatedSession&&uc===window.lifestreamUserContext&&shell===window.lifestreamShell&&Object.getOwnPropertyDescriptor(shell,'history')?.value===owner.history&&historyOwner===owner.history&&finalContext?.assistantId===owner.assistantId&&finalContext.profileId===owner.profileId&&finalContext.profileRevision===owner.profileRevision&&finalContext.userContextOwner===uc;
 };
 const dailyPendingRepair=()=>{
  const record=dailyTextPreparation??dailyPreparationRecords.get(dailyPreparation)??dailyDeferredDraft;
  if(!record||!dailyPendingOwnerSame(record))return false;
  const input=historyInput(record.owner.history)?.input;
  return !!input&&input.generation===record.owner.generation&&input.assistantId===record.owner.assistantId&&input.effectiveUserId===record.owner.envelope.context.effectiveUserId&&(!record.expectedConversationId||input.conversationId===record.expectedConversationId)&&dailyPendingOwnerSame(record);
 };
 const waitDailySelectionRepair=(record,{conversationId=null,minimumRevision=1}={})=>new Promise((resolve,reject)=>{
  let done=false,timer;const events=['lifestream-shell-scope','lifestream-audience','lifestream-user-context','lifestream-auth','lifestream-effective-subject','lifestream-navigation','hashchange','blur','pagehide'];
  const finish=error=>{if(done)return;done=true;if(record.cancelRepair===cancelRepair)record.cancelRepair=null;clearTimeout(timer);for(const name of events)window.removeEventListener(name,check);document.removeEventListener('visibilitychange',check);error?reject(error):resolve();};
  const check=event=>{
   if(record.repairDeadline!==undefined&&Date.now()>=record.repairDeadline){finish(Error('The connection is still being checked. Try again when it returns.'));return;}
   if(event?.type==='lifestream-audience'&&event.detail?.privateAllowed!==true&&event.detail?.cause!=='temporaryUnavailable'&&!(event.detail?.cause==='temporaryRestored'&&event.detail?.sourcePrivateAllowed===true&&dailyPendingRepair())){record.retired=true;}
   if(!dailyPendingOwnerSame(record)){finish(Error('The conversation changed while connecting.'));return;}
   const selected=historyInput(record.owner.history)?.input;
   if(selected&&(selected.generation!==record.owner.generation||conversationId&&selected.conversationId!==conversationId)){record.retired=true;finish(Error('The selected conversation changed. This action was canceled.'));return;}
   const projection=window.lifestreamShellScope?.read(),metadata=window.lifestreamShellScope?.readBindingMetadata();
   if(metadata&&record.endpointBinding&&(metadata.endpointId!==record.endpointBinding.endpointId||metadata.endpointRevision!==record.endpointBinding.endpointRevision)){record.retired=true;finish(Error('The session endpoint changed. This action was canceled.'));return;}
   if(!dailyOwnerSame(record)||!projection||!metadata||metadata.sessionRevision<minimumRevision||projection.sessionRevision!==metadata.sessionRevision||projection.authenticatedSessionId!==record.owner.authenticatedSession.sessionId||metadata.principalId!==record.owner.authenticatedSession.principalId||metadata.effectiveUserId!==record.owner.envelope.context.effectiveUserId)return;
   if(!dailyPendingOwnerSame(record)||document.documentElement.dataset.audienceProtected==='true')return;
   finish();
  };
  const cancelRepair=()=>finish(Error('This action was canceled.'));record.cancelRepair=cancelRepair;for(const name of events)window.addEventListener(name,check);document.addEventListener('visibilitychange',check);record.repairDeadline??=Date.now()+6000;timer=setTimeout(()=>finish(Error('The connection is still being checked. Try again when it returns.')),Math.max(0,record.repairDeadline-Date.now()));check();
 });
 const ensureDailySelection=async record=>{
  const owner=record.owner;if(!dailyOwnerSame(record))throw Error('The current private conversation is unavailable.');
  const binding=owner.history.readBindingState(),metadata=window.lifestreamShellScope?.readBindingMetadata();if(binding.busy||binding.pending||!metadata)throw Error('Wait for the current conversation change.');
  record.endpointBinding={endpointId:metadata.endpointId,endpointRevision:metadata.endpointRevision};let minimumRevision=metadata.sessionRevision;
  if(!owner.history.readSelection()){
   await owner.history.refresh();await waitDailySelectionRepair(record,{minimumRevision});
   if(!owner.history.readSelection()){await owner.history.create('New chat');minimumRevision++;}
  }
  const selectedInput=historyInput(owner.history)?.input;record.expectedConversationId=selectedInput?.conversationId??null;
  if(!selectedInput||selectedInput.generation!==owner.generation)throw Error('Conversation selection is not confirmed. Reconcile it before retrying.');
  record.minimumSessionRevision=minimumRevision;for(;;){await waitDailySelectionRepair(record,{conversationId:selectedInput.conversationId,minimumRevision});
  const selected=owner.history.readSelection(),finalBinding=owner.history.readBindingState();
  if(!dailyOwnerSame(record)&&dailyPendingOwnerSame(record))continue;
  if(!dailyOwnerSame(record)||!selected||selected.assistantId!==owner.assistantId||selected.effectiveUserId!==owner.envelope.context.effectiveUserId||finalBinding.busy||finalBinding.pending||finalBinding.conversationId!==selectedInput.conversationId)throw Error('Conversation selection is not confirmed. Reconcile it before retrying.');
  return selected;}
 };
 // First send can briefly disable the composer while History creates
 // the chat. Only undo that specific blur, and only if the user stayed
 // here. Never move focus when a reply arrives later.
 let keyboardSubmit=false;
 const watchComposerFocus=()=>{
  const input=$('message');
  if(document.activeElement!==input||!document.hasFocus())return null;
  const watch=new AbortController(),{signal}=watch;
  const cancel=()=>watch.abort();
  let disabledBlur=false;
  input.addEventListener('blur',()=>{if(input.disabled)disabledBlur=true;else cancel();},{signal});
  for(const type of ['pointerdown','keydown','focusin'])window.addEventListener(type,cancel,{capture:true,signal});
  window.addEventListener('blur',cancel,{signal});
  document.addEventListener('visibilitychange',cancel,{signal});
  return {cancel,restore(){
   if(!signal.aborted&&disabledBlur&&document.activeElement===document.body&&document.hasFocus()&&
     !document.hidden&&input===$('message')&&input.isConnected&&!input.disabled)input.focus({preventScroll:true});
  }};
 };
 // The repair budget includes the original History reads/selection mutation,
 // not only the later projection wait. Retiring this local preparation cannot
 // cancel an admitted History operation; it only prevents a late message send.
 const prepareDailyTextSelection=async record=>{
  let timer;
  try{await Promise.race([ensureDailySelection(record),new Promise((_,reject)=>{timer=setTimeout(()=>{record.retired=true;reject(Error('The connection is still being checked. Your message was not sent.'));record.cancelRepair?.();},Math.max(0,record.repairDeadline-Date.now()));})]);}
  finally{clearTimeout(timer);}
 };
 // Cover the awaited metadata/History work as well as projection repair. This
 // retires only local preparation; an admitted technical change is not undone.
 // Connection and microphone permission retain their original separate owners.
 const prepareDailyVoiceSelection=(record,prepare)=>new Promise((resolve,reject)=>{
  let done=false,timer;const events=['lifestream-shell-scope','lifestream-audience','lifestream-user-context','lifestream-auth','lifestream-assistant','lifestream-relationship','lifestream-effective-subject','lifestream-session-context','lifestream-navigation','hashchange','blur','pagehide'];
  const finish=(error,value)=>{
   if(done)return;done=true;clearTimeout(timer);for(const name of events)window.removeEventListener(name,check);document.removeEventListener('visibilitychange',check);if(record.cancelSetup===cancelSetup)record.cancelSetup=null;
   if(error){record.cancelled=true;record.cancelRepair?.();output.cancelPrime(record.prime);reject(error);}else resolve(value);
  };
  const timedOut=()=>finish(Error('Voice setup timed out. No microphone was started. Choose Voice to try again.'));
  const check=()=>{
   if(done)return;
   if(Date.now()>=record.repairDeadline){timedOut();return;}
   const metadata=window.lifestreamShellScope?.readBindingMetadata();
   if(record.cancelled||epoch!==record.roomEpoch||!dailyPendingOwnerSame(record)||metadata&&record.preparationEndpoint&&(metadata.endpointId!==record.preparationEndpoint.endpointId||metadata.endpointRevision!==record.preparationEndpoint.endpointRevision))finish(Error('Voice setup changed. Choose Voice again when this conversation is ready.'));
  };
  const cancelSetup=()=>finish(Error('Voice setup was canceled.'));record.cancelSetup=cancelSetup;
  for(const name of events)window.addEventListener(name,check);document.addEventListener('visibilitychange',check);timer=setTimeout(timedOut,Math.max(0,record.repairDeadline-Date.now()));check();
  void Promise.resolve().then(()=>{if(!done)return prepare(()=>{check();if(done)throw Error('Voice setup is no longer current.');});}).then(value=>{check();if(!done)finish(null,value);},error=>finish(error));
 });
 const dailyEndpoint=value=>value?.endpoint&&({endpointId:value.endpoint.endpointId,configurationRevision:value.endpoint.configurationRevision,endpointClass:value.endpoint.endpointClass,ownership:value.endpoint.ownership,privacyClass:value.endpoint.privacyClass,health:value.endpoint.health});
 const prepareDailyAudio=async(record,value)=>{
  const endpoint=dailyEndpoint(value);if(!dailyOwnerSame(record)||record.cancelled||!endpoint||endpoint.endpointClass!=='desktopCompanion'||endpoint.ownership!=='personal'||endpoint.privacyClass!=='personal'||endpoint.health!=='healthy'||value.ended||value.runtimeSelfContext?.audienceScope!=='authenticatedSession')throw Error('The current private audio session is unavailable.');
  let bindingKey;try{bindingKey=window.localStorage.getItem('lifestream.endpoint-key.v1');}catch{throw Error('The current device binding is unavailable.');}
  if(typeof bindingKey!=='string'||!nativeMediaUuid(bindingKey))throw Error('The current device binding is unavailable.');
  const owner=record.owner,originalContext=owner.envelope.context,namespace=JSON.stringify([originalContext.actorId,originalContext.authenticatedSessionId,originalContext.effectiveUserId,originalContext.installationId,originalContext.generation,originalContext.authorityRevision,owner.envelope.contextRef]);
  const next=await api('/api/runtime/v1/session-context',{method:'POST',body:JSON.stringify({expectedRevision:value.revision,bindingKey,mode:'audio',audienceScope:'authenticatedSession',endpointClass:endpoint.endpointClass})});
  const changed=dailyEndpoint(next);
  // A committed technical change may already have retired private preparation.
  // Notify only this same authenticated metadata owner; its original GET/accept
  // refreshes Session scope without restoring private intent or permitting voice.
  const authentication=auth(),uc=window.lifestreamUserContext,currentEnvelope=uc?.read(),state=uc?.readScopeState(),ctx=currentEnvelope?.context;
  if(changed&&changed.endpointId===endpoint.endpointId&&changed.endpointClass===endpoint.endpointClass&&changed.ownership===endpoint.ownership&&changed.privacyClass===endpoint.privacyClass&&changed.health==='healthy'&&changed.configurationRevision>endpoint.configurationRevision&&Number.isSafeInteger(next.revision)&&next.revision>value.revision&&!next.ended&&next.endpoint.inputModalities.includes('audio')&&authentication===owner.authentication&&window.lifestreamAuth===owner.authentication&&authentication.session===owner.authenticatedSession&&uc===owner.uc&&window.lifestreamUserContext===owner.uc&&currentEnvelope===owner.envelope&&state?.phase==='ready'&&state.busy===false&&ctx?.actorId===owner.authenticatedSession.principalId&&ctx.authenticatedSessionId===owner.authenticatedSession.sessionId&&JSON.stringify([ctx.actorId,ctx.authenticatedSessionId,ctx.effectiveUserId,ctx.installationId,ctx.generation,ctx.authorityRevision,currentEnvelope.contextRef])===namespace){
   if(!record.cancelled&&dailyPendingOwnerSame(record))audioNotice={
    sessionId:originalContext.authenticatedSessionId,namespace:draftNamespace(owner.envelope),
    assistantId:owner.assistantId,endpointId:changed.endpointId,revision:changed.configurationRevision,until:record.repairDeadline+24000};
   window.dispatchEvent(new CustomEvent('lifestream-session-context'));
  }
  if(!dailyPendingOwnerSame(record)||record.cancelled||!changed||changed.endpointId!==endpoint.endpointId||changed.endpointClass!==endpoint.endpointClass||changed.ownership!==endpoint.ownership||changed.privacyClass!==endpoint.privacyClass||changed.health!=='healthy'||changed.configurationRevision<=endpoint.configurationRevision||!Number.isSafeInteger(next.revision)||next.revision<=value.revision||next.ended||!next.endpoint.inputModalities.includes('audio'))throw Error('Audio setup changed. Check this session before continuing.');
  // This was an explicit technical change, not an Unlock or microphone grant.
  throw Error('Audio is configured. Choose Voice when this session is ready.');
 };
 const startDailyMicrophone=async()=>{
  if(document.hidden||!focusCurrent()||capture.active||busy||dailyPreparation||dailySavingSetting)return;
  const owner=dailyOwner();if(!owner)throw Error('The current private conversation is unavailable.');
  audioNotice=null;
  busy=true;const transaction=Object.freeze({}),record={owner,roomEpoch:epoch,prime:output.primeForSelection(),stage:'reading',cancelled:false,endpoint:null,preparationEndpoint:window.lifestreamShellScope?.readBindingMetadata(),repairDeadline:Date.now()+6000};dailyPreparationRecords.set(transaction,record);dailyPreparation=transaction;status('Connecting voice…');renderBusy();
  try{
   const {value,s,ticket}=await prepareDailyVoiceSelection(record,async checkPreparation=>{
   let value=await api('/api/runtime/v1/session-context');checkPreparation();if(!dailyOwnerSame(record)||record.cancelled)throw Error('Conversation changed during voice setup.');record.endpoint=dailyEndpoint(value);
   if(!record.endpoint||value.ended||value.runtimeSelfContext?.audienceScope!=='authenticatedSession')throw Error('The current private audio session is unavailable.');
   // Technical audio-mode changes retain their original privacy retirement.
   // They never create an Unlock declaration on behalf of this gesture.
   if(!value.endpoint.inputModalities.includes('audio'))await prepareDailyAudio(record,value);
   record.stage='selecting';await ensureDailySelection(record);checkPreparation();
   value=await api('/api/runtime/v1/session-context');checkPreparation();let s,ticket;
   // A read-only response can arrive during another metadata cover. Keep only
   // this pending selection until the same actual private owner is current.
   for(;;){
    await waitDailySelectionRepair(record,{conversationId:record.expectedConversationId,minimumRevision:record.minimumSessionRevision});checkPreparation();
    if(!dailyOwnerSame(record)&&dailyPendingOwnerSame(record))continue;
    const endpoint=dailyEndpoint(value),selected=historyOwner.readSelection(),binding=historyOwner.readBindingState(),metadata=window.lifestreamShellScope?.readBindingMetadata();
    if(!dailyOwnerSame(record)||record.cancelled||!endpoint||Object.keys(record.endpoint).some(k=>endpoint[k]!==record.endpoint[k])||!metadata||metadata.sessionRevision!==value.revision||metadata.endpointId!==endpoint.endpointId||metadata.endpointRevision!==endpoint.configurationRevision||!selected||binding.busy||binding.pending||value.conversationId!==selected.conversationId||value.conversation?.assistantId&&value.conversation.assistantId!==owner.assistantId||value.ended||value.runtimeSelfContext?.audienceScope!=='authenticatedSession')throw Error('Voice selection or endpoint changed before connection.');
    s=scope();ticket=epoch;if(!s||!same(s,ticket)||!dailyOwnerSame(record))throw Error('Voice selection or endpoint changed before connection.');break;
   }
   return {value,s,ticket};
   });
   if(record.cancelled||!dailyOwnerSame(record)||!same(s,ticket))throw Error('Conversation changed during voice setup.');
   record.stage='connecting';busy=true;renderBusy();session=value;voiceScope=s;voiceEpoch=ticket;voiceDisplayOwner=owner;
   await output.connect(record.prime);if(!same(s,ticket)||!dailyOwnerSame(record))throw Error('Conversation changed during voice connection.');
   await capture.start({...(historyOwner?.readDeliveryScope?.()?{deliveryPin}:{}),sessionId:s.sessionId,expectedSessionRevision:value.revision,endpointId:value.endpoint.endpointId,assistantId:s.assistantId,...(s.relationshipId?{relationshipId:s.relationshipId}:{})});
   if(!same(s,ticket)||!dailyOwnerSame(record))throw Error('Conversation changed during microphone setup.');refreshAcknowledgments();capture.frames.configure(50);backgroundVoiceOwner=captureBackgroundVoice(value,s,ticket);watchBackgroundVoice();status('Voice is on. Stop ends the microphone and replies; Lock protects your session.');
  }catch(error){if(dailyPreparation===transaction){capture.stop();output.close();if(epoch===record.roomEpoch)status(error.message,true);}throw error;}finally{if(dailyPreparation===transaction){dailyPreparation=null;if(epoch===record.roomEpoch)busy=false;}output.cancelPrime(record.prime);renderBusy();}
 };
 /*END_NATIVE_DAILY_INTERACTION12*/
 // In-flight text owns the original admitted input binding, independently of
 // History's borrowed display selection. Missing display currency pauses paint;
 // it neither changes the selected conversation nor admits another request.
 const dailyTextResponseProof=record=>{
  if(!record||epoch!==record.ticket||request!==record.controller||record.controller.signal.aborted||!anchor.isConnected||anchor.ownerDocument!==document)return null;
  const owner=record.owner,authentication=auth(),uc=window.lifestreamUserContext,state=uc?.readScopeState(),envelope=uc?.read(),c=context(),shell=window.lifestreamShell,projection=window.lifestreamShellScope;
  if(authentication!==owner.authentication||authentication.session!==owner.authenticatedSession||uc!==owner.uc||state?.phase!=='ready'||state.busy!==false||envelope!==owner.envelope||c?.userContextOwner!==uc||c.assistantId!==owner.assistantId||c.profileId!==owner.profileId||c.profileRevision!==owner.profileRevision||(c.relationship?.relationshipId??null)!==record.scope.relationshipId||shell!==owner.shell||historyOwner!==owner.history||historyOwner!==initialHistoryOwner||Object.getOwnPropertyDescriptor(shell,'history')?.value!==owner.history||projection!==record.projection||Object.getOwnPropertyDescriptor(projection,'readBindingMetadata')?.value!==record.metadataMethod)return null;
  const binding=historyInput(owner.history),input=binding?.input,metadata=projection.readBindingMetadata();
  if(!input||binding.anchor!==owner.historyAnchor||input.generation!==owner.generation||input.conversationId!==record.scope.conversationId||input.assistantId!==record.scope.assistantId||input.effectiveUserId!==record.scope.effectiveUserId||authentication.session.sessionId!==record.scope.sessionId||authentication.session.principalId!==record.scope.principalId||envelope.context.generation!==record.scope.contextGeneration)return null;
  if(metadata&&(metadata.endpointId!==record.endpointBinding.endpointId||metadata.endpointRevision!==record.endpointBinding.endpointRevision||metadata.principalId!==record.scope.principalId||metadata.effectiveUserId!==record.scope.effectiveUserId))return null;
  if(epoch!==record.ticket||request!==record.controller||record.controller.signal.aborted||auth()!==authentication||authentication.session!==owner.authenticatedSession||window.lifestreamUserContext!==uc||uc.read()!==envelope||uc.readScopeState().phase!=='ready'||window.lifestreamShell!==shell||window.lifestreamShellScope!==projection||context()?.profileRevision!==owner.profileRevision)return null;
  return {ready:!!metadata&&dailyOwnerSame(record)};
 };
 const dailyTextResponseReady=record=>{
  const proof=dailyTextResponseProof(record);if(proof)return proof.ready;
  record?.controller.abort();throw Error('Conversation scope changed.');
 };
 const waitDailyTextResponse=record=>new Promise((resolve,reject)=>{
  let done=false,unwatch=()=>{};
  const events=['lifestream-shell-scope','lifestream-audience','lifestream-user-context','lifestream-auth','lifestream-assistant','lifestream-relationship','lifestream-effective-subject','lifestream-session-context','lifestream-navigation','hashchange','focus','pagehide'];
  const finish=error=>{if(done)return;done=true;for(const name of events)window.removeEventListener(name,check);document.removeEventListener('visibilitychange',check);record.controller.signal.removeEventListener('abort',check);unwatch();error?reject(error):resolve();};
  const check=()=>{const proof=dailyTextResponseProof(record);if(!proof){finish(Error('Conversation scope changed.'));record.controller.abort();}else if(proof.ready)finish();};
  for(const name of events)window.addEventListener(name,check);document.addEventListener('visibilitychange',check);record.controller.signal.addEventListener('abort',check,{once:true});
  const release=watchNativeHistoryInputBinding(record.owner.history,record.owner.historyAnchor,check);unwatch=release;if(done)release();else check();
 });

 /*END_BACKGROUND_VOICE11*/
 const run=fn=>async event=>{event?.preventDefault();const ticket=epoch;try{await fn();}catch(error){if(ticket===epoch)status(error.message,true);}};
 const mark=(entry,text)=>{
  const state=entry.node.querySelector('.room-turn-state');
  state.textContent=text;
  state.hidden=dailyView&&text==='Reply complete';
 };
 // Group the displayed local sequence; a retired canonical counterpart stays
 // hidden and must not separate its still-visible neighbours.
 const regroupDailyTurns=()=>{
  if(!dailyView)return;
  let previous=null;
  for(const turn of history){
   if(turn.node.hidden||turn.node.parentNode!==$('turns')||!turn.node.isConnected)continue;
   const label=turn.node.querySelector('strong'),time=turn.node.querySelector('time'),grouped=!!previous&&previous.role===turn.role&&previous.node.querySelector('strong').textContent===label.textContent;
   label.hidden=grouped;turn.node.classList.toggle('speaker-grouped',grouped);if(time)time.hidden=false;
   if(grouped&&previous.node.querySelector('time'))previous.node.querySelector('time').hidden=true;
   previous=turn;
  }
 };
 const addTurn=(role,text,metadata={})=>{
  anchor.querySelector('[data-room-empty]')?.remove();const node=document.createElement('li');node.className=`room-turn ${role}`;node.innerHTML='<header><strong></strong><span class="room-turn-state"></span></header><div class="room-turn-text"></div>';const attribution=window.lifestreamUserContext?.read();node.querySelector('strong').textContent=role==='user'?(metadata.modality==='voice'?'Voice speaker (unverified)':attribution?.impersonating?`Sent by administrator ${attribution.actor.username} for ${attribution.effectiveUser.username}`:'You'):'Assistant';renderMessageContent(node.querySelector('.room-turn-text'),text,{markdown:role==='assistant'});
  if(dailyView){
   const bubble=document.createElement('div');bubble.className='room-message-bubble';
   const header=node.querySelector('header'),state=header.querySelector('.room-turn-state');
   bubble.append(header.querySelector('strong'),node.querySelector('.room-turn-text'));
   const time=document.createElement('time'),now=new Date();
   time.className='room-turn-time';time.setAttribute('datetime',now.toISOString());
   time.setAttribute('aria-label',now.toISOString());
   time.textContent=now.toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
   node.append(bubble,state,time);header.remove();
  }
  const entry={role,text,node,...metadata};history.push(entry);$('turns').hidden=false;$('turns').append(node);while(history.length>100){const old=history.shift();old.node.remove();if(old.interactionId)deliveries.delete(old.interactionId);}regroupDailyTurns();return entry;
 };
 // Display provenance is captured by the original explicit Voice preparation.
 // It grants no capture/output authority and remains private-owner checked.
 const voiceMetadata=trace=>({modality:'voice',interactionId:trace,...(dailyView&&voiceScope&&voiceDisplayOwner?{conversationId:voiceScope.conversationId,epoch:voiceEpoch,voiceOwner:voiceDisplayOwner}:{})});
 const annotate=entry=>{
  entry.node.dataset.opportunityId=entry.opportunityId;entry.node.dataset.interactionId=entry.interactionId;
  const detail=document.createElement('details');detail.innerHTML=`<summary>Simulated opening · references</summary><dl class="record-fields"><dt>Opportunity</dt><dd class="record-id">${escape(entry.opportunityId)}</dd><dt>Conversation</dt><dd class="record-id">${escape(entry.conversationId)}</dd><dt>Interaction</dt><dd class="record-id">${escape(entry.interactionId)}</dd></dl>`;entry.node.append(detail);
  const dismiss=document.createElement('button');dismiss.type='button';dismiss.className='quiet';dismiss.textContent='Dismiss this opening';dismiss.onclick=run(async()=>{await call({operation:'dismiss',idempotencyKey:crypto.randomUUID(),sessionId:entry.scope.sessionId,opportunityId:entry.opportunityId},entry.scope);if(!same(entry.scope,entry.epoch))return;mark(entry,'Dismissed');if(output.turn?.trace===entry.interactionId)output.stop('Opening dismissed.');const inspected=await call({operation:'inspect'},entry.scope);if(same(entry.scope,entry.epoch))renderRecords(inspected);});entry.node.append(dismiss);
 };
 let speechInput=null;
 const output=new ConversationOutput({socketUrl:()=>{const envelope=window.lifestreamUserContext?.read();if(window.lifestreamUserContext&&!envelope)throw Error('Check the current user context before enabling speech.');const url=new URL('/api/runtime/v1/audio',location.href);url.protocol=location.protocol==='https:'?'wss:':'ws:';if(envelope)url.searchParams.set('userContextRef',envelope.contextRef);if(dailyView&&voiceDebug)url.searchParams.set('voiceDebug','1');return url.href;},onState:state,onReplyAudio:detail=>{if(!voiceScopeCurrent()||!capture?.traces.has(detail.trace))throw new Error('Voice scope changed.');const entry=voiceTurns.get(detail.trace);if(entry&&!entry.stopped){entry.voiceAudioScheduled=true;if(!entry.savedCanonicalHandoff)mark(entry,'Voice audio scheduled locally');}status('Voice audio scheduled locally. Speak to interrupt, or use Stop.');window.dispatchEvent(new CustomEvent('lifestream-response-playback',{detail}));},onClosed:()=>{urgent?.audioClosed();capture?.stop(false);renderBusy();},onError:error=>{capture?.stop();status(error.message,true);renderBusy();},
 onMessage:message=>{
  if(message.type==='voiceDebug'){
   const trace=message.interactionTraceId,turn=output.turn;
   if(dailyView&&speechInput&&turn?.reply&&turn.trace===trace&&!turn.stopped&&!turn.terminal&&
      capture?.traces.has(trace)&&voiceScopeCurrent()&&voiceDisplayOwner&&dailyOwnerSame({owner:voiceDisplayOwner}))
    speechInput(message.segmentId,message.input);
   return true;
  }
  if(message.type==='turnStarted'){if(!voiceScopeCurrent())throw new Error('Voice scope changed.');if(!dailyView)$('timing').textContent='No pending timing adjustment.';capture.receive(message);output.beginReply(message.interactionTraceId);speechInput=voiceDebug?.begin('Voice reply');renderBusy();return true;}
  if(message.type==='groundedCitation'){
   const trace=message.interactionTraceId,entry=voiceTurns.get(trace);
   if(!voiceScopeCurrent()||!capture?.traces.has(trace)||output.turn?.trace!==trace||output.turn.stopped||output.turn.terminal||!entry?.text||entry.stopped||entry.savedCanonicalHandoff||!entry.node.isConnected||document.documentElement.dataset.audienceProtected==='true')return true;
   const fields=['clauseId','sourceId','sourceRevision','locator','title','url'];if(fields.some(key=>typeof message[key]!=='string'||!message[key].trim()||message[key].length>(key==='url'?2048:512)))return true;
   let url;try{url=new URL(message.url);if(url.protocol!=='https:'||url.username||url.password)return true;}catch{return true;}
   entry.citationKeys??=new Set();const key=JSON.stringify(fields.map(field=>message[field]));if(entry.citationKeys.has(key)||entry.citationKeys.size>=64)return true;entry.citationKeys.add(key);
   let list=entry.node.querySelector('[data-grounded-citations]');if(!list){list=document.createElement('ul');list.dataset.groundedCitations='';list.setAttribute('aria-label','Sources for this answer');entry.node.append(list);}
   const row=document.createElement('li'),link=document.createElement('a');link.href=url.href;link.textContent=message.title;link.target='_blank';link.rel='noopener noreferrer';row.append(link,document.createTextNode(' ? '+message.locator));list.append(row);return true;
  }
  if(message.type==='listSurface'){if(voiceScopeCurrent()){const entry=voiceTurns.get(message.interactionTraceId);if(entry)renderList(message.messages,entry,voiceScope,voiceEpoch);}return true;}
  if(message.type==='transcript'){if(!capture?.traces.has(message.interactionTraceId)||!voiceScopeCurrent()||typeof message.text!=='string'||message.text.length>16000)throw new Error('Unexpected voice transcript.');const trace=message.interactionTraceId,prior=transcriptTurns.get(trace),update=transcriptRevision(prior,message);
   if(!update)return true;
   const entry=prior?.entry??addTurn('user',message.text,{...voiceMetadata(trace),completed:false});
   if(prior){entry.text=message.text;renderMessageContent(entry.node.querySelector('.room-turn-text'),entry.text,{markdown:false});}
   entry.completed=update.committed;
   transcriptTurns.set(trace,{...update,entry});if(transcriptTurns.size>64)transcriptTurns.delete(transcriptTurns.keys().next().value);
   mark(entry,update.committed?'Recognized voice · speaker unverified':'Recognizing speech…');
   if(update.committed&&message.reviewListRequest===true&&!$('message').value)$('message').value=message.text;publishDailyLocalTurnDisplay();return true;}
  if(message.event?.payload.type==='terminal'){
   const pending=transcriptTurns.get(message.event.interactionTraceId);
   if(pending&&!pending.committed){
    pending.entry.node.remove();history=history.filter(item=>item!==pending.entry);
    transcriptTurns.delete(message.event.interactionTraceId);
   }
   if(message.event.payload.state==='completed'&&capture?.traces.has(message.event.interactionTraceId)&&voiceScopeCurrent())for(const entry of history)if(entry.modality==='voice'&&entry.interactionId===message.event.interactionTraceId)entry.completed=true;capture?.receive(message);publishDailyLocalTurnDisplay();renderBusy();}
  return false;
 },onReplyText:(trace,text)=>{if(!voiceScopeCurrent())throw new Error('Voice scope changed.');let entry=voiceTurns.get(trace);if(!entry){entry=addTurn('assistant','',voiceMetadata(trace));voiceTurns.set(trace,entry);if(voiceTurns.size>64)voiceTurns.delete(voiceTurns.keys().next().value);}if(entry.savedCanonicalHandoff)return;entry.text=text;renderMessageContent(entry.node.querySelector('.room-turn-text'),text);mark(entry,entry.voiceAudioScheduled?'Voice audio scheduled locally':'Voice response · playback pending');publishDailyLocalTurnDisplay();},onReplyComplete:trace=>{const entry=voiceTurns.get(trace);if(entry)mark(entry,'Voice playback finished locally');state('Openings off');if(capture?.active)capture.onState('Microphone on · speak to reply or interrupt');window.dispatchEvent(new CustomEvent('lifestream-conversation-written',{detail:{modality:'voice'}}));status('Voice reply completed. Openings remain off until you enable them.');renderBusy();},onStopped:(trace,reason)=>{if(urgent?.stopped(trace)){state('Speech stopped');return;}const entry=deliveries.get(trace)||voiceTurns.get(trace);if(entry){entry.stopped=true;mark(entry,reason);}if(trace){state('Speech stopped');if(capture?.active)status(reason);}},onComplete:trace=>{
  if(urgent?.completed(trace)){state('Urgent playback finished');return;}const entry=deliveries.get(trace);if(!entry)return;
  void Promise.resolve().then(async()=>{await entry.acceptance;if(entry.stopped||!same(entry.scope,entry.epoch))return;await acknowledge(entry,'playbackCompleted');mark(entry,'Playback finished · receipt confirmed');state('Speech ready');}).catch(error=>{mark(entry,'Playback finished locally · receipt unconfirmed');if(same(entry.scope,entry.epoch))status(error.message,true);});
 }});
 // Optional catalog polling must not sign out a still-authorized conversation
 // when administration expires. Cache failure skips the cue; it renews no grants.
 const ackCache=new AcknowledgmentCache({audio:()=>output.audio,current:()=>output.connected&&!!auth().session&&location.hash==='#conversation'&&!document.hidden&&document.documentElement.dataset.audienceProtected!=='true'&&voiceScopeCurrent(),mode:()=>({requiresSync:dailyView||!$('ack-audio-only').checked,accepts:track=>presentation.acceptsSpeech(track)}),manifest:signal=>api(`/api/runtime/v1/assistants/${scope().assistantId}/acknowledgments`,{signal}),artifact:(kind,id,signal)=>api(`/api/runtime/v1/assistants/${scope().assistantId}/acknowledgments/${kind}/${id}`,{responseType:'arrayBuffer',signal}),onMeasure:detail=>{window.dispatchEvent(new CustomEvent('lifestream-acknowledgment-playback',{detail}));}});
 output.acknowledgments=ackCache;
 const refreshAcknowledgments=()=>{void ackCache.refresh().then(()=>{if(dailyView)return;if(ackCache.snapshot)$('ack-status').textContent=`${ackCache.entries.size}/5 cached audio cues. ${$('ack-audio-only').checked?'Audio-only fallback allowed for this session.':'Cues play only when their mouth timing matches the selected appearance.'} Actual reply latency is measured separately.`;else $('ack-status').textContent='Acknowledgments unavailable; ordinary replies continue.';});};
 if(!dailyView)$('ack-audio-only').onchange=()=>{ackCache.stop();refreshAcknowledgments();};
 window.addEventListener('lifestream-acknowledgments',()=>{ackCache.clear();refreshAcknowledgments();});
 document.addEventListener('visibilitychange',()=>{if(document.hidden)ackCache.clear();else if(output.connected)refreshAcknowledgments();});
 window.addEventListener('hashchange',()=>{if(location.hash!=='#conversation')ackCache.clear();});
 const ackTimer=setInterval(()=>{if(output.connected&&capture?.active&&!capture.pending&&!capture.speaking&&!output.turn)refreshAcknowledgments();},30000);window.addEventListener('pagehide',()=>{clearInterval(ackTimer);ackCache.clear();});
 capture=new ConversationCapture({output,current:voiceScopeCurrent,onBegin:()=>{request?.abort();busy=false;void suspend().catch(error=>status(error.message,true));renderBusy();},onState:text=>{if(!capture?.active){backgroundVoiceOwner=null;backgroundVoiceRelease?.();backgroundVoiceRelease=null;}presentation.state(capture?.speaking?'listening':capture?.pending?'preparing':'idle');$('mic-status').textContent=text;if(dailyView)$('mic-status').hidden=text==='Microphone off';renderBusy();},onError:error=>{if(voiceScope&&voiceScopeCurrent())status(error.message,true);renderBusy();}});
 if(!dailyView)$('sensitivity').oninput=()=>capture.frames?.configure($('sensitivity').value);
 if(!dailyView)$('mic-stop').onclick=()=>{epoch++;busy=false;request?.abort();capture.stop();void suspend().catch(()=>{});status('Microphone stopped. Speech output must be enabled again.');renderBusy();};
 const assertConversationBinding=(value,s)=>{if(value.conversationId!==s.conversationId||value.conversation?.assistantId&&value.conversation.assistantId!==s.assistantId){saveDraft();status('The server selected a different conversation. Microphone and opening output remain off; refreshing the saved conversation binding.',true);window.dispatchEvent(new CustomEvent('lifestream-session-context'));throw Error('Conversation selection changed before input or output setup.');}};
 const startMicrophone=run(async()=>{if(dailyView)return startDailyMicrophone();if(document.hidden||!focusCurrent()||capture.active||busy)return;backgroundVoiceOwner=null;const s=scope(),ticket=epoch;if(!s.conversationId)throw Error('Select or create a saved conversation first.');busy=true;renderBusy();try{
  const connection=output.connected?Promise.resolve():output.connect();void connection.catch(()=>{});await suspend();await connection;if(!same(s,ticket))return;
  let value=await api('/api/runtime/v1/session-context');if(!same(s,ticket))return;assertConversationBinding(value,s);if(!value.endpoint)throw new Error('Choose voice in your chat settings first.');if(!value.endpoint.inputModalities.includes('audio'))value=await api('/api/runtime/v1/session-context',{method:'POST',body:JSON.stringify({expectedRevision:value.revision,mode:'audio',audienceScope:value.endpoint.privacyClass==='personal'?'authenticatedSession':'unknown'})});
  if(!same(s,ticket))return;assertConversationBinding(value,s);session=value;voiceScope=s;voiceEpoch=ticket;await capture.start({sessionId:s.sessionId,expectedSessionRevision:value.revision,endpointId:value.endpoint.endpointId,assistantId:s.assistantId,...(s.relationshipId?{relationshipId:s.relationshipId}:{})});if(!same(s,ticket))return;refreshAcknowledgments();capture.frames.configure(dailyView?50:$('sensitivity').value);backgroundVoiceOwner=captureBackgroundVoice(value,s,ticket);watchBackgroundVoice();status(backgroundVoiceOwner?'Microphone is on. This personal desktop voice conversation continues in the background until Stop or Lock.':'Microphone is on. Speak naturally to reply; openings remain separately controlled.');
 }catch(error){if(same(s,ticket))capture.stop();throw error;}finally{if(epoch===ticket){busy=false;renderBusy();}}});
 $('mic-start').onclick=event=>{if(event?.isTrusted===true)return startMicrophone(event);};
 const acknowledge=async(entry,kind)=>{if(!same(entry.scope,entry.epoch))throw new Error('Conversation scope changed.');const result=await call({operation:'acknowledge',sessionId:entry.scope.sessionId,opportunityId:entry.opportunityId,receiptId:entry.receiptId,kind},entry.scope);if(same(entry.scope,entry.epoch))renderRecords(result);};
 const suspend=async({close=false}={})=>{
  let s;try{s=scope();}catch{}const mode=readyMode;readyMode=null;output.stop();if(close)output.close();state('Openings off');
  if(mode&&s)try{await call({operation:'outputReadiness',sessionId:s.sessionId,modality:mode,ready:false},s);}catch(error){if(error?.status!==403||error.code!=='administration_freshness_required')throw error;}
 };
 const selectCase=()=>{const selected=catalog.find(item=>item.id===$('case').value);$('source').value=selected?.id??'';$('kind').value=selected?.kind??'availableCheckIn';$('topic').value=selected?.topicRef??'';$('case-status').textContent=selected?`${selected.summary}. Enable ${selected.modality==='speech'?'speech':'text'} output here, then run this case.`:'Choose a case to inspect its source details.';renderBusy();return selected;};
 const renderSources=body=>{const old=$('case').value;catalogEnabled=body.explanations.some(e=>e.code==='synthetic_catalog_enabled');catalog=body.explanations.flatMap(e=>{const match=e.code.match(/^synthetic_occurrence_(arrivalReturn|availableCheckIn|groundedFollowUp)_(text|speech)$/);return match&&e.sourceRefs.length?[{id:e.sourceRefs[0],kind:match[1],modality:match[2],topicRef:e.sourceRefs[1]??null,summary:e.summary}]:[];});$('catalog').hidden=!catalogEnabled;$('source-details').open=!catalogEnabled;$('source').readOnly=catalogEnabled;$('topic').readOnly=catalogEnabled;$('kind').disabled=catalogEnabled;
  if(catalogEnabled){$('case').innerHTML='<option value="">Choose a case…</option>'+catalog.map(item=>`<option value="${escape(item.id)}">${escape(item.summary)}</option>`).join('');$('case').disabled=!catalog.length;if(catalog.some(item=>item.id===old))$('case').value=old;selectCase();if(!catalog.length)$('case-status').textContent=body.explanations.find(e=>['synthetic_catalog_empty','synthetic_catalog_unavailable'].includes(e.code))?.summary??'No prepared cases are available. Refresh after the host prepares one.';}
  renderBusy();
 };
 const clear=(resetPresentation=true,draftContinuity)=>{if(dailyView&&$('status').textContent===audioHint)status('');recovery?.clear();explicitRetry=null;transcriptTurns.clear();speechInput=null;voiceDebug?.clear();if(draftContinuity!==draftDisplayContinuity)dailyDraftBinding=null;backgroundVoiceOwner=null;void camera?.stop('Camera stopped because the user context changed.');if(!dailyView)$('ack-audio-only').checked=false;ackCache.clear();if(resetPresentation)presentation.clear();epoch++;request?.abort();request=null;readyMode=null;capture?.stop(false);const preservedPrime=preserveDailyPrime();if(preservedPrime){dailyPreparationRecords.get(dailyPreparation).roomEpoch=epoch;output.closeForSelection(preservedPrime);}else output.close();busy=false;session=null;renderDisclosure();renderBusy();configuration=null;deliveries.clear();voiceTurns.clear();voiceScope=null;voiceDisplayOwner=null;history=[];records=[];expressionNotes=[];catalog=[];catalogEnabled=false;if(dailyView)$('turns').replaceChildren();else $('turns').innerHTML='<li class="muted" data-room-empty>No messages in this page session.</li>';$('message').value='';if(!dailyView){$('case').innerHTML='<option value="">Choose a case…</option>';$('catalog').hidden=true;$('source').value='';$('topic').value='';$('outcome').replaceChildren();$('timing').textContent='No pending timing adjustment.';$('opportunity').innerHTML='<option value="">No opportunities</option>';$('history-status').textContent='Refresh to inspect this scope.';anchor.querySelector('.room-simulation').hidden=true;}state('Openings off');};
 const renderOutcome=()=>{const id=$('opportunity').value,op=records.find(r=>r.recordType==='opportunity'&&r.opportunityId===id),result=records.find(r=>r.recordType==='outcome'&&r.opportunityId===id);if(!op||!result){$('outcome').replaceChildren();return;}
  const rows=[['Status',pretty(result.state)],['Last observed stage',pretty(result.lastDeliveryStage)],['Acknowledgment',result.acknowledgmentKind?pretty(result.acknowledgmentKind):'Not observed'],['Response',pretty(result.response)],['Reason',result.reasonCodes.map(pretty).join(', ')],['Mode',op.executionMode==='simulation'?'Simulation — no physical arrival evidence':op.executionMode],['Occurred',new Date(result.occurredAt).toLocaleString()],['Expires',new Date(op.expiresAt).toLocaleString()],['Opportunity ID',id],['Conversation ID',op.conversationId],['Session ID',op.sessionId],['Configuration',`${op.configurationId} · revision ${op.configurationRevision}`]];
  const expression=expressionNotes.find(e=>e.sourceRefs.includes(id)),fields=(expression?.summary??'Observation: No expression metadata in this snapshot.').split('\n').map(line=>{const i=line.indexOf(':');return [line.slice(0,i),line.slice(i+1).trim()];});
  $('outcome').innerHTML=`<dl class="record-fields">${rows.slice(0,6).map(([k,v])=>`<dt>${escape(k)}</dt><dd>${escape(v)}</dd>`).join('')}</dl><details aria-label="Expression observations"><summary>Expression observations</summary><dl class="record-fields">${fields.map(([k,v])=>`<dt>${escape(k)}</dt><dd>${escape(v)}</dd>`).join('')}</dl></details><details><summary>Record identifiers, time & evidence</summary><dl class="record-fields">${rows.slice(6).map(([k,v])=>`<dt>${escape(k)}</dt><dd class="record-id">${escape(v)}</dd>`).join('')}</dl><p class="record-id">${escape(result.policyRevision)}</p><ul>${result.sourceRefs.map(ref=>`<li class="record-id">${escape(ref)}</li>`).join('')}</ul></details><p class="muted">Emission, endpoint acceptance and playback completion are different observations. None establishes Human reception.</p>`;
 };
 const renderRecords=body=>{if(body.operation==='inspect')$('timing').textContent=body.explanations.find(e=>e.code==='initiative_timing_feedback')?.summary||'No pending timing adjustment.';records=body.records||[];expressionNotes=(body.explanations||[]).filter(e=>e.code==='initiative_expression');const ops=records.filter(r=>r.recordType==='opportunity'),selected=$('opportunity').value;$('opportunity').innerHTML=ops.length?ops.map(op=>{const r=records.find(r=>r.recordType==='outcome'&&r.opportunityId===op.opportunityId);return `<option value="${escape(op.opportunityId)}">${escape(pretty(op.kind))} · ${escape(pretty(r?.state))} · ${escape(op.opportunityId.slice(0,8))}</option>`;}).join(''):'<option value="">No opportunities</option>';if(ops.some(op=>op.opportunityId===selected))$('opportunity').value=selected;$('history-status').textContent=`Snapshot at ${new Date().toLocaleTimeString()} · ${ops.length} recent opportunities. Refresh shows metadata only; payloads never replay.`;renderOutcome();};
 const refreshSession=async(s=scope(),ticket=epoch)=>{const value=await api('/api/runtime/v1/session-context');if(!same(s,ticket))return null;session=value;renderDisclosure();renderBusy();return value;};
 const refresh=async()=>{if(dailyView){await refreshSession();return;}const s=scope(),ticket=epoch;$('history-status').textContent='Refreshing current metadata…';const value=await refreshSession(s,ticket);if(!value)return;$('scope').textContent=`${context()?.displayName||'Assistant'} · ${s.relationshipId?'Relationship selected':'No relationship selected'}`;
  renderBusy();if(value.ended){status('This conversation has moved or ended. Sign in again to start another conversation here.');return;}
  if(s.relationshipId){let result;try{result=await call({operation:'inspect'},s);}catch(error){if(error?.status!==403||error.code!=='administration_freshness_required')throw error;if(!same(s,ticket))return;configuration=null;records=[];expressionNotes=[];catalog=[];catalogEnabled=false;anchor.querySelector('.room-simulation').hidden=true;$('catalog').hidden=true;$('case').innerHTML='<option value="">Choose a case…</option>';$('opportunity').innerHTML='<option value="">No opportunities</option>';$('outcome').replaceChildren();$('timing').textContent='Administrative inspection requires a fresh sign-in.';$('history-status').textContent='Current chat session refreshed. Administrative openings inspection requires a fresh sign-in.';renderBusy();return;}if(!same(s,ticket))return;anchor.querySelector('.room-simulation').hidden=!result.explanations.some(e=>e.code==='synthetic_ingress_enabled');renderSources(result);configuration=result.records.find(r=>r.recordType==='configuration'&&r.configurationId===result.activeConfigurationId);renderRecords(result);for(const d of dimensions)$(d).value=configuration?.dimensions[d]??0;}
 };
 if(!dailyView){$('refresh').onclick=run(refresh);$('sources-refresh').onclick=run(refresh);$('case').onchange=run(async()=>{const s=scope(),ticket=epoch,selected=selectCase();if(selected&&$('modality').value!==selected.modality){await suspend({close:true});if(!same(s,ticket))return;$('modality').value=selected.modality;}});$('opportunity').onchange=renderOutcome;}
 const enableOutput=async()=>{const s=scope(),ticket=epoch,mode=$('modality').value;route(s);busy=true;renderBusy();try{
   // Resume Web Audio directly from the Human click, before asynchronous requests.
   const connection=mode==='speech'&&!output.connected?output.connect():Promise.resolve();void connection.catch(()=>{});
   await suspend();await connection;if(!same(s,ticket))throw new Error('Conversation changed during output setup.');
   let value=await api('/api/runtime/v1/session-context');if(!same(s,ticket))throw Error('Conversation changed during output setup.');assertConversationBinding(value,s);if(!value.endpoint)throw new Error('Choose a chat mode in Settings first.');
   if(mode==='speech'&&!value.endpoint.outputModalities.includes('audio'))value=await api('/api/runtime/v1/session-context',{method:'POST',body:JSON.stringify({expectedRevision:value.revision,mode:'audio',audienceScope:value.endpoint.privacyClass==='personal'?'authenticatedSession':'unknown'})});
   if(!same(s,ticket))throw new Error('Conversation changed during output setup.');assertConversationBinding(value,s);session=value;await call({operation:'outputReadiness',sessionId:s.sessionId,modality:mode,ready:true},s);if(!same(s,ticket))throw new Error('Conversation changed during output setup.');readyMode=mode;if(mode==='speech')refreshAcknowledgments();state(mode==='speech'?`Speech ready · microphone ${capture.active?'on':'off'}`:'Text openings ready');status('Output is ready. Current consent, audience and Initiative settings are still checked for each opening.');
  }catch(error){if(epoch===ticket)output.close();throw error;}finally{if(epoch===ticket){busy=false;renderBusy();}}};
 if(!dailyView){$('enable').onclick=run(enableOutput);$('case-enable').onclick=run(enableOutput);
 $('disable').onclick=run(()=>suspend({close:true}));$('modality').onchange=run(()=>suspend({close:true}));}
 $('stop').onclick=run(async()=>{if(dailyView)cancelDailyPreparation();urgent?.stop('Stopped by the conversation control. Listening is off.');void camera?.stop('Camera stopped by the conversation control.');const stoppedDisplay=dailyView?history.filter(entry=>entry.epoch===epoch&&(entry.modality==='voice'?entry.voiceOwner&&dailyOwnerSame({owner:entry.voiceOwner}):entry.modality==='text'&&nativeMediaUuid(entry.interactionId)&&entry.textOwner&&dailyOwnerSame({owner:entry.textOwner}))):[];epoch++;for(const entry of stoppedDisplay){entry.epoch=epoch;if(entry.modality==='text')entry.stoppedTextDisplay=true;}busy=false;renderBusy();request?.abort();capture.stop();publishDailyLocalTurnDisplay();const s=scope(),ticket=epoch;await suspend({close:dailyView});if(!same(s,ticket))return;await refresh();if(!same(s,ticket))return;status('Stopped. Output will not resume until you enable it again.');});
 if(!dailyView){$('quiet').onclick=run(async()=>{const s=scope(),ticket=epoch;await suspend();if(!same(s,ticket))return;await call({operation:'temporaryMode',idempotencyKey:crypto.randomUUID(),sessionId:s.sessionId,mode:'quiet',endsAt:null,dimensions:null},s);if(!same(s,ticket))return;if(!dailyView)$('timing').textContent='No pending timing adjustment.';status('Quiet applies to this session until cleared or the host restarts.');});
 $('clear-mode').onclick=run(async()=>{const s=scope(),ticket=epoch;await suspend();if(!same(s,ticket))return;await call({operation:'temporaryMode',idempotencyKey:crypto.randomUUID(),sessionId:s.sessionId,mode:'clear',endsAt:null,dimensions:null},s);if(!same(s,ticket))return;if(!dailyView)$('timing').textContent='No pending timing adjustment.';status('Temporary mode cleared. Enable output separately; no old opening will resume.');});
 $('companionship').onsubmit=run(async()=>{const endsAt=new Date(Date.now()+Number($('minutes').value)*60000).toISOString();await call({operation:'temporaryMode',idempotencyKey:crypto.randomUUID(),sessionId:scope().sessionId,mode:'companionship',endsAt,dimensions:Object.fromEntries(dimensions.map(d=>[d,Number($(d).value)]))});status(`Temporary companionship applies until ${new Date(endsAt).toLocaleTimeString()}. Durable settings are unchanged.`);});
 $('simulate').onsubmit=run(async()=>{const s=scope(),ticket=epoch;if(!readyMode)throw new Error('Enable the selected output first.');if(catalogEnabled&&!catalog.some(item=>item.id===$('source').value&&item.modality===readyMode))throw new Error('Choose a current prepared case and enable its matching output first.');if(busy)throw new Error('Wait for the current request.');busy=true;renderBusy();const controller=request=new AbortController();try{
   const mode=readyMode;if(mode==='speech')output.expect();const result=await call({operation:'simulate',idempotencyKey:crypto.randomUUID(),sessionId:s.sessionId,sourceEventId:$('source').value.trim(),kind:$('kind').value,topicRef:$('topic').value.trim()||null},s,controller.signal);if(!same(s,ticket))return;renderRecords(result);const newest=records.find(r=>r.recordType==='opportunity');if(newest){$('opportunity').value=newest.opportunityId;renderOutcome();}
   const delivery=result.delivery;if(!delivery){output.waiting=false;status(result.explanations.map(e=>e.summary).join(' '));return;}
   const outcome=records.find(r=>r.recordType==='outcome'&&r.opportunityId===delivery.opportunityId),op=records.find(r=>r.recordType==='opportunity'&&r.opportunityId===delivery.opportunityId);
   if(delivery.sessionId!==s.sessionId||delivery.modality!==mode||readyMode!==mode||Date.parse(delivery.expiresAt)<=Date.now()||outcome?.state!=='emitted'||!outcome.deliveryReceiptRef||!op)throw new Error('Delivery no longer matches this ready conversation.');
   const entry=addTurn('assistant',delivery.text,{scope:s,epoch:ticket,opportunityId:delivery.opportunityId,interactionId:delivery.interactionId,conversationId:op.conversationId,receiptId:outcome.deliveryReceiptRef,stopped:false});deliveries.set(entry.interactionId,entry);annotate(entry);mark(entry,'Simulated opening · emitted');
   entry.acceptance=(mode==='speech'?output.accept(delivery):Promise.resolve()).then(()=>acknowledge(entry,'endpointAccepted'));await entry.acceptance;if(!same(s,ticket))return;
   if(!entry.stopped)mark(entry,mode==='speech'?'Endpoint accepted · playback pending':'Endpoint accepted');status('Synthetic opening received in this conversation. Human reception is not inferred.');
  }catch(error){if(epoch===ticket)output.stop(error.message);if(!controller.signal.aborted)throw error;}finally{if(request===controller)request=null;if(epoch===ticket){busy=false;renderBusy();}}});
 }
 async function reconcileCard(source,payload,s,ticket) {
  const current=()=>source?.node.isConnected&&same(s,ticket)&&!document.hidden;
  if(!current())return false;
  let latest;
  try{
   latest=await readSavedCard(payload,(body,signal)=>api('/api/runtime/v1/messages',{method:'POST',responseType:'response',body:JSON.stringify(body),signal}),current);
  }catch{/* No state proof. An explicit new list read is still available. */}
  if(!current())return false;
  if(latest&&renderList(latest.messages,source,s,ticket)){
    status(latest.confirmed?'Saved. The list has been refreshed.':'The card changed. Review the refreshed list before trying again.',!latest.confirmed);
    return latest;
  }
  const target=source.node.querySelector('.list-surface');
  if(target)target.textContent=latest?.text??'Open the saved list to check the result.';
  return false;
 }
 function renderList(messages,entry,s,ticket){
  let surface=entry.node.querySelector('.list-surface');
  if(!surface){surface=document.createElement('div');surface.className='list-surface';entry.node.querySelector('.room-turn-text').after(surface);}
  const rendered=renderChatSurface(surface,messages,(name,item,revision)=>{
   if(busy||!entry.node.isConnected||!same(s,ticket))return;
   return run(()=>sendMessage({source:entry,payload:chatAction(messages,name,item,revision)}))();
  },anchor);
  if(!rendered&&!surface.childNodes.length)surface.remove();
  return rendered;
 }
 if(dailyView&&$('recovery')){
  recovery=createSubmissionRecovery({
   read:()=>historyOwner?.readDeliveryScope?.(),
   send:(operation,payload)=>historyOwner.queryDelivery(operation,payload),
   storage:()=>window.sessionStorage,
   show:view=>{
    const box=$('recovery');
    box.hidden=!view;
    const result=view?.status;
    $('recovery-label').textContent=!view?'':view.checking?'Checking the original message…':
     result?.disposition==='notAdmitted'?'The server did not start this message.':
     result?.effect==='committed'?'The change was saved. The reply is still unconfirmed.':
     result?.disposition==='pending'?'This message is still pending.':
     'Delivery is unconfirmed. Check again before sending it another time.';
    $('check').disabled=!!view?.checking;
    $('retry').hidden=!view?.retry;
    $('retry').disabled=!!view?.checking;
    renderBusy();
   },
   settled:receipt=>{
    if(!historyOwner?.readDeliveryScope?.()||document.hidden)return;
    // A stale button can fail after admission. Only its terminal no-effect
    // receipt allows the two empty/provisional local rows to retire. A fresh
    // list by itself says nothing about the outcome of that request.
    const rejectedButton=receipt.disposition==='settled'&&receipt.state==='failed'&&
      receipt.effect==='none'&&receipt.modality==='text'&&history.some(turn=>
       turn.itemButton&&turn.requestId===receipt.requestId&&turn.role==='assistant'&&
       turn.text===''&&!turn.node.querySelector('.list-surface'));
    if(rejectedButton){
     history=history.filter(turn=>{
      if(!turn.itemButton||turn.requestId!==receipt.requestId)return true;
      turn.node.remove();return false;
     });
     regroupDailyTurns();
     status('The list change was not applied. Review the current list.',true);
     window.dispatchEvent(new CustomEvent('lifestream-conversation-written',{detail:{modality:receipt.modality}}));
     return;
    }
    for(const turn of history)if(turn.requestId===receipt.requestId){
     turn.interactionId=receipt.turnId;turn.textTransportSettled=true;turn.completed=receipt.state==='completed';
     if(receipt.disposition==='notAdmitted')turn.node.remove();
     else if(turn.role==='assistant')mark(turn,receipt.state==='completed'?'Reply complete':receipt.state==='failed'?'Failed':'Interrupted');
    }
    status(receipt.disposition==='notAdmitted'?'The previous message was not accepted.':
      receipt.effect==='committed'?'Change saved.':receipt.state==='completed'?'Message confirmed.':'Response '+receipt.state+'.');
    window.dispatchEvent(new CustomEvent('lifestream-conversation-written',{detail:{modality:receipt.modality}}));
   }
  });
  $('check').onclick=()=>void recovery.check();
  $('retry').onclick=event=>{
   if(!event.isTrusted||busy||!dailyOwner())return;
   const original=recovery.retry();if(!original)return;
   if($('message').value){status('Clear the new draft before retrying the original message.',true);return;}
   for(const entry of history)if(entry.requestId===original.requestId)entry.node.remove();
   explicitRetry=original;
   try{$('message').value=original.userInput;$('message-form').requestSubmit();}finally{explicitRetry=null;}
  };
 }
 $('message-form').onsubmit=run(()=>sendMessage());
 async function sendMessage(action){const retry=explicitRetry;
  if(recovery?.waiting()&&!retry){status('Check the previous message before sending again.',true);return;}
  const source=action?.source,prompt=action?.payload.userInput??$('message').value;
  const typing=keyboardSubmit&&!action&&!retry?watchComposerFocus():null;
  let submittedText=null,submittedPreparation=null,payload;try{if(dailyView){if(dailySavingSetting)throw Error('Wait for your saving choice to be confirmed.');if(dailyTextPreparation)return;const owner=dailyOwner();if(!owner)throw Error('The current private conversation is unavailable.');const preparation={owner,retired:false,text:prompt,repairDeadline:Date.now()+6000};if(!preparation.text.trim())return;submittedPreparation=preparation;dailyTextPreparation=preparation;if(!action)$('message').value='';renderBusy();status('Connecting…');await prepareDailyTextSelection(preparation);if(preparation.retired||!dailyPendingOwnerSame(preparation))return;submittedText=preparation.text;}let s=dailyView?null:scope(),ticket=epoch;const text=(dailyView?submittedText:prompt).trim();if(!text||busy)return;if(!dailyView&&!s.conversationId)throw Error('Select or create a saved conversation first.');busy=true;renderBusy();let entry,userEntry,controller,textResponse,attempt,started=false;try{capture.stop();await suspend();if(dailyView){for(;;){await waitDailySelectionRepair(submittedPreparation,{conversationId:submittedPreparation.expectedConversationId,minimumRevision:submittedPreparation.minimumSessionRevision});s=scope();ticket=epoch;if(dailyOwnerSame(submittedPreparation)&&s.conversationId===submittedPreparation.expectedConversationId&&same(s,ticket))break;if(!dailyPendingOwnerSame(submittedPreparation))throw Error('The selected conversation changed. This action was canceled.');}}else if(!same(s,ticket))return;if(source&&!source.node.isConnected)return;const textDisplay=dailyView?{modality:'text',conversationId:s.conversationId,epoch:ticket,textOwner:submittedPreparation.owner}:{};userEntry=addTurn('user',cardPrompt(action?.payload,text),textDisplay);if(!action){if(!dailyView)$('message').value='';historyOwner?.writeDraft(dailyView?$('message').value:'');}entry=addTurn('assistant','',textDisplay);mark(entry,'Responding');status('Responding…');presentation.state('preparing');controller=request=new AbortController();if(dailyView)textResponse={owner:submittedPreparation.owner,scope:s,ticket,controller,projection:window.lifestreamShellScope,metadataMethod:Object.getOwnPropertyDescriptor(window.lifestreamShellScope,'readBindingMetadata')?.value,endpointBinding:submittedPreparation.endpointBinding};
  // Selection and session projection can settle in separate turns.
  // Recheck the binding again after focus handlers have run.
  if(typing){
   if(!submittedPreparation.retired&&dailyOwnerSame(submittedPreparation)&&same(s,ticket))typing.restore();
   typing.cancel();
  }
  if(dailyView&&(submittedPreparation.retired||!dailyOwnerSame(submittedPreparation)||!same(s,ticket)))throw Error('The conversation changed before sending.');const negotiated=dailyView&&recovery&&historyOwner?.readDeliveryScope?.();
  if(retry&&(!negotiated||retry.conversationId!==s.conversationId||retry.assistantId!==s.assistantId||
    retry.userInput!==text||recovery.retry()?.requestId!==retry.requestId))throw Error('Check the original message from the same conversation.');
  payload=retry??{assistantId:s.assistantId,conversationId:s.conversationId,...(s.relationshipId?{relationshipId:s.relationshipId}:{}),
    userInput:text,...action?.payload,requestId:crypto.randomUUID(),timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,...(negotiated?{deliveryPin}:{})};
  if(negotiated){
   attempt=recovery.begin(payload);
   entry.requestId=userEntry.requestId=payload.requestId;
   if(source&&payload.listSurfaceId&&Number.isSafeInteger(payload.itemRevision))
    entry.itemButton=userEntry.itemButton=true;
   if(!dailyOwnerSame(submittedPreparation)||!same(s,ticket))throw Error('The current private conversation changed.');
  }
  const posting=api('/api/runtime/v1/messages',{responseType:'response',method:'POST',body:JSON.stringify(payload),signal:controller.signal,
    ...(dailyView?{headers:{'x-lifestream-text-progress':'1'}}:{})});if(submittedPreparation){submittedPreparation.transportStarted=true;if(dailyTextPreparation===submittedPreparation)dailyTextPreparation=null;}const response=await posting;if(!response.ok)throw new Error(`Conversation request failed (${response.status}).`);if(attempt&&response.headers?.get('content-type')?.includes('application/json')){
    attempt.duplicate(await response.json());return;
  }
  const reader=response.body.getReader(),decoder=new TextDecoder();let buffer='',completed=false,citationEligible=false;
  // Confirm only text consumed by this exact, still-authorized renderer.
  // Coalesce offsets, never send the actual conversation back to the server.
  let reports=false,reported=0,writing=false,scheduled=null,retired=false;
  const receipt=stopping=>{
    if(!reports||retired||!entry.interactionId||!stopping&&(!dailyTextResponseReady(textResponse)||completed||controller.signal.aborted))return;
    const through=Math.min(entry.text.length,32768);
    if(!stopping&&(writing||scheduled!==null||through<=reported))return;
    if(!stopping){writing=true;reported=through;}
    void api('/api/runtime/v1/messages/progress',{method:'POST',body:JSON.stringify({
      version:1,operation:stopping?'stop':'received',interactionId:entry.interactionId,requestId:payload.requestId,through
    })}).catch(()=>{}).finally(()=>{
      writing=false;
      if(!retired&&!stopping&&!controller.signal.aborted&&!completed)
        scheduled=setTimeout(()=>{scheduled=null;receipt(false);},180);
    });
  };
  const stopped=()=>{receipt(true);retired=true;clearTimeout(scheduled);};
  controller.signal.addEventListener('abort',stopped,{once:true});
  try{
   while(true){const {done,value}=await reader.read();if(done)break;if(dailyView){while(!dailyTextResponseReady(textResponse))await waitDailyTextResponse(textResponse);}else if(!same(s,ticket))throw new Error('Conversation scope changed.');buffer+=decoder.decode(value,{stream:true});if(buffer.length>262144)throw new Error('Response exceeded its stream limit.');const chunks=buffer.split('\n\n');buffer=chunks.pop()||'';let textChanged=false;try{for(const chunk of chunks){const event=chunk.match(/^event: (.+)$/m)?.[1],raw=chunk.match(/^data: (.+)$/m)?.[1];if(!raw)continue;const data=JSON.parse(raw);if(event==='interaction.started'){started=true;reports=dailyView&&data.receiptVersion===1;if(dailyView&&nativeMediaUuid(data.interactionId)&&data.assistantId===s.assistantId&&data.sessionId===s.sessionId){userEntry.interactionId=data.interactionId;entry.interactionId=data.interactionId;entry.conversationId=s.conversationId;entry.epoch=ticket;publishDailyLocalTurnDisplay();}}if(event==='message.delta'){citationEligible=!completed&&dailyView&&!!entry.interactionId&&data.interactionId===entry.interactionId&&typeof data.text==='string'&&!!data.text.trim();const hadText=entry.text.length>0;entry.text+=data.text||'';if(data.listPresentation&&data.text===data.listPresentation.fallbackText&&!entry.listPresentation){entry.listPresentation=listPresentation(data.listPresentation,entry.text);if(entry.listPresentation)entry.listPhase='pending';}if(entry.text.length>64000)throw new Error('Response exceeded its display limit.');textChanged=true;if(dailyView&&!hadText&&entry.text.length>0)publishDailyLocalTurnDisplay();receipt(false);}if(event==='message.citation'&&citationEligible&&data.interactionId===entry.interactionId&&!controller.signal.aborted&&dailyTextResponseReady(textResponse)&&entry.node.isConnected){
 const fields=['clauseId','sourceId','sourceRevision','locator','title','url'];if(fields.every(key=>typeof data[key]==='string'&&data[key].trim()&&data[key].length<=(key==='url'?2048:512))){let url;try{url=new URL(data.url);}catch{}if(url?.protocol==='https:'&&!url.username&&!url.password){entry.citationKeys??=new Set();const key=JSON.stringify(fields.map(field=>data[field]));if(!entry.citationKeys.has(key)&&entry.citationKeys.size<64){entry.citationKeys.add(key);let list=entry.node.querySelector('[data-grounded-citations]');if(!list){list=document.createElement('ul');list.dataset.groundedCitations='';list.setAttribute('aria-label','Sources for this answer');entry.node.append(list);}const row=document.createElement('li'),link=document.createElement('a');link.href=data.url;link.textContent=data.title;link.target='_blank';link.rel='noopener noreferrer';row.append(link,document.createTextNode(' - '+data.locator));list.append(row);}}}}
 if(event!=='message.delta')citationEligible=false;if(event==='message.surface'){const rendered=renderList(data.messages,entry,s,ticket);if(entry.listPresentation){entry.listPhase=rendered?'card':'fallback';textChanged=true;}if(rendered&&source?.node.isConnected)renderList(data.messages,source,s,ticket);}if(event==='interaction.error')throw new Error(data.message||'Response failed.');if(event==='interaction.completed'){completed=true;if(entry.listPhase==='pending'){entry.listPhase='fallback';textChanged=true;}}}}finally{if(textChanged)renderMessageContent(entry.node.querySelector('.room-turn-text'),listDisplayText(entry.text,entry.listPresentation,entry.listPhase));}}
   if(dailyView){while(!dailyTextResponseReady(textResponse))await waitDailyTextResponse(textResponse);}else if(!same(s,ticket))return;if(!completed)throw new Error('Response ended without a successful completion.');attempt?.complete();if(dailyView){entry.completed=true;userEntry.completed=true;}mark(entry,dailyView?'Reply complete':'Completed locally · saved retention shown above');window.dispatchEvent(new CustomEvent('lifestream-conversation-written',{detail:{modality:'text'}}));if(!dailyView)$('timing').textContent='No pending timing adjustment.';status(dailyView?'':'Reply completed. Openings remain off until you enable them.');presentation.state('idle');
  }finally{retired=true;clearTimeout(scheduled);controller.signal.removeEventListener('abort',stopped);}
  }catch(error){
   const denied=error.status===403&&error.code==='list_scope_unavailable';
   const obsolete=error.status===409&&error.code==='list_card_stale';
   if(!started&&(denied||obsolete)&&same(s,ticket)){
    // Only a specific pre-admission rejection releases this tab's marker.
    // A timeout, broken stream or arbitrary 4xx remains uncertain.
    attempt?.complete();
    entry?.node.remove();userEntry?.node.remove();
    history=history.filter(turn=>turn!==entry&&turn!==userEntry);
    if(!action&&(!$('message').value)&&(!dailyView||dailyOwnerSame(submittedPreparation))){
     $('message').value=prompt;historyOwner?.writeDraft(prompt);
    }
    presentation.state('idle');regroupDailyTurns();
    if(denied){
     for(const card of anchor.querySelectorAll('.list-surface'))card.remove();
     clearWall();
     status('Private lists are unavailable. You can keep chatting.',true);
    }else{
     if(source?.node.isConnected)source.node.querySelector('.list-surface')?.remove();
     status('Open your saved list again to use its current controls.',true);
    }
    try{await historyOwner?.refresh?.();}catch{/* The conversation and draft stay local. */}
    return;
   }
   attempt?.uncertain();if(entry?.listPhase==='pending'){entry.listPhase='fallback';renderMessageContent(entry.node.querySelector('.room-turn-text'),entry.text);}if(entry)mark(entry,attempt?'Checking delivery':controller?.signal.aborted?'Stopped':'Failed');
   if(payload&&source&&same(s,ticket)){
    presentation.state('idle');
    const latest=await reconcileCard(source,payload,s,ticket);
    if(latest){
     if(!attempt&&latest.confirmed&&entry&&userEntry){
      // No interaction ID arrived. Retire these provisional rows only after
      // the original command is confirmed, then let retained history own it.
      entry.node.remove();userEntry.node.remove();
      history=history.filter(turn=>turn!==entry&&turn!==userEntry);
      regroupDailyTurns();
     }
     if(!attempt&&same(s,ticket)){
      try{await historyOwner?.refresh?.();}catch{/* Keep the authoritative card already read. */}
     }
     return;
    }
   }
   if(!controller?.signal.aborted){if(entry&&same(s,ticket)){presentation.state('idle');if(started)window.dispatchEvent(new CustomEvent('lifestream-conversation-written'));}throw error;}}finally{if(request===controller)request=null;if(epoch===ticket){busy=false;renderBusy();if(dailyView&&entry&&userEntry){entry.textTransportSettled=true;userEntry.textTransportSettled=true;publishDailyLocalTurnDisplay();}}}
 }finally{typing?.cancel();if(dailyView){const preparation=submittedPreparation;if(!action&&preparation&&!preparation.transportStarted){if(dailyOwnerSame(preparation)&&!$('message').value){$('message').value=preparation.text;try{if(historyOwner?.readSelection())historyOwner.writeDraft(preparation.text);}catch{}}else if(!preparation.retired&&dailyPendingOwnerSame(preparation))dailyDeferredDraft=preparation;}if(dailyTextPreparation===preparation)dailyTextPreparation=null;renderBusy();}}
 }
 if(!dailyView)urgent=installUrgentAttention({anchor,api,scope,output,alertAnchor:$('turns'),stopCurrent:async()=>{epoch++;request?.abort();request=null;capture.stop(false);busy=false;await suspend();renderBusy();},prepareOutput:async mode=>{
  const s=scope(),ticket=epoch;
  // Preserve the direct click gesture for the one shared Web Audio owner.
  const connection=mode==='speech'&&!output.connected?output.connect():Promise.resolve();void connection.catch(()=>{});
  await connection;if(!same(s,ticket))throw Error('Conversation changed during urgent output setup.');
  let value=await api('/api/runtime/v1/session-context');if(!same(s,ticket))throw Error('Conversation changed during urgent output setup.');assertConversationBinding(value,s);if(!value.endpoint||value.ended)throw Error('Apply current session disclosure before starting urgent attention.');
  if(mode==='speech'&&!value.endpoint.outputModalities.includes('audio'))value=await api('/api/runtime/v1/session-context',{method:'POST',body:JSON.stringify({expectedRevision:value.revision,mode:'audio',audienceScope:value.endpoint.privacyClass==='personal'?'authenticatedSession':'unknown'})});
  if(!same(s,ticket))throw Error('Conversation changed during urgent output setup.');assertConversationBinding(value,s);session=value;renderDisclosure();renderBusy();
 }});
 const conversationPresentationContinuity=Symbol('owned conversation display continuity');
 const clearWall=installReminderWall({
  before:$('turns'),api,session:()=>session,viewActive:()=>true,render:renderChatSurface,
  capture(){
   const s=scope(),ticket=epoch,id=session.endpoint?.endpointId,revision=session.revision;
   return {assistantId:s.assistantId,current:()=>same(s,ticket)&&session?.revision===revision&&session?.endpoint?.endpointId===id};
  },
  act:(messages,name,item,revision,clientId)=>{
   if(!busy)return run(()=>sendMessage({payload:chatAction(messages,name,item,revision,clientId)}))();
  }
 });
 const scopeChanged=(continuity,draftContinuity)=>{if(backgroundVoiceOwner&&!backgroundVoiceCurrent()){backgroundVoiceOwner=null;capture.stop();}let next='';try{next=JSON.stringify(scope());}catch{}if(next===scopeKey)return;clear(continuity!==conversationPresentationContinuity,draftContinuity);scopeKey=next;if(!dailyView)$('scope').textContent=next?'Refresh to read this Assistant’s session.':'Sign in and select an Assistant.';if(next){presentation.refresh();automaticMemory?.refresh();}if(next)void refresh().catch(error=>status(error.message,true));};
 for(const event of ['lifestream-auth','lifestream-assistant','lifestream-relationship','lifestream-effective-subject'])window.addEventListener(event,scopeChanged);
 window.addEventListener('lifestream-user-context',()=>{const proof=readNativeUserContextDraftContinuity(window.lifestreamUserContext);if(dailyDraftBinding&&proof?.kind==='transient'&&proof.ownerKey===dailyDraftBinding.namespace){dailyDraftBinding.continuity=proof.identity;}else if(dailyDraftBinding&&!dailyDraftCurrent(dailyDraftBinding,true))dailyDraftBinding=null;if(backgroundVoiceOwner&&!backgroundVoiceCurrent()){backgroundVoiceOwner=null;capture.stop();renderBusy();}});
 // Presentation owns these event resets and refreshes. A second reset here
 // would invalidate its pending refresh after privacy has already cleared it.
 const pauseMessage='Private chats are paused. Open Privacy to resume.';
 window.addEventListener('lifestream-audience',event=>{
  if(dailyView&&event.detail?.privateAllowed===true&&$('status').textContent===pauseMessage)status('');
  if(event.detail?.privateAllowed===true&&dailyDraftBinding)queueMicrotask(restoreDailyDraft);if(event.detail?.privateAllowed!==true&&event.detail?.cause!=='temporaryUnavailable'&&!(event.detail?.cause==='temporaryRestored'&&event.detail.sourcePrivateAllowed===true))dailyDraftBinding=null;if(dailyView&&event.detail?.cause==='temporaryRestored'&&event.detail?.privateAllowed!==true&&event.detail?.sourcePrivateAllowed===true&&dailyPendingRepair()){status('Connecting…');return;}if(event.detail?.privateAllowed===true&&dailyDeferredDraft)queueMicrotask(()=>{const deferred=dailyDeferredDraft;if(!deferred)return;const input=historyInput(deferred.owner.history)?.input;if(dailyOwnerSame(deferred)&&(!deferred.expectedConversationId||input?.conversationId===deferred.expectedConversationId)){dailyDeferredDraft=null;if(!$('message').value)$('message').value=deferred.text;}});else if(event.detail?.privateAllowed!==true&&event.detail?.cause!=='temporaryUnavailable'){cancelDailyPreparation();}if(event.detail?.cause==='temporaryUnavailable'){status(dailyView?(request||capture.active||dailyPendingRepair()?'Checking session…':''):'Privacy source currency is being rechecked. The personal declaration has not been locked.');return;}if(event.detail?.cause==='temporaryRestored'){if(event.detail.privateAllowed!==true){clear(false,event.detail.sourcePrivateAllowed===true&&(dailyDraftCurrent(dailyDraftBinding,true)||dailyDraftPending(dailyDraftBinding))?draftDisplayContinuity:undefined);status(dailyView?(event.detail?.classification==='shared'?pauseMessage:''):'The current audience no longer permits private speech. Start the microphone again explicitly after privacy is confirmed.');return;}if(auth().session&&context()?.assistantId)void refreshSession().catch(error=>status(error.message,true));return;}clear(false);status(dailyView?(event.detail?.privateAllowed||!auth().session?'':pauseMessage):'Audience changed. Previous dialogue and speech were cleared.');if(event.detail?.privateAllowed&&auth().session&&context()?.assistantId)void refreshSession().catch(error=>status(error.message,true));});
 window.addEventListener('lifestream-session-context',()=>{const retain=dailyDraftCurrent(dailyDraftBinding,true)||dailyDraftPending(dailyDraftBinding),draft=historyOwner?.readDraft();clear(false,retain?draftDisplayContinuity:undefined);if(draft){$('message').value=draft.text;$('turns').scrollTop=draft.scroll;}if(retain&&document.documentElement.dataset.audienceProtected!=='true')queueMicrotask(restoreDailyDraft);void refresh().catch(error=>status(error.message,true));});
 let lastView=null;
 const navigationChanged=event=>{const destination=event?.detail?.destination??location.hash.slice(1);if(destination===lastView)return;lastView=destination;if(destination==='conversation')void refresh().catch(error=>status(error.message,true));else{saveDraft();dailyDraftBinding=null;cancelDailyPreparation();epoch++;busy=false;renderBusy();request?.abort();capture.stop(false);void suspend({close:true}).catch(()=>{});}};
 window.addEventListener('hashchange',navigationChanged);window.addEventListener('lifestream-navigation',navigationChanged);
 document.addEventListener('visibilitychange',()=>{if(document.hidden){cancelDailyPreparation();if(!backgroundVoiceCurrent())void suspend({close:true}).catch(()=>{});}else renderBusy();});
 // A returning tab can become visible before the window receives focus.
 // Recheck the same ownership and privacy rules without retrying any input.
 if(dailyView)window.addEventListener('focus',renderBusy);
 window.addEventListener('blur',()=>{if(dailyPreparation){cancelDailyPreparation();void suspend({close:true}).catch(()=>{});}else if(dailyTextPreparation)cancelDailyPreparation();});
 window.addEventListener('pagehide',()=>{dailyDraftBinding=null;cancelDailyPreparation();request?.abort();output.close();});
 const saveDraft=()=>{try{if(historyOwner?.readSelection())historyOwner.writeDraft($('message').value,$('turns').scrollTop??0);}catch(error){status(error.message,true);}};
 if(dailyView){let composing=false;
  $('message').addEventListener('compositionstart',()=>{composing=true;});
  $('message').addEventListener('compositionend',()=>{composing=false;});
  $('message').addEventListener('keydown',event=>{
   if(event.key!=='Enter'||event.shiftKey||event.ctrlKey||event.altKey||event.metaKey||event.isComposing||composing||event.keyCode===229)return;
   event.preventDefault();if($('send').disabled)return;
   keyboardSubmit=true;
   try{$('message-form').requestSubmit($('send'));}finally{keyboardSubmit=false;}
  });
 }
 $('message').oninput=()=>{saveDraft();rememberDailyDraft();};
 $('turns').addEventListener('scroll',saveDraft);
 const draftCoordinator=getSettingsDraftCoordinator();
 draftCoordinator.register({id:'conversation-composer',destination:'conversation',scope:()=>{try{return JSON.stringify(scope());}catch{return null;}},isDirty:()=>!!$('message').value.trim(),preserve:()=>{if(!historyOwner?.readSelection())return false;historyOwner.writeDraft($('message').value,$('turns').scrollTop??0);},discard:()=>{$('message').value='';if(historyOwner?.readSelection())historyOwner.writeDraft('');},focus:()=>$('message').focus()});
 const selectionChanged=()=>{const proof=readNativeUserContextDraftContinuity(window.lifestreamUserContext);if(dailyDraftBinding&&proof?.kind==='transient'&&['suspended','recovering'].includes(proof.stage)){if(latchDailyDraftContinuity(dailyDraftBinding,proof)){renderBusy();return;}dailyDraftBinding=null;}const retained=dailyDraftBinding?.continuity;if(retained&&proof?.identity===retained&&(!historyInput(historyOwner)||proof.stage!=='verified')){renderBusy();return;}const preserve=dailyView&&presentation.preserveForConversation();scopeChanged(preserve?conversationPresentationContinuity:undefined,retained&&proof?.identity===retained?draftDisplayContinuity:undefined);const draft=historyOwner?.readDraft();if(draft){$('message').value=draft.text;$('turns').scrollTop=draft.scroll;}rememberDailyDraft();renderBusy();};
 void auth().ready.then(scopeChanged);
 const suspendInitiativeForScope=async(expected,signal)=>{
  if(!dailyView||document.hidden||document.documentElement.dataset.audienceProtected==='true'||!expected)return false;
  const s=scope(),ticket=epoch;
  const current=()=>!signal?.aborted&&same(s,ticket)&&expected.binding?.session===auth().session&&expected.binding?.controller===window.lifestreamUserContext&&expected.projection===window.lifestreamShellScope&&expected.binding?.envelope===window.lifestreamUserContext?.read()&&window.lifestreamUserContext?.readScopeState().phase==='ready'&&window.lifestreamUserContext?.readScopeState().busy===false&&context()?.profileId===expected.profileId&&context()?.profileRevision===expected.profileRevision&&context()?.relationship?.revision===expected.relationship?.revision&&session?.endpoint?.configurationRevision===expected.endpointRevision&&['principalId','effectiveUserId','sessionId','assistantId','contextGeneration'].every(name=>s[name]===expected[name])&&s.relationshipId===expected.relationship?.id&&session?.revision===expected.sessionRevision&&session?.endpoint?.endpointId===expected.endpointId&&!session?.ended&&!document.hidden&&document.documentElement.dataset.audienceProtected!=='true';
  if(!current())return false;await suspend();
  // A reloaded Room may not remember a readiness set by the same session.
  // Withdraw both original modalities; clearing Quiet must not restore it.
  for(const modality of ['text','speech']){if(!current())return false;await call({operation:'outputReadiness',sessionId:s.sessionId,modality,ready:false},s,signal);}
  return current();
 };
 const roomOwner={openCamera:()=>camera?.open?.(),restoreSubmissions:()=>recovery?.restore(),submissionInFlight:()=>busy||!!dailyTextPreparation||!!capture?.pending,clearVoiceDebug:()=>voiceDebug?.clear(),beginReadAloudDebug:()=>voiceDebug?.begin('Read aloud'),renderSavedList(messages,node,conversationId){const s=scope(),ticket=epoch;if(!dailyView||!node?.isConnected||s.conversationId!==conversationId||!same(s,ticket))return false;return renderList(messages,{node},s,ticket);},readSavedMessageBinding(){try{const owner=dailyOwner();return owner&&this.canPreviewResponseCue()?Object.freeze({assistantId:owner.assistantId,profileRevision:owner.profileRevision}):null;}catch{return null;}},canPreviewResponseCue(){try{return dailyView&&!!dailyOwner()&&!document.hidden&&document.documentElement.dataset.audienceProtected!=='true'&&!busy&&!dailyPreparation&&!dailyTextPreparation&&!dailySavingSetting&&!output.turn&&!capture?.active&&!capture?.pending&&!capture?.speaking;}catch{return false;}},suspendInitiativeForScope,/*BEGIN_NATIVE_DAILY5*/subscribeCare(listener){nativeCareListeners.add(listener);try{listener();}catch{}return()=>nativeCareListeners.delete(listener);},/*END_NATIVE_DAILY5*/presentation,presentUnifiedLayout,readActivityScope(){try{return {...scope(),endpointId:session?.endpoint?.endpointId??null,sessionRevision:session?.revision??null,ended:session?.ended??false};}catch{return null;}},protectScope(){cancelDailyPreparation();clear();scopeKey='';historyOwner?.invalidate();},protectTemporaryScope(){const proof=readNativeUserContextDraftContinuity(window.lifestreamUserContext);if(!proof||proof.stage==='verified'||!historyOwner?.protectTemporaryContext())return false;cancelDailyPreparation();clear(true,draftDisplayContinuity);scopeKey='';return true;},timelineAnchor:$('saved-timeline'),attachHistory(owner){
   if(dailyView&&owner&&!initialHistoryOwner){
    let ready=false;
    const unwatch=owner.subscribeBinding?.(binding=>{
     const next=owner.savedNavigationReady?.()!==false;
     // Selection can restore a kept draft while History is still busy.
     // Capture its owner only when the selected chat admits input again.
     // A saved reply also advances the revision under an empty composer.
     const settled=next&&!ready&&!dailyDraftBinding;
     const advanced=next&&!$('message').value&&
      (dailyDraftBinding?.conversationId!==binding?.conversationId||
       dailyDraftBinding?.conversationRevision!==binding?.conversationRevision);
     if((settled||advanced)&&binding?.conversationId&&owner===historyOwner&&
        $('message').value===owner.readDraft().text)rememberDailyDraft();
     if(ready===next)return;
     ready=next;queueMicrotask(()=>{if(owner===historyOwner)renderBusy();});
    });
    if(unwatch)window.addEventListener('pagehide',unwatch,{once:true});
   }
   initialHistoryOwner??=owner;if(owner===initialHistoryOwner&&initialHistorySnapshot===null)initialHistorySnapshot=Object.getOwnPropertyDescriptor(owner,'snapshot')?.value??null;historyOwner=owner;selectionChanged();},selectionChanged};
 // A suspended draft is only rebound after fresh original UC/workspace/session
 // proofs and the same constructor-owned Room, Shell, History and method identities.
 nativeDailyContextDraftResumers.set(roomOwner,(h,historyAnchor,candidate)=>{
  const record=dailyDraftBinding,owner=record?.owner,uc=window.lifestreamUserContext,proof=readNativeUserContextDraftContinuity(uc);
  const different=()=>{dailyDraftBinding=null;return 'different';};
  if(!record?.continuity||!proof||proof.stage!=='verified'||proof.identity!==record.continuity||proof.ownerKey!==record.namespace||!owner||h!==historyOwner||h!==initialHistoryOwner||h!==owner.history||historyAnchor!==owner.historyAnchor||Object.getOwnPropertyDescriptor(h,'readInputBinding')?.value!==record.inputMethod||Object.getOwnPropertyDescriptor(h,'snapshot')?.value!==initialHistorySnapshot||Object.entries(record.historyMethods).some(([key,method])=>Object.getOwnPropertyDescriptor(h,key)?.value!==method))return different();
  const authentication=auth(),state=uc?.readScopeState(),envelope=uc?.read(),c=context(),shell=window.lifestreamShell,projection=window.lifestreamShellScope;
  if(authentication!==owner.authentication||authentication?.session!==owner.authenticatedSession||uc!==owner.uc||state?.phase!=='ready'||state.busy!==false||!envelope||draftNamespace(envelope)!==record.namespace||c?.userContextOwner!==uc||c.assistantId!==owner.assistantId||c.profileId!==owner.profileId||c.profileRevision!==owner.profileRevision||shell!==owner.shell||Object.getOwnPropertyDescriptor(shell,'history')?.value!==h||readNativeShellChatAnchors(shell)?.history!==historyAnchor||projection!==record.projection||Object.getOwnPropertyDescriptor(projection,'readBindingMetadata')?.value!==record.metadataMethod||candidate.controller!==uc||candidate.identity!==proof.identity||candidate.protectionEpoch!==proof.protectionEpoch||candidate.generation!==owner.generation||candidate.conversationId!==record.conversationId||candidate.conversationRevision!==record.conversationRevision||candidate.assistantId!==owner.assistantId||candidate.effectiveUserId!==envelope.context.effectiveUserId||candidate.endpointId!==record.endpointId||candidate.endpointRevision!==record.endpointRevision||candidate.sessionRevision!==record.sessionRevision)return different();
  const metadata=projection?.readBindingMetadata?.();if(!metadata)return 'pending';
  if(metadata.principalId!==envelope.context.actorId||metadata.effectiveUserId!==envelope.context.effectiveUserId||metadata.endpointId!==record.endpointId||metadata.endpointRevision!==record.endpointRevision||metadata.sessionRevision!==record.sessionRevision)return different();
  if(auth()!==authentication||authentication.session!==owner.authenticatedSession||window.lifestreamUserContext!==uc||uc.read()!==envelope||uc.readScopeState().phase!=='ready'||historyOwner!==h||window.lifestreamShell!==shell||context()?.profileRevision!==owner.profileRevision)return different();
  record.owner={...owner,envelope};return 'same';
 });
 // BEGIN source-owned Care publication
 let careReading=false;
 nativeRoomCareEpochs.set(roomOwner,()=>epoch);
 nativeRoomCarePublishers.set(roomOwner,(userContextOwner,expectedHistoryOwner)=>{
  if(careReading)return null;careReading=true;
  try{
   const own=(object,key)=>{const value=Object.getOwnPropertyDescriptor(object,key);if(!value||!Object.hasOwn(value,'value'))throw Error('nativeCareScalarUnavailable');return value.value;};
   const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
   const capture=()=>{
    const ticket=epoch,selectedContext=context(),authentication=auth(),authenticatedSession=authentication?.session,controller=selectedContext?.userContextOwner;
    const state=controller?.readScopeState(),value=controller?.read(),effective=value?.context,relationship=selectedContext?.relationship,endpoint=session?.endpoint,nativeSession=session,history=historyOwner,selection=history?.readBindingState(),historyState=selection;
    if(history!==expectedHistoryOwner||controller!==userContextOwner||controller!==window.lifestreamUserContext||authentication?.mode!=='local-password'||!authenticatedSession||!controller||state?.phase!=='ready'||state.busy!==false||!value||!effective||!relationship||!nativeSession||nativeSession.ended||!endpoint||!history||!selection||historyState?.busy!==false||historyState?.pending!==false||document.hidden||document.documentElement.dataset.audienceProtected==='true'||nativeSession.runtimeSelfContext?.audienceScope!=='authenticatedSession')return null;
    const projected={actorId:own(effective,'actorId'),effectiveUserId:own(effective,'effectiveUserId'),installationId:own(effective,'installationId'),sessionId:own(effective,'authenticatedSessionId'),contextRef:own(value,'contextRef'),generation:own(effective,'generation'),authorityRevision:own(effective,'authorityRevision'),assistantId:own(selectedContext,'assistantId'),profileId:own(selectedContext,'profileId'),profileRevision:own(selectedContext,'profileRevision'),relationshipId:own(relationship,'relationshipId'),endpointId:own(endpoint,'endpointId'),endpointRevision:own(endpoint,'configurationRevision'),sessionRevision:own(nativeSession,'revision'),conversationId:own(selection,'conversationId'),conversationRevision:own(selection,'conversationRevision')};
    if(!['actorId','effectiveUserId','installationId','sessionId','assistantId','profileId','relationshipId','endpointId','conversationId'].every(key=>uuid(projected[key]))||!uuid(projected.contextRef)||!['generation','authorityRevision','profileRevision','endpointRevision','sessionRevision','conversationRevision'].every(key=>Number.isSafeInteger(projected[key])&&projected[key]>=0)||projected.actorId!==authenticatedSession.principalId||projected.sessionId!==authenticatedSession.sessionId||own(relationship,'assistantId')!==projected.assistantId||own(relationship,'userId')!==projected.effectiveUserId||own(selection,'assistantId')!==projected.assistantId||own(selection,'effectiveUserId')!==projected.effectiveUserId||own(nativeSession,'conversationId')!==projected.conversationId||nativeSession.conversation?.assistantId&&nativeSession.conversation.assistantId!==projected.assistantId||historyState.conversationId!==projected.conversationId||historyState.conversationRevision!==projected.conversationRevision)return null;
    const finalAuthentication=auth(),finalValue=controller.read(),finalState=controller.readScopeState(),finalHistoryState=history.readBindingState();
    if(!finalHistoryState||finalHistoryState.generation!==historyState.generation||finalHistoryState.busy!==false||finalHistoryState.pending!==false||finalHistoryState?.conversationId!==projected.conversationId||finalHistoryState?.conversationRevision!==projected.conversationRevision||finalState.phase!=='ready'||finalState.busy!==false||finalValue!==value||authentication!==finalAuthentication||authenticatedSession!==finalAuthentication.session||controller!==window.lifestreamUserContext||document.hidden||document.documentElement.dataset.audienceProtected==='true')return null;
    if(ticket!==epoch||nativeSession!==session||history!==historyOwner)return null;
    return {ticket,authentication,authenticatedSession,controller,value,relationship,nativeSession,endpoint,history,historyGeneration:historyState.generation,projected};
   };
   const before=capture();if(!before)return null;const after=capture();if(!after)return null;
   if(before.ticket!==after.ticket||before.authentication!==after.authentication||before.authenticatedSession!==after.authenticatedSession||before.controller!==after.controller||before.value!==after.value||before.relationship!==after.relationship||before.nativeSession!==after.nativeSession||before.endpoint!==after.endpoint||before.history!==after.history||before.historyGeneration!==after.historyGeneration||Object.keys(before.projected).some(key=>before.projected[key]!==after.projected[key]))return null;
   // No callback or property read follows the final private epoch/owner fence.
   if(epoch!==before.ticket||session!==before.nativeSession||historyOwner!==before.history)return null;
   return Object.freeze({...before.projected,phase:'ready',privateAllowed:true});
  }catch{return null;}finally{careReading=false;}
 });
 // END source-owned Care publication
/*BEGIN_NATIVE_MEDIA1*/
let nativeRoomMediaRetired=false,nativeRoomMediaReading=false;
window.addEventListener('pagehide',()=>{nativeRoomMediaRetired=true;});
nativeRoomMediaPublishers.set(roomOwner,()=>{
 if(nativeRoomMediaRetired||nativeRoomMediaReading)return null;nativeRoomMediaReading=true;
 try{
  const ticket=epoch,before=nativeCaptureMediaOwner(context(),anchor,window,document),nativeSession=session,endpoint=nativeSession?.endpoint,history=historyOwner,binding=history?.readBindingState();
  if(anchor.closest('[hidden]')||!before||!nativeSession||nativeSession.ended||!endpoint||!history||binding?.busy!==false||binding.pending!==false||!nativeMediaUuid(binding.conversationId)||binding.assistantId!==before.projected.assistantId||binding.effectiveUserId!==before.projected.effectiveUserId||nativeSession.conversationId!==binding.conversationId||nativeSession.conversation?.assistantId&&nativeSession.conversation.assistantId!==before.projected.assistantId||nativeSession.runtimeSelfContext?.audienceScope!=='authenticatedSession')return null;
  const projected={...before.projected,endpointId:nativeMediaOwn(endpoint,'endpointId'),endpointRevision:nativeMediaOwn(endpoint,'configurationRevision'),sessionRevision:nativeMediaOwn(nativeSession,'revision'),conversationId:binding.conversationId,conversationRevision:binding.conversationRevision,microphoneActive:capture.active===true,capturePending:!!capture.pending,captureSpeaking:capture.speaking===true,outputConnected:output.connected===true,outputTurnActive:!!output.turn,openingMode:readyMode==='speech'?'speech':readyMode==='text'?'text':null};
  if(!nativeMediaUuid(projected.endpointId)||!['endpointRevision','sessionRevision','conversationRevision'].every(key=>nativeMediaRevision(projected[key])))return null;
  const after=nativeCaptureMediaOwner(context(),anchor,window,document),last=history.readBindingState();
  if(!nativeSameMediaOwner(before,after)||last?.busy!==false||last.pending!==false||last.generation!==binding.generation||last.conversationId!==binding.conversationId||last.conversationRevision!==binding.conversationRevision||endpoint.endpointId!==projected.endpointId||endpoint.configurationRevision!==projected.endpointRevision||nativeSession.revision!==projected.sessionRevision||nativeSession.conversationId!==projected.conversationId||nativeSession.ended)return null;
  if(anchor.closest('[hidden]')||nativeRoomMediaRetired||epoch!==ticket||session!==nativeSession||session.endpoint!==endpoint||historyOwner!==history)return null;
  return Object.freeze(projected);
 }catch{return null;}finally{nativeRoomMediaReading=false;}
});
/*END_NATIVE_MEDIA1*/
/*BEGIN_NATIVE_DAILY_LOCAL_DISPLAY12*/
const dailyLocalDisplayListeners=new Set();let dailyLocalDisplayPublishing=false;
const publishDailyLocalTurnDisplay=()=>{
 if(!dailyView||nativeRoomMediaRetired||dailyLocalDisplayPublishing)return;dailyLocalDisplayPublishing=true;
 try{for(const entry of [...dailyLocalDisplayListeners]){if(readNativeDailyLocalTurnDisplay(roomOwner,entry.history,entry.anchor)===null)continue;try{entry.listener();}catch{/* Display updates cannot interrupt native delivery. */}}}finally{dailyLocalDisplayPublishing=false;}
};
nativeDailyLocalTurnDisplayWatches.set(roomOwner,(expectedHistory,expectedAnchor,listener)=>{
 if(!dailyView||nativeRoomMediaRetired||typeof listener!=='function')return ()=>{};
 const entry={history:expectedHistory,anchor:expectedAnchor,listener};dailyLocalDisplayListeners.add(entry);return ()=>dailyLocalDisplayListeners.delete(entry);
});
let dailyLocalDisplayReading=false;
nativeDailyLocalTurnDisplayReaders.set(roomOwner,(expectedHistory,expectedAnchor)=>{
 if(!dailyView||nativeRoomMediaRetired||dailyLocalDisplayReading||expectedHistory!==initialHistoryOwner||expectedHistory!==historyOwner)return null;dailyLocalDisplayReading=true;
 try{
  const ticket=epoch,owner=dailyOwner();if(!owner||owner.history!==expectedHistory||owner.historyAnchor!==expectedAnchor)return null;
  const binding=historyInput(expectedHistory),input=binding?.input;if(!input||input.generation!==owner.generation||input.assistantId!==owner.assistantId||input.effectiveUserId!==owner.envelope.context.effectiveUserId)return null;
  const turns=history.filter(entry=>entry.epoch===ticket&&(entry.modality!=='voice'||entry.voiceOwner&&dailyOwnerSame({owner:entry.voiceOwner}))&&(!(entry.stoppedTextDisplay||entry.textTransportSettled)||entry.textOwner&&dailyOwnerSame({owner:entry.textOwner}))&&entry.conversationId===input.conversationId&&nativeMediaUuid(entry.interactionId)&&['user','assistant'].includes(entry.role)&&typeof entry.text==='string'&&entry.text.length>0&&entry.node.parentNode===$('turns')&&entry.node.isConnected).map(entry=>Object.freeze({conversationId:entry.conversationId,turnId:entry.interactionId,speaker:entry.role==='user'?'human':'assistant'}));
  const finalBinding=historyInput(expectedHistory),finalOwner=dailyOwner();
  if(!finalOwner||Object.keys(owner).some(key=>owner[key]!==finalOwner[key])||!finalBinding||finalBinding.shell!==binding.shell||finalBinding.anchor!==binding.anchor||finalBinding.method!==binding.method||finalBinding.input.generation!==input.generation||finalBinding.input.conversationId!==input.conversationId||finalBinding.input.assistantId!==input.assistantId||finalBinding.input.effectiveUserId!==input.effectiveUserId||epoch!==ticket||nativeRoomMediaRetired||historyOwner!==expectedHistory||initialHistoryOwner!==expectedHistory||document.documentElement.dataset.audienceProtected==='true')return null;
  return Object.freeze(turns);
 }finally{dailyLocalDisplayReading=false;}
});
// A live copy retires only after the original History owner has published its
// exact retained canonical terminal counterpart. The handoff is latched:
// redaction or paging cannot resurrect the old local text.
let reconcilingCanonicalTurns=false,voicePartialProjection=0;
nativeDailyCanonicalTurnReconcilers.set(roomOwner,(expectedHistory,expectedAnchor)=>{
 const projection=++voicePartialProjection;
 if(reconcilingCanonicalTurns||typeof initialHistorySnapshot!=='function'||Object.getOwnPropertyDescriptor(expectedHistory??{},'snapshot')?.value!==initialHistorySnapshot)return false;
 const local=readNativeDailyLocalTurnDisplay(roomOwner,expectedHistory,expectedAnchor),owner=dailyOwner(),binding=historyInput(expectedHistory)?.input;
 if(!local||!owner||!binding)return false;
 reconcilingCanonicalTurns=true;
 try{
  const ticket=epoch,saved=Reflect.apply(initialHistorySnapshot,expectedHistory,[]),selected=saved.selected;
  if(saved.generation!==binding.generation||!selected||selected.conversationId!==binding.conversationId||selected.assistantId!==owner.assistantId||selected.effectiveUserId!==owner.envelope.context.effectiveUserId||!Array.isArray(saved.entries)||saved.entries.length>200)return false;
  const key=(conversationId,turnId,speaker)=>JSON.stringify([conversationId,turnId,speaker]);
  const retained=new Set(saved.entries.filter(entry=>entry.conversationId===binding.conversationId&&entry.effectiveUserId===owner.envelope.context.effectiveUserId&&entry.actorId===owner.authenticatedSession.principalId&&nativeMediaUuid(entry.entryId)&&nativeMediaUuid(entry.turnId)&&entry.state==='completed'&&entry.content?.state==='retained'&&typeof entry.content.text==='string'&&['human','assistant'].includes(entry.speaker)).map(entry=>key(entry.conversationId,entry.turnId,entry.speaker)));
  // Voice generation may already be saved while synthesis/playback is still
  // pending or stopped. Exact canonical terminal rows own text completion;
  // their arrival says nothing about which words were physically spoken.
  const scopedVoice=entry=>entry.modality==='voice'&&entry.conversationId===binding.conversationId&&entry.effectiveUserId===owner.envelope.context.effectiveUserId&&entry.actorId===owner.authenticatedSession.principalId&&nativeMediaUuid(entry.entryId)&&nativeMediaUuid(entry.turnId)&&entry.content?.state==='retained'&&typeof entry.content.text==='string'&&['human','assistant'].includes(entry.speaker);
  const voiceRows=saved.entries.filter(scopedVoice),retainedVoice=new Set(voiceRows.filter(entry=>['completed','interrupted','failed'].includes(entry.state)).map(entry=>key(entry.conversationId,entry.turnId,entry.speaker)));
  // A settled or explicitly stopped local reader need not have received a
  // completion event. Exact saved terminal text owns the display handoff;
  // this does not relabel the transport as successfully completed.
  const terminalText=saved.entries.filter(entry=>entry.modality==='text'&&entry.conversationId===binding.conversationId&&
   entry.effectiveUserId===owner.envelope.context.effectiveUserId&&entry.actorId===owner.authenticatedSession.principalId&&
   nativeMediaUuid(entry.entryId)&&nativeMediaUuid(entry.turnId)&&['completed','interrupted','failed'].includes(entry.state)&&
   ['human','assistant'].includes(entry.speaker));
  const terminalKeys=rows=>new Set(rows.map(entry=>key(entry.conversationId,entry.turnId,entry.speaker)));
  const retainedTerminalText=terminalKeys(terminalText.filter(entry=>entry.content?.state==='retained'&&typeof entry.content.text==='string'));
  // A turn stopped before the first word has a saved outcome but no body.
  // That outcome can replace an empty Assistant placeholder only. It can
  // never displace a local prefix, list, cited answer or missing receipt.
  const interruptedWithoutText=terminalKeys(terminalText.filter(entry=>entry.speaker==='assistant'&&
   (entry.state==='interrupted'||entry.state==='failed')&&!entry.erasePending&&entry.content?.state==='unavailable'));
  const current=readNativeDailyLocalTurnDisplay(roomOwner,expectedHistory,expectedAnchor),finalOwner=dailyOwner();
  if(!current||!finalOwner||Object.keys(owner).some(field=>owner[field]!==finalOwner[field])||epoch!==ticket)return false;
  for(const entry of history){
   const speaker=entry.role==='user'?'human':entry.role==='assistant'?'assistant':null;
   const identity=key(entry.conversationId,entry.interactionId,speaker);
   const emptyStatus=entry.modality==='text'&&entry.text===''&&interruptedWithoutText.has(identity)&&
    !entry.node.querySelector('.list-surface')&&!entry.node.querySelector('[data-grounded-citations]');
   const canonical=entry.modality==='voice'?
    entry.voiceOwner&&dailyOwnerSame({owner:entry.voiceOwner})&&retainedVoice.has(identity):
    entry.stoppedTextDisplay||entry.textTransportSettled?
     entry.textOwner&&dailyOwnerSame({owner:entry.textOwner})&&(retainedTerminalText.has(identity)||emptyStatus):
     entry.completed===true&&retained.has(identity);
   // The original started event also binds the empty Assistant placeholder.
   // It has no observed text to advertise in the local-display reader, but an
   // exact terminal receipt can retire it once that text transport has settled.
   const localCounterpart=current.some(turn=>turn.conversationId===entry.conversationId&&turn.turnId===entry.interactionId&&turn.speaker===speaker)||entry.modality==='text'&&(entry.stoppedTextDisplay||entry.textTransportSettled)&&entry.text===''&&!entry.savedCanonicalHandoff;
   if(canonical&&entry.epoch===ticket&&entry.node.parentNode===$('turns')&&entry.node.isConnected&&localCounterpart){
    entry.savedCanonicalHandoff=true;entry.node.hidden=true;entry.text='';const text=entry.node.querySelector('.room-turn-text');if(text)text.textContent='';if(entry.modality==='text'){entry.node.querySelector('[data-grounded-citations]')?.remove();entry.citationKeys?.clear();}
   }
  }
  // History renders its own rows after this reconciliation callback. Suppress
  // only an exact nonterminal canonical duplicate once that render finishes;
  // keep the newer live text and leave the canonical lifecycle untouched.
  const pending=new Set(voiceRows.filter(entry=>['submitted','accepted','generating'].includes(entry.state)&&current.some(turn=>turn.conversationId===entry.conversationId&&turn.turnId===entry.turnId&&turn.speaker===entry.speaker)).map(entry=>entry.entryId));
  if(pending.size)queueMicrotask(()=>{
   if(projection!==voicePartialProjection||epoch!==ticket||Object.getOwnPropertyDescriptor(expectedHistory,'snapshot')?.value!==initialHistorySnapshot)return;
   const nextOwner=dailyOwner(),live=readNativeDailyLocalTurnDisplay(roomOwner,expectedHistory,expectedAnchor);
   if(!nextOwner||Object.keys(owner).some(field=>owner[field]!==nextOwner[field])||!live)return;
   const latest=Reflect.apply(initialHistorySnapshot,expectedHistory,[]),selected=latest.selected;
   if(latest.generation!==binding.generation||selected?.conversationId!==binding.conversationId||selected.assistantId!==owner.assistantId||selected.effectiveUserId!==owner.envelope.context.effectiveUserId||!Array.isArray(latest.entries)||latest.entries.length>200)return;
   const proved=new Set(live.map(turn=>key(turn.conversationId,turn.turnId,turn.speaker)));
   const liveVoice=new Set(history.filter(entry=>entry.modality==='voice'&&entry.epoch===ticket&&entry.node.parentNode===$('turns')&&entry.node.isConnected&&!entry.node.hidden&&entry.text.length>0&&proved.has(key(entry.conversationId,entry.interactionId,entry.role==='user'?'human':'assistant'))).map(entry=>key(entry.conversationId,entry.interactionId,entry.role==='user'?'human':'assistant')));
   const entries=$('saved-timeline').querySelector('[data-history="entries"]');
   if(!entries||projection!==voicePartialProjection||epoch!==ticket||!dailyOwnerSame({owner}))return;
   let hidden=false;
   for(const row of latest.entries){
    if(!pending.has(row.entryId)||!scopedVoice(row)||!['submitted','accepted','generating'].includes(row.state)||!liveVoice.has(key(row.conversationId,row.turnId,row.speaker)))continue;
    const node=entries.querySelector(`[data-entry-id="${row.entryId}"]`);
    if(node?.parentNode===entries&&node.isConnected){node.hidden=true;hidden=true;}
   }
   if(hidden){let previous=null;for(const node of entries.children){
    if(node.hidden)continue;const label=node.querySelector('strong'),time=node.querySelector('time');if(!label||!time)continue;
    const grouped=!!previous&&previous.dataset.speaker===node.dataset.speaker&&previous.querySelector('strong').textContent===label.textContent;
    label.hidden=grouped;node.classList.toggle('speaker-grouped',grouped);time.hidden=false;if(grouped)previous.querySelector('time').hidden=true;previous=node;
   }}
  });
  $('turns').hidden=!history.some(entry=>entry.node.parentNode===$('turns')&&entry.node.isConnected&&!entry.node.hidden);
  regroupDailyTurns();
  return true;
 }finally{reconcilingCanonicalTurns=false;}
});
/*END_NATIVE_DAILY_LOCAL_DISPLAY12*/
let dailyPendingReading=false;
nativeDailyPendingSelectionReaders.set(roomOwner,(expectedHistory,expectedAnchor)=>{
 if(!dailyView||nativeRoomMediaRetired||dailyPendingReading)return false;dailyPendingReading=true;
 try{
  const record=dailyTextPreparation??dailyPreparationRecords.get(dailyPreparation)??dailyDeferredDraft;
  if(!record||record.owner.history!==expectedHistory||record.owner.historyAnchor!==expectedAnchor||expectedHistory!==initialHistoryOwner||historyOwner!==expectedHistory||!record.endpointBinding||!dailyPendingRepair())return false;
  const projection=window.lifestreamShellScope?.read();
  if(projection&&(projection.authenticatedSessionId!==record.owner.authenticatedSession.sessionId||projection.scope?.actorId!==record.owner.authenticatedSession.principalId||projection.scope?.effectiveUserId!==record.owner.envelope.context.effectiveUserId||projection.scope?.endpointRef!==record.endpointBinding.endpointId))return false;
  const input=historyInput(expectedHistory)?.input;
  return !!input&&input.generation===record.owner.generation&&input.assistantId===record.owner.assistantId&&input.effectiveUserId===record.owner.envelope.context.effectiveUserId&&(!record.expectedConversationId||input.conversationId===record.expectedConversationId)&&record.owner.history===historyOwner&&record.owner.historyAnchor===expectedAnchor&&dailyPendingOwnerSame(record);
 }finally{dailyPendingReading=false;}
});
 // Daily retains new eligible text through the existing server policy.
 // Individual saved entries can be deleted from their message actions.
 // Historical opt-outs remain server-owned; mounting this view never changes them.

 const withdrawal=dailyView&&document.querySelector('.daily-saving-choice');
 if(withdrawal)installDailySavingChoice({
  root:withdrawal,api,document,window,
  scope:()=>{
   const owner=dailyOwner();
   const binding=window.lifestreamShellScope?.readBindingMetadata();
   if(!owner||!binding||session?.ended||binding.principalId!==owner.authenticatedSession.principalId||
      binding.effectiveUserId!==binding.principalId||owner.envelope.context.effectiveUserId!==binding.effectiveUserId)return null;
   const key=JSON.stringify([draftNamespace(owner.envelope),owner.assistantId,owner.profileId,
    owner.profileRevision,owner.generation,binding.endpointId,binding.endpointRevision,binding.sessionRevision]);
   return {...owner,key};
  },
  retire:owner=>{
   owner.history.writeDraft($('message').value);
   owner.history.retireRenderedContent();
  },
  onPending:value=>{dailySavingSetting=value;renderBusy();},
 });
 return roomOwner;
}
