import type {IncomingMessage,ServerResponse} from 'node:http';
import {AuthenticationError,type LocalAuthentication,type LocalContext} from '../auth/local-auth.ts';
import {HandoffError} from './session-handoff.ts';
import type {RoomFollowing} from './room-following.ts';

type Host={
 request:IncomingMessage;response:ServerResponse;auth:LocalAuthentication|undefined;actor:LocalContext|undefined;
 runtime:()=>RoomFollowing|undefined;permitted:(context:LocalContext,id:string)=>boolean;
 uuid:(v:string)=>boolean;read:(request:IncomingMessage,max:number)=>Promise<unknown>;
 send:(response:ServerResponse,status:number,body:Record<string,unknown>)=>void;
};
const operations={receive:'',withdraw:'leaseId',review:'readinessId',enable:'transferId',keep:'leaseId'} as const;
const invalid=()=>new AuthenticationError(422,'invalid_following_request');
export async function roomRequest({request,response,auth,actor,runtime,permitted,uuid,read,send}:Host){
 if(!auth||!actor)throw new AuthenticationError();
 const context=auth.bindContext(actor,request.headers['x-lifestream-user-context']);
 const params=new URL(request.url!,'http://localhost').searchParams;
 const assistantId=params.get('assistantId'),relationshipId=params.get('relationshipId')??undefined;
 if(!assistantId||!uuid(assistantId)||relationshipId!==undefined&&!uuid(relationshipId)||
   [...params.keys()].some(k=>!['assistantId','relationshipId'].includes(k)||params.getAll(k).length!==1))
  throw invalid();
 if(!['GET','POST'].includes(request.method??''))throw new AuthenticationError(405,'method_not_allowed');
 let operation='status',ref:string|undefined;
 if(request.method==='POST'){
  auth.csrf(context,String(request.headers['x-lifestream-csrf']??''));
  const body=await read(request,2048) as Record<string,unknown>;
  if(!body||typeof body.operation!=='string'||!Object.hasOwn(operations,body.operation))throw invalid();
  operation=body.operation;
  const key=operations[operation as keyof typeof operations];
  if(Object.keys(body).some(v=>v!=='operation'&&(!key||v!==key)))throw invalid();
  if(key&&(operation!=='withdraw'||Object.hasOwn(body,key))){
   const id=body[key];if(typeof id!=='string'||!uuid(id))throw invalid();ref=id;
  }
 }
 auth.assertCurrent(context);
 if(auth.effectiveUser(context)!==context.principalId||!auth.canAdminister(context,assistantId))
  throw new AuthenticationError(403,'following_self_required');
 try{
  const service=runtime();
  if(!service){
   if(operation==='status')return send(response,200,{available:false,enabled:false});
   throw new HandoffError(409,'Automatic moves are off. Manual handoff remains available.');
  }
  if(operation!=='withdraw'&&!permitted(context,assistantId))
   throw new AuthenticationError(403,'following_requires_private_audience');
  const result=service.perform(context,assistantId,relationshipId,operation,ref);
  return send(response,200,result);
 }catch(error){
  if(error instanceof HandoffError)return send(response,error.status,{code:'room_following_unavailable',message:error.message});
  throw error;
 }
}
