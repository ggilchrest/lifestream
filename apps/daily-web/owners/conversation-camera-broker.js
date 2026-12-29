import {createCameraFrameAdapter} from '/control/conversation-camera-frames.js';

const hex=/^[0-9a-f]{64}$/u;
const identity=source=>JSON.stringify([source?.profile,source?.endpointId,source?.sessionRevision,source?.sourceRevision,
 source?.deviceDigest,source?.bindingDigest,source?.permission,source?.interpretation,source?.label]);
const matches=(a,b)=>!!a&&!!b&&identity(a)===identity(b);
const stopStream=stream=>{for(const track of stream?.getTracks?.()??[])try{track.stop();}catch{/* Release the rest. */}};
async function digest(deviceId){
 const bytes=new TextEncoder().encode(deviceId);
 try{return [...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(byte=>byte.toString(16).padStart(2,'0')).join('');}
 finally{bytes.fill(0);}
}
function inspect(source,scope){
 if(!source||source.profile!=='lifestream.conversational-vision.browser.v1'||
    !scope.endpointId||scope.endpointId!==source.endpointId||scope.sessionRevision!==source.sessionRevision||
    !Number.isSafeInteger(source.sourceRevision)||source.sourceRevision<1||
    !hex.test(source.deviceDigest)||!hex.test(source.bindingDigest)||typeof source.label!=='string'||!source.label.trim()||
    source.label.length>80||/[\u0000-\u001f\u007f]/u.test(source.label)||
    !['localOnly','configuredRemote'].includes(source.interpretation))throw Error('No matching camera is connected to this conversation.');
 if(source.permission!=='granted')throw Error('Camera permission is unavailable on this device. Review its access before trying again.');
 return Object.freeze({...source});
}

// The device ID stays in this browser. A configured digest is a selection,
// never permission. Capture requires an explicit Enable, a current permission,
// a matching physical resource lease and a clock challenge from the host.
export function browserCameraCapture(){
 const adapter=createCameraFrameAdapter({
  sourceLabel:'Configured camera',
  async prepare({scope,source,signal}){
   const selected=inspect(source,scope);
   const media=navigator.mediaDevices;
   if(!globalThis.isSecureContext||!media?.enumerateDevices||!media?.getUserMedia||!navigator.permissions?.query||
      !globalThis.HTMLVideoElement?.prototype.requestVideoFrameCallback)throw Error('Camera capture is unavailable in this browser. Text and voice remain available.');
   signal.throwIfAborted();
   let permission;
   try{permission=await navigator.permissions.query({name:'camera'});}catch{throw Error('This browser cannot verify camera permission.');}
   signal.throwIfAborted();
   const requirePermission=()=>{
    signal.throwIfAborted();
    if(permission.state!=='granted')throw Error('Allow this site to use the configured camera in your browser settings, then check again.');
   };
   requirePermission();
   const devices=(await media.enumerateDevices()).filter(d=>d.kind==='videoinput'&&d.deviceId&&d.deviceId!=='default');
   if(devices.length>64)throw Error('Camera device inventory is too large to verify.');
   const eligible=[];
   for(const device of devices){
    requirePermission();
    if(await digest(device.deviceId)===selected.deviceDigest)eligible.push(device);
   }
   requirePermission();
   if(eligible.length!==1)throw Error('The selected camera is no longer available. Check the device binding.');
   const id=eligible[0].deviceId;
   let stopped=false,stream,track,video,end,started=false;
   const lifetime=new AbortController();
   const stop=()=>{
    if(stopped)return;
    stopped=true;
    lifetime.abort();
    stopStream(stream);
    if(video){video.pause();video.srcObject=null;video.remove();}
    stream=track=video=null;
   };
   const disconnect=()=>{
    if(stopped)return;
    stop();
    end?.('Camera access changed. Check the source before enabling it again.');
   };
   signal.addEventListener('abort',stop,{once:true,signal:lifetime.signal});
   permission.addEventListener('change',()=>{if(permission.state!=='granted')disconnect();},{signal:lifetime.signal});
   media.addEventListener('devicechange',disconnect,{signal:lifetime.signal});
   return {
    sourceLabel:selected.label,release:stop,
    async start(value){
     if(stopped||started||!value.isCurrent()||!value.lease?.captureActive||value.localExpiresMonotonicMs<=performance.now())
      throw Error('Camera authorization expired.');
     started=true;
     end=value.onEnded;
     requirePermission();
     const max=Math.min(1280,value.negotiation.bounds.maxLongEdgePixels);
     if(!Number.isSafeInteger(max)||max<1)throw Error('The camera limit is unavailable.');
     const requested=performance.now();
     const opened=await media.getUserMedia({audio:false,video:{
      deviceId:{exact:id},width:{max,ideal:Math.min(960,max)},height:{max,ideal:Math.min(720,max)},
      frameRate:{max:Math.min(3,value.negotiation.bounds.maxCaptureFramesPerSecond)}
     }});
     if(stopped||signal.aborted||!value.isCurrent()){stopStream(opened);throw Error('Camera start was cancelled.');}
     stream=opened;
     try{
      requirePermission();
      track=opened.getVideoTracks()[0];
      const valid=()=>{
       if(stopped||signal.aborted||permission.state!=='granted'||track?.readyState!=='live'||track.muted)return false;
       const settings=track.getSettings();
       return settings.deviceId===id&&Number.isInteger(settings.width)&&settings.width>0&&settings.width<=max
        &&Number.isInteger(settings.height)&&settings.height>0&&settings.height<=max;
      };
      if(opened.getTracks().length!==1||!valid())throw Error('The camera does not match the selected source or size.');
      for(const event of ['ended','mute'])track.addEventListener(event,disconnect,{once:true,signal:lifetime.signal});
      video=document.createElement('video');
      video.muted=true;video.playsInline=true;video.srcObject=opened;
      await video.play();
      if(!valid()||!value.isCurrent())throw Error('Camera access was withdrawn during startup.');
      let prior=requested;
      return {stop,tracks:[track],readFrame:({signal:reading})=>new Promise((resolve,reject)=>{
       if(reading.aborted||!valid()||!value.isCurrent())return reject(Error('Camera frame unavailable.'));
       const target=video,abort=AbortSignal.any([reading,lifetime.signal]);
       const cancel=()=>{target.cancelVideoFrameCallback(callback);reject(Error('Camera frame cancelled.'));};
       const callback=target.requestVideoFrameCallback((_time,metadata)=>{
        abort.removeEventListener('abort',cancel);
        const {width,height,captureTime}=metadata;
        if(abort.aborted||!valid()||!value.isCurrent()||width!==target.videoWidth||height!==target.videoHeight||
           !Number.isInteger(width)||!Number.isInteger(height)||Math.min(width,height)<1||Math.max(width,height)>max)
          return reject(Error('The current camera frame is unavailable.'));
        // Presentation time is not capture time. Without an attributable
        // timestamp the host cannot qualify a current scene.
        if(!Number.isFinite(captureTime)||captureTime<prior||captureTime>performance.now())
          return reject(Error('This browser did not provide a current camera capture time.'));
        prior=captureTime;
        resolve({image:target,width,height,capturedMonotonicMs:captureTime,release(){}});
       });
       abort.addEventListener('abort',cancel,{once:true});
      })};
     }catch(error){stop();throw error;}
    }
   };
  }
 });
 return {...adapter,browserSource:true,matches,inspect,
  async prepare(request){
   const prepared=await adapter.prepare(request);
   return {...prepared,async start(input){
    const running=await prepared.start(input);
    let epoch=input,paused=false;
    return {...running,
     renew(value){epoch=value;paused=false;return running.renew(value);},
     pauseForReview(){
      if(paused||!input.isCurrent())throw Error('Camera not ready for review.');
      paused=true;
      const original=epoch;
      running.suspend();
      return ()=>{
       if(!paused||epoch!==original||!input.isCurrent())return;
       paused=false;
       running.renew(original);
      };
     }
    };
   }};
  }
 };
}
