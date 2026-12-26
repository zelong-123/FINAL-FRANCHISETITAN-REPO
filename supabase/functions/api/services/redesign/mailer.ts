// Every email the redesigned flow sends (inquiry confirmation, Applicant link codes) is written to
// outbound_emails first, then sent through a provider when one is set up as Supabase secrets:
//   Brevo:  BREVO_API_KEY + MAIL_FROM   (free 300/day; a verified Gmail sender works, no domain needed)
//   Resend: RESEND_API_KEY + MAIL_FROM  (needs a verified domain to send to anyone)
// MAIL_FROM is "Franchise Titan <address@example.com>" or just the address. With no provider the row is
// the only copy (local development): the dev API prints it as [outbox].
import type { Db, Row } from '../../lib/db.ts';

const env = (name: string): string | undefined => {
  const g = globalThis as Row;
  return g.Deno?.env?.get?.(name) ?? g.process?.env?.[name];
};

/** Which provider sends mail: 'brevo', 'resend' or null (outbox only). Brevo wins when both are set. */
export const mailProvider = (): 'brevo' | 'resend' | null => (!env('MAIL_FROM') ? null : env('BREVO_API_KEY') ? 'brevo' : env('RESEND_API_KEY') ? 'resend' : null);
export const mailConfigured = () => mailProvider() !== null;

/** "Franchise Titan <ft@gmail.com>" -> { name, email }. */
export function parseFrom(from: string): { name: string; email: string } {
  const m = /^\s*(.*?)\s*<\s*([^>]+?)\s*>\s*$/.exec(from);
  return m ? { name: m[1].replace(/^"|"$/g, '') || 'Franchise Titan', email: m[2] } : { name: 'Franchise Titan', email: from.trim() };
}

async function deliver(provider: 'brevo' | 'resend', mail: { to: string; subject: string; body: string; html?: string }) {
  const from = env('MAIL_FROM')!;
  const res = provider === 'brevo'
    ? await fetch('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: { 'api-key': env('BREVO_API_KEY')!, accept: 'application/json', 'content-type': 'application/json' },
      body: JSON.stringify({ sender: parseFrom(from), to: [{ email: mail.to }], subject: mail.subject, textContent: mail.body, ...(mail.html ? { htmlContent: mail.html } : {}) }),
    })
    : await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env('RESEND_API_KEY')}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from, to: [mail.to], subject: mail.subject, text: mail.body, ...(mail.html ? { html: mail.html } : {}) }),
    });
  if (!res.ok) throw new Error(`${provider} ${res.status}: ${(await res.text()).slice(0, 300)}`);
}

export async function sendEmail(db: Db, mail: { to: string; subject: string; body: string; html?: string; kind: string; related_type?: string; related_id?: number }): Promise<Row> {
  // Reserved test domains (the demo people) exist nowhere: kept in the outbox, never sent.
  const provider = /@(.+\.)?(example\.(com|net|org)|test|local)$|\.(test|local)$/i.test(mail.to) ? null : mailProvider();
  const [row] = await db.query(
    `insert into outbound_emails (to_email, subject, body, kind, related_type, related_id, provider) values ($1, $2, $3, $4, $5, $6, $7) returning *`,
    [mail.to, mail.subject, mail.body, mail.kind, mail.related_type ?? null, mail.related_id ?? null, provider ?? 'outbox'],
  );
  if (!provider) {
    if ((globalThis as Row).process?.env?.NODE_ENV !== 'test') console.log(`[outbox] to ${mail.to}: ${mail.subject}\n${mail.body}\n`);
    return row;
  }
  try {
    await deliver(provider, mail);
    await db.query(`update outbound_emails set sent_at = now() where id = $1`, [row.id]);
  } catch (error) {
    await db.query(`update outbound_emails set error = $2 where id = $1`, [row.id, String((error as Error).message ?? error).slice(0, 500)]);
  }
  return row;
}

/** A random URL-safe token and its SHA-256 (only the hash is stored). */
export async function newToken(bytes = 24): Promise<{ token: string; hash: string }> {
  const raw = crypto.getRandomValues(new Uint8Array(bytes));
  const token = btoa(String.fromCharCode(...raw)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return { token, hash: await sha256(token) };
}

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** "z•••••.ferrer@email.com": enough for the person to recognise, not enough to read off a screen. */
export function maskEmail(email: string): string {
  const [user, domain] = String(email).split('@');
  if (!domain) return email;
  return `${user.slice(0, 1)}•••••@${domain}`;
}
