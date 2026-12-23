// Inquiries (redesign): inquiries arrive from the public form by themselves; Marketing logs the
// contacts it makes, then endorses to Admin; Admin assigns the Sales user and creates the applicant.
// The table has three statuses: New, Endorsed, Applicant. A lead that is not interested is archived
// with a reason (Admin Settings › Archive). Walk-ins and calls are still added by hand. Canvas: "Inquiries — Marketing view". The older page stays at /inquiries/older.
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate } from 'react-router-dom';
import { api, firstValidationMessage } from '../lib/api';
import useRemote from '../lib/useRemote';
import { useAuth } from '../context/AuthContext';
import { LoadingState, Modal, Notice } from '../components/ApiUi';
import { Button, Card, Chip, MetricCard, useDebounced, SectionTitle, fmtDate, fmtDateTime, Pager, usePaged, PANEL_STICKY, usePanelInView } from '../components/redesign/ui';
import { FaCheck, FaCircleCheck, FaCopy, FaDownload, FaEnvelope, FaFacebook, FaFileLines, FaInbox, FaInstagram, FaLink, FaPersonWalking, FaPlus, FaShareNodes, FaTelegram, FaUserGroup, FaUserPlus, FaViber, FaXmark } from 'react-icons/fa6';
import ContactLog, { CHANNEL_LABEL, INQUIRY_OUTCOMES, OUTCOME_LABEL } from '../components/redesign/ContactLog';

const STATUS = {
  new: ['New', 'bg-[rgba(99,102,241,.16)] text-[#6366f1]'], endorsed: ['Endorsed', 'bg-[rgba(168,85,247,.16)] text-[#a855f7]'],
  converted: ['Applicant', 'bg-[rgba(34,197,94,.15)] text-[#16a34a]'],
};
// What a New lead still needs, under its status (from its contact log, `contact_state`).
const NEW_HINT = { none: 'No contact yet', reached: 'Ready to endorse', not_interested: 'Not interested' };
const RECENT_MS = 60 * 60_000; // a lead worked on within the hour is highlighted, at the top of the table
const agoText = (ms) => (ms < 60_000 ? 'just now' : `${Math.floor(ms / 60_000)} min ago`);
const daysAgo = (d) => (d ? Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000)) : 0);

// Where Marketing shares the form link (a call or a walk-in without the form has its own button).
// One quiet icon colour; the chosen source takes the accent.
const SHARE_SOURCES = [
  { label: 'Facebook', icon: FaFacebook }, { label: 'Instagram', icon: FaInstagram },
  { label: 'Viber', icon: FaViber }, { label: 'Telegram', icon: FaTelegram }, { label: 'Email', icon: FaEnvelope }, { label: 'Referral', icon: FaUserGroup },
];

const SOURCE_LABEL = { gmail: 'Email', walk_in: 'Walk-in', call: 'SMS / call', other: 'Other' };
const sourceLabel = (s) => SOURCE_LABEL[s] ?? String(s ?? '—').replace(/_/g, ' ');

export default function InquiriesBoard() {
  const { role } = useAuth();
  const navigate = useNavigate();
  const [picked, setPicked] = useState(null);
  const [filter, setFilter] = useState('');
  const [search, setSearch] = useState('');
  const searchQuery = useDebounced(search.trim());
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [sortBy, setSortBy] = useState('default');
  const [sortValue, setSortValue] = useState('');
  const [year, setYear] = useState('');
  const [status, setStatus] = useState('');
  const [brands, setBrands] = useState([]);
  useEffect(() => { api.get('/public/form-config').then((r) => setBrands(r.data.brands)).catch(() => {}); }, []);
  const [adding, setAdding] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [toast, setToast] = useState('');
  const query = {
    per_page: 100, sort: 'recent', search: searchQuery || undefined, from: dateFrom || undefined, to: dateTo || undefined, date_basis: dateFrom || dateTo ? 'inquiry' : undefined,
    status: status || undefined,
    year: sortBy === 'date' && year ? year : undefined, month: sortBy === 'date' && sortValue ? sortValue : undefined,
    source: sortBy === 'source' && sortValue ? sortValue : undefined, brand_id: sortBy === 'brand' && sortValue ? sortValue : undefined,
  };
  const { data, loading, error, reload } = useRemote(() => api.get('/inquiries', query).then((r) => r.data), [JSON.stringify(query)]);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(''), 3500); return () => clearTimeout(t); }, [toast]);
  const rows = useMemo(() => (data ?? []).filter((r) => STATUS[r.status]), [data]);
  const shown = (filter ? rows.filter((r) => (filter === 'form_week' ? r.submitted_via === 'form' && daysAgo(r.created_at) <= 7 : r.status === filter)) : rows);
  // After an action the lead moves to the top of the table: go back to page 1, where it is.
  const [acted, setActed] = useState(0);
  const paged = usePaged(shown, `${JSON.stringify(query)}|${filter}|${acted}`);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 30_000); return () => clearInterval(t); }, []);
  // The details panel stays hidden until a row is picked; Esc or × hides it again.
  const selected = rows.find((r) => r.id === picked) ?? null;
  useEffect(() => { const onKey = (e) => { if (e.key === 'Escape') setPicked(null); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, []);
  const count = (s) => rows.filter((r) => r.status === s).length;
  const week = rows.filter((r) => daysAgo(r.created_at) <= 7);
  const formWeek = week.filter((r) => r.submitted_via === 'form').length;
  const toContact = rows.filter((r) => r.status === 'new' && r.contact_state === 'none').length;
  const queues = [
    // Admin receives a lead only once it is endorsed, so New is Marketing's card.
    ...(role === 'marketing' ? [{ key: 'new', icon: FaInbox, label: 'New', count: count('new'), hint: `${toContact} with no contact yet`, color: '#6366f1' }] : []),
    { key: 'endorsed', icon: FaUserPlus, label: role === 'admin' ? 'Endorsed, to create' : 'Endorsed', count: count('endorsed'), hint: role === 'admin' ? 'Assign a Sales user and create the applicant' : 'With Admin', color: '#a855f7' },
    { key: 'converted', icon: FaCircleCheck, label: 'Applicant', count: count('converted'), hint: 'Already an applicant', color: '#16a34a' },
    { key: 'form_week', icon: FaFileLines, label: 'From the form this week', count: formWeek, hint: `Form ${formWeek} · walk-in/call ${week.length - formWeek}`, color: '#0ea5e9' },
  ];

  return (
    <div className="page-container w-full max-w-[1680px] mx-auto box-border px-[clamp(6px,0.7vw,12px)] pt-[4px] pb-[24px] flex flex-col gap-[18px]">
      {toast && <div role="status" className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-[8px] bg-[#16a34a] text-white text-[14px] font-semibold shadow-xl">{toast}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[26px] font-extrabold text-text uppercase tracking-[.02em]">Inquiries</h1>
        </div>
      </div>

      {/* Metric cards on the left; Marketing's two actions on the same row, to the right. */}
      <div className="flex flex-wrap items-center justify-between gap-[10px]">
        <section aria-label="Inquiry summary" className="flex flex-wrap gap-[10px]">
          {queues.map((x) => <MetricCard quiet key={x.key} icon={x.icon} label={x.label} count={x.count} color={x.color} hint={x.hint} on={filter === x.key} onClick={() => setFilter(filter === x.key ? '' : x.key)} />)}
        </section>
        <div className="flex gap-2 flex-wrap items-center ml-auto">
          {role === 'marketing' && <Button variant="outline" onClick={() => setAdding(true)}>Add walk-in or call</Button>}
          {/* Only Marketing shares the form link and QR. */}
          {role === 'marketing' && <Button variant="primary" onClick={() => setSharing(true)}>Share form link / QR</Button>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <label className="flex-[1_1_260px] flex items-center gap-2 min-h-[40px] px-3 border border-input-line rounded-[6px] bg-input-bg text-muted text-[13px]">Search
          <input aria-label="Search inquiries" placeholder="Name, code, phone, email" value={search} onChange={(e) => setSearch(e.target.value)} className="flex-1 min-w-0 border-0 bg-transparent text-text text-[14px] outline-none" />
        </label>
        {/* Date range: "To" appears once "From" is set; clearing "From" clears both. */}
        <label className="flex items-center gap-2 min-h-[40px] px-3 border border-input-line rounded-[6px] bg-input-bg text-muted text-[12.5px]">From
          <input type="date" aria-label="From date" value={dateFrom} max={dateTo || undefined} onChange={(e) => { setDateFrom(e.target.value); if (!e.target.value) setDateTo(''); }} className="border-0 bg-transparent text-text text-[13px]" /></label>
        {dateFrom && (
          <label className="flex items-center gap-2 min-h-[40px] px-3 border border-input-line rounded-[6px] bg-input-bg text-muted text-[12.5px] animate-[panel-in_.18s_ease-out]">To
            <input type="date" aria-label="To date" value={dateTo} min={dateFrom} onChange={(e) => setDateTo(e.target.value)} className="border-0 bg-transparent text-text text-[13px]" /></label>
        )}
        {dateFrom && <button type="button" onClick={() => { setDateFrom(''); setDateTo(''); }} className="bg-transparent border-0 px-1 text-[12.5px] font-semibold text-accent cursor-pointer">Clear dates</button>}
        <label className="flex items-center gap-[6px] min-h-[40px] px-3 border border-input-line rounded-[6px] bg-input-bg text-muted text-[12.5px]">Sort
          <select aria-label="Sort by" value={sortBy} onChange={(e) => { setSortBy(e.target.value); setSortValue(''); setYear(''); }} className="border-0 bg-transparent text-text text-[13px] font-semibold">
            <option value="default">Default sort</option><option value="date">By year and month</option><option value="source">By source</option><option value="brand">By brand</option>
          </select>
        </label>
        {sortBy === 'date' && (
          <>
            <select aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)} className="min-h-[40px] px-3 border border-input-line rounded-[6px] bg-input-bg text-text text-[13px] font-semibold">
              <option value="">Any year</option>{[0, 1, 2].map((d) => new Date().getFullYear() - d).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <select aria-label="Month" value={sortValue} onChange={(e) => setSortValue(e.target.value)} className="min-h-[40px] px-3 border border-input-line rounded-[6px] bg-input-bg text-text text-[13px] font-semibold">
              <option value="">Any month</option>{['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </>
        )}
        {sortBy === 'source' && (
          <select aria-label="Source" value={sortValue} onChange={(e) => setSortValue(e.target.value)} className="min-h-[40px] px-3 border border-input-line rounded-[6px] bg-input-bg text-text text-[13px] font-semibold">
            <option value="">Any source</option>{[['form', 'Public form'], ['walk_in', 'Walk-in'], ['call', 'Call'], ['facebook', 'Facebook'], ['viber', 'Viber'], ['gmail', 'Email'], ['referral', 'Referral']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        )}
        {sortBy === 'brand' && (
          <select aria-label="Brand" value={sortValue} onChange={(e) => setSortValue(e.target.value)} className="min-h-[40px] px-3 border border-input-line rounded-[6px] bg-input-bg text-text text-[13px] font-semibold">
            <option value="">Any brand</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
        <label className="flex items-center gap-[6px] min-h-[40px] px-3 border border-input-line rounded-[6px] bg-input-bg text-muted text-[12.5px]">Status
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="border-0 bg-transparent text-text text-[13px] font-semibold">
            <option value="">All statuses</option>{[...(role === 'marketing' ? [['new', 'New']] : []), ['endorsed', 'Endorsed'], ['converted', 'Applicant']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
      </div>
      {error && <Notice type="error">{error}</Notice>}

      <div className="flex flex-wrap gap-4 items-start">
        <div className="flex-[999_1_620px] min-w-0 border border-line rounded-[8px] bg-panel overflow-x-auto">
          <div className="min-w-[820px]">
            <div className="grid grid-cols-[2fr_1.1fr_1.7fr_1.5fr_1.2fr_.8fr] gap-3 px-4 py-3 border-b border-line text-[11px] font-bold tracking-[.08em] uppercase text-muted">
              <span>Inquirer</span><span>Brand</span><span>Preferred location</span><span>Source</span><span>Status</span><span>Age</span>
            </div>
            {loading && !data ? <LoadingState label="Loading inquiries…" /> : shown.length === 0 ? <div className="p-6 text-[14px] text-muted">No inquiries here.</div> : paged.slice.map((r) => {
              const on = selected?.id === r.id;
              const [label, cls] = STATUS[r.status];
              const since = now - new Date(r.last_activity_at ?? r.created_at).getTime();
              const recent = since < RECENT_MS;
              const age = daysAgo(r.created_at);
              return (
                <button key={r.id} type="button" aria-pressed={on} onClick={() => setPicked(on ? null : r.id)}
                  className={`w-full text-left grid grid-cols-[2fr_1.1fr_1.7fr_1.5fr_1.2fr_.8fr] gap-3 items-center px-4 py-3 border-0 border-b border-line cursor-pointer text-text ${on ? 'bg-surface-strong' : recent ? 'bg-[rgba(99,102,241,.08)] hover:bg-hover' : 'bg-transparent hover:bg-hover'}`}
                  style={{ borderLeft: `3px solid ${on ? '#6366f1' : recent ? 'rgba(99,102,241,.45)' : 'transparent'}` }}>
                  <span className="flex flex-col gap-[2px] min-w-0"><span className="flex items-baseline gap-2 min-w-0"><span className="text-[14px] font-bold truncate">{r.lead_name}</span>{recent && <span className="flex-none text-[11px] font-semibold text-accent">Updated {agoText(since)}</span>}</span>
                    <span className={`text-[11.5px] ${r.duplicate_of_inquiry_id ? 'text-[#d97706]' : 'text-muted'}`}>{r.duplicate_of_inquiry_id ? 'Possible duplicate' : `${r.lead_code ?? ''}${r.email_confirmed_at ? ' · email confirmed' : ''}`}</span></span>
                  <span className="text-[13px]">{r.preferred_brand?.name ?? 'Not sure yet'}</span>
                  <span className="text-[12.5px] text-text-secondary">{r.no_preferred_location ? 'No location yet' : r.preferred_location ? [r.preferred_location.barangay, r.preferred_location.city].filter(Boolean).join(', ') : (r.preferred_franchise_location ?? '—')}</span>
                  <span className="flex flex-col items-start gap-[3px]"><Chip className="bg-surface-subtle text-text-secondary capitalize">{sourceLabel(r.source)}</Chip>{r.submitted_via === 'form' && <span className="text-[11px] text-muted">via the inquiry form</span>}</span>
                  <span className="flex flex-col items-start gap-[3px]"><Chip className={cls}>{label}</Chip>{r.status === 'new' && <span className="text-[11px] text-muted">{NEW_HINT[r.contact_state] ?? NEW_HINT.none}</span>}</span>
                  <span className={`text-[12.5px] font-bold ${r.status === 'new' && age >= 2 ? 'text-[#d97706]' : 'text-muted'}`}>{age} d</span>
                </button>
              );
            })}
          </div>
          <Pager paged={paged} label="inquiries" />
        </div>
        {selected && <InquiryPanel key={selected.id} row={selected} role={role} onClose={() => setPicked(null)} onDone={(m, goTo) => { setToast(m); setActed((n) => n + 1); reload({ silent: true }); if (goTo) navigate(goTo); }} />}
      </div>

      {adding && <AddInquiry onClose={() => setAdding(false)} onSaved={(m) => { setAdding(false); setToast(m || 'Inquiry added.'); setActed((n) => n + 1); reload(); }} />}
      {sharing && <ShareForm onClose={() => setSharing(false)} onWalkIn={() => { setSharing(false); setAdding(true); }} />}
    </div>
  );
}

function InquiryPanel({ row, role, onDone, onClose }) {
  const panelRef = usePanelInView(row.id);
  const [detail, setDetail] = useState(null);
  const [sales, setSales] = useState([]);
  const [salesId, setSalesId] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [archiving, setArchiving] = useState(false);
  const isAdmin = role === 'admin';
  const load = () => api.get(`/inquiries/${row.id}`).then((r) => setDetail(r.data)).catch(() => {});
  // Only Admin assigns the Sales user, so only Admin needs the list.
  useEffect(() => { load(); if (isAdmin) api.get('/pipeline/sales-users').then((r) => setSales(r.data)).catch(() => {}); }, [row.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const followUps = (detail?.follow_ups ?? []).filter((f) => INQUIRY_OUTCOMES.includes(f.outcome));
  // Marketing works on New leads: log a contact, then endorse to Admin (Reached) or archive (Not interested).
  const [justLogged, setJustLogged] = useState(null);
  const contact = justLogged ?? row.contact_state ?? 'none';
  const working = role === 'marketing' && row.status === 'new';
  const lost = working && contact === 'not_interested';
  const act = async (kind) => {
    setBusy(kind); setError('');
    try {
      if (kind === 'endorse') { const r = await api.post(`/inquiries/${row.id}/endorse`, { flow: 'redesign' }); onDone(r.message); }
      if (kind === 'create') { const r = await api.post(`/inquiries/${row.id}/convert`, { flow: 'redesign', assigned_sales_user_id: Number(salesId) }); onDone('Applicant created at Orientation & Tasting.', `/applicants/${r.data.id}`); }
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(''); }
  };
  const loc = row.preferred_location;
  const facts = [
    ['Brand', row.preferred_brand?.name ?? 'Not sure yet'],
    ['Preferred location', row.no_preferred_location ? 'No location yet' : loc ? [loc.street, loc.barangay, loc.city, loc.province].filter(Boolean).join(', ') : row.preferred_franchise_location],
    ['Lives in', row.current_city], ['Budget', row.budget_range], ['Orientation', row.orientation_preference === 'online' ? 'Online' : row.orientation_preference === 'office' ? 'At the office, with tasting' : null],
    ['Mobile / Viber', `${row.phone ?? ''}${row.viber_number ? ' · Viber' : ''}`], ['Email', `${row.email ?? '—'}${row.email ? (row.email_confirmed_at ? ' · confirmed' : ' · not confirmed') : ''}`],
    ['Source', `${sourceLabel(row.source)}${row.submitted_via === 'form' ? ' · via the inquiry form' : ''}`],
    ['Received', fmtDateTime(row.created_at)],
  ].filter(([, v]) => v);
  return (
    <aside ref={panelRef} aria-label="Inquiry detail" className={`flex-[1_1_380px] max-w-[440px] min-w-0 border border-line rounded-[8px] bg-panel flex flex-col animate-[panel-in_.22s_ease-out] ${PANEL_STICKY}`}>
      <div className="p-[18px] border-b border-line flex flex-col gap-[10px]">
        <div className="flex justify-between gap-2"><span className="flex flex-col gap-[3px]"><span className="text-[18px] font-extrabold text-text">{row.lead_name}</span><span className="text-[12px] text-muted">{row.lead_code}</span></span>
          <span className="flex items-start gap-2"><Chip className={STATUS[row.status][1]}>{STATUS[row.status][0]}</Chip><button type="button" aria-label="Close details" title="Close (Esc)" onClick={onClose} className="flex-none w-[32px] h-[32px] rounded-[6px] border border-line bg-transparent text-muted text-[18px] leading-none cursor-pointer hover:text-text hover:bg-hover">×</button></span></div>
        {row.duplicate_of_inquiry_id && <Notice type="warning">Same mobile or email as an earlier inquiry. Check before endorsing.</Notice>}
        {facts.map(([k, v]) => <div key={k} className="flex justify-between gap-3 text-[13px]"><span className="text-muted">{k}</span><span className="text-right text-text">{v}</span></div>)}
        {(row.message || row.remarks) && <span className="text-[12.5px] text-text-secondary px-3 py-[10px] rounded-[6px] bg-surface-subtle">“{row.message ?? row.remarks}”</span>}
      </div>
      <div className="p-[16px_18px] border-b border-line flex flex-col gap-[10px]">
        <SectionTitle>{working && !lost ? 'Log a contact you made' : 'Contact log'}</SectionTitle>
        {working && !lost && <ContactLog path={`/inquiries/${row.id}/follow-ups`} outcomes={INQUIRY_OUTCOMES} onSaved={(outcome) => { setJustLogged(outcome); load(); onDone('Contact logged.'); }} />}
        {followUps.length === 0 && <span className="text-[12.5px] text-muted">No contact logged yet.{row.submitted_via === 'form' ? ' The form sent an automatic thank-you.' : ''}</span>}
        {followUps.slice(0, 5).map((f) => (
          <div key={f.id} className="flex gap-[10px] text-[12.5px]"><span className="flex-none w-[64px] text-muted">{fmtDate(f.contacted_at)}</span><span className="text-text">{CHANNEL_LABEL[f.channel] ?? f.channel} · {OUTCOME_LABEL[f.outcome] ?? f.outcome} · {f.notes}</span></div>
        ))}
      </div>
      <div className="p-[16px_18px] flex flex-col gap-[10px]">
        {error && <span className="text-[12.5px] text-[#ef4444]">{error}</span>}
        {working && !lost && (
          <>
            <SectionTitle>Endorse to Admin</SectionTitle>
            <Button variant="primary" busy={busy === 'endorse'} disabled={contact !== 'reached'} onClick={() => act('endorse')}>Endorse to Admin</Button>
            <span className="text-[11.5px] text-muted">{contact === 'reached' ? 'Admin assigns the Sales user and creates the applicant.' : 'Log at least one contact before endorsing.'}</span>
          </>
        )}
        {lost && (
          <>
            <span className="text-[12.5px] text-text-secondary">The lead is not interested. Archive it; Admin can restore it in Admin Settings.</span>
            <Button variant="reject" onClick={() => setArchiving(true)}>Archive lead</Button>
          </>
        )}
        {isAdmin && row.status === 'endorsed' && (
          <>
            <SectionTitle>Create applicant</SectionTitle>
            <select aria-label="Sales user" value={salesId} onChange={(e) => setSalesId(e.target.value)} className="min-h-[42px] px-3 rounded-[6px] border border-input-line bg-input-bg text-text text-[14px]">
              <option value="">Assign a Sales user</option>{sales.map((s) => <option key={s.id} value={s.id}>{s.full_name} · {s.open_applicants} open</option>)}
            </select>
            <div className="flex gap-2"><Button variant="primary" className="flex-1" busy={busy === 'create'} disabled={!salesId} onClick={() => act('create')}>Create applicant</Button><Button variant="reject" onClick={() => setArchiving(true)}>Archive lead</Button></div>
            <span className="text-[11.5px] text-muted">The applicant starts at Orientation &amp; Tasting, ready to book.</span>
          </>
        )}
        {row.applicant && <Link to={`/applicants/${row.applicant.id}`} className="text-[13px] font-semibold text-accent">Open applicant {row.applicant.applicant_code}</Link>}
      </div>
      {archiving && <ArchiveLead row={row} initial={lost ? 'Not interested' : ''} onClose={() => setArchiving(false)} onDone={(m) => { setArchiving(false); onClose(); onDone(m); }} />}
    </aside>
  );
}

/** Archive a lead, always with a reason. It leaves the table; Admin restores it in Admin Settings › Archive. */
function ArchiveLead({ row, initial, onClose, onDone }) {
  const [reason, setReason] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    try { const r = await api.post(`/inquiries/${row.id}/archive`, { reason: reason.trim() }); onDone(r.message); } catch (e) { setError(firstValidationMessage(e)); setBusy(false); }
  };
  return createPortal(
    <Modal title={`Archive ${row.lead_name}?`} onClose={onClose} footer={(
      <>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button variant="reject" busy={busy} disabled={reason.trim().length < 5} onClick={save}>Archive lead</Button>
      </>
    )}>
      <label className="flex flex-col gap-[6px] text-[12.5px] font-semibold text-text-secondary">Reason
        <textarea autoFocus rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Not interested: chose another franchise" className="border border-input-line rounded-[6px] bg-input-bg text-text text-[14px] font-normal p-[10px_12px] resize-y" />
      </label>
      {error && <p className="text-[13px] text-[#ef4444]">{error}</p>}
      <p className="text-[12px] text-muted">The lead leaves this table and its contact log is kept. Admin can restore it in Admin Settings › Archive.</p>
    </Modal>, document.body,
  );
}

function AddInquiry({ onClose, onSaved }) {
  const [f, setF] = useState({ first_name: '', last_name: '', phone: '', email: '', source: 'walk_in', preferred_brand_id: '', remarks: '' });
  const [brands, setBrands] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => { api.get('/public/form-config').then((r) => setBrands(r.data.brands)).catch(() => {}); }, []);
  const walkIn = f.source === 'walk_in';
  const filled = f.first_name.trim() && f.last_name.trim() && f.phone.trim();
  const create = async () => (await api.post('/inquiries', { ...f, lead_name: `${f.first_name} ${f.last_name}`.trim(), preferred_brand_id: Number(f.preferred_brand_id) || null, email: f.email || null })).data;
  const save = async () => {
    setBusy('save'); setError('');
    try { await create(); onSaved('Inquiry added.'); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(''); }
  };
  // A walk-in already talked with Marketing at the office: the visit is logged as the contact and the
  // lead goes straight to Admin, who assigns the Sales user.
  const saveAndEndorse = async () => {
    setBusy('endorse'); setError('');
    let made = null;
    try {
      made = await create();
      await api.post(`/inquiries/${made.id}/follow-ups`, { channel: 'in_person', outcome: 'reached', notes: f.remarks.trim() || 'Walked in at the office.', contact_log: true });
      await api.post(`/inquiries/${made.id}/endorse`, { flow: 'redesign' });
      onSaved('Walk-in added and endorsed to Admin.');
    } catch (e) {
      if (made) onSaved(`Inquiry added, but not endorsed: ${firstValidationMessage(e)}`);
      else setError(firstValidationMessage(e));
    } finally { setBusy(''); }
  };
  const input = 'min-h-[42px] px-3 rounded-[6px] border border-input-line bg-input-bg text-text text-[14px]';
  return (
    <Modal title="Add walk-in or call" onClose={onClose} footer={(
      <>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button variant={walkIn ? 'outline' : 'primary'} busy={busy === 'save'} disabled={!filled || Boolean(busy)} onClick={save}>Save inquiry</Button>
        {walkIn && <Button variant="primary" busy={busy === 'endorse'} disabled={!filled || Boolean(busy)} onClick={saveAndEndorse}>Save and endorse to Admin</Button>}
      </>
    )}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="flex gap-2 sm:col-span-2">{[['walk_in', 'Walk-in'], ['call', 'Call']].map(([k, l]) => <button key={k} type="button" aria-pressed={f.source === k} onClick={() => setF({ ...f, source: k })} className={`min-h-[38px] px-4 rounded-[6px] border text-[13px] font-bold cursor-pointer ${f.source === k ? 'border-[#6366f1] bg-surface-strong text-text' : 'border-line bg-transparent text-muted'}`}>{l}</button>)}</div>
        <input className={input} placeholder="First name" value={f.first_name} onChange={(e) => setF({ ...f, first_name: e.target.value })} />
        <input className={input} placeholder="Last name" value={f.last_name} onChange={(e) => setF({ ...f, last_name: e.target.value })} />
        <input className={input} placeholder="Mobile 09XXXXXXXXX" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        <input className={input} placeholder="Email (optional)" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <select className={input} value={f.preferred_brand_id} onChange={(e) => setF({ ...f, preferred_brand_id: e.target.value })}><option value="">Brand</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        <input className={input} placeholder="Note (optional)" value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} />
      </div>
      {error && <p className="text-[13px] text-[#ef4444]">{error}</p>}
      <p className="text-[12px] text-muted">{walkIn ? 'The visit counts as the contact, so a walk-in can go straight to Admin.' : 'A call is saved to the list; log what was said, then endorse it to Admin.'}</p>
    </Modal>
  );
}

function ShareForm({ onClose, onWalkIn }) {
  const [tag, setTag] = useState('');
  const [custom, setCustom] = useState(false);
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  // No link or QR until a source is chosen: every inquiry from a shared link must say where it came from.
  const source = tag.trim();
  const url = source ? `${window.location.origin}/inquire?src=${encodeURIComponent(source)}` : '';
  useEffect(() => {
    let live = true;
    setQr(''); setCopied(false);
    if (url) import('qrcode').then((m) => m.toDataURL(url, { width: 400, margin: 1 })).then((d) => live && setQr(d)).catch(() => live && setQr(''));
    return () => { live = false; };
  }, [url]);
  useEffect(() => { const onKey = (e) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [onClose]);
  const preset = SHARE_SOURCES.some((x) => x.label === source);
  const copy = async () => { try { await navigator.clipboard?.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* the link stays selectable */ } };
  const chip = (on) => `inline-flex items-center gap-2 min-h-[36px] px-[12px] rounded-[6px] border text-[13px] font-semibold cursor-pointer transition-colors ${on ? 'border-[#6366f1] bg-[rgba(99,102,241,.14)] text-text' : 'border-line bg-transparent text-text-secondary hover:bg-hover hover:text-text'}`;
  // Rendered on <body> (portal): inside the page it would be positioned against the page, not the window.
  return createPortal(
    <div role="presentation" onMouseDown={onClose} className="fixed inset-0 z-[200] flex items-center justify-center p-4 [background:rgba(2,5,12,.66)] [backdrop-filter:blur(10px)]">
      <div role="dialog" aria-modal="true" aria-labelledby="share-form-title" onMouseDown={(e) => e.stopPropagation()}
        className="w-[min(920px,100%)] max-h-[calc(100dvh-32px)] flex flex-col overflow-hidden rounded-[8px] border border-line-strong bg-panel shadow-xl animate-[panel-in_.2s_ease-out]">
        <header className="flex items-start gap-[14px] p-[18px_20px] border-b border-line">
          <span aria-hidden="true" className="flex-none grid place-items-center w-[40px] h-[40px] rounded-[6px] bg-[rgba(99,102,241,.16)] text-[#a5b0ff] text-[16px]"><FaShareNodes /></span>
          <span className="flex flex-col gap-1 min-w-0">
            <h2 id="share-form-title" className="m-0 text-[19px] font-bold text-text">Share inquiry form</h2>
            <span className="text-[13px] text-muted">Choose where you will post or send this form. Every submission is tagged with that source.</span>
          </span>
          <button type="button" aria-label="Close" onClick={onClose} className="ml-auto flex-none grid place-items-center w-[34px] h-[34px] rounded-[6px] border-0 bg-transparent text-muted cursor-pointer hover:bg-hover hover:text-text"><FaXmark /></button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 md:grid-cols-[minmax(0,1.35fr)_minmax(280px,1fr)] gap-[20px] p-[20px]">
          <div className="flex flex-col gap-[18px] min-w-0">
            <section className="flex flex-col gap-[10px]">
              <div className="flex items-baseline justify-between gap-2"><h3 className="m-0 text-[14.5px] font-bold text-text">1. Source</h3><span className="text-[11.5px] text-muted">{SHARE_SOURCES.length} presets</span></div>
              <div className="flex flex-wrap gap-2">
                {SHARE_SOURCES.map((x) => { const Icon = x.icon; const on = source === x.label; return (
                  <button key={x.label} type="button" aria-pressed={on} onClick={() => { setCustom(false); setTag(x.label); }} className={chip(on)}><Icon aria-hidden="true" className={on ? 'text-[#a5b0ff]' : 'text-muted'} />{x.label}</button>
                ); })}
                <button type="button" aria-pressed={custom} onClick={() => { setCustom(true); if (preset) setTag(''); }} className={`${chip(custom)} border-dashed`}><FaPlus aria-hidden="true" className="text-muted" />Custom tag</button>
              </div>
              {custom && <input autoFocus value={tag} onChange={(e) => setTag(e.target.value)} maxLength={60} placeholder="Type the source, e.g. Mall booth" className="min-h-[40px] px-3 rounded-[6px] border border-input-line bg-input-bg text-text text-[14px]" />}
              {/* A walk-in is not a shared link: Marketing types it in the Add walk-in or call window. */}
              <button type="button" onClick={onWalkIn} className="inline-flex items-center gap-2 w-max bg-transparent border-0 p-0 text-[13px] font-semibold text-accent cursor-pointer hover:underline"><FaPersonWalking aria-hidden="true" /> Walk-in at the office? Add it by hand</button>
            </section>
            <hr className="m-0 border-0 border-t border-line" />
            <section className="flex flex-col gap-[10px]">
              <h3 className="m-0 text-[14.5px] font-bold text-text">2. Copy the link</h3>
              <span className="-mt-1 text-[12.5px] text-muted">Send it in Messenger, Viber, Telegram or an email thread.</span>
              <div className="flex gap-2">
                <span className={`flex-1 min-w-0 flex items-center gap-2 min-h-[42px] px-3 rounded-[6px] border border-line bg-input-bg ${url ? 'text-text' : 'text-muted'}`}>
                  <FaLink aria-hidden="true" className="flex-none text-muted" />
                  <span className="truncate font-mono text-[12.5px]">{url || 'Choose a source first'}</span>
                </span>
                <Button variant="primary" disabled={!url} onClick={copy}>{copied ? <><FaCheck aria-hidden="true" /> Copied</> : <><FaCopy aria-hidden="true" /> Copy link</>}</Button>
              </div>
              {url && <a href={url} target="_blank" rel="noreferrer" className="w-max text-[12.5px] font-semibold text-accent">Open the form</a>}
            </section>
          </div>

          <aside className="flex flex-col gap-3 p-[16px] rounded-[6px] border border-line bg-surface-subtle min-h-[320px]">
            <div className="flex items-center justify-between gap-2">
              <h3 className="m-0 text-[14.5px] font-bold text-text">QR code</h3>
              {source && <code className="px-2 py-[2px] rounded-[6px] border border-line text-[11.5px] text-text-secondary truncate max-w-[160px]">src={source}</code>}
            </div>
            <div className="flex-1 grid place-items-center">
              {!url ? <span className="max-w-[220px] text-center text-[12.5px] text-muted">Choose a source to make its QR code.</span>
                : qr ? <img src={qr} alt={`QR code of the inquiry form for ${source}`} className="w-[190px] h-[190px] bg-white p-[10px] rounded-[6px]" />
                  : <span className="text-[12.5px] text-muted">Making the QR…</span>}
            </div>
            <span className="text-center text-[12px] text-muted">Print it for event posters and table tents.</span>
            {qr ? <a href={qr} download={`inquiry-form-qr-${source.replace(/\W+/g, '-').toLowerCase()}.png`} className="inline-flex items-center justify-center gap-2 min-h-[40px] rounded-[6px] border border-line bg-panel text-[13px] font-semibold text-text no-underline hover:bg-hover"><FaDownload aria-hidden="true" /> Download QR (PNG)</a>
              : <span className="inline-flex items-center justify-center gap-2 min-h-[40px] rounded-[6px] border border-line text-[13px] font-semibold text-muted"><FaDownload aria-hidden="true" /> Download QR (PNG)</span>}
          </aside>
        </div>

        <footer className="flex items-center justify-between gap-3 p-[14px_20px] border-t border-line">
          <span className="inline-flex items-center gap-2 text-[13px] text-muted">{source ? <><FaCircleCheck aria-hidden="true" className="text-[#22c55e]" /> Active tag: <b className="text-text font-semibold">{source}</b></> : 'No source chosen yet'}</span>
          <Button variant="outline" onClick={onClose}>Close</Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
