import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {workspaceBrowser} from './fixtures/workspace-browser.mjs';
import {cameraFixture,attributedCamera} from '../../server/test/fixtures/conversation-vision.mjs';

const browser={skip:!process.env.PLAYWRIGHT_MODULE,timeout:60000};
async function open(t,options={}){
 const fixture=options.review?attributedCamera({manual:true}):cameraFixture();
 const f=await workspaceBrowser(t,options.disabled?{}:{server:fixture.server});
 const {page}=f;
 const vision=[];
 page.on('response',r=>{if(r.url().includes('/api/runtime/vision/'))vision.push([r.url().split('/').pop(),r.status()]);});
 await page.addInitScript(()=>{
  const demo=window.syntheticCamera={requests:[],streams:[],checks:0,permission:'granted',timestamp:true,wrongDevice:false,held:false};
  const permissions=new EventTarget();
  Object.defineProperty(permissions,'state',{get:()=>demo.permission});
  const original=navigator.permissions.query.bind(navigator.permissions);
  navigator.permissions.query=async request=>request.name==='camera'?permissions:original(request);
  demo.revoke=()=>{demo.permission='denied';permissions.dispatchEvent(new Event('change'));};
  // Never delegate video or audio acquisition to the OS in this fixture.
  const enumerateDevices=async()=>{demo.checks++;return [{kind:'videoinput',deviceId:'synthetic-canvas'}];};
  const getUserMedia=async options=>{
   demo.requests.push(options);
   if(options.audio!==false||options.video?.deviceId?.exact!=='synthetic-canvas')throw Error('Unexpected media request');
   if(demo.held)await new Promise(resolve=>demo.release=resolve);
   const canvas=document.createElement('canvas');canvas.width=192;canvas.height=128;
   const ctx=canvas.getContext('2d');ctx.fillStyle='#0b705a';ctx.fillRect(0,0,192,128);
   const stream=canvas.captureStream(2),track=stream.getVideoTracks()[0],original=track.getSettings.bind(track);
   track.getSettings=()=>({...original(),deviceId:demo.wrongDevice?'different':'synthetic-canvas',width:192,height:128});
   const handle=setInterval(()=>{if(track.readyState==='ended')clearInterval(handle);else ctx.fillRect(0,0,192,128);},100);
   demo.streams.push(stream);
   return stream;
  };
  // Recreating a native navigator wrapper cannot restore access to real devices.
  const devices=Object.assign(new EventTarget(),{enumerateDevices,getUserMedia});
  Object.defineProperty(navigator,'mediaDevices',{value:Object.freeze(devices)});
  const frame=HTMLVideoElement.prototype.requestVideoFrameCallback;
  HTMLVideoElement.prototype.requestVideoFrameCallback=function(cb){
   return frame.call(this,(time,metadata)=>cb(time,{...metadata,captureTime:demo.timestamp?performance.now():undefined}));
  };
 });
 await f.post('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',bindingKey:randomUUID()});
 await f.post('/api/runtime/v1/audience',{mode:'solo',seconds:300});
 let scope;
 if(options.review){
  const {relationships}=await f.post('/api/admin/v1/assistants/'+f.assistantId+'/relationships');
  scope={assistantId:f.assistantId,relationshipId:relationships[0].relationshipId};
  await f.post('/api/runtime/v1/memory',{...scope,enabled:true,expectedRevision:0});
  await f.post('/api/runtime/v1/memory',{...scope,enabled:true,expectedRevision:0,operation:'configureVisual',retentionMs:35*86400000});
 }
 await f.enter();
 const panel=page.locator('#conversation-camera');
 const show=async()=>{
  await page.getByRole('button',{name:'Conversation options'}).click();
  await page.getByRole('button',{name:'Camera for this chat',exact:true}).click();
  await panel.waitFor();
  try{await page.waitForFunction(()=>['off','unavailable'].includes(document.querySelector('#conversation-camera').dataset.phase),null,{timeout:4500});}
  catch{assert.fail(JSON.stringify({vision,errors:f.errors,phase:await panel.getAttribute('data-phase'),text:await panel.textContent()}));}
 };
 const enable=async()=>{
  const button=panel.locator('[data-enable]');
  assert.ok(await button.isVisible(),JSON.stringify({vision,text:await panel.textContent(),errors:f.errors}));
  await button.click();
 };
 const stop=async()=>panel.getByRole('button',{name:'Stop camera',exact:true}).click();
 const records=()=>page.evaluate(()=>({checks:window.syntheticCamera.checks,calls:window.syntheticCamera.requests.length,
  tracks:window.syntheticCamera.streams.flatMap(s=>s.getTracks().map(t=>t.readyState))}));
 return {...f,...fixture,panel,show,enable,stop,records,vision,scope};
}

test('Daily shows the approved camera before use, interprets generated pixels and stops locally before host withdrawal',browser,async t=>{
 const f=await open(t);
 await f.show();
 assert.deepEqual(await f.records(),{checks:0,calls:0,tracks:[]});
 assert.deepEqual(f.events,[]);
 assert.match(await f.panel.textContent(),/Sample camera/);
 await f.capture('camera-review');
 await f.enable();
 try{await f.page.waitForFunction(()=>document.querySelector('#conversation-camera').dataset.usable==='true',null,{timeout:6500});}
 catch{assert.fail(JSON.stringify({events:f.events,text:await f.panel.textContent(),records:await f.records(),vision:f.vision,errors:f.errors}));}
 assert.deepEqual(f.events.slice(0,2),['reserved','interpreted']);
 assert.equal(await f.panel.getByRole('button',{name:'Review observation'}).isVisible(),false);
 assert.ok(f.buffers.length&&f.buffers.every(b=>b.every(n=>n===0)));
 assert.deepEqual(await f.records(),{checks:1,calls:1,tracks:['live']});
 await f.capture('camera-active');
 await f.page.setViewportSize({width:375,height:740});
 await f.page.waitForFunction(()=>document.querySelector('.daily-shell')?.dataset.paneMode==='single'&&document.getElementById('room-message').getBoundingClientRect().bottom<=innerHeight);
 await f.page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))));
 await f.capture('camera-mobile');
 assert.equal(await f.panel.evaluate(node=>node.scrollWidth<=node.clientWidth),true);
 const waiting=Promise.withResolvers(),release=Promise.withResolvers();
 const stopped=f.page.waitForResponse(r=>r.url().endsWith('/camera')&&r.request().method()==='PUT');
 await f.page.route('**/vision/v1/**/camera',async route=>{waiting.resolve();await release.promise;await route.continue();});
 try{
  await f.stop();
  await waiting.promise;
  assert.deepEqual((await f.records()).tracks,['ended']);
  assert.match(await f.panel.textContent(),/Camera off/);
 }finally{release.resolve();}
 await stopped;
 assert.equal(f.events.at(-1),'released');
 assert.deepEqual(f.errors,[]);
});

test('an unconfigured browser leaves the ordinary chat usable without opening devices',browser,async t=>{
 const f=await open(t,{disabled:true});
 await f.show();
 assert.ok(!await f.panel.locator('[data-enable]').isVisible());
 assert.deepEqual(await f.records(),{checks:0,calls:0,tracks:[]});
 await f.panel.getByRole('button',{name:'Close camera controls'}).click();
 await f.page.locator('#room-message').fill('An ordinary typed question');
 assert.deepEqual(f.errors,[]);
});

test('Daily separates permission, source review and explicit enable, and disposes late capture',browser,async t=>{
 const f=await open(t);
 await f.show();
 f.source.revision++;
 await f.enable();
 await f.panel.getByText(/source changed/i).waitFor();
 assert.deepEqual(await f.records(),{checks:0,calls:0,tracks:[]});
 await f.show();
 await f.page.evaluate(()=>{window.syntheticCamera.permission='denied';});
 await f.enable();
 await f.panel.getByText(/allow this site/i).waitFor();
 assert.equal((await f.records()).calls,0);
 assert.deepEqual(f.events,[]);
 await f.page.evaluate(()=>{window.syntheticCamera.permission='granted';window.syntheticCamera.held=true;});
 await f.show();
 await f.enable();
 try{await f.page.waitForFunction(()=>!!window.syntheticCamera.release);}
 catch{assert.fail(JSON.stringify({stage:'waiting for permission',events:f.events,text:await f.panel.textContent(),records:await f.records(),vision:f.vision}));}
 assert.equal(await f.panel.getAttribute('data-phase'),'requesting');
 await f.stop();
 await f.page.evaluate(()=>window.syntheticCamera.release());
 await f.page.waitForFunction(()=>window.syntheticCamera.streams[0]?.getTracks()[0].readyState==='ended');
 assert.equal(await f.panel.getAttribute('data-phase'),'off');
 assert.ok(!f.events.includes('interpreted'));
 assert.deepEqual(f.errors,[]);
});

test('revocation stops real browser media tracks during a held interpretation and cannot re-enable on return',browser,async t=>{
 const f=await open(t);
 const hold=f.control.hold={started:Promise.withResolvers(),gate:Promise.withResolvers()};
 try{
  await f.show();
  await f.enable();
  try{await f.page.waitForFunction(()=>document.querySelector('#conversation-camera').dataset.interpreting==='true');}
  catch{assert.fail(JSON.stringify({stage:'before revocation',events:f.events,text:await f.panel.textContent(),records:await f.records(),vision:f.vision}));}
  await hold.started.promise;
  assert.equal(await f.panel.getAttribute('data-usable'),'false');
  await f.page.evaluate(()=>window.syntheticCamera.revoke());
  await f.page.waitForFunction(()=>document.querySelector('#conversation-camera').dataset.phase==='off');
  assert.deepEqual((await f.records()).tracks,['ended']);
 }finally{hold.gate.resolve();}
 await f.page.evaluate(()=>{window.syntheticCamera.permission='granted';window.dispatchEvent(new Event('online'));});
 assert.equal((await f.records()).calls,1);
 assert.equal(await f.panel.getAttribute('data-usable'),'false');
 assert.deepEqual(f.errors,[]);
});
test('camera mismatch or unavailable capture time cannot submit raw frames',browser,async t=>{
 const f=await open(t);
 for(const scenario of ['wrongDevice','missingTime']){
  await f.show();
  await f.page.evaluate(mode=>{window.syntheticCamera.wrongDevice=mode==='wrongDevice';window.syntheticCamera.timestamp=mode!=='missingTime';},scenario);
  await f.enable();
  await f.panel.getByText(scenario==='wrongDevice'?/does not match/i:/capture time/i).waitFor();
  assert.ok((await f.records()).tracks.every(state=>state==='ended'));
  assert.ok(!f.vision.some(([name])=>name==='batches'));
  assert.ok(!f.events.includes('interpreted'));
 }
 assert.deepEqual(f.errors,[]);
});
test('Daily displays one scoped observation and confirms it without supplying an identity, assessment or new camera grant',browser,async t=>{
 const f=await open(t,{review:true});
 const submitted=[];
 f.page.on('request',request=>{if(request.url().endsWith('/subject'))submitted.push(request.postDataJSON());});
 await f.page.setViewportSize({width:375,height:740});
 await f.show();await f.enable();
 await f.panel.getByRole('button',{name:'Review observation'}).click();
 const confirm=f.panel.getByRole('button',{name:'This observation is about me'});
 await confirm.waitFor();
 assert.match(await f.panel.textContent(),/generated sample/);
 assert.match(await f.panel.textContent(),/New uploads paused/);
 assert.equal(await f.panel.getByRole('button',{name:'Stop camera'}).isVisible(),true);
 await f.capture('subject-mobile');
 await confirm.click();
 await f.panel.getByText(/Memory processing is pending/).waitFor();
 let history;
 for(let i=0;i<25;i++){
  history=await f.post('/api/runtime/v1/memory?'+new URLSearchParams(f.scope));
  if(history.visual.episodes.length)break;
  await new Promise(resolve=>setTimeout(resolve,70));
 }
 assert.equal(history.visual.episodes.length,1,JSON.stringify(history.visual.intakeReceipts));
 assert.equal(history.visual.episodes[0].episode.observations[0].subject.binding,'userConfirmed');
 assert.equal((await f.records()).calls,1);
 assert.deepEqual(submitted.map(input=>input.operation),['review','confirm']);
 assert.deepEqual(Object.keys(submitted[1]).sort(),['assistantId','observationId','operation','reviewId','schemaVersion','sourceRevision']);
 await f.stop();
 assert.deepEqual((await f.records()).tracks,['ended']);
 assert.doesNotMatch(await f.panel.textContent(),/generated sample/);
 assert.deepEqual(f.errors,[]);
});
test('Daily withdraws a pending subject review immediately on loss of the camera',browser,async t=>{
 const f=await open(t,{review:true});
 await f.show();await f.enable();
 await f.panel.getByRole('button',{name:'Review observation'}).click();
 await f.panel.getByRole('button',{name:'This observation is about me'}).waitFor();
 await f.page.evaluate(()=>window.syntheticCamera.revoke());
 await f.page.waitForFunction(()=>document.querySelector('#conversation-camera').dataset.phase==='off');
 assert.doesNotMatch(await f.panel.textContent(),/generated sample/);
 assert.equal((await f.post('/api/runtime/v1/memory?'+new URLSearchParams(f.scope))).visual.episodes.length,0);
 assert.deepEqual(f.errors,[]);
});

test('a delayed clock challenge releases the reservation without asking for capture or retrying automatically',browser,async t=>{
 const f=await open(t);
 await f.show();
 let attempts=0;
 await f.page.route('**/camera',async route=>{
  const request=route.request();
  if(request.method()==='PUT'&&request.postDataJSON()?.action==='enable'){
   attempts++;
   // Cross the real 250 ms uncertainty limit before the command reaches the host.
   await new Promise(resolve=>setTimeout(resolve,360));
  }
  await route.continue();
 });
 const reply=f.page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/camera')&&r.request().method()==='PUT');
 await f.enable();
 const response=await reply;
 assert.equal(response.status(),422);
 const {code}=await response.json();
 assert.equal(code,'clock_uncertain');
 await f.page.waitForFunction(()=>document.querySelector('#conversation-camera').dataset.phase==='off');
 assert.equal(await f.panel.getAttribute('data-usable'),'false');
 assert.deepEqual(f.events,['reserved','released']);
 assert.equal(attempts,1);
 assert.deepEqual(await f.records(),{checks:1,calls:0,tracks:[]});
 await f.panel.getByText(/could not confirm camera timing/i).waitFor({timeout:3000});
 await f.panel.getByRole('button',{name:'Check again',exact:true}).click();
 await f.panel.getByRole('button',{name:'Enable camera',exact:true}).waitFor();
 assert.equal(attempts,1);assert.equal((await f.records()).calls,0);
 assert.deepEqual(f.errors,[]);
});
