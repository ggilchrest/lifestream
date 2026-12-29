import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { renderChatSurface, cardPrompt } from '../chat-surface.js';
import { listSurface, reminderForm } from '../../server/src/runtime/list-surface.ts';

test('item buttons use plain language without changing a typed command or the retry payload',()=>{
  for(const [text,expected] of [
    ['done target','Mark this item done'],['reopen target','Reopen this item'],
    ['snooze target for 10 minutes','Snooze this reminder for 10 minutes'],
  ]){
    const command=Object.freeze({userInput:text,listSurfaceId:'issued',itemRevision:1});
    assert.equal(cardPrompt(command,text),expected);
    assert.equal(cardPrompt(undefined,text),text);
    assert.equal(cardPrompt({listSurfaceId:'issued'},text),text);
    assert.equal(command.userInput,text);
  }
});

test('newer list revisions retire every older control for that item in this chat only',
 {skip:!process.env.PLAYWRIGHT_MODULE,timeout:60000},async t=>{
 const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
 const browser=await chromium.launch({channel:'chrome',headless:true});
 t.after(()=>browser.close());
 const page=await browser.newPage({viewport:{width:320,height:600}});
 await page.route('http://fixture.test/**',route=>{
  const url=route.request().url();
  if(url.endsWith('.js'))return route.fulfill({path:fileURLToPath(new URL(
   url.endsWith('daily.js')?'../../daily-web/owners/chat-surface.js':'../chat-surface.js',import.meta.url)),contentType:'text/javascript'});
  return route.fulfill({contentType:'text/html',body:'<main></main><aside></aside>'});
 });
 const part={id:randomUUID(),title:'Hinges',done:0,delivery:'delivered',revision:1,due_at:null};
 const other={...part,id:randomUUID(),title:'Screws',delivery:null};
 const initial=listSurface('Parts',[part,other]);
 const changed=listSurface('Parts',[{...part,done:1,revision:2}]);
 for(const client of ['control','daily']){
  await page.goto('http://fixture.test/');
  const result=await page.evaluate(async({client,initial,changed})=>{
   const {renderChatSurface}=await import('/'+client+'.js');
   const mount=root=>root.appendChild(document.createElement('section'));
   const feed=document.querySelector('main'),separate=document.querySelector('aside');
   const left=mount(feed),right=mount(feed),other=mount(separate);
   const calls=[];
   const hold=Promise.withResolvers();
   const draw=(node,messages,root=feed)=>renderChatSurface(node,messages,(name,item)=>{
    calls.push([name,item]);return hold.promise;
   },root);
   const actions=node=>[...node.querySelectorAll('button')].map(b=>b.textContent);
   draw(left,initial);draw(right,initial);draw(other,initial,separate);
   const invalid=structuredClone(changed);invalid[1].beginRendering.root='missing';
   if(draw(mount(feed),invalid))throw Error('Accepted malformed update');
   const before=actions(left),old=left.querySelector('button');
   old.focus();old.click();
   draw(right,changed);hold.resolve();await Promise.resolve();await Promise.resolve();
   const focus=document.activeElement?.textContent;
   const late=mount(feed);draw(late,initial);
   old.click();
   return {before,focus,calls,oldEnabled:old.isConnected&&!old.disabled,left:actions(left),after:actions(right),other:actions(other),late:actions(late),busy:left.getAttribute('aria-busy')};
  },{client,initial,changed});
  assert.deepEqual(result.before,['Done','Snooze 10 minutes','Done']);
  assert.deepEqual(result.left,['Done'],client+' retains only the unrelated item');
  assert.deepEqual(result.other,result.before);
  assert.deepEqual(result.after,['Reopen']);
  assert.deepEqual(result.late,['Done']);
  assert.deepEqual(result.calls,[['done',part.id]]);
  assert.equal(result.oldEnabled,false);
  assert.equal(result.focus,'Reopen');
  assert.equal(result.busy,'false');
 }
});

test('trusted A2UI renderer refuses a foreign component catalog', () => {
  const target = {
    replaceChildren() {
      throw Error('unexpected render');
    },
  };
  const foreign = [
    { surfaceUpdate: { surfaceId: 's', components: [] } },
    { beginRendering: { surfaceId: 's', root: 'root', catalogId: 'https://invalid.test/catalog' } },
  ];
  assert.equal(
    renderChatSurface(target, foreign, () => {}),
    false,
  );
});
test(
  'Chrome renders text as text, dispatches revision-bound Done and submits a chosen reminder time',
  { skip: !process.env.PLAYWRIGHT_MODULE },
  async (t) => {
    const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
    const browser = await chromium.launch({ channel: 'chrome', headless: true });
    t.after(() => browser.close());
    const page = await browser.newPage();
    const id = randomUUID(),
      title = '<img src=x onerror=alert(1)>';
    const messages = listSurface('Shopping', [
      {
        id,
        title,
        done: 0,
        revision: 1,
        list: 'Shopping',
        delivery: null,
        cue: null,
        due_at: null,
        trigger_kind: null,
      },
    ]);
    await page.route('http://fixture.test/**', (route) =>
      route.request().url().endsWith('/catalog.js')
        ? route.fulfill({
            path: fileURLToPath(new URL('../chat-surface.js', import.meta.url)),
            contentType: 'text/javascript',
          })
        : route.fulfill({ contentType: 'text/html', body: '<main></main>' }),
    );
    await page.goto('http://fixture.test/');
    await page.evaluate(async (messages) => {
      const { renderChatSurface } = await import('/catalog.js');
      window.show = (surface) =>
        renderChatSurface(document.querySelector('main'), surface, (...args) => {
          window.action = args;
        });
      window.show(messages);
    }, messages);
    assert.equal(await page.locator('img').count(), 0);
    await page.getByRole('button', { name: 'Done' }).click();
    assert.deepEqual(await page.evaluate(() => window.action), ['done', id, 1]);
    await page.evaluate((form) => window.show(form), reminderForm('read a book'));
    await page.getByLabel('Reminder date and time').fill('2027-04-01T16:00');
    await page.getByRole('button', { name: 'Set reminder' }).click();
    assert.match((await page.evaluate(() => window.action))[1], /^Remind me at .*Z to read a book$/);
    await page.getByRole('button', { name: 'Next departure from home' }).click();
    assert.deepEqual(await page.evaluate(() => window.action), [
      'chat',
      'Remind me to read a book next time I leave home',
    ]);
  },
);

test('the renderer rejects the entire disconnected, malformed or over-budget surface and retires old buttons', {
  skip:!process.env.PLAYWRIGHT_MODULE,
},async t=>{
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
  const browser=await chromium.launch({channel:'chrome',headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:320,height:568},timezoneId:'America/Chicago'});
  await page.route('http://fixture.test/**',route=>{
    const url=route.request().url();
    if(url.endsWith('.js')) return route.fulfill({path:fileURLToPath(new URL(
      url.endsWith('daily.js')?'../../daily-web/owners/chat-surface.js':'../chat-surface.js',import.meta.url)),contentType:'text/javascript'});
    return route.fulfill({contentType:'text/html',body:'<main></main><p>Equivalent reading in plain text.</p>'});
  });
  await page.goto('http://fixture.test/');
  for(const renderer of ['control','daily']){
    const result=await page.evaluate(async ({renderer,card,form})=>{
      const {renderChatSurface}=await import('/'+renderer+'.js');
      const target=document.querySelector('main');
      let applications=0;
      const show=(msg,handle=()=>{applications++;})=>renderChatSurface(target,msg,handle);
      const cases=[];
      for(const mutate of [
        (u,b)=>{b.catalogId='';},(u,b)=>{b.root='missing';}, (u,b)=>{b.surfaceId='other';},
        u=>u.components.push({...u.components[0],id:'unreachable'}),
        u=>u.components.push(u.components[0]),
        u=>u.components.at(-1).component.Column.children.explicitList.push('root'),
        u=>{u.components[0].component.Text.html='<button>Untrusted</button>';},
        (u,b,a)=>{a.name='purchase';}, (u,b,a)=>{a.context[0].value.literalString='-'.repeat(36);},
        (u,b,a)=>{a.context.push(a.context[0]);}, (u,b,a)=>{a.context[1].value.literalNumber=0;},
        (u,b)=>{for(let i=0;i<18;i++){const id='nest'+i;u.components.push({id,component:{Column:{children:{explicitList:[b.root]}}}});b.root=id;}},
        (u,b)=>{const ids=[];for(let i=0;i<4096;i++){ids.push('txt'+i);u.components.push({...u.components[0],id:'txt'+i});}
          u.components.find(n=>n.id===b.root).component.Column.children.explicitList.push(...ids);},
      ]){
        show(card);const old=target.querySelector('button');
        const copy=structuredClone(card),u=copy[0].surfaceUpdate;
        mutate(u,copy[1].beginRendering,u.components.find(c=>c.component.Button).component.Button.action);
        const ok=show(copy);
        old.click();
        cases.push(!ok&&!target.querySelector('button')&&applications===0);
      }
      const dangling=structuredClone(form);
      dangling[0].surfaceUpdate.components.find(n=>n.id==='save').component.Button.action.context.pop();
      cases.push(!show(dangling));
      const orphan=structuredClone(form);
      orphan[0].surfaceUpdate.components.find(n=>n.id==='root').component.Column.children.explicitList=
        orphan[0].surfaceUpdate.components.find(n=>n.id==='root').component.Column.children.explicitList.filter(id=>id!=='time');
      orphan[0].surfaceUpdate.components=orphan[0].surfaceUpdate.components.filter(n=>n.id!=='time');
      cases.push(!show(orphan));
      const gate=Promise.withResolvers();
      show(card,()=>{applications++;return gate.promise;});
      const old=target.querySelector('button');
      old.focus();old.click();old.click();
      const pending=old.disabled&&target.getAttribute('aria-busy')==='true';
      show(card);
      const focus=target.contains(document.activeElement);
      old.click();
      gate.reject(Error('untrusted failure text'));
      await new Promise(resolve=>setTimeout(resolve,0));
      const replaced=!target.querySelector('button').disabled&&!target.innerText.includes('untrusted failure');
      const dates=[];
      show(form);
      const input=target.querySelector('input');
      for(const when of ['2027-03-14T02:30','2027-11-07T01:30','2001-01-01T01:00']){
        input.value=when;
        input.dispatchEvent(new Event('input'));
        target.querySelector('button').click();
        dates.push(!input.validity.valid&&input===document.activeElement&&!!target.querySelector('[role="alert"]')?.textContent);
      }
      return {cases,applications,pending,focus,replaced,dates};
    },{renderer,card:listSurface('Supplies',[{title:'Hinges',id:randomUUID(),revision:1,done:0,due_at:null}]),form:reminderForm('check a book')});
    assert.ok(result.cases.every(Boolean),JSON.stringify(result));
    assert.deepEqual(result,{cases:Array(15).fill(true),applications:1,pending:true,focus:true,replaced:true,dates:[true,true,true]});
  }
});
