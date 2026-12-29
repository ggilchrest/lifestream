import {randomUUID} from 'node:crypto';
import type {IncomingMessage} from 'node:http';
import {admitUnifiedDesktopConsumer,unifiedDesktopContractPin} from '@lifestream/contracts/unified-desktop-contracts';
import {validateEffectiveSubjectRecord,type EffectiveSubjectRequest} from '@lifestream/contracts/effective-subject';
import {AuthenticationError,type LocalAuthentication,type LocalContext} from './local-auth.ts';
import type {EffectiveContextEnvelope} from './effective-subject.ts';

const pin=unifiedDesktopContractPin('effective-subject');
const prefix='/api/auth/v1/user-context/';
const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/.test(value);
const object=(v:unknown):v is Record<string,unknown>=>!!v&&typeof v==='object'&&!Array.isArray(v);
const invalid=()=>new AuthenticationError(422,'effective_context_invalid_request');
const stale=()=>new AuthenticationError(409,'effective_context_changed');
const ok=(body:Record<string,unknown>)=>({status:200,body});
function closed(args:URLSearchParams,names:string[]){
 for(const name of args.keys())if(!names.includes(name)||args.getAll(name).length!==1)throw invalid();
}
export function effectiveEnvelope(auth:LocalAuthentication,actor:LocalContext):EffectiveContextEnvelope{
 const current=auth.effectiveSubjects.resolve(actor);
 const bound=Object.freeze({...actor,effectiveContext:current.context,contextRef:current.contextRef});
 const actual=auth.accountDisplay(actor.principalId),user=auth.accountDisplay(current.context.effectiveUserId);
 if(!actual||!user||!auth.accountEnabled(user.principalId))throw new AuthenticationError();
 const result={producerPin:pin,...current,actor:{...actual,systemAdministrator:auth.administrators.has(actor.principalId)},
  effectiveUser:{principalId:user.principalId,username:user.username},impersonating:actual.principalId!==user.principalId};
 auth.assertCurrent(bound,false);return result;
}
export type ContextHost={
 auth:LocalAuthentication;actor:LocalContext;origin:string;read:(request:IncomingMessage)=>Promise<unknown>;
 current:()=>boolean;privateAllowed:(actor:LocalContext)=>boolean;
 confirmDisplay:(proof:string,original:LocalContext)=>void;
 changed:(before:LocalContext,cause:'context'|'authority')=>void;
};
export function isUserAdministrationRoute(path:string){
 return path.startsWith(prefix)&&['users','switch','return','roles','audit'].includes(path.slice(prefix.length));
}

/** These routes share the authenticated owner, never a client-selected role.
 * Bind before reading a body. No target credentials, roles or permissions
 * are imported into the acting session. */
export async function userAdministration(request:IncomingMessage,host:ContextHost){
 const {auth,actor,origin}=host,url=new URL(request.url!,origin),name=url.pathname.slice(prefix.length);
 const method=request.method;
 if(!isUserAdministrationRoute(url.pathname))throw new AuthenticationError(404,'not_found');
 if(!(method==='POST'&&['switch','return','roles'].includes(name)||method==='GET'&&['users','roles','audit'].includes(name)))
  throw new AuthenticationError(405,'method_not_allowed');
 const ref=request.headers['x-lifestream-user-context'];
 if(!uuid(ref))throw stale();
 const bound=auth.bindContext(actor,ref),initial=bound.effectiveContext!;
 const assertCurrent=()=>{
  if(!host.current())throw stale();
  auth.assertCurrent(bound);
  auth.administrators.require(bound);
  if(name!=='return'&&!host.privateAllowed(bound))throw new AuthenticationError(403,'private_administration_required');
  auth.assertCurrent(bound);
 };
 let correlation:string=randomUUID();
 let committed=false;
 try{
  assertCurrent();
  if(method==='GET'){
   if(request.headers['transfer-encoding']!==undefined||request.headers['content-length']!==undefined&&request.headers['content-length']!=='0')throw invalid();
   const args=url.searchParams;
   if(name==='users'){
    closed(args,['q','pageSize','cursor']);
    const query=args.get('q')??'',size=args.get('pageSize')??'50',cursor=args.get('cursor');
    if(query.length>128||!/^(?:[1-9]|[1-4][0-9]|50)$/.test(size)||cursor!==null&&(!cursor||cursor.length>2048))throw invalid();
    const result=auth.effectiveSubjects.users(bound,query,Number(size),cursor);
    if(!validateEffectiveSubjectRecord('AuthorizedUsersPage',result,pin).valid)throw new AuthenticationError(503,'invalid_users_page');
    assertCurrent();return ok({producerPin:pin,result});
   }
   if(name==='roles'){
    closed(args,[]);
    const authority=auth.administrators.current();
    const members=authority.administrators.filter(id=>auth.accountEnabled(id));
    assertCurrent();return ok({schemaVersion:'1.0.0',revision:authority.revision,members});
   }
   closed(args,['actorId','effectiveUserId','operation','outcome','after','before','limit','correlationId','targetRef']);
   const q=Object.fromEntries(args);
   if(['actorId','effectiveUserId','correlationId','targetRef'].some(k=>q[k]!==undefined&&!uuid(q[k]))||
     ['after','before'].some(k=>q[k]!==undefined&&!Number.isFinite(Date.parse(q[k]!)))||
     q.outcome!==undefined&&!/^[A-Za-z0-9_-]{1,40}$/.test(q.outcome)||
     q.operation!==undefined&&!/^[A-Za-z0-9._:/-]{1,128}$/.test(q.operation)||
     q.limit!==undefined&&!/^(?:[1-9][0-9]?|100)$/.test(q.limit))throw invalid();
   for(const key of ['after','before'])if(q[key]!==undefined)q[key]=new Date(q[key]!).toISOString();
   if(q.after&&q.before&&q.after>q.before)throw invalid();
   const events=auth.effectiveSubjects.auditPage(bound,{...q,limit:Number(q.limit??50)});
   assertCurrent();return ok({schemaVersion:'1.0.0',events});
  }
  if(url.search)throw invalid();
  auth.csrf(bound,String(request.headers['x-lifestream-csrf']??''));
  const body=await host.read(request);
  if(request.aborted||!object(body))throw invalid();
  assertCurrent();
  if(name==='roles'){
   if(initial.effectiveUserId!==initial.actorId)throw new AuthenticationError(403,'role_requires_own_context');
   if(Object.keys(body).sort().join()!=='enabled,expectedGeneration,expectedRevision,humanConfirmed,idempotencyKey,operationId,schemaVersion,targetUserId'||
    body.schemaVersion!=='1.0.0'||!uuid(body.operationId)||!uuid(body.idempotencyKey)||!uuid(body.targetUserId)||
    body.humanConfirmed!==true||typeof body.enabled!=='boolean'||!Number.isSafeInteger(body.expectedRevision))throw invalid();
   correlation=body.operationId;
   if(body.expectedGeneration!==initial.generation||body.expectedRevision!==initial.authorityRevision)throw stale();
   const updated=auth.administrators.change(bound,body.targetUserId,body.enabled,body.expectedRevision as number,
    {operationId:body.operationId,idempotencyKey:body.idempotencyKey,context:initial});
   committed=true;
   host.changed(bound,'authority');
   const envelope=effectiveEnvelope(auth,actor);
   if(!host.current()||envelope.context.authorityRevision!==updated.revision)throw stale();
   return ok({schemaVersion:'1.0.0',operationId:correlation,targetUserId:body.targetUserId,enabled:body.enabled,revision:updated.revision});
  }
  if(Object.keys(body).sort().join()!=='producerPin,request')throw invalid();
  if(!admitUnifiedDesktopConsumer('effective-subject',body.producerPin).valid)
    throw new AuthenticationError(409,'effective_context_unsupported_version');
  if(!validateEffectiveSubjectRecord('EffectiveSubjectRequest',body.request,pin).valid)throw invalid();
  const command=body.request as EffectiveSubjectRequest;
  correlation=command.operationId;
  const acting=initial.actorId!==initial.effectiveUserId;
  if(name==='return'){
   if(!acting||command.operation!=='endContext')throw invalid();
  }else{
   if(command.operation!=='switchContext'&&command.operation!=='startContext')throw invalid();
   if((command.operation==='switchContext')!==acting||command.payload.targetUserId===initial.actorId||
     command.payload.targetUserId===initial.effectiveUserId)throw invalid();
   if(!auth.accountEnabled(command.payload.targetUserId))throw new AuthenticationError(404,'effective_target_unavailable');
  }
  if(command.expectedGeneration!==initial.generation)throw stale();
  assertCurrent();
  const display=request.headers['x-lifestream-private-display'];
  if(display!==undefined){
    if(name!=='switch'||typeof display!=='string')throw invalid();
    host.confirmDisplay(display,bound);
    assertCurrent();
  }
  const result=auth.effectiveSubjects.execute(bound,command);
  committed=true;
  host.changed(bound,'context');
  const envelope=effectiveEnvelope(auth,actor);
  if(!host.current()||!('generation' in result)||result.generation!==initial.generation+1||
    result.generation!==envelope.context.generation||result.effectiveUserId!==envelope.context.effectiveUserId)throw stale();
  return ok(envelope);
 }catch(error){
  if(!committed&&host.current())auth.effectiveSubjects.audit(initial,'administration.'+name,null,
   error instanceof AuthenticationError?'denied':'unknown',correlation);
  throw error;
 }
}
