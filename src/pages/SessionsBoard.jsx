// Activities & Schedule · Pipeline (redesign): sessions grouped by day, a live status for every
// applicant (Scheduled → In session → Needs log → Log overdue → Waiting for Admin → Verified, or
// Did Not Attend). Nothing is marked by itself. Rules:
//  - only the applicant's assigned Sales user logs attendance; Admin verifies it in the stage review;
//  - logging opens at the session's start; 1 hour after its end it is "Log overdue": only Did Not
//    Attend (with a reason) is accepted, then the schedule is adjusted;
//  - Adjust schedule opens here, in the side panel (Admin: moved at once; Sales: Admin approves);
//  - Verified sessions leave the list; "Show completed" lists them by month or date.
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import SectionTabs from '../components/redesign/SectionTabs';
import { api, firstValidationMessage } from '../lib/api';
import useRemote from '../lib/useRemote';
import { useAuth } from '../context/AuthContext';
import { LoadingState, Notice } from '../components/ApiUi';
import { Button, Chip, MetricCard, Pager, SectionTitle, fmtDateTime, usePaged, PANEL_STICKY, usePanelInView } from '../components/redesign/ui';
import { FaCalendarDay, FaCalendarCheck, FaClipboardList, FaClock, FaHourglassHalf, FaTriangleExclamation } from 'react-icons/fa6';

const TYPE_COLOR = { orientation: '#818cf8', training: '#f472b6' };
const STATUS_STYLE = {
  Scheduled: 'bg-[rgba(148,163,184,.18)] text-muted', 'In session': 'bg-[rgba(56,189,248,.15)] text-[#0ea5e9]',
  'Needs log': 'bg-[rgba(251,191,36,.16)] text-[#d97706]', 'Log overdue': 'bg-[rgba(239,68,68,.18)] text-[#ef4444]',
  'Waiting for Admin': 'bg-[rgba(99,102,241,.18)] text-[#6366f1]', Verified: 'bg-[rgba(34,197,94,.15)] text-[#16a34a]',
  'Did Not Attend': 'bg-[rgba(248,113,113,.15)] text-[#ef4444]',
  'Awaiting approval': 'bg-[rgba(168,85,247,.16)] text-[#a855f7]',
};
const RANK = ['Log overdue', 'Needs log', 'In session', 'Waiting for Admin', 'Awaiting approval', 'Scheduled', 'Did Not Attend', 'Verified'];
const NEEDS_ACTION = ['Needs log', 'Log overdue', 'Waiting for Admin'];
const manila = (opts) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', ...opts });
const dayKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(d));
const dayLabel = (d) => manila({ weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(d));
const time = (d) => manila({ hour: 'numeric', minute: '2-digit' }).format(new Date(d));
const field = 'min-h-[36px] px-2 rounded-[9px] border border-input-line bg-input-bg text-text text-[13px]';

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
  // "Show completed": verified sessions of one month or one day.
  const [showDone, setShowDone] = useState(false);
  const [doneBy, setDoneBy] = useState('month');
  const [doneMonth, setDoneMonth] = useState(() => dayKey(new Date()).slice(0, 7));
  const [doneDay, setDoneDay] = useState(() => dayKey(new Date()));
  const { data, loading, error, reload } = useRemote(() => api.get('/pipeline/sessions').then((r) => r.data), []);
  const done = useRemote(() => (showDone
    ? api.get('/pipeline/sessions', doneBy === 'month' ? { completed: 1, month: doneMonth } : { completed: 1, from: doneDay, to: doneDay }).then((r) => r.data)
    : Promise.resolve(null)), [showDone, doneBy, doneMonth, doneDay]);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(''), 3500); return () => clearTimeout(t); }, [toast]);
  useEffect(() => { const t = setInterval(() => reload({ silent: true }), 60_000); return () => clearInterval(t); }, [reload]);

  const source = showDone ? done.data : data;
  const sessions = useMemo(() => {
    const map = new Map();
    for (const r of source?.rows ?? []) {
      const key = `${r.activity_type}|${r.starts_at}|${r.venue ?? ''}|${r.handler ?? ''}`;
      if (!map.has(key)) map.set(key, { key, type: r.activity_type, label: r.type_label, starts_at: r.starts_at, ends_at: r.ends_at, venue: r.venue, handler: r.handler, people: [] });
      map.get(key).people.push(r);
    }
    return [...map.values()].map((s) => ({ ...s, status: RANK.find((x) => s.people.some((p) => p.live_status === x)) ?? 'Scheduled', brand: [...new Set(s.people.map((p) => p.brand).filter(Boolean))].join(', ') }));
  }, [source]);
  const today = dayKey(new Date());
  const needle = searchText.trim().toLowerCase();
  const matches = (s) => !needle || [s.label, s.venue, s.handler, s.brand, ...s.people.flatMap((p) => [p.full_name, p.applicant_code])]
    .some((v) => String(v ?? '').toLowerCase().includes(needle));
  const visible = sessions.filter((s) => (type === 'all' || s.type === type) && matches(s)
    && (showDone || !queue || (queue === 'today' ? dayKey(s.starts_at) === today : s.people.some((p) => p.live_status === queue)))
    && (!focusApplicant || s.people.some((p) => p.applicant_id === focusApplicant)));
  // Sessions needing action first, then by day (completed: newest first); 10 a page, grouped by day.
  const late = (s) => !showDone && NEEDS_ACTION.includes(s.status) && dayKey(s.starts_at) < today;
  const ordered = [...visible.filter(late), ...visible.filter((s) => !late(s))];
  const paged = usePaged(ordered, `${type}|${queue}|${focusApplicant}|${needle}|${showDone}|${doneBy}|${doneMonth}|${doneDay}`);
  const groups = [];
  const earlier = paged.slice.filter(late);
  if (earlier.length) groups.push({ label: 'Earlier · needs action', items: earlier });
  for (const s of paged.slice.filter((x) => !late(x))) {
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
    { key: 'Needs log', icon: FaClipboardList, label: 'Needs log', count: c.needs_log, hint: 'Ended up to 1 hour ago, attendance not logged', color: '#d97706' },
    { key: 'Log overdue', icon: FaTriangleExclamation, label: 'Log overdue', count: c.overdue, hint: 'More than 1 hour after the end, no log: Did Not Attend only', color: '#ef4444' },
    { key: 'today', icon: FaCalendarDay, label: 'Today', count: c.today, hint: 'Sessions today', color: '#0ea5e9' },
    { key: 'Waiting for Admin', icon: FaClock, label: 'Waiting for Admin', count: c.waiting_admin, hint: 'Logged, to verify', color: '#6366f1' },
    { key: 'Awaiting approval', icon: FaHourglassHalf, label: 'Awaiting approval', count: c.awaiting_approval ?? 0, hint: 'Booked or moved by Sales, Admin approves', color: '#a855f7' },
  ] : [];
  const dot = (c?.needs_log ?? 0) + (c?.overdue ?? 0);
  const listLoading = showDone ? done.loading && !done.data : loading && !data;
  const after = (m) => { setToast(m); reload({ silent: true }); if (showDone) done.reload?.({ silent: true }); };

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
        {queues.map((x) => <MetricCard key={x.key} icon={x.icon} label={x.label} count={x.count} color={x.color} hint={x.hint} on={!showDone && queue === x.key} onClick={() => { setShowDone(false); setQueue(queue === x.key ? '' : x.key); }} />)}
      </section>

      <div className="flex gap-[6px] flex-wrap items-center">
        {[['all', 'All', 'var(--muted)'], ['orientation', 'Orientation & Tasting', TYPE_COLOR.orientation], ['training', 'Crew training', TYPE_COLOR.training]].map(([k, l, col]) => (
          <button key={k} type="button" onClick={() => setType(k)} className={`min-h-[36px] px-3 rounded-full border text-[12.5px] font-semibold cursor-pointer inline-flex items-center gap-2 ${type === k ? 'border-[#6366f1] bg-surface-strong text-text' : 'border-line text-muted bg-transparent'}`}>
            <span className="w-[9px] h-[9px] rounded-full" style={{ background: col }} />{l}</button>
        ))}
        <button type="button" aria-pressed={showDone} onClick={() => { setShowDone(!showDone); setPicked(null); setQueue(''); }}
          className={`min-h-[36px] px-3 rounded-full border text-[12.5px] font-semibold cursor-pointer inline-flex items-center gap-2 ${showDone ? 'border-[#16a34a] bg-[rgba(34,197,94,.12)] text-[#16a34a]' : 'border-line text-muted bg-transparent'}`}>
          <FaCalendarCheck aria-hidden="true" /> Show completed
        </button>
        {showDone && (
          <span className="inline-flex items-center gap-[6px] animate-[panel-in_.18s_ease-out]">
            <select aria-label="Completed by" value={doneBy} onChange={(e) => setDoneBy(e.target.value)} className={field}>
              <option value="month">Month</option><option value="date">Specific date</option>
            </select>
            {doneBy === 'month'
              ? <input type="month" aria-label="Month" value={doneMonth} max={today.slice(0, 7)} onChange={(e) => e.target.value && setDoneMonth(e.target.value)} className={field} />
              : <input type="date" aria-label="Date" value={doneDay} max={today} onChange={(e) => e.target.value && setDoneDay(e.target.value)} className={field} />}
          </span>
        )}
        {focusApplicant && <Link to="/activities" className="text-[12.5px] font-semibold text-accent self-center ml-2">Show everyone</Link>}
        <label className="ml-auto flex-[0_1_420px] min-w-[240px] flex items-center gap-2 min-h-[38px] px-3 border border-input-line rounded-[10px] bg-input-bg text-muted text-[13px]">Search
          <input aria-label="Search sessions" placeholder="Applicant, code, handler, place" value={searchText} onChange={(e) => setSearchText(e.target.value)} className="flex-1 min-w-0 border-0 bg-transparent text-text text-[14px] outline-none" />
        </label>
      </div>
      {(error || done.error) && <Notice type="error">{error || done.error}</Notice>}
      {showDone && <span className="-mt-[8px] text-[12.5px] text-muted">Completed and verified sessions of {doneBy === 'month' ? manila({ month: 'long', year: 'numeric' }).format(new Date(`${doneMonth}-01T00:00:00+08:00`)) : manila({ month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${doneDay}T00:00:00+08:00`))}, newest first.</span>}

      <div className="flex flex-wrap gap-4 items-start">
        <div className="flex-[999_1_640px] min-w-0 border border-line rounded-[14px] bg-panel overflow-x-auto">
          <div className="min-w-[860px]">
            <div className="grid grid-cols-[1.3fr_1.6fr_1.8fr_1.4fr_1.2fr_1.7fr] gap-3 px-4 py-3 border-b border-line text-[11px] font-bold tracking-[.08em] uppercase text-muted">
              <span>When</span><span>Session</span><span>Applicants</span><span>Where</span><span>Handler</span><span>Status</span>
            </div>
            {listLoading ? <LoadingState label="Loading sessions…" /> : groups.length === 0 ? <div className="p-6 text-[14px] text-muted">{showDone ? 'No completed sessions in this period.' : 'No sessions here.'}</div> : groups.map((g) => (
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
        {selected && <SessionPanel key={selected.key} session={selected} role={role} onClose={() => setPicked(null)} onDone={after} />}
      </div>

      <div className="flex flex-wrap gap-[14px] items-center px-4 py-3 border border-dashed border-line-strong rounded-[12px] text-[12px] text-muted">
        <b className="text-text">Session types</b>
        <span className="inline-flex items-center gap-[6px]"><span className="w-[10px] h-[10px] rounded-full" style={{ background: TYPE_COLOR.orientation }} />Orientation &amp; Tasting · stage 2 · up to 5 · office or online</span>
        <span className="inline-flex items-center gap-[6px]"><span className="w-[10px] h-[10px] rounded-full" style={{ background: TYPE_COLOR.training }} />Crew training · stage 6 · 1 · same brand</span>
        <b className="text-text ml-2">Statuses</b><span>Awaiting approval → Scheduled → In session → Needs log → Log overdue (1 hour after the end) → Waiting for Admin → Verified · or Did Not Attend</span>
        <span>Only the assigned Sales user logs attendance; Admin verifies. Mon–Fri 9–5, no past dates, 1-hour handler gap. Nothing is marked automatically.</span>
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
  const [adjusting, setAdjusting] = useState(null); // the person whose schedule is being adjusted
  useEffect(() => { api.get('/public/form-config').then((r) => setBrands(r.data.brands)).catch(() => {}); }, []);
  const isSales = role === 'sales';
  const staff = isSales || role === 'admin';
  const started = new Date(session.starts_at).getTime() <= Date.now();
  // Only the assigned Sales user logs (the Sales list only holds their own applicants).
  const open = isSales ? session.people.filter((p) => ['In session', 'Needs log', 'Log overdue'].includes(p.live_status)) : [];
  const canLog = open.length > 0;
  const set = (id, patch) => setMarks((m) => ({ ...m, [id]: { ...(m[id] ?? {}), ...patch } }));
  const validOf = (p) => { const m = marks[p.id]; return m && (m.attended === 'yes' ? (session.type !== 'orientation' || m.brand) : m.attended === 'no' && (m.reason ?? '').trim().length >= 5); };
  const ready = open.filter(validOf);
  const logOne = async (p) => {
    const m = marks[p.id];
    await api.post(`/activities/${p.id}/log`, { attended: m.attended, selected_brand_id: m.brand ? Number(m.brand) : undefined, reason: m.reason, notes: m.notes });
  };
  const save = async () => {
    setBusy(true); setError('');
    try {
      for (const p of ready) await logOne(p);
      onDone(`${ready.length} applicant${ready.length > 1 ? 's' : ''} logged.`);
      setMarks({});
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  // Overdue: Did Not Attend is saved first (with its reason), then the new date is chosen.
  const notAttendThenAdjust = async (p) => {
    setBusy(true); setError('');
    try {
      await logOne(p);
      setMarks((m) => { const { [p.id]: _gone, ...rest } = m; return rest; });
      setAdjusting({ ...p, live_status: 'Did Not Attend', no_show_reason: marks[p.id]?.reason });
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const decide = async (p, action) => {
    setBusy(true); setError('');
    try {
      await api.post(`/activities/${p.id}/${action}`);
      onDone(action === 'approve' ? `Schedule approved for ${p.full_name}.` : `Schedule rejected for ${p.full_name}.`);
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const pill = 'min-h-[32px] px-[10px] rounded-full border text-[12px] font-bold cursor-pointer';
  const offPill = 'border-line text-muted bg-transparent';
  const canAdjust = (p) => staff && ['Scheduled', 'In session', 'Needs log', 'Did Not Attend'].includes(p.live_status);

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
          const loggable = open.includes(p);
          const overdue = p.live_status === 'Log overdue';
          return (
            <div key={p.id} className="flex flex-col gap-2 px-3 py-[10px] rounded-[10px] bg-surface-subtle border border-line">
              <div className="flex flex-wrap justify-between items-center gap-2">
                <span className="flex flex-col gap-[2px] min-w-0"><Link to={`/applicants/${p.applicant_id}`} className="text-[13px] font-extrabold uppercase tracking-[.02em] text-accent">{p.full_name}</Link><span className="text-[11.5px] text-muted">{p.applicant_code} · {p.live_status === 'Did Not Attend' ? `Did Not Attend${p.no_show_reason ? ` — ${p.no_show_reason}` : ''}` : p.live_status}</span></span>
                {loggable ? (
                  <span className="flex gap-[6px] flex-wrap">
                    {!overdue && <button type="button" aria-pressed={m.attended === 'yes'} onClick={() => set(p.id, { attended: 'yes' })} className={`${pill} ${m.attended === 'yes' ? 'bg-[rgba(34,197,94,.15)] text-[#16a34a] border-[#16a34a]' : offPill}`}>Attended</button>}
                    <button type="button" aria-pressed={m.attended === 'no'} onClick={() => set(p.id, { attended: 'no' })} className={`${pill} ${m.attended === 'no' ? 'bg-[rgba(239,68,68,.15)] text-[#ef4444] border-[#ef4444]' : offPill}`}>Did Not Attend</button>
                    {!overdue && canAdjust(p) && <button type="button" onClick={() => setAdjusting(p)} className={`${pill} ${adjusting?.id === p.id ? 'bg-[rgba(99,102,241,.15)] text-[#6366f1] border-[#6366f1]' : offPill}`}>Adjust schedule</button>}
                  </span>
                ) : <Chip className={STATUS_STYLE[p.live_status]}>{p.live_status}</Chip>}
              </div>
              {overdue && loggable && !m.attended && <span className="text-[11.5px] text-[#ef4444]">More than 1 hour after the session ended: it can only be logged as Did Not Attend, then moved to a new date.</span>}
              {overdue && !isSales && <span className="text-[11.5px] text-muted">Waiting for the assigned Sales user to log Did Not Attend and adjust the schedule.</span>}
              {loggable && m.attended === 'yes' && session.type === 'orientation' && (
                <select value={m.brand ?? ''} onChange={(e) => set(p.id, { brand: e.target.value })} className={field}>
                  <option value="">Brand the applicant chose</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              )}
              {loggable && m.attended === 'no' && <input value={m.reason ?? ''} onChange={(e) => set(p.id, { reason: e.target.value })} placeholder="Reason (e.g. called twice, no answer)" className={field} />}
              {loggable && overdue && m.attended === 'no' && (
                <Button variant="primary" className="min-h-[34px] w-max" busy={busy} disabled={(m.reason ?? '').trim().length < 5} onClick={() => notAttendThenAdjust(p)}>Save and adjust schedule</Button>
              )}
              {!loggable && canAdjust(p) && adjusting?.id !== p.id && (
                <Button variant={p.live_status === 'Did Not Attend' ? 'primary' : 'outline'} className="min-h-[34px] w-max" onClick={() => setAdjusting(p)}>Adjust schedule</Button>
              )}
              {adjusting?.id === p.id && <AdjustForm person={adjusting} session={session} role={role} onCancel={() => setAdjusting(null)} onDone={(msg) => { setAdjusting(null); onDone(msg); }} />}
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
            <span className="text-[11.5px] text-muted">Logging opens when the session starts and Attended closes 1 hour after it ends. Attended applicants go to Admin for verification.</span>
          </>
        ) : role === 'admin' ? <span className="text-[12px] text-muted">The assigned Sales user logs attendance; you verify it in the applicant&apos;s stage review.</span>
          : !started ? <span className="text-[12px] text-muted">Logging opens when the session starts. You can adjust the schedule before that.</span>
            : <span className="text-[12px] text-muted">Every applicant in this session is logged.</span>}
      </div>
    </aside>
  );
}

const HOURS = [9, 10, 11, 12, 13, 14, 15, 16];
const pad = (n) => String(n).padStart(2, '0');

/** Adjust schedule, inside the panel: a weekday and a start time (Mon–Fri, 9 AM–5 PM, same length).
 * Before it is logged the booking itself moves; after Did Not Attend a new booking is made and the
 * old one stays as a record. Admin's change applies at once; Sales' goes to Admin for approval. */
function AdjustForm({ person, session, role, onCancel, onDone }) {
  const minutes = Math.max(60, Math.round((new Date(session.ends_at) - new Date(session.starts_at)) / 60000));
  const today = dayKey(new Date());
  const [day, setDay] = useState('');
  const [hour, setHour] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const rebook = person.live_status === 'Did Not Attend';
  const weekday = day ? new Date(`${day}T12:00:00+08:00`).getUTCDay() : null;
  const weekend = weekday === 0 || weekday === 6;
  const hours = HOURS.filter((h) => h * 60 + minutes <= 17 * 60);
  const nowParts = Number(manila({ hour: 'numeric', hourCycle: 'h23' }).format(new Date()));
  const usable = (h) => day > today || (day === today && h > nowParts);
  const send = async () => {
    setError('');
    if (!day || !hour) { setError('Choose the new date and time.'); return; }
    if (weekend) { setError('Sessions run Monday to Friday.'); return; }
    if (!usable(Number(hour))) { setError('Choose a time that has not passed.'); return; }
    const startsAt = `${day}T${pad(hour)}:00`;
    setBusy(true);
    try {
      if (rebook) await api.post(`/applicants/${person.applicant_id}/activities/set-again`, { starts_at: startsAt, duration_minutes: minutes });
      else await api.put(`/activities/${person.id}`, { starts_at: startsAt, duration_minutes: minutes });
      onDone(role === 'admin' ? `${person.full_name}: moved to ${dayLabel(`${startsAt}:00+08:00`)}, ${time(`${startsAt}:00+08:00`)}.`
        : `${person.full_name}: new schedule sent to Admin for approval.`);
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-col gap-2 p-[10px] rounded-[10px] border border-[#6366f1] bg-panel animate-[panel-in_.18s_ease-out]">
      <span className="text-[12.5px] font-bold text-text">{rebook ? 'Book a new date' : 'Move to another date'} · {Math.round(minutes / 60)} hour{minutes >= 120 ? 's' : ''}</span>
      <div className="flex flex-wrap gap-2">
        <input type="date" aria-label="New date" min={today} value={day} onChange={(e) => { setDay(e.target.value); setHour(''); }} className={`${field} flex-[1_1_150px]`} />
        <select aria-label="Start time" value={hour} onChange={(e) => setHour(e.target.value)} disabled={!day || weekend} className={`${field} flex-[1_1_120px]`}>
          <option value="">Start time</option>
          {hours.map((h) => <option key={h} value={h} disabled={!usable(h)}>{manila({ hour: 'numeric', minute: '2-digit' }).format(new Date(`2026-01-05T${pad(h)}:00:00+08:00`))}</option>)}
        </select>
      </div>
      {weekend && <span className="text-[11.5px] text-[#d97706]">Sessions run Monday to Friday.</span>}
      {error && <span className="text-[12px] text-[#ef4444]">{error}</span>}
      <span className="text-[11.5px] text-muted">{role === 'admin' ? 'Applies at once.' : 'Admin approves the new schedule.'} The same Master schedule rules apply (no conflicts, 1-hour handler gap{session.type === 'orientation' ? ', up to 5 per session' : ''}).</span>
      <span className="flex gap-2">
        <Button variant="primary" className="min-h-[34px]" busy={busy} disabled={!day || !hour || weekend} onClick={send}>{role === 'admin' ? 'Save new schedule' : 'Send for approval'}</Button>
        <Button variant="outline" className="min-h-[34px]" onClick={onCancel}>Cancel</Button>
      </span>
    </div>
  );
}
