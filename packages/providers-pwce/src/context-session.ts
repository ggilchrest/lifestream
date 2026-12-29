import { createHash, randomUUID } from "node:crypto";
import { mapPwceContextResponse, mapPwceEvidenceResponse } from "@lifestream/runtime/context/pwce-mapping";
import type { PwceContextMode, PwceQualifiedSlice, PwceResponseBinding } from "@lifestream/runtime/context/pwce-mapping";
import { EXPECTED_PWCE_PROFILE, PwceGatewayClient } from "./client.ts";
import { PwceCacheError, PwceScopedCache } from "./cache.ts";
import type { PwceCachedRead, PwceCacheScope } from "./cache.ts";
import { PwceCallScope, transportLimit } from "./transport.ts";

import {isDeepStrictEqual} from "node:util";
import {normalizeQuery, queryBytes, validUntil} from "./context-query.ts";
import type {PwceQuery} from "./context-query.ts";
export type {PwceQuery} from "./context-query.ts";
type EvidenceProjection = ReturnType<typeof mapPwceEvidenceResponse>;

/** One host-owned authenticated scope, accessed only through the published Gateway. */
export class PwceContextSession {
  private readonly client: PwceGatewayClient;
  private readonly cache: PwceScopedCache<PwceQualifiedSlice>;
  private readonly lifetime = new AbortController();
  private readonly timeoutMs: number;
  private watching = false;
  private streamRevision = 0;
  private readonly maxBytes: number;
  private readonly maximumAgeMs: number;
  constructor(client: PwceGatewayClient, scope: PwceCacheScope, options: { isCurrent: () => boolean; maximumAgeMs?: number; timeoutMs?: number; maxBytes?: number }) {
    this.client = client; this.cache = new PwceScopedCache(scope, options);
    this.maxBytes = queryBytes(options.maxBytes === undefined ? 262144 : options.maxBytes);
    this.maximumAgeMs = options.maximumAgeMs ?? 1000;
    this.timeoutMs = transportLimit(options.timeoutMs, 5000, 30_000);
    // Validate all optional identities with the same client boundary before use.
    client.eventsUrl(scope.authorityContextRef, scope.siteRef, "0", 100, this.subscriptionScope());
  }
  close(): void { this.cache.close(); this.lifetime.abort(); }
  status(): ReturnType<PwceScopedCache<PwceQualifiedSlice>["status"]> { return this.cache.status(); }
  private subscriptionScope() {
    const { worldRef, executionEnvironmentRef, assistantRef, endpointRef, participantRefs, audienceRef } = this.cache.scope;
    return { worldRef, executionEnvironmentRef, ...(assistantRef !== undefined ? { assistantRef } : {}), ...(endpointRef !== undefined ? { endpointRef } : {}), ...(participantRefs !== undefined ? { participantRefs } : {}), ...(audienceRef !== undefined ? { audienceRef } : {}), requestId: randomUUID(), correlationId: randomUUID() };
  }
  private binding(): PwceResponseBinding {
    const scope = this.cache.scope;
    return { worldRef: scope.worldRef, executionEnvironmentRef: scope.executionEnvironmentRef, siteRefs: [scope.siteRef], authorityContextRef: scope.authorityContextRef, authorityExpiresAt: scope.authorityExpiresAt, requestId: randomUUID(), correlationId: randomUUID(), maxItems: 100, maxBytes: this.maxBytes };
  }
  private envelope(binding: PwceResponseBinding, operation: string) {
    return { ...this.subscriptionScope(), profileId: EXPECTED_PWCE_PROFILE.profileId, profileVersion: EXPECTED_PWCE_PROFILE.profileVersion, operation, authorityContextRef: binding.authorityContextRef, siteRef: this.cache.scope.siteRef, worldRef: binding.worldRef, executionEnvironmentRef: binding.executionEnvironmentRef, requestId: binding.requestId, correlationId: binding.correlationId };
  }
  private async call<R>(signal: AbortSignal | undefined, action: (signal: AbortSignal) => Promise<R>): Promise<R> {
    const call = new PwceCallScope(this.timeoutMs, signal ? AbortSignal.any([signal, this.lifetime.signal]) : this.lifetime.signal);
    try {
      call.check(); if (!this.cache.status().usable) throw new PwceCacheError("scope_unavailable");
      // The transport deadline still bounds the whole operation, but mapping
      // and cache failures retain their own codes instead of becoming outages.
      const result = await call.wait(action(call.signal).then(value => ({ ok: true as const, value }), error => ({ ok: false as const, error })));
      call.check(); if (!result.ok) throw result.error; return result.value;
    } catch (error) {
      this.cache.disconnected();
      if (error && typeof error === "object" && "code" in error && ["authentication_failed", "authority_context_expired", "authority_context_invalidated", "scope_denied"].includes(String(error.code))) this.close();
      throw error;
    } finally { call.close(); }
  }
  private async synchronize(signal: AbortSignal): Promise<void> {
    // A currently authenticated replay check precedes every protected cache read.
    // Each page advances its cursor; this is bounded pagination, not a retry.
    const streamRevision=this.streamRevision;
    for (let page = 0; page < 100; page++) {
      const status=this.cache.status();
      if (!status.usable) throw new PwceCacheError("scope_unavailable");
      const binding = this.binding();
      const response = await this.client.request({ ...this.envelope(binding, "events.subscribe"), afterCursor: status.cursor, limit: 100 }, signal);
      if (streamRevision!==this.streamRevision||signal.aborted) throw new PwceCacheError("read_invalidated");
      if (response.profileId !== EXPECTED_PWCE_PROFILE.profileId || response.profileVersion !== EXPECTED_PWCE_PROFILE.profileVersion || response.requestId !== binding.requestId || response.correlationId !== binding.correlationId
        || response.worldRef !== binding.worldRef || response.executionEnvironmentRef !== binding.executionEnvironmentRef || response.siteRef !== this.cache.scope.siteRef || response.principalRef !== this.cache.scope.principalRef) throw new PwceCacheError("read_invalidated");
      if (!this.cache.acceptReplay({ events: response.events, nextCursor: response.nextCursor, resyncRequired: response.resyncRequired, hasMore: response.hasMore }, true)) return;
    }
    throw new PwceCacheError("read_invalidated");
  }
  /** Cursors are namespaced to this binding and acknowledge only validated
   * event pages. This does not read facts or make the cache ready. */
  replayBoundary(signal?: AbortSignal): Promise<string> {
    return this.call(signal,async current=>{
      await this.synchronize(current);
      const status=this.cache.status();
      if(!status.usable)throw new PwceCacheError("scope_unavailable");
      return status.cursor;
    });
  }
  getPreparedInputs(signal?: AbortSignal, admissionWindowMs=0): Promise<PwceCachedRead<PwceQualifiedSlice>> { return this.read("prepared", {}, signal, admissionWindowMs); }
  async queryContext(query: PwceQuery, signal?: AbortSignal): Promise<PwceCachedRead<PwceQualifiedSlice>> {
    const { mode, ...input } = normalizeQuery(query,this.maxBytes);
    return this.read(mode,input,signal);
  }

  /** Multi-site is an explicit host operation. Each selected site keeps its
   * own stream, cursor and eviction epoch. No aggregate enters a site cache. */
  async queryCurrentAcrossSites(peers: readonly PwceContextSession[], query: PwceQuery,
    signal?: AbortSignal): Promise<PwceCachedRead<PwceQualifiedSlice>> {
    const all=[this,...peers],siteRefs=all.map(s=>s.cache.scope.siteRef);
    const common={...this.cache.scope,siteRef:undefined};
    if(all.length<2||all.length>32||new Set(siteRefs).size!==all.length||
        all.some(s=>s.client!==this.client||!isDeepStrictEqual(common,{...s.cache.scope,siteRef:undefined})))
      throw new PwceCacheError("invalid_cache_input");
    const input=normalizeQuery(query,Math.min(...all.map(s=>s.maxBytes)));
    if(input.mode!=="current"||input.limit<all.length)throw new PwceCacheError("invalid_cache_input");
    const deadline=AbortSignal.timeout(Math.min(...all.map(s=>s.timeoutMs)));
    const combined=AbortSignal.any([deadline,...all.map(s=>s.lifetime.signal),...(signal?[signal]:[])]);
    try{
      return await this.call(combined, async callSignal=>{
        const sync=()=>Promise.all(all.map(s=>s.synchronize(callSignal)));
        await sync();
        const tickets=all.map(s=>s.cache.beginRead(randomUUID()));
        const binding={...this.binding(),siteRefs,maxBytes:input.maxBytes,maxItems:input.limit};
        const payload={...this.envelope(binding,"context.query"),siteRef:undefined,siteRefs,...input};
        const response=await this.client.request(payload,callSignal);
        const subjectsBySite=Object.fromEntries(siteRefs.map(site=>[site,site+"::"+input.externalEntityId]));
        const value=mapPwceContextResponse(response,{...binding,mode:"current",detail:input.detail,subjectsBySite,property:input.property!});
        const cursor=Number(value.invalidationCursor);
        if(!Number.isSafeInteger(cursor)||tickets.some(t=>cursor<Number(t.cursor)))throw new PwceCacheError("read_invalidated");
        await sync();
        const now=Date.now(),elapsed=performance.now();
        const end=Math.min(validUntil(value,input.maxAgeMs),Date.parse(binding.authorityExpiresAt));
        const expires=Math.min(end,now+Math.min(...all.map(s=>s.maximumAgeMs)));
        const current=(until:number)=>Date.now()<until&&performance.now()-elapsed<until-now&&
          all.every((s,i)=>s.cache.isReadCurrent(tickets[i]!));
        if(!current(expires))throw new PwceCacheError("read_invalidated");
        return {value,expiresAt:new Date(expires).toISOString(),isCurrent:()=>current(expires),isSnapshotCurrent:(requiredMs=0)=>Number.isSafeInteger(requiredMs)&&requiredMs>=0&&current(end-requiredMs)};
      });
    }catch(error){
      for(const s of all){
        s.cache.disconnected();
        if(!this.cache.status().usable)s.close();
      }
      throw error;
    }
  }
  private read(mode: PwceContextMode, input: Omit<PwceQuery, "mode">, signal?: AbortSignal, admissionWindowMs=0): Promise<PwceCachedRead<PwceQualifiedSlice>> {
    return this.call(signal, async callSignal => {
      await this.synchronize(callSignal);
      const key = createHash("sha256").update(JSON.stringify([mode, Object.entries(input).sort(([a], [b]) => a.localeCompare(b))])).digest("hex");
      const cached = this.cache.get(key,admissionWindowMs); if (cached) return cached;
      const ticket = this.cache.beginRead(key), binding = { ...this.binding(), maxBytes: input.maxBytes ?? this.maxBytes };
      const response = await this.client.request({ ...input, ...this.envelope(binding, mode === "prepared" ? "context.getPreparedInputs" : "context.query"), ...(mode === "prepared" ? {} : { mode }), limit: input.limit ?? 50, maxBytes: binding.maxBytes }, callSignal);
      const mapped = mapPwceContextResponse(response, { ...binding, mode, maxItems: input.limit ?? 50,
        ...(input.from ? {from:input.from} : {}), ...(input.to ? {to:input.to} : {}),
        ...(input.detail ? {detail:input.detail} : {}), ...(input.text !== undefined ? {text:input.text} : {}),
        ...(input.externalEntityId ? { subjectRef: `${this.cache.scope.siteRef}::${input.externalEntityId}` } : {}), ...(input.property ? { property: input.property } : {}), ...(input.asOf ? { asOf: input.asOf } : {}) });
      // Reject an in-flight read if an invalidation arrived during it, including
      // events discovered by this post-read poll before a delayed SSE frame.
      await this.synchronize(callSignal);
      const deadline=validUntil(mapped,input.maxAgeMs);
      return this.cache.commitRead(ticket, mapped, { cursor: mapped.invalidationCursor,
        ...(Number.isFinite(deadline) ? { validUntil:new Date(deadline).toISOString() } : {}) });
    });
  }
  getEvidence(evidenceRef: string, signal?: AbortSignal): Promise<{ readonly value: EvidenceProjection; readonly isCurrent: () => boolean }> {
    if (typeof evidenceRef !== "string" || !evidenceRef || evidenceRef.length > 2048) return Promise.reject(new PwceCacheError("invalid_cache_input"));
    return this.call(signal, async callSignal => {
      await this.synchronize(callSignal);
      const ticket = this.cache.beginRead(createHash("sha256").update(`evidence:${evidenceRef}`).digest("hex")), binding = this.binding();
      const response = await this.client.request({ ...this.envelope(binding, "evidence.get"), evidenceRef }, callSignal);
      const value = mapPwceEvidenceResponse(response, { ...binding, evidenceRef });
      await this.synchronize(callSignal);
      if (!this.cache.isReadCurrent(ticket)) throw new PwceCacheError("read_invalidated");
      const expires = performance.now() + 1000;
      return { value, isCurrent: () => performance.now() < expires && this.cache.isReadCurrent(ticket) };
    });
  }
  async *subscribeInvalidations(signal?: AbortSignal, onReady?: () => void): AsyncGenerator<{ readonly disposition: "duplicate" | "invalidated" | "resync" | "closed" }> {
    if (this.watching) throw new PwceCacheError("invalid_cache_input");
    if (!this.cache.status().usable) throw new PwceCacheError("scope_unavailable");
    this.watching = true;
    const controller = new AbortController();
    const combined = AbortSignal.any([controller.signal, this.lifetime.signal, ...(signal ? [signal] : [])]);
    try {
      // Start a new owner at a current authenticated boundary. A scoped
      // replay must join before connecting the live stream. Reconnects use
      // their actual last processed cursor and never renew authorization.
      if (this.cache.status().reason === "initial_read_required")
        await this.call(combined, inner => this.synchronize(inner));
      for await (const frame of this.client.subscribeInvalidations(this.cache.scope.authorityContextRef, this.cache.scope.siteRef, { scope: this.subscriptionScope(), afterCursor: this.cache.status().cursor, signal: combined, ...(onReady ? {onReady} : {}) })) {
        const disposition = this.cache.accept(frame);
        if (disposition === "duplicate") continue;
        if (disposition === "resync" || disposition === "closed") this.streamRevision++;
        yield { disposition }; if (disposition === "closed") return;
      }
    } catch(error) {
      if (error && typeof error==="object" && "code" in error &&
          ["authentication_failed","authority_context_invalidated","authority_context_expired","scope_denied"].includes(String(error.code)))
        this.cache.close("authority_invalidated");
      throw error;
    } finally { this.streamRevision++; controller.abort(); this.watching = false; this.cache.disconnected(); }
  }
}
