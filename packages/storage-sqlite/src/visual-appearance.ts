import {createHash} from 'node:crypto';
import type {VisualMemoryOwner,VisualObservationEpisode} from '@lifestream/contracts/visual-memory';
import type {Database,Transaction} from './database.ts';

export type VisualAppearanceAssessment=Readonly<{
  observationId:string;
  observationRevision:number;
  headVisibility:'usable'|'occluded'|'outOfFrame'|'unknown';
  hat:'present'|'notVisible'|'unknown';
}>;
const digest=(input:unknown)=>createHash('sha256').update(JSON.stringify(input)).digest('hex');
const key=(owner:VisualMemoryOwner)=>digest([owner.principalId,owner.assistantId,owner.relationshipId]);

/** Retain only the structured feature of the selected visible observation.
 * A model caption cannot supply a binding, a usable-head flag, or an absence. */
export function validVisualAppearance(episode:VisualObservationEpisode,assessment:VisualAppearanceAssessment){
 const observation=episode.observations[0];
 if(!observation||episode.observations.length!==1||!assessment||
    Object.keys(assessment).sort().join(',')!=='hat,headVisibility,observationId,observationRevision'||
    assessment.observationId!==observation.observationId||assessment.observationRevision!==observation.revision||
    observation.epistemicKind!=='visibleFeature'||observation.subject.binding==='unidentified'||
    !observation.subject.subjectRef||!observation.subject.basisRefs.length)return false;
 if(!['usable','occluded','outOfFrame','unknown'].includes(assessment.headVisibility)||
    !['present','notVisible','unknown'].includes(assessment.hat))return false;
 if(assessment.headVisibility!=='usable')return assessment.hat==='unknown';
 return observation.visibility==='inView';
}

function basis(episode:VisualObservationEpisode,value:VisualAppearanceAssessment){
 return digest(['appearance-v1',episode.sourceDigest,value.observationId,value.observationRevision,value.headVisibility,value.hat]);
}

/** Called inside the original source admission transaction. */
export function retainVisualAppearance(tx:Transaction,episode:VisualObservationEpisode,value:VisualAppearanceAssessment){
 if(!validVisualAppearance(episode,value))throw Error('invalid_visual_appearance');
 tx.run('INSERT INTO visual_appearance_assessments VALUES (?,?,?,?,?,?,?)',episode.episodeId,
   episode.sourceDigest,value.observationId,value.observationRevision,value.headVisibility,value.hat,basis(episode,value));
}

type Stored={source_digest:string;observation_id:string;observation_revision:number;
 head_visibility:VisualAppearanceAssessment['headVisibility'];hat:VisualAppearanceAssessment['hat'];basis_digest:string};

/** A projection can advance the owning episode's revision while retaining its
 * original source. Correction and erasure remove this linked row atomically. */
export function readVisualAppearance(db:Database,episode:VisualObservationEpisode):VisualAppearanceAssessment|null{
 if(episode.state!=='retained'||episode.correctionRefs.length||episode.sourceDigest!==digest({scope:episode.scope,observations:episode.observations}))return null;
 const row=db.readGet<Stored>(`SELECT a.source_digest,a.observation_id,a.observation_revision,a.head_visibility,a.hat,a.basis_digest
  FROM visual_appearance_assessments a JOIN visual_observation_episodes e ON e.episode_id=a.episode_id
  WHERE e.scope_key=? AND e.episode_id=? AND e.revision=? AND e.state='retained' AND e.expires_at>?`,
  key(episode.scope),episode.episodeId,episode.revision,Date.now());
 if(!row||row.source_digest!==episode.sourceDigest)return null;
 const value={observationId:row.observation_id,observationRevision:row.observation_revision,headVisibility:row.head_visibility,hat:row.hat};
 return validVisualAppearance(episode,value)&&row.basis_digest===basis(episode,value)?Object.freeze(value):null;
}

/** The hot release path checks the epoch, never a fresh history scan. */
export function visualAppearanceRevision(db:Database,owner:VisualMemoryOwner):number|null{
 const row=db.readGet<{revision:number}>('SELECT revision FROM visual_appearance_revisions WHERE scope_key=?',key(owner));
 return !row?0:Number.isSafeInteger(row.revision)&&row.revision>0?row.revision:null;
}
