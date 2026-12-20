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
