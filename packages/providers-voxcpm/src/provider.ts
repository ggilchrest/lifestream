import { Agent, request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import type { Socket } from 'node:net';
import { Readable } from 'node:stream';
import {performance} from 'node:perf_hooks';
import {lifecycleObservation} from './lifecycle-observation.ts';
import {transportObservation,httpActivitySnapshot,httpActivitySince} from './transport-observation.ts';
import { createHash } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { ACKNOWLEDGMENT_PROTOCOL, PROTOCOL_VERSION, type ProtocolEvent, type ProtocolRequest } from "./protocol.ts";
function extractLines(text: string, scanned: number, done: boolean): { lines: string[]; tail: string } {
  // The carried prefix has already been scanned and has no newline.
  const lines: string[] = [];
  let start = 0, end = text.indexOf("\n", scanned);
  while (end !== -1) {
    lines.push(text.slice(start, end));
    start = end + 1;
    end = text.indexOf("\n", start);
  }
  if (done) lines.push(text.slice(start));
  return { lines, tail: done ? "" : text.slice(start) };
}
function validatePcm(encoded: string, samples: number): void {
  if (Buffer.from(encoded, "base64").byteLength !== samples * 2) throw new Error("protocol PCM length invalid");
}
type Delivery = { interactionId: string; segmentId: string; decisionId: string; decisionRevision: number; deliveryMode: string; urgency: string; pace: number; energy: number };
// Only these fields from the accepted POST may be shown in a private client.
// Audio, reference transcripts, voice design, bundle keys and correlation data
// never enter this callback. It belongs to one call, never the shared provider.
export type VoxSpeechInput = { text: string; delivery: Pick<Delivery, "deliveryMode" | "urgency" | "pace" | "energy"> };
type TtsRequest = { contractVersion: "2.0.0"; text: string; segmentId: string; format: { encoding: "pcm_s16le"; sampleRateHz: 16000 | 24000 | 48000; channels: 1 | 2 }; voiceProfile: { voiceRef: string; revision: number }; decision: { decisionId: string; revision: number }; delivery: Delivery; deadlineAt: string };
type TtsEvent = { kind: "preAudio"; sequence: number; segmentId: string; decisionId: string; decisionRevision: number; delivery: Record<string, unknown>; disposition: "fullyApplied" | "partiallyApplied"; degradedDimensions: string[]; mappingRevision: string } | { kind: "data"; sequence: number; segmentId: string; frame: { frameId: string; sequence: number; format: TtsRequest["format"]; sampleOffset: number; sampleCount: number; dataBase64: string }; mappingRevision: string } | { kind: "terminal"; sequence: number; segmentId: string; outcome: "succeeded" | "cancelled" | "timedOut" | "failed"; outputSamples: number; frameCount: number; disposition: "fullyApplied" | "partiallyApplied" | "providerFailure" | "cancelled" | "timedOut"; degradedDimensions: string[]; mappingRevision: string };
type TtsCapabilities = { contractVersion: "2.0.0"; supportedDimensions: readonly string[]; degradableDimensions: readonly string[]; supportsStreaming: true; maxOutputSamples: number };
interface TextToSpeechProvider { capabilities(): TtsCapabilities; synthesize(request: TtsRequest, signal?: AbortSignal): AsyncIterable<TtsEvent>; }

type VoiceReference = { dataBase64: string; sampleRateHz: 16000; transcript: string };
type VoiceDesign = { description: string; seed: number; reference?: VoiceReference | null };
type FailureBoundary = { phase: "request" | "read" | "parse" | "validate"; preAudioSeen: boolean; frames: number; samples: number; failureKind: "invalid_json" | "type_error" | "other"; transportCode: string | null };
export type VoxCpmOptions = { busyAdmissionRetries?:0|2; connectPrivateSpeech?: () => Socket; baseUrl: string; voiceBundleKey: string; voiceBundleRevision: number; runtimeRevision: string; modelRevision: string; mappingRevision: string; voiceDesign?: VoiceDesign; fetch?: typeof globalThis.fetch; onDiagnostic?: (event: { requestId: string; code: string; boundary?: FailureBoundary }) => void };

// The sidecar closes every response and expires idle request headers. Open
// one fresh socket when the segment and reference are ready. Never resubmit
// a POST that may already have reached the synthesizer.
function sendSegment(url: URL, body: string, signal: AbortSignal, connect?: () => Socket): Promise<Response> {
  const agent = connect ? new Agent({ keepAlive: false, maxSockets: 1 }) : false;
  if (agent && connect) agent.createConnection = connect;
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest;
  const headers = { 'content-type':'application/json', accept:'application/x-ndjson', 'content-length':Buffer.byteLength(body), connection:'close' };
  return new Promise((resolve,reject)=>{
    const outgoing=request(url,{method:'POST',agent,headers,signal},incoming=>{
      if(incoming.statusCode!==200){
        incoming.destroy();
        reject(new Error('provider HTTP '+incoming.statusCode));
        return;
      }
      resolve(new Response(Readable.toWeb(incoming) as ReadableStream<Uint8Array>));
    });
    outgoing.once('error',error=>reject(new TypeError('Speech connection failed',{cause:error})));
    outgoing.end(body);
  });
}

export class VoxCpmProvider implements TextToSpeechProvider {
  private readonly options: VoxCpmOptions;
  private readonly requestFetch: typeof globalThis.fetch;
  private controls: { description: boolean; reference: boolean; deliveryHints?: boolean } | undefined;
  constructor(options: VoxCpmOptions) { this.options = options; this.requestFetch = options.fetch ?? globalThis.fetch; }
  withVoiceDesign(voiceDesign: VoiceDesign): VoxCpmProvider { const provider = new VoxCpmProvider({ ...this.options, voiceDesign }); provider.controls = this.controls; return provider; }
  withoutAdmissionRetries(): VoxCpmProvider { const provider=new VoxCpmProvider({...this.options,busyAdmissionRetries:0});provider.controls=this.controls;return provider; }
  sharedBackgroundPriority(): import('@lifestream/runtime/understanding/coordinator').SharedProviderPriorityBounds | undefined {
    // A worker CUDA stream receipt covers only that stream, without proving
    // dependency-wide cancellation or an independently qualified time bound.
    return undefined;
  }
  /** Administrative reads and changes use a fresh capability check. The
   * hot path keeps its negotiated controls while a worker is occupied. */
  async probeConditioning(cancellation?:AbortSignal) {
    cancellation?.throwIfAborted();
    const unavailable={ready:false,combined:false,controls:{description:false,reference:false,deliveryHints:false}};
    const timeout=AbortSignal.timeout(3000);
    const signal=cancellation?AbortSignal.any([cancellation,timeout]):timeout;
    const read=async(path:string)=>{
      const response=await this.requestFetch(this.options.baseUrl.replace(/\/$/u,'')+path,
        {signal,redirect:'error',cache:'no-store'});
      if(!response.ok)throw Error('Voice provider not ready');
      const value:unknown=await response.json();
      signal.throwIfAborted();
      if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid voice provider reply');
      return value as Record<string,unknown>;
    };
    const pinned=async()=>{
      const status=await read('/readyz');
      return status.runtimeRevision===this.options.runtimeRevision&&status.modelRevision===this.options.modelRevision&&
        status.mappingRevision===this.options.mappingRevision&&(status.status===undefined||status.status==='ready');
    };
    try{
      if(!await pinned())return unavailable;
      const value=await read('/v1/capabilities');
      if(value.ready===false||!await pinned())return unavailable;
      const hints=value.deliveryHintsControl as {version?:string;referenceStyle?:boolean}|undefined;
      const controls={description:value.voiceDesignControl==='voxcpm.voice-design.v1',
        reference:value.voiceReferenceControl==='voxcpm.voice-reference.v1',
        deliveryHints:hints?.version==='voxcpm.delivery-hints.v1'&&hints.referenceStyle===true};
      return {ready:true,controls,combined:controls.reference&&controls.description&&
        value.voiceCombinedControl==='voxcpm.combined.v1'};
    }catch{
      cancellation?.throwIfAborted();
      return unavailable;
    }
  }

  async voiceControls(): Promise<{ description: boolean; reference: boolean; deliveryHints?: boolean }> {
    if (this.controls) return { ...this.controls };
    try { const response = await this.requestFetch(`${this.options.baseUrl}/v1/capabilities`, { signal: AbortSignal.timeout(2000) }); const body = await response.json() as { voiceDesignControl?: string; voiceReferenceControl?: string; deliveryHintsControl?: {version?:string;referenceStyle?:boolean} }; if (response.ok) this.controls = { description: body.voiceDesignControl === "voxcpm.voice-design.v1", reference: body.voiceReferenceControl === "voxcpm.voice-reference.v1", deliveryHints: body.deliveryHintsControl?.version === "voxcpm.delivery-hints.v1" && body.deliveryHintsControl.referenceStyle === true }; return this.controls ? { ...this.controls } : { description: false, reference: false }; } catch { return { description: false, reference: false }; }
  }
  async supportsVoiceDesign(): Promise<boolean> { return (await this.voiceControls()).description; }
  capabilities(): TtsCapabilities { return { contractVersion: "2.0.0", supportedDimensions: this.options.mappingRevision === "voxcpm2-map-3" && !this.options.voiceDesign?.reference?.transcript ? ["deliveryMode", "pace", "energy"] : [], degradableDimensions: ["affect", "urgency", "deliveryMode", "pace", "energy"], supportsStreaming: true, maxOutputSamples: 48_000 * 60 }; }

  async *synthesize(request: TtsRequest, signal?: AbortSignal, observeInput?: (input: VoxSpeechInput) => void): AsyncIterable<TtsEvent> {
    yield* this.synthesizeAttempt(request,signal,0,false,observeInput);
  }
  async *synthesizeAcknowledgment(request: TtsRequest, signal: AbortSignal): AsyncIterable<TtsEvent> {
    yield* this.synthesizeAttempt(request,signal,0,true);
  }
  private async *synthesizeAttempt(request: TtsRequest, signal: AbortSignal | undefined, attempt: number, background=false, observeInput?: (input: VoxSpeechInput) => void): AsyncIterable<TtsEvent> {
    const body: ProtocolRequest = { protocolVersion: background ? ACKNOWLEDGMENT_PROTOCOL : PROTOCOL_VERSION, requestId: `${request.delivery.interactionId}:${request.segmentId}`, correlationId: request.decision.decisionId, interactionId: request.delivery.interactionId, deadlineAt: request.deadlineAt, voiceBundleKey: this.options.voiceBundleKey, voiceBundleRevision: this.options.voiceBundleRevision, text: request.text, delivery: request.delivery, format: { encoding: "pcm_s16le", sampleRateHz: 48000, channels: 1 } };
    let nextSequence = 0, nextOffset = 0, frames = 0;
    const lifecycle=(()=>{try{return lifecycleObservation()?.begin(body.requestId);}catch{return undefined;}})();
    let lifecycleStart:number|undefined, lifecycleEnd:number|undefined, lifecycleHeaders:number|null=null, lifecycleBytes=0;
    let lifecycleOutcome="failed";
    const finishLifecycle=()=>{try{lifecycle?.finish({attempt,requestBodyBytes:lifecycleBytes,headersMs:lifecycleHeaders,elapsedMs:lifecycleStart===undefined?0:(lifecycleEnd??performance.now())-lifecycleStart,phase,preAudioSeen,frames,samples:nextOffset,outcome:lifecycleOutcome});}catch{}};
    let degraded: string[] = [];
    let disposition: "fullyApplied" | "partiallyApplied" = "fullyApplied";
    let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
    const controller = new AbortController();
    let timedOut = false;
    let phase: FailureBoundary["phase"] = "request", preAudioSeen = false;
    const abort = () => controller.abort();
    if (signal?.aborted) abort();
    signal?.addEventListener("abort", abort, { once: true });
    const remainingMs = Date.parse(request.deadlineAt) - Date.now();
    let httpStartedAt:number|undefined;
    let httpActivity:ReturnType<typeof httpActivitySnapshot>|undefined;
    const observation=transportObservation();
    const transportBudgetMs = background ? Math.min(45_000, remainingMs) : remainingMs;
    const timer = setTimeout(() => { timedOut = true; controller.abort(); }, Math.max(1, transportBudgetMs));
    try {
      if (remainingMs <= 0) { timedOut = true; throw new Error("speech deadline expired"); }
      const design = this.options.voiceDesign, reference = design?.reference;
      const referenceDigest = reference ? createHash("sha256").update(Buffer.from(reference.dataBase64, "base64")).digest("hex") : null;
      httpStartedAt=Date.now();if(observation)httpActivity=httpActivitySnapshot();observation?.emit('http_begin',body.requestId);
      // requestBodyBytes counts encoded bytes supplied to fetch, not proof of dispatch/receipt.
      const serializedBody=JSON.stringify({ ...body, ...(design ? { voiceDesign: { version: "voxcpm.voice-design.v1", description: design.description, seed: design.seed } } : {}), ...(reference ? { voiceReference: { version: "voxcpm.voice-reference.v1", sampleRateHz: reference.sampleRateHz, dataBase64: reference.dataBase64, transcript: reference.transcript } } : {}) });
      const {deliveryMode, urgency, pace, energy} = request.delivery;
      const speechInput = observeInput ? {text: body.text, delivery: {deliveryMode, urgency, pace, energy}} : undefined;
      if(lifecycle){lifecycleBytes=Buffer.byteLength(serializedBody);lifecycleStart=performance.now();}
      const url = new URL(this.options.baseUrl + "/v1/tts/synthesize");
      const connect = background ? this.options.connectPrivateSpeech : undefined;
      const response = connect
        ? await sendSegment(new URL('http://localhost/v1/tts/synthesize'),serializedBody,controller.signal,connect)
        : this.options.fetch
        ? await this.requestFetch(url.href,{method:"POST",headers:{"content-type":"application/json",accept:"application/x-ndjson"},body:serializedBody,signal:controller.signal})
        : await sendSegment(url,serializedBody,controller.signal);
      if(lifecycleStart!==undefined)lifecycleHeaders=performance.now()-lifecycleStart;
      reader = response.body?.getReader();
      if (!response.ok || !response.body) throw new Error(`provider HTTP ${response.status}`);
      const decoder = new TextDecoder();
      let buffer = "", terminalSeen = false, backgroundBackend:unknown;
      while (!terminalSeen) {
        phase = "read";
        const { value, done } = await reader!.read();
        if (controller.signal.aborted) throw new Error("speech request aborted");
        const scanned = buffer.length;
        buffer += decoder.decode(value, { stream: !done });
        const { lines, tail } = extractLines(buffer, scanned, done);
        buffer = tail;
        for (const raw of lines) {
          if (!raw.trim()) continue;
          phase = "parse";
          const event = JSON.parse(raw) as ProtocolEvent;
          phase = "validate";
          if (event.sequence !== nextSequence++) throw new Error("protocol sequence invalid");
          if (event.kind === "preAudio") {
            if (preAudioSeen || event.sequence !== 0 || event.requestId !== body.requestId || event.correlationId !== body.correlationId || event.voiceBundleRevision !== body.voiceBundleRevision) throw new Error("protocol identity invalid");
            if (event.runtimeRevision !== this.options.runtimeRevision || event.modelRevision !== this.options.modelRevision || event.mappingRevision !== this.options.mappingRevision) throw new Error("protocol revision invalid");
            if (this.options.voiceDesign && event.effectiveSynthesis.seed !== this.options.voiceDesign.seed) throw new Error("provider did not apply the requested seed");
            if (event.effectiveSynthesis.voiceDesignApplied === false && !["deliveryMode", "pace", "energy"].every(d => event.degradedDimensions.includes(d))) throw new Error("provider did not report degraded delivery controls");
            if (this.options.voiceDesign && event.effectiveSynthesis.voiceDesignApplied !== false && event.effectiveSynthesis.voiceDescription !== this.options.voiceDesign.description) throw new Error("provider did not apply voice design settings");
            if (referenceDigest && event.effectiveSynthesis.referenceDigest !== referenceDigest) throw new Error("provider did not apply the reference audio");
            if (reference && event.effectiveSynthesis.conditioningMode !== (reference.transcript ? "continuation" : "reference")) throw new Error("provider did not apply the reference conditioning mode");
            if (background) backgroundBackend=event.effectiveSynthesis.backend;
            preAudioSeen = true;
            // Wait for this exact request's validated acknowledgment. An
            // admission retry has not begun speaking and must not duplicate it.
            if (speechInput && !controller.signal.aborted) {
              try { observeInput?.(speechInput); } catch { /* optional display must never interrupt speech */ }
            }
            degraded = [...event.degradedDimensions];
            disposition = degraded.length ? "partiallyApplied" : "fullyApplied";
          } else if (event.kind === "data") {
            if (!preAudioSeen || event.sequence === 0 || event.sampleOffset !== nextOffset || event.sampleCount < 1 || event.sampleCount > 4800) throw new Error("protocol audio ordering invalid");
            validatePcm(event.dataBase64, event.sampleCount);
            nextOffset += event.sampleCount; frames += 1;
          } else {
            if (event.kind !== "terminal") throw new Error("protocol lifecycle invalid");
            const terminalOnly = event.sequence === 0 && event.outcome !== "completed" && event.outputSamples === 0 && event.frameCount === 0;
            if ((!preAudioSeen && !terminalOnly) || event.outputSamples !== nextOffset || event.frameCount !== frames) throw new Error("protocol terminal counts invalid");
            if (background && (event.workerRelease !== undefined || event.outcome === "completed")) {
              const release = event.workerRelease;
              if (!release || release.requestId !== body.requestId || release.correlationId !== body.correlationId ||
                  release.runtimeRevision !== this.options.runtimeRevision || release.modelRevision !== this.options.modelRevision ||
                  release.mappingRevision !== this.options.mappingRevision || !["mlx","pytorch-cuda"].includes(release.backend) ||
                  (preAudioSeen && release.backend !== backgroundBackend) ||
                  !["released","withdrawn","cleanupFailed"].includes(release.disposition) ||
                  (release.completion !== undefined && (release.completion !== (connect ? "requestScope" : "workerCudaStream") || release.backend !== "pytorch-cuda")) ||
                  (event.outcome === "completed" && (release.disposition !== "released" || release.completion !== (connect ? "requestScope" : "workerCudaStream")))) throw new Error("protocol worker release invalid");
              this.options.onDiagnostic?.({requestId:body.requestId,code:`worker:${release.disposition}`});
            }
            // A rejected admission has produced no audio/effect to duplicate.
            // Retry at most twice within the original absolute deadline, so
            // non-preemptible sentence cleanup need not lose the next turn.
            if(!background&&terminalOnly&&event.outcome==="providerUnavailable"&&attempt<(this.options.busyAdmissionRetries??2)&&Date.parse(request.deadlineAt)-Date.now()>100){
              this.options.onDiagnostic?.({requestId:body.requestId,code:"busy_admission_retry"});
              await reader!.cancel();reader!.releaseLock();reader=undefined;
              lifecycleOutcome="providerRejected";finishLifecycle();
              await delay(100,undefined,{signal:controller.signal});
              yield* this.synthesizeAttempt(request,signal,attempt+1,false,observeInput);return;
            }
            if(lifecycleStart!==undefined)lifecycleEnd=performance.now();
            lifecycleOutcome=event.outcome==="completed"?"completed":"providerRejected";
            terminalSeen = true;
            if (event.outcome !== "completed") this.options.onDiagnostic?.({ requestId: body.requestId, code: `remote:${event.outcome}` });
          }
          yield this.mapEvent(event, request, disposition, degraded);
          if (terminalSeen) break;
        }
        if (done && !terminalSeen) throw new Error("protocol lifecycle invalid");
      }
    } catch (error) {
      try {
      observation?.emit('http_failure',body.requestId,{elapsedMs:httpStartedAt===undefined?undefined:Math.max(0,Date.now()-httpStartedAt),aborted:controller.signal.aborted,timedOut,...(httpActivity?httpActivitySince(httpActivity):{})});
      } catch {/* Observation must not change failure semantics. */}
      // Only adapter-authored diagnostics; never log request text, audio, keys,
      // remote exception strings, or arbitrary fetch error messages.
      const message = error instanceof Error ? error.message : "";
      const code = /^(protocol (sequence|identity|revision|audio ordering|PCM length|terminal counts|worker release|lifecycle) invalid|provider HTTP \d{3}|provider did not apply (voice design settings|the reference audio|the reference conditioning mode)|speech deadline expired|speech request aborted)$/u.test(message) ? message : "transport_or_parse_failure";
      // Closed metadata only: never retain exception messages, arbitrary names,
      // response bodies, request text, voice references, or socket addresses.
      const causeCode = error instanceof Error && error.cause && typeof error.cause === "object" && "code" in error.cause ? error.cause.code : undefined;
      const transportCode = typeof causeCode === "string" && ["UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT", "UND_ERR_HEADERS_TIMEOUT", "UND_ERR_BODY_TIMEOUT", "ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE"].includes(causeCode) ? causeCode : null;
      if (!signal?.aborted) this.options.onDiagnostic?.({ requestId: body.requestId, code, ...(code === "transport_or_parse_failure" ? { boundary: { phase, preAudioSeen, frames, samples: nextOffset, failureKind: error instanceof SyntaxError ? "invalid_json" as const : error instanceof TypeError ? "type_error" as const : "other" as const, transportCode } } : {}) });
      if(lifecycleStart!==undefined)lifecycleEnd=performance.now();
      lifecycleOutcome=signal?.aborted?"cancelled":timedOut?"timedOut":"failed";
      yield { kind: "terminal", sequence: nextSequence, segmentId: request.segmentId, outcome: signal?.aborted ? "cancelled" : timedOut ? "timedOut" : "failed", outputSamples: nextOffset, frameCount: frames, disposition: signal?.aborted ? "cancelled" : timedOut ? "timedOut" : "providerFailure", degradedDimensions: degraded, mappingRevision: this.options.mappingRevision };
    } finally {
      finishLifecycle();
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      controller.abort();
      if (reader) { try { await reader.cancel(); } catch { /* Transport may already be closed. */ } finally { reader.releaseLock(); } }
    }
  }

  private mapEvent(event: ProtocolEvent, request: TtsRequest, disposition: "fullyApplied" | "partiallyApplied", degraded: string[]): TtsEvent {
    if (event.kind === "preAudio") return { kind: "preAudio", sequence: event.sequence, segmentId: request.segmentId, decisionId: request.decision.decisionId, decisionRevision: request.decision.revision, delivery: structuredClone(event.appliedDelivery), disposition, degradedDimensions: [...event.degradedDimensions], mappingRevision: event.mappingRevision };
    if (event.kind === "data") return { kind: "data", sequence: event.sequence, segmentId: request.segmentId, frame: { frameId: `${request.segmentId}:${event.sequence}`, sequence: event.sequence - 1, format: request.format, sampleOffset: event.sampleOffset, sampleCount: event.sampleCount, dataBase64: event.dataBase64 }, mappingRevision: this.options.mappingRevision };
    const outcome = event.outcome === "completed" ? "succeeded" : event.outcome === "cancelled" ? "cancelled" : event.outcome === "deadlineExceeded" ? "timedOut" : "failed";
    return { kind: "terminal", sequence: event.sequence, segmentId: request.segmentId, outcome, outputSamples: event.outputSamples, frameCount: event.frameCount, disposition: outcome === "succeeded" ? disposition : outcome === "cancelled" ? "cancelled" : outcome === "timedOut" ? "timedOut" : "providerFailure", degradedDimensions: [...degraded], mappingRevision: this.options.mappingRevision };
  }
}
