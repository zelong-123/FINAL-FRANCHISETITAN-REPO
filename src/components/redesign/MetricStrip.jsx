// The numbers of a page as a row of cards: an icon and the number, its name, and a short line under it. Each one
// is also a button: click it to work with those, click it again to clear. One look for Inquiries, Applicants,
// Activities and Forecasting.
// `items` = [{ key, icon, label, count, caption, hint, tone, on, onClick, still }]; without `on` and `onClick`,
// `value` and `onPick` decide. `tone` colours a number that asks for attention (not when it is 0); `still`: only a number.
import React from 'react';

const TONES = { danger: 'text-danger-text', warning: 'text-[color:var(--warning-text)]', success: 'text-success-text' };

export default function MetricStrip({ items, value, onPick, label, children }) {
  return (
    <div className="flex flex-wrap items-center gap-x-[14px] gap-y-[10px]">
      <div role="group" aria-label={label} style={{ '--n': items.length }} className="flex-[999_1_560px] min-w-0 grid gap-2 grid-cols-2 md:grid-cols-[repeat(var(--n),minmax(0,1fr))]">
        {items.map((x) => {
          const on = Boolean(x.on ?? (!x.still && value === x.key));
          const Icon = x.icon;
          return (
            <button key={x.key || x.label} type="button" data-sk-open="" aria-pressed={x.still ? undefined : on} title={x.still ? x.hint : on ? 'Click to clear' : x.hint ?? x.caption}
              onClick={x.still ? undefined : x.onClick ?? (() => onPick(on ? '' : x.key))}
              className={`ui-focus group/metric relative isolate overflow-hidden min-w-0 flex flex-col gap-[2px] p-[10px_14px] border rounded-[12px] bg-panel text-left text-text transition-colors before:content-[''] before:absolute before:-z-10 before:top-[-34px] before:right-[-34px] before:w-[84px] before:h-[84px] before:rounded-full before:[background:radial-gradient(circle_at_30%_30%,color-mix(in_srgb,var(--accent)_38%,transparent),color-mix(in_srgb,var(--accent-2)_12%,transparent)_70%)] before:[transition:transform_.35s_cubic-bezier(.2,.8,.2,1)] hover:before:[transform:translate(-6px,6px)_scale(1.12)] motion-reduce:before:transition-none ${x.still ? 'cursor-default' : 'cursor-pointer'} ${on ? 'border-accent' : `border-line ${x.still ? '' : 'hover:border-line-strong'}`}`}>
              <span className="flex items-center gap-2 text-accent-text">
                {Icon && <Icon aria-hidden="true" className="flex-none text-[15px]" />}
                <strong className={`text-[18px] leading-[1.15] font-bold tabular-nums ${x.tone && x.count !== 0 && x.count !== '0' ? TONES[x.tone] : 'text-text'}`}>{x.count}</strong>
              </span>
              <span className="block truncate text-[11.5px] font-bold tracking-[.03em] uppercase text-text-secondary">{x.label}</span>
              {x.caption && <small className="block truncate text-[11.5px] text-muted">{x.caption}</small>}
            </button>
          );
        })}
      </div>
      {children}
    </div>
  );
}
