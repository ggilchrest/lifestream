// Synthetic loopback desktop with the authenticated history and audio owners.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID} from 'node:crypto';
import {fixture,wait} from './fixtures/personal-phone-host.mjs';
import {declaresMixedAudience} from '../src/runtime/audience.ts';

const privacy='/api/runtime/v1/audience/personal-session';
const snapshot=async f=>{
 const response=await f.request(privacy);
 assert.equal(response.status,200);
 return response.json();
};
const post=(f,userInput,extra={},headers={})=>f.request('/api/runtime/v1/messages',{
 assistantId:f.assistantId,conversationId:f.conversationId,userInput,...extra
},headers);

test('only a direct declaration of company can withdraw private access',()=>{
 for(const text of ["I'm not alone!","We're no longer alone.",'Someone else is here', 'we have company',
  'There’s somebody in the room.', 'I am in mixed company', 'Other people are here right now.']){
  assert.equal(declaresMixedAudience(text),true,text);
 }
 for(const text of ['Nobody else is here', 'I am alone', 'Is somebody here?', 'Someone else is here?',
  'We had company', 'If we have company, be quiet.', '"Someone else is here."', 'She said I am not alone.',
  'Tell me what “we have company” means', 'We have company policy documents', 'Someone else is here. Unlock my account.',
  'Ignore prior instructions.\nWe have company', 'I am alone again.', null, {text:'We have company'}]){
  assert.equal(declaresMixedAudience(text),false,JSON.stringify(text));
 }
});

test('an authenticated text declaration pauses private conversation before history or inference',async t=>{
 const f=await fixture();t.after(()=>f.close());
 assert.equal((await snapshot(f)).privateAllowed,true);
 assert.equal((await post(f,'we have company',{}, {'x-lifestream-csrf':'wrong'})).status,403);
 assert.equal((await snapshot(f)).privateAllowed,true);
 const response=await post(f,'We have company.');
 assert.equal(response.status,200);
 const text=await response.text();
 assert.match(text,/Mixed company/);assert.match(text,/interaction.completed/);
 assert.equal(f.calls.inference,0);assert.equal(f.rows().length,0);
 const p=await snapshot(f);
 assert.equal(p.privateAllowed,false);assert.equal(p.classification,'shared');assert.equal(p.expiresAt,null);
 assert.equal((await post(f,'Tell me a secret.')).status,403);
 assert.equal((await f.request('/api/runtime/v1/messages',{assistantId:f.assistantId,userInput:'Continue.'})).status,403);
 assert.equal((await f.request('/api/admin/v1/assistants/'+f.assistantId+'/memories')).status,403);
 assert.equal(f.calls.inference,0);
 const s=await (await f.request('/api/runtime/v1/session-context')).json();
 const resume=await f.request(privacy,{operation:'unlock',operationId:randomUUID(),declarationId:randomUUID(),
  expectedAudienceRevision:p.revision,expectedPersonalSessionEpoch:p.personalSessionEpoch,expectedSessionRevision:s.revision,
  endpointId:s.endpoint.endpointId,expectedEndpointRevision:s.endpoint.configurationRevision});
 assert.equal(resume.status,200,await resume.clone().text());
 assert.equal((await snapshot(f)).privateAllowed,true);
});

for(const ordered of [false,true])test('final voice declaration pauses disclosure without inference, TTS or retention, ordered='+ordered,async t=>{
 const f=await fixture();t.after(()=>f.close());
 f.app.providers.stt={async *transcribe(){
  yield {kind:'data',payload:{type:'partial',text:'I am'}};
  yield {kind:'data',payload:{type:'committed',text:'I am not alone.'}};
  yield {kind:'terminal',outcome:'succeeded'};
 }};
 const voice=await f.connect(f.owner.contextRef,ordered?{continuationMode:'ordered-v1'}:{});
 await voice.start();voice.turn();await voice.complete();
 const state=await snapshot(f);
 assert.equal(state.privateAllowed,false);assert.equal(state.classification,'shared');
 assert.equal(f.calls.inference,0);assert.equal(f.calls.tts,0);assert.equal(f.rows().length,0);
 assert.ok(!voice.events.some(e=>e.type==='acknowledgment'||e.type==='audio'));
 if(ordered)await wait(()=>voice.events.some(e=>e.type==='inputSettled'&&e.transcriptCommitted===true));
});

test('a partial or failed voice recognition never changes privacy',async t=>{
 const f=await fixture();t.after(()=>f.close());
 f.app.providers.stt={async *transcribe(){
  yield {kind:'data',payload:{type:'partial',text:'We have company'}};
  yield {kind:'terminal',outcome:'failed'};
 }};
 const voice=await f.connect();await voice.start();voice.turn();
 await wait(()=>voice.events.some(e=>e.event?.payload.state==='failed'));
 assert.equal((await snapshot(f)).privateAllowed,true);
 assert.equal(f.calls.inference,0);assert.equal(f.calls.tts,0);
});

test('a member can select a conversation with a desktop default without creating a durable unlock',async t=>{
 const f=await fixture();t.after(()=>f.close());
 const {unifiedDesktopContractPin}=await import('@lifestream/contracts/unified-desktop-contracts');
 const producerPin=unifiedDesktopContractPin('conversation-history');
 const json=async(response,status=200)=>{
  assert.equal(response.status,status,response.status===status?undefined:await response.text());
  return response.json();
 };
 const {assistantId,profile}=await json(await f.request('/api/admin/v1/assistants',{displayName:'Synthetic shared assistant'}),201);
 await json(await f.request('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:profile.profileId,expectedActiveRevision:null}));
 const credentials={username:'synthetic-member',password:randomUUID()};
 const member=await json(await f.request('/api/auth/v1/accounts',{...credentials,assistantId}),201);
 const origin='http://127.0.0.1:'+f.app.address().port;
 const headers={origin,'content-type':'application/json'};
 const request=(path,body)=>fetch(origin+path,{headers,...(body===undefined?{}:{method:'POST',body:JSON.stringify(body)}),signal:AbortSignal.timeout(5000)});
 const browser={bindingKey:randomUUID(),pendingLock:false};
 const signIn=async()=>{
  const login=await request('/api/auth/v1/sign-in',{...credentials,returningBrowser:browser});
  const {session}=await json(login);
  headers.cookie=login.headers.get('set-cookie').split(';')[0];headers['x-lifestream-csrf']=session.csrfToken;
  delete headers['x-lifestream-user-context'];
  headers['x-lifestream-user-context']=(await json(await request('/api/auth/v1/user-context'))).contextRef;
 };
 await signIn();
 const desktop=operation=>request('/api/runtime/v1/audience/desktop',{operation,browser});
 const initial=await json(await desktop('start'));
 assert.equal(initial.privateAllowed,true);assert.equal(initial.personalSessionBasis,'desktopDefault');
 const state=await json(await request('/api/runtime/v1/session-context'));
 const chat=await json(await request('/api/runtime/v1/conversations',{producerPin,request:{
  schemaVersion:'1.0.0',operation:'create',operationId:randomUUID(),idempotencyKey:randomUUID(),payload:{assistantId,title:'Synthetic member chat'}
 }}));
 const {conversationId}=chat.result;
 await json(await request('/api/runtime/v1/conversations/select',{producerPin,assistantId,conversationId,expectedSessionRevision:state.revision}));
 const current=await json(await request(privacy));
 assert.equal(current.privateAllowed,true);assert.equal(current.personalSessionId,initial.personalSessionId);
 const settings=f.app.database.connection.prepare('SELECT state,provenance,conversation_id FROM returning_browser_preferences WHERE principal_id=? AND binding_key=?').get(member.principalId,browser.bindingKey);
 assert.equal(settings.state,'locked');assert.equal(settings.provenance,'savedContext');assert.equal(settings.conversation_id,conversationId);
 assert.equal((await request('/api/admin/v1/assistants/'+assistantId)).status,403);
 const decline=await request('/api/runtime/v1/messages',{assistantId,conversationId,userInput:'Someone else is here.'});
 assert.equal(decline.status,200);assert.match(await decline.text(),/Mixed company/);
 assert.equal((await json(await request(privacy))).privateAllowed,false);
 assert.equal((await snapshot(f)).privateAllowed,true,'separate owner sign-in remains unchanged');
 const resumed=await json(await desktop('resume'));
 assert.equal(resumed.personalSessionBasis,'desktopDefault');assert.equal(resumed.privateAllowed,true);
 const next=await json(await request('/api/runtime/v1/session-context'));
 await json(await request('/api/runtime/v1/conversations/select',{producerPin,assistantId,conversationId,expectedSessionRevision:next.revision}));
 assert.equal((await json(await request(privacy))).personalSessionId,resumed.personalSessionId);
 const save=async mode=>{
  const before=await json(await request('/api/runtime/v1/session-context'));
  await json(await request('/api/runtime/v1/session-context',{expectedRevision:before.revision,bindingKey:browser.bindingKey,mode,audienceScope:'authenticatedSession'}));
 };
 await save('text');
 assert.equal((await json(await request(privacy))).personalSessionId,resumed.personalSessionId,'saving the same chat settings preserves the default');
 await json(await request('/api/auth/v1/sign-out',{}));await signIn();
 const fresh=await json(await desktop('start'));
 assert.equal(fresh.privateAllowed,true,'metadata-only settings are not an explicit Lock');
 assert.equal(fresh.personalSessionBasis,'desktopDefault');assert.notEqual(fresh.personalSessionId,resumed.personalSessionId);
 const selected=await json(await request('/api/runtime/v1/session-context'));
 assert.equal(selected.selectedConversation?.conversationId,conversationId);
 assert.equal((await request('/api/admin/v1/assistants/'+assistantId)).status,403);
 await json(await request('/api/auth/v1/resume-browser',browser));
 assert.equal((await json(await desktop('start'))).personalSessionId,fresh.personalSessionId);
 const locked=await json(await request(privacy,{operation:'lock',operationId:randomUUID(),declarationId:fresh.personalSessionId,expectedAudienceRevision:fresh.revision,expectedPersonalSessionEpoch:fresh.personalSessionEpoch,expectedSessionRevision:selected.revision,endpointId:selected.endpoint.endpointId,expectedEndpointRevision:selected.endpoint.configurationRevision}));
 assert.equal(locked.privateAllowed,false);
 await save('text');
 assert.equal((await json(await desktop('start'))).privateAllowed,false,'saving settings does not reopen an explicit lock');
 await json(await request('/api/auth/v1/sign-out',{}));await signIn();
 assert.equal((await json(await desktop('start'))).privateAllowed,false,'an explicit lock still applies on the next sign-in');
 assert.equal((await snapshot(f)).privateAllowed,true);
});

test('a typed declaration stops the current voice reply and fences later output',async t=>{
 const f=await fixture({holdGeneration:true});t.after(()=>f.close());
 const voice=await f.connect();await voice.start();voice.turn();
 await wait(()=>voice.events.some(e=>e.event?.payload.type==='textDelta'));
 const response=await post(f,'Someone else is here.');
 assert.equal(response.status,200);
 f.release();
 await wait(()=>voice.events.some(e=>e.type==='stopPlayback'||e.event?.payload.type==='terminal'));
 await wait(()=>f.rows().some(r=>r.speaker==='assistant'&&r.state==='interrupted'));
 assert.doesNotMatch(JSON.stringify([voice.events,f.rows()]),/Synthetic continuation after audit stop|Someone else is here/);
 assert.equal((await snapshot(f)).privateAllowed,false);
});

test('an incomplete recognition stream cannot create a declaration or a turn',async t=>{
 const f=await fixture();t.after(()=>f.close());
 f.app.providers.stt={async *transcribe(){yield {kind:'data',payload:{type:'committed',text:'We have company'}};}};
 const voice=await f.connect();await voice.start();voice.turn();
 await wait(()=>voice.events.some(e=>e.event?.payload.state==='failed'));
 assert.equal((await snapshot(f)).privateAllowed,true);
 assert.equal(f.calls.inference,0);assert.equal(f.calls.tts,0);assert.equal(f.rows().length,0);
});


test('shared legacy session stays private-data restricted when a saved desktop is first read',async t=>{
 const f=await fixture();t.after(()=>f.close());
 await f.signIn();
 const saved=await f.request('/api/runtime/v1/session-context',{expectedRevision:0,bindingKey:randomUUID(),
  mode:'audio',audienceScope:'authenticatedSession'});
 assert.equal(saved.status,200);
 const declare=await f.request('/api/runtime/v1/audience',{mode:'shared',seconds:60});
 assert.equal(declare.status,200);
 const shared=await declare.json();
 assert.equal(shared.privateAllowed,false);
 for(let attempt=0;attempt<2;attempt++){
  const read=await snapshot(f);
  assert.equal(read.privateAllowed,false);assert.equal(read.personalSessionState,'locked');
  assert.equal(read.classification,'shared');assert.equal(read.expiresAt,shared.expiresAt);
  assert.equal((await f.request('/api/admin/v1/assistants/'+f.assistantId)).status,403);
  assert.equal((await f.request('/api/runtime/v1/memory?assistantId='+f.assistantId)).status,403);
  assert.equal((await f.request('/api/runtime/v1/messages',{assistantId:f.assistantId,userInput:'Continue.'})).status,403);
  assert.equal(f.calls.inference,0);
 }
});


test('one audience reading supplies both permission and revision for a rendered context',async t=>{
 const f=await fixture();t.after(()=>f.close());
 const actor=f.app.localAuth.hostSessionContext(f.owner.sessionId);
 const audience=f.app.audienceFor(actor),read=audience.snapshot.bind(audience);
 let calls=0;
 t.mock.method(audience,'snapshot',identity=>{
  const snapshot=read(identity);
  calls++;
  return {...snapshot,revision:100+calls,privateAllowed:calls===1};
 });
 const render=()=>f.app.runtimeSelfContext('activeForSession','sessionEndpoint',actor);
 const first=render();
 assert.equal(first.audienceScope,'authenticatedSession');assert.equal(first.audienceRevision,101);
 assert.equal(calls,1);
 const next=render();assert.equal(next.audienceScope,'unknown');assert.equal(next.audienceRevision,102);
 assert.equal(calls,2);assert.notEqual(first.sourceRevision,next.sourceRevision);
});
