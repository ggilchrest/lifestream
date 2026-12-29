import type {PwceConditionClient} from '@lifestream/providers-pwce';

// Synthetic test sources implement the same technical receipt operation.
// These values cannot represent a recipient acknowledgment or resolution.
export const confirmCondition:PwceConditionClient['acknowledge']=async(conditionRef,revision,_identity,current,signal)=>{
  signal?.throwIfAborted();
  if(!current())throw Error('Destination changed');
  const at=new Date().toISOString();
  return {profileId:'pwce-urgent-conditions.v1',profileVersion:'1.0.0',operation:'acknowledge',status:'ok',evaluatedAt:at,
    conditions:[],nextCursor:revision,hasMore:false,replay:true,resyncReason:null,acknowledgment:{conditionRef,revision,acknowledgedAt:at}};
};
