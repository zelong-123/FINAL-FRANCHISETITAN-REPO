// Where a notification leads. The records in its data decide first, so a new kind of notification
// about an applicant, inquiry or supply request works without a change here; its type is the fallback.
//
// `page` is the page of the sidebar it belongs to (its icon and red dot); `path` and `state` open the
// record. The receiving page reads `state` (Inquiries, Activities, Supply requests, Branches).

/** Sessions that are still in Activities: an answer or a correction is due there. */
const IN_ACTIVITIES = /^(schedule_|activity_returned|activity_approved|activity_result)/;
const BY_TYPE = [
  [/^supply_request/, '/supply-requests'],
  [/^(branch|production)/, '/branches'],
  [/^inquiry/, '/inquiries'],
  [/^(schedule|activity)/, '/activities'],
  [/^(applica|franchisee|payment|loi|agreement|stage|clearance|requirement|brand|assessment|id_name|repeated_no_show)/, '/applicants'],
  [/^(user|account)/, '/users'],
];

export function notificationTarget(item) {
  const type = String(item?.type || '');
  const data = item?.data || {};
  const page = (path, over = {}) => ({ page: path, path, state: null, ...over });

  // A payload with its own address always wins.
  if (data.url) return page(`/${String(data.url).split(/[/?#]/)[1] || ''}`, { path: String(data.url), state: data.state ?? null });
  if (data.supply_request_id) return page('/supply-requests', { state: { focusSupplyRequestId: Number(data.supply_request_id) } });
  if (/^(branch|production)/.test(type)) {
    return page('/branches', { state: data.location_id || data.branch_code ? { focusBranch: { id: Number(data.location_id) || null, code: data.branch_code ?? null } } : null });
  }
  // Handed to someone else: this user can no longer open the record.
  if (type === 'applicant_unassigned') return page('/applicants');
  if (IN_ACTIVITIES.test(type) && (data.applicant_id || data.activity_id)) {
    return page('/activities', {
      path: data.applicant_id ? `/activities?applicant=${Number(data.applicant_id)}` : '/activities',
      state: { focusActivityId: Number(data.activity_id) || null, focusApplicantId: Number(data.applicant_id) || null },
    });
  }
  if (data.applicant_id) return page('/applicants', { path: `/applicants/${Number(data.applicant_id)}` });
  if (data.inquiry_id) return page('/inquiries', { state: { focusInquiryId: Number(data.inquiry_id) } });
  const found = BY_TYPE.find(([pattern]) => pattern.test(type));
  return found ? page(found[1]) : null;
}

/** The sidebar page a notification belongs to, or null. */
export const notificationPage = (item) => notificationTarget(item)?.page ?? null;

const dayKey = (value) => new Date(value).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' });

/** The rows under Today, Yesterday and Earlier, in the order they came. */
export function groupByDay(items = [], now = new Date()) {
  const today = dayKey(now);
  const yesterday = dayKey(new Date(now).getTime() - 86400000);
  const groups = [];
  for (const item of items) {
    const key = dayKey(item.created_at);
    const label = key >= today ? 'Today' : key === yesterday ? 'Yesterday' : 'Earlier';
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(item); else groups.push({ label, items: [item] });
  }
  return groups;
}

/** "11:22 PM" under Today and Yesterday; "Dec 12" before that (with the year when it is another one). */
export function notificationTime(value, now = new Date()) {
  const zone = { timeZone: 'Asia/Manila' };
  if (dayKey(value) >= dayKey(new Date(now).getTime() - 86400000)) return new Date(value).toLocaleTimeString('en-US', { ...zone, hour: 'numeric', minute: '2-digit' });
  return new Date(value).toLocaleDateString('en-US', { ...zone, month: 'short', day: 'numeric', ...(dayKey(value).slice(0, 4) === dayKey(now).slice(0, 4) ? {} : { year: 'numeric' }) });
}
