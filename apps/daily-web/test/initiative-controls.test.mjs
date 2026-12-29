import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import {runInNewContext} from 'node:vm';
import {installDailyInitiativeControls} from '../owners/initiative-controls.js';
import {createSettingsDraftCoordinator} from '../owners/settings-draft.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const held=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const tick=async()=>{for(let n=0;n<8;n++)await Promise.resolve();};
// Use the complete original pure producer projection, without constructing a
// server, reading a database, or replacing any producer implementation method.
const extensionSource=readFileSync(new URL('../../server/src/relationship-extensions.ts',import.meta.url),'utf8');
const projectionSource=extensionSource.slice(extensionSource.indexOf('export const projectExtension ='),extensionSource.indexOf('export function handleExtensionConfiguration('));
const projectExtension=runInNewContext(stripTypeScriptTypes(projectionSource.replace('export const projectExtension =','globalThis.projectExtension ='))+';projectExtension;',{structuredClone});
const projectedRecords=parents=>parents.map(parent=>projectExtension('initiative',parent,{assistantId:id(3),userId:id(1),relationshipId:id(7),deploymentId:id(10)})).filter(value=>value!==undefined);

const dto=(operation='inspect')=>({schemaVersion:'1.0.0',relationshipId:id(7),operation,activeConfigurationId:id(8),records:[{recordType:'configuration',assistantId:id(3),userId:id(1),relationshipId:id(7),configurationId:id(8),revision:2,lifecycle:'active',proactiveness:3}],explanations:[],activeStateChanged:operation!=='inspect',delivery:null});
function fixture({realCoordinator=false}={}){
 const document=new EventTarget(),window=new EventTarget();document.hidden=false;
 const journal=new Map();
 window.sessionStorage={getItem:key=>journal.get(key)??null,setItem:(key,value)=>journal.set(key,value)};document.documentElement={dataset:{audienceProtected:'false'}};
 class Element extends EventTarget{
  constructor(tag){super();this.tagName=tag;this.children=[];this.hidden=false;this.inert=false;this.disabled=false;this.text='';this.attrs={};this.dataset={};}
  get isConnected(){return this===document.body||!!this.parent?.isConnected;}
  append(...nodes){for(const n of nodes){n.remove();n.parent=this;this.children.push(n);}}
  replaceChildren(...nodes){for(const n of this.children)n.parent=null;this.children=[];this.append(...nodes);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}
  set textContent(value){this.text=String(value);this.replaceChildren();}get textContent(){return this.text+this.children.map(n=>n.textContent).join(' ');}
  setAttribute(n,v){this.attrs[n]=String(v);}closest(){for(let n=this;n;n=n.parent)if(n.hidden||n.inert)return n;return null;}
  showModal(){this.open=true;}getClientRects(){return this.isConnected?[{}]:[];}
  find(tag){return this.children.flatMap(n=>[...(n.tagName===tag?[n]:[]),...n.find(tag)]);}focus(){document.activeElement=this;}scrollIntoView(){}
 }
 document.createElement=tag=>new Element(tag);document.body=new Element('body');const anchor=document.createElement('section');document.body.append(anchor);
 const controller={read(){},readScopeState(){}},projection={readBindingMetadata(){}},session={principalId:id(1),sessionId:id(2),owner:true,adminExpiresAt:'2099-01-01T00:00:00Z'};
 window.lifestreamAuth={mode:'local-password',session};window.lifestreamUserContext=controller;window.lifestreamShellScope=projection;
 const owner={binding:{controller,session,envelope:{}},projection,principalId:id(1),sessionId:id(2),effectiveUserId:id(1),assistantId:id(3),profileId:id(4),profileRevision:1,endpointId:id(5),endpointRevision:1,sessionRevision:1,contextRef:id(6),contextGeneration:1,authorityRevision:1,epoch:0,relationship:{id:id(7),userId:id(1),status:'active',revision:1}};
 const calls=[],order=[];let live=true,hook=null,stopHook=null,registered;
 const room={readActivityScope(){return {...owner,relationshipId:owner.relationship.id,ended:false};},async suspendInitiativeForScope(o){assert.equal(o,owner);order.push('stop');return stopHook?stopHook():true;}};
 const coordinator=realCoordinator?createSettingsDraftCoordinator({document,window}):null;
 const install=()=>installDailyInitiativeControls({anchor,room,document,window,authentication:window.lifestreamAuth,controller,projection,capture:()=>owner,isCurrentOwner:()=>live,draftCoordinator:{register(o){registered=o;return coordinator?.register(o)??(()=>{});}},api:async(path,options)=>{const body=JSON.parse(options.body);calls.push({path,options,body});order.push(body.operation);return hook?hook(body,options):dto(body.operation);}});
 const view=install();
 return {view,install,owner,window,document,room,anchor,calls,order,coordinator,get registered(){return registered;},get text(){return anchor.textContent;},set live(v){live=v;},set hook(v){hook=v;},set stopHook(v){stopHook=v;},button(label){const b=anchor.find('button').find(n=>n.textContent===label);assert.ok(b,label);return b;},click(label,trusted=true){return this.button(label).onclick({isTrusted:trusted});},review(){return this.click('Quiet this session');},confirm(){return this.click('Apply session attention');}};
}

test('mount/open are inert; explicit inspection is scoped metadata, not a mode or output claim',async t=>{
 const f=fixture();t.after(()=>f.view.dispose());assert.equal(f.view.open(),true);assert.equal(f.calls.length,0);assert.match(f.text,/not reported/);
 assert.equal(await f.click('Check Initiative'),true);assert.deepEqual(f.calls.map(c=>c.body),[{schemaVersion:'1.0.0',operation:'inspect'}]);assert.match(f.text,/level: 3 of 11/);assert.match(f.text,/Temporary attention is not included/);assert.deepEqual(f.order,['inspect']);
});
test('quiet and clear require review then stop original output before original session-only command',async t=>{
 const f=fixture();t.after(()=>f.view.dispose());assert.equal(f.review(),true);assert.equal(f.calls.length,0);assert.equal(f.registered.isDirty(),true);assert.equal(await f.confirm(),true);assert.deepEqual(f.order,['stop','temporaryMode']);
 const body=f.calls[0].body;assert.match(body.idempotencyKey,/^[a-f0-9-]{36}$/);assert.deepEqual({...body,idempotencyKey:undefined},{schemaVersion:'1.0.0',operation:'temporaryMode',idempotencyKey:undefined,sessionId:id(2),mode:'quiet',endsAt:null,dimensions:null});assert.match(f.text,/Quiet confirmed/);
 assert.equal(f.click('Clear temporary attention'),true);assert.equal(await f.confirm(),true);assert.equal(f.calls[1].body.mode,'clear');assert.notEqual(f.calls[1].body.idempotencyKey,body.idempotencyKey);assert.match(f.text,/Initiative output remains off/);assert.ok(f.calls.every(c=>c.path==='/api/admin/v1/assistants/'+id(3)+'/relationships/'+id(7)+'/initiative/v1'));
});
test('untrusted clicks and cancellation send no command and never stop output',async t=>{
 const f=fixture();t.after(()=>f.view.dispose());for(const label of ['Check Initiative','Quiet this session','Clear temporary attention','Apply session attention'])assert.equal(await f.click(label,false),false);f.review();f.click('Keep current attention');assert.equal(await f.confirm(),false);assert.deepEqual(f.order,[]);assert.equal(f.registered.isDirty(),false);
});
test('original Room retirement failure or changed scope prevents the temporary-mode dispatch',async t=>{
 for(const failure of ['false','throw','changed'])await t.test(failure,async t=>{const f=fixture();t.after(()=>f.view.dispose());f.stopHook=()=>{if(failure==='throw')throw Error('synthetic stop failure');if(failure==='changed'){f.owner.sessionRevision++;return true;}return false;};f.review();assert.equal(await f.confirm(),false);assert.equal(f.calls.length,0);assert.doesNotMatch(f.text,/Quiet confirmed/);});
});
test('held output stop cannot cross Lock, profile, relationship or context retirement',async t=>{
 for(const field of ['lock','profile','relationship','context'])await t.test(field,async t=>{const f=fixture();t.after(()=>f.view.dispose());const gate=held();f.stopHook=()=>gate.promise;f.review();const pending=f.confirm();await tick();if(field==='lock'){f.live=false;f.window.dispatchEvent(new Event('lifestream-audience'));}if(field==='profile')f.owner.profileRevision++;if(field==='relationship')f.owner.relationship.revision++;if(field==='context')f.owner.contextRef=id(9);gate.resolve(true);assert.equal(await pending,false);assert.equal(f.calls.length,0);});
});
test('late metadata or mutation cannot republish after protection and no action replays on return',async t=>{
 for(const mutation of [false,true])await t.test(String(mutation),async t=>{const f=fixture();t.after(()=>f.view.dispose());const gate=held();f.hook=()=>gate.promise;let pending;if(mutation){f.review();pending=f.confirm();}else pending=f.click('Check Initiative');await tick();assert.equal(f.calls.length,1);f.live=false;f.window.dispatchEvent(new Event('lifestream-audience'));assert.equal(f.calls[0].options.signal.aborted,true);gate.resolve(dto(mutation?'temporaryMode':'inspect'));assert.equal(await pending,false);assert.doesNotMatch(f.text,/Quiet confirmed|level: 3/);f.live=true;assert.equal(f.view.open(),true);assert.equal(f.calls.length,1);});
});
test('foreign/malformed records and delivery payloads never become displayed inspection or confirmed mode',async t=>{
 for(const kind of ['relationship','foreignRecord','delivery','modeUnconfirmed'])await t.test(kind,async t=>{const f=fixture();t.after(()=>f.view.dispose());f.hook=body=>{const value=dto(body.operation);if(kind==='relationship')value.relationshipId=id(99);if(kind==='foreignRecord')value.records[0].userId=id(99);if(kind==='delivery')value.delivery={text:'DO_NOT_SHOW'};if(kind==='modeUnconfirmed')value.activeStateChanged=false;return value;};if(kind==='modeUnconfirmed'){f.review();assert.equal(await f.confirm(),false);}else assert.equal(await f.click('Check Initiative'),false);assert.doesNotMatch(f.text,/DO_NOT_SHOW|Quiet confirmed|level: 3/);});
});
test('unconfirmed mutation is never retried or reconciled by a read-only inspection',async t=>{
 const f=fixture();t.after(()=>f.view.dispose());f.hook=()=>{throw Error('synthetic disconnect');};f.review();assert.equal(await f.confirm(),false);assert.match(f.text,/unconfirmed/);assert.equal(f.button('Quiet this session').disabled,true);assert.equal(f.review(),false);assert.equal(await f.confirm(),false);assert.equal(f.calls.length,1);
 f.hook=body=>dto(body.operation);await f.click('Check Initiative');assert.match(f.text,/previous attention change remains unconfirmed/);assert.equal(f.button('Quiet this session').disabled,true);assert.equal(f.calls.filter(c=>c.body.operation==='temporaryMode').length,1);
});
test('scope/currentness, original method identity and finite administration expiry stay mandatory',async t=>{
 for(const changed of ['acting','relationship','expired','missingDeadline','roomMethod','projectionMethod','controller','hidden','covered','detached'])await t.test(changed,async t=>{
  const f=fixture();t.after(()=>f.view.dispose());if(changed==='acting')f.owner.effectiveUserId=id(9);if(changed==='relationship')f.owner.relationship.status='inactive';if(changed==='expired')f.owner.binding.session.adminExpiresAt='2000-01-01T00:00:00Z';if(changed==='missingDeadline')delete f.owner.binding.session.adminExpiresAt;if(changed==='roomMethod')f.room.suspendInitiativeForScope=async()=>true;if(changed==='projectionMethod')f.owner.projection.readBindingMetadata=()=>({});if(changed==='controller')f.window.lifestreamUserContext={};if(changed==='hidden')f.document.hidden=true;if(changed==='covered')f.document.documentElement.dataset.audienceProtected='true';if(changed==='detached')f.anchor.remove();assert.equal(f.view.available(),false);assert.equal(f.review(),false);assert.equal(await f.click('Check Initiative'),false);assert.equal(f.calls.length,0);
 });
});
test('explicit persistent-owner null deadline remains subordinate to every private/current owner guard',async t=>{
 const f=fixture();t.after(()=>f.view.dispose());f.owner.binding.session.adminExpiresAt=null;assert.equal(f.view.available(),true);assert.equal(await f.click('Check Initiative'),true);f.document.documentElement.dataset.audienceProtected='true';assert.equal(f.view.available(),false);assert.equal(f.review(),false);
});
test('same-owner duplicate confirm is withheld while the first operation is pending',async t=>{
 const f=fixture();t.after(()=>f.view.dispose());const gate=held();f.hook=()=>gate.promise;f.review();const pending=f.confirm();await tick();assert.equal(await f.confirm(),false);assert.equal(f.calls.length,1);gate.resolve(dto('temporaryMode'));assert.equal(await pending,true);assert.equal(f.calls.length,1);
});


test('bounded original-output wait cannot dispatch a late temporary command after deadline',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture();t.after(()=>f.view.dispose());const gate=held();f.stopHook=()=>gate.promise;f.review();const pending=f.confirm();await tick();t.mock.timers.tick(6000);assert.equal(await pending,false);gate.resolve(true);await tick();assert.equal(f.calls.length,0);assert.doesNotMatch(f.text,/Quiet confirmed/);
});
test('temporary-mode timeout aborts its original request and withholds late success without retry',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture();t.after(()=>f.view.dispose());const gate=held();f.hook=()=>gate.promise;f.review();const pending=f.confirm();await tick();assert.equal(f.calls.length,1);t.mock.timers.tick(6000);assert.equal(await pending,false);assert.equal(f.calls[0].options.signal.aborted,true);gate.resolve(dto('temporaryMode'));await tick();assert.match(f.text,/unconfirmed/);assert.doesNotMatch(f.text,/Quiet confirmed/);assert.equal(f.calls.length,1);
});


test('real draft coordinator can discard an unsent attention review while its background is inert',async t=>{
 const f=fixture({realCoordinator:true});t.after(()=>{f.view.dispose();f.coordinator.dispose();});f.review();let navigated=false;
 const pending=f.coordinator.requestNavigation({from:'settings',to:'conversation',proceed:()=>{navigated=true;}});
 assert.equal(f.anchor.inert,true);const discard=f.document.body.find('button').find(b=>b.dataset.settingsDraftAction==='discard');assert.ok(discard);discard.dispatchEvent(new Event('click'));await tick();assert.equal(await pending,true);assert.equal(navigated,true);assert.equal(f.anchor.inert,false);assert.equal(f.calls.length,0);assert.equal(f.registered.isDirty(),false);
});
test('privacy invalidation dismisses the real draft decision and cannot navigate an old intent',async t=>{
 const f=fixture({realCoordinator:true});t.after(()=>{f.view.dispose();f.coordinator.dispose();});f.review();let navigated=false;const pending=f.coordinator.requestNavigation({from:'settings',to:'conversation',proceed:()=>{navigated=true;}});f.document.documentElement.dataset.audienceProtected='true';f.window.dispatchEvent(new Event('lifestream-audience'));assert.equal(await pending,false);assert.equal(navigated,false);assert.equal(f.anchor.inert,false);assert.equal(f.calls.length,0);
});
test('unconfirmed remote result blocks retry without trapping navigation as an unsaved edit',async t=>{
 const f=fixture({realCoordinator:true});t.after(()=>{f.view.dispose();f.coordinator.dispose();});f.hook=()=>{throw Error('synthetic disconnect');};f.review();await f.confirm();let navigated=false;assert.equal(await f.coordinator.requestNavigation({from:'settings',to:'conversation',proceed:()=>{navigated=true;}}),true);assert.equal(navigated,true);assert.match(f.text,/unconfirmed/);assert.equal(f.review(),false);assert.equal(f.calls.length,1);
});


test('valid active parent without an Initiative extension is inspectable without inventing an Off policy',async t=>{
 const f=fixture();t.after(()=>f.view.dispose());const parent={configurationId:id(8),relationshipId:id(7),revision:2,status:'active',extensions:{}};assert.equal(projectExtension('initiative',parent,{assistantId:id(3),userId:id(1),relationshipId:id(7)}),undefined);f.hook=body=>({...dto(body.operation),activeConfigurationId:parent.configurationId,records:projectedRecords([parent])});assert.equal(await f.click('Check Initiative'),true);assert.match(f.text,/No active Initiative configuration is reported/);assert.match(f.text,/Temporary attention is not included/);assert.doesNotMatch(f.text,/level: 0|could not be checked/);assert.equal(f.calls.length,1);assert.equal(f.calls[0].body.operation,'inspect');assert.deepEqual(f.order,['inspect']);
});
test('historical Initiative extensions do not become current when the active parent has none',async t=>{
 for(const lifecycle of ['draft','superseded'])await t.test(lifecycle,async t=>{const f=fixture();t.after(()=>f.view.dispose());f.hook=()=>{const active={configurationId:id(8),relationshipId:id(7),revision:3,status:'active',extensions:{}},historical={configurationId:id(9),relationshipId:id(7),revision:2,status:lifecycle,extensions:{initiative:{proactiveness:3}}};return {...dto(),activeConfigurationId:active.configurationId,records:projectedRecords([historical,active])};};assert.equal(await f.click('Check Initiative'),true);assert.match(f.text,/No active Initiative configuration is reported/);assert.doesNotMatch(f.text,/level: 3/);});
});
test('no active parent also permits scoped historical extension metadata without selecting it',async t=>{
 const f=fixture();t.after(()=>f.view.dispose());f.hook=()=>{const value=dto();value.activeConfigurationId=null;value.records[0].lifecycle='superseded';return value;};assert.equal(await f.click('Check Initiative'),true);assert.match(f.text,/No active Initiative configuration is reported/);
});
test('malformed parent IDs and conflicting or duplicate Initiative records still fail closed',async t=>{
 for(const kind of ['missingParent','malformedParent','wrongActive','nullActive','selectedDraft','selectedSuperseded','duplicate','badLifecycle','badRevision','badLevel','foreign'])await t.test(kind,async t=>{
  const f=fixture();t.after(()=>f.view.dispose());f.hook=()=>{const value=dto();if(kind==='missingParent')delete value.activeConfigurationId;if(kind==='malformedParent')value.activeConfigurationId='not-an-id';if(kind==='wrongActive')value.activeConfigurationId=id(9);if(kind==='nullActive')value.activeConfigurationId=null;if(kind==='selectedDraft')value.records[0].lifecycle='draft';if(kind==='selectedSuperseded')value.records[0].lifecycle='superseded';if(kind==='duplicate')value.records.push({...value.records[0]});if(kind==='badLifecycle')value.records[0].lifecycle='unknown';if(kind==='badRevision')value.records[0].revision=0;if(kind==='badLevel')value.records[0].proactiveness=12;if(kind==='foreign')value.records[0].userId=id(99);return value;};
  assert.equal(await f.click('Check Initiative'),false);assert.match(f.text,/could not be checked/);assert.doesNotMatch(f.text,/Saved Initiative level|No active Initiative configuration is reported/);
 });
});


test('ambiguous Quiet and Clear remain withheld across close, hidden, authority renewal and remount',async t=>{
 for(const mode of ['quiet','clear'])for(const lifecycle of ['close','hidden','audience','contextEvent','renewal','remount'])await t.test(mode+':'+lifecycle,async t=>{
  const f=fixture();let view=f.view;t.after(()=>view.dispose());f.hook=()=>{throw Error('ambiguous transport');};assert.equal(f.click(mode==='quiet'?'Quiet this session':'Clear temporary attention'),true);assert.equal(await f.confirm(),false);assert.match(f.text,/unconfirmed/);
  if(lifecycle==='close')view.invalidate();
  if(lifecycle==='hidden'){f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));f.document.hidden=false;}
  if(lifecycle==='audience'){f.document.documentElement.dataset.audienceProtected='true';f.window.dispatchEvent(new Event('lifestream-audience'));f.document.documentElement.dataset.audienceProtected='false';}
  if(lifecycle==='contextEvent')f.window.dispatchEvent(new Event('lifestream-user-context'));
  if(lifecycle==='renewal'){f.owner.epoch++;f.owner.contextRef=id(90);f.owner.sessionRevision++;f.window.dispatchEvent(new Event('lifestream-user-context'));}
  if(lifecycle==='remount'){view.dispose();view=f.install();}
  assert.equal(view.open(),true);assert.match(f.text,/unconfirmed/);for(const label of ['Quiet this session','Clear temporary attention']){assert.equal(f.button(label).disabled,true);assert.equal(f.click(label),false);}assert.equal(await f.confirm(),false);
  f.hook=body=>dto(body.operation);assert.equal(await f.click('Check Initiative'),true);assert.match(f.text,/unconfirmed/);assert.equal(f.review(),false);assert.equal(f.calls.filter(c=>c.body.operation==='temporaryMode').length,1);
 });
});
test('retiring a dispatched mutation preserves uncertainty before a late success or failure',async t=>{
 for(const settlement of ['success','failure'])await t.test(settlement,async t=>{
  const f=fixture();t.after(()=>f.view.dispose());const gate=held();f.hook=()=>gate.promise;f.review();const pending=f.confirm();await tick();assert.equal(f.calls.length,1);f.view.invalidate();assert.equal(f.calls[0].options.signal.aborted,true);assert.equal(f.view.open(),true);assert.equal(f.review(),false);assert.equal(f.click('Clear temporary attention'),false);
  if(settlement==='success')gate.resolve(dto('temporaryMode'));else gate.reject(Error('late failure'));assert.equal(await pending,false);assert.doesNotMatch(f.text,/Quiet confirmed/);assert.match(f.text,/unconfirmed/);assert.equal(f.review(),false);assert.equal(f.calls.length,1);
 });
});
test('ambiguity remains tied to its original relationship and survives leaving and returning',async t=>{
 const f=fixture();t.after(()=>f.view.dispose());f.hook=()=>{throw Error('ambiguous transport');};f.review();await f.confirm();const original=f.owner.relationship;f.owner.relationship={...original,id:id(90)};f.view.invalidate();assert.equal(f.review(),true);f.click('Keep current attention');f.owner.relationship=original;f.view.invalidate();assert.equal(f.review(),false);assert.equal(f.click('Clear temporary attention'),false);assert.equal(f.calls.length,1);
});

test('only an undispatched command or a confirmed processing marker permits another review',async t=>{
 for(const phase of ['output','request'])await t.test(phase,async t=>{
  const f=fixture();t.after(()=>f.view.dispose());if(phase==='output')f.stopHook=()=>false;else f.hook=()=>{throw Object.assign(Error('original refused request'),{status:403});};f.review();assert.equal(await f.confirm(),false);f.view.invalidate();
  assert.equal(f.calls.length,phase==='request'?1:0);
  if(phase==='request'){
   // HTTP 403 on a later attempt is not proof a previous write never committed.
   assert.equal(f.review(),false);
   f.hook=body=>({...body,schemaVersion:'1.0.0',relationshipId:f.owner.relationship.id,state:'recorded',currentMode:'clear',endsAt:null,mutationDispatched:false});
   assert.equal(await f.click('Reconcile attention'),true);
   assert.equal(f.calls.length,2);
   assert.equal(f.calls[1].body.idempotencyKey,f.calls[0].body.idempotencyKey);
  }
  assert.equal(f.review(),true);
 });
});
