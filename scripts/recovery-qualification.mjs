// Disposable recovery owner for local composition qualification only.
import {recoveryFixture} from '../apps/server/test/fixtures/paired-owner.ts';
import {exportRecoverySafety} from '../apps/server/src/admin/candidate-snapshot.ts';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {realpath} from 'node:fs/promises';
import assert from 'node:assert/strict';

export function createRecoveryOwner(workspace){
 let owner,indexed=false,serial=Promise.resolve(),sequence=0,closed=false;
 async function command({op,plan,folder,reader}){
  switch(op){
   case 'start':
    assert.ok(!owner&&['ordinary','delivery','combined','indexed'].includes(plan));
    owner=await recoveryFixture(plan,workspace);
    indexed=plan==='indexed';
    return {candidate:owner.candidate,packages:owner.packages};
   case 'safety':{
    const destination=join(owner.root,'current-'+(++sequence));
    await exportRecoverySafety({candidate:owner.candidate,destination});
    return destination;
   }
   case 'activity':return owner.activity();
   case 'advance':await owner.advance();if(workspace)await owner.stop();return true;
   case 'changed':{
    const result=owner.db.connection.prepare("UPDATE object_action_receipts SET state='outcomeUnknown',revision=revision+1 WHERE action_ref=? AND state='running'").run(owner.actionRef);
    assert.equal(result.changes,1);return true;
   }
   case 'verify':return owner.verify(folder);
   case 'previous':{
    const root=await realpath(reader);
    const revision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
    assert.equal(revision,'18eef116b419a4d7c109765b3e02578860d95bf7');
    assert.equal(execFileSync('git',['status','--porcelain'],{cwd:root,encoding:'utf8'}).trim(),'');
    const entry=join(root,'apps/server/dist/index.js');
    assert.equal(await realpath(entry),entry);
    const {createLifestreamServer}=await import(pathToFileURL(entry).href);
    if(indexed){
     await assert.rejects(owner.verify(folder,createLifestreamServer),/Migration 103 inventory mismatch/);
     return {reader:revision,refused:true,reason:'migration_unsupported'};
    }
    return {...await owner.verify(folder,createLifestreamServer),reader:revision};
   }
   default:throw Error('Unsupported recovery fixture operation');
  }
 }
 return {
  request(op,data={}){
   if(closed)return Promise.reject(Error('Qualification is closed'));
   const result=serial.then(()=>command({...data,op}));
   serial=result.then(()=>{},()=>{});
   return result;
  },
  async close(){closed=true;await serial;await owner?.close();}
 };
}

if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
 if(!process.send)throw Error('Requires a disposable run controller');
 process.umask(0o077);
 const service=createRecoveryOwner();
 process.on('message',async msg=>{
  try{const result=await service.request(msg.op,msg);process.send?.({id:msg.id,result});}
  catch{process.send?.({id:msg.id,error:'paired_application_fixture_failed'});}
 });
 process.once('disconnect',()=>service.close());
}
