// The Inquiries and Applicants charts of the dashboards. Data: GET /analytics/pipeline (routes/dashboard.ts).
import React from 'react';
import { Link } from 'react-router-dom';
import { Area, Bar, BarChart, CartesianGrid, ComposedChart, LabelList, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { FaCircleCheck } from 'react-icons/fa6';
import { formatDate, formatNumber, titleCase } from '../../lib/format';
import { formatPercent } from '../../lib/conversion';
import { useSkeleton } from '../../lib/skeletonContext';
import ChartShape from './ChartShapes';

const LEADS = '#6687ff';
const APPLICANTS = '#32c997';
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

/** The box of a chart; its loading view is the plain shape of the chart. */
function Frame({ height, shape, children }) {
  const waiting = useSkeleton();
  return <div className="relative w-full min-w-0 px-[8px]" style={{ height }}>{waiting ? <ChartShape {...shape} /> : <ResponsiveContainer width="100%" height="100%">{children}</ResponsiveContainer>}</div>;
}

/** How many inquiries came in, and how many of those became applicants, over the chosen dates. */
export function InquiriesOverTime({ rows = [], unit }) {
  const waiting = useSkeleton();
  const total = rows.reduce((sum, row) => sum + row.inquiries, 0);
  const applicants = rows.reduce((sum, row) => sum + row.applicants, 0);
  const best = rows.reduce((top, row) => (row.inquiries > (top?.inquiries ?? 0) ? row : top), null);
  if (!total && !waiting) return <Nothing>No inquiries in these dates.</Nothing>;
  return (
    <>
      <Keys><Key color={LEADS}>Inquiries</Key><Key color={APPLICANTS}>Became applicants</Key></Keys>
      <Frame height={264} shape={{ kind: 'columns' }}>
        <BarChart data={rows} margin={{ top: 22, right: 8, left: -18, bottom: 0 }} barGap={2} barCategoryGap="22%">
          <CartesianGrid stroke={GRID} vertical={false} />
          <XAxis dataKey="label" tick={TICK} tickFormatter={(label) => (unit === 'month' ? label.replace(/ \d{4}$/, '') : label.split(' – ')[0])} axisLine={{ stroke: GRID }} tickLine={false} interval="preserveStartEnd" minTickGap={10} />
          <YAxis allowDecimals={false} tick={TICK} axisLine={false} tickLine={false} width={46} />
          <Tooltip cursor={{ fill: 'rgba(102, 135, 255, .08)' }} content={({ active, payload }) => (active && payload?.length ? (
            <Tip title={payload[0].payload.label}><span>{formatNumber(payload[0].payload.inquiries)} inquiries</span><span>{formatNumber(payload[0].payload.applicants)} became applicants</span></Tip>
          ) : null)} />
          <Bar dataKey="inquiries" fill={LEADS} radius={[4, 4, 0, 0]} maxBarSize={26}>
            {rows.length <= 16 && <LabelList dataKey="inquiries" position="top" formatter={(value) => value || ''} style={{ fill: 'var(--text)', fontSize: 12, fontWeight: 700 }} />}
          </Bar>
          <Bar dataKey="applicants" fill={APPLICANTS} radius={[4, 4, 0, 0]} maxBarSize={26} />
        </BarChart>
      </Frame>
      <p className={NOTE}>{formatNumber(applicants)} of {formatNumber(total)} inquiries became applicants. Most inquiries: {best?.label ?? '—'} ({formatNumber(best?.inquiries ?? 0)}).</p>
    </>
  );
}

const SOURCE_LABEL = { gmail: 'Email', 'walk in': 'Walk-in', other: 'Other', 'no inquiry': 'No inquiry record' };

/** One row per source or brand: leads (whole bar), the part that went on (green), and the rate. */
export function LeadBreakdown({ bySource = [], byBrand = [], mine = false, view, onView }) {
  const rows = view === 'source' ? bySource : byBrand;
  const most = Math.max(1, ...rows.map((row) => row.leads));
  const gone = (row) => (mine ? row.active : row.applicants); // Sales: every row is an applicant already, so the next result is the franchise
  const labelOf = (name) => (view === 'source' ? SOURCE_LABEL[name] ?? titleCase(name) : name ?? 'No brand chosen');
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2 px-[18px] pt-[12px]">
        <div className="flex flex-wrap gap-x-[18px] text-[12.5px] text-text-secondary"><Key color={LEADS}>{mine ? 'Applicants' : 'Inquiries'}</Key><Key color={APPLICANTS}>{mine ? 'Became franchisees' : 'Became applicants'}</Key></div>
        <div role="group" aria-label="Group by" className="inline-flex border border-line rounded-[8px] overflow-hidden">
          {[['source', 'By source'], ['brand', 'By brand']].map(([key, label]) => (
            <button key={key} type="button" aria-pressed={view === key} onClick={() => onView(key)}
              className={`ui-focus min-h-[30px] px-[12px] border-0 text-[12.5px] font-semibold cursor-pointer transition-colors duration-150 ${view === key ? 'bg-surface-strong text-text' : 'bg-transparent text-muted hover:text-text'}`}>{label}</button>
          ))}
        </div>
      </div>
      {!rows.length ? <Nothing>{mine ? 'No applicants in these dates.' : 'No inquiries in these dates.'}</Nothing> : (
        <div className="px-[18px] pt-[10px] pb-[14px] overflow-x-auto">
          <table className="w-full border-collapse text-[13px]! [&_th]:bg-transparent! [&_th]:border-0! [&_td]:border-0! [&_td]:py-[8px]! [&_th]:py-[6px]! [&_td]:px-[6px]! [&_th]:px-[6px]! [&_th]:text-[11.5px]! [&_th]:font-semibold! [&_th]:normal-case! [&_th]:tracking-normal! [&_th]:text-muted!">
            <thead><tr><th className="text-left!">{view === 'source' ? 'Source' : 'Brand'}</th><th aria-hidden="true" className="w-[42%] max-[640px]:hidden" /><th className="text-right!">{mine ? 'Applicants' : 'Inquiries'}</th><th className="text-right!">{mine ? 'Franchisees' : 'Applicants'}</th><th className="text-right!">Rate</th></tr></thead>
            <tbody>
              {rows.map((row) => (
                <tr key={`${view}-${row.name}`}>
                  <td className="font-semibold text-text whitespace-nowrap">{labelOf(row.name)}</td>
                  <td className="max-[640px]:hidden">
                    <span className="block h-[12px] rounded-[4px] overflow-hidden" style={{ width: `${(row.leads / most) * 100}%`, minWidth: 6, background: LEADS }}>
                      <span className="block h-full" style={{ width: `${share(gone(row), row.leads)}%`, background: APPLICANTS }} />
                    </span>
                  </td>
                  <td className="text-right tabular-nums font-semibold text-text">{formatNumber(row.leads)}</td>
                  <td className="text-right tabular-nums">{formatNumber(gone(row))}</td>
                  <td className="text-right tabular-nums">{formatPercent((gone(row) / row.leads) * 100)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function StepTick({ x, y, payload }) {
  return <text x={x} y={y + 13} textAnchor="middle" style={TICK}>{payload.value}</text>;
}

/** A frequency line: how many of one group reached each step. It can only go down. */
export function ApplicantProgress({ steps = [], mine = false, withoutInquiry = 0 }) {
  const waiting = useSkeleton();
  const total = steps[0]?.reached ?? 0;
  if (!total && !waiting) return <Nothing>{mine ? 'No applicants in these dates.' : 'No inquiries in these dates.'}</Nothing>;
  const who = mine ? 'applicants' : 'inquiries';
  // The step after which most of them have not gone on yet.
  const held = steps.slice(0, -1).reduce((top, step) => (step.here + step.stopped > (top ? top.here + top.stopped : 0) ? step : top), null);
  // Up and to the right of the point: the line goes down, so that side is always free.
  const pointLabel = ({ x, y, value, index }) => (
    <text x={index === steps.length - 1 ? x + 26 : x - 3} y={y - 11} textAnchor={index === steps.length - 1 ? 'end' : 'start'}><tspan style={{ fill: 'var(--text)', fontSize: 14, fontWeight: 700 }}>{formatNumber(value)}</tspan><tspan dx="5" style={{ fill: 'var(--muted)', fontSize: 11.5 }}>{share(value, total)}%</tspan></text>
  );
  return (
    <>
      <div className="overflow-x-auto">
        <div className="min-w-[680px]">
          <Frame height={300} shape={{ kind: 'lines' }}>
            <ComposedChart data={steps} margin={{ top: 34, right: 38, left: 0, bottom: 14 }}>
              <defs><linearGradient id="progress-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={LEADS} stopOpacity=".22" /><stop offset="100%" stopColor={LEADS} stopOpacity="0" /></linearGradient></defs>
              <CartesianGrid stroke={GRID} vertical={false} />
              <XAxis dataKey="label" interval={0} tick={StepTick} axisLine={{ stroke: GRID }} tickLine={false} height={26} padding={{ left: 24, right: 14 }} />
              <YAxis allowDecimals={false} domain={[0, 'auto']} tick={TICK} axisLine={false} tickLine={false} width={40} />
              <Tooltip cursor={{ stroke: 'var(--border-strong, #4a5568)' }} content={({ active, payload }) => {
                const step = payload?.[0]?.payload;
                return active && step ? (
                  <Tip title={step.label}><span>{formatNumber(step.reached)} of {formatNumber(total)} {who} reached this step</span><span>{formatNumber(step.here)} {step.here === 1 ? 'is' : 'are'} here now</span>{step.stopped > 0 && <span>{formatNumber(step.stopped)} stopped here (rejected or archived)</span>}</Tip>
                ) : null;
              }} />
              <Area dataKey="reached" type="linear" stroke="none" fill="url(#progress-fill)" activeDot={false} />
              <Line dataKey="reached" type="linear" stroke={LEADS} strokeWidth={2.5} dot={{ r: 4.5, fill: LEADS, stroke: 'var(--panel)', strokeWidth: 2 }} activeDot={{ r: 6 }}><LabelList dataKey="reached" content={pointLabel} /></Line>
            </ComposedChart>
          </Frame>
        </div>
      </div>
      <p className={NOTE}>
        Follows the {formatNumber(total)} {who} of these dates: how many reached each step.
        {held && <> The largest number is at <strong className="text-text">{held.label}</strong>: {formatNumber(held.here)} still in process{held.stopped > 0 ? `, ${formatNumber(held.stopped)} rejected or archived` : ''}.</>}
        {withoutInquiry > 0 && ` Not in this chart: ${formatNumber(withoutInquiry)} applicants added without an inquiry record.`}
      </p>
    </>
  );
}

/** Where every applicant is today: the same counts as the Applicants page. Each row opens that stage. */
export function StagesNow({ stages = [] }) {
  const most = Math.max(1, ...stages.map((stage) => stage.count));
  return (
    <ul className="m-0 p-[8px_10px_12px] list-none grid gap-[1px]">
      {stages.map((stage) => (
        <li key={stage.key}>
          <Link to={`/applicants?stage=${stage.key}`} className="ui-focus grid grid-cols-[minmax(130px,1.1fr)_minmax(60px,1.4fr)_34px] items-center gap-3 px-[8px] py-[8px] rounded-[8px] no-underline text-[13px] text-text hover:bg-hover">
            <span>{stage.label}</span>
            <span className="block h-[12px] rounded-[4px]" style={{ width: `${(stage.count / most) * 100}%`, minWidth: stage.count ? 6 : 0, background: stage.key === 'active' ? APPLICANTS : LEADS }} />
            <strong className="text-right tabular-nums">{formatNumber(stage.count)}</strong>
          </Link>
        </li>
      ))}
    </ul>
  );
}

const LATE = { Overdue: 'text-[#fb923c] light:text-[#c2410c]', Stalled: 'text-[#f87171] light:text-[#b91c1c]' };
const rule = (t) => (t ? `Overdue: ${t.overdue_days} days in a stage without a contact. Stalled: ${t.stalled_days} days.` : '');

/** Admin: how many applicants each Sales user holds, and how many are late. */
export function FollowUpBySales({ data }) {
  const rows = data?.by_sales ?? [];
  const late = (value, flag) => (value ? <strong className={LATE[flag]}>{value}</strong> : <span className="text-muted">0</span>);
  return (
    <>
      {!rows.length ? <Nothing>No active Sales users.</Nothing> : (
        <div className="overflow-x-auto px-[18px] pt-[8px] pb-[8px]">
          <table className="w-full border-collapse text-[13px]! [&_th]:bg-transparent! [&_th]:text-[11.5px]! [&_th]:font-semibold! [&_th]:normal-case! [&_th]:tracking-normal! [&_th]:text-muted! [&_th]:px-0! [&_td]:px-0! [&_td]:py-[11px]! [&_td]:text-[13px]! [&_strong]:text-[13px]!">
            <thead><tr><th className="text-left!">Sales user</th><th className="text-right!">In process</th><th className="text-right!">Overdue</th><th className="text-right!">Stalled</th></tr></thead>
            <tbody>{rows.map((row) => (
              <tr key={row.sales_user_id ?? 'none'}><td className="font-semibold text-text">{row.full_name}</td><td className="text-right tabular-nums">{row.applicants}</td><td className="text-right tabular-nums">{late(row.overdue, 'Overdue')}</td><td className="text-right tabular-nums">{late(row.stalled, 'Stalled')}</td></tr>
            ))}</tbody>
          </table>
        </div>
      )}
      <p className={NOTE}>{rule(data?.thresholds)}</p>
    </>
  );
}

/** Sales: their own late applicants, the longest first. */
export function FollowUpMine({ data }) {
  const rows = data?.list ?? [];
  if (!rows.length) return <Nothing><span className="inline-flex items-center gap-2"><FaCircleCheck aria-hidden="true" className="text-success-text" />None of your applicants needs a follow-up.</span></Nothing>;
  return (
    <>
      <ul className="m-0 p-[8px_10px] list-none">
        {rows.map((row) => (
          <li key={row.id}><Link to={`/applicants/${row.id}`} className="ui-focus flex items-center justify-between gap-3 px-[8px] py-[9px] rounded-[8px] no-underline text-[13px] text-text hover:bg-hover">
            <span className="grid gap-[2px] min-w-0"><strong className="truncate">{row.name}</strong><span className="text-[12.5px] text-muted">{row.stage_label}</span></span>
            <span className={`flex-none font-semibold ${LATE[row.flag]}`}>{row.flag}, {row.idle_days} days</span>
          </Link></li>
        ))}
      </ul>
      <p className={NOTE}>{data.total > rows.length ? `${data.total - rows.length} more on the Applicants page. ` : ''}{rule(data.thresholds)}</p>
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
