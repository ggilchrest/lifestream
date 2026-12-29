import {workspaceContextBinding} from './workspace-context.js';
import {previewPlayback,previewDeliveryFeedback} from '/control/preview-playback.js';

export const currentVoiceComparisonText='Hello. I am ready to help you think this through.';
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
// Current and unsaved previews do not create saved-candidate review receipts.
export function installDailyCurrentVoicePreview(options){return installVoicePreview(options);}
export function installDailyDraftVoicePreview(options){if(typeof options.draft!=='function')throw Error('Draft preview owner required');return installVoicePreview(options);}
export function installDailySavedVoicePreview(options){if(typeof options.saved!=='function'||typeof options.onReviewed!=='function')throw Error('Saved preview owner required');return installVoicePreview(options);}
function installVoicePreview({anchor,voiceDebug,targetAssistantId,targetProfileRevision,api,capture,isCurrentOwner,authentication,controller,dialog,draft,saved,onReviewed,comparison,document:doc=globalThis.document,window:win=globalThis.window}){
 const draftMode=typeof draft==='function',savedMode=typeof saved==='function';
 const read=controller?.read,readState=controller?.readScopeState;
 const root=doc.createElement('section'),preview=doc.createElement('button'),stopButton=doc.createElement('button'),description=doc.createElement('p'),status=doc.createElement('p');
 if(savedMode)root.dataset.savedVoicePreview='';else if(draftMode)root.dataset.draftVoicePreview='';else root.dataset.currentVoicePreview='';root.setAttribute('aria-label',savedMode?'Saved candidate audition':draftMode?'Unsaved candidate audition':'Current voice preview');preview.type=stopButton.type='button';preview.textContent=savedMode?'Preview saved candidate':draftMode?'Preview unsaved candidate':'Preview current voice';stopButton.textContent='Stop voice preview';const explanation=savedMode?'Hear this saved candidate; preview is optional. “':draftMode?'Hear these unsaved settings without saving or activating a voice. “':'Hear the current Assistant voice without turning on your microphone or saving changes. “';description.textContent=explanation+currentVoiceComparisonText+'”';status.setAttribute('role','status');status.setAttribute('aria-live','polite');root.append(description,preview,stopButton,status);anchor.append(root);
 const previewOwner=Symbol('current-voice-preview');
 let disposed=false,generation=0,pending=null,settlement=Promise.resolve(true);
 const scope=()=>{
  try{
   if(disposed||doc.hidden||!anchor.isConnected||anchor.hidden||anchor.closest('[hidden],[inert]')||!dialog.open||win.lifestreamAuth!==authentication||authentication?.mode!=='local-password'||win.lifestreamUserContext!==controller||controller?.read!==read||controller?.readScopeState!==readState||doc.documentElement.dataset.audienceProtected==='true'||!uuid(targetAssistantId)||!draftMode&&!savedMode&&(!Number.isSafeInteger(targetProfileRevision)||targetProfileRevision<1))return null;
   const b=capture(),session=authentication.session;if(!b||b.session!==session||b.controller!==controller||!isCurrentOwner(b))return null;
   const state=readState.call(controller),envelope=read.call(controller),owner=workspaceContextBinding(envelope,session);
   if(state?.phase!=='ready'||state.busy!==false||envelope!==b.envelope||!owner||envelope.impersonating!==false||owner.actorId!==owner.effectiveUserId)return null;
   const after=readState.call(controller);if(after.phase!=='ready'||after.busy!==false||read.call(controller)!==envelope||authentication.session!==session||!isCurrentOwner(b))return null;
   const text=comparison===undefined?currentVoiceComparisonText:typeof comparison==='function'?comparison():null;if(typeof text!=='string'||!text.trim()||text.trim().length>300)return null;
   const candidate=savedMode?saved():draftMode?draft():null;if(draftMode&&(!candidate||typeof candidate.key!=='string'||!candidate.key||!Number.isSafeInteger(candidate.profileRevision)||candidate.profileRevision<1||!candidate.settings||candidate.settings.reference!==null))return null;
   if(savedMode&&(!candidate||typeof candidate.key!=='string'||!candidate.key||!Number.isSafeInteger(candidate.profileRevision)||candidate.profileRevision<1||!Number.isSafeInteger(candidate.revision)||candidate.revision<1||typeof candidate.voiceRef!=='string'||!candidate.voiceRef.startsWith('saved-voice:')||!uuid(candidate.voiceRef.slice(12))))return null;
   return {binding:b,ownerKey:JSON.stringify(owner),comparisonText:text.trim(),...(savedMode?{savedKey:candidate.key,profileRevision:candidate.profileRevision,voiceRef:candidate.voiceRef,voiceRevision:candidate.revision}:{}),...(draftMode?{draftKey:candidate.key,profileRevision:candidate.profileRevision,...(candidate.voiceDraft?{voiceDraft:structuredClone(candidate.voiceDraft)}:{voiceSettings:structuredClone(candidate.settings)})}:{})};
  }catch{return null;}
 };
 const same=job=>{const now=scope();return !!now&&pending===job&&job.generation===generation&&job.ownerKey===now.ownerKey&&job.comparisonText===now.comparisonText&&(!savedMode||job.savedKey===now.savedKey&&job.profileRevision===now.profileRevision&&job.voiceRef===now.voiceRef&&job.voiceRevision===now.voiceRevision)&&(!draftMode||job.draftKey===now.draftKey&&job.profileRevision===now.profileRevision)&&['controller','session','envelope','epoch'].every(k=>now.binding[k]===job.binding[k]);};
 const render=()=>{const selected=scope();preview.disabled=!!pending||!selected;description.textContent=selected?explanation+selected.comparisonText+'”':comparison===undefined?explanation+currentVoiceComparisonText+'”':'Enter comparison text of 1 to 300 characters to preview a candidate.';stopButton.disabled=!pending;root.setAttribute('aria-busy',String(!!pending));};
 const stop=(message='Voice preview stopped.',outcome='stopped')=>{
  const job=pending;pending=null;
  if(job){job.abort.abort();clearTimeout(job.timer);if(job.node){job.node.onended=null;try{job.node.stop();}catch{}job.node.disconnect();}void job.reader?.cancel().catch(()=>{});void job.audio?.close().catch(()=>{});if(job.custody)settlement=job.custody.finish(outcome);}
  status.textContent=message;render();return settlement;
 };
 const invalidate=()=>{generation++;if(savedMode)onReviewed(null);stop('No voice preview is playing.');};
 const play=async event=>{
  if(event?.isTrusted!==true||pending)return false;const current=scope();if(!current)return false;
  const job={...current,generation,abort:new AbortController()};pending=job;if(savedMode)onReviewed(null);render();status.textContent=savedMode?'Preparing saved candidate…':draftMode?'Preparing unsaved candidate…':'Preparing current voice…';
  const headers={'content-type':'application/json','x-lifestream-csrf':authentication.session.csrfToken,'x-lifestream-user-context':current.binding.envelope.contextRef};
  try{
   if(!await settlement||!same(job))throw Error('Previous playback settlement unavailable');
   win.dispatchEvent(new CustomEvent('lifestream-preview-start',{detail:previewOwner}));if(!same(job))throw Error('Preview scope changed');
   const audio=job.audio=new win.AudioContext({sampleRate:48000});if(audio.state==='suspended')await audio.resume();if(!same(job))throw Error('Preview scope changed');
   job.timer=setTimeout(()=>{if(pending===job)stop('Voice preview expired.');},180000);
   const speechInput=voiceDebug?.begin('Voice preview');
   const response=await api('/api/runtime/v1/tts',{method:'POST',responseType:'response',...(speechInput?{headers:{'x-lifestream-voice-debug':'1'}}:{}),body:JSON.stringify({assistantId:targetAssistantId,...(savedMode?{voiceRef:job.voiceRef,expectedActiveRevision:job.profileRevision}:{expectedActiveRevision:draftMode?job.profileRevision:targetProfileRevision}),text:job.comparisonText,...(draftMode?job.voiceDraft?{voiceDraft:job.voiceDraft}:{voiceSettings:job.voiceSettings}:{})}),signal:job.abort.signal});
   const custody=job.custody=previewPlayback(response,headers,()=>{if(pending===job)stop('Voice preview expired.');});
   if(!same(job)){await custody.finish('stopped');return false;}
   const reader=job.reader=response.body.getReader(),decoder=new TextDecoder(),frames=[];let buffered='',terminal,samples=0,events=0;const degraded=new Set();
   const consume=line=>{
    const value=JSON.parse(line);for(const dimension of Array.isArray(value.degradedDimensions)?value.degradedDimensions:[])degraded.add(dimension);if(++events>4000)throw Error('Preview stream limit');
    if(value.kind==='data'){
     const f=value.frame;if(!f||f.sequence!==frames.length||f.sampleOffset!==samples||!Number.isSafeInteger(f.sampleCount)||f.sampleCount<1||f.sampleCount>4800||f.format?.encoding!=='pcm_s16le'||f.format.sampleRateHz!==48000||f.format.channels!==1||typeof f.dataBase64!=='string'||f.dataBase64.length>12800||samples+f.sampleCount>48000*60||terminal)throw Error('Invalid preview audio');
     const bytes=Uint8Array.from(atob(f.dataBase64),c=>c.charCodeAt(0));if(bytes.length!==f.sampleCount*2)throw Error('Invalid preview samples');custody.received(f.sampleCount);frames.push(bytes);samples+=f.sampleCount;
    }else if(value.kind==='terminal'){if(terminal)throw Error('Duplicate preview terminal');terminal=value;}
    else if(value.kind==='preAudio'){if(!terminal&&same(job))speechInput?.(value.segmentId,value.voiceDebug);}
    else throw Error('Unexpected preview event');
   };
   while(true){const {value,done}=await reader.read();if(!same(job)){if(pending===job)stop();return false;}buffered+=decoder.decode(value,{stream:!done});if(buffered.length>262144)throw Error('Preview stream limit');const lines=buffered.split('\n');buffered=lines.pop()??'';for(const line of lines)if(line.trim())consume(line);if(done){if(buffered.trim())consume(buffered);break;}}
   if(!same(job)||terminal?.outcome!=='succeeded'||terminal.outputSamples!==samples||terminal.frameCount!==frames.length||(savedMode? !uuid(terminal.voicePreview?.previewId)||terminal.voicePreview.voiceRef!==job.voiceRef||terminal.voicePreview.revision!==job.voiceRevision : !!terminal.voicePreview)||!samples)throw Error('Preview did not complete');
   reader.releaseLock();job.reader=null;
   const buffer=audio.createBuffer(1,samples,48000),values=buffer.getChannelData(0);let offset=0;for(const bytes of frames){const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);for(let i=0;i<bytes.length;i+=2)values[offset++]=view.getInt16(i,true)/32768;}
   if(!same(job))throw Error('Preview scope changed');
   const node=job.node=audio.createBufferSource();node.buffer=buffer;node.connect(audio.destination);
   node.onended=async()=>{
    if(!same(job)){if(pending===job)stop();return;}node.disconnect();job.node=null;settlement=custody.finish('completed');const confirmed=await settlement;
    if(!same(job)){if(pending===job)stop();return;}stop(confirmed?(savedMode?'Saved candidate preview finished locally. Activation remains optional.':draftMode?'Unsaved candidate preview finished locally. No settings saved.':'Current voice preview finished locally. No settings changed.')+' '+previewDeliveryFeedback([...degraded]):'Playback ended; confirmation was unavailable. Reopen Assistants before another preview.','completed');
    if(savedMode&&confirmed)onReviewed(Object.freeze({previewId:terminal.voicePreview.previewId,voiceRef:job.voiceRef,revision:job.voiceRevision,profileRevision:job.profileRevision,key:job.savedKey}));
   };
   node.start();status.textContent=savedMode?'Saved candidate audio scheduled locally.':draftMode?'Unsaved candidate audio scheduled locally.':'Current voice audio scheduled locally.';status.textContent+=' '+previewDeliveryFeedback([...degraded]);return true;
  }catch(error){if(pending===job)stop(error?.status===409?'The Assistant or output scope changed. Reopen Assistants before previewing.':error?.status===401||error?.status===403?'Current voice preview is unavailable in this private session.':savedMode?'Saved candidate preview could not complete. No settings changed.':draftMode?'Unsaved candidate preview could not complete. No settings saved.':'Current voice preview could not complete. No settings changed.');return false;}
 };
 preview.onclick=play;stopButton.onclick=event=>{if(event?.isTrusted===true)stop();};
 const events=['lifestream-auth','lifestream-user-context','lifestream-audience','lifestream-shell-scope','lifestream-assistant','lifestream-session-context'];for(const name of events)win.addEventListener(name,invalidate);doc.addEventListener('visibilitychange',invalidate);dialog.addEventListener('close',invalidate);dialog.addEventListener('cancel',invalidate);
 const otherPreview=event=>{if(event.detail!==previewOwner)stop();};win.addEventListener('lifestream-preview-start',otherPreview);
 const dispose=()=>{if(disposed)return;disposed=true;invalidate();for(const name of events)win.removeEventListener(name,invalidate);doc.removeEventListener('visibilitychange',invalidate);dialog.removeEventListener('close',invalidate);dialog.removeEventListener('cancel',invalidate);win.removeEventListener('lifestream-preview-start',otherPreview);win.removeEventListener('pagehide',dispose);root.remove();};win.addEventListener('pagehide',dispose);invalidate();return {invalidate,dispose,refresh:render};
}
