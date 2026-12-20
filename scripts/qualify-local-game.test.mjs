import {registerQualifierCases} from './qualification-evaluator-cases.mjs';
import {evaluateLocalGameFile} from './qualify-local-game.mjs';
const input=()=>({decisions:[],proposals:[],admissions:[],actions:[],observations:[],campaigns:[],episodes:[],projections:[],terminalEpisodes:[]});
registerQualifierCases({input,evaluate:evaluateLocalGameFile,cliUrl:new URL('./qualify-local-game.mjs',import.meta.url),
 tempPrefix:'game-lineage-cli-',reportName:'game-lineage-test-output.json',coverageKey:'events',missingEvidence:'observationsCoverageMissing',overflowKey:'observations',overflowCount:33,maxBytes:262144});
