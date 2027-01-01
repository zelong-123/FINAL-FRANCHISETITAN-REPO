import React, { useLayoutEffect, useRef, useState } from 'react';
import { FaChevronLeft, FaChevronRight } from 'react-icons/fa6';
import { SESSION_STATUSES, STATUS_COLORS } from '../../lib/scheduleSessions';
import { dayDots, monthWeeks, shiftMonth } from '../../lib/masterScheduleDays';

const MONTH_LABEL = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const DAY_HEADINGS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];

/** Mon-Fri mini calendar. Clicking a day switches the chart; dots = scheduled applicants.
 * With activeWeekStart/End (Week view) the shown days are a band instead of a circle on one day. */
export function MiniCalendar({ month, selectedDate, todayDate, sessions, onMonth, onPickDate, children, plain = false, activeWeekStart = null, activeWeekEnd = null }) {
  const weeks = monthWeeks(month);
  const title = MONTH_LABEL.format(new Date(`${month}-01T00:00:00Z`));
  const [slide, setSlide] = useState('');
  const boxRef = useRef(null);
  const [indicator, setIndicator] = useState(null);
  // Measure the selected day's cell so one indicator can glide between days.
  // offsetLeft/offsetTop ignore the slide transform on the table.
  useLayoutEffect(() => {
    const cell = boxRef.current?.querySelector('[aria-pressed="true"]');
    setIndicator(cell ? { left: cell.offsetLeft, top: cell.offsetTop } : null);
  }, [month, selectedDate]);
  return (
    <div ref={boxRef} className="relative flex flex-col flex-1 min-h-0 rounded-[8px] border border-line p-[10px] [background:#070A13]">
      <div className="flex items-center justify-between mb-[8px]">
        <button type="button" aria-label="Previous month" className="inline-flex items-center justify-center w-[32px] h-[32px] border border-line rounded-[8px] [background:transparent] text-muted hover:text-text" onClick={() => { setSlide('ms-cal-grid-prev'); onMonth(shiftMonth(month, -1)); }}><FaChevronLeft aria-hidden="true" /></button>
        <strong className="text-text text-[14px] font-[700]">{title}</strong>
        <button type="button" aria-label="Next month" className="inline-flex items-center justify-center w-[32px] h-[32px] border border-line rounded-[8px] [background:transparent] text-muted hover:text-text" onClick={() => { setSlide('ms-cal-grid-next'); onMonth(shiftMonth(month, 1)); }}><FaChevronRight aria-hidden="true" /></button>
      </div>
      {indicator && !plain && !activeWeekStart && <span aria-hidden="true" className="ms-day-indicator absolute z-0 w-[30px] h-[30px] rounded-[50%] [background:#070A13] [border:2px_solid_#5b7fc0] pointer-events-none" style={{ left: indicator.left, top: indicator.top }} />}
      <table key={month} className={`w-full table-fixed border-collapse text-center text-[13px] ${slide}`}>
        <thead>
          <tr>{DAY_HEADINGS.map((day) => <th key={day} className="p-0 pb-[6px] text-muted text-[12px] font-semibold normal-case tracking-normal">{day}</th>)}</tr>
        </thead>
        <tbody>
          {weeks.map((week, index) => (
            <tr key={index}>
              {week.map((date, cell) => {
                if (!date) return <td key={cell} />;
                const { dots, more, done } = plain ? { dots: 0, more: 0, done: 0 } : dayDots(sessions, date);
                const selected = date === selectedDate;
                const isToday = date === todayDate;
                return (
                  <td key={cell} className={`p-[3px_0] ${activeWeekStart && date >= activeWeekStart && date <= activeWeekEnd ? '[background:rgba(59,91,143,.18)]' : ''}`}>
                    <button
                      type="button"
                      aria-label={date}
                      aria-pressed={selected}
                      onClick={() => onPickDate(date)}
                      className={`relative w-[30px] h-[30px] mx-auto p-0 rounded-[50%] flex flex-col items-center justify-center text-text text-[14px] font-mono tabular-nums border-0 shadow-none [background:transparent] ${selected ? 'font-[750]' : ''} ${isToday ? 'text-accent' : ''}`}
                    >
                      {Number(date.slice(8))}
                      <span className="relative z-[1] flex items-center gap-[2px] h-[4px]" aria-hidden="true">
                        {Array.from({ length: dots }, (_, i) => <i key={i} className={`w-[4px] h-[4px] rounded-[50%] ${i < done ? '[background:#3b82f6]' : '[background:#22c55e]'}`} />)}
                        {more > 0 && <em className="not-italic text-[8px] text-muted">+{more}</em>}
                      </span>
                    </button>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {children && <div className="flex-1 mt-[10px] pt-[10px] border-t border-line">{children}</div>}
    </div>
  );
}

const WHEEL_ROW = 32;
const WHEEL_MONTH_NAMES = Array.from({ length: 12 }, (_, i) => ({
  value: String(i + 1).padStart(2, '0'),
  label: new Intl.DateTimeFormat('en-PH', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2026, i, 1))),
}));

function WheelColumn({ items, selected, onSelect }) {
  const listRef = useRef(null);
  const index = Math.max(0, items.findIndex((item) => item.value === selected));
  // Scroll the selected item into view when the popup opens or the value changes.
  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = index * WHEEL_ROW - WHEEL_ROW * 2;
  }, [index]);
  return (
    <div ref={listRef} className="flex-1 h-[160px] overflow-y-auto overscroll-contain scroll-smooth [scrollbar-width:thin]">
      {items.map((item) => (
        <button key={item.value} type="button" aria-pressed={item.value === selected} onClick={() => onSelect(item.value)} className={`block w-full h-[32px] border-0 [background:transparent] text-[13px] font-[650] uppercase tracking-[.04em] ${item.value === selected ? 'text-accent' : 'text-muted hover:text-text'}`}>
          {item.label}
        </button>
      ))}
    </div>
  );
}

/** Month-mode Custom picker: a month wheel and a year wheel, no day grid. */
export function MonthYearWheel({ month, todayYear, onPick }) {
  const [year, monthNo] = month.split('-');
  const years = Array.from({ length: 11 }, (_, i) => ({ value: String(todayYear - 5 + i), label: String(todayYear - 5 + i) }));
  return (
    <div className="flex gap-[8px] rounded-[8px] border border-line p-[10px] [background:#070A13]">
      <WheelColumn items={WHEEL_MONTH_NAMES} selected={monthNo} onSelect={(value) => onPick(`${year}-${value}`)} />
      <WheelColumn items={years} selected={year} onSelect={(value) => onPick(`${value}-${monthNo}`)} />
    </div>
  );
}

/** Minimalist side box: a title, then label/value rows. */
function WeekSideBox({ title, rows, className = '', children = null }) {
  return (
    <div className={`rounded-[10px] border border-line px-[16px] py-[14px] [background:var(--panel)] ${className}`}>
      <h3 className="m-0 mb-[8px] text-text text-[14px] font-bold">{title}</h3>
      <ul className="grid gap-[1px] list-none p-0 m-0">
        {rows.map((row) => {
          const line = `flex items-center justify-between w-[calc(100%_+_16px)] mx-[-8px] px-[8px] min-h-[26px] rounded-[6px] transition-colors ${row.active ? 'bg-surface-strong text-text' : row.dim ? 'text-muted' : 'text-text-secondary'}`;
          const content = (
            <>
              <span className="inline-flex items-center gap-[7px] text-[13px]">{row.dot ? <i className={`${row.dot} mr-0! w-[7px]! h-[7px]!`} aria-hidden="true" /> : row.color && <i className="w-[7px] h-[7px] rounded-[50%]" style={{ background: row.color }} aria-hidden="true" />}{row.label}</span>
              <strong className={`font-mono tabular-nums text-[13px] font-semibold ${row.dim ? 'text-muted' : 'text-text'}`}>{row.value}</strong>
            </>
          );
          return (
            <li key={row.key} className="flex">
              {row.onClick
                ? <button type="button" data-sk-open="" title={row.hint} aria-pressed={row.active} onClick={row.onClick} className={`${line} border-0 cursor-pointer hover:bg-hover hover:text-text ${row.active ? '' : 'bg-transparent'}`}>{content}</button>
                : <div className={line}>{content}</div>}
            </li>
          );
        })}
      </ul>
      {children}
    </div>
  );
}

/** The statuses with their counts. A click shows only that status on the calendar, the same one again shows
 * them all. "New" leads to its applicants in Activities, and is there only while somebody is new. */
function StatusBox({ counts, only = '', onOnly, newCount = 0, onNew, period, className }) {
  const picked = SESSION_STATUSES.find((item) => item.value === only);
  return (
    <WeekSideBox
      className={className}
      title="Status"
      rows={[
        ...(newCount > 0 ? [{ key: 'new', label: 'New', dot: 'session-dot', value: newCount, onClick: onNew, hint: 'Scheduled, rescheduled or merged in the last 2 days: view in Pipeline' }] : []),
        ...SESSION_STATUSES.map((item) => ({
          key: item.value, label: item.label, color: STATUS_COLORS[item.value], value: counts?.[item.value] ?? 0,
          onClick: () => onOnly(item.value === only ? '' : item.value), active: item.value === only, dim: Boolean(only) && item.value !== only,
          hint: item.value === only ? 'Show every status' : `Show only ${item.label.toLowerCase()} sessions`,
        })),
      ]}
    >
      {picked && (
        <p className="m-[12px_0_0] pt-[11px] border-t border-line flex items-center justify-between gap-3 text-muted text-[12.5px]">
          <span>{counts?.[only] ? `${picked.label} only` : `None ${period}`}</span>
          <button type="button" onClick={() => onOnly('')} className="p-0 border-0 bg-transparent text-accent text-[12.5px] font-semibold cursor-pointer">Show all</button>
        </p>
      )}
    </WeekSideBox>
  );
}

/** Week side panels: Activities counts, then Status counts (same data as the Day status list). */
export function WeekSidePanels({ activityCounts, ...status }) {
  return (
    <div className="flex flex-col gap-[12px] h-full">
      <WeekSideBox
        title="Activities"
        rows={[
          { key: 'orientation', label: 'Orientation & Tasting', value: activityCounts?.orientation ?? 0 },
          { key: 'training', label: 'Crew training', value: activityCounts?.training ?? 0 },
        ]}
      />
      <StatusBox className="flex-1" period="this week" {...status} />
    </div>
  );
}

/** Status legend with counts for the displayed day. Counts come from the summary endpoint, or the client fallback. */
export function StatusPanel(props) {
  return <StatusBox period="on this day" {...props} />;
}
