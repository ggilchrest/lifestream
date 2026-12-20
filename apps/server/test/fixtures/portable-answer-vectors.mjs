import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readHealthAnswer} from '../../dist/runtime/health-answer-read.js';
import {sleepHistorySessions,sleepSessions,sleepSourceKey} from '../../../../packages/runtime/dist/mobile-context/sleep.js';
const src=(namespace)=>({collector:'healthKit',namespace,upstreamId:'synthetic'});
const iso=(at)=>new Date(at).toISOString();
const sleep=(id,start,end,stage,source='a')=>({recordId:id,recordType:'SleepSegment',source:src(source),record:{startAt:start,endAt:end,stage,classification:'measured'}});
const point=(id,at,value)=>({recordId:id,recordType:'HealthMeasurement',source:src('a'),record:{measure:'heartRate',unit:'beatsPerMinute',startAt:at,value}});
const base=Date.parse('2026-03-08T06:00:00Z'), m=60000;
const sleeps=[
 sleep('bed',iso(base),iso(base+120*m),'inBed'),sleep('deep',iso(base),iso(base+60*m),'deep'),
 sleep('awake',iso(base+30*m),iso(base+70*m),'awake'),sleep('rem',iso(base+60*m),iso(base+120*m),'rem'),
 sleep('alt',iso(base),iso(base+240*m),'coreLight','b'),sleep('unknown',iso(base+210*m),iso(base+220*m),'unknown')
];
const records=[...sleeps,point('before','2026-03-08T05:59:59.999Z',999),point('a','2026-03-08T06:15:00Z',60),point('b','2026-03-08T06:15:00Z',80),point('c','2026-03-08T08:00:00Z',100)];
const db={connection:{prepare:()=>({all:()=>[{enrollment_id:'eligible'},{enrollment_id:'denied'}]})}};
const repoFor=(rows)=>({enrollment:(_,id)=>id,answerSetting:id=>id==='eligible',query:(_,q)=>{assert.equal(q.enrollmentId,'eligible');return {records:rows,nextCursor:null};}});
const read=(rows,day='2026-03-08',now=Date.parse('2026-11-05T12:00:00Z'),fn=readHealthAnswer)=>fn(db,repoFor(rows),{principalId:'synthetic'},'assistant','heart rate and sleep detail '+day,now,'America/Chicago');
const actual=[];const observe=fn=>{const value=fn();actual.push(value);return value;};
const spring=observe(()=>read(records));assert.match(spring,/mean 80 across 3/);assert.match(spring,/latest 100/);assert.doesNotMatch(spring,/999/);
const summaries=observe(()=>sleepHistorySessions(sleeps,iso(base),iso(base+300*m)));
assert.equal(summaries.length,2);assert.deepEqual(summaries[0].lineage,['awake','bed','deep','rem']);assert.equal(summaries[0].asleepMs,80*m);assert.equal(summaries[0].recordedAwakeEpisodes,1);assert.equal(summaries[0].conflictingStages,true);
observe(()=>sleepSessions(sleeps,iso(base),iso(base+300*m),sleepSourceKey(src('b'))));
observe(()=>sleepHistorySessions([],iso(base),iso(base+300*m)));
const fall=observe(()=>read([point('x','2026-11-01T06:30:00Z',60),point('y','2026-11-01T07:30:00Z',80),point('z','2026-11-01T07:30:00Z',90)],'2026-11-01'));
assert.match(fall,/latest 90/);
const partial=observe(()=>read(Array.from({length:10001},(_,i)=>point('id'+i,'2026-03-08T06:15:00Z',i===10000?999:60))));assert.match(partial,/Partial window/);assert.doesNotMatch(partial,/999/);
const rng=(()=>{let x=17;return ()=>((x=(Math.imul(x,1664525)+1013904223)>>>0)/2**32);})();
for(let t=0;t<100;t++){const rows=Array.from({length:Math.floor(rng()*100)},(_,i)=>{const a=Math.floor(rng()*3000),b=a+1+Math.floor(rng()*200);return sleep('r'+i,iso(base+a*m),iso(base+b*m),['inBed','awake','deep','rem','coreLight','asleepUnspecified','unknown'][Math.floor(rng()*7)],['a','b','c'][Math.floor(rng()*3)]);});observe(()=>sleepHistorySessions(rows,iso(base+20*m),iso(base+3100*m)));}
 // Historical read compatibility (the normal repository does not revalidate stored
 // record JSON). New ingestion rejects these shapes; the answer owner preserves
 // the A outcome for already-eligible rows and distinguishes preflight control.
 const reviewBase=Date.parse('2026-11-01T00:00:00Z'),t=(n)=>iso(reviewBase+n*m);
 const rw0=t(-600),rw1=t(3000),reviewCases=[
  ['zero-length-record',[sleep('r1',t(10),t(10),'deep'),sleep('r2',t(0),t(60),'coreLight')],true,['r1','r2']],
  ['inverted-record-negative-count',[sleep('r1',t(50),t(20),'deep'),sleep('r2',t(0),t(60),'deep')],true,['r1','r2']],
  ['unparseable-time-dropped',[sleep('r1','not-a-time',t(20),'deep'),sleep('r2',t(0),t(60),'rem')],false,['r2']],
  ['unknown-stage-string',[sleep('r1',t(0),t(60),'napping'),sleep('r2',t(60),t(90),'unknown')],true,['r1','r2']],
  ['source-key-utf16-order-astral-vs-bmp',[sleep('x1',t(0),t(60),'deep','\u{1F600}x'),sleep('y1',t(0),t(30),'rem','\uFF5Ax')],false,['x1']],
  ['equal-start-ties-and-duplicate-ids',[sleep('r2',t(0),t(30),'deep'),sleep('r1',t(0),t(20),'rem'),sleep('r1',t(0),t(20),'rem')],false,['r1','r2']],
  ['lineage-utf16-sort',[sleep('\u{1F600}',t(0),t(10),'deep'),sleep('\uFF5A',t(10),t(20),'deep'),sleep('Z',t(20),t(30),'deep'),sleep('a',t(30),t(40),'deep')],false,['Z','a','\u{1F600}','\uFF5A']],
 ];
  for(const [id,rows,_legacy,lineage] of reviewCases){
  const b=observe(()=>sleepHistorySessions(rows,rw0,rw1));
  assert.deepEqual(b.flatMap(s=>s.lineage),lineage,id);
  observe(()=>read(rows,'2026-10-31'));
 }
 {
  assert.throws(()=>sleepSessions([],t(0),iso(reviewBase+32*86400000)),{message:'mobile_query_window_invalid'});
  assert.throws(()=>sleepHistorySessions([],t(0),iso(reviewBase+367*86400000)),{message:'mobile_query_window_invalid'});
  assert.throws(()=>sleepHistorySessions([],t(60),t(0)),{message:'mobile_query_window_invalid'});
  assert.equal(sleepHistorySessions([],t(0),iso(reviewBase+366*86400000))[0].state,'unknown');
 }
 const overBound=Array.from({length:10001},(_,i)=>sleep('id'+i,t(0),t(60),'deep'));
 const oldDirect=observe(()=>sleepHistorySessions(overBound,rw0,rw1));
 assert.equal(oldDirect[0].lineage.length,10001);
 const malformedSamples=[point('valid','2026-11-01T06:30:00.000Z',60),point('bad-time','not-a-time',999),
  point('bad-value','2026-11-01T07:00:00.000Z',NaN),point('infinite','2026-11-01T07:00:00.000Z',Infinity),
  point('tie','2026-11-01T06:30:00Z',80)];
 const filtered=observe(()=>read(malformedSamples,'2026-11-01'));
 assert.match(filtered,/mean 70 across 2 samples/);assert.match(filtered,/latest 80 at 2026-11-01T06:30:00Z/);
// Frozen exact selected6 control outputs (all 100 ordered randomized and legacy/date/limit cases).
const digest=createHash('sha256').update(JSON.stringify(actual)).digest('hex');
assert.equal(digest,'348fc94996b87228ae7295d570f4da3b4af9a7e6f6e3851a68e42c434b43df4d');
