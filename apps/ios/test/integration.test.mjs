import test from 'node:test';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {mkdtemp,rm,readFile,writeFile,copyFile,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {randomBytes,createHash} from 'node:crypto';
import {createLifestreamServer} from '../../server/src/index.ts';
import {loadProfile} from '../../server/src/config/loader.ts';
import {PresentationPackages} from '../../server/src/admin/presentation-packages.ts';
import {nativeTransportProbe} from '../scripts/test-transport.mjs';
import {bundleAppearances} from '../scripts/bundle-appearances.mjs';
import {bundleWeb} from '../scripts/build-web.mjs';

async function fixture(t,{audienceNow}={}){
 const root=await mkdtemp(join(tmpdir(),'ls-ios-fixture-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
 const installerToken=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex');
 const app=createLifestreamServer({config,localAuth:{stateDirectory:join(root,'auth'),installerToken},audiencePrivacy:{sourceIds:[],...(audienceNow?{now:audienceNow}:{})}});await app.start();t.after(()=>app.shutdown());
 // Test-only provider injection: current fixture profile has no concrete STT/TTS ports.
 app.providers.stt={async *transcribe(_context,frames){for await(const _frame of frames){}yield {kind:'data',payload:{type:'committed',text:'Synthetic mobile transport question.'}};yield {kind:'terminal',outcome:'succeeded'};}};
 app.providers.tts={withoutAdmissionRetries(){return this;},voiceControls:async()=>({description:false,reference:false}),async *synthesize(request){for(let i=0;i<3;i++)yield {kind:'data',segmentId:request.segmentId,frame:{frameId:crypto.randomUUID(),sequence:i,sampleOffset:i*4800,sampleCount:4800,format:request.format,dataBase64:Buffer.alloc(9600,8).toString('base64')}};yield {kind:'terminal',outcome:'succeeded'};}};
 const endpoint=`http://127.0.0.1:${app.address().port}`;
 let cookie='',csrf='';
 const request=async(path,body)=>{const r=await fetch(endpoint+path,{method:body===undefined?'GET':'POST',headers:{origin:endpoint,'content-type':'application/json',cookie,'x-lifestream-csrf':csrf},...(body===undefined?{}:{body:JSON.stringify(body)})});if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];const json=await r.json();csrf=json.session?.csrfToken??json.csrfToken??csrf;assert.ok(r.ok,`${path}: ${r.status} ${JSON.stringify(json)}`);return json;};
 const identity=await request('/api/auth/v1/setup',{username:'ios-fixture',password,installerToken});
 const packs=join(root,'packs'),pack=join(packs,'synthetic-model');await mkdir(pack,{recursive:true});
 const motion=Buffer.from(new Float32Array([0,1,2,0,0,0,.1,0,0,0,0,0,-.55,0,0,.55,0,0,0,1.1,0]).buffer);
 const model=Buffer.from(JSON.stringify({asset:{version:'2.0'},scenes:[{nodes:[0]}],nodes:[{name:'Synthetic',mesh:0}],meshes:[{primitives:[{attributes:{POSITION:2},material:0}]}],materials:[{doubleSided:true,pbrMetallicRoughness:{baseColorFactor:[0.2,0.8,0.65,1],metallicFactor:0}}],scene:0,buffers:[{byteLength:motion.length,uri:'motion.bin'}],bufferViews:[{buffer:0,byteOffset:0,byteLength:12},{buffer:0,byteOffset:12,byteLength:36},{buffer:0,byteOffset:48,byteLength:36}],accessors:[{bufferView:0,componentType:5126,count:3,type:'SCALAR',min:[0],max:[2]},{bufferView:1,componentType:5126,count:3,type:'VEC3'},{bufferView:2,componentType:5126,count:3,type:'VEC3',min:[-.55,0,0],max:[.55,1.1,0]}],animations:['idle','wave','smile'].map(name=>({name,samplers:[{input:0,output:1,interpolation:'LINEAR'}],channels:[{sampler:0,target:{node:0,path:'translation'}}]}))}));
 await writeFile(join(pack,'model.gltf'),model);await writeFile(join(pack,'motion.bin'),motion);await writeFile(join(packs,'index.json'),JSON.stringify(['synthetic-model']));
 const manifest={schemaVersion:'1.4.0',animationLibrary:[{clip:'idle',label:'Idle'},{clip:'wave',label:'Wave'},{clip:'smile',label:'Smile'}],id:'synthetic-model',version:'1',label:'Synthetic model',renderer:'three-glb.v1',model:'model.gltf',resources:[{path:'model.gltf',sha256:createHash('sha256').update(model).digest('hex'),bytes:model.length,mime:'model/gltf+json'},{path:'motion.bin',sha256:createHash('sha256').update(motion).digest('hex'),bytes:motion.length,mime:'application/octet-stream'}],framing:{distance:1.2,targetHeight:.5},animations:{idle:'idle'},capabilities:{lipSync:'none',facialAnimation:false},fallback:'neutral'};
 await writeFile(join(pack,'manifest.json'),JSON.stringify(manifest));app.presentationPackages=new PresentationPackages({directory:packs,ownerPrincipalId:identity.session.principalId});
 const assistants=[];
 for(const name of ['Synthetic mobile one','Synthetic mobile two']){
  const a=await request('/api/admin/v1/assistants',{displayName:name});
  const operation={method:'POST',path:`/api/admin/v1/assistants/${a.assistantId}/activate`,body:{profileId:a.profile.profileId,expectedActiveRevision:null},expectedRevision:null};
  const proposal=await request('/api/auth/v1/proposals',{operation});await request(`/api/auth/v1/proposals/${proposal.proposalId}/approve`,{reviewedDigest:proposal.digest,humanConfirmed:true});
  await request(`/api/admin/v1/assistants/${a.assistantId}/relationships`,{});assistants.push(a.assistantId);
 }
 return {root,endpoint,password,assistants,packs,app};
}

test('private phone lists chat-only assignments without exposing drafts or granting administration',{timeout:60000},async t=>{
 const f=await fixture(t),[assistantId,otherId]=f.assistants;
 const directory='/api/runtime/v1/phone/assistants',admin='/api/admin/v1/assistants';
 const signIn=async(username,password)=>{
  const login=await fetch(f.endpoint+'/api/auth/v1/sign-in',{method:'POST',headers:{origin:f.endpoint,'content-type':'application/json'},body:JSON.stringify({username,password})});
  assert.equal(login.status,200);
  const {session}=await login.json(),cookie=login.headers.get('set-cookie').split(';')[0];
  const reference=(await(await fetch(f.endpoint+'/api/auth/v1/user-context',{headers:{origin:f.endpoint,cookie}})).json()).contextRef;
  return async(path,body,ref=reference)=>{
   const response=await fetch(f.endpoint+path,{method:body===undefined?'GET':'POST',headers:{origin:f.endpoint,cookie,
    'x-lifestream-csrf':session.csrfToken,'content-type':'application/json','x-lifestream-user-context':ref
   },body:body===undefined?undefined:JSON.stringify(body)});
   return {status:response.status,body:await response.json()};
  };
 };
 const owner=await signIn('ios-fixture',f.password),username='phone-member',password=randomBytes(32).toString('hex');
 const created=await owner('/api/auth/v1/accounts',{username,password,assistantId});
 assert.equal(created.status,201);
 const member=await signIn(username,password);
 assert.deepEqual((await member(admin)).body.assistants,[]);
 const {body:bound}=await member('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',
  bindingKey:crypto.randomUUID(),endpointClass:'personalCompanion',audienceScope:'authenticatedSession'});
 const personal='/api/runtime/v1/audience/personal-session';
 async function privacy(operation){
  const {body:state}=await member(personal);
  const result=await member(personal,{operation,operationId:crypto.randomUUID(),declarationId:crypto.randomUUID(),
    expectedAudienceRevision:state.revision,expectedPersonalSessionEpoch:state.personalSessionEpoch,
    endpointId:bound.endpoint.endpointId,expectedEndpointRevision:bound.endpoint.configurationRevision,
    expectedSessionRevision:bound.revision});
  assert.equal(result.status,200);assert.equal(result.body.privateAllowed,operation==='unlock');
 }
 await privacy('unlock');
 const first=await member(directory);
 assert.equal(first.status,200);
 assert.deepEqual(first.body.assistants,[{assistantId,displayName:'Synthetic mobile one'}]);
 assert.equal(JSON.stringify(first.body).includes(otherId),false);
 assert.equal((await member(directory+'?assistantId='+otherId)).status,422);
 assert.equal((await member(directory,{})).status,405);
 assert.equal((await member(directory,undefined,'stale')).status>=400,true);
 assert.equal((await member('/api/runtime/v1/daily-context')).status,403);
 assert.deepEqual((await member(admin)).body.assistants,[]);
 assert.equal((await member(admin,{displayName:'Forbidden'})).status,403);
 await privacy('lock');
 assert.equal((await member(directory)).status,403);
 await privacy('unlock');
 assert.equal((await owner('/api/auth/v1/permissions',{principalId:created.body.principalId,assistantId,access:'none'})).status,200);
 const denied=await member(directory);
 assert.ok([401,403].includes(denied.status)||denied.status===200&&denied.body.assistants.length===0);
 assert.equal(JSON.stringify(denied.body).includes(assistantId),false);
});

test('actual Foundation transport signs in, binds mobile scope and completes fixture speech protocol',{timeout:90000},async t=>{
 const f=await fixture(t),result=await nativeTransportProbe({endpoint:f.endpoint,password:f.password,assistantId:f.assistants[0]});
 assert.equal(result.nativeTransport,'pass');assert.ok(result.fixtureAudioChunks>0);assert.ok(result.fixtureSamples>0);assert.equal(result.physicalPlayback,false);t.diagnostic(JSON.stringify(result));
});

test('mobile interface uses real isolated account/audience/appearance APIs; audio controls are simulated',{timeout:90000},async t=>{
 const f=await fixture(t),web=join(f.root,'web');await mkdir(web);
 const until=async(predicate)=>{for(let n=0;n<400;n++){if(predicate())return;await new Promise(r=>setTimeout(r,10));}assert.fail('Expected callback did not arrive');};
 const entry=join(f.root,'entry.js');await writeFile(entry,`import {installApp} from ${JSON.stringify(fileURLToPath(new URL('../web/controller.js',import.meta.url)))};
 let listener,active=false;window.calls=[];window.probeCalls=[];window.copyCalls=0;window.failStart=false;window.emit=e=>listener(e);
 window.app=installApp({diagnosticsStatus:window.diagnosticStatus,setDiagnosticsEnabled:window.diagnosticToggle,logDiagnostic:window.diagnosticLog,shareDiagnostics:window.diagnosticShare,shareAuditDiagnostics:window.auditShare,clearDiagnostics:window.diagnosticClear,restoreConnection:window.restoreNative,forgetSession:window.forgetNative,saveSettings:window.saveNativeSettings,pendingPersonalLock:async()=>({state:'none',unresolvedElsewhere:false,personalAppConfirmed:false}),setBackgroundPolicy:async()=>{},sendText:async input=>{const result=await window.sendNativeText(input);if(result.fixtureError){const error=Error('Synthetic context changed');error.code=result.fixtureError;throw error;}return result;},cancelText:window.cancelNativeText,configure:async(input)=>{await window.configureNative(input);window.calls.push('configure')},request:window.nativeRequest,addListener:async(_,fn)=>{listener=fn},start:async(input)=>{window.calls.push(input);if(window.failStart)throw Error('Synthetic microphone denial');active=true;const state={active,phase:'Listening',route:'Simulated headphones'};listener({type:'state',state});return state},stop:async()=>{await window.cancelNativeText();active=false;window.calls.push('stop');const state={active,phase:'Stopped'};listener({type:'state',state});return state},snapshot:async()=>({active,phase:'Stopped'}),copyAudioDiagnostics:async()=>{window.copyCalls++;return {copied:true}},routePicker:async()=>window.calls.push('routePicker'),startAudioProbe:async({mode})=>{window.probeCalls.push(mode);active=false;listener({type:'state',state:{active,phase:'Conversation stopped for local test'}});listener({type:'audioProbe',active:true,mode,status:mode==='media'?'Local media test: microphone off.':'Local conversation test: echo processing on.',diagnostics:'session=48000Hz · output=Speaker · clip=48000Hz/1ch/PCM16'});},stopAudioProbe:async()=>{window.probeCalls.push('stop');listener({type:'audioProbe',active:false,status:'Local test stopped. Microphone and playback are off.',diagnostics:'session=48000Hz · output=Speaker · clip=48000Hz/1ch/PCM16'});}});`);
 await bundleWeb({entryPoints:[entry],outfile:join(web,'app.js')});await bundleAppearances(web,{directory:f.packs,ids:['synthetic-model']});for(const file of ['index.html','app.css'])await copyFile(new URL('../web/'+file,import.meta.url),join(web,file));
 const server=createServer(async(req,res)=>{try{const path=req.url==='/'?'index.html':req.url.slice(1);if(!['index.html','app.css','app.js','bundled-appearances.json','appearances/synthetic-model/model.gltf','appearances/synthetic-model/motion.bin'].includes(path)){res.writeHead(404).end();return}res.setHeader('Content-Type',path.endsWith('.js')?'text/javascript':path.endsWith('.css')?'text/css':'text/html');res.end(await readFile(join(web,path)));}catch{res.writeHead(500).end();}});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>{server.closeAllConnections();server.close(r);}));
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE||'playwright');const browser=await chromium.launch({channel:'chrome',headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:390,height:844},deviceScaleFactor:1});page.setDefaultTimeout(8000);let cookie='',csrf='',holdContext=false,releaseContext,holdAudience=false,heldAudience=[],savedConnection=null,savedSettings='{}',failRestore=false,holdText=false,releaseText,textCancelled=false,textFailure=false,restoreAuthState=null,contextRef=null;const nativeRequests=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 let diagnosticsEnabled=false,diagnostics=[],shareCalls=0,auditShareMode="empty";
 await page.exposeFunction('diagnosticStatus',()=>({enabled:diagnosticsEnabled,count:diagnostics.length,storageError:false}));
 await page.exposeFunction('diagnosticToggle',({enabled})=>{diagnosticsEnabled=enabled;return {enabled,count:diagnostics.length};});
 await page.exposeFunction('diagnosticLog',event=>{if(diagnosticsEnabled)diagnostics.push(event);});
 await page.exposeFunction('diagnosticShare',()=>{shareCalls++;return {shared:false};});
 await page.exposeFunction('auditShare',()=>{if(auditShareMode==='empty')throw Error('There are no audit events to share yet.');if(auditShareMode==='fail')throw Error('The audit file could not be prepared on this device.');return {shared:auditShareMode==='success'};});
 await page.exposeFunction('diagnosticClear',()=>{diagnostics=[];return {count:0};});
 await page.exposeFunction('restoreNative',async()=>{

  contextRef=null;
  if(!savedConnection)return {hasSession:false,authState:'needsSignIn'};
  const metadata={...savedConnection,settings:savedSettings,hasSavedCredentials:!!cookie};
  if(failRestore)return {...metadata,hasSession:false,authState:'offline'};
  if(restoreAuthState)return {...metadata,hasSession:false,authState:restoreAuthState};
  if(!cookie)return {...metadata,hasSession:false,authState:'needsSignIn'};
  const r=await fetch(f.endpoint+'/api/auth/v1/session',{headers:{origin:f.endpoint,cookie}}),account=await r.json();csrf=account.csrfToken??csrf;
  assert.equal(r.status,200);return {...metadata,hasSession:true,authState:'authenticated',account};
 });
 await page.exposeFunction('configureNative',input=>{savedConnection={endpoint:input.endpoint,username:input.username};contextRef=null;cookie='';csrf='';});
 await page.exposeFunction('forgetNative',()=>{contextRef=null;cookie='';csrf='';});
 await page.exposeFunction('saveNativeSettings',({settings})=>{savedSettings=settings;});
 await page.exposeFunction('holdNextContext',()=>{holdContext=true;});
 let offlineDuringResume=false;
 const nativeRequest=async({path,method,body})=>{
  if(offlineDuringResume&&path==='/api/auth/v1/user-context')throw Error('Offline during resume');
  nativeRequests.push({path,method,body:body?JSON.parse(body):null});

  if(failRestore&&path==='/api/auth/v1/session')throw Error('Synthetic network interruption');
  if(holdContext&&path==='/api/runtime/v1/session-context'){holdContext=false;await new Promise(resolve=>{releaseContext=resolve;});}
  assert.ok(!path.includes('/presentation/')||path.endsWith('/mouth-settings'),'Appearance assets must load locally');
  const r=await fetch(f.endpoint+path,{method,headers:{origin:f.endpoint,'content-type':'application/json',cookie,...(path!=='/api/auth/v1/user-context'&&contextRef?{'x-lifestream-user-context':contextRef}:{}),'x-lifestream-csrf':csrf},...(body?{body}:{})});
  if(r.headers.has('set-cookie'))cookie=r.headers.get('set-cookie').split(';')[0];if(path.includes('/presentation/resources/'))return {status:r.status,body:Buffer.from(await r.arrayBuffer()).toString('base64'),encoding:'base64'};const text=await r.text();try{const value=JSON.parse(text);if(path.endsWith('/user-context'))contextRef=value.contextRef;csrf=value.session?.csrfToken??value.csrfToken??csrf;}catch{}
  if(holdAudience&&path.endsWith('/personal-session')&&method==='GET')await new Promise((resolve,reject)=>heldAudience.push({resolve,reject}));
  return {status:r.status,body:text,encoding:'utf8'};
 };
 await page.exposeFunction('nativeRequest',nativeRequest);

 await page.exposeFunction('cancelNativeText',()=>{textCancelled=true;releaseText?.();});
 await page.exposeFunction('sendNativeText',async input=>{
  textCancelled=false;windowTextCalls.push(input);if(textFailure==='context')return {fixtureError:'runtime_context_changed'};if(textFailure)throw Error('Synthetic backend unavailable');
  if(holdText){holdText=false;await new Promise(resolve=>{releaseText=resolve;});releaseText=null;}
  if(textCancelled)return {trace:input.trace,text:'STALE_CANCELLED_REPLY'};
  const r=await fetch(f.endpoint+'/api/runtime/v1/messages',{method:'POST',headers:{origin:f.endpoint,'content-type':'application/json',cookie,'x-lifestream-csrf':csrf,'x-lifestream-user-context':contextRef},body:JSON.stringify({assistantId:input.assistantId,userInput:input.userInput,requestId:input.trace})});assert.equal(r.status,200);
  let text='';for(const block of (await r.text()).split('\n\n')){const event=block.match(/^event: (.+)$/m)?.[1],data=block.match(/^data: (.+)$/m)?.[1];if(event==='message.delta')text+=JSON.parse(data).text;assert.notEqual(event,'interaction.error');}
  return {trace:input.trace,text};
 });const windowTextCalls=[];
 await page.goto(`http://127.0.0.1:${server.address().port}`);await page.locator('#status').filter({hasText:'Connect to'}).waitFor();
 await page.evaluate(()=>{window.clicked=new Set();document.addEventListener('click',event=>{const button=event.target.closest('button');if(button)window.clicked.add(button.id||button.type);});});
 const settingsPage=async name=>{
  const panel=page.locator('[data-page="'+name+'"]');
  if(await panel.evaluate(el=>el.classList.contains('current-page')))return;
  if(await page.locator('#settings-back').isVisible())await page.locator('#settings-back').click();
  await panel.locator(':scope > summary').click();
 };
 assert.equal(await page.locator('#input-status').count(),1,'input activity indicator exists');assert.equal(await page.locator('#backend-status').count(),1);assert.equal(await page.locator('#output-status').count(),1);assert.equal(await page.locator('#send-text').isDisabled(),true);
 assert.equal(await page.locator('#start').isDisabled(),true);
 assert.equal(await page.locator('#private, #shared').count(),0,'Only me activates without audience buttons');
 const requestsBeforeLocalTests=nativeRequests.length;assert.equal(await page.evaluate(()=>window.copyCalls),0);
 await page.locator('#open-settings').click();await settingsPage('diagnostics');await page.locator('#audio-diagnostics summary').click();await page.locator('#probe-media').click();assert.match(await page.locator('#probe-status').textContent(),/microphone off/);assert.equal(await page.locator('#input-status').textContent(),'Off');assert.equal(await page.locator('#probe-stop').isDisabled(),false);
 await page.locator('#probe-conversation').click();assert.match(await page.locator('#probe-status').textContent(),/echo processing on/);assert.equal(await page.locator('#input-status').textContent(),'Test mic (no capture)');assert.match(await page.locator('#probe-detail').textContent(),/session=48000Hz.*output=Speaker.*PCM16/);
 await page.locator('#probe-stop').click();assert.equal(await page.locator('#probe-stop').isDisabled(),true);assert.equal(await page.locator('#input-status').textContent(),'Off');assert.deepEqual(await page.evaluate(()=>window.probeCalls),['media','conversation','stop']);assert.equal(await page.evaluate(()=>window.calls.filter(x=>typeof x==='object').length),0,'local tests never automatically start a conversation');assert.equal(nativeRequests.length,requestsBeforeLocalTests,'local tests do not call the backend');assert.equal(await page.evaluate(()=>window.copyCalls),0);await page.locator('#copy-audio-diagnostics').click();assert.equal(await page.evaluate(()=>window.copyCalls),1);assert.match(await page.locator('#diagnostics-copy-status').textContent(),/Diagnostics copied/);assert.equal(nativeRequests.length,requestsBeforeLocalTests,'copying native diagnostics does not call the backend');await page.locator('#audio-diagnostics summary').click();
 await page.locator('#routes').click();assert.ok(await page.evaluate(()=>window.calls.includes('routePicker')));await page.locator('#close-settings').click();
 assert.equal(await page.locator('#connection').isVisible(),false);await page.locator('#open-settings').click();assert.equal(await page.locator('#settings-pane').isVisible(),true);assert.equal(await page.locator('#main-pane').isVisible(),false);
 // Finish loading the initial appearance after session and chat setup.
 // No subsequent typing, tab switch or bridge event should be necessary.
 let releaseModel,modelRequested=false;
 const heldModel=new Promise(resolve=>{releaseModel=resolve;});
 await page.route('**/appearances/synthetic-model/model.gltf',async route=>{
  modelRequested=true;await heldModel;await route.continue();
 },{times:1});
 await page.locator('#server').fill(f.endpoint);await page.locator('#username').fill('ios-fixture');await page.locator('#password').fill(f.password);await page.locator('#connection button[type=submit]').click();
 await page.waitForFunction(()=>window.app.state.privateAllowed&&document.querySelector('#settings-pane').hidden&&document.querySelector('#assistant').options.length===3).catch(async e=>{throw Error([await page.locator('#status').textContent(),errors,nativeRequests.map(r=>r.path),e.message].join(' '))});
 try{
  await until(()=>modelRequested);
  await page.locator('#connection button:enabled').waitFor({state:'attached'});
  await page.locator('#text-input').fill('Draft during graphics startup');
  assert.equal(await page.locator('#history-list').isEnabled(),true,'text history remains reachable while loading');
  assert.equal(await page.locator('#stop').isHidden(),true,'a background load must not look like an active recording');
 }finally{releaseModel();}
 await page.locator('#intro').waitFor({state:'hidden'});
 assert.equal(await page.locator('#history-list').isEnabled(),true);
 assert.equal(await page.locator('#refresh').isEnabled(),true);
 assert.equal(await page.locator('#text-input').inputValue(),'Draft during graphics startup');
 await page.locator('#open-settings').click();await page.locator('#session-panel').waitFor();
 assert.equal(await page.locator('#audit-indicator').isHidden(),true);await page.evaluate(()=>window.emit({type:'audit',active:true,contentEnabled:true}));assert.equal(await page.locator('#audit-indicator').isVisible(),true);assert.match(await page.locator('#audit-indicator').textContent(),/foreground speech content and audio may be recorded/);await page.evaluate(()=>window.emit({type:'audit',active:false,contentEnabled:false,stopping:true}));assert.equal(await page.locator('#audit-indicator').isVisible(),true);assert.match(await page.locator('#audit-indicator').textContent(),/may still be stopping/);await page.evaluate(()=>window.emit({type:'audit',active:false,contentEnabled:false,stopping:false}));assert.equal(await page.locator('#audit-indicator').isHidden(),true);
 assert.equal(await page.locator('#password').inputValue(),'');assert.match(await page.locator('#assistant option').nth(1).textContent(),/Synthetic/);assert.equal(await page.evaluate(()=>window.app.state.privateAllowed),true);assert.equal(await page.evaluate(()=>window.calls.filter(x=>typeof x==='object').length),0,'opening establishes the personal session without starting capture');
 const openingAudience=await page.evaluate(()=>window.app.api('/api/runtime/v1/audience/personal-session'));
 assert.equal(openingAudience.personalSessionPolicy,'personalDevice');
 assert.equal(openingAudience.personalSessionState,'unlocked');assert.equal(openingAudience.privateAllowed,true);
 assert.equal(openingAudience.leaseId,null);assert.equal(openingAudience.expiresAt,null);
 const declarations=()=>nativeRequests.filter(x=>x.path==='/api/runtime/v1/audience/personal-session'&&x.body?.operation==='unlock').length;
 assert.equal(declarations(),1);assert.equal(nativeRequests.filter(x=>x.path==='/api/runtime/v1/audience/lease').length,0);
 assert.ok(nativeRequests.some(x=>x.path==='/api/runtime/v1/session-context'&&x.body?.audienceScope==='authenticatedSession'));
 // Reverification is bound to foreground resumes. A slow response must not queue another resume.
 holdAudience=true;await page.evaluate(()=>{document.dispatchEvent(new Event('lifestream-native-resume'));document.dispatchEvent(new Event('lifestream-native-resume'));});
 await until(()=>heldAudience.length>0);assert.equal(heldAudience.length,1);holdAudience=false;
 for(const held of heldAudience.splice(0))held.resolve();await page.waitForFunction(()=>window.app.state.privateAllowed);
 await settingsPage('diagnostics');assert.equal(await page.locator('#verbose-diagnostics').isChecked(),false);await page.locator('#verbose-diagnostics').check();await page.locator('#verbose-diagnostics-status').filter({hasText:'Diagnostics are on'}).waitFor();
 await settingsPage('profile');await page.locator('#assistant').selectOption(f.assistants[0]);await page.locator('#close-settings').click();await page.waitForFunction(()=>window.app.state.privateAllowed&&document.querySelector('#intro').hidden).catch(async e=>{throw Error((await page.locator('#status').textContent())+' '+errors.join(';')+' '+e.message)});
 assert.match(await page.locator('#assistant option').nth(1).textContent(),/Synthetic/);await page.locator('#open-settings').click();
 await settingsPage('profile');await page.locator('#assistant').selectOption(f.assistants[1]);await settingsPage('appearance');await page.locator('#appearance').selectOption('synthetic-model');await page.locator('#apply-appearance').click();await page.locator('#status').filter({hasText:'Appearance applied'}).waitFor();assert.equal(await page.locator('#animation-options input').count(),3);assert.match(await page.locator('#animation-status').textContent(),/3 of 3 animations enabled/);await page.getByLabel('Idle',{exact:true}).uncheck();await page.getByLabel('Wave',{exact:true}).uncheck();await page.getByLabel('Smile',{exact:true}).uncheck();assert.match(await page.locator('#animation-status').textContent(),/0 of 3 animations enabled/);await page.getByLabel('Wave',{exact:true}).check();assert.match(await page.locator('#animation-status').textContent(),/1 of 3 animations enabled/);assert.equal(Object.values(JSON.parse(savedSettings).disabledAnimations).filter(Boolean).length,2);await page.locator('#appearance').selectOption('neutral');await page.locator('#apply-appearance').click();await page.locator('#status').filter({hasText:'Appearance applied'}).waitFor();
 await page.locator('#appearance').selectOption('synthetic-model');await page.locator('#apply-appearance').click();await page.locator('#status').filter({hasText:'Appearance applied'}).waitFor();await page.locator('#refresh').click();await page.waitForFunction(()=>!document.querySelector('#apply-appearance').disabled);assert.equal(await page.getByLabel('Idle',{exact:true}).isChecked(),false);assert.equal(await page.getByLabel('Wave',{exact:true}).isChecked(),true);assert.equal(await page.getByLabel('Smile',{exact:true}).isChecked(),false);
 await page.locator('#close-settings').click();assert.equal(await page.locator('.view-controls').count(),0);assert.equal(await page.locator('#avatar').count(),1);assert.equal(await page.locator('#open-settings').count(),1);
 assert.equal(await page.locator('#history-list').inputValue(),'');assert.equal(await page.locator('#history-list option').first().textContent(),'New chat');assert.equal(nativeRequests.filter(x=>x.body?.request?.operation==='create').length,0,'launch never creates an empty chat');
 await page.locator('#text-input').fill('Synthetic typed question');await page.locator('#send-text').click();await page.locator('#status').filter({hasText:'Text reply received'}).waitFor();assert.match(await page.locator('#transcript').textContent(),/Synthetic typed question/);assert.match(await page.locator('#transcript').textContent(),/Fixture response/);assert.equal(await page.locator('#output-status').textContent(),'Text received');assert.equal(await page.evaluate(()=>window.calls.filter(x=>typeof x==='object').length),0,'text does not start native audio');assert.equal(windowTextCalls.length,1);assert.equal(nativeRequests.filter(x=>x.body?.request?.operation==='create').length,1);assert.equal(nativeRequests.find(x=>x.body?.request?.operation==='create').body.request.payload.title,'New chat');
 const selectedChat=await page.locator('#history-list').inputValue();assert.ok(selectedChat);await page.locator('#history-list').selectOption('');await page.locator('#history-list').selectOption(selectedChat);await page.waitForFunction(()=>document.querySelector('#transcript').textContent.includes('Message unavailable'));
 await page.evaluate(()=>window.emit({type:'audience',active:false,reason:'Synthetic transient disconnect'}));
 assert.equal(await page.evaluate(()=>window.app.state.privateAllowed),true,'a non-authoritative transport event is separate from Lock');
 textFailure='context';const beforeRejected=windowTextCalls.length;await page.locator('#text-input').fill('Retryable synthetic message');await page.locator('#send-text').click();await page.locator('#status').filter({hasText:'Synthetic context changed'}).waitFor();assert.equal(await page.locator('#text-input').inputValue(),'Retryable synthetic message');assert.doesNotMatch(await page.locator('#transcript').textContent(),/Retryable synthetic message/);assert.equal(windowTextCalls.length,beforeRejected+1,'context rejection does not replay automatically');
 textFailure=false;await page.locator('#send-text').click();await page.locator('#status').filter({hasText:'Text reply received'}).waitFor();assert.equal(windowTextCalls.length,beforeRejected+2,'only an explicit Send retries');assert.equal(await page.locator('#text-input').inputValue(),'');
 textFailure=true;await page.locator('#text-input').fill('Failed typed message');await page.locator('#send-text').click();await page.locator('#status').filter({hasText:'Completion of this send is unconfirmed'}).waitFor();assert.equal(await page.locator('#text-input').inputValue(),'','unknown outcome is not offered as a known pre-admission retry');assert.equal(await page.locator('#backend-status').textContent(),'Request failed');assert.equal(await page.locator('#stop').isDisabled(),true);textFailure=false;
 const textRequestsBeforeCancel=windowTextCalls.length;const declarationsBeforeSendCancel=declarations();await page.evaluate(()=>window.holdNextContext());await page.locator('#text-input').fill('Cancel audience preparation');await page.locator('#send-text').click();await until(()=>releaseContext);await page.locator('#stop').click();releaseContext();releaseContext=null;await page.waitForTimeout(80);assert.equal(windowTextCalls.length,textRequestsBeforeCancel,'Stop cancels a Send still preparing audience');assert.equal(declarations(),declarationsBeforeSendCancel,'cancelled Send does not dispatch its audience declaration');
 holdText=true;await page.locator('#text-input').fill('Cancel this typed message');await page.locator('#send-text').click();await page.waitForFunction(()=>document.querySelector('#backend-status').textContent==='Processing text');await page.locator('#stop').click();await page.waitForTimeout(50);assert.doesNotMatch(await page.locator('#transcript').textContent(),/STALE_CANCELLED_REPLY/);assert.equal(await page.locator('#send-text').isDisabled(),true);await page.locator('#open-settings').click();

 await page.locator('#close-settings').click();await page.evaluate(()=>window.failStart=true);await page.locator('#start').click();await page.locator('#status').filter({hasText:'microphone denial'}).waitFor();assert.equal(await page.locator('#start').isDisabled(),false);
 await page.evaluate(()=>window.failStart=false);
 const beforeStarts=await page.evaluate(()=>window.calls.filter(x=>typeof x==='object').length);await page.evaluate(()=>window.holdNextContext());await page.locator('#start').click();await until(()=>releaseContext);await page.locator('#stop').click();releaseContext();releaseContext=null;await page.waitForTimeout(80);assert.equal(await page.evaluate(()=>window.calls.filter(x=>typeof x==='object').length),beforeStarts,'Stop cancels a Start still preparing its session');
 const declarationsBeforeCancel=declarations();await page.evaluate(()=>window.holdNextContext());await page.locator('#start').click();await until(()=>releaseContext);await page.locator('#stop').click();releaseContext();releaseContext=null;await page.waitForTimeout(80);assert.equal(declarations(),declarationsBeforeCancel,'Stop fences a not-yet-dispatched declaration');
 await page.locator('#open-settings').click();await settingsPage('account');await page.locator('#background').check();await page.locator('#close-settings').click();await page.locator('#start').click();await page.locator('#status').filter({hasText:'Listening'}).waitFor();
 assert.equal(await page.locator('#start').isDisabled(),true);
 const declarationsWhileActive=declarations(),readsBefore=nativeRequests.length;
 await page.evaluate(()=>document.dispatchEvent(new Event('lifestream-native-resume')));
 await until(()=>nativeRequests.slice(readsBefore).some(x=>x.path.endsWith('/personal-session')));
 assert.equal(declarations(),declarationsWhileActive,'active resume checks the session without issuing a new unlock');
 await page.evaluate(()=>{document.querySelector('#transcript').replaceChildren();window.emit({type:'state',state:{active:true,phase:'Transcribing',inputStage:'capturing',inputLevel:.03,inputFrames:7,backendStage:'transcribing',outputStage:'idle'}});window.emit({type:'transcript',text:'Synthetic foreground question',trace:'fixture'});window.emit({type:'textDelta',text:'Synthetic reply',trace:'fixture'});});assert.equal(await page.locator('#transcript li').count(),2);assert.equal(await page.locator('#input-status').textContent(),'Speech detected');assert.equal(await page.locator('#backend-status').textContent(),'Transcribing');assert.ok(await page.locator('#input-level').evaluate(node=>node.value)>0);
 await page.evaluate(()=>window.emit({type:'state',state:{active:true,phase:'Speaking',inputStage:'listening',inputLevel:.01,inputFrames:8,backendStage:'idle',outputStage:'playing',playing:true}}));assert.equal(await page.locator('#output-status').textContent(),'Playing speech');
 await page.waitForFunction(()=>document.querySelector('#history-status').textContent==='');
 await until(()=>nativeRequests.slice(readsBefore).some(r=>r.path.endsWith('/assistants')));
 assert.match(await page.locator('#transcript').innerText(),/Synthetic foreground question/,'a lagging history read cannot erase the live speech');
 assert.ok(!nativeRequests.slice(readsBefore).some(r=>r.body?.request?.operation==='read'),'active voice never replaces its visible content from history');
 const output=process.env.IOS_EVIDENCE_DIRECTORY;if(output){await mkdir(output,{recursive:true});await page.screenshot({path:join(output,'ios-mobile-conversation.png'),fullPage:true});}
 const previousCanvas=await page.locator('#avatar').evaluate(node=>{node.dataset.stale='private-frame';return true;});assert.ok(previousCanvas);
 // A previously valid reply released after explicit withdrawal cannot reopen this phone.
 const beforeLock=declarations();holdAudience=true;
 await page.evaluate(()=>document.dispatchEvent(new Event('lifestream-native-resume')));
 await until(()=>heldAudience.length>0);
 await page.locator('#open-settings').click();await settingsPage('account');
 await page.locator('#lock-session').click();
 await page.locator('#status').filter({hasText:'Personal session locked'}).waitFor();
 assert.equal(await page.evaluate(()=>window.app.state.privateAllowed),false);
 assert.equal(await page.locator('#transcript li').count(),0);
 assert.equal(await page.locator('#avatar').getAttribute('data-stale'),'private-frame');
 assert.equal(await page.locator('#avatar').evaluate(node=>node.getContext('2d')?.getImageData(0,0,1,1).data[3]),0,'private pixels are absent on the replacement canvas');
 await page.evaluate(()=>{
  window.afterLock=[];
  window.observer=new MutationObserver(()=>{if(window.app.state.privateAllowed)window.afterLock.push('unexpected disclosure')});
  window.observer.observe(document.querySelector('#privacy'),{childList:true,subtree:true});
 });
 holdAudience=false;for(const held of heldAudience.splice(0))held.resolve();
 await page.evaluate(()=>window.emit({type:'textDelta',trace:'fixture',text:'PRIVATE_AFTER_LOCK'}));
 await page.waitForTimeout(100);
 assert.deepEqual(await page.evaluate(()=>{window.observer.disconnect();return window.afterLock}),[],'no intermediate re-opening after a stale server snapshot');
 assert.equal(await page.evaluate(()=>window.app.state.privateAllowed),false,'retired snapshot cannot undo Lock');
 assert.doesNotMatch(await page.locator('#transcript').textContent(),/PRIVATE_AFTER_LOCK/);
 const locked=await page.evaluate(()=>window.app.api('/api/runtime/v1/audience/personal-session'));
 assert.equal(locked.privateAllowed,false);assert.equal(locked.personalSessionState,'locked');assert.equal(declarations(),beforeLock);
 await page.locator('#close-settings').click();assert.equal(await page.locator('#text-input').isDisabled(),true);
 assert.equal(await page.locator('#send-text').isDisabled(),true);assert.equal(await page.locator('#start').isDisabled(),true);
 await page.locator('#open-settings').click();await settingsPage('account');
 await page.locator('#unlock-session').click();await page.waitForFunction(()=>window.app.state.privateAllowed);
 assert.equal(declarations(),beforeLock+1);await page.locator('#close-settings').click();

 // Unlock must make the retained chat usable again without another app launch.
 const previousSends=windowTextCalls.length;
 await page.locator('#text-input').fill('Unsent after unlock');
 await page.waitForFunction(()=>!document.querySelector('#send-text').disabled);
 assert.equal(await page.locator('#history-list').inputValue(),selectedChat);
 const network=(revision,state,reason)=>page.evaluate(connection=>window.emit({type:'connection',connection}),{schemaVersion:'1.0.0',revision,state,reason});
 await network(2,'disconnected','network_unavailable');
 assert.equal(await page.locator('#send-text').isDisabled(),true);
 await network(1,'connected','verified');assert.equal(await page.locator('#send-text').isDisabled(),true);
 await network(3,'connected','verified');
 await page.waitForFunction(()=>!document.querySelector('#send-text').disabled);
 assert.equal(await page.locator('#text-input').inputValue(),'Unsent after unlock');
 assert.equal(windowTextCalls.length,previousSends,'reconnection does not send the draft');
 // Visibility revocation disposes rendering even if a stale listener emits private text.
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,value:true});document.dispatchEvent(new Event('visibilitychange'));window.emit({type:'textDelta',text:'DO_NOT_SHOW',trace:'late'});});assert.equal(await page.locator('#transcript').textContent(),'');
 assert.equal(await page.locator('#text-input').inputValue(),'');
 await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
 await page.waitForFunction(()=>document.querySelector('#text-input').value==='Unsent after unlock');
 assert.equal(await page.locator('#history-list').inputValue(),selectedChat);
 assert.equal(windowTextCalls.length,previousSends,'focus never resends an unsent message');
 // The real phone delivers both the web visibility event and the native
 // retirement. Their order is not fixed. A native Lock is separate.
 for(const nativeFirst of [true,false]){
  await page.evaluate(first=>{
   const suspend=()=>window.emit({type:'personalSession',active:false,suspension:'background'});
   if(first)suspend();
   Object.defineProperty(document,'hidden',{configurable:true,value:true});
   document.dispatchEvent(new Event('visibilitychange'));
   if(!first)suspend();
  },nativeFirst);
  assert.equal(await page.locator('#text-input').inputValue(),'');
  assert.equal(await page.locator('#transcript').textContent(),'');
  await page.evaluate(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));});
  await page.waitForFunction(()=>window.app.state.privateAllowed&&!!document.querySelector('#history-list').value);
  assert.equal(await page.locator('#text-input').inputValue(),'Unsent after unlock');
  assert.equal(windowTextCalls.length,previousSends);
 }
 const suspendAndReturn=withdraw=>page.evaluate(revoke=>{
  Object.defineProperty(document,'hidden',{configurable:true,value:true});
  document.dispatchEvent(new Event('visibilitychange'));
  window.emit({type:'personalSession',active:false,suspension:'background'});
  if(revoke)window.emit({type:'personalSession',active:false,authoritative:true});
  delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));
 },withdraw);
 // After an offline return there is still no authority to show the draft.
 // A second trip through the app switcher is not a confirmed Lock.
 for(const withdraw of [false,true]){
  offlineDuringResume=true;
  await suspendAndReturn(false);
  await page.locator('#status').filter({hasText:'Offline during resume'}).waitFor();
  assert.equal(await page.locator('#text-input').inputValue(),'');
  assert.equal(await page.locator('#send-text').isDisabled(),true);
  offlineDuringResume=false;
  await suspendAndReturn(withdraw);
  await page.waitForFunction(()=>window.app.state.privateAllowed&&!!document.querySelector('#history-list').value);
  assert.equal(await page.locator('#text-input').inputValue(),withdraw?'':'Unsent after unlock',
   withdraw?'withdrawal discards the draft':'the same private chat can recover the draft');
  assert.equal(windowTextCalls.length,previousSends);
 }
 assert.doesNotMatch(await page.locator('#transcript').textContent(),/DO_NOT_SHOW/);
 for(const width of [320,390,844]){await page.setViewportSize({width,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`no horizontal overflow ${width}`);}
 const callsBeforeReload=await page.evaluate(()=>window.calls),clickedBeforeReload=await page.evaluate(()=>window.clicked.size);const selectedBeforeReload=JSON.parse(savedSettings).assistantId;
 restoreAuthState='needsOneTimeCode';await page.reload();await page.locator('#status').filter({hasText:'previous sign-in used an authenticator code'}).waitFor();assert.equal(await page.locator('#settings-pane').isVisible(),true);assert.equal(await page.locator('#password').inputValue(),'');restoreAuthState=null;
 failRestore=true;await page.reload();await page.locator('#status').filter({hasText:'currently unavailable'}).waitFor();assert.equal(await page.locator('#start').isDisabled(),true);assert.equal(await page.locator('#server').inputValue(),f.endpoint);failRestore=false;await page.locator('#open-settings').click();await settingsPage('account');await page.locator('#retry-connection').click();await page.waitForFunction(()=>!!window.app.state.session&&document.querySelector('#retry-connection').hidden);await page.waitForFunction(()=>document.querySelector('#assistant').options.length===3);
 assert.equal(await page.locator('#assistant').inputValue(),selectedBeforeReload);assert.equal(await page.evaluate(()=>window.app.state.privateAllowed),true);assert.equal(await page.evaluate(()=>window.calls.filter(x=>typeof x==='object').length),0,'session restore activates the personal session without recording');assert.equal(await page.locator('#stop').isDisabled(),true);assert.equal(await page.locator('#background').isChecked(),false);assert.equal(await page.locator('#password').inputValue(),'');assert.equal(Object.values(JSON.parse(savedSettings).disabledAnimations).filter(Boolean).length,2);
 await page.route('**/bundled-appearances.json',route=>route.fulfill({status:503,body:'Synthetic cold-open appearance failure'}));await page.reload();await page.waitForFunction(()=>window.app.state.privateAllowed&&!document.querySelector('#start').disabled);assert.equal(await page.locator('#assistant').inputValue(),selectedBeforeReload);assert.equal(await page.evaluate(()=>window.calls.filter(x=>typeof x==='object').length),0);await page.locator('#animation-status').filter({hasText:'Appearance unavailable'}).waitFor({state:'attached'});await page.unroute('**/bundled-appearances.json');
 // A failed read from a retired launch must not withdraw a newer authenticated session.
 holdAudience=true;await page.evaluate(()=>document.dispatchEvent(new Event('lifestream-native-resume')));
 await until(()=>heldAudience.length>0);holdAudience=false;
 await page.reload();await page.waitForFunction(()=>window.app.state.privateAllowed);
 for(const held of heldAudience.splice(0))held.reject(Error('retired read'));
 await page.waitForTimeout(100);assert.equal(await page.evaluate(()=>window.app.state.privateAllowed),true);

 await page.setViewportSize({width:390,height:844});await page.locator('#open-settings').click();await settingsPage('diagnostics');await page.locator('#share-audit-diagnostics').click();await page.evaluate(()=>window.emit({type:'state',state:{active:true,phase:'Listening'}}));assert.match(await page.locator('#audit-share-status').textContent({timeout:3000}),/No optional capture is available to share/);auditShareMode='fail';await page.locator('#share-audit-diagnostics').click();assert.match(await page.locator('#audit-share-status').textContent(),/could not be prepared/);auditShareMode='cancel';await page.locator('#share-audit-diagnostics').click();assert.match(await page.locator('#audit-share-status').textContent(),/cancelled/);auditShareMode='success';await page.locator('#share-audit-diagnostics').click();assert.match(await page.locator('#audit-share-status').textContent(),/Optional capture shared/);assert.ok(diagnostics.some(x=>x.event==='history_create'));assert.ok(!JSON.stringify(diagnostics).includes('Synthetic typed question'));await page.locator('#share-diagnostics').click();await page.locator('#routine-share-status').filter({hasText:'Sharing cancelled'}).waitFor();assert.equal(shareCalls,1);await page.locator('#clear-diagnostics').click();assert.equal(diagnostics.length,0);await page.locator('#verbose-diagnostics').uncheck();await settingsPage('account');await page.locator('#sign-out').click();await page.locator('#status').filter({hasText:'Signed out'}).waitFor();assert.equal(await page.locator('#start').isDisabled(),true);
 if(output)await page.screenshot({path:join(output,'ios-mobile-sign-in.png'),fullPage:true});
 await page.reload();await page.waitForFunction(()=>document.querySelector('#server').value);assert.equal(await page.locator('#server').inputValue(),f.endpoint);assert.equal(await page.locator('#username').inputValue(),'ios-fixture');assert.equal(await page.locator('#password').inputValue(),'');assert.equal(await page.locator('#start').isDisabled(),true);assert.ok(selectedBeforeReload);
 assert.deepEqual(errors,[]);assert.ok(callsBeforeReload.some(x=>x.background===true));assert.ok(clickedBeforeReload>=12,'main and settings controls were exercised');t.diagnostic('Main/Settings controls plus persisted Assistant/appearance/animation choices, connection disclosure, failed Start, privacy and viewport checks passed. Native audio simulated.');
});

test('native connection restores with saved credentials after expiry and clears secrets on sign-out or origin change',{timeout:180000},async t=>{
 const f=await fixture(t),input={probe:'persistence-probe.swift',endpoint:f.endpoint,password:f.password,storePath:join(f.root,'test-native-store.json')};
 const signed=await nativeTransportProbe({...input,mode:'signin'});assert.equal(signed.status,200);assert.equal(signed.hasSession,true);
 const raw=await readFile(input.storePath,'utf8');assert.equal(JSON.parse(raw).password,f.password,'successful sign-in must retain the password in the native secure store');assert.ok(!raw.includes('csrfToken'));
 const restored=await nativeTransportProbe({...input,mode:'restore'});assert.equal(restored.status,200);assert.equal(restored.username,'ios-fixture');assert.equal(restored.endpoint,f.endpoint);assert.equal(restored.csrfAvailable,true);assert.equal(restored.restored.authState,'authenticated');assert.ok(restored.restored.account.sessionId);assert.equal(restored.restored.account.csrfToken,undefined);assert.equal(restored.restored.account.token,undefined);assert.ok(!JSON.stringify(restored).includes(f.password));
 // Revocation/expiry invalidates the old session but does not disable the account's password.
 f.app.database.connection.prepare('UPDATE local_sessions SET revoked=1').run();const revoked=await nativeTransportProbe({...input,mode:'restore'});assert.equal(revoked.status,200);assert.equal(revoked.hasSession,true);assert.equal(revoked.username,'ios-fixture');assert.notEqual(revoked.restored.account.sessionId,restored.restored.account.sessionId);
 const signedOut=await nativeTransportProbe({...input,mode:'signout'});assert.equal(signedOut.hasSession,false);assert.equal(signedOut.hasSavedCredentials,false);assert.equal(signedOut.username,'ios-fixture');assert.ok(!(await readFile(input.storePath,'utf8')).includes(f.password));
 const coldSignedOut=await nativeTransportProbe({...input,mode:'restore'});assert.equal(coldSignedOut.status,0);assert.equal(coldSignedOut.restored.authState,'needsSignIn');
 await nativeTransportProbe({...input,mode:'signin'});
 const changed=await nativeTransportProbe({...input,mode:'change',endpoint:'http://127.0.0.1:1'});assert.equal(changed.hasSession,false);assert.equal(changed.hasSavedCredentials,false);assert.equal(changed.username,'other');assert.equal(changed.csrfAvailable,false);
 const failed=await nativeTransportProbe({...input,mode:'signin',password:'incorrect-password'});assert.equal(failed.status,401);assert.equal(failed.hasSavedCredentials,false);
 await nativeTransportProbe({...input,mode:'signin'});
 // A rejected saved password is attempted once, then removed rather than retried at every launch.
 const record=JSON.parse(await readFile(input.storePath,'utf8'));record.password='incorrect-password';record.cookies=[];await writeFile(input.storePath,JSON.stringify(record));
 const rejected=await nativeTransportProbe({...input,mode:'restore'});assert.equal(rejected.restored.authState,'needsSignIn');assert.equal(rejected.hasSavedCredentials,false);
 const attempts=()=>f.app.database.connection.prepare('SELECT SUM(attempts) AS count FROM local_auth_attempts').get().count;
 const afterFailure=attempts();await nativeTransportProbe({...input,mode:'restore'});assert.equal(attempts(),afterFailure);
 // Supplying an OTP on a successful sign-in records only its requirement, never the code.
 await nativeTransportProbe({...input,mode:'signin',totp:'987654'});const otpRecord=JSON.parse(await readFile(input.storePath,'utf8'));assert.equal(otpRecord.requiresOneTimeCode,true);assert.ok(!JSON.stringify(otpRecord).includes('987654'));
 f.app.database.connection.prepare('UPDATE local_sessions SET revoked=1').run();const beforeOtp=attempts(),otp=await nativeTransportProbe({...input,mode:'restore'});assert.equal(otp.restored.authState,'needsOneTimeCode');assert.equal(otp.hasSavedCredentials,true);assert.equal(otp.hasSession,false);assert.equal(attempts(),beforeOtp);
});
