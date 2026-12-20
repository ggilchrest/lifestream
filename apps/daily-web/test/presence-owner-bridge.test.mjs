import test from 'node:test';
import assert from 'node:assert/strict';
import {installDailyPresenceOwnerBridge} from '../owners/presence-owner-bridge.js';
import {createSettingsDraftCoordinator} from '../owners/settings-draft.js';
const route='/api/runtime/v1/camera-presence';
const status=(state='inactive',configurationRevision=3)=>({version:1,state,configurationRevision:state==='unavailable'?null:configurationRevision,device:'AnkerWork B600 Video Bar',captureActive:state==='observationReserved',physicalCapture:'notStarted',permission:'unknown',observationActive:state==='observationReserved',retentionPolicy:state==='unavailable'?'unavailable':'configured',enrollment:'notInspected',recognition:state==='observationReserved'?'prepared':'notActivated',capabilities:{prepare:false,confirm:false,sample:false,commit:false,start:false,stop:false,revoke:false}});
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const intent=()=>({isCurrent:()=>true});
function fixture(){
 const doc=new EventTarget();doc.hidden=false;doc.documentElement={dataset:{audienceProtected:'false'}};
 class Element{
  constructor(tag){this.tagName=tag.toLowerCase();this.children=[];this.hidden=false;this.disabled=false;this.checked=false;this.attrs={};this.text='';}
  get isConnected(){return this===doc.body||!!this.parent?.isConnected;}
  append(...nodes){for(const node of nodes){node.remove();node.parent=this;this.children.push(node);}}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(node=>node!==this);this.parent=null;}
  replaceChildren(...nodes){for(const node of [...this.children])node.remove();this.text='';this.append(...nodes);}
  setAttribute(name,value){this.attrs[name]=value;if(name==='hidden')this.hidden=true;}
  closest(){for(let node=this;node;node=node.parent)if(node.hidden||node.inert)return node;return null;}
  get textContent(){return this.text+this.children.map(node=>node.textContent).join(' ');}
  set textContent(value){this.replaceChildren();this.text=String(value);}
  all(){return this.children.flatMap(node=>[node,...node.all()]);}
  querySelector(selector){const attr=selector.match(/^\[([^\]]+)\]$/)?.[1];return this.all().find(node=>attr?Object.hasOwn(node.attrs,attr):node.tagName===selector)||null;}
  set innerHTML(html){this.replaceChildren();const stack=[this];for(const part of html.match(/<[^>]*>|[^<]+/g)||[]){if(part.startsWith('</')){stack.pop();continue;}if(part.startsWith('<')){const tag=part.match(/^<([\w-]+)/)?.[1];if(!tag)continue;const child=new Element(tag);for(const attr of part.matchAll(/\s([\w-]+)(?:="([^"]*)")?/g))child.setAttribute(attr[1],attr[2]??'');stack.at(-1).append(child);if(!['input','br','img','hr'].includes(tag))stack.push(child);}else stack.at(-1).text+=part;}}
 }
 doc.createElement=tag=>new Element(tag);doc.body=new Element('body');const anchor=new Element('aside');doc.body.append(anchor);
 const win=new EventTarget(),user={contextRef:'context',context:{actorId:'actor',effectiveUserId:'actor',authenticatedSessionId:'session',generation:1,authorityRevision:1}};
 const controller={read:()=>user,readScopeState:()=>({phase:'ready',busy:false})};win.lifestreamUserContext=controller;win.lifestreamAuth={mode:'local-password',session:{principalId:'actor',sessionId:'session',adminExpiresAt:new Date(Date.now()+3600000).toISOString()}};
 const f={doc,win,anchor,user,controller,calls:[],notifications:0,current:true,readHook:null,draftHook:null,conversationHook:null,drafts:0,returns:0};
 f.scope={binding:{},projection:{},principalId:'actor',sessionId:'session',effectiveUserId:'actor',endpointId:'endpoint',assistantId:'assistant',profileId:'profile',contextRef:'context',profileRevision:2,sessionRevision:1,endpointRevision:1,contextGeneration:1,authorityRevision:1,epoch:0};
 const current=scope=>f.current&&Object.keys(scope).every(key=>scope[key]===f.scope[key]);
 f.bridge=installDailyPresenceOwnerBridge({anchor,doc,window:win,capture:()=>({...f.scope}),isCurrentOwner:current,
  context:()=>({assistantId:f.scope.assistantId,profileId:f.scope.profileId,profileRevision:f.scope.profileRevision,userContextOwner:controller}),
  api:async(...args)=>{assert.equal(args.length,1,'only default GET, no options/write args');assert.equal(args[0],route);f.calls.push(args[0]);return f.readHook?await f.readHook(f.calls.length):status();},
  requestNavigation:async request=>{f.drafts++;return f.draftHook?f.draftHook(request):request.proceed();},
  navigateConversation:async request=>{f.returns++;return f.conversationHook?f.conversationHook(request):request.isCurrent();},
  onAvailabilityChanged:()=>{f.notifications++;}});
 f.review=anchor.children[1];f.find=selector=>f.review.querySelector(selector);f.button=label=>anchor.all().find(node=>node.tagName==='button'&&node.textContent===label);return f;
}

test('actual original constructor, reload and pure availability/resolution are inert and unregistered',t=>{
 const f=fixture();t.after(()=>f.bridge.dispose());assert.equal(f.review.hidden,true);for(let i=0;i<3;i++){assert.equal(f.bridge.available(),false);assert.equal(f.bridge.destination('camera').state,'unavailable');assert.equal(f.bridge.snapshot().available,false);}assert.equal(f.calls.length,0);assert.equal(f.drafts,0);assert.equal(f.returns,0);assert.equal(f.notifications,0);f.bridge.invalidate();assert.equal(f.calls.length,0);assert.equal(f.find('[data-camera-setup-actions]').hidden,true);
});
test('first explicit fact validates and registers actual owner; second GET yields missing, never physical completion',async t=>{
 const f=fixture();t.after(()=>f.bridge.dispose());const fact=await f.bridge.readFact(intent());assert.equal(fact.id,'camera');assert.equal(fact.state,'missing');assert.equal(f.calls.length,2);assert.equal(f.bridge.available(),true);assert.equal(f.notifications,1);assert.equal(f.review.hidden,true);assert.equal(f.drafts,0);assert.equal(f.bridge.destination('camera').state,'supported');assert.equal(f.bridge.destination('conversation','family-26').state,'supported');for(const pair of [['conversation','family-24'],['camera','family-26'],['audio',undefined]])assert.equal(f.bridge.destination(...pair).state,'unavailable');assert.doesNotMatch(JSON.stringify(f.bridge.snapshot()),/actor|profile|endpoint/);
});
test('valid typed unavailable config registers metadata review port and original owner explains unavailable',async t=>{
 const f=fixture();t.after(()=>f.bridge.dispose());f.readHook=()=>status('unavailable');assert.equal((await f.bridge.readFact(intent())).state,'unavailable');assert.equal(f.bridge.available(),true);assert.equal(await f.bridge.open(intent()),true);assert.equal(f.review.hidden,false);assert.match(f.find('[data-camera-setup-status]').textContent,/unavailable/);assert.equal(f.find('[data-camera-setup-actions]').hidden,true);
});
for(const [name,value] of [['unsupported',{...status(),version:2}],['malformed',{...status(),extra:'SECRET_SENTINEL_PAYLOAD'}],['denied',Object.assign(Error('SECRET_SENTINEL_DENIED'),{status:403})],['not found',Object.assign(Error('SECRET_SENTINEL_NOT_FOUND'),{status:404})]])test(name+' first explicit status cannot register or reveal owner',async t=>{
 const f=fixture();t.after(()=>f.bridge.dispose());f.readHook=()=>{if(value instanceof Error)throw value;return value;};assert.equal(await f.bridge.open(intent()),false);assert.equal(f.bridge.available(),false);assert.equal(f.review.hidden,true);assert.equal(f.drafts,0);assert.equal(f.calls.length,1);assert.doesNotMatch(f.anchor.textContent,/SECRET_SENTINEL_/);
});
test('only caller intent becoming stale during initial GET cannot register',async t=>{
 const f=fixture(),hold=deferred(),entered=deferred();t.after(()=>f.bridge.dispose());let live=true;f.readHook=()=>{entered.resolve();return hold.promise;};const p=f.bridge.open({isCurrent:()=>live});await entered.promise;live=false;hold.resolve(status());assert.equal(await p,false);assert.equal(f.bridge.available(),false);assert.equal(f.review.hidden,true);assert.equal(f.drafts,0);assert.equal(f.calls.length,1);
});
for(const mode of ['owner','profile','binding','projection','endpoint'])test(mode+' retirement during initial GET prevents registration',async t=>{
 const f=fixture(),hold=deferred(),entered=deferred();t.after(()=>f.bridge.dispose());f.readHook=()=>{entered.resolve();return hold.promise;};const p=f.bridge.readFact(intent());await entered.promise;if(mode==='owner')f.current=false;else if(['binding','projection'].includes(mode))f.scope[mode]={};else f.scope[mode==='profile'?'profileRevision':'endpointRevision']++;hold.resolve(status());assert.equal((await p).state,'unavailable');assert.equal(f.bridge.available(),false);assert.equal(f.review.hidden,true);
});
test('actual original owner opens through draft coordinator and GET gate, with no setup/media port',async t=>{
 const f=fixture();t.after(()=>f.bridge.dispose());assert.equal(await f.bridge.open(intent()),true);assert.equal(f.calls.length,2);assert.equal(f.drafts,1);assert.equal(f.review.hidden,false);assert.match(f.find('[data-camera-setup-facts]').textContent,/Not inspected/);assert.equal(await f.find('[data-camera-setup-refresh]').onclick(),true);assert.equal(f.calls.length,3);
 for(const [path,options] of [[route,undefined],[route,{method:'POST'}],[route+'/setup',undefined],[route+'/frames',undefined]])await assert.rejects(f.bridge.readOwnerStatus({},path,options));assert.equal(f.calls.length,3);
 for(const selector of ['[data-camera-capture-save]','[data-camera-recognition-start]','[data-camera-recognition-sample]','[data-camera-recognition-renew]','[data-camera-stop]','[data-camera-delete]']){assert.equal(f.find(selector).disabled,true);assert.equal(await f.find(selector).onclick(),false);}assert.equal(f.calls.length,3);
});
test('caller expiry during actual original owner GET retires review before stale response can render',async t=>{
 const f=fixture(),hold=deferred(),entered=deferred();t.after(()=>f.bridge.dispose());let live=true;f.readHook=n=>{if(n===2){entered.resolve();return hold.promise;}return status();};const p=f.bridge.open({isCurrent:()=>live});await entered.promise;assert.equal(f.review.hidden,false);live=false;hold.resolve(status());assert.equal(await p,false);assert.equal(f.review.hidden,true);assert.equal(f.find('[data-camera-setup-facts]').textContent,'');
});
for(const mode of ['intent','profile','owner','invalidate'])test('draft wait '+mode+' retirement never reveals or opens owner',async t=>{
 const f=fixture(),hold=deferred(),entered=deferred();t.after(()=>f.bridge.dispose());let live=true;f.draftHook=async request=>{entered.resolve();await hold.promise;return request.proceed();};const p=f.bridge.open({isCurrent:()=>live});await entered.promise;if(mode==='intent')live=false;else if(mode==='profile')f.scope.profileRevision++;else if(mode==='owner')f.current=false;else f.bridge.invalidate();hold.resolve();assert.equal(await p,false);assert.equal(f.review.hidden,true);assert.equal(f.calls.length,1);
});
test('configuration revision changing between initial registration and original owner GET cancels stale view',async t=>{
 const f=fixture();t.after(()=>f.bridge.dispose());f.readHook=n=>status('inactive',n===1?3:4);assert.equal(await f.bridge.open(intent()),false);assert.equal(f.review.hidden,true);assert.equal(f.bridge.available(),false);
});
test('owner GET rejection and draft false/error retire view without native or remote cleanup',async t=>{
 for(const mode of ['get','false','throw']){const f=fixture();t.after(()=>f.bridge.dispose());if(mode==='get')f.readHook=n=>{if(n===2)throw Error('private exception');return status();};else f.draftHook=async request=>{await request.proceed();if(mode==='throw')throw Error('private');return false;};assert.equal(await f.bridge.open(intent()),false);assert.equal(f.review.hidden,true);assert.equal(f.calls.length,2);assert.doesNotMatch(f.anchor.textContent,/private exception/);}
});
test('closing Settings or scope events retire registration without status or cleanup calls',async t=>{
 for(const event of ['lifestream-auth','lifestream-assistant','lifestream-settings-owner-presentation','lifestream-audience']){const f=fixture();t.after(()=>f.bridge.dispose());assert.equal(await f.bridge.open(intent()),true);const count=f.calls.length;f.win.dispatchEvent(new Event(event));assert.equal(f.review.hidden,true);assert.equal(f.bridge.available(),false);assert.equal(f.calls.length,count);assert.equal(f.returns,0);}
});
test('return to conversation uses original guarded route and cannot execute after originating intent expires',async t=>{
 const f=fixture();t.after(()=>f.bridge.dispose());let live=true;assert.equal(await f.bridge.open({isCurrent:()=>live}),true);assert.equal(await f.find('[data-camera-setup-conversation]').onclick(),true);assert.equal(f.returns,1);live=false;assert.equal(await f.find('[data-camera-setup-conversation]').onclick(),false);assert.equal(f.returns,1);assert.equal(f.calls.length,2);
});
test('disposal fences held GET, closes own anchors and removes event ownership',async()=>{
 const f=fixture(),hold=deferred(),entered=deferred();f.readHook=()=>{entered.resolve();return hold.promise;};const p=f.bridge.open(intent());await entered.promise;f.bridge.dispose();hold.resolve(status());assert.equal(await p,false);assert.equal(f.anchor.children.length,0);assert.equal(f.bridge.available(),false);f.win.dispatchEvent(new Event('lifestream-auth'));assert.equal(f.calls.length,1);
});
test('new explicit read supersedes held bootstrap without stale registration or erasing newer result',async t=>{
 const f=fixture(),hold=deferred(),entered=deferred();t.after(()=>f.bridge.dispose());f.readHook=n=>{if(n===1){entered.resolve();return hold.promise;}return status();};const old=f.bridge.readFact(intent());await entered.promise;assert.equal((await f.bridge.readFact(intent())).state,'missing');hold.reject(Error('old'));assert.equal((await old).state,'unavailable');assert.equal(f.bridge.available(),true);assert.equal(f.bridge.snapshot().state,'missing');
});
test('hidden/protected/act-as or scalar-only captures cannot bootstrap metadata',async t=>{
 for(const mode of ['hidden','protected','act-as','binding','projection']){const f=fixture();t.after(()=>f.bridge.dispose());if(mode==='hidden')f.doc.hidden=true;else if(mode==='protected')f.doc.documentElement.dataset.audienceProtected='true';else if(mode==='act-as')f.scope.effectiveUserId='other';else delete f.scope[mode];assert.equal(await f.bridge.open(intent()),false);assert.equal(f.calls.length,0);assert.equal(f.review.hidden,true);}
});
test('late registered read failure cannot clear newer current facts',async t=>{
 const f=fixture(),hold=deferred(),entered=deferred();t.after(()=>f.bridge.dispose());assert.equal((await f.bridge.readFact(intent())).state,'missing');f.readHook=n=>{if(n===3){entered.resolve();return hold.promise;}return status();};const old=f.bridge.readFact(intent());await entered.promise;assert.equal((await f.bridge.readFact(intent())).state,'missing');hold.reject(Error('old private result'));assert.equal((await old).state,'unavailable');assert.equal(f.bridge.available(),true);assert.equal(f.bridge.snapshot().state,'missing');
});
test('original owner still rejects expired auth and replaced context owner after draft wait',async t=>{
 for(const mode of ['expired','context']){const f=fixture();t.after(()=>f.bridge.dispose());f.draftHook=async request=>{if(mode==='expired')f.win.lifestreamAuth.session.adminExpiresAt=new Date(Date.now()-1000).toISOString();else f.win.lifestreamUserContext={...f.controller};return request.proceed();};assert.equal(await f.bridge.open(intent()),false);assert.equal(f.review.hidden,true);assert.equal(f.calls.length,1);}
});
test('invalid or throwing caller guards perform no initial GET',async t=>{
 const f=fixture();t.after(()=>f.bridge.dispose());for(const value of [undefined,{}, {isCurrent:()=>false},{isCurrent(){throw Error('unavailable');}}]){assert.equal(await f.bridge.open(value),false);assert.equal((await f.bridge.readFact(value)).state,'unavailable');}assert.equal(f.calls.length,0);
});

for(const outcome of ['success','stale','failure'])test('actual synchronous draft coordinator waits for held original owner GET: '+outcome,async t=>{
 const f=fixture(),hold=deferred(),entered=deferred(),coordinator=createSettingsDraftCoordinator({document:f.doc,window:f.win});
 t.after(()=>{coordinator.dispose();f.bridge.dispose();});f.draftHook=request=>coordinator.requestNavigation(request);
 let live=true,settled=false;f.readHook=n=>{if(n===2){entered.resolve();return hold.promise;}return status();};
 const pending=f.bridge.open({isCurrent:()=>live}).then(value=>{settled=true;return value;});
 await entered.promise;await new Promise(resolve=>setImmediate(resolve));assert.equal(settled,false,'draft acceptance cannot settle the outstanding original owner GET');
 if(outcome==='stale')live=false;
 if(outcome==='failure')hold.reject(Error('held owner GET rejected'));else hold.resolve(status());
 assert.equal(await pending,outcome==='success');assert.equal(f.review.hidden,outcome!=='success');assert.equal(f.calls.length,2);
});
test('actual coordinator acceptance does not substitute for original owner open returning false',async t=>{
 const f=fixture(),coordinator=createSettingsDraftCoordinator({document:f.doc,window:f.win});t.after(()=>{coordinator.dispose();f.bridge.dispose();});
 f.draftHook=request=>{f.win.lifestreamAuth.session.adminExpiresAt=new Date(Date.now()-1000).toISOString();return coordinator.requestNavigation(request);};
 assert.equal(await f.bridge.open(intent()),false);assert.equal(f.review.hidden,true);assert.equal(f.calls.length,1);
});
