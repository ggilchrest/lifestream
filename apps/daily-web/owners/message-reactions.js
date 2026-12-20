// The server owns all identity, retention, and relationship decisions. Views
// only hold scoped response values and never retry an ambiguous write.
export const eligibleReaction=entry=>entry.speaker==='assistant'&&entry.content?.state==='retained'&&['completed','failed','interrupted'].includes(entry.state)&&Number.isSafeInteger(entry.revision)&&entry.revision>0;
export const validReactionView=row=>!!row&&typeof row.entryId==='string'&&Number.isSafeInteger(row.revision)&&row.revision>=0&&(row.emoji===null||typeof row.emoji==='string'&&row.emoji.length<=64)&&(row.correction===null||typeof row.correction==='string'&&row.correction.length<=1000)&&(row.withheld===undefined||Array.isArray(row.withheld)&&row.withheld.length<=2&&new Set(row.withheld).size===row.withheld.length&&row.withheld.every(value=>['emoji','correction'].includes(value)&&row[value]===null));
export async function readReactionViews(entries,request){
 const ids=entries.filter(eligibleReaction).map(entry=>entry.entryId),views=new Map();
 for(let i=0;i<ids.length;i+=50){
  const entryIds=ids.slice(i,i+50),response=await request({operation:'inspectReactions',entryIds});
  if(!Array.isArray(response?.reactions)||response.reactions.length>entryIds.length)throw Error('Invalid reaction response.');
  for(const row of response.reactions){if(!validReactionView(row)||!entryIds.includes(row.entryId)||views.has(row.entryId))throw Error('Invalid reaction response.');views.set(row.entryId,row);}
 }
 return views;
}
export function appendReactionControls(node,entry,{document:doc,current,change,disabled=false,onError}){
 if(!eligibleReaction(entry)||!validReactionView(entry.reaction)||entry.reaction.entryId!==entry.entryId)return;
 const area=doc.createElement('div');area.className='message-reactions';area.setAttribute('role','group');area.setAttribute('aria-label','Private message reaction');
 const display=doc.createElement('span');display.textContent=entry.reaction.emoji?`Reaction: ${entry.reaction.emoji}`:'React to message';area.append(display);
 if(entry.reaction.withheld?.length){const warning=doc.createElement('p');warning.textContent='Current '+entry.reaction.withheld.join(' and ')+' unavailable after recovery; older feedback withheld. You can enter new feedback.';area.append(warning);}
 const emoji=doc.createElement('input');emoji.type='text';emoji.maxLength=64;emoji.placeholder='One emoji';emoji.setAttribute('aria-label','Your emoji');emoji.value=entry.reaction.emoji??'';emoji.disabled=disabled;
 const note=doc.createElement('input');note.type='text';note.maxLength=1000;note.placeholder='Optional explanation';note.setAttribute('aria-label','Explain or correct the feedback');note.value=entry.reaction.correction??'';note.disabled=disabled;
 let busy=false;
 const button=(label,operation,value)=>{const b=doc.createElement('button');b.type='button';b.textContent=label;b.disabled=disabled;b.onclick=async event=>{if(event?.isTrusted!==true||busy||!current())return;busy=true;for(const control of area.querySelectorAll('button,input'))control.disabled=true;try{await change(operation,value());}catch(error){if(current())onError(error);}finally{busy=false;if(current())for(const control of area.querySelectorAll('button,input'))control.disabled=disabled;}};area.append(b);};
 for(const choice of ['👍','❤️','😂','🤔','😡'])button(choice,'react',()=>choice);
 area.append(emoji);button('Save emoji','react',()=>emoji.value);button('Clear emoji','react',()=>null);
 area.append(note);button('Save explanation','correctReaction',()=>note.value);button('Clear explanation','correctReaction',()=>null);
 node.append(area);
}
