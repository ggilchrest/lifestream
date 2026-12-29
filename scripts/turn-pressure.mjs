// Only imported by the isolated, synthetic pressure controller. No active
// user profile, microphone, physical output measurement or provider fallback.
import assert from 'node:assert/strict';
import {AsyncLocalStorage} from 'node:async_hooks';
import {channel} from 'node:diagnostics_channel';
import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {rm} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
import {setTimeout as wait} from 'node:timers/promises';
import {Worker} from 'node:worker_threads';
import {once} from 'node:events';
import {workspaceBrowser} from '../apps/daily-web/test/fixtures/workspace-browser.mjs';
import {speechTrial} from '../apps/daily-web/test/fixtures/desktop-pressure.mjs';
import {pressureConditions,scoreTurns} from './turn-pressure-report.mjs';

const now=()=>performance.timeOrigin+performance.now();
const relative=(start,value)=>Number.isFinite(value)?Math.round((value-start)*1000)/1000:null;
const trimmed=n=>Math.round(n*1000)/1000;

// Only the runtime's call to prepare this view can count as Gateway
// work for the turn. Concurrent health checks, assets and unrelated
// sessions never contribute to this clock.
function observeGateway(origin){
 const context=new AsyncLocalStorage(),started=new WeakMap();
 const routes=new Map([['/gateway/v1/profile','profile'],['/gateway/v1/bundle','bundle'],
  ['/gateway/v1/authority','authority'],['/gateway/v1/events','subscription'],['/gateway/v1/request','read']]);
 const create=({request})=>{
  const times=context.getStore();
  if(!times||!origin||String(request?.origin)!==origin)return;
  const route=routes.get(request.path?.split('?')[0]);
  if(!route||times.length>=32)return;
  const row={route,at:now(),durationMs:null,success:false};
  times.push(row);started.set(request,row);
 };
 const finish=({request,response})=>{
  const row=started.get(request);
  if(!row)return;
  row.durationMs=relative(row.at,now());row.success=response?.statusCode>=200&&response.statusCode<300;
  started.delete(request);
 };
 const events=[['create',create],['headers',finish],['error',finish]];
 for(const [event,handle] of events)channel('undici:request:'+event).subscribe(handle);
 return {wrap:(request,fn)=>context.run(request,fn),close(){
  for(const [event,handle] of events)channel('undici:request:'+event).unsubscribe(handle);
  context.disable();
 }};
}

function observedState(context){
 if(context?.sourceRef==='pwce:context-unavailable'&&context.sourceRevision==='insufficient_lifetime')return 'expiring';
 if(context?.sourceRef!=='pwce:prepared-world')return 'unavailable';
 try{
  const value=JSON.parse(context.content);
  if(value.coverage==='partial')return 'partial';
  const items=value.slices.flatMap(slice=>slice.items);
  if(items.length&&items.every(item=>item.knowledgeState==='current'))return 'current';
  if(items.some(item=>item.knowledgeState==='stale'))return 'stale';
  return 'unknown';
 }catch{return 'unavailable';}
}

function timings(app,gateway,copy){
 let active,preparing=false,detachSocket;
 const saved=app.prepareAudioRuntimeInput,read=app.admin.getPreparedRelationshipContext;
 app.admin.getPreparedRelationshipContext=function(...args){
  if(!preparing||!active)return read.apply(this,args);
  const start=now();
  try{return read.apply(this,args);}
  finally{
   active.preparedReads++;
   active.preparedReadMs+=now()-start;
  }
 };
 app.prepareAudioRuntimeInput=async function(...args){
  if(!active)return saved.apply(this,args);
  const trace=active;
  assert.equal(trace.prepareStart,undefined);
  trace.prepareStart=now();preparing=true;
  if(copy)trace.copy=copy(trace.prepareStart).catch(()=>null);
  let result;
  try{result=await saved.apply(this,args);}
  finally{trace.prepareEnd=now();preparing=false;}
  const memory=result.prepareMemory,world=result.prepareWorld;
  if(memory)result.prepareMemory=async signal=>{
   trace.memoryStart=now();
   try{return await memory(signal);}
   finally{
    trace.memoryEnd=now();
    const record=result.memoryRecall;
    if(record){
     trace.recall=record.state;
     trace.references=record.selectedReferences;
    }
   }
  };
  if(world)result.prepareWorld=async signal=>{
   trace.worldStart=now();
   try{
    const lease=await gateway.wrap(trace.transport,()=>world(signal));
    trace.qualified=lease.context?.sourceRef==='pwce:prepared-world';
    trace.worldState=observedState(lease.context);
    return lease;
   }finally{trace.worldEnd=now();}
  };
  return result;
 };
 return {
  attach(sessionId){
   const matches=[...app.audioSessions].filter(s=>s.belongsTo(sessionId));
   assert.equal(matches.length,1);
   const [session]=matches,accept=session.message,run=session.runTurn;
   session.message=function(raw){
    // Only the fixed command from the synthetic driver. Input and output
    // bytes and the account's actual IDs never enter the report.
    if(active&&raw.startsWith('{"type":"commitTurn",'))active.commitReceived=now();
    return accept.call(this,raw);
   };
   session.runTurn=function(...args){
    if(active)active.queueReleased=now();
    return run.apply(this,args);
   };
   detachSocket=()=>{session.message=accept;session.runTurn=run;};
  },
  begin(){active={transport:[],preparedReadMs:0,preparedReads:0};},
  async finish(){
   const trace=active;active=undefined;
   const at=trace.committedAt;
   const snapshot=trace.copy?await trace.copy:null;
   if(trace.copy&&!snapshot)throw Object.assign(Error('Backup failed.'),{stage:'backup'});
   return {snapshot,commitReceived:relative(at,trace.commitReceived),queueReleased:relative(at,trace.queueReleased),
    preparedReads:trace.preparedReads,preparedReadMs:trace.preparedReads?trimmed(trace.preparedReadMs):null,
    prepareStart:relative(at,trace.prepareStart),prepareEnd:relative(at,trace.prepareEnd),
    memoryStart:relative(at,trace.memoryStart),memoryEnd:relative(at,trace.memoryEnd),
    worldStart:relative(at,trace.worldStart),worldEnd:relative(at,trace.worldEnd),
    recall:trace.recall??null,references:trace.references??null,qualified:trace.qualified??null,worldState:trace.worldState??null,
    transport:trace.transport.map(r=>({...r,at:relative(at,r.at)}))};
  },
  commit(at){active.committedAt=at;},
  close(){detachSocket?.();app.prepareAudioRuntimeInput=saved;app.admin.getPreparedRelationshipContext=read;}
 };
}

async function installHistory(f,owner,entries){
 const {sessionId,contextRef}=await owner.page.evaluate(()=>({sessionId:window.lifestreamAuth.session.sessionId,
  contextRef:window.lifestreamUserContext.read().contextRef}));
 const auth=f.app.localAuth;
 const subject=auth.bindContext(auth.hostSessionContext(sessionId),contextRef);
 const {conversationId}=owner.endpoint;
 const access=f.app.historyReadAccess(subject,'conversation');
 assert.equal(access.authorizeSelection(f.assistantId,conversationId),true);
 const catalog=access.repository;
 const measure=()=>Number(f.app.database.readGet(
  "SELECT COUNT(*) AS n FROM conversation_timeline WHERE conversation_id=? AND content_state='retained'",conversationId).n);
 const before=measure();
 for(let n=0;n<entries;n++){
  catalog.observe(access.scope,{entryId:randomUUID(),turnId:randomUUID(),conversationId,speaker:'assistant',
   state:'completed',modality:'text',occurredAt:new Date().toISOString(),attribution:'observedAssistantOutput',
   text:'Synthetic archive row '+n+' '+('shelf '.repeat(128)),expectedRevision:0},f.assistantId);
  if(n%16===15)await wait(1);
 }
 assert.equal(measure(),before+entries);
 return {stored:measure(),sessionId};
}

async function startReader(){
 const counters=new Int32Array(new SharedArrayBuffer(8));
 const worker=new Worker(new URL('./visual-performance-local.mjs',import.meta.url),{workerData:counters.buffer});
 let failed=false;worker.on('error',()=>{failed=true;});
 const until=async (status,command)=>{
  const ack=once(worker,'message',{signal:AbortSignal.timeout(30000)});
  if(command)worker.postMessage(command);
  assert.equal((await ack)[0],status);
 };
 try{
  await until('ready');Atomics.store(counters,0,1);await until('began','begin');
 }catch(error){await worker.terminate();throw error;}
 return {count:()=>Atomics.load(counters,1),async close(){
  try{
   assert.equal(failed,false);Atomics.store(counters,0,0);await until('ended','end');
   const done=once(worker,'exit',{signal:AbortSignal.timeout(4000)});
   worker.postMessage('close');await done;
  }finally{await worker.terminate();}
 }};
}

// Only the synthetic application's own online SQLite copy. This measures
// overlap, not paired encrypted recovery or operational backup eligibility.
async function backup(f,at){
 const path=join(f.root,'pressure-'+randomUUID()+'.sqlite');
 try{
  const start=now();
  const pages=await f.app.database.backup(path);
  const end=now();
  const db=new DatabaseSync(path,{readOnly:true});
  try{assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');}
  finally{db.close();}
  return {start:relative(at,start),end:relative(at,end),pages};
 }finally{
  for(const suffix of ['','-wal','-shm'])await rm(path+suffix,{force:true});
 }
}

export async function trial({name,world,recordings,count=24,signal,append=async()=>{},inventory='single',beforeTurn}){
 assert.ok(['single','refreshed'].includes(inventory));
 assert.equal(typeof beforeTurn==='function',!!world&&inventory==='refreshed');
 assert.ok(pressureConditions.includes(name));
 assert.ok(Number.isInteger(count)&&count>=1&&count<=200);
 assert.equal(name==='standalone',!world);
 const listeners=[],after=fn=>listeners.push(fn);
 const fakes={after,diagnostic(){}};
 const attempts=[];
 let failed=false,history=0,reader,voice,metadata,selected;
 const began=new Date().toISOString();
 try{
  const gateway=observeGateway(world?.baseUrl);
  after(()=>gateway.close());
  const appOptions={conversationDeliverySchemaPlan:'conversation-delivery/1',
   conversationMemoryRecall:{mode:'bounded',waitBudgetMs:20,fallback:'ordinary-context',warmOnMiss:false}};
  const f=await workspaceBrowser(fakes,{server:appOptions,syntheticGateway:world});
  assert.equal(f.app.config.profile,'test');
  const observe=timings(f.app,gateway,name==='backup'?at=>backup(f,at):null);after(()=>observe.close());
  voice=await speechTrial(f,{...recordings,owner:true,onCommit:observe.commit,prepare:async owner=>{
   // The history owner and the actual selected account guard every write.
   selected=await installHistory(f,owner,name==='history'?256:0);history=selected.stored;
  }});
  after(()=>voice.close());observe.attach(selected.sessionId);
  if(name==='worker'){reader=await startReader();after(()=>reader.close());}
  const calibration=await voice.calibrate();
  const version=f.page.context().browser().version();
  metadata={version,name,history,inventory,startedAt:began,calibration};
  for(let i=0;i<1+count*2;i++){
   signal?.throwIfAborted();
   const interrupt=i>0&&i%2===0;
   const base={ordinal:i,kind:interrupt?'stop':'ordinary',phase:i?'warm':'cold'};
   if(failed){
    const row={...base,outcome:'censored'};
    attempts.push(row);await append(row);continue;
   }
   let row;
   try{
    // All sampling is performed by the synthetic source. Finish it
    // before starting the next turn's clock, never during an answer.
    if(beforeTurn)await beforeTurn(i);
    observe.begin();
    const before=reader?.count()??0;
    const run=await voice.turn(interrupt,calibration.offset);
    const times=await observe.finish();
    row={...base,outcome:interrupt?'interrupted':'completed',...times,...run,
      workerReads:(reader?.count()??0)-before};
   }catch(error){
    failed=true;
    row={...base,outcome:'failed',stage:typeof error?.stage==='string'&&
     ['backup','receipt','ownership','timeout'].includes(error.stage)?error.stage:'turn'};
   }
   attempts.push(row);await append(row);
  }
  assert.deepEqual(f.errors.map(()=>true),[]);
  const final=await voice.calibrate();
  const report=scoreTurns({...metadata,final},attempts,count);
  return {...metadata,final,completedAt:new Date().toISOString(),count,report,attempts};
 }finally{
  const failures=[];
  for(const release of listeners.reverse())try{await release();}catch{failures.push(true);}
  if(failures.length)throw Error('Turn fixture cleanup failed.');
 }
}
