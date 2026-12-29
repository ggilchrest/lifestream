import {execFileSync} from 'node:child_process';
import {existsSync,readdirSync,realpathSync,statSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const native=fileURLToPath(new URL('../native/',import.meta.url));
let cached;

// Use the package target, including generated resources. Compiling an old
// subset of Swift files cannot model the transport's current dependencies.
export function assistantCoreArguments(){
 if(cached)return [...cached];
 const args=['build','--package-path',native,'--configuration','debug','--target','AssistantCore','--jobs','2'];
 const run=extra=>execFileSync('swift',[...args,...extra],{
  encoding:'utf8',timeout:180000,maxBuffer:4*1024*1024,stdio:['ignore','pipe','pipe']
 });
 run([]);
 const root=realpathSync(run(['--show-bin-path']).trim());
 const aggregate=join(root,'AssistantCore.o');
 if(existsSync(aggregate)&&statSync(aggregate).size>0&&existsSync(join(root,'AssistantCore.swiftmodule'))){
  cached=['-I',root,aggregate];
 }else{
  const folder=join(root,'AssistantCore.build');
  const objects=readdirSync(folder).filter(name=>name.endsWith('.swift.o')).sort().map(name=>join(folder,name));
  if(!objects.length||!existsSync(join(root,'Modules','AssistantCore.swiftmodule')))throw Error('Missing AssistantCore products');
  cached=['-I',join(root,'Modules'),...objects];
 }
 return [...cached];
}
