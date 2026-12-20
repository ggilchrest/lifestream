import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import {mkdtemp,rm,realpath} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createInterface} from 'node:readline';
import {setTimeout as delay} from 'node:timers/promises';
import {fileURLToPath} from 'node:url';
import test, {type TestContext} from 'node:test';
import {VoxCpmProvider} from '@lifestream/providers-voxcpm';
import {privateSpeechConnector} from '../src/composition/private-speech-channel.ts';
import {synthesizeAcknowledgment} from '../src/admin/acknowledgments.ts';
import {defaultVoiceSettings} from '../src/runtime/voice-settings.ts';

type Marker = {event:string;timeMs:number;transitionMs?:number;related?:string;id?:string;label?:string;name?:string;port?:number;reason?:string};

const options={skip:!process.env.LIFESTREAM_TEST_VOXCPM_PYTHON,timeout:30000};
async function sidecarFixture(t:TestContext,enableBackground=true){
  const fixture=fileURLToPath(new URL('../../../packages/providers-voxcpm/test/priority-sidecar-fixture.py',import.meta.url));
  if(enableBackground)assert.equal(process.platform,'linux','the private speech fixture requires Linux peer credentials');
  const root=await mkdtemp(join(await realpath(tmpdir()),'ack-priority-'));
  const endpoint=join(root,'speech.sock');
  const connect=enableBackground?privateSpeechConnector(endpoint):undefined;
  if(enableBackground)assert.ok(connect,'this opt-in fixture needs the Linux private connector');
  const child=spawn(process.env.LIFESTREAM_TEST_VOXCPM_PYTHON!,['-B',fixture,...(connect?[endpoint]:[])],{stdio:['pipe','pipe','inherit'],windowsHide:true});
  const exit=once(child,'exit');
  t.after(async()=>{
    child.stdin.end();
    const timer=setTimeout(()=>child.kill(),6000);
    try{await exit;}finally{clearTimeout(timer);await rm(root,{recursive:true,force:true});}
  });
  const markers:Marker[]=[];
  createInterface({input:child.stdout}).on('line',line=>markers.push(JSON.parse(line)));
  const wait=async(predicate:(marker:Marker)=>boolean,from=0)=>{
    const deadline=performance.now()+4000;
    while(performance.now()<deadline){
      const match=markers.slice(from).find(predicate);if(match)return match;
      assert.equal(child.exitCode,null);
      await delay(5);
    }
    assert.fail('Expected sidecar fixture event was not observed');
  };
  const command=async(name:string)=>{
    const from=markers.length;child.stdin.write(name+'\n');
    await wait(marker=>marker.event==='command'&&marker.name===name,from);
  };
  const {port}=await wait(marker=>marker.event==='ready');
  const diagnostics:{requestId:string;code:string}[]=[];
  const provider=new VoxCpmProvider({
    baseUrl:`http://127.0.0.1:${port}`,voiceBundleKey:'fixture-voice-design',voiceBundleRevision:1,
    runtimeRevision:'synthetic-sidecar',modelRevision:'synthetic-model',mappingRevision:'voxcpm2-map-3',
    ...(connect?{connectPrivateSpeech:connect}:{}),
    onDiagnostic:diagnostic=>diagnostics.push(diagnostic)
  });
  assert.equal(provider.sharedBackgroundPriority(),undefined);
  const voice={binding:'synthetic',current:()=>true,language:'en',settings:{...defaultVoiceSettings},voiceProfile:{voiceRef:'synthetic',revision:1}};
  const background=(text:string,signal=new AbortController().signal)=>synthesizeAcknowledgment(provider,text,voice,signal);
  const request=(text:string,remaining=5000)=>{
    const interactionId=randomUUID(),segmentId=randomUUID(),decisionId=randomUUID();
    return {text,contractVersion:'2.0.0' as const,segmentId,format:{encoding:'pcm_s16le' as const,sampleRateHz:48000 as const,channels:1 as const},voiceProfile:voice.voiceProfile,
      decision:{decisionId,revision:1},delivery:{interactionId,segmentId,decisionId,decisionRevision:1,deliveryMode:'neutral',pace:.5,energy:.5,urgency:'normal'},
      deadlineAt:new Date(Date.now()+remaining).toISOString()};
  };
  const foreground=async(text:string,remaining?:number)=>{
    const spec=request(text,remaining),events=[];
    for await(const event of provider.withoutAdmissionRetries().synthesize(spec))events.push(event);
    return events;
  };
  const wire=(spec:ReturnType<typeof request>,protocolVersion:string)=>({...spec,protocolVersion,
    requestId:`${spec.delivery.interactionId}:${spec.segmentId}`,interactionId:spec.delivery.interactionId,
    correlationId:spec.decision.decisionId,voiceBundleKey:'fixture-voice-design',voiceBundleRevision:1});
  const mark=(event:string,id:string|undefined)=>wait(marker=>marker.event===event&&marker.id===id);
  const entered=(label:string,from=0)=>wait(marker=>marker.event==='generate'&&marker.label===label,from);
  return {port,markers,wait,command,diagnostics,provider,request,wire,background,foreground,mark,entered};
}

test('sidecar gives foreground the next worker lease and attests background release',options,async t=>{
  const {port,markers,wait,command,diagnostics,provider,request,wire,background,foreground,mark,entered}=await sidecarFixture(t);

  const direct=await fetch(`http://127.0.0.1:${port}/v1/tts/synthesize`,{
    method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify(wire(request('Refused on ordinary HTTP.'),'voxcpm.acknowledgment.v1')),
  });
  const refused=(await direct.text()).trim().split('\n').map(line=>JSON.parse(line));
  assert.deepEqual(refused.map(event=>[event.kind,event.outcome]),[['terminal','unsupportedRequest']]);
  assert.equal(markers.some(marker=>marker.event==='job_enqueue'),false);

  const queuedController=new AbortController();
  const queuedDisconnect=assert.rejects(background('Disconnected queue.',queuedController.signal),/no longer current/);
  const abandoned=await wait(marker=>marker.event==='job_enqueue');
  queuedController.abort();await queuedDisconnect;await mark('background_withdrawn',abandoned.id);
  const withdrawn=assert.rejects(background('Queued acknowledgment.'),/did not complete/);
  const queued=await wait(marker=>marker.event==='job_enqueue'&&marker.id!==abandoned.id);
  const first=foreground('First foreground.');
  await withdrawn;
  await mark('background_withdrawn',queued.id);
  assert.ok(diagnostics.some(event=>event.requestId===queued.id&&event.code==='worker:withdrawn'));
  assert.equal(markers.some(marker=>marker.event==='generate'&&marker.id===queued.id),false);
  await command('worker');
  assert.deepEqual((await first).map(event=>event.kind),['preAudio','data','terminal']);

  const from=markers.length;
  await command('fence:held');
  const preempted=assert.rejects(background('Held acknowledgment.'),/did not complete/);
  const active=await entered('Held acknowledgment.',from);
  await mark('generation_held',active.id);
  const foregroundAfter=foreground('Foreground after cleanup.');
  const cancel=await mark('cancel',active.id);
  assert.equal(cancel.reason,'cancelled');
  const contender=await foreground('Excess foreground.');
  assert.equal(contender.at(-1)?.kind,'terminal');
  assert.equal((contender.at(-1) as {outcome:string}).outcome,'failed');
  await assert.rejects(background('Busy acknowledgment.'),/did not complete/);
  await command('advance');
  const beforeCleanup=await mark('cleanup_enter',active.id);
  assert.ok(beforeCleanup.timeMs>=cancel.timeMs);
  assert.equal(markers.some(marker=>marker.label==='Foreground after cleanup.'),false);
  assert.equal(diagnostics.some(event=>event.requestId===active.id&&event.code==='worker:released'),false);
  await command('cleanup');
  await mark('scope_completion_requested',active.id);
  const requested=await mark('background_cancel_requested',active.id);
  await delay(120);
  assert.equal(markers.some(marker=>marker.label==='Foreground after cleanup.'),false);
  assert.equal(diagnostics.some(event=>event.requestId===active.id&&event.code==='worker:released'),false);
  assert.equal(markers.some(marker=>marker.event==='background_worker_released'&&marker.id===active.id),false);
  await command('complete:'+active.id);
  await command('complete:'+active.id);
  await preempted;
  const afterCleanup=await mark('cleanup_exit',active.id);
  const drained=await mark('scope_completion_consumed',active.id);
  const release=await mark('background_worker_released',active.id);
  const next=await entered('Foreground after cleanup.');
  const arrival=await wait(marker=>marker.event==='foreground_arrived'&&marker.related===active.id);
  const admitted=await wait(marker=>marker.event==='foreground_admitted'&&marker.related===active.id);
  assert.equal(arrival.id,admitted.id);assert.equal(admitted.id,next.id);
  assert.ok(arrival.transitionMs!<=requested.transitionMs!&&requested.transitionMs!<=beforeCleanup.timeMs);
  assert.ok(beforeCleanup.timeMs<=afterCleanup.timeMs&&afterCleanup.timeMs<=drained.timeMs);
  assert.ok(drained.timeMs<=release.transitionMs!&&release.transitionMs!<=admitted.transitionMs!&&admitted.transitionMs!<=next.timeMs);
  assert.ok(diagnostics.some(event=>event.requestId===active.id&&event.code==='worker:released'));
  assert.equal((await foregroundAfter).filter(event=>event.kind==='data').length,1);
  t.diagnostic(`Synthetic foreground arrival to cancel ${(requested.transitionMs!-arrival.transitionMs!).toFixed(1)} ms, cleanup exit to request completion ${(drained.timeMs-afterCleanup.timeMs).toFixed(1)} ms, lease release to next admission ${(admitted.transitionMs!-release.transitionMs!).toFixed(1)} ms`);

  await command('reset');
  await command('fence:held');
  const aborted=new AbortController();
  const disconnected=assert.rejects(background('Held acknowledgment.',aborted.signal),/no longer current/);
  const connected=await entered('Held acknowledgment.',markers.findIndex(marker=>marker.event==='command'&&marker.name==='reset'));
  await mark('generation_held',connected.id);
  aborted.abort();await disconnected;
  await wait(marker=>marker.id===connected.id&&(marker.event==='peer_eof'||marker.event==='stream_io_closed'));
  await mark('cancel',connected.id);
  await command('advance');await mark('cleanup_enter',connected.id);
  await command('cleanup');await mark('scope_completion_requested',connected.id);
  const afterDisconnect=foreground('Foreground after disconnect.');
  await command('complete:'+active.id);
  await delay(40);
  assert.equal(markers.some(marker=>marker.event==='background_worker_released'&&marker.id===connected.id),false);
  assert.equal(markers.some(marker=>marker.label==='Foreground after disconnect.'),false);
  await command('complete:'+connected.id);await mark('background_worker_released',connected.id);
  assert.equal((await afterDisconnect).filter(event=>event.kind==='data').length,1);
  assert.equal(diagnostics.some(event=>event.requestId===connected.id&&event.code==='worker:released'),false);

  await command('reset');
  const beforePcm=new AbortController();
  const prePcm=assert.rejects(background('Held before PCM.',beforePcm.signal),/no longer current/);
  const prePcmJob=await entered('Held before PCM.');
  await mark('generation_held',prePcmJob.id);
  beforePcm.abort();await prePcm;
  await mark('cancel',prePcmJob.id);
  await command('advance');await command('cleanup');await mark('background_worker_released',prePcmJob.id);
  assert.equal((await foreground('Foreground after pre-PCM cancel.')).filter(event=>event.kind==='data').length,1);

  await command('reset');
  const heldForeground=foreground('Held foreground.');
  const speaking=await entered('Held foreground.');
  const waitingForeground=foreground('Second foreground.');
  await assert.rejects(background('Rejected during speech.'),/did not complete/);
  assert.equal(markers.some(marker=>marker.event==='cancel'&&marker.id===speaking.id),false);
  assert.equal(markers.some(marker=>marker.label==='Second foreground.'),false);
  await command('advance');await command('cleanup');
  const ordinary=await Promise.all([heldForeground,waitingForeground]);
  assert.ok(ordinary.every(events=>{
    const terminal=events.at(-1);
    return terminal?.kind==='terminal'&&terminal.outcome==='succeeded';
  }));

  await assert.rejects(background('Fixture failure.'),/did not complete/);
  let samples=0;
  let completed=false;
  const healthy=request('Healthy acknowledgment.');
  for await(const event of provider.synthesizeAcknowledgment(healthy,new AbortController().signal)){
    if(event.kind==='data')samples+=event.frame.sampleCount;
    if(event.kind==='terminal'){assert.equal(event.outcome,'succeeded');completed=true;}
  }
  assert.equal(samples,4800);
  assert.equal(completed,true);
  const healthyJob=await entered(healthy.text);
  const confirmed=await mark('scope_completion_consumed',healthyJob.id);
  const settled=await mark('background_worker_released',healthyJob.id);
  assert.ok(confirmed.timeMs<=settled.transitionMs!);
  assert.ok(diagnostics.some(event=>event.requestId===healthyJob.id&&event.code==='worker:released'));
  assert.equal((await foreground('Ordinary foreground.')).filter(event=>event.kind==='data').length,1);

  await command('fence:missing');
  await assert.rejects(background('No request scope.'),/did not complete/);
  assert.equal(markers.some(marker=>marker.label==='No request scope.'),false);
  assert.equal((await foreground('Foreground after missing scope.')).filter(event=>event.kind==='data').length,1);

  await command('fence:failed');
  const failedFence=assert.rejects(background('Unconfirmed native execution.'),/did not complete/);
  const unconfirmed=await entered('Unconfirmed native execution.');
  await mark('scope_completion_requested',unconfirmed.id);
  const noHandoff=foreground('Foreground waiting on failed fence.');
  await mark('cancel',unconfirmed.id);
  await command('complete:'+unconfirmed.id);
  await failedFence;await mark('background_cleanup_failed',unconfirmed.id);
  assert.equal((await noHandoff).filter(event=>event.kind==='data').length,0);
  assert.equal(markers.some(marker=>marker.label==='Foreground waiting on failed fence.'),false);
  assert.equal(markers.some(marker=>marker.event==='scope_completion_consumed'&&marker.id===unconfirmed.id),false);
  assert.equal((await fetch(`http://127.0.0.1:${port}/readyz`)).status,503);

  // Expiry tests run on a fresh resident: unconfirmed completion quarantines
  // that resident even if its dependency later delivers the matching signal.
  const expiring=await sidecarFixture(t);
  await expiring.command('worker');
  await expiring.command('fence:held');
  const short=expiring.request('Held acknowledgment.',500);
  const deadlineResult=(async()=>{
    let terminal;
    for await(const event of expiring.provider.synthesizeAcknowledgment(short,new AbortController().signal)){
      if(event.kind==='terminal')terminal=event;
    }
    return terminal;
  })();
  const deadlineJob=await expiring.entered(short.text);
  await expiring.mark('generation_held',deadlineJob.id);
  const deadline=await deadlineResult;
  assert.ok(deadline?.kind==='terminal'&&deadline.outcome==='timedOut');
  await expiring.mark('cancel',deadlineJob.id);
  await expiring.command('advance');
  await expiring.command('cleanup');
  await expiring.mark('scope_completion_requested',deadlineJob.id);
  const expiredHealth=await (await fetch(`http://127.0.0.1:${expiring.port}/healthz`)).json();
  assert.equal(expiredHealth.busy,true);
  assert.equal(expiring.markers.some(marker=>marker.event==='background_worker_released'&&marker.id===deadlineJob.id),false);
  await expiring.command('complete:'+deadlineJob.id);
  await expiring.mark('background_cleanup_failed',deadlineJob.id);
  assert.equal(expiring.markers.some(marker=>marker.id===deadlineJob.id&&
    (marker.event==='scope_completion_consumed'||marker.event==='background_worker_released')),false);
  assert.equal(expiring.diagnostics.some(event=>event.requestId===deadlineJob.id&&event.code==='worker:released'),false);
  assert.equal((await fetch(`http://127.0.0.1:${expiring.port}/readyz`)).status,503);
  assert.equal((await expiring.foreground('Foreground after expired completion.')).filter(event=>event.kind==='data').length,0);
  assert.equal(expiring.markers.some(marker=>marker.label==='Foreground after expired completion.'),false);
});

for(const label of ['Auxiliary submission.','Capture failure.','Held cleanup failure.']){
  test(`unconfirmed dependency exit prevents handoff: ${label}`,options,async t=>{
    const {port,markers,wait,command,diagnostics,background,foreground,mark,entered}=await sidecarFixture(t);
    await command('worker');
    const controller=new AbortController();
    const disconnected=label==='Capture failure.';
    const cleanupFailure=label==='Held cleanup failure.';
    const failure=assert.rejects(background(label,controller.signal),disconnected?/no longer current/:/did not complete/);
    const job=await entered(label);
    await mark(cleanupFailure?'generation_held':'auxiliary_submission',job.id);
    if(disconnected){
      controller.abort();await failure;
      await wait(marker=>marker.id===job.id&&(marker.event==='peer_eof'||marker.event==='stream_io_closed'));
    }
    const foregroundWaiting=foreground('Foreground after unknown completion.');
    await mark('cancel',job.id);
    await command('advance');await mark('cleanup_enter',job.id);await command('cleanup');
    await failure;await mark('background_cleanup_failed',job.id);
    assert.equal((await foregroundWaiting).filter(event=>event.kind==='data').length,0);
    assert.equal((await fetch(`http://127.0.0.1:${port}/readyz`)).status,503);
    assert.equal(markers.some(marker=>marker.id===job.id&&marker.event==='scope_completion_requested'),false);
    assert.equal(diagnostics.some(event=>event.requestId===job.id&&event.code==='worker:released'),false);
    if(!cleanupFailure){
      await command('late:'+job.id);await mark('late_auxiliary_submission',job.id);
      await command('complete:'+job.id);
      assert.equal((await foreground('Foreground after stale producer signal.')).filter(event=>event.kind==='data').length,0);
    }
  });
}

test('default sidecar refuses direct unqualified acknowledgment before model or CUDA work',options,async t=>{
  const {port,markers,command,diagnostics,background,foreground}=await sidecarFixture(t,false);
  await command('worker');
  for(const mode of ['record','failed','changed','held']){
    await command('fence:'+mode);
    await assert.rejects(background('Rejected optional speech.'),/did not complete/);
    const ordinary=await foreground('Ordinary speech after refusal.');
    assert.deepEqual(ordinary.map(event=>event.kind),['preAudio','data','terminal']);
    assert.deepEqual(ordinary.filter(event=>event.kind==='terminal').map(event=>event.outcome),['succeeded']);
  }
  assert.equal(diagnostics.filter(event=>event.code==='remote:unsupportedRequest').length,4);
  assert.equal(markers.some(marker=>marker.label==='Rejected optional speech.'||marker.event==='scope_completion_requested'),false);
  assert.equal(markers.filter(marker=>marker.event==='job_enqueue').length,4);
  assert.equal((await fetch(`http://127.0.0.1:${port}/readyz`)).status,200);
});

test('connected ordinary clients get one prompt failure for worker I/O errors and cleanup failure',options,async t=>{
  const {port,command,diagnostics,foreground,request,wire}=await sidecarFixture(t,false);
  await command('worker');
  for(const label of ['Timeout foreground.','Broken pipe foreground.','Reset foreground.','Foreground then timeout.','Foreground cleanup failure.']){
    const start=performance.now();
    const response=await fetch(`http://127.0.0.1:${port}/v1/tts/synthesize`,{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(wire(request(label),'voxcpm.loopback.v1'))
    });
    assert.equal(response.status,200);
    const events=(await response.text()).trim().split('\n').map(line=>JSON.parse(line));
    assert.ok(performance.now()-start<2000,'worker failure completes before the five-second request deadline');
    const terminals=events.filter(event=>event.kind==='terminal');
    assert.equal(terminals.length,1);
    assert.equal(events.at(-1),terminals[0]);
    assert.equal(terminals[0].outcome,'retryableProviderFailure');
    const expectedFrames=label.startsWith('Foreground')?1:0;
    assert.equal(events.filter(event=>event.kind==='data').length,expectedFrames);
    assert.equal(terminals[0].outputSamples,expectedFrames*4800);
    assert.equal(events.some(event=>'workerRelease' in event),false);
    assert.deepEqual((await foreground('Next ordinary speech.')).filter(event=>event.kind==='terminal').map(event=>event.outcome),['succeeded']);
  }
  assert.deepEqual((await foreground('Timeout foreground.')).filter(event=>event.kind==='terminal').map(event=>event.outcome),['failed']);
  assert.equal(diagnostics.filter(event=>event.code==='remote:retryableProviderFailure').length,1);
  assert.equal((await fetch(`http://127.0.0.1:${port}/readyz`)).status,200);
});

for(const orderly of [true,false]){
  test(`socket ${orderly?'FIN':'RST'} cancels before PCM and holds the worker through completion`,options,async t=>{
    const {markers,command,request,wire,mark,entered,foreground}=await sidecarFixture(t);
    await command('worker');
    await command('fence:held');
    const spec=request('Held before PCM.');
    const body=JSON.stringify(wire(spec,'voxcpm.acknowledgment.v1'));
    await command('open-private:'+body);
    const job=await entered(spec.text);
    await mark('generation_held',job.id);
    await command(orderly?'peer-fin':'peer-reset');
    await mark(orderly?'peer_eof':'stream_io_closed',job.id);
    await mark('background_cancel_requested',job.id);
    const next=foreground('Foreground after socket loss.');
    await command('advance');await mark('cleanup_enter',job.id);
    await command('cleanup');await mark('scope_completion_requested',job.id);
    assert.equal(markers.some(marker=>marker.label==='Foreground after socket loss.'),false);
    await command('complete:'+job.id);
    const release=await mark('background_worker_released',job.id);
    assert.ok((await entered('Foreground after socket loss.')).timeMs>=release.transitionMs!);
    assert.deepEqual((await next).filter(event=>event.kind==='terminal').map(event=>event.outcome),['succeeded']);
  });
}

for(const mode of ['record','changed']){
  test(`test-only ${mode} fault contains unknown native completion`,options,async t=>{
    const {port,markers,command,background,foreground,mark,entered,diagnostics}=await sidecarFixture(t);
    await command('worker');
    await command('fence:'+mode);
    const rejected=assert.rejects(background('Optional fault injection.'),/did not complete/);
    const job=await entered('Optional fault injection.');
    await rejected;await mark('background_cleanup_failed',job.id);
    assert.equal(markers.some(event=>event.id===job.id&&event.event==='scope_completion_consumed'),false);
    assert.equal(diagnostics.some(event=>event.requestId===job.id&&event.code==='worker:released'),false);
    await command('complete:'+job.id);
    assert.equal((await foreground('Foreground after unknown fence.')).filter(event=>event.kind==='data').length,0);
    assert.equal((await fetch(`http://127.0.0.1:${port}/readyz`)).status,503);
  });
}

test('test-only hung completion retains the lease until a matching signal',options,async t=>{
  const {port,markers,command,background,foreground,mark,entered}=await sidecarFixture(t);
  await command('worker');
  await command('fence:held');
  const denied=assert.rejects(background('Optional held fence.'),/did not complete/);
  const job=await entered('Optional held fence.');
  await mark('scope_completion_requested',job.id);
  const waiting=await foreground('Foreground deadline while unsafe.',500);
  assert.equal(waiting.filter(event=>event.kind==='data').length,0);
  assert.equal(markers.some(marker=>marker.label==='Foreground deadline while unsafe.'),false);
  assert.equal(markers.some(marker=>marker.event==='background_worker_released'&&marker.id===job.id),false);
  const health=await(await fetch(`http://127.0.0.1:${port}/healthz`)).json();
  assert.equal(health.busy,true);
  await command('complete:'+job.id);await denied;await mark('background_worker_released',job.id);
  const next=await foreground('Foreground after confirmed fence.');
  assert.deepEqual(next.filter(event=>event.kind==='terminal').map(event=>event.outcome),['succeeded']);
});
