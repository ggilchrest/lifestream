// Observe transport and software delivery only. There is no acoustic
// first-word or stop observation in a headless browser.
export const pressureConditions=Object.freeze(['standalone','connected','worker','history','backup']);
const finite=x=>Number.isFinite(x)&&x>=0;
const stat=values=>{
 const series=values.filter(finite).sort((a,b)=>a-b);
 const at=q=>series[Math.ceil(q*series.length)-1]??null;
 return {count:series.length,missing:values.length-series.length,p50:at(.5),p95:series.length>=20?at(.95):null,max:at(1)};
};
const duration=(row,a,b)=>finite(row[a])&&finite(row[b])&&row[b]>=row[a]?row[b]-row[a]:null;
const routeNames=['profile','bundle','authority','subscription','read'];

function metric(rows,field){
 const values=rows.map(row=>typeof field==='string'?row[field]:field(row));
 return stat(values);
}

export function scoreTurns(env,attempts,count){
 if(!pressureConditions.includes(env.name)||!Number.isInteger(count)||count<1||count>200||
   !Array.isArray(attempts)||attempts.length!==count*2+1)throw Error('Invalid predeclared turn series.');
 if(![env.calibration,env.final].every(x=>finite(x?.uncertainty)&&Number.isFinite(x.offset)))throw Error('No clock calibration.');
 const uncertainty=Math.max(env.calibration.uncertainty,env.final.uncertainty)+Math.abs(env.calibration.offset-env.final.offset);
 const issues=new Set();
 const inventory=env.inventory??'single';
 if(!['single','refreshed'].includes(inventory))throw Error('Unsupported inventory.');
 const world={current:0,stale:0,expiring:0,partial:0,unknown:0,unavailable:0,unreported:0};
 const cold=[],warm=[],barge=[];
 let failed=0,censored=0,completed=0,interrupted=0,packetsAfterStop=0,packetsRetiredByPlayer=0,scheduledAfterStop=0;
 for(const [idx,row] of attempts.entries()){
  const stopping=idx>0&&idx%2===0;
  if(row.ordinal!==idx||row.phase!==(idx?'warm':'cold')||row.kind!==(stopping?'stop':'ordinary'))
   throw Error('Missing, duplicate or reordered attempt.');
  (stopping?barge:idx?warm:cold).push(row);
  if(row.outcome==='failed'||row.outcome==='censored'){
   issues.add('incomplete');
   if(row.outcome==='failed')failed++;else censored++;continue;
  }
  if(row.outcome!==(stopping?'interrupted':'completed'))throw Error('Inconsistent outcome.');
  if(stopping)interrupted++;else completed++;
  const stages=['commitReceived','queueReleased','recognitionAt','transcribedAt','prepareStart','prepareEnd','requestAt','firstTokenAt','synthesisAt','firstPCMAt','arrivalMs','renderMs','elapsedMs'];
  if(stages.some((k,i)=>!finite(row[k])||i&&row[k]+uncertainty<row[stages[i-1]]))issues.add('clockOrStage');
  if(!row.preparedReads||!finite(row.preparedReadMs))issues.add('preparedReadMissing');
  if(!finite(duration(row,'memoryStart','memoryEnd'))||!['selected','empty','fallback'].includes(row.recall))issues.add('recallMissing');
  if(!Array.isArray(row.transport)||row.transport.some(x=>!routeNames.includes(x.route)||!finite(x.at)||!finite(x.durationMs)||x.success!==true))
   issues.add('gatewayTransport');
  if(env.name!=='standalone'){
   const state=row.worldState??'unreported';
   if(typeof state!=='string'||!Object.hasOwn(world,state))throw Error('Unknown world state.');
   world[state]++;
   if(!finite(duration(row,'worldStart','worldEnd'))||!row.qualified)issues.add('gatewayMissing');
   if(inventory==='refreshed'&&state!=='current')issues.add('currentInventoryMissing');
  }
  if(env.name==='standalone'&&(row.transport?.length||row.worldStart!==null||row.qualified!==null))issues.add('unexpectedGateway');
  if(env.name==='worker'&&!row.workerReads)issues.add('workerMissing');
  if(env.name==='history'&&env.history<256)issues.add('historyMissing');
  if(env.name==='backup'&&(!finite(row.snapshot?.start)||!finite(row.snapshot?.end)||row.snapshot.start>row.snapshot.end||
    !(row.snapshot.pages>0)||row.snapshot.start+row.prepareStart>=row.elapsedMs))issues.add('backupMissing');
  if(!finite(row.maxScheduledGapMs)||row.maxScheduledGapMs>1)issues.add('scheduledGap');
  if(stopping){
   if(!finite(row.stop?.localMs)||!finite(row.stop?.wireMs)||!finite(row.stopReachedAt)||
     !finite(row.stop?.requestedMs)||row.stop?.requestedMs<row.renderMs||!row.received)issues.add('stopMissing');
   if(!Number.isSafeInteger(row.stop?.lateFrames)||row.stop.lateFrames<0)issues.add('stopAccounting');
   else packetsAfterStop+=row.stop.lateFrames;
   if(row.stop?.quietAfterStop!==true||row.stop.retiredByPlayer!==row.stop.lateFrames||
     row.stop.scheduledAfterStop!==0)issues.add('latePlayback');
   if(Number.isSafeInteger(row.stop?.retiredByPlayer))packetsRetiredByPlayer+=row.stop.retiredByPlayer;
   if(Number.isSafeInteger(row.stop?.scheduledAfterStop))scheduledAfterStop+=row.stop.scheduledAfterStop;
  }else if(!Number.isInteger(row.expected)||row.expected<1||row.samples!==row.expected||row.received!==row.expected)
   issues.add('audioAccounting');
 }
 const measure=rows=>{
  const elapsed=(a,b)=>metric(rows,v=>duration(v,a,b));
  const routes=Object.fromEntries(routeNames.map(name=>{
   const calls=rows.flatMap(r=>(r.transport??[]).filter(x=>x.route===name));
   return [name,{calls:calls.length,toHeadersMs:metric(calls,'durationMs')}];
  }));
  const setup=metric(rows,row=>row.transport?.filter(x=>x.route==='profile'||x.route==='bundle')
    .reduce((n,x)=>n+(x.durationMs??NaN),0));
  return {n:rows.length,submissionToHostMs:metric(rows,'commitReceived'),admissionAndQueueMs:elapsed('commitReceived','queueReleased'),
   queueToRecognitionMs:elapsed('queueReleased','recognitionAt'),recognitionMs:elapsed('recognitionAt','transcribedAt'),
   preparationMs:elapsed('prepareStart','prepareEnd'),localPreparedReadMs:metric(rows,'preparedReadMs'),
   recallMs:elapsed('memoryStart','memoryEnd'),recallFallbacks:rows.filter(r=>r.recall==='fallback').length,
   gatewayMs:elapsed('worldStart','worldEnd'),routes,negotiationToHeadersMs:setup,
   requestMs:metric(rows,'requestAt'),firstUsefulTokenMs:metric(rows,'firstTokenAt'),
   firstSyntheticPcmMs:metric(rows,'firstPCMAt'),firstFrameMs:metric(rows,'arrivalMs'),
   firstBrowserRenderMs:metric(rows,'renderMs'),maxScheduledGapMs:metric(rows,'maxScheduledGapMs'),
   ...(env.name==='backup'?{copyMs:metric(rows,r=>r.snapshot?duration(r.snapshot,'start','end'):null)}:{}),
   ...(env.name==='worker'?{readerOperations:metric(rows,'workerReads')}:{}),
   ...(rows===barge?{localStopMs:metric(rows,r=>r.stop?.localMs),wireStopMs:metric(rows,r=>r.stop?.wireMs),
     producerStopMs:metric(rows,r=>finite(r.stopReachedAt)&&finite(r.stop?.requestedMs)?r.stopReachedAt-r.stop.requestedMs:null)}:{})};
 };
 const base=measure(cold),active=measure(warm),stops=measure(barge);
 if(count<20)issues.add('shortSeries');
 for(const [why,values,median,tail] of [
  ['tokenBudget',active.firstUsefulTokenMs,450,800],['preparedReadBudget',active.localPreparedReadMs,15,40],
  ['browserRenderBudget',active.firstBrowserRenderMs,900,1500],['localStopBudget',stops.localStopMs,150,250]]){
  if(values.missing||values.p50>median||values.p95!==null&&values.p95>tail)issues.add(why);
 }
 if(env.name!=='standalone'&&!(base.routes.profile.calls&&base.routes.bundle.calls&&base.routes.authority.calls&&base.routes.read.calls))
   issues.add('missingColdNegotiation');
 return {attempted:attempts.length,completed,interrupted,failed,censored,packetsAfterStop,packetsRetiredByPlayer,scheduledAfterStop,inventory,world,
  clockUncertaintyMs:uncertainty,cold:base,warm:active,interruptions:stops,issues:[...issues],
  firstAudibleWordMs:null,audibleStopMs:null,physicalAcceptance:false,providerAcceptance:false};
}
