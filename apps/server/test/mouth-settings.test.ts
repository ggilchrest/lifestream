import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomBytes} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createLifestreamServer} from '../src/index.ts';
import {loadProfile} from '../src/config/loader.ts';
import {Database} from '@lifestream/storage-sqlite';
import {PresentationSelection,PresentationPackages,validMouthSettings as validServerSettings} from '../src/admin/presentation-packages.ts';
import {defaultMouthSettings as rendererDefaults,validMouthSettings as validRendererSettings} from '../../control-web/presentation-mouth-settings.js';
const defaults={maxOpen:.65,attackMs:75,releaseMs:135},custom={maxOpen:.24,attackMs:120,releaseMs:280};
const route='/api/runtime/v1/presentation',mouth=route+'/mouth-settings';
const secret=()=>randomBytes(32).toString('hex');

test('mouth preferences persist in a pre-existing presentation DB without modifying appearance selections',()=>{
 assert.deepEqual(rendererDefaults,defaults);for(const candidate of [defaults,custom,{maxOpen:0,attackMs:10,releaseMs:20},{maxOpen:1,attackMs:250,releaseMs:500},{...custom,maxOpen:NaN},{...custom,releaseMs:501}])assert.equal(validRendererSettings(candidate),validServerSettings(candidate));
 const root=mkdtempSync(join(tmpdir(),'mouth-settings-'));const path=join(root,'data.sqlite');let database=new Database({path});try{
  const before=database.migrate();let selections=new PresentationSelection(database);
  selections.select('owner','endpoint','session',{scope:'default',id:'neutral',digest:'neutral-v1',expectedRevision:0},new PresentationPackages());
  const selected=selections.read('owner','endpoint','session');assert.deepEqual(selections.readMouthSettings('owner'),defaults);
  assert.deepEqual(selections.saveMouthSettings('owner',custom),custom);
  database.close();database=new Database({path});assert.deepEqual(database.migrate(),before);selections=new PresentationSelection(database);
  assert.deepEqual(selections.readMouthSettings('owner'),custom);assert.deepEqual(selections.readMouthSettings('other'),defaults);assert.deepEqual(selections.read('owner','endpoint','other'),selected);
  assert.deepEqual(selections.saveMouthSettings('owner',defaults),defaults);
  database.close();database=new Database({path});assert.deepEqual(new PresentationSelection(database).readMouthSettings('owner'),defaults);
 }finally{database.close();rmSync(root,{recursive:true,force:true});}
});

test('authenticated admin saves and resets lip-sync settings; independent sign-in reads persisted values; non-admin edits and bad CSRF are refused',async()=>{
 const root=mkdtempSync(join(tmpdir(),'mouth-settings-http-')),config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'test.sqlite'),artifactDirectory:join(root,'artifacts')};
 const installerToken=secret(),password=secret(),options={config,localAuth:{stateDirectory:join(root,'auth'),installerToken}};let app=createLifestreamServer(options);
 try{
  await app.start();let base='http://127.0.0.1:'+app.address().port;
  const request=(path:string,body?:unknown,headers:Record<string,string>={})=>fetch(base+path,{method:body===undefined?'GET':'POST',headers:{origin:base,'content-type':'application/json',...headers},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const setup=await request('/api/auth/v1/setup',{username:'mouth-owner',password,installerToken});assert.equal(setup.status,201);
  const headersFor=async(response:Response)=>{const body=await response.json();return {cookie:response.headers.get('set-cookie')!.split(';')[0]!,'x-lifestream-csrf':body.session?.csrfToken??body.csrfToken};};
  const owner=await headersFor(setup),read=async(path=mouth,headers=owner)=>{const response=await request(path,undefined,headers);assert.equal(response.status,200);return response.json();};
  assert.deepEqual((await read(route)).mouthSettings,defaults);
  assert.equal((await request(mouth,custom,{...owner,'x-lifestream-csrf':'wrong'})).status,403);
  for(const value of [{...custom,maxOpen:1.01},{...custom,attackMs:9},{...custom,releaseMs:501},{...custom,attackMs:'75'},{...custom,unexpected:true}])assert.equal((await request(mouth,value,owner)).status,422);
  const saved=await request(mouth,custom,owner);assert.equal(saved.status,200);assert.deepEqual((await saved.json()).mouthSettings,custom);
  assert.deepEqual((await read(route)).mouthSettings,custom);
  const second=await request('/api/auth/v1/sign-in',{username:'mouth-owner',password});assert.equal(second.status,200);const secondOwner=await headersFor(second);assert.deepEqual((await read(mouth,secondOwner)).mouthSettings,custom);
  const otherPassword=secret(),created=await request('/api/auth/v1/accounts',{username:'mouth-non-admin',password:otherPassword},owner);assert.equal(created.status,201);
  const signIn=await request('/api/auth/v1/sign-in',{username:'mouth-non-admin',password:otherPassword});assert.equal(signIn.status,200);const other=await headersFor(signIn);
  assert.equal((await request(mouth,custom,other)).status,403);assert.deepEqual((await read(mouth,other)).mouthSettings,defaults);assert.equal((await read(mouth,other)).canEditMouthSettings,false);
  const restart=async()=>{await app.shutdown();app=createLifestreamServer(options);await app.start();base='http://127.0.0.1:'+app.address().port;const response=await request('/api/auth/v1/sign-in',{username:'mouth-owner',password});assert.equal(response.status,200);return headersFor(response);};
  const restarted=await restart();assert.deepEqual((await read(mouth,restarted)).mouthSettings,custom);
  const reset=await request(mouth,defaults,restarted);assert.equal(reset.status,200);assert.deepEqual((await reset.json()).mouthSettings,defaults);
  assert.deepEqual((await read(mouth,await restart())).mouthSettings,defaults);
 }finally{await app.shutdown();rmSync(root,{recursive:true,force:true});}
});
