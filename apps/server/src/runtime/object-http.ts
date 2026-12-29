import type {IncomingMessage,ServerResponse} from 'node:http';
import type {Database} from '@lifestream/storage-sqlite';
import type {PwceObjectOptions} from '@lifestream/providers-pwce';
import {AuthenticationError,type LocalAuthentication,type LocalContext} from '../auth/local-auth.ts';
import {readSessionEndpoint} from './session-context.ts';
import {digest,assertObjectOwner} from './object-approval.ts';
import {ObjectAssistanceRuntime,objectError,type PrivateObjectOwner} from './objects.ts';

type Host={
 request:IncomingMessage;response:ServerResponse;
 auth:LocalAuthentication|undefined;actor:LocalContext|undefined;database:Database;
 runtime:ObjectAssistanceRuntime|undefined;configuration:PwceObjectOptions|undefined;
 current:(context:LocalContext)=>number|null;
 relationship:(assistantId:string,relationshipId:string,userId:string)=>boolean;
 allowed:(assistantId:string,relationshipId:string,userId:string,content?:string,memoryId?:string)=>boolean;
 readBody:(request:IncomingMessage,maxBytes:number)=>Promise<unknown>;
 send:(response:ServerResponse,status:number,value:Record<string,unknown>)=>void;
};
const unavailable=()=>new AuthenticationError(403,'object_scope_changed');
const invalid=()=>new AuthenticationError(422,'invalid_object_request');

// Ordinary signed-in private sessions only. Bind before the first await,
// including before the POST body. Authority cannot move with a user switch.
export async function objectRequest(host:Host){
 const {request,response,auth,actor,database,runtime,configuration,send,readBody}=host;
 if(!actor||!auth)throw new AuthenticationError();
 if(request.method!=='GET'&&request.method!=='POST')throw new AuthenticationError(405,'method_not_allowed');
 const context=auth.bindContext(actor,request.headers['x-lifestream-user-context']);
 if(request.method==='POST')auth.csrf(context,String(request.headers['x-lifestream-csrf']??''),false);
 if(!configuration||!runtime)throw new AuthenticationError(503,'object_assistance_disabled');
 const params=new URL(request.url!,'http://localhost').searchParams;
 const assistantId=params.get('assistantId'),relationshipId=params.get('relationshipId');
 const siteRef=params.get('siteRef')??configuration.siteRefs[0];
 if(!assistantId||!relationshipId||!siteRef||
   [...params.keys()].some(k=>!['assistantId','relationshipId','siteRef'].includes(k)||params.getAll(k).length!==1))throw invalid();
 const principalId=context.principalId;
 const session=readSessionEndpoint(database,context.sessionId);
 const {endpoint}=session;
 if(!endpoint||endpoint.health!=='healthy'||endpoint.privacyClass!=='personal'||endpoint.endpointClass==='voiceOnly')
   throw unavailable();
 const audienceRevision=host.current(context);
 const fingerprint=digest(session);
 const contextKey=digest([principalId,context.sessionId,context.contextRef,assistantId,relationshipId,fingerprint,audienceRevision]);
 const owner:PrivateObjectOwner={
  principalId,assistantId,relationshipId,contextKey,siteRef,profileRef:configuration.profileRef,worldRef:configuration.worldRef,
  identity:{assistantRef:assistantId,endpointRef:endpoint.endpointId,participantRefs:[principalId],audienceRef:'private.'+contextKey},
  current:()=>{
   try{
    return audienceRevision!==null&&host.current(context)===audienceRevision&&auth.effectiveUser(context)===principalId&&
      auth.canUseAssistant(context,assistantId)&&host.relationship(assistantId,relationshipId,principalId)&&
      digest(readSessionEndpoint(database,context.sessionId))===fingerprint;
   }catch{return false;}
  },
  allowed:(content,id)=>host.allowed(assistantId,relationshipId,principalId,content,id)
 };
 assertObjectOwner(owner);
 const controller=new AbortController(),close=()=>controller.abort();
 response.once('close',close);
 try{
  const body=request.method==='GET'?{operation:'catalog'}:await readBody(request,16384);
  if(!body||typeof body!=='object'||Array.isArray(body))throw invalid();
  assertObjectOwner(owner);
  controller.signal.throwIfAborted();
  const result=await runtime.perform(owner,body as Record<string,unknown>,controller.signal);
  assertObjectOwner(owner);
  if(!response.destroyed){
   const account=auth.accountDisplay(principalId);
   if(!account||!owner.current())throw unavailable();
   send(response,200,{...result,accountName:account.username});
  }
 }catch(error){
  if(response.destroyed||response.writableEnded)return;
  assertObjectOwner(owner);
  throw objectError(error);
 }finally{response.off('close',close);controller.abort();}
}
