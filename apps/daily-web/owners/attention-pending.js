// Same-tab uncertainty fence only. Not an authority, settings store, or replay
// queue. Clearing browser storage/new tabs cannot recover this local descriptor.
const storageKey='lifestream.daily.attention.pending.v1';
const family=['principalId','effectiveUserId','sessionId','assistantId','relationshipId'];
const names=[...family,'endpointId','endpointRevision','sessionRevision'];
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const identity=o=>Object.fromEntries(names.map(k=>[k,k==='relationshipId'?o.relationship.id:o[k]]));
const matches=(a,b,keys=names)=>keys.every(k=>a[k]===b[k]);
const valid=v=>v&&Object.keys(v).sort().join(',')==='assistantId,effectiveUserId,endpointId,endpointRevision,idempotencyKey,mode,principalId,relationshipId,sessionId,sessionRevision'&&[...family,'endpointId'].every(k=>uuid(v[k]))&&['endpointRevision','sessionRevision'].every(k=>Number.isSafeInteger(v[k])&&v[k]>=0)&&uuid(v.idempotencyKey)&&['quiet','clear'].includes(v.mode)&&v.principalId===v.effectiveUserId;
export function createAttentionPending(storage){
 const read=()=>{const raw=storage.getItem(storageKey);if(raw===null)return [];if(typeof raw!=='string'||raw.length>32768||new TextEncoder().encode(raw).byteLength>32768)throw Error('Attention storage unavailable');const rows=JSON.parse(raw);if(!Array.isArray(rows)||rows.length>32||!rows.every(valid)||new Set(rows.map(r=>JSON.stringify(family.map(k=>r[k])))).size!==rows.length)throw Error('Invalid attention storage');return rows;};
 const write=rows=>{const raw=JSON.stringify(rows);if(rows.length>32||new TextEncoder().encode(raw).byteLength>32768)throw Error('Attention storage full');storage.setItem(storageKey,raw);if(storage.getItem(storageKey)!==raw)throw Error('Attention storage write not confirmed');};
 return {
  get(o){return read().find(r=>matches(r,identity(o)))??null;},
  hasFamily(o){return read().some(r=>matches(r,identity(o),family));},
  reserve(o,mode,idempotencyKey){const id=identity(o),rows=read();if(rows.some(r=>matches(r,id,family)))throw Error('Attention change unresolved');const row={...id,mode,idempotencyKey};if(!valid(row))throw Error('Invalid attention descriptor');write([...rows,row]);return row;},
  clear(o,idempotencyKey){const id=identity(o),rows=read();if(!rows.some(r=>matches(r,id)&&r.idempotencyKey===idempotencyKey))throw Error('Attention descriptor changed');write(rows.filter(r=>!(matches(r,id)&&r.idempotencyKey===idempotencyKey)));}
 };
}
