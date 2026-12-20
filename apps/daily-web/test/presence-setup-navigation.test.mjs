import test from 'node:test';
import assert from 'node:assert/strict';
import {installDailyPresenceNavigation} from '../owners/presence-setup-navigation.js';

const route='/api/runtime/v1/camera-presence';
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const status=(state='inactive')=>({version:1,state,configurationRevision:state==='unavailable'?null:3,device:'AnkerWork B600 Video Bar',captureActive:state==='observationReserved',physicalCapture:'notStarted',permission:'unknown',observationActive:state==='observationReserved',retentionPolicy:state==='unavailable'?'unavailable':'configured',enrollment:'notInspected',recognition:state==='observationReserved'?'prepared':'notActivated',capabilities:{prepare:false,confirm:false,sample:false,commit:false,start:false,stop:false,revoke:false}});
function fixture(){
 const document=new EventTarget();document.hidden=false;document.documentElement={dataset:{audienceProtected:'false'}};
 class Element{
  constructor(tag){this.tagName=tag;this.children=[];this.hidden=false;this.disabled=false;this.text='';}
  get isConnected(){return this===document.body||!!this.parent?.isConnected;}
  append(...nodes){for(const node of nodes){node.remove();node.parent=this;this.children.push(node);}}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}
  set textContent(value){this.text=String(value);this.children=[];}
  get textContent(){return this.text+this.children.map(n=>n.textContent).join(' ');}
  setAttribute(){}
  closest(){for(let node=this;node;node=node.parent)if(node.hidden||node.inert)return node;return null;}
  all(tag){return this.children.flatMap(n=>[...(n.tagName===tag?[n]:[]),...n.all(tag)]);}
  click(){return this.disabled?false:this.onclick?.();}
 }
 document.createElement=tag=>new Element(tag);document.body=new Element('body');const anchor=new Element('aside');document.body.append(anchor);
 const f={document,window:new EventTarget(),anchor,reads:0,opened:[],retired:[],rendered:false,current:true,registered:true,interceptRead:null,interceptNavigate:null};
 f.scope={binding:{},projection:{},principalId:'actor-A',sessionId:'session-A',effectiveUserId:'actor-A',endpointId:'endpoint-A',assistantId:'accepted-assistant',profileId:'accepted-profile',profileRevision:7,contextRef:'context-A',sessionRevision:1,endpointRevision:1,contextGeneration:1,authorityRevision:1,epoch:0};
 f.owner={open:async()=>{try{await f.adapter.readOwnerStatus(f.owner,route);f.rendered=true;return true;}catch{return false;}}};
 f.registration={owner:f.owner,statusVersion:1,configured:true,revision:1};
 f.install=()=>installDailyPresenceNavigation({anchor,document,window:f.window,capture:()=>f.scope&&({...f.scope}),isCurrentOwner:captured=>f.current&&!!f.scope&&Object.keys(captured).every(key=>captured[key]===f.scope[key]),getSetupOwner:()=>f.registration,isCurrentSetupOwner:owner=>f.registered&&owner===f.owner,readStatus:async(owner,intent)=>{f.reads++;assert.equal(owner,f.owner);return f.interceptRead?f.interceptRead(intent):status();},navigate:async intent=>{if(f.interceptNavigate)return f.interceptNavigate(intent);if(!intent.isCurrent())return false;f.opened.push(intent.owner);return intent.owner.open();},retireSetupOwner:owner=>{f.retired.push(owner);f.rendered=false;}});
 f.adapter=f.install();f.button=label=>anchor.all('button').find(n=>n.textContent===label);return f;
}
const intent=()=>({isCurrent:()=>true});

test('mount, search resolution, availability and remount do no reads or navigation',t=>{
 const f=fixture();t.after(()=>f.adapter.dispose());assert.equal(f.adapter.available(),true);assert.equal(f.adapter.destination('conversation','family-26').state,'supported');assert.equal(f.adapter.destination('camera').state,'supported');assert.equal(f.reads,0);assert.deepEqual(f.opened,[]);f.adapter.dispose();f.adapter=f.install();assert.equal(f.reads,0);assert.equal(f.adapter.snapshot().state,'unavailable');assert.equal(f.scope.profileRevision,7);
});
test('only camera family 26 and checklist camera resolve; audio and arbitrary families never do',t=>{
 const f=fixture();t.after(()=>f.adapter.dispose());for(const [id,family] of [['conversation','family-24'],['audio','family-26'],['camera','family-26'],['account','family-21'],['conversation',undefined]])assert.deepEqual(f.adapter.destination(id,family),{state:'unavailable'});assert.equal(f.reads,0);
});
test('absent owner, unconfigured registration and unsupported version remain unavailable without reads',async t=>{
 for(const registration of [null,{configured:false},{configured:true,statusVersion:2},{configured:true,statusVersion:1,owner:{open(){}},revision:1}]){
  const f=fixture();t.after(()=>f.adapter.dispose());f.registration=registration;assert.equal(f.adapter.available(),false);assert.equal(await f.adapter.open(intent()),false);assert.equal((await f.adapter.readFact(intent())).state,'unavailable');assert.equal(f.reads,0);assert.deepEqual(f.opened,[]);
 }
});
test('scalar IDs do not fabricate mounted owner or self authority',async t=>{
 for(const mutate of [f=>delete f.scope.binding,f=>delete f.scope.projection,f=>f.scope.effectiveUserId='other',f=>f.current=false,f=>f.registered=false,f=>delete f.scope.profileId]){const f=fixture();t.after(()=>f.adapter.dispose());mutate(f);assert.equal(await f.adapter.refresh(),false);assert.equal(await f.adapter.open(intent()),false);assert.equal(f.reads,0);}
});
test('typed configured and reserved status never prove completion, capture, enrollment or recognition',async t=>{
 for(const state of ['inactive','observationReserved','unavailable']){const f=fixture();t.after(()=>f.adapter.dispose());f.interceptRead=()=>status(state);const fact=await f.adapter.readFact(intent());assert.equal(fact.state,state==='unavailable'?'unavailable':'missing');assert.equal(fact.id,'camera');assert.doesNotMatch(JSON.stringify(f.adapter.snapshot()),/actor-A|accepted-profile|endpoint-A/);assert.equal(f.reads,1);assert.deepEqual(f.opened,[]);}
});
test('unsupported, malformed and private status payloads are rejected by the existing strict reader',async t=>{
 for(const value of [null,{...status(),version:2},{...status(),private:'secret'},{...status(),physicalCapture:'started'},{...status(),capabilities:{...status().capabilities,start:true}},{...status(),enrollment:'saved'}]){const f=fixture();t.after(()=>f.adapter.dispose());f.interceptRead=()=>value;assert.equal(await f.adapter.refresh(),false);assert.equal(f.adapter.snapshot().state,'unavailable');assert.doesNotMatch(f.anchor.textContent,/secret|saved/);}
});
test('Review opens the exact admitted R12 owner and its status gate exposes GET root only',async t=>{
 const f=fixture();t.after(()=>f.adapter.dispose());assert.equal(await f.adapter.readOwnerStatus(f.owner,route).catch(()=>false),false);assert.equal(await f.adapter.destination('conversation','family-26').open(intent()),true);assert.deepEqual(f.opened,[f.owner]);assert.equal(f.rendered,true);assert.equal(f.reads,1);
 for(const [path,options] of [[route,{method:'POST'}],[route+'/setup',undefined],[route+'/frame',undefined],[route,{method:'GET'}]])await assert.rejects(f.adapter.readOwnerStatus(f.owner,path,options));assert.equal(f.reads,1);
});
test('held first owner GET cannot publish or return true after only caller intent becomes stale',async t=>{
 const f=fixture(),hold=deferred(),entered=deferred();t.after(()=>f.adapter.dispose());let current=true;f.interceptRead=()=>{entered.resolve();return hold.promise;};const pending=f.adapter.open({isCurrent:()=>current});await entered.promise;current=false;hold.resolve(status());assert.equal(await pending,false);assert.equal(f.rendered,false);assert.equal(f.retired.length,1);assert.equal(f.reads,1);
});
test('navigation draft wait is fenced by caller intent before opening owner',async t=>{
 const f=fixture(),hold=deferred(),entered=deferred();t.after(()=>f.adapter.dispose());let current=true;f.interceptNavigate=async request=>{entered.resolve();await hold.promise;return request.isCurrent()?request.owner.open():false;};const pending=f.adapter.open({isCurrent:()=>current});await entered.promise;current=false;hold.resolve();assert.equal(await pending,false);assert.equal(f.reads,0);assert.equal(f.rendered,false);
});
test('caller missing, throwing or expired is denied before any operation',async t=>{
 const f=fixture();t.after(()=>f.adapter.dispose());for(const request of [undefined,{}, {isCurrent:()=>false},{isCurrent(){throw Error('private');}}]){assert.equal(await f.adapter.open(request),false);assert.equal((await f.adapter.readFact(request)).state,'unavailable');}assert.equal(f.reads,0);
});
test('silent owner replacement and registration revision change retire held work',async t=>{
 for(const mutate of [f=>f.registration={...f.registration,owner:{open(){}}},f=>f.registration.revision++,f=>f.scope.endpointRevision++,f=>f.scope.profileRevision++,f=>f.scope.authorityRevision++,f=>f.current=false]){
  const f=fixture(),hold=deferred(),entered=deferred();t.after(()=>f.adapter.dispose());f.interceptRead=()=>{entered.resolve();return hold.promise;};const pending=f.adapter.open(intent());await entered.promise;mutate(f);hold.resolve(status());assert.equal(await pending,false);assert.equal(f.rendered,false);
 }
});
test('scope, role, protection and endpoint events retire facts and pending navigation without reads',async t=>{
 for(const name of ['lifestream-auth','lifestream-user-context','lifestream-assistant','lifestream-session-context','lifestream-audience','lifestream-navigation','lifestream-settings-owner-presentation','hashchange']){const f=fixture(),hold=deferred(),entered=deferred();t.after(()=>f.adapter.dispose());await f.adapter.refresh();f.interceptRead=()=>{entered.resolve();return hold.promise;};const pending=f.adapter.open(intent());await entered.promise;f.window.dispatchEvent(new Event(name));hold.resolve(status());assert.equal(await pending,false);assert.equal(f.rendered,false);assert.equal(f.adapter.snapshot().state,'unavailable');assert.equal(f.reads,2);}
});
test('hidden and protected controls recover on visibility alone without automatic status reads',async t=>{
 const f=fixture();t.after(()=>f.adapter.dispose());await f.adapter.refresh();const count=f.reads;f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));assert.equal(f.button('Review camera presence').disabled,true);f.document.hidden=false;f.document.dispatchEvent(new Event('visibilitychange'));assert.equal(f.button('Review camera presence').disabled,false);assert.equal(f.button('Refresh camera status').disabled,false);assert.match(f.anchor.textContent,/status is unavailable/);assert.equal(f.reads,count);
 f.document.documentElement.dataset.audienceProtected='true';f.window.dispatchEvent(new Event('lifestream-audience'));assert.equal(f.button('Review camera presence').disabled,true);assert.equal(await f.adapter.refresh(),false);assert.equal(f.reads,count);
});
test('late read success and failure cannot overwrite a newer owner result',async t=>{
 for(const fail of [true,false]){const f=fixture(),hold=deferred(),entered=deferred();t.after(()=>f.adapter.dispose());f.interceptRead=()=>{entered.resolve();return hold.promise;};const pending=f.adapter.readFact(intent());await entered.promise;f.scope.endpointRevision++;f.adapter.invalidate();f.interceptRead=null;assert.equal(await f.adapter.refresh(),true);if(fail)hold.reject(Error('private old response'));else hold.resolve(status());assert.equal((await pending).state,'unavailable');assert.equal(f.adapter.snapshot().state,'missing');assert.doesNotMatch(f.anchor.textContent,/private old/);}
});
test('hidden ancestors, disconnected anchors and disposal deny work and remove listeners',async t=>{
 for(const mode of ['ancestor','disconnect','dispose']){const f=fixture();t.after(()=>f.adapter.dispose());if(mode==='ancestor')f.document.body.hidden=true;if(mode==='disconnect')f.anchor.remove();if(mode==='dispose')f.adapter.dispose();assert.equal(await f.adapter.refresh(),false);assert.equal(await f.adapter.open(intent()),false);assert.equal(f.reads,0);}
});
test('disposal during owner GET retires review, fences result and clears UI',async()=>{
 const f=fixture(),hold=deferred(),entered=deferred();f.interceptRead=()=>{entered.resolve();return hold.promise;};const pending=f.adapter.open(intent());await entered.promise;f.adapter.dispose();hold.resolve(status());assert.equal(await pending,false);assert.equal(f.rendered,false);assert.equal(f.anchor.children.length,0);assert.equal(f.retired.length,1);
});

test('superseded navigation response cannot retire a newer review for the same owner',async t=>{
 const f=fixture(),hold=deferred(),entered=deferred();t.after(()=>f.adapter.dispose());f.interceptRead=()=>{entered.resolve();return hold.promise;};const old=f.adapter.open(intent());await entered.promise;f.interceptRead=null;assert.equal(await f.adapter.open(intent()),true);assert.equal(f.rendered,true);hold.resolve(status());assert.equal(await old,false);assert.equal(f.rendered,true);assert.equal(f.retired.length,1);
});
test('older read with expired intent cannot clear newer facts for the same scope',async t=>{
 const f=fixture(),hold=deferred(),entered=deferred();t.after(()=>f.adapter.dispose());let current=true;f.interceptRead=()=>{entered.resolve();return hold.promise;};const old=f.adapter.readFact({isCurrent:()=>current});await entered.promise;f.interceptRead=null;assert.equal(await f.adapter.refresh(),true);current=false;hold.resolve(status());assert.equal((await old).state,'unavailable');assert.equal(f.adapter.snapshot().state,'missing');
});
test('same scalar scope with replaced private binding retires cached facts on availability check',async t=>{
 const f=fixture();t.after(()=>f.adapter.dispose());assert.equal(await f.adapter.refresh(),true);f.scope.binding={};assert.equal(f.adapter.available(),true);assert.equal(f.adapter.snapshot().state,'unavailable');assert.equal(f.reads,1);
});
