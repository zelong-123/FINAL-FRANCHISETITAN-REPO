// Activities & Schedule · Pipeline (redesign): sessions grouped by day, a live status for every
// applicant (Scheduled → In session → Needs log → Log overdue → Waiting for Admin → Verified, or
// Did Not Attend). Nothing is marked Did Not Attend by itself: Sales logs it after the session starts.
// Canvas: "Activities & Schedule — Pipeline". Booking opens in the Master schedule tab; Admin approves
// Sales bookings here (Awaiting approval).
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import SectionTabs from '../components/redesign/SectionTabs';
import { api, firstValidationMessage } from '../lib/api';
import useRemote from '../lib/useRemote';
import { useAuth } from '../context/AuthContext';
import { LoadingState, Notice } from '../components/ApiUi';
import { Button, Chip, MetricCard, Pager, SectionTitle, fmtDateTime, usePaged, PANEL_STICKY, usePanelInView } from '../components/redesign/ui';
import { FaCalendarDay, FaClipboardList, FaClock, FaHourglassHalf, FaTriangleExclamation } from 'react-icons/fa6';

const TYPE_COLOR = { orientation: '#818cf8', training: '#f472b6' };
const STATUS_STYLE = {
  Scheduled: 'bg-[rgba(148,163,184,.18)] text-muted', 'In session': 'bg-[rgba(56,189,248,.15)] text-[#0ea5e9]',
  'Needs log': 'bg-[rgba(251,191,36,.16)] text-[#d97706]', 'Log overdue': 'bg-[rgba(239,68,68,.18)] text-[#ef4444]',
  'Waiting for Admin': 'bg-[rgba(99,102,241,.18)] text-[#6366f1]', Verified: 'bg-[rgba(34,197,94,.15)] text-[#16a34a]',
  'Did Not Attend': 'bg-[rgba(248,113,113,.15)] text-[#ef4444]',
  'Awaiting approval': 'bg-[rgba(168,85,247,.16)] text-[#a855f7]',
};
const RANK = ['Log overdue', 'Needs log', 'In session', 'Waiting for Admin', 'Awaiting approval', 'Scheduled', 'Did Not Attend', 'Verified'];
const dayKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(d));
const dayLabel = (d) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(d));
const time = (d) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', hour: 'numeric', minute: '2-digit' }).format(new Date(d));

export default function SessionsBoard() {
  const { role } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const focusApplicant = Number(params.get('applicant')) || null;
  // Older links (/schedule, the bell): ?view=master-schedule&session=… opens the Master schedule.
  useEffect(() => { if (params.get('view')) navigate(`/activities/older?${params.toString()}`, { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [type, setType] = useState('all');
  const [queue, setQueue] = useState('');
  const [searchText, setSearchText] = useState('');
  const [picked, setPicked] = useState(null);
  const [toast, setToast] = useState('');
  const { data, loading, error, reload } = useRemote(() => api.get('/pipeline/sessions').then((r) => r.data), []);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(''), 3500); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { const t = setInterval(() => reload({ silent: true }), 60_000); return () => clearInterval(t); }, [reload]);

  const sessions = useMemo(() => {
    const map = new Map();
    for (const r of data?.rows ?? []) {
      const key = `${r.activity_type}|${r.starts_at}|${r.venue ?? ''}|${r.handler ?? ''}`;
      if (!map.has(key)) map.set(key, { key, type: r.activity_type, label: r.type_label, starts_at: r.starts_at, ends_at: r.ends_at, venue: r.venue, handler: r.handler, people: [] });
      map.get(key).people.push(r);
    }
    return [...map.values()].map((s) => ({ ...s, status: RANK.find((x) => s.people.some((p) => p.live_status === x)) ?? 'Scheduled', brand: [...new Set(s.people.map((p) => p.brand).filter(Boolean))].join(', ') }));
  }, [data]);
  const today = dayKey(new Date());
  const needle = searchText.trim().toLowerCase();
  const matches = (s) => !needle || [s.label, s.venue, s.handler, s.brand, ...s.people.flatMap((p) => [p.full_name, p.applicant_code])]
    .some((v) => String(v ?? '').toLowerCase().includes(needle));
  const visible = sessions.filter((s) => (type === 'all' || s.type === type) && matches(s)
    && (!queue || (queue === 'today' ? dayKey(s.starts_at) === today : queue === 'did_not_attend' ? s.people.some((p) => p.live_status === 'Did Not Attend') : s.people.some((p) => p.live_status === queue)))
    && (!focusApplicant || s.people.some((p) => p.applicant_id === focusApplicant)));
  // Sessions needing action first, then by day; 10 sessions a page, grouped by day within the page.
  const ordered = [...visible.filter((s) => ['Needs log', 'Log overdue', 'Waiting for Admin'].includes(s.status) && dayKey(s.starts_at) < today),
    ...visible.filter((s) => !(['Needs log', 'Log overdue', 'Waiting for Admin'].includes(s.status) && dayKey(s.starts_at) < today))];
  const paged = usePaged(ordered, `${type}|${queue}|${focusApplicant}|${needle}`);
  const needsAction = paged.slice.filter((s) => ['Needs log', 'Log overdue', 'Waiting for Admin'].includes(s.status) && dayKey(s.starts_at) < today);
  const groups = [];
  if (needsAction.length) groups.push({ label: 'Earlier · needs action', items: needsAction });
  for (const s of paged.slice.filter((x) => !needsAction.includes(x))) {
    const label = dayKey(s.starts_at) === today ? `Today · ${dayLabel(s.starts_at)}` : dayLabel(s.starts_at);
    let g = groups.find((x) => x.label === label);
    if (!g) { g = { label, items: [] }; groups.push(g); }
    g.items.push(s);
  }
  // The details panel stays hidden until a session is picked; Esc or × hides it again.
  const selected = visible.find((s) => s.key === picked) ?? null;
  useEffect(() => { const onKey = (e) => { if (e.key === 'Escape') setPicked(null); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, []);
  const c = data?.counts;
  const queues = c ? [
    { key: 'Needs log', icon: FaClipboardList, label: 'Needs log', count: c.needs_log, hint: 'Ended, attendance not logged', color: '#d97706' },
    { key: 'Log overdue', icon: FaTriangleExclamation, label: 'Log overdue', count: c.overdue, hint: '24 h+ since the end, no log', color: '#ef4444' },
    { key: 'today', icon: FaCalendarDay, label: 'Today', count: c.today, hint: 'Sessions today', color: '#0ea5e9' },
    { key: 'Waiting for Admin', icon: FaClock, label: 'Waiting for Admin', count: c.waiting_admin, hint: 'Logged, to verify', color: '#6366f1' },
    { key: 'Awaiting approval', icon: FaHourglassHalf, label: 'Awaiting approval', count: c.awaiting_approval ?? 0, hint: 'Booked by Sales, Admin approves', color: '#a855f7' },
  ] : [];
  const dot = (c?.needs_log ?? 0) + (c?.overdue ?? 0);

  return (
    <div className="page-container w-full max-w-[1680px] mx-auto box-border px-[clamp(6px,0.7vw,12px)] pt-[4px] pb-[24px] flex flex-col gap-[18px]">
      {toast && <div role="status" className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-[12px] bg-[#16a34a] text-white text-[14px] font-semibold shadow-xl">{toast}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-[26px] font-extrabold text-text uppercase tracking-[.02em]">Pipeline sessions</h1>
        <div className="flex gap-2 flex-wrap items-center">
          <Button variant="primary" onClick={() => navigate('/activities/older?view=master-schedule&book=1')}>Book a session</Button>
        </div>
      </div>
      <SectionTabs set="activities" extra={{ Pipeline: dot }} />

      <section aria-label="Session summary" className="flex flex-wrap gap-[10px]">
        {queues.map((x) => <MetricCard key={x.key} icon={x.icon} label={x.label} count={x.count} color={x.color} hint={x.hint} on={queue === x.key} onClick={() => setQueue(queue === x.key ? '' : x.key)} />)}
      </section>

      <div className="flex gap-[6px] flex-wrap">
        {[['all', 'All', 'var(--muted)'], ['orientation', 'Orientation & Tasting', TYPE_COLOR.orientation], ['training', 'Crew training', TYPE_COLOR.training]].map(([k, l, col]) => (
          <button key={k} type="button" onClick={() => setType(k)} className={`min-h-[36px] px-3 rounded-full border text-[12.5px] font-semibold cursor-pointer inline-flex items-center gap-2 ${type === k ? 'border-[#6366f1] bg-surface-strong text-text' : 'border-line text-muted bg-transparent'}`}>
            <span className="w-[9px] h-[9px] rounded-full" style={{ background: col }} />{l}</button>
        ))}
        {focusApplicant && <Link to="/activities" className="text-[12.5px] font-semibold text-accent self-center ml-2">Show everyone</Link>}
        <label className="ml-auto flex-[0_1_420px] min-w-[240px] flex items-center gap-2 min-h-[38px] px-3 border border-input-line rounded-[10px] bg-input-bg text-muted text-[13px]">Search
          <input aria-label="Search sessions" placeholder="Applicant, code, handler, place" value={searchText} onChange={(e) => setSearchText(e.target.value)} className="flex-1 min-w-0 border-0 bg-transparent text-text text-[14px] outline-none" />
        </label>
      </div>
      {error && <Notice type="error">{error}</Notice>}

      <div className="flex flex-wrap gap-4 items-start">
        <div className="flex-[999_1_640px] min-w-0 border border-line rounded-[14px] bg-panel overflow-x-auto">
          <div className="min-w-[860px]">
            <div className="grid grid-cols-[1.3fr_1.6fr_1.8fr_1.4fr_1.2fr_1.7fr] gap-3 px-4 py-3 border-b border-line text-[11px] font-bold tracking-[.08em] uppercase text-muted">
              <span>When</span><span>Session</span><span>Applicants</span><span>Where</span><span>Handler</span><span>Status</span>
            </div>
            {loading && !data ? <LoadingState label="Loading sessions…" /> : groups.length === 0 ? <div className="p-6 text-[14px] text-muted">No sessions here.</div> : groups.map((g) => (
              <div key={g.label}>
                <div className="px-4 py-2 bg-surface-subtle text-[11.5px] font-extrabold text-text-secondary tracking-[.06em] uppercase border-b border-line">{g.label}</div>
                {g.items.map((s) => {
                  const on = selected?.key === s.key;
                  const mins = Math.round((new Date(s.ends_at) - new Date(s.starts_at)) / 60000);
                  return (
                    <button key={s.key} type="button" aria-pressed={on} onClick={() => setPicked(on ? null : s.key)}
                      className={`w-full text-left grid grid-cols-[1.3fr_1.6fr_1.8fr_1.4fr_1.2fr_1.7fr] gap-3 items-center px-4 py-3 border-0 border-b border-line cursor-pointer text-text ${on ? 'bg-surface-strong' : 'bg-transparent hover:bg-hover'}`}
                      style={{ borderLeft: `3px solid ${on ? '#6366f1' : 'transparent'}` }}>
                      <span className="flex flex-col gap-[2px]"><span className="text-[13.5px] font-bold">{time(s.starts_at)} – {time(s.ends_at)}</span><span className="text-[11.5px] text-muted">{mins >= 60 ? `${Math.round(mins / 60)} hour${mins >= 120 ? 's' : ''}` : `${mins} min`}</span></span>
                      <span className="flex items-center gap-2"><span className="flex-none w-[9px] h-[9px] rounded-full" style={{ background: TYPE_COLOR[s.type] }} /><span className="flex flex-col gap-[2px]"><span className="text-[13px] font-bold">{s.label}</span><span className="text-[11.5px] text-muted">{s.brand || '—'}</span></span></span>
                      <span className="flex flex-col gap-[2px]"><span className="text-[13px] font-extrabold uppercase tracking-[.02em]">{s.people[0].full_name}{s.people.length > 1 ? <span className="font-semibold normal-case text-muted">, +{s.people.length - 1}</span> : ''}</span><span className="text-[11.5px] text-muted">{s.people.length} applicant{s.people.length > 1 ? 's' : ''}</span></span>
                      <span className="text-[12.5px] text-text-secondary">{s.venue ?? '—'}</span>
                      <span className="text-[12.5px] text-muted">{s.handler ?? '—'}</span>
                      <span><Chip className={STATUS_STYLE[s.status]}>{s.status}</Chip></span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <Pager paged={paged} label="sessions" />
        </div>
        {selected && <SessionPanel key={selected.key} session={selected} role={role} onClose={() => setPicked(null)} onDone={(m) => { setToast(m); reload({ silent: true }); }} />}
      </div>

      <div className="flex flex-wrap gap-[14px] items-center px-4 py-3 border border-dashed border-line-strong rounded-[12px] text-[12px] text-muted">
        <b className="text-text">Session types</b>
        <span className="inline-flex items-center gap-[6px]"><span className="w-[10px] h-[10px] rounded-full" style={{ background: TYPE_COLOR.orientation }} />Orientation &amp; Tasting · stage 2 · up to 5 · office or online</span>
        <span className="inline-flex items-center gap-[6px]"><span className="w-[10px] h-[10px] rounded-full" style={{ background: TYPE_COLOR.training }} />Crew training · stage 6 · 1 · same brand</span>
        <b className="text-text ml-2">Statuses</b><span>Awaiting approval (Sales booking) → Scheduled → In session → Needs log → Log overdue (24 h) → Waiting for Admin → Verified · or Did Not Attend</span>
        <span>Mon–Fri 9–5, no past dates, 1-hour handler gap. Nothing is marked Did Not Attend automatically.</span>
      </div>
    </div>
  );
}

function SessionPanel({ session, role, onDone, onClose }) {
  const panelRef = usePanelInView(session.key);
  const [brands, setBrands] = useState([]);
  const [marks, setMarks] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/public/form-config').then((r) => setBrands(r.data.brands)).catch(() => {}); }, []);
  const started = new Date(session.starts_at).getTime() <= Date.now();
  const open = session.people.filter((p) => ['In session', 'Needs log', 'Log overdue'].includes(p.live_status));
  const canLog = (role === 'sales' || role === 'admin') && started && open.length > 0;
  const set = (id, patch) => setMarks((m) => ({ ...m, [id]: { ...(m[id] ?? {}), ...patch } }));
  const ready = open.filter((p) => { const m = marks[p.id]; return m && (m.attended === 'yes' ? (session.type !== 'orientation' || m.brand) : m.attended === 'no' && (m.reason ?? '').trim().length >= 5); });
  const save = async () => {
    setBusy(true); setError('');
    try {
      for (const p of ready) {
        const m = marks[p.id];
        await api.post(`/activities/${p.id}/log`, { attended: m.attended, selected_brand_id: m.brand ? Number(m.brand) : undefined, reason: m.reason, notes: m.notes });
      }
      onDone(`${ready.length} applicant${ready.length > 1 ? 's' : ''} logged.`);
      setMarks({});
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const decide = async (p, action) => {
    setBusy(true); setError('');
    try {
      await api.post(`/activities/${p.id}/${action}`);
      onDone(action === 'approve' ? `Schedule approved for ${p.full_name}.` : `Schedule rejected for ${p.full_name}.`);
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const pill = (on, color) => `min-h-[32px] px-[10px] rounded-full border text-[12px] font-bold cursor-pointer ${on ? '' : 'border-line text-muted bg-transparent'}`
    + (on ? ` border-[${color}]` : '');
  return (
    <aside ref={panelRef} aria-label="Session detail" className={`flex-[1_1_380px] max-w-[440px] min-w-0 border border-line rounded-[14px] bg-panel flex flex-col animate-[panel-in_.22s_ease-out] ${PANEL_STICKY}`}>
      <div className="p-[18px] border-b border-line flex flex-col gap-2">
        <span className="flex items-center gap-2"><button type="button" aria-label="Close details" title="Close (Esc)" onClick={onClose} className="order-last ml-auto flex-none w-[32px] h-[32px] rounded-[9px] border border-line bg-transparent text-muted text-[18px] leading-none cursor-pointer hover:text-text hover:bg-hover">×</button><span className="w-[10px] h-[10px] rounded-full" style={{ background: TYPE_COLOR[session.type] }} /><span className="text-[18px] font-extrabold text-text">{session.label}</span></span>
        <span className="text-[13px] text-muted">{fmtDateTime(session.starts_at)} – {time(session.ends_at)}</span>
        {[['Brand', session.brand || '—'], ['Where', session.venue ?? '—'], ['Handler', session.handler ?? '—'], ['Status', session.status]].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 text-[13px]"><span className="text-muted">{k}</span><span className="text-right text-text">{v}</span></div>
        ))}
      </div>
      <div className="p-[16px_18px] border-b border-line flex flex-col gap-[10px]">
        <SectionTitle>{canLog ? 'Log each applicant' : 'Applicants'}</SectionTitle>
        {session.people.map((p) => {
          const m = marks[p.id] ?? {};
          const loggable = canLog && open.includes(p);
          return (
            <div key={p.id} className="flex flex-col gap-2 px-3 py-[10px] rounded-[10px] bg-surface-subtle border border-line">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <span className="flex flex-col gap-[2px]"><Link to={`/applicants/${p.applicant_id}`} className="text-[13px] font-extrabold uppercase tracking-[.02em] text-accent">{p.full_name}</Link><span className="text-[11.5px] text-muted">{p.applicant_code} · {p.live_status === 'Did Not Attend' ? p.no_show_reason : p.live_status}</span></span>
                {loggable ? (
                  <span className="flex gap-[6px]">
                    <button type="button" aria-pressed={m.attended === 'yes'} onClick={() => set(p.id, { attended: 'yes' })} className={`${pill(m.attended === 'yes', '#16a34a')} ${m.attended === 'yes' ? 'bg-[rgba(34,197,94,.15)] text-[#16a34a] border-[#16a34a]' : ''}`}>Attended</button>
                    <button type="button" aria-pressed={m.attended === 'no'} onClick={() => set(p.id, { attended: 'no' })} className={`${pill(m.attended === 'no', '#ef4444')} ${m.attended === 'no' ? 'bg-[rgba(239,68,68,.15)] text-[#ef4444] border-[#ef4444]' : ''}`}>Did Not Attend</button>
                  </span>
                ) : <Chip className={STATUS_STYLE[p.live_status]}>{p.live_status}</Chip>}
              </div>
              {loggable && m.attended === 'yes' && session.type === 'orientation' && (
                <select value={m.brand ?? ''} onChange={(e) => set(p.id, { brand: e.target.value })} className="min-h-[38px] px-2 rounded-[9px] border border-input-line bg-input-bg text-text text-[13px]">
                  <option value="">Brand the applicant chose</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              )}
              {loggable && m.attended === 'no' && <input value={m.reason ?? ''} onChange={(e) => set(p.id, { reason: e.target.value })} placeholder="Reason (e.g. called, no answer)" className="min-h-[38px] px-2 rounded-[9px] border border-input-line bg-input-bg text-text text-[13px]" />}
              {p.live_status === 'Did Not Attend' && (role === 'sales' || role === 'admin') && (
                <span className="flex gap-2"><Link to={`/activities/older?view=master-schedule&applicant_id=${p.applicant_id}&activity_type=${session.type}`}><Button variant="primary" className="min-h-[34px]">Reschedule</Button></Link><Link to="/activities/older?view=master-schedule"><Button variant="outline" className="min-h-[34px]">Open in Master schedule</Button></Link></span>
              )}
              {p.live_status === 'Awaiting approval' && (role === 'admin' ? (
                <span className="flex gap-2">
                  <Button variant="approve" className="min-h-[34px]" busy={busy} onClick={() => decide(p, 'approve')}>Approve schedule</Button>
                  <Button variant="reject" className="min-h-[34px]" busy={busy} onClick={() => decide(p, 'reject')}>Reject</Button>
                </span>
              ) : <span className="text-[11.5px] text-muted">Waiting for Admin to approve this booking.</span>)}
              {p.live_status === 'Waiting for Admin' && role === 'admin' && <Link to={`/applicants/${p.applicant_id}`} className="w-max"><Button variant="approve" className="min-h-[34px]">Open to verify</Button></Link>}
            </div>
          );
        })}
      </div>
      <div className="p-[16px_18px] flex flex-col gap-[10px]">
        {error && <span className="text-[12.5px] text-[#ef4444]">{error}</span>}
        {canLog ? (
          <>
            <Button variant={ready.length === open.length ? 'primary' : 'outline'} busy={busy} disabled={!ready.length} onClick={save}>Save log ({ready.length} of {open.length} logged)</Button>
            <span className="text-[11.5px] text-muted">Allowed only after the session starts. Attended applicants go to Admin for verification in their stage review.</span>
          </>
        ) : !started ? <span className="text-[12px] text-muted">Logging opens when the session starts. Nothing can be logged before that.</span>
          : <span className="text-[12px] text-muted">Every applicant in this session is logged.</span>}
      </div>
    </aside>
  );
}
