import {cp,lstat,readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';

// Match the reviewed minimal widget used by prepare-calendar-native.mjs.
// The application has no Cordova plugins or wildcard access requirements.
const widget='<?xml version="1.0" encoding="utf-8"?>\n<widget version="1.0.0" xmlns="http://www.w3.org/ns/widgets"></widget>\n';
async function existing(file,kind){
 try{
  const info=await lstat(file);
  if(info.isSymbolicLink()||!(kind==='directory'?info.isDirectory():info.isFile()&&info.nlink===1))
   throw Error('Private or unsupported native resources are linked. Preserve the reviewed package.');
  return true;
 }catch(error){if(error.code!=='ENOENT')throw error;return false;}
}
export async function syncNative(root=new URL('../',import.meta.url)){
 const app=new URL('ios/App/App/',root),destination=new URL('public',app);
 const configFile=new URL('capacitor.config.json',app),xml=new URL('config.xml',app);
 for(const dir of ['ios','ios/App','ios/App/App'])await existing(new URL(dir,root),'directory');
 await existing(destination,'directory');
 await existing(configFile,'file');
 const hasWidget=await existing(xml,'file');
 const config=JSON.parse(await readFile(new URL('capacitor.config.json',root),'utf8'));
 config.packageClassList=[];
 await cp(new URL('dist/',root),destination,{recursive:true});
 await writeFile(configFile,JSON.stringify(config,null,2)+'\n');
 if(!hasWidget)await writeFile(xml,widget,{flag:'wx'});
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 await syncNative();
 console.log('Updated web resources for Lifestream.xcodeproj. Native source and signing were preserved.');
}
