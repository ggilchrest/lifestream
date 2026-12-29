import {createHash} from 'node:crypto';
import {defaultTopics,dimensions,topics,type Item,type State,type Selection,type Topic} from './types.ts';
const topicDimension=Object.fromEntries(dimensions.map(x=>[x.slice(9).toLowerCase(),x]));
export const experienceDigest=(value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');

// This optional context is allowed only for a complete invitation. A word in
// a quote, a denial or an unrelated request cannot invite a sensitive topic.
// Leave ambiguous, compound requests to the normal conversation path.
const openRequest=/^(?:what (?:shall|should|could|can) we (?:do|work on|explore|try)(?: next| today| together)?|suggest (?:an? )?(?:activity|project)|(?:pick|choose) (?:something|a topic))$/iu;
const subjectRequest=/^(?:(?:can|could|shall) we |let's |i want to )?(?:continue|resume|work on|explore|discuss|talk about|(?:what(?:'s| is) )?(?:the )?next step (?:for|in|on)) (?:our |my |the )?([a-z]+)(?: project| question| plan)?$/iu;
function invitation(input:string):'open'|Topic|undefined{
 const text=input.trim().toLowerCase().replace(/[’]/gu,"'").replace(/\s+/gu,' ')
  .replace(/^(?:please,? |thanks[.! ,]+|okay[.! ,]+)/u,'').replace(/[?.!]+$/u,'');
 if(openRequest.test(text))return 'open';
 const parts=text.split(/[?.!] +/u);
 if(parts.length>2||parts.length===2&&!openRequest.test(parts[1]!))return;
 const subject=subjectRequest.exec(parts[0]!)?.[1];
 return topics.find(topic=>topic===subject);
}

export function selectExperience(state:State,input:string,audiencePrivate:boolean,at:number,id:string):{receipt:Selection;item:Item|null}{
 const receipt:Selection={recordType:'selection',id,revision:state.revision,considered:[],selected:null,reason:'disabled',inputDigest:experienceDigest(input),at:new Date(at).toISOString(),observedOutput:false};
 if(!state.configuration.enabled||state.configuration.frozen||!audiencePrivate)return {receipt,item:null};
 const request=invitation(input);
 if(!request){receipt.reason='directRequest';return {receipt,item:null};}
 const eligible=state.items.filter(item=>{
  if(item.disposition!=='open'||!(Date.parse(item.reconsiderAfter)<=at))return false;
  const policy=state.configuration.topicPolicies[item.topic]??defaultTopics[item.topic];
  if(policy!=='ordinary'&&policy!=='invitationRequired')return false;
  return request==='open'?policy==='ordinary':request===item.topic;
 });
 receipt.considered=eligible.map(i=>i.id);
 if(!eligible.length){receipt.reason='noEligibleItems';return {receipt,item:null};}
 const score=(item:Item)=>state.imprints.find(i=>i.dimension===topicDimension[item.topic])?.value??0;
 eligible.sort((a,b)=>score(b)-score(a)||a.id.localeCompare(b.id));
 const selected=eligible[0]!;
 receipt.selected=selected.id;
 receipt.reason='ranked';
 return {receipt,item:selected};
}
