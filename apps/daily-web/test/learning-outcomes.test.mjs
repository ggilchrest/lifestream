import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';
import {installDailyLearningOutcomes} from '../owners/learning-outcomes.js';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const held=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
function fixture(){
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
 const owner={binding:{controller:{},session:{adminExpiresAt:'2099-01-01T00:00:00Z'},envelope:{}},projection:{},principalId:id(1),sessionId:id(2),effectiveUserId:id(1),assistantId:id(3),profileId:id(4),profileRevision:1,endpointId:id(5),endpointRevision:1,sessionRevision:1,contextRef:id(6),contextGeneration:1,authorityRevision:1,epoch:0,relationship:{id:id(7),userId:id(1),status:'active',revision:1}};
 const scope={principalId:id(1),assistantId:id(3),relationshipId:id(7)};
 let value={schemaVersion:'1.0.0',state:{recordType:'experienceState',schemaVersion:'1.0.0',scope,revision:1,epoch:1,configuration:{enabled:false,frozen:false},items:[]},jobs:[],lineage:[],selections:[]},live=true,hook=null;const calls=[];
 const view=installDailyLearningOutcomes({anchor,document,window,capture:()=>owner,isCurrentOwner:()=>live,api:async(path,options)=>{calls.push({path,options});return hook?hook(path,options):structuredClone(value);}});
 return {view,anchor,document,window,owner,calls,get value(){return value;},set value(next){value=next;},set live(next){live=next;},set hook(next){hook=next;},get button(){return anchor.find('button')[0];},get text(){return anchor.textContent;},item(extra={}){return {id:'item-1',kind:'question',statement:'Synthetic retained question',nextStep:'Compare the two synthetic examples',disposition:'open',uncertainty:'medium',...extra};},job(state){return {recordType:'job',scope:{...scope},state,attempts:1};},choice(selected,observedOutput){return {recordType:'selection',selected,observedOutput};}};
}

test('mount is inert; explicit inspection uses only the original exact GET and keeps off distinct from unavailable',async t=>{
 const f=fixture();t.after(()=>f.view.dispose());assert.equal(f.calls.length,0);assert.match(f.text,/No learning results loaded/);
 assert.equal(await f.button.onclick(),true);assert.equal(f.calls.length,1);assert.equal(f.calls[0].path,`/api/admin/v1/assistants/${id(3)}/relationships/${id(7)}/experience/v1`);assert.equal(f.calls[0].options.method,'GET');assert.equal(f.calls[0].options.body,undefined);assert.match(f.text,/Learning off/);assert.match(f.text,/No background jobs/);
 f.value.state.configuration={enabled:true,frozen:true};await f.view.refresh();assert.match(f.text,/Learning frozen/);
 f.value.state.configuration.frozen=false;await f.view.refresh();assert.match(f.text,/Learning enabled/);assert.ok(f.calls.every(call=>call.options.method==='GET'));
});
test('job outcomes and conversational selection remain distinct from observed reply and model-quality claims',async t=>{
 const f=fixture();t.after(()=>f.view.dispose());f.value.state.items=[f.item()];f.value.jobs=['queued','running','published','noChange','failed','cancelled','invalidated'].map(state=>f.job(state));f.value.selections=[f.choice('item-1',false),f.choice(null,true)];
 assert.equal(await f.view.refresh(),true);for(const label of ['Queued','Running','Published','Completed with no change','Failed','Cancelled','Invalidated','Selected: Synthetic retained question','No completed reply observed','No item selected · Completed reply observed'])assert.ok(f.text.includes(label),label);assert.equal(f.calls.length,1);
});
test('invalidated items and selections never display their removed statement or next step',async t=>{
 const f=fixture();t.after(()=>f.view.dispose());f.value.state.items=[f.item({statement:'REMOVED PRIVATE STATEMENT',nextStep:'REMOVED PRIVATE PLAN',disposition:'invalidated'})];f.value.selections=[f.choice('item-1',false)];await f.view.refresh();assert.doesNotMatch(f.text,/REMOVED PRIVATE/);assert.match(f.text,/Item no longer retained/);assert.match(f.text,/Selected item no longer retained/);
});
test('untrusted strings are plain text, with no HTML parsing or origin-ledger rendering',async t=>{
 const f=fixture();t.after(()=>f.view.dispose());f.value.state.items=[f.item({statement:'<img src=x onerror=unsafe()>',nextStep:'<script>unsafe()</script>'})];f.value.lineage=[{summary:'PRIVATE ORIGIN LEDGER'}];await f.view.refresh();assert.match(f.text,/<img src=x/);assert.equal(f.anchor.find('img').length,0);assert.equal(f.anchor.find('script').length,0);assert.doesNotMatch(f.text,/PRIVATE ORIGIN LEDGER/);
});
test('denials and transport failures clear previous content and never retry, request credentials or mutate',async t=>{
 for(const status of [401,403,409,423,503]){const f=fixture();t.after(()=>f.view.dispose());f.value.state.items=[f.item()];await f.view.refresh();f.hook=()=>{throw Object.assign(Error('PRIVATE SERVER DETAIL'),{status});};assert.equal(await f.view.refresh(),false);assert.doesNotMatch(f.text,/Synthetic retained question|PRIVATE SERVER DETAIL/);assert.match(f.text,/unavailable for this account or session/);assert.equal(f.calls.length,2);assert.ok(f.calls.every(call=>call.options.method==='GET'));}
});
test('foreign, malformed and oversized snapshots fail closed without replacing the existing Library',async t=>{
 for(const change of [v=>v.state.scope.principalId=id(99),v=>v.state.scope.relationshipId=id(99),v=>v.state.scope.assistantId=id(99),v=>v.jobs=[{recordType:'job',scope:{...v.state.scope,principalId:id(99)},state:'published',attempts:1}],v=>v.state.configuration.enabled='yes',v=>v.state.items=Array.from({length:129},()=>({})),v=>v.jobs=Array.from({length:33},()=>({})),v=>v.selections=[{recordType:'selection',selected:'x',observedOutput:'yes'}],v=>v.extra='x'.repeat(262145),v=>v.state.items=[{statement:'malformed'}]]){const f=fixture();t.after(()=>f.view.dispose());const memory=f.document.createElement('p');memory.textContent='Existing memory list';f.anchor.append(memory);change(f.value);assert.equal(await f.view.refresh(),false);assert.match(f.text,/Existing memory list/);assert.match(f.text,/unavailable for this account or session/);assert.equal(f.calls.length,1);}
});
test('every original owner/protection event clears loaded data and aborts pending work without automatic GET',async t=>{
 for(const name of ['lifestream-auth','lifestream-user-context','lifestream-effective-subject','lifestream-assistant','lifestream-relationship','lifestream-session-context','lifestream-shell-scope','lifestream-audience']){const f=fixture();t.after(()=>f.view.dispose());f.value.state.items=[f.item()];await f.view.refresh();const pending=held();f.hook=()=>pending.promise;const old=f.view.refresh();f.window.dispatchEvent(new Event(name));assert.equal(f.calls[1].options.signal.aborted,true);assert.doesNotMatch(f.text,/Synthetic retained question/);pending.resolve(f.value);assert.equal(await old,false);assert.doesNotMatch(f.text,/Synthetic retained question/);assert.equal(f.calls.length,2);}
});
test('unannounced changes to exact identity, relationship, session and endpoint reject a delayed response',async t=>{
 for(const change of [f=>f.owner.endpointRevision++,f=>f.owner.profileRevision++,f=>f.owner.authorityRevision++,f=>f.owner.contextGeneration++,f=>f.owner.relationship.revision++,f=>f.owner.relationship.id=id(99),f=>f.owner.sessionId=id(99),f=>f.owner.contextRef=id(99),f=>f.owner.projection={},f=>f.owner.binding.session={},f=>f.owner.binding.envelope={},f=>f.live=false]){const f=fixture();t.after(()=>f.view.dispose());f.value.state.items=[f.item()];const pending=held();f.hook=()=>pending.promise;const old=f.view.refresh();change(f);pending.resolve(f.value);assert.equal(await old,false);assert.doesNotMatch(f.text,/Synthetic retained question/);assert.equal(f.calls.length,1);}
});
test('protected, hidden, detached, inactive or impersonated contexts make no request',async t=>{
 for(const change of [f=>f.document.hidden=true,f=>f.document.documentElement.dataset.audienceProtected='true',f=>f.anchor.hidden=true,f=>f.anchor.remove(),f=>f.owner.relationship.status='skipped',f=>f.owner.effectiveUserId=id(99),f=>f.owner.relationship.userId=id(99),f=>delete f.owner.binding.session.adminExpiresAt,f=>f.owner.binding.session.adminExpiresAt='2000-01-01T00:00:00Z',f=>f.live=false]){const f=fixture();t.after(()=>f.view.dispose());change(f);assert.equal(await f.view.refresh(),false);assert.equal(f.calls.length,0);assert.equal(f.button.disabled,true);}
});
test('visibility, disposal and return never republish cached results or initiate a request',async t=>{
 const f=fixture();t.after(()=>f.view.dispose());f.value.state.items=[f.item()];await f.view.refresh();f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));assert.doesNotMatch(f.text,/Synthetic retained question/);f.document.hidden=false;f.document.dispatchEvent(new Event('visibilitychange'));assert.equal(f.calls.length,1);const pending=held();f.hook=()=>pending.promise;const old=f.view.refresh();f.view.dispose();assert.equal(f.calls[1].options.signal.aborted,true);pending.resolve(f.value);assert.equal(await old,false);assert.equal(f.anchor.children.length,0);assert.equal(await f.view.refresh(),false);assert.equal(f.calls.length,2);
});
test('a second click while inspection is pending cannot duplicate work',async t=>{
 const f=fixture();t.after(()=>f.view.dispose());const pending=held();f.hook=()=>pending.promise;const old=f.view.refresh();assert.equal(await f.view.refresh(),false);assert.equal(f.calls.length,1);pending.resolve(f.value);assert.equal(await old,true);assert.equal(f.calls.length,1);
});
test('read deadline aborts pending inspection and requires a new explicit refresh',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=fixture();t.after(()=>f.view.dispose());const pending=held();f.hook=()=>pending.promise;const old=f.view.refresh();t.mock.timers.tick(6001);assert.equal(f.calls[0].options.signal.aborted,true);assert.match(f.text,/could not be loaded/);assert.equal(f.calls.length,1);pending.resolve(f.value);assert.equal(await old,false);assert.doesNotMatch(f.text,/Snapshot loaded/);
});
test('original administrative expiry clears this inspection without changing ordinary conversation scope',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:1000000});const f=fixture();t.after(()=>f.view.dispose());f.owner.binding.session.adminExpiresAt=new Date(Date.now()+100).toISOString();f.value.state.items=[f.item()];await f.view.refresh();assert.match(f.text,/Synthetic retained question/);t.mock.timers.tick(101);assert.doesNotMatch(f.text,/Synthetic retained question/);assert.equal(f.button.disabled,true);assert.equal(f.calls.length,1);assert.equal(f.document.documentElement.dataset.audienceProtected,'false');assert.equal(await f.view.refresh(),false);assert.equal(f.calls.length,1);
});
test('queued close from the prior dialog cannot retire a newly opened Library owner',async t=>{
 const old=fixture(),replacement=fixture();t.after(()=>old.view.dispose());t.after(()=>replacement.view.dispose());
 const source=readFileSync(new URL('../app.js',import.meta.url),'utf8'),retirement=source.split('\n').find(line=>line.startsWith('function retireLibraryOwners(){')),start=source.indexOf("$('workspace-dialog').addEventListener('close',()=>{if(!$('workspace-dialog').open){retireLibraryOwners();"),handler=source.slice(start,source.indexOf(';document.querySelector',start))+';';
 assert.ok(retirement);assert.notEqual(start,-1);
 const dialog=new EventTarget();dialog.open=false;const context=createContext({learningOutcomes:old.view,autonomyReview:null,memoryControls:null,libraryIntent:null,$:()=>dialog,retireLibraryIntent:()=>{}});runInContext(retirement+'\n'+handler,context);
 runInContext('retireLibraryOwners()',context);dialog.open=true;context.learningOutcomes=replacement.view;replacement.value.state.items=[replacement.item()];await replacement.view.refresh();dialog.dispatchEvent(new Event('close'));assert.match(replacement.text,/Synthetic retained question/);assert.equal(context.learningOutcomes,replacement.view);
 dialog.open=false;dialog.dispatchEvent(new Event('close'));assert.equal(context.learningOutcomes,null);assert.equal(replacement.anchor.children.length,0);
});
