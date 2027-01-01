// Match the shipping phone code to the current non-listening handler. Only the
// lowest HealthKit and EventKit ports used by each named Swift probe are simulated.
import assert from 'node:assert/strict';
import {spawn,spawnSync} from 'node:child_process';
import {mkdtemp,rm,copyFile,cp} from 'node:fs/promises';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {basename,dirname,join} from 'node:path';
import {createInterface} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {assistantCoreArguments} from '../../scripts/assistant-core-build.mjs';

const components=['ConnectionStore','NativeTransport','NativeHealthInventory','NativeHealthPolicy',
 'NativeHealthDelivery','NativeHealthSessionOwner','HealthKitCollector','NativeCalendarAdmission',
 'NativeCalendarPolicy','NativeCalendarAcquisitionOwner','NativeSharedOutboxOwner','NativeHealthRuntime',
 'NativeHealthHost','NativeHealthConnectionOwner','NativeCalendarReadPermission','NativeCalendarSourceOwner',
 'NativeCalendarSelectionSDK','NativeProtectedCalendarStorage','NativeCalendarAppComposition'];

export async function compileCurrentContext(t,name,{disabled=false,controlBundle=false}={}){
 const work=await mkdtemp(join(tmpdir(),'matched-'+name+'-'));
 t.after(()=>rm(work,{force:true,recursive:true}));
 const native=fileURLToPath(new URL('../../ios/App/CapApp-SPM/Sources/CapApp-SPM/',import.meta.url));
 const main=join(work,'main.swift'),binary=join(work,'probe');
 await copyFile(new URL('../'+name+'-probe.swift',import.meta.url),main);
 const core=assistantCoreArguments();
 if(controlBundle){
  // The settlement reader verifies a resource next to the executable.
  // The linked object alone cannot exercise the successful control path.
  const modules=core[core.indexOf('-I')+1];
  const root=basename(modules)==='Modules'?dirname(modules):modules;
  const bundle='AssistantCore_AssistantCore.bundle';
  await cp(join(root,bundle),join(work,bundle),{recursive:true,errorOnExist:true,force:false});
 }
 const args=['-D','DEBUG',...core];
 if(disabled)args.push('-D','LIFESTREAM_NATIVE_RECOVERY_DISABLED');
 const result=spawnSync('swiftc',[...args,...components.map(name=>join(native,name+'.swift')),main,'-o',binary],
  {timeout:150000,maxBuffer:16*1024*1024,encoding:'utf8'});
 assert.equal(result.status,0,result.stderr);
 return {binary,work};
}

export const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64');

export async function runCurrentStage({binary,state,opened,stage,ask,environment={},label='native'}){
 const child=spawn(binary,[stage],{env:{
  PATH:process.env.PATH,HOME:process.env.HOME,TMPDIR:tmpdir(),
  CONSENT_DRIVER_OPEN:encode(opened),CONSENT_SYNTHETIC_STATE:state,...environment
 },stdio:['pipe','pipe','pipe']});
 const timer=setTimeout(()=>child.kill('SIGKILL'),75000);
 let count=0,hidden=0,errors='',failure;
 child.stderr.setEncoding('utf8').on('data',chunk=>{errors=(errors+chunk).slice(-4096);});
 child.stdin.on('error',error=>{failure??=error;child.kill();});
 const completed=once(child,'exit');
 try{
  for await(const line of createInterface({input:child.stdout})){
   const frame=JSON.parse(line),reply=await ask(frame);
   if(frame.command==='request')count++;
   if(reply.kind==='responseHidden')hidden++;
   child.stdin.write(JSON.stringify({...reply,id:frame.id})+'\n');
  }
 }catch(error){failure=error;child.kill();}
 const [code]=await completed;
 clearTimeout(timer);
 if(failure)throw failure;
 for(const key of ['cookie','csrf','contextRef']){
  const secret=opened.syntheticIdentity[key];
  if(secret)errors=errors.replaceAll(secret,'[redacted]');
 }
 assert.equal(code,0,stage+': '+errors);
 assert.ok(errors.split(/\r?\n/).includes('PASS '+label+' '+stage),stage+' lacked completion');
 assert.ok(count>0);
 return {count,hidden};
}
