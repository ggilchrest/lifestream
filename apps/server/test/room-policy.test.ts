import {test} from 'node:test';
import assert from 'node:assert/strict';
import {RoomDwell,validRules} from '../src/runtime/room-policy.ts';

const rules={pollMs:200,dwellMs:800,hysteresisMs:400,cooldownMs:1200,maxAgeMs:6000,minimumConfidence:0.8};
const sample=(revision:number,spaceRef='shop',observedAt=1000)=>({spaceRef,observedAt,until:observedAt+4000,
 confidence:0.88,revision,basisDigest:revision.toString(16).padStart(64,'0')});
const create=()=>new RoomDwell(rules,'shop','hall');
function source(){
 const f=create();
 const here=sample(1);
 assert.equal(f.observe(here,1000),'atSource');
 assert.equal(f.observe(here,1400),'atSource');
 return f;
}
const moved=sample(2,'hall',1500);
test('a fresh supported transition must dwell and be confirmed by the same current evidence',()=>{
 const f=source();
 assert.equal(f.observe(moved,1500),'dwelling');
 assert.equal(f.observe(moved,1899),'dwelling');
 assert.equal(f.observe(moved,2299),'dwelling');
 assert.equal(f.observe(moved,2300),'ready');
 assert.equal(f.confirms(sample(3,'hall',2300),2300),false);
 assert.equal(f.confirms(moved,2300),true);
 assert.equal(f.confirms(moved,moved.until),false);
 assert.equal(f.confirms({...moved,spaceRef:'shop'},2400),false);
 assert.equal(f.confirms({...moved,basisDigest:'e'.repeat(64)},2400),false);
});
test('short origin, missing baseline, out of order updates, interruption and destination changes require a fresh origin',()=>{
 for(const first of [null,sample(1,'other'),sample(1,'hall')]){
  const f=create();f.observe(first,1000);
  assert.equal(f.observe(moved,1500),'awaitingSource');
  assert.equal(f.observe(moved,2300),'awaitingSource');
 }
 const early=create();early.observe(sample(1),1250);
 assert.equal(early.observe(moved,1500),'awaitingSource');
 for(const change of [null,{confidence:0.5},{confidence:NaN},{confidence:1.1},{spaceRef:'other'},
  {until:1700},{observedAt:1900},{revision:1},{revision:4},{revision:1.2},{basisDigest:'x'},
  {revision:3,observedAt:500},{basisDigest:'c'.repeat(64)}]){
  const f=source();f.observe(moved,1500);
  f.observe(change===null?null:{...moved,...change},1800);
  assert.equal(f.observe(moved,2300),'awaitingSource');
  assert.equal(f.confirms(moved,2300),false);
 }
});
test('changes during dwell restart stability and oscillation cannot satisfy cooldown',()=>{
 const f=source();f.observe(moved,1500);
 const again=sample(3,'shop',1600);
 f.observe(again,1600);
 assert.notEqual(f.observe(sample(4,'hall',2050),2050),'ready');
 assert.notEqual(f.observe(sample(4,'hall',2050),2850),'ready');
 const other=source();other.observe(moved,1500);
 other.observe(again,1600);other.observe(again,2180);other.observe(again,2600);other.observe(again,2801);
 const next=sample(4,'hall',2810);
 assert.equal(other.observe(next,2810),'dwelling');
 other.observe(next,3200);
 const refresh=sample(5,'hall',3380);
 other.observe(refresh,3380);
 assert.equal(other.observe(refresh,3610),'ready');
 assert.equal(other.confirms(next,3610),false);
 assert.equal(other.confirms(refresh,3610),true);
});
test('a long sampling gap, clock regression or a missed intermediate revision cannot count as continuous dwell',()=>{
 for(const jump of [1400,2600]){
  const f=source();f.observe(moved,1500);
  assert.equal(f.observe(moved,jump),'awaitingSource');
 }
 const f=source();assert.equal(f.observe(sample(3,'hall',1500),1500),'awaitingSource');
});
test('thresholds must be deliberately selected and interpretable',()=>{
 assert.ok(validRules(rules));
 for(const value of [null,{}, {...rules,minimumConfidence:undefined},{...rules,pollMs:0},
  {...rules,cooldownMs:0},{...rules,hysteresisMs:-1},{...rules,dwellMs:90000},
  {...rules,minimumConfidence:1.001},{...rules,maxAgeMs:250}])assert.equal(validRules(value),false);
 const f=new RoomDwell({...rules,minimumConfidence:null},'shop','hall');
 assert.equal(f.observe(sample(1),1000),'awaitingSource','a measured confidence needs an explicit threshold');
 assert.equal(f.observe({...sample(2),confidence:null},1400),'atSource');
});

test('a delayed location read uses its poll slot once without overlapping reads or stretching the gap limit', async t=>{
 const {RoomFollowing}=await import('../src/runtime/room-following.ts');
 const {performance}=await import('node:perf_hooks');
 const start=10000;
 t.mock.timers.enable({apis:['Date','setTimeout','setInterval'],now:start});
 t.mock.method(performance,'now',()=>Date.now()-start);
 const advance=async(ms:number)=>{t.mock.timers.tick(ms);await new Promise<void>(resolve=>setImmediate(resolve));};
 const starts:number[]=[];
 let finish!:(spaceRef:string,revision:number)=>void,reading=false;
 const source={principalId:'owner',sessionId:'shop'};
 const receiver={principalId:'owner',sessionId:'hall'};
 const binding={revision:1,siteRef:'site',externalEntityId:'person',sourceRef:'sensor',personLabel:'Test user'};
 const host={
  deployment:{enabled:true,rules,
   resolve:({sessionId}:{sessionId:string})=>({...binding,label:sessionId,spaceRef:sessionId}),
   provider:{kind:'local',replay:true,read:()=>{
    assert.equal(reading,false);
    starts.push(Date.now()-start);
    reading=true;
    return new Promise(resolve=>{
     finish=(spaceRef,revision)=>{
      reading=false;
      resolve({...binding,spaceRef,revision,state:'qualified',confidence:0.9,observedAt:Date.now(),
       until:Date.now()+4000,evidenceRef:'observation-'+revision});
     };
    });
   }},
   reserve(){assert.fail('No move should be attempted');}},
  handoff:{
   receive:()=>({readinessId:'ready',expiresAt:new Date(start+30000).toISOString()}),
   prepare:()=>({reviewId:'review',request:{payload:{contextBoundary:{sha256:'synthetic'}}}}),
   followingReady:()=>true,followingCurrent:()=>true,mayReceive:()=>true,discardFollowing(){},cancel(){}
  },
  scope:(context:typeof source)=>({endpointId:context.sessionId,revision:1,scope:{},current:()=>true}),
  permit:()=>true,changed(){},audio:{}
 };
 const follow=new RoomFollowing(host as any);
 t.after(()=>follow.close());
 const stage=()=>follow.perform(source as any,'assistant',undefined,'status').stage;
 follow.perform(receiver as any,'assistant',undefined,'receive');
 follow.perform(source as any,'assistant',undefined,'review','ready');
 follow.perform(source as any,'assistant',undefined,'enable','review');
 await advance(125);finish('shop',1);await advance(0);
 assert.equal(stage(),'atSource');
 await advance(74);assert.deepEqual(starts,[0]);
 await advance(1);assert.deepEqual(starts,[0,200]);
 // A 500 ms read is slow but within the 600 ms continuity window.
 // Sleeping the full 200 ms after the first result would create a 700 ms gap.
 await advance(500);assert.deepEqual(starts,[0,200]);
 finish('hall',2);await advance(0);assert.equal(stage(),'dwelling');
 // No synthetic catch-up samples. A real gap still ends the dwell.
 await advance(1);assert.deepEqual(starts,[0,200,701]);
 await advance(601);assert.equal(starts.length,3);
 finish('hall',3);await advance(0);assert.equal(stage(),'awaitingSource');
 follow.withdraw(source.sessionId);
 await advance(1000);assert.equal(starts.length,3);assert.equal(stage(),'off');
});
