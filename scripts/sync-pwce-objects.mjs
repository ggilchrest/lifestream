// Only digest-verified public artifacts cross the producer boundary.
import {createHash} from 'node:crypto';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';

const root=resolve(import.meta.dirname,'..');
const option=name=>process.argv.find(value=>value.startsWith('--'+name+'='))?.slice(name.length+3);
const producer=resolve(option('producer')??join(root,'../PWCE'));
const path='contracts/object-assistance/';
const source=async name=>readFile(join(producer,path+name));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const aggregate=createHash('sha256');
const manifest=JSON.parse(await source('bundle-manifest.json'));
const {artifacts,digestAlgorithm,bundleDigest,...advertised}=manifest;
const parts=[];
const names=['profile.json','operations.json','schemas.json','fixtures.json'];
assert.equal(artifacts.length,names.length);
for(const [i,name]of names.entries()){
 const bytes=await source(name);
 assert.deepEqual(artifacts[i],{path:path+name,sha256:hash(bytes)});
 aggregate.update(path+name).update('\0').update(bytes);
 parts.push(JSON.parse(bytes));
}
const [profile,catalog,schemas,fixtures]=parts;
assert.equal(digestAlgorithm,'sha256-ordered-path-bytes-v1');
assert.equal(aggregate.digest('hex'),bundleDigest);
assert.deepEqual(advertised,profile);
assert.equal(profile.bundleId,'pwce-object-assistance.bundle.v1');
assert.equal(profile.bundleVersion,'1.0.1');
assert.equal(profile.profileVersion,'1.0.1');
assert.equal(profile.requires.bundleDigest,'32c555ba675b61b4c1ec82245e314a8f6ca537484defbeb48b9fe1b6bdf4e2e2');
assert.deepEqual(Object.keys(catalog.operations).sort(),Object.keys(fixtures.cases).sort());
assert.deepEqual(Object.keys(catalog.capabilities).sort(),Object.keys(fixtures.parameters).sort());
function type(schema){
 if('const'in schema)return JSON.stringify(schema.const);
 if(schema.enum)return schema.enum.map(v=>JSON.stringify(v)).join('|');
 if(schema.oneOf||schema.anyOf)return (schema.oneOf??schema.anyOf).map(type).join('|');
 if(schema.type==='array')return 'Array<'+type(schema.items)+'>';
 if(schema.type==='object'){
  assert.equal(schema.additionalProperties,false);
  return '{'+Object.entries(schema.properties).map(([name,value])=>JSON.stringify(name)+
   (schema.required.includes(name)?':':'?:')+type(value)).join(';')+'}';
 }
 if(schema.type==='integer')return 'number';
 if(['string','boolean','number','null'].includes(schema.type))return schema.type;
 throw Error('Unsupported schema in selected object profile');
}

const content=[
 '// Generated from the public PWCE object assistance manifest and schema pairs.',
 "const freeze=<T>(v:T):T=>{if(v&&typeof v==='object'){for(const item of Object.values(v))freeze(item);Object.freeze(v);}return v;};",
 'export const PWCE_OBJECT_BUNDLE=freeze('+JSON.stringify(manifest,null,2)+' as const);',
 'export const PWCE_OBJECT_CATALOG=freeze('+JSON.stringify(catalog,null,2)+' as const);',
 'export const PWCE_OBJECT_SCHEMAS:Readonly<Record<string,unknown>>=freeze({',
 ...Object.entries(schemas).map(([name,schema])=>' '+JSON.stringify(name)+':'+JSON.stringify(schema)+','),
 '});'
];
for(const side of ['input','result']){
 content.push('export type PwceObject'+(side==='input'?'Inputs':'Results')+'={');
 for(const [op,entry]of Object.entries(catalog.operations)){
  const spec=schemas[entry[side]];
  assert.ok(Buffer.byteLength(JSON.stringify(spec))<=16384);
  content.push(' '+JSON.stringify(op)+':'+type(spec)+';');
 }
 content.push('};');
}
const dir=join(root,'packages/providers-pwce');
const lockFile=join(dir,'object-compatibility-lock.json');
const file=join(dir,'src/object-bundle.ts'),generated=content.join('\n')+'\n';
const old=JSON.parse(await readFile(lockFile,'utf8').catch(()=>'{}'));
const producerRevision=option('revision')??old.producerRevision;
assert.match(producerRevision,/^[0-9a-f]{40}$/);
if(!option('revision'))assert.equal(old.bundleDigest,bundleDigest);
const pin=JSON.stringify({producer:'PWCE',producerRevision,schemaVersion:'1.0.0',bundleId:profile.bundleId,
 bundleVersion:profile.bundleVersion,bundleDigest,requires:profile.requires,generatedBoundary:'src/object-bundle.ts',
 generatedBoundarySha256:hash(generated)},null,2)+'\n';
if(process.argv.includes('--write')){
 await writeFile(file,generated);await writeFile(lockFile,pin);
}else{
 assert.ok(await readFile(file,'utf8')===generated,'Consumer mapping is stale');
 assert.ok(await readFile(lockFile,'utf8')===pin,'Object pin differs');
}
console.log(JSON.stringify({bundleDigest,operations:Object.keys(catalog.operations).length,byteIdentical:true}));
