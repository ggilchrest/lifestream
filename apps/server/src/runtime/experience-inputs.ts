import {createHash} from 'node:crypto';
import type {MemoryRepository} from '@lifestream/storage-sqlite';
import {gameExperienceEpisode,visualExperienceEpisode,type ExperienceScope,type Source} from '@lifestream/contracts/experience';
import type {VisualObservationEpisode} from '@lifestream/contracts/visual-memory';
import {gameEpisodeFamilyKey} from '@lifestream/contracts/game-memory';
import type {GameExperienceEpisode} from '@lifestream/contracts/game-activity';

/** One attributable-source filter for runtime reconciliation and isolated recovery. */
export function retainedExperienceSources(memories:MemoryRepository,scope:ExperienceScope,contentAllowed:(content:string)=>boolean,visualEpisodes:readonly VisualObservationEpisode[]=[],gameEpisodes:readonly GameExperienceEpisode[]=[],nowMs=Date.now()):Source[]{
 const statements=memories.contextRecords(scope.assistantId,scope.principalId,scope.relationshipId).flatMap(r=>{
  const p=r.provenance;
  if(r.assistantId!==scope.assistantId||p.actor!==scope.principalId||p.relationshipId!==scope.relationshipId||r.lifecycle.status!=='active'||typeof p.sourceTurnRef!=='string'||!contentAllowed(r.content))return [];
  let content=r.content;
  if(p.epistemicStatus!=='userStatement'||p.transformation==='qualified-semantic-proposal-v2'||p.proposalVersion!==undefined){
   // The host validates exact quotes before admission. Verify retained provenance
   // and the persisted representation; never promote the proposed meaning.
   const quote=p.evidenceQuote,meaning=p.proposedMeaning,uncertainty=p.uncertainty;
   if(p.transformation!=='qualified-semantic-proposal-v2'||p.proposalVersion!==2||p.epistemicStatus!=='assertion'||p.administrativeOrigin!==undefined&&p.administrativeOrigin!==false||p.actorId!==undefined&&p.actorId!==scope.principalId||p.effectiveUserId!==undefined&&p.effectiveUserId!==scope.principalId||(p.actorId===undefined)!==(p.effectiveUserId===undefined)||!p.sourceTurnRef.trim()||p.source!==`turn:${p.sourceTurnRef}`||p.sourceFamily!==p.source||p.sourceRevision!==1||!Number.isSafeInteger(r.lifecycle.revision)||Number(r.lifecycle.revision)<1||!Number.isSafeInteger(p.policyRevision)||Number(p.policyRevision)<1||typeof p.automaticMemoryKey!=='string'||!/^[a-f0-9]{64}$/u.test(p.automaticMemoryKey)||typeof p.sourceDigest!=='string'||!/^[a-f0-9]{64}$/u.test(p.sourceDigest)||typeof quote!=='string'||!quote.trim()||quote.length>1000||typeof meaning!=='string'||!meaning.trim()||meaning.length>400||!Array.isArray(uncertainty)||uncertainty.length>4||uncertainty.some(v=>typeof v!=='string'||!v.trim()||v.length>160))return [];
   const expected=`User assertion (unverified interpretation): ${meaning}\nEvidence: ${quote}${uncertainty.length?`\nUncertainty: ${uncertainty.join('; ')}`:''}`;
   if(r.content!==expected)return [];
   content=`User stated: ${quote}`;
   if(!contentAllowed(content))return [];
  }
  return [{id:r.id,revision:Number(r.lifecycle.revision),family:String(p.sourceFamily??p.source??r.id),digest:createHash('sha256').update(content).digest('hex'),content,occurredAt:r.createdAt}];
 }).slice(-256);
 const visual=visualEpisodes.flatMap(episode=>{const content=JSON.stringify(episode);if(content.length>4000||Buffer.byteLength(content)>8192||!contentAllowed(content))return [];const source:Source={id:`visual-episode:${episode.episodeId}`,revision:episode.revision,family:`visual:${episode.independenceKeys[0]}`,digest:createHash('sha256').update(content).digest('hex'),content,occurredAt:episode.occurredAt};return visualExperienceEpisode(source)&&episode.scope.principalId===scope.principalId&&episode.scope.assistantId===scope.assistantId&&episode.scope.relationshipId===scope.relationshipId&&Date.parse(episode.expiresAt)>nowMs?[source]:[];});
 const games=gameEpisodes.flatMap(episode=>{const content=JSON.stringify(episode);if(content.length>4000||Buffer.byteLength(content)>8192||!contentAllowed(content))return [];const source:Source={id:`game-episode:${episode.episodeId}`,revision:episode.revision,family:`game:${gameEpisodeFamilyKey(episode)}`,digest:createHash('sha256').update(content).digest('hex'),content,occurredAt:episode.occurredFrom};return gameExperienceEpisode(source,nowMs)&&episode.scope.principalId===scope.principalId&&episode.scope.assistantId===scope.assistantId&&episode.scope.relationshipId===scope.relationshipId?[source]:[];});
 return [...statements,...visual,...games].slice(0,256);
}
