import {randomUUID} from 'node:crypto';
import type {PwceCacheScope} from './cache.ts';
import type {PwceGatewayClient} from './client.ts';

type Event={
  version:'1.0.0';classification:'operational';durationMs:number;
  outcome:'completed'|'unavailable'|'declined'|'interrupted';
  reason:'ok'|'expired'|'unavailable'|'scope_changed'|'cancelled'|'invalidated';
  correlationId:string;sessionRef:string;
};
const uuid=(v:unknown):v is string=>typeof v==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v);
function safe(data:unknown):Event|undefined {
  if(!data||typeof data!=='object'||Array.isArray(data)||Object.getPrototypeOf(data)!==Object.prototype)return;
  const fields=Reflect.ownKeys(data);
  if(fields.length!==7||fields.some(k=>typeof k!=='string'||!Object.hasOwn(Object.getOwnPropertyDescriptor(data,k)??{},'value'))||
    fields.sort().join()!=='classification,correlationId,durationMs,outcome,reason,sessionRef,version')return;
  const {version,classification,durationMs,outcome,reason,correlationId,sessionRef}=data as Event;
  if(version!=='1.0.0'||classification!=='operational'||!Number.isSafeInteger(durationMs)||durationMs<0||durationMs>86400000||
     !['completed','unavailable','declined','interrupted'].includes(outcome)||
     !['ok','expired','unavailable','scope_changed','cancelled','invalidated'].includes(reason)||
     !uuid(correlationId)||!uuid(sessionRef))return;
  return {version,classification,durationMs,outcome,reason,correlationId,sessionRef};
}

/** Optional, volatile diagnostics only. Enqueue never waits for the provider.
 * This queue has no admission, approval, dispatch or evidence-custody role. */
export class PwceTraceQueue {
  private readonly binding:PwceCacheScope;
  private readonly client:PwceGatewayClient;
  private readonly isCurrent:()=>boolean;
  private readonly capacity:number;
  private readonly namespace:string;
  private readonly stop=new AbortController();
  private readonly pending:Event[]=[];
  private active:Promise<void>|undefined;
  private inFlight=0;
  private dropped=0;
  private accepted=0;
  constructor(client:PwceGatewayClient,binding:PwceCacheScope,isCurrent:()=>boolean,
    options:{capacity?:number;qualification?:boolean}={}){
    this.client=client;this.isCurrent=isCurrent;this.binding=structuredClone(binding);
    this.capacity=options.capacity??128;
    if(!Number.isSafeInteger(this.capacity)||this.capacity<1||this.capacity>1024||
       (options.qualification&&binding.executionEnvironmentRef!=='test'))throw Error('Invalid trace policy');
    this.namespace=options.qualification?'lifestream.qualification':'lifestream.context';
  }
  private current(){
    try{return !this.stop.signal.aborted&&Date.parse(this.binding.authorityExpiresAt)>Date.now()&&this.isCurrent();}
    catch{return false;}
  }
  offer(data:unknown):boolean{
    let event:Event|undefined;
    try{event=safe(data);}catch{/* Malformed trace material is discarded locally. */}
    if(!event||!this.current()||this.pending.length+this.inFlight>=this.capacity){
      this.dropped++;return false;
    }
    this.pending.push(event);
    this.schedule();
    return true;
  }
  stats(){return {queued:this.pending.length,inFlight:this.inFlight,accepted:this.accepted,dropped:this.dropped};}
  async flush():Promise<void>{while(this.active)await this.active;}
  close(){
    this.stop.abort();
    this.dropped+=this.pending.length;this.pending.length=0;
  }
  private schedule(){
    if(this.active)return;
    this.active=new Promise<void>(resolve=>setImmediate(resolve)).then(async()=>{
      while(this.pending.length){
        const events=this.pending.splice(0,100);
        this.inFlight=events.length;
        try{
          if(!this.current()||Buffer.byteLength(JSON.stringify(events))>65536)throw Error();
          const {authorityContextRef,worldRef,executionEnvironmentRef,siteRef,assistantRef,endpointRef,participantRefs,audienceRef}=this.binding;
          const requestId=randomUUID(),correlationId=events[0]!.correlationId;
          const response=await this.client.request({operation:'trace.publish',authorityContextRef,worldRef,executionEnvironmentRef,
            assistantRef,endpointRef,participantRefs,audienceRef,siteRef,requestId,correlationId,traceNamespace:this.namespace,events},this.stop.signal);
          if(!this.current()||response.requestId!==requestId||response.correlationId!==correlationId||
             response.worldRef!==worldRef||response.executionEnvironmentRef!==executionEnvironmentRef||
             !uuid(response.traceBatchRef)||response.traceNamespace!==this.namespace||response.acceptedEventCount!==events.length||
             response.custody!=='pwce_bounded_development')throw Error();
          this.accepted+=events.length;
        }catch{this.dropped+=events.length;}
        finally{this.inFlight=0;}
      }
    }).finally(()=>{this.active=undefined;if(this.pending.length)this.schedule();});
  }
}
