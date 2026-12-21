import assert from 'node:assert/strict';
import {test} from 'node:test';
import {join} from 'node:path';
import {startLocalAuthFixture} from '../../server/test/fixtures/local-auth-profile.ts';

test('owner opens Email from Settings, tests and saves IMAP, reviews misses, and controls each account',
  {skip: !process.env.PLAYWRIGHT_MODULE, timeout: 90000}, async t => {
    const {app, installerToken, password} = await startLocalAuthFixture(t, 'ls-email-settings-', true);
    const {chromium} = await import(process.env.PLAYWRIGHT_MODULE);
    const browser = await chromium.launch({channel: 'chrome', headless: true});
    t.after(() => browser.close());
    const page = await browser.newPage({viewport: {width: 1440, height: 1000}, timezoneId: 'America/Chicago'});
    page.setDefaultTimeout(10000);
    const base = 'http://127.0.0.1:' + app.address().port;
    const account = (id, label, address) => ({
      id, label, address, provider: 'imap', status: 'connected', lastSyncAt: null, error: null,
      briefing: false, urgent: false, previewStatus: 'not_run', revision: 'r1', alertsEligible: false,
    });
    const connected = account('first', 'HostGator · Personal', 'owner@example.test');
    const other = {...account('second', 'other@example.test', 'other@example.test'), status: 'reconnect'};
    const gmail = {...account('gmail', 'Unverified Gmail', 'gmail@example.test'), provider: 'gmail',
      status: 'reconnect', reconnectRequiresRemoval: true, error: 'reconnect'};
    const outlook = {...account('outlook', 'Unverified Outlook', 'outlook@example.test'), provider: 'outlook',
      status: 'reconnect', reconnectRequiresRemoval: true};
    const ordinaryOAuth = {...account('ordinary', 'Recoverable Gmail', 'recoverable@example.test'), provider: 'gmail', status: 'reconnect'};
    const generation = {...account('generation', 'Changed mailbox', 'changed@example.test'), status: 'stale',
      error: 'stale_generation', previewStatus: 'incomplete'};
    const transient = {...account('temporary', 'Temporary sync error', 'retry@example.test'), status: 'error', error: 'retryable'};
    const accounts = [other];
    let scanReads = 0, changedPreviewReads = 0, previewRuns = 0, previewReads = 0, accountReads = 0;
    let delayChangedPreview, previewRequested;
    const calls = [];
    let csrf, rejectTest = true, stale = false;
    await page.route(base + '/api/runtime/v1/email/**', async route => {
      const req = route.request(), headers = await req.allHeaders();
      assert.ok(headers.cookie);
      assert.ok(headers['x-lifestream-user-context']);
      const operation = new URL(req.url()).pathname.slice('/api/runtime/v1/email/'.length);
      const body = req.postDataJSON();
      if (req.method() === 'POST') assert.equal(headers['x-lifestream-csrf'], csrf);
      calls.push({operation, body});
      let json;
      if (operation === 'accounts' && stale) {
        await route.fulfill({status: 401, json: {code: 'authentication_required'}});
        return;
      }
      if (operation === 'accounts') {
        if (previewRuns > 0 && connected.previewStatus === 'running' &&
            ++accountReads === (previewRuns === 1 ? 3 : 2)) {
          Object.assign(connected, {previewStatus:'complete', revision:'scan-' + previewRuns});
        }
        if (generation.previewStatus === 'running' && ++scanReads === 2) {
          Object.assign(generation, {status: 'connected', previewStatus: 'complete', error: null,
            lastSyncAt: '2026-12-20T15:00:00Z', revision: 'r3'});
        }
        json = {accounts, providers: {imap: true, gmail: true, outlook: true}};
      }
      if (operation === 'test' && rejectTest) {
        rejectTest = false;
        await route.fulfill({status: 422, json: {code: 'email_connection_failed'}});
        return;
      }
      if (operation === 'oauth/start') json = {authorizationUrl: '/synthetic-email-oauth/' + body.provider};
      if (operation === 'test') json = {testId: 'test-handle', address: connected.address, label: connected.label, provider: 'imap'};
      if (operation === 'connect') {
        assert.deepEqual(body, {testId: 'test-handle'});
        accounts.push(connected);
        json = {account: connected};
      }
      if (operation === 'manage') {
        const item = accounts.find(item => item.id === body.accountId);
        assert.equal(body.revision, item.revision);
        if (body.action === 'preview') {
          if (item === generation) {
            scanReads = changedPreviewReads = 0;
            Object.assign(item, {previewStatus: 'running', revision: 'r2'});
          }
          else {
            item.previewStatus = 'running';
            previewRuns++;
            previewReads = accountReads = 0;
          }
        }
        if (body.action === 'reviewQuality') {
          assert.equal(previewRuns, 2, 'the first quality review requires resolved coverage');
          item.alertsEligible = true;
        }
        if (body.action === 'enableBriefing') item.briefing = true;
        if (body.action === 'enableUrgent') item.urgent = true;
        if (body.action === 'pause') item.status = 'paused';
        if (body.action === 'disconnect') accounts.splice(accounts.indexOf(item), 1);
        json = body.action === 'disconnect' ? {disconnected: true} : {account: item};
      }
      if (operation === 'preview' && body.accountId === generation.id) {
        if (++changedPreviewReads === 2 && delayChangedPreview) {
          previewRequested();
          await delayChangedPreview;
          if (req.failure()) return;
        }
        json = {status: generation.previewStatus, scanned: 1, total: 1, unresolved: 0, signals: [], suppressed: []};
      } else if (operation === 'preview') {
        const signal = (id, subject, classification, deadline, deadlinePending) => ({
          id, accountId: 'first', accountLabel: connected.label, sender: 'Northfield Workshop',
          subject, classification, why: 'Please review.', receivedAt: '2026-12-20T14:36:00Z',
          deadline, deadlinePending, alert: false, feedback: null,
        });
        const unresolved = previewRuns === 1 ? 1 : 0;
        const total = 3 + unresolved;
        const signals = [signal('upcoming', 'Delivery window', 'urgent', '2026-12-20T22:00:00Z', true),
          signal('past', 'Earlier confirmation', 'urgent', '2026-12-20T16:00:00Z', false)];
        const suppressed = [signal('missed', 'Review without a deadline', 'no_signal', null, false)];
        previewReads++;
        // Reproduce the captured sequence where the job completes after an inconsistent preview read.
        // On the second run the completed preview is observed before the updated accounts snapshot.
        if (previewRuns === 1 && previewReads === 1) {
          json = {status:'running', scanned:0, total:0, unresolved:0, next:null, signals:[], suppressed:[]};
        } else if (previewRuns === 1 && previewReads === 2) {
          json = {status:'incomplete', scanned:4, total:4, unresolved:1, next:null, signals,
            suppressed:[...suppressed, ...[1,2,3].map(i=>signal('extra-'+i,'Extra transient row '+i,'no_signal',null,false))]};
        } else {
          json = {status:'complete', scanned:total, total, unresolved, missed:1, legitimate:1, next:null, signals, suppressed};
        }
      }
      if (operation === 'feedback') json = {feedback: body.value};
      assert.ok(json, operation);
      await route.fulfill({json, headers: {'cache-control': 'no-store'}});
    });
    await page.route(base + '/synthetic-email-oauth/*', async route => {
      await route.fulfill({status: 302, headers: {location: '/control/#settings-email'}});
    });
    await page.goto(base + '/control/');
    await page.waitForFunction(() => !!window.lifestreamUI);
    await page.locator('#auth-username').fill('email-owner');
    await page.locator('#auth-password').fill(password);
    await page.locator('#auth-installer-token').fill(installerToken);
    await page.locator('#auth-setup').click();
    await page.waitForFunction(() => !!window.lifestreamAuth.session);
    csrf = await page.evaluate(() => window.lifestreamAuth.session.csrfToken);
    await page.locator('[data-destination=settings]').click();
    await page.getByText('Connections · Email', {exact: true}).click();
    const view = page.locator('.email-settings');
    await view.getByRole('button', {name: 'Add IMAP mailbox'}).click();
    await view.getByLabel('Email address').fill(connected.address);
    await view.getByLabel('IMAP server').fill('mail.example.test');
    assert.equal(await view.getByLabel('Port').inputValue(), '993');
    await view.getByLabel('Port').fill('1993');
    await view.getByLabel('Mailbox password').fill('synthetic-only-password');
    await view.getByRole('button', {name: 'Test connection'}).click();
    await view.getByRole('status').filter({hasText:'Connection could not be verified'}).waitFor();
    assert.equal(await view.getByLabel('Mailbox password').inputValue(), '');
    assert.equal(await view.getByLabel('IMAP server').inputValue(), 'mail.example.test');
    await view.getByLabel('Mailbox password').fill('synthetic-only-password');
    await view.getByRole('button', {name: 'Test connection'}).click();
    await view.getByRole('heading', {name: 'Connection passed'}).waitFor();
    if (process.env.LIFESTREAM_UI_EVIDENCE_DIR) {
      await view.screenshot({path: join(process.env.LIFESTREAM_UI_EVIDENCE_DIR, 'email-imap-test.png')});
    }
    assert.equal(await view.getByLabel('Mailbox password').inputValue(), '');
    assert.equal(await view.getByRole('heading', {name: 'Connection passed'}).evaluate(el=>el===document.activeElement), true);
    assert.equal(await view.getByText(other.address, {exact:true}).count(), 1);
    assert.equal(await view.getByText('Read only', {exact:true}).count(), 2);
    const [testButton, cancelButton] = await Promise.all(['Test connection','Cancel'].map(name=>view.getByRole('button',{name,exact:true}).boundingBox()));
    assert.ok(Math.abs(testButton.y-cancelButton.y)<2);
    assert.deepEqual(calls.find(call => call.operation === 'test').body,
      {provider: 'imap', address: connected.address, host: 'mail.example.test', port: 1993, password: 'synthetic-only-password'});
    assert.equal(accounts.length, 1);
    await view.getByRole('button', {name: 'Save mailbox'}).click();
    await t.test('dry preview shows supported deadlines and blocks first quality approval until coverage is resolved', async () => {
      await view.getByRole('button', {name: 'Run dry preview'}).click();
      await view.getByText('30-day dry run · Scanning').waitFor();
      const reviewPreview = view.getByRole('button', {name:'Review preview'});
      await reviewPreview.focus();
      await page.evaluate(()=>{
        window.dispatchEvent(new Event('lifestream-control-view'));
        window.dispatchEvent(new Event('lifestream-relationship'));
      });
      await view.getByText('Incomplete · 4 of 4 scanned · 1 unresolved').waitFor();
      assert.equal(await view.locator('.email-preview-groups article').count(),6);
      assert.equal(await view.getByRole('button',{name:'Turn briefing on'}).isDisabled(),true);
      await view.getByText('Complete · 4 of 4 scanned · 1 unresolved').waitFor();
      await view.getByText('1 of 1 actionable messages missed').waitFor();
      assert.equal(await reviewPreview.evaluate(el=>el===document.activeElement),true);
      assert.equal(await view.getByRole('button',{name:'Close mailbox'}).count(),1);
      await view.getByText(/Quality approval requires full coverage/).waitFor();
      const upcoming = view.getByText(/Upcoming deadline.*Dec 20, 2026.*4:00 PM CST/);
      const past = view.getByText(/Past deadline.*Dec 20, 2026.*10:00 AM CST/);
      await upcoming.waitFor();
      await past.waitFor();
      assert.equal(await view.locator('time').count(), 2);
      assert.equal(await view.getByRole('alert').count(), 0);
      assert.equal(await view.getByRole('button', {name:'Confirm quality review'}).count(), 0);
      assert.equal(await view.locator('article').filter({hasText:'Review without a deadline'}).getByRole('button',{name:'Important',exact:true}).isEnabled(),true);
      const blockedEvidence = process.env.LIFESTREAM_UI_EVIDENCE_DIR;
      if (blockedEvidence) await view.screenshot({path:join(blockedEvidence,'email-quality-unresolved.png')});
      await view.getByRole('button', {name:'Run dry preview'}).click();
      await view.getByText('Complete · 3 of 3 scanned · 0 unresolved').waitFor();
      // Enablement must use the accounts revision after the scan, without a manual review click.
      await view.locator('button:enabled').filter({hasText:/^Turn briefing on$/}).waitFor();
      assert.equal(await view.getByText(/Quality approval requires full coverage/).count(), 0);

      assert.equal(await view.getByRole('button', {name: 'Turn urgent alerts on'}).isDisabled(), true);
      const suppressedRow = view.locator('article').filter({hasText:'Review without a deadline'});
      assert.equal(await suppressedRow.locator('time').count(), 0);
      await suppressedRow.getByRole('button', {name: 'Important', exact: true}).click();
      await view.locator('button[aria-pressed=true]').filter({hasText: /^Important$/}).waitFor();
      assert.deepEqual(calls.find(call => call.operation === 'feedback').body, {accountId: 'first', signalId: 'missed', value: 'important'});
      if (blockedEvidence) await view.screenshot({path:join(blockedEvidence,'email-quality-measured.png')});
      await view.getByRole('button', {name: 'Confirm quality review'}).click();
    });
    await view.getByRole('button', {name: 'Turn briefing on'}).click();
    await view.getByRole('button', {name: 'Turn urgent alerts on'}).click();
    await view.getByText('Briefing on · Urgent alerts on · Mailbox changes disabled').waitFor();
    const evidence = process.env.LIFESTREAM_UI_EVIDENCE_DIR;
    if (evidence) await page.screenshot({path: join(evidence, 'email-settings-desktop.png'), fullPage: true});
    await page.setViewportSize({width: 390, height: 844});
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    if (evidence) await view.screenshot({path: join(evidence, 'email-settings-mobile.png')});
    await view.getByRole('button', {name: 'Pause', exact: true}).click();
    await view.getByRole('button', {name: 'Resume', exact: true}).waitFor();
    page.once('dialog', dialog => dialog.accept());
    const disconnected = page.waitForResponse(response => response.url().endsWith('/email/manage') &&
      response.request().postDataJSON()?.action === 'disconnect');
    await view.getByRole('button', {name: 'Disconnect'}).click();
    assert.equal((await disconnected).ok(), true);
    await view.getByRole('heading', {name: other.label}).waitFor();
    assert.equal(await view.getByRole('heading', {name: connected.label}).count(), 0);
    assert.deepEqual(accounts, [other]);
    for (const [label, provider] of [['Gmail', 'gmail'], ['Outlook', 'outlook']]) {
      const redirect = page.waitForResponse(base + '/synthetic-email-oauth/' + provider);
      await view.getByRole('button', {name: 'Connect ' + label}).click();
      assert.equal((await redirect).status(), 302);
      await view.getByRole('heading', {name: other.label}).waitFor();
    }
    assert.deepEqual(calls.filter(call => call.operation === 'oauth/start').map(call => call.body),
      [{provider: 'gmail'}, {provider: 'outlook'}]);
    accounts.push(gmail, outlook, ordinaryOAuth, generation, transient);
    await view.getByRole('button', {name:'Refresh mailboxes'}).click();
    const manage = label => view.locator('.email-panel').filter({has: page.getByRole('heading', {name: label, exact: true})});
    const gmailPanel = manage(gmail.label);
    for (const [item, provider] of [[gmail, 'Gmail'], [outlook, 'Outlook']]) {
      const panel = manage(item.label);
      await panel.getByRole('button', {name: 'Manage', exact: true}).click();
      assert.equal(await panel.getByRole('button', {name: 'Reconnect', exact: true}).count(), 0);
      await panel.getByText(new RegExp(`previous ${provider} identity could not be verified`)).waitFor();
      await panel.getByText(new RegExp(`Disconnect.*Connect ${provider}.*fresh dry preview`)).waitFor();
      assert.equal(await panel.getByRole('button', {name: 'Turn briefing on'}).isDisabled(), true);
      assert.equal(await panel.getByRole('button', {name: 'Turn urgent alerts on'}).isDisabled(), true);
    }
    await gmailPanel.getByRole('button', {name: 'Manage', exact: true}).click();
    const declined = page.waitForEvent('dialog');
    const declinedClick = gmailPanel.getByRole('button', {name: 'Disconnect', exact: true}).click();
    const confirmation = await declined;
    assert.match(confirmation.message(), /remove its local email signals/);
    await confirmation.dismiss();
    await declinedClick;
    assert.ok(accounts.includes(gmail));
    assert.ok(!calls.some(call => call.body?.accountId === gmail.id));
    page.once('dialog', dialog => dialog.accept());
    await gmailPanel.getByRole('button', {name: 'Disconnect', exact: true}).click();
    await gmailPanel.waitFor({state: 'detached'});
    await manage(ordinaryOAuth.label).getByRole('button', {name: 'Manage', exact: true}).click();
    const reconnect = page.waitForResponse(base + '/synthetic-email-oauth/gmail');
    await manage(ordinaryOAuth.label).getByRole('button', {name: 'Reconnect', exact: true}).click();
    assert.equal((await reconnect).status(), 302);
    await manage(ordinaryOAuth.label).waitFor();
    assert.deepEqual(calls.filter(call => call.operation === 'oauth/start').at(-1).body,
      {provider: 'gmail', accountId: ordinaryOAuth.id});
    await manage(transient.label).getByText(/temporary sync error.*Refresh mailboxes/i).waitFor();
    const changedPanel = manage(generation.label);
    const staleGuidance = changedPanel.getByText(/mailbox changed.*Run dry preview/i);
    await staleGuidance.waitFor();
    await changedPanel.getByRole('button', {name: 'Manage', exact: true}).click();
    await changedPanel.getByRole('button', {name: 'Run dry preview'}).click();
    await changedPanel.getByText('30-day dry run · Scanning').waitFor();
    await changedPanel.getByText('30-day dry run · Complete').waitFor();
    assert.equal(await staleGuidance.count(), 0);
    assert.equal(await changedPanel.getByText('Connected', {exact: true}).count(), 1);
    assert.equal(await changedPanel.getByRole('button', {name: 'Turn urgent alerts on'}).isDisabled(), true);
    assert.equal(await changedPanel.getByRole('button', {name: 'Turn briefing on'}).isEnabled(), true);
    await t.test('closing Email invalidates an in-flight progress read and clears selection', async () => {
      let releasePreview;
      delayChangedPreview = new Promise(resolve=>{releasePreview=resolve;});
      const began = new Promise(resolve=>{previewRequested=resolve;});
      await changedPanel.getByRole('button', {name:'Run dry preview'}).click();
      await began;
      const summary = view.locator('summary');
      await summary.click();
      releasePreview();
      await summary.click();
      await changedPanel.getByRole('button', {name:'Manage', exact:true}).waitFor();
      assert.equal(await view.locator('.email-preview-groups').count(),0);
    });
    stale = true;
    await view.getByRole('button', {name:'Refresh mailboxes'}).click();
    await page.waitForFunction(()=>!window.lifestreamAuth.session);
    assert.equal(await view.getByText(other.address,{exact:true}).count(),0);
  });
