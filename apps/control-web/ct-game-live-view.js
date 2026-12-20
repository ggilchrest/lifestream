/** Read-only live JPEG/Opus playback. The original context transport owns
 * authentication; media never supplies controller input or model observations. */
export function installCtLiveView({request,current,document:doc=globalThis.document,onFrame=()=>{}}){
 const root=doc.createElement('section'),image=doc.createElement('img'),controls=doc.createElement('div'),mute=doc.createElement('button'),volume=doc.createElement('input'),status=doc.createElement('span'),retry=doc.createElement('button');
 root.className='ct-live-media';root.hidden=true;root.setAttribute('aria-label','Live game video and audio');image.alt='Live owned game video';image.style && (image.style.imageRendering='pixelated');mute.type=retry.type='button';mute.textContent='Unmute game';retry.textContent='Reconnect live view';retry.hidden=true;volume.type='range';volume.min='0';volume.max='100';volume.value='70';volume.setAttribute('aria-label','Game volume');controls.append(mute,volume,status,retry);root.append(image,controls);
 let controller=null,runId=null,disposed=false,hasFrame=false,decoding=false,imageUrl=null,audio=null,gain=null,decoder=null,muted=true,timestamp=0,nextAudioAt=0;const sources=new Set();
 const clearAudio=()=>{for(const source of sources)try{source.stop();}catch{}sources.clear();nextAudioAt=0;try{decoder?.close();}catch{}decoder=null;if(audio){void audio.close().catch(()=>{});audio=null;gain=null;}};
 const stop=()=>{muted=true;mute.textContent='Unmute game';controller?.abort();controller=null;hasFrame=false;root.hidden=true;image.hidden=true;image.src='';if(imageUrl)URL.revokeObjectURL(imageUrl);imageUrl=null;clearAudio();};
 const playAudio=data=>{
  if(muted||!audio||!gain||!current())return;
  try{
   if(!decoder){decoder=new AudioDecoder({output:frame=>{try{if(muted||!audio||!gain||!current()||frame.numberOfChannels!==2||frame.numberOfFrames>5760)return;const buffer=audio.createBuffer(2,frame.numberOfFrames,frame.sampleRate);for(let channel=0;channel<2;channel++){const samples=new Float32Array(frame.numberOfFrames);frame.copyTo(samples,{planeIndex:channel,format:'f32-planar'});buffer.copyToChannel(samples,channel);}if(nextAudioAt-audio.currentTime>.2){for(const source of sources)try{source.stop();}catch{}sources.clear();nextAudioAt=0;}nextAudioAt=Math.max(audio.currentTime+.03,nextAudioAt);const source=audio.createBufferSource();source.buffer=buffer;source.connect(gain);sources.add(source);source.onended=()=>sources.delete(source);source.start(nextAudioAt);nextAudioAt+=buffer.duration;}finally{frame.close();}},error:()=>{status.textContent='Game audio unavailable.';}});decoder.configure({codec:'opus',sampleRate:48000,numberOfChannels:2});}
   if(decoder.decodeQueueSize>8)return;decoder.decode(new EncodedAudioChunk({type:'key',timestamp,data}));timestamp+=20000;
  }catch{status.textContent='Game audio unavailable.';}
 };
 const start=async selected=>{
  stop();if(disposed||!current())return;runId=selected;const owned=new AbortController();controller=owned;root.hidden=false;image.hidden=true;status.textContent='Connecting live view…';retry.hidden=true;let metadata=null;
  try{
   const response=await request('/api/runtime/v1/game-session/media',{},true,{responseType:'response',signal:owned.signal});if(!response?.body||!/^application\/x-lifestream-game-media(?:;|$)/i.test(response.headers.get('content-type')??''))throw Error('Live media unavailable');
   const reader=response.body.getReader();let pending=new Uint8Array(0);
   try{for(;;){const {done,value}=await reader.read();if(done)break;if(disposed||owned.signal.aborted||!current())break;const joined=new Uint8Array(pending.length+value.length);joined.set(pending);joined.set(value,pending.length);pending=joined;if(pending.length>2162693)throw Error('Live media bound');
    while(pending.length>=5){const length=new DataView(pending.buffer,pending.byteOffset,pending.byteLength).getUint32(0);if(length<2||length>2097153)throw Error('Live media packet');if(pending.length<length+4)break;const kind=pending[4],data=pending.slice(5,4+length);pending=pending.slice(4+length);
     if(!metadata){if(kind!==1||data.length>4096)throw Error('Live media identity');metadata=JSON.parse(new TextDecoder().decode(data));if(metadata.schemaVersion!=='ct-live-media/1'||metadata.runId!==selected||metadata.sampleRate!==48000||metadata.channels!==2||!Number.isSafeInteger(metadata.width)||!Number.isSafeInteger(metadata.height)||metadata.width<256||metadata.width>1280||metadata.height<224||metadata.height>720)throw Error('Live media identity');}
     else if(kind===2){if(decoding)continue;decoding=true;const url=URL.createObjectURL(new Blob([data],{type:'image/jpeg'}));image.src=url;void image.decode().then(()=>{if(disposed||controller!==owned||owned.signal.aborted||!current()){URL.revokeObjectURL(url);return;}if(imageUrl)URL.revokeObjectURL(imageUrl);imageUrl=url;hasFrame=true;image.hidden=false;root.hidden=false;status.textContent='Live game view';onFrame();}).catch(()=>URL.revokeObjectURL(url)).finally(()=>{decoding=false;});}
     else if(kind===3){if(data.length>4096)throw Error('Live audio bound');playAudio(data);}else throw Error('Live media type');
    }
   }}finally{void reader.cancel().catch(()=>{});reader.releaseLock();}
   if(!owned.signal.aborted)throw Error('Live stream ended');
  }catch{if(controller===owned&&!disposed&&!owned.signal.aborted){stop();root.hidden=false;status.textContent='Live view disconnected.';retry.hidden=false;}}
 };
 mute.addEventListener('click',async()=>{muted=!muted;mute.textContent=muted?'Unmute game':'Mute game';if(muted){clearAudio();return;}try{const Audio=globalThis.AudioContext??globalThis.webkitAudioContext;if(!Audio||typeof globalThis.AudioDecoder!=='function')throw Error();audio=new Audio({sampleRate:48000});gain=audio.createGain();gain.gain.value=Math.max(0,Math.min(1,Number(volume.value)/100));gain.connect(audio.destination);await audio.resume();}catch{muted=true;mute.textContent='Unmute game';status.textContent='Game audio unavailable in this browser.';clearAudio();}});
 volume.addEventListener('input',()=>{if(gain)gain.gain.value=Math.max(0,Math.min(1,Number(volume.value)/100));});retry.addEventListener('click',()=>{if(runId)void start(runId);});
 return {root,get hasFrame(){return hasFrame;},sync(value,active){if(!active||!value?.available||typeof value.runId!=='string'||!/^[a-f0-9-]{36}$/.test(value.runId)){stop();runId=null;return;}if(runId!==value.runId)void start(value.runId);},dispose(){disposed=true;stop();runId=null;}};
}
