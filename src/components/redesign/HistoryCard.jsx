// An applicant's history, hidden until opened (it grows long), with a date range and a stage filter.
// Used by the Applicant record and by Application Detail.
import React, { useMemo, useState } from 'react';
import { FaChevronDown } from 'react-icons/fa6';
import { Card, fmtDate } from './ui';
import EmptyArt from '../EmptyArt';
import Clearable from '../Clearable';

export const EVENT_LABEL = {
  stage_entered: 'Moved to the next stage', stage_submitted: 'Stage submitted for review', stage_approved: 'Stage approved', stage_returned: 'Stage returned to Sales',
  stage_rejected: 'Applicant rejected', loi_signed: 'LOI e-signed by the applicant', agreement_signed: 'Agreement e-signed by the applicant', application_signed: 'Application form e-signed',
  activity_attended: 'Attendance verified by Admin', activity_completed: 'Attendance logged: Attended', activity_no_show: 'Attendance logged: Did Not Attend', schedule_cancelled: 'Schedule cancelled', set_again: 'Rescheduled', follow_up_logged: 'Contact logged', applicant_question: 'Question from the applicant',
  converted: 'Created from the inquiry', sales_assigned: 'Sales assigned', agreement_countersigned: 'Agreement signed for Franchise Titan',
  clearance_uploaded: 'Proof of payment sent by the applicant', clearance_submitted: 'Payment clearance submitted', clearance_confirmed: 'Payment clearance confirmed', clearance_returned: 'Payment clearance returned to Sales',
  schedule_change_requested: 'The applicant asked for another schedule', schedule_change_endorsed: 'Schedule request agreed by Sales, sent to Admin',
  schedule_change_approved: 'New schedule approved by Admin', schedule_change_declined: 'New schedule not approved', schedule_not_approved: 'Schedule not approved',
  schedule_cancel_requested: 'Sales asked to cancel the schedule', schedule_cancel_declined: 'Cancellation not approved by Admin',
};
export const STAGE_FILTERS = [
  ['orientation', 'Orientation & Tasting'], ['application', 'Application'], ['loi_site', 'LOI & Site'],
  ['payment', 'Franchise Agreement'], ['training', 'Setup & Training'], ['activation', 'Branch & Activation'],
];
// Older-process statuses read as the new stage they belong to.
const LEGACY = {
  new: 'orientation', converted: 'orientation', qualified: 'orientation', scheduled: 'orientation', loi_submitted: 'loi_site',
  payment_submitted: 'payment', for_approval: 'activation', approved: 'activation', active_franchisee: 'activation', active: 'activation',
};
export const stageOfEvent = (h) => {
  const raw = h.stage ?? h.to_stage ?? h.from_stage ?? null;
  if (!raw) return null;
  return STAGE_FILTERS.some(([k]) => k === raw) ? raw : LEGACY[raw] ?? null;
};
/** What happened, in words. A record of the older process can have no event name. */
export const eventText = (h) => h.action ?? EVENT_LABEL[h.event] ?? (h.event ? String(h.event).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase()).replace(/\bloi\b/i, 'LOI') : 'Status updated');
const dayOf = (d) => (d ? new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(d)) : '');
export const filterHistory = (items, { from, to, stage }) => items.filter((h) => {
  const d = dayOf(h.at);
  if (from && d < from) return false;
  if (to && d > to) return false;
  return !stage || stageOfEvent(h) === stage;
});
const field = 'min-h-[34px] px-2 rounded-[6px] border border-input-line bg-input-bg text-text text-[12.5px]';

export default function HistoryCard({ items = [], defaultOpen = false, title = 'History' }) {
  const [open, setOpen] = useState(defaultOpen);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [stage, setStage] = useState('');
  const shown = useMemo(() => filterHistory(items, { from, to, stage }), [items, from, to, stage]);
  const filtered = Boolean(from || to || stage);
  return (
    <Card>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex items-center justify-between gap-2 w-full bg-transparent border-0 p-0 cursor-pointer text-left">
        <span className="text-[11px] font-extrabold tracking-[.1em] uppercase text-muted">{title}</span>
        <span className="flex items-center gap-2 text-[12px] font-semibold text-muted">
          {items.length} {items.length === 1 ? 'entry' : 'entries'} · {open ? 'Hide' : 'Show'}
          <FaChevronDown aria-hidden="true" className={`transition-transform ${open ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {open && (
        <>
          <div className="flex flex-wrap gap-2 items-center">
            <label className="flex items-center gap-[6px] text-[12px] text-muted">From<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={field} /></label>
            <label className="flex items-center gap-[6px] text-[12px] text-muted">To<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={field} /></label>
            <Clearable on={stage} onClear={() => setStage('')} what="stage">
              <select aria-label="Stage" value={stage} onChange={(e) => setStage(e.target.value)} className={field}>
                <option value="">All stages</option>
                {STAGE_FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </Clearable>
            {filtered && <button type="button" onClick={() => { setFrom(''); setTo(''); setStage(''); }} className="bg-transparent border-0 text-[12px] font-semibold text-accent cursor-pointer">Clear</button>}
          </div>
          {!shown.length ? <EmptyArt small art="people" title={filtered ? 'No *entries* here' : 'No *history* yet'} text={filtered ? 'Nothing was recorded in this range or stage.' : 'Every step of this applicant is listed here.'} /> : (
            <ol className="m-0 p-0 list-none flex flex-col gap-[10px] max-h-[460px] overflow-y-auto pr-1">
              {shown.map((h) => {
                const what = eventText(h);
                return (
                  <li key={h.id} className="grid grid-cols-[86px_1fr] gap-2 text-[12.5px]">
                    <span className="text-muted">{fmtDate(h.at)}</span>
                    <span className="text-text">{what}{h.by ? <span className="text-muted"> · {h.by}</span> : null}
                      {h.remarks && !what.includes(h.remarks) ? <span className="block text-muted">{h.remarks}</span> : null}</span>
                  </li>
                );
              })}
            </ol>
          )}
        </>
      )}
    </Card>
  );
}
