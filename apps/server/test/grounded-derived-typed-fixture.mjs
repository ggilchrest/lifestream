// Explicit expected renderings authored independently of the runtime parser.
export const pairs=[
 ['Ada opened the gallery.','The opening of the gallery was by Ada.'],
 ['The curator approved the new exhibit.','Approval of the new exhibit came from the curator.'],
 ['The director signed the annual contract.','The signing of the annual contract was by the director.'],
 ['The clerk delivered the final report.','Delivery of the final report was made by the clerk.'],
 ['The council approved the draft policy.','Approval of the draft policy came from the council.'],
 ['Mira purchased three lamps.','The purchase of three lamps was made by Mira.'],
 ['The manager signed the draft contract.','The signing of the draft contract was by the manager.'],
 ['The publisher published the annual report.','Publication of the annual report was by the publisher.'],
 ['The librarian delivered the new book.','Delivery of the new book was made by the librarian.'],
 ['The curator opened the new gallery.','The opening of the new gallery was by the curator.'],
 ['The teacher approved the final plan.','Approval of the final plan came from the teacher.'],
 ['The merchant purchased the brass lamp.','The purchase of the brass lamp was made by the merchant.'],
 ['Ada signed the final document.','The signing of the final document was by Ada.'],
 ['The committee approved the new charter.','Approval of the new charter came from the committee.'],
 ['The publisher published the public record.','Publication of the public record was by the publisher.'],
 ['The clerk delivered the final letter.','Delivery of the final letter was made by the clerk.'],
 ['The manager closed the old hall.','The closing of the old hall was by the manager.'],
 ['Ada closed the gallery.','The closing of the gallery was by Ada.']
];
export const paragraphSource=pairs.map(p=>p[0]).join('\n\n');
export const faithful=quote=>pairs.filter(p=>quote.includes(p[0])).map(p=>p[1]).join(' ');

export const mistakes={actor:['the signing of the annual contract was by the director','the signing of the annual contract was by the clerk'],cause:['The opening of the gallery was by Ada.','The opening of the gallery was by Ada because it rained.'],number:['three lamps','four lamps'],qualifier:['annual report','monthly report'],invented:['The closing of the gallery was by Ada.','The closing of the gallery was by Ada. Ada purchased a bicycle.']};
export function mistakenRendering(mode,quote){const text=faithful(quote),pair=mistakes[mode];if(!pair)return text;const at=text.toLowerCase().indexOf(pair[0].toLowerCase());return at<0?text:text.slice(0,at)+pair[1]+text.slice(at+pair[0].length);}

/** Scripted independent decision fixture only; not model qualification. */
export function semanticFixture(support){
 const profile=Object.freeze({artifactSha256:'a'.repeat(64),runtimeSha256:'b'.repeat(64),decisionSha256:'c'.repeat(64),profileSha256:'d'.repeat(64)});
 return {profile,current:()=>true,async verify(request){return {profile,requestDigest:request.requestDigest,decisions:request.pairs.map(pair=>support(pair)?'supportedComplete':'unsupported')};}};
}
