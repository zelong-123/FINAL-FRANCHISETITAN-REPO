// The seven stages as Applicant monitoring shows them (table, side panel, board).
import { STAGES } from '../../lib/skeletonSamples.js';

export const GOALS = {
  inquiry: 'How the lead came in',
  orientation: 'Attend, taste, choose a brand',
  application: 'E-signed application form, valid ID',
  loi_site: 'Signed LOI, site details and photos',
  payment: 'Agreement signed by both sides',
  training: 'Kiosk set up, crew trained',
  activation: 'Payment cleared, branch created, invite accepted',
};
/** Inquiry is always done: an applicant is created from it. */
export const STEPS = [{ key: 'inquiry', number: 1, label: 'Inquiry', short: 'Inquiry' }, ...STAGES.filter((s) => s.key !== 'active')];
export const FLAG = { Overdue: 'text-[#d97706]', Stalled: 'text-[#ef4444]' };
export const days = (n) => `${n} day${n === 1 ? '' : 's'}`;
// Until the API is updated too (right after a deploy), a row has no days as applicant: leave that part out.
export const stageDays = (r) => `${days(r.days_in_stage)} in stage${r.days_as_applicant == null ? '' : ` / ${days(r.days_as_applicant)} as applicant`}`;

/** A stage's checklist. An older record passed its earlier stages before these checklists existed: they count as done. */
export const stageItems = (stage) => stage?.items.map((i) => (stage.state === 'done' && !i.done ? { ...i, done: true, brief: 'Older record', detail: 'Older record: passed under the previous process' } : i));

/** For the line on a card: of the applicants counted now, how many were already there on each of the last
 * `length` days (oldest first). `since`: how many days each one has been there. It ends at the card's number. */
export const buildUp = (since, length = 14) => Array.from({ length }, (_, i) => since.filter((d) => d >= length - 1 - i).length);

/** A smooth line through the values, in a `width` × `height` box; `area` is the same line closed at the bottom. */
export function linePath(values, width = 120, height = 40, pad = 4) {
  if (!values?.length) return null;
  const top = Math.max(...values, 1);
  const pts = values.map((v, i) => [(i / Math.max(1, values.length - 1)) * width, height - pad - (v / top) * (height - pad * 2)]);
  const n = (x) => Math.round(x * 10) / 10;
  const line = pts.reduce((d, [x, y], i) => {
    if (!i) return `M${n(x)} ${n(y)}`;
    const [px, py] = pts[i - 1];
    const mid = n((px + x) / 2);
    return `${d}C${mid} ${n(py)} ${mid} ${n(y)} ${n(x)} ${n(y)}`;
  }, '');
  return { line, area: `${line}V${height}H0Z` };
}
