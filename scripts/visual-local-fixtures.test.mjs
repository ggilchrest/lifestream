import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm,writeFile,readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {crc32} from 'node:zlib';
import {randomUUID} from 'node:crypto';
import {rasterize,encodeRGB,freshDirectory} from './visual-local-fixtures.mjs';
import {loadFrozenMedia,stripContainerMetadata,sha} from './visual-media-freeze.mjs';
import {readFlatImage,geometricProvider} from './visual-fixture-adapter.mjs';

function plain(){
 return encodeRGB(rasterize({width:640,height:480,background:'#101020',basePrimitives:[
  {shape:'rectangle',bounds:[0,415,640,65],fill:'#332211'},
  {shape:'polygon',points:[[238,200],[442,200],[432,417],[248,417]],fill:'#1177aa'}
 ],overlays:{}},{base:true,overlays:[]}),640,480);
}
test('only image bytes reach the geometric fixture and changes in a label have no influence',async()=>{
 const bytes=plain(),adapter=geometricProvider();
 const frame={frameId:randomUUID(),sha256:sha(bytes),sequence:1,mediaType:'image/png',capturedMonotonicMs:1,bytes};
 const results=[];
 for(const name of ['declared expected outcome','contrary label']){
  const request={requestId:randomUUID(),frames:[frame]};
  Object.defineProperty(request,'oracleOnly',{get(){assert.fail('read external oracle '+name);}});
  const output=await adapter.interpret(request,new AbortController().signal);
  const {observationId,...evidence}=output.observations[0];
  results.push(evidence);
 }
 assert.deepEqual(results[0],results[1]);
 const corrupt=Buffer.from(bytes);corrupt[48]^=1;
 assert.throws(()=>stripContainerMetadata(corrupt));
 assert.throws(()=>readFlatImage(corrupt));
 await assert.rejects(()=>adapter.interpret({requestId:randomUUID(),frames:[{...frame,bytes:corrupt}]},new AbortController().signal));
 assert.throws(()=>readFlatImage(Buffer.alloc(1048577)));
});
test('ancillary PNG labels are removed without re-encoding the pixel stream',()=>{
 const bytes=plain(),text=Buffer.from('description\0example-private-label'),block=Buffer.alloc(text.length+12);
 block.writeUInt32BE(text.length);block.write('tEXt',4);text.copy(block,8);
 block.writeUInt32BE(crc32(block.subarray(4,-4)),block.length-4);
 const wrapped=Buffer.concat([bytes.subarray(0,33),block,bytes.subarray(33)]);
 assert.throws(()=>readFlatImage(wrapped));
 assert.deepEqual(stripContainerMetadata(wrapped),bytes);
});
test('fixture scoring, registration and source bytes cannot change silently',{skip:!process.env.VISION_DATA},async t=>{
 const source=process.env.VISION_DATA,key=process.env.VISION_REGISTRATION_SHA256;
 const valid=await loadFrozenMedia(source,key);
 const dir=await mkdtemp(join(tmpdir(),'vision-qualification-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 await assert.rejects(freshDirectory(dir));
 await assert.rejects(freshDirectory(join(process.cwd(),'unused-test-output')));
 await assert.rejects(loadFrozenMedia(source,'0'.repeat(64)));
 for(const file of ['registration.json','inventory.json','scoring.json'])await writeFile(join(dir,file),await readFile(join(source,file)));
 const id=valid.driver.groups[0].group[0],bytes=await valid.load(id);bytes[40]^=1;
 await mkdir(join(dir,'media'));await writeFile(join(dir,'media',id+'.png'),bytes);
 await assert.rejects(loadFrozenMedia(dir,key),/changed visual fixture/);
 await writeFile(join(dir,'scoring.json'),'{}');
 await assert.rejects(loadFrozenMedia(dir,key),/changed visual fixture/);
});
