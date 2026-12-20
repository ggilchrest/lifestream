import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {bootFirstUse} from './fixtures/first-use.mjs';
import {settle} from './fixtures/daily-owners.mjs';

const writes=f=>f.calls.filter(call=>call.write);
test('first-use self guide joins actual Session metadata without private projection or mutations',async()=>{
 const f=await bootFirstUse();
 assert.equal(f.stage,'unconfigured');assert.equal(f.prompt.hidden,false);assert.equal(f.metadata,null);assert.equal(f.admissionReads,0);
 assert.match(f.prompt.querySelector('p').textContent,/Account connected/);assert.equal(f.node('session-audience').value,'');
 assert.equal(f.win.lifestreamDailySessionSetup.read(),'unconfigured');assert.ok(Object.isFrozen(f.win.lifestreamDailySessionSetup));
 assert.equal(writes(f).length,0);assert.ok(f.calls.every(call=>call.path==='/api/runtime/v1/session-context'));
 assert.doesNotMatch(f.prompt.textContent,/Synthetic|Assistant name|conversationId/);
 f.guideNode('[data-first-use-account]').onclick();assert.equal(f.accountOpens,1);assert.equal(f.accountDialog.open,true);assert.equal(writes(f).length,0);
 f.guide.dispose();
});
test('Back and Resume are scoped navigation only; Session Cancel retains unknown choice without POST',async()=>{
 const f=await bootFirstUse();f.guideNode('[data-first-use-back]').onclick();assert.equal(f.stage,'paused');assert.equal(f.promptButton.hidden,true);
 f.guideNode('[data-first-use-resume]').onclick();assert.equal(f.stage,'unconfigured');assert.equal(f.promptButton.hidden,false);
 f.promptButton.onclick();await settle();assert.equal(f.settingsOpens,1);assert.equal(f.settingsDialog.open,true);assert.equal(f.doc.activeElement,f.node('session-audience'));
 await f.closeSettings();assert.equal(f.node('session-audience').value,'');assert.equal(f.stage,'unconfigured');assert.equal(writes(f).length,0);f.guide.dispose();
});
test('interrupted first-use and new document never infer a saved or approved choice',async()=>{
 const first=await bootFirstUse();first.promptButton.onclick();await settle();first.node('session-audience').value='authenticatedSession';await first.closeSettings();first.guide.dispose();
 const next=await bootFirstUse();assert.equal(next.stage,'unconfigured');assert.equal(next.node('session-audience').value,'');assert.equal(writes(next).length,0);assert.equal(next.metadata,null);next.guide.dispose();
});
test('explicit original Save is only configuration; genuine admission alone hides guide and enables checklist handoff',async()=>{
 const f=await bootFirstUse();f.node('session-audience').value='authenticatedSession';await f.save();
 assert.equal(writes(f).length,1);assert.equal(f.stage,'configured');assert.equal(f.prompt.hidden,false);assert.equal(f.metadata,null);assert.equal(f.doc.documentElement.dataset.audienceProtected,'true');assert.match(f.prompt.querySelector('p').textContent,/Choose Unlock/);
 await f.admit();assert.equal(f.stage,'ready');assert.equal(f.prompt.hidden,true);assert.ok(f.metadata);assert.equal(writes(f).length,1);
 const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');assert.match(app,/if\(settingsDialog\.open&&readDailySetupScope\(\)\)return setupChecklist\.refresh\(\)/,'Original checklist still requires genuine setup scope');
 f.guide.dispose();
});
test('returning approved current context requires zero repeated setup or automatic navigation',async()=>{
 const f=await bootFirstUse({endpointPresent:true,initiallyProtected:false});assert.equal(f.stage,'ready');assert.equal(f.prompt.hidden,true);assert.equal(f.settingsOpens,0);assert.equal(f.accountOpens,0);assert.equal(writes(f).length,0);assert.equal(f.node('session-audience').value,'authenticatedSession');f.guide.dispose();
});
test('saved Withhold and Lock remain protected without replay, even when resumed',async()=>{
 const withheld=await bootFirstUse({endpointPresent:true,audienceScope:'unknown'});assert.equal(withheld.stage,'withheld');withheld.guideNode('[data-first-use-back]').onclick();withheld.guideNode('[data-first-use-resume]').onclick();assert.equal(withheld.stage,'withheld');assert.equal(withheld.doc.documentElement.dataset.audienceProtected,'true');assert.equal(writes(withheld).length,0);withheld.guide.dispose();
 const f=await bootFirstUse({endpointPresent:true,initiallyProtected:false});await f.withhold();assert.equal(f.stage,'configured');assert.equal(f.prompt.hidden,false);assert.equal(f.metadata,null);assert.equal(writes(f).length,0);f.guide.dispose();
});
test('account switch and retired UC cannot retain prior guide stage or route Session asynchronously',async()=>{
 const f=await bootFirstUse({endpointPresent:true});f.guideNode('[data-first-use-back]').onclick();await f.changeAccount();assert.equal(f.prompt.hidden,true);assert.equal(f.win.lifestreamDailySessionSetup.read(),null);assert.equal(writes(f).length,0);f.guide.dispose();
 const pending=await bootFirstUse();let release;pending.delaySettings(new Promise(r=>release=r));pending.promptButton.onclick();await settle();await pending.retireOwner();release();await settle();assert.notEqual(pending.doc.activeElement,pending.node('session-audience'));assert.equal(pending.prompt.hidden,true);assert.equal(writes(pending).length,0);pending.guide.dispose();
});
test('forged events, original reader replacement, hidden documents and disposal cannot expose or activate guide',async()=>{
 const f=await bootFirstUse();await f.retireOwner();f.win.dispatchEvent(new CustomEvent('lifestream-user-context',{detail:{phase:'ready'}}));assert.equal(f.prompt.hidden,true);assert.equal(f.win.lifestreamDailySessionSetup.read(),null);f.guideNode('[data-first-use-account]').onclick();assert.equal(f.accountOpens,0);
 await f.restoreSelf();f.win.lifestreamUserContext.read=()=>{throw Error('Replacement must not run');};f.guide.render();assert.equal(f.prompt.hidden,true);f.guide.dispose();assert.equal(writes(f).length,0);
 const hidden=await bootFirstUse();hidden.doc.hidden=true;hidden.doc.dispatchEvent(new Event('visibilitychange'));assert.equal(hidden.prompt.hidden,true);hidden.guideNode('[data-first-use-account]').onclick();assert.equal(hidden.accountOpens,0);hidden.guide.dispose();hidden.win.dispatchEvent(new Event('lifestream-auth'));assert.equal(hidden.prompt.hidden,true);
});

test('pause belongs to exact self context and source stage never reanchors a replacement controller',async()=>{
 const f=await bootFirstUse();f.guideNode('[data-first-use-back]').onclick();assert.equal(f.stage,'paused');await f.changeContext();assert.notEqual(f.stage,'paused');assert.equal(writes(f).length,0);
 const original=f.win.lifestreamUserContext;f.win.lifestreamUserContext={...original};await f.check();assert.equal(f.win.lifestreamDailySessionSetup.read(),null);f.guide.render();assert.equal(f.prompt.hidden,true);f.guide.dispose();
});

test('new setup capture checks pinned reader identities before invoking any replacement',()=>{
 const source=readFileSync(new URL('../owners/session-context.js',import.meta.url),'utf8');
 const start=source.indexOf('  const captureSetupMetadata=(value,stage)=>{'),end=source.indexOf('  const render = value => {',start);assert.ok(start>0&&end>start);
 // Exact new helper with declared source-owner locals. The original projection
 // has independent reads; this control makes no claim to alter those paths.
 let reads=0;const original={read:()=>{reads++;return {};},readScopeState:()=>({phase:'ready',busy:false})},win={lifestreamUserContext:original};
 const make=new Function('window','setupAuthentication',`let setupController=null,setupRead=null,setupReadScopeState=null;${source.slice(start,end)}return captureSetupMetadata;`),capture=make(win,{session:{}});
 assert.ok(capture({ended:false,endpoint:null}));assert.equal(reads,1);
 original.read=()=>{throw Error('Replacement must never run in new capture');};assert.equal(capture({ended:false,endpoint:null}),null);assert.equal(reads,1);
 win.lifestreamUserContext={...original};assert.equal(capture({ended:false,endpoint:null}),null);assert.equal(reads,1);
});

test('settled original metadata GET failure is unavailable, then explicit original Check can recover',async()=>{
 const f=await bootFirstUse();f.setReadFailure(true);await f.check();assert.equal(f.stage,'unavailable');assert.match(f.prompt.querySelector('p').textContent,/could not be checked/);assert.equal(f.promptButton.disabled,false);assert.equal(writes(f).length,0);
 const reads=f.calls.length;f.promptButton.onclick();await settle();assert.equal(f.settingsDialog.open,true);assert.equal(f.calls.length,reads,'Opening original Settings is navigation, no invented retry');
 f.setReadFailure(false);await f.check();assert.equal(f.stage,'unconfigured');assert.equal(writes(f).length,0);f.guide.dispose();
});

test('actual App installs one guide with original Account callback and genuine private owner predicate',()=>{
 const app=readFileSync(new URL('../app.js',import.meta.url),'utf8'),start=app.indexOf('firstUse=installDailyFirstUse('),end=app.indexOf('\n',start);assert.ok(start>0&&end>start);
 const anchor={},authentication={},controller={},sessionSetup={};let captures=0,opens=0,admitted=false,installed=null;
 const install=new Function('installDailyFirstUse','$','auth','contextOwner','window','captureDailySetupOwner',`let firstUse;${app.slice(start,end)}return firstUse;`);
 const result=install(options=>{installed=options;return options;},name=>name==='daily-session-setup-prompt'?anchor:{onclick:()=>opens++},authentication,controller,{lifestreamDailySessionSetup:sessionSetup},()=>{captures++;return admitted?{}:null;});
 assert.equal(result,installed);assert.equal(result.anchor,anchor);assert.equal(result.authentication,authentication);assert.equal(result.controller,controller);assert.equal(result.sessionSetup,sessionSetup);assert.equal(opens,0);assert.equal(captures,0);assert.equal(result.isAdmitted(),false);admitted=true;assert.equal(result.isAdmitted(),true);result.openAccount();assert.equal(opens,1);
 assert.equal(app.split('firstUse=installDailyFirstUse(').length,2);assert.match(app,/window\.addEventListener\('pagehide',\(\)=>\{[^{}]*closed=true;[^{}]*\bfirstUse\.dispose\(\);/);
});
