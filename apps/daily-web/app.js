import {installDailyActivities} from '/daily/owners/daily-activities.js';
import {installVoiceDebug} from '/daily/owners/voice-debug.js';
import {installDialogBackdropDismiss} from '/daily/owners/daily-shell-controls.js';
import {installAutonomySettings} from '/daily/owners/autonomy.js';
// The accepted Daily presentation, composed with canonical native owners.
// Existing canonical owners retain authentication, history, media and consent.
import {installDailyCamera} from '/daily/owners/conversation-camera.js';
import {installConversationRoom} from '/daily/owners/conversation-room.js';
import {installAccountSaving} from '/daily/owners/conversation-saving.js';
import {installDailyShell,installDailyNavigationDrawer,shellPaneGeometry,shellPaneResizeWidth,normalizeShellPreferences,defaultShellPreferences,focusVisibleShellControl} from '/daily/owners/shell.js';
import {installUserContext,createUserContextController,readNativeUserContextDraftContinuity,refuseNativeUserContextOwnerProof} from '/daily/owners/user-context.js';
import {createContextBoundApi,createOwnerAuthenticationRequest} from '/daily/owners/workspace-context.js';
import {installAssistantPreview} from './owners/assistant-preview.js';
import {installIcons} from './icons.js';
import {installDailySettingsNavigation} from '/daily/owners/settings-search-navigation.js';
import {installDailyCurrentVoicePreview} from '/daily/owners/current-voice-preview.js';
import {installDailyVoiceCandidates} from '/daily/owners/voice-candidates.js';
import {installDailyReplyPreferences} from '/daily/owners/reply-preferences.js';
import {installDailyDiscoveryPolicy} from '/daily/owners/discovery-policy.js';
import {emailRequest,mountEmailSignals} from '/daily/owners/email-signal.js';
import {mountDiscoveryReview} from '/daily/owners/discovery-review.js';
import {installAdministratorWorkspace,mountRoles} from './owners/administrator-workspace.js';
import {createSettingsWorkflows} from './owners/settings-workflows.js';
import {installSettingsLinks,settingsMigrations} from './owners/settings-migration.js';
import {getSettingsDraftCoordinator} from '/daily/owners/settings-draft.js';
import {installDailyPaneLayout} from '/daily/owners/pane-layout.js';
import {installDailySetupChecklist} from '/daily/owners/setup-checklist.js';
import {installDailyFirstUse} from '/daily/owners/first-use.js';
import {createDailySetupFactsReader} from '/daily/owners/setup-owner-facts.js';
import {admitUnifiedDesktopProducer} from '/daily/owners/unified-desktop-contracts.js';
import {installDailyPresenceOwnerBridge} from '/daily/owners/presence-owner-bridge.js';
import {installDailyRelationshipSetupNavigation} from '/daily/owners/relationship-setup-navigation.js';
import {installDailyAccountSessionProjection} from '/daily/owners/account-session-projection.js';
import {installDailyMemoryPolicy} from '/daily/owners/memory-policy.js';
import {installDailyLearningPolicy} from '/daily/owners/learning-policy.js';
import {installDailyMemoryJobRetry} from '/daily/owners/memory-job-retry.js';
import {installDailyInitiativeControls} from '/daily/owners/initiative-controls.js';
import {installDailyInitiativePolicy} from '/daily/owners/initiative-policy.js';
import {installDailyLearningOutcomes} from '/daily/owners/learning-outcomes.js';
import {installDailyMemoryControls} from '/daily/owners/memory-controls.js';
import {installDailyAssistantAccess} from '/daily/owners/assistant-access.js';
import {installDailyAssistantProfileEditor} from '/daily/owners/assistant-profile-editor.js';
import {projectDailyAssistantContext,sameDailyAssistantContext} from '/daily/owners/assistant-context.js';
const $=id=>document.getElementById(id),auth=window.lifestreamAuth;
const memoryProjectionReady=window.lifestreamShellScopeReady,learningProjectionReady=memoryProjectionReady;
if(!auth||!document.body.hasAttribute('data-native-daily-product'))throw Error('The native Daily document is unavailable.');
let current=null,assistants=[],relationship=null,epoch=0,closed=false,activeTab='assistant',activities,room,shell,contextOwner,navigationDrawer,settingsNavigation,paneLayout,setupChecklist,firstUse,presenceBridge,relationshipSetup,memoryPolicy,learningPolicy,initiativeControls,memoryJobRetry;
let researchView=null,discoveryReviewView=null,chatAccess=null;
let settingsTabRevision=0,workflow=null,settingsLinks=null;
let libraryIntent=null,autonomyReview=null,learningOutcomes=null,memoryControls=null,libraryNavigationGeneration=0,assistantAccessOwners=[],voiceCandidateOwners=new Map();
const report=text=>{$('conversation-status')?.replaceChildren(document.createTextNode(text));const native=$('room-status');if(native)native.textContent=text;};
const context=()=>{const profiles=current?.profiles,active=profiles?.filter(p=>p.status==='active');if(!current||active?.length!==1)return null;const profile=active[0];return {assistantId:current.assistantId,displayName:profile.displayName,profileId:profile.profileId,profileRevision:profile.revision,userContextOwner:contextOwner,relationship};};
// Some browsers dispatch pagehide at the window in registration order.
// Register before installing the conversation and history listeners so
// their cleanup can never start a read on the outgoing document.
let disposeWorkspace;
window.addEventListener('pagehide',()=>{
 closed=true;
 if(firstUse)firstUse.dispose();
 disposeWorkspace?.();
},{capture:true,once:true});
const api=createContextBoundApi({authentication:()=>closed?null:auth,context:()=>contextOwner?.read()??null,contextRequired:()=>true,onExpired:error=>auth.expired(error),onScopeRejected:()=>void contextOwner?.protect('Account access changed. Check your account to continue.')});
const originalAuthenticationRequest=auth.request;auth.request=createOwnerAuthenticationRequest({api,nativeRequest:originalAuthenticationRequest});
const run=fn=>async event=>{event?.preventDefault();try{await fn(event);}catch(error){report(error?.status===401?'Sign in to continue.':error?.status===403?'This action is unavailable for the current account.':error?.status===409?'The session changed. Check again before continuing.':'The action could not be completed. Try again.');}};
function closeNavigation(){navigationDrawer?.close();}
function showNavigation(){navigationDrawer?.open();}
function retireLibraryOwners(){autonomyReview?.dispose();autonomyReview=null;learningOutcomes?.dispose();learningOutcomes=null;memoryControls?.dispose();memoryControls=null;}
function retireAssistantAccess(){for(const owner of assistantAccessOwners)owner.dispose();assistantAccessOwners=[];voiceCandidateOwners.clear();}
// A confirmed profile action may refresh only the selection captured before its write.
function captureSelectedProfileActivation(targetAssistantId,binding){
 const chosen=current,owned=relationship,owner=captureDailySetupOwner(),dialog=$('workspace-dialog'),title=$('dialog-title'),composer=$('room-message');
 if(!chosen||chosen.assistantId!==targetAssistantId||!owner||owner.assistantId!==targetAssistantId||!privateDisplaySame(binding))return null;
 const controller=owner.binding.controller,read=controller.read,readState=controller.readScopeState,projectionRead=Object.getOwnPropertyDescriptor(owner.projection,'readBindingMetadata')?.value;
 if(typeof projectionRead!=='function')return null;
 const admitted=()=>{
  try{
   const unchanged=()=>window.lifestreamAuth===auth&&window.lifestreamUserContext===controller&&contextOwner===controller&&controller.read===read&&controller.readScopeState===readState&&current===chosen&&relationship===owned&&window.lifestreamShellScope===owner.projection&&Object.getOwnPropertyDescriptor(owner.projection,'readBindingMetadata')?.value===projectionRead&&$('workspace-dialog')===dialog&&$('dialog-title')===title&&dialog.open&&title.textContent==='Your Assistants'&&$('room-message')===composer;
   return unchanged()&&privateDisplaySame(binding)&&dailySetupOwnerCurrent(owner)&&unchanged()&&privateDisplaySame(binding);
  }catch{return false;}
 };
 if(!admitted())return null;
 return async confirmed=>{
  if(!confirmed||confirmed.assistantId!==targetAssistantId||confirmed.expectedActiveRevision!==owner.profileRevision||!uuid(confirmed.profileId)||!Number.isSafeInteger(confirmed.profileRevision)||confirmed.profileRevision<=owner.profileRevision||confirmed.voiceRef!==null&&(typeof confirmed.voiceRef!=='string'||!confirmed.voiceRef.startsWith('saved-voice:')||!uuid(confirmed.voiceRef.slice(12)))||!admitted())return false;
  if(!await getSettingsDraftCoordinator().requestNavigation({from:'assistants',to:'assistant-choice',proceed:()=>{}})||!admitted())return false;
  const hasDraft=()=>typeof composer.value==='string'&&!!composer.value.trim();
  if(hasDraft()){
   if(!await getSettingsDraftCoordinator().requestNavigation({from:'conversation',to:'assistant-choice',proceed:()=>{}})||!admitted()||hasDraft())return false;
  }
  let timer;
  try{
   const value=await Promise.race([readWorkspace('/api/runtime/v1/daily-context',targetAssistantId),new Promise(resolve=>{timer=setTimeout(()=>resolve(null),6000);})]);
   if(!value||!admitted())return false;
   const next=projectDailyAssistantContext(value,targetAssistantId,binding.envelope.context.effectiveUserId),profile=next.assistant.profiles.find(p=>p.status==='active');
   if(profile.profileId!==confirmed.profileId||profile.revision!==confirmed.profileRevision||profile.voiceProfile!==confirmed.voiceRef||!['relationshipId','assistantId','userId','revision','status'].every(key=>(next.relationship?.[key]??null)===(owned?.[key]??null))||!admitted()||hasDraft())return false;
   room.protectScope();if(!admitted())return false;
   epoch++;current=next.assistant;relationship=next.relationship;renderIdentity();closeDialog();closeNavigation();publishAssistantChange();return true;
  }catch{return false;}finally{clearTimeout(timer);}
 };
}
function mountAssistantAccess(anchor,item,binding,onSaved){
 const options={anchor,targetAssistantId:item.assistantId,api,voiceDebug,capture:privateDisplayBinding,
  isCurrentOwner:owner=>$('workspace-dialog').open&&$('dialog-title').textContent==='Your Assistants'&&privateDisplaySame(binding)&&privateDisplaySame(owner),
  authentication:auth,controller:contextOwner,dialog:$('workspace-dialog'),draftCoordinator:getSettingsDraftCoordinator(),
  captureActivation:()=>captureSelectedProfileActivation(item.assistantId,binding)};
 const profile=installDailyAssistantProfileEditor({...options,onSaved});
 const voice=document.createElement('details'),summary=document.createElement('summary');
 voice.className='assistant-voice';summary.textContent='Voice';voice.append(summary);anchor.append(voice);
 const preview=installDailyCurrentVoicePreview({...options,anchor:voice,targetProfileRevision:item.profiles.find(p=>p.status==='active').revision});
 const candidates=installDailyVoiceCandidates({...options,anchor:voice});
 voiceCandidateOwners.set(item.assistantId,{open:intent=>{voice.open=true;return candidates.open(intent);},focus:candidates.focus});
 return {dispose(){profile.dispose();preview.dispose();candidates.dispose();voiceCandidateOwners.delete(item.assistantId);}};
}
function openDialog(title){
 workflow?.retire();
 retireDiscoveryReview();retireResearch();retireAssistantAccess();closeNavigation();retireLibraryOwners();
 if(title!=='Library')retireLibraryIntent();
 const dialog=$('workspace-dialog');
 $('dialog-title').textContent=title;$('dialog-content').replaceChildren();$('dialog-status').textContent='';
 // Keep one modal and tab strip. The existing workspace retains its own
 // open/close lifecycle and scope checks while it is an inline child.
 if(dialog.closest('#native-settings-dialog')){
  $('settings-resources').hidden=true;
  $('settings-tab-status').hidden=true;
  if(!dialog.open)dialog.show();
 }else if(!dialog.open)dialog.showModal();
 return $('dialog-content');
}
function closeDialog(preserveLibraryIntent=false,changingTab=false){
 workflow?.retire();
 retireDiscoveryReview();retireResearch();retireAssistantAccess();retireLibraryOwners();
 if(!preserveLibraryIntent)retireLibraryIntent();
 const dialog=$('workspace-dialog'),settings=dialog.closest('#native-settings-dialog');
 if(dialog.open)dialog.close();
 $('dialog-content').replaceChildren();$('dialog-title').textContent='';$('dialog-status').textContent='';
 if(settings){
  settings.before(dialog);
  if(!changingTab&&settings.open)settings.close();
 }
}
function privateDisplayBinding(){
 const controller=contextOwner,session=auth.session,state=controller?.readScopeState(),envelope=controller?.read();
 if(closed||document.hidden||!session||!envelope||state?.phase!=='ready'||state.busy!==false||document.documentElement.dataset.audienceProtected==='true'||envelope.context.actorId!==session.principalId||envelope.context.authenticatedSessionId!==session.sessionId)return null;
 const after=controller.readScopeState(),last=controller.read();
 if(after.phase!=='ready'||after.busy!==false||last!==envelope||auth.session!==session||contextOwner!==controller||document.documentElement.dataset.audienceProtected==='true')return null;
 return {controller,session,envelope,epoch};
}
function privateDisplaySame(binding){const next=privateDisplayBinding();return !!binding&&!!next&&['controller','session','envelope','epoch'].every(key=>next[key]===binding[key]);}
function button(label,action){const node=document.createElement('button');node.type='button';node.textContent=label;node.onclick=run(action);return node;}
function protect(){room?.clearVoiceDebug?.();window.dispatchEvent(new Event('lifestream-email-withdraw'));memoryJobRetry?.invalidate();memoryPolicy?.invalidate();learningPolicy?.invalidate();initiativeControls?.invalidate();const transient=readNativeUserContextDraftContinuity(contextOwner)?.kind==='transient';closeNavigation();settingsNavigation?.invalidate();paneLayout?.invalidate();setupChecklist?.invalidate();presenceBridge?.invalidate();relationshipSetup?.invalidate();epoch++;if(!transient)publishedAssistantKey=null;current=null;assistants=[];relationship=null;if(!transient||!room?.protectTemporaryScope()){room?.protectScope();shell?.history.invalidate();}room?.presentation.clear();$('assistant-name').textContent='Assistant';$('conversation-title').textContent='Your conversation';$('appearance-name').textContent='Your Assistant';$('appearance-initial').textContent='A';$('account-name').textContent='Your account';$('acting-context').hidden=true;closeDialog();}
function renderIdentity(){
 const state=contextOwner?.readScopeState(),envelope=contextOwner?.read(),c=context(),allowed=!!auth.session&&state?.phase==='ready'&&state.busy===false&&!!envelope&&document.documentElement.dataset.audienceProtected!=='true';
 $('assistant-name').textContent=allowed&&c?c.displayName:'Assistant';$('assistant-initial').textContent=allowed&&c?c.displayName.slice(0,1):'A';$('appearance-name').textContent=allowed&&c?c.displayName:'Your Assistant';$('appearance-initial').textContent=allowed&&c?c.displayName.slice(0,1):'A';
 renderConnectionAction(state);
 renderChatAccess(allowed?envelope:null);
 if(!allowed){$('conversation-title').textContent='Your conversation';$('acting-context').hidden=!$('acting-context').hasAttribute('data-covered')||!envelope?.impersonating;}else if(envelope.impersonating){$('acting-context').removeAttribute('data-covered');$('acting-context').hidden=false;$('acting-label').textContent=envelope.actor.username+' · Acting as '+envelope.effectiveUser.username;}
}
// A service outage can exhaust the broker's bounded retries without
// triggering a browser online event. Offer the existing account check
// only during a transient cover. It cannot unlock or resubmit a message.
function renderConnectionAction(state){
 const notice=$('connection-action'),retry=$('reconnect-chat'),status=$('connection-status');
 const continuity=readNativeUserContextDraftContinuity(contextOwner),session=auth.session;
 const suspended=!!session&&continuity?.stage==='suspended'&&state?.busy===false;
 const checking=suspended&&state.phase==='checking'&&!notice.hidden;
 notice.hidden=!checking&&!(suspended&&state.phase==='protected');
 retry.onclick=null;
 if(notice.hidden){status.textContent='';return;}
 const label=checking?'Checking your connection…':'Connection interrupted. Your messages are hidden until access is confirmed.';
 if(status.textContent!==label)status.textContent=label;
 retry.setAttribute('aria-disabled',String(checking));
 if(checking)return;
 retry.onclick=()=>{
  if(closed||document.hidden||notice.hidden||auth.session!==session||
    contextOwner.readScopeState().phase!=='protected'||readNativeUserContextDraftContinuity(contextOwner)!==continuity)return;
  return contextOwner.refresh();
 };
}
// Only an admitted startup response can distinguish a missing Assistant
// from a private or reconnecting session. Never infer it from disabled input.
function renderChatAccess(envelope){
 const notice=$('context-action'),choice=$('context-continue'),retry=$('context-refresh');
 const unavailable=!!envelope&&!current&&chatAccess?.envelope===envelope&&chatAccess.session===auth.session;
 notice.hidden=!unavailable;
 const form=$('room-message-form');
 if(form)form.hidden=unavailable;
 if(!unavailable){$('context-explanation').textContent='';choice.onclick=retry.onclick=null;return;}
 const select=chatAccess.status==='ambiguous';
 const admin=envelope.impersonating===false&&(envelope.actor?.systemAdministrator===true||auth.session.owner===true);
 $('context-explanation').textContent=select?'Choose an Assistant to start chatting.':admin?
  'Create or activate an Assistant to start chatting.':'No Assistant is available for this account. Ask your administrator for chat access.';
 const stillCurrent=()=>!current&&privateDisplayBinding()?.envelope===envelope&&chatAccess?.envelope===envelope;
 choice.hidden=!select&&!admin;
 choice.textContent=select?'Choose an Assistant':'Manage Assistants';
 choice.onclick=event=>{if(!stillCurrent())return;if(select)return showAssistants(event);if(admin)location.assign('/control/#profile');};
 retry.hidden=select||admin;
 retry.textContent='Check access';
 retry.onclick=async()=>{
  if(!stillCurrent()||retry.disabled)return;
  retry.disabled=true;
  try{await hydrateCurrentStartup();}finally{retry.disabled=false;}
 };
}
const uuid=id=>typeof id==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id);
function validAssistant(item){return item&&uuid(item.assistantId)&&Array.isArray(item.profiles)&&item.profiles.filter(p=>p.status==='active').length===1&&item.profiles.filter(p=>p.status==='active').every(p=>p.assistantId===item.assistantId&&uuid(p.profileId)&&Number.isSafeInteger(p.revision)&&p.revision>0);}
async function readWorkspace(_path,assistantId=null){
 return api('/api/runtime/v1/daily-context'+(assistantId?'?assistantId='+encodeURIComponent(assistantId):''));
}
async function loadWorkspace(envelope,{isCurrent}){
 const ticket=epoch,authentication=auth.session,value=await api('/api/runtime/v1/daily-startup');
 if(closed||ticket!==epoch||auth.session!==authentication||!isCurrent())return;
 if(!value||value.schemaVersion!=='1.0.0'||typeof value.privateAllowed!=='boolean'||value.protected!==!value.privateAllowed||!value.session||!Number.isSafeInteger(value.session.revision)||value.session.revision<0||value.session.revision===0&&(!value.protected||value.session.endpoint!==null)||!['selectedConversation','singleActiveAssistant','ambiguous','unavailable'].includes(value.selection?.status)||!Array.isArray(value.relationships))throw refuseNativeUserContextOwnerProof('The current Daily workspace is unavailable.');
 if(value.assistant!==null&&(!validAssistant(value.assistant)||value.selection.assistantId!==value.assistant.assistantId)||value.protected&&(value.assistant!==null||value.relationships.length!==0||value.endpointConfiguration!==null||value.session.selectedConversation!==null))throw refuseNativeUserContextOwnerProof('The current Daily workspace is protected.');
 chatAccess=value.privateAllowed&&!value.assistant?{envelope,session:authentication,status:value.selection.status}:null;
 if(!value.assistant&&current){room.protectScope();current=null;relationship=null;assistants=[];}
 if(value.assistant){current=value.assistant;assistants=[current];const owned=value.relationships.filter(r=>r.assistantId===current.assistantId&&r.userId===envelope.context.effectiveUserId&&r.status==='active'&&uuid(r.relationshipId)&&Number.isSafeInteger(r.revision)&&r.revision>0);relationship=owned.length===1?owned[0]:null;}
 // Account chrome subscribes to the admitted scope and audience separately.
 // A workspace load runs before that admission and cannot render a new identity.
 if(!envelope.impersonating){$('acting-context').hidden=true;$('acting-label').textContent='';}
 renderIdentity();
}
// Read-only startup metadata is not a session mutation. Announce only a changed
// native Assistant/profile/relationship, without restarting session privacy currency.
let publishedAssistantKey=null;
function publishAssistantChange(){
 const c=context(),next=c?JSON.stringify([c.assistantId,c.profileId,c.profileRevision,c.relationship?.relationshipId??null,c.relationship?.revision??null,c.relationship?.status??null]):null;
 if(next===publishedAssistantKey)return false;publishedAssistantKey=next;
 window.dispatchEvent(new CustomEvent('lifestream-assistant'));return true;
}
let startupRead=null,startupAgain=false,lastAudienceAllowed=false;
function hydrateCurrentStartup(){
 if(startupRead){startupAgain=true;return startupRead;}
 const authentication=auth.session,envelope=contextOwner?.read(),state=contextOwner?.readScopeState(),ticket=epoch;
 if(!authentication||!envelope||state?.phase!=='ready'||state.busy!==false||closed)return Promise.resolve();
 const isCurrent=()=>!closed&&ticket===epoch&&auth.session===authentication&&contextOwner.read()===envelope&&contextOwner.readScopeState().phase==='ready'&&contextOwner.readScopeState().busy===false;
 startupRead=loadWorkspace(envelope,{isCurrent}).then(()=>{if(isCurrent()){publishAssistantChange();tab(activeTab);}}).catch(()=>{if(isCurrent())report('Your current workspace could not be restored. Check the connection and try again.');}).finally(()=>{startupRead=null;if(startupAgain){startupAgain=false;void hydrateCurrentStartup();}});return startupRead;
}
contextOwner=createUserContextController({watch:callbacks=>window.lifestreamAuthorityTransport.watchUserContext(callbacks),authentication:()=>auth,api:(path,options={})=>auth.request(path,options.body?JSON.parse(options.body):undefined,options.method==='POST',options),
 resolveDirty:async()=>getSettingsDraftCoordinator().requestNavigation({from:'conversation',to:'user-switch',proceed:()=>{}}),
 protect,apply:loadWorkspace});
window.lifestreamUserContext=contextOwner;
const voiceDebug=installVoiceDebug({root:$('voice-debug'),scope:()=>{
 const binding=privateDisplayBinding(),chosen=context();
 if(!binding||!chosen||binding.envelope.impersonating!==false||
    binding.envelope.context.effectiveUserId!==binding.session.principalId||
    document.documentElement.dataset.audienceProtected!=='false')return null;
 return JSON.stringify([binding.session.sessionId,binding.envelope.contextRef,binding.epoch,chosen.assistantId,
  chosen.profileRevision,shell?.history.readSelection()?.conversationId]);
}});
room=installConversationRoom({anchor:$('native-daily-room'),api,context,dailyView:true,voiceDebug,
 cameraCapture:{install:options=>installDailyCamera({...options,anchor:$('conversation-camera'),admitted:privateDisplayBinding})}
});window.lifestreamConversation=room;
const emailRoot=document.createElement('section');
emailRoot.className='email-signal-surface';
room.timelineAnchor.before(emailRoot);
let emailPageActive=true;
const email=mountEmailSignals({root:emailRoot,request:(operation,body,signal)=>emailRequest(api,operation,body,signal),
 canAlert:()=>document.hasFocus()&&!document.querySelector('dialog[open]'),scope:()=>{
 const owner=privateDisplayBinding(), chosen=context();
 if(!emailPageActive||document.documentElement.dataset.audienceProtected!=='false'||!owner||!chosen?.relationship||chosen.relationship.status!=='active'||owner.envelope.impersonating!==false||owner.session.principalId!==owner.envelope.context.effectiveUserId||activeTab!=='assistant')return null;
 const meta=window.lifestreamShellScope?.readBindingMetadata();
 if(!meta||!shell?.history.readSelection()?.conversationId)return null;
 return JSON.stringify([owner.session.sessionId,owner.epoch,owner.envelope.contextRef,chosen.assistantId,chosen.profileRevision,chosen.relationship.relationshipId,chosen.relationship.revision,meta.endpointRevision,meta.sessionRevision,shell?.history.readSelection()?.conversationId]);
}});
const refreshEmail=()=>void email.sync();
window.addEventListener('lifestream-email-withdraw',email.retire);
for(const event of ['lifestream-auth','lifestream-user-context','lifestream-assistant','lifestream-relationship','lifestream-audience','lifestream-session-context','lifestream-session-projection-invalidated','lifestream-shell-scope','lifestream-effective-subject'])window.addEventListener(event,refreshEmail);
document.addEventListener('visibilitychange',refreshEmail);
window.addEventListener('focus',refreshEmail);
window.addEventListener('pagehide',()=>{emailPageActive=false;email.retire();});
window.addEventListener('pageshow',()=>{emailPageActive=true;refreshEmail();});
shell=installDailyShell({historyAnchor:$('native-daily-history'),room,api,context});window.lifestreamShell=shell;
shell.history.subscribeBinding(refreshEmail);
shell.history.subscribeBinding(voiceDebug.check);
navigationDrawer=installDailyNavigationDrawer({navigation:$('navigation'),opener:$('open-nav'),closer:$('close-nav'),backdrop:$('nav-backdrop'),isNarrow:()=>paneLayout?paneLayout.read().mode!=='split':matchMedia('(max-width:1023px)').matches,fallback:()=>[$('choose-assistant'),$('room-message')]});
function readPaneScope(){const b=privateDisplayBinding(),owner=window.lifestreamShellScope,meta=owner?.readBindingMetadata();if(!b||!meta||meta.principalId!==b.session.principalId||meta.effectiveUserId!==b.envelope.context.effectiveUserId)return null;return {authOwner:auth,authSession:b.session,contextOwner:b.controller,envelope:b.envelope,projectionOwner:owner,actorId:meta.principalId,effectiveUserId:meta.effectiveUserId,sessionId:b.session.sessionId,contextRef:b.envelope.contextRef,contextGeneration:b.envelope.context.generation,authorityRevision:b.envelope.context.authorityRevision,endpointId:meta.endpointId,endpointRevision:meta.endpointRevision,sessionRevision:meta.sessionRevision,epoch:b.epoch};}
paneLayout=installDailyPaneLayout({preferences:shell.preferences,scope:readPaneScope,geometry:shellPaneGeometry,resizeWidth:shellPaneResizeWidth,normalize:normalizeShellPreferences,defaults:defaultShellPreferences,focusVisible:focusVisibleShellControl,onModeChange:()=>closeNavigation(),onViewChange:view=>{$('show-activity').hidden=view.mode!=='single'&&view.activityExpanded;activities?.onView();}});
$('hide-activity').onclick=()=>paneLayout.hideActivity();$('reset-layout').onclick=()=>paneLayout.reset();

room.presentation.mountDisplay($('native-daily-display'));
const nativeNew=document.querySelector('#native-daily-history [data-history="new"]');
// Move the actual native New chat button into the accepted navigation position.
const oldNew=$('new-chat');nativeNew.id='new-chat';nativeNew.dataset.icon='new';oldNew.replaceWith(nativeNew);nativeNew.addEventListener('click',()=>{closeNavigation();retireLibraryIntent();});
const nativeSearch=document.querySelector('#native-daily-history [data-history="search-form"]');
const searchResults=document.querySelector('#native-daily-history [data-history="search"]');
const searchDialog=document.createElement('dialog'),searchHeader=document.createElement('div');
searchDialog.setAttribute('aria-label','Search chats');
searchDialog.className='daily-search-dialog';
searchHeader.className='dialog-header';
const searchTitle=document.createElement('h2');
searchTitle.textContent='Search chats';
// Pointer activation in WebKit may leave the document as the dialog's
// return target. A resize can also hide the original Search button.
// Only a user dismissal should restore focus to navigation. A matched
// message owns its own focus, and privacy changes retire the whole view.
function closeChatSearch(){
 if(!searchDialog.open)return;
 searchDialog.close();
 if(!privateDisplayBinding())return;
 focusVisibleShellControl([$('open-search'),$('open-nav'),$('close-nav'),$('room-message')]);
}
searchHeader.append(searchTitle,button('Close',closeChatSearch));
searchResults.setAttribute('aria-live','polite');
searchDialog.append(searchHeader,nativeSearch,searchResults);
// On a narrow screen the drawer is hidden once dismissed. The modal needs
// to remain visible, including its native History results and pagination.
document.body.append(searchDialog);
$('open-search').onclick=()=>{
 if(!privateDisplayBinding())return;
 closeNavigation();retireLibraryIntent();
 if(!searchDialog.open)searchDialog.showModal();
 nativeSearch.querySelector('input').focus();
};
searchDialog.addEventListener('keydown',event=>{
 if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||event.keyCode===229)return;
 event.preventDefault();event.stopPropagation();closeChatSearch();
});
searchDialog.addEventListener('cancel',event=>{
 if(event.defaultPrevented)return;
 event.preventDefault();closeChatSearch();
});
searchResults.addEventListener('lifestream-chat-found',()=>{
 if(!searchDialog.open||!privateDisplayBinding())return;
 searchDialog.close();showConversation();
 const match=shell.history.snapshot().matchEntryId;
 const entry=match&&Array.from(document.querySelectorAll('#room-saved-timeline [data-entry-id]')).find(node=>node.dataset.entryId===match);
 if(entry){entry.focus();entry.scrollIntoView({block:'nearest'});}
});
const dismissSearch=()=>{
 if(searchDialog.open)searchDialog.close();
 nativeSearch.reset();searchResults.replaceChildren();
};
window.addEventListener('lifestream-audience',event=>{if(!event.detail?.privateAllowed)dismissSearch();});
window.addEventListener('lifestream-effective-subject',dismissSearch);
document.addEventListener('visibilitychange',()=>{if(document.hidden)dismissSearch();});
function showConversation(){document.querySelector('.daily-shell').classList.remove('show-activity','activity-expanded');closeNavigation();paneLayout?.refresh();$('room-message').focus();}
$('show-chats').onclick=showConversation;
// The conversation picker can open independently of the Settings tab strip.
const showAssistants=run(async()=>{
 const binding=privateDisplayBinding(),nav=settingsTabRevision;
 if(!binding)return;
 const list=await readWorkspace('/api/runtime/v1/daily-context');
 if(!privateDisplaySame(binding)||nav!==settingsTabRevision)return;
 if(!Array.isArray(list.assistants))throw Error('Assistants are unavailable.');
 assistants=list.assistants.filter(validAssistant);
 const self=binding.envelope.impersonating===false&&binding.envelope.context.actorId===binding.envelope.context.effectiveUserId;
 const admin=self&&binding.envelope.actor?.systemAdministrator===true;
 const managed=new Set();
 if(self&&!admin){
  // Ordinary chat permission never implies permission to load a profile editor.
  try{const result=await api('/api/admin/v1/assistants');for(const row of result.assistants)managed.add(row.assistantId);}
  catch{/* Keep permitted chat choices available if administration is unavailable. */}
 }
 if(!privateDisplaySame(binding)||nav!==settingsTabRevision)return;
 const panel=openDialog('Your Assistants');
 const isCurrent=()=>nav===settingsTabRevision&&$('workspace-dialog').open&&$('dialog-title').textContent==='Your Assistants'&&privateDisplaySame(binding);
 assistantAccessOwners.push(installDailyAssistantAccess({anchor:panel,items:assistants,currentId:current?.assistantId,isCurrent,
  draftCoordinator:getSettingsDraftCoordinator(),
  mount:(anchor,item,onSaved)=>admin||managed.has(item.assistantId)?mountAssistantAccess(anchor,item,binding,onSaved):null,
  choose:item=>run(async()=>{
   const chosen=current,owned=relationship;
   const value=await readWorkspace('/api/runtime/v1/daily-context',item.assistantId);
   if(!isCurrent()||current!==chosen||relationship!==owned)return;
   const next=projectDailyAssistantContext(value,item.assistantId,binding.envelope.context.effectiveUserId);
   if(sameDailyAssistantContext(current,relationship,next)){closeDialog();closeNavigation();return;}
   room.protectScope();epoch++;current=next.assistant;relationship=next.relationship;renderIdentity();closeDialog();closeNavigation();publishAssistantChange();
  })()
 }));
});
$('choose-assistant').onclick=showAssistants;
function libraryOwner(){const binding=privateDisplayBinding(),c=context();return binding&&c&&c.relationship?{binding,assistantId:c.assistantId,profileId:c.profileId,profileRevision:c.profileRevision,relationshipId:c.relationship.relationshipId,relationshipRevision:c.relationship.revision}:null;}
function libraryOwnerSame(owner){const next=libraryOwner();return !!next&&privateDisplaySame(owner.binding)&&['assistantId','profileId','profileRevision','relationshipId','relationshipRevision'].every(key=>next[key]===owner[key]);}
// A read intent retains identity only, never a response or display permission.
function retireLibraryIntent(){libraryNavigationGeneration++;if(libraryIntent){libraryIntent.retired=true;libraryIntent.request?.abort();}libraryIntent=null;}
function libraryIntentOwner(owner){
 const projection=window.lifestreamShellScope,metadata=projection?.readBindingMetadata?.(),live=projection?.read?.(),ctx=owner.binding.envelope.context;
 if(window.lifestreamAuth!==auth||window.lifestreamUserContext!==contextOwner||!metadata||!live||!libraryOwnerSame(owner))return null;
 return {owner,projection,metadata,contextKey:JSON.stringify([ctx.actorId,ctx.authenticatedSessionId,ctx.effectiveUserId,ctx.installationId,ctx.generation,ctx.authorityRevision,owner.binding.envelope.contextRef]),deadline:performance.now()+6000,attempts:0,retired:false,covered:false};
}
function libraryIntentPureSame(intent){
 const owner=intent.owner,binding=owner.binding,ctx=binding.envelope.context,active=current?.profiles?.filter(profile=>profile.status==='active'),profile=active?.length===1?active[0]:null;
 return !intent.retired&&libraryIntent===intent&&!closed&&!document.hidden&&performance.now()<intent.deadline&&window.lifestreamAuth===auth&&window.lifestreamUserContext===binding.controller&&contextOwner===binding.controller&&auth.session===binding.session&&epoch===binding.epoch&&window.lifestreamShellScope===intent.projection&&ctx.actorId===binding.session.principalId&&ctx.authenticatedSessionId===binding.session.sessionId&&JSON.stringify([ctx.actorId,ctx.authenticatedSessionId,ctx.effectiveUserId,ctx.installationId,ctx.generation,ctx.authorityRevision,binding.envelope.contextRef])===intent.contextKey&&current?.assistantId===owner.assistantId&&profile?.profileId===owner.profileId&&profile?.revision===owner.profileRevision&&relationship?.relationshipId===owner.relationshipId&&relationship?.revision===owner.relationshipRevision;
}
function libraryIntentSame(intent){
 const owner=intent.owner,binding=owner.binding,controller=contextOwner,session=auth.session,state=controller?.readScopeState(),envelope=controller?.read(),c=context(),projection=window.lifestreamShellScope,live=projection?.read?.(),metadata=projection?.readBindingMetadata?.();
 if(!libraryIntentPureSame(intent)||controller!==binding.controller||session!==binding.session||envelope!==binding.envelope||state?.phase!=='ready'||state.busy!==false||!c)return false;
 // A missing projection under a known cover may be repaired read-only. Any
 // observed different session/endpoint metadata retires the intent immediately.
 if(live&&(live.sessionRevision!==intent.metadata.sessionRevision||live.scope?.endpointRef!==intent.metadata.endpointId))return false;
 if(metadata&&Object.keys(intent.metadata).some(key=>metadata[key]!==intent.metadata[key]))return false;
 const last=controller.readScopeState(),lastEnvelope=controller.read();
 return lastEnvelope===envelope&&last.phase==='ready'&&last.busy===false&&libraryIntentPureSame(intent);
}
function libraryIntentReady(intent){
 if(!libraryIntentSame(intent)||!libraryOwnerSame(intent.owner))return false;
 // Read the genuine creator-owned metadata last; subsequent checks are pure.
 const metadata=intent.projection.readBindingMetadata?.();
 return !!metadata&&Object.keys(intent.metadata).every(key=>metadata[key]===intent.metadata[key])&&libraryIntentPureSame(intent)&&document.documentElement.dataset.audienceProtected!=='true';
}
async function waitLibraryIntent(intent){
 while(libraryIntentSame(intent)){
  if(libraryIntentReady(intent))return true;
  if(!intent.covered)return false;
  await new Promise(resolve=>setTimeout(resolve,25));
 }
 return false;
}
function observeLibraryAudience(detail){
 const intent=libraryIntent;if(!intent)return;
 if(detail?.privateAllowed===true){if(!libraryIntentSame(intent))retireLibraryIntent();return;}
 const soft=detail?.cause==='temporaryUnavailable'||detail?.cause==='temporaryRestored'&&detail.sourcePrivateAllowed===true;
 if(soft&&libraryIntentSame(intent)){intent.covered=true;return;}
 retireLibraryIntent();
}
// Resolve only the original publication. A late resolution cannot mount into a
// replaced or closed Library, and a loaded read never grants mutation authority.
async function mountLibraryMemoryControls(panel,initialLibrary,intent,onInspection=()=>{}){
 const projection=await Promise.resolve(memoryProjectionReady).catch(()=>null);
 if(!memoryProjectionReady||memoryProjectionReady!==window.lifestreamShellScopeReady||!projection||projection!==window.lifestreamShellScope||!panel.isConnected||!libraryIntentReady(intent)||!$('workspace-dialog').open||$('dialog-title').textContent!=='Library')return false;
 const anchor=document.createElement('section');panel.append(anchor);
 const candidate=installDailyMemoryControls({anchor,api,authentication:auth,controller:contextOwner,projection,capture:captureDailySetupOwner,isCurrentOwner:owner=>$('workspace-dialog').open&&$('dialog-title').textContent==='Library'&&dailySetupOwnerCurrent(owner),draftCoordinator:getSettingsDraftCoordinator(),initialLibrary,onInspection});
 if(candidate?.mounted!==true){candidate?.dispose();anchor.remove();return false;}
 memoryControls=candidate;return true;
}
async function requestLibraryRefresh(){let work;const accepted=await getSettingsDraftCoordinator().requestNavigation({from:'library',to:'library-refresh',proceed:()=>{work=showLibrary();}});if(accepted)await work;return accepted;}
async function requestCloseWorkspace(){
 if(workflow?.active())return workflow.requestClose();
 const title=$('dialog-title').textContent,from=['Your Assistants','Reply preferences','Discovery policy'].includes(title)?'assistants':title==='Library'?'library':title==='Appearance'?'appearance':null;
 if(!from){closeDialog();return true;}
 const accepted=await getSettingsDraftCoordinator().discardAndNavigate({from,proceed:()=>closeDialog()});
 if(!accepted&&$('workspace-dialog').open)$('dialog-status').textContent='These edits cannot be discarded while a change is pending or unconfirmed. Review the current form.';
 return accepted;
}
// Reconcile the Assistant deliberately chosen in this page. Startup still owns
// saved-conversation restoration; Library must not replace this choice with an
// unrelated saved chat merely to refresh current relationship metadata.
async function refreshChosenAssistant(binding,admitted=()=>true){
 const chosen=current,owned=relationship;
 if(!chosen||!admitted()||!privateDisplaySame(binding))return false;
 const value=await readWorkspace('/api/runtime/v1/daily-context',chosen.assistantId);
 if(!admitted()||!privateDisplaySame(binding)||current!==chosen||relationship!==owned)return false;
 const next=projectDailyAssistantContext(value,chosen.assistantId,binding.envelope.context.effectiveUserId);
 if(!admitted()||!privateDisplaySame(binding)||current!==chosen||relationship!==owned)return false;
 current=next.assistant;relationship=next.relationship;publishAssistantChange();return true;
}
function librarySection(panel,label){
 const details=document.createElement('details'),summary=document.createElement('summary');
 details.className='library-section';
 summary.textContent=label;
 details.append(summary);
 panel.append(details);
 return details;
}
async function showLibrary(){
 retireLibraryIntent();
 const opening=libraryNavigationGeneration,display=privateDisplayBinding();if(!display)return;
 // Refresh only the explicitly current Assistant and its owned relationship.
 // An absent current choice retains the original startup recovery path.
 if(startupRead)await startupRead;
 if(opening!==libraryNavigationGeneration||!privateDisplaySame(display))return;
 if(current){if(!await refreshChosenAssistant(display,()=>opening===libraryNavigationGeneration))return;}else await hydrateCurrentStartup();
 if(opening!==libraryNavigationGeneration||!privateDisplaySame(display))return;
 const owner=libraryOwner();if(!owner){openDialog('Library').textContent='No library is available for this Assistant.';return;}
 const intent=libraryIntentOwner(owner);if(!intent){openDialog('Library').textContent='Your Library context is not ready. Try again shortly.';return;}libraryIntent=intent;
 try{
  while(intent.attempts<3&&await waitLibraryIntent(intent)){
   const panel=openDialog('Library');panel.textContent='Loading your Library…';
   if(!libraryIntentReady(intent))continue;
   intent.covered=false;intent.attempts++;
   const request=new AbortController();intent.request=request;const timeout=setTimeout(()=>request.abort(),Math.max(0,intent.deadline-performance.now()));let value;
   try{value=await api('/api/runtime/v1/daily-library?assistantId='+encodeURIComponent(owner.assistantId)+'&relationshipId='+encodeURIComponent(owner.relationshipId),{signal:request.signal});}finally{clearTimeout(timeout);if(intent.request===request)intent.request=null;}
   if(!libraryIntentSame(intent))return;
   if(!libraryIntentReady(intent)||!$('workspace-dialog').open){value=null;if(intent.covered)continue;return;}
  const page=value?.page,recovery=value?.recovery;
  if(value?.assistantId!==owner.assistantId||value.relationshipId!==owner.relationshipId||recovery?.currency!=='current'||recovery.cleanupPending!==false||!Number.isSafeInteger(recovery.epoch)||recovery.epoch<0||recovery.relationshipRevision!==owner.relationshipRevision||!Array.isArray(value.memories)||!page||page.maxRecords!==200||page.maxBytes!==262144||page.returnedCount!==value.memories.length||!Number.isSafeInteger(page.totalCount)||page.totalCount<page.returnedCount||page.returnedCount>200||typeof page.truncated!=='boolean'||new TextEncoder().encode(JSON.stringify(value)).byteLength>262144||!value.memories.every(m=>m&&typeof m.id==='string'&&m.assistantId===owner.assistantId&&typeof m.content==='string'&&m.lifecycle&&typeof m.lifecycle==='object'&&!Array.isArray(m.lifecycle)&&m.provenance&&typeof m.provenance==='object'&&!Array.isArray(m.provenance)&&typeof m.createdAt==='string'))throw Error('Library source changed');
  panel.replaceChildren();const list=document.createElement('ul');list.className='daily-library-records';
  for(const record of value.memories){const item=document.createElement('li'),text=document.createElement('p'),state=document.createElement('small');text.textContent=record.lifecycle.contentRemoved===true?'Content removed.':record.content;state.textContent=typeof record.lifecycle.status==='string'?record.lifecycle.status:'Saved memory';item.append(text,state);list.append(item);}
  const header=document.createElement('div'),heading=document.createElement('h3');
  header.className='library-heading';
  heading.textContent='Saved memories';
  header.append(heading,button('Refresh Library',requestLibraryRefresh));panel.append(header);
  if(!value.memories.length){const empty=document.createElement('p');empty.textContent='No saved memories yet.';panel.append(empty);}else panel.append(list);
  if(page.truncated){const more=document.createElement('p');more.textContent='Showing the first '+page.returnedCount+' of '+page.totalCount+' memories.';panel.append(more);}
  // A Library read never grants edit access. Only the current user can
  // inspect their records, and editing still requires the separate checks.
  if(display.envelope.impersonating!==false)return;
  $('settings-resources').hidden=false;
  const controls=librarySection(panel,value.memories.length?'Manage saved memories':'Cleanup history');
  if(!await mountLibraryMemoryControls(controls,value,intent,()=>list.remove()))controls.remove();
  if(!libraryIntentReady(intent)||!$('workspace-dialog').open)return;
  learningOutcomes=installDailyLearningOutcomes({anchor:librarySection(panel,'Learning outcomes'),api,capture:captureDailySetupOwner,isCurrentOwner:owner=>$('workspace-dialog').open&&$('dialog-title').textContent==='Library'&&dailySetupOwnerCurrent(owner)});
  autonomyReview=installAutonomySettings({anchor:librarySection(panel,'Return briefing'),api,capture:captureDailySetupOwner,isCurrentOwner:owner=>$('workspace-dialog').open&&$('dialog-title').textContent==='Library'&&dailySetupOwnerCurrent(owner),authentication:auth,controller:contextOwner,projection:window.lifestreamShellScope});

   libraryIntent=null;return;
  }
  if(libraryIntent===intent&&libraryIntentReady(intent)){const panel=openDialog('Library');panel.textContent='Your Library connection changed. Try again.';panel.append(button('Retry',showLibrary));}
 }catch(error){if(!libraryIntentReady(intent)||!$('workspace-dialog').open)return;const panel=$('dialog-content');panel.replaceChildren();
  if(error?.status===403){panel.textContent='No library is available for this Assistant.';return;}
  const message=document.createElement('p');message.textContent=error?.status===503?'Your Library is being updated. Try again shortly.':error?.status===409?'Your Library context changed. Refresh to continue.':'Your Library could not be loaded. Try again.';panel.append(message,button('Retry',requestLibraryRefresh));if(error?.status===503&&display.envelope.impersonating===false)await mountLibraryMemoryControls(panel,null,intent);}
 finally{if(libraryIntent===intent)libraryIntent=null;}
}
$('open-library').onclick=run(requestLibraryRefresh);
const themeLabel=document.createElement('label');themeLabel.textContent='Theme';const themeSelect=document.createElement('select');for(const value of ['system','light','dark']){const option=document.createElement('option');option.value=value;option.textContent=value[0].toUpperCase()+value.slice(1);themeSelect.append(option);}themeLabel.append(themeSelect);$('settings-theme').append(themeLabel);themeSelect.onchange=()=>{const state=shell.preferences.snapshot(),next={...state.values,theme:themeSelect.value},result=shell.preferences.update(next,state.generation);if(result.accepted){document.documentElement.dataset.theme=result.values.theme;paneLayout.refresh();}};
function readDailySettingsScope(){
 const b=privateDisplayBinding(),c=context(),projection=window.lifestreamShellScope?.readBindingMetadata();if(!b)return null;
 return {principalId:b.session.principalId,sessionId:b.session.sessionId,userContext:b.envelope,assistantId:c?.assistantId??null,profileId:c?.profileId??null,profileRevision:c?.profileRevision??null,relationshipId:c?.relationship?.relationshipId??null,relationshipUserId:c?.relationship?.userId??null,scopeFence:b.epoch,endpointRef:projection?.endpointId??null,endpointRevision:projection?.endpointRevision??null,contextGeneration:projection?.sessionRevision??null};
}
const settingsDialog=$('native-settings-dialog');
const accountSaving=installAccountSaving({
 root:$('settings-saving'),dialog:settingsDialog,api,capture:privateDisplayBinding,current:privateDisplaySame
});
// Saved research is an explicit, read-only current-self view, not conversation memory.
function retireResearch(){if(!researchView)return;const view=researchView;researchView=null;view.request?.abort();clearTimeout(view.expiry);view.panel.replaceChildren();}
function researchOwner(){const owner=libraryOwner(),c=context();return owner&&window.lifestreamAuth===auth&&window.lifestreamUserContext===contextOwner&&c.relationship.status==='active'&&owner.binding.envelope.impersonating===false&&owner.binding.envelope.context.actorId===owner.binding.envelope.context.effectiveUserId&&c.relationship.userId===owner.binding.session.principalId?owner:null;}
function researchCurrent(view){return researchView===view&&$('workspace-dialog').open&&$('dialog-title').textContent==='Saved research'&&!!researchOwner()&&libraryOwnerSame(view.owner);}
function researchDate(value){return typeof value==='number'&&Number.isFinite(value)&&Math.abs(value)<=8640000000000000?new Date(value).toISOString():'Unknown';}
function researchText(parent,tag,text){const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;}
function researchSource(parent,source){if(!source||typeof source.title!=='string'||typeof source.url!=='string'||source.url.length>2048)return;let url;try{url=new URL(source.url);if(url.protocol!=='https:'||url.username||url.password)return;}catch{return;}const row=researchText(parent,'li',''),link=researchText(row,'a',source.title);link.href=source.url;link.target='_blank';link.rel='noopener noreferrer';researchText(row,'span',` - ${source.publisher??''} - ${source.locator??''} - Retrieved ${researchDate(source.retrievedAt)} - Checked ${researchDate(source.checkedAt)}`);}
function renderResearchTopic(parent,record){
 const topic=record.topic;researchText(parent,'h3',topic.title);researchText(parent,'p',`Edition / jurisdiction: ${[topic.edition,topic.jurisdiction].filter(Boolean).join(' / ')||'Not specified'} - Revision ${record.revision}`);
 if(record.status==='historical')researchText(parent,'p',`Historical selection: ${researchDate(record.historicalAt)}. This is saved evidence, not a new verification.`);
 for(const [status,label] of [['current','Current checked claims'],['historical','Historical facts'],['conflict','Conflicting evidence']]){const claims=record.claims.filter(c=>c.status===status);if(!claims.length)continue;
  researchText(parent,'h4',label);for(const claim of claims){
   researchText(parent,'p',claim.statement);researchText(parent,'p',`As of ${researchDate(claim.asOf)} - Checked ${researchDate(claim.checkedAt)}${claim.uncertainty?' - '+claim.uncertainty:''}${claim.effectiveFrom!=null?' - Effective from '+researchDate(claim.effectiveFrom):''}${claim.effectiveUntil!=null?' - Effective until '+researchDate(claim.effectiveUntil):''}`);const list=document.createElement('ul');list.setAttribute('aria-label','Sources for this claim');for(const source of claim.sources??[])researchSource(list,source);if(list.children.length)parent.append(list);
  }
 }
 researchText(parent,'h4','Coverage and gaps');
 const coverage=record.coverage;if(coverage){const label=coverage.status==='complete'?'Complete coverage for this interval only':coverage.status==='partial'?'Partial interval coverage':'Coverage unknown';researchText(parent,'p',`${label} - From ${researchDate(coverage.from)} to ${researchDate(coverage.through)} - Checked through ${researchDate(coverage.checkedThrough)}${coverage.reason?' - '+coverage.reason:''}`);}
 for(const gap of Array.isArray(record.gaps)?record.gaps:[])if(typeof gap==='string')researchText(parent,'p',gap);
 if(!record.checks.length)researchText(parent,'p','No coverage check available.');for(const check of record.checks)researchText(parent,'p',`${check.status==='complete'?'Complete check':check.status==='partial'?'Partial coverage':'Check denied'} - Requested ${researchDate(check.from)} to ${researchDate(check.through)} - Checked through ${researchDate(check.checkedThrough)} - Completed ${researchDate(check.completedAt)}${check.reason?' - '+check.reason:''}`);if(record.hasMore)researchText(parent,'p','Additional claims are not shown.');if(!record.claims.length)researchText(parent,'p','No currently permitted claims.');
}
async function loadResearch(view,query='',topicId=null){
 if(!researchCurrent(view))return;view.request?.abort();clearTimeout(view.expiry);if(!topicId)view.query=query;const request=new AbortController();view.request=request;view.results.replaceChildren();researchText(view.results,'p','Loading saved research...');const path='/api/runtime/v1/assistants/'+encodeURIComponent(view.owner.assistantId)+'/research'+(topicId?'/'+encodeURIComponent(topicId):'');const params=new URLSearchParams({relationshipId:view.owner.relationshipId});if(query)params.set('q',query);const historicalAt=view.historicalDate?Date.parse(view.historicalDate+'T00:00:00Z'):null;if(view.historicalDate)params.set('historicalAt',view.historicalDate);
 try{
  const value=await api(path+'?'+params,{signal:request.signal,cache:'no-store'});if(!researchCurrent(view)||view.request!==request)return;view.results.replaceChildren();if(value?.schemaVersion!=='1.0.0'||!Array.isArray(value.topics)||historicalAt!==null&&(value.selection?.status!=='historical'||value.selection.historicalAt!==historicalAt)||historicalAt===null&&value.selection&&(value.selection.status!=='current'||value.selection.historicalAt!==null))throw Error('Invalid research view');if(historicalAt!==null)researchText(view.results,'p',`Saved research as of ${researchDate(historicalAt)} (UTC). No new lookup or verification.`);const records=value.topics.filter(r=> (historicalAt!==null?r?.status==='historical'&&r.historicalAt===historicalAt:!r?.status||r.status==='current')&&r?.topic&&typeof r.topic.title==='string'&&/^[a-f0-9]{64}$/.test(r.topic.topicId)&&Array.isArray(r.claims)&&Array.isArray(r.checks)&&(!topicId||r.topic.topicId===topicId));if(!records.length)researchText(view.results,'p','No saved research is available in this scope.');for(const record of records){
   if(topicId){view.results.append(button('Back to topics',()=>loadResearch(view,view.query)));const now=Date.now(),claims=record.claims.filter(c=>(historicalAt===null||c.status==='historical'||c.status==='conflict')&&(!Number.isFinite(c.serveUntil)||c.serveUntil>now));renderResearchTopic(view.results,{...record,claims});const expiry=Math.min(...claims.map(c=>Number.isFinite(c.serveUntil)?c.serveUntil:Infinity));
    if(Number.isFinite(expiry))view.expiry=setTimeout(()=>{if(researchCurrent(view)){view.results.replaceChildren();researchText(view.results,'p','Saved research may have expired. Search again for an authorized view.');}},Math.min(2147483647,Math.max(0,expiry-now)));
   }else{const {topicId:id,title}=record.topic,heading=researchText(view.results,'h3','');heading.append(button(title,()=>loadResearch(view,'',id)));researchText(view.results,'p',`Edition / jurisdiction: ${[record.topic.edition,record.topic.jurisdiction].filter(Boolean).join(' / ')||'Not specified'}`);}
  }
 }catch{if(researchCurrent(view)&&view.request===request){view.results.replaceChildren();researchText(view.results,'p','Saved research is unavailable. Search again to retry.');}}finally{if(view.request===request)view.request=null;}
}
function openLibraryDetail(title){
 const panel=openDialog(title);
 const header=document.createElement('div'),heading=document.createElement('h3');
 header.className='library-heading';
 heading.textContent=title;
 const back=button('Back to Library',requestLibraryRefresh);
 header.append(heading,back);panel.append(header);
 $('settings-library').scrollTop=0;
 back.focus({preventScroll:true});
 return panel;
}
const openResearch=()=>{
 const owner=researchOwner();if(!owner||!settingsDialog.open||settingsTab!=='library')return;const panel=openLibraryDetail('Saved research'),form=document.createElement('form'),label=researchText(form,'label','Search saved research'),input=document.createElement('input');input.type='search';input.maxLength=128;label.append(input);const dateLabel=researchText(form,'label','Historical date (UTC; leave blank for current)'),dateInput=document.createElement('input');dateInput.type='date';dateInput.min='1970-01-01';dateInput.max=new Date().toISOString().slice(0,10);dateLabel.append(dateInput);const submit=researchText(form,'button','Search');submit.type='submit';const results=document.createElement('section');results.setAttribute('aria-live','polite');panel.append(form,results);const view={owner,panel,results,request:null,query:'',historicalDate:''};researchView=view;
 dateInput.oninput=dateInput.onchange=()=>{view.request?.abort();view.request=null;clearTimeout(view.expiry);results.replaceChildren();researchText(results,'p','Choose Search to apply the date selection.');};
 form.onsubmit=event=>{event.preventDefault();if(new TextEncoder().encode(input.value.trim()).length>128){view.request?.abort();view.request=null;clearTimeout(view.expiry);results.replaceChildren();researchText(results,'p','Search must be at most 128 UTF-8 bytes.');return;}if(dateInput.value&&(!/^\d{4}-\d{2}-\d{2}$/.test(dateInput.value)||!Number.isFinite(Date.parse(dateInput.value+'T00:00:00Z'))||dateInput.value<dateInput.min||dateInput.value>dateInput.max))return;view.historicalDate=dateInput.value;void loadResearch(view,input.value.trim());};void loadResearch(view);
};
const savedResearchButton=button('Saved research',()=>getSettingsDraftCoordinator().requestNavigation({from:'library',to:'research',proceed:openResearch}));$('settings-resources').append(savedResearchButton);savedResearchButton.hidden=!researchOwner();
function discoveryReviewOwner(){const owner=researchOwner(),captured=captureDailySetupOwner();return owner&&captured?.relationship?.status==='active'&&captured.principalId===captured.effectiveUserId&&captured.relationship.userId===captured.principalId?captured:null;}
function retireDiscoveryReview(){const view=discoveryReviewView;discoveryReviewView=null;view?.review.retire();}
function discoveryReviewCurrent(owner){return !!discoveryReviewOwner()&&dailySetupOwnerCurrent(owner)&&$('workspace-dialog').open&&$('dialog-title').textContent==='Discovery review';}
function openDiscoveryReview(){
 const owner=discoveryReviewOwner();if(!owner||!settingsDialog.open||settingsTab!=='library')return;
 const panel=openLibraryDetail('Discovery review');
 discoveryReviewView={owner,review:mountDiscoveryReview({panel,api,owner,isCurrent:()=>discoveryReviewCurrent(owner)})};
}
const discoveryReviewButton=button('Discovery review',()=>getSettingsDraftCoordinator().requestNavigation({from:'library',to:'discovery-review',proceed:openDiscoveryReview}));
$('settings-resources').append(discoveryReviewButton);
function checkDiscoveryReviewScope(){discoveryReviewButton.hidden=!discoveryReviewOwner();if(discoveryReviewView&&!discoveryReviewCurrent(discoveryReviewView.owner))closeDialog();}
contextOwner.subscribeScope(checkDiscoveryReviewScope);
for(const event of ['lifestream-auth','lifestream-user-context','lifestream-assistant','lifestream-relationship','lifestream-effective-subject','lifestream-audience','lifestream-shell-scope','lifestream-session-context','lifestream-session-projection-invalidated'])window.addEventListener(event,checkDiscoveryReviewScope);
window.addEventListener('lifestream-setup-facts',()=>{if(discoveryReviewView)closeDialog();checkDiscoveryReviewScope();});
document.addEventListener('visibilitychange',checkDiscoveryReviewScope);
window.addEventListener('pagehide',retireDiscoveryReview);
$('workspace-dialog').addEventListener('close',()=>{if(!$('workspace-dialog').open)retireDiscoveryReview();});
checkDiscoveryReviewScope();
contextOwner.subscribeScope(()=>{if(researchView&&!researchCurrent(researchView))closeDialog();savedResearchButton.hidden=!researchOwner();});
for(const event of ['lifestream-auth','lifestream-user-context','lifestream-assistant','lifestream-relationship','lifestream-effective-subject','lifestream-audience','lifestream-shell-scope'])window.addEventListener(event,()=>{if(researchView&&!researchCurrent(researchView))closeDialog();savedResearchButton.hidden=!researchOwner();});
document.addEventListener('visibilitychange',()=>{if(document.hidden&&researchView)closeDialog();savedResearchButton.hidden=!researchOwner();});window.addEventListener('pagehide',retireResearch);$('workspace-dialog').addEventListener('close',()=>{if(!$('workspace-dialog').open)retireResearch();});

const settingsTabs=[...settingsDialog.querySelectorAll('[role="tab"]')];
const openSettingsContent={assistants:showAssistants,library:$('open-library').onclick};
let settingsTab='general';
function selectSettingsTab(name){
 settingsTabRevision++;
 settingsTab=name;
 for(const tab of settingsTabs){
  const active=tab.id==='open-'+name;
  tab.tabIndex=active?0:-1;
  tab.setAttribute('aria-selected',String(active));
  $(tab.getAttribute('aria-controls')).hidden=!active;
 }
 $('settings-resources').hidden=true;
 $('settings-tab-status').hidden=true;
}
async function changeSettingsTab(name){
 if(!settingsDialog.open||settingsTab===name)return false;
 const previous=settingsTabRevision;
 let load;
 const accepted=await getSettingsDraftCoordinator().requestNavigation({
  from:settingsTab==='general'?'settings':settingsTab,to:name==='general'?'settings':name,
  proceed:()=>{
   if(previous!==settingsTabRevision||!settingsDialog.open)return;
   closeDialog(false,true);
   selectSettingsTab(name);
   $('open-'+name).focus({preventScroll:true});
   if(name==='general')return;
   const status=$('settings-tab-status'),panel=$('settings-'+name);
   status.hidden=false;
   if(!privateDisplayBinding()){status.textContent='Resume private chats to open this section.';return;}
   const ticket=settingsTabRevision;
   status.textContent='Loading…';
   panel.scrollTop=0;
   panel.append($('workspace-dialog'));
   load=Promise.resolve(openSettingsContent[name]()).then(()=>{
    if(ticket!==settingsTabRevision||!settingsDialog.open)return;
    if(!$('workspace-dialog').open)status.textContent='This section is unavailable. Check your connection and try again.';
    else if(panel.contains(document.activeElement))$('open-'+name).focus({preventScroll:true});
   });
  }
 });
 if(accepted)await load;
 return accepted;
}
for(const tab of settingsTabs){
 tab.onclick=()=>changeSettingsTab(tab.id.slice(5));
 tab.onkeydown=event=>{
  const index=settingsTabs.indexOf(tab),size=settingsTabs.length;
  const next={ArrowLeft:(index+size-1)%size,ArrowRight:(index+1)%size,Home:0,End:size-1}[event.key];
  if(next===undefined)return;
  event.preventDefault();settingsTabs[next].click();
 };
}
settingsDialog.addEventListener('close',()=>{
 if(settingsDialog.open)return;
 if(settingsDialog.contains($('workspace-dialog')))closeDialog(false,true);
 selectSettingsTab('general');
 $('settings-general').scrollTop=0;
 $('settings-advanced').open=false;
 $('settings-withdrawal').open=false;
});
// Preserve the popover's outside/Escape dismissal after removing duplicate
// session controls. Privacy decisions remain in the audience owner.
const sessionMenu=$('session-menu');
document.addEventListener('pointerdown',event=>{if(!sessionMenu.contains(event.target))sessionMenu.open=false;});
sessionMenu.addEventListener('keydown',event=>{
 if(event.key==='Escape'&&sessionMenu.open){event.preventDefault();sessionMenu.open=false;sessionMenu.querySelector('summary').focus();}
});
async function openReplyPreferencesSettings(intent){const captured=captureDailySetupOwner();if(!captured?.relationship||captured.relationship.status!=='active'||intent?.isCurrent?.()!==true)return false;const panel=openDialog('Reply preferences'),owner=installDailyReplyPreferences({anchor:panel,api,capture:captureDailySetupOwner,isCurrentOwner:o=>$('workspace-dialog').open&&$('dialog-title').textContent==='Reply preferences'&&dailySetupOwnerCurrent(o),authentication:auth,controller:contextOwner,dialog:$('workspace-dialog'),draftCoordinator:getSettingsDraftCoordinator()});assistantAccessOwners.push(owner);if(!await owner.open(intent)||!dailySetupOwnerCurrent(captured)||intent.isCurrent()!==true)return false;settingsDialog.close();owner.focus();return true;}
async function openDiscoveryPolicySettings(intent){const captured=captureDailySetupOwner();if(!captured?.relationship||captured.relationship.status!=='active'||intent?.isCurrent?.()!==true)return false;const panel=openDialog('Discovery policy'),owner=installDailyDiscoveryPolicy({anchor:panel,api,capture:captureDailySetupOwner,isCurrentOwner:o=>$('workspace-dialog').open&&$('dialog-title').textContent==='Discovery policy'&&dailySetupOwnerCurrent(o),authentication:auth,controller:contextOwner,dialog:$('workspace-dialog'),draftCoordinator:getSettingsDraftCoordinator()});assistantAccessOwners.push(owner);if(!await owner.open(intent)||!dailySetupOwnerCurrent(captured)||intent.isCurrent()!==true)return false;settingsDialog.close();owner.focus();return true;}

async function openVoiceCandidateSettings(intent){const binding=privateDisplayBinding(),chosen=context();if(!binding||!chosen||intent?.isCurrent?.()!==true)return false;await $('open-assistants').onclick();if(!privateDisplaySame(binding)||context()?.assistantId!==chosen.assistantId||context()?.profileId!==chosen.profileId||context()?.profileRevision!==chosen.profileRevision||intent.isCurrent()!==true)return false;const owner=voiceCandidateOwners.get(chosen.assistantId);if(!owner||!await owner.open(intent)||!privateDisplaySame(binding)||context()?.assistantId!==chosen.assistantId||context()?.profileId!==chosen.profileId||context()?.profileRevision!==chosen.profileRevision||intent.isCurrent()!==true||voiceCandidateOwners.get(chosen.assistantId)!==owner)return false;owner.focus();return true;}

const quickSettings={
 initiative:()=>initiativeControls,initiativePolicy:()=>initiativeControls?.policy,memoryJobRetry:()=>memoryJobRetry,
 learning:()=>learningPolicy,memory:()=>memoryPolicy
};
const openRelated=async name=>{
 const actual=quickSettings[name]?.();
 const route=settingsMigrations.find(item=>item.name===name),before=readDailySettingsScope();
 if(!route||!before||!await requestCloseWorkspace())return false;
 const same=()=>!!privateDisplayBinding()&&readDailySettingsScope()?.userContext===before.userContext&&
   readDailySettingsScope()?.assistantId===before.assistantId&&settingsDialog.open;
 if(!same())return false;
 if(actual){
  $('settings-advanced').open=true;
  return actual.open({isCurrent:same});
 }
 if(!settingsNavigation.search.snapshot().authenticated&&!await settingsNavigation.search.refresh())return false;
 return same()&&settingsNavigation.search.openFamily(route.family,route.destination);
};
workflow=createSettingsWorkflows({read:readDailySettingsScope,api,context,openDialog,closeDialog,
 coordinator:getSettingsDraftCoordinator(),refreshWorkspace:async()=>{closeDialog();await hydrateCurrentStartup();},
 actions:{open:openRelated,skipSetup:()=>{setupChecklist.skip('relationship');closeDialog();},
  identity:(anchor,id,owner)=>{
   const selected=privateDisplayBinding();
   const profile=installDailyAssistantProfileEditor({anchor,targetAssistantId:id,api:owner.api,
    capture:privateDisplayBinding,isCurrentOwner:captured=>owner.current()&&privateDisplaySame(selected)&&privateDisplaySame(captured),
    authentication:auth,controller:contextOwner,dialog:$('workspace-dialog'),draftCoordinator:getSettingsDraftCoordinator(),
    captureActivation:()=>captureSelectedProfileActivation(id,selected),onSaved:()=>owner.done('Saved.')});
   return ()=>profile.dispose();
  },
  roles:owner=>mountRoles(owner,contextOwner),
  notifications:()=>({output:null,alertAnchor:null}),
  stopOpenings:signal=>room.suspendInitiativeForScope(captureDailySetupOwner(),signal)
 }});
settingsNavigation=installDailySettingsNavigation({dialog:settingsDialog,anchor:document.querySelector('[data-daily-settings-host]'),api,scope:readDailySettingsScope,
 prepareOpen:()=>{const viewer=privateDisplayBinding()?.envelope;settingsDialog.querySelector('.settings-admin').hidden=viewer?.impersonating!==false||viewer.actor?.systemAdministrator!==true;memoryJobRetry?.invalidate();memoryPolicy?.invalidate();learningPolicy?.invalidate();initiativeControls?.invalidate();closeNavigation();retireLibraryIntent();themeSelect.value=shell.preferences.snapshot().values.theme;},
 requestNavigation:request=>getSettingsDraftCoordinator().requestNavigation(request),
 onOpen:()=>{void accountSaving.refresh();memoryJobRetry?.refreshControls();memoryPolicy?.refreshControls();learningPolicy?.refreshControls();initiativeControls?.refreshControls();},
 owners:{
  replyPreferences:{label:'Reply preferences',state:'supported',available:()=>{const o=captureDailySetupOwner();return !!o?.relationship&&o.relationship.status==='active'&&o.relationship.userId===o.effectiveUserId;},open:openReplyPreferencesSettings},
  discoveryPolicy:{label:'Discovery policy',state:'supported',available:()=>{const o=captureDailySetupOwner();return !!o?.relationship&&o.relationship.status==='active'&&o.relationship.userId===o.effectiveUserId;},open:openDiscoveryPolicySettings},
  voiceCandidates:{label:'Voice candidates and activation',state:'supported',available:()=>!!privateDisplayBinding()&&!!context(),open:openVoiceCandidateSettings},
  memoryJobRetry:{label:'Memory processing recovery',state:'limited',available:()=>memoryJobRetry?.available()===true,open:intent=>memoryJobRetry?.open(intent)??false},
  initiativePolicy:{label:'Initiative preferences',state:'limited',available:()=>initiativeControls?.policy?.available()===true,open:intent=>initiativeControls?.policy?.open(intent)??false},
  initiative:{label:'Session Initiative & attention',state:'limited',available:()=>initiativeControls?.available()===true,open:intent=>initiativeControls?.open(intent)??false},
  learning:{label:'Learning mode',state:'limited',available:()=>learningPolicy?.available()===true,open:intent=>learningPolicy?.open(intent)??false},
  memory:{label:'Automatic memory mode',state:'limited',available:()=>memoryPolicy?.available()===true,open:intent=>memoryPolicy?.open(intent)??false},
  account:{available:()=>!!privateDisplayBinding()&&!!document.querySelector('[data-daily-auth-host]')?.isConnected,open:()=>{settingsDialog.close();$('open-account').onclick();}},
  session:{available:()=>!!privateDisplayBinding()&&!!window.lifestreamShellScope?.readBindingMetadata()&&$('session-context-panel')?.isConnected===true&&!$('session-context-panel').hidden&&!$('session-audience').disabled,open:()=>{$('session-context-panel').scrollIntoView({block:'nearest'});$('session-audience').focus();}},
  camera:{label:'Appearance and camera',available:()=>!!privateDisplayBinding()&&!!context(),open:intent=>{
   if(!intent.isCurrent())return false;
   $('appearance-settings').onclick();
   const destination=$('dialog-content');
   if(!$('workspace-dialog').open||$('dialog-title').textContent!=='Appearance'){
    openDialog('Appearance and camera').append(document.createTextNode('Appearance choices require a compatible presentation package.'));
   }
   const controls=button('Review camera consent',async()=>{
    if(!presenceBridge?.available()||!privateDisplayBinding())return;
    closeDialog();$('settings-advanced').open=true;
    await presenceBridge.open({isCurrent:()=>settingsDialog.open&&!!privateDisplayBinding()});
   });
   controls.disabled=!presenceBridge?.available();
   const note=document.createElement('p');
   note.textContent=controls.disabled?'This endpoint has no eligible camera setup. Appearance choices require no camera.':
    'Camera consent is separate. Reviewing it does not start capture.';
   destination.append(note,controls);
   return true;
  }},
  conversation:{available:()=>!!privateDisplayBinding()&&!!context()&&$('room-message')?.isConnected===true&&!$('room-message').disabled,open:()=>{settingsDialog.close();showConversation();}},
  ...workflow.owners
 }});
function captureDailySetupOwner(){
 const binding=privateDisplayBinding(),c=context(),projection=window.lifestreamShellScope,metadata=projection?.readBindingMetadata();
 if(!binding||!metadata||metadata.principalId!==binding.session.principalId||metadata.effectiveUserId!==binding.envelope.context.effectiveUserId)return null;
 const uc=binding.envelope.context,r=c?.relationship;
 return {binding,projection,principalId:metadata.principalId,sessionId:binding.session.sessionId,effectiveUserId:metadata.effectiveUserId,endpointId:metadata.endpointId,endpointRevision:metadata.endpointRevision,sessionRevision:metadata.sessionRevision,assistantId:c?.assistantId??null,profileId:c?.profileId??null,profileRevision:c?.profileRevision??null,relationship:r?{id:r.relationshipId,revision:r.revision,status:r.status,userId:r.userId}:null,contextRef:binding.envelope.contextRef,contextGeneration:uc.generation,authorityRevision:uc.authorityRevision,epoch:binding.epoch};
}
function dailySetupOwnerCurrent(owner){const next=captureDailySetupOwner();return !!next&&privateDisplaySame(owner.binding)&&owner.projection===next.projection&&['principalId','sessionId','effectiveUserId','endpointId','endpointRevision','sessionRevision','assistantId','profileId','profileRevision','contextRef','contextGeneration','authorityRevision','epoch'].every(key=>owner[key]===next[key])&&JSON.stringify(owner.relationship)===JSON.stringify(next.relationship);}
function readDailySetupScope(){const owner=captureDailySetupOwner(),selected=readDailySettingsScope();return owner&&selected?{...selected,profileId:owner.profileId,profileRevision:owner.profileRevision,endpointRevision:owner.endpointRevision}:null;}
const setupFacts=createDailySetupFactsReader({capture:captureDailySetupOwner,isCurrentOwner:dailySetupOwnerCurrent,api,admitProducer:admitUnifiedDesktopProducer,readRelationshipFact:intent=>relationshipSetup.readFact(intent)});
const relationshipAnchor=document.createElement('section');document.querySelector('[data-daily-settings-host]').append(relationshipAnchor);
relationshipSetup=installDailyRelationshipSetupNavigation({anchor:relationshipAnchor,api,capture:()=>settingsDialog.open?captureDailySetupOwner():null,isCurrentOwner:owner=>settingsDialog.open&&dailySetupOwnerCurrent(owner),requestNavigation:request=>getSettingsDraftCoordinator().requestNavigation(request),navigateConversation:intent=>settingsNavigation.destination('conversation','family-24').open(intent),onChanged:()=>{window.dispatchEvent(new Event('lifestream-setup-facts'));void hydrateCurrentStartup();}});
const presenceAnchor=document.createElement('section');presenceAnchor.setAttribute('aria-label','Camera setup availability');document.querySelector('[data-daily-settings-host]').append(presenceAnchor);
presenceBridge=installDailyPresenceOwnerBridge({anchor:presenceAnchor,api,context,enableActions:true,capture:()=>settingsDialog.open?captureDailySetupOwner():null,isCurrentOwner:owner=>settingsDialog.open&&dailySetupOwnerCurrent(owner),requestNavigation:request=>getSettingsDraftCoordinator().requestNavigation(request),navigateConversation:intent=>settingsNavigation.destination('conversation','family-24').open(intent),onAvailabilityChanged:()=>{const state=settingsNavigation.search.snapshot();if(state.authenticated)settingsNavigation.search.search(state.query);}});
const memoryJobRetryAnchor=document.createElement('section');document.querySelector('[data-daily-settings-host]').append(memoryJobRetryAnchor);
memoryJobRetryAnchor.textContent='Memory processing recovery is waiting for the current session owner.';
const memoryJobRetryReady=Promise.resolve(memoryProjectionReady).then(projection=>{
 if(closed||!memoryJobRetryAnchor.isConnected)return false;
 if(!memoryProjectionReady||memoryProjectionReady!==window.lifestreamShellScopeReady||!projection||projection!==window.lifestreamShellScope){memoryJobRetryAnchor.textContent='Memory processing recovery is unavailable in this session.';return false;}
 memoryJobRetryAnchor.replaceChildren();
 memoryJobRetry=installDailyMemoryJobRetry({anchor:memoryJobRetryAnchor,api,authentication:auth,controller:contextOwner,projection,capture:()=>settingsDialog.open?captureDailySetupOwner():null,isCurrentOwner:owner=>settingsDialog.open&&dailySetupOwnerCurrent(owner),draftCoordinator:getSettingsDraftCoordinator()});
 const directory=settingsNavigation?.search,state=directory?.snapshot();if(settingsDialog.open&&state?.authenticated)directory.search(state.query);
 return true;
}).catch(()=>{if(!closed&&memoryJobRetryAnchor.isConnected)memoryJobRetryAnchor.textContent='Memory processing recovery is unavailable in this session.';return false;});
settingsDialog.addEventListener('close',()=>memoryJobRetry?.invalidate());
const initiativeAnchor=document.createElement('section');document.querySelector('[data-daily-settings-host]').append(initiativeAnchor);
initiativeAnchor.textContent='Session attention controls are waiting for the current session owner.';
const initiativeControlsReady=Promise.resolve(memoryProjectionReady).then(projection=>{
 if(closed||!initiativeAnchor.isConnected)return false;
 if(!memoryProjectionReady||memoryProjectionReady!==window.lifestreamShellScopeReady||!projection||projection!==window.lifestreamShellScope){initiativeAnchor.textContent='Session attention controls are unavailable in this session.';return false;}
 initiativeAnchor.replaceChildren();
 const ports={anchor:initiativeAnchor,api,room,authentication:auth,controller:contextOwner,projection,capture:()=>settingsDialog.open?captureDailySetupOwner():null,isCurrentOwner:owner=>settingsDialog.open&&dailySetupOwnerCurrent(owner),draftCoordinator:getSettingsDraftCoordinator()};
 const attention=installDailyInitiativeControls(ports),policy=installDailyInitiativePolicy(ports);
 initiativeControls={...attention,policy,invalidate(){attention.invalidate();policy.invalidate();},refreshControls(){attention.refreshControls();policy.refreshControls();},dispose(){attention.dispose();policy.dispose();}};
 const directory=settingsNavigation?.search,state=directory?.snapshot();if(settingsDialog.open&&state?.authenticated)directory.search(state.query);
 return true;
}).catch(()=>{if(!closed&&initiativeAnchor.isConnected)initiativeAnchor.textContent='Session attention controls are unavailable in this session.';return false;});
settingsDialog.addEventListener('close',()=>initiativeControls?.invalidate());
const memoryAnchor=document.createElement('section');document.querySelector('[data-daily-settings-host]').append(memoryAnchor);
memoryAnchor.textContent='Automatic memory settings are waiting for the current session owner.';
const memoryPolicyReady=Promise.resolve(memoryProjectionReady).then(projection=>{
 if(closed||!memoryAnchor.isConnected)return false;
 if(!memoryProjectionReady||memoryProjectionReady!==window.lifestreamShellScopeReady||!projection||projection!==window.lifestreamShellScope){memoryAnchor.textContent='Automatic memory settings are unavailable in this session.';return false;}
 memoryAnchor.replaceChildren();
 memoryPolicy=installDailyMemoryPolicy({anchor:memoryAnchor,api,authentication:auth,controller:contextOwner,projection,capture:()=>settingsDialog.open?captureDailySetupOwner():null,isCurrentOwner:owner=>settingsDialog.open&&dailySetupOwnerCurrent(owner),draftCoordinator:getSettingsDraftCoordinator()});
 const directory=settingsNavigation?.search,state=directory?.snapshot();if(settingsDialog.open&&state?.authenticated)directory.search(state.query);
 return true;
}).catch(()=>{if(!closed&&memoryAnchor.isConnected)memoryAnchor.textContent='Automatic memory settings are unavailable in this session.';return false;});
for(const event of ['cancel','close'])settingsDialog.addEventListener(event,()=>{presenceBridge.invalidate();relationshipSetup.invalidate();});
settingsDialog.addEventListener('close',()=>{if(!settingsDialog.open)memoryPolicy?.invalidate();});
const learningAnchor=document.createElement('section');document.querySelector('[data-daily-settings-host]').append(learningAnchor);
learningAnchor.textContent='Learning settings are waiting for the current session owner.';
const learningPolicyReady=Promise.resolve(learningProjectionReady).then(projection=>{
 if(closed||!learningAnchor.isConnected)return false;
 if(!learningProjectionReady||learningProjectionReady!==window.lifestreamShellScopeReady||!projection||projection!==window.lifestreamShellScope){learningAnchor.textContent='Learning settings are unavailable in this session.';return false;}
 learningAnchor.replaceChildren();
 learningPolicy=installDailyLearningPolicy({anchor:learningAnchor,api,authentication:auth,controller:contextOwner,projection,capture:()=>settingsDialog.open?captureDailySetupOwner():null,isCurrentOwner:owner=>settingsDialog.open&&dailySetupOwnerCurrent(owner),draftCoordinator:getSettingsDraftCoordinator()});
 const directory=settingsNavigation?.search,state=directory?.snapshot();if(settingsDialog.open&&state?.authenticated)directory.search(state.query);
 return true;
}).catch(()=>{if(!closed&&learningAnchor.isConnected)learningAnchor.textContent='Learning settings are unavailable in this session.';return false;});
settingsDialog.addEventListener('close',()=>{if(!settingsDialog.open)learningPolicy?.invalidate();});
async function requestCloseSettings(){if(settingsDialog.contains($('workspace-dialog'))&&$('workspace-dialog').open)return requestCloseWorkspace();const accepted=await getSettingsDraftCoordinator().discardAndNavigate({from:'settings',proceed:()=>settingsDialog.close()});if(!accepted&&settingsDialog.open){let status=settingsDialog.querySelector('[data-dismiss-status]');if(!status){status=document.createElement('p');status.dataset.dismissStatus='';status.setAttribute('role','status');settingsDialog.append(status);}status.textContent='These edits cannot be discarded while a change is pending or unconfirmed. Review the current form.';}return accepted;}
settingsDialog.addEventListener('cancel',event=>{event.preventDefault();void requestCloseSettings();});
// A non-modal workspace embedded in Settings may consume the browser's
// close request. Route Escape through the same scoped draft guard once.
settingsDialog.addEventListener('keydown',event=>{
 if(event.key!=='Escape'||event.defaultPrevented||event.isComposing||event.keyCode===229)return;
 if(event.target?.closest?.('[role=listbox],[aria-expanded="true"][role=combobox]'))return;
 event.preventDefault();event.stopPropagation();
 void requestCloseSettings();
});
async function readCheckedSetupFacts(intent){const result=await setupFacts.readFacts(intent);if(!intent.isCurrent())return result;const account=result.facts.find(fact=>fact.id==='account'&&['complete','completed'].includes(fact.state));const camera=account?await presenceBridge.readFact(intent):{id:'camera',state:'unavailable',basis:'unavailable'};if(!intent.isCurrent())return {scopeKey:intent.scopeKey,facts:[]};return {scopeKey:result.scopeKey,facts:[...result.facts,camera]};}
setupChecklist=installDailySetupChecklist({anchor:document.querySelector('[data-daily-settings-host]'),scope:readDailySetupScope,readFacts:readCheckedSetupFacts,resolveDestination:id=>{if(id==='camera')return presenceBridge.destination('camera');if(id==='relationship')return relationshipSetup.destination(id);const route={account:['account','family-21'],device:['session','family-17'],privacy:['session','family-17'],conversation:['conversation','family-24']}[id];return route?settingsNavigation.destination(...route):null;}});
$('open-settings').onclick=()=>void settingsNavigation.open({refresh:false});
settingsDialog.querySelector('.settings-admin').onclick=run(async event=>{
 event.preventDefault();
 const original=readDailySettingsScope();
 if(!original?.userContext?.actor.systemAdministrator||original.userContext.impersonating)return;
 if(!settingsNavigation.search.snapshot().authenticated&&!await settingsNavigation.search.refresh())return;
 if(readDailySettingsScope()?.userContext!==original.userContext)return;
 await settingsNavigation.search.openFamily('family-30','people');
});
// Navigation shortcuts reuse the same draft and Settings owners as the dialog.
for(const destination of ['assistants','library']){
 $('nav-'+destination).onclick=run(async()=>{
  const envelope=contextOwner.read();
  if(!envelope)return;
  await settingsNavigation.open({refresh:false});
  if(!closed&&settingsDialog.open&&contextOwner.read()===envelope)await changeSettingsTab(destination);
 });
}
$('skip-navigation').onclick=event=>{
 event.preventDefault();
 if(paneLayout.read().mode!=='split')showNavigation();
 else if(!paneLayout.read().navigationExpanded)paneLayout.toggleNavigation();
 focusVisibleShellControl([$('new-chat'),$('close-nav'),$('open-nav')]);
};
$('skip-conversation').onclick=event=>{
 event.preventDefault();showConversation();
 focusVisibleShellControl([$('room-message'),$('show-activity'),$('open-nav'),$('choose-assistant')]);
};
$('skip-activity').onclick=event=>{
 event.preventDefault();closeNavigation();paneLayout.showActivity();
 focusVisibleShellControl([document.querySelector('[data-tab][aria-selected="true"]'),$('show-activity')]);
};
$('settings-advanced').addEventListener('toggle',()=>{
 if(!settingsDialog.open||!$('settings-advanced').open)return;
 void settingsNavigation.search.refresh();
 if(readDailySetupScope())void setupChecklist.refresh();
});
async function openSessionSetupSettings(){
 const authentication=auth.session,envelope=contextOwner?.read(),state=contextOwner?.readScopeState();
 if(!authentication||!envelope||state?.phase!=='ready'||state.busy!==false||envelope.context.actorId!==authentication.principalId||envelope.context.authenticatedSessionId!==authentication.sessionId)return;
 await settingsNavigation.open({refresh:false});
 if(auth.session!==authentication||contextOwner.read()!==envelope||contextOwner.readScopeState().phase!=='ready'||contextOwner.readScopeState().busy!==false||!settingsDialog.open)return;
 const panel=$('session-context-panel'),choice=$('session-audience');
 if(panel?.isConnected&&!panel.hidden&&choice&&!choice.disabled){panel.scrollIntoView({block:'nearest'});choice.focus();}
}
window.addEventListener('lifestream-open-session-settings',()=>void openSessionSetupSettings());
firstUse=installDailyFirstUse({anchor:$('daily-session-setup-prompt'),authentication:auth,controller:contextOwner,sessionSetup:window.lifestreamDailySessionSetup,isAdmitted:()=>!!captureDailySetupOwner(),openAccount:()=>$('open-account').onclick()});
$('appearance-settings').onclick=()=>{if(!privateDisplayBinding())return;const panel=openDialog('Appearance');if(!room.presentation.mountChoices(panel)){closeDialog();return;}const navigation=document.createElement('p');navigation.textContent='Drag to rotate · Shift-drag to pan · Scroll to zoom';panel.append(navigation,button('Reset view',()=>room.presentation.resetDisplay()),button('Camera for this chat',()=>{closeDialog();return room.openCamera();}));};
$('conversation-menu').onclick=()=>{if(!privateDisplayBinding())return;const selected=shell.history.readSelection(),panel=openDialog('Conversation');
 panel.append(button('Camera for this chat',()=>{closeDialog();return room.openCamera();}));
 panel.append(button('Find or remember an item',async()=>{
  const binding=privateDisplayBinding();
  if(!binding||binding.envelope.impersonating!==false){report('Return to your own private account to review items.');return;}
  const panel=openDialog('Find or remember an item');
  const holder=document.createElement('section');panel.append(holder);
  const active=()=>holder.isConnected&&$('workspace-dialog').open&&privateDisplaySame(binding);
  holder.textContent='Checking item access…';
  try{
   const {openObjectPanel}=await import('/control/objects.js');
   if(active())openObjectPanel({holder,api,context,active});
  }catch{if(active())holder.textContent='Item controls are unavailable. Close this window and try again.';}
 }));
 if(!selected){const tip=document.createElement('p');tip.textContent='No saved conversation is selected.';panel.append(tip);return;}
 panel.append(button(selected.pinned?'Unpin chat':'Pin chat',async()=>{await shell.history.mutate(selected.pinned?'unpin':'pin',selected.conversationId,undefined,selected.revision);closeDialog();}),button('Archive chat',async()=>{await shell.history.mutate('archive',selected.conversationId,undefined,selected.revision);closeDialog();}));};
$('open-account').onclick=()=>{closeNavigation();retireLibraryIntent();const dialog=$('native-account-dialog');if(!dialog.open)dialog.showModal();};
$('return-account').onclick=run(()=>contextOwner.returnToSelf());
const administration=installAdministratorWorkspace({controller:contextOwner,authentication:auth,installUserContext,
 accountDialog:$('native-account-dialog'),settingsDialog,root:$('workspace-accounts'),returnBar:$('acting-context'),
 returnLabel:$('acting-label'),returnButton:$('return-account'),openDirectory:async()=>{
  await settingsNavigation.open({refresh:false});
  settingsDialog.querySelector('.settings-admin').click();
 }});
window.addEventListener('pagehide',()=>administration.dispose(),{once:true});
$('open-nav').onclick=showNavigation;$('close-nav').onclick=()=>{if(paneLayout.read().mode==='split')paneLayout.toggleNavigation();else if($('navigation').classList.contains('open'))closeNavigation();else showNavigation();};$('nav-backdrop').onclick=closeNavigation;
installDialogBackdropDismiss($('workspace-dialog'),requestCloseWorkspace);installDialogBackdropDismiss(settingsDialog,requestCloseSettings);installDialogBackdropDismiss($('native-account-dialog'),()=>$('native-account-dialog').close());installDialogBackdropDismiss(searchDialog,closeChatSearch);
$('close-dialog').onclick=()=>void requestCloseWorkspace();$('workspace-dialog').addEventListener('cancel',event=>{event.preventDefault();void requestCloseWorkspace();});$('workspace-dialog').addEventListener('close',()=>{if(!$('workspace-dialog').open){retireLibraryOwners();if(libraryIntent&&!libraryIntent.covered)retireLibraryIntent();}});document.querySelector('[data-close-account]').onclick=()=>$('native-account-dialog').close();document.querySelector('[data-close-settings]').onclick=()=>void requestCloseSettings();
function tab(next){const changed=next!==activeTab;if(changed)retireLibraryIntent();activeTab=next;if(changed)refreshEmail();for(const node of document.querySelectorAll('[data-tab]')){const selected=node.dataset.tab===next;node.setAttribute('aria-selected',String(selected));node.tabIndex=selected?0:-1;}$('activity-panel').setAttribute('aria-labelledby','tab-'+next);const assistant=next==='assistant',state=contextOwner.readScopeState(),displayAllowed=!!auth.session&&state.phase==='ready'&&state.busy===false&&!!context()&&document.documentElement.dataset.audienceProtected!=='true';$('native-daily-display').hidden=!assistant||!displayAllowed;$('session-menu').hidden=!assistant;room.presentation.setDisplayVisible(assistant&&displayAllowed&&!document.hidden);$('appearance-settings').hidden=!assistant;
 if(!assistant){$('appearance-fallback').hidden=true;$('appearance-name').textContent='';$('appearance-initial').textContent='';$('appearance-description').textContent='';}else{const c=context();$('appearance-name').textContent=displayAllowed?(c?.displayName??'Your Assistant'):'Your Assistant';$('appearance-initial').textContent=displayAllowed?(c?.displayName?.slice(0,1)??'A'):'A';const state=room.presentation.readDisplayState();$('appearance-fallback').hidden=displayAllowed&&state.initialized&&!state.contextLost&&state.state!=='failed';$('appearance-description').textContent=!displayAllowed?'':contextOwner.read()?.impersonating&&state.message?.includes('http_403')?
  'This appearance is private. Chat and approved activities are available.':state.state==='failed'?'Graphics are unavailable. Text conversation remains available.':state.message||'The existing saved appearance is unavailable. Text conversation remains available.';}
 activities?.update();}
const tabs=[...document.querySelectorAll('[data-tab]')];for(const node of tabs){node.onclick=()=>tab(node.dataset.tab);node.onkeydown=event=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;event.preventDefault();let i=tabs.indexOf(node);i=event.key==='Home'?0:event.key==='End'?tabs.length-1:(i+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;tabs[i].focus();tab(tabs[i].dataset.tab);};}
$('show-activity').onclick=()=>paneLayout.showActivity();
function dailyActivityScope(){
 const subject=readPaneScope(),value=room?.readActivityScope?.(),session=auth.session;
 if(closed||!subject||!value||value.ended||!session||session.sessionId!==value.sessionId||
  value.principalId!==subject.actorId||value.effectiveUserId!==subject.effectiveUserId||
  value.contextGeneration!==subject.contextGeneration||subject.sessionId!==value.sessionId||
  value.assistantId!==context()?.assistantId||!uuid(subject.endpointId)||document.documentElement.dataset.audienceProtected!=='false')return null;
 return {actorId:subject.actorId,effectiveUserId:subject.effectiveUserId,authenticatedSessionId:subject.sessionId,
  generation:subject.contextGeneration,authorityRevision:subject.authorityRevision,contextRef:subject.contextRef,
  endpointId:subject.endpointId,assistantId:value.assistantId,conversationId:value.conversationId,privateAllowed:true};
}
activities=installDailyActivities({api,scope:dailyActivityScope,history:shell.history,presentation:room.presentation,
 user:()=>contextOwner.read(),layout:paneLayout,selected:()=>activeTab,changeTab:tab,
 returnAccount:()=>contextOwner.returnToSelf(),showConversation});
shell.history.subscribe(state=>{if(state.selected)$('conversation-title').textContent=state.selected.title;else $('conversation-title').textContent='Your conversation';});
room.presentation.subscribe(()=>{if(activeTab==='assistant')tab('assistant');});
const accountProjection=installDailyAccountSessionProjection({authentication:auth,controller:contextOwner,dialog:$('native-account-dialog'),name:$('account-name'),initial:$('account-initial'),detail:$('account-detail'),status:$('auth-status')});
const ready=()=>{renderIdentity();accountProjection.render();const state=contextOwner.readScopeState();if(state.phase==='ready'&&state.busy===false){publishAssistantChange();tab(activeTab);}};
contextOwner.subscribeScope(ready);
window.addEventListener('lifestream-audience',event=>{observeLibraryAudience(event.detail);const allowed=event.detail?.privateAllowed===true;if(!allowed){closeDialog(!!libraryIntent?.covered);$('assistant-name').textContent='Assistant';$('assistant-initial').textContent='A';$('conversation-title').textContent='Your conversation';$('appearance-name').textContent='Your Assistant';$('appearance-initial').textContent='A';$('acting-context').hidden=true;}$('presence').textContent=allowed?'Private session':event.detail?.classification==='shared'?'Private chats paused':'Privacy';tab(activeTab);renderIdentity();if(allowed&&!lastAudienceAllowed)void hydrateCurrentStartup();lastAudienceAllowed=allowed;});
document.addEventListener('visibilitychange',()=>{if(document.hidden)retireLibraryIntent();tab(activeTab);});
window.addEventListener('hashchange',()=>retireLibraryIntent());
disposeWorkspace=()=>{
 retireLibraryOwners();retireLibraryIntent();activities?.dispose();
 accountProjection.dispose();memoryJobRetry?.dispose();memoryPolicy?.dispose();
 learningPolicy?.dispose();initiativeControls?.dispose();presenceBridge.dispose();
 relationshipSetup.dispose();setupChecklist.dispose();paneLayout.dispose();
 settingsNavigation.dispose();navigationDrawer.dispose();shell.dispose();contextOwner.dispose();
};
installAssistantPreview();
settingsLinks=installSettingsLinks({navigation:settingsNavigation,
 ready:()=>!!readDailySetupScope()&&!!shell.history.readBindingState()&&shell.history.savedNavigationReady(),
 current:()=>{const s=readDailySettingsScope();return s&&JSON.stringify([s.sessionId,s.userContext.context.generation,
  s.userContext.context.effectiveUserId,s.assistantId,s.profileRevision,s.endpointRef]);},
 report:message=>{const result=$('settings-tab-status');result.hidden=false;result.textContent=message;}});
shell.history.subscribeBinding(()=>{if(settingsLinks)void settingsLinks.resume();});
window.addEventListener('pagehide',()=>settingsLinks?.dispose(),{once:true});
installIcons();void auth.ready.then(()=>contextOwner.ready).then(ready).catch(()=>report('The account could not be restored. Open your account to sign in.'));
