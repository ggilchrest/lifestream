import {bindSemanticVerifier,type IndependentSemanticVerifier} from './grounded-semantic-verifier.ts';
import {ResearchAcquisition,MEDIAWIKI_EXTRACTOR_REVISION,type ResearchRead,type ResearchTopic,type ResearchRights,type ResearchGrant,type ResearchReceipt,type ResearchSectionCoverage} from './research-acquisition.ts';
import {createGroundedResearchPort,type GroundedTopic,type GroundedResearchAuthority,type GroundedResearchPorts} from './grounded-research.ts';
import type {InferenceProvider} from '@lifestream/runtime/inference';

export type GroundedCatalogTopic=ResearchTopic&GroundedTopic&{allowSaved?:boolean;allowSave?:boolean};
export type GroundedResearchConfiguration={
  topics:readonly GroundedCatalogTopic[];
  allowedOrigins:readonly string[];
  rights:ResearchRights;
  bounds?:ResearchGrant['bounds'];
  /** Explicit opt-in storage schema, independent of acquisition. */
  library?:boolean;
  /** Explicit public application identity/contact, not a personal/session identity. */
  userAgent?:string;
  read?:ResearchRead;
  semanticVerifier?:IndependentSemanticVerifier|undefined;
  /** Optional content-minimal host-only receipt sink for controlled qualification. */
  onLookupReceipt?:(value:Readonly<{receipt:ResearchReceipt;sourceRevisions:readonly string[];sectionCoverage:readonly ResearchSectionCoverage[]}>)=>void;
};
/** Environment configuration is an operator input, never turn data. */
export function groundedResearchFromEnvironment(value:string|undefined):GroundedResearchConfiguration|undefined {
  if(!value)return;
  if(Buffer.byteLength(value)>64000)throw Error('grounded research configuration exceeds limit');
  const data=JSON.parse(value);
  if(!data||!Array.isArray(data.topics)||data.topics.length>128||!Array.isArray(data.allowedOrigins)||data.allowedOrigins.some((o:unknown)=>o!=='https://en.wikipedia.org')||!data.rights||typeof data.rights.policyRef!=='string'||!data.rights.policyRef||typeof data.library!=='boolean'||data.topics.some((t:GroundedCatalogTopic)=>!Array.isArray(t.aliases)||t.aliases.length>16||t.aliases.some(a=>typeof a!=='string'||a.length>160)||typeof t.topicRef!=='string'||!/^[a-zA-Z0-9_:-]{1,128}$/.test(t.topicRef)))throw Error('invalid grounded research configuration');
  if(data.userAgent!==undefined&&(typeof data.userAgent!=='string'||data.userAgent.length>256||!/^[A-Za-z][A-Za-z0-9._-]*\/[A-Za-z0-9._-]+ \([\x20-\x7e]+\)$/u.test(data.userAgent)))throw Error('invalid public research client identity');
  if(data.rights.render!==undefined)throw Error('fixture-only rendering is not an environment capability');
  if(Object.hasOwn(data,'semanticVerifier')||Object.hasOwn(data,'read')||Object.hasOwn(data,'onLookupReceipt'))throw Error('invalid grounded research transport configuration');
  return data;
}

export function composeGroundedResearch(config:GroundedResearchConfiguration){
  if(config.rights.render!==undefined&&!config.read)throw Error('fixture rendering requires injected source transport');
  const topics=config.topics.map(t=>({...t,aliases:[...t.aliases],sections:[...t.sections]}));
  const semanticVerifier=bindSemanticVerifier(config.semanticVerifier);
  const acquisition=new ResearchAcquisition(topics,config.read,config.userAgent);
  return {forScope(scope:GroundedResearchPorts['scope'],provider:InferenceProvider,authority:(topic:GroundedTopic)=>GroundedResearchAuthority|null,library?:Pick<GroundedResearchPorts,'readSaved'|'saveChecked'|'freshCurrent'>){
    return createGroundedResearchPort({topics,provider,scope,authority,semanticVerifier,...library,
      async lookup(topic,grant,input){
        let started=false;
        try{
          const interval=input.interval?{from:new Date(input.interval.from).toISOString(),through:new Date(input.interval.through).toISOString(),jurisdiction:input.interval.jurisdiction}:undefined;
          const result=await acquisition.lookup({scopeKey:grant.scopeKey,topicRef:topic.topicRef,edition:topic.edition,publicTerms:topic.publicTerms,purpose:'answer',policyRevision:grant.policyRevision,spoilerBoundary:grant.spoilerBoundary,deadlineAt:input.deadlineAt,...(interval?{interval}:{})},
            {scopeKey:grant.scopeKey,policyRevision:grant.policyRevision,mode:grant.mode,approvedTopics:grant.approvedTopics,allowedOrigins:config.allowedOrigins,rights:config.rights,...(config.bounds?{bounds:config.bounds}:{})},
            {signal:input.signal,current:()=>input.current()&&grant.current(),onDispatch:()=>{started=true;input.lookupStarted?.();}});
          try{config.onLookupReceipt?.({receipt:result.receipt,sourceRevisions:result.coverage.sourceRevisions,sectionCoverage:result.sectionCoverage});}catch{/* Diagnostics cannot change an admitted answer. */}
          // Cleaned markup and separately classified/withheld child headings are not
          // missing evidence. Each eligible child has its own coverage record.
          const missing=result.sectionCoverage.filter(section=>!['included','partial'].includes(section.status)||section.omittedParagraphs>0||section.overBudgetParagraphs>0);
          const incomplete=missing.length>0;
          const sectionGaps=missing.slice(0,8).map(section=>({label:section.heading.slice(0,80),kind:section.status==='blocked'?'withheld' as const:section.keptParagraphs?'partial' as const:'missing' as const}));
          const gap=(!result.passages.length||incomplete)?result.gaps.slice(0,3).join(' ').slice(0,600):undefined;
          return {passages:result.passages.map(p=>({...p,extractor:MEDIAWIKI_EXTRACTOR_REVISION})),sourceIncomplete:incomplete,policyWithheld:result.receipt.outcome==='denied',sectionGaps,...(gap?{gap}:{})}; // This adapter explicitly does not attest complete interval coverage.
        }finally{if(started)input.lookupSettled?.();}
      }
    });
  }};
}
