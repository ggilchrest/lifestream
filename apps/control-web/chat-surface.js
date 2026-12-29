/** Locally implemented subset of Google's A2UI v0.8 standard catalog.
 * This standalone module is also shipped in the phone bundle. */
const catalog = 'https://a2ui.org/specification/v0_8/standard_catalog_definition.json';
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const current = new WeakMap();
const record = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const label = (v,max=2048) => typeof v === 'string' && v.length<=max && !!v.trim() && !/[\u0000-\u001f\u007f]/.test(v);
function requireValue(valid) { if (!valid) throw Error('Unsupported card'); }
function fields(value,...names) {
  requireValue(record(value) && Object.keys(value).length===names.length &&
    names.every(name=>Object.hasOwn(value,name)));
  return value;
}

// Compare the original wall fields against every nearby offset. Date's implicit
// choice at a repeated minute and its normalization across a gap are both unsafe.
function wallInstant(input) {
  const match=/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)$/.exec(input.value);
  if (!match) throw Error('Choose a date and time, including the minute.');
  if (!Intl.DateTimeFormat().resolvedOptions().timeZone) throw Error('Choose a time zone on this device.');
  const wanted=Date.UTC(+match[1],+match[2]-1,+match[3],+match[4],+match[5]);
  const offsets=new Set();
  for (let h=-48;h<=48;h+=6) offsets.add(new Date(wanted+h*3600000).getTimezoneOffset());
  const matches=[...offsets].map(offset=>new Date(wanted+offset*60000)).filter(d =>
    d.getFullYear()===+match[1] && d.getMonth()+1===+match[2] && d.getDate()===+match[3] &&
    d.getHours()===+match[4] && d.getMinutes()===+match[5]);
  if (!matches.length) throw Error('That local time does not exist. Choose another time.');
  if (matches.length!==1) throw Error('That local time occurs twice. Choose a different minute outside the repeated hour.');
  if (matches[0].getTime()<=Date.now()) throw Error('Choose a future date and time.');
  return matches[0].toISOString();
}

// A list may be shown several times in one transcript. The surface IDs
// differ but the item's host-owned revision is the same. Compare only
// validated cards still mounted in the caller's conversation. Do not keep
// a cross-chat ledger or copy an action grant onto a different surface.
const cards=new WeakMap();
function retireOlderActions(root,card,state) {
  if (!root || !state.items.length) return;
  cards.set(card,state);
  const newest=new Map();
  const related=[state];
  for (const entry of state.items) newest.set(entry.item,entry);
  for (const node of root.querySelectorAll('.a2ui-card')) {
    const peer=cards.get(node);
    if (!peer || peer===state || peer.root!==root || current.get(peer.target)!==peer) continue;
    related.push(peer);
    for (const entry of peer.items) {
      const prior=newest.get(entry.item);
      if (prior && prior.revision<entry.revision) newest.set(entry.item,entry);
    }
  }
  const doc=card.ownerDocument;
  for (const peer of related) {
    const marked=new Set();
    for (const entry of peer.items) {
      const {button,item,revision}=entry;
      const latest=newest.get(item);
      if (!latest || latest.revision<=revision || !peer.target.contains(button)) continue;
      const move=doc.activeElement===button || (peer.focused===button && doc.activeElement===doc.body);
      button.disabled=true;
      button.onclick=null;
      if (marked.has(item)) button.remove();
      else {
        const label=doc.createElement('span');
        label.textContent='Earlier version. Use the updated card.';
        button.replaceWith(label);
        marked.add(item);
      }
      if (move && latest.button.isConnected && !latest.button.disabled)
        latest.button.focus({preventScroll:true});
    }
  }
}

export function renderChatSurface(target, messages, onAction, conversationRoot) {
  const previous=current.get(target);
  current.delete(target);
  try {
    requireValue(Array.isArray(messages) && messages.length===2 && typeof onAction==='function');
    const {surfaceUpdate:update}=fields(messages[0],'surfaceUpdate');
    const {beginRendering:start}=fields(messages[1],'beginRendering');
    fields(update,'surfaceId','components');
    const explicit=record(start) && Object.hasOwn(start,'catalogId');
    fields(start,'surfaceId','root',...(explicit?['catalogId']:[]));
    requireValue(label(start.surfaceId,160) && start.surfaceId===update.surfaceId &&
      (!explicit || start.catalogId===catalog) && Array.isArray(update.components) &&
      update.components.length>0 && update.components.length<=4096);
    const nodes=new Map(),seen=new Set(),controls=[];
    for (const node of update.components) {
      const {id,component}=fields(node,'id','component');
      requireValue(label(id,160) && !nodes.has(id) && record(component) && Object.keys(component).length===1);
      nodes.set(id,component);
    }
    const doc=target.ownerDocument??document;
    const state={pending:false,focused:null,items:[],root:conversationRoot,target};
    const error=doc.createElement('div');
    error.setAttribute('role','alert');
    let input,needsTime=false;
    const live = () => current.get(target)===state;
    const busy = flag => {
      state.pending=flag;
      target.setAttribute('aria-busy',String(flag));
      for (const control of controls) if (target.contains(control)) control.disabled=flag;
    };
    function submit(button,args) {
      if (!live() || state.pending || !target.contains(button) || !button.isConnected || button.disabled) return;
      error.textContent='';
      state.focused=doc.activeElement===button?button:null;
      busy(true);
      const settle = failed => {
        if (!live()) return;
        busy(false);
        if (failed) {
          for (const control of controls) control.disabled=true;
          error.textContent='The action could not be confirmed. Reopen the saved list before trying again.';
        } else if (state.focused && doc.activeElement===doc.body) button.focus({preventScroll:true});
        state.focused=null;
      };
      try {
        const task=onAction(...args);
        if (typeof task?.then==='function') Promise.resolve(task).then(()=>settle(false),()=>settle(true));
        else settle(false);
      } catch { settle(true); }
    }
    function build(id,depth) {
      const component=nodes.get(id);
      requireValue(component && depth<=16 && !seen.has(id));
      seen.add(id);
      const type=Object.keys(component)[0];
      if (type==='Text') {
        const {text}=fields(component.Text,'text');
        const {literalString}=fields(text,'literalString');
        requireValue(label(literalString));
        const span=doc.createElement('span');
        span.textContent=literalString;
        return span;
      }
      if (type==='Row' || type==='Column') {
        const {children}=fields(component[type],'children');
        const {explicitList}=fields(children,'explicitList');
        requireValue(Array.isArray(explicitList) && explicitList.length>0 && explicitList.length<=nodes.size);
        const group=doc.createElement('div');
        group.className=type==='Row'?'a2ui-row':'a2ui-column';
        for (const child of explicitList) group.append(build(child,depth+1));
        return group;
      }
      if (type==='DateTimeInput') {
        const field=fields(component.DateTimeInput,'value','enableDate','enableTime');
        requireValue(fields(field.value,'path').path==='/when' && field.enableDate===true && field.enableTime===true && !input);
        input=doc.createElement('input');
        input.type='datetime-local';
        input.required=true;
        input.setAttribute('aria-label','Reminder date and time');
        input.oninput=()=>{input.setCustomValidity('');input.removeAttribute('aria-invalid');error.textContent='';};
        controls.push(input);
        return input;
      }
      requireValue(type==='Button');
      const {action,child}=fields(component.Button,'child','action');
      const {name,context}=fields(action,'name','context');
      requireValue(nodes.get(child)?.Text && Array.isArray(context) && context.length<=3);
      const args=new Map();
      for (const field of context) {
        const {key,value}=fields(field,'key','value');
        requireValue(typeof key==='string' && !args.has(key));
        args.set(key,value);
      }
      const literal=key=>fields(args.get(key),'literalString').literalString;
      const button=doc.createElement('button');
      button.type='button';
      button.append(build(child,depth+1));
      controls.push(button);
      if (name==='page') {
        const command=literal('command');
        requireValue(args.size===1 && label(command,200) &&
          /^(show my .{1,100} list|what's left(?: on my .{1,100} list)?) page [1-9]\d{0,5}$/i.test(command));
        button.onclick=()=>submit(button,['chat',command]);
      } else if (name==='schedule') {
        const title=literal('title'),kind=literal('kind');
        requireValue(label(title,512) && ['time','shop','departure'].includes(kind));
        if (kind==='time') {
          requireValue(!needsTime && args.size===3 && fields(args.get('when'),'path').path==='/when');
          needsTime=true;
          button.onclick=()=>{
            if (!live() || state.pending || !button.isConnected) return;
            let date;
            try { date=wallInstant(input); }
            catch (reason) {
              error.textContent=reason.message;
              input.setCustomValidity(reason.message);
              input.setAttribute('aria-invalid','true');
              input.focus();
              return;
            }
            submit(button,['chat','Remind me at '+date+' to '+title]);
          };
        } else {
          requireValue(args.size===2);
          const trigger=kind==='shop'?' next time I am in the shop':' next time I leave home';
          button.onclick=()=>submit(button,['chat','Remind me to '+title+trigger]);
        }
      } else {
        requireValue(['done','reopen','snooze'].includes(name) && args.size===2);
        const item=literal('item'), revision=fields(args.get('revision'),'literalNumber').literalNumber;
        requireValue(typeof item==='string' && uuid.test(item) && Number.isSafeInteger(revision) && revision>0);
        if (explicit) state.items.push({item,revision,button});
        button.onclick=()=>submit(button,[name,item,revision]);
      }
      return button;
    }
    const root=build(start.root,0);
    requireValue(seen.size===nodes.size && needsTime===!!input);
    const transfer=target.contains(doc.activeElement) || (previous?.focused && doc.activeElement===doc.body);
    const card=doc.createElement('div');
    card.className='a2ui-card';
    card.setAttribute('role','group');
    card.setAttribute('aria-label',root.querySelector('span')?.textContent || root.textContent.slice(0,160));
    card.tabIndex=-1;
    card.append(root,error);
    target.replaceChildren(card);
    current.set(target,state);
    busy(false);
    if (explicit) retireOlderActions(conversationRoot,card,state);
    if (transfer) (controls.find(control=>target.contains(control))??card).focus({preventScroll:true});
    return true;
  } catch {
    if (previous) { target.replaceChildren();target.removeAttribute('aria-busy'); }
    return false;
  }
}

/** Construct the private submission directly. The user's editable draft never
 * doubles as a transport for a button. Only the pinned producer adds bindings. */
export function chatAction(messages,name,item,itemRevision,reminderClientId) {
  const begin=messages[1].beginRendering;
  const bound=begin.catalogId===catalog;
  return {
    userInput:name==='chat'?item:name+' '+item+(name==='snooze'?' for 10 minutes':''),
    ...(itemRevision!==undefined?{itemRevision}:{}),
    ...(bound?{listSurfaceId:begin.surfaceId}:{}),
    ...(bound&&reminderClientId?{reminderClientId}:{}),
  };
}

// The command and item ID remain in the original submission for recovery.
// Only a button can supply this payload. A typed message is always verbatim.
export function cardPrompt(payload, text) {
  if(!payload?.listSurfaceId || !Number.isSafeInteger(payload.itemRevision))return text;
  if(text.startsWith('done '))return 'Mark this item done';
  if(text.startsWith('reopen '))return 'Reopen this item';
  if(text.startsWith('snooze '))return 'Snooze this reminder for 10 minutes';
  return text;
}

/** One bounded lookup with the original operation ID. This path cannot send
 * a new command. Never enable old controls based on a partial response. */
export async function readSavedCard(payload,request,isCurrent) {
  if (!payload?.listSurfaceId || payload.reminderClientId || !isCurrent()) return;
  const response=await request({...payload,refreshListSurface:true},AbortSignal.timeout(6000));
  if (!isCurrent() || !response.ok || !response.headers.get('content-type')?.includes('text/event-stream')) return;
  const reader=response.body.getReader(),decoder=new TextDecoder('utf-8',{fatal:true});
  let wire='';
  try {
    while (true) {
      const {value,done}=await reader.read();
      if (!isCurrent()) return;
      wire+=decoder.decode(value,{stream:!done});
      if (wire.length>262144) return;
      if (done) break;
    }
  } finally { await reader.cancel().catch(()=>{}); }
  const frames=wire.split('\n\n');
  if (frames.length!==5 || frames[4]!=='' || !isCurrent()) return;
  const expected=['interaction.started','message.delta','message.surface','interaction.completed'];
  const data=expected.map((event,index)=>{
    const prefix='event: '+event+'\ndata: ';
    if (!frames[index].startsWith(prefix)) throw Error('Unexpected card state');
    return JSON.parse(frames[index].slice(prefix.length));
  });
  const [start,delta,surface]=data;
  if (start.assistantId!==payload.assistantId || !uuid.test(start.interactionId) ||
      data.some(value=>value.interactionId!==start.interactionId) || typeof delta.text!=='string' ||
      !['saved','unconfirmed'].includes(surface.originalOperation) ||
      surface.messages?.[1]?.beginRendering?.catalogId!==catalog) return;
  return {messages:surface.messages,text:delta.text,confirmed:surface.originalOperation==='saved'};
}
