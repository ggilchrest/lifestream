// Presentation of the existing server-owned authenticated session policy only.
// This adapter grants no authentication, audience, context or capture authority.
const own=(value,key)=>{const descriptor=value&&Object.getOwnPropertyDescriptor(value,key);return descriptor&&Object.hasOwn(descriptor,'value')?descriptor.value:undefined;};
const uuid=value=>typeof value==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(value);
const fields=['schemaVersion','scope','expiration','windowFocusRequired'];
export function isPersonalDailyPersistentSession(session){
 try{
  if(own(session,'owner')!==true||!uuid(own(session,'principalId'))||!uuid(own(session,'sessionId'))||own(session,'adminExpiresAt')!==null)return false;
  const policy=own(session,'sessionPolicy');
  return !!policy&&typeof policy==='object'&&!Array.isArray(policy)&&Reflect.ownKeys(policy).length===fields.length&&fields.every(key=>Object.hasOwn(policy,key))&&own(policy,'schemaVersion')==='personal-daily-session-policy/1'&&own(policy,'scope')==='installationOwner'&&own(policy,'expiration')==='untilRevoked'&&own(policy,'windowFocusRequired')===false;
 }catch{return false;}
}
export function personalDailySessionDeadline(session){
 try{
  if(isPersonalDailyPersistentSession(session))return null;
  if(!session||Object.hasOwn(session,'sessionPolicy'))return NaN;
  const value=own(session,'adminExpiresAt');return typeof value==='string'?Date.parse(value):NaN;
 }catch{return NaN;}
}
export function personalDailySessionCurrent(session,now=Date.now()){
 const deadline=personalDailySessionDeadline(session);return Number.isFinite(now)&&(deadline===null||Number.isFinite(deadline)&&deadline>now);
}
export function personalDailySessionKey(session){
 const deadline=personalDailySessionDeadline(session);return deadline===null?'untilRevoked':Number.isFinite(deadline)?String(deadline):'invalid';
}
export function personalDailySessionExpiryDelay(session,now=Date.now()){
 const deadline=personalDailySessionDeadline(session);return deadline===null?null:Number.isFinite(deadline)&&Number.isFinite(now)?Math.min(2147483647,Math.max(0,deadline-now)):0;
}
