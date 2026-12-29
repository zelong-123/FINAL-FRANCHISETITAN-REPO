// How an account's status reads in User management (and the Archive). Pure, so it is tested.

const STYLES = {
  invited: { color: '#fb923c', background: 'rgba(251, 146, 60, 0.12)', borderColor: 'rgba(251, 146, 60, 0.4)' },
  expired: { color: '#fbbf24', background: 'rgba(251, 191, 36, 0.12)', borderColor: 'rgba(251, 191, 36, 0.4)' },
  declined: { color: '#f87171', background: 'rgba(248, 113, 113, 0.12)', borderColor: 'rgba(248, 113, 113, 0.4)' },
};

const when = (value) => new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

/** The year only when it is not this year. */
const seenAt = (value) => new Date(value).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', ...(new Date(value).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });

/**
 * { key, label, detail, style }: an invitation nobody accepted shows Invited / Expired / Declined;
 * a suspension shows its end; otherwise the account itself: Active (may sign in, with its last activity) or
 * Inactive (deactivated by an Admin).
 */
export function accountBadge(user, presence = {}) {
  const state = user.invite_state;
  if (state === 'invited') return { key: 'invited', label: 'Invited', detail: user.invited_at ? `Invite sent ${when(user.invited_at)}` : null, style: STYLES.invited };
  if (state === 'expired') return { key: 'expired', label: 'Expired', detail: 'The invite link expired: resend it', style: STYLES.expired };
  if (state === 'declined') return { key: 'declined', label: 'Declined', detail: 'They declined the invitation', style: STYLES.declined };
  if (user.account_status === 'suspended') {
return { key: 'suspended', label: 'Suspended', detail: user.suspended_until ? `Until ${when(user.suspended_until)}` : 'Until an Admin lifts it', style: undefined };
  }
  if (user.account_status === 'inactive') return { key: 'inactive', label: 'Inactive', detail: null, style: undefined };
  const seen = presence.is_online ? 'Online now' : presence.last_active ? `Last active ${seenAt(presence.last_active)}` : null;
  return { key: 'active', label: 'Active', detail: seen, style: undefined };
}

/** "YYYY-MM-DDTHH:MM" in the browser's own time, for <input type="datetime-local">. */
export function localDateTimeInput(date = new Date()) {
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60000).toISOString().slice(0, 16);
}

/** When a suspension of `count` days, weeks or months that starts `from` ends. Jan 31 + 1 month = Feb 28. */
export function suspensionEnd(count, unit, from = new Date()) {
  const end = new Date(from);
  if (unit === 'months') {
    const day = end.getDate();
    end.setDate(1);
    end.setMonth(end.getMonth() + count);
    end.setDate(Math.min(day, new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate()));
  } else end.setDate(end.getDate() + count * (unit === 'weeks' ? 7 : 1));
  return end;
}
