// The full view of one branch: who and where it is, small metric cards with the inventory health ring,
// and the pieces of the inventory table. The cards filter the table; clicking again shows everything.
import React from 'react';
import {
  FaArrowLeft, FaCircleCheck, FaChartLine, FaCubesStacked, FaLocationDot, FaQrcode, FaRegClock, FaRegUser, FaTriangleExclamation,
} from 'react-icons/fa6';
import { formatNumber } from '../../lib/format';
import { changedAgo } from '../../lib/stockView';
import { BranchPager } from './BranchViews';

const Fact = ({ icon: Icon, label, children }) => (
  <span className="flex items-center gap-[10px] min-w-0">
    <span aria-hidden="true" className="flex-none grid place-items-center w-[30px] h-[30px] rounded-[9px] border border-line bg-surface-subtle text-[13px] text-text-secondary"><Icon /></span>
    <span className="flex flex-col gap-[1px] min-w-0"><span className="text-[11.5px] text-muted">{label}</span><span className="text-[13px] font-semibold text-text truncate">{children}</span></span>
  </span>
);

export function FullHeader({ branch, display, brand, brandLabel, syncedAt, at, total, onStep, onBack }) {
  return (
    <header className="flex flex-col gap-[12px] p-[4px_2px_0]">
      <div className="flex flex-wrap items-center gap-[12px]">
        <button type="button" onClick={onBack} aria-label="Back to the branches" title="Back to the branches" className="ui-focus flex-none grid place-items-center w-[40px] h-[40px] p-0 rounded-full border border-line-strong bg-transparent text-[14px] text-text cursor-pointer hover:bg-hover"><FaArrowLeft aria-hidden="true" /></button>
        <h1 key={branch.id} title={display.fullName} className="ui-fade m-0 min-w-0 flex-[1_1_260px] text-[24px] leading-tight font-bold tracking-[-.015em] text-text">{display.title}</h1>
        <BranchPager at={at} total={total} onStep={onStep} size="w-[40px] h-[40px]" />
        {brand.logo
          ? <img src={brand.logo} alt={brandLabel} title={brandLabel} draggable="false" className="block flex-none w-[84px] h-[46px] object-cover" style={brand.wide ? { objectFit: 'contain' } : undefined} />
          : <span className="text-[14px] font-bold text-text">{brandLabel}</span>}
      </div>
      <div className="flex flex-wrap gap-[10px_30px]">
        <Fact icon={FaQrcode} label="Branch code">{branch.branch_code || '—'}</Fact>
        <Fact icon={FaLocationDot} label="Region">{display.subtitle || '—'}</Fact>
        <Fact icon={FaRegUser} label="Owner">{branch.operator?.full_name || 'Not assigned'}</Fact>
        <Fact icon={FaRegClock} label="Last sync">{syncedAt ? changedAgo(syncedAt) : 'Loading…'}</Fact>
      </div>
    </header>
  );
}

const share = (part, total) => (total ? Math.round((part / total) * 1000) / 10 : 0);
const LEVELS = [['ok', 'Normal', 'var(--threshold-ok)'], ['low', 'Low', 'var(--threshold-low)'], ['critical', 'Critical', 'var(--threshold-critical)']];

/** Share of the materials at each level, as a ring; the middle says how much is normal. */
function HealthRing({ counts, total }) {
  const R = 24; const LENGTH = 2 * Math.PI * R;
  const shown = LEVELS.filter(([key]) => counts[key] > 0);
  const gap = shown.length > 1 ? 2 : 0;
  let start = 0;
  return (
    <span role="img" aria-label={`${share(counts.ok, total)}% of the materials are at a normal level`} data-sk-block="" className="relative flex-none w-[60px] h-[60px] rounded-full">
      <svg viewBox="0 0 60 60" className="block w-full h-full -rotate-90" aria-hidden="true">
        <circle cx="30" cy="30" r={R} fill="none" stroke="var(--surface-strong)" strokeWidth="6" />
        {shown.map(([key, , color]) => {
          const length = (counts[key] / total) * LENGTH;
          const arc = <circle key={key} cx="30" cy="30" r={R} fill="none" stroke={color} strokeWidth="6" strokeDasharray={`${Math.max(1, length - gap)} ${LENGTH}`} strokeDashoffset={-start} />;
          start += length;
          return arc;
        })}
      </svg>
      <span className="absolute inset-0 grid place-content-center text-center text-[11.5px] font-bold leading-[1.1] text-text tabular-nums">{share(counts.ok, total)}%</span>
    </span>
  );
}

function Card({ label, value, caption, color, icon: Icon, on, onClick }) {
  return (
    <button type="button" data-sk-open="" aria-pressed={on} onClick={onClick} title={on ? 'Click to show every material' : `Show: ${label.toLowerCase()}`}
      className="ui-focus flex items-center justify-between gap-2 min-w-0 p-[10px_14px] rounded-metric border text-left cursor-pointer transition-[border-color,box-shadow] duration-150"
      style={{ borderColor: `color-mix(in srgb, ${color} ${on ? 85 : 30}%, transparent)`, background: `linear-gradient(135deg, color-mix(in srgb, ${color} 14%, var(--panel)), color-mix(in srgb, ${color} 4%, var(--panel)))`, boxShadow: on ? `0 0 0 3px color-mix(in srgb, ${color} 18%, transparent)` : 'none' }}>
      <span className="flex flex-col gap-[1px] min-w-0">
        <span className="text-[12px] font-semibold text-text-secondary whitespace-nowrap">{label}</span>
        <strong className="text-[21px] leading-[1.15] font-bold tabular-nums" style={{ color }}>{formatNumber(value)}</strong>
        <span className="text-[11.5px] text-muted truncate">{caption}</span>
      </span>
      <span aria-hidden="true" className="flex-none grid place-items-center w-[34px] h-[34px] rounded-full text-[14px]" style={{ color, background: `color-mix(in srgb, ${color} 13%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 32%, transparent)` }}><Icon /></span>
    </button>
  );
}

/** Four small cards and the health ring. `filter` is the table's status filter. */
export function MaterialMetrics({ rows, filter, onFilter }) {
  const total = rows.length;
  const none = rows.filter((r) => r.status === 'out').length;
  const counts = { ok: rows.filter((r) => r.status === 'ok').length, low: rows.filter((r) => r.status === 'low').length, critical: rows.filter((r) => r.status === 'critical').length + none };
  const pick = (key) => () => onFilter(filter === key ? '' : key);
  return (
    <section aria-label="Inventory summary" className="grid gap-[10px] grid-cols-[repeat(4,minmax(0,1fr))_minmax(230px,1.35fr)] @max-[980px]/bp-full:grid-cols-4 @max-[620px]/bp-full:grid-cols-2">
      <Card label="Total materials" value={total} caption="All materials" color="var(--primary-text)" icon={FaCubesStacked} on={false} onClick={() => onFilter('')} />
      <Card label="Low stock" value={counts.low} caption={`${share(counts.low, total)}% of total`} color="var(--threshold-low)" icon={FaChartLine} on={filter === 'low'} onClick={pick('low')} />
      <Card label="Critical" value={counts.critical} caption={`${share(counts.critical, total)}% of total${none ? ` · ${none} no stock` : ''}`} color="var(--threshold-critical)" icon={FaTriangleExclamation} on={filter === 'critical'} onClick={pick('critical')} />
      <Card label="Normal" value={counts.ok} caption={`${share(counts.ok, total)}% of total`} color="var(--threshold-ok)" icon={FaCircleCheck} on={filter === 'ok'} onClick={pick('ok')} />
      <div className="flex items-center gap-[14px] p-[8px_14px] rounded-metric border border-line bg-panel @max-[980px]/bp-full:col-span-full">
        <HealthRing counts={counts} total={total} />
        <span className="flex-1 min-w-0 flex flex-col gap-[2px]">
          <span className="text-[12px] font-semibold text-text-secondary">Inventory health</span>
          {LEVELS.map(([key, label, color]) => <span key={key} className="flex items-center gap-[7px] text-[11.5px] leading-[1.35] text-text-secondary"><i aria-hidden="true" className="w-[7px] h-[7px] rounded-full" style={{ background: color }} />{label}<b className="ml-auto font-semibold text-text tabular-nums">{formatNumber(counts[key])}</b></span>)}
        </span>
      </div>
    </section>
  );
}
