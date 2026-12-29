import {execFileSync} from 'node:child_process';
import {cpus,platform,release} from 'node:os';
import {randomUUID} from 'node:crypto';
import {appendFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {Worker,workerData,isMainThread,parentPort} from 'node:worker_threads';
import {once} from 'node:events';
import {benchmarkVisualConversation,percentile,visualPerformanceConditions as conditions} from '../packages/performance/src/benchmark.ts';
import {UnderstandingWorkCoordinator} from '../packages/runtime/dist/understanding/coordinator.js';
import {localVision,startUtterance} from './visual-local-audio.mjs';
import {geometricProvider} from './visual-fixture-adapter.mjs';
import {readSamples,lines} from './visual-speech-samples.mjs';
import {localPlayback} from './visual-local-playback.mjs';
import {loadFrozenMedia,sha} from './visual-media-freeze.mjs';
import {freshDirectory,save} from './visual-local-fixtures.mjs';

const check=(ok,reason)=>{if(!ok)throw Error(reason);};
const git=(...args)=>execFileSync('git',args,{cwd:fileURLToPath(new URL('..',import.meta.url)),encoding:'utf8'}).trim();
const now=()=>performance.now();
const distribution=values=>values.length?{count:values.length,p50:percentile(values,50),p95:percentile(values,95),max:Math.max(...values)}:null;

async function pressureWorker(){
 const {Database,VisualMemoryRepository,loadMigrations,loadVisualAppearanceMigrations}=await import('../packages/storage-sqlite/dist/index.js');
 const {visualOwner,visualEpisode}=await import('../packages/storage-sqlite/test/fixtures/visual-episode.ts');
 const db=new Database({path:':memory:',migrations:loadVisualAppearanceMigrations(loadMigrations())});
 db.migrate();
 let at=Date.now()-1000000;
 const repo=new VisualMemoryRepository(db,()=>at),owner=visualOwner(),policy=repo.configure(owner,true,0,30*86400000);
 for(let n=0;n<64;n++){
  const {episode,admission}=visualEpisode(owner,policy,at);
  check(repo.admit(owner,episode,admission).state==='retained','memory setup');
  at+=100;
 }
 const counters=new Int32Array(workerData);
 let timer;
 const tick=()=>{
  if(!Atomics.load(counters,0))return;
  at=Date.now();
  const window=repo.retainedWindow(owner,true,at-30*86400000,at);
  check(window.complete&&window.episodes.length===64,'incomplete concurrent history');
  Atomics.add(counters,1,1);
 };
 parentPort.on('message',value=>{
  if(value==='begin'){clearInterval(timer);tick();timer=setInterval(tick,15);parentPort.postMessage('began');}
  if(value==='end'){clearInterval(timer);parentPort.postMessage('ended');}
  if(value==='close'){clearInterval(timer);db.close();parentPort.close();}
 });
 parentPort.postMessage('ready');
}

async function pressure(){
 const counters=new Int32Array(new SharedArrayBuffer(8));
 const worker=new Worker(new URL(import.meta.url),{workerData:counters.buffer});
 await once(worker,'message');
 let error;worker.on('error',e=>{error=e;});
 const message=async value=>{
  if(error)throw error;
  const response=once(worker,'message',{signal:AbortSignal.timeout(5000)});
  worker.postMessage(value);
  await response;
 };
 return {count:()=>Atomics.load(counters,1),
  async begin(){Atomics.store(counters,0,1);await message('begin');},
  async end(){Atomics.store(counters,0,0);await message('end');},
  async close(){if(error){await worker.terminate();throw error;}const done=once(worker,'exit');worker.postMessage('close');await done;}
 };
}
const standard=()=>({preparedStartedAt:null,preparedCompletedAt:null,firstAudioAt:null,firstAudioKind:'none',bargeInDetectedAt:null,audibleStoppedAt:null,underruns:0,duplicateAudioOwners:0,visualBatches:[]});
function setup(condition){
 const coordinator=new UnderstandingWorkCoordinator({pressureAllowsWork:()=>true});
 const provider=geometricProvider();
 // A newly isolated, deliberately unresponsive port per timeout trial.
 // It cannot be silently reused once the host quarantines it.
 if(condition==='hung')provider.interpret=async()=>new Promise(()=>{});
 const vision=localVision({provider,enabled:condition!=='disabled',idle:()=>coordinator.isIdle(),...(condition==='hung'?{limits:{deadlineMs:100}}:{})});
 return {vision,coordinator,renew:now()+18000,last:-Infinity};
}
async function trial(context,condition,temperature,pairId,iteration,assets,recordings,playback,pressure,interrupt){
 const {vision,coordinator}=context;
 const trial={pairId,temperature,status:'failed',turnCommittedAt:now(),...standard()};
 const detail={condition,trial,interrupt,pressureScans:0};
 let audio,release,occupied,background;
 try{
  if(condition!=='disabled'&&now()-context.last<1010)await wait(1011-(now()-context.last));
  if(condition!=='disabled'&&now()>=context.renew){vision.authorize();context.renew=now()+18000;}
  if(condition==='saturated'){
   const held=Promise.withResolvers();release=held.resolve;
   occupied=coordinator.run({key:'pressure-'+randomUUID(),current:()=>true,admitOnce:()=>true,deadlineAt:Date.now()+5000,
    steps:[async signal=>{await held.promise;return !signal.aborted;}],publish:()=>true,sharedInference:false});
   check(!coordinator.isIdle(),'missing optional contention');
  }
  const before=pressure.count();
  if(condition==='optionalMemory')await pressure.begin();
  audio=await startUtterance(vision,{text:lines.prompt,recordings,playback,interrupt});
  await audio.feed(Infinity);
  if(condition!=='disabled'){
   const variant=condition==='sceneChanging'?['v00','v03','v05','v06','v11','v12'][iteration%6]:'v00';
   const bytes=Buffer.from(assets.get(variant)),capturedAt=now();
   context.last=capturedAt;
   const batch={batchId:randomUUID(),capturedAt,admitted:false,usableAt:null,outcome:'failed'};
   trial.visualBatches.push(batch);
   background=vision.batch([{bytes,at:capturedAt}]).then(reply=>{
    batch.batchId=reply.requestId;batch.admitted=true;
    if(reply.result.status==='complete'&&vision.host.contextAvailability(vision.actor,vision.expected)){
     batch.usableAt=now();batch.outcome='usable';
    }else batch.outcome=reply.result.status==='timedOut'?'timedOut':reply.result.status==='cancelled'?'dropped':'failed';
   },error=>{batch.outcome=error.reason==='foreground_priority'?'deferred':'failed';});
   // Never await a perception result in the ordinary turn path. Yield only
   // the current scheduling turn so a worker may actually enter its port.
   await new Promise(resolve=>setImmediate(resolve));
  }
  const foreground=coordinator.foregroundStarted();
  release?.();
  let measured;
  try{
   trial.turnCommittedAt=now();
   measured=await audio.commit();
  }finally{foreground();}
  const {marks,played}=measured;
  trial.turnCommittedAt=marks.commit;
  trial.preparedStartedAt=marks.preparedStart;trial.preparedCompletedAt=marks.preparedEnd;
  trial.firstAudioAt=played.firstAudioAt;trial.firstAudioKind='requestedSpeech';
  trial.underruns=played.underruns;trial.duplicateAudioOwners=played.duplicateOwners;
  trial.bargeInDetectedAt=marks.barge??null;trial.audibleStoppedAt=played.stoppedAt;
  detail.traceId=measured.turnId;detail.selection=measured.selected.reason;detail.marks=marks;
  detail.render=played;detail.sectionDigest=measured.final.finalized.conversationSectionDigest;
  await background;
  if(condition==='optionalMemory'){
   detail.pressureScans=pressure.count()-before;
   check(detail.pressureScans>0,'no concurrent memory work');
  }
  if(condition!=='disabled')check(trial.visualBatches[0].outcome===(condition==='saturated'?'deferred':condition==='hung'?'timedOut':'usable'),'unexpected visual disposition');
  // Cancellation wipes the owned bytes before returning a timeout. A
  // non-cooperating port retains its slot for the additional bounded grace.
  // Measure its retirement separately; it is not added to speech latency.
  if(condition==='hung'){
   const stop=now()+120;
   while(vision.host.resourceUsage().rawBytes&&now()<stop)await wait(5);
   detail.retiredAfterCaptureMs=now()-trial.visualBatches[0].capturedAt;
   detail.adapterQuarantined=!vision.host.capabilities(vision.actor,['1.0.0']).available;
   check(detail.adapterQuarantined,'hung adapter not quarantined');
  }
  check(vision.host.resourceUsage().rawBytes===0,'unreleased frame storage');
  trial.status=interrupt?'cancelled':'completed';
 }catch(error){
  detail.failure=String(error.message).slice(0,320);
  if(error.renderFailure){
   detail.renderFailure=error.renderFailure;
   trial.underruns=error.renderFailure.blocks?.length??0;
   trial.duplicateAudioOwners=Number(error.renderFailure.kind==='duplicateOwner');
  }
 }finally{
  audio?.close();release?.();if(occupied)await occupied;
  if(condition==='optionalMemory')await pressure.end();
 }
 return detail;
}

export async function collect(directory,pairs=200,bargePairs=200){
 check([pairs,bargePairs].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=220)&&pairs>0,'invalid pair count');
 const {VISION_DATA,VISION_REGISTRATION_SHA256,VISION_SAMPLES,VISION_RECORDINGS_SHA256}=process.env;
 const media=await loadFrozenMedia(VISION_DATA,VISION_REGISTRATION_SHA256);
 const recordings=await readSamples(VISION_SAMPLES,VISION_RECORDINGS_SHA256);
 const output=await freshDirectory(directory),trace=join(output,'attempts.ndjson');
 const assets=new Map();
 for(const [name,id] of Object.entries(media.driver.graders[0].key))assets.set(name,await media.load(id));
 const revision=git('rev-parse','HEAD'),provider=geometricProvider();
 const settings={profile:'software-waveform/2',pairs,bargePairs,seed:90,heldDeadlineMs:100,
  speech:VISION_RECORDINGS_SHA256,media:VISION_REGISTRATION_SHA256,
  pacing:'one camera submission per trial, rotate conditions, never less than 1 s per continuing lease',
  barge:'separate companion turns, start interrupt 110 ms after observed requested speech',
  cold:'first session of each profile. Browser and recordings initialized. Not OS cold.',
  pressure:'separate in-memory SQLite worker repeatedly reading a complete 64-source retained window',
  instructions:'A deliberate hung adapter is isolated per trial. No automatic retry or replacement in an active session.'};
 const sources={};
 for(const name of ['visual-performance-local','visual-local-audio','visual-local-playback','visual-fixture-adapter','visual-speech-samples']){
  sources[name]=sha(await readFile(new URL('./'+name+'.mjs',import.meta.url)));
 }
 const playback=await localPlayback();
 const sessions=new Map(),runs=Object.fromEntries(conditions.map(c=>[c,[]])),stops=Object.fromEntries(conditions.map(c=>[c,[]]));
 let load,failures=0,attempts=0;
 const environment={hardware:cpus()[0].model,os:platform()+' '+release(),powerMode:'current, uncontrolled; concurrent local work',
  network:'local process and isolated browser IPC',sourceRevision:revision,speechProviderRevision:'local-phrase/1 '+VISION_RECORDINGS_SHA256,
  perceptionProviderRevision:provider.id+'/'+provider.version,configurationDigest:sha(JSON.stringify([settings,sources,playback.info])),clockMappingRevision:'node-monotonic-receipt+sink-cursor/4',evidence:'fixture',seed:90};
 try{
  load=await pressure();
  await save(join(output,'run.json'),{settings,sources,environment,playback:playback.info,started:new Date().toISOString()});
  for(const interrupt of [false,true]){
   const total=interrupt?bargePairs:pairs;
   for(let i=interrupt?1:0;i<=total;i++){
    const temperature=i?'warm':'cold',pairId=(interrupt?'interruption-':'pair-')+i;
    for(let k=0;k<conditions.length;k++){
     const condition=conditions[(k+i+settings.seed)%conditions.length];
     let context=sessions.get(condition);
     if(!context){
      context=setup(condition);
      if(condition!=='hung')sessions.set(condition,context);
     }
     const result=await trial(context,condition,temperature,pairId,i,assets,recordings,playback,load,interrupt);
     if(condition==='hung')context.vision.close();
     if(result.failure)failures++;
     attempts++;
     if(interrupt)stops[condition].push(result.trial);else runs[condition].push(result.trial);
     await appendFile(trace,JSON.stringify(result)+'\n',{mode:0o600});
     if(result.failure)console.error(JSON.stringify({condition,pairId,failure:result.failure}));
    }
    if(!i||i%10===0||i===total)console.log(JSON.stringify({interrupt,pair:i,total,attempts,failures}));
    // Preserve every failed trial and finish the full registered inventory.
   }
  }
  const report=benchmarkVisualConversation(environment,runs,stops);
  const fullyMatched=runs.disabled.filter(t=>t.temperature==='warm'&&conditions.every(key=>runs[key].some(r=>r.pairId===t.pairId&&r.status==='completed'))).length;
  const interrupts=Object.fromEntries(conditions.map(condition=>{
   const trials=stops[condition],values=trials.filter(t=>t.status==='cancelled'&&t.audibleStoppedAt!==null&&t.bargeInDetectedAt!==null).map(t=>t.audibleStoppedAt-t.bargeInDetectedAt);
   return [condition,{attempts:trials.length,measured:distribution(values),unaccounted:trials.length-values.length}];
  }));
  const unchanged=Object.entries(sources).every(([name,value])=>git('hash-object','scripts/'+name+'.mjs')===git('rev-parse',revision+':scripts/'+name+'.mjs')&&!!value);
  await save(join(output,'measurements.json'),{environment,runs,interruptions:stops});
  await save(join(output,'report.json'),{report,interrupts,failures,attempts,fullyMatched,unchanged,rawDigest:sha(await readFile(trace)),
   evidence:'Muted software render only. Companion interruptions are separate from completed turns. No natural speech, speaker, model, native endpoint or production claim.'});
  check(unchanged,'source changed during measurement');
  if(failures||report.status==='failedObjectives'||Object.values(interrupts).some(r=>r.unaccounted||r.measured?.p50>150||r.measured?.p95>250))process.exitCode=2;
  return {status:report.status,attempts,failures};
 }finally{
  for(const context of sessions.values())context.vision.close();
  for(const bytes of assets.values())bytes.fill(0);
  try{await load?.close();}finally{await playback.close();}
 }
}
if(!isMainThread)await pressureWorker();
else if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
 console.log(JSON.stringify(await collect(process.argv[2],Number(process.argv[3]??200),Number(process.argv[4]??200))));
