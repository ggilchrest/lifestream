import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import {installDailyLearningPolicy} from '../owners/learning-policy.js';
import {createSettingsDraftCoordinator} from '../owners/settings-draft.js';
import {admitUnifiedDesktopProducer,unifiedDesktopConsumerPins as pins} from '../owners/unified-desktop-contracts.js';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const held=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
// Evaluate the complete original API/helper bodies. Only module declarations
// are relocated; unused shell bookmark helpers are not invoked by this port.
const transportSource=readFileSync(new URL('../owners/workspace-context.js',import.meta.url),'utf8');
const transportContext=createContext({admitUnifiedDesktopProducer,JSON,Error,Date,Number,globalThis});
runInContext(transportSource.replace(/^import .*;$/gm,'').replace(/export /g,''),transportContext);
const createContextBoundApi=transportContext.createContextBoundApi;
const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
const topics=JSON.parse(readFileSync(new URL('../../../packages/contracts/src/schemas/experiential-learning.schema.json',import.meta.url),'utf8')).$defs.Topics.required;
const savedTopics=Object.fromEntries(topics.map((topic,i)=>[topic,['ordinary','invitationRequired','disallowed'][i%3]]));
const dto=(enabled=false,frozen=false,{revision=7,configurationRevision=2,epoch=4,map=savedTopics,scope={principalId:id(1),assistantId:id(3),relationshipId:id(7)}}={})=>({schemaVersion:'1.0.0',state:{recordType:'experienceState',schemaVersion:'1.0.0',scope,revision,epoch,configuration:{recordType:'configuration',revision:configurationRevision,enabled,frozen,retention:'sourceBound',processingPolicyRevision:9,topicPolicies:{...map}}}});
function fixture({realCoordinator=false}={}){
 const document=new EventTarget(),window=new EventTarget();document.hidden=false;document.documentElement={dataset:{audienceProtected:'false'}};
 class Element extends EventTarget{
  constructor(tag){super();this.tagName=tag;this.children=[];this.hidden=false;this.disabled=false;this.inert=false;this.text='';this.attributes={};this.dataset={};this.ownerDocument=document;}
  get isConnected(){return this===document.body||!!this.parent?.isConnected;}
  append(...nodes){for(const n of nodes){n.remove();n.parent=this;this.children.push(n);}}
  replaceChildren(...nodes){for(const n of this.children)n.parent=null;this.children=[];this.append(...nodes);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}
  set textContent(value){this.text=String(value);this.replaceChildren();}
  get textContent(){return this.text+this.children.map(n=>n.textContent).join(' ');}
  setAttribute(name,value){this.attributes[name]=String(value);}
  closest(){for(let n=this;n;n=n.parent)if(n.hidden||n.inert)return n;return null;}
  find(tag){return this.children.flatMap(n=>[...(n.tagName===tag?[n]:[]),...n.find(tag)]);}
  focus(){document.activeElement=this;}
  scrollIntoView(){this.scrolled=true;}
  getClientRects(){return this.isConnected?[{}]:[];}
  showModal(){this.open=true;}
 }
 document.createElement=tag=>new Element(tag);document.body=new Element('body');const anchor=document.createElement('div');document.body.append(anchor);
 const controller={read(){},readScopeState(){}},projection={readBindingMetadata(){}},session={principalId:id(1),sessionId:id(2),owner:true,csrfToken:'SYNTHETIC-ONLY',adminExpiresAt:'2099-01-01T00:00:00Z'};
 window.lifestreamAuth={mode:'local-password',session};window.lifestreamUserContext=controller;window.lifestreamShellScope=projection;
 const owner={binding:{controller,session,envelope:{}},projection,principalId:id(1),sessionId:id(2),effectiveUserId:id(1),assistantId:id(3),profileId:id(4),profileRevision:1,endpointId:id(5),endpointRevision:1,sessionRevision:1,contextRef:id(6),contextGeneration:1,authorityRevision:1,epoch:0,relationship:{id:id(7),userId:id(1),status:'active',revision:1}};
 let captureCalls=0,live=true,value=dto(),hook=null,registered,unregistered=false;const calls=[];
 const coordinator=realCoordinator?createSettingsDraftCoordinator({document,window}):{register(o){registered=o;return()=>{unregistered=true;};}};
 const view=installDailyLearningPolicy({anchor,document,window,authentication:window.lifestreamAuth,controller,projection,draftCoordinator:coordinator,capture:()=>{captureCalls++;return owner;},isCurrentOwner:()=>live,api:async(path,options)=>{calls.push({path,options});if(hook)return hook(path,options);if(options.method==='POST'){const b=JSON.parse(options.body);value=dto(b.enabled,b.frozen,{revision:b.expectedRevision+1,configurationRevision:value.state.configuration.revision+1,epoch:value.state.epoch+1,map:b.topicPolicies});}return value;}});
 const f={view,anchor,document,window,owner,calls,coordinator,get captureCalls(){return captureCalls;},get registered(){return registered;},get unregistered(){return unregistered;},get value(){return value;},set value(v){value=v;},set live(v){live=v;},set hook(v){hook=v;},get input(){return anchor.find('input')[0];},get frozen(){return anchor.find('input')[1];},button(label){const n=anchor.find('button').find(n=>n.textContent===label);assert.ok(n,label);return n;},get text(){return anchor.textContent;},change(value){this.input.checked=value;this.input.onchange();},changeFrozen(value){this.frozen.checked=value;this.frozen.onchange();},check(){return this.button('Check current learning policy').onclick();},review(){return this.button('Review learning policy change').onclick();},confirm(){return this.button('Apply reviewed learning policy').onclick();},dispose(){view.dispose();if(realCoordinator)coordinator.dispose();}};
 return f;
}

test('unknown learning is distinct from Off/Frozen; mounting/opening never requests policy',async t=>{
 const f=fixture();t.after(()=>f.dispose());assert.equal(f.view.open(),true);assert.equal(f.calls.length,0);assert.equal(f.input.checked,false);assert.equal(f.frozen.checked,false);assert.equal(f.input.disabled,true);assert.equal(f.frozen.disabled,true);assert.match(f.text,/has not been checked/);assert.equal(f.review(),false);assert.equal(await f.confirm(),false);assert.equal(f.registered.destination,'settings');assert.equal(f.registered.save,undefined);
 await f.check();assert.equal(f.calls.length,1);assert.match(f.text,/Saved learning: off/);assert.match(f.text,/Checking may reconcile/);assert.equal(f.input.disabled,false);assert.equal(f.frozen.disabled,false);assert.equal(f.review(),false);
});
test('explicit inspection admits only owned bounded configuration, never inspection prose or topic defaults',async t=>{
 const f=fixture();t.after(()=>f.dispose());const value=dto(true,true);Object.defineProperties(value,{jobs:{get(){throw Error('jobs read');}},lineage:{get(){throw Error('lineage read');}}});Object.defineProperties(value.state,{items:{get(){throw Error('items read');}},imprints:{get(){throw Error('imprints read');}}});f.value=value;
 assert.equal(await f.check(),true);assert.equal(f.input.checked,true);assert.equal(f.frozen.checked,true);assert.match(f.text,/Saved learning: frozen/);assert.equal(f.calls[0].path,'/api/admin/v1/assistants/'+id(3)+'/relationships/'+id(7)+'/experience/v1');assert.equal(f.calls[0].options.method,'GET');assert.equal(f.calls[0].options.body,undefined);
});
test('enable/freeze/unfreeze/disable are explicit reviewed configure CAS with all ten siblings unchanged',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);assert.equal(f.review(),true);assert.match(f.text,/cancels unfinished reflection work/);assert.match(f.text,/bounded background reflection/);assert.match(f.text,/does not delete retained learning/);assert.equal(f.calls.length,1);assert.equal(await f.confirm(),true);
 assert.deepEqual(JSON.parse(f.calls[1].options.body),{schemaVersion:'1.0.0',operation:'configure',expectedRevision:7,enabled:true,frozen:false,retention:'sourceBound',topicPolicies:savedTopics});assert.equal(Object.keys(JSON.parse(f.calls[1].options.body).topicPolicies).length,10);assert.match(f.text,/Saved learning: enabled/);
 f.changeFrozen(true);f.review();assert.match(f.text,/Freezing pauses background learning and its use in conversation/);f.button('Keep editing').onclick();assert.equal(await f.confirm(),false);assert.equal(f.calls.length,2);f.review();assert.equal(await f.confirm(),true);assert.match(f.text,/Saved learning: frozen/);
 f.changeFrozen(false);f.review();assert.equal(await f.confirm(),true);f.change(false);f.review();assert.equal(await f.confirm(),true);assert.match(f.text,/Saved learning: off/);assert.equal(f.calls.length,5);
 for(const call of f.calls.filter(c=>c.options.method==='POST')){const body=JSON.parse(call.options.body);assert.equal(body.operation,'configure');assert.deepEqual(body.topicPolicies,savedTopics);assert.equal(body.retention,'sourceBound');}assert.ok(f.calls.every(c=>!c.path.includes('/memory')));
});
test('no-op and a changed choice after review cannot cancel jobs or submit stale review',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.check();assert.equal(f.review(),false);f.change(true);f.review();f.change(false);assert.equal(await f.confirm(),false);f.changeFrozen(true);f.review();f.changeFrozen(false);assert.equal(await f.confirm(),false);assert.equal(f.calls.length,1);
});
test('all ten topic keys and actual schema revision ceiling are required before editing',async t=>{
 const changes=[v=>delete v.state.configuration.topicPolicies.health,v=>v.state.configuration.topicPolicies.extra='ordinary',v=>v.state.configuration.topicPolicies.games='custom',v=>v.state.revision=2147483648,v=>v.state.configuration.revision=-1,v=>v.state.epoch=1.5,v=>v.state.configuration.processingPolicyRevision=2147483648,v=>v.state.scope.principalId=id(99),v=>v.state.scope.extra=true,v=>v.state.configuration.retention='forever',v=>v.state.configuration.frozen='false',v=>v.schemaVersion='2'];
 for(const change of changes){const f=fixture();t.after(()=>f.dispose());change(f.value);assert.equal(await f.check(),false);assert.equal(f.input.disabled,true);assert.equal(f.frozen.disabled,true);assert.equal(f.review(),false);assert.equal(f.calls.length,1);}
 for(const field of ['revision','epoch','configurationRevision']){const f=fixture();t.after(()=>f.dispose());f.value=dto(false,false,{[field]:2147483647});assert.equal(await f.check(),true);f.change(true);assert.equal(f.review(),false);assert.equal(await f.confirm(),false);assert.equal(f.calls.length,1);}
});
test('matching confirmed response may include further original reconciliation advances, never regression or changed siblings',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);f.review();f.hook=()=>dto(true,false,{revision:12,configurationRevision:4,epoch:7});assert.equal(await f.confirm(),true);assert.match(f.text,/Your change is confirmed/);
 for(const response of [dto(false),dto(true,true),dto(true,false,{revision:7}),dto(true,false,{configurationRevision:2}),dto(true,false,{epoch:4}),dto(true,false,{map:{...savedTopics,health:'disallowed'}})]){const g=fixture();t.after(()=>g.dispose());await g.check();g.change(true);g.review();g.hook=()=>response;assert.equal(await g.confirm(),false);assert.match(g.text,/result of this policy change is unknown/);assert.equal(g.review(),false);assert.equal(g.calls.length,2);}
});
test('409 and dispatched unknown require explicit new inspection and renewed review, never implicit requests',async t=>{
 for(const status of [409,undefined,403]){const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);f.review();f.hook=()=>{throw Object.assign(Error('server secret'),{status});};assert.equal(await f.confirm(),false);assert.equal(f.review(),false);assert.equal(await f.confirm(),false);assert.equal(f.calls.length,2);assert.doesNotMatch(f.text,/server secret/);f.hook=null;f.value=dto(false,false,{revision:19,configurationRevision:8,epoch:9});assert.equal(await f.check(),true);assert.equal(f.input.checked,true);f.review();assert.equal(await f.confirm(),true);assert.equal(JSON.parse(f.calls[3].options.body).expectedRevision,19);assert.equal(f.calls.length,4);}
});
test('failed explicit inspection cannot turn unknown into Off or reactivate a dirty previous revision',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);f.hook=()=>{throw Error('sensitive path');};assert.equal(await f.check(),false);assert.equal(f.input.checked,true);assert.equal(f.review(),false);assert.equal(await f.confirm(),false);assert.doesNotMatch(f.text,/sensitive path/);assert.equal(f.calls.length,2);
});
test('all original source events synchronously retire pending GET and review without changing durable consent',async t=>{
 for(const name of ['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience']){const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);f.review();const h=held();f.hook=()=>h.promise;const old=f.check();await settle();f.window.dispatchEvent(new Event(name));assert.equal(f.calls[1].options.signal.aborted,true);h.resolve(dto(true,true));assert.equal(await old,false);assert.equal(f.input.checked,false);assert.equal(f.frozen.checked,false);assert.equal(f.input.disabled,true);assert.equal(f.calls.length,2);assert.ok(f.calls.every(c=>c.options.method==='GET'));}
});
test('constructor methods/auth owners are fenced before capture; original scalar owner changes fence late replies',async t=>{
 for(const change of [f=>f.owner.binding.controller.read=()=>{},f=>f.owner.binding.controller.readScopeState=()=>{},f=>f.owner.projection.readBindingMetadata=()=>{},f=>f.window.lifestreamAuth={},f=>f.window.lifestreamUserContext={},f=>f.window.lifestreamShellScope={}]){const f=fixture();t.after(()=>f.dispose());const captured=f.captureCalls;change(f);assert.equal(await f.check(),false);assert.equal(f.captureCalls,captured);assert.equal(f.calls.length,0);}
 for(const change of [f=>f.owner.profileRevision++,f=>f.owner.endpointRevision++,f=>f.owner.sessionRevision++,f=>f.owner.authorityRevision++,f=>f.owner.contextGeneration++,f=>f.owner.relationship.id=id(99),f=>f.owner.relationship.status='skipped',f=>f.owner.binding.envelope={},f=>f.owner.binding.session={}]){const f=fixture();t.after(()=>f.dispose());const h=held();f.hook=()=>h.promise;const pending=f.check();await settle();change(f);h.resolve(dto(true,true));assert.equal(await pending,false);assert.equal(f.input.checked,false);assert.equal(f.frozen.checked,false);assert.equal(f.calls.length,1);}
});
test('unknown or conflicted same-dialog Discard cannot revive a previous CAS revision',async t=>{
 for(const status of [409,undefined]){const f=fixture({realCoordinator:true});t.after(()=>f.dispose());await f.check();f.change(true);f.review();f.hook=()=>{throw Object.assign(Error('synthetic'),{status});};await f.confirm();let navigated=0;const nav=f.coordinator.requestNavigation({from:'settings',to:'session',proceed:()=>navigated++});f.document.body.find('dialog')[0].find('button').find(b=>b.dataset.settingsDraftAction==='discard').dispatchEvent(new Event('click'));assert.equal(await nav,true);assert.equal(navigated,1);assert.equal(f.view.open(),true);assert.equal(f.input.disabled,true);f.change(true);assert.equal(f.review(),false);assert.equal(await f.confirm(),false);assert.equal(f.calls.length,2);}
});
test('real coordinator keeps editing under inert isolation and privacy dismisses its pending dialog',async t=>{
 const f=fixture({realCoordinator:true});t.after(()=>f.dispose());await f.check();f.changeFrozen(true);let proceeded=0;const nav=f.coordinator.requestNavigation({from:'settings',to:'conversation',proceed:()=>proceeded++});assert.equal(f.anchor.inert,true);assert.equal(f.view.isDirty(),true);assert.equal(await f.check(),false);f.document.documentElement.dataset.audienceProtected='true';f.window.dispatchEvent(new Event('lifestream-audience'));assert.equal(await nav,false);assert.equal(proceeded,0);assert.equal(f.anchor.inert,false);assert.equal(f.document.body.find('dialog').length,0);assert.equal(f.calls.length,1);assert.equal(f.input.checked,false);assert.equal(f.frozen.checked,false);
});
test('ordinary Auth stays current after actual original API administrative-expiry403',async t=>{
 const f=fixture();t.after(()=>f.dispose());let expired=0,protectedCount=0;
 const authentication={mode:'local-password',ready:Promise.resolve(),session:{principalId:id(1),sessionId:id(2),csrfToken:'synthetic-csrf'}};
 const envelope={producerPin:pins['effective-subject'],contextRef:id(6),context:{schemaVersion:'1.0.0',actorId:id(1),effectiveUserId:id(1),authenticatedSessionId:id(2),installationId:id(8),authorityRevision:1,generation:1,issuedAt:'2026-10-17T00:00:00Z'}};
 const original=authentication.session;f.hook=createContextBoundApi({authentication:()=>authentication,context:()=>envelope,onExpired:()=>expired++,onScopeRejected:()=>protectedCount++,fetch:async()=>({ok:false,status:403,json:async()=>({code:'administration_freshness_required'})})});assert.equal(await f.check(),false);assert.equal(expired,0);assert.equal(protectedCount,0);assert.equal(authentication.session,original);assert.equal(f.input.disabled,true);assert.equal(f.calls.length,1);
});
test('expiry, six-second dispatch deadline and disposal fence stale outcomes without auto requests',async t=>{
 t.mock.timers.enable({apis:['Date','setTimeout'],now:1000000});const f=fixture();t.after(()=>f.dispose());f.owner.binding.session.adminExpiresAt=new Date(Date.now()+100).toISOString();await f.check();f.change(true);f.review();const h=held();f.hook=()=>h.promise;const pending=f.confirm();await settle();t.mock.timers.tick(101);h.resolve(dto(true));assert.equal(await pending,false);assert.equal(f.calls[1].options.signal.aborted,true);assert.equal(f.input.checked,false);assert.equal(f.document.documentElement.dataset.audienceProtected,'false');
 const g=fixture();await g.check();g.changeFrozen(true);g.review();const heldSave=held();g.hook=()=>heldSave.promise;const save=g.confirm();await settle();t.mock.timers.tick(6001);assert.equal(await save,false);assert.match(g.text,/result of this policy change is unknown/);assert.equal(g.calls[1].options.signal.aborted,true);assert.equal(g.review(),false);assert.equal(g.calls.length,2);g.dispose();heldSave.resolve(dto(false,true));await settle();assert.equal(g.anchor.children.length,0);assert.equal(await g.view.refresh(),false);
});
test('old dispatched result cannot overwrite or clear a replacement owner’s successful check',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.check();f.change(true);f.review();const h=held();f.hook=()=>h.promise;const old=f.confirm();await settle();f.window.dispatchEvent(new Event('lifestream-user-context'));f.hook=null;f.value=dto(false,true,{revision:20});await f.check();h.resolve(dto(true));assert.equal(await old,false);assert.equal(f.input.checked,false);assert.equal(f.frozen.checked,true);assert.match(f.text,/Saved learning: off/);assert.equal(f.calls.length,3);
});

test('selected original configure/change bodies use state CAS and advance config/epoch without resetting retained state',()=>{
 const source=readFileSync(new URL('../../../packages/storage-sqlite/src/experience.ts',import.meta.url),'utf8');
 const configureLine=source.split('\n').find(line=>line.trim().startsWith('configure(scope:ExperienceScope,'));
 const changeLine=source.split('\n').find(line=>line.trim().startsWith('private change(scope:ExperienceScope,'));
 assert.ok(configureLine&&changeLine);
 const configured=configureLine.slice(configureLine.indexOf('{assert(')+1,-1),changed=changeLine.slice(changeLine.indexOf(':State{')+7,-1);
 // Exact original method bodies; declared transaction/read/save/ledger ports
 // make this an inert source-contract proof, not SQLite or HTTP acceptance.
 const assertOriginal=(condition,reason)=>assert.ok(condition,reason);
 const configure=new Function('scope','expected','input','policy','assert',configured);
 const change=new Function('scope','expected','fn','assert',changed);
 let state={...dto().state,items:[{syntheticRetained:true}],imprints:[{dimension:'attentionGardening',value:0}]},cancelled=0,history=0;
 const port={database:{transaction:fn=>fn()},read:()=>structuredClone(state),save:next=>{state=next;},cancelJobs:(_scope,reason)=>{assert.equal(reason,'policy_changed');cancelled++;},history:()=>history++};
 port.change=(scope,expected,fn)=>change.call(port,scope,expected,fn,assertOriginal);
 const input={enabled:true,frozen:true,retention:'sourceBound',topicPolicies:{...savedTopics}};
 assert.throws(()=>configure.call(port,{},2,input,{allowed:true,revision:1,dimensions:{}},assertOriginal),/experience_revision_conflict/);
 configure.call(port,{},7,input,{allowed:true,revision:1,dimensions:{}},assertOriginal);
 assert.equal(state.revision,8);assert.equal(state.configuration.revision,3);assert.equal(state.epoch,5);assert.equal(cancelled,1);assert.equal(history,1);assert.deepEqual(state.items,[{syntheticRetained:true}]);assert.equal(state.configuration.frozen,true);assert.deepEqual(state.configuration.topicPolicies,savedTopics);
 const host=readFileSync(new URL('../../server/src/index.ts',import.meta.url),'utf8');
 assert.match(host,/this\.experience\.reconcile\(scope\);const expected=Number\(body!\.expectedRevision\)/);
 assert.match(host,/this\.invalidateRuntimeInputs\(\);\s*\}catch[\s\S]*?const inspected=this\.experience\.inspect\(scope\)/);
});
