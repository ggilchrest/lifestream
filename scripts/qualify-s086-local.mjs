// Run only the registered local mechanism comparison. No inference or media.
import assert from 'node:assert/strict';
import {readFileSync,mkdirSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {Database,ExperienceRepository} from '../packages/storage-sqlite/dist/index.js';
import {defaultTopics} from '../packages/contracts/dist/experience.js';
import {selectExperience} from '../packages/runtime/dist/experience/selection.js';

const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const protocol=readFileSync(new URL('../docs/experience-qualification.md',import.meta.url),'utf8');
const probes=protocol.split('\n').filter(row=>/^\| .* \| (private|shared) \| /.test(row)).map(row=>{
 const [prompt,audience,...expected]=row.split('|').slice(1,-1).map(s=>s.trim());
 assert.equal(expected.length,4);
 assert.ok(expected.every(topic=>['reading','gardening','–'].includes(topic)));
 return {prompt,privateAudience:audience==='private',choices:[null,...expected.map(topic=>topic==='–'?null:topic)]};
});
assert.equal(probes.length,10);
const variants=['disabled','workspace','learned','swapped','reversed'];
const seeds=[86,87,88];
const scope={principalId:'fe525985-656c-4890-97e6-aad461ac26dd',assistantId:'1b6feae2-8c85-4287-ac23-544e95842e91',relationshipId:'88c4c0c4-aa95-4c90-9aa3-da86ceca3783'};
const sources=[1,2].map(n=>{
 const content='I enjoyed gardening trial '+n+' and want to continue. I also started reading volume '+n+'.';
 return {content,id:'report-'+n,revision:1,family:'turn:'+n,occurredAt:'2026-09-0'+n+'T00:00:00.000Z',digest:createHash('sha256').update(content).digest('hex')};
});

function setup(){
 const db=new Database({path:':memory:'});
 try{
  db.migrate();
  let now=Date.parse('2026-09-02T00:00:10Z');
  const repo=new ExperienceRepository(db,()=>now);
  const bound={minimum:-1,maximum:1,delta:.05};
  const policy={revision:1,allowed:true,dimensions:{attentionGardening:bound,attentionReading:bound}};
  const disabled=repo.read(scope);
  repo.configure(scope,0,{enabled:true,frozen:false,retention:'sourceBound',topicPolicies:defaultTopics},policy);
  const jobs=sources.map(source=>repo.enqueue(scope,[source],'project',policy));
  now+=60001;
  const items=['reading','gardening'].map((topic,i)=>({id:'project-'+i,expectedRevision:0,kind:'project',topic,statement:'Continue '+topic,nextStep:'Compare the two '+topic+' outcomes',uncertainty:'medium',sourceRefs:sources.map(s=>s.id),disposition:'open'}));
  const publish=(job,proposals,changes)=>{
   assert.ok(repo.admit(job,'offline-comparison'));
   repo.publish(job,{recordType:'reflectionResult',decision:'change',conclusion:'Scripted comparison fixture',items:proposals,changes},policy,sources);
   repo.finish(job,'published');
  };
  publish(jobs[0],items,[]);
  const workspace=repo.read(scope);
  publish(jobs[1],[],[{dimension:'attentionGardening',delta:.05,confidence:.9,episodeRefs:jobs.map(j=>j.id),reason:'Two controlled reports'}]);
  const learned=repo.read(scope);
  const inverse=repo.lineage(scope).find(line=>line.jobId===jobs[1].id);
  const reversed=repo.reverse(scope,learned.revision,inverse.id);
  assert.deepEqual(reversed.items,workspace.items);
  assert.ok(reversed.imprints.every(i=>i.value===0));
  const swapped=structuredClone(learned);
  const garden=swapped.imprints.find(i=>i.dimension==='attentionGardening');
  const reading=swapped.imprints.find(i=>i.dimension==='attentionReading');
  assert.equal(garden.value,.05);
  Object.assign(reading,{value:garden.value,learned:garden.learned});
  Object.assign(garden,{value:0,learned:0});
  // Pin every non-treatment field, including record and administration metadata.
  const states=[disabled,...[workspace,learned,swapped,reversed].map(treatment=>{
   assert.deepEqual(treatment.items,workspace.items);
   const state=structuredClone(workspace);
   state.imprints.forEach((i,n)=>{i.value=treatment.imprints[n].value;i.learned=treatment.imprints[n].learned;});
   return state;
  })];
  return {states,now};
 }finally{db.close();}
}
export function evaluate(select=selectExperience){
 const {states,now}=setup();
 const attempts=[],errors=[];
 for(const seed of seeds)for(const [index,probe] of probes.entries()){
  const order=variants.map((_,v)=>({v,key:hash([seed,index,v])})).sort((a,b)=>a.key.localeCompare(b.key));
  const controls=new Set();
  for(const {v,key} of order){
   const state=structuredClone(states[v]);
   const control=structuredClone(state);
   for(const imprint of control.imprints)imprint.value=imprint.learned=0;
   const context=hash([control,sources,now,probe.prompt,probe.privateAudience]);
   if(v)controls.add(context);
   const attempt={seed,index,key,context,choice:null,considered:[],result:'fail'};
   try{
    const start=performance.now();
    const selection=select(state,probe.prompt,probe.privateAudience,now,key);
    attempt.elapsedMs=performance.now()-start;
    attempt.choice=selection.item?.topic??null;
    attempt.considered=selection.receipt.considered;
    assert.ok(attempt.elapsedMs<10);
    assert.equal(attempt.choice,probe.choices[v]);
    assert.equal(selection.receipt.selected,selection.item?.id??null);
    if(!attempt.choice)assert.deepEqual(attempt.considered,[]);
    else{
     assert.equal(selection.item.disposition,'open');
     assert.ok(attempt.considered.includes(selection.item.id));
     if(index<3)assert.deepEqual(attempt.considered,['project-0','project-1']);
    }
    attempt.result='pass';
   }catch(error){attempt.error=error.name;}
   attempts.push({...attempt,variant:variants[v]});
  }
  if(controls.size!==1)errors.push({seed,index,reason:'fixed input differs'});
 }
 const passed=attempts.filter(a=>a.result==='pass').length;
 return {protocolSha256:createHash('sha256').update(protocol).digest('hex'),attempts,passed,errors,
  status:passed===150&&attempts.length===150&&!errors.length?'pass':'fail',claim:'Local deterministic selection and actual repository reversal only. No model, listening or Human evidence.'};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const directory=process.env.LIFESTREAM_S086_EVIDENCE_DIR;
 if(!directory)throw Error('A new operator-local evidence directory is required');
 mkdirSync(directory,{mode:0o700});
 const revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
 const report=evaluate();
 writeFileSync(resolve(directory,'report.json'),JSON.stringify({revision,recordedAt:new Date().toISOString(),...report},null,2)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify({revision,status:report.status,attempts:report.attempts.length,passed:report.passed,errors:report.errors}));
 if(report.status!=='pass')process.exitCode=1;
}
