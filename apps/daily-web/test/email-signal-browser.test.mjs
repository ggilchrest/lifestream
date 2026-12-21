import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {join} from 'node:path';
import {createLifestreamServer} from '../../server/src/index.ts';
import {isolatedLocalAuthProfile} from '../../server/test/fixtures/local-auth-profile.ts';

test('Daily private email claims, feedback and original retirement preserve the draft',
 {skip:!process.env.PLAYWRIGHT_MODULE,timeout:90000},async t=>{
 const mask=process.umask(0o077);t.after(()=>process.umask(mask));
 const {root,config}=await isolatedLocalAuthProfile(t,'ls-daily-email-'),installerToken=randomBytes(32).toString('hex'),password=randomBytes(32).toString('hex');
 const app=createLifestreamServer({config,localAuth:{stateDirectory:join(root,'auth'),installerToken},historyRetention:{mode:'localUserConsent',retention:'untilDeletion',journalInitialization:'initializeEmpty'},historyStateRoot:root,audiencePrivacy:{sourceIds:[]},sessionEnvironmentId:randomUUID(),mobileSchemaPlan:'calendar-consent/1'});
 await app.start();t.after(()=>app.shutdown());
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE),browser=await chromium.launch({...(process.env.PLAYWRIGHT_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_EXECUTABLE}:{channel:'chrome'}),headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:1440,height:1000}});page.setDefaultTimeout(12000);const base=`http://127.0.0.1:${app.address().port}`;
 const outside=[];await page.route('**/*',route=>{if(route.request().url().startsWith(base+'/'))return route.continue();outside.push(route.request().url());return route.abort();});
 await page.goto(base+'/control/');await page.waitForFunction(()=>!!window.lifestreamUI);
 await page.locator('#auth-username').fill('synthetic-email-owner');await page.locator('#auth-password').fill(password);await page.locator('#auth-installer-token').fill(installerToken);await page.locator('#auth-setup').click();await page.waitForFunction(()=>!!window.lifestreamAuth.session);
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
 const signal={id:'s1',accountId:'a1',accountLabel:'HostGator · Personal',sender:'Northfield Workshop <dispatch@example.test>',
  subject:'Delivery window',why:'Confirm by 4 PM to keep tomorrow’s delivery slot.',receivedAt:'2026-12-20T14:36:00Z',
  deadline:'2026-12-20T22:00:00Z',classification:'urgent',feedback:null,alert:true};
 const posted=[];
 let resolveOriginal, holdOriginal=false, originalStarted;
 const began=new Promise(resolve=>{originalStarted=resolve;});
 const release=new Promise(resolve=>{resolveOriginal=resolve;});
 await page.route(base+'/api/runtime/v1/email/**',async route=>{
  const req=route.request(),headers=await req.allHeaders();
  assert.ok(headers.cookie);assert.ok(headers['x-lifestream-user-context']);
  const operation=req.url().split('/').at(-1);
  let json;
  if(operation==='signals')json={signals:[signal]};
  else {
   assert.ok(headers['x-lifestream-csrf']);
   const body=req.postDataJSON();
   assert.deepEqual({accountId:body.accountId,signalId:body.signalId},{accountId:'a1',signalId:'s1'});
   posted.push(operation);
   if(operation==='acknowledge'){json={alert:signal.alert};signal.alert=false;}
   if(operation==='feedback'){signal.feedback=body.value;json={feedback:body.value};}
   if(operation==='original'){
    if(holdOriginal){originalStarted();await release;}
    json={...signal,text:'Please confirm by 4 PM. <img src="https://example.invalid/tracker"> https://example.invalid/'};
   }
  }
  assert.ok(json,operation);
  await route.fulfill({json,headers:{'cache-control':'no-store'}}).catch(error=>{if(!holdOriginal)throw error;});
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
 const email=page.locator('.email-signal-surface'),dialog=page.getByRole('dialog',{name:'Original email'});
 await email.getByRole('heading',{name:'Delivery window'}).waitFor();
 await email.getByRole('alert').getByText('Urgent email signal available in this private session.').waitFor();
 assert.deepEqual(posted,['acknowledge']);
 await page.locator('#room-message').fill('Unsent synthetic draft');
 await email.getByRole('button',{name:'Important',exact:true}).click();
 await email.locator('[aria-pressed=true]').filter({hasText:/^Important$/}).waitFor();
 await email.getByRole('button',{name:'Not important',exact:true}).click();
 await email.locator('[aria-pressed=true]').filter({hasText:/^Not important$/}).waitFor();
 await email.getByRole('button',{name:'Show original'}).click();
 await dialog.getByText(/Please confirm by 4 PM/).waitFor();
 assert.equal(await dialog.locator('img,a').count(),0);
 const evidence=process.env.LIFESTREAM_UI_EVIDENCE_DIR;
 if(evidence){
  await page.screenshot({path:join(evidence,'email-original-desktop-light.png')});
  await page.emulateMedia({colorScheme:'dark'});
  await page.screenshot({path:join(evidence,'email-original-desktop-dark.png')});
 }

 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
 assert.equal(await page.locator('#room-message').inputValue(),'Unsent synthetic draft');
 assert.equal(await email.getByRole('button',{name:'Show original'}).evaluate(el=>el===document.activeElement),true);
 const checkPrimary=()=>email.getByRole('button',{name:'Show original'}).evaluate(el=>{
  const style=getComputedStyle(el);
  const primary=getComputedStyle(document.documentElement).getPropertyValue('--primary').trim();
  const swatch=document.createElement('span');
  swatch.style.color=primary;
  el.append(swatch);
  const matches=style.backgroundColor===getComputedStyle(swatch).color;
  swatch.remove();
  return matches && style.backgroundColor!==style.color;
 });
 assert.equal(await checkPrimary(),true);
 if(evidence){
  await page.screenshot({path:join(evidence,'email-signal-desktop-dark.png')});
  await page.emulateMedia({colorScheme:'light'});
  assert.equal(await checkPrimary(),true);
  await page.screenshot({path:join(evidence,'email-signal-desktop-light.png')});
 }
 const important=await email.getByRole('button',{name:'Important',exact:true}).boundingBox();
 const notImportant=await email.getByRole('button',{name:'Not important',exact:true}).boundingBox();
 assert.ok(Math.abs(important.y-notImportant.y)<2);
 await page.setViewportSize({width:390,height:844});
 await email.getByRole('heading',{name:'Delivery window'}).scrollIntoViewIfNeeded();
 if(evidence)await page.screenshot({path:join(evidence,'email-signal-mobile.png')});
 holdOriginal=true;
 await email.getByRole('button',{name:'Show original'}).click();
 await began;
 await page.evaluate(()=>window.dispatchEvent(new Event('pagehide')));
 await dialog.waitFor({state:'hidden'});
 resolveOriginal();
 assert.equal(await dialog.locator('.email-original-text').count(),0);
 assert.equal(await email.getByRole('heading',{name:'Delivery window'}).count(),0);
 assert.deepEqual(posted,['acknowledge','feedback','feedback','original','original']);
 assert.deepEqual(outside,[]);
});

test('shared browser and phone signal view pages a multi-account backlog and defers alerts during originals',
 {skip:!process.env.PLAYWRIGHT_MODULE,timeout:45000},async t=>{
 const {readFile}=await import('node:fs/promises');
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
 const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.setContent('<main><section id="signals"></section><textarea aria-label="Draft">Unsent draft</textarea></main>');
 const source=await readFile(new URL('../owners/email-signal.js',import.meta.url),'utf8');
 await page.evaluate(async url=>{
  const {mountEmailSignals}=await import(url);
  const base=Date.UTC(2026,11,20,12);
  const signal=(accountId,id,receivedAt,subject,extra={})=>({id,accountId,accountLabel:accountId,sender:'Synthetic sender',
    subject,receivedAt:new Date(receivedAt).toISOString(),classification:'briefing',feedback:null,why:'Synthetic reason',...extra});
  const fixtures=Array.from({length:2000},(_,i)=>signal(i<1000?'Account A':'Account B',String(i),base-(2000-i)*60000,'Backlog '+i));
  fixtures.push(signal('Account B','same',base,'Second tie'),signal('Account A','same',base,'First tie'));
  let scope='private session', finishOriginal;
  const requests=[];
  const view=mountEmailSignals({root:document.querySelector('#signals'),scope:()=>scope,interval:60000,request:async(operation,body)=>{
   requests.push([operation,body]);
   if(operation==='signals')return {signals:fixtures.map(item=>({...item}))};
   const selected=fixtures.find(item=>item.id===body.signalId&&item.accountId===body.accountId);
   if(operation==='feedback'){selected.feedback=body.value;return {feedback:body.value};}
   if(operation==='original'){await new Promise(resolve=>{finishOriginal=resolve;});return {...selected,text:'Original for '+selected.subject};}
   if(operation==='acknowledge'){selected.alert=false;return {alert:true};}
  }});
  window.backlog={requests,sync:()=>view.sync(),alerts:()=>fixtures.push(signal('Account B','urgent',base-30000,'Fresh urgent',{classification:'urgent',alert:true})),
    expire:()=>{scope=null;return view.sync();},restore:()=>{scope='different assistant';return view.sync();},finish:()=>finishOriginal()};
  await view.sync();
 },'data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const root=page.locator('#signals'), articles=root.locator('article'), titles=()=>articles.locator('h3').allTextContents();
 assert.deepEqual({count:await articles.count(),head:await articles.first().locator('h3').textContent()},{count:2,head:'First tie'});
 assert.deepEqual(await titles(),['First tie','Second tie']);
 await root.getByRole('button',{name:'Show more signals'}).click();
 assert.deepEqual(await titles(),['Backlog 1999','Backlog 1998']);
 await root.getByRole('button',{name:'Important',exact:true}).first().click();
 await root.locator('[aria-pressed=true]').waitFor();
 await root.getByRole('button',{name:'Previous signals'}).click();
 await root.getByRole('button',{name:'Show more signals'}).click();
 assert.equal(await articles.first().getByRole('button',{name:'Important',exact:true}).getAttribute('aria-pressed'),'true');
 await root.getByRole('button',{name:'Show first signals'}).click();
 const original=root.getByRole('button',{name:'Show original'}).last();
 await original.focus();await page.keyboard.press('Enter');
 const dialog=page.getByRole('dialog',{name:'Original email'});
 await dialog.getByRole('button',{name:'Back to conversation'}).waitFor();
 const dialogScroll=await page.evaluate(()=>window.scrollY);
 await page.evaluate(async()=>{window.backlog.alerts();await window.backlog.sync();});
 assert.equal(await page.evaluate(()=>window.scrollY),dialogScroll);
 assert.equal(await page.evaluate(()=>window.backlog.requests.filter(([op])=>op==='acknowledge').length),0);
 assert.equal(await dialog.getByRole('button',{name:'Back to conversation'}).evaluate(el=>el===document.activeElement),true);
 await page.evaluate(()=>window.backlog.finish());
 await dialog.getByText('Original for Second tie').waitFor();
 await page.keyboard.press('Escape');
 await root.getByRole('alert').getByText(/Urgent email signal/).waitFor();
 assert.deepEqual(await titles(),['Fresh urgent','First tie']);
 assert.equal(await root.getByRole('heading',{name:'Email signals'}).evaluate(el=>el===document.activeElement),true);
 assert.equal(await page.getByRole('textbox',{name:'Draft'}).inputValue(),'Unsent draft');
 await page.evaluate(()=>window.backlog.sync());
 assert.deepEqual(await titles(),['First tie','Second tie']);
 await root.getByRole('button',{name:'Show more signals'}).click();
 await root.getByRole('button',{name:'Show original'}).first().click();
 await dialog.getByRole('status').waitFor();
 await page.evaluate(async()=>{await window.backlog.expire();window.backlog.finish();});
 assert.equal(await articles.count(),0);
 assert.equal(await dialog.getByText(/Original for/).count(),0);
 assert.equal(await root.getByRole('alert').count(),0);
 await page.evaluate(()=>window.backlog.restore());
 assert.deepEqual(await titles(),['First tie','Second tie']);
});

test('a pending urgent deadline outranks newer mail without claiming an alert',
 {skip:!process.env.PLAYWRIGHT_MODULE,timeout:45000},async t=>{
 const {readFile}=await import('node:fs/promises');
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
 const browser=await chromium.launch({headless:true});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.setContent('<section id="signals"></section><textarea aria-label="Draft">Unsent draft</textarea>');
 const source=await readFile(new URL('../owners/email-signal.js',import.meta.url),'utf8');
 await page.evaluate(async url=>{
  const {mountEmailSignals}=await import(url);
  const signal=(id,subject,hour,fields={})=>({id,accountId:'mailbox',subject,accountLabel:'Synthetic mailbox',
   sender:'Synthetic sender',why:'Please review',receivedAt:`2026-12-20T${hour}:00:00Z`,
   classification:'briefing',deadline:null,deadlinePending:false,alert:false,...fields});
  const fixtures=[
   signal('northfield','Northfield 4 PM confirmation','14',{classification:'urgent',deadline:'2026-12-20T22:00:00Z',deadlinePending:true}),
   signal('ordinary-a','Newest ordinary','17'),
   signal('expired','Expired urgent','16',{classification:'urgent',deadline:'2026-12-20T16:30:00Z'}),
   signal('ordinary-b','Second ordinary','15'),
  ];
  const requests=[];
  const view=mountEmailSignals({root:document.querySelector('#signals'),scope:()=> 'private', interval:60000,
   request:async(operation,body)=>{
    requests.push([operation,body]);
    if(operation==='signals')return {signals:fixtures};
    if(operation==='acknowledge')return {alert:false};
    const item=fixtures.find(row=>row.accountId===body.accountId&&row.id===body.signalId);
    if(operation==='original')return {...item,text:'Original for '+item.subject};
   }});
  window.deadlineFixture={requests,addEarlier:async()=>{
   fixtures.push(signal('earlier','Earlier pending deadline','13',{classification:'urgent',deadline:'2026-12-20T20:00:00Z',deadlinePending:true}));
   await view.sync();
  },advertise:async()=>{
   fixtures.push(signal('advertised','Advertised alert','12',{classification:'urgent',alert:true}));
   await view.sync();
  }};
  await view.sync();
 },'data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
 const root=page.locator('#signals'), titles=()=>root.locator('article h3').allTextContents();
 assert.deepEqual(await titles(),['Northfield 4 PM confirmation','Newest ordinary']);
 await root.getByRole('button',{name:'Show more signals'}).click();
 assert.deepEqual(await titles(),['Expired urgent','Second ordinary']);
 await root.getByRole('button',{name:'Show first signals'}).click();
 const opener=root.locator('article').filter({has:page.getByRole('heading',{name:'Northfield 4 PM confirmation'})})
  .getByRole('button',{name:'Show original'});
 await opener.focus();await page.keyboard.press('Enter');
 await page.getByRole('dialog',{name:'Original email'}).getByText('Original for Northfield 4 PM confirmation').waitFor();
 await page.keyboard.press('Escape');
 assert.equal(await opener.evaluate(el=>el===document.activeElement),true);
 assert.equal(await page.getByRole('textbox',{name:'Draft'}).inputValue(),'Unsent draft');
 await page.evaluate(()=>window.deadlineFixture.addEarlier());
 assert.deepEqual(await titles(),['Earlier pending deadline','Northfield 4 PM confirmation']);
 assert.deepEqual(await page.evaluate(()=>window.deadlineFixture.requests.filter(([operation])=>operation!=='signals')),
  [['original',{accountId:'mailbox',signalId:'northfield'}]]);
 await page.evaluate(()=>window.deadlineFixture.advertise());
 assert.deepEqual(await titles(),['Advertised alert','Earlier pending deadline']);
 assert.deepEqual(await page.evaluate(()=>window.deadlineFixture.requests.filter(([operation])=>operation==='acknowledge')),
  [['acknowledge',{accountId:'mailbox',signalId:'advertised'}]]);
});
