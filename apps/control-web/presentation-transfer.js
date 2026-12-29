// Only approved presentation callers opt into a bounded, progress-aware read.
export async function readResourceBody(response,{bytes,onProgress},signal,current){
 if(!Number.isSafeInteger(bytes)||bytes<1||bytes>192*1024*1024||typeof onProgress!=='function'||!response.body)throw Error('Invalid presentation resource stream.');
 signal?.throwIfAborted();if(!current())throw Error('Presentation resource owner changed.');
 const buffer=new Uint8Array(bytes),reader=response.body.getReader();let received=0,reported=0,complete=false;
 try{
  for(;;){signal?.throwIfAborted();if(!current())throw Error('Presentation resource owner changed.');const {done,value}=await reader.read();signal?.throwIfAborted();if(!current())throw Error('Presentation resource owner changed.');if(done)break;
   if(received+value.byteLength>bytes)throw Error('Package resource size changed.');buffer.set(value,received);received+=value.byteLength;
   if(received-reported>=1024*1024||received===bytes){reported=received;onProgress(received,bytes);}
  }
  if(received!==bytes)throw Error('Package resource size changed.');complete=true;return buffer.buffer;
 }finally{if(!complete)void reader.cancel().catch(()=>{});reader.releaseLock();}
}

// Preserve the existing initial/stall limit. Extend the deadline only while
// actual declared resource bytes are arriving, with a finite size-based cap.
export function createPresentationLoadDeadline(controller,items,{enabled=true,current,onProgress}={}){
 const bytes=items.flatMap(item=>item.manifest?.resources??[]).reduce((sum,r)=>sum+(Number.isSafeInteger(r.bytes)&&r.bytes>0?r.bytes:0),0);
 let timedOut=false;const expire=()=>{timedOut=true;controller.abort(new Error('Appearance loading timed out.'));};let timer=setTimeout(expire,30000),overallTimer;
 const progressEnabled=enabled&&bytes>=32*1024*1024;
 if(progressEnabled)overallTimer=setTimeout(expire,Math.min(300000,30000+Math.ceil(bytes/(1024*1024))*1000));
 return {get timedOut(){return timedOut;},progress:progressEnabled?(received,total)=>{if(controller.signal.aborted||!current()){controller.abort();return;}clearTimeout(timer);timer=setTimeout(expire,30000);onProgress(received,total);}:undefined,dispose(){clearTimeout(timer);clearTimeout(overallTimer);}};
}

// A shared package can be withdrawn while a tab is open, even while its
// resources are loading. Recheck only the metadata. An unchanged catalog
// must leave the renderer, the user's draft choice and playback alone.
export function watchSharedAppearances({visible,read,retire,refresh,active}) {
 let shared=null,timer=null,checking=false;
 const missing=(next,old)=>!next?.packages?.some(item=>item.id===old.id&&item.digest===old.digest);
 const revoked=next=>shared?.packages.some(old=>active(old)&&missing(next,old));
 const check=async()=>{
  if(!shared||checking||!visible())return;
  const previous=shared;
  checking=true;
  try{
   const next=await read();
   if(previous!==shared)return;
   if(revoked(next))retire();
   else if(next.packages.length!==shared.packages.length||shared.packages.some(old=>missing(next,old)))refresh();
  }catch(error){
   if(previous===shared&&[401,403].includes(error?.status))retire();
  }finally{checking=false;}
 };
 const clear=()=>{
  clearInterval(timer);
  timer=null;
  shared=null;
 };
 const accept=value=>{
  if(revoked(value)){retire();return false;}
  if(value?.sharedCatalog===true){
   shared=value;
   timer??=setInterval(check,10000);
  }else clear();
  return true;
 };
 // A grant may be revoked after the last resource response and before
 // its asynchronous decoder completes. Check the actual owner again.
 const confirm=async(item,endpointId,signal)=>{
  const before=shared;
  if(!before||item?.id==='neutral')return true;
  if(!visible()||missing(before,item)||signal?.aborted)return false;
  let next;
  try{next=await read(signal);}catch{
    if(before===shared&&!signal?.aborted)retire();
    return false;
  }
  if(signal?.aborted||!visible()||before!==shared)return false;
  if(!next?.sharedCatalog||next.endpointId!==endpointId||missing(next,item)||revoked(next)){
   retire();return false;
  }
  const selected=next.selection?.override??next.selection?.default;
  if(selected?.id!==item.id||selected.digest!==item.digest)return false;
  return accept(next);
 };
 return {accept,clear,confirm};
}
