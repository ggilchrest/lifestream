import {AcknowledgmentPresentation} from '/daily/owners/acknowledgment-presentation.js';
const uncalibrated=Object.freeze({status:'uncalibrated'});
function calibrate(t,sentMs,receivedMs){
 if(t?.clock!=='server-performance-now/1'||!Number.isFinite(t.timeOriginMs)||t.timeOriginMs<=0||t.timeOriginMs>Number.MAX_SAFE_INTEGER||!Number.isFinite(t.monotonicMs)||t.monotonicMs<0||t.monotonicMs>Number.MAX_SAFE_INTEGER||!Number.isFinite(sentMs)||!Number.isFinite(receivedMs)||receivedMs<sentMs)return uncalibrated;
 return Object.freeze({status:'calibrated',clock:t.clock,localTimeOriginMs:Number.isFinite(performance.timeOrigin)?performance.timeOrigin:null,serverTimeOriginMs:t.timeOriginMs,serverMonotonicMs:t.monotonicMs,sentMs,receivedMs,rttMs:receivedMs-sentMs,localMinusServerMinMs:sentMs-t.monotonicMs,localMinusServerMaxMs:receivedMs-t.monotonicMs});
}
const sha=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),x=>x.toString(16).padStart(2,'0')).join('');
const PCM_AMPLITUDE_CUE_SET='lifestream-pcm-amplitude/1',PCM_AMPLITUDE_ANALYSIS_REVISION='rms-20ms-q4/1';
const amplitudeLevels=Object.freeze({rest:0,low:.035,medium:.1,high:.22});
const amplitudeTrack=track=>track?.cueSet===PCM_AMPLITUDE_CUE_SET&&track?.analysisRevision===PCM_AMPLITUDE_ANALYSIS_REVISION;
// Recompute every 20ms bin from the already integrity-checked final PCM. The
// producer can coalesce adjacent equal bins; no gap, shifted boundary or
// forged amplitude class can be accepted even if its digest is consistent.
function validAmplitudeTrack(track,values){
 let index=0;
 for(let start=0;start<values.length;start+=960){
  const end=Math.min(values.length,start+960);let energy=0;for(let i=start;i<end;i++)energy+=values[i]**2;
  const rms=Math.sqrt(energy/(end-start)),expected=rms<.015?'rest':rms<.06?'low':rms<.16?'medium':'high';
  const cue=track.cues[index];if(!cue||cue.cue!==expected||cue.startMs>start/48||cue.endMs<end/48)return false;
  if(start===0&&cue.startMs!==0)return false;
  if(cue.endMs===end/48){index++;if(index<track.cues.length&&track.cues[index].startMs!==end/48)return false;}
 }
 return index===track.cues.length;
}
const trackValid=(t,clip)=>t?.schemaVersion==='1.0.0'&&t.audioSha256===clip.audio.sha256&&t.durationMs===clip.audio.durationMs&&t.timeUnit==='ms'&&t.timeOrigin==='audio-start'&&t.cueSet===clip.visemes?.cueSet&&t.analysisRevision===clip.visemes?.analysisRevision&&Array.isArray(t.cues)&&t.cues.length>0&&t.cues.length<=600&&t.cues.every((c,i)=>Number.isFinite(c.startMs)&&Number.isFinite(c.endMs)&&c.startMs>=(i?t.cues[i-1].endMs:0)&&c.endMs>c.startMs&&c.endMs<=t.durationMs&&typeof c.cue==='string');

/** All network, integrity checks and decoding finish before a turn can select a
 * cue. Actual answer timing remains separate from these presentation events. */
export class AcknowledgmentCache {
 constructor({audio,current,manifest,artifact,mode=()=>({requiresSync:true}),preview=false,onMeasure=()=>{}}){Object.assign(this,{audio,current,fetchManifest:manifest,artifact,mode,preview,onMeasure});this.epoch=0;this.entries=new Map();this.seen=new Set();this.snapshot=null;this.calibration=uncalibrated;this.playing=null;this.previous=null;}
 clockCalibration(){return this.snapshot&&this.current()?this.calibration:uncalibrated;}
 async refresh(){
  if(!this.current()){this.clear();return;}
  const ticket=this.epoch,previous=this.controller,controller=this.controller=new AbortController();
  previous?.abort();
  const owns=()=>this.controller===controller&&ticket===this.epoch&&!controller.signal.aborted;
  const current=()=>{
   if(!owns())return false;
   if(!this.current()){this.clear();return false;}
   return owns();
  };
  try{
   if(!current())return;
   const sentMs=performance.now(),m=await this.fetchManifest(controller.signal),receivedMs=performance.now();if(!current())return;
   if(m?.schemaVersion!=='1.0.0'||typeof m.enabled!=='boolean'||!Array.isArray(m.clips)||m.clips.length>5||
      !m.binding||typeof m.binding!=='string'||!Number.isSafeInteger(m.revision)||m.revision<0||
      m.clips.some(c=>typeof c?.id!=='string'||!c.id)||new Set(m.clips.map(c=>c.id)).size!==m.clips.length)
    throw Error('Invalid acknowledgment manifest.');
   const calibration=calibrate(m.timing,sentMs,receivedMs);
   const prior=this.snapshot;
   if(prior?.revision===m.revision&&prior.binding===m.binding&&prior.assistantId===m.assistantId&&
      prior.enabled===m.enabled&&this.entries.size===m.clips.length&&JSON.stringify(prior.clips)===JSON.stringify(m.clips)){
    this.calibration=calibration;
    if(!this.preview)this.onMeasure({kind:'acknowledgment-clock-calibration',clockCalibration:calibration});
    return;
   }
   this.stop();if(!current())return;
   this.entries.clear();this.snapshot=null;this.calibration=uncalibrated;
   const entries=new Map();
   if(m.enabled||this.preview)for(const clip of m.clips){
    if(!current())return;
    try{
     const a=clip.audio;if(a?.format!=='pcm_s16le'||a.sampleRateHz!==48000||a.channels!==1||!Number.isInteger(a.bytes)||a.bytes<2||a.bytes>288000||a.bytes%2||a.durationMs!==a.bytes/96)continue;
     const bytes=await this.artifact('audio',a.sha256,controller.signal);if(!current())return;
     if(bytes.byteLength!==a.bytes||await sha(bytes)!==a.sha256)continue;
     const audio=this.audio();if(!audio||!current())return;const buffer=audio.createBuffer(1,a.bytes/2,48000),values=buffer.getChannelData(0),view=new DataView(bytes);for(let i=0;i<values.length;i++)values[i]=view.getInt16(i*2,true)/32768;
     let track=null;if(clip.synchronized&&clip.visemes){const data=await this.artifact('visemes',clip.visemes.sha256,controller.signal);if(!current())return;if(data.byteLength<=100000&&data.byteLength===clip.visemes.bytes&&await sha(data)===clip.visemes.sha256){const candidate=JSON.parse(new TextDecoder().decode(data));if(trackValid(candidate,clip)){const claimedAmplitude=candidate.cueSet===PCM_AMPLITUDE_CUE_SET||candidate.analysisRevision===PCM_AMPLITUDE_ANALYSIS_REVISION;if(!claimedAmplitude||amplitudeTrack(candidate)&&validAmplitudeTrack(candidate,values))track=candidate;}}}
     if(!current())return;
     entries.set(clip.id,{clip,buffer,track});
    }catch(error){if(!current()||error?.name==='AbortError')return;/* One broken pair must not discard other usable clips. */}
   }
   if(!current())return;this.snapshot=structuredClone(m);this.entries=entries;this.calibration=calibration;if(!this.preview)this.onMeasure({kind:'acknowledgment-clock-calibration',clockCalibration:calibration});
  }catch{
   // An aborted request may reject with a normal network error after a
   // newer catalog is already playing. Only the owner may retire the cache.
   if(!owns())return;
   this.stop();if(!owns())return;
   this.snapshot=null;this.calibration=uncalibrated;this.entries.clear();
  }
 }
 play(trace,catalog,{responseReady=false,previewId=null,bufferOffset=0,clockCalibration=this.clockCalibration()}={}){
  const audio=this.audio(),m=this.snapshot;if(!previewId&&this.seen.has(trace))return false;
  this.seen.add(trace);if(this.seen.size>128)this.seen.delete(this.seen.values().next().value);
  if(!Array.isArray(catalog?.clipIds)||catalog.clipIds.length>5||responseReady||!this.current()||audio?.state!=='running'||!m||!m.enabled&&!(this.preview&&previewId)||m.binding!==catalog?.binding||m.revision!==catalog?.revision||!Number.isFinite(bufferOffset)||bufferOffset<0||bufferOffset>.5)return false;
  const mode=this.mode();let entries=[...this.entries.values()].filter(e=>catalog.clipIds.includes(e.clip.id)&&(!previewId||e.clip.id===previewId)&&((!mode.requiresSync&&(!amplitudeTrack(e.track)||this.preview))||e.track&&mode.accepts?.(e.track)===true));
  if(!entries.length)return false;if(entries.length>1)entries=entries.filter(e=>e.clip.id!==this.previous);
  const entry=entries[Math.floor(Math.random()*entries.length)];this.stop();const source=audio.createBufferSource(),start=audio.currentTime+bufferOffset,segmentId=crypto.randomUUID(),play={trace,segmentId,entry,source,start,end:start+entry.buffer.duration,clockCalibration};source.buffer=entry.buffer;source.connect(audio.destination);this.playing=play;this.previous=entry.clip.id;
  source.onended=()=>{this.releaseRenderTap(play);source.disconnect();if(this.playing===play){this.playing=null;this.onMeasure({kind:play.handoffAt!==undefined?'acknowledgment-stopped':'acknowledgment-ended',trace,segmentId,audioTime:play.handoffAt??audio.currentTime,callbackAudioTime:audio.currentTime,observedAt:performance.now(),handoffAt:play.handoffAt,clockCalibration:play.clockCalibration});}};
  if(!this.current()||audio!==this.audio()||this.snapshot!==m){this.stop();return false;}this.observeRender(audio,play);source.start(start);this.onMeasure({kind:'acknowledgment-scheduled',trace,segmentId,clipId:entry.clip.id,audioTime:start,observedAt:performance.now(),clockCalibration:play.clockCalibration});return true;
 }
 // Optional observation branch: the direct source-to-destination path is unchanged.
 observeRender(audio,play){try{const tap=audio.createScriptProcessor(256,1,1),silent=audio.createGain();silent.gain.value=0;play.tap=tap;play.silent=silent;play.source.connect(tap);tap.connect(silent).connect(audio.destination);tap.onaudioprocess=event=>{if(this.playing!==play||!this.current()){this.releaseRenderTap(play);return;}const samples=event.inputBuffer.getChannelData(0);if(!samples.some(value=>value!==0))return;this.onMeasure({kind:'acknowledgment-rendered',trace:play.trace,segmentId:play.segmentId,observedAt:performance.now(),audioTime:event.playbackTime,blockMs:1000*samples.length/audio.sampleRate,clock:'AudioProcessingEvent.playbackTime',baseLatencySeconds:Number.isFinite(audio.baseLatency)?audio.baseLatency:null,outputLatencySeconds:Number.isFinite(audio.outputLatency)?audio.outputLatency:null,outputTimestamp:audio.getOutputTimestamp?.()??null,clockCalibration:play.clockCalibration});this.releaseRenderTap(play);};}catch{this.releaseRenderTap(play);}}
 releaseRenderTap(play){if(play.tap){play.tap.onaudioprocess=null;try{play.source.disconnect(play.tap);}catch{}play.tap.disconnect();play.silent?.disconnect();play.tap=null;play.silent=null;}}
 // The cue and the answer share the same AudioContext clock. Do not wait for
 // the clip, and leave the direct answer source's scheduled start unchanged.
 stopAt(trace,time){const p=this.playing,a=this.audio();if(!p||p.trace!==trace||!a)return;if(!Number.isFinite(time)||time<=a.currentTime||!this.started(trace)){this.stop();return;}if(time>=p.end)return;p.handoffAt=time;p.end=time;try{p.source.stop(time);this.onMeasure({kind:'acknowledgment-handoff-scheduled',trace,segmentId:p.segmentId,audioTime:time,observedAt:performance.now(),clockCalibration:p.clockCalibration});}catch{this.stop();}}
 started(trace){const p=this.playing,a=this.audio();return !!p&&p.trace===trace&&!!a&&a.currentTime>=p.start&&a.currentTime<p.end;}
 sample(){const p=this.playing,a=this.audio();if(p&&(!this.current()||a?.state!=='running'||(this.mode().requiresSync||amplitudeTrack(p.entry.track)&&!this.preview)&&(!p.entry.track||this.mode().accepts?.(p.entry.track)!==true))){this.stop();return {playing:false,amplitude:0};}if(!p||!a||a.state!=='running'||!this.current()||a.currentTime<p.start||a.currentTime>=p.end)return {playing:false,amplitude:0};const offset=(a.currentTime-p.start)*1000,sample=Math.floor(offset*48),values=p.entry.buffer.getChannelData(0);let energy=0;for(let i=sample;i<Math.min(sample+480,values.length);i++)energy+=values[i]**2;const cue=p.entry.track?.cues.find(c=>c.startMs<=offset&&offset<c.endMs)?.cue??null,amplitudePaired=amplitudeTrack(p.entry.track);return {playing:true,amplitude:amplitudePaired?amplitudeLevels[cue]??0:Math.sqrt(energy/Math.max(1,Math.min(480,values.length-sample))),trace:p.trace,segmentId:p.segmentId,sampleOffset:sample,clock:'AudioContext.currentTime',acknowledgment:true,viseme:amplitudePaired?null:cue,amplitudeCue:amplitudePaired?cue:null,cueSet:p.entry.track?.cueSet??null};}
 stop(){const p=this.playing;this.playing=null;if(p){p.source.onended=null;this.releaseRenderTap(p);try{p.source.stop();}catch{}p.source.disconnect();this.onMeasure({kind:'acknowledgment-stopped',trace:p.trace,segmentId:p.segmentId,audioTime:this.audio()?.currentTime,observedAt:performance.now(),clockCalibration:p.clockCalibration});}}
 clear(){this.epoch++;this.controller?.abort();this.controller=null;this.stop();this.entries.clear();this.snapshot=null;this.calibration=uncalibrated;this.seen.clear();this.previous=null;}
}

export function installAcknowledgmentAdministration({listen=(node,...args)=>node.addEventListener(...args),embedded=false,anchor,api,context}){
 const section=document.createElement('section');section.className='acknowledgment-admin';section.innerHTML='<h4>Spoken acknowledgments</h4><p>Short cached cues can acknowledge an accepted spoken turn while its answer is prepared. They never confirm that an action succeeded.</p><form><label><input name="enabled" type="checkbox"> Enable acknowledgment catalog for this Assistant</label><label>Default lifetime in days<input name="days" type="number" min="1" max="365" step="1" value="5" required></label><div class="actions"><button type="submit">Save acknowledgment settings</button><button type="button" data-refresh class="secondary">Refresh acknowledgments</button><button type="button" data-stop class="secondary" disabled>Stop acknowledgment preview</button></div></form><p role="status">Select an Assistant and refresh.</p><div data-clips></div>';
 anchor.append(section);const form=section.querySelector('form'),status=section.querySelector('[role=status]'),list=section.querySelector('[data-clips]'),stop=section.querySelector('[data-stop]');let epoch=0,refreshGeneration=0,routeGeneration=0,snapshot=null,snapshotOwner=null,audio=null,previewEpoch=0,synchronized=false;
 const scope=()=>{const id=context()?.assistantId;if(!window.lifestreamAuth?.session||!id)throw Error('Sign in and select an Assistant.');return id;},path=()=>`/api/admin/v1/assistants/${scope()}/acknowledgments`;
 const voiceScope=()=>{const c=context();return JSON.stringify([c?.assistantId,c?.profileId,c?.profileRevision,c?.voiceProfile,c?.voiceRef]);};
 const adminOwner=()=>{const auth=window.lifestreamAuth;return {epoch,routeGeneration,auth,session:auth?.session,assistantId:scope(),voiceScope:voiceScope(),route:location.hash};};
 const adminCurrent=owner=>{try{return owner.epoch===epoch&&owner.routeGeneration===routeGeneration&&owner.voiceScope===voiceScope()&&owner.auth===window.lifestreamAuth&&owner.session===owner.auth.session&&owner.assistantId===scope()&&owner.route===location.hash&&!document.hidden;}catch{return false;}};
 const adminPath=owner=>`/api/admin/v1/assistants/${owner.assistantId}/acknowledgments`;
 const transientManifestRace=error=>error?.message==='Catalog changed during manifest preparation.'&&(error.status===undefined||error.status===422)&&(error.code===undefined||error.code==='acknowledgment_rejected');
 const cache=new AcknowledgmentCache({audio:()=>audio,current:()=>!!window.lifestreamAuth?.session&&!!snapshot&&(embedded?embedded.current():location.hash==='#voice')&&!document.hidden,mode:()=>({requiresSync:synchronized,accepts:track=>presentation.accepts(track)}),preview:true,manifest:()=>api(path()),artifact:(kind,id,signal)=>api(path()+`/${kind}/${id}`,{responseType:'arrayBuffer',signal}),onMeasure:event=>{if(event.kind==='acknowledgment-ended'){stop.disabled=true;presentation.cancel();status.textContent=synchronized?'Paired acknowledgment preview finished.':'Audio-only acknowledgment preview finished.';}}});
 const presentation=new AcknowledgmentPresentation({anchor:section,api,context,embedded,playback:()=>cache.sample(),onFailure:message=>{stopPreview();status.textContent=message;}});list.before(presentation.stage);
 const stopPreview=()=>{previewEpoch++;cache.stop();presentation.cancel();stop.disabled=true;};
 const play=async(clip,audioOnly=false)=>{
  window.dispatchEvent(new CustomEvent('lifestream-preview-start',{detail:'acknowledgment'}));stopPreview();const ticket=previewEpoch,scopeTicket=epoch;stop.disabled=false;status.textContent='Preparing acknowledgment preview…';
  try{
   audio??=new AudioContext();await audio.resume();if(ticket!==previewEpoch||scopeTicket!==epoch)return;
   if(audioOnly){presentation.dispose();synchronized=false;}else synchronized=await presentation.prepare();
   if(ticket!==previewEpoch||scopeTicket!==epoch)return;await cache.refresh();if(ticket!==previewEpoch||scopeTicket!==epoch)return;
   const m=cache.snapshot;if(!m)throw Error('Preview is unavailable.');
   if(!cache.play(crypto.randomUUID(),{revision:m.revision,binding:m.binding,clipIds:[clip.id]},{previewId:clip.id}))throw Error(synchronized?'A compatible audio and mouth-cue pair is unavailable. Refresh, or choose Preview audio only.':'This clip is unavailable. Refresh acknowledgments before previewing.');
   status.textContent=synchronized?'Playing paired acknowledgment preview with the selected appearance.':'Playing audio-only acknowledgment preview.';
  }catch(error){if(ticket!==previewEpoch||scopeTicket!==epoch)return;stopPreview();if(error.name!=='AbortError')status.textContent=error.message;}
 };
 const perform=work=>()=>{const ticket=epoch,routeTicket=routeGeneration;void work().catch(error=>{if(ticket===epoch&&routeTicket===routeGeneration)status.textContent=error.message;});};
 // Only retry the explicit manifest revision race. A POST is never replayed.
 const refresh=async(owner=adminOwner())=>{const generation=++refreshGeneration,current=()=>adminCurrent(owner)&&generation===refreshGeneration;let value;
  for(let attempt=0;attempt<3;attempt++){
   if(!current())return false;
   try{value=await api(adminPath(owner));break;}catch(error){if(!current())return false;if(!transientManifestRace(error)||attempt===2)throw error;await new Promise(resolve=>setTimeout(resolve,50*(attempt+1)));}
  }
  if(!current())return false;snapshot=value;snapshotOwner=owner;form.elements.enabled.checked=value.enabled;form.elements.days.value=value.defaultTtlDays;status.textContent=`${value.readyCount}/5 audio clips · ${value.synchronizedReadyCount}/5 with synchronized mouth animation · ${{publishedCurrentRevision:'Ready',notRun:'Not prepared',foregroundOrCapacity:'Waiting for foreground work',foregroundPreempted:'Paused for foreground work',providerPriorityUnverified:'Provider priority is not verified',workFailed:'Preparation failed; usable clips retained','not-run':'Not prepared'}[value.maintenance]??'Waiting for preparation'}. Expiry schedules gradual replacement; it does not immediately silence the catalog.`;list.replaceChildren();
  for(const clip of value.clips){const row=document.createElement('article');row.className='saved-voice-candidate';row.setAttribute('aria-label',clip.text);const text=document.createElement('p');text.textContent=clip.text+' · '+(clip.expiresAt?new Date(clip.expiresAt).toLocaleString():'Kept indefinitely');const actions=document.createElement('div');actions.className='actions';const button=(label,fn)=>{const b=document.createElement('button');b.type='button';b.className='secondary';b.textContent=label;b.onclick=perform(fn);actions.append(b);return b;};
   button('Preview acknowledgment',()=>play(clip));button('Preview audio only',()=>play(clip,true));
   const edit=expiresAt=>async()=>{if(!current()||snapshot!==value)return;stopPreview();cache.clear();await mutate(owner,{operation:'edit',expectedRevision:value.revision,id:clip.id,clipRevision:clip.revision,expiresAt});};
   button('Extend by default lifetime',edit(new Date(Math.max(Date.now(),Date.parse(clip.expiresAt??'')||0)+value.defaultTtlDays*86400000).toISOString()));button('Keep indefinitely',edit(null));button('Restore finite expiry',edit(new Date(Date.now()+value.defaultTtlDays*86400000).toISOString()));button('Remove acknowledgment',edit('remove'));row.append(text,actions);list.append(row);
  }
  return true;
 };
 const mutate=async(owner,body)=>{if(!adminCurrent(owner))return;await api(adminPath(owner),{method:'POST',body:JSON.stringify(body)});if(!adminCurrent(owner))return;
  try{if(await refresh(owner))window.dispatchEvent(new Event('lifestream-acknowledgments'));}catch(error){if(!adminCurrent(owner))return;snapshot=null;snapshotOwner=null;list.replaceChildren();throw Error('Catalog change committed, but the current catalog could not be refreshed. Refresh acknowledgments to continue. '+error.message);}
 };
 form.onsubmit=event=>{event.preventDefault();perform(async()=>{const owner=adminOwner();stopPreview();cache.clear();const enabled=form.elements.enabled.checked,defaultTtlDays=Number(form.elements.days.value);if((!snapshot||!adminCurrent(snapshotOwner))&&!await refresh(owner))return;if(!adminCurrent(owner)||!snapshot||!adminCurrent(snapshotOwner))return;await mutate(owner,{operation:'configure',expectedRevision:snapshot.revision,enabled,defaultTtlDays});})();};section.querySelector('[data-refresh]').onclick=perform(async()=>{stopPreview();await refresh();});stop.onclick=()=>{stopPreview();status.textContent='Acknowledgment preview stopped.';};
 listen(window,'lifestream-preview-start',event=>{if(event.detail!=='acknowledgment')stopPreview();});
 const clear=()=>{epoch++;stopPreview();snapshot=null;snapshotOwner=null;cache.clear();presentation.dispose();list.replaceChildren();form.reset();status.textContent='Select an Assistant and refresh.';};for(const event of ['lifestream-auth','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-audience'])listen(window,event,clear);const retireRoute=()=>{routeGeneration++;const hadCatalog=!!snapshot||list.childElementCount>0;stopPreview();presentation.dispose();cache.clear();snapshot=null;snapshotOwner=null;list.replaceChildren();if(hadCatalog)status.textContent='Catalog view is out of date. Refresh acknowledgments to continue.';};listen(window,'hashchange',retireRoute);listen(document,'visibilitychange',()=>{if(document.hidden)retireRoute();});listen(window,'pagehide',()=>{clear();void audio?.close();});return {refresh:embedded?()=>refresh():perform(refresh),clear,dispose(){clear();void audio?.close();}};
}
