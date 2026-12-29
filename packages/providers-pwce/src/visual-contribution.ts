import {randomUUID} from 'node:crypto';
import {EXPECTED_PWCE_PROFILE,type PwceGatewayClient} from './client.ts';

type Diagnostic={kind:'batchAdmitted'|'batchRejected'|'batchFailed'|'captureLeaseEnded';authority:false;coverage:'bounded_best_effort'};
type TraceAuthority=Readonly<{
 purpose:'visualDiagnostics';authorityContextRef:string;worldRef:string;siteRef:string;
 executionEnvironmentRef:'normal'|'live'|'test'|'replay'|'simulation'|'dry-run';
 /** The owner must abort this signal on withdrawal, including while negotiating. */
 current:()=>boolean;signal:AbortSignal;
}>;
const namespace='lifestream.visual.runtime';
const kinds=new Set(['batchAdmitted','batchRejected','batchFailed','captureLeaseEnded']);
const result=(status:'unsupported'|'notSent'|'unconfirmed'|'telemetryOnly')=>Object.freeze({
 status,canonicalObservation:false,externalAssertion:false,humanAssertion:false,grantsAuthority:false
});
const ref=(value:unknown)=>typeof value==='string'&&value.trim().length>0&&value.length<=128;

/** The pinned gateway offers only trace custody for this purpose. No
 * publication runs by default, and this path never accepts visual content. */
export async function contributeVisualStatus(
 client:Pick<PwceGatewayClient,'publishTrace'>|undefined,
 operation:'diagnostics'|'finding',events:readonly Diagnostic[],grant?:TraceAuthority
){
 if(operation!=='diagnostics')return result('unsupported');
 if(!client||!grant||grant.purpose!=='visualDiagnostics'||!ref(grant.authorityContextRef)||
    !ref(grant.worldRef)||!ref(grant.siteRef)||!grant.signal||!Array.isArray(events)||!events.length||events.length>100||
    !['normal','live','test','replay','simulation','dry-run'].includes(grant.executionEnvironmentRef))return result('notSent');
 const {authorityContextRef,worldRef,siteRef,executionEnvironmentRef,signal}=grant;
 const current=()=>{
  try{return !signal.aborted&&grant.current()===true&&!signal.aborted&&grant.purpose==='visualDiagnostics'&&
    grant.authorityContextRef===authorityContextRef&&grant.worldRef===worldRef&&grant.siteRef===siteRef&&
    grant.executionEnvironmentRef===executionEnvironmentRef&&grant.signal===signal;}catch{return false;}
 };
 if(!current())return result('notSent');
 // Only a bounded histogram. Never forward a receipt, identifiers, frame
 // hashes, observation text, personal counts, credentials or raw samples.
 const counts:Record<string,number>={};
 for(const event of events){
  const kind=event?.kind;
  if(!kinds.has(kind)||event.authority!==false||event.coverage!=='bounded_best_effort')return result('notSent');
  counts[kind]=(counts[kind]??0)+1;
 }
 const requestId=randomUUID(),correlationId=randomUUID();
 if(!current())return result('notSent');
 try{
  const receipt=await client.publishTrace(authorityContextRef,{worldRef,siteRef,executionEnvironmentRef,requestId,correlationId,
   traceNamespace:namespace,events:[{type:'visual.resourceCounts',counts,coverage:'bounded_best_effort',authority:false}]},signal);
  if(!current()||receipt.profileId!==EXPECTED_PWCE_PROFILE.profileId||receipt.profileVersion!==EXPECTED_PWCE_PROFILE.profileVersion||
     receipt.requestId!==requestId||receipt.correlationId!==correlationId||receipt.worldRef!==worldRef||
     receipt.executionEnvironmentRef!==executionEnvironmentRef||receipt.traceNamespace!==namespace||receipt.acceptedEventCount!==1||
     !ref(receipt.traceBatchRef)||receipt.custody!=='pwce_bounded_development')return result('unconfirmed');
  return result('telemetryOnly');
 }catch{return result('unconfirmed');}
}
