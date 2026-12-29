import {signalReport,pressurePlan,challengeHistory} from '../apps/daily-web/test/fixtures/desktop-pressure.mjs';
import {settingsMigrations} from '../apps/daily-web/owners/settings-migration.js';
import {DatabaseSync} from 'node:sqlite';
import {constants,copyFileSync,existsSync,lstatSync,mkdtempSync,readFileSync,realpathSync,rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {isAbsolute,join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

function check(ok,code){
 if(!ok)throw new Error(code);
}
function closedFile(path,max=Infinity) {
 check(isAbsolute(path)&&realpathSync(path)===path,'canonical_path_required');
 const info=lstatSync(path);
 check(info.isFile()&&info.nlink===1&&info.size>0&&info.size<=max,'owner_file_required');
 return info;
}

// No reader supplied by the descriptor. Load only the installed build.
// Hand the detached import reader the two observed generations, never a
// writable connection to the copy or a directory it could initialize.
function checkSourceReader(db,authDirectory,owner,Reader){
 const fail='incompatible_source_reader';
 const table=db.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?");
 const has=name=>!!table.get(name);
 const source='recovery_source_projection',recovery='relationship_recovery_currency';
 const journal=join(authDirectory,'relationship-recovery','journal.json');
 let memory;
 try{
  const present=lstatSync(journal,{throwIfNoEntry:false});
  const enabled=has(source);
  if(!enabled){
   for(const name of ['mobile_context_sources','mobile_context_enrollments','mobile_context_records','mobile_context_deliveries']){
    check(!has(name)||!db.prepare('SELECT 1 FROM '+name+' LIMIT 1').get(),fail);
   }
  }
  if(!present){check(!enabled&&!has(recovery),fail);return;}
  const file=closedFile(journal,8388608);
  check(file.uid===owner.uid&&file.gid===owner.gid&&(file.mode&0o777)===0o600,fail);
  const bytes=readFileSync(journal),state=JSON.parse(bytes);
  check(state.schemaVersion==='1.0.0'&&Array.isArray(state.intents)&&state.intents.length===state.epoch&&
   has(recovery)&&enabled===Object.hasOwn(state,'sourceSafety'),fail);
  const generation=name=>{
   const rows=db.prepare('SELECT singleton,epoch FROM '+name+' LIMIT 2').all();
   check(rows.length===1&&rows[0].singleton===1&&Number.isSafeInteger(rows[0].epoch)&&rows[0].epoch>=0,fail);
   return rows[0].epoch;
  };
  check(generation(recovery)===state.epoch,fail);
  if(!enabled)return;
  check(generation(source)===state.sourceSafety.epoch,fail);
  const local=createRequire(import.meta.url);
  const Journal=Reader===undefined?local('../apps/server/dist/admin/recovery-journal.js').RecoveryJournal:Reader;
  check(typeof Journal?.forImport==='function',fail);
  const {Database}=local('../packages/storage-sqlite/dist/database.js');
  memory=new Database({path:':memory:',migrations:[]});
  for(const name of [recovery,source]){
   memory.exec('CREATE TABLE '+name+'(singleton INTEGER PRIMARY KEY, epoch INTEGER NOT NULL)');
   memory.connection.prepare('INSERT INTO '+name+' VALUES(1,?)').run(generation(name));
  }
  const snapshot=JSON.stringify(state);
  const reader=Journal.forImport(memory,snapshot);
  check(reader.sourceCurrent()===true&&reader.importSnapshot()===snapshot&&
   JSON.stringify(reader.sourceSnapshot())===JSON.stringify(state.sourceSafety)&&readFileSync(journal).equals(bytes),fail);
 }catch{throw Error(fail);}
 finally{memory?.close();}
}

/** For a quiesced copy only. Call before allowing the selected reader near
 * the working data. This inventories versions. The real server separately
 * validates account custody, journal heads, owner identity and every record. */
export function requireCompatibleReader({databasePath,authDirectory,migrations,savingSchemas},Reader) {
 const database=closedFile(databasePath);
 check(['-wal','-shm','-journal'].every(suffix=>!existsSync(databasePath+suffix)),'quiesced_database_required');
 const policy=join(authDirectory,'conversation-retention-policy','owner.json');
 const file=closedFile(policy,65536);
 check(file.uid===database.uid&&file.gid===database.gid&&(file.mode&0o777)===0o600,'policy_owner_required');
 const {schemaVersion,accountSaving}=JSON.parse(readFileSync(policy,'utf8'));
 check(Array.isArray(savingSchemas)&&savingSchemas.includes(schemaVersion)&&
  (schemaVersion==='1.0.0'?accountSaving===undefined:
   schemaVersion==='1.1.0'&&Array.isArray(accountSaving)&&accountSaving.length>0),'incompatible_saving_reader');
 check(Array.isArray(migrations)&&migrations.length>0&&migrations.length<=1024,'migration_plan_required');
 // SQLite may create the WAL index even on a read-only connection. Do
 // that on a private disposable clone, never beside the source database.
 const staging=mkdtempSync(join(tmpdir(),'desktop-schema-'));
 let db;
 try{
  const copy=join(staging,'data.sqlite');
  copyFileSync(databasePath,copy,constants.COPYFILE_EXCL|constants.COPYFILE_FICLONE);
  const after=closedFile(databasePath);
  check(['ino','dev','size','mtimeMs','ctimeMs'].every(field=>database[field]===after[field])&&
   ['-wal','-shm','-journal'].every(suffix=>!existsSync(databasePath+suffix)),'quiesced_database_required');
  db=new DatabaseSync(copy,{readOnly:true});
  const applied=db.prepare('SELECT id, name, digest FROM schema_migrations ORDER BY id LIMIT 1025').all();
  check(applied.length===migrations.length&&applied.every((entry,i)=>{
   const expected=migrations[i];
   return entry.id===expected.id&&entry.name===expected.name&&entry.digest===expected.digest;
  }),'incompatible_migration_inventory');
  checkSourceReader(db,authDirectory,database,Reader);
  return {savingSchema:schemaVersion,migrationCount:applied.length,delivery:applied.some(row=>row.name==='conversation_delivery')};
 }finally{try{db?.close();}finally{rmSync(staging,{recursive:true,force:true});}}
}

const finite=x=>Number.isFinite(x)&&x>=0;
function distribution(values){
 check(Array.isArray(values)&&values.every(n=>Number.isFinite(n)),'invalid_samples');
 const sorted=values.slice().sort((a,b)=>a-b);
 const at=q=>sorted[Math.ceil(q*sorted.length)-1]??null;
 return {count:sorted.length,min:sorted.at(0)??null,p50:at(.5),p95:at(.95),max:at(1)};
}

function coexistence(record,issues){
 const plan=pressurePlan(record.profile);
 const c=record.condition;
 if(!c&&!plan.voice&&!plan.slow&&!plan.constrained)return null;
 if(!c||c.name!==plan.name||!Array.isArray(c.observers)||!Array.isArray(c.voice)||!c.network||
    !Number.isSafeInteger(c.target)||!Array.isArray(c.issues)){
  issues.push('missingCondition');return null;
 }
 const result=signalReport(c.name,c.network,c.observers,c.voice,c.target,c.resources);
 if(c.issues.length)issues.push('challengeFailed');
 if(c.control?.atWindowEnd!==true||c.control?.afterCollection!==true)issues.push('controlLease');
 issues.push(...result.issues);
 const {bytesPerSecond,activePeers,limitedPeers,attemptedBytes,limitedBytes,retiredPeers}=c.network;
 const summary={bytesPerSecond,activePeers,limitedPeers,attemptedBytes,limitedBytes,retiredPeers,
  control:{atWindowEnd:c.control?.atWindowEnd===true,afterCollection:c.control?.afterCollection===true},
  observerClosuresMs:distribution(c.observers.map(v=>v.ms)),attempts:c.target};
 if(Object.hasOwn(c,'attempts')){
  const history=challengeHistory(c.attempts,c.target,record.inputTarget,c.voice.length+c.observers.length);
  if(!history)issues.push('challengeHistory');
  else{
   summary.attemptOutcomes=history;
   if(history.failed.length&&!issues.includes('challengeFailed'))issues.push('challengeFailed');
  }
 }
 if(plan.voice){
  if(c.target!==record.inputTarget||!/^[a-f0-9]{64}$/.test(record.recordingDigest??''))issues.push('speechInventory');
  const warm=c.voice.slice(1);
  const timing=rows=>({firstFrameMs:distribution(rows.map(v=>v.arrivalMs)),
   renderedMs:distribution(rows.map(v=>v.renderMs)),completionMs:distribution(rows.map(v=>v.elapsedMs)),
   scheduledGapMs:distribution(rows.map(v=>v.maxScheduledGapMs))});
  summary.foreground={cold:timing(c.voice.slice(0,1)),warm:timing(warm),
   recordingDigest:record.recordingDigest,provider:'offlineFixture',audibilityVerified:false};
  const rendered=summary.foreground.warm.renderedMs;
  if(rendered.count<20||rendered.p50>900||rendered.p95>1500)issues.push('foregroundRender');
  if(plan.competing)summary.concurrent={historyReads:c.resources?.reads,displayDraws:c.resources?.draws};
 }
 return summary;
}

// One summary per condition. The emulated loopback workload cannot turn
// into physical or stable LAN evidence by meeting a numerical threshold.
export function summarizeProbe(record){
 const {started,ended,bytes,load,calibration,after,decoded:d}=record;
 check(finite(started)&&finite(ended)&&ended>started&&finite(bytes)&&
  Array.isArray(load)&&load.length>=2&&load.every(x=>[x.at,x.cpu,x.memory,x.encoderTicks,x.sessions].every(finite))&&
  [calibration,after].every(c=>Number.isFinite(c?.offsetMs)&&finite(c?.uncertaintyMs)),'invalid_window');
 const input=distribution(d.inputs),frame=distribution(d.frames),skew=distribution(d.skew);
 const stages=d.keyToSourceMs||d.sourceToViewerMs?{
  keyToSourceMs:distribution(d.keyToSourceMs),sourceToViewerMs:distribution(d.sourceToViewerMs)
 }:null;
 if(stages)check(stages.keyToSourceMs.count===input.count&&stages.sourceToViewerMs.count===input.count&&
  d.inputs.every((ms,i)=>Math.abs(d.keyToSourceMs[i]+d.sourceToViewerMs[i]-ms)<.001),'inconsistent_input_timing');
 const seconds=(ended-started)/1000,fps=frame.count/seconds;
 const cpu=[],streamer=[],memory=[];
 for(let i=1;i<load.length;i++){
  const v=load[i],p=load[i-1],elapsed=v.at-p.at;
  check(elapsed>0&&v.cpu>=p.cpu,'invalid_load_window');
  cpu.push((v.cpu-p.cpu)/(elapsed*1000));
  if(p.sessions&&v.sessions&&v.encoderTicks>=p.encoderTicks)streamer.push((v.encoderTicks-p.encoderTicks)*1000/elapsed);
  memory.push(v.memory);
 }
 const uncertainty=Math.max(calibration.uncertaintyMs,after.uncertaintyMs)+Math.abs(after.offsetMs-calibration.offsetMs);
 const issues=[];
 const conditions=coexistence(record,issues);
 const requested=record.selectedOutput,output=d.connections?.[0]?.output;
 if((requested!==undefined||output!==undefined)&&(!['default','browser-silent'].includes(requested)||
    d.connections?.length!==1||output!==requested))issues.push('outputMismatch');
 if(d.visibleStart!==1||d.visibleEnd!==record.inputTarget+1)issues.push('visibleCounters');
 if(seconds<600)issues.push('shortMotion');
 if(input.count<200||input.count!==d.inputCount||input.count!==record.inputTarget)issues.push('incompleteInputs');
 if(!input.count||input.min<0||input.p95>150)issues.push('inputLatency');
 if(!frame.count||frame.p95+uncertainty>250||frame.min< -uncertainty)issues.push('frameAge');
 if(fps<25)issues.push('motionRate');
 const signals=d.signals,signedSkew=distribution(signals?.delta??[]);
 if(d.soundClock!=='outputTimestamp'||d.clockErrors!==0||!finite(d.signalWindowMs)||
  !d.signalWindowMs||d.signalWindowMs>5.1)issues.push('playbackClock');
 if(!finite(d.maxGapMs)||!d.observations||d.maxGapMs>250)issues.push('audioGap');
 if(!skew.count||skew.count<Math.floor(seconds)-2||skew.min<0||skew.max>100||
   signals?.unmatchedAudio!==0||signals?.unmatchedVideo!==0||signedSkew.count!==skew.count||
   !Number.isSafeInteger(signals.videoCount)||signals.videoCount<skew.count||
   !Number.isSafeInteger(signals.soundCount)||signals.soundCount<skew.count||
   !signals.delta.every((v,i)=>Math.abs(v)===d.skew[i]))issues.push('audioVideoSkew');
 return {kind:'syntheticLoopback',conditions,network:record.profile,platform:record.platform,arch:record.architecture,
  version:record.version,image:record.image,capabilities:record.capabilities,seconds,
  visibleCounters:[d.visibleStart??null,d.visibleEnd??null],inputTarget:record.inputTarget,inputToDisplayMs:input,inputStages:stages,frameAgeMs:frame,absoluteSkewMs:skew,
  clock:{initial:calibration,final:after,uncertaintyMs:uncertainty},deliveredFps:fps,missedSourceFrames:d.sourceDrops,
  meanDecodeMsPerInterval:distribution(d.decodeMs??[]),frameDecodeMs:distribution(d.frameDecodeMs??[]),
  deliveryMbps:bytes*8/(seconds*1e6),maxSignalGapMs:d.maxGapMs,decoderUnderruns:d.decoderUnderruns,
  playback:{method:d.soundClock,output:output??'unrecorded',requested:requested??'unrecorded',windowMs:d.signalWindowMs,observerGapMs:d.observerGapMs,queueMs:d.queueMs,
    jumps:d.renderJumps,missedMs:d.missedRenderMs,errors:d.clockErrors,diagnostics:d.clockDiagnostics,
    audioPulses:signals?.soundCount,videoPulses:signals?.videoCount,unmatchedAudio:signals?.unmatchedAudio,
    unmatchedVideo:signals?.unmatchedVideo,audioMinusVideoMs:signedSkew},
  decoderDrops:d.decoderDrops,preDecodeDrops:d.preDecodeDrops??null,monitor:d.method,signalObservations:d.observations,
  startupInputMs:d.startupInputMs,startupSoundMs:d.startupSoundMs,hostCpuCores:distribution(cpu),hostBytes:distribution(memory),
  streamerTicksPerSecond:distribution(streamer),issues,physicalAcceptance:false};
}

// Consume the Node spec reporter from the actual rendered suite. Ignore
// arbitrary diagnostics, including its disposable account and request IDs.
const groups=[
 'Daily Settings opens authorized families using their own production controls',
 'the remaining seven families reach the original account, chat, appearance, speech, session and policy owners',
 'a saved destination restores its exact owner after scope resolution and survives 390px reflow'
];
export function renderedInventory(log){
 const rows=[new Map(),new Map(),new Map()];
 let active=-1;
 const finished=new Set();
 for(const line of log.split(/\r?\n/)){
  if(line.startsWith('▶ ')){
   active=groups.indexOf(line.slice(2));
   if(active>=0)check(!finished.has(active),'duplicate_rendered_suite');
  }else if(active>=0&&line.startsWith('  ✔ ')){
   const match=/^  ✔ ([A-Za-z0-9 ·-]+) \(([0-9.]+)ms\)$/.exec(line);
   check(match&&finite(Number(match[2]))&&!rows[active].has(match[1]),'invalid_rendered_case');
   rows[active].set(match[1],Number(match[2]));
  }else if(active>=0&&line.startsWith('✔ '+groups[active]+' (')){
   finished.add(active);active=-1;
  }else if(active>=0&&/^(?:  )?[✖﹣]/u.test(line))throw Error('unfinished_rendered_case');
 }
 check(finished.size===3&&rows[0].size===27&&rows[1].size===7&&rows[2].size===22,'incomplete_rendered_run');
 const targets=settingsMigrations.map(r=>{
  const duration=rows[0].get(r.family+' · '+r.destination)??rows[1].get(r.family+' · '+r.name);
  check(finite(duration),'missing_rendered_owner');
  return {row:r.row,owner:r.name,destination:r.destination,renderMs:duration};
 });
 const links=[...new Set(targets.map(x=>x.destination))].map(destination=>{
  const ms=rows[2].get(destination);
  check(finite(ms),'missing_saved_link');
  return {destination,renderMs:ms};
 });
 const families=new Set(targets.map(x=>x.row)).size;
 check(families===31&&targets.length===34&&links.length===22,'incomplete_settings');
 return {families,targets,links};
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [task,file]=process.argv.slice(2);
 check(file&&['probe','reader','settings'].includes(task),'use probe, settings or reader with a local file');
 const data=readFileSync(file,'utf8');
 const result=task==='settings'?renderedInventory(data):
   task==='probe'?summarizeProbe(JSON.parse(data)):requireCompatibleReader(JSON.parse(data));
 console.log(JSON.stringify(result,null,2));
 if(result.issues?.length)process.exitCode=1;
}
