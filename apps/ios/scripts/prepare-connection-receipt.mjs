// Create fresh SwiftPM products for the macOS Foundation connection check.
// The independent consumer reopens every pin and enumerates the exact build
// members. No Xcode project, installation, profile or signing changes.
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {lstatSync,readFileSync,readdirSync,mkdirSync,realpathSync,writeFileSync} from 'node:fs';
import {dirname,isAbsolute,join,relative,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';

const ios=realpathSync(fileURLToPath(new URL('../',import.meta.url)));
const digest=value=>createHash('sha256').update(value).digest('hex');
const nativePrefix='ios/App/CapApp-SPM/Sources/CapApp-SPM/';
const nativeInputs=[nativePrefix+'NativeTransport.swift',nativePrefix+'ConnectionStore.swift','test/connection-status-probe.swift'];
const consumer='test/native-connection-status.test.mjs';
const target='Sources/AssistantCore/';
const product='out/Products/Debug';
const objectBase='out/Intermediates.noindex/AssistantCore.build/Debug/AssistantCore-t.build';
const objectRoot=objectBase+'/Objects-normal/arm64';
const conditions=['DEBUG','LIFESTREAM_NATIVE_RECOVERY_DISABLED','SWIFT_PACKAGE'];
function pin(root,path){
 const name=join(root,path),stat=lstatSync(name);
 assert.ok(isAbsolute(root)&&realpathSync(name)===name&&stat.isFile()&&stat.nlink===1&&
  stat.size>0&&stat.size<=128*1024*1024&&relative(root,name)===path,'Expected independent, bounded file');
 return {path,bytes:stat.size,sha256:digest(readFileSync(name))};
}
function files(root,dir){
 const result=[];
 for(const entry of readdirSync(join(root,dir),{withFileTypes:true})){
  const path=join(dir,entry.name);
  if(entry.isDirectory())result.push(...files(root,path));
  else{assert.ok(entry.isFile(),'No symlinks in Swift target');result.push(path);}
 }
 return result.sort();
}
function pins(root,paths){return Object.fromEntries(paths.map(path=>[path,pin(root,path)]));}
export function prepareConnectionReceipt(directory){
 assert.equal(process.platform,'darwin');assert.equal(process.arch,'arm64');
 const parent=realpathSync(dirname(directory));
 assert.ok(isAbsolute(directory)&&parent===dirname(directory),'Use a canonical, new output path');
 const packageRoot=realpathSync(join(ios,'native'));
 for(let dir=parent;;dir=dirname(dir)){
  assert.ok(!readdirSync(dir).includes('.git'),'Keep the build outside source repositories');
  if(dir===dirname(dir))break;
 }
 mkdirSync(directory,{mode:0o700});
 const productRoot=join(directory,'products');
 const inputs=()=>({package:pin(packageRoot,'Package.swift'),consumerFixture:pin(ios,consumer),
   files:pins(packageRoot,files(packageRoot,target)),nativeInputs:pins(ios,nativeInputs)});
 const start=inputs(),startedAtUTC=new Date().toISOString();
 const result=spawnSync('/usr/bin/xcrun',['swift','build','--package-path',packageRoot,'--scratch-path',productRoot,
   '--configuration','debug','--target','AssistantCore','--jobs','2','-Xswiftc','-DLIFESTREAM_NATIVE_RECOVERY_DISABLED','-v'],
   {encoding:'utf8',maxBuffer:8*1024*1024,timeout:180000});
 assert.ifError(result.error);assert.equal(result.status,0,result.stderr.slice(-2000));
 let closed=false;
 try{process.kill(result.pid,0);}catch(error){closed=error.code==='ESRCH';}
 assert.ok(closed,'SwiftPM build is not known closed');
 assert.deepEqual(inputs(),start,'Swift input changed while compiling');
 const lines=(result.stdout+'\n'+result.stderr).split(/\r?\n/);
 const drivers=lines.map(line=>line.trim()).filter(line=>line.startsWith('builtin-SwiftDriver -- ')&&
    line.includes(' -module-name AssistantCore '));
 assert.equal(drivers.length,1,'Expected one actual AssistantCore compiler command');
 const raw=drivers[0].slice('builtin-SwiftDriver -- '.length);
 const argv=raw.match(/(?:\\[^\n]|[^\s\\])+/g).map(field=>field.replace(/\\(.)/g,'$1'));
 const option=name=>{assert.ok(argv.includes(name));return argv[argv.indexOf(name)+1];};
 const sdkPath=option('-sdk'),targetTriple=option('-target');
 assert.ok(isAbsolute(sdkPath));
 assert.equal(targetTriple,'arm64-apple-macos13.0');
 for(const flag of conditions)assert.ok(argv.includes('-D'+flag),'Missing '+flag);
 const fileList=objectRoot+'/AssistantCore.SwiftFileList';
 assert.ok(argv.includes('@'+join(productRoot,fileList)));
 const checkPaths=Object.keys(start.files);
 const sourcePaths=checkPaths.filter(p=>p.endsWith('.swift')&&!p.startsWith(target+'Resources/'));
 const resourcePaths=checkPaths.filter(p=>p.startsWith(target+'Resources/'));
 assert.equal(checkPaths.length,sourcePaths.length+resourcePaths.length);
 const objects=files(productRoot,objectRoot).filter(p=>p.endsWith('.o'));
 assert.equal(objects.length,sourcePaths.length+1);
 const resources=files(productRoot,product+'/AssistantCore_AssistantCore.bundle/Contents/Resources');
 assert.equal(resources.length,resourcePaths.length);
 for(const path of resourcePaths){
  const copy=product+'/AssistantCore_AssistantCore.bundle/Contents/Resources/'+path.slice((target+'Resources/').length);
  assert.equal(pin(productRoot,copy).sha256,start.files[path].sha256);
 }
 const record={kind:'AssistantCore-build-products-v2',layout:'swift-build-arm64-macos-debug-v1',target:'AssistantCore',
  configuration:'debug',architecture:process.arch,targetTriple,sdkPath,packageRoot,productRoot,conditions,
  build:{exitCode:result.status,knownClosed:closed,startedAtUTC,finishedAtUTC:new Date().toISOString(),
   actualCompilerArgvSHA256:digest(JSON.stringify(argv)),commandSource:'SwiftPM verbose builtin-SwiftDriver',
   compilerConditions:argv.filter((arg,i)=>arg.startsWith('-D')&&argv[i-1]!=='-Xcc')},
  package:start.package,consumerFixture:start.consumerFixture,nativeInputs:start.nativeInputs,
  sourceFiles:pins(packageRoot,sourcePaths),resourceFiles:pins(packageRoot,resourcePaths),
  processedResources:pins(productRoot,resources),objects:pins(productRoot,objects),objectRoot,
  module:pin(productRoot,product+'/AssistantCore.swiftmodule/arm64-apple-macos.swiftmodule'),moduleSearchPath:product,
  generatedAccessor:pin(productRoot,objectBase+'/DerivedSources/resource_bundle_accessor.swift'),
  metadata:{fileList:pin(productRoot,fileList),
    linkFileList:pin(productRoot,objectRoot+'/AssistantCore.LinkFileList'),
    outputFileMap:pin(productRoot,objectRoot+'/AssistantCore-OutputFileMap.json')}};
 const receiptPath=join(directory,'build.json');
 writeFileSync(receiptPath,JSON.stringify(record,null,2)+'\n',{mode:0o600,flag:'wx'});
 return {ASSISTANT_CORE_BUILD_RECEIPT:receiptPath,ASSISTANT_CORE_SCRATCH_ROOT:productRoot};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const root=process.argv[2];
 assert.ok(root&&process.argv.length===3,'Supply one new output directory under a private temporary folder.');
 prepareConnectionReceipt(root);
 console.log('Captured SwiftPM origin, compiler, inputs, resources and member objects.');
}
