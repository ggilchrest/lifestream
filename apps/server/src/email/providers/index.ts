import { imapProvider } from "./imap.ts";
import { oauthProvider } from "./oauth.ts";

export type OAuthProvider = "gmail" | "outlook";
export type ImapCredential = { provider: "imap"; address: string; host: string; port: number; password: string };
export type OAuthCredential = { provider: OAuthProvider; address: string; refreshToken: string; subject: string };
export type EmailCredential = ImapCredential | OAuthCredential;
export type EmailLocation = { generation: string; id: string };
export type EmailMessage = { location: EmailLocation; sender: string; subject: string; receivedAt: string; text: string };
export type EmailUnavailable = { location: EmailLocation; reason: "missing" | "unsupported"; receivedAt?: string };
export type EmailPage = { messages: EmailMessage[]; unavailable: EmailUnavailable[]; replay?: boolean; cursor: string; complete: boolean };
export type EmailPageRequest = { mode: "preview" | "incremental"; cursor: string | null; since: string; until: string; limit: number; signal: AbortSignal };
export type EmailProviderErrorCode = "reconnect" | "stale_generation" | "unavailable" | "retryable" | "invalid_request" | "cancelled";

export class EmailProviderError extends Error {
  constructor(readonly code: EmailProviderErrorCode) {
    super(code);
    this.name = "EmailProviderError";
  }
}

export type OAuthClient = { clientId: string; clientSecret: string; redirectUri: string };
export type OAuthAttempt = { provider: OAuthProvider; state: string; verifier: string; authorizationUrl: string };
export type EmailProviderOptions = {
  imapDestinations?: readonly { host: string; port: number }[];
  fixtureImap?: { host: string; port: number; ca: string };
  oauthClients?: Partial<Record<OAuthProvider, OAuthClient>>;
  fetch?: typeof globalThis.fetch;
  rotate?: (previous: OAuthCredential, replacement: OAuthCredential, signal: AbortSignal) => Promise<void>;
};

export interface EmailProviders {
  available(provider: EmailCredential["provider"]): boolean;
  test(credential: EmailCredential, signal: AbortSignal): Promise<void>;
  readPage(credential: EmailCredential, request: EmailPageRequest): Promise<EmailPage>;
  original(credential: EmailCredential, location: EmailLocation, signal: AbortSignal): Promise<EmailMessage>;
  startOAuth(provider: OAuthProvider): OAuthAttempt;
  exchangeOAuth(attempt: OAuthAttempt, state: string, code: string, signal: AbortSignal): Promise<OAuthCredential>;
}


export function createEmailProviders(options: EmailProviderOptions = {}): EmailProviders {
  const imap = imapProvider(options);
  const oauth = oauthProvider(options);
  async function safe<T>(signal: AbortSignal, action: () => Promise<T>): Promise<T> {
    try {
      signal.throwIfAborted();
      const value = await action();
      signal.throwIfAborted();
      return value;
    } catch (error) {
      if (signal.aborted) throw new EmailProviderError("cancelled");
      if (error instanceof EmailProviderError) throw error;
      throw new EmailProviderError("retryable");
    }
  }
  return {
    available: provider => provider === "imap" ? Boolean(options.fixtureImap || options.imapDestinations?.length) : oauth.available(provider),
    test: (credential, signal) => safe(signal, () => credential.provider === "imap" ?
      imap.test(credential, signal) : oauth.test(credential, signal)),
    readPage: (credential, request) => safe(request.signal, () => {
      const { since, until, mode, limit } = request;
      if (!Number.isFinite(Date.parse(since)) || !Number.isFinite(Date.parse(until)) ||
          Date.parse(since) >= Date.parse(until) || !Number.isInteger(limit) || limit < 1 || limit > 100 ||
          (mode !== "preview" && mode !== "incremental")) throw new EmailProviderError("invalid_request");
      return credential.provider === "imap" ? imap.readPage(credential, request) : oauth.readPage(credential, request);
    }),
    original: (credential, location, signal) => safe(signal, () => credential.provider === "imap" ?
      imap.original(credential, location, signal) : oauth.original(credential, location, signal)),
    startOAuth: oauth.startOAuth,
    exchangeOAuth: (attempt, state, code, signal) =>
      safe(signal, () => oauth.exchangeOAuth(attempt, state, code, signal))
  };
}
