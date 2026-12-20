import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createContext,Script,SourceTextModule} from 'node:vm';
import {installDailyAccountSessionProjection} from '../../owners/account-session-projection.js';
const source=readFileSync(new URL('../../owners/auth.js',import.meta.url),'utf8');
const dependency=readFileSync(new URL('../../owners/my-channels.js',import.meta.url),'utf8');
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function gate(){let release;const promise=new Promise(resolve=>release=resolve);return {promise,release};}
function fixture(options={}){
 const nodes=new Map();let created=0;
 class Node extends EventTarget{constructor(){super();this.value='';this.hidden=false;this.textContent='';this.dataset={};this.classList={add(){},remove(){},toggle(){}};}querySelector(id){return node(id);}querySelectorAll(){return [];}prepend(){}before(){}after(){}append(){}replaceChildren(){}setAttribute(){}remove(){}focus(){}scrollIntoView(){}}
 const node=selector=>{const id=/^#[A-Za-z0-9_-]+$/.test(selector)?selector.slice(1):selector;if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id);};
 const win=new EventTarget(),doc=Object.assign(new EventTarget(),{hidden:false,body:{hasAttribute:()=>true},createElement:()=>node('created'+created++),getElementById:node,querySelector:node});
 class CustomEvent extends Event{constructor(type,options={}){super(type);this.detail=options.detail;}}
 const f={nodes,win,doc,options,calls:[],statusGate:gate(),sessionGate:gate(),ordinaryGate:gate(),state:{phase:'unavailable',busy:false},envelope:null,listeners:new Set(),dependencies:[]};
 const session={principalId:'public-synthetic-owner',sessionId:'public-synthetic-session',owner:true,adminExpiresAt:'2020-01-01T00:00:00Z',csrfToken:'FIXTURE-ONLY'};
 const fetch=async(path,init={})=>{
  f.calls.push({path,method:init.method??'GET'});if(options.responseHook){const value=await options.responseHook(path,init);if(value!==undefined)return value;}
  if(path==='/api/auth/v1/status'){if(options.holdStatus)await f.statusGate.promise;return Response.json({mode:'local-password',setupRequired:false});}
  if(path==='/api/auth/v1/session'){if(options.holdSession)await f.sessionGate.promise;if(options.network)throw Error('Synthetic transport failure');if(options.malformed)return new Response('{not JSON');return options.sessionStatus?Response.json({code:options.sessionCode??'authentication_required'},{status:options.sessionStatus}):Response.json(session);}
  if(path==='/api/auth/v1/user-context')return options.denied?Response.json({code:'authentication_required'},{status:401}):Response.json({contextRef:'public-current-context'});
  if(path==='/api/auth/v1/daily-session')return Response.json(session);
  if(path==='/api/auth/v1/resume-browser')return Response.json({returning:{status:'protected'}});
  if(path==='/api/auth/v1/sign-in')return Response.json({session:{...session,sessionId:'public-new-signin'}});
  if(path==='/ordinary-test'){await f.ordinaryGate.promise;return Response.json({code:'authentication_required'},{status:401});}
  throw Error('Unexpected native Auth request '+path);
 };
 const context=createContext({window:win,document:doc,fetch,CustomEvent,Response,URL,TextEncoder,setTimeout,clearTimeout,console});
 // The original complete Auth IIFE and complete dependency are evaluated byte
 // unchanged. Minimal DOM and HTTP ports make this a component unit, not a browser proof.
 new Script(source,{importModuleDynamically:async specifier=>{assert.equal(specifier,'/daily/owners/my-channels.js');const module=new SourceTextModule(dependency,{context});const ready=(async()=>{await module.link(()=>{throw Error('Unexpected dependency import');});await module.evaluate();return module;})();f.dependencies.push(ready);return ready;}}).runInContext(context);
 f.auth=win.lifestreamAuth;f.dialog={open:false,closes:0,showModal(){this.open=true;},close(){this.open=false;this.closes++;}};
 f.name={};f.initial={};f.detail={};f.status=node('auth-status');f.status.after=button=>{f.retry=button;};
 f.controller={read:()=>f.envelope,readScopeState:()=>f.state,subscribeScope(listener){f.listeners.add(listener);listener();return ()=>f.listeners.delete(listener);},refresh(){f.contextRetries=(f.contextRetries??0)+1;return false;}};
 f.project=installDailyAccountSessionProjection({authentication:f.auth,controller:f.controller,dialog:f.dialog,name:f.name,initial:f.initial,detail:f.detail,status:f.status,document:doc,window:win});
 f.update=()=>{for(const listener of f.listeners)listener();};
 f.finish=async()=>{await f.auth.ready;await Promise.all(f.dependencies);await settle();return f;};
 f.admit=()=>{f.envelope={context:{actorId:session.principalId,authenticatedSessionId:session.sessionId},effectiveUser:{username:'Synthetic account'},impersonating:false};f.state={phase:'ready',busy:false};f.update();};
 f.owned={entries:[{id:'saved1',text:'Synthetic retained entry',revision:3}],metadata:{conversationId:'conversation',revision:7,retention:'untilDeleted'},draft:{text:'Synthetic draft',scroll:12}};
 f.ownerRefs={history:{},room:{},projection:{}};win.lifestreamShell={history:{snapshot:()=>structuredClone(f.owned)}};
 f.dispose=()=>f.project.dispose();return f;
}

export {fixture as createNativeAuthJSONFixture};
