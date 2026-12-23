import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {installDailyMemoryJobRetry} from '../owners/memory-job-retry.js';
import {createSettingsDraftCoordinator} from '../owners/settings-draft.js';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const job=(state='failed',extras={})=>({id:'a'.repeat(64),state,result:null,createdAt:1790000000000,reason:'PRIVATE_REASON',...extras});
const dto=(jobs=[job()])=>({policy:{enabled:false,revision:0},jobs,visual:{private:'PRIVATE_VISUAL'}});
const held=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
const tick=async()=>{for(let n=0;n<10;n++)await Promise.resolve();};
function fixture({realCoordinator=false}={}){
 const document=new EventTarget(),window=new EventTarget();document.hidden=false;document.documentElement={dataset:{audienceProtected:'false'}};
 class Element extends EventTarget{
  constructor(tag){super();this.tagName=tag;this.children=[];this.hidden=false;this.inert=false;this.disabled=false;this.text='';this.attrs={};this.dataset={};}
  get isConnected(){return this===document.body||!!this.parent?.isConnected;}
  append(...nodes){for(const n of nodes){n.remove();n.parent=this;this.children.push(n);}}
  replaceChildren(...nodes){for(const n of this.children)n.parent=null;this.children=[];this.append(...nodes);}
  remove(){if(this.parent)this.parent.children=this.parent.children.filter(n=>n!==this);this.parent=null;}
  set textContent(value){this.text=String(value);this.replaceChildren();}get textContent(){return this.text+this.children.map(n=>n.textContent).join(' ');}
  setAttribute(n,v){this.attrs[n]=String(v);}closest(){for(let n=this;n;n=n.parent)if(n.hidden||n.inert)return n;return null;}
  showModal(){this.open=true;}getClientRects(){return this.isConnected?[{}]:[];}
  querySelectorAll(tag){return this.find(tag);}
  find(tag){return this.children.flatMap(n=>[...(n.tagName===tag?[n]:[]),...n.find(tag)]);}focus(){document.activeElement=this;}scrollIntoView(){}
 }
 document.createElement=tag=>new Element(tag);document.body=new Element('body');const anchor=document.createElement('section');document.body.append(anchor);
 const controller={read:()=>owner.binding.envelope,readScopeState:()=>({phase:'ready',busy:false})},projection={readBindingMetadata:()=>Object.fromEntries(['principalId','effectiveUserId','endpointId','endpointRevision','sessionRevision'].map(n=>[n,owner[n]]))},session={principalId:id(1),sessionId:id(2),owner:true,adminExpiresAt:'2099-01-01T00:00:00Z'};
 window.lifestreamAuth={mode:'local-password',session};window.lifestreamUserContext=controller;window.lifestreamShellScope=projection;
 const owner={binding:{controller,session,envelope:{}},projection,principalId:id(1),sessionId:id(2),effectiveUserId:id(1),assistantId:id(3),profileId:id(4),profileRevision:1,endpointId:id(5),endpointRevision:1,sessionRevision:1,contextRef:id(6),contextGeneration:1,authorityRevision:1,epoch:0,relationship:{id:id(7),userId:id(1),status:'active',revision:1}};
 const calls=[],order=[];let live=true,hook=null,captureHook=null,currentHook=null,registered;
 const coordinator=realCoordinator?createSettingsDraftCoordinator({document,window}):null;
 const install=()=>installDailyMemoryJobRetry({anchor,document,window,authentication:window.lifestreamAuth,controller,projection,capture:()=>{captureHook?.();return owner;},isCurrentOwner:()=>{currentHook?.();return live;},draftCoordinator:{register(o){registered=o;return coordinator?.register(o)??(()=>{});}},api:async(path,options)=>{const body=options.body?JSON.parse(options.body):null;calls.push({path,options,body});order.push(body?'retry':'inspect');return hook?hook(body,options):dto();}});
 const view=install();
 return {view,install,owner,window,document,anchor,calls,order,coordinator,get registered(){return registered;},get text(){return anchor.textContent;},set live(v){live=v;},set hook(v){hook=v;},set captureHook(v){captureHook=v;},set currentHook(v){currentHook=v;},button(label){const b=anchor.find('button').find(n=>n.textContent===label);assert.ok(b,label);return b;},click(label,trusted=true){return this.button(label).onclick({isTrusted:trusted});},review(){return this.click('Review extraction retry');},confirm(){return this.click('Confirm extraction retry');}};
}
const own=t=>{const f=fixture();t.after(()=>f.view.dispose());return f;};
const inspect=f=>{f.view.open();return f.click('Check failed memory work');};
const prepare=async f=>{assert.equal(await inspect(f),true);assert.equal(f.review(),true);};
const posts=f=>f.calls.filter(c=>c.body);
test('mount and open are inert; only explicit scoped GET loads bounded failed jobs without a selected chat',async t=>{
 const f=own(t);assert.equal(f.anchor.children[0].hidden,true);assert.equal(await f.click('Check failed memory work'),false);assert.equal(f.view.open(),true);assert.equal(f.anchor.children[0].hidden,false);assert.equal(f.calls.length,0);await inspect(f);assert.equal(f.calls.length,1);assert.equal(f.calls[0].path,'/api/runtime/v1/memory?assistantId='+id(3)+'&relationshipId='+id(7));assert.equal(f.calls[0].options.method,'GET');assert.equal(f.calls[0].options.body,undefined);assert.match(f.text,/Automatic memory off/);assert.match(f.text,/latest 20/);assert.doesNotMatch(f.text,/PRIVATE|aaaaaaaa/);assert.equal(f.registered.isDirty(),false);
});
test('review, cancel and trusted confirmation dispatch only the original selected-job retry shape',async t=>{
 const f=own(t);await prepare(f);assert.equal(f.registered.isDirty(),true);assert.equal(posts(f).length,0);f.click('Keep failed work');assert.equal(await f.confirm(),false);assert.equal(f.registered.isDirty(),false);f.review();assert.equal(await f.confirm(),true);assert.equal(posts(f).length,1);assert.deepEqual(posts(f)[0].body,{assistantId:id(3),relationshipId:id(7),operation:'retry',id:'a'.repeat(64)});assert.equal(posts(f)[0].path,'/api/runtime/v1/memory');assert.match(f.text,/Retry request accepted/);assert.match(f.text,/saving are not confirmed/);assert.equal(await f.confirm(),false);assert.equal(f.anchor.find('button').filter(b=>b.textContent==='Review extraction retry').length,0);assert.equal(f.registered.isDirty(),false);
});
test('untrusted checks, reviews and confirmations cannot inspect or send',async t=>{
 const f=own(t);assert.equal(await f.click('Check failed memory work',false),false);assert.equal(f.calls.length,0);await inspect(f);assert.equal(f.click('Review extraction retry',false),false);f.review();assert.equal(await f.click('Confirm extraction retry',false),false);assert.equal(posts(f).length,0);
});
test('only failed snapshot jobs are selectable; other states are never retry candidates',async t=>{
 const f=own(t);f.hook=()=>dto(['queued','running','prepared','saved','needsReview','noMemory','cancelled','expired'].map((state,n)=>job(state,{id:String(n).repeat(64)})));assert.equal(await inspect(f),true);assert.match(f.text,/No failed extraction/);assert.equal(f.anchor.find('button').filter(b=>b.textContent==='Review extraction retry').length,0);assert.equal(posts(f).length,0);
});
test('duplicate IDs, malformed metadata and unbounded or private values never produce a review',async t=>{
 for(const kind of ['duplicate','id','state','date','result','count','size','policy'])await t.test(kind,async t=>{const f=own(t);f.hook=()=>{const v=dto();if(kind==='duplicate')v.jobs.push(job());if(kind==='id')v.jobs[0].id='bad';if(kind==='state')v.jobs[0].state='invented';if(kind==='date')v.jobs[0].createdAt=-1;if(kind==='result')v.jobs[0].result='PRIVATE_INVALID_JSON';if(kind==='count')v.jobs[0].result='{"activeCount":999}';if(kind==='size')v.jobs=Array(21).fill(job());if(kind==='policy')v.policy.enabled='yes';return v;};assert.equal(await inspect(f),false);assert.match(f.text,/could not be checked/);assert.doesNotMatch(f.text,/PRIVATE|aaaaaaaa/);assert.equal(posts(f).length,0);});
});
test('failed, malformed and definitive refused responses do not claim accepted processing or saving',async t=>{
 for(const kind of ['disconnect','malformed','403','409','422','500'])await t.test(kind,async t=>{const f=own(t);await prepare(f);f.hook=()=>{if(kind==='malformed')return {};throw Object.assign(Error('original refusal'),{status:Number(kind)});};assert.equal(await f.confirm(),false);assert.doesNotMatch(f.text,/Retry request accepted/);f.hook=()=>dto();await inspect(f);const ambiguous=['disconnect','malformed','500'].includes(kind);assert.equal(f.review(),!ambiguous);assert.equal(posts(f).length,1);if(ambiguous){assert.match(f.text,/unconfirmed/);assert.equal(f.button('Review extraction retry').disabled,true);} });
});
test('ambiguous retry survives same-scope close, hide, event, renewal and disposal/remount; inspect cannot reconcile it',async t=>{
 for(const lifecycle of ['close','hidden','event','renewal','remount'])await t.test(lifecycle,async t=>{const f=fixture();let view=f.view;t.after(()=>view.dispose());await prepare(f);f.hook=()=>{throw Error('lost result');};assert.equal(await f.confirm(),false);
  if(lifecycle==='close')view.invalidate();if(lifecycle==='hidden'){f.document.hidden=true;f.document.dispatchEvent(new Event('visibilitychange'));f.document.hidden=false;}if(lifecycle==='event')f.window.dispatchEvent(new Event('lifestream-session-context'));if(lifecycle==='renewal'){f.owner.epoch++;f.owner.contextRef=id(80);f.window.dispatchEvent(new Event('lifestream-user-context'));}if(lifecycle==='remount'){view.dispose();view=f.install();}assert.equal(view.open(),true);assert.match(f.text,/unconfirmed/);f.hook=()=>dto();assert.equal(await inspect(f),true);assert.equal(f.review(),false);assert.equal(posts(f).length,1);
 });
});
test('uncertainty is per server-owned principal/Assistant/relationship/job; a separate failed job stays separately reviewable',async t=>{
 const f=own(t);await prepare(f);f.hook=()=>{throw Error('lost result');};await f.confirm();f.hook=()=>dto([job(),job('failed',{id:'b'.repeat(64)})]);await inspect(f);const buttons=f.anchor.find('button').filter(b=>b.textContent==='Review extraction retry');assert.equal(buttons[0].disabled,true);assert.equal(buttons[0].onclick({isTrusted:true}),false);assert.equal(buttons[1].disabled,false);assert.equal(buttons[1].onclick({isTrusted:true}),true);f.click('Keep failed work');const original=f.owner.relationship;f.owner.relationship={...original,id:id(80)};f.view.invalidate();await inspect(f);assert.equal(f.review(),true);f.click('Keep failed work');f.owner.relationship=original;f.view.invalidate();await inspect(f);assert.equal(f.review(),false);assert.equal(posts(f).length,1);
});
test('invalidation of an already dispatched retry preserves uncertainty through late success or failure',async t=>{
 for(const result of ['success','failure'])await t.test(result,async t=>{const f=own(t);await prepare(f);const gate=held();f.hook=()=>gate.promise;const pending=f.confirm();await tick();assert.equal(posts(f).length,1);f.view.invalidate();assert.equal(posts(f)[0].options.signal.aborted,true);if(result==='success')gate.resolve(dto());else gate.reject(Error('late loss'));assert.equal(await pending,false);assert.doesNotMatch(f.text,/Retry request accepted/);f.hook=()=>dto();await inspect(f);assert.equal(f.review(),false);assert.match(f.text,/unconfirmed/);assert.equal(posts(f).length,1);});
});
test('cancelled before dispatch does not record a remote ambiguity and can be reviewed after a new check',async t=>{
 const f=own(t);await prepare(f);const pending=f.confirm();f.view.invalidate();assert.equal(await pending,false);assert.equal(posts(f).length,0);await prepare(f);assert.equal(await f.confirm(),true);assert.equal(posts(f).length,1);
});
test('duplicate confirm and inspection cannot race an outstanding original retry',async t=>{
 const f=own(t);await prepare(f);const gate=held();f.hook=()=>gate.promise;const pending=f.confirm();await tick();assert.equal(await f.confirm(),false);assert.equal(await inspect(f),false);assert.equal(posts(f).length,1);gate.resolve(dto());assert.equal(await pending,true);
});
test('all native self/private/current-method/owner gates apply before inspection and confirmation',async t=>{
 for(const change of ['actor','inactive','relationshipUser','profile','endpoint','session','auth','controller','projection','readMethod','metadataMethod','hidden','covered','detached','inert','expired','missingDeadline','unprovedNull'])await t.test(change,async t=>{const f=own(t);await prepare(f);if(change==='actor')f.owner.effectiveUserId=id(90);if(change==='inactive')f.owner.relationship.status='inactive';if(change==='relationshipUser')f.owner.relationship.userId=id(90);if(change==='profile')f.owner.profileRevision++;if(change==='endpoint')f.owner.endpointRevision++;if(change==='session')f.owner.sessionRevision++;if(change==='auth')f.window.lifestreamAuth={...f.window.lifestreamAuth};if(change==='controller')f.window.lifestreamUserContext={};if(change==='projection')f.window.lifestreamShellScope={};if(change==='readMethod')f.owner.binding.controller.read=()=>f.owner.binding.envelope;if(change==='metadataMethod')f.owner.projection.readBindingMetadata=()=>({});if(change==='hidden')f.document.hidden=true;if(change==='covered')f.document.documentElement.dataset.audienceProtected='true';if(change==='detached')f.anchor.remove();if(change==='inert')f.anchor.inert=true;if(change==='expired')f.owner.binding.session.adminExpiresAt='2000-01-01T00:00:00Z';if(change==='missingDeadline')delete f.owner.binding.session.adminExpiresAt;if(change==='unprovedNull')f.owner.binding.session.adminExpiresAt=null;assert.equal(await f.confirm(),false);assert.equal(posts(f).length,0);});
});
test('explicit original personal persistent owner policy works; expiry still retires finite authority',async t=>{
 t.mock.timers.enable({apis:['setTimeout']});const f=own(t),s=f.owner.binding.session;s.adminExpiresAt=null;s.sessionPolicy={schemaVersion:'personal-daily-session-policy/1',scope:'installationOwner',expiration:'untilRevoked',windowFocusRequired:false};assert.equal(f.view.available(),true);await prepare(f);assert.equal(await f.confirm(),true);delete s.sessionPolicy;s.adminExpiresAt=new Date(Date.now()+2000).toISOString();await inspect(f);t.mock.timers.tick(2000);assert.match(f.text,/not been checked/);assert.equal(f.anchor.find('button').filter(b=>b.textContent==='Review extraction retry').length,0);
});
test('read timeout is bounded and does not become a retry; mutation timeout blocks late success and future review',async t=>{
 for(const mutation of [false,true])await t.test(String(mutation),async t=>{t.mock.timers.enable({apis:['setTimeout']});const f=own(t);if(mutation)await prepare(f);const gate=held();f.hook=()=>gate.promise;const pending=mutation?f.confirm():inspect(f);await tick();t.mock.timers.tick(6000);assert.equal(await pending,false);assert.equal(f.calls.at(-1).options.signal.aborted,true);gate.resolve(dto());await tick();f.hook=()=>dto();await inspect(f);assert.equal(f.review(),!mutation);assert.equal(posts(f).length,mutation?1:0);});
});
test('real draft decision discards unsent review under inert background without sending; unknown retry does not trap navigation',async t=>{
 const f=fixture({realCoordinator:true});t.after(()=>{f.view.dispose();f.coordinator.dispose();});await prepare(f);let navigated=false;const pending=f.coordinator.requestNavigation({from:'settings',to:'conversation',proceed:()=>{navigated=true;}});assert.equal(f.anchor.inert,true);const discard=f.document.body.find('button').find(b=>b.dataset.settingsDraftAction==='discard');assert.ok(discard);discard.dispatchEvent(new Event('click'));await tick();assert.equal(await pending,true);assert.equal(navigated,true);assert.equal(posts(f).length,0);await prepare(f);f.hook=()=>{throw Error('lost result');};await f.confirm();assert.equal(await f.coordinator.requestNavigation({from:'settings',to:'conversation',proceed(){}}),true);assert.equal(f.registered.isDirty(),false);
});

test('retirement inside original owner capture or currentness cannot dispatch even an inspection',async t=>{
 for(const port of ['captureHook','currentHook'])await t.test(port,async t=>{const f=own(t);f[port]=()=>{f[port]=null;f.view.invalidate();};assert.equal(await inspect(f),false);assert.equal(f.calls.length,0);});
});
test('late failed-job metadata cannot populate a changed relationship or protected view',async t=>{
 for(const change of ['relationship','protected'])await t.test(change,async t=>{const f=own(t),gate=held();f.hook=()=>gate.promise;const pending=inspect(f);await tick();if(change==='relationship')f.owner.relationship={...f.owner.relationship,id:id(80)};else{f.document.documentElement.dataset.audienceProtected='true';f.window.dispatchEvent(new Event('lifestream-audience'));}gate.resolve(dto());assert.equal(await pending,false);assert.equal(f.anchor.find('button').filter(b=>b.textContent==='Review extraction retry').length,0);assert.doesNotMatch(f.text,/Failed work queued/);assert.equal(posts(f).length,0);});
});
test('actual Settings tabs preserve an unsent review for Keep editing or Discard',async t=>{
 const f=fixture({realCoordinator:true});t.after(()=>{f.view.dispose();f.coordinator.dispose();});
 const source=readFileSync(new URL('../app.js',import.meta.url),'utf8');
 const route=source.slice(source.indexOf('async function changeSettingsTab('),source.indexOf('\nfor(const tab of settingsTabs)'));
 let selected='general';
 const navigate=new Function('getSettingsDraftCoordinator','selectSettingsTab','settingsDialog','$','closeDialog','privateDisplayBinding',
   'let settingsTab="general",settingsTabRevision=0;'+route+';return changeSettingsTab;')(
    ()=>f.coordinator,name=>{selected=name;},{open:true},()=>f.anchor,()=>{},()=>null);
 await prepare(f);
 const first=navigate('library');
 const keep=f.document.body.find('button').find(b=>b.dataset.settingsDraftAction==='keep');assert.ok(keep);keep.dispatchEvent(new Event('click'));
 assert.equal(await first,false);assert.equal(selected,'general');assert.equal(f.registered.isDirty(),true);assert.equal(posts(f).length,0);
 const second=navigate('library');
 const discard=f.document.body.find('button').find(b=>b.dataset.settingsDraftAction==='discard');assert.ok(discard);discard.dispatchEvent(new Event('click'));
 assert.equal(await second,true);assert.equal(selected,'library');assert.equal(f.registered.isDirty(),false);assert.equal(posts(f).length,0);
});
test('actual Settings Escape discards an unsent review without retrying the job',async t=>{
 const f=fixture({realCoordinator:true});t.after(()=>{f.view.dispose();f.coordinator.dispose();});const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
 const closeSource=app.slice(app.indexOf('async function requestCloseSettings(){'),app.indexOf('async function readCheckedSetupFacts('));
 const registration=app.split('\n').filter(line=>/settingsDialog\.addEventListener\('(close|cancel)',\(\)=>memoryJobRetry\?\.invalidate\(\)\);/.test(line)).join('\n');assert.ok(registration.includes("'close'"));
 const settingsDialog=Object.assign(new EventTarget(),{open:true,contains:()=>false,close(){this.open=false;this.dispatchEvent(new Event('close'));}});
 new Function('settingsDialog','memoryJobRetry','getSettingsDraftCoordinator','$',registration+'\n'+closeSource)(settingsDialog,f.view,()=>f.coordinator,()=>null);
 await prepare(f);const escape=new Event('cancel',{cancelable:true});settingsDialog.dispatchEvent(escape);assert.equal(escape.defaultPrevented,true);await tick();
 assert.equal(settingsDialog.open,false);assert.equal(f.registered.isDirty(),false);assert.equal(posts(f).length,0);
});

function replaceSession(f){
 const auth=f.window.lifestreamAuth,next={...auth.session,sessionId:id(81)};
 auth.session=next;f.owner.binding.session=next;f.owner.sessionId=next.sessionId;f.owner.binding.envelope={};f.owner.contextRef=id(82);f.owner.contextGeneration++;f.owner.authorityRevision++;f.owner.epoch++;
 f.window.dispatchEvent(new Event('lifestream-auth'));return auth;
}
test('same server-owned job remains unconfirmed after fresh login, current inspection and owner remount',async t=>{
 for(const remount of [false,true])await t.test(String(remount),async t=>{
  const f=fixture();let view=f.view;t.after(()=>view.dispose());await prepare(f);f.hook=()=>{throw Error('lost retry response');};assert.equal(await f.confirm(),false);assert.equal(posts(f).length,1);const auth=f.window.lifestreamAuth;replaceSession(f);assert.equal(f.window.lifestreamAuth,auth);
  if(remount){view.dispose();view=f.install();}assert.equal(view.open(),true);f.hook=()=>dto();assert.equal(await f.click('Check failed memory work'),true);assert.match(f.text,/unconfirmed/);assert.equal(f.button('Review extraction retry').disabled,true);assert.equal(f.review(),false);assert.equal(await f.confirm(),false);assert.equal(posts(f).length,1);
 });
});
test('late success, loss or definitive refusal from a retired login cannot clear job uncertainty',async t=>{
 for(const result of ['success','loss','refusal'])await t.test(result,async t=>{
  const f=own(t);await prepare(f);const gate=held();f.hook=()=>gate.promise;const pending=f.confirm();await tick();assert.equal(posts(f).length,1);replaceSession(f);assert.equal(posts(f)[0].options.signal.aborted,true);
  if(result==='success')gate.resolve(dto());else gate.reject(Object.assign(Error('retired response'),result==='refusal'?{status:403}:{}));assert.equal(await pending,false);assert.doesNotMatch(f.text,/Retry request accepted/);f.hook=()=>dto();assert.equal(await inspect(f),true);assert.equal(f.review(),false);assert.match(f.text,/unconfirmed/);assert.equal(posts(f).length,1);
 });
});
test('retained job uncertainty grants no authority to a new login; a denied inspection cannot reconcile it',async t=>{
 const f=own(t);await prepare(f);f.hook=()=>{throw Error('lost retry response');};await f.confirm();replaceSession(f);f.live=false;assert.equal(f.view.available(),false);const reads=f.calls.length;assert.equal(await inspect(f),false);assert.equal(f.calls.length,reads);f.live=true;f.hook=()=>{throw Object.assign(Error('current server denied inspection'),{status:403});};assert.equal(await inspect(f),false);assert.equal(posts(f).length,1);f.hook=()=>dto();assert.equal(await inspect(f),true);assert.equal(f.review(),false);assert.match(f.text,/unconfirmed/);
});
test('different authorized principal, Assistant, relationship or job is independent after login replacement',async t=>{
 for(const different of ['principal','assistant','relationship','job'])await t.test(different,async t=>{
  const f=own(t);await prepare(f);f.hook=()=>{throw Error('lost retry response');};await f.confirm();replaceSession(f);const original={principalId:f.owner.principalId,assistantId:f.owner.assistantId,relationship:{...f.owner.relationship}};
  if(different==='principal'){f.owner.principalId=f.owner.effectiveUserId=id(90);f.owner.binding.session.principalId=id(90);f.owner.relationship.userId=id(90);}if(different==='assistant')f.owner.assistantId=id(90);if(different==='relationship')f.owner.relationship={...f.owner.relationship,id:id(90)};
  f.hook=()=>dto([job('failed',different==='job'?{id:'b'.repeat(64)}:{})]);assert.equal(await inspect(f),true);assert.equal(f.review(),true);assert.equal(await f.confirm(),true);assert.equal(posts(f).length,2);
  f.owner.principalId=f.owner.effectiveUserId=original.principalId;f.owner.binding.session.principalId=original.principalId;f.owner.assistantId=original.assistantId;f.owner.relationship=original.relationship;f.view.invalidate();f.hook=()=>dto();assert.equal(await inspect(f),true);assert.equal(f.review(),false);assert.equal(posts(f).length,2);
 });
});
test('cancel before dispatch and stale unsent review stay separate from job uncertainty after login replacement',async t=>{
 for(const state of ['cancelledBeforeDispatch','unsentReview'])await t.test(state,async t=>{const f=own(t);await prepare(f);if(state==='cancelledBeforeDispatch'){const pending=f.confirm();f.view.invalidate();assert.equal(await pending,false);}replaceSession(f);assert.equal(await f.confirm(),false);assert.equal(posts(f).length,0);await prepare(f);assert.equal(await f.confirm(),true);assert.equal(posts(f).length,1);});
});
