import test from 'node:test';
import assert from 'node:assert/strict';
import {Element} from './fixtures/daily-owners.mjs';
import {FixtureMutationObserver} from './fixtures/fixture-dom-observation.mjs';

test('fake renderer inserts the reminder sibling at its actual location and observes actual protected dataset transitions',async()=>{
 const parent=new Element(),other=new Element(),turns=new Element(),wall=new Element(),tail=new Element();
 parent.append(turns,tail);other.append(wall);turns.before(wall);
 assert.deepEqual(parent.children,[wall,turns,tail]);assert.equal(wall.parentNode,parent);assert.deepEqual(other.children,[]);
 const root=new Element(),events=[];const observer=new FixtureMutationObserver(records=>events.push(...records));
 observer.observe(root,{attributes:true,attributeFilter:['data-audience-protected']});
 root.dataset.unrelated='yes';root.dataset.audienceProtected='true';assert.equal(events.length,0);await Promise.resolve();
 assert.deepEqual(events,[{type:'attributes',target:root,attributeName:'data-audience-protected'}]);
 root.dataset.audienceProtected='false';observer.disconnect();await Promise.resolve();assert.equal(events.length,1);
});
