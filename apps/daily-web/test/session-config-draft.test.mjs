import assert from 'node:assert/strict';
import test from 'node:test';
import {scene,id,settle} from './fixtures/daily-owners.mjs';
const text='Synthetic draft survives this same-owner Settings Save';
const row={conversationId:id(5),effectiveUserId:id(1),actorId:id(1),createdAt:'2026-10-14T00:00:00Z',entryId:id(20),turnId:id(21),order:1,speaker:'human',modality:'text',state:'completed',content:{state:'retained',text:'Synthetic previously saved text'},revision:1};
const input=f=>f.doc.getElementById('room-message');
async function typed(f){input(f).value=text;input(f).oninput();assert.equal(input(f).value,text);assert.equal(f.shell.history.readDraft().text,text,'Independent exact pre-change original draft assertion');}
function cover(f){f.doc.documentElement.dataset.audienceProtected='true';f.event('lifestream-audience',{privateAllowed:false,sourcePrivateAllowed:false,cause:'temporaryUnavailable'});f.event('lifestream-audience',{privateAllowed:false,sourcePrivateAllowed:true,cause:'temporaryRestored'});}
async function restored(f){f.doc.documentElement.dataset.audienceProtected='false';f.event('lifestream-audience',{privateAllowed:true,sourcePrivateAllowed:true,cause:'temporaryRestored'});await settle();}
function committedMode(f,endpointId=id(7)){
 const selected={schemaVersion:'1.0.0',conversationId:id(5),assistantId:id(4),effectiveUserId:id(1),title:'Synthetic',revision:1,archived:false,pinned:false};
 const value={revision:2,contextGeneration:2,conversationId:id(5),conversation:selected,ended:false,runtimeSelfContext:{audienceScope:'authenticatedSession'},endpoint:{endpointId,configurationRevision:2,inputModalities:['text','audio'],outputModalities:['text','audio'],endpointClass:'desktopCompanion',privacyClass:'personal',ownership:'personal',health:'healthy'},shellPreferenceScope:{producerPin:f.pins['shell-preferences'],authenticatedSessionId:id(2),scope:{actorId:id(1),effectiveUserId:id(1),endpointRef:endpointId}}};
 f.setRequestHook(async path=>path==='/api/runtime/v1/session-context'?{handled:true,value}:null);
 return ()=>{const projection=f.win.lifestreamShellScope;assert.equal(projection.accept(value,projection.begin()),true);};
}
test('ordinary same-owner Session notification under source-positive cover preserves original draft and History generation',async()=>{
 const f=await scene({retentionEnabled:true,entries:[row]});try{
  await typed(f);const before=f.shell.history.readBindingState(),publish=committedMode(f);cover(f);assert.equal(f.shell.history.snapshot().entries.length,0,'Actual original covered snapshot remains masked');
  f.event('lifestream-session-context');await settle();publish();await restored(f);assert.equal(f.metadata().endpointRevision,2);
  assert.equal(input(f).value,text);assert.equal(f.shell.history.readDraft().text,text);assert.equal(f.shell.history.readBindingState().generation,before.generation);assert.equal(f.shell.history.readSelection().conversationId,before.conversationId);assert.equal(f.shell.history.snapshot().entries[0].content.text,row.content.text);assert.equal(f.calls.some(c=>c.path==='/api/runtime/v1/messages'||c.path.includes('personal-session')),false);
 }finally{await f.close();}
});
test('actual Lock/source denial permanently retires the old unsent restoration',async()=>{
 const f=await scene({retentionEnabled:true,entries:[row]});try{await typed(f);cover(f);f.event('lifestream-audience',{privateAllowed:false,sourcePrivateAllowed:false,cause:'manualLock'});await restored(f);assert.equal(input(f).value,'');assert.equal(f.shell.history.readDraft().text,'');}finally{await f.close();}
});
test('real UC retirement never restores the old draft on a later allowed event',async()=>{
 const f=await scene();try{await typed(f);cover(f);f.protectContext();f.event('lifestream-user-context',{phase:'protected'});f.room.protectScope();await restored(f);assert.equal(input(f).value,'');assert.equal(f.shell.history.readDraft().text,'');}finally{await f.close();}
});
test('different actual endpoint, selection or profile prevents old draft restoration',async()=>{
 for(const changed of ['endpoint','selection','profile']){const f=await scene();try{await typed(f);const publish=committedMode(f,changed==='endpoint'?id(11):id(7));cover(f);if(changed==='selection'){await restored(f);const selecting=f.select(9);await settle();const keep=f.doc.querySelector('[data-settings-draft-action=preserve]');assert.ok(keep,'Original unsent draft guard must be honored');keep.dispatchEvent(new Event('click'));await selecting;assert.equal(input(f).value,'');continue;}if(changed==='profile')f.ctx.profileRevision++;publish();await restored(f);assert.equal(input(f).value,'',changed);}finally{await f.close();}}
});
test('a second pending metadata read does not consume the unsent restoration before actual current scope',async()=>{
 const f=await scene();try{await typed(f);const publish=committedMode(f);cover(f);f.event('lifestream-session-context');await settle();publish();const pending=f.win.lifestreamShellScope.begin();await restored(f);assert.equal(input(f).value,'','No draft read/publish while original metadata is pending');
  // The actual creator's later accept/announcement, with the same own tuple.
  assert.equal(f.win.lifestreamShellScope.isCurrent(pending),true);publish();f.event('lifestream-shell-scope');await settle();assert.equal(input(f).value,text);assert.equal(f.shell.history.readDraft().text,text);
 }finally{await f.close();}
});
