// Actual rendered S081 journey against the existing selected development provider.
import {runRenderedDevelopmentCheck} from './rendered-development-check.mjs';
await runRenderedDevelopmentCheck({
 scriptUrl:import.meta.url,slice:'LS-S081',testFile:'apps/control-web/test/relationship-isolation-continuation.test.mjs',
 providerEnv:'LIFESTREAM_S081_CONTINUATION_PROVIDER',reportEnv:'LIFESTREAM_S081_CONTINUATION_REPORT',timeout:420000,checkId:'LS-TEST-106-independent-isolation-continuation',retainFailureReport:true
});
