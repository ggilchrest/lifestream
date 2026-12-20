import type {Database, MobileContextRepository} from '@lifestream/storage-sqlite';
import type {MobileAccess} from '@lifestream/storage-sqlite';
import type {HealthMeasurement,SleepSegment} from '@lifestream/contracts/mobile-context';
import {sleepHistorySessions,type SleepEvidence} from '@lifestream/runtime/mobile-context/sleep';

const day=86400000;
const mean=(sum:number,count:number)=>Math.round(sum/count*100)/100;
export function healthQuestion(text:string){
 return /\b(health|sleep|slept|rested|vitals?|heart|pulse|bpm|breath(?:ing|s)?|respirat\w*|hrv|sdnn|rmssd|workouts?|exercise|steps|calories|fitness|overnight|blood pressure|oxygen|wearable|apple watch)\b/i.test(text);
}

type Stats={count:number;sum:number;min:number;max:number;latestAt:string;latest:number};
const sleepTopic=/\b(?:sleep\w*|slept|bedtime|awake|waking|naps?|rested|insomnia)\b/i;
const restingRate = /\bresting(?:\s*(?:heart\s*rate|pulse|bpm))?\b/gi;
const variability = /\b(?:heart\s*rate\s+variability|hrv\w*|sdnn|rmssd|variability)\b/gi;
function measurementTopics(text:string){
 const topics:string[]=[];
 // Consume qualified measures first. A separate mention of ordinary pulse still counts.
 const remaining=text.replace(restingRate,()=>{topics.push('restingHeartRate');return ' ';})
   .replace(variability,()=>{topics.push('hrvSDNN');return ' ';});
 if(/\b(?:heart\s*rate|pulse|bpm)\b/i.test(remaining))topics.push('heartRate');
 if(/\b(?:respirat\w*|breath\w*)\b/i.test(text))topics.push('respiratoryRate');
 return [...new Set(topics)];
}

function healthCalendar(zone:unknown){
 let format:Intl.DateTimeFormat|undefined;
 if(typeof zone==='string' && zone.length>0 && zone.length<=128){
  try{
   format=new Intl.DateTimeFormat('en-CA',{timeZone:zone,calendar:'iso8601',numberingSystem:'latn',
    year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
  }catch{/* Older endpoints may omit a usable time zone. */}
 }
 const timeZone=format?.resolvedOptions().timeZone??'UTC';
 const basis=format?timeZone:'UTC (endpoint time zone unavailable)';
 function civilHour(at:number):string{
  if(!format||timeZone==='UTC')return new Date(at).toISOString().slice(0,13);
  const parts=Object.fromEntries(format.formatToParts(at).map(part=>[part.type,part.value]));
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}`;
 }
 function boundary(civil:number):number{
  if(timeZone==='UTC')return civil;
  // Find the first instant reaching the requested civil hour, including midnight gaps.
  // The date arithmetic in the caller takes place on calendar labels, not UTC instants.
  const target=new Date(civil).toISOString().slice(0,13);
  let lo=civil-day,hi=civil+day;
  while(hi-lo>1){
   const mid=lo+Math.floor((hi-lo)/2);
   if(civilHour(mid)<target)lo=mid;else hi=mid;
  }
  return hi;
 }
 return {basis,date:(at:number)=>civilHour(at).slice(0,10),boundary};
}
// Carry only typed topics and dates across a follow-up, never free-form assistant text.
const timeScope=/\b(?:\d{4}-\d{2}-\d{2}|(?:last|past|previous)\s+(?:\d{1,3}\s+days?|week|month|night)|today|yesterday)\b/gi;
function followUp(text:string){
 const rest=text.toLowerCase().replace(timeScope,' ').replace(/\b(?:what|how|about|and|as|for|compare|that|those|them|the|to|on|in|over|during|was|were|it|then|instead|daily|details?|more|tell|me|please|trend|break|down|by|day)\b/g,'');
 return text.trim().length>0 && /^[\s?.,!-]*$/.test(rest);
}
export function healthLookupQuestion(question:string,history:string|undefined){
 const explicit=healthQuestion(question)||sleepTopic.test(question);
 if(!followUp(question)&&!(explicit&&/^(?:and\b|how about|what about)/i.test(question)))return explicit?question:undefined;
 if(!history)return explicit?question:undefined;
 try{
  const decoded=JSON.parse(history);
  const turns=Array.isArray(decoded)?decoded:decoded?.turns;
  if(!Array.isArray(turns))return explicit?question:undefined;
  let period=question.match(timeScope)?.slice(0,2),topic=explicit?['health']:undefined;
  for(const turn of turns.slice().reverse()){
   if(turn?.role!=='user'||typeof turn.text!=='string')continue;
   const text=turn.text;
   if(!healthQuestion(text)&&!sleepTopic.test(text)&&!followUp(text))break;
   period??=text.match(timeScope)?.slice(0,2);
   if(healthQuestion(text)||sleepTopic.test(text)){
    const focus=[...(sleepTopic.test(text)?['sleep']:[]),...measurementTopics(text)];
    topic??=focus.length?focus:['health'];
    break;
   }
  }
  if(!topic)return;
  return [question,...(explicit?[]:topic),...(!question.match(timeScope)?period??[]:[])].join(' ');
 }catch{return explicit?question:undefined;}
}
function examples<T>(rows:readonly T[],limit:number):T[]{
 if(rows.length<=limit)return [...rows];
 return Array.from({length:limit},(_,i)=>rows[Math.round(i*(rows.length-1)/(limit-1))]!);
}
function healthReport(question:string,measurements:Map<string,Map<string,Stats>>,sleep:SleepEvidence[],start:number,end:number,visible:number,partial:boolean,calendar:ReturnType<typeof healthCalendar>,calendarDay:boolean){
 const startAt=new Date(start).toISOString(),endAt=new Date(end).toISOString();
 const focus=measurementTopics(question),asksSleep=sleepTopic.test(question);
 const all=focus.length===0&&!asksSleep;
 const exactDay=calendarDay||end-start<=day,detail=exactDay||/\b(?:detail\w*|trend\w*|compare|daily|each|range|stage\w*)\b/i.test(question);
 const lines=[`Shared Health records, UTC bounds, ${startAt} through ${endAt}. ${visible} readable records. Calendar dates use ${calendar.basis}. Missing readings mean unknown. ${partial?'Partial window. ':''}Use only these observations. Distinguish recorded estimates from unobserved time.`];
 const available=[...measurements.keys()];
 if(sleep.length)available.push('sleep');
 if(available.length)lines.push('Available in this window: '+available.join(', ')+'.');
 for(const [key,bins] of measurements){
  if(!all&&!focus.includes(key.split(' ')[0]!))continue;
  const dates=[...bins].sort(([a],[b])=>a.localeCompare(b));
  if(!dates.length)continue;
  const total=dates.reduce((n,[,v])=>n+v.count,0);
  const [,latest]=dates.at(-1)!;
  lines.push(`${key} mean ${mean(dates.reduce((n,[,v])=>n+v.sum,0),total)} across ${total} samples on ${dates.length} observed dates. Range ${Math.min(...dates.map(([,v])=>v.min))} to ${Math.max(...dates.map(([,v])=>v.max))}; latest ${latest.latest} at ${latest.latestAt}.`);
  if(/\b(?:trend\w*|compar\w*|chang\w*)\b/i.test(question)&&dates.length>=2){
   const n=Math.floor(dates.length/2);
   const periods=[dates.slice(0,n),dates.slice(-n)];
   lines.push('Earlier and later observed-date groups: '+periods.map(period=>{
    const samples=period.reduce((count,[,v])=>count+v.count,0);
    return period[0]![0]+' to '+period.at(-1)![0]+' mean '+mean(period.reduce((sum,[,v])=>sum+v.sum,0),samples)+' ('+samples+' samples)';
   }).join('; ')+'.');
  }
  if(detail||focus.length)lines.push('Observed date, samples, mean, min, max: '+examples(dates,all?3:6).map(([d,v])=>[d,v.count,mean(v.sum,v.count),v.min,v.max].join(' ')).join('; ')+(dates.length>(all?3:6)?' (representative dates).':'.'));
 }
 for(const measure of focus){
  if(!available.some(key=>key.startsWith(measure+' (')))lines.push('No readable '+measure+' samples in this window.');
 }
 if(all||asksSleep){
  const sessions=sleepHistorySessions(sleep,startAt,endAt).filter(x=>x.state==='recorded');
  const nights=new Map<string,number>();
  for(const s of sessions){
   if(s.asleepMs===null)continue;
   const date=calendar.date(Date.parse(s.endAt));
   nights.set(date,(nights.get(date)??0)+s.asleepMs);
  }
  const dates=[...nights].sort(([a],[b])=>a.localeCompare(b));
  if(!sessions.length)lines.push('No readable sleep segments in this window. Sleep time is unknown.');
  else{
   lines.push(`Recorded sleep sessions: ${sessions.length}. Dates with recorded asleep time: ${dates.length} (by session end date, ${calendar.basis}). Use one stable source for overlaps.`);
   if(dates.length){
    const mins=dates.map(([,ms])=>ms/60000);
    lines.push(`Asleep minutes per observed date: mean ${mean(mins.reduce((sum,n)=>sum+n,0),mins.length)}, min ${Math.round(Math.min(...mins))}, max ${Math.round(Math.max(...mins))}. Unobserved nights excluded. Recorded date and asleep minutes: ${examples(dates,asksSleep?6:3).map(([d,ms])=>d+' '+Math.round(ms/60000)).join('; ')}.`);
   }else lines.push('Only non-asleep or unclassified intervals were recorded. Asleep duration is unknown.');
   if(asksSleep||exactDay||all){
    const selected=all&&!exactDay?sessions.slice(-1):examples(sessions,exactDay?6:detail?4:3);
    lines.push('Session examples (UTC start/end, recorded minutes): '+selected.map(s=>JSON.stringify({from:s.startAt,to:s.endAt,asleepMinutes:s.asleepMs===null?null:Math.round(s.asleepMs/60000),awakeMinutes:s.awakeMs===null?null:Math.round(s.awakeMs/60000),...(detail?{stageMinutes:Object.fromEntries(Object.entries(s.stageMs).map(([k,v])=>[k,Math.round(v/60000)]))}:{})})).join('; ')+'.');
    if(selected.length<sessions.length)lines.push('Additional sessions are included in the totals.');
   }
  }
 }
 return lines.join('\n');
}
export function readHealthAnswer(db:Database,repo:MobileContextRepository,access:MobileAccess,assistant:string,question:string,now:number,timeZone?:string){
 const enrolled=db.connection.prepare("SELECT enrollment_id,configuration_json FROM mobile_context_enrollments WHERE principal_id=? AND collector IN ('healthKit','healthConnect') AND source_namespace IS NOT NULL ORDER BY enrollment_id").all(access.principalId);
 const dates=question.match(/\b\d{4}-\d{2}-\d{2}\b/g)?.slice(0,2)??[];
 const begin=Date.parse(dates[0]??''),finish=Date.parse(dates[1]??dates[0]??'');
 const requested=question.match(/\b(?:last|past|previous)\s+(\d{1,3})\s+days?\b/i);
 const days=requested?Math.max(1,Math.min(366,Number(requested[1]))):/\b(?:last|past|previous) week\b/i.test(question)?7:/\b(?:last|past|previous) month\b/i.test(question)?30:31;
 const calendar=healthCalendar(timeZone);
 const todayLabel=Date.parse(calendar.date(now)+'T00:00:00Z');
 const yesterday=/\byesterday\b/i.test(question);
 const lastNight=/\b(?:last|previous) night\b/i.test(question);
 const end=Number.isFinite(finish)?Math.min(now+1,calendar.boundary(finish+day)):yesterday?calendar.boundary(todayLabel):lastNight?Math.min(now+1,calendar.boundary(todayLabel+day/2)):now+1;
 // The upper bound is exclusive. Derive a rolling start from that same bound.
 const start=Number.isFinite(begin)?calendar.boundary(begin):lastNight?calendar.boundary(todayLabel-day/2):yesterday?calendar.boundary(todayLabel-day):/\btoday\b/i.test(question)?calendar.boundary(todayLabel):end-days*day;
 if(end-start>366*day)return 'The requested period exceeds 366 days. Ask for a narrower date range.';
 if(end<=start)return 'No past time window matches the requested dates.';
 const seen=new Set<string>();
 const measurements=new Map<string,Map<string,Stats>>(),sleep:SleepEvidence[]=[];
 let visible=0,partial=false;
 for(const e of enrolled){
  if(!repo.answerSetting(repo.enrollment(access,String(e.enrollment_id)),assistant))continue;
  for(let from=start;from<end;from+=31*day){
   if(from-start>=366*day){partial=true;break;}
   let cursor:string|null=null;
   do{
    const page:ReturnType<MobileContextRepository['query']>=repo.query(access,{schemaVersion:'1.0.0',assistantId:assistant,enrollmentId:String(e.enrollment_id),startAt:new Date(from).toISOString(),endAt:new Date(Math.min(end,from+31*day)).toISOString(),pageSize:100,...(cursor?{cursor}:{})});
    for(const item of page.records){
     if(seen.has(item.recordId))continue;
     seen.add(item.recordId);
     if(visible===10000){partial=true;break;}
     visible++;
     if(item.recordType==='SleepSegment'){sleep.push({record:item.record as SleepSegment,source:item.source,recordId:item.recordId});continue;}
     const r=item.record as HealthMeasurement,key=r.measure+' ('+r.unit+')';
     const bins=measurements.get(key)??new Map<string,Stats>();measurements.set(key,bins);
     for(const sample of r.samples??(r.value===undefined?[]:[{at:r.startAt,value:r.value}])){
      const at=Date.parse(sample.at);if(!Number.isFinite(at)||at<start||at>=end||!Number.isFinite(sample.value))continue;
      const date=calendar.date(at),value=sample.value;
      const bin=bins.get(date)??{count:0,sum:0,min:value,max:value,latestAt:sample.at,latest:value};
      bin.count++;bin.sum+=value;bin.min=Math.min(bin.min,value);bin.max=Math.max(bin.max,value);
      if(at>=Date.parse(bin.latestAt)){bin.latestAt=sample.at;bin.latest=value;}bins.set(date,bin);
     }
    }
    cursor=page.nextCursor;
   }while(cursor&&!partial);
   if(partial)break;
  }
  if(partial)break;
 }
 return healthReport(question,measurements,sleep,start,end,visible,partial,calendar,yesterday||lastNight||dates.length===1);
}
