import test from 'node:test';
import assert from 'node:assert/strict';
import {installDailySettingsNavigation} from '../owners/settings-search-navigation.js';
import {unifiedDesktopConsumerPins as pins} from '../owners/unified-desktop-contracts.js';
import {Element} from './fixtures/daily-owners.mjs';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function fixture(){
 const doc=new EventTarget();doc.hidden=false;doc.documentElement={dataset:{audienceProtected:'false'}};
 class Node extends Element{
  set textContent(value){this._text=String(value);this.children=[];}
  get textContent(){return (this._text??'')+' '+this.children.map(n=>n.textContent).join(' ');}
  showModal(){this.open=true;}
  close(){this.open=false;this.dispatchEvent(new Event('close'));}
  remove(){super.remove();this.isConnected=false;}
  append(...nodes){super.append(...nodes);for(const n of nodes)n.isConnected=true;}
 }
 doc.createElement=tag=>new Node(tag,doc);doc.body=doc.createElement('body');const dialog=doc.createElement('dialog'),anchor=doc.createElement('aside');doc.body.append(dialog);dialog.append(anchor);dialog.open=false;
 const f={doc,dialog,anchor,win:new EventTarget(),calls:[],opened:[],waiting:null};
 f.scope={principalId:'actor',sessionId:'session',assistantId:'assistant',relationshipId:'relationship',relationshipUserId:'actor',endpointRef:'endpoint',contextGeneration:2,scopeFence:1,userContext:{producerPin:pins['effective-subject'],contextRef:'context',context:{schemaVersion:'1.0.0',actorId:'actor',effectiveUserId:'actor',authenticatedSessionId:'session',installationId:'installation',authorityRevision:1,generation:1},actor:{principalId:'actor',username:'Synthetic self',systemAdministrator:false},effectiveUser:{principalId:'actor',username:'Synthetic self'},impersonating:false}};
 const api=async(path,options)=>{
  f.calls.push({path,options});assert.deepEqual(options,{method:'GET'});const s=f.scope;
  if(f.holdRead){await f.holdRead;}
  if(path==='/api/auth/v1/session')return {principalId:s.principalId,sessionId:s.sessionId};
  if(path==='/api/auth/v1/user-context')return s.userContext;
  if(path==='/api/admin/v1/people/me')return {identity:{principalId:s.principalId},profiles:[]};
  if(path==='/api/runtime/v1/session-context')return {revision:2,contextGeneration:2,ended:false,runtimeSelfContext:{audienceScope:'authenticatedSession'},endpoint:{endpointId:s.endpointRef},shellPreferenceScope:{producerPin:pins['shell-preferences'],authenticatedSessionId:s.sessionId,scope:{actorId:s.principalId,effectiveUserId:s.principalId,endpointRef:s.endpointRef}}};
  if(path.endsWith('/availability'))return {schemaVersion:'1.0.0',assistantId:s.assistantId,principalId:s.principalId,grantsAuthority:false,operations:{}};
  if(path.includes('/relationships/'))return {relationship:{relationshipId:s.relationshipId,userId:s.principalId}};
  if(path==='/api/admin/v1/assistants/'+s.assistantId)return {assistantId:s.assistantId};
  throw Error('Unexpected underlying API '+path);
 };
 f.owners=Object.fromEntries(['account','session','conversation'].map(id=>[id,{available:()=>true,open:()=>{f.opened.push(id);if(id!=='session')dialog.close();}}]));
 f.nav=installDailySettingsNavigation({dialog,anchor,api,scope:()=>f.scope,owners:f.owners,requestNavigation:request=>{if(f.deferNavigation)return new Promise(resolve=>{f.waiting={...request,resolve};});request.proceed();return Promise.resolve(true);},document:doc,window:f.win});
 f.button=label=>anchor.querySelectorAll('button').find(n=>n.textContent.trim()===label);
 f.click=label=>{const button=f.button(label);assert.ok(button,label);return button.onclick();};
 return f;
}
test('mounted directory routes only existing account, session and audio owners without a settings write',async t=>{
 const f=fixture();t.after(()=>f.nav.dispose());assert.equal(await f.nav.open(),true);f.nav.search.search('audience');await f.click('Open Privacy & devices');assert.deepEqual(f.opened,['session']);assert.equal(f.dialog.open,true);
 f.nav.search.search('speech sensitivity');await f.click('Open Conversation');assert.deepEqual(f.opened,['session','conversation']);assert.equal(f.dialog.open,false);assert.equal(f.nav.search.snapshot().authenticated,false);
 await f.nav.open();f.nav.search.search('MFA');await f.click('Open My account');assert.deepEqual(f.opened,['session','conversation','account']);assert.equal(f.calls.every(x=>x.options.method==='GET'),true);
});
test('shared Conversation and Session labels cannot turn unsupported families into navigation',async t=>{
 const f=fixture();t.after(()=>f.nav.dispose());await f.nav.open();for(const query of ['camera','automatic memory','JSON preview','another device']){f.nav.search.search(query);assert.equal(f.anchor.querySelectorAll('button').filter(n=>n.textContent.trim().startsWith('Open ')).length,0,query);assert.match(f.anchor.textContent,/Unavailable/);}
 f.nav.search.search('roles');assert.equal(f.nav.search.snapshot().results.length,0);
 f.owners.session.available=()=>false;f.nav.search.search('audience');assert.equal(f.button('Open Privacy & devices'),undefined);assert.match(f.anchor.textContent,/Unavailable/);
});
test('delayed original navigation cannot cross actor, target, role, endpoint or local protection changes',async t=>{
 for(const change of ['actor','target','role','endpoint','fence','ownerRemoved'])await t.test(change,async t=>{
  const f=fixture();t.after(()=>f.nav.dispose());await f.nav.open();f.deferNavigation=true;f.nav.search.search('MFA');const pending=f.click('Open My account');await tick();assert.ok(f.waiting);
  if(change==='actor')f.scope={...f.scope,principalId:'other'};
  if(change==='target')f.scope={...f.scope,userContext:{...f.scope.userContext,contextRef:'new-target',context:{...f.scope.userContext.context,effectiveUserId:'other',generation:2}}};
  if(change==='role')f.scope.userContext.context.authorityRevision++;
  if(change==='endpoint')f.scope={...f.scope,endpointRef:'other'};
  if(change==='fence')f.nav.invalidate();
  if(change==='ownerRemoved')f.owners.account.available=()=>false;
  f.waiting.proceed();f.waiting.resolve(true);await pending;assert.deepEqual(f.opened,[]);assert.equal(f.dialog.open,true);
 });
});
test('cancel, close, privacy cover and disposal clear results and retire delayed metadata',async t=>{
 const f=fixture();t.after(()=>f.nav.dispose());await f.nav.open();f.nav.search.search('MFA');f.dialog.dispatchEvent(new Event('cancel'));assert.equal(f.nav.search.snapshot().authenticated,false);
 f.dialog.close();let release;f.holdRead=new Promise(resolve=>{release=resolve;});const pending=f.nav.open();await tick();f.dialog.close();release();await pending;assert.equal(f.nav.search.snapshot().authenticated,false);
 f.holdRead=null;await f.nav.open();f.doc.documentElement.dataset.audienceProtected='true';f.win.dispatchEvent(new Event('lifestream-audience'));assert.equal(f.nav.search.snapshot().authenticated,false);assert.equal(f.anchor.querySelectorAll('input')[0].disabled,true);
 f.doc.documentElement.dataset.audienceProtected='false';await f.nav.open();f.nav.dispose();assert.equal(await f.nav.open(),false);assert.equal(f.anchor.children.length,0);
});

test('camera family needs its distinct admitted owner and presents its own setup label',async t=>{
 const f=fixture();t.after(()=>f.nav.dispose());await f.nav.open();f.nav.search.search('camera');assert.equal(f.button('Open Camera presence setup'),undefined);f.owners.camera={label:'Camera presence setup',available:()=>true,open:()=>f.opened.push('camera')};f.nav.search.search('camera');assert.equal(f.button('Open Conversation'),undefined);await f.click('Open Camera presence setup');assert.deepEqual(f.opened,['camera']);assert.equal(f.calls.some(c=>c.path.includes('camera-presence')),false,'directory itself still reads no camera metadata or action');f.owners.camera.available=()=>false;f.nav.search.search('camera');assert.equal(f.button('Open Camera presence setup'),undefined);
});
test('camera navigation uses the original draft fence across profile and endpoint revision changes',async t=>{
 for(const field of ['profileRevision','endpointRevision'])await t.test(field,async t=>{const f=fixture();t.after(()=>f.nav.dispose());f.scope.profileRevision=1;f.scope.endpointRevision=1;f.owners.camera={label:'Camera presence setup',available:()=>true,open:()=>f.opened.push('camera')};await f.nav.open();f.nav.search.search('camera');f.deferNavigation=true;const pending=f.click('Open Camera presence setup');await tick();f.scope[field]++;f.waiting.proceed();f.waiting.resolve(true);await pending;assert.deepEqual(f.opened,[]);});
});

test('asynchronous camera owner receives the current draft fence and cannot finish after retirement',async t=>{
 const f=fixture();t.after(()=>f.nav.dispose());let finish,guard;f.owners.camera={label:'Camera presence setup',available:()=>true,open:({isCurrent})=>{guard=isCurrent;return new Promise(resolve=>{finish=resolve;});}};await f.nav.open();const destination=f.nav.destination('conversation','family-26');const pending=destination.open({isCurrent:()=>true});await tick();assert.equal(guard(),true);f.nav.invalidate();assert.equal(guard(),false);finish(false);assert.equal(await pending,false);assert.deepEqual(f.opened,[]);
});


test('automatic memory family23 exposes only its distinct limited owner without reading or writing policy',async t=>{
 const f=fixture();t.after(()=>f.nav.dispose());await f.nav.open();f.nav.search.search('automatic memory');assert.equal(f.button('Open Automatic memory mode'),undefined);
 f.owners.memory={label:'Automatic memory mode',state:'limited',available:()=>true,open:()=>f.opened.push('memory')};f.nav.search.search('automatic memory');assert.match(f.anchor.textContent,/Automatic memory mode · Limited/);assert.equal(f.button('Open Conversation'),undefined);await f.click('Open Automatic memory mode');assert.deepEqual(f.opened,['memory']);assert.equal(f.dialog.open,true);assert.equal(f.calls.some(c=>c.path.startsWith('/api/runtime/v1/memory')),false);
 assert.equal(f.nav.destination('conversation','family-27').state,'unavailable');assert.equal(f.nav.destination('memory','family-22').state,'unavailable');f.owners.memory.available=()=>false;f.nav.search.search('automatic memory');assert.equal(f.button('Open Automatic memory mode'),undefined);
});
test('automatic memory navigation retains original dirty decision and exact scope fence',async t=>{
 const f=fixture();t.after(()=>f.nav.dispose());f.owners.memory={label:'Automatic memory mode',state:'limited',available:()=>true,open:()=>f.opened.push('memory')};await f.nav.open();f.deferNavigation=true;f.nav.search.search('automatic memory');const pending=f.click('Open Automatic memory mode');await tick();assert.equal(f.opened.length,0);f.scope.endpointRevision=3;f.waiting.proceed();f.waiting.resolve(true);await pending;assert.deepEqual(f.opened,[]);
});

test('open callback renders controls immediately after showing dialog, before asynchronous directory reads settle',async t=>{
 const f=fixture();t.after(()=>f.nav.dispose());f.nav.dispose();let release;f.holdRead=new Promise(resolve=>release=resolve);const order=[];f.nav=installDailySettingsNavigation({dialog:f.dialog,anchor:f.anchor,api:async()=>{order.push('read');await f.holdRead;throw Error('synthetic directory unavailable');},scope:()=>f.scope,owners:f.owners,requestNavigation:()=>{},prepareOpen:()=>{assert.equal(f.dialog.open,false);order.push('prepare');},onOpen:()=>{assert.equal(f.dialog.open,true);order.push('open');},document:f.doc,window:f.win});const pending=f.nav.open();assert.deepEqual(order.slice(0,2),['prepare','open']);release();await pending;assert.equal(order.indexOf('read')>1,true);
});


test('learning family12 has a distinct limited owner; preserved family23 and other discovery controls stay separate',async t=>{
 const f=fixture();t.after(()=>f.nav.dispose());await f.nav.open();f.nav.search.search('experience');assert.equal(f.button('Open Learning mode'),undefined);
 f.owners.learning={label:'Learning mode',state:'limited',available:()=>true,open:()=>f.opened.push('learning')};f.nav.search.search('experience');await f.click('Open Learning mode');assert.deepEqual(f.opened,['learning']);assert.equal(f.dialog.open,true);assert.equal(f.calls.some(c=>c.path.includes('/experience/v1')),false);
 assert.equal(f.nav.destination('discovery','family-11').state,'unavailable');assert.equal(f.nav.destination('discovery','family-31').state,'unavailable');assert.equal(f.nav.destination('conversation','family-12').state,'unavailable');
 f.owners.memory={label:'Automatic memory mode',state:'limited',available:()=>true,open:()=>f.opened.push('memory')};assert.equal(f.nav.destination('conversation','family-23').state,'limited');assert.equal(f.nav.destination('discovery','family-23').state,'unavailable');
});
test('learning navigation repeats original dirty decision and current profile scope before owner opens',async t=>{
 const f=fixture();t.after(()=>f.nav.dispose());f.owners.learning={label:'Learning mode',state:'limited',available:()=>true,open:()=>f.opened.push('learning')};await f.nav.open();f.deferNavigation=true;f.nav.search.search('experience');const pending=f.click('Open Learning mode');await tick();assert.equal(f.waiting.from,'settings');f.scope.profileRevision=10;f.waiting.proceed();f.waiting.resolve(true);await pending;assert.deepEqual(f.opened,[]);
});


test('Durable Initiative and temporary attention route to separate limited owners',async t=>{
 const f=fixture();t.after(()=>f.nav.dispose());await f.nav.open();f.nav.search.search('initiative policy');assert.equal(f.nav.destination('initiative','family-10').state,'unavailable');
 f.owners.initiative={label:'Session Initiative & attention',state:'limited',available:()=>true,open:()=>f.opened.push('initiative')};
 assert.equal(f.nav.destination('initiative','family-10').state,'unavailable');
 f.owners.initiativePolicy={label:'Initiative preferences',state:'limited',available:()=>true,open:()=>f.opened.push('initiativePolicy')};
 assert.equal(f.nav.destination('initiative','family-10').state,'limited');assert.equal(f.nav.destination('conversation','family-25').state,'limited');assert.equal(f.nav.destination('conversation','family-27').state,'unavailable');assert.equal(f.nav.destination('initiative','family-25').state,'unavailable');
 f.nav.search.search('temporary attention');await f.click('Open Session Initiative & attention');assert.deepEqual(f.opened,['initiative']);assert.equal(f.dialog.open,true);f.nav.search.search('initiative policy');await f.click('Open Initiative preferences');assert.deepEqual(f.opened,['initiative','initiativePolicy']);assert.equal(f.calls.some(c=>c.path.endsWith('/initiative/v1')),false,'directory does not inspect or change Initiative');
});
test('attention navigation preserves original dirty-work decision and retires changed relationship/profile intent',async t=>{
 for(const field of ['relationshipId','profileRevision'])await t.test(field,async t=>{const f=fixture();t.after(()=>f.nav.dispose());f.owners.initiative={label:'Session Initiative & attention',state:'limited',available:()=>true,open:()=>f.opened.push('initiative')};await f.nav.open();f.deferNavigation=true;const pending=f.nav.destination('conversation','family-25').open({isCurrent:()=>true});await tick();assert.equal(f.waiting.from,'settings');f.scope[field]=field==='profileRevision'?10:'other';f.waiting.proceed();f.waiting.resolve(true);assert.equal(await pending,false);assert.deepEqual(f.opened,[]);});
});

test('failed memory extraction retry has a distinct limited Diagnostics owner with no policy or job request on navigation',async t=>{
 const f=fixture();t.after(()=>f.nav.dispose());await f.nav.open();f.nav.search.search('failed memory extraction retry');assert.equal(f.button('Open Memory processing recovery'),undefined);
 f.owners.memoryJobRetry={label:'Memory processing recovery',state:'limited',available:()=>true,open:()=>f.opened.push('memoryJobRetry')};f.nav.search.search('failed memory extraction retry');assert.match(f.anchor.textContent,/Memory processing recovery · Limited/);await f.click('Open Memory processing recovery');assert.deepEqual(f.opened,['memoryJobRetry']);assert.equal(f.dialog.open,true);assert.equal(f.calls.some(c=>c.path.startsWith('/api/runtime/v1/memory')),false);
 for(const [id,family] of [['discovery','family-12'],['discovery','family-11'],['conversation','family-31'],['conversation','family-23']])assert.equal(f.nav.destination(id,family).state,'unavailable');
 f.owners.memory={label:'Automatic memory mode',state:'limited',available:()=>true,open(){}};assert.equal(f.nav.destination('conversation','family-23').state,'limited');f.owners.memoryJobRetry.available=()=>false;assert.equal(f.nav.destination('discovery','family-31').state,'unavailable');
});
test('memory recovery navigation waits for the original dirty decision and refuses changed relationship or profile',async t=>{
 for(const field of ['relationshipId','profileRevision'])await t.test(field,async t=>{const f=fixture();t.after(()=>f.nav.dispose());f.owners.memoryJobRetry={label:'Memory processing recovery',state:'limited',available:()=>true,open:()=>f.opened.push('memoryJobRetry')};await f.nav.open();f.deferNavigation=true;const pending=f.nav.destination('discovery','family-31').open({isCurrent:()=>true});await tick();assert.equal(f.waiting.from,'settings');assert.equal(f.waiting.to,'memoryJobRetry');f.scope[field]=field==='profileRevision'?20:'other';f.waiting.proceed();f.waiting.resolve(true);assert.equal(await pending,false);assert.deepEqual(f.opened,[]);});
});

test('a new search cancels an original pending dirty-form decision before it can open the old owner',async t=>{
 const f=fixture();t.after(()=>f.nav.dispose());await f.nav.open();f.deferNavigation=true;f.nav.search.search('MFA');const pending=f.click('Open My account');await tick();assert.ok(f.waiting);
 const query=f.anchor.querySelectorAll('input')[0];query.focus();query.value='audience';query.oninput();f.waiting.proceed();f.waiting.resolve(true);await pending;
 assert.deepEqual(f.opened,[]);assert.equal(f.dialog.open,true);assert.equal(f.doc.activeElement,query);assert.equal(f.nav.search.snapshot().query,'audience');assert.doesNotMatch(f.anchor.textContent,/This destination is unavailable|could not be opened/);
});

import {settingsMigrations} from '../owners/settings-migration.js';
for(const route of settingsMigrations)test('navigation guards · '+route.family+' '+route.destination,async t=>{
 const f=fixture();t.after(()=>f.nav.dispose());
 await f.nav.open({refresh:false});
 let grants=false;
 f.owners[route.name]={available:()=>grants,open:({route:chosen,isCurrent})=>{
   assert.equal(chosen,route);assert.equal(isCurrent(),true);f.opened.push(chosen.name);
 }};
 const destination=()=>f.nav.destination(route.destination,route.family);
 assert.equal(destination().state,'unavailable');
 grants=true;
 const intent={isCurrent:()=>true};
 assert.ok(await destination().open(intent));assert.deepEqual(f.opened,[route.name]);
 f.opened=[];f.deferNavigation=true;
 const cancel=destination().open(intent);await tick();f.waiting.resolve(false);
 assert.equal(await cancel,false);assert.deepEqual(f.opened,[]);
 for(const changed of [()=>f.scope.profileRevision=(f.scope.profileRevision??0)+1,()=>f.scope.endpointRevision=(f.scope.endpointRevision??0)+1,
   ()=>f.scope.userContext.context.authorityRevision++,()=>grants=false]){
  const pending=destination().open(intent);await tick();changed();
  f.waiting.proceed();f.waiting.resolve(true);assert.equal(await pending,false);
  assert.deepEqual(f.opened,[]);
 }
});
