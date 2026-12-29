import {createHash} from 'node:crypto';
import {recoveryBarrier} from '../apps/server/src/admin/recovery-hold.ts';
import {snapshotCandidate,restoreCandidate,exportRecoverySafety,currentRecoveryDigest} from '../apps/server/src/admin/candidate-snapshot.ts';

// No implicit plan discovery. A protected generation always requires the
// current independent safety folder and the matching delivery record.
const [operation,...args]=process.argv.slice(2),values={};
const fields={
 snapshot:['candidate','packages','destination','restore-plan','paired'],
 restore:['snapshot','current-safety','destination','restore-plan','paired','current-operations'],
 safety:['candidate','destination'],
 hold:['candidate','job'],release:['candidate','job'],boundary:['candidate'],current:['candidate']
};
if(!Object.hasOwn(fields,operation))throw Error('Use snapshot, safety or restore with a new destination');
for(let i=0;i<args.length;i+=2){
 const raw=args[i],name=raw.slice(2),key=name.replace(/-([a-z])/g,(_,c)=>c.toUpperCase());
 if(!raw.startsWith('--')||!fields[operation].includes(name)||!args[i+1]||Object.hasOwn(values,key))
  throw Error('Invalid recovery argument');
 if(name==='paired'){
  if(args[i+1]!=='true')throw Error('Invalid paired selection');
  values.paired=true;
 }else values[key]=args[i+1];
}
for(const name of fields[operation]){
 if(['paired','current-operations','restore-plan'].includes(name))continue;
 if(!values[name.replace(/-([a-z])/g,(_,c)=>c.toUpperCase())])throw Error('Missing required recovery input');
}
process.umask(0o077);
if(operation==='snapshot'){
 const result=await snapshotCandidate(values);
 console.log(JSON.stringify({schemaVersion:result.schemaVersion,kind:result.kind,snapshotId:result.snapshotId,createdAt:result.createdAt,
  safetyEpoch:result.safetyEpoch,packageCount:result.packageCount,restorePlan:result.restorePlan,
  ...(values.paired?{manifestSha256:createHash('sha256').update(JSON.stringify(result,null,2)+'\n').digest('hex')} :{}),
  migrationLedgerSha256:result.migrationLedgerSha256,fileCount:result.files.length,bytes:result.files.reduce((sum,f)=>sum+f.bytes,0)}));
}else if(operation==='safety')console.log(JSON.stringify(await exportRecoverySafety(values)));
else if(operation==='current')console.log(JSON.stringify(await currentRecoveryDigest(values.candidate)));
else if(operation==='restore')console.log(JSON.stringify(await restoreCandidate(values)));
else console.log(JSON.stringify(await recoveryBarrier(operation,values)));
