import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {realpath} from 'node:fs/promises';
import {join} from 'node:path';
import {test} from 'node:test';
import {createLifestreamServer} from '../../server/src/index.ts';
import {isolatedLocalAuthProfile} from '../../server/test/fixtures/local-auth-profile.ts';

test('rendered Daily protects a paused stream and fences the old reply across Stop', {
  skip:!process.env.PLAYWRIGHT_MODULE, timeout:45000
},async t=>{
  const old=process.umask(0o077);
  t.after(()=>process.umask(old));
  const {root:directory,config}=await isolatedLocalAuthProfile(t,'daily-stop-');
  const root=await realpath(directory);
  config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'artifacts')};
  const installerToken=randomUUID();
  const app=createLifestreamServer({
    config,localAuth:{stateDirectory:join(root,'auth'),installerToken},
    historyRetention:{mode:'localUserConsent',retention:'untilDeletion',journalInitialization:'initializeEmpty'},
    historyStateRoot:root,audiencePrivacy:{sourceIds:[]},sessionEnvironmentId:randomUUID()
  });
  await app.start();
  let browser;
  t.after(async()=>{await browser?.close();await app.shutdown();});
  const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
  browser=await chromium.launch({channel:'chrome',headless:true});
  const base='http://127.0.0.1:'+app.address().port;
  const page=await browser.newPage({viewport:{width:1388,height:880}});
  page.setDefaultTimeout(7500);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(base+'/control/security.html');
  await page.waitForFunction(()=>window.lifestreamAuth.mode==='local-password');
  const post=(path,body)=>page.evaluate(({path,body})=>window.lifestreamAuth.request(path,body,true),{path,body});
  await post('/api/auth/v1/setup',{username:'test-owner',password:randomUUID(),installerToken});
  await page.reload();
  await page.waitForFunction(()=>!!window.lifestreamAuth.session);
  const {assistantId,profile}=await post('/api/admin/v1/assistants',{displayName:'Aspen'});
  await post('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:profile.profileId,expectedActiveRevision:null});

  await page.goto(base+'/daily/');

  // Only the provider is synthetic. Send via the installed Daily composer and
  // real streaming route, including history reconciliation after the reply.
  const gates = [Promise.withResolvers(), Promise.withResolvers()];
  let posts = 0;
  const generate=app.providers.inference.generate.bind(app.providers.inference);

  t.mock.method(app.providers.inference, 'generate', async function* (request,context) {
    const input=request.sections.at(-1)?.content;
    const index=['First turn','Second turn','Last turn'].indexOf(input);
    if(index<0) return yield* generate(request,context);
    if (index < 2) {
      yield {kind:'text', text:index === 0 ? 'Started' : 'Stoppable'};
      await gates[index].promise;
      yield {kind:'text', text:index === 0 ? ' resumed' : ' RETIRED_BYTES'};
    } else yield {kind:'text', text:'C NEW_TURN_TEXT'};
    yield {kind:'done'};
  });
  page.on('request', request => {
    if (request.method() === 'POST' && request.url() === base + '/api/runtime/v1/messages') posts++;
  });
  const send = async value => {
    await page.locator('#room-message:enabled').fill(value);
    await page.locator('#room-send:enabled').click();
  };
  const chat = page.locator('.daily-dialogue');
  const visible = text=>chat.getByText(text,{exact:true}).filter({visible:true}).first().waitFor().catch(async err=>{
    t.diagnostic(JSON.stringify({posts,turns:await chat.innerText(), errors}));
    throw err;
  });
  t.after(()=>{for (const gate of gates) gate.resolve();});
  await send('First turn');
  await visible('Started');
  // Move the monotonic clock beyond the former heartbeat interval. The
  // authenticated session has no user-selected expiry and is still current.
  const during = await page.evaluate(async () => {
    const original = performance.now.bind(performance);
    Object.defineProperty(performance, 'now', {configurable:true,value:()=>original()+3000});
    try {
      await new Promise(resolve=>setTimeout(resolve,220));
      const cadence = document.documentElement.dataset.audienceProtected;
      document.querySelector('[data-audience-refresh]').click();
      return [cadence,document.documentElement.dataset.audienceProtected,
        getComputedStyle(document.querySelector('.room-scroll-body')).visibility];
    } finally { delete performance.now; }
  });
  assert.deepEqual(during,['false','true','hidden']);
  gates[0].resolve();
  await visible('Started resumed');
  assert.equal(posts,1);
  await send('Second turn');
  await visible('Stoppable');
  const stopped = await page.evaluate(()=>{
    document.querySelector('[data-audience-refresh]').click();
    const protectedNow=document.documentElement.dataset.audienceProtected;
    document.getElementById('room-stop').click();
    return protectedNow;
  });
  assert.equal(stopped,'true');
  gates[1].resolve();
  await send('Last turn');
  await visible('C NEW_TURN_TEXT');
  assert.equal(posts,3);
  assert.doesNotMatch(await chat.innerText(),/RETIRED|BYTES/);
  await page.reload();
  await visible('C NEW_TURN_TEXT');
  assert.equal(posts,3);
  assert.doesNotMatch(await chat.innerText(),/RETIRED|BYTES/);
  assert.deepEqual(errors,[]);
});
