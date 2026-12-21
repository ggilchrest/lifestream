import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { EmailProviderError } from "./index.ts";
import type { EmailLocation, EmailPage, EmailPageRequest, EmailProviderOptions, OAuthAttempt, OAuthCredential, OAuthProvider } from "./index.ts";
import { extract, maximumSource } from "./content.ts";

const google = "https://gmail.googleapis.com/gmail/v1/users/me";
const graph = "https://graph.microsoft.com/v1.0/me";
const inboxFolder = graph + "/mailFolders/inbox";
const inbox = inboxFolder + "/messages";
const delta = inbox + "/delta";
const providers = {
  gmail: {
    auth: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scopes: "openid email https://www.googleapis.com/auth/gmail.readonly"
  },
  outlook: {
    auth: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    token: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scopes: "offline_access https://graph.microsoft.com/User.Read https://graph.microsoft.com/Mail.Read"
  }
};

class MissingMessage extends Error {}
class OutsideInbox extends Error {}
class ExpiredCursor extends Error {}

async function bounded(response: Response, max: number) {
  const reader = response.body?.getReader();
  if (!reader) throw new EmailProviderError("retryable");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return Buffer.concat(chunks, size);
      size += value.length;
      if (size > max) return null;
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

type Json = {
  access_token?: string; refresh_token?: string; sub?: string; email?: string; email_verified?: boolean;
  scope?: string; id?: string; mail?: string; userPrincipalName?: string; receivedDateTime?: string;
  internalDate?: string; raw?: string; labelIds?: string[];
  historyId?: string; history?: { messagesAdded?: { message: Json }[]; labelsAdded?: { message: Json; labelIds: string[] }[] }[];
  "@odata.deltaLink"?: string; "@removed"?: unknown;
  messages?: Json[]; value?: Json[]; nextPageToken?: string; "@odata.nextLink"?: string;
};

export function oauthProvider(options: EmailProviderOptions) {
  const transport = options.fetch ?? globalThis.fetch;
  const available = (provider: OAuthProvider) =>
    Boolean(options.oauthClients?.[provider] && options.rotate);
  function config(provider: OAuthProvider) {
    const client = options.oauthClients?.[provider];
    if (!available(provider) || !client) throw new EmailProviderError("unavailable");
    return { ...providers[provider], ...client };
  }

  async function send(url: string | URL, signal: AbortSignal, init: RequestInit = {}) {
    const response = await transport(url, { ...init, redirect: "error",
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) });
    if (response.status === 410) {
      await response.body?.cancel();
      throw new ExpiredCursor();
    }
    if (response.status === 404 && !init.body) {
      await response.body?.cancel();
      throw new MissingMessage();
    }
    if (!response.ok) {
      await response.body?.cancel();
      throw new EmailProviderError([400, 401, 403].includes(response.status) ? "reconnect" : "retryable");
    }
    return response;
  }

  async function json(response: Response, max = 256 * 1024): Promise<Json> {
    const bytes = await bounded(response, max);
    if (!bytes) throw new EmailProviderError("unavailable");
    return JSON.parse(bytes.toString()) as Json;
  }

  function get(url: string | URL, token: string, signal: AbortSignal) {
    return send(url, signal, { headers: {
      Authorization: "Bearer " + token,
      Prefer: 'IdType="ImmutableId"'
    } });
  }

  async function token(provider: OAuthProvider, params: Record<string, string>, signal: AbortSignal) {
    const settings = config(provider);
    const value = await json(await send(settings.token, signal, {
      method: "POST",
      body: new URLSearchParams({ client_id: settings.clientId, client_secret: settings.clientSecret,
        ...params })
    }));
    if (!value.access_token) throw new EmailProviderError("reconnect");
    if (value.scope) {
      const allowed = settings.scopes.toLowerCase().split(" ");
      const normalize = (scope: string) => scope.toLowerCase().replace(/^https:\/\/graph\.microsoft\.com\//, "");
      const granted = value.scope.trim().split(/\s+/);
      const mailScope = provider === "gmail" ? "https://www.googleapis.com/auth/gmail.readonly" : "mail.read";
      if (!granted.some(scope => normalize(scope) === mailScope) || granted.some(scope =>
        !allowed.some(expected => normalize(expected) === normalize(scope)) &&
        !(provider === "gmail" && scope === "https://www.googleapis.com/auth/userinfo.email"))) {
        throw new EmailProviderError("reconnect");
      }
    }
    return { access: value.access_token, refresh: value.refresh_token };
  }

  async function identity(provider: OAuthProvider, access: string, signal: AbortSignal) {
    const profile = await json(await get(provider === "gmail"
      ? "https://openidconnect.googleapis.com/v1/userinfo"
      : graph + "?$select=id,mail,userPrincipalName", access, signal));
    const subject = provider === "gmail" ? profile.sub : profile.id;
    const address = provider === "gmail" ? profile.email : profile.mail ?? profile.userPrincipalName;
    if (!subject || !address || (provider === "gmail" && profile.email_verified !== true)) {
      throw new EmailProviderError("reconnect");
    }
    return { subject, address };
  }

  async function use<T>(credential: OAuthCredential, signal: AbortSignal,
    run: (access: string, generation: string) => Promise<T>) {
    const tokens = await token(credential.provider, { grant_type: "refresh_token",
      refresh_token: credential.refreshToken }, signal);
    const bound = await identity(credential.provider, tokens.access, signal);
    if (bound.subject !== credential.subject || bound.address.toLowerCase() !== credential.address.toLowerCase()) {
      throw new EmailProviderError("reconnect");
    }
    signal.throwIfAborted();
    if (tokens.refresh && tokens.refresh !== credential.refreshToken) {
      await options.rotate?.(credential, { ...credential, refreshToken: tokens.refresh }, signal);
    }
    const generation = createHash("sha256").update(JSON.stringify([credential.provider, bound.subject])).digest("hex");
    return run(tokens.access, generation);
  }

  function messagePath(provider: OAuthProvider, id: string) {
    if (!/^[\w+=-]{1,512}$/.test(id)) throw new EmailProviderError("invalid_request");
    return (provider === "gmail" ? google + "/messages/" : inbox + "/") + encodeURIComponent(id);
  }

  async function metadata(provider: OAuthProvider, path: string, id: string, access: string, signal: AbortSignal) {
    const gmail = provider === "gmail";
    const data = await json(await get(path + (gmail ? "?format=metadata&fields=id,internalDate,labelIds" :
      "?$select=id,receivedDateTime"), access, signal));
    if (data.id !== id) throw new EmailProviderError("retryable");
    if (gmail && !data.labelIds?.includes("INBOX")) throw new OutsideInbox();
    const time = gmail ? Number(data.internalDate ?? NaN) : Date.parse(data.receivedDateTime ?? "");
    if (!Number.isFinite(time) || Math.abs(time) > 8.64e15) return null;
    return new Date(time).toISOString();
  }

  async function body(provider: OAuthProvider, path: string, id: string, access: string, signal: AbortSignal) {
    const gmail = provider === "gmail";
    const response = await get(path + (gmail ? "?format=raw&fields=id,raw,labelIds" : "/$value"), access, signal);
    if (!gmail) {
      const source = await bounded(response, maximumSource);
      return source ? extract(source) : null;
    }
    const bytes = await bounded(response, Math.ceil(maximumSource * 4 / 3) + 1024);
    if (!bytes) return null;
    const data = JSON.parse(bytes.toString()) as Json;
    if (data.id !== id) throw new EmailProviderError("retryable");
    if (!data.labelIds?.includes("INBOX")) throw new OutsideInbox();
    return data.raw ? extract(Buffer.from(data.raw, "base64url")) : null;
  }

  return {
    available,
    startOAuth(provider: OAuthProvider): OAuthAttempt {
      const settings = config(provider);
      const state = randomBytes(32).toString("base64url");
      const verifier = randomBytes(32).toString("base64url");
      const url = new URL(settings.auth);
      url.search = new URLSearchParams({
        client_id: settings.clientId, redirect_uri: settings.redirectUri, response_type: "code",
        scope: settings.scopes, state, code_challenge_method: "S256",
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        ...(provider === "gmail" ? { access_type: "offline", prompt: "consent" } : { prompt: "select_account" })
      }).toString();
      return { provider, state, verifier, authorizationUrl: url.href };
    },
    async exchangeOAuth(attempt: OAuthAttempt, state: string, code: string, signal: AbortSignal): Promise<OAuthCredential> {
      const expected = Buffer.from(attempt.state);
      const actual = Buffer.from(state);
      if (expected.length !== 43 || expected.length !== actual.length || !timingSafeEqual(expected, actual) ||
          !code || code.length > 8192) throw new EmailProviderError("invalid_request");
      const settings = config(attempt.provider);
      const tokens = await token(attempt.provider, { grant_type: "authorization_code", code,
        code_verifier: attempt.verifier, redirect_uri: settings.redirectUri }, signal);
      if (!tokens.refresh) throw new EmailProviderError("reconnect");
      return { provider: attempt.provider, refreshToken: tokens.refresh,
        ...await identity(attempt.provider, tokens.access, signal) };
    },
    test: (credential: OAuthCredential, signal: AbortSignal) =>
      use(credential, signal, async access => {
        const gmail = credential.provider === "gmail";
        const url = gmail ? google + "/messages?labelIds=INBOX&maxResults=1" : inbox + "?$top=1&$select=id";
        const data = await json(await get(url, access, signal));
        const rows = gmail ? data.messages ?? [] : data.value;
        if (!Array.isArray(rows) || rows.length > 1) throw new EmailProviderError("retryable");
      }),
    readPage: (credential: OAuthCredential, request: EmailPageRequest) =>
      use(credential, request.signal, async (access, generation): Promise<EmailPage> => {
        const gmail = credential.provider === "gmail";
        type Cursor = { generation: string; mode: string; since: string; until: string; next: string | null; watermark?: string; replay?: boolean; offset?: number; fetchLimit?: number };
        let previous: Cursor | undefined;
        if (request.cursor) {
          try {
            if (request.cursor.length > 16_384) throw new Error();
            previous = JSON.parse(Buffer.from(request.cursor, "base64url").toString()) as Cursor;
            if (!previous || !Number.isFinite(Date.parse(previous.since)) || !Number.isFinite(Date.parse(previous.until)) ||
                !(previous.next === null || typeof previous.next === "string") ||
                !(previous.mode === "preview" || previous.mode === "incremental")) throw new Error();
          } catch {
            throw new EmailProviderError("invalid_request");
          }
          if (previous.generation !== generation) throw new EmailProviderError("stale_generation");
          if (previous.mode !== request.mode && (previous.next || previous.offset || request.mode !== "incremental")) {
            throw new EmailProviderError("invalid_request");
          }
        }
        const continuing = previous?.next || previous?.offset || (previous?.mode === "preview" && request.mode === "preview");
        if (continuing && previous?.next === null && !previous.offset) return { messages: [], unavailable: [], cursor: request.cursor!, complete: true };
        const since = continuing || previous?.mode === "preview" ? previous!.since : request.since;
        const until = continuing ? previous!.until : request.until;
        const incremental = request.mode === "incremental";
        let inboxId: string | undefined;
        async function graphLink(link: string) {
          const operation = incremental ? "/messages/delta" : "/messages";
          const rawPath = /^https:\/\/graph\.microsoft\.com(\/[^?#\s]*)\?[^#\s]+$/.exec(link)?.[1];
          if (!rawPath || link.trim() !== link || !rawPath.endsWith(operation)) {
            throw new EmailProviderError("invalid_request");
          }
          const url = new URL(link);
          if (url.origin !== "https://graph.microsoft.com" || url.pathname !== rawPath ||
              url.username || url.password || url.hash) {
            throw new EmailProviderError("invalid_request");
          }
          const segment = /^\/v1\.0\/me\/mail[Ff]olders(?:\/([\w%+=-]+)|\(('?[\w%+=-]+'?)\))$/.exec(
            rawPath.slice(0, -operation.length)
          );
          const encoded = segment?.[1] ?? segment?.[2];
          let folder: string;
          try {
            folder = decodeURIComponent(encoded ?? "");
          } catch {
            throw new EmailProviderError("invalid_request");
          }
          if (segment?.[2]) {
            if (!/^'[\w+=-]+'$/.test(folder)) throw new EmailProviderError("invalid_request");
            folder = folder.slice(1, -1);
          }
          if (!/^[\w+=-]{1,512}$/.test(folder)) throw new EmailProviderError("invalid_request");
          const query = url.searchParams;
          const tokens = incremental ? ["$skiptoken", "$deltatoken"] : ["$skiptoken", "$skip"];
          const allowed = incremental ? tokens : [...tokens, "$top", "$select", "$filter"];
          if (tokens.filter(key => query.has(key)).length !== 1 ||
              [...query.keys()].some(key => !allowed.includes(key) || !query.get(key) || query.getAll(key).length !== 1) ||
              (query.has("$skip") && !/^\d+$/.test(query.get("$skip") ?? ""))) {
            throw new EmailProviderError("invalid_request");
          }
          if (segment?.[1] === "inbox") return link;
          if (!inboxId) {
            const selected = await json(await get(inboxFolder + "?$select=id", access, request.signal));
            if (!selected.id || !/^[\w+=-]{1,512}$/.test(selected.id)) throw new EmailProviderError("retryable");
            inboxId = selected.id;
          }
          if (folder !== inboxId) throw new EmailProviderError("invalid_request");
          return link;
        }

        async function listPage(resume?: Cursor) {
          const resumeLive = incremental && resume?.mode === "incremental" ? resume : undefined;
          let watermark = resumeLive?.watermark;
          const fetchLimit = (resume?.next || resume?.offset) && resume.fetchLimit ? resume.fetchLimit : request.limit;
          const history = gmail && !!watermark && !resumeLive?.replay;
          const replay = !incremental || (gmail ? !history : !watermark);
          let url: string | URL;
          if (history) {
            if (!/^\d{1,32}$/.test(watermark!)) throw new EmailProviderError("invalid_request");
            url = new URL(google + "/history");
            url.searchParams.set("startHistoryId", watermark!);
            url.searchParams.set("maxResults", String(fetchLimit));
            url.searchParams.append("historyTypes", "messageAdded");
            url.searchParams.append("historyTypes", "labelAdded");
            if (resumeLive?.next) url.searchParams.set("pageToken", resumeLive.next);
          } else if (gmail) {
            if (incremental && !watermark) {
              const profile = await json(await get(google + "/profile", access, request.signal));
              watermark = profile.historyId;
              if (!watermark || !/^\d{1,32}$/.test(watermark)) throw new EmailProviderError("retryable");
            }
            url = new URL(google + "/messages");
            url.searchParams.set("labelIds", "INBOX");
            url.searchParams.set("maxResults", String(fetchLimit));
            const after = Math.floor(Date.parse(since) / 1000) - 1;
            const before = Math.ceil(Date.parse(until) / 1000) + 1;
            url.searchParams.set("q", `after:${after}` + (!incremental ? ` before:${before}` : ""));
            if (resume?.next) url.searchParams.set("pageToken", resume.next);
          } else {
            const path = incremental ? delta : inbox;
            const link = resume?.next ?? watermark;
            if (link) {
              url = await graphLink(link);
            } else {
              const initial = new URL(path);
              initial.searchParams.set("$top", String(fetchLimit));
              initial.searchParams.set("$select", "id");
              if (incremental) initial.searchParams.set("changeType", "created");
              else initial.searchParams.set("$filter", `receivedDateTime ge ${new Date(since).toISOString()} and receivedDateTime lt ${new Date(until).toISOString()}`);
              url = initial;
            }
          }
          const data = await json(await get(url, access, request.signal), 512 * 1024);
          const next = (gmail ? data.nextPageToken : data["@odata.nextLink"]) ?? null;
          const rows = history ? (data.history ?? []).flatMap(item => [
            ...(item.messagesAdded ?? []).map(entry => entry.message)
              .filter(message => !message.labelIds || message.labelIds.includes("INBOX")),
            ...(item.labelsAdded ?? []).filter(entry => entry.labelIds.includes("INBOX"))
              .map(entry => ({ ...entry.message, labelIds: entry.labelIds }))
          ]) : gmail ? data.messages ?? [] : data.value?.filter(row => !row["@removed"]);
          if (!Array.isArray(rows) || rows.length > (history ? 5000 : fetchLimit) ||
              (next !== null && (typeof next !== "string" || !next || next.length > 8192 || next === resume?.next))) {
            throw new EmailProviderError("retryable");
          }
          if (!gmail && next) await graphLink(next);
          const distinct = [...new Map(rows.map(row => [row.id, row])).values()];
          const offset = resume?.offset ?? 0;
          if (!Number.isSafeInteger(offset) || offset < 0 || offset > distinct.length || !Number.isInteger(fetchLimit) || fetchLimit < 1 || fetchLimit > 100) {
            throw new EmailProviderError("invalid_request");
          }
          const end = offset + request.limit;
          const partial = end < distinct.length;
          if (incremental && next === null && !partial) {
            if (history) {
              if (!data.historyId || !/^\d{1,32}$/.test(data.historyId)) throw new EmailProviderError("retryable");
              watermark = data.historyId;
            } else if (!gmail) {
              const link = data["@odata.deltaLink"];
              if (typeof link !== "string" || !link || link.length > 8192) throw new EmailProviderError("retryable");
              watermark = await graphLink(link);
            }
          }
          return { rows: distinct.slice(offset, end), next: partial ? resume?.next ?? null : next,
            watermark, history, replay, offset: partial ? end : 0, fetchLimit };
        }

        let page: Awaited<ReturnType<typeof listPage>>;
        try {
          page = await listPage(previous?.mode === request.mode ? previous : undefined);
        } catch (error) {
          if (!incremental || (!(error instanceof ExpiredCursor) &&
              !(gmail && previous?.watermark && error instanceof MissingMessage))) throw error;
          page = await listPage();
        }
        const { rows, next, watermark, replay, offset, fetchLimit } = page;
        const complete = next === null && offset === 0;

        const messages: EmailPage["messages"] = [];
        const unavailable: EmailPage["unavailable"] = [];
        for (const row of rows) {
          const location = { generation, id: row.id ?? "" };
          const path = messagePath(credential.provider, location.id);
          try {
            const receivedAt = await metadata(credential.provider, path, location.id, access, request.signal);
            if (!receivedAt) {
              unavailable.push({ location, reason: "unsupported" });
              continue;
            }
            const time = Date.parse(receivedAt);
            if (time < Date.parse(since) || (request.mode === "preview" && time >= Date.parse(until))) continue;
            const content = await body(credential.provider, path, location.id, access, request.signal);
            if (content) messages.push({ location, receivedAt, ...content });
            else unavailable.push({ location, receivedAt, reason: "unsupported" });
          } catch (error) {
            if (error instanceof OutsideInbox) continue;
            if (!(error instanceof MissingMessage)) throw error;
            if (page.history && !row.labelIds?.includes("INBOX")) continue;
            unavailable.push({ location, reason: "missing" });
          }
        }
        return { messages, unavailable, replay, complete,
          cursor: Buffer.from(JSON.stringify({ generation, mode: request.mode, since, until, next, watermark, offset, fetchLimit, replay: replay && !complete })).toString("base64url") };
      }),
    original: (credential: OAuthCredential, location: EmailLocation, signal: AbortSignal) =>
      use(credential, signal, async (access, generation) => {
        if (location.generation !== generation) throw new EmailProviderError("stale_generation");
        const path = messagePath(credential.provider, location.id);
        try {
          const receivedAt = await metadata(credential.provider, path, location.id, access, signal);
          const content = receivedAt && await body(credential.provider, path, location.id, access, signal);
          if (!receivedAt || !content) throw new EmailProviderError("unavailable");
          return { location, receivedAt, ...content };
        } catch (error) {
          if (error instanceof MissingMessage || error instanceof OutsideInbox) throw new EmailProviderError("unavailable");
          throw error;
        }
      })
  };
}
