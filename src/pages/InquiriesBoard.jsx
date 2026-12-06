// Inquiries (redesign): inquiries arrive from the public form by themselves; Marketing logs the
// contacts it makes, then endorses to a Sales user; Admin creates the applicant. Walk-ins and calls
// are still added by hand. Canvas: "Inquiries — Marketing view". The older page stays at /inquiries/older.
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, firstValidationMessage } from '../lib/api';
import useRemote from '../lib/useRemote';
import { useAuth } from '../context/AuthContext';
import { LoadingState, Modal, Notice } from '../components/ApiUi';
import { Button, Card, Chip, MetricCard, useDebounced, SectionTitle, fmtDate, fmtDateTime, Pager, usePaged, PANEL_STICKY, usePanelInView } from '../components/redesign/ui';
import { FaComments, FaEnvelope, FaFacebook, FaFileLines, FaInbox, FaInstagram, FaPersonWalking, FaPhoneSlash, FaTelegram, FaUserGroup, FaUserPlus, FaViber } from 'react-icons/fa6';
import ContactLog, { CHANNEL_LABEL, OUTCOME_LABEL } from '../components/redesign/ContactLog';

const STATUS = {
  new: ['New', 'bg-[rgba(99,102,241,.16)] text-[#6366f1]'], contacted: ['Contacted', 'bg-[rgba(56,189,248,.15)] text-[#0ea5e9]'],
  no_answer: ['No answer', 'bg-[rgba(251,191,36,.14)] text-[#d97706]'], endorsed: ['Endorsed', 'bg-[rgba(168,85,247,.16)] text-[#a855f7]'],
  converted: ['Applicant', 'bg-[rgba(34,197,94,.15)] text-[#16a34a]'], rejected: ['Not interested', 'bg-[rgba(248,113,113,.15)] text-[#ef4444]'],
};
const statusOf = (r) => (r.status === 'contacted' && r.last_outcome === 'no_answer' ? 'no_answer' : r.status);
const daysAgo = (d) => (d ? Math.max(0, Math.floor((Date.now() - new Date(d).getTime()) / 86_400_000)) : 0);

// Where Marketing shares the form link. A call or walk-in without the form has its own button
// ("Add walk-in or call"), so SMS / call is not offered here.
const SHARE_MAIN = [
  { label: 'Facebook', icon: FaFacebook, color: '#1877F2' }, { label: 'Viber', icon: FaViber, color: '#7360F2' },
  { label: 'Email', icon: FaEnvelope, color: '#EA4335' }, { label: 'Referral', icon: FaUserGroup, color: '#0EA5E9' },
  { label: 'Walk-in', icon: FaPersonWalking, color: '#16A34A' },
];
const SHARE_OTHER = [{ label: 'Instagram', icon: FaInstagram, color: '#E4405F' }, { label: 'Telegram', icon: FaTelegram, color: '#26A5E4' }];
function SourceChoice({ source, on, onPick }) {
  const Icon = source.icon;
  return (
    <button type="button" aria-pressed={on} onClick={() => onPick(source.label)}
      className={`min-h-[36px] pl-[10px] pr-[14px] rounded-full border text-[12.5px] font-bold cursor-pointer inline-flex items-center gap-2 transition-colors ${on ? 'border-[#6366f1] bg-surface-strong text-text' : 'border-line text-text-secondary bg-transparent hover:bg-hover'}`}>
      <span aria-hidden="true" className="grid place-items-center w-[22px] h-[22px] rounded-full text-[13px]" style={{ color: source.color, background: `color-mix(in srgb, ${source.color} 14%, transparent)` }}><Icon /></span>
      {source.label}
    </button>
  );
}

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
    per_page: 100, search: searchQuery || undefined, from: dateFrom || undefined, to: dateTo || undefined, date_basis: dateFrom || dateTo ? 'inquiry' : undefined,
    status: status && status !== 'no_answer' ? status : undefined,
    year: sortBy === 'date' && year ? year : undefined, month: sortBy === 'date' && sortValue ? sortValue : undefined,
    source: sortBy === 'source' && sortValue ? sortValue : undefined, brand_id: sortBy === 'brand' && sortValue ? sortValue : undefined,
  };
  const { data, loading, error, reload } = useRemote(() => api.get('/inquiries', query).then((r) => r.data), [JSON.stringify(query)]);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(''), 3500); return () => clearTimeout(t); }, [toast]);
  const rows = useMemo(() => (data ?? []).map((r) => ({ ...r, state: statusOf(r) })), [data]);
  const shown = (filter ? rows.filter((r) => (filter === 'form_week' ? r.submitted_via === 'form' && daysAgo(r.created_at) <= 7 : r.state === filter)) : rows)
    .filter((r) => status !== 'no_answer' || r.state === 'no_answer');
  const paged = usePaged(shown, `${JSON.stringify(query)}|${filter}`);
  // The details panel stays hidden until a row is picked; Esc or × hides it again.
  const selected = rows.find((r) => r.id === picked) ?? null;
  useEffect(() => { const onKey = (e) => { if (e.key === 'Escape') setPicked(null); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, []);
  const count = (s) => rows.filter((r) => r.state === s).length;
  const week = rows.filter((r) => daysAgo(r.created_at) <= 7);
  const queues = [
    { key: 'new', icon: FaInbox, label: 'New, not contacted', count: count('new'), hint: 'Contact within 2 working days', color: '#6366f1' },
    { key: 'no_answer', icon: FaPhoneSlash, label: 'No answer', count: count('no_answer'), hint: 'Try another channel', color: '#d97706' },
    { key: 'contacted', icon: FaComments, label: 'Contacted', count: count('contacted'), hint: role === 'admin' ? 'Waiting for Marketing' : 'Ready to endorse', color: '#0ea5e9' },
    { key: 'form_week', icon: FaFileLines, label: 'From the form this week', count: week.filter((r) => r.submitted_via === 'form').length, hint: `Form ${week.filter((r) => r.submitted_via === 'form').length} · walk-in/call ${week.filter((r) => r.submitted_via !== 'form').length}`, color: '#16a34a' },
  ];
  if (role === 'admin') queues[0] = { key: 'endorsed', icon: FaUserPlus, label: 'Endorsed, to create', count: count('endorsed'), hint: 'Create the applicant', color: '#6366f1' };

  return (
    <div className="page-container w-full max-w-[1680px] mx-auto box-border px-[clamp(6px,0.7vw,12px)] pt-[4px] pb-[24px] flex flex-col gap-[18px]">
      {toast && <div role="status" className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-[12px] bg-[#16a34a] text-white text-[14px] font-semibold shadow-xl">{toast}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[26px] font-extrabold text-text uppercase tracking-[.02em]">Inquiries</h1>
        </div>
      </div>

      {/* Metric cards on the left; Marketing's two actions on the same row, to the right. */}
      <div className="flex flex-wrap items-center justify-between gap-[10px]">
        <section aria-label="Inquiry summary" className="flex flex-wrap gap-[10px]">
          {queues.map((x) => <MetricCard key={x.key} icon={x.icon} label={x.label} count={x.count} color={x.color} hint={x.hint} on={filter === x.key} onClick={() => setFilter(filter === x.key ? '' : x.key)} />)}
        </section>
        <div className="flex gap-2 flex-wrap items-center ml-auto">
          {role === 'marketing' && <Button variant="outline" onClick={() => setAdding(true)}>Add walk-in or call</Button>}
          {/* Only Marketing shares the form link and QR. */}
          {role === 'marketing' && <Button variant="primary" onClick={() => setSharing(true)}>Share form link / QR</Button>}
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <label className="flex-[1_1_260px] flex items-center gap-2 min-h-[40px] px-3 border border-input-line rounded-[10px] bg-input-bg text-muted text-[13px]">Search
          <input aria-label="Search inquiries" placeholder="Name, code, phone, email" value={search} onChange={(e) => setSearch(e.target.value)} className="flex-1 min-w-0 border-0 bg-transparent text-text text-[14px] outline-none" />
        </label>
        {/* Date range: "To" appears once "From" is set; clearing "From" clears both. */}
        <label className="flex items-center gap-2 min-h-[40px] px-3 border border-input-line rounded-[10px] bg-input-bg text-muted text-[12.5px]">From
          <input type="date" aria-label="From date" value={dateFrom} max={dateTo || undefined} onChange={(e) => { setDateFrom(e.target.value); if (!e.target.value) setDateTo(''); }} className="border-0 bg-transparent text-text text-[13px]" /></label>
        {dateFrom && (
          <label className="flex items-center gap-2 min-h-[40px] px-3 border border-input-line rounded-[10px] bg-input-bg text-muted text-[12.5px] animate-[panel-in_.18s_ease-out]">To
            <input type="date" aria-label="To date" value={dateTo} min={dateFrom} onChange={(e) => setDateTo(e.target.value)} className="border-0 bg-transparent text-text text-[13px]" /></label>
        )}
        {dateFrom && <button type="button" onClick={() => { setDateFrom(''); setDateTo(''); }} className="bg-transparent border-0 px-1 text-[12.5px] font-semibold text-accent cursor-pointer">Clear dates</button>}
        <label className="flex items-center gap-[6px] min-h-[40px] px-3 border border-input-line rounded-[10px] bg-input-bg text-muted text-[12.5px]">Sort
          <select aria-label="Sort by" value={sortBy} onChange={(e) => { setSortBy(e.target.value); setSortValue(''); setYear(''); }} className="border-0 bg-transparent text-text text-[13px] font-semibold">
            <option value="default">Default sort</option><option value="date">By year and month</option><option value="source">By source</option><option value="brand">By brand</option>
          </select>
        </label>
        {sortBy === 'date' && (
          <>
            <select aria-label="Year" value={year} onChange={(e) => setYear(e.target.value)} className="min-h-[40px] px-3 border border-input-line rounded-[10px] bg-input-bg text-text text-[13px] font-semibold">
              <option value="">Any year</option>{[0, 1, 2].map((d) => new Date().getFullYear() - d).map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
            <select aria-label="Month" value={sortValue} onChange={(e) => setSortValue(e.target.value)} className="min-h-[40px] px-3 border border-input-line rounded-[10px] bg-input-bg text-text text-[13px] font-semibold">
              <option value="">Any month</option>{['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'].map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </select>
          </>
        )}
        {sortBy === 'source' && (
          <select aria-label="Source" value={sortValue} onChange={(e) => setSortValue(e.target.value)} className="min-h-[40px] px-3 border border-input-line rounded-[10px] bg-input-bg text-text text-[13px] font-semibold">
            <option value="">Any source</option>{[['form', 'Public form'], ['walk_in', 'Walk-in'], ['call', 'Call'], ['facebook', 'Facebook'], ['viber', 'Viber'], ['gmail', 'Email'], ['referral', 'Referral']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        )}
        {sortBy === 'brand' && (
          <select aria-label="Brand" value={sortValue} onChange={(e) => setSortValue(e.target.value)} className="min-h-[40px] px-3 border border-input-line rounded-[10px] bg-input-bg text-text text-[13px] font-semibold">
            <option value="">Any brand</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        )}
        <label className="flex items-center gap-[6px] min-h-[40px] px-3 border border-input-line rounded-[10px] bg-input-bg text-muted text-[12.5px]">Status
          <select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value)} className="border-0 bg-transparent text-text text-[13px] font-semibold">
            <option value="">All statuses</option>{[['new', 'New'], ['contacted', 'Contacted'], ['no_answer', 'No answer'], ['endorsed', 'Endorsed'], ['converted', 'Applicant'], ['rejected', 'Not interested']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </label>
      </div>
      {error && <Notice type="error">{error}</Notice>}

      <div className="flex flex-wrap gap-4 items-start">
        <div className="flex-[999_1_620px] min-w-0 border border-line rounded-[14px] bg-panel overflow-x-auto">
          <div className="min-w-[820px]">
            <div className="grid grid-cols-[2fr_1.1fr_1.7fr_1.5fr_1.2fr_.8fr] gap-3 px-4 py-3 border-b border-line text-[11px] font-bold tracking-[.08em] uppercase text-muted">
              <span>Inquirer</span><span>Brand</span><span>Preferred location</span><span>Source</span><span>Status</span><span>Age</span>
            </div>
            {loading && !data ? <LoadingState label="Loading inquiries…" /> : shown.length === 0 ? <div className="p-6 text-[14px] text-muted">No inquiries here.</div> : paged.slice.map((r) => {
              const on = selected?.id === r.id;
              const [label, cls] = STATUS[r.state] ?? [r.state, 'bg-surface-subtle text-muted'];
              const age = daysAgo(r.created_at);
              return (
                <button key={r.id} type="button" aria-pressed={on} onClick={() => setPicked(on ? null : r.id)}
                  className={`w-full text-left grid grid-cols-[2fr_1.1fr_1.7fr_1.5fr_1.2fr_.8fr] gap-3 items-center px-4 py-3 border-0 border-b border-line cursor-pointer text-text ${on ? 'bg-surface-strong' : 'bg-transparent hover:bg-hover'}`}
                  style={{ borderLeft: `3px solid ${on ? '#6366f1' : 'transparent'}` }}>
                  <span className="flex flex-col gap-[2px] min-w-0"><span className="text-[14px] font-bold truncate">{r.lead_name}</span>
                    <span className={`text-[11.5px] ${r.duplicate_of_inquiry_id ? 'text-[#d97706]' : 'text-muted'}`}>{r.duplicate_of_inquiry_id ? 'Possible duplicate' : `${r.lead_code ?? ''}${r.email_confirmed_at ? ' · email confirmed' : ''}`}</span></span>
                  <span className="text-[13px]">{r.preferred_brand?.name ?? 'Not sure yet'}</span>
                  <span className="text-[12.5px] text-text-secondary">{r.no_preferred_location ? 'No location yet' : r.preferred_location ? [r.preferred_location.barangay, r.preferred_location.city].filter(Boolean).join(', ') : (r.preferred_franchise_location ?? '—')}</span>
                  <span className="flex flex-col items-start gap-[3px]"><Chip className="bg-surface-subtle text-text-secondary capitalize">{sourceLabel(r.source)}</Chip>{r.submitted_via === 'form' && <span className="text-[11px] text-muted">via the inquiry form</span>}</span>
                  <span><Chip className={cls}>{label}</Chip></span>
                  <span className={`text-[12.5px] font-bold ${r.state === 'new' && age >= 2 ? 'text-[#d97706]' : 'text-muted'}`}>{age} d</span>
                </button>
              );
            })}
          </div>
          <Pager paged={paged} label="inquiries" />
        </div>
        {selected && <InquiryPanel key={selected.id} row={selected} role={role} onClose={() => setPicked(null)} onDone={(m, goTo) => { setToast(m); reload({ silent: true }); if (goTo) navigate(goTo); }} />}
      </div>

      {adding && <AddInquiry onClose={() => setAdding(false)} onSaved={() => { setAdding(false); setToast('Inquiry added.'); reload(); }} />}
      {sharing && <ShareForm onClose={() => setSharing(false)} />}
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
  const load = () => api.get(`/inquiries/${row.id}`).then((r) => setDetail(r.data)).catch(() => {});
  useEffect(() => { load(); api.get('/pipeline/sales-users').then((r) => setSales(r.data)).catch(() => {}); }, [row.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const followUps = detail?.follow_ups ?? [];
  const contacted = (row.follow_up_count ?? followUps.length) > 0;
  const act = async (kind) => {
    setBusy(kind); setError('');
    try {
      if (kind === 'endorse') { const r = await api.post(`/inquiries/${row.id}/endorse`, { flow: 'redesign', endorsed_to_user_id: Number(salesId) || null }); onDone(r.message); }
      if (kind === 'create') { const r = await api.post(`/inquiries/${row.id}/convert`, { flow: 'redesign', assigned_sales_user_id: Number(salesId || row.endorsed_to_user_id) || null }); onDone('Applicant created at Orientation & Tasting.', `/applicants/${r.data.id}`); }
      if (kind === 'reject') { const r = await api.post(`/inquiries/${row.id}/reject`, { remarks: 'Not interested (from the contact log).' }); onDone(r.message); }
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
    <aside ref={panelRef} aria-label="Inquiry detail" className={`flex-[1_1_380px] max-w-[440px] min-w-0 border border-line rounded-[14px] bg-panel flex flex-col animate-[panel-in_.22s_ease-out] ${PANEL_STICKY}`}>
      <div className="p-[18px] border-b border-line flex flex-col gap-[10px]">
        <div className="flex justify-between gap-2"><span className="flex flex-col gap-[3px]"><span className="text-[18px] font-extrabold text-text">{row.lead_name}</span><span className="text-[12px] text-muted">{row.lead_code}</span></span>
          <span className="flex items-start gap-2"><Chip className={(STATUS[row.state] ?? [])[1]}>{(STATUS[row.state] ?? [row.state])[0]}</Chip><button type="button" aria-label="Close details" title="Close (Esc)" onClick={onClose} className="flex-none w-[32px] h-[32px] rounded-[9px] border border-line bg-transparent text-muted text-[18px] leading-none cursor-pointer hover:text-text hover:bg-hover">×</button></span></div>
        {row.duplicate_of_inquiry_id && <Notice type="warning">Same mobile or email as an earlier inquiry. Check before endorsing.</Notice>}
        {facts.map(([k, v]) => <div key={k} className="flex justify-between gap-3 text-[13px]"><span className="text-muted">{k}</span><span className="text-right text-text">{v}</span></div>)}
        {(row.message || row.remarks) && <span className="text-[12.5px] text-text-secondary px-3 py-[10px] rounded-[10px] bg-surface-subtle">“{row.message ?? row.remarks}”</span>}
      </div>
      <div className="p-[16px_18px] border-b border-line flex flex-col gap-[10px]">
        <SectionTitle>{role === 'marketing' ? 'Log a contact you made' : 'Contact log'}</SectionTitle>
        {role === 'marketing' && !['converted', 'rejected'].includes(row.status) && <ContactLog path={`/inquiries/${row.id}/follow-ups`} onSaved={() => { load(); onDone('Contact logged.'); }} />}
        {followUps.length === 0 && <span className="text-[12.5px] text-muted">No contact logged yet.{row.submitted_via === 'form' ? ' The form sent an automatic thank-you.' : ''}</span>}
        {followUps.slice(0, 5).map((f) => (
          <div key={f.id} className="flex gap-[10px] text-[12.5px]"><span className="flex-none w-[64px] text-muted">{fmtDate(f.contacted_at)}</span><span className="text-text">{CHANNEL_LABEL[f.channel] ?? f.channel} · {OUTCOME_LABEL[f.outcome] ?? f.outcome} · {f.notes}</span></div>
        ))}
      </div>
      <div className="p-[16px_18px] flex flex-col gap-[10px]">
        {error && <span className="text-[12.5px] text-[#ef4444]">{error}</span>}
        {role === 'marketing' && !['endorsed', 'converted', 'rejected'].includes(row.status) && (
          <>
            <SectionTitle>Endorse to Sales</SectionTitle>
            <select value={salesId} onChange={(e) => setSalesId(e.target.value)} className="min-h-[42px] px-3 rounded-[10px] border border-input-line bg-input-bg text-text text-[14px]">
              <option value="">Choose the Sales user</option>{sales.map((s) => <option key={s.id} value={s.id}>{s.full_name} · {s.open_applicants} open</option>)}
            </select>
            <div className="flex gap-2"><Button variant="primary" className="flex-1" busy={busy === 'endorse'} disabled={!contacted || !salesId} onClick={() => act('endorse')}>Endorse</Button></div>
            <span className="text-[11.5px] text-muted">{contacted ? 'Admin then creates the applicant.' : 'Endorse unlocks after you log at least one contact.'}</span>
          </>
        )}
        {role === 'admin' && row.status === 'endorsed' && (
          <>
            <SectionTitle>Create applicant</SectionTitle>
            <select value={salesId || row.endorsed_to_user_id || ''} onChange={(e) => setSalesId(e.target.value)} className="min-h-[42px] px-3 rounded-[10px] border border-input-line bg-input-bg text-text text-[14px]">
              <option value="">Choose the Sales user</option>{sales.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}
            </select>
            <div className="flex gap-2"><Button variant="primary" className="flex-1" busy={busy === 'create'} onClick={() => act('create')}>Create applicant</Button><Button variant="reject" busy={busy === 'reject'} onClick={() => act('reject')}>Not interested</Button></div>
            <span className="text-[11.5px] text-muted">The applicant starts at Orientation &amp; Tasting, ready to book.</span>
          </>
        )}
        {row.applicant && <Link to={`/applicants/${row.applicant.id}`} className="text-[13px] font-semibold text-accent">Open applicant {row.applicant.applicant_code}</Link>}
      </div>
    </aside>
  );
}

function AddInquiry({ onClose, onSaved }) {
  const [f, setF] = useState({ first_name: '', last_name: '', phone: '', email: '', source: 'walk_in', preferred_brand_id: '', remarks: '' });
  const [brands, setBrands] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get('/public/form-config').then((r) => setBrands(r.data.brands)).catch(() => {}); }, []);
  const save = async () => {
    setBusy(true); setError('');
    try { await api.post('/inquiries', { ...f, lead_name: `${f.first_name} ${f.last_name}`.trim(), preferred_brand_id: Number(f.preferred_brand_id) || null, email: f.email || null }); onSaved(); }
    catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const input = 'min-h-[42px] px-3 rounded-[10px] border border-input-line bg-input-bg text-text text-[14px]';
  return (
    <Modal title="Add walk-in or call" onClose={onClose} footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button variant="primary" busy={busy} onClick={save}>Save inquiry</Button></>}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="flex gap-2 sm:col-span-2">{[['walk_in', 'Walk-in'], ['call', 'Call']].map(([k, l]) => <button key={k} type="button" aria-pressed={f.source === k} onClick={() => setF({ ...f, source: k })} className={`min-h-[38px] px-4 rounded-full border text-[13px] font-bold cursor-pointer ${f.source === k ? 'border-[#6366f1] bg-surface-strong text-text' : 'border-line text-muted bg-transparent'}`}>{l}</button>)}</div>
        <input className={input} placeholder="First name" value={f.first_name} onChange={(e) => setF({ ...f, first_name: e.target.value })} />
        <input className={input} placeholder="Last name" value={f.last_name} onChange={(e) => setF({ ...f, last_name: e.target.value })} />
        <input className={input} placeholder="Mobile 09XXXXXXXXX" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        <input className={input} placeholder="Email (optional)" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        <select className={input} value={f.preferred_brand_id} onChange={(e) => setF({ ...f, preferred_brand_id: e.target.value })}><option value="">Brand</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>
        <input className={input} placeholder="Note (optional)" value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} />
      </div>
      {error && <p className="text-[13px] text-[#ef4444]">{error}</p>}
      <p className="text-[12px] text-muted">Everyone else fills in the public form themselves. Share it with Share form link / QR.</p>
    </Modal>
  );
}

function ShareForm({ onClose }) {
  const [tag, setTag] = useState('');
  const [qr, setQr] = useState('');
  // No link or QR until a source is chosen: every inquiry from a shared link must say where it came from.
  const source = tag.trim();
  const url = source ? `${window.location.origin}/inquire?src=${encodeURIComponent(source)}` : '';
  useEffect(() => {
    let live = true;
    setQr('');
    if (url) import('qrcode').then((m) => m.toDataURL(url, { width: 360, margin: 1 })).then((d) => live && setQr(d)).catch(() => live && setQr(''));
    return () => { live = false; };
  }, [url]);
  return (
    <Modal title="Share the inquiry form" onClose={onClose} footer={<Button variant="outline" onClick={onClose}>Close</Button>}>
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-[6px] text-[12.5px] font-semibold text-muted">Where will you send or post it? (each inquiry from this link is tagged with it)
          <div className="flex gap-2 flex-wrap">{SHARE_MAIN.map((s) => <SourceChoice key={s.label} source={s} on={tag === s.label} onPick={setTag} />)}</div>
          <span className="text-[11.5px] font-medium">Others:</span>
          <div className="flex gap-2 flex-wrap">{SHARE_OTHER.map((s) => <SourceChoice key={s.label} source={s} on={tag === s.label} onPick={setTag} />)}</div>
          <input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Or type another source" className="min-h-[40px] px-3 rounded-[10px] border border-input-line bg-input-bg text-text text-[14px]" />
          <span className="text-[11.5px] font-medium">In a chat (Messenger, Viber, Telegram) send the link; print the QR for posters and walk-in counters.</span>
        </label>
        {/* Same height with or without a QR, so the window does not jump when a source is picked. */}
        <div className="flex gap-2 items-center min-h-[44px]">
          <code className={`flex-1 break-all text-[12.5px] p-2 rounded-[8px] bg-surface-subtle ${url ? 'text-text' : 'text-muted'}`}>{url || 'The link appears once you choose a source.'}</code>
          <Button variant="primary" disabled={!url} onClick={() => navigator.clipboard?.writeText(url)}>Copy link</Button>
        </div>
        <div className="flex flex-col items-center justify-center gap-2 min-h-[268px] rounded-[12px] border border-dashed border-line bg-surface-subtle">
          {!url ? (
            <span className="max-w-[260px] text-center text-[12.5px] text-muted">Choose where you'll share it first. The QR is made for that source, so each inquiry from it is tagged correctly.</span>
          ) : qr ? (
            <>
              <img src={qr} alt={`QR code of the inquiry form link for ${source}`} className="w-[220px] h-[220px] bg-white p-2 rounded-[12px]" />
              <a href={qr} download={`inquiry-form-qr-${source.replace(/\W+/g, '-').toLowerCase()}.png`} className="text-[13px] font-bold text-accent">Download QR (PNG)</a>
            </>
          ) : <span className="text-[12.5px] text-muted">Making the QR…</span>}
        </div>
        {url ? <a href={url} target="_blank" rel="noreferrer" className="text-[13px] font-semibold text-accent w-max">Open the form</a>
          : <span aria-disabled="true" className="text-[13px] font-semibold text-muted w-max">Open the form</span>}
      </div>
    </Modal>
  );
}
