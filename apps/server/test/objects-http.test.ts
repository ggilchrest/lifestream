import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomUUID,randomBytes} from 'node:crypto';
import {createLifestreamServer} from '../src/index.ts';
import {loadProfile} from '../src/config/loader.ts';
import {objectFixture,capture} from '../../../packages/providers-pwce/test/fixtures/objects.ts';

async function fixture(t:any,enabled=true){
 const directory=await mkdtemp(join(tmpdir(),'objects-http-'));t.after(()=>rm(directory,{recursive:true,force:true}));
 const config=loadProfile('test');config.authority.authentication='local-password';
 config.storage={databasePath:join(directory,'state.sqlite'),artifactDirectory:join(directory,'artifacts')};
 const pwce=objectFixture(),installerToken=randomUUID(),password=randomBytes(24).toString('hex'),clock=Date.now();
 const app=createLifestreamServer({config,localAuth:{stateDirectory:join(directory,'auth'),installerToken,now:()=>clock},audiencePrivacy:{sourceIds:[]},
   ...(enabled?{objectAssistance:pwce.options,objectAssistanceSchemaPlan:'object-assistance/1' as const}:{})});
  await app.start();t.after(()=>app.shutdown());const base=`http://127.0.0.1:${app.address().port}`;
  const client=async(username='owner',selectedPassword=password,setup=false)=>{
    const headers:Record<string,string>={origin:base,'content-type':'application/json'};
    const request=(path:string,body?:unknown,extra:Record<string,string>={})=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{...headers,...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
    const enrolled=await request('/api/auth/v1/'+(setup?'setup':'sign-in'),{username,password:selectedPassword,...(setup?{installerToken}:{})});assert.equal(enrolled.status,setup?201:200);
    headers.cookie=enrolled.headers.get('set-cookie')!.split(';')[0]!;const {session}=await enrolled.json();headers['x-lifestream-csrf']=session.csrfToken;
    const read=async(path:string,body?:unknown,status=200)=>{const response=await request(path,body),value=await response.json();assert.equal(response.status,status,JSON.stringify(value));return value;};
    const endpoint=await read('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',bindingKey:randomUUID()});await read('/api/runtime/v1/audience',{mode:'solo',seconds:300});
    return {headers,request,read,session,endpoint};
  };
  const owner=await client('owner',password,true),created=await owner.read('/api/admin/v1/assistants',{displayName:'Synthetic object Assistant'},201),assistantId=created.assistantId;
  await owner.read(`/api/admin/v1/assistants/${assistantId}/activate`,{profileId:created.profile.profileId,expectedActiveRevision:null});


 const {relationship:{relationshipId}}=await owner.read('/api/admin/v1/assistants/'+assistantId+'/relationships',{},201);
 const path='/api/runtime/v1/objects?assistantId='+assistantId+'&relationshipId='+relationshipId+'&siteRef=home.one';
 const post=async(body?:unknown,status=200)=>owner.read(path,body,status);
 const offer=async()=>post({operation:'propose',actionRef:randomUUID(),effect:capture});
 return {app,path,post,offer,pwce,client,owner,assistantId,relationshipId};
}
const choice=(offered:any,operation='approve')=>({operation,actionRef:offered.action.actionRef,expectedRevision:offered.action.revision,requestDigest:offered.review.requestDigest});

test('object assistance is opt-in and the authenticated list discloses no provider credentials or caller authority',async t=>{
 const off=await fixture(t,false);
 assert.equal((await off.post(undefined,503)).code,'object_assistance_disabled');
 assert.equal(off.pwce.calls.length,0);
 const f=await fixture(t);
 const view=await f.post();
 assert.deepEqual(view.sites,['home.one']);assert.equal(view.siteRef,'home.one');
 assert.equal(view.memoryEnabled,false);
 assert.doesNotMatch(JSON.stringify(view),/trusted\.fixture|workload|ownerBinding|authorityContext|approvalRef|snapshotDigest/);
 const result=await f.post({operation:'lookup',phrase:'tool'});
 assert.equal(result.location.state,'unavailable');assert.equal(f.pwce.state.contact,0);
 await f.owner.read(f.path+'&siteRef=other',undefined,422);
 const denied=await f.owner.request(f.path,{operation:'lookup',phrase:'tool'},{'x-lifestream-csrf':'invalid'});
 assert.equal(denied.status,403);
 assert.equal((await f.owner.request(f.path,undefined,{'x-lifestream-user-context':randomUUID()})).status,409);
});

test('the exact approved action survives a lost response, second sign-in and repeat confirmation without a second dispatch',async t=>{
 const f=await fixture(t);
 const offered=await f.offer();
 assert.equal(offered.action.state,'review');assert.equal(f.pwce.state.contact,0);
 assert.equal(offered.review.targets[0].spaceRef,'shop');
 assert.equal(offered.review.effect.parameters.frameBudget,1);
 const approval=choice(offered);
 await f.post({...approval,requestDigest:'a'.repeat(64)},409);
 await f.post({...approval,approvedBy:'someone'},422);
 const other=await f.client();
 assert.equal((await other.request(f.path,approval)).status,404);
 f.pwce.state.drop=true;
 const lost=await f.post(approval);
 assert.equal(lost.action.state,'outcomeUnknown');assert.equal(f.pwce.state.contact,1);
 const status=await f.post({operation:'status',actionRef:approval.actionRef});
 assert.equal(status.action.state,'completed');
 assert.equal(status.result.mediaRef,f.pwce.media.mediaRef);
 assert.doesNotMatch(JSON.stringify(status),/authorityContextRef|trusted\.fixture|workload|integrity|ownerBinding/);
 await f.post(approval,409);
 assert.equal(f.pwce.state.contact,1);
 assert.equal((await f.post()).history[0].state,'completed');
});

test('audience loss fences approval and late results and does not let the new view reapprove the original',async t=>{
 const f=await fixture(t);
 const approval=choice(await f.offer());
 await f.owner.read('/api/runtime/v1/audience',{mode:'shared'});
 await f.post(approval,403);assert.equal(f.pwce.state.contact,0);
 await f.owner.read('/api/runtime/v1/audience',{mode:'solo',seconds:300});
 await f.post(approval,404);assert.equal(f.pwce.state.contact,0);
 const next=choice(await f.offer());
 const event=()=>{let resolve!:()=>void;const promise=new Promise<void>(accept=>{resolve=accept;});return {resolve,promise};};
 const entered=event(),release=event();
 f.pwce.state.hook=async op=>{if(op==='effect.dispatch'){entered.resolve();await release.promise;}};
 const waiting=f.owner.request(f.path,next);
 try{
  await Promise.race([entered.promise,waiting.then(()=>assert.fail('no provider dispatch'))]);
  await f.owner.read('/api/runtime/v1/audience',{mode:'shared'});
 }finally{release.resolve();}
 const response=await waiting;
 assert.equal(response.status,403);
 assert.doesNotMatch(await response.text(),/pwce:frame|source\.one|shop/);
});

test('a decline, a stale proposal, unknown resolver fields and missing memory consent admit no target call',async t=>{
 const f=await fixture(t);
 const offered=await f.offer();
 const decline=await f.post(choice(offered,'decline'));
 assert.equal(decline.action.state,'declined');
 await f.post(choice(offered),409);
 await f.post({operation:'propose',actionRef:randomUUID(),effect:{...capture,actor:'unauthorized'}},422);
 await f.post({operation:'lookup',phrase:'thing',capture:true},422);
 await f.post({operation:'propose',actionRef:randomUUID(),effect:capture,meaning:'my reference'},422);
 assert.equal(f.pwce.state.contact,0);
});

test('a named pre-admission target change is unavailable while a transport loss remains uncertain',async t=>{
 const f=await fixture(t);const choiceA=choice(await f.offer());
 f.pwce.state.hook=async()=>{};
 // The synthetic producer refuses before contact when the target has moved.
 f.pwce.state.refusal='object_target_changed';
 const reply=await f.post(choiceA);
 assert.equal(reply.action.state,'unavailable');assert.equal(reply.reason,'targetChanged');
 assert.equal(f.pwce.state.contact,0);
 await f.post(choiceA,409);
});

test('temporary recovery hold blocks only new dispatch and an expired hold cannot disable later actions',async t=>{
 const f=await fixture(t),request=await f.offer();
 const {acquireHold,releaseHold,dispatchHeld}=await import('../src/admin/recovery-hold.ts');
 const file=(f.app as any).database.path,job=randomUUID();
 const held=acquireHold(file,job);
 assert.ok(dispatchHeld(file));
 assert.throws(()=>acquireHold(file,randomUUID()));
 assert.throws(()=>releaseHold(file,randomUUID()));
 assert.equal(dispatchHeld(file,held.until),false);
 assert.equal((await f.owner.request(f.path,choice(request))).status,503);
 assert.equal((await f.post()).history.length,1);assert.equal(f.pwce.state.contact,0);
 releaseHold(file,job);
 assert.ok(!dispatchHeld(file));
 assert.equal((await f.post(choice(request))).action.state,'completed');
 assert.equal(f.pwce.state.contact,1);
});
