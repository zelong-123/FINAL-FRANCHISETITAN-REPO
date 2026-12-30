// Inquiries (redesign): inquiries arrive from the public form by themselves; Marketing logs the
// contacts it makes, then endorses to Admin; Admin assigns the Sales user and creates the applicant.
// The table has three statuses: New, Endorsed, Applicant, shown in groups by what to do next. A lead that is not interested is archived
// with a reason (Admin Settings › Archive). Walk-ins and calls are still added by hand. The older page
// is no longer routed (/inquiries/older opens this page). Pieces: src/components/inquiries.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FaArrowDown, FaArrowUp, FaChevronDown, FaCircleQuestion, FaFilter, FaPlus, FaShareNodes, FaSort } from 'react-icons/fa6';
import { api } from '../lib/api';
import useRemote from '../lib/useRemote';
import useLiveRefresh from '../lib/useLiveRefresh';
import { useAuth } from '../context/AuthContext';
import useRecordNews, { markNewsSeen, newsPages } from '../lib/useRecordNews';
import { NewsDot, useDebounced, fmtDate, fmtDateTime, PageTurn, Pager, useAutoPosition, usePaged, useSlideOut } from '../components/redesign/ui';
import { CopyButton, Toast } from '../components/redesign/controls';
import MetricStrip from '../components/redesign/MetricStrip';
import ChartDates from '../components/dashboard/ChartDates';
import ProfileIcon from '../components/ProfileIcon';
import InquiryPanel from '../components/inquiries/InquiryPanel';
import ShareForm from '../components/inquiries/ShareForm';
import WalkInForm from '../components/inquiries/WalkInForm';
import { FORM_GROUP, GROUPS, NEEDS_ACTION, NEW_HINT, RECENT_MS, STATUS, ageText, ageTone, agoText, brandLabel, daysAgo, locationLabel, missingFor, nextStep, sourceLabel } from '../components/inquiries/constants';
import EmptyArt from '../components/EmptyArt';
import { ClearButton } from '../components/Clearable';

// A column title sorts the table: first click A to Z, second Z to A, third back to the latest action first.
const COLUMNS = [
  { key: 'name', label: 'Inquirer', value: (r) => r.lead_name },
  { key: 'brand', label: 'Brand', value: brandLabel, cls: '@max-[600px]/table:hidden' },
  { key: 'source', label: 'Source', value: (r) => sourceLabel(r.source), cls: '@max-[730px]/table:hidden' },
  { key: 'status', label: 'Status', value: (r) => Object.keys(STATUS).indexOf(r.status) },
  { key: 'age', label: 'Age', value: (r) => -new Date(r.created_at).getTime(), cls: '@max-[480px]/table:hidden' },
];
const GRID = 'grid gap-[12px] px-[16px] items-center grid-cols-[minmax(0,1.75fr)_minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.15fr)_66px_76px] @max-[730px]/table:grid-cols-[minmax(0,1.7fr)_minmax(0,1.1fr)_minmax(0,1.15fr)_66px_76px] @max-[600px]/table:grid-cols-[minmax(0,1.7fr)_minmax(0,1.1fr)_66px_76px] @max-[480px]/table:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_72px]';
const SOURCES = [['form', 'Public form'], ['walk_in', 'Walk-in'], ['call', 'Call'], ['facebook', 'Facebook'], ['viber', 'Viber'], ['gmail', 'Email'], ['referral', 'Referral']];
const SHORTCUTS = 'Click a column title to sort · Keyboard: ↑ ↓ move in the table · Enter opens · Esc closes · Ctrl + Enter saves a contact';

const TOOL = 'min-h-[40px]! rounded-[10px]! border-input-line! bg-input-bg';
const FILTER = 'filter-box flex items-center gap-2 min-h-[40px] pl-[12px] pr-[8px] rounded-[10px] border border-input-line bg-input-bg text-muted text-[13px]';
const FILTER_SELECT = 'border-0 bg-transparent text-text text-[13px] font-medium outline-none cursor-pointer [&>option]:bg-panel [&>option]:text-text';

export default function InquiriesBoard() {
  const { role } = useAuth();
  const navigate = useNavigate();
  const needs = NEEDS_ACTION[role] ?? '';
  const [view, setView] = useState(needs); // a status, 'form_week', or '' for all
  const [picked, setPicked] = useState(null);
  const [search, setSearch] = useState('');
  const searchQuery = useDebounced(search.trim());
  const [dates, setDates] = useState(null); // { from, to, preset } or null for any date
  const [more, setMore] = useState(false); // the brand and source filters
  const [brandId, setBrandId] = useState('');
  const [source, setSource] = useState('');
  const [sort, setSort] = useState('default');
  const [brands, setBrands] = useState([]);
  useEffect(() => { api.get('/public/form-config').then((r) => setBrands(r.data.brands)).catch(() => {}); }, []);
  const [adding, setAdding] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [toast, setToast] = useState(null);
  const say = (text, action) => setToast({ text, action });

  // The status is filtered here, not by the API, so the numbers at the top always count every status.
  const query = { per_page: 100, sort: 'recent', search: searchQuery || undefined, from: dates?.from, to: dates?.to, date_basis: dates ? 'inquiry' : undefined, source: source || undefined, brand_id: brandId || undefined };
  const { data, loading, error, reload } = useRemote(() => api.get('/inquiries', query).then((r) => r.data), [JSON.stringify(query)]);
  useLiveRefresh(() => reload({ silent: true }));
  const rows = useMemo(() => (data ?? []).filter((r) => STATUS[r.status]), [data]);
  const fromForm = (r) => r.submitted_via === 'form' && daysAgo(r.created_at) <= 7;
  const [sortKey, sortDir] = sort.split(':');
  const sorted = useMemo(() => {
    const col = COLUMNS.find((c) => c.key === sortKey);
    if (!col) return rows; // the API's order: the latest action first
    const way = sortDir === 'desc' ? -1 : 1;
    return [...rows].sort((a, b) => { const x = col.value(a); const y = col.value(b); return way * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))); });
  }, [rows, sort]); // eslint-disable-line react-hooks/exhaustive-deps

  // Every group is in the table, one after the other. The chosen number only brings its groups to the top;
  // "From the form this week" becomes a group of its own there. A group is folded only by hand,
  // except the applicants for Admin: folded until the Applicant number is chosen, the group is opened or something is searched.
  const [byHand, setByHand] = useState({}); // { group: true when folded }
  const isFolded = (g) => byHand[g.key] ?? (role === 'admin' && g.key === 'applicant' && view !== 'converted' && !searchQuery);
  const pickNumber = (key) => { setByHand({}); setView(key); };
  const groups = useMemo(() => {
    const all = GROUPS[role] ?? GROUPS.admin;
    if (view === 'form_week') {
      const rest = sorted.filter((r) => !fromForm(r));
      return [{ ...FORM_GROUP, rows: sorted.filter(fromForm) }, ...all.map((g) => ({ ...g, rows: rest.filter(g.has) }))].filter((g) => g.rows.length);
    }
    const mine = (g) => Boolean(view) && g.view === view;
    return [...all.filter(mine), ...all.filter((g) => !mine(g))].map((g) => ({ ...g, rows: sorted.filter(g.has) })).filter((g) => g.rows.length);
  }, [role, sorted, view]);
  // Every row that is not folded, in the order of the table: ten a page, whatever their group.
  const shown = useMemo(() => groups.flatMap((g) => (isFolded(g) ? [] : g.rows)), [groups, byHand, role, view, searchQuery]); // eslint-disable-line react-hooks/exhaustive-deps

  // The blue dot: new to this user until the lead is opened.
  const { newsOf, see } = useRecordNews('inquiry', data, reload);
  const open = (r) => { setPicked(r?.id ?? null); see(r); };

  // After an action the lead moves to the top of its group: go back to page 1.
  const [acted, setActed] = useState(0);
  const paged = usePaged(shown, `${JSON.stringify(query)}|${view}|${sort}|${acted}`);
  // What is on this page: the groups with a row on it, and a folded one where its rows would be.
  const from = (paged.page - 1) * paged.perPage;
  const onPage = new Set(paged.slice.map((r) => r.id));
  const parts = groups.reduce((list, g) => {
    const at = list.at;
    if (isFolded(g)) return (at >= from && (at < from + paged.perPage || paged.page === paged.pages)) ? { at, items: [...list.items, { ...g, at, slice: [] }] } : list;
    const slice = g.rows.filter((r) => onPage.has(r.id));
    return { at: at + g.rows.length, items: slice.length ? [...list.items, { ...g, at, slice }] : list.items };
  }, { at: 0, items: [] }).items;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const selected = shown.find((r) => r.id === picked) ?? null;
  const { shown: detail, closing } = useSlideOut(selected);
  const { toolbar, board } = useAutoPosition(selected?.id);
  // Esc closes the details, unless a window is open on top of the page (it closes that one).
  useEffect(() => { const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) setPicked(null); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, []);

  const count = (key) => rows.filter((r) => r.status === key).length;
  const metrics = [
    // Admin receives a lead only once it is endorsed, so New is Marketing's number.
    ...(role === 'marketing' ? [{ key: 'new', label: 'New', count: count('new'), caption: 'To contact or endorse', color: 'var(--tone-new)' }] : []),
    { key: 'endorsed', label: role === 'admin' ? 'Endorsed, to create' : 'Endorsed', count: count('endorsed'), caption: role === 'admin' ? 'No Sales user yet' : 'With Admin', color: 'var(--tone-endorsed)' },
    { key: 'converted', label: 'Applicant', count: count('converted'), caption: 'Already an applicant', color: '#818cf8' },
    { key: 'form_week', label: 'From the form this week', count: rows.filter(fromForm).length, caption: role === 'marketing' ? 'Sent through the inquiry form' : 'Endorsed leads from the form', color: 'var(--tone-amber)' },
  ].map((x) => (loading && !data ? { ...x, count: '–' } : x));

  const filtered = Boolean(search || dates || brandId || source);
  const extra = [brandId, source].filter(Boolean).length;
  const clearFilters = () => { setSearch(''); setDates(null); setBrandId(''); setSource(''); };
  const refresh = () => { setActed((n) => n + 1); return reload({ silent: true }); };

  // An endorsed lead leaves the New list: the row goes out, and the next lead opens by itself.
  const [leaving, setLeaving] = useState(null);
  const onEndorsed = (row, message) => {
    const left = shown.filter((r) => r.status === 'new');
    const at = left.findIndex((r) => r.id === row.id);
    const next = left[at + 1] ?? left[at - 1] ?? null;
    say(message || `${row.lead_name} endorsed to Admin.`, view === 'new' ? { label: 'View', run: () => { pickNumber('endorsed'); setPicked(row.id); setGoTo(row.id); } } : undefined);
    if (view !== 'new') { refresh(); return; }
    setLeaving(row.id);
    setTimeout(async () => { open(next); await reload({ silent: true }); setLeaving(null); if (next) setTimeout(() => table.current?.querySelector(`[data-row="${next.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }), 60); }, 190);
  };

  // `goTo`: a lead whose page of the table is shown, until the filters have settled.
  const [goTo, setGoTo] = useState(null);
  const goToAt = goTo ? shown.findIndex((r) => r.id === goTo) : -1;
  useEffect(() => { if (goToAt >= 0) paged.setPage(Math.floor(goToAt / paged.perPage) + 1); }, [goToAt, JSON.stringify(query), view, sort, acted]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!goTo) return undefined; const t = setTimeout(() => setGoTo(null), 2500); return () => clearTimeout(t); }, [goTo]);
  // From the bell: the inquiry opens by itself, whatever was filtered.
  const location = useLocation();
  const asked = Number(location.state?.focusInquiryId) || null;
  const [askedLead, setAskedLead] = useState(null);
  useEffect(() => {
    if (!asked) return;
    navigate(location.pathname, { replace: true, state: null });
    api.get(`/inquiries/${asked}`).then(({ data: lead }) => {
      if (lead.archived_at) say(`${lead.lead_name} is in the archive.`);
      else setAskedLead(lead);
    }).catch(() => say(role === 'marketing' ? 'That inquiry can no longer be opened.' : 'That inquiry is still with Marketing. It appears here once it is endorsed.'));
  }, [asked]); // eslint-disable-line react-hooks/exhaustive-deps
  // Once the list is here too: a lead outside of the latest 100 is searched by its code.
  useEffect(() => {
    if (!askedLead || !data) return;
    setAskedLead(null);
    clearFilters();
    setSort('default');
    setView(askedLead.status);
    setByHand({});
    if (!rows.some((r) => r.id === askedLead.id)) setSearch(askedLead.lead_code ?? askedLead.lead_name);
    setPicked(askedLead.id);
    setGoTo(askedLead.id);
    markNewsSeen('inquiry', askedLead.id).then(() => reload({ silent: true })).catch(() => {});
  }, [askedLead, Boolean(data)]); // eslint-disable-line react-hooks/exhaustive-deps

  // ↑ ↓ move in the table (the open details follow); Enter or a click opens and closes a row.
  const table = useRef(null);
  const onRowKey = (e, r) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(picked === r.id ? null : r); return; }
    const all = [...table.current.querySelectorAll('[data-row]')];
    const at = all.indexOf(e.currentTarget);
    const to = all[{ ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: all.length - 1 }[e.key]];
    if (!to) return;
    e.preventDefault();
    if (selected) open(shown.find((x) => x.id === Number(to.dataset.row)));
    to.focus();
  };
  const rowProps = { role, now, newsOf, leaving, picked: selected?.id ?? null, onOpen: (r) => open(selected?.id === r.id ? null : r), onKey: onRowKey };

  return (
    // The left padding keeps the title clear of the sidebar's round collapse button.
    <div className="page-container @container/page w-full max-w-[1700px] mx-auto box-border px-[14px] min-[861px]:pl-[34px] min-[861px]:pr-[20px] pt-[18px] pb-[24px] flex flex-col gap-[18px]">
      <Toast toast={toast} onClose={() => setToast(null)} />
      <h1 className="m-0 text-[26px] leading-tight font-extrabold text-text uppercase tracking-[.02em]">Inquiries</h1>

      <MetricStrip compact label="Inquiry summary" items={metrics} value={view} onPick={pickNumber}>
        {/* Only Marketing adds inquiries and shares the form. */}
        {role === 'marketing' && (
          <div className="flex-none flex flex-wrap gap-[8px] pb-[8px]">
            <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm rounded-[6px]!" onClick={() => setAdding(true)}><FaPlus aria-hidden="true" /> Add walk-in or call</button>
            <button type="button" className="ui-btn ui-btn-primary ui-btn-sm rounded-[6px]!" onClick={() => setSharing(true)}><FaShareNodes aria-hidden="true" /> Share form link / QR</button>
          </div>
        )}
      </MetricStrip>

      <div ref={board} className="flex flex-wrap gap-[14px] items-start">
        <div className="@container/table flex-[999_1_520px] min-w-0 border border-line rounded-[12px] bg-panel overflow-clip">
          <div ref={toolbar} className="flex flex-wrap items-center gap-[8px] p-[12px_16px] border-b border-line">
            <label className={`flex-[1_1_160px] min-w-[160px] ${FILTER}`}>Search
              <input aria-label="Search inquiries" placeholder="Name, code, phone, email" value={search} onChange={(e) => { setSearch(e.target.value); setByHand({}); }} className="flex-1 min-w-0 border-0 bg-transparent text-text text-[14px] outline-none" />
              <ClearButton show={search} onClear={() => setSearch('')} what="search" />
            </label>
            <span className="ml-auto flex flex-wrap items-center gap-[8px]">
              {filtered && <button type="button" className={`${more ? '@max-[720px]/table:hidden' : ''} whitespace-nowrap ui-focus px-[4px] border-0 bg-transparent text-[12.5px] font-medium text-text-secondary underline underline-offset-[3px] cursor-pointer hover:text-text`} onClick={clearFilters}>Clear filters</button>}
              {/* Brand and source slide out beside the button, in the same row. */}
              <span id="inquiry-filters" inert={!more} className={`grid transition-[grid-template-columns,opacity,margin] duration-[240ms] ease-[cubic-bezier(.4,0,.2,1)] motion-reduce:transition-none ${more ? 'grid-cols-[1fr]' : 'grid-cols-[0fr] opacity-0 -mr-[8px] max-sm:hidden'}`}>
                <span className="min-w-0 overflow-hidden flex max-sm:flex-wrap gap-[8px]">
                  <label className={`flex-none ${FILTER}`}>
                    <select aria-label="Brand" value={brandId} onChange={(e) => setBrandId(e.target.value)} className={FILTER_SELECT}><option value="">All brands</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
                    <ClearButton show={brandId} onClear={() => setBrandId('')} what="brand" />
                  </label>
                  <label className={`flex-none ${FILTER}`}>
                    <select aria-label="Source" value={source} onChange={(e) => setSource(e.target.value)} className={FILTER_SELECT}><option value="">Any source</option>{SOURCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
                    <ClearButton show={source} onClear={() => setSource('')} what="source" />
                  </label>
                </span>
              </span>
              <ChartDates title="the inquiries" anyDate value={dates} onChange={setDates} className={TOOL} />
              <button type="button" aria-expanded={more} aria-controls="inquiry-filters" title={more ? 'Hide the brand and source filters' : 'Brand and source'} onClick={() => setMore(!more)}
                className={`ui-focus inline-flex items-center gap-[7px] px-[11px] border text-[12.5px] font-semibold text-text-secondary cursor-pointer transition-colors hover:text-text hover:border-line-strong! ${TOOL}`}><FaFilter aria-hidden="true" className="text-[11px]" /> <span className={more ? '@max-[720px]/table:hidden' : ''}>{more ? 'Less' : 'More filters'}</span>{extra > 0 && <span className="text-primary-text tabular-nums">{extra}</span>}</button>
              <button type="button" aria-label={SHORTCUTS} title={SHORTCUTS} className={`${more ? '@max-[720px]/table:hidden' : ''} ui-focus grid place-items-center w-[28px] h-[28px] rounded-full border-0 bg-transparent text-muted text-[14px] cursor-help hover:text-text`}><FaCircleQuestion aria-hidden="true" /></button>
            </span>
          </div>
          <div ref={table} role="grid" aria-label="Inquiries" aria-busy={loading}>
            <div role="row" className={`${GRID} sticky top-[var(--header-height,72px)] z-[5] min-h-[42px] border-b border-line bg-panel`}>
              {COLUMNS.map((c) => {
                const on = sortKey === c.key;
                return (
                  <span key={c.key} role="columnheader" aria-sort={on ? (sortDir === 'desc' ? 'descending' : 'ascending') : 'none'} className={`min-w-0 ${c.cls ?? ''}`}>
                    <button type="button" title={!on ? `Sort by ${c.label.toLowerCase()}` : sortDir === 'asc' ? 'Sort the other way' : 'Back to the latest action first'} onClick={() => setSort(!on ? `${c.key}:asc` : sortDir === 'asc' ? `${c.key}:desc` : 'default')}
                      className={`ui-focus inline-flex items-center gap-[5px] max-w-full p-0 border-0 bg-transparent text-[12.5px] font-medium cursor-pointer hover:text-text ${on ? 'text-text' : 'text-muted'}`}>
                      <span className="truncate">{c.label}</span>{on && (sortDir === 'desc' ? <FaArrowDown aria-hidden="true" className="flex-none text-[10px]" /> : <FaArrowUp aria-hidden="true" className="flex-none text-[10px]" />)}{!on && <FaSort aria-hidden="true" className="flex-none text-[10px] opacity-50" />}
                    </button>
                  </span>
                );
              })}
              <span role="columnheader" className="inline-flex items-center justify-end pt-[3px] text-[12.5px] font-medium text-muted">Action</span>
            </div>

            {/* Never shorter than this, so the page stays in place when a filter leaves a few rows. */}
            <div className="min-h-[520px]">
              {error ? (
                <div role="alert" className="min-h-[inherit] flex flex-col items-center justify-center gap-3 p-10 text-center text-[13.5px] text-text-secondary">{error}<button type="button" className="ui-btn ui-btn-secondary" onClick={() => reload()}>Try again</button></div>
              ) : loading && !data ? <SkeletonRows /> : (
                <>
                  {!groups.length && (
                    <EmptyArt className="min-h-[360px] pt-[40px]!" art={search ? 'search' : 'people'}
                      title={search ? 'No *inquiries* found' : filtered ? 'No *leads* match your filters' : role === 'admin' ? 'No *endorsed leads* right now' : 'No *inquiries* yet'}
                      text={filtered ? (search ? 'Check the spelling, or try a code, phone number or email.' : 'Try another brand, source or date.')
                        : role === 'admin' ? 'Leads endorsed by Marketing will show up here.' : 'New leads from the form, walk-ins and calls will show up here.'}>
                      {filtered && <button type="button" className="ui-btn ui-btn-tertiary" onClick={clearFilters}>Clear filters</button>}
                    </EmptyArt>
                  )}
                  <PageTurn paged={paged}>{parts.map((g) => (
                    <Group key={g.key} group={g} open={!isFolded(g)} rowProps={rowProps}
                      onToggle={(open) => { setByHand((f) => ({ ...f, [g.key]: !open })); if (open) paged.setPage(Math.floor(g.at / paged.perPage) + 1); }} />
                  ))}</PageTurn>
                </>
              )}
            </div>
          </div>
          {!error && paged.pages > 1 && <Pager paged={paged} spread label="Inquiries" marks={newsPages(shown, newsOf)} />}
        </div>
        <InquiryPanel row={detail} closing={closing} role={role} onClose={() => setPicked(null)} onEndorsed={onEndorsed} onDone={(m, goTo) => { say(m); refresh(); if (goTo) navigate(goTo); }} />
      </div>

      {adding && <WalkInForm onClose={() => setAdding(false)} onSaved={(m, id, endorsed) => { setAdding(false); say(m, endorsed ? { label: 'View', run: () => { setView('endorsed'); setPicked(id); } } : undefined); if (!endorsed) { setView('new'); setPicked(id); } refresh(); }} />}
      {sharing && <ShareForm onClose={() => setSharing(false)} onWalkIn={() => { setSharing(false); setAdding(true); }} />}
    </div>
  );
}

/** One group: its title folds and opens it, sliding. Shows the rows of it that are on this page (`slice`). */
function Group({ group, open, onToggle, rowProps }) {
  const [move, setMove] = useState(''); // in | out, only after a click
  useEffect(() => {
    if (move !== 'out') return undefined;
    const t = setTimeout(() => { setMove(''); onToggle(false); }, 190);
    return () => clearTimeout(t);
  }, [move]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = () => { if (open) setMove('out'); else { setMove('in'); onToggle(true); } };
  const down = open && move !== 'out';
  return (
    <div role="rowgroup" aria-label={group.label}>
      <button type="button" aria-expanded={down} onClick={toggle} className="ui-focus w-full min-h-[42px] px-[16px] flex items-center gap-[10px] border-0 border-b border-line bg-surface-subtle text-left text-text cursor-pointer transition-colors hover:bg-hover">
        <FaChevronDown aria-hidden="true" className={`flex-none text-[10px] text-muted transition-transform duration-200 ${down ? '' : '-rotate-90'}`} />
        <span className="flex-none text-[13px] font-semibold">{group.label}</span><span className="flex-none text-[12.5px] text-muted tabular-nums">{group.rows.length}</span>
        {!down && group.rows.some((r) => rowProps.newsOf(r)) && <NewsDot news="Something new in this group" />}
        <span className="ml-auto min-w-0 truncate text-[12.5px] text-muted @max-[480px]/table:hidden">{group.note}</span>
      </button>
      {open && (
        <div className={`grid ${move === 'out' ? 'ui-fold-out' : move === 'in' ? 'ui-fold-in' : ''}`} onAnimationEnd={(e) => { if (e.target === e.currentTarget && move === 'in') setMove(''); }}>
          <div className={`min-h-0 min-w-0 ${move ? 'overflow-hidden' : ''}`}>
            {group.slice.map((r, i) => <LeadRow key={r.id} r={r} first={i === 0} {...rowProps} />)}
          </div>
        </div>
      )}
    </div>
  );
}

const two = 'flex flex-col gap-[1px] min-w-0 text-[13px] text-text-secondary';
const sub = 'text-[12px] text-muted truncate';
function LeadRow({ r, first, role, now, newsOf, leaving, picked, onOpen, onKey }) {
  const on = picked === r.id;
  const [label, tone] = STATUS[r.status];
  const since = now - new Date(r.last_activity_at ?? r.created_at).getTime();
  const recent = since < RECENT_MS;
  const age = daysAgo(r.created_at);
  const step = nextStep(r, role);
  const hint = r.status === 'new' ? NEW_HINT[r.contact_state] ?? NEW_HINT.none : r.status === 'endorsed' ? (missingFor(r) || (role === 'admin' ? 'Ready to create' : 'With Admin')) : r.applicant?.applicant_code;
  return (
    <div data-row={r.id} role="row" aria-selected={on} tabIndex={on || (picked == null && first) ? 0 : -1} onClick={() => onOpen(r)} onKeyDown={(e) => { if (e.target === e.currentTarget) onKey(e, r); }}
      className={`group/row relative ${GRID} min-h-[62px] scroll-mt-[calc(var(--header-height,72px)+90px)] scroll-mb-[12px] py-[9px] border-b border-line cursor-pointer text-text transition-colors duration-150 outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--primary-text)] ${leaving === r.id ? 'ui-row-out' : ''} ${on ? 'bg-[color-mix(in_srgb,var(--primary)_13%,transparent)]' : recent ? 'ui-row-new bg-[color-mix(in_srgb,var(--primary)_5%,transparent)] hover:bg-hover' : 'hover:bg-hover'}`}>
      <span role="gridcell" className="flex items-center gap-[12px] min-w-0">
        <ProfileIcon size={36} className="@max-[400px]/table:hidden" />
        <span className="flex flex-col min-w-0">
          <span className="flex items-center min-w-0 text-[14px] font-semibold"><NewsDot news={newsOf(r)} /><span className="truncate" title={r.lead_name}>{r.lead_name}</span></span>
          <span className="flex items-center gap-x-[6px] h-[18px] overflow-hidden text-[12px] text-muted">
            <span className="whitespace-nowrap">{r.lead_code}</span>
            {r.duplicate_of_inquiry_id ? <span className="tone-amber tone-text whitespace-nowrap">Possible duplicate</span>
              : recent && <span className="text-primary-text whitespace-nowrap @max-[900px]/table:hidden" title="Last action on this lead">{role === 'admin' && r.status === 'endorsed' ? 'Recent endorsed lead' : `Updated ${agoText(since)}`}</span>}
            {r.lead_code && <CopyButton value={r.lead_code} label="lead code" className="flex-none h-[18px]! opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100" />}
          </span>
        </span>
      </span>
      <span role="gridcell" className={`${two} ${COLUMNS[1].cls}`}><span className="truncate" title={brandLabel(r)}>{brandLabel(r)}</span><span className={sub} title={locationLabel(r)}>{r.preferred_location?.city ?? locationLabel(r)}</span></span>
      <span role="gridcell" className={`${two} ${COLUMNS[2].cls}`}><span className="truncate">{sourceLabel(r.source)}</span><span className={sub}>{r.submitted_via === 'form' ? 'Inquiry form' : 'Added by staff'}</span></span>
      <span role="gridcell" className={two}>
        <span className={`inline-flex items-center gap-[7px] ${tone}`}><span aria-hidden="true" className="flex-none w-[7px] h-[7px] rounded-full bg-[var(--tone)]" /><span className="truncate">{label}</span></span>
        {hint && <span className={r.status === 'endorsed' && missingFor(r) ? 'tone-amber tone-text text-[12px] truncate' : sub} title={hint}>{hint}</span>}
      </span>
      <span role="gridcell" title={`Received ${fmtDateTime(r.created_at)}`} className={`${two} whitespace-nowrap tabular-nums ${COLUMNS[4].cls}`}><span className={r.status === 'converted' ? '' : ageTone(age)}>{ageText(age)}</span><span className={sub}>{fmtDate(r.created_at).replace(/,? \d{4}$/, '')}</span></span>
      {/* The click goes on to the row, which opens the details. */}
      <span role="gridcell" className="text-right"><button type="button" tabIndex={-1} aria-label={`${step}: ${r.lead_name}`} aria-expanded={on} className={`ui-focus w-[74px] min-h-[32px] rounded-[6px] border bg-transparent text-[12.5px] font-medium text-text cursor-pointer transition-colors hover:bg-hover ${on ? 'border-primary' : 'border-line-strong'}`}>{step}</button></span>
    </div>
  );
}

const SkeletonRows = () => (
  <div role="status" aria-label="Loading inquiries">
    {Array.from({ length: 9 }, (_, i) => (
      <div key={i} className={`${GRID} h-[62px] border-b border-line`}>
        <span className="flex items-center gap-[12px]"><span className="ui-skeleton flex-none w-[36px] h-[36px] rounded-full!" /><span className="flex-1 flex flex-col gap-[7px]"><span className="ui-skeleton h-[13px] w-[70%]" /><span className="ui-skeleton h-[10px] w-[45%]" /></span></span>
        <span className={`ui-skeleton h-[12px] w-[70%] ${COLUMNS[1].cls}`} /><span className={`ui-skeleton h-[12px] w-[60%] ${COLUMNS[2].cls}`} />
        <span className="ui-skeleton h-[12px] w-[60%]" /><span className={`ui-skeleton h-[12px] w-[44px] ${COLUMNS[4].cls}`} /><span className="ui-skeleton h-[30px] w-[74px]" />
      </div>
    ))}
  </div>
);
