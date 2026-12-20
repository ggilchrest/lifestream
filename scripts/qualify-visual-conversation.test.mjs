import {registerQualifierCases} from './qualification-evaluator-cases.mjs';
import {evaluateVisualConversationFile} from './qualify-visual-conversation.mjs';
const input=()=>({publications:[],turns:[],episodes:[],projections:[],terminalSources:[]});
registerQualifierCases({input,evaluate:evaluateVisualConversationFile,cliUrl:new URL('./qualify-visual-conversation.mjs',import.meta.url),
 tempPrefix:'visual-lineage-cli-',reportName:'visual-lineage-test-output.json',coverageKey:'turns',missingEvidence:'publicationCoverageMissing',overflowKey:'publications',overflowCount:129,maxBytes:4*1024*1024});
