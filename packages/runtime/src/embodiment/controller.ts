export type SemanticState = { schemaVersion: "1.0.0"; stateId: string; interactionTraceId: string; assistantId: string; endpointId: string; sequence: number; effectiveAt: string; expiresAt?: string; source: "runtime" | "behaviorController" | "policyOverride" | "replay"; attention: "none" | "participant" | "object" | "environment" | "task"; attentionTargetRef?: string; engagement: "idle" | "available" | "engaged" | "disengaging"; affect: { valence: number; arousal: number; confidence: number; label?: string }; speechState: "silent" | "listening" | "preparing" | "speaking" | "interrupted"; activity: "idle" | "conversing" | "working" | "waiting" | "notifying" | "error"; urgency: "low" | "normal" | "high" | "critical"; transitionHint?: "immediate" | "smooth" | "endpointDefault" };
export type BehaviorInput = { interactionTraceId?: string; interaction: "idle" | "listening" | "preparing" | "generating" | "speaking" | "working" | "waiting" | "error"; audioPlaying: boolean; interrupted: boolean; attention?: SemanticState["attention"]; attentionTargetRef?: string; affect: SemanticState["affect"]; policyOverride?: { speechState?: "silent" | "interrupted"; urgency?: SemanticState["urgency"] }; now: string };

type PlaybackScope={endpointId?:string;assistantId?:string};
type PresentationSample={
  playing:boolean; muted?:boolean; amplitude?:number; trace?:string; segmentId?:string; clock?:string;
  frameId?:string; sampleOffset?:number; sampleRateHz?:number; frameOffset?:number; frameCount?:number;
  playbackEpoch?:number; outputOwner?:string; voiceRevision?:number; mappingRevision?:string;
  adapterId?:string; adapterRevision?:number; timing?:unknown; cueSet?:string|null;
  viseme?:string|null; cueStartSample?:number; timingMode?:string; acknowledgment?:boolean;
};

/** Resolve only the cue under the sample being played. Queued frames are not
 * evidence of playback. Silent or foreign output cannot set speaking state. */
function playback(sample:PresentationSample|undefined|null,identity?:PlaybackScope|null):PresentationSample|null{
 if(!sample)return null;
 if(sample.muted||!sample.playing)return {playing:false,amplitude:0};
 if(!sample.timing)return sample;
 const {timing,...audio}=sample;
 const plain={...audio,viseme:null,cueSet:null,timingMode:'amplitude'};
 const frame=timing as Record<string,unknown>;
 if(!identity?.endpointId || frame.endpointId!==identity.endpointId || frame.interactionTraceId!==audio.trace ||
    frame.outputOwner!==audio.outputOwner)return {playing:false,amplitude:0};
 if(frame.mode!=='timed'||frame.timeOrigin!=='segment-start'||frame.voiceRevision!==audio.voiceRevision||
   frame.adapterId!==audio.adapterId||frame.adapterRevision!==audio.adapterRevision||
   frame.mappingRevision!==audio.mappingRevision||frame.cueSet!==audio.cueSet||typeof frame.cueSet!=='string'||
   frame.sampleRateHz!==audio.sampleRateHz||frame.segmentId!==audio.segmentId||frame.frameId!==audio.frameId||
   frame.sampleOffset!==audio.frameOffset||frame.sampleCount!==audio.frameCount||
   typeof frame.offsetMs!=='number'||!Number.isFinite(frame.offsetMs)||
   typeof frame.driftMs!=='number'||!Number.isFinite(frame.driftMs)||
   typeof frame.toleranceMs!=='number'||!Number.isFinite(frame.toleranceMs)||frame.toleranceMs<0||
   Math.abs(frame.offsetMs)>frame.toleranceMs||Math.abs(frame.driftMs)>frame.toleranceMs||
   !Array.isArray(frame.cues)||frame.cues.length>64)return plain;
 const at=audio.sampleOffset;
 if(at===undefined||!Number.isSafeInteger(at)||audio.frameOffset===undefined||audio.frameCount===undefined||
   at<audio.frameOffset||at>=audio.frameOffset+audio.frameCount)return plain;
 let end=0,active:PresentationSample|null=null;
 for(const cue of frame.cues){
  if(typeof cue?.cue!=='string'||!/^[A-Za-z0-9_-]{1,32}$/.test(cue.cue)||
     !Number.isSafeInteger(cue.startSample)||!Number.isSafeInteger(cue.endSample)||
     cue.startSample<end||cue.endSample<=cue.startSample||cue.startSample>=audio.frameOffset+audio.frameCount||
     cue.endSample<=audio.frameOffset)return plain;
  end=cue.endSample;
  if(cue.startSample<=at&&at<end)active={...audio,viseme:cue.cue,cueStartSample:cue.startSample,timingMode:'timed'};
 }
 return active??plain;
}

export class BehaviorController {
  static readonly playback=playback;
  private sequence = 0; private currentState: SemanticState | undefined;
  private readonly identity: Pick<SemanticState, "stateId" | "interactionTraceId" | "assistantId" | "endpointId">;
  constructor(identity: Pick<SemanticState, "stateId" | "interactionTraceId" | "assistantId" | "endpointId">) { this.identity = identity; }
  update(input: BehaviorInput): SemanticState { const policy = input.policyOverride; const speechState = policy?.speechState ?? (input.interrupted ? "interrupted" : input.audioPlaying ? "speaking" : input.interaction === "listening" ? "listening" : input.interaction === "preparing" ? "preparing" : "silent"); const state: SemanticState = { ...this.identity, interactionTraceId:input.interactionTraceId??this.currentState?.interactionTraceId??this.identity.interactionTraceId, schemaVersion: "1.0.0", sequence: ++this.sequence, effectiveAt: input.now, source: policy ? "policyOverride" : "behaviorController", attention: input.attention ?? (input.interaction === "working" ? "task" : "none"), ...(input.attentionTargetRef ? { attentionTargetRef: input.attentionTargetRef } : {}), engagement: input.interaction === "idle" ? "available" : "engaged", affect: structuredClone(input.affect), speechState, activity: input.interaction === "error" ? "error" : input.interaction === "working" ? "working" : input.interaction === "waiting" ? "waiting" : input.interaction === "idle" ? "idle" : "conversing", urgency: policy?.urgency ?? "normal", transitionHint: "endpointDefault", ...(speechState === "speaking" || speechState === "interrupted" ? { expiresAt: new Date(Date.parse(input.now) + 5000).toISOString() } : {}) }; this.currentState = structuredClone(state); return structuredClone(state); }
  current(now: string): SemanticState | undefined { if (!this.currentState) return undefined; if (this.currentState.expiresAt && this.currentState.expiresAt <= now) return this.update({ interaction: "idle", audioPlaying: false, interrupted: false, affect: this.currentState.affect, now }); return structuredClone(this.currentState); }
}
