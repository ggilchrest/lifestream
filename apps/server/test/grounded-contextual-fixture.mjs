import {semanticFixture} from './grounded-derived-typed-fixture.mjs';
export const contextualOpening='Iona inspected a damaged roof before sunrise.';
export const contextualReference='She secured the loose tiles with temporary braces.';
export const contextualEnding='The following morning, Iona arranged a permanent repair.';
export const contextualRenderings=['Before dawn, Iona examined the damaged roof.','Iona fastened the unstable roof tiles using provisional supports.','Iona organized a lasting repair on the next morning.'];
export const contextualSource=[contextualOpening,contextualReference,contextualEnding].join(' ');
export const contextualAmbiguous='Iona met Vera beside a damaged roof before sunrise.';
export const contextualAmbiguousRendering='Before dawn, Iona encountered Vera next to the damaged roof.';
export function contextualRendering(quote){
 const pairs=[[contextualOpening,contextualRenderings[0]],[contextualAmbiguous,contextualAmbiguousRendering],[contextualReference,contextualRenderings[1]],[contextualEnding,contextualRenderings[2]]];
 return pairs.filter(([original])=>quote.includes(original)).map(([,rendering])=>rendering).join(' ');
}
export function contextualProposal(group){
 // The scripted renderer may resolve a split reference only from the explicit
 // host-mapped adjacent group(s), not from a subject guessed elsewhere.
 return group.quote.startsWith(contextualReference)&&!group.antecedentIds?.length?undefined:contextualRendering(group.quote);
}
export function contextualVerifier(mode,onBatch=()=>{}){
 let available=true;
 const fixture=semanticFixture(pair=>contextualRendering(pair.quote)===pair.statement);
 return {...fixture,current:()=>available,async verify(request){
  onBatch(request);
  if(mode==='revoked'){available=false;return fixture.verify(request);}
  const result=await fixture.verify(request);
  return {...result,decisions:request.pairs.map((pair,i)=>{
   if(!pair.quote.startsWith(contextualReference))return result.decisions[i];
   if(mode==='overlength')return 'overlength';
   const evidence=request.context.find(e=>e.digest===pair.sourceDigest);
   const prefix=Number.isInteger(pair.antecedentStart)?evidence.text.slice(pair.antecedentStart,pair.start).trim():'';
   return prefix===contextualOpening&&mode!=='ambiguous'&&result.decisions[i]==='supportedComplete'?'supportedComplete':'uncertain';
  })};
 }};
}
