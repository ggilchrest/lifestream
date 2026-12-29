import assert from 'node:assert/strict';
import test from 'node:test';
import {workspaceBrowser} from './fixtures/workspace-browser.mjs';

const options={timeout:90000,skip:!process.env.PLAYWRIGHT_MODULE};
const route='/api/runtime/v1/messages';
const send=async(page,text)=>{
  await page.locator('#room-message:enabled').fill(text);
  await page.locator('#room-send:enabled').click();
};
const cardButton=(page,name)=>page.locator('.list-surface:visible').getByRole('button',{name,exact:true}).last();

for (const delivery of [false,true])test('Daily keeps the draft and reads back one lost card result with delivery '+delivery,options,async t=>{
  const f=await workspaceBrowser(t,{server:delivery?{conversationDeliverySchemaPlan:'conversation-delivery/1'}:{}});
  const {page}=f;
  await f.enter();
  const posts=[],draft='Unsent: I also need to ask another question.';
  await page.route('**'+route,async intercepted=>{
    const payload=intercepted.request().postDataJSON();
    posts.push(payload);
    if(payload.listSurfaceId&&!payload.refreshListSurface){
      const response=await intercepted.fetch();
      assert.equal(response.status(),200,await response.text());
      return intercepted.abort('failed');
    }
    return intercepted.continue();
  });
  try{
    await send(page,'Add clamps to my hardware list');
    const done=cardButton(page,'Done');
    await done.waitFor();
    await page.locator('#room-send:enabled').waitFor();
    await page.locator('#room-message').fill(draft);
    const candidate=page.locator('#room-saved-timeline .list-surface:visible');
    await candidate.last().waitFor();
    await cardButton(page,'Done').focus();
    await page.keyboard.press('Enter');
    await cardButton(page,'Reopen').waitFor({timeout:16000});
    await page.waitForFunction(()=>!document.querySelector('#room-send')?.disabled);
    assert.equal(await page.locator('#room-message').inputValue(),draft);
    assert.equal(posts.filter(p=>p.userInput.startsWith('done ')&&!p.refreshListSurface).length,1);
    const action=posts.find(p=>p.listSurfaceId&&!p.refreshListSurface);
    assert.ok(action.itemRevision===1&&action.requestId&&action.conversationId);
    assert.equal((await page.locator('#conversation').innerText()).includes(action.userInput),false);
    for (const repair of posts.filter(p=>p.refreshListSurface))
      assert.deepEqual(repair,{...action,refreshListSurface:true});
    if(!delivery)assert.equal(posts.filter(p=>p.refreshListSurface).length,1);
    assert.ok(posts.every(p=>!JSON.stringify(p).includes(draft)));
    assert.deepEqual(f.app.database.connection.prepare('SELECT title,revision,done FROM personal_list_items')
      .all().map(item=>({...item})),[{title:'clamps',revision:2,done:1}]);
    await page.reload();await f.ready(page);
    await cardButton(page,'Reopen').waitFor();
    const transcript=await page.locator('#room-saved-timeline').innerText();
    assert.match(transcript,/Mark this item done/);
    assert.ok(!transcript.includes(action.userInput));
    assert.deepEqual(f.errors,[]);
  }catch(error){
    t.diagnostic(JSON.stringify({failures:f.errors,posts:posts.map(p=>({refresh:p.refreshListSurface,card:!!p.listSurfaceId})),
      status:await page.locator('#room-status').textContent().catch(()=>''),cards:await page.locator('.list-surface').allTextContents(),
      room:(await page.locator('#conversation').innerText()).slice(-780)}));
    throw error;
  }
});

test('a declined list action keeps the draft and permits ordinary chat after list authority expires',options,async t=>{
  let offset=0;
  const f=await workspaceBrowser(t,{server:{conversationDeliverySchemaPlan:'conversation-delivery/1'},authNow:()=>Date.now()+offset});
  const {page}=f;
  await f.enter();
  await send(page,'Hello');
  await page.locator('#room-saved-timeline').getByText('Fixture response: Hello',{exact:true}).waitFor();
  await send(page,'Add brushes to my hardware list');
  await page.locator('#room-saved-timeline .list-surface').last().waitFor();
  const input=page.locator('#room-message');
  await input.fill('What is new?');
  const denied=page.waitForResponse(r=>r.url().endsWith(route)&&r.request().postDataJSON()?.listSurfaceId);
  offset=31*60*1000;
  await cardButton(page,'Done').click();
  const failure=await denied;
  assert.equal(failure.status(),403);
  assert.doesNotMatch(await failure.text(),/brushes|hardware/i);
  await page.locator('#room-send:enabled').waitFor();
  assert.equal(await input.inputValue(),'What is new?');
  assert.equal(f.app.database.connection.prepare('SELECT done FROM personal_list_items').get().done,0);
  await page.locator('#room-send').click();
  await page.locator('#room-saved-timeline').getByText('Fixture response: What is new?',{exact:true}).waitFor();
  await page.locator('#room-saved-timeline').getByText('Fixture response: Hello',{exact:true}).waitFor();
  assert.equal(await page.locator('.list-surface:visible button').count(),0);
  assert.deepEqual(f.errors,[]);
});

test('an old list button settles without a second user turn or a blank failure on the other screen',options,async t=>{
  const f=await workspaceBrowser(t,{server:{conversationDeliverySchemaPlan:'conversation-delivery/1'}});
  const a=f.page,b=await f.open();
  await f.enter();
  await send(a,'Add hinges to my hardware list');
  await cardButton(a,'Done').waitFor();
  await a.locator('#room-send:enabled').waitFor();
  await f.enter(b,f.credentials);
  await b.locator('#open-search').click();
  const search=b.getByRole('dialog',{name:'Search chats'});
  await search.getByRole('searchbox').fill('hinges');
  await search.getByRole('button',{name:'Search chats'}).click();
  await search.locator('[data-history=search] button').filter({hasText:'Add hinges to my hardware list'}).first().click();
  await search.waitFor({state:'hidden'});
  await b.locator('#room-saved-timeline').getByText('Add hinges to my hardware list',{exact:true}).waitFor();
  await send(b,'Show my hardware list');
  await cardButton(b,'Done').waitFor();
  await b.locator('#room-send:enabled').waitFor();
  const draft='Keep my unsent note';
  await b.locator('#room-message').fill(draft);
  await a.bringToFront();
  await cardButton(a,'Done').click();
  await cardButton(a,'Reopen').waitFor();
  await b.bringToFront();
  const saved=b.locator('#room-saved-timeline').getByText('Mark this item done',{exact:true});
  // The second session still has the old grant. Deliberately use it now.
  const rejected=b.waitForResponse(r=>r.url().endsWith(route)&&r.request().method()==='POST'&&r.request().postDataJSON()?.itemRevision===1);
  await cardButton(b,'Done').click();
  assert.equal((await rejected).status(),409);
  await saved.waitFor();
  await cardButton(b,'Reopen').waitFor();
  await b.locator('#room-send:enabled').waitFor();
  await b.waitForFunction(()=>!document.querySelector('#conversation').innerText.includes('Checking delivery'));
  assert.equal(await b.locator('#room-message').inputValue(),draft);
  assert.equal(await cardButton(b,'Done').count(),0);
  assert.equal(await saved.count(),1);
  const conversation=await b.locator('#conversation').innerText();
  assert.equal(conversation.match(/Mark this item done/g)?.length,1,conversation);
  assert.doesNotMatch(conversation,/Failed/);
  assert.match(await b.locator('#room-status').innerText(),/card changed|not applied|current list/i);
  assert.deepEqual(f.app.database.connection.prepare('SELECT revision,done FROM personal_list_items').all().map(r=>[r.revision,r.done]),[[2,1]]);
  assert.deepEqual(f.errors,[]);
});
