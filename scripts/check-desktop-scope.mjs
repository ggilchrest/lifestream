// Read-only scope check. A compatible contract or fixture never marks a
// deployment, platform, physical device or human decision as accepted.
import {strict as assert} from 'node:assert';
import {readFileSync, readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {join} from 'node:path';

const root=fileURLToPath(new URL('../',import.meta.url));
const read=file=>readFileSync(join(root,file),'utf8');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const dependencies=new Map([
  [95,[]],[96,[95]],[97,[96]],[98,[96]],[99,[96]],[100,[95,99]],
  [101,[95]],[102,[96,100,101]],[103,[97,98,99,100,102]]
]);
const name=n=>'LS-S'+String(n).padStart(3,'0');
export function readyForDevelopment(completed) {
  return [...dependencies].filter(([slice,prerequisites])=>
    !completed.has(slice) && prerequisites.every(p=>completed.has(p))
  ).map(([id])=>id);
}
export function checkOwnerInventory(definitions) {
  const owners=new Map();
  for(const [file,text] of definitions){
    for(const match of text.matchAll(/\bCREATE TABLE (?:IF NOT EXISTS )?(desktop_sessions|effective_subject_contexts|conversation_catalog|administration_audit)\s*\(/gi)){
      const table=match[1].toLowerCase();
      assert(!owners.has(table),'duplicate store owner for '+table);
      owners.set(table,file);
    }
  }
  assert.equal(owners.size,4,'missing canonical store definition');
  return Object.fromEntries(owners);
}
export function desktopClaimAllowed(slice,evidence) {
  if(!dependencies.has(slice)||!evidence?.softwareVerified)return false;
  if([98,101,102,103].includes(slice)&&!evidence.hostVerified)return false;
  if([98,102,103].includes(slice)&&!evidence.liveControlVerified)return false;
  if(slice===103&&(!evidence.platformMatrix||!evidence.humanDecision))return false;
  return true;
}
export function checkDesktopScope({packets=false}={}) {
  const checkpoint=read('implementation/checkpoint.json');
  const all=base=>readdirSync(join(root,base),{recursive:true}).filter(p=>/\.(?:ts|sql)$/.test(p)).map(p=>base+'/'+p);
  const files=[...all('packages/storage-sqlite/src'),...all('apps/server/src')];
  const owners=checkOwnerInventory(files.map(file=>[file,read(file)]));
  assert.throws(()=>checkOwnerInventory([...Object.values(owners),owners.desktop_sessions].map(f=>[f,read(f)])),/duplicate/);
  const completed=new Set([95]);
  assert.deepEqual(readyForDevelopment(completed),[96,101]);
  // A missing host or untested physical renderer leaves independent lanes open.
  assert.deepEqual(readyForDevelopment(new Set([95,96])),[97,98,99,101]);
  const withoutActivity=new Set([95,96,97,99,100,101]);
  assert.deepEqual(readyForDevelopment(withoutActivity),[98,102]);
  withoutActivity.add(102);
  assert.deepEqual(readyForDevelopment(withoutActivity),[98]);
  assert(!desktopClaimAllowed(98,{softwareVerified:true}));
  assert(!desktopClaimAllowed(103,{softwareVerified:true,hostVerified:true,liveControlVerified:true,platformMatrix:true}));
  if(packets) {
    const seen=new Set();
    for(const [id,parents] of dependencies){
      const p=JSON.parse(read('.private/roadmap/packets/'+name(id)+'.json'));
      assert.equal(p.slice,name(id));
      assert.deepEqual([...p.prerequisites].sort(),parents.map(name).sort());
      for(const item of p.acceptanceCaseIds){
        assert(!seen.has(item),'duplicate acceptance owner '+item);
        seen.add(item);
      }
    }
    assert.equal(seen.size,38);
  }
  execFileSync(process.execPath,['scripts/generate-unified-desktop-contracts.mjs','--check'],{cwd:root});
  assert.equal(read('implementation/checkpoint.json'),checkpoint);
  return {checkpointDigest:sha(checkpoint),owners,
    dependencies:Object.fromEntries([...dependencies].map(([id,list])=>[name(id),list.map(name)])),
    packetGraphChecked:packets,releaseAuthorization:false,liveClaims:[],
    pendingIndependent:['LS-TEST-084','LS-S098 hosted activity','LS-S103 platform and human qualification']};
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url){
  assert(process.argv.slice(2).every(v=>v==='--packets'));
  console.log(JSON.stringify(checkDesktopScope({packets:process.argv.includes('--packets')}),null,2));
}
