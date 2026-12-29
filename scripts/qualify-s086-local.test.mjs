import test from 'node:test';
import assert from 'node:assert/strict';
import {evaluate} from './qualify-s086-local.mjs';
import {selectExperience} from '../packages/runtime/dist/experience/selection.js';

test('a disclosure, failed attempt and wrong choice remain visible in the complete run',()=>{
 let n=0;
 const result=evaluate((state,prompt,privateAudience,now,id)=>{
  n++;
  if(n===1)throw Error('fixture failure');
  if(!privateAudience)return selectExperience(state,prompt,true,now,id);
  for(const imprint of state.imprints)imprint.value=0;
  return selectExperience(state,prompt,privateAudience,now,id);
 });
 assert.equal(n,150);
 assert.equal(result.status,'fail');
 assert.equal(result.attempts.length,150);
 assert.equal(new Set(result.attempts.map(a=>a.key)).size,150);
 assert.equal(result.attempts[0].result,'fail');
 assert.ok(result.attempts.some(a=>a.index===8&&a.choice&&a.result==='fail'));
 assert.ok(result.attempts.some(a=>a.index<3&&a.variant==='learned'&&a.choice==='reading'&&a.result==='fail'));
 for(const seed of [86,87,88]){
  const fixed=result.attempts.filter(a=>a.seed===seed&&a.variant!=='disabled');
  assert.equal(fixed.length,40);
  assert.equal(new Set(fixed.map(a=>a.context)).size,10);
 }
});
