// The forecast ahead as a list: every day with what is expected, what the same weekday used last time, and the stock left.
// It only arranges what the chart already has (GET /estimated-requirement/detail); nothing is estimated here.
import React from 'react';
import { formatNumber } from '../../lib/format';
import { Modal } from '../ApiUi';
import { brief, briefNumber, dateRange, longDay, summaryDays, summaryTotal } from './format';

const LEFT_OUT = { closed: 'Closed', excluded: 'Left out', no_records: 'No records', no_production: 'No production' };

const TH = 'p-[9px_12px] border-b border-line text-right text-[12px] font-medium text-muted whitespace-nowrap first:text-left';
const TD = 'p-[9px_12px] border-b border-line text-right text-[13.5px] tabular-nums text-text whitespace-nowrap first:text-left';

export default function ForecastSummary({ detail, byDay, modeSwitch, onClose }) {
  const item = detail.item;
  const days = summaryDays(detail, byDay);
  const out = days.find((d) => d.stock <= 0);
  const weeks = days.length > 7 ? Array.from({ length: Math.ceil(days.length / 7) }, (_, i) => days.slice(i * 7, i * 7 + 7)) : [days];
  const figures = [
    [`Expected, ${days.length} days`, brief(summaryTotal(days, item), item)],
    ['Used, last 7 open days', brief(item.last_7_days, item)],
    ['Stock on hand', brief(item.on_hand, item)],
    [out ? 'Runs out on' : 'Stock lasts', out ? longDay(out.date) : 'the whole period', out ? 'text-danger-text' : 'text-text'],
  ];
  return (
    <Modal title={`${item.name}: ${dateRange(days[0].date, days[days.length - 1].date)}`} onClose={onClose} actions={modeSwitch}>
      <dl className="m-0 mb-[14px] grid grid-cols-4 gap-[12px] max-[640px]:grid-cols-2">
        {figures.map(([label, value, tone = 'text-text']) => (
          <div key={label}><dt className="text-[12px] text-muted">{label}</dt><dd className={`m-[2px_0_0] text-[15px] font-semibold tabular-nums ${tone}`}>{value}</dd></div>
        ))}
      </dl>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead><tr><th className={TH}>Day</th><th className={TH}>Expected</th><th className={TH}>Same day before</th><th className={TH}>Difference</th><th className={TH}>Stock left</th></tr></thead>
          {weeks.map((week) => (
            <tbody key={week[0].date}>
              {week.map((d) => {
                const used = d.last?.status === 'open' ? Number(d.last.usage) : null;
                const gap = used === null ? null : d.need - used;
                return (
                  <tr key={d.date} className="transition-colors hover:bg-hover">
                    <td className={TD}>{longDay(d.date)}{d.date === detail.today && <span className="text-muted"> (today)</span>}</td>
                    <td className={`${TD} font-semibold`}>{briefNumber(d.need, item)}</td>
                    <td className={`${TD} text-text-secondary!`} title={longDay(d.before)}>{used !== null ? briefNumber(used, item) : <span className="text-muted">{LEFT_OUT[d.last?.status] ?? '—'}</span>}</td>
                    <td className={`${TD} text-text-secondary!`}>{gap === null ? '—' : `${gap > 0 ? '+' : gap < 0 ? '−' : ''}${briefNumber(Math.abs(gap), item, d.need)}`}</td>
                    <td className={`${TD} ${d.stock > 0 ? '' : 'text-danger-text!'}`}>{d.stock > 0 ? briefNumber(d.stock, item) : d === out ? 'Runs out' : 'None'}</td>
                  </tr>
                );
              })}
              {weeks.length > 1 && (
                <tr className="bg-surface-subtle">
                  <td className={`${TD} text-text-secondary!`}>{dateRange(week[0].date, week[week.length - 1].date)}</td>
                  <td className={`${TD} font-semibold`}>{briefNumber(summaryTotal(week, item), item)}</td><td className={TD} colSpan={3} />
                </tr>
              )}
            </tbody>
          ))}
        </table>
      </div>
      <p className="m-[10px_0_0] text-[12px] text-muted">In {item.unit}. Stock left counts only what is on hand now{Number(item.on_order) > 0 ? `, not the ${formatNumber(item.on_order, 3)} ${item.unit} on order` : ''}.</p>
    </Modal>
  );
}
