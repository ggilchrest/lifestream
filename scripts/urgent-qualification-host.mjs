// Temporary authenticated Assistant with no inference network, speech device,
// contact book or external destination. The controller receives redacted facts.
import assert from 'node:assert/strict';
import {mock} from 'node:test';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {setTimeout as pause} from 'node:timers/promises';
import {loadProfile} from '../apps/server/src/config/loader.ts';
import {createLifestreamServer} from '../apps/server/src/index.ts';
import {EXPECTED_PWCE_CONDITION_BUNDLE} from '../packages/providers-pwce/src/condition-bundle.ts';

if(!process.send)throw Error('Requires an isolated controller');
process.umask(0o077);
const root=await mkdtemp(join(tmpdir(),'qualification-urgent-'));
const auth={stateDirectory:join(root,'safety'),installerToken:randomUUID()};
let options,app,port,headers,origin,path,events,stop,reading,problem,current,serial=Promise.resolve();
const stats={prepares:0,deliveries:0,cancellations:0,baseline:0,polls:0,accepted:0};
async function until(check){
  const end=performance.now()+7000;
  while(!await check()){
    if(problem)throw problem;
    if(performance.now()>=end)throw Error('Observation took too long');
    await pause(15);
  }
}
async function request(route,body,signal=AbortSignal.timeout(7000)){
  return fetch(origin+route,{headers,method:body?'POST':'GET',...(body?{body:JSON.stringify(body)}:{}),signal,redirect:'error'});
}
async function api(route,body,status=200){
  const response=await request(route,body);assert.equal(response.status,status);
  return response.json();
}
async function open(){
  app=createLifestreamServer({...options,...(port?{port}:{})});
  await app.start();
  port=app.address().port;origin='http://127.0.0.1:'+port;
  if(!headers){
    headers={origin,'content-type':'application/json'};
    const response=await request('/api/auth/v1/setup',{username:'owner',password:randomUUID(),installerToken:auth.installerToken});
    assert.equal(response.status,201);
    headers.cookie=response.headers.get('set-cookie').split(';')[0];
    headers['x-lifestream-csrf']=(await response.json()).session.csrfToken;
    await api('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',bindingKey:randomUUID()});
    const actor=await api('/api/admin/v1/assistants',{displayName:'Fixture'},201);
    await api('/api/admin/v1/assistants/'+actor.assistantId+'/activate',{profileId:actor.profile.profileId,expectedActiveRevision:null});
    path='/api/runtime/v1/urgent?assistantId='+actor.assistantId;
    events='/api/runtime/v1/urgent/events?assistantId='+actor.assistantId+'&transport=shared-v1';
  }
  await api('/api/runtime/v1/audience',{mode:'solo',seconds:300});
}

async function consume(reader,signal){
  const decoder=new TextDecoder();let text='';
  try{
    while(!signal.aborted){
      const next=await reader.read();if(next.done)return;
      text+=decoder.decode(next.value,{stream:true});
      if(text.length>262144)throw Error();
      while(text.includes('\n\n')){
        const end=text.indexOf('\n\n'),frame=text.slice(0,end);text=text.slice(end+2);
        const event=frame.match(/^event: (.+)$/m)?.[1],payload=frame.match(/^data: (.+)$/m)?.[1];
        if(!event||!payload)continue;
        const data=JSON.parse(payload);
        if(event==='urgent.status'&&data.state==='connected'){
          stats.polls++;if(data.baseline)stats.baseline++;
        }
        if(event==='urgent.cancel'){stats.cancellations++;current=null;}
        if(event==='urgent.prepare'){
          stats.prepares++;current={operation:'receipt',receiptToken:data.receiptToken,deliveryId:data.id};
          if(!hold)await api(path,{...current,stage:'ready'});
        }
        if(event==='urgent.delivery'){
          assert.equal(data.id,current?.deliveryId);
          assert.match(data.text,/^Simulation\. Critical alert:/);
          assert.doesNotMatch(data.text,/untrusted producer/);
          stats.deliveries++;
          const receipt=await api(path,{...current,stage:'endpointAccepted'});
          assert.equal(receipt.humanAcknowledged,false);stats.accepted++;
        }
      }
    }
  }catch(error){if(!signal.aborted)problem=error;}
  finally{await reader.cancel().catch(()=>{});}
}
let hold=false;
async function disconnect(){
  if(!stop)return;
  stop.abort();await reading;stop=null;
  await until(async()=>!(await api(path)).connected);
}
async function connect(){
  await disconnect();
  if(problem)throw problem;
  const baseline=stats.baseline;
  stop=new AbortController();
  const res=await request(events,undefined,stop.signal);
  assert.equal(res.status,200);
  reading=consume(res.body.getReader(),stop.signal);
  await until(()=>stats.baseline===baseline+1);
}
async function summary(){
  if(problem)throw problem;
  const view=await api(path);
  return {...stats,connected:view.connected,configured:view.configured,records:view.conditions.map(row=>({
    id:row.condition.conditionRef,revision:row.condition.revision,status:row.condition.status,baseline:row.baselineSeen,
    reasons:row.reasons})),results:view.deliveries.map(row=>({id:row.conditionRef,stage:row.stage,
      acknowledged:!!row.acknowledgedAt,accepted:!!row.endpointAcceptedAt}))};
}
async function control({op,epoch,producer,policy,ms,expected,waitForPreparation}){
  if(op==='start'&&!app){
    assert.equal(epoch,'2027-01-07T21:55:00.000Z');
    mock.timers.enable({apis:['Date'],now:Date.parse(epoch)});
    const config=loadProfile('test');
    config.authority.authentication='local-password';
    config.storage={databasePath:join(root,'app.sqlite'),artifactDirectory:join(root,'artifacts')};
    options={config,localAuth:auth,audiencePrivacy:{sourceIds:[]}};
    if(producer){
      const {baseUrl,token,siteRef,worldRef,binding,bundleDigest}=producer;
      assert.match(baseUrl,/^http:\/\/127\.0\.0\.1:\d+$/);assert.equal(producer.liveEffects,false);
      assert.equal(bundleDigest,EXPECTED_PWCE_CONDITION_BUNDLE.bundleDigest);
      options.urgentConditions={baseUrl,token,siteRef,worldRef,bindings:[binding],replay:true,pollIntervalMs:250};
    }
    await open();
    if(!producer){
      const refusal=await request(events);
      const answer=await refusal.json();
      assert.equal(refusal.status,503);assert.equal(answer.code,'urgent_sources_not_configured');
      return {unsupported:true};
    }
    await connect();
  }else if(op==='configure'){
    await disconnect();
    assert.ok(['quiet','bypass','snooze','disabled','enabled'].includes(policy));
    const {settings}=await api(path);
    const quiet=policy==='quiet'||policy==='bypass';
    const source=options.urgentConditions.bindings[0];
    await api(path,{operation:'configure',expectedRevision:settings.revision,modality:'text',
      quietHours:quiet?{startMinute:1200,endMinute:1380,timeZone:'UTC'}:null,
      snoozedUntil:policy==='snooze'?new Date(Date.now()+20000).toISOString():null,
      rules:[{sourceRef:source.sourceRef,eventClass:source.eventClass,enabled:policy!=='disabled',bypassQuietHours:policy==='bypass'}]});
    await connect();
  }else if(op==='hold'){hold=true;}
  else if(op==='unhold'){hold=false;}
  else if(op==='withdraw'){
    await api('/api/runtime/v1/audience',{mode:'shared'});
    await until(()=>!current||stats.cancellations>0);
    return {privateReadDenied:(await request(path)).status===403,deliveries:stats.deliveries};
  }else if(op==='resume'){
    await api('/api/runtime/v1/audience',{mode:'solo',seconds:300});
    await connect();
  }else if(op==='stop'){await disconnect();}
  else if(op==='restart'){await disconnect();await app.shutdown();await open();await connect();}
  else if(op==='time'){
    assert.ok(Number.isSafeInteger(ms)&&ms>0&&ms<=600000);
    mock.timers.tick(ms);
  }else if(op==='observe'){
    const before=stats.polls;
    await until(()=>stats.polls>before);
    if(expected!=null)await until(()=>stats.accepted>=expected);
    if(waitForPreparation)await until(()=>!!current);
    assert.ok((await api(path)).connected);
  }else throw Error('Unknown operation');
  return summary();
}

process.on('message',msg=>{
  serial=serial.then(async()=>{
    try{const result=await control(msg);if(process.connected)process.send({id:msg.id,result});}
    catch(error){
      const line=error.stack?.match(/urgent-qualification-host\.mjs:(\d+)/)?.[1];
      if(process.connected)process.send({id:msg.id,error:'Urgent owner check '+(line??'unavailable')});
    }
  });
});
process.once('disconnect',async()=>{
  stop?.abort();
  try{await serial;await reading;await app?.shutdown();}
  finally{mock.timers.reset();await rm(root,{recursive:true,force:true});}
});
