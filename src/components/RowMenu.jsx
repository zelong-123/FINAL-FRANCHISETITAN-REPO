// A button with a short list of actions for one table row. The list is drawn over the page, so a table that scrolls cannot cut it.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FaChevronDown } from 'react-icons/fa6';

/** `items` = [{ label, run, danger? }] */
/** `icon` replaces the text and the arrow of the button. */
export default function RowMenu({ label, name, items, icon = null, className = '' }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(null);
  const button = useRef(null);
  const list = useRef(null);

  useLayoutEffect(() => {
    if (!open) return;
    const b = button.current.getBoundingClientRect();
    const h = list.current.offsetHeight;
    const below = b.bottom + 6 + h <= window.innerHeight - 8;
    setAt({ top: below ? b.bottom + 6 : Math.max(8, b.top - 6 - h), right: Math.max(8, document.documentElement.clientWidth - b.right) });
    list.current.querySelector('button')?.focus({ preventScroll: true });
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpen(false);
    const away = (event) => { if (!list.current?.contains(event.target) && !button.current?.contains(event.target)) close(); };
    document.addEventListener('mousedown', away);
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => { document.removeEventListener('mousedown', away); window.removeEventListener('scroll', close, true); window.removeEventListener('resize', close); };
  }, [open]);

  const onKeyDown = (event) => {
    if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); event.stopPropagation(); setOpen(false); button.current?.focus(); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const all = [...list.current.querySelectorAll('button')];
    all[(all.indexOf(document.activeElement) + step + all.length) % all.length]?.focus();
  };

  return (
    <>
      <button ref={button} type="button" className={className} aria-haspopup="menu" aria-expanded={open} aria-label={`${label} ${name}`} onClick={() => setOpen(!open)}>
        {icon ?? <>{label}<FaChevronDown aria-hidden="true" className={`text-[10px] transition-transform duration-150 ${open ? 'rotate-180' : ''}`} /></>}
      </button>
      {open && createPortal(
        <ul ref={list} role="menu" aria-label={`${label} ${name}`} onKeyDown={onKeyDown} onClick={(event) => event.stopPropagation()}
          className="ui-fade fixed z-[60] m-0 p-[5px] list-none min-w-[190px] rounded-[10px] border border-line-strong bg-raised shadow-xl" style={at ?? { top: 0, right: 0, visibility: 'hidden' }}>
          {items.map((item) => (
            <li key={item.label} role="none">
              <button type="button" role="menuitem" onClick={() => { setOpen(false); item.run(); }}
                className={`ui-focus w-full text-left px-[11px] py-[9px] rounded-[7px] border-0 bg-transparent text-[13px] font-medium cursor-pointer hover:bg-hover ${item.danger ? 'text-danger-text' : 'text-text'}`}>{item.label}</button>
            </li>
          ))}
        </ul>, document.body)}
    </>
  );
}
