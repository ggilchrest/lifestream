import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {randomUUID} from 'node:crypto';
import {compileCurrentContext,encode,runCurrentStage} from './fixtures/matched-context.mjs';
import {matchedMobileServer} from './fixtures/matched-mobile-server.mjs';
import {calendarPolicyPin,calendarPolicyResponse} from '../../../packages/contracts/src/mobile-context-calendar-policy-owner.ts';

const options={timeout:600000,skip:process.platform==='darwin'?false:'macOS Foundation required'};

async function calendarDecision(host,payload){
 const policy=async(operation,extra={})=>{
  const reply=await host.request('/api/runtime/v1/mobile-context-policy',{producerPin:calendarPolicyPin,operation,payload,...extra});
  assert.equal(reply.status,200);assert.ok(calendarPolicyResponse(reply.json()));
  return reply.json().result;
 };
 const preview=await policy('preview');
 assert.equal(preview.kind,'ready');
 assert.equal((await policy('apply',{previewDigest:preview.digest})).kind,'observed');
 const settled=await policy('reconcile');
 assert.equal(settled.kind,'terminal');assert.equal(settled.binding.family,'calendarPolicy');
}

test('current Calendar on the matching host reconciles lost consent receipts, selected sync and revocation',options,async t=>{
 const {work,binary}=await compileCurrentContext(t,'native-calendar-source-consent');
 const server=await matchedMobileServer(t);
 let stages=0,responses=0,hidden=0;
 async function scenario(key,steps,ready=true){
  const opened=await server.ask({command:'open',case:'calendar'});
  const state=join(work,key+'.json'),host=server.host;
  let namespace=null;
  try{
   if(ready)await calendarDecision(host,{operationId:randomUUID(),command:'approveMapping',
    expectedRevision:0,scope:{kind:'classification',category:'CalendarEvent'},classification:'personal'});
   // Set an explicit retention decision on the newly bound test namespace.
   // The phone must still complete both source grants and reconfirm its choice.
   const ask=async frame=>{
    const reply=await server.ask(frame);
    if(ready&&!namespace&&frame.path==='/api/runtime/v1/mobile-context'&&reply.status===200){
     const result=JSON.parse(Buffer.from(reply.bodyBase64,'base64')).result;
     const enrollment=result?.outcome?.enrollment??result?.control?.result?.receipt?.result?.enrollment;
     if(enrollment?.sourceNamespace){
      namespace=enrollment.sourceNamespace;
      await calendarDecision(host,{operationId:randomUUID(),command:'setRawRetention',
       expectedRevision:0,mappingRevision:1,scope:{kind:'rawRetention',principalId:host.owner.principalId,
        collector:'eventKit',sourceNamespace:namespace,category:'CalendarEvent'},choice:{mode:'indefinite'}});
     }
    }
    return reply;
   };
   for(const stage of steps){
    const before=host.checkpoint().records;
    const result=await runCurrentStage({binary,state,opened,stage,ask});
    if(stage==='selection-sync')assert.ok(host.checkpoint().records>before);
    else assert.equal(host.checkpoint().records,before,stage+' must not import events');
    responses+=result.count;hidden+=result.hidden;stages++;
    t.diagnostic(key+'/'+stage+' passed');
   }
   assert.equal(host.app.server.listening,false);
   if(ready)assert.ok(namespace);
  }finally{await server.close();}
 }
 await scenario('cold',['bootstrap','recover-request-approve','recover-approval-transmission','selection-sync','revoke','recover-revocation']);
 await scenario('denied',['denied'],false);
 await scenario('cancel',['cancel-stage']);
 await scenario('warm',['warm-connect']);
 await scenario('slow',['delayed-request']);
 await scenario('abandoned',['never-request','recover-request-approve']);
 assert.ok(hidden>=2);
 t.diagnostic(JSON.stringify({stages,responses,hidden,device:false}));
});

test('current Health consent remains source-specific through restart, loss, cancellation and revoke',options,async t=>{
 const {work,binary}=await compileCurrentContext(t,'native-health-source-consent');
 const server=await matchedMobileServer(t);
 const categories=['SleepSegment','heartRate','restingHeartRate','respiratoryRate','hrvSDNN','hrvRMSSD'];
 let stages=0,responses=0,hidden=0;
 async function scenario(key,plan,all=false){
  const opened=await server.ask({command:'open',case:'policyReadyWithoutConsent'});
  const host=server.host,ask=server.ask;
  try{
   let enrolled=await host.mobile('enroll',{collector:'healthKit'});
   enrolled=await host.mobile('bindSource',{enrollmentId:enrolled.enrollmentId,expectedRevision:enrolled.revision,binding:{createNew:true}});
   const selected=await host.mobile('configure',{enrollmentId:enrolled.enrollmentId,expectedRevision:enrolled.revision,state:'active',
    configuration:{categories:all?categories:['SleepSegment'],uses:[],assistantIds:[],collectionPaused:false,usePaused:true}});
   await server.retention(selected);
   for(const [stage,category='SleepSegment',restart=false] of plan){
    if(restart)await host.reopen();
    const state=join(work,key+'-'+category+'.json');
    const result=await runCurrentStage({binary,state,opened,stage,ask,
     environment:{HEALTH_SELECTED_SOURCE:encode(selected),HEALTH_SELECTED_CATEGORY:category}});
    responses+=result.count;hidden+=result.hidden;stages++;
    assert.equal(host.checkpoint().records,0,'consent alone cannot import Health records');
    if(stage==='recover-revoke'){
     const revoked=await host.consent('inspect',host.consentScope(selected,'collection'));
     const independent=await host.consent('inspect',host.consentScope(selected,'transmission'));
     assert.equal(revoked.consentState,'revoked');assert.equal(independent.consentState,'valid');
    }
    assert.equal(host.app.server.listening,false);
    t.diagnostic(key+'/'+stage+' passed');
   }
  }finally{await server.close();}
 }
 await scenario('independent',[...categories.map(category=>['decisions',category]),
  ['revoke','SleepSegment',true],['recover-revoke','SleepSegment',true]],true);
 await scenario('lost-revocation',[['decisions'],['hidden-revoke','SleepSegment',true],['recover-revoke','SleepSegment',true]]);
 await scenario('cold',[['hidden-request'],['recover-request','SleepSegment',true],['recover-approval','SleepSegment',true]]);
 for(const mode of ['cancel','write-before','write-after','delayed-request','never-request'])await scenario(mode,[[mode]]);
 assert.ok(hidden>=2);
 t.diagnostic(JSON.stringify({stages,responses,hidden,device:false}));
});
