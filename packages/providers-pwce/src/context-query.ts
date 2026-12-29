import type {PwceContextMode,PwceQualifiedSlice,PwceQueryDetail} from "@lifestream/runtime/context/pwce-mapping";
import {PwceCacheError} from "./cache.ts";

export type PwceQuery = {
  readonly mode: Exclude<PwceContextMode, "prepared">;
  readonly externalEntityId?: string; readonly property?: string; readonly asOf?: string;
  readonly text?: string; readonly cursor?: string; readonly limit?: number;
  readonly maxAgeMs?: number; readonly allowStale?: boolean;
  readonly from?: string; readonly to?: string; readonly detail?: PwceQueryDetail; readonly maxBytes?: number;
};

const invalid=():never=>{throw new PwceCacheError("invalid_cache_input");};
const number=(value:unknown,min:number,max:number):number=>
  typeof value==="number"&&Number.isInteger(value)&&value>=min&&value<=max?value:invalid();
const bounded=(value:unknown,max:number):string=>
  typeof value==="string"&&value.trim().length&&value.length<=max?value:invalid();
const modes={
  current:["maxAgeMs","allowStale"],explain:["maxAgeMs","allowStale"],
  history:["from","to","cursor"],asOf:["asOf","cursor"],search:["text"]
} as const;
export function queryBytes(value:unknown):number { return number(value,256,262144); }

function instant(value:unknown):string {
  const iso=bounded(value,40);
  const m=/^(\d{4}-\d\d-\d\d)T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d{1,3}0*)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(iso);
  if(!m||!Number.isFinite(Date.parse(iso)))return invalid();
  const date=new Date(iso).toISOString();
  if(date.length!==24||new Date(m[1]+"T00:00:00Z").toISOString().slice(0,10)!==m[1])return invalid();
  return date;
}

// Only normalized selector values participate in the wire request and cache
// identity. Unknown keys, hidden scope selectors and unbounded inputs fail
// before even a cached read can initiate an authority replay.
export function normalizeQuery(value:PwceQuery,ceiling:number):PwceQuery & {maxBytes:number;limit:number;detail:PwceQueryDetail} {
  if(!value||typeof value!=="object"||Array.isArray(value))return invalid();
  const query=structuredClone(value);
  const {mode}=query;
  if(typeof mode!=="string"||!Object.hasOwn(modes,mode))return invalid();
  const fields=new Set(["mode","limit","maxBytes","detail",...modes[mode],
    ...(mode==="search"?[]:["externalEntityId","property"])]);
  if(Object.keys(query).some(key=>!fields.has(key)))return invalid();
  const detail=query.detail===undefined?"standard":query.detail;
  if(!["summary","standard","evidence"].includes(detail))return invalid();
  const limit=query.limit===undefined?50:number(query.limit,1,100);
  const maxBytes=query.maxBytes===undefined?ceiling:Math.min(ceiling,queryBytes(query.maxBytes));
  const base={mode,detail,limit,maxBytes};
  if(mode==="search"){
    if(query.text!==undefined&&(typeof query.text!=="string"||query.text.length>256))return invalid();
    return {...base,text:query.text??""};
  }
  const selector={...base,externalEntityId:bounded(query.externalEntityId,128),property:bounded(query.property,128)};
  if(mode==="history"||mode==="asOf"){
    const page=query.cursor===undefined?selector:{...selector,cursor:bounded(query.cursor,512)};
    if(mode==="asOf")return {...page,asOf:instant(query.asOf)};
    const from=query.from===undefined?undefined:instant(query.from);
    const to=query.to===undefined?undefined:instant(query.to);
    if(from&&to&&from>to)return invalid();
    return {...page,...(from?{from}:{}),...(to?{to}:{})};
  }
  if(query.allowStale!==undefined&&typeof query.allowStale!=="boolean")return invalid();
  return {...selector,...(query.maxAgeMs===undefined?{}:{maxAgeMs:number(query.maxAgeMs,0,2592000000)}),
    ...(query.allowStale===undefined?{}:{allowStale:query.allowStale})};
}

export function validUntil(slice:PwceQualifiedSlice,maxAgeMs?:number):number {
  if(slice.queryMode==="asOf")return Infinity;
  let end=Infinity;
  for(const item of slice.items){
    if(item.knowledgeState!=="current")continue;
    if(item.validUntil)end=Math.min(end,Date.parse(item.validUntil));
    if(item.eventTime){
      const observed=Date.parse(item.eventTime);
      // Both the configured source lifetime and the caller limit are inclusive.
      if(item.freshnessMs!=null)end=Math.min(end,observed+item.freshnessMs+1);
      if(maxAgeMs!==undefined)end=Math.min(end,observed+maxAgeMs+1);
    }
  }
  return end;
}
