import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {createSettingsDraftCoordinator} from '../owners/settings-draft.js';
import {Element,id,settle} from './fixtures/daily-owners.mjs';

// Run the complete original Settings controller and its original projection.
// Only browser layout and authenticated HTTP metadata are synthetic. No media,
// Audience grant, provider, server, real account or user preference is invoked.
const source=readFileSync(new URL('../owners/session-context.js',import.meta.url),'utf8');
const shell=readFileSync(new URL('../owners/shell.js',import.meta.url),'utf8');
const contracts=readFileSync(new URL('../owners/unified-desktop-contracts.js',import.meta.url),'utf8');
const definitions=shell.slice(shell.indexOf('const pin ='),shell.indexOf('export function normalizeShellPreferences'));
const projection=shell.slice(shell.indexOf('export function createSessionPreferenceProjection'),shell.indexOf('// Layout boxes'));
async function boot({endpointPresent=true,audienceScope='authenticatedSession'}={}){
 const doc=new Element('document');doc.ownerDocument=doc;doc.hidden=false;doc.addEventListener=()=>{};doc.documentElement=new Element('html',doc);doc.documentElement.dataset.audienceProtected='false';doc.body=new Element('body',doc);doc.body.setAttribute('data-native-daily-product','');doc.append(doc.documentElement);doc.documentElement.append(doc.body);doc.createElement=tag=>new Element(tag,doc);
 const host=doc.createElement('section');host.setAttribute('data-daily-session-host','');doc.body.append(host);
 const privacyHost=doc.createElement('section');privacyHost.setAttribute('data-daily-privacy-host','');doc.body.append(privacyHost);
 const draft=doc.createElement('textarea');draft.id='room-message';draft.value='Synthetic unsent Settings draft';doc.body.append(draft);
 const win=new EventTarget();let ready=true,envelope={impersonating:false,contextRef:id(8),context:{actorId:id(1),effectiveUserId:id(1),authenticatedSessionId:id(2),installationId:id(3),generation:1,authorityRevision:1}};
 const calls=[],mutations=[];let state={revision:endpointPresent?1:0,endpointRevision:1,mode:'text',audienceScope,endpointPresent},behavior=null;
 win.lifestreamAuth={mode:'local-password',session:{principalId:id(1),sessionId:id(2)},ready:Promise.resolve()};win.lifestreamUserContext={read:()=>ready?envelope:null,readScopeState:()=>({phase:ready?'ready':'protected',busy:false})};
 const draftCoordinator=createSettingsDraftCoordinator({document:doc,window:win});
 const context=vm.createContext({getSettingsDraftCoordinator:()=>draftCoordinator,window:win,document:doc,CustomEvent,queueMicrotask,structuredClone,crypto,console,localStorage:{getItem:()=>id(10),setItem(){throw Error('Existing owned endpoint key must be reused');}}});
 vm.runInContext((contracts+definitions+projection).replaceAll('export ',''),context);
 const pin=vm.runInContext("unifiedDesktopConsumerPins['shell-preferences']",context);
 const native=()=>({revision:state.revision,contextGeneration:state.revision,ended:false,runtimeSelfContext:{modalityFacts:{microphone:{configured:true},speechGeneration:{configured:true}}},conversationId:state.endpointPresent?id(5):null,selectedConversation:state.endpointPresent?{conversationId:id(5),assistantId:id(4)}:null,endpoint:state.endpointPresent?{endpointId:id(7),configurationRevision:state.endpointRevision,inputModalities:state.mode==='audio'?['text','audio']:['text'],endpointClass:'desktopCompanion',privacyClass:state.audienceScope==='authenticatedSession'?'personal':'public',ownership:'personal',health:'healthy'}:null,shellPreferenceScope:{producerPin:pin,authenticatedSessionId:win.lifestreamAuth.session?.sessionId,scope:state.endpointPresent?{actorId:id(1),effectiveUserId:id(1),endpointRef:id(7)}:null}});
 const ownRealm=value=>{context.responseValue=value;return vm.runInContext('JSON.parse(JSON.stringify(responseValue))',context);};
 win.lifestreamAuth.request=async(path,body,write)=>{
  calls.push({path,body:body?structuredClone(body):null,write:write===true});assert.equal(path,'/api/runtime/v1/session-context','No capture, Unlock or unrelated API may be invoked');
  if(write){assert.equal(body.expectedRevision,state.revision);if(behavior)return ownRealm(await behavior(body,native));state={revision:state.revision+1,endpointRevision:state.endpointRevision+1,mode:body.mode,audienceScope:body.audienceScope,endpointPresent:true};if(body.audienceScope==='unknown')doc.documentElement.dataset.audienceProtected='true';}
  return ownRealm(native());
 };
 win.addEventListener('lifestream-session-context',()=>mutations.push('original-session-change'));
 const loader="import('/daily/owners/shell.js')";assert.equal(source.split(loader).length,2);vm.runInContext(source.replace(loader,'Promise.resolve({createSessionPreferenceProjection})').replace("import('/daily/owners/settings-draft.js')",'Promise.resolve({getSettingsDraftCoordinator})'),context);await settle();
 const node=name=>host.querySelector('#'+name);if(endpointPresent)assert.ok(win.lifestreamShellScope.readBindingMetadata(),'Original bootstrap accepted current source tuple');else assert.equal(win.lifestreamShellScope.read(),null);
 return {win,doc,draft,node,calls,mutations,prompt:privacyHost.querySelector('#daily-session-setup-prompt'),promptButton:privacyHost.querySelector('#daily-session-setup-open'),get state(){return state;},setBehavior:f=>behavior=f,async save(){await node('session-context-apply').onclick();await settle();},async retireOwner(){ready=false;win.dispatchEvent(new CustomEvent('lifestream-user-context',{detail:{phase:'protected'}}));await settle();},lock(){doc.documentElement.dataset.audienceProtected='true';},get metadata(){return win.lifestreamShellScope.readBindingMetadata();}};
}

test('unconfigured sign-in exposes a read-only setup action and requires an explicit context choice',async()=>{
 const f=await boot({endpointPresent:false}),authentication=f.win.lifestreamAuth.session;f.lock();let opened=0;f.win.addEventListener('lifestream-open-session-settings',()=>opened++);
 assert.equal(f.prompt.hidden,false);assert.equal(f.promptButton.textContent,'Open chat settings');assert.equal(f.node('session-audience').value,'');assert.match(f.node('session-context-status').textContent,/Choose whether to allow private chats/);assert.doesNotMatch(f.node('session-context-status').textContent,/Text is configured/);
 f.promptButton.onclick();assert.equal(opened,1);assert.equal(f.calls.filter(c=>c.write).length,0);await f.save();assert.equal(f.calls.filter(c=>c.write).length,0);assert.match(f.node('session-context-status').textContent,/Choose whether/);assert.equal(f.prompt.hidden,false,'A local input error cannot remove the setup action');
 f.node('session-audience').value='unknown';await f.save();assert.equal(f.calls.filter(c=>c.write).length,1);assert.equal(f.calls.find(c=>c.write).body.expectedRevision,0);assert.equal(f.calls.find(c=>c.write).body.audienceScope,'unknown');assert.match(f.node('session-context-status').textContent,/Private chats are hidden/);assert.equal(f.prompt.hidden,false);assert.equal(f.promptButton.textContent,'Open chat settings');
 f.node('session-audience').value='authenticatedSession';await f.save();assert.equal(f.calls.filter(c=>c.write).length,2);assert.equal(f.prompt.hidden,true);assert.equal(f.doc.documentElement.dataset.audienceProtected,'true','Saving personal configuration never performs Unlock');assert.equal(f.win.lifestreamAuth.session,authentication);assert.equal(f.draft.value,'Synthetic unsent Settings draft');
});

test('returning configured personal sign-in needs no repeat setup and a retired owner loses setup guidance',async()=>{
 const configured=await boot();configured.lock();assert.equal(configured.prompt.hidden,true);assert.equal(configured.node('session-context-refresh').hidden,true);assert.doesNotMatch(configured.node('session-context-status').textContent,/Unlock|approved context/i);assert.equal(configured.node('session-context-status').textContent,'');assert.equal(configured.calls.filter(c=>c.write).length,0);
 const fresh=await boot({endpointPresent:false});assert.equal(fresh.prompt.hidden,false);await fresh.retireOwner();assert.equal(fresh.prompt.hidden,true);assert.equal(fresh.calls.filter(c=>c.write).length,0);
});

test('actual Settings stages accessible text/audio mode then one original CAS; unchanged Save stays no-op',async()=>{
 const f=await boot(),auth=f.win.lifestreamAuth.session;assert.ok(f.node('session-mode'));assert.equal(f.node('session-mode').getAttribute('aria-describedby'),'session-mode-help');assert.equal(f.node('session-mode').value,'text');assert.equal(f.node('session-mode').disabled,false);
 f.node('session-mode').value='audio';assert.equal(f.calls.filter(c=>c.write).length,0,'Draft selection alone does not configure or capture');
 await f.save();const writes=f.calls.filter(c=>c.write);assert.equal(writes.length,1);assert.deepEqual(writes[0].body,{expectedRevision:1,bindingKey:id(10),mode:'audio',audienceScope:'authenticatedSession'});assert.equal(f.metadata.sessionRevision,2);assert.equal(f.metadata.endpointRevision,2);assert.equal(f.node('session-mode').value,'audio');assert.equal(f.node('session-context-status').textContent,'');assert.equal(f.doc.documentElement.dataset.audienceProtected,'false');assert.equal(f.win.lifestreamAuth.session,auth);assert.equal(f.draft.value,'Synthetic unsent Settings draft');
 await f.save();assert.equal(f.calls.filter(c=>c.write).length,1);assert.equal(f.node('session-context-status').textContent,'Your settings are already up to date.');
 f.node('session-mode').value='text';await f.save();assert.equal(f.calls.filter(c=>c.write).length,2);assert.equal(f.calls.filter(c=>c.write)[1].body.expectedRevision,2);assert.equal(f.metadata.sessionRevision,3);assert.equal(f.node('session-mode').value,'text');
});

test('withholding and existing manual cover are never converted to a client Unlock by mode Save',async()=>{
 const f=await boot();f.node('session-mode').value='audio';f.node('session-audience').value='unknown';await f.save();assert.equal(f.calls.filter(c=>c.write).length,1);assert.equal(f.calls.find(c=>c.write).body.audienceScope,'unknown');assert.equal(f.doc.documentElement.dataset.audienceProtected,'true');assert.equal(f.metadata,null);assert.equal(f.draft.value,'Synthetic unsent Settings draft');
 const locked=await boot();locked.lock();locked.node('session-mode').value='audio';await locked.save();assert.equal(locked.doc.documentElement.dataset.audienceProtected,'true');assert.equal(locked.metadata,null);assert.ok(locked.calls.every(c=>c.path==='/api/runtime/v1/session-context'));
});

test('original denied or uncertain CAS remains protected/unconfirmed without automatic retry',async()=>{
 for(const status of [403,409,503]){const f=await boot();f.setBehavior(async()=>{throw Object.assign(Error('Synthetic settings unavailable'),{status});});f.node('session-mode').value='audio';await f.save();assert.equal(f.calls.filter(c=>c.write).length,1);assert.equal(f.metadata,null);assert.equal(f.win.lifestreamShellScope.read(),null);assert.match(f.node('session-context-status').textContent,/Try again/);assert.equal(f.node('session-context-refresh').hidden,false);assert.equal(f.draft.value,'Synthetic unsent Settings draft');assert.doesNotMatch(f.node('session-context-status').textContent,/Text and voice are configured/);}
});

test('a successful late response cannot publish new mode after genuine UC retirement',async()=>{
 const f=await boot();let resolve,entered;const started=new Promise(r=>entered=r);f.setBehavior(async(_body,native)=>{entered();return new Promise(r=>resolve=()=>r({...native(),revision:2,contextGeneration:2,endpoint:{...native().endpoint,configurationRevision:2,inputModalities:['text','audio']}}));});f.node('session-mode').value='audio';const saving=f.save();await started;await f.retireOwner();resolve();await saving;assert.equal(f.calls.filter(c=>c.write).length,1);assert.equal(f.metadata,null);assert.equal(f.win.lifestreamShellScope.read(),null);assert.match(f.node('session-context-status').textContent,/Sign in again/);assert.equal(f.draft.value,'Synthetic unsent Settings draft');assert.equal(f.mutations.length,0);
});
