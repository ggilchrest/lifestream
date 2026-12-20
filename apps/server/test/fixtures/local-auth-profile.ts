import type {TestContext} from 'node:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {randomBytes} from 'node:crypto';
import {loadProfile} from '../../src/config/loader.ts';
import {createLifestreamServer} from '../../src/index.ts';

export async function isolatedLocalAuthProfile(t:TestContext,prefix:string){
 const root=await mkdtemp(join(tmpdir(),prefix));
 t.after(()=>rm(root,{recursive:true,force:true}));
 const config=loadProfile('test');
 config.authority.authentication='local-password';
 config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
 return {root,config};
}

export async function startLocalAuthFixture(t:TestContext,prefix:string,withPassword=false){
 const {root,config}=await isolatedLocalAuthProfile(t,prefix);
 const installerToken=randomBytes(32).toString('hex');
 const password=withPassword?randomBytes(32).toString('hex'):undefined;
 const app=createLifestreamServer({config,localAuth:{stateDirectory:join(root,'safety'),installerToken}});
 await app.start();
 t.after(()=>app.shutdown());
 return {app,installerToken,password};
}
