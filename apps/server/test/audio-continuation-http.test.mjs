// Actual HTTP/WS/Auth/private-session/currentness and host conversation preparation.
import test from 'node:test';
import assert from 'node:assert/strict';
import {rmSync,mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {fixture,wait,settle,auditFixtureRoot,isolatedAudit} from './fixtures/personal-phone-host.mjs';
const held=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
const captureWire=c=>{const packets=[];c.socket.on('message',raw=>{const value=JSON.parse(raw);if(['turnStarted','transcript','inputSettled'].includes(value.type))packets.push(raw.toString('utf8'));});return packets;};
const exportWire=(name,packets)=>{if(!process.env.ORDERED_WIRE_EXPORT_DIR)return;mkdirSync(process.env.ORDERED_WIRE_EXPORT_DIR,{recursive:true,mode:0o700});writeFileSync(join(process.env.ORDERED_WIRE_EXPORT_DIR,name),packets.join('\n')+'\n',{mode:0o600});};
const prefix='Earlier I was researching the Voynich Manuscript.';
const tail='What do you think?';
test('real personal-phone HTTP/WS owners preserve pending ASR across continuation and actual host context preparation',async()=>{
 const f=await fixture({endpointClass:'personalCompanion'}),gate=held(),requests=[];let c,calls=0;
 try{
  const retention=await f.request('/api/runtime/v1/conversation-retention',{assistantId:f.assistantId,schemaVersion:'1.0.0',operation:'set',expectedRevision:0,enabled:true,retention:'untilDeletion',bodyScope:'textAndTranscripts'});assert.equal(retention.status,200,await retention.clone().text());
  f.app.providers.stt={async*transcribe(_request,audio){const index=calls++;for await(const _ of audio){}if(index===0)await gate.promise;yield {kind:'data',payload:{type:'committed',text:index===0?prefix:tail}};yield {kind:'terminal',outcome:'succeeded'};}};
  f.app.providers.inference={async*generate(request){requests.push(request);yield {kind:'text',text:JSON.stringify({version:'voice-response/1'})+'\n'+JSON.stringify({channel:'speech',text:'A synthetic combined-context reply.'})+'\n'};yield {kind:'done'};}};
  c=await f.connect(f.owner.contextRef,{continuationMode:'ordered-v1'});await c.start();const wire=captureWire(c);const inputId=c.events.find(e=>e.type==='accepted').audioInputId;assert.equal(c.events.find(e=>e.type==='accepted').inputCapacity,3);
  c.turn();await wait(()=>calls===1);c.socket.send(JSON.stringify({type:'continueInput',audioInputId:inputId,afterCommitSequence:1}));c.turn();await wait(()=>c.events.filter(e=>e.type==='inputQueued').length===2);gate.resolve();await wait(()=>c.events.filter(e=>e.type==='inputSettled').length===2);
  const finals=c.events.filter(e=>e.type==='transcript');assert.deepEqual(finals.map(e=>[e.inputSequence,e.text]),[[1,prefix],[2,tail]]);
  assert.ok(requests.some(request=>JSON.stringify(request).includes('Voynich')&&JSON.stringify(request).includes(tail)),'Actual prepared inference context contains earlier prefix and current tail');
  const users=(await f.page()).filter(e=>e.speaker==='human');assert.deepEqual(users.map(e=>e.content.text),[prefix,tail]);const terminal=c.events.findLast(e=>e.event?.payload.type==='terminal');assert.equal(terminal.event.payload.state,'completed');
  c.socket.send(JSON.stringify({type:'playbackSettled',interactionTraceId:terminal.event.interactionTraceId,outcome:'completed',receivedSamples:c.events.filter(e=>e.type==='audio'&&e.interactionTraceId===terminal.event.interactionTraceId).reduce((n,e)=>n+e.chunk.frame.sampleCount,0)}));await settle();exportWire('candidate-server-success.jsonl',wire);
 }finally{gate.resolve();await f.close();}
});
test('real sign-out during pending ordered recognition and queued local input prevents transcript/context admission',async()=>{
 const f=await fixture({endpointClass:'personalCompanion'}),gate=held();let called=false,c;
 try{f.app.providers.stt={async*transcribe(){called=true;await gate.promise;yield {kind:'data',payload:{type:'committed',text:prefix}};yield {kind:'terminal',outcome:'succeeded'};}};
 c=await f.connect(f.owner.contextRef,{continuationMode:'ordered-v1',localTranscription:true});await c.start();c.turn();await wait(()=>called);arm(c,1);localCommit(c,tail);await wait(()=>c.events.filter(e=>e.type==='inputQueued').length===2);const signedOut=await f.request('/api/auth/v1/sign-out',{});assert.equal(signedOut.status,200);gate.resolve();await settle();assert.equal(c.events.some(e=>e.type==='transcript'),false);assert.equal(f.calls.inference,0);assert.equal(f.rows().length,0);
 }finally{gate.resolve();await f.close();}
});
test('actual queued empty first ASR settles false before successful second transcript',async()=>{
 const f=await fixture({endpointClass:'personalCompanion'}),gate=held();let calls=0,c;
 try{f.app.providers.stt={async*transcribe(_request,audio){const index=calls++;for await(const _ of audio){}if(index===0)await gate.promise;yield {kind:'data',payload:{type:'committed',text:index===0?'':tail}};yield {kind:'terminal',outcome:'succeeded'};}};
 c=await f.connect(f.owner.contextRef,{continuationMode:'ordered-v1'});await c.start();const wire=captureWire(c);c.turn();await wait(()=>calls===1);c.turn();await wait(()=>c.events.filter(e=>e.type==='inputQueued').length===2);gate.resolve();await wait(()=>c.events.filter(e=>e.type==='inputSettled').length===2);const settled=c.events.filter(e=>e.type==='inputSettled');assert.deepEqual(settled.map(e=>[e.inputSequence,e.transcriptCommitted]),[[1,false],[2,true]]);const final=c.events.find(e=>e.type==='transcript');assert.equal(final.inputSequence,2);assert.equal(final.state,'committed');assert.ok(c.events.indexOf(settled[0])<c.events.indexOf(final));const terminal=c.events.findLast(e=>e.event?.payload.type==='terminal');c.socket.send(JSON.stringify({type:'playbackSettled',interactionTraceId:terminal.event.interactionTraceId,outcome:'completed',receivedSamples:c.events.filter(e=>e.type==='audio'&&e.interactionTraceId===terminal.event.interactionTraceId).reduce((n,e)=>n+e.chunk.frame.sampleCount,0)}));await settle();exportWire('candidate-server-gap.jsonl',wire);
 }finally{gate.resolve();await f.close();}
});
const locals=c=>c.events.filter(e=>e.type==='transcript');
const settlements=c=>c.events.filter(e=>e.type==='inputSettled');
const audioInput=c=>c.events.find(e=>e.type==='accepted').audioInputId;
const localCommit=(c,text,patch={})=>c.socket.send(JSON.stringify({type:'commitTurn',audioInputId:audioInput(c),nextSequence:0,sampleCount:0,localTranscript:text,...patch}));
const arm=(c,sequence)=>c.socket.send(JSON.stringify({type:'continueInput',audioInputId:audioInput(c),afterCommitSequence:sequence}));
const assertOrdered=(c,expected)=>{
 assert.deepEqual(locals(c).map(e=>[e.inputSequence,e.transcriptRevision,e.state,e.text]),expected.map((text,i)=>[i+1,1,'committed',text]));
 assert.deepEqual(settlements(c).map(e=>[e.inputSequence,e.transcriptCommitted]),expected.map((_,i)=>[i+1,true]));
 for(let i=1;i<=expected.length;i++){
  const phases=['inputQueued','turnStarted','transcript','inputSettled'].map(type=>c.events.findIndex(e=>e.type===type&&e.inputSequence===i));
  assert.ok(phases[0]>=0&&phases.every((phase,index)=>index===0||phase>phases[index-1]),JSON.stringify(phases));
  assert.equal(c.events.find(e=>e.type==='turnStarted'&&e.inputSequence===i).interactionTraceId,locals(c)[i-1].interactionTraceId);
 }
};

test('authenticated ordered local success, repeated utterance, negotiated PCM fallback and forced PCM use one admission each',async()=>{
 const f=await fixture({endpointClass:'personalCompanion'});let c,forced;
 try{
  const retention=await f.request('/api/runtime/v1/conversation-retention',{assistantId:f.assistantId,schemaVersion:'1.0.0',operation:'set',expectedRevision:0,enabled:true,retention:'untilDeletion',bodyScope:'textAndTranscripts'});assert.equal(retention.status,200);
  c=await f.connect(f.owner.contextRef,{continuationMode:'ordered-v1',localTranscription:true});await c.start();assert.equal(c.events.find(e=>e.type==='accepted').localTranscription,true);
  for(let i=0;i<2;i++){arm(c,i);localCommit(c,tail);await wait(()=>settlements(c).length===i+1);await c.complete();assert.equal(f.calls.stt,0);}
  arm(c,2);c.turn();await wait(()=>settlements(c).length===3);await c.complete();assert.equal(f.calls.stt,1);
  assertOrdered(c,[tail,tail,'Controlled normal-route voice question']);
  // Zero accounting has no reusable frame sequence; after a commit no second
  // transcript may be admitted until a newly qualified continuation.
  localCommit(c,tail);await wait(()=>c.events.some(e=>e.problem?.code==='audio_commit_invalid'));assert.equal(c.events.find(e=>e.problem?.code==='audio_commit_invalid').acceptedInputsPreserved,true);assert.equal(locals(c).length,3);assert.equal(f.calls.inference,3);
  c.socket.close();await settle();
  forced=await f.connect(f.owner.contextRef,{continuationMode:'ordered-v1'});await forced.start();assert.equal(forced.events.find(e=>e.type==='accepted').localTranscription,undefined);forced.turn();await wait(()=>settlements(forced).length===1);await forced.complete();assertOrdered(forced,['Controlled normal-route voice question']);assert.equal(f.calls.stt,2);assert.equal(f.calls.inference,4);
  assert.deepEqual((await f.page()).filter(e=>e.speaker==='human').map(e=>e.content.text),[tail,tail,'Controlled normal-route voice question','Controlled normal-route voice question']);
 }finally{await f.close();}
});

test('authenticated ordered local backpressure retains exact retry and interruption does not duplicate committed history',async()=>{
 const f=await fixture({endpointClass:'personalCompanion'}),gate=held(),generation=held();let c,calls=0,generated=0;
 try{
  const retention=await f.request('/api/runtime/v1/conversation-retention',{assistantId:f.assistantId,schemaVersion:'1.0.0',operation:'set',expectedRevision:0,enabled:true,retention:'untilDeletion',bodyScope:'textAndTranscripts'});assert.equal(retention.status,200);
  f.app.providers.stt={async*transcribe(_request,audio){calls++;for await(const _ of audio){}await gate.promise;yield {kind:'data',payload:{type:'committed',text:prefix}};yield {kind:'terminal',outcome:'succeeded'};}};
  f.app.providers.inference={async*generate(_request,{signal}){generated++;await generation.promise;if(signal.aborted)return;yield {kind:'done'};}};
  c=await f.connect(f.owner.contextRef,{continuationMode:'ordered-v1',localTranscription:true});await c.start();c.turn();await wait(()=>calls===1);
  arm(c,1);localCommit(c,'Second local');await wait(()=>c.events.filter(e=>e.type==='inputQueued').length===2);
  arm(c,2);localCommit(c,'Third local');await wait(()=>c.events.filter(e=>e.type==='inputQueued').length===3);
  arm(c,3);localCommit(c,'Fourth local');await wait(()=>c.events.some(e=>e.type==='inputBackpressure'));assert.equal(c.events.filter(e=>e.type==='inputQueued').length,3);
  gate.resolve();await wait(()=>settlements(c).length>=1);localCommit(c,'Fourth local');await wait(()=>locals(c).length===4&&generated===1);
  const trace=locals(c)[3].interactionTraceId;c.socket.send(JSON.stringify({type:'interrupt',interactionTraceId:trace,reason:'Synthetic stop'}));await wait(()=>c.events.some(e=>e.type==='stopPlayback'&&e.interactionTraceId===trace));generation.resolve();await wait(()=>settlements(c).length===4);
  assertOrdered(c,[prefix,'Second local','Third local','Fourth local']);assert.equal(calls,1);assert.equal(generated,1);
  assert.equal(c.events.findLast(e=>e.event?.interactionTraceId===trace&&e.event.payload.type==='terminal').event.payload.state,'interrupted');
  localCommit(c,'Fourth local');await wait(()=>c.events.some(e=>e.problem?.code==='audio_commit_invalid'));assert.equal(locals(c).length,4);
  assert.deepEqual((await f.page()).filter(e=>e.speaker==='human').map(e=>e.content.text),[prefix,'Second local','Third local','Fourth local']);
 }finally{gate.resolve();generation.resolve();await f.close();}
});

test('authenticated ordered input rejects unnegotiated, mixed PCM and nonzero local accounting before any admission',async()=>{
 const f=await fixture({endpointClass:'personalCompanion'});
 try{
  for(const mode of ['unnegotiated','mixed','nonzero']){
   const c=await f.connect(f.owner.contextRef,{continuationMode:'ordered-v1',...(mode==='unnegotiated'?{}:{localTranscription:true})});await c.start();
   if(mode==='mixed')c.socket.send(JSON.stringify({type:'frame',audioInputId:audioInput(c),frame:{frameId:crypto.randomUUID(),sequence:0,format:{encoding:'pcm_s16le',sampleRateHz:16000,channels:1},sampleOffset:0,sampleCount:1,dataBase64:'AAA='}}));
   localCommit(c,tail,mode==='nonzero'?{nextSequence:1,sampleCount:1}:{});await wait(()=>c.events.some(e=>e.problem?.code==='audio_commit_invalid'));
   assert.equal(c.events.some(e=>e.type==='inputQueued'||e.type==='transcript'),false);c.socket.close();await settle();
  }
  assert.equal(f.calls.stt,0);assert.equal(f.calls.inference,0);assert.equal(f.rows().length,0);
  const retention=await f.request('/api/runtime/v1/conversation-retention',{assistantId:f.assistantId,schemaVersion:'1.0.0',operation:'set',expectedRevision:0,enabled:false,retention:'untilDeletion',bodyScope:'textAndTranscripts'});assert.equal(retention.status,200);
  const c=await f.connect(f.owner.contextRef,{continuationMode:'ordered-v1',localTranscription:true});await c.start();localCommit(c,tail);await wait(()=>settlements(c).length===1);await c.complete();assertOrdered(c,[tail]);assert.equal(f.calls.stt,0);assert.equal(f.rows().length,2);assert.ok(f.rows().every(r=>r.retained_text===null));
 }finally{await f.close();}
});

test.after(()=>{isolatedAudit.close();rmSync(auditFixtureRoot,{recursive:true,force:true});});
