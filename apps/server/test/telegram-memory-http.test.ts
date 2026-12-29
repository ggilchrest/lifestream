import assert from 'node:assert/strict';
import test from 'node:test';
import {defaultTopics} from '@lifestream/contracts/experience';
import {telegramMemoryFixture,wait} from './fixtures/telegram-memory.ts';
test('declared private owner chat automatically persists and recalls memory after restart; shared, unapproved and other subscribers are isolated',{timeout:45000},async t=>{
 const fixture=await telegramMemoryFixture(t),{ownerId,memberId,assistantId,rel,db,requests,sent,request,enqueue,say}=fixture;const scope={assistantId,relationshipId:rel.relationshipId};
 await request('/api/runtime/v1/memory',{...scope,enabled:true,expectedRevision:0});const experiencePath=`/api/admin/v1/assistants/${assistantId}/relationships/${rel.relationshipId}/experience/v1`,experienceView=await request(experiencePath);await request(experiencePath,{schemaVersion:'1.0.0',operation:'configure',expectedRevision:experienceView.state.revision,enabled:true,frozen:false,retention:'sourceBound',topicPolicies:defaultTopics});assert.match(await say('My bicycle code word is amber maple.'),/No retained/);assert.equal(db.connection.prepare('SELECT count(*) AS n FROM automatic_memory_work').get()!.n,0);assert.equal(db.connection.prepare('SELECT count(*) AS n FROM experience_turns').get()!.n,0);
 const before=requests.length;assert.match(await say('/private'),/manual declaration/);assert.equal(requests.length,before);assert.equal(db.connection.prepare("SELECT audience_scope FROM session_endpoint_settings WHERE session_id=(SELECT session_id FROM telegram_conversation_sessions LIMIT 1)").get()!.audience_scope,'authenticatedSession');await say('My bicycle code word is amber maple.');await wait(()=>db.connection.prepare("SELECT count(*) AS n FROM automatic_memory_work WHERE state='saved'").get()!.n===1);const retained=db.connection.prepare("SELECT provenance_json,lifecycle_json FROM memories WHERE assistant_id=? AND json_extract(provenance_json,'$.actor')=? AND json_extract(provenance_json,'$.relationshipId')=?").get(assistantId,ownerId,rel.relationshipId);assert.ok(retained);const source=JSON.parse(String(retained.provenance_json)),lifecycle=JSON.parse(String(retained.lifecycle_json));assert.equal(source.transformation,'qualified-semantic-proposal-v2');assert.equal(source.epistemicStatus,'assertion');assert.equal(source.evidenceQuote,'My bicycle code word is amber maple.');assert.equal(lifecycle.status,'active');assert.equal(lifecycle.confidence,null);assert.match(await say('What is my bicycle code word?'),/amber maple/);assert.equal(db.connection.prepare('SELECT count(*) AS n FROM experience_turns').get()!.n,2);
 await say('My temporary public nickname is stonebridge.','5678');await say('What nickname did I just give?','5678');assert.ok(JSON.stringify(requests.at(-1)!.sections).includes('stonebridge'));
 await say('/private','5678');assert.match(await say('What is my bicycle code word?','5678'),/No retained/);assert.equal(db.connection.prepare('SELECT count(*) AS n FROM local_assistant_permissions WHERE principal_id=?').get(memberId)!.n,0);assert.equal(db.connection.prepare("SELECT count(*) AS n FROM memories WHERE json_extract(provenance_json,'$.actor')=?").get(memberId)!.n,0);
 assert.equal(db.connection.prepare('SELECT count(*) AS n FROM experience_turns').get()!.n,2);enqueue('Hold this reply');await wait(()=>fixture.heldStarted);await say('/shared');await wait(()=>fixture.heldAborted);assert.ok(sent.every(x=>!x.text.includes('LATE_PRIVATE_CONTENT')));assert.equal(db.connection.prepare('SELECT count(*) AS n FROM experience_turns').get()!.n,2);assert.match(await say('What is my bicycle code word?'),/No retained/);assert.ok(!JSON.stringify(requests.at(-1)!.sections).includes('amber maple'));
 await fixture.restart();
 assert.match(await say('/privacy'),/shared or unknown/);assert.match(await say('What is my bicycle code word?'),/No retained/);await say('/private');assert.match(await say('What is my bicycle code word?'),/amber maple/);
 await request('/api/runtime/v1/memory',{...scope,enabled:false,expectedRevision:1});await say('My bicycle code word is amber maple.');await new Promise(r=>setTimeout(r,300));assert.equal(db.connection.prepare("SELECT count(*) AS n FROM automatic_memory_work WHERE state='saved'").get()!.n,1);
 assert.ok(requests.filter(r=>r.scope.sessionId!=='automatic-memory-worker').every(r=>r.sections.filter(s=>s.kind==='capabilities').every(s=>!s.content.includes('notification.telegram'))));
});

test('the setup check has no model or memory input and Stop retires only the sender’s private dialogue',{timeout:30000},async t=>{
 const f=await telegramMemoryFixture(t);
 const initial=f.requests.length;
 const answer=await f.say('/test','5678');
 assert.equal(answer,'Your private chat connection works.');
 assert.equal(f.requests.length,initial);
 assert.equal(f.sent.length,1);assert.equal(f.sent[0]!.chat,'5678');
 assert.match(await f.say('/private','5678'),/own relationship|permission/i);
 assert.match(await f.say('/private'),/collection is off/i);
 await f.say('My nickname is violet cloud.');
 await f.say('Keep the other thread open.','5678');
 const canceled=f.enqueue('/stop');
 await wait(()=>f.db.connection.prepare('SELECT state FROM telegram_deliveries WHERE update_id=?').get(canceled)?.state==='cancelled');
 assert.match(await f.say('/privacy'),/shared or unknown/);
 await f.say('What was my nickname?');
 assert.doesNotMatch(JSON.stringify(f.requests.at(-1)!.sections),/violet cloud/);
 await f.say('What did I ask?','5678');
 assert.match(JSON.stringify(f.requests.at(-1)!.sections),/other thread open/);
 assert.equal(f.db.connection.prepare('SELECT COUNT(*) n FROM automatic_memory_work').get()!.n,0);
});
