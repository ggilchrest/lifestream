import {previewPlayback} from '/control/preview-playback.js';
// Reuses the provider PCM contract and the existing playback custody lease.
// It owns no microphone, voice grant, provider configuration or speech engine.
export function createSavedMessageReadAloud({api,current,room,onChange=()=>{},document:doc=globalThis.document,window:win=globalThis.window}){
 const terminalAssistant=entry=>entry.speaker==='assistant'&&['completed','interrupted','failed'].includes(entry.state);
 const previewOwner=Symbol('saved-message-read-aloud');let job=null,settlement=Promise.resolve(true),disposed=false;
 const stop=(notify=true)=>{const old=job;job=null;if(!old)return settlement;old.abort.abort();clearTimeout(old.timer);old.node?.disconnect();try{old.node?.stop();}catch{}old.end?.(false);void old.reader?.cancel().catch(()=>{});void old.audio?.close().catch(()=>{});if(old.custody)settlement=old.custody.finish('stopped');if(notify)onChange();return settlement;};
 const care=room.canPreviewResponseCue,subscribe=room.subscribeCare,readBinding=room.readSavedMessageBinding;
 const same=work=>terminalAssistant(work.entry)&&!disposed&&job===work&&!doc.hidden&&doc.documentElement.dataset.audienceProtected!=='true'&&win.lifestreamAuth===work.auth&&work.auth.session===work.session&&win.lifestreamUserContext===work.controller&&work.controller.read===work.read&&work.controller.readScopeState===work.readState&&work.read.call(work.controller)===work.envelope&&work.readState.call(work.controller)?.phase==='ready'&&work.readState.call(work.controller)?.busy===false&&win.lifestreamConversation===room&&room.readSavedMessageBinding===readBinding&&readBinding.call(room)?.assistantId===work.binding.assistantId&&readBinding.call(room)?.profileRevision===work.binding.profileRevision&&room.canPreviewResponseCue===care&&room.subscribeCare===subscribe&&current(work.entry,work.binding)&&care.call(room)===true;
 const play=async(entry,binding)=>{
  if(disposed||job||!terminalAssistant(entry)||!current(entry,binding)||room.canPreviewResponseCue?.()!==true||typeof win.AudioContext!=='function')return false;
  const auth=win.lifestreamAuth,controller=win.lifestreamUserContext,envelope=controller?.read(),work={entry,binding,auth,session:auth?.session,controller,envelope,read:controller?.read,readState:controller?.readScopeState,abort:new AbortController()};
  if(auth?.mode!=='local-password'||!auth.session||!envelope)return false;
  const headers={'content-type':'application/json','x-lifestream-csrf':auth.session.csrfToken,'x-lifestream-user-context':envelope.contextRef};job=work;onChange();
  try{
   if(!await settlement||!same(work))return false;
   win.dispatchEvent(new win.CustomEvent('lifestream-preview-start',{detail:previewOwner}));if(!same(work))return false;
   const audio=work.audio=new win.AudioContext({sampleRate:48000});if(audio.state==='suspended')await audio.resume();
   work.timer=setTimeout(stop,180000);
   const speechInput=room.beginReadAloudDebug?.();
   for(let offset=0;offset<entry.content.text.length;offset+=700){
    if(!same(work))return false;const text=entry.content.text.slice(offset,offset+700);
    const response=await api('/api/runtime/v1/tts',{method:'POST',responseType:'response',...(speechInput?{headers:{'x-lifestream-voice-debug':'1'}}:{}),body:JSON.stringify({assistantId:binding.assistantId,expectedActiveRevision:binding.profileRevision,text,savedMessage:{conversationId:entry.conversationId,entryId:entry.entryId,expectedRevision:entry.revision,offset}}),signal:work.abort.signal});
    const custody=work.custody=previewPlayback(response,headers,stop);if(!same(work)){await custody.finish('stopped');return false;}
    const reader=work.reader=response.body.getReader(),decoder=new TextDecoder(),frames=[];let buffered='',terminal,samples=0,events=0;
    const consume=line=>{const value=JSON.parse(line);if(++events>4000)throw Error('Read aloud stream limit');if(value.kind==='data'){const f=value.frame;if(!f||f.sequence!==frames.length||f.sampleOffset!==samples||!Number.isSafeInteger(f.sampleCount)||f.sampleCount<1||f.sampleCount>4800||f.format?.encoding!=='pcm_s16le'||f.format.sampleRateHz!==48000||f.format.channels!==1||typeof f.dataBase64!=='string'||f.dataBase64.length>12800||samples+f.sampleCount>48000*60||terminal)throw Error('Invalid read aloud audio');const bytes=Uint8Array.from(atob(f.dataBase64),c=>c.charCodeAt(0));if(bytes.length!==f.sampleCount*2)throw Error('Invalid read aloud samples');custody.received(f.sampleCount);frames.push(bytes);samples+=f.sampleCount;}else if(value.kind==='terminal'){if(terminal)throw Error('Duplicate read aloud terminal');terminal=value;}else if(value.kind==='preAudio'){if(!terminal&&same(work))speechInput?.(value.segmentId,value.voiceDebug);}else throw Error('Unexpected read aloud event');};
    while(true){const {value,done}=await reader.read();if(!same(work))return false;buffered+=decoder.decode(value,{stream:!done});if(buffered.length>262144)throw Error('Read aloud stream limit');const lines=buffered.split('\n');buffered=lines.pop()??'';for(const line of lines)if(line.trim())consume(line);if(done){if(buffered.trim())consume(buffered);break;}}
    if(!same(work)||terminal?.outcome!=='succeeded'||terminal.outputSamples!==samples||terminal.frameCount!==frames.length||terminal.voicePreview||!samples)throw Error('Read aloud did not complete');reader.releaseLock();work.reader=null;
    const buffer=audio.createBuffer(1,samples,48000),values=buffer.getChannelData(0);let at=0;for(const bytes of frames){const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);for(let i=0;i<bytes.length;i+=2)values[at++]=view.getInt16(i,true)/32768;}
    if(!same(work))return false;const node=work.node=audio.createBufferSource();node.buffer=buffer;node.connect(audio.destination);
    const ended=await new Promise(resolve=>{work.end=resolve;node.onended=()=>resolve(true);node.start();});work.end=null;node.disconnect();work.node=null;if(!ended||!same(work))return false;
    settlement=custody.finish('completed');if(!await settlement||!same(work))return false;work.custody=null;
   }
   return true;
  }catch{return false;}finally{if(job===work)await stop();}
 };
 const other=event=>{if(event.detail!==previewOwner)void stop();};win.addEventListener('lifestream-preview-start',other);
 const events=['lifestream-auth','lifestream-user-context','lifestream-audience','lifestream-shell-scope','lifestream-assistant','lifestream-session-context','pagehide'];for(const event of events)win.addEventListener(event,stop);doc.addEventListener('visibilitychange',stop);
 const unwatch=room.subscribeCare?.(()=>{if(job&&!same(job))void stop();});
 // History view changes can retire a message without a Room care event. Stop
 // synchronously, but let that existing render update the toggle itself.
 const reconcile=()=>{if(job){let valid=false;try{valid=same(job);}catch{}if(!valid)return stop(false);}return settlement;};
 return {play,stop,reconcile,isPlaying:entry=>!!job&&job.entry.entryId===entry.entryId&&job.entry.conversationId===entry.conversationId,dispose(){disposed=true;void stop();unwatch?.();win.removeEventListener('lifestream-preview-start',other);for(const event of events)win.removeEventListener(event,stop);doc.removeEventListener('visibilitychange',stop);}};
}
