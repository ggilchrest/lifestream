import test from 'node:test';
import assert from 'node:assert/strict';
const {scene,settle,id}=await import(process.env.DAILY_OWNERS_FIXTURE??new URL('./fixtures/daily-owners.mjs',import.meta.url).href);

const reads=f=>f.calls.filter(c=>c.path.startsWith('/api/runtime/v1/conversation-retention?'));
const posts=f=>f.calls.filter(c=>c.path==='/api/runtime/v1/conversation-retention'&&c.options?.method==='POST');
const notice=f=>f.doc.querySelector('#settings-advanced .daily-saving-choice [role="status"]').textContent;
const projection=enabled=>({schemaVersion:'1.0.0',assistantId:id(4),mode:'localUserConsent',revision:2,enabled,retention:'untilDeletion',bodyScope:'textAndTranscripts'});

test('returning focus rechecks Saving after a workspace event while unfocused, without consent writes',async()=>{
 const f=await scene({retentionEnabled:true});
 try{
  assert.match(notice(f),/saved until you delete/);
  f.doc.hasFocus=()=>false;f.event('blur');
  const before=reads(f).length;
  f.event('lifestream-assistant');await settle();
  assert.match(notice(f),/protected/);
  assert.equal(reads(f).length,before,'an unfocused owner cannot read its saving policy');
  f.doc.hasFocus=()=>true;f.event('focus');await settle();
  assert.ok(reads(f).length>before,'focus recovery must schedule a fresh policy read');
  assert.match(notice(f),/saved until you delete/);
  assert.equal(posts(f).length,0,'status recovery never changes consent');
 }finally{await f.close();}
});

test('returning visibility rechecks Saving without requiring a second focus or Assistant event',async()=>{
 const f=await scene({retentionEnabled:true});
 try{
  f.doc.hidden=true;f.doc.dispatchEvent(new Event('visibilitychange'));
  const before=reads(f).length;
  f.event('lifestream-assistant');f.event('focus');await settle();
  assert.match(notice(f),/protected/);
  assert.equal(reads(f).length,before,'hidden pages cannot read saving metadata');
  f.doc.hidden=false;f.doc.dispatchEvent(new Event('visibilitychange'));await settle();
  assert.ok(reads(f).length>before,'visible current owner must recheck its policy');
  assert.match(notice(f),/saved until you delete/);
  assert.equal(posts(f).length,0);
 }finally{await f.close();}
});

test('a delayed old-authentication Saving response cannot publish under a replacement login',async()=>{
 const f=await scene({retentionEnabled:true});let oldRead;
 try{
  f.setRequestHook(path=>{if(path.startsWith('/api/runtime/v1/conversation-retention?'))throw Error('Synthetic temporary policy failure');});
  f.event('lifestream-assistant');await settle();
  assert.match(notice(f),/could not be checked/);
  let number=0;
  f.setRequestHook(path=>{
   if(!path.startsWith('/api/runtime/v1/conversation-retention?'))return null;
   if(++number>1)return {handled:true,value:projection(false)};
   return new Promise(resolve=>{oldRead=()=>resolve({handled:true,value:projection(true)});});
  });
  f.event('lifestream-assistant');await settle();assert.equal(typeof oldRead,'function');
  f.win.lifestreamAuth.session={...f.win.lifestreamAuth.session,sessionId:id(99)};
  f.envelope.context.authenticatedSessionId=id(99);
  f.event('lifestream-auth');await settle();oldRead();oldRead=null;await settle();
  assert.doesNotMatch(notice(f),/New messages are saved until you delete/,'old owner response cannot describe the new login');
  assert.match(notice(f),/protected|could not be checked|New message text is not saved/);
  assert.equal(posts(f).length,0);
 }finally{oldRead?.();await f.close();}
});
