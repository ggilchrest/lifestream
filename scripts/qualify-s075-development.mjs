// Actual rendered S075 journey against the existing selected development provider.
import {runRenderedDevelopmentCheck} from './rendered-development-check.mjs';
await runRenderedDevelopmentCheck({
 scriptUrl:import.meta.url,slice:'LS-S075',testFile:'apps/control-web/test/relationship-administration.test.mjs',
 providerEnv:'LIFESTREAM_S075_PROVIDER',reportEnv:'LIFESTREAM_S075_REPORT',timeout:120000,checkId:'LS-TEST-090-rendered-selected-provider',retainFailureReport:true,persistQuality:true
});
