import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FaArrowUpRightFromSquare, FaChevronLeft, FaChevronRight } from 'react-icons/fa6';
import { api, firstValidationMessage } from '../../lib/api';
import useRemote from '../../lib/useRemote';
import {
  PICKER_WEEKDAYS, calendarWeeks, dayTitle, formWindow, liveActions, monthTitle, shiftMonth, slotLabel,
} from '../../lib/smartSchedule';
import { endTimeLabel, timeLabel } from '../../lib/scheduleRules';
import { useAuth } from '../../context/AuthContext';
import { BUTTON, TONE } from './SessionConfirm';
import { sessionButton } from './SessionMergeList';
import { Modal } from '../ApiUi';
import { SkeletonShape } from '../SkeletonView';
import { AGREED_VIA } from '../../lib/scheduleSessions';
import { JOINABLE, sampleAvailability } from '../../lib/skeletonSamples';

/*
 * The Schedule activity modal's smart parts (both entry points: Activities & Schedules and the
 * applicant's "Set schedule" / "Set again"). Every rule comes from the API:
 *   - useAvailability   (lib/useAvailability.js) GET /schedule-sessions/availability (the applicant's Sales user only, this activity only)
 *   - SmartStartPicker  Mon–Fri calendar with dots and dimmed days, hour slots 9–5 with reasons, Next available
 *   - LiveScheduleCheck POST /schedule-sessions/evaluate while the user picks; Join / Next available / Reassign
 *   - SessionsPanel     GET /schedule-sessions/joinable; Join this session / Open in Master Schedule
 * Nothing here schedules the applicant until a Join is confirmed or the form is saved.
 */

const todayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
const sectionLabel = 'block text-muted text-[13px] font-[600] mb-[6px]';
/** Short inline reason for an unavailable hour slot (visible text, not hover-only). */
const shortReason = (reason = '') => {
  if (/1 day ahead/i.test(reason)) return 'Today';
  if (/limit|full|capacity/i.test(reason)) return 'Full';
  if (/5:00|5 PM|cutoff|after|end/i.test(reason)) return 'Ends after 5 PM';
  return 'Busy';
};
/** "2026-11-23" → "Nov 23, 2026" (calendar text only, no timezone shift). */
const formatPickedDay = (date) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
};
/** "09:00" in Manila from an ISO time. */
const clock24 = (iso) => new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', hour: '2-digit', minute: '2-digit' }).format(new Date(iso));
const smallButton = 'inline-flex items-center gap-[6px] h-[30px] px-[11px] rounded-[8px] border border-line text-[12px] font-[650] text-text [background:transparent] cursor-pointer hover:enabled:border-accent disabled:opacity-[0.45] disabled:cursor-not-allowed';

const DAY_CARD_DELAY = 500; // about the delay of the browser's own tooltip
const DAY_CARD_W = 268;
const fullDay = (date) => { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }); };
/** Who is scheduled on a day of the calendar: opens beside the day after a short hover (or keyboard focus). */
function DayCard({ cell, anchor, activityLabel }) {
  const ref = useRef(null);
  const [at, setAt] = useState(null);
  useEffect(() => {
    const h = ref.current.offsetHeight;
    const above = anchor.top - h - 8;
    const below = anchor.bottom + 8;
    setAt({
      left: Math.min(Math.max(8, anchor.left + anchor.width / 2 - DAY_CARD_W / 2), window.innerWidth - DAY_CARD_W - 8),
      top: below + h <= window.innerHeight - 8 || above < 8 ? Math.min(below, Math.max(8, window.innerHeight - h - 8)) : above,
    });
  }, [anchor]);
  const total = cell.sessions.reduce((n, s) => n + (s.people?.length ?? 0), 0);
  return createPortal(
    <div ref={ref} role="tooltip" className="fixed z-[400] pointer-events-none rounded-[10px] border border-line-strong bg-raised text-text shadow-xl overflow-hidden ui-fade" style={{ width: DAY_CARD_W, left: at?.left ?? 0, top: at?.top ?? 0, visibility: at ? 'visible' : 'hidden' }}>
      <div className="px-[14px] py-[10px] border-b border-line flex flex-col gap-[2px]">
        <b className="text-[14px]">{fullDay(cell.date)}</b>
        <span className="text-[12px] text-muted">{activityLabel} · {total ? `${total} applicant${total === 1 ? '' : 's'}` : `${cell.sessions.length} session${cell.sessions.length === 1 ? '' : 's'}`}</span>
      </div>
      <div className="flex flex-col divide-y divide-line">
        {cell.sessions.slice(0, 4).map((s) => (
          <div key={s.id} className="px-[14px] py-[10px] flex flex-col gap-[6px]">
            <span className="flex items-baseline justify-between gap-2"><b className="text-[13px] tabular-nums">{s.time}</b><span className="text-[12px] text-muted tabular-nums">{s.occupancy}</span></span>
            {(s.people ?? []).slice(0, 5).map((p, i) => (
              <span key={`${p.name}-${i}`} className="flex items-center gap-[8px] text-[13px] min-w-0">
                <i aria-hidden="true" className={`flex-none w-[6px] h-[6px] rounded-full ${p.no_show ? 'bg-[#ef4444]' : 'bg-[#7c88ff]'}`} />
                <span className="truncate">{p.name}</span><span className={`ml-auto flex-none text-[12px] ${p.no_show ? 'text-[#f87171]' : 'text-muted'}`}>{p.no_show ? 'Did Not Attend' : p.brand ?? ''}</span>
              </span>
            ))}
            {(s.people?.length ?? 0) > 5 && <span className="text-[12px] text-muted">and {s.people.length - 5} more</span>}
          </div>
        ))}
        {cell.sessions.length > 4 && <span className="px-[14px] py-[8px] text-[12px] text-muted">and {cell.sessions.length - 4} more sessions</span>}
      </div>
    </div>, document.body,
  );
}

/** Starts: Mon–Fri calendar (dots = this Sales user's sessions of this activity) and hour slots 9:00–5:00 PM. */
export function SmartStartPicker({ availability, month, setMonth, form, onPick, activityLabel, keepSlot = null, durationField = null, locked = false,
  noHandlerText = 'This applicant has no assigned Sales user. Assign one before scheduling.',
  // View-only calendar: the days and their free hours are shown, but no start time can be picked.
  slotsLocked = false, slotsLockedHint = '',
  // Sessions the applicant may join: { rows, onDay(date, sessionId?), onAll }. Without it (Edit, Master Schedule) nothing is offered.
  joinable = null,
  // The applicant the times are for: another one loads the whole picker again.
  applicantId = null }) {
  const { loading, error } = availability;
  const loaded = availability.data;
  const first = loading && !error && !locked && (!loaded || (applicantId && String(loaded.applicant_id) !== String(applicantId)));
  // Another month: only the days and the hours load again, the rest stays (so the suggestion can slide).
  const turning = loading && !first && loaded && loaded.month !== month;
  const data = first ? sampleAvailability(month, form.start_date) : turning ? { ...loaded, days: sampleAvailability(month, form.start_date).days } : loaded;
  const weeks = calendarWeeks(month, data?.days ?? []);
  const today = todayKey();
  // Schedules are set at least 1 day ahead: today is closed like the past days.
  const isPast = (cell) => cell.date <= today && cell.date !== keepSlot?.date;
  const lockedTitle = 'Select an activity and an applicant first';
  const firstMonth = month <= today.slice(0, 7);
  const selectedDay = (data?.days ?? []).find((day) => day.date === form.start_date) ?? null;
  // The suggested times: the first one, then "Next" goes through the others and starts over.
  const suggestions = data?.suggestions ?? (data?.next_available ? [data.next_available] : []);
  const at = suggestions.findIndex((s) => s.date === form.start_date && Number(s.time.slice(0, 2)) === Number(form.start_hour) && Number(form.start_minute) === 0);
  const suggested = suggestions[at < 0 ? 0 : at] ?? null;
  const suggest = (index) => {
    const s = suggestions[(index + suggestions.length) % suggestions.length];
    onPick({ date: s.date, hour: Number(s.time.slice(0, 2)), month: s.date.slice(0, 7) });
  };
  const joinRows = joinable?.rows ?? [];
  const openDays = new Set(joinRows.map((r) => r.date));
  const dayRows = joinRows.filter((r) => r.date === form.start_date);
  // Adjust (Edit): the activity's own day and start hour stay selectable, so the current time can be kept.
  const keepDate = keepSlot?.date ?? null;
  const [hover, setHover] = useState(null); // { cell, anchor }
  const timer = useRef(null);
  const showDay = (cell, el) => {
    clearTimeout(timer.current);
    if (!cell?.sessions.length) return;
    timer.current = setTimeout(() => setHover({ cell, anchor: el.getBoundingClientRect() }), DAY_CARD_DELAY);
  };
  const hideDay = () => { clearTimeout(timer.current); setHover(null); };
  useEffect(() => {
    window.addEventListener('scroll', hideDay, true);
    return () => { window.removeEventListener('scroll', hideDay, true); clearTimeout(timer.current); };
  }, []);
  // Another day: the start hour stays when it is free there, else the first free hour of that day is taken.
  const pickDay = (cell) => {
    const slots = (data?.days ?? []).find((day) => day.date === cell.date)?.slots ?? [];
    const free = (slot) => slot.available || (cell.date === keepDate && Number(slot.time.slice(0, 2)) === keepHour);
    const same = slots.find((slot) => Number(slot.time.slice(0, 2)) === Number(form.start_hour) && Number(form.start_minute) === 0);
    const first = slots.find(free);
    onPick({ date: cell.date, ...(!slotsLocked && first && !(same && free(same)) ? { hour: Number(first.time.slice(0, 2)) } : {}) });
  };
  const keepHour = Number.isFinite(keepSlot?.hour) ? keepSlot.hour : null;

  return (
    <div className="col-span-full grid gap-[10px]" data-testid="smart-start-picker">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className={sectionLabel}>Date</span>
      </div>
      {error && <p className="m-0 text-danger text-[12.5px]" role="alert">{error}</p>}
      {data && !data.handler && noHandlerText && <p className="m-0 text-danger text-[12.5px]" role="alert">{noHandlerText}</p>}

      <SkeletonShape when={first} label="Loading the free times">
      <div className="grid grid-cols-[minmax(0,_1fr)_1px_minmax(0,_1fr)] max-[639px]:grid-cols-[minmax(0,_1fr)] gap-x-[20px] max-[639px]:gap-y-[20px] items-start [&>*]:min-w-0">
        <div className="grid gap-[8px]" aria-busy={loading}>
          <div className="flex items-center justify-between mb-[6px]">
            <button type="button" aria-label="Previous month" disabled={locked || firstMonth} title={locked ? lockedTitle : firstMonth ? 'Past months cannot be booked' : undefined} className="disabled:opacity-30 disabled:cursor-not-allowed w-[28px] h-[28px] inline-grid place-items-center border border-line rounded-[7px] [background:transparent] text-text cursor-pointer" onClick={() => setMonth(shiftMonth(month, -1))}><FaChevronLeft aria-hidden="true" /></button>
            <strong className="text-[13px]">{monthTitle(month)}</strong>
            <button type="button" aria-label="Next month" disabled={locked} title={locked ? lockedTitle : undefined} className="disabled:opacity-30 disabled:cursor-not-allowed w-[28px] h-[28px] inline-grid place-items-center border border-line rounded-[7px] [background:transparent] text-text cursor-pointer" onClick={() => setMonth(shiftMonth(month, 1))}><FaChevronRight aria-hidden="true" /></button>
          </div>
          <SkeletonShape when={turning} label="Loading the month">
          <table className="w-full table-fixed border-collapse" aria-label={`${monthTitle(month)}, Monday to Friday`}>
            <thead className="static!"><tr>{PICKER_WEEKDAYS.map((d) => <th key={d} className="text-muted text-[11px] font-[750] pb-[4px]">{d}</th>)}</tr></thead>
            <tbody>
              {weeks.map((week) => (
                <tr key={week.find(Boolean)?.date}>
                  {week.map((cell, index) => (
                    <td key={cell?.date ?? `blank-${index}`} className="p-[2px] text-center" onMouseEnter={(e) => showDay(cell, e.currentTarget)} onMouseLeave={hideDay}>
                      {cell && (
                        <button
                          type="button"
                          data-sk-open=""
                          title={cell.sessions.length ? undefined : isPast(cell) ? (cell.date === today ? 'Schedules are set at least 1 day ahead' : 'Past date: cannot be booked') : dayTitle(cell, activityLabel) || undefined}
                          onFocus={(e) => showDay(cell, e.currentTarget)} onBlur={hideDay}
                          aria-label={`${cell.date}${cell.sessions.length ? `, ${cell.sessions.length} session${cell.sessions.length === 1 ? '' : 's'}` : ''}${cell.available ? '' : `, unavailable: ${cell.reason ?? ''}`}`}
                          aria-pressed={cell.date === form.start_date}
                          aria-disabled={!cell.available && cell.date !== keepDate && !openDays.has(cell.date)}
                          disabled={locked || isPast(cell)}
                          onClick={() => { if (!locked && (cell.available || cell.date === keepDate || openDays.has(cell.date))) pickDay(cell); }}
                          className={`${isPast(cell) ? 'opacity-35! line-through cursor-not-allowed!' : ''} w-[44px] h-[44px] mx-auto grid place-items-center content-center gap-[2px] rounded-[50%] border-0 text-[15px] ${cell.date === form.start_date ? 'bg-accent text-white font-[700]' : 'bg-transparent text-text font-[550]'} ${cell.available || cell.date === keepDate || openDays.has(cell.date) ? 'cursor-pointer hover:bg-[#222a40] focus-visible:outline-2 focus-visible:outline-accent' : 'text-[#5d6684] font-[400] opacity-100 cursor-default'}`}
                        >
                          <span>{cell.day}</span>
                          <span className="flex items-center gap-[2px] h-[6px]" aria-hidden="true">
                            {Array.from({ length: cell.dots }, (_, i) => <i key={i} className={`w-[4px] h-[4px] rounded-[50%] ${cell.date === form.start_date ? 'bg-white' : cell.hasNoShow ? 'bg-[#ef4444]' : 'bg-[#7c88ff]'}`} />)}
                            {cell.more > 0 && <em className="not-italic text-[8px] text-muted">+{cell.more}</em>}
                          </span>
                        </button>
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          </SkeletonShape>
          {hover && <DayCard cell={hover.cell} anchor={hover.anchor} activityLabel={activityLabel} />}
        </div>

        <div aria-hidden="true" className="hidden min-[640px]:block w-px self-stretch bg-[#1f2639]" />
        <div className="grid content-start gap-[12px]">
          {durationField}
          <div className="flex items-center justify-between gap-2">
            <span className="text-muted text-[13px] font-[600]">{form.start_date ? 'Start time' : slotsLocked && slotsLockedHint ? 'Start time' : 'Pick a day to see the start times.'}</span>
          </div>
          {slotsLocked && slotsLockedHint && <p className="m-0 text-muted text-[13px]">{slotsLockedHint}</p>}
          <SkeletonShape when={turning} label="Loading the hours">
          {selectedDay && (
            <div className="grid grid-cols-[repeat(3,_minmax(0,_1fr))] gap-[6px]" role="group" aria-label="Hour slots">
              {selectedDay.slots.map((slot) => {
                const hour = Number(slot.time.slice(0, 2));
                const free = slot.available || (selectedDay.date === keepDate && hour === keepHour);
                const chosen = free && Number(form.start_hour) === hour && Number(form.start_minute) === 0;
                const selectable = !slotsLocked && free;
                // Taken by a session that can still take applicants: offered for joining instead of a plain "Busy".
                const open = free ? null : dayRows.find((r) => Number(clock24(r.start_at).slice(0, 2)) === hour);
                if (open) {
                  return (
                    <button key={slot.time} type="button" disabled={locked} onClick={() => joinable.onDay(selectedDay.date, open.id)}
                      title={`${open.activity_label} ${open.time}: click to join it`}
                      className="h-[40px] rounded-[8px] border border-line-strong bg-transparent flex flex-col items-center justify-center text-[13px] leading-[1.2] text-text font-[600] cursor-pointer hover:bg-[#222a40]">
                      {slotLabel(slot.time)}
                      <span className="text-[11px] font-normal text-text-secondary leading-[1.2]">Join · {open.occupancy}</span>
                    </button>
                  );
                }
                return (
                  <button
                    key={slot.time}
                    type="button"
                    title={slot.reason || 'Free'}
                    aria-pressed={chosen}
                    aria-disabled={!selectable}
                    disabled={locked || slotsLocked}
                    onClick={() => { if (!locked && !slotsLocked && selectable) onPick({ date: selectedDay.date, hour }); }}
                    className={`h-[40px] rounded-[8px] border-0 flex flex-col items-center justify-center text-[13px] leading-[1.2] ${chosen ? 'bg-accent text-white font-[700]' : free ? (slotsLocked ? 'bg-[#161c2e] text-text font-[600] cursor-not-allowed' : 'bg-[#161c2e] text-text font-[600] cursor-pointer hover:bg-[#222a40]') : 'bg-transparent text-[#5d6684] font-[500] cursor-not-allowed'}`}
                  >
                    {slotLabel(slot.time)}
                    {!free && <span className="text-[11px] font-normal text-[#8a94ad] leading-[1.2]">{shortReason(slot.reason)}</span>}
                  </button>
                );
              })}
            </div>
          )}
          </SkeletonShape>
          {/* Two fixed rows: the suggested time slides in on its own row, Next stays where it is. */}
          <div className="grid justify-items-start gap-[8px]" role="group" aria-label="Suggested times">
            <button type="button" data-sk-open="" className="max-w-full inline-flex items-center gap-[5px] h-[36px] px-[8px] -ml-[8px] rounded-[8px] border-0 [background:transparent] text-[#aab4ff] text-[13px] font-[600] whitespace-nowrap cursor-pointer hover:bg-[#222a40] disabled:text-muted disabled:cursor-not-allowed" disabled={!suggested || locked || slotsLocked} title={suggested ? 'Use this time' : 'No free time in the next 60 days.'} onClick={() => suggest(Math.max(at, 0))}>
              {suggested ? (
                <>
                  <span>Suggested:</span>
                  <span className="overflow-hidden"><span key={suggested.label} className={at >= 0 ? 'slot-slide' : 'inline-block'}>{suggested.label}</span></span>
                </>
              ) : 'No available slots'}
            </button>
            {suggestions.length > 1 && !locked && !slotsLocked && (
              <button type="button" className={`${smallButton} whitespace-nowrap ${at < 0 ? 'invisible' : ''}`} title={`Suggestion ${at + 1} of ${suggestions.length}: show another free time`} onClick={() => suggest(at + 1)}>
                Next <FaChevronRight aria-hidden="true" className="text-[10px]" />
              </button>
            )}
          </div>
          <div className="inline-flex items-center justify-self-start overflow-hidden h-[36px] px-[10px] rounded-[8px] border border-[#2f3752] [background:#0a0e1a] text-[14px] text-text whitespace-nowrap" role="status" aria-live="polite">
            {form.start_date ? (
              <span key={`${form.start_date} ${form.start_hour}:${form.start_minute}`} className="slot-slide">
                <strong>{formatPickedDay(form.start_date)}</strong>
                <span className="text-muted mx-[6px]">·</span>
                {timeLabel(form.start_hour, form.start_minute)} to {endTimeLabel(form)}
              </span>
            ) : (
              <span className="text-muted">No date picked yet</span>
            )}
          </div>
          {joinRows.length > 0 && !locked && (
            <div className="flex items-center gap-[8px] flex-wrap pt-[12px] border-t border-line">
              {dayRows.length > 0 && (
                <button type="button" className={smallButton} onClick={() => joinable.onDay(form.start_date)}>
                  Join a session on this day ({dayRows.length})
                </button>
              )}
              {joinRows.length > dayRows.length && <button type="button" className={smallButton} onClick={joinable.onAll}>All available sessions ({joinRows.length})</button>}
            </div>
          )}
        </div>
      </div>
      </SkeletonShape>
    </div>
  );
}

/** Esc closes the top window only, not the Schedule Activity form under it. */
function useEscape(onClose) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);
}

/** The Join question, then the existing participant API; `onJoined` closes the form with a toast. */
function JoinDialog({ row, applicantId, applicantName, onJoined, onCancel }) {
  const isSales = useAuth().role === 'sales';
  const [agreedVia, setAgreedVia] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEscape(onCancel);
  const join = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await api.post(`/schedule-sessions/${row.id}/participants`, { applicant_id: Number(applicantId), agreed_via: agreedVia || undefined });
      onJoined(response.message || 'Applicant added to the session.');
    } catch (failure) {
      setError(firstValidationMessage(failure));
      setBusy(false);
    }
  };
  return (
    <Modal title="Join this session?" scheduleHead flush size="small" className="w-[min(560px,100%)]!" onClose={onCancel}>
      <div className="flex-[0_1_auto] min-h-0 overflow-y-auto grid gap-[18px] p-[22px_28px_24px] max-[640px]:p-4">
        <p className="m-0 text-text-secondary text-[14px] leading-[1.55]">{applicantName || 'This applicant'} will be added to this session.{isSales ? ' Admin approves it first.' : ''}</p>
        <div className="grid gap-[5px] p-[14px_16px] rounded-[10px] border border-line">
          <span className="text-text text-[14.5px] font-[600]">{[row.date_label, row.time].filter(Boolean).join(' · ')}</span>
          <span className="text-text-secondary text-[12.5px]">{[row.activity_label, row.brand?.name, row.venue].filter(Boolean).join(' · ')}</span>
          <span className="text-muted text-[12.5px]">{row.occupancy} applicants{row.people?.length ? `: ${row.people.join(', ')}` : ''}</span>
        </div>
        {isSales && (
          <label className="grid gap-[8px]">
            <span className="text-text text-[13.5px] font-[600]">Agreed with the applicant via <span className="text-muted font-normal">(optional)</span></span>
            <select value={agreedVia} onChange={(event) => setAgreedVia(event.target.value)} className="w-full h-[42px]! px-[14px]! rounded-[10px]! border border-line-strong [background-color:#070a13]! text-text text-[14px]!">
              <option value="">Not specified</option>
              {AGREED_VIA.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
        )}
        {error && <p className="m-0 text-[#f87171] text-[13px]" role="alert">{error}</p>}
      </div>
      <div className="flex-none flex justify-end gap-[10px] p-[16px_28px] max-[640px]:p-4 border-t border-line">
        <button type="button" className={`${BUTTON} ${TONE.plain}`} disabled={busy} onClick={onCancel}>Back</button>
        <button type="button" className={`${BUTTON} ${TONE.primary}`} disabled={busy} onClick={join}>{busy ? 'Joining…' : 'Join session'}</button>
      </div>
    </Modal>
  );
}

/** Live inline validation of the picked time, with the ways out. */
export function LiveScheduleCheck({ form, hours, applicantId, applicantName, activityType, activityLabel, availability, isAdmin, onUseNext, onJoined, onReassign }) {
  const window_ = formWindow(form, hours);
  const brandId = activityType === 'training' ? availability.data?.applicant_brand?.id ?? null : null;
  const request = window_ && applicantId && activityType ? {
    activity_type: activityType, brand_id: brandId, start_at: window_.start_at, end_at: window_.end_at,
    applicant_ids: [Number(applicantId)], venue: form.venue || null,
  } : null;
  const key = request ? JSON.stringify(request) : '';
  // Checked 300 ms after the last change (a timer callback, never a render-time setState).
  const [settledKey, setSettledKey] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setSettledKey(key), 300);
    return () => window.clearTimeout(timer);
  }, [key]);
  const check = useRemote(async () => (settledKey ? (await api.post('/schedule-sessions/evaluate', JSON.parse(settledKey))).data : null), [settledKey]);
  // A Join confirmation belongs to the time it was opened for.
  const [joiningFor, setJoiningFor] = useState(null);
  const joining = joiningFor?.key === key ? joiningFor.row : null;
  const setJoining = (row) => setJoiningFor(row ? { key, row } : null);
  const stopJoining = useCallback(() => setJoiningFor(null), []);

  if (!key) return null;
  const evaluation = settledKey === key ? check.data : null;
  if (!evaluation) return check.error && settledKey === key ? null : <div className="col-span-full h-[19px] flex items-center" role="status" aria-label="Checking this time"><span className="sk-fill h-[11px] w-[310px] max-w-full" /></div>;
  if (evaluation.status === 'ok') {
    return <p className="col-span-full m-0 text-[13px] text-text-secondary" role="status">This time is free.</p>;
  }
  const actions = liveActions(evaluation, { isAdmin, nextAvailable: availability.data?.next_available ?? null });
  return (
    <div className="col-span-full grid gap-[8px] p-[10px_12px] border border-[color:color-mix(in_srgb,_var(--danger,_#ef4444)_45%,_transparent)] rounded-[10px] [background:color-mix(in_srgb,_var(--danger,_#ef4444)_7%,_transparent)]" role="alert" aria-live="polite">
      <ul className="m-0 pl-[18px] grid gap-[3px] text-[12.5px] text-text">
        {(evaluation.reasons || []).map((reason) => <li key={reason}>{reason}</li>)}
      </ul>
      <div className="flex gap-2 flex-wrap">
        {actions.join && (
          <button type="button" className={smallButton} onClick={() => setJoining({
            id: actions.join.session_id, activity_label: activityLabel, date_label: formatPickedDay(form.start_date), time: actions.join.time, brand: actions.join.brand ? { name: actions.join.brand } : null, occupancy: actions.join.occupancy,
          })}>Join existing session</button>
        )}
        {actions.next && <button type="button" className={smallButton} onClick={() => onUseNext(actions.next)}>Use next available time</button>}
        {actions.reassign && <button type="button" className={smallButton} onClick={onReassign}>Reassign Sales</button>}
      </div>
      {joining && <JoinDialog row={joining} applicantId={applicantId} applicantName={applicantName} onJoined={onJoined} onCancel={stopJoining} />}
    </div>
  );
}

/** One session to join: when, where, how many and who. The status shows only when it is not a plain Confirmed. */
function SessionRow({ row, onJoin, onOpenMaster, day = false }) {
  return (
    <article className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 min-h-[74px] p-[14px_16px] rounded-[10px] border border-line">
      <span className="min-w-0 flex-[1_1_240px] grid gap-[6px]">
        <span className={`text-text text-[14px] font-[600] ${row.status === 'cancelled' ? 'line-through' : ''}`}>{day ? row.time : `${row.date_label} · ${row.time}`}</span>
        <span className="text-[12.5px] text-muted">{[row.activity_type === 'training' && row.brand?.name, row.venue || 'No venue', `${row.occupancy} applicants`, row.status !== 'confirmed' && row.status_label].filter(Boolean).join(' · ')}</span>
        {day && row.people?.length > 0 && <span className="text-[12.5px] text-text-secondary">{row.people.join(', ')}</span>}
      </span>
      <span className="flex-none flex gap-[6px]">
        <button type="button" className={`${sessionButton} w-[34px] px-0!`} aria-label="Open in Master Schedule" title="Open in Master Schedule" onClick={() => onOpenMaster(row)}><FaArrowUpRightFromSquare aria-hidden="true" className="text-[11px]" /></button>
        <button type="button" className={sessionButton} onClick={() => onJoin(row)}>Join</button>
      </span>
    </article>
  );
}

/** Opened from the picker: only the sessions of the picked day. A picked session opens with its Join question. */
export function DaySessions({ date, sessionId = null, rows, activityLabel, onClose, onShowAll, onOpenMaster, applicantId, applicantName, onJoined }) {
  const day = rows.filter((r) => r.date === date);
  const [joining, setJoining] = useState(() => day.find((r) => r.id === sessionId && r.joinable) ?? null);
  // Picked straight from an hour: Back returns to the form. Picked from the list: back to the list.
  const back = useCallback(() => { if (sessionId) onClose(); else setJoining(null); }, [sessionId, onClose]);
  if (joining) return <JoinDialog row={joining} applicantId={applicantId} applicantName={applicantName} onJoined={onJoined} onCancel={back} />;
  return <DayList date={date} day={day} total={rows.length} activityLabel={activityLabel} onClose={onClose} onShowAll={onShowAll} onOpenMaster={onOpenMaster} onJoin={setJoining} />;
}

function DayList({ date, day, total, activityLabel, onClose, onShowAll, onOpenMaster, onJoin }) {
  useEscape(onClose);
  return (
    <Modal title={`${activityLabel} sessions`} scheduleHead flush size="small" className="w-[min(560px,100%)]!" onClose={onClose}>
      <div className="flex-[0_1_auto] min-h-0 overflow-y-auto grid gap-[14px] p-[22px_28px_24px] max-[640px]:p-4">
        <h3 className="m-0 text-text text-[16px] font-[650]">{fullDay(date)}</h3>
        <div className="grid gap-[10px]">{day.map((row) => <SessionRow key={row.id} row={row} day onJoin={onJoin} onOpenMaster={onOpenMaster} />)}</div>
      </div>
      {total > day.length && (
        <div className="flex-none flex justify-end p-[16px_28px] max-[640px]:p-4 border-t border-line">
          <button type="button" className={`${BUTTON} ${TONE.plain}`} onClick={onShowAll}>All available sessions ({total})</button>
        </div>
      )}
    </Modal>
  );
}

/** Upcoming sessions of the activity by the applicant's Sales user (Orientation & Tasting only: Crew training is one applicant per session, so the modal shows no list for it). */
export function SessionsPanel({ applicantId, applicantName, activityType, activityLabel, onJoined, onOpenMaster, remote, open, setOpen }) {
  const [joining, setJoining] = useState(null);
  const stopJoining = useCallback(() => setJoining(null), []);
  const loading = remote.loading && !remote.error && (!remote.data || String(remote.data.applicant_id ?? applicantId) !== String(applicantId));
  const all = loading ? JOINABLE : remote.data?.sessions ?? null;
  const rows = all?.filter((r) => r.joinable) ?? null; // only the sessions the applicant can join
  const error = remote.error || remote.data?.reason || '';

  // One reason that blocks every session for this applicant (not a full or cancelled session):
  // shown once above the list instead of on every row.
  const sessionOnly = (r) => /full|capacity|seat|already in this session|This session is/i.test(r ?? '');
  const reasons = [...new Set((all ?? []).filter((r) => !r.joinable && !sessionOnly(r.reason)).map((r) => r.reason))];
  const locked = all?.length > 0 && !rows.length && reasons.length === 1 ? reasons[0] : null;

  if (!applicantId || !activityType) return null;
  return (
    <div id="upcoming-sessions" className="col-span-full flex flex-col gap-[10px] scroll-mt-[12px]" aria-busy={loading}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-3 text-left p-[12px_16px] rounded-[10px] border border-line [background:transparent] text-text cursor-pointer hover:border-line-strong hover:[background:var(--hover)]">
        <FaChevronRight aria-hidden="true" className={`flex-none text-[12px] text-muted [transition:transform_.16s_ease] ${open ? 'rotate-90' : ''}`} />
        <b className="text-[14px] font-[600]">Available sessions{rows && !loading ? ` (${rows.length})` : ''}</b>
      </button>
      {open && locked && <p role="note" className="m-0 text-text-secondary text-[13px] leading-[1.5]">{applicantName || 'This applicant'} cannot join yet. {locked}</p>}
      {open && <div className="grid gap-[10px]">
        {error && <p className="m-0 text-danger text-[12.5px]" role="alert">{error}</p>}
        {rows && !loading && !rows.length && !error && !locked && (
          <p className="m-0 text-muted text-[12.5px]">No {activityLabel} session to join right now. Pick a date and time above to start one.</p>
        )}
        <SkeletonShape when={loading} label="Loading sessions">
          <div className="grid gap-[10px]">
            {(rows ?? []).map((row) => <SessionRow key={row.id} row={row} onJoin={setJoining} onOpenMaster={onOpenMaster} />)}
          </div>
        </SkeletonShape>
      </div>}
      {joining && <JoinDialog row={joining} applicantId={applicantId} applicantName={applicantName} onJoined={onJoined} onCancel={stopJoining} />}
    </div>
  );
}
