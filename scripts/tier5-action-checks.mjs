import {randomUUID} from 'node:crypto';

export async function actionCheck({op,name,reviewed},s,a){
  const {send,dispatch,binding,fixture}=s;
  const {authorityContextRef}=binding;
  const snapshot=()=>send('capabilities.getSnapshot');
  const input=async(approvalRequired=false)=>({
    ...fixture.identity,...fixture.light,worldRef:fixture.worldRef,executionEnvironmentRef:fixture.executionEnvironmentRef,
    requestId:randomUUID(),correlationId:randomUUID(),deadline:new Date(Date.now()+30000).toISOString(),
    snapshotRef:(await snapshot()).snapshotRef,capabilityRef:'home.light.set_level',capabilityVersion:'1.0.0',
    capabilityOperation:'light.set_level',idempotencyKey:randomUUID(),approvalRequired,approvalRef:null
  });
  const admit=data=>dispatch.authorizeDispatch(authorityContextRef,data);
  const invoke=data=>dispatch.invoke(authorityContextRef,data);
  const status=actionRef=>send('capabilities.getInvocation',{actionRef});
  const command=async data=>{
    const admitted=await admit(data);
    a.equal(admitted.status,'admitted');
    a.equal(admitted.admission.idempotencyKey,data.idempotencyKey);
    a.deepEqual(admitted.admission.parameters,fixture.light.parameters);
    a.equal(admitted.admission.capabilitySnapshot.snapshotRef,data.snapshotRef);
    a.equal(admitted.admission.actionRef,admitted.actionRef);
    return {...data,actionRef:admitted.actionRef};
  };
  switch(name){
    case 'authority.evaluate/decision':{
      const decision=await send('authority.evaluate',await input(true));
      a.equal(decision.outcome,'approval_required');
      a.deepEqual(decision.requirements,['runtime_human_approval']);
      return 'applicable-decision';
    }
    case 'authority.evaluate/preview':{
      const first=await send('authority.getGrants');
      const data=await input();
      for(let i=0;i<3;i++)a.equal((await send('authority.evaluate',data)).outcome,'allowed');
      const other=await send('authority.evaluate',{...data,parameters:{level:1.01}});
      a.equal(other.outcome,'denied');
      a.equal((await send('authority.getGrants')).sourceRevision,first.sourceRevision);
      return 'no-consumption-no-effect';
    }
    case 'authority.authorizeDispatch/admit':{
      const data=await input();
      const receipt=await command(data);
      s.oldSnapshot=data.snapshotRef;
      const repeated=await admit(data);
      a.equal(repeated.actionRef,receipt.actionRef);
      a.ok(repeated.duplicate);
      a.equal(repeated.admission.targetEntityId,fixture.light.targetEntityId);
      return 'trusted-exact-admission';
    }
    case 'authority.authorizeDispatch/ordinary':
      await a.rejects(send('authority.authorizeDispatch',await input()),{code:'trusted_dispatch_only'});
      return 'no-ordinary-admission';
    case 'authority.authorizeDispatch/changed':{
      const data=await input();
      await a.rejects(admit({...data,siteRef:fixture.siteRefs[1]}),{code:'scope_denied'});
      await a.rejects(admit({...data,endpointRef:'endpoint.other'}),{code:'scope_denied'});
      return 'no-changed-scope-admission';
    }
    case 'authority.getGrants/scoped':{
      const grants=await send('authority.getGrants');
      a.deepEqual(grants.siteRefs,[binding.siteRef]);a.equal(grants.principalRef,binding.principalRef);
      a.deepEqual(grants.capabilityRefs,['home.light.set_level']);a.match(grants.sourceRevision,/^[a-f0-9]{64}$/);
      return 'grants-and-revision';
    }
    case 'authority.getGrants/revoked':
      await a.rejects(send('authority.getGrants'),{code:'authority_context_invalidated'});
      return 'retired-context';
    case 'capabilities.getSnapshot/snapshot':{
      const result=await snapshot();
      a.deepEqual(result.siteRefs,[binding.siteRef]);
      a.equal(result.principalRef,binding.principalRef);
      a.ok(result.snapshotRef&&result.snapshotRef!==s.oldSnapshot);
      a.equal(result.expiresAt,binding.authorityExpiresAt);
      a.equal(result.capabilities.find(x=>x.capabilityRef==='home.light.set_level').schemaVersion,'1.0.0');
      return 'bound-and-expiring';
    }
    case 'capabilities.getSnapshot/stale':{
      a.ok(s.oldSnapshot);
      const data=await input();
      for(const snapshotRef of [s.oldSnapshot,randomUUID()])
        await a.rejects(admit({...data,snapshotRef}),{code:'snapshot_unavailable'});
      return 'no-stale-admission';
    }
    case 'capabilities.invoke/approved':{
      if(op==='prepare'){
        const data=await input(true);
        const pending=await admit(data);
        a.equal(pending.status,'approval_required');
        a.equal(pending.approval.gatewayReview.request.targetEntityId,data.targetEntityId);
        a.deepEqual(pending.approval.gatewayReview.request.parameters,data.parameters);
        a.ok(Date.parse(pending.approval.expiresAt)>Date.now());
        s.request={...data,approvalRef:pending.approvalRef};
        return {approvalRef:pending.approvalRef,confirmationDigest:pending.approval.confirmationDigest};
      }
      a.equal(reviewed,s.request.approvalRef);
      s.approved=await command(s.request);
      const result=await invoke(s.approved);
      a.equal(result.actionRef,s.approved.actionRef);a.equal(result.status,'completed');
      a.equal(result.result.status,'succeeded');
      return 'one-contact';
    }
    case 'capabilities.invoke/replay':{
      const responses=await Promise.all([invoke(s.approved),invoke(s.approved)]);
      for(const result of responses){
        a.equal(result.actionRef,s.approved.actionRef);a.equal(result.status,'completed');
      }
      return 'one-contact-after-replay';
    }
    case 'capabilities.invoke/changed':{
      await a.rejects(invoke({...s.approved,parameters:{level:0.5}}),{code:'admission_mismatch'});
      const changed=await admit({...s.request,parameters:{level:0.5}});
      a.equal(changed.status,'denied');
      a.deepEqual(changed.rationaleCodes,['approval_invalid_or_expired']);
      // An approved change fails the original review before it can reach
      // idempotency lookup. Exercise that separate guard under an active grant.
      const grantOnly=await input();
      await command(grantOnly);
      await a.rejects(admit({...grantOnly,parameters:{level:0.5}}),{code:'idempotency_conflict'});
      return 'idempotency-conflict';
    }
    case 'capabilities.invoke/lost':{
      if(op==='prepare'){s.lost=await command(await input());return {};}
      await a.rejects(invoke(s.lost),{code:'unavailable'});
      const original=await status(s.lost.actionRef);
      a.equal(original.status,'known');
      a.equal(original.action.result.status,'succeeded');
      a.equal(original.action.idempotencyKey,s.lost.idempotencyKey);
      s.attempt=original.action.attemptRef;
      return 'one-contact-after-response-loss';
    }
    case 'capabilities.getInvocation/restart':{
      const original=await status(s.lost.actionRef);
      a.equal(original.status,'known');a.ok(s.attempt);
      a.equal(original.action.attemptRef,s.attempt);a.equal(original.action.result.status,'succeeded');
      a.equal(original.action.actionRef,s.lost.actionRef);
      return 'durable-original';
    }
    case 'capabilities.getInvocation/outside':{
      const foreign=await s.acquire([binding.siteRef],{...fixture.identity,audienceRef:'audience.other'});
      const result=await send('capabilities.getInvocation',{actionRef:s.lost.actionRef},foreign);
      a.equal(result.status,'unknown');a.equal(result.action,undefined);a.equal(result.invocationEvidence,undefined);
      return 'foreign-status-withheld';
    }
    case 'capabilities.getInvocation/uncertain':{
      const data=await command(await input());
      a.equal((await invoke(data)).status,'outcome_unknown');
      for(let i=0;i<2;i++){
        const result=await status(data.actionRef);
        a.equal(result.status,'known');
        a.equal(result.action.result.status,'outcome_unknown');a.equal(result.action.result.externalEffectOccurred,'unknown');
      }
      return 'no-new-contact';
    }
    default:throw Error('Unsupported case');
  }
}
