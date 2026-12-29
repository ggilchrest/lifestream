import {randomUUID} from 'node:crypto';
import type {PwceResponseBinding} from '@lifestream/runtime/context/pwce-mapping';
import {EXPECTED_PWCE_PROFILE,type PwceGatewayClient,type PwceIdentityScope} from './client.ts';
import {PwceCacheError} from './cache.ts';
import {PwceTransportError} from './transport.ts';

export type PwceSourceHealth={
  siteRef:string;sourceRef:string;transport:'subscribed'|'snapshot'|'reported'|'offline'|'connecting';
  lastEventTime:string|null;
};
export type PwceSourceReport={
  status:'missing'|'healthy'|'degraded';sources:PwceSourceHealth[];evaluatedAt:string;
  sourceCount:number;offlineSourceCount:number;unavailableSourceCount:number;
};
export type PwceHealthScope=Pick<PwceResponseBinding,'siteRefs'|'authorityContextRef'|'authorityExpiresAt'|'worldRef'|'executionEnvironmentRef'>&PwceIdentityScope;
const malformed=():never=>{throw new PwceTransportError('invalid_response','Invalid scoped source health');};
const owned=(v:unknown):v is Record<string,unknown>=>Boolean(v)&&typeof v==='object'&&!Array.isArray(v);
function time(value:unknown):string{
  if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(value)||
      !Number.isFinite(Date.parse(value))||new Date(value).toISOString().slice(0,19)!==value.slice(0,19))return malformed();
  return value;
}
const ref=(v:unknown):v is string=>typeof v==='string'&&/^[a-z0-9][a-z0-9._-]{0,63}$/.test(v);

export function mapPwceHealth(data:unknown,b:PwceResponseBinding):PwceSourceReport{
  const sites=new Set(b.siteRefs),seen=new Set<string>();
  if(!sites.size||sites.size!==b.siteRefs.length||!b.siteRefs.every(ref)||!b.authorityContextRef||
    !(Date.parse(time(b.authorityExpiresAt))>(b.now??Date.now())))throw new PwceCacheError('scope_unavailable');
  if(!owned(data)||data.profileId!==EXPECTED_PWCE_PROFILE.profileId||data.profileVersion!==EXPECTED_PWCE_PROFILE.profileVersion||
     data.worldRef!==b.worldRef||data.executionEnvironmentRef!==b.executionEnvironmentRef||data.requestId!==b.requestId||
     data.correlationId!==b.correlationId||(data.authorityContextRef!==undefined&&data.authorityContextRef!==b.authorityContextRef)||
     !Array.isArray(data.sources)||data.sources.length>256||data.sources.length!==data.sourceCount)return malformed();
  let offline=0,unavailable=0;
  const sources=data.sources.map((source):PwceSourceHealth=>{
    if(!owned(source)||!ref(source.siteRef)||!sites.has(source.siteRef)||!ref(source.sourceRef)||seen.has(source.sourceRef)||
      !['online','offline','configured','degraded','connecting','unknown'].includes(String(source.status))||typeof source.status!=='string')return malformed();
    seen.add(source.sourceRef);
    if(source.status!=='online')unavailable++;
    if(source.status==='offline')offline++;
    const transport=source.status==='offline'?'offline':source.status!=='online'?'connecting':
      source.lastStatusReason==='live_events_connected'?'subscribed':source.lastStatusReason==='state_synced'?'snapshot':'reported';
    return {siteRef:source.siteRef,sourceRef:source.sourceRef,transport,lastEventTime:source.lastEventTime==null?null:time(source.lastEventTime)};
  });
  const status=sources.length===0?'unknown':unavailable?'degraded':'healthy';
  if(data.status!==status||offline!==data.offlineSourceCount||unavailable!==data.unavailableSourceCount)return malformed();
  return {status:status==='unknown'?'missing':status,sources,evaluatedAt:time(data.evaluatedAt),
    sourceCount:sources.length,offlineSourceCount:offline,unavailableSourceCount:unavailable};
}

/** Only the authenticated scope controls the selected sites. Health cannot
 * establish a current observation, a placement or permission for an effect. */
export async function readPwceHealth(client:PwceGatewayClient,scope:PwceHealthScope,isCurrent:()=>boolean,
  signal?:AbortSignal):Promise<PwceSourceReport>{
  const {worldRef,executionEnvironmentRef,authorityContextRef,authorityExpiresAt,siteRefs,
    assistantRef,endpointRef,participantRefs,audienceRef}=structuredClone(scope);
  function guard(){
    signal?.throwIfAborted();
    if(!isCurrent()||!siteRefs.length||!siteRefs.every(ref)||!(Date.parse(authorityExpiresAt)>Date.now()))
      throw new PwceCacheError('scope_unavailable');
  }
  guard();
  const requestId=randomUUID(),correlationId=randomUUID();
  const envelope={worldRef,executionEnvironmentRef,authorityContextRef,requestId,correlationId};
  const response=await client.request({...envelope,operation:'health.get',assistantRef,endpointRef,participantRefs,audienceRef,
    ...(siteRefs.length===1?{siteRef:siteRefs[0]}:{})},signal);
  guard();
  return mapPwceHealth(response,{...envelope,siteRefs,authorityExpiresAt});
}
