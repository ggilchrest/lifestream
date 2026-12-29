import { randomUUID, createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { createContractValidator } from '@lifestream/contracts';
import type { CallScope, CapabilitySnapshotRequest, GrantQueryRequest, GrantQueryResult } from '@lifestream/contracts/provider-messages';
import { PwceContextSession, PwceGatewayClient, PwceGrantQuery, PwceCapabilityCatalog, PwceInvalidationStreams, type PwceCapabilityBinding, type PwceCatalogRecord } from '@lifestream/providers-pwce';
import { CanonicalProviderBoundary } from '@lifestream/runtime/ports/provider-boundary';
import { CapabilityCall } from '@lifestream/runtime/capabilities/call';
import type { ProviderCallContext } from '@lifestream/runtime/ports/provider-messages';
import { boundedJson } from '@lifestream/runtime/capabilities/schema-validation';
import type { CapabilityCallContext } from '@lifestream/runtime/capabilities/ports';
import { resolveCapabilitySchema } from '@lifestream/runtime/capabilities/schema-artifacts';
import type { PwceProfile } from '../config/schema.ts';
import { pwceIdentity } from './pwce-identity.ts';

export type PwceCapabilityOwner = {
  assistantId: string; endpointId: string; sessionId: string; principalId: string;
  conversationId: string | null; interactionTraceId: string | null;
  revision: string; audienceKnown: boolean; isCurrent(): boolean;
};
type ReadStatus=(context:ProviderCallContext,deadlineAt:string)=>Promise<boolean>;
type Watch={read:ReadStatus;active:boolean;dirty:boolean;attempts:number};
export type PwceCapabilityLease = { watchAction?:(actionRef:string,read:ReadStatus)=>void; client: PwceGatewayClient; catalog: PwceCapabilityCatalog; record: PwceCatalogRecord; context: ProviderCallContext; deadlineAt: string; expiresAt: string };
type Entry = { watching:Map<string,Watch>; key: string; owner: PwceCapabilityOwner; scope: CallScope; binding?: PwceCapabilityBinding; expiresAt: number;
  controller: AbortController; ready: boolean; users: number; initialization: Promise<void>; onReady?: () => void };
const streamLifetime=25000;
let validator: ReturnType<typeof createContractValidator> | undefined;
const common = 'https://lifestream.dev/contracts/protocol-common/1.0.0#/$defs/';
// Unselected deployments must not compile another full schema registry.
const valid = (type: string, value: unknown) => (validator ??= createContractValidator()).validate(common + type, value).valid;
const unavailable = (): never => { throw new Error('pwce_capability_discovery_unavailable'); };

/** Authenticated host discovery. No dispatcher credential, grant repository or
 * action methods are held here. Catalog eligibility is never action permission. */
export class PwceCapabilityDiscovery {
  private readonly profile: PwceProfile;
  private readonly client: PwceGatewayClient;
  private readonly catalog: PwceCapabilityCatalog;
  private readonly streams: PwceInvalidationStreams;
  private readonly entries = new Map<string, Entry>();
  private closed = false;
  private readonly grantReads=new Map<string,{query:PwceGrantQuery;request:GrantQueryRequest;record:PwceCatalogRecord;expiresAt:string;reference:import("@lifestream/contracts/provider-messages").ArtifactRef}>();
  constructor(profile: PwceProfile, token: string) {
    this.profile = structuredClone(profile);
    this.client = new PwceGatewayClient({ baseUrl: profile.endpoint, token, requestTimeoutMs: profile.timeoutMs });
    const resolve = async (scope: CallScope) => {
      const entry = [...this.entries.values()].find(item => isDeepStrictEqual(item.scope, scope));
      if (!entry?.binding || !this.current(entry)) return unavailable();
      return structuredClone(entry.binding);
    };
    const isCurrent = (binding: PwceCapabilityBinding, scope: CallScope) => [...this.entries.values()].some(entry => this.current(entry) && isDeepStrictEqual(entry.scope, scope) && isDeepStrictEqual(entry.binding, binding));
    this.catalog = new PwceCapabilityCatalog({ providerRef: 'pwce', client: this.client, resolve, isCurrent });
    this.streams = new PwceInvalidationStreams({ providerRef: 'pwce', client: this.client, catalog: this.catalog, resolve, isCurrent,watchDurationMs:streamLifetime,
      onActionUpdated: (scope,actionRef) => {
        const entry=[...this.entries.values()].find(item=>isDeepStrictEqual(item.scope,scope));
        if(entry)this.changed(entry,actionRef);
      },
      onReady: scope => {
        const entry = [...this.entries.values()].find(item => isDeepStrictEqual(item.scope, scope));
        if (entry && this.current(entry)) { entry.ready = true; entry.onReady?.(); }
      } });
  }
  private current(entry: Entry): boolean {
    try { return !this.closed && !entry.controller.signal.aborted && this.entries.get(entry.key) === entry && Date.now() < entry.expiresAt && entry.owner.isCurrent(); } catch { return false; }
  }
  private watchAction(entry:Entry,actionRef:string,read:ReadStatus){
    if(!this.current(entry)||!valid('UUID',actionRef)||entry.watching.size>=32||entry.watching.has(actionRef))return;
    entry.watching.set(actionRef,{read,active:false,dirty:false,attempts:0});
  }
  private changed(entry:Entry,ref:string){
    const watch=entry.watching.get(ref);
    if(!watch||!this.current(entry))return;
    watch.dirty=true;
    if(watch.active)return;
    watch.active=true;
    setImmediate(async()=>{
      try{
        // Coalesce bursts. The durable journal remains authoritative if a
        // read is interrupted, denied or the session reaches its budget.
        while(watch.dirty&&watch.attempts<3&&this.current(entry)&&entry.watching.get(ref)===watch){
          watch.dirty=false;
          watch.attempts++;
          const deadline=Math.min(entry.expiresAt,Date.now()+this.profile.timeoutMs);
          const context:ProviderCallContext={signal:entry.controller.signal,
            isCurrent:scope=>this.current(entry)&&entry.watching.get(ref)===watch&&isDeepStrictEqual(scope,entry.scope)};
          if(await watch.read(context,new Date(deadline).toISOString())){entry.watching.delete(ref);break;}
        }
      }catch{/* Explicit status can still reconcile the original attempt. */}
      finally{
        watch.active=false;
        if(watch.attempts>=3)entry.watching.delete(ref);
      }
    });
  }
  private remove(entry: Entry): void {
    entry.watching.clear();
    entry.controller.abort();
    if (entry.scope.authorityContextRef) this.catalog.invalidateAuthority(entry.scope.authorityContextRef);
    if (this.entries.get(entry.key) === entry) this.entries.delete(entry.key);
  }
  close(): void { this.closed = true; this.grantReads.clear(); for (const entry of this.entries.values()) this.remove(entry); this.catalog.invalidateAll(); }
  private mode(): CapabilitySnapshotRequest['executionMode'] {
    if (this.profile.executionEnvironmentRef === 'dry-run') return unavailable();
    return ['replay','simulation'].includes(this.profile.executionEnvironmentRef) ? this.profile.executionEnvironmentRef as 'replay' | 'simulation' : 'normal';
  }
  private async initialize(entry: Entry): Promise<void> {
    const timer = setTimeout(() => this.remove(entry), this.profile.timeoutMs);
    try {
      if (!entry.binding) {
        const identity = pwceIdentity(this.profile.lifestreamEnvironmentId, entry.owner);
        const authority = await this.client.authority(this.profile.siteRefs, entry.controller.signal, identity);
        if (!this.current(entry) || Object.keys(authority).sort().join(',') !== 'authorityContextRef,expiresAt,siteRefs' || !valid('UUID', authority.authorityContextRef) || !valid('Time', authority.expiresAt) || Date.parse(String(authority.expiresAt)) <= Date.now() || Date.parse(String(authority.expiresAt)) > Date.now() + 3600000 || !isDeepStrictEqual(authority.siteRefs, this.profile.siteRefs)) return unavailable();
        entry.expiresAt = Math.min(entry.expiresAt, Date.parse(String(authority.expiresAt)));
        // Revision 1 identifies this local immutable mapping, not a PWCE grant revision.
        entry.scope.authorityContextRef = { providerRef: 'pwce', contextId: String(authority.authorityContextRef), revision: 1 };
        entry.binding = { authorityContextRef: String(authority.authorityContextRef), principalRef: this.profile.principalRef, siteRefs: [...this.profile.siteRefs], worldRef: this.profile.worldRef, executionEnvironmentRef: this.profile.executionEnvironmentRef, identity };
      }
      // A newly attached owner has no reusable snapshot. Revalidate the
      // original authority and drain each site to a known boundary first.
      // A concurrent change at any earlier site is replayed from the minimum.
      const binding=entry.binding;
      const cursors=await Promise.all(binding.siteRefs.map(async siteRef=>{
        const session=new PwceContextSession(this.client,{...binding.identity,siteRef,
          authorityContextRef:binding.authorityContextRef,authorityExpiresAt:new Date(entry.expiresAt).toISOString(),
          worldRef:binding.worldRef,executionEnvironmentRef:binding.executionEnvironmentRef,principalRef:binding.principalRef,
          sessionId:entry.owner.sessionId,environmentId:this.profile.lifestreamEnvironmentId},
          {isCurrent:()=>this.current(entry),timeoutMs:this.profile.timeoutMs});
        try{return Number(await session.replayBoundary(entry.controller.signal));}finally{session.close();}
      }));
      if(!this.current(entry)||!cursors.length||!cursors.every(Number.isSafeInteger))return unavailable();
      const afterSequence=Math.min(...cursors);
      const request = { schemaVersion: '1.0.0' as const, operation: 'CapabilityProvider.subscribeInvalidations' as const, requestId: randomUUID(), correlationId: randomUUID(), cancellationId: randomUUID(), deadlineAt: new Date(entry.expiresAt).toISOString(), executionMode: this.mode(), scope: { ...structuredClone(entry.scope), endpointId: entry.owner.endpointId, sessionId: entry.owner.sessionId, authorityContextRef: entry.scope.authorityContextRef! }, idempotencyKey: null, payload: { providerRef: 'pwce', afterSequence, sourceRevision: null } };
      let settled = false;
      await new Promise<void>((resolve, reject) => {
        entry.onReady = () => { if (this.current(entry)) { settled = true; resolve(); } };
        void (async () => {
          try {
            const boundary = new CanonicalProviderBoundary({ providerRef: 'pwce' });
            const provider = boundary.capability({ getSnapshot: this.catalog.getSnapshot.bind(this.catalog), subscribeInvalidations: this.streams.subscribeCapabilities.bind(this.streams), invoke: async () => unavailable(), getInvocation: async () => unavailable() });
            for await (const event of provider.subscribeInvalidations(request, { signal: entry.controller.signal, isCurrent: candidate => isDeepStrictEqual(candidate, entry.scope) && this.current(entry) })) {
              if (event.kind === 'data') { this.remove(entry); break; }
              if (event.kind === 'terminal') break;
            }
          } catch { /* Current discovery fails; the next explicit read may acquire fresh authority. */ }
          finally { delete entry.onReady; this.remove(entry); if (!settled) reject(new Error('pwce_capability_watch_unavailable')); }
        })();
      });
    } catch { this.remove(entry); return unavailable(); } finally { clearTimeout(timer); }
  }
  /** Trusted host operation only. Original records come from retained host/journal
   * custody, never HTTP fields. Reattachment reads the SAME authority; it cannot
   * acquire replacement authority or rescue a previously cancelled operation. */
  withCatalog<T>(input:PwceCapabilityOwner,inputCall:CapabilityCallContext,operation:(lease:PwceCapabilityLease)=>Promise<T>,originalInput?:PwceCatalogRecord):Promise<T>{return this.withLease(input,inputCall,operation,originalInput,false);}
  /** Historical status only: original ownership and fresh authenticated streams,
   * without catalog reads, snapshot renewal or authority creation. */
  withHistoricalScope<T>(input:PwceCapabilityOwner,inputCall:CapabilityCallContext,original:PwceCatalogRecord,operation:(lease:PwceCapabilityLease)=>Promise<T>):Promise<T>{return this.withLease(input,inputCall,operation,original,true);}
  private async withLease<T>(input: PwceCapabilityOwner, inputCall: CapabilityCallContext, operation: (lease: PwceCapabilityLease) => Promise<T>, originalInput: PwceCatalogRecord|undefined,historical:boolean): Promise<T> {
    if (historical&&!originalInput)return unavailable();
    if (originalInput && !boundedJson(originalInput, 262144)) return unavailable();
    const original = originalInput ? structuredClone(originalInput) : undefined;
    const { isCurrent, ...metadata } = input, owner = { ...structuredClone(metadata), isCurrent: isCurrent.bind(input) };
    if (this.closed || owner.audienceKnown !== true || typeof owner.revision !== 'string' || !owner.revision || owner.revision.length > 128 || typeof owner.principalId !== 'string' || !owner.principalId || owner.principalId.length > 128 || ![owner.assistantId,owner.endpointId,owner.sessionId,this.profile.lifestreamEnvironmentId].every(id => valid('UUID', id)) || ![owner.conversationId,owner.interactionTraceId].every(id => id === null || valid('UUID', id))) return unavailable();
    this.mode();
    const call = new CapabilityCall({ ...inputCall, executionMode: this.mode() === 'normal' ? 'live' : this.mode() as 'replay' | 'simulation', deadlineAt: new Date(Math.min(Date.parse(inputCall.deadlineAt), Date.now() + this.profile.timeoutMs)).toISOString(), isCurrent: () => !this.closed && owner.isCurrent() && inputCall.isCurrent() });
    let entry: Entry | undefined;
    try {
      call.check();
      for (const candidate of this.entries.values()) if (!this.current(candidate)) this.remove(candidate);
      const baseScope = { assistantId: owner.assistantId, endpointId: owner.endpointId, sessionId: owner.sessionId, environmentId: this.profile.lifestreamEnvironmentId, conversationId: owner.conversationId, interactionTraceId: owner.interactionTraceId };
      if (original) {
        const reference = original.scope.authorityContextRef;
        if (!reference || reference.providerRef !== 'pwce' || reference.revision !== 1 || !valid('UUID', reference.contextId) || original.executionMode !== this.mode() || !valid('Time', original.snapshot.expiresAt) || !historical&&Date.parse(original.snapshot.expiresAt) <= Date.now() ||
          !isDeepStrictEqual(original.scope, { ...baseScope, authorityContextRef: reference }) ||
          !isDeepStrictEqual(original.binding, { authorityContextRef: reference.contextId, principalRef: this.profile.principalRef, siteRefs: this.profile.siteRefs, worldRef: this.profile.worldRef, executionEnvironmentRef: this.profile.executionEnvironmentRef, identity: pwceIdentity(this.profile.lifestreamEnvironmentId, owner) })) return unavailable();
      }
      const key = createHash('sha256').update(JSON.stringify([metadata,original?.scope.authorityContextRef ?? null])).digest('hex');
      entry = original ? [...this.entries.values()].find(item => isDeepStrictEqual(item.scope, original.scope) && this.current(item)) : this.entries.get(key);
      // Never begin a full operation in the last portion of an idle
      // stream. An original review can reconnect only to its same binding.
      // Active callers keep their own cancellation fences and deadlines.
      if(entry?.ready&&entry.users===0&&entry.expiresAt<=Date.parse(call.context.deadlineAt)+25){
        this.remove(entry);
        entry=undefined;
      }
      if (!entry) {
        if (this.entries.size >= 16) return unavailable();
        entry = { key, owner, watching:new Map(), scope: { assistantId: owner.assistantId, endpointId: owner.endpointId, sessionId: owner.sessionId, environmentId: this.profile.lifestreamEnvironmentId, conversationId: owner.conversationId, interactionTraceId: owner.interactionTraceId, authorityContextRef: null }, controller: new AbortController(), ready: false, users: 0, expiresAt: Date.now() + streamLifetime, initialization: Promise.resolve() };
        if (original) { entry.scope = structuredClone(original.scope); entry.binding = structuredClone(original.binding); if(!historical)entry.expiresAt = Math.min(entry.expiresAt, Date.parse(original.snapshot.expiresAt)); }
        this.entries.set(key, entry); entry.initialization = this.initialize(entry); void entry.initialization.catch(() => undefined);
      }
      entry.users++;
      await call.wait(() => entry!.initialization);
      if (!entry.ready || !this.current(entry)) return unavailable();
      const context = { signal: AbortSignal.any([call.context.signal, entry.controller.signal]), isCurrent: (scope: CallScope) => isDeepStrictEqual(scope, entry!.scope) && this.current(entry!) && call.context.isCurrent() };
      if(historical){
        this.catalog.assertReadScope(original!,entry.scope,this.mode(),context);
        const value=await call.wait(()=>operation({client:this.client,catalog:this.catalog,record:structuredClone(original!),context,deadlineAt:call.context.deadlineAt,expiresAt:new Date(entry!.expiresAt).toISOString()}));
        call.check();this.catalog.assertReadScope(original!,entry.scope,this.mode(),context);return value;
      }
      const request: CapabilitySnapshotRequest = { schemaVersion: '1.0.0', operation: 'CapabilityProvider.getSnapshot', requestId: call.context.requestId, correlationId: call.context.correlationId, cancellationId: randomUUID(), deadlineAt: call.context.deadlineAt, executionMode: this.mode(), scope: { ...structuredClone(entry.scope), endpointId: entry.owner.endpointId, sessionId: entry.owner.sessionId, authorityContextRef: entry.scope.authorityContextRef! }, idempotencyKey: null, payload: { requestedCapabilityIds: [] } };
      const result = await call.wait(() => this.catalog.getSnapshot(request, context));
      if (result.outcome.status !== 'succeeded') return unavailable();
      const record = this.catalog.retained(result.outcome.payload.snapshotId, entry.scope);
      if (!record || original && !isDeepStrictEqual(record, original)) return unavailable();
      const value = await call.wait(() => operation({ watchAction:(ref,read)=>this.watchAction(entry!,ref,read),
        client: this.client, catalog: this.catalog, record: structuredClone(record), context, deadlineAt: call.context.deadlineAt, expiresAt: new Date(Math.min(entry!.expiresAt, Date.parse(record.snapshot.expiresAt))).toISOString() }));
      call.check();
      if (!this.current(entry) || !isDeepStrictEqual(this.catalog.retained(record.snapshot.snapshotId, entry.scope), record)) return unavailable();
      return value;
    } catch (error) { if (entry && entry.users === 1) this.remove(entry); throw error; } finally { if (entry) { entry.users--; if (!entry.ready && entry.users === 0) this.remove(entry); } call.close(); }
  }
  async getGrants(owner:PwceCapabilityOwner,call:CapabilityCallContext,payload:GrantQueryRequest['payload']):Promise<GrantQueryResult>{
    for(const [key,value] of this.grantReads)if(Date.parse(value.expiresAt)<=Date.now())this.grantReads.delete(key);
    if(this.grantReads.size>=256)return unavailable();
    return this.withCatalog(owner,call,async lease=>{
      const {record,client,catalog,context}=lease,query=new PwceGrantQuery({providerRef:'pwce',client,catalog,resolve:async()=>record});
      const request:GrantQueryRequest={schemaVersion:'1.0.0',operation:'AuthorityProvider.getGrants',requestId:call.requestId,correlationId:call.correlationId,cancellationId:randomUUID(),deadlineAt:lease.deadlineAt,executionMode:record.executionMode,scope:{...record.scope,authorityContextRef:record.scope.authorityContextRef!,sessionId:record.scope.sessionId!,endpointId:record.scope.endpointId!},idempotencyKey:null,payload:structuredClone(payload)};
      const boundary=new CanonicalProviderBoundary({providerRef:'pwce'}).authority({getGrants:query.getGrants.bind(query),evaluate:async()=>unavailable(),authorizeDispatch:async()=>unavailable(),subscribeInvalidations:async function*(){return unavailable();}});
      const result=await boundary.getGrants(request,context),summary=result.outcome.payload?.externalSummary;
      if(!summary||this.grantReads.size>=256)return unavailable();
      this.grantReads.set(summary.evidenceRef.reference,{query,request,record,expiresAt:summary.expiresAt,reference:structuredClone(summary.evidenceRef)});return result;
    });
  }
  async grantEvidence(owner:PwceCapabilityOwner,call:CapabilityCallContext,reference:string){
    const saved=this.grantReads.get(reference);if(!saved||Date.parse(saved.expiresAt)<=Date.now()){this.grantReads.delete(reference);return unavailable();}
    return this.withCatalog(owner,call,async lease=>{
      // Artifact metadata comes from original custody, never HTTP fields.
      const result=await saved.query.readEvidence(saved.reference,{...saved.request,deadlineAt:lease.deadlineAt},lease.context);
      return JSON.parse(new TextDecoder().decode(result)) as Record<string,unknown>;
    },saved.record);
  }
  async discover(input: PwceCapabilityOwner, inputCall: CapabilityCallContext) {
    return this.withCatalog(input, inputCall, async lease => {
      const { record, client, catalog, context } = lease, bundle = await client.capabilityContracts(context.signal), tools = [];
      const call = new CapabilityCall({ ...inputCall, deadlineAt: lease.deadlineAt, signal: context.signal, isCurrent: () => context.isCurrent(record.scope) });
      try {
        const schemaScope = { assistantId: record.scope.assistantId, endpointId: record.scope.endpointId!, sessionId: record.scope.sessionId!, environment: record.scope.environmentId, authorityContextRef: record.scope.authorityContextRef! };
        for (const definition of record.snapshot.capabilities) {
          const descriptor = bundle.capabilities[0];
          if (definition.inputSchemaRef !== descriptor.inputSchemaArtifact.reference || definition.outputSchemaRef !== descriptor.resultSchemaArtifact.reference) return unavailable();
          const inputSchema = await resolveCapabilitySchema(descriptor.inputSchemaArtifact, schemaScope, call, catalog.schemas);
          await resolveCapabilitySchema(descriptor.resultSchemaArtifact, schemaScope, call, catalog.schemas);
          tools.push({ capabilityId: definition.capabilityId, version: definition.version, sideEffectClass: definition.sideEffectClass, authorization: definition.authorization, inputSchema, inputSchemaRef: descriptor.inputSchemaArtifact, outputSchemaRef: descriptor.resultSchemaArtifact });
        }
        call.check();
        return { status: 'available', protocol: 'canonical', providerRef: 'pwce', environmentId: this.profile.lifestreamEnvironmentId, expiresAt: lease.expiresAt, tools, grantsAuthority: false, dispatchStarted: false, actionAdministration: 'providerReview', limitation: 'PWCE owns action approval and authority. Prepare and review the exact action; host execution requires separate configured dispatch custody and credentials.' };
      } finally { call.close(); }
    });
  }

}
