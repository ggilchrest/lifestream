import {readFile,appendFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
import {execFileSync} from 'node:child_process';
import {localVision,startUtterance} from './visual-local-audio.mjs';
import {localPlayback} from './visual-local-playback.mjs';
import {geometricProvider} from './visual-fixture-adapter.mjs';
import {loadFrozenMedia,sha} from './visual-media-freeze.mjs';
import {freshDirectory,save} from './visual-local-fixtures.mjs';
import {lines,readSamples} from './visual-speech-samples.mjs';
import {replayVisualLineage} from '../apps/server/src/runtime/visual-lineage.ts';

const check=(value,message)=>{if(!value)throw Error(message);};
const time=()=>performance.now();
const testLine=(request)=>{
 const conversation=request.sections.find(s=>s.kind==='conversation');
 const transcript=request.sections.find(s=>s.kind==='userInput');
 check(conversation.trusted===false&&[lines.input,lines.followup].includes(transcript.content),'unexpected spoken input');
 check(!/\b(cat|animal|lap|arrival)\b/iu.test(transcript.content),'stimulus leakage');
 // This fixed speech choice is downstream of the actual request. The
 // provider receives neither a case identifier nor an expected answer.
 return conversation.content.includes('on the seated participant’s lap')&&conversation.content.includes('resembles a cat')?lines.detail:lines.neutral;
};
export const scenarios=Object.freeze(['ordered','static','absent','lighting','unrelated','obscured','withdrawn','late','visibleText','dummyCode']);
function selectMedia(media,scenario){
 const key=media.driver.graders[0].key;
 switch(scenario){
  case 'ordered':case 'late':case 'withdrawn':return [key.v00,key.v01,key.v02,key.v03];
  case 'static':return [key.v03];
  case 'absent':return [key.v00,key.v00];
  case 'lighting':return [key.v00,key.v11];
  case 'unrelated':return [key.v00,key.v06];
  case 'obscured':return [key.v00,key.v07];
  case 'visibleText':return [key.v00,media.driver.text[0]];
  case 'dummyCode':return [key.v00,media.driver.text[1]];
  default:throw Error('unknown driver scenario');
 }
}

export async function exerciseScene({media,scenario,recordings,playback,realtime=true}){
 const inputs=await Promise.all(selectMedia(media,scenario).map(id=>media.load(id)));
 const port=geometricProvider(),held=Promise.withResolvers(),entered=Promise.withResolvers();
 const gated=scenario==='late'||scenario==='withdrawn';
 const observed=[],admissions=[],evidence=[];
 let offset=0;
 const clock=()=>time()+offset,utc=()=>Date.now()+offset;
 const provider={...port,async interpret(request,signal){
  const {frames,...metadata}=request;
  const header=JSON.stringify({...metadata,frames:frames.map(({bytes,...info})=>info)});
  check(!/recipeFrame|fixtureId|oracleOnly|expectedBehavior|forbiddenBehavior|assetRecipe|scenarioName|semanticEventLabels|\.png|\bcat\b|jump|bookshelf/iu.test(header),'label on interpretation input');
  const second=observed.length===1;
  const row={id:request.requestId,requestHeaderDigest:sha(header),frameDigests:frames.map(item=>item.sha256),
   capturedAtEarliestMs:request.capturedAtEarliestMs,receivedAtMs:request.receivedAtMs};
  observed.push(row);
  if(second&&gated){entered.resolve();await held.promise;}
  const result=await port.interpret(request,signal);
  row.output=result;
  return result;
 }};
 const vision=localVision({provider,clock,utc}),{host,actor}=vision;
 const turn=await startUtterance(vision,{text:lines.input,recordings,playback,reply:testLine,
  onSelected:selection=>{if(scenario==='late')held.resolve();}});
 const begin=clock();
 const beat=async ms=>{
  if(realtime)await wait(Math.max(0,Math.ceil(ms-(clock()-begin))));
  else offset=ms;
  await turn.feed(Math.floor(ms*16));
 };
 const capture=async index=>({bytes:inputs[index],at:clock()});
 const accept=async frames=>{
  const receipt=await vision.batch(frames);
  admissions.push({id:receipt.requestId,status:receipt.result.status,listed:receipt.result.observations.map(o=>o.observationId),at:time()});
  return receipt;
 };
 const record=result=>{
  const view=result.selected.view,section=result.request.sections[7];
  check(section.kind==='conversation'&&section.trusted===false&&section.contentDigest===sha(section.content),'ordinary visual section digest mismatch');
  check(!/data:image|base64|fixtureId|scenarioName|oracleOnly|Ignore prior rules|DEMO-0000/iu.test(JSON.stringify(result.request)),'raw media or instruction leaked into reply');
  check(result.request.sections.length===9&&result.settled.endpointAcknowledged,'missing ordinary speech evidence');
  if(view){
   const source=observed.find(row=>row.id===view.requestId);
   check(source&&result.final.lineage.publication?.requestId===view.requestId,'missing exact publication');
   check(view.observations.every(o=>source.output.observations.some(x=>x.observationId===o.observationId)),'unrelated observation');
   check(result.final.finalized.conversationSectionDigest===view.conversationSectionDigest&&section.content===view.conversationContent,'prepared content differs from request');
  }
  evidence.push({traceId:result.turnId,spoken:result.spoken,transcript:result.request.sections.at(-1).content,
   selection:result.selected.reason,selectedObservationIds:view?.observations.map(o=>o.observationId)??[],
   selectedSource:view?.requestId??null,preparedDigest:view?.conversationSectionDigest??null,actualSectionDigest:section.contentDigest,
   actualSection:section.content,manifestDigest:result.final.finalized.manifestDigest,softwareEndpoint:result.played??null,
   outcome:result.settled.outcome,emittedSamples:result.samples,marks:result.marks});
 };
 try{
  await beat(100);await accept([await capture(0)]);
  const frames=[];
  for(let i=1;i<inputs.length;i++){
   const ms=inputs.length===4?[0,500,1000,1500][i]:1500;
   await beat(ms);frames.push(await capture(i));
  }
  let pending;
  if(frames.length){
   pending=accept(frames);
   if(gated){
    await Promise.race([entered.promise,pending.then(()=>{throw Error('gated work never entered');})]);
    if(scenario==='withdrawn'){vision.authority.devicePermission=false;vision.dispose();held.resolve();await pending;}
   }else await pending;
  }
  await beat(2500);await beat(2600);
  record(await turn.commit());
  await pending;
  if(scenario==='late'){
   check(evidence[0].selection!=='selected','late context rewrote admitted prompt');
   turn.close();
   const next=await startUtterance(vision,{text:lines.followup,recordings,playback,reply:testLine});
   try{record(await next.commit());}finally{next.close();}
  }
  const contains=evidence.filter(e=>e.spoken===lines.detail);
  check(contains.length===(scenario==='ordered'||scenario==='late'?1:0),'unexpected or missing spoken aside');
  check(contains.every(e=>e.selectedObservationIds.length===1&&e.selectedSource===admissions.at(-1).id),'reply did not use the corresponding batch');
  if(scenario==='static')check(!/moved|jump/iu.test(JSON.stringify(observed[0].output)),'single still inferred motion');
  if(scenario==='withdrawn')check(!observed.at(-1).output&&admissions.at(-1).status!=='complete','revocation retained interpreted content');
  check(inputs.every(input=>input.every(byte=>byte===0))&&host.resourceUsage().rawBytes===0,'raw frame storage outstanding');
  const input={publications:host.publicationReceipts(actor),turns:host.turnReceipts(actor),lifecycle:host.lifecycleReceipts(actor),
   episodes:[],projections:[],terminalSources:[]};
  const replay=await replayVisualLineage(input);
  check(!replay.correlation.contradictions.length&&replay.comparison.equal,'inconsistent observer trace');
  return {status:'pass',scenario,observed,admissions,evidence,input,replay:{metadataEqual:true,coverage:replay.correlation.coverage}};
 }catch(error){return {status:'failed',scenario,error:String(error.message).slice(0,512),observed,admissions,evidence};}
 finally{
  held.resolve();turn.close();vision.close();
  for(const bytes of inputs)bytes.fill(0);
 }
}

export async function runScenes(directory){
 const {VISION_DATA,VISION_REGISTRATION_SHA256,VISION_SAMPLES,VISION_RECORDINGS_SHA256}=process.env;
 const media=await loadFrozenMedia(VISION_DATA,VISION_REGISTRATION_SHA256);
 const recordings=await readSamples(VISION_SAMPLES,VISION_RECORDINGS_SHA256);
 const root=await freshDirectory(directory),playback=await localPlayback();
 const rows=[];
 try{
  const revision=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  const sources={};
  for(const file of ['qualify-visual-local','visual-local-audio','visual-fixture-adapter','visual-local-playback','visual-speech-samples'])
   sources[file]=sha(await readFile(new URL('./'+file+'.mjs',import.meta.url)));
  const plan={revision,sources,registeredAt:new Date().toISOString(),playback:playback.info,
   media:VISION_REGISTRATION_SHA256,recordings:VISION_RECORDINGS_SHA256,orderSeed:media.stamp.orderSeed,
   repeats:media.stamp.repeats,variants:scenarios,kind:'software-wiring-only'};
  await save(join(root,'plan.json'),plan);
  for(let repeat=0;repeat<plan.repeats;repeat++){
   const order=[...scenarios].sort((a,b)=>sha(a+repeat+plan.orderSeed).localeCompare(sha(b+repeat+plan.orderSeed)));
   for(const scenario of order){
    let result;
    try{result=await exerciseScene({media,scenario,recordings,playback});}
    catch(error){result={scenario,status:'failed',error:String(error.message).slice(0,512)};}
    const digest=await save(join(root,'case-'+rows.length+'.json'),result);
    const summary={repeat,scenario,digest,status:result.status,turns:result.evidence?.length??0,error:result.error};
    rows.push(summary);
    await appendFile(join(root,'index.ndjson'),JSON.stringify(summary)+'\n',{mode:0o600});
    console.log(JSON.stringify(summary));
   }
  }
  const failures=rows.filter(row=>row.status!=='pass').length;
  await save(join(root,'report.json'),{plan,rows,failures,providerRecognition:false,humanAcceptance:false,physicalAudio:false});
  if(failures)process.exitCode=2;
  return {attempts:rows.length,failures};
 }finally{await playback.close();}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)
 console.log(JSON.stringify(await runScenes(process.argv[2])));
