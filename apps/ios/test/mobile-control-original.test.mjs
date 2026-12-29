import {buildRetainedProbe} from './fixtures/retained-probe.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
test('sealed contract original requests and protected custody',{timeout:30000},async t=>{
 const root=process.env.MOBILE_CONTROL_SEALED;if(!root){t.skip('Set MOBILE_CONTROL_SEALED to verified sealed producer archive');return}if(process.platform!=='darwin'){t.skip('Apple Foundation and CryptoKit required');return}const expected=[['mobile-control-canonical-vectors.json','b10bb4997da95f94fd0df1823baa0f18c53f5c4c284b4e16831306254a6d1eed'],['mobile-control-outcome-fixtures.json','59173322fa8d5c770fff4da45a00eef690d570db90fce17ae050ff88da4e9e05']];for(const [name,digest] of expected)assert.equal(createHash('sha256').update(await readFile(join(root,'fixtures',name))).digest('hex'),digest);
 const dir=await mkdtemp(join(tmpdir(),'control-original-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const probe=await buildRetainedProbe(dir,'mobile-control-original-probe.swift');const args=[join(root,'fixtures')];if(process.env.MOBILE_CONTROL_EDGE_FIXTURE){const edge=process.env.MOBILE_CONTROL_EDGE_FIXTURE;assert.equal(createHash('sha256').update(await readFile(edge)).digest('hex'),'6df322d87c02c7b6c468c916fd2ffe21df2d0ede88a7b406b9e45528609b7177');args.push(edge)}const run=spawnSync(probe,args,{encoding:'utf8'});assert.equal(run.status,0,run.stderr);assert.match(run.stdout,/9 canonical vectors, 11 receipt fixtures and restart fences passed/);
});
