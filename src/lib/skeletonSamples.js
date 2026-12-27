// Sample data that gives the loading views their shape (components/SkeletonView.jsx). None of it is ever read:
// the texts are hidden behind bars, only their lengths and the number of rows count.
const AT = '2026-01-01T09:00:00+08:00';
const list = (length, make) => Array.from({ length }, (_, i) => make(i));
const NAMES = ['Sample Applicant', 'Sample Name', 'Longer Sample Applicant', 'Applicant Name'];

/** The last list of Applicant monitoring, so a record opened from it loads in the shape of its own stage. */
export const lastApplicants = { user: null, data: null };

export const STAGES = [
  { key: 'orientation', number: 2, label: 'Orientation & Tasting', short: 'Orientation' }, { key: 'application', number: 3, label: 'Application', short: 'Application' },
  { key: 'loi_site', number: 4, label: 'LOI & Site Assessment', short: 'LOI & Site' }, { key: 'payment', number: 5, label: 'Franchise Agreement', short: 'Agreement' },
  { key: 'training', number: 6, label: 'Setup & Training', short: 'Training' }, { key: 'activation', number: 7, label: 'Branch Account & Activation', short: 'Activation' },
  { key: 'active', number: null, label: 'Active franchisee', short: 'Active' },
];
const applicant = (i, stage = STAGES[i % 3]) => ({
  id: -1 - i, code: 'APL-2026-00000', name: NAMES[i % 4], brand: 'Brand name', brand_id: 1, sales: 'Sales user', stage: stage.key, stage_label: stage.label, stage_short: stage.short,
  stage_number: stage.number, stage_index: 0, days_in_stage: 10, days_as_applicant: 40, waiting_on: ['Sales', 'Applicant', 'Admin'][i % 3], next_action: 'What the stage needs next', checklist: [],
});
export const APPLICANTS = {
  stages: STAGES, thresholds: { overdue_days: 0, stalled_days: 0 }, queues: { sessions_today: 1, sessions_list: '' },
  rows: list(24, (i) => applicant(i, STAGES[i % 6])),
};

/** The Applicant record and the Application Detail, from the list's row when it is known. */
export function sampleRecord(id, role) {
  const row = lastApplicants.data?.rows?.find((r) => Number(r.id) === Number(id)) ?? applicant(0);
  const at = Math.max(0, STAGES.findIndex((s) => s.key === row.stage));
  const past = (key) => at > STAGES.findIndex((s) => s.key === key);
  const done = (key) => past(key) || (row.stage === key && row.checklist.some((i) => i.done));
  const items = row.checklist.length ? row.checklist : [0, 1].map((k) => ({ key: `sample-${k}`, label: 'What this stage needs', detail: 'The state of this item, in a few words', done: false, by: 'sales' }));
  const signed = [['application', done('application')], ['loi', done('loi_site')], ['agreement', done('payment')]].filter(([, on]) => on)
    .map(([kind], i) => ({ id: i, kind, version: 1, method: 'esign', signed_at: AT, otp_contact: 'applicant@example.com', opened_by_me: true }));
  const slots = [['front', 'Front view'], ['traffic', 'Foot traffic'], ['inside', 'Inside the space'], ['neighbours', 'Nearby stores']].map(([key, label]) => ({ key, label, tip: 'What the photo shows' }));
  const photos = done('loi_site') ? slots.map((s, i) => ({ id: -1 - i, original_name: 'photo.png', opened_by_me: true })) : [];
  return {
    ...row, id: Number(id), closed: false,
    applicant: { code: row.code, full_name: row.name, phone: '0917 000 0000', email: 'applicant@example.com', residence: 'Barangay, City, Province name', preferred: 'Barangay, City, Province name', brand: row.brand, created_at: AT },
    inquiry: { lead_code: 'LD-2026-00000', source: 'facebook', submitted_via: 'form', inquiry_date: '2026-01-01', created_at: AT, brand: row.brand, budget_range: 'Sample budget', preferred_text: 'Barangay, City, Province name', message: 'A short message', encoded_by: 'Staff name', endorsed_to: 'Staff name', contacts: [] },
    stages: STAGES.slice(0, 6).map((s, i) => ({
      ...s, state: i < at ? 'done' : i === at ? 'current' : 'locked', submission: i === at ? row.submission ?? null : null,
      items: i === at ? items : [{ label: 'What this stage needs', detail: '', done: i < at }],
      ...(i === at && ['orientation', 'training'].includes(s.key) ? { session: { status: 'Not booked', starts_at: null, can_book: role !== 'logistics', can_log: false } } : {}),
    })),
    signed, links: [], follow_ups: [], missed_sessions: {}, loi_outdated: false, valid_id: null, application: null, franchisee: null, branch: null,
    history: list(6, (i) => ({ id: i, event: 'stage_entered', at: AT, by: 'Staff name' })),
    site: { slots, photos, photo_ids: Object.fromEntries(photos.map((p, i) => [slots[i].key, p.id])), text: 'Street, Barangay, City, Province name', site_type: 'Mall kiosk', floor_area_sqm: 10, min_area: 5, types: [], complete: true, missing: [], nearby: null, same_site: [] },
    clearance: at >= 3 ? { state: 'none', done: false, label: 'Not yet cleared', files: [], row: null } : null,
    branch_preview: { name: 'Brand Branch City Name', address: 'Street, Barangay, City, Province name' },
    review: { files: list(row.stage === 'loi_site' ? 5 : 2, (i) => ({ kind: 'document', id: i, label: 'File', opened: true })), unopened: 0 },
  };
}

const DAY = 86_400_000;
/** Sessions on their own days, one with several applicants. */
export const SESSIONS = {
  counts: { awaiting_approval: 1, needs_log: 1, overdue: 1, today: 1, waiting_admin: 1, requests: 1, not_approved: 0 },
  rows: [0, 0, 1, 1, 2, 3, 3, 4, 5].map((day, i) => {
    const starts = new Date(`${new Date(Date.now() + (day + 1) * DAY).toISOString().slice(0, 10)}T0${1 + (i % 2) * 4}:00:00Z`);
    return {
      id: -1 - i, applicant_id: -1 - i, activity_type: i % 4 === 3 ? 'training' : 'orientation', type_label: i % 4 === 3 ? 'Crew training' : 'Orientation & Tasting',
      starts_at: starts.toISOString(), ends_at: new Date(starts.getTime() + 2 * 3_600_000).toISOString(), venue: 'Main Office (In-person)', handler: 'Sales user', brand: 'Brand name',
      full_name: NAMES[i % 4], applicant_code: 'APL-2026-00000', live_status: 'Scheduled', news: null, request: null, change: null,
    };
  }),
};
export const sampleSession = (row) => {
  const base = row ?? { activity_type: 'orientation', status: 'confirmed', start_at: AT, end_at: '2026-01-01T11:00:00+08:00', brand: null, handler: { full_name: 'Sales user' }, venue: 'Main Office (In-person)', active_participants: [{}, {}] };
  return {
    activity_label: base.activity_type === 'training' ? 'Training' : 'Orientation/Tasting', occupancy: '1/5', history: [], ...base,
    active_participants: (base.active_participants ?? []).map((p, i) => ({ id: i, attendance_status: 'scheduled', applicant: { full_name: 'Sample Applicant', applicant_code: 'APL-2026-00000' }, ...p })),
  };
};

const BRANDS = ['Daily Dash', 'Kkopi', 'GoDo', 'La Pasta'];
export const BRANCHES = {
  summary: { active_branches: 10, with_portal_account: 10, materials_tracked: 100, open_requests: 10, low_stock_items: 10, critical_stock_items: 10, stale_branches: 1, stale_count_days: 7 },
  branches: list(11, (i) => ({
    id: -1 - i, name: `${BRANDS[i % 4]} ${['Sample City', 'Longer Sample City'][i % 2]} – Barangay`, brand: { name: BRANDS[i % 4], code: BRANDS[i % 4] }, city: 'Sample City', province: 'Metro Manila (NCR)', location_label: 'Sample City, Metro Manila (NCR)',
    materials_count: 15, low_stock_count: 2, critical_stock_count: 1, out_of_stock_count: 0, stock_status: 'low', open_request_count: 1, last_count_at: new Date(Date.now() - 2 * DAY).toISOString(), is_active: true, is_demo: false, archived_at: null,
  })),
};
/** What one branch's page shows; `branch` (its row in the list) says how many of each. */
export function sampleOperations(branch) {
  const critical = Number(branch?.critical_stock_count ?? 1); const low = Number(branch?.low_stock_count ?? 2); const total = Number(branch?.materials_count ?? 15);
  const status = (i) => (i < critical ? 'critical' : i < critical + low ? 'low' : 'ok');
  return {
    branch: { ...branch, brand: { name: branch?.brand?.name } }, server_time: AT, thresholds: {},
    inventory: list(total, (i) => ({ id: -1 - i, name: ['Sample material', 'Longer material name'][i % 2], unit: 'pcs', source: 'Warehouse', category: 'Category', on_hand: 10, on_hand_display: '100 pcs', low_level: 5, critical_level: 2, low_level_display: '30 pcs', critical_level_display: '10 pcs', status: status(i), last_counted_at: branch?.last_count_at ?? AT, levels_source: 'set' })),
    active_requests: list(Number(branch?.open_request_count ?? 1), (i) => ({ id: -1 - i, request_number: 'FT-20260101-XXXXXX', status: 'scheduled', target_delivery_date: '2026-01-01', items: [{ name: 'Sample material' }, { name: 'Sample material' }] })),
    needs_attention: list(critical + low, (i) => ({ material_id: -1 - i, label: ['Sample material', 'Longer material name'][i % 2], status: status(i), on_hand: 10, unit: 'pcs', low_level: 30, critical_level: 10 })),
    deliveries: list(5, (i) => ({ id: -1 - i, request_number: 'FT-20260101-XXXXXX', delivered_at: new Date(new Date(AT).getTime() - i * DAY).toISOString(), item_count: 4, items: list(4, () => ({ name: 'Sample material', unit: 'pcs', quantity: 10 })) })),
  };
}
export const stockAlerts = (kind) => list(10, (i) => ({ id: -1 - i, material_id: i, branch_id: 0, branch_name: 'Brand Branch City Name', material_name: 'Sample material', name: 'Sample material', label: 'Sample material', status: kind === 'low' ? 'low' : 'critical', on_hand: 10, unit: 'pcs', low_level: 30, critical_level: 10, on_hand_display: '10 pcs', low_level_display: '30 pcs', critical_level_display: '10 pcs', stock_status_changed_at: AT, source: 'sales' }));

export const PRODUCTS = list(10, (i) => ({ id: -1 - i, name: ['Sample product', 'Longer product name'][i % 2], sku: 'BRAND-PRODUCT-0001', brand: { name: 'Daily Dash' }, ingredients: [{ id: 1 }, { id: 2 }], recipe_complete: true, is_active: true }));
export const STOCK_ITEMS = list(10, (i) => ({ id: -1 - i, name: ['Sample material', 'Longer material name'][i % 2], category: 'Category name', sku: 'BRAND-ITEM-0001', unit: 'pcs', quantity: 1000, reorder_level: 100, status: 'normal', last_activity_at: AT, added_at: AT }));
export const PAGE_META = { current_page: 1, last_page: 4, per_page: 10, total: 40 };

// ---- Accounts, history and settings ----
export const USERS = list(5, (i) => ({
  id: -1 - i, full_name: NAMES[i % 4], email: 'sample.name@example.com', user_code: 'USR-2026-00000', role: 'marketing', account_status: 'active', created_at: AT,
  invite_state: null, presence: { is_online: false, time_in: AT, time_out: AT, last_active: AT },
}));
export const HISTORY = list(10, (i) => ({
  id: -1 - i, first_name: 'Sample', last_name: ['Name', 'Longer name'][i % 2], lead_name: NAMES[i % 4], source: ['facebook', 'walk_in', 'referral'][i % 3], concept: 'Brand name',
  preferred_brand: { name: 'Brand name' }, encoded_by: { full_name: 'Marketing user', user_code: 'USR-2026-00000' }, created_at: AT, archived_at: AT, endorsed_at: AT,
}));
export const ARCHIVE = Object.fromEntries(['users', 'inquiries', 'applicants'].map((key) => [key, { count: 10, items: list(6, (i) => ({
  id: -1 - i, label: NAMES[i % 4], detail: 'sample.name@example.com · Brand name', badge: 'facebook', archived_at: AT, archived_by: 'System Administrator', reason: null,
})) }]));
const TEMPLATES = ['loi', 'agreement', 'declaration', 'privacy'];
export const PIPELINE_SETTINGS = {
  templates: TEMPLATES.map((kind, i) => ({ id: -1 - i, kind, version: 1, body: '', is_sample: kind === 'agreement', is_active: true, created_at: AT, created_by: null, used: 0 })),
  brands: list(4, (i) => ({ id: -1 - i, name: 'Brand name', min_floor_area_sqm: '4' })), rules: { link_expiry_days: 7, otp_minutes: 10, otp_max_tries: 5 },
  placeholders: ['applicant_name', 'applicant_city', 'brand', 'site_address', 'signed_date', 'signature', 'reference', 'required_payments'],
};

// ---- Schedule Activity form ----
/** The month of the picker with every hour of the picked day free, and one suggested time. */
export function sampleAvailability(month, date) {
  const slots = list(9, (i) => ({ time: `${String(9 + i).padStart(2, '0')}:00`, start_at: AT, available: i < 8, reason: i < 8 ? null : 'Sessions must end by 5:00 PM.' }));
  return { handler: { id: 0, full_name: 'Sales user' }, days: date?.startsWith(month) ? [{ date, available: true, reason: null, sessions: [], slots }] : [], month, suggestions: ['09:00', '13:00'].map((time) => ({ date: '', time, label: 'Mon, Dec 28 · 9:00–10:00 AM' })) };
}
export const JOINABLE = list(3, (i) => ({
  id: -1 - i, activity_type: 'orientation', activity_label: 'Orientation/Tasting', start_at: AT, end_at: AT, date: '', date_label: 'Mon, Jan 18', time: '9:00–11:00 AM', venue: 'Main Office (In-person)',
  status: 'confirmed', status_label: 'Confirmed', participant_count: 1, capacity: 5, occupancy: '1/5', people: [], joinable: true, reason: null,
}));

// ---- Analytics and Forecasting ----
const SETTINGS = {
  include_manual_deductions: true, cap_spikes_and_dips: true, trend_threshold_percent: 10, lead_time_days: 0, lookback_open_days: 28, minimum_open_days: 14, adi_cutoff: 1.32, cv2_cutoff: 0.49,
  ses_alpha: 0.2, croston_alpha: 0.1, z_score: 1.65, low_cover_days: 4, overstock_days: 14, method_switch_days: 3, stale_count_days: 7,
};
export const FORECAST_SETTINGS = SETTINGS;
export const NETWORK = {
  branch_count: 11, brands: [], unmapped: [],
  products: list(30, (i) => ({
    product_id: -1 - i, name: ['Sample material', 'Longer sample material'][i % 2], sku: 'BRAND-ITEM-0000', unit: 'kg', warehouse_stock: 20, materials: 3, estimated_need: 3.08, suggested_reorder: 5, daily_usage: 0.44,
    warehouse_days_of_cover: 45.4, low_cover_branches: 2, method_mix: { wma: 1, ses: 0, croston: 1 }, branches: [],
  })),
};
const material = (i) => ({
  material_id: -1 - i, name: ['Sample material', 'Longer sample material'][i % 2], variant: '', brand_name: 'Brand name', unit: 'kg', on_hand: 1.25, on_order: 2, avg_daily_use: 0.25, last_7_days: 1.75, open_days: 28,
  zero_days_percent: 4, trend: { direction: 'up', change_percent: 12 }, days_since_count: 2, count_stale: false, status: 'normal', ready: true, method_label: 'Moving average', pattern: 'smooth', estimated_need: 1.8,
  suggested_reorder: 2, days_of_cover: 6.5, days_on_hand: 5, forecast_error: 0.1, error_points: 20, on_order_note: null, outliers: { status: 'ok' },
});
export const ESTIMATE = {
  timezone: 'Asia/Manila', settings: SETTINGS, locations: [], brands: [], location: { id: null, name: 'Brand name Sample City – Sample Barangay', effective_opening_date: '2026-01-01' }, items: list(15, material),
  summary: { items_tracked: 15, stale_counts: 1, avg_zero_days_percent: 4, days_excluded: { total: 1, closed: 1 }, freshness: 'Last usage recorded today', low_cover: 1, overstocked: 1, reorders_suggested: 1, method_mix: { wma: 1, ses: 1, croston: 1 }, cover_days: 7 },
};
export const ESTIMATE_DETAIL = {
  today: '2026-01-29', freshness: 'Last usage recorded today, in a few words', item: { ...material(0), days: list(28, (i) => ({ offset: i - 28, date: '2026-01-01', status: 'open', usage: 0.3 + (i % 5) * 0.1, avg7: 0.45 })) },
  forecast: [], settings: SETTINGS, explanation: { descriptive: 'How the usage of this item was summarized, in one or two sentences about its open days.', steps: [] }, dips_and_spikes: [], left_out: [],
};

// ---- Branch portal ----
export const PRODUCTION_ROWS = list(10, (i) => ({ id: -1 - i, date: AT, product: ['Sample product', 'Longer sample product'][i % 2], quantity: 12, submitted_by: 'Branch owner name', material_cost: 100, voided: false }));
export const COUNT_ROWS = list(15, (i) => ({ id: -1 - i, occurred_at: AT, material: ['Sample material', 'Longer sample material'][i % 2], unit: 'kg', before: 1.25, counted: 1.2, delta: 0, reason: 'Counted, no change', recorded_by: 'Branch owner name' }));
export const MATERIALS = list(26, (i) => ({
  id: -1 - i, name: ['Sample material', 'Longer sample material'][i % 2], variant: '', unit: 'kg', source: 'Warehouse', low_level: 0.6, critical_level: 0.2, status: 'ok', status_label: 'Normal', levels_source: 'set',
  on_hand: 1.25, last_counted_at: AT, balance: { quantity_milli: 1250 },
}));
export const BRANCH_PRODUCTS = {
  brand: { name: 'your brand' }, has_materials: true,
  products: list(9, (i) => ({
    id: -1 - i, sku: 'BRAND-P0000', name: ['Sample product', 'Longer sample product'][i % 2], description: 'Sample group', image_url: null,
    ingredients: list(7, (k) => ({ product_id: k, name: ['Sample material', 'Material'][k % 2], unit: 'kg', quantity_per_piece: 0.018, available: 1, missing: false })),
  })),
};
const items = (n) => list(n, (i) => ({
  id: -1 - i, product: { name: ['Sample material', 'Longer sample material'][i % 2], unit: 'kg' }, product_name_snapshot: 'Sample material', unit_snapshot: 'kg', quantity_requested: 7, quantity_endorsed: 7, received_good: null,
}));
export const SUPPLY_REQUEST = {
  id: -1, request_number: 'FT-20260101-SAMPLE', status: 'preparing', urgency: 'normal', submitted_at: AT, created_at: AT, target_delivery_date: '2099-01-05', confirmed_delivery_date: '2099-01-05', effective_delivery_date: '2099-01-05',
  travel_days: 2, location: { name: 'Brand name Sample City – Sample Barangay' }, items: items(2), delivery: null, branch_received_at: null,
  pending_date_revision: { proposed_by_role: 'logistics', revised_delivery_date: '2026-01-07', reason: 'Why Logistics needs another date, in a few words' },
};
export const SUPPLY_REQUESTS = list(3, (i) => ({ ...SUPPLY_REQUEST, id: -1 - i }));
export const FULFILLMENT_LINES = list(3, (i) => ({ item_id: -1 - i, name: 'Sample material', unit: 'kg', requested: 7, max_available: 7, available: '7', restock_date: '' }));

// ---- The bell and its windows ----
export const NOTIFICATIONS = list(6, (i) => ({ id: -1 - i, title: ['A short title', 'A longer title of a notification'][i % 2], message: 'What happened, who did it and what comes next, in about two lines of text here', created_at: AT, read_at: AT }));
export const FOLLOW_UPS = list(5, (i) => ({
  id: -1 - i, full_name: NAMES[i % 4], applicant_code: 'APL-2026-00000', status_label: 'Orientation & Tasting', assigned_sales: { full_name: 'Sales user' }, follow_up: { state: 'overdue', days: 9, last_reminder: null },
}));
export const REMINDER = {
  applicant: { full_name: 'Sample Applicant', applicant_code: 'APL-2026-00000', status_label: 'Scheduled' }, assigned_sales: { full_name: 'Sales user' },
  follow_up: { stage_label: 'Scheduled', state: null, last_update: { at: AT, by: 'Sales user' }, last_reminder: null },
};
