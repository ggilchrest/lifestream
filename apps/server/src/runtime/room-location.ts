import {createHash} from 'node:crypto';
import {PwceObjectClient,locationProperty,readPersonLocation,type PersonLocation,type PwceObjectIdentity,
 type PwceObjectOptions,type PwceObjectSession,type PwceReadingWatch} from '@lifestream/providers-pwce';
import {validRules,type RoomRules} from './room-policy.ts';

export type RoomOwner={principalId:string;assistantId:string;endpointId:string;sessionId:string};
export type RoomBinding={
 siteRef:string;externalEntityId:string;sourceRef:string;revision:number;spaceRef:string;label:string;personLabel:string
};
type Selection=Pick<RoomBinding,'siteRef'|'externalEntityId'|'sourceRef'>;
type LocalMeasurement=Selection & {state:'qualified'|'ambiguous'|'unavailable';spaceRef?:string;observedAt:number;
 until:number;revision:number;evidenceRef:string;confidence:number|null};
export type RoomReservation={current:()=>boolean;release:()=>void};
type LocalRead=Selection & {signal:AbortSignal;requery:boolean;maxAgeMs:number};
export type RoomDeployment={
 enabled:true;rules:RoomRules;
 resolve:(owner:RoomOwner)=>RoomBinding|null;
 reserve:(request:{transferId:string;source:RoomOwner;destination:RoomOwner;revision:number})=>RoomReservation|null;
 provider:{kind:'pwce';options:PwceObjectOptions}|{kind:'local';replay?:boolean;read:(input:LocalRead)=>Promise<LocalMeasurement|null>};
};
export const fingerprint=(values:unknown)=>createHash('sha256').update(JSON.stringify(values)).digest('hex');
const key=(value:string)=>typeof value==='string'&&/^[a-z0-9][a-z0-9._-]{0,63}$/.test(value);
export function resolveRoom(deployment:RoomDeployment,owner:RoomOwner):RoomBinding|null{
 try{
  const selected=deployment.resolve({...owner});
  if(!selected||!Number.isSafeInteger(selected.revision)||selected.revision<1||
    ![selected.siteRef,selected.externalEntityId,selected.sourceRef,selected.spaceRef].every(key)||
    ![selected.label,selected.personLabel].every(v=>typeof v==='string'&&v.trim()&&v.length<=100)||
    deployment.provider.kind==='pwce'&&!deployment.provider.options.siteRefs.includes(selected.siteRef))return null;
  return structuredClone(selected);
 }catch{return null;}
}
export function roomConfiguration(input:RoomDeployment,test:boolean):RoomDeployment|undefined{
 if(input?.enabled!==true||!validRules(input.rules))return undefined;
 if(typeof input.resolve!=='function'||typeof input.reserve!=='function')
  throw Error('invalid_room_deployment');
 const {provider}=input,base={...input,rules:{...input.rules}};
 if(provider?.kind==='local'&&typeof provider.read==='function'&&(!test||provider.replay===true))
  return {...base,provider:{...provider}};
 if(provider?.kind==='pwce'&&provider.options.enabled.includes('context.watch')&&(!test||provider.options.replay===true)){
  // Narrow the reader to a watch. No dispatch credential enters this client.
  const {dispatcherToken:excluded,...read}=provider.options;
  const options={...read,siteRefs:[...read.siteRefs],enabled:['context.watch']};
  new PwceObjectClient(options);
  return {...base,provider:{kind:'pwce',options}};
 }
 throw Error('invalid_room_provider');
}

export type RoomReader={sample:(requery:boolean,signal:AbortSignal)=>Promise<PersonLocation|null>;close:()=>Promise<void>};
export function roomReader(deployment:RoomDeployment,room:RoomBinding,identity:PwceObjectIdentity,current:()=>boolean):RoomReader{
 const {provider,rules:{maxAgeMs}}=deployment;
 const {siteRef,externalEntityId,sourceRef}=room;
 const selection={siteRef,externalEntityId,sourceRef,maxAgeMs};
 if(provider.kind==='local')return {
  async sample(requery,signal){
   const value=await provider.read({...selection,requery,signal});
   if(!value||value.state!=='qualified'||!key(value.spaceRef!)||value.sourceRef!==sourceRef||
     value.siteRef!==siteRef||value.externalEntityId!==externalEntityId||!value.evidenceRef||
     typeof value.evidenceRef!=='string'||value.evidenceRef.length>256||signal.aborted||!current())return null;
   const {spaceRef,observedAt,until,revision,confidence,evidenceRef}=value;
   return {spaceRef:spaceRef!,observedAt,until,revision,confidence,
    basisDigest:fingerprint([siteRef,sourceRef,externalEntityId,spaceRef,observedAt,revision,confidence,evidenceRef])};
  },
  async close(){}
 };
 const client=new PwceObjectClient(provider.options);
 let scope:PwceObjectSession|undefined,watch:PwceReadingWatch|undefined,closed=false;
 return {
  async sample(requery,signal){
   if(closed||!current())return null;
   let result;
   if(!watch){
    const connected=await client.connect({identity,siteRef,current,signal});
    if(closed||signal.aborted||!current()){await connected.close();return null;}
    scope=connected;
    watch=await scope.watch({externalEntityId,property:locationProperty,purpose:'roomFollowing',maxAgeMs},signal);
    result=watch.reading;
   }else result=requery?await watch.requery(signal):await watch.poll(signal);
   const item=await readPersonLocation(result,{...selection,worldRef:provider.options.worldRef},signal);
   return !closed&&watch.reading&&current()?item:null;
  },
  async close(){closed=true;await scope?.close();}
 };
}
