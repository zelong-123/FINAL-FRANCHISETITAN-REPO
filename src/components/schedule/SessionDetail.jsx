import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FaArrowRightArrowLeft, FaBan, FaCheck, FaClock, FaCodeMerge, FaLocationDot, FaPenToSquare, FaRotate, FaTag, FaTrashCan, FaUser, FaUsers, FaXmark } from 'react-icons/fa6';
import SessionConfirm from './SessionConfirm';
import SessionMergeList, { SearchBox, sessionButton } from './SessionMergeList';
import { api, firstValidationMessage } from '../../lib/api';
import { Modal, Notice } from '../ApiUi';
import { SkeletonShape } from '../SkeletonView';
import { sampleSession } from '../../lib/skeletonSamples';
import RecordCode from '../RecordCode';
import { formatDate, titleCase } from '../../lib/format';
import { STATUS_COLORS, activityLabel, formatSessionRange, participantDidNotAttend, statusLabel } from '../../lib/scheduleSessions';

/*
 * Session details: participants, history and the actions the role may take.
 * Nothing happens without a click + confirmation; the backend re-checks every
 * rule. Removing the LAST participant never cancels the session by itself —
 * the user is asked: "This session has no participants left. Cancel it?"
 */
export default function SessionDetail({ preview = null, sessionId, can, onClose, onChanged, onEdit, onSetAgain }) {
  const [loaded, setSession] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null); // { kind, ... }
  const [remarks, setRemarks] = useState('');
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeTargets, setMergeTargets] = useState(null); // null while the list loads
  const [mergeShown, setMergeShown] = useState(false); // stays drawn while its side slides away
  const [query, setQuery] = useState('');
  const [dropTargetId, setDropTargetId] = useState(null);
  const [mergePick, setMergePick] = useState([]); // applicant ids chosen for the merge confirmation
  const [drag, setDrag] = useState(null); // { id, x, y, width, height, offsetY } while an applicant row is dragged
  const dragRef = React.useRef(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const response = await api.get(`/schedule-sessions/${sessionId}`);
      setSession(response.data);
    } catch (loadError) {
      setError(firstValidationMessage(loadError));
    }
  }, [sessionId]);

  useEffect(() => { void load(); }, [load]);

  const run = async (request, message, after) => {
    setBusy(true);
    setError('');
    try {
      const response = await request();
      setNotice(message);
      setConfirm(null);
      setRemarks('');
      await load();
      onChanged?.();
      after?.(response);
    } catch (actionError) {
      setError(firstValidationMessage(actionError));
    } finally {
      setBusy(false);
    }
  };

  // Until it arrives, the window is drawn from the card that was clicked, as a loading view.
  const waiting = !loaded && !error;
  const session = loaded ?? (waiting ? sampleSession(preview) : null);
  const live = ['pending', 'confirmed'].includes(session?.status);
  const participants = session?.active_participants || [];
  // Same "did not attend" rule as the Master Schedule card, so the red status here matches the
  // red card: No Show seats, and live sessions whose start already passed with a seat never
  // completed. Set Again / Adjust resets the seat, so the red status clears on its own.
  const didNotAttend = (participant) => participantDidNotAttend(session, participant);
  const didNotAttendCount = participants.filter(didNotAttend).length;

  const toggleMerge = async () => {
    if (mergeOpen) {
      setMergeOpen(false);
      return;
    }
    setMergeTargets(null);
    setMergeOpen(true);
    setMergeShown(true);
    setBusy(true);
    setError('');
    try {
      const start = new Date(session.start_at);
      const from = new Date(start.getTime() - 14 * 864e5).toISOString();
      const to = new Date(start.getTime() + 14 * 864e5).toISOString();
      const response = await api.post(`/schedule-sessions/${session.id}/evaluate-drag`, { from, to });
      // Business day (Manila/+08:00) of a timestamp, so past and same-day sessions are dropped in the UI too.
      const dayOf = (value) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(value));
      const today = dayOf(new Date());
      const verdicts = new Map((response.data.targets || []).map((row) => [row.session_id, row]));
      // Details (time, handler, venue) for the list, from the calendar feed. Targets the server did not return (past or same day) are not shown.
      const feed = verdicts.size ? await api.get('/schedule-sessions', { from, to }) : { data: [] };
      const visible = (feed.data || []).filter((row) => verdicts.has(row.id) && dayOf(row.start_at) > today);
      setMergeTargets(visible.map((row) => ({ ...row, partial: verdicts.get(row.id).partial ?? null, locked: verdicts.get(row.id).status !== 'mergeable' && !verdicts.get(row.id).partial, lockedReason: verdicts.get(row.id).reasons?.[0] })));
    } catch (mergeError) {
      setMergeOpen(false);
      setError(firstValidationMessage(mergeError));
    } finally {
      setBusy(false);
    }
  };

  // Pick which applicants move: all of them by default, or as many as the open seats take when the whole group does not fit.
  // Dragged: only the applicant that was dropped is chosen; the others can still be ticked.
  const openMergeConfirm = (target, dragged = null) => {
    const able = target.partial?.applicant_ids;
    setMergePick(dragged ? [dragged].filter((id) => !able || able.includes(id)) : target.partial ? target.partial.applicant_ids.slice(0, target.partial.seats) : participants.map((p) => p.applicant_id));
    setConfirm({ kind: 'merge', target });
  };

  const removeParticipant = (participant) => run(
    () => api.delete(`/schedule-sessions/${session.id}/participants/${participant.applicant_id}`),
    `${participant.applicant?.full_name || 'Participant'} was removed from the session.`,
    (response) => {
      if (response.data?.empty_session) setConfirm({ kind: 'empty' });
    },
  );

  const closeConfirm = useCallback(() => { setConfirm(null); setError(''); }, []);
  const runConfirmed = () => {
    const at = `/schedule-sessions/${session.id}`;
    if (confirm.kind === 'confirm') void run(() => api.post(`${at}/confirm`, {}), 'Session approved. The applicants are told by email.');
    if (confirm.kind === 'cancel') void run(() => api.post(`${at}/cancel`, { remarks: remarks || null }), 'Session cancelled.');
    if (confirm.kind === 'empty') void run(() => api.post(`${at}/cancel`, { remarks: 'No participants left.' }), 'Session cancelled.');
    if (confirm.kind === 'remove') void removeParticipant(confirm.participant);
    if (confirm.kind === 'merge') {
      void run(() => api.post(`${at}/merge`, { target_session_id: confirm.target.id, applicant_ids: mergePick }), 'Sessions merged.', () => { setMergeOpen(false); onClose(); });
    }
  };

  const floatingRow = drag && typeof document !== 'undefined' ? createPortal(
    <div style={{ position: 'fixed', left: drag.x, top: drag.y, width: drag.width, zIndex: 2147483601, pointerEvents: 'none', boxShadow: '0 14px 36px rgba(0,0,0,.5)', border: '1px solid var(--accent)', borderRadius: '9px', background: 'color-mix(in srgb, var(--panel) 80%, transparent)', opacity: 0.85, padding: '8px 10px' }} className="flex items-center gap-3">
      <span aria-hidden="true" className="w-[34px] h-[34px] shrink-0 grid place-items-center rounded-full text-[#fff] text-[11px] font-[700] [background:linear-gradient(135deg,_var(--accent),_var(--accent-2))]">{(drag.name || 'A').split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</span>
      <div className="grid gap-[2px] min-w-0"><strong>{drag.name}</strong><small className="text-muted text-[11px]">{drag.code}</small></div>
    </div>,
    document.body,
  ) : null;

  const known = !waiting || Boolean(preview); // opened from a card: its time and status are real already
  const canMerge = live && can.merge && session.activity_type !== 'training';
  const history = (session?.history || []).slice().reverse();
  const seats = Number(session?.max_capacity || 0) || Number(String(session?.occupancy || '').split('/')[1]?.match(/\d+/)?.[0] || 0);
  const words = query.trim().toLowerCase();
  const shownPeople = participants.filter((p) => !words || `${p.applicant?.full_name} ${p.applicant?.applicant_code}`.toLowerCase().includes(words));
  const dragging = mergeOpen && Boolean(mergeTargets?.length) && can.merge;
  const facts = session ? [
    [FaArrowRightArrowLeft, 'Activity', activityLabel(session.activity_type)],
    [FaTag, 'Brand', session.brand?.name || (session.activity_type === 'orientation' ? 'Any (Orientation/Tasting)' : '—')],
    [FaUser, 'Handler', session.handler?.full_name || '—'],
    [FaLocationDot, 'Venue', session.venue || '—'],
  ] : [];

  return (
    <>
    {floatingRow}
    <Modal
      title={(
        <span className="flex flex-col gap-[7px]">
          <span className="flex flex-wrap items-center gap-x-[10px] gap-y-1">
            <span className={`text-[18px] font-[800] tracking-[-.01em] ${session?.status === 'cancelled' ? 'line-through decoration-[2px] text-muted' : ''}`}>{session ? `${session.activity_label} session` : 'Session'}</span>
            {session && known && (
              <span className="inline-flex items-center gap-[6px] p-[2px_9px] rounded-[999px] [background:color-mix(in_srgb,_var(--chip)_16%,_transparent)] text-[color:var(--chip)] text-[11px] font-[600]" style={{ '--chip': STATUS_COLORS[session.status] }}>
                <i aria-hidden="true" className="w-[6px] h-[6px] rounded-full bg-current" />{statusLabel(session.status)}
              </span>
            )}
            {session?.merge_suggested && <span className="p-[2px_9px] rounded-[999px] [background:color-mix(in_srgb,_var(--accent-2)_85%,_transparent)] text-[#fff] text-[11px] font-[600]">Merge suggested</span>}
          </span>
          {session && (known
            ? <span className="flex items-center gap-[7px] text-text-secondary text-[13px] font-normal"><FaClock aria-hidden="true" className="text-[#aab4ff] text-[13px]" />{formatSessionRange(session.start_at, session.end_at)}</span>
            : <span className="sk-fill h-[12px] w-[190px]" />)}
        </span>
      )}
      actions={live && known ? (
        <>
          {can.confirm && session.status === 'pending' && (
            <button type="button" className={`${sessionButton} border-transparent! bg-primary! text-white! hover:bg-[var(--primary-hover)]!`} disabled={busy || waiting} onClick={() => setConfirm({ kind: 'confirm' })}><FaCheck aria-hidden="true" /><span className="max-[640px]:sr-only">Approve</span></button>
          )}
          {can.schedule && <button type="button" className={sessionButton} disabled={busy || waiting} onClick={() => onEdit?.(session)}><FaPenToSquare aria-hidden="true" /><span className="max-[640px]:sr-only">Edit session</span></button>}
          {canMerge && (
            <button type="button" className={`${sessionButton} ${mergeOpen ? 'border-[var(--accent)]! text-[#aab4ff]!' : ''}`} aria-expanded={mergeOpen} disabled={busy || waiting} onClick={() => void toggleMerge()}>
              {mergeOpen ? <><FaXmark aria-hidden="true" /><span className="max-[640px]:sr-only">Close merge</span></> : <><FaCodeMerge aria-hidden="true" /><span className="max-[640px]:sr-only">Merge…</span></>}
            </button>
          )}
          {can.cancel && <button type="button" className={`${sessionButton} border-transparent! bg-[#c9374a]! text-white! hover:bg-[#dc4257]!`} disabled={busy || waiting} onClick={() => setConfirm({ kind: 'cancel' })}><FaBan aria-hidden="true" /><span className="max-[640px]:sr-only">Cancel session</span></button>}
        </>
      ) : null}
      onClose={onClose}
      size="wide"
      chromeColor="#070A13"
      className="w-[min(1080px,100%)]!"
      flush
    >
      <Notice type="error">{confirm ? '' : error}</Notice>
      <Notice type="success">{notice}</Notice>
      {/* One size for the window, merging or not, however many applicants: the lists scroll inside. */}
      {session && (
        <SkeletonShape when={waiting} label="Loading the session">
        <div className="flex flex-col min-[901px]:h-[min(640px,calc(100dvh_-_150px))]">
          <dl className="flex-none m-0 p-[20px_28px] max-[640px]:p-4 border-b border-line grid gap-x-7 gap-y-4 grid-cols-2 min-[901px]:grid-cols-[repeat(5,minmax(0,1fr))]">
            {facts.map(([Icon, label, value]) => (
              <div key={label} className="min-w-0"><dt className="flex items-center gap-[6px] text-muted text-[12px] font-[650] uppercase tracking-[.04em]"><Icon aria-hidden="true" className="text-[11px]" />{label}</dt><dd className="m-[7px_0_0] text-text text-[14px]">{value}</dd></div>
            ))}
            <div className="min-w-0">
              <dt className="flex items-center justify-between gap-2 text-muted text-[12px] font-[650] uppercase tracking-[.04em]"><span className="flex items-center gap-[6px]"><FaUsers aria-hidden="true" className="text-[11px]" />Applicants</span><span className="text-[#aab4ff] normal-case tracking-normal whitespace-nowrap">{session.occupancy}</span></dt>
              <dd className="m-[13px_0_0] h-[6px] rounded-full bg-surface-strong overflow-hidden"><span data-sk-block="" className="block h-full rounded-full bg-[var(--accent)]" style={{ width: `${seats ? Math.min(100, (participants.length / seats) * 100) : 0}%` }} /></dd>
            </div>
            {session.remarks && <div className="col-span-full"><dt className="text-muted text-[12px] font-[650] uppercase tracking-[.04em]">Remarks</dt><dd className="m-[4px_0_0] text-text-secondary text-[13px]">{session.remarks}</dd></div>}
          </dl>

          {/* The applicants keep their place on the left; the sessions to merge into slide in from the right. */}
          <div className="flex-1 min-h-0 flex max-[900px]:flex-col overflow-hidden">
            <section className="min-w-0 min-h-0 min-[901px]:flex-[1_1_0] flex flex-col gap-4 p-[24px_28px_28px] max-[640px]:p-4" aria-label="Applicants and history">
              <div className="flex-none flex flex-wrap items-center gap-x-4 gap-y-3 min-h-[34px]">
                <h3 className="m-0 text-text text-[16px] font-[650]">Applicants</h3>
                {didNotAttendCount > 0 && <span className="text-[12px] text-[#ef4444] whitespace-nowrap">{didNotAttendCount} did not attend</span>}
                {participants.length > 1 && <SearchBox value={query} onChange={setQuery} placeholder="Filter by name or ID…" className="ml-auto flex-[0_1_300px]" />}
              </div>
              {dragging && <p className="flex-none m-0 -mt-[6px] text-muted text-[12px]">Drag an applicant onto a session, or choose Merge into.</p>}
              <div className="min-h-0 min-[901px]:overflow-y-auto pr-[2px]">
              {!shownPeople.length ? <p className="m-0 text-muted text-[13px]">{participants.length ? 'No applicant matches.' : 'This session has no participants left.'}</p> : (
              <ul className="grid gap-[12px] m-0 p-0 [list-style:none] grid-cols-[repeat(auto-fill,minmax(min(100%,390px),1fr))]">
                {shownPeople.map((participant) => (
                  <li key={participant.id} onPointerDown={(event) => {
                    if (!dragging || busy || event.button !== 0) return;
                    if (event.target.closest('button')) return;
                    const rect = event.currentTarget.getBoundingClientRect();
                    dragRef.current = { id: participant.id, startX: event.clientX, startY: event.clientY, offsetX: event.clientX - rect.left, offsetY: event.clientY - rect.top, moved: false, target: null };
                    event.currentTarget.setPointerCapture(event.pointerId);
                  }} onPointerMove={(event) => {
                    const current = dragRef.current;
                    if (!current || current.id !== participant.id) return;
                    if (!current.moved && Math.hypot(event.clientX - current.startX, event.clientY - current.startY) < 4) return;
                    current.moved = true;
                    const rect = event.currentTarget.getBoundingClientRect();
                    setDrag({ id: participant.id, x: event.clientX - current.offsetX, width: rect.width, y: event.clientY - current.offsetY, name: participant.applicant?.full_name || 'Applicant', code: participant.applicant?.applicant_code || '' });
                    const under = document.elementFromPoint(event.clientX, event.clientY);
                    const targetRow = under?.closest?.('[data-merge-target]');
                    const targetId = targetRow ? Number(targetRow.dataset.mergeTarget) : null;
                    const target = mergeTargets?.find((item) => item.id === targetId) || null;
                    current.target = target && !target.locked ? target : null;
                    setDropTargetId(current.target ? current.target.id : null);
                  }} onPointerUp={() => {
                    const current = dragRef.current;
                    dragRef.current = null;
                    setDrag(null);
                    setDropTargetId(null);
                    if (current?.moved && current.target && !busy) openMergeConfirm(current.target, participant.applicant_id);
                  }} onPointerCancel={() => { dragRef.current = null; setDrag(null); setDropTargetId(null); }} className={`flex items-center gap-[14px] p-[14px_16px] border border-line rounded-[12px] bg-[var(--surface-subtle)] ${dragging ? 'cursor-grab touch-none select-none' : ''} ${drag?.id === participant.id ? 'opacity-40' : ''}`}>
                    <span data-sk-block="" aria-hidden="true" className="w-[38px] h-[38px] shrink-0 grid place-items-center rounded-full text-[#fff] text-[12px] font-[700] [background:linear-gradient(135deg,_var(--accent),_var(--accent-2))]">{(participant.applicant?.full_name || 'A').split(' ').map((part) => part[0]).slice(0, 2).join('').toUpperCase()}</span>
                    <div className="flex-1 min-w-0 grid justify-items-start gap-[4px]">
                      <span className="flex flex-wrap items-center gap-x-[8px]">
                        <span className="text-text text-[14px] font-[600]">{participant.applicant?.full_name || 'Applicant'}</span>
                        {didNotAttend(participant)
                          ? <span className="text-[12px] text-[#ef4444] whitespace-nowrap">Did not attend</span>
                          : <span className="text-[12px] text-[#aab4ff]">{titleCase(participant.attendance_status)}{participant.admin_attended_by_name ? ` · Attended (${participant.admin_attended_by_name})` : ''}</span>}
                      </span>
                      <RecordCode code={participant.applicant?.applicant_code} label="Applicant ID" />
                    </div>
                    {live && (
                      <div className="flex-none flex gap-[6px]">
                        {can.schedule && !participant.activity_done && participant.attendance_status !== 'attended' && <button type="button" className={sessionButton} disabled={busy} onClick={() => onSetAgain?.(session, participant.applicant)}><FaRotate aria-hidden="true" /><span className="max-[640px]:sr-only">Set again</span></button>}
                        {can.remove && <button type="button" className={`${sessionButton} w-[34px] px-0! hover:text-[#f87171]! hover:border-[rgba(248,113,113,.5)]!`} disabled={busy} aria-label={`Remove ${participant.applicant?.full_name || 'applicant'}`} title="Remove from this session" onClick={() => setConfirm({ kind: 'remove', participant })}><FaTrashCan aria-hidden="true" /></button>}
                      </div>
                    )}
                  </li>
                ))}
                {/* The seats still free, so a session with few applicants reads as open instead of empty. */}
                {live && !mergeOpen && !words && Array.from({ length: Math.max(0, seats - participants.length) }, (_, i) => (
                  <li key={`seat-${i}`} className="flex items-center gap-[14px] min-h-[68px] p-[14px_16px] border border-dashed border-line-strong rounded-[12px] text-muted text-[13px]">
                    <span aria-hidden="true" className="w-[38px] h-[38px] shrink-0 grid place-items-center rounded-full border border-dashed border-line-strong text-[13px]"><FaUser /></span>
                    Empty
                  </li>
                ))}
              </ul>
              )}
              <section className="mt-[26px]" aria-label="History">
                <h3 className="m-0 mb-[8px] text-text text-[16px] font-[650]">History</h3>
                <ol className="m-0 p-0 [list-style:none] divide-y divide-line">
                  {history.map((row) => (
                    <li key={row.id} className="grid gap-[3px] py-[11px]">
                      <span className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-[2px]">
                        <span className="text-text text-[13.5px]">{titleCase(row.action)}</span>
                        <span className="text-muted text-[12px]">{formatDate(row.created_at, true)} · {row.performed_by_name || 'System'}{row.performed_by_role ? ` (${row.performed_by_role})` : ''}</span>
                      </span>
                      {row.remarks && <span className="text-text-secondary text-[12.5px]">{row.remarks}</span>}
                    </li>
                  ))}
                  {!history.length && <li className="py-[11px] text-muted text-[13px]">Nothing recorded yet.</li>}
                </ol>
              </section>
              </div>
            </section>
            <div inert={!mergeOpen} onTransitionEnd={(event) => { if (event.target === event.currentTarget && !mergeOpen) setMergeShown(false); }}
              className={`min-w-0 min-h-0 overflow-hidden min-[901px]:basis-0 min-[901px]:shrink min-[901px]:transition-[flex-grow] min-[901px]:duration-[420ms] min-[901px]:ease-[cubic-bezier(.2,.8,.2,1)] motion-reduce:transition-none ${mergeOpen ? 'min-[901px]:grow-[1.4] max-[900px]:order-first' : 'min-[901px]:grow-0 max-[900px]:hidden'}`}>
              {(mergeOpen || mergeShown) && (
                <div className="h-full min-[901px]:w-[calc((min(1080px,100vw_-_40px)_-_58px)*.5833)] max-[900px]:border-b min-[901px]:border-l border-line">
                  <SessionMergeList targets={mergeTargets} people={participants.length} dropTargetId={dropTargetId} busy={busy} onMerge={(target) => openMergeConfirm(target)} />
                </div>
              )}
            </div>
          </div>
        </div>
        </SkeletonShape>
      )}

      {confirm && (
        <SessionConfirm confirm={confirm} session={session} participants={participants} pick={mergePick} setPick={setMergePick}
          remarks={remarks} setRemarks={setRemarks} busy={busy} error={error} canCancel={can.cancel} onClose={closeConfirm} onRun={runConfirmed} />
      )}
    </Modal>
    </>
  );
}
