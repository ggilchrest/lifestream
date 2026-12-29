import test from 'node:test';
import assert from 'node:assert/strict';
import {workspaceBrowser} from './fixtures/workspace-browser.mjs';

const opt={skip:!process.env.PLAYWRIGHT_MODULE,timeout:90000};
const frame=page=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
test('Daily layout, keyboard controls, reflow, theme and composing text stay usable across views',opt,async t=>{
  const f=await workspaceBrowser(t),{page}=f;
  await f.enter();
  const wanted=page.locator('#room-message'),nav=page.locator('#navigation-resize');
  const inspect=async name=>{
    await frame(page);
    const metrics=await page.evaluate(()=>{
      const el=id=>document.getElementById(id);
      const rect=id=>el(id).getBoundingClientRect();
      const style=getComputedStyle(document.documentElement);
      return {viewport:innerWidth,width:document.documentElement.scrollWidth,
        mode:document.querySelector('.daily-shell').dataset.paneMode,
        navigation:rect('navigation').width,chat:rect('conversation').width,activity:rect('activity').width,
        tokens:['--text','--muted','--canvas','--navigation','--surface','--focus','--primary','--on-primary'].map(k=>style.getPropertyValue(k).trim())};
    });
    await f.capture(name);
    assert.equal(metrics.width,metrics.viewport,name+' overflow');
    return metrics;
  };
  const initial=await inspect('desktop');
  assert.equal(initial.navigation,256);
  assert.ok(initial.chat>=360 && initial.activity>=420);
  assert.deepEqual(await page.locator('.activity-tabs [role=tab]').allTextContents(),['Assistant','Browser','Desktop']);
  assert.deepEqual(await page.locator('a.skip').allTextContents(),['Skip to navigation','Skip to conversation','Skip to activity']);
  for(const [name,next] of [['navigation','new-chat'],['conversation','room-message'],['activity','tab-assistant']]){
    const link=page.getByRole('link',{name:'Skip to '+name});
    await link.focus();await link.press('Enter');
    assert.equal(await page.evaluate(()=>document.activeElement.id),next);
  }
  await nav.focus();
  for(const [key,expected] of [['ArrowRight','272'],['End','320'],['Home','220']]){
    await page.keyboard.press(key);
    assert.equal(await nav.getAttribute('aria-valuenow'),expected);
  }
  const grip=await nav.boundingBox();
  await page.mouse.move(grip.x+3,grip.y+30);await page.mouse.down();
  await page.mouse.move(grip.x+35,grip.y+30);await page.mouse.up();
  assert.equal(await nav.getAttribute('aria-valuenow'),'252');
  await page.reload();await f.ready(page);
  assert.equal(await nav.getAttribute('aria-valuenow'),'252');
  await wanted.fill('Unsaved draft');
  let sent=0;
  page.on('request',r=>{if(r.url().endsWith('/api/runtime/v1/messages')&&r.method()==='POST')sent++;});
  await wanted.dispatchEvent('compositionstart');
  await wanted.press('Enter');
  await wanted.dispatchEvent('compositionend');
  assert.equal(sent,0);
  await wanted.fill('Unsaved draft');
  for(const [id,panel] of [['nav-assistants','settings-assistants'],['nav-library','settings-library']]){
    await page.locator('#'+id).click();
    await page.locator('#'+panel).waitFor();
    await page.locator('#'+panel+' #workspace-dialog[open]').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('#native-settings-dialog').waitFor({state:'hidden',timeout:2000}).catch(async error=>{
      await f.capture('dismissal');
      t.diagnostic(await page.evaluate(()=>[document.activeElement.id,...[...document.querySelectorAll('dialog[open]')].map(d=>d.id)]));
      throw error;
    });
    assert.equal(await wanted.inputValue(),'Unsaved draft');
  }
  await page.locator('#open-settings').click();
  await page.locator('#reset-layout').click();
  await page.locator('[data-close-settings]').click();
  assert.equal(await nav.getAttribute('aria-valuenow'),'256');
  await page.emulateMedia({colorScheme:'dark',reducedMotion:'reduce'});
  const dark=await inspect('dark');
  assert.notEqual(dark.tokens[2],initial.tokens[2]);
  function lightness(hex){
    const channels=hex.replace('#','').match(hex.length===4?/./g:/../g).map(x=>parseInt(x.length===1?x+x:x,16)/255)
      .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
    return .2126*channels[0]+.7152*channels[1]+.0722*channels[2];
  }
  for(const theme of [initial,dark]){
    const light=theme.tokens.map(lightness);
    const ratio=(a,b)=>(Math.max(light[a],light[b])+.05)/(Math.min(light[a],light[b])+.05);
    const scores=[[0,2],[1,2],[1,3],[1,4],[6,7],[5,2],[5,3]].map(([a,b])=>ratio(a,b));
    t.diagnostic('minimum text and focus contrast '+Math.min(...scores.slice(0,5)).toFixed(2)+' / '+Math.min(...scores.slice(5)).toFixed(2));
    assert.ok(scores.every((score,i)=>score>=(i<5?4.5:3)));
  }
  for(const [width,height,mode] of [[1280,800,'split'],[1024,768,'compact'],[768,1024,'single'],[390,844,'single'],[320,640,'single']]){
    await page.setViewportSize({width,height});
    const geometry=await inspect('width-'+width);
    assert.equal(geometry.mode,mode);
    if(mode==='single'){
      await page.locator('#skip-activity').focus();
      await page.keyboard.press('Enter');
      await page.locator('#tab-assistant').waitFor();
      await page.keyboard.press('End');
      assert.equal(await page.locator('#tab-desktop').getAttribute('aria-selected'),'true');
      await page.locator('#tab-assistant').click();
      await page.locator('#back-conversation').click();
      assert.equal(await page.evaluate(()=>document.activeElement.id),'room-message');
    }
  }
  await page.emulateMedia({forcedColors:'active'});
  await page.evaluate(()=>document.documentElement.style.fontSize='200%');
  await inspect('forced-and-enlarged');
  assert.equal(await wanted.inputValue(),'Unsaved draft');
  assert.equal(sent,0);
  assert.deepEqual(f.errors,[]);
});

test('denied or corrupt scoped layout storage keeps chat usable and never stores draft content',opt,async t=>{
  const f=await workspaceBrowser(t),{page}=f;
  await f.enter();
  const separator=page.locator('#navigation-resize');
  await separator.press('End');
  assert.equal(await separator.getAttribute('aria-valuenow'),'320');
  await page.locator('#room-message').fill('Sensitive synthetic draft');
  const before=await page.evaluate(()=>{
    const keys=Object.keys(localStorage).filter(key=>key.startsWith('lifestream.shell-preferences.v1/'));
    const values=keys.map(key=>localStorage.getItem(key));
    for(const key of keys)localStorage.setItem(key,'{broken');
    return values;
  });
  assert.ok(before.length>0);
  assert.doesNotMatch(before.join(''),/Sensitive synthetic draft/);
  await page.reload();await f.ready(page);
  assert.equal(await separator.getAttribute('aria-valuenow'),'256');
  await page.evaluate(()=>{
    const write=Storage.prototype.setItem;
    Storage.prototype.setItem=function(key,value){
      if(key.startsWith('lifestream.shell-preferences.v1/'))throw new DOMException('Storage disabled','QuotaExceededError');
      return write.call(this,key,value);
    };
  });
  await separator.press('ArrowRight');
  assert.equal(await separator.getAttribute('aria-valuenow'),'272');
  await page.locator('#room-message').fill('Ready to continue');
  await page.locator('#room-send:enabled').click();
  await page.getByText('Fixture response: Ready to continue',{exact:true}).filter({visible:true}).first().waitFor();
  assert.deepEqual(f.errors,[]);
});

test('Daily and Settings meet automated WCAG A and AA checks in both themes',{
  ...opt,skip:!process.env.PLAYWRIGHT_MODULE||!process.env.DAILY_AXE_SOURCE
},async t=>{
  const {readFile}=await import('node:fs/promises');
  const f=await workspaceBrowser(t),{page}=f;
  await f.enter();
  await page.evaluate(await readFile(process.env.DAILY_AXE_SOURCE,'utf8'));
  const errors=[];
  for(const colorScheme of ['light','dark']){
    await page.emulateMedia({colorScheme});
    for(const dialog of [false,true]){
      if(dialog)await page.locator('#open-settings').click();
      await frame(page);
      const report=await page.evaluate(async()=>{
        const out=await window.axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','wcag22aa']}});
        return {version:window.axe.version,passes:out.passes.length,incomplete:out.incomplete.map(x=>x.id),
          violations:out.violations.map(v=>[v.id,v.nodes.map(n=>n.target.join(' '))])};
      });
      t.diagnostic(JSON.stringify({colorScheme,dialog,...report}));
      errors.push(...report.violations);
      if(dialog)await page.locator('[data-close-settings]').click();
    }
  }
  assert.deepEqual(errors,[]);
});
