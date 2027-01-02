import React, { useEffect, useMemo, useRef, useState } from 'react';
import AgreedVia from './AgreedVia';
import { Link } from 'react-router-dom';
import { api, ApiError, firstValidationMessage } from '../../lib/api';
import { Field, Modal, SCHEDULE_FORM_SIZE } from '../ApiUi';
import { FaUserGroup } from 'react-icons/fa6';
import { SkeletonShape } from '../SkeletonView';
import useOpening from '../../lib/useOpening';
import ApplicantPicker from './ApplicantPicker';
import useRemote from '../../lib/useRemote';
import {
  ACTIVITY_TYPES, BRANDED_TYPES, DEFAULT_DURATION_MINUTES, NO_BRAND_PREFERENCE, VENUE_OPTIONS,
  activityLabel, addMinutes, brandCheck, formatSessionRange, minutesBetween, sessionPayload, splitManila,
} from '../../lib/scheduleSessions';
import { closesMinutes, minutesLabel, toMinutes } from '../../lib/scheduleConfig';
import useScheduleConfig from '../../lib/useScheduleConfig';
import { useSessionAvailability } from '../../lib/useAvailability';
import { monthOfDate } from '../../lib/smartSchedule';
import { SmartStartPicker } from './SmartSchedule';
import useConfirm from '../ConfirmAction';

/*
 * Schedule form for the Master Schedule — create a session, edit one, or
 * Set Again for one participant. Every change runs the backend's rule check
 * (POST /schedule-sessions/evaluate, debounced); the backend checks again on
 * save. Clicking a suggested time only FILLS the form — the user still saves.
 *
 * mode: 'create' | 'edit' | 'setAgain'
 */
const DEBOUNCE_MS = 450;

function initialForm(mode, session, applicant) {
  if (mode === 'create') {
    return {
      applicant_ids: [], activity_type: 'orientation', brand_id: '', date: '', start: '', end: '',
      handler_id: '', venue: VENUE_OPTIONS[0], remarks: '', max_capacity: '',
    };
  }
  const start = splitManila(session.start_at);
  const end = splitManila(session.end_at);
  return {
    applicant_ids: mode === 'setAgain' ? [applicant.id] : [],
    activity_type: session.activity_type,
    brand_id: session.brand_id ? String(session.brand_id) : '',
    date: start.date,
    start: start.time,
    end: end.time,
    handler_id: session.handler_id ? String(session.handler_id) : '',
    venue: VENUE_OPTIONS.includes(session.venue) ? session.venue : VENUE_OPTIONS[0],
    remarks: mode === 'edit' ? (session.remarks || '') : '',
    max_capacity: mode === 'edit' ? String(session.max_capacity) : '',
  };
}

export default function SessionForm({ mode = 'create', session = null, applicant = null, brands = [], handlers = [], isAdmin, onClose, onSaved }) {
  const [form, setForm] = useState(() => initialForm(mode, session, applicant));
  // The one scheduling window (same values as the API save check and suggestions).
  const window_ = useScheduleConfig();
  const durationFor = (type) => window_.default_duration_minutes?.[type] || DEFAULT_DURATION_MINUTES[type] || 120;
  const defaultDuration = durationFor(form.activity_type);
  const [length, setLength] = useState(null); // the duration picked before a start time
  const [picked, setPicked] = useState({}); // id → row, kept when it leaves the list
  const [rawEvaluation, setEvaluation] = useState(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState('');
  const [overrideRemarks, setOverrideRemarks] = useState('');
  const [agreedVia, setAgreedVia] = useState('');
  const [fromSuggestion, setFromSuggestion] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  // Merge targets seen for this booking; saving another time later = "declined".
  const seenMergeTargets = useRef(new Set());
  const requestNo = useRef(0);

  const set = (patch) => setForm((current) => ({ ...current, ...patch }));
  const branded = BRANDED_TYPES.includes(form.activity_type);
  // The calendar picker replaces the native date/time inputs: month shown, and the data it shows.
  const [pickerMonth, setPickerMonth] = useState(() => monthOfDate(form.date));
  const spanMinutes = minutesBetween(form.start, form.end);
  const durationMinutes = spanMinutes > 0 ? spanMinutes : length ?? defaultDuration;
  const availability = useSessionAvailability(
    form.handler_id || null, form.activity_type, pickerMonth, durationMinutes, mode === 'edit' ? session.id : null,
  );

  const chosen = useMemo(() => {
    if (mode === 'setAgain') return [applicant];
    if (mode === 'edit') return (session?.active_participants || []).map((row) => row.applicant).filter(Boolean);
    return form.applicant_ids.map((id) => picked[id]).filter(Boolean);
  }, [mode, applicant, session, picked, form.applicant_ids]);

  // Who is free for this activity now: right stage, not scheduled yet, not done yet. The API decides.
  const free = useRemote(() => (mode === 'create'
    ? api.get('/activities/bookable', { activity_type: form.activity_type }).then((r) => ({ type: form.activity_type, rows: r.data }))
    : Promise.resolve(null)), [mode, form.activity_type]);
  const listReady = free.data?.type === form.activity_type;
  const opening = useOpening((mode !== 'create' || listReady || Boolean(free.error)) && !availability.loading);
  // A session belongs to one Sales user: with a handler picked, only that handler's applicants are listed.
  const ownedBy = (row, handlerId) => !handlerId || row.assigned_sales_user_id === undefined || String(row.assigned_sales_user_id) === String(handlerId);
  const freeRows = (listReady ? free.data.rows : []).filter((row) => ownedBy(row, form.handler_id))
    .map((row) => (branded && !row.preferred_brand_id ? { ...row, blocked: 'No selected brand yet' } : row));
  const brandName = (id) => brands.find((brand) => Number(brand.id) === Number(id))?.name || '';
  const capacity = Number(window_.capacity?.[form.activity_type]) || 0;
  const maxPick = Number(form.max_capacity) ? Math.min(Number(form.max_capacity), capacity || Infinity) : capacity;

  const togglePick = (row) => {
    const without = form.applicant_ids.filter((id) => id !== row.id);
    const ids = without.length < form.applicant_ids.length ? without : maxPick === 1 ? [row.id] : [...form.applicant_ids, row.id];
    setPicked((current) => ({ ...current, [row.id]: row }));
    const first = ids.length ? { ...picked, [row.id]: row }[ids[0]] : null;
    set({
      applicant_ids: ids,
      // The handler and the Training brand come from the applicant's own record.
      handler_id: form.handler_id || String(first?.assigned_sales_user_id ?? ''),
      ...(branded ? { brand_id: String(first?.preferred_brand_id ?? '') } : {}),
    });
  };
  const changeActivity = (type) => {
    setLength(null);
    set({ activity_type: type, applicant_ids: [], brand_id: '', max_capacity: '', ...(form.start ? { end: addMinutes(form.start, durationFor(type)) } : {}) });
  };
  const changeHandler = (id) => {
    const ids = form.applicant_ids.filter((a) => mode !== 'create' || ownedBy(picked[a] ?? {}, id));
    set({ handler_id: id, applicant_ids: ids, ...(mode === 'create' && branded && !ids.length ? { brand_id: '' } : {}) });
  };
  const brands_ = brandCheck(form.activity_type, form.brand_id, chosen);

  const ready = Boolean(form.date && form.start && form.end && minutesBetween(form.start, form.end) > 0
    && (mode !== 'create' || form.applicant_ids.length > 0));

  // Live rule check (debounced). Stale answers are ignored.
  useEffect(() => {
    if (!ready) return undefined;
    const ticket = ++requestNo.current;
    const timer = window.setTimeout(async () => {
      setChecking(true);
      setCheckError('');
      try {
        const body = { ...sessionPayload(form) };
        if (mode === 'create') body.applicant_ids = form.applicant_ids;
        if (mode === 'edit') body.session_id = session.id;
        if (mode === 'setAgain') { body.applicant_ids = [applicant.id]; body.set_again_session_id = session.id; delete body.max_capacity; }
        const response = await api.post('/schedule-sessions/evaluate', body);
        if (ticket !== requestNo.current) return;
        setEvaluation(response.data);
        (response.data.merge_targets || []).forEach((target) => seenMergeTargets.current.add(target.session_id));
      } catch (error) {
        if (ticket === requestNo.current) { setEvaluation(null); setCheckError(firstValidationMessage(error)); }
      } finally {
        if (ticket === requestNo.current) setChecking(false);
      }
    }, DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, form.applicant_ids, form.activity_type, form.brand_id, form.date, form.start, form.end, form.handler_id, form.venue, form.max_capacity]);

  // An unfinished form shows no verdict (the last one may be for other inputs).
  const evaluation = ready ? rawEvaluation : null;
  const status = evaluation?.status;
  const brandBlocked = branded && (brands_.missing.length > 0 || brands_.mismatched.length > 0);
  const mergeTargets = evaluation?.merge_targets || [];

  const save = async (decision = {}) => {
    setSaving(true);
    setSaveError('');
    const declined = status !== 'mergeable' ? [...seenMergeTargets.current] : [];
    const body = {
      ...sessionPayload(form),
      remarks: form.remarks || null,
      agreed_via: agreedVia || undefined,
      override_remarks: overrideRemarks.trim() || null,
      from_suggestion: fromSuggestion || undefined,
      declined_merge_session_ids: declined.length ? declined : undefined,
      ...decision,
    };
    try {
      let response;
      if (mode === 'create') {
        response = await api.post('/schedule-sessions', { ...body, applicant_ids: form.applicant_ids });
      } else if (mode === 'edit') {
        response = await api.put(`/schedule-sessions/${session.id}`, body);
      } else {
        delete body.max_capacity;
        response = await api.post(`/schedule-sessions/${session.id}/participants/${applicant.id}/set-again`, body);
      }
      onSaved?.(response);
    } catch (error) {
      // A refusal carries the backend's own evaluation: show it as-is.
      if (error instanceof ApiError && error.payload?.evaluation) setEvaluation(error.payload.evaluation);
      setSaveError(firstValidationMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const [confirm, question] = useConfirm();
  const askSave = (decision = {}, joins = null) => {
    const n = mode === 'create' ? form.applicant_ids.length : 0;
    confirm({
      title: joins ? 'Add to this session?' : mode === 'create' ? 'Save this session?' : mode === 'edit' ? 'Save the new schedule?' : 'Reschedule this applicant?',
      name: applicant ? applicant?.full_name : `${activityLabel(form.activity_type)}${n ? `, ${n} applicant${n === 1 ? '' : 's'}` : ''}`, person: Boolean(applicant),
      sub: joins ? `At ${joins}` : `${form.date}, ${form.start} to ${form.end}`,
      text: isAdmin ? 'It is official right away, and the applicants are told by email.' : 'It goes to Admin first. The applicants are told by email once it is approved.',
      action: 'Yes, save', run: () => save(decision),
    });
  };
  const applySuggestion = (slot) => {
    const start = splitManila(slot.start_at);
    const end = splitManila(slot.end_at);
    setFromSuggestion(true);
    set({ date: start.date, start: start.time, end: end.time });
  };
  // Whole hours that still fit before closing time (from the start picked, or from opening time).
  const longest = Math.max(1, Math.floor((closesMinutes() - toMinutes(form.start || window_.opens_at)) / 60));
  const lengths = [...new Set([...Array.from({ length: longest }, (_, i) => (i + 1) * 60), durationMinutes])].sort((a, b) => a - b);
  const changeLength = (minutes) => {
    setFromSuggestion(false);
    setLength(minutes);
    if (form.start) set({ end: addMinutes(form.start, minutes) });
  };

  // A calendar day or hour slot: the duration is kept, so the end time moves with the start.
  const pickSlot = ({ date, hour, month: nextMonth }) => {
    if (nextMonth) setPickerMonth(nextMonth);
    const patch = { date: date || form.date };
    if (Number.isFinite(hour)) {
      patch.start = `${String(hour).padStart(2, '0')}:00`;
      patch.end = addMinutes(patch.start, durationMinutes);
    }
    set(patch);
  };
  // What SmartStartPicker reads: the same field names the Schedule activity modal uses.
  const pickerForm = {
    start_date: form.date,
    start_hour: form.start ? Number(form.start.slice(0, 2)) : null,
    start_minute: form.start ? Number(form.start.slice(3, 5)) : 0,
    duration_choice: String(Math.round(durationMinutes / 60)),
  };

  const title = mode === 'create' ? 'Schedule a session'
    : mode === 'edit' ? `Edit ${activityLabel(session.activity_type)} session`
      : `Reschedule — ${applicant.full_name}`;

  // ---- Save area: what the user may do, by status and role ----
  const baseDisabled = saving || checking || !ready || !evaluation || brandBlocked;
  let actions;
  if (status === 'mergeable') {
    actions = (
      <>
        {isAdmin && mode === 'create' && mergeTargets.map((target) => (
          <button key={target.session_id} type="button" className="primary-button [-webkit-tap-highlight-color:transparent] min-h-[42px] inline-flex items-center justify-center gap-2 p-[0_16px] border border-transparent rounded-[12px] text-[#fff] [background:linear-gradient(135deg,_var(--accent),_var(--accent-2))] [box-shadow:0_12px_28px_color-mix(in_srgb,_var(--accent)_20%,_transparent)] text-[12px] font-[760] tracking-[.01em] [transition:transform_.18s_ease,_box-shadow_.18s_ease,_filter_.18s_ease] [&:hover:not(:disabled)]:[transform:translateY(-2px)] [&:hover:not(:disabled)]:[box-shadow:0_17px_34px_color-mix(in_srgb,_var(--accent)_27%,_transparent)] [&:hover:not(:disabled)]:[filter:saturate(1.08)] later:[&:active:not(:disabled)]:[transform:translateY(0)]" disabled={baseDisabled}
            onClick={() => askSave({ join_session_id: target.session_id }, target.time)}>
            Add to existing session · {target.time}
          </button>
        ))}
        <button type="button" className={isAdmin && mode === 'create' ? 'ghost-button later:min-h-[38px] inline-flex items-center justify-center later:gap-[7px] later:p-[0_14px] border later:border-line-strong later:rounded-[10px] later:text-text-secondary later:[background:transparent] later:text-[13px] later:font-[650] later:[transition:color_.16s_ease,_background_.16s_ease,_border-color_.16s_ease] later:[&:hover:not(:disabled)]:text-text later:[&:hover:not(:disabled)]:border-accent later:[&:hover:not(:disabled)]:[background:var(--hover)] focus-visible:[outline:2px_solid_var(--accent)] focus-visible:[outline-offset:2px] [.branch-production-line_&]:min-h-[40px]' : 'primary-button [-webkit-tap-highlight-color:transparent] min-h-[42px] inline-flex items-center justify-center gap-2 p-[0_16px] border border-transparent rounded-[12px] text-[#fff] [background:linear-gradient(135deg,_var(--accent),_var(--accent-2))] [box-shadow:0_12px_28px_color-mix(in_srgb,_var(--accent)_20%,_transparent)] text-[12px] font-[760] tracking-[.01em] [transition:transform_.18s_ease,_box-shadow_.18s_ease,_filter_.18s_ease] [&:hover:not(:disabled)]:[transform:translateY(-2px)] [&:hover:not(:disabled)]:[box-shadow:0_17px_34px_color-mix(in_srgb,_var(--accent)_27%,_transparent)] [&:hover:not(:disabled)]:[filter:saturate(1.08)] later:[&:active:not(:disabled)]:[transform:translateY(0)]'}
          disabled={baseDisabled || !evaluation.separate_allowed || (evaluation.warnings?.length > 0 && (!isAdmin || !overrideRemarks.trim()))}
          title={evaluation.separate_allowed ? undefined : (evaluation.separate_blockers || []).join(' ')}
          onClick={() => askSave({ create_separate: true })}>
          Create separate session
        </button>
      </>
    );
  } else {
    const warningBlocked = status === 'warning' && (!isAdmin || !overrideRemarks.trim());
    // The same Sales user is busy at this time, but that session has seats: Admin adds the applicants to it.
    const joinButtons = isAdmin && mode === 'create' ? mergeTargets.map((target) => (
      <button key={target.session_id} type="button" className="ghost-button min-h-[38px] inline-flex items-center justify-center gap-[7px] p-[0_14px] border border-line-strong rounded-[11px] text-text [background:transparent] text-[12px] font-[700]" disabled={saving || checking}
        onClick={() => askSave({ join_session_id: target.session_id }, target.time)}>
        Add to existing session · {target.time}
      </button>
    )) : null;
    actions = (
      <>
      {joinButtons}
      <button type="button" className="primary-button [-webkit-tap-highlight-color:transparent] min-h-[42px] inline-flex items-center justify-center gap-2 p-[0_16px] border border-transparent rounded-[12px] text-[#fff] [background:linear-gradient(135deg,_var(--accent),_var(--accent-2))] [box-shadow:0_12px_28px_color-mix(in_srgb,_var(--accent)_20%,_transparent)] text-[12px] font-[760] tracking-[.01em] [transition:transform_.18s_ease,_box-shadow_.18s_ease,_filter_.18s_ease] [&:hover:not(:disabled)]:[transform:translateY(-2px)] [&:hover:not(:disabled)]:[box-shadow:0_17px_34px_color-mix(in_srgb,_var(--accent)_27%,_transparent)] [&:hover:not(:disabled)]:[filter:saturate(1.08)] later:[&:active:not(:disabled)]:[transform:translateY(0)]" disabled={baseDisabled || status === 'blocked' || warningBlocked}
        onClick={() => askSave()}>
        {saving ? 'Saving…' : mode === 'create' ? 'Save session' : 'Save changes'}
      </button>
      </>
    );
  }

  return (
    <Modal
      title={title}
      icon={FaUserGroup}
      scheduleHead
      onClose={onClose}
      className={SCHEDULE_FORM_SIZE}
      footer={(
        <div className="w-full"><SkeletonShape when={opening} label="Loading">
        <div className="flex flex-wrap gap-2 justify-end w-full">
          <button type="button" className="ghost-button later:min-h-[38px] inline-flex items-center justify-center later:gap-[7px] later:p-[0_14px] border later:border-line-strong later:rounded-[10px] later:text-text-secondary later:[background:transparent] later:text-[13px] later:font-[650] later:[transition:color_.16s_ease,_background_.16s_ease,_border-color_.16s_ease] later:[&:hover:not(:disabled)]:text-text later:[&:hover:not(:disabled)]:border-accent later:[&:hover:not(:disabled)]:[background:var(--hover)] focus-visible:[outline:2px_solid_var(--accent)] focus-visible:[outline-offset:2px] [.branch-production-line_&]:min-h-[40px]" onClick={onClose}>Close</button>
          {actions}
        </div>
        </SkeletonShape></div>
      )}
    >
      {question}
      <SkeletonShape when={opening} label="Loading the form">
      <div className="ms-form grid grid-cols-[repeat(2,_minmax(0,_1fr))] gap-[12px_14px] later-2:[&_.full]:col-span-full max-[681px]:later:grid-cols-[minmax(0,_1fr)]">
        <Field label="Activity" required>
          <select value={form.activity_type} disabled={mode !== 'create'} onChange={(event) => changeActivity(event.target.value)}>
            {ACTIVITY_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
          </select>
        </Field>
        <Field label="Handler">
          <select value={form.handler_id} onChange={(event) => changeHandler(event.target.value)}>
            <option value="">{mode === 'create' ? 'Select handler' : 'No handler'}</option>
            {handlers.map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}
          </select>
        </Field>
        {mode === 'create' ? (
          <Field label={maxPick === 1 ? 'Applicant' : 'Applicants'} full required>
            <ApplicantPicker key={form.activity_type} rows={freeRows} loading={!listReady && !free.error} error={free.error} chosen={chosen} max={maxPick}
              detail={branded ? (row) => brandName(row.preferred_brand_id) : undefined} onToggle={togglePick}
              emptyText={`No applicant is free for ${activityLabel(form.activity_type)}${form.handler_id ? ' with this handler' : ''}.`} />
          </Field>
        ) : (
          <div className="[&_span]:text-muted [&_span]:text-[11px] [&_p]:m-[2px_0_0] [&_p]:text-text full [.ap-grid_&]:col-span-full">
            <span className="text-text-secondary! text-[13px]! font-[600]!">{mode === 'setAgain' ? 'Applicant (leaves the group, gets a new session)' : 'Participants'}</span>
            <p>{chosen.map((row) => row.full_name).join(', ') || '—'}</p>
          </div>
        )}
        {/* Training only: the brand the applicant selected at Orientation/Tasting. Another brand is refused, so it is shown and not asked. */}
        {branded && (
          <Field label="Brand" full>
            <select value={form.brand_id} disabled={mode !== 'edit' || Boolean(brands_.commonBrandId && String(brands_.commonBrandId) === form.brand_id)} onChange={(event) => set({ brand_id: event.target.value })}>
              <option value="">{mode === 'create' ? 'Select an applicant first' : 'Select brand'}</option>
              {brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
            </select>
          </Field>
        )}

        {/* Brand problems, named per applicant (H6). */}
        {branded && (brands_.missing.length > 0 || brands_.mismatched.length > 0) && (
          <div className="m-0 p-[9px_12px] border border-line rounded-[9px] text-[13px] [&_ul]:m-[4px_0_0] [&_ul]:pl-[18px] later:[&_p]:m-[4px_0_0] [&_a]:text-accent-text [&.is-ok]:border-[color:color-mix(in_srgb,_var(--success)_45%,_transparent)] [&.is-ok]:text-success-text later:[&.is-blocked]:border-[color:color-mix(in_srgb,_var(--danger)_45%,_transparent)] later:[&.is-blocked]:text-danger-text later-2:[&.is-merge]:border-[color:color-mix(in_srgb,_var(--accent-2)_50%,_transparent)] later-2:[&.is-merge]:text-text-secondary later-3:[&.is-warning]:border-[color:color-mix(in_srgb,_var(--warning)_50%,_transparent)] later-3:[&.is-warning]:text-[color:var(--warning-text)] is-blocked full [.ap-grid_&]:col-span-full" role="alert">
            {brands_.missing.map((row) => (
              <p key={`m-${row.id}`}>
                <strong>{row.full_name}:</strong> {NO_BRAND_PREFERENCE}{' '}
                <Link to="/applicants" state={{ focusApplicantId: row.id }}>Set it on the applicant →</Link>
              </p>
            ))}
            {brands_.mismatched.length > 0 && (
              <p>
                <strong>Brand preferences do not match{form.brand_id ? ' the session brand' : ''}:</strong>{' '}
                {brands_.mismatched.map((row) => `${row.full_name} (${row.preferred_brand?.name || '—'})`).join(', ')}
              </p>
            )}
          </div>
        )}

        {/* Date + free start times, the same calendar the Schedule activity modal uses. */}
        <SmartStartPicker
          availability={availability}
          month={pickerMonth}
          setMonth={setPickerMonth}
          form={pickerForm}
          onPick={pickSlot}
          activityLabel={activityLabel(form.activity_type)}
          noHandlerText=""
          slotsLocked={mode === 'create' && form.applicant_ids.length === 0}
          slotsLockedHint="Select an applicant first, then pick a start time."
          durationField={(
            <div>
              <label htmlFor="session-duration" className="block text-muted text-[13px] font-[600] mb-[6px]">Duration</label>
              <div className="flex items-center gap-3">
                <select id="session-duration" className="w-[120px] h-[44px] !m-0 [background:#0a0e1a] border border-[#2f3752] rounded-[8px] text-text text-[15px] px-[10px]" value={durationMinutes} onChange={(event) => changeLength(Number(event.target.value))}>
                  {lengths.map((minutes) => <option key={minutes} value={minutes}>{minutes % 60 ? `${minutes} min` : `${minutes / 60} hr${minutes === 60 ? '' : 's'}`}</option>)}
                </select>
                {form.end && <p className="m-0 text-[13px] text-muted whitespace-nowrap" role="status">Ends at <strong className="text-text">{minutesLabel(toMinutes(form.end))}</strong></p>}
              </div>
            </div>
          )}
        />
        <Field label="Venue">
          <select value={form.venue} onChange={(event) => set({ venue: event.target.value })}>
            {VENUE_OPTIONS.map((venue) => <option key={venue} value={venue}>{venue}</option>)}
          </select>
        </Field>
        {mode !== 'setAgain' && capacity !== 1 && (
          <Field label="Max applicants">
            <input type="number" min="1" max={capacity || undefined} placeholder={capacity ? `${capacity}` : undefined} value={form.max_capacity} onChange={(event) => set({ max_capacity: event.target.value })} />
          </Field>
        )}
        {!isAdmin && <AgreedVia value={agreedVia} onChange={setAgreedVia} moving={mode !== 'create'} />}
        <Field label="Remarks (optional)" full>
          <textarea rows={2} value={form.remarks} onChange={(event) => set({ remarks: event.target.value })} />
        </Field>

        {/* ---- Live rule check ---- */}
        <section className="grid gap-2 full [.ap-grid_&]:col-span-full" aria-live="polite">
          {!ready ? (
            null
          ) : checking && !evaluation ? (
            <p className="text-muted text-[13px]">Checking the schedule…</p>
          ) : checkError ? (
            <p className="m-0 p-[9px_12px] border border-line rounded-[9px] text-[13px] [&_ul]:m-[4px_0_0] [&_ul]:pl-[18px] later:[&_p]:m-[4px_0_0] [&_a]:text-accent-text [&.is-ok]:border-[color:color-mix(in_srgb,_var(--success)_45%,_transparent)] [&.is-ok]:text-success-text later:[&.is-blocked]:border-[color:color-mix(in_srgb,_var(--danger)_45%,_transparent)] later:[&.is-blocked]:text-danger-text later-2:[&.is-merge]:border-[color:color-mix(in_srgb,_var(--accent-2)_50%,_transparent)] later-2:[&.is-merge]:text-text-secondary later-3:[&.is-warning]:border-[color:color-mix(in_srgb,_var(--warning)_50%,_transparent)] later-3:[&.is-warning]:text-[color:var(--warning-text)] is-blocked">{checkError}</p>
          ) : evaluation ? (
            <EvaluationView
              evaluation={evaluation}
              isAdmin={isAdmin}
              overrideRemarks={overrideRemarks}
              setOverrideRemarks={setOverrideRemarks}
              onSuggestion={applySuggestion}
              checking={checking}
            />
          ) : null}
          {saveError && <p className="m-0 p-[9px_12px] border border-line rounded-[9px] text-[13px] [&_ul]:m-[4px_0_0] [&_ul]:pl-[18px] later:[&_p]:m-[4px_0_0] [&_a]:text-accent-text [&.is-ok]:border-[color:color-mix(in_srgb,_var(--success)_45%,_transparent)] [&.is-ok]:text-success-text later:[&.is-blocked]:border-[color:color-mix(in_srgb,_var(--danger)_45%,_transparent)] later:[&.is-blocked]:text-danger-text later-2:[&.is-merge]:border-[color:color-mix(in_srgb,_var(--accent-2)_50%,_transparent)] later-2:[&.is-merge]:text-text-secondary later-3:[&.is-warning]:border-[color:color-mix(in_srgb,_var(--warning)_50%,_transparent)] later-3:[&.is-warning]:text-[color:var(--warning-text)] is-blocked" role="alert">{saveError}</p>}
        </section>
      </div>
      </SkeletonShape>
    </Modal>
  );
}

function EvaluationView({ evaluation, isAdmin, overrideRemarks, setOverrideRemarks, onSuggestion, checking }) {
  const { status, reasons = [], warnings = [], merge_targets: targets = [], suggested_times: slots = [] } = evaluation;

  return (
    <div className={`grid gap-2 [&.is-stale]:opacity-[.6] is-${status}${checking ? ' is-stale' : ''}`}>
      {status === 'ok' && <p className="m-0 text-text-secondary text-[13px]">This time is free.</p>}

      {status === 'blocked' && (
        <div className="m-0 p-[9px_12px] border border-line rounded-[9px] text-[13px] [&_ul]:m-[4px_0_0] [&_ul]:pl-[18px] later:[&_p]:m-[4px_0_0] [&_a]:text-accent-text [&.is-ok]:border-[color:color-mix(in_srgb,_var(--success)_45%,_transparent)] [&.is-ok]:text-success-text later:[&.is-blocked]:border-[color:color-mix(in_srgb,_var(--danger)_45%,_transparent)] later:[&.is-blocked]:text-danger-text later-2:[&.is-merge]:border-[color:color-mix(in_srgb,_var(--accent-2)_50%,_transparent)] later-2:[&.is-merge]:text-text-secondary later-3:[&.is-warning]:border-[color:color-mix(in_srgb,_var(--warning)_50%,_transparent)] later-3:[&.is-warning]:text-[color:var(--warning-text)] is-blocked">
          <strong>This time cannot be used:</strong>
          <ul>{reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
          {targets.length > 0 && (
            <p className="text-muted text-[13px]">
              Join instead: {targets.map((target) => `${formatSessionRange(target.start_at, target.end_at)} (${target.occupancy})`).join(', ')}
              {isAdmin ? '. Use "Add to existing session".' : '. Use Schedule activity to join it.'}
            </p>
          )}
        </div>
      )}

      {status === 'mergeable' && (
        <div className="m-0 p-[9px_12px] border border-line rounded-[9px] text-[13px] [&_ul]:m-[4px_0_0] [&_ul]:pl-[18px] later:[&_p]:m-[4px_0_0] [&_a]:text-accent-text [&.is-ok]:border-[color:color-mix(in_srgb,_var(--success)_45%,_transparent)] [&.is-ok]:text-success-text later:[&.is-blocked]:border-[color:color-mix(in_srgb,_var(--danger)_45%,_transparent)] later:[&.is-blocked]:text-danger-text later-2:[&.is-merge]:border-[color:color-mix(in_srgb,_var(--accent-2)_50%,_transparent)] later-2:[&.is-merge]:text-text-secondary later-3:[&.is-warning]:border-[color:color-mix(in_srgb,_var(--warning)_50%,_transparent)] later-3:[&.is-warning]:text-[color:var(--warning-text)] is-merge">
          <strong>An overlapping session can be merged with this one:</strong>
          <ul>
            {targets.map((target) => (
              <li key={target.session_id}>
                {formatSessionRange(target.start_at, target.end_at)} · {target.brand || 'Any brand'} · {target.handler || 'No handler'} · {target.occupancy} — {target.why}
              </li>
            ))}
          </ul>
          {!isAdmin && <p className="text-muted text-[13px]">Only Admin can merge sessions. You can save a separate session or pick another time.</p>}
          {!evaluation.separate_allowed && (evaluation.separate_blockers || []).map((reason) => <p key={reason} className="text-muted text-[13px]">Separate session: {reason}</p>)}
        </div>
      )}

      {warnings.length > 0 && (
        <div className="m-0 p-[9px_12px] border border-line rounded-[9px] text-[13px] [&_ul]:m-[4px_0_0] [&_ul]:pl-[18px] later:[&_p]:m-[4px_0_0] [&_a]:text-accent-text [&.is-ok]:border-[color:color-mix(in_srgb,_var(--success)_45%,_transparent)] [&.is-ok]:text-success-text later:[&.is-blocked]:border-[color:color-mix(in_srgb,_var(--danger)_45%,_transparent)] later:[&.is-blocked]:text-danger-text later-2:[&.is-merge]:border-[color:color-mix(in_srgb,_var(--accent-2)_50%,_transparent)] later-2:[&.is-merge]:text-text-secondary later-3:[&.is-warning]:border-[color:color-mix(in_srgb,_var(--warning)_50%,_transparent)] later-3:[&.is-warning]:text-[color:var(--warning-text)] is-warning">
          <ul>{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
          {isAdmin ? (
            <label className="grid gap-1 mt-2 text-text-secondary text-[13px] [&_textarea]:w-full">
              <span>Override remarks (required to save)</span>
              <textarea rows={2} value={overrideRemarks} onChange={(event) => setOverrideRemarks(event.target.value)} />
            </label>
          ) : (
            <p>Pick another time or handler, or ask Admin.</p>
          )}
        </div>
      )}

      {slots.length > 0 && status !== 'ok' && (
        <div className="grid gap-[6px] text-muted text-[13px] [&_div]:flex [&_div]:flex-wrap [&_div]:gap-[6px]">
          <span>Suggested times</span>
          <div>{slots.map((slot) => (
            <button key={slot.start_at} type="button" className="ghost-button later:min-h-[38px] inline-flex items-center justify-center later:gap-[7px] later:p-[0_14px] border later:border-line-strong later:rounded-[10px] later:text-text-secondary later:[background:transparent] later:text-[13px] later:font-[650] later:[transition:color_.16s_ease,_background_.16s_ease,_border-color_.16s_ease] later:[&:hover:not(:disabled)]:text-text later:[&:hover:not(:disabled)]:border-accent later:[&:hover:not(:disabled)]:[background:var(--hover)] focus-visible:[outline:2px_solid_var(--accent)] focus-visible:[outline-offset:2px] [.branch-production-line_&]:min-h-[40px]" onClick={() => onSuggestion(slot)}>{slot.label}</button>
          ))}</div>
        </div>
      )}
    </div>
  );
}
