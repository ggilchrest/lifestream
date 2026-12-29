import {mkdtemp,mkdir,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

// Original synthetic, untextured meshes with no script or remote assets.
// Use the normal authenticated resource route and Three.js loader.
export async function appearances(t) {
 const directory=await mkdtemp(join(tmpdir(),'appearance-integration-'));
 t.after(()=>rm(directory,{recursive:true,force:true}));
 const ids=['blue-sample','amber-sample'];
 for(const id of ids){
  const path=join(directory,id);await mkdir(path);
  const color=id==='blue-sample'?[.1,.45,.9,1]:[.95,.54,.1,1];
  const data=Buffer.from(new Float32Array([
   -.52,0,0, .52,0,0, 0,1.2,0, 0,1,
   0,0,0, 0,.05,0
  ]).buffer);
  const mesh=Buffer.from(JSON.stringify({
   asset:{version:'2.0'},scene:0,scenes:[{nodes:[0]}],nodes:[{name:'Marker',mesh:0}],
   meshes:[{primitives:[{attributes:{POSITION:0},material:0}]}],
   materials:[{doubleSided:true,pbrMetallicRoughness:{baseColorFactor:color,metallicFactor:0}}],
   buffers:[{byteLength:data.length,uri:'shape.bin'}],
   bufferViews:[{buffer:0,byteLength:36},{buffer:0,byteOffset:36,byteLength:8},{buffer:0,byteOffset:44,byteLength:24}],
   accessors:[{bufferView:0,componentType:5126,count:3,type:'VEC3',min:[-.52,0,0],max:[.52,1.2,0]},
    {bufferView:1,componentType:5126,count:2,type:'SCALAR',min:[0],max:[1]},
    {bufferView:2,componentType:5126,count:2,type:'VEC3'}],
   animations:[{name:'Float',samplers:[{input:1,output:2}],channels:[{sampler:0,target:{node:0,path:'translation'}}]}]
  }));
  const resources=[];
  for(const [name,content,mime] of [['shape.bin',data,'application/octet-stream'],['model.gltf',mesh,'model/gltf+json']]){
   await writeFile(join(path,name),content);
   resources.push({path:name,mime,bytes:content.length,sha256:createHash('sha256').update(content).digest('hex')});
  }
  await writeFile(join(path,'manifest.json'),JSON.stringify({
   schemaVersion:'1.2.0',id,label:id==='blue-sample'?'Blue sample':'Amber sample',version:'1',
   resources,renderer:'three-glb.v1',model:'model.gltf',framing:{targetHeight:.5,distance:1.4},
   animations:{idle:'Float'},transitionSeconds:.1,face:{gaze:{nodes:[{node:'Marker',yawAxis:[0,1,0],pitchAxis:[1,0,0]}],
    yawLimit:.25,pitchLimit:.12}},capabilities:{lipSync:'none',facialAnimation:true},fallback:'neutral'
  }));
 }
 await writeFile(join(directory,'index.json'),JSON.stringify(ids));
 return {directory};
}
