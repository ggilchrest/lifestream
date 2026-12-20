// Actual rendered S080 journey against the existing selected development provider.
import {runRenderedDevelopmentCheck} from './rendered-development-check.mjs';
await runRenderedDevelopmentCheck({
 scriptUrl:import.meta.url,slice:'LS-S080',testFile:'apps/control-web/test/relationship-recovery.test.mjs',
 providerEnv:'LIFESTREAM_S080_PROVIDER',reportEnv:'LIFESTREAM_S080_REPORT',timeout:120000,checkId:'LS-TEST-102-104-rendered-selected-provider'
});
