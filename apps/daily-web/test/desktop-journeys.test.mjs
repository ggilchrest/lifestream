import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workspaceBrowser} from './fixtures/workspace-browser.mjs';

const options={skip:!process.env.PLAYWRIGHT_MODULE,timeout:90000};
const server={conversationDeliverySchemaPlan:'conversation-delivery/1'};
async function message(page,text) {
 await page.locator('#room-message:enabled').fill(text);
 await page.locator('#room-send:enabled').click();
 await page.locator('#room-saved-timeline').getByText('Fixture response: '+text,{exact:true}).waitFor();
}
const rowFor=(page,filter,title)=>page.locator('[data-history="'+filter+'"] .chat-row-native').filter({
 has:page.getByRole('button',{name:title,exact:true})
});
async function action(row,name,title){
 await row.locator('summary').click();
 if(title)await row.locator('[data-history-rename]').fill(title);
 await row.getByRole('button',{name,exact:true}).click();
}

function silentProviders(f){
 let invocations=0;
 f.app.providers.stt={async *transcribe(){invocations++;throw Error('Silent source started speech recognition');}};
 f.app.providers.tts={async *synthesize(){invocations++;throw Error('No speech output requested');}};
 return ()=>assert.equal(invocations,0);
}
test('ordinary member sends, deliberately starts and stops voice, finds an older message and resumes the restored chat',options,async t=>{
 const f=await workspaceBrowser(t,{server}),page=await f.open();
 const verifySilent=silentProviders(f);
 await f.enter(page,f.member);
 // Provide a silent virtual source only. Keep the app detector, WebSocket,
 // authorization, turn binding and release path intact. No physical device.
 await page.evaluate(()=>{
  window.testTracks=[];
  // WebKit can recreate the native mediaDevices wrapper between tasks.
  // Shadow it for the lifetime of this page so the application can only
  // acquire the silent track registered below, including after a GC.
  const silentInput=async constraints=>{
   if(!constraints.audio||constraints.video!==false)throw Error('Unexpected capture');
   const audio=new AudioContext(),sink=audio.createMediaStreamDestination();
   window.testSilentAudio=audio;
   window.testTracks.push(...sink.stream.getTracks());
   return sink.stream;
  };
  Object.defineProperty(navigator,'mediaDevices',{value:Object.freeze({getUserMedia:silentInput})});
  if(navigator.mediaDevices.getUserMedia!==silentInput)throw Error('Virtual source not installed');
 });
 const tracks=()=>page.evaluate(()=>window.testTracks.map(track=>track.readyState));
 const timeline=page.locator('#room-saved-timeline'),text='Sundial afternoon',name='Afternoon notes';
 await message(page,text);
 assert.deepEqual(await tracks(),[]);
 const configured=page.waitForResponse(r=>r.url().endsWith('/session-context')&&r.request().method()==='POST');
 await page.locator('#room-mic-start:enabled').click();
 assert.equal((await configured).status(),200);
 await page.waitForFunction(()=>document.querySelector('#room-mic-start:enabled')&&
   document.documentElement.dataset.audienceProtected==='false'&&
   window.lifestreamShellScope?.readBindingMetadata()?.endpointRevision>=2);
 await page.getByText(/Choose Voice again to turn on/).waitFor();
 assert.deepEqual(await tracks(),[]);
 await page.locator('#room-mic-start:enabled').click();
 await page.locator('#room-mic-status').filter({hasText:/Microphone on/}).waitFor({timeout:17000});
 assert.deepEqual(await tracks(),['live']);
 await page.locator('#room-stop:enabled').click();
 await page.locator('#room-mic-status').filter({hasText:'Microphone off'}).waitFor({state:'attached'});
 assert.deepEqual(await tracks(),['ended']);verifySilent();
 await page.evaluate(()=>window.testSilentAudio.close());
 await message(page,'Later question');
 await page.reload();await f.ready(page);
 await timeline.getByText('Fixture response: Later question',{exact:true}).waitFor();
 await page.locator('#open-search').click();
 const search=page.getByRole('dialog',{name:'Search chats'});
 await search.getByRole('searchbox').fill('Sundial');
 await search.getByRole('button',{name:'Search chats'}).click();
 await search.locator('[data-history=search] button').filter({hasText:text}).first().click();
 await search.waitFor({state:'hidden'});
 await page.waitForFunction(()=>document.activeElement.closest('#room-saved-timeline')&&document.activeElement.textContent.includes('Sundial'));
 const recent=page.locator('[data-history=recent] .chat-row-native').first();
 await action(recent,'Pin');
 await action(page.locator('[data-history=pinned] .chat-row-native').first(),'Rename',name);
 await action(rowFor(page,'pinned',name),'Archive');
 // Wait for the authoritative replacement before opening its disclosure.
 // A completed click can still be waiting for the server to confirm.
 await page.locator('[data-history=archived] .chat-row-native').filter({hasText:name}).waitFor({state:'attached'});
 await page.getByText('Archived chats',{exact:true}).click();
 await action(rowFor(page,'archived',name),'Restore');
 const current=rowFor(page,'recent',name);
 await current.waitFor();
 assert.equal(await rowFor(page,'pinned',name).count(),0);
 let release,started;
 const held=new Promise(resolve=>{release=resolve;}),requested=new Promise(resolve=>{started=resolve;});
 await page.route('**/api/runtime/v1/conversations/select',async route=>{
  const result=await route.fetch();
  started();await held;await route.fulfill({response:result});
 },{times:1});
 try{
  await current.getByRole('button',{name,exact:true}).click();
  await requested;
  for(const id of ['room-message','room-send','room-mic-start'])assert.ok(await page.locator('#'+id).isDisabled(),id);
 }finally{release();}
 await message(page,'Resume this thread');
 await page.reload();await f.ready(page);
 for(const question of [text,'Later question','Resume this thread']){
   await timeline.getByText('Fixture response: '+question,{exact:true}).waitFor();
 }
 assert.equal(await timeline.locator('[data-speaker=assistant]').count(),3);
 assert.deepEqual(f.errors,[]);
});

test('the first keyboard message returns focus to the composer after creating its saved chat',options,async t=>{
 const f=await workspaceBrowser(t,{server}),page=await f.open();
 await f.enter(page,f.member);
 const input=page.locator('#room-message'),timeline=page.locator('#room-saved-timeline');
 await input.fill('Green notebook');
 await input.press('Enter');
 await timeline.getByText('Fixture response: Green notebook',{exact:true}).waitFor();
 await page.locator('#room-send:enabled').waitFor();
 assert.ok(await input.evaluate(node=>document.activeElement===node),'first keyboard send lost typing focus');
 await page.keyboard.type('Still drafting');
 assert.equal(await input.inputValue(),'Still drafting');
 await page.keyboard.press('Shift+Enter');
 await page.keyboard.type('Another line');
 assert.equal(await input.inputValue(),'Still drafting\nAnother line');
 assert.equal(await timeline.locator('[data-entry-id]').count(),2);
 assert.deepEqual(f.errors,[]);
});

test('changing focus during the first chat selection cancels the keyboard return',options,async t=>{
 const f=await workspaceBrowser(t,{server}),page=await f.open();
 await f.enter(page,f.member);
 const input=page.locator('#room-message');
 await input.fill('Autumn note');
 let release;
 const held=new Promise(resolve=>{release=resolve;});
 const create=request=>request.url().endsWith('/api/runtime/v1/conversations')&&
  request.method()==='POST'&&request.postDataJSON()?.request?.operation==='create';
 await page.route('**/api/runtime/v1/conversations',async route=>{
  if(create(route.request()))await held;
  await route.continue();
 });
 try{
  const requested=page.waitForRequest(create);
  await input.press('Enter');await requested;
  const other=page.locator('#open-search');
  await other.focus();
  assert.ok(await other.evaluate(node=>node===document.activeElement));
  // Losing the new target later still does not invite the composer to
  // reclaim focus. Checking only activeElement at completion misses this.
  await other.blur();
 }finally{release();}
 await page.locator('#room-saved-timeline').getByText('Fixture response: Autumn note',{exact:true}).waitFor();
 await page.locator('#room-send:enabled').waitFor();
 assert.ok(await input.evaluate(node=>document.activeElement!==node));
 assert.deepEqual(f.errors,[]);
});


test('Reconnect restores the selected chat with an empty composer without another send or online event',options,async t=>{
 const f=await workspaceBrowser(t,{server}),page=await f.open();
 await f.enter(page,f.member);
 let writes=0;
 page.on('request',req=>{if(req.method()==='POST'&&req.url()===f.origin+'/api/runtime/v1/messages')writes++;});
 await message(page,'First notebook');
 const selected=()=>page.evaluate(()=>window.lifestreamShell.history.readSelection()?.conversationId);
 const before=await selected(),input=page.locator('#room-message'),timeline=page.locator('#room-saved-timeline');
 assert.ok(before);
 assert.equal(await input.inputValue(),'');
 assert.equal(writes,1);
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 const retry=page.getByRole('button',{name:'Reconnect',exact:true});
 await retry.waitFor();
 assert.equal(await input.isDisabled(),true);
 assert.equal(await timeline.locator('[data-entry-id]').count(),0);
 await retry.click();
 await f.ready(page);
 await timeline.getByText('Fixture response: First notebook',{exact:true}).waitFor();
 assert.equal(await selected(),before);
 assert.equal(await input.inputValue(),'');
 assert.equal(await retry.count(),0);
 assert.equal(writes,1);
 await message(page,'Second notebook');
 assert.equal(writes,2);
 assert.equal(await selected(),before);
 assert.equal(await timeline.locator('[data-entry-id]').count(),4);
 assert.deepEqual(f.errors,[]);
});

for(const reconnect of [false,true])test(reconnect?
 'a kept draft in another conversation stays separate through an empty chat reconnect':
 'returning to a saved chat shows its kept draft after the selection check',options,async t=>{
 const f=await workspaceBrowser(t,{server}),page=await f.open();
 await f.enter(page,f.member);
 const note='Private unsent bookmark',name='Other notebook';
 const input=page.locator('#room-message:enabled');
 const selected=()=>page.evaluate(()=>window.lifestreamShell.history.readSelection()?.conversationId);
 await message(page,'Another saved conversation');
 const first=await selected();
 await action(page.locator('[data-history=recent] .chat-row-native').first(),'Rename',name);
 const other=rowFor(page,'recent',name).getByRole('button',{name,exact:true});
 await other.waitFor();
 await input.fill(note);
 await page.locator('#new-chat:enabled').click();
 await page.getByRole('button',{name:'Keep draft in this session',exact:true}).click();
 await page.waitForFunction(id=>{
  const next=window.lifestreamShell.history.readSelection()?.conversationId;
  return !!next&&next!==id&&document.querySelector('#room-message:enabled');
 },first);
 assert.equal(await input.inputValue(),'');
 await message(page,'Current chat');
 const second=await selected();
 assert.notEqual(first,second);
 if(reconnect){
  await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await page.getByRole('button',{name:'Reconnect',exact:true}).click();
  await f.ready(page);
 }
 assert.equal(await selected(),second);
 assert.equal(await input.inputValue(),'');
 assert.doesNotMatch(await page.locator('body').innerText(),/Private unsent bookmark/);
 await other.click();
 await page.waitForFunction(id=>window.lifestreamShell.history.readSelection()?.conversationId===id,first);
 await page.waitForFunction(expected=>document.querySelector('#room-message:enabled')?.value===expected,note);
 assert.doesNotMatch(await page.locator('#room-saved-timeline').innerText(),/Private unsent bookmark/);
 assert.deepEqual(f.errors,[]);
});

test('an interrupted chat offers a visible reconnect and restores only its verified unsent draft',options,async t=>{
 const f=await workspaceBrowser(t,{server}),page=await f.open();
 await f.enter(page,f.member);
 const text='Winter notes',draft='Keep this note unsent',input=page.locator('#room-message');
 await message(page,text);
 await input.fill(draft);
 const retry=page.getByRole('button',{name:'Reconnect',exact:true});
 assert.equal(await retry.count(),0);
 // A browser can remain online when its service goes away. Exercise the
 // synchronous cover independently of any broker timer or automatic retry.
 await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
 await page.waitForFunction(()=>window.lifestreamUserContext.readScopeState().phase==='protected');
 const identity=page.locator('#choose-assistant');
 const covered=async()=>{
  assert.equal(await identity.isVisible(),false,'protected identity left an unnamed button');
  assert.equal(await identity.evaluate(el=>{el.focus();return document.activeElement===el;}),false);
  assert.equal(await page.locator('#open-session-privacy').isVisible(),true);
  assert.equal(await input.inputValue(),'');
  assert.equal(await input.isDisabled(),true);
  assert.equal(await page.locator('#room-send').isDisabled(),true);
  assert.equal(await page.locator('#room-mic-start').isDisabled(),true);
  assert.equal(await page.locator('#room-saved-timeline [data-entry-id]').count(),0);
  assert.doesNotMatch(await page.locator('body').innerText(),/Winter notes|Keep this note|Choose an Assistant|Check access/);
 };
 await covered();
 await retry.waitFor({timeout:3500});
 for(const width of [1440,320]){
  await page.setViewportSize({width,height:740});
  const bounds=await retry.boundingBox();
  assert.ok(bounds&&bounds.x>=0&&bounds.x+bounds.width<=width&&bounds.y>=0&&bounds.y+bounds.height<=740);
 }
 let reads=0,release,started;
 const held=new Promise(resolve=>{release=resolve;}),requested=new Promise(resolve=>{started=resolve;});
 const block=async route=>{reads++;started();await held;await route.fulfill({status:503,json:{error:'Service unavailable'}});};
 await page.route('**/api/auth/v1/user-context',block);
 try{
  await retry.focus();await page.keyboard.press('Enter');
  await requested;
  assert.equal(await retry.isDisabled(),true);
  await page.keyboard.press('Enter');
  await covered();
 }finally{release();}
 await page.waitForFunction(()=>window.lifestreamUserContext.readScopeState().phase==='protected');
 await page.unroute('**/api/auth/v1/user-context',block);
 assert.equal(reads,1);
 await covered();
 await retry.focus();await page.keyboard.press('Enter');
 await f.ready(page);
 await page.waitForFunction(expected=>document.querySelector('#room-message').value===expected,draft);
 assert.equal(await identity.isVisible(),true);
 assert.match(await identity.innerText(),/Sample Assistant/);
 assert.equal(await retry.count(),0);
 const timeline=page.locator('#room-saved-timeline');
 await timeline.getByText('Fixture response: '+text,{exact:true}).waitFor();
 assert.equal(await timeline.locator('[data-entry-id]').count(),2);
 assert.doesNotMatch(await timeline.innerText(),/Keep this note/);
 // Manual protection and untrusted broadcast events cannot offer a way
 // past the user's privacy choice or expose the previous draft.
 await page.evaluate(async()=>{
  await window.lifestreamUserContext.protect('Manual protection');
  window.dispatchEvent(new CustomEvent('lifestream-audience',{detail:{privateAllowed:false,cause:'temporaryUnavailable'}}));
 });
 await covered();
 assert.equal(await retry.count(),0);
 assert.deepEqual(f.errors,[]);
});


test('dismissing chat search returns focus to visible navigation even after a layout change',options,async t=>{
 const f=await workspaceBrowser(t,{server}),page=await f.open();
 await f.enter(page,f.member);
 const search=page.getByRole('dialog',{name:'Search chats'});
 const resize=async width=>{
  await page.setViewportSize({width,height:820});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 };
 for(const [initial,next] of [[1440,1440],[320,320],[1440,320],[320,1440]]){
  for(const how of ['Escape','Close','Backdrop','Cancel']){
   await resize(initial);
   if(initial===320)await page.locator('#open-nav').click();
   await page.locator('#open-search').click();
   await search.waitFor({state:'visible'});
   const box=search.getByRole('searchbox');
   assert.ok(await box.evaluate(el=>el===document.activeElement));
   if(initial!==next)await resize(next);
   if(how==='Escape')await page.keyboard.press('Escape');
   else if(how==='Close')await search.getByRole('button',{name:'Close',exact:true}).click();
   else if(how==='Backdrop'){
    const box=await search.boundingBox();
    assert.ok(box.x>2||box.y>2);
    await page.mouse.click(1,1);
   }else await search.evaluate(dialog=>dialog.requestClose());
   await search.waitFor({state:'hidden'});
   const destination=page.locator(next===320?'#open-nav':'#open-search');
   assert.ok(await destination.isVisible());
   assert.ok(await destination.evaluate(el=>el===document.activeElement),how+' at '+initial+' → '+next+' must return focus to the visible navigation control');
  }
 }
 assert.deepEqual(f.errors,[]);
});

test('narrow chat search stays usable outside its hidden drawer and hides matches on protection',options,async t=>{
 const f=await workspaceBrowser(t,{server}),{page}=f;
 await f.enter();
 await message(page,'<strong>Evening</strong> archive');
 await page.setViewportSize({width:320,height:740});
 await page.locator('#open-nav').click();
 await page.locator('#open-search').click();
 const dialog=page.getByRole('dialog',{name:'Search chats'});
 const field=dialog.getByRole('searchbox');
 assert.equal(await field.getAttribute('maxlength'),'512');
 assert.ok(await field.evaluate(node=>node===document.activeElement));
 await field.fill('not present anywhere');
 await field.press('Enter');
 await dialog.getByText('No matching chats.').waitFor();
 await field.fill('Evening');
 await field.press('Enter');
 const found=dialog.locator('[data-history=search] button').filter({hasText:'Evening'}).first();
 await found.waitFor();
 assert.equal(await found.locator('strong').count(),0);
 assert.ok(await dialog.evaluate(node=>node.scrollWidth<=node.clientWidth+1));
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'hidden'});
 await page.setViewportSize({width:1440,height:900});
 await page.locator('#open-search').click();
 await page.evaluate(()=>window.dispatchEvent(new CustomEvent('lifestream-audience',{detail:{privateAllowed:false,cause:'shared'}})));
 await dialog.waitFor({state:'hidden'});
 assert.equal(await page.locator('.daily-search-dialog [data-history=query]').inputValue(),'');
 assert.equal(await page.locator('.daily-search-dialog [data-history=search] button').count(),0);
});

test('ending an activity keeps following the latest reply as chat fills the visible pane',options,async t=>{
 const f=await workspaceBrowser(t,{server:{conversationDeliverySchemaPlan:'conversation-delivery/1'}});
 const {page}=f;
 const check=async (page,text)=>page.evaluate(expected=>{
 const scroller=document.querySelector('.room-scroll-body');
 const all=[...document.querySelectorAll('#room-saved-timeline [data-entry-id],.daily-local-turns>li')];
 const box=row=>{if(!row)return null;const view=row.getBoundingClientRect();return [Math.round(view.top),Math.round(view.bottom),!!row.closest('[hidden]')];};
 const message=all.findLast(row=>row.textContent.includes(expected));
 const latest=document.querySelector('[aria-label="Jump to latest message"]');
 const list=document.querySelector('#room-saved-timeline');
 return {count:all.length,saved:list.querySelectorAll('[data-entry-id]').length,persistent:list.textContent.includes(expected),
   distance:Math.round(scroller.scrollHeight-scroller.scrollTop-scroller.clientHeight),scroll:scroller.scrollTop,
   bounds:box(scroller),stored:box(list),message:box(message),last:box(all.at(-1)),jump:box(latest),
   active:document.activeElement.id};
},'Fixture response: '+text);
 await f.enter();
 for(let i=0;i<7;i++){
  if(i===1)await page.locator('#active-workspace-link').evaluate(node=>{node.hidden=false;});
  if(i===3)await page.locator('#active-workspace-link').evaluate(node=>{node.hidden=true;});
  const prompt=i===3?'Chat after task':'More detail on the previous item '+(i+1);
  await page.locator('#room-message:enabled').fill(prompt);
  await page.locator('#room-send:enabled').click();
  try{
   await page.locator('#room-saved-timeline').getByText('Fixture response: '+prompt,{exact:true}).waitFor({timeout:6000});
   await page.waitForFunction(()=>{
    const list=document.querySelector('.room-scroll-body');
    return list.scrollHeight-list.scrollTop-list.clientHeight<=4;
   },null,{timeout:1300});
  }catch(error){
   t.diagnostic(JSON.stringify({turn:i,...await check(page,prompt)}));
   await f.capture('length-transition');
   throw error;
  }
 }
 assert.deepEqual(f.errors,[]);
});

test('retiring Daily prevents new owner requests and discards the last pending response',options,async t=>{
 const f=await workspaceBrowser(t,{server}),{page}=f;
 await page.addInitScript(()=>{
  const send=window.fetch;
  window.afterRetirement=[];
  let retired=false;
  window.addEventListener('pagehide',()=>{retired=true;},{capture:true});
  window.fetch=function(input,...args){
   const path=new URL(input.url??input,location.origin).pathname;
   if(retired&&path.startsWith('/api/'))window.afterRetirement.push(path);
   return send.call(this,input,...args);
  };
 });
 await f.enter();
 const url='/api/runtime/v1/session-context';
 const held=Promise.withResolvers(),seen=Promise.withResolvers();
 await page.route('**'+url+'?journey=late',async route=>{
  const response=await route.fetch();
  seen.resolve(response.status());
  await held.promise;
  await route.fulfill({response});
 },{times:1});
 try{
  await page.evaluate(path=>{
   window.lateResult=window.lifestreamAuth.request(path+'?journey=late').then(()=> 'delivered',e=>e.code);
  },url);
  assert.equal(await seen.promise,200);
  await page.evaluate(path=>{
   const read=()=>window.lifestreamAuth.request(path).then(()=> 'delivered',e=>e.code);
   const pending=read();
   window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
   window.retirementReads=Promise.all([pending,read()]);
  },url);
 }finally{held.resolve();}
 const outcome=await page.evaluate(async()=>({
  inflight:await window.lateResult,closed:await window.retirementReads,requested:window.afterRetirement
 }));
 assert.deepEqual(outcome,{inflight:'scopeChanged',closed:['scopeChanged','scopeChanged'],requested:[]});
 assert.deepEqual(f.errors,[]);
});

test('browser navigation never asks for fresh workspace data after pagehide',options,async t=>{
 const f=await workspaceBrowser(t,{server}),{page}=f;
 await page.addInitScript(expected=>{
  // The runner may also create an inaccessible, initial blank document.
  // Only the top-level Daily document owns this reload ledger.
  if(window!==window.top||location.origin!==expected||location.pathname!=='/daily/')return;
  const send=window.fetch;
  let withdrawn=false;
  window.addEventListener('pagehide',()=>{
   withdrawn=true;
   sessionStorage.setItem('exited',String(Number(sessionStorage.getItem('exited'))+1));
  },{capture:true});
  window.fetch=function(input,...args){
   const path=new URL(input.url??input,location.origin).pathname;
   if(withdrawn&&path.startsWith('/api/')){
    const hits=JSON.parse(sessionStorage.getItem('lateReads')??'[]');
    sessionStorage.setItem('lateReads',JSON.stringify([...hits,path]));
   }
   return send.call(this,input,...args);
  };
 },f.origin);
 await f.enter();
 await message(page,'Checkpoint before reloading');
 await page.reload();
 await f.ready(page);
 await page.getByText('Fixture response: Checkpoint before reloading',{exact:true}).waitFor();
 assert.deepEqual(await page.evaluate(()=>({exits:sessionStorage.getItem('exited'),
  late:JSON.parse(sessionStorage.getItem('lateReads')??'[]')})),{exits:'1',late:[]});
 assert.deepEqual(f.errors,[]);
});

test('a stalled playback clock leaves the microphone off and text chat usable',options,async t=>{
 const f=await workspaceBrowser(t,{server}),page=await f.open();
 const verifySilent=silentProviders(f);
 await f.enter(page,f.member);
 const realUnavailable=process.env.DESKTOP_TEST_NO_OUTPUT==='1';
 await page.evaluate(real=>{
  window.microphoneRequests=0;
  Object.defineProperty(navigator,'mediaDevices',{value:Object.freeze({
   async getUserMedia(){window.microphoneRequests++;throw Error('No microphone permitted');}
  })});
  if(!real)Object.defineProperty(AudioContext.prototype,'resume',{value:()=>new Promise(()=>{})});
 },realUnavailable);
 await message(page,'Use this conversation');
 const configured=page.waitForResponse(r=>r.url().endsWith('/session-context')&&r.request().method()==='POST');
 await page.locator('#room-mic-start:enabled').click();
 assert.equal((await configured).status(),200);
 await page.getByText(/Choose Voice again to turn on/).waitFor();
 await page.waitForFunction(()=>window.lifestreamShellScope?.readBindingMetadata()?.endpointRevision>=2&&
  document.documentElement.dataset.audienceProtected==='false');
 await page.locator('#room-mic-start:enabled').click();
 await page.locator('#room-status').filter({hasText:/audio startup timed out/i}).waitFor({state:'attached',timeout:16000});
 await page.locator('#room-mic-status').filter({hasText:'Microphone off'}).waitFor({state:'attached'});
 await message(page,'Text still works');
 assert.equal(await page.evaluate(()=>window.microphoneRequests),0);
 verifySilent();
 assert.deepEqual(f.errors,[]);
 t.diagnostic(realUnavailable?'Browser with no output device':'Blocked resume in the disposable document');
});

test('Stop before the first word shows one interruption in the original chat and the next reply once',options,async t=>{
 const f=await workspaceBrowser(t,{server}),{page}=f;
 await f.enter();await message(page,'Start an isolated chat');
 const previous=f.app.providers.inference;
 const prompt='Hold the answer until stopped',late='Retired placeholder text';
 const entered=Promise.withResolvers(),release=Promise.withResolvers();
 let calls=0;
 f.app.providers.inference={async *generate(request,environment){
  const input=request.sections?.find(s=>s.kind==='userInput')?.content;
  if(!input?.includes(prompt)){yield* previous.generate(request,environment);return;}
  calls++;entered.resolve();await release.promise;
  yield {kind:'text',text:late};yield {kind:'done'};
 }};
 try{
  await page.locator('#room-message:enabled').fill(prompt);
  await page.locator('#room-send:enabled').click();await entered.promise;
  await page.locator('#room-stop:enabled').click();release.resolve();
  const saved=page.locator('#room-saved-timeline [data-speaker=assistant]').filter({hasText:/Interrupted/});
  await saved.waitFor({timeout:12000});
  // Stop can race the commit of the interrupted result. Resolve the
  // existing request by its ID if the first read was still pending.
  const recovery=page.locator('#room-recovery');
  await page.waitForFunction(()=>document.querySelector('#room-recovery').hidden||
   !document.querySelector('#room-check').disabled);
  if(await recovery.isVisible())await page.locator('#room-check:enabled').click();
  await recovery.waitFor({state:'hidden'});
  await f.capture('stopped-before-text');
  assert.equal(await page.locator('#room-turns .room-turn-state:visible').filter({hasText:/Stopped|Interrupted|Failed/}).count(),0);
  assert.equal(await saved.count(),1);
  assert.doesNotMatch(await saved.innerText(),/partial reply/i);
  assert.equal(await page.getByText(late,{exact:true}).count(),0);assert.equal(calls,1);
  f.app.providers.inference=previous;
  await message(page,'Continue after Stop');
  assert.equal(await saved.count(),1);
  assert.equal(await page.getByText('Fixture response: Continue after Stop',{exact:true}).count(),1);
  assert.deepEqual(f.errors,[]);
 }finally{release.resolve();f.app.providers.inference=previous;}
});
