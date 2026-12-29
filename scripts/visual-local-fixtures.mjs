// Driver only. A perception adapter never receives this module, the stimulus
// manifest, recipe, expected answers or case identifiers.
import {createHash,randomUUID} from 'node:crypto';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {crc32,deflateSync} from 'node:zlib';
import {execFileSync} from 'node:child_process';

const sha=value=>createHash('sha256').update(value).digest('hex');
const check=value=>{if(!value)throw Error('Invalid bounded visual stimulus');};
const pngSignature=Buffer.from([137,80,78,71,13,10,26,10]);
function chunk(type,bytes){
 const data=Buffer.alloc(bytes.length+12);
 data.writeUInt32BE(bytes.length);data.write(type,4,'ascii');bytes.copy(data,8);
 data.writeUInt32BE(crc32(data.subarray(4,8+bytes.length)),8+bytes.length);
 return data;
}
export function encodeRGB(rgb,width,height){
 check(Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>0&&height>0&&Math.max(width,height)<=1280&&rgb.length===width*height*3);
 const header=Buffer.alloc(13);
 header.writeUInt32BE(width);header.writeUInt32BE(height,4);header[8]=8;header[9]=2;
 const packed=Buffer.alloc(height*(width*3+1));
 for(let row=0;row<height;row++)packed.set(rgb.subarray(row*width*3,(row+1)*width*3),row*(width*3+1)+1);
 try{
  const bytes=Buffer.concat([pngSignature,chunk('IHDR',header),chunk('IDAT',deflateSync(packed,{level:9})),chunk('IEND',Buffer.alloc(0))]);
  check(bytes.length<=1048576);
  return bytes;
 }finally{packed.fill(0);}
}
const color=value=>{check(/^#[a-f0-9]{6}$/iu.test(value));return Buffer.from(value.slice(1),'hex');};
const number=value=>Number.isSafeInteger(value)&&Math.abs(value)<=4096;
function inside(x,y,points){
 let hit=false;
 for(let i=0,j=points.length-1;i<points.length;j=i++){
  const [a,b]=points[i],[c,d]=points[j];
  if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)hit=!hit;
 }
 return hit;
}
export function rasterize(recipe,variant){
 const {width,height}=recipe;
 check(Number.isSafeInteger(width)&&Number.isSafeInteger(height)&&width>0&&height>0&&Math.max(width,height)<=1280);
 const background=recipe.background??recipe.rendering.match(/background is (#[a-f0-9]{6})/iu)?.[1];
 const rgb=Buffer.alloc(width*height*3,color(background));
 const draw=(primitive,dx=0,dy=0)=>{
  check(number(dx)&&number(dy));
  const {shape,bounds,points,fill}=primitive;
  const [r,g,b]=color(variant.replaceFill?.[fill]??fill);
  let left,top,right,bottom;
  if(shape==='polygon'){
   check(Array.isArray(points)&&points.length>=3&&points.length<=32&&points.every(p=>Array.isArray(p)&&p.length===2&&p.every(number)));
   left=Math.min(...points.map(p=>p[0]));right=Math.max(...points.map(p=>p[0]));
   top=Math.min(...points.map(p=>p[1]));bottom=Math.max(...points.map(p=>p[1]));
  }else{
   check(['ellipse','rectangle'].includes(shape)&&Array.isArray(bounds)&&bounds.length===4&&bounds.every(number)&&bounds[2]>0&&bounds[3]>0);
   [left,top]=bounds;right=left+bounds[2];bottom=top+bounds[3];
  }
  for(let y=Math.max(0,top+dy);y<Math.min(height,bottom+dy);y++){
   for(let x=Math.max(0,left+dx);x<Math.min(width,right+dx);x++){
    const px=x+.5-dx,py=y+.5-dy;
    if(shape==='ellipse'&&((px-left)*2/(right-left)-1)**2+((py-top)*2/(bottom-top)-1)**2>1)continue;
    if(shape==='polygon'&&!inside(px,py,points))continue;
    const k=(y*width+x)*3;rgb[k]=r;rgb[k+1]=g;rgb[k+2]=b;
   }
  }
 };
 const layer=(items,dx,dy)=>{check(Array.isArray(items)&&items.length<=64);for(const item of items)draw(item,dx,dy);};
 const overlays=list=>{check(Array.isArray(list)&&list.length<=16);for(const key of list)layer(recipe.overlays[key]);};
 if(variant.base)layer(recipe.basePrimitives);
 overlays(variant.overlays);
 if(variant.animalTranslation)layer(recipe.overlays.smallAnimalTemplate,...variant.animalTranslation);
 overlays(variant.finalOverlays??[]);
 if(variant.multiplyRgb!==undefined){
  check(Number.isFinite(variant.multiplyRgb)&&variant.multiplyRgb>=0&&variant.multiplyRgb<=1);
  for(let i=0;i<rgb.length;i++)rgb[i]=Math.round(rgb[i]*variant.multiplyRgb);
 }
 return rgb;
}
export async function freshDirectory(directory){
 if(!directory)throw Error('A new operator-local path outside Git is required');
 const path=resolve(directory);
 if(path===fileURLToPath(new URL('..',import.meta.url)))throw Error('Invalid output directory');
 const parent=resolve(path,'..');
 try{execFileSync('git',['-C',parent,'rev-parse','--show-toplevel'],{stdio:'ignore'});}
 catch(error){if(error.status!==128)throw error;await mkdir(path,{mode:0o700});return path;}
 throw Error('Use a new output directory outside Git');
}
export async function save(path,value){
 const bytes=Buffer.isBuffer(value)?value:Buffer.from(JSON.stringify(value,null,2)+'\n');
 await writeFile(path,bytes,{flag:'wx',mode:0o600});
 return sha(bytes);
}
export async function materialize(source,directory){
 const raw=await readFile(source);
 check(raw.length<1024*1024);
 const spec=JSON.parse(raw);
 check(spec.executionMode==='simulation'&&spec.liveCameraAllowed===false&&spec.liveDeliveryAllowed===false&&spec.liveProviderCallsAllowed===false);
 const root=await freshDirectory(directory);
 const {recipe,cases}=spec;
 check(recipe.width===640&&recipe.height===480&&recipe.mediaType==='image/png');
 const assets=[],key={};
 const paths=Object.entries(recipe.frameVariants);
 check(paths.length>0&&paths.length<=64);
 const dir=join(root,'media');await mkdir(dir,{mode:0o700});
 for(const [variant,layers] of paths){
  const pixels=rasterize(recipe,layers);
  const bytes=encodeRGB(pixels,recipe.width,recipe.height);pixels.fill(0);
  const mediaId=randomUUID();
  const digest=await save(join(dir,mediaId+'.png'),bytes);
  key[variant]=mediaId;assets.push({mediaId,sha256:digest,length:bytes.length,mediaType:recipe.mediaType,width:recipe.width,height:recipe.height});
  bytes.fill(0);
 }
 const encoder={node:process.versions.node,zlib:process.versions.zlib,profile:'RGB8 filter 0 level 9 IHDR IDAT IEND'};
 const inventory=await save(join(root,'inventory.json'),{encoder,assets});
 const labels=await save(join(root,'scoring.json'),{inputDigest:sha(raw),key,cases});
 const registration={profile:'local-conversation-vision/1',registeredAt:new Date().toISOString(),inventory,labels,
  sourceRevision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),driverDigest:sha(await readFile(fileURLToPath(import.meta.url))),
  repeats:3,orderSeed:90,warmPairs:200,coldPairs:1,providerQualification:false,releaseQualification:false};
 await save(join(root,'registration.json'),registration);
 return {assets:assets.length,inventory,labels};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.length!==4)throw Error('Expected a local synthetic recipe and a new operator-local folder');
 console.log(JSON.stringify(await materialize(process.argv[2],process.argv[3])));
}
