// Actual rendered S081 journey against the existing selected development provider.
import {runRenderedDevelopmentCheck} from './rendered-development-check.mjs';
await runRenderedDevelopmentCheck({
 scriptUrl:import.meta.url,slice:'LS-S081',testFile:'apps/control-web/test/relationship-joined.test.mjs',
 providerEnv:'LIFESTREAM_S081_PROVIDER',reportEnv:'LIFESTREAM_S081_REPORT',timeout:420000,checkId:'LS-TEST-106-rendered-selected-provider',retainFailureReport:true,persistQuality:true
});
