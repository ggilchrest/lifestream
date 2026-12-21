import assert from 'node:assert/strict';
import test from 'node:test';
import { join } from 'node:path';
import { startEmailSignalDemo } from './fixtures/email-signal-demo.ts';

test('real Control and Daily Email Signal flow uses a TLS mailbox and preserves the draft',
  { skip: !process.env.PLAYWRIGHT_MODULE, timeout: 90_000 }, async t => {
    const demo = await startEmailSignalDemo();
    t.after(demo.close);
    const { base, fixture } = demo;
    const { chromium } = await import(process.env.PLAYWRIGHT_MODULE);
    const browser = await chromium.launch({
      ...(process.env.PLAYWRIGHT_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_EXECUTABLE } : { channel: 'chrome' }),
      headless: true,
    });
    t.after(() => browser.close());
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    const page = await context.newPage();
    const outside = [];
    await page.route('**/*', route => {
      if (route.request().url().startsWith(base + '/')) return route.continue();
      outside.push(new URL(route.request().url()).origin);
      return route.abort();
    });
    let originals = 0;
    page.on('request', request => { if (request.url() === base + '/api/runtime/v1/email/original') originals++; });
    await page.goto(base + '/control/');
    await page.waitForFunction(() => !!window.lifestreamUI);
    await page.locator('#auth-username').fill('email-demo-owner');
    await page.locator('#auth-password').fill(demo.password);
    await page.locator('#auth-sign-in').click();
    await page.waitForFunction(() => !!window.lifestreamAuth?.session);
    await page.evaluate(async () => {
      const auth = window.lifestreamAuth;
      const context = await auth.request('/api/runtime/v1/session-context');
      await auth.request('/api/runtime/v1/session-context', {
        expectedRevision: context.revision, mode: 'text', audienceScope: 'authenticatedSession',
        endpointClass: 'desktopCompanion', bindingKey: crypto.randomUUID(),
      }, true);
    });
    if (await page.evaluate(() => document.documentElement.dataset.audienceProtected !== 'false')) {
      await page.locator('[data-audience-solo]').click();
      await page.waitForFunction(() => document.documentElement.dataset.audienceProtected === 'false');
    }
    await page.locator('[data-destination=settings]').click();
    await page.getByText('Connections · Email', { exact: true }).click();
    const view = page.locator('.email-settings');
    await view.getByRole('button', { name: 'Add IMAP mailbox' }).click();
    await view.getByLabel('Email address').fill(fixture.credential.address);
    await view.getByLabel('IMAP server').fill(fixture.credential.host);
    await view.getByLabel('Port').fill(String(fixture.credential.port));
    await view.getByLabel('Mailbox password').fill(fixture.credential.password);
    await view.getByRole('button', { name: 'Test connection' }).click();
    await view.getByRole('heading', { name: 'Connection passed' }).waitFor();
    assert.equal(await view.getByLabel('Mailbox password').inputValue(), '');
    await view.getByRole('button', { name: 'Save mailbox' }).click();
    await view.getByRole('button', { name: 'Run dry preview' }).click();
    await view.getByText('1 of 4 actionable messages missed').waitFor();
    await page.waitForFunction(() => [...document.querySelectorAll('.email-settings button')]
      .some(button => button.textContent === 'Turn briefing on' && !button.disabled));
    const reviewed = page.waitForResponse(response => response.url() === base + '/api/runtime/v1/email/preview' &&
      response.request().method() === 'POST');
    await view.getByRole('button', { name: 'Review preview' }).click();
    const proof = await reviewed;
    assert.equal(proof.status(), 200);
    assert.equal((await proof.json()).scanned, 6);
    const evidence = process.env.LIFESTREAM_UI_EVIDENCE_DIR;
    if (evidence) await view.screenshot({ path: join(evidence, 'email-composed-control.png') });
    await view.getByRole('button', { name: 'Turn briefing on' }).click();
    await view.getByText(/Briefing on · Urgent alerts off/).waitFor();
    await page.evaluate(async assistantId => {
      const auth = window.lifestreamAuth;
      const { unifiedDesktopConsumerPins: pins } = await import('/daily/owners/unified-desktop-contracts.js');
      const producerPin = pins['conversation-history'];
      const { contextRef } = await auth.request('/api/auth/v1/user-context');
      const post = async (path, body) => {
        const response = await fetch(path, { method: 'POST', headers: {
          'content-type': 'application/json', 'x-lifestream-csrf': auth.session.csrfToken, 'x-lifestream-user-context': contextRef,
        }, body: JSON.stringify(body) });
        if (!response.ok) throw Error('Synthetic conversation setup ' + response.status + ' ' + await response.text());
        return response.json();
      };
      const created = await post('/api/runtime/v1/conversations', { producerPin, request: {
        schemaVersion: '1.0.0', operation: 'create', operationId: crypto.randomUUID(), idempotencyKey: crypto.randomUUID(),
        payload: { assistantId, title: 'Email demo conversation' },
      } });
      const session = await auth.request('/api/runtime/v1/session-context');
      await post('/api/runtime/v1/conversations/select', { producerPin, assistantId,
        conversationId: created.result.conversationId, expectedSessionRevision: session.revision });
    }, demo.owner.assistantId);
    await page.goto(base + '/daily/');
    await page.waitForFunction(() => window.lifestreamUserContext?.readScopeState()?.phase === 'ready');
    if (await page.evaluate(() => document.documentElement.dataset.audienceProtected === 'true')) {
      await page.locator('#open-settings').click();
      await page.waitForFunction(() => document.documentElement.dataset.audienceProtected === 'false' ||
        document.querySelector('[data-audience-unlock]')?.disabled === false);
      if (await page.evaluate(() => document.documentElement.dataset.audienceProtected === 'true')) {
        if (await page.locator('#settings-session-privacy').isVisible()) await page.locator('#settings-session-privacy').click();
        else await page.locator('#open-session-privacy').click();
        await page.locator('[data-audience-unlock]').click();
      }
      const close = page.getByRole('button', { name: 'Close privacy controls' });
      if (await close.isVisible()) await close.click();
      if (await page.locator('#native-settings-dialog').evaluate(dialog => dialog.open)) await page.locator('[data-close-settings]').click();
    }
    const cards = page.locator('.email-signal-surface');
    const card = cards.locator('article').filter({ has: page.getByRole('heading', { name: 'Delivery window', exact: true }) });
    await cards.locator('article').first().waitFor();
    if (!await card.isVisible()) await cards.getByRole('button', { name: 'Show more signals' }).click();
    await card.waitFor();
    assert.equal(originals, 0);
    await page.locator('#room-message').fill('Unsent synthetic draft');
    await card.getByRole('button', { name: 'Show original' }).click();
    const detail = page.getByRole('dialog', { name: 'Original email' });
    await detail.getByText(/Please confirm by 4 PM today/).waitFor();
    assert.equal(await detail.locator('img,a').count(), 0);
    assert.equal(originals, 1);
    if (evidence) await page.screenshot({ path: join(evidence, 'email-composed-daily.png') });
    await page.keyboard.press('Escape');
    await detail.waitFor({ state: 'hidden' });
    assert.equal(await page.locator('#room-message').inputValue(), 'Unsent synthetic draft');
    await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    await card.waitFor({ state: 'hidden' });
    assert.ok(fixture.flags().every(message => message.flags.length === 0));
    assert.deepEqual(outside, []);
  });
