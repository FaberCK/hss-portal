import { expect } from '@playwright/test';

/** Base URL of the Mailpit API (dev SMTP sink). */
const MAILPIT_URL = process.env.MAILPIT_URL ?? 'http://localhost:8025';

/** The parts of a Mailpit message the tests read. */
export interface Mail {
  Subject: string;
  Text: string;
}

interface SearchResult {
  messages: { ID: string; Subject: string }[];
}

/**
 * Waits until Mailpit has a message to `to` whose subject matches, and returns it.
 * @param to Recipient address.
 * @param subject Expected subject (exact), or a predicate on it.
 */
export async function waitForMail(
  to: string,
  subject: string | ((subject: string) => boolean),
): Promise<Mail> {
  const matches = typeof subject === 'string' ? (s: string) => s === subject : subject;
  let id: string | undefined;
  await expect
    .poll(
      async () => {
        const query = encodeURIComponent(`to:"${to}"`);
        const response = await fetch(`${MAILPIT_URL}/api/v1/search?query=${query}`);
        const result = (await response.json()) as SearchResult;
        id = result.messages.find((message) => matches(message.Subject))?.ID;
        return id;
      },
      { message: `e-mail to ${to}`, timeout: 20_000 },
    )
    .toBeDefined();
  const response = await fetch(`${MAILPIT_URL}/api/v1/message/${id}`);
  return (await response.json()) as Mail;
}

/**
 * Extracts the link token (`#token=...`) from an e-mail.
 * @param mail Message read from Mailpit.
 */
export function linkToken(mail: Mail): string {
  const match = /#token=([\w-]+)/.exec(mail.Text);
  if (!match?.[1]) throw new Error('No link token in the e-mail');
  return match[1];
}
