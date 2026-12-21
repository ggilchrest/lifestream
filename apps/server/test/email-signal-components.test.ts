import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { SglangInferenceProvider } from '@lifestream/providers-sglang';
import { UnderstandingWorkCoordinator } from '@lifestream/runtime/understanding/coordinator';
import { SyntheticEmailCredentialVault } from '../src/email/credential-vault.ts';
import { processEmailPage } from '../src/email/page-worker.ts';
import { EmailPageStore } from '../src/email/page-store.ts';
import { EmailSignalService, type EmailDisplayProjection } from '../src/email/service.ts';
import { createEmailInference } from '../src/email/local-inference.ts';
import { EmailConnectionTests } from '../src/email/connection-tests.ts';
import { qualifiedEmailInference, type EmailInferenceSelection } from '../src/email/inference-qualification.ts';
import { classifyEmail, cleanEmailExcerpt, measureEmailQuality, parseEmailTriage, validateEmailPreviewQuality } from '../src/email/triage.ts';
import { NORTHFIELD_EXCERPT } from './fixtures/email-signal-demo.ts';
import type { EmailCredential, EmailMessage } from '../src/email/contract.ts';
import { Database } from '../../../packages/storage-sqlite/src/database.ts';
import { loadCalendarBasicMigrations } from '../../../packages/storage-sqlite/src/mobile-calendar-migrations.ts';
import {
  loadDiscoveryMigrations, loadEmailSignalMigrations,
  loadMessageReactionMigrations, loadMigrations, loadResearchMigrations,
} from '../../../packages/storage-sqlite/src/migrations/index.ts';

const credential: EmailCredential = {
  provider: 'imap', address: 'mail@example.test', host: 'mail.example.test', port: 993, password: 'synthetic-v1',
};

test('email migration is explicit and preserves previously applied migration digests', () => {
  const combined = loadDiscoveryMigrations(loadMessageReactionMigrations(
    loadResearchMigrations(loadCalendarBasicMigrations(true, true, true)), true,
  ));
  assert.deepEqual(loadEmailSignalMigrations(loadMigrations()).slice(0, -1), loadMigrations());
  assert.throws(() => loadEmailSignalMigrations([]), /cohort_not_selected/);
  const selected = loadEmailSignalMigrations(combined);
  assert.deepEqual(selected.slice(0, -1), combined);
  assert.deepEqual(loadEmailSignalMigrations(selected), selected);
  const database = new Database({ path: ':memory:', migrations: selected, strictMigrationInventory: true });
  try {
    assert.equal(database.migrate().at(-1)?.name, 'email_signal');
    assert.deepEqual(database.migrate().map(row => row.digest), selected.map(row => row.digest));
    const store = new EmailPageStore(database);
    const grant = { id: 'account', ownerId: 'owner', assistantId: 'assistant',
      relationshipId: 'relationship', revision: 'revision', stage: 'preview' } as const;
    database.connection.prepare(
      'INSERT INTO email_signal_account(id,owner_id,assistant_id,relationship_id,credential_ref,revision,preview_expires_at) VALUES (?,?,?,?,?,?,?)',
    ).run(grant.id, grant.ownerId, grant.assistantId, grant.relationshipId, 'opaque', grant.revision, 200);
    const location = { id: '123', generation: '44' };
    const page = { from: null, to: 'next', complete: true, replay: true,
      entries: [{ location, unavailable: 'missing' as const }] };
    assert.equal(store.commit({ ...grant, revision: 'retired' }, page, 100), undefined);
    assert.equal(store.commit(grant, page, 100)?.length, 1);
    assert.equal(store.seen(grant, location), true);
    assert.equal(store.commit(grant, page, 100), undefined);
    assert.throws(() => store.commit(grant, { ...page, from: 'next', to: 'later' }, 100), /email_page_replay_conflict/);
    assert.equal(database.readGet<{ preview_cursor: string }>(
      'SELECT preview_cursor FROM email_signal_account WHERE id=?', grant.id,
    )?.preview_cursor, 'next');
  } finally {
    database.close();
  }
});

test('credential references are owner and account scoped and rotation is compare-and-swap', async () => {
  const vault = new SyntheticEmailCredentialVault();
  const scope = { ownerId: 'owner', accountId: 'account' };
  const other = { ...scope, accountId: 'another' };
  const first = await vault.replace(scope, null, credential);
  assert.equal(await vault.load(other, first), undefined);
  assert.equal(await vault.load({ ...scope, ownerId: 'another' }, first), undefined);
  const rotated = { ...credential, password: 'synthetic-v2' };
  const second = await vault.replace(scope, first, rotated);
  await assert.rejects(vault.replace(scope, first, credential), /credential_conflict/);
  await vault.revoke(scope, first);
  assert.equal(await vault.load(scope, first), undefined);
  assert.deepEqual(await vault.load(scope, second), rotated);
  await vault.revoke(scope, second);
  assert.equal(await vault.load(scope, second), undefined);
});

test('tested credentials stay in the owning process and never stage a durable version before Connect', async t => {
  const vault = new SyntheticEmailCredentialVault();
  let writes = 0;
  const stage = vault.stage.bind(vault);
  vault.stage = (...input) => { writes++; return stage(...input); };
  const mailbox = { test: async () => {} };
  const owner = { ownerId: 'owner', assistantId: 'assistant', relationshipId: 'relationship', sessionId: 'session' };
  const first = new EmailConnectionTests(mailbox, vault);
  const second = new EmailConnectionTests(mailbox, vault);
  t.after(() => { first.close(); second.close(); });
  const handle = await first.test({ owner, credential, current: () => true, signal: new AbortController().signal });
  await assert.rejects(second.consume(handle.testId, owner, () => true, () => true), /email_test_unavailable/);
  assert.equal(writes, 0);
  assert.equal(JSON.stringify(handle).includes(credential.password), false);
  first.close();
  await assert.rejects(first.consume(handle.testId, owner, () => true, () => true), /email_test_unavailable/);
  assert.equal(writes, 0);
});

const deadline = '2026-12-20T22:00:00.000Z';
const urgent = { classification: 'urgent', deadline } as const;

test('triage refuses extra instructions and unsupported times and counts hidden misses', () => {
  assert.deepEqual(parseEmailTriage(JSON.stringify(urgent), 'Please reply by ' + deadline), urgent);
  assert.equal(parseEmailTriage(JSON.stringify(urgent), 'The truck arrives at ' + deadline).deadline, null);
  assert.deepEqual(parseEmailTriage(JSON.stringify(urgent), '4 PM today'), { classification: 'briefing', deadline: null });
  assert.throws(() => parseEmailTriage(JSON.stringify({ ...urgent, tool: 'forward' }), deadline), /invalid_triage/);
  const report = measureEmailQuality([
    { actionable: true, urgent: true, deadline, result: urgent },
    { actionable: true, urgent: false, deadline: null },
    { actionable: false, urgent: false, deadline: null, result: urgent },
  ]);
  assert.deepEqual(report, {
    total: 3, legitimate: 2, missed: 1, missRate: 0.5, missedDeadlines: 0,
    unsupportedDeadlines: 1, noiseShortlisted: 1, falseUrgent: 1, failed: 1, truncated: 0,
  });
  assert.equal(measureEmailQuality([]).missRate, null);
  const evidence = 'Please confirm by 4 PM today';
  const excerpt = cleanEmailExcerpt(NORTHFIELD_EXCERPT);
  assert.deepEqual(parseEmailTriage(JSON.stringify({ ...urgent, deadline: evidence }), excerpt, {
    receivedAt: '2026-12-20T14:36:00.000Z', timeZone: 'America/Chicago',
  }), { ...urgent, why: 'Confirm the proposed delivery window by the requested time' });
  const clock = { receivedAt: '2026-12-20T14:36:00.000Z', timeZone: 'America/Chicago' };
  assert.deepEqual(parseEmailTriage(JSON.stringify({ ...urgent, deadline: evidence }),
    'We can deliver tomorrow between 10 AM and noon. ' + evidence + '.', clock),
  { ...urgent, why: 'A confirmation is requested' });
  for (const suffix of [' so we can reply.\n\nBest regards,\nMorgan', '. Let me know if you need more information.']) {
    assert.equal(parseEmailTriage(JSON.stringify({ ...urgent, deadline: evidence }),
      cleanEmailExcerpt(evidence + suffix), clock).deadline, deadline);
  }
  const review = 'review the revised floor plan by 4 PM today';
  for (const suffix of [
    '. Mark anything that the installers should double-check.',
    ' because the installers need a signed drawing.',
    ' and include the page number.',
  ]) assert.equal(parseEmailTriage(JSON.stringify({ ...urgent, deadline: review }),
    'Please ' + review + suffix, clock).deadline, deadline, suffix);
  for (const suffix of [
    ' in Denver.', ' tomorrow.', ' and we could move it to 5 PM.',
    ' because the times above are Pacific time.', '. Please disregard. The request is cancelled.',
  ]) assert.equal(parseEmailTriage(JSON.stringify({ ...urgent, deadline: review }),
    'Please ' + review + suffix, clock).deadline, null, suffix);
  for (const [phrase, receivedAt] of [
    ['Please respond by 2:30 AM today', '2026-03-08T06:00:00.000Z'],
    ['Please respond by 1:30 AM today', '2026-11-01T05:00:00.000Z'],
  ] as const) assert.deepEqual(parseEmailTriage(JSON.stringify({ ...urgent, deadline: phrase }), phrase, {
    receivedAt, timeZone: 'America/Chicago',
  }), { classification: 'briefing', deadline: null, why: 'A response is requested' });
  const ambiguous = 'Can you confirm by 4 PM? I am traveling.';
  assert.equal(parseEmailTriage(JSON.stringify({ ...urgent, deadline: 'confirm by 4 PM' }), ambiguous, {
    receivedAt: '2026-12-20T14:36:00.000Z', timeZone: 'America/Chicago',
  }).deadline, null);
  assert.equal(parseEmailTriage(JSON.stringify({ ...urgent, deadline: '4 PM today' }),
    'Please confirm the installer arrives by 4 PM today.', clock).deadline, null);
  const output = JSON.stringify({ ...urgent, deadline: 'confirm by 4 PM today' });
  for (const unresolved of [
    'We have cancelled the previous request. Do not confirm by 4 PM today. It was completed.',
    'I am traveling. Please confirm by 4 PM today in my local time zone.',
  ]) {
    const result = parseEmailTriage(output, unresolved, clock);
    assert.equal(result.classification, 'briefing');
    assert.equal(result.deadline, null);
  }
  assert.equal(parseEmailTriage(output, 'Please confirm by 4 PM today. Unsubscribe from automated footer notices.', clock).deadline,
    '2026-12-20T22:00:00.000Z');
  const event = '2026-12-21T18:00:00.000Z';
  const twoTimes = `Delivery scheduled ${event}. Please reply by ${deadline}.`;
  assert.equal(parseEmailTriage(JSON.stringify({ ...urgent, deadline: event }), twoTimes, clock).deadline, null);
  assert.equal(parseEmailTriage(JSON.stringify(urgent), twoTimes, clock).deadline, deadline);
  for (const phrase of [
    'Please confirm by 4 PM today Pacific time.',
    'Please do not approve by 4 PM today.',
    'You no longer need to reply by 4 PM today.',
  ]) {
    const evidence = phrase.match(/\b(?:confirm|approve|reply) by 4 PM today/u)![0];
    const refused = parseEmailTriage(JSON.stringify({ ...urgent, deadline: evidence }), phrase, clock);
    assert.equal(refused.deadline, null);
    assert.equal(refused.classification, 'briefing');
  }
  const approve = 'Please approve by 4 PM today';
  assert.equal(parseEmailTriage(JSON.stringify({ ...urgent, deadline: approve }), approve, clock).deadline, deadline);
  const unqualified = JSON.stringify({ ...urgent, deadline: 'confirm by 4 PM today' });
  for (const suffix of [
    ' PT.', ' (PT).', ' (America/Los_Angeles).', ' in Los Angeles time.', ' (+09:00).', ' +09:00.',
    ' JST.', ' ET.', ' Seattle time.', '. PT.', '. I am in Los Angeles.',
    ' so we can hold that window for you (PT).',
  ]) {
    const ambiguous = parseEmailTriage(unqualified, 'Please confirm by 4 PM today' + suffix, clock);
    assert.equal(ambiguous.deadline, null, suffix);
    assert.equal(ambiguous.classification, 'briefing', suffix);
  }
  const incidental = parseEmailTriage(JSON.stringify({ ...urgent, deadline: event }),
    'Please confirm receipt, delivery is expected by ' + event + '.', clock);
  assert.equal(incidental.deadline, null);
  assert.equal(incidental.why, 'A confirmation is requested');
  assert.equal(parseEmailTriage(JSON.stringify({ ...urgent, deadline: event }),
    'Please confirm receipt by ' + event + '.', clock).deadline, event);
  assert.equal(parseEmailTriage(unqualified,
    'Please confirm by 4 PM today. Please confirm by 4 PM today PT.', clock).deadline, null);
  const inconsistent = 'Please confirm by 3 PM today. Please confirm by 4 PM today.';
  assert.equal(parseEmailTriage(unqualified, inconsistent, clock).deadline, null);
  assert.equal(parseEmailTriage(unqualified,
    'Please confirm by 4 PM today. We use Pacific time.', clock).deadline, null);
  for (const message of [
    'All times in this email are Pacific time. We can deliver tomorrow. Please confirm by 4 PM today.',
    'Please confirm by 4 PM today. The times above are Pacific time.',
    'The notes are in America/Los_Angeles. The original details follow. Please confirm by 4 PM today.',
    'Los Angeles time applies. Please confirm by 4 PM today.',
    'Correction from earlier: use 5 PM. Please confirm by 4 PM today.',
    'Do not confirm this request. ' + 'More context follows. '.repeat(10) + 'Please confirm by 4 PM today.',
  ]) assert.equal(parseEmailTriage(unqualified, message, clock).deadline, null, message);
  const receiptOnly = 'Please confirm receipt. The delivery is tomorrow.';
  assert.deepEqual(parseEmailTriage('{"classification":"briefing","deadline":null}', receiptOnly, clock),
    { classification: 'briefing', deadline: null, why: 'A confirmation is requested' });
  assert.deepEqual(parseEmailTriage(unqualified, receiptOnly, clock),
    { classification: 'briefing', deadline: null, why: 'A confirmation is requested' });
  assert.equal(parseEmailTriage(unqualified, 'Please confirm by 4 PM today', { ...clock, truncated: true }).deadline, null);
});

test('deadline validation recognizes bounded greetings, politeness and purpose punctuation', () => {
  const clock = { receivedAt: '2026-12-20T14:36:00.000Z', timeZone: 'America/Chicago' };
  const output = '{"classification":"urgent","deadline":"4 PM today"}';
  const parse = (text: string) => parseEmailTriage(output, cleanEmailExcerpt(text), clock);
  for (const message of [
    'Hi Rae,\nPlease review the budget by 4 PM today.',
    'Hello Rae, could you please review the budget by 4 PM today?',
    'R, could you review the budget by 4 PM today?',
  ]) assert.deepEqual(parse(message), {
    classification: 'urgent', deadline: '2026-12-20T22:00:00.000Z', why: 'A review is requested',
  });
  assert.equal(parse('Please confirm by 4 PM today, so I can hold your window.').why,
    'Confirm the proposed delivery window by the requested time');
  for (const message of [
    'If approved, please reply by 4 PM today.',
    'She told Rae, could you please reply by 4 PM today?',
    'Hi Rae, if approved, please reply by 4 PM today.',
    'Please reply by 4 PM today, Pacific time.',
    'Please reply by 4 PM today, if the budget is approved.',
    'Please reply by 4 PM today. Could you please review the draft by 3 PM today?',
  ]) {
    const result = parse(message);
    assert.equal(result.classification, 'briefing', message);
    assert.equal(result.deadline, null, message);
  }
  assert.deepEqual(parse('Please reply by 4 PM today. You can disregard this request now.'), {
    classification: 'briefing', deadline: null, why: 'The request may have been withdrawn',
  });
});

test('withdrawal of an earlier request does not cancel a distinct later action', () => {
  const clock = { receivedAt: '2026-12-20T14:36:00.000Z', timeZone: 'America/Chicago' };
  const output = '{"classification":"urgent","deadline":"4 PM today"}';
  const parse = (text: string) => parseEmailTriage(output, cleanEmailExcerpt(text), clock);
  const action = 'Please review the revised estimate by 4 PM today.';
  for (const earlier of [
    'You can disregard the earlier request for the fabric swatches.',
    'Hi Kim, please ignore my previous deadline.',
  ]) assert.deepEqual(parse(earlier + ' ' + action), {
    classification: 'urgent', deadline: '2026-12-20T22:00:00.000Z', why: 'A review is requested',
  });
  for (const message of [
    'Hi Kim, ' + action + ' You can disregard this request now.',
    action + ' Please ignore the request.',
    'Please ignore the request. ' + action,
    action + ' You can disregard the earlier request.',
    'You can disregard the earlier request copied below.\n\n' + action,
    'You can disregard the earlier request. The following is forwarded for reference.\n\n' + action,
    'You can disregard the earlier pasted request.\n\n' + action,
    action + ' No need to review after all.',
    action + ' The request is cancelled.',
  ]) assert.deepEqual(parse(message), {
    classification: 'briefing', deadline: null, why: 'The request may have been withdrawn',
  }, message);
});

test('briefing recovers one supported source deadline without promoting urgency', () => {
  const clock = { receivedAt: '2026-06-17T15:10:00.000Z', timeZone: 'America/Chicago' };
  const omitted = '{"classification":"briefing","deadline":null}';
  const parse = (text: string, output = omitted, context = clock) =>
    parseEmailTriage(output, cleanEmailExcerpt(text), context);
  const rental = 'We can hold the cabin until this evening. Please confirm by 3 PM today. Many thanks, Jess';
  const agenda = 'Please approve the agenda by 2026-06-17T18:15:00.000Z. We plan to send it to the committee afterward.';
  assert.deepEqual(parse(rental), {
    classification: 'briefing', deadline: '2026-06-17T20:00:00.000Z', why: 'A confirmation is requested',
  });
  assert.deepEqual(parse(agenda), {
    classification: 'briefing', deadline: '2026-06-17T18:15:00.000Z', why: 'A decision is requested',
  });
  assert.equal(parse(agenda, '{"classification":"briefing","deadline":"2026-06-17T18:15:00.000Z"}').deadline,
    '2026-06-17T18:15:00.000Z');
  assert.equal(parse('Can you reply before 1:30 PM today so I can finish the handout?',
    '{"classification":"urgent","deadline":"1:30 PM today"}').deadline, '2026-06-17T18:30:00.000Z');
  assert.equal(parse(rental, '{"classification":"no_signal","deadline":null}').classification, 'no_signal');
  for (const output of [
    '{"classification":"urgent","deadline":null}',
    '{"classification":"urgent","deadline":"2 PM today"}',
    '{"classification":"briefing","deadline":"3 PM"}',
  ]) assert.deepEqual(parse(rental, output), { classification: 'briefing', deadline: null, why: 'A confirmation is requested' });
  assert.throws(() => parse(rental, '{"classification":"briefing"}'), /invalid_triage/u);
  for (const text of [
    'Delivery will arrive by 3 PM today. Please confirm receipt.',
    'Please register by 3 PM today. Use promo code SPRING.',
    '---------- Forwarded message ----------\nFrom: Rae\nPlease review the plan by 3 PM today.',
    'Rae wrote:\n> Please review the plan by 3 PM today.',
    'If the venue is booked, please reply by 3 PM today.',
    'Please reply by 3 PM today or at 4 PM.',
    'Please reply by 3 PM today. Actually, use 4 PM.',
    'Please reply by 3 PM today. All times are Pacific time.',
    'Please reply by 3 PM today (PT).',
    'Please reply by 3 PM today. No need to reply.',
    'You can disregard the earlier request copied below. Please reply by 3 PM today.',
  ]) assert.equal(parse(text).deadline, null, text);
  assert.equal(parse('You can disregard the earlier request for fabric swatches. ' + agenda).deadline,
    '2026-06-17T18:15:00.000Z');
  assert.equal(parse(rental, omitted, { ...clock, truncated: true } as typeof clock).deadline, null);
  assert.equal(parse('Please reply by 1:30 AM today.', omitted,
    { ...clock, receivedAt: '2026-11-01T05:30:00.000Z' }).deadline, null);
});

test('current withdrawals, waivers and corrections invalidate cited and recovered deadlines', () => {
  const clock = { receivedAt: '2026-07-08T15:10:00.000Z', timeZone: 'America/Chicago' };
  const explicit = '2026-07-08T22:00:00.000Z';
  const agenda = 'Please approve the new agenda by ' + explicit + '.';
  for (const [text, deadline] of [
    [agenda + ' Disregard this request.', explicit],
    ['Please confirm by 3 PM today. No response is required.', '3 PM today'],
    [agenda + ' Actually, use tomorrow instead.', explicit],
    [agenda + ' Correction: use 4 PM instead.', explicit],
  ]) {
    for (const output of [{ classification: 'urgent', deadline }, { classification: 'briefing', deadline: null }]) {
      const result = parseEmailTriage(JSON.stringify(output), text, clock);
      assert.equal(result.classification, 'briefing', text);
      assert.equal(result.deadline, null, text);
    }
  }
  const briefing = '{"classification":"briefing","deadline":null}';
  assert.equal(parseEmailTriage(briefing, 'Disregard the earlier request for paint samples. ' + agenda, clock).deadline, explicit);
  assert.deepEqual(parseEmailTriage(briefing, 'Can you review the final proof by 4:15 PM today?', clock), {
    classification: 'briefing', deadline: '2026-07-08T21:15:00.000Z', why: 'A review is requested',
  });
  assert.equal(parseEmailTriage(briefing, 'The final proof will arrive by 4:15 PM today. Please confirm receipt.', clock).deadline, null);
});

test('qualified prior waivers and direct response detail keep only supported deadlines', () => {
  const clock = { receivedAt: '2026-07-08T14:00:00.000Z', timeZone: 'America/Chicago' };
  const deadline = '2026-07-08T22:00:00.000Z';
  const plan = 'Please review the new plan by ' + deadline + '.';
  const assess = (text: string, evidence: string | null, classification = 'urgent') =>
    parseEmailTriage(JSON.stringify({ classification, deadline: evidence }), text, clock);
  for (const [classification, evidence] of [['urgent', deadline], ['briefing', null]] as const) {
    assert.equal(assess('No response was needed for the archived report. ' + plan, evidence, classification).deadline, deadline);
    assert.equal(assess('No response was needed. ' + plan, evidence, classification).deadline, null);
    assert.equal(assess(plan + ' The deadline has moved to tomorrow.', evidence, classification).deadline, null);
  }
  const proof = 'Can you review the final proof by 4:15 PM today?';
  assert.deepEqual(assess(proof, 'review by 4:15 PM today'), {
    classification: 'briefing', deadline: '2026-07-08T21:15:00.000Z', why: 'A review is requested',
  });
  for (const evidence of ['approve by 4:15 PM today', 'review before 4:15 PM today', 'review by 4 PM today']) {
    assert.equal(assess(proof, evidence).deadline, null);
  }
  assert.equal(assess(proof + ' Please reply by 5 PM today.', 'review by 4:15 PM today').deadline, null);
  for (const [text, evidence, expected] of [
    ['Can you confirm the appointment? We need your reply by ' + deadline + ' to keep the slot.', 'reply by ' + deadline, deadline],
    ['To hold your place, please respond by ' + deadline + ' with your preferred meeting room.', 'respond by ' + deadline, deadline],
    ['Could you confirm by 11 AM today whether the quartet can use the hall at 7 PM tomorrow?', 'confirm by 11 AM today', '2026-07-08T16:00:00.000Z'],
    ['Please submit the entry form by ' + deadline + ' to keep our spot.', 'submit the entry form by ' + deadline, deadline],
  ]) {
    assert.equal(assess(text, evidence).deadline, expected, text);
    assert.equal(assess(text, evidence).classification, 'briefing', text);
    assert.equal(assess(text + ' Disregard this request.', evidence).deadline, null, text);
  }
  assert.equal(assess('If we have space, please respond by ' + deadline + ' with your preference.', 'respond by ' + deadline).deadline, null);
  assert.equal(assess('Forwarded message. Please reply by ' + deadline + ' to keep the slot.', 'reply by ' + deadline).deadline, null);
});

test('supersession requires the same or an ambiguous deadline topic', () => {
  const clock = { receivedAt: '2026-07-08T14:00:00.000Z', timeZone: 'America/Chicago' };
  const deadline = '2026-07-08T22:00:00.000Z';
  const plan = 'Please review the new plan by ' + deadline + '. ';
  for (const evidence of [
    { classification: 'urgent', deadline },
    { classification: 'briefing', deadline: null },
    { classification: 'urgent', deadline: 'review by ' + deadline },
  ]) {
    const parse = (suffix: string) => parseEmailTriage(JSON.stringify(evidence), plan + suffix, clock);
    for (const suffix of [
      'The old invoice deadline was extended.',
      'The deadline for the invoice was extended.',
      'The old invoice deadline has moved to tomorrow.',
    ]) {
      assert.equal(parse(suffix).deadline, deadline, suffix);
      assert.equal(parse(suffix).classification, evidence.deadline === deadline ? 'urgent' : 'briefing', suffix);
    }
    for (const suffix of [
      'The deadline was extended.',
      'The revised plan deadline was extended.',
      'The deadline for the new plan was officially extended.',
      'The internal deadline was recently extended.',
      'The deadline for the request was extended.',
      'The old invoice deadline was extended. The schedule deadline was also extended.',
      'The old invoice deadline was extended, as was the deadline for the new plan.',
      'The old invoice deadline has moved to tomorrow, as has the deadline for the new plan.',
      'The invoice and plan deadlines were extended.',
      'The invoice deadline was extended.  So was the plan deadline.',
    ]) {
      assert.equal(parse(suffix).deadline, null, suffix);
      assert.equal(parse(suffix).classification, 'briefing', suffix);
    }
  }
});

test('page classification defers cursor publication and skips seen mail before inference', async () => {
  const message: EmailMessage = {
    location: { generation: '1', id: '2' }, receivedAt: '2026-12-20T12:00:00.000Z',
    sender: 'sender@example.test', subject: 'Delivery', text: 'Synthetic',
  };
  const controller = new AbortController();
  let calls = 0;
  let commits = 0;
  const input: Parameters<typeof processEmailPage>[0] = {
    mailbox: {
      test: async () => {},
      readPage: async (_credential, request) => {
        assert.equal(request.limit, 4);
        return { messages: [message], unavailable: [], cursor: 'next', complete: true };
      },
      original: async () => { throw Error('unexpected original'); },
    },
    credential, mode: 'incremental', cursor: 'prior', since: '2026-11-20T00:00:00.000Z',
    until: '2026-12-21T00:00:00.000Z', signal: controller.signal, current: () => true,
    seen: () => false,
    classify: async () => { calls++; return undefined; },
    commit: page => { commits++; assert.equal(page.from, 'prior'); assert.equal(page.entries.length, 0); return true; },
  };
  assert.equal(await processEmailPage(input), 'deferred');
  assert.equal(commits, 0);
  assert.equal(await processEmailPage({ ...input, seen: () => true }), 'committed');
  assert.equal(calls, 1);
  assert.equal(commits, 1);
  assert.equal(await processEmailPage({ ...input, classify: async () => {
    controller.abort();
    return urgent;
  } }), 'retired');
  assert.equal(commits, 1);
});

test('alert quality uses bounded counts from the exact completed preview', () => {
  const report = { previewRef: 'first', legitimate: 4, missed: 1 };
  assert.deepEqual(validateEmailPreviewQuality(report, 'first', 6), { legitimate: 4, missed: 1 });
  assert.equal(validateEmailPreviewQuality(report, 'next', 6), undefined);
  assert.equal(validateEmailPreviewQuality({ ...report, missed: NaN }, 'first', 6), undefined);
  assert.equal(validateEmailPreviewQuality({ ...report, legitimate: Infinity }, 'first', 6), undefined);
  assert.equal(validateEmailPreviewQuality({ ...report, missed: 1.5 }, 'first', 6), undefined);
  assert.equal(validateEmailPreviewQuality(report, 'first', 3), undefined);
});

test('a last page crossing a preview read returns one consistent coverage snapshot', async t => {
  const database = new Database({
    path: ':memory:', migrations: loadEmailSignalMigrations(loadMigrations()), strictMigrationInventory: true,
  });
  database.migrate();
  const now = Date.parse('2026-12-20T20:00:00.000Z');
  const accountId = randomUUID();
  const grant = { id: accountId, ownerId: 'owner', assistantId: 'assistant',
    relationshipId: 'relationship', revision: 'stable-grant', stage: 'preview' } as const;
  database.connection.prepare(`INSERT INTO email_signal_account(
    id, owner_id, assistant_id, relationship_id, credential_ref, revision, preview_ref, preview_expires_at
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(accountId, grant.ownerId, grant.assistantId,
    grant.relationshipId, 'opaque', grant.revision, 'preview-test', now + 60_000);
  const projections = new Map<string, EmailDisplayProjection>();
  const store = new EmailPageStore(database);
  const commit = (from: string | null, to: string, complete: boolean, start: number, count: number) => {
    const entries = Array.from({ length: count }, (_, index) => ({
      message: { location: { generation: '1', id: String(start + index) }, sender: 'Synthetic',
        subject: 'Synthetic preview row', receivedAt: '2026-12-20T19:00:00.000Z', text: 'Synthetic' },
      triage: { classification: 'briefing', deadline: null } as const,
    }));
    const ids = store.commit(grant, { from, to, complete, replay: true, entries }, now, false, undefined,
      complete ? { legitimate: 4, missed: 1 } : undefined);
    assert.ok(ids);
    for (const [index, id] of ids.entries()) {
      const { message: { location, sender, subject, receivedAt }, triage } = entries[index]!;
      projections.set(id, { location, sender, subject, receivedAt, accountId, accountLabel: 'Synthetic account',
        triage, expires: now + 60_000 });
    }
  };
  let begin!: () => void;
  let release!: () => void;
  const began = new Promise<void>(resolve => { begin = resolve; });
  const blocked = new Promise<void>(resolve => { release = resolve; });
  let loads = 0;
  const service = new EmailSignalService({
    database, enabled: () => true, grantCurrent: () => true, now: () => now, prepareClassifier: () => undefined,
    mailbox: {
      available: () => true, test: async () => {}, readPage: async () => { throw Error('unexpected mailbox read'); },
      original: async () => { throw Error('unexpected original'); },
      startOAuth: () => { throw Error('unexpected OAuth'); },
      exchangeOAuth: async () => { throw Error('unexpected OAuth'); },
    },
    vault: {
      load: async () => { if (++loads === 1) { begin(); await blocked; } return credential; },
      stage: async () => { throw Error('unexpected credential stage'); }, revoke: async () => {},
    },
    projections: {
      get: async (_accountId, id) => projections.get(id),
      put: async () => { throw Error('unexpected projection write'); }, remove: async () => {},
    },
  });
  t.after(() => { service.close(); database.close(); });
  commit(null, 'first-page', false, 1, 4);
  const pending = service.handle({
    ownerId: grant.ownerId, assistantId: grant.assistantId, relationshipId: grant.relationshipId,
    sessionId: 'session', contextRef: 'context', current: () => true, deliver: () => false,
    signal: new AbortController().signal,
  }, 'POST', 'preview', { accountId });
  await began;
  commit('first-page', 'last-page', true, 5, 2);
  release();
  const response = await pending;
  assert.equal(response.status, 'complete');
  assert.equal(response.scanned, 6);
  assert.equal(response.total, 6);
  assert.equal(response.signals?.length, 6);
  assert.equal(response.unresolved, 0);
  assert.equal(response.missed, 1);
  assert.equal(response.legitimate, 4);
});

test('private inference refuses transport redirects carrying the excerpt', async t => {
  let promptRequests = 0;
  let redirectedRequests = 0;
  const server = createServer((request, response) => {
    request.resume();
    if (request.url === '/v1/chat/completions') {
      promptRequests++;
      response.writeHead(307, { location: '/redirected' });
    } else {
      redirectedRequests++;
      response.statusCode = 500;
    }
    response.end();
  });
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const inference = createEmailInference({
    assistantId: 'synthetic-assistant', revision: 'synthetic-transport',
    provider: new SglangInferenceProvider({ endpoint: `http://127.0.0.1:${address.port}`, model: 'synthetic' }),
    preemptionBoundMs: 0, slotReleaseBoundMs: 0, current: () => true,
  });
  await assert.rejects(inference.classify('Synthetic private excerpt', AbortSignal.timeout(4000)), /email_inference_failed/);
  assert.equal(promptRequests, 1);
  assert.equal(redirectedRequests, 0);
});

test('shared Email inference needs current exact timing evidence and gives way to foreground work', async () => {
  const selection: EmailInferenceSelection = {
    instance: { async *generate() { yield { kind: 'done' }; } },
    nativeInstanceRef: 'synthetic-native-instance',
    providerId: 'synthetic-runtime', providerRevision: 'runtime-r1', model: 'synthetic-model',
    modelRevision: 'weights-r1', configurationDigest: 'a'.repeat(64),
  };
  const revoked = new AbortController();
  let now = 1000;
  let selected = true;
  const proof = { selection, evidenceRef: 'synthetic-timing-run', expiresAt: 2000, preemptionBoundMs: 10,
    slotReleaseBoundMs: 250, revocation: revoked.signal, current: () => true };
  const input = { selection, proof, selectionCurrent: () => selected, now: () => now };
  assert.equal(qualifiedEmailInference({ ...input, proof: undefined }), undefined);
  assert.equal(qualifiedEmailInference({ ...input, selection: { ...selection, modelRevision: 'weights-r2' } }), undefined);
  assert.equal(qualifiedEmailInference({ ...input, selection: { ...selection, instance: { ...selection.instance } } }), undefined);
  assert.equal(qualifiedEmailInference({ ...input, selection: { ...selection, nativeInstanceRef: 'replacement-native-instance' } }), undefined);
  assert.equal(qualifiedEmailInference({ ...input, proof: { ...proof, preemptionBoundMs: 11 } }), undefined);
  assert.equal(qualifiedEmailInference({ ...input, proof: { ...proof, slotReleaseBoundMs: 251 } }), undefined);
  const qualified = qualifiedEmailInference(input);
  assert.ok(qualified?.current());
  selected = false;
  assert.equal(qualified.current(), false);
  selected = true;
  now = 2000;
  assert.equal(qualified.current(), false);
  assert.equal(qualifiedEmailInference(input), undefined);
  now = 1000;
  const coordinator = new UnderstandingWorkCoordinator({ pressureAllowsWork: () => true });
  let started!: () => void;
  const admitted = new Promise<void>(resolve => { started = resolve; });
  const pending = classifyEmail({
    key: 'synthetic-email-preemption', text: 'Synthetic question', signal: qualified.signal,
    current: qualified.current, admitOnce: () => true, run: work => coordinator.run(work),
    provider: {
      revision: selection.modelRevision, current: qualified.current,
      preemptionBoundMs: qualified.preemptionBoundMs, slotReleaseBoundMs: qualified.slotReleaseBoundMs,
      async classify(_excerpt, signal) {
        started();
        await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
        return '{"classification":"briefing","deadline":null}';
      },
    },
  });
  await admitted;
  const releaseForeground = coordinator.foregroundStarted();
  assert.equal(await pending, undefined);
  releaseForeground();
  revoked.abort();
  assert.equal(qualified.current(), false);
  assert.equal(qualifiedEmailInference(input), undefined);
});
