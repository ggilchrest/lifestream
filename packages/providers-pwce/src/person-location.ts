import {createHash} from 'node:crypto';
import {boundedJson,canonicalJson,validateCapabilitySchema} from '@lifestream/runtime/capabilities/schema-validation';
import type {PwceQualifiedSlice} from '@lifestream/runtime/context/pwce-mapping';
import {locationBundle as profile,locationSchema} from './location-bundle.ts';
import {PWCE_OBJECT_BUNDLE} from './object-bundle.ts';

export type LocationSelection={worldRef:string;siteRef:string;externalEntityId:string;sourceRef:string;maxAgeMs:number};
export type PersonLocation={spaceRef:string;observedAt:number;until:number;revision:number;basisDigest:string;confidence:number|null};
export const locationProperty=profile.property;
export async function readPersonLocation(raw:PwceQualifiedSlice|null,selection:LocationSelection,signal:AbortSignal):Promise<PersonLocation|null>{
 const {worldRef,siteRef,externalEntityId,maxAgeMs,sourceRef}=selection;
 if(signal.aborted||profile.requires.bundleDigest!==PWCE_OBJECT_BUNDLE.bundleDigest||!raw||
  !Number.isSafeInteger(maxAgeMs)||maxAgeMs<1||maxAgeMs>profile.maxAgeMs||raw.environmentRef!=='normal'||
  raw.worldRef!==worldRef||raw.siteRefs.length!==1||raw.siteRefs[0]!==siteRef||raw.queryMode!=='current'||
  raw.knowledgeState!=='current'||raw.items.length!==1)return null;
 const item=raw.items[0]!;
 if(item.subjectRef!==siteRef+'::'+externalEntityId||item.siteRef!==siteRef||item.sourceRef!==sourceRef||
    item.property!==profile.property||item.knowledgeState!=='current'||item.quality!=='nominal'||
    item.freshnessState!=='current'||item.freshnessAccepted!==true||!item.freshnessMs||!item.basis||
    !item.evidenceRefs.length||item.contradictions?.length||!item.eventTime||!item.recordedAt||
    !item.projectionRevision||!boundedJson(item.value,2048))return null;
 const value=structuredClone(item.value) as {bundleDigest:string;state:string;spaceRef:string;confidence?:number};
 const revision=Number(item.projectionRevision),observedAt=Date.parse(item.eventTime);
 const evaluated=Date.parse(raw.evaluatedAt),recorded=Date.parse(item.recordedAt);
 const until=Math.min(observedAt+Math.min(item.freshnessMs,maxAgeMs),Date.parse(raw.authorityExpiresAt),
    item.validUntil===undefined?Infinity:Date.parse(item.validUntil));
 if(!Number.isSafeInteger(revision)||revision<1||String(revision)!==item.projectionRevision||
    !(observedAt<=recorded&&recorded<=evaluated&&evaluated<=Date.now()&&Date.now()<until)||
    value?.bundleDigest!==profile.bundleDigest||value.state!=='qualified')return null;
 const basisDigest=createHash('sha256').update(canonicalJson([worldRef,siteRef,externalEntityId,sourceRef,
  item.evidenceRefs,item.projectionRevision,item.eventTime,item.recordedAt,value])).digest('hex');
 if(!await validateCapabilitySchema(locationSchema,value,signal)||signal.aborted||Date.now()>=until)return null;
 return {spaceRef:value.spaceRef,observedAt,until,revision,basisDigest,confidence:value.confidence??null};
}
