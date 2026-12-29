import {mapPwceObjectReferences,type PwceQualifiedSlice} from '@lifestream/runtime/context/pwce-mapping';
import type {PwceObjectInputs as Inputs,PwceObjectResults as Results} from './object-bundle.ts';
import {PwceTransportError} from './transport.ts';

type Key=Inputs['watch.check'];
type Hint=Results['watch.check'];
type Operations={
 current:()=>boolean;
 binding:Parameters<typeof mapPwceObjectReferences>[1] & {selectorRevision:string};
 maxAgeMs:number;
 read:(signal:AbortSignal)=>Promise<PwceQualifiedSlice>;
 create:(signal:AbortSignal)=>Promise<Hint>;
 check:(key:Key,signal:AbortSignal)=>Promise<Hint>;
 renew:(key:Key,signal:AbortSignal)=>Promise<Hint>;
 release:(ref:string)=>Promise<unknown>;
 removed:()=>unknown;
};
const invalid=()=>new PwceTransportError('watch_unavailable','Open a fresh current reading.');

/** Only a new context.query may replace a reading. The watch itself carries
 * no updated fact and cannot widen the selector or extend its freshness. */
export class PwceReadingWatch {
 readonly #ops:Operations;
 readonly #lifetime=new AbortController();
 #reading:PwceQualifiedSlice|null=null;
 #until=0;
 #hint:Hint|null=null;
 #busy=false;
 #closing?:Promise<void>;
 constructor(ops:Operations){this.#ops=ops;}
 get reading(){
  if(!this.#available()||Date.now()>=this.#until)return null;
  return structuredClone(this.#reading);
 }
 #available(){
  return !this.#lifetime.signal.aborted&&this.#ops.current()&&
   (!this.#hint||Date.parse(this.#hint.expiresAt)>Date.now());
 }
 #admit(value:Hint){
  const projected=mapPwceObjectReferences({watchRefs:[value]},this.#ops.binding);
  if(projected.watchRefs.length!==1||!this.#available())throw invalid();
  this.#hint=structuredClone(value);
 }
 async #refresh(signal:AbortSignal){
  this.#reading=null;this.#until=0;
  const value=await this.#ops.create(signal);
  try{this.#admit(value);}catch(error){
   await this.#ops.release(value.watchRef).catch(()=>{});throw error;
  }
  return this.#read(signal);
 }
 async #read(signal:AbortSignal){
  this.#reading=null;this.#until=0;
  const data=await this.#ops.read(signal);
  if(!this.#available()||signal.aborted)throw invalid();
  const deadlines=[Date.parse(data.authorityExpiresAt)];
  for(const item of data.items){
   if(item.validUntil)deadlines.push(Date.parse(item.validUntil));
   if(item.eventTime)deadlines.push(Date.parse(item.eventTime)+Math.min(item.freshnessMs??0,this.#ops.maxAgeMs));
  }
  this.#until=Math.min(...deadlines);
  this.#reading=data;
  return this.reading;
 }
 start(signal?:AbortSignal){
  if(this.#hint)throw invalid();
  return this.poll(signal);
 }
 poll(signal?:AbortSignal){return this.#poll(signal,false);}
 // A move consumes a new authorized read even when there was no invalidation.
 requery(signal?:AbortSignal){return this.#poll(signal,true);}
 async #poll(signal:AbortSignal|undefined,mustRead:boolean){
  if(this.#busy)throw invalid();
  this.#busy=true;
  const active=signal?AbortSignal.any([signal,this.#lifetime.signal]):this.#lifetime.signal;
  try{
   if(!this.#available()||active.aborted)throw invalid();
   if(!this.#hint)return await this.#refresh(active);
   const {watchRef,selectorRevision}=this.#hint;
   const op=Date.parse(this.#hint.expiresAt)-Date.now()<=2000?this.#ops.renew:this.#ops.check;
   const status=await op({watchRef,selectorRevision},active);
   if(!this.#available()||status.watchRef!==watchRef||status.selectorRevision!==selectorRevision||
    status.ownerBinding!==this.#ops.binding.ownerBinding||status.purpose!==this.#ops.binding.purpose)throw invalid();
   if(status.state==='invalidated'){
    this.#hint=null;
    return await this.#refresh(active);
   }
   this.#admit(status);
   if(mustRead)return await this.#read(active);
   if(!this.reading){
    this.#hint=null;
    await this.#ops.release(watchRef);
    return await this.#refresh(active);
   }
   return this.reading;
  }catch(error){await this.close();throw error;}
  finally{this.#busy=false;}
 }
 close(){
  if(!this.#closing){
   this.#lifetime.abort();this.#reading=null;
   this.#ops.removed();
   const ref=this.#hint?.watchRef;
   this.#hint=null;
   this.#closing=ref?this.#ops.release(ref).then(()=>{},()=>{}):Promise.resolve();
  }
  return this.#closing;
 }
}
