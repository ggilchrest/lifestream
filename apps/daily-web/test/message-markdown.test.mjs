import test from 'node:test';
import assert from 'node:assert/strict';
import {renderMessageContent} from '../owners/message-markdown.js';
class Node{
 constructor(tag,doc){this.tagName=tag;this.ownerDocument=doc;this.children=[];this.attrs={};this.value='';this.classList={toggle(){}};}
 set textContent(value){this.value=value;this.children=[];}get textContent(){return this.value+this.children.map(n=>n.textContent).join('');}
 append(...nodes){this.children.push(...nodes);}replaceChildren(...nodes){this.value='';this.children=nodes;}setAttribute(k,v){this.attrs[k]=v;}
}
const doc={createElement:tag=>new Node(tag,doc)},root=()=>doc.createElement('div');
const all=(node,tag)=>[...(node.tagName===tag?[node]:[]),...node.children.flatMap(n=>all(n,tag))];
test('headings, nested lists, emphasis, inline code, fenced code and safe links use semantic DOM',()=>{
 const r=root();renderMessageContent(r,'# Title\n\n**Bold** and *soft* with `a<b`.\n\n- First\n  - Child\n- Second\n\n3. Third\n4. Fourth\n\n```js\n<script>literal()</script>\n```\n\n[Docs](https://example.com/docs)');
 assert.equal(all(r,'h1')[0].textContent,'Title');assert.equal(all(r,'strong')[0].textContent,'Bold');assert.equal(all(r,'em')[0].textContent,'soft');assert.equal(all(r,'ul').length,2);assert.equal(all(r,'li').length,5);assert.equal(all(r,'ol')[0].attrs.start,'3');assert.equal(all(r,'pre')[0].textContent,'<script>literal()</script>');assert.equal(all(r,'a')[0].attrs.href,'https://example.com/docs');assert.equal(all(r,'script').length,0);
});
test('raw HTML, event attributes, image syntax and unsafe or obfuscated URLs remain inert',()=>{
 for(const url of ['javascript:alert(1)','JaVaScRiPt:alert','data:text/html,evil','vbscript:evil','file:///etc/passwd','java\tscript:evil','https://example.com/\"onclick=evil']){
  const r=root();renderMessageContent(r,`<img src=x onerror=evil><script>evil()</script> **safe** [bad](${url}) ![tracking](https://example.com/pixel)`);assert.equal(all(r,'a').length,0);for(const tag of ['img','script','iframe','svg','style'])assert.equal(all(r,tag).length,0);assert.match(r.textContent,/<img src=x onerror=evil>/);
 }
});
test('only explicit HTTP HTTPS mailto and local links are admitted, no automatic network media',()=>{
 for(const url of ['http://example.com','https://example.com','mailto:hello@example.com','/daily/','#reply']){const r=root();renderMessageContent(r,`[go](${url})`);assert.equal(all(r,'a')[0].attrs.href,url);assert.equal(all(r,'a')[0].attrs.rel,'noopener noreferrer');}
});
test('accumulated incomplete chunks converge to the same final and reloaded DOM without HTML execution',()=>{
 const source='## Heading\n\n**Bold** and `literal <b>`.\n\n- First\n- Second\n\n```txt\na < b\n```';const stream=root();let partial='';for(const chunk of [source.slice(0,18),source.slice(18,34),source.slice(34,69),source.slice(69)]){partial+=chunk;renderMessageContent(stream,partial);assert.equal(all(stream,'b').length,0);}const saved=root();renderMessageContent(saved,source);const snapshot=n=>({tag:n.tagName,text:n.value,attrs:n.attrs,children:n.children.map(snapshot)});assert.deepEqual(snapshot(stream),snapshot(saved));assert.equal(all(stream,'h2').length,1);assert.equal(all(stream,'pre').length,1);
});
test('unclosed code fence remains literal code; human text and large input stay plaintext',()=>{
 const r=root();renderMessageContent(r,'```html\n<img src=x onerror=evil>');assert.equal(all(r,'code')[0].textContent,'<img src=x onerror=evil>');renderMessageContent(r,'**human**',{markdown:false});assert.equal(r.textContent,'**human**');assert.equal(all(r,'strong').length,0);const large='**x**'.repeat(14000);renderMessageContent(r,large);assert.equal(r.textContent,large);assert.equal(all(r,'strong').length,0);
});


test('bounded malformed delimiter runs remain visible without unbounded node growth',()=>{
 for(const text of ['['.repeat(64000),'`'.repeat(64000),'**x** '.repeat(10000)+'END_RESPONSE']){const r=root();renderMessageContent(r,text);assert.ok(all(r,'span').length+all(r,'strong').length<9000);assert.ok(r.textContent.length>0);assert.equal(all(r,'a').length,0);if(text.includes('END_RESPONSE'))assert.ok(r.textContent.endsWith('END_RESPONSE'));}
});

test('tables render semantic headers and preserve numbers, escaped pipes and inert code',()=>{
 const r=root();renderMessageContent(r,'Summary.\n\n| Year | High | Notes |\n|---|---:|---|\n| 2025 | -12.50 °C | `a|b` and x\\|y |\n| 2024 | $1,234.50 | <img src=x onerror=evil> |');
 assert.equal(all(r,'table').length,1);assert.equal(all(r,'th').length,3);assert.equal(all(r,'td').length,6);
 assert.equal(all(r,'th')[0].attrs.scope,'col');assert.equal(all(r,'td')[0].textContent,'2025');assert.equal(all(r,'td')[1].textContent,'-12.50 °C');assert.match(all(r,'td')[2].textContent,/a\|b and x\|y/);assert.equal(all(r,'img').length,0);
});
test('table streaming converges to saved rendering and malformed/oversized rows stay visible',()=>{
 const text='Opening.\n\n| A | B |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |',stream=root(),saved=root();
 for(let i=0;i<=text.length;i++)renderMessageContent(stream,text.slice(0,i));renderMessageContent(saved,text);
 const shape=n=>({tag:n.tagName,text:n.value,attrs:n.attrs,children:n.children.map(shape)});assert.deepEqual(shape(stream),shape(saved));
 renderMessageContent(stream,text+'\n| extra | invalid | cell |');assert.match(stream.textContent,/extra/);
 const wide='|'+Array(18).fill('Header').join('|')+'|\n|'+Array(18).fill('---').join('|')+'|';renderMessageContent(stream,wide);assert.equal(all(stream,'table').length,0);assert.match(stream.textContent,/Header/);
});

test('embedded underscores preserve identifiers while ordinary emphasis still renders',()=>{
 const r=root();
 renderMessageContent(r,'NEW_TURN_TEXT keeps field__name__here and _emphasis_ with **bold**');
 assert.equal(r.textContent,'NEW_TURN_TEXT keeps field__name__here and emphasis with bold');
 assert.equal(all(r,'em').length,1);
 assert.equal(all(r,'strong').length,1);
});
