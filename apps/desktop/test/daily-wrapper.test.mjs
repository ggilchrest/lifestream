import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {workspaceBrowser} from '../../daily-web/test/fixtures/workspace-browser.mjs';

const enabled=!!process.env.PLAYWRIGHT_MODULE&&['darwin','win32'].includes(process.platform);
test('installed loopback Control opens the current product, retains a private session and only exposes privacy notifications',
 {skip:!enabled,timeout:75000},async t=>{
 const f=await workspaceBrowser(t,{server:{conversationDeliverySchemaPlan:'conversation-delivery/1'}});
 const {_electron}=await import(process.env.PLAYWRIGHT_MODULE);
 const profile=await mkdtemp(join(tmpdir(),'native-control-'));
 t.after(()=>rm(profile,{recursive:true,force:true}));
 const endpoint=f.origin+'/control/#account',packaged=process.env.LIFESTREAM_TEST_DESKTOP_EXECUTABLE;
 const app=await _electron.launch({
   executablePath:packaged??createRequire(import.meta.url)('electron'),
   args:[...packaged?[]:[resolve(import.meta.dirname,'../main.cjs')],'--url',endpoint,'--user-data-dir='+profile]
 });
 t.after(()=>app.close());
 const page=await app.firstWindow();
 page.setDefaultTimeout(15000);
 const errors=[];
 page.on('pageerror',error=>errors.push(error.name));
 await page.locator('#auth-username').fill(f.member.username);
 await page.locator('#auth-password').fill(f.member.password);
 await page.locator('#auth-sign-in').click();
 await page.waitForFunction(()=>!!window.lifestreamAuth?.session);
 await page.reload();
 await page.waitForFunction(()=>!!window.lifestreamAuth?.session);
 assert.equal(new URL(page.url()).origin,f.origin);
 assert.equal(new URL(page.url()).pathname,'/control/');
 assert.deepEqual(await page.evaluate(()=>Object.keys(window.lifestreamDesktop)),['onPrivacyLock']);
 assert.deepEqual(await page.evaluate(()=>new Promise(resolve=>{
   const unsubscribe=window.lifestreamDesktop.onPrivacyLock(locked=>{unsubscribe();resolve(locked);});
 })),false);
 assert.equal(await app.evaluate(({Menu})=>Menu.getApplicationMenu().items.some(item=>
  item.label==='Game'||item.submenu?.items.some(child=>child.id?.startsWith('game-host-')))),false);
 assert.deepEqual(errors,[]);
 t.diagnostic(await app.evaluate(({app})=>({packaged:app.isPackaged,electron:process.versions.electron,
    chrome:process.versions.chrome,platform:process.platform,arch:process.arch})).then(JSON.stringify));
});
