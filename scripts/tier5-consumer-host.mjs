// Run only from the synthetic qualification controller. Each owner has its
// own process. Real adapter transports are the only route to the producer.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mock} from 'node:test';
import {PwceGatewayClient} from '../packages/providers-pwce/src/client.ts';
import {PwceContextSession} from '../packages/providers-pwce/src/context-session.ts';
import {PwceTrustedDispatchClient} from '../packages/providers-pwce/src/dispatch.ts';
import {contextCheck} from './tier5-context-checks.mjs';
import {actionCheck} from './tier5-action-checks.mjs';
import {traceAndHealth} from './tier5-trace-checks.mjs';

if(!process.send||process.argv.length!==2)throw Error('Requires the isolated controller.');
process.umask(0o077);
const state={};
let tasks=Promise.resolve(),closed=false,started=false;
async function discard(){
  state.session?.close();
  state.streamController?.abort();
  state.trace?.close();
  await Promise.allSettled([state.stream?.return(),state.subscription?.return()]);
  state.stream=state.subscription=undefined;
}

async function activate({url,token,dispatcherToken,fixture}){
  assert.ok(!started&&/^http:\/\/127\.0\.0\.1:\d+$/.test(url));
  assert.equal(fixture.source,'synthetic-loopback');
  assert.equal(fixture.executionEnvironmentRef,'test');
  const {worldRef,executionEnvironmentRef,identity,principalRef,epoch}=fixture;
  mock.timers.enable({apis:['Date'],now:Date.parse(epoch)});
  started=true;
  const client=new PwceGatewayClient({baseUrl:url,token,requestTimeoutMs:3000,streamLifetimeMs:5000});
  const dispatch=new PwceTrustedDispatchClient({baseUrl:url,token,dispatcherToken,requestTimeoutMs:3000});
  const {profile}=await client.negotiate();
  await Promise.all([dispatch.negotiate(),client.capabilityContracts(),client.admissionContracts(),client.invocationContracts()]);
  const acquire=async(siteRefs=[fixture.siteRefs[0]],selected=identity)=>{
    const authority=await client.authority(siteRefs,undefined,selected);
    assert.deepEqual(authority.siteRefs,siteRefs);
    return {...selected,worldRef,executionEnvironmentRef,principalRef,environmentId:'deployment.fixture',
      authorityContextRef:authority.authorityContextRef,authorityExpiresAt:authority.expiresAt,
      sessionId:'session.fixture',siteRef:siteRefs[0]};
  };
  const send=(operation,data={},b=state.binding)=>{
    const {assistantRef,participantRefs,audienceRef,endpointRef,authorityContextRef}=b;
    return client.request({operation,worldRef,executionEnvironmentRef,assistantRef,participantRefs,audienceRef,
      endpointRef,authorityContextRef,requestId:randomUUID(),correlationId:randomUUID(),...data});
  };
  const session=b=>new PwceContextSession(client,b,{isCurrent:()=>!closed,timeoutMs:3000});
  const renew=async()=>{
    await discard();
    state.binding=await acquire();
    state.session=session(state.binding);
    return {renewed:true};
  };
  Object.assign(state,{client,dispatch,send,acquire,sessionFor:session,renew,fixture,url,token});
  await renew();
  return {profileId:profile.profileId};
}

async function handle(msg){
  if(msg.op==='start')return activate(msg);
  if(!started||closed)throw Error('Inactive');
  if(msg.op==='renew')return state.renew();
  assert.ok(['prepare','check'].includes(msg.op));
  let assertions=0;
  const counted=new Proxy(assert,{get(target,key){
    const value=target[key];
    return (...args)=>{assertions++;return value(...args);};
  }});
  const check=/^(context\.|evidence\.|events\.)/.test(msg.name)?contextCheck:
    /^(authority\.|capabilities\.)/.test(msg.name)?actionCheck:traceAndHealth;
  const result=await check(msg,state,counted);
  if(msg.op==='prepare')return result??{};
  assert.ok(assertions>0);
  return {assertions,...(typeof result==='string'?{observed:result}:result)};
}

process.on('message',msg=>{
  tasks=tasks.then(async()=>{
    try{
      const result=await handle(msg);
      if(process.connected)process.send({id:msg.id,result});
    }catch(error){
      // Only static source locations and bounded codes cross this diagnostic
      // boundary. No input, payload, URL or stack is retained.
      const source=error.stack?.match(/tier5-[a-z-]+\.mjs:\d+/)?.[0]??'unavailable';
      const code=/^[a-z_]{2,48}$/i.test(error.code)?error.code:'failure';
      if(process.connected)process.send({id:msg.id,result:{failure:{source,code}}});
    }
  });
});
process.once('disconnect',()=>{
  closed=true;
  tasks.finally(async()=>{await discard();if(started)mock.timers.reset();});
});
