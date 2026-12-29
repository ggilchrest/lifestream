import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes,randomUUID} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {createLifestreamServer} from '../../src/index.ts';
import {loadProfile} from '../../src/config/loader.ts';

export const rules={pollMs:100,dwellMs:400,hysteresisMs:180,cooldownMs:700,maxAgeMs:8000,minimumConfidence:0.8};
export async function rooms(t:any,selected=true,timing=rules){
 const root=await mkdtemp(join(tmpdir(),'ls-room-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const config=loadProfile('test');
 config.storage={databasePath:join(root,'state.sqlite'),artifactDirectory:join(root,'artifacts')};
 config.authority.authentication='local-password';
 const password=randomBytes(24).toString('hex'),installerToken=randomBytes(32).toString('hex');
 const bindings=new Map<string,string>();
 const state={reservationAttempts:0,opened:0,closed:0,active:false,reads:0,fresh:0,down:false,revision:1,blocked:false,
  sample:null as any,onCheck:async()=>{},onReserve:()=>{}};
 let actor='',assistantId='',generation=0;
 const select=(spaceRef:string,extra={})=>{
  const now=Date.now();
  state.sample={siteRef:'home',sourceRef:'ble',externalEntityId:'self',state:'qualified',spaceRef,
   observedAt:now,until:now+6000,confidence:0.96,revision:++generation,evidenceRef:randomUUID(),...extra};
 };
 const deployment={enabled:true as const,rules:timing,
  resolve({principalId,assistantId:id,endpointId}:any){
   const spaceRef=bindings.get(endpointId);
   if(!spaceRef||principalId!==actor||id!==assistantId||state.down&&spaceRef==='hall')return null;
   return {revision:state.revision,spaceRef,siteRef:'home',externalEntityId:'self',sourceRef:'ble',
    label:spaceRef==='shop'?'Workshop':'Hallway',personLabel:'My test profile'};
  },
  provider:{kind:'local' as const,replay:true,read:async({requery}:any)=>{
   state.reads++;
   if(requery){state.fresh++;await state.onCheck();}
   return state.sample;
  }},
  reserve(){
   state.reservationAttempts++;
   if(state.blocked)return null;
   assert.ok(!state.active);state.active=true;state.opened++;
   state.onReserve();
   return {current:()=>state.active&&!state.down,release(){state.active=false;state.closed++;}};
  }};
 const options={config,sessionEnvironmentId:randomUUID(),localAuth:{stateDirectory:join(root,'auth'),installerToken},
  audiencePrivacy:{sourceIds:[]},...(selected?{roomFollowing:deployment}:{})};
 let app=createLifestreamServer(options);await app.start();t.after(()=>app.shutdown());
 const port=app.address().port,base='http://127.0.0.1:'+port;
 async function client(setup=false){
  const headers:Record<string,string>={origin:base,'content-type':'application/json'};
  const request=(path:string,body?:unknown,extra={})=>fetch(base+path,{method:body===undefined?'GET':'POST',
    headers:{...headers,...extra},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const r=await request('/api/auth/v1/'+(setup?'setup':'sign-in'),{username:'owner',password,...(setup?{installerToken}:{})});
  assert.equal(r.status,setup?201:200);
  headers.cookie=r.headers.get('set-cookie')!.split(';')[0]!;
  const {session}=await r.json();
  headers['x-lifestream-csrf']=session.csrfToken;
  const follow=(body?:unknown,extra={})=>request('/api/runtime/v1/room-following?assistantId='+assistantId,body,extra);
  const step=async (operation?:string,fields={})=>{
   const response=await follow(operation?{operation,...fields}:undefined);
   assert.equal(response.status,200,await response.clone().text());return response.json();
  };
  const handoff=(operation?:string,fields={})=>request('/api/runtime/v1/handoff'+(operation?'':'?assistantId='+assistantId),
    operation?{assistantId,operation,...fields}:undefined);
  const privateView=()=>request('/api/runtime/v1/audience',{mode:'solo',seconds:300});
  const enable=async(space:string)=>{
   const r=await request('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',bindingKey:randomUUID()});
   assert.equal(r.status,200);
   assert.equal((await privateView()).status,200);
   const {endpoint}=await(await request('/api/runtime/v1/session-context')).json();
   bindings.set(endpoint.endpointId,space);
   return endpoint.endpointId;
  };
  return {sessionId:session.sessionId,principalId:session.principalId,cookie:headers.cookie,headers,request,step,follow,enable,privateView,handoff};
 }
 const source=await client(true);actor=source.principalId;
 const created=await(await source.request('/api/admin/v1/assistants',{displayName:'Synthetic room Assistant'})).json();
 assistantId=created.assistantId;
 assert.equal((await source.request('/api/admin/v1/assistants/'+assistantId+'/activate',
  {profileId:created.profile.profileId,expectedActiveRevision:null})).status,200);
 const target=await client();
 const from=await source.enable('shop'),to=await target.enable('hall');
 const send=()=>source.request('/api/runtime/v1/messages',{assistantId,userInput:'SYNTHETIC_ROOM_CONTEXT'});
 const review=async()=>{
  const destination=await target.step('receive');
  const origin=await source.step('review',{readinessId:destination.receiving.readinessId});
  assert.equal(state.reads,0);
  return origin.review;
 };
 const wait=async(predicate:()=>boolean|Promise<boolean>)=>{
  const end=Date.now()+3900;
  while(Date.now()<end){if(await predicate())return;await delay(35);}
  throw Error('Room transition not observed');
 };
 const arm=async()=>{
  const reviewResult=await review();
  select('shop');
  const accepted=await source.step('enable',{transferId:reviewResult.transferId});
  assert.equal(accepted.enabled,true);
  await wait(()=>state.reads>=3);return reviewResult.transferId;
 };
 const records=()=>((app as any).database.connection.prepare('SELECT * FROM session_handoff_records').all());
 return {source,target,client,base,state,select,review,wait,arm,from,to,assistantId,send,records,bindings,
  get app(){return app as any;},restart:async()=>{await app.shutdown();app=createLifestreamServer({...options,port});await app.start();}};
}
