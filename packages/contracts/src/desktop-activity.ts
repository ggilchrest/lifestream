import {validateUnifiedDesktopRecord,type ContractPin,unifiedDesktopContractPin} from './unified-desktop-contracts.ts';
import type {Action} from './desktop-workspace.ts';

type Position={sessionId:string;clientInstanceId:string;operationId:string;schemaVersion:'1.0.0';
 expectedSessionEpoch:number;expectedOwnershipRevision:number};
type Intent<N,P>=Position&{operation:N;payload:P};
export type ActivityRequest=
 | Intent<'begin',{surfaceId:string;origin:string|null;humanConfirmed:true}>
 | Intent<'inspect',Record<string,never>>
 | Intent<'resolve',{targetOperationId:string}>
 | Intent<'step',{taskId:string;expectedRevision:number;action:Action}>
 | Intent<'approve',{taskId:string;effectId:string;expectedRevision:number;humanConfirmed:true}>
 | Intent<'deny',{taskId:string;effectId:string;expectedRevision:number}>
 | Intent<'stop',{taskId:string}>;
type Observed={revision:number;width:number;height:number;capturedAt:string};
export type Target={targetId:string;kind:'link'|'field'|'transfer'|'submit'|'control';label:string;
 disabled:boolean;focused:boolean;text?:string;rect:number[]};
export type Observation=Observed&({
 application:'browser';trust:'untrustedPageData';page:{tabId:string;url:string;title:string;text:string;
  scroll:number[];viewport:number[];targets:Target[]};tabs:{tabId:string;selected:boolean;url:string}[];
 notice:'authenticationNeedsHuman'|'dialogNeedsHuman'|'popupDenied'|'transferDisabled'|'sourceUnavailable'|null;
}|{
 application:'editor';window:null|{id:string;name:string;documentRevision:number;focused:boolean;dirty:boolean;
  modal:boolean;geometry:number[];length:number;text:string};
});
export type Confirmation={effectId:string;revision:number;label:string;url:string;method:'POST'};
export type Effect={effectId:string;status:'committed'|'denied'|'unknown'};
export type Activity={taskId:string;surfaceId:string;sourceBindingId:string;sourceRevision:number;runId:string;processInstanceId:string;
 sessionEpoch:number;controlEpoch:number;mode:'browser'|'desktop';
 state:'active'|'awaitingApproval'|'paused'|'recoveryRequired'|'ended';stepsRemaining:number;expiresAt:string;
 observation:Observation|null;confirmation:Confirmation|null;effect:Effect|null};
export type ActivityResult={schemaVersion:'1.0.0';operationId:string;sessionId:string;assistantId:string;conversationId:string;
 workspaceId:string;sessionEpoch:number;ownershipRevision:number;
 status:'completed'|'accepted'|'rejected'|'unknown';origins:string[];offeredSurfaceIds:string[];activity:Activity|null;reason:string|null};
type Records={ActivityRequest:ActivityRequest;ActivityResult:ActivityResult;Observation:Observation;
 Confirmation:Confirmation;Effect:Effect;Activity:Activity};
export const activityPin=unifiedDesktopContractPin('desktop-activity');
export function activityRecord<K extends keyof Records>(kind:K,value:unknown,consumer:ContractPin=activityPin):value is Records[K]{
 if(!validateUnifiedDesktopRecord('desktop-activity',kind,value,consumer).valid)return false;
 if(kind==='ActivityResult'){
  const result=value as ActivityResult,a=result.activity;
  return new Set(result.offeredSurfaceIds).size===result.offeredSurfaceIds.length&&(!a||
   a.sessionEpoch===result.sessionEpoch&&result.offeredSurfaceIds.includes(a.surfaceId)&&activityRecord('Activity',a,consumer));
 }
 if(kind==='Activity'){
  const a=value as Activity;
  return (a.state==='awaitingApproval')===!!a.confirmation&&
   (!a.observation||(['active','awaitingApproval'].includes(a.state)&&
      (a.mode==='browser'?a.observation.application==='browser':a.observation.application==='editor')&&
      (!a.confirmation||a.confirmation.revision===a.observation.revision)&&activityRecord('Observation',a.observation,consumer)));
 }
 if(kind==='Observation'){
  const o=value as Observation;
  return o.width>0&&o.height>0&&o.width<=8192&&o.height<=8192&&o.revision>0&&
    (o.application!=='browser'||new Set(o.page.targets.map(target=>target.targetId)).size===o.page.targets.length&&
      o.tabs.filter(t=>t.selected).length===1&&o.tabs.some(t=>t.selected&&t.tabId===o.page.tabId)&&
      (o.notice!=='authenticationNeedsHuman'||!o.page.targets.length&&!o.page.text));
 }
 return true;
}
