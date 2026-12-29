import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';

test('only an admitted list card replaces an exact suffix, preserving other prose and controls',async t=>{
 const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close());
 const page=await browser.newPage();
 const source=await readFile(new URL('../web/conversation-render.js',import.meta.url),'utf8');
 await page.addScriptTag({content:source.replaceAll('export function ','function ')});
 for (const [text,metadata,admitted,expected] of [
  ['Notes.\n\nList\n- One',{intro:'Here is the list.',fallbackText:'List\n- One'},true,'Notes.\n\nHere is the list.'],
  ['List\n- One',{intro:'Added both.',fallbackText:'List\n- One'},true,'Added both.'],
  ['Keep all prose.',{intro:'Updated.',fallbackText:'other'},true,'Keep all prose.'],
  ['An existing lead.\n\nOriginal list',{intro:'',fallbackText:'Original list'},true,'An existing lead.'],
  ['Original list',{intro:'',fallbackText:'Original list'},true,'Original list'],
  ['Legacy summary',null,true,'Legacy summary'],
  ['Full fallback',{intro:'Updated.',fallbackText:'Full fallback'},false,'Full fallback'],
 ]){
  const actual=await page.evaluate(([body,meta,accepted])=>{
   const row=document.createElement('li');row.append(document.createElement('p'));
   const draw=target=>{if(!accepted)return false;target.append(document.createElement('button'));return true;};
   for(let n=0;n<2;n++)showListReply(row,body,meta,draw);
   return [row.querySelector('p').textContent,row.querySelectorAll('button').length,row.querySelectorAll('.list-surface').length];
  },[text,metadata,admitted]);
  assert.deepEqual(actual,[expected,+admitted,+admitted]);
 }
});

test('a current phone card displaces the empty snapshot and follows the reader only at the end',async t=>{
 const browser=await chromium.launch({channel:'chrome'});t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:320,height:640}});
 const source=await readFile(new URL('../web/conversation-render.js',import.meta.url),'utf8');
 await page.addScriptTag({content:source.replaceAll('export function ','function ')});
 const result=await page.evaluate(()=>{
  const list=document.createElement('ol');
  list.style.cssText='height:200px;overflow:auto;overflow-anchor:none';
  document.body.append(list);
  const previous='Your list is ready. Hardware - No items.';
  const description={intro:'',fallbackText:previous};
  const draw=card=>{
   card.textContent='Hardware. Hinges (done)';
   card.style.height='142px';
   return true;
  };
  for(let n=0;n<8;n++)appendConversationMessage(list,{role:'user',text:'Prior text',trace:String(n)});
  appendConversationMessage(list,{role:'assistant',text:previous,trace:'saved'});
  const row=list.lastElementChild, paragraph=row.querySelector('p');
  showListReply(row,previous,description,draw,{restored:true});
  const saved=paragraph.textContent,following=Math.abs(list.scrollHeight-list.clientHeight-list.scrollTop)<2;
  list.scrollTop=10;
  showListReply(row,previous,description,draw);
  const live=paragraph.textContent,top=list.scrollTop;
  showListReply(row,'Keep my note.\n\n'+previous,description,draw,{restored:true});
  const mixed=paragraph.textContent;
  showListReply(row,previous,description,()=>false,{restored:true});
  return {saved,following,live,top,mixed,fallback:paragraph.textContent,cards:row.querySelectorAll('.list-surface').length};
 });
 assert.deepEqual(result,{saved:'Current list',following:true,live:'',top:10,mixed:'Keep my note.',fallback:'Your list is ready. Hardware - No items.',cards:0});
});
