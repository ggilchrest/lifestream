import assert from "node:assert/strict";
import test from "node:test";
import { createEmailProviders, type EmailPageRequest } from "../src/email/providers/index.ts";
import { startSyntheticImap, syntheticMail } from "./fixtures/email-imap.ts";

test("TLS IMAP freezes preview, replays interruption, catches up and reads one UID without marking", async t => {
  const fixture = await startSyntheticImap([
    syntheticMail(1, "19-Nov-2026 23:59:59 +0000", "Expired"),
    syntheticMail(2, "20-Nov-2026 00:00:00 +0000", "Confirm by 4 PM"),
    syntheticMail(3, "20-Dec-2026 00:00:00 +0000", "Future dated")
  ]);
  t.after(fixture.close);
  const provider = createEmailProviders({ fixtureImap: fixture.fixtureImap });
  const request: EmailPageRequest = { mode: "preview", cursor: null, since: "2026-11-20T00:00:00Z",
    until: "2026-12-20T00:00:00Z", limit: 1, signal: new AbortController().signal };
  await provider.test(fixture.credential, request.signal);
  const first = await provider.readPage(fixture.credential, request);
  assert.equal(first.complete, false);
  assert.deepEqual(first.messages, []);
  fixture.state.append(syntheticMail(4, "19-Dec-2026 00:00:00 +0000", "New arrival"));
  const next = { ...request, cursor: first.cursor };
  fixture.state.interruptFetch = true;
  await assert.rejects(provider.readPage(fixture.credential, next), { code: "retryable" });
  const second = await provider.readPage(fixture.credential, next);
  assert.equal(second.messages[0]?.text, "Confirm by 4 PM");
  assert.deepEqual(await provider.readPage(fixture.credential, next), second);
  const third = await provider.readPage(fixture.credential, { ...request, cursor: second.cursor });
  assert.equal(third.complete, true);
  assert.deepEqual(third.messages, []);
  const catchup = await provider.readPage(fixture.credential,
    { ...request, mode: "incremental", cursor: third.cursor, limit: 10 });
  assert.deepEqual(catchup.messages.map(message => message.location.id), ["2", "3", "4"]);
  assert.equal(catchup.replay, true);
  const original = second.messages[0]!;
  const start = fixture.commands.length;
  assert.deepEqual(await provider.original(fixture.credential, original.location, request.signal), original);
  assert.ok(fixture.commands.slice(start).filter(command => command.startsWith("UID FETCH"))
    .every(command => command.startsWith("UID FETCH 2 ")));
  assert.ok(fixture.commands.some(command => command.includes("BODY.PEEK[]")));
  assert.ok(fixture.commands.includes("EXAMINE"));
  assert.ok(fixture.commands.every(command => !/^(SELECT|STORE|APPEND|COPY|MOVE|EXPUNGE|CLOSE)/.test(command)));
  assert.ok(fixture.flags().every(message => message.flags.length === 0));
  fixture.state.generation++;
  await assert.rejects(provider.original(fixture.credential, original.location, request.signal), { code: "stale_generation" });
  await assert.rejects(provider.readPage(fixture.credential, next), { code: "stale_generation" });
});

test("TLS identity, trust and destination refusal precede login, and credentials can rotate", async t => {
  const fixture = await startSyntheticImap([]);
  t.after(fixture.close);
  const signal = new AbortController().signal;
  await assert.rejects(createEmailProviders().test(fixture.credential, signal), { code: "invalid_request" });
  const wrongHost = "other.example.test";
  await assert.rejects(createEmailProviders({
    fixtureImap: { ...fixture.fixtureImap, host: wrongHost }
  }).test({ ...fixture.credential, host: wrongHost }, signal), { code: "retryable" });
  const other = await startSyntheticImap([]);
  t.after(other.close);
  await assert.rejects(createEmailProviders({
    fixtureImap: { ...fixture.fixtureImap, ca: other.fixtureImap.ca }
  }).test(fixture.credential, signal), { code: "retryable" });
  assert.ok(!fixture.commands.includes("LOGIN"));
  const provider = createEmailProviders({ fixtureImap: fixture.fixtureImap });
  await assert.rejects(provider.test({ ...fixture.credential, password: "wrong" }, signal), { code: "reconnect" });
  fixture.state.password = "rotated-synthetic";
  await assert.rejects(provider.test(fixture.credential, signal), { code: "reconnect" });
  await provider.test({ ...fixture.credential, password: fixture.state.password }, signal);
});

test("IMAP reports bounded MIME failures and renders HTML-only messages as inert text", async t => {
  const html = syntheticMail(1, "19-Dec-2026 12:00:00 +0000", "");
  html.source = Buffer.from("Subject: Fixture\r\nContent-Type: text/html\r\n\r\n" +
    '<p>Confirm by 4 PM</p><img src="https://tracking.example.test/private">');
  const oversized = syntheticMail(2, html.internalDate, "x".repeat(300_000));
  const malformed = syntheticMail(3, html.internalDate, "");
  malformed.source = Buffer.from("Content-Type: multipart/mixed; boundary=absent\r\n\r\n");
  const fixture = await startSyntheticImap([html, oversized, malformed]);
  t.after(fixture.close);
  const provider = createEmailProviders({ fixtureImap: fixture.fixtureImap });
  const signal = new AbortController().signal;
  const result = await provider.readPage(fixture.credential, {
    mode: "preview", cursor: null, since: "2026-12-18T00:00:00Z", until: "2026-12-20T00:00:00Z", limit: 10, signal
  });
  assert.equal(result.complete, true);
  assert.equal(result.messages[0]?.text, "Confirm by 4 PM");
  assert.deepEqual(result.unavailable.map(item => [item.location.id, item.reason]), [
    ["2", "unsupported"], ["3", "unsupported"]
  ]);
  assert.ok(!fixture.commands.some(command => /^UID FETCH 2 .*BODY/.test(command)));
  await assert.rejects(provider.original(fixture.credential, result.unavailable[0]!.location, signal), { code: "unavailable" });
});

test("sparse UID ranges advance in one connection and dense results retain every UID", async t => {
  const date = "19-Dec-2026 12:00:00 +0000";
  const fixture = await startSyntheticImap([99998, 99999, 100000].map(uid => syntheticMail(uid, date, String(uid))));
  t.after(fixture.close);
  const provider = createEmailProviders({ fixtureImap: fixture.fixtureImap });
  const request: EmailPageRequest = { mode: "preview", cursor: null, since: "2026-11-20T00:00:00Z",
    until: "2026-12-20T00:00:00Z", signal: new AbortController().signal, limit: 2 };
  const first = await provider.readPage(fixture.credential, request);
  assert.deepEqual(first.messages.map(message => message.location.id), ["99998", "99999"]);
  assert.equal(fixture.commands.filter(command => command === "LOGIN").length, 1);
  assert.ok(fixture.commands.filter(command => command === "UID SEARCH").length <= 20);
  assert.equal(first.complete, false);
  const second = await provider.readPage(fixture.credential, { ...request, cursor: first.cursor });
  assert.deepEqual(second.messages.map(message => message.location.id), ["100000"]);
  assert.equal(second.complete, true);
});
