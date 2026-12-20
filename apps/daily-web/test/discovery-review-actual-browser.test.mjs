import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {createLifestreamServer} from '../../server/src/index.ts';
import {isolatedLocalAuthProfile} from '../../server/test/fixtures/local-auth-profile.ts';
import {extensionSettings} from '../../../tests/fixtures/extension-settings.ts';

test('actual selected private review route supplies correction choices and persists ordinary Daily controls',{skip:!process.env.PLAYWRIGHT_MODULE,timeout:90000},async t=>{
 const mask=process.umask(0o077);t.after(()=>process.umask(mask));
 const {root,config}=await isolatedLocalAuthProfile(t,'ls-daily-discovery-review-'),installerToken=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex');
 let reads=0,fixtures=[];
 const app=createLifestreamServer({config,localAuth:{stateDirectory:join(root,'auth'),installerToken},historyRetention:{mode:'localUserConsent',retention:'untilDeletion',journalInitialization:'initializeEmpty'},historyStateRoot:root,audiencePrivacy:{sourceIds:[]},sessionEnvironmentId:randomUUID(),mobileSchemaPlan:'calendar-consent/1',personalLists:true,groundedResearch:{library:true,topics:[],allowedOrigins:[],rights:{policyRef:'synthetic-only',licenseUrl:'https://example.invalid/license',use:'passages',retain:'passages'},read:async()=>{reads++;throw Error('Unexpected research read');}},messageReactionSchemaPlan:'message-reactions-combined/1',discoverySchemaPlan:'assistant-discovery-combined/1',discoveryReviewFixtures:()=>fixtures});await app.start();t.after(()=>app.shutdown());
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({...(process.env.PLAYWRIGHT_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE}:{channel:'chrome'}),headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(12000);const base=`http://127.0.0.1:${app.address().port}`;
 const outside=[];await page.route('**/*',route=>{if(route.request().url().startsWith(base+'/'))return route.continue();outside.push(route.request().url());return route.abort();});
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
 const owner=await page.evaluate(async settings=>{
  const auth=window.lifestreamAuth,{assistants}=await auth.request('/api/admin/v1/assistants'),assistantId=assistants[0].assistantId;
  const {relationships}=await auth.request('/api/admin/v1/assistants/'+assistantId+'/relationships');
  const relationship=relationships[0],root='/api/admin/v1/assistants/'+assistantId+'/relationships/'+relationship.relationshipId;
  const post=async(path,body)=>{const {contextRef}=await auth.request('/api/auth/v1/user-context');const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-lifestream-csrf':auth.session.csrfToken,'x-lifestream-user-context':contextRef},body:JSON.stringify(body)});if(!r.ok)throw Error('Ordinary owner setup '+r.status+' '+await r.text());return r.json();};
  const draft=await post(root+'/understanding/v1',{schemaVersion:'1.0.0',operation:'draft',expectedActiveConfigurationId:null,idempotencyKey:crypto.randomUUID(),settings});
  const configuration=draft.records[0];
  await post(root+'/understanding/v1',{schemaVersion:'1.0.0',operation:'activate',configurationId:configuration.configurationId,expectedRevision:configuration.revision,confirmed:true,idempotencyKey:crypto.randomUUID()});
  const initial=await post(root+'/discovery-review/v1',{operation:'inspect'});
  return {assistantId,relationship,policyRevision:initial.policyRevision,reviewPath:root+'/discovery-review/v1'};
 },{...extensionSettings.understanding,assistantDiscoveryPreference:{openEndedPublic:true,readOnlyMailbox:false,coarseArea:false,contact:false,execution:'disabled'}});
 assert.ok(owner.relationship.deploymentId&&owner.relationship.userId&&owner.policyRevision);
 const now=Date.now(),expiry=now+86400000,correctionRef='fixture:correction';
 const source={sourceRef:'fixture:source',revisionRef:'fixture:source:1',policyRef:'fixture:policy',rightsRef:'fixture:rights',validUntil:expiry};
 const fixture={scope:{assistantId:owner.assistantId,userId:owner.relationship.userId,relationshipId:owner.relationship.relationshipId,deploymentId:owner.relationship.deploymentId,kind:'public',sourceRef:source.sourceRef,policyRevision:owner.policyRevision},retainUntil:expiry,references:[source.sourceRef,source.revisionRef,source.policyRef,source.rightsRef,'fixture:finding','fixture:material','fixture:purpose','fixture:fact',correctionRef],sources:[source],findingIds:['fixture:finding'],correctionRefs:[correctionRef]};
 fixtures=[fixture];
 const finding={canonicalRef:'fixture:finding',materialRevision:'fixture:material',purposeRef:'fixture:purpose',threadRef:null,threadRevision:null,sources:[source],factRefs:['fixture:fact'],interestRefs:[],obligationRefs:[],uncertainty:'qualified',areaRef:null,eventAt:now,actionAt:now,actionDeadline:expiry,earliestUsefulAt:now,lastUsefulAt:expiry,expiresAt:expiry,nextEvaluationAt:now,zone:'UTC',disposition:'pending',reason:'sourceBacked'};
 assert.ok(app.admin.admitDiscoveryReviewFixture(fixture,finding));
 const requests=[];
 page.on('request',request=>{if(request.url()===base+owner.reviewPath)requests.push(request.postDataJSON());});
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
 await page.locator('#open-settings').click();
 assert.equal(requests.length,0);
 await page.getByRole('button',{name:'Discovery review',exact:true}).click();
 assert.equal(requests.length,0);
 const panel=page.locator('#dialog-content'),inspect=panel.getByRole('button',{name:'Inspect current discovery review'});
 await inspect.click();await panel.getByRole('heading',{name:'fixture:finding'}).waitFor();
 assert.deepEqual(requests,[{operation:'inspect'}]);
 assert.deepEqual(await panel.getByLabel('Correction reference',{exact:true}).locator('option').evaluateAll(options=>options.map(o=>o.value)),['',correctionRef]);
 await panel.getByLabel('Handled',{exact:true}).check();
 await panel.getByLabel('Muted',{exact:true}).check();
 await panel.getByLabel('Correction reference',{exact:true}).selectOption(correctionRef);
 await panel.getByRole('button',{name:'Save owner controls'}).click();
 await panel.getByText('Owner controls saved.',{exact:false}).waitFor();
 assert.deepEqual(requests.at(-1),{operation:'control',policyRevision:owner.policyRevision,canonicalRef:finding.canonicalRef,expectedRevision:1,control:{handled:true,muted:true,snoozedUntil:null,correctionRef}});
 await inspect.click();await panel.getByRole('heading',{name:'fixture:finding'}).waitFor();
 assert.equal(await panel.getByLabel('Handled',{exact:true}).isChecked(),true);
 assert.equal(await panel.getByLabel('Muted',{exact:true}).isChecked(),true);
 assert.equal(await panel.getByLabel('Correction reference',{exact:true}).inputValue(),correctionRef);
 const actualControl=await page.evaluate(async ({path,policyRevision,canonicalRef,correctionRef})=>{
  const auth=window.lifestreamAuth,{contextRef}=await auth.request('/api/auth/v1/user-context');
  const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-lifestream-csrf':auth.session.csrfToken,'x-lifestream-user-context':contextRef},body:JSON.stringify({operation:'control',policyRevision,canonicalRef,expectedRevision:2,control:{handled:false,muted:true,snoozedUntil:null,correctionRef}})});
  return {status:r.status,body:await r.json()};
 },{path:owner.reviewPath,policyRevision:owner.policyRevision,canonicalRef:finding.canonicalRef,correctionRef});
 assert.equal(actualControl.status,200);
 assert.equal(actualControl.body.finding.revision,3);
 await panel.getByLabel('Muted',{exact:true}).uncheck();
 await panel.getByRole('button',{name:'Save owner controls'}).click();
 await panel.getByText('Change unavailable or no longer current.',{exact:false}).waitFor();
 assert.equal(await panel.getByRole('heading',{name:'fixture:finding'}).count(),0);
 await inspect.click();await panel.getByRole('heading',{name:'fixture:finding'}).waitFor();
 fixtures=[{...fixture,references:fixture.references.filter(ref=>ref!=='fixture:fact')}];
 await inspect.click();await panel.getByText('No current saved findings available.',{exact:true}).waitFor();
 assert.equal(await panel.getByRole('heading',{name:'fixture:finding'}).count(),0);
 assert.deepEqual(outside,[]);assert.equal(reads,0);
});
