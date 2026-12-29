// The right side of the session window while merging: only the sessions that can take these applicants.
import React, { useState } from 'react';
import { FaMagnifyingGlass } from 'react-icons/fa6';
import { SkeletonShape } from '../SkeletonView';
import { formatSessionRange } from '../../lib/scheduleSessions';
import EmptyArt from '../EmptyArt';
import { ClearButton } from '../Clearable';

export const sessionButton = 'inline-flex items-center justify-center gap-[7px] h-[34px] px-[13px] rounded-[8px] border border-line-strong bg-transparent text-text text-[12.5px] font-[600] whitespace-nowrap cursor-pointer transition-colors hover:bg-hover disabled:opacity-50 disabled:cursor-not-allowed';

export function SearchBox({ value, onChange, placeholder, className = '' }) {
  return (
    <label className={`relative block max-w-full ${className}`}>
      <FaMagnifyingGlass aria-hidden="true" className="absolute left-[12px] top-1/2 -translate-y-1/2 text-muted text-[12px]" />
      <input type="search" aria-label={placeholder} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)}
        className="w-full h-[36px] pl-[34px]! pr-[36px]! rounded-[8px]! border border-line-strong bg-transparent text-text text-[13px]! [&::-webkit-search-cancel-button]:hidden" />
      <ClearButton show={value} onClear={() => onChange('')} className="absolute! right-[8px] top-1/2 -translate-y-1/2" />
    </label>
  );
}

const SAMPLES = [0, 1, 2, 3, 4].map((i) => ({ id: -1 - i, start_at: '2026-01-05T01:00:00Z', end_at: '2026-01-05T03:00:00Z', handler: { full_name: 'Sales user' }, venue: 'Main Office (In-person)', occupancy: '1/5' }));

export default function SessionMergeList({ targets, dropTargetId, busy, onMerge }) {
  const [query, setQuery] = useState('');
  const words = query.trim().toLowerCase();
  const rows = (targets ?? SAMPLES).filter((t) => !words || `${formatSessionRange(t.start_at, t.end_at)} ${t.brand?.name || ''} ${t.handler?.full_name || ''} ${t.venue || ''}`.toLowerCase().includes(words));

  return (
    <section className="h-full min-h-0 flex flex-col gap-3 p-[20px_28px_28px] max-[640px]:p-4" aria-label="Available sessions">
      <h3 className="flex-none m-0 h-[36px] flex items-center text-text text-[16px] font-[650]">Available sessions</h3>
      <SkeletonShape when={!targets} label="Loading the sessions" className="flex-1 min-h-0 flex flex-col gap-4">
        <SearchBox value={query} onChange={setQuery} placeholder="Search date, handler or venue" className="flex-none" />
        <div className="min-h-0 min-[901px]:overflow-y-auto pr-[2px] flex flex-col gap-[10px]">
          {rows.map((target) => (
            <article key={target.id} data-merge-target={target.id}
              className={`flex-none flex flex-wrap items-center justify-between gap-x-4 gap-y-3 min-h-[74px] p-[14px_16px] rounded-[10px] border transition-colors ${dropTargetId === target.id ? 'border-[var(--accent)] bg-hover' : 'border-line'}`}>
              <div className="min-w-0 flex-[1_1_240px] grid gap-[6px]">
                <span className="text-text text-[14px] font-[600]">{formatSessionRange(target.start_at, target.end_at)}</span>
                <span className="text-[12.5px] text-muted">{[target.handler?.full_name || 'No handler', target.venue || 'No venue', `${String(target.occupancy).split(' ')[0]} applicants`].join(' · ')}</span>
              </div>
              <button type="button" className={sessionButton} disabled={busy} onClick={() => onMerge(target)}>Merge</button>
            </article>
          ))}
          {!rows.length && (words
            ? <EmptyArt small art="search" title="No *sessions* found" text="Try another date, handler or venue." />
            : <EmptyArt small art="schedule" title="No *open sessions*" text="No other session can take these applicants right now." />)}
        </div>
      </SkeletonShape>
    </section>
  );
}
