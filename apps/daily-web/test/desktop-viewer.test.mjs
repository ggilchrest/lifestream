import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {randomUUID as id} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {unifiedDesktopConsumerPins as pins} from '../owners/unified-desktop-contracts.js';

const moduleUrl=source=>'data:text/javascript;base64,'+Buffer.from(source).toString('base64');
const source=name=>readFileSync(new URL('../owners/'+name,import.meta.url),'utf8')
 .replaceAll("'/daily/owners/unified-desktop-contracts.js'",JSON.stringify(new URL('../owners/unified-desktop-contracts.js',import.meta.url).href));
const {createDesktopViewer}=await import(moduleUrl(source('desktop-viewer.js')
 .replace("'/daily/owners/desktop-task.js'",JSON.stringify(moduleUrl(source('desktop-task.js'))))));
const version={schemaVersion:'1.0.0'};
const packet={producerPin:pins['desktop-session'],workspacePin:pins['desktop-workspace']};
async function fixture(t){
 const stamp=offset=>new Date(Date.now()+offset).toISOString();
 let scope={actorId:id(),effectiveUserId:id(),authenticatedSessionId:id(),contextRef:id(),assistantId:id(),
  conversationId:id(),privateAllowed:true,generation:0,authorityRevision:1};
 const surface={surfaceId:id(),sourceBindingId:id(),sourceRevision:2,title:'Editor',kind:'desktop',availability:'ready',reasonCode:null};
 const session={...version,sessionId:id(),resourceGroupId:id(),workspaceId:id(),assistantId:scope.assistantId,
  effectiveUserId:scope.effectiveUserId,endpointRef:id(),sessionEpoch:1,controlEpoch:0,ownershipRevision:0,owner:null,
  state:'observing',surfaces:[surface],capabilities:['observeVideo','keyboard','pointer','fullscreen'],
  health:{container:'ready',display:'ready',source:'ready',stream:'ready',guard:'ready',audio:'unknown',saveStorage:'ready',
   bridge:'ready',reasonCodes:[]},updatedAt:stamp(0)};
 const positions=()=>[{sessionId:session.sessionId,sessionEpoch:1,conversationId:f.link??scope.conversationId,eventSequence:f.sequence}];
 const timers=new Map(),calls=[],mounts=[],clientInstanceId=id(),responses=new Map();
 const f={calls,mounts,timers,sequence:27,session,offer:null,skip:null,events:null,changed:false};
 const api=async(path,options)=>{
  if(path.endsWith('clients'))return {...version,clientInstanceId};
  if(path.includes('?assistantId='))return {...packet,...version,sessions:[session],positions:positions()};
  if(path.includes('/events?')){
   const after=Number(new URL(path,'http://localhost').searchParams.get('after'));calls.push(['poll',after]);
   return f.events?f.events(after):{...packet,...version,gap:false,sessionId:session.sessionId,after,sequence:after,events:[]};
  }
  if(path.endsWith('/connect')){
   const {viewerId,connectPath,expiresAt}=f.offer;
   return {...packet,...version,viewerId,connectPath,expiresAt,clientPath:connectPath+'/client/',sessionEpoch:1,sourceRevision:f.changed?4:2,
    surfaceId:surface.surfaceId,sourceBindingId:surface.sourceBindingId,width:1024,height:720};
  }
  const r=JSON.parse(options.body).request,name=r.operation;calls.push([name,r.operationId]);
  if(name==='attachViewer'){
   const viewerId=id();
   f.offer={viewerId,connectPath:'/api/runtime/v1/desktop-viewers/'+viewerId,expiresAt:stamp(50000),transport:'websocket',capabilities:['observeVideo']};
  }
  if(name==='takeOver'){
   session.ownershipRevision++;session.controlEpoch++;session.state='humanControlledActive';
   session.owner={actorId:scope.actorId,effectiveUserId:scope.effectiveUserId,kind:'human',clientInstanceId,leaseId:id(),expiresAt:stamp(3000)};
  }
  const answer={...version,sessionId:session.sessionId,operationId:r.operationId,error:null,status:'completed',state:session.state,
   ownershipRevision:session.ownershipRevision,controlEpoch:session.controlEpoch,result:name==='getOperation'?responses.get(r.payload.targetOperationId):
    name==='describeSession'?structuredClone(session):name==='heartbeat'?{expiresAt:stamp(3000)}:name==='attachViewer'?f.offer:
    name==='detachViewer'?{detached:true}:{transitionId:id()}};
  if(name==='heartbeat'&&f.transfer){
   session.ownershipRevision+=2;session.controlEpoch++;
   session.owner={...session.owner,leaseId:id(),clientInstanceId:id()};
   answer.status='rejected';answer.result=null;answer.error={code:'staleEpoch'};
  }
  responses.set(r.operationId,answer);
  if(f.skip===name){f.skip=null;throw Error('lost');}
  return {...packet,result:answer};
 };
 const model=createDesktopViewer({api,scope:()=>scope,schedule:(fn,ms)=>{timers.set(ms,fn);return ms;},
  unschedule:timer=>timers.delete(timer),uuid:id,onMount:(path,id)=>mounts.push({id,path})});
 t.after(()=>model.dispose());
 assert.ok(await model.refresh());
 assert.ok(await model.select(session.sessionId,surface.surfaceId));
 return {model,state:f,withdraw:()=>{scope={...scope,privateAllowed:false};}};
}
test('a slow event page cannot stall the one-second input lease or authorize a stale response',async t=>{
 const {model,state:f,withdraw}=await fixture(t);
 assert.ok(await model.attach());model.connected(f.offer.viewerId);
 assert.ok(await model.mutate('takeOver'));assert.ok(model.snapshot().inputEnabled);
 const wait=Promise.withResolvers();f.events=()=>wait.promise;
 const pending=model.pollEvents();
 assert.ok(await model.heartbeat());
 assert.deepEqual(f.calls.slice(-2).map(r=>r[0]),['poll','heartbeat']);
 assert.equal(f.calls.find(r=>r[0]==='poll')[1],27);
 withdraw();model.protect();wait.resolve({});await pending;
 assert.equal(model.snapshot().inputEnabled,false);assert.equal(model.snapshot().viewer,null);assert.equal(f.timers.size,0);
});
test('event loss uses a newly confirmed sequence and a fresh read-only attachment',async t=>{
 const {model,state:f}=await fixture(t);
 await model.attach();const first=f.offer.viewerId;model.connected(first);
 f.events=async after=>{f.sequence=87;return {...packet,...version,after,sessionId:f.session.sessionId,gap:true,events:[],sequence:87};};
 await model.pollEvents();
 assert.notEqual(f.offer.viewerId,first);assert.equal(model.snapshot().inputEnabled,false);assert.equal(model.snapshot().connected,false);
 f.events=null;await model.pollEvents();assert.deepEqual(f.calls.at(-1),['poll',87]);
});
test('unknown attach and takeover replies can only be reconciled from their exact original operation IDs',async t=>{
 const {model,state:f}=await fixture(t);f.skip='attachViewer';
 assert.equal(await model.attach(),false);assert.ok(model.snapshot().pending);
 assert.ok(await model.query());assert.deepEqual(f.calls.map(v=>v[0]),['attachViewer','getOperation','describeSession','detachViewer','describeSession']);
 await model.attach();model.connected(f.offer.viewerId);f.skip='takeOver';
 assert.equal(await model.mutate('takeOver'),false);
 assert.equal(await model.mutate('takeOver'),false);assert.equal(model.snapshot().inputEnabled,false);
 await model.query();assert.equal(f.calls.filter(r=>r[0]==='takeOver').length,1);assert.equal(model.snapshot().inputEnabled,false);
});
test('a changed source, unrecognized capability or version never reaches a live decoder',async t=>{
 const {model,state:f}=await fixture(t);f.changed=true;
 assert.equal(await model.attach(),false);assert.equal(f.mounts.length,0);
 f.session.capabilities.push('unmediatedInput');
 assert.equal(await model.refresh(),false);assert.equal(model.snapshot().inputEnabled,false);
});

test('a transfer between event and renewal keeps the former tab as a confirmed read-only observer',async t=>{
 const {model,state:f}=await fixture(t);
 await model.attach();model.connected(f.offer.viewerId);
 assert.ok(await model.mutate('takeOver'));assert.ok(model.snapshot().inputEnabled);
 f.transfer=true;
 assert.equal(await model.heartbeat(),false);
 const state=model.snapshot();
 assert.equal(state.inputEnabled,false);assert.equal(state.connected,true);
 assert.equal(state.readOnly,true);assert.equal(state.viewer.viewerId,f.offer.viewerId);
 assert.notEqual(state.session.owner.clientInstanceId,state.clientInstanceId);
});

test('the playback adapter refuses an unrecognized module and a silent viewer has no playback worker',async()=>{
 const {installDesktopSound,verifiedPlaybackSource}=await import('../owners/desktop-audio.js');
 const path='data:text/javascript;charset=utf-8,';
 for(const value of [null,'https://example.invalid','data:text/plain,hidden',path+'invalid',path+'x'.repeat(100001)]){
  await assert.rejects(()=>verifiedPlaybackSource(value),/Unexpected audio/);
 }
 let attempts=0,notices=0;
 for(const granted of [false,true]){
  class AudioWorklet{addModule(){attempts++;}}
  installDesktopSound({AudioWorklet},granted,()=>notices++);
  await assert.rejects(()=>new AudioWorklet().addModule(path+'unrecognized'));
  assert.equal(notices,Number(granted));
  assert.equal(attempts,0);
 }
 installDesktopSound({},false,()=>notices++);
 assert.equal(notices,1);
 installDesktopSound({},true,()=>notices++);
 assert.equal(notices,2);
});


test('a pressure pause withdraws old input and explains how to request a fresh view',async t=>{
 const {model,state:f}=await fixture(t);
 await model.attach();model.connected(f.offer.viewerId);
 await model.mutate('takeOver');assert.equal(model.snapshot().controlUnconfirmed,false);
 model.disconnected('viewerCapacity');
 assert.equal(model.snapshot().viewer,null);assert.equal(model.snapshot().controlUnconfirmed,true);
 assert.equal(model.connected(f.offer.viewerId),false);
 assert.equal(model.snapshot().connected,false);assert.equal(model.snapshot().inputEnabled,false);
 assert.match(model.snapshot().message,/capacity.+Watch/i);
 assert.equal(f.calls.filter(x=>x[0]==='attachViewer').length,1);
});

async function projection(t){
 const {model,state}=await fixture(t);
 assert.ok(await model.attach());model.connected(state.offer.viewerId);
 const send=async patch=>{
  const next=structuredClone(state.session);patch(next);state.events=after=>({...packet,...version,
   sessionId:next.sessionId,after,sequence:after+1,gap:false,events:[{...version,type:'streamDegraded',
    eventId:id(),eventSequence:after+1,sessionId:next.sessionId,sessionEpoch:next.sessionEpoch,
    controlEpoch:next.controlEpoch,ownershipRevision:next.ownershipRevision,occurredAt:next.updatedAt,
    operationId:null,snapshot:next}]});
  await model.pollEvents();
  return model.snapshot();
 };
 return {model,state,send};
}

test('a stale picture is blanked and described before an explicit fresh attachment',async t=>{
 const {model,send}=await projection(t);
 const view=await send(next=>{next.surfaces[0].availability='stale';});
 assert.equal(view.viewer,null);assert.equal(view.connected,false);assert.equal(view.inputEnabled,false);
 assert.match(view.message,/out of date.*refresh/i);
 assert.equal(await model.attach(),false);
 assert.ok(await model.refresh());
 assert.ok(await model.attach());
 assert.equal(model.snapshot().inputEnabled,false);
});

test('changing the selected source or withdrawing picture access retires the previous view',async t=>{
 for(const change of [
  s=>{s.surfaces[0].sourceBindingId=id();},
  s=>{s.capabilities=s.capabilities.filter(k=>k!=='observeVideo');},
  s=>{s.health.display='unavailable';},
  s=>{s.health.source='unknown';},
 ]){
  const {model,send}=await projection(t);
  const view=await send(change);
  assert.equal(view.connected,false);assert.equal(view.inputEnabled,false);assert.equal(view.viewer,null);
  assert.match(view.message,/refresh|watch again/i);
  assert.doesNotMatch(view.message,/take over/i);
  if(view.session.health.source!=='ready'||view.session.health.display!=='ready')assert.equal(await model.attach(),false);
 }
});

test('a storage interruption keeps the picture but disables input until a new takeover',async t=>{
 const {model,state,send}=await projection(t);
 assert.ok(await model.mutate('takeOver'));assert.equal(model.snapshot().inputEnabled,true);
 const lost=await send(next=>{next.health.saveStorage='unavailable';});
 assert.equal(lost.connected,true);assert.equal(lost.inputEnabled,false);assert.equal(lost.readOnly,true);
 assert.match(lost.message,/storage.*unavailable|storage.*check/i);
 assert.equal(await model.heartbeat(),false);
 assert.equal(await model.mutate('takeOver'),false);
 const ready=await send(()=>{});
 assert.equal(ready.connected,true);assert.equal(ready.inputEnabled,false);
 assert.doesNotMatch(ready.message,/you control/i);
 assert.equal(state.calls.filter(([name])=>name==='takeOver').length,1);
 Object.assign(state.session,{owner:null,state:'paused',controlEpoch:2,ownershipRevision:2});
 assert.ok(await model.refresh());
 assert.ok(await model.mutate('takeOver'));assert.equal(model.snapshot().inputEnabled,true);
 assert.equal(state.calls.filter(([name])=>name==='takeOver').length,2);
});

test('an unready input bridge ends control while sound loss alone keeps control available',async t=>{
 const {model,send}=await projection(t);
 assert.ok(await model.mutate('takeOver'));
 const muted=await send(next=>{next.health.audio='unavailable';});
 assert.equal(muted.inputEnabled,true);assert.equal(muted.connected,true);
 assert.match(muted.message,/sound.*unavailable/i);
 const stopped=await send(next=>{next.health.bridge='unknown';});
 assert.equal(stopped.connected,true);assert.equal(stopped.inputEnabled,false);
 assert.match(stopped.message,/control.*unavailable|input.*unavailable/i);
 assert.equal((await send(()=>{})).inputEnabled,false);
});

test('an updated task chat link closes the former chat viewer without acquiring control',async t=>{
 const {model,state}=await projection(t);
 state.link=id();assert.ok(await model.refresh());
 const current=model.snapshot();
 assert.equal(current.inputEnabled,false);assert.equal(current.connected,false);
 assert.equal(current.viewer,null);assert.equal(current.session,null);
 assert.equal(await model.attach(),false);
 assert.equal(state.calls.filter(([k])=>k==='takeOver').length,0);
});

test('an event for the requested session cannot install a snapshot of another session or endpoint',async t=>{
 for(const key of ['sessionId','workspaceId','resourceGroupId','endpointRef']){
  const {model,state}=await projection(t);
  const original=state.session.sessionId;
  const snapshot={...state.session,[key]:id()};
  state.events=after=>({...packet,...version,sessionId:original,after,sequence:after+1,gap:false,
   events:[{...version,eventId:id(),eventSequence:after+1,type:'stateChanged',sessionId:original,
   sessionEpoch:snapshot.sessionEpoch,controlEpoch:snapshot.controlEpoch,ownershipRevision:snapshot.ownershipRevision,
   operationId:null,occurredAt:snapshot.updatedAt,snapshot}]});
  assert.equal(await model.pollEvents(),false,key);
  assert.equal(model.snapshot().connected,false);assert.equal(model.snapshot().viewer,null);
  assert.equal(model.snapshot().session?.sessionId,original);
  assert.equal(model.snapshot().inputEnabled,false);
 }
});
