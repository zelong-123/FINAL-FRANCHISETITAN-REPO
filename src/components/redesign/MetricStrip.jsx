// The numbers of a page in one row of plain text, with a line between them. Each one is also a button: click it
// to work with those, click it again to clear. Every number is as wide as the others, on every page and for every role.
// `items` = [{ key, label, count, caption, color, hint, on, onClick }]; without `on` and `onClick`, `value` and `onPick` decide.
// `compact`: lower, without the caption (it is in the tooltip), for pages with more to show under it.
import React from 'react';

export default function MetricStrip({ items, value, onPick, label, compact = false, children }) {
  return (
    <div className="flex flex-wrap items-center gap-x-[24px] gap-y-[10px] border-b border-line">
      <div role="group" aria-label={label} className="flex-[999_1_560px] min-w-0 grid grid-cols-2 sm:flex">
        {items.map((x, i) => {
          const on = x.on ?? value === x.key;
          return (
            <button key={x.key} type="button" data-sk-open="" aria-pressed={on} title={on ? 'Click to clear' : x.hint ?? x.caption} onClick={x.onClick ?? (() => onPick(on ? '' : x.key))}
              className={`ui-focus group/metric min-w-0 -mb-px px-0 border-0 border-b-2 bg-transparent text-left text-text cursor-pointer transition-colors ${compact ? 'sm:flex-[0_1_180px] pt-[2px] pb-[9px]' : 'sm:flex-[0_1_212px] pt-[4px] pb-[13px]'} ${on ? 'border-b-primary' : 'border-b-transparent hover:border-b-line-strong'}`}>
              <span className={`block min-w-0 pr-[10px] ${i ? `sm:border-l sm:border-line ${compact ? 'sm:pl-[15px]' : 'sm:pl-[20px]'}` : 'pl-[2px]'}`}>
                <span className={`block truncate transition-colors ${compact ? 'text-[12px]' : 'text-[13px]'} ${on ? 'text-text' : 'text-text-secondary group-hover/metric:text-text'}`}>{x.label}</span>
                <span className={`flex items-center ${compact ? 'gap-[9px]' : 'gap-[11px] mt-[1px]'}`}><span className={`leading-[1.3] font-semibold tabular-nums ${compact ? 'text-[19px]' : 'text-[22px]'}`}>{x.count}</span><span aria-hidden="true" data-sk-skip="" className={`rounded-[1px] ${compact ? 'w-[12px] h-[3px]' : 'w-[14px] h-[4px]'}`} style={{ background: x.color }} /></span>
                {!compact && x.caption && <span className="block mt-[1px] text-[12px] text-muted truncate">{x.caption}</span>}
              </span>
            </button>
          );
        })}
      </div>
      {children}
    </div>
  );
}
