import {buildRetainedProbe} from './fixtures/retained-probe.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const hash=b=>createHash('sha256').update(b).digest('hex');
test('current Swift consumer replays pinned synthetic control capture without clearing',{timeout:30000},async t=>{
 const fixture=process.env.MOBILE_CONTROL_CAPTURE_FINAL;if(!fixture){t.skip('Set MOBILE_CONTROL_CAPTURE_FINAL to retained synthetic final capture');return}if(process.platform!=='darwin'){t.skip('Apple Foundation and CryptoKit required');return}
 for(const [file,digest] of [['control-responses.json','5cbd99fb135b2476652a4344ab9fdb1ca72fd7cb0311aca41d2686c9ad585280'],['runtime-provenance.json','9ab92d4ada8d32141371651f38e97c6b5e8539a2560b01a35b72eba73e6202d4'],['fresh-policy-response.json','a3ca4eb0b874a8fa99b183599e5afb7917adbcca7f48e4afb133f072bfb764ba']])assert.equal(hash(await readFile(join(fixture,file))),digest);
 const names=['journal.json','alias-journal.json','stale-journal.json'],before=await Promise.all(names.map(async n=>hash(await readFile(join(fixture,n))))),dir=await mkdtemp(join(tmpdir(),'control-current-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 for(const [name,expected] of [
  ['mobile-control-final-regenerate.swift',/all seven envelope bytes reproduced/],
  ['mobile-control-final-replay.swift',/11 actual disposable server cases assessed/]
 ]){
  const probe=await buildRetainedProbe(dir,name);
  const run=spawnSync(probe,[fixture],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  assert.match(run.stdout,expected);
 }
 const after=await Promise.all(names.map(async n=>hash(await readFile(join(fixture,n)))));
 assert.deepEqual(after,before);
});
