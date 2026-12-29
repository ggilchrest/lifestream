// The pinned engine packages its playback worklet as a data URL. The
// private viewer permits blob modules only. Repackage the exact known
// playback source without allowing data scripts or microphone worklets.
const playbackDigest='a8b318a015679d294fa87f784d9a5cc72a7102cc322ed27dd571e331b3d72e38';
const prefix='data:text/javascript;charset=utf-8,';
export async function verifiedPlaybackSource(url){
 if(typeof url!=='string'||url.length>100000||!url.startsWith(prefix))throw Error('Unexpected audio source');
 const source=decodeURIComponent(url.slice(prefix.length));
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(source));
 const digest=Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
 if(digest!==playbackDigest)throw Error('Unexpected audio module version');
 return source;
}
// The pinned primary decoder checks its last buffer report before
// admitting Opus. Its ordinary status poll is 500 ms apart. If one poll
// sees 80 ms (the normal high-water mark), an already drained queue can
// otherwise remain closed until the next poll. Ask the original verified
// worklet for a fresh duration. Never overwrite or infer the queue depth.
export function refreshPlaybackStatus(win,context,port){
 let timer=null,disposed=false,since=-Infinity,requests=0;
 const cancel=()=>{
  if(timer!==null)win.clearTimeout(timer);
  timer=null;
 };
 const dispose=()=>{
  if(disposed)return;
  disposed=true;cancel();
  context.removeEventListener('statechange',changed);
  port.removeEventListener('message',measured);
 };
 const changed=()=>{if(context.state==='closed')dispose();else if(context.state!=='running')cancel();};
 const measured=({data})=>{
  if(disposed||data?.type!=='audioBufferSize')return;
  if(context.state!=='running'||!Number.isFinite(data.durationMs)||data.durationMs<80){cancel();return;}
  if(timer!==null)return;
  const now=win.performance.now();
  if(now-since>=500){since=now;requests=0;}
  if(requests>=16)return;
  timer=win.setTimeout(()=>{
   timer=null;
   if(disposed||context.state!=='running')return;
   requests++;
   try{port.postMessage({type:'getBufferSize'});}catch{dispose();}
  },20);
 };
 context.addEventListener('statechange',changed);
 port.addEventListener('message',measured);
 return dispose;
}

// Stopping a working output retires its decoder. The picture and input
// lease have independent lifetimes. Never resume the old audio queue in
// a later context or mistake waiting for the first gesture for a loss.
export function watchPlaybackLifetime(context,node,lost,delayChanged){
 let playing=context.state==='running',ended=false,delayed=false;
 // Observe the output's own estimate on already scheduled buffer reports.
 // This is advisory. It never switches a route, delays video or changes
 // input ownership. Send only the transition, never device details.
 const latency=()=>{
  if(ended||context.state!=='running'||!delayChanged)return;
  const seconds=context.outputLatency;
  if(!Number.isFinite(seconds)||seconds<=0||delayed===(seconds>.1))return;
  delayed=seconds>.1;delayChanged(delayed);
 };
 const report=event=>{if(event.data?.type==='audioBufferSize')latency();};
 const stop=()=>{
  if(ended)return;
  ended=true;
  context.removeEventListener('statechange',check);
  context.removeEventListener('sinkchange',latency);
  node.port?.removeEventListener('message',report);
  node.removeEventListener('processorerror',broken);
 };
 const fail=reason=>{if(!ended){stop();lost(reason);}};
 const check=()=>{
  if(context.state==='running'){playing=true;latency();}
  else if(playing||context.state==='closed')fail('interrupted');
 };
 const broken=()=>fail('decoder');
 context.addEventListener('statechange',check);
 node.addEventListener('processorerror',broken);
 context.addEventListener('sinkchange',latency);
 node.port?.addEventListener('message',report);
 latency();
 return stop;
}

export function installDesktopSound(win,granted,onUnavailable,delayChanged){
 const prototype=win.AudioWorklet?.prototype;
 if(!prototype?.addModule){if(granted)onUnavailable();return ()=>{};}
 const verified=new WeakSet();
 let closed=false,release;
 const original=prototype.addModule;
 prototype.addModule=async function(url,options){
  if(!granted||closed)throw Error('This is a silent viewer.');
  let blob;
  try{
   const source=await verifiedPlaybackSource(url);
   blob=URL.createObjectURL(new Blob([source],{type:'text/javascript'}));
   if(closed)throw Error('Playback withdrawn.');
   const result=await original.call(this,blob,options);
   if(closed)throw Error('Playback withdrawn.');
   verified.add(this);
   return result;
  }catch(error){if(!closed)onUnavailable();throw error;}
  finally{if(blob)URL.revokeObjectURL(blob);}
 };
 if(granted&&win.AudioWorkletNode){
  const Native=win.AudioWorkletNode;
  win.AudioWorkletNode=class ViewerPlayback extends Native{
   constructor(context,name,options){
    const playback=name==='audio-frame-processor';
    if(closed||playback&&!verified.has(context.audioWorklet))throw Error('Playback not admitted.');
    super(context,name,options);
    if(!playback)return;
    release?.();
    const dispose=refreshPlaybackStatus(win,context,this.port);
    const lifetime=watchPlaybackLifetime(context,this,reason=>{
     if(closed)return;
     closed=true;release?.();release=null;
     onUnavailable(reason);
    },delayChanged);
    release=()=>{
     lifetime();dispose();
     try{this.disconnect();}catch{/* already retired by the decoder */}
     try{this.port.close();}catch{/* already retired by the decoder */}
    };
   }
  };
 }
 return ()=>{if(!closed){closed=true;release?.();release=null;}};
}
