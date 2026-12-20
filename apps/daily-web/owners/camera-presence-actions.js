const root='/api/runtime/v1/camera-presence';
const exact=(v,keys)=>!!v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
const id=v=>typeof v==='string'&&/^[-a-zA-Z0-9_]{16,80}$/.test(v);
const hash=v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v);
const revision=v=>Number.isSafeInteger(v)&&v>=1;
const unavailable=()=>Error('Current camera action unavailable.');
// Separate from the unchanged navigation root-GET gate. Only the mounted,
// reviewed original owner can use this port; the HOST retains all authority.
export function createDailyPresenceActionAdapter({api,isCurrent,configurationRevision,timeoutMs=5000}){
 const current=()=>{try{return isCurrent()===true;}catch{return false;}};
 return async(path,options)=>{
  if(!current())throw unavailable();
  if(path===root+'/setup'&&options===undefined){const result=await api(path);if(!current())throw unavailable();return result;}
  if(!exact(options,['method','body','signal'])||options.method!=='POST'||typeof options.body!=='string'||options.body.length>4096||!options.signal||options.signal.aborted)throw unavailable();
  let b;try{b=JSON.parse(options.body);}catch{throw unavailable();}
  if(!revision(b?.expectedRevision)||b.expectedRevision!==configurationRevision()||!id(b.idempotencyKey))throw unavailable();
  const common=['operation','expectedRevision','idempotencyKey'];let keys;
  if(path===root&&['stop','revoke'].includes(b.operation))keys=common;
  else if(path===root+'/operations'&&revision(b.reviewRevision)){
   keys=[...common,'reviewRevision'];
   if(b.operation==='captureAndSave'){keys.push('enrollmentConsent','recognitionConsent','confirmCaptureAndSave');if(b.enrollmentConsent!==true||b.confirmCaptureAndSave!==true||typeof b.recognitionConsent!=='boolean')throw unavailable();}
   else if(b.operation==='startObservation'){keys.push('recognitionConsent');if(b.recognitionConsent!==true)throw unavailable();}
   else if(['nextFrame','renewObservation'].includes(b.operation)){keys.push('observationId');if(!hash(b.observationId))throw unavailable();}
   else if(b.operation==='captureNativeFrame'){keys.push('channelId');if(!hash(b.channelId))throw unavailable();}
   else throw unavailable();
  }else throw unavailable();
  if(!exact(b,keys)||!current())throw unavailable();
  let timer,listener;
  try{
   const result=await Promise.race([Promise.resolve().then(()=>{if(!current()||options.signal.aborted)throw unavailable();return api(path,options);}),new Promise((_,reject)=>{listener=()=>reject(unavailable());options.signal.addEventListener('abort',listener,{once:true});timer=setTimeout(()=>reject(unavailable()),timeoutMs);})]);
   if(!current()||options.signal.aborted)throw unavailable();return result;
  }finally{clearTimeout(timer);options.signal.removeEventListener('abort',listener);}
 };
}
