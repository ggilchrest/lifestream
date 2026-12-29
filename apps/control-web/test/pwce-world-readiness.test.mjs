import {test} from 'node:test';
import assert from 'node:assert/strict';
import {workspaceBrowser} from '../../daily-web/test/fixtures/workspace-browser.mjs';

test('the same signed-in world check works in Control and narrow Daily with no private output after blur',
  {skip:!process.env.PLAYWRIGHT_MODULE,timeout:60000},async t=>{
    const f=await workspaceBrowser(t),{page}=f;
    let calls=0;
    await page.route('**/api/authority/v1/assistants/*/tools/world-readiness',async route=>{
      calls++;
      assert.equal(route.request().url(),f.origin+'/api/authority/v1/assistants/'+f.assistantId+'/tools/world-readiness');
      assert.equal(route.request().method(),'GET');
      await route.fulfill({status:200,json:{status:'degraded',sources:[
        {siteRef:'home.one',sourceRef:'sensor.primary',transport:'subscribed',lastObservationAt:'2027-01-07T21:55:00Z',observation:'current'},
        {siteRef:'home.two',sourceRef:'sensor.other',transport:'offline',lastObservationAt:null,observation:'unavailable'}
      ]}});
    });
    const check=async()=>{
      const read=page.getByRole('button',{name:'Check world readings',exact:true});
      await read.click();
      const panel=page.locator('#cap-world-state');
      await panel.getByText(/sensor.primary/).waitFor();
      const text=await panel.innerText();
      assert.match(text,/live updates/);assert.match(text,/2027-01-07/);
      assert.match(text,/offline/);assert.match(text,/own permission/);
      assert.ok(await read.isEnabled());
      const bounds=await panel.boundingBox();
      assert.ok(bounds&&bounds.x+bounds.width<=page.viewportSize().width+1);
      await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
      assert.equal(await panel.textContent(),'');
    };
    await page.locator('#security-reload-assistants').click();
    await page.locator('#security-assistant').selectOption(f.assistantId);
    await page.getByRole('link',{name:'Capabilities & actions',exact:true}).click();
    await check();
    await f.enter();
    await page.setViewportSize({width:390,height:844});
    await page.goto(f.origin+'/daily/?settings=capabilities');
    await check();
    assert.equal(calls,2);
    assert.deepEqual(f.errors,[]);
  });
