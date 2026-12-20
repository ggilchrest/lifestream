import test from 'node:test';
import assert from 'node:assert/strict';
import {installDailyProcessingJobs,projectMemoryProcessing} from '../owners/processing-jobs.js';
import {installDailyLearningOutcomes} from '../owners/learning-outcomes.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const held=()=>{let resolve;const promise=new Promise(done=>resolve=done);return {promise,resolve};};
function fixture(combined=false){
 const document=new EventTarget(),window=new EventTarget();document.hidden=false;document.documentElement={dataset:{audienceProtected:'false'}};
 class Element extends EventTarget{
  constructor(tag){super();this.tagName=tag;this.children=[];this.hidden=false;this.disabled=false;this.text='';this.attributes={};}
  get isConnected(){return this===document.body||!!this.parent?.isConnected;}
  append(...nodes){for(const node of nodes){node.remove();node.parent=this;this.children.push(node);}}
  replaceChildren(...nodes){for(const node of this.children)node.parent=null;this.children=[];this.append(...nodes);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(node=>node!==this);this.parent=null;}
  set textContent(value){this.text=String(value);this.replaceChildren();}
  get textContent(){return this.text+this.children.map(node=>node.textContent).join(' ');}
  setAttribute(name,value){this.attributes[name]=String(value);}
  closest(){for(let node=this;node;node=node.parent)if(node.hidden||node.inert)return node;return null;}
  find(tag){return this.children.flatMap(node=>[...(node.tagName===tag?[node]:[]),...node.find(tag)]);}
 }
 document.createElement=tag=>new Element(tag);document.body=new Element('body');const anchor=document.createElement('div');document.body.append(anchor);
 const session={principalId:id(1),sessionId:id(2),adminExpiresAt:'2099-01-01T00:00:00Z'},envelope={},controller={read:()=>envelope,readScopeState:()=>({phase:'ready',busy:false})},projection={readBindingMetadata:()=>({principalId:id(1),effectiveUserId:id(1),endpointId:id(5),endpointRevision:1,sessionRevision:1})},auth={mode:'local-password',session};
 window.lifestreamAuth=auth;window.lifestreamUserContext=controller;window.lifestreamShellScope=projection;
 const owner={binding:{controller,session,envelope},projection,principalId:id(1),sessionId:id(2),effectiveUserId:id(1),assistantId:id(3),profileId:id(4),profileRevision:1,endpointId:id(5),endpointRevision:1,sessionRevision:1,contextRef:id(6),contextGeneration:1,authorityRevision:1,epoch:0,relationship:{id:id(7),userId:id(1),status:'active',revision:1}};
 let value={policy:{enabled:false,revision:0},jobs:[],visual:{payload:'PRIVATE VISUAL'}},live=true,hook=null,captureHook=null,currentHook=null;const calls=[];
 const learning={schemaVersion:'1.0.0',state:{recordType:'experienceState',schemaVersion:'1.0.0',scope:{principalId:id(1),assistantId:id(3),relationshipId:id(7)},revision:1,epoch:1,configuration:{enabled:false,frozen:false},items:[]},jobs:[],lineage:[],selections:[]};
 const options={anchor,document,window,authentication:auth,controller,projection,capture:()=>{captureHook?.();return owner;},isCurrentOwner:()=>{currentHook?.();return live;},api:async(path,options)=>{calls.push({path,options});return hook?hook(path,options):structuredClone(path.startsWith('/api/admin/')?learning:value);}};
 const view=combined?installDailyLearningOutcomes(options):installDailyProcessingJobs(options);
 return {view,anchor,document,window,owner,session,envelope,controller,projection,auth,calls,learning,get value(){return value;},set value(v){value=v;},set live(v){live=v;},set hook(v){hook=v;},set captureHook(v){captureHook=v;},set currentHook(v){currentHook=v;},get button(){return anchor.find('button').find(v=>/memory processing/.test(v.textContent));},get text(){return anchor.textContent;},job(state,extra={}){return {id:'a'.repeat(64),state,result:null,reason:'PRIVATE REASON',createdAt:1790000000000,...extra};}};
}
const settle=()=>Promise.resolve();
const own=(t,combined=false)=>{const f=fixture(combined);t.after(()=>f.view.dispose());return f;};
test('mount is inert; explicit exact GET needs no selected chat and distinguishes empty from off',async t=>{
 const f=own(t);assert.equal(f.calls.length,0);assert.match(f.text,/not been checked/);assert.equal(f.owner.conversationId,undefined);assert.equal(await f.button.onclick(),true);assert.equal(f.calls[0].path,'/api/runtime/v1/memory?assistantId='+id(3)+'&relationshipId='+id(7));assert.equal(f.calls[0].options.method,'GET');assert.equal(f.calls[0].options.body,undefined);assert.match(f.text,/Automatic memory off/);assert.match(f.text,/No recent automatic memory work/);assert.doesNotMatch(f.text,/PRIVATE VISUAL/);
});
test('loading and duplicate clicks do not imply completion or duplicate/activate work',async t=>{
 const f=own(t),r=held();f.hook=()=>r.promise;const loading=f.view.refresh();await settle();assert.match(f.text,/Checking memory processing/);assert.equal(f.button.disabled,true);assert.equal(await f.view.refresh(),false);assert.equal(f.calls.length,1);r.resolve(f.value);assert.equal(await loading,true);assert.equal(f.button.disabled,false);
});
test('all nine persisted states show distinct dated outcomes with incomplete latest20 coverage',async t=>{
 const f=own(t);f.value.policy.enabled=true;f.value.jobs=['queued','running','prepared','saved','needsReview','noMemory','failed','cancelled','expired'].map(s=>f.job(s));await f.view.refresh();for(const s of ['Queued — not saved yet','Processing — not saved yet','Prepared — not saved yet','Saved','Awaiting review — not saved as active memory','Finished — no memory saved','Failed — no successful outcome confirmed','Cancelled','Expired','latest 20 jobs','not a complete history','Result counts unavailable'])assert.ok(f.text.includes(s),s);assert.ok(f.text.includes(new Date(1790000000000).toLocaleString(undefined,{dateStyle:'medium',timeStyle:'short'})));assert.match(f.text,/later corrections or forgetting/i);assert.doesNotMatch(f.text,/PRIVATE REASON|aaaaaaaa/);assert.equal(f.anchor.find('ol')[0].attributes['aria-label'],'Recent memory processing');
});
test('only bounded receipt counts are retained and displayed, never raw IDs, result, HTML or visual payloads',async t=>{
 const f=own(t);f.value.jobs=[f.job('saved',{result:JSON.stringify({activeCount:2,reviewCount:1,rejectedItemCount:3,memoryIds:['SECRET ID'],unexpected:'<img src=x onerror=bad()>'})})];await f.view.refresh();assert.match(f.text,/2 saved at completion, 1 awaiting review at completion, 3 rejected candidates/);assert.doesNotMatch(f.text,/SECRET|PRIVATE|<img/);assert.equal(f.anchor.find('img').length,0);assert.deepEqual(Object.keys(projectMemoryProcessing(f.value).jobs[0]),['state','createdAt','counts']);assert.equal(JSON.stringify(projectMemoryProcessing(f.value)).includes('SECRET'),false);
});
test('denied or unavailable is not off/empty; no automatic retry, logout, reauthentication or write',async t=>{
 for(const status of [401,403,409,422,423,503]){const f=own(t);f.value.jobs=[f.job('saved')];await f.view.refresh();f.hook=()=>{throw Object.assign(Error('PRIVATE ERROR'),{status,code:'administration_freshness_required'});};assert.equal(await f.view.refresh(),false);assert.match(f.text,/could not be checked/);assert.doesNotMatch(f.text,/Saved|PRIVATE ERROR|No recent/);assert.equal(f.auth.session,f.session);assert.equal(f.document.documentElement.dataset.audienceProtected,'false');assert.equal(f.calls.length,2);assert.ok(f.calls.every(c=>c.options.method==='GET'));}
});
test('invalid snapshots fail closed without replacing other Library records',async t=>{
 for(const mutate of [v=>v.jobs=Array(21).fill(v.jobs[0]),v=>v.policy.enabled='yes',v=>v.jobs[0].id='uuid-not-hash',v=>v.jobs[0].state='completed',v=>v.jobs[0].createdAt='2026-01-01',v=>v.jobs[0].createdAt=8640000000000001,v=>v.jobs[0].result='{',v=>v.jobs[0].result='[]',v=>v.jobs[0].result=JSON.stringify({activeCount:-1}),v=>v.jobs[0].result=JSON.stringify({activeCount:7}),v=>v.jobs[0].result=' '.repeat(8193),v=>v.visual.payload='x'.repeat(262145)]){const f=own(t),sibling=f.document.createElement('p');sibling.textContent='Existing Library record';f.anchor.append(sibling);f.value.jobs=[f.job('saved')];mutate(f.value);assert.equal(await f.view.refresh(),false);assert.match(f.text,/could not be checked/);assert.match(f.text,/Existing Library record/);assert.equal(f.calls.length,1);}
});
test('Lock/account/all currentness events clear and abort; return never automatically reads or republishes',async t=>{
 for(const name of ['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience']){const f=own(t);f.value.jobs=[f.job('saved')];await f.view.refresh();const r=held();f.hook=()=>r.promise;const old=f.view.refresh();await settle();f.document.documentElement.dataset.audienceProtected='true';f.window.dispatchEvent(new Event(name));assert.equal(f.calls[1].options.signal.aborted,true);assert.doesNotMatch(f.text,/Saved/);r.resolve(f.value);assert.equal(await old,false);f.document.documentElement.dataset.audienceProtected='false';f.window.dispatchEvent(new Event(name));assert.equal(f.calls.length,2);assert.doesNotMatch(f.text,/Saved/);}
});
test('unannounced session/profile/relationship/endpoint changes cannot admit delayed results',async t=>{
 for(const mutate of [f=>f.owner.endpointRevision++,f=>f.owner.sessionRevision++,f=>f.owner.profileRevision++,f=>f.owner.contextGeneration++,f=>f.owner.authorityRevision++,f=>f.owner.contextRef=id(99),f=>f.owner.relationship.revision++,f=>f.owner.relationship.id=id(99),f=>f.owner.binding.envelope={},f=>f.owner.binding.session={...f.session},f=>f.window.lifestreamAuth={...f.auth},f=>f.live=false]){const f=own(t),r=held();f.hook=()=>r.promise;const old=f.view.refresh();await settle();mutate(f);r.resolve({...f.value,jobs:[f.job('saved')]});assert.equal(await old,false);assert.doesNotMatch(f.text,/Saved/);assert.equal(f.calls.length,1);}
});
test('original owner/readers are pinned before capture and rechecked after capture',async t=>{
 for(const mutate of [f=>f.window.lifestreamAuth={},f=>f.window.lifestreamUserContext={},f=>f.window.lifestreamShellScope={},f=>f.controller.read=()=>{throw Error('alternate');},f=>f.controller.readScopeState=()=>{},f=>f.projection.readBindingMetadata=()=>{}]){const f=own(t);let captured=0;f.captureHook=()=>captured++;mutate(f);assert.equal(await f.view.refresh(),false);assert.equal(captured,0);assert.equal(f.calls.length,0);}
 const f=own(t);f.captureHook=()=>{f.projection.readBindingMetadata=()=>{};};assert.equal(await f.view.refresh(),false);assert.equal(f.calls.length,0);
});
test('retirement inside original current-owner callback cannot dispatch or admit a reply',async t=>{
 for(const mutate of [f=>f.auth.session={...f.session},f=>f.owner.binding.envelope={},f=>f.document.documentElement.dataset.audienceProtected='true']){const f=own(t);f.currentHook=()=>mutate(f);assert.equal(await f.view.refresh(),false);assert.equal(f.calls.length,0);const g=own(t),r=held();g.hook=()=>r.promise;const old=g.view.refresh();await settle();g.currentHook=()=>mutate(g);r.resolve({...g.value,jobs:[g.job('saved')]});assert.equal(await old,false);assert.doesNotMatch(g.text,/Saved/);assert.equal(g.calls.length,1);}
});
test('hidden/inert/detached/protected/expired/foreign or inactive contexts cannot inspect',async t=>{
 for(const mutate of [f=>f.document.hidden=true,f=>f.document.documentElement.dataset.audienceProtected='true',f=>f.anchor.remove(),f=>f.anchor.hidden=true,f=>f.anchor.inert=true,f=>f.owner.effectiveUserId=id(99),f=>f.owner.relationship.userId=id(99),f=>f.owner.relationship.status='skipped',f=>f.session.adminExpiresAt='2000-01-01T00:00:00Z',f=>delete f.session.adminExpiresAt]){const f=own(t);mutate(f);assert.equal(await f.view.refresh(),false);assert.equal(f.calls.length,0);assert.equal(f.button.disabled,true);}
});
test('actual admin expiry clears loaded/pending inspection but retains ordinary Auth',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:1000000});const f=own(t);f.session.adminExpiresAt=new Date(Date.now()+100).toISOString();f.value.jobs=[f.job('saved')];await f.view.refresh();assert.match(f.text,/Saved/);const r=held();f.hook=()=>r.promise;const old=f.view.refresh();await settle();t.mock.timers.tick(101);assert.equal(f.calls[1].options.signal.aborted,true);r.resolve(f.value);assert.equal(await old,false);assert.doesNotMatch(f.text,/Saved/);assert.equal(f.auth.session,f.session);assert.equal(f.button.disabled,true);
});
test('read deadline settles without transport cooperation; late reply cannot publish or retry',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=own(t),r=held();f.hook=()=>r.promise;const old=f.view.refresh();await settle();t.mock.timers.tick(6001);assert.equal(await old,false);assert.equal(f.calls[0].options.signal.aborted,true);assert.match(f.text,/could not be checked/);r.resolve({...f.value,jobs:[f.job('saved')]});await settle();assert.doesNotMatch(f.text,/Saved/);assert.equal(f.calls.length,1);assert.equal(f.button.disabled,false);
});
test('visibility and disposal clear data, do not revive cached results and own pending lifetime',async t=>{
 const f=own(t);f.value.jobs=[f.job('saved')];await f.view.refresh();f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));assert.doesNotMatch(f.text,/Saved/);f.document.hidden=false;f.document.dispatchEvent(new Event('visibilitychange'));assert.equal(f.calls.length,1);const r=held();f.hook=()=>r.promise;const old=f.view.refresh();await settle();f.view.dispose();assert.equal(f.calls[1].options.signal.aborted,true);r.resolve(f.value);assert.equal(await old,false);assert.equal(f.anchor.children.length,0);assert.equal(await f.view.refresh(),false);assert.equal(f.calls.length,2);
});
test('Library outcome owner mounts independent memory and learning reads and disposes both',async t=>{
 const f=own(t,true);assert.equal(f.calls.length,0);assert.ok(f.button);assert.match(f.text,/No learning results loaded/);f.value.jobs=[f.job('saved')];await f.button.onclick();assert.match(f.text,/Saved/);assert.match(f.text,/No learning results loaded/);assert.equal(f.calls.length,1);await f.view.refresh();assert.match(f.text,/Learning off/);assert.match(f.text,/Saved/);assert.ok(f.calls[1].path.endsWith('/experience/v1'));f.view.dispose();assert.equal(f.anchor.children.length,0);assert.ok(f.calls.every(c=>c.options.method==='GET'));
});
