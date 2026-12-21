import { createHash } from "node:crypto";
import { lookup } from "node:dns/promises";
import { checkServerIdentity } from "node:tls";
import { ImapFlow } from "imapflow";
import ipaddr from "ipaddr.js";
import { EmailProviderError } from "./index.ts";
import type { EmailLocation, EmailPage, EmailPageRequest, EmailProviderOptions, ImapCredential } from "./index.ts";
import { extract, maximumSource } from "./content.ts";

type Checkpoint = {
  binding: string;
  generation: string;
  uid: number;
  upper: number;
  mode: EmailPageRequest["mode"];
  replay?: boolean;
  since: string;
  until: string;
};

function positiveUid(value: number) {
  return Number.isSafeInteger(value) && value >= 0 && value <= 0xffffffff;
}

function decode(cursor: string, binding: string): Checkpoint {
  try {
    if (cursor.length > 2048) throw new Error();
    const data = JSON.parse(Buffer.from(cursor, "base64url").toString()) as Checkpoint;
    if (data.binding === binding && typeof data.generation === "string" &&
        positiveUid(data.uid) && positiveUid(data.upper) && data.uid <= data.upper &&
        (data.mode === "preview" || data.mode === "incremental") &&
        Number.isFinite(Date.parse(data.since)) && Number.isFinite(Date.parse(data.until))) return data;
  } catch {
    // All malformed checkpoints get the same public error.
  }
  throw new EmailProviderError("invalid_request");
}

export function imapProvider(options: EmailProviderOptions) {
  async function use<T>(credential: ImapCredential, signal: AbortSignal,
    run: (client: ImapFlow, generation: string, upper: number) => Promise<T>): Promise<T> {
    let client: ImapFlow | undefined;
    const close = () => client?.close();
    try {
      const { host, port, address, password } = credential;
      const fixture = options.fixtureImap;
      const local = fixture?.host === host && fixture.port === port;
      const approved = options.imapDestinations?.some(route => route.host === host && route.port === port);
      if (!local && (!approved || !Number.isInteger(port) || port < 1 || port > 65535 ||
          !/^(?=.{1,253}$)(?:[a-z0-9-]+\.)+[a-z0-9-]+$/i.test(host))) {
        throw new EmailProviderError("invalid_request");
      }
      signal.throwIfAborted();
      const addresses = local ? [{ address: "127.0.0.1" }] : await lookup(host, { family: 4, all: true });
      const destination = addresses[0];
      if (!destination || (!local && addresses.some(item => ipaddr.parse(item.address).range() !== "unicast"))) {
        throw new EmailProviderError("invalid_request");
      }
      signal.throwIfAborted();
      client = new ImapFlow({
        host: destination.address, port, secure: true, servername: host,
        auth: { user: address, pass: password }, logger: false, disableAutoIdle: true,
        disableCompression: true, disableAutoEnable: true,
        connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 15_000,
        tls: { minVersion: "TLSv1.2", rejectUnauthorized: true,
          checkServerIdentity: (_name, cert) => checkServerIdentity(host, cert),
          ...(local ? { ca: fixture.ca } : {}) }
      });
      client.on("error", () => {});
      signal.addEventListener("abort", close, { once: true });
      await client.connect();
      const mailbox = await client.mailboxOpen("INBOX", { readOnly: true });
      if (!mailbox.readOnly || !mailbox.uidValidity || !positiveUid(mailbox.uidNext - 1)) {
        throw new EmailProviderError("unavailable");
      }
      const result = await run(client, String(mailbox.uidValidity), mailbox.uidNext - 1);
      signal.throwIfAborted();
      return result;
    } catch (error) {
      if (signal.aborted) throw new EmailProviderError("cancelled");
      if (error instanceof EmailProviderError) throw error;
      if (typeof error === "object" && error && "authenticationFailed" in error && error.authenticationFailed) {
        throw new EmailProviderError("reconnect");
      }
      throw new EmailProviderError("retryable");
    } finally {
      signal.removeEventListener("abort", close);
      close();
    }
  }

  async function read(client: ImapFlow, location: EmailLocation, receivedAt: string) {
    const value = await client.fetchOne(location.id, { source: { start: 0, maxLength: maximumSource + 1 } }, { uid: true });
    const body = value && String(value.uid) === location.id && value.source ? await extract(value.source) : null;
    return body ? { location, receivedAt, ...body } : null;
  }

  return {
    test: (credential: ImapCredential, signal: AbortSignal) => use(credential, signal, async () => {}),
    readPage: (credential: ImapCredential, request: EmailPageRequest) =>
      use(credential, request.signal, async (client, generation, upper): Promise<EmailPage> => {
        const binding = createHash("sha256").update(JSON.stringify([credential.host, credential.port, credential.address])).digest("hex");
        const previous = request.cursor ? decode(request.cursor, binding) : undefined;
        if (previous && previous.generation !== generation) throw new EmailProviderError("stale_generation");
        if (previous && (previous.upper > upper || (previous.mode !== request.mode &&
            (previous.uid !== previous.upper || request.mode !== "incremental")))) {
          throw new EmailProviderError("invalid_request");
        }
        const continuing = previous && previous.mode === request.mode &&
          (previous.uid < previous.upper || request.mode === "preview");
        const checkpoint: Checkpoint = continuing ? { ...previous } : {
          binding, generation, upper, uid: previous?.mode === "incremental" ? previous.uid : 0,
          mode: request.mode, replay: request.mode === "preview" || previous?.mode === "preview", since: previous?.mode === "preview" ? previous.since : request.since,
          until: request.until
        };
        let end = checkpoint.uid;
        const messages: EmailPage["messages"] = [];
        const unavailable: EmailPage["unavailable"] = [];
        const coarseSince = new Date(Date.parse(checkpoint.since) - 86_400_000);
        let span = Math.max(request.limit * 2, 128);
        for (let searches = 0; searches < 32 && end < checkpoint.upper; searches++) {
          request.signal.throwIfAborted();
          const start = end + 1;
          end = Math.min(checkpoint.upper, end + span);
          const found = await client.search({ uid: `${start}:${end}`, since: coarseSince }, { uid: true });
          if (!found || found.length > span || found.some(uid => !positiveUid(uid) || uid < start || uid > end)) {
            throw new EmailProviderError("retryable");
          }
          if (!found.length) {
            span = Math.min(span * 4, 8192);
            continue;
          }
          const ids = [...new Set(found)].sort((a, b) => a - b);
          if (ids.length > request.limit) end = ids[request.limit - 1]!;
          for (const uid of ids.slice(0, request.limit)) {
            request.signal.throwIfAborted();
            const location = { generation, id: String(uid) };
            const metadata = await client.fetchOne(location.id, { internalDate: true, size: true }, { uid: true });
            if (!metadata || metadata.uid !== uid) {
              unavailable.push({ location, reason: "missing" });
              continue;
            }
            const time = new Date(metadata.internalDate ?? "").getTime();
            if (!Number.isFinite(time)) {
              unavailable.push({ location, reason: "unsupported" });
              continue;
            }
            if (time < Date.parse(checkpoint.since) ||
                (checkpoint.mode === "preview" && time >= Date.parse(checkpoint.until))) continue;
            const receivedAt = new Date(time).toISOString();
            const message = metadata.size && metadata.size <= maximumSource ? await read(client, location, receivedAt) : null;
            if (message) messages.push(message);
            else unavailable.push({ location, receivedAt, reason: "unsupported" });
          }
          break;
        }
        checkpoint.uid = end;
        return { messages, unavailable, replay: Boolean(checkpoint.replay), complete: end === checkpoint.upper,
          cursor: Buffer.from(JSON.stringify(checkpoint)).toString("base64url") };
      }),
    original: (credential: ImapCredential, location: EmailLocation, signal: AbortSignal) =>
      use(credential, signal, async (client, generation) => {
        if (location.generation !== generation) throw new EmailProviderError("stale_generation");
        if (!/^[1-9][0-9]{0,9}$/.test(location.id) || !positiveUid(Number(location.id))) {
          throw new EmailProviderError("invalid_request");
        }
        const metadata = await client.fetchOne(location.id, { internalDate: true, size: true }, { uid: true });
        if (!metadata || String(metadata.uid) !== location.id || !metadata.size || metadata.size > maximumSource) {
          throw new EmailProviderError("unavailable");
        }
        const time = new Date(metadata.internalDate ?? "").getTime();
        const value = Number.isFinite(time) ? await read(client, location, new Date(time).toISOString()) : null;
        if (!value) throw new EmailProviderError("unavailable");
        return value;
      })
  };
}
