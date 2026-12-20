import test from'node:test';import assert from'node:assert/strict';import{scene,settle}from'./fixtures/bootstrap-context-draft-owner-join.mjs';
const text='Owned exact-bootstrap retained draft';
for(const early of [false,true])test(`original full currency IIFE listener order before Room=${early}`,async()=>{
 const f=await scene({retentionEnabled:true,bootstrapCurrencyBeforeRoom:early});let currency;
 try{
  currency=await f.joinCurrencyOwners();const input=f.doc.getElementById('room-message');assert.equal(f.doc.documentElement.dataset.audienceProtected,'false');
  if(early)assert.deepEqual(f.bootstrapOrder,['original-session-context-IIFE-installed','original-audience-IIFE-installed','Room-install-start']);else assert.equal(f.bootstrapOrder[0],'Room-install-start');
  assert.equal(input.disabled,false,'Original current Room input ownership is required');input.value=text;input.oninput();const before={generation:f.shell.history.snapshot().generation,draft:f.shell.history.readDraft(),binding:f.shell.history.readInputBinding()};assert.equal(before.draft.text,text);assert.ok(before.binding);const start=currency.events.length,old=f.originalUC.read();
  currency.hold();f.watchCaptures.at(-1).onUnavailable();await settle();assert.equal(f.originalUC.read(),null);assert.equal(input.value,'');assert.equal(f.shell.history.readInputBinding(),null);assert.equal(f.shell.history.snapshot().generation,before.generation);for(const id of ['room-message','room-send','room-mic-start'])assert.equal(f.doc.getElementById(id).disabled,true,'Protected owner cannot admit input/send/media');
  assert.equal(await f.originalUC.refresh(),true);await settle();assert.notEqual(f.originalUC.read(),old);assert.equal(f.doc.documentElement.dataset.audienceProtected,'true');assert.equal(f.shell.history.readInputBinding(),null);assert.equal(f.shell.history.readDraft().text,'');
  currency.release();await settle();assert.equal(f.doc.documentElement.dataset.audienceProtected,'false');assert.equal(f.shell.history.readDraft().text,text,'Same-owner fresh proof must retain draft despite classic-before-Room nested display cover');assert.equal(input.value,text);assert.equal(f.shell.history.snapshot().generation,before.generation);assert.ok(f.shell.history.readInputBinding());
  assert.ok(currency.events.slice(start).some(e=>e.kind==='lifestream-audience'&&e.cause==='temporaryUnavailable'));
 }finally{currency?.close();await f.close();}
});

for(const mode of ['snapshot','method','anchor','authentication','session','profile','generation','hardProof','noRecord'])test(`early classic listener order rejects ${mode} without granting retained intent`,async()=>{
 const f=await scene({retentionEnabled:true}),currency=await f.joinCurrencyOwners(),input=f.doc.getElementById('room-message');let restore=()=>{};
 try{
  assert.equal(input.disabled,false);input.value=text;
  if(mode==='noRecord'){f.doc.hasFocus=()=>false;input.oninput();f.doc.hasFocus=()=>true;}else input.oninput();
  assert.equal(f.shell.history.readDraft().text,text);const before=f.shell.history.snapshot().generation;
  if(mode==='snapshot'||mode==='method'){const key=mode==='snapshot'?'snapshot':'readDraft',original=f.shell.history[key];f.shell.history[key]=(...args)=>original(...args);restore=()=>{f.shell.history[key]=original;};}
  if(mode==='anchor'){f.historyAnchor.isConnected=false;restore=()=>{f.historyAnchor.isConnected=true;};}
  if(mode==='authentication'){const original=f.win.lifestreamAuth;f.win.lifestreamAuth={...original};restore=()=>{f.win.lifestreamAuth=original;};}
  if(mode==='session'){const original=f.win.lifestreamAuth.session;f.win.lifestreamAuth.session={...original};restore=()=>{f.win.lifestreamAuth.session=original;};}
  if(mode==='profile')f.changeProfile();
  if(mode==='generation')f.shell.history.invalidate();
  currency.hold();if(mode==='hardProof')f.watchCaptures.at(-1).onAuthorityInvalid();else f.watchCaptures.at(-1).onUnavailable();await settle();
  assert.equal(f.originalUC.read(),null);assert.equal(input.value,'');assert.equal(f.shell.history.readInputBinding(),null);assert.equal(input.disabled,true);
  restore();restore=()=>{};await f.originalUC.refresh();await settle();currency.release();await settle();
  assert.equal(f.shell.history.readDraft().text,'');assert.equal(input.value,'');assert.ok(f.shell.history.snapshot().generation>before);
 }finally{restore();currency.close();await f.close();}
});
test('public temporary event cannot mint constructor-owned transient continuity',async()=>{
 const f=await scene({retentionEnabled:true}),currency=await f.joinCurrencyOwners();try{
  assert.equal(f.readContinuity(),null);f.event('lifestream-audience',{cause:'temporaryUnavailable',privateAllowed:false,personalIntentPreserved:true});await settle();
  assert.equal(f.readContinuity(),null);assert.equal(f.originalUC.readScopeState().phase,'ready');
 }finally{currency.close();await f.close();}
});
