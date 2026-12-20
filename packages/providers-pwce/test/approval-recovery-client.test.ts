import assert from 'node:assert/strict';
import {registerRecoveryCases,recoveryFixture,recoveryInput} from './recovery-client-cases.ts';
import {EXPECTED_PWCE_APPROVAL_RECOVERY_BUNDLE as recoveryBundle} from '../src/approval-recovery-bundle.ts';
const input=recoveryInput;
const fixture=(options={})=>recoveryFixture({
 bundlePath:'/gateway/v1/approval-recovery/bundle',bundle:recoveryBundle,respond(path,init){
  assert.equal(path,'/gateway/v1/approval-recovery');const request=JSON.parse(init.body);return {profileId:request.profileId,profileVersion:request.profileVersion,approvalProfileId:request.approvalProfileId,approvalProfileVersion:request.approvalProfileVersion,requestId:request.requestId,correlationId:request.correlationId,worldRef:request.worldRef,executionEnvironmentRef:request.executionEnvironmentRef,status:'unknown',reason:'approval_not_found',approvalEvidence:null};
 }
},options);

registerRecoveryCases({fixture,input,recover:(client,...args)=>client.recoverApproval(...args),
 route:'/gateway/v1/approval-recovery',bundlePath:'/gateway/v1/approval-recovery/bundle',header:'X-PWCE-Approval-Recovery-Contract',operation:'authority.recoverApproval',profileId:'approvalProfileId',profileVersion:'approvalProfileVersion',recoveryBundle});
