// The email of an inquiry must be confirmed by its owner before Admin creates the applicant: every later
// step (Applicant link, codes, branch invite) goes to that address. A changed address starts unconfirmed.
import type { Db, Row } from '../../lib/db.ts';
import { fail } from '../../lib/http.ts';
import { newToken, sendEmail } from './mailer.ts';

const RESEND_WAIT_MS = 60_000;
export const sameEmail = (a: unknown, b: unknown) => String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();

/** Emails a new confirmation link (the earlier link stops working). */
export async function sendConfirmation(db: Db, inquiry: Row, origin: string): Promise<void> {
  const { token, hash } = await newToken();
  await db.query(`update franchise_inquiries set email_confirm_hash = $2, email_confirmed_at = null where id = $1`, [inquiry.id, hash]);
  const name = inquiry.first_name || inquiry.lead_name;
  await sendEmail(db, {
    to: inquiry.email, kind: 'inquiry_confirmation', related_type: 'inquiry', related_id: inquiry.id,
    subject: `Franchise Titan: please confirm your email (${inquiry.lead_code})`,
    body: `Dear ${name},\n\nThank you for your interest in a Franchise Titan franchise. Your reference is ${inquiry.lead_code}.\n\nPlease confirm that this is your email address by opening this link:\n${origin.replace(/\/+$/, '')}/inquire/confirm/${token}\n\nWe send your schedule, documents and account invitation to this address, so we need your confirmation before we can continue with your application.\n\nIf you did not send an inquiry, please ignore this email.\n\nRespectfully,\nFranchise Titan`,
  });
}

export async function resendConfirmation(db: Db, inquiry: Row, origin: string): Promise<void> {
  if (!inquiry.email) fail('email', 'This inquiry has no email yet. Add it first.');
  if (inquiry.email_confirmed_at) fail('email', 'This email is already confirmed.');
  const [last] = await db.query(
    `select created_at from outbound_emails where kind = 'inquiry_confirmation' and related_type = 'inquiry' and related_id = $1 and lower(to_email) = lower($2) order by id desc limit 1`, [inquiry.id, inquiry.email],
  );
  if (last && Date.now() - new Date(last.created_at).getTime() < RESEND_WAIT_MS) fail('email', 'A confirmation was just sent. Wait a minute before sending it again.');
  await sendConfirmation(db, inquiry, origin);
}

/** The gate of Create applicant. */
export async function assertReadyForApplicant(db: Db, inquiry: Row): Promise<void> {
  if (!String(inquiry.email ?? '').trim()) fail('email', 'Add the email of this inquirer first. The applicant needs it for the schedule, the documents and the branch account.');
  if (!inquiry.email_confirmed_at) fail('email', 'The email is not confirmed yet. Ask the inquirer to open the confirmation link, or send it again.');
  const [other] = await db.query(
    `select applicant_code, full_name from applicants where lower(trim(email)) = lower(trim($1)) and archived_at is null and status <> 'rejected' and inquiry_id is distinct from $2 limit 1`, [inquiry.email, inquiry.id],
  );
  if (other) fail('email', `${other.full_name} (${other.applicant_code}) already uses this email. One email belongs to one applicant only.`);
  if ((await db.query(`select 1 from users where lower(email) = lower(trim($1)) limit 1`, [inquiry.email])).length) fail('email', 'This email already has a system account. Ask the inquirer for another email.');
}
