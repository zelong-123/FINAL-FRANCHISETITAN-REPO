// The pieces of the Applicant record's layout: sections that fold, the label/value list, the stage tabs,
// and the panel at the right (notes, history and signed documents; it can be hidden).
import React, { useCallback, useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FaCheck, FaChevronDown, FaLock, FaRegFileLines } from 'react-icons/fa6';
import { Button, fmtDate } from '../redesign/ui';
import { Modal } from '../ApiUi';
import ProfileIcon from '../ProfileIcon';
import { CHANNEL_LABEL, OUTCOME_LABEL } from '../redesign/ContactLog';
import { STAGE_FILTERS, eventText, filterHistory } from '../redesign/HistoryCard';

/** The one button size of the record page. */
export const SmallButton = ({ className = '', ...rest }) => <Button className={`min-h-[34px]! px-[14px]! text-[12.5px]! font-semibold! ${className}`} {...rest} />;

/** An action written as text. */
export const TextAction = ({ className = '', ...rest }) => <button type="button" className={`ui-focus flex-none p-0 border-0 bg-transparent text-[12.5px] font-medium text-text underline underline-offset-[3px] cursor-pointer transition-colors hover:text-primary-text ${className}`} {...rest} />;

/** A line that needs attention, in place (a Notice of this kind would be a toast). */
export const Remark = ({ children }) => <p className="m-0 p-[9px_12px] rounded-[6px] border border-[rgba(251,191,36,.35)] text-[13px] leading-[1.5] text-text-secondary">{children}</p>;

/** A card with a title that folds and opens, sliding. Its content stays in place while folded, so nothing typed is lost. */
export function Section({ title, right, children, className = '' }) {
  const [open, setOpen] = useState(true);
  // Cut off only while it slides or is folded: a list that drops down inside must be able to come out of the card.
  const [moving, setMoving] = useState(false);
  useEffect(() => { if (!moving) return undefined; const t = setTimeout(() => setMoving(false), 260); return () => clearTimeout(t); }, [moving, open]);
  const id = useId();
  return (
    <section className={`border border-line rounded-[6px] bg-panel ${className}`}>
      <h3 className="m-0">
        <button type="button" data-sk-open="" aria-expanded={open} aria-controls={id} onClick={() => { setMoving(true); setOpen(!open); }}
          className="ui-focus w-full min-h-[44px] px-[16px] py-[7px] flex items-center gap-[10px] rounded-[6px] border-0 bg-transparent text-left text-text cursor-pointer transition-colors hover:bg-hover">
          <FaChevronDown aria-hidden="true" className={`flex-none text-[10px] text-muted transition-transform duration-[240ms] ${open ? 'rotate-180' : ''}`} />
          <span className="flex-1 min-w-0 text-[14px] font-semibold">{title}</span>
          {right && <span className="flex-none max-w-[62%] text-right text-[12.5px] font-normal text-muted">{right}</span>}
        </button>
      </h3>
      <div id={id} inert={!open} className={`grid transition-[grid-template-rows,opacity] duration-[240ms] ease-[cubic-bezier(.4,0,.2,1)] motion-reduce:transition-none ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr] opacity-0'}`}>
        <div className={`min-h-0 min-w-0 ${open && !moving ? '' : 'overflow-hidden'}`}><div className="flex flex-col gap-[14px] px-[16px] pt-[4px] pb-[16px]">{children}</div></div>
      </div>
    </section>
  );
}

/** The second question before something is saved. `reason` = { label, placeholder, value, onChange } when a reason must be written. */
export function ConfirmBox({ title, name, sub, text, reason, error, busy, action, variant = 'approve', disabled = false, onConfirm, onClose, children }) {
  const field = useRef(null);
  useEffect(() => { field.current?.focus(); }, []); // the reason is what is asked, not the close button
  return createPortal(
    <Modal title={title} scheduleHead flush size="small" className="w-[min(480px,100%)]!" onClose={() => { if (!busy) onClose(); }}>
      <div className="flex-[0_1_auto] min-h-0 overflow-y-auto grid gap-[16px] p-[20px_24px] max-[640px]:p-4">
        <div className="flex items-center gap-[12px]"><ProfileIcon /><span className="min-w-0 grid gap-[2px]"><span className="text-[14px] font-medium text-text">{name}</span>{sub && <span className="text-[12.5px] text-muted">{sub}</span>}</span></div>
        <p className="m-0 text-[13.5px] leading-[1.55] text-text-secondary">{text}</p>
        {reason && (
          <label className="grid gap-[7px]"><span className="text-[13px] font-medium text-text">{reason.label}</span>
            <textarea ref={field} rows={3} maxLength={1000} required value={reason.value} disabled={busy} onChange={(e) => reason.onChange(e.target.value)} placeholder={reason.placeholder} className="ui-field font-normal text-[13px] p-[9px_11px] resize-none" /></label>
        )}
        {children}
        {error && <p role="alert" className="m-0 text-[13px] text-[#f87171] light:text-[#c9374a]">{error}</p>}
      </div>
      <div className="flex-none flex justify-end gap-[8px] p-[14px_24px] max-[640px]:p-4 border-t border-line">
        <SmallButton disabled={busy} onClick={onClose}>Cancel</SmallButton>
        <SmallButton variant={variant} busy={busy} disabled={disabled || Boolean(reason && reason.value.trim().length < 5)} onClick={onConfirm}>{action}</SmallButton>
      </div>
    </Modal>, document.body,
  );
}

/** Rows of files in one frame. */
export const FileBox = ({ children }) => <div className="rounded-[6px] border border-line bg-surface-subtle divide-y divide-line overflow-hidden">{children}</div>;
/** One file: its whole row opens it. `opened` is undefined where nobody has to open it. */
export function FileRow({ icon: Icon = FaRegFileLines, name, sub, opened, onOpen }) {
  return (
    <button type="button" onClick={onOpen} className="ui-focus w-full min-h-[60px] px-[14px] py-[11px] flex items-center gap-[13px] border-0 bg-transparent text-left cursor-pointer transition-colors hover:bg-hover">
      <Icon aria-hidden="true" className="flex-none text-[15px] text-muted" />
      <span className="flex-1 min-w-0"><span className="block text-[13px] font-medium text-text truncate">{name}</span>{sub && <span className="block mt-[3px] text-[11.5px] text-muted">{sub}</span>}</span>
      <span className={`flex-none text-[12px] ${opened ? 'text-muted' : 'text-text underline underline-offset-[3px]'}`}>{opened ? 'Opened' : 'Open'}</span>
    </button>
  );
}

/** Label beside value, two columns when there is room. `rows` = [[label, value]]; empty values are left out. */
export const Facts = ({ rows }) => (
  <dl className="@container/facts m-0"><div className="grid gap-x-[24px] gap-y-[12px] @min-[640px]/facts:grid-cols-2">
    {rows.filter(([, v]) => v).map(([k, v]) => (
      <div key={k} className="flex gap-[10px] min-w-0 text-[13px]"><dt className="flex-[0_0_116px] text-muted">{k}</dt><dd className="m-0 min-w-0 text-text break-words">{v}</dd></div>
    ))}
  </div></dl>
);

/** The seven stages; every one can be opened, also those not reached yet. */
export function StageChips({ steps, selected, onPick }) {
  return (
    <nav aria-label="Stages" className="flex flex-wrap gap-[6px]">
      {steps.map((s) => {
        const on = selected === s.key;
        return (
          <button key={s.key} type="button" aria-current={on ? 'step' : undefined} onClick={() => onPick(s.key)}
            title={s.state === 'done' ? 'Done' : s.state === 'current' ? 'Current stage' : 'Locked: opens after the stage before it is approved'}
            className={`ui-focus min-h-[38px] pl-[7px] pr-[11px] inline-flex items-center gap-[7px] rounded-[6px] border text-[13px] font-medium whitespace-nowrap cursor-pointer transition-[color,border-color,opacity] ${s.state === 'locked' ? (on ? 'opacity-80' : 'opacity-55 hover:opacity-100') : ''} ${on ? 'border-primary bg-primary-soft text-text' : 'border-line bg-transparent text-muted hover:border-line-strong hover:text-text'}`}>
            <span aria-hidden="true" className={`grid place-items-center w-[22px] h-[22px] rounded-full text-[11px] font-semibold ${s.state === 'done' ? 'bg-[rgba(34,197,94,.16)] text-[#22c55e]' : s.state === 'current' ? 'bg-primary text-white' : 'bg-surface-strong text-muted'}`}>{s.state === 'done' ? <FaCheck /> : s.state === 'locked' ? <FaLock className="text-[9px]" /> : s.number}</span>
            {s.short}
          </button>
        );
      })}
    </nav>
  );
}

/** Hidden or shown, remembered in this browser. Something to review always starts shown. */
export function useSidePanel(needed) {
  const [shown, setShown] = useState(() => { try { return localStorage.getItem('applicant-side-panel') !== 'hidden'; } catch { return true; } });
  const [touched, setTouched] = useState(false);
  const toggle = useCallback((next) => {
    setTouched(true); setShown(next);
    try { localStorage.setItem('applicant-side-panel', next ? 'shown' : 'hidden'); } catch { /* not remembered */ }
  }, []);
  return [shown || (needed && !touched), toggle];
}

const Empty = ({ title, text }) => <div className="py-[26px] px-2 text-center text-[13px] text-muted"><b className="block mb-[3px] font-medium text-text">{title}</b>{text}</div>;

/** Notes, History and Documents as tabs; `footer` (log a note, or the Admin review) stays at the bottom. */
export function SidePanel({ data, tab, onTab, shown, documents, documentCount, footer }) {
  const tabs = [['notes', 'Notes', data.follow_ups.length], ['history', 'History', data.history.length], ['documents', 'Documents', documentCount]];
  // Its bottom, with the buttons, stays inside the window even when a notice above the page pushes it down.
  const box = useRef(null);
  useEffect(() => {
    const fit = () => { const el = box.current; if (el) el.style.maxHeight = window.innerWidth >= 1024 ? `${Math.max(320, window.innerHeight - Math.max(0, el.getBoundingClientRect().top))}px` : ''; };
    fit();
    const seen = new ResizeObserver(fit); seen.observe(document.body);
    window.addEventListener('scroll', fit, { passive: true }); window.addEventListener('resize', fit);
    return () => { seen.disconnect(); window.removeEventListener('scroll', fit); window.removeEventListener('resize', fit); };
  }, []);
  const onKey = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const i = (tabs.findIndex(([k]) => k === tab) + step + tabs.length) % tabs.length;
    e.preventDefault(); onTab(tabs[i][0]);
    e.currentTarget.querySelectorAll('[role="tab"]')[i].focus();
  };
  return (
    <aside ref={box} id="record-side-panel" aria-label="Notes, history and documents" inert={!shown}
      className={`flex-none max-lg:w-full lg:overflow-clip lg:sticky lg:top-[var(--header-height,72px)] lg:h-[calc(100vh-var(--header-height,72px))] lg:transition-[width,opacity] lg:duration-[260ms] lg:ease-[cubic-bezier(.4,0,.2,1)] motion-reduce:transition-none ${shown ? 'lg:w-[356px]' : 'max-lg:hidden lg:w-0 lg:opacity-0'}`}>
      <div className="lg:w-[356px] h-full flex flex-col border-line max-lg:border max-lg:rounded-[6px] lg:border-l bg-[var(--bg-elevated,var(--panel))]">
        <div role="tablist" aria-label="Notes, history and documents" onKeyDown={onKey} className="flex-none flex px-[12px] border-b border-line">
          {tabs.map(([k, label, n]) => (
            <button key={k} type="button" role="tab" id={`side-tab-${k}`} aria-controls="side-tab-panel" aria-selected={tab === k} tabIndex={tab === k ? 0 : -1} onClick={() => onTab(k)}
              className={`ui-focus min-h-[52px] px-[10px] border-0 border-b-2 bg-transparent text-[13px] font-medium cursor-pointer transition-colors ${tab === k ? 'border-b-primary text-text' : 'border-b-transparent text-muted hover:text-text'}`}>{label}{n > 0 && <span className="ml-[6px] text-[12px] font-normal text-muted tabular-nums">{n}</span>}</button>
          ))}
        </div>
        <div key={tab} role="tabpanel" id="side-tab-panel" aria-labelledby={`side-tab-${tab}`} className="ui-fade ui-scroll flex-1 min-h-[120px] lg:overflow-y-auto p-[20px_16px_18px]">
          {tab === 'notes' && (data.follow_ups.length ? (
            <ul className="m-0 p-0 list-none flex flex-col divide-y divide-line">
              {data.follow_ups.map((f) => (
                <li key={f.id} className="flex flex-col gap-[2px] py-[11px] first:pt-0">
                  <span className="flex justify-between gap-2 text-[13px]"><span className="font-medium text-text">{CHANNEL_LABEL[f.channel] ?? f.channel} · {OUTCOME_LABEL[f.outcome] ?? f.outcome}</span><span className="flex-none text-[12px] text-muted">{fmtDate(f.contacted_at)}</span></span>
                  {f.notes && <span className="text-[13px] text-text-secondary break-words">{f.notes}</span>}
                  {f.by && <span className="text-[12px] text-muted">{f.by}</span>}
                </li>
              ))}
            </ul>
          ) : <Empty title="No notes yet" text="Calls, messages and visits with the applicant are kept here." />)}
          {tab === 'history' && <HistoryTimeline items={data.history} />}
          {tab === 'documents' && (documentCount ? documents : <Empty title="No documents yet" text="Signed papers and site photos will show up here." />)}
        </div>
        {footer && <div className="ui-scroll flex-none lg:max-h-[68%] lg:overflow-y-auto border-t border-line bg-panel p-[11px_16px]">{footer}</div>}
      </div>
    </aside>
  );
}

const field = 'min-h-[34px] px-2 rounded-[6px] border border-input-line bg-input-bg text-text text-[12.5px]';
function HistoryTimeline({ items }) {
  const [stage, setStage] = useState('');
  const [dates, setDates] = useState(false);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const shown = filterHistory(items, { from, to, stage });
  if (!items.length) return <Empty title="No history yet" text="Every step of this applicant is listed here." />;
  return (
    <div className="flex flex-col gap-[8px]">
      <div className="flex flex-wrap items-center justify-between gap-[8px]">
        <select aria-label="Stage" value={stage} onChange={(e) => setStage(e.target.value)} className={field}><option value="">All stages</option>{STAGE_FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <TextAction aria-expanded={dates} onClick={() => { if (dates) { setFrom(''); setTo(''); } setDates(!dates); }}>{dates ? 'Any date' : 'Choose dates'}</TextAction>
        {dates && (
          <div className="ui-fade w-full grid grid-cols-2 gap-[8px]">
            <label className="flex flex-col gap-[4px] min-w-0 text-[12px] text-muted">From<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={`w-full min-w-0 ${field}`} /></label>
            <label className="flex flex-col gap-[4px] min-w-0 text-[12px] text-muted">To<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={`w-full min-w-0 ${field}`} /></label>
          </div>
        )}
      </div>
      {shown.length === 0 ? <Empty title="No entries here" text="Nothing was recorded in this range or stage." /> : (
        <ol className="m-0 p-0 list-none divide-y divide-line">
          {shown.map((h) => {
            const [what, more] = historyLine(h);
            return (
              <li key={h.id} className="flex justify-between gap-[14px] py-[9px]">
                <span className="min-w-0"><span className="block text-[13px] font-medium text-text">{what}</span>
                  {more && <span className="block text-[12.5px] text-text-secondary break-words">{more}</span>}
                  {h.by && <span className="block text-[12px] text-muted">{h.by}</span>}</span>
                <span className="flex-none text-[12px] text-muted tabular-nums">{fmtDate(h.at)}</span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
/** [what happened, what the remark adds]. A remark that names the stage ("Application approved.") replaces the plain event name. */
function historyLine(h) {
  const what = eventText(h); const more = String(h.remarks ?? '').trim();
  if (!more || h.event === 'stage_entered' || h.event === 'converted' || what.toLowerCase().includes(more.replace(/\.$/, '').toLowerCase())) return [what, null];
  if (more.toLowerCase().startsWith(what.toLowerCase()) && more.length < 70) return [more.replace(/\.$/, ''), null];
  if (/( approved| submitted for review| e-signed by the applicant)\.$/.test(more) && more.length < 70) return [more.slice(0, -1), null];
  return [what, more];
}
