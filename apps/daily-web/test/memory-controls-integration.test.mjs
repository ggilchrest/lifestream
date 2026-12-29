import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,runInContext} from 'node:vm';

const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const mount=app.slice(app.indexOf('async function mountLibraryMemoryControls('),app.indexOf('async function showLibrary('));
const show=app.slice(app.indexOf('async function showLibrary('),app.indexOf("$('open-library').onclick="));
const held=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function fixture({ready}={}){
 const dialog={open:true},title={textContent:'Library'},projection={},gate=held(),installed=[],navigation=[],panel={isConnected:true,children:[],append(...nodes){this.children.push(...nodes);},replaceChildren(...nodes){this.children=nodes;}};
 const document={createElement:tag=>({tag,textContent:'',isConnected:true,remove(){this.isConnected=false;}})};
 const owner={synthetic:true},window={lifestreamShellScopeReady:ready??gate.promise,lifestreamShellScope:projection};let current=true,closed=0;
 const context=createContext({Promise,window,document,workflow:null,memoryProjectionReady:window.lifestreamShellScopeReady,memoryControls:null,current:null,libraryNavigationGeneration:0,api(){throw Error('Mount cannot request');},auth:{},contextOwner:{},captureDailySetupOwner:()=>owner,dailySetupOwnerCurrent:value=>current&&value===owner,libraryIntentReady:()=>current,$:id=>id==='workspace-dialog'?dialog:id==='dialog-title'?title:panel,getSettingsDraftCoordinator:()=>({discardAndNavigate:request=>{navigation.push({...request,discard:true});return false;},requestNavigation:request=>{navigation.push(request);return false;}}),closeDialog:()=>{closed++;dialog.open=false;},installDailyMemoryControls:options=>{installed.push(options);return {mounted:true,dispose(){}};}});
 runInContext(mount,context);
 return {context,panel,dialog,title,projection,gate,window,installed,navigation,owner,set current(value){current=value;},get closed(){return closed;},mount:()=>context.mountLibraryMemoryControls(panel,{memories:[]},{})};
}
test('Library mount waits for original publication, makes no request and preserves exact owner inputs',async()=>{
 const f=fixture(),result=f.mount();assert.equal(f.installed.length,0);f.gate.resolve(f.projection);assert.equal(await result,true);assert.equal(f.installed.length,1);assert.equal(f.installed[0].projection,f.projection);assert.equal(f.installed[0].capture(),f.owner);assert.equal(f.installed[0].isCurrentOwner(f.owner),true);f.dialog.open=false;assert.equal(f.installed[0].isCurrentOwner(f.owner),false);
});
test('late readiness cannot mount after close, replacement, Lock, detached panel or changed publication',async()=>{
 for(const change of [f=>f.dialog.open=false,f=>f.title.textContent='Appearance',f=>f.current=false,f=>f.panel.isConnected=false,f=>f.window.lifestreamShellScope={},f=>f.window.lifestreamShellScopeReady=Promise.resolve(f.projection)]){
  const f=fixture(),result=f.mount();change(f);f.gate.resolve(f.projection);assert.equal(await result,false);assert.equal(f.installed.length,0);
 }
});
test('missing or failed original projection keeps the read-only Library fallback',async()=>{
 for(const ready of [Promise.resolve(null),Promise.reject(Error('Synthetic import failure'))]){const f=fixture({ready});assert.equal(await f.mount(),false);assert.equal(f.installed.length,0);}
 const f=fixture();f.context.memoryProjectionReady=undefined;assert.equal(await f.mount(),false);assert.equal(f.installed.length,0);
});
test('Close and refresh submit Library drafts to the existing coordinator before proceeding',async()=>{
 const f=fixture();await f.context.requestCloseWorkspace();assert.equal(f.closed,0);assert.equal(f.navigation[0].from,'library');assert.equal(f.navigation[0].discard,true);f.navigation[0].proceed();assert.equal(f.closed,1);
 f.context.requestLibraryRefresh();assert.equal(f.navigation[1].from,'library');assert.equal(f.navigation[1].to,'library-refresh');
});
test('cleanup-pending Library still mounts explicit memory recovery without cached records',async()=>{
 const f=fixture(),calls=[];let metadataReads=0;
 Object.assign(f.context,{retireLibraryIntent(){},privateDisplayBinding:()=>({envelope:{impersonating:false}}),privateDisplaySame:()=>true,startupRead:null,hydrateCurrentStartup:async()=>{metadataReads++;},libraryOwner:()=>({assistantId:'synthetic-assistant',relationshipId:'synthetic-relationship'}),libraryIntentOwner:()=>({attempts:0,deadline:performance.now()+6000}),libraryIntent:null,waitLibraryIntent:async()=>true,openDialog:()=>f.panel,AbortController,setTimeout,clearTimeout,performance,api:async()=>{throw Object.assign(Error('Synthetic cleanup pending'),{status:503});},button:(label,action)=>({label,action}),mountLibraryMemoryControls:async(panel,value)=>{calls.push({panel,value});return true;}});
 runInContext(show,f.context);await f.context.showLibrary();assert.equal(metadataReads,1);assert.equal(calls.length,1);assert.equal(calls[0].panel,f.panel);assert.equal(calls[0].value,null);assert.match(f.panel.children[0].textContent,/being updated/);assert.equal(f.context.libraryIntent,null);
});
test('Library metadata reconciliation stops before any content request if its owner changes',async()=>{
 const f=fixture();let same=true,requests=0;
 Object.assign(f.context,{retireLibraryIntent(){},privateDisplayBinding:()=>({envelope:{impersonating:false}}),privateDisplaySame:()=>same,startupRead:null,hydrateCurrentStartup:async()=>{same=false;},api:async()=>{requests++;}});
 runInContext(show,f.context);await f.context.showLibrary();assert.equal(requests,0);assert.equal(f.installed.length,0);
});
test('closing or navigating away during startup reconciliation prevents a late Library reopen',async()=>{
 for(const waiting of ['startupRead','hydrateCurrentStartup']){
  const f=fixture(),gate=held();let opens=0,requests=0;
  const retire=app.slice(app.indexOf('function retireLibraryIntent(){'),app.indexOf('function libraryIntentOwner('));
  Object.assign(f.context,{libraryIntent:null,privateDisplayBinding:()=>({envelope:{impersonating:false}}),privateDisplaySame:()=>true,startupRead:waiting==='startupRead'?gate.promise:null,hydrateCurrentStartup:()=>waiting==='hydrateCurrentStartup'?gate.promise:Promise.resolve(),openDialog:()=>{opens++;return f.panel;},api:async()=>{requests++;}});
  runInContext(retire+'\n'+show,f.context);const pending=f.context.showLibrary();f.context.retireLibraryIntent();gate.resolve();await pending;assert.equal(opens,0);assert.equal(requests,0);
 }
});
test('refresh awaits the actual navigation work and propagates its failure to the existing action handler',async()=>{
 const f=fixture(),gate=held();f.context.getSettingsDraftCoordinator=()=>({requestNavigation:request=>{request.proceed();return Promise.resolve(true);}});f.context.showLibrary=()=>gate.promise;
 let settled=false;const pending=f.context.requestLibraryRefresh().then(()=>{settled=true;});await Promise.resolve();assert.equal(settled,false);gate.resolve();await pending;assert.equal(settled,true);
 f.context.showLibrary=async()=>{throw Error('Synthetic startup failure');};await assert.rejects(f.context.requestLibraryRefresh(),/Synthetic startup failure/);
});
