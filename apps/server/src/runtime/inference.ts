import {attachWorldGuards,hostAdmissionCurrent} from './turn-world.ts';
export {hostAdmissionCurrent} from './turn-world.ts';
import type {GroundedTurn,GroundedTurnPort} from './grounded-turn.ts';
import {generateAssistantUiReply,AssistantUiScopeChangedError,type AssistantUiTurn} from './assistant-ui-turn.ts';
import {ListItemsNotSavedError} from './natural-list-tool.ts';
import {audit} from './bounded-audit.mjs';
import {textGenerationTiming,textProgressWindow} from './text-generation-window.ts';
import type {ConversationMemoryRecallDiagnostics} from './conversation-memory-context.ts';
import {startVisualTurnEvidence,type VisualTurnEvidenceFactory,type VisualTurnOutcome} from './visual-turn-evidence.ts';
import {observeConversation,type ConversationPort} from './conversation.ts';
import type {PreparedVisualContext,VisualContextSelection} from '@lifestream/runtime/perception/observation';
import { randomUUID } from "node:crypto";
import type { ServerResponse } from "node:http";
import { buildCanonicalPrompt, finalizePreparedTurn, requestForFinalizedTurn, type FinalizedTurn, type PreparedTurnBinding, type RuntimeSelfContext, type AssistantPersonaProjection } from "@lifestream/runtime/inference/prompt";
import type { InferenceProvider,InferenceRequest } from "@lifestream/runtime/inference";
import type { PreparedWorldContext, WorldContextPreparation } from "@lifestream/runtime/context/world";

type Body = Record<string, unknown>;
type ListReply={text:string;messages:unknown;list?:string|null;listPresentation?:import("./conversation-list-surfaces.ts").ListPresentation};
export type InferenceRuntimeIdentity = { profile: string; implementation: string; model: string; revision: string; fixture: boolean };
export type CurrentnessPredicate = 'turn_source_expiry'|'authorization'|'lifecycle'|'context_fingerprint'|'pending_help'|'experience_boundary'|'prepared_context_expiry';
export type CurrentnessComponent = 'warmth'|'persona_revision'|'relationship_context'|'runtime_self_context'|'retention_policy'|'conversation_content';
export type CurrentnessRuntimeField = 'audienceRevision'|'configurationRevision'|'presentationRevision'|'modalityFacts'|'runtimeStatus'|'inputModalities'|'outputModalities'|'endpointScope'|'audienceScope'|'sessionRevision'|'endpointId'|'endpointRevision'|'permissionState'|'limitations'|'sourceRevision';
export type CurrentnessVersionField = 'audienceRevision'|'presentationRevision'|'sessionRevision'|'endpointRevision';
export type HostCurrentnessDiagnostic = Readonly<{predicate:CurrentnessPredicate;result:'false'|'unavailable';checkedAtMs?:number;deadlineMs?:number;components?:readonly CurrentnessComponent[];runtimeFields?:readonly CurrentnessRuntimeField[];versions?:readonly Readonly<{field:CurrentnessVersionField;before:number;after:number}>[]}>;
export type HostRuntimeInput = { issueListSurface?:(turnId:string,messages:unknown)=>void; textProgress?:import('./text-progress.ts').TextProgressPort; delivery?:import('./conversation-delivery.ts').TurnDelivery; groundedTurn?:GroundedTurnPort; assistantUiTurn?:AssistantUiTurn; assistantUiUsed?:boolean; personalListMode?:'required'; personalList?: (input:unknown)=>ListReply; personalListReplay?:()=>ListReply|undefined; persistListSurface?:(interactionId:string,list:string,presentation?:ListReply["listPresentation"])=>void; healthContextTokens?:number; prepareHealth?:(signal:AbortSignal)=>Promise<void>; visualTurnEvidence?:VisualTurnEvidenceFactory; visualSelection?:VisualContextSelection; preparedTurnBinding?:PreparedTurnBinding; preparedVisualContext?:PreparedVisualContext; onCompleted?:(interactionId:string)=>void; onReplyCompleted?:(reply:{interactionId:string;userText:string;assistantText:string;deadlineAt:string;signal?:AbortSignal})=>Promise<void>; experienceSelection?:{id:string;topic:string;statement:string;nextStep:string}; prepareMemory?:(signal:AbortSignal)=>Promise<void>;admitMemory?:()=>boolean;memoryRecall?:ConversationMemoryRecallDiagnostics;prepareWorld?: WorldContextPreparation; releaseWorld?:()=>void; preparedWorldContext?: PreparedWorldContext; admitWorld?: () => boolean; capabilityContext?: string; conversation?:ConversationPort; onInferenceRequest?: (request:InferenceRequest)=>void; inspection?: { fullPromptPreview: boolean }; endpointId?: string | null; assistantId: string; runtimeSelfContext: RuntimeSelfContext; profileProjection?: AssistantPersonaProjection; preparedRelationshipContext?: NonNullable<Parameters<typeof buildCanonicalPrompt>[0]["preparedRelationshipContext"]>; readCurrentnessDiagnostic?:()=>HostCurrentnessDiagnostic|undefined; admitActiveTurn?:()=>boolean; isCurrent: () => boolean };
export async function prepareHostMemory(input:HostRuntimeInput|undefined,signal:AbortSignal):Promise<void>{
 if(!input?.prepareMemory)return;
 if(signal.aborted||!input.isCurrent())throw Error('Runtime memory scope is unavailable');
 const prepare=input.prepareMemory;delete input.prepareMemory;
 await prepare(signal);
 if(signal.aborted||!input.isCurrent())throw Error('Runtime memory scope changed');
}
export async function prepareHostWorld(input: HostRuntimeInput | undefined, signal: AbortSignal): Promise<void> {
  if (!input?.prepareWorld) return;
  if (!input.isCurrent() || signal.aborted) throw new Error("Runtime world scope is unavailable");
  const controller = new AbortController(), timer = setTimeout(() => controller.abort(), 5000);
  const combined = AbortSignal.any([signal, controller.signal]);
  let onAbort = () => {};
  try {
    const lease = await Promise.race([input.prepareWorld(combined), new Promise<never>((_resolve, reject) => { onAbort = () => reject(new Error("World preparation cancelled")); combined.addEventListener("abort", onAbort, { once: true }); if (combined.aborted) onAbort(); })]);
    if (combined.aborted || !input.isCurrent() || !lease.isCurrent()) throw new Error("Runtime world scope changed");
    input.preparedWorldContext = lease.context;
    attachWorldGuards(input,lease);
  } finally { clearTimeout(timer); combined.removeEventListener("abort", onAbort); }
}
const writeEvent = (response: ServerResponse, event: string, data: unknown) => response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
function visualInspection(input:HostRuntimeInput,request:InferenceRequest) {
  const selection=input.visualSelection;if(!selection)return null;
  const view=selection.view,section=request.sections.find(item=>item.kind==='conversation');
  // Inspection describes the actual finalized prompt, never a newer scene.
  if(view!==(input.preparedVisualContext??null)||view&&view.conversationSectionDigest!==section?.contentDigest)return null;
  return {
    reason:selection.reason,considered:selection.considered,selected:view?.observations.length??0,
    selectedBytes:view?.selectedTextBytes??0,omissions:selection.omissions,
    prepared:view?{viewId:view.viewId,revision:view.revision,invalidationKey:view.invalidationKey,sourceRevision:view.sourceRevision,requestId:view.requestId,
      observationIds:view.observations.map(item=>item.observationId),frameIds:[...new Set(view.observations.flatMap(item=>item.frameIds))],
      capturedAtEarliestMs:view.capturedAtEarliestMs,capturedAtLatestMs:view.capturedAtLatestMs,selectedAtMs:view.selectedAtMs,expiresAtMs:view.expiresAtMs,
      sourceBindingRef:view.scope.sourceBindingRef,captureConfigurationRevision:view.scope.captureConfigurationRevision,audienceRevision:view.scope.audienceRevision,provider:view.provider,
      conversationSectionDigest:section!.contentDigest}:null,
    limitation:'Selection at preparation time only; not proof of generated mention, delivered output, image accuracy or retained memory. No scene text or raw media is included.'
  };
}

// The original guard captured these values when it failed. Reporting must not
// evaluate currentness again or copy arbitrary context/prompt values.
export function currentnessError(input:HostRuntimeInput) {
  let diagnostic:HostCurrentnessDiagnostic|undefined;
  try { diagnostic=input.readCurrentnessDiagnostic?.();if(diagnostic){audit.currentness(input,diagnostic);console.warn(JSON.stringify({event:'runtime_currentness_failed',...diagnostic}));} } catch { /* Optional diagnostics cannot change rejection or cleanup. */ }
  return {code:'runtime_input_stale',message:diagnostic?.predicate==='turn_source_expiry'&&diagnostic.result==='false'?'The reply context expired before completion.':'The interaction context changed. Please retry with the current scope.',...(diagnostic?{currentnessDiagnostic:diagnostic}:{})};
}

export async function streamMessage(response: ServerResponse, provider: InferenceProvider | undefined, body: Body, sessionId: string, aborted: AbortSignal, providerIdentity?: InferenceRuntimeIdentity, runtimeSelfContext?: RuntimeSelfContext, hostInput?: HostRuntimeInput): Promise<void> {
  const interactionId = hostInput?.delivery?.turnId??randomUUID(), evidence=startVisualTurnEvidence(hostInput?.visualTurnEvidence,interactionId,'text');
  if (!provider) { evidence.rejected('provider_unavailable'); response.writeHead(503, { "content-type": "application/json" }); response.end(JSON.stringify({ code: "inference_unavailable", message: "inference provider is unavailable" })); return; }
  if (typeof body.userInput !== "string" || !body.userInput.trim()) { response.writeHead(422, { "content-type": "application/json" }); response.end(JSON.stringify({ code: "invalid_request", message: "userInput is required" })); return; }
  if(hostInput?.conversation)body.conversation=hostInput.conversation.read();
  const deadlineAt = new Date(Date.now() + textGenerationTiming.maximumDurationMs).toISOString();
  let grounded:GroundedTurn|null=null;
  const groundingController=new AbortController();
  const originalCurrent=hostInput?.isCurrent;
  const groundedPending=hostInput?.groundedTurn&&!hostInput.prepareHealth&&!hostInput.personalListMode&&body.executionMode!=='replay'?hostInput.groundedTurn.start({userText:body.userInput,...(typeof body.conversation==='string'?{conversation:body.conversation}:{}),interactionId,deadlineAt,signal:AbortSignal.any([aborted,groundingController.signal]),current:()=>!response.destroyed&&!!originalCurrent?.()}):undefined;
  try {
    if(hostInput?.prepareHealth||hostInput?.prepareMemory||hostInput?.prepareWorld){
      // Each preparation reads the already-authorized owner independently. Keep
      // all source leases for final admission; cancellation retires sibling work.
      const preparation=new AbortController(),signal=AbortSignal.any([aborted,preparation.signal]);
      try {
        await Promise.all([
          hostInput.prepareHealth?.(signal),
          prepareHostMemory(hostInput,signal),
          prepareHostWorld(hostInput,signal)
        ]);
      } catch(error){preparation.abort();throw error;}
    }
    if(groundedPending){grounded=await groundedPending;if(grounded&&hostInput){const original=hostInput.isCurrent;const lease=grounded;hostInput.isCurrent=()=>original()&&lease.isCurrent();}}
    if(hostInput?.preparedRelationshipContext)body.preparedRelationshipContext=hostInput.preparedRelationshipContext;
  }
  catch { groundingController.abort();void groundedPending?.catch(()=>{});evidence.rejected(aborted.aborted?'cancelled':'context_unavailable');response.writeHead(409, { "content-type": "application/json" }); response.end(JSON.stringify({ code: "runtime_context_changed", message: "Current world context is unavailable." })); return; }
  if (aborted.aborted || hostInput && !hostInput.isCurrent()) { evidence.rejected(aborted.aborted?'cancelled':'context_unavailable');response.writeHead(409, { "content-type": "application/json" }); response.end(JSON.stringify({ code: "runtime_context_changed", message: "Current interaction context is unavailable." })); return; }
  const assistantId = typeof body.assistantId === "string" && body.assistantId ? body.assistantId : "assistant-neutral"; let request:InferenceRequest,finalized:FinalizedTurn;
  const admissionCurrent=()=>Date.now()<Date.parse(deadlineAt)&&!aborted.aborted&&hostAdmissionCurrent(hostInput);
  try { finalized = finalizePreparedTurn({ deadlineAt,...(hostInput?.prepareHealth?{maximumOutputTokens:640}:{}), ...(hostInput?.visualSelection?{visualOmissions:hostInput.visualSelection.omissions}:{}), ...(hostInput?.preparedTurnBinding?{preparedTurnBinding:hostInput.preparedTurnBinding}:{}), ...(hostInput?.preparedVisualContext?{preparedVisualContext:hostInput.preparedVisualContext}:{}), ...(hostInput?.experienceSelection?{experienceSelection:hostInput.experienceSelection}:{}), ...(hostInput?.preparedWorldContext ? { preparedWorldContext: hostInput.preparedWorldContext } : {}), assistantId, sessionId, interactionId, endpointId: typeof body.endpointId === "string" ? body.endpointId : null, userInput: body.userInput, ...(typeof body.conversation === "string" ? { conversation: body.conversation } : {}), ...(typeof body.memory === "string" ? { memory: body.memory } : {}), ...(typeof body.world === "string" ? { world: body.world } : {}), ...(hostInput?.capabilityContext ? { capabilities: hostInput.capabilityContext } : typeof body.capabilities === "string" ? { capabilities: body.capabilities } : {}), ...(body.preparedRelationshipContext && typeof body.preparedRelationshipContext === "object" ? { preparedRelationshipContext: body.preparedRelationshipContext as NonNullable<Parameters<typeof buildCanonicalPrompt>[0]["preparedRelationshipContext"]> } : {}), executionMode: body.executionMode === "replay" ? "replay" : "live", ...(runtimeSelfContext ? { runtimeSelfContext } : {}), ...(hostInput?.profileProjection ? { profileProjection: hostInput.profileProjection } : {}) },admissionCurrent);request=requestForFinalizedTurn(finalized,hostInput?.preparedTurnBinding,admissionCurrent); }
  catch { evidence.rejected('context_unavailable');response.writeHead(409, { "content-type": "application/json" }); response.end(JSON.stringify({ code: "runtime_context_changed", message: "Current interaction context is unavailable." })); return; }

  evidence.finalized(finalized,request);
  // Explicit host diagnostics contain identity/timing only, never prompt text.
  const traceEnabled=process.env.LIFESTREAM_TEXT_TIMING_DIAGNOSTICS==='1',traceStart=performance.now();
  const trace=(phase:string,state?:string)=>{if(traceEnabled)try{console.info(JSON.stringify({event:'typed-stream-timing',interactionId,phase,observedAtMs:Date.now(),elapsedMs:Math.max(0,Math.round(performance.now()-traceStart)),...(state?{state}:{})}));}catch{}};
  if(traceEnabled)try{response.once?.('close',()=>trace('http-response-close',response.writableEnded?'ended':'disconnected'));}catch{}
  trace('stream-start');
  const controller = new AbortController(); const onAbort = () => {controller.abort(aborted.reason);trace('abort-forwarded');}; aborted.addEventListener("abort", onAbort, { once: true }); if (aborted.aborted) controller.abort(aborted.reason); const deadline = setTimeout(() => controller.abort(new Error("deadline")), Math.max(1, Date.parse(request.deadlineAt) - Date.now()));
  const progressWindow=textProgressWindow(controller);
  response.writeHead(200, { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-store", connection: "keep-alive" });
  writeEvent(response, "interaction.started", { interactionId, sessionId, assistantId, textDeliveryVersion: 1, ...(hostInput?.textProgress?{receiptVersion:1}:{}), ...(providerIdentity ? { provider: providerIdentity } : {}) });
  writeEvent(response, "input.manifest", request.manifest);
  if (hostInput?.inspection && hostInput.isCurrent()) {
    const view=hostInput.preparedRelationshipContext as import("@lifestream/runtime/context").CompiledRelationshipContext | undefined;
    writeEvent(response,"input.inspection",{scope:request.scope,compilerRevision:view?.compilerRevision??null,representationRevision:view?.representationRevision??null,configurationRevision:view?.configurationRevision??null,sourceRevisions:view?.sourceRevisions??[],selections:view?.selections??[],omissions:view?.omissions??[],budget:view?.budget??null,preparedContext:finalized.preparedContext?{schemaVersion:finalized.preparedContext.schemaVersion,viewId:finalized.preparedContext.viewId,revision:finalized.preparedContext.revision,invalidationKey:finalized.preparedContext.invalidationKey,builtAt:finalized.preparedContext.builtAt,freshUntil:finalized.preparedContext.freshUntil,sectionFragments:finalized.preparedContext.sections.length,sourceRevisions:finalized.preparedContext.sourceRevisions}:null,visual:visualInspection(hostInput,request),limitations:[...(view?.limitations??[]),"Inclusion and observed reply are not causal proof; no hidden reasoning is exposed."],retention:"this response only; no server inspection archive"});
    if(hostInput.inspection.fullPromptPreview)writeEvent(response,"input.prompt-preview",{sections:request.sections,expiresAt:new Date(Date.now()+30000).toISOString(),retention:"volatile explicit preview; clear on scope change or after 30 seconds"});
  }
  const requestedCapability = body.readOnlyCapability && typeof body.readOnlyCapability === "object" && !Array.isArray(body.readOnlyCapability) ? body.readOnlyCapability as Record<string, unknown> : undefined;
  let toolOutputObserved=false;
  if (requestedCapability && typeof requestedCapability.name === "string" && requestedCapability.name && requestedCapability.input && typeof requestedCapability.input === "object" && !Array.isArray(requestedCapability.input)) {toolOutputObserved=true;writeEvent(response, "capability.read-only", { name: requestedCapability.name, input: requestedCapability.input, effect: "read-only" });}
  const abortCode = () => controller.signal.reason instanceof Error && controller.signal.reason.message === "deadline" ? "deadline_exceeded" : controller.signal.reason instanceof Error && controller.signal.reason.message === "inference_stalled" ? "inference_stalled" : "cancelled";
  const timedOut=()=>abortCode()!=="cancelled";
  let terminal = false,answer="",durableAnswer="",durableOverflow=false,lifecycleTerminalObserved=false,completionWritten=false,invoked=false,readyToInvoke=false;
  const progress=hostInput?.textProgress;
  let retainedThrough=0;
  const publish=(length:number)=>{
    if(durableOverflow||length<=retainedThrough||length>durableAnswer.length||controller.signal.aborted||response.destroyed)return;
    retainedThrough=length;
    const text=durableAnswer.slice(0,length);
    hostInput?.conversation?.remember({interactionId,role:'assistant',text:text.slice(0,16001),observation:'emitted'});
    observeConversation(hostInput?.conversation,{interactionId,role:'assistant',modality:'text',state:'generating',text});
  };
  let outcome:VisualTurnOutcome='failed';
  let listInput:unknown,listRequested=false,completedList:string|null=null,completedListPresentation:ListReply["listPresentation"];
  const observeTerminal = () => {
    if (lifecycleTerminalObserved) return;
    lifecycleTerminalObserved = true;
    const state = outcome === 'completed' && completionWritten ? 'completed' : ['cancelled','disconnected','invalidated'].includes(outcome) || response.destroyed || response.writableEnded ? 'interrupted' : 'failed';
    observeConversation(hostInput?.conversation,{interactionId,role:'assistant',modality:'text',state});
    trace('terminal-observer-return',state);
  };
  try {
    if(controller.signal.aborted||hostInput&&!hostInput.isCurrent()){outcome=controller.signal.aborted?(timedOut()?'deadline':'cancelled'):'invalidated';evidence.rejected(outcome==='invalidated'?'context_unavailable':outcome);writeEvent(response,'interaction.error',{code:controller.signal.aborted?abortCode():'runtime_context_changed',message:'Current request scope is unavailable.'});terminal=true;return;}
    if (hostInput?.admitWorld && !hostInput.admitWorld()) throw new Error("World context expired before inference admission");
    hostInput?.conversation?.remember({interactionId,role:"user",text:body.userInput});
    observeConversation(hostInput?.conversation,{interactionId,role:'user',modality:'text',state:'completed',...(body.userInput.length <= 32768 ? {text:body.userInput} : {})});
    observeConversation(hostInput?.conversation,{interactionId,role:'assistant',modality:'text',state:'accepted'});
    progress?.start(interactionId,publish);
    try{hostInput?.onInferenceRequest?.(request);}catch{/* Optional repetition bookkeeping cannot block an ordinary reply. */}
    if(!admissionCurrent()){terminal=true;const expired=Date.now()>=Date.parse(deadlineAt);outcome=expired?'deadline':aborted.aborted?'cancelled':'invalidated';evidence.rejected(expired?'deadline':aborted.aborted?'cancelled':'context_unavailable');controller.abort(expired?new Error('deadline'):undefined);writeEvent(response,'interaction.error',{code:expired?'deadline_exceeded':'runtime_input_stale',message:'The interaction context changed or expired before provider admission.'});return;}
    request=requestForFinalizedTurn(finalized,hostInput?.preparedTurnBinding,()=>!controller.signal.aborted&&admissionCurrent());
    // This marks the actual method call, not model execution or successful output.
    if(hostInput?.admitMemory&&!hostInput.admitMemory())throw Error('Memory context is no longer eligible for admission');
    if(hostInput?.personalList&&request.executionMode==='live')request={...request,personalListTool:hostInput.personalListMode??true};
    if(hostInput?.healthContextTokens && provider.tokenize){
      if(!admissionCurrent()||controller.signal.aborted){outcome='invalidated';terminal=true;writeEvent(response,'interaction.error',currentnessError(hostInput));return;}
      let count;
      try {count=await provider.tokenize(request,{signal:controller.signal,retryTokenization:()=>!controller.signal.aborted&&admissionCurrent()});}
      catch(error){
        if(controller.signal.aborted)throw error;
        terminal=true;outcome='failed';
        writeEvent(response,'interaction.error',{code:'tokenizer_unavailable',message:'The local model could not check this request size. Try again when the model is ready.'});
        return;
      }
      if(!admissionCurrent()||controller.signal.aborted){outcome='invalidated';terminal=true;writeEvent(response,'interaction.error',currentnessError(hostInput));return;}
      if(count.count+(request.maximumOutputTokens??0)>hostInput.healthContextTokens){
        terminal=true;outcome='failed';writeEvent(response,'interaction.error',{code:'context_limit',message:'This chat exceeds the model context window. Ask about a shorter period or use a new chat.'});return;
      }
    }
    readyToInvoke=true;
    const generate=provider.generate;if(typeof generate!=='function')throw Error('Inference provider method is unavailable');
    let stream:ReturnType<InferenceProvider['generate']>;
    try{const context={signal:controller.signal,batchBufferedText:true as const};stream=grounded?grounded.generate(provider,request,context):hostInput?.assistantUiTurn&&hostInput.personalListMode!=='required'&&request.executionMode==='live'?generateAssistantUiReply(provider,request,context,hostInput.assistantUiTurn,admissionCurrent,()=>progressWindow.progress(),()=>{hostInput.assistantUiUsed=true;}):Reflect.apply(generate,provider,[request,context]);}
    finally{invoked=true;evidence.providerInvoked();trace('provider-invoked');}
    for await (const chunk of stream) {
      // Buffered provider deltas may otherwise form one uninterrupted microtask
      // chain. Let pending HTTP disconnect/abort callbacks run, then retain all
      // original currentness checks before publishing or remembering this delta.
      await new Promise<void>(resolve=>setImmediate(resolve));
      if (response.destroyed) {outcome='disconnected';break;}
      if (hostInput && !hostInput.isCurrent()) { outcome='invalidated';terminal = true; controller.abort(); writeEvent(response, "interaction.error", currentnessError(hostInput)); break; }
      if (controller.signal.aborted) { outcome=timedOut()?'deadline':'cancelled';terminal = true; writeEvent(response, "interaction.error", { code: abortCode(), message: "Inference stopped before completion." }); break; }
      if(chunk.kind==='personalListRequest'){if(!hostInput?.personalList||listRequested||Buffer.byteLength(answer)>512)throw Error('Unexpected list operation');listRequested=true;listInput=chunk.personalList;trace('list-tool-accepted');progressWindow.progress();continue;}
      if(chunk.kind==='text'&&hostInput?.personalListMode==='required'){if(chunk.text)progressWindow.progress();continue;}
      // Older/native clients may buffer all text. Only ordinary, already-current
      // inference deltas carry the opt-in progressive release marker. Merely
      // advertising an optional tool is not an invocation. Actual tool output,
      // guarded health context, inspection and replay retain terminal release.
      if (chunk.kind === "text") {
        if (listRequested) throw Error('Mixed list operation and text');
        const text = chunk.text ?? "";
        if (text) progressWindow.progress();
        const writable = !response.destroyed && !response.writableEnded;
        const incremental = !toolOutputObserved && !hostInput?.assistantUiUsed && !hostInput?.personalListMode &&
          !hostInput?.prepareHealth && !hostInput?.inspection && request.executionMode !== "replay";
        writeEvent(response, "message.delta", { interactionId, text, ...(incremental ? { delivery: "incrementalText" } : {}) });
        if (text && writable && !response.destroyed) {evidence.emitted('text');const citation=grounded?.citationFor?.(text);if(citation)writeEvent(response,'message.citation',{interactionId,...citation});}
        answer = (answer + text).slice(0,16001);
        if(!progress)hostInput?.conversation?.remember({interactionId,role:"assistant",text:answer,observation:"emitted"});
        if(writable&&!response.destroyed){
          // This complete durable buffer is independent of the original volatile
          // dialogue prefix. Overflow never publishes a retained complete prefix.
          if(!durableOverflow){const part=chunk.text??"";if(durableAnswer.length+part.length>32768){durableOverflow=true;durableAnswer="";}else durableAnswer+=part;}
          if(progress&&!durableOverflow)progress.offer(durableAnswer.length);
          else observeConversation(hostInput?.conversation,{interactionId,role:'assistant',modality:'text',state:'generating',...(durableOverflow?{}:{text:durableAnswer})});
        }
      }
      else if (chunk.kind === "capabilityRequest") {toolOutputObserved=true;writeEvent(response, "capability.read-only", chunk.capability);}
      else if(chunk.kind==='error'||chunk.kind==='done') {
        const required=hostInput?.personalListMode==='required';let reply:ListReply|undefined,replayed=false;
        if(chunk.kind==='error'&&!required){outcome='failed';terminal=true;writeEvent(response,'interaction.error',chunk.error);break;}
        try{
          if(required&&(chunk.kind==='error'||!listRequested)){reply=hostInput?.personalListReplay?.();replayed=!!reply;if(!reply)throw new ListItemsNotSavedError();}
          else if(listRequested){if(!admissionCurrent()||controller.signal.aborted)throw Error('List scope changed');reply=hostInput!.personalList!(listInput);}
        }catch(error){
          if(error instanceof ListItemsNotSavedError){try{reply=hostInput?.personalListReplay?.();replayed=!!reply;}catch{/* Scope or request conflict is not a confirmed no-save. */error=new Error('List request outcome unavailable');}}
          if(!reply){terminal=true;outcome='failed';const notSaved=error instanceof ListItemsNotSavedError;writeEvent(response,'interaction.error',{interactionId,code:notSaved?'list_items_not_saved':'list_operation_failed',message:notSaved?'The items were not saved. Try again with the list name and items.':'The list operation could not be completed. Check the list name and items.'});break;}
        }
        if(reply){
          completedList=reply.list??null;trace(replayed?'list-operation-replayed':'list-operation-committed');
          const committedText=(answer&&!/\s$/.test(answer)?'\n\n':'')+reply.text;
          completedListPresentation=reply.listPresentation?{intro:answer.trim()?'':reply.listPresentation.intro,fallbackText:committedText}:undefined;
          answer=(answer+committedText).slice(0,16001);durableAnswer+=committedText;
          writeEvent(response,'message.delta',{interactionId,text:committedText,...(completedListPresentation?{listPresentation:completedListPresentation}:{})});evidence.emitted('text');
          hostInput?.issueListSurface?.(interactionId,reply.messages);
          writeEvent(response,'message.surface',{interactionId,messages:reply.messages});trace('list-surface-written');
          hostInput?.conversation?.remember({interactionId,role:'assistant',text:answer,observation:'emitted'});
          observeConversation(hostInput?.conversation,{interactionId,role:'assistant',modality:'text',state:'generating',...(durableAnswer.length<=32768?{text:durableAnswer}:{})});
        }
        if(progress&&!reply&&!durableOverflow){
          if(!await progress.settle(controller.signal)||response.destroyed||controller.signal.aborted||!hostInput?.isCurrent()){
            outcome='cancelled';terminal=true;controller.abort();
            if(!response.destroyed)writeEvent(response,'interaction.error',{code:'cancelled',message:'Reply delivery interrupted.'});
            break;
          }
          publish(durableAnswer.length);
        }
        outcome='completed';try{hostInput?.onCompleted?.(interactionId);}catch{/* Optional learning receipt must not interrupt an ordinary reply. */} terminal = true; writeEvent(response, "interaction.completed", { interactionId, ...(providerIdentity ? { provider: providerIdentity } : {}) }); completionWritten=!response.destroyed&&!response.writableEnded;break; }
    }
    // The provider iterator has closed and completion is already published.
    // Optional metadata must not relabel or add payload to that completed reply.
    if(outcome==='completed'){
      // Terminal metadata follows the closed primary iterator, before optional
      // title work can expire or retire its already completed source scope.
      observeTerminal();
      if(completionWritten&&completedList)try{hostInput?.persistListSurface?.(interactionId,completedList,completedListPresentation);}catch{/* Retention may forbid the reference; never alter the list or reply. */}
      clearTimeout(deadline);progressWindow.close();
      try{await hostInput?.onReplyCompleted?.({interactionId,userText:body.userInput as string,assistantText:answer,deadlineAt});}catch{/* Optional metadata failure preserves the completed reply. */}
    }
    if(!terminal&&!response.destroyed&&grounded&&hostInput&&!hostInput.isCurrent()){outcome='invalidated';terminal=true;controller.abort();writeEvent(response,'interaction.error',currentnessError(hostInput));}
    if (!terminal&&!response.destroyed)outcome=controller.signal.aborted?(timedOut()?'deadline':'cancelled'):'exhausted';
    if (!terminal && !response.destroyed) writeEvent(response, "interaction.error", { code: controller.signal.aborted ? abortCode() : "missing_provider_terminal", message: "Inference ended without a successful terminal." });
  } catch(error) {
    if(Date.now()>=Date.parse(request.deadlineAt))controller.abort(new Error('deadline'));
    const uiInvalidated=error instanceof AssistantUiScopeChangedError&&!controller.signal.aborted&&!!hostInput;
    outcome=response.destroyed?'disconnected':controller.signal.aborted?(timedOut()?'deadline':'cancelled'):uiInvalidated?'invalidated':'failed';
    if (!terminal && !response.destroyed) writeEvent(response, "interaction.error", uiInvalidated?currentnessError(hostInput!):{ code: controller.signal.aborted ? abortCode() : "inference_unavailable", message: "Inference could not complete." });
  } finally { progress?.retire();observeTerminal();if(invoked)evidence.generationEnded(outcome);else evidence.rejected(readyToInvoke?'provider_unavailable':outcome==='deadline'?'deadline':outcome==='cancelled'?'cancelled':'context_unavailable');evidence.ended(response.destroyed||response.writableEnded?'disconnected':outcome);clearTimeout(deadline);progressWindow.close(); groundingController.abort(); controller.abort(); aborted.removeEventListener("abort", onAbort); response.end();trace('stream-finished',outcome); }
}
