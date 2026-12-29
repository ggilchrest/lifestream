// Measured local component benchmark. Does not fabricate inference or audio milestones.
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {once} from 'node:events';
import {retainedExperienceSources} from '../apps/server/src/runtime/experience-inputs.ts';
import {randomUUID,createHash} from 'node:crypto';
import {cpus,platform,release} from 'node:os';
import {execFileSync} from 'node:child_process';
import {Worker} from 'node:worker_threads';
import {Database,MemoryRepository} from '../packages/storage-sqlite/dist/index.js';
import {ExperientialLearning} from '../apps/server/src/runtime/experience.ts';
import {defaultTopics} from '../packages/contracts/dist/experience.js';
import {benchmarkDiscoveryLookup} from '../packages/performance/src/benchmark.ts';
const directory=process.env.LIFESTREAM_S086_EVIDENCE_DIR;if(!directory)throw Error('Operator-local output directory required');await mkdir(directory,{mode:0o700});
const reports=[],revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),sha=v=>createHash('sha256').update(v).digest('hex');
for(const count of [100,10000,100000]){
 const path=resolve(directory,'corpus-'+count+'.sqlite');let db=new Database({path});db.migrate();const scope={assistantId:randomUUID(),principalId:randomUUID(),relationshipId:randomUUID()},policy={allowed:true,revision:1,dimensions:{attentionGardening:{minimum:-1,maximum:1,delta:.05}}};let now=Date.now();
 const open=()=>new ExperientialLearning(db,{now:()=>now,policy:()=>policy,sources:()=>retainedExperienceSources(new MemoryRepository(db),scope,()=>true),provider:()=>{throw Error('No provider in local measurement');},run:()=>{throw Error('No model call in local measurement');},idle:()=>true,changed:()=>{}});let service=open();
 db.transaction(()=>{const insert=db.connection.prepare('INSERT INTO memories VALUES(?,?,?,?,?,?)');for(let n=0;n<count;n++)insert.run('irrelevant-'+n,scope.assistantId,'Synthetic inactive archive '+n,JSON.stringify({actor:scope.principalId,relationshipId:scope.relationshipId}),JSON.stringify({status:'invalidated',revision:1}),new Date(0).toISOString());});const memory=new MemoryRepository(db),sources=[];
 for(let n=0;n<2;n++){const r=memory.save({id:'retained-'+n,assistantId:scope.assistantId,content:'I enjoyed the independently reported gardening trial '+n,provenance:{actor:scope.principalId,relationshipId:scope.relationshipId,sourceFamily:'turn:'+n,source:'turn:'+n,sourceTurnRef:String(n),epistemicStatus:'userStatement'},lifecycle:{status:'candidate',revision:1},createdAt:new Date(now).toISOString()});memory.transition(scope.assistantId,r.id,'active',scope.principalId);sources.push({id:r.id,revision:2,digest:sha(r.content),family:'turn:'+n,content:r.content,occurredAt:r.createdAt});}
 service.repository.configure(scope,0,{enabled:true,frozen:false,retention:'sourceBound',topicPolicies:defaultTopics},policy);const jobs=sources.map(s=>service.repository.enqueue(scope,[s],'project',policy));now+=60001;service.repository.admit(jobs[1],'local-fixture');service.repository.publish(jobs[1],{recordType:'reflectionResult',decision:'change',conclusion:'Synthetic benchmark fixture, not model evidence.',items:['reading','gardening'].map((topic,n)=>({id:'candidate-'+n,expectedRevision:0,kind:'project',topic,statement:'Continue the '+topic+' project',nextStep:'Compare two '+topic+' outcomes',uncertainty:'medium',sourceRefs:sources.map(s=>s.id),disposition:'open'})),changes:[{dimension:'attentionGardening',delta:.05,episodeRefs:jobs.map(j=>j.id),confidence:.9,reason:'Synthetic benchmark fixture'}]},policy,sources);for(const job of jobs)service.repository.finish(job,'published');db.exec('CREATE TABLE benchmark_pressure (id INTEGER PRIMARY KEY,n INTEGER); INSERT INTO benchmark_pressure VALUES(1,0)');
 const runs={};let backgroundWrites=0;
 for(const condition of ['disabled','warm','background','cold']){
  service.repository.configure(scope,service.repository.read(scope).revision,{enabled:condition!=='disabled',frozen:false,retention:'sourceBound',topicPolicies:defaultTopics},policy);let worker;
  const rows=[];
  try{
  if(condition==='background'){worker=new Worker("const{workerData,parentPort}=require('node:worker_threads');const{DatabaseSync}=require('node:sqlite');const db=new DatabaseSync(workerData);db.exec('PRAGMA busy_timeout=10');const q=db.prepare('UPDATE benchmark_pressure SET n=n+1 WHERE id=1');setInterval(()=>{try{q.run()}catch{}},5);parentPort.postMessage('ready');",{eval:true,workerData:path});await once(worker,'message');}
  for(let n=0;n<200;n++){
   if(condition==='cold'){await service.close();db.close();db=new Database({path});service=open();}
   const cpu=process.cpuUsage(),thread=process.threadCpuUsage?.(),start=performance.now(),selected=service.select(scope,'What should we work on next?',true),end=performance.now(),threadUsed=thread?process.threadCpuUsage(thread):null,used=process.cpuUsage(cpu),bytes=selected.item?Buffer.byteLength(JSON.stringify(selected.item)):0;
   rows.push({pairId:'pair-'+n,preparedStartedAt:start,selectionStartedAt:start,selectionCompletedAt:end,preparedCompletedAt:end,lookupMs:end-start,innerSelectionMs:end-start,threadCpuMicroseconds:threadUsed?threadUsed.user+threadUsed.system:null,processCpuMicroseconds:used.user+used.system,residentMemoryMiB:process.memoryUsage().rss/1048576,selectedItems:selected.item?1:0,enrichmentTokenUpperBound:bytes,disposition:condition==='disabled'?'disabled':selected.item?'included':selected.withheld==='deadline'?'deadline':selected.withheld==='revision'?'boundaryChanged':'empty',withheld:selected.withheld??null,expectedDetailPresent:selected.item?.topic==='gardening'});
  }
  if(worker)backgroundWrites=Number(db.readGet('SELECT n FROM benchmark_pressure WHERE id=1').n);
  }finally{await worker?.terminate();}
  runs[condition]=rows;
 }
 const report=benchmarkDiscoveryLookup({hardware:cpus()[0].model,os:platform()+' '+release(),powerMode:'operator current, not controlled',sourceRevision:revision,configurationDigest:sha('experience-local-component-v2'),cachePolicy:'cold closes and reopens SQLite and service; OS cache remains warm',backgroundWork:'concurrent SQLite metadata writer every 5ms; no model or GPU contention',seed:86,corpusRecords:count},runs);
 report.backgroundWrites=backgroundWrites;
 if(!backgroundWrites){
  report.gates.push({condition:'background',metric:'activeWriter',status:'fail'});
  report.status='failedLocalObjectives';
 }
 report.scope='Experiential selection and retained-memory source lookup component only; excludes the surrounding authorization and full prepared-context compiler.';reports.push(report);console.log(JSON.stringify({corpus:count,status:report.status,selection:report.distributions.warm.selection,misses:report.deadlineMisses}));await service.close();db.close();
}
await writeFile(resolve(directory,'report.json'),JSON.stringify({recordedAt:new Date().toISOString(),sourceRevision:revision,reports,qualification:'incompleteEvidence'},null,2)+'\n',{mode:0o600,flag:'wx'});
if(reports.length!==3||reports.some(report=>report.status!=='passedLocalObjectives'))process.exitCode=1;
