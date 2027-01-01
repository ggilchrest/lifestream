import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceBrowser, clickActivityFullscreen} from './fixtures/workspace-browser.mjs';
import {message,active,mount,preparePrivateViewer,task,displayedDesktop,connected,owned,stateIs,status} from './fixtures/private-viewer.mjs';

const modulePath=process.env.DESKTOP_QUALIFICATION_MODULE;
const live={skip:!process.env.PLAYWRIGHT_MODULE||!modulePath||!process.env.DESKTOP_QUALIFICATION_IMAGE,timeout:300000};

test('real native viewer over a private TLS edge supports scoped takeover, independent renewal, transfer and display withdrawal',live,async t=>{
 const {createBrowserQualification}=await import(modulePath);
 const run=await createBrowserQualification(t);
 const f=await workspaceBrowser(t,{nativeFullscreen:true,edge:run.edge,server:{desktop:run.desktop,conversationDeliverySchemaPlan:'conversation-delivery/1'}});
 const {page,assistantId}=f,errors=[],wire=[];
 function trace(p){
  p.on('console',m=>{if(['error','warning'].includes(m.type())&&m.text().match(/viewer|socket|selkies|blocked|content.security/i))
   errors.push(m.text().split('https:')[0].slice(0,120));});
  p.on('response',r=>{if(r.url().includes('desktop-'))wire.push([r.request().method(),r.url().split('/').at(-1).split('?')[0].slice(0,24),r.status()]);});
  p.on('websocket',ws=>{wire.push(['wss',ws.url().startsWith('wss:')]);ws.on('close',()=>wire.push(['closed']));});
 }
 trace(page);
 await f.enter();await message(page,'Testing my workspace');
 const context=await page.evaluate(()=>window.lifestreamUserContext.read().context);
 const conversationId=await page.evaluate(()=>window.lifestreamShell.history.readSelection().conversationId);
 const {host}=await run.provision({...context,assistantId});
 const timing=[];
 for(const name of ['renew','input','grant','fence']){
  const dispatch=host[name].bind(host);
  t.mock.method(host,name,async(...args)=>{
   const start=performance.now();
   try{const result=await dispatch(...args);timing.push([name,Math.round(performance.now()-start),'confirmed']);return result;}
   catch(e){timing.push([name,Math.round(performance.now()-start),e.code]);throw e;}
  });
 }
 const second=await page.context().newPage();
 second.setDefaultTimeout(15000);
 await second.route('**/*',r=>r.request().url().startsWith(f.origin+'/')?r.continue():r.abort());
 trace(second);
 try{
  await preparePrivateViewer(page,{context,conversationId});
  const ready=await mount(page,assistantId,'desktop');assert.ok(ready.attached,ready.reason);
  await connected(page);
  assert.equal((await status(page)).input,false);assert.equal((await host.status()).leaseId,null);
  await f.capture('desktop-live');
  const frame=page.locator('#workspace-view iframe'),locator=await frame.getAttribute('src');
  const confirm=async()=>{
   await displayedDesktop(page,t);
   assert.equal(await frame.getAttribute('src'),locator);
   assert.equal(await page.locator('#workspace-view iframe').count(),1);
   assert.ok(await page.locator('#native-daily-display').isHidden());
   const rect=await frame.boundingBox(),size=page.viewportSize();
   assert.ok(rect.width>220&&rect.y>=0&&rect.y+rect.height<=size.height+1,JSON.stringify(rect));
   assert.ok(Math.abs(rect.width/rect.height-1024/720)<.012);
   assert.equal((await host.status()).leaseId,null);
  };
  await confirm();
  await page.bringToFront();
  await page.locator('#expand-activity').click();await confirm();
  await clickActivityFullscreen(page);
  await page.waitForFunction(()=>document.fullscreenElement&&document.getElementById('fullscreen-identity').hidden===false||
    !document.getElementById('activity-layout-status').hidden);
  assert.equal(await page.evaluate(()=>document.fullscreenElement?.id),'activity');
  await confirm();await f.capture('desktop-maximized');
  await page.locator('#fullscreen-activity').click();await page.waitForFunction(()=>!document.fullscreenElement);
  await page.locator('#expand-activity:enabled').click();await confirm();
  await f.enter(second);
  await second.locator('#room-saved-timeline').getByText('Testing my workspace',{exact:true}).waitFor();
  const also=await mount(second,assistantId,'desktop');assert.ok(also.attached,also.reason);
  await connected(second);await connected(page);
  await page.locator('.desktop-task summary').click();
  await page.getByRole('button',{name:'Allow task'}).click();
  await stateIs(page,'assistantControlled');
  const begun=await task(page,'inspect');
  assert.equal(begun.status,'completed');assert.equal(begun.activity.observation.window.text,'');
  await page.locator('[data-desktop-action=takeOver]:enabled').click();
  await owned(page);
  const first=await host.status();assert.ok(first.leaseId);
  const input=page.frameLocator('iframe[data-desktop-viewer]').locator('#viewer-input');
  await input.focus();await page.keyboard.type('Test');
  await page.waitForTimeout(3700);
  assert.equal((await host.status()).leaseId,first.leaseId);
  await second.locator('[data-desktop-action=transferHumanControl]:visible:enabled').click();
  await owned(second);
  await owned(page,false);
  const next=await host.status();assert.ok(next.leaseId&&next.leaseId!==first.leaseId);
  await second.locator('[data-desktop-action=returnToAssistant]:enabled').click();
  await stateIs(second,'assistantControlled');
  const returned=await task(second,'inspect');
  assert.equal(returned.activity.observation.window.text,'Test');
  assert.ok(returned.activity.observation.revision>begun.activity.observation.revision);
  await second.locator('[data-desktop-action=pause]:enabled').click();
  await stateIs(second,'paused');
  assert.equal((await host.status()).leaseId,null);
  await page.locator('#tab-assistant').click();
  await page.locator('#presence').click();await page.locator('[data-audience-shared]').click();
  await second.waitForFunction(()=>document.documentElement.dataset.audienceProtected==='true'&&!document.querySelector('[data-desktop-viewer]'));
  assert.equal((await status(second)).frames,0);
  await page.locator('[data-audience-unlock]:enabled').click();
  await f.ready(page);await message(page,'Chat remains available');
  assert.ok(wire.some(([name,secure])=>name==='wss'&&secure===true));assert.deepEqual(f.errors,[]);
 }catch(error){
  t.diagnostic(JSON.stringify({timing:timing.slice(-28),errors:[...errors.slice(-6),...f.errors],wire:wire.slice(-20),
   first:await status(page),second:await status(second)}));
  await f.capture('desktop-failed');throw error;
 }
});

test('an explicit browser task follows a link, re-observes a human edit and requires a fresh submission approval',live,async t=>{
 const {createBrowserQualification}=await import(modulePath);
 const run=await createBrowserQualification(t);
 const f=await workspaceBrowser(t,{edge:run.edge,server:{desktop:run.desktop,conversationDeliverySchemaPlan:'conversation-delivery/1'}});
 const {page,assistantId}=f;
 await f.enter();await message(page,'Browser task');
 const context=await page.evaluate(()=>window.lifestreamUserContext.read().context);
 const {host}=await run.provision({...context,assistantId},false);
 const commands=page.locator('.desktop-task');
 const marker=async()=>task(page,'inspect');
 const act=async action=>{
  const view=await marker();
  const result=await task(page,'step',{action,taskId:view.activity.taskId,expectedRevision:view.activity.observation.revision});
  assert.equal(result.status,'completed',result.reason);return result.activity;
 };
 try{
  const ready=await mount(page,assistantId,'browser');assert.ok(ready.attached,ready.reason);
  await connected(page);
  const {sessions}=active.get(page);
  assert.deepEqual(sessions[0].surfaces.map(s=>s.kind),['browser']);
  await commands.getByText('Start a browser task').click();
  await commands.getByRole('button',{name:'Allow task'}).click();
  await commands.getByText(/Ask the Assistant in chat/).waitFor();
  const initial=await marker();assert.equal(initial.activity.state,'active');
  const inventory=await act({operation:'navigate',url:initial.origins[0]+'/'});
  const target=(a,kind)=>a.observation.page.targets.find(t=>t.kind===kind).targetId;
  await page.locator('[data-desktop-action=takeOver]:enabled').click();
  await owned(page);
  await displayedDesktop(page,t);
  const overlay=page.frameLocator('iframe[data-desktop-viewer]').locator('#viewer-input');
  const rect=await overlay.boundingBox();
  const observation=inventory.observation;
  const change=observation.page.targets.find(x=>x.label==='Change view');
  assert.ok(change?.rect);
  const [x,y,w,h]=change.rect,[viewport,area]=observation.page.viewport;
  assert.equal(viewport,observation.width);
  await page.mouse.click(rect.x+(x+w/2)*rect.width/observation.width,
    rect.y+(observation.height-area+y+h/2)*rect.height/observation.height);
  await page.waitForTimeout(500);
  await page.locator('[data-desktop-action=returnToAssistant]:enabled').click();
  await stateIs(page,'assistantControlled');
  const clicked=(await marker()).activity;
  assert.match(clicked.observation.page.text,/Saved night view/);
  await f.capture('browser-pointer');
  const form=await act({operation:'activate',targetId:target(clicked,'link')});
  const draft=await act({operation:'fill',targetId:target(form,'field'),text:'Prepared'});
  const pending=await act({operation:'activate',targetId:target(draft,'submit')});
  assert.equal(pending.state,'awaitingApproval');
  await commands.getByRole('button',{name:'Approve submission'}).waitFor();
  await displayedDesktop(page,t);
  await page.getByText('Waiting for your review',{exact:true}).waitFor();
  await f.capture('browser-review');
  assert.equal(await host.countFixtureEffects(),0);
  await page.locator('[data-desktop-action=takeOver]:enabled').click();
  await owned(page);
  const input=page.frameLocator('iframe[data-desktop-viewer]').locator('#viewer-input');
  await input.focus();await page.keyboard.press('End');await page.keyboard.press('z');
  await page.waitForTimeout(450);
  await page.locator('[data-desktop-action=returnToAssistant]:enabled').click();
  await stateIs(page,'assistantControlled');
  const returned=(await marker()).activity;
  assert.equal(returned.observation.page.targets.find(t=>t.kind==='field').text,'Preparedz');
  assert.equal(returned.confirmation,null);
  assert.equal(await page.getByText('Waiting for your review',{exact:true}).count(),0);
  const refused=await task(page,'approve',{taskId:pending.taskId,effectId:pending.confirmation.effectId,
    expectedRevision:pending.confirmation.revision,humanConfirmed:true});
  assert.equal(refused.status,'rejected');assert.equal(await host.countFixtureEffects(),0);
  const second=await act({operation:'activate',targetId:target(returned,'submit')});
  assert.notEqual(second.confirmation.effectId,pending.confirmation.effectId);
  await commands.getByRole('button',{name:'Approve submission'}).click();
  await commands.getByText(/Action confirmed/).waitFor();
  const final=await marker();assert.equal(final.activity.effect.status,'committed');
  assert.match(final.activity.observation.page.text,/Recorded/);
  assert.equal(await host.countFixtureEffects(),1);assert.deepEqual(f.errors,[]);
 }catch(error){
  t.diagnostic(JSON.stringify({errors:f.errors,status:await status(page),prompt:await commands.innerText().catch(()=>null)}));
  await f.capture('browser-failed');throw error;
 }
});

test('an administrator uses the account holder’s running Desktop, withholds both old views and returns to the original chat',live,async t=>{
 const {createBrowserQualification}=await import(modulePath);
 const run=await createBrowserQualification(t);
 const f=await workspaceBrowser(t,{nativeFullscreen:true,edge:run.edge,server:{desktop:run.desktop,conversationDeliverySchemaPlan:'conversation-delivery/1'}});
 const {page,assistantId}=f;
 await f.enter();await message(page,'Original owner chat');
 const member=await f.open();await f.enter(member,f.member);
 await message(member,'Member original');
 const identity=await member.evaluate(()=>window.lifestreamUserContext.read().context);
 const {host,observed}=await run.provision({...identity,assistantId});
 const adminPost=(path,data)=>page.evaluate(({path,data})=>window.lifestreamAuth.request(path,data,data!==undefined,
  {headers:{'x-lifestream-user-context':window.lifestreamUserContext.read().contextRef}}),{path,data});
 try{
  assert.ok((await mount(member,assistantId,'desktop')).attached);
  await connected(member);
  await page.locator('#open-account').click();
  const users=page.locator('#workspace-accounts');
  await users.getByText('Switch user',{exact:true}).click();
  await users.getByRole('button',{name:'Search users'}).click();
  await users.getByRole('button',{name:'Work privately as '+f.member.username,exact:true}).click();
  await page.waitForFunction(()=>window.lifestreamUserContext.read()?.impersonating===true&&
    document.documentElement.dataset.audienceProtected==='false');
  await f.ready(page);
  // The target's retention policy also applies to attributed admin turns.
  await page.locator('#room-message:enabled').fill('Assisting this member');
  await page.locator('#room-send:enabled').click();
  await page.getByText('Fixture response: Assisting this member',{exact:true}).filter({visible:true}).first().waitFor();
  assert.match(await page.locator('#conversation').innerText(),/Sent by administrator/);
  const path='/api/admin/v1/assistants/'+assistantId+'/memories';
  const record=(await adminPost(path,{content:'An obsolete synthetic choice'})).memory;
  await page.locator('#open-settings').click();
  await page.locator('#settings-advanced summary').first().click();
  await page.locator('button[data-settings-destination="memory"]').click();
  const card=page.locator('[data-destination="memory"] article').filter({hasText:'An obsolete synthetic choice'});
  await card.getByRole('button',{name:'Propose correction'}).click();
  await card.getByLabel('Corrected text').fill('Current synthetic choice');
  await card.getByRole('button',{name:'Save for review'}).click();
  await card.getByRole('button',{name:'Apply reviewed correction'}).click();
  await page.getByText('Correction applied. The original is superseded.').waitFor();
  await page.locator('#close-dialog').click();
  if(await page.locator('#native-settings-dialog').isVisible())await page.keyboard.press('Escape');
  const recovered=await adminPost(path);
  assert.ok(recovered.memories.some(m=>m.content==='Current synthetic choice'));
  assert.ok(!recovered.memories.some(m=>m.id===record.id&&m.lifecycle.status==='active'));
  const context=await page.evaluate(()=>window.lifestreamUserContext.read());
  const profile=(await adminPost('/api/admin/v1/people/me',{expectedActiveRevision:null,
    declarations:[{key:'communication.length',value:'Brief test replies',sensitivity:'personal'}],
    assistantScopes:[{assistantId,allowedKeys:['communication.length'],purposes:['conversation','personalization','mention'],
    audiences:['authenticatedSession']}]})).profile;
  assert.equal(profile.userId,identity.actorId);assert.equal(profile.sourceRefs[0],'administrative:'+context.context.actorId);
  await f.ready(page);
  const ready=await mount(page,assistantId,'desktop');assert.ok(ready.attached);
  await connected(page);
  assert.equal(active.get(page).sessionId,active.get(member).sessionId);
  await page.locator('#expand-activity').click();
  await clickActivityFullscreen(page);
  await page.locator('#fullscreen-return:visible').waitFor();
  await page.locator('[data-desktop-action=takeOver]:visible:enabled').click();await owned(page);
  await connected(member);
  assert.equal((await host.status()).runId,observed.runId);
  assert.equal((await status(member)).input,false);
  await f.capture('admin-desktop');
  const stage=await page.locator('#workspace-view iframe').boundingBox();
  assert.ok(stage.width>500&&stage.y+stage.height<=page.viewportSize().height,JSON.stringify(stage));
  await page.locator('#fullscreen-return').click();
  await page.waitForFunction(()=>!document.fullscreenElement&&window.lifestreamUserContext.read()?.impersonating===false);
  await page.waitForFunction(()=>!document.querySelector('iframe[data-desktop-viewer]'));
  await page.locator('#room-saved-timeline').getByText('Original owner chat',{exact:true}).waitFor();
  assert.equal((await host.status()).leaseId,null);
  const entries=(await adminPost('/api/auth/v1/user-context/audit?effectiveUserId='+identity.actorId+'&limit=100')).events;
  assert.ok(entries.some(e=>e.operation==='desktop.takeOver'&&e.outcome==='completed'&&e.actorId===context.context.actorId));
  assert.ok(entries.some(e=>e.operation.endsWith('.correction')&&e.actorId===context.context.actorId));
  assert.doesNotMatch(JSON.stringify(entries),/synthetic choice|Brief test replies|Assisting this member/);
  assert.deepEqual(f.errors,[]);
 }catch(error){
  t.diagnostic(JSON.stringify({errors:f.errors,status:await status(page),dialog:await page.locator('#dialog-status').textContent()}));
  await f.capture('admin-failed');throw error;
 }
});

test('displayed motion, typed inputs and decoded sound under an explicitly selected synthetic workload',
 {...live,skip:live.skip||!process.env.DESKTOP_MOTION_SECONDS,timeout:920000},async t=>{
 const duration=Number(process.env.DESKTOP_MOTION_SECONDS),inputCount=Number(process.env.DESKTOP_INPUT_COUNT??200);
 assert.ok(Number.isInteger(duration)&&duration>=5&&duration<=750);
 assert.ok(Number.isInteger(inputCount)&&inputCount>=1&&inputCount<=500);
 const {createBrowserQualification,meter}=await import(modulePath);
 const {instrumentViewer,samples,partialProgress,visibleCounter,collectMeasurement,initialPlaybackClock,outputMode,selectViewerOutput,packetIntervals,deliveryTimeline}=await import('./fixtures/desktop-measurement.mjs');
 const {pressurePlan,signalReport,speechTrial,observeChallenge}=await import('./fixtures/desktop-pressure.mjs');
 const plan=pressurePlan(process.env.DESKTOP_LOAD_PROFILE);
 const run=await createBrowserQualification(t);
 const presentation=plan.competing?{presentationPackages:await (await import('./fixtures/appearance-package.mjs')).appearances(t)}:{};
 const f=await workspaceBrowser(t,{edge:run.edge,server:{...presentation,desktop:run.desktop,conversationDeliverySchemaPlan:'conversation-delivery/1'}});
 const {page,assistantId}=f;
 await f.enter();await message(page,'Private loopback sample');
 const observers=[],turns=[],concurrent=[],stalls=[];
 let nextTick=performance.now()+25;
 const pulse=setInterval(()=>{
  const now=performance.now();
  if(now-nextTick>80){stalls.push({at:Date.now(),ms:Math.round(now-nextTick)});if(stalls.length>80)stalls.shift();}
  nextTick=now+25;
 },25);
 t.after(()=>clearInterval(pulse));
 let challenged=0;
 const competition=plan.competing?await (await import('./fixtures/desktop-pressure.mjs')).competingWork(f):null;
 if(competition)t.after(()=>competition.close());
 const speech=plan.voice?await speechTrial(f,{directory:process.env.DESKTOP_SPEECH_DIRECTORY,
  digest:process.env.DESKTOP_SPEECH_DIGEST}):null;
 let second;
 if(plan.slow){
  second=await page.context().newPage();
  second.setDefaultTimeout(15000);
  await second.route('**/*',r=>r.request().url().startsWith(f.origin+'/')?r.continue():r.abort());
  await f.enter(second);await page.bringToFront();
 }
 const {playbackProbe}=await import('./fixtures/desktop-playback-clock.mjs');
 const selectedOutput=outputMode(process.env.DESKTOP_QUALIFICATION_OUTPUT);
 await page.addInitScript(selectViewerOutput,selectedOutput);
 await page.addInitScript(instrumentViewer,playbackProbe);
 const tracePackets=process.env.DESKTOP_TIMING_DIAGNOSTICS==='1';
 const arrivals=tracePackets?packetIntervals():null;
 const challenges=[];
 if(tracePackets)await page.addInitScript(packetIntervals,true);
 const context=await page.evaluate(()=>window.lifestreamUserContext.read().context);
 const {host}=await run.provision({...context,assistantId},false,true);
 const timing=await meter(host);
 if(arrivals){
  const media=host.media.bind(host);
  t.mock.method(host,'media',async(surface,role)=>{
   const stream=await media(surface,role);
   if(role==='primary')stream.on('message',(data,binary)=>{
    if(binary&&Buffer.isBuffer(data))arrivals.recordBinary(data,Date.now());
   });
   return stream;
  });
 }
 const load=[];
 let bytes=0,recording=false,packets={};
 const calls=[];
 for(const name of ['input','renew','fence']){
  const send=host[name].bind(host);
  t.mock.method(host,name,async(...args)=>{
   const at=Date.now();
   let success=false;
   try{const result=await send(...args);success=true;return result;}
   finally{
    const elapsed=Date.now()-at;
    calls.push({name,elapsed,success,at});
    if(calls.length>40)calls.shift();
   }
  });
 }
 const outputPath=process.env.DESKTOP_MEASUREMENT_OUTPUT;
 const checkpoint=outputPath?await (await import('node:fs/promises')).open(outputPath+'.progress.ndjson','wx',0o600):null;
 if(checkpoint)t.after(()=>checkpoint.close());
 page.on('console',entry=>{if(['warning','error'].includes(entry.type())&&/audio|opus|decoder|buffer|playback/i.test(entry.text()))
  t.diagnostic(entry.text().split('http')[0].slice(0,150));});
 page.on('websocket',socket=>{
  if(new URL(socket.url()).pathname.endsWith('/stream'))socket.on('framereceived',({payload})=>{
   if(recording){
    bytes+=Buffer.byteLength(payload);
    if(Buffer.isBuffer(payload))packets[payload[0]]=(packets[payload[0]]??0)+1;
   }
  });
 });
 try{
  const ready=await mount(page,assistantId,'browser');assert.ok(ready.attached,ready.reason);
  await connected(page);
  const session=active.get(page).sessions[0];
  t.diagnostic('Offered '+session.capabilities.join(', '));
  const command=page.locator('.desktop-task');
  await command.getByText('Start a browser task').click();
  await command.getByRole('button',{name:'Allow task'}).click();
  await command.getByText(/Ask the Assistant in chat/).waitFor();
  const initial=await task(page,'inspect');
  const result=await task(page,'step',{taskId:initial.activity.taskId,expectedRevision:initial.activity.observation.revision,
    action:{operation:'navigate',url:initial.origins[0]+'/motion'}});
  assert.equal(result.status,'completed',result.reason);
  if(session.capabilities.includes('observeAudio')){
   await page.locator('[data-desktop-action=sound]:visible:enabled').click();
   await page.getByRole('button',{name:'Mute',exact:true}).waitFor();
   await connected(page);
  }
  await page.locator('[data-desktop-action=takeOver]:visible:enabled').click();
  await owned(page);
  const input=page.frameLocator('iframe[data-desktop-viewer]').locator('#viewer-input');
  await input.focus();
  // Ask the pinned client for its local per-second decoder measurements.
  // The broker continues filtering the native stats subscription request.
  await input.evaluate(()=>window.postMessage({type:'statsOpen',open:true},location.origin));
  const calibration=await timing.calibrate();
  const info=()=>input.evaluate(node=>{
   const data=node.ownerDocument.defaultView.motionMeter;
   return {presented:node.ownerDocument.body.dataset.presented,method:data?.method,count:data?.markers.length,
    audio:node.ownerDocument.body.dataset.audio,monitors:data?.connections?.length,errors:data?.errors,
    shapes:[...node.ownerDocument.querySelectorAll('video,canvas,audio')].map(el=>[el.id,el.tagName,el.width,el.height,el.videoWidth,el.videoHeight,el.muted,el.paused])};
  });
  // Start the synthetic output with one unscored, independently visible
  // key. The approved decoder can stay dormant while the page is silent.
  await input.evaluate(async node=>{
   const data=node.ownerDocument.defaultView.motionMeter,end=performance.now()+8000;
   while(data.markers.length<2){
    if(performance.now()>=end)throw Error('The motion source is not visible.');
    await new Promise(resolve=>setTimeout(resolve,25));
   }
  });
  await page.keyboard.press('q');
  const {ready:calibrated,waitedMs}=await input.evaluate(initialPlaybackClock);
  t.diagnostic(JSON.stringify([calibration,await info(),{calibrated,waitedMs}]));
  // Keep recording the independent video metrics if sound never starts.
  // Require the actual clock before the full ten-minute timed window.
  await page.waitForTimeout(2500);
  await f.capture('meter');
  await displayedDesktop(page,t);
  const visibleStart=await visibleCounter(page);
  assert.equal(visibleStart,1,'The initial optical counter must be visible in the actual viewer.');
  load.push(await timing.sample());
  const lease=(await host.status()).leaseId;
  assert.ok(lease);
  const slowObserver=async()=>{
   if(!observers.length){
    const ready=await mount(second,assistantId,'browser');assert.ok(ready.attached,ready.reason);
   }else await second.locator('[data-desktop-action=attach]:visible:enabled').click();
   await connected(second);
   const old=await status(second);assert.equal(old.input,false);
   const id=await second.locator('iframe[data-desktop-viewer]').getAttribute('data-desktop-viewer');
   const then=Date.now();
   run.network.slow(id);
   await second.waitForFunction(()=>!document.querySelector('iframe[data-desktop-viewer]')&&
    document.querySelector('[data-media=off]'),null,{timeout:12000});
   const result=await status(second);
   const kept=lease===(await host.status()).leaseId&&await input.isVisible();
   observers.push({ms:Date.now()-then,kept,input:result.input,frames:result.frames});
  };
  const challenge=async()=>{
   if(plan.slow)await slowObserver();
   if(speech){
    const turn=await speech.turn();
    turns.push(turn);
    if(turns.length<3)t.diagnostic(JSON.stringify({foreground:turn}));
   }
  };
  await competition?.begin();
  const started=Date.now();
  recording=true;
  const target=duration*1000;
  for(let n=0;n<inputCount;n++){
   const due=started+Math.round(n*(target-1400)/inputCount);
   const left=due-Date.now();
   if(left>0)await page.waitForTimeout(left);
   if((plan.slow&&n%20===0&&due<started+target-12500)||speech){
    challenged++;
    // The viewer must remain independent of each competing action.
    // Propagate every failure even if the action finishes between inputs.
    if(tracePackets){
     const entry={input:n+1,begin:Date.now()};
     challenges.push(entry);
     concurrent.push(observeChallenge(n+1,challenge).finally(()=>{entry.end=Date.now();}));
    }else concurrent.push(observeChallenge(n+1,challenge));
   }
   if(n%5===1)load.push(await timing.sample());
   if(n%10===0)assert.ok(await input.isVisible(),'The original control lease must remain current.');
   await page.keyboard.press('q');
   if(checkpoint&&n%5===4){
    const current=await input.evaluate(partialProgress,started);
    await checkpoint.appendFile(JSON.stringify({partial:true,condition:plan.name,...current,
     calls:calls.slice(-8),bytes,load:load.at(-1)})+'\n');
   }
   if(n%25===24)t.diagnostic('Inputs delivered to viewer '+(n+1)+' · '+JSON.stringify(await info()));
  }
  if(started+target>Date.now())await page.waitForTimeout(started+target-Date.now());
  const ended=Date.now();recording=false;
  const atWindowEnd=(await host.status()).leaseId===lease;
  const resources=await competition?.finish();
  const attempts=await Promise.all(concurrent);
  const pressureErrors=attempts.filter(row=>row.outcome!=='completed');
  const condition=signalReport(plan.name,run.network.report(),observers,turns,challenged,resources);
  condition.attempts=attempts;
  if(pressureErrors.length)condition.issues.push('challengeFailed');
  t.diagnostic(JSON.stringify({network:condition.network,observers:observers.length,
    challenges:challenged,speech:turns.length,issues:condition.issues}));
  // Flush already-rendered level windows while retaining the same end time.
  await page.waitForTimeout(250);
  await displayedDesktop(page,t);
  const visibleEnd=await visibleCounter(page);
  const raw=await collectMeasurement(input);
  load.push(await timing.sample());
  const after=await timing.calibrate();
  const decoded={...samples(raw,calibration,started,ended),visibleStart,visibleEnd};
  const timeline=arrivals?deliveryTimeline({started,ended,source:arrivals.report,
   viewer:raw.arrivals,keys:raw.keys,challenges,stalls,blocks:raw.blocks,gaps:decoded.gapWindows}):null;
  decoded.clockDiagnostics.readyBeforeWindow=calibrated;
  decoded.clockDiagnostics.initialWaitMs=waitedMs;
  if(!calibrated)decoded.clockErrors++;
  const {frames,inputs,keyToSourceMs,sourceToViewerMs,skew,decodeMs,frameDecodeMs,gapWindows,dropWindows,signals,...summary}=decoded;
  const stats=values=>{
   const sorted=values.slice().sort((a,b)=>a-b);
   return {count:sorted.length,p50:sorted[Math.ceil(.5*sorted.length)-1],p95:sorted[Math.ceil(.95*sorted.length)-1],max:sorted.at(-1)};
  };
  t.diagnostic(JSON.stringify({summary,unmatchedAudio:signals?.unmatchedAudio,unmatchedVideo:signals?.unmatchedVideo,
   gapWindows:gapWindows.slice(0,4),decodeMs:stats(decodeMs),frame:stats(frames),input:stats(inputs),keyToSource:stats(keyToSourceMs),sourceToViewer:stats(sourceToViewerMs),skew:stats(skew),
   elapsed:ended-started,bytes,packets,after,load:load.at(-1)}));
  condition.control={atWindowEnd,afterCollection:(await host.status()).leaseId===lease};
  if(process.env.DESKTOP_MEASUREMENT_OUTPUT){
   const {writeFile}=await import('node:fs/promises');
   await writeFile(process.env.DESKTOP_MEASUREMENT_OUTPUT,JSON.stringify({started,ended,bytes,packets,calibration,after,
     ...(timeline?{deliveryTimeline:timeline}:{}),
     profile:plan.name,selectedOutput,condition,stalls,recordingDigest:speech?process.env.DESKTOP_SPEECH_DIGEST:null,platform:process.platform,architecture:process.arch,
     version:page.context().browser().version(),inputTarget:inputCount,
     image:process.env.DESKTOP_QUALIFICATION_IMAGE,capabilities:session.capabilities,load,decoded}),{mode:0o600,flag:'wx'});
  }
  if(pressureErrors.length)throw Error('Concurrent attempts failed for '+JSON.stringify(pressureErrors));
  if(tracePackets){
   for(const leg of [timeline.source,timeline.viewer]){
    assert.ok(leg?.audio.packets>0&&leg?.video.packets>0,'Missing native audio or video packet observations');
    assert.equal(leg.invalidTimes,0,'Packet observation clock was not monotonic');
   }
  }
  assert.equal(visibleEnd,inputCount+1,'The final optical counter must be visible in the actual viewer.');
  assert.deepEqual(condition.issues,[]);
  assert.equal(condition.control.atWindowEnd,true,'The original input lease was lost during the measurement.');
  assert.equal(condition.control.afterCollection,true,'Input was withdrawn while collecting the report.');
  assert.equal((await host.status()).leaseId,lease,'Input was withdrawn while storing the report.');
  assert.ok(frames.length>0,'No visible source markers decoded.');
  assert.equal(inputs.length,inputCount,'Every physical effect must return a visible input counter.');
  assert.deepEqual(decoded.connections.map(c=>c.output),[selectedOutput],'The selected desktop output was not observed.');
  assert.equal(decoded.clockErrors,0,'The playback clock is incomplete');
  assert.equal(decoded.soundClock,'outputTimestamp','The playback observer did not attach');
  assert.ok(decoded.observations>0,'No signal observed at the audio output.');
  assert.deepEqual(f.errors,[]);
 }catch(error){
  const screen=await status(page).catch(()=>null);
  const health=await host.status().catch(()=>null);
  const failure={partial:true,failed:true,at:Date.now(),condition:plan.name,screen:screen?.state,
    stalls,turns,delivered:observers.length,
    bytes,load:load.at(-1),calls,frames:screen?.frames,neutral:health?.neutral,lease:!!health?.leaseId,
    recovery:health?.recoveryRequired,health:health?.health};
  await checkpoint?.appendFile(JSON.stringify(failure)+'\n');
  t.diagnostic(JSON.stringify({...failure,calls:calls.slice(-5),turns:turns.slice(-2),stalls:stalls.slice(-6)}));throw error;
 }
 finally{try{await speech?.close();}finally{await timing.close();}}
});


test('real viewer handles blocked sound, decoder loss and a cut media proxy without a stuck owner',live,async t=>{
 const {createBrowserQualification}=await import(modulePath);
 const run=await createBrowserQualification(t);
 const f=await workspaceBrowser(t,{edge:run.edge,server:{desktop:run.desktop,conversationDeliverySchemaPlan:'conversation-delivery/1'}});
 const {page,assistantId}=f;
 await f.enter();await message(page,'Before the interrupted connection');
 const context=await page.evaluate(()=>window.lifestreamUserContext.read().context);
 const {host}=await run.provision({...context,assistantId},false,true);
 let stream=null,inputs=0;
 const media=host.media.bind(host),original=host.input.bind(host),streams=[],clients=[],before=performance.now();
 const now=()=>Math.round(performance.now()-before);
 page.on('websocket',peer=>{
  if(!new URL(peer.url()).pathname.endsWith('/stream'))return;
  const status={at:now(),video:0};
  clients.push(status);
  peer.on('framereceived',({payload})=>{
   if(Buffer.isBuffer(payload)&&[3,4].includes(payload[0]))status.video++;
  });
  peer.on('close',()=>{status.closed=now();});
 });
 t.mock.method(host,'media',async(...args)=>{
  const info={mode:args[1],at:now(),video:0};
  streams.push(info);
  stream=await media(...args);
  stream.on('message',(bytes,binary)=>{
   if(binary&&[3,4].includes(bytes[0]))info.video++;
  });
  stream.on('close',code=>{info.closed=now();info.code=code;});
  return stream;
 });
 t.mock.method(host,'input',async(...args)=>{const reply=await original(...args);inputs++;return reply;});
 await page.addInitScript(()=>{
  if(location.pathname.startsWith('/api/runtime/v1/desktop-viewers/'))
   Object.defineProperty(window,'AudioWorklet',{value:undefined});
 });
 const iframe=page.locator('iframe[data-desktop-viewer]');
 const empty=()=>iframe.waitFor({state:'detached',timeout:8000});
 const control=name=>page.locator('[data-desktop-action='+name+']:visible:enabled');
 try{
  const first=await mount(page,assistantId,'browser');assert.ok(first.attached);
  await connected(page);
  await control('sound').click();
  await page.getByText(/Sound is unavailable in this browser/).waitFor();
  await connected(page);
  const firstId=await iframe.getAttribute('data-desktop-viewer');
  assert.equal((await host.status()).leaseId,null);
  // Reach the production media error handler on the real native element.
  await page.frameLocator('iframe[data-desktop-viewer]').locator('#videoStream')
   .evaluate(video=>video.dispatchEvent(new Event('error')));
  await empty();assert.equal(inputs,0);
  await control('attach').click();await connected(page);
  const next=await iframe.getAttribute('data-desktop-viewer');assert.notEqual(next,firstId);
  assert.equal((await status(page)).input,false);
  await control('takeOver').click();await owned(page);
  await page.frameLocator('iframe[data-desktop-viewer]').locator('#viewer-input').focus();
  await page.keyboard.down('Shift');
  for(let i=0;i<80&&!inputs;i++)await page.waitForTimeout(10);
  assert.equal(inputs,1);assert.ok((await host.status()).leaseId);
  stream.terminate();
  await empty();
  const detached=await status(page);
  assert.equal(detached.input,false);
  assert.notEqual(detached.state,'humanControlledActive');
  await page.keyboard.up('Shift');
  let stopped=await host.status();
  for(let i=0;i<120&&(!stopped.neutral||stopped.leaseId);i++){
   await page.waitForTimeout(25);stopped=await host.status();
  }
  assert.equal(stopped.leaseId,null);assert.equal(stopped.neutral,true);
  assert.equal(stopped.recoveryRequired,false);
  await control('refresh').click();await stateIs(page,'paused');
  await control('attach').click();await connected(page);
  assert.notEqual(await iframe.getAttribute('data-desktop-viewer'),next);
  assert.equal((await status(page)).input,false);assert.equal(inputs,1);
  // Change only the reported storage health of this disposable host.
  // The actual event stream, dashboard and private media remain in use.
  const finalView=await iframe.getAttribute('data-desktop-viewer');
  const readHealth=host.status.bind(host);
  let writable=false;
  const fault=t.mock.method(host,'status',async(...args)=>{
   const actual=await readHealth(...args);
   if(writable)return actual;
   return {...actual,health:{...actual.health,saveStorage:'unavailable',reasonCodes:['storageUnavailable']}};
  });
  try{
   const warning=page.getByText(/Workspace storage is unavailable/);
   await warning.waitFor({timeout:12000});
   assert.equal(await control('takeOver').count(),0);
   assert.equal(await page.getByText('Start a browser task',{exact:true}).count(),0);
   assert.equal(await iframe.getAttribute('data-desktop-viewer'),finalView);
   assert.equal((await status(page)).input,false);assert.equal(inputs,1);
   await f.capture('desktop-storage-loss');
   writable=true;
   await warning.waitFor({state:'hidden',timeout:12000});
   await control('takeOver').waitFor({timeout:12000});
   assert.equal((await status(page)).input,false);assert.equal(inputs,1);
   assert.equal(await iframe.getAttribute('data-desktop-viewer'),finalView);
   assert.equal((await host.status()).leaseId,null);
  }finally{fault.mock.restore();}
  await page.locator('#tab-assistant').click();
  await message(page,'After the interrupted connection');
  assert.deepEqual(f.errors,[]);
 }catch(error){t.diagnostic(JSON.stringify({status:await status(page),inputs,errors:f.errors.length,streams,clients}));throw error;}
});

// Only inference is scripted. All actions below must be generated through
// the chat tool loop using a preceding observation. No test step calls the
// host driver directly, and only the signed-in user can approve a form.
for(const surface of ['browser','desktop'])test('Daily chat controls the visible '+surface+' with the admitted tool and checks its result',live,async t=>{
 const {createBrowserQualification}=await import(modulePath);
 const run=await createBrowserQualification(t);
 const f=await workspaceBrowser(t,{edge:run.edge,server:{desktop:run.desktop,conversationDeliverySchemaPlan:'conversation-delivery/1'}});
 const {page,assistantId}=f;
 const browser=surface==='browser',name=browser?'use_assistant_browser':'use_assistant_computer';
 await f.enter();await message(page,'Starting a private workspace check');
 const context=await page.evaluate(()=>window.lifestreamUserContext.read().context);
 const {host}=await run.provision({...context,assistantId},!browser);
 const controls=page.locator('.desktop-task');
 const previous=f.app.providers.inference;
 const turns=[],toolSteps=[],issues=[];
 const marker=()=>task(page,'inspect');
 let instruction,retired;
 try{
  const ready=await mount(page,assistantId,surface);assert.ok(ready.attached,ready.reason);
  await connected(page);await displayedDesktop(page,t);
  await controls.locator('summary').click();
  const origin=browser?await controls.getByLabel('Approved site').inputValue():null;
  await controls.getByRole('button',{name:'Allow task'}).click();
  await controls.getByText(/Ask the Assistant in chat/).waitFor();
  const initial=await marker();
  assert.equal(initial.activity.state,'active');
  const activeTask=initial.activity.taskId;
  f.app.providers.inference={async *generate(request,providerContext){
   const input=request.sections?.find(s=>s.kind==='userInput')?.content;
   if(!instruction||!input?.includes(instruction.prompt)){
    if(input?.includes('Chat after task'))retired=!request.assistantUiTools?.includes(name);
    yield* previous.generate(request,providerContext);return;
   }
   const steps=request.assistantUiHistory??[];
   try{
    const last=steps.at(-1);
    if(last?.result?.startsWith('Error:'))throw Error('action refused');
    const data=last?JSON.parse(last.result):undefined;
    if(data?.view){
     assert.equal(data.status,'completed');assert.equal(data.source,'untrustedWorkspaceData');
     assert.equal(data.view.application,browser?'browser':'editor');
     if(browser)for(const field of data.view.page.targets)assert.equal('text'in field,false);
    }
    if(instruction.actions.length===steps.length){
     if(data?.status==='needsHumanApproval')assert.equal(request.assistantUiTools?.length,0);
     instruction.verify(data);
     turns.push(instruction.prompt);
     yield {kind:'text',text:instruction.reply};
    }else{
     assert.deepEqual(request.assistantUiTools,[name]);
     assert.equal(request.personalListTool,undefined);
     const action=instruction.actions[steps.length](data?.view);
     toolSteps.push(action.operation);
     yield {kind:'assistantUiRequest',assistantUi:{name,id:'step_'+steps.length,
       args:{action,expectedRevision:data?.view.revision??0}}};
    }
   }catch(error){
    issues.push({at:steps.length,code:error.name,reason:error.message==='action refused'?'refused':'unexpected result'});
    yield {kind:'text',text:'The check could not be completed.'};
   }
   yield {kind:'done'};
  }};
  const ask=async(prompt,actions,verify,reply)=>{
   instruction={prompt,actions,verify,reply};
   const request=page.waitForRequest(r=>r.url().endsWith('/api/runtime/v1/messages')&&r.method()==='POST');
   await page.locator('#room-message:enabled').fill(prompt);
   await page.locator('#room-send:enabled').click();
   const body=(await request).postDataJSON();
   const timeline=page.locator('#room-saved-timeline');
   await timeline.getByText(reply,{exact:true}).or(timeline.getByText('The check could not be completed.',{exact:true})).first().waitFor({timeout:22000});
   assert.deepEqual(issues,[]);
   assert.equal(turns.at(-1),prompt);assert.ok(body.requestId);
   const state=await marker();
   assert.equal(state.activity?.taskId,activeTask);
   assert.equal(state.activity.stepsRemaining,initial.activity.stepsRemaining-toolSteps.length);
   await connected(page);
   instruction=undefined;
   return {body,activity:state.activity};
  };
  const receipt=body=>page.evaluate(async({conversationId,requestId})=>{
   const {unifiedDesktopConsumerPins:pins}=await import('/daily/owners/unified-desktop-contracts.js');
   const result=await window.lifestreamAuth.request('/api/runtime/v1/conversations',{
    producerPin:pins['conversation-delivery'],request:{schemaVersion:'1.0.0',operation:'lookupSubmission',
      operationId:crypto.randomUUID(),payload:{conversationId,requestId}}
   },true,{headers:{'x-lifestream-user-context':window.lifestreamUserContext.read().contextRef}});
   return {effect:result.result.effect,state:result.result.state};
  },{conversationId:body.conversationId,requestId:body.requestId});
  const observe=()=>({operation:'observe'});
  if(browser){
   const target=(view,kind)=>view.page.targets.find(item=>item.kind===kind).targetId;
   const first=await ask('Open a second inventory tab and prepare a walnut note.',[
    observe,
    ()=>({operation:'openTab',url:origin+'/'}),
    view=>{assert.equal(view.tabs.length,2);assert.match(view.page.text,/Walnut/);return {operation:'activate',targetId:target(view,'link')};},
    view=>({operation:'fill',targetId:target(view,'field'),text:'Prepared by chat'})
   ],data=>assert.match(data.view.page.title,/Walnut/),'The note is ready for review.');
   assert.equal(first.activity.observation.page.targets.find(item=>item.kind==='field').text,'Prepared by chat');
   const held=await ask('Request approval for that note.',[
    observe,view=>({operation:'activate',targetId:target(view,'submit')})
   ],data=>assert.equal(data.status,'needsHumanApproval'),'Please check the page before submitting.');
   assert.equal(held.activity.state,'awaitingApproval');
   assert.deepEqual(await receipt(held.body),{effect:'none',state:'completed'});
   assert.deepEqual(await receipt(first.body),{effect:'none',state:'completed'});
   const approve=controls.getByRole('button',{name:'Approve submission'});
   await approve.waitFor();assert.equal(await host.countFixtureEffects(),0);
   await f.capture('chat-browser-approval');
   await approve.click();await controls.getByText(/Action confirmed/).waitFor();
   const result=await marker();
   assert.equal(result.activity.effect.status,'committed');
   assert.match(result.activity.observation.page.text,/Recorded/);
   assert.equal(await host.countFixtureEffects(),1);
   assert.deepEqual(toolSteps,['observe','openTab','activate','fill','observe','activate']);
  }else{
   const note='Storage check complete.',file='Inventory.txt';
   const saved=await ask('Write a note and save it in this workspace.',[
    observe,()=>({operation:'type',text:note}),view=>{
     assert.equal(view.window.text,note);
     return {operation:'save',file};
    },view=>{assert.equal(view.window.dirty,false);assert.equal(view.window.name,file);return {operation:'close',targetId:view.window.id};}
   ],data=>assert.equal(data.view.window,null),'The note was saved and closed.');
   assert.equal(saved.activity.effect.status,'committed');
   assert.deepEqual(await receipt(saved.body),{effect:'committed',state:'completed'});
   const opened=await ask('Open the note again to check the saved copy.',[
    observe,()=>({operation:'launch',application:'editor'}),()=>({operation:'openFile',file})
   ],data=>{assert.equal(data.view.window.text,note);assert.equal(data.view.window.dirty,false);},'I reopened the saved note.');
   assert.equal(opened.activity.observation.window.name,file);
   assert.deepEqual(await receipt(opened.body),{effect:'none',state:'completed'});
   assert.equal(opened.activity.observation.window.text,note);
   assert.deepEqual(toolSteps,['observe','type','save','close','observe','launch','openFile']);
   await f.capture('chat-editor-reopened');
  }
  await controls.getByRole('button',{name:'End task'}).click();
  await stateIs(page,'paused');
  assert.equal((await host.status()).leaseId,null);
  assert.equal(turns.length,2);assert.deepEqual(f.errors,[]);
  await message(page,'Chat after task');
  assert.equal(retired,true,'The old tool must not follow the user into ordinary chat.');
 }catch(error){
  t.diagnostic(JSON.stringify({surface,completed:turns.length,toolSteps,issues,state:(await status(page).catch(()=>null))?.state,
    errors:f.errors.map(()=>true)}));
  await f.capture('chat-'+surface+'-failed');throw error;
 }finally{f.app.providers.inference=previous;}
});

test('an interrupted desktop sound owner leaves the picture and control current and reconnects only on request',live,async t=>{
 const {createBrowserQualification}=await import(modulePath);
 const run=await createBrowserQualification(t);
 const f=await workspaceBrowser(t,{edge:run.edge,server:{desktop:run.desktop}});
 const {page,assistantId}=f;
 await f.enter();await message(page,'Checking the sound control');
 const actor=await page.evaluate(()=>window.lifestreamUserContext.read().context);
 const {host}=await run.provision({...actor,assistantId},false,true);
 // Observe only the worklet created by the signed-in disposable viewer.
 // Never select a real device, request input or inspect decoded samples.
 await page.addInitScript(()=>{
  if(!location.pathname.startsWith('/api/runtime/v1/desktop-viewers/'))return;
  const Native=window.AudioWorkletNode;
  window.AudioWorkletNode=class extends Native{
   constructor(context,name,options){
    super(context,name,options);
    if(name!=='audio-frame-processor')return;
    const tracker=window.playbackTest={context,connected:false};
    const connect=this.connect.bind(this),disconnect=this.disconnect.bind(this);
    this.connect=(...args)=>{const result=connect(...args);tracker.connected=true;return result;};
    this.disconnect=(...args)=>{const result=disconnect(...args);tracker.connected=false;return result;};
   }
  };
 });
 const viewer=page.locator('iframe[data-desktop-viewer]'),video=page.frameLocator('iframe[data-desktop-viewer]').locator('#videoStream');
 const control=name=>page.locator('[data-desktop-action='+name+']:visible:enabled');
 const ready=()=>video.evaluate(async node=>{
  const win=node.ownerDocument.defaultView,deadline=performance.now()+8000;
  while(!win.playbackTest?.connected||win.playbackTest.context.state!=='running'){
   if(performance.now()>deadline)throw Error('The approved playback owner was unavailable.');
   await new Promise(resolve=>setTimeout(resolve,50));
  }
 });
 assert.ok((await mount(page,assistantId,'browser')).attached);
 await connected(page);
 assert.equal(await video.evaluate(node=>!!node.ownerDocument.defaultView.playbackTest),false);
 // The engine opens its primary decoder only after the source emits.
 // Start a repeating synthetic tone on the isolated page with an explicit
 // human control grant, then relinquish input before asking for audio.
 const commands=page.locator('.desktop-task');
 await commands.getByText('Start a browser task').click();
 await commands.getByRole('button',{name:'Allow task'}).click();
 await stateIs(page,'assistantControlled');
 const entry=await task(page,'inspect');
 const motion=await task(page,'step',{taskId:entry.activity.taskId,expectedRevision:entry.activity.observation.revision,
   action:{operation:'navigate',url:entry.origins[0]+'/motion'}});
 assert.equal(motion.status,'completed',motion.reason);
 await control('takeOver').click();await owned(page);
 await page.frameLocator('iframe[data-desktop-viewer]').locator('#viewer-input').focus();
 await page.keyboard.press('q');
 const {visibleCounter}=await import('./fixtures/desktop-measurement.mjs');
 const confirmBy=Date.now()+4500;
 while(await visibleCounter(page)!==1){
  assert.ok(Date.now()<confirmBy,'The source must be running before the interruption.');
  await page.waitForTimeout(75);
 }
 await page.keyboard.press('Escape');await stateIs(page,'paused');
 await connected(page);
 assert.equal((await host.status()).leaseId,null);
 await control('sound').click();await page.getByRole('button',{name:'Mute',exact:true}).waitFor();
 await connected(page);await ready();
 await control('takeOver').click();await owned(page);
 const original=await viewer.getAttribute('data-desktop-viewer'),lease=(await host.status()).leaseId;
 assert.ok(lease);
 // Vary only the estimate in this isolated context. No device is selected.
 const latency=seconds=>video.evaluate((node,seconds)=>{
  const {context}=node.ownerDocument.defaultView.playbackTest;
  Object.defineProperty(context,'outputLatency',{value:seconds,configurable:true});
  context.dispatchEvent(new Event('sinkchange'));
 },seconds);
 const warningDelay=page.getByText(/Sound may lag behind/);
 await latency(.17);await warningDelay.waitFor();
 await latency(.02);await warningDelay.waitFor({state:'hidden'});
 await latency(.2);await warningDelay.waitFor();
 assert.equal((await host.status()).leaseId,lease);await owned(page);
 await video.evaluate(node=>node.ownerDocument.defaultView.playbackTest.context.suspend());
 const warning=page.getByText(/Sound was interrupted/);
 await warning.waitFor();
 await video.evaluate(async node=>{
  const {context}=node.ownerDocument.defaultView.playbackTest;
  if(context.state==='suspended')await context.resume();
 });
 assert.equal(await video.evaluate(node=>node.ownerDocument.defaultView.playbackTest.connected),false);
 await connected(page);await owned(page);
 assert.equal((await host.status()).leaseId,lease);
 assert.equal(await viewer.getAttribute('data-desktop-viewer'),original);
 await control('pause').click();await stateIs(page,'paused');
 await control('sound').click();await connected(page);
 await warning.waitFor({state:'hidden'});
 assert.notEqual(await viewer.getAttribute('data-desktop-viewer'),original);
 assert.equal((await status(page)).input,false);
 assert.equal(await video.evaluate(node=>!!node.ownerDocument.defaultView.playbackTest),false);
 await control('sound').click();await connected(page);await ready();
 assert.equal((await host.status()).leaseId,null);
 assert.deepEqual(f.errors,[]);
});

test('Refresh recovers a revoked selection after a delayed task stop without opening another viewer',live,async t=>{
 const {createBrowserQualification}=await import(modulePath);
 const run=await createBrowserQualification(t);
 const f=await workspaceBrowser(t,{edge:run.edge,server:{desktop:run.desktop,conversationDeliverySchemaPlan:'conversation-delivery/1'}});
 const {page,assistantId}=f;
 await f.enter();await message(page,'A private editor task');
 const context=await page.evaluate(()=>window.lifestreamUserContext.read().context);
 const {host}=await run.provision({...context,assistantId});
 assert.equal((await mount(page,assistantId,'desktop')).attached,true);
 await connected(page);
 const commands=page.locator('.desktop-task');
 await commands.getByText('Start an editor task').click();
 await commands.getByRole('button',{name:'Allow task'}).click();
 await commands.getByText(/Ask the Assistant in chat/).waitFor();
 const input=page.locator('#room-message');
 await input.fill('Keep my draft');
 const release=Promise.withResolvers(),completed=Promise.withResolvers();
 let stops=0,attachments=0;
 page.on('request',r=>{if(r.url().endsWith('/connect')&&r.method()==='POST')attachments++;});
 await page.route('**/api/runtime/v1/desktop-sessions/*/tasks',async route=>{
  if(route.request().postDataJSON()?.request?.operation!=='stop')return route.fallback();
  stops++;
  const response=await route.fetch();
  await release.promise;
  try{await route.fulfill({response});completed.resolve(await response.json());}
  catch(error){completed.reject(error);}
 });
 try{
  await commands.getByRole('button',{name:'End task'}).click();
  // The event withdrawing the previous lease arrives before the HTTP response.
  await stateIs(page,'protected');
  assert.equal((await status(page)).frames,0);
  assert.equal((await status(page)).input,false);
 }finally{release.resolve();}
 const receipt=await completed.promise;
 assert.equal(receipt.result.status,'completed');
 assert.equal(receipt.result.activity.state,'ended');
 const hostState=await host.status();
 assert.equal(hostState.neutral,true);
 assert.equal(hostState.leaseId,null);
 await page.locator('[data-desktop-action=refresh]:visible:enabled').click();
 await page.locator('[data-desktop-action=attach]:visible:enabled').waitFor();
 await stateIs(page,'paused');
 assert.equal(attachments,0);
 assert.equal((await status(page)).frames,0);
 assert.equal((await status(page)).input,false);
 assert.equal(await input.inputValue(),'Keep my draft');
 await page.locator('[data-desktop-action=attach]:visible:enabled').click();
 await connected(page);
 assert.equal(attachments,1);
 assert.equal(stops,1);
 assert.equal((await status(page)).input,false);
 assert.equal((await host.status()).leaseId,null);
 assert.deepEqual(f.errors,[]);
});
