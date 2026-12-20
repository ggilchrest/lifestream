// Visual preferences only. The presentation owner must authorize the current
// catalog/model/profile before binding. No session, permission or selection data.
const booleans=['hair','collision','soft'],intensities=['hairIntensity','collisionIntensity','softIntensity'];
const fields=[...booleans,...intensities];
const plain=v=>v&&Object.getPrototypeOf(v)===Object.prototype;
const data=(v,k)=>{const d=Object.getOwnPropertyDescriptor(v,k);if(!d||!Object.hasOwn(d,'value'))throw Error('Invalid physics preference');return d.value;};
const exact=(v,keys)=>plain(v)&&Reflect.ownKeys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
export const defaultPhysicsSettings=()=>({hair:true,hairIntensity:1,collision:true,collisionIntensity:1,soft:true,softIntensity:1});
export function checkedPhysicsSettings(value,{partial=false}={}){
 try{if(!plain(value)||Reflect.ownKeys(value).some(k=>!fields.includes(k))||!partial&&!exact(value,fields))return null;const out={};
  for(const key of Reflect.ownKeys(value)){const v=data(value,key);if(booleans.includes(key)?typeof v!=='boolean':typeof v!=='number'||!Number.isFinite(v)||v<0||v>2)return null;out[key]=v;}return out;
 }catch{return null;}
}
const scopeKeys=['actorId','effectiveUserId','endpointRef','packageId','packageDigest','modelDigest','profileDigest'];
const uuid=v=>typeof v==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(v),digest=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
export function physicsPreferenceScope(value){
 try{if(!exact(value,scopeKeys))return null;const v=Object.fromEntries(scopeKeys.map(k=>[k,data(value,k)]));if(!['actorId','effectiveUserId','endpointRef'].every(k=>uuid(v[k]))||!['packageDigest','modelDigest','profileDigest'].every(k=>digest(v[k]))||typeof v.packageId!=='string'||!/^[a-z0-9][a-z0-9._-]{0,63}$/.test(v.packageId))return null;return v;}catch{return null;}
}
export function createPhysicsPreferences({storage=null,isCurrent=()=>false}={}){
 let scope=null,owner=null,generation=0,revision=0,values=defaultPhysicsSettings(),persistence='sessionOnly';
 const rawSnapshot=()=>({scope:scope?{...scope}:null,generation,revision,values:{...values},persistence});
 const current=()=>{try{return !!scope&&!!owner&&isCurrent(owner)===true;}catch{return false;}};
 const snapshot=()=>scope&&!current()?clear():rawSnapshot();
 const key=()=>scope?'lifestream.presentation-physics.v1/'+scopeKeys.map(k=>scope[k]).join('/'):null;
 const clear=()=>{scope=null;owner=null;generation++;revision=0;values=defaultPhysicsSettings();persistence='sessionOnly';return rawSnapshot();};
 const bind=(input,ticket)=>{
  clear();scope=physicsPreferenceScope(input);owner=ticket;if(!current())return clear();
  try{const text=storage?.getItem(key());if(!current())return clear();persistence=storage?'available':'sessionOnly';if(!text)return snapshot();if(text.length>2048)throw Error('Preference size');const record=JSON.parse(text);
   if(!exact(record,['schemaVersion','scope','revision','values'])||record.schemaVersion!=='1.0.0'||JSON.stringify(physicsPreferenceScope(record.scope))!==JSON.stringify(scope)||!Number.isSafeInteger(record.revision)||record.revision<0)throw Error('Preference binding');
   const next=checkedPhysicsSettings(record.values);if(!next)throw Error('Preference values');values=next;revision=record.revision;
  }catch{values=defaultPhysicsSettings();revision=0;persistence='unavailable';}return current()?snapshot():clear();
 };
 const update=(next,expectedGeneration=generation)=>{
  if(!current()||generation!==expectedGeneration)return {accepted:false,...(current()?snapshot():clear())};const checked=checkedPhysicsSettings(next);if(!checked||revision===Number.MAX_SAFE_INTEGER)return {accepted:false,...snapshot()};
  values=checked;revision++;try{if(storage){storage.setItem(key(),JSON.stringify({schemaVersion:'1.0.0',scope,revision,values}));persistence='saved';}}catch{persistence='unavailable';}
  return current()?{accepted:true,...snapshot()}:{accepted:false,...clear()};
 };
 return {bind,clear,update,snapshot,reset:expectedGeneration=>update(defaultPhysicsSettings(),expectedGeneration)};
}
