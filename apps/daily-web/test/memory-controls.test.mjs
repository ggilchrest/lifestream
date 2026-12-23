import test from 'node:test';
import assert from 'node:assert/strict';
import {createSettingsDraftCoordinator} from '../owners/settings-draft.js';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import {admitUnifiedDesktopProducer,unifiedDesktopConsumerPins as pins} from '../owners/unified-desktop-contracts.js';
import {installDailyMemoryControls} from '../owners/memory-controls.js';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve();};
const held=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
function fixture({realCoordinator=false}={}){
 const document=new EventTarget(),window=new EventTarget();document.hidden=false;document.documentElement={dataset:{audienceProtected:'false'}};
 class Element extends EventTarget{
  constructor(tag){super();this.tagName=tag;this.children=[];this.hidden=false;this.disabled=false;this.inert=false;this.text='';this.attributes={};this.dataset={};this.ownerDocument=document;this.value='';}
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
  getClientRects(){return this.isConnected?[{}]:[];}
  showModal(){this.open=true;}
 }
 document.createElement=tag=>new Element(tag);document.body=new Element('body');const anchor=document.createElement('div');document.body.append(anchor);
 const controller={read(){},readScopeState(){}},projection={readBindingMetadata(){}},session={principalId:id(1),sessionId:id(2),owner:true,adminExpiresAt:'2099-01-01T00:00:00Z'};
 const auth={mode:'local-password',session};window.lifestreamAuth=auth;window.lifestreamUserContext=controller;window.lifestreamShellScope=projection;let generated=900;window.crypto={randomUUID:()=>id(generated++)};
 const owner={binding:{controller,session,envelope:{}},projection,principalId:id(1),sessionId:id(2),effectiveUserId:id(1),assistantId:id(3),profileId:id(4),profileRevision:1,endpointId:id(5),endpointRevision:1,sessionRevision:1,contextRef:id(6),contextGeneration:1,authorityRevision:1,epoch:0,relationship:{id:id(7),userId:id(1),status:'active',revision:1}};
 let captureHook=null,inspected=0,live=true,hook=null,captured=0,registered=null,stored=[{id:id(10),assistantId:id(3),content:'Original owned memory',provenance:{actor:id(1),relationshipId:id(7)},lifecycle:{status:'active',revision:1},createdAt:'2026-01-01T00:00:00Z'}],history=[],privacy={currency:'current',relationshipRevision:1,receipts:[]};const calls=[];
 const coordinator=realCoordinator?createSettingsDraftCoordinator({document,window}):{register(o){registered=o;return()=>{registered=null;};}};
 const api=async(path,options)=>{
  const call={path,method:options.method,body:options.body?JSON.parse(options.body):undefined,signal:options.signal};calls.push(call);if(hook){const result=await hook(call);if(result!==undefined)return result;}
  if(path.endsWith('/memories'))return {assistantId:id(3),memories:structuredClone(stored)};
  if(path.endsWith('/history'))return {assistantId:id(3),memoryId:id(10),history:structuredClone(history)};
  if(path.endsWith('/correction')){
   if(call.body.content){const e={assistantId:id(3),memoryId:id(10),revision:history.length+1,eventType:'correctionProposed',payload:{proposedContent:call.body.content,status:'needsReview',actor:id(1)},occurredAt:'2026-01-01T00:00:00Z'};history.push(e);return {event:structuredClone(e),applied:false,reviewRequired:true};}
   const parent=stored[0],proposal=history.filter(e=>e.eventType==='correctionProposed').at(-1);const m={...structuredClone(parent),id:id(11),content:proposal.payload.proposedContent,provenance:{...parent.provenance,correctionOf:parent.id,correctionProposalRevision:proposal.revision,sourceRevision:parent.lifecycle.revision},lifecycle:{status:'active',revision:1}};parent.lifecycle={status:'superseded',revision:2,supersededBy:m.id};stored.push(m);return {memory:m,applied:true,originalRetained:true};
  }
  if(path.endsWith('/preview'))return {effectsApplied:false,preview:{operationId:id(90),action:call.body.action,actor:id(1),assistantId:id(3),relationshipId:id(7),idempotencyKey:call.body.idempotencyKey,rootMemoryIds:[id(10)],rootRecordIds:[],rootProfileIds:[],memoryIds:[id(10)],recordIds:[],profileIds:[]}};
  if(path.endsWith('/privacy')&&options.method==='GET')return structuredClone(privacy);
  if(path.endsWith('/privacy')||path.endsWith('/retry'))return {receipt:{operationId:id(91),action:'forget-derived-information',status:'completed',retryRequired:false,artifacts:[{owner:'native-memory',id:id(10),disposition:'payloadRemoved'}]}};
  throw Error('Unexpected fixture route');
 };
 const view=installDailyMemoryControls({anchor,api,authentication:auth,controller,projection,capture:()=>{captured++;captureHook?.();return owner;},isCurrentOwner:()=>live,draftCoordinator:coordinator,onInspection:()=>{inspected++;},document,window,initialLibrary:{memories:stored}});
 const f={view,anchor,document,window,owner,auth,controller,projection,coordinator,calls,get inspected(){return inspected;},get registered(){return registered;},get captured(){return captured;},get records(){return stored;},set records(v){stored=v;},get history(){return history;},get privacy(){return privacy;},set hook(v){hook=v;},set captureHook(v){captureHook=v;},set live(v){live=v;},get text(){return anchor.textContent;},get input(){return anchor.find('textarea')[0];},button(label){const b=anchor.find('button').find(n=>n.textContent===label);assert.ok(b,label);return b;},click(label){const b=this.button(label);if(b.disabled)return false;return b.onclick();},check(){return this.click('Check current memory records');},select(){return this.click('Original owned memory');},edit(value='Corrected memory'){this.input.value=value;this.input.oninput();},confirm(){return this.click('Confirm reviewed step');},async propose(){await this.check();this.select();this.edit();this.click('Review correction proposal');await this.confirm();},async preview(){await this.check();this.select();this.click('Review forgetting this record');await this.confirm();},dispose(){view.dispose();if(realCoordinator)coordinator.dispose();}};
 return f;
}

test('mount is inert and unknown; initial Library never authorizes writes; explicit current inventory is bounded and native',async t=>{
 const f=fixture();t.after(()=>f.dispose());assert.equal(f.view.mounted,true);assert.equal(f.calls.length,0);assert.equal(f.inspected,0);assert.match(f.text,/not been checked/);assert.equal(f.registered.destination,'library');assert.equal(f.registered.save,undefined);assert.equal(await f.confirm(),false);assert.equal(await f.check(),true);assert.deepEqual(f.calls.map(c=>c.method),['GET','GET']);assert.equal(f.inspected,1);assert.equal(f.select(),true);
});
test('local proposal review and cancel send no POST; storing is durable then a separate exact history Apply creates replacement',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.check();f.select();f.edit('<b>Corrected memory</b>');assert.equal(f.click('Review correction proposal'),true);assert.match(f.text,/durable proposal/);await f.click('Cancel this review');assert.equal(f.calls.filter(c=>c.method==='POST').length,0);f.click('Review correction proposal');assert.equal(await f.confirm(),true);assert.deepEqual(f.calls.at(-1).body,{content:'<b>Corrected memory</b>'});assert.equal(f.records.length,1);assert.match(f.text,/stored durably/);assert.equal(await f.confirm(),false);
 await f.click('Review stored correction history');assert.match(f.text,/original.*retaining|retaining its content/);await f.click('Cancel this review');assert.match(f.text,/remains unapplied/);assert.equal(f.calls.filter(c=>c.method==='POST').length,1);await f.click('Review stored correction history');assert.equal(await f.confirm(),true);assert.deepEqual(f.calls.at(-1).body,{applyRevision:1,expectedRevision:1});assert.equal(f.records[0].content,'Original owned memory');assert.equal(f.records[0].lifecycle.status,'superseded');assert.match(f.text,/new record/);assert.match(f.text,/history are retained/);
});
test('Forget requires local review then exact preview and same target/revisions/key Apply; preview ID is never retry identity',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.preview();const p=f.calls.at(-1);assert.match(p.path,/privacy\/preview$/);assert.deepEqual(p.body.targets,[{kind:'memory',id:id(10),revision:1}]);assert.equal(p.body.expectedRevision,1);assert.match(f.text,/does not erase its parent/);assert.equal(await f.confirm(),true);assert.deepEqual(f.calls.at(-1).body,p.body);assert.doesNotMatch(JSON.stringify(f.calls.at(-1).body),new RegExp(id(90)));assert.match(f.text,/record of removal remains without its content/);
});
test('partial receipt remains reachable independently of failing Library inventory and explicit retry uses durable operation only',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.preview();f.hook=c=>c.path.endsWith('/privacy')&&c.method==='POST'?{receipt:{operationId:id(91),action:'forget-derived-information',status:'partial',retryRequired:true}}:undefined;await f.confirm();assert.match(f.text,/cleanup is partial/);assert.equal(f.click('Review correction proposal'),false);f.hook=c=>c.path.endsWith('/memories')?Promise.reject(Object.assign(Error(),{status:503})):undefined;assert.equal(await f.check(),false);assert.ok(f.button('Retry recorded cleanup '+id(91)));assert.equal(await f.click('Retry recorded cleanup '+id(91)),true);assert.deepEqual(f.calls.at(-1).body,{operationId:id(91)});assert.match(f.text,/cleanup completed/);
});
test('unknown proposal is never automatically repeated or replaced and exact history readback is needed',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.check();f.select();f.edit();f.click('Review correction proposal');f.hook=c=>c.path.endsWith('/correction')?Promise.reject(Error('synthetic transport')):undefined;assert.equal(await f.confirm(),false);assert.match(f.text,/unconfirmed/);assert.equal(await f.confirm(),false);f.click('Review correction proposal');assert.equal(f.calls.filter(c=>c.method==='POST').length,1);f.hook=null;await f.click('Review stored correction history');assert.equal(f.click('Review correction proposal'),false);assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
});
test('409 Apply can follow commit; UI never claims unchanged or reissues and direct cleanup remains available',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.propose();await f.click('Review stored correction history');f.hook=c=>c.body?.applyRevision?Promise.reject(Object.assign(Error(),{status:409})):undefined;assert.equal(await f.confirm(),false);assert.match(f.text,/conflict can follow a committed correction/);const n=f.calls.length;assert.equal(await f.confirm(),false);assert.equal(f.calls.length,n);assert.equal(await f.click('Check recorded cleanup'),true);
});
for(const scenario of ['foreign actor','foreign relationship','legacy','visual','game','removed'])test(scenario+' record is read-only and cannot create proposal or Forget preview',async t=>{
 const f=fixture();t.after(()=>f.dispose());const r=f.records[0];if(scenario==='foreign actor')r.provenance.actor=id(99);if(scenario==='foreign relationship')r.provenance.relationshipId=id(99);if(scenario==='legacy')delete r.provenance.relationshipId;if(scenario==='visual')r.provenance.visualEpisodeId=id(30);if(scenario==='game')r.provenance.gameEpisodeId=id(30);if(scenario==='removed')r.lifecycle.contentRemoved=true;await f.check();f.select();f.edit();assert.equal(f.click('Review correction proposal'),false);assert.equal(f.click('Review forgetting this record'),false);assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
});
for(const event of ['lifestream-audience','lifestream-auth','lifestream-user-context','lifestream-assistant','lifestream-session-context'])test(event+' retires pending original ownership and drops late reply without write',async t=>{
 const f=fixture();t.after(()=>f.dispose());const hold=held();f.hook=c=>c.path.endsWith('/memories')?hold.promise:undefined;const read=f.check();await Promise.resolve();f.window.dispatchEvent(new Event(event));hold.resolve({assistantId:id(3),memories:f.records});assert.equal(await read,false);assert.equal(f.calls.filter(c=>c.method==='POST').length,0);assert.match(f.text,/not been checked/);assert.equal(f.input.disabled,true);
});
for(const change of ['auth','reader','profile','context','expiry','visibility'])test(change+' cannot use an earlier reviewed owner',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.check();f.select();f.edit();f.click('Review correction proposal');if(change==='auth')f.window.lifestreamAuth={...f.auth};if(change==='reader')f.controller.read=()=>{};if(change==='profile')f.owner.profileRevision++;if(change==='context')f.owner.binding.envelope={};if(change==='expiry')f.auth.session.adminExpiresAt='2000-01-01T00:00:00Z';if(change==='visibility')f.document.hidden=true;assert.equal(await f.confirm(),false);assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
});
test('constructor method mismatch is refused before calling capture or HTTP',async t=>{
 const f=fixture();t.after(()=>f.dispose());const n=f.captured;f.controller.read=()=>{throw Error('replaced');};assert.equal(await f.check(),false);assert.equal(f.captured,n);assert.equal(f.calls.length,0);
});
test('malformed or foreign list, history, proposal, preview and receipt replies do not become a confirmed operation',async t=>{
 for(const kind of ['list','history','proposal','preview','receipt']){
  const f=fixture();try{
   if(kind==='list'){f.hook=c=>c.path.endsWith('/memories')?{assistantId:id(99),memories:f.records}:undefined;assert.equal(await f.check(),false);continue;}
   await f.check();f.select();
   if(kind==='history'){f.hook=c=>c.path.endsWith('/history')?{assistantId:id(99),memoryId:id(10),history:[]}:undefined;assert.equal(await f.click('Review stored correction history'),false);continue;}
   if(kind==='proposal'){f.edit();f.click('Review correction proposal');f.hook=c=>c.path.endsWith('/correction')?{event:{},applied:false,reviewRequired:true}:undefined;assert.equal(await f.confirm(),false);assert.match(f.text,/unconfirmed/);continue;}
   f.click('Review forgetting this record');if(kind==='preview'){f.hook=c=>c.path.endsWith('/preview')?{effectsApplied:false,preview:{}}:undefined;assert.equal(await f.confirm(),false);assert.equal(f.calls.filter(c=>c.path.endsWith('/privacy')&&c.method==='POST').length,0);continue;}
   await f.confirm();f.hook=c=>c.path.endsWith('/privacy')&&c.method==='POST'?{receipt:{operationId:id(91),action:'forget-derived-information',status:'completed',retryRequired:false,artifacts:[]}}:undefined;assert.equal(await f.confirm(),false);assert.match(f.text,/unconfirmed/);
  }finally{f.dispose();}
 }
});
test('hard privacy hides records and cancels a local review; disposal closes original listeners',async t=>{
 const f=fixture();await f.check();f.select();f.edit();f.click('Review correction proposal');f.document.documentElement.dataset.audienceProtected='true';f.window.dispatchEvent(new Event('lifestream-audience'));assert.doesNotMatch(f.text,/Original owned memory/);assert.equal(await f.confirm(),false);f.dispose();assert.equal(f.anchor.children.length,0);assert.equal(f.registered,null);
});

test('corrected-child Forget names earlier parent/proposal retention and displays actual preview IDs, never expands root',async t=>{
 const f=fixture();t.after(()=>f.dispose());f.records[0].provenance.correctionOf=id(50);await f.check();f.select();f.click('Review forgetting this record');assert.match(f.text,new RegExp(id(50)));assert.match(f.text,/proposal.*retain the same text/);await f.confirm();assert.match(f.text,/preview shows currently identified dependencies/);assert.match(f.text,/Memory IDs: /);assert.match(f.text,new RegExp(id(10)));assert.deepEqual(f.calls.at(-1).body.targets,[{kind:'memory',id:id(10),revision:1}]);
});
for(const kind of ['proposal','apply','forget'])test('real coordinator permits uncertain '+kind+' local discard but never enables a repeat write',async t=>{
 const f=fixture({realCoordinator:true});t.after(()=>f.dispose());await f.check();f.select();if(kind==='apply'){f.edit();f.click('Review correction proposal');await f.confirm();await f.click('Review stored correction history');}else if(kind==='proposal'){f.edit();f.click('Review correction proposal');}else{f.click('Review forgetting this record');await f.confirm();}
 f.hook=c=>c.method==='POST'?Promise.reject(Object.assign(Error(),{status:409})):undefined;await f.confirm();const posts=f.calls.filter(c=>c.method==='POST').length;let navigated=false;const navigation=f.coordinator.requestNavigation({from:'library',to:'other',proceed:()=>{navigated=true;}});const dialog=f.document.body.find('dialog')[0];assert.ok(dialog);const discard=dialog.find('button').find(b=>b.dataset.settingsDraftAction==='discard');discard.dispatchEvent(new Event('click'));await settle();assert.equal(await navigation,true);assert.equal(navigated,true);assert.equal(f.view.hasPendingChanges(),false);assert.equal(f.click('Review correction proposal'),false);assert.equal(await f.confirm(),false);assert.equal(f.calls.filter(c=>c.method==='POST').length,posts);
});
test('real coordinator privacy retirement closes dirty modal synchronously and never restores its local input',async t=>{
 const f=fixture({realCoordinator:true});t.after(()=>f.dispose());await f.check();f.select();f.edit();let navigated=false;const navigation=f.coordinator.requestNavigation({from:'library',to:'other',proceed:()=>{navigated=true;}});assert.equal(f.anchor.closest('[inert]')!==null,true);f.document.documentElement.dataset.audienceProtected='true';f.window.dispatchEvent(new Event('lifestream-audience'));assert.equal(await navigation,false);assert.equal(navigated,false);assert.equal(f.document.body.find('dialog').length,0);assert.equal(f.anchor.closest('[inert]'),null);assert.equal(f.input.value,'');assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
});

test('explicit list plus history plus completed native cleanup reconciles an Apply409 that committed a replacement',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.propose();await f.click('Review stored correction history');
 f.hook=c=>{if(c.body?.applyRevision){const parent=f.records[0];parent.lifecycle={status:'superseded',revision:2,supersededBy:id(11)};f.records.push({...structuredClone(parent),id:id(11),content:'Corrected memory',provenance:{actor:id(1),relationshipId:id(7),correctionOf:id(10),correctionProposalRevision:1,sourceRevision:1},lifecycle:{status:'active',revision:1}});f.history.push({assistantId:id(3),memoryId:id(10),revision:2,eventType:'correctionApplied',payload:{correctionId:id(11),proposalRevision:1,actor:id(1)}});f.privacy.receipts=[{operationId:id(92),action:'revoke-processing',status:'completed',retryRequired:false,artifacts:[{owner:'native-memory',id:id(10),disposition:'withheld'}]}];throw Object.assign(Error(),{status:409});}};
 assert.equal(await f.confirm(),false);f.hook=null;assert.equal(await f.check(),true);assert.equal(f.input.disabled,true);assert.equal(await f.click('Review stored correction history'),true);assert.match(f.text,/Explicit records, history and completed cleanup confirm replacement/);assert.equal(f.view.hasPendingChanges(),false);assert.equal(f.click('Corrected memory'),true);assert.equal(f.input.disabled,false);const posts=f.calls.filter(c=>c.method==='POST');assert.equal(posts.length,2);assert.deepEqual(posts[1].body,{applyRevision:1,expectedRevision:1});
});
test('redacted correction proposal history is metadata-only and never an applicable proposal',async t=>{
 const f=fixture();t.after(()=>f.dispose());f.records[0].content='';f.records[0].lifecycle={status:'invalidated',revision:3,contentRemoved:true};f.history.push({assistantId:id(3),memoryId:id(10),revision:1,eventType:'correctionProposed',payload:{payloadRemoved:true}});await f.check();await f.click('Removed memory payload');assert.equal(await f.click('Review stored correction history'),true);assert.match(f.text,/payload removed/);assert.equal(await f.confirm(),false);assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
});
test('list reply count and serialized decoded bytes are bounded before component retention',async t=>{
 for(const value of [{assistantId:id(3),memories:Array(4097).fill({})},{assistantId:id(3),memories:[],unused:'x'.repeat(1048577)}]){const f=fixture();try{f.hook=c=>c.path.endsWith('/memories')?value:undefined;assert.equal(await f.check(),false);assert.equal(f.inspected,0);assert.equal(f.input.disabled,true);}finally{f.dispose();}}
});
test('receipt effects and limitations are shown and a wrong-target completed receipt never confirms selected removal',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.preview();f.hook=c=>c.path.endsWith('/privacy')&&c.method==='POST'?{receipt:{operationId:id(91),action:'forget-derived-information',status:'completed',retryRequired:false,artifacts:[{owner:'native-memory',id:id(99),disposition:'payloadRemoved'}]}}:undefined;assert.equal(await f.confirm(),false);assert.match(f.text,/unconfirmed/);f.privacy.receipts=[{operationId:id(91),action:'forget-derived-information',status:'completed',retryRequired:false,artifacts:[{owner:'native-memory',id:id(10),disposition:'payloadRemoved'}]}];f.hook=null;await f.click('Check recorded cleanup');assert.match(f.text,/Memory .*payload removed/);assert.match(f.text,/forensic erasure/);assert.match(f.text,/Earlier versions and correction proposals/);
});
test('replacement lookup is independent of first200 displayed records',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.propose();await f.click('Review stored correction history');f.hook=c=>{if(c.body?.applyRevision){f.records[0].lifecycle={status:'superseded',revision:2,supersededBy:id(600)};for(let n=200;n<401;n++)f.records.push({id:id(n),assistantId:id(3),content:'Other memory',provenance:{actor:id(1),relationshipId:id(7)},lifecycle:{status:'active',revision:1}});f.records.push({id:id(600),assistantId:id(3),content:'Corrected memory',provenance:{actor:id(1),relationshipId:id(7),correctionOf:id(10),correctionProposalRevision:1,sourceRevision:1},lifecycle:{status:'active',revision:1}});f.history.push({assistantId:id(3),memoryId:id(10),revision:2,eventType:'correctionApplied',payload:{correctionId:id(600),proposalRevision:1}});f.privacy.receipts=[{operationId:id(92),action:'revoke-processing',status:'completed',retryRequired:false,artifacts:[{owner:'native-memory',id:id(10),disposition:'withheld'}]}];throw Object.assign(Error(),{status:409});}};await f.confirm();f.hook=null;await f.check();assert.match(f.text,/Showing 200 of 203/);await f.click('Review stored correction history');assert.match(f.text,/confirm replacement/);assert.equal(f.view.hasPendingChanges(),false);
});

test('reader replacement during capture is rejected after capture with no HTTP',async t=>{
 const f=fixture();t.after(()=>f.dispose());f.captureHook=()=>{f.projection.readBindingMetadata=()=>{};};assert.equal(await f.check(),false);assert.equal(f.calls.length,0);
});
test('uncertain cleanup retry requires explicit receipt check before another exact original retry',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.preview();f.hook=c=>c.path.endsWith('/privacy')&&c.method==='POST'?{receipt:{operationId:id(91),action:'forget-derived-information',status:'partial',retryRequired:true}}:undefined;await f.confirm();f.privacy.receipts=[{operationId:id(91),action:'forget-derived-information',status:'partial',retryRequired:true}];f.hook=c=>c.path.endsWith('/retry')?Promise.reject(Error('synthetic failed reply')):undefined;assert.equal(await f.click('Retry recorded cleanup '+id(91)),false);const n=f.calls.length;assert.equal(await f.click('Retry recorded cleanup '+id(91)),false);assert.equal(f.calls.length,n);f.hook=null;await f.click('Check recorded cleanup');assert.equal(await f.click('Retry recorded cleanup '+id(91)),true);assert.deepEqual(f.calls.at(-1).body,{operationId:id(91)});
});
test('typed admin403 through original context-bound API preserves ordinary authentication and never POSTs',async t=>{
 const f=fixture();t.after(()=>f.dispose());const source=readFileSync(new URL('../owners/workspace-context.js',import.meta.url),'utf8');const context=createContext({admitUnifiedDesktopProducer,JSON,Error,Date,Number,globalThis});runInContext(source.replace(/^import .*;$/gm,'').replace(/export /g,''),context);let expired=0,protectedCount=0,sends=0;
 f.owner.binding.envelope={producerPin:pins['effective-subject'],contextRef:id(6),context:{schemaVersion:'1.0.0',actorId:id(1),effectiveUserId:id(1),authenticatedSessionId:id(2),installationId:id(8),authorityRevision:1,generation:1,issuedAt:'2026-01-01T00:00:00Z'}};f.auth.session.csrfToken='synthetic-only';
 const api=context.createContextBoundApi({authentication:()=>f.auth,context:()=>f.owner.binding.envelope,onExpired:()=>expired++,onScopeRejected:()=>protectedCount++,fetch:async(_path,options)=>{sends++;assert.equal(options.headers['x-lifestream-user-context'],id(6));return {ok:false,status:403,json:async()=>({code:'administration_freshness_required'})};}});f.hook=c=>api(c.path,{method:c.method});assert.equal(await f.check(),false);assert.equal(sends,1);assert.equal(expired,0);assert.equal(protectedCount,0);assert.equal(f.window.lifestreamAuth,f.auth);assert.equal(f.document.documentElement.dataset.audienceProtected,'false');assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
});
test('late dispatched proposal reply cannot revive controls after real owner retirement',async t=>{
 const f=fixture();t.after(()=>f.dispose());await f.check();f.select();f.edit();f.click('Review correction proposal');const hold=held();f.hook=c=>c.method==='POST'?hold.promise:undefined;const sent=f.confirm();await settle();const call=f.calls.at(-1);assert.equal(call.method,'POST');f.window.dispatchEvent(new Event('lifestream-user-context'));assert.equal(call.signal.aborted,true);hold.resolve({event:{assistantId:id(3),memoryId:id(10),revision:1,eventType:'correctionProposed',payload:{proposedContent:'Corrected memory',status:'needsReview',actor:id(1)}},applied:false,reviewRequired:true});assert.equal(await sent,false);assert.equal(f.input.value,'');assert.equal(f.input.disabled,true);assert.match(f.text,/not been checked/);assert.equal(f.calls.filter(c=>c.method==='POST').length,1);
});
