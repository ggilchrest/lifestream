import {readFileSync} from 'node:fs';
import {contractFailure, validateUnifiedDesktopRecord, type ContractPin} from './unified-desktop-contracts.ts';
import {validateDesktopSessionRecord, type DesktopSession, type Health, type SessionEvent} from './desktop-session.ts';

type RecordVersion={schemaVersion:'1.0.0'};
type SurfaceKind='desktop'|'browser';
type Frame={width:number;height:number};
type Source={surfaceId:string;sourceBindingId:string;sourceRevision:number};
type Revision={ownershipRevision:number;controlEpoch:number};
type Run={resourceGroupId:string;sessionEpoch:number;processInstanceId:string;runId:string};
export type SurfaceBinding={surfaceId:string;sourceBindingId:string;kind:SurfaceKind;view:boolean;control:boolean;audio:boolean;assistant:boolean};
export type WorkspaceBinding=RecordVersion&{installationId:string;workspaceId:string;effectiveUserId:string;assistantId:string;
  resourceGroupId:string;endpointRef:string;surfaces:SurfaceBinding[];transferPolicy:'disabled'};
export type HostSurface=Source&Frame&{kind:SurfaceKind;ready:boolean;isolated:boolean;audioReady:boolean;streamReady:boolean;
  adapterReady:boolean;reasonCode:string|null};
export type HostSnapshot=RecordVersion&Run&Revision&{observedAt:string;lastTransitionId:string|null;leaseId:string|null;
  neutral:boolean;recoveryRequired:boolean;health:Health;surfaces:HostSurface[]};
export type HostFence=RecordVersion&Run&Revision&{transitionId:string};
export type HostTicket=RecordVersion&Run&Revision&Source&{leaseId:string};
export type HostAuthority=HostTicket&{actorId:string;authenticatedSessionId:string;contextRef:string;authorityRevision:number;
  generation:number;conversationId:string;sessionId:string;kind:'assistant'|'human';clientInstanceId:string|null;taskId:string|null};
export type HostRenewal=HostTicket&{sequence:number};
export type HumanInput=
  | {kind:'keyDown'|'keyUp';code:string}
  | {kind:'down'|'up';x:number;y:number;button:number}
  | {kind:'move';x:number;y:number}
  | {kind:'wheel';x:number;y:number;deltaX:number;deltaY:number}
  | {kind:'releaseAll'};
export type HostInput=HostRenewal&Frame&{input:HumanInput};
export type Action=
  | {operation:'observe'|'back'}
  | {operation:'openTab'|'navigate';url:string}
  | {operation:'selectTab'|'closeTab';tabId:string}
  | {operation:'scroll';deltaX:number;deltaY:number}
  | {operation:'focus'|'activate'|'close';targetId:string}
  | {operation:'fill';targetId:string;text:string}
  | {operation:'launch';application:'editor'}
  | {operation:'pointer';x:number;y:number;button:number}
  | {operation:'key';keys:string[]}
  | {operation:'type';text:string}
  | {operation:'save'|'openFile';file:string};
export type TaskAdmission=RecordVersion&{taskId:string;surfaceId:string;conversationId:string;allowedOrigins:string[];
  operations:Action['operation'][];maxSteps:number;expiresAt:string};
export type TaskAction=RecordVersion&{taskId:string;operationId:string;expectedRevision:number;action:Action};
export type TaskApproval=RecordVersion&{taskId:string;operationId:string;expectedRevision:number;effectId:string;humanConfirmed:true};
export type TaskExecution=HostRenewal&{step:TaskAction;approval:TaskApproval|null};
export type SessionPosition={sessionId:string;conversationId:string;eventSequence:number;sessionEpoch:number};
export type SessionDirectory=RecordVersion&{sessions:DesktopSession[];positions:SessionPosition[]};
export type EventPage=RecordVersion&{sessionId:string;after:number;sequence:number;gap:boolean;events:SessionEvent[]};
export type ViewerConnection=RecordVersion&Source&Frame&{viewerId:string;connectPath:string;clientPath:string;expiresAt:string;sessionEpoch:number};
export type ClientIdentity=RecordVersion&{clientInstanceId:string};
export type DesktopWorkspaceRecords={
 WorkspaceBinding:WorkspaceBinding;HostSnapshot:HostSnapshot;HostFence:HostFence;HostAuthority:HostAuthority;
 HostRenewal:HostRenewal;HostInput:HostInput;TaskAdmission:TaskAdmission;TaskAction:TaskAction;TaskApproval:TaskApproval;
 TaskExecution:TaskExecution;SessionDirectory:SessionDirectory;EventPage:EventPage;ViewerConnection:ViewerConnection;ClientIdentity:ClientIdentity;
};
const unambiguous=(values:string[])=>new Set(values).size===values.length;
function separate(surfaces:SurfaceBinding[]|HostSurface[]){
 return unambiguous(surfaces.map(row=>row.kind))&&unambiguous(surfaces.flatMap(row=>[row.surfaceId,row.sourceBindingId]));
}
const canonicalInstant=(s:string)=>Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
function usableOrigin(s:string){
 try{
  const address=new URL(s);
  return address.origin===s&&['http:','https:'].includes(address.protocol)&&!address.username&&!address.password;
 }catch{return false;}
}
export function validateDesktopWorkspaceRecord(kind:keyof DesktopWorkspaceRecords,value:unknown,pin?:ContractPin){
 const admission=validateUnifiedDesktopRecord('desktop-workspace',kind,value,pin);
 if(!admission.valid)return admission;
 const bad=(text:string)=>contractFailure('scope',text);
 switch(kind){
  case 'WorkspaceBinding':{
   const b=value as WorkspaceBinding;
   if(!separate(b.surfaces)||b.surfaces.some(s=>!s.view&&(s.audio||s.control)||!s.view&&!s.assistant))
     return bad('Bindings must be distinct. Viewing and control are separate grants.');
   break;
  }
  case 'HostSnapshot':{
   const h=value as HostSnapshot;
   if(!canonicalInstant(h.observedAt)||!separate(h.surfaces)||h.surfaces.some(s=>s.ready&&!s.isolated)||
      h.leaseId&&(h.recoveryRequired||h.health.guard!=='ready'))return bad('Invalid host provenance or unsafe admission.');
   break;
  }
  case 'HostAuthority':{
   const a=value as HostAuthority;
   if(a.kind==='human'?(!a.clientInstanceId||a.taskId!==null):(!a.taskId||a.clientInstanceId!==null))return bad('Ownership is exclusive.');
   break;
  }
  case 'HostInput':{
   const i=value as HostInput;
   if('x' in i.input&&(i.input.x>=i.width||i.input.y>=i.height))return bad('Coordinates are outside the confirmed display.');
   break;
  }
  case 'TaskAdmission':{
   const task=value as TaskAdmission;
   if(!canonicalInstant(task.expiresAt)||!task.allowedOrigins.every(usableOrigin))return bad('Task limits require exact origins and an absolute UTC deadline.');
   break;
  }
  case 'TaskExecution':{
   const {step,approval}=value as TaskExecution;
   if(approval&&(approval.taskId!==step.taskId||approval.expectedRevision!==step.expectedRevision||
     approval.operationId!==step.operationId||step.action.operation!=='activate'))return bad('An approval must name this exact activation.');
   break;
  }
  case 'SessionDirectory':{
   const {sessions,positions}=value as SessionDirectory;
   if(positions.length!==sessions.length||!unambiguous(sessions.map(s=>s.sessionId))||!unambiguous(sessions.map(s=>s.resourceGroupId))||
      sessions.some((s,i)=>positions[i]?.sessionId!==s.sessionId||positions[i]?.sessionEpoch!==s.sessionEpoch||
        !validateDesktopSessionRecord('DesktopSession',s).valid))return bad('Session cursors require matching authorized projections.');
   break;
  }
  case 'EventPage':{
   const {sessionId,events,after,sequence,gap}=value as EventPage;
   if(gap?events.length!==0:sequence!==after+events.length||events.some((e,i)=>e.sessionId!==sessionId||
     e.eventSequence!==after+i+1||!validateDesktopSessionRecord('SessionEvent',e).valid))
    return bad('Reconcile an event gap from an authorized snapshot.');
   break;
  }
  case 'ViewerConnection':{
   const c=value as ViewerConnection,root='/api/runtime/v1/desktop-viewers/'+c.viewerId;
   if(![root,root+'/stream'].includes(c.connectPath)||c.clientPath!==root+'/client/'||!canonicalInstant(c.expiresAt))
    return bad('Viewer connection must remain on the exact authenticated route.');
   break;
  }
 }
 return admission;
}
export function workspaceRecord<K extends keyof DesktopWorkspaceRecords>(kind:K,value:unknown,pin?:ContractPin):value is DesktopWorkspaceRecords[K]{
 return validateDesktopWorkspaceRecord(kind,value,pin).valid;
}

/** Build a provider's typed action subset from the published owner. This
 * preserves the exact argument vocabulary without granting host access. */
export function permittedActionSchema(operations:readonly Action['operation'][]){
 const root=JSON.parse(readFileSync(new URL('./schemas/desktop-workspace.schema.json',import.meta.url),'utf8')).$defs;
 const fields=root.Action.oneOf.filter((entry:{properties:{operation:{const:Action['operation']}}})=>
   operations.includes(entry.properties.operation.const));
 if(!fields.length||fields.length!==operations.length)throw Error('Unsupported hosted action');
 return {oneOf:JSON.parse(JSON.stringify(fields),(_key,v)=>v?.$ref==='#/$defs/Id'?root.Id:v)};
}
