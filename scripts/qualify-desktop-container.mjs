import {readFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {workspaceRecord} from '../packages/contracts/dist/desktop-workspace.js';
import {admitUnifiedDesktopConsumer} from '../packages/contracts/dist/unified-desktop-contracts.js';

const sha=/^sha256:[0-9a-f]{64}$/;
const all=['container','guard','display','source','bridge','saveStorage'];
const reason=(admitted,code)=>admitted?[]:[code];
export function qualifyHeader(profile,binding,lock){
 const d=profile?.display,s=profile?.stream,l=profile?.limits;
 return [
  ...reason(profile?.schemaVersion==='1.0.0'&&profile.selectionMode==='explicit'&&profile.platform==='linux/amd64'&&
   profile.operatingSystem?.startsWith('Ubuntu ')&&profile.libc?.startsWith('glibc '),'unsupportedPlatform'),
  ...reason([profile?.baseImage,profile?.nodeImage].every(name=>typeof name==='string'&&name.split('@').length===2&&
   sha.test(name.split('@')[1]))&&/^[a-f0-9]{64}$/.test(profile?.nodeExecutableSha256),'unverifiedImage'),
  ...reason(['selkies','xfwm','pulseAudio','chromium','playwright','gtk','node','guard','editor'].every(k=>
    /^\d+\.\d+([.]\d+)*$/.test(profile?.versions?.[k])),'unverifiedAdapter'),
  ...reason(profile?.network==='none'&&d?.backend==='Xvfb'&&d.isolatedPerSurface&&d.width===1024&&d.height===720&&d.framesPerSecond===30,
   'unqualifiedDisplay'),
  ...reason(s?.transport==='wss'&&s.upstream==='privateUnixSocket'&&s.input==='guardOnly'&&s.nativeClient==='selkies-core.js'&&
   ['nativeInput','recording','clipboard','fileTransfer'].every(key=>s[key]===false),'unexpectedInputOrMedia'),
  ...reason(l?.gpu===false&&l.controllersPerGroup===1&&l.guardLeaseMs===3000&&l.heartbeatMs===1000&&
   ['workspaces','cpuPerWorkspace','memoryMiB','shmMiB','quotaMiB','processes','maxDisplays','holdMs','queuedInput']
    .every(k=>Number.isSafeInteger(l[k])&&l[k]>0)&&l.holdMs<=3000&&l.queuedInput<=16,'invalidLimits'),
  ...reason(workspaceRecord('WorkspaceBinding',binding),'invalidBinding'),
  ...reason(['desktop-session','desktop-workspace'].every(name=>admitUnifiedDesktopConsumer(name,lock?.[name]).valid),'contractMismatch')
 ];
}
export function availability(binding,snapshot){
 if(!workspaceRecord('WorkspaceBinding',binding)||!workspaceRecord('HostSnapshot',snapshot)||
    snapshot.resourceGroupId!==binding.resourceGroupId||snapshot.surfaces.length!==binding.surfaces.length)return [];
 const guard=all.every(key=>snapshot.health[key]==='ready')&&!snapshot.recoveryRequired;
 return binding.surfaces.map(grant=>{
  const live=snapshot.surfaces.find(row=>row.surfaceId===grant.surfaceId&&row.kind===grant.kind&&row.sourceBindingId===grant.sourceBindingId);
  const source=!!live&&live.isolated&&live.ready&&live.width===1024&&live.height===720;
  const view=!!(source&&grant.view&&live.streamReady&&snapshot.health.stream==='ready');
  const control=!!(guard&&view&&grant.control&&live.adapterReady);
  return {kind:grant.kind,view,control,audio:!!(view&&grant.audio&&live.audioReady&&snapshot.health.audio==='ready'),
   automation:!!(source&&guard&&grant.assistant&&live.adapterReady)};
 });
}
export function measure(samples){
 const fail=reason=>({qualified:false,reason});
 if(!samples||!Array.isArray(samples.inputToDisplayMs)||samples.inputToDisplayMs.length<200||
    !Array.isArray(samples.frameAgeMs)||samples.frameAgeMs.length<200||
    !['synchronizedCaptureAndDisplay','measuredOffset'].includes(samples.clock)||samples.clock==='measuredOffset'&&!Number.isFinite(samples.offsetMs)||!Number.isFinite(samples.durationMs)||samples.durationMs<600000||
    samples.speechWithinBudget!==true||samples.hardware!=='ubuntu-x86-64'||samples.network!=='stableLan'||samples.realAudio!==true||samples.realDisplay!==true||
    !Number.isFinite(samples.audioSkewMs)||!['motionFps','maxAudioGapMs'].every(k=>Number.isFinite(samples[k])&&samples[k]>=0))return fail('missingPhysicalEvidence');
 const p95=values=>values.every(n=>Number.isFinite(n)&&n>=0)?values.slice().sort((a,b)=>a-b)[Math.ceil(.95*values.length)-1]:Infinity;
 const input=p95(samples.inputToDisplayMs),age=p95(samples.frameAgeMs);
 const qualified=input<=150&&age<=250&&samples.motionFps>=25&&samples.maxAudioGapMs<=250&&Math.abs(samples.audioSkewMs)<=100;
 return {qualified,inputP95Ms:input,frameAgeP95Ms:age,reason:qualified?null:'performanceBudget'};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [profile,binding,lock]=await Promise.all(process.argv.slice(2,5).map(async p=>JSON.parse(await readFile(p,'utf8'))));
 const errors=qualifyHeader(profile,binding,lock);
 console.log(JSON.stringify({binding:errors.length?'withheld':'compatible',errors,liveAcceptance:false}));
 if(errors.length)process.exitCode=1;
}
