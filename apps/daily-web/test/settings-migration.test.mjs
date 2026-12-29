import test from 'node:test';
import assert from 'node:assert/strict';
import {settingsControlFamilies,settingsRoutes} from '../owners/settings-routes.js';
import {settingsMigrations,settingsOwnerFor,savedSettingsLink} from '../owners/settings-migration.js';
import {settingTransport} from '../owners/settings-operation.js';
import {randomUUID} from 'node:crypto';

test('all destination hashes and family links map to one scoped owner, including the two split rows',()=>{
 assert.equal(settingsControlFamilies.length,31);assert.equal(settingsRoutes.length,22);
 assert.equal(settingsMigrations.length,34);
 const names=new Set();
 for(const row of settingsControlFamilies)for(const destination of row.relatedDestinations){
   const owner=settingsOwnerFor(destination,row.id);
   assert.ok(owner);assert.ok(!names.has(owner.name));names.add(owner.name);
   assert.equal(savedSettingsLink('/daily/?settings='+destination+'&family='+row.id).name,owner.name);
 }
 for(const r of settingsRoutes){
  const link=savedSettingsLink((r.external?'':'/control/')+r.href);
  assert.equal(link.destination,r.id);
  assert.equal(savedSettingsLink(link.href).name,link.name);
 }
 for(const value of ['#game','#profile?family=family-14','/control/security.html#bad',
   '/daily/?settings=voice&settings=profile','/daily/?settings=voice&requestId=x','/daily/?settings=voice#profile'])
  assert.equal(savedSettingsLink(value),null);
 assert.equal(savedSettingsLink('/control/security.html?requestId=exact-id&grant=1#proposals').href,
  '/daily/?settings=proposals&family=family-30&requestId=exact-id');
});

test('an unresolved operation stays fenced across settings navigation and malformed or unrelated receipts',async()=>{
 const storage=new Map(),calls=[];
 let receipt,version=1;
 const make=()=>settingTransport({scope:{userContext:{context:{generation:version,effectiveUserId:'member'}},
   sessionId:'sign-in',principalId:'member',assistantId:'assistant'},route:{name:'personalProfile'},current:()=>true,
  signal:new AbortController().signal,show(){},retire(){},onSaved(){},
  storage:()=>({getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)}),
  api:async(path,request)=>{calls.push([path,request.method]);if(request.method==='POST')throw Error('Connection lost.');return receipt;}});
 const op=randomUUID(),post=transport=>transport.request('/api/admin/v1/people/me',{method:'POST',body:JSON.stringify({operationId:op,content:'never persist'})});
 await assert.rejects(post(make()),/unconfirmed/);
 assert.ok(!JSON.stringify([...storage]).includes('never persist'));
 const next=make();await assert.rejects(post(next),/pending/);
 for(const invalid of [null,{operationId:op,outcome:'applied'},{operationId:randomUUID(),schemaVersion:'1.0.0',outcome:'applied',revision:2,observedAt:new Date().toISOString()}]){
  receipt=invalid;await next.check();assert.equal(next.pending.operationId,op);
 }
 version++;assert.equal(make().pending,undefined);version--;
 receipt={operationId:op,schemaVersion:'1.0.0',outcome:'refused',revision:2,observedAt:new Date().toISOString()};
 await next.check();assert.equal(next.pending,null);assert.equal(storage.size,0);
 assert.equal(calls.filter(([,method])=>method==='POST').length,1);
});
