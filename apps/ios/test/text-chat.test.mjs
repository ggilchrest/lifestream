import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,copyFile,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {spawn,spawnSync} from 'node:child_process';
import {createServer} from 'node:http';
import {randomBytes,randomUUID} from 'node:crypto';



async function probe(t){
 const root=await mkdtemp(join(tmpdir(),'ls-ios-text-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const source=name=>fileURLToPath(new URL('../ios/App/CapApp-SPM/Sources/CapApp-SPM/'+name,import.meta.url));
 await copyFile(new URL('./text-probe.swift',import.meta.url),join(root,'main.swift'));
 const pkg=fileURLToPath(new URL('../native',import.meta.url));
 const buildArgs=['build','--package-path',pkg,'-j','4'];
 const built=spawnSync('swift',buildArgs,{encoding:'utf8'});assert.equal(built.status,0,built.stderr);
 const bin=spawnSync('swift',[...buildArgs,'--show-bin-path'],{encoding:'utf8'}).stdout.trim(),objects=join(bin,'AssistantCore.build');
 const core=existsSync(join(bin,'AssistantCore.o'))?['-I',bin,join(bin,'AssistantCore.o')]:
  ['-I',join(bin,'Modules'),...(await readdir(objects)).filter(n=>n.endsWith('.o')).map(n=>join(objects,n))];
 const argumentsList=['-D','DEBUG',...core,join(pkg,'../test/phone-session.swift'),source('NativeTransport.swift'),source('ConnectionStore.swift'),source('NativeText.swift'),join(root,'main.swift'),'-o',join(root,'probe')];
 const compiled=spawnSync('swiftc',argumentsList,{encoding:'utf8'});assert.equal(compiled.status,0,compiled.stderr);
 const run=configuration=>new Promise((resolve,reject)=>{const child=spawn(join(root,'probe'),[],{stdio:['pipe','pipe','pipe']});let out='',error='';child.stdout.on('data',x=>out+=x);child.stderr.on('data',x=>error+=x);child.on('error',reject);child.on('close',code=>{if(code!==0)return reject(Error(error||`Native text probe exited ${code}`));try{resolve(JSON.parse(out))}catch{reject(Error(out+error))}});child.stdin.end(JSON.stringify(configuration)+'\n');});
 return {root,run};
}

test('native typed chat completes the real isolated runtime SSE protocol without audio',{timeout:240000},async t=>{
 const {createLifestreamServer}=await import('../../server/src/index.ts'),{loadProfile}=await import('../../server/src/config/loader.ts');
 const {root,run}=await probe(t),config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
 const installerToken=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex'),app=createLifestreamServer({config,localAuth:{stateDirectory:join(root,'auth'),installerToken},audiencePrivacy:{sourceIds:[]}});await app.start();t.after(()=>app.shutdown());
 const endpoint=`http://127.0.0.1:${app.address().port}`;let cookie='',csrf='';
 const api=async(path,body)=>{const response=await fetch(endpoint+path,{method:'POST',headers:{origin:endpoint,'content-type':'application/json',cookie,'x-lifestream-csrf':csrf},body:JSON.stringify(body)});if(response.headers.has('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0];const value=await response.json();csrf=value.session?.csrfToken??csrf;assert.ok(response.ok,JSON.stringify(value));return value;};
 await api('/api/auth/v1/setup',{username:'ios-text',password,installerToken});const assistant=await api('/api/admin/v1/assistants',{displayName:'Synthetic typed chat'});
 const proposal=await api('/api/auth/v1/proposals',{operation:{method:'POST',path:`/api/admin/v1/assistants/${assistant.assistantId}/activate`,body:{profileId:assistant.profile.profileId,expectedActiveRevision:null},expectedRevision:null}});await api(`/api/auth/v1/proposals/${proposal.proposalId}/approve`,{reviewedDigest:proposal.digest,humanConfirmed:true});
 let audioRequests=0;app.server.on('upgrade',()=>audioRequests++);
 const result=await run({endpoint,password,assistantId:assistant.assistantId,context:'true'});assert.equal(result.ok,true,JSON.stringify(result));assert.match(result.result.text,/Synthetic typed question/);assert.equal(result.result.trace,'b392061b-0300-46b9-ab89-aad7f611093c');assert.match(result.result.interactionTraceId,/^[a-f0-9-]{36}$/);assert.equal(result.active,false);assert.equal(audioRequests,0);assert.equal(result.physicalAudio,false);
});

test('native text rejects incomplete, mismatched, failed and oversized replies and cancels stale requests',{timeout:90000},async t=>{
 const {run}=await probe(t),assistantId=randomUUID(),interactionId=randomUUID(),trace='b392061b-0300-46b9-ab89-aad7f611093c';let scenario='complete',closed=false,closedAt=0,requests=0;
 const listSurfaceId=randomUUID(),control='done '+randomUUID();
 const frame=(event,data)=>`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
 const start=frame('interaction.started',{interactionId,assistantId,sessionId:randomUUID()}),delta=frame('message.delta',{interactionId,text:'Synthetic reply.'}),complete=frame('interaction.completed',{interactionId});
 const server=createServer(async(req,res)=>{
  if(req.url==='/api/auth/v1/sign-in'){res.writeHead(200,{'content-type':'application/json','set-cookie':'lifestream_123=syntheticCookie; Path=/; HttpOnly'}).end(JSON.stringify({session:{csrfToken:'synthetic-csrf'}}));return;}
  assert.equal(req.url,'/api/runtime/v1/messages');assert.equal(req.headers['x-lifestream-csrf'],'synthetic-csrf');assert.match(req.headers.cookie,/syntheticCookie/);requests++;res.on('close',()=>{closed=true;closedAt=Date.now()});
  let body='';for await(const chunk of req)body+=chunk;
  if(scenario==='card'){
    assert.deepEqual(JSON.parse(body),{assistantId,userInput:control,requestId:trace,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone,
      listSurfaceId,itemRevision:2,refreshListSurface:true});
    res.writeHead(200,{'content-type':'text/event-stream'});
    res.end(start+delta+frame('message.surface',{interactionId,messages:[],originalOperation:'saved'})+complete);
    return;
  }
  assert.deepEqual(JSON.parse(body),{assistantId,userInput:'Synthetic typed question.',requestId:trace,timeZone:Intl.DateTimeFormat().resolvedOptions().timeZone});
  if(scenario==='denied-list'){
    res.writeHead(403,{'content-type':'application/json'}).end(JSON.stringify({code:'list_scope_unavailable'}));return;
  }
  if(scenario==='context-preparation'||scenario==='context-changed'){
   const message=scenario==='context-preparation'?'Current world context is unavailable.':'Current interaction context is unavailable.';
   res.writeHead(409,{'content-type':'application/json'}).end(JSON.stringify({code:'runtime_context_changed',message}));return;
  }
  if(['foreign-error','malformed-error','oversized-error','wrong-content-type','wrong-code','unauthorized'].includes(scenario)){
   const body=scenario==='foreign-error'?JSON.stringify({code:'runtime_context_changed',message:'DO_NOT_SHOW_PRIVATE_SERVER_TEXT'}):scenario==='malformed-error'?'{':JSON.stringify({code:scenario==='wrong-code'?'another_conflict':'runtime_context_changed',message:'Current interaction context is unavailable.',padding:'x'.repeat(scenario==='oversized-error'?5000:0)});
   res.writeHead(scenario==='unauthorized'?401:409,{'content-type':scenario==='wrong-content-type'?'text/plain':'application/json'}).end(body);return;
  }
  res.writeHead(200,{'content-type':'text/event-stream'});res.write(start);
  if(['cancel','changeOrigin'].includes(scenario)){res.write(': waiting\n\n');return;}
  if(scenario==='presentation'){
   const description={intro:'Here it is.',fallbackText:'List: two tasks'};
   res.end(frame('message.delta',{interactionId,text:'List: two tasks',listPresentation:description})+frame('message.surface',{interactionId,messages:[]})+complete);return;
  }
  if(scenario==='error'){res.end(frame('message.delta',{interactionId,text:'Do not show'})+frame('interaction.error',{code:'runtime_input_stale',message:'Scope changed'}));return;}
  if(scenario==='not-saved'){res.end(frame('interaction.error',{interactionId,code:'list_items_not_saved'}));return;}
  if(scenario==='mismatch'){res.end(frame('message.delta',{interactionId:randomUUID(),text:'Do not show'})+complete);return;}
  if(scenario==='large'){res.end(frame('message.delta',{interactionId,text:'x'.repeat(65537)})+complete);return;}
  res.end(delta+(scenario==='incomplete'?'':complete));
 });await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});const input={endpoint:`http://127.0.0.1:${server.address().port}`,password:'synthetic-password',assistantId};
 const good=await run(input);assert.deepEqual(good,{ok:true,result:{text:'Synthetic reply.',trace,interactionTraceId:interactionId},active:false,physicalAudio:false});
 for(const value of ['incomplete','mismatch','error','not-saved','large','cancel','changeOrigin','context-preparation','context-changed','foreign-error','malformed-error','oversized-error','wrong-content-type','wrong-code','unauthorized']){
  scenario=value;closed=false;const before=requests;const result=await run({...input,[value]:'true'});assert.equal(result.ok,false,value);assert.equal(result.active,false,value);assert.ok(result.message.length,value);assert.ok(!JSON.stringify(result).includes('Do not show'));assert.ok(!JSON.stringify(result).includes('DO_NOT_SHOW_PRIVATE_SERVER_TEXT'));assert.equal(closed,true,value);assert.equal(requests,before+1,'no automatic replay of a failed request');
  if(value==='not-saved')assert.equal(result.message,'The items were not saved. Try again with the list name and items.');
  if(value==='context-preparation')assert.match(result.message,/could not prepare.*runtime_context_changed/);
  if(value==='context-changed')assert.match(result.message,/changed before.*runtime_context_changed/);
  if(['foreign-error','malformed-error','oversized-error','wrong-content-type','wrong-code'].includes(value))assert.equal(result.message,'The server could not accept this message (409).');
  if(value==='unauthorized')assert.equal(result.message,'Sign in again to send a message.');
  if(['cancel','changeOrigin'].includes(value))assert.ok(Date.now()-closedAt>=200,'request closed before the probe process exited');
 }
 assert.equal(requests,16);
 scenario='context-preparation';const diagnostic=await run({...input,diagnostics:'true'});assert.deepEqual(diagnostic.diagnostics,[{event:'http_text',status:409,turn:23}]);assert.ok(!JSON.stringify(diagnostic.diagnostics).includes('Synthetic typed question'));
 scenario='presentation';const card=await run(input);
 assert.equal(card.ok,true);assert.deepEqual(card.result.listPresentation,{intro:'Here it is.',fallbackText:'List: two tasks'});
 assert.equal(card.result.text,'List: two tasks');assert.deepEqual(card.result.surface,[]);
 const blank=await run({...input,input:' '});assert.equal(blank.ok,false);assert.equal(requests,18,'invalid blank input is rejected before network dispatch');
 scenario='card';
 const refreshed=await run({...input,listSurfaceId,itemRevision:'2',input:control,refreshListSurface:'true'});
 assert.equal(refreshed.result.originalOperation,'saved');assert.equal(refreshed.result.trace,trace);
 for(const invalid of [{refreshListSurface:'true'},{listSurfaceId:'unknown'}])
  assert.equal((await run({...input,...invalid})).ok,false);
 assert.equal(requests,19,'a malformed refresh must not become an ordinary chat command');
 scenario='denied-list';
 const denied=await run(input);assert.equal(denied.ok,false);assert.match(denied.message,/keep chatting/);
});

test('native text preserves the selected chat, delivery offer and explicit retry identity',{timeout:120000},async t=>{
 const {run}=await probe(t),assistantId=randomUUID(),conversationId=randomUUID(),posts=[];
 const {unifiedDesktopConsumerPins}=await import('../../daily-web/owners/unified-desktop-contracts.js');
 const deliveryPin=unifiedDesktopConsumerPins['conversation-delivery'];
 const server=createServer(async(req,res)=>{
  if(req.url==='/api/auth/v1/sign-in'){
   res.writeHead(200,{'content-type':'application/json','set-cookie':'lifestream_123=syntheticCookie; Path=/; HttpOnly'});
   res.end(JSON.stringify({session:{csrfToken:'synthetic-csrf'}}));return;
  }
  assert.equal(req.url,'/api/runtime/v1/messages');
  let raw='';for await(const chunk of req)raw+=chunk;posts.push(JSON.parse(raw));
  res.writeHead(503,{'content-type':'application/json'});res.end('{}');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 t.after(()=>new Promise(resolve=>server.close(resolve)));
 const source={assistantId,endpoint:'http://127.0.0.1:'+server.address().port,password:randomUUID()};
 const request={...source,conversationId,deliveryPin:JSON.stringify(deliveryPin)};
 for(const input of [request,{...request,retryRevision:'3'}])assert.equal((await run(input)).ok,false);
 assert.equal(posts.length,2);
 const [original,retry]=posts;
 assert.equal(original.conversationId,conversationId);assert.deepEqual(original.deliveryPin,deliveryPin);
 assert.equal(original.requestId,'b392061b-0300-46b9-ab89-aad7f611093c');assert.equal(original.retryRevision,undefined);
 assert.deepEqual(retry,{...original,retryRevision:3});
 for(const patch of [{conversationId:'wrong'},{deliveryPin:'{}'},{retryRevision:'true'},{retryRevision:'0'},
  {retryRevision:'1.5'},{retryRevision:'"3"'},{listSurfaceId:randomUUID()}]){
  assert.equal((await run({...request,...patch})).ok,false);
 }
 assert.equal((await run({...source,retryRevision:'1'})).ok,false);
 assert.equal(posts.length,2,'a malformed retry must not become another message');
});

test('progressive text survives 45s, split UTF-8, idle comments, interrupted EOF and stale scope',{timeout:240000},async t=>{
 const {run}=await probe(t),assistantId=randomUUID(),posts=new Map();
 const event=(name,data)=>Buffer.from('event: '+name+'\r\ndata: '+JSON.stringify(data)+'\r\n\r\n');
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const server=createServer(async(req,res)=>{
  if(req.url==='/api/auth/v1/sign-in'){
   res.writeHead(200,{'content-type':'application/json','set-cookie':'lifestream_123=syntheticCookie; Path=/; HttpOnly'}).end(JSON.stringify({session:{csrfToken:'synthetic-csrf'}}));return;
  }
  assert.equal(req.url,'/api/runtime/v1/messages');
  let body='';for await(const chunk of req)body+=chunk;
  const {userInput:mode}=JSON.parse(body),interactionId=randomUUID();
  posts.set(mode,(posts.get(mode)??0)+1);
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  res.write(event('interaction.started',{assistantId,interactionId}));
  const chunk=event('message.delta',{interactionId,text:'Café 🌊'}),split=chunk.indexOf(Buffer.from('🌊'))+2;
  res.write(chunk.subarray(0,split));await sleep(40);res.write(chunk.subarray(split));
  if(mode==='idle'){const timer=setInterval(()=>res.write(': heartbeat\n\n'),75);res.on('close',()=>clearInterval(timer));return;}
  if(mode==='incomplete'){res.end();return;}
  if(mode==='mismatch'){res.end(event('message.delta',{interactionId:randomUUID(),text:'invalid'}));return;}
  if(mode==='stop'){return;}
  if(mode==='active'){
   for(let i=0;i<5;i++){await sleep(9300);res.write(event('message.delta',{interactionId,text:' progress'}));}
  }
  res.end(event('interaction.completed',{interactionId}));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close()});
 await Promise.all(['active','idle','incomplete','mismatch','stop'].map(async mode=>{
  const result=await run({endpoint:'http://127.0.0.1:'+server.address().port,password:'synthetic-password',assistantId,input:mode,timing:'true',idleSeconds:mode==='idle'?'1':'15',...(mode==='stop'?{cancel:'true'}:{})});
  assert.equal(posts.get(mode),1);assert.equal(result.active,false);assert.ok(result.paints[0].ms<3000);
  assert.equal(result.paints[0].bytes,Buffer.byteLength('Café 🌊'));
  if(mode==='active'){assert.equal(result.ok,true);assert.ok(result.endMs>45000);assert.ok(result.paints.length>=5);assert.equal(result.result.text,'Café 🌊'+' progress'.repeat(5));}
  else {assert.equal(result.ok,false);if(mode==='idle'){assert.match(result.message,/stopped making progress/);assert.ok(result.endMs<3500);}}
 }));
});


test('negotiated delivery gates actual native drafts while legacy peers retain progressive rendering',{timeout:90000},async t=>{
 const {run}=await probe(t),assistantId=randomUUID();
 const event=(name,data)=>'event: '+name+'\ndata: '+JSON.stringify(data)+'\n\n';
 const sleep=ms=>new Promise(r=>setTimeout(r,ms));
 const server=createServer(async(req,res)=>{
  if(req.url==='/api/auth/v1/sign-in'){
   res.writeHead(200,{'content-type':'application/json','set-cookie':'lifestream_123=syntheticCookie; Path=/; HttpOnly'}).end(JSON.stringify({session:{csrfToken:'synthetic-csrf'}}));return;
  }
  assert.equal(req.url,'/api/runtime/v1/messages');
  let body='';for await(const chunk of req)body+=chunk;
  const {userInput:mode}=JSON.parse(body),interactionId=randomUUID();
  const textDeliveryVersion=mode==='legacy'?undefined:mode==='unknown'?2:mode==='malformed'?true:1;
  const released=mode==='legacy'?{}:{delivery:'incrementalText'};
  const ordinary='First visible words. ',withheld='Committed card fallback.',hidden='Tool-derived final words.';
  const card=[{surfaceUpdate:{surfaceId:'list',components:[{id:'root',component:{Text:{text:{literalString:'List card'}}}}]}},{beginRendering:{surfaceId:'list',root:'root'}}];
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  res.write(event('interaction.started',{assistantId,interactionId,textDeliveryVersion}));
  res.write(event('input.manifest',{}));
  if(['legacy','marked','mixed','unknown','malformed','stale'].includes(mode))res.write(event('message.delta',{interactionId,text:ordinary,...released}));
  if(['card','mixed','stale'].includes(mode)){
   await sleep(150);
   res.write(event('message.delta',{interactionId,text:withheld,listPresentation:{intro:'List saved.',fallbackText:withheld},delivery:'incrementalText'}));
   res.write(event('message.surface',{interactionId,messages:card}));
  }
  if(['card','mixed'].includes(mode)){
   await sleep(150);
   res.write(event('message.delta',{interactionId,text:hidden,delivery:'incrementalText'}));
  }
  if(mode==='unmarked'){
   res.write(event('message.delta',{interactionId,text:withheld}));
   await sleep(150);res.write(event('message.delta',{interactionId,text:hidden,delivery:'incrementalText'}));
  }
  if(mode==='read-only'){
   res.write(event('capability.read-only',{name:'fixture'}));
   res.write(event('message.delta',{interactionId,text:hidden,delivery:'incrementalText'}));
  }
  await sleep(450);
  if(mode==='stale'){res.end(event('interaction.error',{interactionId,code:'runtime_input_stale'}));return;}
  res.end(event('interaction.completed',{interactionId}));
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>{server.closeAllConnections();server.close();});
 const base={endpoint:'http://127.0.0.1:'+server.address().port,password:'synthetic-password',assistantId,timing:'true'};
 for(const mode of ['legacy','marked','mixed','card','unmarked','read-only','unknown','malformed','stale']){
  const result=await run({...base,input:mode});
  const progressive=['legacy','marked','mixed','stale'].includes(mode);
  assert.equal(result.active,false,mode);
  assert.equal(result.ok,mode!=='stale',mode);
  if(progressive){
   assert.equal(result.paints.length,1,mode);
   assert.equal(result.paints[0].bytes,Buffer.byteLength('First visible words. '),mode);
   assert.ok(result.endMs-result.paints[0].ms>250,'first native paint precedes terminal: '+mode);
  }else assert.deepEqual(result.paints,[],mode);
  assert.ok(result.paints.every(p=>p.surface===0&&p.presentation===0),'no card or descriptor in progress: '+mode);
  if(mode==='mixed'||mode==='card'){
   assert.ok(result.result.surface);
   assert.equal(result.result.listPresentation.intro,'List saved.');
   assert.equal(result.result.text,(mode==='mixed'?'First visible words. ':'')+'Committed card fallback.Tool-derived final words.');
  }
  if(mode==='read-only')assert.equal(result.result.text,'Tool-derived final words.');
 }
});
