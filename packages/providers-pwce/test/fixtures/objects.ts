import {canonicalJson} from '@lifestream/runtime/capabilities/schema-validation';
import {createHash,randomUUID} from 'node:crypto';
import {EXPECTED_PWCE_PROFILE,EXPECTED_PWCE_ARTIFACTS,EXPECTED_PWCE_GENERATED_CLIENT_SHA256} from '../../src/client.ts';
const operations=['context.getPreparedInputs','context.query','evidence.get','events.subscribe','authority.evaluate','authority.authorizeDispatch','authority.getGrants','capabilities.getSnapshot','capabilities.invoke','capabilities.getInvocation','trace.publish','health.get'];
const profile={...EXPECTED_PWCE_PROFILE,schemaStatus:'published',operationCatalog:operations.map(operation=>({operation}))},core={bundleId:profile.bundleId,bundleVersion:profile.bundleVersion,bundleDigest:profile.schemaDigest,artifacts:EXPECTED_PWCE_ARTIFACTS,generatedClient:{path:'src/gateway/generated-client.js',sha256:EXPECTED_PWCE_GENERATED_CLIENT_SHA256}};
import {PWCE_OBJECT_BUNDLE as contract} from '../../src/object-bundle.ts';
export const identity={assistantRef:'assistant.one',participantRefs:['owner'],endpointRef:'endpoint.one',audienceRef:'audience.private'};
export const siteRef='home.one',worldRef='world.personal.v1';
const hash=(input:unknown)=>createHash('sha256').update(canonicalJson(input)).digest('hex');
const future=(ms=25000)=>new Date(Date.now()+ms).toISOString();
export const source={siteRef,sourceRef:'source.one',spaceRef:'shop',resourceRef:'camera.one',
 sourceRevision:3,topologyRevision:4,status:'available' as const};
export const use={classification:'private' as const,retention:'ephemeral' as const,recipientRef:'local.fixture'};
export const capture={capability:'camera.captureFrame' as const,parameters:{
 sourceRef:source.sourceRef,spaceRef:source.spaceRef,purpose:'enrollment' as const,use,durationMs:1200,
 frameBudget:1 as const,lease:{resourceRef:source.resourceRef,topologyRevision:4,sourceRevision:3}}};
export const selector={externalEntityId:'sensor.one',property:'state',purpose:'currentReading' as const,maxAgeMs:4000};

export function objectFixture(){
 const calls:{path:string;body:Record<string,any>|null;trusted:boolean}[]=[];
 const authorityContextRef=randomUUID(),itemRef='pwce:item:'+randomUUID(),watchRef='pwce:watch:'+randomUUID();
 const state={current:true,pin:true,invalidated:false,reading:'first',contact:0,drop:false,refusal:'',tamper:(value:any)=>value,
  hook:async(_operation:string)=>{}};
 const snapshot={snapshotRef:randomUUID(),snapshotDigest:'3'.repeat(64),expiresAt:future(),grantRevision:8,
  permitted:['item.lookup','context.watch','camera.captureFrame','world.enrollItem','vision.identifySubject','world.searchForObject'],
  sources:[source],recipientRef:use.recipientRef,ownerBinding:'4'.repeat(64),profileRef:'configured'};
 const {snapshotDigest:ignored,...issued}=snapshot;
 snapshot.snapshotDigest=hash(issued);
 const item={itemRef,revision:1,siteRef,label:'tool'};
 const media={mediaRef:'pwce:frame:'+randomUUID(),siteRef,sourceRef:source.sourceRef,spaceRef:source.spaceRef,purpose:'enrollment',
  use,ownerBinding:snapshot.ownerBinding,acquiredAt:new Date().toISOString(),expiresAt:future(),integrity:'f'.repeat(64),limitations:[]};
 let approvalRef:string;
 const options={baseUrl:'http://fixture.local',token:'synthetic.workload',dispatcherToken:'trusted.fixture.only.0123456789012345',siteRefs:[siteRef],worldRef,
  recipientRef:use.recipientRef,profileRef:'configured',enabled:[...snapshot.permitted],replay:true,
  fetchImpl:async(url:URL|RequestInfo,init?:RequestInit)=>{
   const path=new URL(String(url)).pathname,body=init?.body?JSON.parse(String(init.body)):null;
   const operation=body?.operation;
   calls.push({path,body,trusted:!!new Headers(init?.headers).get('x-pwce-dispatcher-token')});
   await state.hook(operation);
   if(path===contract.routes.bundle)return Response.json(state.pin?contract:{...contract,bundleDigest:'wrong'});
   if(path==='/gateway/v1/profile')return Response.json(profile);
   if(path==='/gateway/v1/bundle')return Response.json(core);
   if(path==='/gateway/v1/authority')return Response.json({authorityContextRef,expiresAt:future(200000),siteRefs:[siteRef]});
   if(operation==='context.query'){
    const at=new Date().toISOString();
    return Response.json({profileId:profile.profileId,profileVersion:profile.profileVersion,
     worldRef,siteRef,executionEnvironmentRef:'normal',requestId:body.requestId,correlationId:body.correlationId,
     entityRef:siteRef+'::'+body.externalEntityId,property:body.property,sourceRevision:'7',
     evaluatedAt:at,invalidationCursor:'1',knowledgeState:'current',basis:'observed',evidenceRefs:['source.1'],
     limitations:[],eventTime:at,recordedAt:at,sourceRef:'source.one',freshnessMs:5000,freshnessState:'current',
     value:state.reading});
   }
   const {input,deadline,...echo}=body;
   const reply=(result:unknown)=>Response.json(state.tamper(structuredClone({...echo,evaluatedAt:new Date().toISOString(),result})));
   if(operation==='capabilities.snapshot')return reply(snapshot);
   if(operation==='item.match')return reply({candidates:[item],more:false});
   if(operation==='item.locate')return reply({state:'unavailable',itemRef,siteRef,revision:1,
     evaluatedAt:new Date().toISOString(),validUntil:future(4000),sightings:[],limitations:[]});
   if(operation==='watch.release')return reply({state:'released',watchRef});
   if(operation==='media.release')return reply({state:'released',mediaRef:input.mediaRef});
   if(operation==='media.check')return reply(media);
   if(operation.startsWith('watch.'))return reply({watchRef,selectorRevision:hash([snapshot.ownerBinding,selector]),purpose:selector.purpose,
     ownerBinding:snapshot.ownerBinding,expiresAt:future(4500),remainingEvents:4,state:state.invalidated&&operation!=='watch.create'?'invalidated':'active'});
   if(operation==='effect.propose'){
    const targets=[source],candidates:any[]=[],disposition='approvalRequired';
    return reply({actionRef:input.actionRef,snapshotRef:input.snapshotRef,snapshotDigest:input.snapshotDigest,
      reviewRef:randomUUID(),requestDigest:hash([snapshot.ownerBinding,input,targets,candidates,disposition]),
      capability:input.effect.capability,grantRevision:snapshot.grantRevision,expiresAt:snapshot.expiresAt,targets,candidates,disposition});
   }
   if(operation==='effect.decline')return reply({actionRef:input.actionRef,state:'declined'});
   if(operation==='effect.dispatch'){
    if(state.refusal)return Response.json({error:{code:state.refusal}},{status:409});
    approvalRef=input.approvalRef;
    state.contact++;
    if(state.drop)throw Error('Synthetic transport lost after action');
   }
   if(['effect.status','effect.dispatch','effect.cancel'].includes(operation)){
    const at=new Date().toISOString();
    return reply({actionRef:input.actionRef,requestDigest:input.requestDigest,approvalRef,
     capability:capture.capability,state:'completed',reason:'complete',progress:{frames:1,sources:1},startedAt:at,endedAt:at,
     output:{capability:capture.capability,result:media}});
   }
   throw Error('Unexpected synthetic operation');
  }};
 return {options,calls,item,media,watchRef,state,snapshot,identity:structuredClone(identity),current:()=>state.current};
}
