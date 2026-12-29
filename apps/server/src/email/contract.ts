import type { EmailProviderOptions, EmailProviders } from './providers/index.ts';
export type { EmailCredential, EmailLocation, EmailMessage, OAuthAttempt, OAuthCredential, OAuthProvider } from './providers/index.ts';

export type MailboxReader = Pick<EmailProviders, 'test' | 'readPage' | 'original'>;
export type MailboxProviders = EmailProviders;
export type MailboxProviderFactory = (rotate: NonNullable<EmailProviderOptions['rotate']>) => MailboxProviders;

export type EmailClassification = 'briefing' | 'urgent' | 'no_signal' | 'review';
export type EmailCoverage = {
  /** Half-open offsets into the original decoded message, never concatenated text. */
  start:number;end:number;sourceLength:number;partial:boolean;omittedHistory:boolean;
  action?:{start:number;end:number;verb:string};
};
export type EmailFeedback = 'important' | 'not_important';
export type EmailTriage = {
  classification: EmailClassification;
  deadline: string | null;
  why?: string;
  coverage?:EmailCoverage;
};
