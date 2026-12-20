import test from 'node:test';
import assert from 'node:assert/strict';
import {installDailySetupChecklist} from '../owners/setup-checklist.js';

const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function dom(){
 const document=new EventTarget();document.hidden=false;document.documentElement={dataset:{audienceProtected:'false'}};
 class Element{
  constructor(tag){this.tagName=tag;this.children=[];this.dataset={};this.attributes={};this.text='';this.disabled=false;this.hidden=false;}
  get isConnected(){return this===document.body||!!this.parent?.isConnected;}
  append(...nodes){for(const node of nodes){node.remove();node.parent=this;this.children.push(node);}}
  replaceChildren(...nodes){for(const child of this.children)child.parent=null;this.children=[];this.append(...nodes);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}
  setAttribute(name,value){this.attributes[name]=String(value);}
  set textContent(value){this.text=String(value);this.replaceChildren();}
  get textContent(){return this.text+this.children.map(n=>n.textContent).join(' ');}
  all(tag){return this.children.flatMap(node=>[...(node.tagName===tag?[node]:[]),...node.all(tag)]);}
  click(){return this.disabled?false:this.onclick?.();}
  focus(){document.activeElement=this;}
 }
 document.createElement=tag=>new Element(tag);document.body=new Element('body');const anchor=new Element('aside');document.body.append(anchor);return {document,window:new EventTarget(),anchor};
}
function fixture(){
 const ui=dom(),accepted=Object.freeze({account:'existing-account',assistant:'accepted-Tifa',profile:'accepted-persona',revision:7});
 const f={...ui,accepted,reads:0,opened:[],writes:0,capture:0,output:0,pairing:0,interceptRead:null,interceptOpen:null,unavailable:new Set(['camera','voice','pairing'])};
 f.scope={principalId:'actor-A',sessionId:'session-A',assistantId:'accepted-Tifa',profileId:'accepted-persona',profileRevision:7,relationshipId:'relationship-A',endpointRef:'endpoint-A',endpointRevision:1,contextGeneration:2,scopeFence:0,userContext:{contextRef:'context-A',context:{actorId:'actor-A',effectiveUserId:'actor-A',authenticatedSessionId:'session-A',generation:1,authorityRevision:1}}};
 f.facts=[['account','complete'],['assistant','complete'],['device','complete'],['privacy','missing'],['profile','missing'],['relationship','complete'],['intake','missing'],['camera','unavailable'],['voice','unavailable'],['appearance','complete'],['pairing','unavailable'],['notifications','missing']].map(([id,state])=>({id,state,basis:'opaque-'+id+'-1'}));
 f.install=()=>installDailySetupChecklist({...ui,scope:()=>f.scope,readFacts:async intent=>{f.reads++;return f.interceptRead?f.interceptRead(intent):{scopeKey:intent.scopeKey,facts:structuredClone(f.facts)};},resolveDestination:id=>f.unavailable.has(id)?null:{state:'supported',open:async intent=>{if(f.interceptOpen)return f.interceptOpen(intent);if(!intent.isCurrent())return false;f.opened.push(id);return true;}}});
 f.checklist=f.install();f.button=label=>ui.anchor.all('button').find(n=>n.textContent===label);f.row=id=>ui.anchor.all('li').find(n=>n.dataset.setupStep===id);f.read=id=>f.checklist.snapshot().steps.find(n=>n.id===id);
 return f;
}

test('mount is inert; existing account, accepted Assistant and persona remain unchanged through explicit refresh/navigation',async t=>{
 const f=fixture();t.after(()=>f.checklist.dispose());assert.equal(f.reads,0);assert.deepEqual(f.opened,[]);const accepted=structuredClone(f.accepted);
 assert.equal(await f.checklist.refresh(),true);assert.equal(f.reads,1);assert.equal(f.read('assistant').state,'completed');assert.equal(f.read('account').state,'completed');assert.equal(f.button('Review Selected Assistant'),undefined);
 await f.button('Review Intake').click();assert.deepEqual(f.opened,['intake']);assert.deepEqual(f.accepted,accepted);assert.equal(f.scope.profileRevision,7);assert.deepEqual([f.writes,f.capture,f.output,f.pairing],[0,0,0,0]);
});

test('complete, missing, unavailable and owner-supplied changed facts render without inventing configuration',async t=>{
 const f=fixture();t.after(()=>f.checklist.dispose());f.facts.find(n=>n.id==='device').state='changed';await f.checklist.refresh();
 assert.equal(f.read('device').state,'changed');assert.equal(f.read('privacy').state,'missing');assert.equal(f.read('camera').state,'unavailable');assert.equal(f.read('appearance').state,'completed');assert.match(f.row('device').textContent,/Changed/);assert.equal(f.button('Review Camera'),undefined);assert.match(f.row('camera').textContent,/unavailable here/);
 const details=f.anchor.all('details')[0];assert.equal(details.open,undefined);assert.match(details.textContent,/Completed setup/);assert.equal(details.all('button').length,0);
});

test('skipping optional intake is reminder-only; explicit resume restores its action and keeps keyboard focus',async t=>{
 const f=fixture();t.after(()=>f.checklist.dispose());await f.checklist.refresh();await f.button('Skip Intake for now').click();assert.equal(f.read('intake').state,'missing');assert.equal(f.read('intake').skipped,true);assert.equal(f.document.activeElement,f.button('Resume Intake reminder'));assert.deepEqual(f.opened,[]);
 await f.button('Resume Intake reminder').click();assert.equal(f.read('intake').skipped,false);assert.equal(f.document.activeElement,f.button('Review Intake'));assert.deepEqual(f.opened,[]);assert.equal(f.checklist.skip('assistant'),false);assert.equal(f.checklist.skip('unknown'),false);
});

test('ordinary conversation remains independently available after all optional reminders are skipped',async t=>{
 const f=fixture();t.after(()=>f.checklist.dispose());await f.checklist.refresh();for(const step of f.checklist.snapshot().steps.filter(n=>n.optional&&n.state!=='completed'))assert.equal(f.checklist.skip(step.id),true);
 assert.equal(f.button('Return to conversation').disabled,false);await f.button('Return to conversation').click();assert.deepEqual(f.opened,['conversation']);assert.equal(f.writes+f.capture+f.output+f.pairing,0);assert.equal(f.read('privacy').state,'missing');
});

test('same-scope resume preserves skipped reminders only while each owner basis stays current',async t=>{
 const f=fixture();t.after(()=>f.checklist.dispose());await f.checklist.refresh();f.checklist.skip('intake');f.checklist.skip('profile');f.facts.find(n=>n.id==='profile').basis='opaque-profile-2';f.facts.find(n=>n.id==='profile').state='changed';f.window.dispatchEvent(new Event('lifestream-setup-facts'));
 assert.equal(f.checklist.snapshot().checked,false);await f.checklist.refresh();assert.equal(f.read('intake').skipped,true);assert.equal(f.read('profile').skipped,false);assert.equal(f.read('profile').state,'changed');assert.equal(f.read('device').state,'completed');
});

test('account, endpoint, role and protection broadcasts clear facts and skips before late responses arrive',async t=>{
 for(const event of ['lifestream-auth','lifestream-user-context','lifestream-shell-scope','lifestream-audience','lifestream-effective-subject']){
  const f=fixture(),hold=deferred();t.after(()=>f.checklist.dispose());await f.checklist.refresh();f.checklist.skip('intake');let request;f.interceptRead=intent=>{request=intent;return hold.promise;};const loading=f.checklist.refresh();await tick();f.window.dispatchEvent(new Event(event));assert.equal(f.checklist.snapshot().checked,false);assert.equal(f.read('intake').skipped,false);assert.equal(request.isCurrent(),false);hold.resolve({scopeKey:request.scopeKey,facts:f.facts});assert.equal(await loading,false);assert.equal(f.checklist.snapshot().checked,false);
 }
});

test('unannounced endpoint/revision changes are also fenced and never carry a prior scope reminder',async t=>{
 const f=fixture(),hold=deferred();t.after(()=>f.checklist.dispose());await f.checklist.refresh();f.checklist.skip('intake');let request;f.interceptRead=intent=>{request=intent;return hold.promise;};const old=f.checklist.refresh();await tick();f.scope={...f.scope,endpointRef:'endpoint-B',endpointRevision:2};hold.resolve({scopeKey:request.scopeKey,facts:f.facts});assert.equal(await old,false);assert.equal(f.checklist.snapshot().checked,false);assert.equal(f.read('intake').skipped,false);
});

test('late prior-account success or failure cannot overwrite a newly checked current scope',async t=>{
 for(const fail of [false,true]){
  const f=fixture(),hold=deferred();t.after(()=>f.checklist.dispose());let request;f.interceptRead=intent=>{request=intent;return hold.promise;};const old=f.checklist.refresh();await tick();f.scope={...f.scope,principalId:'actor-B',sessionId:'session-B',userContext:{contextRef:'context-B',context:{actorId:'actor-B',effectiveUserId:'actor-B',authenticatedSessionId:'session-B',generation:2,authorityRevision:2}}};f.window.dispatchEvent(new Event('lifestream-user-context'));f.interceptRead=null;assert.equal(await f.checklist.refresh(),true);if(fail)hold.reject(Error('Private old-account error'));else hold.resolve({scopeKey:request.scopeKey,facts:f.facts});assert.equal(await old,false);assert.equal(f.checklist.snapshot().checked,true);assert.doesNotMatch(f.anchor.textContent,/Private old-account/);
 }
});

test('in-flight navigation rechecks the current owner immediately after a draft decision',async t=>{
 const f=fixture(),hold=deferred(),entered=deferred();t.after(()=>f.checklist.dispose());await f.checklist.refresh();f.interceptOpen=async intent=>{entered.resolve();await hold.promise;if(intent.isCurrent())f.opened.push(intent.stepId);return intent.isCurrent();};const opened=f.button('Review Intake').click();await entered.promise;f.scope.userContext.context.authorityRevision++;f.window.dispatchEvent(new Event('lifestream-user-context'));hold.resolve();assert.equal(await opened,false);assert.deepEqual(f.opened,[]);assert.equal(f.checklist.snapshot().navigating,false);
});

test('unknown/private fields stay out of the UI and malformed or mismatched facts are unavailable',async t=>{
 const f=fixture();t.after(()=>f.checklist.dispose());f.facts.push({id:'private-user-name',state:'complete',basis:'private-token'});f.facts[0].help='Private profile body';await f.checklist.refresh();assert.doesNotMatch(f.anchor.textContent,/private-user-name|private-token|Private profile body|opaque-/);assert.doesNotMatch(JSON.stringify(f.checklist.snapshot()),/opaque-|actor-A|accepted-Tifa/);
 for(const response of [{scopeKey:'wrong-scope',facts:f.facts},null,{facts:[]}]){f.interceptRead=intent=>response;assert.equal(await f.checklist.refresh(),false);assert.ok(f.checklist.snapshot().steps.every(n=>n.state==='unavailable'));}
 f.interceptRead=intent=>({scopeKey:intent.scopeKey,facts:[{id:'intake',state:'approved',basis:'x'}]});assert.equal(await f.checklist.refresh(),false);
});

test('read failure does not manufacture completion or disable an independently admitted conversation',async t=>{
 const f=fixture();t.after(()=>f.checklist.dispose());f.interceptRead=()=>{throw Error('Private service body');};assert.equal(await f.checklist.refresh(),false);assert.equal(f.checklist.snapshot().checked,false);assert.doesNotMatch(f.anchor.textContent,/Private service body/);await f.button('Return to conversation').click();assert.deepEqual(f.opened,['conversation']);
});

test('impersonated setup identifies the active account and real administrator without exposing scope keys',async t=>{
 const f=fixture();t.after(()=>f.checklist.dispose());f.scope.userContext.context.effectiveUserId='target-B';f.scope.userContext.impersonating=true;f.scope.userContext.actor={username:'Real administrator'};f.scope.userContext.effectiveUser={username:'Active target'};f.window.dispatchEvent(new Event('lifestream-user-context'));await f.checklist.refresh();assert.match(f.anchor.textContent,/Acting as Active target · real administrator: Real administrator/);assert.doesNotMatch(f.anchor.textContent,/actor-A|target-B|context-A/);
});

test('reload/remount reads current facts without replaying remembered intake, consent, capture or pairing',async()=>{
 const f=fixture();await f.checklist.refresh();f.checklist.skip('intake');f.checklist.dispose();f.checklist=f.install();assert.deepEqual(f.opened,[]);assert.equal(f.read('intake').skipped,false);assert.equal(f.checklist.snapshot().checked,false);await f.checklist.refresh();assert.equal(f.read('assistant').state,'completed');assert.equal(f.read('intake').state,'missing');assert.deepEqual([f.writes,f.capture,f.output,f.pairing],[0,0,0,0]);f.checklist.dispose();assert.equal(f.anchor.children.length,0);
});

test('protected/hidden/invalid scopes and disposal cannot publish or invoke late work',async()=>{
 const f=fixture(),hold=deferred();f.document.documentElement.dataset.audienceProtected='true';assert.equal(await f.checklist.refresh(),false);assert.equal(f.reads,0);assert.equal(f.button('Return to conversation').disabled,true);f.document.documentElement.dataset.audienceProtected='false';await f.checklist.refresh();f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));assert.equal(f.checklist.snapshot().scoped,false);f.document.hidden=false;
 let request;f.interceptRead=intent=>{request=intent;return hold.promise;};const pending=f.checklist.refresh();await tick();f.checklist.dispose();hold.resolve({scopeKey:request.scopeKey,facts:f.facts});assert.equal(await pending,false);assert.equal(await f.checklist.refresh(),false);assert.equal(f.checklist.snapshot().scoped,false);assert.equal(f.anchor.children.length,0);
});

test('visibility return re-enables actual buttons without reading facts or restoring prior reminders',async t=>{
 const f=fixture();t.after(()=>f.checklist.dispose());await f.checklist.refresh();f.checklist.skip('intake');const reads=f.reads;
 f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));
 assert.equal(f.button('Check current setup').disabled,true);assert.equal(f.button('Return to conversation').disabled,true);
 f.document.hidden=false;f.document.dispatchEvent(new Event('visibilitychange'));
 // Read DOM state before snapshot(), refresh() or any other synchronizing API.
 assert.equal(f.button('Check current setup').disabled,false);assert.equal(f.button('Return to conversation').disabled,false);
 assert.equal(f.row('assistant').dataset.setupState,'unavailable');assert.equal(f.button('Resume Intake reminder'),undefined);assert.equal(f.reads,reads);assert.deepEqual(f.opened,[]);assert.equal(f.writes+f.capture+f.output+f.pairing,0);
 assert.equal(await f.button('Check current setup').click(),true);assert.equal(f.reads,reads+1);assert.equal(f.read('assistant').state,'completed');assert.equal(f.read('intake').skipped,false);
});

test('visibility return with an unavailable genuine scope keeps buttons disabled without work',async t=>{
 const f=fixture();t.after(()=>f.checklist.dispose());await f.checklist.refresh();const reads=f.reads;f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));f.scope=null;f.document.hidden=false;f.document.dispatchEvent(new Event('visibilitychange'));
 assert.equal(f.button('Check current setup').disabled,true);assert.equal(f.button('Return to conversation').disabled,true);assert.equal(f.row('assistant').dataset.setupState,'unavailable');assert.equal(f.reads,reads);assert.deepEqual(f.opened,[]);
});
