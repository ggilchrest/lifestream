import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadProfile } from '../src/config/loader.ts';
import { createLifestreamServer } from '../src/index.ts';

for(const explicitCalendar of [false,true])test(`${explicitCalendar?'explicit Calendar consent':'public default'}: saved list across authenticated chat sessions and revision-bound A2UI actions`, async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'ls-chat-list-')),
    config = loadProfile('test');
  config.storage = { databasePath: join(root, 'db.sqlite'), artifactDirectory: join(root, 'artifacts') };
  config.authority.authentication = 'local-password';
  const installerToken = randomUUID(),
    password = randomUUID();
  const app = createLifestreamServer({...(explicitCalendar?{personalLists:true,mobileSchemaPlan:"calendar-consent/1" as const}:{}),
    config,
    localAuth: { stateDirectory: join(root, 'auth'), installerToken },
  });
  await app.start();
  const ids=app.health.migrations.ids.filter(id=>id>77);assert.deepEqual(ids,explicitCalendar?[84,86,87,89,90,91,92,93,94,95]:[91,92,94,95]);
  assert.deepEqual(app.health.migrations.expectedIds,app.health.migrations.ids);
  t.after(async () => {
    await app.shutdown();
    await rm(root, { recursive: true, force: true });
  });
  const base = 'http://127.0.0.1:' + app.address().port;
  const headers: Record<string, string> = { origin: base, 'content-type': 'application/json' };
  const post = (path: string, body: unknown) =>
    fetch(base + path, { method: 'POST', headers, body: JSON.stringify(body) });
  async function login(setup: boolean) {
    const r = await post('/api/auth/v1/' + (setup ? 'setup' : 'sign-in'), {
      username: 'owner',
      password,
      ...(setup ? { installerToken } : {}),
    });
    assert.ok(r.ok, 'login ' + r.status);
    headers.cookie = r.headers.get('set-cookie')!.split(';')[0]!;
    headers['x-lifestream-csrf'] = ((await r.json()) as any).session.csrfToken;
    assert.ok(
      (
        await post('/api/runtime/v1/session-context', {
          expectedRevision: 0,
          mode: 'text',
          audienceScope: 'authenticatedSession',
        })
      ).ok,
    );
  }
  await login(true);
  const assistant = (await (
    await post('/api/admin/v1/assistants', { displayName: 'Synthetic Assistant' })
  ).json()) as any;
  const chat = (userInput: string, extra: object = {}) =>
    post('/api/runtime/v1/messages', {
      assistantId: assistant.assistantId,
      userInput,
      requestId: randomUUID(),
      timeZone: 'America/Chicago',
      ...extra,
    });
  const added = await chat('Add wood glue to my shopping list');
  assert.equal(added.status, 200, await added.clone().text());
  const wire = await added.text(),
    payload = JSON.parse(wire.match(/event: message.surface\ndata: (.*)/)![1]!);
  const control = payload.messages[0].surfaceUpdate.components.find((x: any) => x.component.Button)
    .component.Button;
  const target = control.action.context[0].value.literalString,
    itemRevision = control.action.context[1].value.literalNumber;
  const listSurfaceId=payload.messages[1].beginRendering.surfaceId;
  const stored=()=>app.database.connection.prepare('SELECT revision,done FROM personal_list_items WHERE id=?').get(target)!;
  assert.equal((await chat('done ' + target, { executionMode: 'replay' })).status, 403);
  for(const [command,fields] of [
    ['done '+target,{itemRevision,listSurfaceId:randomUUID()}],
    ['reopen '+target,{itemRevision,listSurfaceId}],
    ['done '+target,{itemRevision:2,listSurfaceId}],
    ['done wood glue',{itemRevision,listSurfaceId}],
    ['Add hinges to my shopping list',{listSurfaceId}],
    ['done '+target,{listSurfaceId}],
  ] as const) assert.equal((await chat(command,fields)).status,409);
  assert.equal(stored().revision,1);
  const extract=async(r:Response)=>{
    const raw=await r.text();assert.equal(r.status,200,raw);
    return JSON.parse(raw.match(/event: message.surface\ndata: (.*)/)![1]!);
  };
  const form=await extract(await chat('Remind me to read a book'));
  const submit={listSurfaceId:form.messages[1].beginRendering.surfaceId,requestId:randomUUID()};
  const schedule='Remind me to read a book next time I am in the shop';
  assert.equal((await chat('Remind me to change plans next time I am in the shop',submit)).status,409);
  assert.equal((await chat(schedule,{...submit,refreshListSurface:true})).status,409);
  const size=()=>app.database.connection.prepare("SELECT count(*) AS n FROM personal_list_items WHERE list='reminders'").get()!.n;
  assert.equal(size(),0);
  await (await chat(schedule,submit)).body?.cancel();
  const reread=await chat(schedule,{...submit,refreshListSurface:true});
  assert.equal(reread.status,200);
  assert.match(await reread.text(),/read a book/);
  await extract(await chat(schedule,submit));
  assert.equal((await chat(schedule,{listSurfaceId:submit.listSurfaceId})).status,409);
  assert.equal(size(),1);
  const second=await extract(await chat('Show my shopping list'));
  const other={listSurfaceId:second.messages[1].beginRendering.surfaceId,itemRevision,requestId:randomUUID()};
  const old={listSurfaceId,itemRevision,requestId:randomUUID()};
  const finish='done '+target;
  const changed=await extract(await chat(finish,other));
  const fresh=changed.messages[1].beginRendering.surfaceId;
  assert.equal(stored().revision,2);
  assert.equal((await chat(finish,old)).status,409);
  const repaired=await extract(await chat(finish,{...old,refreshListSurface:true}));
  assert.match(JSON.stringify(repaired),/Reopen/);
  assert.equal(stored().revision,2);
  assert.equal((await chat('reopen '+target,{listSurfaceId:fresh,itemRevision:2})).status,200);
  assert.equal(stored().revision,3);
  const permitted=await extract(await chat('Show my shopping list'));
  const beforeChange={listSurfaceId:permitted.messages[1].beginRendering.surfaceId,itemRevision:3};
  const denied = await post('/api/runtime/v1/session-context', {
    expectedRevision: 1,
    mode: 'text',
    audienceScope: 'unknown',
  });
  assert.ok(denied.ok);
  assert.equal((await chat('Show my shopping list')).status, 403);
  assert.ok(
    (
      await post('/api/runtime/v1/session-context', {
        expectedRevision: 2,
        mode: 'text',
        audienceScope: 'authenticatedSession',
      })
    ).ok,
  );
  assert.equal((await chat('done '+target,beforeChange)).status,409);
  // Legacy clients without a surface ID still require an exact saved ID and revision.
  assert.equal((await chat('done ' + target, { itemRevision:3 })).status, 200);
  assert.equal((await chat('reopen ' + target, { itemRevision })).status, 409);
  assert.ok((await post('/api/auth/v1/sign-out', {})).ok);
  await login(false);
  assert.equal((await chat(finish,{...other,refreshListSurface:true})).status,409);
  assert.match(await (await chat('Show my shopping list')).text(), /wood glue \(done\)/);
  assert.doesNotMatch(await (await chat("What's left?")).text(), /wood glue/);
});


test('explicit no-list ordinary host preserves the selected historical core without adding list or mobile storage',async t=>{
 const root=await mkdtemp(join(tmpdir(),'ls-no-list-host-')),config=loadProfile('test');config.storage={databasePath:join(root,'db.sqlite'),artifactDirectory:join(root,'assets')};
 const app=createLifestreamServer({config,personalLists:false});await app.start();t.after(async()=>{await app.shutdown();await rm(root,{recursive:true,force:true});});
 assert.equal(app.health.migrations.ids.at(-1),77);assert.deepEqual(app.health.migrations.ids,app.health.migrations.expectedIds);
 assert.equal(app.database.connection.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='personal_lists'").get()!.n,0);
 assert.equal(app.database.connection.prepare("SELECT count(*) AS n FROM sqlite_master WHERE name='mobile_context_enrollments'").get()!.n,0);
});
