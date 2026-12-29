import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {readFile,realpath} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';
import {loadConfig,loadProfile} from '../apps/server/src/config/loader.ts';

// Validate operator configuration before any candidate/authentication writes.
export async function candidateConfiguration({profile,configurationPath}={}){
  if(configurationPath===undefined){const selected=profile??'ai5090';assert.ok(['test','ai5090'].includes(selected),'Use the existing selected development profile or explicitly labeled fixtures');return loadProfile(selected);}
  assert.equal(profile,undefined,'Choose --config or --profile');
  const path=await realpath(resolve(configurationPath));
  for(let p=dirname(path);;p=dirname(p)){assert.equal(existsSync(resolve(p,'.git')),false,'Operator configuration must be outside Git roots');if(dirname(p)===p)break;}
  const bytes=await readFile(path);assert.ok(bytes.length>0&&bytes.length<=65536,'Operator configuration must be bounded JSON');
  return loadConfig({defaults:{},profile:JSON.parse(bytes.toString('utf8')),environment:{},cli:{}});
}

export async function candidateInstallerToken(stateDirectory){
  // An enrolled migration preserves its safety state and closes fresh setup.
  if(existsSync(resolve(stateDirectory,'safety','owner-enrolled')))return undefined;
  return (await readFile(resolve(stateDirectory,'installer-token.txt'),'utf8')).trim();
}

/** The candidate accepts one exact private connection. A storage-only
 * restart preserves previous attempts without enabling any provider. */
export async function candidateObjects(input,profile){
 if(input===undefined)return {};
 const plan={objectAssistanceSchemaPlan:'object-assistance/1'};
 if(input==='storage-only')return plan;
 try{
  const file=await realpath(resolve(input));
  for(let dir=dirname(file);;dir=dirname(dir)){
   assert.ok(!existsSync(join(dir,'.git')));
   if(dirname(dir)===dir)break;
  }
  const bytes=await readFile(file);
  assert.ok(bytes.length>=2&&bytes.length<=16384);
  const choice=JSON.parse(bytes.toString('utf8'));
  const {PwceObjectClient}=await import('../packages/providers-pwce/src/objects.ts');
  const fields=['baseUrl','token','dispatcherToken','siteRefs','worldRef','recipientRef','profileRef','enabled','replay','requestTimeoutMs'];
  assert.ok(choice&&Object.keys(choice).every(k=>fields.includes(k)));
  const url=new URL(choice.baseUrl);
  assert.ok(['127.0.0.1','[::1]'].includes(url.hostname)&&url.port&&url.origin===choice.baseUrl);
  assert.ok(typeof choice.token==='string'&&/^[\x21-\x7e]{16,512}$/.test(choice.token));
  assert.equal(typeof choice.replay,'boolean');
  if(profile==='test')assert.equal(choice.replay,true);
  assert.ok(Array.isArray(choice.enabled)&&Array.isArray(choice.siteRefs));
  if(choice.enabled.some(name=>!['item.lookup','context.watch'].includes(name)))assert.ok(choice.dispatcherToken);
  if(choice.enabled.includes('world.searchForObject'))
   assert.ok(['item.lookup','camera.captureFrame','vision.identifySubject'].every(name=>choice.enabled.includes(name)));
  new PwceObjectClient(choice);
  return {...plan,objectAssistance:choice};
 }catch{throw Error('Invalid private object assistance configuration. Check the loopback origin, selected capabilities, profile and separate dispatcher.');}
}
