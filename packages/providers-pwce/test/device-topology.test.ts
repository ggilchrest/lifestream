import {test} from 'node:test';
import assert from 'node:assert/strict';
import {topologyBundle as profile,topologyFixtures} from '../src/topology-bundle.ts';
import {mapDeviceTopology} from '../src/device-topology.ts';

const {profileId,profileVersion,bundleDigest}=profile;
const selection={siteRef:'home',sourceRef:'inventory',externalEntityId:'room',worldRef:'world',maxAgeMs:8000};
function sample():any{
 const now=Date.now(),stamp=(ms:number)=>new Date(now+ms).toISOString();
 return {worldRef:'world',environmentRef:'normal',siteRefs:['home'],queryMode:'current',knowledgeState:'current',
  authorityExpiresAt:stamp(5000),evaluatedAt:stamp(-2),items:[{eventTime:stamp(-250),recordedAt:stamp(-200),projectionRevision:'2',
   sourceRef:'inventory',subjectRef:'home::room',siteRef:'home',property:profile.property,basis:'observed',quality:'nominal',
   freshnessMs:10000,freshnessAccepted:true,knowledgeState:'current',freshnessState:'current',contradictions:[],evidenceRefs:['ref'],
   value:{profileId,profileVersion,bundleDigest,...structuredClone(topologyFixtures),revision:3}}]};
}
const read=(state:any)=>mapDeviceTopology(state,selection,new AbortController().signal);
test('only a qualified single-site inventory is projected, independently of local permission',async()=>{
 const data=sample(),result=await read(data);
 assert.equal(result.revision,3);assert.equal(result.resources.length,3);
 assert.equal(result.resources[2]?.status,'unavailable');
 assert.equal(result.expiresAt,Date.parse(data.authorityExpiresAt));
 data.items[0].value.nodes[0].resources[0].status='unavailable';
 assert.equal(result.resources[0]?.status,'ready');
 assert.doesNotMatch(JSON.stringify(result),/endpointId|microphoneAccess|leaseId|authorityContextRef/);
});
test('reject wrong site, stale support, duplicate physical entries and provider-selected authority',async()=>{
 for(const mutate of [
  (s:any)=>s.environmentRef='other',(s:any)=>s.items[0].sourceRef='other',
  (s:any)=>s.items[0].property='other',(s:any)=>s.items[0].freshnessAccepted=false,
  (s:any)=>s.items[0].eventTime=new Date(0).toISOString(),(s:any)=>s.authorityExpiresAt=new Date(0).toISOString(),
  (s:any)=>s.items[0].value.nodes.push(s.items[0].value.nodes[0]),
  (s:any)=>s.items[0].value.nodes[1].resources[0].resourceRef='microphone',
  (s:any)=>s.items[0].value.nodes[0].resources[0].leaseId='forged',
  (s:any)=>s.items[0].value.bundleDigest='0'.repeat(64),(s:any)=>s.items[0].value.revision=0]){
   const data=sample();mutate(data);await assert.rejects(read(data));
 }
});
