// One opt-in consumer of disposable Lifestream and composition test ports.
// No credentials, file contents, selectors or desktop control leave the
// qualification process. The ordinary recovery CLI never imports this.
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';
import {createRecoveryOwner} from './recovery-qualification.mjs';
import {message,mount,connected,status,task,stateIs,owned,displayedDesktop} from '../apps/daily-web/test/fixtures/private-viewer.mjs';

async function waitUntil(check){
 const end=performance.now()+2500;
 while(!await check()){
  if(performance.now()>=end)assert.fail('Desktop controller did not reach the expected state.');
  await wait(20);
 }
}

export function createWorkspaceRecovery(t,{edge,desktop,provision,document}){
 assert.ok(process.env.PLAYWRIGHT_MODULE&&typeof provision==='function');
 return createRecoveryOwner({
  desktop,
  async open({base,assistantId,owner,password}){
   assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
   const origin=await edge.start(base);
   assert.match(origin,/^https:\/\/127\.0\.0\.1:\d+$/);
   const {chromium}=await import(process.env.PLAYWRIGHT_MODULE);
   const browser=await chromium.launch({headless:true,channel:'chrome'});
   let closed=false;
   const close=async()=>{if(!closed){closed=true;await browser.close();}};
   try{
    const context=await browser.newContext({viewport:{width:1440,height:900},permissions:[],
     serviceWorkers:'block',ignoreHTTPSErrors:true});
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',()=>errors.push('clientError'));
    page.setDefaultTimeout(15000);
    await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort());
    await page.goto(origin+'/daily/');
    await page.locator('#auth-username').fill('owner');
    await page.locator('#auth-password').fill(password);
    await page.locator('#auth-sign-in').click();
    await page.waitForFunction(()=>window.lifestreamUserContext?.readScopeState()?.phase==='ready'
       &&document.documentElement.dataset.audienceProtected==='false');
    await message(page,'Before isolated recovery');
    const identity=await page.evaluate(()=>window.lifestreamUserContext.read().context);
    assert.equal(identity.effectiveUserId,owner);
    const {host,observed}=await provision({installationId:identity.installationId,effectiveUserId:owner,assistantId});
    const ready=await mount(page,assistantId,'desktop');
    assert.ok(ready.attached,ready.reason);await connected(page);await displayedDesktop(page,t);
    assert.equal((await status(page)).input,false);
    const observing=await host.status();
    assert.equal(observing.leaseId,null);assert.equal(observing.neutral,true);
    assert.equal(observing.runId,observed.runId);
    const commands=page.locator('.desktop-task');
    await commands.locator('summary').click();
    await commands.getByRole('button',{name:'Allow task'}).click();
    await stateIs(page,'assistantControlled');
    const inspect=async()=>{
     const view=await task(page,'inspect');
     assert.equal(view.status,'completed',view.reason);
     assert.equal(view.activity.state,'active');
     assert.equal(view.activity.observation.application,'editor');
     return view.activity;
    };
    const initial=await inspect();
    const id=initial.taskId;
    const step=async action=>{
     const view=await inspect();
     assert.equal(view.taskId,id);
     const result=await task(page,'step',{taskId:id,expectedRevision:view.observation.revision,action});
     assert.equal(result.status,'completed',result.reason);
     return result.activity.observation.window;
    };
    const save=async(text,expected)=>{
     const typed=await step({operation:'type',text});
     assert.equal(typed.text,expected);assert.equal(typed.dirty,true);
     const saved=await step({operation:'save',file:document.file});
     assert.equal(saved.dirty,false);assert.equal(saved.text,expected);
    };
    assert.equal(initial.observation.window.text,'');
    await save(document.before,document.before);
    const live=await host.status();assert.ok(live.leaseId);
    const current=async()=>{
     const now=await host.status();
     assert.equal(now.leaseId,live.leaseId);assert.equal(now.controlEpoch,live.controlEpoch);
     assert.equal(now.runId,live.runId);assert.equal(now.recoveryRequired,false);
    };
    const version=browser.version();
    return {close,version,controlEpoch:live.controlEpoch,
     async finish(){
      await current();
      await save(document.append,document.before+document.append);
      await current();
      await page.locator('[data-desktop-action=takeOver]:visible:enabled').click();await owned(page);
      const human=await host.status();
      assert.ok(human.leaseId&&human.leaseId!==live.leaseId);assert.ok(human.controlEpoch>live.controlEpoch);
      const input=page.frameLocator('iframe[data-desktop-viewer]').locator('#viewer-input');
      await input.focus();
      await page.keyboard.down('Shift');
      await waitUntil(async()=>!(await host.status()).neutral);
      // Deliberately end the transport while a key is held. No key-up packet
      // can arrive from this viewer after the process exits.
      assert.deepEqual(errors,[]);
      await close();
      await waitUntil(async()=>{
       const state=await host.status();
       return state.leaseId===null&&state.neutral&&!state.recoveryRequired;
      });
     }};
   }catch(error){await close();throw error;}
  }
 });
}
