// Class names and small helpers shared by the Supply Requests page, drawer and modals (the app theme's tokens).

/** The buttons of the supply pages and windows: one shape, and only the colour changes on hover. */
const BTN = 'min-h-[38px] inline-flex items-center justify-center gap-[7px] p-[0_14px] border rounded-[8px] text-[12.5px] font-[650] cursor-pointer [transition:background-color_.16s_ease,_border-color_.16s_ease,_color_.16s_ease] focus-visible:[outline:2px_solid_var(--accent)] focus-visible:[outline-offset:2px] disabled:opacity-[.45] disabled:cursor-not-allowed';
export const BTN_PRIMARY = `primary-button ${BTN} border-transparent text-[#fff] [background:var(--primary)] [&:hover:not(:disabled)]:[background:var(--primary-hover)]`;
export const BTN_GHOST = `ghost-button ${BTN} border-line-strong text-text-secondary [background:transparent] [&:hover:not(:disabled)]:text-text [&:hover:not(:disabled)]:border-accent [&:hover:not(:disabled)]:[background:var(--hover)]`;
export const BTN_DANGER = `danger-button ${BTN} [border-color:color-mix(in_srgb,_var(--danger)_45%,_transparent)] text-danger-text [background:transparent] [&:hover:not(:disabled)]:[background:color-mix(in_srgb,_var(--danger)_11%,_transparent)]`;

/** A next step (in the list and in the request): the same size for every step, in capitals. */
export const BTN_STEP = 'uppercase tracking-[.04em] !text-[11.5px] !p-[0_10px] w-[176px] max-w-full whitespace-nowrap';

export const BTN_SMALL = '!min-h-[32px] !p-[0_11px] !text-[12px]';

export const PANEL = 'border border-line rounded-[12px] [background:color-mix(in_srgb,_var(--panel)_96%,_transparent)] [box-shadow:var(--shadow-sm)]';

export const INPUT = 'min-h-[40px] w-full p-[8px_11px] border border-input-line rounded-[8px] [outline:none] text-text [background:var(--input-bg)] text-[13px] [transition:border-color_.16s_ease] focus:border-accent';
/** Same look, sized to its content: for one-line toolbars. */
export const TOOL = 'min-h-[40px] p-[8px_11px] border border-input-line rounded-[8px] [outline:none] text-text [background:var(--input-bg)] text-[13px] [transition:border-color_.16s_ease] focus:border-accent';

export const LABEL = 'block mb-[5px] text-text-secondary text-[11.5px] font-[700]';

export const URGENCY_TONE = { critical: 'danger', urgent: 'warning', normal: 'neutral' };

export const urgencyLabel = (u) => ({ critical: 'Critical', urgent: 'Urgent', normal: 'Normal' }[u] || 'Normal');

/** The eight main stages; side statuses sit on the stage they interrupt. */
export const STAGES = [
  ['submitted', 'Submitted'], ['under_review', 'Admin review'], ['waiting_logistics', 'Logistics confirm'], ['scheduled', 'Scheduled'],
  ['preparing', 'Preparing'], ['dispatched', 'Dispatched'], ['delivered', 'Delivered'], ['completed', 'Completed'],
];
const SIDE_STAGE = { draft: 0, returned: 1, on_hold: 2, discrepancy_review: 6, completed_with_discrepancy: 7, rejected: 1, cancelled: 1 };
export function stageIndex(status) {
  const main = STAGES.findIndex(([key]) => key === status);
  return main >= 0 ? main : (SIDE_STAGE[status] ?? 0);
}
export const isFinished = (status) => ['completed', 'completed_with_discrepancy'].includes(status);

/** "Waiting: Admin / Logistics / Branch" from the API's owners list. */
export function waitingText(owners = []) {
  if (!owners.length) return 'Closed';
  return `Waiting: ${owners.map((o) => ({ admin: 'Admin', logistics: 'Logistics', branch: 'Branch' }[o] || o)).join(' / ')}`;
}

export const qty = (value) => {
  const n = Number(value ?? 0);
  return Number.isInteger(n) ? n.toLocaleString('en-US') : n.toLocaleString('en-US', { maximumFractionDigits: 2 });
};

/** "Branch · City", without repeating a city the branch name already contains. */
export function branchLabel(location) {
  const name = String(location?.name || '').trim();
  const city = String(location?.city || '').trim();
  if (!name) return city || '—';
  if (!city) return name;
  const fold = (v) => v.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  return fold(name).includes(fold(city)) ? name : `${name} · ${city}`;
}
