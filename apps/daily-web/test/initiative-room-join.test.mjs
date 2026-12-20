import test from 'node:test';
import assert from 'node:assert/strict';
import {scene,settle,id} from './fixtures/daily-owners.mjs';
async function prepared(t){
 const f=await scene();f.ctx.relationship={relationshipId:id(10),revision:1,userId:id(1),status:'active'};f.win.dispatchEvent(new Event('lifestream-assistant'));await settle();
 const a=f.room.readActivityScope(),m=f.metadata();
 const owner={...a,binding:{controller:f.win.lifestreamUserContext,session:f.win.lifestreamAuth.session,envelope:f.envelope},projection:f.win.lifestreamShellScope,profileId:f.ctx.profileId,profileRevision:f.ctx.profileRevision,endpointRevision:m.endpointRevision,relationship:{id:id(10),revision:1}};
 const operations=[];f.setRequestHook(async(path,options)=>{if(path.endsWith('/initiative/v1')){operations.push(JSON.parse(options.body));return {handled:true,value:{schemaVersion:'1.0.0'}};}});return {...f,owner,operations};
}
test('actual Daily Room withdraws both original readiness modalities even with no remembered opening mode',async t=>{
 const f=await prepared(t);assert.equal(await f.room.suspendInitiativeForScope(f.owner),true);assert.deepEqual(f.operations,[{schemaVersion:'1.0.0',operation:'outputReadiness',sessionId:id(2),modality:'text',ready:false},{schemaVersion:'1.0.0',operation:'outputReadiness',sessionId:id(2),modality:'speech',ready:false}]);
 assert.equal(f.calls.some(c=>c.path.includes('/messages')||c.path.includes('/audio')||c.path.includes('/stt')||c.path.includes('/tts')),false);assert.equal(f.room.readActivityScope().conversationId,f.owner.conversationId);
});
test('actual Room refuses foreign scope, protected context and changed profile before any readiness dispatch',async t=>{
 for(const kind of ['session','endpoint','profile','envelope','protected'])await t.test(kind,async t=>{const f=await prepared(t);const o={...f.owner};if(kind==='session')o.sessionId=id(90);if(kind==='endpoint')o.endpointId=id(90);if(kind==='profile')o.profileRevision++;if(kind==='envelope')o.binding={...o.binding,envelope:{...f.envelope}};if(kind==='protected')f.protectContext();assert.equal(await f.room.suspendInitiativeForScope(o),false);assert.equal(f.operations.length,0);});
});
test('profile change during original text withdrawal withholds subsequent speech dispatch',async t=>{
 const f=await prepared(t);let release,entered;const gate=new Promise(resolve=>release=resolve),started=new Promise(resolve=>entered=resolve);
 f.setRequestHook(async(path,options)=>{if(path.endsWith('/initiative/v1')){f.operations.push(JSON.parse(options.body));entered();await gate;return {handled:true,value:{}};}});
 const pending=f.room.suspendInitiativeForScope(f.owner);await started;f.ctx.profileRevision++;release();assert.equal(await pending,false);assert.equal(f.operations.length,1);assert.equal(f.operations[0].ready,false);
});


test('consumer cancellation during held original withdrawal aborts its signal and prevents the next modality',async t=>{
 const f=await prepared(t);let release,entered;const gate=new Promise(resolve=>release=resolve),started=new Promise(resolve=>entered=resolve);let receivedSignal;
 f.setRequestHook(async(path,options)=>{if(path.endsWith('/initiative/v1')){receivedSignal=options.signal;f.operations.push(JSON.parse(options.body));entered();await gate;return {handled:true,value:{}};}});
 const abort=new AbortController(),pending=f.room.suspendInitiativeForScope(f.owner,abort.signal);await started;abort.abort();assert.equal(receivedSignal.aborted,true);release();assert.equal(await pending,false);assert.equal(f.operations.length,1);
});
