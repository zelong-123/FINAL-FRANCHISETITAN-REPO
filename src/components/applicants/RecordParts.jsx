// The pieces of the Applicant record's layout: sections that fold, the label/value list, the stage tabs,
// and the panel at the right (notes, history and signed documents; it can be hidden).
import React, { useCallback, useId, useState } from 'react';
import { FaCheck, FaChevronDown } from 'react-icons/fa6';
import { fmtDate } from '../redesign/ui';
import { CHANNEL_LABEL, OUTCOME_LABEL } from '../redesign/ContactLog';
import { STAGE_FILTERS, eventText, filterHistory } from '../redesign/HistoryCard';

/** A card with a title that folds and opens. Its content stays in place while folded, so nothing typed is lost. */
export function Section({ title, right, children, className = '' }) {
  const [open, setOpen] = useState(true);
  const id = useId();
  return (
    <section className={`border border-line rounded-[10px] bg-panel ${className}`}>
      <h3 className="m-0">
        <button type="button" data-sk-open="" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}
          className="ui-focus w-full min-h-[48px] px-[18px] py-[8px] flex items-center gap-[10px] rounded-[10px] border-0 bg-transparent text-left text-text cursor-pointer transition-colors hover:bg-hover">
          <FaChevronDown aria-hidden="true" className={`flex-none text-[11px] text-muted transition-transform duration-200 ${open ? 'rotate-180' : ''}`} />
          <span className="flex-1 min-w-0 text-[14.5px] font-bold">{title}</span>
          {right && <span className="flex-none max-w-[62%] text-right text-[12.5px] font-medium text-muted">{right}</span>}
        </button>
      </h3>
      <div id={id} hidden={!open} className={open ? 'ui-fade flex flex-col gap-[14px] px-[18px] pt-[4px] pb-[18px]' : ''}>{children}</div>
    </section>
  );
}

/** Label beside value, two columns when there is room. `rows` = [[label, value]]; empty values are left out. */
export const Facts = ({ rows }) => (
  <dl className="@container/facts m-0"><div className="grid gap-x-[24px] gap-y-[12px] @min-[640px]/facts:grid-cols-2">
    {rows.filter(([, v]) => v).map(([k, v]) => (
      <div key={k} className="flex gap-[10px] min-w-0 text-[13px]"><dt className="flex-[0_0_116px] text-muted">{k}</dt><dd className="m-0 min-w-0 font-medium text-text break-words">{v}</dd></div>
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
            title={s.state === 'done' ? 'Done' : s.state === 'current' ? 'Current stage' : 'Unlocks after the stage before it is approved'}
            className={`ui-focus min-h-[38px] pl-[7px] pr-[11px] inline-flex items-center gap-[7px] rounded-[9px] border text-[13px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${on ? 'border-primary bg-primary-soft text-text' : 'border-line bg-transparent text-muted hover:border-line-strong hover:text-text'}`}>
            <span aria-hidden="true" className={`grid place-items-center w-[22px] h-[22px] rounded-full text-[11px] font-bold ${s.state === 'done' ? 'bg-[rgba(34,197,94,.16)] text-[#22c55e]' : s.state === 'current' ? 'bg-primary text-white' : 'bg-surface-strong text-muted'}`}>{s.state === 'done' ? <FaCheck /> : s.number}</span>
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

const Empty = ({ title, text }) => <div className="py-[26px] px-2 text-center text-[13px] text-muted"><b className="block mb-[3px] font-semibold text-text">{title}</b>{text}</div>;

/** Notes, History and Documents as tabs; `footer` (log a note, or the Admin review) stays at the bottom. */
export function SidePanel({ data, tab, onTab, shown, documents, footer }) {
  const tabs = [['notes', 'Notes', data.follow_ups.length], ['history', 'History', data.history.length], ['documents', 'Documents', data.signed.length]];
  const onKey = (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const i = (tabs.findIndex(([k]) => k === tab) + step + tabs.length) % tabs.length;
    e.preventDefault(); onTab(tabs[i][0]);
    e.currentTarget.querySelectorAll('[role="tab"]')[i].focus();
  };
  return (
    <aside id="record-side-panel" aria-label="Notes, history and documents" inert={!shown}
      className={`flex-none max-lg:w-full lg:overflow-clip lg:sticky lg:top-[var(--header-height,72px)] lg:h-[calc(100vh-var(--header-height,72px))] lg:transition-[width,opacity] lg:duration-[260ms] lg:ease-[cubic-bezier(.4,0,.2,1)] motion-reduce:transition-none ${shown ? 'lg:w-[356px]' : 'max-lg:hidden lg:w-0 lg:opacity-0'}`}>
      <div className="lg:w-[356px] h-full flex flex-col border-line max-lg:border max-lg:rounded-[10px] lg:border-l bg-[var(--bg-elevated,var(--panel))]">
        <div role="tablist" aria-label="Notes, history and documents" onKeyDown={onKey} className="flex-none flex px-[12px] border-b border-line">
          {tabs.map(([k, label, n]) => (
            <button key={k} type="button" role="tab" id={`side-tab-${k}`} aria-controls="side-tab-panel" aria-selected={tab === k} tabIndex={tab === k ? 0 : -1} onClick={() => onTab(k)}
              className={`ui-focus min-h-[46px] px-[11px] border-0 border-b-2 bg-transparent text-[13px] font-semibold cursor-pointer transition-colors ${tab === k ? 'border-b-primary text-text' : 'border-b-transparent text-muted hover:text-text'}`}>{label}{n > 0 && <span className="ml-[6px] text-[12px] font-medium text-muted tabular-nums">{n}</span>}</button>
          ))}
        </div>
        <div key={tab} role="tabpanel" id="side-tab-panel" aria-labelledby={`side-tab-${tab}`} className="ui-fade ui-scroll flex-1 min-h-[120px] lg:overflow-y-auto p-[16px_18px]">
          {tab === 'notes' && (data.follow_ups.length ? (
            <ul className="m-0 p-0 list-none flex flex-col divide-y divide-line">
              {data.follow_ups.map((f) => (
                <li key={f.id} className="flex flex-col gap-[2px] py-[11px] first:pt-0">
                  <span className="flex justify-between gap-2 text-[13px]"><span className="font-semibold text-text">{CHANNEL_LABEL[f.channel] ?? f.channel} · {OUTCOME_LABEL[f.outcome] ?? f.outcome}</span><span className="flex-none text-[12px] text-muted">{fmtDate(f.contacted_at)}</span></span>
                  {f.notes && <span className="text-[13px] text-text-secondary break-words">{f.notes}</span>}
                  {f.by && <span className="text-[12px] text-muted">{f.by}</span>}
                </li>
              ))}
            </ul>
          ) : <Empty title="No notes yet" text="Calls, messages and visits with the applicant are kept here." />)}
          {tab === 'history' && <HistoryTimeline items={data.history} />}
          {tab === 'documents' && (data.signed.length ? <div className="flex flex-col gap-[10px]">{documents}</div> : <Empty title="No signed documents yet" text="The signed form, LOI and agreement will show up here." />)}
        </div>
        {footer && <div className="ui-scroll flex-none lg:max-h-[68%] lg:overflow-y-auto border-t border-line bg-panel p-[14px_18px_16px]">{footer}</div>}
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
    <div className="flex flex-col gap-[14px]">
      <div className="flex flex-wrap gap-[8px]">
        <select aria-label="Stage" value={stage} onChange={(e) => setStage(e.target.value)} className={`flex-1 min-w-0 ${field}`}><option value="">All stages</option>{STAGE_FILTERS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <button type="button" aria-expanded={dates} onClick={() => { if (dates) { setFrom(''); setTo(''); } setDates(!dates); }} className="ui-focus min-h-[34px] px-[11px] rounded-[6px] border border-line-strong bg-transparent text-text text-[12.5px] font-semibold cursor-pointer transition-colors hover:bg-hover">{dates ? 'Any date' : 'Choose dates'}</button>
        {dates && (
          <div className="ui-fade w-full grid grid-cols-2 gap-[8px]">
            <label className="flex flex-col gap-[4px] min-w-0 text-[12px] text-muted">From<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} className={`w-full min-w-0 ${field}`} /></label>
            <label className="flex flex-col gap-[4px] min-w-0 text-[12px] text-muted">To<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} className={`w-full min-w-0 ${field}`} /></label>
          </div>
        )}
      </div>
      {shown.length === 0 ? <Empty title="No entries here" text="Nothing was recorded in this range or stage." /> : (
        <ol className="m-0 p-0 list-none">
          {shown.map((h, i) => {
            const what = eventText(h);
            return (
              <li key={h.id} className="flex gap-[12px]">
                <span aria-hidden="true" className="flex-none w-[9px] flex flex-col items-center"><span className={`w-[9px] h-[9px] mt-[5px] rounded-full ${i ? 'bg-[#5d6780]' : 'bg-[#22c55e]'}`} />{i < shown.length - 1 && <span className="flex-1 w-px mt-[4px] bg-line-strong" />}</span>
                <span className="min-w-0 pb-[14px]"><span className="block text-[13px] font-semibold text-text">{what}</span>
                  {h.remarks && !what.includes(h.remarks) && <span className="block text-[12.5px] text-text-secondary break-words">{h.remarks}</span>}
                  <span className="block text-[12px] text-muted">{fmtDate(h.at)}{h.by ? ` · ${h.by}` : ''}</span></span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
