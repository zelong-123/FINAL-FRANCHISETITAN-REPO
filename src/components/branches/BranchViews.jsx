// The Branches panel's pieces: the grid card, the list table, the compact rows and the summary panel of
// the half view, and the summary strip of the full view. Colours: "Design tokens" in src/tailwind.css.
// Names: getBranchDisplay (the brand is said by its logo, the full name stays in the tooltip).
import React, { useEffect, useId, useRef, useState } from 'react';
import { FaAngleLeft, FaAngleRight, FaChevronDown, FaExpand, FaGrip, FaListUl, FaXmark } from 'react-icons/fa6';
import { formatNumber } from '../../lib/format';
import { formatQuantity } from '../../lib/quantity';
import { lastCountLabel } from '../../lib/stockView';
import { supplyStatusLabel } from '../../lib/supplyActions';
import { branchHealth, branchStatus, countTone } from './branchDisplay';

const LAYOUT_KEY = 'herald_branches_layout';
/** Grid or list: ?layout= in the address first, then what this browser used last. */
export function readLayout(params) {
  const asked = params.get('layout');
  if (['grid', 'list'].includes(asked)) return asked;
  try { return localStorage.getItem(LAYOUT_KEY) === 'list' ? 'list' : 'grid'; } catch { return 'grid'; }
}
export function rememberLayout(value) { try { localStorage.setItem(LAYOUT_KEY, value); } catch { /* private window: not remembered */ } }

export function LayoutToggle({ value, onChange }) {
  const box = useRef(null);
  const options = [['grid', 'Grid', FaGrip], ['list', 'List', FaListUl]];
  return (
    <div ref={box} role="radiogroup" aria-label="Layout" className="inline-flex gap-[2px] p-[3px] rounded-[12px] border border-line-strong"
      onKeyDown={(e) => {
        if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault(); onChange(value === 'grid' ? 'list' : 'grid'); box.current?.querySelector('[aria-checked="false"]')?.focus();
      }}>
      {options.map(([key, label, Icon]) => {
        const on = value === key;
        return <button key={key} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={() => onChange(key)} className={`ui-focus inline-flex items-center gap-[7px] min-h-[34px] px-[12px] rounded-[9px] border-0 text-[13px] font-semibold cursor-pointer transition-colors ${on ? 'bg-surface-strong text-text' : 'bg-transparent text-muted hover:text-text'}`}><Icon aria-hidden="true" />{label}</button>;
      })}
    </div>
  );
}

export function ArchivedSwitch({ on, onChange }) {
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => onChange(!on)} className="ui-focus inline-flex items-center gap-[9px] min-h-[32px] px-1 rounded-[8px] border-0 bg-transparent text-[13px] text-text-secondary cursor-pointer hover:text-text">
      <span aria-hidden="true" className={`relative w-[34px] h-[20px] rounded-full transition-colors ${on ? 'bg-primary' : 'bg-surface-strong'}`}><span className={`absolute top-[3px] w-[14px] h-[14px] rounded-full bg-white transition-[left] duration-150 ${on ? 'left-[17px]' : 'left-[3px]'}`} /></span>
      Show archived
    </button>
  );
}

export const StatusPill = ({ branch }) => { const s = branchStatus(branch); return <span className={`tone-badge ${s.tone}`}>{s.label}</span>; };

export function HealthBar({ branch, height = 8 }) {
  const h = branchHealth(branch);
  const text = h.total ? `${h.ok} healthy, ${h.low} low, ${h.critical} critical of ${h.total} materials` : 'No materials yet';
  return (
    <span role="img" aria-label={text} title={text} className="flex gap-[2px] w-full overflow-hidden rounded-full bg-surface-strong" style={{ height }}>
      {[['critical', 'tone-rose'], ['low', 'tone-amber'], ['ok', 'tone-endorsed']].map(([key, tone]) => (h[key] ? <span key={key} className={`${tone} bg-[var(--tone)]`} style={{ width: `${(h[key] / h.total) * 100}%` }} /> : null))}
    </span>
  );
}
const Materials = ({ branch }) => {
  const h = branchHealth(branch);
  return <><b className="font-semibold text-text">{formatNumber(h.total)}</b> material{h.total === 1 ? '' : 's'} · {formatNumber(h.low)} low · {formatNumber(h.critical)} critical</>;
};
const LastCount = ({ branch, amberDays }) => <span className={`font-semibold tabular-nums ${countTone(branch.last_count_at, amberDays)}`} title={branch.is_stale ? `No physical count in ${amberDays}+ days: on-hand figures may be higher than actual` : undefined}>{lastCountLabel(branch.last_count_at)}</span>;
const requestText = (branch) => { const n = Number(branch.open_request_count || 0); return n ? `${formatNumber(n)} open` : 'None'; };

/** The brand's own image on its colour, never wider than a quarter of the card. The square images have
 * empty space above and below, which the tile cuts off (`wide`: La Pasta's has none). */
export function BrandTile({ brand, label, className = 'w-[56px] h-[42px]' }) {
  return (
    <span title={label} style={{ background: brand.color }} className={`relative flex-none grid place-items-center overflow-hidden rounded-[10px] ${className}`}>
      {brand.logo ? <img src={brand.logo} alt={label} draggable="false" className={`absolute inset-0 w-full h-full ${brand.wide ? 'object-contain px-[4px]' : 'object-cover'}`} /> : <span className="text-[10px] font-bold text-white text-center leading-[1.1]">{label}</span>}
    </span>
  );
}

/** "Action": the same things the branch page offers, one click closer. */
export function ActionMenu({ items, name }) {
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  const id = useId();
  useEffect(() => {
    if (!open) return undefined;
    box.current?.querySelector('[role="menuitem"]')?.focus();
    const away = (e) => { if (!box.current?.contains(e.target)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, [open]);
  const onKeyDown = (e) => {
    e.stopPropagation(); // the card behind also listens to Enter and Space
    if (!open) return;
    if (e.key === 'Escape') { setOpen(false); box.current?.querySelector('button')?.focus(); return; }
    if (e.key === 'Tab') { setOpen(false); return; }
    const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...box.current.querySelectorAll('[role="menuitem"]')];
    all[(all.indexOf(document.activeElement) + step + all.length) % all.length]?.focus();
  };
  return (
    <span ref={box} className="relative inline-block" onClick={(e) => e.stopPropagation()} onKeyDown={onKeyDown}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? id : undefined} aria-label={`Actions for ${name}`} onClick={() => setOpen(!open)} className="ui-btn ui-btn-secondary min-h-[34px] px-[12px] text-[12.5px]">Action <FaChevronDown aria-hidden="true" className="text-[10px]" /></button>
      {open && (
        <ul id={id} role="menu" className="ui-fade absolute right-0 bottom-[calc(100%+6px)] z-[30] m-0 p-[5px] list-none min-w-[180px] rounded-[12px] border border-line-strong bg-raised shadow-xl">
          {items.map((item) => <li key={item.label} role="none"><button type="button" role="menuitem" onClick={() => { setOpen(false); item.run(); }} className={`ui-focus w-full text-left px-[11px] py-[9px] rounded-[8px] border-0 bg-transparent text-[13px] font-medium cursor-pointer hover:bg-hover ${item.danger ? 'tone-rose tone-text' : 'text-text'}`}>{item.label}</button></li>)}
        </ul>
      )}
    </span>
  );
}

const openKeys = (open) => (e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); open(); } };
const HIGHLIGHT = 'shadow-[0_0_0_2px_var(--primary-text),0_0_0_7px_var(--primary-soft)]';
const Demo = ({ branch }) => (branch.is_demo ? <span className="tone-amber tone-text text-[11.5px] font-semibold" title="Sample / demo data">Demo</span> : null);
const Line = ({ label, children }) => <span className="flex items-baseline justify-between gap-3 text-[13px]"><span className="flex-none text-muted">{label}</span><span className="text-right text-text">{children}</span></span>;

export function BranchGridCard({ branch, display, brand, brandLabel, amberDays, onOpen, actions, highlighted }) {
  return (
    <div id={`branch-card-${branch.id}`} role="button" tabIndex={0} aria-label={`Open ${display.fullName}`} title={display.fullName} onClick={onOpen} onKeyDown={openKeys(onOpen)}
      className={`ui-focus relative scroll-mt-[96px] flex flex-col gap-[14px] h-full p-[16px] rounded-[16px] border border-line bg-panel cursor-pointer transition-[border-color,background-color] duration-150 hover:border-line-strong hover:bg-raised has-[[role=menu]]:z-[6] ${highlighted ? HIGHLIGHT : ''} ${branch.archived_at ? 'opacity-75' : ''}`}>
      <span className="flex items-start gap-3">
        <span className="flex-1 min-w-0 min-h-[60px] flex flex-col gap-[3px]">
          <strong className="text-[15px] font-bold leading-[1.3] text-text line-clamp-2">{display.title}</strong>
          <span className="flex flex-wrap gap-x-2 text-[12.5px] text-muted">{display.subtitle}<Demo branch={branch} /></span>
        </span>
        <BrandTile brand={brand} label={brandLabel} className="w-[25%] max-w-[64px] h-[44px]" />
      </span>
      <span><StatusPill branch={branch} /></span>
      <span className="flex flex-col gap-[7px]"><span className="text-[13px] text-text-secondary"><Materials branch={branch} /></span><HealthBar branch={branch} /></span>
      <span className="flex flex-col gap-[7px]">
        <Line label="Request"><span className="font-semibold">{requestText(branch)}</span></Line>
        <Line label="Last count"><LastCount branch={branch} amberDays={amberDays} /></Line>
      </span>
      <span className="flex justify-end mt-auto"><ActionMenu items={actions} name={display.fullName} /></span>
    </div>
  );
}

const LIST_GRID = 'grid items-center gap-4 px-[18px] grid-cols-[minmax(0,2.2fr)_110px_minmax(0,1.7fr)_80px_120px_104px] @max-[860px]/branches:grid-cols-[minmax(0,2fr)_110px_minmax(0,1.3fr)_104px] @max-[600px]/branches:grid-cols-[minmax(0,1fr)_104px]';
const WIDE = '@max-[860px]/branches:hidden';
const MID = '@max-[600px]/branches:hidden';
export function BranchTable({ rows, amberDays }) {
  return (
    <div role="table" aria-label="Branches" className="pb-[6px]">
      <div role="row" className={`${LIST_GRID} sticky top-[var(--header-height,72px)] z-[5] min-h-[42px] border-b border-line bg-panel text-[12.5px] font-semibold text-muted`}>
        <span role="columnheader">Branch</span><span role="columnheader" className={MID}>Status</span><span role="columnheader" className={MID}>Materials</span><span role="columnheader" className={WIDE}>Request</span><span role="columnheader" className={WIDE}>Last count</span><span role="columnheader" className="text-right">Action</span>
      </div>
      {rows.map(({ branch, display, brand, brandLabel, open, actions, highlighted }) => (
        <div key={branch.id} id={`branch-card-${branch.id}`} role="row" tabIndex={0} aria-label={`Open ${display.fullName}`} title={display.fullName} onClick={open} onKeyDown={openKeys(open)}
          className={`ui-focus scroll-mt-[140px] ${LIST_GRID} min-h-[68px] py-[8px] border-b border-line last:border-b-0 cursor-pointer transition-colors hover:bg-hover has-[[role=menu]]:relative has-[[role=menu]]:z-[6] ${highlighted ? HIGHLIGHT : ''}`}>
          <span role="cell" className="flex items-center gap-3 min-w-0"><BrandTile brand={brand} label={brandLabel} className="w-[50px] h-[36px]" />
            <span className="min-w-0 flex flex-col gap-[2px]"><b className="text-[14px] font-semibold text-text truncate">{display.title}</b><span className="flex gap-2 text-[12.5px] text-muted truncate">{display.subtitle}<Demo branch={branch} /></span></span></span>
          <span role="cell" className={MID}><StatusPill branch={branch} /></span>
          <span role="cell" className={`flex flex-col gap-[6px] min-w-0 ${MID}`}><span className="text-[12.5px] text-text-secondary truncate"><Materials branch={branch} /></span><HealthBar branch={branch} height={6} /></span>
          <span role="cell" className={`text-[13px] font-semibold text-text ${WIDE}`}>{requestText(branch)}</span>
          <span role="cell" className={`text-[13px] ${WIDE}`}><LastCount branch={branch} amberDays={amberDays} /></span>
          <span role="cell" className="text-right"><ActionMenu items={actions} name={display.fullName} /></span>
        </div>
      ))}
    </div>
  );
}

/** Half view, left: one short row per branch; the open one is marked. */
export function CompactRow({ branch, display, brand, brandLabel, amberDays, active, onOpen, highlighted }) {
  return (
    <button type="button" id={`branch-card-${branch.id}`} aria-pressed={active} title={display.fullName} onClick={onOpen}
      className={`ui-focus relative scroll-mt-[120px] w-full text-left flex items-center gap-3 min-h-[62px] px-[16px] py-[8px] border-0 border-b border-solid border-b-line cursor-pointer transition-colors ${active ? 'bg-[color-mix(in_srgb,var(--primary)_11%,transparent)]' : 'bg-transparent hover:bg-hover'} ${highlighted ? HIGHLIGHT : ''}`}>
      {active && <span aria-hidden="true" className="absolute left-0 top-0 bottom-0 w-[3px] bg-primary" />}
      <BrandTile brand={brand} label={brandLabel} className="w-[46px] h-[34px]" />
      <span className="flex-1 min-w-0 flex flex-col gap-[2px]"><b className="text-[14px] font-semibold text-text truncate">{display.title}</b><span className="text-[12.5px] text-muted truncate">{display.subtitle}</span></span>
      <span className="flex-none flex flex-col items-end gap-[4px]"><StatusPill branch={branch} /><span className="text-[12px]"><LastCount branch={branch} amberDays={amberDays} /></span></span>
    </button>
  );
}

/** Previous / next with "3 of 11"; after the last comes the first. */
export function BranchPager({ at, total, onStep, size = 'w-[34px] h-[34px]' }) {
  const cls = `ui-focus grid place-items-center ${size} p-0 rounded-[10px] border border-line-strong bg-transparent text-text cursor-pointer hover:bg-hover disabled:opacity-40 disabled:cursor-default`;
  return (
    <span className="inline-flex items-center gap-[8px]">
      <button type="button" className={cls} disabled={total < 2} onClick={() => onStep(-1)} aria-label="Previous branch" title="Previous branch (←)"><FaAngleLeft aria-hidden="true" /></button>
      <span aria-live="polite" className="min-w-[56px] text-center text-[13px] font-semibold text-text-secondary tabular-nums">{at + 1} of {total}</span>
      <button type="button" className={cls} disabled={total < 2} onClick={() => onStep(1)} aria-label="Next branch" title="Next branch (→)"><FaAngleRight aria-hidden="true" /></button>
    </span>
  );
}

const Legend = ({ branch }) => {
  const h = branchHealth(branch);
  return <span className="flex flex-wrap gap-x-[14px] gap-y-1 text-[12.5px] text-text-secondary">{[['tone-endorsed', h.ok, 'healthy'], ['tone-amber', h.low, 'low'], ['tone-rose', h.critical, 'critical']].map(([tone, n, label]) => <span key={label} className="inline-flex items-center gap-[6px]"><i aria-hidden="true" className={`${tone} w-[8px] h-[8px] rounded-full bg-[var(--tone)]`} />{formatNumber(n)} {label}</span>)}</span>;
};
const Stat = ({ label, children }) => <span className="flex flex-col gap-[3px] min-w-0 p-[10px] rounded-[12px] bg-surface-subtle"><span className="text-[12px] text-muted">{label}</span><span className="text-[13px] font-semibold text-text">{children}</span></span>;
const Title = ({ children }) => <h3 className="m-0 text-[14px] font-bold text-text">{children}</h3>;

/** Half view, right: what a branch needs today, and the way to everything else (the full view). */
export function SummaryPanel({ branch, display, brand, brandLabel, amberDays, ops, loading, error, onRetry, at, total, onStep, onClose, onFull, onRequests }) {
  const attention = ops?.needs_attention ?? [];
  const requests = ops?.active_requests ?? [];
  return (
    <div className="flex flex-col max-h-[inherit] rounded-[16px] border border-line bg-panel overflow-hidden">
      <header className="flex-none flex flex-col gap-[12px] p-[16px] border-b border-line">
        <div className="flex items-start gap-3">
          <BrandTile brand={brand} label={brandLabel} />
          <span className="flex-1 min-w-0 flex flex-col gap-[2px]" title={display.fullName}><h2 className="m-0 text-[16px] font-bold leading-[1.3] text-text">{display.title}</h2><span className="text-[12.5px] text-muted">{display.subtitle}</span></span>
          <button type="button" onClick={onClose} aria-label="Close branch details" title="Close (Esc)" className="ui-focus flex-none grid place-items-center w-[32px] h-[32px] p-0 rounded-[8px] border-0 bg-transparent text-muted cursor-pointer hover:bg-hover hover:text-text"><FaXmark aria-hidden="true" /></button>
        </div>
        <div className="flex items-center justify-between gap-2"><StatusPill branch={branch} /><BranchPager at={at} total={total} onStep={onStep} /></div>
      </header>
      <div key={branch.id} className="ui-fade ui-scroll flex-1 min-h-0 flex flex-col gap-[18px] p-[16px]">
        <div className="flex flex-col gap-[9px]"><HealthBar branch={branch} height={10} /><Legend branch={branch} /></div>
        <div className="grid grid-cols-3 gap-[8px]">
          <Stat label="Materials">{formatNumber(branch.materials_count || 0)}</Stat>
          <Stat label="Requests">{requestText(branch)}</Stat>
          <Stat label="Last count"><LastCount branch={branch} amberDays={amberDays} /></Stat>
        </div>
        {error && !ops ? (
          <div role="alert" className="flex flex-col items-start gap-[8px] text-[13px] text-text-secondary">{error}<button type="button" className="ui-btn ui-btn-secondary" onClick={onRetry}>Try again</button></div>
        ) : loading && !ops ? (
          <div role="status" aria-label="Loading branch data" className="flex flex-col gap-[10px]">{[0, 1, 2, 3].map((i) => <span key={i} className="ui-skeleton h-[34px]" />)}</div>
        ) : (
          <>
            <section className="flex flex-col gap-[9px]">
              <Title>Needs attention</Title>
              {attention.length === 0 ? <span className="text-[13px] text-text-secondary">Everything is within level.</span> : attention.slice(0, 4).map((item) => (
                <span key={item.material_id ?? item.label} className="flex items-center justify-between gap-3 text-[13px]">
                  <span className="min-w-0 flex flex-col"><b className="font-semibold text-text truncate">{item.label}</b><span className="text-[12px] text-muted">{formatQuantity(item.on_hand ?? 0, item.unit)} left</span></span>
                  <span className={`tone-badge ${item.status === 'low' ? 'tone-amber' : 'tone-rose'}`}>{item.status === 'low' ? 'Low' : item.status === 'out' ? 'No stock' : 'Critical'}</span>
                </span>
              ))}
              {attention.length > 4 && <span className="text-[12.5px] text-muted">{attention.length - 4} more in the full view</span>}
            </section>
            <section className="flex flex-col gap-[9px]">
              <span className="flex items-center justify-between gap-2"><Title>Supply requests</Title>{requests.length > 0 && <button type="button" onClick={onRequests} className="ui-focus bg-transparent border-0 p-0 text-[12.5px] font-semibold text-primary-text cursor-pointer hover:underline">Open</button>}</span>
              {requests.length === 0 ? <span className="text-[13px] text-text-secondary">No open requests.</span> : requests.slice(0, 3).map((r) => (
                <span key={r.id} className="flex items-center justify-between gap-3 text-[13px]"><span className="font-mono text-[12.5px] text-text truncate">{r.request_number}</span><span className="flex-none text-text-secondary">{r.status === 'returned' ? 'Returned' : supplyStatusLabel(r.status)}</span></span>
              ))}
            </section>
          </>
        )}
      </div>
      <footer className="flex-none p-[14px_16px] border-t border-line bg-panel-2"><button type="button" className="ui-btn ui-btn-primary w-full" onClick={onFull}><FaExpand aria-hidden="true" /> Open full view</button></footer>
    </div>
  );
}

/** Full view: the same facts as the panel, on one line under the banner. */
export function SummaryStrip({ branch, amberDays }) {
  return (
    <div className="grid grid-cols-[auto_minmax(200px,1.6fr)_repeat(2,minmax(110px,.6fr))] max-[900px]:grid-cols-2 items-center gap-[14px_24px] mb-[14px] p-[14px_18px] rounded-[14px] border border-line bg-panel">
      <StatusPill branch={branch} />
      <span className="flex flex-col gap-[8px]"><HealthBar branch={branch} /><Legend branch={branch} /></span>
      <span className="flex flex-col gap-[2px]"><span className="text-[12px] text-muted">Requests</span><b className="text-[14px] font-semibold text-text">{requestText(branch)}</b></span>
      <span className="flex flex-col gap-[2px]"><span className="text-[12px] text-muted">Last count</span><span className="text-[14px]"><LastCount branch={branch} amberDays={amberDays} /></span></span>
    </div>
  );
}

/** Where the stock stands against its low and critical levels. */
export function LevelBar({ row }) {
  const low = Number(row.low_level) || 0;
  const critical = Number(row.critical_level) || 0;
  const onHand = Number(row.on_hand) || 0;
  const max = Math.max(low * 2, onHand, 1);
  const pct = (v) => `${Math.min(100, Math.max(0, (v / max) * 100))}%`;
  const tone = row.status === 'ok' ? 'tone-endorsed' : row.status === 'low' ? 'tone-amber' : 'tone-rose';
  return (
    <span aria-hidden="true" className="relative block w-full max-w-[190px] h-[6px] mb-[6px] rounded-full bg-surface-strong">
      <span className={`${tone} absolute left-0 top-0 bottom-0 rounded-full bg-[var(--tone)]`} style={{ width: pct(onHand) }} />
      {low > 0 && <span className="absolute top-[-3px] bottom-[-3px] w-[2px] bg-text-secondary" style={{ left: pct(low) }} />}
      {critical > 0 && <span className="absolute top-[-3px] bottom-[-3px] w-[2px] bg-text-secondary" style={{ left: pct(critical) }} />}
    </span>
  );
}
