import {healthPolicyDigest} from '@lifestream/contracts/mobile-context-policy-owner';
import type {Database, MobileEnrollment} from '@lifestream/storage-sqlite';
import type {HealthPolicyActor} from './mobile-context-policy-owner.ts';

const categories = ['SleepSegment','heartRate','restingHeartRate','respiratoryRate','hrvSDNN'] as const;
type Category = typeof categories[number];
export type Preference = {
 principal_id:string; endpoint_id:string; assistant_id:string; request_id:string; session_id:string;
 revision:number; enabled:number; policy_floor:number; deployment:string; enrollment_id:string|null; source_namespace:string|null;
 categories:string; feed:'off'|'preparing'|'ready'|'blocked'; progress:number; retry_at:number;
};
type Enrollment = {enrollment_id:string;source_namespace:string|null;revision:number;configuration_json:string};
type Tap = {revision:number;requestId:string;enabled:boolean};
export class PhoneHealthPreferences {
 constructor(private readonly db:Database, private readonly deployment:()=>string){}
 available(){return !!this.db.connection.prepare("SELECT 1 FROM sqlite_master WHERE name='phone_health_preferences' AND type='table'").get();}
 current(owner:string,endpoint:string,assistant:string){
  return this.db.connection.prepare('SELECT * FROM phone_health_preferences WHERE principal_id=? AND endpoint_id=? AND assistant_id=?').get(owner,endpoint,assistant) as Preference|undefined;
 }
 private enrollment(owner:string,endpoint:string){
  const c=this.db.connection;
  const rows=c.prepare("SELECT enrollment_id,source_namespace,revision,configuration_json FROM mobile_context_enrollments WHERE principal_id=? AND endpoint_id=? AND collector='healthKit' LIMIT 2").all(owner,endpoint) as Enrollment[];
  if(rows.length>1)throw Error('ambiguous_health_source');
  const e=rows[0];
  if(e?.source_namespace && c.prepare("SELECT 1 FROM mobile_context_enrollments WHERE source_namespace=? AND (endpoint_id<>? OR principal_id<>? OR collector<>'healthKit') LIMIT 1").get(e.source_namespace,endpoint,owner))throw Error('ambiguous_health_source');
  return e;
 }
 categories(p:Preference):Category[]{return JSON.parse(p.categories);}
 matches(p:Preference,e:{enrollmentId:string;sourceNamespace:string|null;configuration:{categories:readonly string[]}}){
  const chosen=this.categories(p);
  return p.deployment===this.deployment() && p.enrollment_id===e.enrollmentId && p.source_namespace===e.sourceNamespace && !!e.sourceNamespace &&
   e.configuration.categories.length===chosen.length&&chosen.every(k=>e.configuration.categories.includes(k));
 }
 answer(e:MobileEnrollment,assistant:string){
  if(e.collector!=='healthKit'||!this.available())return undefined;
  const p=this.current(e.principalId,e.endpointId,assistant);
  if(!p)return undefined;
  return !!p.enabled && this.matches(p,e) && !this.revoked(p,e.sourceNamespace!);
 }
 private revoked(p:Preference,namespace:string){
  const [installationId,environmentId,destinationId]=JSON.parse(p.deployment);
  const query=this.db.connection.prepare("SELECT value_json FROM mobile_context_policy_decisions WHERE scope_digest=? AND rowid>? ORDER BY revision DESC LIMIT 1");
  return this.categories(p).some(category=>{
    const scope={kind:'sourceConsent',principalId:p.principal_id,collector:'healthKit',sourceNamespace:namespace,category,installationId,environmentId,destinationId,purpose:'answers',recipient:p.assistant_id};
    const head=query.get(healthPolicyDigest(scope),p.policy_floor);
    if(!head)return false;
    const value=JSON.parse(String(head.value_json));
    return !!value.revoked||value.validity?.kind==='expiresAt'&&Date.parse(value.validity.expiresAt)<=Date.now();
  });
 }
 collection(e:MobileEnrollment){
  if(e.collector!=='healthKit'||!this.available())return undefined;
  const rows=this.db.connection.prepare('SELECT * FROM phone_health_preferences WHERE principal_id=? AND endpoint_id=?').all(e.principalId,e.endpointId) as Preference[];
  if(!rows.length)return undefined;
  return rows.some(row=>row.enabled&&row.feed==='ready'&&this.matches(row,e));
 }
 stamp(e:MobileEnrollment){
  if(e.collector!=='healthKit'||!this.available())return '';
  return JSON.stringify(this.db.connection.prepare('SELECT assistant_id, revision FROM phone_health_preferences WHERE principal_id=? AND endpoint_id=? ORDER BY assistant_id').all(e.principalId,e.endpointId));
 }
 apply(a:HealthPolicyActor,assistant:string,tap:Tap|undefined,legacy:(id:string)=>boolean){
  if(!this.available())throw Error('health_preference_unavailable');
  const key=[a.principalId,a.endpointId,assistant] as const;
  const check=()=>{a.assertCurrent(false);if(!a.recipientAllowed?.(assistant))throw Error('recipient_unavailable');};
  check();
  const e=this.enrollment(key[0],key[1]);
  const before=this.current(...key);
  const chosen:Category[]=e?JSON.parse(e.configuration_json).categories:[];
  if(!Array.isArray(chosen)||chosen.some(k=>!categories.includes(k)))throw Error('ambiguous_health_source');
  if(tap)this.db.durableTransaction(()=>{
   check();
   const last=this.current(...key);
   if(last&&tap.revision<last.revision)throw Error('stale_preference');
   if(last?.revision===tap.revision){
    if(last.request_id!==tap.requestId||!!last.enabled!==tap.enabled)throw Error('preference_conflict');
    return;
   }
   if(this.db.connection.prepare('SELECT 1 FROM phone_health_commands WHERE principal_id=? AND endpoint_id=? AND assistant_id=? AND request_id=?').get(...key,tap.requestId))throw Error('preference_conflict');
   this.db.connection.prepare('INSERT INTO phone_health_commands VALUES(?,?,?,?,?)').run(...key,tap.requestId,tap.revision);
   this.db.connection.prepare(`INSERT INTO phone_health_preferences(principal_id,endpoint_id,assistant_id,revision,request_id,enabled,session_id,deployment,enrollment_id,source_namespace,categories,feed,policy_floor) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,(SELECT coalesce(max(rowid),0) FROM mobile_context_policy_decisions))
    ON CONFLICT(principal_id,endpoint_id,assistant_id) DO UPDATE SET revision=excluded.revision,request_id=excluded.request_id,enabled=excluded.enabled,policy_floor=excluded.policy_floor,session_id=excluded.session_id,deployment=excluded.deployment,enrollment_id=excluded.enrollment_id,source_namespace=excluded.source_namespace,categories=excluded.categories,feed=excluded.feed,progress=0,retry_at=0`)
    .run(...key,tap.revision,tap.requestId,Number(tap.enabled),a.identity.sessionId,this.deployment(),e?.enrollment_id??null,e?.source_namespace??null,JSON.stringify(chosen.length?chosen:categories),tap.enabled?'preparing':'off');
  });
  const p=tap?this.current(...key):before;
  if(p&&p.deployment!==this.deployment())throw Error('health_scope_changed');
  const config=e?JSON.parse(e.configuration_json):null;
  const enabled=p?!!p.enabled:!!e?.source_namespace&&config?.usePaused===false&&config.assistantIds.includes(assistant)&&legacy(e.enrollment_id);
  const exact=!!p&&!!e&&this.matches(p,{enrollmentId:e.enrollment_id,sourceNamespace:e.source_namespace,configuration:config});
  const effective=!!enabled&&(!p||(!p.source_namespace&&!e?.source_namespace)||exact&&!this.revoked(p,e!.source_namespace!));

  const source=enabled&&e?.source_namespace&&(!p||p.feed==='ready'&&exact)?
    {enrollmentId:e.enrollment_id,sourceNamespace:e.source_namespace,revision:e.revision,categories:p?this.categories(p):chosen}:null;
  return {revision:p?.revision??0,requested:!!enabled,effective,feed:p?.feed??(enabled?'ready':'off'),source};
 }
 next(now:number){
  return this.db.connection.prepare("SELECT * FROM phone_health_preferences WHERE enabled=1 AND feed IN ('preparing','blocked') AND retry_at<=? ORDER BY retry_at,rowid LIMIT 1").get(now) as Preference|undefined;
 }
 fence(p:Preference){
  const row=this.current(p.principal_id,p.endpoint_id,p.assistant_id);
  return !!row&&row.enabled===1&&row.revision===p.revision&&row.deployment===this.deployment();
 }
 bind(p:Preference,e:MobileEnrollment){
  if(!this.fence(p)||this.enrollment(p.principal_id,p.endpoint_id)?.enrollment_id!==e.enrollmentId||
    (p.enrollment_id&&p.enrollment_id!==e.enrollmentId)||(p.source_namespace&&p.source_namespace!==e.sourceNamespace))throw Error('health_scope_changed');
  this.db.connection.prepare('UPDATE phone_health_preferences SET enrollment_id=?,source_namespace=? WHERE principal_id=? AND endpoint_id=? AND assistant_id=? AND revision=?').run(e.enrollmentId,e.sourceNamespace,p.principal_id,p.endpoint_id,p.assistant_id,p.revision);
 }
 advance(p:Preference,state:Preference['feed'],progress:number,retry:number){
  this.db.connection.prepare('UPDATE phone_health_preferences SET feed=?,progress=?,retry_at=? WHERE principal_id=? AND endpoint_id=? AND assistant_id=? AND revision=? AND enabled=1').run(state,progress,retry,p.principal_id,p.endpoint_id,p.assistant_id,p.revision);
 }
}
