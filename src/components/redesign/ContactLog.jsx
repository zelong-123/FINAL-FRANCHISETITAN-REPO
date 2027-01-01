// "Log a contact": recorded after the real call, message or meeting (panel finding, Nov 25).
// Nothing is chosen for the user, so nobody saves a contact that did not happen that way.
import React, { useEffect, useRef, useState } from 'react';
import { api, firstValidationMessage } from '../../lib/api';
import { fmtDateTime } from './ui';
import { ChoiceChips } from './controls';
import PickList from '../PickList';

const CHANNELS = [['call', 'Call'], ['viber', 'Viber'], ['text', 'Text'], ['email', 'Email'], ['in_person', 'In person']];
const OUTCOMES = [['reached', 'Reached', 'tone-reached'], ['no_answer', 'No answer', 'tone-slate'], ['rescheduled', 'Call back later', 'tone-amber'], ['not_interested', 'Not interested', 'tone-rose']];

export const CHANNEL_LABEL = Object.fromEntries(CHANNELS);
export const OUTCOME_LABEL = Object.fromEntries(OUTCOMES);
export const OUTCOME_TONE = Object.fromEntries(OUTCOMES.map(([k, , tone]) => [k, tone]));

/** An inquiry's contact log: two outcomes only (an applicant's note keeps the four above). */
export const INQUIRY_OUTCOMES = ['reached', 'not_interested'];

/** `compact`: dropdowns in place of the buttons, for a narrow place that is always on screen. */
export default function ContactLog({ path, onSaved, disabled, outcomes, compact = false, saveLabel = 'Save note' }) {
  const choices = outcomes ? OUTCOMES.filter(([k]) => outcomes.includes(k)) : OUTCOMES;
  const [channel, setChannel] = useState('');
  const [outcome, setOutcome] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Logged as it is saved: the time shown is now, refreshed every half minute.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30_000); return () => clearInterval(t); }, []);
  // The note grows with its text, up to about six lines.
  const box = useRef(null);
  useEffect(() => { const el = box.current; if (!el) return; el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight + 2, 148)}px`; }, [notes]);
  const ready = Boolean(channel && outcome) && !disabled && !busy;
  const save = async () => {
    if (!ready) return;
    setBusy(true); setError('');
    try {
      await api.post(path, { channel, outcome, notes: notes.trim(), contacted_at: new Date().toISOString(), contact_log: true });
      setNotes(''); setChannel(''); setOutcome('');
      onSaved?.(outcome);
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const onKeyDown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); save(); } };
  if (compact) {
    const options = (list) => list.map(([value, label]) => ({ value, label }));
    return (
      <div className="flex flex-col gap-[9px]" onKeyDown={onKeyDown}>
        <div className="grid grid-cols-2 gap-[8px]">
          <PickList label="Channel" placeholder="Channel" value={channel} options={options(CHANNELS)} onChange={setChannel} disabled={busy} />
          <PickList label="Outcome" placeholder="Outcome" value={outcome} options={options(choices)} onChange={setOutcome} disabled={busy} />
        </div>
        <textarea ref={box} rows={2} aria-label="Note" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What was said or agreed (optional)" className="ui-field font-normal text-[13px] p-[9px_11px] resize-none overflow-y-auto" />
        {error && <span role="alert" className="tone-rose tone-text text-[12.5px]">{error}</span>}
        <div className="flex items-center justify-between gap-[10px]">
          <span className="text-[12px] text-muted">{channel && outcome ? <span className="tabular-nums">{fmtDateTime(now)}</span> : 'Choose a channel and an outcome.'}</span>
          <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" disabled={!ready} onClick={save} title="Ctrl + Enter">{busy ? 'Saving…' : error ? 'Try again' : saveLabel}</button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-[14px]" onKeyDown={onKeyDown}>
      <ChoiceChips label="Channel" value={channel} onChange={setChannel} disabled={busy} options={CHANNELS.map(([key, label]) => ({ key, label }))} />
      <ChoiceChips label="Outcome" value={outcome} onChange={setOutcome} disabled={busy} options={choices.map(([key, label, tone]) => ({ key, label, tone }))} />
      <label className="flex flex-col gap-[8px] text-[13px] font-semibold text-text-secondary"><span>Notes <span className="font-normal text-muted">(optional)</span></span>
        <textarea ref={box} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="What was said or agreed" className="ui-field font-normal p-[10px_12px] resize-none overflow-y-auto" />
      </label>
      {error && <span role="alert" className="tone-rose tone-text text-[12.5px]">{error}</span>}
      <button type="button" className="ui-btn ui-btn-primary w-full" disabled={!ready} onClick={save} title="Ctrl + Enter">{busy ? 'Saving…' : error ? 'Try again' : 'Save contact'}</button>
      <span className="text-[12px] text-muted">{channel && outcome ? <>Logged on · <span className="tabular-nums">{fmtDateTime(now)}</span></> : 'Choose a channel and an outcome to save.'}</span>
    </div>
  );
}
