// Optional offline test recordings only. Never select a runtime speech
// provider or write test speech to an audio device or source repository.
import {readFile,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {freshDirectory,save} from './visual-local-fixtures.mjs';
import {sha} from './visual-media-freeze.mjs';

export const lines=Object.freeze({
 input:'I have been thinking about how to arrange the bookshelf.',
 followup:'What do you think?',
 neutral:'Sort the books by subject.',
 detail:'Group by topic, and I see a cat.',
 prompt:'Which item belongs on the shelf?',
 answer:'Books.'
});
export async function renderSamples(directory){
 const output=await freshDirectory(directory);
 const tracks=[];
 for(const [key,text] of Object.entries(lines)){
  const input=['input','followup','prompt'].includes(key),rate=input?16000:48000;
  const source=join(output,key+'.aiff');
  try{
   execFileSync('/usr/bin/say',['-o',source,'-v','Samantha','-r',key==='input'?'232':'212',text],{stdio:'pipe'});
   const raw=execFileSync('ffmpeg',['-nostdin','-v','error','-i',source,'-ar',String(rate),'-ac','1','-f','s16le','pipe:1'],{maxBuffer:1048576});
   if(!raw.length||raw.length%2||raw.length>rate*12)throw Error('Invalid local recording');
   const samples=raw.length/2;
   let last=samples,first=0;
   while(first<last&&Math.abs(raw.readInt16LE(first*2))<48)first++;
   while(last>first&&Math.abs(raw.readInt16LE(last*2-2))<48)last--;
   if(last-first<rate*.12)throw Error('Missing local speech waveform');
   const data=raw.subarray(0,Math.min(raw.length,(last+Math.ceil(.04*rate))*2));
   const name=key+'.pcm',digest=await save(join(output,name),data);
   tracks.push({key,textSha256:sha(text),sampleRate:rate,samples:data.length/2,firstAboveFloor:first,sha256:digest});
   raw.fill(0);
  }finally{await rm(source,{force:true});}
 }
 const identity={kind:'offline-phrase-fixtures',encoding:'pcm_s16le',channels:1,rendererDigest:sha(await readFile(fileURLToPath(import.meta.url))),tracks};
 const digest=await save(join(output,'recordings.json'),identity);
 return {digest,tracks:tracks.map(({key,samples,sampleRate,firstAboveFloor})=>({key,samples,sampleRate,firstAboveFloor}))};
}

export async function readSamples(directory,digest){
 const raw=await readFile(join(directory,'recordings.json'));
 if(sha(raw)!==digest)throw Error('Changed test speech inventory');
 const {tracks}=JSON.parse(raw),recordings=new Map();
 for(const [key,text] of Object.entries(lines)){
  const info=tracks.find(t=>t.key===key);
  const pcm=await readFile(join(directory,key+'.pcm'));
  if(!info||info.textSha256!==sha(text)||info.sha256!==sha(pcm)||info.samples*2!==pcm.length||
     info.sampleRate!==(['input','followup','prompt'].includes(key)?16000:48000))throw Error('Speech fixture mismatch');
  recordings.set(text,{...info,pcm});
 }
 return (text,rate)=>{
  const data=recordings.get(text);
  if(!data||data.sampleRate!==rate)throw Error('No matching synthetic phrase');
  return data.pcm;
 };
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 console.log(JSON.stringify(await renderSamples(process.argv[2])));
}
