// Test-only child with disposable owner state. The test must establish actual
// accounts, bindings, conversations and renderer leases through local HTTP.
import {randomUUID} from 'node:crypto';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {mkdtemp, rm} from 'node:fs/promises';
import {mock} from 'node:test';
import {loadProfile} from '../apps/server/src/config/loader.ts';
import {createLifestreamServer} from '../apps/server/src/index.ts';
import {configureReminders} from '../apps/server/src/composition/reminders.ts';

if (!process.send) throw Error('Start via an isolated fixture controller');
process.umask(0o077);
const directory=await mkdtemp(join(tmpdir(),'reminder-qualification-'));
const epoch=Date.parse('2027-01-07T21:55:00Z');
mock.timers.enable({apis:['Date'],now:epoch});
const localAuth={stateDirectory:join(directory,'auth'),installerToken:randomUUID()};
const config=loadProfile('test');
config.authority.authentication='local-password';
config.storage={databasePath:join(directory,'app.sqlite'),artifactDirectory:join(directory,'artifacts')};
let app, port, bindings, gatewayCalls=0;
const pushes=[];
const phonePush={environment:'sandbox',topic:'org.example.fixture',
  async send(_device,message){
    if(!['reminder','resolved'].includes(message.kind)||Object.keys(message).some(k=>!['kind','key','version'].includes(k)))throw Error('unexpected push');
    pushes.push({kind:message.kind,key:message.key});
    return 'accepted';
  }};

async function start() {
  if (app) await app.shutdown();
  const options=bindings?configureReminders(bindings,config,{
    phonePush,
    fetchImpl:async (url,init)=>{
      const target=new URL(url);
      if(target.origin!==config.pwceProfile.endpoint||!target.pathname.startsWith('/gateway/v1/')) throw Error('Outside fixture transport');
      gatewayCalls++;
      return fetch(target,{...init,redirect:'error'});
    }
  }):{};
  app=createLifestreamServer({config,localAuth,personalLists:true,mobileSchemaPlan:'calendar-consent/1',
    conversationDeliverySchemaPlan:'conversation-delivery/1',
    ...(port?{port}:{}),...options});
  await app.start();
  port=app.address().port;
}

async function command({op,at,world,owner,assistantId,walls}) {
  if(op==='start'&&!app) {
    if(!/^http:\/\/127\.0\.0\.1:\d{1,5}$/.test(world.url)||world.site!=='home.one'||
      world.person!=='person.fixture'||world.worldRef!=='world.personal.v1'||typeof world.token!=='string')throw Error('Invalid local Gateway');
    process.env.REMINDER_FIXTURE_ACCESS=world.token;
    config.providers.world='pwce';
    config.providers.capability='pwce';
    config.authority.provider='pwce';
    config.secretRefs={gateway:{kind:'env',name:'REMINDER_FIXTURE_ACCESS'}};
    config.pwceProfile={endpoint:world.url,worldRef:world.worldRef,executionEnvironmentRef:'test',siteRefs:[world.site],
      principalRef:'agent.fixture',lifestreamEnvironmentId:'fixture.local',tokenSecretRef:'gateway',timeoutMs:2500,maximumPromptBytes:4096};
    await start();
    return {origin:'http://127.0.0.1:'+port,installerToken:localAuth.installerToken};
  }
  if(!app)throw Error('Inactive test host');
  if(op==='bind'&&Array.isArray(walls)&&walls.length<=4){
    bindings={
      displays:walls.map(({id,place,fallback=false})=>({owner,assistantId,endpointId:id,place,personal:false,fallback})),
      people:[{owner,site:'home.one',person:'person.fixture',property:'state',maxAgeMs:30000,
        zones:{shop:'shop',hall:'hall',home:'residence',away:'away'},homeStates:{home:'home',away:'away',shop:'home',hall:'home'},
        identity:{assistantRef:'assistant.fixture',endpointRef:'scheduler.fixture',participantRefs:['participant.fixture'],audienceRef:'audience.fixture'}}]
    };
    await start();
  }else if(op==='restart')await start();
  else if(op==='time'&&Number.isSafeInteger(at)&&at>=Date.now())mock.timers.setTime(at);
  else if(op==='tick'&&bindings)await app.reminderHost.tick();
  else if(op!=='status')throw Error('Unknown test operation');
  return {gatewayCalls,pushes};
}

let queue=Promise.resolve(), closing;
process.on('message',msg=>{
  queue=queue.then(async()=>{
    try {process.send({id:msg.id,result:await command(msg)});}
    catch(error){if(process.connected)process.send({id:msg.id,error:error.message});}
  });
});
function close(){
  closing??=queue.finally(async()=>{
    try{await app?.shutdown();}finally{
      await rm(directory,{force:true,recursive:true});
      if(process.connected)process.disconnect();
    }
  });
}
process.once('disconnect',close);
process.once('SIGTERM',close);
