import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtemp,writeFile,mkdir,rm,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import * as THREE from 'three';
import {createPresentation,preparePresentation,releasePresentation} from '../../control-web/presentation-core.js';
import {releaseAppearancePlan,contextLossResultAccepted} from '../scripts/release-asset-probe.js';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const source=fileURLToPath(new URL('../../../',import.meta.url));
const script=fileURLToPath(new URL('../scripts/verify-release-assets.mjs',import.meta.url));
test('required adapter context-loss check is independent of catalog order and a final legacy item',()=>{
 const neutral={id:'neutral'},legacy={id:'legacy',manifest:{schemaVersion:'1.4.0'}},a={id:'adapter-a',manifest:{schemaVersion:'1.5.0'}},b={id:'adapter-b',manifest:{schemaVersion:'1.5.0'}};
 for(const packages of [[a,b,legacy],[legacy,b,a],[b,legacy,a]]){
  const plan=releaseAppearancePlan({neutral,packages});assert.equal(plan.transitionPairs.length,6);assert.ok(plan.transitionPairs.some(x=>x.from==='adapter-a'&&x.to==='adapter-b'));assert.ok(plan.transitionPairs.some(x=>x.from==='adapter-b'&&x.to==='adapter-a'));assert.equal(plan.contextLossAdapterId,'adapter-a');assert.equal(plan.appearanceIds.at(-1),'adapter-a');assert.equal(new Set(plan.appearanceIds).size,4);
 }
 assert.throws(()=>releaseAppearancePlan({neutral,packages:[a,a]}),/unique/);
});
test('context-loss result refuses skipped, failed and wrong-target checks; notApplicable requires no adapter',()=>{
 for(const result of [{status:'notRun'},{status:'notApplicable'},{status:'failed',id:'adapter-a'},{status:'passed',id:'adapter-b'}])assert.equal(contextLossResultAccepted('adapter-a',result),false);
 assert.equal(contextLossResultAccepted('adapter-a',{status:'passed',id:'adapter-a'}),true);
 const plan=releaseAppearancePlan({neutral:{id:'neutral'},packages:[{id:'legacy',manifest:{schemaVersion:'1.4.0'}}]});assert.equal(plan.contextLossAdapterId,null);assert.equal(contextLossResultAccepted(plan.contextLossAdapterId,{status:'notApplicable'}),true);assert.equal(contextLossResultAccepted(plan.contextLossAdapterId,{status:'notRun'}),false);
});
test('adapter body clips remain external while embedded mouth clips must be present exactly once',()=>{
 const manifest={schemaVersion:'1.5.0',animations:{idle:'external-idle',mouthAmplitude:'mouth'},animationLibrary:[{clip:'external-idle'}]};
 for(const count of [0,2]){
  const scene=new THREE.Group(),animations=Array.from({length:count},()=>new THREE.AnimationClip('mouth',1,[]));
  assert.throws(()=>createPresentation({scene,animations},manifest,{adapter:{}}),/missing or ambiguous/);
 }
 const clip=new THREE.AnimationClip('mouth',1,[]),value=createPresentation({scene:new THREE.Group(),animations:[clip]},manifest,{adapter:{}});
 assert.equal(value.mouthAction.getClip(),clip);assert.equal(value.playlist,undefined);releasePresentation(value);
});
for(const failing of [2,3])test(`reference/clip loader failure ${failing} refuses before adapter and releases every new asset`,async()=>{
 let disposed=0,adapterRequests=0,revoked=0;
 const bytes=[new Uint8Array([1]),new Uint8Array([2]),new Uint8Array([3]),new TextEncoder().encode('{"hairBones":[],"softBones":[]}')];
 const paths=['model.glb','reference.glb','clip.glb','physics.json'];
 const resources=paths.map((path,n)=>({path,bytes:bytes[n].length,sha256:sha(bytes[n]),mime:path.endsWith('.glb')?'model/gltf-binary':'application/json'}));
 const item={id:'sample',digest:'a'.repeat(64),manifest:{schemaVersion:'1.5.0',model:'model.glb',resources,animations:{idle:'external'},physics:{profileResource:'physics.json'},worldDelta:{referenceResource:'reference.glb',animations:[{resource:'clip.glb',clipName:'external',sourceAnimationId:'sample'}],rotationY:0}},trustedRuntime:{kind:'world-delta.v1',bytes:1,sha256:sha(new Uint8Array([0]))}};
 let oldDisposed=0;const oldRoot=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());oldRoot.geometry.addEventListener('dispose',()=>oldDisposed++);
 const previous={root:oldRoot};let current=previous;
 const originalRevoke=URL.revokeObjectURL;URL.revokeObjectURL=url=>{revoked++;originalRevoke(url);};
 try{
  await assert.rejects(preparePresentation(item,{retrieveResource:r=>bytes[paths.indexOf(r.path)],retrieveAdapter:()=>{adapterRequests++;throw Error('Adapter must not be entered.');},createLoader:manager=>({parseAsync:async data=>{const mesh=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());mesh.geometry.addEventListener('dispose',()=>disposed++);if(data[0]===failing)manager.onError('synthetic failed dependency');return {scene:mesh,animations:[]};}})}).then(candidate=>{current=candidate;}),/texture could not be loaded/);
  assert.equal(adapterRequests,0);assert.equal(disposed,3);assert.equal(revoked,4);assert.equal(current,previous);assert.equal(oldDisposed,0);
 }finally{URL.revokeObjectURL=originalRevoke;releasePresentation(previous);}
});
test('release continues across throwing independent disposers and repeated release does no more work',()=>{
 let geometry=0,adapter=0,mixer=0,revoked=0;const root=new THREE.Mesh(new THREE.BoxGeometry(),new THREE.MeshBasicMaterial());root.geometry.addEventListener('dispose',()=>geometry++);
 const value={root,adapter:{dispose(){adapter++;throw Error('synthetic adapter disposer');}},faceMotion:{reset(){throw Error('synthetic face disposer');}},mixer:{stopAllAction(){mixer++;},uncacheRoot(){}},urls:['blob:synthetic']};
 const original=URL.revokeObjectURL;URL.revokeObjectURL=()=>revoked++;
 try{releasePresentation(value);releasePresentation(value);assert.deepEqual({geometry,adapter,mixer,revoked},{geometry:1,adapter:1,mixer:1,revoked:1});}finally{URL.revokeObjectURL=original;}
});
for(const fault of ['neutral-catalog','missing-model','changed-model','stale-neutral-assets','self-comparison','undisclosed-package','missing-declaration','undeclared-version','incorrectly-marked-neutral'])test(`all-assets release gate refuses ${fault} before any browser starts`,async()=>{
 const root=await mkdtemp(join(tmpdir(),'ios-release-assets-')),pub=join(root,'public');await mkdir(pub);
 const data=Buffer.from('synthetic'),item={id:'sample',digest:'a'.repeat(64),manifest:{schemaVersion:'1.4.0',model:'model.glb',animations:{},resources:[{path:'model.glb',bytes:data.length,sha256:sha(data)}]}},catalog={schemaVersion:'1.0.0',neutral:{id:'neutral'},packages:[item]};
 try{
  if(fault==='stale-neutral-assets'||fault==='incorrectly-marked-neutral')catalog.packages=[];
  await writeFile(join(root,'required.json'),JSON.stringify(catalog));await writeFile(join(pub,'bundled-appearances.json'),JSON.stringify(fault==='neutral-catalog'?{...catalog,packages:[]}:catalog));
  const names=['chat-surface.js','constellation.js','constellation.svg','constellation-license.md','animation-playlist.js','presentation-runtime.js','presentation-transfer.js','presentation-core.js','presentation-mouth-settings.js','presentation-motion.js','presentation-speech.js','presentation-state.js','presentation-trusted-adapter.js','packages/runtime/src/embodiment/controller.ts'],shared=[];
  for(const path of names)shared.push({path,sha256:sha(await readFile(join(source,path.startsWith('packages/')?path:'apps/control-web/'+path)))});
  const flag=fault==='missing-declaration'?undefined:fault==='incorrectly-marked-neutral'||(fault!=='undisclosed-package'&&catalog.packages.length>0);
  await writeFile(join(pub,'shared-renderer-manifest.json'),JSON.stringify({
   schemaVersion:fault==='undeclared-version'?'2.0.0':'1.0.0',shared,privateAssetsIncluded:flag
  }));
  for(const path of ['constellation.svg','constellation-license.md'])await writeFile(join(pub,path),await readFile(join(source,'apps/control-web',path)));
  if(fault==='stale-neutral-assets'){
   await mkdir(join(pub,'appearances/previous'),{recursive:true});
   await writeFile(join(pub,'appearances/previous/model.glb'),data);
  }
  if(fault==='changed-model'){await mkdir(join(pub,'appearances/sample'),{recursive:true});await writeFile(join(pub,'appearances/sample/model.glb'),Buffer.alloc(data.length));}
  const run=spawnSync(process.execPath,[script,'--source',source,'--public',pub,'--expected-catalog',fault==='self-comparison'?join(pub,'bundled-appearances.json'):join(root,'required.json'),'--expected-audio',join(root,'required.wav'),'--output',join(root,'evidence'),'--dependencies',join(root,'node_modules')],{encoding:'utf8',timeout:10000});
  const reasons={'neutral-catalog':/Packaged catalog differs/,'missing-model':/ENOENT/,'stale-neutral-assets':/Unlisted file/,
   'self-comparison':/independent expected inputs/,'changed-model':/AssertionError/,'undeclared-version':/Unsupported renderer manifest/};
  assert.notEqual(run.status,0);assert.match(run.stderr,reasons[fault]??/Renderer manifest does not match the selected appearances/);
 }finally{await rm(root,{recursive:true,force:true});}
});

test('three original appearances exercise all six ordered swaps, authored framing, clips and adapter loss',{timeout:210000},async t=>{
 const {qualificationAppearances}=await import('./fixtures/qualification-appearances.mjs');
 const root=await mkdtemp(join(tmpdir(),'ios-rendered-gate-'));t.after(()=>rm(root,{recursive:true,force:true}));
 const audio=join(root,'expected.wav'),data=Buffer.alloc(44+96000);
 data.write('RIFF');data.writeUInt32LE(data.length-8,4);data.write('WAVEfmt ',8);data.writeUInt32LE(16,16);
 data.writeUInt16LE(1,20);data.writeUInt16LE(1,22);data.writeUInt32LE(48000,24);data.writeUInt32LE(96000,28);
 data.writeUInt16LE(2,32);data.writeUInt16LE(16,34);data.write('data',36);data.writeUInt32LE(96000,40);
 for(let i=0;i<48000;i++)data.writeInt16LE(Math.round(6000*Math.sin(2*Math.PI*330*i/48000)),44+i*2);
 await writeFile(audio,data);
 const {output,expected}=await qualificationAppearances(t,root,audio);
 const evidence=join(root,'evidence');
 const browser=process.env.IOS_RELEASE_BROWSER??(process.platform==='darwin'?'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome':null);
 const run=spawnSync(process.execPath,[script,'--source',source,'--public',output,
  '--expected-catalog',join(root,'required.json'),'--expected-audio',audio,'--output',evidence,
  '--dependencies',join(source,'apps/ios/node_modules'),...(browser?['--browser',browser]:[])],
  {encoding:'utf8',timeout:195000});
 assert.equal(run.status,0,run.stderr+run.stdout);
 const report=JSON.parse(await readFile(join(evidence,'RESULTS.json'),'utf8'));
 assert.equal(report.status,'passed');assert.equal(report.packagedAppMatchesRecompiledProduct,true);
 assert.equal(report.transitions.length,6);
 assert.deepEqual(report.transitions.map(({from,to})=>({from,to})),releaseAppearancePlan(expected).transitionPairs);
 assert.ok(report.transitions.every(x=>x.previousReleasedBeforeRetrieval&&x.visiblePixels>=100&&x.currentId===x.to));
 assert.deepEqual(report.blockedExternalRequests,[]);
 assert.equal(report.results.length,4);
 for(const item of report.results.filter(x=>x.id!=='neutral')){
  assert.deepEqual(item.declaredAnimationsTested,['Float']);assert.equal(item.mobileView,'authored');
 }
 assert.equal(report.contextLossCheck.id,'moving-sample');
 assert.equal(report.contextLossCheck.adapterCalls.dispose,1);
 assert.equal(report.contextLossCheck.controlsRefused,true);
});
