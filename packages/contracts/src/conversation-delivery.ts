import { contractFailure, validateUnifiedDesktopRecord, type ContractPin } from './unified-desktop-contracts.ts';
import type { HistoryEvent, TimelineEntry, TimelinePage } from './conversation-history.types.ts';

/** Additive producer. History 1.0, including the original operation lookup,
 * remains byte-for-byte available to clients without delivery negotiation. */
type Request<T extends string, P> = {
  schemaVersion: '1.0.0'; operation: T; operationId: string; payload: {conversationId:string} & P;
};
export type DeliveryRequest =
  | Request<'lookupSubmission', {requestId:string}>
  | Request<'unsettledSubmissions', {after?:number}>
  | Request<'timelineSnapshot', {direction:'older'|'newer';cursor?:string|null;pageSize?:number}>
  | Request<'historyChanges', {after:number;contextGeneration:number;pageSize?:number}>;
type Position = {schemaVersion:'1.0.0';conversationId:string;contextGeneration:number;eventSequence:number};
export type Submission = Position & {
  requestId:string;turnId:string|null;revision:number;modality:'text'|'voice'|null;
  state:TimelineEntry['state']|null;disposition:'unknown'|'pending'|'settled'|'notAdmitted';
  retryAllowed:boolean;effect:'none'|'pending'|'committed'|'unknown';
  audioDelivery:'unobserved'|'started'|'interrupted'|'completed';updatedAt:string|null;
};
export type UnsettledPage = Position & {items:Submission[];next:number|null};
export type HistoryChangesPage = Position & {events:HistoryEvent[];next:number;hasMore:boolean};
export type DeliveryRecord = 'Submission'|'UnsettledPage'|'TimelineSnapshotPage'|'HistoryChangesPage'|'DeliveryRequest';

function coherent(value:Submission) {
  if (!value.turnId) return value.disposition==='unknown' && !value.retryAllowed && value.state===null &&
    value.updatedAt===null && value.modality===null && value.revision===0 && value.audioDelivery==='unobserved' && value.effect==='none';
  if (!value.modality || !value.updatedAt || !value.state || value.revision===0 ||
    (value.modality==='text' && value.audioDelivery!=='unobserved')) return false;
  if (value.disposition==='notAdmitted') return value.state==='failed' && value.effect==='none' && value.audioDelivery==='unobserved';
  if (value.retryAllowed) return false;
  const terminal=['completed','interrupted','failed'].includes(value.state);
  if (value.disposition==='settled') return terminal && !['pending','unknown'].includes(value.effect);
  if (value.disposition==='pending') return !terminal && value.effect!=='unknown';
  return value.disposition==='unknown';
}
export function validateDeliveryRecord(kind:DeliveryRecord,input:unknown,pin?:ContractPin) {
  const result=validateUnifiedDesktopRecord('conversation-delivery',kind,input,pin);
  if(!result.valid)return result;
  if(kind==='Submission'&&!coherent(input as Submission))return contractFailure('state','unsubstantiated submission result');
  if(kind==='UnsettledPage'){
    const page=input as UnsettledPage;
    if(new Set(page.items.map(item=>item.requestId)).size!==page.items.length || page.items.some(item=>
      !coherent(item)||item.disposition==='settled'||!item.turnId||item.conversationId!==page.conversationId||
      item.contextGeneration!==page.contextGeneration||item.eventSequence!==page.eventSequence))
      return contractFailure('scope','unsettled submissions cross a page boundary');
  }
  if(kind==='TimelineSnapshotPage'){
    const page=input as TimelinePage;
    if(new Set(page.entries.map(entry=>entry.entryId)).size!==page.entries.length ||
      page.entries.some((entry,index)=>entry.conversationId!==page.conversationId ||
        entry.order<=(page.entries[index-1]?.order??0)))return contractFailure('ordering','invalid timeline snapshot');
  }
  if(kind==='HistoryChangesPage'){
    const page=input as HistoryChangesPage;
    if(page.next>page.eventSequence||page.hasMore!==(page.next<page.eventSequence)||(!page.events.length&&page.hasMore)||
      new Set(page.events.map(event=>event.eventId)).size!==page.events.length||page.events.some((event,index)=>
        event.conversationId!==page.conversationId||event.contextGeneration!==page.contextGeneration||
        event.eventSequence<1||event.eventSequence!==page.next-page.events.length+index+1||
        (event.type==='conversationChanged')!==(event.entry===null)||
        event.entry&&event.entry.conversationId!==page.conversationId||
        event.type==='redacted'&&event.entry?.content.state==='retained'))
      return contractFailure('restartPage','invalid history change sequence or scope');
  }
  return result;
}
