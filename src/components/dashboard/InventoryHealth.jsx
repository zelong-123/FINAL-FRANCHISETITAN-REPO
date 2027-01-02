// Inventory health: every item of the warehouse, by stock status or by brand. Each legend (and each part of the
// ring) opens the list of its items; an item opens in Warehouse inventory.
import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Cell, Pie, PieChart, ResponsiveContainer } from 'recharts';
import { FaArrowLeft, FaChevronRight } from 'react-icons/fa6';
import { brandColor, FALLBACK_BRAND_COLOR } from '../../lib/brandColors';
import { formatDate, formatNumber } from '../../lib/format';

const STATUS = [
  { key: 'normal', label: 'Normal', color: '#32c997', hint: 'Above the low level' },
  { key: 'low', label: 'Low', color: '#f4b84a', hint: 'At or below the low level' },
  { key: 'critical', label: 'Critical', color: '#f56d7d', hint: 'At or below the critical level' },
];
const IDLE_DAYS = 30;
const idle = (item) => !item.last_moved_at || Date.now() - new Date(item.last_moved_at).getTime() > IDLE_DAYS * 86_400_000;
// Counted already in the statuses above: two more things to look at, not parts of the ring.
const CHECKS = [
  { key: 'out', label: 'Out of stock', hint: 'No stock left. Also counted in Critical', has: (i) => i.stock <= 0 },
  { key: 'idle', label: `Idle ${IDLE_DAYS}+ days`, hint: `Nothing received or dispatched in ${IDLE_DAYS} days`, has: idle, moved: true },
];
const RANK = { critical: 0, low: 1, normal: 2 };
const colorOf = (status) => STATUS.find((s) => s.key === status)?.color;

export default function InventoryHealth({ items }) {
  const navigate = useNavigate();
  const [view, setView] = useState('status');
  const [open, setOpen] = useState(null); // the key of the group whose items are listed
  const back = useRef(null);
  useEffect(() => { if (open) back.current?.focus({ preventScroll: true }); }, [open]);
  const total = items.length;
  const share = (n) => (total ? `${formatNumber((n / total) * 100, 1)}%` : '0%');

  const parts = view === 'status'
    ? STATUS.map((s) => ({ ...s, rows: items.filter((i) => i.status === s.key) }))
    : [...new Set(items.map((i) => i.brand))].sort().map((name) => ({ key: `brand:${name}`, label: name, color: brandColor(name) ?? FALLBACK_BRAND_COLOR, rows: items.filter((i) => i.brand === name) }));
  const checks = view === 'status' ? CHECKS.map((c) => ({ ...c, rows: items.filter(c.has) })) : [];
  const group = [...parts, ...checks].find((g) => g.key === open && g.rows.length) ?? null;
  const ring = parts.filter((p) => p.rows.length);
  const ranked = group ? [...group.rows].sort((a, b) => RANK[a.status] - RANK[b.status] || a.name.localeCompare(b.name)) : [];

  const legend = (g, inRing) => {
    const needs = inRing && view === 'brand' ? ['critical', 'low'].map((s) => [g.rows.filter((i) => i.status === s).length, s]).filter(([n]) => n) : [];
    return (
      <button key={g.key} type="button" data-sk-open="" disabled={!g.rows.length} title={g.rows.length ? `${g.hint ? `${g.hint}. ` : ''}Click to see the items` : g.hint} onClick={() => setOpen(g.key)}
        className="ui-focus group/legend w-full min-h-[38px] flex items-center gap-[10px] px-[10px] border-0 rounded-[8px] bg-transparent text-left text-text cursor-pointer transition-colors duration-150 hover:enabled:bg-hover disabled:cursor-default">
        <span aria-hidden="true" data-sk-block="" className={`flex-none w-[9px] h-[9px] rounded-full ${inRing ? '' : 'border-2 border-line-strong'}`} style={inRing ? { background: g.color } : undefined} />
        <span className={`min-w-0 truncate text-[13px] font-semibold ${g.rows.length ? '' : 'text-muted'}`}>{g.label}</span>
        {needs.length > 0 && <span className="flex-none flex gap-[8px] text-[12px]">{needs.map(([n, s]) => <span key={s} style={{ color: colorOf(s) }}>{n} {s}</span>)}</span>}
        <strong className={`ml-auto flex-none text-[14px] font-bold tabular-nums ${g.rows.length ? '' : 'text-muted'}`}>{formatNumber(g.rows.length)}</strong>
        <span className="flex-none w-[44px] text-right text-[12px] text-muted tabular-nums">{inRing ? share(g.rows.length) : ''}</span>
        <FaChevronRight aria-hidden="true" className={`flex-none text-[10px] text-muted transition-transform duration-150 group-hover/legend:translate-x-[2px] ${g.rows.length ? '' : 'invisible'}`} />
      </button>
    );
  };

  return (
    <div className="@container/health p-[14px_18px_16px]">
      <div className="grid gap-x-[20px] gap-y-[12px] items-center grid-cols-[minmax(0,1fr)] @min-[440px]/health:grid-cols-[minmax(150px,190px)_minmax(0,1fr)]">
        <div className="relative h-[190px]" data-sk-block="">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={ring.map((p) => ({ key: p.key, name: p.label, value: p.rows.length }))} dataKey="value" nameKey="name" innerRadius="68%" outerRadius="96%" paddingAngle={ring.length > 1 ? 2 : 0} stroke="none" animationDuration={500} onClick={(part) => setOpen(part.key ?? part.payload?.key)}>
                {ring.map((p) => <Cell key={p.key} fill={p.color} cursor="pointer" fillOpacity={!group || group.key === p.key || checks.includes(group) ? 1 : 0.25} style={{ transition: 'fill-opacity .2s ease', outline: 'none' }} />)}
              </Pie>
            </PieChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <strong className="text-[28px] font-bold leading-none tracking-[-.03em] text-text tabular-nums">{formatNumber(group ? group.rows.length : total)}</strong>
            <span className="mt-[5px] max-w-[96px] text-center text-[11.5px] leading-[1.25] text-muted">{group ? group.label : 'items'}</span>
          </div>
        </div>

        <div className="min-w-0 min-h-[218px] flex flex-col">
          {group ? (
            <div key={group.key} className="ui-fade min-h-0 flex flex-col">
              <div className="flex items-center gap-[8px] min-h-[32px] mb-[6px]">
                <button ref={back} type="button" aria-label="Back to the legend" title="Back" onClick={() => setOpen(null)} className="ui-focus flex-none grid place-items-center w-[28px] h-[28px] p-0 rounded-[6px] border border-line bg-transparent text-[11px] text-text-secondary cursor-pointer hover:bg-hover hover:text-text"><FaArrowLeft aria-hidden="true" /></button>
                <span className="min-w-0 truncate text-[13px] font-semibold text-text">{group.label}</span><span className="text-[12.5px] text-muted">{group.rows.length} {group.rows.length === 1 ? 'item' : 'items'}</span>
              </div>
              <ul className="ui-scroll m-0 p-0 list-none max-h-[180px] overflow-y-auto border-t border-line">
                {ranked.map((i) => (
                  <li key={i.id} className="border-b border-line last:border-b-0">
                    <button type="button" title={`Open ${i.name} in Warehouse inventory`} onClick={() => navigate('/inventory', { state: { brandId: i.brand_id, search: i.sku || i.name } })}
                      className="ui-focus w-full flex items-center gap-[10px] p-[7px_8px] border-0 bg-transparent text-left cursor-pointer transition-colors duration-150 hover:bg-hover">
                      <span className="flex-1 min-w-0 flex flex-col"><span className="truncate text-[13px] font-medium text-text">{i.name}</span><span className="truncate text-[11.5px] text-muted">{i.brand}{group.moved ? `, ${i.last_moved_at ? `last moved ${formatDate(i.last_moved_at)}` : 'never moved'}` : ''}</span></span>
                      <span className="flex-none flex flex-col items-end"><span className="text-[13px] font-semibold tabular-nums" style={{ color: i.status === 'normal' ? undefined : colorOf(i.status) }}>{formatNumber(i.stock)} {i.unit}</span><span className="text-[11.5px] text-muted tabular-nums">low at {formatNumber(i.low)}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <div key={view} className="ui-fade flex flex-col">
              <div role="group" aria-label="Group by" className="self-end grid grid-cols-2 mb-[6px] border border-line rounded-[8px] overflow-hidden">
                {[['status', 'By status'], ['brand', 'By brand']].map(([key, label]) => (
                  <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)} className={`ui-focus min-h-[30px] px-[12px] border-0 text-[12.5px] font-semibold cursor-pointer transition-colors ${view === key ? 'bg-surface-strong text-text' : 'bg-transparent text-muted hover:text-text'}`}>{label}</button>
                ))}
              </div>
              {parts.map((p) => legend(p, true))}
              {checks.length > 0 && <div className="mt-[4px] pt-[4px] border-t border-line">{checks.map((c) => legend(c, false))}</div>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
