import {test} from 'node:test';
import {strict as assert} from 'node:assert';
import {randomUUID} from 'node:crypto';
import {chmodSync,existsSync,mkdirSync,mkdtempSync,readFileSync,realpathSync,rmSync,unlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {renderedInventory,requireCompatibleReader,summarizeProbe} from './qualify-unified-desktop.mjs';
import {settingsMigrations} from '../apps/daily-web/owners/settings-migration.js';
import {samples} from '../apps/daily-web/test/fixtures/desktop-measurement.mjs';

test('a hardware or human decision never comes from a synthetic timing report',()=>{
 const record={started:1000,ended:601000,bytes:10000000,profile:'loopback',
  calibration:{offsetMs:1,uncertaintyMs:1},after:{offsetMs:2,uncertaintyMs:1},
  load:[{at:200,cpu:0,memory:21,encoderTicks:10,sessions:1},{at:1200,cpu:500000,memory:42,encoderTicks:77,sessions:1}],
  inputTarget:200,decoded:{inputs:Array(200).fill(150),frames:Array(15000).fill(248),
    visibleStart:1,visibleEnd:201,soundClock:'outputTimestamp',clockErrors:0,signalWindowMs:5,
    signals:{unmatchedAudio:0,unmatchedVideo:0,delta:Array(600).fill(-100),soundCount:600,videoCount:600},
    skew:Array(600).fill(100),observations:60,inputCount:200,maxGapMs:250}};
 const condition={name:'loopback-constrained',target:0,control:{atWindowEnd:true,afterCollection:true},network:{limitedPeers:1,bytesPerSecond:160000,
   limitedBytes:1345678},voice:[],observers:[],issues:[]};
 const shaped={...record,profile:'loopback-constrained',condition};
 const constrained=summarizeProbe(shaped);assert.deepEqual(constrained.issues,[]);
 for(const control of [null,undefined,{atWindowEnd:false,afterCollection:true},{atWindowEnd:true,afterCollection:false}]){
  const measured=summarizeProbe({...shaped,condition:{...condition,control}});
  assert.ok(measured.issues.includes('controlLease'));
 }
 assert.deepEqual(constrained.conditions.control,condition.control);
 for(const changes of [{condition:undefined},{condition:{...condition,network:{limitedPeers:0}}},
   {condition:{...condition,issues:['challengeFailed']}},{profile:'loopback-foreground'}]){
  assert.ok(summarizeProbe({...shaped,...changes}).issues.length>0);
 }
 const slow={...condition,name:'loopback-slow-observer',target:2,
  network:{bytesPerSecond:1000,limitedPeers:2,retiredPeers:2,attemptedBytes:200,limitedBytes:100},
  observers:[{kept:true,input:false,frames:0,ms:123}],attempts:[
    {input:1,outcome:'completed',elapsedMs:500},{input:21,outcome:'challengeFailed',elapsedMs:602}
  ]};
 const observed=summarizeProbe({...record,profile:slow.name,condition:slow});
 assert.ok(observed.issues.includes('challengeFailed'));
 assert.equal(observed.conditions.attemptOutcomes.completed,1);
 assert.deepEqual(observed.conditions.attemptOutcomes.failed,[slow.attempts[1]]);
 const mismatch=summarizeProbe({...record,profile:slow.name,condition:{...slow,attempts:[]}});
 assert.ok(mismatch.issues.includes('challengeHistory'));
 const outputRecord={...record,selectedOutput:'browser-silent',
  decoded:{...record.decoded,connections:[{output:'browser-silent'}]}};
 const comparison=summarizeProbe(outputRecord);
 assert.equal(comparison.playback.output,'browser-silent');
 assert.deepEqual(comparison.issues,[]);
 for(const change of [{selectedOutput:'default'},{selectedOutput:'hidden'},{decoded:record.decoded}]){
  assert.ok(summarizeProbe({...outputRecord,...change}).issues.includes('outputMismatch'));
 }
 const paths={...record.decoded,keyToSourceMs:Array(200).fill(30),sourceToViewerMs:Array(200).fill(120)};
 assert.equal(summarizeProbe({...record,decoded:paths}).inputStages.sourceToViewerMs.p95,120);
 paths.keyToSourceMs[37]++;
 assert.throws(()=>summarizeProbe({...record,decoded:paths}),/inconsistent_input_timing/);
 const good=summarizeProbe(record);
 assert.deepEqual(good.issues,[]);assert.equal(good.physicalAcceptance,false);
 assert.equal(good.hostCpuCores.p95,.5);assert.equal(good.deliveredFps,25);
 for(const [field,change,reason] of [
  ['visibleStart',null,'visibleCounters'],['visibleEnd',199,'visibleCounters'],['signals',null,'audioVideoSkew'],['soundClock',undefined,'playbackClock'],['soundClock','frameObserver','playbackClock'],['clockErrors',1,'playbackClock'],
  ['signals',{unmatchedAudio:2,unmatchedVideo:0,delta:Array(600).fill(100)},'audioVideoSkew'],
  ['signals',{unmatchedAudio:0,unmatchedVideo:1,delta:Array(600).fill(100)},'audioVideoSkew'],
  ['signals',{unmatchedAudio:0,unmatchedVideo:0,delta:Array(600).fill(200)},'audioVideoSkew'],
  ['skew',[...record.decoded.skew,101],'audioVideoSkew'],['skew',[],'audioVideoSkew'],
  ['inputs',Array(199).fill(15),'incompleteInputs'],['inputCount',201,'incompleteInputs'],
  ['frames',Array(15000).fill(249),'frameAge'],['frames',Array(14999).fill(25),'motionRate'],
  ['inputs',Array(200).fill(151),'inputLatency'],['maxGapMs',251,'audioGap'],['maxGapMs',null,'audioGap']
 ]){
  const measured=summarizeProbe({...record,decoded:{...record.decoded,[field]:change}});
  assert.ok(measured.issues.includes(reason),field);
 }
 assert.throws(()=>summarizeProbe({...record,decoded:{...record.decoded,inputs:[NaN]}}),/invalid_samples/);
 assert.ok(summarizeProbe({...record,ended:600999}).issues.includes('shortMotion'));
});

test('count the first effect once and report both missing effect counters and trailing silence',()=>{
 const raw={initial:0,markers:[[12,11,65534,1],[1100,30,65535,2],[1110,31,0,2],[2000,15,3,4]],
  keys:[0,1010,1600,1800],sound:[[50,530],[1000,300],[1200,1700],[1350,500],[2000,0]]};
 const value=samples(raw,{offsetMs:5},900,2600);
 assert.deepEqual(value.frames,[35,36,20]);
 assert.equal(value.inputCount,3);assert.deepEqual(value.inputs,[90,200]);
 assert.deepEqual(value.keyToSourceMs,[55,180]);
 assert.deepEqual(value.sourceToViewerMs,[35,20]);
 assert.equal(value.startupInputMs,12);assert.equal(value.startupSoundMs,50);
 assert.equal(value.sourceDrops,2);assert.equal(value.maxGapMs,1250);
});

test('require all scoped workflow and saved-link assertions, including split owners',()=>{
 const existing=new Set(['account','conversation','session','replyPreferences','discoveryPolicy','voiceCandidates','camera']);
 const groups=[
  ['Daily Settings opens authorized families using their own production controls',
    settingsMigrations.filter(r=>!existing.has(r.name)).map(r=>r.family+' · '+r.destination)],
  ['the remaining seven families reach the original account, chat, appearance, speech, session and policy owners',
    settingsMigrations.filter(r=>existing.has(r.name)).map(r=>r.family+' · '+r.name)],
  ['a saved destination restores its exact owner after scope resolution and survives 390px reflow',
    [...new Set(settingsMigrations.map(r=>r.destination))]]
 ];
 const log=groups.flatMap(([title,children])=>['▶ '+title,...children.map(x=>'  ✔ '+x+' (1ms)'),'✔ '+title+' (100ms)']).join('\n');
 const result=renderedInventory(log);
 assert.equal(result.targets.length,34);assert.equal(result.links.length,22);
 assert.throws(()=>renderedInventory(log.replace('✔ family-30 · skills','✖ family-30 · skills')));
 assert.throws(()=>renderedInventory(log.replace('✔ profile (1ms)','﹣ profile (1ms)')));
 assert.throws(()=>renderedInventory(log+'\n'+log));
});

test('large meter receipts cross the test transport in bounded pieces without losing any fields or blocking the controller',async()=>{
 const {collectMeasurement}=await import('../apps/daily-web/test/fixtures/desktop-measurement.mjs');
 const markers=Array.from({length:18300},(_,i)=>[1000000+i*33.33,27,i,1,3,true,null]);
 const view={motionMeter:{markers,blocks:[],inputCount:1},currentAudioUnderrunSamples:3,currentAudioWorkletDropped:7};
 let closed=0,reads=0,short=false;
 const input={async evaluateHandle(collect){
  const value=collect({ownerDocument:{defaultView:view}});
  assert.equal(typeof value,'string');
  return {dispose(){closed++;},async evaluate(fn,arg){
   const part=fn(value,arg);
   if(typeof part!=='string')return part;
   assert.ok(part.length<=131072);
   reads++;
   return short?part.slice(1):part;
  }};
 }};
 const result=await collectMeasurement(input);
 assert.ok(reads>3);
 assert.deepEqual(result,{...view.motionMeter,decoderUnderruns:3,decoderDrops:7});
 assert.equal(closed,1);
 short=true;
 await assert.rejects(collectMeasurement(input),/measurement transfer/);
 assert.equal(closed,2);
});

// Run the compiled owner's real journal on a disposable installation. The
// descriptor is data only. A rollback reader can be passed by trusted code.
test('rollback checks the matching source safety journal and never initializes or repairs the supplied copy',async t=>{
 const {Database}=await import('../packages/storage-sqlite/dist/database.js');
 const {RecoveryJournal}=await import('../apps/server/dist/admin/recovery-journal.js');
 const root=mkdtempSync(join(realpathSync(tmpdir()),'desktop-reader-'));
 t.after(()=>rmSync(root,{force:true,recursive:true}));
 const authDirectory=join(root,'auth'),databasePath=join(root,'copy.sqlite');
 const recovery=join(authDirectory,'relationship-recovery');
 const path=join(recovery,'journal.json');
 const policy=join(authDirectory,'conversation-retention-policy');
 mkdirSync(policy,{recursive:true,mode:0o700});
 writeFileSync(join(policy,'owner.json'),JSON.stringify({schemaVersion:'1.0.0'}),{mode:0o600});
 const db=new Database({path:databasePath});
 let migrations;
 try{
  migrations=db.migrate();
  db.exec('CREATE TABLE assistant_relationships (relationship_id TEXT PRIMARY KEY, assistant_id TEXT NOT NULL, user_id TEXT NOT NULL, payload_json TEXT NOT NULL)');
  const journal=new RecoveryJournal(db,recovery);
  assert.equal(journal.enableSources('initializeEmpty'),true);
  const principalId=randomUUID(),reservationDigest='b'.repeat(64);
  for(const family of ['healthSourceConsent','calendarSourceConsent']){
   const fence={principalId,operationId:randomUUID(),requestDigest:'a'.repeat(64),family,reservationDigest};
   assert.equal(journal.sourcePolicy(fence,'reserved',reservationDigest,true),'created');
  }
 }finally{db.close();}
 const descriptor={authDirectory,databasePath,savingSchemas:['1.0.0'],migrations};
 const bytes=readFileSync(path),sql=readFileSync(databasePath);
 const original=JSON.parse(bytes);
 assert.equal(requireCompatibleReader(descriptor).migrationCount,migrations.length);
 assert.throws(()=>requireCompatibleReader(descriptor,class WithoutImport{}),/incompatible_source_reader/);
 class DroppedConsent{
  static forImport(...args){
   const reader=RecoveryJournal.forImport(...args);
   return {sourceCurrent:()=>reader.sourceCurrent(),importSnapshot:()=>reader.importSnapshot(),
    sourceSnapshot:()=>({...reader.sourceSnapshot(),policyOperations:[]})};
  }
 }
 assert.throws(()=>requireCompatibleReader(descriptor,DroppedConsent),/incompatible_source_reader/);
 chmodSync(path,0o644);
 assert.throws(()=>requireCompatibleReader(descriptor),/incompatible_source_reader/);
 chmodSync(path,0o600);
 // An unsupported operation or detached marker must fail even when the
 // migration list and saving policy still agree with the server.
 for(const change of [
  s=>{s.sourceSafety.policyOperations[0].family='unknown';},
  s=>{s.sourceSafety.policyOperations.pop();s.sourceSafety.epoch--;},
  s=>{s.epoch++;},
  s=>{delete s.sourceSafety;}
 ]){
  const changed=structuredClone(original);change(changed);
  const value=JSON.stringify(changed);
  writeFileSync(path,value);
  assert.throws(()=>requireCompatibleReader(descriptor),/incompatible_source_reader/);
  assert.equal(readFileSync(path,'utf8'),value);
 }
 unlinkSync(path);
 assert.throws(()=>requireCompatibleReader(descriptor),/incompatible_source_reader/);
 assert.equal(existsSync(path),false);
 writeFileSync(path,bytes,{mode:0o600});
 assert.deepEqual(readFileSync(databasePath),sql);
 assert.ok(['-wal','-shm','-journal'].every(s=>!existsSync(databasePath+s)));
 const marker=new Database({path:databasePath});
 try{marker.exec('DROP TABLE recovery_source_projection');}finally{marker.close();}
 assert.throws(()=>requireCompatibleReader(descriptor),/incompatible_source_reader/);
 assert.deepEqual(readFileSync(path),bytes);
 const source=new Database({path:databasePath});
 try{
  source.exec('CREATE TABLE mobile_context_sources (id INTEGER PRIMARY KEY); INSERT INTO mobile_context_sources VALUES (1)');
 }finally{source.close();}
 const withoutSource=structuredClone(original);
 delete withoutSource.sourceSafety;
 writeFileSync(path,JSON.stringify(withoutSource));
 assert.throws(()=>requireCompatibleReader(descriptor),/incompatible_source_reader/);
});
