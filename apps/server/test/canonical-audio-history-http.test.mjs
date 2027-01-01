// Disposable loopback host, original routes/Auth/History, controlled providers.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {NemoSpeechProvider} from '@lifestream/providers-nemo-speech';
import {VoxCpmProvider} from '@lifestream/providers-voxcpm';
import {mkdtempSync,realpathSync,chmodSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {WebSocket} from 'ws';
import {DatabaseSync} from 'node:sqlite';
import {audit} from '../src/runtime/bounded-audit.mjs';
import {bindConversationTurn} from '../src/runtime/conversation-access.ts';
import {AssistantProfileRepository} from '@lifestream/storage-sqlite';
import {unifiedDesktopContractPin} from '@lifestream/contracts/unified-desktop-contracts';
import {createLifestreamServer} from '../src/index.ts';
import {loadProfile} from '../src/config/loader.ts';
import {readSessionEndpoint} from '../src/runtime/session-context.ts';
const secret=()=>randomBytes(32).toString('hex'),pin=unifiedDesktopContractPin('conversation-history'),route='/api/runtime/v1/conversations';
const envelope=(operation,payload)=>({producerPin:pin,request:{schemaVersion:'1.0.0',operation,operationId:randomUUID(),...(operation==='create'?{idempotencyKey:randomUUID()}:{}),payload}});
const settle=async()=>{for(let i=0;i<20;i++)await new Promise(r=>setImmediate(r));};
const wait=async check=>{for(let i=0;i<100&&!check();i++)await new Promise(r=>setTimeout(r,5));assert.ok(check(),'Controlled original route phase was not reached');};
async function fixture({useOnly=false,delivery=false,enabled=true,selected=true,holdGeneration=false,endpointClass='desktopCompanion',retentionMode=true,actualAdapters=false,selectedSplit=false,question='Controlled normal-route voice question'}={}){
 const root=mkdtempSync(join(realpathSync(tmpdir()),'voice-history-http-'));chmodSync(root,0o700);const mask=process.umask(0o077),config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'test.sqlite'),artifactDirectory:join(root,'artifacts')};
 const installerToken=secret(),app=createLifestreamServer({config,...(delivery?{conversationDeliverySchemaPlan:'conversation-delivery/1'}:{}),...(selectedSplit?{personalLists:true,mobileSchemaPlan:'calendar-consent/1',assistantUiMode:'disabled'}:{}),historyRetention:retentionMode?{mode:'localUserConsent',retention:'untilDeletion',journalInitialization:'initializeEmpty'}:{mode:'disabled'},historyStateRoot:root,localAuth:{stateDirectory:join(root,'auth'),installerToken}});let release,owner;const gate=new Promise(r=>{release=r;}),sockets=new Set(),calls={stt:0,inference:0,tts:0},observed={stt:[],tts:[],inference:[]};
 try{
  await app.start();
  app.providers.stt={async *transcribe(){calls.stt++;
   if(delivery)for(const text of [' provisional phrase',' corrected phrase'])yield {kind:'data',payload:{type:'partial',text}};
   yield {kind:'data',payload:{type:'committed',text:question}};yield {kind:'terminal',outcome:'succeeded'};}};
  app.providers.inference={async *generate(request){calls.inference++;observed.inference.push(request);yield {kind:'text',text:JSON.stringify({version:'voice-response/1'})+'\n'+JSON.stringify({channel:'speech',text:'Controlled normal-route voice reply.'})+'\n'};if(holdGeneration){await gate;yield {kind:'text',text:'PRIVATE_LATE_AFTER_LOGOUT'};}yield {kind:'done'};}};
  app.providers.tts={async *synthesize(input){calls.tts++;observed.tts.push(input.text);yield {kind:'data',segmentId:input.segmentId,frame:{frameId:randomUUID(),sequence:0,format:input.format,sampleOffset:0,sampleCount:480,dataBase64:Buffer.alloc(960).toString('base64')}};yield {kind:'terminal',outcome:'succeeded'};}};
  if(actualAdapters){
   app.providers.stt=new NemoSpeechProvider({baseUrl:'http://synthetic.invalid',model:'fixture',webSocketFactory(){
    calls.stt++;const remote={onopen:null,onmessage:null,onclose:null,onerror:null,close(){},send(data){
     if(typeof data!=='string'){observed.stt.push(Buffer.from(data));return;}
     if(JSON.parse(data).type==='input_audio_buffer.commit')queueMicrotask(()=>remote.onmessage?.({data:JSON.stringify({type:'conversation.item.input_audio_transcription.completed',transcript:'Controlled normal-route voice question'})}));
    }};queueMicrotask(()=>remote.onopen?.());return remote;
   }});
   app.providers.tts=new VoxCpmProvider({baseUrl:'http://synthetic.invalid',voiceBundleKey:'fixture',voiceBundleRevision:1,runtimeRevision:'r',modelRevision:'m',mappingRevision:'map',fetch:async(_url,init)=>{
    calls.tts++;const request=JSON.parse(init.body),first=Buffer.alloc(3200,17),tail=Buffer.alloc(2,29);observed.tts.push(first,tail);
    const lines=[{kind:'preAudio',sequence:0,requestId:request.requestId,correlationId:request.correlationId,voiceBundleRevision:1,requestedDelivery:request.delivery,appliedDelivery:request.delivery,degradedDimensions:[],mappingRevision:'map',effectiveSynthesis:{},format:request.format,runtimeRevision:'r',modelRevision:'m'},{kind:'data',sequence:1,sampleOffset:0,sampleCount:1600,dataBase64:first.toString('base64'),format:request.format},{kind:'data',sequence:2,sampleOffset:1600,sampleCount:1,dataBase64:tail.toString('base64'),format:request.format},{kind:'terminal',sequence:3,outcome:'completed',outputSamples:1601,frameCount:2}];
    const encoded=Buffer.from(lines.map(x=>JSON.stringify(x)).join('\n'));
    let offset=0;return new Response(new ReadableStream({pull(controller){if(offset===encoded.length){controller.close();return;}const end=Math.min(offset+257,encoded.length);controller.enqueue(encoded.subarray(offset,end));offset=end;}}));
   }});
  }
  const base=`http://127.0.0.1:${app.address().port}`;
  const request=(path,body,headers={})=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{origin:base,'content-type':'application/json',...(owner?{cookie:owner.cookie,'x-lifestream-csrf':owner.csrf,...(owner.contextRef?{'x-lifestream-user-context':owner.contextRef}:{})}:{}),...headers},...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(5000)});
  const setup=await request('/api/auth/v1/setup',{username:'synthetic-owner',password:secret(),installerToken});assert.equal(setup.status,201);const {session}=await setup.json();owner={sessionId:session.sessionId,principalId:session.principalId,csrf:session.csrfToken,cookie:setup.headers.get('set-cookie').split(';')[0],contextRef:''};
  const userContext=await request('/api/auth/v1/user-context');assert.equal(userContext.status,200);owner.contextRef=(await userContext.json()).contextRef;
  let startingAssistant;
  const administrator=owner;
  if(useOnly){
   const created=await request('/api/admin/v1/assistants',{displayName:'Voice conversation'});
   assert.equal(created.status,201);
   const {assistantId,profile}=await created.json();startingAssistant=assistantId;
   assert.equal((await request('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:profile.profileId,expectedActiveRevision:null})).status,200);
   const account={username:'test-voice-member',password:secret()};
   assert.equal((await request('/api/auth/v1/accounts',{...account,assistantId})).status,201);
   owner=undefined;
   const login=await request('/api/auth/v1/sign-in',account);assert.equal(login.status,200);
   const {session}=await login.json();
   owner={sessionId:session.sessionId,principalId:session.principalId,csrf:session.csrfToken,cookie:login.headers.get('set-cookie').split(';')[0]};
   owner.contextRef=(await (await request('/api/auth/v1/user-context')).json()).contextRef;
  }
  const initial=await request('/api/runtime/v1/session-context');assert.equal(initial.status,200);const sessionResponse=await request('/api/runtime/v1/session-context',{expectedRevision:(await initial.json()).revision,mode:'audio',audienceScope:'authenticatedSession',endpointClass,bindingKey:randomUUID()});assert.equal(sessionResponse.status,200,await sessionResponse.clone().text());
  const profile=new AssistantProfileRepository(app.database),assistantId=startingAssistant??randomUUID();const createProfile=id=>{profile.create({schemaVersion:'2.0.0',assistantId:id,profileId:randomUUID(),revision:1,status:'draft',createdBy:owner.principalId,createdAt:new Date().toISOString()});app.localAuth.permitCreator(app.localAuth.hostSessionContext(owner.sessionId),id);};if(!useOnly)createProfile(assistantId);
  const refreshed=await request('/api/auth/v1/user-context');assert.equal(refreshed.status,200);owner.contextRef=(await refreshed.json()).contextRef;
  if(!useOnly&&endpointClass==='desktopCompanion'){const retention=await request('/api/runtime/v1/conversation-retention',{assistantId,schemaVersion:'1.0.0',operation:'set',expectedRevision:0,enabled,retention:'untilDeletion',bodyScope:'textAndTranscripts'});assert.equal(retention.status,200,await retention.clone().text());}
  const created=await request(route,envelope('create',{assistantId,title:'Synthetic voice route'}));assert.equal(created.status,200);const conversationId=(await created.json()).result.conversationId;
  const select=async(id,assistant=assistantId)=>{const value=await request(route+'/select',{producerPin:pin,conversationId:id,assistantId:assistant,expectedSessionRevision:readSessionEndpoint(app.database,owner.sessionId).revision});assert.equal(value.status,200,await value.clone().text());};if(selected)await select(conversationId);

  const setAccess=async access=>{
    const response=await request('/api/auth/v1/permissions',
     {principalId:owner.principalId,assistantId,access},
     {cookie:administrator.cookie,'x-lifestream-csrf':administrator.csrf,'x-lifestream-user-context':administrator.contextRef});
    assert.equal(response.status,200);
  };
  return {app,owner,assistantId,conversationId,request,select,calls,release,observed,
   setAccess,revoke:()=>setAccess('none'),
   async otherConversation(){const id=randomUUID();createProfile(id);const response=await request(route,envelope('create',{assistantId:id,title:'Other synthetic chat'}));assert.equal(response.status,200);return {assistantId:id,conversationId:(await response.json()).result.conversationId};},
   async page(){const response=await request(route,envelope('page',{conversationId,direction:'older',pageSize:50}));assert.equal(response.status,200,await response.clone().text());return (await response.json()).result.entries;},
   rows:()=>app.database.connection.prepare('SELECT speaker,state,modality,retained_text FROM conversation_timeline ORDER BY ordinal').all(),
   async connect(reference=owner.contextRef,requestOverrides={}){let completedTurns=0;const events=[],socket=new WebSocket(base.replace('http:','ws:')+'/api/runtime/v1/audio?userContextRef='+encodeURIComponent(reference),{headers:{origin:base,cookie:owner.cookie}});sockets.add(socket);socket.on('message',raw=>events.push(JSON.parse(raw)));await new Promise((resolve,reject)=>{socket.once('open',resolve);socket.once('error',reject);});const inputId=randomUUID(),endpoint=readSessionEndpoint(app.database,owner.sessionId);socket.send(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId:owner.sessionId,assistantId,expectedSessionRevision:endpoint.revision,endpointId:endpoint.endpoint.endpointId,audioInputId:inputId,format:{encoding:'pcm_s16le',sampleRateHz:16000,channels:1},...requestOverrides}}));return {socket,events,inputId,async start(){await wait(()=>events.some(e=>e.type==='accepted'||e.type==='error'));assert.ok(events.some(e=>e.type==='accepted'),JSON.stringify(events));},turn(){socket.send(JSON.stringify({type:'frame',audioInputId:inputId,frame:{frameId:randomUUID(),sequence:0,format:{encoding:'pcm_s16le',sampleRateHz:16000,channels:1},sampleOffset:0,sampleCount:4800,dataBase64:Buffer.alloc(9600).toString('base64')}}));socket.send(JSON.stringify({type:'commitTurn',audioInputId:inputId,nextSequence:1,sampleCount:4800}));},async complete(){await wait(()=>events.filter(e=>e.event?.payload.type==='terminal').length>completedTurns);completedTurns++;const terminal=events.filter(e=>e.event?.payload.type==='terminal').at(-1);assert.equal(terminal.event.payload.state,'completed',JSON.stringify(terminal));socket.send(JSON.stringify({type:'playbackSettled',interactionTraceId:terminal.event.interactionTraceId,outcome:'completed',receivedSamples:events.filter(e=>e.type==='audio'&&e.interactionTraceId===terminal.event.interactionTraceId).reduce((n,e)=>n+e.chunk.frame.sampleCount,0)}));await settle();}};},
   async close(){release();for(const socket of sockets)socket.terminate();await app.shutdown();process.umask(mask);rmSync(root,{recursive:true,force:true});}
  };
 }catch(error){release();for(const socket of sockets)socket.terminate();await app.shutdown();process.umask(mask);rmSync(root,{recursive:true,force:true});throw error;}
}

for(const ordered of [true,false])test('a finalized '+(ordered?'ordered':'ordinary')+' utterance resolves the same history and qualified playback at the delivery owner',{timeout:25000},async()=>{
 const f=await fixture({delivery:true});
 try{
  const voice=await f.connect(f.owner.contextRef,{deliveryPin:unifiedDesktopContractPin('conversation-delivery'),...(ordered?{continuationMode:'ordered-v1'}:{})});
  await voice.start();voice.turn();await voice.complete();
  const id=voice.events.find(event=>event.type==='turnStarted').interactionTraceId;
  const revisions=voice.events.filter(event=>event.type==='transcript');
  assert.deepEqual(revisions.map(event=>[event.state,event.transcriptRevision]),[['provisional',1],['provisional',2],['committed',3]]);
  assert.ok(revisions.every(event=>event.interactionTraceId===id));
  assert.doesNotMatch(JSON.stringify(f.rows()),/provisional phrase|corrected phrase/);
  const pin=unifiedDesktopContractPin('conversation-delivery');
  const lookup=()=>f.request(route,{producerPin:pin,request:{schemaVersion:'1.0.0',operation:'lookupSubmission',
    operationId:randomUUID(),payload:{conversationId:f.conversationId,requestId:id}}});
  const result=await lookup();assert.equal(result.status,200);
  const receipt=(await result.json()).result;
  assert.equal(receipt.turnId,id);assert.equal(receipt.modality,'voice');
  assert.equal(receipt.state,'completed');assert.equal(receipt.disposition,'settled');
  assert.equal(receipt.audioDelivery,'completed');
  const rows=await f.page();assert.deepEqual(rows.map(r=>r.turnId),[id,id]);
  assert.deepEqual(rows.map(r=>r.speaker),['human','assistant']);
  assert.equal(f.calls.stt,1);assert.equal(f.calls.inference,1);
  assert.equal(f.app.database.connection.prepare('SELECT COUNT(*) n FROM conversation_submissions').get().n,1);
 }finally{await f.close();}
});

test('normal authenticated audio upgrade binds the selected conversation and saves voice lifecycle once', {timeout:20000},async()=>{
 const f=await fixture();try{const voice=await f.connect();await voice.start();voice.turn();await voice.complete();const rows=await f.page();assert.equal(rows.length,2);assert.ok(rows.every(r=>r.modality==='voice'&&r.state==='completed'));assert.equal(rows.find(r=>r.speaker==='human').content.text,'Controlled normal-route voice question');assert.equal(rows.find(r=>r.speaker==='assistant').content.text,'Controlled normal-route voice reply.');assert.equal(new Set(rows.map(r=>r.turnId)).size,1);assert.equal((await f.page()).length,2);assert.deepEqual(f.calls,{stt:1,inference:1,tts:1});voice.turn();await voice.complete();const later=await f.page();assert.equal(later.length,4);assert.equal(new Set(later.map(r=>r.turnId)).size,2);assert.deepEqual(f.calls,{stt:2,inference:2,tts:2});}finally{await f.close();}
});
test('normal audio history honors existing saving-off consent without retaining bodies', {timeout:20000},async()=>{
 const f=await fixture({enabled:false});try{const voice=await f.connect();await voice.start();voice.turn();await voice.complete();const rows=await f.page();assert.equal(rows.length,2);assert.ok(rows.every(r=>r.content.state==='unavailable'));assert.ok(f.rows().every(r=>r.retained_text===null));}finally{await f.close();}
});
for(const cause of ['context','foreign-selected-assistant','session-revision','endpoint'])test('audio start cannot adopt a '+cause+' history binding', {timeout:20000},async()=>{
 const f=await fixture();try{if(cause==='foreign-selected-assistant'){const other=await f.otherConversation();await f.select(other.conversationId,other.assistantId);}if(cause==='context'){
  await assert.rejects(f.connect(randomUUID()),error=>error.code==='ECONNRESET'&&/socket hang up/.test(error.message),'Stale context is refused at the original authenticated upgrade, before audio start');
 }else{const voice=await f.connect(f.owner.contextRef,cause==='session-revision'?{expectedSessionRevision:-1}:cause==='endpoint'?{endpointId:randomUUID()}:{});await new Promise(r=>setTimeout(r,40));assert.equal(voice.events.some(e=>e.type==='accepted'),false);}assert.deepEqual(f.calls,{stt:0,inference:0,tts:0});assert.equal(f.rows().length,0);if(cause==='context'){const current=await f.connect();await current.start();current.turn();await current.complete();assert.deepEqual(f.calls,{stt:1,inference:1,tts:1});assert.equal((await f.page()).length,2);}}finally{await f.close();}
});
test('logout during original route generation retains only admitted partial metadata and fences late text', {timeout:20000},async()=>{
 const f=await fixture({holdGeneration:true});try{const voice=await f.connect();await voice.start();voice.turn();await wait(()=>voice.events.some(e=>e.event?.payload.type==='textDelta'));const logout=await f.request('/api/auth/v1/sign-out',{});assert.equal(logout.status,200);f.release();await wait(()=>voice.events.some(e=>e.type==='stopPlayback'||e.event?.payload.type==='terminal'));await settle();const rows=f.rows();assert.equal(rows.length,2);assert.equal(rows.find(r=>r.speaker==='assistant').state,'interrupted');assert.equal(rows.find(r=>r.speaker==='assistant').retained_text,'Controlled normal-route voice reply.');assert.doesNotMatch(JSON.stringify(voice.events),/PRIVATE_LATE_AFTER_LOGOUT/);}finally{await f.close();}
});
test('original fixture-authenticated unselected audio stays volatile', {timeout:20000},async()=>{
 const root=mkdtempSync(join(realpathSync(tmpdir()),'voice-history-legacy-'));const config=loadProfile('test');config.storage={databasePath:join(root,'test.sqlite'),artifactDirectory:join(root,'artifacts')};const app=createLifestreamServer({config});let socket;
 try{
  await app.start();app.providers.stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'Controlled legacy voice'}};yield {kind:'terminal',outcome:'succeeded'};}};app.providers.inference={async *generate(){yield {kind:'text',text:JSON.stringify({version:'voice-response/1'})+'\n'+JSON.stringify({channel:'speech',text:'Controlled legacy reply.'})+'\n'};yield {kind:'done'};}};app.providers.tts={async *synthesize(input){yield {kind:'data',segmentId:input.segmentId,frame:{frameId:randomUUID(),sequence:0,format:input.format,sampleOffset:0,sampleCount:480,dataBase64:Buffer.alloc(960).toString('base64')}};yield {kind:'terminal',outcome:'succeeded'};}};
  const sessionId=randomUUID(),audioInputId=randomUUID(),events=[],base=`http://127.0.0.1:${app.address().port}`;socket=new WebSocket(base.replace('http:','ws:')+'/api/runtime/v1/audio?fixtureSession='+sessionId+'&fixturePrincipal='+randomUUID(),{headers:{origin:base}});socket.on('message',raw=>events.push(JSON.parse(raw)));await new Promise((resolve,reject)=>{socket.once('open',resolve);socket.once('error',reject);});
  const format={encoding:'pcm_s16le',sampleRateHz:16000,channels:1};socket.send(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId,assistantId:randomUUID(),expectedSessionRevision:0,endpointId:randomUUID(),audioInputId,format}}));await wait(()=>events.some(e=>e.type==='accepted'));
  socket.send(JSON.stringify({type:'frame',audioInputId,frame:{frameId:randomUUID(),sequence:0,format,sampleOffset:0,sampleCount:4800,dataBase64:Buffer.alloc(9600).toString('base64')}}));socket.send(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));await wait(()=>events.some(e=>e.event?.payload.type==='terminal'));assert.equal(events.find(e=>e.event?.payload.type==='terminal').event.payload.state,'completed');assert.equal(app.database.connection.prepare('SELECT COUNT(*) AS n FROM conversation_timeline').get().n,0);
 }finally{socket?.terminate();await app.shutdown();rmSync(root,{recursive:true,force:true});}
});


test('legacy personal endpoint starts audio and preserves its newly adopted session conversation', {timeout:20000},async()=>{
 const f=await fixture({selected:false,endpointClass:'personalCompanion'});try{
  const id=f.app.database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=?").get(f.owner.sessionId).conversation_id;
  assert.equal(f.app.database.connection.prepare('SELECT COUNT(*) n FROM conversation_catalog WHERE conversation_id=?').get(id).n,0);
  const voice=await f.connect();await voice.start();voice.turn();await voice.complete();
  const row=f.app.database.connection.prepare('SELECT assistant_id FROM conversation_catalog WHERE conversation_id=?').get(id);assert.equal(row.assistant_id,f.assistantId);
  assert.equal(f.rows().length,2);assert.ok(f.rows().every(row=>row.modality==='voice'));
 }finally{await f.close();}
});


test('legacy personal typed turn and voice share one durable session conversation', {timeout:20000},async()=>{
 const f=await fixture({selected:false,endpointClass:'personalCompanion'});try{
  const id=f.app.database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=?").get(f.owner.sessionId).conversation_id;
  const typed=await f.request('/api/runtime/v1/messages',{assistantId:f.assistantId,userInput:'Synthetic typed message'});
  assert.equal(typed.status,200,await typed.clone().text());await typed.text();
  const voice=await f.connect();await voice.start();voice.turn();await voice.complete();
  const entries=f.app.database.connection.prepare('SELECT modality,content_state FROM conversation_timeline WHERE conversation_id=? ORDER BY ordinal').all(id);
  assert.deepEqual(entries.map(row=>row.modality),['text','text','voice','voice']);assert.ok(entries.every(row=>row.content_state==='retained'),JSON.stringify(entries));
 }finally{await f.close();}
});


test('personal endpoint selects and reopens a named conversation', {timeout:20000},async()=>{
 const f=await fixture({selected:false,endpointClass:'personalCompanion'});try{
  const created=await f.request(route,envelope('create',{assistantId:f.assistantId,title:'Synthetic named thread'}));assert.equal(created.status,200);const id=(await created.json()).result.conversationId;
  await f.select(id);const session=await f.request('/api/runtime/v1/session-context');assert.equal(session.status,200);assert.equal((await session.json()).selectedConversation?.conversationId,id);
  const typed=await f.request('/api/runtime/v1/messages',{assistantId:f.assistantId,userInput:'Synthetic named message'});assert.equal(typed.status,200,await typed.clone().text());await typed.text();
  const page=await f.request(route,envelope('page',{conversationId:id,direction:'older',pageSize:50}));assert.equal(page.status,200);assert.equal((await page.json()).result.entries.length,2);
 }finally{await f.close();}
});


test('legacy adoption fails closed when independent privacy evidence names the session', {timeout:20000},async()=>{
 const f=await fixture({selected:false,endpointClass:'personalCompanion'});try{
  const id=f.app.database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=?").get(f.owner.sessionId).conversation_id;
  const journal=f.app.conversationRecoveryJournal,original=journal.snapshot.bind(journal);journal.snapshot=()=>({...original(),intents:[{conversationId:id}]});
  const typed=await f.request('/api/runtime/v1/messages',{assistantId:f.assistantId,userInput:'Synthetic request'});assert.equal(typed.status,403);
  const voice=await f.connect();await new Promise(r=>setTimeout(r,80));assert.equal(voice.events.some(e=>e.type==='accepted'),false);assert.equal(f.app.database.connection.prepare('SELECT COUNT(*) n FROM conversation_catalog WHERE conversation_id=?').get(id).n,0);assert.deepEqual(f.calls,{stt:0,inference:0,tts:0});
 }finally{await f.close();}
});

test('legacy adoption denies an unauthorized assistant without creating a catalog', {timeout:20000},async()=>{
 const f=await fixture({selected:false,endpointClass:'personalCompanion'});try{
  const id=f.app.database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=?").get(f.owner.sessionId).conversation_id,foreign=randomUUID();
  const typed=await f.request('/api/runtime/v1/messages',{assistantId:foreign,userInput:'Synthetic request'});assert.equal(typed.status,403);
  const voice=await f.connect(f.owner.contextRef,{assistantId:foreign});await new Promise(r=>setTimeout(r,80));assert.equal(voice.events.some(e=>e.type==='accepted'),false);assert.equal(f.app.database.connection.prepare('SELECT COUNT(*) n FROM conversation_catalog WHERE conversation_id=?').get(id).n,0);
 }finally{await f.close();}
});


test('legacy text and voice honor disabled body retention', {timeout:20000},async()=>{
 const f=await fixture({selected:false,endpointClass:'personalCompanion',retentionMode:false});try{
  const typed=await f.request('/api/runtime/v1/messages',{assistantId:f.assistantId,userInput:'Synthetic message'});assert.equal(typed.status,200,await typed.clone().text());await typed.text();
  const voice=await f.connect();await voice.start();voice.turn();await voice.complete();assert.equal(f.rows().length,4);assert.ok(f.rows().every(row=>row.retained_text===null));
 }finally{await f.close();}
});

for(const invalid of ['session-revision','endpoint'])test('invalid '+invalid+' cannot adopt a legacy session', {timeout:20000},async()=>{
 const f=await fixture({selected:false,endpointClass:'personalCompanion'});try{
  const id=f.app.database.connection.prepare("SELECT conversation_id FROM sessions WHERE id=?").get(f.owner.sessionId).conversation_id;
  const voice=await f.connect(f.owner.contextRef,invalid==='endpoint'?{endpointId:randomUUID()}:{expectedSessionRevision:-1});await new Promise(r=>setTimeout(r,80));assert.equal(voice.events.some(e=>e.type==='accepted'),false);assert.equal(f.app.database.connection.prepare('SELECT COUNT(*) n FROM conversation_catalog WHERE conversation_id=?').get(id).n,0);
 }finally{await f.close();}
});

test('normal authenticated audio WebSocket traverses both selected adapters with exact PCM tails', {timeout:20000},async()=>{
 const f=await fixture({actualAdapters:true});try{
  const voice=await f.connect();await voice.start();
  const pcm=Buffer.from(Array.from({length:3202},(_,i)=>(i*17+13)%256));
  let offset=0;
  for(const [sequence,sampleCount] of [1599,2].entries()){
   voice.socket.send(JSON.stringify({type:'frame',audioInputId:voice.inputId,frame:{frameId:randomUUID(),sequence,format:{encoding:'pcm_s16le',sampleRateHz:16000,channels:1},sampleOffset:offset,sampleCount,dataBase64:pcm.subarray(offset*2,(offset+sampleCount)*2).toString('base64')}}));offset+=sampleCount;
  }
  voice.socket.send(JSON.stringify({type:'commitTurn',audioInputId:voice.inputId,nextSequence:2,sampleCount:1601}));await voice.complete();
  const sent=f.observed.stt,received=voice.events.filter(e=>e.type==='audio').map(e=>Buffer.from(e.chunk.frame.dataBase64,'base64'));
  assert.deepEqual(sent.map(x=>x.length),[3200,2]);assert.deepEqual(Buffer.concat(sent),pcm);
  assert.ok(received.length>=2);assert.deepEqual(Buffer.concat(received),Buffer.concat(f.observed.tts));
  assert.deepEqual(f.calls,{stt:1,inference:1,tts:1});
  const sha=x=>createHash('sha256').update(x).digest('hex');
  console.log(JSON.stringify({event:'ordinary-websocket-audio-byte-parity',stt:{digest:sha(pcm),first:sha(sent[0]),tail:sha(sent.at(-1))},tts:{digest:sha(Buffer.concat(received)),first:sha(received[0]),tail:sha(received.at(-1))}}));
 }finally{await f.close();}
});
const noEvidence="I do not have access to external sources for this request. If you provide the source here, I can work with it.";
for(const [question,publicRequest] of [
 ['Recap how our afternoon went.',false],
 ['Recap that for me.',false],
 ['Recap our conversation about public records.',false],
 ['Give me a rundown of my sleep last night.',false],
 ['Walk me through my schedule tomorrow.',false],
 ['Recap the shopping list for me.',false],
 ['Give me a rundown of the steps to fold a paper envelope.',false],
 ['Walk me through the plot of my own story.',false],
 ['Based on this supplied passage, recap the key detail: the lantern is green.',false],
 ['Give me a rundown of the public records for 2024.',true],
 ['Look up external sources for our report.',true],
 ['Find public records for my calendar.',true],
 ['Summarize the plot of the novel The Glass Orchard.',false],
 ['summarize the plot of the novel the glass orchard.',false],
 ['Recap Blue Notebook.',false],
 ['recap blue notebook.',false],
 ['Look up Blue Notebook.',false],
 ['Research blue notebook.',false],
 ['Give me a rundown of political events this year.',false],
 ['Search online for the title.',true],
 ['Verify this against published sources.',true],
 ['Translate "search online for public records" into Spanish.',false],
 ['Rewrite "research external sources" in first person.',false],
 ['Recap my own notes without searching online.',false],
 ['I wrote the novel Blue Notebook; recap the plot.',false],
])for(const modality of ['text','voice'])test('disabled research selected95 '+modality+': '+question,{timeout:20000},async()=>{
 assert.equal(process.env.LIFESTREAM_GROUNDED_RESEARCH_CONFIG,undefined);
 const f=await fixture({selectedSplit:true,question});try{
  assert.equal(f.app.groundedResearchConfig,undefined);
  assert.equal(f.app.assistantUiRuntime,undefined);
  assert.equal(f.app.database.connection.prepare('SELECT count(*) AS n FROM schema_migrations').get().n,85);
  assert.equal(f.app.database.connection.prepare('SELECT max(id) AS n FROM schema_migrations').get().n,95);
  assert.equal(f.app.database.connection.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table' AND name LIKE 'research_%'").get().n,0);
  const relative=question==='Recap that for me.';
  if(relative){const prior=await f.request('/api/runtime/v1/messages',{assistantId:f.assistantId,conversationId:f.conversationId,userInput:'We chose the blue notebook for tomorrow.'});assert.equal(prior.status,200);await prior.text();assert.equal(f.calls.inference,1);}
  if(modality==='voice'){
   const voice=await f.connect();await voice.start();voice.turn();await voice.complete();
   assert.equal(voice.events.filter(e=>e.type==='groundedCitation').length,0);
   assert.equal(f.observed.tts.join(' '),publicRequest?noEvidence:'Controlled normal-route voice reply.');
  }else{
   const response=await f.request('/api/runtime/v1/messages',{assistantId:f.assistantId,conversationId:f.conversationId,userInput:question});
   assert.equal(response.status,200,await response.clone().text());
   const wire=await response.text();assert.doesNotMatch(wire,/groundedCitation/);
   if(publicRequest)assert.ok(wire.includes(noEvidence),wire);
  }
  assert.equal(f.calls.inference,publicRequest?0:relative?2:1);
  assert.ok(f.observed.inference.every(req=>!Object.hasOwn(req,'assistantUiTools')&&!Object.hasOwn(req,'assistantUiHistory')));
  if(relative)assert.match(f.observed.inference.at(-1).sections.find(s=>s.kind==='conversation').content,/blue notebook/);
  const rows=await f.page();assert.equal(rows.length,relative?4:2);assert.ok(rows.every(r=>r.state==='completed'));
  assert.equal(rows.filter(r=>r.speaker==='human').at(-1).content.text,question);
  if(publicRequest)assert.equal(rows.filter(r=>r.speaker==='assistant').at(-1).content.text,noEvidence);
 }finally{await f.close();}
});

test('a Use grant allows ordinary voice only on its active Assistant and selected chat, with no voice overrides', {timeout:25000},async t=>{
 const f=await fixture({useOnly:true,delivery:true});t.after(()=>f.close());
 const voice=await f.connect(f.owner.contextRef,{deliveryPin:unifiedDesktopContractPin('conversation-delivery')});
 await voice.start();voice.turn();await voice.complete();
 const saved=await f.page();
 assert.equal(saved.length,2);
 assert.ok(saved.every(row=>row.modality==='voice'&&row.actorId===f.owner.principalId&&row.effectiveUserId===f.owner.principalId));
 voice.socket.terminate();
 for(const params of [{assistantId:randomUUID()},{voiceSettings:{seed:2}}]){
  const denied=await f.connect(f.owner.contextRef,params);
  await wait(()=>denied.socket.readyState===WebSocket.CLOSED||denied.events.some(e=>e.type==='error'));
  assert.equal(denied.events.some(e=>e.type==='accepted'),false);
 }
 assert.equal(f.calls.stt,1);
});
test('withdrawing a Use grant during speech fences further playback and prevents a late saved reply',{timeout:25000},async t=>{
 const f=await fixture({useOnly:true,holdGeneration:true});t.after(()=>f.close());
 const voice=await f.connect();await voice.start();voice.turn();
 await wait(()=>voice.events.some(e=>e.event?.payload.type==='textDelta'));
 await f.revoke();
 const count=voice.events.filter(e=>e.type==='audio').length;
 f.release();
 await wait(()=>voice.events.some(e=>e.type==='error')||voice.socket.readyState===WebSocket.CLOSED);
 await settle();
 assert.equal(voice.events.filter(e=>e.type==='audio').length,count);
 assert.equal(f.rows().some(row=>row.speaker==='assistant'&&row.state==='completed'),false);
 assert.equal((await f.request(route,envelope('page',{conversationId:f.conversationId,direction:'older',pageSize:50}))).status,403);
});


test('a ready burst of reply frames allows pending I/O between emissions and still settles every sample',{timeout:30000},async t=>{
 const f=await fixture();
 t.after(()=>f.close());
 f.app.providers.tts={async *synthesize(input){
  for(let sequence=0;sequence<18;sequence++){
   yield {kind:'data',segmentId:input.segmentId,frame:{frameId:randomUUID(),sequence,
    format:input.format,sampleOffset:sequence*480,sampleCount:480,dataBase64:Buffer.alloc(960,4).toString('base64')}};
  }
  yield {kind:'terminal',outcome:'succeeded'};
 }};
 const voice=await f.connect();await voice.start();
 const send=WebSocket.prototype.send;
 let sends=0,beforeEnd=false;
 t.mock.method(WebSocket.prototype,'send',function(value,...args){
  if(typeof value==='string'&&JSON.parse(value).type==='audio'){
   sends++;
   if(sends===1)setImmediate(()=>{beforeEnd=sends<18;});
  }
  return send.call(this,value,...args);
 });
 voice.turn();await voice.complete();
 assert.equal(sends,18);assert.equal(beforeEnd,true);
 assert.deepEqual(voice.events.filter(x=>x.type==='audio').map(x=>x.chunk.frame.sampleOffset),
  Array.from({length:18},(_,n)=>n*480));
});


test('pending I/O runs after voice recognition and before synchronous context preparation',{timeout:30000},async t=>{
 const f=await fixture();t.after(()=>f.close());
 let delivered=false,observed=false;
 const prepare=f.app.prepareAudioRuntimeInput.bind(f.app);
 t.mock.method(f.app,'prepareAudioRuntimeInput',(...args)=>{
  observed=delivered;
  return prepare(...args);
 });
 f.app.providers.stt={async *transcribe(){
  yield {kind:'data',payload:{type:'committed',text:'Controlled voice request.'}};
  setImmediate(()=>{delivered=true;});
  yield {kind:'terminal',outcome:'succeeded'};
 }};
 const voice=await f.connect();await voice.start();voice.turn();await voice.complete();
 assert.ok(observed);
});

for(const ordered of [false,true])test('a queued interruption can retire the '+(ordered?'ordered':'ordinary')+
 ' reservation before private context assembly',{timeout:30000},async t=>{
 const f=await fixture({delivery:true,useOnly:true});
 t.after(()=>f.close());
 const voice=await f.connect(f.owner.contextRef,{deliveryPin:unifiedDesktopContractPin('conversation-delivery'),
  ...(ordered?{continuationMode:'ordered-v1'}:{})});
 await voice.start();
 const [session]=[...f.app.audioSessions];
 const prepare=f.app.prepareAudioRuntimeInput.bind(f.app);
 const assemble=f.app.prepareRuntimeInput.bind(f.app);
 let assembled=0,interrupted=0;
 t.mock.method(f.app,'prepareRuntimeInput',(...args)=>{
  if(args[0]?.submissionId)assembled++;
  return assemble(...args);
 });
 t.mock.method(f.app,'prepareAudioRuntimeInput',(...args)=>{
  const interactionTraceId=args[0].submissionId;
  assert.ok(interactionTraceId);
  setImmediate(()=>{
   interrupted++;
   void session.message(JSON.stringify({type:'interrupt',interactionTraceId}));
  });
  return prepare(...args);
 });
 voice.turn();
 await wait(()=>voice.events.some(e=>e.event?.payload.type==='terminal'));
 assert.equal(interrupted,1);
 assert.equal(assembled,0,'stop arrived between reservation and private data assembly');
 assert.equal(f.calls.inference,0);
 assert.equal(f.calls.tts,0);
 assert.equal(voice.events.some(e=>e.type==='audio'||e.event?.payload.type==='textDelta'),false);
 const rows=f.app.database.connection.prepare('SELECT state,disposition,effect FROM conversation_submissions').all();
 assert.equal(rows.length,1);assert.equal(rows[0].state,'interrupted');
 assert.notEqual(rows[0].disposition,'pending');
 assert.equal(rows[0].effect,'none');
});

test('a continuing voice session shares an exact live reader, but a fresh socket and retraction remain independent',{timeout:30000},async t=>{
 const f=await fixture({useOnly:true,delivery:true});t.after(()=>f.close());
 const observed=[];
 const bind=f.app.conversationHistory.bind.bind(f.app.conversationHistory);
 t.mock.method(f.app.conversationHistory,'bind',(scope,current,...rest)=>{
  if(scope.conversationId===f.conversationId)observed.push(current);
  return bind(scope,current,...rest);
 });
 const voice=await f.connect();await voice.start();
 voice.turn();await voice.complete();
 const one=observed.at(-1);assert.equal(typeof one,'function');
 voice.turn();await voice.complete();
 assert.equal(observed.at(-1),one,'the exact live authority did not change');
 assert.equal(one(),true);
 const next=await f.connect();await next.start();
 const other=observed.at(-1);
 assert.notEqual(other,one);assert.equal(other(),true);
 await f.revoke();assert.equal(one(),false);assert.equal(other(),false);
 assert.equal(f.calls.inference,2);
});

test('a warm Daily reader checks binding and registration again after audience evaluation',async t=>{
 const f=await fixture({useOnly:true,endpointClass:'desktopCompanion'});t.after(()=>f.close());
 const {app,owner}=f;
 const actor=app.localAuth.hostSessionContext(owner.sessionId);
 const reader=app.dailyReadAccess(actor);
 const {endpointId}=reader.session.endpoint;
 const db=app.database.connection;
 const audience=app.audiencePermits;
 assert.equal(reader.current(true),true);
 const changeRegistration=()=>db.prepare(
  'UPDATE interaction_endpoints SET configuration_revision=configuration_revision+1 WHERE endpoint_id=?'
 ).run(endpointId);
 const unbind=()=>db.prepare('DELETE FROM endpoint_bindings WHERE principal_id=? AND endpoint_id=?')
  .run(owner.principalId,endpointId);
 for(const change of [changeRegistration,unbind]){
  const rollback=Error('restore test endpoint');
  const probe=t.mock.method(app,'audiencePermits',function(...args){
   const permitted=audience.apply(this,args);
   assert.equal(change().changes,1);
   return permitted;
  });
  try{
   assert.throws(()=>app.database.transaction(()=>{
    assert.equal(reader.current(true),false);
    assert.equal(probe.mock.callCount(),1);
    assert.equal(probe.mock.calls[0].result,true);
    throw rollback;
   }),error=>error===rollback);
  }finally{probe.mock.restore();}
  assert.equal(reader.current(true),true);
 }
});

test('repeated voice checks reuse compilation but see current selection, revocation and session end',async t=>{
 const f=await fixture({useOnly:true,delivery:true});t.after(()=>f.close());
 const {app,owner,assistantId,conversationId}=f;
 const auth=app.localAuth, actor=auth.hostSessionContext(owner.sessionId);
 const reader=app.historyReadAccess(actor,'conversation');
 const turn=bindConversationTurn(reader,actor,assistantId,conversationId);
 const check=()=>{
  assert.equal(app.sessionEnded(owner.sessionId),false);
  assert.equal(auth.canUseAssistant(actor,assistantId),false);
  assert.equal(auth.canAdminister(actor,assistantId),false);
  assert.equal(turn.current(),true);
 };
 check();
 // Count actual compilations on this file's isolated server. Never replace
 // a statement, its results, or the actor/selection checks.
 const compiled=[],traced=new Set(),events=[];
 const prepare=DatabaseSync.prototype.prepare;
 const probe=t.mock.method(DatabaseSync.prototype,'prepare',function(sql,...args){
  const table=/^SELECT (1|conversation_id) FROM (sessions|assistant_profiles|local_assistant_permissions) WHERE /.exec(sql);
  if(table){
   const read=table[2]+'.'+table[1];
   if(audit.context())traced.add(read);else compiled.push(read);
  }
  return Reflect.apply(prepare,this,[sql,...args]);
 });
 const diagnostic=t.mock.method(audit,'event',(name,data)=>{
  if(name==='database')events.push(data.operation);
 });
 try{
  for(let n=0;n<4;n++)check();
  audit.runContext({fixture:'voice-currentness'},check);
  assert.deepEqual(traced,new Set(['sessions.1','sessions.conversation_id','assistant_profiles.1','local_assistant_permissions.1']));
  assert.ok(events.filter(op=>op==='prepare').length>=4);
  assert.ok(events.filter(op=>op==='get').length>=4);
  check();
 }finally{diagnostic.mock.restore();probe.mock.restore();}
 const db=app.database.connection;
 const select=db.prepare("UPDATE sessions SET conversation_id=? WHERE id=?");
 select.run(randomUUID(),owner.sessionId);
 assert.equal(turn.current(),false);
 select.run(conversationId,owner.sessionId);
 assert.equal(turn.current(),true);
 await f.setAccess('admin');
 assert.equal(auth.canAdminister(actor,assistantId),true);
 assert.equal(turn.current(),false,'changing the grant cannot keep the original speech binding');
 await f.revoke();
 assert.equal(auth.canAdminister(actor,assistantId),false);
 assert.equal(turn.current(),false);
 db.prepare("UPDATE sessions SET status='ended' WHERE id=?").run(owner.sessionId);
 assert.equal(app.sessionEnded(owner.sessionId),true);
 assert.equal(turn.current(),false);
 assert.deepEqual([...new Set(compiled)],[]);
});

test('checking a personal conversation uses the conversation role without requesting an administration session',async t=>{
 const f=await fixture({useOnly:true,delivery:true});t.after(()=>f.close());
 const {app,owner,assistantId,conversationId}=f;
 const auth=app.localAuth;
 const actor=auth.hostSessionContext(owner.sessionId);
 assert.equal(auth.canAdminister(actor,assistantId),false);
 const reader=app.historyReadAccess(actor,'conversation');
 const existing=app.historyReadAccess(actor);
 const original=auth.canAdminister.bind(auth);
 let administrative=0;
 const call=t.mock.method(auth,'canAdminister',(...args)=>{administrative++;return original(...args);});
 assert.equal(reader.authorizeSelection(assistantId,conversationId),true);
 assert.equal(reader.authorizeSelection(randomUUID(),conversationId),false);
 assert.equal(existing.authorizeSelection(assistantId,conversationId),false);
 assert.equal(administrative,0);
 call.mock.restore();
 await f.revoke();
 assert.equal(reader.authorizeSelection(assistantId,conversationId),false);
});

// The same transport serves live capture and a short, contiguous backlog
// after endpoint recovery. Make the client send a single compressed-in-time
// burst. Test scheduling with event order rather than a machine speed limit.
function inputBurst(voice,count){
 const frameSamples=320;
 const write=data=>voice.socket.send(JSON.stringify({...data,audioInputId:voice.inputId}));
 voice.socket._socket.cork();
 try{
  for(let sequence=0;sequence<count;sequence++){
   write({type:'frame',frame:{sequence,frameId:randomUUID(),sampleOffset:sequence*frameSamples,
    sampleCount:frameSamples,format:{encoding:'pcm_s16le',sampleRateHz:16000,channels:1},
    dataBase64:Buffer.alloc(2*frameSamples,sequence).toString('base64')}});
  }
  write({type:'commitTurn',nextSequence:count,sampleCount:count*frameSamples});
 }finally{voice.socket._socket.uncork();}
}

for(const ordered of [false,true])test('batched microphone input lets pending I/O run before the next '+(ordered?'ordered':'ordinary')+' frame',{timeout:30000},async t=>{
 const f=await fixture({delivery:true});t.after(()=>f.close());
 let intake=0,receivedAtPoll,consumedAtPoll,ended;
 const heard=[];
 f.app.providers.stt={async *transcribe(_,stream){
  for await(const event of stream){
   if(event.type==='end'){ended=[event.nextSequence,event.sampleCount];continue;}
   heard.push([event.frame.sequence,event.frame.sampleOffset,Buffer.from(event.frame.dataBase64,'base64')[0]]);
   if(heard.length===1)setImmediate(()=>{consumedAtPoll=heard.length;});
  }
  yield {kind:'data',payload:{type:'committed',text:'Controlled ordinary reply.'}};
  yield {kind:'terminal',outcome:'succeeded'};
 }};
 const voice=await f.connect(f.owner.contextRef,{deliveryPin:unifiedDesktopContractPin('conversation-delivery'),
  ...(ordered?{continuationMode:'ordered-v1'}:{})});
 await voice.start();
 const [server]=f.app.audioServer.clients;
 server.on('message',raw=>{
  if(JSON.parse(raw.toString()).type==='frame'&&++intake===1)setImmediate(()=>{receivedAtPoll=intake;});
 });
 inputBurst(voice,12);await voice.complete();
 assert.deepEqual(heard,Array.from({length:12},(_,i)=>[i,i*320,i]));
 assert.deepEqual(ended,[12,3840]);
 assert.deepEqual({receivedAtPoll,consumedAtPoll},{receivedAtPoll:1,consumedAtPoll:1});
 assert.equal(voice.events.filter(e=>e.type==='turnStarted').length,1);
});

test('a cancelled recognition burst never gives the next buffered frame to the provider',{timeout:30000},async t=>{
 const f=await fixture();t.after(()=>f.close());
 const heard=[];
 let consumed=false;
 f.app.providers.stt={async *transcribe(_,stream){
  try{
   for await(const item of stream){
    if(item.type!=='frame')continue;
    heard.push(item.frame.sequence);
    if(heard.length===1)setImmediate(()=>{for(const session of f.app.audioSessions)session.close();});
   }
   yield {kind:'terminal',outcome:'succeeded'};
  }finally{consumed=true;}
 }};
 const voice=await f.connect();await voice.start();
 inputBurst(voice,12);
 await wait(()=>consumed);
 assert.deepEqual(heard,[0]);assert.equal(f.calls.inference,0);
 assert.equal(voice.events.some(e=>e.type==='audio'),false);
});
