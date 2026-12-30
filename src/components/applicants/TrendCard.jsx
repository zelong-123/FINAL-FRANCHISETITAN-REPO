// A summary card of Applicant monitoring: round icon, the number, its name, and a line of the last 14 days.
import React from 'react';
import { linePath } from './stages';

// The line comes out of the card at its left.
const FADE = 'linear-gradient(to right, transparent 4%, black 70%)';

export default function TrendCard({ icon: Icon, label, count, color, hint, values, on = false, onClick }) {
  const path = linePath(values);
  return (
    <button type="button" data-sk-open="" onClick={onClick} aria-pressed={on} title={hint ? `${hint}${on ? ' — click to clear the filter' : ''}` : undefined}
      className={`ui-focus relative isolate overflow-hidden flex items-center gap-3 min-w-[190px] p-[9px_14px] border rounded-metric bg-panel text-left text-text cursor-pointer transition-[border-color,box-shadow] duration-150 hover:border-primary ${on ? 'border-primary shadow-[0_0_0_3px_var(--primary-soft)]' : 'border-line'}`}>
      {path && (
        <svg aria-hidden="true" data-sk-skip="" viewBox="0 0 120 40" preserveAspectRatio="none" className="absolute right-0 bottom-0 -z-10 w-[62%] h-[30px]" style={{ color, maskImage: FADE, WebkitMaskImage: FADE }}>
          <path d={path.area} fill="currentColor" fillOpacity=".1" /><path d={path.line} fill="none" stroke="currentColor" strokeWidth="1.6" strokeOpacity=".8" vectorEffect="non-scaling-stroke" />
        </svg>
      )}
      <span aria-hidden="true" data-sk-block="" className="flex-none grid place-items-center w-[32px] h-[32px] rounded-full text-[14px]" style={{ color, background: `color-mix(in srgb, ${color} 15%, transparent)` }}><Icon /></span>
      <span className="flex flex-col min-w-0">
        <span className="text-[12px] font-semibold text-text-secondary whitespace-nowrap">{label}</span>
        <strong className="text-[20px] font-extrabold leading-[1.1] tabular-nums">{count}</strong>
      </span>
    </button>
  );
}
