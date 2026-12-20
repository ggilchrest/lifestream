import test from 'node:test';
import assert from 'node:assert/strict';
import {createDailySetupFactsReader} from '../owners/setup-owner-facts.js';
const paths=['/api/auth/v1/session','/api/runtime/v1/session-context','/api/runtime/v1/audience/personal-session','/api/admin/v1/people/me','/api/runtime/v1/presentation'];
function fixture(options={}){
 const owner={binding:{},principalId:'actor',sessionId:'session',effectiveUserId:'subject',assistantId:'assistant',profileId:'assistant-profile',profileRevision:7,relationship:{id:'relationship',revision:2,status:'active',userId:'subject'},endpointId:'endpoint',endpointRevision:3,sessionRevision:4};
 const bodies=[{principalId:'actor',sessionId:'session'}, {ended:false,revision:4,contextGeneration:4,shellPreferenceScope:{producerPin:{valid:true},authenticatedSessionId:'session',scope:{actorId:'actor',effectiveUserId:'subject',endpointRef:'endpoint'}},endpoint:{endpointId:'endpoint',configurationRevision:3},runtimeSelfContext:{modalityFacts:{speechGeneration:{configured:true}}}}, {revision:5,privateAllowed:true,personalSessionEpoch:'epoch',personalSessionState:'unlocked',personalSessionId:'declaration'}, {identity:{principalId:'subject',userId:'person'},profiles:[{profileId:'personal-profile',revision:9,userId:'person',status:'active',body:'PRIVATE PERSONAL PROSE'}]}, {endpointId:'endpoint',neutral:{id:'neutral',digest:'neutral-v1'},packages:[],selection:{default:{id:'neutral',digest:'neutral-v1',revision:1},override:null,overrideRevision:0}}];
 let live=true,intent=true,hook=null;const calls=[];
 const reader=createDailySetupFactsReader({capture:()=>owner,isCurrentOwner:value=>value===owner&&live,readRelationshipFact:options.readRelationshipFact,admitProducer:(kind,pin)=>kind==='shell-preferences'&&pin?.valid===true,api:async(...args)=>{assert.equal(args.length,1,'GET default only, no write arguments');calls.push(args[0]);const i=paths.indexOf(args[0]);assert.notEqual(i,-1);if(hook)await hook(i);if(bodies[i] instanceof Error)throw bodies[i];return structuredClone(bodies[i]);}});
 return {owner,bodies,calls,reader,retire:()=>{live=false;},cancel:()=>{intent=false;},hook:value=>{hook=value;},read:()=>reader.readFacts({scopeKey:'opaque-ui-key',isCurrent:()=>intent})};
}
const map=result=>Object.fromEntries(result.facts.map(fact=>[fact.id,fact]));
const allUnavailable=result=>assert.ok(result.facts.every(fact=>fact.state==='unavailable'));
test('current original metadata yields bounded facts with separate personal profile and no activation',async()=>{
 const f=fixture(),result=await f.read(),facts=map(result);assert.equal(result.scopeKey,'opaque-ui-key');assert.deepEqual(f.calls,paths);
 for(const id of ['account','assistant','device','privacy','profile','relationship','voice','appearance'])assert.equal(facts[id].state,'complete',id);
 assert.ok(facts.profile.basis.includes('personal-profile'));assert.ok(!facts.profile.basis.includes('assistant-profile'));
 assert.ok(facts.assistant.basis.includes('assistant-profile'));assert.ok(!JSON.stringify(result).includes('PRIVATE PERSONAL PROSE'));
 assert.ok(!JSON.stringify(result).includes('binding'));for(const fact of result.facts){assert.deepEqual(Object.keys(fact),['id','state','basis']);assert.ok(fact.basis.length<=4096);}
 for(const id of ['camera','intake','pairing','notifications'])assert.equal(facts[id],undefined);
});
for(const [name,mutate] of [
 ['auth actor',f=>f.bodies[0].principalId='other'],['auth session',f=>f.bodies[0].sessionId='other'],
 ['shell actor',f=>f.bodies[1].shellPreferenceScope.scope.actorId='other'],['effective user',f=>f.bodies[1].shellPreferenceScope.scope.effectiveUserId='other'],
 ['shell session',f=>f.bodies[1].shellPreferenceScope.authenticatedSessionId='other'],['endpoint',f=>f.bodies[1].endpoint.endpointId='other'],
 ['shell endpoint',f=>f.bodies[1].shellPreferenceScope.scope.endpointRef='other'],['session revision',f=>f.bodies[1].revision++],
 ['context generation',f=>f.bodies[1].contextGeneration++],['endpoint revision',f=>f.bodies[1].endpoint.configurationRevision++],
 ['producer pin',f=>f.bodies[1].shellPreferenceScope.producerPin.valid=false],['ended',f=>f.bodies[1].ended=true]
])test(name+' mismatch retires facts',async()=>{const f=fixture();mutate(f);allUnavailable(await f.read());assert.ok(f.calls.length<=2);});
for(let i=0;i<paths.length;i++){
 test('owner replacement during await '+i+' prevents publication and later requests',async()=>{const f=fixture();f.hook(async n=>{if(n===i)f.retire();});allUnavailable(await f.read());assert.equal(f.calls.length,i+1);});
 test('intent cancellation during await '+i+' prevents publication',async()=>{const f=fixture();f.hook(async n=>{if(n===i)f.cancel();});allUnavailable(await f.read());assert.equal(f.calls.length,i+1);});
}
test('unavailable privacy never borrows recovery-journal currency',async()=>{const f=fixture();f.bodies[2]=Object.assign(Error('offline'),{status:503});f.bodies[1].privacy={currency:'current',epoch:1};const facts=map(await f.read());assert.equal(facts.privacy.state,'unavailable');assert.equal(facts.device.state,'complete');assert.equal(facts.profile.state,'complete');assert.ok(!f.calls.some(path=>path.includes('/privacy')));});
test('explicit locked disclosure remains missing and does not unlock',async()=>{const f=fixture();Object.assign(f.bodies[2],{privateAllowed:false,personalSessionState:'locked',personalSessionId:null});assert.equal(map(await f.read()).privacy.state,'missing');assert.deepEqual(f.calls,paths);});
for(const i of [2,3,4])test('optional owner denial retires all facts '+i,async()=>{const f=fixture();f.bodies[i]=Object.assign(Error('denied'),{status:403});allUnavailable(await f.read());assert.equal(f.calls.length,i+1);});
test('wrong personal profile owner and foreign relationship cannot complete',async()=>{const f=fixture();f.bodies[3].identity.principalId='other';f.owner.relationship.userId='other';const facts=map(await f.read());assert.equal(facts.profile.state,'unavailable');assert.equal(facts.relationship.state,'unavailable');});
test('foreign endpoint presentation and unknown selection remain unavailable',async()=>{for(const mutate of [f=>f.bodies[4].endpointId='other',f=>f.bodies[4].selection.default.digest='unknown']){const f=fixture();mutate(f);assert.equal(map(await f.read()).appearance.state,'unavailable');}});
test('voice is configured metadata only, no voice catalog or provider probing',async()=>{const f=fixture();f.bodies[1].runtimeSelfContext.modalityFacts.speechGeneration.configured=false;assert.equal(map(await f.read()).voice.state,'unavailable');assert.deepEqual(f.calls,paths);});
test('overlapping refresh retires older work',async()=>{const f=fixture();let release,entered;const ready=new Promise(r=>entered=r);let once=true;f.hook(async i=>{if(i===0&&once){once=false;entered();await new Promise(r=>release=r);}});const old=f.read();await ready;const newer=await f.read();release();allUnavailable(await old);assert.equal(map(newer).account.state,'complete');});
test('construction is inert and retired intent performs no requests',async()=>{const f=fixture();assert.deepEqual(f.calls,[]);f.cancel();allUnavailable(await f.read());assert.deepEqual(f.calls,[]);});
test('non-authority failure of personal profile or presentation preserves unrelated current facts',async()=>{for(const i of [3,4]){const f=fixture();f.bodies[i]=Object.assign(Error('unavailable'),{status:503});const facts=map(await f.read());assert.equal(facts[i===3?'profile':'appearance'].state,'unavailable');assert.equal(facts.account.state,'complete');assert.equal(facts.privacy.state,'complete');}});

test('registered relationship setup metadata replaces captured active-only summary without content or activation',async()=>{
 let reads=0;const f=fixture({readRelationshipFact:async intent=>{reads++;assert.equal(intent.isCurrent(),true);return {id:'relationship',state:'complete',basis:'durable-skipped-revision-3',private:'PRIVATE CANDIDATE'};}});f.owner.relationship=null;const result=await f.read();assert.equal(reads,1);assert.deepEqual(map(result).relationship,{id:'relationship',state:'complete',basis:'durable-skipped-revision-3'});assert.doesNotMatch(JSON.stringify(result),/PRIVATE CANDIDATE/);assert.deepEqual(f.calls,paths);
});
test('pending relationship metadata is missing instead of borrowing captured active completion',async()=>{
 const f=fixture({readRelationshipFact:async()=>({id:'relationship',state:'missing',basis:'pending-review-revision-2'})});assert.equal(map(await f.read()).relationship.state,'missing');
});
test('unavailable, malformed or failed relationship callback does not borrow old completion or lose unrelated facts',async()=>{
 for(const callback of [async()=>null,async()=>({id:'relationship',state:'approved',basis:'x'}),async()=>({id:'other',state:'complete',basis:'x'}),async()=>{throw Error('PRIVATE');},async()=>({id:'relationship',state:'unavailable',basis:'unavailable'})]){const f=fixture({readRelationshipFact:callback});const facts=map(await f.read());assert.equal(facts.relationship.state,'unavailable');assert.equal(facts.account.state,'complete');assert.equal(facts.privacy.state,'complete');}
});
test('relationship callback guard retires with original owner or caller before further metadata reads',async()=>{
 for(const stop of ['retire','cancel']){let entered,release;const ready=new Promise(r=>entered=r),held=new Promise(r=>release=r);let request;const f=fixture({readRelationshipFact:async intent=>{request=intent;entered();await held;return {id:'relationship',state:'complete',basis:'old'};}});const reading=f.read();await ready;f[stop]();assert.equal(request.isCurrent(),false);release();allUnavailable(await reading);assert.deepEqual(f.calls,paths.slice(0,2));}
});
test('auth or endpoint mismatch prevents relationship callback reads',async()=>{
 let reads=0;const f=fixture({readRelationshipFact:async()=>{reads++;return null;}});f.bodies[1].endpoint.configurationRevision++;allUnavailable(await f.read());assert.equal(reads,0);
});
