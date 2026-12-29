import type { Database } from '@lifestream/storage-sqlite';

export type DeviceOperation = {
  version: 1; operation: 'status' | 'register' | 'unregister'; assistantId: string;
  expectedRevision?: number; token?: string; environment?: 'sandbox' | 'production'; topic?: string;
};
export type DeviceRow = {
  owner:string; endpoint:string; assistant:string; revision:number; token:string|null; environment:string; topic:string
};
/** Display receipts, notification delivery and reconciliation share this exact key. */
export function isReminderOccurrence(key:unknown):key is string {
  return typeof key==='string' &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\/[1-9][0-9]{0,15}$/.test(key) &&
    Number.isSafeInteger(Number(key.slice(37)));
}
export type PushMessage = {version:1;kind:'reminder'|'resolved';key:string};
export type ReminderPush = {
  environment:'sandbox'|'production'; topic:string;
  send:(token:string,message:PushMessage,signal:AbortSignal)=>Promise<'accepted'|'unregistered'|'retry'>;
};

export class DeviceConflict extends Error {}
export function deviceOperation(db:Database,owner:string,endpoint:string,body:DeviceOperation,push?:ReminderPush){
  const {operation,assistantId,expectedRevision}=body;
  const fields=operation==='register'?['expectedRevision','token','environment','topic']:operation==='unregister'?['expectedRevision']:[];
  if(body.version!==1 || !['register','unregister','status'].includes(operation) ||
     Object.keys(body).sort().join()!==['version','operation','assistantId',...fields].sort().join() ||
     (operation!=='status' && (!Number.isSafeInteger(expectedRevision)||expectedRevision!<0)))throw Error('invalid_device_request');
  if(operation==='register' && (typeof body.token!=='string'||! /^(?:[0-9a-f]{2}){16,128}$/.test(body.token) ||
    !['sandbox','production'].includes(body.environment!)||typeof body.topic!=='string'||! /^[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)+$/.test(body.topic)||body.topic.length>255))throw Error('invalid_device_registration');
  return db.transaction(tx=>{
    const row=tx.get<DeviceRow>('SELECT * FROM reminder_devices WHERE owner=? AND endpoint=?',owner,endpoint);
    let revision=row?.revision??0,active=!!row?.token && row.assistant===assistantId;
    if(operation==='register' && !(active && row && row.token===body.token && row.environment===body.environment && row.topic===body.topic)){
      if(push && (push.environment!==body.environment||push.topic!==body.topic))throw Error('invalid_provider_profile');
      if(revision!==expectedRevision)throw new DeviceConflict();
      if(tx.get('SELECT 1 FROM reminder_devices WHERE token=? AND environment=? AND topic=? AND (owner<>? OR endpoint<>?)',body.token!,body.environment!,body.topic!,owner,endpoint))throw new DeviceConflict();
      revision++;
      tx.run('INSERT INTO reminder_devices VALUES(?,?,?,?,?,?,?) ON CONFLICT(owner,endpoint) DO UPDATE SET assistant=excluded.assistant,revision=excluded.revision,token=excluded.token,environment=excluded.environment,topic=excluded.topic',owner,endpoint,assistantId,revision,body.token!,body.environment!,body.topic!);
      active=true;
    }else if(operation==='unregister' && row?.token){
      if(row.assistant!==assistantId||revision!==expectedRevision)throw new DeviceConflict();
      tx.run('UPDATE reminder_devices SET token=NULL,revision=revision+1 WHERE owner=? AND endpoint=?',owner,endpoint);revision++;active=false;
    }
    const environment=operation==='register'?body.environment:row?.environment,topic=operation==='register'?body.topic:row?.topic;
    const configured=!!push&&(!active||(push.environment===environment&&push.topic===topic));
    return {version:1,registered:active,revision,provider:configured?'configured':'unavailable'};
  });
}

// Offline sends may contain only a generic alert. Recheck configuration and current recipient authority.
const admitted=` JOIN local_accounts a ON a.principal_id=d.owner AND a.disabled=0
 JOIN endpoint_bindings b ON b.principal_id=d.owner AND b.endpoint_id=d.endpoint
 JOIN interaction_endpoints e ON e.endpoint_id=b.endpoint_id AND e.endpoint_class='personalCompanion' AND e.ownership='personal'
 WHERE d.token IS NOT NULL AND EXISTS(SELECT 1 FROM assistant_profiles p WHERE p.assistant_id=d.assistant AND p.status='active')
 AND (a.owner=1 OR EXISTS(SELECT 1 FROM local_assistant_permissions perm WHERE perm.principal_id=d.owner AND perm.assistant_id=d.assistant AND perm.administer=1))`;
export function phoneDestinations(db:Database,owner:string){
  return db.connection.prepare('SELECT DISTINCT d.endpoint,d.revision FROM reminder_devices d'+admitted+' AND d.owner=?').all(owner) as {endpoint:string;revision:number}[];
}
export async function dispatchPhone(db:Database,push:ReminderPush,now:()=>number,signal:AbortSignal){
  const rows=db.connection.prepare(`SELECT DISTINCT t.item,t.revision,t.endpoint,t.owner,t.attempts,d.token,d.revision AS registration,
    (i.revision=t.revision AND i.done=0 AND i.delivery IN ('pending','delivered')) AS active,t.push_state
    FROM reminder_targets t JOIN personal_list_items i ON i.id=t.item AND i.owner=t.owner
    JOIN reminder_devices d ON d.owner=t.owner AND d.endpoint=t.endpoint AND d.revision=t.device_revision`+admitted+
    ` AND d.environment=? AND d.topic=? AND t.next_attempt<=? AND
      ((t.push_state='waiting' AND i.revision=t.revision AND i.done=0 AND i.delivery IN ('pending','delivered') AND t.shown_at IS NULL)
       OR (t.push_state IN ('accepted','waiting') AND (t.attempts>0 OR t.shown_at IS NOT NULL) AND
       (i.revision<>t.revision OR i.done<>0 OR i.delivery NOT IN ('pending','delivered'))))
      ORDER BY t.next_attempt,t.rowid LIMIT 1`).get(push.environment,push.topic,now()) as
      {item:string;revision:number;endpoint:string;owner:string;attempts:number;token:string;registration:number;active:number;push_state:string}|undefined;
  if(!rows||signal.aborted)return;
  const r=rows,id=[r.item,r.revision,r.endpoint,r.registration] as const;
  const claim=db.connection.prepare('UPDATE reminder_targets SET attempts=attempts+1,next_attempt=? WHERE item=? AND revision=? AND endpoint=? AND device_revision=? AND next_attempt<=?').run(now()+30000,...id,now());
  if(!claim.changes)return;
  let result:'accepted'|'unregistered'|'retry'='retry';
  try{result=await push.send(r.token,{version:1,kind:r.active?'reminder':'resolved',key:r.item+'/'+r.revision},signal);}catch{/* Transport will retry with the same key. */}
  if(signal.aborted)return;
  db.transaction(tx=>{
    if(result==='unregistered')tx.run('UPDATE reminder_devices SET token=NULL,revision=revision+1 WHERE owner=? AND endpoint=? AND revision=? AND token=?',r.owner,r.endpoint,r.registration,r.token);
    const next=result==='retry'?now()+Math.min(3600000,1000*2**Math.min(r.attempts,12)):0;
    tx.run('UPDATE reminder_targets SET push_state=?,next_attempt=? WHERE item=? AND revision=? AND endpoint=? AND device_revision=? AND attempts=?',
      result==='accepted'?(r.active?'accepted':'cleared'):result==='unregistered'?'unavailable':r.push_state,next,...id,r.attempts+1);
  });
}
