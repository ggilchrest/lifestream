// Output-only use of the existing runtime audio protocol. This class never opens
// an input stream, sends a start request, recognizes speech or calls a provider.
// Give startup a small scheduling cushion. Once queued, preserve the PCM clock;
// arrival jitter must not reinsert a startup delay between contiguous frames.
const START_LEAD_SECONDS=.08, RECOVERY_LEAD_SECONDS=.02;
const nativeOutputPrimes=new WeakMap(),nativeOutputOwnerPrimes=new WeakMap();
// A browser with no usable playback device can leave resume() pending
// forever. Bound only the clock start. A person can still take as much
// time as needed to answer the separate microphone permission prompt.
const starting=new WeakMap();
const startLimitMs=5000;
export function resumeConversationClock(audio){
 return new Promise((resolve,reject)=>{
  const deadline=performance.now()+startLimitMs;
  const timeout=()=>finish(Error('Browser audio startup timed out. Check the audio device and try again.'));
  const cancel=()=>finish(Error('Audio startup was cancelled.'));
  const finish=error=>{
   if(starting.get(audio)!==cancel)return;
   starting.delete(audio);clearTimeout(timer);
   if(error)reject(error);else resolve();
  };
  const timer=setTimeout(timeout,startLimitMs);
  starting.set(audio,cancel);
  // Authorize synchronously on the trusted click, even when setup needs
  // asynchronous history and endpoint checks before it may use this clock.
  try{
   Promise.resolve(audio.resume()).then(()=>{
    if(performance.now()>=deadline)timeout();
    else if(audio.state!=='running')cancel();
    else finish();
   },error=>finish(error||Error('Browser audio failed to start.')));
  }catch(error){finish(error);}
 });
}
export function releaseConversationClock(audio){
 if(!audio)return;
 starting.get(audio)?.();
 if(audio.state!=='closed')void Promise.resolve(audio.close()).catch(()=>{});
}

export class ConversationOutput {
 constructor({onStopped,onComplete,onState,onMessage,onReplyText,onReplyComplete,onReplyAudio,onClosed,onError,socketUrl=()=>`${location.protocol==='https:'?'wss:':'ws:'}//${location.host}/api/runtime/v1/audio`}){Object.assign(this,{onStopped,onComplete,onState,onMessage,onReplyText,onReplyComplete,onReplyAudio,onClosed,onError,socketUrl});this.retired=new Set();this.sources=new Set();this.socket=null;this.audio=null;this.turn=null;this.waiting=false;this.cursor=0;this.generation=0;this.playbackFrames=[];this.playbackScheduledSamples=0;}
 // Metadata only: observers cannot change the direct playback graph or protocol.
 measure(detail,eventName='lifestream-response-playback'){try{globalThis.window?.dispatchEvent(new CustomEvent(eventName,{detail:{...detail,clockCalibration:this.turn?.trace===detail.trace?this.turn.clockCalibration??{status:'uncalibrated'}:this.acknowledgments?.clockCalibration?.()??{status:'uncalibrated'},connectionGeneration:this.generation,clockDomain:'performance.now'}}));}catch{}}
 audioClock(audio){try{const t=audio.getOutputTimestamp?.();return {baseLatencySeconds:Number.isFinite(audio.baseLatency)?audio.baseLatency:null,outputLatencySeconds:Number.isFinite(audio.outputLatency)?audio.outputLatency:null,outputContextTime:Number.isFinite(t?.contextTime)?t.contextTime:null,outputPerformanceTime:Number.isFinite(t?.performanceTime)?t.performanceTime:null};}catch{return {};}}
 observeAnswer(turn,source,audio){
  if(!turn.reply||turn.firstRenderedAudio||turn.renderObservationUnavailable)return;
  try{if(!turn.renderTap){const tap=audio.createScriptProcessor(256,1,1),silent=audio.createGain();silent.gain.value=0;turn.renderTap={tap,silent};tap.connect(silent).connect(audio.destination);const generation=this.generation;
   tap.onaudioprocess=event=>{if(this.turn!==turn||turn.stopped||this.audio!==audio||this.generation!==generation){this.releaseAnswerTap(turn);return;}const samples=event.inputBuffer.getChannelData(0);if(!samples.some(value=>value!==0))return;turn.firstRenderedAudio=true;this.releaseAnswerTap(turn);this.measure({kind:'response-audio-rendered',trace:turn.trace,outputGeneration:turn.trace,firstScheduledSegmentId:turn.firstSegmentId,audioTime:event.playbackTime,observedAt:performance.now(),blockMs:1000*samples.length/audio.sampleRate,renderClock:'AudioProcessingEvent.playbackTime',...this.audioClock(audio)});};
  }source.connect(turn.renderTap.tap);}catch{turn.renderObservationUnavailable=true;this.releaseAnswerTap(turn);}
 }
 releaseAnswerTap(turn){const branch=turn?.renderTap;if(!branch)return;turn.renderTap=null;branch.tap.onaudioprocess=null;for(const source of this.sources){try{source.disconnect(branch.tap);}catch{}}try{branch.tap.disconnect();branch.silent.disconnect();}catch{}}
 get connected(){return this.socket?.readyState===WebSocket.OPEN&&this.audio?.state==='running';}
 // Silent priming owns no WebSocket, capture, transcript or permission.
 primeForSelection(){
  this.close();const token=Object.freeze({}),audio=new AudioContext(),record={owner:this,audio,cancelled:false,ready:null};
  nativeOutputPrimes.set(token,record);nativeOutputOwnerPrimes.set(this,token);
  record.ready=resumeConversationClock(audio).then(()=>{if(record.cancelled||nativeOutputOwnerPrimes.get(this)!==token||audio.state!=='running')throw Error('Audio priming was cancelled.');});void record.ready.catch(()=>{});
  audio.addEventListener('statechange',()=>{if(!record.cancelled&&nativeOutputOwnerPrimes.get(this)===token&&audio.state!=='running')this.cancelPrime(token);});return token;
 }
 cancelPrime(token=nativeOutputOwnerPrimes.get(this)){
  const record=token&&nativeOutputPrimes.get(token);if(!record||record.owner!==this)return;
  record.cancelled=true;nativeOutputPrimes.delete(token);if(nativeOutputOwnerPrimes.get(this)===token)nativeOutputOwnerPrimes.delete(this);releaseConversationClock(record.audio);
 }
 closeForSelection(token){
  const record=nativeOutputPrimes.get(token);if(!record||record.owner!==this||record.cancelled||nativeOutputOwnerPrimes.get(this)!==token)throw Error('Audio priming was cancelled.');
  this.acknowledgments?.clear();this.generation++;this.stop();const socket=this.socket;this.socket=null;socket?.close();const audio=this.audio;this.audio=null;releaseConversationClock(audio);this.onClosed?.();
 }
 async connect(primedToken=null){
  let primed=null,generation,url;
  if(primedToken!==null){primed=nativeOutputPrimes.get(primedToken);if(!primed||primed.owner!==this||primed.cancelled||nativeOutputOwnerPrimes.get(this)!==primedToken)throw Error('Audio priming was cancelled.');this.closeForSelection(primedToken);generation=this.generation;url=this.socketUrl();await primed.ready;if(primed.cancelled||nativeOutputOwnerPrimes.get(this)!==primedToken||primed.audio.state!=='running')throw Error('Audio priming was cancelled.');nativeOutputPrimes.delete(primedToken);nativeOutputOwnerPrimes.delete(this);this.audio=primed.audio;}
  else{this.close();generation=this.generation;url=this.socketUrl();const audio=this.audio=new AudioContext();
   try{await resumeConversationClock(audio);}
   catch(error){if(this.audio===audio)this.close();throw error;}
  }
  if(generation!==this.generation)throw new Error('Output setup was cancelled.');
  const socket=this.socket=new WebSocket(url);
  socket.addEventListener('message',event=>{if(socket!==this.socket)return;try{this.receive(JSON.parse(event.data));}catch(error){this.stop(error.message);this.onError?.(error);}});
  socket.addEventListener('close',()=>{if(socket===this.socket){this.stop('Speech connection closed. Enable output again to reconnect.');this.socket=null;this.onClosed?.();}});
  this.audio.addEventListener('statechange',()=>{if(generation===this.generation&&this.audio?.state!=='running'){this.close();this.onState?.('Browser audio is suspended. Start speech again explicitly.');}});
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>{socket.close();reject(new Error('Speech connection timed out.'));},5000);socket.addEventListener('open',()=>{clearTimeout(timer);resolve();},{once:true});socket.addEventListener('error',()=>{clearTimeout(timer);reject(new Error('Speech connection unavailable.'));},{once:true});socket.addEventListener('close',()=>{clearTimeout(timer);reject(new Error('Speech connection closed.'));},{once:true});});
  if(generation!==this.generation||!this.connected)throw new Error('Output setup was cancelled.');
 }
 expect(){if(!this.connected||this.turn)throw new Error('Speech output is unavailable or occupied.');this.waiting=true;}
 retire(trace){if(trace){this.retired.add(trace);if(this.retired.size>64)this.retired.delete(this.retired.values().next().value);}}
 beginReply(trace){if(this.retired.has(trace)||!this.connected)throw new Error('Voice reply is stale.');this.stop('Interrupted by a voice reply.');this.turn={trace,reply:true,clockCalibration:this.acknowledgments?.clockCalibration?.()??{status:'uncalibrated'},frames:[],text:'',samples:0,sequence:0,terminal:false,accepted:true,stopped:false,completed:false,pendingAudio:[],segments:new Set(),segment:null,segmentSamples:0};this.replyProgress();}
 replyProgress(){const turn=this.turn;if(!turn?.reply||turn.stopped)return;clearTimeout(turn.timer);turn.timer=setTimeout(()=>this.stop('Voice reply stopped making progress.'),120000);}
 receive(message){
  if(this.onMessage?.(message)===true)return;
  const trace=message.interactionTraceId??message.event?.interactionTraceId;
  if(message.type==='error')throw new Error(message.problem?.message||'Audio transport failed.');
  if(!trace||this.retired.has(trace)||!this.waiting&&!this.turn)return;
  if(['acknowledgment','acknowledgmentRetired'].includes(message.type)&&(!this.turn?.reply||this.turn.trace!==trace))return;
  if(this.turn&&this.turn.trace!==trace)throw new Error('Unexpected concurrent speech output.');
  if(!this.turn){this.turn={trace,frames:[],text:'',samples:0,sequence:0,terminal:false,accepted:false,stopped:false,completed:false};this.turn.timer=setTimeout(()=>this.stop('Speech delivery metadata was not received; output discarded.'),5000);}
  const turn=this.turn;
  if(turn.stopped)return;
  if(message.type==='stopPlayback'){this.stop('Speech stopped by the runtime.');return;}
  if(message.type==='response'){
   const payload=message.event.payload;
   if(payload.type==='textDelta'){if(turn.terminal||typeof payload.text!=='string'||turn.text.length+payload.text.length>(turn.reply?64000:8000))throw new Error('Invalid speech text stream.');turn.text+=payload.text;if(payload.text.length)this.replyProgress();if(turn.reply)this.onReplyText?.(trace,turn.text);}
   if(payload.type==='terminal'&&turn.reply&&!turn.terminal&&['failed','interrupted'].includes(payload.state)){
    this.stop(payload.error?.message||'Voice turn ended. You can speak again.',false);
    return;
   }
   if(payload.type==='terminal'){if(turn.terminal||payload.state!=='completed')throw new Error(payload.error?.message||'Speech did not complete.');turn.ackRetired=true;if(!turn.firstScheduledAudio)this.acknowledgments?.stop();turn.terminal=true;this.maybeComplete();}
  }
  if(message.type==='acknowledgmentRetired'){if(message.outputGeneration!==undefined&&message.outputGeneration!==trace)return;this.measure({kind:'acknowledgment-retire-received',trace,outputGeneration:message.outputGeneration??trace,reason:['lookupSettled','answerReady','cancelled'].includes(message.reason)?message.reason:'unknown',observedAt:performance.now()},'lifestream-acknowledgment-playback');turn.ackRetired=true;if(message.reason==='cancelled'||!['lookupSettled','answerReady'].includes(message.reason)||!this.acknowledgments?.started(trace))this.acknowledgments?.stop();return;}
  if(message.type==='acknowledgment'){if(message.outputGeneration!==undefined&&message.outputGeneration!==trace)return;this.measure({kind:'acknowledgment-offer-received',trace,outputGeneration:message.outputGeneration??trace,observedAt:performance.now()},'lifestream-acknowledgment-playback');try{if(turn.reply&&!turn.ackOffered&&!turn.ackRetired&&!turn.terminal){turn.ackOffered=true;this.acknowledgments?.play(trace,message.catalog,{responseReady:turn.samples>0,clockCalibration:turn.clockCalibration});}}catch{this.acknowledgments?.stop();}return;}
  if(message.type==='audio'){
   turn.ackRetired=true;if(!this.acknowledgments?.started(trace))this.acknowledgments?.stop();
   if(turn.terminal)throw new Error('Audio arrived after synthesis completion.');
   const frame=message.chunk?.frame;
   if(turn.reply&&message.chunk?.segmentId!==turn.segment){const segment=message.chunk?.segmentId;if(typeof segment!=='string'||!segment||segment.length>200||turn.segments.has(segment)||turn.segments.size>=128)throw new Error('Invalid voice speech segment.');turn.segments.add(segment);turn.segment=segment;turn.sequence=0;turn.segmentSamples=0;}
   if(frame?.format?.encoding!=='pcm_s16le'||frame.format.sampleRateHz!==48000||frame.format.channels!==1||frame.sequence!==turn.sequence||frame.sampleOffset!==(turn.reply?turn.segmentSamples:turn.samples)||!Number.isInteger(frame.sampleCount)||frame.sampleCount<1||frame.sampleCount>4800||turn.samples+frame.sampleCount>48000*(turn.reply?900:60))throw new Error('Invalid speech frame sequence or format.');
   const bytes=Uint8Array.from(atob(frame.dataBase64),c=>c.charCodeAt(0));if(bytes.length!==frame.sampleCount*2)throw new Error('Invalid speech frame length.');
   // Store metadata beside each PCM buffer. A later segment can arrive
   // before this one reaches the scheduling window.
   const {segmentId,timing}=message.chunk;
   if(turn.frameSegment!==segmentId){turn.frameSegment=segmentId;turn.frameSegmentStart=turn.samples;}
   if(timing && !turn.timingPin && frame.sequence===0)turn.timingPin={
    outputOwner:timing.outputOwner,voiceRevision:timing.voiceRevision,adapterId:timing.adapterId,
    adapterRevision:timing.adapterRevision,mappingRevision:timing.mappingRevision,cueSet:timing.cueSet
   };
   const coordinates={segmentId,frameId:frame.frameId,frameOffset:turn.samples-(turn.frameSegmentStart??0),
    frameCount:frame.sampleCount,sampleRateHz:frame.format.sampleRateHz,...(timing?{timing,...turn.timingPin}:{})};
   this.replyProgress();turn.samples+=frame.sampleCount;turn.sequence++;if(turn.reply)turn.segmentSamples+=frame.sampleCount;
   if(turn.reply){
    if(turn.pendingAudio.length>=4096)throw new Error('Voice audio buffer is full.');
    turn.pendingAudio.push({bytes,coordinates});
    this.drainReply(turn);
   }else if(turn.accepted)this.play(bytes,coordinates);else{if(turn.frames.length>=64)throw new Error('Speech metadata buffer exceeded its limit.');turn.frames.push({bytes,coordinates});}
  }
  this.bind();
 }
 accept(delivery){
  if(!this.connected||Date.parse(delivery.expiresAt)<=Date.now())return Promise.reject(new Error('Speech output is stale.'));
  return new Promise((resolve,reject)=>{const timer=setTimeout(()=>{this.stop('Speech stream did not match its receipt.');},5000);this.binding={delivery,resolve:()=>{clearTimeout(timer);resolve();},reject:error=>{clearTimeout(timer);reject(error);}};this.bind();});
 }
 bind(){
  if(!this.binding||!this.turn)return;const {delivery,resolve,reject}=this.binding;
  if(this.turn.trace===delivery.interactionId&&delivery.text.startsWith(this.turn.text)&&this.turn.text!==delivery.text)return;
  this.binding=null;try{
  const turn=this.turn;if(!this.connected||!turn||turn.stopped||turn.trace!==delivery.interactionId||turn.text!==delivery.text||Date.parse(delivery.expiresAt)<=Date.now())throw new Error('Speech receipt does not match current output.');
  clearTimeout(turn.timer);turn.accepted=true;this.waiting=false;
  turn.timer=setTimeout(()=>this.stop('Speech playback expired before a completion receipt.'),Math.max(1,Date.parse(delivery.expiresAt)-Date.now()));
  for(const {bytes,coordinates} of turn.frames)this.play(bytes,coordinates);turn.frames=[];this.maybeComplete();resolve();
  }catch(error){reject(error);this.stop(error.message);}
 }
 drainReply(turn){
  while(this.turn===turn&&!turn.stopped&&turn.pendingAudio.length&&this.cursor-this.audio.currentTime<=3){
   const {bytes,coordinates}=turn.pendingAudio.shift();
   this.play(bytes,coordinates);
  }
 }
 play(bytes,coordinates={}){
  if(!this.connected||!this.turn||this.turn.stopped)throw new Error('Speech output is unavailable.');
  const turn=this.turn,audio=this.audio;if(this.cursor-audio.currentTime>3)throw new Error('Speech playback exceeded its bounded lookahead.');
  const buffer=audio.createBuffer(1,bytes.length/2,48000),view=new DataView(bytes.buffer),channel=buffer.getChannelData(0);
  for(let i=0;i<channel.length;i++)channel[i]=view.getInt16(i*2,true)/32768;
  const priorCursor=this.cursor;
  const source=audio.createBufferSource();source.buffer=buffer;source.connect(audio.destination);const first=this.playbackScheduledSamples===0;
  // A new synthesis segment changes sample coordinates. It does not
  // restart the device or displace speech already queued for this reply.
  const lead=first?START_LEAD_SECONDS:this.cursor<=audio.currentTime?RECOVERY_LEAD_SECONDS:0;
  this.cursor=Math.max(this.cursor,audio.currentTime+lead);this.sources.add(source);
  source.addEventListener('ended',()=>{this.sources.delete(source);source.disconnect();if(this.turn===turn){if(turn.reply)this.drainReply(turn);this.maybeComplete();}},{once:true});
  if(turn.playbackEpoch===undefined||this.cursor>priorCursor+1/48000)turn.playbackEpoch=(turn.playbackEpoch??0)+1;
  this.playbackFrames=this.playbackFrames.filter(frame=>frame.end>audio.currentTime);
  this.playbackFrames.push({coordinates,playbackEpoch:turn.playbackEpoch,offset:this.playbackScheduledSamples,
   start:this.cursor,end:this.cursor+buffer.duration,samples:buffer.getChannelData(0),trace:turn.trace,
   rate:coordinates.sampleRateHz??48000});this.playbackScheduledSamples+=bytes.length/2;
  if(turn.reply&&!turn.firstScheduledAudio){turn.firstSegmentId=coordinates.segmentId??turn.segment;this.acknowledgments?.stopAt?.(turn.trace,this.cursor);}this.observeAnswer(turn,source,audio);source.start(this.cursor);if(turn.reply&&!turn.firstScheduledAudio){turn.firstScheduledAudio=true;this.onReplyAudio?.({kind:'response-audio-scheduled',trace:turn.trace,outputGeneration:turn.trace,connectionGeneration:this.generation,segmentId:turn.firstSegmentId,audioTime:this.cursor,observedAt:performance.now(),clockDomain:'performance.now',clockCalibration:turn.clockCalibration,...this.audioClock(audio)});}this.cursor+=buffer.duration;this.onState('Playing speech');
 }
 maybeComplete(){const turn=this.turn;if(!turn||turn.stopped||turn.completed||!turn.accepted||!turn.terminal||!turn.samples||turn.pendingAudio?.length||this.sources.size)return;turn.completed=true;this.releaseAnswerTap(turn);clearTimeout(turn.timer);this.turn=null;this.retire(turn.trace);this.settled(turn,'completed');if(turn.reply)this.onReplyComplete?.(turn.trace);else this.onComplete(turn.trace);}
 playbackSample(){const audio=this.audio,turn=this.turn;if(!audio||!turn||audio.state!=='running')return {playing:false,amplitude:0};if(this.acknowledgments?.playing){const cue=this.acknowledgments.sample();if(cue.playing)return cue;}const now=audio.currentTime;this.playbackFrames=this.playbackFrames.filter(frame=>frame.end>now);const frame=this.playbackFrames.find(frame=>frame.trace===turn.trace&&frame.start<=now&&now<frame.end);if(!frame)return {playing:false,amplitude:0};const start=Math.max(0,Math.floor((now-frame.start)*frame.rate)),end=Math.min(frame.samples.length,start+480);let energy=0;for(let i=start;i<end;i++)energy+=frame.samples[i]**2;return {...frame.coordinates,playing:true,amplitude:Math.sqrt(energy/Math.max(1,end-start)),trace:turn.trace,
   playbackEpoch:frame.playbackEpoch,sampleRateHz:frame.rate,sampleOffset:(frame.coordinates?.frameOffset??frame.offset)+start,
   outputSampleOffset:frame.offset+start,clock:'AudioContext.currentTime'};}
 settled(turn,outcome){if(!turn||this.socket?.readyState!==WebSocket.OPEN||!Number.isSafeInteger(turn.samples))return;try{this.socket.send(JSON.stringify({type:'playbackSettled',interactionTraceId:turn.trace,outcome,receivedSamples:turn.samples}));}catch{/* The runtime retains ownership until expiry when the report cannot arrive. */}}
 stop(reason='Stopped locally',interrupt=true){this.acknowledgments?.stop();this.playbackFrames=[];this.playbackScheduledSamples=0;const binding=this.binding;this.binding=null;binding?.reject(new Error(reason));const turn=this.turn;this.waiting=false;if(turn){this.releaseAnswerTap(turn);this.retire(turn.trace);turn.stopped=true;clearTimeout(turn.timer);if(interrupt&&this.socket?.readyState===WebSocket.OPEN){try{this.socket.send(JSON.stringify({type:'interrupt',interactionTraceId:turn.trace,reason}));}catch{/* Always stop local sources even when transport fails. */}}}for(const source of this.sources){try{source.stop();}catch{}source.disconnect();}this.sources.clear();if(turn?.reply)this.measure({kind:'response-audio-stopped',trace:turn.trace,outputGeneration:turn.trace,scheduled:!!turn.firstScheduledAudio,rendered:!!turn.firstRenderedAudio,audioTime:this.audio?.currentTime??null,observedAt:performance.now(),...this.audioClock(this.audio)});this.settled(turn,'stopped');this.turn=null;this.cursor=this.audio?.currentTime??0;this.onStopped(turn?.trace,reason);}
 close(){this.cancelPrime();this.acknowledgments?.clear();this.generation++;this.stop();const socket=this.socket;this.socket=null;socket?.close();const audio=this.audio;this.audio=null;releaseConversationClock(audio);this.onClosed?.();}
}
