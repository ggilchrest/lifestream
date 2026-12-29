import {lstatSync,readFileSync,unlinkSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {outsideGit} from './candidate-snapshot.ts';
import {requireOriginalOwner,dispatchDigest} from './paired-recovery.ts';

const limit=20000,valid=(id:string)=>typeof id==='string'&&/^[0-9a-f-]{36}$/.test(id);
const file=(path:string)=>path+'.dispatch-hold';
function read(path:string){
 const name=file(path),entry=lstatSync(name,{throwIfNoEntry:false});
 if(!entry)return null;
 if(!entry.isFile()||entry.isSymbolicLink()||entry.nlink!==1||entry.size>256)throw Error('Invalid dispatch hold');
 const hold=JSON.parse(readFileSync(name,'utf8'));
 if(!hold||!valid(hold.job)||!Number.isSafeInteger(hold.until)||hold.until>entry.mtimeMs+limit+1000)
  throw Error('Invalid dispatch hold');
 return {job:hold.job as string,until:hold.until as number};
}
// This temporary hold cannot confer permission, cancel an existing action,
// or interfere with status reads, cancellation or conversation.
export function dispatchHeld(path:string,now=Date.now()){
 if(path===':memory:')return false;
 try{
  const hold=read(path);return !!hold&&hold.until>now;
 }catch{
  try{return lstatSync(file(path)).mtimeMs+limit>now;}catch{return true;}
 }
}
export function acquireHold(path:string,job:string){
 if(!valid(job)||path===':memory:')throw Error('Invalid recovery job');
 const hold={job,until:Date.now()+limit};
 writeFileSync(file(path),JSON.stringify(hold),{flag:'wx',mode:0o600});
 return hold;
}
export function releaseHold(path:string,job:string){
 const held=read(path);
 if(!held||held.job!==job)throw Error('Recovery job changed');
 unlinkSync(file(path));return {released:true};
}
export async function recoveryBarrier(mode:'hold'|'release'|'boundary',values:{candidate:string;job?:string}){
 const root=await outsideGit(values.candidate),path=join(root,'data.sqlite');
 if(mode==='release')return releaseHold(path,values.job!);
 await requireOriginalOwner(root);
 if(mode==='hold')return acquireHold(path,values.job!);
 const db=new DatabaseSync(path,{readOnly:true});
 try{
  db.exec('BEGIN');const digest=dispatchDigest(db);db.exec('COMMIT');
  return {digest,held:dispatchHeld(path)};
 }finally{db.close();}
}
