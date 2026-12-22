// Authenticated HTTP on a disposable local host, real SQLite and fixture inference.
import assert from 'node:assert/strict';
import {randomBytes, randomUUID} from 'node:crypto';
import {mkdtempSync, realpathSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test, type TestContext} from 'node:test';
import {unifiedDesktopContractPin} from '@lifestream/contracts/unified-desktop-contracts';
import {Database, AssistantProfileRepository} from '@lifestream/storage-sqlite';
import {createLifestreamServer} from '../dist/index.js';
import {loadProfile} from '../dist/config/loader.js';
import {LocalAuthentication} from '../dist/auth/local-auth.js';

const secret = () => 'synthetic-' + randomBytes(24).toString('hex');
const accounts = '/api/auth/v1/accounts', permissions = '/api/auth/v1/permissions';
const assistants = '/api/admin/v1/assistants', startup = '/api/runtime/v1/daily-startup';
const history = '/api/runtime/v1/conversations', producerPin = unifiedDesktopContractPin('conversation-history');
const command = (operation: string, payload: Record<string, unknown>) => ({producerPin, request: {
  schemaVersion: '1.0.0', operation, operationId: randomUUID(), ...(operation === 'create' ? {idempotencyKey: randomUUID()} : {}), payload
}});

function temp(t: TestContext) {
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'daily-access-'));
  const old = process.umask(0o077);
  t.after(() => {process.umask(old); rmSync(root, {recursive: true, force: true});});
  return root;
}

async function json(response: Response, status = 200) {
  assert.equal(response.status, status, response.status === status ? undefined : await response.text());
  return response.json();
}

async function fixture(t: TestContext) {
  const root = temp(t), installerToken = secret();
  const config = loadProfile('test');
  config.authority.authentication = 'local-password';
  config.storage = {databasePath: join(root, 'test.sqlite'), artifactDirectory: join(root, 'artifacts')};
  let now = Date.now();
  const app = createLifestreamServer({config, localAuth: {stateDirectory: join(root, 'auth'), installerToken, now: () => now}});
  await app.start();
  t.after(() => app.shutdown());
  const base = 'http://127.0.0.1:' + app.address().port;
  const request = (path: string, body?: unknown, extra: Record<string, string> = {}) => fetch(base + path, {
    method: body === undefined ? 'GET' : 'POST', signal: AbortSignal.timeout(10000),
    headers: {origin: base, 'content-type': 'application/json', ...extra},
    ...(body === undefined ? {} : {body: JSON.stringify(body)})
  });
  async function login(username: string, password: string, setup = false) {
    const response = setup ? await request('/api/auth/v1/setup', {username, password, installerToken})
      : await request('/api/auth/v1/sign-in', {username, password});
    const {session} = await json(response, setup ? 201 : 200);
    const cookie = response.headers.get('set-cookie')!.split(';')[0]!;
    const {contextRef} = await json(await request('/api/auth/v1/user-context', undefined, {cookie}));
    const call = (path: string, body?: unknown) => request(path, body, {
      cookie, 'x-lifestream-csrf': session.csrfToken, 'x-lifestream-user-context': contextRef
    });
    const {revision} = await json(await call('/api/runtime/v1/session-context', {
      expectedRevision: 0, mode: 'text', audienceScope: 'authenticatedSession', endpointClass: 'desktopCompanion', bindingKey: randomUUID()
    }));
    return {call, revision, principalId: session.principalId};
  }
  const owner = await login('test-owner', secret(), true);
  async function createAssistant(active = true) {
    const {assistantId, profile} = await json(await owner.call(assistants, {displayName: 'Synthetic Assistant'}), 201);
    if (active) await json(await owner.call(assistants + '/' + assistantId + '/activate', {profileId: profile.profileId, expectedActiveRevision: null}));
    return assistantId;
  }
  return {owner, login, createAssistant, advance: () => {now += 31 * 60_000;}};
}

test('combined account creation gives only personal Daily chat access to one active Assistant', async t => {
  const {owner, login, createAssistant, advance} = await fixture(t);
  const draft = await createAssistant(false), assistantId = await createAssistant(), other = await createAssistant();
  const password = secret(), username = 'new-member';
  for (const invalid of [null, '', draft, randomUUID(), false]) {
    assert.equal((await owner.call(accounts, {username, password, assistantId: invalid})).status, 422);
  }
  assert.equal((await owner.call(accounts, {username, password, assistantId, administer: true})).status, 422);
  assert.equal((await json(await owner.call(accounts))).accounts.length, 1);
  const member = await json(await owner.call(accounts, {username, password, assistantId}), 201);
  assert.deepEqual(member.assistantPermissions, [assistantId]);
  assert.equal(member.owner, false);
  assert.equal((await owner.call(accounts, {username, password, assistantId: other})).status, 409);
  const {call, revision, principalId} = await login(username, password);
  assert.equal(member.principalId, principalId);
  assert.equal((await call(accounts)).status, 403);
  assert.equal((await call(accounts, {username: 'intruder', password: secret(), assistantId})).status, 403);
  assert.equal((await call(permissions, {principalId, assistantId, access: 'admin'})).status, 403);
  assert.equal((await call(assistants + '/' + assistantId)).status, 403);
  assert.equal((await call(assistants + '/' + assistantId + '/revisions', {displayName: 'Denied'})).status, 403);
  assert.equal((await call('/api/authority/v1/assistants/' + assistantId + '/grants', {scope: ['synthetic.echo']})).status, 403);

  const daily = await json(await call(startup));
  assert.equal(daily.selection.status, 'singleActiveAssistant');
  assert.equal(daily.assistant.assistantId, assistantId);
  assert.deepEqual(daily.relationships, []);
  const choices = await json(await call('/api/runtime/v1/daily-context'));
  assert.deepEqual(choices.assistants.map((row: {assistantId: string}) => row.assistantId), [assistantId]);
  const create = command('create', {assistantId, title: 'New chat'});
  const foreign = (await json(await owner.call(history, create))).result;
  assert.equal((await call(history, command('page', {conversationId: foreign.conversationId, direction: 'older', pageSize: 10}))).status, 404);
  assert.equal((await call(history, command('create', {assistantId: other, title: 'Other'}))).status, 403);
  const {conversationId} = (await json(await call(history, command('create', {assistantId, title: 'My chat'})))).result;
  await json(await call(history + '/select', {producerPin, assistantId, conversationId, expectedSessionRevision: revision}));
  assert.equal((await json(await call(startup))).session.selectedConversation.conversationId, conversationId);
  const send = (extra = {}) => call('/api/runtime/v1/messages', {assistantId, conversationId, userInput: 'Synthetic hello', ...extra});
  assert.equal((await send({inspect: true})).status, 403);
  assert.equal((await send({fullPromptPreview: true})).status, 403);
  const reply = await send();
  assert.equal(reply.status, 200);
  assert.match(await reply.text(), /event: interaction.completed/);
  const page = await json(await call(history, command('page', {conversationId, direction: 'older', pageSize: 10})));
  assert.equal(page.result.entries.length, 2);
  assert.ok(page.result.entries.every((row: {actorId:string; effectiveUserId:string}) => row.actorId === principalId && row.effectiveUserId === principalId));
  await json(await owner.call(permissions, {principalId, assistantId, access: 'none'}));
  assert.equal((await json(await call(startup))).assistant, null);
  assert.equal((await send()).status, 403);
  await json(await owner.call(permissions, {principalId, assistantId, access: 'use'}));
  advance();
  assert.equal((await owner.call(accounts)).status, 403);
  assert.match(await (await send()).text(), /event: interaction.completed/);
});

test('access changes preserve legacy grants and keep revocation distinct from conversation access', async t => {
  const {owner, createAssistant, login} = await fixture(t);
  const assistantId = await createAssistant(), username = 'old-member', password = secret();
  const {principalId, assistantPermissions} = await json(await owner.call(accounts, {username, password}), 201);
  assert.deepEqual(assistantPermissions, []);
  const {call} = await login(username, password);
  const list = async () => (await json(await owner.call(accounts))).accounts.find((account: {principalId:string}) => account.principalId === principalId);
  const change = (body: unknown) => owner.call(permissions, {assistantId, principalId, ...body as object});
  assert.equal((await json(await call(startup))).assistant, null);
  for (const body of [{}, {access: true}, {administer: 1}, {access: 'owner'}, {access: 'admin', administer: false}]) {
    assert.equal((await change(body)).status, 422);
  }
  for (const body of [{administer: true}, {access: 'admin'}]) {
    await json(await change(body));
    assert.equal((await call(assistants + '/' + assistantId)).status, 200);
    assert.deepEqual((await list()).administeredAssistantIds, [assistantId]);
    await json(await change({access: 'use'}));
    assert.equal((await call(assistants + '/' + assistantId)).status, 403);
    const member = await list();
    assert.deepEqual(member.assistantIds, [assistantId]);
    assert.deepEqual(member.administeredAssistantIds, []);
    assert.equal(member.systemAdministrator, false);
    await json(await change({administer: false}));
    assert.deepEqual((await list()).assistantIds, []);
    assert.equal((await json(await call(startup))).assistant, null);
  }
});

test('a failed grant rolls back account creation and cannot resurrect a partial account on restart', async t => {
  const root = temp(t), database = new Database({path: join(root, 'db.sqlite')});
  database.migrate();
  t.after(() => database.close());
  const origin = 'http://127.0.0.1:31415', options = {stateDirectory: join(root, 'auth'), installerToken: secret()};
  const auth = new LocalAuthentication(database, options);
  const {session} = await auth.setup('owner', secret(), options.installerToken, origin);
  const actor = auth.context(session.token, origin)!, assistantId = randomUUID(), password = secret();
  new AssistantProfileRepository(database).create({
    schemaVersion: '2.0.0', assistantId, profileId: randomUUID(), revision: 1, status: 'active',
    createdBy: actor.principalId, createdAt: new Date().toISOString()
  });
  database.exec(`CREATE TEMP TRIGGER fail_grant BEFORE INSERT ON local_assistant_conversation_permissions
    BEGIN SELECT RAISE(ABORT, 'fixture grant interrupted'); END;`);
  await assert.rejects(auth.provision(actor, 'member', password, assistantId), /fixture grant interrupted/);
  assert.equal(auth.accounts(actor).length, 1);
  database.exec('DROP TRIGGER fail_grant');
  const reopened = new LocalAuthentication(database, options);
  assert.equal(reopened.accounts(actor).length, 1);
  const {principalId} = await reopened.provision(actor, 'member', password, assistantId);
  const resume = new LocalAuthentication(database, options);
  const member = await resume.signIn('member', password, '', origin, 'loopback');
  const context = resume.context(member.token, origin)!;
  assert.equal(resume.hasConversationGrant(context, assistantId), true);
  assert.equal(resume.canAdminister(context, assistantId), false);
  resume.permission(actor, principalId, assistantId, false);
  const revoked = new LocalAuthentication(database, options);
  assert.equal(revoked.hasConversationGrant(context, assistantId), false);
});

test('new passwords and sign-in count Unicode characters consistently at both limits', async t => {
  const {owner, login} = await fixture(t);
  for (const [length, code] of [[11, 'password_too_short'], [1025, 'password_too_long']] as const) {
    const response = await json(await owner.call(accounts, {username:'invalid', password:'🎵'.repeat(length)}), 422);
    assert.equal(response.code ?? response.error.code, code);
  }
  for (const length of [12,1024]) {
    const username = 'valid-' + length, password = '🎵'.repeat(length);
    const {principalId} = await json(await owner.call(accounts, {username,password}),201);
    assert.equal((await login(username,password)).principalId, principalId);
  }
});
