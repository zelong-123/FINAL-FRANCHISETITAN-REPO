// How the Branches page names, sorts and colours a branch. Display only: the stored names are not
// changed, and the full name stays in tooltips, labels and the search.
export const COUNT_AMBER_DAYS = 3; // the server's stale rule (STALE_COUNT_DAYS), sent as summary.stale_count_days
export const COUNT_RED_DAYS = 14;

const squash = (value) => String(value ?? '').replace(/\s+/g, ' ').trim();
const plain = (value) => squash(value).toLowerCase().replace(/\bcity( of)?\b/g, '').replace(/[^a-z0-9ñ]+/g, ' ').trim();
const escapeRe = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * { title: "City – Branch name", subtitle: "Region", fullName }.
 * The brand is left out (the logo shows it) and so is a place that is written twice. The stored name is
 * one text ("Kkopi Makati City – Poblacion", "[DEMO] Kkopi · Makati"), so it is taken apart here.
 * TODO: read the branch's own part of the name from its own field once the API has one.
 */
export function getBranchDisplay(branch, brandLabel = '') {
  const fullName = squash(branch?.name);
  let rest = fullName.replace(/^\[demo\]\s*/i, '');
  for (const label of [brandLabel, branch?.brand?.name, branch?.preferred_branch_type].map(squash).filter(Boolean)) {
    const without = rest.replace(new RegExp(`^${escapeRe(label)}(?=$|[\\s·–—-])[\\s·–—-]*`, 'i'), '');
    if (without !== rest) { rest = without; break; }
  }
  const label = squash(branch?.location_label);
  const city = squash(branch?.city) || label.split(',')[0].trim();
  const region = label ? label.split(',').map(squash).filter((part) => part && plain(part) !== plain(city)).join(', ') : '';
  // " – ", " · " and " - " separate the parts; a hyphen inside a word ("I-A") does not.
  const parts = rest.split(/\s+[–—·-]\s+/).map(squash).filter(Boolean).filter((part) => plain(part) !== plain(city));
  // "Makati City Poblacion", without a separator: the city in front is still the city.
  if (parts.length && city) {
    const lead = new RegExp(`^${escapeRe(city)}\\s+`, 'i');
    parts[0] = parts[0].replace(lead, '') || parts[0];
  }
  const own = parts.join(' – ');
  const title = [city, own].filter(Boolean).join(' – ') || fullName || 'Branch';
  return { title, subtitle: region || (label ? '' : 'Location not set'), fullName: fullName || title };
}

/** Counts of a branch's materials: critical includes no stock. */
export function branchHealth(branch) {
  const total = Number(branch?.materials_count || 0);
  const critical = Number(branch?.critical_stock_count || 0) + Number(branch?.out_of_stock_count || 0);
  const low = Number(branch?.low_stock_count || 0);
  return { total, low, critical, ok: Math.max(0, total - low - critical) };
}

/** Archived, Critical, Low, Healthy, or No inventory: label, tone (src/tailwind.css) and sort rank. */
export function branchStatus(branch) {
  if (branch?.archived_at) return { key: 'archived', label: 'Archived', tone: 'tone-slate', rank: 4 };
  switch (branch?.stock_status) {
    case 'out': case 'critical': return { key: 'critical', label: 'Critical', tone: 'tone-rose', rank: 0 };
    case 'low': return { key: 'low', label: 'Low', tone: 'tone-amber', rank: 1 };
    case 'ok': return { key: 'ok', label: 'Healthy', tone: 'tone-endorsed', rank: 2 };
    default: return { key: 'none', label: 'No inventory', tone: 'tone-slate', rank: 3 };
  }
}

/** Critical, Low, Healthy, Archived; in each group the branch counted longest ago comes first. */
export function sortNeedsAttention(branches) {
  const counted = (b) => (b.last_count_at ? new Date(b.last_count_at).getTime() : 0);
  return [...branches].sort((a, b) => branchStatus(a).rank - branchStatus(b).rank || counted(a) - counted(b) || squash(a.name).localeCompare(squash(b.name)));
}

export function countTone(lastCountAt, amberDays = COUNT_AMBER_DAYS, now = Date.now()) {
  if (!lastCountAt) return 'tone-red tone-text';
  const days = (now - new Date(lastCountAt).getTime()) / 86_400_000;
  return days > COUNT_RED_DAYS ? 'tone-red tone-text' : days >= amberDays ? 'tone-amber tone-text' : 'text-text';
}
