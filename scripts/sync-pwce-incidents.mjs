// The producer owns every schema. This copies only digest-verified public artifacts.
import {readFile,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
const root=resolve(import.meta.dirname,'..'),producer=resolve(process.argv.find(a=>a.startsWith('--producer='))?.slice(11)??join(root,'../PWCE'));
const bundle=JSON.parse(await readFile(join(producer,'contracts/incident-evidence/bundle-manifest.json'),'utf8')),hash=createHash('sha256'),sources=[];
for(const [index,name]of ['profile.json','request.schema.json','response.schema.json'].entries()){const path='contracts/incident-evidence/'+name,item=bundle.artifacts[index],bytes=await readFile(join(producer,path));if(item.path!==path||item.sha256!==createHash('sha256').update(bytes).digest('hex'))throw Error('Producer incident artifact digest mismatch');hash.update(path).update('\0').update(bytes);sources.push(JSON.parse(bytes));}
if(hash.digest('hex')!==bundle.bundleDigest||bundle.bundleVersion!=='1.0.0')throw Error('Producer incident bundle mismatch');
const output='// Generated exclusively from digest-verified PWCE public incident contracts.\nconst freeze=<T>(v:T):T=>{if(v&&typeof v===\'object\'){for(const child of Object.values(v))freeze(child);Object.freeze(v);}return v;};\n'+[['EXPECTED_PWCE_INCIDENT_BUNDLE',bundle],['PWCE_INCIDENT_REQUEST_SCHEMA',sources[1]],['PWCE_INCIDENT_RESPONSE_SCHEMA',sources[2]]].map(([name,value])=>'export const '+name+'=freeze('+JSON.stringify(value,null,2)+');\n').join('');
const file=join(root,'packages/providers-pwce/src/incident-bundle.ts');if(process.argv.includes('--write'))await writeFile(file,output);else if(await readFile(file,'utf8')!==output)throw Error('Consumer incident contract is stale');if(!process.argv.includes('--write')){const lock=JSON.parse(await readFile(join(root,'packages/providers-pwce/incident-compatibility-lock.json'),'utf8'));if(lock.bundleDigest!==bundle.bundleDigest||lock.generatedBoundarySha256!==createHash('sha256').update(output).digest('hex'))throw Error('Incident compatibility lock differs');}
console.log(JSON.stringify({bundleId:bundle.bundleId,bundleDigest:bundle.bundleDigest,byteIdentical:true}));

// A separately negotiated current-view check keeps the original v1 API
// byte-for-byte compatible. It grants no media or capture operation.
const directory='contracts/incident-review';
const review=JSON.parse(await readFile(join(producer,directory,'bundle-manifest.json'),'utf8'));
const digest=value=>createHash('sha256').update(value).digest('hex');
const reviewHash=createHash('sha256'), parts=[];
const names=['profile.json','request.schema.json','response.schema.json','fixtures.json'];
if(review.artifacts.length!==names.length)throw Error('Unexpected incident review artifact count');
for(const [index,name]of names.entries()){
 const path=directory+'/'+name,bytes=await readFile(join(producer,path)),item=review.artifacts[index];
 if(item.path!==path||item.sha256!==digest(bytes))throw Error('Producer review artifact digest mismatch');
 reviewHash.update(path).update('\0').update(bytes);
 parts.push(JSON.parse(bytes));
}
const {artifacts:_,digestAlgorithm,bundleDigest,...profile}=review;
if(JSON.stringify(profile)!==JSON.stringify(parts[0])||profile.bundleId!=='pwce-incident-review.bundle.v1'||
 profile.bundleVersion!=='1.0.0'||profile.requires.bundleDigest!==bundle.bundleDigest||
 digestAlgorithm!=='sha256-ordered-path-bytes-v1'||reviewHash.digest('hex')!==bundleDigest)
 throw Error('Incompatible incident review companion');
const generated=output.slice(0,output.indexOf('export const '))+
 [['EXPECTED_PWCE_REVIEW_BUNDLE',review],['PWCE_REVIEW_REQUEST_SCHEMA',parts[1]],['PWCE_REVIEW_RESPONSE_SCHEMA',parts[2]]]
  .map(([name,value])=>'export const '+name+'=freeze('+JSON.stringify(value,null,2)+');\n').join('');
const boundary=join(root,'packages/providers-pwce/src/incident-review-bundle.ts');
const pinFile=join(root,'packages/providers-pwce/incident-review-compatibility-lock.json');
const previous=JSON.parse(await readFile(pinFile,'utf8').catch(()=>'{}'));
const revision=process.argv.find(arg=>arg.startsWith('--review-revision='))?.slice(18);
const producerRevision=revision??previous.producerRevision;
if(!/^[0-9a-f]{40}$/.test(producerRevision)||(!revision&&previous.bundleDigest!==bundleDigest))
 throw Error('Supply --review-revision with the exact reviewed producer commit when changing the contract');
const pin={schemaVersion:'1.0.0',producer:'PWCE',producerRevision,
 bundleId:review.bundleId,bundleVersion:review.bundleVersion,bundleDigest,
 requires:profile.requires,generatedBoundary:'src/incident-review-bundle.ts',generatedBoundarySha256:digest(generated)};
const pinned=JSON.stringify(pin,null,2)+'\n';
if(process.argv.includes('--write')){
 await writeFile(boundary,generated);
 await writeFile(pinFile,pinned);
}else if(await readFile(boundary,'utf8')!==generated||await readFile(pinFile,'utf8')!==pinned)
 throw Error('Incident review boundary or compatibility lock differs');
console.log(JSON.stringify({bundleId:pin.bundleId,bundleDigest,byteIdentical:true}));
