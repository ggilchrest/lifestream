import {buildRetainedProbe} from './fixtures/retained-probe.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('injected host assesses previously captured backend responses without clearing',{timeout:30000},async t=>{
 const fixture=process.env.MOBILE_CONTROL_CAPTURE_FINAL;if(!fixture){t.skip('Set MOBILE_CONTROL_CAPTURE_FINAL to retained synthetic final capture');return}if(process.platform!=='darwin'){t.skip('Apple Foundation and CryptoKit required');return}assert.equal(createHash('sha256').update(await readFile(join(fixture,'control-responses.json'))).digest('hex'),'5cbd99fb135b2476652a4344ab9fdb1ca72fd7cb0311aca41d2686c9ad585280');
 const dir=await mkdtemp(join(tmpdir(),'control-captured-host-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const probe=await buildRetainedProbe(dir,'mobile-control-captured-host.swift');
 const r=spawnSync(probe,[fixture],{encoding:'utf8'});assert.equal(r.status,0,r.stderr);assert.match(r.stdout,/injected host assessed captured pending and historical applied/);
});
