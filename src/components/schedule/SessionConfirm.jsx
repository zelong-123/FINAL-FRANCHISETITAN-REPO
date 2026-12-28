// The questions of the session window (Approve, Cancel, Remove, Merge): what is about to happen, in short
// labelled parts, then two clear buttons. SessionDetail does the work; the server checks every rule again.
import React, { useEffect } from 'react';
import { FaArrowRight, FaBan, FaCalendarDays, FaCheck, FaCodeMerge, FaTrashCan, FaTriangleExclamation } from 'react-icons/fa6';
import { Modal } from '../ApiUi';
import RecordCode from '../RecordCode';
import { formatSessionRange } from '../../lib/scheduleSessions';

const BUTTON = 'inline-flex items-center justify-center gap-[8px] h-[42px] px-[18px] rounded-[10px] border text-[13.5px] font-[600] cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed max-[520px]:flex-1';
const TONE = {
  danger: 'border-transparent bg-[#c9374a] text-white hover:bg-[#dc4257]',
  primary: 'border-transparent bg-primary text-white hover:bg-[var(--primary-hover)]',
  plain: 'border-line-strong bg-transparent text-text hover:bg-hover',
};
const many = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** One session in a box: when, then who handles it and where. */
function SessionBox({ label, session, extra, strong = false }) {
  return (
    <div className={`min-w-0 grid content-start gap-[6px] p-[14px_16px] rounded-[12px] border ${strong ? 'border-[color-mix(in_srgb,var(--accent)_55%,transparent)] bg-[color-mix(in_srgb,var(--accent)_8%,transparent)]' : 'border-line bg-[var(--surface-subtle)]'}`}>
      <span className={`text-[12px] ${strong ? 'text-[#aab4ff]' : 'text-muted'}`}>{label}</span>
      <span className="text-text text-[14.5px] font-[600] leading-[1.4]">{formatSessionRange(session.start_at, session.end_at)}</span>
      <span className="text-text-secondary text-[12.5px] leading-[1.5]">{session.handler?.full_name || 'No handler'}<br />{session.venue || 'No venue'}</span>
      {extra && <span className="text-[12.5px] text-muted">{extra}</span>}
    </div>
  );
}

function People({ people }) {
  return (
    <ul className="m-0 p-0 [list-style:none] rounded-[12px] border border-line divide-y divide-line max-h-[190px] overflow-y-auto">
      {people.map((p) => (
        <li key={p.id} className="flex flex-wrap items-center justify-between gap-x-3 p-[10px_16px]"><span className="text-text text-[13.5px]">{p.applicant?.full_name || 'Applicant'}</span><RecordCode code={p.applicant?.applicant_code} label="Applicant ID" /></li>
      ))}
    </ul>
  );
}

const Title = ({ children }) => <h3 className="m-0 text-text text-[13.5px] font-[600]">{children}</h3>;

export default function SessionConfirm({ confirm, session, participants, pick, setPick, remarks, setRemarks, busy, error, canCancel, onClose, onRun }) {
  const { kind, target, participant } = confirm;
  // Esc closes this question only, not the session window under it.
  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); onClose(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  const partial = target?.partial ?? null;
  const taken = Number(target?.participant_count ?? target?.active_participants?.length ?? String(target?.occupancy || '0').split('/')[0]);
  const seats = Number(target?.max_capacity || String(target?.occupancy || '').split('/')[1]?.match(/\d+/)?.[0] || 0);
  const left = participants.length - pick.length;
  const name = participant?.applicant?.full_name || 'This applicant';
  const view = {
    confirm: { title: 'Approve this session?', text: 'It becomes official, and the applicants are told by email.', back: 'Not yet', go: 'Approve session', Icon: FaCheck, tone: 'primary' },
    cancel: { title: 'Cancel this session?', text: participants.length ? `${many(participants.length, 'applicant')} will lose this schedule and will need a new one.` : 'No applicant is booked in it.', back: 'Keep session', go: 'Cancel session', Icon: FaBan, tone: 'danger' },
    remove: { title: `Remove ${name}?`, text: `${name} will lose this schedule and will need a new one. The session itself stays${participants.length > 1 ? ' for the others' : ''}.`, back: 'Keep applicant', go: 'Remove applicant', Icon: FaTrashCan, tone: 'danger' },
    empty: { title: 'Cancel the empty session?', text: 'No applicant is left in this session. Cancel it, or keep it for other applicants.', back: 'Keep session', go: 'Cancel session', Icon: FaBan, tone: 'danger' },
    merge: { title: 'Merge into this session?', text: 'The applicants you choose will move to the new schedule.', back: 'Back', go: `Merge ${many(pick.length, 'applicant')}`, Icon: FaCodeMerge, tone: 'primary' },
  }[kind];
  const { Icon } = view;

  return (
    <Modal
      flush
      size="small"
      className="w-[min(640px,100%)]!"
      onClose={onClose}
      title={(
        <span className="flex items-center gap-[14px]">
          <span aria-hidden="true" className={`w-[40px] h-[40px] flex-none grid place-items-center rounded-[12px] text-[15px] ${view.tone === 'danger' ? 'bg-[rgba(239,68,68,.14)] text-[#f87171]' : 'bg-[color-mix(in_srgb,var(--accent)_16%,transparent)] text-[#aab4ff]'}`}><Icon /></span>
          <span className="text-[17px] font-[700] leading-[1.3]">{view.title}</span>
        </span>
      )}
    >
      <div className="grid gap-[18px] p-[22px_28px_24px] max-[640px]:p-4">
        <p className="m-0 text-text-secondary text-[14px] leading-[1.55]">{view.text}</p>

        {kind === 'merge' ? (
          <>
            <div className="grid items-stretch gap-[10px] grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] max-[520px]:grid-cols-1">
              <SessionBox label="From" session={session} extra={many(participants.length, 'applicant')} />
              <FaArrowRight aria-hidden="true" className="self-center justify-self-center text-muted text-[14px] max-[520px]:rotate-90" />
              <SessionBox label="To" session={target} strong extra={seats ? `${Math.max(0, seats - taken)} of ${seats} seats free` : target.occupancy} />
            </div>
            <div className="grid gap-[10px]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Title>Who will move?</Title>
                <span className="text-muted text-[12.5px]">{pick.length} of {participants.length} chosen</span>
              </div>
              {partial && <p className="m-0 flex items-center gap-[8px] text-[#fbbf24] text-[12.5px]"><FaTriangleExclamation aria-hidden="true" className="flex-none" />Not everyone fits. Choose up to {partial.seats}.</p>}
              <ul className="grid gap-[8px] m-0 p-0 [list-style:none] max-h-[236px] overflow-y-auto">
                {participants.map((p) => {
                  const chosen = pick.includes(p.applicant_id);
                  const blocked = !chosen && Boolean(partial) && (pick.length >= partial.seats || !partial.applicant_ids.includes(p.applicant_id));
                  return (
                    <li key={p.id}>
                      <label className={`flex items-center gap-[12px] p-[11px_16px] rounded-[10px] border transition-colors ${chosen ? 'border-[color-mix(in_srgb,var(--accent)_55%,transparent)] bg-[color-mix(in_srgb,var(--accent)_8%,transparent)]' : 'border-line bg-[var(--surface-subtle)]'} ${blocked ? 'opacity-55 cursor-not-allowed' : 'cursor-pointer'}`}>
                        <input type="checkbox" className="w-[16px] h-[16px] flex-none accent-[var(--accent)]" checked={chosen} disabled={blocked}
                          onChange={(event) => setPick((ids) => (event.target.checked ? [...ids, p.applicant_id] : ids.filter((id) => id !== p.applicant_id)))} />
                        <span className="flex-1 min-w-0 text-text text-[14px]">{p.applicant?.full_name || 'Applicant'}</span>
                        <RecordCode code={p.applicant?.applicant_code} label="Applicant ID" />
                      </label>
                    </li>
                  );
                })}
              </ul>
              <p className="m-0 text-muted text-[12.5px] leading-[1.5]">
                {!pick.length ? 'Choose at least one applicant.' : left > 0 ? `${many(left, 'applicant')} will stay in the current session.` : 'Everyone moves, so the current session will close.'}
              </p>
            </div>
          </>
        ) : (
          <div className="flex items-center gap-[14px] p-[14px_16px] rounded-[12px] border border-line bg-[var(--surface-subtle)]">
            <FaCalendarDays aria-hidden="true" className="flex-none text-muted text-[17px]" />
            <span className="min-w-0 grid gap-[4px]">
              <span className="text-text text-[14.5px] font-[600]">{formatSessionRange(session.start_at, session.end_at)}</span>
              <span className="text-text-secondary text-[12.5px]">{session.activity_label} · {session.handler?.full_name || 'No handler'} · {session.venue || 'No venue'}</span>
            </span>
          </div>
        )}

        {(kind === 'cancel' || kind === 'confirm') && participants.length > 0 && (
          <div className="grid gap-[10px]"><Title>{kind === 'cancel' ? 'Who is affected' : 'Applicants'}</Title><People people={participants} /></div>
        )}

        {kind === 'cancel' && (
          <label className="grid gap-[8px]">
            <span className="text-text text-[13.5px] font-[600]">Reason <span className="text-muted font-normal">(optional)</span></span>
            <textarea rows={3} maxLength={2000} value={remarks} onChange={(event) => setRemarks(event.target.value)} placeholder="Why is this session cancelled?"
              className="w-full min-h-[84px] resize-y p-[12px_14px] rounded-[10px] border border-line-strong bg-[#070a13] text-text text-[14px] leading-[1.5] placeholder:text-muted outline-none focus:border-[var(--accent)] focus:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent)_18%,transparent)]" />
          </label>
        )}
        {error && <p role="alert" className="m-0 text-[#f87171] text-[13px]">{error}</p>}
      </div>
      <div className="flex justify-end gap-[10px] p-[16px_28px] max-[640px]:p-4 border-t border-line">
        <button type="button" className={`${BUTTON} ${TONE.plain}`} disabled={busy} onClick={onClose}>{view.back}</button>
        {(kind !== 'empty' || canCancel) && <button type="button" className={`${BUTTON} ${TONE[view.tone]}`} disabled={busy || (kind === 'merge' && !pick.length)} onClick={onRun}><Icon aria-hidden="true" className="text-[12px]" />{busy ? 'Working…' : view.go}</button>}
      </div>
    </Modal>
  );
}
