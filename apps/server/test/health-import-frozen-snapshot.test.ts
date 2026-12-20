import assert from 'node:assert/strict';
import {test} from 'node:test';
import {Database} from '@lifestream/storage-sqlite';
import {RecoveryJournal} from '../src/admin/recovery-journal.ts';

const principal='00000000-0000-4000-8000-000000000001';
const other='00000000-0000-4000-8000-000000000002';
const fence={family:'healthPolicy',principalId:principal,operationId:'00000000-0000-4000-8000-000000000003',requestDigest:'a'.repeat(64),reservationDigest:'b'.repeat(64)};
const first={principalId:principal,sourceKey:'c'.repeat(64),firstImportDigest:'d'.repeat(64)};
function isolated() {
 const db=new Database({path:':memory:',migrations:[]});
 db.exec('CREATE TABLE relationship_recovery_currency(singleton INTEGER PRIMARY KEY,epoch INTEGER); INSERT INTO relationship_recovery_currency VALUES(1,0); CREATE TABLE recovery_source_projection(singleton INTEGER PRIMARY KEY,epoch INTEGER); INSERT INTO recovery_source_projection VALUES(1,2)');
 const snapshot=JSON.stringify({schemaVersion:'1.0.0',epoch:0,intents:[],sourceSafety:{schemaVersion:'2.0.0',epoch:2,intents:[],policyOperations:[fence],acceptedImports:[first]}});
 return {db,snapshot,journal:RecoveryJournal.forImport(db,snapshot)};
}
test('isolated import snapshots are exact immutable generations with live projection checks',()=>{
 const {db,snapshot,journal}=isolated();
 try{
  const mutable=journal.sourceSnapshot();
  mutable.acceptedImports!.pop();
  assert.equal(journal.sourceSnapshot().acceptedImports!.length,1);
  journal.freezeImportSnapshots();
  const before=journal.sourceSnapshot();
  assert.equal(journal.sourceSnapshot(),before);
  assert.throws(()=>before.acceptedImports!.pop(),TypeError);
  assert.throws(()=>Object.assign(before.acceptedImports![0]!,{principalId:other}),TypeError);
  const nextPin={...first,principalId:other};
  assert.equal(journal.sourceImport(nextPin),'absent');
  assert.equal(journal.sourceImport(nextPin,true),'created');
  const after=journal.sourceSnapshot();
  assert.notEqual(before,after);
  assert.equal(before.acceptedImports!.length,1);
  assert.deepEqual(after.acceptedImports,[first,nextPin]);
  assert.equal(journal.sourceImport({...first,firstImportDigest:'e'.repeat(64)}),'conflict');
  assert.equal(journal.sourceImport(first),'matching');
  assert.throws(()=>after.acceptedImports!.pop(),TypeError);
  db.exec('UPDATE recovery_source_projection SET epoch=4 WHERE singleton=1');
  assert.equal(journal.sourceCurrent(),false);
  assert.throws(()=>journal.sourceSnapshot());
  db.exec('UPDATE recovery_source_projection SET epoch=3 WHERE singleton=1');
  assert.equal(journal.sourceSnapshot(),after);
  assert.equal(JSON.parse(snapshot).sourceSafety.acceptedImports.length,1);
 }finally{db.close();}
});