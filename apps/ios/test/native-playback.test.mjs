import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,copyFile,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';

test('NativeVoice both clocks use guarded shared conversion; no raw AVFAudio conversion remains',async()=>{
 const source=await readFile(new URL('../ios/App/CapApp-SPM/Sources/CapApp-SPM/NativeVoice.swift',import.meta.url),'utf8');
 assert.match(source,/PlaybackRenderClock\.sample\(player:node,maximumSamples:Int64\(entry\.buffer\.frameLength\)\)/);
 assert.match(source,/PlaybackRenderClock\.sample\(player:player,maximumSamples:Int64\(reply\.totalSamples\)\)/);
 assert.doesNotMatch(source,/\.playerTime\(forNodeTime:/);
});
test('NativeVoice retires admission on readiness and cue node at actual answer start; existing manifest bounds clock',async()=>{
 const source=await readFile(new URL('../ios/App/CapApp-SPM/Sources/CapApp-SPM/NativeVoice.swift',import.meta.url),'utf8');
 assert.match(source,/reason=="lookupSettled" \|\| reason=="answerReady"/);
 assert.match(source,/text\.count<=16000\{closeCueEligibility\(trace:trace,wire:nil\)/);
 assert.match(source,/if first\{closeCueEligibility\(trace:trace,wire:nil\)/);
 const start=source.slice(source.indexOf('private func applyPlayback'),source.indexOf('private func armPlaybackDeadline'));
 assert.match(start,/retireCue\(publishState:false\)[\s\S]*?player\.play\(\)/);
 assert.doesNotMatch(start,/player\.stop\(/);
 assert.match(source,/manifestSentMs=ProcessInfo\.processInfo\.systemUptime\*1000\s+fetch\("",100000\)/);
 assert.match(source,/manifestReceivedMs=ProcessInfo\.processInfo\.systemUptime\*1000/);
 assert.match(source,/RouteDelayEstimateKind.*not acoustic measurement/);
});
test('AVAudioEngine offline waveform continuity, paused startup, cancellation and resampling; device completion not exercised',{skip:process.platform!=='darwin'},async()=>{
 const root=new URL('../',import.meta.url),directory=await mkdtemp(join(tmpdir(),'ls-ios-playback-'));
 try{
  await copyFile(new URL('test/playback-render-probe.swift',root),join(directory,'main.swift'));
  const sources=['VoiceProtocol.swift','PlaybackPCM.swift','PlaybackBuffer.swift','PlaybackRenderClock.swift'].map(name=>fileURLToPath(new URL(`native/Sources/AssistantCore/${name}`,root)));
  const built=spawnSync('swiftc',[...sources,join(directory,'main.swift'),'-o',join(directory,'probe')],{encoding:'utf8',timeout:60000});
  assert.equal(built.status,0,built.stderr);
  const run=spawnSync(join(directory,'probe'),[],{encoding:'utf8',timeout:15000});
  assert.equal(run.status,0,run.stderr);const result=JSON.parse(run.stdout);
  assert.equal(result.nativePlayback,'pass');assert.equal(result.acknowledgmentPreemption,true);assert.equal(result.preRenderClockRetirement,true);assert.equal(result.answerPrebufferPreemption,true);assert.equal(result.physicalMicrophone,false);assert.equal(result.physicalOutput,false);
  assert.equal(result.scope,'offline waveform only; device dataPlayedBack completion not exercised');
  assert.equal(result.sourceRate,48000);assert.deepEqual(result.renderRates,[48000,16000]);assert.equal(result.exactPCMFrames,7853);
  assert.ok(Math.abs(result.resampledRMS-0.25/Math.sqrt(2))<0.003);assert.ok(Math.abs(result.positiveCrossings-800)<=1);
 }finally{await rm(directory,{recursive:true,force:true});}
});
