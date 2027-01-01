// Cold here means a fresh SQLite connection and service, not a cleared OS cache.
// No microphone, real record or provider is involved. Both copies start with
// the same completed writes. Only the explicit candidate gets migration 103.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {copyFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Database, MemoryRepository, loadMigrations, loadExperienceHistoryMigrations} from '../packages/storage-sqlite/dist/index.js';
import {defaultTopics} from '../packages/contracts/dist/experience.js';
import {ExperientialLearning} from '../apps/server/src/runtime/experience.ts';
import {retainedExperienceSources} from '../apps/server/src/runtime/experience-inputs.ts';

const configuration={enabled:true,frozen:false,retention:'sourceBound',topicPolicies:defaultTopics};
const policy={allowed:true,revision:1,dimensions:{attentionGardening:{minimum:-1,maximum:1,delta:.05}}};
const base=loadMigrations(),indexed=loadExperienceHistoryMigrations(base);
const fixtureOnly=()=>{throw Error('No inference in a history measurement');};
const sampleCount=200;
const summary=values=>{
 const sorted=values.slice().sort((a,b)=>a-b);
 assert.equal(sorted.length,sampleCount);
 const rank=p=>sorted[Math.ceil(sorted.length*p)-1];
 return {count:sorted.length,p50:rank(.5),p95:rank(.95),max:rank(1)};
};

async function trial(root,history) {
 const scope={assistantId:randomUUID(),principalId:randomUUID(),relationshipId:randomUUID()};
 const name=join(root,String(history));
 let now=Date.UTC(2026,0,1);
 const create=db=>new ExperientialLearning(db,{
  now:()=>now,policy:()=>policy,provider:fixtureOnly,run:fixtureOnly,idle:()=>false,changed(){},
  sources:()=>retainedExperienceSources(new MemoryRepository(db),scope,()=>true,[],[],now)
 });
 const source=new Database({path:name});
 try {
  source.migrate();
  const service=create(source);
  try {
   const repo=service.repository,memory=new MemoryRepository(source);
   for(let i=0;i<history;i++){
    repo.configure(scope,i,configuration,policy);
    now+=1000;
   }
   for(let i=0;i<2;i++){
    const record=memory.save({id:'example-'+i,assistantId:scope.assistantId,content:'I liked gardening project '+i,
     provenance:{actor:scope.principalId,relationshipId:scope.relationshipId,source:'turn:'+i,
      sourceFamily:'turn:'+i,sourceTurnRef:String(i),epistemicStatus:'userStatement'},
     lifecycle:{status:'candidate',revision:1},createdAt:new Date(now).toISOString()});
    memory.transition(scope.assistantId,record.id,'active',scope.principalId);
   }
   const sources=retainedExperienceSources(memory,scope,()=>true,[],[],now);
   assert.equal(sources.length,2);
   const jobs=sources.map(s=>repo.enqueue(scope,[s],'project',policy));
   assert.ok(jobs.every(Boolean));
   now+=60001;
   assert.ok(repo.admit(jobs[1],'local-fixture'));
   repo.publish(jobs[1],{recordType:'reflectionResult',decision:'change',conclusion:'Synthetic example',
    items:['reading','gardening'].map((topic,i)=>({id:'candidate-'+i,expectedRevision:0,kind:'project',topic,
     statement:'Continue the '+topic+' project',nextStep:'Compare two '+topic+' outcomes',
     uncertainty:'medium',sourceRefs:sources.map(s=>s.id),disposition:'open'})),
    changes:[{dimension:'attentionGardening',delta:.05,episodeRefs:jobs.map(j=>j.id),confidence:.9,
     reason:'Two independent synthetic observations'}]},policy,sources);
   for (const job of jobs)repo.finish(job,'published');
   assert.equal(repo.read(scope).items.length,2);
  } finally {await service.close();}
 } finally {source.close();}

 const cases={};
 for(const [mode,migrations] of [['previous',base],['indexed',indexed]]){
  const path=name+'-'+mode;
  await copyFile(name,path);
  const t0=performance.now();
  const db=new Database({path,migrations,strictMigrationInventory:true});
  try {
   assert.equal(db.migrate().some(m=>m.id===103),mode==='indexed');
   cases[mode]={path,migrations,startupMs:performance.now()-t0,opened:[],lookup:[],misses:[],selected:0};
  } finally {db.close();}
 }
 // Alternate order. Include every attempt, even if the deadline withholds an item.
 for(let n=0;n<sampleCount;n++){
  for(const mode of n%2 ? ['indexed','previous'] : ['previous','indexed']){
   const c=cases[mode],t0=performance.now();
   const db=new Database({path:c.path,migrations:c.migrations,strictMigrationInventory:true});
   try {
    const service=create(db);
    try {
     const at=performance.now();
     const choice=service.select(scope,'What should we work on next?',true);
     c.lookup.push(performance.now()-at);c.opened.push(at-t0);
     if(!choice.item)c.misses.push({attempt:n+1,reason:choice.withheld??'empty'});
     else {assert.equal(choice.item.topic,'gardening');c.selected++;}
    } finally {await service.close();}
   } finally {db.close();}
  }
 }
 return {history,results:Object.entries(cases).map(([mode,c])=>({
  mode,startupMs:c.startupMs,openMs:summary(c.opened),selectionMs:summary(c.lookup),selected:c.selected,
  misses:c.misses,observations:c.lookup.map((ms,i)=>({openMs:c.opened[i],selectionMs:ms}))
 }))};
}
const root=await mkdtemp(join(tmpdir(),'experience-timing-'));
try {
 const reports=[];
 for (const history of [100,1000,10000])reports.push(await trial(root,history));
 const passed=reports.every(r=>r.results.some(c=>c.mode==='indexed'&&c.selected===sampleCount&&
   c.selectionMs.p50<=5&&c.selectionMs.p95<=10));
 console.log(JSON.stringify({scope:'Local selection only. Separate connection and upgrade measurements.',
  node:process.version,platform:process.platform,arch:process.arch,clock:'monotonic',reports,
  passed,production:false,humanAcceptance:false}));
 if(!passed)process.exitCode=1;
} finally {await rm(root,{recursive:true,force:true});}
