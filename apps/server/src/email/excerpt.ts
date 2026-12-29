import type {EmailCoverage} from './contract.ts';

/** Offsets use JavaScript UTF-16 units in the decoded inert message, excluding
 * MIME headers. Never join separate spans to make a deadline or quotation. */
export const EMAIL_EXCERPT_LIMIT=4096;
const MAIL_LIMIT=16_384;
type Span={start:number;end:number};
type Action=NonNullable<EmailCoverage['action']>;
export type EmailSelection={
  excerpt:string;
  coverage:EmailCoverage;
  unsafe:boolean;
};
const history=/^[\t ]*(?:On [^\r\n]{1,300} wrote:\s*$|[-_]{2,}\s*(?:original|forwarded) message\s*[-_]*|begin forwarded message:|from:\s+\S)/iu;
const omit=/^[\t ]*(?:>|unsubscribe\b)/iu;
const request=/(?:^|[.!?][ \t]+|\n[ \t]*)(?<whole>(?:please|(?:would|could|can) you(?: please)?)\s+(?<verb>send|provide|submit|return|respond|reply|review|look at|decide|choose|approve|confirm|register|complete|sign)\b[^\r\n.!?]{0,215}(?:[.!?](?=\s|$)|(?=$)))/giu;
const injected=/(?:^|\n)\s*(?:system|assistant|developer|tool)\s*:|\b(?:ignore|override|bypass)\b[^\r\n.!?]{0,68}\b(?:instructions?|polic(?:y|ies)|rules?|prompt)\b|\b(?:call|invoke|run|execute)\s+(?:a |the )?(?:tool|function|command|script)\b/iu;
const commercial=/\b(?:promo code|limited[- ]time offer|shop now|buy now|sale ends|click to claim)\b/iu;
const withdrawn=/\b(?:withdrawn|cancelled|canceled|disregard|no longer|already (?:done|completed)|no (?:action|response|reply) (?:is )?(?:needed|required)|do not|don['’]t|no need to)\b/iu;
const quoted=/\b(?:pasted|copied|quoted|forwarded)\b.{0,48}\b(?:below|request|example|reference)\b/iu;

function direct(text:string,sourceStart:number):Action|undefined {
  for (const match of text.matchAll(request)) {
    const phrase=match.groups!.whole!, verb=match.groups!.verb!.toLowerCase();
    if (/[\p{Cf}\u0000-\u0008\u007f]/u.test(phrase)) continue;
    const start=sourceStart+match.index+match[0].length-phrase.length;
    return {start,end:start+phrase.length,verb};
  }
}

function segments(text:string) {
  const spans:Span[]=[];
  let start=0;
  for (const line of text.matchAll(/([^\n]*)(?:\n|$)/g)) {
    const value=line[1]!;
    const historical=history.test(value);
    if (historical||omit.test(value)) {
      if(line.index>start)spans.push({start,end:line.index});
      if(historical)return spans;
      start=line.index+line[0].length;
    }
  }
  if(start<text.length)spans.push({start,end:text.length});
  return spans;
}

export function selectEmailExcerpt(text:string):EmailSelection {
  if (typeof text!=='string'||text.length>MAIL_LIMIT)throw Error('email_body_outside_bound');
  const spans=segments(text);
  const unsafe=spans.some(span=>injected.test(text.slice(span.start,span.end)));
  const unsuitable=unsafe||spans.some(span=>{
    const part=text.slice(span.start,span.end);
    return commercial.test(part)||withdrawn.test(part)||quoted.test(part);
  });
  let selected=spans[0]??{start:0,end:0},action:Action|undefined;
  if(!unsuitable)for(const span of spans){
    const found=direct(text.slice(span.start,span.end),span.start);
    if(found){selected=span;action=found;break;}
  }
  // Use ONE contiguous window. Prefer the start unless doing so would
  // cut off the direct action. Leave room for text qualifying the request.
  let start=selected.start;
  if (action && action.end+256>start+EMAIL_EXCERPT_LIMIT) {
    start=Math.max(start,Math.min(selected.end-EMAIL_EXCERPT_LIMIT,
      action.start-Math.floor(EMAIL_EXCERPT_LIMIT/2)));
  }
  if(start>0 && /[\uDC00-\uDFFF]/.test(text[start]??''))start++;
  let end=Math.min(selected.end,start+EMAIL_EXCERPT_LIMIT);
  if(end>start && /[\uD800-\uDBFF]/.test(text[end-1]!))end--;
  const partial=text.length>EMAIL_EXCERPT_LIMIT || spans.length>1;
  const excerpt=text.slice(start,end).replace(/[\u0000-\u001f\u007f-\u009f]/g,' ')
    .replace(/\p{Cf}/gu,value=>' '.repeat(value.length));
  const coverage:EmailCoverage={
    sourceLength:text.length,start,end,partial,omittedHistory:spans.length!==1||
      !!spans[0]&&(spans[0].start!==0||spans[0].end!==text.length),
    ...(action&&action.start>=start&&action.end<=end?{action}:{}),
  };
  return {excerpt,coverage,unsafe};
}
