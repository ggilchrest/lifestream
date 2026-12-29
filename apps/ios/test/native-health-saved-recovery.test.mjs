import {retainedTest} from '../scripts/qualify-current.mjs';
import test from'node:test';import assert from'node:assert/strict';import{spawn,spawnSync}from'node:child_process';import{readFileSync,writeFileSync,mkdtempSync,mkdirSync,copyFileSync,cpSync,readdirSync,existsSync}from'node:fs';import{join}from'node:path';import{tmpdir}from'node:os';import{fileURLToPath}from'node:url';import{createHash,randomUUID}from'node:crypto';import{createInterface}from'node:readline';
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const names=['ConnectionStore','NativeTransport','NativeHealthInventory','NativeHealthPolicy','NativeHealthDelivery','NativeHealthSessionOwner','HealthKitCollector','NativeCalendarAdmission','NativeCalendarPolicy','NativeCalendarAcquisitionOwner','NativeSharedOutboxOwner','NativeHealthRuntime','NativeHealthHost','NativeHealthConnectionOwner','NativeCalendarReadPermission','NativeCalendarSourceOwner','NativeCalendarSelectionSDK','NativeProtectedCalendarStorage','NativeCalendarAppComposition'];
retainedTest('HEALTH_SAVED_RECOVERY_PRODUCER_FREEZE and the isolated frozen producer','saved selections recover only after original-owner retirement and fresh actual authority',{timeout:900000},async t=>{
 if(process.platform!=='darwin'){t.skip('Xcode/Foundation host required');return}const freeze=process.env.HEALTH_SAVED_RECOVERY_PRODUCER_FREEZE;assert.ok(freeze);const legacy=process.env.HEALTH_SAVED_RECOVERY_LEGACY_SHARE;assert.ok(legacy);assert.equal(hash(legacy),'bee36e6ca2521cf354ebca83cdfb6107feb284ac3fcea43ef92156f1c5f6aa28');assert.equal(hash(join(freeze,'MANIFEST-r1.json')),'70d8e69c111b26144244526bf9e43a301243a2fdad6bf6b99e78a2708548a1b8');assert.equal(hash(join(freeze,'native-synthetic-configured-policy-driver-r1.mjs')),'579a5d7ffa892a7713d15f9d820e0b984f2e79ec7fc53fd7e08f5918a8580e06');assert.equal(hash(join(freeze,'RUNTIME-MANIFEST.json')),'6e85b2ca7bb2b8c16e74c28bacc3d3c9e154a72d8c2013d24ec7d5f6fe178179');const manifest=JSON.parse(readFileSync(join(freeze,'MANIFEST-r1.json'))),ios=fileURLToPath(new URL('../',import.meta.url)),work=process.env.HEALTH_SAVED_RECOVERY_EVIDENCE??mkdtempSync(join(tmpdir(),'native-configured-health-'));mkdirSync(work,{recursive:true});t.diagnostic(work);
 function execute(cmd,args,name,opts={}){const r=spawnSync(cmd,args,{encoding:'utf8',timeout:180000,maxBuffer:16*1024*1024,...opts});writeFileSync(join(work,name),r.stdout+r.stderr);assert.equal(r.status,0,(r.stdout+r.stderr).slice(-5000))}
 execute('xcodebuild',['-scheme','AssistantCore','-configuration','Debug','-destination','platform=macOS','-derivedDataPath',join(work,'core'),'CODE_SIGNING_ALLOWED=NO','build'],'core-build.log',{cwd:join(ios,'native')});const products=join(work,'core/Build/Products/Debug'),native=join(ios,'ios/App/CapApp-SPM/Sources/CapApp-SPM'),inputs=names.map(n=>join(native,n+'.swift'));copyFileSync(new URL('./native-health-saved-recovery-probe.swift',import.meta.url),join(work,'main.swift'));cpSync(join(products,'AssistantCore_AssistantCore.bundle'),join(work,'AssistantCore_AssistantCore.bundle'),{recursive:true});const binary=join(work,'probe');execute('swiftc',['-profile-generate','-D','DEBUG','-I',products,join(products,'AssistantCore.o'),...inputs,join(work,'main.swift'),'-o',binary],'compile.log');const disabled=join(work,'disabled-probe');execute('swiftc',['-profile-generate','-D','DEBUG','-D','LIFESTREAM_NATIVE_RECOVERY_DISABLED','-I',products,join(products,'AssistantCore.o'),...inputs,join(work,'main.swift'),'-o',disabled],'disabled-compile.log');writeFileSync(join(work,'compile-inputs.json'),JSON.stringify(Object.fromEntries([...inputs,join(work,'main.swift'),...readdirSync(join(ios,'native/Sources/AssistantCore')).filter(x=>x.endsWith('.swift')).map(x=>join(ios,'native/Sources/AssistantCore',x))].map(p=>[p,hash(p)])),null,2)+'\n');
 const fixtureHost=process.env.HEALTH_SAVED_RECOVERY_FIXTURE_HOST,fixtureNode=process.env.HEALTH_SAVED_RECOVERY_FIXTURE_NODE;assert.ok(fixtureHost&&fixtureNode,'Explicit isolated fixture host and Node path required');const proc=spawn('ssh',['-T','-o','BatchMode=yes',fixtureHost,fixtureNode,'--experimental-transform-types',manifest.driver.path],{stdio:['pipe','pipe','pipe']});let serial=0,buffer=[],waiters=[],errors='';proc.stderr.on('data',d=>errors+=d);createInterface({input:proc.stdout}).on('line',line=>{const v=JSON.parse(line),next=waiters.shift();if(next)next(v);else buffer.push(v)});proc.on('exit',()=>waiters.splice(0).forEach(w=>w({kind:'driverExited'})));
 const ask=async frame=>{const id='configured-parent-'+(++serial);proc.stdin.write(JSON.stringify({...frame,id})+'\n');const r=buffer.length?buffer.shift():await new Promise(resolve=>waiters.push(resolve));assert.equal(r.id,id,errors);assert.notEqual(r.kind,'driverError',r.code);return r};
 try{await exerciseSavedSelections(t,{binary,work,ask,freeze});}finally{proc.stdin.end()}
});

test('matched native Health restores choices only with fresh authority on the current non-listening server',{timeout:900000},async t=>{
 if(process.platform!=='darwin'){t.skip('Xcode/Foundation host required');return}
 const {matchedMobileServer}=await import('./fixtures/matched-mobile-server.mjs');
 const {compileCurrentContext}=await import('./fixtures/matched-context.mjs');
 const {binary,work}=await compileCurrentContext(t,'native-health-saved-recovery');
 const current=await matchedMobileServer(t);
 await exerciseSavedSelections(t,{binary,work,ask:current.ask,current});
});

async function exerciseSavedSelections(t,options){
 const {binary,work,ask,current,freeze}=options;
 let opened,selected;

 const outer={schemaId:'https://lifestream.dev/contracts/mobile-context-control-settlement/1.0.0',schemaVersion:'1.0.0',digest:'7819f41352b0c298c29a26c9e3939f9967b7bddf029ee008e4d6562fe3c8ebf4'},consentPin={schemaId:'https://lifestream.dev/contracts/mobile-context-health-source-consent/1.0.0',schemaVersion:'1.0.0',digest:'0d81d750b4ef9d7c7f13f27f19e6caf9d35a9cf29fa9189b325d4df4932ae72a'};let preparation=[];
 async function request(path,body){const i=opened.syntheticIdentity,r=await ask({command:'request',method:'POST',path,headers:[['origin',opened.transportOrigin],['cookie',i.cookie],['x-lifestream-csrf',i.csrf],['x-lifestream-user-context',i.contextRef]],bodyBase64:Buffer.from(JSON.stringify(body)).toString('base64')});assert.equal(r.status,200);preparation.push({path,requestBodyBase64:Buffer.from(JSON.stringify(body)).toString('base64'),status:r.status,responseBodyBase64:r.bodyBase64});return JSON.parse(Buffer.from(r.bodyBase64,'base64'))}
 async function apply(kind,e,configuration){const i=opened.syntheticIdentity,payload={schemaVersion:'1.0.0',operationId:randomUUID(),target:{principalId:i.principalId,endpointId:i.endpointId,collector:'healthKit',enrollmentId:e?.enrollmentId??null,sourceNamespace:e?.sourceNamespace??null,expectedRevision:e?.revision??0},action:kind==='bindSource'?{kind,binding:{createNew:true}}:kind==='configure'?{kind,state:'active',configuration}:{kind}};assert.equal((await request('/api/runtime/v1/mobile-context',{producerPin:outer,operation:'control',payload})).result.kind,'observed');const terminal=await request('/api/runtime/v1/mobile-context',{producerPin:outer,operation:'reconcile',payload});assert.equal(terminal.result.kind,'terminal');return terminal.result.control.result.receipt.result.enrollment}
 const consent=async(operation,payload)=>(await request('/api/runtime/v1/mobile-context-policy',{producerPin:consentPin,operation,payload})).result;
 async function prepareConsent(category,withhold=false){for(const purpose of['collection','transmission']){const descriptor=await consent('describe',{enrollmentId:selected.enrollmentId,category});assert.equal(descriptor.kind,'descriptor');const scope={kind:'sourceConsent',principalId:descriptor.principalId,collector:descriptor.collector,sourceNamespace:descriptor.sourceNamespace,category:descriptor.category,installationId:descriptor.installationId,environmentId:descriptor.environmentId,destinationId:descriptor.destinationId,purpose,recipient:null},status=await consent('inspect',scope);if(status.consentState==='valid')continue;const original={operationId:randomUUID(),expectedRevision:status.revision,scope,command:'requestSourceConsent',validity:{kind:'untilRevoked'},reviewDeadlineAt:new Date(Date.now()+300000).toISOString()},reserved=await consent('requestApproval',original);assert.equal(reserved.kind,'reserved');if(withhold){assert.equal((await consent('inspect',scope)).consentState,'absent');continue}const approval={operationId:randomUUID(),expectedRevision:status.revision,scope,command:'approveSourceConsent',request:original,confirmationDigest:reserved.confirmationDigest,humanConfirmed:true};assert.equal((await consent('approve',approval)).kind,'observed');assert.equal((await consent('reconcile',approval)).kind,'terminal')}}
 async function revokeConsent(category){const descriptor=await consent('describe',{enrollmentId:selected.enrollmentId,category}),scope={kind:'sourceConsent',principalId:descriptor.principalId,collector:descriptor.collector,sourceNamespace:descriptor.sourceNamespace,category:descriptor.category,installationId:descriptor.installationId,environmentId:descriptor.environmentId,destinationId:descriptor.destinationId,purpose:'transmission',recipient:null},status=await consent('inspect',scope),original={operationId:randomUUID(),expectedRevision:status.revision,scope,command:'revokeSourceConsent'};assert.equal((await consent('revoke',original)).kind,'observed');assert.equal((await consent('reconcile',original)).kind,'terminal')}
 const cases=[],frames=[],authReplyDigests=[],authTransitionChecks=[];let producerResponses=0,knownAccount;
 const policyPin={schemaId:'https://lifestream.dev/contracts/mobile-context-policy-owner/1.0.0',schemaVersion:'1.0.0',digest:'66003667e18c4d5cc7d5a7026204c9a257a4d077e43b5f1838648e3bd0f84f5f'};
 async function rawAs(identity,path,body){return ask({command:'request',method:body===undefined?'GET':'POST',path,headers:[['origin',opened.transportOrigin],...(identity?[['cookie',identity.cookie],['x-lifestream-csrf',identity.csrf],...(identity.contextRef?[['x-lifestream-user-context',identity.contextRef]]:[])]:[])],bodyBase64:body===undefined?'':Buffer.from(JSON.stringify(body)).toString('base64')})}
 async function signKnown(){
  const signed=await rawAs(null,'/api/auth/v1/sign-in',{username:knownAccount.username,password:knownAccount.password,totp:''});assert.equal(signed.status,200);const session=JSON.parse(Buffer.from(signed.bodyBase64,'base64')).session;
  const identity={principalId:session.principalId,sessionId:session.sessionId,csrf:session.csrfToken,cookie:signed.headers.find(([k])=>k.toLowerCase()==='set-cookie')[1].split(';')[0]};
  let auth=await rawAs(identity,'/api/auth/v1/user-context');assert.equal(auth.status,200);identity.contextRef=JSON.parse(Buffer.from(auth.bodyBase64,'base64')).contextRef;
  const initial=await rawAs(identity,'/api/runtime/v1/session-context');assert.equal(initial.status,200);const revision=JSON.parse(Buffer.from(initial.bodyBase64,'base64')).revision;
  const bound=await rawAs(identity,'/api/runtime/v1/session-context',{expectedRevision:revision,mode:'text',audienceScope:'authenticatedSession',endpointClass:'personalCompanion',bindingKey:knownAccount.bindingKey});assert.equal(bound.status,200);identity.endpointId=JSON.parse(Buffer.from(bound.bodyBase64,'base64')).endpoint.endpointId;
  auth=await rawAs(identity,'/api/auth/v1/user-context');assert.equal(auth.status,200);identity.contextRef=JSON.parse(Buffer.from(auth.bodyBase64,'base64')).contextRef;return identity;
 }

 async function stage(name){
  await ask({command:'close'});opened=await ask({command:'open',case:'policyReadyWithoutConsent'});preparation=[];knownAccount=null;const administrator=opened.syntheticIdentity;
  if(name==='auth-session'){
   knownAccount={username:'synthetic-session-'+randomUUID(),password:randomUUID()+randomUUID(),bindingKey:randomUUID()};
   const created=await rawAs(administrator,'/api/auth/v1/accounts',{username:knownAccount.username,password:knownAccount.password});assert.equal(created.status,201);
   opened={...opened,syntheticIdentity:await signKnown()};
  }
  selected=await apply('enroll');selected=await apply('bindSource',selected);selected=await apply('configure',selected,{categories:['SleepSegment'],uses:[],assistantIds:[],collectionPaused:false,usePaused:true});
  if(name==='auth-session'){
   const refreshed=await rawAs(administrator,'/api/auth/v1/user-context');assert.equal(refreshed.status,200);administrator.contextRef=JSON.parse(Buffer.from(refreshed.bodyBase64,'base64')).contextRef;
   const payload={operationId:randomUUID(),command:'setRawRetention',expectedRevision:0,mappingRevision:1,scope:{kind:'rawRetention',principalId:opened.syntheticIdentity.principalId,collector:'healthKit',sourceNamespace:selected.sourceNamespace,category:'SleepSegment'},choice:{mode:'indefinite'}};
   const preview=await rawAs(opened.syntheticIdentity,'/api/runtime/v1/mobile-context-policy',{producerPin:policyPin,operation:'preview',payload});assert.equal(preview.status,200);const ready=JSON.parse(Buffer.from(preview.bodyBase64,'base64')).result;assert.equal(ready.kind,'ready',JSON.stringify(ready));
   const applied=await rawAs(opened.syntheticIdentity,'/api/runtime/v1/mobile-context-policy',{producerPin:policyPin,operation:'apply',payload,previewDigest:ready.digest});assert.equal(applied.status,200);assert.equal(JSON.parse(Buffer.from(applied.bodyBase64,'base64')).result.kind,'observed');
   const settled=await rawAs(opened.syntheticIdentity,'/api/runtime/v1/mobile-context-policy',{producerPin:policyPin,operation:'reconcile',payload});assert.equal(settled.status,200);assert.equal(JSON.parse(Buffer.from(settled.bodyBase64,'base64')).result.kind,'terminal');
  }
  if(current&&name!=='auth-session')await current.retention(selected);
  await prepareConsent('SleepSegment');
  const dir=join(work,name);mkdirSync(dir,{recursive:true});const state=join(dir,'state.json');
  async function childRun(childStage){
   const child=spawn(binary,[childStage],{env:{...process.env,CONSENT_DRIVER_OPEN:Buffer.from(JSON.stringify(opened)).toString('base64'),HEALTH_SELECTED_SOURCE:Buffer.from(JSON.stringify(selected)).toString('base64'),CONSENT_SYNTHETIC_STATE:state,LLVM_PROFILE_FILE:join(dir,childStage+'-%p.profraw')},stdio:['pipe','pipe','pipe']});let stderr='',chain=Promise.resolve();child.stderr.on('data',d=>stderr+=d);
   createInterface({input:child.stdout}).on('line',line=>{chain=chain.then(async()=>{
    const f=JSON.parse(line);let r;
    if(f.command==='authSwitchSame'){const identity=await signKnown();assert.equal(identity.principalId,opened.syntheticIdentity.principalId);assert.notEqual(identity.sessionId,opened.syntheticIdentity.sessionId);assert.equal(identity.endpointId,opened.syntheticIdentity.endpointId);authTransitionChecks.push({stage:name,childStage,principalId:identity.principalId,endpointId:identity.endpointId,sameOriginalPrincipal:true,differentSession:true,sameEndpoint:true,actualOriginalSignInAndBindingAPIs:true,noCredentialsOrRawAuthBodiesRetained:true});r={kind:'authSwitched',identity};}
    else if(f.command==='authSwitch'){
     // New synthetic credential exists only in this parent frame. It is never
     // printed or retained; actual original account/sign-in handlers own Auth.
     const username='synthetic-recovery-'+randomUUID(),password=randomUUID()+randomUUID();
     const account=await ask({command:'request',method:'POST',path:'/api/auth/v1/accounts',headers:[['origin',opened.transportOrigin],['cookie',opened.syntheticIdentity.cookie],['x-lifestream-csrf',opened.syntheticIdentity.csrf],['x-lifestream-user-context',opened.syntheticIdentity.contextRef]],bodyBase64:Buffer.from(JSON.stringify({username,password})).toString('base64')});assert.equal(account.status,201);
     const signed=await ask({command:'request',method:'POST',path:'/api/auth/v1/sign-in',headers:[['origin',opened.transportOrigin]],bodyBase64:Buffer.from(JSON.stringify({username,password,totp:''})).toString('base64')});assert.equal(signed.status,200);
     const session=JSON.parse(Buffer.from(signed.bodyBase64,'base64')).session,cookie=signed.headers.find(([k])=>k.toLowerCase()==='set-cookie')[1].split(';')[0];
     r={kind:'authSwitched',identity:{principalId:session.principalId,sessionId:session.sessionId,csrf:session.csrfToken,cookie}};
    }else r=await ask(f);
    if(f.command==='request'){
     producerResponses++;if(f.path==='/api/auth/v1/user-context')authReplyDigests.push({stage:name,childStage,status:r.status??null,responseSHA256:r.bodyBase64?createHash('sha256').update(Buffer.from(r.bodyBase64,'base64')).digest('hex'):null});const b=JSON.parse(Buffer.from(f.bodyBase64,'base64').toString()||'{}');
     if(b.producerPin)frames.push({stage:name,childStage,path:f.path,requestBodyBase64:f.bodyBase64,responseBodyBase64:r.bodyBase64??null,status:r.status??null,kind:r.kind});
     // Auth is authentic but ephemeral. Retain counts/paths only, never cookies,
     // tokens, context references or raw Auth/account reply bodies.
    }
    child.stdin.write(JSON.stringify({...r,id:f.id})+'\n');
   }).catch(e=>{stderr+='\n'+e.stack;child.kill()})});
   const timeout=setTimeout(()=>child.kill(),65000),code=await new Promise(resolve=>child.once('exit',resolve));clearTimeout(timeout);await chain;
   for(const v of[opened.syntheticIdentity.cookie,opened.syntheticIdentity.csrf,opened.syntheticIdentity.contextRef])if(v)stderr=stderr.split(v).join('[redacted synthetic credential]');
   writeFileSync(join(dir,childStage+'-run.log'),stderr);assert.equal(code,0,stderr);assert.match(stderr,new RegExp('PASS saved recovery '+childStage));
   const receipt=JSON.parse(readFileSync(join(dir,childStage+'-native-receipt.json')));assert.equal(receipt.lowestRelayProducerPinFrames,frames.filter(x=>x.stage===name&&x.childStage===childStage).length);cases.push({stage:name,childStage,programSHA256:hash(binary),stateSHA256:existsSync(state)?hash(state):null,nativeReceiptSHA256:hash(join(dir,childStage+'-native-receipt.json')),actualLowestRelayProducerPinFrames:receipt.lowestRelayProducerPinFrames});t.diagnostic(name+'/'+childStage+' passed');
  }
  if(name==='managed-second')await childRun('managed-first');
  if(name.startsWith('cold')){await childRun((name==='cold-disabled'||name==='cold-disabled-stop-enable')?'seed-disabled':'seed');if(name==='cold-policy-denied')await revokeConsent('SleepSegment')}
  await childRun(name);
  writeFileSync(join(dir,'fixture-preparation.json'),JSON.stringify({syntheticOnly:true,notNativeQualification:true,steps:preparation},null,2)+'\n');
 }
 try{
  for(const name of((current?process.env.IOS_MATCHED_RECOVERY_CASES:process.env.HEALTH_SAVED_RECOVERY_CASES)??'managed-second,absent,seed,seed-disabled,stop,cold,cold-disabled,cold-disabled-stop-enable,cold-protected,cold-policy-denied,cold-stop-never,cold-stop-late,cold-stop-write-before,cold-stop-write-after,cold-stop-known-write,cold-stop-pref-known-write,cold-stop-foreign,cold-stop-origin,cold-stop-human,cold-stop-independent-fence,cold-stop-restore-never,cold-stop-restore-late,cold-stop-manual,same-process,held-query,never-query,held-permission,cancel-auth-late,cancel-auth-no-late,legacy-unrelated,close-reentry,auth-refresh,auth-session,auth-human,auth-return,auth-unavailable,save-stop-read,save-stop-write,protect-reentry,stop-commit-read,write-before,write-after').split(','))await stage(name);
  if(current){
   assert.ok(producerResponses>0);
   t.diagnostic(JSON.stringify({profile:'matched-current',completed:cases.length,actualProducerResponses:producerResponses,authTransitions:authTransitionChecks.length,physicalDevice:false}));
  }else{
   writeFileSync(join(work,'ACTUAL-HEALTH-SAVED-RECOVERY-QUALIFICATION-r1.json'),JSON.stringify({schemaVersion:1,syntheticOnly:true,cases,frames,authReplyDigests,authTransitionChecks,actualProducerResponses:producerResponses,producerFreezeSHA256:hash(join(freeze,'MANIFEST-r1.json')),fixturePreparationNotNativeCases:true,typedAuthUsesProductionTransportNotificationAndStrictSourceParser:true,noAuthHeadersOrRawAuthBodiesRetained:true,noActualSDKOSDataDeviceOrHumanAcceptance:true},null,2)+'\n');
  }
 }finally{await ask({command:'close'});}
}


retainedTest('HEALTH_SAVED_RECOVERY_EVIDENCE and prior components','genuine prior codecs refuse version5 before writing while current disabled codec reads it',{timeout:600000},()=>{
 const work=process.env.HEALTH_SAVED_RECOVERY_EVIDENCE,prior=process.env.HEALTH_SAVED_RECOVERY_PRIOR_COMPONENT,earlier=process.env.HEALTH_SAVED_RECOVERY_EARLIER_COMPONENT;assert.ok(work&&prior&&earlier,'Supply immutable original observation and configured-settings candidates');
 const ios=fileURLToPath(new URL('../',import.meta.url)),reader=join(work,'codec-readers');mkdirSync(reader,{recursive:true});const states=[];
 for(const name of readdirSync(work)){const dir=join(work,name);if(!existsSync(join(dir,'state.json')))continue;for(const n of readdirSync(dir))if(n.endsWith('.json')&&n!=='fixture-preparation.json'){const path=join(dir,n),v=JSON.parse(readFileSync(path));if(v.version===5)states.push(path)}}assert.ok(states.length>=10,'Actual version5 encoded snapshots required');
 const main=join(reader,'main.swift');writeFileSync(main,`import Foundation
import AssistantCore
final class Disk:HealthSnapshotStorage{let data:Data;var writes=0;init(_ data:Data){self.data=data};func read()throws->Data?{data};func replace(_ value:Data)throws{writes+=1;throw CocoaError(.fileWriteUnknown)}}
let old=CommandLine.arguments[1]=="prior";var count=0
for path in CommandLine.arguments.dropFirst(2){let data=try Data(contentsOf:URL(fileURLWithPath:path)),raw=try JSONSerialization.jsonObject(with:data) as! [String:Any],disk=Disk(data),box=HealthOutbox(storage:disk),human=UUID(uuidString:raw["lastHuman"] as! String)!
if old{do{try box.setHuman(human);fatalError("old reader accepted v5")}catch let e as HealthOutboxError{guard e == .corrupt else{throw e}}}
else{try box.setHuman(human)}
guard disk.writes==0,disk.data==data else{fatalError("reader changed original")};count+=1}
print("PASS codec \\(old ? "prior refusal":"current read") \\(count) version5 snapshots, zero writes")
`);
 function execute(cmd,args,name,opts={}){const result=spawnSync(cmd,args,{encoding:'utf8',timeout:180000,maxBuffer:16*1024*1024,...opts});writeFileSync(join(reader,name+'.log'),result.stdout+result.stderr);assert.equal(result.status,0,(result.stdout+result.stderr).slice(-3000))}
 const cohorts=[['genuine45ef',join(prior,'source-candidate-r2'),'45efbd6070cec21396ecd1a384f529b6c619ea3130064326ce1acec2f0b1b890','allReviewed342SHA256'],['genuinef98b',join(earlier,'source-candidate-r1'),'f98b09e61e3a89e3b27814a231468f953411508060e34f3044095034e933b56f','allReviewed339SHA256']];const results=[];
 for(const[name,candidate,pin,key]of cohorts){assert.equal(hash(join(candidate,'CANDIDATE-MANIFEST.json')),pin);const manifest=JSON.parse(readFileSync(join(candidate,'CANDIDATE-MANIFEST.json')));for(const[p,h]of Object.entries(manifest[key]))assert.equal(hash(join(candidate,'source',p)),h);const root=join(reader,name+'-native');mkdirSync(root,{recursive:true});copyFileSync(join(candidate,'source/apps/ios/native/Package.swift'),join(root,'Package.swift'));cpSync(join(candidate,'source/apps/ios/native/Sources'),join(root,'Sources'),{recursive:true});mkdirSync(join(root,'Tests/AssistantCoreTests'),{recursive:true});writeFileSync(join(root,'Tests/AssistantCoreTests/Empty.swift'),'import XCTest\n');const derived=join(reader,name+'-build');execute('xcodebuild',['-scheme','AssistantCore','-configuration','Debug','-destination','platform=macOS','-derivedDataPath',derived,'CODE_SIGNING_ALLOWED=NO','build'],name+'-build',{cwd:root});const products=join(derived,'Build/Products/Debug');cpSync(join(products,'AssistantCore_AssistantCore.bundle'),join(reader,'AssistantCore_AssistantCore.bundle'),{recursive:true});const binary=join(reader,name+'-reader');execute('swiftc',['-profile-generate','-I',products,join(products,'AssistantCore.o'),main,'-o',binary],name+'-compile');execute(binary,['prior',...states],name+'-refusal');results.push({name,manifestSHA256:pin,actualV5Snapshots:states.length,writes:0,result:'refusedCorruptBeforeWrite'})}
 const products=join(work,'core/Build/Products/Debug');cpSync(join(products,'AssistantCore_AssistantCore.bundle'),join(reader,'AssistantCore_AssistantCore.bundle'),{recursive:true});const binary=join(reader,'current-disabled-reader');execute('swiftc',['-profile-generate','-D','LIFESTREAM_NATIVE_RECOVERY_DISABLED','-I',products,join(products,'AssistantCore.o'),main,'-o',binary],'current-disabled-compile');execute(binary,['current',...states],'current-disabled-read');results.push({name:'current-disabled-codec-only',actualV5Snapshots:states.length,writes:0,result:'readAcceptedWithoutWrite'});
 writeFileSync(join(reader,'CODEC-V5-COMPATIBILITY-r1.json'),JSON.stringify({schemaVersion:1,statesSHA256:Object.fromEntries(states.map(p=>[p,hash(p)])),readers:results,standaloneCodecOnlyNoSDKOrInstalledRecoveryOrDeviceClaim:true},null,2)+'\n');
});
