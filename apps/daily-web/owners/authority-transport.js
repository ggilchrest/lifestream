// Transport-only document adapter. No authority cache or authentication grants.
(() => {
 if(window.lifestreamAuthorityTransport)return;
 const protocol='daily-authority/1',workerUrl='/daily/owners/authority-worker.js',workerName='lifestream-daily-authority';
 const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
 const subscriptions=new Map(),nativeTransportFailures=new WeakMap();let worker=null,port=null,closed=false,ready=false,lastHeartbeat=0,lastPing=0;
 let status={supported:typeof window.SharedWorker==='function',phase:'connecting',workerEpoch:null,ownerMetadata:null,upstreams:null,subscriptions:[],lastControl:null};
 const metadata=endpointId=>{
  const auth=window.lifestreamAuth,session=auth?.session,uc=window.lifestreamUserContext,value=uc?.read?.(),context=value?.context;
  if(auth?.mode!=='local-password'||!session||!uuid(session.principalId)||!uuid(session.sessionId))return null;
  if(context&&(context.actorId!==session.principalId||context.authenticatedSessionId!==session.sessionId||!uuid(context.installationId)))return null;
  // Console has no Daily UC owner. The worker must prove its installation from
  // the authenticated backend before binding a nullable installation claim.
  if(!context&&window.location.pathname.startsWith('/daily'))return null;
  return {owner:{actorId:session.principalId,sessionId:session.sessionId,installationId:context?.installationId??null,endpointId:endpointId??null},auth,session};
 };
 const notify=(sub,code='unavailable',source='upstream')=>{
  if(sub.closed)return;status={...status,lastControl:code};
  const known=['unavailable','protocol','bounds','owner_changed','invalid_authority','capacity'],reason=known.includes(code)?code:'unclassified',key=reason+':'+source;if(sub.lastFailure!==key){sub.lastFailure=key;try{console.warn(JSON.stringify({event:'daily-authority-transport-unavailable',channel:sub.channel,reason,source,documentHidden:window.document?.hidden===true,workerHeartbeatAgeMs:lastHeartbeat?Math.max(0,Date.now()-lastHeartbeat):null}));}catch{}}
  const event=new Event('error');nativeTransportFailures.set(event,code==='unavailable'?'transient':'hard');Object.defineProperty(event,'code',{value:code});try{sub.facade.dispatchEvent(event);sub.facade.onerror?.(event);}finally{if(sub.channel==='urgent')sub.facade.close();}
 };
 const post=value=>{if(!closed&&port)try{port.postMessage({...value,protocol});}catch{detach('unavailable');}};
 const fail=(code,source)=>{ready=false;status={...status,phase:'unavailable',upstreams:null,lastControl:code};for(const sub of [...subscriptions.values()])notify(sub,code,source);};
 const detach=(code,source='port_unavailable')=>{const old=port;port=null;worker=null;try{old?.close();}catch{}fail(code,source);for(const sub of [...subscriptions.values()]){if(sub.channel==='urgent')sub.facade.close();else sub.sent=false;}};
 const connect=()=>{
  if(worker||closed||!status.supported)return;
  try{
   // Fixed singleton identity across releases/owners. Never retry another URL,
   // name, worker type or credentials mode after protocol/availability failure.
   worker=new window.SharedWorker(workerUrl,{name:workerName,type:'module',credentials:'same-origin'});port=worker.port;lastHeartbeat=Date.now();lastPing=0;const ownedPort=port,ownedWorker=worker;
   port.onmessage=event=>{
    if(port!==ownedPort||worker!==ownedWorker)return;
    const value=event.data;
    if(!value||value.protocol!==protocol){detach('protocol');return;}
    if(value.op==='retired'){detach('unavailable','worker_retired');return;}
    if(value.op==='ping'){const age=Date.now()-value.sentAt;if(!Number.isSafeInteger(value.ping)||value.ping<=lastPing||!Number.isFinite(age)||age<0||age>2000){detach('unavailable','worker_ping_late');return;}lastPing=value.ping;lastHeartbeat=Date.now();post({op:'pong',ping:value.ping});return;}
    if(value.op==='ready'){if(value.failureClassification!=='source-v2'){detach('protocol');return;}ready=true;status={...status,...value,supported:true};for(const sub of subscriptions.values())if(!sub.sent)sendSubscription(sub);return;}
    if(value.op==='status'){if(value.failureClassification!=='source-v2'){detach('protocol');return;}status={...status,...value,supported:true};return;}
    if(value.op==='unavailable'&&!value.id){detach(value.code??'unavailable');return;}
    const sub=subscriptions.get(value.id);if(!sub||sub.closed)return;
    if(value.op==='unavailable'){notify(sub,value.code??'unavailable');return;}
    if(!sub.binding||sub.binding.auth!==window.lifestreamAuth||sub.binding.session!==window.lifestreamAuth?.session){notify(sub,'owner_changed');return;}
    if(value.op==='open'){sub.lastFailure=null;const opened=new Event('open');sub.facade.dispatchEvent(opened);sub.facade.onopen?.(opened);return;}
    if(value.op!=='event'||!Number.isSafeInteger(value.sequence)||typeof value.type!=='string'||typeof value.data!=='string')return;
    post({op:'ack',id:sub.id,sequence:value.sequence});
    // A queued worker message cannot gain freshness merely by being forwarded
    // after a suspended document resumes. Original owner heartbeat checks stay.
    const age=Date.now()-value.sentAt;
    if(!Number.isFinite(age)||age<0||age>2000){notify(sub,'unavailable');return;}
    const message=new MessageEvent(value.type,{data:value.data});sub.facade.dispatchEvent(message);if(value.type==='message')sub.facade.onmessage?.(message);
   };
   port.onmessageerror=()=>{if(port===ownedPort)detach('protocol');};worker.onerror=()=>{if(worker===ownedWorker)detach('unavailable','worker_error');};port.start();post({op:'hello'});
  }catch{detach('unavailable');}
 };
 function sendSubscription(sub){
  if(!ready||sub.sent||sub.closed||!sub.binding||subscriptions.get(sub.id)!==sub)return;
  sub.sent=true;post({op:'subscribe',id:sub.id,channel:sub.channel,owner:sub.binding.owner,...(sub.path?{path:sub.path}:{})});
 }
 const subscribe=(channel,binding,path=null)=>{
  const facade=new EventTarget(),id=crypto.randomUUID();
  Object.assign(facade,{onopen:null,onerror:null,onmessage:null,close(){const current=subscriptions.get(id)??sub;if(current.closed)return;current.closed=true;subscriptions.delete(id);if(current.sent)post({op:'unsubscribe',id});},recheck(){const sub=subscriptions.get(id);if(!sub||sub.closed||!sub.binding)return;if(!worker){connect();if(ready)sendSubscription(sub);}else if(sub.sent)post({op:'recheck',id});}});
  const sub={id,facade,channel,binding,path,closed:false,sent:false};
  // Failed facades report through the original async error path, but never
  // acquire a subscription slot or enter a later worker-ready send queue.
  if(!binding||closed||!status.supported){queueMicrotask(()=>notify(sub,'unavailable'));return facade;}
  if(subscriptions.size>=3){queueMicrotask(()=>notify(sub,'capacity'));return facade;}subscriptions.set(id,sub);
  connect();if(ready)sendSubscription(sub);
  return facade;
 };
 const ownerForAudience=owner=>owner?{owner:{actorId:owner.actorId,sessionId:owner.session.sessionId,installationId:owner.installationId,endpointId:owner.endpointId},auth:owner.auth,session:owner.session}:null;
 const api={
  watchUserContext({onContext,onUnavailable,onAuthorityInvalid=onUnavailable,onReconnect,sessionId}){
   const binding=metadata(null),events=subscribe('user-context',binding?.session.sessionId===sessionId?binding:null);
   events.addEventListener('effective-context',event=>{try{onContext(JSON.parse(event.data));}catch{onAuthorityInvalid();}});events.onerror=event=>{if(nativeTransportFailures.get(event)==='transient')onUnavailable();else onAuthorityInvalid();};events.onopen=onReconnect;
   const stop=()=>events.close();stop.recheck=()=>events.recheck();return stop;
  },
  openAudience(owner){return subscribe('audience',owner?ownerForAudience(owner):metadata(null));},
  openUrgent(path){
   const endpoint=window.lifestreamShellScope?.read?.()?.scope?.endpointRef,binding=metadata(endpoint);
   return subscribe('urgent',binding,path);
  },
  readStatus(){return structuredClone({...status,subscriptions:[...subscriptions.values()].map(sub=>({id:sub.id,channel:sub.channel,closed:sub.closed,sent:sub.sent}))});},
 };
 window.lifestreamAuthorityTransport=Object.freeze(api);
 // A clean SharedWorker termination need not emit an error event. Liveness is
 // transport metadata only; silence protects every original owner within5s.
 const heartbeatTimer=setInterval(()=>{if(worker&&Date.now()-lastHeartbeat>5000)detach('unavailable','worker_heartbeat_stale');},500);
 // A suspended document may have lost its port while its original UC owner is
 // protected. Recheck retained non-urgent facades on ordinary foregrounding;
 // the original worker must prove them again before any authority is delivered.
 const foreground=()=>{if(closed||window.document?.hidden===true)return;if(worker&&Date.now()-lastHeartbeat>5000)detach('unavailable','worker_heartbeat_stale');for(const sub of subscriptions.values())if(sub.channel!=='urgent')sub.facade.recheck();};
 window.addEventListener('focus',foreground);
 window.document?.addEventListener('visibilitychange',foreground);
 window.addEventListener('pageshow',()=>{for(const sub of subscriptions.values())if(sub.channel!=='urgent')sub.facade.recheck();});
 window.addEventListener('online',()=>{for(const sub of subscriptions.values())if(sub.channel!=='urgent')sub.facade.recheck();});
 window.addEventListener('pagehide',()=>{window.removeEventListener('focus',foreground);window.document?.removeEventListener('visibilitychange',foreground);clearInterval(heartbeatTimer);for(const sub of [...subscriptions.values()])sub.facade.close();post({op:'disconnect'});closed=true;port?.close();ready=false;});
})();
