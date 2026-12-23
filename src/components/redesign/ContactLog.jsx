// "Log a contact you made": recorded after the real call, message or meeting (panel finding, Nov 25).
import React, { useEffect, useState } from 'react';
import { api, firstValidationMessage } from '../../lib/api';
import { Button, fmtDateTime } from './ui';

const CHANNELS = [['call', 'Call'], ['viber', 'Viber'], ['text', 'Text'], ['email', 'Email'], ['in_person', 'In person']];
const OUTCOMES = [['reached', 'Reached'], ['no_answer', 'No answer'], ['rescheduled', 'Call back later'], ['not_interested', 'Not interested']];
const pill = (on) => `min-h-[34px] px-3 rounded-[6px] border text-[12.5px] font-bold cursor-pointer ${on ? 'border-[#6366f1] bg-surface-strong text-text' : 'border-line bg-transparent text-muted'}`;

export const CHANNEL_LABEL = Object.fromEntries(CHANNELS);
export const OUTCOME_LABEL = Object.fromEntries(OUTCOMES);

/** An inquiry's contact log: two outcomes only (an applicant's note keeps the four above). */
export const INQUIRY_OUTCOMES = ['reached', 'not_interested'];

export default function ContactLog({ path, onSaved, disabled, outcomes }) {
  const choices = outcomes ? OUTCOMES.filter(([k]) => outcomes.includes(k)) : OUTCOMES;
  const [channel, setChannel] = useState('viber');
  const [outcome, setOutcome] = useState('reached');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Logged as it is saved: the time shown is now, refreshed every half minute.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  const save = async () => {
    setBusy(true); setError('');
    try {
      await api.post(path, { channel, outcome, notes: notes.trim(), contacted_at: new Date().toISOString(), contact_log: true });
      setNotes('');
      onSaved?.(outcome);
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-[10px]">
      <div className="flex gap-[6px] flex-wrap">{CHANNELS.map(([k, l]) => <button key={k} type="button" aria-pressed={channel === k} className={pill(channel === k)} onClick={() => setChannel(k)}>{l}</button>)}</div>
      <div className="flex gap-[6px] flex-wrap">{choices.map(([k, l]) => <button key={k} type="button" aria-pressed={outcome === k} className={pill(outcome === k)} onClick={() => setOutcome(k)}>{l}</button>)}</div>
      <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What was said or agreed (optional)"
        className="border border-input-line rounded-[6px] bg-input-bg text-text text-[14px] p-[10px_12px] resize-y" />
      <span className="flex items-center justify-between gap-2 min-h-[38px] px-3 rounded-[6px] border border-line bg-surface-subtle text-[12.5px]">
        <span className="text-muted">Logged on</span><span className="text-text font-semibold tabular-nums">{fmtDateTime(now)}</span>
      </span>
      {error && <span className="text-[12.5px] text-[#ef4444]">{error}</span>}
      <Button variant="primary" busy={busy} disabled={disabled} onClick={save}>Save contact</Button>
    </div>
  );
}
