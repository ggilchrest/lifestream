// Minimal same-tab pending markers. These opaque IDs and digests grant no
// authority, contain no settings/request bodies, and never permit replay.
export const initiativePendingStorageKey='lifestream.daily.initiative.pending.v1';
const scopeFields=['principalId','effectiveUserId','assistantId','relationshipId'];
const descriptorFields=[...scopeFields,'idempotencyKey','operation','requestDigest'];
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v);
const exact=(v,keys)=>v!==null&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const valid=d=>exact(d,descriptorFields)&&scopeFields.every(k=>uuid(d[k]))&&d.principalId===d.effectiveUserId&&typeof d.idempotencyKey==='string'&&d.idempotencyKey.length>=1&&d.idempotencyKey.length<=200&&['draft','activate','rollback'].includes(d.operation)&&typeof d.requestDigest==='string'&&/^[a-f0-9]{64}$/.test(d.requestDigest);
export const canonicalInitiativeRequest=v=>Array.isArray(v)?'['+v.map(canonicalInitiativeRequest).join(',')+']':v!==null&&typeof v==='object'?'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonicalInitiativeRequest(v[k])).join(',')+'}':JSON.stringify(v);
export async function describePendingInitiativeOperation(owner,request,crypto=globalThis.crypto){
 const requestDigest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(canonicalInitiativeRequest(request)))),b=>b.toString(16).padStart(2,'0')).join('');
 const d={principalId:owner.principalId,effectiveUserId:owner.effectiveUserId,assistantId:owner.assistantId,relationshipId:owner.relationship.id,idempotencyKey:request.idempotencyKey,operation:request.operation,requestDigest};
 if(!valid(d))throw Error('Invalid pending operation descriptor');return d;
}
const sameScope=(d,o)=>d.principalId===o.principalId&&d.effectiveUserId===o.effectiveUserId&&d.assistantId===o.assistantId&&d.relationshipId===o.relationship.id;
export function createInitiativePendingLedger(storage){
 let readFailure=false,writeFailure=false;
 const read=()=>{try{const text=storage().getItem(initiativePendingStorageKey);if(text===null){readFailure=false;return [];}if(typeof text!=='string'||text.length>32768||new TextEncoder().encode(text).byteLength>32768)throw Error('Pending marker bounds');const v=JSON.parse(text);if(!exact(v,['schemaVersion','entries'])||v.schemaVersion!=='1.0.0'||!Array.isArray(v.entries)||v.entries.length>32||!v.entries.every(valid)||new Set(v.entries.map(d=>d.idempotencyKey)).size!==v.entries.length)throw Error('Invalid pending markers');readFailure=false;return v.entries;}catch{readFailure=true;throw Error('Pending operation storage unavailable');}};
 const write=entries=>{try{const text=JSON.stringify({schemaVersion:'1.0.0',entries});if(new TextEncoder().encode(text).byteLength>32768)throw Error('Pending marker bounds');storage().setItem(initiativePendingStorageKey,text);if(storage().getItem(initiativePendingStorageKey)!==text)throw Error('Pending marker not preserved');readFailure=writeFailure=false;}catch{writeFailure=true;throw Error('Pending operation storage unavailable');}};
 return {
  get storageFailure(){return readFailure||writeFailure;},
  blocked(owner){try{const entries=read();return readFailure||writeFailure||entries.some(d=>sameScope(d,owner));}catch{return true;}},
  pending(owner){try{return read().filter(d=>sameScope(d,owner));}catch{return null;}},
  reserve(d){if(!valid(d))throw Error('Invalid pending marker');const entries=read();if(entries.length>=32||entries.some(v=>v.idempotencyKey===d.idempotencyKey||scopeFields.every(k=>v[k]===d[k])))throw Error('Unresolved pending operation');write([...entries,d]);},
  remove(d){const entries=read();const i=entries.findIndex(v=>descriptorFields.every(k=>v[k]===d[k]));if(i<0)throw Error('Pending marker missing');write(entries.filter((_,index)=>index!==i));},
  inspect(){return read().map(d=>({...d}));}
 };
}
