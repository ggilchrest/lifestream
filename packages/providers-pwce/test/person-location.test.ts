import {test} from 'node:test';
import assert from 'node:assert/strict';
import {locationBundle as pin,locationFixtures} from '../src/location-bundle.ts';
import {readPersonLocation} from '../src/person-location.ts';
const {profileId,profileVersion,bundleDigest}=pin;
const expected={worldRef:'world',siteRef:'site',externalEntityId:'person',sourceRef:'ble',maxAgeMs:8000};
const make=(raw:unknown)=>{
 const now=Date.now();
 const stamp=(delta:number)=>new Date(now+delta).toISOString();
 const item={knowledgeState:'current',basis:'observed',evidenceRefs:['ref'],sourceRef:'ble',value:raw,
  subjectRef:'site::person',siteRef:'site',eventTime:stamp(-1000),recordedAt:stamp(-900),property:pin.property,
  projectionRevision:'5',freshnessAccepted:true,freshnessMs:10000,freshnessState:'current',quality:'nominal',
  contradictions:[],limitations:[]};
 return {items:[item],queryMode:'current',sourceRevision:'2',worldRef:'world',environmentRef:'normal',
  siteRefs:['site'],evaluatedAt:stamp(-5),authorityExpiresAt:stamp(9000),knowledgeState:'current'};
};
const signal=new AbortController().signal;
const read=(v:unknown)=>readPersonLocation(v as any,expected,signal);
const ok={profileId,profileVersion,bundleDigest,...locationFixtures.values[1]};
test('only unambiguous qualified values with a known probability meaning become a room',async()=>{
 for(const row of [...locationFixtures.values,...locationFixtures.invalid]){
  const value={profileId,profileVersion,bundleDigest,...row};
  const result=await read(make(value));
  if(row===locationFixtures.values[0]||row===locationFixtures.values[1]){
   assert.ok(result);assert.equal(result.revision,5);
   assert.equal(result.confidence,row===locationFixtures.values[0]?null:0.91);
   assert.equal(result.until-result.observedAt,8000);
  }else assert.equal(result,null);
 }
});
test('a stale projection, different person, changed pin or conflicting source cannot support a destination',async()=>{
 for(const change of [{sourceRef:'other'},{subjectRef:'site::different'},{freshnessAccepted:false},
  {knowledgeState:'conflicted'},{freshnessMs:0},{projectionRevision:'x'},{quality:'uncertain'},
  {sourceRef:undefined},{evidenceRefs:[]},{contradictions:[{}]},{eventTime:new Date(0).toISOString()},
  {value:{...ok,bundleDigest:'a'.repeat(64)}},{value:{...ok,extra:true}}]){
  const slice=make(ok);Object.assign(slice.items[0]!,change);
  assert.equal(await read(slice),null);
 }
 for(const change of [{siteRefs:['other']},{queryMode:'asOf'},{environmentRef:'simulation'},{worldRef:'another'},
  {knowledgeState:'unavailable'},{authorityExpiresAt:new Date(0).toISOString()}])
  assert.equal(await read({...make(ok),...change}),null);
});
