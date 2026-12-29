import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir,mkdtemp,readFile,rm,symlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {syncNative} from '../scripts/sync-native.mjs';

test('a clean checkout stages both required native configuration files and preserves a reviewed widget',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'generic-native-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const root=pathToFileURL(dir+sep),app=join(dir,'ios/App/App');
 await mkdir(app,{recursive:true});await mkdir(join(dir,'dist'));
 await writeFile(join(dir,'capacitor.config.json'),'{"appId":"org.example.fixture"}');
 await writeFile(join(dir,'dist/index.html'),'<body>Generic</body>');
 await syncNative(root);
 assert.match(await readFile(join(app,'config.xml'),'utf8'),/<widget .*><\/widget>/);
 assert.deepEqual(JSON.parse(await readFile(join(app,'capacitor.config.json'))).packageClassList,[]);
 await writeFile(join(app,'config.xml'),'<widget id="original"/>');
 await syncNative(root);
 assert.equal(await readFile(join(app,'config.xml'),'utf8'),'<widget id="original"/>');
 await rm(join(app,'public'),{recursive:true});
 const other=join(dir,'preexisting');await mkdir(other);
 await symlink(other,join(app,'public'));
 await assert.rejects(()=>syncNative(root),/linked/);
 await assert.rejects(()=>readFile(join(other,'index.html')),e=>e.code==='ENOENT');
});
