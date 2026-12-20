import test from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {Element,id} from './fixtures/daily-owners.mjs';
registerHooks({resolve(specifier,context,next){if(specifier.startsWith('/daily/owners/'))return next(new URL('../owners/'+specifier.slice('/daily/owners/'.length),import.meta.url).href,context);if(specifier.startsWith('/control/'))return next(new URL('../../control-web/'+specifier.slice('/control/'.length),import.meta.url).href,context);return next(specifier,context);}});
const {installDailyCurrentVoicePreview,currentVoiceComparisonText}=await import('../owners/current-voice-preview.js');
const {unifiedDesktopConsumerPins}=await import('../owners/unified-desktop-contracts.js');
const trusted={isTrusted:true};

test('preview exposes degraded controls through scheduled and completed local playback',async t=>{
 const f=fixture(t),base=response();
 const body=await base.text();f.hook(async()=>response({body:JSON.stringify({kind:'preAudio',degradedDimensions:['deliveryMode','pace','energy']})+'\n'+body}));
 assert.equal(await f.preview.onclick(trusted),true);assert.match(f.status.textContent,/not applied: delivery, pace, energy/);
 await f.sources[0].onended();assert.match(f.status.textContent,/not applied: delivery, pace, energy/);
});
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function response({bad=false,body}={}){const frame={sequence:0,sampleOffset:0,sampleCount:10,format:{encoding:'pcm_s16le',sampleRateHz:48000,channels:1},dataBase64:Buffer.alloc(20).toString('base64')};return new Response(body??[JSON.stringify({kind:'data',frame:{...frame,...(bad?{sampleOffset:9}:{})}}),JSON.stringify({kind:'terminal',outcome:'succeeded',outputSamples:10,frameCount:1})].join('\n')+'\n',{headers:{'x-lifestream-playback-trace':id(9),'x-lifestream-playback-expires':new Date(Date.now()+60000).toISOString()}});}
function fixture(t){
 const doc=new Element('document'),win=new EventTarget();doc.documentElement=new Element('html',doc);doc.documentElement.dataset.audienceProtected='false';doc.hidden=false;doc.createElement=tag=>new Element(tag,doc);const dialog=new Element('dialog',doc),anchor=new Element('section',doc);dialog.open=true;doc.append(doc.documentElement);doc.documentElement.append(dialog);dialog.append(anchor);
 const auth={mode:'local-password',session:{principalId:id(1),sessionId:id(2),csrfToken:'SYNTHETIC_CSRF'}};let envelope={producerPin:unifiedDesktopConsumerPins['effective-subject'],contextRef:id(8),impersonating:false,context:{schemaVersion:'1.0.0',actorId:id(1),effectiveUserId:id(1),authenticatedSessionId:id(2),installationId:id(3),authorityRevision:1,generation:0,issuedAt:'2026-10-22T00:00:00Z'}},phase='ready',epoch=1,hook=async()=>response(),resume;
 const controller={read:()=>envelope,readScopeState:()=>({phase,busy:false})};win.lifestreamAuth=auth;win.lifestreamUserContext=controller;const calls=[],settlements=[],sources=[],audios=[];
 win.AudioContext=class{state='suspended';destination={};constructor(){audios.push(this);}async resume(){if(resume)await resume;this.state='running';}async close(){this.state='closed';}createBuffer(_channels,samples){return {getChannelData:()=>new Float32Array(samples)};}createBufferSource(){const source={connect(){},disconnect(){},start(){this.started=true;},stop(){this.stopped=true;}};sources.push(source);return source;}};
 const originalFetch=globalThis.fetch;globalThis.fetch=async(path,options)=>{settlements.push({path,options,body:JSON.parse(options.body)});return {ok:true};};
 const owner=installDailyCurrentVoicePreview({anchor,targetAssistantId:id(4),targetProfileRevision:3,api:async(path,options)=>{calls.push({path,options});return hook(path,options);},capture:()=>({controller,session:auth.session,envelope,epoch}),isCurrentOwner:b=>b.epoch===epoch,authentication:auth,controller,dialog,document:doc,window:win});
 t.after(()=>{owner.dispose();globalThis.fetch=originalFetch;});const root=anchor.children[0],[,preview,stop,status]=root.children;
 return {doc,win,auth,dialog,anchor,owner,preview,stop,status,calls,settlements,sources,audios,hook(fn){hook=fn;},holdResume(p){resume=p;},change(){envelope={...envelope,context:{...envelope.context,generation:1}};},phase(v){phase=v;}};
}
test('current voice audition sends only fixed comparison and pinned Assistant, then confirms local completion without mutation authority',async t=>{
 const f=fixture(t);assert.equal(await f.preview.onclick({isTrusted:false}),false);assert.equal(f.calls.length,0);assert.equal(await f.preview.onclick(trusted),true);assert.equal(f.calls.length,1);assert.equal(f.calls[0].path,'/api/runtime/v1/tts');assert.equal(f.calls[0].options.responseType,'response');assert.deepEqual(JSON.parse(f.calls[0].options.body),{assistantId:id(4),expectedActiveRevision:3,text:currentVoiceComparisonText});assert.equal(f.sources[0].started,true);assert.match(f.status.textContent,/scheduled locally/);await f.sources[0].onended();assert.match(f.status.textContent,/finished locally.*No settings changed/);assert.equal(f.settlements.length,1);assert.deepEqual(f.settlements[0].body,{type:'playbackSettled',interactionTraceId:id(9),outcome:'completed',receivedSamples:10});assert.equal(f.settlements[0].options.headers['x-lifestream-user-context'],id(8));assert.equal(f.audios[0].state,'closed');assert.equal(f.preview.disabled,false);
});
test('Stop halts local output, closes AudioContext and settles once without late completion',async t=>{
 const f=fixture(t);await f.preview.onclick(trusted);const ended=f.sources[0].onended;f.stop.onclick(trusted);await tick();assert.equal(f.sources[0].stopped,true);assert.equal(f.audios[0].state,'closed');assert.equal(f.settlements.length,1);assert.equal(f.settlements[0].body.outcome,'stopped');await ended();assert.match(f.status.textContent,/stopped/);assert.equal(f.settlements.length,1);
});
test('scope retirement before late response settles stopped with no scheduling or stale status',async t=>{
 for(const event of ['lifestream-auth','lifestream-user-context','lifestream-audience','lifestream-shell-scope','lifestream-assistant','lifestream-session-context']){
  const f=fixture(t),hold=deferred();f.hook(()=>hold.promise);const play=f.preview.onclick(trusted);await tick();assert.equal(f.calls.length,1);f.win.dispatchEvent(new Event(event));hold.resolve(response());assert.equal(await play,false);assert.equal(f.sources.length,0);assert.equal(f.settlements.at(-1).body.outcome,'stopped');assert.match(f.status.textContent,/No voice preview/);f.owner.dispose();
 }
});
test('unannounced effective subject change during body read cannot schedule PCM',async t=>{
 const f=fixture(t);let stream;f.hook(async()=>response({body:new ReadableStream({start(c){stream=c;}})}));const play=f.preview.onclick(trusted);await tick();f.change();stream.enqueue(new TextEncoder().encode('{}\n'));assert.equal(await play,false);assert.equal(f.sources.length,0);assert.equal(f.settlements[0].body.outcome,'stopped');assert.equal(f.audios[0].state,'closed');
});
test('visibility, dialog close and disposal retire scheduled local output',async t=>{
 for(const kind of ['hidden','close','dispose']){const f=fixture(t);await f.preview.onclick(trusted);if(kind==='hidden'){f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));}else if(kind==='close'){f.dialog.open=false;f.dialog.dispatchEvent(new Event('close'));}else f.owner.dispose();await tick();assert.equal(f.sources[0].stopped,true);assert.equal(f.settlements[0].body.outcome,'stopped');assert.equal(f.audios[0].state,'closed');f.owner.dispose();}
});
test('stale AudioContext resume and rejected stream cannot emit playback or arbitrary error text',async t=>{
 const f=fixture(t),hold=deferred();f.holdResume(hold.promise);const play=f.preview.onclick(trusted);await tick();f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));hold.resolve();assert.equal(await play,false);assert.equal(f.calls.length,0);
 const bad=fixture(t);bad.hook(async()=>response({bad:true}));assert.equal(await bad.preview.onclick(trusted),false);assert.equal(bad.sources.length,0);assert.equal(bad.settlements[0].body.outcome,'stopped');bad.hook(async()=>{throw Error('PRIVATE SERVER SECRET');});await bad.preview.onclick(trusted);assert.doesNotMatch(bad.status.textContent,/PRIVATE/);
});
test('protected, impersonating, busy and disconnected owners cannot audition',async t=>{
 for(const kind of ['protected','busy','disconnected','impersonation']){const f=fixture(t);if(kind==='protected')f.doc.documentElement.dataset.audienceProtected='true';if(kind==='busy')f.phase('busy');if(kind==='disconnected'){f.anchor.remove();f.anchor.isConnected=false;}if(kind==='impersonation'){f.change();const read=f.win.lifestreamUserContext.read;f.win.lifestreamUserContext.read=()=>({...read(),impersonating:true});}assert.equal(await f.preview.onclick(trusted),false,kind);assert.equal(f.calls.length,0);f.owner.dispose();}
});
test('a separately owned preview retires this audition and settles stopped',async t=>{const f=fixture(t);await f.preview.onclick(trusted);f.win.dispatchEvent(new CustomEvent('lifestream-preview-start',{detail:Symbol('another-current-voice-owner')}));await tick();assert.equal(f.sources[0].stopped,true);assert.equal(f.settlements[0].body.outcome,'stopped');assert.equal(f.audios[0].state,'closed');});
