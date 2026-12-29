import {randomUUID} from 'node:crypto';
import {boundedJson,validateCapabilitySchema} from '@lifestream/runtime/capabilities/schema-validation';
import {mapPwceContextResponse,type PwceQualifiedSlice} from '@lifestream/runtime/context/pwce-mapping';
import {PwceGatewayClient,EXPECTED_PWCE_PROFILE,type PwceIdentityScope} from './client.ts';
import {topologyBundle as bundle,topologySchema as schema} from './topology-bundle.ts';

type Spec=typeof schema.properties.nodes.items.properties.resources.items.properties;
type Resource={resourceRef:string;kind:Spec['kind']['enum'][number];status:Spec['status']['enum'][number]};
type Inventory={bundleDigest:string;revision:number;nodes:{nodeRef:string;resources:Resource[]}[]};
export type DeviceSelection={siteRef:string;worldRef:string;externalEntityId:string;sourceRef:string;maxAgeMs:number};
export type DeviceTopology=DeviceSelection & {revision:number;projectionRevision:string;expiresAt:number;
 resources:(Resource & {nodeRef:string})[]};
function requireValue(ok:unknown):asserts ok{if(!ok)throw Error('Device inventory unavailable');}

/** A topology read provides selectable physical references only. The trusted
 * deployment must resolve them and the broker separately admits each lease. */
export async function mapDeviceTopology(data:PwceQualifiedSlice,expected:DeviceSelection,signal:AbortSignal):Promise<DeviceTopology>{
 const {worldRef,siteRef,externalEntityId,sourceRef,maxAgeMs}=expected;
 requireValue(!signal.aborted&&data.worldRef===worldRef&&data.environmentRef==='normal'&&data.queryMode==='current'&&
  data.knowledgeState==='current'&&data.siteRefs.length===1&&data.siteRefs[0]===siteRef&&data.items.length===1&&
  Number.isSafeInteger(maxAgeMs)&&maxAgeMs>0&&maxAgeMs<=bundle.maxAgeMs&&
  bundle.requires.bundleDigest===EXPECTED_PWCE_PROFILE.schemaDigest);
 const item=data.items[0]!;
 requireValue(item.subjectRef===siteRef+'::'+externalEntityId&&item.sourceRef===sourceRef&&item.siteRef===siteRef&&
  item.property===bundle.property&&item.knowledgeState==='current'&&item.freshnessState==='current'&&
  item.freshnessAccepted===true&&item.quality==='nominal'&&item.basis==='observed'&&
  !item.contradictions?.length&&item.evidenceRefs.length>0&&item.eventTime&&item.recordedAt&&item.freshnessMs&&
  item.projectionRevision&&boundedJson(item.value,32768));
 const observed=Date.parse(item.eventTime),recorded=Date.parse(item.recordedAt),evaluated=Date.parse(data.evaluatedAt);
 const expiresAt=Math.min(observed+Math.min(item.freshnessMs,maxAgeMs),Date.parse(data.authorityExpiresAt),
  item.validUntil?Date.parse(item.validUntil):Infinity);
 requireValue(observed<=recorded&&recorded<=evaluated&&evaluated<=Date.now()&&Date.now()<expiresAt);
 const value=structuredClone(item.value) as Inventory;
 requireValue(value?.bundleDigest===bundle.bundleDigest&&await validateCapabilitySchema(schema,value,signal));
 const nodes=new Set<string>(),ids=new Set<string>();
 const resources=value.nodes.flatMap(node=>{
  requireValue(!nodes.has(node.nodeRef));nodes.add(node.nodeRef);
  return node.resources.map(resource=>{
   requireValue(!ids.has(resource.resourceRef));ids.add(resource.resourceRef);
   return {...resource,nodeRef:node.nodeRef};
  });
 });
 requireValue(!signal.aborted&&Date.now()<expiresAt);
 return {worldRef,siteRef,externalEntityId,sourceRef,maxAgeMs,projectionRevision:item.projectionRevision,
  expiresAt,revision:value.revision,resources};
}

export async function readDeviceTopology(client:PwceGatewayClient,selection:DeviceSelection,identity:PwceIdentityScope,
 current:()=>boolean,signal:AbortSignal):Promise<DeviceTopology>{
 const {worldRef,siteRef,externalEntityId,maxAgeMs}=selection,owner=structuredClone(identity),scope=structuredClone(selection);
 const live=()=>!signal.aborted&&current()===true;
 requireValue(live()&&Number.isSafeInteger(maxAgeMs)&&maxAgeMs>0&&maxAgeMs<=bundle.maxAgeMs);
 const authority=await client.authority([siteRef],signal,owner);
 const {authorityContextRef,expiresAt}=authority;
 requireValue(live()&&typeof authorityContextRef==='string'&&typeof expiresAt==='string'&&Date.now()<Date.parse(expiresAt)&&
   Array.isArray(authority.siteRefs)&&authority.siteRefs.length===1&&authority.siteRefs[0]===siteRef);
 const requestId=randomUUID(),correlationId=randomUUID();
 const deadline=new Date(Math.min(Date.parse(expiresAt),Date.now()+5000)).toISOString();
 const reply=await client.queryContext(authorityContextRef,{...owner,worldRef,siteRef,requestId,correlationId,externalEntityId,
  property:bundle.property,mode:'current',executionEnvironmentRef:'normal',deadline,maxAgeMs,allowStale:false,detail:'standard',maxBytes:65536},signal);
 const projected=mapPwceContextResponse(reply,{requestId,correlationId,worldRef,siteRefs:[siteRef],mode:'current',
  subjectRef:siteRef+'::'+externalEntityId,property:bundle.property,executionEnvironmentRef:'normal',
  authorityExpiresAt:expiresAt,authorityContextRef,maxBytes:65536});
 const result=await mapDeviceTopology(projected,scope,signal);
 requireValue(live()&&Date.now()<Date.parse(deadline));
 return result;
}
