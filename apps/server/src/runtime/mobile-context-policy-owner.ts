import {healthSourceConsentOriginal,healthSourceConsentScope,type HealthSourceConsentOriginal,type HealthSourceConsentScope,type HealthSourceConsentRequest,type HealthSourceConsentApproval,type HealthSourceConsentReserved,type HealthSourceConsentResult,type HealthSourceConsentTerminal} from '@lifestream/contracts/mobile-context-health-source-consent';
import {calendarSourceConsentOriginal,calendarSourceConsentScope,type CalendarSourceConsentOriginal,type CalendarSourceConsentScope,type CalendarSourceConsentRequest,type CalendarSourceConsentApproval,type CalendarSourceConsentReserved,type CalendarSourceConsentResult,type CalendarSourceConsentTerminal} from '@lifestream/contracts/mobile-context-calendar-source-consent';
import {calendarDeliveryLocatorIdentity,type CalendarDeliveryItem} from '@lifestream/contracts/mobile-context-calendar-delivery';
import type {CalendarEvent} from '@lifestream/contracts/mobile-context-calendar';
import type {CalendarEnrollment} from '@lifestream/contracts/mobile-context-calendar-delivery';
import {calendarPolicyOriginal,calendarPolicyScope,type CalendarPolicyOriginal,type CalendarPolicyScope,type CalendarPolicyResult,type CalendarPolicyTerminal} from '@lifestream/contracts/mobile-context-calendar-policy-owner';
import {calendarSelectionDigest,calendarSyncRunMatchesSettings,calendarSettingsCanonical,type CalendarSelectionIdentity} from '@lifestream/contracts/mobile-context-calendar-settings-control';
import type {CalendarChange} from '@lifestream/contracts/mobile-context-calendar';
import type {CalendarAccess,CalendarPolicyBinding,CalendarGovernance} from '@lifestream/storage-sqlite';
import type {LocalContext} from '../auth/local-auth.ts';
import {readSessionEndpoint} from './session-context.ts';
import {randomUUID} from 'node:crypto';
import {healthPolicyDigest as digest,healthPolicyCanonical as canonical,healthPolicyOriginal,healthPolicyScope,healthPolicyPin,healthPolicyLimits,type HealthPolicyOriginal as OriginalHealthPolicyOriginal,type HealthPolicyScope as OriginalHealthPolicyScope,type HealthRetentionChoice,type HealthPolicyResult as OriginalHealthPolicyResult,type HealthPolicyTerminal as OriginalHealthPolicyTerminal} from '@lifestream/contracts/mobile-context-policy-owner';
import {mobilePolicyReference,type Database,type MobileAccess,type MobileEnrollment,type MobilePolicyBinding,type MobileGovernance,type MobileContextRepository} from '@lifestream/storage-sqlite';
import type {MobileChange} from '@lifestream/contracts/mobile-context';
import {RecoveryJournal,type SourcePolicyFence} from '../admin/recovery-journal.ts';
import {PhoneHealthPreferences,type Preference} from './phone-health-preferences.ts';
type ImportPin=NonNullable<ReturnType<RecoveryJournal['sourceSnapshot']>['acceptedImports']>[number];
type PolicyOriginal=OriginalHealthPolicyOriginal|CalendarPolicyOriginal|CalendarSourceConsentOriginal|HealthSourceConsentOriginal;
type PolicyScope=OriginalHealthPolicyScope|CalendarPolicyScope|CalendarSourceConsentScope|HealthSourceConsentScope;
type PolicyResult=OriginalHealthPolicyResult|CalendarPolicyResult|CalendarSourceConsentResult|HealthSourceConsentResult;
type PolicyTerminal=OriginalHealthPolicyTerminal|CalendarPolicyTerminal|CalendarSourceConsentTerminal|HealthSourceConsentTerminal;
type PolicyAccess=MobileAccess|CalendarAccess;
type PolicyEnrollment=MobileEnrollment|CalendarEnrollment;
type PolicyBinding=MobilePolicyBinding|CalendarPolicyBinding;
const policyOriginal=(value:unknown)=>healthPolicyOriginal(value)??calendarPolicyOriginal(value)??calendarSourceConsentOriginal(value)??healthSourceConsentOriginal(value);
const policyScope=(value:unknown)=>healthPolicyScope(value)??calendarPolicyScope(value)??calendarSourceConsentScope(value)??healthSourceConsentScope(value);
const policyPrefix=(collector:string)=>collector==='eventKit'?'calendar':'health';
/** Resolve a supplied civil time from actual zone offsets on both sides. A
 * fold/gap has no unique original instant and stays unavailable. */
function civilInstant(local:string,zone:string):number|null {
 try{const m=/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(local);if(!m)return null;
  const target=Date.UTC(+m[1]!,+m[2]!-1,+m[3]!,+m[4]!,+m[5]!,+m[6]!,+(m[7]??'').padEnd(3,'0')),f=new Intl.DateTimeFormat('en',{timeZone:zone,calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
  const parts=(at:number)=>Object.fromEntries(f.formatToParts(new Date(at)).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
  const wall=(at:number)=>{const p=parts(at);return Date.UTC(+p.year!,+p.month!-1,+p.day!,+p.hour!,+p.minute!,+p.second!,((at%1000)+1000)%1000);};
  const offsets=new Set<number>();for(let hours=-48;hours<=48;hours+=6){const at=target+hours*3600000;offsets.add(wall(at)-at);}
  const found=[...offsets].map(offset=>target-offset).filter(at=>wall(at)===target);return found.length===1?found[0]!:null;
 }catch{return null;}
}
function uniqueInstant(at:string,zone:string):boolean {
 try{const d=new Date(at),f=new Intl.DateTimeFormat('en',{timeZone:zone,calendar:'gregory',numberingSystem:'latn',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}),p=Object.fromEntries(f.formatToParts(d).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));return civilInstant(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:${p.second}.${String(d.getUTCMilliseconds()).padStart(3,'0')}`,zone)===d.getTime();}catch{return false;}
}
function calendarInterval(record:CalendarEvent):{start:number;end:number}|null {
 const t=record.time;if(t.kind==='instantRange')return {start:Date.parse(t.start.at),end:Date.parse(t.end.at)};
 if(t.kind!=='allDay'||t.timeZone.kind!=='supplied')return null;
 const start=civilInstant(t.startDate+'T00:00:00',t.timeZone.identifier),end=civilInstant(t.endDateExclusive+'T00:00:00',t.timeZone.identifier);return start===null||end===null?null:{start,end};
}
export type HealthFiniteConfiguration=Readonly<{allowedDurationDays:readonly number[];allowedAnchors:readonly ('sourceEnd'|'firstAuthoritativeImport')[]}>;
export type HealthPolicyContextIdentity=Readonly<{principalId:string;sessionId:string;endpointId:string;authContextDigest:string;sessionRevision:number;endpointConfigurationRevision:number;endpointDigest:string;installationId?:string}>;
export function healthPolicyContextIdentity(database:Database,context:LocalContext):HealthPolicyContextIdentity {const subject=context.effectiveContext,session=readSessionEndpoint(database,context.sessionId),endpoint=session.endpoint;if(!subject||subject.actorId!==context.principalId||subject.effectiveUserId!==context.principalId||subject.authenticatedSessionId!==context.sessionId||!endpoint||endpoint.privacyClass!=='personal')throw Error('policy_review_context_unavailable');return Object.freeze({principalId:context.principalId,sessionId:context.sessionId,endpointId:endpoint.endpointId,authContextDigest:digest(subject),sessionRevision:session.revision,endpointConfigurationRevision:endpoint.configurationRevision,endpointDigest:digest(endpoint),installationId:subject.installationId});}
export type HealthPolicyActor=MobileAccess&Readonly<{identity:HealthPolicyContextIdentity;assertCurrent:(administration:boolean)=>void;administrator:()=>boolean;recipientAllowed?:(assistant:string)=>boolean}>;
export type CalendarProductionAuthority=Readonly<{installationId:()=>string;environmentId:string;destinationId:string;invalidate:CalendarGovernance['invalidate'];answersAllowed:(a:CalendarAccess,e:CalendarEnrollment,assistant:string)=>boolean}>;
type SourceConsentScope=CalendarSourceConsentScope|HealthSourceConsentScope;
type SourceConsentOriginal=CalendarSourceConsentOriginal|HealthSourceConsentOriginal;
type SourceConsentRequest=CalendarSourceConsentRequest|HealthSourceConsentRequest;
type SourceConsentApproval=CalendarSourceConsentApproval|HealthSourceConsentApproval;
type SourceConsentReserved=CalendarSourceConsentReserved|HealthSourceConsentReserved;
type SourceConsentResult=CalendarSourceConsentResult|HealthSourceConsentResult;
export type HealthProductionAuthority=Omit<CalendarProductionAuthority,'answersAllowed'|'invalidate'>&Readonly<{invalidate:MobileGovernance['invalidate'];answersAllowed:(a:MobileAccess,e:MobileEnrollment,assistant:string)=>boolean}>;
type OperationRow={principal_id:string;operation_id:string;scope_digest:string;kind:string;request_digest:string;request_json:string;original_endpoint_id:string;actor_json:string;received_at:string;state:'pending'|'applied';attempt_started:0|1;prepared_json:string|null;outcome_json:string|null};
type DecisionRow={scope_digest:string;revision:number;kind:string;scope_json:string;previous_revision:number;value_json:string;value_digest:string;operation_principal_id:string;operation_id:string;actor_json:string;decided_at:string};
type Selected={key:string;suppressionKey:string;enrollmentId:string;rowDigest:string;previousExpiresAt:string|null;expiresAt:string|null};
type Preview={sourceDigest:string;revision:number;configDigest:string;mappingRevision:number;selection:Selected[];decisionDigest:string;digest:string;affected:number;deleted:number};
const held=(reason:'unknown'|'pending'|'unavailable'|'conflict'|'configuration'|'scope'|'quota'='unavailable'):PolicyResult=>({kind:'held',reason});
const category=(r:{record_type:string;record_json:string})=>r.record_type==='CalendarEvent'?'CalendarEvent':r.record_type==='SleepSegment'?'SleepSegment':JSON.parse(r.record_json).measure;
const boundedJSON=(s:string,max:number)=>{if(typeof s!=='string'||Buffer.byteLength(s)>max)throw Error('policy_payload_unavailable');return JSON.parse(s);};
/** Actual decision history owner. This supplies classification and retention;
 * collection, use and Assistant grants still come from the existing owner. */
export class HealthPolicyOwner {
 private repository:MobileContextRepository|undefined;
 private readonly finite:HealthFiniteConfiguration|undefined;
 readonly preferences:PhoneHealthPreferences;
 private provisionActor:{actor:HealthPolicyActor;row:Preference;category:string}|undefined;
 preference(a:HealthPolicyActor,id:string,tap?:{enabled:boolean;requestId:string;revision:number}){
  if(!this.production||this.domain!=='health')throw Error('health_preference_unavailable');
  const previous=this.preferences.current(a.principalId,a.endpointId,id);
  const result=this.preferences.apply(a,id,tap,enrollment=>this.phoneAnswerSharing(a,enrollment,id,'status').enabled===true);
  if(tap&&previous?.revision!==result.revision)(this.production as HealthProductionAuthority).invalidate(a,a.endpointId,'settingsChanged');
  return result;
 }
 provisionPhone(p:Preference,a:HealthPolicyActor){
  const pref=this.preferences,repo=this.repository;
  if(!repo||!this.production||!pref.fence(p)||!a.recipientAllowed?.(p.assistant_id))throw Error('health_scope_changed');
  const chosen=pref.categories(p);
  let e=repo.createUnbound(a,'healthKit');
  // Never attach the preference to a replacement or a source owned by another endpoint.
  pref.bind(p,e);
  if(!e.sourceNamespace){e=repo.bindSource(a,e.enrollmentId,e.revision,{createNew:true});pref.bind(p,e);}
  if(e.configuration.categories.length&&(chosen.length!==e.configuration.categories.length||!chosen.every(k=>e.configuration.categories.includes(k))))throw Error('health_scope_changed');
  if(e.state!=='active'||e.configuration.collectionPaused||!e.configuration.categories.length){
   e=repo.configure(a,e.enrollmentId,e.revision,'active',{...e.configuration,categories:chosen,collectionPaused:false});
  }
  const category=chosen[p.progress];
  if(!category)throw Error('health_scope_changed');
  const common={kind:'sourceConsent' as const,principalId:a.principalId,sourceNamespace:e.sourceNamespace!,collector:'healthKit' as const,category,recipient:null,installationId:this.production.installationId(),environmentId:this.production.environmentId,destinationId:this.production.destinationId};
  for(const purpose of ['collection','transmission'] as const){
   const scope={...common,purpose};
   if(!this.consentValid(scope)){this.approvePhoneAnswer(a,scope);return;}
  }
  this.provisionActor={actor:a,row:p,category};
  try{if(!this.preparePhoneStorage(a,e.enrollmentId,category))throw Error('health_storage_unavailable');}
  finally{this.provisionActor=undefined;}
  const progress=p.progress+1;
  pref.advance(p,progress===chosen.length?'ready':'preparing',progress,this.now());
 }
 private approvedStorageDefault(a:HealthPolicyActor,r:PolicyOriginal,revision:number,hasData:boolean){
  const step=this.provisionActor;
  if(!step||step.actor!==a||hasData||revision!==0||r.scope.category!==step.category||!this.preferences.fence(step.row))return false;
  return r.command==='approveMapping'&&r.classification==='sensitive'||
   r.command==='setRawRetention'&&r.scope.principalId===a.principalId&&r.scope.collector==='healthKit'&&
   r.scope.sourceNamespace===step.row.source_namespace&&r.choice.mode==='finite'&&r.choice.durationDays===30&&r.choice.anchor==='firstAuthoritativeImport';
 }
 constructor(readonly database:Database,readonly journal:RecoveryJournal,readonly maximumRecords:number,finite?:HealthFiniteConfiguration,readonly now:()=>number=Date.now,readonly domain:'health'|'calendar'='health',readonly production?:CalendarProductionAuthority|HealthProductionAuthority){
  if(!Number.isSafeInteger(maximumRecords)||maximumRecords<1||maximumRecords>100000)throw Error('policy_record_bound');
  this.preferences=new PhoneHealthPreferences(database,()=>JSON.stringify([production?.installationId(),production?.environmentId,production?.destinationId]));
  if(production)this.production=Object.freeze({...production});
  if(finite){const f=structuredClone(finite);if(Object.keys(f).sort().join(',')!=='allowedAnchors,allowedDurationDays'||!Array.isArray(f.allowedDurationDays)||!f.allowedDurationDays.length||new Set(f.allowedDurationDays).size!==f.allowedDurationDays.length||f.allowedDurationDays.some(d=>!Number.isSafeInteger(d)||d<=0)||!Array.isArray(f.allowedAnchors)||!f.allowedAnchors.length||new Set(f.allowedAnchors).size!==f.allowedAnchors.length||f.allowedAnchors.some(a=>!['sourceEnd','firstAuthoritativeImport'].includes(a)))throw Error('policy_finite_configuration');this.finite=Object.freeze({allowedDurationDays:Object.freeze([...f.allowedDurationDays]),allowedAnchors:Object.freeze([...f.allowedAnchors])});}
 }
 attach(repository:MobileContextRepository){if(this.repository&&this.repository!==repository)throw Error('policy_repository_already_attached');this.repository=repository;}
 private schemaReady():boolean {try{const required=['mobile_policy_original_immutable','mobile_policy_original_no_delete','mobile_policy_decision_chain','mobile_policy_decision_no_update','mobile_policy_decision_no_delete','mobile_policy_import_once','mobile_policy_record_no_update','mobile_policy_record_no_delete'];return required.every(name=>!!this.database.connection.prepare("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name=?").get(name))&&['principal_id','source_key','binding_digest'].every((name,index)=>this.database.connection.prepare('PRAGMA table_info(mobile_context_policy_records)').all().some(row=>row.name===name&&row.pk===index+1));}catch{return false;}}
 private decisionFor(row:OperationRow):boolean {try{const r=this.original(row),d=this.database.connection.prepare('SELECT * FROM mobile_context_policy_decisions WHERE operation_principal_id=? AND operation_id=? LIMIT 2').all(row.principal_id,row.operation_id) as DecisionRow[];if(row.state!=='applied')return d.length===0;if(d.length!==1)return false;const v=d[0]!,receipt=boundedJSON(row.outcome_json!,healthPolicyLimits.responseBytes);return v.scope_digest===row.scope_digest&&v.scope_json===canonical(r.scope)&&v.kind===r.scope.kind&&v.previous_revision===r.expectedRevision&&v.revision===r.expectedRevision+1&&v.value_digest===digest(this.value(r))&&v.value_json===canonical(this.value(r))&&receipt.revision===v.revision&&receipt.decisionDigest===v.value_digest&&receipt.scopeDigest===v.scope_digest&&receipt.operationId===row.operation_id&&receipt.requestDigest===row.request_digest&&receipt.sqlCommit===true&&v.actor_json===row.actor_json;}catch{return false;}}
 private sourceDigest(scope:PolicyScope):string {if(scope.kind==='classification')return digest(null);return digest(this.database.connection.prepare('SELECT enrollment_id,endpoint_id,collector,source_namespace,revision,state,configuration_json FROM mobile_context_enrollments WHERE principal_id=? AND collector=? AND source_namespace=? ORDER BY enrollment_id').all(scope.principalId,scope.collector,scope.sourceNamespace));}
 private row(principal:string,id:string):OperationRow|null {const r=this.database.connection.prepare("SELECT principal_id,operation_id,scope_digest,kind,request_digest,CASE WHEN length(CAST(request_json AS BLOB))<=131072 THEN request_json END AS request_json,original_endpoint_id,CASE WHEN length(CAST(actor_json AS BLOB))<=4096 THEN actor_json END AS actor_json,received_at,state,attempt_started,CASE WHEN length(CAST(prepared_json AS BLOB))<=262144 THEN prepared_json END AS prepared_json,CASE WHEN length(CAST(outcome_json AS BLOB))<=524288 THEN outcome_json END AS outcome_json FROM mobile_context_policy_operations WHERE principal_id=? AND operation_id=?").get(principal,id) as OperationRow|undefined;if(!r)return null;boundedJSON(r.request_json,healthPolicyLimits.requestBytes);boundedJSON(r.actor_json,4096);if(r.prepared_json!==null)boundedJSON(r.prepared_json,healthPolicyLimits.preparedBytes);if(r.outcome_json!==null)boundedJSON(r.outcome_json,healthPolicyLimits.responseBytes);return r;}
 private original(row:OperationRow){const r=policyOriginal(boundedJSON(row.request_json,healthPolicyLimits.requestBytes));if(!r||r.operationId!==row.operation_id||r.command!==row.kind||digest(r)!==row.request_digest||digest(r.scope)!==row.scope_digest||r.scope.kind!=='classification'&&r.scope.principalId!==row.principal_id)throw Error('policy_original_unavailable');return r;}
 private projection(row:OperationRow){this.original(row);if(![0,1].includes(row.attempt_started)||!['pending','applied'].includes(row.state)||row.attempt_started===0&&row.prepared_json!==null||row.attempt_started===1&&row.prepared_json===null||row.state==='pending'&&row.outcome_json!==null||row.state==='applied'&&(row.attempt_started!==1||!row.outcome_json))throw Error('policy_phase_unavailable');return digest({requestDigest:row.request_digest,state:row.state,attemptStarted:row.attempt_started,prepared:row.prepared_json,outcome:row.outcome_json});}
 private fence(row:OperationRow):SourcePolicyFence {return {family:this.original(row).scope.kind==='sourceConsent'?(this.original(row).scope.category==='CalendarEvent'?'calendarSourceConsent':'healthSourceConsent'):this.original(row).scope.category==='CalendarEvent'?'calendarPolicy':'healthPolicy',principalId:row.principal_id,operationId:row.operation_id,requestDigest:row.request_digest,reservationDigest:digest({requestDigest:row.request_digest,state:'pending',attemptStarted:0,prepared:null,outcome:null})};}
 private checked(row:OperationRow,proof:SourcePolicyFence):boolean {
  try{const f=this.fence(row);if(proof.family!==f.family||proof.reservationDigest!==f.reservationDigest||proof.requestDigest!==f.requestDigest)return false;const p=this.projection(row);if(row.state==='pending'){if(row.attempt_started===0)return !proof.preparedDigest&&!proof.terminalDigest;const data=boundedJSON(row.prepared_json!,healthPolicyLimits.preparedBytes);return data.originalDigest===row.request_digest&&data.custodyDigest===digest({endpoint:row.original_endpoint_id,actor:boundedJSON(row.actor_json,4096),receivedAt:row.received_at})&&proof.preparedDigest===p&&!proof.terminalDigest;}
   const data=boundedJSON(row.prepared_json!,healthPolicyLimits.preparedBytes);if(data.originalDigest!==row.request_digest||data.custodyDigest!==digest({endpoint:row.original_endpoint_id,actor:boundedJSON(row.actor_json,4096),receivedAt:row.received_at}))return false;const prepared={...row,state:'pending' as const,outcome_json:null};return proof.preparedDigest===this.projection(prepared)&&proof.terminalDigest===p;
  }catch{return false;}
 }
 // Batch matching is pure; only the isolated import worker overrides it.
 protected structuralMatches<T>(witness:readonly T[],key:(row:T)=>string,lookup:readonly string[]):(T|undefined)[]{const keys=witness.map(key);return lookup.map(k=>witness[keys.indexOf(k)]);}
 protected importReadPhase():boolean{return false;}
 private importHeads:Map<string,DecisionRow|null>|undefined;
 consistent(principal:string):boolean {try{if(!this.schemaReady()||!this.journal.sourceCurrent())return false;const stamp=()=>canonical([this.database.connection.isTransaction,this.database.connection.prepare('SELECT (SELECT data_version FROM pragma_data_version) AS data_version,(SELECT schema_version FROM pragma_schema_version) AS schema_version,total_changes() AS changes').get()]);const before=stamp();if(this.importReadPhase())this.importHeads=new Map();
  const snapshot=this.journal.sourceSnapshot();
  const validated:{text?:string;binding?:PolicyBinding;hashedText?:string;hashedDigest?:string;verified?:Map<string,ImportPin>}=this.importReadPhase()?{verified:new Map()}:{};
  const proofs=snapshot.policyOperations??[];for(const f of proofs){const row=this.row(f.principalId,f.operationId);if(!row)return false;const r=this.original(row);if(r.scope.kind!=='classification'&&r.scope.principalId!==principal)continue;if(!this.checked(row,f))return false;if(r.command==='requestSourceConsent'){if(row.state!=='pending'||row.attempt_started!==0||!this.decisionFor(row))return false;continue;}if(row.state!=='applied'||!this.decisionFor(row))return false;}for(const pin of snapshot.acceptedImports??[]){if(pin.principalId===principal&&!this.importAccountedFor(pin,validated))return false;}const identities=this.database.connection.prepare('SELECT DISTINCT source_key FROM mobile_context_policy_records WHERE principal_id=? LIMIT 10001').all(principal) as {source_key:string}[];if(identities.length>10000)return false;const pins=this.structuralMatches(snapshot.acceptedImports??[],p=>canonical([p.principalId,p.sourceKey]),identities.map(r=>canonical([principal,r.source_key])));if(identities.some((r,i)=>!pins[i]||!(validated.verified?.get(r.source_key)===pins[i]||this.firstImport(principal,r.source_key,validated,pins[i]??null))))return false;const rows=this.database.connection.prepare("SELECT principal_id,operation_id FROM mobile_context_policy_operations WHERE kind<>'setRawRetention' OR principal_id=? LIMIT 10001").all(principal) as {principal_id:string;operation_id:string}[];if(rows.length>10000)return false;return this.structuralMatches(proofs,f=>canonical([f.principalId,f.operationId]),rows.map(r=>canonical([r.principal_id,r.operation_id]))).every(Boolean) && before===stamp() && this.sameStructuralSnapshot(snapshot);}catch{return false;}finally{this.importHeads=undefined;}}
 private sameStructuralSnapshot(before:ReturnType<RecoveryJournal['sourceSnapshot']>):boolean {const after=this.journal.sourceSnapshot();return before===after||canonical(after)===canonical(before);}
 // The answer worker owns a detached SQLite snapshot. A verified decision
 // chain can be reused there. Its consent expiry is still checked on each use.
 private answerHeads?:Map<string,DecisionRow|null>;
 private answerBindings?:Map<string,PolicyBinding>;
 freezeAnswerHistory(){
  if(this.database.path!==':memory:'||this.database.connection.prepare('PRAGMA database_list').all().some(r=>r.file))throw Error('health_answer_requires_isolation');
  this.database.connection.exec('PRAGMA query_only=ON');
  this.journal.freezeForAnswer();
  this.answerEvidence=new Map();this.answerHeads=new Map();this.answerBindings=new Map();
 }
 private head(scope:PolicyScope):DecisionRow|null {
  const heads=this.answerHeads??this.importHeads;
  const key=heads?digest(scope):'';
  if(heads?.has(key))return heads.get(key)??null;
  const rows=this.headRows(scope);
  const proofs=this.structuralMatches(this.journal.sourceSnapshot().policyOperations??[],f=>canonical([f.principalId,f.operationId]),rows.map(row=>canonical([row.operation_principal_id,row.operation_id])));
  const last=this.verifyHeadRows(scope,rows,proofs);
  if(heads&&heads.size<10000)heads.set(key,last);return last;
 }
 private headRows(scope:PolicyScope):DecisionRow[]{
  const rows=this.database.connection.prepare('SELECT * FROM mobile_context_policy_decisions WHERE scope_digest=? ORDER BY revision LIMIT 10001').all(digest(scope)) as DecisionRow[];
  if(rows.length>10000)throw Error('policy_history_quota');return rows;
 }
 private verifyHeadRows(scope:PolicyScope,rows:DecisionRow[],proofs:readonly (SourcePolicyFence|undefined)[]):DecisionRow|null {
  let revision=0;
  for(const [i,row] of rows.entries()){const original=this.row(row.operation_principal_id,row.operation_id),r=original&&this.original(original),proof=proofs[i];if(!original||!r||!proof||!this.checked(original,proof)||original.state!=='applied'||row.revision!==++revision||row.previous_revision!==revision-1||row.kind!==scope.kind||canonical(policyScope(boundedJSON(row.scope_json,4096)))!==canonical(scope)||digest(boundedJSON(row.value_json,4096))!==row.value_digest||row.value_digest!==digest(this.value(r)))throw Error('policy_history_unavailable');const outcome=boundedJSON(original.outcome_json!,healthPolicyLimits.responseBytes);if(outcome.revision!==row.revision||outcome.decisionDigest!==row.value_digest)throw Error('policy_receipt_mismatch');}
  return rows.at(-1)??null;
 }
 // Group only callback-free history reads inside the private import worker.
 // No matching result or head is memoized beyond this synchronous read;
 // the surrounding owner still performs every consent and expiry check.
 private headsFor(scopes:readonly PolicyScope[]):(DecisionRow|null)[]{
  if(!this.importReadPhase())return scopes.map(scope=>this.head(scope));
  const heads=this.importHeads;
  const groups=scopes.map(scope=>{const key=digest(scope);return {scope,key,rows:heads?.has(key)?null:this.headRows(scope)};});
  const rows=groups.flatMap(group=>group.rows??[]);
  if(rows.length>10000)throw Error('policy_history_quota');
  const proofs=this.structuralMatches(this.journal.sourceSnapshot().policyOperations??[],f=>canonical([f.principalId,f.operationId]),rows.map(row=>canonical([row.operation_principal_id,row.operation_id])));
  let offset=0;
  return groups.map(group=>{
   if(group.rows===null)return heads!.get(group.key)??null;
   const last=this.verifyHeadRows(group.scope,group.rows,proofs.slice(offset,offset+group.rows.length));offset+=group.rows.length;
   if(heads&&heads.size<10000)heads.set(group.key,last);return last;
  });
 }
 private value(r:PolicyOriginal){if(r.command==='requestSourceConsent')throw Error('inert_request_not_decision');if(r.command==='approveSourceConsent')return {validity:r.request.validity,requestDigest:digest(r.request)};if(r.command==='revokeSourceConsent')return {revoked:true};return r.command==='approveMapping'?{classification:r.classification}:r.command==='revokeMapping'?{revoked:true}:r.choice;}
 private own(a:HealthPolicyActor,scope:PolicyScope){if((scope.category==='CalendarEvent')!==(this.domain==='calendar'))throw Error('policy_domain');a.assertCurrent(false);if(!a.identity||a.identity.principalId!==a.principalId||a.identity.endpointId!==a.endpointId||!a.current())throw Error('policy_scope');if(scope.kind!=='classification'){if(scope.principalId!==a.principalId||!this.database.connection.prepare('SELECT 1 FROM mobile_context_enrollments WHERE principal_id=? AND collector=? AND source_namespace=?').get(a.principalId,scope.collector,scope.sourceNamespace))throw Error('policy_source_scope');}if(scope.kind==='sourceConsent'){const p=this.production;if(!p||scope.installationId!==p.installationId()||a.identity.installationId!==p.installationId()||scope.environmentId!==p.environmentId||scope.destinationId!==p.destinationId||!this.database.connection.prepare('SELECT 1 FROM mobile_context_enrollments WHERE principal_id=? AND endpoint_id=? AND collector=? AND source_namespace=?').get(a.principalId,a.endpointId,scope.collector,scope.sourceNamespace))throw Error('consent_source_scope');}}

 private authorized(a:HealthPolicyActor,r:PolicyOriginal,revision:number,hasData:boolean){this.own(a,r.scope);if(r.scope.kind==='sourceConsent'){if(r.command==='requestSourceConsent')throw Error('inert_request');if(r.command==='approveSourceConsent'){if(r.scope.purpose==='answers'&&a.recipientAllowed?.(r.scope.recipient)!==true)throw Error('consent_recipient_scope');this.confirmConsent(a,r);}return;}const first=r.scope.category!=='CalendarEvent'&&r.command==='setRawRetention'&&r.choice.mode==='indefinite'&&revision===0&&r.expectedRevision===0&&!hasData;if(!first&&!this.approvedStorageDefault(a,r,revision,hasData)){a.assertCurrent(true);if(!a.administrator())throw Error('policy_administrator_required');}}
 private scopeRecords(scope:Extract<PolicyScope,{kind:'rawRetention'}>){
  type Row={source_key:string;suppression_key:string;enrollment_id:string;record_type:string;record_json:string;policy_ref:string;expires_at:string|null};const rows:Row[]=[];let bytes=0,count=0;
  const cursor=this.database.connection.prepare('SELECT r.* FROM mobile_context_records r JOIN mobile_context_enrollments e ON e.enrollment_id=r.enrollment_id WHERE r.principal_id=? AND e.collector=? AND e.source_namespace=? ORDER BY r.source_key LIMIT ?').iterate(scope.principalId,scope.collector,scope.sourceNamespace,this.maximumRecords+1);
  for(const value of cursor){if(++count>this.maximumRecords)throw Error('policy_selection_quota');const row=value as Row;bytes+=Buffer.byteLength(canonical(row));if(bytes>healthPolicyLimits.responseBytes)throw Error('policy_selection_bytes');if(category(row)===scope.category)rows.push(row);}return rows;
 }
 private answerEvidence?:Map<string,PolicyBinding>;
 private historicalBinding(encoded:string):PolicyBinding {
  const existing=this.answerEvidence?.get(encoded);
  if(existing)return existing;
  const binding=this.evidenceBinding(boundedJSON(encoded,32768));
  if(this.answerEvidence&&this.answerEvidence.size<256)this.answerEvidence.set(encoded,binding);
  return binding;
 }
 private evidenceBinding(input:unknown):PolicyBinding {
  const evidence=input as {binding:PolicyBinding;data:{scope:PolicyBinding['scope'];decisions:Array<{category:Extract<PolicyScope,{kind:'classification'}>['category'];mapping:{revision:number;digest:string};retention:{revision:number;digest:string}}>;sourceRevision:number;configuration:PolicyEnrollment['configuration'];consents?:Array<{scope:SourceConsentScope;revision:number;digest:string}>}};
  if(!evidence||Object.keys(evidence).sort().join(',')!=='binding,data'||!evidence.binding||!evidence.data)throw Error('policy_binding_evidence');const {binding:b,data}=evidence;
  if(canonical(data.scope)!==canonical(b.scope)||data.decisions.length!==data.configuration.categories.length||canonical(data.decisions.map(x=>x.category))!==canonical(data.configuration.categories)||b.digest!==digest(data)||b.policyRef!==policyPrefix(b.scope.collector)+'-policy:'+digest(data)||b.classificationRuleRef!==policyPrefix(b.scope.collector)+'-mapping:'+digest(data.decisions.map(x=>[x.category,x.mapping]))||b.retentionPolicyRef!==policyPrefix(b.scope.collector)+'-retention:'+digest(data.decisions.map(x=>[x.category,x.retention]))||b.revision!==Math.max(...data.decisions.flatMap(x=>[x.mapping.revision,x.retention.revision])))throw Error('policy_binding_evidence');
  for(const item of data.decisions){for(const [scope,ref] of [[{kind:'classification',category:item.category},item.mapping],[{kind:'rawRetention',...data.scope,category:item.category},item.retention]] as const){const typed=policyScope(scope);if(!typed)throw Error('policy_binding_scope');this.head(typed);const version=this.database.connection.prepare('SELECT value_digest FROM mobile_context_policy_decisions WHERE scope_digest=? AND revision=?').get(digest(typed),ref.revision);if(!version||version.value_digest!==ref.digest)throw Error('policy_binding_history');}}
  if(data.consents){if(!Array.isArray(data.consents)||data.consents.length<2||data.consents.length>(b.scope.collector==='eventKit'?258:1548))throw Error('consent_binding_evidence');for(const pin of data.consents){const scope=calendarSourceConsentScope(pin.scope)??healthSourceConsentScope(pin.scope);if(!scope||scope.collector!==b.scope.collector||scope.principalId!==b.scope.principalId||scope.sourceNamespace!==b.scope.sourceNamespace)throw Error('consent_binding_scope');this.head(scope);const v=this.database.connection.prepare('SELECT value_digest FROM mobile_context_policy_decisions WHERE scope_digest=? AND revision=?').get(digest(scope),pin.revision);if(pin.revision===0?pin.digest!==digest(null):!v||v.value_digest!==pin.digest)throw Error('consent_binding_history');}}
  return b;
 }
 private importDigest(principal:string,key:string,suppression:string,scope:PolicyBinding['scope'],at:string){return digest({principalId:principal,sourceKey:key,suppressionKey:suppression,scope,firstAuthoritativeImportAt:at});}
 verifyImportMarker(pin:{principalId:string;sourceKey:string;firstImportDigest:string}):boolean {
  return !!this.firstImport(pin.principalId,pin.sourceKey)&&this.journal.sourceImport(pin)==='matching';
 }
 protected historicalImportProof(_pin:ImportPin,verify:()=>boolean):boolean{return verify();}
 private importAccountedFor(pin:{principalId:string;sourceKey:string;firstImportDigest:string},validated:{text?:string;binding?:PolicyBinding;hashedText?:string;hashedDigest?:string;verified?:Map<string,ImportPin>}):boolean {
  try{const verified=this.historicalImportProof(pin,()=>!!this.firstImport(pin.principalId,pin.sourceKey,validated,pin));if(verified)validated.verified?.set(pin.sourceKey,pin);return verified;}
  catch(error){return error instanceof Error&&error.message==='policy_import_sql_missing'&&this.heldImport(pin);}
 }
 private heldImport(pin:{principalId:string;sourceKey:string;firstImportDigest:string}):boolean {
  const sql=this.database.connection;
  if(!sql.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='mobile_context_reviewed_missing_import'").get())return false;
  return !!sql.prepare(`SELECT 1 FROM mobile_context_reviewed_missing_import h WHERE h.principal_id=? AND h.source_key=? AND h.proof_digest=?
   AND NOT EXISTS(SELECT 1 FROM mobile_context_records r WHERE r.principal_id=h.principal_id AND r.source_key=h.source_key)
   AND NOT EXISTS(SELECT 1 FROM mobile_context_policy_records m WHERE m.principal_id=h.principal_id AND m.source_key=h.source_key)`).get(pin.principalId,pin.sourceKey,pin.firstImportDigest);
 }
 // Only the existing synchronous import consistency scan reuses the pure
 // bounded canonical digest of a byte-identical historical evidence string.
 // The pin, identity, scope, history and timing checks remain per record.
 private importBindingDigest(encoded:string,validated?:{hashedText?:string;hashedDigest?:string}):string {
  if(this.importReadPhase()&&validated){
   if(validated.hashedText===encoded&&validated.hashedDigest!==undefined)return validated.hashedDigest;
   const value=digest(boundedJSON(encoded,32768));
   validated.hashedText=encoded;validated.hashedDigest=value;return value;
  }
  return digest(boundedJSON(encoded,32768));
 }
 private firstImport(principal:string,key:string,validated?:{text?:string;binding?:PolicyBinding;hashedText?:string;hashedDigest?:string},matchedPin?:ImportPin|null):{at:string;suppression:string;scope:string}|null {const rows=this.database.connection.prepare('SELECT * FROM mobile_context_policy_records WHERE principal_id=? AND source_key=? LIMIT 10001').all(principal,key) as Array<{first_authoritative_import_at:string;suppression_key:string;source_scope_digest:string;binding_json:string;binding_digest:string}>;if(rows.length>10000)throw Error('policy_binding_quota');const first=rows[0],pin=matchedPin===undefined?this.journal.sourceSnapshot().acceptedImports?.find(p=>p.principalId===principal&&p.sourceKey===key):matchedPin;if(!first){if(pin)throw Error('policy_import_sql_missing');return null;}if(!pin)throw Error('policy_import_pin_missing');for(const row of rows)if(row.first_authoritative_import_at!==first.first_authoritative_import_at||row.suppression_key!==first.suppression_key||row.source_scope_digest!==first.source_scope_digest||this.importBindingDigest(row.binding_json,validated)!==row.binding_digest)throw Error('policy_record_history_unavailable');for(const row of rows){// Bulk imports often share exactly the same historical policy. Reuse only
    // that evidence within one synchronous consistency scan. Each row still
    // verifies its digest, principal, scope, timestamps and journal proof.
    const b=validated?.binding && validated.text===row.binding_json
      ? validated.binding : this.historicalBinding(row.binding_json);
    if(validated){validated.text=row.binding_json;validated.binding=b;}
    if(b.scope.principalId!==principal||digest(b.scope)!==row.source_scope_digest||this.importDigest(principal,key,row.suppression_key,b.scope,row.first_authoritative_import_at)!==pin.firstImportDigest)throw Error('policy_import_pin_conflict');}if(!Number.isFinite(Date.parse(first.first_authoritative_import_at)))throw Error('policy_import_time');return {at:first.first_authoritative_import_at,suppression:first.suppression_key,scope:first.source_scope_digest};}
 private expiry(choice:HealthRetentionChoice,record:unknown,first:string):string|null {if(choice.mode==='indefinite')return null;const r=record as {endAt?:string;startAt?:string;representation?:string;time?:{kind:string;end?:{at?:string}}};const anchor=choice.anchor==='firstAuthoritativeImport'?first:r.time?.kind==='instantRange'?r.time.end?.at:r.time?.kind==='allDay'?(()=>{const interval=calendarInterval(record as CalendarEvent);return interval?new Date(interval.end).toISOString():undefined;})():r.endAt??(r.representation==='point'?r.startAt:undefined);if(!anchor)throw Error('policy_source_end_unavailable');const n=Date.parse(anchor)+choice.durationDays*86400000;if(!Number.isSafeInteger(n)||!Number.isFinite(new Date(n).getTime()))throw Error('policy_expiry_bounds');return new Date(n).toISOString();}
 private previewData(a:HealthPolicyActor,r:PolicyOriginal):Preview {
  this.own(a,r.scope);if(!this.consistent(a.principalId))throw Error('policy_history_unavailable');const current=this.head(r.scope),revision=current?.revision??0;if(revision!==r.expectedRevision)throw Error('policy_revision_conflict');let mappingRevision=0;const selected:Selected[]=[];
  if(r.command==='setRawRetention'){const mapping=this.head({kind:'classification',category:r.scope.category});if(!mapping||mapping.revision!==r.mappingRevision||'revoked'in JSON.parse(mapping.value_json))throw Error('policy_mapping_unavailable');mappingRevision=mapping.revision;const rows=this.scopeRecords(r.scope);this.authorized(a,r,revision,rows.length>0);
   if(r.choice.mode==='finite'&&(!this.finite?.allowedDurationDays.includes(r.choice.durationDays)||!this.finite.allowedAnchors.includes(r.choice.anchor)))throw Error('policy_finite_configuration');
   for(const row of rows){const first=this.firstImport(a.principalId,row.source_key);if(!first||first.suppression!==row.suppression_key)throw Error('policy_legacy_record_unavailable');if(row.expires_at!==null&&!Number.isFinite(Date.parse(row.expires_at)))throw Error('policy_existing_expiry_unavailable');const wasExpired=row.expires_at!==null&&Date.parse(row.expires_at)<=this.now();const expiresAt=wasExpired?row.expires_at:this.expiry(r.choice,JSON.parse(row.record_json),first.at);selected.push({key:row.source_key,suppressionKey:row.suppression_key,enrollmentId:row.enrollment_id,rowDigest:digest(row),previousExpiresAt:row.expires_at,expiresAt});}
  }else this.authorized(a,r,revision,false);
  const core={reviewContext:a.identity,sourceDigest:this.sourceDigest(r.scope),deletedKeys:selected.filter(row=>row.expiresAt!==null&&Date.parse(row.expiresAt)<=this.now()).map(row=>row.key),revision,configDigest:digest(this.finite??null),mappingRevision,selection:selected,decisionDigest:digest(this.value(r)),originalDigest:digest(r)};if(Buffer.byteLength(canonical(core))>healthPolicyLimits.preparedBytes)throw Error('policy_selection_quota');return {...core,digest:digest(core),affected:selected.length,deleted:selected.filter(row=>row.expiresAt!==null&&Date.parse(row.expiresAt)<=this.now()).length};
 }
 inspect(a:HealthPolicyActor,scope:PolicyScope):PolicyResult {try{this.own(a,scope);if(scope.kind==='classification'&&!a.administrator())return held('scope');if(!this.consistent(a.principalId))return held();const h=this.head(scope);let canChange=false;try{a.assertCurrent(true);canChange=a.administrator();}catch{}this.own(a,scope);return {kind:'status',scope,revision:h?.revision??0,value:h?JSON.parse(h.value_json):null,canChangeDuration:scope.kind==='rawRetention'&&canChange} as PolicyResult;}catch{return held('scope');}}
 preview(a:HealthPolicyActor,r:PolicyOriginal):PolicyResult {try{const p=this.previewData(a,r);this.own(a,r.scope);return {kind:'ready',digest:p.digest,revision:p.revision,affected:p.affected,deleted:p.deleted,configDigest:p.configDigest};}catch(e){return held(String(e).includes('configuration')?'configuration':String(e).includes('conflict')?'conflict':String(e).includes('administrator')?'scope':'unavailable');}}
 apply(a:HealthPolicyActor,r:PolicyOriginal,previewDigest?:string):PolicyResult {
  try{this.own(a,r.scope);if(r.command==='requestSourceConsent')return held('scope');if(this.row(a.principalId,r.operationId))return this.reconcile(a,r);const p=this.previewData(a,r);const firstDefault=r.scope.category!=='CalendarEvent'&&r.command==='setRawRetention'&&r.choice.mode==='indefinite'&&p.revision===0&&p.affected===0;if(!firstDefault&&previewDigest!==p.digest)return held('conflict');if(!this.repository)throw Error('policy_repository_unavailable');const at=new Date(this.now()).toISOString(),requestDigest=digest(r),actor={principalId:a.principalId,endpointId:a.endpointId,reviewContext:a.identity};
   this.database.durableTransaction(()=>{this.authorized(a,r,p.revision,p.affected>0);const row:OperationRow={principal_id:a.principalId,operation_id:r.operationId,scope_digest:digest(r.scope),kind:r.command,request_digest:requestDigest,request_json:canonical(r),original_endpoint_id:a.endpointId,actor_json:canonical(actor),received_at:at,state:'pending',attempt_started:0,prepared_json:null,outcome_json:null};const f=this.fence(row);if(this.journal.sourcePolicy(f,'reserved',f.reservationDigest,true)!=='created')throw Error('policy_reservation_unavailable');this.database.connection.prepare('INSERT INTO mobile_context_policy_operations VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(row.principal_id,row.operation_id,row.scope_digest,row.kind,row.request_digest,row.request_json,row.original_endpoint_id,row.actor_json,row.received_at,row.state,row.attempt_started,null,null);});
   // The independent reservation now holds general use. Only this admitted
   // exact operation can proceed; never recapture a different selection.
   this.database.durableTransaction(()=>{const row=this.row(a.principalId,r.operationId)!;this.authorized(a,r,p.revision,p.affected>0);if(this.projection(row)!==this.fence(row).reservationDigest)throw Error('policy_reservation_changed');if(row.original_endpoint_id!==a.endpointId||this.sourceDigest(r.scope)!==p.sourceDigest)throw Error('policy_custody_changed');const prepared=canonical({...p,custodyDigest:digest({endpoint:row.original_endpoint_id,actor:boundedJSON(row.actor_json,4096),receivedAt:row.received_at})}),candidate={...row,attempt_started:1 as const,prepared_json:prepared};if(this.journal.sourcePolicy(this.fence(row),'prepared',this.projection(candidate),true)!=='created')throw Error('policy_prepared_unavailable');this.database.connection.prepare('UPDATE mobile_context_policy_operations SET attempt_started=1,prepared_json=? WHERE principal_id=? AND operation_id=?').run(prepared,a.principalId,r.operationId);});
   this.database.durableTransaction(()=>{const row=this.row(a.principalId,r.operationId)!;const proof=this.journal.sourceSnapshot().policyOperations!.find(f=>f.principalId===a.principalId&&f.operationId===r.operationId)!;if(!this.checked(row,proof))throw Error('policy_prepared_changed');this.authorized(a,r,p.revision,p.affected>0);if(row.original_endpoint_id!==a.endpointId||this.sourceDigest(r.scope)!==p.sourceDigest)throw Error('policy_source_changed');if(r.command==='setRawRetention'&&this.head({kind:'classification',category:r.scope.category})?.revision!==r.mappingRevision)throw Error('policy_mapping_changed');if((this.head(r.scope)?.revision??0)!==p.revision)throw Error('policy_head_changed');let expectedRecords:string|null=null;
    if(r.scope.kind==='rawRetention'){const actual=this.scopeRecords(r.scope);if(canonical(actual.map(x=>[x.source_key,digest(x)]))!==canonical(p.selection.map(x=>[x.key,x.rowDigest])))throw Error('policy_data_changed');if(p.deleted!==p.selection.filter(record=>record.expiresAt!==null&&Date.parse(record.expiresAt)<=this.now()).length)throw Error('policy_expiry_boundary_changed');expectedRecords=canonical(actual.flatMap(record=>{const selection=p.selection.find(x=>x.key===record.source_key)!;return selection.expiresAt!==null&&Date.parse(selection.expiresAt)<=this.now()?[]:[{...record,expires_at:selection.expiresAt}];}));this.repository!.applyRetentionPlan(a,r.scope,p.selection);}
    const revision=p.revision+1;this.database.connection.prepare('INSERT INTO mobile_context_policy_decisions VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(digest(r.scope),revision,r.scope.kind,canonical(r.scope),p.revision,canonical(this.value(r)),p.decisionDigest,a.principalId,r.operationId,row.actor_json,new Date(this.now()).toISOString());if(r.scope.kind==='sourceConsent')this.production!.invalidate({principalId:a.principalId,endpointId:a.endpointId,current:a.current},r.scope.sourceNamespace,'settingsChanged');this.authorized(a,r,p.revision,p.affected>0);if(!this.schemaReady()||canonical(this.database.connection.prepare('SELECT revision,value_digest FROM mobile_context_policy_decisions WHERE scope_digest=? ORDER BY revision DESC LIMIT 1').get(digest(r.scope)))!==canonical({revision,value_digest:p.decisionDigest})||this.sourceDigest(r.scope)!==p.sourceDigest||r.scope.kind==='rawRetention'&&canonical(this.scopeRecords(r.scope))!==expectedRecords)throw Error('policy_effect_changed');const currentRow=this.row(a.principalId,r.operationId);const currentProof=this.journal.sourceSnapshot().policyOperations?.find(f=>f.principalId===a.principalId&&f.operationId===r.operationId);if(!currentRow||canonical(currentRow)!==canonical(row)||!currentProof||!this.checked(currentRow,currentProof))throw Error('policy_publication_changed');
    const outcome={receiptId:randomUUID(),operationId:r.operationId,requestDigest,scopeDigest:digest(r.scope),revision,decisionDigest:p.decisionDigest,committedAt:new Date(this.now()).toISOString(),sqlCommit:true as const};const terminal={...row,state:'applied' as const,outcome_json:canonical(outcome)};if(this.journal.sourcePolicy(this.fence(row),'terminal',this.projection(terminal),true)!=='created')throw Error('policy_terminal_unavailable');this.database.connection.prepare("UPDATE mobile_context_policy_operations SET state='applied',outcome_json=? WHERE principal_id=? AND operation_id=?").run(terminal.outcome_json,a.principalId,r.operationId);
   });return {kind:'observed',operationId:r.operationId};
  }catch{return held();}
 }
 reconcile(a:HealthPolicyActor,r:PolicyOriginal):PolicyResult {
  try{this.own(a,r.scope);if(!this.schemaReady()||this.database.connection.isTransaction)return held();const row=this.row(a.principalId,r.operationId);if(!row)return held(this.journal.sourceSnapshot().policyOperations?.some(f=>f.principalId===a.principalId&&f.operationId===r.operationId)?'unavailable':'unknown');if(row.request_digest!==digest(r))return held('conflict');const proof=this.journal.sourceSnapshot().policyOperations?.find(f=>f.principalId===a.principalId&&f.operationId===r.operationId);if(!proof||!this.checked(row,proof))return held();if(r.command==='requestSourceConsent')return this.reservedConsent(a,r,row,proof);if(row.state!=='applied')return held('pending');if(!this.decisionFor(row))return held();const result={kind:'terminal',original:r,requestDigest:row.request_digest,status:'applied',binding:{family:proof.family,reservationDigest:proof.reservationDigest,preparedDigest:proof.preparedDigest!,terminalDigest:proof.terminalDigest!},receipt:boundedJSON(row.outcome_json!,healthPolicyLimits.responseBytes)};
   this.own(a,r.scope);const lastProof=this.journal.sourceSnapshot().policyOperations?.find(f=>f.principalId===a.principalId&&f.operationId===r.operationId);if(canonical(lastProof)!==canonical(proof))return held();const last=this.row(a.principalId,r.operationId);if(!this.schemaReady()||!this.decisionFor(row)||this.database.connection.isTransaction||canonical(last)!==canonical(row))return held();return result as PolicyTerminal;
  }catch{return held();}
 }
 /** Current server-owned descriptor only; contains no approval or capability. */
 describeConsent(a:HealthPolicyActor,enrollmentId:string):PolicyResult {try{if(!this.production||this.domain!=='calendar')return held('configuration');const row=this.database.connection.prepare('SELECT principal_id,endpoint_id,source_namespace,collector,revision FROM mobile_context_enrollments WHERE enrollment_id=? AND principal_id=? AND endpoint_id=?').get(enrollmentId,a.principalId,a.endpointId);if(!row||row.collector!=='eventKit'||typeof row.source_namespace!=='string')return held('scope');const scope:CalendarSourceConsentScope={kind:'sourceConsent',principalId:a.principalId,collector:'eventKit',sourceNamespace:row.source_namespace,category:'CalendarEvent',installationId:this.production.installationId(),environmentId:this.production.environmentId,destinationId:this.production.destinationId,purpose:'collection',recipient:null};this.own(a,scope);if(!this.consistent(a.principalId))return held();const result={kind:'descriptor' as const,principalId:a.principalId,endpointId:a.endpointId,enrollmentId,sourceNamespace:scope.sourceNamespace,sourceRevision:Number(row.revision),collector:'eventKit' as const,category:'CalendarEvent' as const,installationId:scope.installationId,environmentId:scope.environmentId,destinationId:scope.destinationId};this.own(a,scope);const last=this.database.connection.prepare('SELECT principal_id,endpoint_id,source_namespace,collector,revision FROM mobile_context_enrollments WHERE enrollment_id=? AND principal_id=? AND endpoint_id=?').get(enrollmentId,a.principalId,a.endpointId);if(!this.schemaReady()||!this.journal.sourceCurrent()||this.database.connection.isTransaction||canonical(last)!==canonical(row))return held();return result;}catch{return held('scope');}}
 private phoneSharingState(a:HealthPolicyActor,enrollmentId:string,assistantId:string){
  const repo=this.repository,production=this.production;
  a.assertCurrent(false);
  if(!repo||!production||this.domain!=='health'||!this.consistent(a.principalId))throw Error('health_unavailable');
  const e=repo.enrollment(a,enrollmentId),c=e.configuration;
  if(e.collector!=='healthKit'||e.endpointId!==a.endpointId||!e.sourceNamespace)throw Error('phone_source_unavailable');
  const scopes=c.categories.map(key=>({kind:'sourceConsent' as const,principalId:a.principalId,collector:'healthKit' as const,sourceNamespace:e.sourceNamespace!,category:key,installationId:production.installationId(),environmentId:production.environmentId,destinationId:production.destinationId,purpose:'answers' as const,recipient:assistantId}));
  const configured=c.uses.includes('answers')&&!c.usePaused&&c.assistantIds.includes(assistantId);
  return {repo,e,c,scopes,configured};
 }
 private approvePhoneAnswer(a:HealthPolicyActor,scope:HealthSourceConsentScope){
  if(this.consentValid(scope))return;
  const request={command:'requestSourceConsent' as const,operationId:randomUUID(),expectedRevision:this.head(scope)?.revision??0,scope,validity:{kind:'untilRevoked' as const},reviewDeadlineAt:new Date(this.now()+300000).toISOString()};
  const pending=this.requestConsent(a,request);
  if(pending.kind!=='reserved')throw Error('health_consent_unconfirmed');
  const approval={command:'approveSourceConsent' as const,operationId:randomUUID(),expectedRevision:request.expectedRevision,scope,request,confirmationDigest:pending.confirmationDigest,humanConfirmed:true as const};
  if(this.applyConsent(a,approval).kind!=='observed'||this.reconcile(a,approval).kind!=='terminal')throw Error('health_consent_unconfirmed');
 }
 async confirmPhoneAnswers(a:HealthPolicyActor,enrollmentId:string,assistantId:string,categories:readonly string[],expectedRevision:number){
  const {e,c,repo,configured,scopes}=this.phoneSharingState(a,enrollmentId,assistantId);
  const revisionCheck=(revision:number)=>{
   a.assertCurrent(false);
   if(!a.recipientAllowed?.(assistantId))throw Error('recipient_unavailable');
   const current=repo.enrollment(a,enrollmentId);
   if(current.revision!==revision||current.sourceNamespace!==e.sourceNamespace||current.endpointId!==a.endpointId)
    throw Error('health_scope_changed');
   if(current.state!=='active'||current.configuration.collectionPaused)throw Error('health_source_paused');
  };
  revisionCheck(expectedRevision);
  if(!scopes.length||categories.length!==scopes.length||new Set(categories).size!==categories.length||
     !scopes.every(scope=>categories.includes(scope.category)))throw Error('health_scope_changed');
  const otherRecipients=c.assistantIds.some(id=>id!==assistantId);
  const otherUses=c.uses.some(use=>use!=='answers');
  if(!configured && ((otherUses&&(c.usePaused||!c.assistantIds.includes(assistantId)))||
     (otherRecipients&&(c.usePaused||!c.uses.includes('answers')))))throw Error('other_use_requires_separate_scope');

  const reviewed=scopes.map(scope=>({scope,revision:this.head(scope)?.revision??0}));
  let revision=expectedRevision;
  // A pre-existing open gate with missing permissions must stay closed while approvals are written.
  if(configured && !scopes.every(scope=>this.consentValid(scope))){
   if(otherUses)throw Error('other_use_requires_separate_scope');
   const assistantIds=c.assistantIds.filter(id=>id!==assistantId);
   revision=repo.configure(a,enrollmentId,revision,e.state,{...c,assistantIds,usePaused:!assistantIds.length}).revision;
  }
  for(const entry of reviewed){
   revisionCheck(revision);
   if((this.head(entry.scope)?.revision??0)!==entry.revision)throw Error('health_scope_changed');
   if(!this.consentValid(entry.scope)){
    this.approvePhoneAnswer(a,entry.scope);
    entry.revision=this.head(entry.scope)!.revision;
    // Let other requests run, including sign-out and revocation. The socket is no longer needed.
    await new Promise<void>(resolve=>setImmediate(resolve));
   }
  }
  revisionCheck(revision);
  if(!reviewed.every(({scope,revision:head})=>this.head(scope)?.revision===head&&this.consentValid(scope)))
   throw Error('health_scope_changed');
  this.phoneAnswerSharing(a,enrollmentId,assistantId,'enable');
  if(!this.phoneAnswerSharing(a,enrollmentId,assistantId,'status').enabled)throw Error('health_consent_unconfirmed');
  return {enabled:true};
 }
 phoneAnswerSharing(a:HealthPolicyActor,enrollmentId:string,assistantId:string,operation:'status'|'allowCategory'|'enable'|'disable',category?:HealthSourceConsentScope['category']){
  const {repo,e,c,scopes,configured}=this.phoneSharingState(a,enrollmentId,assistantId);
  const managed=this.preferences.available()?this.preferences.current(a.principalId,a.endpointId,assistantId):undefined;
  if(managed&&managed.enrollment_id===enrollmentId){
   if(operation==='status')return {enabled:this.preferences.answer(e,assistantId)===true,supportsConfirmedEnable:true};
   if(operation==='disable'||operation==='enable'){
    if(operation==='enable'&&!scopes.every(scope=>this.consentValid(scope)))throw Error('health_consent_unconfirmed');
    const enabled=operation==='enable';
    if(!!managed.enabled!==enabled)this.preference(a,assistantId,{enabled,requestId:randomUUID(),revision:managed.revision+1});
    if(!enabled||this.preferences.answer(e,assistantId))return {enabled};
    throw Error('health_scope_changed');
   }
  }
  if(operation==='disable'){
   // Close the read gate before revoking individual category decisions. An
   // interrupted stop can be repeated against the same enrollment.
   if(c.assistantIds.includes(assistantId)&&c.uses.every(use=>use==='answers')){
    const assistantIds=c.assistantIds.filter(id=>id!==assistantId);
    repo.configure(a,enrollmentId,e.revision,e.state,{...c,assistantIds,usePaused:!assistantIds.length});
   }else if(scopes.some(scope=>this.consentValid(scope))){
    // Invalidate older confirmations without changing any unrelated use or recipient.
    repo.configure(a,enrollmentId,e.revision,e.state,c);
   }
   for(const scope of scopes){
    if(!this.consentValid(scope))continue;
    const command={operationId:randomUUID(),expectedRevision:this.head(scope)!.revision,scope,command:'revokeSourceConsent' as const};
    if(this.applyConsent(a,command).kind!=='observed'||this.reconcile(a,command).kind!=='terminal')throw Error('health_revoke_unconfirmed');
   }
   return {enabled:false};
  }
  if(a.recipientAllowed?.(assistantId)!==true)throw Error('recipient_unavailable');
  const ready=scopes.length>0&&scopes.every(scope=>this.consentValid(scope));
  if(operation==='status')return {enabled:configured&&ready,supportsConfirmedEnable:true};
  if(e.state!=='active'||c.collectionPaused||!scopes.length)throw Error('health_source_paused');
  if(operation==='allowCategory'){
   const scope=scopes.find(item=>item.category===category);
   if(!scope)throw Error('category_unavailable');
   this.approvePhoneAnswer(a,scope);
   return {approved:true};
  }
  if(!ready)throw Error('health_consent_unconfirmed');
  if(!configured){
   if(c.uses.some(use=>use!=='answers')&&(c.usePaused||!c.assistantIds.includes(assistantId)))throw Error('other_use_requires_separate_scope');
   repo.configure(a,enrollmentId,e.revision,e.state,{...c,uses:[...new Set([...c.uses,'answers' as const])],assistantIds:[...new Set([...c.assistantIds,assistantId])],usePaused:false});
  }
  return {enabled:true};
 }
 preparePhoneStorage(a:HealthPolicyActor,enrollmentId:string,category:HealthSourceConsentScope['category']) {
  const descriptor=this.describeHealthConsent(a,enrollmentId,category);
  if(descriptor.kind!=='descriptor'||descriptor.collector!=='healthKit')return false;
  const scope={kind:'sourceConsent' as const,principalId:a.principalId,collector:'healthKit' as const,sourceNamespace:descriptor.sourceNamespace,category,installationId:descriptor.installationId,environmentId:descriptor.environmentId,destinationId:descriptor.destinationId,recipient:null};
  if(!this.consentValid({...scope,purpose:'collection'})||!this.consentValid({...scope,purpose:'transmission'}))return false;
  const decide=(request:PolicyOriginal)=>{
   const preview=this.preview(a,request);
   return preview.kind==='ready'&&preview.affected===0&&this.apply(a,request,preview.digest).kind==='observed'&&this.reconcile(a,request).kind==='terminal';
  };
  const mappingScope={kind:'classification' as const,category};
  let mapping=this.head(mappingScope);
  if(!mapping){
   if(!decide({operationId:randomUUID(),command:'approveMapping',expectedRevision:0,scope:mappingScope,classification:'sensitive'}))return false;
   mapping=this.head(mappingScope);
  }
  if(!mapping||!JSON.parse(mapping.value_json).classification)return false;
  const retentionScope={kind:'rawRetention' as const,principalId:a.principalId,collector:'healthKit' as const,sourceNamespace:descriptor.sourceNamespace,category};
  const retention=this.head(retentionScope);
  if(retention)return ['finite','indefinite'].includes(JSON.parse(retention.value_json).mode);
  return decide({operationId:randomUUID(),command:'setRawRetention',scope:retentionScope,expectedRevision:0,mappingRevision:mapping.revision,choice:{mode:'finite',durationDays:30,anchor:'firstAuthoritativeImport'}});
 }
 describeHealthConsent(a:HealthPolicyActor,enrollmentId:string,category:HealthSourceConsentScope['category']):PolicyResult {try{if(!this.production||this.domain!=='health')return held('configuration');const row=this.database.connection.prepare('SELECT principal_id,endpoint_id,source_namespace,collector,revision,configuration_json FROM mobile_context_enrollments WHERE enrollment_id=? AND principal_id=? AND endpoint_id=?').get(enrollmentId,a.principalId,a.endpointId);if(!row||!['healthKit','healthConnect'].includes(String(row.collector))||!JSON.parse(String(row.configuration_json)).categories.includes(category)||typeof row.source_namespace!=='string')return held('scope');const scope:HealthSourceConsentScope={kind:'sourceConsent',principalId:a.principalId,collector:row.collector as 'healthKit'|'healthConnect',sourceNamespace:row.source_namespace,category,installationId:this.production.installationId(),environmentId:this.production.environmentId,destinationId:this.production.destinationId,purpose:'collection',recipient:null};this.own(a,scope);if(!this.consistent(a.principalId))return held();const result={kind:'descriptor' as const,principalId:a.principalId,endpointId:a.endpointId,enrollmentId,sourceNamespace:scope.sourceNamespace,sourceRevision:Number(row.revision),collector:row.collector as 'healthKit'|'healthConnect',category,installationId:scope.installationId,environmentId:scope.environmentId,destinationId:scope.destinationId};this.own(a,scope);const last=this.database.connection.prepare('SELECT principal_id,endpoint_id,source_namespace,collector,revision,configuration_json FROM mobile_context_enrollments WHERE enrollment_id=? AND principal_id=? AND endpoint_id=?').get(enrollmentId,a.principalId,a.endpointId);if(!this.schemaReady()||!this.journal.sourceCurrent()||this.database.connection.isTransaction||canonical(last)!==canonical(row))return held();return result;}catch{return held('scope');}}
 /** Recorded choice is explicit. This is NOT effective collection/use permission. */
 inspectConsent(a:HealthPolicyActor,scope:SourceConsentScope):PolicyResult {try{this.own(a,scope);if(!this.consistent(a.principalId))return held();const source=this.sourceDigest(scope),before=canonical(this.journal.sourceSnapshot()),h=this.head(scope);let result:unknown;if(!h)result={kind:'status',scope,revision:0,consentState:'absent',decision:{kind:'none'}};else{const v=boundedJSON(h.value_json,4096);if(!v.revoked&&v.validity?.kind==='expiresAt'&&!Number.isFinite(Date.parse(v.validity.expiresAt)))throw Error('consent_time_unavailable');result=v.revoked?{kind:'status',scope,revision:h.revision,consentState:'revoked',decision:{kind:'revoked',operationId:h.operation_id,decidedAt:h.decided_at}}:{kind:'status',scope,revision:h.revision,consentState:v.validity.kind==='expiresAt'&&Date.parse(v.validity.expiresAt)<=this.now()?'expired':'valid',decision:{kind:'approved',validity:v.validity,requestDigest:v.requestDigest,operationId:h.operation_id,decidedAt:h.decided_at}};}this.own(a,scope);const last=this.database.connection.prepare('SELECT * FROM mobile_context_policy_decisions WHERE scope_digest=? ORDER BY revision DESC LIMIT 1').get(digest(scope))??null;if(this.database.connection.isTransaction||!this.schemaReady()||!this.journal.sourceCurrent()||canonical(this.journal.sourceSnapshot())!==before||canonical(last)!==canonical(h)||this.sourceDigest(scope)!==source)return held();return result as PolicyResult;}catch{return held('scope');}}
 /** Durable inert review request; never an approval or a replay instruction. */
 requestConsent(a:HealthPolicyActor,r:SourceConsentRequest):PolicyResult {
  try{this.own(a,r.scope);if(r.scope.purpose==='answers'&&a.recipientAllowed?.(r.scope.recipient)!==true)return held('scope');if(this.row(a.principalId,r.operationId))return this.reconcile(a,r);if(!this.consistent(a.principalId)||(this.head(r.scope)?.revision??0)!==r.expectedRevision)return held('conflict');const deadline=Date.parse(r.reviewDeadlineAt);if(!Number.isFinite(deadline)||deadline<=this.now()||deadline>this.now()+900000||r.validity.kind==='expiresAt'&&(!Number.isFinite(Date.parse(r.validity.expiresAt))||Date.parse(r.validity.expiresAt)<=this.now()))return held('configuration');
   const sourceDigest=this.sourceDigest(r.scope),actor={principalId:a.principalId,endpointId:a.endpointId,reviewContext:a.identity,consentSourceDigest:sourceDigest},row:OperationRow={principal_id:a.principalId,operation_id:r.operationId,scope_digest:digest(r.scope),kind:r.command,request_digest:digest(r),request_json:canonical(r),original_endpoint_id:a.endpointId,actor_json:canonical(actor),received_at:new Date(this.now()).toISOString(),state:'pending',attempt_started:0,prepared_json:null,outcome_json:null};
   this.database.durableTransaction(()=>{this.own(a,r.scope);if(!this.schemaReady()||this.sourceDigest(r.scope)!==sourceDigest||(this.head(r.scope)?.revision??0)!==r.expectedRevision)throw Error('consent_request_changed');const f=this.fence(row);if(this.journal.sourcePolicy(f,'reserved',f.reservationDigest,true)!=='created')throw Error('consent_reservation_unavailable');this.database.connection.prepare('INSERT INTO mobile_context_policy_operations VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)').run(row.principal_id,row.operation_id,row.scope_digest,row.kind,row.request_digest,row.request_json,row.original_endpoint_id,row.actor_json,row.received_at,row.state,row.attempt_started,null,null);});return this.reconcile(a,r);
  }catch{return held();}
 }
 private reservedConsent(a:HealthPolicyActor,r:SourceConsentRequest,row:OperationRow,proof:SourcePolicyFence):SourceConsentReserved {
  if(row.state!=='pending'||row.attempt_started!==0||!this.checked(row,proof)||!this.decisionFor(row))throw Error('consent_request_not_inert');const actor=boundedJSON(row.actor_json,4096),sourceDigest=actor.consentSourceDigest,reviewContextDigest=digest(actor.reviewContext),reservationDigest=proof.reservationDigest,requestDigest=digest(r);if(typeof sourceDigest!=='string'||!/^[a-f0-9]{64}$/.test(sourceDigest))throw Error('consent_request_source');
  const confirmationDigest=digest({requestDigest,sourceDigest,reviewContextDigest,reservationDigest}),approvalAvailable=row.original_endpoint_id===a.endpointId&&canonical(actor.reviewContext)===canonical(a.identity)&&sourceDigest===this.sourceDigest(r.scope)&&Date.parse(r.reviewDeadlineAt)>this.now()&&(r.validity.kind==='untilRevoked'||Date.parse(r.validity.expiresAt)>this.now())&&(this.head(r.scope)?.revision??0)===r.expectedRevision;
  this.own(a,r.scope);const last=this.row(a.principalId,r.operationId),lastProof=this.journal.sourceSnapshot().policyOperations?.find(f=>f.principalId===a.principalId&&f.operationId===r.operationId);if(this.database.connection.isTransaction||canonical(last)!==canonical(row)||canonical(lastProof)!==canonical(proof)||!this.journal.sourceCurrent())throw Error('consent_request_publication_changed');return {kind:'reserved',original:r,requestDigest,sourceDigest,reviewContextDigest,reservationDigest,confirmationDigest,approvalAvailable} as SourceConsentReserved;
 }
 private confirmConsent(a:HealthPolicyActor,r:SourceConsentApproval):void {
  const request=r.request,row=this.row(a.principalId,request.operationId),proof=this.journal.sourceSnapshot().policyOperations?.find(f=>f.principalId===a.principalId&&f.operationId===request.operationId);if(!row||!proof||row.request_json!==canonical(request)||r.humanConfirmed!==true||r.expectedRevision!==request.expectedRevision||canonical(r.scope)!==canonical(request.scope)||r.operationId===request.operationId)throw Error('consent_confirmation_required');
  // This validation also runs inside the original transaction. Readback cannot
  // settle the approval; only its own exact original can reconcile it.
  if(row.state!=='pending'||row.attempt_started!==0||!this.checked(row,proof)||!this.decisionFor(row))throw Error('consent_request_unavailable');const actor=boundedJSON(row.actor_json,4096);const expected=digest({requestDigest:digest(request),sourceDigest:actor.consentSourceDigest,reviewContextDigest:digest(actor.reviewContext),reservationDigest:proof.reservationDigest});if(r.confirmationDigest!==expected||row.original_endpoint_id!==a.endpointId||canonical(actor.reviewContext)!==canonical(a.identity)||actor.consentSourceDigest!==this.sourceDigest(request.scope)||!Number.isFinite(Date.parse(request.reviewDeadlineAt))||Date.parse(request.reviewDeadlineAt)<=this.now()||request.validity.kind==='expiresAt'&&(!Number.isFinite(Date.parse(request.validity.expiresAt))||Date.parse(request.validity.expiresAt)<=this.now()))throw Error('consent_review_changed');
 }
 applyConsent(a:HealthPolicyActor,r:Exclude<SourceConsentOriginal,SourceConsentRequest>):PolicyResult {try{this.own(a,r.scope);if(this.row(a.principalId,r.operationId))return this.reconcile(a,r);const p=this.previewData(a,r);return this.apply(a,r,p.digest);}catch{return held();}}
 private consentScopes(a:CalendarAccess,e:CalendarEnrollment):CalendarSourceConsentScope[]{if(!this.production||!e.sourceNamespace)return [];const common={kind:'sourceConsent' as const,principalId:a.principalId,collector:'eventKit' as const,sourceNamespace:e.sourceNamespace,category:'CalendarEvent' as const,installationId:this.production.installationId(),environmentId:this.production.environmentId,destinationId:this.production.destinationId};return [{...common,purpose:'collection',recipient:null},{...common,purpose:'transmission',recipient:null},...e.configuration.assistantIds.map(recipient=>({...common,purpose:'answers' as const,recipient}))];}
 private consentValid(scope:SourceConsentScope):boolean {try{const h=this.head(scope);if(!h)return false;const v=boundedJSON(h.value_json,4096);return !v.revoked&&!!v.requestDigest&&(v.validity?.kind==='untilRevoked'||v.validity?.kind==='expiresAt'&&Date.parse(v.validity.expiresAt)>this.now());}catch{return false;}}
 private consentEvidence(a:PolicyAccess,e:PolicyEnrollment){if(!this.production)return {};const scopes=e.collector==='eventKit'?this.consentScopes(a as CalendarAccess,e as CalendarEnrollment):this.healthConsentScopes(a as MobileAccess,e as MobileEnrollment);if(scopes.length<2)throw Error('consent_scope_unavailable');const heads=this.headsFor(scopes);return {consents:scopes.map((scope,i)=>{const h=heads[i];return {scope,revision:h?.revision??0,digest:h?.value_digest??digest(null)};})};}
 productionCalendarGovernance(){if(!this.production||this.domain!=='calendar')throw Error('calendar_production_unavailable');const owner=this,allowed=(a:CalendarAccess,e:CalendarEnrollment,use:Parameters<CalendarGovernance['allowed']>[2],assistant?:string)=>{try{if(!a.current()||e.principalId!==a.principalId||use==='collect'&&e.endpointId!==a.endpointId)return false;const scopes=owner.consentScopes(a,e);if(scopes.length<2)return false;return use==='collect'&&scopes.slice(0,2).every(s=>owner.consentValid(s))||use==='answers'&&!!assistant&&scopes.some(s=>s.purpose==='answers'&&s.recipient===assistant&&owner.consentValid(s))&&(owner.production as CalendarProductionAuthority).answersAllowed(a,e,assistant);}catch{return false;}};return {...this.calendarGovernance({allowed,invalidate:(this.production as CalendarProductionAuthority).invalidate,recordCurrent:(a,e,_key,_ref,use,assistant)=>allowed(a,e,use,assistant)}),captureConsentReadFence:(a:CalendarAccess)=>{try{if(!a.current()||!owner.consistent(a.principalId))return null;const rows=owner.database.connection.prepare("SELECT scope_json,value_json FROM mobile_context_policy_decisions d WHERE kind='sourceConsent' AND json_extract(scope_json,'$.collector')='eventKit' AND operation_principal_id=? AND revision=(SELECT max(revision) FROM mobile_context_policy_decisions h WHERE h.scope_digest=d.scope_digest) LIMIT 10001").all(a.principalId);if(rows.length>10000)return null;const now=owner.now(),deadlines:number[]=[];for(const row of rows){const scope=calendarSourceConsentScope(boundedJSON(String(row.scope_json),4096)),value=boundedJSON(String(row.value_json),4096);if(!scope||scope.principalId!==a.principalId)throw Error('consent_read_scope');if(scope.purpose==='answers'&&!value.revoked&&value.validity?.kind==='expiresAt'){const at=Date.parse(value.validity.expiresAt);if(!Number.isFinite(at))throw Error('consent_read_expiry');if(at>now)deadlines.push(at);}}const deadline=deadlines.length?Math.min(...deadlines):null;return Object.freeze({current:()=>deadline===null||owner.now()<deadline});}catch{return null;}}};}
 private healthConsentScopes(a:MobileAccess,e:MobileEnrollment):HealthSourceConsentScope[]{
  if(!this.production||!e.sourceNamespace)return [];const p=this.production;
  return e.configuration.categories.flatMap(category=>{const common={kind:'sourceConsent' as const,principalId:a.principalId,collector:e.collector,sourceNamespace:e.sourceNamespace!,category,installationId:p.installationId(),environmentId:p.environmentId,destinationId:p.destinationId};return [{...common,purpose:'collection' as const,recipient:null},{...common,purpose:'transmission' as const,recipient:null},...e.configuration.assistantIds.map(recipient=>({...common,purpose:'answers' as const,recipient}))];});
 }
 /** Same owner and history, independent Human consent and original host rights.
  * Pure samples after callbacks reject SQL/journal mutation and expired captures. */
 productionHealthGovernance(){
  if(!this.production||this.domain!=='health')throw Error('health_production_unavailable');const owner=this,p=this.production as HealthProductionAuthority;
  const originalCurrent=this.journal.sourceCurrent.bind(this.journal),originalSnapshot=this.journal.sourceSnapshot.bind(this.journal);
  const stamp=()=>canonical([this.database.connection.prepare('PRAGMA data_version').get(),this.database.connection.prepare('SELECT total_changes() n').get(),originalSnapshot()]);
  const guarded=(operation:()=>boolean)=>{try{if(!originalCurrent())return false;if(this.answerHeads)return operation()&&originalCurrent();const before=stamp(),result=operation();return result&&originalCurrent()&&stamp()===before;}catch{return false;}};
  const allowed=(a:MobileAccess,e:MobileEnrollment,use:Parameters<MobileGovernance['allowed']>[2],assistant?:string)=>guarded(()=>{
   if(!a.current()||a.principalId!==e.principalId||use==='collect'&&a.endpointId!==e.endpointId)return false;const scopes=owner.healthConsentScopes(a,e);if(scopes.length<2)return false;
   const managed=use==='answers'&&assistant?owner.preferences.answer(e,assistant):undefined;
   if(managed!==undefined)return managed&&p.answersAllowed(a,e,assistant!);
   if(use==='collect'&&owner.preferences.collection(e)===false)return false;
   return use==='collect'?scopes.filter(s=>s.purpose!=='answers').every(s=>owner.consentValid(s)):use==='answers'&&!!assistant&&e.configuration.categories.every(category=>scopes.some(s=>s.category===category&&s.purpose==='answers'&&s.recipient===assistant&&owner.consentValid(s)))&&p.answersAllowed(a,e,assistant);
  });
  const base=owner.governance({allowed,invalidate:p.invalidate,retention:()=>null,recordCurrent:(a,e,_key,_ref,use,assistant)=>allowed(a,e,use,assistant),capturePolicy:()=>null});
  return {...base,phoneAnswerSetting:(e:MobileEnrollment,id:string)=>owner.preferences.answer(e,id),capturePolicy(a:MobileAccess,e:MobileEnrollment){
   const stamp=owner.preferences.stamp(e),captured=base.capturePolicy(a,e);if(!captured)return null;
   const deadlines=owner.healthConsentScopes(a,e).flatMap(scope=>{const h=owner.head(scope);if(!h)return [];const v=boundedJSON(h.value_json,4096),at=v.validity?.kind==='expiresAt'?Date.parse(v.validity.expiresAt):NaN;return !v.revoked&&Number.isFinite(at)&&at>owner.now()?[at]:[];});
   const deadline=deadlines.length?Math.min(...deadlines):null;let retired=false;
   return {binding:captured.binding,current:(pin:MobilePolicyBinding)=>{if(retired||owner.preferences.stamp(e)!==stamp)return false;const valid=guarded(()=>{const result=captured.current(pin);if(deadline!==null&&owner.now()>=deadline)retired=true;return result&&!retired;});if(!valid)retired=true;return valid;}};
  },allowed:(a:MobileAccess,e:MobileEnrollment,use:Parameters<MobileGovernance['allowed']>[2],assistant?:string)=>guarded(()=>base.allowed(a,e,use,assistant)),recordCurrent:(a:MobileAccess,e:MobileEnrollment,key:string,ref:string,use:Parameters<MobileGovernance['recordCurrent']>[4],assistant:string)=>guarded(()=>base.recordCurrent(a,e,key,ref,use,assistant))};
 }
 private binding(a:MobileAccess,e:MobileEnrollment):MobilePolicyBinding|null;
 private binding(a:CalendarAccess,e:CalendarEnrollment):CalendarPolicyBinding|null;
 private binding(a:PolicyAccess,e:PolicyEnrollment):PolicyBinding|null {
  if(!this.answerBindings)return this.deriveBinding(a,e);
  if(!a.current()||a.principalId!==e.principalId)return null;
  const key=canonical([a.principalId,a.endpointId,e]);
  const prior=this.answerBindings.get(key);
  if(prior)return prior;
  const binding=this.deriveBinding(a,e);
  if(binding)this.answerBindings.set(key,binding);
  return binding;
 }
 private deriveBinding(a:PolicyAccess,e:PolicyEnrollment):PolicyBinding|null {try{if((this.domain==='calendar'?e.collector!=='eventKit':!['healthKit','healthConnect'].includes(e.collector))||!a.current()||!e.sourceNamespace||e.principalId!==a.principalId||!e.configuration.categories.length||!this.consistent(a.principalId))return null;const source=this.database.connection.prepare('SELECT principal_id,collector,source_namespace,revision,state,configuration_json FROM mobile_context_enrollments WHERE enrollment_id=?').get(e.enrollmentId);if(!source||source.principal_id!==e.principalId||source.collector!==e.collector||source.source_namespace!==e.sourceNamespace||source.revision!==e.revision||source.state!==e.state||canonical(JSON.parse(String(source.configuration_json)))!==canonical(e.configuration))return null;const categories=e.configuration.categories.map(category=>{const ms=policyScope({kind:'classification',category}),rs=policyScope({kind:'rawRetention',principalId:a.principalId,collector:e.collector,sourceNamespace:e.sourceNamespace!,category});if(!ms||!rs)throw Error('policy_category_unavailable');return {category,ms,rs};});const history=this.headsFor(categories.flatMap(({ms,rs})=>[ms,rs]));const decisions=categories.map(({category},i)=>{const mapping=history[i*2],retention=history[i*2+1];if(!mapping||!retention||'revoked'in JSON.parse(mapping.value_json))throw Error('policy_binding_unavailable');const retentionOperation=this.row(retention.operation_principal_id,retention.operation_id),retentionOriginal=retentionOperation&&this.original(retentionOperation);if(!retentionOriginal||retentionOriginal.command!=='setRawRetention'||retentionOriginal.mappingRevision!==mapping.revision)throw Error('policy_mapping_review_changed');return {category,mapping:{revision:mapping.revision,digest:mapping.value_digest},retention:{revision:retention.revision,digest:retention.value_digest}};});const scope={principalId:a.principalId,collector:e.collector,sourceNamespace:e.sourceNamespace},revision=Math.max(...decisions.flatMap(x=>[x.mapping.revision,x.retention.revision])),data={scope,decisions,sourceRevision:e.revision,configuration:e.configuration,...this.consentEvidence(a,e)};return {schemaVersion:'1.0.0',scope,revision,digest:digest(data),policyRef:policyPrefix(e.collector)+'-policy:'+digest(data),classificationRuleRef:policyPrefix(e.collector)+'-mapping:'+digest(decisions.map(x=>[x.category,x.mapping])),retentionPolicyRef:policyPrefix(e.collector)+'-retention:'+digest(decisions.map(x=>[x.category,x.retention]))} as PolicyBinding;}catch{return null;}}
 governance(base:Pick<MobileGovernance,'allowed'|'retention'|'recordCurrent'|'invalidate'>&Required<Pick<MobileGovernance,'capturePolicy'>>){
  const owner=this;return {...base,
   capturePolicy(a:MobileAccess,e:MobileEnrollment){const binding=owner.binding(a,e);return binding?{binding,current:(pin:MobilePolicyBinding)=>{const now=owner.binding(a,e);return !!now&&canonical(pin)===canonical(binding)&&canonical(now)===canonical(binding);}}:null;},
   allowed(a:MobileAccess,e:MobileEnrollment,use:Parameters<MobileGovernance['allowed']>[2],assistant?:string){const binding=owner.binding(a,e);return (use==='collect'||use==='answers')&&!!binding&&(!a.sourcePolicy||canonical(a.sourcePolicy)===canonical(binding))&&base.allowed(a,e,use,assistant)===true&&canonical(owner.binding(a,e))===canonical(binding);},
   retention(a:MobileAccess,e:MobileEnrollment,c:MobileChange,context?:{sourceKey:string;suppressionKey:string;receivedAt:string;existing:boolean}){try{if(c.operation!=='upsert'||!context||!e.sourceNamespace)return null;const previous=owner.database.connection.prepare('SELECT expires_at FROM mobile_context_records WHERE principal_id=? AND source_key=?').get(a.principalId,context.sourceKey) as {expires_at:string|null}|undefined;if(context.existing&&(!previous||previous.expires_at!==null&&(!Number.isFinite(Date.parse(previous.expires_at))||Date.parse(previous.expires_at)<=owner.now())))return null;const binding=owner.binding(a,e);if(!binding||!a.sourcePolicy||canonical(binding)!==canonical(a.sourcePolicy))return null;const key=owner.firstImport(a.principalId,context.sourceKey);if(context.existing&&!key)return null;if(key&&(key.suppression!==context.suppressionKey||key.scope!==digest(binding.scope)))return null;const category=c.recordType==='SleepSegment'?'SleepSegment':c.record.measure,decision=owner.head({kind:'rawRetention',principalId:a.principalId,collector:e.collector,sourceNamespace:e.sourceNamespace,category});if(!decision)return null;return {policyRef:binding.retentionPolicyRef,expiresAt:owner.expiry(JSON.parse(decision.value_json),c.record,key?.at??context.receivedAt)};}catch{return null;}},
   acceptedRecord(a:MobileAccess,e:MobileEnrollment,context:{sourceKey:string;suppressionKey:string;receivedAt:string;existing:boolean}){const b=a.sourcePolicy;if(!b||!owner.database.connection.isTransaction||!owner.binding(a,e)||canonical(owner.binding(a,e))!==canonical(b))throw Error('policy_accepted_binding_unavailable');const first=owner.firstImport(a.principalId,context.sourceKey);if(context.existing&&!first)throw Error('policy_legacy_import_unavailable');if(first&&(first.suppression!==context.suppressionKey||first.scope!==digest(b.scope)))throw Error('policy_import_identity');const decisions=e.configuration.categories.map(category=>{const mapping=owner.head({kind:'classification',category})!,retention=owner.head({kind:'rawRetention',principalId:a.principalId,collector:e.collector,sourceNamespace:e.sourceNamespace!,category})!;return {category,mapping:{revision:mapping.revision,digest:mapping.value_digest},retention:{revision:retention.revision,digest:retention.value_digest}};});const evidence={binding:b,data:{scope:b.scope,decisions,sourceRevision:e.revision,configuration:e.configuration,...owner.consentEvidence(a,e)}};owner.evidenceBinding(evidence);const pin={principalId:a.principalId,sourceKey:context.sourceKey,firstImportDigest:owner.importDigest(a.principalId,context.sourceKey,context.suppressionKey,b.scope,first?.at??context.receivedAt)};const admitted=owner.journal.sourceImport(pin,!first&&!context.existing);if(first?admitted!=='matching':admitted!=='created')throw Error('policy_import_pin_unavailable');owner.database.connection.prepare('INSERT OR IGNORE INTO mobile_context_policy_records VALUES(?,?,?,?,?,?,?)').run(a.principalId,context.sourceKey,context.suppressionKey,first?.at??context.receivedAt,canonical(evidence),digest(evidence),digest(b.scope));const verified=owner.firstImport(a.principalId,context.sourceKey);if(!verified)throw Error('policy_import_not_committed');},
   recordCurrent(a:MobileAccess,e:MobileEnrollment,key:string,reference:string,use:Parameters<MobileGovernance['recordCurrent']>[4],assistant:string){try{const current=owner.binding(a,e),first=owner.firstImport(a.principalId,key);if(!current||!first||use!=='answers'||!base.allowed(a,e,use,assistant)||!base.recordCurrent?.(a,e,key,reference,use,assistant))return false;const rows=owner.database.connection.prepare('SELECT binding_json FROM mobile_context_policy_records WHERE principal_id=? AND source_key=? LIMIT 10001').all(a.principalId,key) as {binding_json:string}[];const historical=rows.map(x=>owner.historicalBinding(x.binding_json)).find(b=>mobilePolicyReference(b)===reference);return !!historical&&historical.scope.principalId===a.principalId&&historical.scope.sourceNamespace===e.sourceNamespace&&!!owner.binding(a,e)&&canonical(owner.binding(a,e))===canonical(current);}catch{return false;}}
  };
 } calendarGovernance(base:Pick<CalendarGovernance,'allowed'|'recordCurrent'|'invalidate'>){
  const owner=this;return {...base,
   captureSyncScope(a:CalendarAccess,e:CalendarEnrollment,settings:Parameters<NonNullable<CalendarGovernance['captureSyncScope']>>[2],run:Parameters<NonNullable<CalendarGovernance['captureSyncScope']>>[3],selection?:CalendarSelectionIdentity){try{
    const p=owner.binding(a,e);if(!p||!selection||!e.sourceNamespace||e.collector!=='eventKit'||e.configuration.categories.join()!=='CalendarEvent'||!calendarSyncRunMatchesSettings(settings,run)||![run.anchorAt,run.startAt,run.endAt].every(at=>uniqueInstant(at,run.timeZone)))return null;
    if(selection.principalId!==a.principalId||selection.endpointId!==a.endpointId||selection.enrollmentId!==e.enrollmentId||selection.sourceNamespace!==e.sourceNamespace||selection.configurationRevision!==e.revision||run.configurationRevision!==e.revision||calendarSelectionDigest(selection)!==run.selectionDigest)return null;
    const selected=structuredClone(selection),stamp=canonical(p),binding=Object.freeze({principalId:a.principalId,endpointId:a.endpointId,enrollmentId:e.enrollmentId,sourceNamespace:e.sourceNamespace,configurationRevision:e.revision,run:Object.freeze(structuredClone(run))});
    const current=()=>{try{return a.current()&&canonical(owner.binding(a,e))===stamp&&base.allowed(a,e,'collect')===true&&canonical(owner.binding(a,e))===stamp;}catch{return false;}};
    return current()?Object.freeze({binding,current,recordAllowed:(item:CalendarDeliveryItem)=>{try{
     if(!current())return false;const c=item.change,src=c.source;if(c.enrollmentId!==e.enrollmentId||c.expectedPolicyRevision!==e.revision||c.recordType!=='CalendarEvent'||src.collector!=='eventKit'||src.namespace!==e.sourceNamespace||src.containerKind!=='calendar'||src.upstreamIdentityScope!=='providerLocal'||!selected.calendars.some(row=>row.containerId===src.containerId&&row.accountId===src.accountId))return false;
     let record:CalendarEvent;if(c.operation==='upsert')record=c.record;else{const key=digest([a.principalId,'calendar-source-record/1',src.namespace,src.collector,src.containerKind,src.containerId,src.accountId,src.upstreamIdentityScope,src.upstreamId,calendarDeliveryLocatorIdentity(item.locator)]),row=owner.database.connection.prepare('SELECT record_type,record_json FROM mobile_context_records WHERE principal_id=? AND source_key=?').get(a.principalId,key);if(!row||row.record_type!=='CalendarEvent'||!owner.firstImport(a.principalId,key))return false;record=boundedJSON(String(row.record_json),262144);}
     const interval=calendarInterval(record);return !!interval&&interval.start<Date.parse(run.endAt)&&interval.end>Date.parse(run.startAt)&&current();
    }catch{return false;}}}):null;
   }catch{return null;}},

   capturePolicy(a:CalendarAccess,e:CalendarEnrollment){const binding=owner.binding(a,e);return binding?{binding,current:(pin:CalendarPolicyBinding)=>{const now=owner.binding(a,e);return !!now&&canonical(pin)===canonical(binding)&&canonical(now)===canonical(binding);}}:null;},
   allowed(a:CalendarAccess,e:CalendarEnrollment,use:Parameters<CalendarGovernance['allowed']>[2],assistant?:string){const binding=owner.binding(a,e);return (use==='collect'||use==='answers')&&!!binding&&(!a.sourcePolicy||canonical(a.sourcePolicy)===canonical(binding))&&base.allowed(a,e,use,assistant)===true&&canonical(owner.binding(a,e))===canonical(binding);},
   retention(a:CalendarAccess,e:CalendarEnrollment,c:CalendarChange,context?:{sourceKey:string;suppressionKey:string;receivedAt:string;existing:boolean}){try{if(c.operation!=='upsert'||!context||!e.sourceNamespace)return null;const previous=owner.database.connection.prepare('SELECT expires_at FROM mobile_context_records WHERE principal_id=? AND source_key=?').get(a.principalId,context.sourceKey) as {expires_at:string|null}|undefined;if(context.existing&&(!previous||previous.expires_at!==null&&(!Number.isFinite(Date.parse(previous.expires_at))||Date.parse(previous.expires_at)<=owner.now())))return null;const binding=owner.binding(a,e);if(!binding||!a.sourcePolicy||canonical(binding)!==canonical(a.sourcePolicy))return null;const key=owner.firstImport(a.principalId,context.sourceKey);if(context.existing&&!key)return null;if(key&&(key.suppression!==context.suppressionKey||key.scope!==digest(binding.scope)))return null;const category='CalendarEvent' as const,decision=owner.head({kind:'rawRetention',principalId:a.principalId,collector:'eventKit',sourceNamespace:e.sourceNamespace,category});if(!decision)return null;return {policyRef:binding.retentionPolicyRef,expiresAt:owner.expiry(JSON.parse(decision.value_json),c.record,key?.at??context.receivedAt)};}catch{return null;}},
   acceptedRecord(a:CalendarAccess,e:CalendarEnrollment,context:{sourceKey:string;suppressionKey:string;receivedAt:string;existing:boolean}){const b=a.sourcePolicy;if(!b||!owner.database.connection.isTransaction||!owner.binding(a,e)||canonical(owner.binding(a,e))!==canonical(b))throw Error('policy_accepted_binding_unavailable');const first=owner.firstImport(a.principalId,context.sourceKey);if(context.existing&&!first)throw Error('policy_legacy_import_unavailable');if(first&&(first.suppression!==context.suppressionKey||first.scope!==digest(b.scope)))throw Error('policy_import_identity');const decisions=e.configuration.categories.map(category=>{const ms=calendarPolicyScope({kind:'classification',category}),rs=calendarPolicyScope({kind:'rawRetention',principalId:a.principalId,collector:e.collector,sourceNamespace:e.sourceNamespace!,category});if(!ms||!rs)throw Error('calendar_policy_scope');const mapping=owner.head(ms)!,retention=owner.head(rs)!;return {category,mapping:{revision:mapping.revision,digest:mapping.value_digest},retention:{revision:retention.revision,digest:retention.value_digest}};});const evidence={binding:b,data:{scope:b.scope,decisions,sourceRevision:e.revision,configuration:e.configuration,...owner.consentEvidence(a,e)}};owner.evidenceBinding(evidence);const pin={principalId:a.principalId,sourceKey:context.sourceKey,firstImportDigest:owner.importDigest(a.principalId,context.sourceKey,context.suppressionKey,b.scope,first?.at??context.receivedAt)};const admitted=owner.journal.sourceImport(pin,!first&&!context.existing);if(first?admitted!=='matching':admitted!=='created')throw Error('policy_import_pin_unavailable');owner.database.connection.prepare('INSERT OR IGNORE INTO mobile_context_policy_records VALUES(?,?,?,?,?,?,?)').run(a.principalId,context.sourceKey,context.suppressionKey,first?.at??context.receivedAt,canonical(evidence),digest(evidence),digest(b.scope));const verified=owner.firstImport(a.principalId,context.sourceKey);if(!verified)throw Error('policy_import_not_committed');},
   recordCurrent(a:CalendarAccess,e:CalendarEnrollment,key:string,reference:string,use:Parameters<NonNullable<CalendarGovernance['recordCurrent']>>[4],assistant:string){try{const current=owner.binding(a,e),first=owner.firstImport(a.principalId,key);if(!current||!first||use!=='answers'||!base.allowed(a,e,use,assistant)||!base.recordCurrent?.(a,e,key,reference,use,assistant))return false;const rows=owner.database.connection.prepare('SELECT binding_json FROM mobile_context_policy_records WHERE principal_id=? AND source_key=? LIMIT 10001').all(a.principalId,key) as {binding_json:string}[];const historical=rows.map(x=>owner.historicalBinding(x.binding_json)).find(b=>mobilePolicyReference(b)===reference);return !!historical&&historical.scope.principalId===a.principalId&&historical.scope.sourceNamespace===e.sourceNamespace&&!!owner.binding(a,e)&&canonical(owner.binding(a,e))===canonical(current);}catch{return false;}}
  };
 }
}
