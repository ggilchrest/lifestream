import {test,type TestContext} from 'node:test';
import {strict as assert} from 'node:assert';
import {randomUUID as id} from 'node:crypto';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import {WebSocket,WebSocketServer} from 'ws';
import type {DesktopHost} from '../src/runtime/desktop-host.ts';
import {unifiedDesktopContractPin} from '@lifestream/contracts/unified-desktop-contracts';
import {validateDesktopOperationResult,type OperationRequest,type DesktopSession} from '@lifestream/contracts/desktop-session';
import {workspaceRecord} from '@lifestream/contracts/desktop-workspace';
import {administratorFixture} from './fixtures/administrator-workspace.ts';
import {mockDesktop,binding} from './fixtures/desktop-workspace.ts';

const prefix='/api/runtime/v1/desktop-',pin=unifiedDesktopContractPin('desktop-session');
const send=prefix+'sessions',clients=prefix+'clients',viewer=prefix+'viewers/';
async function open(t:TestContext,acting=false,viewerHeadroom?:()=>'available'|'limited'|'exhausted'){
 const hosts:DesktopHost[]=[];let trusted=true,offset=0;
 const f=await administratorFixture(t,{desktop:{hosts:()=>hosts,...(viewerHeadroom?{viewerHeadroom}:{}),trustedProxy:()=>trusted,now:()=>Date.now()+offset,monotonic:()=>performance.now()+offset}});
 const {owner,assistantId}=f;
 if(acting)await owner.change(f.one);
 if(viewerHeadroom){
  Object.assign((f.app as unknown as {providers:object}).providers,{
   stt:{async *transcribe(){await delay(100);yield {kind:'terminal',outcome:'failed'};}},
   tts:{async *synthesize(){throw Error('Unexpected speech');}}
  });
  const path='/api/runtime/v1/session-context';
  await owner.ok(path,{expectedRevision:(await owner.ok(path)).revision,mode:'audio',
    audienceScope:'authenticatedSession',endpointClass:'desktopCompanion',bindingKey:id()});
 }
 const conversation=(await owner.catalog('create',{assistantId,title:'Desktop case'})).conversationId;
 await owner.select(assistantId,conversation);
 const b=binding(acting?f.one:owner.id,assistantId,owner.envelope.context.installationId),driver=mockDesktop(b);
 const media=new WebSocketServer({port:0,host:'127.0.0.1'});
 await once(media,'listening');const addr=media.address();assert.ok(addr&&typeof addr==='object');
 const upstream:string[]=[],modes:string[]=[];
 media.on('connection',socket=>{
  socket.on('message',data=>upstream.push(data.toString()));
  const first=setTimeout(()=>{if(socket.readyState===WebSocket.OPEN)socket.send(Buffer.from([4,0,1,2]));},15);
  socket.on('close',()=>clearTimeout(first));
 });
 driver.host.media=async(_source,mode)=>{
  modes.push(mode);const socket=new WebSocket('ws://127.0.0.1:'+addr.port);
  await once(socket,'open');return socket;
 };
 t.after(()=>{for(const socket of media.clients)socket.terminate();media.close();});
 hosts.push(driver.host);
 const directory=send+'?assistantId='+assistantId;
 const results=await owner.ok(directory);
 const {producerPin,workspacePin,...page}=results;
 assert.deepEqual(producerPin,pin);assert.ok(workspaceRecord('SessionDirectory',page,workspacePin));
 assert.equal(page.positions[0]?.conversationId,conversation);
 const session=page.sessions[0] as DesktopSession;
 const path=send+'/'+session.sessionId,operations=path+'/operations';
 const state=async():Promise<DesktopSession>=>(await owner.ok(directory)).sessions[0];
 const register=async()=>(await owner.ok(clients,{})).clientInstanceId;
 const operation=(current:DesktopSession,clientInstanceId:string,action:OperationRequest['operation'],payload:object={})=>
  ({producerPin:pin,request:{schemaVersion:'1.0.0',operationId:id(),idempotencyKey:id(),clientInstanceId,
   operation:action,resourceGroupId:current.resourceGroupId,sessionId:current.sessionId,expectedSessionEpoch:current.sessionEpoch,
   expectedOwnershipRevision:current.ownershipRevision,expectedControlEpoch:current.controlEpoch,payload}});
 const run=async(input:ReturnType<typeof operation>)=>{
  const {result,producerPin}=await owner.ok(operations,input);
  assert.deepEqual(producerPin,pin);assert.ok(validateDesktopOperationResult(input.request,result).valid);
  return result;
 };
 const attach=async(client:string,index=0,audioRequested=false)=>{
  const input=operation(await state(),client,'attachViewer',{surfaceId:b.surfaces[index]!.surfaceId,audioRequested});
  const result=await run(input);assert.equal(result.status,'completed');return {input,...result.result};
 };
 const connect=async(client:string,row:Awaited<ReturnType<typeof attach>>)=>{
  const raw=await owner.ok(viewer+row.viewerId+'/connect',{clientInstanceId:client});
  const {workspacePin,producerPin,...connection}=raw;
  assert.deepEqual(producerPin,pin);assert.ok(workspaceRecord('ViewerConnection',connection,workspacePin));
  const socket=owner.dial(connection.connectPath,client);
  await once(socket,'open');
  const [bytes]=await once(socket,'message');assert.deepEqual(Buffer.from(bytes),Buffer.from([4,0,1,2]));
  socket.send('LS_PRESENTED_1');await delay(15);
  t.after(()=>socket.terminate());
  return socket;
 };
 return {...f,...driver,modes,sendAudio:()=>{for(const socket of media.clients)if(socket.readyState===WebSocket.OPEN)socket.send(Buffer.from([1,9,9]));},
  advance:(ms:number)=>{offset+=ms;},directory,session,register,path,operations,operation,run,attach,state,connect,b,upstream,
  set trusted(value:boolean){trusted=value;}};
}

test('mounted routes bind real login and conversation, reject changed pins, match duplicate operations and consume the grant once',{timeout:30000},async t=>{
 const f=await open(t),{owner,operations,operation,session}=f;
 const client=await f.register(),wrong=await f.register();
 assert.equal((await owner.send(clients,{actorId:id()})).status,422);
 assert.equal((await owner.send(clients,{}, {'x-lifestream-csrf':'invalid'})).status,403);
 const input=operation(session,client,'describeSession');
 assert.equal((await owner.send(operations,{...input,producerPin:{...pin,digest:'0'.repeat(64)}})).status,409);
 assert.equal((await owner.send(operations,{...input,extra:true})).status,422);
 assert.equal((await f.run(input)).result.sessionId,session.sessionId);
 const offer=await f.attach(client);
 assert.equal((await f.run(offer.input)).result.viewerId,offer.viewerId);
 const conflict={...offer.input,request:{...offer.input.request,payload:{surfaceId:f.b.surfaces[1]!.surfaceId,audioRequested:false}}};
 assert.equal((await owner.send(operations,conflict)).status,409);
 const connect=viewer+offer.viewerId+'/connect';
 assert.equal((await owner.send(connect,{clientInstanceId:wrong})).status,403);
 assert.equal((await owner.send(viewer+offer.viewerId+'/client/')).status,403);
 const accepted=await owner.ok(connect,{clientInstanceId:client});
 assert.match(await (await owner.send(accepted.clientPath)).text(),/desktop-client/);
 assert.equal((await owner.send(connect,{clientInstanceId:client})).status,403);
 const denied=await f.run(operation(session,client,'takeOver',{surfaceId:f.b.surfaces[0]!.surfaceId}));
 assert.equal(denied.error.code,'forbidden');assert.equal(f.counters.grants,0);
 const second=await f.login('fixture-owner');
 assert.equal((await second.send(viewer+offer.viewerId+'/client/')).status,403);
 f.trusted=false;
 assert.equal((await owner.send(accepted.clientPath)).status,403);
});
test('two signed-in observers cannot inject native controls, approved transfer fences the old route and disconnect pauses',{timeout:30000},async t=>{
 const f=await open(t),a=await f.register(),b=await f.register(),one=await f.attach(a);
 const first=await f.connect(a,one),second=await f.connect(b,await f.attach(b,1));
 for(const command of ['kd,4','ku,4','m,1,1,1','cmd,open','START_AUDIO','r,1x1,primary','SETTINGS,{"displayId":"primary","command":"no"}'])first.send(command);
 await delay(40);assert.equal(f.counters.inputs,0);
 assert.ok(!f.upstream.some(x=>/command|START_AUDIO|kd,|cmd,|1x1/.test(x)));
 const take=f.operation(await f.state(),a,'takeOver',{surfaceId:f.b.surfaces[0]!.surfaceId});
 const {status}=await f.run(take);assert.equal(status,'completed');
 const result=await f.run(f.operation(await f.state(),a,'getOperation',{targetOperationId:take.request.operationId}));
 assert.equal(result.result.status,'completed');
 const own=await f.state();
 const input={sessionEpoch:own.sessionEpoch,controlEpoch:own.controlEpoch,ownershipRevision:own.ownershipRevision,
  sourceRevision:own.surfaces[0]!.sourceRevision,width:1024,height:720,leaseId:own.owner!.leaseId,sequence:1,input:{kind:'keyDown',code:'ShiftLeft'}};
 first.send('LS_INPUT_1 '+JSON.stringify(input));await delay(60);
 assert.equal(f.counters.inputs,1);assert.equal(f.status.neutral,false);
 const transferred=await f.run(f.operation(own,b,'transferHumanControl',{destinationClientInstanceId:b}));
 assert.equal(transferred.status,'completed');assert.equal(f.status.neutral,true);
 assert.equal((await f.state()).owner?.clientInstanceId,b);
 first.send('LS_INPUT_1 '+JSON.stringify({...input,sequence:2}));await delay(30);
 assert.equal(f.counters.inputs,1);assert.equal((await f.state()).owner?.clientInstanceId,b);
 second.close();await delay(150);
 assert.equal((await f.state()).state,'paused');assert.equal(f.status.leaseId,null);
});
test('a role-scoped acting viewer blanks on return and cannot use the former operation receipt', {timeout:30000},async t=>{
 const f=await open(t,true),client=await f.register();
 const page=await f.attach(client),ws=await f.connect(client,page);
 const action=f.operation(await f.state(),client,'takeOver',{surfaceId:f.b.surfaces[0]!.surfaceId});
 assert.equal((await f.run(action)).status,'completed');
 assert.equal(f.controls.admissions[0]?.actorId,f.owner.id);
 const audit=await f.owner.ok('/api/auth/v1/user-context/audit?operation=desktop.takeOver');
 assert.ok(audit.events.some((item:{actorId:string;effectiveUserId:string})=>item.actorId===f.owner.id&&item.effectiveUserId===f.one));
 const closed=once(ws,'close');await f.owner.change();await closed;
 assert.equal(f.status.leaseId,null);
 assert.ok([403,404].includes((await f.owner.send(f.operations,action)).status));
});

test('expiry and a changed source invalidate unused grants. Audio requires a separate surface grant and stays exclusive', {timeout:30000},async t=>{
 const f=await open(t),a=await f.register(),b=await f.register();
 const grant=await f.attach(a);
 f.advance(45000);
 assert.equal((await f.owner.send(viewer+grant.viewerId+'/connect',{clientInstanceId:a})).status,403);
 const denied=await f.run(f.operation(await f.state(),b,'attachViewer',{surfaceId:f.b.surfaces[0]!.surfaceId,audioRequested:true}));
 assert.equal(denied.error.code,'unsupportedCapability');
 const sound=await f.attach(a,1,true);
 assert.ok(sound.capabilities.includes('observeAudio'));
 const refused=await f.run(f.operation(await f.state(),b,'attachViewer',{surfaceId:f.b.surfaces[1]!.surfaceId,audioRequested:true}));
 assert.equal(refused.error.code,'controlBusy');
 f.status.surfaces[1]!.sourceRevision++;
 assert.equal((await f.owner.send(viewer+sound.viewerId+'/connect',{clientInstanceId:a})).status,403);
 assert.equal(f.counters.inputs,0);
});
test('an active generation closes on role change and denies every subsequent frame, control or asset', {timeout:30000},async t=>{
 const f=await open(t,true),other=await f.login('fixture-owner');
 const a=await f.register(),offer=await f.attach(a),ws=await f.connect(a,offer);
 const command=f.operation(await f.state(),a,'takeOver',{surfaceId:f.b.surfaces[0]!.surfaceId});
 assert.equal((await f.run(command)).status,'completed');
 const closed=once(ws,'close');await other.role(f.two,true);await closed;
 assert.equal(f.status.leaseId,null);assert.equal(f.status.neutral,true);
 assert.equal((await f.owner.send(f.operations,command)).status,409);
 assert.equal(f.counters.inputs,0);
});
test('an attachment is single-use even on direct upgrade and the native broker rejects a competing socket', {timeout:30000},async t=>{
 const f=await open(t),a=await f.register(),offer=await f.attach(a);
 const ws=await f.connect(a,offer);
 const forged=f.owner.dial(offer.connectPath,a);
 await once(forged,'error');
 assert.equal(ws.readyState,WebSocket.OPEN);
 const closed=once(ws,'close');
 ws.send(Buffer.from([77,1,2,3]));await closed;
 assert.equal(f.counters.inputs,0);
 const snapshot=await f.state();
 assert.equal(snapshot.owner,null);
});
test('a disconnected controlling proxy cannot grant old inputs after source or guard loss', {timeout:30000},async t=>{
 const f=await open(t),a=await f.register(),offer=await f.attach(a);
 const ws=await f.connect(a,offer);
 const control=f.operation(await f.state(),a,'takeOver',{surfaceId:f.b.surfaces[0]!.surfaceId});
 assert.equal((await f.run(control)).status,'completed');
 const disconnected=once(ws,'close');
 f.controls.badRelease=true;
 f.status.surfaces[0]!.sourceRevision++;
 const after=await f.state();
 await disconnected;
 assert.equal(after.owner,null);assert.equal(after.state,'recoveryRequired');
 assert.equal((await f.run(control)).status,'completed');
 assert.equal(f.counters.grants,1);assert.equal(f.counters.inputs,0);
});


test('a silent observer never receives the authorized observer’s audio packets',{timeout:30000},async t=>{
 const f=await open(t),a=await f.register(),b=await f.register();
 const silent=await f.connect(a,await f.attach(a,1));
 const audible=await f.connect(b,await f.attach(b,1,true));
 assert.deepEqual(f.modes,['viewer','primary']);
 for(const inner of ['kd,4','ku,4','m,1,1,1','cmd,open'])audible.send(inner);
 let delivered=0;
 silent.on('message',()=>delivered++);
 const sound=once(audible,'message');f.sendAudio();
 assert.deepEqual((await sound)[0],Buffer.from([1,9,9]));
 await delay(50);assert.equal(delivered,0);
 assert.equal(f.upstream.some(value=>/^(kd|ku|m|cmd),/.test(value)),false);
 assert.equal(f.counters.inputs,0);
});


test('a voice turn sheds an optional viewer under load and exhausted capacity safely fences held keys',{timeout:30000},async t=>{
 let capacity:'available'|'limited'|'exhausted'='limited';
 const f=await open(t,false,()=>capacity),a=await f.register(),b=await f.register();
 const first=await f.connect(a,await f.attach(a)),second=await f.connect(b,await f.attach(b,1));
 const local=(f.app as unknown as {desktop:{humanInputActive:boolean}}).desktop;
 assert.equal(local.humanInputActive,false,'two observers do not control input');
 const take=f.operation(await f.state(),a,'takeOver',{surfaceId:f.b.surfaces[0]!.surfaceId});
 assert.equal((await f.run(take)).status,'completed');
 assert.equal(local.humanInputActive,true);
 const own=await f.state();
 const sendHeld=()=>first.send('LS_INPUT_1 '+JSON.stringify({sessionEpoch:own.sessionEpoch,controlEpoch:own.controlEpoch,
  ownershipRevision:own.ownershipRevision,sourceRevision:own.surfaces[0]!.sourceRevision,width:1024,height:720,
  leaseId:own.owner!.leaseId,sequence:1,input:{kind:'keyDown',code:'ShiftLeft'}}));
 const endpoint=await f.owner.ok('/api/runtime/v1/session-context');
 const voice=f.owner.dial('/api/runtime/v1/audio?userContextRef='+encodeURIComponent(f.owner.envelope.contextRef),id());
 t.after(()=>voice.terminate());await once(voice,'open');
 const phases:string[]=[];
 voice.on('message',b=>{const v=JSON.parse(String(b));phases.push(v.problem?.code??v.type);});
 const audioInputId=id(),format={encoding:'pcm_s16le',sampleRateHz:16000,channels:1};
 voice.send(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:id(),correlationId:id(),
  sessionId:f.owner.sessionId,assistantId:f.assistantId,expectedSessionRevision:endpoint.revision,
  endpointId:endpoint.endpoint.endpointId,audioInputId,format}}));
 const accepted=JSON.parse(String((await once(voice,'message'))[0]));
 assert.equal(accepted.type,'accepted',accepted.problem?.code);
 assert.equal(second.readyState,WebSocket.OPEN);
 const close=once(second,'close',{signal:AbortSignal.timeout(1800)});
 voice.send(JSON.stringify({type:'frame',audioInputId,frame:{frameId:id(),sequence:0,format,sampleOffset:0,
   sampleCount:4800,dataBase64:Buffer.alloc(9600).toString('base64')}}));
 voice.send(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
 const [code,reason]=await close.catch(()=>assert.fail('Observer was not shed. Voice phases '+phases.join(',')));
 assert.equal(code,1013);assert.equal(String(reason),'viewerCapacity');
 assert.equal(first.readyState,WebSocket.OPEN);
 assert.equal((await f.state()).owner?.leaseId,own.owner!.leaseId);
 sendHeld();await delay(60);assert.equal(f.counters.inputs,1);assert.equal(f.status.neutral,false);
 const stop=once(first,'close',{signal:AbortSignal.timeout(1500)});
 capacity='exhausted';
 assert.equal((await stop.catch(()=>assert.fail('Controller was not stopped')))[0],1013);
 await delay(90);assert.equal(f.status.neutral,true);assert.equal(f.status.leaseId,null);
 assert.equal((await f.state()).state,'paused');
 assert.equal(local.humanInputActive,false,'a stopped controller cannot reserve more polling time');
 const attach=async()=>f.run(f.operation(await f.state(),b,'attachViewer',{surfaceId:f.b.surfaces[0]!.surfaceId,audioRequested:false}));
 assert.equal((await attach()).error.code,'backpressure');
 capacity='unexpected' as 'limited';assert.equal((await attach()).error.code,'backpressure');
 capacity='available';
 const restored=await attach();assert.equal(restored.status,'completed');assert.equal(f.status.leaseId,null);
});


test('a slow observer cannot look fresh by presenting old frames while the controller keeps renewing',{timeout:30000},async t=>{
 const f=await open(t),a=await f.register(),b=await f.register();
 const first=await f.connect(a,await f.attach(a)),second=await f.connect(b,await f.attach(b));
 const take=await f.run(f.operation(await f.state(),a,'takeOver',{surfaceId:f.b.surfaces[0]!.surfaceId}));
 assert.equal(take.status,'completed');
 const initial=await f.state();
 // Simulate a backed-up downstream relay. A stale decoder can still
 // emit presentation notifications, but has no fresh round trip.
 const pong=second.pong.bind(second);
 let pings=0;
 t.mock.method(second,'pong',()=>{pings++;pong('stale');});
 const closed=once(second,'close');
 let sequence=0;
 for(let i=0;i<15&&second.readyState===WebSocket.OPEN;i++){
  first.send('LS_PRESENTED_1');second.send('LS_PRESENTED_1');
  if(i%4===0){
   const renewal=await f.run(f.operation(await f.state(),a,'heartbeat',{leaseId:initial.owner!.leaseId,sequence:++sequence}));
   assert.equal(renewal.status,'completed');
  }
  await delay(225);
 }
 assert.ok(pings>=1);assert.notEqual(second.readyState,WebSocket.OPEN);
 assert.equal((await closed)[0],1013);
 assert.equal(first.readyState,WebSocket.OPEN);
 assert.ok(f.counters.renewals>1);
 assert.equal((await f.state()).owner?.leaseId,initial.owner?.leaseId);
 assert.equal(f.counters.inputs,0);
});
