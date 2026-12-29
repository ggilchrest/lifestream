import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {createHash} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
// Exact original route and worker method bodies, with actual SQLite. Constructor,
// unrelated visual engine, Auth/CSRF and HTTP transport are controlled ports;
// this is not a running-server, authentication or provider acceptance claim.
const workerSource=readFileSync(new URL('../../server/src/runtime/automatic-memory.ts',import.meta.url),'utf8');
const serverSource=readFileSync(new URL('../../server/src/index.ts',import.meta.url),'utf8');
const line=start=>{const found=workerSource.split('\n').find(s=>s.startsWith(start));assert.ok(found,start);return found;};
const hashAndKey=line('const hash=')+'\n'+line('const key=');
const sweep=workerSource.slice(workerSource.indexOf(' private sweepExpired(){'),workerSource.indexOf(' private attribution('));
assert.ok(sweep.startsWith(' private sweepExpired(){')&&sweep.includes('retention_expired'));
const methods=hashAndKey+'\nclass Worker{'+line(' policy(')+line(' inspect(')+line(' retry(')+sweep+'}\n globalThis.Worker=Worker;globalThis.scopeKey=key;';
const klass=runInNewContext(stripTypeScriptTypes(methods,{mode:'transform'})+'\n({Worker,scopeKey});',{createHash});
const start=serverSource.indexOf('    if(path==="/api/runtime/v1/memory"){');assert.ok(start>0);
const routeSource=serverSource.slice(start,serverSource.indexOf('\n    if(',start+10));assert.ok(routeSource.includes("this.automaticMemory.retry(scope,body.id)"));assert.ok(routeSource.trimEnd().endsWith('}'));
class AuthenticationError extends Error{constructor(status=401,code='unauthorized'){super(code);this.status=status;}}
const route=runInNewContext(stripTypeScriptTypes('globalThis.route=async function(request,response,path,method,readBody,asObject,json){'+routeSource+'};')+';route;',{AuthenticationError,URL,Object,Number,String});
const owner={principalId:'00000000-0000-4000-8000-000000000001',assistantId:'00000000-0000-4000-8000-000000000003',relationshipId:'00000000-0000-4000-8000-000000000007'},jobId='a'.repeat(64);
function fixture(t,{state='failed',attempts=2,prepared=null,expired=false,paused=false}={}){
 const db=new DatabaseSync(':memory:');t.after(()=>db.close());db.exec('CREATE TABLE automatic_memory_work(id TEXT PRIMARY KEY,scope_key TEXT,state TEXT,attempts INTEGER,expires_at INTEGER,input_text TEXT,prepared_json TEXT,result_json TEXT,reason TEXT,created_at INTEGER);CREATE TABLE automatic_memory_policies(scope_key TEXT,enabled INTEGER,revision INTEGER,approved_at TEXT)');
 db.prepare('INSERT INTO automatic_memory_work VALUES(?,?,?,?,?,?,?,?,?,?)').run(jobId,klass.scopeKey(owner),state,attempts,Date.now()+(expired?-1000:60000),'CONTROLLED_SOURCE',prepared,null,'old_failure',1790000000000);
 const worker=new klass.Worker();Object.assign(worker,{database:{connection:db},visual:{sweep(){},inspect:()=>({policy:{revision:0},episodes:[],complete:true}),policy:()=>({revision:0})},visualIntakeReceipts:new Map(),visualPending:new Map(),scopeAllowed:()=>true,contentAllowed:()=>true});let permitted=true,ownedRelationship=true,csrf=true;const counts={csrf:0};
 const host={automaticMemory:worker,personalDesktopPaused:actor=>paused&&actor.principalId===owner.principalId,requestContext:()=>({principalId:owner.principalId}),localAuth:{bindContext:actor=>actor,effectiveUser:actor=>actor.principalId,assertCurrent(){},canAdminister:()=>permitted,csrf(){counts.csrf++;if(!csrf)throw new AuthenticationError(403,'csrf_refused');}},admin:{conversationRelationshipId:(assistant,relationship,principal)=>ownedRelationship&&assistant===owner.assistantId&&relationship===owner.relationshipId&&principal===owner.principalId?relationship:null}};
 const call=async(body={assistantId:owner.assistantId,relationshipId:owner.relationshipId,operation:'retry',id:jobId},method='POST')=>route.call(host,{url:'/api/runtime/v1/memory?'+new URLSearchParams({assistantId:owner.assistantId,relationshipId:owner.relationshipId}),headers:{'x-lifestream-csrf':'controlled-csrf'},body},{},'/api/runtime/v1/memory',method,async r=>r.body,v=>v&&typeof v==='object'&&!Array.isArray(v)?v:null,(_res,status,body)=>({status,body}));
 return {call,db,worker,counts,host,set permitted(v){permitted=v;},set ownedRelationship(v){ownedRelationship=v;},set csrf(v){csrf=v;},row:()=>db.prepare('SELECT * FROM automatic_memory_work').get()};
}
test('original POST requeues exact failed work and returns original inspection, not saved/completed',async t=>{
 for(const prepared of [null,'{"prepared":"controlled"}'])await t.test(String(prepared),async t=>{const f=fixture(t,{prepared});const value=await f.call();assert.equal(value.status,200);assert.equal(value.body.policy.enabled,false);assert.equal(value.body.jobs.length,1);assert.equal(value.body.jobs[0].id,jobId);assert.equal(value.body.jobs[0].state,prepared===null?'queued':'prepared');assert.equal(f.row().reason,'retry_requested');assert.equal(f.row().attempts,2);assert.equal(f.counts.csrf,1);assert.equal((await f.call()).status,409);});
});
test('original worker refuses nonfailed, exhausted, expired and foreign-scope job retries',async t=>{
 for(const kind of ['queued','saved','cancelled','attempts','expired','foreign'])await t.test(kind,async t=>{const f=fixture(t,{state:['queued','saved','cancelled'].includes(kind)?kind:'failed',attempts:kind==='attempts'?6:2,expired:kind==='expired'});if(kind==='foreign')f.db.prepare('UPDATE automatic_memory_work SET scope_key=?').run(klass.scopeKey({...owner,principalId:'foreign'}));const before=f.row();const value=await f.call();assert.equal(value.status,409);assert.equal(value.body.code,'memory_retry_unavailable');if(kind==='expired'){assert.equal(f.row().state,'expired');assert.equal(f.row().input_text,'');}else assert.equal(f.row().state,before.state);});
});
test('original route retains request key validation, relationship ownership, administration and CSRF checks',async t=>{
 for(const kind of ['extraIdempotency','badId','relationship','administration','csrf','method'])await t.test(kind,async t=>{const f=fixture(t);if(kind==='relationship')f.ownedRelationship=false;if(kind==='administration')f.permitted=false;if(kind==='csrf')f.csrf=false;const body={assistantId:owner.assistantId,relationshipId:owner.relationshipId,operation:'retry',id:jobId,...(kind==='extraIdempotency'?{idempotencyKey:'not-supported'}:kind==='badId'?{id:42}:{})};if(['administration','csrf'].includes(kind))await assert.rejects(f.call(body),error=>error.status===403);else assert.equal((await f.call(body,kind==='method'?'DELETE':'POST')).status,kind==='relationship'?409:kind==='method'?405:422);assert.equal(f.row().state,'failed');});
});


test('a paused desktop refuses both inspection and retry without touching work',async t=>{
 const f=fixture(t,{paused:true}),before=f.row();
 for(const method of ['GET','POST']){
  await assert.rejects(f.call(undefined,method),error=>error instanceof AuthenticationError&&
    error.status===403&&error.message==='memory_scope_unavailable');
  assert.deepEqual(f.row(),before);
 }
});
