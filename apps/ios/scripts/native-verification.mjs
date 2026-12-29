// Bound native compiler and browser pressure. Preserve supplied paired
// receipts. Otherwise prepare one clean macOS connection build for this run.
import {spawn} from 'node:child_process';
import {mkdtemp,readdir,realpath,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import {prepareConnectionReceipt} from './prepare-connection-receipt.mjs';

const ios=fileURLToPath(new URL('../',import.meta.url));
const input=process.argv.slice(2);
const local=input[0]==='--current-only';
if(local)input.shift();
const files=(await readdir(join(ios,'test'))).filter(f=>f.endsWith('.test.mjs')).sort().map(f=>'test/'+f);
if(!files.length)throw Error('Missing mobile tests');
const env={...process.env};
delete env.LIFESTREAM_CURRENT_PHONE_ONLY;
if(local){
 env.LIFESTREAM_CURRENT_PHONE_ONLY='1';
 env.LIFESTREAM_IOS_CURRENT_BACKEND=join(ios,'../..');
 env.LIFESTREAM_IOS_HISTORY_BACKEND=env.LIFESTREAM_IOS_CURRENT_BACKEND;
 delete env.IOS_MATCHED_RECOVERY_CASES;
 console.error('Current source and synthetic hosts only. Retained release cases remain separate.');
}
let work;
try{
 if(!!env.ASSISTANT_CORE_BUILD_RECEIPT!==!!env.ASSISTANT_CORE_SCRATCH_ROOT)
  throw Error('Provide both the core receipt and its matching scratch directory.');
 if(!env.ASSISTANT_CORE_BUILD_RECEIPT&&process.platform==='darwin'&&process.arch==='arm64'){
  work=await mkdtemp(join(await realpath(tmpdir()),'ios-suite-'));
  Object.assign(env,prepareConnectionReceipt(join(work,'connection')));
 }
 const suite=spawn(process.execPath,['--experimental-transform-types','--test','--test-concurrency=2',...input,...files],
   {cwd:ios,env,stdio:'inherit'});
 const stop=()=>suite.kill('SIGTERM');
 process.once('SIGINT',stop);process.once('SIGTERM',stop);
 try{const [status]=await once(suite,'exit');process.exitCode=status??1;}
 finally{process.removeListener('SIGINT',stop);process.removeListener('SIGTERM',stop);}
}finally{
 if(work)await rm(work,{recursive:true,force:true});
}
