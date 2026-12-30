// A dropdown for a short list, drawn in the system's own style (the browser's list cannot be styled).
// The list is drawn over the page, so a panel that scrolls cannot cut it.
import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FaCheck, FaChevronDown } from 'react-icons/fa6';

/** `options` = [{ value, label }]; `prefix`: a quiet word before the choice; `small`: one line of text, no box. */
export default function PickList({ value, options, onChange, label, prefix = '', placeholder = 'Choose', disabled = false, small = false }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(null);
  const [active, setActive] = useState(0);
  const button = useRef(null);
  const list = useRef(null);
  const id = useId();
  const chosen = options.findIndex((o) => String(o.value) === String(value));

  const show = () => { setActive(Math.max(0, chosen)); setAt(null); setOpen(true); };
  const pick = (option) => { setOpen(false); if (option) onChange(String(option.value)); };

  useLayoutEffect(() => {
    if (!open) return;
    const b = button.current.getBoundingClientRect();
    const h = list.current.offsetHeight;
    const below = b.bottom + 6 + h <= window.innerHeight - 8;
    setAt({ top: below ? b.bottom + 6 : Math.max(8, b.top - 6 - h), left: b.left, width: Math.max(b.width, small ? 170 : 0) });
  }, [open, small]);
  useEffect(() => {
    if (!open) return undefined;
    const away = (event) => { if (!list.current?.contains(event.target) && !button.current?.contains(event.target)) setOpen(false); };
    const moved = (event) => { if (!list.current?.contains(event.target)) setOpen(false); };
    document.addEventListener('mousedown', away);
    window.addEventListener('scroll', moved, true);
    window.addEventListener('resize', moved);
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('scroll', moved, true); window.removeEventListener('resize', moved); };
  }, [open]);
  useEffect(() => { if (open) list.current?.children[active]?.scrollIntoView?.({ block: 'nearest' }); }, [open, active]);

  const onKeyDown = (event) => {
    if (!open) {
      if (['ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); show(); }
      return;
    }
    if (event.key === 'Tab') { setOpen(false); return; }
    // Esc closes the list only, not the panel around it.
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); event.nativeEvent.stopImmediatePropagation(); setOpen(false); return; }
    if (['Enter', ' '].includes(event.key)) { event.preventDefault(); pick(options[active]); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (step && options.length) { event.preventDefault(); setActive((n) => (n + step + options.length) % options.length); }
  };

  return (
    <>
      <button ref={button} type="button" role="combobox" aria-label={label} aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? id : undefined}
        aria-activedescendant={open ? `${id}-${active}` : undefined} disabled={disabled} onClick={() => (open ? setOpen(false) : show())} onKeyDown={onKeyDown}
        className={`ui-focus flex items-center text-left cursor-pointer transition-colors hover:bg-hover disabled:opacity-50 disabled:cursor-not-allowed ${small
          ? `max-w-[calc(100%_+_6px)] h-[20px] gap-[5px] ml-[-6px] px-[6px] rounded-[5px] border-0 text-[12px] ${open ? 'bg-hover' : 'bg-transparent'}`
          : `w-full h-[38px] gap-[8px] px-[12px] rounded-[8px] border bg-input-bg text-[13px] hover:border-line-strong ${open ? 'border-line-strong' : 'border-line'}`}`}>
        {prefix && <span className="flex-none text-muted">{prefix}</span>}
        <span className={`${small ? '' : 'flex-1'} min-w-0 truncate ${chosen < 0 ? (small ? 'text-[#fbbf24]' : 'text-muted') : 'text-text font-medium'}`}>{options[chosen]?.label ?? placeholder}</span>
        <FaChevronDown aria-hidden="true" className={`flex-none ${small ? 'text-[8px]' : 'text-[10px]'} text-muted transition-transform duration-150 ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && createPortal(
        <ul ref={list} id={id} role="listbox" aria-label={label} className="ui-fade fixed z-[60] m-0 p-[5px] list-none max-h-[260px] overflow-y-auto rounded-[10px] border border-line-strong bg-raised shadow-xl" style={at ?? { top: 0, left: 0, visibility: 'hidden' }}>
          {options.map((option, i) => (
            <li key={option.value} id={`${id}-${i}`} role="option" aria-selected={i === chosen} onMouseEnter={() => setActive(i)} onMouseDown={(event) => event.preventDefault()} onClick={() => pick(option)}
              className={`flex items-center justify-between gap-3 px-[10px] py-[9px] rounded-[7px] text-[13px] text-text cursor-pointer ${i === active ? 'bg-hover' : ''}`}>
              {option.label}{i === chosen && <FaCheck aria-hidden="true" className="flex-none text-[11px] text-muted" />}
            </li>
          ))}
        </ul>, document.body)}
    </>
  );
}
