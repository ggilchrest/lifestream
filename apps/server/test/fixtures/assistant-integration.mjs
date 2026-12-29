import assert from 'node:assert/strict';
import {mkdir,mkdtemp,rm,writeFile} from 'node:fs/promises';
import {randomBytes,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {createLifestreamServer} from '../../src/index.ts';
import {loadProfile} from '../../src/config/loader.ts';
import {snapshotCandidate,restoreCandidate} from '../../src/admin/candidate-snapshot.ts';
import {FixtureCapabilityProvider} from '../../../../packages/providers-fixture/src/capability/provider.ts';

const capability={id:'synthetic.echo',version:'1.0.0',inputSchema:{type:'object',required:['text'],properties:{text:{type:'string'}}},
  outputSchema:{type:'object'},sideEffect:'reversible',authorization:'required',idempotency:'idempotent',
  latencyClass:'fast',offlineAvailable:true,simulationSupported:true,route:'synthetic-fixture'};
const password=()=>randomBytes(28).toString('hex');
export async function assistantIntegration(t) {
  const root=await mkdtemp(join(tmpdir(),'ls-integrated-assistant-'));
  const candidate=join(root,'candidate'),packages=join(root,'packages'),snapshot=join(root,'snapshot'),restored=join(root,'reopened');
  const installerToken=password(),ownerPassword=password(),memberPassword=password(),sessionEnvironmentId=randomUUID();
  await mkdir(candidate);await mkdir(packages);
  await writeFile(join(candidate,'candidate.json'),JSON.stringify({schemaVersion:'1.0.0',profile:'test'}));
  await writeFile(join(packages,'index.json'),'[]');
  let app,origin,invocations=0;
  const prompts=[];
  t.after(async()=>{try{await app?.shutdown();}finally{await rm(root,{recursive:true,force:true});}});
  async function start(directory=candidate) {
    if(app)await app.shutdown();
    const config=loadProfile('test');
    config.storage={databasePath:join(directory,'data.sqlite'),artifactDirectory:join(directory,'artifacts')};
    config.authority.authentication='local-password';
    const schemas=FixtureCapabilityProvider.schemaArtifacts([capability],()=>true);
    const provider=new FixtureCapabilityProvider([capability],schemas);
    const invoke=provider.invoke.bind(provider);
    provider.invoke=async(...args)=>{invocations++;return invoke(...args);};
    const source=directory===candidate;
    const settings={config,sessionEnvironmentId,audiencePrivacy:{sourceIds:[]},
      presentationPackages:{directory:source?packages:join(directory,'packages')},
      localAuth:{stateDirectory:join(directory,'safety'),...(source?{installerToken}:{})}};
    const custom={capabilityProvider:provider,capabilitySchemas:schemas};
    if(!source)assert.throws(()=>createLifestreamServer({...settings,...custom}),/quarantined/);
    app=createLifestreamServer({...settings,...(source?custom:{})});
    await app.start();
    origin='http://127.0.0.1:'+app.address().port;
    app.providers.inference.generate=async function*(request) {
      prompts.push({assistant:request.scope.assistantId,sections:JSON.stringify(request.sections)});
      yield {kind:'text',text:'A scripted response.'};yield {kind:'done'};
    };
  }
  await start();
  async function client(name='owner',enroll=false) {
    const headers={'content-type':'application/json'};
    const request=(path,body)=>fetch(origin+path,{headers:{...headers,origin},method:body===undefined?'GET':'POST',
      ...(body===undefined?{}:{body:JSON.stringify(body)})});
    const api=async(path,body,expected)=>{
      const response=await request(path,body);
      const result=await response.json();
      assert.ok(expected===undefined?response.ok:response.status===expected,
        (body===undefined?'GET ':'POST ')+path+' '+response.status+' '+(result.code??result.error?.code??''));
      return result;
    };
    const login=await request('/api/auth/v1/'+(enroll?'setup':'sign-in'),
      {username:name,password:name==='owner'?ownerPassword:memberPassword,...(enroll?{installerToken}:{})});
    assert.equal(login.status,enroll?201:200);
    headers.cookie=login.headers.get('set-cookie').split(';')[0];
    const {session}=await login.json();
    headers['x-lifestream-csrf']=session.csrfToken;
    const configure=async()=>{
      await api('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',bindingKey:randomUUID()});
      await api('/api/runtime/v1/audience',{mode:'solo',seconds:300});
    };
    const chat=async(assistantId,userInput)=>{
      const count=prompts.length,resp=await request('/api/runtime/v1/messages',{assistantId,userInput});
      assert.equal(resp.status,200);assert.match(await resp.text(),/interaction.completed/);
      assert.equal(prompts.length,count+1);
      assert.equal(prompts.at(-1).assistant,assistantId);
      return prompts.at(-1).sections;
    };
    return {sessionId:session.sessionId,principalId:session.principalId,request,api,configure,chat};
  }
  const primary=await client('owner',true);
  await primary.api('/api/auth/v1/accounts',{username:'member',password:memberPassword},201);
  return {
    get origin(){return origin;},get app(){return app;},get invocations(){return invocations;},
    primary,client,ownerPassword,memberPassword,tool:capability.id,
    snapshot:()=>snapshotCandidate({candidate,packages,destination:snapshot}),
    restart:()=>start(),
    async restore(){
      const receipt=await restoreCandidate({snapshot,currentSafety:join(candidate,'safety'),destination:restored});
      assert.equal(receipt.authority,'quarantined');await start(restored);return receipt;
    }
  };
}
