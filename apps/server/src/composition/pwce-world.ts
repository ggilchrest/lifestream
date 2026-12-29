import {ownerCheckedLease} from '../runtime/turn-world.ts';
import {inspectWorldReadiness} from './pwce-readiness.ts';
import {pwceIdentity} from './pwce-identity.ts';
import {createHash,randomUUID} from 'node:crypto';
import {setTimeout as pause} from 'node:timers/promises';
import {PwceContextSession,PwceGatewayClient,PwceTraceQueue} from '@lifestream/providers-pwce';
import {formatWorldContext,unavailableWorldContext} from '@lifestream/runtime/context/world';
import type {PreparedWorldLease} from '@lifestream/runtime/context/world';
import type {PwceProfile} from '../config/schema.ts';

export type WorldOwner={
  assistantId:string;principalId:string;sessionId:string;endpointId:string|null;
  audienceKnown:boolean;revision:string;spoken?:boolean;isCurrent:()=>boolean;providerCurrent?:()=>boolean;onInvalidation?:()=>void;
};
type Connection={ready:Promise<boolean>;controller:AbortController;connected:boolean;openedAt:number;closed:Promise<void>};
// PWCE ends each stream at 30 seconds or earlier on authority loss.
// Reserve the final ten seconds for an already active turn when possible.
const renewAfterMs=20000;
// An optional spoken context must have time to reach the first word
// (1.5 s target) and a further 1.5 s of playback. Never extend source
// life. Longer speech still checks the live lease before each packet.
const spokenWindowMs=3000;
type Channel={session:PwceContextSession;connection?:Connection;trace?:PwceTraceQueue};
type Entry={
  owner:WorldOwner;controller:AbortController;usedAt:number;traceRef:string;users:number;
  opening:Map<string,Promise<Channel>>;sites:Map<string,Channel>;
};
function ownerKey(profile:PwceProfile,owner:WorldOwner):string{
  return createHash('sha256').update(JSON.stringify([profile.lifestreamEnvironmentId,owner.assistantId,
    owner.principalId,owner.sessionId,owner.endpointId,owner.revision])).digest('hex');
}
async function waitFor<T>(work:Promise<T>,signal:AbortSignal){
  signal.throwIfAborted();
  let abort!:()=>void;
  const stopped=new Promise<never>((_,reject)=>{abort=()=>reject(Error('World preparation interrupted'));});
  signal.addEventListener('abort',abort,{once:true});
  try{return await Promise.race([work,stopped]);}
  finally{signal.removeEventListener('abort',abort);}
}

export class PwceWorldContext {
  private readonly client:PwceGatewayClient;
  private readonly profile:PwceProfile;
  private readonly entries=new Map<string,Entry>();
  private readonly controller=new AbortController();
  private readonly expiry:ReturnType<typeof setInterval>;
  private readonly monotonic:()=>number;
  constructor(profile:PwceProfile,token:string,monotonic=()=>performance.now()){
    this.monotonic=monotonic;
    this.profile=structuredClone(profile);
    this.client=new PwceGatewayClient({baseUrl:profile.endpoint,token,requestTimeoutMs:profile.timeoutMs});
    this.expiry=setInterval(()=>this.prune(),15000);this.expiry.unref();
  }
  async probe(signal:AbortSignal,owner?:WorldOwner){
    const combined=AbortSignal.any([signal,this.controller.signal,AbortSignal.timeout(this.profile.timeoutMs)]);
    return inspectWorldReadiness(this.client,this.profile,combined,
      ()=>!this.controller.signal.aborted&&(!owner||this.current(owner)),owner);
  }
  traceStatus(owner:WorldOwner){
    const entry=this.entries.get(ownerKey(this.profile,owner));
    if(!this.current(owner)||!entry||!this.current(entry.owner))return undefined;
    const queues=[...entry.sites.values()].flatMap(c=>c.trace?[c.trace.stats()]:[]);
    return {enabled:this.profile.operationalTrace===true,
      dropped:queues.reduce((sum,q)=>sum+q.dropped,0),accepted:queues.reduce((sum,q)=>sum+q.accepted,0)};
  }
  private current(owner:WorldOwner){
    try{return !this.controller.signal.aborted&&(!owner.providerCurrent||owner.providerCurrent())&&owner.isCurrent();}
    catch{return false;}
  }
  private notify(owner:WorldOwner){
    try{owner.onInvalidation?.();}catch{/* Notification cannot restore a revoked lease. */}
  }
  private retire(site:Channel){
    site.connection?.controller.abort();
    site.trace?.close();
    site.session.close();
  }
  private remove(key:string){
    const entry=this.entries.get(key);
    if(!entry)return;
    this.entries.delete(key);
    entry.controller.abort();
    for(const channel of entry.sites.values())this.retire(channel);
    entry.sites.clear();entry.opening.clear();
    this.notify(entry.owner);
  }
  prune(){
    for(const [key,entry] of this.entries){
      if(!this.current(entry.owner)||Date.now()-entry.usedAt>=30000){this.remove(key);continue;}
      for(const [site,channel] of entry.sites)if(!channel.session.status().usable){
        entry.sites.delete(site);this.retire(channel);this.notify(entry.owner);
      }
    }
  }
  close(){
    this.controller.abort();clearInterval(this.expiry);
    for(const key of this.entries.keys())this.remove(key);
  }
  private async open(entry:Entry,siteRef:string):Promise<Channel>{
    const {owner}=entry;
    const identity=pwceIdentity(this.profile.lifestreamEnvironmentId,{...owner,endpointId:owner.endpointId!});
    const lifetime=entry.controller.signal;
    const current=()=>!lifetime.aborted&&this.current(owner);
    const signal=AbortSignal.any([lifetime,AbortSignal.timeout(this.profile.timeoutMs)]);
    const authority=await this.client.authority([siteRef],signal,identity);
    if(signal.aborted||!current()||typeof authority.authorityContextRef!=='string'||!authority.authorityContextRef||
       typeof authority.expiresAt!=='string'||!(Date.parse(authority.expiresAt)>Date.now())||
       !Array.isArray(authority.siteRefs)||authority.siteRefs.length!==1||authority.siteRefs[0]!==siteRef)
      throw Error('World authority unavailable');
    const scope={...identity,worldRef:this.profile.worldRef,executionEnvironmentRef:this.profile.executionEnvironmentRef,
      authorityContextRef:authority.authorityContextRef,authorityExpiresAt:authority.expiresAt,siteRef,
      principalRef:this.profile.principalRef,sessionId:owner.sessionId,environmentId:this.profile.lifestreamEnvironmentId};
    const session=new PwceContextSession(this.client,scope,{isCurrent:current,timeoutMs:this.profile.timeoutMs});
    const channel:Channel={session};
    if(this.profile.operationalTrace===true)
      channel.trace=new PwceTraceQueue(this.client,scope,()=>current()&&session.status().usable);
    entry.sites.set(siteRef,channel);
    return channel;
  }
  private channel(entry:Entry,siteRef:string):Promise<Channel>{
    const present=entry.sites.get(siteRef);
    if(present)return Promise.resolve(present);
    let opening=entry.opening.get(siteRef);
    if(!opening){
      opening=this.open(entry,siteRef).finally(()=>entry.opening.delete(siteRef));
      entry.opening.set(siteRef,opening);
    }
    return opening;
  }
  private connect(entry:Entry,channel:Channel):Connection{
    if(channel.connection)return channel.connection;
    let started!:(connected:boolean)=>void;
    const connected=new Promise<boolean>(resolve=>{started=resolve;});
    const controller=new AbortController();
    const signal=AbortSignal.any([controller.signal,entry.controller.signal]);
    let finish!:()=>void;
    const closed=new Promise<void>(resolve=>{finish=resolve;});
    const connection={ready:connected,controller,connected:false,openedAt:this.monotonic(),closed};
    channel.connection=connection;
    const timeout=setTimeout(()=>controller.abort(),this.profile.timeoutMs);
    const ready=()=>{
      if(signal.aborted||channel.connection!==connection||!this.current(entry.owner))return;
      clearTimeout(timeout);connection.connected=true;
      started(true);
    };
    void (async()=>{
      try{
        for await(const {disposition} of channel.session.subscribeInvalidations(signal,ready)){
          this.notify(entry.owner);
          if(disposition==='closed'||disposition==='resync')break;
        }
      }catch{/* Reconnect on demand with this session's processed cursor. */}
      finally{
        clearTimeout(timeout);
        connection.connected=false;
        if(channel.connection===connection)delete channel.connection;
        started(false);finish();
        this.notify(entry.owner);
      }
    })();
    return connection;
  }
  private async read(entry:Entry,siteRef:string,signal:AbortSignal){
    const channel=await waitFor(this.channel(entry,siteRef),signal);
    const startedAt=performance.now();
    let completed=false;
    try{
      // A retiring stream has already lost eligibility. Its iterator must
      // finish and clear its cache before reusing the session's cursor.
      const previous=channel.connection;
      if(previous?.controller.signal.aborted)await waitFor(previous.closed,signal);
      // Retry only transport setup, once within the original foreground
      // deadline. Never retry a protected read, admission or target call.
      for(let attempt=0;attempt<2;attempt++){
        signal.throwIfAborted();
        if(!channel.session.status().usable)break;
        const connection=this.connect(entry,channel);
        if(!await waitFor(connection.ready,signal)){
          if(!attempt&&channel.session.status().usable)await pause(25,undefined,{signal});
          continue;
        }
        if(!connection.connected||signal.aborted)break;
        // Leave room for the first-token budget after an interruption.
        // A short cache hit triggers a normal new scoped read. The fresh
        // response's actual source and authority deadlines always win.
        const read=await channel.session.getPreparedInputs(signal,800);
        if(!connection.connected||signal.aborted||!read.isCurrent())break;
        completed=true;
        return {value:read.value,expiresAt:read.expiresAt,
          isCurrent:()=>connection.connected&&read.isCurrent(),
          isSnapshotCurrent:(requiredMs=0)=>connection.connected&&read.isSnapshotCurrent(requiredMs)};
      }
      throw Error('World connection unavailable');
    }finally{
      channel.trace?.offer({version:'1.0.0',classification:'operational',sessionRef:entry.traceRef,correlationId:randomUUID(),
        outcome:completed?'completed':'unavailable',reason:completed?'ok':'unavailable',
        durationMs:Math.ceil(performance.now()-startedAt)});
    }
  }

  private beginUse(entry:Entry,until?:AbortSignal){
    // Synchronously announce retirement before another caller can join.
    // An untracked reader conservatively keeps its slot until eviction.
    const idle=entry.users++===0;
    if(until){
      const released=AbortSignal.any([until,entry.controller.signal]);
      released.addEventListener('abort',()=>{entry.users--;},{once:true});
    }
    if(!idle)return;
    for(const channel of entry.sites.values()){
      const current=channel.connection;
      if(!current?.connected||this.monotonic()-current.openedAt<renewAfterMs)continue;
      current.connected=false;
      current.controller.abort();
    }
  }

  async prepare(owner:WorldOwner,signal:AbortSignal,until?:AbortSignal):Promise<PreparedWorldLease>{
    const unavailable=(reason:Parameters<typeof unavailableWorldContext>[0]):PreparedWorldLease=>({
      context:unavailableWorldContext(reason),isCurrent:()=>this.current(owner),isSnapshotCurrent:()=>this.current(owner)
    });
    if(until)signal=AbortSignal.any([signal,until]);
    if(signal.aborted||!this.current(owner))return unavailable('scope_unavailable');
    if(!owner.audienceKnown||!owner.endpointId)return unavailable('audience_unknown');
    this.prune();
    const key=ownerKey(this.profile,owner);
    let entry=this.entries.get(key);
    if(!entry){
      if(this.entries.size>=16)this.remove(this.entries.keys().next().value!);
      entry={owner,controller:new AbortController(),opening:new Map(),sites:new Map(),usedAt:Date.now(),traceRef:randomUUID(),users:0};
      this.entries.set(key,entry);
    }
    entry.usedAt=Date.now();
    this.beginUse(entry,until);
    const combined=AbortSignal.any([signal,entry.controller.signal,AbortSignal.timeout(this.profile.timeoutMs)]);
    const sites=await Promise.allSettled(this.profile.siteRefs.map(site=>this.read(entry,site,combined)));
    if(signal.aborted||entry.controller.signal.aborted||!this.current(owner)||
       (owner!==entry.owner&&!this.current(entry.owner)))
      return unavailable('scope_unavailable');
    const current=sites.flatMap(site=>site.status==='fulfilled'&&site.value.isCurrent()?[site.value]:[]);
    if(!current.length)return unavailable('provider_unavailable');
    // A site has one epoch and one earliest evidence deadline. Omit the
    // entire site before prompt construction, retaining other eligible
    // sites and explicit partial coverage. Never relabel its source data.
    const reads=owner.spoken?current.filter(read=>read.isSnapshotCurrent(spokenWindowMs)):current;
    if(!reads.length)return unavailable('insufficient_lifetime');
    const context={...formatWorldContext(reads.map(read=>read.value),this.profile.maximumPromptBytes,reads.length!==sites.length),
      freshUntil:new Date(Math.min(...reads.map(read=>Date.parse(read.expiresAt)))).toISOString()};
    // Every site lease checks this entry's original owner via the session's
    // live cache predicate. A different turn sharing the same channel must
    // additionally check its own owner. No admission survives this call.
    const active=()=>this.entries.get(key)===entry&&!entry.controller.signal.aborted&&
      (owner===entry.owner||this.current(owner));
    return ownerCheckedLease(owner,{context,isCurrent:()=>active()&&reads.every(read=>read.isCurrent()),
      isSnapshotCurrent:()=>active()&&reads.every(read=>read.isSnapshotCurrent())});
  }
}
