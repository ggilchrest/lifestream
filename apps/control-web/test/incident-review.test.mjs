import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {workspaceBrowser} from '../../daily-web/test/fixtures/workspace-browser.mjs';

for(const surface of ['Daily','Control'])test(surface+' prevents stale incident media after blur, revocation or navigation',
 {skip:!process.env.PLAYWRIGHT_MODULE,timeout:65000},async t=>{
  const f=await workspaceBrowser(t),{page}=f;
  const image=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAJklEQVR4nO3NsQkAAAjAsP7/tF7hIASyp5pjAoFAIBAIBAKB4EmwOkv8Lm7+zY4AAAAASUVORK5CYII=','base64');
  const now=new Date().toISOString(),revision=randomUUID(),ref='pwce:incident:'+randomUUID();
  const item={evidenceRef:ref,siteRef:'site',zoneRef:'room',eventClass:'door',state:'ready',
    summary:'Only the private viewer may see this test.',occurredAt:now,lastTriggerAt:now,windowStart:now,windowEnd:now,
    expiresAt:new Date(Date.now()+60000).toISOString(),limitations:[],
    media:{sha256:createHash('sha256').update(image).digest('hex'),bytes:image.length,mime:'image/png',actualStart:now,actualEnd:now}};
  const requests=[];
  let revoked=false,mediaAllowed=true;
  await page.route(/\/api\/runtime\/v1\/incidents(?:\/[^?]+)?\?/,async route=>{
    const request=route.request(),url=new URL(request.url());
    requests.push({path:url.pathname,review:url.searchParams.get('review'),assistant:url.searchParams.get('assistantId'),
      ticket:request.headers()['x-lifestream-incident-review'],context:request.headers()['x-lifestream-user-context']});
    if(revoked)return route.fulfill({status:409,json:{code:'incident_review_changed'}});
    if(url.pathname.endsWith('/media'))return route.fulfill({status:200,contentType:'image/png',body:image});
    if(url.pathname.endsWith('/current'))return route.fulfill({status:200,json:{current:true,validForMs:2100}});
    return route.fulfill({status:200,json:{replay:true,incidents:[item],review:{revision,mediaAllowed,validForMs:2100}}});
  });
  await f.enter();
  if(surface==='Daily'){
    await page.setViewportSize({width:390,height:844});
    await page.goto(f.origin+'/daily/?settings=discovery&family=family-31');
    await page.locator('summary').filter({hasText:'Incident evidence'}).first().click();
  }else{
    await page.goto(f.origin+'/control/#conversation');
    await page.waitForFunction(()=>window.lifestreamAuth?.session&&document.querySelector('#editor-title')?.textContent.includes('Sample Assistant'));
    await page.locator('#room-message:enabled').waitFor();
    await page.waitForFunction(()=>document.querySelector('#room-scope')?.textContent.includes('Relationship selected'));
  }
  const root=page.locator('.room-incidents:visible').first(),article=root.locator('article');
  const refresh=async()=>{
    await root.getByRole('button',{name:'Refresh incidents'}).press('Enter');
    await article.waitFor({timeout:3300});
    assert.match(await root.innerText(),/SIMULATED/);
  };
  const play=async()=>{
    await root.getByRole('button',{name:'Review retained media'}).press('Enter',{timeout:3200});
    await page.waitForFunction(()=>document.querySelector('.room-incidents article img')?.naturalWidth===32);
    await page.evaluate(()=>{window.detached=document.querySelector('.room-incidents article img');});
  };
  const clear=async()=>{
    await page.locator('.room-incidents article').first().waitFor({state:'detached',timeout:3500});
    assert.equal(await page.evaluate(()=>window.detached?.hasAttribute('src')),false);
    assert.doesNotMatch(await page.locator('body').innerText(),/Only the private viewer/);
  };
  await refresh();await play();
  assert.equal(await article.count(),1);
  const box=await article.boundingBox({timeout:1500});assert.ok(box.x+box.width<=page.viewportSize().width+1);
  await page.evaluate(()=>dispatchEvent(new Event('blur')));await clear();
  await refresh();await play();revoked=true;await clear();
  revoked=false;mediaAllowed=false;await refresh();
  assert.equal(await root.getByRole('button',{name:'Review retained media'}).count(),0);
  mediaAllowed=true;await refresh();await play();
  if(surface==='Daily')await page.locator('summary').filter({hasText:'Incident evidence'}).first().click();
  else await page.evaluate(()=>{location.hash='#account';});
  await clear();
  assert.ok(requests.some(r=>r.path.endsWith('/current')));
  for(const r of requests){
    assert.equal(r.assistant,f.assistantId);
    if(r.path.endsWith('/incidents'))assert.equal(r.review,'current');else assert.equal(r.ticket,revision);
    if(surface==='Daily')assert.ok(r.context);
  }
  assert.deepEqual(f.errors,[]);
});
