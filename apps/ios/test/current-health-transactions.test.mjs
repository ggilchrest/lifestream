// Native probes against today's matching HTTP and SQLite implementation.
// The retained release joins still require their own pinned environment.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {copyFile,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import test from 'node:test';
import {compileCurrentContext,encode,runCurrentStage} from './fixtures/matched-context.mjs';
import {healthTransactions,pinnedData} from './fixtures/matched-health.mjs';

const options={timeout:900000,skip:process.platform==='darwin'?false:'macOS Foundation required'};
const sleep='SleepSegment',pulse='heartRate';

test('optional synthetic captures are selected by content and never overwritten',async t=>{
 const work=await mkdtemp(join(tmpdir(),'matched-probe-check-'));
 t.after(()=>rm(work,{recursive:true,force:true}));
 const input=join(work,'source'),out=join(work,'out');
 const contents='{"synthetic":true}';
 const hash=createHash('sha256').update(contents).digest('hex');
 await writeFile(input,contents);
 await assert.rejects(pinnedData(input,'0'.repeat(64),out),/Wrong synthetic fixture/);
 await assert.rejects(pinnedData(work,hash,out),/small regular file/);
 await pinnedData(input,hash,out);
 await assert.rejects(pinnedData(input,hash,out),{code:'EEXIST'});
 assert.equal(await readFile(input,'utf8'),contents);
 assert.equal(await readFile(out,'utf8'),contents);
});

test('current remote Health setup recovers each original exactly once after loss or withdrawal',options,async t=>{
 const h=await healthTransactions(t,'remote-control');
 const {stage,open,reopen,path}=h;
 await open();
 for(const name of ['review-only','configured-calendar','unconfirmed-apply','wrong-review',
  'invalid-choice','invalid-extra','no-original','close','protected-unavailable','file-unavailable',
  'file-reentry','write-before','write-after','cancel-staged'])await stage(name);
 const absent=join(h.work,'without-resources');
 await mkdir(absent);
 const program=join(absent,'probe');
 await copyFile(h.binary,program);
 await stage('missing-bundle','missing',{program});
 await reopen();
 await stage('recover-never-sent','cancel-staged');
 const key='setup';
 await stage('enroll-hidden',key,{actions:['enroll'],hidden:1});
 await reopen();
 await stage('wrong-pin',key);
 await stage('recover-enroll',key);
 await stage('bind-new',key,{actions:['bindSource']});
 await reopen();
 await stage('recover-bind',key);
 await stage('configure',key,{actions:['configure']});
 await reopen();
 await stage('recover-publish-withdraw',key);
 await stage('recover-configure',key);
 const settled=await readFile(path(key));
 await stage('recover-again',key);
 assert.ok((await readFile(path(key))).equals(settled),'Repeated recovery rewrote an unchanged receipt');
 if(h.storage)await stage('codec',key);
 if(h.wire)await stage('wire',key);
 for(const [name,data] of [['corrupt-file',{unexpected:'unreadable'}],['raw-legacy',{version:99,raw:'unsupported'}]]){
  await writeFile(path(name),JSON.stringify(data));
  await stage(name);
 }
 await stage('disabled');
 for(const name of ['late-control','never-control',...(h.storage?['nonempty-other-domains']:[])]){
  await open();
  await stage(name,name,{actions:['enroll']});
  await reopen();
  await stage('recover-'+name,name);
 }
 await h.finish();
});

test('existing Health setup refuses stale or out-of-scope bindings and preserves saved pauses across restart',options,async t=>{
 const h=await healthTransactions(t,'existing-source');
 const {stage,path}=h;
 const categories=[sleep,pulse,'restingHeartRate','respiratoryRate','hrvSDNN'];
 await h.open(categories);
 await stage('denied-policy');
 for(const category of categories)await h.grant(category);
 for(const name of ['configured-calendar','protected-unavailable','file-unavailable','protected-read-loss',
  'missing-resources','invalid-category','duplicate-category','invalid-range','noncanonical-range',
  'wrong-revision','wrong-context','wrong-endpoint','wrong-source','wrong-enrollment','file-reentry',
  'confirm-missing','factory-reentry','write-before','write-after','manual-sync','temporary-withdraw',
  'authority-withdraw','permission-late'])await stage(name);
 if(h.storage)await stage('nonempty-other-domains');
 await stage('new-local','saved');
 await h.reopen();
 await stage('confirm-saved','saved');
 await copyFile(path('saved'),path('duplicate-local'));
 await stage('duplicate-local');
 await stage('pause-local','paused');
 await h.reopen();
 await stage('confirm-paused','paused');
 await writeFile(path('corrupt-file'),'{"unexpected":"unreadable"}');
 await stage('corrupt-file');
 // Reserve a decision in a separate native process. A pending operation
 // must remain unavailable to the existing-source setup, even after restart.
 const prior=await compileCurrentContext(t,'native-health-source-consent');
 const lost=await runCurrentStage({binary:prior.binary,state:path('pending'),opened:h.opened,
  stage:'hidden-request',ask:h.server.ask,
  environment:{HEALTH_SELECTED_SOURCE:encode(h.selected),HEALTH_SELECTED_CATEGORY:sleep}});
 assert.equal(lost.hidden,1);
 await h.reopen();
 await stage('durable-pending','pending');
 await stage('disabled');
 await h.finish();
});

test('configured Health edits require a separate local review, fresh source grants and a durable save',options,async t=>{
 const h=await healthTransactions(t,'configured-settings');
 for(const name of ['roundtrip','two-remote-edits','local-pause','active-drain','never-query','withheld',
  'revoked-before-local-confirm','unconfirmed-local','wrong-local-review','context-change',
  'local-revision-changed','local-pause-changed','local-types-changed','local-write-before',
  'local-write-after','local-write-withdraw','local-write-reentry','configured-calendar','protected-entry',
  'permission-late','permission-never','close-retained','use-only','category-narrow','server-paused',
  'server-disconnected','zero-categories','hidden-configure','local-policy-hidden','local-rebind-changed',
  'local-source-changed','disabled',...(h.storage?['nonempty-domains']:[])]){
  const categories=name==='category-narrow'?[sleep,pulse]:[sleep];
  await h.open(categories);
  for(const category of categories)await h.grant(category);
  await h.stage(name);
 }
 await h.finish();
});

test('Health observation commits locally before delivery and respects stop, revoke and write failure',options,async t=>{
 const h=await healthTransactions(t,'observation');
 const noRecords=new Set(['inert','unsupported','never','stop-never','finish-withdraw','no-setup','empty',
  'policy-denied','protected','session-never','revoked-queued','write-before','write-after','entry-stop','entry-withdraw',
  'submit-withdraw','settings-never','pause-never','disabled']);
 for(const name of ['basic','inert','unsupported','never','late','stop-never','finish-withdraw','duplicate',
  'foreground','background','no-setup','empty','empty-rearm','synchronous','policy-denied','protected',
  'session-never','revoked-queued','auth-never','network-never','write-before','write-after','more','entry-stop','entry-withdraw',
  'prepare-reentry','submit-withdraw','manual-stop','manual-overlap','settings-never','pause-never',
  'stale-anchor','narrowed-query','finish-pause','commit-read-stop','commit-read-positive',
  'commit-write-stop','independent-fence-stop','disabled',...(h.storage?['nonempty-domains']:[])]){
  await h.open([sleep]);
  await h.grant(sleep);
  const records=noRecords.has(name)?0:['basic','synchronous','auth-never','network-never','nonempty-domains'].includes(name)?1:undefined;
  await h.stage(name,name,{records});
  if(['basic','session-never','network-never','auth-never','policy-denied','revoked-queued'].includes(name))await h.reopen();
  if(name==='revoked-queued'){
   const host=h.server.host;
   const consent=await host.consent('inspect',host.consentScope(h.selected,'transmission'));
   assert.equal(consent.consentState,'revoked');
   assert.equal(host.checkpoint().records,0);
  }
 }
 await h.finish();
});
