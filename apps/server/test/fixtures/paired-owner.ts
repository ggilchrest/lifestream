import {randomBytes,randomUUID,createHash} from 'node:crypto';
import {mkdir,mkdtemp,realpath,rm,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import assert from 'node:assert/strict';
import {createLifestreamServer} from '../../src/index.ts';
import {loadProfile} from '../../src/config/loader.ts';
import {DesktopSessionStore,ExperienceRepository} from '@lifestream/storage-sqlite';
import {defaultTopics} from '@lifestream/contracts/experience';
import {binding,mockDesktop} from './desktop-workspace.ts';
import {DesktopControl} from '../../src/runtime/desktop-control.ts';
import {executeList} from '../../src/runtime/personal-lists.ts';

type WorkspaceActivity={controlEpoch:number;version:string;finish():Promise<void>;close():Promise<void>};
type WorkspaceDrill={
 desktop:import('../../src/runtime/desktop-host.ts').DesktopConfiguration;
 open(input:{base:string;assistantId:string;owner:string;password:string}):Promise<WorkspaceActivity>;
};

export async function recoveryFixture(plan:'ordinary'|'combined'|'delivery'|'indexed'='ordinary',workspace?:WorkspaceDrill){
 if(workspace)assert.equal(plan,'delivery');
 const root=await mkdtemp(join(await realpath(tmpdir()),'isolated-lifestream-'));
 const candidate=join(root,'candidate'),packages=join(root,'resources');
 await mkdir(candidate,{mode:0o700});await mkdir(join(packages,'synthetic'),{recursive:true,mode:0o700});
 await writeFile(join(candidate,'candidate.json'),JSON.stringify({schemaVersion:'1.0.0',profile:'test'}));
 const model=JSON.stringify({asset:{version:'2.0'},scenes:[{nodes:[]}],scene:0});const manifest={schemaVersion:'1.0.0',id:'synthetic',version:'1',label:'Synthetic',renderer:'three-glb.v1',model:'model.gltf',resources:[{path:'model.gltf',bytes:Buffer.byteLength(model),sha256:createHash('sha256').update(model).digest('hex'),mime:'model/gltf+json'}],framing:{distance:1,targetHeight:.5},animations:{},capabilities:{lipSync:'none',facialAnimation:false},fallback:'neutral'};
 await writeFile(join(packages,'index.json'),'["synthetic"]');await writeFile(join(packages,'synthetic/manifest.json'),JSON.stringify(manifest));await writeFile(join(packages,'synthetic/model.gltf'),model);await writeFile(join(packages,'unrelated-source.txt'),'Do not include undeclared source files');
 const installerToken=randomBytes(32).toString('hex'),password=randomUUID();
 const config=loadProfile('test');config.authority.authentication='local-password';
 const delivery=plan==='delivery'||plan==='indexed';
 const special=plan==='combined'?{
  mobileSchemaPlan:'calendar-consent/1' as const,personalLists:true,
  groundedResearch:{library:true,topics:[],allowedOrigins:[],rights:{policyRef:'synthetic-only',
   licenseUrl:'https://example.invalid/license',use:'passages' as const,retain:'passages' as const},
   read:async()=>{throw Error('External reads disabled');}},
  messageReactionSchemaPlan:'message-reactions-combined/1' as const
 } : delivery ? {
  ...(plan==='indexed'?{experienceHistorySchemaPlan:'experience-history/1' as const}:{}),
  conversationDeliverySchemaPlan:'conversation-delivery/1' as const,objectAssistanceSchemaPlan:'object-assistance/1' as const}:{};
 let automaticCalls=0;
 const host=(directory:string,live:boolean,launch=createLifestreamServer)=>launch({...special,
   ...(live&&workspace?{desktop:workspace.desktop,sessionEnvironmentId:randomUUID()}:{}),
   ...(!live?{reminderHost:{now:Date.now,phonePush:{environment:'sandbox' as const,topic:'fixture.application',
      async send(){automaticCalls++;return 'accepted' as const;}},
     presence:async()=>{automaticCalls++;return undefined;},endpoints:()=>{automaticCalls++;return [];}},
     desktop:{hosts:()=>{automaticCalls++;return [];},trustedProxy:()=>true}}:{}),
   config:{...config,storage:{databasePath:join(directory,'data.sqlite'),artifactDirectory:join(directory,'artifacts')}},
   localAuth:{stateDirectory:join(directory,'safety'),...(live?{installerToken}:{})},
   historyRetention:{mode:'localUserConsent',retention:'untilDeletion',journalInitialization:live?'initializeEmpty':'requireExisting'},
   historyStateRoot:directory,audiencePrivacy:{sourceIds:[]},presentationPackages:{directory:live?packages:join(directory,'packages')}});
 const app=host(candidate,true);
 let stopped=false,desktop:DesktopControl|undefined,active:WorkspaceActivity|undefined;
 const stop=async()=>{if(!stopped){stopped=true;
  try{await active?.close();await desktop?.close();}finally{await app.shutdown();}}};
 const close=async()=>{await stop();await rm(root,{recursive:true,force:true});};
 try{
  await app.start();
  const base='http://127.0.0.1:'+app.address().port;
  const headers:Record<string,string>={origin:base,'content-type':'application/json'};
  const send=(path:string,body?:unknown)=>fetch(base+path,{method:body?'POST':'GET',headers,...(body?{body:JSON.stringify(body)}:{})});
  const api=async(path:string,body?:unknown)=>{
   const r=await send(path,body);
   assert.ok(r.ok,'Synthetic '+path.split('?')[0]+' returned '+r.status);
   return r.json();
  };
  const setup=await send('/api/auth/v1/setup',{username:'owner',password,installerToken});
  assert.equal(setup.status,201);headers.cookie=setup.headers.get('set-cookie')!.split(';')[0]!;
  const {session}=await setup.json();headers['x-lifestream-csrf']=session.csrfToken;
  headers['x-lifestream-user-context']=(await api('/api/auth/v1/user-context')).contextRef;
  const assistant=await api('/api/admin/v1/assistants',{displayName:'Synthetic recovery'});
  const {assistantId}=assistant;
  await api('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:assistant.profile.profileId,expectedActiveRevision:null});
  await api('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',bindingKey:randomUUID()});
  await api('/api/runtime/v1/audience',{mode:'solo',seconds:300});
  const {relationship}=await api('/api/admin/v1/assistants/'+assistantId+'/relationships',{});
  const path='/api/admin/v1/assistants/'+assistantId+'/relationships/'+relationship.relationshipId;
  const text='SYNTHETIC_FORGET_AFTER_EXPORT';
  const record=(await api(path+'/candidates',{content:text,source:'synthetic',sourceFamily:'recovery-test',
   uncertainty:'low',expectedRevision:relationship.revision,idempotencyKey:randomUUID()})).candidate;
  const db=(app as any).database,owner=session.principalId;
  const reminder=executeList(db,owner,{kind:'remind',title:'Synthetic reminder',cue:'shop'},randomUUID(),'UTC',Date.now()).items[0]!;
  const key=randomUUID();
  const deviceToken=randomBytes(32).toString('hex');
  db.transaction((tx:any)=>{
   tx.run("INSERT INTO reminder_devices VALUES(?,?,?,1,?,'sandbox','fixture.application')",owner,'wall',assistantId,deviceToken);
   tx.run("INSERT INTO reminder_targets(item,revision,owner,endpoint,device_revision,lease,lease_until,push_state,attempts) VALUES(?,1,?,'wall',1,'synthetic-reservation',?,'waiting',1)",
    reminder.id,owner,Date.now()+60000);
  });
  const actionRef=randomUUID();
  if(plan==='indexed'){
   const scope={principalId:owner,assistantId,relationshipId:relationship.relationshipId};
   const history=new ExperienceRepository(db);
   history.configure(scope,0,{enabled:true,frozen:false,retention:'sourceBound',topicPolicies:defaultTopics},
    {allowed:true,revision:1,dimensions:{}});
  }
  if(delivery){
   db.connection.prepare("INSERT INTO object_action_receipts(action_ref,scope_key,context_key,site_ref,capability,request_digest,review_ref,expires_at,updated_at,state,approval_ref) VALUES(?,?,?,'home.one','world.searchForObject',?,?,?,?, 'running',?)")
    .run(actionRef,'1'.repeat(64),'2'.repeat(64),'3'.repeat(64),randomUUID(),Date.now()+30000,Date.now(),randomUUID());
  }
  const savedFile=join(root,'workspace','document.txt');
  let oldControl:number|undefined;
  let checkRetired:(()=>Promise<void>)|undefined;
  const activity=async()=>{
   assert.equal(desktop,undefined);assert.equal(active,undefined);
   if(workspace){
    active=await workspace.open({base,assistantId,owner,password});
    oldControl=active.controlEpoch;
    const row=db.connection.prepare('SELECT projection_json FROM desktop_sessions').get();
    const projected=JSON.parse(row.projection_json);
    assert.equal(projected.state,'assistantControlled');
    assert.equal(projected.controlEpoch,oldControl);assert.ok(projected.owner);
    return {observedBeforeControl:true,authorizedControllers:1,activeTask:true,version:active.version};
   }
   await mkdir(join(root,'workspace'),{mode:0o700});
   await writeFile(savedFile,'Earlier version',{mode:0o600});
   const instant=Date.now(),now=()=>instant,b=binding(owner,assistantId);
   const {host:mock,status,counters}=mockDesktop(b,now);
   const group=desktop=new DesktopControl({host:mock,store:new DesktopSessionStore(db,now),
    now,monotonic:now,trusted:()=>true,invalidate(){}});
   await group.initialize();assert.equal(group.session.state,'observing');
   const caller={subject:{actorId:owner,effectiveUserId:owner,authenticatedSessionId:session.sessionId,
    installationId:b.installationId,contextRef:headers['x-lifestream-user-context']!,generation:1,authorityRevision:1,conversationId:randomUUID()},
    current:()=>true,audit:()=>{}};
   const view={surfaceId:b.surfaces[1]!.surfaceId,viewerId:randomUUID(),clientInstanceId:randomUUID(),current:()=>true};
   const initial=group.session;
   const take=await group.transition(caller,{schemaVersion:'1.0.0',operationId:randomUUID(),idempotencyKey:randomUUID(),
    clientInstanceId:view.clientInstanceId,sessionId:initial.sessionId,resourceGroupId:b.resourceGroupId,
    expectedSessionEpoch:initial.sessionEpoch,expectedControlEpoch:initial.controlEpoch,expectedOwnershipRevision:initial.ownershipRevision,
    operation:'takeOver',payload:{surfaceId:view.surfaceId}},view);
   assert.equal(take.status,'completed');assert.equal(counters.grants,1);
   oldControl=group.session.controlEpoch;
   const frame={leaseId:group.session.owner!.leaseId,controlEpoch:oldControl,ownershipRevision:group.session.ownershipRevision,
    sessionEpoch:group.session.sessionEpoch,sourceRevision:1,width:1024,height:720,sequence:1,input:{kind:'keyDown' as const,code:'ShiftLeft'}};
   await group.input(view,frame);assert.equal(status.neutral,false);
   checkRetired=async()=>{
    await writeFile(savedFile,'New file contents after backup');
    await group.revoke('rollback',true);
    assert.equal(status.neutral,true);assert.equal(status.leaseId,null);
    await assert.rejects(group.input(view,{...frame,sequence:2}));
    assert.equal(counters.inputs,1);assert.equal(counters.grants,1);
   };
   return {observedBeforeControl:true,authorizedControllers:1,heldInput:true};
  };
  const saving='/api/runtime/v1/conversation-retention?scope=account';
  const toggle=async()=>{
   const prior=await api(saving);
   assert.equal(prior.enabled,true);
   await api(saving,{schemaVersion:'1.0.0',operation:'setAccountSaving',enabled:false,expectedRevision:prior.revision});
   assert.equal((await api(saving)).enabled,false);
  };
  const advance=async()=>{
   if(workspace){assert.ok(active);await active.finish();}
   await toggle();
   await checkRetired?.();
   const prior=(await api(path)).relationship;
   await api(path+'/privacy',{action:'forget-derived-information',expectedRevision:prior.revision,idempotencyKey:randomUUID(),
     targets:[{kind:'record',id:record.candidateId,revision:1}]});
   db.connection.prepare("UPDATE personal_list_items SET delivery='delivered',delivered_at=?,delivered_to='wall' WHERE id=?").run(Date.now(),reminder.id);
   executeList(db,owner,{kind:'done',target:reminder.id,revision:1},key,'UTC',Date.now());
  };
  const verify=async(directory:string,launch=createLifestreamServer)=>{
   const file=join(directory,'data.sqlite');
   const restored=new DatabaseSync(file,{readOnly:true});
   try{
    assert.equal(restored.prepare('PRAGMA integrity_check').get()?.integrity_check,'ok');
    const relationshipView=JSON.parse(String(restored.prepare('SELECT payload_json FROM assistant_relationships').get()?.payload_json));
    assert.equal(relationshipView.candidates[0].content,'');
    if(oldControl!==undefined){
     const rows=restored.prepare('SELECT projection_json FROM desktop_sessions').all();
     assert.equal(rows.length,1);
     const session=JSON.parse(String(rows[0]!.projection_json));
     assert.ok(session.controlEpoch>oldControl&&session.owner===null&&session.state==='recoveryRequired');
     if(workspace){
      const submission=restored.prepare("SELECT count(*) n FROM conversation_submissions WHERE effective_user_id=? AND assistant_id=? AND state='completed' AND disposition='settled'").get(owner,assistantId);
      assert.equal(submission?.n,1);
      assert.equal(restored.prepare('SELECT count(*) n FROM desktop_viewers WHERE revoked=0').get()?.n,0);
     }else assert.equal(await readFile(savedFile,'utf8'),'New file contents after backup');
    }
    assert.equal(restored.prepare('SELECT count(*) n FROM local_sessions WHERE revoked=0').get()?.n,0);
    assert.equal(restored.prepare('SELECT count(*) n FROM reminder_devices WHERE token IS NOT NULL').get()?.n,0);
    assert.equal(restored.prepare("SELECT count(*) n FROM reminder_targets WHERE lease IS NOT NULL OR push_state='waiting'").get()?.n,0);
    const rows=restored.prepare('SELECT revision,delivery,done FROM personal_list_items WHERE id=?').all(reminder.id);
    assert.deepEqual(rows.map(row=>({...row})),[{revision:2,delivery:'acknowledged',done:1}]);
    assert.equal(restored.prepare('SELECT count(*) n FROM personal_list_commands WHERE owner=? AND request_id=?').get(owner,key)?.n,1);
    if(plan==='indexed'){
     assert.equal(restored.prepare('SELECT name FROM schema_migrations WHERE id=103').get()?.name,'experience_history_indexes');
     for(const index of ['experience_recent_history','experience_retained_summary']){
      assert.equal(restored.prepare("SELECT count(*) n FROM sqlite_schema WHERE name=? AND type='index' AND tbl_name='experience_lineage'").get(index)?.n,1);
     }
     const states=restored.prepare('SELECT payload_json FROM experience_state').all();
     assert.equal(states.length,1);
     const selection=JSON.parse(String(states[0]!.payload_json)).configuration;
     assert.equal(selection.enabled,false);
     assert.equal(selection.frozen,true);
    }
    if(delivery)assert.equal(restored.prepare('SELECT state FROM object_action_receipts WHERE action_ref=?').get(actionRef)?.state,'outcomeUnknown');
   }finally{restored.close();}
   assert.equal((await readFile(file)).includes(Buffer.from(text)),false);
   const copy=host(directory,false,launch);
   try{
    await copy.start();
    const address='http://127.0.0.1:'+copy.address().port;
    const head:Record<string,string>={origin:address,'content-type':'application/json',cookie:headers.cookie!};
    const read=(path:string,body?:unknown)=>fetch(address+path,{method:body?'POST':'GET',headers:head,...(body?{body:JSON.stringify(body)}:{})});
    assert.equal((await read('/api/auth/v1/session')).status,401);
    const signed=await read('/api/auth/v1/sign-in',{username:'owner',password});
    assert.equal(signed.status,200);head.cookie=signed.headers.get('set-cookie')!.split(';')[0]!;
    head['x-lifestream-csrf']=(await signed.json()).session.csrfToken;
    head['x-lifestream-user-context']=(await(await read('/api/auth/v1/user-context')).json()).contextRef;
    assert.equal((await(await read('/api/runtime/v1/recovery')).json()).quarantined,true);
    assert.equal((await read('/api/authority/v1/grants')).status,423);
    assert.equal((await(await read('/api/runtime/v1/audience')).json()).privateAllowed,false);
    await read('/api/runtime/v1/session-context',{expectedRevision:0,mode:'text',audienceScope:'authenticatedSession',bindingKey:randomUUID()});
    await read('/api/runtime/v1/audience',{mode:'solo',seconds:300});
    const policy=await read(saving);assert.equal(policy.status,423);
    assert.equal((await policy.json()).code,'restored_history_quarantined');
    const preferences=JSON.parse(await readFile(join(directory,'safety/conversation-retention-policy/owner.json'),'utf8'));
    assert.equal(preferences.accountSaving.find((row:any)=>row.userId===owner).enabled,false);
    assert.equal((copy as any).reminderHost,undefined);
    assert.equal((await read('/api/runtime/v1/desktop-sessions')).status,423);
    assert.equal(automaticCalls,0);
    return {forgotten:true,reminder:'acknowledged',results:1,saving:false,quarantined:true,freshSignIn:true,
     initialAudience:'protected',deliveries:automaticCalls,objectHeld:delivery,...(plan==='indexed'?{historyFrozen:true}:{}),desktopHeld:oldControl!==undefined};
   }finally{await copy.shutdown();}
  };
  return {root,candidate,packages,db,owner,actionRef,deviceToken,assistantId,reminder,activity,advance,toggle,stop,close,verify};
 }catch(error){await close();throw error;}
}
