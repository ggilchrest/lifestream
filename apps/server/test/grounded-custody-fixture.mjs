// Generic synthetic authored custody case. The dependent target has an
// embedded reference rather than a sentence-initial pronoun. The deliberately
// permissive verifier must not be the owner of an exclusion decision.
import {semanticFixture} from './grounded-derived-typed-fixture.mjs';
export const witness='Maris inventoried the brass instruments in the observatory.';
export const target='At dusk, she moved the instruments into a locked cabinet.';
export const adjacent='The custodian checked the windows before nightfall.';
export const unrelated='The groundskeeper repaired the fountain in the courtyard.';
export const renderings=['Maris catalogued the metal instruments at the observatory.','As evening fell, Maris secured the instruments inside a cabinet with a lock.','Before night set in, the custodian inspected the windows.','The courtyard fountain was mended by the groundskeeper.'];
export const alternate='Maris placed the instruments in a secured cupboard at twilight.';
export const source=(regroup=false)=>[witness,target+(regroup?'\n\n':' ')+adjacent].join(' ')+'\n\n'+unrelated;
export function render(quote,rephrase=false){return [witness,target,adjacent,unrelated].flatMap((raw,i)=>quote.includes(raw)?[i===1&&rephrase?alternate:renderings[i]]:[]).join(' ');}
export function custodyVerifier(onBatch=()=>{}){
 const fixture=semanticFixture(pair=>[render(pair.quote),render(pair.quote,true)].includes(pair.statement));
 return {...fixture,async verify(request){onBatch(request);return fixture.verify(request);}};
}
