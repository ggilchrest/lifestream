import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {Element} from './fixtures/daily-owners.mjs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const css=readFileSync(new URL('../styles.css',import.meta.url),'utf8');
const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const shell=readFileSync(new URL('../owners/shell.js',import.meta.url),'utf8');
const helpers=shell.slice(shell.indexOf('// Layout boxes'),shell.indexOf('// The activity pane'));

// Exercise the actual Daily controller and existing canonical focus helpers.
// DOM geometry is synthetic; no account, scope, media, provider or API is used.
class Node extends Element {
 constructor(tag,doc){super(tag,doc);this.disabled=false;this.tabIndex=tag==='button'?0:-1;}
 get parentElement(){return this.parentNode;}
 set inert(value){this._inert=!!value;if(value)this.attrs.inert='';else delete this.attrs.inert;}
 get inert(){return this._inert??false;}
 getClientRects(){let node=this;while(node){if(node.hidden||node.style.display==='none')return [];node=node.parentNode;}return [{}];}
}
function fixture(){
 const doc=new Node('document');doc.ownerDocument=doc;doc.body=new Node('body',doc);doc.append(doc.body);doc.createElement=tag=>new Node(tag,doc);
 const layout=doc.createElement('div'),navigation=doc.createElement('aside'),conversation=doc.createElement('main'),activity=doc.createElement('section'),backdrop=doc.createElement('button'),dialog=doc.createElement('dialog');doc.body.append(layout,backdrop,dialog);layout.append(navigation,conversation,activity);
 const opener=doc.createElement('button'),fallback=doc.createElement('button'),closer=doc.createElement('button'),first=doc.createElement('button'),last=doc.createElement('button');conversation.append(opener,fallback);navigation.append(closer,first,last);backdrop.hidden=true;activity.inert=true;opener.focus();
 let narrow=true;const win=new EventTarget();win.matchMedia=()=>({get matches(){return narrow;}});
 const context=vm.createContext({});vm.runInContext(helpers.replaceAll('export ',''),context);
 const install=vm.runInContext('typeof installDailyNavigationDrawer==="function"?installDailyNavigationDrawer:null',context);
 assert.equal(typeof install,'function','Actual Daily drawer composition must exist');
 const controller=install({navigation,opener,closer,backdrop,fallback:()=>[fallback],document:doc,window:win});
 const key=(key,shiftKey=false)=>{const event=new Event('keydown',{cancelable:true});Object.assign(event,{key,shiftKey});doc.dispatchEvent(event);return event;};
 return {doc,win,navigation,conversation,activity,backdrop,dialog,opener,closer,first,last,fallback,controller,key,setNarrow:value=>narrow=value};
}

test('the one genuine acting-context banner survives conversation-only layout hiding',()=>{
 const doc=new Element('document');doc.innerHTML=html;const banner=doc.querySelector('#acting-context');assert.ok(banner);assert.equal(doc.querySelectorAll('#acting-context').length,1);assert.equal(doc.querySelectorAll('#return-account').length,1);
 assert.equal(banner.closest('.conversation'),null,'Activity mode hides conversation: acting identity and Return must have an independent shell row');
 assert.match(css,/\.activity-expanded \.conversation\{display:none\}/);assert.match(css,/\.daily-shell\.show-activity \.conversation/);
 assert.match(css,/data-audience-protected[^\n]+#acting-context/,'The original immediate privacy cover must still cover the moved banner');
 assert.match(app,/\$\('return-account'\)\.onclick=run\(\(\)=>contextOwner\.returnToSelf\(\)\)/,'Return continues through the original current user-context owner');
});

test('actual Daily navigation handlers enter drawer and Escape restores the visible opener',()=>{
 const f=fixture();const body=app.slice(app.indexOf('function closeNavigation('),app.indexOf('function openDialog('));const context=vm.createContext({navigationDrawer:f.controller,$:id=>id==='navigation'?f.navigation:f.backdrop});vm.runInContext(body,context);
 vm.runInContext('showNavigation()',context);assert.equal(f.doc.activeElement,f.closer);assert.equal(f.navigation.classList.contains('open'),true);assert.equal(f.backdrop.hidden,false);assert.equal(f.opener.getAttribute('aria-expanded'),'true');assert.equal(f.conversation.inert,true);assert.equal(f.dialog.inert,true);
 assert.equal(f.key('Escape').defaultPrevented,true);assert.equal(f.navigation.classList.contains('open'),false);assert.equal(f.doc.activeElement,f.opener);assert.equal(f.conversation.inert,false);assert.equal(f.dialog.inert,false);assert.equal(f.activity.inert,true,'Preexisting inert state is restored');assert.equal(f.opener.getAttribute('aria-expanded'),'false');f.controller.dispose();
});

test('drawer Tab wrapping excludes disabled controls and restores inert state on close/dispose',()=>{
 const f=fixture();f.first.disabled=true;f.controller.open();f.last.focus();assert.equal(f.key('Tab').defaultPrevented,true);assert.equal(f.doc.activeElement,f.closer);f.key('Tab',true);assert.equal(f.doc.activeElement,f.last);
 f.controller.close();assert.equal(f.doc.activeElement,f.opener);f.controller.open();f.controller.dispose();assert.equal(f.backdrop.hidden,true);assert.equal(f.conversation.inert,false);assert.equal(f.dialog.inert,false);assert.equal(f.activity.inert,true);assert.equal(f.key('Escape').defaultPrevented,false);assert.equal(f.controller.open(),false);
});

test('viewport transition and modal opening never return focus to a hidden or inert control',()=>{
 const f=fixture();f.controller.open();f.last.focus();f.setNarrow(false);f.opener.style.display='none';f.win.dispatchEvent(new Event('resize'));assert.equal(f.navigation.classList.contains('open'),false);assert.equal(f.doc.activeElement,f.closer,'Visible desktop navigation control receives focus');assert.equal(f.dialog.inert,false);
 f.setNarrow(true);f.opener.style.display='';f.controller.open();f.controller.close();assert.equal(f.doc.activeElement,f.opener,'Closing before showModal supplies a visible browser focus-return target');assert.equal(f.dialog.inert,false);f.controller.dispose();
});

test('original scope retirement closes drawer and hides acting context without retargeting an owner',()=>{
 const f=fixture(),nodes=new Map();const $=id=>{if(!nodes.has(id))nodes.set(id,new Node('div',f.doc));return nodes.get(id);};$('acting-context').hidden=false;
 const calls=[];f.win.addEventListener('lifestream-email-withdraw',()=>calls.push('emailWithdraw'));
 const room={clearVoiceDebug:()=>calls.push('voiceClear'),protectScope:()=>calls.push('protectScope'),presentation:{clear:()=>calls.push('clear')}},history={invalidate:()=>calls.push('invalidate')};
 const actual=app.slice(app.indexOf('function protect(){'),app.indexOf('\nfunction renderIdentity('));const context=vm.createContext({window:f.win,Event,memoryJobRetry:{invalidate:()=>calls.push('retryInvalidate')},initiativeControls:{invalidate:()=>calls.push('initiativeInvalidate')},readNativeUserContextDraftContinuity:()=>null,contextOwner:null,learningPolicy:null,navigationDrawer:f.controller,memoryPolicy:{invalidate:()=>calls.push('memoryInvalidate')},settingsNavigation:{invalidate:()=>calls.push('settingsInvalidate')},paneLayout:{invalidate:()=>calls.push('layoutInvalidate')},setupChecklist:{invalidate:()=>calls.push('setupInvalidate')},presenceBridge:{invalidate:()=>calls.push('presenceInvalidate')},relationshipSetup:{invalidate:()=>calls.push('relationshipInvalidate')},epoch:0,publishedAssistantKey:'synthetic',current:{},assistants:[{}],relationship:{},room,shell:{history},$,closeNavigation:()=>f.controller.close(),closeDialog:()=>calls.push('closeDialog')});vm.runInContext(actual,context);
 f.controller.open();f.last.focus();vm.runInContext('protect()',context);assert.equal(f.navigation.classList.contains('open'),false);assert.equal(f.dialog.inert,false);assert.equal($('acting-context').hidden,true);assert.equal(f.doc.activeElement,f.opener);assert.deepEqual(calls,['voiceClear','emailWithdraw','retryInvalidate','memoryInvalidate','initiativeInvalidate','settingsInvalidate','layoutInvalidate','setupInvalidate','presenceInvalidate','relationshipInvalidate','protectScope','invalidate','clear','closeDialog']);assert.equal(room.presentation.clear instanceof Function,true);f.controller.dispose();
});
