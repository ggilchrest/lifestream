import {randomUUID} from 'node:crypto';
import {realpath,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {createLifestreamServer} from '../../../server/src/index.ts';
import {isolatedLocalAuthProfile} from '../../../server/test/fixtures/local-auth-profile.ts';

// Disposable accounts and a genuine app. Tests can select another installed
// browser engine, but never use a user's real profile, camera or microphone.
export async function workspaceBrowser(t,options={}) {
  const mask=process.umask(0o077);
  t.after(()=>process.umask(mask));
  const {root:dir,config}=await isolatedLocalAuthProfile(t,'desktop-integration-');
  const root=await realpath(dir);
  config.storage={databasePath:join(root,'app.sqlite'),artifactDirectory:join(root,'artifacts')};
  let fixtureKey;
  if(options.syntheticGateway){
    const w=options.syntheticGateway;
    if(config.profile!=='test'||!/^http:\/\/127\.0\.0\.1:\d+$/.test(w.baseUrl)||
      !/^[a-f0-9-]{36}$/.test(w.token)||w.siteRef!=='home.one')throw Error('Expected an isolated Studio fixture.');
    const name='LS_MEASUREMENT_'+randomUUID().replaceAll('-','');
    fixtureKey=name;process.env[name]=w.token;t.after(()=>{delete process.env[name];});
    config.providers.world='pwce';config.providers.capability='pwce';config.authority.provider='pwce';
    config.secretRefs={gateway:{kind:'env',name}};
    config.pwceProfile={endpoint:w.baseUrl,worldRef:w.worldRef,executionEnvironmentRef:'test',siteRefs:[w.siteRef],
      principalRef:'agent.fixture',lifestreamEnvironmentId:'fixture.local',tokenSecretRef:'gateway',
      timeoutMs:3000,maximumPromptBytes:4096};
  }
  if(options.voiceFixture){
    const tts=options.voiceFixture.profile;
    if(new URL(tts.endpoint).hostname!=='127.0.0.1')throw Error('Only a synthetic loopback speech provider is allowed.');
    config.providers.tts='voxcpm';config.ttsProfile=tts;
  }
  const auth={stateDirectory:join(root,'auth'),installerToken:randomUUID(),...(options.authNow?{now:options.authNow}:{})};
  const serverOptions={config,localAuth:auth,audiencePrivacy:{sourceIds:[]},sessionEnvironmentId:randomUUID(),
    historyStateRoot:root,historyRetention:{mode:'localUserConsent',retention:'untilDeletion',journalInitialization:'initializeEmpty'},
    ...options.server};
  let app=createLifestreamServer(serverOptions);
  await app.start();
  // Construction binds the Gateway adapter. The synthetic credential
  // must not be inherited by a subsequently launched browser or worker.
  if(fixtureKey)delete process.env[fixtureKey];
  const port=app.address().port,internal='http://127.0.0.1:'+port;
  const origin=options.edge?await options.edge.start(internal):internal;
  let browser;
  t.after(async()=>{await browser?.close();await options.edge?.close();await app.shutdown();});
  const engines=await import(process.env.PLAYWRIGHT_MODULE);
  const engine=process.env.DESKTOP_TEST_ENGINE??'chromium';
  // A visible window is opt-in and only for native fullscreen journeys.
  // Exercise the real permission decision in both modes.
  const visible=options.nativeFullscreen===true && process.env.DESKTOP_FULLSCREEN_WINDOW==='1';
  browser=await engines[engine].launch({headless:!visible,...(process.env.DESKTOP_BROWSER_PATH
    ?{executablePath:process.env.DESKTOP_BROWSER_PATH}:engine==='chromium'?{channel:'chrome'}:{})});
  if(options.nativeFullscreen)t.diagnostic('Fullscreen test window: '+(visible?'visible':'headless'));
  const errors=[];
  const open=async()=>{
    const context=await browser.newContext({viewport:{width:1440,height:900},colorScheme:'light',permissions:[],ignoreHTTPSErrors:!!options.edge});
    const page=await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror',e=>errors.push(e.message));
    // WebKit routes local object URLs through this guard too. The renderer
    // reads verified in-memory package bytes from the test origin only.
    await page.route('**/*',route=>{
      const url=route.request().url();
      return url.startsWith(origin+'/')||url.startsWith('blob:'+origin+'/')?route.continue():route.abort();
    });
    return page;
  };
  const page=await open();
  const post=(path,body,source=page)=>source.evaluate(({path,body})=>window.lifestreamAuth.request(path,body,body!==undefined),{path,body});
  await page.goto(origin+'/control/security.html');
  await page.waitForFunction(()=>window.lifestreamAuth?.mode==='local-password');
  const credentials={username:'fixture-owner',password:randomUUID()};
  await post('/api/auth/v1/setup',{...credentials,installerToken:auth.installerToken});
  await page.reload();
  await page.waitForFunction(()=>!!window.lifestreamAuth.session);
  const createAssistant=async(displayName)=>{
    const {assistantId,profile}=await post('/api/admin/v1/assistants',{displayName});
    await post('/api/admin/v1/assistants/'+assistantId+'/activate',{profileId:profile.profileId,expectedActiveRevision:null});
    await post('/api/admin/v1/assistants/'+assistantId+'/relationships',{});
    return assistantId;
  };
  const assistantId=await createAssistant('Sample Assistant');
  const member={username:'fixture-member',password:randomUUID()};
  const {principalId}=await post('/api/auth/v1/accounts',{...member,assistantId});
  const ready=async target=>{
    await target.waitForFunction(()=>window.lifestreamUserContext?.readScopeState()?.phase==='ready'
      &&document.documentElement.dataset.audienceProtected==='false');
    await target.locator('#room-message:enabled').waitFor();
  };
  async function enter(target=page,login) {
    await target.goto(origin+'/daily/');
    if (login) {
      await target.locator('#auth-username').fill(login.username);
      await target.locator('#auth-password').fill(login.password);
      await target.locator('#auth-sign-in').click();
    }
    await ready(target);
  }
  const capture=async name=>{
    const output=process.env.DAILY_SHELL_EVIDENCE;
    if (output) {
      await mkdir(output,{recursive:true});
      await page.screenshot({path:join(output,engine+'-'+name+'.png'),animations:'disabled'});
    }
  };
  t.diagnostic(engine+' '+browser.version()+' · '+process.platform+' '+process.arch+' · isolated profile');
  return {get app(){return app;},page,open,post,enter,ready,errors,capture,origin,assistantId,createAssistant,
    member,principalId,credentials,root,async restart({enableDelivery,whileStopped}={}){
      await app.shutdown();
      if(whileStopped)await whileStopped({databasePath:config.storage.databasePath,authDirectory:auth.stateDirectory});
      if(enableDelivery===true)serverOptions.conversationDeliverySchemaPlan='conversation-delivery/1';
      if(serverOptions.historyRetention?.mode==='localUserConsent')
        serverOptions.historyRetention={...serverOptions.historyRetention,journalInitialization:'requireExisting'};
      app=createLifestreamServer({...serverOptions,port});
      await app.start();
    }};
}

// Switching accounts can leave a second browser window in front. Request
// fullscreen from the active page and keep the application's real click.
export async function clickActivityFullscreen(page) {
  const control=page.locator('#fullscreen-activity:enabled');
  await page.bringToFront();
  await control.focus();
  await page.waitForFunction(()=>document.hasFocus() && !document.hidden &&
    document.activeElement?.id==='fullscreen-activity');
  await control.click();
}
