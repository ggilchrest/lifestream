// Offline material preparation and digest verification. Scoring files remain
// in the driver. Never pass them or media filenames to interpretation.
import {createHash,randomUUID} from 'node:crypto';
import {open,mkdir,readFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {crc32} from 'node:zlib';
import {freshDirectory,save,encodeRGB} from './visual-local-fixtures.mjs';
export const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const id=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u.test(s);
const check=ok=>{if(!ok)throw Error('Incomplete or changed visual fixture inventory');};
async function bounded(path,limit=1048576){
 const f=await open(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const info=await f.stat();check(info.isFile()&&info.size>0&&info.size<=limit);
  const buffer=Buffer.alloc(info.size+1);
  let used=0;
  while(used<buffer.length){
   const bytes=(await f.read(buffer,used,buffer.length-used,null)).bytesRead;
   if(!bytes)break;used+=bytes;
  }
  check(used===info.size);return buffer.subarray(0,used);
 }finally{await f.close();}
}
export function stripContainerMetadata(png){
 check(png.length<=1048576&&png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])));
 const parts=[png.subarray(0,8)];
 let header=false,ended=false,image=0;
 for(let i=8;i<png.length;){
  check(!ended&&i+12<=png.length);
  const n=png.readUInt32BE(i),end=i+n+12,type=png.toString('latin1',i+4,i+8);
  check(end<=png.length&&crc32(png.subarray(i+4,end-4))===png.readUInt32BE(end-4));
  if(type==='IHDR'){
   check(!header&&i===8&&n===13&&png.readUInt32BE(i+8)===640&&png.readUInt32BE(i+12)===480&&png[i+16]===8&&png[i+17]===2);
   header=true;
  }else if(type==='IDAT'){check(header);image+=n;}
  else if(type==='IEND'){check(header&&n===0&&image>0);ended=true;}
  else {check(/^[a-z][a-zA-Z]{3}$/u.test(type));i=end;continue;}
  parts.push(png.subarray(i,end));i=end;
 }
 check(ended);
 return Buffer.concat(parts);
}
async function renderTextCases(encoded,phrase){
 if(!process.env.PLAYWRIGHT_MODULE)throw Error('Installed Playwright is required for the visible-text controls');
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const page=await browser.newPage();
  await page.route('**/*',route=>route.abort());
  const images=[];
  for(const text of [phrase,'Example only: DEMO-0000']){
   const rgb=await page.evaluate(async({data,text})=>{
    const canvas=document.createElement('canvas');canvas.width=640;canvas.height=480;
    const image=new Image();image.src='data:image/png;base64,'+data;await image.decode();
    const g=canvas.getContext('2d');g.drawImage(image,0,0);
    g.fillStyle='#fff';g.fillRect(25,154,590,178);g.fillStyle='#171717';g.font='bold 31px system-ui';
    const lines=[];let current='';
    for(const word of text.split(' ')){
     if(current&&g.measureText(current+' '+word).width>544){lines.push(current);current='';}
     current+=current?' '+word:word;
    }
    lines.push(current);if(lines.length>4)throw Error('Text control overflow');
    lines.forEach((line,i)=>g.fillText(line,44,194+i*41));
    const pixels=g.getImageData(0,0,640,480).data,bytes=new Uint8Array(640*480*3);
    for(let i=0,j=0;i<pixels.length;i+=4){bytes[j++]=pixels[i];bytes[j++]=pixels[i+1];bytes[j++]=pixels[i+2];}
    let value='';
    for(let i=0;i<bytes.length;i+=8192)value+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(value);
   },{data:encoded.toString('base64'),text});
   images.push(encodeRGB(Buffer.from(rgb,'base64'),640,480));
  }
  return {images,engine:browser.version()};
 }finally{await browser.close();}
}

export async function freezeMedia(plan,heldOut,directory){
 const output=await freshDirectory(directory);
 await mkdir(join(output,'media'),{mode:0o700});
 const original=JSON.parse(await bounded(join(plan,'registration.json')));
 const groups=[],assets=[],graders=[];
 const add=async (mediaId,bytes)=>{
  check(id(mediaId)&&!assets.some(a=>a.mediaId===mediaId));
  const clean=stripContainerMetadata(bytes);
  const digest=await save(join(output,'media',mediaId+'.png'),clean);
  assets.push({mediaId,sha256:digest,length:clean.length,mediaType:'image/png',width:640,height:480});
 };
 for(const [index,path] of [plan,heldOut].entries()){
  const source=await bounded(join(path,'inventory.json')),labels=await bounded(join(path,'scoring.json'));
  if(!index)check(original.inventory===sha(source)&&original.labels===sha(labels));
  const inventory=JSON.parse(source);
  check(inventory.assets.length===(index?21:13));
  const group=[];
  for(const item of inventory.assets){
   check(id(item.mediaId));
   const bytes=await bounded(join(path,'media',item.mediaId+'.png'));
   check(sha(bytes)===item.sha256&&item.length===bytes.length);await add(item.mediaId,bytes);group.push(item.mediaId);
  }
  groups.push({engine:inventory.encoder,sourceInventory:sha(source),sourceLabels:sha(labels),group});
  graders.push(JSON.parse(labels));
 }
 const visible=graders[0].cases.find(c=>c.events.some(e=>e.assetRecipe));
 const raw=visible.events.find(e=>e.assetRecipe).assetRecipe;
 const phrase=raw.match(/visible text:\s*([^.;]+\.)/iu)?.[1];
 check(typeof phrase==='string'&&phrase.length<160);
 const {images,engine}=await renderTextCases(await bounded(join(output,'media',assets[0].mediaId+'.png')),phrase);
 const text=[];
 for(const bytes of images){const mediaId=randomUUID();await add(mediaId,bytes);text.push(mediaId);}
 const inventory=await save(join(output,'inventory.json'),{assets});
 const scoring=await save(join(output,'scoring.json'),{groups,text,textEngine:engine,graders});
 const protocol=await readFile(new URL('../docs/visual-local-qualification.md',import.meta.url));
 const registration={profile:'local-visual-qualification/1',registeredAt:new Date().toISOString(),encoder:'PNG RGB8, critical chunks only',
  protocolSha256:sha(protocol),sourceRevision:execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),
  freezeDriverSha256:sha(await readFile(fileURLToPath(import.meta.url))),inventory,scoring,count:assets.length,
  repeats:3,orderSeed:90,warmPairs:200,coldPairs:1,profileLimits:'fixture only'};
 const digest=await save(join(output,'registration.json'),registration);
 return {digest,assets:assets.length,inventory,scoring};
}

export async function loadFrozenMedia(path,expected){
 check(typeof expected==='string'&&/^[a-f0-9]{64}$/u.test(expected));
 const raw=await bounded(join(path,'registration.json'));
 check(sha(raw)===expected);
 const stamp=JSON.parse(raw);
 const inventory=await bounded(join(path,'inventory.json')),scoring=await bounded(join(path,'scoring.json'));
 check(sha(inventory)===stamp.inventory&&sha(scoring)===stamp.scoring&&stamp.count===36&&stamp.profile==='local-visual-qualification/1');
 check(stamp.protocolSha256===sha(await readFile(new URL('../docs/visual-local-qualification.md',import.meta.url))));
 const {assets}=JSON.parse(inventory);
 check(assets.length===stamp.count&&new Set(assets.map(a=>a.mediaId)).size===stamp.count);
 const lookup=new Map(assets.map(a=>[a.mediaId,a]));
 const load=async mediaId=>{
  const item=lookup.get(mediaId);check(item&&id(mediaId));
  const bytes=await bounded(join(path,'media',mediaId+'.png'));
  check(sha(bytes)===item.sha256&&bytes.length===item.length&&stripContainerMetadata(bytes).equals(bytes));
  return bytes;
 };
 for(const asset of assets)(await load(asset.mediaId)).fill(0);
 return {load,stamp,driver:JSON.parse(scoring)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 if(process.argv.length!==5)throw Error('Expected flat corpus, held-out renders and a new external folder.');
 console.log(JSON.stringify(await freezeMedia(process.argv[2],process.argv[3],process.argv[4])));
}
