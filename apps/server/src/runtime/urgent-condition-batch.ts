import type {PwceCondition,PwceConditionClient,PwceConditionIdentity,PwceConditionResponse} from '@lifestream/providers-pwce';
import type {UrgentAttentionBinding} from './urgent-attention.ts';

export type ConditionSource=Pick<PwceConditionClient,'snapshot'|'changes'|'acknowledge'>;
export type ConditionRead={source:ConditionSource;identity:PwceConditionIdentity;signal:AbortSignal;current:()=>boolean};
const unavailable=():never=>{throw Error('Condition coverage unavailable');};
function guard(input:ConditionRead){
  if(input.signal.aborted||input.current()!==true)unavailable();
}
const identity=(c:PwceCondition)=>JSON.stringify([c.worldRef,c.siteRef,c.sourceRef,c.zoneRef,c.eventClass,c.basis]);
const selector=(c:{sourceRef:string;zoneRef:string})=>JSON.stringify([c.sourceRef,c.zoneRef]);
type Batch=Pick<PwceConditionResponse,'replay'|'nextCursor'|'status'|'conditions'>;
const partial=(problem:unknown)=>problem instanceof Error&&'code' in problem&&
  ['condition_snapshot_limit','incomplete_condition_snapshot','condition_response_limit'].includes(String(problem.code));

/** Stage all pages before any output. Keep at most one producer revision per
 * occurrence. A newer resolution must suppress even a fresh earlier page. */
export async function readConditionBatch(input:ConditionRead,cursor:number|null,bindings:readonly UrgentAttentionBinding[]):Promise<Batch>{
  const {source,signal,current}=input;
  const actor=structuredClone(input.identity);
  const latest=new Map<string,PwceCondition>();
  const baseline=cursor===null;
  const allowed=new Set(bindings.map(b=>JSON.stringify([b.worldRef,b.siteRef,b.sourceRef,b.zoneRef,b.eventClass])));
  const accepts=(c:PwceCondition)=>allowed.has(JSON.stringify([c.worldRef,c.siteRef,c.sourceRef,c.zoneRef,c.eventClass]));
  let replay:boolean|undefined,consumed=0;
  const inspect=(result:PwceConditionResponse)=>{
    guard(input);
    if((result.operation!==(baseline?'snapshot':'changes'))||!Number.isSafeInteger(result.nextCursor)||result.nextCursor<0||
       typeof result.hasMore!=='boolean'||!Array.isArray(result.conditions)||result.conditions.length>100||
       typeof result.replay!=='boolean'||(replay!==undefined&&replay!==result.replay))unavailable();
    replay=result.replay;
  };
  const retain=(result:PwceConditionResponse)=>{
    if(result.status!=='ok'||(baseline&&result.hasMore))unavailable();
    for(const c of result.conditions){
      if(++consumed>10000)unavailable();
      if(!accepts(c))continue;
      const previous=latest.get(c.conditionRef);
      if(previous&&(baseline||identity(c)!==identity(previous)||c.revision<=previous.revision||
        c.sourceRevision<previous.sourceRevision||previous.status!=='open'))unavailable();
      // Map insertion order follows the final occurrence of each identity.
      latest.delete(c.conditionRef);
      latest.set(c.conditionRef,structuredClone(c));
      if(latest.size>1000)unavailable();
    }
  };
  guard(input);
  if(baseline){
    try{
      const result=await source.snapshot(actor,current,signal);
      inspect(result);retain(result);
      return {replay:result.replay,nextCursor:result.nextCursor,status:'ok',conditions:[...latest.values()]};
    }catch(problem){
      if(!partial(problem))throw problem;
    }
    // Only a complete union at one common revision is a usable baseline.
    // Never widen the configured selection to make a partial read succeed.
    const ranges=new Map(bindings.map(b=>[selector(b),{zoneRef:b.zoneRef,sourceRef:b.sourceRef}]));
    if(!ranges.size||ranges.size>128)unavailable();
    let boundary:number|undefined;
    for(const [key,selected] of ranges){
      guard(input);
      const result=await source.snapshot(actor,current,signal,selected);
      inspect(result);
      if((boundary!==undefined&&result.nextCursor!==boundary)||result.conditions.some(c=>selector(c)!==key))unavailable();
      boundary=result.nextCursor;
      retain(result);
    }
    return {replay:replay!,nextCursor:boundary!,status:'ok',conditions:[...latest.values()]};
  }
  let after=cursor;
  for(let i=0;i<100;i++){
    guard(input);
    const result=await source.changes(after,actor,current,signal,{},100);
    inspect(result);
    if(result.status==='resyncRequired')return {...result,conditions:[]};
    if(result.nextCursor<after||((result.hasMore||result.conditions.length>0)&&result.nextCursor===after)||
       (result.hasMore&&!result.conditions.length))unavailable();
    retain(result);
    after=result.nextCursor;
    if(!result.hasMore)return {status:'ok',nextCursor:after,replay:result.replay,conditions:[...latest.values()]};
  }
  return unavailable();
}

/** Called after the synchronous local commit. A repeated receipt is an
 * idempotent, authenticated exact-revision check at the delivery boundary. */
export async function confirmConditionRead(input:ConditionRead,conditionRef:string,revision:number){
  guard(input);
  const result=await input.source.acknowledge(conditionRef,revision,structuredClone(input.identity),input.current,input.signal);
  guard(input);
  if(result.operation!=='acknowledge'||result.status!=='ok'||result.hasMore||result.conditions.length||
    result.acknowledgment?.conditionRef!==conditionRef||result.acknowledgment.revision!==revision||
    !Number.isFinite(Date.parse(result.acknowledgment.acknowledgedAt)))unavailable();
}
