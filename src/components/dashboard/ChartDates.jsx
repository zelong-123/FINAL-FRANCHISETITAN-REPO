// The date filter in the corner of one chart. The chart follows the page until dates are chosen here.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FaCheck, FaChevronDown, FaRegCalendar } from 'react-icons/fa6';
import { RANGE_PRESETS, presetRange, rangeDates, rangeLabel, rangeProblem } from '../../lib/dateRanges';
import { ClearButton } from '../Clearable';

const WIDTH = 268;

/**
 * `page`: the dates of the page. `value`: the dates of this chart only, or null.
 * `anyDate`: without its own dates the chart shows every date, not the page's.
 * `onAll(range)`: the same dates for the whole page. Left out on a page that is only a list: one Apply button, and no end date means today.
 */
export default function ChartDates({ title, page, value, onChange, onAll, anyDate = false, noun = 'chart', className = '' }) {
  const shown = value ?? (anyDate ? null : page);
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(null);
  const [draft, setDraft] = useState({ from: '', to: '' });
  const [problem, setProblem] = useState('');
  const box = useRef(null);
  const panel = useRef(null);

  const toggle = () => {
    if (!open) { setDraft({ from: (shown ?? page)?.from ?? '', to: (shown ?? page)?.to ?? '' }); setProblem(''); setAt(null); }
    setOpen(!open);
  };
  const close = () => { setOpen(false); box.current?.querySelector('button')?.focus(); };
  const pick = (range) => { onChange(range); close(); };

  // Drawn over the page (a panel cuts what leaves it), and it stays under its button while the page scrolls.
  useLayoutEffect(() => {
    if (!open) return undefined;
    const place = () => {
      const b = box.current.getBoundingClientRect();
      const h = panel.current.offsetHeight;
      const top = b.bottom + 6 + h <= window.innerHeight - 8 ? b.bottom + 6 : Math.max(8, Math.min(b.top - 6 - h, window.innerHeight - h - 8));
      setAt({ top, left: Math.max(8, Math.min(b.right - WIDTH, document.documentElement.clientWidth - WIDTH - 8)) });
    };
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => { window.removeEventListener('scroll', place, true); window.removeEventListener('resize', place); };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const away = (event) => { if (!panel.current?.contains(event.target) && !box.current?.contains(event.target)) setOpen(false); };
    const key = (event) => { if (event.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus(); } };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key); };
  }, [open]);

  const own = () => {
    const range = { ...draft, to: draft.to || (onAll ? '' : presetRange('today').to) };
    const wrong = rangeProblem(range.from, range.to);
    setProblem(wrong);
    return wrong ? null : { ...range, preset: 'custom' };
  };
  const row = (on) => `ui-focus w-full flex items-center justify-between gap-2 px-[10px] min-h-[32px] rounded-[7px] border-0 text-left text-[13px] cursor-pointer hover:bg-hover ${on ? 'bg-hover text-text font-semibold' : 'bg-transparent text-text-secondary'}`;
  const field = 'w-full min-w-0 min-h-[34px] px-[8px] rounded-[7px] border border-input-line bg-input-bg text-text text-[13px]';

  return (
    <span ref={box} className={`flex-none inline-flex items-center rounded-[8px] border transition-colors duration-150 ${value ? 'border-[#6687ff]' : 'border-line hover:border-line-strong'} ${className}`}>
      <button type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={`Dates of ${title}: ${shown ? rangeDates(shown) : 'any date'}`} title={shown ? rangeDates(shown) : 'Every date'} onClick={toggle}
        className={`ui-focus inline-flex items-center gap-[7px] min-h-[30px] pl-[10px] ${value ? 'pr-[4px] text-text' : 'pr-[10px] text-text-secondary'} rounded-[8px] border-0 bg-transparent text-[12.5px] font-semibold whitespace-nowrap cursor-pointer hover:text-text`}>
        <FaRegCalendar aria-hidden="true" className="text-[11px]" /><span className="text-inherit! text-[12.5px]!">{shown ? rangeLabel(shown) : 'Any date'}</span>{!value && <FaChevronDown aria-hidden="true" className="text-[9px]" />}
      </button>
      <ClearButton show={Boolean(value)} onClear={() => onChange(null)} what={`dates of ${title}`} className="mr-[4px]" />
      {open && createPortal(
        <div ref={panel} role="dialog" aria-label={`Dates of ${title}`} className="ui-fade fixed z-[60] grid gap-[10px] p-[10px] rounded-[10px] border border-line-strong bg-raised shadow-xl" style={{ width: WIDTH, ...(at ?? { top: 0, left: 0, visibility: 'hidden' }) }}>
          <div className="grid gap-[2px]">
            <button type="button" className={row(!value)} onClick={() => pick(null)}>{anyDate ? 'Any date' : `Same as the page (${rangeLabel(page)})`}{!value && <FaCheck aria-hidden="true" className="text-[11px]" />}</button>
            <div className="grid grid-cols-2 gap-[2px]">
              {RANGE_PRESETS.map((preset) => (
                <button key={preset.key} type="button" className={row(value?.preset === preset.key)} onClick={() => pick(presetRange(preset.key))}>{preset.label}{value?.preset === preset.key && <FaCheck aria-hidden="true" className="text-[11px]" />}</button>
              ))}
            </div>
          </div>
          <form className="grid gap-[8px] pt-[10px] border-t border-line" onSubmit={(event) => { event.preventDefault(); const range = own(); if (range) pick(range); }}>
            <div className="grid grid-cols-2 gap-[8px]">
              {[['from', 'From'], ['to', 'To']].map(([key, label]) => (
                <label key={key} className="grid gap-[4px] text-[12px] text-muted min-w-0">{label}
                  <input type="date" className={field} value={draft[key]} onChange={(event) => { setProblem(''); setDraft({ ...draft, [key]: event.target.value }); }} />
                </label>
              ))}
            </div>
            {problem && <p role="alert" className="m-0 text-[12.5px] text-danger-text">{problem}</p>}
            <button type="submit" className="ui-btn ui-btn-primary min-h-[34px]! text-[13px]! justify-center">{onAll ? `Use for this ${noun}` : 'Apply'}</button>
            {onAll && <button type="button" className="ui-btn ui-btn-secondary min-h-[34px]! text-[13px]! justify-center" onClick={() => { const range = own(); if (range) { onAll(range); close(); } }}>Use for the whole page</button>}
          </form>
        </div>, document.body)}
    </span>
  );
}
