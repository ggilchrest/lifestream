import {randomUUID} from 'node:crypto';
import {WebSocket} from 'ws';
import {realpath} from 'node:fs/promises';
import {join} from 'node:path';
import type {TestContext} from 'node:test';
import assert from 'node:assert/strict';
import {createLifestreamServer,type ServerOptions} from '../../dist/index.js';
import type {EffectiveContextEnvelope} from '../../dist/auth/effective-subject.js';
import {unifiedDesktopContractPin} from '@lifestream/contracts/unified-desktop-contracts';
import {isolatedLocalAuthProfile} from './local-auth-profile.ts';

export const base='/api/auth/v1/user-context';
export const pin=unifiedDesktopContractPin('effective-subject');
export const profilePin=unifiedDesktopContractPin('conversation-history');
export async function administratorFixture(t:TestContext,extra:Partial<ServerOptions>={}){
 const old=process.umask(0o077);t.after(()=>process.umask(old));
 const f=await isolatedLocalAuthProfile(t,'administration-http-'),root=await realpath(f.root);
 const config=f.config;config.storage={databasePath:join(root,'app.sqlite'),artifactDirectory:join(root,'artifacts')};
 const localAuth={stateDirectory:join(root,'auth'),installerToken:randomUUID()};
 const sessionEnvironmentId=randomUUID();
 const make=()=>createLifestreamServer({config,localAuth,sessionEnvironmentId,historyStateRoot:root,
   historyRetention:{mode:'localUserConsent',retention:'untilDeletion',journalInitialization:'initializeEmpty'},
   conversationDeliverySchemaPlan:'conversation-delivery/1',...extra});
 let app=make();await app.start();
 t.after(()=>app.shutdown());
 const origin=()=>'http://127.0.0.1:'+app.address().port;
 const credentials=new Map<string,string>();
 async function login(name:string,setup=false){
  if(setup)credentials.set(name,randomUUID());
  const headers:Record<string,string>={'content-type':'application/json'};
  let envelope:EffectiveContextEnvelope;
  const send=(path:string,data?:object,other:Record<string,string>={},signal?:AbortSignal)=>{
   const actor=envelope&&path!==base?{'x-lifestream-user-context':envelope.contextRef}:{};
   return fetch(origin()+path,{headers:{...headers,origin:origin(),...actor,...other},...(data?{method:'POST',body:JSON.stringify(data)}:{}),signal:signal??AbortSignal.timeout(15000)});
  };
  const ok=async(path:string,data?:object)=>{
   const value=await send(path,data);if(!value.ok)assert.fail(path+' '+value.status+' '+await value.text());
   return value.json();
  };
  const response=await send('/api/auth/v1/'+(setup?'setup':'sign-in'),{username:name,password:credentials.get(name),
    ...(setup?{installerToken:localAuth.installerToken}:{})});
  assert.ok(response.ok,await response.clone().text());
  const {session}=await response.json();
  headers.cookie=response.headers.get('set-cookie')!.split(';')[0]!;
  headers['x-lifestream-csrf']=session.csrfToken;
  const read=async()=>envelope=await ok(base) as EffectiveContextEnvelope;
  await read();
  await ok('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',endpointClass:'desktopCompanion',bindingKey:randomUUID()});
  const create=async(username:string,assistantId?:string)=>{
   const password=randomUUID();
   const value=await ok('/api/auth/v1/accounts',{username,password,...(assistantId?{assistantId}:{})});
   credentials.set(username,password);return value.principalId as string;
  };
  const roleRequest=(targetUserId:string,enabled:boolean)=>({schemaVersion:'1.0.0',operationId:randomUUID(),idempotencyKey:randomUUID(),
    targetUserId,enabled,humanConfirmed:true,expectedRevision:envelope.context.authorityRevision,expectedGeneration:envelope.context.generation});
  const role=async(target:string,enabled:boolean)=>{
   const result=await ok(base+'/roles',roleRequest(target,enabled));await read();return result;
  };
  const request=(targetUserId?:string)=>({producerPin:pin,request:{schemaVersion:'1.0.0',operationId:randomUUID(),
    operation:targetUserId?(envelope.impersonating?'switchContext':'startContext'):'endContext',
    expectedGeneration:envelope.context.generation,payload:targetUserId?{targetUserId}:{}}});
  const change=async(id?:string)=>{
   envelope=await ok(base+(id?'/switch':'/return'),request(id));return envelope;
  };
  const catalog=async(operation:string,payload:object)=>{
   const result=await ok('/api/runtime/v1/conversations',{producerPin:profilePin,request:{schemaVersion:'1.0.0',operation,operationId:randomUUID(),
     ...(['read','list','search','page'].includes(operation)?{}:{idempotencyKey:randomUUID()}),payload}});
   return result.result;
  };
  const select=async(assistantId:string,conversationId:string)=>{
   const state=await ok('/api/runtime/v1/session-context');
   return ok('/api/runtime/v1/conversations/select',{producerPin:profilePin,assistantId,conversationId,expectedSessionRevision:state.revision});
  };
  const dial=(path:string,clientId:string)=>new WebSocket(origin().replace('http:','ws:')+path,'lifestream.v1.'+clientId,
    {headers:{cookie:headers.cookie!},origin:origin()});
  return {send,ok,read,dial,change,request,create,catalog,select,role,roleRequest,get envelope(){return envelope;},
   id:session.principalId as string,sessionId:session.sessionId as string};
 }
 const owner=await login('fixture-owner',true);
 const {assistantId,profile}=await owner.ok('/api/admin/v1/assistants',{displayName:'Synthetic assistant'});
 const assistant='/api/admin/v1/assistants/'+assistantId;
 await owner.ok(assistant+'/activate',{profileId:profile.profileId,expectedActiveRevision:null});
 const one=await owner.create('fixture-one',assistantId),two=await owner.create('fixture-two',assistantId);
 return {owner,one,two,login,assistant,assistantId:assistantId as string,root,origin,
  get app(){return app;},async restart(){await app.shutdown();app=make();await app.start();}};
}
