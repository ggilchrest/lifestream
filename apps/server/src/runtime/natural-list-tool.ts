import { createHash } from 'node:crypto';
import type { Database } from '@lifestream/storage-sqlite';
import { ListCommandError, listCommand } from './personal-lists.ts';
import { personalListReply } from './list-surface.ts';

/** Exact names only; any contextual reference must be resolved from admitted dialogue. */
export class ListItemsNotSavedError extends Error {}
export function parseNaturalList(input:unknown):{kind:'batch';list:string;titles:string[]}|{kind:'show'|'create';list:string} {
  if (!input || typeof input!=='object'||Array.isArray(input)) throw new ListCommandError('Invalid list operation.');
  const o=input as Record<string,unknown>;
  if(Object.keys(o).sort().join(',')!=='items,list,operation'||typeof o.list!=='string'||!o.list.trim()||o.list.length>100||/[\u0000-\u001f\u007f]/.test(o.list)||!Array.isArray(o.items)) throw new ListCommandError('Choose a named list and valid items.');
  const list=o.list.trim();
  if(o.operation==='add'&&o.items.length>=1&&o.items.length<=20&&o.items.every(x=>typeof x==='string'&&x.trim()&&x.length<=512&&!/[\u0000-\u001f\u007f]/.test(x))) return {kind:'batch' as const,list,titles:o.items.map(x=>x.trim()) as string[]};
  if((o.operation==='show'||o.operation==='create')&&o.items.length===0) return {kind:o.operation,list};
  throw new ListCommandError('Invalid list items or operation.');
}
export function naturalListDigest(assistantId:unknown,input:string,zone:string){return 'natural:'+createHash('sha256').update(JSON.stringify([assistantId,input,zone])).digest('hex');}
export function naturalListReplay(db:Database,owner:string,key:string,digest:string,zone:string,now:number){
  const previous=db.connection.prepare('SELECT digest,list FROM personal_list_commands WHERE owner=? AND request_id=?').get(owner,key) as {digest:string;list:string}|undefined;
  if(!previous)return;
  if(previous.digest!==digest)throw new ListCommandError('Request ID conflict.');
  return personalListReply(db,owner,{kind:'show',list:previous.list},key,zone,now,digest);
}
export function contextualListRead(input:unknown):boolean{
  return typeof input==='string'&&/^(?:(?:please |(?:can|could|would) you )?)(?:show|open|display|pull up|bring up|let me see)(?: me)? (?:that|this|(?:the )?same|the (?:last|previous)) list(?: again)?(?:,? please)?[.!?]?$/i.test(input.trim());
}
export function nonActionListRequest(input:unknown){return typeof input==='string'&&/^(?:(?:please |(?:can|could|would) you )?)(?:(?:do not|don't|never)\s+(?:add|put|create|start|save|track|include|append|remove|cancel)\b|show(?: me)? (?:how|an example)\b)/i.test(input.trim());}
export function typedListCommand(input:unknown){
  if(nonActionListRequest(input))return;
  const cmd=listCommand(input);
  if(contextualListRead(input))return;
  // Do not flatten potentially multiple titles. The model preserves conjunctions
  // within an individual title and supplies a typed array rather than splitting.
  if(cmd?.kind==='add'&&(/\band\b|[,;\n]|\b(?:first|second|also)\b/i.test(cmd.title)||/^(?:both|these|those|them|it|this|that|the above|the following|(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten) (?:tasks|items|things|to-dos))$/i.test(cmd.title.trim())))return;
  return cmd;
}

/** Conservative explicit write routing; parsing titles remains entirely structured.
 * Ordinary discussions, negations and unresolved references never force an effect. */
export function explicitListWrite(input:unknown){
 if(typeof input!=='string'||input.length>8000)return null;
 const whole=input.trim();const tail=whole.match(/(?:[.!?]\s+)((?:(?:can|could|would) you|please)\s+(?:add|put|append|include|track|save|keep|record)\b[\s\S]*)$/i)?.[1];
 const text=(tail??whole).replace(/^(?:please\s+|(?:can|could|would) you\s+|(?:i'd like|i want) you to\s+)+/i,'');
 if(/^(?:do not|don't|never|not|how|what|why|if|explain|discuss)\b/i.test(text))return null;
 const creation=/^(?:start|create|make|set up)\s+(?:a|my|the)\s+([^.!?:;\n]{1,100}?)\s+list\s*(?:[:.!?;]\s*\S|with\s+\S)/i.exec(text);
 const addition=/^(?:add|put|append|include|track|save|keep|record)\b[\s\S]+\b(?:to|on|in|onto|for)\s+([^.!?:;\n]{1,105}?)\s+list(?=\s*(?:[.!?:;]|,?\s+please|$))/i.exec(text);
 if(!creation&&!addition)return null;
 const reference=addition&&/\b(?:to|on|in|onto|for)\s+(?:that|this|(?:that|this|the) same|the (?:last|previous)) list\b/i.test(text);
 const raw=(creation?.[1]??addition?.[1]??'').trim(),name=creation?raw:raw.replace(/^(?:my|the|a)\s+/i,'').trim();
 const ambiguous=!reference&&(!name||/^(?:my|the|a|any|some|your)$/i.test(name)||name.length>100||/[\u0000-\u001f\u007f]/.test(name));
 const count=declaredCount(text);return {reference:!!reference,ambiguous,name,creation:!!creation,count};
}

const numberWords=['zero','one','two','three','four','five','six','seven','eight','nine','ten','eleven','twelve','thirteen','fourteen','fifteen','sixteen','seventeen','eighteen','nineteen','twenty'];
function declaredCount(text:string):number|undefined{
 const clause=text.replace(/^(?:add|put|append|include|track|save|keep|record)\s+/i,'');if(/^both\b/i.test(clause))return 2;
 const m=/^(?:(?:these|all|the following|following)\s+)?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)(?:\s+more)?\s+(?:tasks|items|to-dos|things)\b/i.exec(clause);if(!m)return;const n=Number(m[1]);return Number.isInteger(n)?n:numberWords.indexOf(m[1]!.toLowerCase());
}
export function resolveListWriteTarget(db:Database,owner:string,write:NonNullable<ReturnType<typeof explicitListWrite>>,last:string|undefined):string|undefined{
 if(write.reference)return last;
 if(write.ambiguous)return;
 const exact=db.connection.prepare('SELECT name FROM personal_lists WHERE owner=? AND name=? COLLATE NOCASE').get(owner,write.name) as {name:string}|undefined;
 if(exact)return exact.name;
 if(write.creation)return write.name;
 const similar=db.connection.prepare("SELECT name FROM personal_lists WHERE owner=? AND substr(name,1,length(?)+1)=? || ' ' COLLATE NOCASE LIMIT 2").all(owner,write.name,write.name) as {name:string}[];
 if(similar.length)return similar.length===1&&last?.toLowerCase()===similar[0]!.name.toLowerCase()?similar[0]!.name:undefined;
 return write.name;
}
const ordinalWords=['first','second','third','fourth','fifth','sixth','seventh','eighth','ninth','tenth','eleventh','twelfth','thirteenth','fourteenth','fifteenth','sixteenth','seventeenth','eighteenth','nineteenth','twentieth'];
/** Delimited item syntax has explicit boundaries, independent of model sampling.
 * Never infer item splits from conjunctions, commas or free prose. */
export function explicitListBatch(input:unknown):{list:string;reference:boolean;titles:string[]|null}|null{
 if(typeof input!=='string'||input.length>8000)return null;
 const text=input.trim().replace(/^(?:please\s+|(?:can|could|would) you\s+)+/i,'');
 const create=/^(?:start|create|make|set up)\s+(?:a|my|the)\s+([^.!?:;\n]{1,100}?)\s+list\s*[:.]\s*([\s\S]+)$/i.exec(text);
 const add=/^(?:add|put|append|include|track|save|keep|record)\s+((?:these|the following|following|(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten)\s+(?:more\s+)?)[^.!?:;\n]{0,80}?)\s+(?:to|on|in|onto|for)\s+([^.!?:;\n]{1,105}?)\s+list\s*:\s*([\s\S]+)$/i.exec(text);
 if(!create&&!add)return null;
 let list=(create?.[1]??add?.[2]??'').trim();const reference=/^(?:that|this|(?:that|this|the) same|the (?:last|previous))$/i.test(list);if(!reference)list=list.replace(/^(?:my|the|a)\s+/i,'').trim();
 const content=(create?.[2]??add?.[3]??'').trim(),lines=content.split(/\r?\n/).filter(line=>line.trim());let titles:string[]|null=null;
 if(/^\s*\d{1,2}[.)]\s+/.test(content)){
  const numbered=lines.map(line=>/^\s*(\d{1,2})[.)]\s+(.+?)\s*$/.exec(line));
  if(numbered.every((m,i)=>m&&Number(m[1])===i+1))titles=numbered.map(m=>m![2]!);
 }else if(/^\s*[-*•]\s+/.test(content)){
  const bulleted=lines.map(line=>/^\s*[-*•]\s+(.+?)\s*$/.exec(line));if(bulleted.every(Boolean))titles=bulleted.map(m=>m![1]!);
 }else if(/^(?:first|second|third)\s*[:,]\s*/i.test(content)){
  const markers=[...content.matchAll(new RegExp('(?:^|[.!?]\\s+)('+ordinalWords.join('|')+')\\s*[:,]\\s*','gi'))];
  if(markers.length&&markers[0]!.index===0&&markers.every((m,i)=>m[1]!.toLowerCase()===ordinalWords[i]))titles=markers.map((m,i)=>content.slice(m.index!+m[0].length,markers[i+1]?.index??content.length).trim().replace(/[.!?]$/,''));
 }else return null;
 const count=add?declaredCount(add[1]!):undefined;
 if(count!==undefined&&titles?.length!==count)titles=null;
 if(!reference&&(!list||/^(?:my|the|a|any|some)$/i.test(list)||list.length>100||/[\u0000-\u001f\u007f]/.test(list))||!titles||titles.length<1||titles.length>20||titles.some(title=>!title.trim()||title.length>512||/[\u0000-\u001f\u007f]/.test(title)))titles=null;
 return {list,reference,titles};
}
