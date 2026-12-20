import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {Element,id,settle} from './daily-owners.mjs';
import {installDailyFirstUse} from '../../owners/first-use.js';
import {createSettingsDraftCoordinator} from '../../owners/settings-draft.js';
// Complete original Session IIFE and original projection; both literal imports
// are adapted to their original factories in this fixture. App navigation is
// the exact selected original function; authenticated HTTP/layout are ports.
const source=readFileSync(new URL('../../owners/session-context.js',import.meta.url),'utf8');
const shell=readFileSync(new URL('../../owners/shell.js',import.meta.url),'utf8');
const contracts=readFileSync(new URL('../../owners/unified-desktop-contracts.js',import.meta.url),'utf8');
const definitions=shell.slice(shell.indexOf('const pin ='),shell.indexOf('export function normalizeShellPreferences'));
const projection=shell.slice(shell.indexOf('export function createSessionPreferenceProjection'),shell.indexOf('// Layout boxes'));
async function bootFirstUse({endpointPresent=false,audienceScope='authenticatedSession',initiallyProtected=true,sessionSource=source}={}){
 const doc=new Element('document');doc.ownerDocument=doc;doc.hidden=false;doc.documentElement=new Element('html',doc);doc.documentElement.dataset.audienceProtected=String(initiallyProtected);doc.body=new Element('body',doc);doc.body.setAttribute('data-native-daily-product','');doc.append(doc.documentElement);doc.documentElement.append(doc.body);doc.createElement=tag=>new Element(tag,doc);
 const host=doc.createElement('section');host.setAttribute('data-daily-session-host','');doc.body.append(host);
 const privacyHost=doc.createElement('section');privacyHost.setAttribute('data-daily-privacy-host','');doc.body.append(privacyHost);
 const draft=doc.createElement('textarea');draft.id='room-message';draft.value='Synthetic unsent Settings draft';doc.body.append(draft);
 const win=new EventTarget();let ready=true,envelope={impersonating:false,contextRef:id(8),context:{actorId:id(1),effectiveUserId:id(1),authenticatedSessionId:id(2),installationId:id(3),generation:1,authorityRevision:1}};
 const calls=[],mutations=[];let state={revision:endpointPresent?1:0,endpointRevision:1,mode:'text',audienceScope,endpointPresent},behavior=null,readFailure=false;
 win.lifestreamAuth={mode:'local-password',session:{principalId:id(1),sessionId:id(2)},ready:Promise.resolve()};const listeners=new Set();win.lifestreamUserContext={read:()=>ready?envelope:null,readScopeState:()=>({phase:ready?'ready':'protected',busy:false}),subscribeScope(fn){listeners.add(fn);fn();return ()=>listeners.delete(fn);}};
 const context=vm.createContext({window:win,document:doc,CustomEvent,queueMicrotask,structuredClone,crypto,console,localStorage:{getItem:()=>id(10),setItem(){throw Error('Existing owned endpoint key must be reused');}}});
 vm.runInContext((contracts+definitions+projection).replaceAll('export ',''),context);
 const pin=vm.runInContext("unifiedDesktopConsumerPins['shell-preferences']",context);
 const native=()=>({revision:state.revision,contextGeneration:state.revision,ended:false,conversationId:state.endpointPresent?id(5):null,selectedConversation:state.endpointPresent?{conversationId:id(5),assistantId:id(4)}:null,endpoint:state.endpointPresent?{endpointId:id(7),configurationRevision:state.endpointRevision,inputModalities:state.mode==='audio'?['text','audio']:['text'],endpointClass:'desktopCompanion',privacyClass:state.audienceScope==='authenticatedSession'?'personal':'public',ownership:'personal',health:'healthy'}:null,shellPreferenceScope:{producerPin:pin,authenticatedSessionId:win.lifestreamAuth.session?.sessionId,scope:state.endpointPresent?{actorId:id(1),effectiveUserId:id(1),endpointRef:id(7)}:null}});
 const ownRealm=value=>{context.responseValue=value;return vm.runInContext('JSON.parse(JSON.stringify(responseValue))',context);};
 win.lifestreamAuth.request=async(path,body,write)=>{
  calls.push({path,body:body?structuredClone(body):null,write:write===true});assert.equal(path,'/api/runtime/v1/session-context','No capture, Unlock or unrelated API may be invoked');
  if(write){assert.equal(body.expectedRevision,state.revision);if(behavior)return ownRealm(await behavior(body,native));state={revision:state.revision+1,endpointRevision:state.endpointRevision+1,mode:body.mode,audienceScope:body.audienceScope,endpointPresent:true};if(body.audienceScope==='unknown')doc.documentElement.dataset.audienceProtected='true';}
  if(!write&&readFailure)throw Object.assign(Error('Synthetic metadata connection unavailable'),{status:503});
  return ownRealm(native());
 };
 win.addEventListener('lifestream-session-context',()=>mutations.push('original-session-change'));
 const loader="import('/daily/owners/shell.js')";assert.equal(sessionSource.split(loader).length,2);
 const draftLoader="import('/daily/owners/settings-draft.js')";assert.equal(sessionSource.split(draftLoader).length,2);
 let draftCoordinator;context.getFixtureSettingsDraftCoordinator=()=>draftCoordinator??=createSettingsDraftCoordinator({document:doc,window:win});
 vm.runInContext(sessionSource.replace(loader,'Promise.resolve({createSessionPreferenceProjection})').replace(draftLoader,'Promise.resolve({getSettingsDraftCoordinator:getFixtureSettingsDraftCoordinator})'),context);await settle();
 const node=name=>host.querySelector('#'+name);
 doc.getElementById=name=>doc.querySelector('#'+name);
 let accountOpens=0,settingsOpens=0,admissionReads=0,settingsWait=null;
 const accountDialog=doc.createElement('dialog');accountDialog.open=false;doc.body.append(accountDialog);
 const settingsDialog=doc.createElement('dialog');settingsDialog.open=false;doc.body.append(settingsDialog);
 node('session-context-panel');host.querySelector('#session-context-panel').scrollIntoView=()=>{};
 const app=readFileSync(new URL('../../app.js',import.meta.url),'utf8'),start=app.indexOf('async function openSessionSetupSettings(){'),end=app.indexOf("window.addEventListener('lifestream-open-session-settings'",start);
 assert.ok(start>0&&end>start);const selectedApp=app.slice(start,end);
 context.auth=win.lifestreamAuth;context.contextOwner=win.lifestreamUserContext;context.settingsDialog=settingsDialog;context.$=name=>doc.getElementById(name);context.settingsNavigation={async open(){settingsDialog.open=true;settingsOpens++;if(settingsWait)await settingsWait;}};
 vm.runInContext(selectedApp,context);win.addEventListener('lifestream-open-session-settings',()=>{void vm.runInContext('openSessionSetupSettings()',context);});
 const guide=installDailyFirstUse({anchor:privacyHost.querySelector('#daily-session-setup-prompt'),authentication:win.lifestreamAuth,controller:win.lifestreamUserContext,sessionSetup:win.lifestreamDailySessionSetup,isAdmitted:()=>{admissionReads++;return win.lifestreamShellScope.readBindingMetadata()!==null;},openAccount:()=>{accountOpens++;accountDialog.open=true;},document:doc,window:win});
if(!endpointPresent||initiallyProtected)assert.equal(win.lifestreamShellScope.readBindingMetadata(),null);
 return {win,doc,draft,node,calls,mutations,guide,accountDialog,settingsDialog,selectedApp,get accountOpens(){return accountOpens;},get settingsOpens(){return settingsOpens;},get admissionReads(){return admissionReads;},guideNode:selector=>privacyHost.querySelector(selector),async closeSettings(){settingsDialog.open=false;settingsDialog.dispatchEvent(new Event('close'));await settle();},delaySettings(p){settingsWait=p;},async check(){await node('session-context-refresh').onclick();await settle();},async admit(){doc.documentElement.dataset.audienceProtected='false';win.dispatchEvent(new CustomEvent('lifestream-audience',{detail:{privateAllowed:true}}));await settle();},async withhold(){doc.documentElement.dataset.audienceProtected='true';win.dispatchEvent(new CustomEvent('lifestream-audience',{detail:{privateAllowed:false}}));await settle();},async changeAccount(){ready=false;win.lifestreamAuth.session={principalId:id(20),sessionId:id(21)};win.dispatchEvent(new Event('lifestream-auth'));await settle();},async restoreSelf(){ready=true;for(const fn of listeners)fn();win.dispatchEvent(new CustomEvent('lifestream-user-context',{detail:{phase:'ready'}}));await settle();},prompt:privacyHost.querySelector('#daily-session-setup-prompt'),promptButton:privacyHost.querySelector('#daily-session-setup-open'),get state(){return state;},setBehavior:f=>behavior=f,setReadFailure:value=>readFailure=value,async save(){await node('session-context-apply').onclick();await settle();},async retireOwner(){ready=false;win.dispatchEvent(new CustomEvent('lifestream-user-context',{detail:{phase:'protected'}}));await settle();},lock(){doc.documentElement.dataset.audienceProtected='true';},async changeContext(){envelope={...envelope,contextRef:id(30),context:{...envelope.context,generation:envelope.context.generation+1}};for(const fn of listeners)fn();win.dispatchEvent(new CustomEvent('lifestream-user-context',{detail:{phase:'ready'}}));await settle();},get metadata(){return win.lifestreamShellScope.readBindingMetadata();},get stage(){return privacyHost.querySelector('#daily-session-setup-prompt').dataset.firstUseStage;}};
}

export {bootFirstUse};
