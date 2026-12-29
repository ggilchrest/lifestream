import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {administratorFixture,base} from './fixtures/administrator-workspace.ts';

test('acting setup, candidate review, conflict, correction, suppression and forgetting are attributed and revision guarded',{timeout:30000},async t=>{
 const {owner,one,assistant,assistantId,login}=await administratorFixture(t);
 const realUser=await login('fixture-one');
 const self=(await owner.ok(assistant+'/relationships',{})).relationship;
 const prior=owner.envelope;
 await owner.change(one);
 const created=(await owner.ok(assistant+'/relationships',{})).relationship;
 assert.notEqual(created.relationshipId,self.relationshipId);
 assert.equal(created.userId,one);
 const rel=assistant+'/relationships/'+created.relationshipId;
 assert.equal((await owner.send(assistant+'/relationships/'+self.relationshipId)).status,404);
 assert.equal((await owner.send(rel,undefined,{'x-lifestream-user-context':prior.contextRef})).status,409);
 assert.equal((await owner.send(assistant+'/relationships',{userId:owner.id})).status,403);
 let revision=created.revision;
 const add=async(content:string)=>{
  const submitted=await owner.ok(rel+'/candidates',{expectedRevision:revision,idempotencyKey:randomUUID(),content,source:'Fixture',
    sourceFamily:randomUUID(),uncertainty:'low',category:'declaration'});
  assert.equal(submitted.candidate.assertedBy,owner.id);
  assert.equal(submitted.candidate.administrativeOrigin,true);
  const chosen=await owner.ok(rel+'/candidates/'+submitted.candidate.candidateId+'/decision',{
    expectedRevision:submitted.relationshipRevision,idempotencyKey:randomUUID(),decision:'approved'});
  assert.equal(chosen.candidate.history.at(-1).actor,owner.id);
  revision=chosen.relationshipRevision;return chosen.candidate;
 };
 const left=await add('Synthetic sole herb preference'),right=await add('Synthetic contrary herb preference');
 assert.equal(left.sourceFamily,right.sourceFamily);
 const command=async(id:string,version:number,operation:string,extra:object={})=>{
   const path=rel+'/records/'+id+'/operations',data={operation,idempotencyKey:randomUUID(),expectedRevision:revision,expectedRecordRevision:version,...extra};
   const result=await owner.ok(path,data);revision=result.relationship.revision;
   assert.equal((await owner.send(path,{...data,idempotencyKey:randomUUID()})).status,409);
   return result.relationship.candidates;
 };
 const find=(rows:Array<{candidateId:string;revision:number}>,id:string)=>rows.find(row=>row.candidateId===id)!.revision;
 let rows=await command(left.candidateId,left.revision,'annotate',{text:'Context for an administrator'});
 assert.equal(rows[0].annotations.at(-1).actor,owner.id);
 rows=await command(left.candidateId,find(rows,left.candidateId),'conflict',{otherRecordId:right.candidateId,otherRecordRevision:find(rows,right.candidateId),disposition:'retain'});
 const conflict=await owner.ok(rel+'/effective-request',{userInput:'What is the herb preference?'});
 assert.doesNotMatch(JSON.stringify(conflict.preparedRequest),/Synthetic sole herb preference|Synthetic contrary herb preference/);
 rows=await command(left.candidateId,find(rows,left.candidateId),'conflict',{otherRecordId:right.candidateId,otherRecordRevision:find(rows,right.candidateId),disposition:'resolve'});
 rows=await command(left.candidateId,find(rows,left.candidateId),'correct',{content:'Synthetic corrected herb preference'});
 const replacement=rows.find((row:{content:string})=>row.content==='Synthetic corrected herb preference');
 assert.equal(replacement.assertedBy,owner.id);assert.equal(replacement.administrativeOrigin,true);
 assert.equal(replacement.sourceFamily,left.sourceFamily);
 const read=await owner.ok(rel+'/effective-request',{userInput:'What herb preference is relevant?'});
 assert.doesNotMatch(JSON.stringify(read.preparedRequest),/Synthetic sole herb preference|Synthetic contrary herb preference/);
 rows=await command(replacement.candidateId,replacement.revision,'restrict-mention');
 rows=await command(replacement.candidateId,find(rows,replacement.candidateId),'suppress');
 const intent={action:'forget-derived-information',expectedRevision:revision,idempotencyKey:randomUUID(),
   targets:[{kind:'record',id:replacement.candidateId,revision:find(rows,replacement.candidateId)}]};
 const preview=await owner.ok(rel+'/privacy/preview',intent);assert.equal(preview.effectsApplied,false);
 const removed=await owner.ok(rel+'/privacy',intent);assert.equal(removed.receipt.status,'completed');
 assert.doesNotMatch(JSON.stringify((await owner.ok(rel+'/records')).relationship),/Synthetic corrected herb preference/);
 const profilePath='/api/admin/v1/people/me';
 const profile=(await owner.ok(profilePath,{expectedActiveRevision:null,declarations:[{key:'communication.length',value:'Short test replies',sensitivity:'personal'}],
  assistantScopes:[{assistantId,allowedKeys:['communication.length'],purposes:['conversation','personalization','mention'],audiences:['authenticatedSession']}]})).profile;
 assert.equal(profile.userId,one);assert.equal(profile.sourceRefs[0],'administrative:'+owner.id);
 assert.equal((await realUser.ok(profilePath)).profiles[0].status,'draft');
 await owner.ok(profilePath+'/activate',{profileId:profile.profileId,expectedRevision:profile.revision,expectedActiveRevision:null});
 const activated=(await realUser.ok(profilePath)).profiles[0];
 assert.equal(activated.status,'active');assert.ok(activated.consentRefs[0].endsWith(owner.id));
 const events=(await owner.ok(base+'/audit?effectiveUserId='+one+'&limit=100')).events;
 assert.ok(events.some((e:{operation:string;outcome:string;afterRevision:number})=>e.operation.endsWith('annotate')&&e.outcome==='succeeded'&&e.afterRevision));
 assert.ok(events.some((e:{outcome:string})=>e.outcome==='conflict'));
 assert.doesNotMatch(JSON.stringify(events),/herb|Short test|Context for|Fixture|Synthetic|password|tokenHash/);
 await owner.change();
 assert.equal((await owner.ok(profilePath)).profiles.length,0);
 assert.equal((await owner.ok(assistant+'/relationships')).relationships[0].relationshipId,self.relationshipId);
});

test('message and memory evidence contains only opaque references and the authenticated acting pair',{timeout:20000},async t=>{
 const {owner,one,assistantId,assistant}=await administratorFixture(t);
 await owner.change(one);
 const message='Controlled private message',memory='Controlled memory review',requestId=randomUUID();
 const conversation=await owner.catalog('create',{assistantId,title:'Private workspace'});
 await owner.select(assistantId,conversation.conversationId);
 const answer=await owner.send('/api/runtime/v1/messages',{requestId,assistantId,conversationId:conversation.conversationId,userInput:message});
 assert.equal(answer.status,200,await answer.clone().text());assert.match(await answer.text(),/interaction.completed/);
 const record=(await owner.ok(assistant+'/memories',{content:memory})).memory;
 assert.equal(record.provenance.actorId,owner.id);assert.equal(record.provenance.effectiveUserId,one);
 const events=(await owner.ok(base+'/audit?correlationId='+requestId)).events;
 assert.deepEqual(events.map((e:{outcome:string})=>e.outcome).sort(),['admitted','completed']);
 assert.ok(events.every((e:{actorId:string;effectiveUserId:string;generation:number})=>e.actorId===owner.id&&e.effectiveUserId===one&&e.generation===1));
 const audit=(await owner.ok(base+'/audit?targetRef='+record.id)).events;
 assert.ok(audit.some((e:{outcome:string})=>e.outcome==='succeeded'));
 assert.doesNotMatch(JSON.stringify([events,audit]),/Controlled|Private workspace|fixture-owner/);
});

test('explicit memory policy changes retain their target, actor, purpose, revision and searchable outcome',async t=>{
 const {owner,one,assistant,assistantId}=await administratorFixture(t);
 await owner.change(one);
 const {relationshipId}= (await owner.ok(assistant+'/relationships',{})).relationship;
 const path='/api/runtime/v1/memory',read=()=>owner.ok(path+'?assistantId='+assistantId+'&relationshipId='+relationshipId);
 assert.equal((await read()).policy.enabled,false);
 const write=await owner.ok(path,{assistantId,relationshipId,expectedRevision:0,enabled:true});
 assert.equal(write.policy.enabled,true);
 const query=base+'/audit?targetRef='+relationshipId+'&operation=admin.memory.configure&outcome=succeeded&after=2000-01-01';
 const {events}=await owner.ok(query);
 assert.equal(events.length,1);
 const row=events[0];
 assert.equal(row.actorId,owner.id);assert.equal(row.effectiveUserId,one);
 assert.equal(row.beforeRevision,0);assert.equal(row.afterRevision,write.policy.revision);
 assert.equal((await owner.send(query+'&before=1999-01-01')).status,422);
 await owner.ok(path,{assistantId,relationshipId,expectedRevision:write.policy.revision,enabled:false});
 assert.equal((await read()).policy.enabled,false);
});
