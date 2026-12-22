// Actual public build/host/Auth/DB/catalog owners only. All state is disposable.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomBytes, randomUUID, createHash} from 'node:crypto';
import {mkdtempSync, realpathSync, chmodSync, rmSync, existsSync, readFileSync, writeFileSync, copyFileSync, readdirSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {request as httpRequest} from 'node:http';
import {FixtureInferenceProvider} from '@lifestream/runtime/inference/fixture';
import {ConversationRetentionOwner} from '../dist/runtime/conversation-retention-owner.js';
import {Database, AssistantProfileRepository, ConversationHistoryRepository, DiscoveryStateRepository, type ConversationHistoryScope, type FindingMetadata} from '@lifestream/storage-sqlite';
import {unifiedDesktopContractPin} from '@lifestream/contracts/unified-desktop-contracts';
import {createLifestreamServer, type ServerOptions, type DiscoveryReviewFixture} from '../dist/index.js';
import {loadProfile} from '../dist/config/loader.js';
import {LocalAuthentication} from '../dist/auth/local-auth.js';
import {AudienceCoordinator} from '../dist/runtime/audience.js';
import {readSessionEndpoint, reviseSessionEndpoint} from '../dist/runtime/session-context.js';
const secret = () => 'Synthetic-' + randomBytes(24).toString('hex');
const pin = unifiedDesktopContractPin('conversation-history');
const route = '/api/runtime/v1/conversations';
type Owner = {cookie: string; csrf: string; principalId: string; sessionId: string; contextRef: string};
type Internals = {database: Database; localAuth: LocalAuthentication; durableConversations: ConversationHistoryRepository; durableConversationRepository?: ConversationHistoryRepository; conversationRetentionOwner?: ConversationRetentionOwner; audience?: AudienceCoordinator; automaticMemory: {enqueue: (...args: any[]) => any}; prepareRuntimeInput: (...args: any[]) => any; runtimeFences: Set<{sessionId?: string; abort: () => void}>};
async function fixture(retention = true, extra: Partial<ServerOptions> = {}, endpointClass = 'desktopCompanion') {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'canonical-history-lifecycle-http-'));chmodSync(root, 0o700);const mask = process.umask(0o077);let now = Date.now();
  const config = loadProfile('test');config.authority.authentication = 'local-password';config.storage = {databasePath: join(root, 'test.sqlite'), artifactDirectory: join(root, 'artifacts')};
  const installerToken = secret(), password = secret(), app = createLifestreamServer({config, localAuth: {stateDirectory: join(root, 'auth'), installerToken, now: () => now}, ...(retention ? {historyRetention: {mode: 'localUserConsent', retention: 'untilDeletion', journalInitialization: 'initializeEmpty'}, historyStateRoot: root} as Partial<ServerOptions> : {}), ...extra});
  try {await app.start();} catch (error) {process.umask(mask);rmSync(root, {recursive: true, force: true});throw error;}
  const base = `http://127.0.0.1:${app.address().port}`;
  const request = (owner: Owner | null, path: string, body?: unknown, headers: Record<string, string> = {}) => fetch(base + path, {method: body === undefined ? 'GET' : 'POST', headers: {origin: base, 'content-type': 'application/json', ...(owner ? {cookie: owner.cookie, 'x-lifestream-csrf': owner.csrf, 'x-lifestream-user-context': owner.contextRef} : {}), ...headers}, ...(body === undefined ? {} : {body: JSON.stringify(body)}), signal: AbortSignal.timeout(10000)});
  const setup = await request(null, '/api/auth/v1/setup', {username: 'synthetic-owner', password, installerToken});assert.equal(setup.status, 201);const {session} = await setup.json();
  const owner: Owner = {cookie: setup.headers.get('set-cookie')!.split(';')[0]!, csrf: session.csrfToken, principalId: session.principalId, sessionId: session.sessionId, contextRef: ''};
  const scopeView = await fetch(base + '/api/auth/v1/user-context', {headers: {origin: base, cookie: owner.cookie}, signal: AbortSignal.timeout(5000)});assert.equal(scopeView.status, 200);owner.contextRef = (await scopeView.json()).contextRef;
  const response = await request(owner, '/api/runtime/v1/session-context', {expectedRevision: 0, mode: 'text', audienceScope: 'authenticatedSession', endpointClass, bindingKey: randomUUID()});assert.equal(response.status, 200);const sessionView = await response.json();
  const internal = app as unknown as Internals, assistantId = randomUUID();
  new AssistantProfileRepository(internal.database).create({schemaVersion: '2.0.0', assistantId, profileId: randomUUID(), revision: 1, status: 'draft', createdBy: owner.principalId, createdAt: new Date().toISOString()});
  const scope = (): ConversationHistoryScope => {const context = internal.localAuth.hostSessionContext(owner.sessionId);return {actorId: context.principalId, effectiveUserId: context.effectiveContext!.effectiveUserId, contextGeneration: context.effectiveContext!.generation, authorityCurrent: () => {try {internal.localAuth.assertCurrent(context, false);return true;} catch {return false;}}};};
  return {root, app, base, owner, sessionView, internal, assistantId, request, scope, time: () => now, advance: (ms: number) => {now += ms;}, close: async () => {await app.shutdown();process.umask(mask);rmSync(root, {recursive: true, force: true});}};
}
const envelope = (operation: string, payload: Record<string, unknown>) => ({producerPin: pin, request: {schemaVersion: '1.0.0', operation, operationId: randomUUID(), ...(['create', 'rename', 'pin', 'unpin', 'archive', 'restore'].includes(operation) ? {idempotencyKey: randomUUID()} : {}), payload}});
async function create(f: Awaited<ReturnType<typeof fixture>>, title = 'New chat') {const response = await f.request(f.owner, route, envelope('create', {assistantId: f.assistantId, title}));assert.equal(response.status, 200, await response.clone().text());return (await response.json()).result;}
function select(f: Awaited<ReturnType<typeof fixture>>, conversationId: string, expectedSessionRevision = f.sessionView.revision) {return f.request(f.owner, route + '/select', {producerPin: pin, conversationId, assistantId: f.assistantId, expectedSessionRevision});}
async function personalPrivacy(f: Awaited<ReturnType<typeof fixture>>) {
  const state=await f.request(f.owner,'/api/runtime/v1/audience/personal-session');assert.equal(state.status,200);return state.json();
}
function personalCommand(f:Awaited<ReturnType<typeof fixture>>,state:any,operation:'lock'|'unlock'){
  const selected=readSessionEndpoint(f.internal.database,f.owner.sessionId);return {operation,operationId:randomUUID(),declarationId:randomUUID(),expectedAudienceRevision:state.revision,expectedPersonalSessionEpoch:state.personalSessionEpoch,expectedSessionRevision:selected.revision,endpointId:selected.endpoint!.endpointId,expectedEndpointRevision:selected.endpoint!.configurationRevision};
}
async function lock(f: Awaited<ReturnType<typeof fixture>>) {
  let state=await personalPrivacy(f);if(state.privateAllowed){const locked=await f.request(f.owner,'/api/runtime/v1/audience/personal-session',personalCommand(f,state,'lock'));assert.equal(locked.status,200);state=await personalPrivacy(f);}
  assert.equal(state.privateAllowed,false);return state;
}
async function unlock(f: Awaited<ReturnType<typeof fixture>>) {
  const prior=(await (await f.request(f.owner,'/api/runtime/v1/session-context')).json()).selectedConversation;
  let state=await personalPrivacy(f);if(state.privateAllowed){const denied=await f.request(f.owner,'/api/runtime/v1/audience/personal-session',personalCommand(f,state,'unlock'));assert.equal(denied.status,409);const unchanged=await personalPrivacy(f);assert.equal(unchanged.revision,state.revision);assert.equal(unchanged.personalSessionEpoch,state.personalSessionEpoch);state=await lock(f);}
  const response=await f.request(f.owner,'/api/runtime/v1/audience/personal-session',personalCommand(f,state,'unlock'));assert.equal(response.status,200);assert.equal((await personalPrivacy(f)).privateAllowed,true);
  if(prior){const current=await (await f.request(f.owner,'/api/runtime/v1/session-context')).json();if(!current.selectedConversation){const rebound=await f.request(f.owner,route+'/select',{producerPin:pin,conversationId:prior.conversationId,assistantId:f.assistantId,expectedSessionRevision:current.revision});assert.equal(rebound.status,200);}}
  return response.json();
}

const retentionPath = '/api/runtime/v1/conversation-retention';
const proposal = (assistantId: string, enabled: boolean, expectedRevision = 0) => ({schemaVersion: '1.0.0', operation: 'set', assistantId, enabled, expectedRevision, retention: 'untilDeletion', bodyScope: 'textAndTranscripts'});
const policy = (f: Awaited<ReturnType<typeof fixture>>) => f.request(f.owner, retentionPath + '?assistantId=' + f.assistantId);
const apply = (f: Awaited<ReturnType<typeof fixture>>, enabled: boolean, revision = 0) => f.request(f.owner, retentionPath, proposal(f.assistantId, enabled, revision));
function observe(f: Awaited<ReturnType<typeof fixture>>, conversationId: string, text: string, state: 'accepted' | 'completed' = 'completed') {
  f.advance(Math.max(1, Date.now() - f.time() + 1));return f.internal.durableConversations.observe(f.scope(), {entryId: randomUUID(), turnId: randomUUID(), conversationId, speaker: 'human', modality: 'text', state, occurredAt: new Date(f.time()).toISOString(), expectedRevision: 0, text, attribution: 'authenticatedTypedOwner'});
}
async function commandLock(f: Awaited<ReturnType<typeof fixture>>) {
  const state = await (await f.request(f.owner, '/api/runtime/v1/audience/personal-session')).json(), selected = readSessionEndpoint(f.internal.database, f.owner.sessionId);
  const response = await f.request(f.owner, '/api/runtime/v1/audience/personal-session', {operation: 'lock', operationId: randomUUID(), declarationId: randomUUID(), expectedAudienceRevision: state.revision, expectedPersonalSessionEpoch: state.personalSessionEpoch, expectedSessionRevision: selected.revision, endpointId: selected.endpoint!.endpointId, expectedEndpointRevision: selected.endpoint!.configurationRevision});assert.equal(response.status, 200);
}

async function active(f: Awaited<ReturnType<typeof fixture>>, consent = false, manual = true) {
  const created = await f.request(f.owner, '/api/admin/v1/assistants', {displayName: 'Synthetic selected lifecycle'});assert.equal(created.status, 201);const assistant = await created.json();f.assistantId = assistant.assistantId;
  assert.equal((await f.request(f.owner, `/api/admin/v1/assistants/${f.assistantId}/activate`, {profileId: assistant.profile.profileId, expectedActiveRevision: null})).status, 200);
  const chat = await create(f);assert.equal((await select(f, chat.conversationId)).status, 200);if(manual)await unlock(f);
  if (consent) assert.equal((await apply(f, true)).status, 200);
  return chat.conversationId;
}
async function message(f: Awaited<ReturnType<typeof fixture>>, conversationId: string, userInput = 'Synthetic exact selected input', extra: Record<string, unknown> = {}) {return f.request(f.owner, '/api/runtime/v1/messages', {assistantId: f.assistantId, conversationId, userInput, ...extra});}
async function page(f: Awaited<ReturnType<typeof fixture>>, conversationId: string) {const response = await f.request(f.owner, route, envelope('page', {conversationId, direction: 'older', pageSize: 50}));assert.equal(response.status, 200);return (await response.json()).result.entries;}
const rows = (f: Awaited<ReturnType<typeof fixture>>, conversationId: string) => f.internal.database.connection.prepare('SELECT * FROM conversation_timeline WHERE conversation_id=? ORDER BY ordinal').all(conversationId);
async function waitFor(check: () => unknown) {const end = Date.now() + 2000;while (!check()) {if (Date.now() > end) assert.fail('Owned lifecycle metadata did not become available');await new Promise(resolve => setTimeout(resolve, 10));}}

// Fresh synthetic actual HTTP/Auth/history lifecycle. No retention-enabling POST.
async function reopen(f:Awaited<ReturnType<typeof fixture>>,enabled=true,extra:Partial<ServerOptions>={},restoreFrom?:string){
 await f.app.shutdown();if(restoreFrom)copyFileSync(restoreFrom,join(f.root,'test.sqlite'));const config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(f.root,'test.sqlite'),artifactDirectory:join(f.root,'artifacts')};
 f.app=createLifestreamServer({config,host:'127.0.0.1',port:Number(new URL(f.base).port),localAuth:{stateDirectory:join(f.root,'auth')},...(enabled?{historyRetention:{mode:'localUserConsent',retention:'untilDeletion',journalInitialization:'initializeEmpty'},historyStateRoot:f.root} as Partial<ServerOptions>:{}),...extra});await f.app.start();
 f.internal=f.app as unknown as Internals;
}
test('future local messages save without opt-in, reload after restart, Archive preserves text and Delete removes only reviewed text',{timeout:20000},async t=>{
 const f=await fixture();t.after(async()=>{await f.app.shutdown();await f.close();});const conversationId=await active(f);
 const ownerPath=join(f.root,'auth','conversation-retention-policy','owner.json'),before=readFileSync(ownerPath),defaultPath=join(f.root,'auth','conversation-retention-policy','future-default.json'),cutoff=readFileSync(defaultPath);
 const initial=await policy(f);assert.equal(initial.status,200);const value=await initial.json();assert.equal(value.enabled,true);assert.equal(value.revision,0);assert.equal(value.reason,'futureMessagesUntilDeletionByDefault');
 t.mock.method(FixtureInferenceProvider.prototype,'generate',async function*(){yield {kind:'text',text:'Synthetic retained assistant response.'};yield {kind:'done'};});
 const reply=await message(f,conversationId,'Synthetic future saved user message.');assert.equal(reply.status,200);assert.match(await reply.text(),/interaction.completed/);
 const saved=await page(f,conversationId);assert.equal(saved.length,2);assert.deepEqual(saved.map((e:any)=>e.content.text),['Synthetic future saved user message.','Synthetic retained assistant response.']);assert.ok(saved.every((e:any)=>e.content.state==='retained'));
 assert.deepEqual(readFileSync(ownerPath),before,'Default does not invent or overwrite consent grants.');
 await reopen(f);await unlock(f);assert.deepEqual((await page(f,conversationId)).map((e:any)=>e.content),saved.map((e:any)=>e.content));assert.deepEqual(readFileSync(defaultPath),cutoff);assert.deepEqual(readFileSync(ownerPath),before);
 const revision=Number(f.internal.database.connection.prepare('SELECT revision FROM conversation_catalog WHERE conversation_id=?').get(conversationId)!.revision);
 const archived=await f.request(f.owner,route,envelope('archive',{conversationId,expectedRevision:revision}));assert.equal(archived.status,200);assert.deepEqual((await page(f,conversationId)).map((e:any)=>e.content),saved.map((e:any)=>e.content));
 const entry=(await page(f,conversationId))[0];const erased=await f.request(f.owner,route+'/erase',{producerPin:pin,conversationId,entryId:entry.entryId,expectedRevision:entry.revision,operationId:randomUUID(),idempotencyKey:randomUUID()});assert.equal(erased.status,200);
 const after=await page(f,conversationId);assert.equal(after[0].content.state,'redacted');assert.equal(after[0].content.text,undefined);assert.equal(after[1].content.text,'Synthetic retained assistant response.');
 assert.equal(f.internal.database.connection.prepare('SELECT retained_text FROM conversation_timeline WHERE entry_id=?').get(entry.entryId)!.retained_text,null);
 await reopen(f);await unlock(f);assert.equal((await page(f,conversationId))[0].content.state,'redacted');
});
test('first future-default activation never backfills a previous unavailable lifecycle entry',{timeout:20000},async t=>{
 const f=await fixture(false);t.after(async()=>{await f.app.shutdown();await f.close();});const id=await active(f);const old=observe(f,id,'Synthetic old unavailable body','accepted');assert.equal(old.content.state,'unavailable');
 await reopen(f);await unlock(f);assert.equal((await (await policy(f)).json()).enabled,true);assert.equal((await page(f,id))[0].content.state,'unavailable');
 const context=f.internal.localAuth.hostSessionContext(f.owner.sessionId),scope={actorId:context.principalId,effectiveUserId:context.principalId,contextGeneration:context.effectiveContext!.generation,authorityCurrent:()=>{try{f.internal.localAuth.assertCurrent(context,false);return true;}catch{return false;}}};
 const next=f.internal.durableConversations.observe(scope,{entryId:old.entryId,turnId:old.turnId,conversationId:id,speaker:'human',modality:'text',state:'completed',occurredAt:new Date().toISOString(),expectedRevision:old.revision,text:'Must not reconstruct old text',attribution:'authenticatedTypedOwner'});assert.equal(next.content.state,'unavailable');
 assert.equal(f.internal.database.connection.prepare('SELECT retained_text FROM conversation_timeline WHERE entry_id=?').get(old.entryId)!.retained_text,null);
});
test('explicit disabled choice survives restart and withdrawal clears default-backed saved bodies',{timeout:20000},async t=>{
 const f=await fixture();t.after(async()=>{await f.app.shutdown();await f.close();});const id=await active(f);const saved=observe(f,id,'Synthetic default-backed body');assert.equal(saved.content.state,'retained');
 assert.equal((await apply(f,false)).status,200);assert.equal(f.internal.database.connection.prepare('SELECT retained_text FROM conversation_timeline WHERE entry_id=?').get(saved.entryId)!.retained_text,null);
 const ownerPath=join(f.root,'auth','conversation-retention-policy','owner.json'),disabled=readFileSync(ownerPath);await reopen(f);await unlock(f);assert.equal((await (await policy(f)).json()).enabled,false);assert.deepEqual(readFileSync(ownerPath),disabled);
 t.mock.method(FixtureInferenceProvider.prototype,'generate',async function*(){yield {kind:'text',text:'Synthetic unsaved response'};yield {kind:'done'};});const response=await message(f,id,'Synthetic explicit-disabled future input');assert.equal(response.status,200);await response.text();const entries=await page(f,id);assert.equal(entries.at(-1).content.state,'unavailable');assert.equal(entries.at(-2).content.state,'unavailable');
});
test('future default does not become a delegated policy or grant when authenticated scope changes',async t=>{
 const f=await fixture();t.after(async()=>{await f.app.shutdown();await f.close();});const id=await active(f),saved=observe(f,id,'Self future body');assert.equal(saved.content.state,'retained');
 const owner=f.internal.conversationRetentionOwner!,scope=f.scope(),ref=String(f.internal.database.connection.prepare('SELECT policy_ref FROM conversation_timeline WHERE entry_id=?').get(saved.entryId)!.policy_ref);
 assert.equal(owner.current(ref,{...scope,actorId:randomUUID()}),false);assert.equal(owner.current(ref,{...scope,authorityCurrent:()=>false}),false);assert.equal(owner.current(ref.replace(f.assistantId,randomUUID()),{...scope,effectiveUserId:randomUUID()}),false);
});

test('a changed future-default marker retires reads without changing consent or deleting saved bodies',async t=>{
 const f=await fixture();t.after(async()=>{await f.app.shutdown();await f.close();});const id=await active(f),entry=observe(f,id,'Synthetic cutoff custody body');assert.equal(entry.content.state,'retained');
 const ownerPath=join(f.root,'auth','conversation-retention-policy','owner.json'),before=readFileSync(ownerPath),path=join(f.root,'auth','conversation-retention-policy','future-default.json'),value=JSON.parse(readFileSync(path,'utf8'));value.policyId=randomUUID();writeFileSync(path,JSON.stringify(value));
 assert.equal(f.internal.conversationRetentionOwner!.current(String(f.internal.database.connection.prepare('SELECT policy_ref FROM conversation_timeline WHERE entry_id=?').get(entry.entryId)!.policy_ref),f.scope()),false);
 assert.deepEqual(readFileSync(ownerPath),before);assert.equal(f.internal.database.connection.prepare('SELECT retained_text FROM conversation_timeline WHERE entry_id=?').get(entry.entryId)!.retained_text,'Synthetic cutoff custody body');
});

test('interrupted default withdrawal stays denied across restart and later re-enable without resurrecting old text',{timeout:20000},async t=>{
 const f=await fixture();t.after(async()=>{await f.app.shutdown();await f.close();});const id=await active(f),entry=observe(f,id,'Synthetic retired default body');assert.equal(entry.content.state,'retained');
 const repo=f.internal.durableConversations,withdraw=repo.withdrawPolicy;repo.withdrawPolicy=()=>{throw Error('Synthetic interrupted payload cleanup');};
 try{assert.equal((await apply(f,false)).status,503);}finally{repo.withdrawPolicy=withdraw;}
 assert.equal((await (await policy(f)).json()).enabled,false);assert.equal(f.internal.database.connection.prepare('SELECT retained_text FROM conversation_timeline WHERE entry_id=?').get(entry.entryId)!.retained_text,'Synthetic retired default body');
 await reopen(f);await unlock(f);assert.equal((await apply(f,true,1)).status,200);
 const old=(await page(f,id)).find((value:any)=>value.entryId===entry.entryId);assert.equal(old.content.state,'unavailable','Re-enabling future writes cannot restore a withdrawn default-backed body');assert.equal(old.content.text,undefined);
 t.mock.method(FixtureInferenceProvider.prototype,'generate',async function*(){yield {kind:'text',text:'Synthetic newly enabled response'};yield {kind:'done'};});const fresh=await message(f,id,'Synthetic newly enabled user text');assert.equal(fresh.status,200);await fresh.text();const entries=await page(f,id);assert.equal(entries.at(-1).content.state,'retained');assert.equal(entries.at(-2).content.state,'retained');
 assert.equal(entries.find((value:any)=>value.entryId===entry.entryId).content.state,'unavailable');
});


test('selected private reactions on an existing retained Assistant message: exact emoji, correction, restart, audience and erase',{timeout:30000},async t=>{
 const f=await fixture();t.after(async()=>{await f.app.shutdown();await f.close();});const conversationId=await active(f);
 const response=await f.request(f.owner,`/api/admin/v1/assistants/${f.assistantId}/relationships`,{});assert.ok(response.status===201||response.status===200,await response.clone().text());const {relationship}=await response.json();
 const contexts:string[]=[];t.mock.method(FixtureInferenceProvider.prototype,'generate',async function*(request:any){contexts.push(request.sections.find((section:any)=>section.kind==='conversation')?.content??'');yield {kind:'text',text:'Synthetic concert cancellation.'};yield {kind:'done'};});
 const reply=await message(f,conversationId,'Synthetic concert inquiry');assert.equal(reply.status,200);assert.match(await reply.text(),/interaction.completed/);
 const saved=await page(f,conversationId),entry=saved.find((e:any)=>e.speaker==='assistant'),human=saved.find((e:any)=>e.speaker==='human');assert.equal(entry.content.state,'retained');
 const body={schemaVersion:'1.0.0',producerPin:pin,conversationId};
 const inspect=()=>f.request(f.owner,route+'/reactions',{...body,operation:'inspectReactions',entryIds:[entry.entryId,human.entryId]});
 assert.equal((await inspect()).status,404);
 const selected={messageReactionSchemaPlan:'message-reactions/1'} as const;await reopen(f,true,selected);await unlock(f);
 let view=await inspect();assert.equal(view.status,200,await view.clone().text());assert.deepEqual((await view.json()).reactions,[{entryId:entry.entryId,emoji:null,correction:null,revision:0}]);
 const write=(operation:string,value:string|null,revision:number,entryId=entry.entryId)=>f.request(f.owner,route+'/reactions',{...body,operation,value,entryId,expectedRevision:entry.revision,expectedFeedbackRevision:revision});
 const exact='\u{1F469}\u{1F3FD}\u200D\u{1F4BB}';let result=await write('react',exact,0);assert.equal(result.status,200,await result.clone().text());assert.equal((await result.json()).reaction.emoji,exact);
 assert.equal((await write('react','two emoji',1)).status,422);assert.equal((await write('react',exact,0)).status,409);assert.equal((await write('react',exact,0,human.entryId)).status,403);assert.equal((await write('react',exact,0,randomUUID())).status,404);
 result=await write('react','\u{1F914}',1);assert.equal(result.status,200);assert.equal((await result.json()).reaction.emoji,'\u{1F914}');
 result=await write('correctReaction','I was looking forward to it.',2);assert.equal(result.status,200);
 await reopen(f,true,selected);await unlock(f);view=await inspect();assert.equal(view.status,200);assert.deepEqual((await view.json()).reactions,[{entryId:entry.entryId,emoji:'\u{1F914}',correction:'I was looking forward to it.',revision:3}]);
 result=await write('react',null,3);assert.equal(result.status,200);assert.deepEqual((await result.json()).reaction,{entryId:entry.entryId,emoji:null,correction:'I was looking forward to it.',revision:4});
 await commandLock(f);assert.equal((await inspect()).status,403);assert.equal((await write('react',exact,4)).status,403);await unlock(f);
 const context=f.internal.localAuth.hostSessionContext(f.owner.sessionId),scope={actorId:context.principalId,effectiveUserId:context.effectiveContext!.effectiveUserId,contextGeneration:context.effectiveContext!.generation,authorityCurrent:()=>{try{f.internal.localAuth.assertCurrent(context,false);return true;}catch{return false;}},assistantId:f.assistantId,relationshipId:relationship.relationshipId,relationshipCurrent:()=>true};const feedback=f.internal.durableConversations.reactionFeedbackContext(scope,conversationId);assert.equal(feedback.length,1);assert.equal(feedback[0].emoji,null);assert.equal(feedback[0].correction,'I was looking forward to it.');
 assert.deepEqual(f.internal.durableConversations.reactions({...scope,relationshipId:randomUUID()},conversationId,[entry.entryId]),[]);
 const next=await message(f,conversationId,'What should I consider next?');assert.equal(next.status,200);assert.match(await next.text(),/interaction.completed/);const admitted=JSON.parse(contexts.at(-1)!);assert.equal(admitted.feedback.reactions.length,1);assert.equal(admitted.feedback.reactions[0].emoji,null);assert.equal(admitted.feedback.reactions[0].correction,'I was looking forward to it.');assert.equal(admitted.feedback.reactions[0].relationshipBasis,'reactionTimeAuthority');
 const account=await f.request(f.owner,'/api/auth/v1/accounts',{username:'synthetic-reaction-member',password:secret()});assert.equal(account.status,201);const member=await account.json();
 const selfContext=f.internal.localAuth.hostSessionContext(f.owner.sessionId);f.internal.localAuth.effectiveSubjects.execute(selfContext,{schemaVersion:'1.0.0',operationId:randomUUID(),operation:'startContext',expectedGeneration:selfContext.effectiveContext!.generation,payload:{targetUserId:member.principalId}});
 assert.equal((await inspect()).status,409);const refreshContext=async()=>{const r=await fetch(f.base+'/api/auth/v1/user-context',{headers:{origin:f.base,cookie:f.owner.cookie}});assert.equal(r.status,200);f.owner.contextRef=(await r.json()).contextRef;};await refreshContext();
 const forbidden=await inspect();assert.ok([403,404].includes(forbidden.status));assert.doesNotMatch(await forbidden.text(),/looking forward/);assert.ok([403,404].includes((await write('react',exact,4)).status));
 const proxyContext=f.internal.localAuth.hostSessionContext(f.owner.sessionId);f.internal.localAuth.effectiveSubjects.execute(proxyContext,{schemaVersion:'1.0.0',operationId:randomUUID(),operation:'endContext',expectedGeneration:proxyContext.effectiveContext!.generation,payload:{}});await refreshContext();await unlock(f);
 assert.equal((await inspect()).status,200);
 const erased=await f.request(f.owner,route+'/erase',{producerPin:pin,conversationId,entryId:entry.entryId,expectedRevision:entry.revision,operationId:randomUUID(),idempotencyKey:randomUUID()});assert.equal(erased.status,200,await erased.clone().text());
 assert.deepEqual((await (await inspect()).json()).reactions,[]);assert.equal(f.internal.database.connection.prepare('SELECT COUNT(*) AS n FROM conversation_message_reactions').get()!.n,0);
 await reopen(f,true,selected);await unlock(f);assert.deepEqual((await (await inspect()).json()).reactions,[]);
 const relationPath=`/api/admin/v1/assistants/${f.assistantId}/relationships/${relationship.relationshipId}/skip`;const skipped=await f.request(f.owner,relationPath,{expectedRevision:relationship.revision,idempotencyKey:randomUUID()});assert.equal(skipped.status,200,await skipped.clone().text());assert.equal((await inspect()).status,403);
});


test('combined 95 to 96 to 97 populated ordinary host and independent feedback currency across stale database backups',{timeout:60000},async t=>{
 const calendar={mobileSchemaPlan:'calendar-consent/1',personalLists:true} as const;
 let reads=0;const research={...calendar,groundedResearch:{library:true,topics:[],allowedOrigins:[],rights:{policyRef:'synthetic-only',licenseUrl:'https://example.invalid/license',use:'passages',retain:'passages'},read:async()=>{reads++;throw Error('Unexpected research read');}}} satisfies Partial<ServerOptions>;
 let profileLoads=0;const selected={...research,messageReactionSchemaPlan:'message-reactions-combined/1',profileLoader:()=>{profileLoads++;throw Error('Unexpected profile load');}} as const;
 assert.throws(()=>createLifestreamServer({config:loadProfile('test'),...calendar,messageReactionSchemaPlan:'message-reactions-combined/1'}),/combined_schema_cohort_required/);assert.throws(()=>createLifestreamServer({config:loadProfile('test'),...research,messageReactionSchemaPlan:'message-reactions/1'}),/mobile_schema_cohort_not_selected/);
 const f=await fixture(true,calendar);t.after(async()=>{await f.app.shutdown();await f.close();});const conversationId=await active(f);const relation=await f.request(f.owner,`/api/admin/v1/assistants/${f.assistantId}/relationships`,{});assert.ok([200,201].includes(relation.status));
 const contexts:string[]=[];t.mock.method(FixtureInferenceProvider.prototype,'generate',async function*(request:any){contexts.push(request.sections.find((section:any)=>section.kind==='conversation')?.content??'');yield {kind:'text',text:'Synthetic retained suggestion.'};yield {kind:'done'};});
 const generated=await message(f,conversationId,'Synthetic ordinary question');assert.equal(generated.status,200);assert.match(await generated.text(),/interaction.completed/);const saved=await page(f,conversationId),entry=saved.find((row:any)=>row.speaker==='assistant');assert.equal(entry.content.state,'retained');
 const ledger=()=>f.internal.database.connection.prepare('SELECT id,name,digest,applied_at FROM schema_migrations ORDER BY id').all();const before=ledger();assert.equal(before.length,85);await reopen(f,true,research);await unlock(f);assert.deepEqual(await page(f,conversationId),saved);const intermediate=ledger();assert.equal(intermediate.length,86);assert.deepEqual(intermediate.slice(0,-1),before);
 // Deterministic first-selection refusals are checked against the closed predecessor,
 // including path inventory, complete SQLite bytes and every authority safety file.
 await f.app.shutdown();const authDir=join(f.root,'auth'),conversationDir=join(authDir,'conversation-recovery'),databasePath=join(f.root,'test.sqlite');
 const inventory=(directory:string,prefix=''):string[]=>readdirSync(join(directory,prefix)).sort().flatMap(name=>{const relative=prefix?prefix+'/'+name:name,path=join(directory,relative);return statSync(path).isDirectory()?[relative+'/',...inventory(directory,relative)]:[relative+':'+createHash('sha256').update(readFileSync(path)).digest('hex')];});
 const baselineBytes=()=>({database:createHash('sha256').update(readFileSync(databasePath)).digest('hex'),root:readdirSync(f.root).sort(),safety:inventory(authDir)});
 const reject=async(extra:Partial<ServerOptions>=selected,expected?:RegExp)=>{const beforeRefusal=baselineBytes();await assert.rejects(reopen(f,true,extra),expected);assert.deepEqual(baselineBytes(),beforeRefusal);};
 const stray=join(conversationDir,'reaction-journal.json'),strayHead=join(conversationDir,'reaction-head.json');writeFileSync(stray,'{}',{mode:0o600});writeFileSync(strayHead,'{}',{mode:0o600});await reject(selected,/Existing selected or unknown/);rmSync(stray);rmSync(strayHead);
 const priorHead=join(conversationDir,'head.json'),priorHeadBytes=readFileSync(priorHead);rmSync(priorHead);await reject(selected,/incomplete/);writeFileSync(priorHead,priorHeadBytes,{mode:0o600});writeFileSync(priorHead,'{}');await reject(selected,/head/);writeFileSync(priorHead,priorHeadBytes);
 const retentionHead=join(authDir,'conversation-retention-policy','head.json'),retentionHeadBytes=readFileSync(retentionHead);writeFileSync(retentionHead,'{}');await reject(selected,/unavailable/);writeFileSync(retentionHead,retentionHeadBytes);
 await reject({...selected,historyStateRoot:undefined},/forbidden/);
 const nonTest=loadProfile('test');nonTest.profile='local-dev';nonTest.authority.authentication='local-password';nonTest.storage={databasePath,artifactDirectory:join(f.root,'artifacts')};await reject({...selected,config:nonTest},/requires_verified_cutover/);
 await reopen(f,true,research);await unlock(f);assert.equal(ledger().length,86);assert.deepEqual(await page(f,conversationId),saved);
 await reopen(f,true,selected);await unlock(f);assert.deepEqual(await page(f,conversationId),saved);const after=ledger();assert.equal(after.length,87);assert.deepEqual(after.slice(0,-1),intermediate);
 const profileView=await f.request(f.owner,'/api/runtime/v1/profile');assert.equal(profileView.status,200);assert.deepEqual(await profileView.json(),{activeProfile:'test',selectableProfiles:[]});
 const switchDenied=await f.request(f.owner,'/api/runtime/v1/profile',{profile:'mac-local'});assert.equal(switchDenied.status,409);assert.equal((await switchDenied.json()).code,'select_authenticated_provider_profile_at_launch');assert.equal(profileLoads,0);
 const body={schemaVersion:'1.0.0',producerPin:pin,conversationId},inspect=async()=>{const r=await f.request(f.owner,route+'/reactions',{...body,operation:'inspectReactions',entryIds:[entry.entryId]});assert.equal(r.status,200,await r.clone().text());return (await r.json()).reactions[0];};
 const write=async(operation:string,value:string|null,revision:number)=>{const r=await f.request(f.owner,route+'/reactions',{...body,operation,value,entryId:entry.entryId,expectedRevision:entry.revision,expectedFeedbackRevision:revision});assert.equal(r.status,200,await r.clone().text());return (await r.json()).reaction;};
 const exact='\u{1F469}\u{1F3FD}\u200D\u{1F4BB}',replacement='\u{1F914}',note='Synthetic explicit correction';assert.equal((await inspect()).revision,0);await write('react',exact,0);await write('correctReaction',note,1);
 const old=join(f.root,'old.sqlite');await f.internal.database.backup(old);await write('react',replacement,2);
 await reopen(f,true,selected,old);await unlock(f);assert.equal(f.internal.database.connection.prepare('SELECT emoji FROM conversation_message_reactions WHERE entry_id=?').get(entry.entryId)!.emoji,exact);assert.deepEqual(await inspect(),{entryId:entry.entryId,emoji:null,correction:note,revision:3,withheld:['emoji']});assert.deepEqual(ledger(),after);
 await write('react',null,3);await reopen(f,true,selected,old);await unlock(f);assert.deepEqual(await inspect(),{entryId:entry.entryId,emoji:null,correction:note,revision:4,withheld:['emoji']});
 await write('react',replacement,4);const oldNote=join(f.root,'old-note.sqlite');await f.internal.database.backup(oldNote);await write('correctReaction',null,5);
 await reopen(f,true,selected,oldNote);await unlock(f);assert.equal(f.internal.database.connection.prepare('SELECT correction FROM conversation_message_reactions WHERE entry_id=?').get(entry.entryId)!.correction,note);assert.deepEqual(await inspect(),{entryId:entry.entryId,emoji:replacement,correction:null,revision:6,withheld:['correction']});assert.deepEqual(ledger(),after);
 const journal=readFileSync(join(f.root,'auth','conversation-recovery','reaction-journal.json'),'utf8');assert.ok(!journal.includes(note)&&!journal.includes(exact)&&!journal.includes(replacement));
 const follow=await message(f,conversationId,'Synthetic next question');assert.equal(follow.status,200);assert.match(await follow.text(),/interaction.completed/);const observed=JSON.parse(contexts.at(-1)!);assert.equal(observed.feedback.reactions[0].emoji,replacement);assert.equal(observed.feedback.reactions[0].correction,null);assert.equal(reads,0);
 const jointPath=join(f.root,'auth','conversation-recovery','joint.json');const admittedJoint=JSON.parse(readFileSync(jointPath,'utf8'));assert.equal(admittedJoint.reactionEpoch,6);assert.ok(!JSON.stringify(admittedJoint).includes(note));
 await write('correctReaction','Synthetic independently current correction',6);f.internal.database.exec("CREATE TRIGGER synthetic_feedback_commit_abort BEFORE UPDATE ON conversation_message_reactions BEGIN SELECT RAISE(ABORT,'synthetic interrupted feedback commit'); END");
 const failed=await f.request(f.owner,route+'/reactions',{...body,operation:'react',value:exact,entryId:entry.entryId,expectedRevision:entry.revision,expectedFeedbackRevision:7});assert.equal(failed.status,500);f.internal.database.exec('DROP TRIGGER synthetic_feedback_commit_abort');
 assert.deepEqual(await inspect(),{entryId:entry.entryId,emoji:null,correction:'Synthetic independently current correction',revision:8,withheld:['emoji']});await reopen(f,true,selected);await unlock(f);assert.equal((await inspect()).correction,'Synthetic independently current correction');
 const head=join(f.root,'auth','conversation-recovery','reaction-head.json'),previousHead=readFileSync(head);rmSync(head);await reopen(f,true,selected);await unlock(f);
 const unavailable=await f.request(f.owner,route+'/reactions',{...body,operation:'inspectReactions',entryIds:[entry.entryId]});assert.equal(unavailable.status,503);assert.ok((await page(f,conversationId)).some((row:any)=>row.entryId===entry.entryId));
 const ordinary=await message(f,conversationId,'Synthetic ordinary reply despite unavailable feedback');assert.equal(ordinary.status,200);assert.match(await ordinary.text(),/interaction.completed/);assert.ok(!JSON.parse(contexts.at(-1)!).feedback?.reactions);assert.equal(reads,0);
 const currentEntry=(await page(f,conversationId)).find((row:any)=>row.entryId===entry.entryId);assert.equal(currentEntry.content.state,'retained');
 f.internal.database.exec("CREATE TRIGGER synthetic_erase_commit_abort BEFORE UPDATE OF content_state ON conversation_timeline BEGIN SELECT RAISE(ABORT,'synthetic interrupted erase commit'); END");const eraseBody={producerPin:pin,conversationId,entryId:entry.entryId,expectedRevision:currentEntry.revision,operationId:randomUUID(),idempotencyKey:randomUUID()};const erase=await f.request(f.owner,route+'/erase',eraseBody);assert.equal(erase.status,409);assert.equal((await erase.json()).code,'history_selection_conflict');assert.equal(JSON.parse(readFileSync(jointPath,'utf8')).conversationEpoch,admittedJoint.conversationEpoch+1);f.internal.database.exec('DROP TRIGGER synthetic_erase_commit_abort');
 const pendingPage=await f.request(f.owner,route,envelope('page',{conversationId,direction:'older',pageSize:50}));assert.equal(pendingPage.status,503);await reopen(f,true,selected);await unlock(f);assert.equal((await page(f,conversationId)).find((row:any)=>row.entryId===entry.entryId).content.state,'redacted');const afterErase=JSON.parse(readFileSync(jointPath,'utf8'));assert.equal(afterErase.reactionEpoch,8);assert.equal(afterErase.conversationEpoch,admittedJoint.conversationEpoch+1);
 await f.app.shutdown();writeFileSync(head,previousHead);rmSync(jointPath);await assert.rejects(reopen(f,true,selected),/unavailable/);assert.equal(existsSync(jointPath),false);assert.deepEqual(readFileSync(head),previousHead);
});

test('explicit synthetic combined discovery98 profile preserves ordinary authenticated SSE and retained conversation on upgrade and restart',{timeout:60000},async t=>{
 const selected={mobileSchemaPlan:'calendar-consent/1',personalLists:true,groundedResearch:{library:true,topics:[],allowedOrigins:[],rights:{policyRef:'synthetic-only',licenseUrl:'https://example.invalid/license',use:'passages',retain:'passages'},read:async()=>{throw Error('Unexpected research read');}},messageReactionSchemaPlan:'message-reactions-combined/1'} satisfies Partial<ServerOptions>;
 const discovery={...selected,discoverySchemaPlan:'assistant-discovery-combined/1'} satisfies Partial<ServerOptions>;
 assert.throws(()=>createLifestreamServer({config:loadProfile('test'),...discovery}),/discovery_schema_plan_not_selected/);
 const f=await fixture(true,selected);t.after(async()=>{await f.app.shutdown();await f.close();});const conversationId=await active(f);
 const response=await message(f,conversationId,'Synthetic retained question before upgrade');assert.equal(response.status,200);assert.match(await response.text(),/interaction.completed/);
 const saved=await page(f,conversationId),ledger=()=>f.internal.database.connection.prepare('SELECT id,name,digest,applied_at FROM schema_migrations ORDER BY id').all(),before=ledger();assert.equal(before.length,87);
 await reopen(f,true,discovery);await unlock(f);assert.deepEqual(await page(f,conversationId),saved);const after=ledger();assert.equal(after.length,88);assert.deepEqual(after.slice(0,-1),before);
 const profileView=await f.request(f.owner,'/api/runtime/v1/profile');assert.equal(profileView.status,200);assert.deepEqual(await profileView.json(),{activeProfile:'test',selectableProfiles:[]});
 const switchAttempt=await f.request(f.owner,'/api/runtime/v1/profile',{profile:'mac-local',action:'check'});assert.equal(switchAttempt.status,409);assert.equal((await switchAttempt.json()).code,'discovery_synthetic_profile_fixed');
 const next=await message(f,conversationId,'Synthetic retained question after upgrade');assert.equal(next.status,200);assert.match(await next.text(),/interaction.completed/);const current=await page(f,conversationId);assert.ok(current.length>saved.length);
 await reopen(f,true,discovery);await unlock(f);assert.deepEqual(await page(f,conversationId),current);assert.deepEqual(ledger(),after);
 assert.equal(f.internal.database.connection.prepare('SELECT COUNT(*) AS n FROM discovery_state_scopes').get()!.n,0);
});

test('selected98 ordinary private owner stores inert independent discovery preferences and refuses legacy or locked changes',{timeout:60000},async t=>{
 const selected={mobileSchemaPlan:'calendar-consent/1',personalLists:true,groundedResearch:{library:true,topics:[],allowedOrigins:[],rights:{policyRef:'synthetic-only',licenseUrl:'https://example.invalid/license',use:'passages',retain:'passages'},read:async()=>{throw Error('Unexpected research read');}},messageReactionSchemaPlan:'message-reactions-combined/1'} satisfies Partial<ServerOptions>;
 const discovery={...selected,discoverySchemaPlan:'assistant-discovery-combined/1'} satisfies Partial<ServerOptions>;
 const f=await fixture(true,selected);t.after(async()=>{await f.app.shutdown();await f.close();});await active(f);
 const relation=await f.request(f.owner,`/api/admin/v1/assistants/${f.assistantId}/relationships`,{});assert.equal(relation.status,201);const relationship=(await relation.json()).relationship;
 const path=`/api/admin/v1/assistants/${f.assistantId}/relationships/${relationship.relationshipId}/understanding/v1`;
 const call=(body:Record<string,unknown>)=>f.request(f.owner,path,{schemaVersion:'1.0.0',...body});
 const {extensionSettings}=await import('../../../tests/fixtures/extension-settings.ts');
 const preferences={openEndedPublic:true,readOnlyMailbox:false,coarseArea:true,contact:false,execution:'disabled'};
 const settings={...extensionSettings.understanding,assistantDiscoveryPreference:preferences};
 const draft=(basis:string|null=null,value=settings)=>call({operation:'draft',expectedActiveConfigurationId:basis,idempotencyKey:randomUUID(),settings:value});
 assert.equal((await draft()).status,403);
 await reopen(f,true,discovery);await unlock(f);
 assert.equal((await draft(null,{...settings,assistantDiscoveryPreference:{...preferences,execution:'enabled'}})).status,422);
 const created=await draft();assert.equal(created.status,201,await created.clone().text());const c=(await created.json()).records[0];assert.deepEqual(c.assistantDiscoveryPreference,preferences);
 const bypass=await f.request(f.owner,path.replace('/understanding/v1',`/configurations/${c.configurationId}/activate`),{expectedRevision:c.revision,confirmed:true,idempotencyKey:randomUUID()});assert.equal(bypass.status,409);assert.equal((await bypass.json()).code,'discovery_preference_review_required');
 const activated=await call({operation:'activate',configurationId:c.configurationId,expectedRevision:c.revision,confirmed:true,idempotencyKey:randomUUID()});assert.equal(activated.status,200,await activated.clone().text());
 assert.equal((await draft()).status,409);
 await reopen(f,true,discovery);await unlock(f);
 const inspect=await call({operation:'inspect'});assert.equal(inspect.status,200,await inspect.clone().text());const activeRecord=(await inspect.json()).records.find((r:any)=>r.lifecycle==='active');assert.deepEqual(activeRecord.assistantDiscoveryPreference,preferences);assert.equal(activeRecord.researchMode,'providedOnly');assert.deepEqual(activeRecord.approvedTopicRefs,[]);
 await lock(f);assert.equal((await call({operation:'inspect'})).status,403);assert.equal((await draft(c.configurationId)).status,403);await unlock(f);
 const disabled={...preferences,openEndedPublic:false,coarseArea:false};const revised=await draft(c.configurationId,{...settings,assistantDiscoveryPreference:disabled});assert.equal(revised.status,201,await revised.clone().text());const d=(await revised.json()).records[0];assert.equal((await call({operation:'activate',configurationId:d.configurationId,expectedRevision:d.revision,confirmed:true,idempotencyKey:randomUUID()})).status,200);
 const stored=f.internal.database.connection.prepare('SELECT payload_json FROM assistant_relationship_configurations WHERE configuration_id=?').get(d.configurationId)!;assert.deepEqual(JSON.parse(String(stored.payload_json)).extensions.understanding.assistantDiscoveryPreference,disabled);
 assert.equal(f.internal.database.connection.prepare('SELECT COUNT(*) AS n FROM discovery_state_scopes').get()!.n,0);
});

test('selected discovery owner review is private, current and persisted with no execution authority',{timeout:120000},async t=>{
 let reads=0,fixtures:DiscoveryReviewFixture[]=[];
 const selected={mobileSchemaPlan:'calendar-consent/1',personalLists:true,groundedResearch:{library:true,topics:[],allowedOrigins:[],rights:{policyRef:'synthetic-only',licenseUrl:'https://example.invalid/license',use:'passages',retain:'passages'},read:async()=>{reads++;throw Error('Unexpected research read');}},messageReactionSchemaPlan:'message-reactions-combined/1',discoverySchemaPlan:'assistant-discovery-combined/1',discoveryReviewFixtures:()=>fixtures} satisfies Partial<ServerOptions>;
 const f=await fixture(true,selected);t.after(async()=>{await f.app.shutdown();await f.close();});const conversationId=await active(f);
 const relation=await f.request(f.owner,`/api/admin/v1/assistants/${f.assistantId}/relationships`,{});assert.equal(relation.status,201);const relationship=(await relation.json()).relationship;
 const root=`/api/admin/v1/assistants/${f.assistantId}/relationships/${relationship.relationshipId}`,review=root+'/discovery-review/v1';
 const call=(body:Record<string,unknown>)=>f.request(f.owner,root+'/understanding/v1',{schemaVersion:'1.0.0',...body});
 const {extensionSettings}=await import('../../../tests/fixtures/extension-settings.ts');
 const settings={...extensionSettings.understanding,assistantDiscoveryPreference:{openEndedPublic:true,readOnlyMailbox:false,coarseArea:false,contact:false,execution:'disabled'}};
 const draft=await call({operation:'draft',expectedActiveConfigurationId:null,idempotencyKey:randomUUID(),settings});assert.equal(draft.status,201,await draft.clone().text());const activeConfig=(await draft.json()).records[0];
 assert.equal((await call({operation:'activate',configurationId:activeConfig.configurationId,expectedRevision:activeConfig.revision,confirmed:true,idempotencyKey:randomUUID()})).status,200);
 const inspect=async()=>{const response=await f.request(f.owner,review,{operation:'inspect'});assert.equal(response.status,200,await response.clone().text());return response.json();};
 const initial=await inspect();assert.deepEqual(initial.findings,[]);assert.deepEqual(initial.feedback,[]);
 const now=Date.now(),expiry=now+86400000;
 const source={sourceRef:'fixture:source',revisionRef:'fixture:source:1',policyRef:'fixture:policy',rightsRef:'fixture:rights',validUntil:expiry};
 const fixtureRef:DiscoveryReviewFixture={scope:{assistantId:f.assistantId,userId:f.owner.principalId,relationshipId:relationship.relationshipId,deploymentId:relationship.deploymentId,kind:'public',sourceRef:source.sourceRef,policyRevision:initial.policyRevision},retainUntil:expiry,references:[source.sourceRef,source.revisionRef,source.policyRef,source.rightsRef,'fixture:finding','fixture:material','fixture:purpose','fixture:fact','fixture:correction'],sources:[source],findingIds:['fixture:finding'],correctionRefs:['fixture:correction']};
 fixtures=[fixtureRef];
 const finding:FindingMetadata={canonicalRef:'fixture:finding',materialRevision:'fixture:material',purposeRef:'fixture:purpose',threadRef:null,threadRevision:null,sources:[source],factRefs:['fixture:fact'],interestRefs:[],obligationRefs:[],uncertainty:'qualified',areaRef:null,eventAt:null,actionAt:null,actionDeadline:expiry,earliestUsefulAt:now,lastUsefulAt:expiry,expiresAt:expiry,nextEvaluationAt:now,zone:'UTC',disposition:'pending',reason:'sourceBacked'};
 assert.equal((await f.request(f.owner,review,{operation:'admit',finding})).status,409);
 const host=f.app as unknown as {admin:{admitDiscoveryReviewFixture:(ref:DiscoveryReviewFixture,value:FindingMetadata)=>unknown}};
 assert.ok(host.admin.admitDiscoveryReviewFixture(fixtureRef,finding));
 const saved=(await inspect()).findings[0].finding;assert.deepEqual((await inspect()).findings[0].allowedCorrectionRefs,['fixture:correction']);
 const control={handled:true,muted:true,snoozedUntil:now+60000,correctionRef:'fixture:correction'};
 const update=(expectedRevision:number,changes=control)=>f.request(f.owner,review,{operation:'control',policyRevision:initial.policyRevision,canonicalRef:finding.canonicalRef,expectedRevision,control:changes});
 assert.equal((await update(saved.revision,{...control,correctionRef:'arbitrary:client'})).status,409);
 assert.equal((await update(saved.revision)).status,200);
 assert.equal((await update(saved.revision)).status,409);
 t.mock.method(FixtureInferenceProvider.prototype,'generate',async function*(){yield {kind:'text',text:'Synthetic retained suggestion.'};yield {kind:'done'};});
 const generated=await message(f,conversationId,'Synthetic question');assert.equal(generated.status,200);assert.match(await generated.text(),/interaction.completed/);
 const entry=(await page(f,conversationId)).find((row:any)=>row.speaker==='assistant');assert.ok(entry);
 const react=async(operation:string,value:string|null,revision:number)=>{const r=await f.request(f.owner,route+'/reactions',{schemaVersion:'1.0.0',producerPin:pin,conversationId,operation,value,entryId:entry.entryId,expectedRevision:entry.revision,expectedFeedbackRevision:revision});assert.equal(r.status,200,await r.clone().text());};
 await react('react','❤️',0);await react('correctReaction','Synthetic independent correction',1);
 const observed=(await inspect()).feedback[0];assert.equal(observed.emoji,'❤️');assert.equal(observed.entryRevision,entry.revision);assert.ok(observed.correctionRef&&observed.emojiRef);
 fixtures=[{...fixtureRef,references:[...fixtureRef.references,observed.correctionRef,observed.emojiRef,'feedback:foreign'],correctionRefs:[observed.correctionRef,observed.emojiRef,'feedback:foreign']}];
 assert.deepEqual((await inspect()).findings[0].allowedCorrectionRefs,[observed.correctionRef]);assert.equal((await update(saved.revision+1,{...control,correctionRef:observed.emojiRef})).status,409);
 // Matched stable synthetic HTTP cases: one normal and 61 exact host candidates.
 const originalProjection=ConversationHistoryRepository.prototype.reviewReactionDependencies;let projections=0;
 t.mock.method(ConversationHistoryRepository.prototype,"reviewReactionDependencies",function(this:ConversationHistoryRepository,...args:Parameters<typeof originalProjection>){projections++;return originalProjection.apply(this,args);});
 const timedInspect=async()=>{projections=0;const start=performance.now();const result=await inspect();return {result,projections,elapsed:performance.now()-start};};
 const ordinary=await timedInspect();
 const ordinaryFixtures=fixtures;
 const correctionRefs=[observed.correctionRef,...Array.from({length:60},(_,i)=>`feedback:synthetic-${i}`)];
 fixtures=[{...fixtureRef,references:[...fixtureRef.references,...correctionRefs],correctionRefs}];
 const wide=await timedInspect();
 console.log("review projection matched",JSON.stringify({ordinary:{projections:ordinary.projections,ms:ordinary.elapsed},wide:{projections:wide.projections,ms:wide.elapsed}}));
 assert.deepEqual(wide.result,ordinary.result);assert.equal(wide.projections,ordinary.projections);assert.ok(wide.projections<=3);
 const wideFixture=fixtures[0]!;
 // A changed host custody registry during the request is not a partial success.
 projections=0;
 t.mock.method(ConversationHistoryRepository.prototype,"reviewReactionDependencies",function(this:ConversationHistoryRepository,...args:Parameters<typeof originalProjection>){const result=originalProjection.apply(this,args);if(++projections===2)fixtures=[{...wideFixture,references:wideFixture.references.filter(ref=>ref!=="fixture:fact")}];return result;});
 assert.equal((await f.request(f.owner,review,{operation:"inspect"})).status,403);
 fixtures=[wideFixture];
 const changedHead=join(f.root,"auth","conversation-recovery","reaction-head.json"),changedHeadBytes=readFileSync(changedHead);
 projections=0;
 t.mock.method(ConversationHistoryRepository.prototype,"reviewReactionDependencies",function(this:ConversationHistoryRepository,...args:Parameters<typeof originalProjection>){const result=originalProjection.apply(this,args);if(++projections===1)rmSync(changedHead);return result;});
 try{assert.equal((await f.request(f.owner,review,{operation:"inspect"})).status,503);}finally{writeFileSync(changedHead,changedHeadBytes,{mode:0o600});}
 t.mock.method(ConversationHistoryRepository.prototype,"reviewReactionDependencies",function(this:ConversationHistoryRepository,...args:Parameters<typeof originalProjection>){projections++;return originalProjection.apply(this,args);});

 const extraIds=["fixture:bound-1","fixture:bound-2","fixture:bound-3"];
 fixtures=[{...wideFixture,references:[...wideFixture.references,...extraIds],findingIds:[finding.canonicalRef,...extraIds]}];
 for(const canonicalRef of extraIds)assert.ok(host.admin.admitDiscoveryReviewFixture(fixtures[0]!,{...finding,canonicalRef}));
 const near=await timedInspect();assert.equal(near.projections,wide.projections);assert.equal(near.result.findings.length,4);
 for(const row of near.result.findings)assert.deepEqual(row.allowedCorrectionRefs,[observed.correctionRef]);
 const nearFixture=fixtures[0]!;
 fixtures=[{...nearFixture,findingIds:[...nearFixture.findingIds,"fixture:absent-4"]}];
 projections=0;assert.equal((await f.request(f.owner,review,{operation:"inspect"})).status,403);assert.equal(projections,0);
 assert.equal((await update(saved.revision+1,{...control,handled:false})).status,403);
 fixtures=[nearFixture];assert.deepEqual((await inspect()).findings,near.result.findings);
 fixtures=[{...wideFixture,references:Array.from({length:129},(_,i)=>`fixture:ref-${i}`)}];
 assert.equal((await f.request(f.owner,review,{operation:"inspect"})).status,403);
 // Independent stored finding keeps the existing control/erase regression revisions intact.
 const timedId="fixture:timed-control",timedControl={...control,correctionRef:observed.correctionRef};
 const timedFixture=(count:number):DiscoveryReviewFixture=>{const correctionRefs=[observed.correctionRef,...Array.from({length:count-1},(_,i)=>`feedback:synthetic-save-${i}`)];return {...fixtureRef,references:[...fixtureRef.references,timedId,...correctionRefs],findingIds:[timedId],correctionRefs};};
 fixtures=[timedFixture(1)];assert.ok(host.admin.admitDiscoveryReviewFixture(fixtures[0]!,{...finding,canonicalRef:timedId}));
 const save=(expectedRevision:number,changes=timedControl)=>f.request(f.owner,review,{operation:"control",policyRevision:initial.policyRevision,canonicalRef:timedId,expectedRevision,control:changes});
 assert.equal((await save(1)).status,200);
 const timings=[];
 let timedRevision=2;
 for(const count of [1,61,111]){
  fixtures=[timedFixture(count)];const changes={...timedControl,handled:timedRevision%2===0};
  projections=0;const start=performance.now();const response=await save(timedRevision,changes);const elapsed=performance.now()-start,calls=projections;
  assert.equal(response.status,200,await response.clone().text());const result=await response.json();
  const readback=(await inspect()).findings[0];assert.deepEqual(result,{finding:readback.finding,allowedCorrectionRefs:[observed.correctionRef],execution:"disabled",authority:false});
  assert.deepEqual(result.finding.control,changes);assert.equal(result.finding.revision,++timedRevision);assert.deepEqual(readback.allowedCorrectionRefs,[observed.correctionRef]);
  timings.push({count,calls,ms:elapsed});
 }
 console.log("control projection matched",JSON.stringify(timings));
 assert.ok(timings.every(row=>row.calls===timings[0]!.calls&&row.calls<=10));
 const currentTimedFixture=fixtures[0]!,originalSave=DiscoveryStateRepository.prototype.setFindingControl;
 const scopeRevision=()=>Number(f.internal.database.connection.prepare("SELECT owner_revision FROM discovery_state_scopes").get()!.owner_revision);
 const exactSavedUnavailable=async(response:Response)=>{assert.equal(response.status,503);const result=await response.json();assert.equal(typeof result.correlationId,"string");assert.deepEqual(result,{schemaVersion:"1.0.0",code:"discovery_review_unavailable",message:"Owner control may be saved. Inspect again to check current metadata.",retryable:false,correlationId:result.correlationId});};
 // Loss after exact CAS is not rollback; one admitted write, no metadata egress.
 let before=scopeRevision();
 let afterSave=()=>{fixtures=[{...currentTimedFixture,references:currentTimedFixture.references.filter(ref=>ref!=="fixture:fact")}];};
 const mockedSave=t.mock.method(DiscoveryStateRepository.prototype,"setFindingControl",function(this:DiscoveryStateRepository,...args:Parameters<typeof originalSave>){const result=originalSave.apply(this,args);if(result)afterSave();return result;});
 const changedControl={...timedControl,muted:false};await exactSavedUnavailable(await save(timedRevision,changedControl));
 assert.equal(scopeRevision(),before+1);fixtures=[currentTimedFixture];
 const changedReadback=(await inspect()).findings[0].finding;assert.equal(changedReadback.revision,++timedRevision);assert.deepEqual(changedReadback.control,changedControl);
 before=scopeRevision();
 afterSave=()=>rmSync(changedHead);
 try{await exactSavedUnavailable(await save(timedRevision,timedControl));assert.equal(scopeRevision(),before+1);}finally{writeFileSync(changedHead,changedHeadBytes,{mode:0o600});}
 mockedSave.mock.restore();
 const finalReadback=(await inspect()).findings[0].finding;assert.equal(finalReadback.revision,++timedRevision);assert.deepEqual(finalReadback.control,timedControl);
 assert.equal((await save(timedRevision-1,timedControl)).status,409);assert.equal(scopeRevision(),before+1);
 const unchanged=scopeRevision();
 await lock(f);assert.equal((await save(timedRevision,timedControl)).status,403);await unlock(f);assert.equal(scopeRevision(),unchanged);
 assert.equal((await f.request(f.owner,review.replace(relationship.relationshipId,randomUUID()),{operation:"control",policyRevision:initial.policyRevision,canonicalRef:timedId,expectedRevision:timedRevision,control:timedControl})).status,403);assert.equal(scopeRevision(),unchanged);
 fixtures=[{...currentTimedFixture,references:currentTimedFixture.references.filter(ref=>ref!=="fixture:fact")}];assert.equal((await save(timedRevision,timedControl)).status,409);assert.equal(scopeRevision(),unchanged);fixtures=[currentTimedFixture];
 rmSync(changedHead);try{assert.equal((await save(timedRevision,timedControl)).status,503);assert.equal(scopeRevision(),unchanged);}finally{writeFileSync(changedHead,changedHeadBytes,{mode:0o600});}
 assert.deepEqual((await inspect()).findings[0].finding,finalReadback);
 fixtures=ordinaryFixtures;
 const corrected={...control,correctionRef:observed.correctionRef};const updated=await update(saved.revision+1,corrected);assert.equal(updated.status,200);assert.deepEqual((await updated.json()).allowedCorrectionRefs,[observed.correctionRef]);
 await react('react','🤔',2);
 const replaced=(await inspect()).feedback[0];assert.notEqual(replaced.emojiRef,observed.emojiRef);assert.equal(replaced.correctionRef,observed.correctionRef);
 await react('react',null,3);
 const cleared=(await inspect()).feedback[0];assert.equal(cleared.emoji,null);assert.equal(cleared.emojiRef,null);assert.equal(cleared.correction,'Synthetic independent correction');assert.equal(cleared.correctionRef,observed.correctionRef);
 await reopen(f,true,selected);await unlock(f);
 assert.deepEqual((await inspect()).findings[0].finding.control,corrected);assert.equal((await inspect()).feedback[0].correction,'Synthetic independent correction');
 await lock(f);assert.equal((await f.request(f.owner,review,{operation:'inspect'})).status,403);await unlock(f);
 assert.equal((await f.request(f.owner,review.replace(relationship.relationshipId,randomUUID()),{operation:'inspect'})).status,403);
 const currentFixtures=fixtures;
 fixtures=[{...fixtures[0]!,references:fixtures[0]!.references.filter(ref=>ref!=='fixture:fact')}];
 assert.deepEqual((await inspect()).findings,[]);assert.equal((await update(saved.revision+2,corrected)).status,409);
 fixtures=currentFixtures;assert.deepEqual((await inspect()).findings[0].finding.control,corrected);
 const journal=join(f.root,'auth','relationship-recovery','journal.json'),journalBytes=readFileSync(journal);rmSync(journal);
 assert.equal((await f.request(f.owner,review,{operation:'inspect'})).status,403);writeFileSync(journal,journalBytes,{mode:0o600});
 const reactionHead=join(f.root,'auth','conversation-recovery','reaction-head.json'),headBytes=readFileSync(reactionHead);rmSync(reactionHead);
 assert.equal((await f.request(f.owner,review,{operation:'inspect'})).status,503);assert.equal((await update(saved.revision+2,corrected)).status,503);writeFileSync(reactionHead,headBytes,{mode:0o600});
 const foreign=await f.request(f.owner,'/api/auth/v1/accounts',{username:'synthetic-discovery-member',password:secret()});assert.equal(foreign.status,201);const member=await foreign.json();
 const selfContext=f.internal.localAuth.hostSessionContext(f.owner.sessionId);f.internal.localAuth.effectiveSubjects.execute(selfContext,{schemaVersion:'1.0.0',operationId:randomUUID(),operation:'startContext',expectedGeneration:selfContext.effectiveContext!.generation,payload:{targetUserId:member.principalId}});
 const refreshContext=async()=>{const r=await fetch(f.base+'/api/auth/v1/user-context',{headers:{origin:f.base,cookie:f.owner.cookie}});assert.equal(r.status,200);f.owner.contextRef=(await r.json()).contextRef;};await refreshContext();
 assert.equal((await f.request(f.owner,review,{operation:'inspect'})).status,403);
 const proxyContext=f.internal.localAuth.hostSessionContext(f.owner.sessionId);f.internal.localAuth.effectiveSubjects.execute(proxyContext,{schemaVersion:'1.0.0',operationId:randomUUID(),operation:'endContext',expectedGeneration:proxyContext.effectiveContext!.generation,payload:{}});await refreshContext();await unlock(f);
 const secondRef='fixture:other-finding';fixtures=[{...fixtures[0]!,references:[...fixtures[0]!.references,secondRef],findingIds:[finding.canonicalRef,secondRef]}];const freshHost=f.app as unknown as typeof host;assert.ok(freshHost.admin.admitDiscoveryReviewFixture(fixtures[0]!,{...finding,canonicalRef:secondRef}));
 await react('correctReaction',null,4);const clearedView=await inspect();assert.deepEqual(clearedView.feedback,[]);assert.equal(clearedView.findings.length,1);assert.equal(clearedView.findings[0].finding.canonicalRef,secondRef);assert.deepEqual(clearedView.findings[0].allowedCorrectionRefs,[]);assert.equal((await update(saved.revision+2,corrected)).status,409);
 fixtures=[{...fixtureRef,references:fixtureRef.references.filter(ref=>ref!=='fixture:fact')}];
 assert.deepEqual((await inspect()).findings,[]);assert.equal((await update(saved.revision+2)).status,409);
 const inactive=await call({operation:'draft',expectedActiveConfigurationId:activeConfig.configurationId,idempotencyKey:randomUUID(),settings:{...settings,assistantDiscoveryPreference:{...settings.assistantDiscoveryPreference,openEndedPublic:false}}});assert.equal(inactive.status,201);const disabled=(await inactive.json()).records[0];
 assert.equal((await call({operation:'activate',configurationId:disabled.configurationId,expectedRevision:disabled.revision,confirmed:true,idempotencyKey:randomUUID()})).status,200);assert.equal((await f.request(f.owner,review,{operation:'inspect'})).status,403);
 for(const table of ['discovery_state_cadence','discovery_state_cursors','discovery_state_erasures'])assert.equal(f.internal.database.connection.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()!.n,0);
 assert.equal(reads,0);
});

test('selected exact finding erase is independently admitted before deletion and replays only its scoped digest',{timeout:90000},async t=>{
 let reads=0,fixtures:DiscoveryReviewFixture[]=[];
 const selected={mobileSchemaPlan:'calendar-consent/1',personalLists:true,groundedResearch:{library:true,topics:[],allowedOrigins:[],rights:{policyRef:'synthetic-only',licenseUrl:'https://example.invalid/license',use:'passages',retain:'passages'},read:async()=>{reads++;throw Error('Unexpected research read');}},messageReactionSchemaPlan:'message-reactions-combined/1',discoverySchemaPlan:'assistant-discovery-combined/1',discoveryReviewFixtures:()=>fixtures} satisfies Partial<ServerOptions>;
 const f=await fixture(true,selected);t.after(async()=>{await f.app.shutdown();await f.close();});await active(f);
 const relation=await f.request(f.owner,`/api/admin/v1/assistants/${f.assistantId}/relationships`,{});assert.equal(relation.status,201);const relationship=(await relation.json()).relationship;
 const root=`/api/admin/v1/assistants/${f.assistantId}/relationships/${relationship.relationshipId}`,review=root+'/discovery-review/v1';
 const call=(body:Record<string,unknown>)=>f.request(f.owner,root+'/understanding/v1',{schemaVersion:'1.0.0',...body});
 const {extensionSettings}=await import('../../../tests/fixtures/extension-settings.ts');
 const settings={...extensionSettings.understanding,assistantDiscoveryPreference:{openEndedPublic:true,readOnlyMailbox:false,coarseArea:false,contact:false,execution:'disabled'}};
 const draft=await call({operation:'draft',expectedActiveConfigurationId:null,idempotencyKey:randomUUID(),settings});assert.equal(draft.status,201);const config=(await draft.json()).records[0];
 assert.equal((await call({operation:'activate',configurationId:config.configurationId,expectedRevision:config.revision,confirmed:true,idempotencyKey:randomUUID()})).status,200);
 const inspect=async()=>{const response=await f.request(f.owner,review,{operation:'inspect'});assert.equal(response.status,200,await response.clone().text());return response.json();};
 const policyRevision=(await inspect()).policyRevision,now=Date.now(),expiry=now+86400000;
 const make=(sourceRef:string,ids:string[]):DiscoveryReviewFixture=>{const source={sourceRef,revisionRef:'fixture:source:1',policyRef:'fixture:policy',rightsRef:'fixture:rights',validUntil:expiry};return {scope:{assistantId:f.assistantId,userId:f.owner.principalId,relationshipId:relationship.relationshipId,deploymentId:relationship.deploymentId,kind:'public',sourceRef,policyRevision},retainUntil:expiry,references:[sourceRef,source.revisionRef,source.policyRef,source.rightsRef,...ids,'fixture:material','fixture:purpose','fixture:fact'],sources:[source],findingIds:ids,correctionRefs:[]};};
 const first=make('fixture:source-a',['fixture:erased-a','fixture:unrelated-b']),second=make('fixture:source-c',['fixture:independent-c']);fixtures=[first,second];
 const meta=(ref:DiscoveryReviewFixture,id:string):FindingMetadata=>({canonicalRef:id,materialRevision:'fixture:material',purposeRef:'fixture:purpose',threadRef:null,threadRevision:null,sources:ref.sources,factRefs:['fixture:fact'],interestRefs:[],obligationRefs:[],uncertainty:'qualified',areaRef:null,eventAt:null,actionAt:null,actionDeadline:expiry,earliestUsefulAt:now,lastUsefulAt:expiry,expiresAt:expiry,nextEvaluationAt:now,zone:'UTC',disposition:'pending',reason:'sourceBacked'});
 const host=()=>f.app as unknown as {admin:{admitDiscoveryReviewFixture:(ref:DiscoveryReviewFixture,value:FindingMetadata)=>unknown;recovery:import('../dist/admin/relationship-recovery.js').RelationshipRecovery}};
 for(const ref of fixtures)for(const id of ref.findingIds)assert.ok(host().admin.admitDiscoveryReviewFixture(ref,meta(ref,id)));
 const control={handled:true,muted:true,snoozedUntil:now+60000,correctionRef:null};
 assert.equal((await f.request(f.owner,review,{operation:'control',canonicalRef:'fixture:unrelated-b',policyRevision,expectedRevision:1,control})).status,200);
 const before=(await inspect()).findings.map((r:any)=>r.finding),unrelated=before.filter((r:any)=>r.canonicalRef!=='fixture:erased-a');
 const request={operation:'erase',canonicalRef:'fixture:erased-a',policyRevision,expectedRevision:1,idempotencyKey:randomUUID()};
 const erase=(body=request)=>f.request(f.owner,review,body);
 for(const bad of [{...request,expectedRevision:2},{...request,policyRevision:'stale:policy'},{...request,canonicalRef:'fixture:foreign'},{...request,idempotencyKey:''}])assert.ok([403,409].includes((await erase(bad)).status));
 await lock(f);assert.equal((await erase()).status,403);await unlock(f);
 assert.equal((await f.request(f.owner,review.replace(relationship.relationshipId,randomUUID()),request)).status,403);
 fixtures=[{...first,references:first.references.filter(r=>r!=='fixture:fact')},second];assert.equal((await erase()).status,409);fixtures=[first,second];
 const journal=join(f.root,'auth','relationship-recovery','journal.json'),oldJournal=readFileSync(journal);rmSync(journal);assert.equal((await erase()).status,403);writeFileSync(journal,oldJournal,{mode:0o600});
 const backup=join(f.root,'before-erase.sqlite');await f.internal.database.backup(backup);
 const erased=await erase();assert.equal(erased.status,200,await erased.clone().text());const receipt=(await erased.json()).receipt;assert.equal(receipt.action,'erase-discovery-finding/v1');
 assert.deepEqual((await (await erase()).json()).receipt,receipt);assert.equal((await erase({...request,expectedRevision:2})).status,409);assert.equal((await erase({...request,idempotencyKey:randomUUID()})).status,409);
 assert.deepEqual((await inspect()).findings.map((r:any)=>r.finding),unrelated);assert.equal(host().admin.admitDiscoveryReviewFixture(first,meta(first,request.canonicalRef)),null);
 const persisted=readFileSync(journal,'utf8');assert.ok(!persisted.includes(request.canonicalRef)&&!persisted.includes('fixture:source-a')&&!persisted.includes(request.idempotencyKey));assert.ok(JSON.parse(persisted).intents.some((i:any)=>i.action===receipt.action&&i.discoveryErasure.canonicalDigest===receipt.artifacts[0].id));
 // The untouched synthetic old image still contains both findings. Opening the
 // ordinary host applies the same external current journal before any review.
 await reopen(f,true,selected,backup);await unlock(f);
 assert.deepEqual((await inspect()).findings.map((r:any)=>r.finding),unrelated);assert.deepEqual((await (await erase()).json()).receipt,receipt);assert.equal(host().admin.admitDiscoveryReviewFixture(first,meta(first,request.canonicalRef)),null);
 // Interrupt exactly after journal admission, before SQL apply. Pending current
 // relationship refuses ordinary read/write while the old payload still exists.
 const pending={...request,canonicalRef:'fixture:unrelated-b',expectedRevision:2,idempotencyKey:randomUUID()};
 const recovery=host().admin.recovery,original=recovery.apply;recovery.apply=function(){throw Error('synthetic interruption after intent');};
 assert.equal((await erase(pending)).status,503);recovery.apply=original;
 assert.equal(f.internal.database.connection.prepare('SELECT COUNT(*) AS n FROM discovery_state_findings').get()!.n,2);
 assert.equal((await f.request(f.owner,review,{operation:'inspect'})).status,403);assert.equal((await erase(pending)).status,403);assert.equal(host().admin.admitDiscoveryReviewFixture(first,meta(first,pending.canonicalRef)),null);
 await reopen(f,true,selected);await unlock(f);
 assert.deepEqual((await inspect()).findings.map((r:any)=>r.finding),unrelated.filter((r:any)=>r.canonicalRef==='fixture:independent-c'));
 const recovered=await erase(pending);assert.equal(recovered.status,200);assert.equal((await recovered.json()).receipt.action,receipt.action);
 assert.equal(host().admin.admitDiscoveryReviewFixture(first,meta(first,pending.canonicalRef)),null);
 assert.equal(f.internal.database.connection.prepare('SELECT COUNT(*) AS n FROM discovery_state_erasures').get()!.n,2);
 // Existing relationship source withdrawal changes its independently derived
 // epoch. Old scope cannot be reused or rebased to create new authority.
 const getRelationship=async()=> (await (await f.request(f.owner,root)).json()).relationship;
 const current=await getRelationship(),candidateResponse=await f.request(f.owner,root+'/candidates',{content:'Synthetic private withdrawal source',source:'fixture',sourceFamily:'fixture:family',contextUse:'baseline',uncertainty:'low',expectedRevision:current.revision,idempotencyKey:randomUUID()});assert.equal(candidateResponse.status,201,await candidateResponse.clone().text());const candidate=(await candidateResponse.json()).candidate;
 const priorEpoch=host().admin.recovery.researchEpoch(relationship.relationshipId);
 const withdrawal=await f.request(f.owner,root+'/privacy',{action:'delete-source',expectedRevision:(await getRelationship()).revision,idempotencyKey:randomUUID(),targets:[{kind:'record',id:candidate.candidateId,revision:candidate.revision}]});assert.equal(withdrawal.status,200,await withdrawal.clone().text());
 assert.notEqual(host().admin.recovery.researchEpoch(relationship.relationshipId),priorEpoch);assert.deepEqual((await inspect()).findings,[]);assert.equal(host().admin.admitDiscoveryReviewFixture(second,meta(second,'fixture:independent-c')),null);
 assert.equal(f.internal.database.connection.prepare('SELECT COUNT(*) AS n FROM discovery_state_findings').get()!.n,1,'stale metadata retained but no authority to use or reset the scope');
 const disabled=await call({operation:'draft',expectedActiveConfigurationId:config.configurationId,idempotencyKey:randomUUID(),settings:{...settings,assistantDiscoveryPreference:{...settings.assistantDiscoveryPreference,openEndedPublic:false}}});assert.equal(disabled.status,201);const next=(await disabled.json()).records[0];
 assert.equal((await call({operation:'activate',configurationId:next.configurationId,expectedRevision:next.revision,confirmed:true,idempotencyKey:randomUUID()})).status,200);assert.equal((await erase()).status,403);
 assert.equal(reads,0);
});

const accountPath=retentionPath+'?scope=account';
const savingChoice=(enabled:boolean,expectedRevision:number)=>({schemaVersion:'1.0.0',operation:'setAccountSaving',enabled,expectedRevision});

test('account saving covers every chat, survives restart, preserves history and never backfills paused messages', {timeout:20000}, async t=>{
 const f=await fixture();
 t.after(async()=>{await f.app.shutdown();await f.close();});
 const first=await active(f,true);
 const previous=observe(f,first,'Keep this saved text');
 const second=(await create(f)).conversationId;
 const original=f.assistantId;
 const created=await f.request(f.owner,'/api/admin/v1/assistants',{displayName:'Another synthetic Assistant'});
 assert.equal(created.status,201);
 const assistant=await created.json();
 f.assistantId=assistant.assistantId;
 assert.equal((await f.request(f.owner,'/api/admin/v1/assistants/'+f.assistantId+'/activate',{profileId:assistant.profile.profileId,expectedActiveRevision:null})).status,200);
 const other=(await create(f)).conversationId;
 const read=async()=>{const r=await f.request(f.owner,accountPath);assert.equal(r.status,200);return r.json();};
 const toggle=(enabled:boolean,revision:number)=>f.request(f.owner,accountPath,savingChoice(enabled,revision));
 assert.equal((await read()).enabled,true);
 assert.equal((await toggle(false,0)).status,200);
 assert.equal((await toggle(true,0)).status,409);
 assert.equal((await read()).enabled,false);
 assert.equal((await (await policy(f)).json()).realDataEnabled,false);
 for(const id of [first,second,other])assert.equal(observe(f,id,'Do not retain').content.state,'unavailable');
 const pending=observe(f,second,'Pending while paused','accepted');
 assert.deepEqual((await page(f,first))[0].content,previous.content);
 assert.equal((await apply(f,false)).status,200);
 assert.equal((await read()).hasExceptions,true);
 f.assistantId=original;
 await reopen(f);
 await unlock(f);
 assert.equal((await read()).enabled,false);
 assert.deepEqual((await page(f,first))[0].content,previous.content);
 assert.equal((await toggle(true,1)).status,200);
 assert.equal((await read()).enabled,true);
 const context=f.internal.localAuth.hostSessionContext(f.owner.sessionId);
 const scope={actorId:context.principalId,effectiveUserId:context.principalId,contextGeneration:context.effectiveContext!.generation,authorityCurrent:()=>{f.internal.localAuth.assertCurrent(context,false);return true;}};
 const complete=(conversationId:string,old?:typeof pending)=>f.internal.durableConversations.observe(scope,{
  entryId:old?.entryId??randomUUID(),turnId:old?.turnId??randomUUID(),conversationId,speaker:'human',modality:'text',state:'completed',
  occurredAt:new Date(Date.now()+1000).toISOString(),expectedRevision:old?.revision??0,text:'Synthetic message',attribution:'authenticatedTypedOwner'
 });
 assert.equal(complete(first).content.state,'retained');
 assert.equal(complete(second).content.state,'retained');
 assert.equal(complete(other).content.state,'unavailable','per-Assistant withdrawal remains authoritative');
 assert.equal(complete(second,pending).content.state,'unavailable');
 assert.deepEqual((await page(f,first)).map((v:any)=>v.content.state),['retained','unavailable','retained']);
});

test('account saving rejects invalid scopes, stale contexts, missing CSRF and destructive commands', {timeout:20000}, async t=>{
 const f=await fixture();t.after(f.close);
 await active(f);
 const path=join(f.root,'auth','conversation-retention-policy','owner.json');
 const before=readFileSync(path);
 const body=savingChoice(false,0);
 for(const payload of [{...body,userId:randomUUID()},{...body,assistantId:f.assistantId},proposal(f.assistantId,false)]) {
  assert.equal((await f.request(f.owner,accountPath,payload)).status,422);
 }
 assert.equal((await f.request(f.owner,accountPath+'&scope=account',body)).status,422);
 assert.equal((await f.request(f.owner,accountPath,body,{'x-lifestream-csrf':''})).status,403);
 assert.ok((await f.request(f.owner,accountPath,body,{'x-lifestream-user-context':randomUUID()})).status>=400);
 await lock(f);
 assert.equal((await f.request(f.owner,accountPath,body)).status,403);
 assert.equal((await f.request(f.owner,accountPath)).status,403);
 assert.deepEqual(readFileSync(path),before);
});
