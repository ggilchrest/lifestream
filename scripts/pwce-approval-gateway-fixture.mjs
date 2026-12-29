// Disposable producer controller. The checked-out PWCE owner hosts the
// Gateway and Studio, owns all fixture state, and counts target contacts.
// No producer modules, grant records or stores are loaded into the consumer.
import {fork} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {mkdtemp,rm,realpath} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';

export async function approvalGatewayFixture(t,{hostMode=false,studio=false}={}){
 const root=await realpath(resolve(process.env.PWCE_PRODUCER_ROOT??join(import.meta.dirname,'../../PWCE')));
 const file=join(root,'scripts/approval-qualification-host.mjs');
 assert.equal(await realpath(file),file);
 const dir=await mkdtemp(join(tmpdir(),'ls-pwce-qualification-'));
 let host;
 try{
  host=fork(file,[],{cwd:dir,execArgv:[],stdio:['ignore','ignore','ignore','ipc'],
   env:{HOME:dir,TMPDIR:dir,TEMP:dir,TMP:dir,PATH:process.env.PATH,
     ...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{})}});
 }catch(error){await rm(dir,{recursive:true,force:true});throw error;}
 let closed=false,pending;
 const exit=new Promise(resolve=>{
  const finish=code=>{closed=true;pending?.done(true);resolve(code);};
  host.once('exit',finish);host.on('error',()=>{if(!host.pid)finish(-1);else pending?.done(true);});
 });
 host.on('message',reply=>{
  if(pending?.id===reply.id)pending.done(!!reply.error,reply.result);
 });
 const control=(op,data={})=>new Promise((resolve,reject)=>{
  if(closed||pending||!host.connected)throw Error('Inactive or busy qualification owner');
  const id=randomUUID();
  const done=(failed,value)=>{
   if(pending?.id!==id)return;
   clearTimeout(timer);pending=undefined;
   if(failed)reject(Error('Approval owner could not complete '+op));else resolve(value);
  };
  const timer=setTimeout(()=>done(true),10000);
  pending={id,done};
  try{host.send({...data,id,op},err=>{if(err)done(true);});}catch{done(true);}
 });
 t.after(async()=>{
  const timer=setTimeout(()=>{if(!closed)host.kill('SIGKILL');},5000);
  if(host.connected)host.disconnect();
  const status=await exit;
  clearTimeout(timer);
  await rm(dir,{recursive:true,force:true});
  assert.equal(status,0,'Approval owner did not shut down cleanly');
 });
 const mode=studio?'studio':hostMode?'host':'recovery';
 const setup=await control('start',{mode});
 assert.equal(setup.schemaVersion,1);assert.equal(setup.mode,mode);
 const {baseUrl,token,dispatcherToken}=setup;
 assert.match(baseUrl,/^http:\/\/127\.0\.0\.1:\d+$/);
 const summary={baseUrl,token,dispatcherToken,stats:()=>control('stats'),calls:async()=>(await control('stats')).calls};
 if(studio){
  let cookie;
  async function send(path,body){
   assert.match(path,/^\/api\/(?:session|approvals(?:\/[a-f0-9-]+\/approve)?)$/);
   const headers={origin:baseUrl,'content-type':'application/json',...(cookie?{cookie}:{})};
   const reply=await fetch(baseUrl+path,{method:body?'POST':'GET',headers,
    ...(body?{body:JSON.stringify(body)}:{}),redirect:'error',signal:AbortSignal.timeout(5000)});
   if(path==='/api/session')cookie=reply.headers.get('set-cookie')?.split(';')[0];
   return {status:reply.status,body:await reply.json()};
  }
  return {...summary,send,login:()=>send('/api/session',setup.login),withdraw:()=>control('withdraw')};
 }
 const approve=({approvalRef,confirmationDigest})=>control('approve',{approvalRef,confirmationDigest});
 if(hostMode)return {...summary,approve,approveBrowser:()=>control('approve',{browser:true})};
 return {...summary,approve,scope:setup.scope,snapshot:setup.snapshot,request:setup.request,epoch:setup.epoch,
  query:()=>control('query'),expire:()=>control('expire'),
  async requestApproval(){
   const reply=await fetch(baseUrl+'/gateway/v1/dispatch',{method:'POST',redirect:'error',headers:{
    'content-type':'application/json',authorization:'Bearer '+token,
    'x-pwce-dispatcher-token':dispatcherToken,'x-pwce-dispatch-contract':setup.dispatchDigest},
    body:JSON.stringify(setup.request),signal:AbortSignal.timeout(3000)});
   return {status:reply.status,body:await reply.json()};
  }};
}
