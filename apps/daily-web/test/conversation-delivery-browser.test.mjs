import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {workspaceBrowser} from './fixtures/workspace-browser.mjs';

const options={timeout:60000,skip:!process.env.PLAYWRIGHT_MODULE};
const server={conversationDeliverySchemaPlan:'conversation-delivery/1'};
const msg='/api/runtime/v1/messages',route='/api/runtime/v1/conversations';
async function send(page,text){
  await page.locator('#room-message:enabled').fill(text);
  await page.locator('#room-send:enabled').click();
}
const readReceiptMarkers=page=>page.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith('lifestream.pending-turn.v1/')).map(k=>sessionStorage[k]));

test('Daily checks a lost response and restores the original turn once, without a second POST',options,async t=>{
 const f=await workspaceBrowser(t,{server}),{page}=f;
 await f.enter();
 const value='Synthetic question '+randomUUID();
 const submitted=[],checked=[];
 await page.route('**'+msg,async route=>{
  submitted.push(route.request().postDataJSON());
  const res=await route.fetch();
  assert.equal(res.status(),200);assert.match(await res.text(),/interaction.completed/);
  await route.abort('failed');
 });
 await page.route('**'+route,async intercepted=>{
  const body=intercepted.request().postDataJSON();
  if(body.request?.operation==='lookupSubmission')checked.push(body.request.payload);
  await intercepted.continue();
 });
 await send(page,value);
 try{
  await page.locator('#room-saved-timeline').getByText('Fixture response: '+value,{exact:true}).waitFor();
  await page.locator('#room-recovery').waitFor({state:'hidden'});
 }catch(error){
  t.diagnostic(JSON.stringify({errors:f.errors,submitted:submitted.length,checked:checked.length,
    pin:!!submitted[0]?.deliveryPin,room:await page.locator('#conversation').innerText()}));throw error;
 }
 assert.equal(submitted.length,1);
 assert.equal(checked[0]?.requestId,submitted[0].requestId);
 assert.equal(submitted[0].deliveryPin.schemaVersion,'1.0.0');
 assert.deepEqual(await readReceiptMarkers(page),[]);
 await page.reload();await f.ready(page);
 const timeline=page.locator('#room-saved-timeline');
 await timeline.getByText(value,{exact:true}).waitFor();
 assert.equal(await timeline.locator('[data-entry-id]').count(),2);
 assert.equal(submitted.length,1);
 assert.deepEqual(f.errors,[]);
});

test('an ambiguous disconnect before admission offers a read only, never an automatic retry',options,async t=>{
 const f=await workspaceBrowser(t,{server}),{page}=f;
 await f.enter();
 const submitted=[],value='Incomplete synthetic send '+randomUUID();
 await page.route('**'+msg,async route=>{submitted.push(route.request().postDataJSON());await route.abort('failed');});
 await send(page,value);
 await page.locator('#room-check:enabled').waitFor();
 assert.match(await page.locator('#room-recovery-label').textContent(),/unconfirmed/);
 const saved=await readReceiptMarkers(page);assert.deepEqual(saved,[submitted[0].requestId]);
 assert.ok(!JSON.stringify(saved).includes(value));
 assert.ok(await page.locator('#room-retry').isHidden());
 assert.equal(await page.locator('#room-send').isDisabled(),true);
 await page.locator('#room-check').click();await page.locator('#room-check:enabled').waitFor();
 await page.reload();await f.ready(page);
 await page.locator('#room-check:enabled').waitFor();
 assert.equal(await page.locator('#room-message').inputValue(),'');
 await page.locator('#room-check').click();await page.locator('#room-check:enabled').waitFor();
 assert.equal(submitted.length,1);
 assert.equal(await page.locator('#room-retry').isVisible(),false);
 assert.deepEqual(f.errors,[]);
});

test('a second signed-in client sees a changed reply and erasure through authorized catch-up',options,async t=>{
 const f=await workspaceBrowser(t,{server}),{page}=f;
 await f.enter();
 const text='Cross-client sample '+randomUUID();
 let original,erase;
 page.on('request',req=>{if(req.url().endsWith(msg))original=req.postDataJSON();});
 await send(page,text);
 const saved=page.locator('#room-saved-timeline');
 await saved.getByText('Fixture response: '+text,{exact:true}).waitFor();
 const second=await f.open();
 await f.enter(second,f.credentials);
 const replies=[];
 second.on('response',r=>{if(r.url().includes('/conversations'))replies.push([r.request().postDataJSON()?.request?.operation??r.url().split('/').pop(),r.status()]);});
 await second.goto(f.origin+'/daily/?conversation='+original.conversationId);
 await f.ready(second);
 try{await second.locator('#room-saved-timeline').getByText(text,{exact:true}).waitFor();}catch(error){
  t.diagnostic(JSON.stringify({replies,errors:f.errors,view:await second.locator('#conversation').innerText(),
   nav:await second.locator('#navigation').innerText()}));throw error;
 }
 await second.locator('#room-message').fill('This draft belongs only here');
 assert.equal(await page.locator('#room-message').inputValue(),'');
 const entry=await saved.getByText(text,{exact:true}).evaluate(node=>node.closest('[data-entry-id]').dataset.entryId);
 const {producerPin}=await page.evaluate(async()=>({producerPin:(await import('/daily/owners/unified-desktop-contracts.js')).unifiedDesktopConsumerPins['conversation-history']}));
 const result=await f.post(route,{producerPin,request:{operation:'page',operationId:randomUUID(),payload:{conversationId:original.conversationId,direction:'older'},schemaVersion:'1.0.0'}});
 const item=result.result.entries.find(row=>row.entryId===entry);
 erase=await f.post(route+'/erase',{producerPin,conversationId:original.conversationId,entryId:entry,
   expectedRevision:item.revision,operationId:randomUUID(),idempotencyKey:randomUUID()});
 assert.equal(erase.result.status,'completed');
 await second.evaluate(()=>window.dispatchEvent(new Event('focus')));
 await second.locator('#room-saved-timeline').getByText('Content redacted.',{exact:true}).waitFor();
 assert.ok(replies.some(([operation,status])=>operation==='historyChanges'&&status===200));
 await second.locator('#room-saved-timeline').getByText(text,{exact:true}).waitFor({state:'hidden'});
 assert.equal(await second.locator('#room-message').inputValue(),'This draft belongs only here');
 await second.evaluate(()=>{
  window.syncFacts=[];
  const record=name=>{
   const model=window.lifestreamShell?.history;
   window.syncFacts.push([name,document.documentElement.dataset.audienceProtected,window.lifestreamUserContext?.readScopeState()?.phase,
    !!model?.readBindingState(),!!model?.readSelection(),model?.readTimelineState()?.available,model?.snapshot().status]);
  };
  for(const name of ['offline','online','lifestream-user-context','lifestream-assistant','lifestream-audience','lifestream-shell-scope'])
   window.addEventListener(name,()=>setTimeout(()=>record(name),0));
 });
 await second.context().setOffline(true);
 await second.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='true');
 const reply=result.result.entries.find(row=>row.speaker==='assistant');
 assert.equal((await f.post(route+'/erase',{producerPin,conversationId:original.conversationId,entryId:reply.entryId,
   expectedRevision:reply.revision,operationId:randomUUID(),idempotencyKey:randomUUID()})).result.status,'completed');
 await second.context().setOffline(false);
 try{await f.ready(second);}catch(error){
  t.diagnostic(JSON.stringify({replies,errors:f.errors,state:await second.evaluate(()=>({
   events:window.syncFacts,visible:document.visibilityState,focused:document.hasFocus(),body:document.body.innerText.slice(0,600),
   phase:window.lifestreamUserContext?.readScopeState(),projection:!!window.lifestreamShellScope?.readBindingMetadata?.(),
   input:!!window.lifestreamShell?.history?.readInputBinding(),selected:!!window.lifestreamShell?.history?.readSelection(),
   audience:document.documentElement.dataset.audienceProtected}))}));throw error;
 }
 await second.locator('#room-saved-timeline').getByText('Content redacted.',{exact:true}).nth(1).waitFor();
 assert.ok(!(await second.locator('#room-saved-timeline').innerText()).includes(text));
 assert.equal(await second.locator('#room-message').inputValue(),'');
 assert.deepEqual(f.errors,[]);
});

test('a confirmed pre-admission refusal offers one explicit retry with the original identity',options,async t=>{
 const f=await workspaceBrowser(t,{server}),{page}=f;
 await f.enter();
 const health=f.app.providers.providers,original=health.inference;
 const submitted=[],text='Retry exactly this turn '+randomUUID();
 page.on('request',r=>{if(r.url().endsWith(msg))submitted.push(r.postDataJSON());});
 try{
  health.inference=Object.freeze({...original,status:'unavailable'});
  await send(page,text);
  await page.locator('#room-retry:enabled').waitFor();
  assert.equal(submitted.length,1);
 }finally{health.inference=original;}
 await page.locator('#room-retry').click();
 await page.locator('#room-saved-timeline').getByText('Fixture response: '+text,{exact:true}).waitFor();
 assert.equal(submitted.length,2);
 assert.equal(submitted[1].requestId,submitted[0].requestId);
 assert.equal(submitted[1].userInput,submitted[0].userInput);
 assert.equal(submitted[0].retryRevision,undefined);assert.ok(submitted[1].retryRevision>0);
 assert.equal(await page.locator('#room-recovery').isVisible(),false);
 assert.deepEqual(f.errors,[]);
});
