// Shared pieces of the redesigned Inquiry -> Active Franchisee screens (design canvas, Nov 29):
// one button color system, stage bars, chips, a searchable PSGC address, a signature pad.
import React, { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ClearButton } from '../Clearable';

/** Indigo = submit/save/next · green = approve/verify · amber = return · red = reject/delete · outline = cancel. */
const BUTTON = {
  primary: 'bg-primary text-white border-transparent hover:bg-[var(--primary-hover)]',
  approve: 'bg-[#16a34a] text-white border-transparent hover:bg-[#15803d]',
  return: 'bg-[rgba(251,191,36,.08)] text-[#d97706] border-[rgba(251,191,36,.5)] hover:bg-[rgba(251,191,36,.16)]',
  reject: 'bg-transparent text-[#ef4444] border-[rgba(248,113,113,.5)] hover:bg-[rgba(248,113,113,.08)]',
  outline: 'bg-transparent text-text border-line-strong hover:bg-hover',
  danger: 'bg-[#c9374a] text-white border-transparent hover:bg-[#dc4257]',
};
export function Button({ variant = 'outline', className = '', busy = false, children, disabled, ...rest }) {
  return (
    <button type="button" disabled={disabled || busy}
      className={`inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-[6px] border text-[13.5px] font-bold cursor-pointer transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${BUTTON[variant]} ${className}`}
      {...rest}>
      {busy ? 'Working…' : children}
    </button>
  );
}

/** The one page title style: big capitals above the page's content. */
export const PageTitle = ({ children, className = '' }) => <h1 className={`m-0 text-[26px] leading-tight font-extrabold text-text uppercase tracking-[.02em] ${className}`}>{children}</h1>;

/** The left and right room of a page, so every title and table starts on the same line. */
export const PAGE_ROOM = 'px-[14px] min-[861px]:pl-[34px] min-[861px]:pr-[20px] pt-[18px] pb-[24px]';

/** The one button of a table row (Edit, Update, Adjust): outlined, and it only lights up on hover. */
export const ROW_BUTTON = 'ui-focus inline-flex items-center justify-center gap-[7px] min-h-[32px]! px-[12px]! py-0! border border-solid! border-line-strong! rounded-[10px]! bg-transparent! text-text-secondary! text-[12px]! font-[650]! whitespace-nowrap cursor-pointer transition-colors duration-150 hover:enabled:border-accent! hover:enabled:bg-hover! hover:enabled:text-text! disabled:opacity-50 disabled:cursor-default';
/** The same button for an action that removes something. */
export const ROW_BUTTON_DANGER = ROW_BUTTON.replace('border-line-strong!', 'border-[color:color-mix(in_srgb,var(--danger)_40%,transparent)]!').replace('text-text-secondary!', 'text-danger-text!').replace('hover:enabled:border-accent!', 'hover:enabled:border-[color:var(--danger)]!').replace(' hover:enabled:text-text!', '');

/** The status of a table row: a dot and plain text in a soft pill. `style` is for a state with its own colours. */
export const StatusPill = ({ tone = '', children, style, blank = false }) => (
  <span className={`status-pill inline-flex items-center gap-[7px] min-h-[24px] px-[10px] border border-line rounded-full text-[12px] font-normal text-text-secondary whitespace-nowrap ${tone ? `status-${tone}` : ''}`} style={style}>
    <span aria-hidden="true" className={`w-[6px] h-[6px] rounded-full ${blank ? 'bg-transparent' : 'bg-current'}`} />{children}
  </span>
);

/** Role colours, the same as each role's profile icon (lib/roleTheme.js), as text only:
 * Sales green, Admin purple, Marketing red; the applicant is not a system role (plain text). */
export const WHO_STYLE = {
  Admin: 'text-[#8b8cff]',
  Sales: 'text-[#3ccf7e]',
  Marketing: 'text-[#f2676b]',
  Applicant: 'text-text-secondary',
};
export function Chip({ children, className = '' }) {
  return <span className={`inline-flex items-center px-[9px] py-[3px] rounded-[6px] text-[11.5px] font-bold whitespace-nowrap ${className}`}>{children}</span>;
}
export const WaitingChip = ({ who, size = 'text-[13px]' }) => <span className={`${size} font-bold whitespace-nowrap ${who ? WHO_STYLE[who] ?? 'text-text' : 'text-muted'}`}>{who ?? '—'}</span>;

/** 7 short bars: done green, current indigo, rest grey. */
export function StageBar({ index, total = 7, height = 5 }) {
  return (
    <span className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${total}, minmax(0,1fr))` }}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className="rounded-[3px]" style={{ height, background: i < index ? '#22c55e' : i === index ? '#6366f1' : 'var(--border)' }} />
      ))}
    </span>
  );
}

export const STAGE_COLORS = { done: '#22c55e', current: '#6366f1', locked: 'var(--border)' };

export function Dot({ state }) {
  const map = { done: ['rgba(34,197,94,.18)', '#16a34a', '✓'], now: ['rgba(99,102,241,.22)', '#6366f1', '•'], todo: ['var(--surface-subtle)', 'var(--muted)', ''], lock: ['var(--surface-subtle)', 'var(--muted)', '·'] };
  const [bg, fg, mark] = map[state] ?? map.todo;
  return <span aria-hidden="true" className="flex-none w-[22px] h-[22px] rounded-full grid place-items-center text-[12px] font-extrabold" style={{ background: bg, color: fg }}>{mark}</span>;
}

export const Card = ({ className = '', children, ...rest }) => (
  <section className={`border border-line rounded-[8px] bg-panel p-[16px_18px] flex flex-col gap-3 ${className}`} {...rest}>{children}</section>
);
export const SectionTitle = ({ children, right }) => (
  <div className="flex justify-between items-center gap-2 flex-wrap"><span className="text-[11px] font-extrabold tracking-[.1em] uppercase text-muted">{children}</span>{right}</div>
);

const dtf = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const df = new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', year: 'numeric' });
export const fmtDateTime = (d) => (d ? dtf.format(new Date(d)) : '');
export const fmtDate = (d) => (d ? df.format(new Date(d)) : '');

/** A text box that filters a list; arrow keys, Enter and Escape work. */
export function Combo({ label, value, options, onPick, placeholder, disabled, invalid, light = false }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const listId = useId();
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (q ? options.filter((o) => o.name.toLowerCase().includes(q)) : options).slice(0, 80);
  }, [options, query]);
  const pick = (o) => { onPick(o); setOpen(false); setQuery(''); };
  const base = light ? 'border-[#cfd4e2] bg-white text-[#161a2b]' : 'border-input-line bg-input-bg text-text';
  return (
    <span className="relative block">
      <input role="combobox" aria-label={label} aria-expanded={open} aria-controls={listId} aria-invalid={invalid || undefined}
        className={`w-full min-h-[44px] pl-3 pr-9 rounded-[6px] border text-[15px] ${base} ${invalid ? 'border-[#ef4444]' : ''}`}
        value={open ? query : (value?.name ?? '')} placeholder={value?.name ?? placeholder} disabled={disabled}
        onFocus={() => { setOpen(true); setQuery(''); setActive(0); }} onBlur={() => setTimeout(() => setOpen(false), 120)}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); setActive(0); }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(i + 1, shown.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(i - 1, 0)); }
          else if (e.key === 'Enter' && open && shown[active]) { e.preventDefault(); pick(shown[active]); }
          else if (e.key === 'Escape' && open) { e.stopPropagation(); setOpen(false); }
        }} />
      <ClearButton show={!disabled && ((open && query) || value)} onClear={() => { if (open && query) { setQuery(''); setActive(0); } else pick(null); }} what={label.toLowerCase()} className="absolute! right-[8px] top-1/2 -translate-y-1/2" />
      {open && !disabled && (
        <ul id={listId} role="listbox" aria-label={label}
          className={`absolute z-40 left-0 right-0 top-[calc(100%+4px)] m-0 p-1 list-none max-h-[240px] overflow-y-auto rounded-[6px] border shadow-xl ${light ? 'bg-white border-[#cfd4e2]' : 'bg-panel border-line-strong'}`}>
          {shown.length ? shown.map((o, i) => (
            <li key={o.code} role="option" aria-selected={i === active} onMouseDown={(e) => e.preventDefault()} onClick={() => pick(o)} onMouseEnter={() => setActive(i)}
              className={`px-3 py-2 rounded-[5px] cursor-pointer text-[14px] ${i === active ? (light ? 'bg-[#eef0ff]' : 'bg-hover') : ''}`}>{o.name}</li>
          )) : <li className="px-3 py-2 text-[13px] opacity-60">No match</li>}
        </ul>
      )}
    </span>
  );
}

/**
 * Province -> City/Municipality -> Barangay (all from PSGC) + Street (typed). All four required.
 * `cityOnly`: Province and City/Municipality only (where somebody lives). `name`: the field its errors are under.
 * `load(path)` fetches the reference: staff '/ph-locations', public '/public/locations'.
 */
export function PsgcAddress({ value, onChange, loadReference, loadBarangays, errors = {}, light = false, disabled = false, streetLabel = 'Street, building or landmark', cityOnly = false, name = 'location' }) {
  const [ref, setRef] = useState(null);
  const [barangays, setBarangays] = useState([]);
  useEffect(() => { let live = true; loadReference().then((r) => live && setRef(r)).catch(() => {}); return () => { live = false; }; }, [loadReference]);
  useEffect(() => {
    let live = true;
    if (cityOnly || !value?.city_code) { setBarangays([]); return undefined; }
    loadBarangays(value.city_code).then((rows) => live && setBarangays(rows ?? [])).catch(() => live && setBarangays([]));
    return () => { live = false; };
  }, [value?.city_code, loadBarangays, cityOnly]);
  const provinces = ref?.provinces ?? [];
  const cities = useMemo(() => (ref?.cities ?? []).filter((c) => !value?.province_code || c.province_code === value.province_code), [ref, value?.province_code]);
  const v = value ?? {};
  const label = light ? 'text-[13px] font-semibold text-[#161a2b]' : 'text-[12px] font-semibold text-muted';
  const err = (k) => errors[`${name}.${k}`]?.[0] ?? (cityOnly ? undefined : errors[k]?.[0]);
  return (
    <div className={`grid gap-3 grid-cols-1 ${cityOnly ? 'sm:grid-cols-2' : 'sm:grid-cols-3'}`}>
      <label className={`flex flex-col gap-[6px] ${label}`}>Province
        <Combo light={light} label="Province" disabled={disabled} options={provinces} value={provinces.find((p) => p.code === v.province_code)} placeholder={ref ? 'Search province' : 'Loading…'}
          invalid={Boolean(err('province_code'))} onPick={(p) => onChange({ province_code: p?.code ?? null, city_code: null, barangay_code: null, barangay: null, street: v.street ?? '' })} />
        {err('province_code') && <span className="text-[12px] text-[#dc2626]">{err('province_code')}</span>}
      </label>
      <label className={`flex flex-col gap-[6px] ${label}`}>City / Municipality
        <Combo light={light} label="City or municipality" disabled={disabled || !v.province_code} options={cities} value={cities.find((c) => c.code === v.city_code)}
          placeholder={v.province_code ? 'Type to search' : 'Choose a province first'} invalid={Boolean(err('city_code'))}
          onPick={(c) => onChange({ ...v, city_code: c?.code ?? null, barangay_code: null, barangay: null })} />
        {err('city_code') && <span className="text-[12px] text-[#dc2626]">{err('city_code')}</span>}
      </label>
      {!cityOnly && <><label className={`flex flex-col gap-[6px] ${label}`}>Barangay
        <Combo light={light} label="Barangay" disabled={disabled || !v.city_code} options={barangays} value={barangays.find((b) => b.code === v.barangay_code)}
          placeholder={v.city_code ? (barangays.length ? 'Type to search' : 'Loading…') : 'Choose a city first'} invalid={Boolean(err('barangay_code'))}
          onPick={(b) => onChange({ ...v, barangay_code: b?.code ?? null, barangay: b?.name ?? null })} />
        {err('barangay_code') && <span className="text-[12px] text-[#dc2626]">{err('barangay_code')}</span>}
      </label>
      <label className={`flex flex-col gap-[6px] sm:col-span-3 ${label}`}>{streetLabel}
        <input className={`min-h-[44px] px-3 rounded-[6px] border text-[15px] ${light ? 'border-[#cfd4e2] bg-white text-[#161a2b]' : 'border-input-line bg-input-bg text-text'}`}
          value={v.street ?? ''} disabled={disabled} maxLength={120} placeholder="e.g. Ground floor near the main entrance" onChange={(e) => onChange({ ...v, street: e.target.value })} />
        {err('street') && <span className="text-[12px] text-[#dc2626]">{err('street')}</span>}
      </label></>}
    </div>
  );
}

/** Finger or mouse signature; returns a PNG data URL. */
export function SignaturePad({ onChange, height = 150 }) {
  const canvas = useRef(null);
  const drawing = useRef(false);
  const strokes = useRef(0);
  useEffect(() => {
    const c = canvas.current;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.clientWidth * ratio; c.height = height * ratio;
    const ctx = c.getContext('2d');
    ctx.scale(ratio, ratio); ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#161a2b';
  }, [height]);
  const point = (e) => { const r = canvas.current.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const down = (e) => { e.preventDefault(); canvas.current.setPointerCapture(e.pointerId); drawing.current = true; const ctx = canvas.current.getContext('2d'); ctx.beginPath(); ctx.moveTo(...point(e)); };
  const move = (e) => { if (!drawing.current) return; const ctx = canvas.current.getContext('2d'); ctx.lineTo(...point(e)); ctx.stroke(); strokes.current += 1; };
  const up = () => { if (!drawing.current) return; drawing.current = false; onChange(strokes.current > 12 ? canvas.current.toDataURL('image/png') : null); };
  const clear = () => { const c = canvas.current; c.getContext('2d').clearRect(0, 0, c.width, c.height); strokes.current = 0; onChange(null); };
  return (
    <div className="flex flex-col gap-2">
      <canvas ref={canvas} aria-label="Signature pad: draw your signature" className="w-full rounded-[8px] border-[1.5px] border-dashed border-[#cfd4e2] bg-[#fafbff] touch-none"
        style={{ height }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerLeave={up} />
      <button type="button" onClick={clear} className="self-start min-h-[38px] px-4 rounded-[6px] border border-[#cfd4e2] bg-white text-[#161a2b] text-[13px] font-bold cursor-pointer">Clear</button>
    </div>
  );
}

/** "Accepted: … · up to 5 MB" shown beside every upload. */
/** A compact metric card, the size of Warehouse inventory's: icon, label, count in the card's color.
 * The hint shows on hover. Clicking filters the table; clicking again clears it.
 * `quiet`: plain colours (number and icon) and a smaller icon without a background.
 * `fill`: the cards share one row in equal widths; on a narrow screen the icon gives its place to the label.
 * The corners of every card: --metric-radius in tailwind.css. */
export function MetricCard({ icon: Icon, label, count, color, hint, on = false, onClick, quiet = false, fill = false }) {
  return (
    <button type="button" data-sk-open="" onClick={onClick} aria-pressed={on} title={hint ? `${hint}${on ? ' — click to clear the filter' : ''}` : undefined}
      className={`ui-focus relative isolate overflow-hidden flex items-center ${fill ? '@container flex-[1_1_0] gap-[9px] min-w-[116px] p-[9px_8px]' : 'gap-3 min-w-[190px] p-[9px_14px]'} border rounded-metric bg-panel text-left cursor-pointer transition-[border-color,box-shadow,background-color] duration-150 hover:border-primary after:content-[''] after:absolute after:-top-[34px] after:-right-[34px] after:w-[84px] after:h-[84px] after:rounded-full after:[background:radial-gradient(circle_at_30%_30%,_color-mix(in_srgb,_var(--tile-tone)_12%,_transparent),_color-mix(in_srgb,_var(--tile-tone)_3%,_transparent)_70%)] after:-z-10 ${on ? 'border-primary shadow-[0_0_0_3px_var(--primary-soft)]' : 'border-line'}`}
      style={{ '--tile-tone': color }}>
      <span aria-hidden="true" className={`flex-none place-items-center ${fill ? 'hidden @min-[142px]:grid' : 'grid'} ${quiet ? 'rounded-[6px] w-[22px] h-[22px] text-[14px] text-text-secondary' : 'rounded-[6px] w-[34px] h-[34px] text-[15px]'}`} style={quiet ? undefined : { color }}>{Icon && <Icon />}</span>
      <span className="flex flex-col min-w-0">
        <span className={`text-text-secondary font-semibold whitespace-nowrap ${fill ? 'text-[11px] @min-[112px]:text-[12px]' : 'text-[12px]'}`}>{label}</span>
        <strong className={`text-[20px] font-extrabold leading-[1.1] tabular-nums ${quiet ? 'text-text' : ''}`} style={quiet ? undefined : { color }}>{count}</strong>
      </span>
    </button>
  );
}

/** The side panel's classes: on wide screens it stays in view while the table scrolls (sticky under
 * the header) and scrolls inside itself when it is taller than the window. */
export const PANEL_STICKY = 'lg:sticky lg:top-[calc(var(--header-height,72px)+12px)] lg:max-h-[calc(100vh-var(--header-height,72px)-24px)] lg:overflow-y-auto';

/** Brings a side panel's top into view whenever a new row is picked (even the 10th, far down the
 * table), and starts its own content at the top, so nobody scrolls up to read it. */
export function usePanelInView(key) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.scrollTop = 0;
    const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-height')) || 72;
    const top = el.getBoundingClientRect().top;
    if (top < header + 8 || top > window.innerHeight - 160) {
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      window.scrollTo({ top: Math.max(0, window.scrollY + top - header - 12), behavior: reduce ? 'auto' : 'smooth' });
    }
  }, [key]);
  return ref;
}

/** A closed side panel stays drawn while it slides away. `shown` is what to draw, `closing` whether it is leaving. */
export function useSlideOut(selected) {
  const [held, setHeld] = useState(null);
  if (selected && held !== selected) setHeld(selected);
  const closing = !selected && Boolean(held);
  useEffect(() => { if (!closing) return undefined; const t = setTimeout(() => setHeld(null), 240); return () => clearTimeout(t); }, [closing]);
  return { shown: selected ?? held, closing };
}

/** The panel's own part of it: a ref for its box and its animation. The width it had is kept inside, so its text does not wrap on the way out. */
export function usePanelSlide(closing, ref) {
  const own = useRef(null);
  const box = ref ?? own;
  useLayoutEffect(() => { if (closing && box.current) box.current.style.setProperty('--panel-width', `${box.current.offsetWidth}px`); }, [closing, box]);
  return { box, slide: closing ? 'session-panel-out' : 'animate-[panel-in_.22s_ease-out]' };
}

/** Picking a row near the top brings the search and the filters (`toolbar`) under the header, so the table and the
 * details (`board`: its two children) fill the screen. Already further down: nothing moves, unless `both` is set
 * and the details have just opened (the list they open beside is shorter than the one it replaces). */
export function useAutoPosition(key, { both = false } = {}) {
  const toolbar = useRef(null);
  const board = useRef(null);
  const before = useRef(null);
  useEffect(() => {
    const opening = before.current == null;
    before.current = key ?? null;
    const [table, panel] = board.current?.children ?? [];
    if (key == null || !toolbar.current || !panel || Math.abs(panel.offsetTop - table.offsetTop) > 4) return; // the details are under the table: phones
    const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-height')) || 72;
    const target = window.scrollY + toolbar.current.getBoundingClientRect().top - header - 12;
    if (window.scrollY < target - 4 || (both && opening && window.scrollY > target + 4)) window.scrollTo({ top: target, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [key, both]);
  return { toolbar, board };
}

/** The value, once it has stopped changing for `ms` (search boxes: one request after typing, not one per key). */
export function useDebounced(value, ms = 300) {
  const [settled, setSettled] = useState(value);
  useEffect(() => { const t = setTimeout(() => setSettled(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return settled;
}

/** 10 rows a page, client-side. The page goes back to 1 when `resetKey` (the filters) changes.
 * `turn`: how the last page change went, for <PageTurn>. */
export function usePaged(items, resetKey = '', perPage = 10, start = 1) {
  const [page, goTo] = useState(start);
  const key = useRef(resetKey);
  const [turn, setTurn] = useState({ n: 0, way: '' });
  useEffect(() => { if (key.current !== resetKey) { key.current = resetKey; goTo(1); } }, [resetKey]);
  const pages = Math.max(1, Math.ceil(items.length / perPage));
  const current = Math.min(page, pages);
  const setPage = (to) => { if (to !== current) setTurn((t) => ({ n: t.n + 1, way: to > current ? 'next' : 'prev' })); goTo(to); };
  return { page: current, pages, total: items.length, perPage, setPage, turn, slice: items.slice((current - 1) * perPage, current * perPage) };
}

/** Around the rows of a paged table: the next page comes in from the right, the previous one from the left.
 * `enter`: when the table has its data, a name for what it shows (the tab). Each time it changes, the rows marked
 * with `data-enter` come in one after the other, once. Left empty while loading. */
export function PageTurn({ paged, enter, children }) {
  const box = useRef(null);
  const [entering, setEntering] = useState(false);
  const turned = useRef(0); // the page turns already shown when the rows last came in
  useLayoutEffect(() => {
    if (!enter) return undefined;
    box.current?.querySelectorAll('[data-enter]').forEach((row, i) => row.style.setProperty('--i', Math.min(i, 11)));
    turned.current = paged.turn.n;
    setEntering(true);
    const t = setTimeout(() => setEntering(false), 800);
    return () => { clearTimeout(t); setEntering(false); };
  }, [enter]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div ref={box} role="presentation" className={`overflow-x-clip ${entering ? 'rows-in' : ''}`}><div key={paged.turn.n} role="presentation" className={paged.turn.way && paged.turn.n !== turned.current ? `page-turn-${paged.turn.way}` : ''}>{children}</div></div>;
}

/** The blinking blue dot beside a name: something new, until the record is opened. */
export const NewsDot = ({ news, className = '' }) => (news ? <span role="img" aria-label={`New: ${news}`} title={`${news}: click to view`} className={`session-dot flex-none ${className}`} /> : null);

/** `marks`: pages that hold something new (a blue dot on their number).
 * Showing 1–10 of 42 · Previous · page numbers · Next. Always shown when there are rows, so every
 * table has the same footer; the buttons are disabled when everything fits on one page. */
/** `spread`: Previous at the left, the page numbers in the middle, Next at the right. */
export function Pager({ paged, label = 'rows', marks = [], spread = false }) {
  const { page, pages, total, perPage, setPage } = paged;
  if (!total) return null;
  const nums = [...new Set([1, page - 1, page, page + 1, pages, ...marks].filter((n) => n >= 1 && n <= pages))].sort((a, b) => a - b);
  const btn = 'min-w-[34px] min-h-[34px] px-[10px] rounded-[6px] border text-[12.5px] font-bold cursor-pointer disabled:opacity-40 disabled:cursor-default';
  const back = <button type="button" disabled={page <= 1} onClick={() => setPage(page - 1)} className={`${btn} border-line bg-transparent text-text`}>Previous</button>;
  const next = <button type="button" disabled={page >= pages} onClick={() => setPage(page + 1)} className={`${btn} border-line bg-transparent text-text`}>Next</button>;
  const numbers = nums.map((n, i) => (
    <React.Fragment key={n}>
      {i > 0 && n - nums[i - 1] > 1 && <span className="px-1">…</span>}
      <button type="button" aria-current={n === page ? 'page' : undefined} onClick={() => setPage(n)}
        aria-label={marks.includes(n) ? `Page ${n}, has something new` : undefined}
        className={`relative ${btn} ${n === page ? 'border-[#6366f1] bg-[#6366f1] text-white' : 'border-line bg-transparent text-text hover:bg-hover'}`}>{n}{marks.includes(n) && n !== page && <span aria-hidden="true" className="session-dot absolute -top-[4px] -right-[4px] !mr-0" />}</button>
    </React.Fragment>
  ));
  if (spread) {
    return (
      <nav aria-label={`${label} pages`} className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 px-4 py-[10px] text-[12.5px] text-muted [&_button]:font-medium!">
        <span>{back}</span><span className="flex flex-wrap justify-center items-center gap-[6px]">{numbers}</span><span className="text-right">{next}</span>
      </nav>
    );
  }
  return (
    <nav aria-label={`${label} pages`} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 border-t border-line text-[12.5px] text-muted">
      <span>Showing {(page - 1) * perPage + 1}–{Math.min(page * perPage, total)} of {total} {label}</span>
      <span className="flex items-center gap-[6px]">{back}{numbers}{next}</span>
    </nav>
  );
}

export const FileRule = ({ pdf = true }) => <span className="text-[11.5px] text-muted">Accepted: {pdf ? 'PDF, JPG or PNG' : 'JPG or PNG'} · up to 5 MB</span>;
