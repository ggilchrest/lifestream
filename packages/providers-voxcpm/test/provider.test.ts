import {createServer} from 'node:http';
import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { VoxCpmProvider } from "../src/provider.ts";
import { parseNdjson, validateProtocolEvents } from "../src/protocol.ts";

const request = { contractVersion: "2.0.0" as const, deadlineAt: new Date(Date.now() + 60_000).toISOString(), now: () => "2026-09-07T00:00:00Z", text: "Hello", segmentId: "segment-1", format: { encoding: "pcm_s16le" as const, sampleRateHz: 48000 as const, channels: 1 as const }, voiceProfile: { voiceRef: "opaque-voice", revision: 1 }, decision: { decisionId: "decision-1", revision: 2, valence: 0, arousal: 0.4, urgency: "normal" as const, deliveryMode: "neutral" as const, pace: 0.5, energy: 0.5 }, delivery: { interactionId: "interaction-1", segmentId: "segment-1", decisionId: "decision-1", decisionRevision: 2, deliveryMode: "neutral" as const, urgency: "normal" as const, pace: 0.5, energy: 0.5 } };
const response = (body: string): Response => new Response(body, { status: 200, headers: { "content-type": "application/x-ndjson" } });
const stream = () => JSON.stringify({ kind: "preAudio", sequence: 0, requestId: "interaction-1:segment-1", correlationId: "decision-1", voiceBundleRevision: 1, requestedDelivery: request.delivery, appliedDelivery: request.delivery, degradedDimensions: [], mappingRevision: "voxcpm2-map-1", effectiveSynthesis: { mode: "neutral" }, format: request.format, runtimeRevision: "19b6bf7590025418821a86dcb817504e0ad7e5df", modelRevision: "hf-snapshot" }) + "\n" + JSON.stringify({ kind: "data", sequence: 1, sampleOffset: 0, sampleCount: 10, dataBase64: "AAAAAAAAAAAAAAAAAAAAAAAAAAA=", format: request.format }) + "\n" + JSON.stringify({ kind: "terminal", sequence: 2, outcome: "completed", outputSamples: 10, frameCount: 1 }) + "\n";

test('native hint capability is explicit and continuation does not claim expressive support',async()=>{
 const provider=new VoxCpmProvider({baseUrl:'http://fixture.invalid',voiceBundleKey:'fixture',voiceBundleRevision:1,runtimeRevision:'r',modelRevision:'m',mappingRevision:'voxcpm2-map-3',fetch:async()=>Response.json({voiceDesignControl:'voxcpm.voice-design.v1',voiceReferenceControl:'voxcpm.voice-reference.v1',deliveryHintsControl:{version:'voxcpm.delivery-hints.v1',referenceStyle:true}})});
 assert.deepEqual(await provider.voiceControls(),{description:true,reference:true,deliveryHints:true});
 assert.deepEqual(provider.capabilities().supportedDimensions,['deliveryMode','pace','energy']);
 assert.deepEqual(provider.withVoiceDesign({description:'',seed:0,reference:{dataBase64:'AA==',sampleRateHz:16000,transcript:'Reference text.'}}).capabilities().supportedDimensions,[]);
});

test("internal diagnostics distinguish busy and redact arbitrary transport messages",async()=>{
  const diagnostics:unknown[]=[];
  for(const busy of [true,false]){
    const provider=new VoxCpmProvider({baseUrl:"http://tts.invalid",voiceBundleKey:"fixture",voiceBundleRevision:1,runtimeRevision:"r",modelRevision:"m",mappingRevision:"map",onDiagnostic:event=>diagnostics.push(event),fetch:async()=>{if(!busy)throw new Error("private request or secret");return response(JSON.stringify({kind:"terminal",sequence:0,outcome:"providerUnavailable",outputSamples:0,frameCount:0})+"\n");}});
    for await(const event of provider.synthesize(request))assert.equal(event.kind,"terminal");
  }
  assert.deepEqual(diagnostics,[{requestId:"interaction-1:segment-1",code:"busy_admission_retry"},{requestId:"interaction-1:segment-1",code:"busy_admission_retry"},{requestId:"interaction-1:segment-1",code:"remote:providerUnavailable"},{requestId:"interaction-1:segment-1",code:"transport_or_parse_failure",boundary:{phase:"request",preAudioSeen:false,frames:0,samples:0,failureKind:"other",transportCode:null}}]);
});
test("busy admission retries have no duplicate audio and preserve the original deadline",async()=>{
  const deadlines:string[]=[];
  const provider=new VoxCpmProvider({baseUrl:"http://tts.invalid",voiceBundleKey:"fixture",voiceBundleRevision:1,runtimeRevision:"19b6bf7590025418821a86dcb817504e0ad7e5df",modelRevision:"hf-snapshot",mappingRevision:"voxcpm2-map-1",fetch:async(_url,init)=>{deadlines.push(JSON.parse(String(init?.body)).deadlineAt);return response(deadlines.length<3?JSON.stringify({kind:"terminal",sequence:0,outcome:"providerUnavailable",outputSamples:0,frameCount:0})+'\n':stream());}});
  const events=[];for await(const event of provider.synthesize(request))events.push(event);
  assert.deepEqual(events.map(e=>e.kind),['preAudio','data','terminal']);assert.deepEqual(deadlines,[request.deadlineAt,request.deadlineAt,request.deadlineAt]);
});

test('acknowledgment never falls back to foreground or accepts a foreign or missing release',async()=>{
  for(const variant of ['unsupported','busy','missing','leaseOnly','foreign','differentBackend','valid']){
    const protocols:string[]=[],diagnostics:string[]=[];
    const provider=new VoxCpmProvider({
      baseUrl:'http://fixture.invalid',voiceBundleKey:'fixture',voiceBundleRevision:1,
      runtimeRevision:'19b6bf7590025418821a86dcb817504e0ad7e5df',modelRevision:'hf-snapshot',mappingRevision:'voxcpm2-map-1',
      onDiagnostic:event=>diagnostics.push(event.code),
      fetch:async(_url,init)=>{
        const sent=JSON.parse(String(init?.body));protocols.push(sent.protocolVersion);
        if(variant==='unsupported'||variant==='busy')return response(JSON.stringify({kind:'terminal',sequence:0,outcome:variant==='busy'?'providerUnavailable':'unsupportedRequest',outputSamples:0,frameCount:0})+'\n');
        const events=parseNdjson(stream()),first=events[0]!,last=events.at(-1)!;
        assert.equal(first.kind,'preAudio');assert.equal(last.kind,'terminal');
        first.effectiveSynthesis.backend='pytorch-cuda';
        if(variant!=='missing')last.workerRelease={requestId:variant==='foreign'?'other':sent.requestId,correlationId:sent.correlationId,runtimeRevision:first.runtimeRevision,modelRevision:first.modelRevision,mappingRevision:first.mappingRevision,backend:variant==='differentBackend'?'mlx':'pytorch-cuda',disposition:'released',...(variant==='leaseOnly'?{}:{completion:'workerCudaStream'})};
        return response(events.map(event=>JSON.stringify(event)).join('\n')+'\n');
      }
    });
    const events=[];
    for await(const event of provider.synthesizeAcknowledgment(request,new AbortController().signal))events.push(event);
    const terminal=events.at(-1);
    assert.ok(terminal?.kind==='terminal');
    assert.equal(terminal.outcome,variant==='valid'?'succeeded':'failed');
    assert.equal(diagnostics.includes('worker:released'),variant==='valid');
    assert.deepEqual(protocols,['voxcpm.acknowledgment.v1']);
    assert.equal(provider.sharedBackgroundPriority(),undefined);
  }
});

test("negotiated voice controls remain available while the single worker is busy", async () => {
  let calls=0;
  const provider=new VoxCpmProvider({baseUrl:"http://tts.invalid",voiceBundleKey:"fixture",voiceBundleRevision:1,runtimeRevision:"r",modelRevision:"m",mappingRevision:"map",fetch:async()=>{calls++;if(calls>1)throw new Error("worker busy");return Response.json({voiceDesignControl:"voxcpm.voice-design.v1",voiceReferenceControl:"voxcpm.voice-reference.v1"});}});
  assert.deepEqual(await provider.voiceControls(),{description:true,reference:true,deliveryHints:false});
  assert.deepEqual(await provider.withVoiceDesign({description:"steady",seed:0}).voiceControls(),{description:true,reference:true,deliveryHints:false});
  assert.equal(calls,1);
});

test("abandoning TTS after pre-audio cancels the HTTP body and releases its reader", async () => {
  let cancelled = false;
  const body = new ReadableStream<Uint8Array>({
    start(controller) { controller.enqueue(new TextEncoder().encode(stream().split("\n")[0] + "\n")); },
    cancel() { cancelled = true; }
  });
  const provider = new VoxCpmProvider({ baseUrl: "http://tts.invalid", voiceBundleKey: "fixture", voiceBundleRevision: 1, runtimeRevision: "19b6bf7590025418821a86dcb817504e0ad7e5df", modelRevision: "hf-snapshot", mappingRevision: "voxcpm2-map-1", fetch: async () => new Response(body) });
  for await (const event of provider.synthesize({ ...request, deadlineAt: new Date(Date.now() + 5000).toISOString() })) { assert.equal(event.kind, "preAudio"); break; }
  assert.equal(cancelled, true);
  assert.equal(body.locked, false);
});

test("voice conditioning stays separate from spoken text and fails if ignored", async () => {
  let sent: Record<string, unknown> = {};
  const provider = new VoxCpmProvider({ baseUrl:"http://tts.invalid", voiceBundleKey:"fixture",voiceBundleRevision:1,runtimeRevision:"19b6bf7590025418821a86dcb817504e0ad7e5df",modelRevision:"hf-snapshot",mappingRevision:"voxcpm2-map-1",fetch:async(_url,init)=>{sent=JSON.parse(String(init?.body));return response(stream());} }).withVoiceDesign({description:"A steady adult voice",seed:42});
  const events=[];for await(const event of provider.synthesize(request))events.push(event);
  assert.equal(sent.text,"Hello");assert.deepEqual(sent.voiceDesign,{version:"voxcpm.voice-design.v1",description:"A steady adult voice",seed:42});
  assert.equal(events.at(-1)?.outcome,"failed");assert.equal(events.some(event=>event.kind==="data"),false);
});

test("reference digest and continuation mode must be acknowledged before audio", async () => {
  const reference={dataBase64:Buffer.alloc(64000).toString("base64"),sampleRateHz:16000 as const,transcript:"Hello"};
  const referenceDigest=createHash("sha256").update(Buffer.from(reference.dataBase64,"base64")).digest("hex");
  for(const mode of ["continuation","reference","missing-digest"]){
    const lines=stream().trim().split("\n").map(line=>JSON.parse(line));
    lines[0].effectiveSynthesis={voiceDescription:"",seed:42,referenceDigest:mode==="missing-digest"?null:referenceDigest,conditioningMode:mode};
    const provider=new VoxCpmProvider({baseUrl:"http://tts.invalid",voiceBundleKey:"fixture",voiceBundleRevision:1,runtimeRevision:"19b6bf7590025418821a86dcb817504e0ad7e5df",modelRevision:"hf-snapshot",mappingRevision:"voxcpm2-map-1",fetch:async()=>response(lines.map(line=>JSON.stringify(line)).join("\n")+"\n")}).withVoiceDesign({description:"",seed:42,reference});
    const events=[];for await(const event of provider.synthesize(request))events.push(event);
    assert.equal(events.at(-1)?.outcome,mode==="continuation"?"succeeded":"failed");assert.equal(events.some(event=>event.kind==="data"),mode==="continuation");
  }
});

test("VoxCPM adapter maps the private preAudio/data/terminal protocol", async () => { const provider = new VoxCpmProvider({ baseUrl: "http://127.0.0.1:8787", voiceBundleKey: "fixture-voice-design", voiceBundleRevision: 1, runtimeRevision: "19b6bf7590025418821a86dcb817504e0ad7e5df", modelRevision: "hf-snapshot", mappingRevision: "voxcpm2-map-1", fetch: async () => response(stream()) }); const events = []; for await (const event of provider.synthesize(request)) events.push(event); assert.deepEqual(events.map((event) => event.kind), ["preAudio", "data", "terminal"]); assert.equal(events[0]?.decisionId, "decision-1"); assert.equal(events[1]?.frame.sampleOffset, 0); assert.equal(events.at(-1)?.outcome, "succeeded"); });
test("VoxCPM adapter fences cancellation, accepts terminal-only rejection, and validates malformed protocol", async () => { const controller = new AbortController(); controller.abort(); const provider = new VoxCpmProvider({ baseUrl: "http://127.0.0.1:8787", voiceBundleKey: "fixture", voiceBundleRevision: 1, runtimeRevision: "r", modelRevision: "m", mappingRevision: "map", fetch: async () => { throw new Error("aborted"); } }); const events = []; for await (const event of provider.synthesize(request, controller.signal)) events.push(event); assert.equal(events.at(-1)?.outcome, "cancelled"); const deadlineProvider = new VoxCpmProvider({ baseUrl: "http://127.0.0.1:8787", voiceBundleKey: "fixture", voiceBundleRevision: 1, runtimeRevision: "r", modelRevision: "m", mappingRevision: "map", fetch: async () => response(JSON.stringify({ kind: "terminal", sequence: 0, outcome: "deadlineExceeded", outputSamples: 0, frameCount: 0 }) + "\n") }); const rejected = []; for await (const event of deadlineProvider.synthesize(request)) rejected.push(event); assert.equal(rejected.at(-1)?.outcome, "timedOut"); assert.throws(() => validateProtocolEvents(parseNdjson(JSON.stringify({ kind: "data", sequence: 0, sampleOffset: 0, sampleCount: 1, dataBase64: "AAAA", format: request.format }))), /lifecycle/); });

test('explicit no-retry speech admission attempts a busy provider only once without changing the ordinary default',async()=>{
 let calls=0;const provider=new VoxCpmProvider({baseUrl:'http://tts.invalid',voiceBundleKey:'fixture',voiceBundleRevision:1,runtimeRevision:'r',modelRevision:'m',mappingRevision:'map',fetch:async()=>{calls++;return response(JSON.stringify({kind:'terminal',sequence:0,outcome:'providerUnavailable',outputSamples:0,frameCount:0})+'\n');}});
 const events=[];for await(const event of provider.withoutAdmissionRetries().synthesize({...request,deadlineAt:new Date(Date.now()+10000).toISOString()}))events.push(event);
 assert.equal(calls,1);assert.equal(events.length,1);assert.equal(events[0]!.kind,'terminal');
 calls=0;for await(const _event of provider.synthesize({...request,deadlineAt:new Date(Date.now()+10000).toISOString()})){/* Exhaust the unchanged ordinary provider. */}assert.equal(calls,3);
});

test("reference and continuation both require seed acknowledgement before PCM",async()=>{
 for(const transcript of ["", "Synthetic transcript"])for(const actualSeed of [42,99,undefined]){
  const reference={dataBase64:Buffer.alloc(64000).toString("base64"),sampleRateHz:16000 as const,transcript},digest=createHash("sha256").update(Buffer.from(reference.dataBase64,"base64")).digest("hex"),lines=stream().trim().split("\n").map(line=>JSON.parse(line)),continuation=!!transcript;
  lines[0].effectiveSynthesis={voiceDescription:"",seed:actualSeed,referenceDigest:digest,conditioningMode:continuation?"continuation":"reference",voiceDesignApplied:!continuation};lines[0].degradedDimensions=continuation?["deliveryMode","pace","energy"]:[];
  const provider=new VoxCpmProvider({baseUrl:"http://tts.invalid",voiceBundleKey:"fixture",voiceBundleRevision:1,runtimeRevision:"19b6bf7590025418821a86dcb817504e0ad7e5df",modelRevision:"hf-snapshot",mappingRevision:"voxcpm2-map-1",fetch:async()=>response(lines.map(line=>JSON.stringify(line)).join("\n")+"\n")}).withVoiceDesign({description:"",seed:42,reference});const events=[];for await(const event of provider.synthesize(request))events.push(event);assert.equal(events.some(event=>event.kind==="data"),actualSeed===42);
 }
});

test('unapplied voice design cannot claim delivery controls were fully applied',async()=>{
 const lines=stream().trim().split('\n').map(line=>JSON.parse(line));lines[0].effectiveSynthesis={voiceDescription:'',seed:0,voiceDesignApplied:false};lines[0].degradedDimensions=[];
 const provider=new VoxCpmProvider({baseUrl:'http://tts.invalid',voiceBundleKey:'fixture',voiceBundleRevision:1,runtimeRevision:'19b6bf7590025418821a86dcb817504e0ad7e5df',modelRevision:'hf-snapshot',mappingRevision:'voxcpm2-map-1',fetch:async()=>response(lines.map(line=>JSON.stringify(line)).join('\n')+'\n')}).withVoiceDesign({description:'',seed:0});const events=[];for await(const event of provider.synthesize(request))events.push(event);assert.equal(events.some(event=>event.kind==='data'),false);assert.equal(events.at(-1)?.outcome,'failed');
});

test('unknown request-stage UND_ERR_SOCKET fails without resubmission or private diagnostic text',async()=>{
 let calls=0;const diagnostics:unknown[]=[];
 const provider=new VoxCpmProvider({baseUrl:'http://synthetic.invalid',voiceBundleKey:'fixture',voiceBundleRevision:1,runtimeRevision:'r',modelRevision:'m',mappingRevision:'map',onDiagnostic:event=>diagnostics.push(event),fetch:async()=>{calls++;throw new TypeError('private text must not escape',{cause:{code:'UND_ERR_SOCKET'}});}});
 const events=[];for await(const event of provider.synthesize({...request,deadlineAt:new Date(Date.now()+5000).toISOString()}))events.push(event);
 assert.equal(calls,1);assert.deepEqual(events.map(event=>event.kind),['terminal']);assert.equal(events.at(-1)?.outcome,'failed');
 assert.deepEqual(diagnostics,[{requestId:'interaction-1:segment-1',code:'transport_or_parse_failure',boundary:{phase:'request',preAudioSeen:false,frames:0,samples:0,failureKind:'type_error',transportCode:'UND_ERR_SOCKET'}}]);
});
test('socket failure after PCM cannot trigger admission retry or duplicate emitted audio',async()=>{
 let calls=0;const diagnostics:unknown[]=[];let pulled=false;
 const provider=new VoxCpmProvider({baseUrl:'http://synthetic.invalid',voiceBundleKey:'fixture',voiceBundleRevision:1,runtimeRevision:'19b6bf7590025418821a86dcb817504e0ad7e5df',modelRevision:'hf-snapshot',mappingRevision:'voxcpm2-map-1',onDiagnostic:event=>diagnostics.push(event),fetch:async()=>{calls++;return new Response(new ReadableStream({pull(controller){if(!pulled){pulled=true;controller.enqueue(new TextEncoder().encode(stream().split('\n').slice(0,2).join('\n')+'\n'));}else controller.error(new TypeError('private socket detail',{cause:{code:'UND_ERR_SOCKET'}}));}}));}});
 const events=[];for await(const event of provider.synthesize({...request,deadlineAt:new Date(Date.now()+5000).toISOString()}))events.push(event);
 assert.equal(calls,1);assert.deepEqual(events.map(event=>event.kind),['preAudio','data','terminal']);assert.equal(events.at(-1)?.outcome,'failed');
 assert.deepEqual(diagnostics,[{requestId:'interaction-1:segment-1',code:'transport_or_parse_failure',boundary:{phase:'read',preAudioSeen:true,frames:1,samples:10,failureKind:'type_error',transportCode:'UND_ERR_SOCKET'}}]);
});

test('each local synthesis segment uses a new socket and a complete JSON body',async t=>{
  const sockets=new Set(),sizes:number[]=[];
  const server=createServer(async(req,res)=>{
    const parts:Buffer[]=[];
    for await(const part of req)parts.push(part);
    const body=Buffer.concat(parts);
    sizes.push(body.length);
    assert.equal(Number(req.headers['content-length']),body.length);
    assert.equal(JSON.parse(body.toString()).text,request.text);
    sockets.add(req.socket);
    res.writeHead(200,{'content-type':'application/x-ndjson'});
    res.end(stream());
  });
  await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise<void>((resolve,reject)=>server.close(error=>error?reject(error):resolve())));
  const address=server.address();assert.ok(address&&typeof address==='object');
  const provider=new VoxCpmProvider({baseUrl:'http://127.0.0.1:'+address.port,voiceBundleKey:'fixture',voiceBundleRevision:1,runtimeRevision:'19b6bf7590025418821a86dcb817504e0ad7e5df',modelRevision:'hf-snapshot',mappingRevision:'voxcpm2-map-1'});
  for(let i=0;i<2;i++){
    const events=[];for await(const event of provider.synthesize(request))events.push(event);
    assert.equal(events.at(-1)?.outcome,'succeeded');
  }
  assert.equal(sockets.size,2);
  assert.equal(sizes.length,2);
});

test("VoxCPM preserves the accepted-batch boundary if cancellation arrives during a yield", async () => {
  const [header, first] = stream().trim().split("\n");
  const second = { kind: "data", sequence: 2, sampleOffset: 10, sampleCount: 1, dataBase64: "AQI=", format: request.format };
  const terminal = { kind: "terminal", sequence: 3, outcome: "completed", outputSamples: 11, frameCount: 2 };
  const provider = new VoxCpmProvider({ baseUrl: "http://tts.invalid", voiceBundleKey: "fixture", voiceBundleRevision: 1, runtimeRevision: "19b6bf7590025418821a86dcb817504e0ad7e5df", modelRevision: "hf-snapshot", mappingRevision: "voxcpm2-map-1", fetch: async () => response([header, first, JSON.stringify(second), JSON.stringify(terminal), ""].join("\n")) });
  const controller = new AbortController(), events = [];
  for await (const event of provider.synthesize(request, controller.signal)) {
    events.push(event);
    if (event.kind === "data") controller.abort();
  }
  // This batch was already read; AudioSession is still the authority that
  // fences playback after cancellation. The accepted batch is not retracted.
  assert.deepEqual(events.map(e => e.kind), ["preAudio", "data", "data", "terminal"]);
  assert.equal(events.at(-1)?.outcome, "succeeded");
});

test('voice modes are reprobed against the exact loaded provider and combined support needs its own affirmative claim',async()=>{
 const identity={runtimeRevision:'r',modelRevision:'m',mappingRevision:'voxcpm2-map-3'};
 let ready={...identity},combined=false,description=true,replace=false,requests=0;
 const provider=new VoxCpmProvider({baseUrl:'http://fixture.invalid',voiceBundleKey:'fixture',voiceBundleRevision:1,...identity,
  fetch:async url=>{
   requests++;
   if(String(url).endsWith('/readyz'))return Response.json(ready);
   if(replace)ready={...ready,modelRevision:'changed'};
   return Response.json({voiceDesignControl:description?'voxcpm.voice-design.v1':'no',
    voiceReferenceControl:'voxcpm.voice-reference.v1',
    ...(combined?{voiceCombinedControl:'voxcpm.combined.v1'}:{})});
  }});
 const first=await provider.probeConditioning();
 assert.equal(first.ready,true);assert.equal(first.controls.reference,true);assert.equal(first.combined,false);
 combined=true;
 assert.equal((await provider.probeConditioning()).combined,true);
 description=false;
 const changed=await provider.probeConditioning();
 assert.equal(changed.combined,false);assert.equal(changed.controls.description,false);
 description=true;replace=true;
 const expired=await provider.probeConditioning();
 assert.equal(expired.ready,false);assert.equal(expired.controls.reference,false);
 assert.equal((await provider.probeConditioning()).ready,false);
 const prior=requests;
 await assert.rejects(()=>provider.probeConditioning(AbortSignal.abort()));
 assert.equal(prior,requests);
});
