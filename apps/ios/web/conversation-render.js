// A visual group never merges or changes the identities held by history.
function trimToLimit(list){
 const size=()=>[...list.children].reduce((n,item)=>n+(item.dataset.voiceGroup==='true'?item.querySelectorAll('[data-message-id]').length:1),0);
 while(size()>100){const first=list.firstElementChild;if(first.dataset.voiceGroup==='true'){const parts=first.querySelectorAll('[data-message-id]');if(parts.length>1){parts[0].remove();const next=parts[1];if(next.textContent.startsWith(' '))next.textContent=next.textContent.slice(1);}else first.remove();}else first.remove();}
}
export function appendConversationMessage(list,{role,text,trace,append=false,groupVoice=false}){
 const following=list.scrollHeight-list.clientHeight-list.scrollTop <= 64;
 const items=[...list.children];
 if(groupVoice&&items.some(item=>[...item.querySelectorAll('[data-message-id]')].some(part=>part.dataset.messageId===trace)))return;
 if(role==='assistant'&&!text)return;
 let entry=append?items.find(item=>item.dataset.trace===trace&&item.dataset.role===role):null;
 if(!entry&&groupVoice){const last=list.lastElementChild;if(last?.dataset.role==='user'&&last.dataset.voiceGroup==='true')entry=last;}
 if(!entry){entry=document.createElement('li');entry.dataset.role=role;entry.dataset.trace=trace;if(groupVoice)entry.dataset.voiceGroup='true';entry.append(document.createElement('strong'),document.createElement('p'));entry.firstChild.textContent=role==='user'?'You':'Assistant';list.append(entry);}
 if(groupVoice){const part=document.createElement('span');part.dataset.messageId=trace;const existing=entry.lastChild.textContent,separator=existing&&!/\s$/.test(existing)&&!/^\s|^[,.;:!?]/.test(text)?' ':'';part.textContent=separator+text;entry.lastChild.append(part);}
 else entry.lastChild.textContent=((append?entry.lastChild.textContent:'')+text).slice(-64000);
 trimToLimit(list);if(following)list.scrollTop=list.scrollHeight;
}

// Keyboard and orientation changes can queue a scroll event before the
// ResizeObserver callback. Compare against the last painted size so a
// shrinking viewport cannot be mistaken for the reader scrolling away.
export function trackConversationViewport(list){
 let width=list.clientWidth,height=list.clientHeight,following=true,top=list.scrollTop;
 const pinned=()=>list.scrollHeight-list.clientHeight-list.scrollTop<=64;
 const scrolled=()=>{
  const resized=width!==list.clientWidth||height!==list.clientHeight;
  if(!resized||list.scrollTop<top-1)following=pinned();
  top=list.scrollTop;
 };
 const resize=()=>{
  if(!list.clientHeight)return;
  width=list.clientWidth;height=list.clientHeight;
  if(following)list.scrollTop=list.scrollHeight;
  top=list.scrollTop;
 };
 list.addEventListener('scroll',scrolled,{passive:true});
 const observer=new ResizeObserver(resize);
 observer.observe(list);
 return ()=>{observer.disconnect();list.removeEventListener('scroll',scrolled);};
}


// One ephemeral bubble per native call. A snapshot replaces its prior text,
// including the final snapshot; it never appends a second assistant reply.
export function presentTypedReply(list, trace, text, state) {
 if (!['streaming','completed','interrupted'].includes(state) || typeof text!=='string' || text.length>64000) return null;
 let row=[...list.children].find(item=>item.dataset.role==='assistant' && item.dataset.trace===trace);
 if(!row && text){appendConversationMessage(list,{role:'assistant',trace,text});row=list.lastElementChild;}
 if(!row)return null;
 const following=list.scrollHeight-list.clientHeight-list.scrollTop<=64;
 row.querySelector('p').textContent=text;
 row.dataset.replyState=state;
 row.querySelector('strong').textContent = state==='streaming'?'Assistant · replying…':state==='interrupted'?'Assistant · incomplete reply':'Assistant';
 if(following)list.scrollTop=list.scrollHeight;
 return row;
}

// Compact only the exact server-authored suffix and only after the card renders.
export function showListReply(row, fullText, descriptor, render, {restored=false}={}) {
 const list=row.parentElement;
 const following=list&&row===list.lastElementChild&&list.scrollHeight-list.clientHeight-list.scrollTop<=64;
 const paragraph=row.querySelector('p');
 const prior=row.querySelector('.list-surface');
 const card=document.createElement('div');card.className='list-surface';
 if(!render(card)){
  prior?.remove();paragraph.textContent=fullText;
  if(following)list.scrollTop=list.scrollHeight;
  return false;
 }
 let lead=fullText;
 const intro=descriptor?.intro, fallback=descriptor?.fallbackText;
 if(typeof intro==='string'&&intro.length<=2048&&typeof fallback==='string'&&fallback.length>0&&fullText.endsWith(fallback)){
  const prefix=fullText.slice(0,fullText.length-fallback.length);
  const space=prefix&&!/\s$/.test(prefix)&&!/^\s/.test(intro)?' ':'';
  if(intro.trim())lead=prefix+space+intro;
  else if(prefix.trim())lead=prefix.trimEnd();
  // A restored list is a fresh read. Its former plain-text equivalent
  // can disagree with the rows and actions shown now.
  else if(card.textContent.trim())lead=restored?'Current list':'';
 }
 paragraph.textContent=lead;
 if(prior)prior.replaceWith(card);else row.append(card);
 if(following)list.scrollTop=list.scrollHeight;
 return true;
}
