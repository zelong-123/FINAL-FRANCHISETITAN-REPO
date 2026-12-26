// One place for what the Inquiries screens call things and how they colour them (tones: src/tailwind.css).
export const STATUS = {
  new: ['New', 'tone-new'],
  endorsed: ['Endorsed', 'tone-endorsed'],
  converted: ['Applicant', 'tone-applicant'],
};
/** What a New lead still needs, under its status (from its contact log, `contact_state`). */
export const NEW_HINT = { none: 'No contact yet', reached: 'Ready to endorse', not_interested: 'Not interested' };
/** The status each role works on first: the default view, the sidebar number and the first card agree on it. */
export const NEEDS_ACTION = { marketing: 'new', admin: 'endorsed' };

/** Age of an inquiry: under 7 days quiet, 7 to 14 amber, over 14 red. */
export const AGE_AMBER_DAYS = 7;
export const AGE_RED_DAYS = 14;
export const ageTone = (days) => (days > AGE_RED_DAYS ? 'tone-red tone-text' : days >= AGE_AMBER_DAYS ? 'tone-amber tone-text' : 'text-text-secondary');

/** A lead worked on within the hour is highlighted, at the top of the table. */
export const RECENT_MS = 60 * 60_000;
export const agoText = (ms) => (ms < 60_000 ? 'just now' : `${Math.floor(ms / 60_000)} min ago`);
export const daysAgo = (d) => (d ? Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000)) : 0);

const SOURCE_LABEL = { gmail: 'Email', walk_in: 'Walk-in', call: 'Call', other: 'Other' };
export const sourceLabel = (s) => { const t = SOURCE_LABEL[s] ?? String(s ?? '—').replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1); };
export const locationLabel = (r) => (r.no_preferred_location ? 'No location yet'
  : r.preferred_location ? [r.preferred_location.barangay, r.preferred_location.city].filter(Boolean).join(', ') : (r.preferred_franchise_location ?? '—'));
export const brandLabel = (r) => r.preferred_brand?.name ?? 'Not sure yet';
