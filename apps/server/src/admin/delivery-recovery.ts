import {createHash} from 'node:crypto';
import type {DatabaseSync} from 'node:sqlite';
import {DesktopSessionStore,type Database} from '@lifestream/storage-sqlite';

export const recoveryDigest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function requireValue(ok:unknown):asserts ok{if(!ok)throw Error('Current delivery custody is inconsistent');}
const collection=(db:DatabaseSync,table:string)=>!!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?").get(table);
const count=(value:unknown)=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0;
const ref=(value:unknown)=>typeof value==='string'&&value.length>=1&&value.length<=128;
const stamp=(v:unknown)=>v===null||count(v);

// The current independent export can prove whether an isolated older
// generation still carries the exact operation keys and durable outcomes.
// Do not synthesize missing receipts, copy request bodies or replay effects.
// Pending work is converted to unknown during quarantine. Its identity must
// still match. Revocable viewer leases and transient heartbeats are separate.
export function actionHistory(db:DatabaseSync){
 const hash=createHash('sha256');
 const consume=(name:string,sql:string)=>{
  hash.update(JSON.stringify(name)+'\n');
  if(!collection(db,name)){hash.update('absent\n');return;}
  let count=0;
  // Stream only fixed metadata in primary key order. No dispatch payload,
  // operation ID, credential or private text is included in the export.
  for(const row of db.prepare(sql).iterate()){
   hash.update(JSON.stringify(row)+'\n');count++;
  }
  hash.update(String(count)+'\n');
 };
 consume('pwce_invocation_custody',`SELECT invocation_id,idempotency_key,request_digest,request_sha256
  FROM pwce_invocation_custody ORDER BY invocation_id`);
 consume('pwce_invocation_observations',`SELECT invocation_id,sequence,evidence_sha256,sha256
  FROM pwce_invocation_observations ORDER BY invocation_id,sequence`);
 consume('canonical_dispatch_admissions',`SELECT invocation_id,principal_id,assistant_id,grant_id,idempotency_key,sha256
  FROM canonical_dispatch_admissions ORDER BY invocation_id`);
 consume('canonical_dispatch_claims','SELECT invocation_id,claimed_at FROM canonical_dispatch_claims ORDER BY invocation_id');
 consume('canonical_dispatch_results','SELECT invocation_id,sha256 FROM canonical_dispatch_results ORDER BY invocation_id');
 consume('canonical_dispatch_observations',`SELECT invocation_id,sequence,request_id,sha256
  FROM canonical_dispatch_observations ORDER BY invocation_id,sequence`);
 consume('object_action_receipts',`SELECT action_ref,scope_key,context_key,site_ref,capability,request_digest,review_ref,
  approval_ref,CASE WHEN state IN ('running','submitted') THEN 'outcomeUnknown' ELSE state END AS result
  FROM object_action_receipts ORDER BY action_ref`);
 consume('conversation_delivery_effects',`SELECT e.turn_id,e.kind,e.operation_id,e.owner,
  CASE WHEN e.state='pending' THEN 'unknown' ELSE e.state END AS result,
  s.actor_id,s.effective_user_id,s.assistant_id,s.conversation_id,s.request_id,s.request_digest,s.authority_digest,s.attempt
  FROM conversation_delivery_effects e LEFT JOIN conversation_submissions s ON s.turn_id=e.turn_id
  ORDER BY e.turn_id,e.kind,e.operation_id`);
 return hash.digest('hex');
}

function reminderRows(db:DatabaseSync){
 const entries=db.prepare(`SELECT id, owner, title, revision, delivery, done, acknowledged_at FROM personal_list_items
  WHERE delivery IS NOT NULL ORDER BY owner,id LIMIT 50001`).all();
 requireValue(entries.length<=50000);
 return entries.map(({id,owner,title,revision,delivery,done,acknowledged_at})=>({
  key:recoveryDigest([owner,id]),titleDigest:recoveryDigest(title),revision,delivery,done,acknowledgedAt:acknowledged_at
 }));
}

/** Kept with the independently current safety input. No reminder text, device
 * token, location, message body or authority is carried into a receipt. */
export function deliveryCurrency(db:DatabaseSync,safetySha256:string){
 const items=reminderRows(db);
 const commands=db.prepare(`SELECT owner,request_id,digest FROM personal_list_commands
  WHERE list='reminders' COLLATE NOCASE ORDER BY owner,request_id LIMIT 100001`).all();
 requireValue(commands.length<=100000);
 const rows=commands.map(row=>({owner:recoveryDigest(row.owner),requestId:row.request_id,digest:row.digest}));
 const value={kind:'lifestream.delivery-currency.v2',safetySha256,items,commands:rows,actionHistorySha256:actionHistory(db)};
 return {...value,sha256:recoveryDigest(value)};
}
export type DeliveryCurrency=ReturnType<typeof deliveryCurrency>;

export function reconcileDeliveries(db:Database,input:DeliveryCurrency,safetySha256:string){
 const {sha256,...state}=input;
 requireValue(state.kind==='lifestream.delivery-currency.v2'&&state.safetySha256===safetySha256&&
  sha256===recoveryDigest(state)&&Array.isArray(state.items)&&state.items.length<=50000&&
  Array.isArray(state.commands)&&state.commands.length<=100000);
 if(state.actionHistorySha256!==actionHistory(db.connection))
  throw Error('Current action history differs. A newer verified generation is required before recovery.');
 const byKey=new Map(state.items.map(row=>[row.key,row]));
 requireValue(byKey.size===state.items.length);
 const original=reminderRows(db.connection);
 const reminders={completed:0,held:0,resolved:0,laterItems:state.items.length-original.length};
 const {pendingObjects,uncertainTurns}=db.transaction(tx=>{
  const owners=new Map<string,string>();
  for(const row of tx.all<{owner:string}>('SELECT DISTINCT owner FROM personal_lists'))owners.set(recoveryDigest(row.owner),row.owner);
  const ids=new Map(tx.all<{owner:string;id:string}>('SELECT owner,id FROM personal_list_items WHERE delivery IS NOT NULL')
    .map(row=>[recoveryDigest([row.owner,row.id]),row]));
  for(const item of original){
   const live=byKey.get(item.key),id=ids.get(item.key);
   // We cannot recover a replacement title from content-free safety data.
   // A newer export is required for that case.
   requireValue(id&&live&&live.titleDigest===item.titleDigest&&count(live.revision)&&
    Number(live.revision)>=Number(item.revision)&&stamp(live.acknowledgedAt)&&
    [0,1].includes(Number(live.done))&&['acknowledged','pending','delivered','cancelled','inactive'].includes(String(live.delivery)));
   const completed=live.delivery==='acknowledged',cancelled=live.delivery==='cancelled';
   if(completed)requireValue(live.done===1&&live.acknowledgedAt!==null);
   if(live.revision===item.revision&&['cancelled','acknowledged'].includes(String(item.delivery)))
    requireValue(live.delivery===item.delivery&&live.done===item.done);
   const terminal=completed||cancelled;
   if(completed)reminders.completed++;
   if(terminal)reminders.resolved++;else reminders.held++;
   tx.run(`UPDATE personal_list_items SET revision=?,done=?,delivery=?,acknowledged_at=?,
    eligible=0,seen_home_at=NULL,target_endpoint=NULL,delivered_to=NULL,
    trigger_kind=CASE WHEN ? THEN trigger_kind ELSE NULL END,
    due_at=CASE WHEN ? THEN due_at ELSE NULL END,cue=CASE WHEN ? THEN cue ELSE NULL END WHERE owner=? AND id=?`,
    live.revision,live.done,terminal?live.delivery:'inactive',completed?live.acknowledgedAt:null,
    +terminal,+terminal,+terminal,id.owner,id.id);
  }
  const seen=new Set<string>();
  for(const row of state.commands){
   const owner=owners.get(row.owner),key=recoveryDigest([row.owner,row.requestId]);
   requireValue(!seen.has(key)&&ref(row.requestId)&&typeof row.digest==='string'&&/^[a-f0-9]{64}$/.test(row.digest));
   seen.add(key);
   if(!owner)continue;
   const old=tx.get<{digest:string;list:string}>('SELECT digest,list FROM personal_list_commands WHERE owner=? AND request_id=?',owner,row.requestId);
   if(old)requireValue(old.digest===row.digest&&old.list.toLowerCase()==='reminders');
   else tx.run("INSERT INTO personal_list_commands VALUES(?,?,?,'reminders')",owner,row.requestId,row.digest);
  }
  for(const command of tx.all<{owner:string;request_id:string}>("SELECT owner,request_id FROM personal_list_commands WHERE list='reminders' COLLATE NOCASE"))
   requireValue(seen.has(recoveryDigest([recoveryDigest(command.owner),command.request_id])));
  tx.run('UPDATE reminder_devices SET token=NULL,revision=revision+1 WHERE token IS NOT NULL');
  tx.run("UPDATE reminder_targets SET lease=NULL,lease_until=0,push_state=CASE WHEN push_state='waiting' THEN 'unavailable' ELSE push_state END");
  let pendingObjects=0,uncertainTurns=0;
  if(collection(db.connection,'object_action_receipts')){
   tx.run("UPDATE object_action_receipts SET state='outcomeUnknown',revision=revision+1 WHERE state IN ('running','submitted')");
   tx.run("UPDATE object_action_receipts SET state='expired',revision=revision+1 WHERE state='review'");
   pendingObjects=tx.get<{n:number}>("SELECT count(*) n FROM object_action_receipts WHERE state='outcomeUnknown'")!.n;
  }
  if(collection(db.connection,'conversation_submissions')){
   tx.run("UPDATE conversation_delivery_effects SET state='unknown' WHERE state='pending'");
   tx.run(`UPDATE conversation_submissions SET state=CASE WHEN disposition='pending' THEN 'interrupted' ELSE state END,
    disposition=CASE WHEN disposition='pending' THEN 'unknown' ELSE disposition END,
    effect=CASE WHEN effect='pending' THEN 'unknown' ELSE effect END,
    audio_delivery=CASE WHEN audio_delivery='started' THEN 'interrupted' ELSE audio_delivery END,
    revision=revision+1 WHERE disposition='pending' OR audio_delivery='started' OR effect='pending'`);
   uncertainTurns=tx.get<{n:number}>("SELECT count(*) n FROM conversation_submissions WHERE disposition='unknown'")!.n;
  }
  tx.run('UPDATE desktop_viewers SET revoked=1');
  return {pendingObjects,uncertainTurns};
 });
 const desktops=new DesktopSessionStore(db);
 const groups=db.connection.prepare('SELECT installation_id,resource_group_id FROM desktop_sessions').all();
 for(const row of groups){
  const before=desktops.group(String(row.installation_id),String(row.resource_group_id));
  requireValue(before);
  const previous=before.session;
  if(!previous.owner&&previous.state==='recoveryRequired')continue;
  const updatedAt=new Date(Math.max(Date.parse(previous.updatedAt),Date.now())).toISOString();
  desktops.commit({before,source:before,type:'authorizationRevoked',retireAll:true,
    session:{...previous,state:'recoveryRequired',owner:null,controlEpoch:previous.controlEpoch+1,
     ownershipRevision:previous.ownershipRevision+1,updatedAt}});
 }
 return {reminders,pendingObjects,uncertainTurns,desktopSessionsHeld:groups.length,actionHistory:'matched' as const,automaticResend:false as const};
}
