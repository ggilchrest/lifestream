const token=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const fail=()=>Object.assign(Error('camera_presence_native_unavailable'),{code:'camera_presence_native_unavailable'});
const exact=(v,keys)=>!!v&&typeof v==='object'&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>{const d=Object.getOwnPropertyDescriptor(v,k);return !!d&&Object.hasOwn(d,'value');});
// Transport to an already configured Ubuntu HOST capture owner only. This code
// has no browser/Windows media factory, device enumeration or permission prompt.
export function createNativeUbuntuPresenceCapture({api,newId=()=>crypto.randomUUID(),document:doc=document}={}){
 let active=null,version=0,disposed=false;
 const stop=()=>{version++;const old=active;active=null;old?.controller.abort();};
 const captureAndSubmit=async({setup,result,isCurrent,signal}={})=>{
  const entered=version;if(disposed||active||typeof api!=='function'||typeof isCurrent!=='function'||setup?.state!=='reviewable'||setup.permission!=='granted'||result?.state!=='frameRequired'||!token(result.channel?.channelId)||result.configurationRevision!==setup.configurationRevision||result.reviewRevision!==setup.reviewRevision||signal?.aborted||doc.hidden||isCurrent()!==true||disposed||version!==entered)throw fail();
  const op={controller:new AbortController(),version:++version};active=op;
  const current=()=>!disposed&&active===op&&version===op.version&&!op.controller.signal.aborted&&!signal?.aborted&&!doc.hidden&&isCurrent()===true&&!disposed&&active===op&&version===op.version&&!op.controller.signal.aborted&&!signal?.aborted&&!doc.hidden;
  const abort=()=>{if(active===op)stop();};signal?.addEventListener('abort',abort,{once:true});
  try{
   if(!current())throw fail();const id=newId();if(typeof id!=='string'||!/^[-a-zA-Z0-9_]{16,80}$/.test(id)||!current())throw fail();
   const value=await api('/api/runtime/v1/camera-presence/operations',{method:'POST',signal:op.controller.signal,body:JSON.stringify({operation:'captureNativeFrame',expectedRevision:setup.configurationRevision,reviewRevision:setup.reviewRevision,idempotencyKey:id,channelId:result.channel.channelId})});
   if(!current()||!exact(value,['version','state','configurationRevision','reviewRevision','frame'])||value.version!==1||value.state!=='nativeFrameCompleted'||value.configurationRevision!==setup.configurationRevision||value.reviewRevision!==setup.reviewRevision||!exact(value.frame,['version','state','configurationRevision'])||value.frame.version!==1||!['stored','supported','uncertain','incomplete','unavailable'].includes(value.frame.state)||value.frame.configurationRevision!==setup.configurationRevision||!current())throw fail();
   return Object.freeze({...value.frame});
  }finally{signal?.removeEventListener('abort',abort);op.controller.abort();if(active===op)active=null;}
 };
 return Object.freeze({configured:typeof api==='function',captureAndSubmit,stop,dispose(){if(disposed)return;disposed=true;stop();}});
}
