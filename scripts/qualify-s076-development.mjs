// Actual rendered S076 journey against the existing selected development provider.
import {runRenderedDevelopmentCheck} from './rendered-development-check.mjs';
await runRenderedDevelopmentCheck({
 scriptUrl:import.meta.url,slice:'LS-S076',testFile:'apps/control-web/test/relationship-tuning.test.mjs',
 providerEnv:'LIFESTREAM_S076_PROVIDER',reportEnv:'LIFESTREAM_S076_REPORT',timeout:120000,checkId:'LS-TEST-095-105-rendered-selected-provider'
});
