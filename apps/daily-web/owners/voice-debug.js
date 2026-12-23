// A one-turn display. Never rebuild speech from rendered chat, place it in
// browser storage or broadcast its content to other windows.
function project(input) {
  const text=input?.text, d=input?.delivery;
  if (typeof text!=='string'||!text.trim()||text.length>4000||!d||
      ![d.deliveryMode,d.urgency].every(x=>typeof x==='string'&&/^[a-zA-Z]{1,32}$/.test(x))||
      !Number.isFinite(d.pace)||!Number.isFinite(d.energy)) return null;
  return {text,delivery:{deliveryMode:d.deliveryMode,urgency:d.urgency,pace:d.pace,energy:d.energy}};
}

// Pretty print a fixed JSON shape with DOM text nodes. Speech can itself
// contain quotes, markup, newlines, and strings that look like JSON.
function formatted(doc, value) {
  const block=doc.createElement('pre'), code=doc.createElement('code');
  block.append(code);
  const json=JSON.stringify(value,null,2);
  let cursor=0;
  for (const part of json.matchAll(/"(?:[^"\\]|\\.)*"|-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/gu)) {
    const token=doc.createElement('span'), end=part.index+part[0].length;
    token.className=json[end]===':'?'vox-key':part[0][0]==='"'?'vox-string':'vox-number';
    token.textContent=part[0];
    code.append(doc.createTextNode(json.slice(cursor,part.index)),token);
    cursor=end;
  }
  code.append(doc.createTextNode(json.slice(cursor)));
  return block;
}

export function installVoiceDebug({root,scope}) {
  const doc=root.ownerDocument, panel=root.parentElement;
  let active=null;
  const current=()=>{try{return scope();}catch{return null;}};
  const make=(tag,text)=>{const node=doc.createElement(tag);node.textContent=text;return node;};
  function clear() {
    active=null;
    const blank=make('div','');
    blank.className='vox-empty';
    blank.append(make('strong','No speech requests yet'),make('p','Start a voice chat or choose Read aloud on a reply to see what Daily sends to VoxCPM2.'));
    root.replaceChildren(blank);
  }
  function check() { if (active && active.scope!==current()) clear(); }
  function begin(source) {
    const owner=current();
    if(!owner){clear();return null;}
    const task={scope:owner,seen:new Set(),length:0};
    clear();
    active=task;
    return (segmentId,input)=>{
      if(active!==task)return;
      check();
      if(active!==task||typeof segmentId!=='string'||!segmentId||segmentId.length>160||
          task.seen.has(segmentId)||task.seen.size>=128)return;
      const value=project(input);
      if(!value||task.length+value.text.length>64000)return;
      const following=panel.scrollHeight-panel.scrollTop-panel.clientHeight<28;
      if(!task.seen.size){
        const heading=make('div','');
        heading.className='vox-heading';
        heading.append(make('strong','VoxCPM2'),make('span',source));
        root.replaceChildren(heading);
      }
      task.seen.add(segmentId);task.length+=value.text.length;
      const card=doc.createElement('section');
      card.append(make('h3','Segment '+task.seen.size),formatted(doc,value));
      root.append(card);
      if(following)panel.scrollTop=panel.scrollHeight;
    };
  }
  clear();
  window.addEventListener('pagehide',clear);
  doc.addEventListener('visibilitychange',()=>{if(doc.hidden)clear();});
  for(const name of ['auth','user-context','assistant','effective-subject','audience','session-context','shell-scope','session-projection-invalidated'])
    window.addEventListener('lifestream-'+name,check);
  return {begin,check,clear};
}
