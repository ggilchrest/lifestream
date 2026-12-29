import test from 'node:test';
import assert from 'node:assert/strict';
import {readConditionBatch,confirmConditionRead} from '../src/runtime/urgent-condition-batch.ts';
import {confirmCondition} from './fixtures/urgent-source.ts';

const one={sourceRef:'test',zoneRef:'A',worldRef:'world',siteRef:'site',eventClass:'example',label:'Synthetic'};
const two={...one,zoneRef:'B',sourceRef:'second'};
const identity={participantRefs:['person'],endpointRef:'display',assistantRef:'assistant',audienceRef:'private'};
const when=new Date().toISOString();
const record=(binding=one,revision=1)=>({...binding,conditionRef:'occurrence-'+binding.sourceRef,revision,sourceRevision:revision,
  status:'open',transition:revision===1?'open':'update',basis:'synthetic',occurredAt:when,receivedAt:when,updatedAt:when,
  freshUntil:when,expiresAt:when,summary:'No live attribution',severity:'critical',freshness:'fresh',
  qualification:{state:'qualified',evidenceRefs:['fixture'],limitations:[],confidence:null}});
const page=(operation,conditions,nextCursor,hasMore=false)=>({profileId:'pwce-urgent-conditions.v1',profileVersion:'1.0.0',operation,
  evaluatedAt:when,status:'ok',conditions,nextCursor,hasMore,resyncReason:null,acknowledgment:null,replay:true});
function fixture(){
  const controller=new AbortController(),calls=[];
  const source={
    async snapshot(_identity,current,signal,selectors={}){
      calls.push(selectors);
      if(!selectors.sourceRef)throw Object.assign(Error('too many conditions'),{code:'condition_snapshot_limit'});
      return page('snapshot',[record(selectors.sourceRef===one.sourceRef?one:two)],135);
    },
    async changes(after){return page('changes',[],after);},
    acknowledge:confirmCondition
  };
  return {input:{source,current:()=>!controller.signal.aborted,identity,signal:controller.signal},calls,controller};
}

test('an over-full initial snapshot narrows only to configured selectors at a shared cursor',async()=>{
  const {input,calls}=fixture();
  const view=await readConditionBatch(input,null,[one,two]);
  assert.deepEqual(calls,[{},{sourceRef:'test',zoneRef:'A'},{sourceRef:'second',zoneRef:'B'}]);
  assert.equal(view.nextCursor,135);
  assert.deepEqual(view.conditions.map(c=>c.sourceRef),['test','second']);
  assert.equal(view.replay,true);
});

test('missing, partial, cross-selector, or conflicting baseline pages suppress the whole attempt',async()=>{
  for(const fault of ['unavailable','incomplete','foreign','different-cursor','cancelled']){
    const {input,controller}=fixture(),original=input.source.snapshot;
    input.source.snapshot=async(...args)=>{
      const result=await original(...args);
      if(args[3]?.sourceRef==='second'){
        if(fault==='unavailable')throw Error('Could not read second source');
        if(fault==='incomplete')result.hasMore=true;
        if(fault==='foreign')result.conditions[0].sourceRef='another';
        if(fault==='different-cursor')result.nextCursor++;
        if(fault==='cancelled')controller.abort();
      }
      return result;
    };
    await assert.rejects(readConditionBatch(input,null,[one,two]));
  }
});

test('ordered updates preserve final occurrence order, never promote a changed duplicate or reopen a terminal record',async()=>{
  for(const fault of ['duplicate','regression','stalled','reopen','changed','valid']){
    const {input}=fixture();
    const first=record(one,2),last=record(one,3);
    if(fault==='duplicate')last.revision=first.revision;
    if(fault==='regression')last.sourceRevision=1;
    if(fault==='reopen')first.status='resolved';
    if(fault==='changed')last.basis='observed';
    input.source.changes=async after=>after===0?page('changes',[first,record(two)],2,true):
      page('changes',[last],fault==='stalled'?2:3);
    if(fault==='valid'){
      const result=await readConditionBatch(input,0,[one,two]);
      assert.deepEqual(result.conditions.map(c=>[c.sourceRef,c.revision]),[['second',1],['test',3]]);
    }else await assert.rejects(readConditionBatch(input,0,[one,two]));
  }
});

test('late receipts and a mismatched reference or revision cannot be used for delivery',async()=>{
  for(const fault of ['owner','reference','revision','missing']){
    const {input,controller}=fixture();
    input.source.acknowledge=async(...args)=>{
      const result=await confirmCondition(...args);
      if(fault==='owner')controller.abort();
      if(fault==='reference')result.acknowledgment.conditionRef='wrong';
      if(fault==='revision')result.acknowledgment.revision++;
      if(fault==='missing')result.acknowledgment=null;
      return result;
    };
    await assert.rejects(confirmConditionRead(input,'fixture',1));
  }
});
