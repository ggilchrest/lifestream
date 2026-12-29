// A write to the HTTP socket is not a browser receipt. This owner lives for
// one response only. It cannot supply text, resurrect a turn or retry an effect.
type Scope={actorId:string;sessionId:string;contextRef:string};
export type TextProgressPort={
  start:(interactionId:string,commit:(length:number)=>void)=>void;
  offer:(length:number)=>void;
  settle:(signal:AbortSignal)=>Promise<boolean>;
  retire:()=>void;
};
type Active={owner:Scope;requestId:string;report:(through:number,stop:boolean)=>boolean};
export class TextProgress {
 private active=new Map<string,Active>();
 reserve(owner:Scope,requestId:string,eligible:()=>boolean,stop:()=>void):TextProgressPort{
  let interaction:string|undefined,record:Active|undefined,offered=0,received=0;
  let finish:(()=>void)|undefined;
  const pending=new Set<number>();
  const retire=()=>{
   if(interaction&&this.active.get(interaction)===record)this.active.delete(interaction);
   pending.clear();finish?.();finish=undefined;record=undefined;
  };
  return {
   start:(interactionId,commit)=>{
    if(interaction||this.active.has(interactionId)||this.active.size>=512)throw Error('Text progress unavailable');
    interaction=interactionId;
    record={owner,requestId,report:(through,stopped)=>{
     if(stopped){stop();retire();return true;}
     if(through===received)return true;
     if(through<received||!pending.has(through)||!eligible())return false;
     received=through;
     for(const value of pending)if(value<=through)pending.delete(value);
     commit(received);
     if(received===offered)finish?.();
     return true;
    }};
    this.active.set(interactionId,record);
   },
   offer:length=>{
    if(!record||!Number.isSafeInteger(length)||length<=offered||length>32768)return;
    offered=length;pending.add(length);
    if(pending.size>256)pending.delete(pending.values().next().value!);
   },
   settle:async signal=>{
    // A fully buffered response may have had no opportunity to acknowledge
    // any text. The normal completed-generation receipt still applies to it.
    if(!signal.aborted&&record&&received>0&&received<offered){
     await new Promise<void>(resolve=>{
      const done=()=>{clearTimeout(timer);signal.removeEventListener('abort',done);finish=undefined;resolve();};
      const timer=setTimeout(done,1500);finish=done;signal.addEventListener('abort',done,{once:true});
     });
    }
    return !!record&&!signal.aborted&&eligible()&&(received===0||received===offered);
   },
   retire,
  };
 }
 report(owner:Scope,input:Record<string,unknown>){
  const id=input.interactionId;
  if(Object.keys(input).sort().join()!=='interactionId,operation,requestId,through,version'||input.version!==1||
    typeof id!=='string'||id.length!==36||typeof input.requestId!=='string'||
    !Number.isSafeInteger(input.through)||Number(input.through)<0||Number(input.through)>32768||
    input.operation!=='received'&&input.operation!=='stop')return false;
  const current=this.active.get(id);
  if(!current||current.requestId!==input.requestId||owner.actorId!==current.owner.actorId||
    owner.sessionId!==current.owner.sessionId||owner.contextRef!==current.owner.contextRef)return false;
  return current.report(Number(input.through),input.operation==='stop');
 }
}
