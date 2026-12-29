import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright';
import {bundleWeb} from '../scripts/build-web.mjs';

test('private typed conversation paints once, labels saved lifecycle, and fences failed or stopped turns',{timeout:90000},async t=>{
 const dir=await mkdtemp(join(tmpdir(),'text-view-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const entry=join(dir,'entry.js'),controller=fileURLToPath(new URL('../web/controller.js',import.meta.url));
 const contracts=fileURLToPath(new URL('../../daily-web/owners/unified-desktop-contracts.js',import.meta.url));
 await writeFile(entry,`import {installApp} from ${JSON.stringify(controller)};
 import {unifiedDesktopConsumerPins} from ${JSON.stringify(contracts)};
 const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
 const principal=id(1),session=id(2),assistant=id(3),conversation=id(4);
 const selected={effectiveUserId:principal,assistantId:assistant,conversationId:conversation,title:'Fixture'};
 const endpoint={endpointId:id(5),endpointClass:'personalCompanion',privacyClass:'personal',ownership:'personal',inputModalities:['audio'],configurationRevision:1};
 const ok=x=>({status:200,body:JSON.stringify(x)});
 let event,settle,active,rows=[],sequence=10,posts=0;
 const row=(turnId,state,text,retention='retained')=>({turnId,entryId:id(++sequence),effectiveUserId:principal,conversationId:conversation,speaker:'assistant',modality:'text',state,content:{state:retention,...(retention==='retained'?{text}:{})}});
 rows.push(row(id(6),'interrupted','Old partial'),row(id(7),'completed','erased','redacted'),row(id(8),undefined,'Legacy'));
 window.fixture={
  counts:()=>posts,
  progress(){event({type:'textProgress',trace:active.trace,interactionTraceId:active.turn,text:'Visible portion'});},
  saved(){rows.push(row(active.turn,'completed','Recovered answer'));settle.reject(Error('Unconfirmed transport'));},
  reject(){settle.reject(Object.assign(Error('Conversation changed'),{code:'runtime_context_changed'}));},
  listFailure(explicit){
   rows.push(row(active.turn,'failed',explicit?'Synthetic rejected list add':'Synthetic uncertain send'));
   const error=explicit?Object.assign(Error('The items were not saved. Try again with the list name and items.'),{code:'list_items_not_saved'}):Error('Connection lost.');
   settle.reject(error);
  },
  card(){settle.resolve({trace:active.trace,interactionTraceId:active.turn,text:'Visible portion. List fallback',listPresentation:{intro:'List saved.',fallbackText:'List fallback'},surface:[{surfaceUpdate:{surfaceId:'list',components:[{id:'root',component:{Text:{text:{literalString:'Synthetic card content'}}}}]}},{beginRendering:{surfaceId:'list',root:'root'}}]});},
  complete(){settle.resolve({trace:active.trace,interactionTraceId:active.turn,text:'Finished'});},
  withdraw(){event({type:'personalSession',active:false,authoritative:true});},
 };
 installApp({
 restoreConnection:async()=>({hasSession:true,endpoint:'https://fixture.invalid',username:'fixture',account:{principalId:principal,sessionId:session},settings:JSON.stringify({assistantId:assistant})}),
 pendingPersonalLock:async()=>({state:'none',personalAppConfirmed:true}),snapshot:async()=>({active:false}),addListener:async(_,f)=>{event=f;},
 cancelText:async()=>{},stop:async()=>({active:false}),setBackgroundPolicy:async()=>{},saveSettings:async()=>{},healthSharingIntent:async()=>({state:'ready',revision:0}),
 sendText:async input=>{posts++;active={...input,turn:crypto.randomUUID()};return new Promise((resolve,reject)=>{settle={resolve,reject};});},
 request:async({path,body})=>{
  if(path.endsWith('/user-context'))return ok({});
  if(path.endsWith('/session-context'))return ok({revision:1,endpoint,selectedConversation:selected});
  if(path.endsWith('/personal-session'))return ok({enforced:true,personalSessionPolicy:'personalApp',personalSessionState:'authenticated',privateAllowed:true,principalId:principal,authenticatedSessionId:session,leaseId:null,leaseExpiresAt:null,expiresAt:null,revision:1});
  if(path==='/api/runtime/v1/phone/assistants')return ok({assistants:[{assistantId:assistant,displayName:'Example Assistant'}]});
  if(path.endsWith('/conversations')){const {request}=JSON.parse(body);
   if(!['list','page'].includes(request.operation))throw Error('Unexpected write');
   return ok({producerPin:unifiedDesktopConsumerPins['conversation-history'],result:request.operation==='list'?{conversations:[selected]}:{conversationId:conversation,entries:rows}});
  }return ok({});
 }});
 `);
 await bundleWeb({entryPoints:[entry],outfile:join(dir,'app.js')});
 const browser=await chromium.launch({channel:'chrome',headless:true});t.after(()=>browser.close());
 const page=await browser.newPage(),html=await readFile(new URL('../web/index.html',import.meta.url),'utf8');
 await page.route('https://fixture.invalid/**',route=>route.fulfill({contentType:'text/html',body:html.replace(/<script type="module"[^>]*><\/script>/,'').replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/,'').replace(/<link rel="stylesheet"[^>]*>/,'')}));
 await page.goto('https://fixture.invalid');await page.addScriptTag({path:join(dir,'app.js')});
 await page.waitForFunction(()=>document.querySelectorAll('#transcript li').length===3);
 assert.equal(await page.locator('[data-reply-state=interrupted]').count(),1);
 assert.match(await page.locator('[data-reply-state=unknown]').innerText(),/completion unconfirmed/);
 assert.match(await page.locator('[data-reply-state=completed]').innerText(),/unavailable/);
 async function send(input,count){await page.fill('#text-input',input);await page.click('#send-text');await page.waitForFunction(n=>window.fixture.counts()===n,count);}
 await send('Synthetic first wording',1);await page.evaluate(()=>window.fixture.progress());
 await page.waitForSelector('[data-reply-state=streaming]');await page.evaluate(()=>window.fixture.saved());
 await page.waitForFunction(()=>document.querySelector('#status').textContent==='Reply recovered from saved history.');
 assert.equal(await page.getByText('Recovered answer',{exact:true}).count(),1);
 await page.evaluate(()=>document.dispatchEvent(new Event('lifestream-native-resume')));
 await page.waitForFunction(()=>!document.querySelector('#text-input').disabled);
 await send('Synthetic delayed send',2);await page.evaluate(()=>window.fixture.progress());await page.click('#stop');
 await page.evaluate(()=>{window.fixture.progress();window.fixture.complete();});
 assert.equal(await page.locator('[data-reply-state=streaming]').count(),0);
 assert.equal(await page.getByText('Finished',{exact:true}).count(),0);
 await send('Synthetic pre-admission rejection',3);await page.evaluate(()=>window.fixture.reject());
 await page.waitForFunction(()=>document.querySelector('#text-input').value==='Synthetic pre-admission rejection');
 assert.equal(await page.evaluate(()=>window.fixture.counts()),3);
 await send('Synthetic rejected list add',4);await page.evaluate(()=>window.fixture.listFailure(true));
 await page.waitForSelector('[data-reply-state=failed]');
 assert.equal(await page.locator('#status').innerText(),'The items were not saved. Try again with the list name and items.');
 assert.equal(await page.locator('#transcript .list-surface, #transcript li > p > div').count(),0);
 assert.equal(await page.evaluate(()=>window.fixture.counts()),4);
 await send('Synthetic unknown result',5);await page.evaluate(()=>window.fixture.listFailure(false));
 await page.waitForFunction(()=>document.querySelector('#status').textContent==='Saved history checked. Completion of this send is unconfirmed.');
 assert.equal(await page.evaluate(()=>window.fixture.counts()),5);
 await send('Synthetic committed card',6);await page.evaluate(()=>window.fixture.progress());
 await page.waitForSelector('[data-reply-state=streaming]');assert.equal(await page.locator('#transcript .list-surface').count(),0);
 await page.evaluate(()=>window.fixture.card());await page.getByText('Synthetic card content',{exact:true}).waitFor();
 assert.equal(await page.locator('#transcript .list-surface').count(),1);assert.equal(await page.getByText('Visible portion. List saved.',{exact:true}).count(),1);
 assert.equal(await page.locator('[data-reply-state=streaming]').count(),0);
 await send('Synthetic withdrawal',7);await page.evaluate(()=>{window.fixture.progress();window.fixture.withdraw();window.fixture.progress();window.fixture.complete();});
 assert.equal(await page.locator('#transcript li').count(),0);
 assert.equal(await page.evaluate(()=>window.fixture.counts()),7);
});
