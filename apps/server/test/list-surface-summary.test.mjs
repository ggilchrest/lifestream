import assert from 'node:assert/strict';
import test from 'node:test';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {Database} from '../../../packages/storage-sqlite/src/database.ts';
import {loadCalendarBasicMigrations} from '../../../packages/storage-sqlite/src/mobile-calendar-migrations.ts';
import {chatCatalog,personalListReply,reminderSurface} from '../src/runtime/list-surface.ts';
import {listCommand} from '../src/runtime/personal-lists.ts';

test('list progress and comparisons use saved counts, named cells and no commands or controls', async t=>{
  const db=new Database({path:':memory:',migrations:loadCalendarBasicMigrations(true,true,true)});
  db.migrate();t.after(()=>db.close());
  const chat=(text,owner='owner')=>personalListReply(db,owner,listCommand(text),randomUUID(),'America/Chicago',Date.now());
  const first=chat('Add hinges to my Work list');
  const nodes=reply=>reply.messages[0].surfaceUpdate.components;
  assert.equal(nodes(first).find(n=>n.id==='confirmation').component.Text.text.literalString,"I've added the item to your list.");
  chat('Add coffee to my Work list','another');
  chat('Add nails to my Work list');
  chat('Mark hinges done');
  chat('Create a groceries list');
  const count=()=>db.connection.prepare('SELECT COUNT(*) AS n FROM personal_list_commands').get().n;
  const initial=count();
  const progress=chat('Show progress on my work list');
  const comparison=chat('Compare my Work list with my groceries list');
  for(const [reply,n] of [[progress,1],[comparison,2]]){
    const {beginRendering:b}=reply.messages[1];
    assert.equal(b.catalogId,chatCatalog);
    assert.equal(b.surfaceId,reply.messages[0].surfaceUpdate.surfaceId);
    assert.equal(nodes(reply).filter(x=>x.component.Row).length,n);
    assert.ok(nodes(reply).every(x=>x.component.Text||x.component.Row||x.component.Column));
    assert.equal(reply.listPresentation.fallbackText,reply.text);
    for (const node of nodes(reply)) if(node.component.Text)
      assert.ok(reply.text.includes(node.component.Text.text.literalString));
    assert.match(reply.text,/Work — 1 open, 1 done, 0 cancelled/);
    assert.doesNotMatch(reply.text,/coffee/);
  }
  assert.match(comparison.text,/groceries — 0 open, 0 done/);
  assert.throws(()=>chat('Compare my Work list with my work list'),/different/);
  assert.throws(()=>chat('Compare my Work list with my groceries list','another'),/saved list/);
  assert.equal(count(),initial);
  const prompt=chat('Remind me to read a book');
  assert.equal(prompt.messages[1].beginRendering.catalogId,chatCatalog);
  assert.equal(count(),initial);
  const safe=reminderSurface({id:randomUUID(),revision:1,title:'Secret title'},'generic');
  assert.doesNotMatch(JSON.stringify(safe),/Secret title|Button/);
  assert.equal(safe[1].beginRendering.catalogId,chatCatalog);
  assert.deepEqual(await readFile(new URL('../../control-web/chat-surface.js',import.meta.url)),
    await readFile(new URL('../../daily-web/owners/chat-surface.js',import.meta.url)));
});
