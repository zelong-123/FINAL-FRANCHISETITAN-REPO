// The Branches panel's pieces: the grid card, the list table, the compact rows and the summary panel of
// the half view, and the level bar of the full view. Colours: "Design tokens" in src/tailwind.css.
// Names: getBranchDisplay (the brand is said by its logo, the full name stays in the tooltip).
import React, { useEffect, useId, useRef, useState } from 'react';
import { FaAngleLeft, FaAngleRight, FaChevronDown, FaChevronRight, FaExpand, FaGrip, FaListUl, FaXmark } from 'react-icons/fa6';
import { formatNumber } from '../../lib/format';
import { formatQuantity } from '../../lib/quantity';
import { lastCountClass, lastCountLabel, sortAttention } from '../../lib/stockView';
import StockStatus from '../StockStatus';
import { SkeletonShape } from '../SkeletonView';
import { sampleOperations } from '../../lib/skeletonSamples';
import { supplyStatusLabel } from '../../lib/supplyActions';
import { branchHealth, branchStatus } from './branchDisplay';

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

/** Status as coloured text: no border, no background. */
export const StatusText = ({ branch, className = 'text-[12px] font-semibold' }) => { const s = branchStatus(branch); return <span className={`${s.tone} tone-text ${className}`}>{s.label}</span>; };

/** The threshold bars' own colours (--threshold-* in src/tailwind.css). */
const LEVEL_COLOR = { ok: 'var(--threshold-ok)', low: 'var(--threshold-low)', critical: 'var(--threshold-critical)', out: 'var(--threshold-critical)' };

export function HealthBar({ branch, height = 5 }) {
  const h = branchHealth(branch);
  const text = h.total ? `${h.ok} normal, ${h.low} low, ${h.critical} critical of ${h.total} materials` : 'No materials yet';
  return (
    <span role="img" data-sk-block="" aria-label={text} title={text} className="flex gap-[2px] w-full overflow-hidden rounded-full bg-surface-strong" style={{ height }}>
      {['critical', 'low', 'ok'].map((key) => (h[key] ? <span key={key} style={{ width: `${(h[key] / h.total) * 100}%`, background: LEVEL_COLOR[key] }} /> : null))}
    </span>
  );
}
const Materials = ({ branch }) => {
  const h = branchHealth(branch);
  return <><b className="font-semibold text-text">{formatNumber(h.total)}</b> material{h.total === 1 ? '' : 's'} · {formatNumber(h.low)} low · {formatNumber(h.critical)} critical</>;
};
const LastCount = ({ branch, className = 'text-[12px] font-semibold' }) => <span className={`tabular-nums ${className} ${lastCountClass(branch.last_count_at)}`} title={branch.is_stale ? 'No recent physical count: on-hand figures may be higher than actual' : undefined}>{lastCountLabel(branch.last_count_at)}</span>;
const requestText = (branch) => { const n = Number(branch.open_request_count || 0); return n ? `${formatNumber(n)} open` : 'None'; };

/** The brand's own image, without a background, never wider than a quarter of the card. The square images have
 * empty space above and below, which the tile cuts off (`wide`: La Pasta's has none);
 * `zoom` (Kkopi) makes up for the space at its sides. */
export function BrandTile({ brand, label, className = 'w-[56px] h-[42px]' }) {
  return (
    <span title={label} data-sk-block="" className={`relative flex-none grid place-items-center overflow-hidden rounded-[6px] ${className}`}>
      {brand.logo ? <img src={brand.logo} alt={label} draggable="false" className={`absolute inset-0 w-full h-full ${brand.wide ? 'object-contain' : 'object-cover'}`} style={brand.zoom ? { transform: `scale(${brand.zoom})` } : undefined} /> : <span className="text-[10px] font-bold text-white text-center leading-[1.1]">{label}</span>}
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

export function BranchGridCard({ branch, display, brand, brandLabel, onOpen, actions, highlighted }) {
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
      <span><StatusText branch={branch} /></span>
      <span className="flex flex-col gap-[7px]"><span className="text-[13px] text-text-secondary"><Materials branch={branch} /></span><HealthBar branch={branch} /></span>
      <span className="flex flex-col gap-[7px]">
        <Line label="Request"><span className="font-semibold">{requestText(branch)}</span></Line>
        <Line label="Last count"><LastCount branch={branch} /></Line>
      </span>
      <span className="flex justify-end mt-auto"><ActionMenu items={actions} name={display.fullName} /></span>
    </div>
  );
}

const LIST_GRID = 'grid items-center gap-4 px-[18px] grid-cols-[minmax(0,2.2fr)_110px_minmax(0,1.7fr)_80px_120px_104px] @max-[860px]/branches:grid-cols-[minmax(0,2fr)_110px_minmax(0,1.3fr)_104px] @max-[600px]/branches:grid-cols-[minmax(0,1fr)_104px]';
const WIDE = '@max-[860px]/branches:hidden';
const MID = '@max-[600px]/branches:hidden';
export function BranchTable({ rows }) {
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
          <span role="cell" className={MID}><StatusText branch={branch} /></span>
          <span role="cell" className={`flex flex-col gap-[6px] min-w-0 ${MID}`}><span className="text-[12.5px] text-text-secondary truncate"><Materials branch={branch} /></span><HealthBar branch={branch} height={4} /></span>
          <span role="cell" className={`text-[13px] font-semibold text-text ${WIDE}`}>{requestText(branch)}</span>
          <span role="cell" className={`text-[13px] ${WIDE}`}><LastCount branch={branch} /></span>
          <span role="cell" className="text-right"><ActionMenu items={actions} name={display.fullName} /></span>
        </div>
      ))}
    </div>
  );
}

/** Half view, left: one short row per branch; the open one is marked. */
export function CompactRow({ branch, display, brand, brandLabel, active, onOpen, highlighted }) {
  return (
    <button type="button" id={`branch-card-${branch.id}`} aria-pressed={active} title={display.fullName} onClick={onOpen}
      className={`ui-focus relative scroll-mt-[120px] w-full text-left flex items-center gap-3 min-h-[62px] px-[16px] py-[8px] border-0 border-b border-solid border-b-line cursor-pointer transition-colors ${active ? 'bg-[color-mix(in_srgb,var(--primary)_11%,transparent)]' : 'bg-transparent hover:bg-hover'} ${highlighted ? HIGHLIGHT : ''}`}>
      {active && <span aria-hidden="true" className="absolute left-0 top-0 bottom-0 w-[3px] bg-primary" />}
      <BrandTile brand={brand} label={brandLabel} className="w-[46px] h-[34px]" />
      <span className="flex-1 min-w-0 flex flex-col gap-[2px]"><b className="text-[14px] font-semibold text-text truncate">{display.title}</b><span className="text-[12.5px] text-muted truncate">{display.subtitle}</span></span>
      <span className="flex-none flex flex-col items-end gap-[2px]"><StatusText branch={branch} className="text-[14px] font-bold" /><LastCount branch={branch} className="text-[11px] font-medium" /></span>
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
  return <span className="flex flex-wrap gap-x-[14px] gap-y-1 text-[12.5px] text-text-secondary">{[['ok', h.ok, 'normal'], ['low', h.low, 'low'], ['critical', h.critical, 'critical']].map(([key, n, label]) => <span key={label} className="inline-flex items-center gap-[6px]"><i aria-hidden="true" className="w-[8px] h-[8px] rounded-full" style={{ background: LEVEL_COLOR[key] }} />{formatNumber(n)} {label}</span>)}</span>;
};
const Stat = ({ label, children }) => <span className="flex flex-col gap-[3px] min-w-0 p-[10px] rounded-[12px] bg-surface-subtle"><span className="text-[12px] text-muted">{label}</span><span className="text-[13px] font-semibold text-text">{children}</span></span>;
const Title = ({ children }) => <h3 className="m-0 text-[14px] font-bold text-text">{children}</h3>;

/** Half view, right: what a branch needs today, and the way to everything else (the full view). */
export function SummaryPanel({ branch, display, brand, brandLabel, ops, error, onRetry, at, total, onStep, onClose, onFull, onRequests, onMaterial, slide = '' }) {
  const waiting = !ops && !error;
  const shape = ops ?? (waiting ? sampleOperations(branch) : null);
  const attention = sortAttention(shape?.needs_attention ?? []);
  const requests = shape?.active_requests ?? [];
  return (
    <div className="flex flex-col max-h-[inherit] rounded-[16px] border border-line bg-panel overflow-hidden">
      <header className="flex-none flex flex-col gap-[12px] p-[16px] border-b border-line">
        <div className="flex items-start gap-3">
          <span key={branch.id} className={`flex-1 min-w-0 flex items-start gap-3 ${slide}`}>
          <BrandTile brand={brand} label={brandLabel} />
          <span className="flex-1 min-w-0 flex flex-col gap-[2px]" title={display.fullName}><h2 className="m-0 text-[16px] font-bold leading-[1.3] text-text">{display.title}</h2><span className="text-[12.5px] text-muted">{display.subtitle}</span></span>
          </span>
          <button type="button" onClick={onClose} aria-label="Close branch details" title="Close (Esc)" className="ui-focus flex-none grid place-items-center w-[32px] h-[32px] p-0 rounded-[8px] border-0 bg-transparent text-muted cursor-pointer hover:bg-hover hover:text-text"><FaXmark aria-hidden="true" /></button>
        </div>
        <div className="flex justify-end"><BranchPager at={at} total={total} onStep={onStep} /></div>
      </header>
      <div key={branch.id} className={`ui-scroll overflow-x-hidden flex-1 min-h-0 flex flex-col gap-[18px] p-[16px] ${slide}`}>
        <div className="flex flex-col gap-[9px]"><HealthBar branch={branch} height={6} /><Legend branch={branch} /></div>
        <div className="grid grid-cols-3 gap-[8px]">
          <Stat label="Materials">{formatNumber(branch.materials_count || 0)}</Stat>
          <Stat label="Requests">{requestText(branch)}</Stat>
          <Stat label="Last count"><LastCount branch={branch} /></Stat>
        </div>
        {error && !ops ? (
          <div role="alert" className="flex flex-col items-start gap-[8px] text-[13px] text-text-secondary">{error}<button type="button" className="ui-btn ui-btn-secondary" onClick={onRetry}>Try again</button></div>
        ) : (
          <SkeletonShape when={waiting} label="Loading branch data" className="flex flex-col gap-[18px]">
            <section className="flex flex-col gap-[5px]">
              <Title>Needs attention</Title>
              {attention.length === 0 ? <span className="text-[13px] text-text-secondary">Everything is within level.</span> : attention.slice(0, 4).map((item) => (
                <button key={item.material_id ?? item.label} data-sk-open="" type="button" onClick={() => onMaterial(item.material_id)} title={`Show ${item.label} in the full view`}
                  className="ui-focus group flex items-center gap-3 m-[0_-8px] p-[6px_8px] rounded-[10px] border-0 bg-transparent text-left text-[13px] cursor-pointer transition-colors duration-150 hover:bg-hover">
                  <span className="flex-1 min-w-0 flex flex-col"><b className="font-semibold text-text truncate">{item.label}</b><span className="text-[12px] text-muted">{formatQuantity(item.on_hand ?? 0, item.unit, Math.max(Number(item.on_hand) || 0, Number(item.low_level) || 0))} left</span></span>
                  <StockStatus status={item.status} className="flex-none text-[12px]" />
                  <FaChevronRight aria-hidden="true" className="flex-none text-[10px] text-muted transition-transform duration-150 group-hover:translate-x-[2px] group-hover:text-text" />
                </button>
              ))}
              {attention.length > 4 && <button type="button" onClick={() => onMaterial(null)} className="ui-focus self-start p-0 border-0 bg-transparent text-[12.5px] font-semibold text-primary-text cursor-pointer hover:underline">{attention.length - 4} more in the full view</button>}
            </section>
            <section className="flex flex-col gap-[9px]">
              <span className="flex items-center justify-between gap-2"><Title>Supply requests</Title>{requests.length > 0 && <button type="button" onClick={onRequests} className="ui-focus bg-transparent border-0 p-0 text-[12.5px] font-semibold text-primary-text cursor-pointer hover:underline">Open</button>}</span>
              {requests.length === 0 ? <span className="text-[13px] text-text-secondary">No open requests.</span> : requests.slice(0, 3).map((r) => (
                <span key={r.id} className="flex items-center justify-between gap-3 text-[13px]"><span className="font-mono text-[12.5px] text-text truncate">{r.request_number}</span><span className="flex-none text-text-secondary">{r.status === 'returned' ? 'Returned' : supplyStatusLabel(r.status)}</span></span>
              ))}
            </section>
          </SkeletonShape>
        )}
      </div>
      <footer className="flex-none p-[14px_16px] border-t border-line bg-panel-2"><button type="button" className="ui-btn ui-btn-primary w-full" onClick={onFull}><FaExpand aria-hidden="true" /> Open full view</button></footer>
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
  return (
    <span aria-hidden="true" className="relative block w-full max-w-[190px] h-[4px] mb-[7px] rounded-full bg-surface-strong">
      <span className="absolute left-0 top-0 bottom-0 rounded-full" style={{ width: pct(onHand), background: LEVEL_COLOR[row.status] ?? LEVEL_COLOR.critical }} />
      {low > 0 && <span className="absolute top-[-3px] bottom-[-3px] w-[2px] bg-text-secondary" style={{ left: pct(low) }} />}
      {critical > 0 && <span className="absolute top-[-3px] bottom-[-3px] w-[2px] bg-text-secondary" style={{ left: pct(critical) }} />}
    </span>
  );
}
