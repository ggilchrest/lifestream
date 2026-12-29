// Display-only Markdown subset. Raw HTML, images and arbitrary attributes are never parsed.
// The same accumulated source is rendered for live deltas and retained history.
const safeHref=value=>{
 if(typeof value!=='string'||value.length>2048||/[\s\u0000-\u001f\u007f<>"']/u.test(value))return null;
 try{const url=new URL(value,'https://markdown.invalid/');return ['http:','https:','mailto:'].includes(url.protocol)&&(/^(?:https?:|mailto:|\/|#)/iu.test(value))?value:null;}catch{return null;}
};
// Pipes inside escaped text or inline code are cell content, not separators.
const tableCells=line=>{
 let value=line.trim();if(value.startsWith('|'))value=value.slice(1);if(value.endsWith('|')&&!value.endsWith('\\|'))value=value.slice(0,-1);
 const cells=[];let cell='',ticks=0;
 for(let i=0;i<value.length;i++){
  const c=value[i];if(c==='\\'&&value[i+1]==='|'){cell+='|';i++;continue;}
  if(c==='`'){const run=value.slice(i).match(/^`+/u)[0];if(!ticks)ticks=run.length;else if(ticks===run.length)ticks=0;cell+=run;i+=run.length-1;continue;}
  if(c==='|'&&!ticks){cells.push(cell.trim());cell='';}else cell+=c;
 }
 cells.push(cell.trim());return cells;
};
const tableDivider=line=>line!==undefined&&line.includes('|')&&tableCells(line).every(cell=>/^:?-{3,}:?$/u.test(cell));
export function renderMessageContent(target,text,{markdown=true,document:doc=target.ownerDocument}={}){
 const source=typeof text==='string'?text:'';target.replaceChildren();target.textContent='';target.classList.toggle('message-markdown',markdown);
 if(!markdown||source.length>64000||!/[#*_`[\n~]/u.test(source)){target.textContent=source;return;}
 let remaining=4096;
 const make=(tag,text)=>{remaining--;const node=doc.createElement(tag);if(text!==undefined)node.textContent=text;return node;};
 const plain=(parent,value)=>{if(value)parent.append(make('span',value));};
 const inline=(parent,value,depth=0)=>{
  if(depth>=6||remaining<=0){plain(parent,value);return;}
  let cursor=0,buffer='',linksPossible=true;const flush=()=>{plain(parent,buffer);buffer='';};
  while(cursor<value.length){
   if(remaining<=0){buffer+=value.slice(cursor);break;}
   if(value[cursor]==='\\'&&/[\\`*_[\]{}()#+.!>~-]/u.test(value[cursor+1]??'')){buffer+=value[cursor+1];cursor+=2;continue;}
   if(value[cursor]==='`'){
    const run=value.slice(cursor).match(/^`+/u)[0],end=value.indexOf(run,cursor+run.length);
    if(end>=0){flush();parent.append(make('code',value.slice(cursor+run.length,end).replace(/\n/gu,' ')));remaining--;cursor=end+run.length;continue;}
    buffer+=run;cursor+=run.length;continue;
   }
   if(linksPossible&&value[cursor]==='['&&value[cursor-1]!=='!'){
    const close=value.indexOf('](',cursor+1),end=close>=0?value.indexOf(')',close+2):-1;
    if(close<0||end<0)linksPossible=false;
    if(close>=0&&end>=0){const href=safeHref(value.slice(close+2,end));if(href){flush();const link=make('a');link.setAttribute('href',href);link.setAttribute('rel','noopener noreferrer');inline(link,value.slice(cursor+1,close),depth+1);parent.append(link);remaining--;cursor=end+1;continue;}}
   }
   // Keep underscores inside identifiers literal in streamed and saved replies.
   const c=value[cursor],word=/[\p{L}\p{N}_]/u;
   const marker=c==='_'&&word.test(value[cursor-1]??'')?null:['**','__','*','_'].find(m=>value.startsWith(m,cursor));
   if(marker){
    let end=value.indexOf(marker,cursor+marker.length);
    while(c==='_'&&end>=0&&word.test(value[end+marker.length]??''))end=value.indexOf(marker,end+marker.length);
    if(end>cursor+marker.length){
     flush();const node=make(marker.length===2?'strong':'em');
     inline(node,value.slice(cursor+marker.length,end),depth+1);parent.append(node);remaining--;cursor=end+marker.length;continue;
    }
   }
   buffer+=value[cursor++];
  }
  flush();
 };
 const lines=source.replace(/\r\n?/gu,'\n').split('\n');let position=0;
 const blockStart=line=>/^ {0,3}(?:#{1,6}\s|`{3,}|~{3,}|[-+*]\s|\d+[.)]\s)/u.test(line);
 while(position<lines.length){
  if(!lines[position].trim()){position++;continue;}
  if(remaining<=0){target.append(make('p',lines.slice(position).join('\n')));break;}
  const line=lines[position],fence=line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/u),heading=line.match(/^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/u),item=line.match(/^(\s*)([-+*]|\d+[.)])\s+(.+)$/u);
  if(line.includes('|')&&tableDivider(lines[position+1])){
   const headers=tableCells(line),divider=tableCells(lines[position+1]);
   if(headers.length>=2&&headers.length<=16&&headers.length===divider.length&&remaining>headers.length*4+10){
    const wrapper=make('div'),table=make('table'),head=make('thead'),body=make('tbody'),row=make('tr');wrapper.className='message-table-scroll';wrapper.setAttribute('tabindex','0');wrapper.setAttribute('role','region');wrapper.setAttribute('aria-label','Response table');
    for(const value of headers){const cell=make('th');cell.setAttribute('scope','col');inline(cell,value);row.append(cell);}head.append(row);position+=2;
    let rows=0;
    while(position<lines.length&&lines[position].trim()&&lines[position].includes('|')&&rows<100&&remaining>headers.length*3+4){
     const values=tableCells(lines[position]);if(values.length!==headers.length)break;
     const row=make('tr');for(const value of values){const cell=make('td');inline(cell,value);row.append(cell);}body.append(row);position++;rows++;
    }
    table.append(head,body);wrapper.append(table);target.append(wrapper);continue;
   }
  }
  if(fence&&fence[1].length<=256){position++;const content=[];while(position<lines.length&&!new RegExp('^ {0,3}'+fence[1][0]+'{'+fence[1].length+',}\\s*$','u').test(lines[position]))content.push(lines[position++]);if(position<lines.length)position++;const pre=make('pre'),code=make('code',content.join('\n'));const language=fence[2].trim();if(/^[a-z0-9_+-]{1,32}$/iu.test(language))code.setAttribute('data-language',language);pre.append(code);target.append(pre);remaining--;continue;}
  if(heading){const node=make('h'+heading[1].length);inline(node,heading[2]);target.append(node);position++;remaining--;continue;}
  if(item){
   const stack=[];while(position<lines.length){const match=lines[position].match(/^(\s*)([-+*]|\d+[.)])\s+(.+)$/u);if(!match)break;const indent=match[1].replace(/\t/gu,'    ').length,tag=/^\d/u.test(match[2])?'ol':'ul';while(stack.length&&indent<stack.at(-1).indent)stack.pop();let level=stack.at(-1);if(!level||indent>level.indent||tag!==level.tag){const list=make(tag);if(tag==='ol'){const start=Number.parseInt(match[2],10);if(Number.isSafeInteger(start)&&start>0&&start<=1000000)list.setAttribute('start',String(start));}if(level&&indent>level.indent&&level.last)level.last.append(list);else target.append(list);level={indent,tag,list,last:null};if(stack.at(-1)?.indent===indent)stack.pop();stack.push(level);}const li=make('li');inline(li,match[3]);level.list.append(li);level.last=li;position++;remaining--;if(remaining<=0)break;}continue;
  }
  const paragraph=[line];position++;while(position<lines.length&&lines[position].trim()&&!blockStart(lines[position])&&!(lines[position].includes('|')&&tableDivider(lines[position+1])))paragraph.push(lines[position++]);const node=make('p');inline(node,paragraph.join('\n'));target.append(node);remaining--;
 }
}
