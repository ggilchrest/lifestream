import assert from 'node:assert/strict';
import {registerRecoveryCases,recoveryFixture,recoveryInput} from './recovery-client-cases.ts';
import {EXPECTED_PWCE_ADMISSION_RECOVERY_BUNDLE as recoveryBundle} from '../src/admission-recovery-bundle.ts';
const input=()=>({...recoveryInput(),approvalRequired:false,approvalRef:null});
const fixture=(options={})=>recoveryFixture({
 bundlePath:'/gateway/v1/admission-recovery/bundle',bundle:recoveryBundle,respond(path,init){
  assert.equal(path,'/gateway/v1/admission-recovery');const request=JSON.parse(init.body);return {profileId:request.profileId,profileVersion:request.profileVersion,recoveryProfileId:request.recoveryProfileId,recoveryProfileVersion:request.recoveryProfileVersion,requestId:request.requestId,correlationId:request.correlationId,worldRef:request.worldRef,executionEnvironmentRef:request.executionEnvironmentRef,status:'unknown',reason:'admission_not_found',actionRef:null,admissionEvidence:null};
 }
},options);

registerRecoveryCases({fixture,input,recover:(client,...args)=>client.recoverAdmission(...args),
 route:'/gateway/v1/admission-recovery',bundlePath:'/gateway/v1/admission-recovery/bundle',header:'X-PWCE-Admission-Recovery-Contract',operation:'authority.recoverAdmission',profileId:'recoveryProfileId',profileVersion:'recoveryProfileVersion',recoveryBundle});
