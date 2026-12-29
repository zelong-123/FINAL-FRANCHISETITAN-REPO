// The applicants of a session: one box to search or open, and a checkbox list of who is free for the activity.
import React, { useEffect, useRef, useState } from 'react';
import { FaChevronDown, FaXmark } from 'react-icons/fa6';
import { ClearButton } from '../Clearable';

export default function ApplicantPicker({ rows, loading, error, chosen, max = 0, emptyText, detail, onToggle }) {
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const input = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (event) => { if (!box.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const words = search.trim().toLowerCase();
  const shown = rows.filter((row) => !words || `${row.full_name} ${row.applicant_code}`.toLowerCase().includes(words));
  const picked = new Set(chosen.map((row) => row.id));
  const full = max > 1 && picked.size >= max; // with one place only, another pick replaces the first
  const toggle = (row) => {
    if (row.blocked || (full && !picked.has(row.id))) return;
    onToggle(row);
    setSearch('');
    if (max === 1) setOpen(false);
  };
  const onKey = (event) => {
    if (event.key === 'Escape' && open) { event.stopPropagation(); setOpen(false); }
    if (event.key === 'ArrowDown') setOpen(true);
    if (event.key === 'Enter') {
      event.preventDefault();
      const next = words && shown.find((row) => !picked.has(row.id));
      if (next) toggle(next);
    }
    if (event.key === 'Backspace' && !search && chosen.length) onToggle(chosen[chosen.length - 1]);
  };

  return (
    <div ref={box} className="relative" onClick={(event) => event.preventDefault() /* the field label would press the first button inside it */}>
      <div className={`flex items-center gap-[8px] min-h-[44px] p-[6px_12px] border rounded-[11px] [background:var(--input-bg)] cursor-text transition-colors ${open ? 'border-accent' : 'border-input-line hover:border-line-strong'}`}
        onClick={() => { input.current?.focus(); setOpen(true); }}>
        <div className="flex-1 min-w-0 flex flex-wrap items-center gap-[6px]">
          {chosen.map((row) => (
            <span key={row.id} className="inline-flex items-center gap-[4px] max-w-full h-[28px] pl-[10px] pr-[4px] rounded-[7px] bg-surface-strong text-text text-[13px] font-[500]">
              <span className="truncate">{row.full_name}</span>
              <button type="button" aria-label={`Remove ${row.full_name}`} className="w-[20px] h-[20px] shrink-0 inline-grid place-items-center border-0 rounded-[5px] bg-transparent text-muted text-[11px] cursor-pointer hover:text-text"
                onClick={(event) => { event.stopPropagation(); onToggle(row); }}><FaXmark aria-hidden="true" /></button>
            </span>
          ))}
          <input ref={input} value={search} role="combobox" aria-label="Search applicants" aria-expanded={open} aria-controls="ms-applicant-options" autoComplete="off"
            placeholder={chosen.length ? '' : max === 1 ? 'Select an applicant' : 'Select applicants'} className="ms-applicant-input flex-1 min-w-[90px]"
            onChange={(event) => { setSearch(event.target.value); setOpen(true); }} onKeyDown={onKey} />
        </div>
        <ClearButton show={search} onClear={() => { setSearch(''); input.current?.focus(); }} />
        <button type="button" aria-label={open ? 'Close the list' : 'Open the list'} tabIndex={-1} className="flex-none w-[24px] h-[24px] grid place-items-center border-0 bg-transparent text-muted text-[12px] cursor-pointer"
          onClick={(event) => { event.stopPropagation(); setOpen(!open); }}><FaChevronDown aria-hidden="true" className={`transition-transform ${open ? 'rotate-180' : ''}`} /></button>
      </div>
      {open && (
        <div onMouseDown={(event) => event.preventDefault()} className="absolute left-0 right-0 top-[calc(100%+6px)] z-30 border border-line-strong rounded-[10px] bg-raised shadow-xl overflow-hidden">
          <ul id="ms-applicant-options" role="listbox" aria-label="Free applicants" aria-multiselectable={max !== 1} aria-busy={loading} className="grid max-h-[264px] m-0 p-0 overflow-y-auto [list-style:none]">
            {error ? <li className="p-[13px_16px] text-[#f87171] text-[13px]" role="alert">{error}</li>
              : loading ? [0, 1, 2].map((i) => <li key={i} className="flex items-center gap-[12px] h-[44px] px-[16px]"><span className="sk-fill w-[16px] h-[16px]" /><span className="sk-fill h-[11px] w-[150px]" /></li>)
                : !shown.length ? <li className="p-[13px_16px] text-muted text-[13px]">{words ? 'No applicant matches your search.' : emptyText}</li>
                  : shown.map((row) => {
                    const on = picked.has(row.id);
                    const off = Boolean(row.blocked) || (full && !on);
                    return (
                      <li key={row.id} role="option" aria-selected={on} aria-disabled={off} onClick={() => toggle(row)}
                        className={`flex items-center gap-[12px] min-h-[44px] p-[8px_16px] ${off ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer hover:bg-hover'}`}>
                        <input type="checkbox" className="ms-pick pointer-events-none" tabIndex={-1} aria-hidden="true" checked={on} readOnly />
                        <span className="text-text text-[14px] min-w-0 truncate">{row.full_name}</span>
                        <span className="ml-auto flex-none text-muted text-[12.5px]">{row.blocked || detail?.(row) || row.applicant_code}</span>
                      </li>
                    );
                  })}
          </ul>
          {full && <p className="m-0 p-[9px_16px] border-t border-line text-muted text-[12.5px]">{max} applicants is the most for one session.</p>}
        </div>
      )}
    </div>
  );
}
