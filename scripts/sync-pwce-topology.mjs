// Only digest-verified public artifacts cross the producer boundary.
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';

const root=resolve(import.meta.dirname,'..');
const option=name=>process.argv.find(value=>value.startsWith('--'+name+'='))?.slice(name.length+3);
const producer=resolve(option('producer')??join(root,'../PWCE'));
const path='contracts/device-topology/';
const source=async name=>readFile(join(producer,path+name));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const aggregate=createHash('sha256');
const manifest=JSON.parse(await source('bundle-manifest.json'));
const {artifacts,digestAlgorithm,bundleDigest,...advertised}=manifest;
const parts=[];
const names=['profile.json','value.schema.json','fixtures.json'];
assert.equal(artifacts.length,names.length);
for(const [i,name]of names.entries()){
 const bytes=await source(name);
 assert.deepEqual(artifacts[i],{path:path+name,sha256:hash(bytes)});
 aggregate.update(path+name).update('\0').update(bytes);
 parts.push(JSON.parse(bytes));
}
const [profile,schema,fixtures]=parts;
assert.equal(digestAlgorithm,'sha256-ordered-path-bytes-v1');
assert.equal(aggregate.digest('hex'),bundleDigest);
assert.deepEqual(advertised,profile);
assert.equal(profile.bundleId,'pwce-device-topology.bundle.v1');
assert.equal(profile.bundleVersion,'1.0.0');
assert.equal(profile.profileVersion,'1.0.0');
const required={bundleId:'pwce-agent-gateway.bundle.v1',bundleVersion:'1.0.0',bundleDigest:'32c555ba675b61b4c1ec82245e314a8f6ca537484defbeb48b9fe1b6bdf4e2e2'};
for(const name of ['bundleId','bundleVersion','bundleDigest'])assert.equal(profile.requires[name],required[name]);
assert.equal(profile.property,'device.topology');
assert.equal(profile.purpose,'physicalInventory');
assert.ok(schema.additionalProperties===false&&fixtures.nodes.length);
const content=[
 '// Generated from the optional public device inventory contract.',
 "const freeze=<T>(v:T):T=>{if(v&&typeof v==='object'){for(const item of Object.values(v))freeze(item);Object.freeze(v);}return v;};",
 'export const topologyBundle=freeze('+JSON.stringify(manifest,null,2)+' as const);',
 'export const topologySchema=freeze('+JSON.stringify(schema,null,2)+' as const);',
 'export const topologyFixtures=freeze('+JSON.stringify(fixtures,null,2)+' as const);'
];
const dir=join(root,'packages/providers-pwce');
const lockFile=join(dir,'topology-compatibility-lock.json');
const file=join(dir,'src/topology-bundle.ts'),generated=content.join('\n')+'\n';
const old=JSON.parse(await readFile(lockFile,'utf8').catch(()=>'{}'));
const producerRevision=option('revision')??old.producerRevision;
assert.match(producerRevision,/^[0-9a-f]{40}$/);
if(!option('revision'))assert.equal(old.bundleDigest,bundleDigest);
const pin=JSON.stringify({producer:'PWCE',producerRevision,schemaVersion:'1.0.0',bundleId:profile.bundleId,
 bundleVersion:profile.bundleVersion,bundleDigest,requires:profile.requires,generatedBoundary:'src/topology-bundle.ts',
 generatedBoundarySha256:hash(generated)},null,2)+'\n';
if(process.argv.includes('--write')){
 await writeFile(file,generated);await writeFile(lockFile,pin);
}else{
 assert.ok(await readFile(file,'utf8')===generated,'Consumer mapping is stale');
 assert.ok(await readFile(lockFile,'utf8')===pin,'Topology pin differs');
}
console.log(JSON.stringify({bundleDigest,operations:profile.operations.length,byteIdentical:true}));
