// Activities & Schedule · Pipeline (redesign): sessions grouped by day, a live status for every
// applicant (Scheduled → In session → Needs log → Log overdue → Waiting for Admin → Verified, or
// Did Not Attend). Nothing is marked by itself. Rules:
//  - only the applicant's assigned Sales user logs attendance; Admin verifies it in the stage review;
//  - logging opens at the session's start; 1 hour after its end it is "Log overdue": only Did Not
//    Attend (with a reason) is accepted, then the schedule is adjusted;
//  - Adjust Schedule opens the Schedule activity form (Master schedule) with the applicant and activity filled in;
//  - ?applicant=ID (from the Applicant record) shows that applicant only; the panel can show the rest of the session;
//  - Verified sessions leave the list; "Show completed" lists them by month or date.
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import SectionTabs from '../components/redesign/SectionTabs';
import { api, firstValidationMessage } from '../lib/api';
import useRemote from '../lib/useRemote';
import { useAuth } from '../context/AuthContext';
import { LoadingState, Notice } from '../components/ApiUi';
import { Button, Chip, MetricCard, Pager, usePaged, PANEL_STICKY, usePanelInView } from '../components/redesign/ui';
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
const field = 'min-h-[36px] px-2 rounded-[6px] border border-input-line bg-input-bg text-text text-[13px]';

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
  const [picked, setPicked] = useState(undefined);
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
  // From the Applicant record (?applicant=ID): that applicant's open session opens by itself
  // (picked stays undefined until a row is clicked or the panel is closed).
  const mine = focusApplicant ? sessions.filter((x) => x.people.some((p) => p.applicant_id === focusApplicant)) : [];
  const autoKey = (mine.find((x) => x.people.some((p) => p.applicant_id === focusApplicant && ['Log overdue', 'Needs log', 'In session'].includes(p.live_status))) ?? mine[0])?.key ?? null;
  const pickedKey = picked === undefined ? autoKey : picked;
  const selected = visible.find((s) => s.key === pickedKey) ?? null;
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
      {toast && <div role="status" className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-[8px] bg-[#16a34a] text-white text-[14px] font-semibold shadow-xl">{toast}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="m-0 text-[26px] font-extrabold text-text uppercase tracking-[.02em]">Pipeline sessions</h1>
        <div className="flex gap-2 flex-wrap items-center">
          <Button variant="primary" onClick={() => navigate('/activities/older?view=master-schedule&book=1')}>Book a session</Button>
        </div>
      </div>
      <SectionTabs set="activities" extra={{ Pipeline: dot }} />

      <section aria-label="Session summary" className="flex flex-wrap gap-[10px]">
        {queues.map((x) => <MetricCard quiet key={x.key} icon={x.icon} label={x.label} count={x.count} color={x.color} hint={x.hint} on={!showDone && queue === x.key} onClick={() => { setShowDone(false); setQueue(queue === x.key ? '' : x.key); }} />)}
      </section>

      <div className="flex gap-[6px] flex-wrap items-center">
        {[['all', 'All', 'var(--muted)'], ['orientation', 'Orientation & Tasting', TYPE_COLOR.orientation], ['training', 'Crew training', TYPE_COLOR.training]].map(([k, l, col]) => (
          <button key={k} type="button" onClick={() => setType(k)} className={`min-h-[36px] px-3 rounded-[6px] border text-[12.5px] font-semibold cursor-pointer inline-flex items-center gap-2 ${type === k ? 'border-[#6366f1] bg-surface-strong text-text' : 'border-line text-muted bg-transparent'}`}>
            <span className="w-[9px] h-[9px] rounded-full" style={{ background: col }} />{l}</button>
        ))}
        <button type="button" aria-pressed={showDone} onClick={() => { setShowDone(!showDone); setPicked(null); setQueue(''); }}
          className={`min-h-[36px] px-3 rounded-[6px] border text-[12.5px] font-semibold cursor-pointer inline-flex items-center gap-2 ${showDone ? 'border-[#16a34a] bg-[rgba(34,197,94,.12)] text-[#16a34a]' : 'border-line text-muted bg-transparent'}`}>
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
        {focusApplicant && <span className="inline-flex items-center gap-2 ml-2 text-[12.5px] text-muted">Showing one applicant only<Link to="/activities" onClick={() => setPicked(null)} className="font-semibold text-accent">Show everyone</Link></span>}
        <label className="ml-auto flex-[0_1_420px] min-w-[240px] flex items-center gap-2 min-h-[38px] px-3 border border-input-line rounded-[6px] bg-input-bg text-muted text-[13px]">Search
          <input aria-label="Search sessions" placeholder="Applicant, code, handler, place" value={searchText} onChange={(e) => setSearchText(e.target.value)} className="flex-1 min-w-0 border-0 bg-transparent text-text text-[14px] outline-none" />
        </label>
      </div>
      {(error || done.error) && <Notice type="error">{error || done.error}</Notice>}
      {showDone && <span className="-mt-[8px] text-[12.5px] text-muted">Completed and verified sessions of {doneBy === 'month' ? manila({ month: 'long', year: 'numeric' }).format(new Date(`${doneMonth}-01T00:00:00+08:00`)) : manila({ month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${doneDay}T00:00:00+08:00`))}, newest first.</span>}

      <div className="flex flex-wrap gap-4 items-start">
        <div className="flex-[999_1_640px] min-w-0 border border-line rounded-[8px] bg-panel overflow-x-auto">
          <div className="min-w-[860px]">
            <div className="grid grid-cols-[1.8fr_1.6fr_1.3fr_1.4fr_1.2fr_1.7fr] gap-3 px-4 py-3 border-b border-line text-[11px] font-bold tracking-[.08em] uppercase text-muted">
              <span>Applicants</span><span>Session</span><span>When</span><span>Where</span><span>Handler</span><span>Status</span>
            </div>
            {listLoading ? <LoadingState label="Loading sessions…" /> : groups.length === 0 ? <div className="p-6 text-[14px] text-muted">{showDone ? 'No completed sessions in this period.' : 'No sessions here.'}</div> : groups.map((g) => (
              <div key={g.label}>
                <div className="px-4 py-2 bg-surface-subtle text-[11.5px] font-extrabold text-text-secondary tracking-[.06em] uppercase border-b border-line">{g.label}</div>
                {g.items.map((s) => {
                  const on = selected?.key === s.key;
                  const mins = Math.round((new Date(s.ends_at) - new Date(s.starts_at)) / 60000);
                  // Opened for one applicant: the row names that applicant only.
                  const shown = focusApplicant ? s.people.filter((p) => p.applicant_id === focusApplicant) : s.people;
                  return (
                    <button key={s.key} type="button" aria-pressed={on} onClick={() => setPicked(on ? null : s.key)}
                      className={`w-full text-left grid grid-cols-[1.8fr_1.6fr_1.3fr_1.4fr_1.2fr_1.7fr] gap-3 items-center px-4 py-3 border-0 border-b border-line cursor-pointer text-text ${on ? 'bg-surface-strong' : 'bg-transparent hover:bg-hover'}`}
                      style={{ borderLeft: `3px solid ${on ? '#6366f1' : 'transparent'}` }}>
                      <span className="flex flex-col gap-[2px]"><span className="text-[13px] font-extrabold uppercase tracking-[.02em]">{shown[0].full_name}{!focusApplicant && s.people.length > 1 ? <span className="font-semibold normal-case text-muted">, +{s.people.length - 1}</span> : ''}</span><span className="text-[11.5px] text-muted">{focusApplicant ? (shown[0].live_status) : `${s.people.length} applicant${s.people.length > 1 ? 's' : ''}`}</span></span>
                      <span className="flex items-center gap-2"><span className="flex-none w-[9px] h-[9px] rounded-full" style={{ background: TYPE_COLOR[s.type] }} /><span className="flex flex-col gap-[2px]"><span className="text-[13px] font-normal">{s.label}</span><span className="text-[11.5px] text-muted">{s.brand || '—'}</span></span></span>
                      <span className="flex flex-col gap-[2px]"><span className="text-[13.5px] font-bold">{time(s.starts_at)} – {time(s.ends_at)}</span><span className="text-[11.5px] text-muted">{mins >= 60 ? `${Math.round(mins / 60)} hour${mins >= 120 ? 's' : ''}` : `${mins} min`}</span></span>
                      <span className="text-[12.5px] text-text-secondary">{s.venue ?? '—'}</span>
                      <span className="text-[12.5px] text-muted">{s.handler ?? '—'}</span>
                      <span><Chip className={STATUS_STYLE[focusApplicant ? shown[0].live_status : s.status]}>{focusApplicant ? shown[0].live_status : s.status}</Chip></span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <Pager paged={paged} label="sessions" />
        </div>
        {selected && <SessionPanel key={selected.key} session={selected} role={role} focusApplicant={focusApplicant} onClose={() => setPicked(null)} onDone={after} />}
      </div>

      <div className="flex flex-wrap gap-[14px] items-center px-4 py-3 border border-dashed border-line-strong rounded-[8px] text-[12px] text-muted">
        <b className="text-text">Session types</b>
        <span className="inline-flex items-center gap-[6px]"><span className="w-[10px] h-[10px] rounded-full" style={{ background: TYPE_COLOR.orientation }} />Orientation &amp; Tasting · stage 2 · up to 5 · office or online</span>
        <span className="inline-flex items-center gap-[6px]"><span className="w-[10px] h-[10px] rounded-full" style={{ background: TYPE_COLOR.training }} />Crew training · stage 6 · 1 · same brand</span>
        <b className="text-text ml-2">Statuses</b><span>Awaiting approval → Scheduled → In session → Needs log → Log overdue (1 hour after the end) → Waiting for Admin → Verified · or Did Not Attend</span>
        <span>Only the assigned Sales user logs attendance; Admin verifies. Mon–Fri 9–5, no past dates, 1-hour handler gap. Nothing is marked automatically.</span>
      </div>
    </div>
  );
}

function SessionPanel({ session, role, focusApplicant, onDone, onClose }) {
  const navigate = useNavigate();
  const panelRef = usePanelInView(session.key);
  const [brands, setBrands] = useState([]);
  const [marks, setMarks] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Opened for one applicant (from the record): the others in the session stay hidden until asked for.
  const [showAll, setShowAll] = useState(false);
  useEffect(() => { api.get('/public/form-config').then((r) => setBrands(r.data.brands)).catch(() => {}); }, []);
  const isSales = role === 'sales';
  const staff = isSales || role === 'admin';
  const started = new Date(session.starts_at).getTime() <= Date.now();
  const focused = focusApplicant && session.people.some((p) => p.applicant_id === focusApplicant);
  const people = focused && !showAll ? session.people.filter((p) => p.applicant_id === focusApplicant) : session.people;
  const others = session.people.length - (focused ? session.people.filter((p) => p.applicant_id === focusApplicant).length : session.people.length);
  // Only the assigned Sales user logs (the Sales list only holds their own applicants).
  const open = isSales ? people.filter((p) => ['In session', 'Needs log', 'Log overdue'].includes(p.live_status)) : [];
  const canLog = open.length > 0;
  const set = (id, patch) => setMarks((m) => ({ ...m, [id]: { ...(m[id] ?? {}), ...patch } }));
  const reasonOk = (p) => (marks[p.id]?.reason ?? '').trim().length >= 5;
  const validOf = (p) => { const m = marks[p.id]; return m && (m.attended === 'yes' ? (session.type !== 'orientation' || m.brand) : m.attended === 'no' && reasonOk(p)); };
  const ready = open.filter(validOf);
  const logOne = async (p) => {
    const m = marks[p.id];
    await api.post(`/activities/${p.id}/log`, { attended: m.attended, selected_brand_id: m.brand ? Number(m.brand) : undefined, reason: m.reason, notes: m.notes });
  };
  const forget = (p) => setMarks((m) => { const { [p.id]: _gone, ...rest } = m; return rest; });
  const save = async () => {
    setBusy(true); setError('');
    try {
      for (const p of ready) await logOne(p);
      onDone(`${ready.length} applicant${ready.length > 1 ? 's' : ''} logged.`);
      setMarks({});
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  // [Save]: Did Not Attend with its reason, for one applicant.
  const saveNotAttended = async (p) => {
    setBusy(true); setError('');
    try { await logOne(p); forget(p); onDone(`${p.full_name}: logged Did Not Attend.`); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  // [Adjust Schedule] opens the Schedule activity form in the Master schedule:
  //  - not logged yet (Scheduled / In session / Needs log): the booking itself moves (Edit form);
  //  - Did Not Attend (already logged, or marked here with a reason — saved first): a new booking,
  //    with the applicant and the activity filled in.
  const bookAgainLink = (p) => `/activities/older?view=master-schedule&applicant_id=${p.applicant_id}&activity_type=${session.type}&applicant_name=${encodeURIComponent(p.full_name ?? '')}`;
  const adjust = async (p) => {
    const m = marks[p.id] ?? {};
    setError('');
    if (p.live_status === 'Did Not Attend') { navigate(bookAgainLink(p)); return; }
    if (m.attended === 'no') {
      if (!reasonOk(p)) { setError('Give the reason for Did Not Attend first (at least 5 characters).'); return; }
      setBusy(true);
      try { await logOne(p); forget(p); navigate(bookAgainLink(p)); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
      return;
    }
    if (p.live_status === 'Log overdue') { setError('More than 1 hour after the end: mark Did Not Attend with a reason, then adjust the schedule.'); return; }
    navigate(`/activities/older?view=master-schedule&edit=${p.id}`);
  };
  const decide = async (p, action) => {
    setBusy(true); setError('');
    try {
      await api.post(`/activities/${p.id}/${action}`);
      onDone(action === 'approve' ? `Schedule approved for ${p.full_name}.` : `Schedule rejected for ${p.full_name}.`);
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const canAdjust = (p) => staff && (['Scheduled', 'In session', 'Needs log'].includes(p.live_status) || (p.live_status === 'Log overdue' && isSales) || (p.live_status === 'Did Not Attend' && !p.rebooked));

  const statusTone = { 'Log overdue': 'text-[#f87171]', 'Did Not Attend': 'text-[#f87171]', 'Needs log': 'text-[#fbbf24]', 'In session': 'text-[#38bdf8]', 'Waiting for Admin': 'text-[#a5b4fc]', 'Awaiting approval': 'text-[#c084fc]', Verified: 'text-[#4ade80]' };
  const loggedCount = people.filter((p) => !['In session', 'Needs log', 'Log overdue', 'Scheduled', 'Awaiting approval'].includes(p.live_status)).length;
  const dateLine = `${manila({ month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(session.starts_at))} · ${time(session.starts_at)} – ${time(session.ends_at)}`;
  const label = 'text-[12.5px] font-semibold text-muted';
  const seg = 'flex-1 min-h-[38px] px-3 rounded-[6px] border text-[13px] font-bold cursor-pointer transition-colors';
  const wide = 'w-full min-h-[42px]';

  return (
    <aside ref={panelRef} aria-label="Session detail" className={`flex-[1_1_380px] max-w-[440px] min-w-0 border border-line rounded-[8px] bg-panel flex flex-col animate-[panel-in_.22s_ease-out] ${PANEL_STICKY}`}>
      <div className="p-[20px_22px] border-b border-line flex justify-between items-start gap-3">
        <div className="flex flex-col gap-[6px] min-w-0">
          <span className="flex items-center gap-[10px]"><span className="flex-none w-[10px] h-[10px] rounded-full" style={{ background: TYPE_COLOR[session.type] }} /><span className="text-[19px] font-extrabold text-text">{session.label}</span></span>
          <span className="font-mono text-[13px] text-muted tracking-[.02em]">{dateLine}</span>
        </div>
        <button type="button" aria-label="Close details" title="Close (Esc)" onClick={onClose} className="flex-none w-[32px] h-[32px] rounded-[6px] border-0 bg-transparent text-muted text-[20px] leading-none cursor-pointer hover:text-text hover:bg-hover">×</button>
      </div>

      <div className="p-[18px_22px] flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-x-4 gap-y-[14px]">
          {[['Brand', session.brand || '—'], ['Where', session.venue ?? '—'], ['Handler', session.handler ?? '—'], ['Status', session.status]].map(([k, v]) => (
            <span key={k} className="flex flex-col gap-[3px] min-w-0"><span className={label}>{k}</span><span className={`text-[14px] font-bold break-words ${k === 'Status' ? statusTone[v] ?? 'text-text' : 'text-text'}`}>{v}</span></span>
          ))}
        </div>

        <div className="flex flex-col gap-[10px]">
          <span className="flex justify-between items-baseline gap-2">
            <span className="text-[11.5px] font-extrabold tracking-[.06em] uppercase text-muted">{canLog ? 'Log each applicant' : 'Applicants'}</span>
            <span className="text-[12px] font-semibold text-muted">{loggedCount} of {people.length} logged</span>
          </span>
          {focused && others > 0 && (
            <button type="button" aria-pressed={showAll} onClick={() => setShowAll(!showAll)} className="self-start border-0 bg-transparent p-0 text-[12px] font-bold text-accent cursor-pointer">
              {showAll ? 'Hide the others' : `Show all applicants in session (${session.people.length})`}
            </button>
          )}
          {people.map((p) => {
            const m = marks[p.id] ?? {};
            const loggable = open.includes(p);
            const overdue = p.live_status === 'Log overdue';
            const no = m.attended === 'no';
            return (
              <div key={p.id} className={`flex flex-col gap-3 p-[16px] rounded-[8px] border ${p.applicant_id === focusApplicant && showAll ? 'border-[#6366f1]' : 'border-line'} bg-surface-subtle`}>
                <div className="flex justify-between items-start gap-2">
                  <span className="flex flex-col gap-[3px] min-w-0">
                    <Link to={`/applicants/${p.applicant_id}`} className="text-[15px] font-bold text-text hover:text-accent no-underline">{p.full_name}</Link>
                    <span className="font-mono text-[12px] text-muted tracking-[.02em]">{p.applicant_code}</span>
                  </span>
                  <span className={`flex-none px-[10px] py-[4px] rounded-[6px] text-[12px] font-bold ${STATUS_STYLE[p.live_status] ?? 'bg-surface-strong text-muted'}`}>{p.live_status}</span>
                </div>
                {p.live_status === 'Did Not Attend' && (p.no_show_reason || p.rebooked) && <span className="text-[13px] text-muted">{p.no_show_reason}{p.rebooked ? `${p.no_show_reason ? ' · ' : ''}new date booked` : ''}</span>}
                {overdue && loggable && <span className="text-[13.5px] text-text-secondary">More than 1 hour after the session ended: it can only be logged as Did Not Attend, then moved to a new date.</span>}
                {overdue && !isSales && <span className="text-[13px] text-muted">Waiting for the assigned Sales user to log Did Not Attend and adjust the schedule.</span>}
                {loggable && (
                  <span className="flex gap-2">
                    {!overdue && <button type="button" aria-pressed={m.attended === 'yes'} onClick={() => set(p.id, { attended: 'yes' })} className={`${seg} ${m.attended === 'yes' ? 'bg-[rgba(34,197,94,.15)] text-[#4ade80] border-[#22c55e]' : 'border-line text-text-secondary bg-transparent hover:bg-hover'}`}>Attended</button>}
                    <button type="button" aria-pressed={no} onClick={() => set(p.id, { attended: 'no' })} className={`${seg} ${no ? 'bg-[#dc2626] text-white border-[#dc2626]' : 'border-[rgba(239,68,68,.45)] text-[#f87171] bg-[rgba(239,68,68,.08)] hover:bg-[rgba(239,68,68,.16)]'}`}>Did Not Attend</button>
                  </span>
                )}
                {loggable && m.attended === 'yes' && session.type === 'orientation' && (
                  <label className="flex flex-col gap-[6px]"><span className={label}>Brand the applicant chose</span>
                    <select value={m.brand ?? ''} onChange={(e) => set(p.id, { brand: e.target.value })} className={`${field} min-h-[42px]`}>
                      <option value="">Choose a brand</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                  </label>
                )}
                {loggable && no && (
                  <label className="flex flex-col gap-[6px]"><span className={label}>Reason</span>
                    <input value={m.reason ?? ''} onChange={(e) => set(p.id, { reason: e.target.value })} placeholder="Reason (e.g. called twice, no answer)" className={`${field} min-h-[42px]`} />
                  </label>
                )}
                {(loggable || canAdjust(p)) && (
                  <span className="flex flex-col gap-2">
                    {loggable && (
                      <Button variant="primary" className={wide} busy={busy} disabled={!no || !reasonOk(p)} onClick={() => saveNotAttended(p)}
                        title={!no ? 'Save is for Did Not Attend: choose it and give the reason' : undefined}>Save</Button>
                    )}
                    {canAdjust(p) && (
                      <Button variant={p.live_status === 'Did Not Attend' && !loggable ? 'primary' : 'outline'} className={wide} busy={busy}
                        disabled={overdue && !(no && reasonOk(p))} onClick={() => adjust(p)}>Adjust Schedule</Button>
                    )}
                  </span>
                )}
                {p.live_status === 'Awaiting approval' && (role === 'admin' ? (
                  <span className="flex flex-col gap-2">
                    <Button variant="approve" className={wide} busy={busy} onClick={() => decide(p, 'approve')}>Approve schedule</Button>
                    <Button variant="reject" className={wide} busy={busy} onClick={() => decide(p, 'reject')}>Reject</Button>
                  </span>
                ) : <span className="text-[13px] text-muted">Waiting for Admin to approve this booking.</span>)}
                {p.live_status === 'Waiting for Admin' && role === 'admin' && <Link to={`/applicants/${p.applicant_id}`} className="w-full"><Button variant="approve" className={wide}>Open to verify</Button></Link>}
              </div>
            );
          })}
          {focused && !showAll && others > 0 && <span className="text-[12px] text-muted">{others} other applicant{others > 1 ? 's' : ''} in this session hidden.</span>}
        </div>
      </div>

      <div className="p-[16px_22px] border-t border-line flex flex-col gap-[10px]">
        {error && <span className="text-[12.5px] text-[#ef4444]">{error}</span>}
        {canLog ? (
          <>
            <Button variant={ready.length === open.length ? 'primary' : 'outline'} className={wide} busy={busy} disabled={!ready.length} onClick={save}>Save log ({ready.length} of {open.length} logged)</Button>
            <span className="text-[12px] text-muted">Logging opens when the session starts and Attended closes 1 hour after it ends. Attended applicants go to Admin for verification.</span>
          </>
        ) : role === 'admin' ? <span className="text-[12.5px] text-muted">The assigned Sales user logs attendance; you verify it in the applicant&apos;s stage review.</span>
          : !started ? <span className="text-[12.5px] text-muted">Logging opens when the session starts. You can adjust the schedule before that.</span>
            : <span className="text-[12.5px] text-muted">Every applicant shown here is logged.</span>}
      </div>
    </aside>
  );
}
