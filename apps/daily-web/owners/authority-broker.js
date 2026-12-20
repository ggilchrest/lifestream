import {admitUnifiedDesktopProducer} from './unified-desktop-contracts.js';

export const authorityTransportProtocol='daily-authority/1';
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const ownerKey=owner=>JSON.stringify([owner.actorId,owner.sessionId,owner.installationId]);
const ownerShape=value=>value&&Object.keys(value).length===4&&['actorId','sessionId'].every(key=>uuid(value[key]))&&(value.installationId===null||uuid(value.installationId))&&(value.endpointId===null||uuid(value.endpointId));
const channels=new Set(['user-context','audience','urgent']);
const urgentEvents=['urgent.status','urgent.prepare','urgent.delivery','urgent.cancel','urgent.completed'];
const maximumBytes=65536,maximumClients=32,maximumSubscriptionsPerClient=3,maximumUnacknowledged=4;

/** Own only raw transport. No authentication state, declarations, private cache,
 * output or credentials are supplied by this broker to any application owner. */
export function createAuthorityBroker({fetch:request,EventSource:Source,setTimeout:later,clearTimeout:cancel,now=()=>Date.now(),newEpoch=()=>crypto.randomUUID()}){
 const hardProofFailures=new WeakSet(),hardProofFailure=code=>{const error=Error(code);hardProofFailures.add(error);return error;};
 const clients=new Set(),urgent=new Map();let owner=null,epoch=newEpoch(),contextSource=null,audienceSource=null,proofQueue=Promise.resolve(),retryTimer=null,retries=0,disposed=false;
 const proofs=new Map();let livenessTimer=null;
 const sweep=()=>{livenessTimer=null;if(disposed)return;for(const client of [...clients]){if(now()-client.lastAck>10000){retireClient(client);continue;}emit(client,{op:'ping',ping:++client.ping,sentAt:now()});}if(clients.size)livenessTimer=later(sweep,2000);};
 const subscriptions=()=>[...clients].flatMap(client=>[...client.subscriptions.values()]);
 const active=sub=>!disposed&&clients.has(sub.client)&&sub.client.subscriptions.get(sub.id)===sub&&sub.verified&&owner&&ownerKey(sub.owner)===ownerKey(owner);
 const emit=(client,value)=>{try{client.port.postMessage({...value,protocol:authorityTransportProtocol,workerEpoch:epoch});}catch{retireClient(client);}};
 const status=()=>({failureClassification:'source-v2',phase:disposed?'unavailable':owner?'bound':'waiting',workerEpoch:epoch,ownerMetadata:owner?{...owner}:null,
  upstreams:{userContext:contextSource?1:0,audience:audienceSource?1:0,urgent:urgent.size,total:Number(!!contextSource)+Number(!!audienceSource)+urgent.size}});
 const publishStatus=()=>{const value=status();for(const client of clients)emit(client,{op:'status',...value,subscriptions:[...client.subscriptions.values()].map(sub=>({id:sub.id,channel:sub.channel,state:sub.state,reason:sub.reason}))});};
 const unavailable=(sub,reason='unavailable')=>{
  if(sub.state==='unavailable'&&sub.reason===reason)return;
  sub.state='unavailable';sub.reason=reason;sub.pending.clear();emit(sub.client,{op:'unavailable',id:sub.id,code:reason});
 };
 const closeUrgent=sub=>{const entry=urgent.get(sub);if(entry){urgent.delete(sub);entry.source.close();}};
 const hardClientAuthority=(client,reason='owner_changed')=>{for(const sub of client.subscriptions.values()){closeUrgent(sub);unavailable(sub,reason);}publishStatus();};
 const remove=sub=>{closeUrgent(sub);sub.client.subscriptions.delete(sub.id);sub.pending.clear();};
 const closeAuthority=()=>{const oldContext=contextSource,oldAudience=audienceSource;contextSource=null;audienceSource=null;oldContext?.close();oldAudience?.close();};
 const retireClient=client=>{if(!clients.delete(client))return;emit(client,{op:'retired',code:'unavailable'});for(const sub of [...client.subscriptions.values()])remove(sub);try{client.port.close();}catch{}ensure();};
 const send=(sub,type,data)=>{
  if(!active(sub)||sub.state==='unavailable')return;
  if(sub.pending.size>=maximumUnacknowledged){closeUrgent(sub);unavailable(sub,'bounds');return;}
  const sequence=++sub.sequence;if(!Number.isSafeInteger(sequence)){unavailable(sub,'bounds');return;}
  sub.pending.add(sequence);emit(sub.client,{op:'event',id:sub.id,type,data,sequence,sentAt:now()});
 };
 const parse=data=>{if(typeof data!=='string'||new TextEncoder().encode(data).byteLength>maximumBytes)throw hardProofFailure('bounds');try{return JSON.parse(data);}catch{throw hardProofFailure('invalid_authority');}};
 const prove=claimed=>{
  const key=ownerKey(claimed);if(proofs.has(key))return proofs.get(key);
  // Serialize finite proofs so a stale queued tab cannot overtake a later
  // proven owner using an older in-flight cookie snapshot.
  const proof=proofQueue.catch(()=>{}).then(async()=>{
   if(disposed)throw Error('unavailable');
   const controller=new AbortController(),timeout=later(()=>controller.abort(),5000);
   try{
    const response=await request('/api/auth/v1/user-context',{credentials:'same-origin',cache:'no-store',signal:controller.signal});
    if(!response.ok)throw [401,403,409,422,423].includes(response.status)?hardProofFailure('owner_changed'):Error('unavailable');
    let raw='';
    if(response.body?.getReader){const reader=response.body.getReader(),decoder=new TextDecoder();let bytes=0;try{for(;;){const chunk=await reader.read();if(chunk.done)break;bytes+=chunk.value.byteLength;if(bytes>maximumBytes){controller.abort();throw hardProofFailure('bounds');}raw+=decoder.decode(chunk.value,{stream:true});}raw+=decoder.decode();}finally{reader.releaseLock();}}
    else raw=await response.text(); // finite injected test port; native fetch uses the bounded reader above
    const value=parse(raw),context=value?.context;
    if(!admitUnifiedDesktopProducer('effective-subject',value?.producerPin)||!context||context.actorId!==claimed.actorId||context.authenticatedSessionId!==claimed.sessionId||(claimed.installationId!==null&&context.installationId!==claimed.installationId)||!uuid(context.installationId)||!uuid(value.contextRef)||!Number.isSafeInteger(context.generation)||context.generation<0||!Number.isSafeInteger(context.authorityRevision)||context.authorityRevision<0)throw hardProofFailure('owner_changed');
    return {actorId:context.actorId,sessionId:context.authenticatedSessionId,installationId:context.installationId,endpointId:null};
   }finally{cancel(timeout);}
  });
  proofs.set(key,proof);proofQueue=proof;void proof.finally(()=>{if(proofs.get(key)===proof)proofs.delete(key);}).catch(()=>{});return proof;
 };
 const invalidate=(reason='unavailable')=>{
  closeAuthority();for(const sub of subscriptions()){closeUrgent(sub);unavailable(sub,reason);}publishStatus();
 };
 const retry=()=>{
  if(disposed||retryTimer||retries>=3||!owner||!subscriptions().some(active))return;
  const delay=[250,1000,2000][retries++];const previous=owner,key=ownerKey(owner);
  retryTimer=later(()=>{retryTimer=null;void prove(previous).then(()=>{
   if(disposed||!owner||ownerKey(owner)!==key)return;
   for(const sub of subscriptions())if(active(sub)&&sub.channel!=='urgent'){sub.state='waiting';sub.reason=null;}
   ensure();
  }).catch(error=>{if(!owner||ownerKey(owner)!==key)return;invalidate(hardProofFailures.has(error)?'owner_changed':'unavailable');retry();});},delay);
 };
 const failed=(reason='unavailable')=>{invalidate(reason);retry();};
 const bind=next=>{
  if(owner&&ownerKey(owner)!==ownerKey(next)){
   // No new-owner value can be posted until every old subscriber has received
   // explicit unavailable and every old physical transport was closed.
   const previousKey=ownerKey(owner);closeAuthority();if(retryTimer){cancel(retryTimer);retryTimer=null;}
   for(const sub of subscriptions())if(sub.verified&&ownerKey(sub.owner)===previousKey){closeUrgent(sub);unavailable(sub,'owner_changed');sub.verified=false;}
   epoch=newEpoch();retries=0;
  }
  owner=next;
 };
 const openAuthority=kind=>{
  const path=kind==='user-context'?'/api/auth/v1/user-context/events?transport=shared-v1':'/api/runtime/v1/audience/events?transport=shared-v1';
  const source=new Source(path,...(kind==='user-context'?[{withCredentials:true}]:[]));
  if(kind==='user-context')contextSource=source;else audienceSource=source;
  const current=()=>!disposed&&(kind==='user-context'?contextSource:audienceSource)===source;
  source.onopen=()=>{if(!current())return;source.brokerOpened=true;for(const sub of subscriptions())if(active(sub)&&sub.channel===kind&&sub.state!=='unavailable'){sub.opened=source;emit(sub.client,{op:'open',id:sub.id});}publishStatus();};
  source.onerror=()=>{if(current())failed();};
  const receive=event=>{
   if(!current())return;
   try{
    const value=parse(event.data);
    if(kind==='user-context'){
     const context=value?.context;
     if(!admitUnifiedDesktopProducer('effective-subject',value?.producerPin)||!context||context.actorId!==owner.actorId||context.authenticatedSessionId!==owner.sessionId||context.installationId!==owner.installationId)throw Error('owner_changed');
     // Generation/effective subject/contextRef deliberately NOT routing keys.
     // Forward original typed changed/revoked envelopes intact to old owners.
     for(const sub of subscriptions())if(active(sub)&&sub.channel===kind)send(sub,'effective-context',event.data);
    }else{
     const stamp=value?.transportOwner;
     if(!stamp||Object.keys(stamp).length!==3||stamp.principalId!==owner.actorId||stamp.authenticatedSessionId!==owner.sessionId||!(stamp.endpointId===null||uuid(stamp.endpointId)))throw Error('owner_changed');
     for(const sub of subscriptions())if(active(sub)&&sub.channel===kind){
      if(sub.owner.endpointId!==null&&sub.owner.endpointId!==stamp.endpointId){hardClientAuthority(sub.client);continue;}
      send(sub,'message',event.data);
     }
    }
   }catch{failed('invalid_authority');}
  };
  if(kind==='user-context')source.addEventListener('effective-context',receive);else source.onmessage=receive;
 };
 const openUrgent=sub=>{
  if(urgent.size>=2){unavailable(sub,'capacity');return;}
  const source=new Source(sub.path+'&transport=shared-v1');urgent.set(sub,{source});
  const current=()=>active(sub)&&urgent.get(sub)?.source===source;
  source.onopen=()=>{if(current())emit(sub.client,{op:'open',id:sub.id});};
  source.onerror=()=>{if(!current())return;closeUrgent(sub);unavailable(sub,'unavailable');publishStatus();};
  for(const type of urgentEvents)source.addEventListener(type,event=>{
   if(!current())return;try{const value=parse(event.data),stamp=value?.transportOwner;if(!stamp||Object.keys(stamp).length!==3||stamp.principalId!==sub.owner.actorId||stamp.authenticatedSessionId!==sub.owner.sessionId||!uuid(stamp.endpointId)||sub.owner.endpointId!==null&&stamp.endpointId!==sub.owner.endpointId)throw Error('owner_changed');send(sub,type,event.data);}catch{closeUrgent(sub);unavailable(sub,'bounds');publishStatus();}
  });
 };
 function ensure(){
  if(disposed)return;try{
  const ready=subscriptions().filter(active);
  if(!ready.length){closeAuthority();for(const sub of [...urgent.keys()])closeUrgent(sub);if(retryTimer){cancel(retryTimer);retryTimer=null;}owner=null;publishStatus();return;}
  if(!contextSource&&ready.some(sub=>sub.state!=='unavailable'))openAuthority('user-context');
  if(ready.some(sub=>sub.channel==='audience'&&sub.state!=='unavailable')){if(!audienceSource)openAuthority('audience');}
  // Keep an already-open Audience transport through same-owner subscriber churn
  // while a verified healthy user-context subscriber still owns authority.
  else if(audienceSource&&!ready.some(sub=>sub.channel==='user-context'&&sub.state!=='unavailable')){const old=audienceSource;audienceSource=null;old.close();}
  for(const sub of ready)if(sub.channel==='urgent'&&sub.state==='waiting'&&!urgent.has(sub))openUrgent(sub);
  for(const sub of ready){const source=sub.channel==='user-context'?contextSource:sub.channel==='audience'?audienceSource:null;if(source?.brokerOpened&&sub.state!=='unavailable'&&sub.opened!==source){sub.opened=source;emit(sub.client,{op:'open',id:sub.id});}}
  publishStatus();
  }catch{failed('protocol');}
 }
 const subscribe=(client,message)=>{
  const {id,channel,owner:claimed}=message;
  if(typeof id!=='string'||id.length>80||!channels.has(channel)||!ownerShape(claimed)||client.subscriptions.has(id)||client.subscriptions.size>=maximumSubscriptionsPerClient)throw Error('protocol');

  if(channel==='urgent'&&(typeof message.path!=='string'||!/^\/api\/runtime\/v1\/urgent\/events\?assistantId=[0-9a-f-]{36}$/.test(message.path)||!uuid(message.path.split('=')[1])))throw Error('protocol');
  const sub={client,id,channel,owner:{...claimed},path:message.path??null,verified:false,state:'checking',reason:null,pending:new Set(),sequence:0};client.subscriptions.set(id,sub);
  void prove(claimed).then(next=>{
   if(disposed||client.subscriptions.get(id)!==sub)return;
   bind(next);sub.owner.installationId=next.installationId;sub.verified=true;sub.state='waiting';sub.reason=null;sub.opened=null;retries=0;ensure();
  }).catch(error=>{if(client.subscriptions.get(id)===sub){if(hardProofFailures.has(error))hardClientAuthority(client);else unavailable(sub,'unavailable');}});
 };
 const attach=port=>{
  if(disposed||clients.size>=maximumClients){try{port.postMessage({protocol:authorityTransportProtocol,op:'unavailable',code:'capacity'});port.close();}catch{}return;}
  const client={port,hello:false,subscriptions:new Map(),lastAck:now(),ping:0};clients.add(client);if(!livenessTimer)livenessTimer=later(sweep,2000);
  port.onmessage=event=>{
   try{
    const message=event.data;
    if(!message||message.protocol!==authorityTransportProtocol||typeof message.op!=='string')throw Error('protocol');
    if(message.op==='hello'){client.hello=true;emit(client,{op:'ready',...status()});return;}
    if(!client.hello)throw Error('protocol');
    if(message.op==='pong'){if(message.ping===client.ping)client.lastAck=now();return;}
    if(message.op==='subscribe'){subscribe(client,message);return;}
    if(message.op==='unsubscribe'){const sub=client.subscriptions.get(message.id);if(sub)remove(sub);ensure();return;}
    if(message.op==='ack'){const sub=client.subscriptions.get(message.id);if(sub&&Number.isSafeInteger(message.sequence))sub.pending.delete(message.sequence);return;}
    if(message.op==='recheck'){
     const sub=client.subscriptions.get(message.id);if(!sub)return;
     void prove(sub.owner).then(next=>{if(client.subscriptions.get(sub.id)!==sub)return;bind(next);sub.owner.installationId=next.installationId;sub.verified=true;sub.state='waiting';sub.reason=null;sub.opened=null;retries=0;ensure();}).catch(error=>{if(client.subscriptions.get(sub.id)!==sub)return;if(hardProofFailures.has(error))hardClientAuthority(client);else unavailable(sub,'unavailable');});return;
    }
    if(message.op==='status'){emit(client,{op:'status',...status()});return;}
    if(message.op==='disconnect'){retireClient(client);return;}
    throw Error('protocol');
   }catch{for(const sub of client.subscriptions.values())unavailable(sub,'protocol');retireClient(client);}
  };
  port.onmessageerror=()=>{for(const sub of client.subscriptions.values())unavailable(sub,'protocol');retireClient(client);};port.start?.();
 };
 return {attach,readStatus:status,dispose(){disposed=true;if(livenessTimer)cancel(livenessTimer);if(retryTimer)cancel(retryTimer);invalidate('unavailable');for(const client of [...clients])retireClient(client);}};
}
