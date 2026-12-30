// A summary card of Applicant monitoring: round icon, the number, its name, and a line of the last 14 days.
import React from 'react';
import { linePath } from './stages';

export default function TrendCard({ icon: Icon, label, count, color, hint, values, on = false, onClick }) {
  const path = linePath(values);
  return (
    <button type="button" data-sk-open="" onClick={onClick} aria-pressed={on} title={hint ? `${hint}${on ? ' — click to clear the filter' : ''}` : undefined}
      className={`ui-focus relative isolate overflow-hidden flex items-center gap-[13px] max-sm:gap-[10px] min-h-[76px] px-[15px] max-sm:px-[11px] py-[11px] border rounded-metric bg-panel text-left text-text cursor-pointer transition-[border-color,box-shadow] duration-150 hover:border-primary ${on ? 'border-primary shadow-[0_0_0_3px_var(--primary-soft)]' : 'border-line'}`}>
      {path && (
        <svg aria-hidden="true" data-sk-skip="" viewBox="0 0 120 40" preserveAspectRatio="none" className="absolute right-0 bottom-0 -z-10 w-[42%] max-w-[150px] h-[40px]" style={{ color }}>
          <path d={path.area} fill="currentColor" fillOpacity=".1" /><path d={path.line} fill="none" stroke="currentColor" strokeWidth="1.6" strokeOpacity=".8" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      <span aria-hidden="true" data-sk-block="" className="flex-none grid place-items-center w-[42px] h-[42px] max-sm:w-[34px] max-sm:h-[34px] rounded-full text-[17px] max-sm:text-[14px]" style={{ color, background: `color-mix(in srgb, ${color} 15%, transparent)` }}><Icon /></span>
      <span className="flex flex-col gap-[2px] min-w-0">
        <strong className="text-[21px] font-extrabold leading-[1.1] tabular-nums">{count}</strong>
        <span className="text-[12px] font-semibold text-text-secondary leading-tight sm:whitespace-nowrap">{label}</span>
      </span>
    </button>
  );
}
