// Inquiries (redesign): inquiries arrive from the public form by themselves; Marketing logs the
// contacts it makes, then endorses to Admin; Admin assigns the Sales user and creates the applicant.
// The table has three statuses: New, Endorsed, Applicant. A lead that is not interested is archived
// with a reason (Admin Settings › Archive). Walk-ins and calls are still added by hand. The older page
// is no longer routed (/inquiries/older opens this page). Pieces: src/components/inquiries.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { FaArrowDown, FaArrowUp, FaSort, FaCircleCheck, FaCircleQuestion, FaEnvelopeCircleCheck, FaFileLines, FaInbox, FaMagnifyingGlass, FaPlus, FaShareNodes, FaUserPlus } from 'react-icons/fa6';
import { api } from '../lib/api';
import useRemote from '../lib/useRemote';
import useLiveRefresh from '../lib/useLiveRefresh';
import { useAuth } from '../context/AuthContext';
import useRecordNews, { markNewsSeen, newsPages } from '../lib/useRecordNews';
import { MetricCard, NewsDot, useDebounced, fmtDateTime, PageTurn, Pager, useAutoPosition, usePaged, useSlideOut } from '../components/redesign/ui';
import { CopyButton, Toast } from '../components/redesign/controls';
import InquiryPanel from '../components/inquiries/InquiryPanel';
import ShareForm from '../components/inquiries/ShareForm';
import WalkInForm from '../components/inquiries/WalkInForm';
import { FILTER_BOX, FILTER_INPUT, NEEDS_ACTION, NEW_HINT, RECENT_MS, STATUS, ageTone, agoText, brandLabel, daysAgo, locationLabel, sourceLabel } from '../components/inquiries/constants';
import EmptyArt from '../components/EmptyArt';
import { ClearButton } from '../components/Clearable';

// A column title sorts the table: first click A to Z, second Z to A, third back to the latest action first.
const COLUMNS = [
  { key: 'name', label: 'Inquirer', value: (r) => r.lead_name },
  { key: 'brand', label: 'Brand', value: brandLabel, cls: '@max-[560px]/table:hidden' },
  { key: 'location', label: 'Preferred location', value: locationLabel, cls: '@max-[860px]/table:hidden' },
  { key: 'source', label: 'Source', value: (r) => sourceLabel(r.source), cls: '@max-[700px]/table:hidden' },
  { key: 'status', label: 'Status', value: (r) => Object.keys(STATUS).indexOf(r.status) },
  { key: 'age', label: 'Age', value: (r) => -new Date(r.created_at).getTime() },
];
const GRID = 'grid gap-3 px-4 items-center grid-cols-[minmax(0,2.1fr)_minmax(0,1.1fr)_minmax(0,1.5fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_56px] @max-[860px]/table:grid-cols-[minmax(0,2.1fr)_minmax(0,1.1fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_56px] @max-[700px]/table:grid-cols-[minmax(0,2fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_56px] @max-[560px]/table:grid-cols-[minmax(0,2fr)_minmax(0,1.2fr)_48px]';
const SOURCES = [['form', 'Public form'], ['walk_in', 'Walk-in'], ['call', 'Call'], ['facebook', 'Facebook'], ['viber', 'Viber'], ['gmail', 'Email'], ['referral', 'Referral']];
const SHORTCUTS = 'Click a column title to sort · Keyboard: ↑ ↓ move in the table · Enter opens · Esc closes · Ctrl + Enter saves a contact';

export default function InquiriesBoard() {
  const { role } = useAuth();
  const navigate = useNavigate();
  const needs = NEEDS_ACTION[role] ?? '';
  const [view, setView] = useState(needs); // a status, 'form_week', or '' for all
  const [picked, setPicked] = useState(null);
  const [search, setSearch] = useState('');
  const searchQuery = useDebounced(search.trim());
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [brandId, setBrandId] = useState('');
  const [source, setSource] = useState('');
  const [sort, setSort] = useState('default');
  const [brands, setBrands] = useState([]);
  useEffect(() => { api.get('/public/form-config').then((r) => setBrands(r.data.brands)).catch(() => {}); }, []);
  const [adding, setAdding] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [toast, setToast] = useState(null);
  const say = (text, action) => setToast({ text, action });

  // The status is filtered here, not by the API, so the cards always count every status.
  const query = { per_page: 100, sort: 'recent', search: searchQuery || undefined, from: dateFrom || undefined, to: dateTo || undefined, date_basis: dateFrom || dateTo ? 'inquiry' : undefined, source: source || undefined, brand_id: brandId || undefined };
  const { data, loading, error, reload } = useRemote(() => api.get('/inquiries', query).then((r) => r.data), [JSON.stringify(query)]);
  useLiveRefresh(() => reload({ silent: true }));
  const rows = useMemo(() => (data ?? []).filter((r) => STATUS[r.status]), [data]);
  const inView = (r) => !view || (view === 'form_week' ? r.submitted_via === 'form' && daysAgo(r.created_at) <= 7 : r.status === view);
  const [sortKey, sortDir] = sort.split(':');
  const shown = useMemo(() => {
    const list = rows.filter(inView);
    const col = COLUMNS.find((c) => c.key === sortKey);
    if (!col) return list; // the API's order: the latest action first
    const way = sortDir === 'desc' ? -1 : 1;
    return [...list].sort((a, b) => { const x = col.value(a); const y = col.value(b); return way * (typeof x === 'number' ? x - y : String(x).localeCompare(String(y))); });
  }, [rows, view, sort]); // eslint-disable-line react-hooks/exhaustive-deps

  // The blue dot: new to this user until the lead is opened.
  const { newsOf, see } = useRecordNews('inquiry', data, reload);
  const open = (r) => { setPicked(r?.id ?? null); see(r); };

  // After an action the lead moves to the top of the table: go back to page 1, where it is.
  const [acted, setActed] = useState(0);
  const paged = usePaged(shown, `${JSON.stringify(query)}|${view}|${sort}|${acted}`);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  const selected = shown.find((r) => r.id === picked) ?? null;
  const { shown: detail, closing } = useSlideOut(selected);
  const { toolbar, board } = useAutoPosition(selected?.id);
  // Esc closes the details, unless a window is open on top of the page (it closes that one).
  useEffect(() => { const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('[role="dialog"]')) setPicked(null); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, []);

  const count = (s) => rows.filter((r) => r.status === s).length;
  const week = rows.filter((r) => daysAgo(r.created_at) <= 7);
  const formWeek = week.filter((r) => r.submitted_via === 'form').length;
  const toContact = rows.filter((r) => r.status === 'new' && r.contact_state === 'none').length;
  const cards = [
    // Admin receives a lead only once it is endorsed, so New is Marketing's card.
    ...(role === 'marketing' ? [{ key: 'new', icon: FaInbox, label: 'New', count: count('new'), hint: `${toContact} with no contact yet`, color: 'var(--tone-new)' }] : []),
    { key: 'endorsed', icon: FaUserPlus, label: role === 'admin' ? 'Endorsed, to create' : 'Endorsed', count: count('endorsed'), hint: role === 'admin' ? 'Assign a Sales user and create the applicant' : 'With Admin', color: 'var(--tone-endorsed)' },
    { key: 'converted', icon: FaCircleCheck, label: 'Applicant', count: count('converted'), hint: 'Already an applicant', color: 'var(--tone-applicant)' },
    { key: 'form_week', icon: FaFileLines, label: 'From the form this week', count: formWeek, hint: `Form ${formWeek} · walk-in/call ${week.length - formWeek}`, color: 'var(--tone-slate)' },
  ];
  const views = [...(role === 'marketing' ? [['new', 'New']] : []), ['endorsed', 'Endorsed'], ['converted', 'Applicant'], ['form_week', 'From the form this week']]
    .map(([k, l]) => [k, k === needs ? `Needs action (${l})` : l]);

  const filtered = Boolean(search || dateFrom || brandId || source);
  const clearFilters = () => { setSearch(''); setDateFrom(''); setDateTo(''); setBrandId(''); setSource(''); };
  const refresh = () => { setActed((n) => n + 1); return reload({ silent: true }); };

  // An endorsed lead leaves the New list: the row goes out, and the next lead opens by itself.
  const [leaving, setLeaving] = useState(null);
  const onEndorsed = (row, message) => {
    const at = shown.findIndex((r) => r.id === row.id);
    const next = shown[at + 1] ?? shown[at - 1] ?? null;
    say(message || `${row.lead_name} endorsed to Admin.`, view === 'new' ? { label: 'View', run: () => { setView('endorsed'); setPicked(row.id); } } : undefined);
    if (view !== 'new') { refresh(); return; }
    setLeaving(row.id);
    setTimeout(async () => { open(next); await reload({ silent: true }); setLeaving(null); }, 190);
  };

  // `goTo`: a lead whose page of the table is shown, until the filters have settled.
  const [goTo, setGoTo] = useState(null);
  const goToAt = goTo ? shown.findIndex((r) => r.id === goTo) : -1;
  useEffect(() => { if (goToAt >= 0) paged.setPage(Math.floor(goToAt / paged.perPage) + 1); }, [goToAt, JSON.stringify(query), view, sort]); // eslint-disable-line react-hooks/exhaustive-deps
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
    if (!rows.some((r) => r.id === askedLead.id)) setSearch(askedLead.lead_code ?? askedLead.lead_name);
    setPicked(askedLead.id);
    setGoTo(askedLead.id);
    markNewsSeen('inquiry', askedLead.id).then(() => reload({ silent: true })).catch(() => {});
  }, [askedLead, Boolean(data)]); // eslint-disable-line react-hooks/exhaustive-deps

  // ↑ ↓ move in the table (the open details follow); Enter or a click opens and closes a row.
  const table = useRef(null);
  const onRowKey = (e, i) => {
    const rowsOnPage = paged.slice;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(picked === rowsOnPage[i].id ? null : rowsOnPage[i]); return; }
    const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: rowsOnPage.length - 1 }[e.key];
    if (to === undefined || !rowsOnPage[to]) return;
    e.preventDefault();
    if (selected) open(rowsOnPage[to]);
    table.current?.querySelectorAll('[data-row]')[to]?.focus();
  };
  const tabRow = Math.max(0, paged.slice.findIndex((r) => r.id === picked));
  const elsewhere = view ? rows.length - shown.length : 0;

  return (
    // The left padding keeps the title clear of the sidebar's round collapse button.
    <div className="page-container @container/page w-full max-w-[1700px] mx-auto box-border px-[14px] min-[861px]:pl-[34px] min-[861px]:pr-[20px] pt-[18px] pb-[24px] flex flex-col gap-[18px]">
      <Toast toast={toast} onClose={() => setToast(null)} />
      <h1 className="m-0 text-[26px] leading-tight font-extrabold text-text uppercase tracking-[.02em]">Inquiries</h1>

      <div className="flex flex-wrap items-center justify-between gap-[12px]">
        <section aria-label="Inquiry summary" className="flex flex-wrap items-stretch gap-[10px] max-sm:w-full max-sm:grid max-sm:grid-cols-2 max-sm:[&>button]:min-w-0">
          {cards.map((x) => <MetricCard quiet key={x.key} icon={x.icon} label={x.label} count={loading && !data ? '–' : x.count} color={x.color} hint={x.hint} on={view === x.key} onClick={() => setView(view === x.key ? '' : x.key)} />)}
        </section>
        {/* Only Marketing adds inquiries and shares the form. */}
        {role === 'marketing' && (
          <div className="flex gap-[10px] flex-wrap items-center">
            <button type="button" className="ui-btn ui-btn-secondary ui-btn-sm" onClick={() => setAdding(true)}><FaPlus aria-hidden="true" /> Add walk-in or call</button>
            <button type="button" className="ui-btn ui-btn-primary ui-btn-sm" onClick={() => setSharing(true)}><FaShareNodes aria-hidden="true" /> Share form link / QR</button>
          </div>
        )}
      </div>

      <div ref={toolbar} className="flex flex-col gap-[8px]">
        <div className="flex flex-wrap items-center gap-[8px]">
          <label className={`flex-[1_1_240px] ${FILTER_BOX}`}><FaMagnifyingGlass aria-hidden="true" />
            <input aria-label="Search inquiries" placeholder="Search name, code, phone or email" value={search} onChange={(e) => setSearch(e.target.value)} className="flex-1 min-w-0 border-0 bg-transparent text-text text-[14px] outline-none placeholder:text-placeholder" />
            <ClearButton show={search} onClear={() => setSearch('')} what="search" />
          </label>
          <label className={FILTER_BOX}>Status
            <select value={view} onChange={(e) => setView(e.target.value)} className={FILTER_INPUT}>{views.map(([k, l]) => <option key={k} value={k}>{l}</option>)}<option value="">All statuses</option></select>
            <ClearButton show={view && view !== needs} onClear={() => setView(needs)} what="status" />
          </label>
          {/* Date range: "To" appears once "From" is set; clearing "From" clears both. */}
          <label className={FILTER_BOX}>From
            <input type="date" aria-label="From date" value={dateFrom} max={dateTo || undefined} onChange={(e) => { setDateFrom(e.target.value); if (!e.target.value) setDateTo(''); }} className={FILTER_INPUT} /></label>
          {dateFrom && <label className={`ui-fade ${FILTER_BOX}`}>To
            <input type="date" aria-label="To date" value={dateTo} min={dateFrom} onChange={(e) => setDateTo(e.target.value)} className={FILTER_INPUT} /></label>}
          <label className={FILTER_BOX}>Brand
            <select value={brandId} onChange={(e) => setBrandId(e.target.value)} className={FILTER_INPUT}><option value="">All brands</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
            <ClearButton show={brandId} onClear={() => setBrandId('')} what="brand" />
          </label>
          <label className={FILTER_BOX}>Source
            <select value={source} onChange={(e) => setSource(e.target.value)} className={FILTER_INPUT}><option value="">Any source</option>{SOURCES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
            <ClearButton show={source} onClear={() => setSource('')} what="source" />
          </label>
          {filtered && <button type="button" className="ui-btn ui-btn-tertiary" onClick={clearFilters}>Clear filters</button>}
          <button type="button" aria-label={SHORTCUTS} title={SHORTCUTS} className="ui-focus grid place-items-center w-[32px] h-[32px] rounded-full border-0 bg-transparent text-muted text-[15px] cursor-help hover:text-text"><FaCircleQuestion aria-hidden="true" /></button>
        </div>
        {view !== needs && needs && (
          <span className="text-[12.5px] text-muted">Showing {(views.find(([k]) => k === view)?.[1] ?? 'all statuses').toLowerCase()}. <button type="button" onClick={() => setView(needs)} className="ui-focus bg-transparent border-0 p-0 text-[12.5px] font-semibold text-primary-text cursor-pointer hover:underline">Back to needs action</button></span>
        )}
      </div>

      <div ref={board} className="flex flex-wrap gap-4 items-start">
        <div className="@container/table flex-[999_1_520px] min-w-0 border border-line rounded-[12px] bg-panel">
          <div ref={table} role="grid" aria-label="Inquiries" aria-rowcount={shown.length} aria-busy={loading}>
            <div role="row" className={`${GRID} sticky top-[var(--header-height,72px)] z-[5] min-h-[44px] rounded-t-[12px] border-b border-line bg-panel`}>
              {COLUMNS.map((c) => {
                const on = sortKey === c.key;
                return (
                  <span key={c.key} role="columnheader" aria-sort={on ? (sortDir === 'desc' ? 'descending' : 'ascending') : 'none'} className={`min-w-0 ${c.cls ?? ''}`}>
                    <button type="button" title={!on ? `Sort by ${c.label.toLowerCase()}` : sortDir === 'asc' ? 'Sort the other way' : 'Back to the latest action first'} onClick={() => setSort(!on ? `${c.key}:asc` : sortDir === 'asc' ? `${c.key}:desc` : 'default')}
                      className={`ui-focus inline-flex items-center gap-[5px] max-w-full p-0 border-0 bg-transparent text-[12.5px] font-semibold cursor-pointer hover:text-text ${on ? 'text-text' : 'text-muted'}`}>
                      <span className="truncate">{c.label}</span>{on && (sortDir === 'desc' ? <FaArrowDown aria-hidden="true" className="flex-none text-[10px]" /> : <FaArrowUp aria-hidden="true" className="flex-none text-[10px]" />)}{!on && <FaSort aria-hidden="true" className="flex-none text-[10px] opacity-50" />}
                    </button>
                  </span>
                );
              })}
            </div>

            {/* Always the height of 10 rows, so the table and the page buttons stay in place on a short page. */}
            <div role="rowgroup" className="min-h-[680px]">
            {error ? (
              <div role="alert" className="min-h-[inherit] flex flex-col items-center justify-center gap-3 p-10 text-center text-[13.5px] text-text-secondary">{error}<button type="button" className="ui-btn ui-btn-secondary" onClick={() => reload()}>Try again</button></div>
            ) : loading && !data ? <SkeletonRows /> : shown.length === 0 ? (
              <EmptyArt className="min-h-[inherit] pt-[72px]!" art={search ? 'search' : 'people'}
                title={search ? 'No *inquiries* found' : filtered ? 'No *leads* match your filters' : view === 'new' ? 'No *new leads* to work on' : view === 'endorsed' ? 'No *endorsed leads* right now' : view ? 'No *inquiries* in this status' : 'No *inquiries* yet'}
                text={filtered ? `${search ? 'Check the spelling, or try a code, phone number or email.' : 'Try another brand, source or date.'}${elsewhere > 0 ? ` ${elsewhere} ${elsewhere === 1 ? 'match is' : 'matches are'} in other statuses.` : ''}`
                  : view === 'new' ? 'New leads from the form, walk-ins and calls will show up here.'
                    : view === 'endorsed' ? 'Leads endorsed by Marketing will show up here.' : 'New leads will show up here as they come in.'}>
                {filtered && (
                  <>
                    {elsewhere > 0 && <button type="button" className="ui-btn ui-btn-secondary" onClick={() => setView('')}>Show all statuses</button>}
                    <button type="button" className="ui-btn ui-btn-tertiary" onClick={clearFilters}>Clear filters</button>
                  </>
                )}
              </EmptyArt>
            ) : <PageTurn paged={paged}>{paged.slice.map((r, i) => {
              const on = selected?.id === r.id;
              const [label, tone] = STATUS[r.status];
              const since = now - new Date(r.last_activity_at ?? r.created_at).getTime();
              const recent = since < RECENT_MS;
              const age = daysAgo(r.created_at);
              return (
                <div key={r.id} data-row role="row" aria-selected={on} tabIndex={i === tabRow ? 0 : -1} onClick={() => open(on ? null : r)} onKeyDown={(e) => { if (e.target === e.currentTarget) onRowKey(e, i); }}
                  className={`group/row relative ${GRID} h-[68px] border-b border-line cursor-pointer text-text transition-colors duration-150 outline-none focus-visible:shadow-[inset_0_0_0_2px_var(--primary-text)] ${leaving === r.id ? 'ui-row-out' : ''} ${on ? 'bg-[color-mix(in_srgb,var(--primary)_11%,transparent)]' : recent ? 'ui-row-new bg-[color-mix(in_srgb,var(--primary)_6%,transparent)] hover:bg-hover' : 'hover:bg-hover'}`}>
                  {on && <span aria-hidden="true" className="absolute left-0 top-0 bottom-0 w-[3px] bg-primary" />}
                  <span role="gridcell" className="flex flex-col gap-[2px] min-w-0">
                    <span className="flex items-center min-w-0 text-[14px] font-semibold"><NewsDot news={newsOf(r)} /><span className="truncate" title={r.lead_name}>{r.lead_name}</span></span>
                    <span className="flex items-center gap-x-[6px] h-[20px] overflow-hidden text-[12px] text-muted">
                      <span className="font-mono whitespace-nowrap">{r.lead_code}</span>
                      {recent && <span className="text-[11.5px] font-semibold text-primary-text whitespace-nowrap" title="Last action on this lead">{role === 'admin' && r.status === 'endorsed' ? 'Recent endorsed lead' : <><span className="@max-[700px]/table:hidden">Updated </span>{agoText(since)}</>}</span>}
                      {r.lead_code && <CopyButton value={r.lead_code} label="lead code" className="flex-none h-[20px] opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100" />}
                      {r.duplicate_of_inquiry_id && <span className="tone-amber tone-text font-semibold">Possible duplicate</span>}
                    </span>
                  </span>
                  <span role="gridcell" className={`text-[13px] truncate ${COLUMNS[1].cls}`} title={brandLabel(r)}>{brandLabel(r)}</span>
                  <span role="gridcell" className={`text-[13px] text-text-secondary truncate ${COLUMNS[2].cls}`} title={locationLabel(r)}>{locationLabel(r)}</span>
                  <span role="gridcell" className={`flex items-center gap-[7px] min-w-0 text-[13px] text-text-secondary ${COLUMNS[3].cls}`}>
                    <span className="truncate">{sourceLabel(r.source)}</span>
                    {r.submitted_via === 'form' && <span role="img" aria-label="Through the inquiry form" title="Through the inquiry form" className="flex-none text-[12px] text-muted"><FaFileLines aria-hidden="true" /></span>}
                    {r.email_confirmed_at && <span role="img" aria-label="Email confirmed" title="Email confirmed" className="flex-none text-[13px] text-muted"><FaEnvelopeCircleCheck aria-hidden="true" /></span>}
                  </span>
                  <span role="gridcell" className="flex flex-col items-start gap-[3px] min-w-0"><span className={`tone-badge ${tone}`}>{label}</span>{r.status === 'new' && <span className="text-[12px] text-muted truncate max-w-full">{NEW_HINT[r.contact_state] ?? NEW_HINT.none}</span>}</span>
                  <span role="gridcell" title={`Received ${fmtDateTime(r.created_at)}`} className={`text-[13px] font-semibold tabular-nums ${ageTone(age)}`}>{age} d</span>
                </div>
              );
            })}</PageTurn>}
            </div>
          </div>
          {!error && <Pager paged={paged} label="inquiries" marks={newsPages(shown, newsOf)} />}
        </div>
        <InquiryPanel row={detail} closing={closing} role={role} onClose={() => setPicked(null)} onEndorsed={onEndorsed} onDone={(m, goTo) => { say(m); refresh(); if (goTo) navigate(goTo); }} />
      </div>

      {adding && <WalkInForm onClose={() => setAdding(false)} onSaved={(m, id, endorsed) => { setAdding(false); say(m, endorsed ? { label: 'View', run: () => { setView('endorsed'); setPicked(id); } } : undefined); if (!endorsed) { setView('new'); setPicked(id); } refresh(); }} />}
      {sharing && <ShareForm onClose={() => setSharing(false)} onWalkIn={() => { setSharing(false); setAdding(true); }} />}
    </div>
  );
}

const SkeletonRows = () => (
  <div role="status" aria-label="Loading inquiries">
    {Array.from({ length: 10 }, (_, i) => (
      <div key={i} className={`${GRID} h-[68px] border-b border-line`}>
        <span className="flex flex-col gap-[7px]"><span className="ui-skeleton h-[13px] w-[60%]" /><span className="ui-skeleton h-[10px] w-[35%]" /></span>
        <span className={`ui-skeleton h-[12px] w-[70%] ${COLUMNS[1].cls}`} /><span className={`ui-skeleton h-[12px] w-[80%] ${COLUMNS[2].cls}`} /><span className={`ui-skeleton h-[12px] w-[60%] ${COLUMNS[3].cls}`} />
        <span className="ui-skeleton h-[20px] w-[74px]" /><span className="ui-skeleton h-[12px] w-[28px]" />
      </div>
    ))}
  </div>
);
