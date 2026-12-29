import {createHash} from 'node:crypto';
import type {AutomaticMemory,MemoryScope} from './automatic-memory.ts';
import {compareHistoricalAppearance,appearanceComparisonCurrent,appearanceComparisonPolicy,
 type CurrentAppearance,type HistoricalAppearanceEpisode,type AppearanceComparison} from '@lifestream/runtime/visual-memory/comparison';

export type VisualHistorySelection=Readonly<{
 result:AppearanceComparison;
 current:()=>boolean;
}>;

/** Runs only in optional idle work. Snapshot every retained opportunity before
 * grouping. A missing assessment cannot quietly disappear from the denominator. */
export function prepareVisualHistory(memory:AutomaticMemory,owner:MemoryScope,current:CurrentAppearance,
 calendarTimeZone:string,permitted:()=>boolean,now:()=>number=Date.now):VisualHistorySelection|null{
 try{
  const selectedAt=now(),fromMs=selectedAt-appearanceComparisonPolicy.windowMs;
  const epoch=memory.visualAppearanceEpoch(owner),policy=memory.visualProcessing(owner);
  const {scope}=current;
  if(epoch===null||!policy||scope.assistantId!==owner.assistantId||scope.principalId!==owner.principalId||
   scope.relationshipId!==owner.relationshipId||!scope.subjectRef||!permitted())return null;
  const history=memory.visualHistory(owner,fromMs,selectedAt);
  const window=history.window;
  if(!window.complete||window.episodes.length>appearanceComparisonPolicy.maxEpisodes)return null;
  const rows:HistoricalAppearanceEpisode[]=[];
  let validUntil=current.freshUntilMs;
  for(const episode of window.episodes){
   const original=episode.observations[0];
   if(!original||episode.observations.some(item=>!item.subject.subjectRef||item.subject.subjectRef!==original.subject.subjectRef||
     item.subject.binding==='unidentified'||!item.subject.basisRefs.length))return null;
   if(original.subject.subjectRef!==scope.subjectRef)continue;
   const assessment=memory.visualAssessment(owner,episode);
   if(!assessment||episode.observations.length!==1||episode.independenceKeys.length!==1||original.independenceKey!==episode.independenceKeys[0])return null;
   const capturedAtMs=Date.parse(original.earliestCaptureAt);
   validUntil=Math.min(validUntil,Date.parse(episode.expiresAt),capturedAtMs+appearanceComparisonPolicy.windowMs);
   // Preserve counterexamples and unknowns, including an unusable head.
   // An unrepresentable source makes this window unavailable.
   const limitations=[...new Set([...original.limitations,...original.subject.limitations,original.uncertainty])];
   if(limitations.length>8)return null;
   rows.push({scope:{...scope},sourceFamily:original.independenceKey,sessionId:episode.scope.sessionId,capturedAtMs,
    attribution:original.subject.binding==='userConfirmed'?'userConfirmed':'verifiedBinding',
    headVisibility:assessment.headVisibility,hat:assessment.hat,limitations,
    episodeId:episode.episodeId,episodeRevision:episode.revision,lifecycleRevision:episode.revision,
    lifecycle:'active',retainedUntilMs:Date.parse(episode.expiresAt)});
  }
  if(!history.isCurrent()||!permitted()||now()>=validUntil)return null;
  const boundaryRevision=createHash('sha256').update(JSON.stringify([window.boundaryRevision,epoch,policy,calendarTimeZone])).digest('hex');
  const guard=(revision:string)=>{
   if(revision!==boundaryRevision||!permitted()||now()>=validUntil)return false;
   const live=memory.visualProcessing(owner);
   return !!live&&live.ordinary===policy.ordinary&&live.visual===policy.visual&&memory.visualAppearanceEpoch(owner)===epoch;
  };
  const result=compareHistoricalAppearance({scope,nowMs:selectedAt,calendarTimeZone,
   relationshipAuthorized:true,visualHistoryAllowed:true,audiencePermits:true,subjectBindingCurrent:true,
   coverage:{fromMs,toMs:selectedAt,complete:true,totalEpisodes:rows.length,boundaryRevision},
   current,episodes:rows},guard);
  if(result.status!=='qualified'||!appearanceComparisonCurrent(result,now()))return null;
  return Object.freeze({result,current:()=>appearanceComparisonCurrent(result,now())});
 }catch{return null;}
}
