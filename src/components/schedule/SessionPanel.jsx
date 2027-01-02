// The details of one session in Activities: a short summary, one row for each applicant, and the action
// of the moment at the bottom. A row opens only what is needed there (brand, reason, request, approval).
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import ProfileIcon from '../ProfileIcon';
import { LuChevronDown, LuMapPin, LuTrash2, LuUser, LuX } from 'react-icons/lu';
import { useAuth } from '../../context/AuthContext';
import { api, firstValidationMessage } from '../../lib/api';
import { Modal } from '../ApiUi';
import PickList from '../PickList';
import { Button, PANEL_STICKY, usePanelInView, usePanelSlide } from '../redesign/ui';
import SessionConfirm from './SessionConfirm';
import { asksToMove, dayLabel, fullDate, nearDay, time, timeNote, timeRange, toApprove, TO_LOG } from './sessionRows';
import useConfirm from '../ConfirmAction';

/** How an applicant got this place in the session. */
const PLACED = { new: 'Scheduled', joined: 'Joined', merged: 'Merged', moved: 'Rescheduled' };
const TONE = { 'Log overdue': 'text-[#f87171]', 'Did Not Attend': 'text-[#f87171]', 'Needs log': 'text-[#fbbf24]', 'In session': 'text-[#38bdf8]', 'Not approved': 'text-[#f87171]', Verified: 'text-[#4ade80]', Cancelled: 'text-[#9aa5bd]' };
const INPUT = 'w-full h-[34px] px-[12px] rounded-[6px] border border-line-strong bg-input-bg text-text text-[13px] placeholder:text-muted outline-none transition-colors hover:border-line-strong focus:border-[var(--accent)]';
const SMALL = 'min-h-[36px]! px-[14px]! text-[12.5px]! font-semibold!';
const FOOT = 'flex-none min-h-[38px]! text-[13px]! font-semibold!';
/** The buttons of a row: a rectangle for the step to take, the others as text (red = cancel, absent, remove). */
/** Complete is the secondary button of the panel: an outline, tinted once chosen. The primary one is in the footer. */
const MARK = 'border-[var(--primary)]! text-[var(--primary-text)]! hover:bg-[color-mix(in_srgb,var(--primary)_14%,transparent)]!';
const MARKED = 'border-[var(--primary)]! text-white! bg-[color-mix(in_srgb,var(--primary)_38%,transparent)]! hover:bg-[color-mix(in_srgb,var(--primary)_46%,transparent)]!';
const ROW_BUTTON = 'flex-none min-h-[30px]! px-[12px]! text-[12px]! font-semibold!';

/** An action written as text. */
function TextButton({ tone = 'accent', on = false, className = '', ...rest }) {
  const color = { accent: 'text-accent-text hover:bg-hover', plain: 'text-text underline underline-offset-[3px] hover:bg-hover', red: `text-[#f87171] hover:underline underline-offset-[3px] ${on ? 'underline' : ''}` }[tone];
  return <button type="button" className={`ui-focus flex-none px-[6px] py-[5px] rounded-[6px] border-0 bg-transparent text-[12.5px] font-medium whitespace-nowrap cursor-pointer transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${color} ${className}`} {...rest} />;
}

/** Why somebody did not attend. "Others" turns the list into a text box. */
const REASONS = ['No show, no notice', 'Could not be contacted', 'Schedule conflict', 'Sick or emergency', 'Arrived too late', 'No longer interested'];
function ReasonPick({ name, reason = '', other = false, disabled, onChange }) {
  if (!other) {
    return <PickList label={`Reason ${name} did not attend`} placeholder="Reason" value={reason} options={[...REASONS, 'Others'].map((r) => ({ value: r, label: r }))} onChange={(r) => onChange(r === 'Others' ? { reason: '', other: true } : { reason: r })} disabled={disabled} />;
  }
  return (
    <span className="relative block">
      <input autoFocus value={reason} disabled={disabled} maxLength={2000} onChange={(e) => onChange({ reason: e.target.value })} aria-label={`Reason ${name} did not attend`} placeholder="Type the reason" className={`${INPUT} pr-[34px]!`} />
      <button type="button" aria-label="Back to the list of reasons" title="Back to the list" disabled={disabled} onClick={() => onChange({ reason: '', other: false })} className="ui-focus absolute right-[4px] top-[4px] w-[26px] h-[26px] grid place-items-center rounded-[5px] border-0 bg-transparent text-muted cursor-pointer transition-colors hover:text-text hover:bg-hover"><LuChevronDown aria-hidden="true" className="w-[14px] h-[14px]" /></button>
    </span>
  );
}

/** Nothing more happens with it: set another schedule, or remove it from the list. */
const OVER = ['Did Not Attend', 'Not approved', 'Cancelled'];
const many = (n) => `${n} applicant${n === 1 ? '' : 's'}`;

export default function SessionPanel({ session, role, focusApplicant, freshIds, newOnly, closing = false, onDone, onClose }) {
  const navigate = useNavigate();
  const panelRef = usePanelInView(session.key);
  const { box, slide } = usePanelSlide(closing);
  const [brands, setBrands] = useState([]);
  const [marks, setMarks] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Opened for one applicant (from the record): the others in the session stay hidden until asked for.
  const [showAll, setShowAll] = useState(false);
  useEffect(() => { api.get('/public/form-config').then((r) => setBrands(r.data.brands)).catch(() => {}); }, []);
  const isSales = role === 'sales';
  const isAdmin = role === 'admin';
  const staff = isSales || isAdmin;
  const focused = focusApplicant && session.people.some((p) => p.applicant_id === focusApplicant);
  const people = focused && !showAll ? session.people.filter((p) => p.applicant_id === focusApplicant) : session.people;
  const others = focused ? session.people.filter((p) => p.applicant_id !== focusApplicant).length : 0;

  // ---- Attendance. Only the assigned Sales user logs (the Sales list only holds their own applicants).
  // Edit: what was sent can still be corrected until Admin verifies it.
  const [editing, setEditing] = useState(null); // { activity id: the mark that was sent }
  const editable = isSales ? people.filter((p) => p.live_status === 'Waiting for Admin') : [];
  const open = isSales ? people.filter((p) => TO_LOG.includes(p.live_status) || (editing && editing[p.id] && editable.includes(p))) : [];
  const markable = open.filter((p) => p.live_status !== 'Log overdue');
  const canLog = open.length > 0;
  const set = (id, patch) => setMarks((m) => ({ ...m, [id]: { ...(m[id] ?? {}), ...patch } }));
  const reasonOk = (p) => (marks[p.id]?.reason ?? '').trim().length >= 5;
  // Never chosen for the user: Sales picks the brand the applicant chose.
  const brandOf = (p) => marks[p.id]?.brand ?? '';
  const validOf = (p) => { const m = marks[p.id]; return m && (m.attended === 'yes' ? (session.type !== 'orientation' || brandOf(p)) : m.attended === 'no' && reasonOk(p)); };
  const changed = (p) => !editing?.[p.id] || marks[p.id]?.attended !== 'yes' || brandOf(p) !== editing[p.id].brand;
  const ready = open.filter((p) => validOf(p) && changed(p));
  const marked = open.filter((p) => marks[p.id]?.attended);
  // Everyone not marked yet becomes Attended; who was marked Did Not Attend stays so.
  const allMarked = markable.length > 0 && markable.every((p) => marks[p.id]?.attended);
  const toggleAll = () => setMarks((m) => ({ ...m, ...Object.fromEntries(markable.map((p) => [p.id, { ...(m[p.id] ?? {}), ...(allMarked ? { attended: undefined, brand: undefined } : { attended: m[p.id]?.attended ?? 'yes' }) }])) }));
  const startEdit = () => {
    const sent = Object.fromEntries(editable.map((p) => [p.id, { attended: 'yes', brand: p.preferred_brand_id ? String(p.preferred_brand_id) : '' }]));
    setMarks((m) => ({ ...m, ...sent })); setEditing(sent); setError('');
  };
  const stopEdit = () => { setMarks((m) => Object.fromEntries(Object.entries(m).filter(([id]) => !editing[id]))); setEditing(null); setError(''); };

  const logOne = async (p) => {
    const m = marks[p.id];
    await api.post(`/activities/${p.id}/log`, { attended: m.attended, selected_brand_id: session.type === 'orientation' && brandOf(p) ? Number(brandOf(p)) : undefined, reason: m.reason, notes: m.notes });
  };
  const forget = (p) => setMarks((m) => { const { [p.id]: _gone, ...rest } = m; return rest; });
  /** One after another: a refused applicant stays in the form with the reason, the others are saved. */
  const each = async (list, run, done) => {
    setBusy(true); setError('');
    const saved = []; const failed = [];
    for (const p of list) { try { await run(p); saved.push(p); } catch (e) { failed.push(`${p.full_name}: ${firstValidationMessage(e)}`); } }
    if (saved.length) onDone(done(saved.length));
    if (failed.length) setError(failed.join(' '));
    setBusy(false);
    return !failed.length;
  };
  const save = async (list) => {
    const came = list.filter((p) => marks[p.id].attended === 'yes').length;
    const all = await each(list, async (p) => { await logOne(p); forget(p); }, (n) => (editing ? 'Changes saved.' : `${n} logged.${came ? ' Attended applicants were sent to Admin to verify.' : ''}`));
    if (all && editing) stopEdit();
  };

  // ---- Admin: verify is the approval of the applicant's stage; Return opens the log again for Sales.
  const toVerify = isAdmin ? people.filter((p) => p.live_status === 'Waiting for Admin') : [];
  const verify = (list) => each(list, (p) => api.post(`/pipeline/applicants/${p.applicant_id}/review`, { decision: 'approve' }), (n) => `${many(n)} verified and moved to the next stage.`);
  const [returning, setReturning] = useState(null); // { id, remarks }
  const giveBack = (p) => each([p], async () => { await api.post(`/pipeline/applicants/${p.applicant_id}/review`, { decision: 'return', remarks: returning.remarks.trim() }); setReturning(null); }, () => `${p.full_name} returned to Sales.`);

  // Both are asked twice. Who else in the session is left behind is named, the hidden ones too.
  const [asking, setAsking] = useState(null); // { kind: 'complete' | 'edit' | 'verify', list, rows, left }
  const askComplete = () => setAsking({
    kind: editing ? 'edit' : 'complete', list: ready,
    rows: ready.map((p) => ({ id: p.id, name: p.full_name, came: marks[p.id].attended === 'yes', note: marks[p.id].attended === 'no' ? marks[p.id].reason.trim() : session.type === 'orientation' ? brands.find((b) => String(b.id) === String(brandOf(p)))?.name : '' })),
    left: editing ? [] : session.people.filter((p) => TO_LOG.includes(p.live_status) && !ready.includes(p))
      .map((p) => ({ id: p.id, name: p.full_name, note: marks[p.id]?.attended === 'yes' ? 'No brand chosen yet' : marks[p.id]?.attended === 'no' ? 'No reason yet' : 'Not marked' })),
  });
  const askVerify = (list) => setAsking({
    kind: 'verify', list,
    rows: list.map((p) => ({ id: p.id, name: p.full_name, came: true, note: session.type === 'orientation' ? p.brand : '' })),
    left: session.people.filter((p) => [...TO_LOG, 'Waiting for Admin'].includes(p.live_status) && !list.includes(p))
      .map((p) => ({ id: p.id, name: p.full_name, note: p.live_status === 'Waiting for Admin' ? 'Not verified' : 'Not completed by Sales yet' })),
  });
  const confirmed = async () => { await (asking.kind === 'verify' ? verify(asking.list) : save(asking.list)); setAsking(null); };

  // ---- Another schedule: opens the Schedule activity form in the Master schedule.
  //  - not logged yet (Scheduled / In session / Needs log): the booking itself moves (Edit form);
  //  - Did Not Attend (already logged, or marked here with a reason, saved first): a new booking,
  //    with the applicant and the activity filled in.
  const bookAgainLink = (p) => `/activities/older?view=master-schedule&applicant_id=${p.applicant_id}&activity_type=${session.type}&applicant_name=${encodeURIComponent(p.full_name ?? '')}`;
  const adjust = async (p) => {
    const m = marks[p.id] ?? {};
    setError('');
    if (OVER.includes(p.live_status)) { navigate(bookAgainLink(p)); return; }
    if (m.attended === 'no') {
      if (!reasonOk(p)) { setError('Give the reason for Did Not Attend first (at least 5 characters).'); return; }
      setBusy(true);
      try { await logOne(p); forget(p); navigate(bookAgainLink(p)); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
      return;
    }
    if (p.live_status === 'Log overdue') { setError('Mark Did Not Attend with a reason first, then reschedule.'); return; }
    navigate(`/activities/older?view=master-schedule&edit=${p.id}`);
  };
  const canAdjust = (p) => staff && (['Awaiting approval', 'Scheduled', 'In session', 'Needs log'].includes(p.live_status) || (p.live_status === 'Log overdue' && isSales) || (OVER.includes(p.live_status) && !p.rebooked));

  // ---- Cancel one schedule, until its attendance is logged (Sales: until it ends, then only the attendance): it stays in the list as Cancelled. Remove takes what is over off the list.
  // An approved schedule of Sales is cancelled only once Admin agrees; until then the button is gone.
  const canCancelOne = (p) => staff && !p.cancel_request && ['Awaiting approval', 'Scheduled', 'In session', ...(isAdmin ? ['Needs log'] : [])].includes(p.live_status);
  const canRemove = (p) => staff && OVER.includes(p.live_status);
  const [question, setQuestion] = useState(null); // { kind: 'cancel' | 'remove', person, reason }
  const closeQuestion = () => { if (!busy) { setQuestion(null); setError(''); } };
  const answerQuestion = async () => {
    const { kind, person, reason } = question;
    setBusy(true); setError('');
    try {
      await api.post(`/activities/${person.id}/${kind}`, kind === 'cancel' ? { reason: reason.trim() } : {});
      setQuestion(null); onDone(kind === 'cancel' ? `${person.full_name}: ${asksAdmin(person) ? 'cancellation sent to Admin.' : 'schedule cancelled.'}` : `${person.full_name} was removed from the list.`);
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const asksAdmin = (p) => isSales && p.live_status !== 'Awaiting approval';
  const ask = (kind, person) => { setError(''); setQuestion({ kind, person, reason: '' }); };

  // ---- Requests and approvals.
  const [rejecting, setRejecting] = useState(null); // { id, reason }
  const decide = async (p, action) => {
    setBusy(true); setError('');
    try {
      const r = await api.post(`/activities/${p.id}/${action}`, action === 'reject' ? { reason: rejecting.reason.trim() } : {});
      setRejecting(null); onDone(`${p.full_name}: ${r.message}`);
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const [confirm, confirmation] = useConfirm();
  const askApprove = (p) => {
    const at = p.change ?? { start_at: session.starts_at, end_at: session.ends_at };
    const when = `${session.label}, ${dayLabel(at.start_at)}, ${timeRange(at.start_at, at.end_at)}`;
    confirm(p.cancel_request
      ? { title: 'Cancel this schedule?', name: p.full_name, sub: when, text: 'The seat is freed and the applicant is told by email. Sales asked for it.', action: 'Yes, cancel it', back: 'Back', variant: 'danger', run: () => decide(p, 'approve') }
      : { title: p.change ? 'Approve the new time?' : 'Approve this schedule?', name: p.full_name, sub: when, text: 'It becomes official, and the applicant is told by email.', action: 'Yes, approve', variant: 'approve', run: () => decide(p, 'approve') });
  };
  const [declining, setDeclining] = useState(null); // { id, reason }
  const answer = async (p, action) => {
    setBusy(true); setError('');
    try {
      const r = await api.post(`/activities/${p.id}/schedule-request/${action}`, action === 'decline' ? { reason: declining.reason.trim() } : {});
      setDeclining(null); onDone(r.message);
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };

  // ---- Cancel the whole session: Admin only, before it starts, the same as in the Master schedule.
  const [cancelling, setCancelling] = useState(false);
  const [remarks, setRemarks] = useState('');
  const sessionIds = [...new Set(session.people.map((p) => p.session_id))];
  const canCancel = isAdmin && session.people.length > 1 && sessionIds.every(Boolean) && session.people.every((p) => ['Scheduled', 'Awaiting approval'].includes(p.live_status));
  const closeCancel = useCallback(() => { setCancelling(false); setError(''); }, []);
  const cancel = async () => {
    setBusy(true); setError('');
    try {
      for (const id of sessionIds) await api.post(`/schedule-sessions/${id}/cancel`, { remarks: remarks.trim() || null });
      setCancelling(false); onClose(); onDone('Session cancelled.');
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };

  // ---- The bottom line: what is left, in a few words.
  const came = (list) => list.filter((p) => marks[p.id]?.attended === 'yes').length;
  const count = (yes, no) => [yes && `${yes} attended`, no && `${no} did not attend`].filter(Boolean).join(', ');
  const missing = marked.find((p) => !validOf(p));
  const sent = people.filter((p) => ['Waiting for Admin', 'Verified'].includes(p.live_status)).length;
  const absent = people.filter((p) => p.live_status === 'Did Not Attend').length;
  const status = canLog
    ? missing ? (marks[missing.id].attended === 'no' ? 'Add the reason' : 'Choose the brand') : marked.length < open.length ? `${open.length - marked.length} left to mark` : count(came(open), open.length - came(open))
    : toVerify.length ? `${toVerify.length} to verify`
      : people.some((p) => TO_LOG.includes(p.live_status)) ? 'Waiting for Sales to log it'
        : sent + absent === people.length ? count(sent, absent)
          : people.every((p) => p.live_status === 'Cancelled') ? 'No longer scheduled' : people.some((p) => p.live_status === 'Not approved') ? 'Needs a new schedule' : 'Attendance opens at start time';

  /** The state of a row, only when it says more than the status of the whole session. */
  const stateOf = (p) => {
    if (p.live_status === 'Waiting for Admin') return <span className="flex-none text-[13px] font-medium text-[#4ade80]">Attended</span>;
    if (p.live_status === session.status || OVER.includes(p.live_status)) return null;
    return <span className={`flex-none text-[13px] font-medium ${TONE[p.live_status] ?? 'text-text-secondary'}`}>{p.live_status}</span>;
  };

  return (
    <aside ref={box} aria-label="Session detail" inert={closing} className={`flex-[1_1_470px] max-w-[480px] min-w-0 border border-line rounded-[6px] bg-panel ${slide}`}>
      {/* The box is as long as the table; what is in it stays in view while the page scrolls.
          The 88px are the line of notes under the table: the end of the page never pushes it up.
          Five applicants fit without scrolling inside on a laptop. */}
      <div ref={panelRef} className={`flex flex-col ${PANEL_STICKY} lg:overflow-hidden! lg:max-h-[max(380px,calc(100vh-var(--header-height,72px)-88px))]!`}>
      <SessionHeader session={session} onClose={onClose} onCancel={canCancel ? () => { setRemarks(''); setCancelling(true); } : null} />

      <div className="flex-1 min-h-0 lg:overflow-y-auto p-[8px_20px_12px] flex flex-col gap-[20px]">
        <section aria-label="Applicants" className="grid grid-cols-[minmax(0,1fr)] gap-[4px]">
          <div className="flex justify-between items-center min-h-[30px]">
            <span className="text-[12px] font-medium text-muted">Applicants</span>
            {markable.length > 1 && !editing && <TextButton tone={allMarked ? 'red' : 'accent'} className="mr-[-6px]" disabled={busy} onClick={toggleAll}>{allMarked ? 'Clear' : 'All attended'}</TextButton>}
          </div>
          <ul className="list-none m-0 p-0 min-w-0 rounded-[8px] border border-line bg-surface-subtle divide-y divide-line-strong">
            {people.map((p) => {
              const m = marks[p.id] ?? {};
              const loggable = open.includes(p);
              const overdue = p.live_status === 'Log overdue';
              const yes = loggable && m.attended === 'yes';
              const no = loggable && m.attended === 'no';
              const verifying = isAdmin && p.live_status === 'Waiting for Admin';
              const notes = [
                verifying && session.type === 'orientation' && `Chose ${p.brand ?? 'no brand'}`,
                p.live_status === 'Did Not Attend' && p.no_show_reason,
                p.rebooked && p.live_status === 'Not approved' && 'New date booked',
                p.live_status === 'Not approved' && p.reject_reason,
                p.live_status === 'Cancelled' && [p.cancel_reason, p.cancelled_by && `By ${p.cancelled_by}`].filter(Boolean).join('. '),
                p.kept_reason && !p.change && `New time not approved: ${p.kept_reason}`,
                p.cancel_declined_reason && `Cancellation not approved: ${p.cancel_declined_reason}`,
              ].filter(Boolean);
              const warnings = [
                p.missed > 1 && p.live_status !== 'Verified' && `Did not attend ${p.missed} times`,
                p.review_status === 'returned' && loggable && `Returned by Admin: ${p.return_reason}`,
                p.late_log && p.live_status === 'Waiting for Admin' && !editing && 'Logged late',
                overdue && loggable && 'Past the deadline: only Did Not Attend can be logged',
              ].filter(Boolean);
              return (
                <li key={p.id} className={`p-[14px_14px] ${p.applicant_id === focusApplicant && showAll ? 'bg-surface-strong' : ''}`}>
                  <div className="flex max-[480px]:flex-wrap items-center gap-x-[10px] gap-y-[8px]">
                    <ProfileIcon />
                    <span className="flex-1 max-[480px]:basis-[60%] min-w-0 grid gap-[2px]">
                      <Link to={`/applicants/${p.applicant_id}`} title={`${p.applicant_code}: open the record`} className="justify-self-start text-[13px] leading-[1.35] font-bold uppercase text-text no-underline transition-colors hover:text-accent-text">
                        {(freshIds.includes(p.id) || p.news) && <span role="img" aria-label="New" title="New" className="session-dot" />}{newOnly && p.recent ? <mark className="new-name">{p.full_name}</mark> : p.full_name}
                      </Link>
                      {p.placed_at && <span title={`${PLACED[p.placed] ?? PLACED.new} ${fullDate(p.placed_at)}, ${time(p.placed_at)}`} className="text-[11px] leading-[1.45] text-muted">{PLACED[p.placed] ?? PLACED.new} on: {fullDate(p.placed_at)}</span>}
                      {OVER.includes(p.live_status) && p.live_status !== session.status && <span className={`text-[12px] leading-[1.4] font-medium ${TONE[p.live_status]}`}>{p.live_status}</span>}
                      {notes.map((text) => <span key={text} className="text-[12px] leading-[1.4] text-muted break-words">{text}</span>)}
                      {warnings.map((text) => <span key={text} className="text-[12px] leading-[1.4] text-[#fbbf24] break-words">{text}</span>)}
                    </span>
                    {loggable ? (
                      <span role="group" aria-label={`Attendance of ${p.full_name}`} className="flex-none max-[480px]:ml-[46px] flex items-center gap-[8px]">
                          {yes || no || p.live_status === 'Needs log' || overdue
                            ? <TextButton tone="red" on={no} disabled={busy} aria-pressed={no} onClick={() => set(p.id, { attended: no ? undefined : 'no' })}>Did not attend</TextButton>
                            : canCancelOne(p) && !(editing && editing[p.id]) && <TextButton tone="red" disabled={busy} aria-label={`Cancel the schedule of ${p.full_name}`} title="Cancel schedule" onClick={() => ask('cancel', p)}>Cancel</TextButton>}
                          {/* Attended. Click again to take it back. Past the deadline only Did not attend is left. */}
                          {!overdue && <Button className={`${ROW_BUTTON} ${yes ? MARKED : MARK}`} disabled={busy} aria-pressed={yes} title={yes ? 'Marked as attended. Click again to undo' : 'Mark as attended'}
                            onClick={() => set(p.id, yes ? { attended: undefined, brand: undefined } : { attended: 'yes' })}>Complete</Button>}
                      </span>
                    ) : verifying ? (returning?.id === p.id ? null : (
                      <span className="flex-none flex items-center gap-[8px]">
                        <TextButton tone="plain" disabled={busy} onClick={() => setReturning({ id: p.id, remarks: '' })}>Return</TextButton>
                        {toVerify.length > 1 && <Button variant="approve" className={ROW_BUTTON} disabled={busy} onClick={() => askVerify([p])}>Verify</Button>}
                      </span>
                    )) : (
                      <span className="flex-none flex items-center gap-[4px]">
                        {stateOf(p)}
                        <span className="flex gap-[8px] mr-[-6px]">
                          {canAdjust(p) && <TextButton tone="plain" disabled={busy} onClick={() => adjust(p)}>Reschedule</TextButton>}
                          {canCancelOne(p) && <TextButton tone="red" disabled={busy} aria-label={`Cancel the schedule of ${p.full_name}`} title="Cancel schedule" onClick={() => ask('cancel', p)}>Cancel</TextButton>}
                          {canRemove(p) && <TextButton tone="red" disabled={busy} aria-label={`Remove ${p.full_name} from the list`} title="Remove from the list" onClick={() => ask('remove', p)}>Remove</TextButton>}
                        </span>
                      </span>
                    )}
                  </div>

                  {((yes && session.type === 'orientation') || no) && (
                    <div className="ui-fade mt-[8px] flex items-center justify-end gap-[8px]">
                      {no && !editing && canAdjust(p) && <TextButton tone="plain" disabled={busy || !reasonOk(p)} title={reasonOk(p) ? 'Saves Did Not Attend, then sets a new schedule' : 'Add the reason first'} onClick={() => adjust(p)}>Reschedule</TextButton>}
                      <span className="w-[200px]">
                        {no
                          ? <ReasonPick name={p.full_name} reason={m.reason} other={m.other} disabled={busy} onChange={(patch) => set(p.id, patch)} />
                          : <PickList label={`Brand ${p.full_name} chose`} placeholder="Brand" value={brandOf(p)} options={brands.map((b) => ({ value: b.id, label: b.name }))} onChange={(brand) => set(p.id, { brand })} disabled={busy} />}
                      </span>
                    </div>
                  )}
                  {verifying && returning?.id === p.id && (
                    <Answer value={returning.remarks} onChange={(text) => setReturning({ id: p.id, remarks: text })} label="Reason for returning" placeholder="What should Sales correct?" go="Return to Sales" busy={busy} onGo={() => giveBack(p)} onCancel={() => setReturning(null)} />
                  )}

                  {asksToMove(p) && (
                    <div className="mt-[10px] pl-[46px] grid gap-[10px]">
                      <span className="grid gap-[2px] text-[12.5px] text-text-secondary">
                        <span>Asks to move to <b className="font-semibold text-text">{dayLabel(p.request.start_at)}, {timeRange(p.request.start_at, p.request.end_at)}</b></span>
                        {p.request.message && <span className="break-words">“{p.request.message}”</span>}
                        <span className="text-[12px] text-muted">{p.request.joins ? 'Joins your session at that time. ' : ''}{new Date(p.request.hold_until) > new Date() ? `Held until ${dayLabel(p.request.hold_until)}, ${time(p.request.hold_until)}` : 'No longer held'}{isSales ? '' : '. Sales reviews it first'}</span>
                      </span>
                      {isSales && declining?.id !== p.id && <span className="flex gap-[8px]"><Button variant="primary" className={SMALL} busy={busy} onClick={() => confirm({ title: 'Send this new time to Admin?', name: p.full_name, sub: `${dayLabel(p.request.start_at)}, ${timeRange(p.request.start_at, p.request.end_at)}`, text: 'The current schedule stays official until Admin approves the new one.', action: 'Yes, send', run: () => answer(p, 'approve') })}>Send to Admin</Button><Button className={SMALL} disabled={busy} onClick={() => setDeclining({ id: p.id, reason: '' })}>Decline</Button></span>}
                    </div>
                  )}
                  {isSales && asksToMove(p) && declining?.id === p.id && (
                    <Answer value={declining.reason} onChange={(text) => setDeclining({ id: p.id, reason: text })} label="Reason for declining" placeholder="Reason, emailed to the applicant" go="Decline request" busy={busy} onGo={() => answer(p, 'decline')} onCancel={() => setDeclining(null)} />
                  )}

                  {toApprove(p) && (
                    <div className="mt-[10px] pl-[46px] grid gap-[10px]">
                      <span className="grid gap-[2px] text-[12.5px] text-text-secondary">
                        {p.cancel_request
                          ? <span>{p.cancel_request.by ?? 'Sales'} asks to <b className="font-semibold text-[#f87171]">cancel this schedule</b></span>
                          : p.change
                          ? <span>{p.change.source === 'applicant' ? 'Asked by the applicant' : 'New time by Sales'}: <b className="font-semibold text-text">{dayLabel(p.change.start_at)}, {timeRange(p.change.start_at, p.change.end_at)}</b></span>
                          : <span>Set by {p.set_by ?? 'Sales'}</span>}
                        {p.cancel_request && <span className="break-words">Reason: {p.cancel_request.reason}</span>}
                        {p.change?.message && <span className="break-words">“{p.change.message}”</span>}
                        {!p.cancel_request && (p.change ? p.change.agreed_via : p.agreed_via) && <span className="text-[12px] text-muted">Agreed via {p.change ? p.change.agreed_via : p.agreed_via}</span>}
                        <span className="text-[12px] text-muted">{p.cancel_request ? `The schedule stays official until ${isAdmin ? 'you approve' : 'Admin approves'} this.` : p.change ? 'The current schedule stays until this is approved.' : isAdmin ? 'The applicant is emailed once approved.' : 'Waiting for Admin to approve.'}</span>
                      </span>
                      {isAdmin && rejecting?.id !== p.id && <span className="flex gap-[8px]"><Button variant={p.cancel_request ? 'danger' : 'approve'} className={SMALL} busy={busy} onClick={() => askApprove(p)}>{p.cancel_request ? 'Approve cancellation' : 'Approve'}</Button><Button className={SMALL} disabled={busy} onClick={() => setRejecting({ id: p.id, reason: '' })}>{p.cancel_request ? 'Keep schedule' : 'Reject'}</Button></span>}
                    </div>
                  )}
                  {isAdmin && toApprove(p) && rejecting?.id === p.id && (
                    <Answer value={rejecting.reason} onChange={(text) => setRejecting({ id: p.id, reason: text })} label="Reason for not approving" placeholder={p.change?.source === 'applicant' ? 'Reason, for Sales and the applicant' : 'Reason, for Sales'} go={p.cancel_request ? 'Keep schedule' : 'Return to Sales'} busy={busy} onGo={() => decide(p, 'reject')} onCancel={() => setRejecting(null)} />
                  )}
                </li>
              );
            })}
          </ul>
          {others > 0 && <TextButton className="justify-self-start ml-[-8px]" aria-pressed={showAll} onClick={() => setShowAll(!showAll)}>{showAll ? 'Hide the others' : `Show all ${session.people.length} applicants`}</TextButton>}
        </section>
      </div>

      <footer className="flex-none border-t border-line p-[8px_20px] grid gap-[8px]">
        {error && !cancelling && !question && <span role="alert" className="text-[12.5px] text-[#f87171]">{error}</span>}
        <div className="flex items-center justify-between gap-3 min-h-[38px]">
          <span className="min-w-0 text-[12.5px] text-muted">{status}</span>
          <span className="flex-none flex gap-[8px]">
            {editing && <Button className={FOOT} disabled={busy} onClick={stopEdit}>Cancel</Button>}
            {canLog ? <Button variant="primary" className={FOOT} busy={busy} disabled={!ready.length} onClick={askComplete}>{editing ? 'Save changes' : 'Complete session'}</Button>
              : toVerify.length ? <Button variant="approve" className={FOOT} busy={busy} onClick={() => askVerify(toVerify)}>{toVerify.length > 1 ? `Verify all (${toVerify.length})` : 'Verify'}</Button>
                : editable.length ? <Button className={FOOT} onClick={startEdit}>Edit</Button> : null}
          </span>
        </div>
      </footer>

      </div>

      {asking && <ConfirmAttendance asking={asking} session={session} busy={busy} onBack={() => { if (!busy) setAsking(null); }} onConfirm={confirmed} />}
      {confirmation}
      {question && <ScheduleQuestion {...question} asksAdmin={asksAdmin(question.person)} session={session} busy={busy} error={error} onReason={(reason) => setQuestion((x) => ({ ...x, reason }))} onBack={closeQuestion} onGo={answerQuestion} />}
      {cancelling && (
        <SessionConfirm confirm={{ kind: 'cancel' }} pick={[]} remarks={remarks} setRemarks={setRemarks} busy={busy} error={error} canCancel onClose={closeCancel} onRun={cancel}
          session={{ start_at: session.starts_at, end_at: session.ends_at, activity_label: session.label, handler: { full_name: session.handler }, venue: session.venue }}
          participants={session.people.map((p) => ({ id: p.id, applicant: { full_name: p.full_name, applicant_code: p.applicant_code } }))} />
      )}
    </aside>
  );
}

const HEAD_BUTTON = 'group ui-focus flex-none w-[36px] h-[36px] grid place-items-center rounded-[8px] border-0 bg-transparent text-[#9aa5bd] cursor-pointer transition-colors hover:bg-[#1f2534]';
const HEAD_TONE = { 'Needs log': 'text-[var(--tone-amber)]', 'Log overdue': TONE['Log overdue'], Scheduled: 'text-[#9aa5bd]', 'Waiting for Admin': 'text-[#9aa5bd]' };

/** What the session is, when, and who handles it where. It stays in place while the applicants scroll. */
function SessionHeader({ session, onClose, onCancel }) {
  const { user } = useAuth();
  const venue = session.venue?.replace(/\s*\(In-person\)$/i, ', in person');
  const mine = Boolean(session.handler) && session.handler === user?.full_name;
  const facts = [
    [LuMapPin, 'Location', venue],
    [LuUser, 'Handler', mine ? 'Handled by you' : session.handler],
  ].filter(([, , text]) => text);
  return (
    <header className="flex-none grid gap-[10px] p-[14px_24px_14px] border-b border-[#2a3040]">
      <div className="flex items-center gap-[10px] min-w-0">
        <h2 title={session.label} className="m-0 flex-1 min-w-0 truncate text-[17px] leading-[1.3] font-bold text-[#f1f4fb]">{session.label}</h2>
        <span className={`flex-none text-[12.5px] font-medium ${HEAD_TONE[session.status] ?? TONE[session.status] ?? 'text-[#9aa5bd]'}`}>{session.status}</span>
        <span className="flex-none flex mr-[-9px]">
          {onCancel && <button type="button" aria-label="Cancel session" title="Cancel session" onClick={onCancel} className={`${HEAD_BUTTON} hover:text-[#f87171]`}><LuTrash2 aria-hidden="true" className="w-[16px] h-[16px]" /></button>}
          <button type="button" aria-label="Close" title="Close (Esc)" onClick={onClose} className={`${HEAD_BUTTON} hover:text-[#f1f4fb]`}>
            <LuX aria-hidden="true" className="w-[18px] h-[18px] motion-safe:transition-transform motion-safe:duration-200 motion-safe:group-hover:rotate-90" />
          </button>
        </span>
      </div>
      <p className="m-0 text-[13px] leading-[1.4] text-[#9aa5bd]"><span className="text-[15px] font-semibold text-[#f1f4fb]">{nearDay(session.starts_at)}, {timeRange(session.starts_at, session.ends_at)}</span> · <span className="whitespace-nowrap">{timeNote(session.starts_at, session.ends_at)}</span></p>
      <ul className="list-none m-0 p-0 flex flex-wrap gap-x-[18px] gap-y-[6px] text-[12.5px] leading-[1.4] text-[#9aa5bd]">
        {facts.map(([Icon, what, text]) => <li key={what} title={what} className="min-w-0 inline-flex items-center gap-[6px]"><Icon aria-hidden="true" className="flex-none w-[14px] h-[14px]" />{text}</li>)}
      </ul>
    </header>
  );
}

/** Cancel or Remove, asked once more so a wrong click changes nothing. */
function ScheduleQuestion({ kind, person, asksAdmin, reason, session, busy, error, onReason, onBack, onGo }) {
  const cancel = kind === 'cancel';
  return (
    <Modal title={cancel ? (asksAdmin ? 'Ask Admin to cancel this schedule?' : 'Cancel this schedule?') : 'Remove from the list?'} scheduleHead flush size="small" className="w-[min(500px,100%)]!" onClose={onBack}>
      <div className="flex-[0_1_auto] min-h-0 overflow-y-auto grid gap-[18px] p-[22px_28px_24px] max-[640px]:p-4">
        <div className="flex items-center gap-[12px]">
          <ProfileIcon />
          <span className="min-w-0 grid gap-[3px]"><span className="text-[14px] font-semibold text-text">{person.full_name}</span><span className="text-[13px] text-text-secondary">{session.label}, {nearDay(session.starts_at)}, {timeRange(session.starts_at, session.ends_at)}</span></span>
        </div>
        <p className="m-0 text-[13.5px] leading-[1.55] text-text-secondary">{cancel && asksAdmin ? 'Admin has to approve this. Until then the schedule stays official and the seat is kept.' : cancel
          ? `The seat is freed${new Date(session.starts_at) > new Date() ? ' and the applicant is told by email' : ''}. The schedule stays in the list as Cancelled until you remove it.`
          : 'It leaves this list for Sales and Admin. The applicant and the history stay, and another schedule can still be set.'}</p>
        {cancel && (
          <label className="grid gap-[8px]"><span className="text-[13px] font-semibold text-text">Reason</span>
            <input autoFocus value={reason} maxLength={2000} disabled={busy} onChange={(e) => onReason(e.target.value)} placeholder="Why is this schedule cancelled?" className={INPUT} />
          </label>
        )}
        {error && <p role="alert" className="m-0 text-[13px] text-[#f87171]">{error}</p>}
      </div>
      <div className="flex-none flex justify-end gap-[10px] p-[16px_28px] max-[640px]:p-4 border-t border-line">
        <Button disabled={busy} onClick={onBack}>{cancel ? 'Keep schedule' : 'Keep in list'}</Button>
        <Button variant={cancel ? 'danger' : 'primary'} busy={busy} disabled={cancel && reason.trim().length < 5} onClick={onGo}>{cancel ? (asksAdmin ? 'Send to Admin' : 'Cancel schedule') : 'Remove'}</Button>
      </div>
    </Modal>
  );
}

/** A reason (5 characters or more) with its two buttons. */
function Answer({ value, onChange, label, placeholder, go, busy, onGo, onCancel }) {
  return (
    <div className="ui-fade mt-[10px] pl-[46px] grid gap-[8px]">
      <input autoFocus value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} placeholder={placeholder} className={INPUT} />
      <span className="flex gap-[8px]"><Button variant="reject" className={SMALL} busy={busy} disabled={value.trim().length < 5} onClick={onGo}>{go}</Button><Button className={SMALL} disabled={busy} onClick={onCancel}>Cancel</Button></span>
    </div>
  );
}

/** The second question before a session is completed (Sales) or verified (Admin). */
function ConfirmAttendance({ asking, session, busy, onBack, onConfirm }) {
  const { kind, rows, left } = asking;
  const verb = { complete: 'Complete', edit: 'Save changes for', verify: 'Verify' }[kind];
  const n = rows.length;
  const people = many(n);
  const row = 'flex justify-between items-baseline gap-4 py-[10px] border-b border-line last:border-b-0 text-[14px]';
  return (
    <Modal title={left.length ? `${verb} only ${n} of ${n + left.length} applicants?` : `${verb} ${people}?`} scheduleHead flush size="small" className="w-[min(540px,100%)]!" onClose={onBack}>
      <div className="flex-[0_1_auto] min-h-0 overflow-y-auto flex flex-col gap-[18px] p-[22px_28px_24px] max-[640px]:p-4">
        <p className="m-0 text-text-secondary text-[14px] leading-[1.55]">{session.label}, {fullDate(session.starts_at)}, {timeRange(session.starts_at, session.ends_at)}</p>
        <ul aria-label="Included" className="list-none m-0 p-0">
          {rows.map((p) => (
            <li key={p.id} className={row}>
              <span className="flex flex-col gap-[2px] min-w-0"><span className="font-semibold text-text">{p.name}</span>{p.note && <span className="text-[12.5px] text-muted break-words">{p.note}</span>}</span>
              <span className={`flex-none text-[13px] ${p.came ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{p.came ? 'Attended' : 'Did Not Attend'}</span>
            </li>
          ))}
        </ul>
        {left.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-[13.5px] font-semibold text-text">Not included</span>
            <ul aria-label="Not included" className="list-none m-0 p-0">
              {left.map((p) => <li key={p.id} className={`${row} text-text-secondary`}><span>{p.name}</span><span className="flex-none text-[13px] text-muted">{p.note}</span></li>)}
            </ul>
          </div>
        )}
        <p className="m-0 text-muted text-[13px] leading-[1.5]">{kind === 'verify' ? `${n > 1 ? 'They move' : `${rows[0].name} moves`} to the next stage.` : rows.some((p) => p.came) ? 'Attended applicants go to Admin to verify.' : 'Marked as Did Not Attend. You can set another schedule after this.'}{left.length > 0 ? ' The others stay open and can be done later.' : ''}</p>
      </div>
      <div className="flex-none flex justify-end gap-[10px] p-[16px_28px] max-[640px]:p-4 border-t border-line">
        <Button variant="outline" className="min-h-[42px]" disabled={busy} onClick={onBack}>Back</Button>
        <Button variant={kind === 'verify' ? 'approve' : 'primary'} className="min-h-[42px]" busy={busy} onClick={onConfirm}>{left.length ? `Yes, ${verb.toLowerCase()} only ${n}` : kind === 'edit' ? 'Save changes' : `${verb} ${people}`}</Button>
      </div>
    </Modal>
  );
}
