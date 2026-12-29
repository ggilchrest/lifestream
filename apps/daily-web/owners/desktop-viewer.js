import {installDesktopTask} from '/daily/owners/desktop-task.js';
import {admitUnifiedDesktopProducer,unifiedDesktopConsumerPins} from '/daily/owners/unified-desktop-contracts.js';

const prefix='/api/runtime/v1/desktop-sessions',viewerPrefix='/api/runtime/v1/desktop-viewers';
const pin=unifiedDesktopConsumerPins['desktop-session'];
const uuid=value=>typeof value==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
const revision=value=>Number.isSafeInteger(value)&&value>=0;
const states=['unavailable','observing','assistantControlled','takeoverPending','humanControlledPaused','humanControlledActive','returnPending','paused','recoveryRequired'];
const privateScope=value=>value&&!value.protected&&value.privateAllowed!==false&&['actorId','effectiveUserId','authenticatedSessionId','contextRef','assistantId','conversationId'].every(key=>uuid(value[key]))&&revision(value.generation)&&revision(value.authorityRevision)?JSON.stringify(Object.fromEntries(['actorId','effectiveUserId','authenticatedSessionId','contextRef','assistantId','generation','authorityRevision','conversationId','endpointId'].map(key=>[key,value[key]??null]))):null;
const invalid=()=>new Error('The desktop owner returned unavailable or inconsistent control metadata.');
const exact=(o,keys)=>o&&typeof o==='object'&&!Array.isArray(o)&&Object.keys(o).length===keys.length&&keys.every(k=>Object.hasOwn(o,k));
const utc=s=>typeof s==='string'&&s.endsWith('Z')&&Number.isFinite(Date.parse(s));
const health=['container','display','source','bridge','guard','audio','saveStorage','stream'];
const capabilities=['observeVideo','observeAudio','pointer','keyboard','fullscreen','popout'];
// A valid picture, a writable workspace and a human input grant are three
// different things. An audio interruption alone must not take away video.
const canWatch=(session,surface)=>surface?.availability==='ready'&&session?.capabilities.includes('observeVideo')&&
 ['container','display','source','stream'].every(key=>session.health[key]==='ready');
const workspaceReady=(session,surface)=>canWatch(session,surface)&&!['unavailable','recoveryRequired'].includes(session.state)&&
 ['guard','bridge','saveStorage'].every(key=>session.health[key]==='ready');
const canControl=(session,surface)=>workspaceReady(session,surface)&&
 session.capabilities.includes('keyboard')&&session.capabilities.includes('pointer');
function session(value,scope){
 if(!exact(value,['schemaVersion','sessionId','workspaceId','resourceGroupId','effectiveUserId','assistantId','endpointRef','sessionEpoch','ownershipRevision','controlEpoch','state','owner','surfaces','capabilities','health','updatedAt'])||
   !utc(value.updatedAt)||!exact(value.health,[...health,'reasonCodes'])||!Array.isArray(value.health.reasonCodes)||
   value.health.reasonCodes.length>32||value.health.reasonCodes.some(code=>!/^\w[\w.-]{0,127}$/.test(code))||
   !Array.isArray(value.capabilities)||new Set(value.capabilities).size!==value.capabilities.length||
   value.capabilities.some(c=>!capabilities.includes(c))||!Array.isArray(value.surfaces)||
   value.surfaces.some(v=>!exact(v,['surfaceId','sourceBindingId','sourceRevision','kind','title','availability','reasonCode']))||
   value.owner!==null&&(!exact(value.owner,['kind','actorId','effectiveUserId','clientInstanceId','leaseId','expiresAt'])||
     !utc(value.owner.expiresAt)||value.owner.kind==='assistant'&&value.owner.clientInstanceId!==null||
     Date.parse(value.owner.expiresAt)<=Date.parse(value.updatedAt))||
   !!value.owner!==['assistantControlled','humanControlledPaused','humanControlledActive'].includes(value.state)||
   value.owner&&value.owner.kind!==(value.state==='assistantControlled'?'assistant':'human'))throw invalid();
 if(!value||value.schemaVersion!=='1.0.0'||!['sessionId','workspaceId','resourceGroupId','effectiveUserId','assistantId','endpointRef'].every(key=>uuid(value[key]))||value.effectiveUserId!==scope.effectiveUserId||value.assistantId!==scope.assistantId||!['sessionEpoch','ownershipRevision','controlEpoch'].every(key=>revision(value[key]))||!states.includes(value.state)||!Array.isArray(value.surfaces)||value.surfaces.length>16||!Array.isArray(value.capabilities)||value.capabilities.some(item=>!['observeVideo','observeAudio','pointer','keyboard','gameController','pauseGame','resumeGame','fullscreen','popout'].includes(item))||!value.health||!['container','display','source','bridge','guard','audio','saveStorage','stream'].every(key=>['ready','unavailable','unknown'].includes(value.health[key]))||!Number.isFinite(Date.parse(value.updatedAt)))throw invalid();
 if(value.surfaces.some(surface=>!uuid(surface.surfaceId)||!uuid(surface.sourceBindingId)||!revision(surface.sourceRevision)||!['browser','desktop'].includes(surface.kind)||!['ready','unavailable','stale'].includes(surface.availability)||typeof surface.title!=='string'||surface.title.length>256)||new Set(value.surfaces.map(surface=>surface.surfaceId)).size!==value.surfaces.length)throw invalid();
 if(value.owner&&(!['human','assistant'].includes(value.owner.kind)||!['actorId','effectiveUserId','leaseId'].every(key=>uuid(value.owner[key]))||value.owner.effectiveUserId!==value.effectiveUserId||value.owner.kind==='human'&&!uuid(value.owner.clientInstanceId)||!Number.isFinite(Date.parse(value.owner.expiresAt))))throw invalid();
 return structuredClone(value);
}
function admitted(envelope){if(!admitUnifiedDesktopProducer('desktop-session',envelope?.producerPin)||!admitUnifiedDesktopProducer('desktop-workspace',envelope?.workspacePin))throw invalid();return envelope;}

/** Canonical control metadata only. The media/input engine stays in the
 * producing owner's same-origin native client, behind its own host guard. */
export function createDesktopViewer({api,scope,uuid:identifier=()=>crypto.randomUUID(),now=()=>Date.now(),schedule=(callback,ms)=>setInterval(callback,ms),unschedule=handle=>clearInterval(handle),onRelease=()=>{},onMount=()=>{},onClear=()=>{}}){
 let disposed=false,key=null,generation=0,sequence=0,client=null,sessions=[],selected=null,surfaceId=null,viewer=null,clientPath=null,connected=false,readOnly=true,pending=null,busy=null,message='',poll=null,heartbeatSequence=0,heartbeatLease=null,eventSequence=0,heartbeatBusy=false,pollBusy=false,selection=0;
 const listeners=new Set(),positions=new Map(),conversations=new Map();let renewal=null,mediaGeneration=0;
 const ticket=()=>({key,generation,selection});
 const current=t=>!disposed&&t.key!==null&&t.key===key&&t.generation===generation&&t.selection===selection&&t.key===privateScope(scope());
 const surface=()=>selected?.surfaces.find(item=>item.surfaceId===surfaceId)??null;
 const owns=()=>!!selected?.owner&&selected.owner.kind==='human'&&selected.owner.clientInstanceId===client&&selected.owner.actorId===scope()?.actorId&&selected.owner.effectiveUserId===scope()?.effectiveUserId&&Date.parse(selected.owner.expiresAt)>now();
 const inputEnabled=()=>!!viewer&&connected&&!readOnly&&!pending&&!busy&&owns()&&selected.state==='humanControlledActive'&&canControl(selected,surface());
 const controlUnconfirmed=()=>selected?.state==='humanControlledActive'&&selected.owner?.clientInstanceId===client&&
  (!connected||!owns()||readOnly);
 const activityMessage=()=>{
  if(!selected||busy||pending)return message;
  if(selected.state==='recoveryRequired')return 'The workspace needs recovery. Check the previous action before continuing.';
  if(surface()?.availability==='stale')return 'The picture is out of date. Refresh to check for a current view.';
  if(!canWatch(selected,surface()))return 'This display is unavailable. Refresh to check the workspace.';
  if(selected.health.saveStorage!=='ready')return 'Workspace storage is unavailable. Changes are disabled here until storage recovers.';
  if(!workspaceReady(selected,surface()))return 'Input is unavailable. You can still watch or return to chat.';
  if(connected&&controlUnconfirmed())return 'Input is disabled here. Choose Stop before taking over again.';
  if(selected.health.audio==='unavailable')return message+' Workspace sound is unavailable.';
  return message;
 };
 const snapshot=()=>structuredClone({taskReady:!!workspaceReady(selected,surface()),controlUnconfirmed:controlUnconfirmed(),generation,clientInstanceId:client,sessions,conversationLinks:Object.fromEntries(conversations),session:selected,surface:surface(),viewer,clientPath,connected,readOnly,inputEnabled:inputEnabled(),pending,busy:!!busy,message:activityMessage(),protected:key===null});
 const emit=()=>{for(const fn of listeners)fn(snapshot());};
 const stopPoll=()=>{if(poll!==null)unschedule(poll);if(renewal!==null)unschedule(renewal);poll=null;renewal=null;heartbeatLease=null;heartbeatBusy=false;pollBusy=false;};
 const clearMedia=reason=>{mediaGeneration++;onRelease(reason);connected=false;readOnly=true;clientPath=null;onClear();stopPoll();};
 const protect=()=>{generation++;sequence++;selection++;clearMedia('scopeChanged');key=null;client=null;sessions=[];positions.clear();conversations.clear();selected=null;surfaceId=null;viewer=null;pending=null;busy=null;message='Activity is protected.';eventSequence=0;emit();};
 const sync=()=>{const next=privateScope(scope());if(next!==key){protect();key=next;message=next?'Refresh authorized activities.':'Activity is protected.';}return key!==null;};
 const request=async(path,options,t)=>{const value=await api(path,options);if(!current(t))throw invalid();return value;};
 const installSession=value=>{
  const next=session(value,scope());
  if(selected){
   if(['sessionId','workspaceId','resourceGroupId','endpointRef'].some(key=>next[key]!==selected[key])||
    next.sessionEpoch<selected.sessionEpoch||next.ownershipRevision<selected.ownershipRevision||
    next.controlEpoch<selected.controlEpoch||Date.parse(next.updatedAt)<Date.parse(selected.updatedAt))throw invalid();
   const source=next.surfaces.find(item=>item.surfaceId===surfaceId);
   if(next.sessionEpoch!==selected.sessionEpoch||!canWatch(next,source)||
      source.sourceRevision!==surface()?.sourceRevision||source.sourceBindingId!==surface()?.sourceBindingId||
      source.kind!==surface()?.kind){
    clearMedia('sourceChanged');viewer=null;
    message='The display changed. Refresh before choosing Watch again.';
   }else if(next.controlEpoch!==selected.controlEpoch||next.ownershipRevision!==selected.ownershipRevision||
     next.owner?.leaseId!==selected.owner?.leaseId||(!readOnly&&!canControl(next,source))){
    // Once the host withdraws input, later health messages alone cannot
    // re-enable it. Only a newly confirmed explicit handoff can do that.
    onRelease('controlChanged');readOnly=true;
   }
  }
  selected=next;sessions=sessions.map(item=>item.sessionId===next.sessionId?next:item);
  if(!owns()){onRelease('notOwner');readOnly=true;}
 };
 const operation=async(name,payload,t,{original=null}={})=>{if(!selected||!client)throw invalid();const requestRecord={schemaVersion:'1.0.0',operationId:identifier(),idempotencyKey:identifier(),sessionId:selected.sessionId,resourceGroupId:selected.resourceGroupId,clientInstanceId:client,expectedSessionEpoch:selected.sessionEpoch,expectedOwnershipRevision:selected.ownershipRevision,expectedControlEpoch:['describeSession','getOperation'].includes(name)?null:selected.controlEpoch,operation:name,payload};
  if(name==='attachViewer')pending={operationId:requestRecord.operationId,sessionId:requestRecord.sessionId,operation:name,
   expectedOwnershipRevision:requestRecord.expectedOwnershipRevision,expectedControlEpoch:requestRecord.expectedControlEpoch};
  const envelope=admitted(await request(prefix+'/'+selected.sessionId+'/operations',{method:'POST',body:JSON.stringify({producerPin:pin,request:requestRecord})},t)),result=envelope.result;
  if(!exact(envelope,['producerPin','workspacePin','result'])||!exact(result,['schemaVersion','operationId','status','sessionId','ownershipRevision','controlEpoch','state','error','result'])||
    result.schemaVersion!=='1.0.0'||result.operationId!==requestRecord.operationId||result.sessionId!==requestRecord.sessionId||!['accepted','completed','rejected','unknown'].includes(result.status)||!revision(result.ownershipRevision)||!revision(result.controlEpoch)||!states.includes(result.state))throw invalid();
  if(original&&result.status==='completed'&&result.result?.operationId!==original)throw invalid();
  return {request:requestRecord,result};
 };
 const describe=async t=>{const {result}=await operation('describeSession',{},t);if(result.status!=='completed')throw invalid();installSession(result.result);};
 const deny=error=>[401,403,423].includes(error?.status)||['unauthenticated','forbidden','scopeChanged'].includes(error?.code);
 const failed=(error,t)=>{if(!current(t))return;if(deny(error)){protect();return;}clearMedia('connectionLost');viewer=null;message=error?.status===404?'Hosting is not configured.':'The activity connection is unavailable. Refresh to reconnect in view-only mode.';emit();};
 async function refresh(){if(!sync()||typeof api!=='function')return false;const t=ticket(),seq=++sequence;try{if(!client){const registration=await request('/api/runtime/v1/desktop-clients',{method:'POST',body:'{}'},t);if(seq!==sequence)return false;if(!exact(registration,['schemaVersion','clientInstanceId'])||registration.schemaVersion!=='1.0.0'||!uuid(registration.clientInstanceId))throw invalid();client=registration.clientInstanceId;}
   const value=admitted(await request(prefix+'?assistantId='+encodeURIComponent(scope().assistantId),{},t));if(seq!==sequence)return false;if(!exact(value,['schemaVersion','producerPin','workspacePin','sessions','positions'])||value.schemaVersion!=='1.0.0'||
    !Array.isArray(value.sessions)||value.sessions.length>64||!Array.isArray(value.positions)||value.positions.length!==value.sessions.length)throw invalid();
   const next=value.sessions.map(item=>session(item,scope()));
   if(new Set(next.map(item=>item.sessionId)).size!==next.length||new Set(next.map(item=>item.resourceGroupId)).size!==next.length||
      next.some((s,i)=>{const p=value.positions[i];return !exact(p,['conversationId','sessionId','sessionEpoch','eventSequence'])||
       !uuid(p.conversationId)||p.sessionId!==s.sessionId||p.sessionEpoch!==s.sessionEpoch||!revision(p.eventSequence);}))throw invalid();
   positions.clear();conversations.clear();
   for(const p of value.positions){positions.set(p.sessionId,p.eventSequence);conversations.set(p.sessionId,p.conversationId);}
   sessions=next;
   if(selected){const nextSelected=next.find(item=>item.sessionId===selected.sessionId);if(nextSelected&&conversations.get(nextSelected.sessionId)===scope()?.conversationId){installSession(nextSelected);eventSequence=positions.get(nextSelected.sessionId);}else{clearMedia('sourceChanged');selected=null;surfaceId=null;viewer=null;}}
   message=next.length?(connected?'Connected to your workspace.':'Select a workspace to watch.'):'No workspace is configured.';emit();return true;
  }catch(error){failed(error,t);return false;}}
 async function select(sessionId,nextSurface){if(!sync()||busy||pending||conversations.get(sessionId)!==scope()?.conversationId)return false;const value=sessions.find(item=>item.sessionId===sessionId),item=value?.surfaces.find(entry=>entry.surfaceId===nextSurface);if(!item)return false;if(selected?.sessionId===sessionId&&surfaceId===nextSurface)return true;const t=ticket(),run={};busy=run;try{await detach();if(!current(t))return false;selection++;selected=sessions.find(s=>s.sessionId===sessionId)??value;surfaceId=nextSurface;eventSequence=positions.get(sessionId)??0;message=item.availability==='ready'?'Choose Watch to open a read-only view.':'This display is unavailable. Check the workspace and refresh.';emit();return true;}finally{if(busy===run){busy=null;emit();}}}
 async function detach(){const t=ticket(),old=viewer;clearMedia('detach');viewer=null;emit();if(!old||!current(t)||!selected||!client)return true;try{await operation('detachViewer',{viewerId:old.viewerId},t);if(current(t))await describe(t);return true;}catch(error){failed(error,t);return false;}}
 const mountedPath=(value,id)=>{if(typeof value!=='string'||value.includes('?')||value.includes('#')||value.includes('%')||value.includes('..')||value.includes('\\')||value!==viewerPrefix+'/'+id+'/client/')throw invalid();const url=new URL(value,'https://same-origin.invalid');if(url.origin!=='https://same-origin.invalid'||url.pathname!==value)throw invalid();return value;};
 async function attach(audioRequested=false){if(!sync()||busy||pending||conversations.get(selected?.sessionId)!==scope()?.conversationId||!canWatch(selected,surface()))return false;const t=ticket(),run={};busy=run;message='Attaching a read-only viewer…';emit();try{if(!await detach()||!current(t)||!canWatch(selected,surface()))return false;const {request:record,result}=await operation('attachViewer',{surfaceId,audioRequested:audioRequested===true},t);if(['accepted','unknown'].includes(result.status)){pending={operationId:record.operationId,sessionId:record.sessionId,operation:record.operation,expectedOwnershipRevision:record.expectedOwnershipRevision,expectedControlEpoch:record.expectedControlEpoch};message='Viewer attachment is unconfirmed. Check the original request before attaching again.';return false;}if(result.status==='rejected')pending=null;
    if(result.status==='rejected'&&result.error?.code==='backpressure'){
     message='Viewing is paused while capacity is limited. Choose Watch later to try again.';return false;
    }
    if(result.status!=='completed'||!exact(result.result,['viewerId','connectPath','expiresAt','transport','capabilities'])||
     !Array.isArray(result.result.capabilities)||!result.result.capabilities.includes('observeVideo')||
     result.result.capabilities.some(c=>c!=='observeVideo'&&(!audioRequested||c!=='observeAudio'))||!uuid(result.result?.viewerId)||result.result.transport!=='websocket'||Date.parse(result.result.expiresAt)<=now())throw invalid();const attachment=result.result,expected=viewerPrefix+'/'+attachment.viewerId;if(![expected,expected+'/stream'].includes(attachment.connectPath))throw invalid();
   pending=null;viewer=structuredClone(attachment);readOnly=true;const value=admitted(await request(expected+'/connect',{method:'POST',body:JSON.stringify({clientInstanceId:client})},t));if(!exact(value,['schemaVersion','producerPin','workspacePin','viewerId','connectPath','clientPath','expiresAt','sessionEpoch','surfaceId','sourceBindingId','sourceRevision','width','height'])||
     value.schemaVersion!=='1.0.0'||value.viewerId!==attachment.viewerId||value.connectPath!==attachment.connectPath||!utc(value.expiresAt)||
     Date.parse(value.expiresAt)<=now()||Date.parse(value.expiresAt)>now()+60000||value.sessionEpoch!==selected.sessionEpoch||
     value.sourceRevision!==surface().sourceRevision||value.surfaceId!==surfaceId||value.sourceBindingId!==surface().sourceBindingId||
     ![value.width,value.height].every(n=>revision(n)&&n>0&&n<=8192))throw invalid();clientPath=mountedPath(value.clientPath,attachment.viewerId);onMount(clientPath,attachment.viewerId);message='Read-only viewer is connecting. No control has been granted.';startPoll();return true;
  }catch(error){
   if(current(t)&&error?.status>=400&&error.status<500&&![408,425].includes(error.status))pending=null;
   failed(error,t);
   if(current(t)&&pending)message='The attachment is unconfirmed. Check its original result before trying again.';
   return false;
  }finally{if(busy===run){busy=null;emit();}}}
 const terminal=outcome=>outcome.status==='completed'||outcome.status==='rejected';
 const validateOutcome=(outcome,record)=>{if(!outcome||outcome.schemaVersion!=='1.0.0'||outcome.operationId!==record.operationId||outcome.sessionId!==record.sessionId||!['accepted','completed','rejected','unknown'].includes(outcome.status)||!revision(outcome.ownershipRevision)||!revision(outcome.controlEpoch)||!states.includes(outcome.state)||['accepted','completed'].includes(outcome.status)&&(outcome.ownershipRevision<record.expectedOwnershipRevision||outcome.controlEpoch<record.expectedControlEpoch))throw invalid();if(outcome.status==='completed'){if(['takeOver','transferHumanControl','returnToAssistant'].includes(record.operation)&&!uuid(outcome.result?.transitionId)||record.operation==='pause'&&!uuid(outcome.result?.pauseReceiptId))throw invalid();}return outcome;};
 async function reconcile(outcome,original,t){
  // A confirmed write stays confirmed even if its following snapshot is unavailable.
  if(!terminal(outcome)){message='Control is unconfirmed. Check the original request before continuing.';return false;}
  pending=null;
  try{await describe(t);}catch(error){if(!current(t))return false;failed(error,t);if(!current(t))return false;message='The original operation is '+outcome.status+'; its updated view is unavailable. Refresh before any new control action.';return outcome.status==='completed';}
  if(outcome.status==='completed'&&original.operation==='attachViewer'){
   if(!uuid(outcome.result?.viewerId))throw invalid();
   // Retire a confirmed but never mounted attachment. A new visible stream
   // always starts with a fresh, single-use grant and an empty decoder.
   await operation('detachViewer',{viewerId:outcome.result.viewerId},t);
   await describe(t);message='The previous attachment is closed. Choose Watch to connect again.';return true;
  }
  if(outcome.status==='completed'&&['takeOver','transferHumanControl'].includes(original.operation)&&viewer&&connected&&owns()&&selected.controlEpoch===outcome.controlEpoch&&selected.ownershipRevision===outcome.ownershipRevision&&canControl(selected,surface()))readOnly=false;
  message=outcome.status==='rejected'?'The requested handoff was denied. Refresh to check current control.':
    selected.state==='humanControlledActive'&&owns()&&!readOnly?'You control this workspace. Press Escape to stop.':
    selected.state==='paused'?'Paused. Start a fresh task to resume Assistant work.':
    selected.state==='assistantControlled'?'The Assistant has current control.':'Control updated.';
  return outcome.status==='completed';
 }
 async function query(){
  if(!sync()||!pending||busy)return false;
  const t=ticket(),original=pending,run={};busy=run;emit();
  try{const {result}=await operation('getOperation',{targetOperationId:original.operationId},t,{original:original.operationId});if(result.status!=='completed')throw invalid();const outcome=validateOutcome(result.result,original);return await reconcile(outcome,original,t);}
  catch(error){failed(error,t);return false;}
  finally{if(busy===run){busy=null;emit();}}
 }
 async function mutate(name){
  if(!sync()||busy||pending||!selected||!surface()||!['takeOver','transferHumanControl','pause','returnToAssistant'].includes(name))return false;
  if(['takeOver','transferHumanControl'].includes(name)&&(!viewer||!connected||!canControl(selected,surface())))return false;
  const t=ticket(),run={};busy=run;readOnly=true;onRelease('controlTransition');message=name==='pause'?'Stopping input…':'Checking access and releasing the previous controls…';
  const record={schemaVersion:'1.0.0',operationId:identifier(),idempotencyKey:identifier(),sessionId:selected.sessionId,resourceGroupId:selected.resourceGroupId,clientInstanceId:client,expectedSessionEpoch:selected.sessionEpoch,expectedOwnershipRevision:selected.ownershipRevision,expectedControlEpoch:selected.controlEpoch,operation:name,payload:name==='takeOver'?{surfaceId}:name==='transferHumanControl'?{destinationClientInstanceId:client}:{}};
  pending={operationId:record.operationId,sessionId:record.sessionId,operation:name,expectedOwnershipRevision:record.expectedOwnershipRevision,expectedControlEpoch:record.expectedControlEpoch};emit();
  try{const value=admitted(await request(prefix+'/'+record.sessionId+'/operations',{method:'POST',body:JSON.stringify({producerPin:pin,request:record})},t));return await reconcile(validateOutcome(value.result,record),record,t);}
  catch(error){if(current(t)){if(deny(error))protect();else if(Number.isInteger(error?.status)&&error.status>=400&&error.status<500&&![408,425].includes(error.status)){pending=null;readOnly=true;message='The control request was rejected. Refresh and review a new explicit action.';}else{clearMedia('operationUnknown');message='The handoff result is unknown. Check the original request before continuing.';}}return false;}
  finally{if(busy===run){busy=null;emit();}}
 }
 async function pollEvents(){
  if(!sync()||pollBusy||busy||!viewer||!selected||!client)return false;
  const t=ticket(),id=selected.sessionId,after=eventSequence,media=mediaGeneration;
  pollBusy=true;
  try{
   const value=admitted(await request(prefix+'/'+id+'/events?clientInstanceId='+encodeURIComponent(client)+'&after='+after,{},t));
   if(media!==mediaGeneration||after!==eventSequence||busy)return false;
   if(!exact(value,['schemaVersion','producerPin','workspacePin','sessionId','after','sequence','gap','events'])||
      value.schemaVersion!=='1.0.0'||value.sessionId!==id||value.after!==after||!revision(value.sequence)||
      typeof value.gap!=='boolean'||!Array.isArray(value.events)||value.events.length>64)throw invalid();
   if(value.gap||value.sequence!==after+value.events.length||value.events.some((event,i)=>event.eventSequence!==after+i+1)){
    clearMedia('eventGap');viewer=null;
    if(!await refresh()||!current(t)||pending||surface()?.availability!=='ready')return false;
    message='The activity changed. Reconnecting in view-only mode.';emit();
    return attach();
   }
   for(const event of value.events){
    if(!exact(event,['schemaVersion','eventId','eventSequence','sessionId','sessionEpoch','ownershipRevision','controlEpoch','type',
       'occurredAt','operationId','snapshot'])||event.schemaVersion!=='1.0.0'||!uuid(event.eventId)||event.sessionId!==id||
       !utc(event.occurredAt)||!['stateChanged','sourceChanged','operationCompleted','authorizationRevoked','streamDegraded'].includes(event.type)||
       event.sessionEpoch!==event.snapshot?.sessionEpoch||event.controlEpoch!==event.snapshot?.controlEpoch||
       event.ownershipRevision!==event.snapshot?.ownershipRevision||event.operationId!==null&&!uuid(event.operationId))throw invalid();
    const next=session(event.snapshot,scope());
    eventSequence=event.eventSequence;
    if(next.sessionId!==id)throw invalid();
    if(next.sessionEpoch<selected.sessionEpoch||next.controlEpoch<selected.controlEpoch||next.ownershipRevision<selected.ownershipRevision)continue;
    if(next.sessionEpoch===selected.sessionEpoch&&next.controlEpoch===selected.controlEpoch&&
       next.ownershipRevision===selected.ownershipRevision&&Date.parse(next.updatedAt)<Date.parse(selected.updatedAt))continue;
    if(event.type==='authorizationRevoked'){protect();return false;}
    installSession(next);
    if(!pending&&!busy&&!owns()&&connected)message=next.state==='assistantControlled'?'You can take over or stop this task.':
     next.state==='humanControlledActive'?'Control moved to another view.':
     next.state==='paused'?'Input is paused. Check the task status before continuing.':'Watching this activity.';
   }
   emit();return true;
  }catch(error){if(media===mediaGeneration)failed(error,t);return false;}
  finally{if(current(t)&&media===mediaGeneration)pollBusy=false;}
 }
 async function heartbeat(){
  if(!sync()||busy||heartbeatBusy||!viewer||!connected||readOnly||pending||!owns())return false;
  const t=ticket(),lease=selected.owner.leaseId,media=mediaGeneration;
  if(heartbeatLease!==lease){heartbeatLease=lease;heartbeatSequence=0;}
  heartbeatBusy=true;
  try{
   const {result}=await operation('heartbeat',{leaseId:lease,sequence:++heartbeatSequence},t);
   if(media!==mediaGeneration||lease!==selected?.owner?.leaseId||busy||pending)return false;
   if(result.status==='rejected'&&['revisionConflict','staleEpoch','notOwner','leaseExpired','controlBusy'].includes(result.error?.code)){
    // A transfer can arrive between the old viewer's last event and its
    // next heartbeat. Keep only observation after a fresh authorized read.
    readOnly=true;onRelease('leaseChanged');emit();
    await describe(t);
    if(media===mediaGeneration){
     message=selected?.state==='humanControlledActive'&&!owns()?'Control moved to another view.':'Your input lease ended.';
     emit();
    }
    return false;
   }
   const expiry=result.result?.expiresAt;
   if(result.status!=='completed'||!utc(expiry)||Date.parse(expiry)<=now()||result.controlEpoch!==selected.controlEpoch||
      result.ownershipRevision!==selected.ownershipRevision)throw invalid();
   if(Date.parse(expiry)>Date.parse(selected.owner.expiresAt))installSession({...selected,owner:{...selected.owner,expiresAt:expiry}});
   emit();return true;
  }catch(error){if(media===mediaGeneration&&!busy&&lease===selected?.owner?.leaseId)failed(error,t);return false;}
  finally{if(current(t)&&media===mediaGeneration)heartbeatBusy=false;}
 }
 function startPoll(){
  stopPoll();
  // The lease must not depend on the next event page or the video decoder.
  renewal=schedule(()=>void heartbeat(),1000);
  poll=schedule(()=>void pollEvents(),750);
 }
 return {snapshot,refresh,select,attach,detach,query,mutate,pollEvents,heartbeat,protect,releaseInput(reason='release'){
   const active=inputEnabled();onRelease(reason);readOnly=true;emit();
   if(active)void mutate('pause');
  },connected(id){if(!sync()||id!==viewer?.viewerId)return false;connected=true;message='Take over to use the keyboard and pointer.';emit();return true;},disconnected(reason){
   clearMedia('connectionLost');viewer=null;
   message=reason==='viewerCapacity'?'Viewing paused to free capacity. Choose Watch later to reconnect.':
    'Viewer disconnected. Input stopped here. Refresh to check control, then choose Watch to reconnect.';
   emit();
  },subscribe(fn){listeners.add(fn);fn(snapshot());return()=>listeners.delete(fn);},dispose(){disposed=true;generation++;clearMedia('dispose');sessions=[];selected=null;viewer=null;listeners.clear();}};
}

export function installDesktopViewer({anchor,api,scope,document:doc=document,window:win=window,onRefreshSelection,...options}){
 const make=(tag,text)=>{const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
 const root=make('section');root.className='desktop-viewer';root.setAttribute('aria-label','Desktop activity viewer');
 const controls=make('div');controls.className='desktop-controls';
 const status=make('p'),owner=make('strong'),display=make('div'),detail=make('p'),soundNotice=make('p');
 soundNotice.setAttribute('role','status');soundNotice.hidden=true;
 status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 display.className='desktop-viewer-display';
 const buttons=new Map();
 for(const [id,label] of [['refresh','Refresh'],['attach','Watch'],['sound','Watch with audio'],['takeOver','Take over'],
  ['transferHumanControl','Control here'],['pause','Stop'],['returnToAssistant','Return to Assistant'],['query','Check result']]){
  const button=make('button',label);button.type='button';button.dataset.desktopAction=id;buttons.set(id,button);controls.append(button);
 }
 detail.textContent='Clipboard and file transfer are off. Escape releases control.';
 root.append(owner,controls,status,soundNotice,display,detail);anchor.append(root);
 let frame=null,visible=true,disposed=false,inputAdmission=null;
 const post=(action,data={})=>frame?.contentWindow?.postMessage({type:'lifestream-desktop-viewer',
  viewerId:frame.dataset.desktopViewer,action,...data},win.location.origin);
 const release=reason=>{
  try{post('releaseInputs',{reason});}catch{/* Closing also revokes the input lease. */}
  try{doc.exitPointerLock?.();}catch{/* No pointer was captured. */}
 };
 const clear=()=>{
  inputAdmission=null;
  soundNotice.hidden=true;soundNotice.textContent='';delete soundNotice.dataset.delay;
  if(frame){frame.src='about:blank';frame.remove();frame=null;}
  display.replaceChildren();
 };
 const model=createDesktopViewer({...options,api,scope,onRelease:release,onClear:clear,onMount(path,id){
  clear();frame=make('iframe');frame.title='View-only activity';
  frame.dataset.desktopViewer=id;frame.referrerPolicy='no-referrer';
  frame.setAttribute('sandbox','allow-scripts allow-same-origin');
  frame.setAttribute('allow',"camera 'none'; microphone 'none'; clipboard-read 'none'; clipboard-write 'none'");
  frame.src=path;display.append(frame);
 }});
 let reviewing=false;
 const render=state=>{
  const selected=state.session,own=selected?.owner?.clientInstanceId===state.clientInstanceId&&!!state.clientInstanceId;
  const active=selected?.state;
  const words={unavailable:'Unavailable',observing:state.connected?'Watching only':'Ready to watch',assistantControlled:'Assistant in control',
   takeoverPending:'Releasing previous controls',humanControlledPaused:'Input paused',humanControlledActive:own?'You have control':'Controlled in another view',
   returnPending:'Checking the current workspace',paused:'Paused',recoveryRequired:'Recovery required'};
  owner.textContent=state.protected?'Protected':state.pending||state.controlUnconfirmed?'Control unconfirmed':words[active]??'No activity selected';
  const waiting=reviewing&&active==='assistantControlled'&&state.connected&&!state.busy&&!state.pending;
  if(waiting)owner.textContent='Waiting for your review';
  status.textContent=waiting?'Check the page before approving or declining.':state.message;
  root.dataset.desktopState=state.protected?'protected':state.controlUnconfirmed?'unavailable':active??'unavailable';
  root.dataset.media=state.connected?'connected':frame?'connecting':'off';
  if(frame){
   frame.inert=!state.inputEnabled;
   const admission=state.inputEnabled?selected?.owner?.leaseId:null;
   if(inputAdmission!==admission){
    inputAdmission=admission;
    post('setInputEnabled',{enabled:!!admission,lease:admission?{
      leaseId:admission,clientInstanceId:state.clientInstanceId,sessionEpoch:selected.sessionEpoch,
      controlEpoch:selected.controlEpoch,ownershipRevision:selected.ownershipRevision,
      sourceRevision:state.surface.sourceRevision}:null});
   }
   frame.title=state.inputEnabled?'Workspace under your control':'View-only activity';
  }
  const available=visible&&!state.protected&&!state.busy&&!state.pending;
  const show=(name,condition,enabled=available)=>{const b=buttons.get(name);b.hidden=!condition;b.disabled=!condition||!enabled;};
  const control=canControl(selected,state.surface);
  show('refresh',!frame&&!state.pending,!state.busy);
  show('attach',!frame&&!!state.surface&&!state.pending,available&&canWatch(selected,state.surface));
  const audio=state.viewer?.capabilities.includes('observeAudio');
  show('sound',!!frame&&selected?.capabilities.includes('observeAudio')&&!own,available&&state.connected);
  buttons.get('sound').textContent=audio?'Mute':'Watch with audio';
  show('takeOver',control&&['observing','assistantControlled','paused'].includes(active),available&&state.connected);
  show('transferHumanControl',control&&selected?.owner?.kind==='human'&&!own,available&&state.connected);
  show('pause',!!selected&&['assistantControlled','humanControlledActive','recoveryRequired'].includes(active),available);
  show('returnToAssistant',own&&active==='humanControlledActive',available&&state.inputEnabled);
  show('query',!!state.pending,!state.busy);
  detail.hidden=!frame;
 };
 const unsubscribe=model.subscribe(render);
 const tasks=installDesktopTask({model,api,scope,anchor:root,document:doc,
  onReview:value=>{reviewing=value;if(!disposed)render(model.snapshot());}});
 // A revocation clears the binding as well as the frame. Only the shell
 // can match a newly authorized surface to this tab and conversation.
 // Refresh must never attach a stream or request control.
 buttons.get('refresh').onclick=()=>{
  if(disposed||!visible)return;
  if(onRefreshSelection&&!model.snapshot().session)return onRefreshSelection();
  return model.refresh();
 };
 buttons.get('attach').onclick=()=>model.attach();
 buttons.get('sound').onclick=()=>model.attach(!model.snapshot().viewer?.capabilities.includes('observeAudio'));
 buttons.get('query').onclick=()=>model.query();
 for(const action of ['takeOver','transferHumanControl','pause','returnToAssistant'])buttons.get(action).onclick=()=>model.mutate(action);
 const escape=event=>{if(event.key==='Escape')model.releaseInput('escape');};
 const hidden=()=>{if(doc.hidden){release('hidden');void model.detach();}};
 const received=event=>{
  const current=model.snapshot();
  if(!frame||event.source!==frame.contentWindow||event.origin!==win.location.origin||
   event.data?.type!=='lifestream-desktop-viewer'||event.data.viewerId!==current.viewer?.viewerId)return;
  const action=event.data.event;
  if(action==='ready')post('connect',{clientInstanceId:current.clientInstanceId});
  else if(action==='connected')model.connected(event.data.viewerId);
  else if(['soundUnavailable','soundInterrupted'].includes(action)&&current.viewer.capabilities.includes('observeAudio')){
   delete soundNotice.dataset.delay;
   soundNotice.textContent=action==='soundInterrupted'?
    'Sound was interrupted. You can keep watching. To start fresh, stop control if needed, choose Mute, then Watch with audio.':
    'Sound is unavailable in this browser. The picture is still available.';
   soundNotice.hidden=false;
  }
  else if(['soundDelayed','soundDelayCleared'].includes(action)&&current.viewer.capabilities.includes('observeAudio')&&
    (soundNotice.hidden||soundNotice.dataset.delay==='true')){
   if(action==='soundDelayed'){
    soundNotice.dataset.delay='true';
    soundNotice.textContent='Sound may lag behind the picture. For closer sync, try a lower-latency audio output.';
    soundNotice.hidden=false;
   }else{
    delete soundNotice.dataset.delay;soundNotice.textContent='';soundNotice.hidden=true;
   }
  }
  else if(action==='disconnected'||action==='viewerCapacity')model.disconnected(action);
  else if(action==='geometryChanged'||action==='escape')model.releaseInput(action);
 };
 win.addEventListener('message',received);win.addEventListener('keydown',escape);
 doc.addEventListener('visibilitychange',hidden);
 return {root,model,mountTo(host){if(root.parentElement!==host)host.append(root);},
  refresh:()=>model.refresh(),setVisible(value){const changed=visible!==!!value;visible=!!value;root.hidden=!visible;
   if(changed&&!visible){release('hidden');void model.detach();}render(model.snapshot());tasks.refresh();},
  select:(...args)=>model.select(...args),releaseInput:reason=>model.releaseInput(reason),
  clear:()=>model.protect(),snapshot:model.snapshot,dispose(){
   if(disposed)return;disposed=true;release('dispose');tasks.dispose();model.dispose();unsubscribe();clear();
   win.removeEventListener('message',received);win.removeEventListener('keydown',escape);
   doc.removeEventListener('visibilitychange',hidden);root.remove();
  }};
}
