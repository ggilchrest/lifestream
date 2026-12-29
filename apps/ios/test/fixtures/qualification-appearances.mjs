// Exercise the real bundle, renderer and gate with original test geometry.
// The independent input inventory and all generated files stay outside Git.
import {mkdir,readFile,writeFile,copyFile} from 'node:fs/promises';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {appearances} from '../../../daily-web/test/fixtures/appearance-package.mjs';
import {PresentationPackages} from '../../../server/src/admin/presentation-packages.ts';
import {buildWeb} from '../../scripts/build-web.mjs';
import {outsideGit} from '../../scripts/bundle-appearances.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function glb(document,binary){
 const raw=JSON.stringify(document);
 const json=Buffer.from(raw.padEnd(Math.ceil(raw.length/4)*4,' '));
 const header=Buffer.alloc(20),section=Buffer.alloc(8);
 header.writeUInt32LE(0x46546c67,0);header.writeUInt32LE(2,4);
 header.writeUInt32LE(28+json.length+binary.length,8);
 header.writeUInt32LE(json.length,12);header.writeUInt32LE(0x4e4f534a,16);
 section.writeUInt32LE(binary.length,0);section.writeUInt32LE(0x004e4942,4);
 return Buffer.concat([header,json,section,binary]);
}

async function externalClip(directory){
 const folder=join(directory,'moving-sample');
 await mkdir(folder);
 const doc=JSON.parse(await readFile(join(directory,'blue-sample/model.gltf'),'utf8'));
 const buffer=await readFile(join(directory,'blue-sample/shape.bin'));
 delete doc.buffers[0].uri;
 doc.materials[0].pbrMetallicRoughness.baseColorFactor=[.6,.25,.9,1];
 const clip=glb(doc,buffer);
 delete doc.animations;
 const model=glb(doc,buffer);
 const profile=Buffer.from(JSON.stringify({id:'synthetic',hairBones:['Hair'],softBones:['Soft'],
  colliders:[{bone:'Body',a:[0,0,0],b:[0,1,0],radius:.1}],limits:[],
  derivation:{headNeckDistance:.1,shoulderWidth:.2,weightedJointsAndAncestors:3}}));
 const resources=[];
 for(const [path,data] of [['model.glb',model],['reference.glb',model],['float.glb',clip],['profile.json',profile]]){
  await writeFile(join(folder,path),data);
  resources.push({path,bytes:data.length,sha256:sha(data),mime:path.endsWith('.json')?'application/json':'model/gltf-binary'});
 }
 const sourceVariant={packageId:'synthetic',variantId:'moving-sample',catalogId:'mod:synthetic:moving-sample',modelSha256:sha(model)};
 const binding={sourceVariantId:sourceVariant.catalogId,modelSha256:sha(model),profileSha256:sha(profile)};
 const manifest={schemaVersion:'1.5.0',id:'moving-sample',label:'Motion sample',version:'1',
  renderer:'three-glb.v1',model:'model.glb',resources,framing:{distance:1.4,targetHeight:.5},
  animations:{idle:'Float'},capabilities:{lipSync:'none',facialAnimation:false},fallback:'neutral',
  sourceVariant,worldDelta:{adapter:'world-delta.v1',family:'synthetic',rotationY:0,
   basis:[1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1],boneMap:{Marker:'Marker'},referenceResource:'reference.glb',
   animations:[{sourceAnimationId:'float',clipName:'Float',resource:'float.glb',playback:'finite-once-clamp'}],
   families:[{id:'Idle',members:['float']}],cycle:['float'],transitionSeconds:.1},
  physics:{profileResource:'profile.json',...binding}};
 await writeFile(join(folder,'manifest.json'),JSON.stringify(manifest));
 const path=join(directory,'sealed-test-only.mjs');
 const bytes=await readFile(new URL('adapter-motion.js',import.meta.url));
 await writeFile(path,bytes,{mode:0o400,flag:'wx'});
 return {kind:'world-delta.v1',module:{path,bytes:bytes.length,sha256:sha(bytes)},bindings:[binding]};
}

export async function qualificationAppearances(t,root,audio){
 await outsideGit(root);
 const {directory}=await appearances(t);
 const ids=['blue-sample','moving-sample','amber-sample'];
 const trustedRuntime=await externalClip(directory);
 await writeFile(join(directory,'index.json'),JSON.stringify(ids));
 const inventory=new PresentationPackages({directory,ownerPrincipalId:'test',trustedRuntime}).list('test');
 const packages=ids.map(id=>{
  const item=inventory.find(x=>x.id===id);
  if(!item)throw Error('The synthetic producer refused '+id);
  return {...item,mobileView:'authored'};
 });
 const expected={schemaVersion:'1.0.0',defaultId:ids[0],neutral:{id:'neutral',label:'Constellation',digest:'neutral-v1'},packages};
 await writeFile(join(root,'required.json'),JSON.stringify(expected,null,2)+'\n',{flag:'wx'});
 const output=join(root,'package');
 await mkdir(output);
 await buildWeb(output,{directory,ids,trustedRuntime,preserveFramingIds:ids});
 await copyFile(audio,join(output,'audio-probe.wav'));
 return {expected,output};
}
