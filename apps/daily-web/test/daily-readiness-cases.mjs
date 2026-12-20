import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,Script,runInContext} from 'node:vm';
const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
const app=read('../app.js'),session=read('../owners/session-context.js'),shell=read('../owners/shell.js');
const publication=session.slice(session.indexOf('  let projection=null;const projectionReady='),session.indexOf('  const announceScope='));

export function registerDailyReadinessCases({start,end,ownerName,readyName,installerName,query,policyInstaller,includeRoom,projectionReadyName}){
const begin=app.indexOf(start),finish=app.indexOf(end);assert.ok(begin>=0&&finish>begin,'actual owner continuation anchors');
const continuation=app.slice(begin,finish);
const factory=shell.slice(shell.indexOf('export function createSessionPreferenceProjection('),shell.indexOf('// Layout boxes')).replace('export ','');
const held=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
async function fixture({importFailure=false,missing=false,mismatch=false,settingsOpen=false,readyOverride,authenticatedSearch=false}={}){
 const gate=held(),window={},anchor={isConnected:true,textContent:'',replaceChildren(){this.textContent='';}},dialog=Object.assign(new EventTarget(),{open:settingsOpen});let installs=0,policyInstalls=0,apiCalls=0,focuses=0,opens=0;const searched=[];
 const context=createContext({window,document:{hidden:false,documentElement:{dataset:{audienceProtected:'false'}},createElement:()=>anchor,querySelector:()=>({append(){}})},closed:false,settingsNavigation:{search:{snapshot:()=>({authenticated:authenticatedSearch,query}),search:query=>searched.push(query),refresh:()=>{throw Error('No directory refresh');}}},settingsDialog:dialog,[ownerName]:null,auth:{},contextOwner:{},...(includeRoom?{room:{}}:{}),api:()=>{apiCalls++;throw Error('No request is permitted by installation');},captureDailySetupOwner:()=>({synthetic:true}),dailySetupOwnerCurrent:()=>true,getSettingsDraftCoordinator:()=>({}),[installerName]:options=>{installs++;return {options,refreshControls(){},invalidate(){},dispose(){},focus(){focuses++;},open(){opens++;}};},...(policyInstaller?{[policyInstaller]:options=>{policyInstalls++;return {options,refreshControls(){},invalidate(){},dispose(){}};}}:{})});
 if(!missing){
  const originalFactory=runInContext('('+factory+')',context),importLiteral="import('/daily/owners/shell.js')";
  // One literal import is adapted to a controlled asynchronous port. Original
  // publication continuation, factory and App installation bodies stay exact.
  assert.equal(publication.split(importLiteral).length,2);
  context.originalShellImport=async()=>{await gate.promise;if(importFailure)throw Error('Synthetic module failure');return {createSessionPreferenceProjection:originalFactory};};
  new Script(publication.replace(importLiteral,'originalShellImport()')).runInContext(context);
  if(mismatch)window.lifestreamShellScopeReady.then(()=>{window.lifestreamShellScope={};});
 }
 if(missing)window.lifestreamShellScopeReady=readyOverride;
 runInContext('const '+projectionReadyName+'=window.lifestreamShellScopeReady;'+continuation,context);
 return {context,window,anchor,dialog,gate,searched,ready:()=>runInContext(readyName,context),get installs(){assert.equal(policyInstalls,policyInstaller?installs:0);return installs;},get apiCalls(){return apiCalls;},get focuses(){return focuses;},get opens(){return opens;},get owner(){return context[ownerName];}};
}
test('original delayed projection publication installs exactly once without delaying App or performing a request',async()=>{
 const f=await fixture();assert.equal(f.installs,0);assert.match(f.anchor.textContent,/waiting/);f.gate.resolve();assert.equal(await f.ready(),true);assert.equal(f.installs,1);assert.equal(f.owner.options.projection,f.window.lifestreamShellScope);assert.equal(typeof f.window.lifestreamShellScope.readBindingMetadata,'function');assert.equal(f.apiCalls,0);assert.equal(f.focuses,0);assert.equal(f.opens,0);const d=Object.getOwnPropertyDescriptor(f.window,'lifestreamShellScopeReady');assert.equal(d.writable,false);assert.equal(d.configurable,false);assert.equal(await f.ready(),true);assert.equal(f.installs,1);
});
test('Settings closed before original readiness remains closed; later owner is inert with null capture',async()=>{
 const f=await fixture({settingsOpen:true});f.dialog.open=false;f.gate.resolve();assert.equal(await f.ready(),true);assert.equal(f.dialog.open,false);assert.equal(f.owner.options.capture(),null);assert.equal(f.apiCalls,0);assert.equal(f.focuses,0);assert.equal(f.opens,0);
});
test('pagehide closure or disconnected original anchor suppresses delayed installation completely',async()=>{
 for(const change of [f=>f.context.closed=true,f=>f.anchor.isConnected=false]){const f=await fixture();change(f);f.gate.resolve();assert.equal(await f.ready(),false);assert.equal(f.installs,0);assert.equal(f.apiCalls,0);}
});
test('original import rejection becomes null readiness and remains unavailable without fallback or retry',async()=>{
 const f=await fixture({importFailure:true});f.gate.resolve();assert.equal(await f.ready(),false);assert.equal(await f.window.lifestreamShellScopeReady,null);assert.equal(f.installs,0);assert.match(f.anchor.textContent,/unavailable/);assert.equal(f.apiCalls,0);
});
test('missing promise, null or rejected promise never installs an alternate owner',async()=>{
 const f=await fixture({missing:true});assert.equal(await f.ready(),false);assert.equal(f.installs,0);assert.match(f.anchor.textContent,/unavailable/);
 for(const value of [Promise.resolve(null),Promise.reject(Error('Synthetic rejected promise'))]){const g=await fixture({missing:true,readyOverride:value});assert.equal(await g.ready(),false);assert.equal(g.installs,0);assert.match(g.anchor.textContent,/unavailable/);}
});
test('resolved projection mismatch is refused once; later public object changes cannot reanchor',async()=>{
 const f=await fixture({mismatch:true});f.gate.resolve();assert.equal(await f.ready(),false);assert.equal(f.installs,0);assert.match(f.anchor.textContent,/unavailable/);f.window.lifestreamShellScope=await f.window.lifestreamShellScopeReady;await Promise.resolve();assert.equal(f.installs,0);assert.equal(f.apiCalls,0);
});

test('delayed readiness locally rerenders only the existing authenticated Settings query without another GET',async()=>{
 const f=await fixture({settingsOpen:true,authenticatedSearch:true});assert.deepEqual(f.searched,[]);f.gate.resolve();assert.equal(await f.ready(),true);assert.deepEqual(f.searched,[query]);assert.equal(f.apiCalls,0);
 for(const options of [{settingsOpen:false,authenticatedSearch:true},{settingsOpen:true,authenticatedSearch:false}]){const g=await fixture(options);g.gate.resolve();await g.ready();assert.deepEqual(g.searched,[]);assert.equal(g.apiCalls,0);}
});
}
