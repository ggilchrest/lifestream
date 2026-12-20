import {healthProductionBackendOptions} from '../../src/runtime/health-production-composition.ts';
import assert from 'node:assert/strict';
import {calendarProductionBackendOptions} from '../../src/runtime/calendar-production-composition.ts';
// Synthetic source-layout selection adapter. Production launch profiles and ownership markers are not included.
export function calendarProductionLaunchOptions(deployment,environmentId){
 if(deployment.calendarSourceProfile===undefined)return {};
 assert.equal(deployment.mobileSchemaPlan,'calendar-consent/1','Explicit consent schema/profile selection required');
 const profile=deployment.calendarSourceProfile;assert(profile&&typeof profile==='object'&&!Array.isArray(profile));assert(!Object.hasOwn(profile,'environmentId'),'Environment comes from original ownership marker');
 const calendar=calendarProductionBackendOptions({...profile,environmentId});
 if(!deployment.healthSourceProfile)return {mobileContext:calendar};
 const health=healthProductionBackendOptions({...deployment.healthSourceProfile,environmentId});
 assert.equal(health.maximumRecordsPerHuman,calendar.maximumRecordsPerHuman);
 assert.equal(health.maximumControlOperationsPerHuman,calendar.maximumControlOperationsPerHuman);
 return {mobileContext:{...calendar,healthProduction:health.healthProduction}};
}
