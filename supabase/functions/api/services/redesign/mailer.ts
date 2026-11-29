// Every email the redesigned flow sends (inquiry confirmation, Applicant link codes) is written to
// outbound_emails first. When RESEND_API_KEY and MAIL_FROM are set (Supabase secrets), it is also sent
// through Resend; otherwise the row is the only copy (local development, or a provider not set up yet).
import type { Db, Row } from '../../lib/db.ts';

const env = (name: string): string | undefined => {
  const g = globalThis as Row;
  return g.Deno?.env?.get?.(name) ?? g.process?.env?.[name];
};

export const mailConfigured = () => Boolean(env('RESEND_API_KEY') && env('MAIL_FROM'));

export async function sendEmail(db: Db, mail: { to: string; subject: string; body: string; kind: string; related_type?: string; related_id?: number }): Promise<Row> {
  const [row] = await db.query(
    `insert into outbound_emails (to_email, subject, body, kind, related_type, related_id, provider) values ($1, $2, $3, $4, $5, $6, $7) returning *`,
    [mail.to, mail.subject, mail.body, mail.kind, mail.related_type ?? null, mail.related_id ?? null, mailConfigured() ? 'resend' : 'outbox'],
  );
  if (!mailConfigured()) {
    if ((globalThis as Row).process?.env?.NODE_ENV !== 'test') console.log(`[outbox] to ${mail.to}: ${mail.subject}\n${mail.body}\n`);
    return row;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { authorization: `Bearer ${env('RESEND_API_KEY')}`, 'content-type': 'application/json' },
      body: JSON.stringify({ from: env('MAIL_FROM'), to: [mail.to], subject: mail.subject, text: mail.body }),
    });
    if (!res.ok) throw new Error(`Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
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
