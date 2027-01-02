// The chart of one raw material: what was used each day, the forecast ahead, and the days left out.
// It only draws what the API sends (GET /estimated-requirement/detail); nothing is estimated here.
// Colours and the hover and pop-in motion: ".fc-" in src/tailwind.css.
import React, { memo, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceLine, ResponsiveContainer, Tooltip, useActiveTooltipLabel, useIsTooltipActive, usePlotArea, XAxis, YAxis, ZIndexLayer } from 'recharts';
import { formatNumber } from '../../lib/format';
import { useSkeleton } from '../../lib/skeletonContext';
import { EmptyState } from '../ApiUi';
import ChartShape from '../dashboard/ChartShapes';
import { FaArrowRight, FaCircleInfo } from 'react-icons/fa6';
import ForecastSummary from './ForecastSummary';
import { addDays, brief, longDay, plainNumber, quantity, shortDate, stillMotion, summaryDays, summaryTotal } from './format';

const LEFT_OUT = { closed: 'Closed', excluded: 'Week excluded', no_records: 'No records', no_production: 'No production' };
/** More left-out days in a row than this share one column, so a long gap never fills the chart. */
const LONG_GAP = 3;
const TICK = { fill: 'var(--muted)', fontSize: 12.5, fontWeight: 500 };
/** The small controls in the head of the chart: one height, one weight, no fill. */
const TOOL = 'ui-focus inline-flex flex-none items-center gap-[6px] min-h-[28px] px-[10px] border-0 rounded-[7px] bg-transparent text-[12.5px] font-medium normal-case cursor-pointer transition-colors text-text-secondary hover:text-text hover:bg-hover';

/** One row per column: a day, or a whole run of left-out days. Days before the item's first open day are not drawn. */
function chartRows(detail, predictive, byDay) {
  const item = detail?.item;
  if (!item) return [];
  const days = item.days || [];
  const first = days.findIndex((d) => d.status === 'open' || d.status in LEFT_OUT);
  const rows = [];
  for (let i = Math.max(0, first); first >= 0 && i < days.length; i += 1) {
    const d = days[i];
    if (!(d.status in LEFT_OUT)) {
      const open = d.status === 'open';
      rows.push({ offset: d.offset, date: d.date, status: d.status, usage: open ? d.usage : null, counted: open ? d.adjusted_usage ?? d.usage : null, flagged: d.flagged, avg7: d.avg7, past: (byDay ? d.past_day_forecast : null) ?? d.past_forecast ?? null });
      continue;
    }
    let end = i;
    while (end + 1 < days.length && days[end + 1].status === d.status && days[end + 1].reason === d.reason) end += 1;
    const length = end - i + 1;
    if (length > LONG_GAP) { rows.push({ offset: d.offset, date: d.date, until: days[end].date, days: length, status: d.status, reason: d.reason, left: true }); i = end; }
    else rows.push({ offset: d.offset, date: d.date, days: 1, status: d.status, reason: d.reason, left: true });
  }
  if (predictive && item.ready) {
    let stock = Number(item.on_hand ?? 0);
    for (const point of detail.forecast || []) {
      const need = byDay ? point.day_need : point.rate;
      stock -= need;
      rows.push({
        offset: point.offset, date: addDays(detail.today, point.offset), status: 'forecast', forecast: need, average: point.rate,
        // Today's forecast is also the last one-day-ahead forecast, so the two lines meet.
        past: point.offset === 0 ? need : null,
        share: byDay ? point.day_share : 1, low: byDay ? point.day_low : point.low, high: byDay ? point.day_high : point.high, stock,
      });
    }
  } else rows.push({ offset: 0, date: detail.today, status: 'today' });
  // The lines go straight across one to three left-out days; over a long gap they stop.
  for (const key of ['past', 'avg7']) {
    const line = `${key}_line`;
    rows.forEach((row) => { row[line] = row[key] ?? null; });
    for (let i = 1; i < rows.length; i += 1) {
      if (!rows[i].left || rows[i].until || rows[i - 1][line] === null) continue;
      let next = i;
      while (rows[next]?.left && !rows[next].until) next += 1;
      const to = rows[next]?.[key] ?? null;
      if (to !== null) rows[i][line] = rows[i - 1][line] + (to - rows[i - 1][line]) / (next - i + 1);
    }
  }
  return rows.map((row, x) => ({ ...row, x }));
}

/** Even steps (1, 2, 2.5 or 5 times a power of ten) from 0 to just above the highest value. */
function valueTicks(highest) {
  const rough = Math.max(highest, 0.01) / 4;
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= rough);
  const ticks = [0];
  while (ticks[ticks.length - 1] < highest) ticks.push(Number((ticks.length * step).toPrecision(6)));
  return ticks;
}

function TipLine({ label, children, tone = 'text-text' }) {
  return <span className="flex justify-between gap-[22px]"><span>{label}</span><b className={`font-semibold tabular-nums ${tone}`}>{children}</b></span>;
}

function DayTooltip({ active, payload, coordinate, item, predictive, byDay, columns }) {
  const plot = usePlotArea();
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const title = `${row.until ? `${shortDate(row.date)} to ${shortDate(row.until)}` : longDay(row.date)}${row.offset === 0 ? ' (today)' : ''}`;
  const box = 'fc-pop grid gap-[5px] max-w-[280px] p-[10px_13px] rounded-[9px] border text-[13px] text-text-secondary shadow-xl';
  // Another key on the other side of Today: the card pops in again when the pointer crosses over.
  if (row.status === 'forecast') {
    const change = Math.round((row.share - 1) * 100);
    // The card waits at the left of Today, so it never covers the line it talks about (where there is room).
    const back = (row.offset * (plot?.width ?? 0)) / columns;
    const room = (coordinate?.x ?? 0) - back > 330;
    return (
      <div key="ahead" className="transition-transform duration-[220ms] ease-out motion-reduce:transition-none" style={room ? { transform: `translateX(${-back}px)` } : undefined}>
      <div className={`${box} min-w-[210px] border-[#5d71a6]`}>
        <strong className="text-text text-[13.5px] font-semibold">{title}</strong>
        <strong className="text-[17px] leading-[1.25] font-semibold text-[color:var(--fc-line)] tabular-nums">{quantity(row.forecast, item)}</strong>
        {byDay && change !== 0 && <TipLine label="Against the average">{change > 0 ? '+' : '−'}{Math.abs(change)}%</TipLine>}
        {row.high !== undefined && <TipLine label="Usual range">{plainNumber(row.low, item)} – {quantity(row.high, item)}</TipLine>}
        <TipLine label="Stock left after it" tone={row.stock > 0 ? 'text-text' : 'text-danger-text'}>{row.stock > 0 ? `about ${quantity(row.stock, item)}` : 'None'}</TipLine>
      </div>
      </div>
    );
  }
  return (
    <div key="past" className={`${box} min-w-[196px] border-[#5d71a6]`}>
      <strong className="text-text text-[13.5px] font-semibold">{title}</strong>
      {row.status === 'open' && (
        <>
          <TipLine label="Used">{quantity(row.usage, item)}</TipLine>
          {row.counted !== row.usage && <TipLine label={`${row.flagged === 'dip' ? 'Dip' : 'Spike'}, counted as`}>{quantity(row.counted, item)}</TipLine>}
          {predictive && row.past !== null && <TipLine label="Forecast for it">{quantity(row.past, item)}</TipLine>}
          {!predictive && row.avg7 !== null && row.avg7 !== undefined && <TipLine label="7-day average">{quantity(row.avg7, item)}</TipLine>}
        </>
      )}
      {row.status === 'today' && <span>Still running, not counted yet.</span>}
      {row.left && <span className="leading-[1.5]">{LEFT_OUT[row.status]}{row.days > 1 ? `, ${row.days} days` : ''}. {row.status === 'no_records' ? 'Not counted in the estimate.' : row.status === 'no_production' ? 'Only a count or a delivery, so it is not counted in the estimate.' : row.reason}</span>}
    </div>
  );
}

/** A day's use: a blue column with a thin lighter edge inside it. It grows a little while the pointer is on its day. */
function UsageBar({ x, y, width, height, fill, isActive }) {
  if (!(height > 0)) return null;
  const shape = (inset) => {
    const [left, right, top, base] = [x + inset, x + width - inset, y + inset, y + height];
    const r = Math.max(0, Math.min(4, width / 4, height) - inset);
    return `M${left},${base}V${top + r}Q${left},${top} ${left + r},${top}H${right - r}Q${right},${top} ${right},${top + r}V${base}`;
  };
  return (
    <g className={`fc-bar ${isActive ? 'is-on' : ''}`}>
      <path d={`${shape(0)}Z`} fill={fill} />
      {width >= 7 && height >= 4 && <path d={shape(0.9)} fill="none" stroke="#a9bcff" strokeOpacity={0.45} strokeWidth={0.9} />}
    </g>
  );
}

/** A left-out day, or a run of them: a grey striped column as tall as the chart that says why, when there is room. */
function LeftOutColumn({ x, y, width, height, payload, hatch }) {
  if (!payload?.left || !(height > 0)) return null;
  const text = `${LEFT_OUT[payload.status]}${payload.days > 1 ? `, ${payload.days} days` : ''}`;
  const middle = x + width / 2;
  const length = text.length * 6.6 + 14;
  const centre = y + length / 2 + 16; // near the top, where the lines seldom pass
  return (
    <g className="fc-fade">
      <rect x={x} y={y} width={width} height={height} fill={`url(#${hatch})`} />
      {width >= 12 && (
        <g transform={`rotate(-90 ${middle} ${centre})`}>
          <rect x={middle - length / 2} y={centre - 10} width={length} height={20} rx={5} style={{ fill: 'var(--fc-card)' }} />
          <text x={middle} y={centre + 1} textAnchor="middle" dominantBaseline="central" style={{ fill: 'var(--text-secondary)', fontSize: 11.5, fontWeight: 500 }}>{text}</text>
        </g>
      )}
    </g>
  );
}

/**
 * The height of a drawn line at any place between its points: the same monotone curve the chart draws
 * (d3's curveMonotoneX), so the marker stays on the line while it moves. Null where there is no line.
 */
function curveAt(points, x) {
  const at = points.findIndex((p, i) => points[i + 1] && x >= p.x && x <= points[i + 1].x);
  if (at < 0) return points.find((p) => p.x === x)?.y ?? null;
  const [a, b] = [points[at], points[at + 1]];
  if (a.run !== b.run) return a.y + ((b.y - a.y) * (x - a.x)) / (b.x - a.x);
  const near = (i) => (points[i] && points[i].run === a.run ? points[i] : null);
  const [before, after] = [near(at - 1), near(at + 2)];
  const h = b.x - a.x;
  const s = (b.y - a.y) / h;
  const inner = (p, q, r) => {
    const [h0, h1] = [q.x - p.x, r.x - q.x];
    const [s0, s1] = [(q.y - p.y) / h0, (r.y - q.y) / h1];
    return (Math.sign(s0) + Math.sign(s1)) * Math.min(Math.abs(s0), Math.abs(s1), 0.5 * Math.abs((s0 * h1 + s1 * h0) / (h0 + h1))) || 0;
  };
  let t0 = before ? inner(before, a, b) : null;
  let t1 = after ? inner(a, b, after) : null;
  if (t0 === null && t1 === null) { t0 = s; t1 = s; } else if (t0 === null) t0 = (3 * s - t1) / 2; else if (t1 === null) t1 = (3 * s - t0) / 2;
  const t = (x - a.x) / h;
  return (2 * t ** 3 - 3 * t ** 2 + 1) * a.y + (t ** 3 - 2 * t ** 2 + t) * h * t0 + (-2 * t ** 3 + 3 * t ** 2) * b.y + (t ** 3 - t ** 2) * h * t1;
}

/** The round marker of the pointed day. It glides along the line instead of jumping from day to day. */
function GlidingMarker({ rows, top, line, color }) {
  const plot = usePlotArea();
  const active = useIsTooltipActive();
  const label = useActiveTooltipLabel();
  const node = useRef(null);
  const place = useRef(null); // where it is now, in days; null while it is hidden
  const points = useMemo(() => {
    const made = [];
    let run = 0;
    for (const row of rows) { const y = line(row); if (y === null || y === undefined) run += 1; else made.push({ x: row.x, y, run }); }
    return made;
  }, [rows, line]);
  const target = active && label !== undefined ? Number(label) : null;
  const shown = target !== null && points.some((p) => p.x === target);
  useEffect(() => {
    if (!node.current || !plot) return undefined;
    if (!shown) { node.current.style.opacity = 0; place.current = null; return undefined; }
    const draw = (x) => {
      const y = curveAt(points, x);
      if (y === null || !node.current) return;
      node.current.setAttribute('transform', `translate(${plot.x + ((x + 0.5) * plot.width) / rows.length} ${plot.y + plot.height * (1 - y / top)})`);
    };
    node.current.style.opacity = 1;
    if (place.current === null || stillMotion()) { place.current = target; draw(target); return undefined; }
    let frame;
    let last = performance.now();
    const step = (now) => {
      // Covers the same share of what is left in the same time, on any screen: quick at first, then it settles.
      place.current += (target - place.current) * (1 - Math.exp(-(now - last) / 75));
      last = now;
      if (Math.abs(target - place.current) < 0.004) place.current = target;
      draw(place.current);
      if (place.current !== target) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [shown, target, points, plot, rows.length, top]);
  return (
    <ZIndexLayer zIndex={1900}>
      <g ref={node} className="fc-marker" style={{ opacity: 0 }} pointerEvents="none">
        <circle r={8} fill={color} fillOpacity={0.22} />
        <circle r={4} fill={color} />
      </g>
    </ZIndexLayer>
  );
}
const averageLine = (row) => row.avg7_line;
const forecastLine = (row) => row.past_line ?? row.forecast ?? null;

/** The date under every seventh day; the days between have only their small line on the axis. */
function DateTick({ x, y, payload, rows, today, dates }) {
  if (!dates.includes(payload.value)) return null;
  const isToday = payload.value === today;
  return <text x={x} y={y + 12} textAnchor="middle" style={{ ...TICK, ...(isToday ? { fill: 'var(--text)', fontWeight: 600 } : {}) }}>{isToday ? 'Today' : shortDate(rows[payload.value]?.date)}</text>;
}

function Mark({ kind }) {
  const style = {
    bar: { width: 9, height: 9, borderRadius: 2, background: 'var(--fc-bar-mid)' },
    average: { width: 16, height: 2, borderRadius: 2, background: 'var(--fc-avg)' },
    past: { width: 16, height: 2, borderRadius: 2, background: 'var(--fc-line)' },
    ahead: { width: 16, height: 0, borderTop: '2px dashed var(--fc-line)' },
  }[kind];
  return <i aria-hidden="true" className="flex-none" style={style} />;
}
const LegendItem = ({ mark, children }) => <span className="inline-flex items-center gap-[7px]"><Mark kind={mark} />{children}</span>;

/** The dark card around the chart, the same as the chart cards of the dashboards. `note`: shown only when asked for. */
function ChartCard({ title, note, legend, action, foot, children }) {
  const [told, setTold] = useState(false);
  return (
    <figure className="fc m-[16px_0_4px] border border-line rounded-[10px] overflow-hidden bg-[color:var(--fc-card)] shadow-sm">
      <figcaption className="flex flex-wrap items-center justify-between gap-[6px_12px] min-h-[46px] p-[7px_10px_7px_18px] border-b border-line text-[13.5px] font-semibold uppercase text-text">
        <span className="inline-flex items-center gap-[4px]">{title}
          {note && <button type="button" aria-expanded={told} aria-label="About this chart" title="About this chart" onClick={() => setTold(!told)} className={`${TOOL} px-[7px]! ${told ? 'text-text!' : 'text-muted!'}`}><FaCircleInfo aria-hidden="true" className="text-[13px]" /></button>}
        </span>
        {action}
      </figcaption>
      {note && <div className={`fc-step ${told ? 'is-open' : ''}`}><div aria-hidden={!told}><p className="m-0 p-[12px_18px] border-b border-line text-[13px] leading-[1.6] text-text-secondary">{note}</p></div></div>}
      <div className="p-[14px_18px_12px] max-[640px]:px-[10px]!">
        {legend && <div className="flex flex-wrap gap-x-[18px] gap-y-[6px] mb-[10px] text-[12.5px] text-text-secondary">{legend}</div>}
        {children}
      </div>
      {foot && <div className="flex flex-wrap items-center justify-between gap-[6px_18px] min-h-[44px] p-[6px_10px_6px_18px] border-t border-line text-[13px] text-text-secondary">{foot}</div>}
    </figure>
  );
}

/** The two ways to read the forecast. The need, the safety stock and the reorder are the same in both. */
function ModeSwitch({ byDay, onMode }) {
  return (
    <span role="group" aria-label="Forecast line" className="inline-flex flex-none items-center border border-line rounded-[8px] p-[2px]">
      {[[false, 'Average'], [true, 'By weekday']].map(([value, label]) => (
        <button key={label} type="button" aria-pressed={byDay === value} onClick={() => onMode(value)}
          className={`ui-focus min-h-[24px] px-[9px] border-0 rounded-[6px] text-[12.5px] font-medium normal-case cursor-pointer transition-colors ${byDay === value ? 'bg-hover text-text' : 'bg-transparent text-muted hover:text-text'}`}>{label}</button>
      ))}
    </span>
  );
}

// memo: the page re-reads quietly in the background; that must not start the motion again.
const UsageChart = memo(function UsageChart({ detail, predictive, onView, weekly = false, onMode }) {
  const skeleton = useSkeleton();
  const key = useId().replace(/[^a-zA-Z0-9]/g, '');
  const ids = useMemo(() => ({ bar: `fc-bar-${key}`, past: `fc-past-${key}`, average: `fc-average-${key}`, next: `fc-next-${key}`, hatch: `fc-hatch-${key}` }), [key]);
  const item = detail.item;
  const ahead = predictive && item.ready;
  const hasWeek = ahead && Boolean(item.weekday_pattern);
  const byDay = hasWeek && weekly;
  const [summary, setSummary] = useState(false);
  const { rows, values, top } = useMemo(() => {
    const made = chartRows(detail, predictive, byDay);
    const ticks = valueTicks(Math.max(0, ...made.map((r) => Math.max(r.usage ?? 0, (r.forecast ?? 0) * (byDay ? 1.08 : 1), predictive ? r.past ?? 0 : r.avg7 ?? 0))));
    const highest = ticks[ticks.length - 1];
    return { rows: made.map((r) => ({ ...r, gap: r.left ? highest : null })), values: ticks, top: highest };
  }, [detail, predictive, byDay]);
  // The same item in the other view, without looking for it again.
  const swap = onView && (
    <button type="button" className={TOOL} onClick={() => onView(predictive ? 'descriptive' : 'predictive')}>
      {predictive ? 'Usage history' : 'Forecast'}<FaArrowRight aria-hidden="true" className="text-[9.5px]" />
    </button>
  );
  const modes = hasWeek && onMode ? <ModeSwitch byDay={byDay} onMode={onMode} /> : null;
  const title = predictive ? 'Daily usage and forecast' : 'Daily usage';
  if (skeleton) return <ChartCard title={title}><div className="relative h-[366px]"><ChartShape kind="columns" /></div></ChartCard>;
  if (!rows.some((r) => r.status === 'open')) return <EmptyState art="products" label="No *usage* to show yet" detail="The chart starts with the first day this branch uses the item." />;

  const today = rows.find((r) => r.offset === 0)?.x;
  const every = rows.length > 45 || window.innerWidth < 700 ? 14 : 7;
  const dates = rows.filter((r) => r.offset % every === 0 && !r.until).map((r) => r.x);
  const moving = !stillMotion();
  const days = ahead ? summaryDays(detail, byDay) : [];
  const edge = (sign) => days.reduce((best, d) => (!best || (d.need - best.need) * sign > 0 ? d : best), null);
  const figure = (label, value) => <span>{label} <b className="font-semibold text-text tabular-nums">{value}</b></span>;
  // "monotone" passes through every point and never goes above or below its neighbours: smooth, and still exact.
  const line = { type: 'monotone', strokeLinecap: 'round', isAnimationActive: moving, animationEasing: 'ease-out' };
  return (
    <ChartCard title={title} action={<span className="inline-flex flex-wrap items-center gap-[4px]">{modes}{swap}</span>}
      note={!ahead ? null : byDay
        ? 'Each day is the average a day, moved up or down by half of how much that weekday usually differs. A full week adds up to the same need, so the suggested reorder does not change.'
        : 'The forecast ahead is the expected average a day, so it stays level. Estimates come from past usage. They support decisions and are not guarantees.'}
      foot={days.length > 0 && (
        <>
          <span className="flex flex-wrap gap-x-[18px] gap-y-[2px]">
            {figure(`Next ${days.length} days`, brief(summaryTotal(days, item), item))}
            {byDay ? <>{figure(`Highest, ${longDay(edge(1).date)}`, brief(edge(1).need, item))}{figure(`Lowest, ${longDay(edge(-1).date)}`, brief(edge(-1).need, item))}</> : figure('A day', brief(item.daily_rate, item))}
          </span>
          <button type="button" className={`${TOOL} border! border-line!`} onClick={() => setSummary(true)}>View summary</button>
        </>
      )}
      legend={(
      <>
        <LegendItem mark="bar">Actual usage</LegendItem>
        {!predictive && <LegendItem mark="average">7-day average</LegendItem>}
        {ahead && (
          <>
            <LegendItem mark="past">Past forecast</LegendItem>
            <LegendItem mark="ahead">Forecast ahead</LegendItem>
          </>
        )}
      </>
    )}>
      <div className="h-[340px]" role="img" aria-label={`Daily usage of ${item.name} in ${item.unit}${ahead ? `, with a forecast of ${quantity(item.daily_rate, item)} a day` : ''}`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 12, right: 22, bottom: 0, left: 0 }} barCategoryGap="21%">
            <defs>
              <linearGradient id={ids.bar} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--fc-bar)" /><stop offset="58%" stopColor="var(--fc-bar-mid)" /><stop offset="100%" stopColor="var(--fc-bar-2)" /></linearGradient>
              {[[ids.past, 'var(--fc-line)'], [ids.average, 'var(--fc-avg)'], [ids.next, 'var(--fc-line)']].map(([id, color]) => (
                <linearGradient key={id} id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity=".5" /><stop offset="55%" stopColor={color} stopOpacity=".16" /><stop offset="100%" stopColor={color} stopOpacity="0" /></linearGradient>
              ))}
              <pattern id={ids.hatch} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="7" height="7" style={{ fill: 'var(--surface-strong)', fillOpacity: 0.45 }} />
                <line x1="0" y1="0" x2="0" y2="7" strokeWidth="2.5" style={{ stroke: 'var(--muted)', strokeOpacity: 0.55 }} />
              </pattern>
            </defs>
            <CartesianGrid stroke="rgba(143, 154, 178, .18)" vertical={false} />
            <XAxis dataKey="x" ticks={rows.map((r) => r.x)} interval={0} tick={<DateTick rows={rows} today={today} dates={dates} />} axisLine={{ stroke: 'var(--border-strong)' }} tickLine={{ stroke: 'var(--border-strong)', strokeWidth: 1 }} tickSize={5} height={32} />
            <YAxis ticks={values} domain={[0, top]} tick={TICK} tickFormatter={(v) => `${formatNumber(v, 3)}${v === top ? ` ${item.unit}` : ''}`} width={58} axisLine={false} tickLine={false} />
            <Tooltip content={<DayTooltip item={item} predictive={predictive} byDay={byDay} columns={rows.length} />} cursor={{ fill: 'var(--hover)', stroke: 'var(--border-strong)' }} position={{ y: 4 }} offset={18} reverseDirection={{ x: window.innerWidth >= 700 }} isAnimationActive={moving} animationDuration={220} animationEasing="ease-out" wrapperStyle={{ zIndex: 5 }} />
            {ahead && <ReferenceArea x1={today} x2={rows.length - 1} fill="var(--fc-line)" fillOpacity={0.05} stroke="none" />}
            <Bar dataKey="gap" stackId="day" shape={<LeftOutColumn hatch={ids.hatch} />} isAnimationActive={false} />
            <Bar dataKey="usage" stackId="day" fill={`url(#${ids.bar})`} shape={<UsageBar />} activeBar={<UsageBar />} maxBarSize={34} isAnimationActive={moving} animationDuration={700} animationEasing="ease-out" />
            {today !== undefined && <ReferenceLine x={today} stroke="var(--text-secondary)" strokeOpacity={0.7} strokeDasharray="3 4" />}
            {/* The soft fill under each line, from its colour to nothing. */}
            {!predictive && <Area {...line} dataKey="avg7_line" stroke="none" fill={`url(#${ids.average})`} activeDot={false} tooltipType="none" animationBegin={250} animationDuration={1100} />}
            {ahead && <Area {...line} dataKey="past_line" stroke="none" fill={`url(#${ids.past})`} activeDot={false} tooltipType="none" animationBegin={250} animationDuration={900} />}
            {byDay && <Area {...line} dataKey="forecast" stroke="none" fill={`url(#${ids.next})`} activeDot={false} tooltipType="none" isAnimationActive={false} className="fc-ahead" />}
            {!predictive && <Line {...line} dataKey="avg7_line" stroke="var(--fc-avg)" strokeWidth={1.75} dot={false} activeDot={false} animationBegin={250} animationDuration={1100} />}
            {ahead && <Line {...line} dataKey="past_line" stroke="var(--fc-line)" strokeWidth={1.75} dot={false} activeDot={false} animationBegin={250} animationDuration={900} />}
            {ahead && <Line {...line} dataKey="forecast" stroke="var(--fc-line)" strokeWidth={1.75} strokeDasharray="6 5" dot={false} activeDot={false} isAnimationActive={false} className="fc-ahead" />}
            {(ahead || !predictive) && <GlidingMarker rows={rows} top={top} line={predictive ? forecastLine : averageLine} color={predictive ? 'var(--fc-line)' : 'var(--fc-avg)'} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {summary && <ForecastSummary detail={detail} byDay={byDay} modeSwitch={modes} onClose={() => setSummary(false)} />}
    </ChartCard>
  );
});

export default UsageChart;
