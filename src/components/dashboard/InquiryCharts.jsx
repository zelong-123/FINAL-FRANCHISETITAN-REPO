// The Inquiries and Applicants charts of the dashboards. Data: GET /analytics/pipeline (routes/dashboard.ts).
import React, { memo, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, LabelList, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FaCircleCheck } from 'react-icons/fa6';
import { formatDate, formatNumber, titleCase } from '../../lib/format';
import { useSkeleton } from '../../lib/skeletonContext';
import ChartShape from './ChartShapes';
import { CountUp } from './Charts';

const LEADS = '#6687ff';
const APPLICANTS = '#32c997';
const LOW = '#f4596b';
const GRID = 'rgba(143, 154, 178, .16)';
const TICK = { fill: 'var(--text-secondary)', fontSize: 11.5, fontWeight: 600 };
const NOTE = 'm-0 px-[18px] pb-[14px] text-[12.5px] leading-[1.55] text-muted';
const share = (part, whole) => (whole > 0 ? Math.round((part / whole) * 100) : 0);

const Key = ({ color, children }) => <span className="inline-flex items-center gap-[7px]"><i aria-hidden="true" className="w-[10px] h-[10px] rounded-[3px]" style={{ background: color }} />{children}</span>;
const Keys = ({ children }) => <div className="flex flex-wrap gap-x-[18px] gap-y-1 px-[18px] pt-[12px] text-[12.5px] text-text-secondary">{children}</div>;
const Tip = ({ title, children }) => (
  <div className="grid gap-[3px] px-[12px] py-[9px] rounded-[9px] border border-line-strong bg-raised text-[12.5px] text-text-secondary shadow-lg"><strong className="text-text text-[13px]">{title}</strong>{children}</div>
);
const Nothing = ({ children }) => <div className="min-h-[180px] grid place-items-center px-[18px] text-center text-[13.5px] text-muted">{children}</div>;

const still = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/** True once the element is on the screen: that is when its bars grow and its numbers count. Always true in a loading view. */
function useSeen() {
  const waiting = useSkeleton();
  const ref = useRef(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !ref.current) return undefined;
    const observer = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setSeen(true); observer.disconnect(); } }, { threshold: 0.5 });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [seen]);
  return [ref, seen || waiting, waiting];
}

/** The box of a chart; its loading view is the plain shape of the chart. The chart is drawn when it comes into view. */
function Frame({ height, shape, seen, children }) {
  const waiting = useSkeleton();
  return <div className="relative w-full min-w-0 px-[8px]" style={{ height }}>{waiting ? <ChartShape {...shape} /> : seen && <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>}</div>;
}

/** A bar that grows from the left, one row after the other. */
function GrowBar({ seen, order = 0, width, color, className = '', children }) {
  const waiting = useSkeleton();
  return (
    <span className={`block h-[12px] rounded-[4px] overflow-hidden origin-left motion-reduce:animate-none! ${className}`}
      style={{ width, minWidth: width === '0%' ? 0 : 6, background: color, ...(waiting ? {} : seen ? { animation: `barGrow .8s cubic-bezier(.2, .8, .2, 1) ${order * 70}ms both` } : { transform: 'scaleX(0)' }) }}>{children}</span>
  );
}

/** How many inquiries came in, and how many of those became applicants, over the chosen dates. */
// memo: another chart's switch must not start this one's motion again.
export const InquiriesOverTime = memo(function InquiriesOverTime({ rows = [], unit }) {
  const [ref, seen, waiting] = useSeen();
  const total = rows.reduce((sum, row) => sum + row.inquiries, 0);
  const applicants = rows.reduce((sum, row) => sum + row.applicants, 0);
  const best = rows.reduce((top, row) => (row.inquiries > (top?.inquiries ?? 0) ? row : top), null);
  if (!total && !waiting) return <Nothing>No inquiries in these dates.</Nothing>;
  const barLabel = ({ x, y, width, value }) => (value ? <text x={x + width / 2} y={y - 7} textAnchor="middle" style={{ fill: 'var(--text)', fontSize: 12, fontWeight: 700 }}><CountUp value={value} /></text> : null);
  return (
    <div ref={ref}>
      <Keys><Key color={LEADS}>Inquiries</Key><Key color={APPLICANTS}>Became applicants</Key></Keys>
      <Frame height={264} seen={seen} shape={{ kind: 'columns' }}>
        <BarChart data={rows} margin={{ top: 22, right: 8, left: -18, bottom: 0 }} barGap={2} barCategoryGap="22%">
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="label" tick={TICK} tickFormatter={(label) => (unit === 'month' ? label.replace(/ \d{4}$/, '') : label.split(' – ')[0])} axisLine={{ stroke: GRID }} tickLine={false} interval="preserveStartEnd" minTickGap={10} />
          <YAxis allowDecimals={false} tick={TICK} axisLine={false} tickLine={false} width={46} />
          <Tooltip cursor={{ fill: 'rgba(102, 135, 255, .08)' }} content={({ active, payload }) => (active && payload?.length ? (
            <Tip title={payload[0].payload.label}><span>{formatNumber(payload[0].payload.inquiries)} inquiries</span><span>{formatNumber(payload[0].payload.applicants)} became applicants</span></Tip>
          ) : null)} />
          <Bar dataKey="inquiries" fill={LEADS} radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={!still()} animationDuration={700}>
            {rows.length <= 16 && <LabelList dataKey="inquiries" content={barLabel} />}
          </Bar>
          <Bar dataKey="applicants" fill={APPLICANTS} radius={[4, 4, 0, 0]} maxBarSize={26} isAnimationActive={!still()} animationDuration={700} animationBegin={150} />
        </BarChart>
      </Frame>
      <p className={NOTE}>{formatNumber(applicants)} of {formatNumber(total)} inquiries became applicants. Most inquiries: {best?.label ?? '—'} ({formatNumber(best?.inquiries ?? 0)}).</p>
    </div>
  );
});

const SOURCE_LABEL = { gmail: 'Email', 'walk in': 'Walk-in', other: 'Other', 'no inquiry': 'No inquiry record' };

/** One row per source or brand: leads (whole bar), the part that went on (green), and the rate. */
export function LeadBreakdown({ bySource = [], byBrand = [], mine = false, view, onView }) {
  const [ref, seen] = useSeen();
  const [from, setFrom] = useState(null); // the side the rows come from after the switch is used
  const rows = view === 'source' ? bySource : byBrand;
  const most = Math.max(1, ...rows.map((row) => row.leads));
  const gone = (row) => (mine ? row.active : row.applicants); // Sales: every row is an applicant already, so the next result is the franchise
  const labelOf = (name) => (view === 'source' ? SOURCE_LABEL[name] ?? titleCase(name) : name ?? 'No brand chosen');
  return (
    <div ref={ref} className="overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-[18px] pt-[12px]">
        <div className="flex flex-wrap gap-x-[18px] text-[12.5px] text-text-secondary"><Key color={LEADS}>{mine ? 'Applicants' : 'Inquiries'}</Key><Key color={APPLICANTS}>{mine ? 'Became franchisees' : 'Became applicants'}</Key></div>
        <div role="group" aria-label="Group by" className="relative grid grid-cols-2 border border-line rounded-[8px] overflow-hidden">
          <span aria-hidden="true" className="absolute inset-y-0 left-0 w-1/2 bg-surface-strong transition-transform duration-300 ease-out" style={{ transform: `translateX(${view === 'brand' ? '100%' : '0'})` }} />
          {[['source', 'By source'], ['brand', 'By brand']].map(([key, label]) => (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => { if (key === view) return; setFrom(key === 'brand' ? '36px' : '-36px'); onView(key); }}
              className={`ui-focus relative min-h-[30px] px-[12px] border-0 bg-transparent text-[12.5px] font-semibold cursor-pointer transition-colors duration-200 ${view === key ? 'text-text' : 'text-muted hover:text-text'}`}>{label}</button>
          ))}
        </div>
      </div>
      {!rows.length ? <Nothing>{mine ? 'No applicants in these dates.' : 'No inquiries in these dates.'}</Nothing> : (
        <div key={view} className="px-[18px] pt-[10px] pb-[14px] overflow-x-auto motion-reduce:animate-none!" style={from ? { '--from': from, animation: 'tab-in .35s cubic-bezier(.2, .8, .2, 1) both' } : undefined}>
          <table className="w-full border-collapse text-[13px]! [&_th]:bg-transparent! [&_th]:border-0! [&_td]:border-0! [&_td]:py-[8px]! [&_th]:py-[6px]! [&_td]:px-[6px]! [&_th]:px-[6px]! [&_th]:text-[11.5px]! [&_th]:font-semibold! [&_th]:normal-case! [&_th]:tracking-normal! [&_th]:text-muted!">
            <thead><tr><th className="text-left!">{view === 'source' ? 'Source' : 'Brand'}</th><th aria-hidden="true" className="w-[42%] max-[640px]:hidden" /><th className="text-right!">{mine ? 'Applicants' : 'Inquiries'}</th><th className="text-right!">{mine ? 'Franchisees' : 'Applicants'}</th><th className="text-right!">Rate</th></tr></thead>
            <tbody>
              {rows.map((row, order) => (
                <tr key={`${view}-${row.name}`}>
                  <td className="font-semibold text-text whitespace-nowrap">{labelOf(row.name)}</td>
                  <td className="max-[640px]:hidden">
                    <GrowBar seen={seen} order={order} width={`${(row.leads / most) * 100}%`} color={LEADS}>
                      <span className="block h-full" style={{ width: `${share(gone(row), row.leads)}%`, background: APPLICANTS }} />
                    </GrowBar>
                  </td>
                  <td className="text-right tabular-nums font-semibold text-text"><CountUp value={row.leads} start={seen} /></td>
                  <td className="text-right tabular-nums"><CountUp value={gone(row)} start={seen} /></td>
                  <td className="text-right tabular-nums"><CountUp value={Math.round((gone(row) / row.leads) * 10000) / 100} decimals={2} start={seen} />%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function StepTick({ x, y, payload }) {
  return <text x={x} y={y + 13} textAnchor="middle" style={TICK}>{payload.value}</text>;
}

const PLOT = { top: 34, bottom: 260 }; // the drawing area inside the 300 px chart
/** Blue at the top of the chart, red at the bottom: the lower the number, the redder. */
function heat(y) {
  const t = Math.min(1, Math.max(0, (y - PLOT.top) / (PLOT.bottom - PLOT.top)));
  const at = (hex, i) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
  return `rgb(${[0, 1, 2].map((i) => Math.round(at(LEADS, i) + (at(LOW, i) - at(LEADS, i)) * t)).join(', ')})`;
}

/** A frequency line: how many of one group reached each step. It can only go down. */
export const ApplicantProgress = memo(function ApplicantProgress({ steps = [], mine = false, withoutInquiry = 0 }) {
  const [ref, seen, waiting] = useSeen();
  const total = steps[0]?.reached ?? 0;
  if (!total && !waiting) return <Nothing>{mine ? 'No applicants in these dates.' : 'No inquiries in these dates.'}</Nothing>;
  const who = mine ? 'applicants' : 'inquiries';
  // The step after which most of them have not gone on yet.
  const held = steps.slice(0, -1).reduce((top, step) => (step.here + step.stopped > (top ? top.here + top.stopped : 0) ? step : top), null);
  // The point and its number. Up and to the right of the point: the line goes down, so that side is always free.
  const point = ({ cx, cy, index, payload }) => {
    const last = index === steps.length - 1;
    return (
      <g key={payload.key}>
        <circle cx={cx} cy={cy} r={4.5} fill={heat(cy)} stroke="var(--panel)" strokeWidth={2} />
        <text x={last ? cx + 26 : cx - 3} y={cy - 11} textAnchor={last ? 'end' : 'start'}><tspan style={{ fill: 'var(--text)', fontSize: 14, fontWeight: 700 }}><CountUp value={payload.reached} /></tspan><tspan dx="5" style={{ fill: 'var(--muted)', fontSize: 11.5 }}><CountUp value={share(payload.reached, total)} />%</tspan></text>
      </g>
    );
  };
  return (
    <div ref={ref}>
      <div className="overflow-x-auto">
        <div className="min-w-[680px]">
          <Frame height={300} seen={seen} shape={{ kind: 'lines' }}>
            <ComposedChart data={steps} margin={{ top: 34, right: 38, left: 0, bottom: 14 }}>
              <defs>
                <linearGradient id="progress-line" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={PLOT.top} y2={PLOT.bottom}><stop offset="0%" stopColor={LEADS} /><stop offset="100%" stopColor={LOW} /></linearGradient>
                <linearGradient id="progress-fill" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={PLOT.top} y2={PLOT.bottom}><stop offset="0%" stopColor={LEADS} stopOpacity=".24" /><stop offset="100%" stopColor={LOW} stopOpacity=".05" /></linearGradient>
              </defs>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="label" interval={0} tick={StepTick} axisLine={{ stroke: GRID }} tickLine={false} height={26} padding={{ left: 24, right: 14 }} />
              <YAxis domain={[0, total]} ticks={[...new Set([0, 0.25, 0.5, 0.75, 1].map((part) => Math.round(total * part)))]} tick={TICK} axisLine={false} tickLine={false} width={40} />
              <Tooltip cursor={{ stroke: 'var(--border-strong, #4a5568)' }} content={({ active, payload }) => {
                const step = payload?.[0]?.payload;
                return active && step ? (
                  <Tip title={step.label}><span>{formatNumber(step.reached)} of {formatNumber(total)} {who} reached this step</span><span>{formatNumber(step.here)} {step.here === 1 ? 'is' : 'are'} here now</span>{step.stopped > 0 && <span>{formatNumber(step.stopped)} stopped here (rejected or archived)</span>}</Tip>
                ) : null;
              }} />
              <Area dataKey="reached" type="linear" stroke="none" fill="url(#progress-fill)" activeDot={false} isAnimationActive={!still()} animationDuration={1200} />
              <Line dataKey="reached" type="linear" stroke="url(#progress-line)" strokeWidth={2.75} dot={point} activeDot={({ cx, cy }) => <circle cx={cx} cy={cy} r={6.5} fill={heat(cy)} stroke="var(--panel)" strokeWidth={2} />} isAnimationActive={!still()} animationDuration={1200} />
            </ComposedChart>
          </Frame>
        </div>
      </div>
      <p className={NOTE}>
        Follows the {formatNumber(total)} {who} of these dates: how many reached each step.
        {held && <> The largest number is at <strong className="text-text">{held.label}</strong>: {formatNumber(held.here)} still in process{held.stopped > 0 ? `, ${formatNumber(held.stopped)} rejected or archived` : ''}.</>}
        {withoutInquiry > 0 && ` Not in this chart: ${formatNumber(withoutInquiry)} applicants added without an inquiry record.`}
      </p>
    </div>
  );
});

/** Where every applicant is today: the same counts as the Applicants page. Each row opens that stage. */
const APPLIED = 'Only applicants who applied in these dates, as they are today.';
export function StagesNow({ stages = [], dated = false }) {
  const [ref, seen] = useSeen();
  const most = Math.max(1, ...stages.map((stage) => stage.count));
  return (
    <div ref={ref}>
    <ul className="m-0 p-[8px_10px_12px] list-none grid gap-[1px]">
      {stages.map((stage, order) => (
        <li key={stage.key}>
          <Link to={`/applicants?stage=${stage.key}`} className="ui-focus grid grid-cols-[minmax(130px,1.1fr)_minmax(60px,1.4fr)_34px] items-center gap-3 px-[8px] py-[8px] rounded-[8px] no-underline text-[13px] text-text hover:bg-hover">
            <span>{stage.label}</span>
            <GrowBar seen={seen} order={order} width={`${(stage.count / most) * 100}%`} color={stage.key === 'active' ? APPLICANTS : LEADS} />
            <strong className="text-right tabular-nums"><CountUp value={stage.count} start={seen} /></strong>
          </Link>
        </li>
      ))}
    </ul>
    {dated && <p className={NOTE}>{APPLIED}</p>}
    </div>
  );
}

const LATE = { Overdue: 'text-[#fb923c] light:text-[#c2410c]', Stalled: 'text-[#f87171] light:text-[#b91c1c]' };
const rule = (t) => (t ? `Overdue: ${t.overdue_days} days in a stage without a contact. Stalled: ${t.stalled_days} days.` : '');

/** Admin: how many applicants each Sales user holds, and how many are late. */
export function FollowUpBySales({ data, dated = false }) {
  const [ref, seen] = useSeen();
  const rows = data?.by_sales ?? [];
  const late = (value, flag) => (value ? <strong className={LATE[flag]}><CountUp value={value} start={seen} /></strong> : <span className="text-muted">0</span>);
  return (
    <div ref={ref}>
      {!rows.length ? <Nothing>No active Sales users.</Nothing> : (
        <div className="overflow-x-auto px-[18px] pt-[8px] pb-[8px]">
          <table className="w-full border-collapse text-[13px]! [&_th]:bg-transparent! [&_th]:text-[11.5px]! [&_th]:font-semibold! [&_th]:normal-case! [&_th]:tracking-normal! [&_th]:text-muted! [&_th]:px-0! [&_td]:px-0! [&_td]:py-[11px]! [&_td]:text-[13px]! [&_strong]:text-[13px]!">
            <thead><tr><th className="text-left!">Sales user</th><th className="text-right!">In process</th><th className="text-right!">Overdue</th><th className="text-right!">Stalled</th></tr></thead>
            <tbody>{rows.map((row) => (
              <tr key={row.sales_user_id ?? 'none'}><td className="font-semibold text-text">{row.full_name}</td><td className="text-right tabular-nums"><CountUp value={row.applicants} start={seen} /></td><td className="text-right tabular-nums">{late(row.overdue, 'Overdue')}</td><td className="text-right tabular-nums">{late(row.stalled, 'Stalled')}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <p className={NOTE}>{rule(data?.thresholds)}{dated && ` ${APPLIED}`}</p>
    </div>
  );
}

/** Sales: their own late applicants, the longest first. */
export function FollowUpMine({ data, dated = false }) {
  const rows = data?.list ?? [];
  if (!rows.length) return <Nothing><span className="inline-flex items-center gap-2"><FaCircleCheck aria-hidden="true" className="text-success-text" />None of your applicants{dated ? ' from these dates' : ''} needs a follow-up.</span></Nothing>;
  return (
    <>
      <ul className={`m-0 p-[8px_10px] list-none ${rows.length > 1 ? 'min-[1100px]:grid min-[1100px]:grid-cols-2 min-[1100px]:gap-x-[24px]' : ''}`}>
        {rows.map((row) => (
          <li key={row.id}><Link to={`/applicants/${row.id}`} className="ui-focus flex items-center justify-between gap-3 px-[8px] py-[9px] rounded-[8px] no-underline text-[13px] text-text hover:bg-hover">
            <span className="grid gap-[2px] min-w-0"><strong className="truncate">{row.name}</strong><span className="text-[12.5px] text-muted">{row.stage_label}</span></span>
            <span className={`flex-none font-semibold ${LATE[row.flag]}`}>{row.flag}, {row.idle_days} days</span>
          </Link></li>
        ))}
      </ul>
      <p className={NOTE}>{data.total > rows.length ? `${data.total - rows.length} more on the Applicants page. ` : ''}{rule(data.thresholds)}{dated && ` ${APPLIED}`}</p>
    </>
  );
}

export function RecentApplicants({ rows = [] }) {
  return (
    <ul className="m-0 p-[8px_10px_12px] list-none">
      {rows.map((row) => (
        <li key={row.id}><Link to={`/applicants/${row.id}`} className="ui-focus flex items-center justify-between gap-3 px-[8px] py-[9px] rounded-[8px] no-underline text-[13px] text-text hover:bg-hover">
          <span className="grid gap-[2px] min-w-0"><strong className="truncate">{row.name}</strong><span className="text-[12.5px] text-muted">{[row.code, row.brand ?? 'No brand', formatDate(row.applied)].filter(Boolean).join(' · ')}</span></span>
          <span className="flex-none grid gap-[2px] justify-items-end text-[13px]"><span>{row.stage_label}</span>{row.waiting_on && <span className="text-[12.5px] text-muted">Waiting on {row.waiting_on}</span>}</span>
        </Link></li>
      ))}
    </ul>
  );
}
