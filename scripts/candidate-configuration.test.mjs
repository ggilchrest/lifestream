import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtemp,writeFile,mkdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {candidateConfiguration,candidateInstallerToken} from './candidate-configuration.mjs';

test('external profile is validated without creating state and retains exact operator provider identities',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'lf-profile-'));t.after(()=>rm(dir,{recursive:true,force:true}));const path=join(dir,'configuration.json');const config=await candidateConfiguration({profile:'ai5090'});config.providers.inference='llama-cpp-local';config.inferenceProfile={runtime:'llama.cpp',runtimeVersion:'fixture-revision',model:'fixture',modelRevision:'fixture',servedModelName:'exact-linux-model',quantization:'Q4_K_M',contextLength:8192,endpoint:'http://127.0.0.1:30000',modelArtifactDigest:'sha256:fixture',developmentOnly:true};config.ttsProfile.endpoint='http://127.0.0.1:8787';await writeFile(path,JSON.stringify(config));const result=await candidateConfiguration({configurationPath:path});assert.equal(result.profile,'ai5090');assert.equal(result.inferenceProfile.servedModelName,'exact-linux-model');assert.equal(result.inferenceProfile.contextLength,8192);assert.equal(result.providers.inference,'llama-cpp-local');assert.equal(result.providerRequirements.stt,'required');assert.equal(result.ttsProfile.endpoint,'http://127.0.0.1:8787');await assert.rejects(candidateConfiguration({profile:'test',configurationPath:path}));await writeFile(path,'{"unknown":true}');await assert.rejects(candidateConfiguration({configurationPath:path}));await mkdir(join(dir,'.git'));await assert.rejects(candidateConfiguration({configurationPath:path}),/outside Git roots/);
});
test('enrolled state does not read or require an installer token, while fresh setup still requires its existing token file',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'lf-enrolled-'));t.after(()=>rm(dir,{recursive:true,force:true}));await assert.rejects(candidateInstallerToken(dir));await mkdir(join(dir,'safety'));await writeFile(join(dir,'safety','owner-enrolled'),'fixture-presence-only');assert.equal(await candidateInstallerToken(dir),undefined);
});

test('the private item profile is explicit and cannot select external capture or reuse an agent credential for dispatch',async t=>{
 const {candidateObjects}=await import('./candidate-configuration.mjs');
 const dir=await mkdtemp(join(tmpdir(),'candidate-objects-'));t.after(()=>rm(dir,{recursive:true,force:true}));
 const file=join(dir,'objects.json');
 const base={baseUrl:'http://127.0.0.1:12345',token:'a'.repeat(32),profileRef:'fixture',worldRef:'world.fixture',
  recipientRef:'local.fixture',siteRefs:['home.test'],enabled:['item.lookup'],replay:true};
 assert.deepEqual(await candidateObjects(undefined,'test'),{});
 assert.deepEqual(await candidateObjects('storage-only','test'),{objectAssistanceSchemaPlan:'object-assistance/1'});
 await writeFile(file,JSON.stringify(base));
 assert.equal((await candidateObjects(file,'test')).objectAssistanceSchemaPlan,'object-assistance/1');
 for(const patch of [{baseUrl:'https://example.invalid'},{replay:false},{enabled:['world.searchForObject']},
   {dispatcherToken:base.token},{enabled:['other']},{profileRef:null},{live:true}]){
  await writeFile(file,JSON.stringify({...base,...patch}));
  await assert.rejects(candidateObjects(file,'test'));
 }
 await mkdir(join(dir,'.git'));
 await writeFile(file,JSON.stringify(base));await assert.rejects(candidateObjects(file,'test'));
});
