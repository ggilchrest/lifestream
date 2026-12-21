import type { EmailProviderOptions, EmailProviders } from './providers/index.ts';
export type { EmailCredential, EmailLocation, EmailMessage, OAuthAttempt, OAuthCredential, OAuthProvider } from './providers/index.ts';

export type MailboxReader = Pick<EmailProviders, 'test' | 'readPage' | 'original'>;
export type MailboxProviders = EmailProviders;
export type MailboxProviderFactory = (rotate: NonNullable<EmailProviderOptions['rotate']>) => MailboxProviders;

export type EmailClassification = 'briefing' | 'urgent' | 'no_signal';
export type EmailFeedback = 'important' | 'not_important';
export type EmailTriage = {
  classification: EmailClassification;
  deadline: string | null;
  why?: string;
};
