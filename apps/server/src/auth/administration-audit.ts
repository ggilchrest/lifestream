import {randomUUID} from 'node:crypto';
import {AuthenticationError,type LocalAuthentication,type LocalContext} from './local-auth.ts';

type Metadata={operation:string;target:string|null;correlation:string;before:number|null};
type Row=Record<string,unknown>;
const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const revision=(n:unknown)=>Number.isSafeInteger(n)&&(n as number)>=0?n as number:null;
const obj=(value:unknown):Row=>value&&typeof value==='object'&&!Array.isArray(value)?value as Row:{};
const classes=new Set(['assistants','memories','relationships','adaptations','people','me','records','feedback','candidates',
  'history','decision','correction','lifecycle','privacy','configurations','activate','rollback','revisions','import','preview',
  'suppress','approve','deny','cancel','revoke','create','restrict-mention','narrow-audience','annotate','resolve','conflict',
  'correct','pin','reject-inference','forget','revoke-processing','forget-derived-information','revoke-training','profile-builder',
  'review','admit','draft','insights','lab','initiative','experience','readiness','skip','resume','understanding','forgetTopic',
  'search','prohibit-training','stop-collection','stop-personalization','delete-source','export','operations','inspect','skills',
  'requests','grants','tools','prepare','dispatch','reconcile','configuration','messages','conversation','conversations','select',
  'memory','configureVisual','correctVisual','forgetVisual','retry','configure','rate','erase','message','reactions','unpin','rename','archive','restore','v1','v2','personal','manual']);
export function administrationMetadata(path:string,body:Row,operation?:unknown):Metadata {
  const parts=path.split('/').filter(Boolean).slice(3);
  // Only closed operation names and opaque identifiers can become evidence.
  // Unknown paths do not contribute query strings, filenames or input data.
  const payload=obj(body.payload),request=obj(body.request);
  const labels=parts.filter(part=>classes.has(part));
  const extra=body.operation??body.action??request.operation;
  if(typeof extra==='string'&&classes.has(extra))labels.push(extra);
  const target=[body.entryId,body.id,body.relationshipId,body.conversationId,body.profileId,body.targetId,payload.requestId,payload.grantId,
    obj(request.payload).conversationId,...parts.reverse()].find(uuid)??null;
  return {operation:('admin.'+(labels.join('.')||'other')).slice(0,128),target,
    correlation:[operation,body.operationId,body.requestId,request.operationId,body.idempotencyKey].find(uuid)??randomUUID(),
    before:revision(body.expectedRecordRevision??body.expectedRevision??body.expectedActiveRevision??payload.expectedRevision??obj(request.payload).expectedRevision)};
}

/** Only the already authenticated binding may identify this operation. A
 * missing terminal record remains an observable, unresolved attempt. */
export function administrationAttempt(auth:LocalAuthentication,local:LocalContext,path:string,body:Row,operation?:unknown){
 const context=local.effectiveContext;
 if(!context||context.actorId===context.effectiveUserId)return undefined;
 auth.assertCurrent(local);
 const meta=administrationMetadata(path,body,operation);
 const record=(outcome:string,target:string|null=meta.target,after:number|null=null)=>
   auth.effectiveSubjects.audit(context,meta.operation,target,outcome,meta.correlation,{before:meta.before,after});
 record('admitted');
 let terminal=false;
 return (status:number,result:Row={},outcome?:'interrupted'|'unknown'|'failed'|'completed')=>{
   if(terminal)return;
   const value=obj(result.result??result),memory=obj(value.memory),profile=obj(value.profile),
    recordValue=obj(value.candidate),relationship=obj(value.relationship),grant=obj(value.grant);
   const target=[memory.id,recordValue.candidateId,profile.profileId,grant.grantId,value.conversationId,meta.target,relationship.relationshipId].find(uuid)??null;
   const after=revision(value.revision??obj(memory.lifecycle).revision??profile.revision??recordValue.revision??
     value.relationshipRevision??relationship.revision??grant.revision??obj(value.policy).revision);
   const observed=outcome??(status===202?'accepted':status>=200&&status<300?'succeeded':
     status===409?'conflict':status>=400&&status<500?'denied':'unknown');
   record(observed,target,after);terminal=true;
 };
}
export function auditAdministration<R extends {status:number;body:Row}>(auth:LocalAuthentication,actor:LocalContext,path:string,body:Row,
 operation:unknown,perform:()=>R):R{
 const settle=administrationAttempt(auth,actor,path,body,operation);
 try{
  const result=perform();
  settle?.(result.status,result.body);
  if(settle)auth.assertCurrent(actor);
  return result;
 }catch(error){
  settle?.(error instanceof AuthenticationError?error.status:503);throw error;
 }
}
