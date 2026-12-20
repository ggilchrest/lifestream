import {rm} from 'node:fs/promises';
import {join} from 'node:path';
import {build} from 'esbuild';

export async function openBundledFixturePage(t,chromium,dir,entry,options){
 await build({entryPoints:[entry],outfile:join(dir,'bundle.js'),bundle:true,platform:'browser'});
 const browser=await chromium.launch({channel:'chrome'});
 t.after(async()=>{await browser.close();await rm(dir,{recursive:true,force:true})});
 return browser.newPage(options);
}
