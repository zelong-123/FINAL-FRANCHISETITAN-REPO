// The numbers of a page in one row of plain text, with a line between them. Each one is also a filter: click it
// to see only those, click it again to clear. `items` = [{ key, label, count, caption, color }].
import React from 'react';

export default function MetricStrip({ items, value, onPick, label, children }) {
  return (
    <div className="flex flex-wrap items-center gap-x-[24px] gap-y-[12px] border-b border-line">
      <div role="group" aria-label={label} className="flex-[999_1_560px] min-w-0 grid grid-cols-2 sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
        {items.map((x, i) => {
          const on = value === x.key;
          return (
            <button key={x.key} type="button" aria-pressed={on} title={on ? 'Click to clear the filter' : `Show only these: ${x.label}`} onClick={() => onPick(on ? '' : x.key)}
              className={`ui-focus group/metric min-w-0 pt-[4px] pb-[13px] pr-[12px] -mb-px border-0 border-b-2 bg-transparent text-left text-text cursor-pointer transition-colors ${on ? 'border-b-primary' : 'border-b-transparent hover:border-b-line-strong'}`}>
              <span className={`block min-w-0 ${i ? 'sm:pl-[20px] sm:border-l sm:border-line' : 'pl-[2px]'}`}>
                <span className={`block text-[13px] truncate transition-colors ${on ? 'text-text' : 'text-text-secondary group-hover/metric:text-text'}`}>{x.label}</span>
                <span className="flex items-center gap-[11px] mt-[1px]"><span className="text-[22px] leading-[1.3] font-semibold tabular-nums">{x.count}</span><span aria-hidden="true" className="w-[14px] h-[4px] rounded-[1px]" style={{ background: x.color }} /></span>
                <span className="block mt-[1px] text-[12px] text-muted truncate">{x.caption}</span>
              </span>
            </button>
          );
        })}
      </div>
      {children}
    </div>
  );
}
