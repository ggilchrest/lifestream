import {createAssistant} from '../../control-web/test/create-assistant.mjs';
import {startPersonalDesktop} from './fixtures/personal-desktop.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {retireResearchSession} from './fixtures/saved-research-retirement.mjs';
import {randomUUID,randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {createLifestreamServer} from '../../server/src/index.ts';
import {isolatedLocalAuthProfile} from '../../server/test/fixtures/local-auth-profile.ts';

const topicId='a'.repeat(64),date=Date.UTC(2026,0,2),url='https://example.invalid/w/index.php?oldid=123';
const source={title:'Fixture source revision 123',url,locator:'Section 2',publisher:'Fixture publisher',body:'RAW_FIXTURE_BODY_MUST_NOT_RENDER',retrievedAt:date,checkedAt:date};
const claim=(status,statement)=>({status,statement,checkedAt:date,asOf:date,sources:[source,{...source,title:'Unsafe',url:'javascript:alert(1)'}]});
const record={topic:{topicId,title:'Synthetic civic timeline',edition:'Fixture edition',jurisdiction:'Fixture jurisdiction'},revision:1,claims:[claim('current','Current synthetic fact'),claim('historical','Earlier synthetic fact'),claim('conflict','Disputed synthetic fact')],checks:[{status:'partial',from:date,through:date+86400000,checkedThrough:null,completedAt:date,reason:'Missing interval'}],hasMore:false,status:'current',historicalAt:null,coverage:{status:'partial',checkedThrough:null,from:date,through:date+86400000,reason:'Unverified later interval'},gaps:['Fixture missing interval gap']};
const sse=(event,data)=>`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
test('ordinary authenticated Daily saved research is lazy, scoped, refreshed and retired; citations follow released units',{skip:!process.env.PLAYWRIGHT_MODULE,timeout:90000},async t=>{
 const mask=process.umask(0o077);t.after(()=>process.umask(mask));
 const {root,config}=await isolatedLocalAuthProfile(t,'ls-daily-research-'),installerToken=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex');
 const app=createLifestreamServer({config,localAuth:{stateDirectory:join(root,'auth'),installerToken},historyRetention:{mode:'localUserConsent',retention:'untilDeletion',journalInitialization:'initializeEmpty'},historyStateRoot:root,audiencePrivacy:{sourceIds:[]},sessionEnvironmentId:randomUUID()});await app.start();t.after(()=>app.shutdown());
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({...(process.env.PLAYWRIGHT_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE}:{channel:'chrome'}),headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(12000);const base=`http://127.0.0.1:${app.address().port}`;
 await page.route('**/*',route=>route.request().url().startsWith(base+'/')?route.continue():route.abort());
 await page.goto(base+'/control/');await page.waitForFunction(()=>!!window.lifestreamUI);
 await page.locator('#auth-username').fill('synthetic-research-owner');await page.locator('#auth-password').fill(password);await page.locator('#auth-installer-token').fill(installerToken);await page.locator('#auth-setup').click();await page.waitForFunction(()=>!!window.lifestreamAuth.session);
 await startPersonalDesktop(page);
 await page.locator('[data-destination=profile]').click();await createAssistant(page);
 assert.equal(await page.locator('#editor-status').textContent(),'active');
 await page.locator('[data-destination=relationship]').click();await page.locator('#relationship-create').click();await page.waitForFunction(()=>document.querySelector('#relationship-results').textContent.includes('revision 1'));
 // Create and select a synthetic chat through the actual authenticated canonical HTTP owner before Daily mounts.
 await page.evaluate(async()=>{
  const auth=window.lifestreamAuth,{unifiedDesktopConsumerPins:pins}=await import('/daily/owners/unified-desktop-contracts.js'),{contextRef}=await auth.request('/api/auth/v1/user-context'),{assistants}=await auth.request('/api/admin/v1/assistants'),assistantId=assistants[0].assistantId,producerPin=pins['conversation-history'];
  const post=async(path,body)=>{const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-lifestream-csrf':auth.session.csrfToken,'x-lifestream-user-context':contextRef},body:JSON.stringify(body)});if(!r.ok)throw Error('Synthetic canonical setup '+r.status+' '+await r.text());return r.json();};
  const created=await post('/api/runtime/v1/conversations',{producerPin,request:{schemaVersion:'1.0.0',operation:'create',operationId:crypto.randomUUID(),idempotencyKey:crypto.randomUUID(),payload:{assistantId,title:'Synthetic browser chat'}}});
  const current=await auth.request('/api/runtime/v1/session-context');await post('/api/runtime/v1/conversations/select',{producerPin,assistantId,conversationId:created.result.conversationId,expectedSessionRevision:current.revision});
  const get=async path=>{const r=await fetch(path,{headers:{'x-lifestream-user-context':contextRef}});if(!r.ok)throw Error('Synthetic canonical setup '+r.status);return r.json();};const audience=await get('/api/runtime/v1/audience/personal-session'),session=await get('/api/runtime/v1/session-context');if(audience.personalSessionState!=='unlocked')await post('/api/runtime/v1/audience/personal-session',{operation:'unlock',operationId:crypto.randomUUID(),declarationId:crypto.randomUUID(),expectedAudienceRevision:audience.revision,expectedPersonalSessionEpoch:audience.personalSessionEpoch,expectedSessionRevision:session.revision,endpointId:session.endpoint.endpointId,expectedEndpointRevision:session.endpoint.configurationRevision});
 });
 // Normal authenticated setup; only research response and text SSE transport are fixtures.

 let requests=[],denied=false,mismatch=false,hold=null,seen=null,finishHeld=null;
 await page.route('**/api/runtime/v1/assistants/*/research**',async route=>{const u=new URL(route.request().url());requests.push(u);assert.ok(u.searchParams.get('relationshipId'));assert.ok(route.request().headers()['x-lifestream-user-context']);const finish=finishHeld;if(hold){seen();await hold;}const historicalAt=u.searchParams.has('historicalAt')?Date.parse(u.searchParams.get('historicalAt')+'T00:00:00Z'):null,selection=historicalAt===null||mismatch?{status:'current',historicalAt:null}:{status:'historical',historicalAt},topic=selection.status==='current'?record:{...record,...selection,claims:[claim('historical','Archived synthetic fact')],coverage:{status:'complete',checkedThrough:date+86400000,from:date,through:date+86400000,reason:'Attested fixture interval'},gaps:['No later interval checked']};await route.fulfill({status:denied?403:200,json:denied?{code:'research_scope_unavailable'}:{schemaVersion:'1.0.0',selection,topics:[topic]}}).catch(error=>{if(!finish)throw error;}).finally(()=>finish?.());});
 await page.goto(base+'/daily/');await page.waitForFunction(()=>!!window.lifestreamAuth.session);
 await page.waitForFunction(()=>window.lifestreamUserContext?.readScopeState()?.phase==='ready');
 // Control page retirement can intentionally lock the session during handoff; explicitly unlock from Daily.
 if(await page.evaluate(()=>document.documentElement.dataset.audienceProtected==='true')){
  await page.locator('#open-settings').click();
  // Match the joined fixture's original-owner handoff: context ready is not
  // audience currentness. Wait until Unlock is actionable or already restored.
  await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='false'||document.querySelector('[data-audience-unlock]')?.disabled===false,null,{timeout:30000});
  if(await page.evaluate(()=>document.documentElement.dataset.audienceProtected==='true')){
   if(await page.locator('#settings-session-privacy').isVisible())await page.locator('#settings-session-privacy').click();else await page.locator('#open-session-privacy').click();
   await page.locator('[data-audience-unlock]').click();await page.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='false');
  }
  if(await page.getByRole('button',{name:'Close privacy controls'}).isVisible())await page.getByRole('button',{name:'Close privacy controls'}).click();
  if(await page.locator('#native-settings-dialog').evaluate(e=>e.open))await page.locator('[data-close-settings]').click();
 }
 await page.waitForFunction(()=>window.lifestreamUserContext?.readScopeState()?.phase==='ready'&&document.documentElement.dataset.audienceProtected==='false'&&!!window.lifestreamShell?.history.readSelection(),null,{timeout:30000}).catch(async error=>{t.diagnostic(JSON.stringify(await page.evaluate(async()=>({phase:window.lifestreamUserContext?.readScopeState()?.phase,protected:document.documentElement.dataset.audienceProtected,history:window.lifestreamShell?.history.snapshot().status,room:document.getElementById('room-status')?.textContent,audience:await window.lifestreamAuth.request('/api/runtime/v1/audience/personal-session').then(a=>({allowed:a.privateAllowed,state:a.personalSessionState})).catch(()=>null)}))));throw error;});await page.locator('#open-settings').click();
 assert.equal(requests.length,0);await page.getByRole('tab',{name:'Library',exact:true}).click();
 await page.getByRole('button',{name:'Saved research',exact:true}).click().catch(async error=>{t.diagnostic(JSON.stringify(await page.evaluate(async()=>({dialogs:[...document.querySelectorAll('dialog[open]')].map(e=>e.id),button:[...document.querySelectorAll('button')].find(e=>e.textContent==='Saved research')?.outerHTML,assistant:document.getElementById('assistant-name').textContent,scope:window.lifestreamUserContext.readScopeState(),startup:await window.lifestreamAuth.request('/api/runtime/v1/daily-startup').then(d=>({assistant:!!d.assistant,relationships:d.relationships.map(r=>({status:r.status,userId:r.userId})),selection:d.selection,allowed:d.privateAllowed})),status:document.getElementById('room-status').textContent}))));throw error;});await page.getByRole('button',{name:record.topic.title}).waitFor();assert.equal(requests.length,1);assert.equal(requests[0].searchParams.has('historicalAt'),false);
 await page.getByRole('searchbox',{name:'Search saved research'}).fill('timeline');await page.locator('#dialog-content').getByRole('button',{name:'Search',exact:true}).click();await page.getByRole('button',{name:record.topic.title}).waitFor();assert.equal(requests.at(-1).searchParams.get('q'),'timeline');
 await page.getByRole('button',{name:record.topic.title}).click();await page.getByRole('heading',{name:'Coverage and gaps'}).waitFor();const panel=page.locator('#dialog-content');assert.ok(requests.at(-1).pathname.endsWith('/'+topicId));for(const term of ['Fixture jurisdiction','2026-01-02','Historical facts','Conflicting evidence','Missing interval','Partial interval coverage','Fixture missing interval gap','Unverified later interval'])assert.ok((await panel.textContent()).includes(term),term);assert.equal(await panel.getByRole('link',{name:source.title}).first().getAttribute('href'),url);assert.equal(await panel.getByRole('link',{name:'Unsafe'}).count(),0);assert.ok(!(await panel.textContent()).includes(source.body));
 // Explicit historical date selection stays local until Search and is carried through detail/back.
 const dateInput=page.getByLabel('Historical date (UTC; leave blank for current)'),search=panel.getByRole('button',{name:'Search',exact:true}),beforeDate=requests.length;
 await dateInput.fill('2026-01-02');assert.equal(requests.length,beforeDate);assert.equal(await panel.getByText('Current synthetic fact',{exact:true}).count(),0);await search.click();await page.getByRole('button',{name:record.topic.title}).waitFor();assert.equal(requests.at(-1).searchParams.get('historicalAt'),'2026-01-02');
 await page.getByRole('button',{name:record.topic.title}).click();await page.getByText('Archived synthetic fact',{exact:true}).waitFor();assert.equal(requests.at(-1).searchParams.get('historicalAt'),'2026-01-02');for(const term of ['Historical selection: 2026-01-02T00:00:00.000Z','Complete coverage for this interval only','Attested fixture interval','No later interval checked','2026-01-03T00:00:00.000Z'])assert.ok((await panel.textContent()).includes(term),term);assert.equal(await panel.getByText('Current synthetic fact',{exact:true}).count(),0);
 await panel.getByRole('button',{name:'Back to topics'}).click();await page.getByRole('button',{name:record.topic.title}).waitFor();assert.equal(requests.at(-1).searchParams.get('historicalAt'),'2026-01-02');
 mismatch=true;await search.click();await page.getByText('Saved research is unavailable.',{exact:false}).waitFor();assert.equal(await panel.getByRole('link').count(),0);mismatch=false;
 await dateInput.fill('');await search.click();await page.getByRole('button',{name:record.topic.title}).waitFor();assert.equal(requests.at(-1).searchParams.has('historicalAt'),false);
 record.claims=[claim('current','Corrected synthetic fact')];await page.locator('#dialog-content').getByRole('button',{name:'Search',exact:true}).click();await page.getByRole('button',{name:record.topic.title}).click();await page.getByText('Corrected synthetic fact',{exact:true}).waitFor();assert.equal(await page.getByText('Earlier synthetic fact',{exact:true}).count(),0);
 denied=true;await page.locator('#dialog-content').getByRole('button',{name:'Search',exact:true}).click();await page.getByText('Saved research is unavailable.',{exact:false}).waitFor();assert.equal(await panel.locator('a').count(),0);denied=false;
 // Test a current typed answer with a pre-delta and a post-terminal citation ignored.
 await page.getByRole('button',{name:'Close settings'}).click();await page.waitForFunction(()=>!!window.lifestreamShell.history.readSelection());let messagePosts=0;await page.route('**/api/runtime/v1/messages',async route=>{messagePosts++;const request=route.request().postDataJSON(),sessionId=await page.evaluate(()=>window.lifestreamAuth.session.sessionId),interactionId=randomUUID(),citation={interactionId,clauseId:'clause',sourceId:'source',sourceRevision:'revision',locator:'section',title:'Current release source',url};await route.fulfill({contentType:'text/event-stream',body:sse('interaction.started',{interactionId,assistantId:request.assistantId,sessionId})+sse('message.citation',{...citation,title:'Before release'})+sse('message.delta',{interactionId,text:'Synthetic checked reply.'})+sse('message.citation',citation)+sse('message.citation',{...citation,title:'Repeated unsupported source'})+sse('interaction.completed',{interactionId})+sse('message.citation',{...citation,title:'Late source'})});});
 await page.locator('#room-message').fill('Synthetic question');await page.locator('#room-message-form').evaluate(form=>form.requestSubmit());await page.getByRole('link',{name:'Current release source'}).waitFor().catch(async error=>{t.diagnostic(JSON.stringify({messagePosts,display:await page.evaluate(()=>({status:document.getElementById('room-status').textContent,turns:document.getElementById('room-turns').textContent,selection:!!window.lifestreamShell.history.readSelection()}))}));throw error;});assert.equal(await page.getByRole('link',{name:'Before release'}).count(),0);assert.equal(await page.getByRole('link',{name:'Late source'}).count(),0);assert.equal(await page.getByRole('link',{name:'Repeated unsupported source'}).count(),0);assert.equal(await page.getByRole('link',{name:'Current release source'}).getAttribute('href'),url);
 // A delayed response is discarded on actual sign-out in the same authenticated session.
 await page.locator('#open-settings').click();await page.getByRole('tab',{name:'Library',exact:true}).click();
 await page.getByRole('button',{name:'Saved research',exact:true}).click();await page.getByRole('button',{name:record.topic.title}).waitFor();let release;hold=new Promise(r=>release=r);const captured=new Promise(r=>seen=r);
 const completed=new Promise(resolve=>finishHeld=resolve);
 t.after(release);
 await page.getByRole('button',{name:record.topic.title}).click();await captured;
 const requestCount=requests.length;
 await retireResearchSession(page);
 assert.equal(await panel.textContent(),'','Private research must be absent before the delayed reply');
 release();await completed;
 await page.waitForFunction(()=>document.getElementById('dialog-content').textContent==='');
 assert.equal(requests.length,requestCount,'Signing out must not replay research');
});
