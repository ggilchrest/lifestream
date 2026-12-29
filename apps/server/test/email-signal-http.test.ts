import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { DatabaseSync } from 'node:sqlite';
import { EMAIL_PATH, NORTHFIELD_EXCERPT, REFERENCE_CLOCK, evaluateDeterministicEmail, startEmailSignalDemo } from './fixtures/email-signal-demo.ts';
import { syntheticMail } from './fixtures/email-imap.ts';

test('built server authorizes TLS preview, exact original and one private alert', { timeout: 60_000 }, async t => {
  const demo = await startEmailSignalDemo();
  t.after(demo.close);
  const { fixture, request } = demo;
  const api = (path: string, body?: unknown, status?: number) => demo.json(EMAIL_PATH + path, body, status);
  let accountId: string;
  const account = async () => (await api('accounts')).accounts.find(row => row.id === accountId);
  const manage = async (action: string) => {
    const current = await account();
    return api('manage', { accountId: current.id, revision: current.revision, action });
  };
  const eventually = async <T>(read: () => Promise<T>, accept: (value: T) => boolean): Promise<T> => {
    for (let attempt = 0; attempt < 30; attempt++) {
      const value = await read();
      if (accept(value)) return value;
      await delay(150);
    }
    throw Error('synthetic worker progress deadline');
  };

  assert.equal((await request(EMAIL_PATH + 'accounts', undefined, { cookie: '' })).status, 401);
  assert.equal((await request(EMAIL_PATH + 'test', fixture.credential, { 'x-lifestream-csrf': 'wrong' })).status, 403);
  assert.deepEqual((await api('accounts')).accounts, []);
  assert.equal((await request(EMAIL_PATH + 'test', { ...fixture.credential, password: 'synthetic-rejected' })).status, 409);
  const tested = await api('test', fixture.credential);
  assert.equal((await api('accounts')).accounts.length, 0);
  const { account: connected } = await api('connect', { testId: tested.testId });
  assert.equal((await request(EMAIL_PATH + 'connect', { testId: tested.testId })).status, 409);
  assert.equal(connected.briefing, false);
  accountId = connected.id;
  assert.equal((await request(EMAIL_PATH + 'manage', { accountId, revision: connected.revision, action: 'enableBriefing' })).status, 409);
  await manage('preview');
  await eventually(account, row => row.previewStatus === 'complete');
  const preview = await api('preview', { accountId });
  assert.equal(preview.scanned, 6);
  assert.equal(preview.signals.length, 4);
  assert.equal(preview.suppressed.length, 2);
  assert.equal(preview.partial,1);
  assert.deepEqual(preview.review,[]);
  const volunteer=preview.signals.find(x=>x.subject==='Re: Volunteer schedule');
  assert.equal(volunteer.classification,'briefing');
  assert.equal(volunteer.coverage.partial,true);
  assert.ok(volunteer.coverage.start>0 && volunteer.coverage.end-volunteer.coverage.start<=4096);
  assert.equal(volunteer.alert,false);assert.equal(volunteer.deadline,null);
  assert.doesNotMatch(JSON.stringify(volunteer),/Previous thread|Please send the volunteer|sourceDigest/i);
  const reviewed=await request(EMAIL_PATH+'original',{accountId,signalId:volunteer.id});
  assert.equal(reviewed.status,200,await reviewed.clone().text());
  assert.equal(reviewed.headers.get('cache-control'),'no-store');
  const detail=await reviewed.json();
  assert.equal(detail.text.slice(detail.actionRange.start,detail.actionRange.end),'Please send the volunteer schedule.');
  assert.equal((await request(EMAIL_PATH+'original',{accountId,signalId:preview.signals[0].id})).status,404);
  assert.ok(fixture.flags().every(message=>message.flags.length===0));
  assert.equal(preview.signals[0].deadline, '2026-12-20T22:00:00.000Z');
  assert.equal(preview.signals[0].deadlinePending, true);
  assert.equal(preview.signals[0].why, 'Confirm the proposed delivery window by the requested time');
  assert.deepEqual((await api('signals')).signals, []);
  assert.equal(evaluateDeterministicEmail().missed, 0);
  await api('feedback', { accountId, signalId: preview.suppressed[0].id, value: 'not_important' });
  await manage('reviewQuality');
  fixture.state.append(syntheticMail(8, REFERENCE_CLOCK, NORTHFIELD_EXCERPT));
  demo.advance(1_000);
  await manage('enableBriefing');
  const promotedReview = await api('preview', { accountId });
  assert.equal(promotedReview.signals.length, preview.signals.length);
  assert.equal(promotedReview.suppressed.length, preview.suppressed.length);
  await manage('enableUrgent');
  const briefing = await eventually(() => api('signals'), value => value.signals.length === 5);
  assert.ok(briefing.signals.every(signal => !signal.alert));
  const signalId = preview.signals[0].id;
  const originalRequest = { accountId, signalId };
  const otherTest = await api('test', demo.secondary.credential);
  const other = (await api('connect', { testId: otherTest.testId })).account;
  const beforeCrossAccountRead = demo.secondary.commands.length;
  assert.equal((await request(EMAIL_PATH + 'original', { accountId: other.id, signalId })).status, 404);
  assert.equal(demo.secondary.commands.length, beforeCrossAccountRead);
  const original = await request(EMAIL_PATH + 'original', originalRequest);
  assert.equal(original.status, 200, await original.clone().text());
  assert.equal(original.headers.get('cache-control'), 'no-store');
  assert.match((await original.json()).text, /Please confirm by 4 PM today/);
  assert.deepEqual(await api('feedback', { ...originalRequest, value: 'important' }), { feedback: 'important' });
  assert.deepEqual(await api('feedback', { ...originalRequest, value: 'not_important' }), { feedback: 'not_important' });
  const arrival = new Date(Date.parse(REFERENCE_CLOCK) + 15_000).toISOString();
  const planRequest = 'Please review the new plan by 2026-12-20T22:00:00.000Z.';
  const recoveredExamples = [
    { subject: 'Rental agreement', text: 'We can hold the cabin until this evening. Please confirm by 3 PM today. Many thanks, Jess',
      deadline: '2026-12-20T21:00:00.000Z' },
    { subject: 'Agenda sign-off', text: 'Please approve the agenda by 2026-12-20T21:15:00.000Z. We plan to send it to the committee afterward.',
      deadline: '2026-12-20T21:15:00.000Z' },
    { subject: 'Scheduled delivery', text: 'Delivery will arrive by 3 PM today. Please confirm receipt.', deadline: null },
    { subject: 'Final proof', text: 'Can you review the final proof by 4:15 PM today?', deadline: '2026-12-20T22:15:00.000Z' },
    { subject: 'Revised plan', text: planRequest + ' The revised plan deadline was officially extended.', deadline: null },
  ];
  for (const [index, example] of recoveredExamples.entries()) {
    const message = syntheticMail(9 + index, arrival, example.text);
    message.source = Buffer.from(message.source.toString('utf8').replace(/^Subject: [^\r]+/mu, 'Subject: ' + example.subject));
    fixture.state.append(message);
  }
  demo.advance(16_000);
  const ordinary = await eventually(() => api('signals'),
    value => recoveredExamples.every(example => value.signals.some(signal => signal.subject === example.subject)));
  for (const example of recoveredExamples) {
    const signal = ordinary.signals.find(signal => signal.subject === example.subject);
    assert.equal(signal.classification, 'briefing');
    assert.equal(signal.deadline, example.deadline);
    assert.equal(signal.deadlinePending, example.deadline !== null);
    assert.equal(signal.alert, false);
    assert.deepEqual(await api('acknowledge', { accountId, signalId: signal.id }), { alert: false });
  }
  fixture.state.append(syntheticMail(14, new Date(Date.parse(arrival) + 15_000).toISOString(),
    planRequest + ' The old invoice deadline was extended.'));
  demo.advance(16_000);
  const alerted = await eventually(() => api('signals'), value => value.signals.some(signal => signal.alert));
  const alert = alerted.signals.find(signal => signal.alert);
  assert.equal(alert.classification, 'urgent');
  assert.equal(alert.deadline, '2026-12-20T22:00:00.000Z');
  const alertId = alert.id;
  const claims = await Promise.all([api('acknowledge', { accountId, signalId: alertId }),
    api('acknowledge', { accountId, signalId: alertId })]);
  assert.equal(claims.filter(claim => claim.alert).length, 1);
  const retained = (await api('signals')).signals.find(signal => signal.id === alertId);
  assert.equal(retained.alert, false, 'a claimed alert remains in the ordinary private briefing');
  await manage('pause');
  assert.deepEqual((await api('signals')).signals, []);
  demo.advance(86_400_001);
  assert.equal((await account()).urgent, true, 'the reviewed urgent opt-in outlives its transient preview');
  assert.equal((await api('preview', { accountId })).status, 'not_run');
  assert.notEqual(await demo.restart(), process.pid);
  assert.equal((await account()).status, 'paused');
  await manage('resume');
  const resumed = (await api('signals')).signals;
  assert.equal(resumed.filter(signal => signal.id === signalId).length, 1);
  assert.equal(resumed.find(signal => signal.id === signalId).feedback, 'not_important');
  assert.equal(resumed.find(signal => signal.id === signalId).deadlinePending, false);
  assert.equal(resumed.find(signal => signal.id === alertId).alert, false);
  const recovery = await demo.snapshotAndRestore();
  assert.equal(recovery.receipt.authority, 'quarantined');
  assert.ok(recovery.manifest.files.every(file => !/wrapped-key|vault/u.test(file.path)));
  for (const root of [recovery.snapshot, recovery.restored]) {
    const database = new DatabaseSync(join(root, 'data.sqlite'), { readOnly: true });
    try {
      assert.equal(database.prepare('SELECT id FROM schema_migrations WHERE id=99').get(), undefined);
      assert.equal(database.prepare("SELECT name FROM sqlite_master WHERE name='email_signal_account'").get(), undefined);
      assert.equal((await readFile(join(root, 'data.sqlite'))).includes(accountId), false);
    } finally {
      database.close();
    }
  }
  const lastSuccessful = (await account()).lastSyncAt;
  fixture.state.password = 'synthetic-rotated';
  demo.advance(16_000);
  await eventually(account, row => row.status === 'reconnect');
  assert.equal((await account()).lastSyncAt, lastSuccessful);
  assert.equal((await api('accounts')).accounts.find(row => row.id === other.id).status, 'connected');
  const wrongMailbox = await request(EMAIL_PATH + 'test', { ...demo.secondary.credential, accountId });
  assert.equal(wrongMailbox.status, 409);
  assert.deepEqual(await wrongMailbox.json(), { code: 'email_mailbox_identity_changed' });
  const repair = await api('test', { ...fixture.credential, password: fixture.state.password, accountId });
  const reconnected = (await api('connect', { testId: repair.testId })).account;
  assert.equal(reconnected.id, accountId);
  assert.equal(reconnected.briefing, false);
  assert.equal(reconnected.urgent, false);
  assert.equal(reconnected.previewStatus, 'not_run');
  assert.equal((await request(EMAIL_PATH + 'original', originalRequest)).status, 404);

  await demo.json('/api/runtime/v1/audience', { mode: 'shared', seconds: 300 });
  assert.equal((await request(EMAIL_PATH + 'original', originalRequest)).status, 403);
  assert.equal((await request(EMAIL_PATH + 'acknowledge', { accountId, signalId: alertId })).status, 403);
  assert.equal((await request(EMAIL_PATH + 'signals')).status, 403);
  await demo.json('/api/runtime/v1/audience', { mode: 'solo', seconds: 300 });
  await manage('disconnect');
  assert.deepEqual((await api('signals')).signals, []);
  assert.deepEqual((await api('accounts')).accounts.map(row => row.id), [other.id]);
  assert.equal((await request(EMAIL_PATH + 'original', originalRequest)).status, 404);
  assert.ok(fixture.flags().every(message => message.flags.length === 0));
  assert.ok(fixture.commands.some(command => /EXAMINE/i.test(command)));
  for (const file of ['data.sqlite', 'data.sqlite-wal']) {
    const bytes = await readFile(join(demo.root, file));
    for (const marker of [fixture.credential.password, 'Northfield Workshop', 'Please confirm by 4 PM today']) {
      assert.equal(bytes.includes(marker), false, 'private synthetic mail and credentials stayed out of SQLite');
    }
  }
});

test('OAuth return requires a one-use callback cookie and stores only the verified synthetic grant', { timeout: 30_000 }, async t => {
  const demo = await startEmailSignalDemo({ oauth: true });
  t.after(demo.close);
  const started = await demo.request(EMAIL_PATH + 'oauth/start', { provider: 'gmail' });
  assert.equal(started.status, 200, await started.clone().text());
  const body = await started.json();
  assert.deepEqual(Object.keys(body), ['authorizationUrl']);
  const authorization = new URL(body.authorizationUrl);
  assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256');
  const state = authorization.searchParams.get('state');
  assert.ok(state);
  const callback = demo.base + EMAIL_PATH + 'oauth/callback?state=' + state +
    '&code=synthetic-code&session_state=synthetic-provider-state&iss=https%3A%2F%2Faccounts.google.com';
  const cookie = started.headers.get('set-cookie')!;
  assert.match(cookie, /HttpOnly; SameSite=Lax/);
  const cookieHeader = cookie.split(';')[0]!;
  assert.equal((await fetch(callback, { redirect: 'manual' })).status, 401);
  assert.equal((await fetch(callback.replace('accounts.google.com', 'example.test'),
    { headers: { cookie: cookieHeader }, redirect: 'manual' })).status, 401);
  const finished = await fetch(callback, { headers: { cookie: cookieHeader }, redirect: 'manual' });
  assert.equal(finished.status, 303, await finished.clone().text());
  assert.equal(finished.headers.get('location'), '/control/#settings-email');
  assert.equal((await fetch(callback, { headers: { cookie: cookieHeader }, redirect: 'manual' })).status, 401);
  const { accounts, providers } = await demo.json(EMAIL_PATH + 'accounts');
  assert.equal(providers.gmail, true);
  assert.equal(providers.outlook, false);
  assert.deepEqual(accounts.map(account => [account.provider, account.address, account.briefing, account.urgent]),
    [['gmail', 'gmail@example.test', false, false]]);
  const bytes = await readFile(join(demo.root, 'data.sqlite-wal'));
  for (const value of ['synthetic-refresh', 'synthetic-rotated-refresh', 'synthetic-code', 'gmail@example.test']) {
    assert.equal(bytes.includes(value), false);
  }
  await demo.removeCredentialVersion(accounts[0].id);
  const missing = (await demo.json(EMAIL_PATH + 'accounts')).accounts[0];
  assert.equal(missing.status, 'reconnect');
  assert.equal(missing.reconnectRequiresRemoval, true);
  const recover = await demo.request(EMAIL_PATH + 'oauth/start', { provider: 'gmail', accountId: missing.id });
  assert.equal(recover.status, 409);
  assert.deepEqual(await recover.json(), { code: 'email_oauth_remove_then_connect' });
});

test('a replacement generation fences old cards and a retried preview clears stale state without a live sync', { timeout: 30_000 }, async t => {
  const demo = await startEmailSignalDemo();
  t.after(demo.close);
  const api = (path: string, body?: unknown) => demo.json(EMAIL_PATH + path, body);
  const { testId } = await api('test', demo.fixture.credential);
  const { account: connected } = await api('connect', { testId });
  const accountId = connected.id;
  const accounts = async () => (await api('accounts')).accounts[0];
  const manage = async (action: string) => api('manage', { accountId, action, revision: (await accounts()).revision });
  const wait = async (expect: (account: { previewStatus: string; status: string; lastSyncAt: string | null; error: string | null }) => boolean) => {
    for (let i = 0; i < 40; i++) {
      const value = await accounts();
      if (expect(value)) return value;
      await delay(150);
    }
    throw Error('synthetic generation preview progress deadline');
  };
  await manage('preview');
  await wait(account => account.previewStatus === 'complete');
  await manage('enableBriefing');
  const previous = await wait(account => account.lastSyncAt !== null);
  const { signals } = await api('signals');
  assert.ok(signals[0]?.id);
  demo.fixture.state.generation++;
  demo.advance(16_000);
  await wait(account => account.status === 'stale');
  const old = await demo.request(EMAIL_PATH + 'original', { accountId, signalId: signals[0].id });
  assert.equal(old.status, 404);
  demo.fixture.state.interruptFetch = true;
  await manage('preview');
  await wait(account => account.error === 'retryable');
  demo.advance(3_000);
  const recovered = await wait(account => account.previewStatus === 'complete');
  assert.equal(recovered.error, null);
  assert.equal(recovered.status, 'connected');
  assert.equal(recovered.lastSyncAt, previous.lastSyncAt);
  assert.deepEqual((await api('signals')).signals, []);
});

test('partial mail without supported action has a private read path and no fabricated signal or deadline',
  { timeout:30000 },async t=>{
  const demo=await startEmailSignalDemo();t.after(demo.close);
  const {fixture}=demo;
  const text='Notes attached. '.repeat(360)+'The meeting starts at 4 PM today.';
  const received='2026-12-20T15:44:00.000Z';
  fixture.state.append(syntheticMail(8,received,text));
  const api=(path:string,body?:unknown)=>demo.json(EMAIL_PATH+path,body);
  const tested=await api('test',fixture.credential);
  const account=(await api('connect',{testId:tested.testId})).account;
  const accountId=account.id;
  await api('manage',{accountId,revision:account.revision,action:'preview'});
  let ready=false;
  for(let attempt=0;attempt<50;attempt++){
    if((await api('accounts')).accounts[0].previewStatus==='complete'){ready=true;break;}
    await delay(200);
  }
  assert.ok(ready);
  const review=await api('preview',{accountId});
  assert.equal(review.partial,2);assert.equal(review.review.length,1);
  const pending=review.review[0]!;
  assert.equal(pending.classification,'review');
  assert.equal(pending.coverage.action,undefined);
  assert.equal(pending.deadline,null);assert.equal(pending.alert,false);
  assert.ok(![...review.signals,...review.suppressed].some(r=>r.id===pending.id));
  assert.deepEqual((await api('signals')).signals,[]);
  const request={accountId,signalId:pending.id};
  const original=await api('original',request);
  assert.equal(original.text,text);
  assert.equal(original.actionRange,undefined);
  assert.equal((await demo.request(EMAIL_PATH+'original',{...request,scope:'other'})).status,404);
  fixture.state.replaceSource(8,syntheticMail(8,received,'Different original at the same identifier.').source);
  assert.equal((await demo.request(EMAIL_PATH+'original',request)).status,404);
  assert.ok(fixture.flags().every(message=>message.flags.length===0));
  assert.equal((await api('accounts')).accounts[0].urgent,false);
});
