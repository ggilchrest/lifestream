// Actual rendered S078 journey against the existing selected development provider.
import {runRenderedDevelopmentCheck} from './rendered-development-check.mjs';
await runRenderedDevelopmentCheck({
 scriptUrl:import.meta.url,slice:'LS-S078',testFile:'apps/control-web/test/relationship-lab.test.mjs',
 providerEnv:'LIFESTREAM_S078_PROVIDER',reportEnv:'LIFESTREAM_S078_REPORT',timeout:320000,checkId:'LS-TEST-099-rendered-selected-provider'
});
