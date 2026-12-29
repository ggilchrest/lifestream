import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceBrowser} from '../../daily-web/test/fixtures/workspace-browser.mjs';
import {objectFixture} from '../../../packages/providers-pwce/test/fixtures/objects.ts';
const title='Find or remember an item';

async function launch(t,daily){
 const producer=objectFixture();
 const f=await workspaceBrowser(t,{server:{objectAssistance:producer.options,objectAssistanceSchemaPlan:'object-assistance/1'}});
 const {page}=f;
 await f.enter();
 if(daily){
  await page.setViewportSize({width:390,height:844});
  await page.getByRole('button',{name:'Conversation options',exact:true}).click();
 }else{
  await page.goto(f.origin+'/control/#conversation');
  await page.waitForFunction(()=>document.querySelector('#room-scope')?.textContent.includes('Relationship selected'));
 }
 const start=page.getByRole('button',{name:title,exact:true});
 await start.waitFor({timeout:3500});
 await start.press('Enter');
 const pane=page.locator('[data-object-panel]:visible').first();
 await pane.getByLabel('Item or description').waitFor();
 return {f,page,producer,pane};
}
for(const daily of [true,false])test((daily?'Daily':'Control')+' offers lookup before capture and requires exact review with a visible stop',
 {skip:!process.env.PLAYWRIGHT_MODULE,timeout:65000},async t=>{
  const {f,page,pane,producer}=await launch(t,daily);
  const button=name=>pane.getByRole('button',{name,exact:true});
  assert.equal(producer.state.contact,0);
  await pane.getByLabel('Item or description').fill('Where is my tool?');
  await button('Look up').press('Enter');
  await pane.getByText('No authorized sighting is available.',{exact:true}).waitFor();
  assert.equal(producer.state.contact,0);
  await button('Remember an item').click();
  await pane.getByLabel('Item name',{exact:true}).fill('Tool');
  await button('Review one frame').press('Enter');
  await button('Approve one frame').waitFor();
  const contrast=await button('Approve one frame').evaluate(element=>{
    const style=getComputedStyle(element);
    const luminance=rgb=>rgb.match(/\d+/g).slice(0,3).map(n=>Number(n)/255)
     .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
     .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
    const foreground=luminance(style.color),background=luminance(style.backgroundColor);
    return (Math.max(foreground,background)+.05)/(Math.min(foreground,background)+.05);
  });
  assert.ok(contrast>=4.5,'Approval text contrast '+contrast);
  const notice=pane.locator('[data-object-review]');
  assert.match(await notice.innerText(),/fixture-owner/);
  assert.match(await notice.innerText(),/shop/);
  assert.match(await notice.innerText(),/source.one/);
  assert.match(await notice.innerText(),/local.fixture/);
  assert.match(await notice.innerText(),/temporary/i);
  const box=await notice.boundingBox();assert.ok(box.x+box.width<=page.viewportSize().width+1);
  assert.equal(producer.state.contact,0);
  await button('Decline').press('Enter');
  await pane.getByText(/Declined/).waitFor();
  assert.equal(producer.state.contact,0);
  await pane.getByLabel('Item name',{exact:true}).fill('Tool');
  await button('Review one frame').click();
  await button('Approve one frame').press('Enter');
  await button('Discard frame').waitFor();
  assert.equal(producer.state.contact,1);
  assert.doesNotMatch(await pane.innerText(),/pwce:frame|trusted\.fixture|workload/);
  await page.evaluate(()=>dispatchEvent(new Event('blur')));
  await page.waitForFunction(()=>!document.querySelector('[data-object-panel] input'));
  await page.waitForFunction(()=>!document.querySelector('[data-object-review]'));
  assert.doesNotMatch(await pane.innerText(),/source\.one|Tool|private\.one/);
  assert.deepEqual(f.errors,[]);
});
