import {randomUUID} from 'node:crypto';
import {SegmentTiming,type TimingAdapter} from '@lifestream/runtime/voice/segment-timing';

/** Endpoint software settlement is separate from synthesis and physical audibility. */
export class AudioPlayback {
  readonly settled: Promise<void>;
  private resolve: () => void = () => {};
  private timer: ReturnType<typeof setTimeout>;
  private emitted = false;
  private produced = false;
  private synthesisCompleted = false;
  private endpointSettled = false;
  private stopped = false;
  private samples = 0;
  private expired = false;
  private timing:SegmentTiming|undefined;
  private timingOwner:{endpoint:string;revision:number;adapter:TimingAdapter|undefined}|undefined;
  private readonly progressTimeoutMs:number|undefined;
  get deadlineExpired(): boolean { return this.expired; }

  readonly trace: string;
  private readonly stop: () => void;
  constructor(trace: string, deadlineAt: string, stop: () => void,progressTimeoutMs?:number) {
    if(progressTimeoutMs!==undefined&&(!Number.isSafeInteger(progressTimeoutMs)||progressTimeoutMs<1||progressTimeoutMs>120000))throw Error("Invalid playback stall bound");
    this.progressTimeoutMs=progressTimeoutMs;this.trace = trace; this.stop = stop;
    this.settled = new Promise(resolve => { this.resolve = resolve; });
    this.timer = setTimeout(() => { const stop=!this.stopped;this.expired = true; this.endpointSettled = true; this.stopped = true; if(stop)this.stop(); this.finish(); }, progressTimeoutMs??Math.max(1, Date.parse(deadlineAt) - Date.now()));
    this.timer.unref?.();
  }
  progress():void {
    if(this.progressTimeoutMs===undefined||this.stopped)return;
    clearTimeout(this.timer);this.timer=setTimeout(()=>{const stop=!this.stopped;this.expired=true;this.endpointSettled=true;this.stopped=true;if(stop)this.stop();this.finish();},this.progressTimeoutMs);this.timer.unref?.();
  }
  /** Only the active output owner may publish timing. The optional adapter
   * sees frame coordinates, never sample data or voice reference material. */
  project(segmentId:string,frame:{frameId:string;sampleCount:number;sampleOffset:number;format:{sampleRateHz:number}},
    endpoint:string,revision:number,adapter?:TimingAdapter) {
    if(this.stopped||this.produced||this.endpointSettled||this.synthesisCompleted)throw Error('Playback retired');
    if(!this.timing){
      this.timing=new SegmentTiming({interactionTraceId:this.trace,endpointId:endpoint,voiceRevision:revision,outputOwner:randomUUID()},adapter);
      this.timingOwner={endpoint,revision,adapter};
    }
    const owner=this.timingOwner;
    if(!owner||owner.endpoint!==endpoint||owner.revision!==revision||owner.adapter!==adapter)throw Error('Playback owner changed');
    const projected=this.timing.frame({segmentId,frameId:frame.frameId,sampleRateHz:frame.format.sampleRateHz,
      sampleCount:frame.sampleCount,sampleOffset:frame.sampleOffset});
    if(this.stopped||this.produced||this.endpointSettled||this.synthesisCompleted)throw Error('Playback retired');
    return projected;
  }
  emittedOutput(samples = 0): void {
    if (this.stopped||this.produced||this.endpointSettled||this.synthesisCompleted) throw new Error('Endpoint playback already stopped');
    this.emitted = true;
    this.samples += samples;
  }
  interrupt(): void { if (!this.stopped) { this.stopped = true; this.timing?.retire(); this.stop(); } }
  synthesized(): void { this.synthesisCompleted = true; this.timing?.retire(); }
  producerSettled(): void { this.produced = true; this.timing?.retire(); if (!this.emitted) this.endpointSettled = true; this.finish(); }
  acknowledge(message: unknown): boolean {
    if (!message || typeof message !== 'object' || Array.isArray(message)) return false;
    const value = message as Record<string, unknown>;
    if (Object.keys(value).length !== 4 || value.type !== 'playbackSettled' || value.interactionTraceId !== this.trace || !Number.isSafeInteger(value.receivedSamples) || Number(value.receivedSamples) < 0 || Number(value.receivedSamples) > this.samples || !['completed', 'stopped'].includes(String(value.outcome)) || typeof value.outcome !== 'string') return false;
    if (this.endpointSettled) return false;
    if (value.outcome === 'completed' && (!this.synthesisCompleted || this.stopped || !this.samples || value.receivedSamples !== this.samples)) return false;
    this.endpointSettled = true;
    if (value.outcome === 'stopped') this.interrupt();
    this.finish();
    return true;
  }
  private finish(): void {
    if (!this.produced || !this.endpointSettled) return;
    clearTimeout(this.timer); this.resolve();
  }
}
