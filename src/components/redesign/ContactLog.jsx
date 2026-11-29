// "Log a contact you made": recorded after the real call, message or meeting (panel finding, Nov 25).
import React, { useState } from 'react';
import { api, firstValidationMessage } from '../../lib/api';
import { Button } from './ui';

const CHANNELS = [['call', 'Call'], ['viber', 'Viber'], ['text', 'Text'], ['email', 'Email'], ['in_person', 'In person']];
const OUTCOMES = [['reached', 'Reached'], ['no_answer', 'No answer'], ['rescheduled', 'Call back later'], ['not_interested', 'Not interested']];
const pill = (on) => `min-h-[34px] px-3 rounded-full border text-[12.5px] font-bold cursor-pointer ${on ? 'border-[#6366f1] bg-surface-strong text-text' : 'border-line bg-transparent text-muted'}`;

export const CHANNEL_LABEL = Object.fromEntries(CHANNELS);
export const OUTCOME_LABEL = Object.fromEntries(OUTCOMES);

export default function ContactLog({ path, onSaved, disabled }) {
  const [channel, setChannel] = useState('viber');
  const [outcome, setOutcome] = useState('reached');
  const [notes, setNotes] = useState('');
  const [next, setNext] = useState('');
  const [when, setWhen] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    try {
      await api.post(path, {
        channel, outcome, notes, contacted_at: when ? new Date(when).toISOString() : new Date().toISOString(),
        next_follow_up_at: next ? new Date(`${next}T09:00:00+08:00`).toISOString() : undefined,
      });
      setNotes(''); setNext(''); setWhen('');
      onSaved?.();
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-[10px]">
      <div className="flex gap-[6px] flex-wrap">{CHANNELS.map(([k, l]) => <button key={k} type="button" aria-pressed={channel === k} className={pill(channel === k)} onClick={() => setChannel(k)}>{l}</button>)}</div>
      <div className="flex gap-[6px] flex-wrap">{OUTCOMES.map(([k, l]) => <button key={k} type="button" aria-pressed={outcome === k} className={pill(outcome === k)} onClick={() => setOutcome(k)}>{l}</button>)}</div>
      <textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What was said or agreed"
        className="border border-input-line rounded-[10px] bg-input-bg text-text text-[14px] p-[10px_12px] resize-y" />
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-[11.5px] text-muted font-semibold">When it happened (blank = now)<input type="datetime-local" value={when} max={new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16)} onChange={(e) => setWhen(e.target.value)} className="min-h-[38px] px-2 rounded-[9px] border border-input-line bg-input-bg text-text text-[13px]" /></label>
        <label className="flex flex-col gap-1 text-[11.5px] text-muted font-semibold">Next follow-up {outcome === 'rescheduled' ? '(required)' : '(optional)'}<input type="date" value={next} onChange={(e) => setNext(e.target.value)} className="min-h-[38px] px-2 rounded-[9px] border border-input-line bg-input-bg text-text text-[13px]" /></label>
      </div>
      {error && <span className="text-[12.5px] text-[#ef4444]">{error}</span>}
      <Button variant="primary" busy={busy} disabled={disabled || notes.trim().length < 5} onClick={save}>Save contact</Button>
      <span className="text-[11.5px] text-muted">Logged after the call, message or meeting happens: channel, outcome and what was agreed.</span>
    </div>
  );
}
