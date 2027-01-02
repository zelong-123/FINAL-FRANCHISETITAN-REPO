// "Days left out": the days and weeks a branch's estimate must not count. A closed day is recorded here, so
// it does not read as "No records"; a week whose records cannot be trusted is left out as a whole.
import React, { useState } from 'react';
import { api, firstValidationMessage } from '../../lib/api';
import useRemote from '../../lib/useRemote';
import { Modal, Notice } from '../ApiUi';
import DatePickerField from '../DatePickerField';
import { Button } from '../redesign/ui';
import { addDays, dateRange, mondayOf } from './format';
import useConfirm from '../ConfirmAction';

const manilaToday = () => new Date(Date.now() + 8 * 3_600_000).toISOString().slice(0, 10);
const INPUT = 'w-full min-h-[40px] px-[12px] border border-input-line rounded-[9px] bg-input-bg text-text text-[14px]';
const LABEL = 'grid gap-[6px] text-[13.5px] font-[600] text-text-secondary';
const KINDS = [['closed', 'Branch closed'], ['week', 'Leave out a week']];

export default function LeftOutDays({ location, onClose, onChanged }) {
  const [kind, setKind] = useState('closed');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const thisWeek = mondayOf(manilaToday());
  const weeks = Array.from({ length: 8 }, (_, i) => addDays(thisWeek, -7 * (i + 1)));
  const [week, setWeek] = useState(weeks[0]);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const closures = useRemote(() => api.get('/estimated-requirement/closures', { location_id: location.id }), [location.id]);
  const exclusions = useRemote(() => api.get('/estimated-requirement/exclusions', { location_id: location.id }), [location.id]);
  const rows = [
    ...(closures.data?.data?.closures ?? []).map((c) => ({ key: `c${c.id}`, path: `closures/${c.id}`, from: c.starts_on, to: c.ends_on, what: 'Branch closed', reason: c.reason })),
    ...(exclusions.data?.data?.exclusions ?? []).map((x) => ({ key: `x${x.id}`, path: `exclusions/${x.id}`, from: x.week_start, to: x.week_end, what: x.scope === 'material' ? `${x.material?.name ?? 'One item'} only` : 'Week left out', reason: x.reason })),
  ].sort((a, b) => b.from.localeCompare(a.from));

  const run = async (work) => {
    setBusy(true);
    setError('');
    try {
      await work();
      await Promise.all([closures.reload({ silent: true }), exclusions.reload({ silent: true })]);
      onChanged();
      return true;
    } catch (failed) { setError(firstValidationMessage(failed)); return false; } finally { setBusy(false); }
  };
  const [confirm, question] = useConfirm();
  const save = async (event) => {
    event.preventDefault();
    if (kind === 'closed' && !from) { setError('Choose the day the branch was closed.'); return; }
    const done = await run(() => (kind === 'closed'
      ? api.post('/estimated-requirement/closures', { location_id: location.id, starts_on: from, ends_on: to || from, reason: reason.trim() })
      : api.post('/estimated-requirement/exclusions', { location_id: location.id, week_start: week, reason: reason.trim() })));
    if (done) { setFrom(''); setTo(''); setReason(''); }
  };

  return (
    <Modal title="Days left out" onClose={onClose} size="wide" footer={<Button className="text-[13.5px]! min-h-[38px]!" onClick={onClose}>Close</Button>}>
      {question}
      <div className="grid gap-[18px]">
        <p className="m-0 text-[14px] leading-[1.6] text-text-secondary"><strong className="text-text">{location.name}.</strong> These days are not counted in the estimate, and never as zero usage.</p>
        <form onSubmit={save} className="grid gap-[14px]">
          <div role="group" aria-label="What to leave out" className="flex flex-wrap gap-[6px]">
            {KINDS.map(([value, label]) => <button key={value} type="button" aria-pressed={kind === value} onClick={() => { setKind(value); setError(''); }} className={`cat-tab ${kind === value ? 'is-on' : ''}`}>{label}</button>)}
          </div>
          <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-[12px] items-end">
            {kind === 'closed' ? (
              <>
                <div className={LABEL}>First day closed<DatePickerField value={from} onChange={(v) => { setFrom(v); if (to && v > to) setTo(''); }} ariaLabel="First day closed" className="w-full!" inputClassName={INPUT} pickerOnly /></div>
                <div className={LABEL}>Last day closed<DatePickerField value={to} onChange={setTo} min={from} ariaLabel="Last day closed, if more than one day" placeholder="Same day" className="w-full!" inputClassName={INPUT} pickerOnly clearable /></div>
              </>
            ) : (
              <label className={LABEL}>Week<select value={week} onChange={(e) => setWeek(e.target.value)} className={INPUT}>{weeks.map((w) => <option key={w} value={w}>{dateRange(w, addDays(w, 6))}</option>)}</select></label>
            )}
            <label className={LABEL}>Reason<input value={reason} required minLength={3} maxLength={500} onChange={(e) => setReason(e.target.value)} placeholder={kind === 'closed' ? 'e.g. Holiday, repairs' : 'e.g. Records were not complete'} className={INPUT} /></label>
            <Button type="submit" variant="primary" busy={busy} disabled={reason.trim().length < 3} className="min-h-[40px]!">{kind === 'closed' ? 'Save closed days' : 'Leave out this week'}</Button>
          </div>
        </form>
        {(error || closures.error || exclusions.error) && <Notice type="error" inline>{error || closures.error || exclusions.error}</Notice>}
        <div className="border border-line rounded-[10px] overflow-hidden">
          {rows.length === 0 ? <p className="m-0 p-[16px] text-[14px] text-muted">{closures.loading || exclusions.loading ? 'Loading…' : 'Nothing is left out for this branch.'}</p> : rows.map((row) => (
            <div key={row.key} className="flex flex-wrap items-center gap-x-[18px] gap-y-[4px] p-[11px_16px] border-t border-line first:border-t-0 text-[14px]">
              <strong className="flex-[0_0_150px] text-text font-[650]">{dateRange(row.from, row.to)}</strong>
              <span className="flex-[1_1_240px] min-w-0"><span className="block text-text">{row.reason}</span><span className="block mt-[1px] text-[13px] text-muted">{row.what}</span></span>
              <button type="button" disabled={busy} onClick={() => confirm({ title: 'Count these days again?', name: dateRange(row.from, row.to), sub: row.reason, person: false, text: 'They go back into the estimate of this branch.', action: 'Yes, remove', variant: 'danger', run: () => run(() => api.delete(`/estimated-requirement/${row.path}`)) })} className="ui-focus min-h-[32px] px-[8px] border-0 bg-transparent text-[13.5px] font-[600] text-danger-text cursor-pointer hover:underline disabled:opacity-50">Remove</button>
            </div>
          ))}
        </div>
      </div>
    </Modal>
  );
}
