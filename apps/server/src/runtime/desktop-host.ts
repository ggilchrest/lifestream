import type {WebSocket} from 'ws';
import type {DesktopSubject} from '@lifestream/storage-sqlite';
import {admitUnifiedDesktopConsumer,unifiedDesktopContractPin,type ContractPin} from '@lifestream/contracts/unified-desktop-contracts';
import type {DesktopSession,BoundaryError,OperationRequest,OperationResult} from '@lifestream/contracts/desktop-session';
import {workspaceRecord,type WorkspaceBinding,type HostSnapshot,type HostFence,type HostAuthority,
 type HostRenewal,type HostInput,type TaskAdmission,type TaskExecution} from '@lifestream/contracts/desktop-workspace';

export type DesktopHost={
 readonly binding:WorkspaceBinding;readonly protocol:ContractPin;readonly active:boolean;
 status():Promise<HostSnapshot>;
 fence(value:HostFence):Promise<HostSnapshot>;
 grant(authority:HostAuthority,transitionId:string,task:TaskAdmission|null):Promise<{snapshot:HostSnapshot;observation:unknown}>;
 renew(value:HostRenewal):Promise<HostSnapshot>;
 input(value:HostInput):Promise<unknown>;
 execute(value:TaskExecution):Promise<unknown>;
 outcome(surfaceId:string,effectId:string):Promise<unknown>;
 asset(relativePath:string):Promise<Uint8Array>;
 media(surfaceId:string,mode:'primary'|'viewer'):Promise<WebSocket>;
 subscribe(listener:()=>void):()=>void;
};
export type DesktopConfiguration={
 // Composition starts explicitly selected hosts. Merely reading this list
 // cannot provision, replace or wake an environment.
 hosts:()=>readonly DesktopHost[];
 trustedProxy:(request:import('node:http').IncomingMessage)=>boolean;
 taskOrigins?:(binding:WorkspaceBinding)=>readonly string[];
 // Server-only resource signal. It cannot grant visibility, audio or input.
 viewerHeadroom?:()=>'available'|'limited'|'exhausted';
 now?:()=>number;monotonic?:()=>number;
};
export type DesktopCaller={
 subject:DesktopSubject;
 current:(assistantId?:string)=>boolean;
 // Keep a bounded job associated with its original authorized chat while
 // another chat is selected. Never use this for viewer or input admission.
 permitsConversation?:(assistantId:string,conversationId:string)=>boolean;
 audit:(operation:string,resource:string,outcome:string,id:string,before:number,after:number)=>void;
};
export const desktopPin=unifiedDesktopContractPin('desktop-session');
export const workspacePin=unifiedDesktopContractPin('desktop-workspace');
export const version={schemaVersion:'1.0.0' as const};
export type DesktopCode=BoundaryError['code'];
export class DesktopError extends Error{
 readonly code:DesktopCode;readonly status:number;
 constructor(code:DesktopCode,status=code==='forbidden'?403:code==='notFound'?404:code==='unauthenticated'?401:
   code==='invalidRequest'?422:code==='backpressure'?429:code==='sourceUnavailable'?503:409){
  super(code);this.code=code;this.status=status;
 }
}
export function ensure(ok:unknown,code:DesktopCode='scopeChanged'):asserts ok{if(!ok)throw new DesktopError(code);}
export const uuid=(value:unknown):value is string=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(value);
export const closed=(value:unknown,keys:string[]):value is Record<string,unknown>=>!!value&&typeof value==='object'&&
 !Array.isArray(value)&&Object.keys(value).length===keys.length&&keys.every(key=>Object.hasOwn(value,key));
export const sameSubject=(left:DesktopSubject,right:DesktopSubject)=>left.installationId===right.installationId&&
 left.authenticatedSessionId===right.authenticatedSessionId&&left.actorId===right.actorId&&left.effectiveUserId===right.effectiveUserId&&
 left.generation===right.generation&&left.contextRef===right.contextRef&&left.authorityRevision===right.authorityRevision&&
 left.conversationId===right.conversationId;
export function sameScope(b:WorkspaceBinding,s:DesktopSubject){
 return b.installationId===s.installationId&&b.effectiveUserId===s.effectiveUserId;
}
export function admitHost(host:DesktopHost){
 ensure(host.active&&admitUnifiedDesktopConsumer('desktop-workspace',host.protocol).valid,'unsupportedVersion');
 ensure(workspaceRecord('WorkspaceBinding',host.binding),'invalidRequest');
 return structuredClone(host.binding);
}
export function readHost(value:unknown,b:WorkspaceBinding){
 ensure(workspaceRecord('HostSnapshot',value)&&value.resourceGroupId===b.resourceGroupId&&
   value.surfaces.length===b.surfaces.length&&b.surfaces.every(source=>value.surfaces.some(surface=>
    surface.surfaceId===source.surfaceId&&surface.kind===source.kind&&surface.sourceBindingId===source.sourceBindingId)),
   'sourceUnavailable');
 return value;
}
export const sameRun=(a:HostSnapshot,b:HostSnapshot)=>a.resourceGroupId===b.resourceGroupId&&a.sessionEpoch===b.sessionEpoch&&
 a.runId===b.runId&&a.processInstanceId===b.processInstanceId;
export const faultCode=(e:unknown,fallback:DesktopCode='recoveryRequired'):DesktopCode=>{
 if(e instanceof DesktopError)return e.code;
 const code=(e as {code?:DesktopCode}|null)?.code;
 return code&&['unsupportedVersion','invalidRequest','unsupportedCapability','forbidden','scopeChanged','notFound','staleEpoch',
  'revisionConflict','idempotencyConflict','controlBusy','notOwner','leaseExpired','sourceUnavailable','deadlineExceeded',
  'backpressure','recoveryRequired'].includes(code)?code:fallback;
};
export function reply(session:DesktopSession,r:OperationRequest,status:OperationResult['status'],
 result:OperationResult['result']=null,code?:DesktopCode):OperationResult{
 return {...version,operationId:r.operationId,sessionId:session.sessionId,ownershipRevision:session.ownershipRevision,
  controlEpoch:session.controlEpoch,state:session.state,status,result,error:status==='rejected'?
   {...version,code:code??'forbidden',message:'The requested desktop action was not admitted.',retryable:false,correlationId:r.operationId}:null};
}
export async function within<T>(run:Promise<T>,ms:number):Promise<T>{
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([run,new Promise<never>((_,reject)=>{
  timer=setTimeout(()=>reject(new DesktopError('deadlineExceeded')),Math.max(0,ms));
 })]);}finally{clearTimeout(timer);}
}
