import type { Database } from '@lifestream/storage-sqlite';
import { reminderSurface } from './list-surface.ts';
import type { ListItem } from './personal-lists.ts';
import type { ReminderEndpoint } from './reminder-host.ts';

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
  poll(db: Database, b: DisplayBinding, policy: () => Disclosure, action:DisplayAction) {
    const disclosure=policy(),now=this.now();
    if(disclosure==='denied'||(action.dismiss && disclosure!=='private'))throw Error('Display unavailable.');
    // Reachability follows the authenticated session. Multiple tabs share one entry.
    for(const [id,c] of this.connections)if(c.expires<=now)this.connections.delete(id);
    this.connections.set(action.holder.split('/')[0]!,{phone:action.phone===true,binding:b,expires:now+6000,policy});
    return db.transaction(tx=>{
      const key=action.shown??action.dismiss;
      if(key){
        const [id,raw]=key.split('/'),revision=Number(raw);
        const target=tx.get<{shown_at:number|null;lease:string|null;lease_until:number}>(
          'SELECT shown_at,lease,lease_until FROM reminder_targets WHERE owner=? AND endpoint=? AND item=? AND revision=?',
          b.owner,b.endpointId,id!,revision);
        if(target && action.dismiss){
          tx.run("UPDATE personal_list_items SET delivery='acknowledged',acknowledged_at=? WHERE owner=? AND id=? AND revision=? AND done=0 AND delivery IN ('pending','delivered')",now,b.owner,id!,revision);
        }else if(target && target.lease===action.holder && target.lease_until>now && action.shown){
          const open=tx.get("SELECT 1 FROM personal_list_items WHERE owner=? AND id=? AND revision=? AND delivery IN ('pending','delivered') AND done=0",b.owner,id!,revision);
          if(open && target.shown_at===null){
            tx.run('UPDATE reminder_targets SET shown_at=? WHERE item=? AND revision=? AND endpoint=? AND shown_at IS NULL',now,id!,revision,b.endpointId);
            tx.run("UPDATE personal_list_items SET delivery='delivered',delivered_at=?,delivered_to=? WHERE owner=? AND id=? AND revision=? AND delivery='pending'",now,b.endpointId,b.owner,id!,revision);
          }
        }
      }
      const rows=tx.all<ListItem & {shown_at:number|null;lease:string|null;lease_until:number}>(
        `SELECT i.*, t.shown_at,t.lease,t.lease_until FROM reminder_targets t JOIN personal_list_items i
         ON i.id=t.item AND i.revision=t.revision AND i.owner=t.owner
         WHERE t.owner=? AND t.endpoint=? AND i.delivery IN ('pending','delivered') AND i.done=0 ORDER BY t.rowid`,b.owner,b.endpointId);
      const cards=rows.flatMap(item=>{
        if(item.lease && item.lease!==action.holder && item.lease_until>now)return [];
        tx.run('UPDATE reminder_targets SET lease=?,lease_until=? WHERE item=? AND revision=? AND endpoint=?',action.holder,now+6000,item.id,item.revision,b.endpointId);
        return [{key:item.id+'/'+item.revision,disclosure,delivered:item.shown_at!==null,surface:reminderSurface(item,action.phone?'generic':disclosure)}];
      });
      return {version:1,cards,activeKeys:rows.map(i=>i.id+'/'+i.revision)};
    });
  }
}
