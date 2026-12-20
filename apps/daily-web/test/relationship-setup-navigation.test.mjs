import test from 'node:test';
import assert from 'node:assert/strict';
import {installDailyRelationshipSetupNavigation} from '../owners/relationship-setup-navigation.js';
import {installDailySetupChecklist} from '../owners/setup-checklist.js';
import {createSettingsDraftCoordinator} from '../owners/settings-draft.js';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const intent=()=>({isCurrent:()=>true});
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
function fixture(){
 const document=new EventTarget();document.hidden=false;document.documentElement={dataset:{audienceProtected:'false'}};
 class Element extends EventTarget{
  constructor(tag){super();this.tagName=tag;this.children=[];this.hidden=false;this.disabled=false;this.text='';this.dataset={};}
  get isConnected(){return this===document.body||!!this.parent?.isConnected;}
  append(...nodes){for(const node of nodes){node.remove();node.parent=this;this.children.push(node);}}
  replaceChildren(...nodes){for(const n of this.children)n.parent=null;this.children=[];this.append(...nodes);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}
  set textContent(value){this.text=String(value);this.replaceChildren();}
  get textContent(){return this.text+this.children.map(n=>n.textContent).join(' ');}
  setAttribute(){}
  closest(){for(let n=this;n;n=n.parent)if(n.hidden||n.inert)return n;return null;}
  all(tag){return this.children.flatMap(n=>[...(n.tagName===tag?[n]:[]),...n.all(tag)]);}
  click(){if(this.disabled)return false;const result=this.onclick?.();this.dispatchEvent(new Event('click'));return result;}
  focus(){document.activeElement=this;}
 }
 document.createElement=tag=>new Element(tag);document.body=new Element('body');const anchor=new Element('aside');document.body.append(anchor);
 const f={document,window:new EventTarget(),anchor,calls:[],rows:[],live:true,changed:0,returned:0,hook:null,navigation:null};
 f.scope={binding:{},projection:{},principalId:id(1),sessionId:id(2),effectiveUserId:id(1),endpointId:id(3),assistantId:id(4),profileId:id(5),contextRef:id(6),profileRevision:7,sessionRevision:1,endpointRevision:1,contextGeneration:1,authorityRevision:1,epoch:0,relationship:null};
 f.row=(extra={})=>({relationshipId:id(7),assistantId:id(4),userId:f.scope.effectiveUserId,revision:2,status:'active',candidates:[],...extra});
 f.api=async(path,options)=>{f.calls.push({path,options});assert.equal(path,'/api/admin/v1/assistants/'+f.scope.assistantId+'/relationships');if(f.hook){const response=await f.hook(path,options);if(response?.handled)return response.value;}if(options){assert.deepEqual(options,{method:'POST',body:'{}'});if(!f.rows.length)f.rows=[f.row({revision:1})];return {relationship:structuredClone(f.rows[0])};}return {assistantId:f.scope.assistantId,relationships:structuredClone(f.rows)};};
 f.install=()=>installDailyRelationshipSetupNavigation({anchor,document,window:f.window,api:f.api,capture:()=>f.scope&&({...f.scope,relationship:f.scope.relationship?{...f.scope.relationship}:null}),isCurrentOwner:scope=>f.live&&!!f.scope&&Object.keys(scope).every(key=>key==='relationship'?JSON.stringify(scope[key])===JSON.stringify(f.scope[key]):scope[key]===f.scope[key]),requestNavigation:async request=>{if(f.navigation)return f.navigation(request);request.proceed();return true;},navigateConversation:async request=>{if(!request.isCurrent())return false;f.returned++;return true;},onChanged:()=>f.changed++});
 f.owner=f.install();f.button=label=>anchor.all('button').find(n=>n.textContent===label);f.writes=()=>f.calls.filter(call=>call.options).length;return f;
}

test('mount, route resolution and remount are inert; accepted profile and optional intake stay unchanged',t=>{
 const f=fixture();t.after(()=>f.owner.dispose());assert.equal(f.owner.available(),true);assert.equal(f.owner.destination('relationship').state,'supported');for(const route of ['intake','profile','camera','conversation'])assert.equal(f.owner.destination(route).state,'unavailable');assert.equal(f.calls.length,0);f.owner.dispose();f.owner=f.install();assert.equal(f.calls.length,0);assert.equal(f.scope.profileRevision,7);assert.equal(f.owner.snapshot().state,'unavailable');
});
test('explicit opening is read-only and reports not-started setup as pending',async t=>{
 const f=fixture();t.after(()=>f.owner.dispose());assert.equal(await f.owner.open(intent()),true);assert.equal(f.calls.length,1);assert.equal(f.writes(),0);assert.equal(f.owner.snapshot().state,'pending');assert.equal(f.button('Start relationship review').disabled,false);assert.equal(f.button('Skip bootstrap').disabled,true);assert.match(f.anchor.textContent,/does not create one merely to skip/);
});
test('only explicit Start sends the existing idempotent start request and no intake or persona operations',async t=>{
 const f=fixture();t.after(()=>f.owner.dispose());await f.owner.open(intent());assert.equal(await f.button('Start relationship review').click(),true);assert.equal(f.calls.length,3);assert.equal(f.writes(),1);assert.equal(f.changed,1);assert.equal(f.owner.snapshot().state,'started');assert.equal(f.scope.profileRevision,7);assert.equal(f.button('Start relationship review').disabled,true);assert.equal(f.button('Skip bootstrap').disabled,true);assert.equal(await f.owner.startReview(),false);assert.equal(f.writes(),1);
});
test('existing active relationship and accepted context never receive start or durable skip writes',async t=>{
 for(const candidates of [[],[{status:'approved',content:'ACCEPTED_PRIVATE_CONTEXT'}],[{status:'pending',content:'PENDING_PRIVATE_CONTEXT'}]]){const f=fixture();t.after(()=>f.owner.dispose());f.rows=[f.row({candidates})];const before=structuredClone(f.rows);await f.owner.open(intent());assert.equal(await f.owner.startReview(),false);assert.equal(f.button('Skip bootstrap').click(),false);await f.owner.refresh();assert.equal(f.writes(),0);assert.deepEqual(f.rows,before);assert.doesNotMatch(f.anchor.textContent,/ACCEPTED_PRIVATE_CONTEXT|PENDING_PRIVATE_CONTEXT/);assert.match(f.anchor.textContent,/would change this existing active relationship/);}
});
test('pending candidates, started and durably skipped states are distinct bounded metadata',async t=>{
 for(const [row,state,factState] of [[null,'pending','missing'],[{status:'active',candidates:[]},'started','complete'],[{status:'active',candidates:[{status:'pending'}]},'pending','missing'],[{status:'skipped',candidates:[]},'skipped','complete']]){const f=fixture();t.after(()=>f.owner.dispose());f.rows=row?[f.row(row)]:[];const fact=await f.owner.readFact(intent());assert.equal(f.owner.snapshot().state,state);assert.equal(fact.state,factState);assert.ok(fact.basis.length<=256);assert.equal(f.writes(),0);if(state==='skipped')assert.match(f.anchor.textContent,/durably skipped/);}
});
test('saved skipped state survives remount and never reactivates relationship or imports files',async t=>{
 const f=fixture();t.after(()=>f.owner.dispose());f.rows=[f.row({status:'skipped'})];await f.owner.open(intent());f.owner.dispose();f.owner=f.install();assert.equal(f.owner.snapshot().state,'unavailable');assert.equal(f.calls.length,1);await f.owner.open(intent());assert.equal(f.owner.snapshot().state,'skipped');assert.equal(await f.owner.startReview(),false);assert.equal(f.writes(),0);assert.equal(await f.owner.returnToConversation(),true);assert.equal(f.returned,1);
});
test('concurrent relationship discovered in pre-start GET is shown without sending POST',async t=>{
 const f=fixture();t.after(()=>f.owner.dispose());await f.owner.open(intent());f.rows=[f.row({candidates:[{status:'approved'}]})];assert.equal(await f.owner.startReview(),false);assert.equal(f.writes(),0);assert.equal(f.changed,0);assert.equal(f.owner.snapshot().state,'started');
});
test('malformed, foreign, ambiguous and unsupported metadata remains unavailable',async t=>{
 for(const value of [null,{assistantId:id(99),relationships:[]},{assistantId:id(4),relationships:[{userId:id(9)}]},{assistantId:id(4),relationships:[{},{}]}]){const f=fixture();t.after(()=>f.owner.dispose());f.hook=async()=>({handled:true,value});assert.equal((await f.owner.readFact(intent())).state,'unavailable');assert.equal(f.owner.snapshot().state,'unavailable');assert.equal(await f.owner.startReview(),false);assert.equal(f.writes(),0);}
 const f=fixture();t.after(()=>f.owner.dispose());for(const mutate of [row=>row.status='unknown',row=>row.userId=id(9),row=>row.assistantId=id(9),row=>row.revision=0,row=>row.candidates=[{status:'unknown'}]]){const row=f.row();mutate(row);f.rows=[row];assert.equal((await f.owner.readFact(intent())).state,'unavailable');}
});
test('authority or server failure is unavailable and never triggers privileged recovery or automatic retry',async t=>{
 for(const code of [401,403,409,423,503]){const f=fixture();t.after(()=>f.owner.dispose());f.hook=async()=>{throw Object.assign(Error('PRIVATE SERVER DETAILS'),{status:code});};await f.owner.open(intent());assert.equal(f.owner.snapshot().state,'unavailable');assert.equal(f.calls.length,1);assert.equal(f.writes(),0);assert.doesNotMatch(f.anchor.textContent,/PRIVATE SERVER DETAILS/);}
});
test('scalar-only capture, protected, hidden, disconnected and missing owner bindings cannot read or write',async t=>{
 for(const mutate of [f=>delete f.scope.binding,f=>delete f.scope.projection,f=>f.live=false,f=>f.document.hidden=true,f=>f.document.documentElement.dataset.audienceProtected='true',f=>f.anchor.remove(),f=>f.anchor.hidden=true]){const f=fixture();t.after(()=>f.owner.dispose());mutate(f);assert.equal(await f.owner.open(intent()),false);assert.equal((await f.owner.readFact(intent())).state,'unavailable');assert.equal(await f.owner.startReview(),false);assert.equal(f.calls.length,0);}
});
test('impersonating is unavailable with no relationship reads, writes or fabricated subject override',async t=>{
 const f=fixture();t.after(()=>f.owner.dispose());f.scope.effectiveUserId=id(9);assert.equal(f.owner.available(),false);assert.equal(f.owner.destination('relationship').state,'unavailable');assert.equal(await f.owner.open(intent()),false);assert.equal((await f.owner.readFact(intent())).state,'unavailable');assert.equal(await f.owner.startReview(),false);assert.equal(f.calls.length,0);assert.match(f.anchor.textContent,/own current account/);
});
test('transition from self to impersonating retires old read before it can publish or send actions',async t=>{
 const f=fixture(),held=deferred(),entered=deferred();t.after(()=>f.owner.dispose());f.rows=[f.row()];f.hook=async()=>{entered.resolve();return {handled:true,value:await held.promise};};const old=f.owner.readFact(intent());await entered.promise;f.scope.effectiveUserId=id(10);held.resolve({assistantId:id(4),relationships:[f.row({userId:id(1)})]});assert.equal((await old).state,'unavailable');assert.equal(f.owner.snapshot().state,'unavailable');assert.equal(f.writes(),0);assert.equal(await f.owner.open(intent()),false);assert.equal(f.calls.length,1);
});
test('only caller intent expiring during initial open GET retires pending review before publication',async t=>{
 const f=fixture(),held=deferred(),entered=deferred();t.after(()=>f.owner.dispose());let live=true;f.hook=async()=>{entered.resolve();return {handled:true,value:await held.promise};};const opening=f.owner.open({isCurrent:()=>live});await entered.promise;live=false;held.resolve({assistantId:id(4),relationships:[]});assert.equal(await opening,false);assert.equal(f.owner.snapshot().reviewOpen,false);assert.equal(f.owner.snapshot().state,'unavailable');assert.equal(f.writes(),0);
});
test('draft decisions recheck intent and original scope before opening or reading',async t=>{
 const f=fixture(),held=deferred(),entered=deferred();t.after(()=>f.owner.dispose());f.navigation=async request=>{entered.resolve();await held.promise;request.proceed();return true;};const pending=f.owner.open(intent());await entered.promise;f.scope.endpointRevision++;held.resolve();assert.equal(await pending,false);assert.equal(f.calls.length,0);
});
test('account, endpoint, role, Assistant and protection retirement during pre-start GET prevents POST',async t=>{
 for(const name of ['lifestream-auth','lifestream-user-context','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience','lifestream-effective-subject']){const f=fixture(),held=deferred(),entered=deferred();t.after(()=>f.owner.dispose());await f.owner.open(intent());f.hook=async()=>{entered.resolve();return {handled:true,value:await held.promise};};const starting=f.owner.startReview();await entered.promise;f.window.dispatchEvent(new Event(name));held.resolve({assistantId:id(4),relationships:[]});assert.equal(await starting,false);assert.equal(f.writes(),0);assert.equal(f.changed,0);assert.equal(f.owner.snapshot().reviewOpen,false);}
});
test('unannounced endpoint, persona, relationship, session and private owner changes fence pre-start reads',async t=>{
 for(const mutate of [f=>f.scope.endpointRevision++,f=>f.scope.profileRevision++,f=>f.scope.binding={},f=>f.scope.projection={},f=>f.scope.authorityRevision++,f=>f.scope.contextGeneration++,f=>f.scope.sessionId=id(99),f=>f.scope.contextRef=id(99),f=>f.scope.assistantId=id(99),f=>f.scope.profileId=id(99),f=>f.scope.relationship={id:id(7),revision:3}]){const f=fixture(),held=deferred(),entered=deferred();t.after(()=>f.owner.dispose());await f.owner.open(intent());f.hook=async()=>{entered.resolve();return {handled:true,value:await held.promise};};const starting=f.owner.startReview();await entered.promise;mutate(f);held.resolve({assistantId:id(4),relationships:[]});assert.equal(await starting,false);assert.equal(f.writes(),0);}
});
test('already dispatched start has no stale success, follow-up request, context publication or retry',async t=>{
 const f=fixture(),held=deferred(),entered=deferred();t.after(()=>f.owner.dispose());await f.owner.open(intent());f.hook=async(path,options)=>{if(options){entered.resolve();return {handled:true,value:await held.promise};}};const starting=f.owner.startReview();await entered.promise;f.window.dispatchEvent(new Event('lifestream-auth'));held.resolve({relationship:f.row({revision:1})});assert.equal(await starting,false);assert.equal(f.writes(),1);assert.equal(f.changed,0);assert.equal(f.owner.snapshot().state,'unavailable');assert.equal(await f.owner.startReview(),false);assert.equal(f.writes(),1);
});
test('uncertain start outcome requires explicit original-scope refresh before further action',async t=>{
 const f=fixture();t.after(()=>f.owner.dispose());await f.owner.open(intent());f.hook=async(path,options)=>{if(options)throw Error('private network');};assert.equal(await f.owner.startReview(),false);assert.equal(f.writes(),1);assert.match(f.anchor.textContent,/outcome is unconfirmed/);assert.equal(await f.owner.startReview(),false);assert.equal(f.writes(),1);assert.doesNotMatch(f.anchor.textContent,/private network/);
});
test('visibility return recovers actual Review control without reading or restoring metadata',async t=>{
 const f=fixture();t.after(()=>f.owner.dispose());await f.owner.open(intent());const count=f.calls.length;f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));assert.equal(f.button('Review relationship setup').disabled,true);f.document.hidden=false;f.document.dispatchEvent(new Event('visibilitychange'));assert.equal(f.button('Review relationship setup').disabled,false);assert.equal(f.button('Start relationship review').disabled,true);assert.equal(f.calls.length,count);assert.match(f.anchor.textContent,/unavailable until explicitly checked/);
});
test('disposal fences a held read, removes controls and never sends writes',async()=>{
 const f=fixture(),held=deferred(),entered=deferred();f.hook=async()=>{entered.resolve();return {handled:true,value:await held.promise};};const opening=f.owner.open(intent());await entered.promise;f.owner.dispose();held.resolve({assistantId:id(4),relationships:[]});assert.equal(await opening,false);assert.equal(f.anchor.children.length,0);assert.equal(await f.owner.startReview(),false);assert.equal(f.writes(),0);
});
test('actual checklist reminder skip/resume stays local and ordinary conversation remains independent',async t=>{
 const f=fixture();t.after(()=>f.owner.dispose());f.rows=[f.row({candidates:[{status:'approved',content:'ACCEPTED'}]})];const before=structuredClone(f.rows),checklistAnchor=f.document.createElement('section');f.document.body.append(checklistAnchor);
 const scope=()=>({...f.scope,userContext:{contextRef:id(6),context:{actorId:id(1),authenticatedSessionId:id(2),effectiveUserId:id(1),generation:1,authorityRevision:1}}});
 const checklist=installDailySetupChecklist({anchor:checklistAnchor,scope,readFacts:async request=>({scopeKey:request.scopeKey,facts:[await f.owner.readFact(request)]}),resolveDestination:id=>id==='relationship'?f.owner.destination(id):id==='conversation'?{state:'supported',open:async request=>{if(!request.isCurrent())return false;f.returned++;return true;}}:null,document:f.document,window:f.window});t.after(()=>checklist.dispose());
 await checklist.refresh();const count=f.calls.length;assert.equal(checklist.skip('intake'),true);assert.equal(checklist.resume('intake'),true);assert.equal(f.calls.length,count);assert.equal(f.writes(),0);assert.deepEqual(f.rows,before);await checklistAnchor.all('button').find(n=>n.textContent==='Return to conversation').click();assert.equal(f.returned,1);assert.equal(f.writes(),0);
});

for(const outcome of ['success','stale','unavailable'])test('actual draft coordinator retains pending open until its unawaited GET settles: '+outcome,async t=>{
 const f=fixture(),held=deferred(),entered=deferred(),coordinator=createSettingsDraftCoordinator({document:f.document,window:f.window});t.after(()=>{coordinator.dispose();f.owner.dispose();});f.navigation=request=>coordinator.requestNavigation(request);let live=true,settled=false;f.hook=async()=>{entered.resolve();return {handled:true,value:await held.promise};};const opening=f.owner.open({isCurrent:()=>live}).then(value=>{settled=true;return value;});await entered.promise;await new Promise(resolve=>setImmediate(resolve));assert.equal(settled,false);if(outcome==='stale')live=false;if(outcome==='unavailable')held.reject(Error('Unavailable'));else held.resolve({assistantId:id(4),relationships:[]});assert.equal(await opening,outcome!=='stale');assert.equal(f.owner.snapshot().reviewOpen,outcome!=='stale');assert.equal(f.owner.snapshot().state,outcome==='success'?'pending':'unavailable');assert.equal(f.writes(),0);
});
for(const outcome of ['cancel','retire'])test('actual dirty draft '+outcome+' makes no relationship request or mutation',async t=>{
 const f=fixture(),coordinator=createSettingsDraftCoordinator({document:f.document,window:f.window});t.after(()=>{coordinator.dispose();f.owner.dispose();});coordinator.register({id:'existing-settings-draft',destination:'settings',scope:()=>JSON.stringify([f.scope.principalId,f.scope.endpointRevision]),isDirty:()=>true,discard(){},focus(){}});f.navigation=request=>coordinator.requestNavigation(request);const opening=f.owner.open(intent());assert.equal(f.calls.length,0);if(outcome==='cancel')f.document.body.all('button').find(n=>n.textContent==='Keep editing').click();else{f.scope.endpointRevision++;f.window.dispatchEvent(new Event('lifestream-session-context'));}assert.equal(await opening,false);assert.equal(f.calls.length,0);assert.equal(f.owner.snapshot().reviewOpen,false);
});
