import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {isPersonalDailyPersistentSession} from '../owners/personal-session-policy.js';
import {scene,settle} from './fixtures/bootstrap-context-draft-owner-join.mjs';
const activate=session=>Object.assign(session,{owner:true,adminExpiresAt:null,sessionPolicy:{schemaVersion:'personal-daily-session-policy/1',scope:'installationOwner',expiration:'untilRevoked',windowFocusRequired:false}});
for(const variant of ['persistent-unfocused','default-unfocused','persistent-hidden','persistent-protected','persistent-replaced-owner'])test(`actual joined Daily text transaction: ${variant}`,async()=>{
 const f=await scene({retentionEnabled:true,bootstrapCurrencyBeforeRoom:true});let currency;
 try{
  currency=await f.joinCurrencyOwners();if(variant!=='default-unfocused')activate(f.win.lifestreamAuth.session);f.doc.hasFocus=()=>false;
  const input=f.doc.getElementById('room-message');input.value='Synthetic explicitly submitted text';input.oninput();
  if(variant==='persistent-hidden')f.doc.hidden=true;
  if(variant==='persistent-protected')f.doc.documentElement.dataset.audienceProtected='true';
  if(variant==='persistent-replaced-owner'){f.win.lifestreamAuth.session={...f.win.lifestreamAuth.session};f.event('lifestream-auth');await settle();}
  const before=f.calls.filter(c=>c.path==='/api/runtime/v1/messages').length;
  f.setRequestHook(async path=>{if(path==='/api/runtime/v1/messages')throw Error('Synthetic stop after original text transport admission');});
  f.doc.getElementById('room-message-form').onsubmit({preventDefault(){}});await settle();
  const sent=f.calls.filter(c=>c.path==='/api/runtime/v1/messages').slice(before);
  assert.equal(sent.length,variant==='persistent-unfocused'?1:0,'Only a current visible unprotected tagged owner may explicitly admit unfocused text');
  if(sent.length){assert.equal(sent[0].options.method,'POST');assert.equal(JSON.parse(sent[0].options.body).userInput,'Synthetic explicitly submitted text');}
 }finally{currency?.close();await f.close();}
});
test('the actual shared text/media focus predicate admits only tagged Daily while all media actions remain explicit and hidden guarded',()=>{
 const source=readFileSync(new URL('../owners/conversation-room.js',import.meta.url),'utf8');
 const line=source.split('\n').find(line=>line.trim().startsWith('const focusCurrent='));assert.ok(line);
 const evaluate=new Function('document','dailyView','auth','isPersonalDailyPersistentSession',line+'return focusCurrent();');
 const s=activate({principalId:'00000000-0000-4000-8000-000000000001',sessionId:'00000000-0000-4000-8000-000000000002'}),doc={hasFocus:()=>false};
 assert.equal(evaluate(doc,true,()=>({session:s}),isPersonalDailyPersistentSession),true);assert.equal(evaluate(doc,false,()=>({session:s}),isPersonalDailyPersistentSession),false);
 delete s.sessionPolicy;assert.equal(evaluate(doc,true,()=>({session:s}),isPersonalDailyPersistentSession),false);
 assert.match(source,/if\(document.hidden\|\|!focusCurrent\(\)\|\|capture.active\|\|busy\|\|dailyPreparation\|\|dailySavingSetting\)return/);
 assert.match(source,/\$\('mic-start'\)\.onclick/);assert.doesNotMatch(source,/addEventListener\('focus',\s*startDailyMicrophone/);
});
