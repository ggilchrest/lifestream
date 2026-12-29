import test from 'node:test';
import assert from 'node:assert/strict';
import {createNativeAuthJSONFixture} from './fixtures/native-auth-json-fixture.mjs';
import {scene,id,settle} from './fixtures/context-draft-owner-join.mjs';
const text='Owned same-context draft remains unsent';
const within=async(promise,label)=>{let timer;try{return await Promise.race([promise,new Promise((_,reject)=>timer=setTimeout(()=>reject(Error('Owned fixture wait: '+label)),1500))]);}finally{clearTimeout(timer);}};
const row={reaction:null,conversationId:id(5),effectiveUserId:id(1),actorId:id(1),createdAt:'2026-10-17T00:00:00Z',entryId:id(20),turnId:id(21),order:1,speaker:'human',modality:'text',state:'completed',content:{state:'retained',text:'Owned previously saved text'},revision:1};
const input=f=>f.doc.getElementById('room-message');
async function seed(){const f=await scene({retentionEnabled:true,entries:[row]});input(f).value=text;input(f).oninput();assert.equal(f.shell.history.readDraft().text,text);return f;}
async function unavailable(f){f.watchCaptures.at(-1).onUnavailable();await settle();assert.equal(f.originalUC.read(),null);assert.equal(f.originalUC.snapshot().phase,'protected');assert.equal(f.shell.history.readDraft().text,'');assert.equal(f.shell.history.readInputBinding(),null);assert.equal(f.shell.history.snapshot().entries.length,0);assert.equal(input(f).value,'');assert.equal(f.doc.getElementById('room-send').disabled,true);}
async function restored(f){assert.equal(await f.originalUC.refresh(),true);await f.shell.history.refresh();await settle();}
test('original UC disconnect and fresh same-owner check retain exact unsent draft without replay',async()=>{
 const f=await seed();try{const auth=f.win.lifestreamAuth,session=auth.session,history=f.shell.history,controller=f.originalUC,before=history.readBindingState();await unavailable(f);await restored(f);assert.equal(f.win.lifestreamAuth,auth);assert.equal(auth.session,session);assert.equal(f.shell.history,history);assert.equal(f.originalUC,controller);assert.equal(history.readDraft().text,text);assert.equal(input(f).value,text);assert.equal(history.readBindingState().generation,before.generation);assert.deepEqual(history.snapshot().entries,[row]);assert.equal(f.calls.filter(c=>c.path.includes('/messages')||c.path.includes('/delivery')).length,0);}finally{await f.close();}
});
test('ordinary explicit finite recheck and repeated unverified transport failure retain intent but grant no read/input',async()=>{
 const f=await seed();try{
  await f.originalUC.refresh();await f.shell.history.refresh();await settle();assert.equal(input(f).value,text);
  await unavailable(f);f.setUCError(Error('Owned synthetic transport unavailable'));assert.equal(await f.originalUC.refresh(),false);await settle();assert.equal(f.originalUC.read(),null);assert.equal(f.shell.history.readDraft().text,'');assert.equal(f.shell.history.readInputBinding(),null);assert.equal(input(f).value,'');assert.throws(()=>f.shell.history.writeDraft('Unadmitted replacement'),/context changed/);await assert.rejects(f.shell.history.select(id(9)),/context changed/);
  f.watchCaptures.at(-1).onUnavailable();await settle();f.setUCError(null);await restored(f);assert.equal(input(f).value,text);assert.equal(f.shell.history.readDraft().text,text);
 }finally{await f.close();}
});
for(const status of [401,403,409,422,423])test(`authoritative ${status} during finite check hard-retires original intent`,async()=>{
 const f=await seed();try{await unavailable(f);f.setUCError(Object.assign(Error('Owned denial'),{status}));assert.equal(await f.originalUC.refresh(),false);f.setUCError(null);await restored(f);assert.equal(f.shell.history.readDraft().text,'');assert.equal(input(f).value,'');}finally{await f.close();}
});
for(const field of ['actor','session','effectiveUser','installation','generation','staleGeneration','authorityRevision','contextRef','malformed'])test(`fresh ${field} mismatch hard-retires original intent`,async()=>{
 const f=await seed();try{
  const original=structuredClone(f.envelope),changed=structuredClone(original);await unavailable(f);
  if(field==='actor'){changed.context.actorId=id(90);changed.actor.principalId=id(90);}
  if(field==='session')changed.context.authenticatedSessionId=id(91);
  if(field==='effectiveUser'){changed.context.effectiveUserId=id(92);changed.effectiveUser.principalId=id(92);changed.impersonating=true;}
  if(field==='installation')changed.context.installationId=id(93);
  if(field==='generation')changed.context.generation++;
  if(field==='staleGeneration')changed.context.generation=0;
  if(field==='authorityRevision')changed.context.authorityRevision++;
  if(field==='contextRef')changed.contextRef=id(94);
  if(field==='malformed')delete changed.context.installationId;
  f.setUCValue(changed);await f.originalUC.refresh();await settle();assert.equal(f.shell.history.readDraft().text,'');assert.equal(input(f).value,'');
  f.setUCValue(original);await f.originalUC.refresh();await f.shell.history.refresh();await settle();assert.equal(f.shell.history.readDraft().text,'');assert.equal(input(f).value,'');
 }finally{await f.close();}
});
for(const field of ['endpoint','endpointRevision','sessionRevision','conversation','conversationRevision','assistant','profile','profileRevision'])test(`fresh workspace/session ${field} mismatch cannot restore old input`,async()=>{
 const f=await seed();try{
  await unavailable(f);const session=f.readSessionDTO();
  if(field==='endpoint')session.endpoint.endpointId=id(81);
  if(field==='endpointRevision')session.endpoint.configurationRevision++;
  if(field==='sessionRevision')session.revision++;
  if(field==='conversation'){session.conversationId=id(9);session.conversation.conversationId=id(9);}
  if(field==='conversationRevision')session.conversation.revision++;
  if(field==='assistant')f.ctx.assistantId=id(82);
  if(field==='profile')f.ctx.profileId=id(83);
  if(field==='profileRevision')f.ctx.profileRevision++;
  f.setRequestHook(async path=>path==='/api/runtime/v1/session-context'?{handled:true,value:session}:null);
  await restored(f);assert.equal(f.shell.history.readDraft().text,'');assert.equal(input(f).value,'');
 }finally{await f.close();}
});
for(const type of ['authorizationRevoked','contextChanged'])test(`typed ${type} stays a hard retirement fence`,async()=>{
 const f=await seed();try{
  await unavailable(f);const value=structuredClone(f.envelope);value.event={schemaVersion:'1.0.0',eventId:id(70),eventSequence:1,context:structuredClone(value.context),occurredAt:'2026-10-17T00:00:01Z',type};f.watchCaptures.at(-1).onContext(value);await settle();
  const fresh=structuredClone(f.envelope);if(type==='authorizationRevoked')fresh.context.generation++;
  f.setUCValue(fresh);await f.originalUC.refresh();await f.shell.history.refresh();await settle();assert.equal(f.shell.history.readDraft().text,'');assert.equal(input(f).value,'');
 }finally{await f.close();}
});
for(const mode of ['manualLock','signout','authOwner','sameIdSessionObject','historyMethod','shellOwner','publicProtect'])test(`${mode} cannot borrow transient draft continuity`,async()=>{
 const f=await seed();try{
  const authentication=f.win.lifestreamAuth,method=f.shell.history.readInputBinding,shell=f.win.lifestreamShell;await unavailable(f);
  if(mode==='manualLock'){f.doc.documentElement.dataset.audienceProtected='true';f.event('lifestream-audience',{privateAllowed:false,sourcePrivateAllowed:false,cause:'manualLock'});f.doc.documentElement.dataset.audienceProtected='false';}
  if(mode==='signout'){authentication.session=null;f.event('lifestream-auth');await settle();authentication.session={principalId:id(1),sessionId:id(2),adminExpiresAt:'2099-01-01T00:00:00Z'};f.event('lifestream-auth');await settle();}
  if(mode==='authOwner')f.win.lifestreamAuth={...authentication};
  if(mode==='sameIdSessionObject')authentication.session={...authentication.session};
  if(mode==='historyMethod')f.shell.history.readInputBinding=()=>null;
  if(mode==='shellOwner')f.win.lifestreamShell={...shell};
  if(mode==='publicProtect')await f.originalUC.protect('User context updates disconnected. Private content is protected until rechecked.','protected',true);
  await f.originalUC.refresh();await f.shell.history.refresh();await settle();assert.equal(f.shell.history.readDraft().text,'');assert.equal(input(f).value,'');
  f.win.lifestreamAuth=authentication;f.win.lifestreamShell=shell;f.shell.history.readInputBinding=method;
 }finally{await f.close();}
});
test('a pre-disconnect borrowed timeline response cannot become current after same-owner recovery',async()=>{
 const f=await seed();try{
  let release,entered;const started=new Promise(r=>entered=r);let held=true;
  f.setRequestHook(async(path,options)=>{if(path==='/api/runtime/v1/conversations'&&JSON.parse(options.body).request.operation==='page'&&held){held=false;entered();return new Promise(r=>release=()=>r({handled:true,value:{producerPin:f.pins['conversation-history'],result:{schemaVersion:'1.0.0',conversationId:id(5),contextGeneration:1,eventSequence:2,entries:[{...row,content:{state:'retained',text:'Old response must stay retired'}}],nextCursor:null,previousCursor:null},limitations:[]}}));}return null;});
  const old=f.shell.history.loadTimeline().then(()=>({accepted:true}),error=>({accepted:false,stale:error.stale}));await started;await unavailable(f);await restored(f);release();const result=await old;assert.equal(result.accepted,false);assert.equal(result.stale,true);assert.deepEqual(f.shell.history.snapshot().entries,[row]);assert.equal(input(f).value,text);
 }finally{await f.close();}
});
for(const stage of ['session','catalog','page'])for(const mode of ['transport','401','403','409','422','malformed'])test(`${stage} ${mode} preserves unverified intent only for ordinary transport`,async()=>{
 const f=await seed();try{
  await unavailable(f);f.setRequestHook(async(path,options)=>{
   const operation=path==='/api/runtime/v1/conversations'?JSON.parse(options.body).request.operation:null;
   const selected=stage==='session'?path==='/api/runtime/v1/session-context':stage==='catalog'?operation==='list':operation==='page';
   if(!selected)return null;
   if(mode==='transport')throw Error('Synthetic ordinary read failure');
   if(mode!=='malformed')throw Object.assign(Error('Synthetic authoritative read denial'),{status:Number(mode)});
   return {handled:true,value:stage==='session'?null:{producerPin:f.pins['conversation-history'],result:stage==='catalog'?{schemaVersion:'1.0.0',conversations:'not-array',nextCursor:null}:{schemaVersion:'1.0.0',conversationId:id(5),contextGeneration:1,eventSequence:1,entries:'not-array',nextCursor:null,previousCursor:null}}};
  });
  await f.originalUC.refresh();await f.shell.history.refresh().catch(()=>{});await settle();assert.equal(f.shell.history.readDraft().text,'');assert.equal(input(f).value,'');assert.equal(f.shell.history.readInputBinding(),null);
  f.setRequestHook(null);await restored(f);assert.equal(f.shell.history.readDraft().text,mode==='transport'?text:'');assert.equal(input(f).value,mode==='transport'?text:'');
 }finally{await f.close();}
});
test('ordinary workspace apply transport failure remains protected until fresh finite proof succeeds',async()=>{
 const f=await seed();try{await unavailable(f);f.setApplyError(Error('Synthetic workspace transport unavailable'));assert.equal(await f.originalUC.refresh(),false);await settle();assert.equal(f.originalUC.read(),null);assert.equal(input(f).value,'');assert.equal(f.shell.history.readInputBinding(),null);f.setApplyError(null);await restored(f);assert.equal(input(f).value,text);}finally{await f.close();}
});
for(const fence of ['revocation','account','Lock'])test(`late same-owner finite reply after hard ${fence} cannot restore old intent`,async()=>{
 const f=await seed();try{
  await unavailable(f);let release,entered;const started=new Promise(r=>entered=r);let once=true;
  f.setUCResponseHook(()=>{if(!once)return undefined;once=false;entered();return new Promise(r=>release=()=>r(structuredClone(f.envelope)));});
  const pending=f.originalUC.refresh();await started;
  if(fence==='revocation'){const value=structuredClone(f.envelope);value.event={schemaVersion:'1.0.0',eventId:id(72),eventSequence:1,context:structuredClone(value.context),occurredAt:'2026-10-17T00:00:01Z',type:'authorizationRevoked'};f.watchCaptures.at(-1).onContext(value);}
  if(fence==='account'){f.win.lifestreamAuth.session=null;f.event('lifestream-auth');}
  if(fence==='Lock'){f.doc.documentElement.dataset.audienceProtected='true';f.event('lifestream-audience',{privateAllowed:false,sourcePrivateAllowed:false,cause:'manualLock'});}
  await settle();release();await pending;await settle();assert.equal(f.shell.history.readDraft().text,'');assert.equal(input(f).value,'');
 }finally{await f.close();}
});
test('overlapping finite rechecks reject earlier continuation and restore intent only from latest proof',async()=>{
 const f=await seed();try{
  await unavailable(f);const releases=[],entered=[];f.setUCResponseHook(()=>new Promise(r=>{releases.push(()=>r(structuredClone(f.envelope)));entered.splice(0).forEach(fn=>fn());}));
  const wait=n=>releases.length>=n?Promise.resolve():new Promise(r=>entered.push(r));
  const first=f.originalUC.refresh();await wait(1);const second=f.originalUC.refresh();await wait(2);
  releases[0]();assert.equal(await first,false);assert.equal(f.originalUC.read(),null);assert.equal(input(f).value,'');releases[1]();assert.equal(await second,true);f.setUCResponseHook(null);await f.shell.history.refresh();await settle();assert.equal(input(f).value,text);
 }finally{await f.close();}
});
test('fresh UC alone cannot release held draft before original endpoint metadata proof',async()=>{
 const f=await seed();try{
  await unavailable(f);f.invalidateMetadata();f.setApplyProjection(false);assert.equal(await f.originalUC.refresh(),true);await f.shell.history.refresh();await settle();assert.equal(f.originalUC.snapshot().phase,'ready');assert.equal(f.shell.history.readDraft().text,'');assert.equal(f.shell.history.readInputBinding(),null);assert.equal(input(f).value,'');
  await assert.rejects(f.shell.history.loadList('recent',false,Symbol('original finite suspended-history refresh')),/context changed/);await assert.rejects(f.shell.history.select(id(9)),/context changed/);assert.throws(()=>f.shell.history.writeDraft('Forged pending replacement'),/context changed/);
  f.publishMetadata();await settle();assert.equal(f.shell.history.readDraft().text,text);assert.equal(input(f).value,text);
 }finally{await f.close();}
});
test('malformed source-owned workspace proof hard-retires while ordinary workspace transport remains distinct',async()=>{
 const f=await seed();try{await unavailable(f);assert.equal(typeof f.ownerProofError,'function');f.setApplyError(f.ownerProofError('Synthetic malformed workspace DTO'));assert.equal(await f.originalUC.refresh(),false);f.setApplyError(null);await restored(f);assert.equal(input(f).value,'');assert.equal(f.shell.history.readDraft().text,'');}finally{await f.close();}
});
for(const port of ['ucRead','ucState','metadata','historyDraft','historyBinding'])test(`changed original ${port} method cannot release held input`,async()=>{
 const f=await seed();try{await unavailable(f);let target,key;
  if(port==='ucRead'){target=f.originalUC;key='read';}
  if(port==='ucState'){target=f.originalUC;key='readScopeState';}
  if(port==='metadata'){target=f.win.lifestreamShellScope;key='readBindingMetadata';}
  if(port==='historyDraft'){target=f.shell.history;key='readDraft';}
  if(port==='historyBinding'){target=f.shell.history;key='readBindingState';}
  const original=target[key];target[key]=(...args)=>original(...args);await f.originalUC.refresh();await f.shell.history.refresh();await settle();target[key]=original;await f.originalUC.refresh();await f.shell.history.refresh();await settle();assert.equal(input(f).value,'');assert.equal(f.shell.history.readDraft().text,'');
 }finally{await f.close();}
});
for(const stage of ['session','catalog','page'])test(`late ${stage} recovery reply across a second transient epoch cannot retire or restore the latest intent`,async()=>{
 const f=await seed();let release;try{
  await unavailable(f);let entered,held=false;const started=new Promise(r=>entered=r);
  f.setRequestHook(async(path,options)=>{
   const operation=path==='/api/runtime/v1/conversations'?JSON.parse(options.body).request.operation:null;
   const selected=stage==='session'?path==='/api/runtime/v1/session-context':stage==='catalog'?operation==='list':operation==='page';
   if(!selected||held)return null;held=true;entered();return new Promise(r=>release=()=>r({handled:true,value:null}));
  });
  assert.equal(await within(f.originalUC.refresh(),'first UC recovery'),true);await within(started,'old History '+stage+' entered');assert.equal(f.shell.history.readDraft().text,'');
  await within(unavailable(f),'second unavailable');await within(restored(f),'second recovery');assert.equal(input(f).value,text);const generation=f.shell.history.readBindingState().generation;
  release();await settle();assert.equal(input(f).value,text);assert.equal(f.shell.history.readDraft().text,text);assert.equal(f.shell.history.readBindingState().generation,generation);assert.deepEqual(f.shell.history.snapshot().entries,[row]);
 }finally{release?.();await f.close();}
});
test('original App emitScope ready/publication ordering retains only same fresh workspace draft',async()=>{
 const f=await seed();try{assert.equal(f.appReadyJoined,true);const start=f.order.length;await unavailable(f);await restored(f);assert.equal(f.order.slice(start).includes('app.publishAssistant'),false);assert.equal(input(f).value,text);assert.equal(f.shell.history.readDraft().text,text);}finally{await f.close();}
});
test('explicit source transport authority rejection is a hard fence, never ordinary network cover',async()=>{
 const f=await seed();try{const watch=f.watchCaptures.at(-1);assert.equal(typeof watch.onAuthorityInvalid,'function');watch.onAuthorityInvalid();await settle();assert.equal(f.originalUC.read(),null);await restored(f);assert.equal(f.shell.history.readDraft().text,'');assert.equal(input(f).value,'');}finally{await f.close();}
});
test('original UC ready event schedules held History recheck without a manual History refresh',async()=>{
 const f=await seed();try{await unavailable(f);assert.equal(input(f).disabled,true);assert.equal(await f.originalUC.refresh(),true);await settle();assert.equal(f.shell.history.readDraft().text,text);assert.equal(input(f).value,text);assert.equal(input(f).disabled,false);}finally{await f.close();}
});

const malformedResponse=()=>new Response('{unparseable',{status:200,headers:{'content-type':'application/json'}});
const interruptedResponse=()=>new Response(new ReadableStream({start(controller){controller.error(new TypeError('Owned synthetic response body interruption'));}}),{status:200});
for(const mode of ['malformed','bodyTransport'])test(`original Auth.request raw ${mode} reaches UC finite proof classification`,async()=>{
 const native=createNativeAuthJSONFixture({responseHook:path=>path==='/owned-json-proof'?(mode==='malformed'?malformedResponse():interruptedResponse()):undefined});const f=await seed();try{
  await native.finish();await unavailable(f);f.setUCResponseHook(()=>native.auth.request('/owned-json-proof'));assert.equal(await f.originalUC.refresh(),false);assert.equal(f.originalUC.read(),null);assert.equal(f.shell.history.readDraft().text,'');f.setUCResponseHook(null);await restored(f);assert.equal(input(f).value,mode==='malformed'?'':text);
 }finally{native.dispose();await f.close();}
});
for(const stage of ['workspace','session','catalog','page'])for(const mode of ['malformed','bodyTransport'])test(`original ContextBoundApi raw ${stage} ${mode} cannot masquerade as parsed DTO`,async()=>{
 const f=await seed();try{
  await unavailable(f);const bound=await f.createBoundApi(async()=>mode==='malformed'?malformedResponse():interruptedResponse());
  if(stage==='workspace'){f.setApplyError(null);f.setUCResponseHook(null);/* Obtain the original parser rejection while the same owned binding is ready, then feed that exact error into apply. */assert.equal(await f.originalUC.refresh(),true);await settle();const error=await bound('/api/runtime/v1/daily-startup').then(()=>null,error=>error);assert(error);await unavailable(f);f.setApplyError(error);await f.originalUC.refresh();}
  else{f.setRequestHook(async(path,options)=>{const operation=path==='/api/runtime/v1/conversations'?JSON.parse(options.body).request.operation:null;const selected=stage==='session'?path==='/api/runtime/v1/session-context':stage==='catalog'?operation==='list':operation==='page';if(!selected)return null;return {handled:true,value:await bound(path,options)};});await f.originalUC.refresh();await f.shell.history.refresh().catch(()=>{});await settle();}
  assert.equal(f.shell.history.readDraft().text,'');assert.equal(input(f).value,'');f.setRequestHook(null);f.setApplyError(null);await restored(f);assert.equal(input(f).value,mode==='malformed'?'':text);
 }finally{await f.close();}
});

for(const status of [408,429,500])test(`unverified finite UC ${status} retains protected intent without restoring current authority`,async()=>{const f=await seed();try{await unavailable(f);f.setUCError(Object.assign(Error('Owned nonauthoritative temporary failure'),{status}));assert.equal(await f.originalUC.refresh(),false);assert.equal(f.originalUC.read(),null);assert.equal(input(f).value,'');assert.equal(f.shell.history.readInputBinding(),null);f.setUCError(null);await restored(f);assert.equal(input(f).value,text);}finally{await f.close();}});
