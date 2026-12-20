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
