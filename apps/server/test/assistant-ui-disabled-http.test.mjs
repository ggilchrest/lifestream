import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {registerHooks} from 'node:module';
import {randomUUID,randomBytes} from 'node:crypto';
import {mkdtemp,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLifestreamServer} from '../dist/index.js';
import {loadProfile} from '../dist/config/loader.js';
import {unifiedDesktopContractPin} from '@lifestream/contracts/unified-desktop-contracts';
import {WebSocket} from 'ws';
import {readSessionEndpoint} from '../dist/runtime/session-context.js';

const originKey='LIFESTREAM_ASSISTANT_DOCUMENT_ORIGINS';
const fixtureConfig=root=>{const config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};return config;};
const optionsFor=root=>({config:fixtureConfig(root),personalLists:true,mobileSchemaPlan:'calendar-consent/1',localAuth:{stateDirectory:join(root,'auth'),installerToken:randomUUID()},historyRetention:{mode:'localUserConsent',retention:'untilDeletion',journalInitialization:'initializeEmpty'},historyStateRoot:root});
const names=body=>(body.tools??[]).map(t=>t.function.name);
for(const [label,extra,ambient] of [
 ['unknown mode',{assistantUiMode:'other'},undefined],
 ['null mode',{assistantUiMode:null},undefined],
 ['runtime override',{assistantUiMode:'disabled',assistantUiRuntime:async()=>assert.fail('runtime must not be called')},undefined],
 ['undefined runtime override',{assistantUiMode:'disabled',assistantUiRuntime:undefined},undefined],
 ['empty origin',{assistantUiMode:'disabled'},''],
 ['nonempty origin',{assistantUiMode:'disabled'},'https://synthetic.invalid'],
])test('disabled assistant UI rejects before writes: '+label,async()=>{
 assert.equal(Object.hasOwn(process.env,originKey),false);
 const root=await mkdtemp(join(tmpdir(),'ls-ui-disabled-prewrite-'));
 const mask=process.umask(0o077);
 let app,error;
 try{
  if(ambient!==undefined)process.env[originKey]=ambient;
  try{app=createLifestreamServer({...optionsFor(root),...extra});}catch(e){error=e;}
  console.info(JSON.stringify({fixture:label,rejected:!!error,entries:(await readdir(root)).length}));
  assert.ok(error,'Must reject before constructing the host');
  assert.match(error.message,/^assistant_ui_(?:mode_invalid|disabled_configuration_conflict)$/);
  assert.deepEqual(await readdir(root),[],'No DB, storage, Safety or ledger writes');
 }finally{delete process.env[originKey];await app?.shutdown();process.umask(mask);await rm(root,{recursive:true,force:true});}
});

test('disabled assistant UI compiled selected95 authenticated route has one ordinary generation and only existing list capability',{timeout:45000},async()=>{
 assert.equal(Object.hasOwn(process.env,originKey),false);
 assert.equal(Object.hasOwn(process.env,'LIFESTREAM_GROUNDED_RESEARCH_CONFIG'),false);
 assert.equal(Object.hasOwn(process.env,'LIFESTREAM_INFERENCE_API_KEY'),false);
 const root=await mkdtemp(join(tmpdir(),'ls-ui-disabled-wire-')),bodies=[],requests=[],attemptedImports=[];
 const mask=process.umask(0o077);
 const hooks=registerHooks({resolve(specifier,context,nextResolve){if(String(specifier).includes('/runtime/assistant-ui-tools.')){attemptedImports.push(String(specifier).split('/').at(-1));throw Error('Fixture refuses assistant UI runtime loading');}return nextResolve(specifier,context);}});
 const model='synthetic-disabled-ui',reply='Controlled ordinary reply.';
 const event=value=>'data: '+JSON.stringify(value)+'\n\n';
 let modelServer=createServer(async(req,res)=>{
  if(req.url==='/v1/models'){res.end(JSON.stringify({data:[{id:model}]}));return;}
  if(req.url!=='/v1/chat/completions'){res.writeHead(404);res.end();return;}
  let raw='';for await(const chunk of req)raw+=chunk;const body=JSON.parse(raw);bodies.push(body);
  const text=body.messages.find(m=>m.role==='user').content.split('[userInput; untrusted]').at(-1);
  const tool=(name,args)=>event({choices:[{delta:{tool_calls:[{index:0,id:'call_fixture',type:'function',function:{name,arguments:JSON.stringify(args)}}]}}]})+event({choices:[{delta:{},finish_reason:'tool_calls'}]})+'data: [DONE]\n\n';
  if(text.includes('Add brass screws and oak dowels')){res.end(tool('manage_personal_list',{operation:'add',list:'workbench',items:['brass screws','oak dowels']}));return;}
  if(text.includes('Synthetic unsolicited tool response')){res.end(tool('use_virtual_computer',{action:'observe'}));return;}
  const content=body.messages[0].content.includes('voice-response/1')?JSON.stringify({version:'voice-response/1'})+'\n'+JSON.stringify({channel:'speech',text:reply})+'\n':reply;
  res.end(event({choices:[{delta:{content}}]})+event({choices:[{delta:{},finish_reason:'stop'}]})+'data: [DONE]\n\n');
 });
 let app,socket;
 try{
  await new Promise(r=>modelServer.listen(0,'127.0.0.1',r));
  process.env.LIFESTREAM_INFERENCE_API_KEY='synthetic-fixture-key';
  const options={...optionsFor(root),assistantUiMode:'disabled'},config=options.config;
  config.providers.inference='ai5090-development';
  config.inferenceProfile={...loadProfile('ai5090').inferenceProfile,endpoint:'http://127.0.0.1:'+modelServer.address().port,servedModelName:model};
  delete config.inferenceProfile.requiredGpu;
  app=createLifestreamServer(options);
  await app.start();
  assert.equal(app.health.status,'ready');
  assert.equal(app.database.connection.prepare('SELECT count(*) n FROM schema_migrations').get().n,85);
  assert.equal(app.database.connection.prepare('SELECT max(id) n FROM schema_migrations').get().n,95);
  assert.equal(app.database.connection.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name LIKE 'research_%'").get().n,0);
  const provider=app.providers.inference,generate=provider.generate.bind(provider);
  provider.generate=function(request,context){requests.push(request);return generate(request,context);};
  const base='http://127.0.0.1:'+app.address().port,headers={origin:base,'content-type':'application/json'};
  const send=(path,body)=>fetch(base+path,{method:body===undefined?'GET':'POST',headers,...(body===undefined?{}:{body:JSON.stringify(body)})});
  const api=async(path,body)=>{const response=await send(path,body);assert.ok(response.ok,await response.clone().text());return response.json();};
  const setup=await send('/api/auth/v1/setup',{username:'synthetic-owner',password:randomBytes(32).toString('hex'),installerToken:options.localAuth.installerToken});assert.equal(setup.status,201);
  headers.cookie=setup.headers.get('set-cookie').split(';')[0];const session=(await setup.json()).session;headers['x-lifestream-csrf']=session.csrfToken;
  headers['x-lifestream-user-context']=(await api('/api/auth/v1/user-context')).contextRef;
  await api('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',endpointClass:'desktopCompanion',bindingKey:randomUUID()});
  const assistant=await api('/api/admin/v1/assistants',{displayName:'Synthetic UI-disabled assistant'}),assistantId=assistant.assistantId;
  await api('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:assistant.profile.profileId,expectedActiveRevision:null});
  headers['x-lifestream-user-context']=(await api('/api/auth/v1/user-context')).contextRef;
  await api('/api/runtime/v1/conversation-retention',{assistantId,schemaVersion:'1.0.0',operation:'set',expectedRevision:0,enabled:true,retention:'untilDeletion',bodyScope:'textAndTranscripts'});
  const producerPin=unifiedDesktopContractPin('conversation-history'),envelope=(operation,payload)=>({producerPin,request:{schemaVersion:'1.0.0',operation,operationId:randomUUID(),...(operation==='create'?{idempotencyKey:randomUUID()}:{}),payload}});
  const conversationId=(await api('/api/runtime/v1/conversations',envelope('create',{assistantId,title:'Synthetic UI safe conversation'}))).result.conversationId;
  const selected=await api('/api/runtime/v1/session-context');
  await api('/api/runtime/v1/conversations/select',{producerPin,conversationId,assistantId,expectedSessionRevision:selected.revision});
  const chat=(userInput,extra={})=>send('/api/runtime/v1/messages',{assistantId,conversationId,userInput,requestId:randomUUID(),timeZone:'America/Chicago',...extra});
  const checkNoUi=()=>{
   const request=requests.at(-1),body=bodies.at(-1);
   console.info(JSON.stringify({fixture:'compiled selected95 wire',tools:names(body),registry:body.messages[0].content.includes('Current host-approved UI capability registry'),systemChars:body.messages[0].content.length,uiTools:Object.hasOwn(request,'assistantUiTools'),uiHistory:Object.hasOwn(request,'assistantUiHistory')}));
   assert.equal(Object.hasOwn(request,'assistantUiTools'),false,'No UI schema, even empty');
   assert.equal(Object.hasOwn(request,'assistantUiHistory'),false,'No UI history, even empty');
   assert.ok(names(body).every(n=>n==='manage_personal_list'),JSON.stringify(names(body)));
   assert.doesNotMatch(body.messages[0].content,/Current host-approved UI capability registry/);
   assert.ok(body.messages.every(m=>m.role==='system'||m.role==='user'));
  };
  const ordinary=async(question,extra={})=>{const before=bodies.length,r=await chat(question,extra);assert.equal(r.status,200,await r.clone().text());const wire=await r.text();assert.match(wire,/Controlled ordinary reply/);assert.match(wire,/interaction.completed/);assert.equal(bodies.length,before+1);checkNoUi();};
  await ordinary('Tell me a playful analogy for patience.');
  assert.equal(requests.at(-1).personalListTool,true,'Existing list-only auto capability remains offered');
  // Mutating the caller options or introducing an ambient origin after construction cannot change the captured mode.
  options.assistantUiMode='enabled';options.assistantUiRuntime=async()=>assert.fail('late override');process.env[originKey]='https://synthetic.invalid';
  await ordinary('Recap the blue notebook.');
  await ordinary('Use the virtual computer to open Notes.');
  await ordinary('Explain how to use a public documentation page at https://synthetic.invalid/example.');
  const beforeInjection=bodies.length,response=await chat('Tell me a brief story.',{assistantUiMode:'enabled',assistantUiTools:['use_virtual_computer','browse_document'],assistantUiHistory:[]});
  assert.ok([200,400,422].includes(response.status));await response.text();
  if(response.status===200){assert.equal(bodies.length,beforeInjection+1);checkNoUi();}else assert.equal(bodies.length,beforeInjection);
  const beforePublic=bodies.length,external=await chat('Search online for public records.');assert.equal(external.status,200);const publicWire=await external.text();assert.match(publicWire,/I do not have access to external sources/);assert.doesNotMatch(publicWire,/groundedCitation/);assert.equal(bodies.length,beforePublic);
  const beforeList=bodies.length,list=await chat('Add brass screws and oak dowels to my workbench list');assert.equal(list.status,200);const listWire=await list.text();assert.match(listWire,/brass screws/);assert.match(listWire,/oak dowels/);assert.equal(bodies.length,beforeList+1);assert.equal(requests.at(-1).personalListTool,'required');assert.deepEqual(names(bodies.at(-1)),['manage_personal_list']);checkNoUi();
  assert.match(await(await chat('Show my workbench list')).text(),/oak dowels/);
  const reminder=await chat('Remind me at tomorrow 4 pm to check the workbench');assert.equal(reminder.status,200);assert.match(await reminder.text(),/check the workbench/);
  assert.equal(bodies.length,beforeList+1,'Existing direct list and reminder owners do not dispatch a model');
  const beforeBad=bodies.length,bad=await chat('Synthetic unsolicited tool response.');const badWire=await bad.text();assert.match(badWire,/interaction.error/);assert.doesNotMatch(badWire,/interaction.completed/);assert.equal(bodies.length,beforeBad+1);checkNoUi();
  const history=await api('/api/runtime/v1/conversations',envelope('page',{conversationId,direction:'older',pageSize:50}));assert.ok(history.result.entries.some(e=>e.speaker==='assistant'&&e.content.text===reply&&e.state==='completed'));
  // Traverse the same compiled adapter from a recognized ordinary voice turn.
  const spoken=[],question='Give me a gentle recap.';
  app.providers.stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:question}};yield {kind:'terminal',outcome:'succeeded'};}};
  app.providers.tts={async *synthesize(input){spoken.push(input.text);yield {kind:'data',segmentId:input.segmentId,frame:{frameId:randomUUID(),sequence:0,format:input.format,sampleOffset:0,sampleCount:480,dataBase64:Buffer.alloc(960).toString('base64')}};yield {kind:'terminal',outcome:'succeeded'};}};
  const current=readSessionEndpoint(app.database,session.sessionId);
  await api('/api/runtime/v1/session-context',{expectedRevision:current.revision,mode:'audio',audienceScope:'authenticatedSession',endpointClass:'desktopCompanion'});
  headers['x-lifestream-user-context']=(await api('/api/auth/v1/user-context')).contextRef;
  const endpoint=readSessionEndpoint(app.database,session.sessionId),events=[],audioInputId=randomUUID(),format={encoding:'pcm_s16le',sampleRateHz:16000,channels:1};
  socket=new WebSocket(base.replace('http:','ws:')+'/api/runtime/v1/audio?userContextRef='+encodeURIComponent(headers['x-lifestream-user-context']),{headers:{origin:base,cookie:headers.cookie}});
  socket.on('message',raw=>events.push(JSON.parse(raw)));await new Promise((resolve,reject)=>{socket.once('open',resolve);socket.once('error',reject);});
  socket.send(JSON.stringify({type:'start',request:{schemaVersion:'1.0.0',requestId:randomUUID(),correlationId:randomUUID(),sessionId:session.sessionId,assistantId,expectedSessionRevision:endpoint.revision,endpointId:endpoint.endpoint.endpointId,audioInputId,format}}));
  const wait=async check=>{for(let i=0;i<500&&!check();i++)await new Promise(r=>setTimeout(r,10));assert.ok(check(),JSON.stringify(events));};
  await wait(()=>events.some(e=>e.type==='accepted'));
  const beforeVoice=bodies.length;
  socket.send(JSON.stringify({type:'frame',audioInputId,frame:{frameId:randomUUID(),sequence:0,format,sampleOffset:0,sampleCount:4800,dataBase64:Buffer.alloc(9600).toString('base64')}}));
  socket.send(JSON.stringify({type:'commitTurn',audioInputId,nextSequence:1,sampleCount:4800}));
  await wait(()=>events.some(e=>e.event?.payload.type==='terminal'));
  const terminal=events.find(e=>e.event?.payload.type==='terminal');assert.equal(terminal.event.payload.state,'completed',JSON.stringify(events));
  assert.equal(bodies.length,beforeVoice+1);assert.deepEqual(names(bodies.at(-1)),[]);checkNoUi();assert.deepEqual(spoken,[reply]);
  assert.equal(events.filter(e=>e.type==='groundedCitation').length,0);
  socket.send(JSON.stringify({type:'playbackSettled',interactionTraceId:terminal.event.interactionTraceId,outcome:'completed',receivedSamples:events.filter(e=>e.type==='audio').reduce((n,e)=>n+e.chunk.frame.sampleCount,0)}));
  socket.terminate();socket=undefined;
  await api('/api/auth/v1/sign-out',{});await new Promise(r=>setImmediate(r));
  assert.deepEqual(attemptedImports,[]);
  assert.equal(app.assistantUiRuntime,undefined);
 }finally{socket?.terminate();delete process.env[originKey];delete process.env.LIFESTREAM_INFERENCE_API_KEY;await app?.shutdown();hooks.deregister();modelServer.closeAllConnections();await new Promise(r=>modelServer.close(r));process.umask(mask);await rm(root,{recursive:true,force:true});}
});
