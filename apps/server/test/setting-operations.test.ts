import {test,type TestContext} from 'node:test';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
import {startLocalAuthFixture} from './fixtures/local-auth-profile.ts';

async function fixture(t:TestContext){
 const old=process.umask(0o077);t.after(()=>process.umask(old));
 const {app,installerToken,password}=await startLocalAuthFixture(t,'settings-review-',true);
 const origin='http://127.0.0.1:'+app.address().port;
 const login=async(first=false)=>{
  const headers:Record<string,string>={origin,'content-type':'application/json'};
  const send=(path:string,data?:object,extra?:Record<string,string>)=>fetch(origin+path,{
   headers:{...headers,...extra},signal:AbortSignal.timeout(10000),...(data?{method:'POST',body:JSON.stringify(data)}:{})});
  const res=await send('/api/auth/v1/'+(first?'setup':'sign-in'),{username:'test-owner',password,...(first?{installerToken}:{})});
  assert.ok(res.ok,await res.clone().text());
  headers.cookie=res.headers.get('set-cookie')!.split(';')[0]!;
  headers['x-lifestream-csrf']=(await res.json()).session.csrfToken;
  headers['x-lifestream-user-context']=(await (await send('/api/auth/v1/user-context')).json()).contextRef;
  const session=await send('/api/runtime/v1/session-context',{mode:'text',audienceScope:'authenticatedSession',
   endpointClass:'desktopCompanion',bindingKey:randomUUID(),expectedRevision:0});
  assert.equal(session.status,200,await session.clone().text());
  return send;
 };
 const send=await login(true);
 const assistant=await send('/api/admin/v1/assistants',{displayName:'Test Assistant'});
 assert.equal(assistant.status,201);
 const {assistantId,profile}=await assistant.json();
 const base='/api/admin/v1/assistants/'+assistantId;
 const active=await send(base+'/activate',{profileId:profile.profileId,expectedActiveRevision:null});
 assert.equal(active.status,200);
 return {login,send,base,assistantId};
}
const receipt=(id:string)=>'/api/auth/v1/settings-operations/'+id;
const operation=(id:string)=>({'x-lifestream-settings-operation':id});

test('the original operation survives a lost response without storing a second profile, secret or permission',async t=>{
 const {send,login}=await fixture(t);
 const path='/api/admin/v1/people/me',id=randomUUID();
 const draft={expectedActiveRevision:null,assistantScopes:[],declarations:[{key:'display',value:'Synthetic answer',sensitivity:'personal'}]};
 const before=await send(receipt(id));assert.equal((await before.json()).outcome,'unknown');
 const submitted=await send(path,draft,operation(id));
 assert.equal(submitted.status,201,await submitted.clone().text());await submitted.body?.cancel();
 const result=await (await send(receipt(id))).json();
 assert.deepEqual(Object.keys(result).sort(),['observedAt','operationId','outcome','revision','schemaVersion']);
 assert.equal(result.operationId,id);assert.equal(result.outcome,'applied');assert.equal(result.revision,2);
 assert.equal((await send(path,draft,operation(id))).status,409);
 assert.equal((await send(path,{...draft,declarations:[]},operation(id))).status,409);
 assert.equal((await (await send(path)).json()).profiles.length,1);
 const other=await login();
 assert.equal((await (await other(receipt(id))).json()).outcome,'unknown');
 assert.equal((await send(receipt(id),undefined,{'x-lifestream-user-context':randomUUID()})).status,409);
 assert.equal((await send(path,draft,{...operation(randomUUID()),'x-lifestream-csrf':'no'})).status,403);
});
test('a stale revision has its own refusal and an explicit relationship resume never accepts candidates',async t=>{
 const {send,base}=await fixture(t);
 const rels=base+'/relationships';
 const started=await (await send(rels,{})).json(),path=rels+'/'+started.relationship.relationshipId;
 const post=(op:string,revision:number,id=randomUUID())=>send(path+'/'+op,{expectedRevision:revision,idempotencyKey:id},operation(id));
 const skipped=await post('skip',1);assert.equal(skipped.status,200);
 const key=randomUUID();assert.equal((await post('resume',1,key)).status,409);
 assert.equal((await (await send(receipt(key))).json()).outcome,'refused');
 const resumed=await post('resume',2);assert.equal(resumed.status,200,await resumed.clone().text());
 const state=(await resumed.json()).relationship;
 assert.equal(state.revision,3);assert.equal(state.status,'active');assert.deepEqual(state.candidates,[]);
 assert.equal((await post('resume',3)).status,409);
});
test('settings discovery and scoped proposal reads cannot authorize an operation',async t=>{
 const {send,assistantId}=await fixture(t);
 const path='/api/authority/v1/assistants/'+assistantId+'/availability';
 const result=await (await send(path)).json();
 assert.equal(result.assistantId,assistantId);assert.equal(result.grantsAuthority,false);
 assert.equal(result.operations.grants.inspect,true);assert.equal(result.operations.skills.inspect,true);
 assert.equal((await send(path+'?change=1')).status,422);
 const proposals=await send('/api/auth/v1/proposals');assert.equal(proposals.status,200);
 assert.deepEqual((await proposals.json()).proposals,[]);
 assert.equal((await send('/api/auth/v1/proposals?target=other')).status,422);
});
