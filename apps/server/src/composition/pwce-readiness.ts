import {PwceContextSession,readPwceHealth} from "@lifestream/providers-pwce";
import type {PwceGatewayClient,PwceSourceHealth} from "@lifestream/providers-pwce";
import type {PwceProfile} from "../config/schema.ts";
import {pwceIdentity} from "./pwce-identity.ts";
import type {WorldOwner} from "./pwce-world.ts";

type Observation = "notChecked"|"unavailable"|"uncertain"|"stale"|"current";
type Row = Pick<PwceSourceHealth,"sourceRef"|"siteRef"|"transport">&{
  observation:Observation;lastObservationAt:string|null;
};
type Site = {status:"available"|"unavailable";rows:Row[]};
const notVisible=():Site=>({status:"unavailable",rows:[]});
const transportReady=(row:Pick<PwceSourceHealth,"transport">)=>!["offline","connecting"].includes(row.transport);

/** Status contains no readings or grant material. A working transport does
 * not establish a location or the scope of an action. The public health
 * summary never includes the authenticated display rows. */
export async function inspectWorldReadiness(client:PwceGatewayClient,profile:PwceProfile,signal:AbortSignal,
  current:()=>boolean,owner?:WorldOwner){
  const guard=()=>{
    signal.throwIfAborted();
    if(!current()||(owner&&(!owner.endpointId||!owner.audienceKnown||!owner.isCurrent())))throw Error("World context unavailable");
  };
  guard();
  const identity=owner?pwceIdentity(profile.lifestreamEnvironmentId,{...owner,endpointId:owner.endpointId!}):{};
  await client.negotiate(signal);
  guard();
  async function inspect(siteRef:string):Promise<Site>{
    const authority=await client.authority([siteRef],signal,identity);
    guard();
    if(!Array.isArray(authority.siteRefs)||authority.siteRefs.length!==1||authority.siteRefs[0]!==siteRef||
      typeof authority.authorityContextRef!=="string"||!authority.authorityContextRef||
      typeof authority.expiresAt!=="string"||!(Date.parse(authority.expiresAt)>Date.now()))return notVisible();
    const scope={...identity,authorityContextRef:authority.authorityContextRef,authorityExpiresAt:authority.expiresAt,
      worldRef:profile.worldRef,executionEnvironmentRef:profile.executionEnvironmentRef,siteRefs:[siteRef]};
    const visible=()=>current()&&(!owner||owner.isCurrent());
    const first=await readPwceHealth(client,scope,visible,signal);
    const basic=(source:PwceSourceHealth):Row=>({
      siteRef,sourceRef:source.sourceRef,transport:source.transport,observation:transportReady(source)?"notChecked":"unavailable",
      lastObservationAt:source.lastEventTime&&Date.parse(source.lastEventTime)<=Date.now()?source.lastEventTime:null
    });
    if(!owner||!first.sources.some(transportReady))return {status:"available",rows:first.sources.map(basic)};
    const session=new PwceContextSession(client,{...scope,siteRef,principalRef:profile.principalRef,
      environmentId:profile.lifestreamEnvironmentId,sessionId:owner.sessionId},{isCurrent:visible,timeoutMs:profile.timeoutMs});
    try{
      const evidence=await session.getPreparedInputs(signal);
      const report=await readPwceHealth(client,scope,visible,signal);
      guard();
      if(!evidence.isCurrent())return notVisible();
      const rows=report.sources.map(source=>{
        const row=basic(source);
        if(!transportReady(source))return row;
        const items=evidence.value.items.filter(item=>item.sourceRef===source.sourceRef&&item.siteRef===siteRef);
        row.observation="uncertain";
        if(evidence.value.hasMore||!items.length)return row;
        if(items.some(item=>item.knowledgeState==="conflicted"||item.contradictions?.length))return row;
        if(items.some(item=>item.knowledgeState==="stale"||item.freshnessState==="stale"))row.observation="stale";
        else if(items.every(item=>item.knowledgeState==="current"&&item.basis!==null&&item.freshnessAccepted!==false&&
          item.freshnessState==="current"&&item.freshnessMs!=null&&item.eventTime&&Date.parse(item.eventTime)<=Date.now()&&
          Date.parse(item.eventTime)+item.freshnessMs>=Date.now()&&(!item.quality||item.quality==="nominal"))) {
          row.observation="current";
          row.lastObservationAt=new Date(Math.max(...items.map(i=>Date.parse(i.eventTime!)))).toISOString();
        }
        return row;
      });
      return {status:"available",rows};
    }finally{session.close();}
  }
  const sites=await Promise.all(profile.siteRefs.map(site=>inspect(site).catch(notVisible)));
  guard();
  const sources=sites.flatMap(site=>site.rows);
  const authorized=sites.some(site=>site.status==="available");
  const complete=sites.every(site=>site.status==="available"&&site.rows.length>0);
  const available=sources.filter(transportReady);
  const problem=!complete?"unavailable":sources.some(row=>!transportReady(row))?"offline":
    sources.some(row=>row.transport==="snapshot")?"snapshot":
    sources.some(row=>row.transport!=="subscribed")?"updatesUnknown":
    sources.some(row=>row.observation==="stale"||row.observation==="uncertain")?"uncertain":null;
  return {
    status:!authorized||!available.length?"unavailable":problem?"degraded":"healthy",
    negotiated:true,scope:authorized?"authorized":"unavailable",problem,
    effectEligibility:"requiresDecision",placementEligibility:"requiresCurrentQuery",
    ...(owner?{sources}:{})
  };
}
