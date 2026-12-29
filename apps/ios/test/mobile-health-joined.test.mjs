import {buildRetainedProbe} from './fixtures/retained-probe.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm,copyFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const hash=b=>createHash('sha256').update(b).digest('hex');
test('captured Swift-to-server-to-Swift replay preserves scoped durable outcomes',{timeout:30000},async t=>{
 const fixture=process.env.MOBILE_JOINED_FIXTURE;if(!fixture){t.skip('Set MOBILE_JOINED_FIXTURE to the synthetic captured server artifact');return}if(process.platform!=='darwin'){t.skip('Swift Foundation required');return}
 const seed=await readFile(join(fixture,'seed.json')),server=await readFile(join(fixture,'server-responses.json'));assert.equal(hash(server),process.env.MOBILE_JOINED_RESPONSE_SHA256||'71a4bd7679249494ad86e082c1f5651c792f2cd35d4cbab7ef64a9005a04c7a8');const parsed=JSON.parse(server);assert.equal(parsed.syntheticOnly,true);assert.equal(parsed.realProviderCalls,0);assert.equal(parsed.physicalDeviceAcceptance,false);assert.equal(JSON.parse(seed).syntheticOnly,true);if(process.env.MOBILE_JOINED_SOURCE_REVISION)assert.equal(JSON.parse(seed).sourceRevision,process.env.MOBILE_JOINED_SOURCE_REVISION);
 const dir=await mkdtemp(join(tmpdir(),'health-joined-replay-'));t.after(()=>rm(dir,{recursive:true,force:true}));await copyFile(join(fixture,'seed.json'),join(dir,'seed.json'));await copyFile(join(fixture,'server-responses.json'),join(dir,'server-responses.json'));
 const run=async(name)=>{const probe=await buildRetainedProbe(dir,`mobile-health-joined-${name}.swift`);const result=spawnSync(probe,[dir],{encoding:'utf8'});assert.equal(result.status,0,result.stderr);return result.stdout};
 assert.match(await run('generate'),/2 synthetic immutable requests/);assert.equal(hash(await readFile(join(dir,'eligible-request.json'))),parsed.originalRequestHashes.eligible);assert.equal(hash(await readFile(join(dir,'narrowed-request.json'))),parsed.originalRequestHashes.narrowed);assert.match(await run('replay'),/accepted removed, rejected retained while narrowed/);
});
