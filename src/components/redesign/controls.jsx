// Small controls shared by the Inquiries screens (styles: "Design tokens" in src/tailwind.css).
import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FaCheck, FaCircleCheck, FaRegCopy } from 'react-icons/fa6';

/** One choice from a few chips: Tab enters the group, the arrow keys move and choose. */
export function ChoiceChips({ label, options, value, onChange, disabled }) {
  const box = useRef(null);
  const at = options.findIndex((o) => o.key === value);
  const move = (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const next = (Math.max(at, 0) + (at < 0 && step > 0 ? 0 : step) + options.length) % options.length;
    onChange(options[next].key);
    box.current?.querySelectorAll('[role="radio"]')[next]?.focus();
  };
  return (
    <div className="flex flex-col gap-[8px]">
      <span className="text-[13px] font-semibold text-text-secondary">{label}</span>
      <div ref={box} role="radiogroup" aria-label={label} className="flex flex-wrap gap-[6px]" onKeyDown={move}>
        {options.map((o, i) => {
          const on = o.key === value;
          return (
            <button key={o.key} type="button" role="radio" aria-checked={on} disabled={disabled} tabIndex={on || (at < 0 && i === 0) ? 0 : -1}
              onClick={() => onChange(o.key)} className={`ui-chip ${o.tone ?? 'tone-primary'}`}>
              {on && <FaCheck aria-hidden="true" className="text-[11px]" />}{o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Copies a value and says so for a moment. */
export function CopyButton({ value, label, className = '' }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => { if (!copied) return undefined; const t = setTimeout(() => setCopied(false), 1500); return () => clearTimeout(t); }, [copied]);
  const copy = async (e) => { e.stopPropagation(); try { await navigator.clipboard.writeText(value); setCopied(true); } catch { /* the text stays selectable */ } };
  return (
    <button type="button" onClick={copy} onKeyDown={(e) => e.stopPropagation()} aria-label={copied ? 'Copied' : `Copy ${label}`} title={copied ? 'Copied' : `Copy ${label}`}
      className={`ui-focus inline-flex items-center gap-[5px] min-w-[26px] h-[26px] px-[6px] rounded-[7px] border-0 bg-transparent text-[12px] cursor-pointer hover:bg-hover ${copied ? 'tone-reached tone-text' : 'text-muted hover:text-text'} ${className}`}>
      {copied ? <><FaCheck aria-hidden="true" /> Copied</> : <FaRegCopy aria-hidden="true" />}
    </button>
  );
}

/** `toast` = { text, action?: { label, run } }; it goes away by itself after 3 seconds. */
export function Toast({ toast, onClose }) {
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(onClose, toast.action ? 6000 : 3000); return () => clearTimeout(t); }, [toast]); // eslint-disable-line react-hooks/exhaustive-deps
  return createPortal(
    <div aria-live="polite" role="status" className="fixed left-1/2 -translate-x-1/2 bottom-[24px] z-[210] pointer-events-none">
      {toast && (
        <div key={toast.text} className="ui-toast pointer-events-auto flex items-center gap-[10px] max-w-[min(420px,calc(100vw-40px))] p-[12px_16px] rounded-[12px] border border-line-strong bg-raised text-text text-[13.5px] font-semibold shadow-xl">
          <FaCircleCheck aria-hidden="true" className="tone-reached tone-text flex-none" /><span>{toast.text}</span>
          {toast.action && <button type="button" className="ui-focus bg-transparent border-0 px-1 text-[13px] font-bold text-primary-text cursor-pointer hover:underline" onClick={() => { toast.action.run(); onClose(); }}>{toast.action.label}</button>}
        </div>
      )}
    </div>, document.body,
  );
}
