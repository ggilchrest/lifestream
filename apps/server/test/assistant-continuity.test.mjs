import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import test from 'node:test';
import {assistantIntegration} from './fixtures/assistant-integration.mjs';

const assistants='/api/admin/v1/assistants';
const policy={dimensions:[{key:'warmth',valueType:'number',minimum:0,maximum:1,maxDeltaPerDreamingRun:0.1,sensitive:false,activation:'humanApproval'}]};
async function author(c,tag){
  const {assistantId:id,profile}=await c.api(assistants,{displayName:tag+' initial'},201);
  const base=assistants+'/'+id;
  await c.api(base+'/activate',{profileId:profile.profileId,expectedActiveRevision:null});
  const definition={expectedRevision:1,displayName:tag,adaptivePersonaPolicy:policy,
    corePersona:{...profile.corePersona,canonicalName:tag,identityStatement:'Fixture '+tag+' answers directly.'}};
  await c.api(base+'/preview',{...definition,grants:['synthetic']},422);
  const review=await c.api(base+'/preview',definition);
  assert.equal(review.previewOnly,true);assert.ok(review.changedFields.includes('displayName'));
  assert.equal((await c.api(base)).profiles.length,1);
  const draft=(await c.api(base+'/revisions',definition,201)).profile;
  assert.equal((await c.api(base)).activeProfile.profileId,profile.profileId);
  await c.api(base+'/activate',{profileId:draft.profileId,expectedActiveRevision:0},422);
  await c.api(base+'/activate',{profileId:draft.profileId,expectedActiveRevision:2},409);
  await c.api(base+'/activate',{profileId:draft.profileId,expectedActiveRevision:1});
  assert.equal((await c.api(base)).activeProfile.corePersona.identityStatement,definition.corePersona.identityStatement);
  const relationship=(await c.api(base+'/relationships',{})).relationship;
  const relation=base+'/relationships/'+relationship.relationshipId;
  const adaptation=(await c.api(base+'/adaptations',{dimensionKey:'warmth',priorValue:0.5,proposedValue:0.55,evidence:['review-'+tag]})).adaptation;
  const decision=base+'/adaptations/'+adaptation.id+'/decision';
  await c.api(decision,{status:'active',expectedStatus:'proposed'});
  await c.api(decision,{status:'reversed',expectedStatus:'active'});
  const memories=base+'/memories';
  const initial=(await c.api(memories,{content:tag+' preferred format is red.'},201)).memory;
  await c.api(memories+'/'+initial.id+'/lifecycle',{expectedRevision:1,status:'active'});
  const edit=memories+'/'+initial.id+'/correction';
  const proposal=await c.api(edit,{content:tag+' preferred format is green.'},202);
  assert.equal(proposal.applied,false);
  const corrected=(await c.api(edit,{applyRevision:proposal.event.revision,expectedRevision:2})).memory;
  assert.equal(corrected.provenance.correctionOf,initial.id);
  const pending={content:'Remove after export '+tag,source:'synthetic',sourceFamily:'test',
    uncertainty:'low',expectedRevision:relationship.revision,idempotencyKey:randomUUID()};
  await c.api(relation+'/candidates',pending,409);
  const current=(await c.api(relation)).relationship;
  const record=(await c.api(relation+'/candidates',{...pending,expectedRevision:current.revision,idempotencyKey:randomUUID()})).candidate;
  return {tag,id,profile,draft,base,memories,relation,record,corrected,toolPath:'/api/authority/v1/assistants/'+id};
}
async function inspect(c,member,self,other) {
  assert.equal((await c.api(self.base)).activeProfile.profileId,self.draft.profileId);
  const found=await c.api(self.memories+'/search',{query:'green'});
  assert.deepEqual(found.memories.map(m=>m.id),[self.corrected.id]);
  assert.equal((await c.api(other.memories+'/search',{query:self.tag})).memories.length,0);
  assert.equal((await c.api(self.base+'/adaptations')).adaptations[0].status,'reversed');
  await member.api(self.base,undefined,403);
  assert.equal((await member.api(assistants)).assistants.length,0);
}

test('two synthetic profiles keep reviewed identity, conversation and access across handoff, restart, restore and rollback',{timeout:60000},async t=>{
  const f=await assistantIntegration(t),owner=f.primary,guest=await f.client('member');
  const profiles=[await author(owner,'Chartreuse'),await author(owner,'Cobalt')];
  const exports=[];
  for(const [index,self] of profiles.entries()){
    const other=profiles[1-index];
    await inspect(owner,guest,self,other);
    const source=await f.client(),destination=await f.client();
    await source.configure();await destination.configure();
    const grant=(await source.api(self.toolPath+'/grants',{scope:[f.tool],durationSeconds:60,durationMode:'allowOnce'})).grant;
    const invoke={idempotencyKey:randomUUID(),grantId:grant.id,input:{text:'synthetic'}};
    const route='/tools/'+f.tool+'/invoke';
    await source.api(self.toolPath+route,invoke,403);
    await source.api(self.toolPath+'/grants/'+grant.id+'/decision',{expectedRevision:1,decision:'active'});
    await source.api(other.toolPath+route,{...invoke,idempotencyKey:randomUUID()},403);
    assert.equal(f.invocations,index);
    const allowed=await source.api(self.toolPath+route,{...invoke,idempotencyKey:randomUUID()});
    assert.equal(allowed.result.lifecycle,'succeeded');
    await source.api(self.toolPath+route,{...invoke,idempotencyKey:randomUUID()},403);
    assert.equal(f.invocations,index+1);
    const marker='handoff-marker-'+self.tag;
    const input=await source.chat(self.id,marker);
    assert.ok(input.includes(self.tag));assert.ok(!input.includes(other.tag));
    const ready=await destination.api('/api/runtime/v1/handoff',{operation:'ready',assistantId:self.id});
    const review=await source.api('/api/runtime/v1/handoff',{operation:'prepare',assistantId:self.id,destinationReadinessId:ready.readinessId});
    assert.ok(review.dialogueEntries>0);assert.ok(!JSON.stringify(review).includes(marker));
    const commit='/api/runtime/v1/sessions/'+source.sessionId+'/handoff';
    const {result}=await source.api(commit,review.request);
    assert.equal(result.authorization.grantsTransferred,false);
    assert.equal(result.destinationSession.sessionId,destination.sessionId);
    assert.deepEqual((await source.api(commit,review.request)).result,result);
    assert.equal((await source.request('/api/runtime/v1/messages',{assistantId:self.id,userInput:'ended'})).status,409);
    const continuation=await destination.chat(self.id,'Continue our example.');
    assert.ok(continuation.includes(marker));assert.ok(!continuation.includes(other.tag));
    await inspect(owner,guest,self,other);
    const bundle=await owner.api(self.base+'/export');
    assert.equal(bundle.dataScope,'assistant-profiles');
    assert.doesNotMatch(JSON.stringify(bundle),/grantId|password|installerToken|Remove after export/);
    exports.push(bundle);
  }
  await f.restart();
  const fresh=await f.client(),member=await f.client('member');
  for(const [i,self] of profiles.entries())await inspect(fresh,member,self,profiles[1-i]);
  await f.snapshot();
  for(const self of profiles){
    const current=(await fresh.api(self.relation)).relationship;
    await fresh.api(self.relation+'/privacy',{action:'forget-derived-information',expectedRevision:current.revision,
      idempotencyKey:randomUUID(),targets:[{kind:'record',id:self.record.candidateId,revision:1}]});
    assert.ok(!JSON.stringify(await fresh.api(self.relation)).includes('Remove after export'));
  }
  await f.restore();
  assert.equal((await fresh.request('/api/auth/v1/session')).status,401);
  const recovered=await f.client(),visitor=await f.client('member');
  assert.equal((await recovered.api('/api/runtime/v1/recovery')).quarantined,true);
  await recovered.api('/api/authority/v1/grants',undefined,423);
  for(const [i,self] of profiles.entries()){
    const other=profiles[1-i];
    await inspect(recovered,visitor,self,other);
    assert.ok(!JSON.stringify(await recovered.api(self.relation)).includes('Remove after export'));
    const original=exports[i].profiles.find(p=>p.profileId===self.draft.profileId);
    const payload={schemaVersion:'1.0.0',dataScope:'assistant-profiles',assistantId:self.id,profile:original,expectedRevision:2};
    await recovered.api(other.base+'/import',payload,422);
    const checked=await recovered.api(self.base+'/import',payload);
    assert.equal(checked.previewOnly,true);
    assert.equal((await recovered.api(self.base)).profiles.length,2);
    await recovered.api(self.base+'/rollback',{profileId:self.profile.profileId,expectedActiveRevision:2,expectedRevision:1},409);
    const rollback=await recovered.api(self.base+'/rollback',{profileId:self.profile.profileId,expectedActiveRevision:2},201);
    assert.equal((await recovered.api(self.base)).activeProfile.profileId,self.draft.profileId);
    await recovered.api(self.base+'/activate',{profileId:rollback.profile.profileId,expectedActiveRevision:2});
    const restored=(await recovered.api(self.base)).activeProfile;
    assert.equal(restored.revision,3);assert.equal(restored.displayName,self.tag+' initial');
    assert.equal((await recovered.api(self.memories+'/search',{query:'green'})).memories[0].id,self.corrected.id);
    await visitor.api(self.base,undefined,403);
  }
  assert.equal(f.invocations,2);
});

test('definition review respects destination scope and shows only editable differences',async t=>{
  const {primary:c}=await assistantIntegration(t);
  const a=await c.api(assistants,{displayName:'Original',corePersona:{identityStatement:'Keep this description.'}});
  const b=await c.api(assistants,{displayName:'Unrelated'});
  const path=assistants+'/'+a.assistantId;
  await c.api(path+'/activate',{profileId:a.profile.profileId,expectedActiveRevision:null});
  const active=(await c.api(path)).activeProfile;
  const envelope={schemaVersion:'1.0.0',assistantId:a.assistantId,dataScope:'assistant-profiles',expectedRevision:1};
  const preview=profile=>c.api(path+'/import',{...envelope,profile});
  const same=await preview(active);
  assert.deepEqual(same.changedFields,[]);
  const named=await preview({displayName:'Edited'});
  assert.equal(named.draft.corePersona.identityStatement,'Keep this description.');
  assert.deepEqual(named.changedFields,['displayName']);
  assert.equal(named.draft.status,'draft');
  const dimension={key:'warmth',valueType:'number',minimum:0,maximum:1,maxDeltaPerDreamingRun:0.05};
  for(const profile of [b.profile,{...active,schemaVersion:'0.0.0'},{displayName:'Ignored grant',providerProfile:{grants:['admin']}},
    {voiceProfile:'saved-voice:unbound'},{presentationProfile:{script:'disallowed'}},{providerProfile:{inference:'invented'}},
    {adaptivePersonaPolicy:{dimensions:[dimension,dimension]}},{adaptivePersonaPolicy:{dimensions:[{...dimension,authority:'new'}]}},
    {adaptivePersonaPolicy:{dimensions:[{...dimension,baseline:2}]}},{}]){
    await c.api(path+'/import',{...envelope,profile},422);
  }
  await c.api(path+'/import',{...envelope,grants:['ignored'],profile:active},422);
  await c.api(path+'/revisions',{displayName:'Delayed',expectedRevision:1,expectedActiveRevision:null},409);
  const after=await c.api(path);assert.equal(after.profiles.length,1);assert.deepEqual(after.activeProfile,active);
});
