// The chart of one raw material: what was used each day, the forecast ahead, and the days left out.
// It only draws what the API sends (GET /estimated-requirement/detail); nothing is estimated here.
// Colours and the hover and pop-in motion: ".fc-" in src/tailwind.css.
import React, { memo, useEffect, useId, useMemo, useRef } from 'react';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, useActiveTooltipLabel, useIsTooltipActive, usePlotArea, XAxis, YAxis, ZIndexLayer } from 'recharts';
import { formatNumber } from '../../lib/format';
import { useSkeleton } from '../../lib/skeletonContext';
import { EmptyState } from '../ApiUi';
import ChartShape from '../dashboard/ChartShapes';
import { FaArrowRight } from 'react-icons/fa6';
import { addDays, longDay, plainNumber, quantity, shortDate, stillMotion, weekdayName } from './format';

const LEFT_OUT = { closed: 'Closed', excluded: 'Week excluded', no_records: 'No records', no_production: 'No production' };
/** More left-out days in a row than this share one column, so a long gap never fills the chart. */
const LONG_GAP = 3;
const TICK = { fill: 'var(--text-secondary)', fontSize: 13.5, fontWeight: 600 };
const AXIS_TITLE = { fill: 'var(--muted)', fontSize: 12.5, fontWeight: 600 };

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
  return <span className="flex justify-between gap-[22px]"><span>{label}</span><b className={`font-[650] tabular-nums ${tone}`}>{children}</b></span>;
}

function DayTooltip({ active, payload, coordinate, item, predictive, byDay, columns }) {
  const plot = usePlotArea();
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const title = `${row.until ? `${shortDate(row.date)} to ${shortDate(row.until)}` : longDay(row.date)}${row.offset === 0 ? ' (today)' : ''}`;
  const box = 'fc-pop grid gap-[5px] max-w-[280px] p-[11px_14px] rounded-[11px] border text-[13.5px] text-text-secondary shadow-xl';
  // Another key on the other side of Today: the card pops in again when the pointer crosses over.
  if (row.status === 'forecast') {
    const change = Math.round((row.share - 1) * 100);
    // The card waits at the left of Today, so it never covers the line it talks about (where there is room).
    const back = (row.offset * (plot?.width ?? 0)) / columns;
    const room = (coordinate?.x ?? 0) - back > 330;
    return (
      <div key="ahead" className="transition-transform duration-[220ms] ease-out motion-reduce:transition-none" style={room ? { transform: `translateX(${-back}px)` } : undefined}>
      <div className={`${box} min-w-[248px] border-[color:var(--fc-line)]`}>
        <span className="text-[13.5px] font-[600] text-text">{title}</span>
        <strong className="text-[21px] leading-[1.2] font-[700] text-[color:var(--fc-line)] tabular-nums">{quantity(row.forecast, item)}</strong>
        <span className="text-[13px]">{!byDay ? 'expected use, the average a day' : change === 0 ? `expected on a ${weekdayName(row.date)}, about the average` : <>expected on a {weekdayName(row.date)}, <b className="text-text">{Math.abs(change)}% {change > 0 ? 'more' : 'less'}</b> than average</>}</span>
        <span aria-hidden="true" className="h-px my-[3px] bg-line" />
        {byDay && <TipLine label="Average a day">{quantity(row.average, item)}</TipLine>}
        {row.high !== undefined && <TipLine label="Usual range">{plainNumber(row.low, item)} – {quantity(row.high, item)}</TipLine>}
        <TipLine label="Stock left after it" tone={row.stock > 0 ? 'text-text' : 'text-danger-text'}>{row.stock > 0 ? `about ${quantity(row.stock, item)}` : 'None'}</TipLine>
      </div>
      </div>
    );
  }
  return (
    <div key="past" className={`${box} min-w-[196px] border-[#5d71a6]`}>
      <strong className="text-text text-[14px]">{title}</strong>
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

/** A day's use. It grows a little while the pointer is on its day; its value stays in the card. */
function UsageBar({ x, y, width, height, fill, isActive }) {
  if (!(height > 0)) return null;
  const r = Math.min(5, width / 2, height);
  return <path className={`fc-bar ${isActive ? 'is-on' : ''}`} fill={fill} d={`M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + height}Z`} />;
}

/** A left-out day, or a run of them: a grey striped column as tall as the chart that says why, when there is room. */
function LeftOutColumn({ x, y, width, height, payload, hatch }) {
  if (!payload?.left || !(height > 0)) return null;
  const text = `${LEFT_OUT[payload.status]}${payload.days > 1 ? `, ${payload.days} days` : ''}`;
  const middle = x + width / 2;
  const length = text.length * 7.4 + 18;
  const centre = y + length / 2 + 16; // near the top, where the lines seldom pass
  return (
    <g className="fc-fade">
      <rect x={x} y={y} width={width} height={height} fill={`url(#${hatch})`} />
      {width >= 15 && (
        <g transform={`rotate(-90 ${middle} ${centre})`}>
          <rect x={middle - length / 2} y={centre - 10} width={length} height={20} rx={5} style={{ fill: 'var(--fc-card)' }} />
          <text x={middle} y={centre + 1} textAnchor="middle" dominantBaseline="central" style={{ fill: 'var(--text-secondary)', fontSize: 12.5, fontWeight: 600 }}>{text}</text>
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
        <circle r={13} fill={color} fillOpacity={0.24} />
        <circle r={6.5} fill={color} />
      </g>
    </ZIndexLayer>
  );
}
const averageLine = (row) => row.avg7_line;
const forecastLine = (row) => row.past_line ?? row.forecast ?? null;

/** Says which of the next seven days needs the most and which the least, right on the line. */
function PeakLabel({ viewBox, text, above }) {
  const plot = usePlotArea();
  if (!viewBox || !plot) return null;
  // Kept inside the chart: never over the dates below it or past its right edge.
  const x = Math.min(viewBox.x, plot.x + plot.width - 30);
  const y = above ? Math.max(viewBox.y - 12, plot.y + 12) : Math.min(viewBox.y + 20, plot.y + plot.height - 9);
  return <text className="fc-ahead" x={x} y={y} textAnchor="middle" style={{ fill: 'var(--fc-line)', fontSize: 13, fontWeight: 700 }}>{text}</text>;
}

/** Under each day its weekday, and under every seventh its date: the line goes by the day of the week, so the axis says it. */
function DateTick({ x, y, payload, rows, today, dates }) {
  const plot = usePlotArea();
  const row = rows[payload.value];
  if (!row || !plot) return null;
  const room = plot.width / rows.length;
  const isToday = payload.value === today;
  const day = weekdayName(row.date);
  const strong = isToday ? { fill: 'var(--text)', fontWeight: 750 } : {};
  return (
    <g>
      {room >= 13 && !row.until && <text x={x} y={y + 13} textAnchor="middle" style={{ ...TICK, fill: 'var(--muted)', fontSize: 11.5, ...strong }}>{day.slice(0, room >= 27 ? 3 : room >= 18 ? 2 : 1)}</text>}
      {dates.includes(payload.value) && <text x={x} y={y + 32} textAnchor="middle" style={{ ...TICK, ...strong }}>{isToday ? 'Today' : shortDate(row.date)}</text>}
    </g>
  );
}

function Mark({ kind }) {
  const style = {
    bar: { width: 12, height: 12, borderRadius: 3, background: 'linear-gradient(var(--fc-bar), var(--fc-bar-2))' },
    average: { width: 22, height: 3, borderRadius: 2, background: 'var(--fc-avg)' },
    past: { width: 22, height: 3, borderRadius: 2, background: 'var(--fc-line)' },
    ahead: { width: 24, height: 0, borderTop: '3px dashed var(--fc-line)' },
    left: { width: 14, height: 12, borderRadius: 3, background: 'repeating-linear-gradient(135deg, color-mix(in srgb, var(--muted) 62%, transparent) 0 2px, color-mix(in srgb, var(--muted) 20%, transparent) 2px 5px)' },
  }[kind];
  return <i aria-hidden="true" className="flex-none" style={style} />;
}
const LegendItem = ({ mark, children }) => <span className="inline-flex items-center gap-[8px]"><Mark kind={mark} />{children}</span>;

/** The dark card around the chart, the same as the chart cards of the dashboards. */
function ChartCard({ title, legend, action, children }) {
  return (
    <figure className="fc m-[16px_0_4px] border border-line rounded-[10px] overflow-hidden bg-[color:var(--fc-card)] shadow-sm">
      <figcaption className="flex flex-wrap items-center justify-between gap-[6px_12px] min-h-[52px] p-[8px_10px_8px_18px] border-b border-line text-[15.5px] font-[700] uppercase text-text">
        {title}{action}
      </figcaption>
      <div className="p-[14px_18px_16px] max-[640px]:px-[10px]!">
        {legend && <div className="flex flex-wrap gap-x-[22px] gap-y-[8px] mb-[12px] text-[14px] font-[550] text-text">{legend}</div>}
        {children}
      </div>
    </figure>
  );
}

/** The two ways to read the forecast. The need, the safety stock and the reorder are the same in both. */
function ModeSwitch({ byDay, onMode }) {
  return (
    <span role="group" aria-label="Forecast line" className="inline-flex flex-none border border-line rounded-[9px] overflow-hidden normal-case">
      {[[false, 'Average a day'], [true, 'By day of the week']].map(([value, label]) => (
        <button key={label} type="button" aria-pressed={byDay === value} onClick={() => onMode(value)}
          className={`ui-focus min-h-[34px] px-[12px] border-0 text-[13px] font-[600] cursor-pointer transition-colors ${byDay === value ? 'bg-hover text-text' : 'bg-transparent text-muted hover:text-text'}`}>{label}</button>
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
  const { rows, values, top } = useMemo(() => {
    const made = chartRows(detail, predictive, byDay);
    const ticks = valueTicks(Math.max(0, ...made.map((r) => Math.max(r.usage ?? 0, (r.forecast ?? 0) * (byDay ? 1.08 : 1), predictive ? r.past ?? 0 : r.avg7 ?? 0))));
    const highest = ticks[ticks.length - 1];
    return { rows: made.map((r) => ({ ...r, gap: r.left ? highest : null })), values: ticks, top: highest };
  }, [detail, predictive, byDay]);
  // The same item in the other view, without looking for it again.
  const swap = onView && (
    <button type="button" className="ui-btn ui-btn-sm ui-btn-tertiary flex-none normal-case" onClick={() => onView(predictive ? 'descriptive' : 'predictive')}>
      {predictive ? 'Usage history' : 'Forecast'}<FaArrowRight aria-hidden="true" className="text-[11px]" />
    </button>
  );
  const title = `${predictive ? 'Daily usage and forecast' : 'Daily usage'}, in ${item.unit}`;
  if (skeleton) return <ChartCard title={title}><div className="relative h-[394px]"><ChartShape kind="columns" /></div></ChartCard>;
  if (!rows.some((r) => r.status === 'open')) return <EmptyState art="products" label="No *usage* to show yet" detail="The chart starts with the first day this branch uses the item." />;

  const today = rows.find((r) => r.offset === 0)?.x;
  const every = rows.length > 45 || window.innerWidth < 700 ? 14 : 7;
  const dates = rows.filter((r) => r.offset % every === 0 && !r.until).map((r) => r.x);
  const reasons = [...new Set(rows.filter((r) => r.left).map((r) => LEFT_OUT[r.status].toLowerCase()))];
  const moving = !stillMotion();
  const week = rows.filter((r) => r.status === 'forecast' && r.offset > 0 && r.offset <= 7);
  const by = (sign) => week.reduce((best, r) => (!best || (r.share - best.share) * sign > 0 ? r : best), null);
  const peaks = !byDay || window.innerWidth < 700 ? [] : [[by(1), true], [by(-1), false]].filter(([r]) => r && Math.abs(r.share - 1) >= 0.03);
  const percent = (share) => `${share > 1 ? '+' : '−'}${Math.abs(Math.round((share - 1) * 100))}%`;
  // "monotone" passes through every point and never goes above or below its neighbours: smooth, and still exact.
  const line = { type: 'monotone', strokeLinecap: 'round', isAnimationActive: moving, animationEasing: 'ease-out' };
  return (
    <ChartCard title={title} action={<span className="flex flex-wrap items-center justify-end gap-[8px]">{hasWeek && onMode && <ModeSwitch byDay={byDay} onMode={onMode} />}{swap}</span>} legend={(
      <>
        <LegendItem mark="bar">Actual usage</LegendItem>
        {!predictive && <LegendItem mark="average">7-day average</LegendItem>}
        {ahead && (
          <>
            <LegendItem mark="past">Past forecast</LegendItem>
            <LegendItem mark="ahead">{byDay ? 'Forecast ahead, by day of the week' : `Forecast ahead: ${quantity(item.daily_rate, item)} a day`}</LegendItem>
          </>
        )}
        {reasons.length > 0 && <LegendItem mark="left">Left out: {reasons.join(', ')}</LegendItem>}
      </>
    )}>
      <div className="h-[360px]" role="img" aria-label={`Daily usage of ${item.name} in ${item.unit}${ahead ? `, with a forecast of ${quantity(item.daily_rate, item)} a day` : ''}`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 10, right: 22, bottom: 4, left: 0 }} barCategoryGap="18%">
            <defs>
              <linearGradient id={ids.bar} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--fc-bar)" /><stop offset="100%" stopColor="var(--fc-bar-2)" stopOpacity=".75" /></linearGradient>
              {[[ids.past, 'var(--fc-line)'], [ids.average, 'var(--fc-avg)'], [ids.next, 'var(--fc-line)']].map(([id, color]) => (
                <linearGradient key={id} id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor={color} stopOpacity=".5" /><stop offset="55%" stopColor={color} stopOpacity=".16" /><stop offset="100%" stopColor={color} stopOpacity="0" /></linearGradient>
              ))}
              <pattern id={ids.hatch} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                <rect width="7" height="7" style={{ fill: 'var(--surface-strong)', fillOpacity: 0.45 }} />
                <line x1="0" y1="0" x2="0" y2="7" strokeWidth="2.5" style={{ stroke: 'var(--muted)', strokeOpacity: 0.55 }} />
              </pattern>
            </defs>
            <CartesianGrid stroke="rgba(143, 154, 178, .18)" vertical={false} />
            <XAxis dataKey="x" ticks={rows.map((r) => r.x)} interval={0} tick={<DateTick rows={rows} today={today} dates={dates} />} axisLine={{ stroke: 'var(--border-strong)' }} tickLine={false} height={60} label={{ value: 'Day', position: 'insideBottom', offset: 2, style: AXIS_TITLE }} />
            <YAxis ticks={values} domain={[0, top]} tick={TICK} tickFormatter={(v) => formatNumber(v, 3)} width={70} axisLine={false} tickLine={false} label={{ value: `Used per day (${item.unit})`, angle: -90, position: 'insideLeft', offset: 8, style: { ...AXIS_TITLE, textAnchor: 'middle' } }} />
            <Tooltip content={<DayTooltip item={item} predictive={predictive} byDay={byDay} columns={rows.length} />} cursor={{ fill: 'var(--hover)', stroke: 'var(--border-strong)' }} position={{ y: 4 }} offset={18} reverseDirection={{ x: window.innerWidth >= 700 }} isAnimationActive={moving} animationDuration={220} animationEasing="ease-out" wrapperStyle={{ zIndex: 5 }} />
            {ahead && <ReferenceArea x1={today} x2={rows.length - 1} fill="var(--fc-line)" fillOpacity={0.05} stroke="none" />}
            <Bar dataKey="gap" stackId="day" shape={<LeftOutColumn hatch={ids.hatch} />} isAnimationActive={false} />
            <Bar dataKey="usage" stackId="day" fill={`url(#${ids.bar})`} shape={<UsageBar />} activeBar={<UsageBar />} maxBarSize={34} isAnimationActive={moving} animationDuration={700} animationEasing="ease-out" />
            {today !== undefined && <ReferenceLine x={today} stroke="var(--text-secondary)" strokeOpacity={0.7} strokeDasharray="3 4" />}
            {/* The soft fill under each line, from its colour to nothing. */}
            {!predictive && <Area {...line} dataKey="avg7_line" stroke="none" fill={`url(#${ids.average})`} activeDot={false} tooltipType="none" zIndex={350} animationBegin={250} animationDuration={1100} />}
            {ahead && <Area {...line} dataKey="past_line" stroke="none" fill={`url(#${ids.past})`} activeDot={false} tooltipType="none" zIndex={350} animationBegin={250} animationDuration={900} />}
            {byDay && <Area {...line} dataKey="forecast" stroke="none" fill={`url(#${ids.next})`} activeDot={false} tooltipType="none" isAnimationActive={false} className="fc-ahead" />}
            {!predictive && <Line {...line} dataKey="avg7_line" stroke="var(--fc-avg)" strokeWidth={3} dot={false} activeDot={false} animationBegin={250} animationDuration={1100} />}
            {ahead && <Line {...line} dataKey="past_line" stroke="var(--fc-line)" strokeWidth={3} dot={false} activeDot={false} animationBegin={250} animationDuration={900} />}
            {ahead && <Line {...line} dataKey="forecast" stroke="var(--fc-line)" strokeWidth={3.5} strokeDasharray="10 8" dot={false} activeDot={false} isAnimationActive={false} className="fc-ahead" />}
            {peaks.map(([r, above]) => <ReferenceDot key={above ? 'most' : 'least'} x={r.x} y={r.forecast} r={0} ifOverflow="visible" label={<PeakLabel above={above} text={`${longDay(r.date).slice(0, 3)} ${percent(r.share)}`} />} />)}
            {(ahead || !predictive) && <GlidingMarker rows={rows} top={top} line={predictive ? forecastLine : averageLine} color={predictive ? 'var(--fc-line)' : 'var(--fc-avg)'} />}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {ahead && <p className="m-[10px_0_0] text-text-secondary text-[14px] leading-[1.6]">{byDay
        ? 'Each day is the average a day, moved up or down by half of how much that day of the week usually differs. A full week adds up to the same need, so the suggested reorder does not change.'
        : 'The forecast ahead is the expected average a day, so it stays level.'}</p>}
    </ChartCard>
  );
});

export default UsageChart;
