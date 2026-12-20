// Frozen authored generic account, unrelated to independent reviewer material.
// Twelve distinct events per actor sequence; all statements explicitly name
// the actor. A split reference is rendered only when the host maps a complete
// adjacent witness. Fixture semantic oracle checks exact target and witness.
import {semanticFixture} from './grounded-derived-typed-fixture.mjs';
const actors=['Neris','Oren','Selma'];
const activities=[
 ['examined the cracked stonework beside the eastern entrance before the morning shift','inspected damaged masonry near the east doorway ahead of the morning work period'],
 ['recorded the loose railing at the foot of the long staircase in a maintenance notebook','documented the unstable handrail at the base of the lengthy stairs in maintenance notes'],
 ['placed a temporary wooden barrier around the narrow walkway to keep visitors away','put up a provisional timber barricade around the confined path to exclude visitors'],
 ['arranged a delivery of replacement hinges and bolts for the adjoining storage room','organized the shipment of new fasteners and hinges for the neighboring storeroom'],
 ['checked the drainage channel running behind the old equipment shed after the rainfall','inspected the runoff ditch located beyond the aging equipment hut following the rain'],
 ['marked the damaged section of the courtyard wall with a bright ribbon for the repair crew','flagged the broken stretch of courtyard masonry using a vivid ribbon for the maintenance team'],
 ['measured the distance between the supporting beams inside the empty assembly hall','determined the spacing of the structural girders within the vacant gathering hall'],
 ['moved the unused crates from the entrance corridor into a sheltered service alcove','relocated surplus boxes out of the entry passage and into a protected utility recess'],
 ['prepared a written list of materials for rebuilding the worn steps near the central gate','compiled an inventory of supplies needed to reconstruct the deteriorated stairway by the main gate'],
 ['tested the newly installed latch at the garden entrance before allowing access again','checked the replacement catch at the garden doorway before reopening access'],
 ['sorted the remaining tools into separate containers after the afternoon work was finished','organized the leftover implements in different bins once the afternoon tasks ended'],
 ['reported the completed adjustments to the workshop supervisor before leaving for home','informed the shop manager of the finished changes prior to departing home'],
 ['cleaned the old workbench beside the covered passage before preparing the next inspection','tidied the aging bench near the sheltered corridor ahead of planning another review'],
 ['collected the spare ropes from the rear platform and stored them beneath the wooden counter','gathered extra cordage from the back deck and put it under the timber countertop'],
 ['secured the window coverings in the sheltered waiting area before the evening rain arrived','fastened the window screens within the protected waiting space ahead of the evening rainfall'],
 ['delivered the written maintenance record to the office near the entrance after the work ended','handed the service log to the office by the doorway once the job was complete'],
 ['examined the narrow passage beside the workshop and recorded the location of the damaged boards','inspected the confined walkway next to the shop and noted where the broken planks were situated'],
 ['returned the unused replacement parts to the locked cabinet inside the supply room','put the surplus repair components back into the secured cupboard in the stockroom'],
 ['cleared the loose fragments from the steps leading to the covered entrance of the hall','removed scattered debris from the staircase approaching the sheltered hall doorway'],
 ['closed the service entrance after the final inspection and left the completed repair record in the office','shut the utility doorway following the last review and deposited the finished maintenance log in the office'],
];
export const longParagraphs=actors.map((actor,paragraph)=>activities.map(([source,rendering],i)=>({actor,source:((i+paragraph)%3===1&&i>0?'She':actor)+' '+source+'.',rendering:actor+' '+rendering+'.'})));
// Avoid duplicate exact source sentences with differently intended actors:
// pronoun targets are resolved from the passage/offset, not an isolated quote.
export const longSource=longParagraphs.map(p=>p.map(s=>s.source).join(' ')).join('\n\n');
export const longStatements=longParagraphs.flat().map(s=>s.rendering);
export function longRender(quote,witness=''){
 const candidates=longParagraphs.flatMap(paragraph=>{
  const start=paragraph.findIndex(s=>quote.startsWith(s.source));if(start<0)return [];
  const group=[];let combined='';for(let i=start;i<paragraph.length;i++){combined+=(combined?' ':'')+paragraph[i].source;group.push(paragraph[i]);if(combined===quote){const leadingRef=quote.startsWith('She ');const prefixOK=!leadingRef||paragraph.slice(0,start).some((s,j)=>witness===paragraph.slice(j,start).map(v=>v.source).join(' ')&&s.source.startsWith(s.actor+' '));return prefixOK?[group.map(s=>s.rendering).join(' ')]:[];}if(!quote.startsWith(combined))break;}
  return [];
 });
 return candidates.length===1?candidates[0]:undefined;
}
export function longProposal(group,groups){
 const witness=group.antecedentQuote??group.antecedentIds?.map(id=>groups.find(g=>g.id===id)?.quote).join(' ')??'';
 return longRender(group.quote,witness);
}
export function longVerifier(onBatch=()=>{}){
 const fixture=semanticFixture(()=>false);
 return {...fixture,async verify(request){onBatch(request);return {...await fixture.verify(request),decisions:request.pairs.map(pair=>{const p=request.context.find(e=>e.digest===pair.sourceDigest);const witness=pair.antecedentStart===undefined?'':p.text.slice(pair.antecedentStart,pair.start).trim();return longRender(pair.quote,witness)===pair.statement?'supportedComplete':'uncertain';})};}};
}
export const midPrelude='The shelves of the quiet entrance held several plain baskets. The workroom walls had been painted a pale neutral color.';
export const midTarget='Riven supervised the restoration of the broken sundial.';
export const midStatement='Riven oversaw repairs to the damaged sundial.';
