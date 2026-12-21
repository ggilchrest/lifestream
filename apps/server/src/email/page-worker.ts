import type { EmailCredential, EmailLocation, EmailMessage, EmailTriage, MailboxReader } from './contract.ts';

// Four inference admissions fit alongside a bounded mailbox fetch and the
// metadata commit within the page deadline.
const PAGE_LIMIT = 4;
const MAX_PAGE_TEXT = 512 * 1024;

export type EmailPageEntry =
  | { location: EmailLocation; unavailable: 'missing' | 'unsupported'; receivedAt?: string }
  | { message: EmailMessage; triage: EmailTriage };

export type EmailPageCommit = {
  from: string | null;
  to: string;
  complete: boolean;
  replay: boolean;
  entries: readonly EmailPageEntry[];
};

export function emailLocationKey(location: EmailLocation): string {
  if (!location.generation || !location.id || location.generation.length > 512 || location.id.length > 512) {
    throw Error('invalid_mail_location');
  }
  return JSON.stringify([location.generation, location.id]);
}

export async function processEmailPage(input: {
  mailbox: MailboxReader;
  credential: EmailCredential;
  mode: 'preview' | 'incremental';
  cursor: string | null;
  since: string;
  until: string;
  signal: AbortSignal;
  current: () => boolean;
  seen: (location: EmailLocation) => boolean;
  classify: (message: EmailMessage, signal: AbortSignal) => Promise<EmailTriage | undefined>;
  commit: (page: EmailPageCommit) => boolean | Promise<boolean>;
}): Promise<'committed' | 'deferred' | 'retired'> {
  const signal = AbortSignal.any([input.signal, AbortSignal.timeout(60_000)]);
  const current = () => !signal.aborted && input.current();
  if (!current()) return 'retired';
  const page = await input.mailbox.readPage(input.credential, {
    mode: input.mode, cursor: input.cursor, since: input.since, until: input.until, limit: PAGE_LIMIT,
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
  if (!current()) return 'retired';
  if (!page.cursor || page.cursor.length > 8192 || (!page.complete && page.cursor === input.cursor) ||
    page.messages.length + page.unavailable.length > PAGE_LIMIT ||
    page.messages.reduce((size, message) => size + Buffer.byteLength(message.text), 0) > MAX_PAGE_TEXT) {
    throw Error('invalid_mail_page');
  }
  const entries: EmailPageEntry[] = [];
  const processed = new Set<string>();
  const unseen = (location: EmailLocation) => {
    const key = emailLocationKey(location);
    if (processed.has(key)) throw Error('duplicate_mail_location');
    processed.add(key);
    return !input.seen(location);
  };
  for (const message of page.messages) {
    if (!unseen(message.location)) continue;
    const received = Date.parse(message.receivedAt);
    if (!Number.isFinite(received)) throw Error('invalid_mail_time');
    if (input.mode === 'preview' && (received < Date.parse(input.since) || received >= Date.parse(input.until))) continue;
    const triage = await input.classify(message, signal);
    if (!current()) return 'retired';
    if (!triage) return 'deferred';
    entries.push({ message, triage });
  }
  for (const item of page.unavailable) {
    if (unseen(item.location)) entries.push({
      location: item.location, unavailable: item.reason,
      ...(item.receivedAt !== undefined ? { receivedAt: item.receivedAt } : {}),
    });
  }
  return current() && await input.commit({
    from: input.cursor, to: page.cursor, complete: page.complete,
    replay: input.mode === 'preview' || page.replay !== false, entries,
  }) ? 'committed' : 'retired';
}
