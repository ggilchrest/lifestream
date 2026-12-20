import {ORDINARY_GAME_SESSION_LIMITS} from '@lifestream/contracts/game-host';
import {constants,openSync,closeSync,fstatSync,readSync,lstatSync,realpathSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join,dirname} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {fileURLToPath} from 'node:url';
import {LiveFrameDecoder} from './live-frame-decoder.ts';
import {captureWakePreparation} from './ct-wake-prelude.ts';

// Reviewed, installation-bound host pins are supplied only by the native host distribution.
export const C72_IMAGE:string='';
export const C72_WRAPPER:string='';
export const C72_SECCOMP:string='';
export const C72_FRONTEND:string='';
export const C72_STATE:string='';
export const C72_SOURCES=Object.freeze(Object.fromEntries(Object.entries({supervisor:'c72-native-supervisor.py',entry:'entry.lua',peer:'peer.lua',expiry:'utc-expiry.lua',guiProbe:'ubuntu-gui-probe.py'}).map(([name,file])=>[name,fileURLToPath(new URL('../native/'+file,import.meta.url))])));
export const C72_IMAGE_FILES=Object.freeze({mono:'/usr/bin/mono-sgen',rom:'/opt/ct-input/game.rom',core:'/opt/bizhawk/dll/BizHawk.Emulation.Cores.dll',controller:'/opt/bizhawk/defctrl.json',configFactory:'/opt/ct-input/configuration.py'});
export const C72_KNOWN_PINS=Object.freeze({frontend:'',rom:'',core:'',controller:'',mono:'',configFactory:''});
export const C72_CONTINUATION=Object.freeze({bytes:0,sha256:''});
export const fileDigest=(bytes:Uint8Array)=>createHash('sha256').update(bytes).digest('hex');
export const scopeDigest=(scope:any)=>fileDigest(Buffer.from(JSON.stringify(scope)));
const fail=():never=>{throw Error('Closed CT native configuration unavailable');};
const keys=(value:any,names:string[])=>!!value&&typeof value==='object'&&!Array.isArray(value)&&Object.keys(value).sort().join(',')===names.sort().join(',');
export function canonicalNativePath(path:string,directory=false,privateOwner=false){
 if(typeof path!=='string'||!/^\/[A-Za-z0-9_./-]+$/.test(path)||path.split('/').some(p=>p==='.'||p==='..')||realpathSync(path)!==path)fail();
 let at='/';for(const segment of path.split('/').filter(Boolean)){at=join(at,segment);if(lstatSync(at).isSymbolicLink())fail();}
 const stat=lstatSync(path);if(directory?!stat.isDirectory():!stat.isFile())fail();
 if(privateOwner&&(stat.uid!==process.getuid?.()||(stat.mode&0o077)!==0||(!directory&&stat.nlink!==1))){
  // A stat lookup can resolve the old inode just before atomic publication.
  // Retain only this exact otherwise-valid unlinked-file refusal for the
  // published-receipt reader; every ordinary path reader still throws.
  if(!directory&&stat.uid===process.getuid?.()&&(stat.mode&0o077)===0&&stat.nlink===0){
   const error=new Error('Closed CT native configuration unavailable');
   canonicalUnlinkedLookups.set(error,{dev:stat.dev,ino:stat.ino});throw error;
  }
  fail();
 }
 return stat;
}
/** No symlinks, devices, FIFO blocking, ambient module evaluation or unbounded reads. */
const canonicalUnlinkedLookups=new WeakMap<object,{dev:number;ino:number}>();
const publicationChanges=new WeakMap<object,'before-open'|'during-read'|'unlinked-lookup'|'canonical-unlinked-lookup'>();
const readFailures=new WeakMap<object,string>();
const readComparisons=new WeakMap<object,readonly string[]>();
const noteReadFailure=(error:unknown,reason:string)=>{if(error&&typeof error==='object'&&!readFailures.has(error))readFailures.set(error,reason);};
const readRefused=(reason:string,comparisons?:readonly string[]):never=>{const error=new Error('Closed CT native configuration unavailable');noteReadFailure(error,reason);if(comparisons)readComparisons.set(error,Object.freeze([...comparisons]));throw error;};
const publicationChanged=(phase:'before-open'|'during-read'|'unlinked-lookup'|'canonical-unlinked-lookup'):never=>{const error=new Error('Closed CT native configuration unavailable');publicationChanges.set(error,phase);noteReadFailure(error,'publication_'+phase);throw error;};
export function readNativeFile(path:string,maximum:number,privateOwner=false){
 let before;try{before=canonicalNativePath(path,false,privateOwner);}catch(error){
  const previous=error&&typeof error==='object'?canonicalUnlinkedLookups.get(error):undefined;
  if(previous){
   // A fresh full canonical check must prove a different valid current inode.
   // The published wrapper separately verifies the same parent before/after;
   // generic missing/path/owner/IO/parse errors are never reread.
   let current;try{current=canonicalNativePath(path,false,privateOwner);}catch{/* Original refusal remains. */}
   if(current&&current.dev===previous.dev&&current.ino!==previous.ino)publicationChanged('canonical-unlinked-lookup');
  }
  noteReadFailure(error,'path_unavailable');throw error;
 }if(before.size<1||before.size>maximum)readRefused('size_bound');
 let fd;try{fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);}catch(error){noteReadFailure(error,'open_io');throw error;}
 try{const opened=fstatSync(fd);if(!opened.isFile())readRefused('descriptor_kind');if(opened.dev!==before.dev||opened.ino!==before.ino){if(opened.dev===before.dev&&opened.ino!==before.ino)publicationChanged('before-open');readRefused('descriptor_identity');}if(opened.size!==before.size)readRefused('descriptor_size');
  const buffer=Buffer.alloc(before.size+1);let count=0;while(count<buffer.length){const n=readSync(fd,buffer,count,buffer.length-count,null);if(n===0)break;count+=n;}const body=buffer.subarray(0,count),after=fstatSync(fd),named=lstatSync(path);
  if(body.length!==before.size||body.length>maximum||[after,named].some(s=>s.dev!==opened.dev||s.ino!==opened.ino||s.size!==opened.size||s.mtimeMs!==opened.mtimeMs||s.ctimeMs!==opened.ctimeMs)){
   const comparisons=[...(body.length!==before.size?['byte_length']:[]),...(body.length>maximum?['byte_limit']:[]),...(['dev','ino','size','mtimeMs','ctimeMs'] as const).flatMap(k=>[...(after[k]!==opened[k]?['descriptor.'+k]:[]),...(named[k]!==opened[k]?['named.'+k]:[])])];
   const completeDescriptor=body.length===before.size&&body.length<=maximum&&after.dev===opened.dev&&after.ino===opened.ino&&after.size===opened.size&&after.mtimeMs===opened.mtimeMs;
   if(completeDescriptor&&named.dev===opened.dev&&named.ino!==opened.ino)publicationChanged('during-read');
   // A lookup can resolve the old inode just before rename, then obtain its
   // unlinked metadata. Confirm a DIFFERENT current inode with one fresh stat;
   // neither that old lookup nor its bytes can become an accepted receipt.
   if(completeDescriptor&&named.dev===opened.dev&&named.ino===opened.ino&&named.nlink===0){
    let current;try{current=lstatSync(path);}catch{/* Original refusal remains. */}
    if(current&&current.dev===opened.dev&&current.ino!==opened.ino)publicationChanged('unlinked-lookup');
   }
   readRefused('content_changed',comparisons);
  }return body;
 }catch(error){noteReadFailure(error,'read_io');throw error;}finally{closeSync(fd);}
}
/** The supervisor atomically replaces a complete custody receipt. A replacement
 * can invalidate the strict descriptor/path join without corrupting either file.
 * Discard that attempt and read the CURRENT path once, with every original file
 * check. Never reuse bytes from the refused descriptor or retry parse/IO errors.
 * This does not apply to immutable source/configuration files. */
export function readNativePublishedFile(path:string,maximum:number,privateOwner=false){
 const trace=(phase:string,reason:string,comparisons?:readonly string[])=>{if(process.env.LIFESTREAM_TEXT_TIMING_DIAGNOSTICS==='1')try{console.info(JSON.stringify({event:'native-custody-read-refusal',phase,reason,...(comparisons?{comparisons}:{})}));}catch{}};
 const traceError=(phase:string,error:unknown)=>trace(phase,error&&typeof error==='object'?readFailures.get(error)??'io_unavailable':'io_unavailable',error&&typeof error==='object'?readComparisons.get(error):undefined);
 const parent=dirname(path);let before;try{before=lstatSync(parent);}catch(error){trace('parent-before-read','path_unavailable');throw error;}
 const checkedParent=(phase:string)=>{try{return canonicalNativePath(parent,true,privateOwner);}catch(error){trace(phase,'path_unavailable');throw error;}};
 try{return readNativeFile(path,maximum,privateOwner);}catch(error){
  if(!error||typeof error!=='object'||!publicationChanges.has(error)){traceError('first-read',error);throw error;}
  const after=checkedParent('parent');
  if(['dev','ino','mode','uid','gid'].some(k=>before[k as keyof typeof before]!==after[k as keyof typeof after])){trace('parent','identity_changed');throw error;}
  if(process.env.LIFESTREAM_TEXT_TIMING_DIAGNOSTICS==='1')try{console.info(JSON.stringify({event:'native-custody-publication-reread',phase:publicationChanges.get(error),maximumReads:2}));}catch{}
  let body;try{body=readNativeFile(path,maximum,privateOwner);}catch(second){traceError('second-read',second);throw second;}
  const finalParent=checkedParent('parent-after-read');
  if(['dev','ino','mode','uid','gid'].some(k=>before[k as keyof typeof before]!==finalParent[k as keyof typeof finalParent])){trace('parent-after-read','identity_changed');throw error;}
  return body;
 }
}
/** Engine CID is producer evidence inside the exact fresh private run, not authority. */
export function readCreatedEngineCid(path:string,runDirectory:string,expectedDirectory?:{dev:number,ino:number}):string|undefined{
 const parent=canonicalNativePath(runDirectory,true,true);
 if((parent.mode&0o777)!==0o700||parent.gid!==process.getgid?.()||dirname(path)!==runDirectory||path!==join(runDirectory,'engine.cid')||expectedDirectory&&(parent.dev!==expectedDirectory.dev||parent.ino!==expectedDirectory.ino))fail();
 let before;try{before=lstatSync(path);}catch(error){if((error as any)?.code==='ENOENT')return undefined;throw error;}
 if(!before.isFile()||before.uid!==process.getuid?.()||before.gid!==process.getgid?.()||before.nlink!==1||![0o600,0o644].includes(before.mode&0o777)||before.size!==64)fail();
 const fields=['dev','ino','mode','uid','gid','nlink','size','mtimeMs','ctimeMs'];
 const same=(left:any,right:any)=>fields.every(k=>left[k]===right[k]);
 const fd=openSync(path,constants.O_RDONLY|constants.O_NOFOLLOW|constants.O_NONBLOCK);
 try{
  const opened=fstatSync(fd);if(!opened.isFile()||!same(before,opened))fail();
  const buffer=Buffer.alloc(65);let count=0;while(count<buffer.length){const n=readSync(fd,buffer,count,buffer.length-count,null);if(n===0)break;count+=n;}
  const bytes=buffer.subarray(0,count),value=bytes.toString('ascii'),after=fstatSync(fd),named=lstatSync(path),directory=canonicalNativePath(runDirectory,true,true);
  if(!same(opened,after)||!same(opened,named)||!same(parent,directory)||bytes.length!==64||!Buffer.from(value,'ascii').equals(bytes)||!/^[a-f0-9]{64}$/.test(value))fail();
  return value;
 }finally{closeSync(fd);}
}
function pin(value:any,cap=134217728){
 if(!keys(value,['path','sha256'])||!/^[a-f0-9]{64}$/.test(value.sha256))fail();
 const bytes=readNativeFile(value.path,cap);try{if(fileDigest(bytes)!==value.sha256)fail();}finally{bytes.fill(0);}
 return Object.freeze({...value});
}
/** Private operator JSON contains reviewed NONSECRET pairing authorization facts,
 * never key bytes, a key file reference, executable code or a default approval. */
export function readC72NativeConfiguration(path:string,scope:any,pinsDigest:string,activeNonce?:string){
 if(!C72_IMAGE)fail();
 const bytes=readNativeFile(path,32768,true);let value:any;try{value=JSON.parse(bytes.toString('utf8'));}finally{bytes.fill(0);}
 if(!keys(value,['schemaVersion','image','wrapper','seccomp','frontend','continuation','sources','imagePins','runDirectory','scope','pinsDigest','pairing','expiresAt','approvalRef','romSha1',...(value?.sessionLifetime===undefined?[]:['sessionLifetime']),...(value?.wakePreparation===undefined?[]:['wakePreparation'])])||value.schemaVersion!=='ct-native-c72/1'||value.image!==C72_IMAGE||value.wrapper?.path!==C72_WRAPPER||!isDeepStrictEqual(value.scope,scope)||value.pinsDigest!==pinsDigest||!/^[a-f0-9]{64}$/.test(pinsDigest)||!/^[a-f0-9]{40}$/.test(value.romSha1)||typeof value.approvalRef!=='string'||!value.approvalRef.trim()||value.approvalRef.length>500||!Number.isFinite(Date.parse(value.expiresAt))||Date.parse(value.expiresAt)<=Date.now()||Date.parse(value.expiresAt)>Date.now()+(value.sessionLifetime==='sessionScoped'?ORDINARY_GAME_SESSION_LIMITS.maximumMs:300000)||value.sessionLifetime!==undefined&&value.sessionLifetime!=='sessionScoped')fail();
 captureWakePreparation(value.wakePreparation);
 if(!keys(value.imagePins,Object.keys(C72_IMAGE_FILES))||Object.values(value.imagePins).some(p=>typeof p!=='string'||!/^[a-f0-9]{64}$/.test(p)))fail();
 for(const name of ['mono','configFactory','rom','core','controller'])if(value.imagePins[name]!==C72_KNOWN_PINS[name as keyof typeof C72_KNOWN_PINS])fail();
 if(value.seccomp.path!==C72_SECCOMP||value.frontend.path!==C72_FRONTEND||value.continuation?.path!==C72_STATE)fail();
 for(const name of ['wrapper','seccomp','frontend'])value[name]=pin(value[name]);
 if(value.frontend.sha256!==C72_KNOWN_PINS.frontend)fail();
 if(!keys(value.continuation,['path','sha256','bytes'])||value.continuation.bytes!==C72_CONTINUATION.bytes||value.continuation.sha256!==C72_CONTINUATION.sha256)fail();
 const state=readNativeFile(value.continuation.path,C72_CONTINUATION.bytes);try{if(state.length!==C72_CONTINUATION.bytes||fileDigest(state)!==C72_CONTINUATION.sha256)fail();}finally{state.fill(0);}
 if(!keys(value.sources,['supervisor','entry','peer','expiry','guiProbe']))fail();
 for(const name of Object.keys(C72_SOURCES))if(value.sources[name].path!==C72_SOURCES[name])fail();
 for(const name of Object.keys(value.sources))value.sources[name]=pin(value.sources[name],262144);
 const paths=Object.values(value.sources).map((x:any)=>x.path);if(new Set(paths).size!==paths.length)fail();
 canonicalNativePath(value.runDirectory,true,true);
 const expected=activeNonce?['consumed.json','engine.cid','evidence','frames','owned.cid']:['evidence','frames'];
 if(!/^[a-f0-9-]{36}$/.test(scope.runId??'')||value.runDirectory.split('/').at(-1)!==scope.runId||!isDeepStrictEqual(readdirSync(value.runDirectory).sort(),expected))fail();
 if(activeNonce){
  if(!/^[a-f0-9]{32}$/.test(activeNonce))fail();
  const marker=JSON.parse(readNativeFile(join(value.runDirectory,'consumed.json'),1024,true).toString('utf8'));
  const canonical=readNativeFile(join(value.runDirectory,'owned.cid'),128,true).toString('ascii').trim();
  if(!isDeepStrictEqual(marker,{nonce:activeNonce,scopeDigest:scopeDigest(scope),pinsDigest})||!/^[a-f0-9]{64}$/.test(canonical)||readCreatedEngineCid(join(value.runDirectory,'engine.cid'),value.runDirectory)!==canonical)fail();
 }
 for(const name of ['frames','evidence']){canonicalNativePath(join(value.runDirectory,name),true,true);if(readdirSync(join(value.runDirectory,name)).length)fail();}
 if(!keys(value.pairing,['scopeDigest','pinsDigest','expiresAt','approvalRef'])||value.pairing.scopeDigest!==scopeDigest(scope)||value.pairing.pinsDigest!==pinsDigest||value.pairing.expiresAt!==value.expiresAt||typeof value.pairing.approvalRef!=='string'||!value.pairing.approvalRef.trim()||value.pairing.approvalRef.length>500)fail();
 const mutable=structuredClone(value);const freeze=(o:any):any=>{if(o&&typeof o==='object'){Object.values(o).forEach(freeze);Object.freeze(o);}return o;};
 return freeze(mutable);
}
export function c72NativeReadiness(installation:any,scope:any,pinsDigest:string,launch?:any){
 try{if(installation?.kind!=='c72-container'||!keys(installation,installation.frameManifestFile?['kind','configurationFile','frameManifest','frameManifestFile']:['kind','configurationFile','frameManifest'])||!installation.frameManifest)fail();const facts=readC72NativeConfiguration(installation.configurationFile,scope,pinsDigest);new LiveFrameDecoder(installation.frameManifest);if(installation.frameManifestFile&&(installation.frameManifest.cues.length!==0||installation.frameManifestFile!==join(dirname(installation.configurationFile),scope.runId+'.frame.json')))fail();if(launch&&(!keys(launch,['host','port','continuation'])||launch.host!=='127.0.0.1'||!Number.isInteger(launch.port)||launch.port<1024||launch.port>65535||!isDeepStrictEqual(launch.continuation,facts.continuation)))fail();return true;}catch{return false;}
}
/** Pure argv/mount plan. Native-only source, two empty custody directories and
 * exact continuation are the only host files visible inside this container. */
export function c72NativePlan(facts:any,nonce:string){
 if(!/^[a-f0-9]{32}$/.test(nonce))fail();
 const mounts=[{source:facts.frontend.path,destination:'/opt/bizhawk/EmuHawk.exe',readOnly:true},{source:facts.continuation.path,destination:'/opt/ct-gameplay/continuation.State',readOnly:true},
  ...Object.entries({supervisor:'supervisor.py',entry:'entry.lua',peer:'peer.lua',expiry:'utc-expiry.lua',guiProbe:'gui-probe.py'}).map(([name,file])=>({source:facts.sources[name].path,destination:'/opt/ct-native/'+file,readOnly:true})),
  ...['frames','evidence'].map(name=>({source:join(facts.runDirectory,name),destination:join(facts.runDirectory,name),readOnly:false}))];
 const argv=['create','--interactive','--pull=never','--network=host','--restart=no','--userns=keep-id','--user=1000:1000','--pid=private','--ipc=private','--cgroupns=private','--read-only','--read-only-tmpfs=false','--image-volume=ignore','--http-proxy=false','--cap-drop=ALL','--security-opt=no-new-privileges','--security-opt=seccomp='+facts.seccomp.path,'--cpus=2','--memory=4g','--memory-swap=4g','--pids-limit=384',
  '--tmpfs','/tmp:rw,noexec,nosuid,nodev,size=268435456,mode=1777','--tmpfs','/run:rw,noexec,nosuid,nodev,size=67108864,mode=0755','--tmpfs','/dev/shm:rw,noexec,nosuid,nodev,size=536870912,mode=1777'];
 for(const m of mounts)argv.push('--mount',`type=bind,src=${m.source},dst=${m.destination},ro=${m.readOnly}`);
 argv.push('--label','dev.lifestream.ct.native-invocation='+nonce,'--cidfile',join(facts.runDirectory,'engine.cid'),'--entrypoint','/lsiopy/bin/python3',C72_IMAGE,'/opt/ct-native/supervisor.py','--run-directory',facts.runDirectory,'--invocation',nonce);
 return Object.freeze({argv,mounts,nonce,cidfile:join(facts.runDirectory,'owned.cid'),engineCidfile:join(facts.runDirectory,'engine.cid')});
}
