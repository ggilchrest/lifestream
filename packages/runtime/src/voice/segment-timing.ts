/** Optional, synchronous view of a selected provider's already available
 * alignment. It cannot schedule audio, read PCM, enter a prompt or extend the
 * output lease. Absent timing retains the ordinary PCM amplitude path. */
export type OutputIdentity = Readonly<{
  interactionTraceId:string; endpointId:string; outputOwner:string; voiceRevision:number;
}>;
export type SegmentFrame = Readonly<{
  segmentId:string; frameId:string; sampleRateHz:number; sampleOffset:number; sampleCount:number;
}>;
export type TimingIdentity = OutputIdentity & SegmentFrame & Readonly<{
  timeOrigin:'segment-start'; adapterId:string; adapterRevision:number; mappingRevision:string; cueSet:string;
}>;
export type SpeechCue = Readonly<{cue:string;startSample:number;endSample:number}>;
export type TimingAdapter = Readonly<{
  id:string; revision:number; configurationRef:string; mappingRevision:string; cueSet:string;
  sampleRates:readonly number[]; toleranceMs:number|null; calibrationMs:number;
  health:()=> 'ready'|'unavailable';
  observe:(request:TimingIdentity)=>unknown;
}>;
type Failure = 'noTimingSource'|'adapterUnavailable'|'unknownTolerance'|'unsupportedRate'|
  'adapterChanged'|'incompatibleTrack'|'clockOffset'|'clockDrift';
const label=(v:unknown):v is string=>typeof v==='string'&&/^[A-Za-z0-9_.:/-]{1,128}$/.test(v);
const validClock=(n:number)=>Number.isSafeInteger(n)&&n>=0;

/** Project only public configuration references. Never serialize the adapter. */
export function inspectTiming(source:TimingAdapter|undefined,rate:number){
  const base={sampleRateHz:rate,timeOrigin:'segment-start' as const,timeUnit:'samples' as const,
    encoding:'pcm_s16le',channels:1,fallback:'amplitude' as const};
  function unavailable(reason:Failure){
    return {...base,adapterId:'pcm-amplitude.v1',adapterRevision:1,health:'unavailable' as const,
      configurationRef:null,cueSet:null,mappingRevision:null,calibrationMs:null,toleranceMs:null,
      timedSpeech:false,reason};
  }
  if(!source)return unavailable('noTimingSource');
  try {
    const {id,revision,configurationRef,cueSet,mappingRevision,sampleRates,toleranceMs,calibrationMs}=source;
    if(!label(id)||!label(configurationRef)||!Number.isSafeInteger(revision)||revision<1||
      !label(cueSet)||!label(mappingRevision)||!Array.isArray(sampleRates)||sampleRates.length>3||
      sampleRates.some(n=>![16000,24000,48000].includes(n))||
      !Number.isFinite(calibrationMs)||Math.abs(calibrationMs)>1000)return unavailable('adapterUnavailable');
    let health:'ready'|'unavailable'='unavailable';
    try{if(source.health()==='ready')health='ready';}catch{/* A provider fault cannot stop speech. */}
    const tolerance=toleranceMs!==null&&Number.isFinite(toleranceMs)&&toleranceMs>=0&&toleranceMs<=1000?toleranceMs:null;
    const reason:Failure|null=health!=='ready'?'adapterUnavailable':!sampleRates.includes(rate)?'unsupportedRate':
      tolerance===null?'unknownTolerance':null;
    return {...base,adapterId:id,adapterRevision:revision,configurationRef,cueSet,mappingRevision,health,
      calibrationMs,toleranceMs:tolerance,timedSpeech:reason===null,reason};
  }catch{return unavailable('adapterUnavailable');}
}

function readCues(value:unknown,frame:TimingIdentity):SpeechCue[]|null{
  if(!Array.isArray(value)||value.length>64)return null;
  const cues:SpeechCue[]=[];
  let last=0;
  for(const v of value){
    if(!v||typeof v!=='object')return null;
    const {cue,startSample,endSample}=v;
    if(typeof cue!=='string'||!/^[A-Za-z0-9_-]{1,32}$/.test(cue)||!validClock(startSample)||
      !validClock(endSample)||startSample<last||endSample<=startSample||
      startSample>=frame.sampleOffset+frame.sampleCount||endSample<=frame.sampleOffset||
      endSample>frame.sampleRateHz*900)return null;
    last=endSample;
    cues.push({cue,startSample,endSample});
  }
  return cues;
}

export class SegmentTiming {
  private readonly identity:OutputIdentity;
  private readonly source:TimingAdapter|undefined;
  private readonly segments=new Set<string>();
  private segment:string|undefined;
  private nextSample=0;
  private rate=0;
  private firstOffset:number|undefined;
  private disabled:Failure|null=null;
  private pin:string|undefined;
  private closed=false;

  constructor(identity:OutputIdentity,source?:TimingAdapter){
    if(!identity.outputOwner||!identity.interactionTraceId||!identity.endpointId||
      !Number.isSafeInteger(identity.voiceRevision)||identity.voiceRevision<1)throw Error('Invalid output ownership');
    const {interactionTraceId,endpointId,outputOwner,voiceRevision}=identity;
    this.identity=Object.freeze({interactionTraceId,endpointId,outputOwner,voiceRevision});
    this.source=source;
  }
  retire(){this.closed=true;this.segments.clear();}

  frame(frame:SegmentFrame){
    if(this.closed)throw Error('Playback retired');
    const {segmentId,frameId,sampleRateHz:rate,sampleOffset:at,sampleCount:count}=frame;
    if(!segmentId||segmentId.length>200||!frameId||!validClock(at)||!Number.isSafeInteger(count)||
      count<1||count>4800||![16000,24000,48000].includes(rate)||at+count>rate*900)
      throw Error('Invalid speech sample clock');
    if(segmentId!==this.segment){
      if(this.segments.has(segmentId)||this.segments.size>=128)throw Error('Speech segment retired');
      if(at!==0)throw Error('Invalid new segment clock');
      this.segment=segmentId;this.rate=rate;this.segments.add(segmentId);
      this.firstOffset=undefined;this.nextSample=0;this.disabled=null;
    }
    if(at!==this.nextSample||this.rate!==rate)throw Error('Discontinuous segment clock');
    this.nextSample+=count;
    const source=this.source, selection=inspectTiming(source,rate);
    const value={...this.identity,segmentId,frameId,sampleRateHz:rate,sampleOffset:at,sampleCount:count,timeOrigin:'segment-start' as const,adapterId:selection.adapterId,
      adapterRevision:selection.adapterRevision,mappingRevision:selection.mappingRevision,cueSet:selection.cueSet};
    const fallback=(reason:Failure,offsetMs:number|null=null,driftMs:number|null=null)=>{
      this.disabled=reason;
      return {...value,mode:'amplitude' as const,reason,offsetMs,driftMs,cues:[] as SpeechCue[]};
    };
    if(this.disabled)return fallback(this.disabled);
    if(!source||!selection.timedSpeech||selection.toleranceMs===null||selection.calibrationMs===null||
      !selection.cueSet||!selection.mappingRevision)return fallback(selection.reason??'noTimingSource');
    const pin=JSON.stringify([selection.adapterId,selection.adapterRevision,selection.mappingRevision,selection.cueSet,
      selection.configurationRef,selection.toleranceMs,selection.calibrationMs]);
    this.pin??=pin;
    if(pin!==this.pin)return fallback('adapterChanged');
    const request:TimingIdentity=Object.freeze({...value,cueSet:selection.cueSet,mappingRevision:selection.mappingRevision});
    try{
      const response=source.observe(request) as Record<string,unknown>|null;
      if(!response||typeof response!=='object'||Object.entries(request).some(([k,v])=>response[k]!==v))return fallback('incompatibleTrack');
      const measured=response.measuredSample;
      if(typeof measured!=='number'||!validClock(measured))return fallback('incompatibleTrack');
      const offsetMs=(measured-at)*1000/rate-selection.calibrationMs;
      this.firstOffset??=offsetMs;
      const driftMs=offsetMs-this.firstOffset;
      if(Math.abs(offsetMs)>selection.toleranceMs)return fallback('clockOffset',offsetMs,driftMs);
      if(Math.abs(driftMs)>selection.toleranceMs)return fallback('clockDrift',offsetMs,driftMs);
      const cues=readCues(response.cues,request);
      if(!cues)return fallback('incompatibleTrack');
      return {...request,mode:'timed' as const,reason:null,cues,offsetMs,driftMs,toleranceMs:selection.toleranceMs};
    }catch{return fallback('adapterUnavailable');}
  }
}
