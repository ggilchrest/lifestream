import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {AssistantProfileRepository,Database} from '@lifestream/storage-sqlite';
import {SavedVoiceAdministration} from '../src/admin/saved-voices.ts';

test('activation tracks the previous effective voice across non-voice edits and new drafts without restoring a stale playback binding',t=>{
 const root=mkdtempSync(join(tmpdir(),'voice-restore-'));
 const assistant=randomUUID(),actor=randomUUID(),session=randomUUID(),provider='1'.repeat(64);
 const open=()=>{const db=new Database({path:join(root,'voice.sqlite')});db.migrate();return db;};
 let db=open();
 t.after(()=>{db.close();rmSync(root,{recursive:true,force:true});});
 const repo=new AssistantProfileRepository(db);
 const initial={assistantId:assistant,schemaVersion:'2.0.0' as const,status:'draft' as const,revision:1,
  voiceProfile:null,profileId:randomUUID(),displayName:'First name',createdAt:new Date().toISOString(),createdBy:actor};
 repo.create(initial);repo.activate(initial.profileId,null,actor,'Initial',initial.createdAt);
 const voices=new SavedVoiceAdministration(db);
 const save=(label:string)=>voices.create(assistant,{label,language:'en',settings:{description:label}},provider,
  {reference:true,description:true});
 const first=save('Warm'),second=save('Measured');
 const choose=(voice:typeof first,active:number)=>voices.activate(assistant,actor,session,
   {voiceRef:voice.voiceRef,expectedVoiceRevision:voice.revision,expectedReferenceSha256:null,expectedActiveRevision:active},provider);
 const original=voices.resolve(assistant,provider);
 choose(first,1);
 assert.equal(original.current(),false);
 const afterFirst=voices.resolve(assistant,provider);
 const toDefault=voices.inspect(assistant,provider).rollback!;
 assert.equal(toDefault.voiceRef,null);
 choose(second,2);
 assert.throws(()=>choose(first,2));
 assert.throws(()=>voices.rollback(assistant,actor,toDefault,provider));
 const next={...initial,profileId:randomUUID(),voiceProfile:second.voiceRef,displayName:'Updated name',revision:4};
 repo.create(next);repo.activate(next.profileId,3,actor,'Other field',next.createdAt);
 repo.create({...next,profileId:randomUUID(),revision:5,voiceProfile:null});
 const undo=voices.inspect(assistant,provider).rollback!;
 assert.equal(undo.voiceRef,first.voiceRef);
 for(const forged of [{...undo,expectedActiveRevision:3},{...undo,expectedReferenceSha256:'invalid'},
  {...undo,voiceRef:second.voiceRef},{...undo,previousProfileRevision:1},{...undo,extra:true}]){
  assert.throws(()=>voices.rollback(assistant,actor,forged,provider));
  assert.equal(voices.activeProfile(assistant)?.revision,4);
 }
 const restored=voices.rollback(assistant,actor,undo,provider);
 assert.equal(restored.revision,6);
 assert.equal(restored.displayName,'Updated name');
 assert.equal(restored.voiceProfile,first.voiceRef);
 assert.equal(afterFirst.current(),false,'a prior activation cannot become current again');
 assert.throws(()=>voices.rollback(assistant,actor,undo,provider));
 assert.equal(voices.inspect(assistant,provider).rollback!.voiceRef,second.voiceRef);
 db.close();db=open();
 const restarted=new SavedVoiceAdministration(db);
 assert.equal(restarted.resolve(assistant,provider).voiceProfile.voiceRef,first.voiceRef);
 assert.equal(restarted.inspect(assistant,provider).rollback!.voiceRef,second.voiceRef);
 assert.equal(restarted.inspect(assistant,'0'.repeat(64)).rollback,null);
});

test('explicitly restoring the configured voice invalidates earlier work even after returning to the same voice',t=>{
 const db=new Database({path:':memory:'});db.migrate();t.after(()=>db.close());
 const id=randomUUID(),actor=randomUUID(),repo=new AssistantProfileRepository(db);
 const before=repo.create({assistantId:id,schemaVersion:'2.0.0',status:'draft',revision:1,profileId:randomUUID(),
   voiceProfile:null,createdAt:new Date().toISOString(),createdBy:actor});
 repo.activate(before.profileId,null,actor,'Initial',before.createdAt);
 const voices=new SavedVoiceAdministration(db),binding='1'.repeat(64);
 const previous=voices.resolve(id,binding);
 const first=voices.create(id,{label:'Alternate',language:'en',settings:{}},binding,{description:true,reference:true});
 voices.activate(id,actor,actor,{voiceRef:first.voiceRef,expectedVoiceRevision:first.revision,expectedReferenceSha256:null,expectedActiveRevision:1},binding);
 const undo=voices.inspect(id,binding).rollback!;
 const restored=voices.rollback(id,actor,undo,binding);
 assert.equal(restored.voiceProfile,null);assert.equal(previous.current(),false);
 assert.deepEqual(voices.resolve(id,binding).voiceProfile,{voiceRef:'configured-default',revision:1});
});
