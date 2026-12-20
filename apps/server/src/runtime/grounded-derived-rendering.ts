/** Explicit finite source grammar, not general natural-language entailment.
 * Unrecognised syntax is deliberately unavailable. Every captured field is
 * copied from the complete source sentence; the only operation is an audited
 * action-to-nominalization template preserving actor, object and past tense.
 * No model supplies a field or a connective. */
const actorNouns='council|committee|board|clerk|director|manager|teacher|librarian|curator|artist|musician|baker|gardener|keeper|publisher|editor|merchant|farmer|chair';
const objectNouns='budget|report|proposal|record|contract|door|hall|gallery|school|book|letter|lamp|lantern|bridge|timetable|schedule|map|exhibit|parcel|package|ticket|amendment|plan|document|certificate|policy|charter';
const modifiers='new|old|red|blue|green|annual|draft|final|public|silver|brass';
const actor=`(?:[A-Z][a-z]{1,30}(?: [A-Z][a-z]{1,30}){0,2}|The (?:${actorNouns}))`;
const object=`(?:(?:the|a|an) (?:(?:${modifiers}) )?(?:${objectNouns})|(?:[1-9][0-9]{0,5}|one|two|three|four|five|six|seven|eight|nine|ten) (?:(?:${modifiers}) )?(?:${objectNouns})s)`;
const sentence=new RegExp(`^(${actor}) (approved|purchased|opened|closed|published|delivered|signed) (${object})\\.$`,'u');
const actions:Readonly<Record<string,(actor:string,object:string)=>string>>={
 approved:(a,o)=>`Approval of ${o} came from ${a}.`,
 purchased:(a,o)=>`The purchase of ${o} was made by ${a}.`,
 opened:(a,o)=>`The opening of ${o} was by ${a}.`,
 closed:(a,o)=>`The closing of ${o} was by ${a}.`,
 published:(a,o)=>`Publication of ${o} was by ${a}.`,
 delivered:(a,o)=>`Delivery of ${o} was made by ${a}.`,
 signed:(a,o)=>`The signing of ${o} was by ${a}.`,
};
const segmenter=new Intl.Segmenter('en',{granularity:'sentence'});
/** Date is an already verified host calendar anchor, never a model field.
 * Only exact day scopes are supported; timestamp and other syntax is withheld. */
export function hostDerivedRendering(source:string,date?:number):string|undefined {
 const result:string[]=[];
 let prefix='';
 if(date!==undefined){if(!Number.isSafeInteger(date)||!Number.isFinite(new Date(date).getTime())||date%86400000!==0)return;prefix=new Date(date).toISOString().slice(0,10)+': ';}
 for(const part of segmenter.segment(source)){
  const text=part.segment.trim();if(!text)continue;
  const match=sentence.exec(text);if(!match)return;
  if(/^(?:he|she|they|it|we|you|i|someone|everyone|anyone|nobody|somebody|the former|the latter)$/iu.test(match[1]!))return;
  const actor=match[1]!.startsWith('The ')?'the '+match[1]!.slice(4):match[1]!;
  const operation=actions[match[2]!];if(!operation)return;
  result.push(prefix+operation(actor,match[3]!));
 }
 return result.length?result.join(' '):undefined;
}
