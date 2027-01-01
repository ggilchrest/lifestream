import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtemp,readFile,writeFile,rm,realpath,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {prepareCandidate} from './start-candidate.mjs';
import {binding} from '../apps/server/test/fixtures/desktop-workspace.ts';

async function setup(t){
 const dir=await realpath(await mkdtemp(join(tmpdir(),'desktop-candidate-')));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const args=['--profile','test','--directory',dir,'--port','0'];
 const desktop={hosts:()=>[],trustedProxy:()=>false};
 return {dir,args,desktop};
}

test('an imported launcher starts nothing and validates the selected storage plans before writing',async t=>{
 const {dir,args,desktop}=await setup(t);
 for(const add of [['--history','other'],['--delivery','conversation-delivery/2'],['--port','1234'],['--objects']]){
  await assert.rejects(prepareCandidate([...args,...add],{desktop}));
  assert.deepEqual(await readdir(dir),[]);
 }
 await assert.rejects(prepareCandidate(args,{desktop:{hosts:[]}}));
 await writeFile(join(dir,'restore-quarantine.json'),'{}');
 await assert.rejects(prepareCandidate(args,{desktop}),/quarantin/i);
 assert.deepEqual(await readdir(dir),['restore-quarantine.json']);
});

test('only the enrolled account, installation and activated Assistant can provision a bound desktop',async t=>{
 const {dir,args,desktop}=await setup(t);
 const selected=[...args,'--delivery','conversation-delivery/1','--history','initializeEmpty'];
 const owner=await prepareCandidate(selected,{desktop});
 const app=owner.app;
 try{
  assert.throws(()=>app.address());assert.equal(app.desktopEligible(binding()),false);
  await app.start();
  const origin='http://127.0.0.1:'+app.address().port;
  const token=(await readFile(join(dir,'installer-token.txt'),'utf8')).trim();
  const headers={origin,'content-type':'application/json'};
  const request=(path,data)=>fetch(origin+path,{headers,...(data?{method:'POST',body:JSON.stringify(data)}:{})});
  const response=await request('/api/auth/v1/setup',{username:'synthetic-owner',password:randomUUID(),installerToken:token});
  assert.equal(response.status,201);
  const {session}=await response.json();
  headers.cookie=response.headers.get('set-cookie').split(';')[0];
  headers['x-lifestream-csrf']=session.csrfToken;
  const envelope=await (await request('/api/auth/v1/user-context')).json();
  headers['x-lifestream-user-context']=envelope.contextRef;
  const {assistantId,profile}=await (await request('/api/admin/v1/assistants',{displayName:'Synthetic desktop'})).json();
  const b=binding(session.principalId,assistantId,envelope.context.installationId);
  assert.equal(app.desktopEligible(b),false);
  assert.equal((await request('/api/admin/v1/assistants/'+assistantId+'/activate',
   {profileId:profile.profileId,expectedActiveRevision:null})).status,200);
  assert.equal(app.desktopEligible(b),true);
  for(const key of ['installationId','assistantId','effectiveUserId'])assert.equal(app.desktopEligible({...b,[key]:randomUUID()}),false);
  assert.equal(app.desktopEligible({...b,unknown:true}),false);
  const result=owner.describe();
  assert.equal(result.profile,'test');assert.equal(result.fixture,true);
  assert.equal(result.url,origin+'/control/#conversation');assert.ok(!JSON.stringify(result).includes(token));
  await writeFile(join(dir,'restore-quarantine.json'),'{}');
  assert.equal(app.desktopEligible(b),false);
  await rm(join(dir,'restore-quarantine.json'));
 }finally{await app.shutdown();}
 const next=await prepareCandidate([...args,'--delivery','conversation-delivery/1','--history','requireExisting'],{desktop});
 try{await next.app.start();assert.equal(next.describe().profile,'test');}
 finally{await next.app.shutdown();}
});

test('indexed history requires an exact recoverable selection and does not opt anyone in',async t=>{
 const {dir,args,desktop}=await setup(t);
 const objects=['--objects','storage-only'];
 const delivery=['--delivery','conversation-delivery/1'];
 const history=['--experience-history','experience-history/1'];
 for(const flags of [history,[...history,...delivery],[...history,...objects],
    [...delivery,...objects,'--experience-history','other'],[...history,...delivery,...objects,...history]]){
  await assert.rejects(prepareCandidate([...args,...flags],{desktop}));
  assert.deepEqual(await readdir(dir),[]);
 }
 const flags=[...args,...delivery,...objects];
 const start=async indexed=>{
  const {app,describe}=await prepareCandidate(indexed?[...flags,...history]:flags,{desktop});
  try{
   await app.start();
   const db=app.database;
   assert.equal(!!db.readGet('SELECT 1 FROM schema_migrations WHERE id=103'),indexed);
   assert.equal(db.readGet('SELECT count(*) n FROM experience_state').n,0);
   assert.equal(db.readGet('SELECT count(*) n FROM object_action_receipts').n,0);
   assert.equal(describe().restorePlan,indexed?'conversation-delivery-objects/2':undefined);
  }finally{await app.shutdown();}
 };
 await start(false);
 await start(true);
 await start(true);
});
