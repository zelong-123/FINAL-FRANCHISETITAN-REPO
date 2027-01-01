// The chart of one raw material: what was used each day, the forecast ahead, and the days left out.
// It only draws what the API sends (GET /estimated-requirement/detail); nothing is estimated here.
// Colours and the hover and pop-in motion: ".fc-" in src/tailwind.css.
import React, { memo, useId, useMemo } from 'react';
import { Area, Bar, CartesianGrid, ComposedChart, Line, ReferenceArea, ReferenceDot, ReferenceLine, ResponsiveContainer, Tooltip, usePlotArea, XAxis, YAxis } from 'recharts';
import { formatNumber } from '../../lib/format';
import { useSkeleton } from '../../lib/skeletonContext';
import { EmptyState } from '../ApiUi';
import ChartShape from '../dashboard/ChartShapes';
import { addDays, longDay, plainNumber, quantity, shortDate, stillMotion, weekdayName } from './format';

const LEFT_OUT = { closed: 'Closed', excluded: 'Week excluded', no_records: 'No records' };
/** More left-out days in a row than this share one column, so a long gap never fills the chart. */
const LONG_GAP = 3;
const TICK = { fill: 'var(--text-secondary)', fontSize: 13.5, fontWeight: 600 };

/** One row per column: a day, or a whole run of left-out days. Days before the item's first open day are not drawn. */
function chartRows(detail, predictive) {
  const item = detail?.item;
  if (!item) return [];
  const days = item.days || [];
  const first = days.findIndex((d) => d.status === 'open' || d.status in LEFT_OUT);
  const rows = [];
  for (let i = Math.max(0, first); first >= 0 && i < days.length; i += 1) {
    const d = days[i];
    if (!(d.status in LEFT_OUT)) {
      const open = d.status === 'open';
      rows.push({ offset: d.offset, date: d.date, status: d.status, usage: open ? d.usage : null, counted: open ? d.adjusted_usage ?? d.usage : null, flagged: d.flagged, avg7: d.avg7, past: d.past_forecast ?? null });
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
      const need = point.day_need ?? point.rate;
      stock -= need;
      rows.push({
        offset: point.offset, date: addDays(detail.today, point.offset), status: 'forecast', forecast: point.rate,
        // Today's forecast is also the last one-day-ahead forecast, so the two lines meet.
        past: point.offset === 0 ? point.rate : null,
        // The band: higher and wider on the weekdays that usually need more, lower and narrower on the others.
        need, share: point.day_share ?? 1, range: [point.day_low ?? point.rate, point.day_high ?? point.rate], stock,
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

function DayTooltip({ active, payload, coordinate, item, predictive, columns }) {
  const plot = usePlotArea();
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  const title = `${row.until ? `${shortDate(row.date)} to ${shortDate(row.until)}` : longDay(row.date)}${row.offset === 0 ? ' (today)' : ''}`;
  const box = 'fc-pop grid gap-[5px] max-w-[280px] p-[11px_14px] rounded-[11px] border text-[13.5px] text-text-secondary shadow-xl';
  // Another key on the other side of Today: the card pops in again when the pointer crosses over.
  if (row.status === 'forecast') {
    const change = Math.round((row.share - 1) * 100);
    // The card waits at the left of Today, so it never covers the band it talks about (where there is room).
    const back = (row.offset * (plot?.width ?? 0)) / columns;
    const room = (coordinate?.x ?? 0) - back > 330;
    return (
      <div key="ahead" className="transition-transform duration-[220ms] ease-out motion-reduce:transition-none" style={room ? { transform: `translateX(${-back}px)` } : undefined}>
      <div className={`${box} min-w-[248px] border-[color:var(--fc-line)]`}>
        <span className="text-[13.5px] font-[600] text-text">{title}</span>
        <strong className="text-[21px] leading-[1.2] font-[700] text-[color:var(--fc-line)] tabular-nums">{quantity(row.need, item)}</strong>
        <span className="text-[13px]">{change === 0 ? 'About the daily average' : <>usual need on a {weekdayName(row.date)}, <b className="text-text">{Math.abs(change)}% {change > 0 ? 'more' : 'less'}</b> than average</>}</span>
        <span aria-hidden="true" className="h-px my-[3px] bg-line" />
        <TipLine label="Average a day">{quantity(row.forecast, item)}</TipLine>
        <TipLine label="Usual range">{plainNumber(row.range[0], item)} – {quantity(row.range[1], item)}</TipLine>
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
      {row.left && <span className="leading-[1.5]">{LEFT_OUT[row.status]}{row.days > 1 ? `, ${row.days} days` : ''}. {row.status === 'no_records' ? 'Not counted in the estimate.' : row.reason}</span>}
    </div>
  );
}

/** A day's use. It grows a little while the pointer is on its day; its value stays in the card. */
function UsageBar({ x, y, width, height, fill, isActive }) {
  if (!(height > 0)) return null;
  const r = Math.min(5, width / 2, height);
  return <path className={`fc-bar ${isActive ? 'is-on' : ''}`} fill={fill} d={`M${x},${y + height}V${y + r}Q${x},${y} ${x + r},${y}H${x + width - r}Q${x + width},${y} ${x + width},${y + r}V${y + height}Z`} />;
}

/** A left-out day, or a run of them: a striped column as tall as the chart that says why, when there is room. */
function LeftOutColumn({ x, y, width, height, payload, ids }) {
  if (!payload?.left || !(height > 0)) return null;
  const missing = payload.status === 'no_records';
  const color = missing ? 'var(--fc-missing)' : 'var(--fc-closed)';
  const text = `${LEFT_OUT[payload.status]}${payload.days > 1 ? `, ${payload.days} days` : ''}`;
  const wide = width * 1.18;
  const left = x - (wide - width) / 2;
  const middle = x + width / 2;
  const length = text.length * 7.6 + 22;
  return (
    <g className="fc-fade">
      <rect x={left} y={y} width={wide} height={height} rx={5} fill={`url(#${missing ? ids.missing : ids.closed})`} style={{ stroke: color, strokeOpacity: 0.55 }} />
      {wide >= 18 && (
        <g transform={`rotate(-90 ${middle} ${y + height / 2})`}>
          <rect x={middle - length / 2} y={y + height / 2 - 11} width={length} height={22} rx={6} style={{ fill: 'var(--panel)', stroke: color, strokeOpacity: 0.55 }} />
          <text x={middle} y={y + height / 2 + 1} textAnchor="middle" dominantBaseline="central" style={{ fill: color, fontSize: 13, fontWeight: 700 }}>{text}</text>
        </g>
      )}
    </g>
  );
}

/** Says which of the next seven days needs the most and which the least, right on the band. */
function PeakLabel({ viewBox, text, above }) {
  if (!viewBox) return null;
  return <text className="fc-ahead" x={viewBox.x} y={viewBox.y + (above ? -12 : 20)} textAnchor="middle" style={{ fill: 'var(--fc-line)', fontSize: 13, fontWeight: 700 }}>{text}</text>;
}

const DateTick = ({ x, y, payload, rows, today }) => {
  const isToday = payload.value === today;
  return <text x={x} y={y + 14} textAnchor="middle" style={{ ...TICK, ...(isToday ? { fill: 'var(--text)', fontWeight: 750 } : {}) }}>{isToday ? 'Today' : shortDate(rows[payload.value]?.date)}</text>;
};

function Mark({ kind }) {
  const style = {
    bar: { width: 12, height: 12, borderRadius: 3, background: 'linear-gradient(var(--fc-bar), var(--fc-bar-2))' },
    average: { width: 22, height: 3, borderRadius: 2, background: 'var(--fc-avg)' },
    past: { width: 22, height: 3, borderRadius: 2, background: 'var(--fc-line)' },
    ahead: { width: 24, height: 0, borderTop: '3px dashed var(--fc-line)' },
    range: { width: 14, height: 12, borderRadius: 3, background: 'var(--fc-line)', opacity: 0.35 },
    missing: { width: 12, height: 12, borderRadius: 3, background: 'var(--fc-missing)' },
    closed: { width: 12, height: 12, borderRadius: 3, background: 'var(--fc-closed)' },
  }[kind];
  return <i aria-hidden="true" className="flex-none" style={style} />;
}
const LegendItem = ({ mark, children }) => <span className="inline-flex items-center gap-[8px]"><Mark kind={mark} />{children}</span>;

// memo: the page re-reads quietly in the background; that must not start the motion again.
const UsageChart = memo(function UsageChart({ detail, predictive }) {
  const skeleton = useSkeleton();
  const key = useId().replace(/[^a-zA-Z0-9]/g, '');
  const ids = useMemo(() => ({ bar: `fc-bar-${key}`, range: `fc-range-${key}`, missing: `fc-missing-${key}`, closed: `fc-closed-${key}` }), [key]);
  const item = detail.item;
  const ahead = predictive && item.ready;
  const { rows, values, top } = useMemo(() => {
    const made = chartRows(detail, predictive);
    const ticks = valueTicks(Math.max(0, ...made.map((r) => Math.max(r.usage ?? 0, r.forecast ?? 0, (r.range?.[1] ?? 0) * 1.08, predictive ? r.past ?? 0 : r.avg7 ?? 0))));
    const highest = ticks[ticks.length - 1];
    return { rows: made.map((r) => ({ ...r, gap: r.left ? highest : null })), values: ticks, top: highest };
  }, [detail, predictive]);
  if (skeleton) return <div className="relative h-[340px] m-[10px_0_4px]"><ChartShape kind="columns" /></div>;
  if (!rows.some((r) => r.status === 'open')) return <EmptyState art="products" label="No *usage* to show yet" detail="The chart starts with the first day this branch uses the item." />;

  const today = rows.find((r) => r.offset === 0)?.x;
  const every = rows.length > 45 || window.innerWidth < 700 ? 14 : 7;
  const dates = rows.filter((r) => r.offset % every === 0 && !r.until).map((r) => r.x);
  const has = (status) => rows.some((r) => r.status === status);
  const moving = !stillMotion();
  const banded = rows.some((r) => r.range && r.range[1] > r.range[0]);
  const week = rows.filter((r) => r.status === 'forecast' && r.offset > 0 && r.offset <= 7);
  const by = (sign) => week.reduce((best, r) => (!best || (r.share - best.share) * sign > 0 ? r : best), null);
  const peaks = window.innerWidth < 700 ? [] : [[by(1), true], [by(-1), false]].filter(([r]) => r && Math.abs(r.share - 1) >= 0.05);
  const percent = (share) => `${share > 1 ? '+' : '−'}${Math.abs(Math.round((share - 1) * 100))}%`;
  // "monotone" passes through every point and never goes above or below its neighbours: smooth, and still exact.
  const line = { type: 'monotone', strokeLinecap: 'round', isAnimationActive: moving, animationEasing: 'ease-out' };
  const dot = (color, r) => ({ r, fill: color, stroke: 'var(--panel)', strokeWidth: 2.5 });
  return (
    <figure className="fc m-[16px_0_4px]">
      <figcaption className="flex flex-wrap gap-x-[22px] gap-y-[8px] mb-[10px] text-[14px] font-[550] text-text">
        <LegendItem mark="bar">Actual usage</LegendItem>
        {!predictive && <LegendItem mark="average">7-day average</LegendItem>}
        {ahead && (
          <>
            <LegendItem mark="past">Past forecast</LegendItem>
            <LegendItem mark="ahead">Forecast ahead: {quantity(item.daily_rate, item)} a day</LegendItem>
            {banded && <LegendItem mark="range">Usual need by day of the week</LegendItem>}
          </>
        )}
        {has('closed') && <LegendItem mark="closed">Closed</LegendItem>}
        {has('excluded') && <LegendItem mark="closed">Week excluded</LegendItem>}
        {has('no_records') && <LegendItem mark="missing">No records</LegendItem>}
      </figcaption>
      <div className="h-[340px]" role="img" aria-label={`Daily usage of ${item.name} in ${item.unit}${ahead ? `, with a forecast of ${quantity(item.daily_rate, item)} a day` : ''}`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={rows} margin={{ top: 10, right: 22, bottom: 4, left: 0 }} barCategoryGap="18%">
            <defs>
              <linearGradient id={ids.bar} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--fc-bar)" /><stop offset="100%" stopColor="var(--fc-bar-2)" stopOpacity=".55" /></linearGradient>
              <linearGradient id={ids.range} x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stopColor="var(--fc-line)" stopOpacity=".34" /><stop offset="50%" stopColor="var(--fc-line)" stopOpacity=".14" /><stop offset="100%" stopColor="var(--fc-line)" stopOpacity=".34" /></linearGradient>
              {[['missing', 'var(--fc-missing)'], ['closed', 'var(--fc-closed)']].map(([kind, color]) => (
                <pattern key={kind} id={ids[kind]} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                  <rect width="8" height="8" style={{ fill: color, fillOpacity: 0.12 }} /><rect width="3" height="8" style={{ fill: color, fillOpacity: 0.3 }} />
                </pattern>
              ))}
            </defs>
            <CartesianGrid stroke="var(--border)" vertical={false} />
            <XAxis dataKey="x" ticks={dates} interval={0} tick={<DateTick rows={rows} today={today} />} axisLine={{ stroke: 'var(--border-strong)' }} tickLine={false} height={34} />
            <YAxis ticks={values} domain={[0, top]} tick={TICK} tickFormatter={(v) => formatNumber(v, 3)} width={56} axisLine={false} tickLine={false} />
            <Tooltip content={<DayTooltip item={item} predictive={predictive} columns={rows.length} />} cursor={{ fill: 'var(--hover)', stroke: 'var(--border-strong)' }} position={{ y: 4 }} offset={18} reverseDirection={{ x: window.innerWidth >= 700 }} isAnimationActive={moving} animationDuration={220} animationEasing="ease-out" wrapperStyle={{ zIndex: 5 }} />
            {ahead && <ReferenceArea x1={today} x2={rows.length - 1} fill="var(--fc-line)" fillOpacity={0.05} stroke="none" />}
            {ahead && <Area dataKey="range" type="monotone" stroke="var(--fc-line)" strokeOpacity={0.55} strokeWidth={1.5} fill={`url(#${ids.range})`} activeDot={false} isAnimationActive={moving} animationBegin={700} animationDuration={600} />}
            <Bar dataKey="gap" stackId="day" shape={<LeftOutColumn ids={ids} />} isAnimationActive={false} />
            <Bar dataKey="usage" stackId="day" fill={`url(#${ids.bar})`} shape={<UsageBar />} activeBar={<UsageBar />} maxBarSize={34} isAnimationActive={moving} animationDuration={700} animationEasing="ease-out" />
            {today !== undefined && <ReferenceLine x={today} stroke="var(--text-secondary)" strokeOpacity={0.7} strokeDasharray="3 4" />}
            {!predictive && <Line {...line} dataKey="avg7_line" stroke="var(--fc-avg)" strokeWidth={3} dot={false} activeDot={dot('var(--fc-avg)', 6)} animationBegin={250} animationDuration={1100} />}
            {ahead && <Line {...line} dataKey="past_line" stroke="var(--fc-line)" strokeWidth={3} dot={false} activeDot={dot('var(--fc-line)', 6)} animationBegin={250} animationDuration={900} />}
            {ahead && <Line {...line} dataKey="forecast" stroke="var(--fc-line)" strokeOpacity={0.2} strokeWidth={11} dot={false} activeDot={false} animationBegin={900} animationDuration={700} tooltipType="none" />}
            {ahead && <Line {...line} dataKey="forecast" stroke="var(--fc-line)" strokeWidth={3.5} strokeDasharray="9 7" dot={rows.length > 45 ? false : dot('var(--fc-line)', 4.5)} activeDot={{ ...dot('var(--fc-line)', 8), className: 'fc-dot' }} isAnimationActive={false} className="fc-ahead" />}
            {peaks.map(([r, above]) => <ReferenceDot key={above ? 'most' : 'least'} x={r.x} y={above ? r.range[1] : r.range[0]} r={0} ifOverflow="visible" label={<PeakLabel above={above} text={`${longDay(r.date).slice(0, 3)} ${percent(r.share)}`} />} />)}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      {ahead && <p className="m-[10px_0_0] text-text-secondary text-[14px] leading-[1.6]">The forecast ahead is the expected average a day, so it stays level.{banded && ' The band around it follows the day of the week: higher and wider on the days that usually need more, lower and narrower on the days that need less (the average use on that weekday against the average of all days, from the same open days).'}</p>}
    </figure>
  );
});

export default UsageChart;
