// The left side of the session window while merging: the sessions these applicants can move to.
// Only the available ones are listed first; the locked ones, with the reason, are shown when asked for.
import React, { useState } from 'react';
import { FaCodeMerge, FaLock, FaLockOpen, FaMagnifyingGlass } from 'react-icons/fa6';
import { SkeletonShape } from '../SkeletonView';
import { formatSessionRange } from '../../lib/scheduleSessions';

export const sessionButton = 'inline-flex items-center justify-center gap-[7px] h-[34px] px-[12px] rounded-[8px] border border-line-strong bg-transparent text-text text-[12.5px] font-[600] whitespace-nowrap cursor-pointer transition-colors hover:bg-hover disabled:opacity-50 disabled:cursor-not-allowed';

export function Segments({ label, value, onChange, options }) {
  return (
    <div role="group" aria-label={label} className="inline-flex p-[3px] rounded-full border border-line bg-[var(--surface-subtle)]">
      {options.map(([key, text]) => (
        <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
          className={`h-[28px] px-[13px] rounded-full border-0 text-[12.5px] font-[600] whitespace-nowrap cursor-pointer transition-colors ${value === key ? 'bg-surface-strong text-text' : 'bg-transparent text-muted hover:text-text'}`}>{text}</button>
      ))}
    </div>
  );
}

export function SearchBox({ value, onChange, placeholder, className = '' }) {
  return (
    <label className={`relative block max-w-full ${className}`}>
      <FaMagnifyingGlass aria-hidden="true" className="absolute left-[13px] top-1/2 -translate-y-1/2 text-muted text-[12px]" />
      <input type="search" aria-label={placeholder} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)}
        className="w-full h-[34px] pl-[34px]! pr-[12px]! rounded-full! border border-line bg-[var(--surface-subtle)] text-text text-[12.5px]!" />
    </label>
  );
}

const full = (target) => String(target.occupancy || '').includes('Full');
/** The server's reason in a few words; the whole sentence is in the tooltip. */
function shortReason(target) {
  const reason = target.lockedReason || '';
  if (full(target)) return 'Session full';
  if (/Different activities/.test(reason)) return 'Different activity';
  if (/Training/.test(reason)) return 'Training never merges';
  if (/today or already past/.test(reason)) return 'Past window';
  if (/Different Sales/.test(reason)) return 'Different Sales user';
  if (/Merging would put/.test(reason)) return 'Not enough seats';
  if (/already in this session/.test(reason)) return 'Already in it';
  if (/already has/.test(reason)) return 'Time conflict';
  return reason ? 'Not open' : 'Locked';
}

const SAMPLES = [0, 1, 2, 3, 4].map((i) => ({ id: -1 - i, start_at: '2026-01-05T01:00:00Z', end_at: '2026-01-05T03:00:00Z', handler: { full_name: 'Sales user' }, venue: 'Main Office (In-person)', occupancy: '1/5', locked: false }));

export default function SessionMergeList({ targets, people, dropTargetId, busy, onMerge }) {
  const [view, setView] = useState('available');
  const [query, setQuery] = useState('');
  const waiting = !targets;
  const all = targets ?? SAMPLES;
  const open = all.filter((t) => !t.locked);
  const locked = all.filter((t) => t.locked);
  const words = query.trim().toLowerCase();
  const matches = (t) => !words || `${formatSessionRange(t.start_at, t.end_at)} ${t.brand?.name || 'Any brand'} ${t.handler?.full_name || ''} ${t.venue || ''}`.toLowerCase().includes(words);
  const rows = (view === 'available' ? open : view === 'locked' ? locked : [...open, ...locked]).filter(matches);

  return (
    <section className="ms-merge-section min-h-0 flex flex-col gap-4 p-[24px_28px_28px] max-[640px]:p-4" aria-label="Merge into">
      <div className="flex-none">
        <h3 className="m-0 text-text text-[16px] font-[650]">Merge into…</h3>
        <p className="m-[5px_0_0] text-muted text-[12.5px]">{view === 'available' ? 'Sessions that can take these applicants.' : 'Choose an available session. A locked one shows why it cannot be used.'}</p>
      </div>
      <SkeletonShape when={waiting} label="Loading the sessions" className="flex-1 min-h-0 flex flex-col gap-4">
        <div className="flex-none flex flex-wrap items-center gap-3">
          <Segments label="Sessions to show" value={view} onChange={setView} options={[['available', `Available (${open.length})`], ['all', `All (${all.length})`], ['locked', `Locked (${locked.length})`]]} />
          <SearchBox value={query} onChange={setQuery} placeholder="Search date, handler, brand…" className="flex-[1_1_190px]" />
        </div>
        <div className="min-h-0 min-[901px]:overflow-y-auto pr-[2px] flex flex-col gap-[12px]">
          {rows.map((target, index) => (
            <article key={target.id} data-merge-target={target.id} style={{ '--i': Math.min(index, 8) }}
              className={`ms-merge-item flex-none flex flex-wrap items-center justify-between gap-x-3 gap-y-2 p-[14px_16px] rounded-[12px] border ${target.locked ? 'border-line bg-[var(--surface-subtle)]' : `bg-[color-mix(in_srgb,var(--accent)_7%,transparent)] ${dropTargetId === target.id ? 'border-[var(--accent)] shadow-[0_0_0_2px_var(--accent)]' : 'border-[color-mix(in_srgb,var(--accent)_45%,transparent)]'}`}`}>
              <div className="min-w-0 flex-[1_1_240px] grid gap-[7px]">
                <span className="flex flex-wrap items-center gap-x-[9px] gap-y-1">
                  <span className={`text-[14px] font-[600] ${target.locked ? 'text-text-secondary' : 'text-text'}`}>{formatSessionRange(target.start_at, target.end_at)}</span>
                  <span className={`status-pill inline-flex items-center gap-[5px] px-[8px] py-[2px] rounded-full text-[11px] font-[600] ${target.locked ? 'bg-surface-strong text-muted' : 'bg-[color-mix(in_srgb,var(--accent)_20%,transparent)] text-[#aab4ff]'}`}>{target.locked ? <FaLock aria-hidden="true" className="text-[9px]" /> : <FaLockOpen aria-hidden="true" className="text-[9px]" />}{target.locked ? 'Locked' : 'Available'}</span>
                </span>
                <span className="flex flex-wrap gap-x-[12px] gap-y-[2px] text-[12.5px] text-muted">
                  <span>{target.brand?.name || 'Any brand'}</span><span>{target.handler?.full_name || 'No handler'}</span><span>{target.venue || 'No venue'}</span>
                  <span className={target.locked ? '' : 'text-[#aab4ff]'}>{target.occupancy}{full(target) ? '' : ' seats'}</span>
                </span>
                {target.partial && <span className="text-[12px] text-[#fbbf24]">Takes {target.partial.seats} of {people} applicants</span>}
              </div>
              {target.locked
                ? <span title={target.lockedReason} className="text-[12.5px] text-muted text-right">{shortReason(target)}</span>
                : <button type="button" className={`${sessionButton} border-transparent! bg-primary! text-white! hover:bg-[var(--primary-hover)]!`} disabled={busy} onClick={() => onMerge(target)}><FaCodeMerge aria-hidden="true" /> Merge into</button>}
            </article>
          ))}
          {!rows.length && <p className="m-0 py-[18px] text-center text-muted text-[13px]">{words ? 'No session matches your search.' : view === 'locked' ? 'No locked sessions.' : 'No available session can take these applicants right now.'}</p>}
          {view === 'available' && locked.length > 0 && (
            <button type="button" className={`${sessionButton} self-center flex-none mt-[4px]`} onClick={() => setView('all')}>Show all sessions ({locked.length} locked)</button>
          )}
        </div>
      </SkeletonShape>
    </section>
  );
}
