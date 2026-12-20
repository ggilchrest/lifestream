import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {createLifestreamServer} from '../../server/src/index.ts';
import {isolatedLocalAuthProfile} from '../../server/test/fixtures/local-auth-profile.ts';

const scenarios=[
 ['ui','ordinary authenticated Daily discovery review is explicit, CAS-bound and retired'],
 ['direct','direct sign-out response after a current auth notice cannot disclose held Daily review'],
 ['direct-stale-notice','direct revocation protects the review before a current auth notice replaces the stale one'],
];
for(const [mode,title] of scenarios)test(title,{skip:!process.env.PLAYWRIGHT_MODULE,timeout:90000},async t=>{
 const mask=process.umask(0o077);t.after(()=>process.umask(mask));
 const {root,config}=await isolatedLocalAuthProfile(t,'ls-daily-discovery-review-'),installerToken=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex');
 let reads=0;
 const app=createLifestreamServer({config,localAuth:{stateDirectory:join(root,'auth'),installerToken},historyRetention:{mode:'localUserConsent',retention:'untilDeletion',journalInitialization:'initializeEmpty'},historyStateRoot:root,audiencePrivacy:{sourceIds:[]},sessionEnvironmentId:randomUUID(),mobileSchemaPlan:'calendar-consent/1',personalLists:true,groundedResearch:{library:true,topics:[],allowedOrigins:[],rights:{policyRef:'synthetic-only',licenseUrl:'https://example.invalid/license',use:'passages',retain:'passages'},read:async()=>{reads++;throw Error('Unexpected research read');}},messageReactionSchemaPlan:'message-reactions-combined/1',discoverySchemaPlan:'assistant-discovery-combined/1'});await app.start();t.after(()=>app.shutdown());
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({...(process.env.PLAYWRIGHT_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE}:{channel:'chrome'}),headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(12000);const base=`http://127.0.0.1:${app.address().port}`;
 const outside=[];await page.route('**/*',route=>{if(route.request().url().startsWith(base+'/'))return route.continue();outside.push(route.request().url());return route.abort();});
 if(mode==='direct-stale-notice')await page.addInitScript(()=>{
  const fetchFromServer=window.fetch.bind(window);
  let hold=null,release=null,held=0;
  window.__continuingAuthNoticeFixture={
   arm(){hold=new Promise(resolve=>release=resolve);},
   release(){release?.();hold=null;},
   count(){return held;},
  };
  window.fetch=async(input,options)=>{
   const response=await fetchFromServer(input,options);
   const pending=hold,url=new URL(response.url,location.href);
   const explicitCheck=new Headers(options?.headers).has('x-fixture-auth-check');
   // Delay only presentation of real background 401s to the auth owner.
   // The authority stream and separately tagged test notices stay live.
   if(pending&&response.status===401&&url.origin===location.origin&&url.pathname.startsWith('/api/')&&!explicitCheck){
    held++;
    await pending;
   }
   return response;
  };
 });
 await page.goto(base+'/control/');await page.waitForFunction(()=>!!window.lifestreamUI);
 await page.locator('#auth-username').fill('synthetic-discovery-owner');await page.locator('#auth-password').fill(password);await page.locator('#auth-installer-token').fill(installerToken);await page.locator('#auth-setup').click();await page.waitForFunction(()=>!!window.lifestreamAuth.session);
 const setup=await page.evaluate(async()=>{const auth=window.lifestreamAuth;const context=await auth.request('/api/runtime/v1/session-context');return auth.request('/api/runtime/v1/session-context',{expectedRevision:context.revision,mode:'text',audienceScope:'authenticatedSession',endpointClass:'desktopCompanion',bindingKey:crypto.randomUUID()},true);});assert.ok(setup.revision>0);
 await page.locator('[data-audience-solo]').click();await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='false');
 await page.locator('[data-destination=profile]').click();await page.locator('#new-assistant').click();await page.waitForFunction(()=>document.querySelector('#result').textContent.includes('Assistant created'));
 if(await page.locator('#activate').isEnabled()){await page.locator('#activate').click();await page.waitForFunction(()=>document.querySelector('#result').textContent.includes('now active'));}
 await page.locator('[data-destination=relationship]').click();await page.locator('#relationship-create').click();await page.waitForFunction(()=>document.querySelector('#relationship-results').textContent.includes('revision 1'));
 // Create and select a synthetic chat through the actual authenticated canonical HTTP owner before Daily mounts.
 await page.evaluate(async()=>{
  const auth=window.lifestreamAuth,{unifiedDesktopConsumerPins:pins}=await import('/daily/owners/unified-desktop-contracts.js'),{contextRef}=await auth.request('/api/auth/v1/user-context'),{assistants}=await auth.request('/api/admin/v1/assistants'),assistantId=assistants[0].assistantId,producerPin=pins['conversation-history'];
  const post=async(path,body)=>{const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-lifestream-csrf':auth.session.csrfToken,'x-lifestream-user-context':contextRef},body:JSON.stringify(body)});if(!r.ok)throw Error('Synthetic canonical setup '+r.status+' '+await r.text());return r.json();};
  const created=await post('/api/runtime/v1/conversations',{producerPin,request:{schemaVersion:'1.0.0',operation:'create',operationId:crypto.randomUUID(),idempotencyKey:crypto.randomUUID(),payload:{assistantId,title:'Synthetic browser chat'}}});
  const current=await auth.request('/api/runtime/v1/session-context');await post('/api/runtime/v1/conversations/select',{producerPin,assistantId,conversationId:created.result.conversationId,expectedSessionRevision:current.revision});
  const get=async path=>{const r=await fetch(path,{headers:{'x-lifestream-user-context':contextRef}});if(!r.ok)throw Error('Synthetic canonical setup '+r.status);return r.json();};const audience=await get('/api/runtime/v1/audience/personal-session'),session=await get('/api/runtime/v1/session-context');if(audience.personalSessionState!=='unlocked')await post('/api/runtime/v1/audience/personal-session',{operation:'unlock',operationId:crypto.randomUUID(),declarationId:crypto.randomUUID(),expectedAudienceRevision:audience.revision,expectedPersonalSessionEpoch:audience.personalSessionEpoch,expectedSessionRevision:session.revision,endpointId:session.endpoint.endpointId,expectedEndpointRevision:session.endpoint.configurationRevision});
 });
 // HTTP response seam only for the exact review route. Ordinary authentication,
 // personal-session, relationship, and navigation above/below are real.
 const now=Date.now(),expiry=now+86400000,policyRevision='fixture:config:2',correctionRef='feedback:'+('a'.repeat(64)),other='feedback:'+('b'.repeat(64));
 let finding={canonicalRef:'fixture:finding',materialRevision:'fixture:material',purposeRef:'fixture:purpose',threadRef:null,threadRevision:null,areaRef:null,sources:[{sourceRef:'fixture:source',revisionRef:'fixture:source:1',policyRef:'fixture:policy',rightsRef:'fixture:rights',validUntil:expiry,body:'SOURCE_BODY_NEVER_RENDER'}],factRefs:['fixture:fact'],interestRefs:[],obligationRefs:[],uncertainty:'qualified',eventAt:now,actionAt:now,actionDeadline:expiry,earliestUsefulAt:now,lastUsefulAt:expiry,expiresAt:expiry,nextEvaluationAt:now,zone:'UTC',disposition:'pending',reason:'sourceBacked',revision:1,control:{handled:false,muted:false,snoozedUntil:null,correctionRef:null},receiptLinks:[]};
 const feedback=[{conversationId:'fixture:conversation',entryId:'fixture:message',entryRevision:1,revision:1,emoji:'🤔',correction:'Owner-authored synthetic correction',emojiRef:null,correctionRef,tentative:true},{conversationId:'fixture:conversation',entryId:'fixture:other',entryRevision:1,revision:1,emoji:null,correction:'Other current but not allowed',emojiRef:null,correctionRef:other,tentative:true}];
 let requests=[],denied=false,allowed=false,hold=null,seen=null,finished=null;
 await page.route('**/api/admin/v1/assistants/*/relationships/*/discovery-review/v1',async route=>{
  const request=route.request(),body=request.postDataJSON();
  assert.equal(request.method(),'POST');assert.ok(request.headers()['x-lifestream-csrf']);assert.ok(request.headers()['x-lifestream-user-context']);assert.equal(new URL(request.url()).search,'');
  requests.push(body);
  if(hold){seen();await hold;}
  if(denied)return route.fulfill({status:403,json:{code:'discovery_review_unavailable'}}).catch(()=>{});
  if(body.operation==='inspect'){await route.fulfill({json:{policyRevision,feedback,findings:[{lane:'public',finding,...(allowed?{allowedCorrectionRefs:[correctionRef]}:{})}],execution:'disabled',authority:false,erasureAvailable:false}}).catch(()=>{});finished?.();return;}
  assert.equal(body.operation,'control');assert.equal(body.policyRevision,policyRevision);assert.equal(body.canonicalRef,finding.canonicalRef);
  if(body.expectedRevision!==finding.revision)return route.fulfill({status:409,json:{code:'discovery_review_conflict'}});
  assert.ok(body.control.correctionRef===null||allowed&&body.control.correctionRef===correctionRef);
  finding={...finding,revision:finding.revision+1,control:body.control};
  await route.fulfill({json:{finding,execution:'disabled',authority:false,allowedCorrectionRefs:[correctionRef]}});
 });
 await page.goto(base+'/daily/');await page.waitForFunction(()=>!!window.lifestreamAuth.session);
 await page.waitForFunction(()=>window.lifestreamUserContext?.readScopeState()?.phase==='ready');
 if(await page.evaluate(()=>document.documentElement.dataset.audienceProtected==='true')){
  await page.locator('#open-settings').click();
  await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='false'||document.querySelector('[data-audience-unlock]')?.disabled===false,null,{timeout:30000});
  if(await page.evaluate(()=>document.documentElement.dataset.audienceProtected==='true')){
   if(await page.locator('#settings-session-privacy').isVisible())await page.locator('#settings-session-privacy').click();else await page.locator('#open-session-privacy').click();
   await page.locator('[data-audience-unlock]').click();await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='false');
  }
  if(await page.getByRole('button',{name:'Close privacy controls'}).isVisible())await page.getByRole('button',{name:'Close privacy controls'}).click();
  if(await page.locator('#native-settings-dialog').evaluate(e=>e.open))await page.locator('[data-close-settings]').click();
 }
 await page.waitForFunction(()=>window.lifestreamUserContext?.readScopeState()?.phase==='ready'&&document.documentElement.dataset.audienceProtected==='false'&&!!window.lifestreamShell?.history.readSelection(),null,{timeout:30000});
 await page.locator('#open-settings').click();assert.equal(requests.length,0);
 await page.getByRole('button',{name:'Discovery review',exact:true}).click();assert.equal(requests.length,0);
 const panel=page.locator('#dialog-content'),inspect=panel.getByRole('button',{name:'Inspect current discovery review'});
 await inspect.click();await panel.getByRole('heading',{name:'fixture:finding'}).waitFor();assert.deepEqual(requests,[{operation:'inspect'}]);
 assert.ok((await panel.textContent()).includes('Discovery execution is disabled'));assert.ok((await panel.textContent()).includes('Erasure is unavailable'));
 assert.ok((await panel.textContent()).includes('Owner-authored synthetic correction'));assert.ok((await panel.textContent()).includes('Action deadline'));assert.ok((await panel.textContent()).includes('Next review'));
 assert.ok(!(await panel.textContent()).includes('SOURCE_BODY_NEVER_RENDER'));assert.equal(await panel.locator('select').count(),0);
 allowed=true;await inspect.click();await panel.getByRole('heading',{name:'fixture:finding'}).waitFor();
 assert.deepEqual(await panel.getByLabel('Correction reference',{exact:true}).locator('option').evaluateAll(options=>options.map(o=>o.value)),['',correctionRef]);
 await panel.getByLabel('Handled',{exact:true}).check();await panel.getByLabel('Muted',{exact:true}).check();
 // A nonzero, nontrailing millisecond digit keeps the input canonical in Chromium.
 const snoozedUntil=Math.floor((now+60000)/1000)*1000+123;
 const snoozeUtc=new Date(snoozedUntil).toISOString().slice(0,-1);
 const snoozeInput=panel.getByLabel('Snoozed until (UTC, blank clears)');
 await snoozeInput.fill(snoozeUtc);
 assert.equal(await snoozeInput.inputValue(),snoozeUtc);
 await panel.getByLabel('Correction reference',{exact:true}).selectOption(correctionRef);
 await panel.getByRole('button',{name:'Save owner controls'}).click();await panel.getByText('Owner controls saved.',{exact:false}).waitFor();
 assert.deepEqual(requests.at(-1),{operation:'control',policyRevision,canonicalRef:finding.canonicalRef,expectedRevision:1,control:{handled:true,muted:true,snoozedUntil,correctionRef}});
 assert.equal(await panel.getByRole('heading',{name:'fixture:finding'}).count(),0);
 await inspect.click();await panel.getByRole('heading',{name:'fixture:finding'}).waitFor();assert.equal(await panel.getByLabel('Handled',{exact:true}).isChecked(),true);
 finding={...finding,revision:finding.revision+1};await panel.getByLabel('Handled',{exact:true}).uncheck();
 const beforeConflict=requests.length;await panel.getByRole('button',{name:'Save owner controls'}).click();await panel.getByText('Change unavailable or no longer current.',{exact:false}).waitFor();
 assert.equal(await panel.getByRole('heading',{name:'fixture:finding'}).count(),0);assert.equal(requests.at(-1).expectedRevision,2);assert.equal(requests.length,beforeConflict+1);
 denied=true;await inspect.click();await panel.getByText('Current discovery review unavailable.').waitFor();assert.equal(await panel.getByText('Owner-authored synthetic correction').count(),0);
 denied=false;await inspect.click();await panel.getByRole('heading',{name:'fixture:finding'}).waitFor();
 let release;hold=new Promise(r=>release=r);const captured=new Promise(r=>seen=r),completed=new Promise(r=>finished=r);await inspect.click();await captured;
 // Capture only observable retirement metadata; never mutate the auth state or the response.
 await page.evaluate(()=>{
  window.__reviewRetirementEvents=[];
  for(const name of ['lifestream-auth','lifestream-user-context','lifestream-audience'])window.addEventListener(name,()=>{
   const events=window.__reviewRetirementEvents;
   if(events.length>=40)return;
   const phase=window.lifestreamUserContext?.readScopeState()?.phase;
   events.push({name,session:!!window.lifestreamAuth.session,phase:['ready','protected','checking','unavailable'].includes(phase)?phase:null,protected:document.documentElement.dataset.audienceProtected==='true'});
  });
 });
 const beforeRetire=requests.length,controlsBefore=requests.filter(r=>r.operation==='control').length,revisionBefore=finding.revision;
 assert.equal(await page.locator('#workspace-dialog').evaluate(dialog=>dialog.open),true);
 let releaseSignout,upstreamSeen,signoutDelivered;const signoutHold=new Promise(r=>releaseSignout=r),upstream=new Promise(r=>upstreamSeen=r),delivered=new Promise(r=>signoutDelivered=r);let signoutCalls=0,direct;
 const events=[];
 let signoutResponseHeld=true,reviewResponseHeld=true,releaseStale=()=>{},releaseBackground=()=>{},stale;
 const authCheck=label=>page.evaluate(async label=>{
  try{
   await window.lifestreamAuth.request('/api/auth/v1/session',undefined,false,{headers:{'x-fixture-auth-check':label}});
   return {ok:true,session:!!window.lifestreamAuth.session};
  }catch(error){
   return {ok:false,code:['authentication_required','authentication_context_changed'].includes(error.code)?error.code:null,
    status:Number.isInteger(error.status)?error.status:null,session:!!window.lifestreamAuth.session};
  }
 },label);
 const assertPrivateRetired=async()=>{
  assert.equal(await page.locator('#workspace-dialog').evaluate(dialog=>dialog.open),false);
  assert.equal((await panel.textContent()).trim(),'');
  assert.equal(await page.getByRole('button',{name:'Discovery review',exact:true}).isVisible(),false);
  assert.equal(await page.getByRole('heading',{name:'fixture:finding'}).count(),0);
  assert.equal(await page.getByText('Owner-authored synthetic correction').count(),0);
  assert.equal(await page.getByRole('button',{name:'Save owner controls'}).count(),0);
  assert.equal(await page.getByLabel('Correction reference',{exact:true}).count(),0);
  assert.equal(await page.getByLabel('Handled',{exact:true}).count(),0);
  assert.equal(await page.getByLabel('Muted',{exact:true}).count(),0);
  assert.equal(requests.length,beforeRetire);
  assert.equal(requests.filter(r=>r.operation==='control').length,controlsBefore);
  assert.equal(finding.revision,revisionBefore);
 };
 if(mode==='direct-stale-notice'){
  await page.evaluate(()=>window.__continuingAuthNoticeFixture.arm());
  releaseBackground=()=>page.evaluate(()=>window.__continuingAuthNoticeFixture.release()).catch(()=>{});
  let staleSeen;
  const staleArrived=new Promise(resolve=>staleSeen=resolve);
  const staleHold=new Promise(resolve=>releaseStale=resolve);
  await page.route('**/api/auth/v1/session',async route=>{
   if(route.request().headers()['x-fixture-auth-check']!=='before-revocation')return route.fallback();
   staleSeen();
   // The auth owner took its credential ticket before revocation. Send the
   // actual GET only after the privacy fence, so its genuine 401 is stale.
   await staleHold;
   const response=await route.fetch();
   events.push({event:'stale-notice-upstream',status:response.status()});
   await route.fulfill({response});
  });
  stale=authCheck('before-revocation');
  await staleArrived;
 }
 // Hold delivery of the genuine sign-out response, not the server's revocation.
 await page.route('**/api/auth/v1/sign-out',async route=>{
  signoutCalls++;
  assert.equal(route.request().method(),'POST');
  const response=await route.fetch();
  events.push({event:'upstream-signout',status:response.status()});
  upstreamSeen(response.status());
  await signoutHold;
  await route.fulfill({response});
  events.push({event:'signout-response-delivered',status:response.status()});
  signoutDelivered();
 });
 const deliverSignout=async()=>{
  signoutResponseHeld=false;
  releaseSignout();
  await delivered;
  if(direct){
   const result=await direct;
   events.push({event:'direct-result',...result});
   assert.deepEqual(result,{ok:false,code:'authentication_context_changed'});
  }else await page.waitForFunction(()=>document.querySelector('#auth-sign-out').disabled===false);
 };
 const verifyCurrentNotice=async()=>{
  const check=await authCheck('after-privacy-fence');
  events.push({event:'current-session-check',...check});
  assert.equal(check.ok,false);
  assert.ok(check.status===401&&check.code==='authentication_required'||
   check.code==='authentication_context_changed'&&!check.session,'The current notice must deny authentication or observe an already retired session');
 };
 const verifySignedOut=async()=>{
  await page.waitForFunction(()=>!window.lifestreamAuth.session&&document.documentElement.dataset.audienceProtected==='true');
  assert.equal(await page.evaluate(()=>!!window.lifestreamAuth.session),false);
  events.push({event:'signed-out-observed',signoutResponseHeld});
 };
 try{
  if(mode==='ui'){
   await page.locator('#close-dialog').click();await page.locator('#open-account').click();await page.getByRole('button',{name:'Sign out',exact:true}).click();
  }else{
   // Leave the private review open: navigation alone must not be its retirement fence.
   direct=page.evaluate(async()=>{
    try{await window.lifestreamAuth.request('/api/auth/v1/sign-out',{},true);return {ok:true};}
    catch(error){return {ok:false,code:error.code};}
   });
  }
  assert.equal(await upstream,200);assert.equal(signoutCalls,1);
  await page.waitForFunction(()=>{
   const phase=window.lifestreamUserContext?.readScopeState()?.phase;
   return document.documentElement.dataset.audienceProtected==='true'&&
    document.getElementById('workspace-dialog')?.open===false&&
    (phase==='protected'||phase==='unavailable');
  });
  events.push({event:'private-review-retired',signoutResponseHeld,reviewResponseHeld,
   session:await page.evaluate(()=>!!window.lifestreamAuth.session),
   backgroundNoticesHeld:await page.evaluate(()=>window.__continuingAuthNoticeFixture?.count()??0)});
  await assertPrivateRetired();

  if(mode==='ui'){
   // This UI owner clears its own session in finally after the logout reply.
   await deliverSignout();
   await verifySignedOut();
   await verifyCurrentNotice();
  }else if(mode==='direct'){
   // A current 401 supplies independent notification while the sign-out reply remains held.
   await verifyCurrentNotice();
   await verifySignedOut();
   await deliverSignout();
  }else{
   // The 401 from the old credential ticket is discarded. It cannot be used
   // as evidence that the local session has already been cleared.
   assert.equal(await page.evaluate(()=>!!window.lifestreamAuth.session),true,'Privacy withdrawal does not require a delivered authentication notice');
   releaseStale();
   const discarded=await stale;
   events.push({event:'stale-notice-discarded',...discarded});
   assert.deepEqual(events.find(event=>event.event==='stale-notice-upstream'),{event:'stale-notice-upstream',status:401});
   assert.equal(discarded.ok,false);
   assert.equal(discarded.code,'authentication_context_changed');
   assert.equal(discarded.session,true,'A 401 from a retired credential ticket cannot clear the local session');
   await assertPrivateRetired();
   await deliverSignout();
   await assertPrivateRetired();
   assert.equal(await page.evaluate(()=>!!window.lifestreamAuth.session),true,'The generic stale logout reply is not a current authentication notice');
   await verifyCurrentNotice();
   await verifySignedOut();
  }

  reviewResponseHeld=false;
  release();await completed;await page.waitForFunction(()=>document.getElementById('dialog-content').textContent==='');
  await assertPrivateRetired();
  assert.equal(signoutCalls,1);
  assert.equal(await page.evaluate(()=>!window.lifestreamAuth.session&&document.documentElement.dataset.audienceProtected==='true'),true);
  assert.deepEqual(outside,[]);assert.equal(reads,0);
  console.log('RETIREMENT_WITNESS',JSON.stringify({mode,events,browserEvents:await page.evaluate(()=>window.__reviewRetirementEvents),heldInspectRetired:true,signoutCalls,requestsBefore:beforeRetire,requestsAfter:requests.length,controlsBefore,controlsAfter:requests.filter(r=>r.operation==='control').length,revisionBefore,revisionAfter:finding.revision,sourceReads:reads,outside:outside.length}));
 }catch(error){
  const browserState=await page.evaluate(()=>{
   const auth=window.lifestreamAuth,context=window.lifestreamUserContext?.readScopeState(),content=document.getElementById('dialog-content')?.textContent??'';
   const authenticationStatus=auth?.authenticationStatus;
   return {
    sessionPresent:!!auth?.session,
    authenticationStatus:['authenticated','unauthenticated','checking','unavailable'].includes(authenticationStatus)?authenticationStatus:null,
    contextBusy:context?.busy===true,
    audienceProtected:document.documentElement.dataset.audienceProtected==='true',
    reviewOpen:document.getElementById('workspace-dialog')?.open===true,
    accountOpen:document.getElementById('native-account-dialog')?.open===true,
    reviewFindingPresent:content.includes('fixture:finding'),
    reviewCorrectionPresent:content.includes('Owner-authored synthetic correction'),
    saveControlPresent:content.includes('Save owner controls'),
    browserEvents:window.__reviewRetirementEvents,
   };
  }).catch(()=>null);
  t.diagnostic('RETIREMENT_FAILURE '+JSON.stringify({
   mode,signoutCalls,reviewResponseHeld,signoutResponseHeld,
   responseOrder:events.map(({event,status,ok,session})=>({event,status,ok,session})),
   requestsBefore:beforeRetire,requestsAfter:requests.length,browserState,
  }));
  throw error;
 }finally{await releaseBackground();releaseStale();releaseSignout();release();if(stale)await stale;if(direct)await direct;}
});
