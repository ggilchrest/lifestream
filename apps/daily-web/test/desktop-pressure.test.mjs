import {test} from 'node:test';
import assert from 'node:assert/strict';
import {pressurePlan,signalReport,speechFrames} from './fixtures/desktop-pressure.mjs';

test('pressure runs bind an actual observer, constrained connection or independent speech workload',()=>{
 assert.equal(pressurePlan('loopback-baseline').voice,false);
 assert.throws(()=>pressurePlan('accepted'));
 const plain=signalReport('loopback-baseline',{limitedPeers:0},[],[],0);
 assert.deepEqual(plain.issues,[]);
 const constrained=signalReport('loopback-constrained',{limitedPeers:0},[],[],0);
 assert.ok(constrained.issues.includes('networkLoad'));
 const slow=signalReport('loopback-slow-observer',{limitedPeers:1,retiredPeers:1,attemptedBytes:23000,
   bytesPerSecond:1000},[{input:false,frames:0,kept:true,ms:3620}],[],1);
 assert.deepEqual(slow.issues,[]);
 for(const change of [{input:true},{frames:1},{kept:false},{ms:18000}]){
  const invalid=signalReport('loopback-slow-observer',slow.network,[{...slow.observers[0],...change}],[],1);
  assert.ok(invalid.issues.includes('observerIsolation'));
 }
 assert.ok(signalReport('loopback-slow-observer',slow.network,[],[],1).issues.includes('observerIsolation'));
 const speech={maxScheduledGapMs:250,samples:300,arrivalMs:30,renderMs:81,elapsedMs:245,expected:300,received:300};
 assert.ok(signalReport('loopback-foreground',plain.network,[],[speech],2).issues.includes('speechLoad'));
 for(const change of [{samples:0},{renderMs:NaN},{received:301},{elapsedMs:20}]){
  assert.ok(signalReport('loopback-foreground',plain.network,[],[{...speech,...change}],1)
    .issues.includes('speechLoad'));
 }
 const measured=signalReport('loopback-foreground',plain.network,[],[speech],1);
 assert.deepEqual(measured.issues,[]);
 assert.equal(measured.voice[0].renderMs,81);
 for(const maxScheduledGapMs of [null,undefined,NaN,-1,251]){
  const broken=signalReport('loopback-foreground',plain.network,[],[speech,{...speech,maxScheduledGapMs}],2);
  assert.ok(broken.issues.includes('foregroundGap'));
 }
});

test('fixture PCM frames are contiguous and complete, including the short last group',()=>{
 const source=Buffer.alloc(9620);
 for(let n=0;n<source.length;n++)source[n]=n%237;
 const packets=speechFrames(source,16000,1600);
 assert.deepEqual(packets.map(p=>p.sampleOffset),[0,1600,3200,4800]);
 assert.deepEqual(packets.map(p=>p.sampleCount),[1600,1600,1600,10]);
 assert.equal(new Set(packets.map(p=>p.frameId)).size,4);
 assert.ok(packets.every((p,i)=>p.sequence===i&&p.format.sampleRateHz===16000));
 assert.deepEqual(Buffer.concat(packets.map(p=>Buffer.from(p.dataBase64,'base64'))),source);
 for(const data of [Buffer.alloc(0),Buffer.alloc(7)])assert.throws(()=>speechFrames(data,16000,1600));
});


test('Daily starts with the documented 80 ms lead, keeps contiguous segments and recovers with 20 ms',async t=>{
 const {ConversationOutput}=await import('../owners/conversation-output.js');
 const times=[],ended=[],sent=[];
 const output=new ConversationOutput({onState(){},onComplete(){},onStopped(){}});
 output.socket={readyState:WebSocket.OPEN,send:data=>sent.push(JSON.parse(data))};
 output.audio={state:'running',currentTime:1,destination:{},
  createBuffer(_channels,n,rate){return {duration:n/rate,getChannelData:()=>new Float32Array(n)};},
  createBufferSource(){return {connect(){},disconnect(){},start:time=>times.push(time),stop(){},
   addEventListener(name,fn){if(name==='ended')ended.push(fn);}};}
 };
 t.after(()=>output.stop());
 const play=(segmentId,sequence=0)=>output.receive({type:'audio',interactionTraceId:'test',chunk:{segmentId,
   frame:{frameId:crypto.randomUUID(),format:{encoding:'pcm_s16le',sampleRateHz:48000,channels:1},
    sequence,sampleOffset:sequence*4800,sampleCount:4800,dataBase64:Buffer.alloc(9600,9).toString('base64')}}});
 output.beginReply('test');
 play('opening');
 output.audio.currentTime+=.02;play('opening',1);
 output.audio.currentTime+=.07;play('next');
 output.audio.currentTime=2;play('late');
 assert.deepEqual(times.map(t=>Math.round(t*1000)),[1080,1180,1280,2020]);
 output.stop();for(const f of ended)f();
 play('obsolete');assert.equal(times.length,4);
 assert.equal(sent.filter(x=>x.type==='playbackSettled').length,1);
 assert.equal(sent.find(x=>x.type==='playbackSettled').outcome,'stopped');
 output.beginReply('next');
 play('obsolete-again');
 output.receive({type:'stopPlayback',interactionTraceId:'test'});
 output.receive({type:'response',event:{interactionTraceId:'test',payload:{type:'terminal',state:'interrupted'}}});
 assert.equal(output.turn.trace,'next');assert.equal(output.turn.stopped,false);
 assert.equal(output.turn.samples,0);assert.equal(output.sources.size,0);assert.equal(times.length,4);
});


test('isolated foreground speech without a desktop stream',
 {skip:!process.env.DESKTOP_SPEECH_COUNT||!process.env.PLAYWRIGHT_MODULE,timeout:1000000},async t=>{
 const {speechTrial}=await import('./fixtures/desktop-pressure.mjs');
 const {workspaceBrowser}=await import('./fixtures/workspace-browser.mjs');
 const {writeFile}=await import('node:fs/promises');
 const count=Number(process.env.DESKTOP_SPEECH_COUNT),interval=Number(process.env.DESKTOP_SPEECH_INTERVAL??3000);
 assert.ok(Number.isInteger(count)&&count>0&&count<=300);
 assert.ok(Number.isInteger(interval)&&interval>=2000&&interval<=6000&&count*interval<=920000);
 const f=await workspaceBrowser(t,{server:{conversationDeliverySchemaPlan:'conversation-delivery/1'}});
 const digest=process.env.DESKTOP_SPEECH_DIGEST;
 const voice=await speechTrial(f,{directory:process.env.DESKTOP_SPEECH_DIRECTORY,digest});
 const started=Date.now(),turns=[];
 try{
  for(let i=0;i<count;i++){
   const wait=started+interval*i-Date.now();
   if(wait>0)await f.page.waitForTimeout(wait);
   turns.push(await voice.turn());
   if(i<2||(i+1)%25===0)t.diagnostic(JSON.stringify({i,...turns.at(-1)}));
  }
  const report=signalReport('loopback-foreground',{limitedPeers:0},[],turns,count);
  if(process.env.DESKTOP_SPEECH_REPORT)await writeFile(process.env.DESKTOP_SPEECH_REPORT,
   JSON.stringify({report,started,ended:Date.now(),digest,version:f.page.context().browser().version(),desktop:false}),
   {flag:'wx',mode:0o600});
  assert.deepEqual(report.issues,[]);
  assert.deepEqual(f.errors,[]);
 }finally{await voice.close();}
});

test('every competing attempt keeps its input number and a bounded reason without private errors',async()=>{
 const {observeChallenge,challengeHistory}=await import('./fixtures/desktop-pressure.mjs');
 const gate=Promise.withResolvers();
 const blocked=observeChallenge(1,()=>gate.promise);
 const overlap=await observeChallenge(2,async()=>{throw Error('Previous foreground reply has not settled.');});
 const original=await observeChallenge(3,()=>{throw Error('private page and exception details');});
 gate.resolve();
 const rows=[await blocked,overlap,original];
 assert.deepEqual(rows.map(x=>x.outcome),['completed','previousReplyActive','challengeFailed']);
 assert.doesNotMatch(JSON.stringify(rows),/private|exception/);
 const summary=challengeHistory(rows,3,3,1);
 assert.equal(summary.completed,1);
 assert.deepEqual(summary.failed.map(x=>x.input),[2,3]);
 for(const change of [{input:1},{input:4},{outcome:'unregistered'},{elapsedMs:-1},{message:'unexpected'}]){
  assert.equal(challengeHistory([rows[0],{...rows[1],...change},rows[2]],3,3,1),null);
 }
 assert.equal(challengeHistory(rows,3,3,3),null);
 assert.equal(challengeHistory(rows.slice(1),3,3,1),null);
});
