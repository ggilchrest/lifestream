import {projectSpeech} from '@lifestream/runtime/voice/segmenter';
import type {InferenceChunk,InferenceProvider,InferenceRequest,ProviderCallContext} from '@lifestream/runtime/inference';

/** Host-only inputs. Never forward this object to an acquisition provider. */
export type GroundedTurnInput = Readonly<{
  userText:string; conversation?:string; historicalAt?:number; interval?:Readonly<{from:number;through:number;jurisdiction:string}>; interactionId:string; deadlineAt:string; signal:AbortSignal;
  /** Host-only original delivery deadline; resolution may shorten deadlineAt. */
  deliveryDeadlineAt?:string;
  current:()=>boolean; lookupStarted?:()=>void; lookupSettled?:()=>void;
}>;
/** Only the evidence owner can construct this projection. These are complete atomic clauses. Candidate leases require independent validation before release.
 * Order is evidence-owner chronology; all qualifications must be in text. */
export type GroundedClause = Readonly<{
  id:string; text:string; sourceLineage?:Readonly<{version:1;digests:readonly string[]}>; sourceId:string; sourceRevision:string; locator:string; citation?:Readonly<{title:string;url:string}>; fact?:Readonly<{subject:string;predicate:string;value:string;unit?:string;effectiveFrom?:number;effectiveUntil?:number}>;
}>;
export type GroundedEvidenceLease = Readonly<{
  clauses:readonly GroundedClause[];
  complete:boolean; gap?:string|undefined; preface?:string; checkedIntervals?:readonly {from:number;through:number}[];
  isCurrent:()=>boolean;
  /** The owner rechecks the exact clause's rights, scope and dependencies. */
  admits:(clause:GroundedClause)=>boolean;
  /** Candidate leases check complete groups independently before release. */
  validate?:(clauses:readonly GroundedClause[],signal:AbortSignal)=>Promise<readonly string[]>;
  finish?:(released:readonly GroundedClause[])=>void;
  coverageComplete?:()=>boolean;
  /** Source-mapped verifier may expand later groups only inside its byte bound. */
  compactLaterGroups?:boolean;
  semanticGroupLimit?:boolean;
  /** Checked host-owned paragraphs may retain exact LF separators. */
  exactParagraphText?:true;
}>;
export type GroundedTurn = Readonly<{
  isCurrent:()=>boolean;
  citationFor?:(text:string)=>Readonly<{clauseId:string;sourceId:string;sourceRevision:string;locator:string;title:string;url:string}>|undefined;
  generate:(provider:InferenceProvider,request:InferenceRequest,context:ProviderCallContext)=>AsyncIterable<InferenceChunk>;
}>;
export interface GroundedTurnPort {
  start(input:GroundedTurnInput):Promise<GroundedTurn|null>;
}

const GAP='I don’t have enough verified evidence to answer that.';
const PARTIAL='I don’t have verified evidence for the remaining details.';
const MAX_CLAUSES=24;
const MAX_BYTES=12000;
export const GROUNDED_GROUP_BYTES=2400;
export const GROUNDED_MAX_CHECKS=4;
/** Opening remains independent; larger exact source groups are packed only
 * within a fixed byte ceiling and at most six clauses per later check. */
export function groundedGroupEnd(clauses:readonly {text:string}[],index:number,limit=6):number{
  if(index===0)return Math.min(1,clauses.length);
  let end=index,size=0;
  while(end<clauses.length&&end-index<limit){
    const bytes=Buffer.byteLength(clauses[end]!.text);
    if(end>index&&size+bytes>GROUNDED_GROUP_BYTES)break;
    size+=bytes;end++;
  }
  return end;
}
export function groundedCheckCount(clauses:readonly {text:string}[],limit=6):number{
  let count=0;for(let i=0;i<clauses.length;count++)i=groundedGroupEnd(clauses,i,limit);return count;
}

const live=(input:GroundedTurnInput)=>!input.signal.aborted&&Date.now()<Date.parse(input.deadlineAt)&&input.current();
const current=(input:GroundedTurnInput,lease:GroundedEvidenceLease|null)=> {
  try{return live(input)&&(!lease||lease.isCurrent());}catch{return false;}
};

// Verify one immutable group at a time. A provider that ignores cancellation
// cannot hold the transport open or publish a delayed answer after retirement.
async function checkedIds(
  input:GroundedTurnInput,lease:GroundedEvidenceLease,group:readonly GroundedClause[],
  signal:AbortSignal,eligible:()=>boolean,
):Promise<ReadonlySet<string>|undefined>{
  const candidates=new Set(group.map(c=>c.id));
  if(!lease.validate)return candidates;
  const controller=new AbortController();
  const combined=AbortSignal.any([signal,input.signal,controller.signal]);
  const deadline=setTimeout(()=>controller.abort(),Math.min(30_000,Math.max(1,Date.parse(input.deadlineAt)-Date.now())));
  const guard=setInterval(()=>{if(!eligible())controller.abort();},50);
  let dispose=()=>{};
  try{
    if(combined.aborted||!eligible())return;
    const cancelled=new Promise<undefined>(resolve=>{
      const stop=()=>resolve(undefined);
      combined.addEventListener('abort',stop,{once:true});
      dispose=()=>combined.removeEventListener('abort',stop);
      if(combined.aborted)stop();
    });
    const result:unknown=await Promise.race([lease.validate(group,combined),cancelled]);
    if(combined.aborted||!eligible()||!Array.isArray(result)||result.length>group.length)return;
    const accepted=new Set<string>();
    for(const id of result){
      if(typeof id!=='string'||!candidates.has(id)||accepted.has(id))return;
      accepted.add(id);
    }
    return accepted;
  }catch{return;}finally{dispose();clearInterval(guard);clearTimeout(deadline);controller.abort();}
}

/** Conservative release: only independently checked text is admitted. The
 * exact checked rendering is the release unit and no citation string can
 * authorize a different proposition. Source ownership and semantic checking precede this
 * seam, not in the transport or speech segmenter. */
export function checkedGroundedTurn(input:GroundedTurnInput,lease:GroundedEvidenceLease|null):GroundedTurn {
  const clauses:GroundedClause[]=[];
  const ids=new Set<string>();
  let bytes=0,truncated=false;
  const duplicates=new Set<string>();
  if(lease)for(const clause of lease.clauses){
    if(ids.has(clause.id))duplicates.add(clause.id);
    ids.add(clause.id);
  }
  if(lease)for(const clause of lease.clauses){
    if(clauses.length>=MAX_CLAUSES||bytes+Buffer.byteLength(clause.text)>MAX_BYTES){truncated=true;break;}
    if(typeof clause.id!=='string'||!clause.id.trim()||duplicates.has(clause.id)||!clause.text.trim()||(lease.compactLaterGroups||lease.exactParagraphText?/[\x00-\x09\x0b-\x1f\x7f-\x9f]/u:/[\x00-\x1f\x7f-\x9f]/u).test(clause.text)||projectSpeech(clause.text)!==clause.text.trim().replace(/\s+/gu,' ')||!clause.sourceId||!clause.sourceRevision||!clause.locator){truncated=true;continue;}
    bytes+=Buffer.byteLength(clause.text);
    clauses.push(Object.freeze({...clause,
      ...(clause.citation?{citation:Object.freeze({...clause.citation})}:{}),
      ...(clause.fact?{fact:Object.freeze({...clause.fact})}:{}),
      ...(clause.sourceLineage?{sourceLineage:Object.freeze({...clause.sourceLineage,
        digests:Object.freeze([...clause.sourceLineage.digests])})}:{})
    }));
  }
  const isCurrent=()=>current(input,lease);
  const verified=new Set<string>();
  const admitted=(clause:GroundedClause)=>{
    try{return isCurrent()&&lease?.admits(clause)===true&&isCurrent();}
    catch{return false;}
  };
  return {isCurrent,citationFor(text){
    if(!isCurrent())return;const clause=clauses.find(c=>c.text===text.trim());
    if(!clause?.citation||!verified.has(clause.id)||!admitted(clause))return;
    return {clauseId:clause.id,sourceId:clause.sourceId,sourceRevision:clause.sourceRevision,locator:clause.locator,...clause.citation};
  },async *generate(_provider,_request,context){
    const eligible=()=>!context.signal.aborted&&isCurrent();
    const released:GroundedClause[]=[];
    let omitted=truncated,index=0,invalidVerdict=false;
    while(index<clauses.length){
      if(!eligible())return;
      // The opening is checked alone. Later groups are bounded; the voice
      // producer may synthesize already accepted speech while these run.
      const end=lease?.compactLaterGroups?groundedGroupEnd(clauses,index,lease.semanticGroupLimit?3:6):Math.min(clauses.length,index+(index===0?1:4));
      const group=Object.freeze(clauses.slice(index,end));
      const accepted=await checkedIds(input,lease!,group,context.signal,eligible);
      if(!eligible())return;
      if(!accepted){invalidVerdict=true;break;}
      for(const clause of group){
        if(!eligible())return;
        if(!accepted.has(clause.id)||!admitted(clause)){omitted=true;continue;}
        if(!eligible())return;
        if(!released.length&&lease?.preface){
          yield {kind:'text',text:lease.preface+'\n\n'};
          if(!eligible())return;
          if(!admitted(clause)){omitted=true;continue;}
        }
        verified.add(clause.id);
        yield {kind:'text',text:(released.length?'\n\n':'')+clause.text};
        released.push(clause);
        await new Promise<void>(resolve=>setImmediate(resolve));
      }
      index=end;
    }
    if(!eligible())return;
    if(invalidVerdict||!released.length||omitted||(!lease?.complete&&!lease?.coverageComplete?.())){
      const gap=invalidVerdict?'I could not verify the remaining statements because the check returned an invalid result.':
        lease?.gap??(released.length?PARTIAL:GAP);
      yield {kind:'text',text:(released.length?'\n\n':'')+gap};
    }
    if(!eligible())return;
    if(!invalidVerdict&&released.every(admitted)&&eligible()){
      try{lease?.finish?.(Object.freeze([...released]));}catch{/* Optional persistence cannot add facts. */}
    }
    if(eligible())yield {kind:'done'};
  }};

}

/** Starts only an explicitly classified operation. Owner callbacks distinguish
 * lookup admission/dispatch from the local library check. */
export type GroundedTurnDependencies = {
  requiresEvidence:(text:string,input:GroundedTurnInput)=>boolean;
  resolve:(input:GroundedTurnInput)=>Promise<GroundedEvidenceLease|null>;
};
export function createGroundedTurnPort(deps:GroundedTurnDependencies):GroundedTurnPort {
  return {async start(input){
    if(!deps.requiresEvidence(input.userText,input))return null;
    if(!live(input))return checkedGroundedTurn(input,null);
    let lease:GroundedEvidenceLease|null=null;
    const leaseNow=Date.now(),leaseDeadline=Math.min(Date.parse(input.deadlineAt),leaseNow+30000);
    const remaining=Math.max(1,leaseDeadline-leaseNow);
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),remaining);
    const signal=AbortSignal.any([input.signal,controller.signal]);
    let remove=()=>{};
    // Even a provider exception is a factual gap, never an unrestricted retry.
    try{
      const cancelled=new Promise<null>(resolve=>{const abort=()=>resolve(null);signal.addEventListener('abort',abort,{once:true});remove=()=>signal.removeEventListener('abort',abort);if(signal.aborted)abort();});
      lease=await Promise.race([deps.resolve({...input,signal,deadlineAt:new Date(leaseDeadline).toISOString(),deliveryDeadlineAt:input.deadlineAt}),cancelled]);
    }catch{}finally{clearTimeout(timer);remove();}
    // A private resolution timeout is not the end of the original delivery
    // lease. It cannot authorize a fact, only an honest time limitation.
    if(!lease&&controller.signal.aborted&&live(input))lease={clauses:[],complete:false,gap:'I ran out of verification time before checking the requested details.',isCurrent:()=>live(input),admits:()=>false};
    return checkedGroundedTurn(input,lease);
  }};
}
