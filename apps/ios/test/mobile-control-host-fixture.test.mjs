import {buildRetainedProbe} from './fixtures/retained-probe.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('injected source-only host keeps restrictions and unresolved originals',{timeout:30000},async t=>{
 const root=process.env.MOBILE_CONTROL_SEALED;if(!root){t.skip('Set MOBILE_CONTROL_SEALED to verified synthetic archive');return}if(process.platform!=='darwin'){t.skip('Apple Foundation and CryptoKit required');return}const fixture=join(root,'fixtures','mobile-control-outcome-fixtures.json');assert.equal(createHash('sha256').update(await readFile(fixture)).digest('hex'),'59173322fa8d5c770fff4da45a00eef690d570db90fce17ae050ff88da4e9e05');
 const dir=await mkdtemp(join(tmpdir(),'control-host-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const probe=await buildRetainedProbe(dir,'mobile-control-host-fixture.swift');
 const r=spawnSync(probe,[join(root,'fixtures')],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/four controls, local-first fencing, restart, context loss and read-only reconciliation passed/);
});
