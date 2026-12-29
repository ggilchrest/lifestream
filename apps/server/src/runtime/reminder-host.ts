import {dispatchPhone,phoneDestinations,type ReminderPush} from './reminder-device.ts';
import type { Database } from '@lifestream/storage-sqlite';
import type { PwceContextSession } from '@lifestream/providers-pwce';
import type { ListItem } from './personal-lists.ts';
import { reminderSurface } from './list-surface.ts';

export type Presence = {
  place: string;
  home?: 'home' | 'away';
  observed: number;
  expiresAt?: number;
  current: () => boolean;
};
/** The composition supplies the published property and its opaque zone/value mapping. */
export async function personPlace(
  session: PwceContextSession,
  person: string,
  site: string,
  property: string,
  zones: ReadonlyMap<string, string>,
  maxAgeMs: number,
  now: () => number,
  signal?: AbortSignal,
  homeStates: Readonly<Record<string, 'home' | 'away'>> = {},
): Promise<Presence | undefined> {
  const read = await session.queryContext(
    { mode: 'current', externalEntityId: person, property, maxAgeMs, allowStale: false },
    signal,
  );
  const matches = read.value.items.filter(
    (i) => i.subjectRef === site + '::' + person && i.siteRef === site && i.property === property,
  );
  const item = matches[0];
  if (
    read.value.hasMore ||
    matches.length !== 1 ||
    read.value.items.length !== 1 ||
    !item ||
    item.knowledgeState !== 'current' ||
    item.freshnessAccepted === false ||
    item.freshnessState !== 'current' ||
    typeof item.freshnessMs !== 'number' ||
    !Number.isSafeInteger(item.freshnessMs) || item.freshnessMs <= 0 ||
    !Number.isSafeInteger(maxAgeMs) || maxAgeMs <= 0 ||
    item.contradictions?.length ||
    typeof item.value !== 'string'
  )
    return;
  const place = zones.get(item.value),
    observed = Date.parse(item.eventTime ?? '');
  // Source and caller ages are inclusive. Authority, cache and valid-until
  // bounds are exclusive, including for a previously qualified cached item.
  const expiresAt = Math.min(
    observed + Math.min(maxAgeMs, item.freshnessMs) + 1,
    Date.parse(read.expiresAt),
    item.validUntil === undefined ? Infinity : Date.parse(item.validUntil),
  );
  const current = () => {
    const time = now();
    return !signal?.aborted && read.isCurrent() && observed <= time && time < expiresAt;
  };
  if (place && current())
    return {
      place,
      observed,
      expiresAt,
      current,
      ...(Object.hasOwn(homeStates, item.value) ? { home: homeStates[item.value]! } : {}),
    };
}

export type ReminderEndpoint = {
  phone?:boolean;
  id: string;
  place?: string;
  personal: boolean;
  fallback: boolean;
  disclosure: () => 'private' | 'generic' | 'denied';
  // Render idempotently by key and return true only after display. Adapters recheck
  // the fence immediately before display, including when reconnecting or retrying.
  present: (
    key: string,
    surface: ReturnType<typeof reminderSurface>,
    current: () => boolean,
  ) => Promise<boolean>;
};
export type ReminderHostPorts = {
  now: () => number;
  phonePush?: ReminderPush|undefined;
  presence: (owner: string, signal: AbortSignal) => Promise<Presence | undefined>;
  endpoints: (owner: string) => readonly ReminderEndpoint[];
  close?: () => void;
};
type Pending = ListItem & {
  owner: string;
  eligible: number;
  seen_home_at: number | null;
  target_endpoint: string | null;
};

// Even injected standalone sources must supply a real observation time. Keep
// checking the original lease, including while a renderer is awaiting a reply.
function qualify(value:Presence|undefined,now:()=>number):Presence|undefined {
  if (!value) return;
  const {place,observed,expiresAt,home}=value;
  if (!Number.isSafeInteger(observed) || observed<0 || typeof place!=='string' || !place.trim() ||
      home!==undefined && home!=='home' && home!=='away' ||
      expiresAt!==undefined && (!Number.isSafeInteger(expiresAt) || expiresAt<=observed)) return;
  const current=()=>{
    try{
      const at=now();
      return observed<=at && (expiresAt===undefined||at<expiresAt) &&
        value.observed===observed && value.place===place && value.home===home &&
        value.expiresAt===expiresAt && value.current()===true;
    } catch { return false; }
  };
  return current()?{...value,current}:undefined;
}

// One endpoint can be reported by multiple adapters. Discard conflicting
// bindings instead of choosing a more permissive policy by iteration order.
function distinctEndpoints(endpoints:readonly ReminderEndpoint[]) {
  const unique=new Map<string,ReminderEndpoint|null>();
  for (const endpoint of endpoints) {
    if (!endpoint.id) continue;
    const earlier=unique.get(endpoint.id);
    if (earlier===undefined) unique.set(endpoint.id,endpoint);
    else if (earlier && (earlier.place!==endpoint.place || earlier.personal!==endpoint.personal ||
      !!earlier.phone!==!!endpoint.phone || earlier.fallback!==endpoint.fallback ||
      earlier.disclosure()!==endpoint.disclosure())) unique.set(endpoint.id,null);
  }
  return [...unique.values()].filter((v):v is ReminderEndpoint=>v!==null);
}

// Use the same selection for direct rendering, a polled card and its receipt.
// Multiple equally likely walls never confer permission to broadcast. Explicit
// fallbacks and personal phones retain their independent delivery paths.
function destinations(endpoints: readonly ReminderEndpoint[], trigger: string | null, presence?: Presence) {
  const place = presence?.current() ? presence.place : undefined;
  const possible = distinctEndpoints(endpoints).filter(e => e.disclosure() !== 'denied');
  const walls = possible.filter(e => !e.phone);
  const preferred = walls.filter(e => trigger === 'departure' ? e.personal : !!place && e.place === place);
  const selected = preferred.length === 1 ? preferred : walls.filter(e => e.fallback);
  return [...selected, ...possible.filter(e => e.phone)].map(endpoint => ({
    endpoint,
    locationRequired: !endpoint.phone && trigger !== 'departure' && preferred.length === 1 && preferred.includes(endpoint),
  }));
}

export class ReminderHost {
  private reads = new Map<string, Promise<Presence | undefined>>();
  private timer?: ReturnType<typeof setInterval>;
  private controller = new AbortController();
  private afterRow = 0;
  private pushing:Promise<void>|undefined;
  private running: Promise<void> | undefined;
  private db: Database;
  private ports: ReminderHostPorts;
  constructor(db: Database, ports: ReminderHostPorts) {
    this.db = db;
    this.ports = ports;
  }
  start() {
    this.timer ??= setInterval(() => void this.tick().catch(() => {}), 1000);
    this.timer.unref();
  }
  close() {
    clearInterval(this.timer);
    this.controller.abort();
    this.ports.close?.();
  }
  tick() {
    if(this.ports.phonePush && !this.pushing && !this.controller.signal.aborted){
      this.pushing=dispatchPhone(this.db,this.ports.phonePush,this.ports.now,this.controller.signal)
        .catch(()=>{}).finally(()=>{this.pushing=undefined;});
    }
    this.running ??= this.scan().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }
  private presence(owner: string): Promise<Presence | undefined> {
    const running = this.reads.get(owner);
    if (running) return running;
    const stop = this.controller.signal;
    if (stop.aborted) return Promise.resolve(undefined);
    const deadline = new AbortController();
    const signal = AbortSignal.any([stop, deadline.signal]);
    const timer = setTimeout(() => deadline.abort(), 3000);
    const unavailable = new Promise<undefined>(resolve => {
      signal.addEventListener('abort', () => resolve(undefined), {once:true});
    });
    const read = Promise.race([
      Promise.resolve().then(() => this.ports.presence(owner, signal))
        .then(value=>signal.aborted?undefined:qualify(value,this.ports.now)).catch(() => undefined),
      unavailable,
    ]).finally(() => {
      clearTimeout(timer);
      this.reads.delete(owner);
    });
    this.reads.set(owner, read);
    return read;
  }

  // Query once per owner outside SQLite. A target row alone is never a live
  // decision. The returned function rechecks the lease at use, synchronously.
  async displayDeadline(owner: string, endpointId: string) {
    const pending = this.db.connection.prepare(
      `SELECT 1 FROM reminder_targets t JOIN personal_list_items i
         ON i.owner=t.owner AND i.id=t.item AND i.revision=t.revision
       WHERE t.owner=? AND t.endpoint=? AND i.delivery IN ('pending','delivered') AND i.done=0 LIMIT 1`
    ).get(owner, endpointId);
    if (!pending) return () => 0;
    const presence = await this.presence(owner);
    return (trigger: string | null) => {
      if (this.controller.signal.aborted) return 0;
      const route = destinations(this.ports.endpoints(owner),trigger,presence)
        .find(d => !d.endpoint.phone && d.endpoint.id === endpointId);
      if (!route) return 0;
      return route.locationRequired ? presence?.expiresAt ?? Infinity : Infinity;
    };
  }

  private async scan() {
    const { signal } = this.controller;
    if (signal.aborted) return;
    const rows = this.db.connection
      .prepare(
        "SELECT rowid,* FROM personal_list_items WHERE rowid>? AND delivery IN ('pending','delivered') AND done=0 AND (due_at IS NULL OR due_at<=?) ORDER BY rowid LIMIT 32",
      )
      .all(this.afterRow, this.ports.now()) as unknown as (Pending & { rowid: number })[];
    this.afterRow = rows.length === 32 ? rows[31]!.rowid : 0;
    const byOwner = new Map<string,Pending[]>();
    for (const item of rows) {
      const group = byOwner.get(item.owner) ?? [];
      group.push(item);
      byOwner.set(item.owner, group);
    }
    // A slow or disconnected site must not delay every other owner on this page.
    await Promise.all([...byOwner].map(async ([owner, items]) => {
      const location = await this.presence(owner);
      for (const item of items) {
        if (signal.aborted) return;
        try { await this.route(item, signal, location); }
        catch { /* Leave the current revision eligible for bounded retry. */ }
      }
    }));
  }
  private async route(item: Pending, signal: AbortSignal, presence: Presence | undefined) {
    if (signal.aborted) return;
    const place = presence?.current() ? presence.place : undefined;
    const update = (set: string, ...args: (string | number)[]) =>
      this.db.connection
        .prepare(
          'UPDATE personal_list_items SET ' +
            set +
            " WHERE id=? AND revision=? AND delivery='pending' AND done=0",
        )
        .run(...args, item.id, item.revision).changes === 1;
    if (!item.eligible) {
      if (item.trigger_kind === 'departure' && place && presence?.home === 'home') {
        update('seen_home_at=MAX(COALESCE(seen_home_at,0),?)', presence.observed);
        return;
      }
      if (
        item.trigger_kind === 'departure' &&
        (!place ||
          presence?.home !== 'away' ||
          item.seen_home_at === null ||
          presence!.observed <= item.seen_home_at)
      )
        return;
      if (item.trigger_kind === 'place' && place !== item.cue) return;
      if (!update('eligible=1')) return;
    }
    const routes=destinations(this.ports.endpoints(item.owner),item.trigger_kind,presence);
    const key=item.id+'/'+item.revision;
    const active=()=>!signal.aborted && !!this.db.connection.prepare(
      "SELECT 1 FROM personal_list_items WHERE id=? AND owner=? AND revision=? AND delivery IN ('pending','delivered') AND done=0"
    ).get(item.id,item.owner,item.revision);
    if(!active())return;
    const phones=phoneDestinations(this.db,item.owner);
    this.db.transaction(tx=>{
      for(const phone of phones)tx.run(`INSERT INTO reminder_targets(item,revision,owner,endpoint,device_revision) VALUES(?,?,?,?,?)
        ON CONFLICT(item,revision,endpoint) DO UPDATE SET device_revision=excluded.device_revision,
        push_state='waiting',attempts=0,next_attempt=0 WHERE device_revision IS NOT excluded.device_revision`,
        item.id,item.revision,item.owner,phone.endpoint,phone.revision);
      for(const {endpoint:dst} of routes)tx.run('INSERT OR IGNORE INTO reminder_targets(item,revision,owner,endpoint) VALUES(?,?,?,?)',item.id,item.revision,item.owner,dst.id);
    });
    for(const {endpoint,locationRequired} of routes){
      const disclosure=endpoint.disclosure();
      const current=()=>active() && disclosure!=='denied' && endpoint.disclosure()===disclosure &&
        (!locationRequired || (!!presence?.current() && endpoint.place === presence.place)) &&
        destinations(this.ports.endpoints(item.owner),item.trigger_kind,presence).some(d=>d.endpoint.id===endpoint.id);
      if(disclosure==='denied'||!current())continue;
      if(!this.db.connection.prepare('SELECT 1 FROM reminder_targets WHERE item=? AND revision=? AND endpoint=? AND shown_at IS NULL').get(item.id,item.revision,endpoint.id))continue;
      if(await endpoint.present(key,reminderSurface(item,disclosure),current) && current()){
        this.db.transaction(tx=>{
          tx.run('UPDATE reminder_targets SET shown_at=COALESCE(shown_at,?) WHERE item=? AND revision=? AND endpoint=?',this.ports.now(),item.id,item.revision,endpoint.id);
          tx.run("UPDATE personal_list_items SET delivery='delivered',delivered_at=COALESCE(delivered_at,?),delivered_to=COALESCE(delivered_to,?) WHERE owner=? AND id=? AND revision=? AND delivery='pending' AND done=0",this.ports.now(),endpoint.id,item.owner,item.id,item.revision);
        });
      }
    }
  }
}
