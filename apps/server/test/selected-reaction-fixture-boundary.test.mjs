// Synthetic local compositions only. Refusals must precede owner construction.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {randomUUID,createHash} from 'node:crypto';
import {mkdtempSync,readdirSync,readFileSync,writeFileSync,statSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {loadProfile} from '../dist/config/loader.js';
import {createLifestreamServer} from '../dist/index.js';
import {preflightFirstReactionAdmission,assertFirstReactionAdmissionCurrent} from '../dist/admin/reaction-first-admission.js';
import {loadMigrations,loadMessageReactionMigrations} from '@lifestream/storage-sqlite';

const cutover=/selected_reaction_first_admission_requires_verified_cutover/;
const custody=/selected_reaction_first_admission_requires_local_custody/;
const combined={mobileSchemaPlan:'calendar-consent/1',personalLists:true,groundedResearch:{library:true,topics:[],allowedOrigins:[],rights:{policyRef:'synthetic-only',licenseUrl:'https://example.invalid/license',use:'passages',retain:'passages'},read:async()=>{throw Error('Unexpected research read');}},messageReactionSchemaPlan:'message-reactions-combined/1'};
const variants=[['basic97',{messageReactionSchemaPlan:'message-reactions/1'}],['combined97',combined],['combined98',{...combined,discoverySchemaPlan:'assistant-discovery-combined/1'}]];
const retention={mode:'localUserConsent',retention:'untilDeletion',journalInitialization:'initializeEmpty'};
function setup(t){
 const root=mkdtempSync(join(tmpdir(),'selected-fixture-boundary-')),mask=process.umask(0o077);
 t.after(()=>{process.umask(mask);rmSync(root,{recursive:true,force:true});});
 const config=loadProfile('test');config.authority.authentication='local-password';config.storage={databasePath:join(root,'state.sqlite'),artifactDirectory:join(root,'artifacts')};
 const opts={config,localAuth:{stateDirectory:join(root,'auth'),installerToken:randomUUID()},historyRetention:retention,historyStateRoot:root};
 return {root,opts};
}
function inventory(root){return readdirSync(root).sort().flatMap(name=>{const p=join(root,name);return statSync(p).isDirectory()?[name+'/',...inventory(p).map(x=>name+'/'+x)]:[name+':'+createHash('sha256').update(readFileSync(p)).digest('hex')];});}
async function refuse(root,opts,expected){
 const before=inventory(root);let app,error;try{app=createLifestreamServer(opts);}catch(e){error=e;}finally{if(app)await app.shutdown();}
 assert.match(error?.message??'CONSTRUCTED',expected);assert.deepEqual(inventory(root),before);
}
function preflightOptions(opts){return {path:opts.config.storage.databasePath,plan:loadMessageReactionMigrations(loadMigrations()),profile:opts.config.profile,authentication:opts.config.authority.authentication,authDirectory:opts.localAuth.stateDirectory,stateRoot:opts.historyStateRoot,retention,syntheticAllowed:false};}
test('fresh direct preflight refuses non-test and false synthetic boundary before path inspection',t=>{
 const {root,opts}=setup(t),base=preflightOptions(opts);assert.throws(()=>preflightFirstReactionAdmission({...base,profile:'mac-local'}),cutover);assert.throws(()=>preflightFirstReactionAdmission(base),cutover);
 // An invalid path must not take precedence over fixture admission.
 assert.throws(()=>preflightFirstReactionAdmission({...base,path:root}),cutover);assert.deepEqual(inventory(root),[]);
 const valid={...base,syntheticAllowed:true},proof=preflightFirstReactionAdmission(valid);assert.equal(proof.kind,'fresh');
 const db=new DatabaseSync(':memory:');try{assert.doesNotThrow(()=>assertFirstReactionAdmissionCurrent(db,valid,proof));assert.throws(()=>assertFirstReactionAdmissionCurrent(db,base,proof),cutover);}finally{db.close();}
});
for(const [label,plan] of variants){
 test(`fresh ${label} non-test fixture bindings refused before writes`,async t=>{const {root,opts}=setup(t);opts.config.profile='mac-local';await refuse(root,{...opts,...plan},label==='combined98'?/discovery_schema_plan_not_selected/:cutover);});
 test(`fresh ${label} empty database and test-label nonfixture or secret reference refused`,async t=>{
  const {root,opts}=setup(t);writeFileSync(opts.config.storage.databasePath,'');
  const nonfixture=structuredClone(opts.config);nonfixture.providers.inference='fictional-not-fixture';await refuse(root,{...opts,...plan,config:nonfixture},cutover);
  const secret=structuredClone(opts.config);secret.secretRefs={fictional:{kind:'env',name:'SYNTHETIC_NEVER_READ_SECRET'}};await refuse(root,{...opts,...plan,config:secret},cutover);
  const nonTest=structuredClone(opts.config);nonTest.profile='local-dev';await refuse(root,{...opts,...plan,config:nonTest},label==='combined98'?/discovery_schema_plan_not_selected/:cutover);
 });
 test(`fresh ${label} requires local-password custody and loopback`,async t=>{
  const {root,opts}=setup(t);const expected=label==='combined98'?/discovery_schema_plan_not_selected/:custody;
  await refuse(root,{...opts,...plan,host:'0.0.0.0'},expected);await refuse(root,{...opts,...plan,localAuth:undefined},expected);const config=structuredClone(opts.config);config.authority.authentication='fixture';await refuse(root,{...opts,...plan,config},expected);
 });
 test(`valid ${label} fixture reopen and closed selected invalid reopen remain write-free`,async t=>{
  const {root,opts}=setup(t),selected={...opts,...plan};const app=createLifestreamServer(selected);await app.shutdown();
  const before=inventory(root);assert.throws(()=>preflightFirstReactionAdmission(preflightOptions(opts)),cutover);assert.deepEqual(inventory(root),before);
  const config=structuredClone(opts.config);config.profile='local-dev';await refuse(root,{...selected,config},label==='combined98'?/discovery_schema_plan_not_selected/:cutover);
  const nonfixture=structuredClone(opts.config);nonfixture.providers.inference='fictional-not-fixture';await refuse(root,{...selected,config:nonfixture},cutover);
  const secret=structuredClone(opts.config);secret.secretRefs={fictional:{kind:'env',name:'SYNTHETIC_NEVER_READ_SECRET'}};await refuse(root,{...selected,config:secret},cutover);
  const reopened=createLifestreamServer(selected);try{assert.equal(reopened.database.connection.prepare('SELECT max(id) n FROM schema_migrations').get().n,label==='combined98'?98:97);}finally{await reopened.shutdown();}
 });
}
test('ambient selected basic97 and combined97 obey blanket gate',async t=>{
 const {root,opts}=setup(t),key='LIFESTREAM_MESSAGE_REACTION_SCHEMA_PLAN',old=process.env[key];opts.config.profile='local-dev';
 try{process.env[key]='message-reactions/1';await refuse(root,opts,cutover);process.env[key]='message-reactions-combined/1';const {messageReactionSchemaPlan:_,...rest}=combined;await refuse(root,{...opts,...rest},cutover);}finally{if(old===undefined)delete process.env[key];else process.env[key]=old;}
});
test('closed predecessor96 rejects invalid fixture configuration without changing database or custody',async t=>{
 const {root,opts}=setup(t),{messageReactionSchemaPlan:_,...prior}=combined;const app=createLifestreamServer({...opts,...prior});await app.shutdown();
 const config=structuredClone(opts.config);config.profile='local-dev';await refuse(root,{...opts,...combined,config},cutover);
 const nonfixture=structuredClone(opts.config);nonfixture.providers.inference='fictional-not-fixture';await refuse(root,{...opts,...combined,config:nonfixture},cutover);
 const secret=structuredClone(opts.config);secret.secretRefs={fictional:{kind:'env',name:'SYNTHETIC_NEVER_READ_SECRET'}};await refuse(root,{...opts,...combined,config:secret},cutover);
 const upgraded=createLifestreamServer({...opts,...combined});try{assert.equal(upgraded.database.connection.prepare('SELECT max(id) n FROM schema_migrations').get().n,97);}finally{await upgraded.shutdown();}
});
