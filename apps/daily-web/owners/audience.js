import {isPersonalDailyPersistentSession} from './personal-session-policy.js';
// Explicit personal-session intent is separate from temporary channel currency.
// No browser visibility, heartbeat or operating-system event creates or withdraws it.
(() => {
 const root=document.documentElement;if(root.dataset.audienceEnforced!=='true')return;
 let snapshot=null,events=null,epoch=0,heartbeat=null,lastKey='',closed=false,channelVerified=false,personalDeviceOwner=null;
 let operation=null,operationSequence=0,userLocked=false,highestRevision=-1,refreshPromise=null,revisionOwnerKey=null,refreshAgain=false;
 const dailyView=document.body.hasAttribute('data-native-daily-product');
 const panel=document.createElement('section');panel.className='card audience-panel';panel.setAttribute('aria-label','Audience privacy');
 panel.innerHTML=`<p data-audience-status role="status">Checking privacy…</p>
  <div class="actions">
   <button type="button" data-audience-lock hidden>Lock</button>
   <button type="button" data-audience-shared hidden>Someone joined me</button>
   <button type="button" data-audience-unlock hidden disabled>Resume private session</button>
   <button type="button" data-audience-refresh hidden>Try again</button>
  </div>`;
 (document.querySelector('[data-daily-privacy-host]')??document.querySelector('main'))?.prepend(panel);
 const status=panel.querySelector('[data-audience-status]'),unlockButton=panel.querySelector('[data-audience-unlock]'),lockButton=panel.querySelector('[data-audience-lock]'),shareButton=panel.querySelector('[data-audience-shared]');
 const retryButton=panel.querySelector('[data-audience-refresh]');
 let changingDesktop=false;
 const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
 const denyKey='lifestream.personal-session.pending-locks.v1',denyRecords=new Map();let denyStoreFailed=false,lastAcceptedOwner=null,lastPersonalEpoch=null;
 const denyFields=['actorId','authenticatedSessionId','endpointId','operationId','declarationId','expectedAudienceRevision','expectedSessionRevision','expectedEndpointRevision','expectedPersonalSessionEpoch'];
 const validDeny=record=>record&&Object.keys(record).length===denyFields.length&&denyFields.every(k=>Object.hasOwn(record,k))&&['actorId','authenticatedSessionId','endpointId','operationId','declarationId','expectedPersonalSessionEpoch'].every(k=>record[k]===null||uuid(record[k]))&&(record.actorId===null)===(record.authenticatedSessionId===null)&&uuid(record.operationId)&&uuid(record.declarationId)&&['expectedAudienceRevision','expectedSessionRevision','expectedEndpointRevision'].every(k=>record[k]===null||Number.isSafeInteger(record[k])&&record[k]>=(k==='expectedAudienceRevision'?0:1));
 const loadDeny=()=>{try{const raw=window.localStorage?.getItem(denyKey);if(raw===null||raw===undefined)return;if(raw.length>32768)throw Error('bounded');const rows=JSON.parse(raw);if(!Array.isArray(rows)||rows.length>16||!rows.every(validDeny)||new Set(rows.map(r=>r.operationId)).size!==rows.length)throw Error('closed');denyRecords.clear();for(const row of rows)denyRecords.set(row.operationId,row);}catch{denyStoreFailed=true;}};
 const saveDeny=()=>{try{if(!window.localStorage||denyRecords.size>16)throw Error('unavailable');window.localStorage.setItem(denyKey,JSON.stringify([...denyRecords.values()]));return true;}catch{denyStoreFailed=true;return false;}};
 const matchesDeny=record=>{const session=window.lifestreamAuth?.session;return !!session&&(record.actorId===null&&record.authenticatedSessionId===null||record.actorId===session.principalId&&record.authenticatedSessionId===session.sessionId);};
 const pendingDeny=()=>[...denyRecords.values()].some(matchesDeny);
 loadDeny();
 const capture=()=>{
  try{
   if(closed)return null;
   const auth=window.lifestreamAuth,session=auth?.session,uc=window.lifestreamUserContext,projection=window.lifestreamShellScope;
   const before=uc?.readScopeState?.(),envelope=uc?.read?.(),context=envelope?.context,binding=projection?.read?.(),after=uc?.readScopeState?.();
   if(auth?.mode!=='local-password'||!session||before?.phase!=='ready'||before.busy!==false||after?.phase!=='ready'||after.busy!==false||!envelope||!context||!binding||context.actorId!==session.principalId||context.authenticatedSessionId!==session.sessionId||binding.authenticatedSessionId!==session.sessionId||binding.scope?.actorId!==context.actorId||binding.scope.effectiveUserId!==context.effectiveUserId||!uuid(binding.scope.endpointRef)||!Number.isSafeInteger(binding.sessionRevision)||binding.sessionRevision<1||!uuid(envelope.contextRef))return null;
   const finalEnvelope=uc.read(),finalState=uc.readScopeState();
   if(auth!==window.lifestreamAuth||session!==auth.session||uc!==window.lifestreamUserContext||finalEnvelope!==envelope||finalState?.phase!=='ready'||finalState.busy!==false||projection!==window.lifestreamShellScope)return null;
   const owner={auth,session,uc,projection,envelope,actorId:context.actorId,effectiveUserId:context.effectiveUserId,installationId:context.installationId,contextRef:envelope.contextRef,generation:context.generation,authorityRevision:context.authorityRevision,endpointId:binding.scope.endpointRef,sessionRevision:binding.sessionRevision};lastAcceptedOwner=owner;return owner;
  }catch{return null;}
 };
 const exactOwner=owner=>{const next=capture();return !!next&&['auth','session','uc','projection','envelope','actorId','effectiveUserId','installationId','contextRef','generation','authorityRevision','endpointId','sessionRevision'].every(key=>next[key]===owner[key]);};
 const identityLost=owner=>{
  const auth=window.lifestreamAuth,uc=window.lifestreamUserContext,session=auth?.session;
  if(auth!==owner.auth||uc!==owner.uc||!session||session.principalId!==owner.actorId||session.sessionId!==owner.session.sessionId)return true;
  const value=uc.read();if(!value)return false; // A disconnected context channel is temporary, not a new Lock.
  const live=owner.projection?.read?.();if(live?.scope?.endpointRef&&live.scope.endpointRef!==owner.endpointId)return true;const ctx=value.context;return ctx.actorId!==owner.actorId||ctx.authenticatedSessionId!==owner.session.sessionId||ctx.effectiveUserId!==owner.effectiveUserId||ctx.installationId!==owner.installationId||ctx.generation!==owner.generation||ctx.authorityRevision!==owner.authorityRevision;
 };
 const currencyKey=(owner,sourceEpoch)=>owner?JSON.stringify([owner.actorId,owner.session.sessionId,owner.effectiveUserId,owner.generation,owner.authorityRevision,owner.endpointId,sourceEpoch]):null;
 // Snapshot cadence is a performance signal, not a personal-session lease.
 // The owned transport reports disconnection; owner changes and real snapshot
 // expiry independently protect. A delayed backend heartbeat cannot revoke an
 // otherwise current explicit declaration.
 const personalDeviceCurrent=()=>!closed&&snapshot?.personalSessionPolicy==='personalDevice'&&snapshot.personalSessionState==='unlocked'&&snapshot.privateAllowed===true&&!!personalDeviceOwner&&exactOwner(personalDeviceOwner);
 const channelCurrent=()=>personalDeviceCurrent()||!closed&&channelVerified&&events!==null&&heartbeat!==null&&!!channelOwner&&exactOwner(channelOwner);
 const controls=()=>{
  const phone=snapshot?.personalSessionPolicy==='personalDevice';
  const pending=pendingDeny()||denyStoreFailed,active=root.dataset.audienceProtected==='false';
  const current=channelCurrent(),automatic=snapshot?.basis==='automatic'&&!snapshot.privateAllowed;
  const canResume=current&&channelOwner?.envelope?.impersonating!==true&&!pending&&!changingDesktop&&!automatic&&snapshot?.personalSessionState==='locked';
  unlockButton.hidden=!canResume;
  unlockButton.disabled=!canResume||!!operation&&operation.state!=='active';
  unlockButton.textContent=phone?'Unlock personal session':'Resume private session';
  lockButton.hidden=!active&&!pending&&!changingDesktop&&!operation&&!(userLocked&&snapshot?.privateAllowed);
  lockButton.disabled=closed;
  shareButton.hidden=phone||!active||!dailyView||!current;
  shareButton.disabled=shareButton.hidden||changingDesktop;
 };
 const protect=(value,reason,cause='authoritative',source='audience_snapshot')=>{
  const owner=capture(),allowed=!!value?.privateAllowed&&(channelVerified||personalDeviceCurrent())&&!userLocked&&!changingDesktop&&!denyStoreFailed&&!pendingDeny()&&!!owner;
  if(!allowed&&root.dataset.audienceProtected==='false')try{const t=window.lifestreamAuthorityTransport?.readStatus?.(),codes=['unavailable','protocol','bounds','owner_changed','invalid_authority','capacity'];console.warn(JSON.stringify({event:'daily-privacy-protected',cause,source,nativeOwnerCurrent:!!owner,sourcePrivateAllowed:value?.privateAllowed===true,heartbeatAgeMs:heartbeat===null?null:Math.max(0,Math.round(performance.now()-heartbeat)),transportPhase:['connecting','waiting','bound','unavailable'].includes(t?.phase)?t.phase:null,transportFailure:codes.includes(t?.lastControl)?t.lastControl:null}));}catch{/* Closed metadata diagnostics do not change privacy. */}
  root.dataset.audienceProtected=String(!allowed);const key=JSON.stringify([allowed,value?.privateAllowed===true]);
  if(key!==lastKey||cause==='manualLock'){
   lastKey=key;window.dispatchEvent(new CustomEvent('lifestream-audience',{detail:{privateAllowed:allowed,sourcePrivateAllowed:value?.privateAllowed===true,classification:value?.classification??'unknown',cause,personalIntentPreserved:cause==='temporaryUnavailable'||cause==='temporaryRestored'}}));
   if(!allowed&&cause!=='temporaryUnavailable')for(const dialog of document.querySelectorAll('dialog[open]'))dialog.close();
  }
  status.hidden=allowed&&!reason;
  status.textContent=reason??(allowed?'Private session.':value?.classification==='shared'?'Private chats are paused while someone else is here.':value?.personalSessionState==='locked'?'Private chats are locked.':'Private chats are hidden.');
  controls();
 };
 const unknown=(reason,source='unspecified')=>{channelVerified=false;
  retryButton.hidden=closed||!window.lifestreamAuth?.session||!['audience_refresh_failed','audience_snapshot_parse','audience_stream_error'].includes(source);
  if(personalDeviceCurrent()&&!userLocked&&!pendingDeny()&&source!=='audience_owner_changed'){
   protect(snapshot,'Connection unavailable. Your personal session and conversation remain open. Retry when connected.','temporaryUnavailable',source);return;
  }
  protect(null,reason??(dailyView?'Reconnecting… Your privacy choice is unchanged.':'Privacy currency is being rechecked. Your manual choice has not been changed.'),'temporaryUnavailable',source);};
 const personalRequest=async(op,kind)=>{
  const auth=window.lifestreamAuth,current=op.owner.uc.read(),state=op.owner.uc.readScopeState();
  if(auth!==op.owner.auth||auth.session?.principalId!==op.owner.actorId||auth.session?.sessionId!==op.owner.session.sessionId||window.lifestreamUserContext!==op.owner.uc||state?.phase!=='ready'||state.busy!==false||current?.context.actorId!==op.owner.actorId||current.context.authenticatedSessionId!==op.owner.session.sessionId||!uuid(current.contextRef)||op.owner.uc.read()!==current)throw Error('changed');
  if(kind==='unlock'&&!exactOwner(op.owner))throw Error('changed');
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),5000);
  try{return await auth.request('/api/runtime/v1/audience/personal-session',{operation:kind,operationId:kind==='unlock'?op.unlockOperationId:op.lockOperationId,declarationId:op.id,expectedAudienceRevision:op.revision,expectedSessionRevision:op.owner.sessionRevision,endpointId:op.owner.endpointId,expectedEndpointRevision:op.endpointRevision,expectedPersonalSessionEpoch:op.personalEpoch},true,{headers:{'x-lifestream-user-context':current.contextRef},signal:controller.signal});}
  finally{clearTimeout(timeout);}
 };
 const locksInFlight=new Set(),lockOwners=new Map();
 const recordLock=op=>{
  if(op.lockConfirmed)return null;op.lockOperationId??=crypto.randomUUID();lockOwners.set(op.lockOperationId,op);
  const record={actorId:op.owner?.actorId??null,authenticatedSessionId:op.owner?.session?.sessionId??null,endpointId:op.owner?.endpointId??null,operationId:op.lockOperationId,declarationId:op.id,expectedAudienceRevision:Number.isSafeInteger(op.revision)?op.revision:null,expectedSessionRevision:Number.isSafeInteger(op.owner?.sessionRevision)?op.owner.sessionRevision:null,expectedEndpointRevision:Number.isSafeInteger(op.endpointRevision)?op.endpointRevision:null,expectedPersonalSessionEpoch:uuid(op.personalEpoch)?op.personalEpoch:null};
  if(denyRecords.size<16||denyRecords.has(record.operationId)){denyRecords.set(record.operationId,record);saveDeny();}else denyStoreFailed=true;return record;
 };
 const localLock=(reason='Private chats are locked.')=>{
  const op=operation;operation=null;operationSequence++;userLocked=true;if(op)op.retired=true;
  protect(null,reason,'manualLock');return op;
 };
 const readEndpoint=async owner=>{
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),5000);let value;
  try{value=await owner.auth.request('/api/runtime/v1/session-context',undefined,false,{headers:{'x-lifestream-user-context':owner.contextRef},signal:controller.signal});}finally{clearTimeout(timeout);}
  const endpoint=value?.endpoint;
  if(!exactOwner(owner)||value?.ended===true||value.revision!==owner.sessionRevision||value.contextGeneration!==value.revision||endpoint?.endpointId!==owner.endpointId||!Number.isSafeInteger(endpoint.configurationRevision)||endpoint.configurationRevision<1)throw Error('changed');
  owner.endpointRevision=endpoint.configurationRevision;return endpoint;
 };
 const readPersonal=async owner=>{
  const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),5000);let value;try{value=await owner.auth.request(owner.envelope.impersonating?'/api/runtime/v1/audience':'/api/runtime/v1/audience/personal-session',undefined,false,{headers:{'x-lifestream-user-context':owner.contextRef},signal:controller.signal});}finally{clearTimeout(timeout);}
  if(!exactOwner(owner)||!validSnapshot(value)||!uuid(value.personalSessionEpoch))throw Error('changed');
  return value;
 };
 const retryRecord=async record=>{
  if(closed||locksInFlight.has(record.operationId)||!matchesDeny(record)||record.actorId===null||record.authenticatedSessionId===null)return;
  const owner=capture();if(!owner||owner.actorId!==record.actorId||owner.session.sessionId!==record.authenticatedSessionId)return;
  locksInFlight.add(record.operationId);
  try{
   const personal=await readPersonal(owner);
   if(record.endpointId===null)record.endpointId=owner.endpointId;
   // A Lock withdraws only this actor/authenticated session. Known stale endpoint metadata is preserved; it does not admit Unlock.

   if(record.expectedEndpointRevision===null){const endpoint=await readEndpoint(owner);record.endpointId=owner.endpointId;record.expectedEndpointRevision=endpoint.configurationRevision;}
   record.expectedSessionRevision??=owner.sessionRevision;record.expectedAudienceRevision??=personal.revision;record.expectedPersonalSessionEpoch=personal.personalSessionEpoch;lastPersonalEpoch=personal.personalSessionEpoch;saveDeny();
   const result=await personalRequest({id:record.declarationId,lockOperationId:record.operationId,owner:{...owner,endpointId:record.endpointId,sessionRevision:record.expectedSessionRevision},revision:record.expectedAudienceRevision,endpointRevision:record.expectedEndpointRevision,personalEpoch:record.expectedPersonalSessionEpoch},'lock');
   if(!validSnapshot(result)||result.personalSessionEpoch!==record.expectedPersonalSessionEpoch||result.personalSessionEpoch!==lastPersonalEpoch)throw Error('unconfirmed');
   if(matchesDeny(record)&&userLocked&&record.endpointId===owner.endpointId&&revisionOwnerKey===currencyKey(owner,result.personalSessionEpoch))receive(result,result.personalSessionEpoch);
   const original=lockOwners.get(record.operationId);if(original)original.lockConfirmed=true;lockOwners.delete(record.operationId);if(denyRecords.get(record.operationId)===record){denyRecords.delete(record.operationId);saveDeny();}
   if(userLocked)status.textContent=denyStoreFailed?'Locked here. This browser couldn’t save your lock.':result.privateAllowed===false?'Private chats are locked.':'This page is covered. Choose Lock to lock all tabs.';
  }catch{if(!closed&&userLocked)status.textContent=denyStoreFailed?'Keep this page open until your lock is confirmed.':'Locked here. Waiting for confirmation.';}
  finally{locksInFlight.delete(record.operationId);controls();}
 };
 const retryPending=()=>{for(const record of [...denyRecords.values()])if(matchesDeny(record))void retryRecord(record);};
 const cleanup=op=>{if(op&&!op.documentRetired){const record=recordLock(op);if(record){status.textContent=denyStoreFailed?'Keep this page open until your lock is confirmed.':record.actorId===null?'Locked here. Sign in again to continue.':'Locked here. Waiting for confirmation.';void retryRecord(record);}}};
 const lock=()=>{
  const active=operation;localLock();const known=capture()??lastAcceptedOwner,auth=window.lifestreamAuth,session=auth?.session;
  // Every explicit Lock is a new command. Automatic retries keep the prior ID.
  // The target is last accepted public ownership metadata, never credentials.
  // Without any proven owner this remains an unresolved deny, not a grant or
  // an operation that can be borrowed by a later different sign-in.
  const owner=active?.owner??(known&&auth===known.auth&&session?.principalId===known.actorId&&session?.sessionId===known.session.sessionId?known:null);
  const op=active??{id:uuid(snapshot?.personalSessionId)?snapshot.personalSessionId:crypto.randomUUID(),owner:owner??(session&&uuid(session.principalId)&&uuid(session.sessionId)?{actorId:session.principalId,session:{sessionId:session.sessionId}}:null),revision:snapshot?.revision,endpointRevision:owner?.endpointRevision,personalEpoch:lastPersonalEpoch};
  const record=recordLock(op);if(record)void retryRecord(record);
 };
 const validSnapshot=value=>value&&Number.isSafeInteger(value.revision)&&value.revision>=0&&typeof value.privateAllowed==='boolean'&&(!Object.hasOwn(value,'personalSessionState')||['unlocked','locked','none'].includes(value.personalSessionState)&&(value.personalSessionId===null||uuid(value.personalSessionId))&&uuid(value.personalSessionEpoch));
 const receive=(value,sourceEpoch=null)=>{
  if(!validSnapshot(value)||sourceEpoch&&value.personalSessionEpoch!==sourceEpoch)throw Error('unavailable');if(value.revision<highestRevision)return;highestRevision=value.revision;
  if(value.personalSessionPolicy==='personalDevice')personalDeviceOwner=capture();
  else if(snapshot?.personalSessionPolicy==='personalDevice'&&!Object.hasOwn(value,'personalSessionPolicy'))value={...value,personalSessionPolicy:'personalDevice'};
  snapshot=value;if(uuid(value.personalSessionEpoch))lastPersonalEpoch=value.personalSessionEpoch;
  const op=operation,wasUnknown=!channelVerified;channelVerified=true;retryButton.hidden=true;
  // Personal sessions never manufacture a timed room declaration.
  if(pendingDeny()||['savedPreference','desktopDefault'].includes(value.personalSessionBasis)&&denyRecords.size>0){userLocked=true;protect(null,'Locked here. Waiting for confirmation.','manualLock');retryPending();return;}
  // A fresh sign-in may restore the server's saved browser permission. The
  // server proves its provenance and currency; no browser Unlock is invented.
  if(!operation&&!denyStoreFailed&&capture()&&value.privateAllowed===true&&value.personalSessionState==='unlocked'&&['savedPreference','desktopDefault'].includes(value.personalSessionBasis))userLocked=false;
  // A new process may re-admit the SAME durable owner from its already-current
  // saved policy. Retire only the old completed operation; do not invent Unlock
  // or turn server-confirmed continuity into a manual restriction.
  if(op?.state==='active'&&value.personalSessionEpoch!==op.personalEpoch&&!denyStoreFailed&&value.privateAllowed===true&&value.personalSessionState==='unlocked'&&['savedPreference','desktopDefault'].includes(value.personalSessionBasis)){
   const current=capture();
   if(current&&!identityLost(op.owner)&&current.session===op.owner.session&&['auth','uc','projection','actorId','effectiveUserId','installationId','contextRef','generation','authorityRevision','endpointId','sessionRevision'].every(key=>current[key]===op.owner[key])){
    operation=null;operationSequence++;op.retired=true;op.superseded=true;userLocked=false;protect(value,undefined,'temporaryRestored');return;
   }
  }
  if(op?.state==='active'){
   if(identityLost(op.owner)||value.personalSessionEpoch!==op.personalEpoch||!value.privateAllowed||value.personalSessionState!=='unlocked'){
    operation=null;operationSequence++;op.retired=true;userLocked=true;protect(null,'Private chats are paused.','scopeRestricted');return;
   }
   if(value.personalSessionId!==op.id){operation=null;operationSequence++;op.retired=true;}else op.revision=value.revision;
  }else if(op&&value.personalSessionState==='unlocked'&&value.personalSessionId!==op.id&&value.revision>op.revision){
   operation=null;operationSequence++;op.retired=true;op.superseded=true;userLocked=false;
  }else if(op&&value.classification==='shared'){
   operation=null;operationSequence++;op.retired=true;userLocked=true;protect(null,'Private chats are paused.','scopeRestricted');return;
  }
  protect(value,undefined,wasUnknown?'temporaryRestored':'authoritative');
 };
 let channelOwner=null;
 const stop=()=>{channelOwner=null;epoch++;events?.close();events=null;heartbeat=null;channelVerified=false;};
 const refresh=trigger=>{
  if(refreshPromise){refreshAgain=true;return refreshPromise;}
  refreshPromise=(async()=>{
   const source=['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-shell-scope','lifestream-session-projection-invalidated','lifestream-session-context'].includes(trigger)?'refresh:'+trigger:'refresh:initial_or_requested';stop();unknown(undefined,source);if(!window.lifestreamAuth?.session||closed)return;
   const auth=window.lifestreamAuth,session=auth.session,ticket=epoch,owner=capture();let value;
   if(owner){try{value=await readPersonal(owner);}catch(error){if(error?.status===401||error?.status===403&&snapshot?.personalSessionPolicy==='personalDevice'){personalDeviceOwner=null;userLocked=true;protect(null,'Sign in again to resume private chats.','scopeRestricted');throw error;}if(error?.status!==403)throw error;value=await auth.request('/api/runtime/v1/audience');}}else value=await auth.request('/api/runtime/v1/audience');
   if(ticket!==epoch||auth!==window.lifestreamAuth||auth.session!==session||closed)return;const streamSourceEpoch=value.personalSessionEpoch??null,ownerKey=currencyKey(owner,streamSourceEpoch);if(ownerKey!==revisionOwnerKey){revisionOwnerKey=ownerKey;highestRevision=-1;snapshot=null;}heartbeat=performance.now();
   channelOwner=owner;
   events=window.lifestreamAuthorityTransport.openAudience(owner);
   events.onmessage=event=>{if(ticket!==epoch||closed)return;try{heartbeat=performance.now();receive(JSON.parse(event.data),streamSourceEpoch);}catch{unknown(undefined,'audience_snapshot_parse');}};
   events.onerror=()=>{if(ticket===epoch&&!closed)unknown(undefined,'audience_stream_error');};events.onopen=()=>{if(ticket===epoch&&!closed&&!channelVerified)void refresh();};receive(value,streamSourceEpoch);
   retryPending();
  })().catch(()=>unknown(undefined,'audience_refresh_failed')).finally(()=>{refreshPromise=null;controls();if(refreshAgain&&!closed){refreshAgain=false;void refresh();}});return refreshPromise;
 };
 // Sharing is a temporary restriction on this sign-in. It must not write
 // a durable browser preference, and it must cover the page immediately.
 const desktopAction=async(event,kind)=>{
  const sharing=kind==='share',owner=capture();
  if(event?.isTrusted!==true||closed||changingDesktop||!owner||!sharing&&owner.actorId!==owner.effectiveUserId||
    !channelCurrent()||snapshot?.personalSessionPolicy==='personalDevice'||!uuid(snapshot?.personalSessionEpoch))return;
  if(sharing&&root.dataset.audienceProtected!=='false')return;
  const personalEpoch=snapshot.personalSessionEpoch;
  changingDesktop=true;
  localLock(sharing?'Pausing private chats…':'Resuming private chats…');
  const sequence=operationSequence,controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
  try{
   const key=window.localStorage?.getItem('lifestream.endpoint-key.v1');
   const browser={bindingKey:uuid(key)?key:null,pendingLock:denyStoreFailed||denyRecords.size>0};
   if(!sharing&&(!browser.bindingKey||browser.pendingLock))throw Error('unavailable');
   const value=await owner.auth.request('/api/runtime/v1/audience/desktop',{operation:kind,browser},true,
    {headers:{'x-lifestream-user-context':owner.contextRef},signal:controller.signal});
   if(sequence!==operationSequence||!exactOwner(owner)||!channelCurrent())return;
   if(!validSnapshot(value)||value.personalSessionEpoch!==personalEpoch||value.revision<highestRevision||
    (sharing?value.classification!=='shared'||value.privateAllowed:value.personalSessionState!=='unlocked'||!value.privateAllowed))throw Error('changed');
   changingDesktop=false;userLocked=sharing;
   receive(value,personalEpoch);
  }catch{
   if(sequence!==operationSequence||!exactOwner(owner))return;
   // An unconfirmed withdrawal falls back to the existing offline Lock queue.
   if(sharing)lock();
   else protect(null,'Private chats are still paused. Try again when you’re alone.','scopeRestricted');
  }finally{clearTimeout(timer);changingDesktop=false;controls();}
 };
 const unlock=async event=>{
  if(pendingDeny()||denyStoreFailed||denyRecords.size>=16){userLocked=true;status.textContent='Waiting for your lock to be confirmed.';retryPending();return;}
  if(event?.isTrusted!==true||document.hidden||(!document.hasFocus()&&!isPersonalDailyPersistentSession(window.lifestreamAuth?.session))||operation&&operation.state!=='active'||!channelCurrent())return;
  if(changingDesktop||channelOwner?.envelope?.impersonating||snapshot?.basis==='automatic'&&!snapshot.privateAllowed)return;
  if(snapshot?.classification==='shared'&&snapshot.personalSessionPolicy!=='personalDevice')return desktopAction(event,'resume');
  const owner=capture();if(!owner||!Number.isSafeInteger(snapshot?.revision)||!uuid(snapshot?.personalSessionEpoch))return;
  const op={id:crypto.randomUUID(),unlockOperationId:crypto.randomUUID(),personalEpoch:snapshot.personalSessionEpoch,owner,revision:snapshot.revision,state:'preparing',sequence:++operationSequence,retired:false};operation=op;userLocked=true;protect(null,'Resuming private chats…','temporaryUnavailable');
  try{
   const endpoint=await readEndpoint(owner);op.endpointRevision=endpoint.configurationRevision;
   if(operation!==op||op.retired||op.sequence!==operationSequence||!exactOwner(owner)){if(op.retired&&!op.superseded)cleanup(op);return;}
   if(!['desktopCompanion','personalCompanion'].includes(endpoint.endpointClass)||endpoint.privacyClass!=='personal'||endpoint.ownership!=='personal'||endpoint.health!=='healthy')throw Error('unavailable');
   op.state='unlocking';const value=await personalRequest(op,'unlock');
   if(operation!==op||op.retired||op.sequence!==operationSequence||!exactOwner(owner)){if(!op.superseded)cleanup(op);return;}
   if(!validSnapshot(value)||value.revision<highestRevision||value.personalSessionState!=='unlocked'||value.personalSessionId!==op.id||value.personalSessionEpoch!==op.personalEpoch||value.privateAllowed!==true||value.expiresAt!==null||value.leaseId!==null)throw Error('unavailable');
   op.state='active';userLocked=false;receive(value,op.personalEpoch);status.textContent=value.personalSessionPolicy==='personalDevice'?'Personal session unlocked. Use Lock or sign out when needed.':'Private session.';
  }catch{if(operation===op){localLock('We couldn’t resume private chats. This page stays locked.');cleanup(op);}}
  finally{if(op.retired&&!op.superseded)cleanup(op);controls();}
 };
 unlockButton.onclick=event=>void unlock(event);
 lockButton.onclick=()=>void lock();
 shareButton.onclick=event=>void desktopAction(event,'share');
 retryButton.onclick=()=>refresh();
 const onScope=()=>{
  if(operation&&identityLost(operation.owner)){const op=operation;operation=null;operationSequence++;op.retired=true;userLocked=true;protect(null,'Sign in again to resume private chats.','scopeRestricted');}
  controls();
 };
 // Re-announcing the identical native owner does not disconnect a current
 // authoritative privacy stream. Real scope loss and transport loss still
 // protect immediately; no grace period or stored grant is introduced.
 const refreshScope=event=>{onScope();if(root.dataset.audienceProtected==='false'&&channelCurrent()&&channelOwner&&exactOwner(channelOwner))return;void refresh(event?.type);};
 for(const event of ['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-shell-scope','lifestream-session-projection-invalidated','lifestream-session-context'])window.addEventListener(event,refreshScope);
 const timer=setInterval(()=>{if(!closed&&channelVerified&&channelOwner&&!exactOwner(channelOwner))unknown(undefined,'audience_owner_changed');if(snapshot?.expiresAt&&Date.parse(snapshot.expiresAt)<=Date.now())unknown(undefined,'audience_permission_expired');controls();},100);
 // Visibility affects only the borrowed display, never this declaration.
 document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!channelCurrent())void refresh();});
 window.addEventListener('storage',event=>{if(event.key!==denyKey)return;loadDeny();if(pendingDeny()||denyStoreFailed||['savedPreference','desktopDefault'].includes(snapshot?.personalSessionBasis)&&denyRecords.size>0){localLock('A requested Lock protects this page until confirmed.');retryPending();}});
 window.addEventListener('lifestream-browser-resumed',()=>{if(!closed)void refresh();});
 window.addEventListener('online',()=>{retryPending();void refresh();});window.addEventListener('offline',()=>unknown(undefined,'browser_offline'));
 window.addEventListener('pagehide',()=>{closed=true;operationSequence++;if(operation){operation.retired=true;operation.documentRetired=true;}unknown('This document is retired. Private displays are protected; your manual choice has not changed.');stop();clearInterval(timer);});
 void window.lifestreamAuth.ready.then(refresh).catch(()=>unknown());
})();
