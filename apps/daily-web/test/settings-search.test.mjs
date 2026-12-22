import test from 'node:test';
import assert from 'node:assert/strict';
import {installDailySettingsSearch} from '../owners/settings-search.js';
import {unifiedDesktopConsumerPins as pins} from '../owners/unified-desktop-contracts.js';

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));

// Real directory/metadata owner and adapter, with a bounded DOM and owner APIs.
// Browser keyboard behavior is qualified separately; these are component tests.
function dom(){
 const document=new EventTarget();document.hidden=false;document.documentElement={dataset:{audienceProtected:'false'}};
 class Element{
  constructor(tag){this.tagName=tag;this.children=[];this.attributes={};this.dataset={};this.disabled=false;this.value='';this.text='';}
  get isConnected(){return this===document.body||!!this.parent?.isConnected;}
  append(...nodes){for(const node of nodes){node.remove();node.parent=this;this.children.push(node);}}
  replaceChildren(...nodes){for(const child of this.children)child.parent=null;this.children=[];this.append(...nodes);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}
  setAttribute(key,value){this.attributes[key]=String(value);}
  set textContent(value){this.replaceChildren();this.text=String(value);}
  get textContent(){return this.text+this.children.map(n=>n.textContent).join(' ');}
  all(tag){return this.children.flatMap(n=>[...(n.tagName===tag?[n]:[]),...n.all(tag)]);}
  click(){return this.disabled?undefined:this.onclick?.();}
  focus(){document.activeElement=this;}
 }
 document.createElement=tag=>new Element(tag);document.body=new Element('body');const anchor=new Element('aside');document.body.append(anchor);
 return {document,window:new EventTarget(),anchor};
}

function fixture({administrator=false,impersonating=false,scopedAdmin=false,owners={}}={}){
 const ui=dom(),f={...ui,calls:[],opened:[],intercept:null,owners,administrator,scopedAdmin};
 const makeScope=(actor='actor-A',session='session-A',assistant='assistant-A')=>{
  const effective=impersonating?'target-B':actor;
  return {principalId:actor,sessionId:session,assistantId:assistant,relationshipId:'relationship-'+assistant,relationshipUserId:effective,endpointRef:'endpoint-A',contextGeneration:2,userContext:{producerPin:pins['effective-subject'],contextRef:'context-'+actor,context:{schemaVersion:'1.0.0',actorId:actor,effectiveUserId:effective,authenticatedSessionId:session,installationId:'installation-A',authorityRevision:1,generation:1},actor:{principalId:actor,username:'Real actor',owner:true,systemAdministrator:administrator},effectiveUser:{principalId:effective,username:impersonating?'Synthetic target':'Synthetic self'},impersonating}};
 };
 f.scope=makeScope();f.makeScope=makeScope;
 f.api=async(path,options)=>{
  f.calls.push({path,options});assert.deepEqual(options,{method:'GET'});
  if(f.intercept){const result=f.intercept(path);if(result!==undefined)return result;}
  const s=f.scope,c=s.userContext.context;
  if(path==='/api/auth/v1/session')return {principalId:s.principalId,sessionId:s.sessionId,owner:true,csrfToken:'private-token-never-index'};
  if(path==='/api/auth/v1/user-context')return s.userContext;
  if(path==='/api/admin/v1/people/me')return {identity:{principalId:c.effectiveUserId},profiles:[{declarations:[{value:'private-declaration-never-index'}]}]};
  if(path==='/api/runtime/v1/session-context')return {revision:2,contextGeneration:2,ended:false,runtimeSelfContext:{audienceScope:'authenticatedSession'},endpoint:{endpointId:'endpoint-A'},shellPreferenceScope:{producerPin:pins['shell-preferences'],authenticatedSessionId:s.sessionId,scope:{actorId:s.principalId,effectiveUserId:c.effectiveUserId,endpointRef:'endpoint-A'}},transcript:'private-transcript-never-index'};
  if(path.endsWith('/availability'))return {schemaVersion:'1.0.0',assistantId:s.assistantId,principalId:c.effectiveUserId,grantsAuthority:false,operations:{skills:{inspect:f.scopedAdmin},proposals:{readById:f.scopedAdmin},capabilities:{discover:false}}};
  if(path.includes('/relationships/'))return {relationship:{relationshipId:s.relationshipId,userId:c.effectiveUserId,candidates:[{content:'private-record-never-index'}]}};
  if(path==='/api/admin/v1/assistants/'+s.assistantId)return {assistantId:s.assistantId,profiles:[{displayName:'private-assistant-name-never-index'}]};
  throw Error('Unexpected underlying request: '+path);
 };
 f.installed=installDailySettingsSearch({...ui,api:f.api,scope:()=>f.scope,resolveDestination:(id,intent)=>{
  const custom=f.owners[id];if(custom!==undefined)return typeof custom==='function'?custom(intent):custom;
  return {state:'supported',open:async intent=>{if(!intent.isCurrent())return false;f.opened.push(id);return true;}};
 }});
 f.query=()=>ui.anchor.all('input')[0];
 f.buttons=()=>ui.anchor.all('button');
 f.open=label=>{const button=f.buttons().find(n=>n.textContent===label);assert.ok(button,'Expected button '+label);return button.click();};
 return f;
}

test('ordinary user finds existing labels/help/synonyms with effective scopes and no administration metadata',async t=>{
 const f=fixture();t.after(()=>f.installed.dispose());assert.equal(f.query().disabled,true);assert.equal(await f.installed.refresh(),true);
 for(const q of ['formality','Assistants Identity','speech sensitivity','compression','MFA','My account','My profile','Privacy & devices','audience'])assert.ok(f.installed.search(q).length,q);
 for(const q of ['roles','Administration Skills','Users','create user','another-user-name'])assert.deepEqual(f.installed.search(q),[],q);
 f.installed.search('formality');assert.match(f.anchor.textContent,/Scope: Active account and selected Assistant relationship/);assert.match(f.anchor.textContent,/27 fixed or unsupported/);await f.open('Open Settings & replies');assert.deepEqual(f.opened,['settings']);
});

test('directory never indexes private response values, identifiers or unknown query markup',async t=>{
 const f=fixture();t.after(()=>f.installed.dispose());await f.installed.refresh();
 for(const q of ['private-token-never-index','private-record-never-index','private-declaration-never-index','private-transcript-never-index','private-assistant-name-never-index','actor-A','assistant-A','<img onerror=bad>'])assert.deepEqual(f.installed.search(q),[],q);
 assert.equal(f.anchor.all('img').length,0);assert.doesNotMatch(JSON.stringify(f.installed.snapshot()),/private-/);
});

test('only explicitly resolved current owners navigate; missing, pending and unsupported owners have no button',async t=>{
 const f=fixture({owners:{voice:{state:'unavailable'},settings:{state:'pending'},profile:null,session:{state:'limited',open:async intent=>{assert.equal(intent.isCurrent(),true);f.opened.push('session');return true;}}}});t.after(()=>f.installed.dispose());await f.installed.refresh();
 f.installed.search('compression');assert.match(f.anchor.textContent,/Pending in this Daily view/);assert.equal(f.buttons().some(n=>n.textContent==='Open Settings & replies'),false);
 f.installed.search('audition');assert.match(f.anchor.textContent,/Unavailable in this Daily view/);assert.equal(f.buttons().some(n=>n.textContent==='Open Saved voice'),false);
 f.installed.search('identity');assert.equal(f.buttons().some(n=>n.textContent==='Open Assistant profile'),false);
 f.installed.search('effective device');assert.match(f.anchor.textContent,/Limited/);await f.open('Open Privacy & devices');assert.deepEqual(f.opened,['session']);
});

test('system administration during impersonation shows installation and real actor, routes only via admitted owner',async t=>{
 const f=fixture({administrator:true,impersonating:true});t.after(()=>f.installed.dispose());await f.installed.refresh();f.installed.search('roles');
 assert.ok(f.installed.search('create user').length);
 assert.match(f.anchor.textContent,/Active account: Synthetic target · real administrator: Real actor/);assert.match(f.anchor.textContent,/Scope: Installation · real administrator authority/);
 await f.open('Open Users');assert.deepEqual(f.opened,['people']);assert.ok(f.calls.every(c=>!c.path.includes('/accounts')));
});

test('families sharing a route keep their actual owner availability and external routes retain their family',async t=>{
 const f=fixture({administrator:true,owners:{conversation:({settingsFamily})=>settingsFamily==='family-26'?{state:'unavailable'}:{state:'supported',open:async intent=>{assert.equal(intent.settingsFamily,'family-24');f.opened.push('audio-owner');return intent.isCurrent();}},people:{state:'supported',open:async intent=>{assert.equal(intent.settingsFamily,'family-30');f.opened.push('people-owner');return intent.isCurrent();}}}});t.after(()=>f.installed.dispose());await f.installed.refresh();
 f.installed.search('camera');assert.equal(f.buttons().some(n=>n.textContent==='Open Conversation'),false);assert.match(f.anchor.textContent,/Unavailable/);
 f.installed.search('speech sensitivity');await f.open('Open Conversation');f.installed.search('roles');await f.open('Open Users');assert.deepEqual(f.opened,['audio-owner','people-owner']);
});

test('scoped Assistant administration does not reveal installation users/roles despite available navigation callbacks',async t=>{
 const f=fixture({scopedAdmin:true});t.after(()=>f.installed.dispose());await f.installed.refresh();assert.deepEqual(f.installed.search('roles'),[]);assert.deepEqual(f.installed.search('Users'),[]);
 f.installed.search('skills');assert.match(f.anchor.textContent,/Skills and configuration proposals/);assert.equal(f.buttons().some(n=>n.textContent==='Open Users'),false);await f.open('Open Skills');assert.deepEqual(f.opened,['skills']);
});

test('revoked current 401, 403 and 423 clear search immediately and publish no owner metadata',async t=>{
 for(const status of [401,403,423]){
  const f=fixture({administrator:true});t.after(()=>f.installed.dispose());await f.installed.refresh();f.installed.search('roles');f.intercept=path=>path==='/api/auth/v1/session'?Promise.reject(Object.assign(Error('Private rejection details'),{status})):undefined;
  const load=f.installed.refresh();assert.equal(f.query().value,'');assert.equal(f.query().disabled,true);assert.equal(await load,false);assert.deepEqual(f.installed.snapshot().results,[]);assert.doesNotMatch(f.anchor.textContent,/Private rejection details|Administration and configuration proposals/);
 }
});

test('scope events clear results and fence late prior-Assistant successes; no automatic recheck',async t=>{
 for(const event of ['lifestream-auth','lifestream-assistant','lifestream-user-context','lifestream-audience','lifestream-settings-destinations']){
  const f=fixture({administrator:true}),hold=deferred();t.after(()=>f.installed.dispose());await f.installed.refresh();f.installed.search('roles');f.intercept=path=>path==='/api/admin/v1/assistants/assistant-A'?hold.promise:undefined;
  const load=f.installed.refresh();await tick();const before=f.calls.length;f.window.dispatchEvent(new Event(event));assert.equal(f.query().disabled,true);assert.equal(f.query().value,'');hold.resolve({assistantId:'assistant-A'});assert.equal(await load,false);await tick();assert.deepEqual(f.installed.snapshot().results,[]);assert.equal(f.calls.length,before);
 }
});

test('late old-account response cannot replace current-account search or navigate old intent',async t=>{
 const f=fixture(),hold=deferred();t.after(()=>f.installed.dispose());f.intercept=path=>path==='/api/auth/v1/session'?hold.promise:undefined;const old=f.installed.refresh();
 f.scope=f.makeScope('actor-B','session-B','assistant-B');f.window.dispatchEvent(new Event('lifestream-user-context'));f.intercept=null;assert.equal(await f.installed.refresh(),true);f.installed.search('security');hold.resolve({principalId:'actor-A',sessionId:'session-A'});assert.equal(await old,false);assert.equal(f.installed.snapshot().query,'security');assert.equal(f.installed.snapshot().authenticated,true);
});

test('in-flight navigation carries the existing currency fence and cannot commit after owner retirement',async t=>{
 const hold=deferred(),entered=deferred(),f=fixture({owners:{settings:{state:'supported',open:async intent=>{entered.resolve();await hold.promise;if(intent.isCurrent())f.opened.push('settings');return intent.isCurrent();}}}});t.after(()=>f.installed.dispose());await f.installed.refresh();f.installed.search('formality');const opening=f.open('Open Settings & replies');await entered.promise;f.scope=f.makeScope('actor-B','session-B','assistant-B');f.window.dispatchEvent(new Event('lifestream-user-context'));hold.resolve();await opening;assert.deepEqual(f.opened,[]);assert.deepEqual(f.installed.snapshot().results,[]);
});

test('stale context contract, mismatched actor and denied selected owner remain unavailable',async t=>{
 const f=fixture();t.after(()=>f.installed.dispose());f.intercept=path=>path==='/api/auth/v1/user-context'?{...f.scope.userContext,producerPin:{...pins['effective-subject'],digest:'0'.repeat(64)}}:undefined;assert.equal(await f.installed.refresh(),false);assert.deepEqual(f.installed.snapshot().results,[]);
 f.intercept=path=>path==='/api/auth/v1/session'?{principalId:'forged',sessionId:'session-A',owner:true}:undefined;assert.equal(await f.installed.refresh(),false);
 f.intercept=path=>path==='/api/admin/v1/assistants/assistant-A'?Promise.reject(Object.assign(Error('Denied'),{status:403})):undefined;assert.equal(await f.installed.refresh(),false);assert.deepEqual(f.installed.search('').map(x=>x.inventoryRow),[4,17,21]);
});

test('native search form retains focus, bounds query, and never submits navigation or a settings mutation',async t=>{
 const f=fixture();t.after(()=>f.installed.dispose());await f.installed.refresh();const q=f.query();q.focus();q.value='formality';q.oninput();let prevented=false;f.anchor.all('form')[0].onsubmit({preventDefault(){prevented=true;}});assert.equal(prevented,true);assert.equal(f.document.activeElement,q);assert.deepEqual(f.opened,[]);
 f.installed.search('x'.repeat(500));assert.equal(q.value.length,200);assert.equal(q.maxLength,200);assert.ok(f.buttons().every(n=>n.type==='button'));
 assert.ok(f.calls.length>0);assert.ok(f.calls.every(c=>c.options.method==='GET'&&!c.options.body));assert.ok(f.calls.every(c=>!/(voices|pairing|presentation|urgent|audio|capture|preview|activate|sign-in)/.test(c.path)));
});

test('protected audience, hidden page and disposal clear metadata and fence unresolved work',async()=>{
 const f=fixture();await f.installed.refresh();f.installed.search('warmth');f.document.documentElement.dataset.audienceProtected='true';f.window.dispatchEvent(new Event('lifestream-audience'));const count=f.calls.length;assert.equal(await f.installed.refresh(),false);assert.equal(f.calls.length,count);assert.deepEqual(f.installed.snapshot().results,[]);
 f.document.documentElement.dataset.audienceProtected='false';await f.installed.refresh();f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));assert.deepEqual(f.installed.snapshot().results,[]);f.installed.dispose();assert.equal(f.anchor.children.length,0);assert.equal(await f.installed.refresh(),false);assert.equal(f.calls.length>count,true);
});

for(const change of ['input','submit','api'])test('changing the search via '+change+' retires a delayed destination and its stale failure',async t=>{
 const entered=deferred(),hold=deferred();let guard;
 const f=fixture({owners:{settings:{state:'supported',open:async intent=>{guard=intent.isCurrent;entered.resolve();await hold.promise;if(intent.isCurrent())f.opened.push('settings');return intent.isCurrent();}}}});t.after(()=>f.installed.dispose());
 await f.installed.refresh();f.installed.search('formality');const opening=f.open('Open Settings & replies');await entered.promise;assert.equal(guard(),true);
 if(change==='api')f.installed.search('audience');else {f.query().value='audience';if(change==='input')f.query().oninput();else f.anchor.all('form')[0].onsubmit({preventDefault(){}});}
 assert.equal(guard(),false,'query change cancels the previous owner intent');hold.resolve();await opening;
 assert.deepEqual(f.opened,[]);assert.equal(f.installed.snapshot().query,'audience');assert.doesNotMatch(f.anchor.textContent,/This destination is unavailable|could not be opened/);assert.equal(f.calls.every(c=>c.options.method==='GET'),true);
});


test('unchanged search submit preserves the current owner intent and announces an actual failure',async t=>{
 const entered=deferred(),hold=deferred();let guard;
 const f=fixture({owners:{settings:{state:'supported',open:async intent=>{guard=intent.isCurrent;entered.resolve();await hold.promise;throw Error('Synthetic private failure');}}}});t.after(()=>f.installed.dispose());
 await f.installed.refresh();f.installed.search('formality');const opening=f.open('Open Settings & replies');await entered.promise;
 f.anchor.all('form')[0].onsubmit({preventDefault(){}});assert.equal(guard(),true);hold.resolve();await opening;
 assert.match(f.anchor.textContent,/This destination could not be opened/);assert.doesNotMatch(f.anchor.textContent,/Synthetic private failure/);const status=f.anchor.children[0].children.find(n=>n.attributes.role==='status');assert.equal(status.attributes['aria-live'],'polite');
});

test('a retired owner rejection cannot replace current search status or disable its destination',async t=>{
 const entered=deferred(),hold=deferred();const f=fixture({owners:{settings:{state:'supported',open:async()=>{entered.resolve();await hold.promise;throw Error('Late failure');}}}});t.after(()=>f.installed.dispose());
 await f.installed.refresh();f.installed.search('formality');const opening=f.open('Open Settings & replies');await entered.promise;f.installed.search('audience');hold.resolve();await opening;
 assert.doesNotMatch(f.anchor.textContent,/could not be opened|Late failure/);await f.open('Open Privacy & devices');assert.deepEqual(f.opened,['session']);
});
