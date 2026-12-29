import test from 'node:test';
import assert from 'node:assert/strict';
import {join} from 'node:path';
import {createAssistant} from './create-assistant.mjs';
import {assistantIntegration} from '../../server/test/fixtures/assistant-integration.mjs';

test('a scoped file is reviewable in Control, stays a draft until applied and cannot cross profiles',
  {timeout:80000,skip:!process.env.PLAYWRIGHT_MODULE},async t=>{
  const f=await assistantIntegration(t);
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
  const browser=await chromium.launch({channel:'chrome',headless:true});t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:1280,height:850}});
  const errors=[];page.on('pageerror',err=>errors.push(err.message));page.setDefaultTimeout(8000);
  await page.goto(f.origin+'/control/#account');
  await page.locator('#auth-username').fill('owner');
  await page.locator('#auth-password').fill(f.ownerPassword);await page.locator('#auth-password').press('Enter');
  await page.waitForFunction(()=>window.lifestreamAuth.session);
  await createAssistant(page,'Neutral example');
  const owner=f.primary,base='/api/admin/v1/assistants';
  const a=(await owner.api(base)).assistants[0],path=base+'/'+a.assistantId;
  const other=await owner.api(base,{displayName:'Second example'});
  await owner.api(base+'/'+other.assistantId+'/activate',{profileId:other.profile.profileId,expectedActiveRevision:null});
  // A returning session can be ready before the profile bundle loads.
  // Reproduce that ordering without depending on machine speed.
  const releaseApp=Promise.withResolvers();
  await page.route('**/control/app.js',async route=>{await releaseApp.promise;await route.continue();},{times:1});
  const returning=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/auth/v1/session'&&r.status()===200);
  const reload=page.reload();
  try{
    await (await returning).finished();
    await page.waitForFunction(()=>!!window.lifestreamAuth?.session&&
      document.documentElement.dataset.audienceProtected==='false'&&!window.lifestreamUI);
  }finally{releaseApp.resolve();}
  await reload;
  const select=async label=>{
    await page.locator('#assistant-list').getByRole('button',{name:label,exact:true}).click();
    await page.waitForFunction(label=>document.querySelector('#editor-title').textContent===label,label);
    if(await page.locator('[data-destination=profile]').getAttribute('aria-current')!=='page')
      await page.locator('[data-destination=profile]').click();
  };
  await select('Neutral example');
  const choose=async obj=>{
    const dialog=page.waitForEvent('filechooser');
    await page.getByRole('button',{name:'Import definition'}).click();
    await (await dialog).setFiles({name:'definition.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(obj))});
  };
  const review=page.getByRole('dialog',{name:'Review definition'}),save=review.getByRole('button',{name:'Save as draft'});
  const status=text=>page.waitForFunction(text=>document.querySelector('#result').textContent.includes(text),text);
  await choose(await owner.api(base+'/'+other.assistantId+'/export'));
  await status('selected Assistant');
  assert.equal(await review.isVisible(),false);
  const file={displayName:'Reviewed example',corePersona:{identityStatement:'Literal <button> text remains text.'}};
  await choose(file);await review.waitFor();
  assert.match(await review.innerText(),/Neutral example/);
  assert.match(await review.innerText(),/Reviewed example/);
  assert.match(await review.innerText(),/Literal <button>/);
  assert.equal(await review.locator('button').count(),2);
  assert.equal((await owner.api(path)).profiles.length,1);
  if(process.env.PROFILE_REVIEW_DIRECTORY)await review.screenshot({path:join(process.env.PROFILE_REVIEW_DIRECTORY,'definition.png')});
  await page.keyboard.press('Escape');await review.waitFor({state:'hidden'});
  assert.equal(await page.locator('#definition-review').textContent().then(s=>s.includes('Literal')),false);
  assert.equal((await owner.api(path)).profiles.length,1);
  // A response arriving after an Assistant switch cannot populate the new review.
  let release,arrived;
  const held=new Promise(r=>release=r),started=new Promise(r=>arrived=r);
  await page.route('**'+path+'/import',async route=>{
    const response=await route.fetch();arrived();await held;await route.fulfill({response});
  },{times:1});
  const delivered=page.waitForResponse(response=>response.url().endsWith(path+'/import'));
  try{await choose(file);await started;await select('Second example');}
  finally{release();}
  await (await delivered).finished();
  await page.locator('#identity').focus();
  assert.equal(await review.isVisible(),false);
  assert.equal((await owner.api(base+'/'+other.assistantId)).profiles.length,1);
  await select('Neutral example');
  await page.setViewportSize({width:390,height:844});
  await choose(file);await review.waitFor();
  assert.equal(await review.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
  if(process.env.PROFILE_REVIEW_DIRECTORY)await review.screenshot({path:join(process.env.PROFILE_REVIEW_DIRECTORY,'definition-mobile.png')});
  await save.focus();await page.keyboard.press('Enter');
  await status('saved as a draft');
  let stored=await owner.api(path);
  assert.equal(stored.activeProfile.displayName,'Neutral example');
  assert.equal(stored.profiles.at(-1).status,'draft');
  assert.equal(stored.profiles.at(-1).corePersona.identityStatement,file.corePersona.identityStatement);
  await page.locator('#activate').click();
  await status('is now active');
  stored=await owner.api(path);
  assert.equal(stored.activeProfile.displayName,file.displayName);
  await choose(await owner.api(path+'/export'));
  await review.waitFor();assert.equal(await save.isDisabled(),true);
  await review.getByRole('button',{name:'Cancel'}).click();
  assert.equal((await owner.api(path)).profiles.length,2);
  // A separately saved draft supersedes this review before the click.
  await choose({displayName:'Must not win'});await review.waitFor();
  const concurrent=await owner.api(path+'/revisions',{expectedRevision:2,displayName:'Concurrent edit'});
  await save.click();await status('Reopen the profile');
  assert.equal(await review.isVisible(),false);
  const latest=await owner.api(path);
  assert.equal(latest.profiles.length,3);
  assert.equal(latest.profiles.at(-1).profileId,concurrent.profile.profileId);
  assert.equal(latest.activeProfile.displayName,file.displayName);
  assert.deepEqual(errors,[]);
});
