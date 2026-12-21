import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { createEmailProviders, type EmailPageRequest, type OAuthCredential } from "../src/email/providers/index.ts";
import { syntheticMail } from "./fixtures/email-imap.ts";

const signal = new AbortController().signal;
const mail = syntheticMail(1, "19-Dec-2026 00:00:00 +0000", "Confirm by 4 PM");
const source = mail.source.toString();
const request: EmailPageRequest = { mode: "incremental", cursor: null,
  since: "2026-11-20T00:00:00Z", until: "2026-12-20T00:00:00Z", limit: 20, signal };
const client = { clientId: "synthetic-id", clientSecret: "synthetic-secret",
  redirectUri: "https://lifestream.example.test/callback" };

for (const name of ["gmail", "outlook"] as const) {
  test(`${name} connection requires readable INBOX and accepts an empty mailbox`, async () => {
    const gmail = name === "gmail";
    const list = gmail ? "https://gmail.googleapis.com/gmail/v1/users/me/messages" :
      "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages";
    const probe = list + (gmail ? "?labelIds=INBOX&maxResults=1" : "?$top=1&$select=id");
    const inboxCalls: string[] = [];
    let readable = false;
    const providers = createEmailProviders({
      oauthClients: { [name]: client }, rotate: async () => {},
      fetch: async (input, init) => {
        const url = new URL(String(input));
        assert.equal(init?.redirect, "error");
        if (url.hostname === "oauth2.googleapis.com" || url.hostname === "login.microsoftonline.com") {
          assert.equal(init?.method, "POST");
          return Response.json({ access_token: "synthetic", refresh_token: "fixture", scope: gmail ?
            "openid email https://www.googleapis.com/auth/gmail.readonly" : "Mail.Read User.Read" });
        }
        assert.equal(init?.method ?? "GET", "GET");
        assert.equal(new Headers(init?.headers).get("authorization"), "Bearer synthetic");
        if (url.hostname === "openidconnect.googleapis.com") {
          return Response.json({ sub: "subject", email: "owner@example.test", email_verified: true });
        }
        if (url.href.startsWith("https://graph.microsoft.com/v1.0/me?")) {
          return Response.json({ id: "subject", mail: "owner@example.test" });
        }
        if (url.href === "https://gmail.googleapis.com/gmail/v1/users/me/profile") {
          return Response.json({ historyId: "100" });
        }
        const path = url.origin + url.pathname;
        assert.ok(path === list || (!gmail && path === list + "/delta"));
        inboxCalls.push(String(input));
        if (!readable) return new Response(null, { status: 403 });
        assert.equal(String(input), probe);
        return Response.json(gmail ? {} : { value: [] });
      }
    });
    const attempt = providers.startOAuth(name);
    const credential = await providers.exchangeOAuth(attempt, attempt.state, "synthetic-code", signal);
    await assert.rejects(providers.test(credential, signal), { code: "reconnect" });
    assert.deepEqual(inboxCalls, [probe]);
    await assert.rejects(providers.readPage(credential, { ...request, mode: "preview" }), { code: "reconnect" });
    await assert.rejects(providers.readPage(credential, request), { code: "reconnect" });
    assert.equal(inboxCalls.length, 3);
    readable = true;
    await providers.test(credential, signal);
    assert.equal(inboxCalls.at(-1), probe);
  });
}

test("Gmail PKCE and state bind identity, vault rotation and resumable history", async () => {
  let swapped = false;
  let historyStatus = 200;
  let fullQueries = 0;
  let historyQueries = 0;
  let bodyQueries = 0;
  let scope = "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/gmail.readonly";
  let mismatch: "metadata" | "raw" | null = null;
  const rotations: OAuthCredential[] = [];
  const providers = createEmailProviders({ oauthClients: { gmail: client },
    rotate: async (_previous, updated) => { rotations.push(updated); },
    fetch: async (input, init) => {
      const url = new URL(String(input));
      assert.equal(init?.redirect, "error");
      if (url.hostname === "oauth2.googleapis.com") {
        const form = init?.body as URLSearchParams;
        assert.equal(init?.method, "POST");
        assert.equal(form.get("client_secret"), "synthetic-secret");
        if (form.get("grant_type") === "authorization_code") assert.equal(form.get("code_verifier"), attempt.verifier);
        return Response.json({ access_token: "synthetic-access", scope,
          refresh_token: form.get("grant_type") === "authorization_code" ? "synthetic-refresh" : "rotated" });
      }
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer synthetic-access");
      if (url.hostname === "openidconnect.googleapis.com") {
        return Response.json({ sub: swapped ? "other" : "gmail-stable", email: "owner@example.test", email_verified: true });
      }
      assert.equal(url.hostname, "gmail.googleapis.com");
      if (url.pathname.endsWith("/profile")) return Response.json({ historyId: "100" });
      if (url.pathname.endsWith("/history")) {
        historyQueries++;
        if (historyStatus !== 200) return new Response(null, { status: historyStatus });
        if (url.searchParams.has("pageToken")) {
          assert.equal(url.searchParams.get("startHistoryId"), "100");
          return Response.json({ historyId: "101", history: [
            { labelsAdded: [{ message: { id: "msg3" }, labelIds: ["INBOX"] }] }
          ] });
        }
        assert.equal(url.searchParams.get("startHistoryId"), "100");
        return Response.json({ historyId: "101", nextPageToken: "next-history-page", history: [
          { messagesAdded: [{ message: { id: "msg2" } }, { message: { id: "sent" } },
            { message: { id: "known-sent", labelIds: ["SENT"] } }] }
        ] });
      }
      if (url.pathname.endsWith("/messages")) {
        fullQueries++;
        assert.equal(url.searchParams.get("labelIds"), "INBOX");
        if (fullQueries === 1) return Response.json({ messages: [{ id: "msg1" }] });
        if (!url.searchParams.has("pageToken")) {
          return Response.json({ messages: [{ id: "msg1" }], nextPageToken: "recovery-page-two" });
        }
        assert.equal(url.searchParams.get("pageToken"), "recovery-page-two");
        return Response.json({ messages: [{ id: "msg2" }, { id: "msg3" }] });
      }
      const id = url.pathname.split("/").at(-1);
      assert.ok(id && ["msg1", "msg2", "msg3", "sent"].includes(id));
      if (url.searchParams.get("format") === "metadata") {
        return Response.json({ id: mismatch === "metadata" ? "wrong" : id,
          labelIds: id === "sent" ? ["SENT"] : ["INBOX"], internalDate: String(Date.parse("2026-12-19T00:00:00Z")) });
      }
      bodyQueries++;
      return Response.json({ id: mismatch === "raw" ? "wrong" : id,
        raw: Buffer.from(source).toString("base64url"), labelIds: ["INBOX"] });
    }
  });
  assert.equal(providers.available("gmail"), true);
  assert.equal(providers.available("outlook"), false);
  const attempt = providers.startOAuth("gmail");
  const auth = new URL(attempt.authorizationUrl);
  assert.equal(auth.searchParams.get("scope"), "openid email https://www.googleapis.com/auth/gmail.readonly");
  assert.equal(auth.searchParams.get("state"), attempt.state);
  assert.equal(auth.searchParams.get("code_challenge"),
    createHash("sha256").update(attempt.verifier).digest("base64url"));
  await assert.rejects(providers.exchangeOAuth(attempt, "different", "synthetic-code", signal), { code: "invalid_request" });
  const readScope = scope;
  scope = "openid email";
  await assert.rejects(providers.exchangeOAuth(attempt, attempt.state, "synthetic-code", signal), { code: "reconnect" });
  scope = readScope + " https://www.googleapis.com/auth/gmail.modify";
  await assert.rejects(providers.exchangeOAuth(attempt, attempt.state, "synthetic-code", signal), { code: "reconnect" });
  scope = readScope;
  const credential = await providers.exchangeOAuth(attempt, attempt.state, "synthetic-code", signal);
  assert.equal(credential.subject, "gmail-stable");
  const first = await providers.readPage(credential, request);
  assert.equal(first.replay, true);
  assert.equal(first.messages[0]?.text, "Confirm by 4 PM");
  assert.equal(rotations[0]?.refreshToken, "rotated");
  const rotated = rotations[0]!;
  historyStatus = 503;
  await assert.rejects(providers.readPage(rotated, { ...request, cursor: first.cursor }), { code: "retryable" });
  historyStatus = 200;
  const second = await providers.readPage(rotated, { ...request, cursor: first.cursor });
  assert.equal(second.replay, false);
  assert.equal(second.complete, false);
  assert.deepEqual(second.messages.map(message => message.location.id), ["msg2"]);
  assert.deepEqual(second.unavailable, []);
  const third = await providers.readPage(rotated, { ...request, cursor: second.cursor });
  assert.equal(third.complete, true);
  assert.deepEqual(third.messages.map(message => message.location.id), ["msg3"]);
  assert.equal(fullQueries, 1);
  assert.equal(bodyQueries, 3);
  assert.equal(historyQueries, 3);
  mismatch = "metadata";
  await assert.rejects(providers.original(rotated, first.messages[0]!.location, signal), { code: "retryable" });
  assert.equal(bodyQueries, 3);
  mismatch = "raw";
  await assert.rejects(providers.original(rotated, first.messages[0]!.location, signal), { code: "retryable" });
  await assert.rejects(providers.readPage(rotated, { ...request, cursor: second.cursor }), { code: "retryable" });
  mismatch = null;
  assert.deepEqual(await providers.original(rotated, first.messages[0]!.location, signal), first.messages[0]);
  historyStatus = 404;
  const recovered = await providers.readPage(rotated, { ...request, cursor: third.cursor });
  assert.equal(recovered.replay, true);
  assert.equal(recovered.complete, false);
  const recoveredTail = await providers.readPage(rotated, { ...request, cursor: recovered.cursor });
  assert.equal(recoveredTail.replay, true);
  assert.equal(recoveredTail.complete, true);
  assert.deepEqual([...recovered.messages, ...recoveredTail.messages].map(message => message.location.id), ["msg1", "msg2", "msg3"]);
  assert.equal(fullQueries, 3);
  swapped = true;
  await assert.rejects(providers.original(rotated, first.messages[0]!.location, signal), { code: "reconnect" });
});

test("Outlook keeps immutable INBOX locations and reuses a delta link without forwarding off-origin", async () => {
  const delta = "https://graph.microsoft.com/v1.0/me/mailFolders/inbox/messages/delta";
  let link = delta + "?$deltatoken=watermark";
  let deltaCalls = 0;
  let primeCalls = 0;
  let expired = false;
  let graphMismatch = false;
  const providers = createEmailProviders({ oauthClients: { outlook: client }, rotate: async () => {},
    fetch: async (input, init) => {
      const url = new URL(String(input));
      assert.equal(init?.redirect, "error");
      if (url.hostname === "login.microsoftonline.com") {
        assert.equal(init?.method, "POST");
        return Response.json({ access_token: "graph-access", refresh_token: "graph-refresh", scope: "Mail.Read User.Read" });
      }
      assert.equal(url.hostname, "graph.microsoft.com");
      const headers = new Headers(init?.headers);
      assert.equal(headers.get("authorization"), "Bearer graph-access");
      assert.equal(headers.get("prefer"), 'IdType="ImmutableId"');
      if (url.pathname.endsWith("/me")) return Response.json({ id: "graph-stable", mail: "owner@example.test" });
      if (url.pathname.endsWith("/delta")) {
        deltaCalls++;
        if (url.searchParams.has("$deltatoken")) {
          if (expired) return new Response(null, { status: 410, headers: { Location: "https://wrong.example.test/restart" } });
          return Response.json({ value: [], "@odata.deltaLink": link });
        }
        primeCalls++;
        assert.equal(url.searchParams.get("changeType"), "created");
        return Response.json({ value: [{ id: "graph-id=" }], "@odata.deltaLink": link });
      }
      if (url.pathname.endsWith("/$value")) return new Response(source);
      assert.ok(url.pathname.endsWith("/inbox/messages/graph-id%3D"));
      return Response.json({ id: graphMismatch ? "substituted" : "graph-id=", receivedDateTime: "2026-12-19T00:00:00Z" });
    }
  });
  const attempt = providers.startOAuth("outlook");
  assert.equal(new URL(attempt.authorizationUrl).searchParams.get("scope"),
    "offline_access https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.Read");
  const credential = await providers.exchangeOAuth(attempt, attempt.state, "synthetic-code", signal);
  const first = await providers.readPage(credential, request);
  assert.equal(first.messages[0]?.location.id, "graph-id=");
  assert.equal(first.replay, true);
  const second = await providers.readPage(credential, { ...request, cursor: first.cursor });
  assert.equal(second.replay, false);
  assert.equal(primeCalls, 1);
  graphMismatch = true;
  await assert.rejects(providers.original(credential, first.messages[0]!.location, signal), { code: "retryable" });
  graphMismatch = false;
  assert.deepEqual(await providers.original(credential, first.messages[0]!.location, signal), first.messages[0]);
  expired = true;
  const recovered = await providers.readPage(credential, { ...request, cursor: second.cursor });
  assert.equal(recovered.replay, true);
  assert.equal(primeCalls, 2);
  expired = false;
  link = "https://wrong.example.test/steal";
  await assert.rejects(providers.readPage(credential, { ...request, cursor: recovered.cursor }), { code: "invalid_request" });
  assert.equal(deltaCalls, 5);
});

for (const style of ["folder ID", "OData key"] as const) {
  test(`Outlook follows verified ${style} links for preview and delta`, async () => {
    const base = "https://graph.microsoft.com/v1.0/me";
    const alias = base + "/mailFolders/inbox";
    const selectedId = "AQMkSynthetic=";
    const selected = base + (style === "folder ID" ? "/mailFolders/AQMkSynthetic%3D" :
      "/mailfolders('AQMkSynthetic=')");
    const opaque = "%2B%2F%3D%252F";
    let continued = "";
    let injected: string | undefined;
    let expired = false;
    let folderChecks = 0;
    let originalRequests = 0;
    const providers = createEmailProviders({
      oauthClients: { outlook: client }, rotate: async () => {},
      fetch: async (input, init) => {
        const url = new URL(String(input));
        assert.equal(init?.redirect, "error");
        if (url.hostname === "login.microsoftonline.com") {
          return Response.json({ access_token: "synthetic", refresh_token: "fixture", scope: "Mail.Read User.Read" });
        }
        assert.equal(url.origin, "https://graph.microsoft.com");
        assert.equal(new Headers(init?.headers).get("authorization"), "Bearer synthetic");
        if (url.pathname === "/v1.0/me") return Response.json({ id: "subject", mail: "owner@example.test" });
        if (url.pathname === new URL(alias).pathname) {
          folderChecks++;
          assert.equal(url.searchParams.get("$select"), "id");
          return Response.json({ id: selectedId });
        }
        if (url.pathname === new URL(alias + "/messages/item").pathname) {
          return Response.json({ id: "item", receivedDateTime: "2026-12-19T00:00:00Z" });
        }
        if (url.pathname === new URL(alias + "/messages/item/$value").pathname) {
          originalRequests++;
          return new Response(source);
        }
        const isDelta = url.pathname.endsWith("/delta");
        const suffix = "/messages" + (isDelta ? "/delta" : "");
        if (url.pathname === new URL(alias + suffix).pathname) {
          assert.equal(url.searchParams.get("$select"), "id");
          const next = injected ?? selected + suffix + "?%24skiptoken=" + opaque;
          return Response.json({ value: [], "@odata.nextLink": next });
        }
        assert.equal(url.pathname, new URL(selected + suffix).pathname);
        continued = String(input);
        if (url.searchParams.has("$deltatoken")) {
          assert.equal(continued, selected + suffix + "?$deltatoken=" + opaque);
          if (expired) return new Response(null, { status: 410, headers: { Location: base + "/messages" } });
          return Response.json({ value: [], "@odata.deltaLink": continued });
        }
        assert.equal(continued, selected + suffix + "?%24skiptoken=" + opaque);
        return Response.json({ value: [{ id: "item" }],
          ...(isDelta ? { "@odata.deltaLink": selected + suffix + "?$deltatoken=" + opaque } : {}) });
      }
    });
    const attempt = providers.startOAuth("outlook");
    const credential = await providers.exchangeOAuth(attempt, attempt.state, "synthetic-code", signal);
    const preview = { ...request, mode: "preview" as const };
    const first = await providers.readPage(credential, preview);
    assert.equal(first.complete, false);
    const last = await providers.readPage(credential, { ...preview, cursor: first.cursor });
    assert.equal(last.complete, true);
    assert.equal(last.messages[0]?.location.id, "item");
    assert.deepEqual(await providers.original(credential, last.messages[0]!.location, signal), last.messages[0]);
    assert.equal(originalRequests, 2);
    const catchup = await providers.readPage(credential, { ...request, cursor: last.cursor });
    const done = await providers.readPage(credential, { ...request, cursor: catchup.cursor });
    assert.equal(done.replay, true);
    assert.equal(done.complete, true);
    const live = await providers.readPage(credential, { ...request, cursor: done.cursor });
    assert.equal(live.replay, false);
    expired = true;
    const replay = await providers.readPage(credential, { ...request, cursor: live.cursor });
    assert.equal(replay.replay, true);
    assert.equal(replay.complete, false);
    const replayTail = await providers.readPage(credential, { ...request, cursor: replay.cursor });
    assert.equal(replayTail.replay, true);
    assert.equal(replayTail.complete, true);
    assert.deepEqual(replayTail.messages, done.messages);
    assert.ok(folderChecks > 0);

    for (const invalid of [
      base + "/mailFolders/wrong/messages?$skiptoken=bad",
      base + "/mailFolders('wrong')/messages?$skiptoken=bad",
      selected + "/messages/delta?$skiptoken=bad",
      selected.replace("/me/", "/users/other/") + "/messages?$skiptoken=bad",
      selected + "/messages?$skiptoken=bad&$expand=attachments",
      selected + "/messages?$skiptoken=bad&%24skiptoken=duplicate",
      selected.replace("https:", "http:") + "/messages?$skiptoken=bad",
      selected.replace("graph.microsoft.com", "other.example.test") + "/messages?$skiptoken=bad"
    ]) {
      const before = continued;
      injected = invalid;
      await assert.rejects(providers.readPage(credential, preview), { code: "invalid_request" });
      assert.equal(continued, before);
    }
  });
}
