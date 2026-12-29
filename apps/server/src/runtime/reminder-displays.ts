import type { Database } from '@lifestream/storage-sqlite';
import { reminderSurface } from './list-surface.ts';
import type { Command, ListItem } from './personal-lists.ts';
import type { ReminderEndpoint, ReminderHost } from './reminder-host.ts';

export type DisplayBinding = {
  owner: string;
  assistantId: string;
  endpointId: string;
  place: string;
  personal: boolean;
  privateOnly?: boolean;
  fallback: boolean;
};
type Disclosure = 'generic' | 'private' | 'denied';
type Connection = { phone:boolean; binding: DisplayBinding; expires: number; policy: () => Disclosure };
export type DisplayAction={phone?:boolean;holder:string;shown?:string|undefined;dismiss?:string|undefined};

/** Only an authenticated poll of the configured logical endpoint establishes reachability. */
export class ReminderDisplays {
  private connections = new Map<string, Connection>();

  private bindings: readonly DisplayBinding[];
  private now: () => number;
  constructor(bindings: readonly DisplayBinding[], now = Date.now) {
    this.bindings = structuredClone(bindings);
    this.now = now;
    if (
      bindings.length > 128 ||
      new Set(bindings.map((b) => b.endpointId)).size !== bindings.length ||
      bindings.some(
        (b) =>
          ![b.owner, b.assistantId, b.endpointId, b.place].every(
            (x) => typeof x === 'string' && x.length > 0 && x.length <= 256,
          ) ||
          typeof b.personal !== 'boolean' ||
          (b.privateOnly !== undefined && typeof b.privateOnly !== 'boolean') ||
          typeof b.fallback !== 'boolean',
      )
    )
      throw Error('Invalid reminder display binding.');
  }
  binding(owner: string, id: string) {
    return this.bindings.find((b) => b.owner === owner && b.endpointId === id);
  }
  endpoints(owner: string): ReminderEndpoint[] {
    const devices = new Map<string, Connection[]>();
    for (const [holder, connection] of this.connections) {
      if (connection.expires <= this.now()) {
        this.connections.delete(holder);
        continue;
      }
      if (connection.binding.owner !== owner) continue;
      const id = connection.binding.endpointId;
      const sessions = devices.get(id) ?? [];
      sessions.push(connection);
      devices.set(id, sessions);
    }
    return Array.from(devices, ([id, sessions]) => {
      const binding = sessions[0]!.binding;
      const disclosure = (): Disclosure => {
        const modes = sessions.filter(c => c.expires > this.now()).map(c => c.policy());
        return modes.includes('private') ? 'private' : modes.includes('generic') ? 'generic' : 'denied';
      };
      return { id, phone:sessions.some(c=>c.phone), place: binding.place, personal: binding.personal, fallback: binding.fallback,
        disclosure, present: async () => false };
    });
  }
  /** Resolve current presence outside the transaction. The returned guard is
   * synchronous and re-reads the exact holder and item at the mutation boundary. */
  async actionGuard(db: Database, host:ReminderHost,
    viewer:{sessionId:string;owner:string;assistantId:string;clientId:string;surfaceId:string},command:Command) {
    if ((command.kind!=='done' && command.kind!=='snooze') ||
        command.kind==='snooze' && command.value!=='10' || !command.revision ||
        viewer.surfaceId!=='reminder-'+command.target+'-'+command.revision) return;
    const {target,revision}=command;
    const first=this.connections.get(viewer.sessionId);
    if (!first || first.phone || first.binding.owner!==viewer.owner ||
        first.binding.assistantId!==viewer.assistantId || first.expires<=this.now() || first.policy()!=='private') return;
    const endpoint=first.binding.endpointId;
    const deadline=await host.displayDeadline(viewer.owner,endpoint);
    return ()=>{
      const now=this.now(),connection=this.connections.get(viewer.sessionId);
      if (!connection || connection.phone || connection.binding.endpointId!==endpoint ||
          connection.binding.owner!==viewer.owner || connection.binding.assistantId!==viewer.assistantId ||
          connection.expires<=now || connection.policy()!=='private') return false;
      const row=db.connection.prepare(
        `SELECT i.trigger_kind FROM reminder_targets t JOIN personal_list_items i
           ON t.owner=i.owner AND t.item=i.id AND t.revision=i.revision
         WHERE t.owner=? AND t.item=? AND t.revision=? AND t.endpoint=? AND t.lease=? AND t.lease_until>?
           AND t.shown_at IS NOT NULL AND i.done=0 AND i.delivery='delivered'`
      ).get(viewer.owner,target,revision,endpoint,viewer.sessionId+'/'+viewer.clientId,now);
      return !!row && deadline(row.trigger_kind as string|null)>now;
    };
  }
  async poll(db: Database, b: DisplayBinding, policy: () => Disclosure, action:DisplayAction, host: ReminderHost) {
    const allowed = () => {
      const scope = policy();
      if (scope === 'denied' || (action.dismiss && scope !== 'private')) throw Error('Display unavailable.');
      return scope;
    };
    allowed();
    const session = action.holder.split('/')[0]!;
    const now = this.now();
    for (const [id,c] of this.connections) if (c.expires <= now) this.connections.delete(id);
    const connection = { phone: action.phone === true, binding:b, expires:now+6000, policy };
    this.connections.set(session, connection);
    const deadline = action.phone ? () => Infinity : await host.displayDeadline(b.owner,b.endpointId);
    const disclosure=allowed(), at=this.now();
    if (this.connections.get(session)!==connection || at>=connection.expires) {
      return {version:1,cards:[],activeKeys:[],leaseMs:0};
    }
    return db.transaction(tx=>{
      const rows=tx.all<ListItem & {shown_at:number|null;lease:string|null;lease_until:number}>(
        `SELECT i.*, t.shown_at,t.lease,t.lease_until FROM reminder_targets t JOIN personal_list_items i
         ON i.id=t.item AND i.revision=t.revision AND i.owner=t.owner
         WHERE t.owner=? AND t.endpoint=? AND i.delivery IN ('pending','delivered') AND i.done=0 ORDER BY t.rowid`,b.owner,b.endpointId);
      const activeKeys:string[]=[];
      let expiry=connection.expires;
      const cards=rows.flatMap(item=>{
        const key=item.id+'/'+item.revision;
        const until=Math.min(connection.expires,deadline(item.trigger_kind));
        if (!(until>at)) {
          if (item.lease) tx.run('UPDATE reminder_targets SET lease=NULL,lease_until=0 WHERE item=? AND revision=? AND endpoint=?',item.id,item.revision,b.endpointId);
          return [];
        }
        const holder=item.lease===action.holder && item.lease_until>at;
        if (action.dismiss===key && (action.phone || holder)) {
          tx.run("UPDATE personal_list_items SET delivery='acknowledged',acknowledged_at=? WHERE owner=? AND id=? AND revision=? AND done=0 AND delivery IN ('pending','delivered')",at,b.owner,item.id,item.revision);
          tx.run('UPDATE reminder_targets SET lease=NULL,lease_until=0 WHERE owner=? AND item=? AND revision=?',b.owner,item.id,item.revision);
          return [];
        }
        activeKeys.push(key);
        if (item.lease && item.lease!==action.holder && item.lease_until>at) return [];
        let delivered=item.shown_at!==null;
        if (action.shown===key && holder && !delivered) {
          tx.run('UPDATE reminder_targets SET shown_at=? WHERE item=? AND revision=? AND endpoint=? AND shown_at IS NULL',at,item.id,item.revision,b.endpointId);
          tx.run("UPDATE personal_list_items SET delivery='delivered',delivered_at=?,delivered_to=? WHERE owner=? AND id=? AND revision=? AND delivery='pending'",at,b.endpointId,b.owner,item.id,item.revision);
          delivered=true;
        }
        tx.run('UPDATE reminder_targets SET lease=?,lease_until=? WHERE item=? AND revision=? AND endpoint=?',action.holder,until,item.id,item.revision,b.endpointId);
        expiry=Math.min(expiry,until);
        return [{key,disclosure,delivered,surface:reminderSurface(item,action.phone?'generic':disclosure)}];
      });
      return {version:1,cards,activeKeys,...(action.phone?{}:{leaseMs:expiry-at})};
    });
  }
}
