// Activities & Schedule · Pipeline (redesign): sessions grouped by day, a live status for every
// applicant (Scheduled → In session → Needs log → Log overdue → Waiting for Admin → Verified, or
// Did Not Attend). Nothing is marked by itself. Rules:
//  - only the applicant's assigned Sales user completes a session (attendance per applicant, one save);
//    a blinking blue dot marks the sessions waiting for that. Saving sends the attended applicants to
//    Admin, who verifies them here (all at once, or returns one with a reason);
//  - logging opens at the session's start. Attended can be logged until the end of the next working day
//    ("Late log" when more than 1 hour after the end); then it is "Log overdue": Did Not Attend only;
//  - a booking by the assigned Sales user is official at once and emailed to the applicant, who may ask once
//    for another schedule; the request shows here (blue dot) and Sales approves or declines it;
//  - Adjust Schedule opens the Schedule activity form (Master schedule) with the applicant and activity filled in;
//  - ?applicant=ID (from the Applicant record) shows that applicant only; the panel can show the rest of the session;
//  - Verified sessions leave the list; "Show completed" lists them by month or date.
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import SectionTabs from '../components/redesign/SectionTabs';
import { api, firstValidationMessage } from '../lib/api';
import { ACTIVITY_COLORS } from '../lib/scheduleSessions';
import useRemote from '../lib/useRemote';
import useLiveRefresh from '../lib/useLiveRefresh';
import { useAuth } from '../context/AuthContext';
import { Modal, Notice } from '../components/ApiUi';
import { SkeletonShape } from '../components/SkeletonView';
import { SESSIONS } from '../lib/skeletonSamples';
import { Button, MetricCard, Pager, usePaged, PANEL_STICKY, usePanelInView } from '../components/redesign/ui';
import { FaBan, FaCalendarDay, FaCalendarCheck, FaClipboardList, FaClock, FaHourglassHalf, FaRightLeft, FaTriangleExclamation } from 'react-icons/fa6';
import EmptyArt from '../components/EmptyArt';
import { ClearButton } from '../components/Clearable';

const TYPE_COLOR = ACTIVITY_COLORS;
/** Status as coloured text, no background. */
const STATUS_STYLE = {
  Scheduled: 'text-text-secondary', 'In session': 'text-[#38bdf8]',
  'Needs log': 'text-[#fbbf24]', 'Log overdue': 'text-[#f87171]',
  'Waiting for Admin': 'text-[#8b8cff]', Verified: 'text-[#4ade80]',
  'Did Not Attend': 'text-[#f87171]',
  'Awaiting approval': 'text-[#c084fc]', 'Not approved': 'text-[#f87171]',
};
const RANK = ['Log overdue', 'Needs log', 'In session', 'Waiting for Admin', 'Not approved', 'Awaiting approval', 'Scheduled', 'Did Not Attend', 'Verified'];
const NEEDS_ACTION = ['Needs log', 'Log overdue', 'Waiting for Admin'];
const manila = (opts) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', ...opts });
const dayKey = (d) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date(d));
const dayLabel = (d) => manila({ weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(d));
const fullDate = (d) => manila({ month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(d));
const time = (d) => manila({ hour: 'numeric', minute: '2-digit' }).format(new Date(d));
const field = 'min-h-[36px] px-2 rounded-[10px] border border-input-line bg-input-bg text-text text-[13px]';

/** Ended, and somebody in it is not logged yet: the blue dot of the assigned Sales user. */
const toComplete = (s) => s.people.some((p) => ['Needs log', 'Log overdue'].includes(p.live_status));
/** Set, moved, approved or asked to be changed by somebody else, and not opened yet by this user. */
const NEWS_LABEL = { logged: 'Attendance to verify', new: 'New schedule', joined: 'Joined this session', merged: 'Merged into this session', moved: 'Schedule moved', approved: 'Schedule approved', change: 'New time to approve', kept: 'New time not approved', rejected: 'Schedule not approved' };
const newsLabel = (news, role) => (news === 'change' && role === 'sales' ? 'New time sent to Admin' : NEWS_LABEL[news]);
/** What happened to an applicant within the last two days: the "New" status of the Master schedule. */
const RECENT_LABEL = { new: 'Scheduled', joined: 'Joined', merged: 'Merged', moved: 'Rescheduled', change: 'Asked to move', approved: 'Approved' };
const hasNews = (s) => s.people.some((p) => p.news);
/** An applicant in it asked for another schedule, and Sales has not answered yet. */
const asksToMove = (p) => Boolean(p.request) && p.live_status === 'Scheduled';
const toAnswer = (s) => s.people.some(asksToMove);
/** What Admin has to approve: a schedule set by Sales, or a new time for an approved one. */
const toApprove = (p) => p.live_status === 'Awaiting approval' || Boolean(p.change);

export default function SessionsBoard() {
  const { role } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const focusApplicant = Number(params.get('applicant')) || null;
  // Older links (/schedule, the bell): ?view=master-schedule&session=… opens the Master schedule.
  useEffect(() => { if (params.get('view')) navigate(`/activities/older?${params.toString()}`, { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [type, setType] = useState('all');
  const [queue, setQueue] = useState('');
  const [searchText, setSearchText] = useState('');
  const [picked, setPicked] = useState(undefined);
  const [toast, setToast] = useState('');
  const [opened, setOpened] = useState({}); // schedules opened just now: { id: the list they were opened in }
  // "Show completed": verified sessions of one month or one day.
  const [showDone, setShowDone] = useState(false);
  // From the bell: { focusActivityId, focusApplicantId }. The page shows that session, whatever was open or filtered.
  const asked = location.state?.focusActivityId || location.state?.focusApplicantId ? location.state : null;
  useEffect(() => { if (asked) { setPicked(undefined); setShowDone(false); setQueue(''); setType('all'); setSearchText(''); } }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps
  // From the status "New" of the Master schedule: the applicants set, moved or merged within two days.
  const newOnly = queue === 'new';
  useEffect(() => { if (location.state?.newOnly) { setPicked(null); setShowDone(false); setQueue('new'); setType('all'); setSearchText(''); } }, [location.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const [doneBy, setDoneBy] = useState('month');
  const [doneMonth, setDoneMonth] = useState(() => dayKey(new Date()).slice(0, 7));
  const [doneDay, setDoneDay] = useState(() => dayKey(new Date()));
  const { data, loading, error, reload } = useRemote(() => api.get('/pipeline/sessions').then((r) => r.data), []);
  const done = useRemote(() => (showDone
    ? api.get('/pipeline/sessions', doneBy === 'month' ? { completed: 1, month: doneMonth } : { completed: 1, from: doneDay, to: doneDay }).then((r) => r.data)
    : Promise.resolve(null)), [showDone, doneBy, doneMonth, doneDay]);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(''), 3500); return () => clearTimeout(t); }, [toast]);
  useLiveRefresh(() => reload({ silent: true }));
  useEffect(() => { const t = setInterval(() => reload({ silent: true }), 60_000); return () => clearInterval(t); }, [reload]);

  const first = loading && !data;
  const listLoading = first || (showDone && done.loading && !done.data);
  const source = listLoading ? SESSIONS : showDone ? done.data : data;
  const sessions = useMemo(() => {
    const map = new Map();
    for (const r of source?.rows ?? []) {
      const key = `${r.activity_type}|${r.starts_at}|${r.venue ?? ''}|${r.handler ?? ''}|${r.live_status === 'Not approved'}`;
      if (!map.has(key)) map.set(key, { key, type: r.activity_type, label: r.type_label, starts_at: r.starts_at, ends_at: r.ends_at, venue: r.venue, handler: r.handler, people: [] });
      map.get(key).people.push(opened[r.id] === source ? { ...r, news: null } : r);
    }
    // Who asked for another schedule comes first in the session.
    return [...map.values()].map((s) => ({ ...s, people: [...s.people].sort((a, b) => (Number(Boolean(b.news)) - Number(Boolean(a.news))) || (Number(Boolean(b.recent)) - Number(Boolean(a.recent))) || (Number(asksToMove(b)) - Number(asksToMove(a)))), status: RANK.find((x) => s.people.some((p) => p.live_status === x)) ?? 'Scheduled', brand: [...new Set(s.people.map((p) => p.brand).filter(Boolean))].join(', ') }));
  }, [source, opened]);
  const today = dayKey(new Date());
  const needle = searchText.trim().toLowerCase();
  const matches = (s) => !needle || [s.label, s.venue, s.handler, s.brand, ...s.people.flatMap((p) => [p.full_name, p.applicant_code])]
    .some((v) => String(v ?? '').toLowerCase().includes(needle));
  // The samples of the loading view belong to nobody: they are never filtered by applicant.
  const visible = listLoading ? (focusApplicant ? sessions.slice(0, 1) : sessions) : sessions.filter((s) => (type === 'all' || s.type === type) && matches(s)
    && (showDone || !queue || (queue === 'today' ? dayKey(s.starts_at) === today : newOnly ? s.people.some((p) => p.recent) : queue === 'requests' ? toAnswer(s) : queue === 'Awaiting approval' ? s.people.some(toApprove) : s.people.some((p) => p.live_status === queue)))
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
  const askedSession = asked?.focusActivityId ? sessions.find((x) => x.people.some((p) => Number(p.id) === asked.focusActivityId)) : null;
  // Finished or moved meanwhile: the applicant's record has the whole story.
  useEffect(() => {
    if (!asked || !data || showDone || askedSession || (!asked.focusActivityId && mine.length)) return;
    if (asked.focusApplicantId) navigate(`/applicants/${asked.focusApplicantId}`, { replace: true });
    else { setToast('That session is no longer in the list.'); navigate('/activities', { replace: true, state: null }); }
  }, [location.key, Boolean(data)]); // eslint-disable-line react-hooks/exhaustive-deps
  const autoKey = (askedSession ?? mine.find((x) => x.people.some((p) => p.applicant_id === focusApplicant && ['Log overdue', 'Needs log', 'In session'].includes(p.live_status))) ?? mine[0])?.key ?? null;
  const pickedKey = picked === undefined ? autoKey : picked;
  const selected = visible.find((s) => s.key === pickedKey) ?? null;
  useEffect(() => { const onKey = (e) => { if (e.key === 'Escape' && !document.querySelector('[aria-modal="true"]')) setPicked(null); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, []);
  // The dot leaves the list at once, but stays beside the name in the details while they are open.
  const [fresh, setFresh] = useState({ key: null, ids: [] });
  // Opening a session is enough: its blue dot goes away, whatever is done next.
  useEffect(() => {
    const ids = (selected?.people ?? []).filter((p) => p.news && (!focusApplicant || p.applicant_id === focusApplicant)).map((p) => p.id);
    if (!ids.length) return;
    setFresh((f) => ({ key: selected.key, ids: f.key === selected.key ? [...f.ids, ...ids] : ids }));
    setOpened((o) => ({ ...o, ...Object.fromEntries(ids.map((id) => [id, source])) }));
    api.post('/pipeline/sessions/seen', { ids }).then(() => reload({ silent: true })).catch(() => {});
  }, [selected?.key, (selected?.people ?? []).filter((p) => p.news).map((p) => p.id).join()]); // eslint-disable-line react-hooks/exhaustive-deps
  const freshIds = fresh.key === selected?.key ? fresh.ids : [];
  const newPages = [...new Set(ordered.flatMap((s, i) => (hasNews(s) ? [Math.floor(i / paged.perPage) + 1] : [])))];
  const c = data?.counts ?? (first ? SESSIONS.counts : null);
  const queues = c ? [
    { key: 'Awaiting approval', icon: FaHourglassHalf, label: 'Awaiting approval', count: c.awaiting_approval, hint: 'Set or moved by Sales: Admin approves', color: '#c084fc' },
    { key: 'Needs log', icon: FaClipboardList, label: 'Needs log', count: c.needs_log, hint: 'Ended, attendance not logged yet', color: '#d97706' },
    { key: 'Log overdue', icon: FaTriangleExclamation, label: 'Log overdue', count: c.overdue, hint: 'Not logged by the end of the next working day: Did Not Attend only', color: '#ef4444' },
    { key: 'today', icon: FaCalendarDay, label: 'Today', count: c.today, hint: 'Sessions today', color: '#0ea5e9' },
    { key: 'Waiting for Admin', icon: FaClock, label: 'Waiting for Admin', count: c.waiting_admin, hint: 'Logged, to verify', color: '#6366f1' },
    { key: 'requests', icon: FaRightLeft, label: 'Schedule requests', count: c.requests ?? 0, hint: 'Applicants who asked for another schedule: Sales reviews first, then Admin approves', color: '#a855f7' },
    ...(c.not_approved ? [{ key: 'Not approved', icon: FaBan, label: 'Not approved', count: c.not_approved, hint: 'Returned by Admin: Sales sets another schedule', color: '#ef4444' }] : []),
  ] : [];
  const after = (m) => { setToast(m); reload({ silent: true }); if (showDone) done.reload?.({ silent: true }); };

  return (
    <div className="page-container w-full max-w-[1680px] mx-auto box-border px-[14px] min-[861px]:pl-[34px] min-[861px]:pr-[20px] pt-[12px] pb-[24px] flex flex-col gap-[18px]">
      {toast && <div role="status" className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-[8px] bg-[#16a34a] text-white text-[14px] font-semibold shadow-xl">{toast}</div>}
      <SectionTabs set="activities" />

      <SkeletonShape when={first} label="Loading activities" className="flex flex-col gap-[18px]">
      <section aria-label="Session summary" className="flex flex-wrap items-center gap-[8px]">
        {queues.map((x) => <MetricCard quiet fill key={x.key} icon={x.icon} label={x.label} count={x.count} color={x.color} hint={x.hint} on={!showDone && queue === x.key} onClick={() => { setShowDone(false); setQueue(queue === x.key ? '' : x.key); }} />)}
        <Button variant="primary" className="flex-none ml-auto" onClick={() => navigate('/activities/older?view=master-schedule&book=1')}>Book a session</Button>
      </section>

      <div className="flex gap-[6px] flex-wrap items-center">
        {[['all', 'All', 'var(--muted)'], ['orientation', 'Orientation & Tasting', TYPE_COLOR.orientation], ['training', 'Crew training', TYPE_COLOR.training]].map(([k, l, col]) => (
          <button key={k} type="button" onClick={() => setType(k)} className={`cat-tab ${type === k ? 'is-on' : ''}`}>
            <span className="w-[9px] h-[9px] rounded-full" style={{ background: col }} />{l}</button>
        ))}
        <button type="button" aria-pressed={showDone} onClick={() => { setShowDone(!showDone); setPicked(null); setQueue(''); }}
          className={`cat-tab ${showDone ? 'is-done' : ''}`}>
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
        <label className="filter-box ml-auto flex-[0_1_420px] min-w-[240px] flex items-center gap-2 min-h-[38px] px-3 border border-input-line rounded-[10px] bg-input-bg text-muted text-[13px]">Search
          <input aria-label="Search sessions" placeholder="Applicant, code, handler, place" value={searchText} onChange={(e) => setSearchText(e.target.value)} className="flex-1 min-w-0 border-0 bg-transparent text-text text-[14px] outline-none" />
          <ClearButton show={searchText} onClear={() => setSearchText('')} what="search" />
        </label>
      </div>
      {(error || done.error) && <Notice type="error">{error || done.error}</Notice>}
      {newOnly && <span className="-mt-[8px] flex items-center gap-2 text-[12.5px] text-muted">Scheduled, rescheduled or merged in the last 2 days<button type="button" onClick={() => { setQueue(''); setPicked(null); }} className="p-0 border-0 bg-transparent font-semibold text-accent text-[12.5px] cursor-pointer">Show everyone</button></span>}
      {showDone && <span className="-mt-[8px] text-[12.5px] text-muted">Completed and verified sessions of {doneBy === 'month' ? manila({ month: 'long', year: 'numeric' }).format(new Date(`${doneMonth}-01T00:00:00+08:00`)) : manila({ month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${doneDay}T00:00:00+08:00`))}, newest first.</span>}

      <SkeletonShape when={listLoading && !first} label="Loading sessions">
      <div className="flex flex-wrap gap-4 items-start">
        <div className="flex-[999_1_640px] min-w-0 border border-line rounded-[8px] bg-panel overflow-x-auto">
          <div className="min-w-[600px]">
            <div className="grid grid-cols-[minmax(0,2fr)_minmax(0,1.8fr)_minmax(0,1.5fr)_minmax(0,1.4fr)] gap-x-5 px-5 py-3 border-b border-line text-[11px] font-bold tracking-[.08em] uppercase text-muted">
              <span>Applicants</span><span>Session</span><span>Date</span><span>Status</span>
            </div>
            {groups.length === 0 ? (needle || type !== 'all' || queue || focusApplicant
              ? <EmptyArt art={needle ? 'search' : 'schedule'} title={needle ? 'No *sessions* found' : showDone ? 'No *completed sessions* of this kind' : 'No *sessions* of this kind'} text={needle ? 'Check the spelling, or try a code, handler or place.' : 'Choose All or another filter to see more.'} />
              : <EmptyArt art="schedule" title={showDone ? 'No *completed sessions*' : 'No *upcoming sessions*'} text={showDone ? 'Nothing was completed in this period. Try another month or day.' : 'Booked orientations, tastings and trainings will show up here.'} />) : groups.map((g) => (
              <div key={g.label}>
                <div className="px-4 py-2 bg-surface-subtle text-[11.5px] font-extrabold text-text-secondary tracking-[.06em] uppercase border-b border-line">{g.label}</div>
                {g.items.map((s) => {
                  const on = selected?.key === s.key;
                  const mins = Math.round((new Date(s.ends_at) - new Date(s.starts_at)) / 60000);
                  // Opened for one applicant: the row names that applicant only.
                  const own = focusApplicant ? s.people.filter((p) => p.applicant_id === focusApplicant) : [];
                  const recent = newOnly ? s.people.filter((p) => p.recent) : [];
                  const shown = own.length ? own : recent.length ? recent : s.people;
                  const named = recent.length || 1;
                  return (
                    <button key={s.key} data-sk-open="" type="button" aria-pressed={on} onClick={() => setPicked(on ? null : s.key)}
                      className={`w-full text-left grid grid-cols-[minmax(0,2fr)_minmax(0,1.8fr)_minmax(0,1.5fr)_minmax(0,1.4fr)] gap-x-5 items-center px-5 py-[14px] border-0 border-b border-line cursor-pointer text-text ${on ? 'bg-surface-strong' : 'bg-transparent hover:bg-hover'}`}
                      style={{ borderLeft: `3px solid ${on ? '#6366f1' : 'transparent'}` }}>
                      <span className="flex flex-col gap-[2px]"><span className="text-[14px] font-semibold">{((role === 'sales' && toComplete(s)) || hasNews(s)) && <span role="img" aria-label={hasNews(s) ? 'New' : 'To complete'} title={hasNews(s) ? 'New: click to view' : 'This session ended: complete it'} className="session-dot" />}{recent.length ? recent.map((p, i) => <React.Fragment key={p.id}>{i > 0 && ', '}<mark className="new-name">{p.full_name}</mark></React.Fragment>) : shown[0].full_name}{!focusApplicant && s.people.length > named ? <span className="font-normal text-muted">, +{s.people.length - named}</span> : ''}</span><span className="text-[11.5px] text-muted">{focusApplicant ? (shown[0].live_status) : `${s.people.length} applicant${s.people.length > 1 ? 's' : ''}`}</span></span>
                      <span className="flex items-center gap-2"><span data-sk-block="" className="flex-none w-[9px] h-[9px] rounded-full" style={{ background: TYPE_COLOR[s.type] }} /><span className="flex flex-col gap-[2px]"><span className="text-[13px] font-normal">{s.label}</span><span className="text-[11.5px] text-muted">{s.brand || '—'}</span></span></span>
                      <span className="flex flex-col gap-[2px]" title={mins >= 60 ? `${Math.round(mins / 60)} hour${mins >= 120 ? 's' : ''}` : `${mins} min`}><span className="text-[13.5px] font-bold">{fullDate(s.starts_at)}</span><span className="text-[12px] text-muted">{time(s.starts_at)} – {time(s.ends_at)}</span></span>
                      <span className={`text-[13px] font-normal ${STATUS_STYLE[focusApplicant ? shown[0].live_status : s.status] ?? 'text-muted'}`}>{focusApplicant ? shown[0].live_status : s.status}{role === 'sales' && toComplete(s) && <span className="block text-[12px] font-medium text-primary-text">Complete session</span>}{toAnswer(s) && <span className="block text-[12px] font-medium text-[#c084fc]">Schedule request</span>}{s.people.some((p) => p.change) && !['change', 'moved'].includes(s.people[0].news) && <span className="block text-[12px] font-medium text-[#c084fc]">New time to approve</span>}{newsLabel(s.people[0].news, role) && <span className="block text-[12px] font-medium text-[#60a5fa]">{newsLabel(s.people[0].news, role)}</span>}{role === 'admin' && s.status === 'Waiting for Admin' && <span className="block text-[12px] font-medium text-primary-text">Verify</span>}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <Pager paged={paged} label="sessions" marks={newPages} />
        </div>
        {selected && <SessionPanel key={selected.key} session={selected} role={role} focusApplicant={focusApplicant} freshIds={freshIds} newOnly={newOnly} onClose={() => setPicked(null)} onDone={after} />}
      </div>

      </SkeletonShape>
      </SkeletonShape>

      <div className="flex flex-wrap gap-[14px] items-center px-4 py-3 border border-dashed border-line-strong rounded-[8px] text-[12px] text-muted">
        <b className="text-text">Session types</b>
        <span className="inline-flex items-center gap-[6px]"><span className="w-[10px] h-[10px] rounded-full" style={{ background: TYPE_COLOR.orientation }} />Orientation &amp; Tasting · stage 2 · up to 5 · Main Office</span>
        <span className="inline-flex items-center gap-[6px]"><span className="w-[10px] h-[10px] rounded-full" style={{ background: TYPE_COLOR.training }} />Crew training · stage 6 · 1 · same brand</span>
        <b className="text-text ml-2">Statuses</b><span>Awaiting approval → Scheduled (approved by Admin, official) → In session → Needs log → Log overdue (not logged by the end of the next working day) → Waiting for Admin → Verified · or Did Not Attend</span>
        <span>The assigned Sales user sets, moves and completes a session; Admin approves the schedule and verifies the attendance. Mon–Fri 9–5, at least 1 day ahead, 1-hour handler gap. Nothing is marked automatically.</span>
      </div>
    </div>
  );
}

function SessionPanel({ session, role, focusApplicant, freshIds, newOnly, onDone, onClose }) {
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
  const markable = open.filter((p) => p.live_status !== 'Log overdue');
  const toVerify = role === 'admin' ? people.filter((p) => p.live_status === 'Waiting for Admin') : [];
  const canLog = open.length > 0;
  const set = (id, patch) => setMarks((m) => ({ ...m, [id]: { ...(m[id] ?? {}), ...patch } }));
  const reasonOk = (p) => (marks[p.id]?.reason ?? '').trim().length >= 5;
  // The brand starts as the one on the applicant's record; Sales changes it only when another was chosen.
  const brandOf = (p) => marks[p.id]?.brand ?? (p.preferred_brand_id ? String(p.preferred_brand_id) : '');
  const validOf = (p) => { const m = marks[p.id]; return m && (m.attended === 'yes' ? (session.type !== 'orientation' || brandOf(p)) : m.attended === 'no' && reasonOk(p)); };
  // Mark all attended, and the same button again puts back the choices made before it.
  const [beforeAll, setBeforeAll] = useState({});
  const allAttended = markable.length > 0 && markable.every((p) => marks[p.id]?.attended === 'yes');
  const toggleAll = () => {
    const next = allAttended ? beforeAll : Object.fromEntries(markable.map((p) => [p.id, 'yes']));
    setBeforeAll(allAttended ? {} : Object.fromEntries(markable.map((p) => [p.id, marks[p.id]?.attended])));
    setMarks((m) => ({ ...m, ...Object.fromEntries(markable.map((p) => [p.id, { ...(m[p.id] ?? {}), attended: next[p.id] }])) }));
  };
  const ready = open.filter(validOf);
  const logOne = async (p) => {
    const m = marks[p.id];
    await api.post(`/activities/${p.id}/log`, { attended: m.attended, selected_brand_id: session.type === 'orientation' && brandOf(p) ? Number(brandOf(p)) : undefined, reason: m.reason, notes: m.notes });
  };
  const forget = (p) => setMarks((m) => { const { [p.id]: _gone, ...rest } = m; return rest; });
  /** One after another: a refused applicant stays in the form with the reason, the others are saved. */
  const each = async (list, run, done) => {
    setBusy(true); setError('');
    const saved = []; const failed = [];
    for (const p of list) { try { await run(p); saved.push(p); } catch (e) { failed.push(`${p.full_name}: ${firstValidationMessage(e)}`); } }
    if (saved.length) onDone(done(saved.length));
    if (failed.length) setError(failed.join(' '));
    setBusy(false);
  };
  const save = (list) => each(list, async (p) => { await logOne(p); forget(p); }, (n) => {
    const came = list.filter((p) => marks[p.id].attended === 'yes').length;
    return `${n} logged.${came ? ' Attended applicants were sent to Admin to verify.' : ''}`;
  });
  // Admin: verify is the approval of the applicant's stage; Return opens the log again for Sales.
  const verify = (list) => each(list, (p) => api.post(`/pipeline/applicants/${p.applicant_id}/review`, { decision: 'approve' }), (n) => `${n} applicant${n > 1 ? 's' : ''} verified and moved to the next stage.`);
  // Both are asked twice. Who else in the session is left behind is named, the hidden ones too.
  const [asking, setAsking] = useState(null); // { kind: 'complete' | 'verify', rows, left }
  const askComplete = () => setAsking({
    kind: 'complete', list: ready,
    rows: ready.map((p) => ({ id: p.id, name: p.full_name, came: marks[p.id].attended === 'yes', note: marks[p.id].attended === 'no' ? marks[p.id].reason.trim() : session.type === 'orientation' ? brands.find((b) => String(b.id) === String(brandOf(p)))?.name : '' })),
    left: session.people.filter((p) => ['In session', 'Needs log', 'Log overdue'].includes(p.live_status) && !ready.includes(p))
      .map((p) => ({ id: p.id, name: p.full_name, note: marks[p.id]?.attended === 'yes' ? 'No brand chosen yet' : marks[p.id]?.attended === 'no' ? 'No reason yet' : 'Not marked' })),
  });
  const askVerify = (list) => setAsking({
    kind: 'verify', list,
    rows: list.map((p) => ({ id: p.id, name: p.full_name, came: true, note: session.type === 'orientation' ? p.brand : '' })),
    left: session.people.filter((p) => ['In session', 'Needs log', 'Log overdue', 'Waiting for Admin'].includes(p.live_status) && !list.includes(p))
      .map((p) => ({ id: p.id, name: p.full_name, note: p.live_status === 'Waiting for Admin' ? 'Not verified' : 'Not completed by Sales yet' })),
  });
  const confirmed = async () => { await (asking.kind === 'complete' ? save(asking.list) : verify(asking.list)); setAsking(null); };
  const [returning, setReturning] = useState(null); // { id, remarks }
  const giveBack = (p) => each([p], async () => { await api.post(`/pipeline/applicants/${p.applicant_id}/review`, { decision: 'return', remarks: returning.remarks.trim() }); setReturning(null); }, () => `${p.full_name} returned to Sales.`);
  // [Adjust Schedule] opens the Schedule activity form in the Master schedule:
  //  - not logged yet (Scheduled / In session / Needs log): the booking itself moves (Edit form);
  //  - Did Not Attend (already logged, or marked here with a reason — saved first): a new booking,
  //    with the applicant and the activity filled in.
  const bookAgainLink = (p) => `/activities/older?view=master-schedule&applicant_id=${p.applicant_id}&activity_type=${session.type}&applicant_name=${encodeURIComponent(p.full_name ?? '')}`;
  const adjust = async (p) => {
    const m = marks[p.id] ?? {};
    setError('');
    if (['Did Not Attend', 'Not approved'].includes(p.live_status)) { navigate(bookAgainLink(p)); return; }
    if (m.attended === 'no') {
      if (!reasonOk(p)) { setError('Give the reason for Did Not Attend first (at least 5 characters).'); return; }
      setBusy(true);
      try { await logOne(p); forget(p); navigate(bookAgainLink(p)); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
      return;
    }
    if (p.live_status === 'Log overdue') { setError('Mark Did Not Attend with a reason first, then adjust the schedule.'); return; }
    navigate(`/activities/older?view=master-schedule&edit=${p.id}`);
  };
  const [rejecting, setRejecting] = useState(null); // { id, reason }
  const decide = async (p, action) => {
    setBusy(true); setError('');
    try {
      const r = await api.post(`/activities/${p.id}/${action}`, action === 'reject' ? { reason: rejecting.reason.trim() } : {});
      setRejecting(null); onDone(`${p.full_name}: ${r.message}`);
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const [declining, setDeclining] = useState(null); // { id, reason }
  const answer = async (p, action) => {
    setBusy(true); setError('');
    try {
      const r = await api.post(`/activities/${p.id}/schedule-request/${action}`, action === 'decline' ? { reason: declining.reason.trim() } : {});
      setDeclining(null); onDone(r.message);
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const canAdjust = (p) => staff && (['Awaiting approval', 'Scheduled', 'In session', 'Needs log'].includes(p.live_status) || (p.live_status === 'Log overdue' && isSales) || (['Did Not Attend', 'Not approved'].includes(p.live_status) && !p.rebooked));

  const statusTone = { 'Log overdue': 'text-[#f87171]', 'Did Not Attend': 'text-[#f87171]', 'Needs log': 'text-[#fbbf24]', 'In session': 'text-[#38bdf8]', 'Waiting for Admin': 'text-[#a5b4fc]', 'Awaiting approval': 'text-[#c084fc]', 'Not approved': 'text-[#f87171]', Verified: 'text-[#4ade80]' };
  const loggedCount = people.filter((p) => !['In session', 'Needs log', 'Log overdue', 'Scheduled', 'Awaiting approval', 'Not approved'].includes(p.live_status)).length;
  const label = 'text-[12.5px] font-semibold text-muted';
  const seg = 'flex-1 min-h-[38px] px-3 rounded-[6px] border text-[13px] font-bold cursor-pointer transition-colors';
  const wide = 'w-full min-h-[42px]';

  return (
    <aside ref={panelRef} aria-label="Session detail" className={`flex-[1_1_380px] max-w-[440px] min-w-0 border border-line rounded-[8px] bg-panel flex flex-col animate-[panel-in_.22s_ease-out] ${PANEL_STICKY}`}>
      <div className="p-[20px_22px] border-b border-line flex justify-between items-start gap-3">
        <div className="flex flex-col gap-[6px] min-w-0">
          <span className="text-[19px] font-extrabold text-text">{session.label}</span>
          <span className="flex flex-col gap-[2px]"><span className="text-[14px] font-semibold text-text">{fullDate(session.starts_at)}</span><span className="text-[13px] text-text-secondary">{time(session.starts_at)} – {time(session.ends_at)}</span></span>
        </div>
        <button type="button" aria-label="Close details" title="Close (Esc)" onClick={onClose} className="flex-none w-[32px] h-[32px] rounded-[6px] border-0 bg-transparent text-muted text-[20px] leading-none cursor-pointer hover:text-text hover:bg-hover">×</button>
      </div>

      <div className="p-[18px_22px] flex flex-col gap-5">
        <div className="grid grid-cols-2 gap-x-4 gap-y-[14px]">
          {[['Brand', session.brand || '—'], ['Where', session.venue ?? '—'], ['Handler', session.handler ?? '—'], ['Status', session.status]].map(([k, v]) => (
            <span key={k} className="flex flex-col gap-[3px] min-w-0"><span className={label}>{k}</span><span className={`text-[14px] break-words ${k === 'Status' ? `font-normal ${statusTone[v] ?? 'text-text'}` : 'font-bold text-text'}`}>{v}</span></span>
          ))}
        </div>

        <div className="flex flex-col gap-[10px]">
          <span className="flex justify-between items-baseline gap-2">
            <span className="text-[11.5px] font-extrabold tracking-[.06em] uppercase text-muted">{canLog ? 'Complete this session' : 'Applicants'}</span>
            <span className="text-[12px] font-semibold text-muted">{loggedCount} of {people.length} logged</span>
          </span>
          {markable.length > 1 && <Button variant="outline" className="w-full min-h-[38px]" disabled={busy} aria-pressed={allAttended} onClick={toggleAll}>{allAttended ? `Undo mark all (${markable.length})` : `Mark all attended (${markable.length})`}</Button>}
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
              <div key={p.id} className={`flex flex-col gap-3 p-[12px_14px] rounded-[8px] border ${p.applicant_id === focusApplicant && showAll ? 'border-[#6366f1]' : 'border-line'} bg-surface-subtle`}>
                <div className="flex justify-between items-start gap-2">
                  <span className="flex flex-col gap-[3px] min-w-0">
                    <Link to={`/applicants/${p.applicant_id}`} className="text-[15px] font-bold text-text hover:text-accent no-underline">{(freshIds.includes(p.id) || p.news) && <span role="img" aria-label="New" title="New" className="session-dot" />}{newOnly && p.recent ? <mark className="new-name">{p.full_name}</mark> : p.full_name}</Link>
                    <span className="font-mono text-[12px] text-muted tracking-[.02em]">{p.applicant_code}</span>
                    {p.recent && <span className="text-[12px] text-muted">{RECENT_LABEL[p.recent]} {fullDate(p.recent_at)}, {time(p.recent_at)}</span>}
                  </span>
                  <span className={`flex-none text-[12.5px] font-normal ${STATUS_STYLE[p.live_status] ?? 'text-muted'}`}>{p.live_status}{p.late_log && p.live_status === 'Waiting for Admin' && <span className="block text-right text-[11.5px] text-[#fbbf24]" title="Logged more than 1 hour after the session ended">Late log</span>}</span>
                </div>
                {p.missed > 1 && p.live_status !== 'Verified' && <span className="text-[13px] font-semibold text-[#fbbf24]">Did Not Attend {p.missed} times</span>}
                {asksToMove(p) && (
                  <span className="flex flex-col gap-[10px] pt-3 border-t border-line">
                    <span className="flex flex-col gap-[3px]">
                      <span className={label}>Asks for another schedule</span>
                      <span className="text-[14.5px] font-bold text-text">{dayLabel(p.request.start_at)}, {time(p.request.start_at)} – {time(p.request.end_at)}</span>
                      {p.request.message && <span className="text-[13px] text-text-secondary break-words">{p.request.message}</span>}
                      <span className="text-[12px] text-muted">{p.request.joins ? 'Joins your session at that time. ' : ''}{new Date(p.request.hold_until) > new Date() ? `Held until ${dayLabel(p.request.hold_until)}, ${time(p.request.hold_until)}` : 'No longer held: approving checks that it is still free'}</span>
                    </span>
                    {!isSales ? <span className="text-[13px] text-muted">The assigned Sales user reviews it first, then it comes to you.</span> : declining?.id === p.id ? (
                      <>
                        <input autoFocus value={declining.reason} onChange={(e) => setDeclining({ id: p.id, reason: e.target.value })} aria-label="Reason for declining" placeholder="Reason, emailed to the applicant" className={`${field} min-h-[42px]`} />
                        <span className="flex gap-2"><Button variant="reject" className="flex-1" busy={busy} disabled={declining.reason.trim().length < 5} onClick={() => answer(p, 'decline')}>Decline request</Button><Button variant="outline" onClick={() => setDeclining(null)}>Cancel</Button></span>
                      </>
                    ) : (
                      <span className="flex gap-2"><Button variant="approve" className="flex-1" busy={busy} onClick={() => answer(p, 'approve')}>Send to Admin</Button><Button variant="outline" className="flex-1" disabled={busy} onClick={() => setDeclining({ id: p.id, reason: '' })}>Decline</Button></span>
                    )}
                  </span>
                )}
                {toApprove(p) && (
                  <span className="flex flex-col gap-[10px] pt-3 border-t border-line">
                    <span className="flex flex-col gap-[3px]">
                      <span className={label}>{p.change ? (p.change.source === 'applicant' ? 'New time asked by the applicant, agreed by Sales' : 'New time set by Sales') : `Set by ${p.set_by ?? 'Sales'}`}</span>
                      {p.change && <span className="text-[14.5px] font-bold text-text">{dayLabel(p.change.start_at)}, {time(p.change.start_at)} – {time(p.change.end_at)}</span>}
                      {(p.change ? p.change.agreed_via : p.agreed_via) && <span className="text-[13px] text-text-secondary">Agreed with the applicant via <b className="text-text">{p.change ? p.change.agreed_via : p.agreed_via}</b></span>}
                      {p.change?.message && <span className="text-[13px] text-text-secondary break-words">{p.change.message}</span>}
                      <span className="text-[12px] text-muted">{p.change ? 'The schedule above stays official until the new time is approved.' : 'The time is held. The applicant is emailed once it is approved.'}</span>
                    </span>
                    {role !== 'admin' ? <span className="text-[13px] text-[#c084fc] font-semibold">Waiting for Admin to approve.</span> : rejecting?.id === p.id ? (
                      <>
                        <input autoFocus value={rejecting.reason} onChange={(e) => setRejecting({ id: p.id, reason: e.target.value })} aria-label="Reason for not approving" placeholder={p.change?.source === 'applicant' ? 'Reason, for Sales and the applicant' : 'Reason, for Sales'} className={`${field} min-h-[42px]`} />
                        <span className="flex gap-2"><Button variant="reject" className="flex-1" busy={busy} disabled={rejecting.reason.trim().length < 5} onClick={() => decide(p, 'reject')}>Return to Sales</Button><Button variant="outline" onClick={() => setRejecting(null)}>Cancel</Button></span>
                      </>
                    ) : (
                      <span className="flex gap-2"><Button variant="approve" className="flex-1" busy={busy} onClick={() => decide(p, 'approve')}>Approve</Button><Button variant="reject" className="flex-1" disabled={busy} onClick={() => setRejecting({ id: p.id, reason: '' })}>Reject</Button></span>
                    )}
                  </span>
                )}
                {p.live_status === 'Not approved' && <span className="flex flex-col gap-[3px] text-[13px]"><span className={label}>Reason from Admin</span><span className="text-text-secondary break-words">{p.reject_reason}</span></span>}
                {p.kept_reason && !p.change && <span className="flex flex-col gap-[3px] text-[13px]"><span className={label}>New time not approved</span><span className="text-text-secondary break-words">{p.kept_reason} The schedule above stays official.</span></span>}
                {p.review_status === 'returned' && loggable && <span className="text-[13px] text-[#fbbf24]">Returned by Admin: {p.return_reason}</span>}
                {p.live_status === 'Did Not Attend' && (p.no_show_reason || p.rebooked) && <span className="text-[13px] text-muted">{p.no_show_reason}{p.rebooked ? `${p.no_show_reason ? ' · ' : ''}new date booked` : ''}</span>}
                {overdue && loggable && <span className="text-[13.5px] text-text-secondary">Attended could be logged until the end of the next working day. It can only be logged as Did Not Attend now, then moved to a new date.</span>}
                {overdue && !isSales && <span className="text-[13px] text-muted">Waiting for the assigned Sales user to log Did Not Attend and adjust the schedule.</span>}
                {loggable && (
                  <span className="flex gap-2">
                    {!overdue && <button type="button" aria-pressed={m.attended === 'yes'} onClick={() => set(p.id, { attended: m.attended === 'yes' ? undefined : 'yes' })} className={`${seg} ${m.attended === 'yes' ? 'bg-[rgba(34,197,94,.15)] text-[#4ade80] border-[#22c55e]' : 'border-line text-text-secondary bg-transparent hover:bg-hover'}`}>Attended</button>}
                    <button type="button" aria-pressed={no} onClick={() => set(p.id, { attended: no ? undefined : 'no' })} className={`${seg} ${no ? 'bg-[#dc2626] text-white border-[#dc2626]' : 'border-line text-text-secondary bg-transparent hover:border-[rgba(239,68,68,.45)] hover:text-[#f87171] hover:bg-[rgba(239,68,68,.08)]'}`}>Did Not Attend</button>
                  </span>
                )}
                {loggable && m.attended === 'yes' && session.type === 'orientation' && (
                  <label className="flex flex-col gap-[6px]"><span className={label}>Brand the applicant chose</span>
                    <select value={brandOf(p)} onChange={(e) => set(p.id, { brand: e.target.value })} className={`${field} min-h-[42px]`}>
                      <option value="">Choose a brand</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                    </select>
                  </label>
                )}
                {loggable && no && (
                  <label className="flex flex-col gap-[6px]"><span className={label}>Reason</span>
                    <input value={m.reason ?? ''} onChange={(e) => set(p.id, { reason: e.target.value })} placeholder="Reason (e.g. called twice, no answer)" className={`${field} min-h-[42px]`} />
                  </label>
                )}
                {canAdjust(p) && (!loggable || no) && (
                  <span className="flex flex-col gap-2">
                    {canAdjust(p) && (
                      <Button variant={p.live_status === 'Did Not Attend' && !loggable ? 'primary' : 'outline'} className={wide} busy={busy}
                        disabled={overdue && !(no && reasonOk(p))} onClick={() => adjust(p)}>{p.live_status === 'Not approved' ? 'Set another schedule' : 'Adjust Schedule'}</Button>
                    )}
                  </span>
                )}
                {p.live_status === 'Waiting for Admin' && role === 'admin' && (returning?.id === p.id ? (
                  <span className="flex flex-col gap-2">
                    <input autoFocus value={returning.remarks} onChange={(e) => setReturning({ id: p.id, remarks: e.target.value })} placeholder="What should Sales correct?" aria-label="Reason for returning" className={`${field} min-h-[42px]`} />
                    <span className="flex gap-2"><Button variant="reject" className="flex-1" busy={busy} disabled={returning.remarks.trim().length < 5} onClick={() => giveBack(p)}>Return to Sales</Button><Button variant="outline" onClick={() => setReturning(null)}>Cancel</Button></span>
                  </span>
                ) : (
                  <span className="flex items-center gap-2">
                    {session.type === 'orientation' && <span className="mr-auto text-[13px] text-text-secondary">Chose <b className="text-text">{p.brand ?? '—'}</b></span>}
                    {toVerify.length > 1 && <Button variant="approve" className="min-h-[36px]" busy={busy} onClick={() => askVerify([p])}>Verify</Button>}
                    <Button variant="outline" className="min-h-[36px]" disabled={busy} onClick={() => setReturning({ id: p.id, remarks: '' })}>Return</Button>
                  </span>
                ))}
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
            <Button variant="primary" className={wide} busy={busy} disabled={!ready.length} onClick={askComplete}>Complete session ({ready.length} of {open.length})</Button>
            <span className="text-[12px] text-muted">One save for everybody. Attended applicants go to Admin to verify.</span>
          </>
        ) : toVerify.length > 0 ? (
          <>
            <Button variant="approve" className={wide} busy={busy} onClick={() => askVerify(toVerify)}>{toVerify.length > 1 ? `Verify all (${toVerify.length})` : 'Verify'}</Button>
            <span className="text-[12px] text-muted">Verified applicants move to the next stage.</span>
          </>
        ) : role === 'admin' ? <span className="text-[12.5px] text-muted">The assigned Sales user completes the session; you verify it here.</span>
          : !started ? <span className="text-[12.5px] text-muted">Logging opens when the session starts. You can adjust the schedule before that.</span>
            : <span className="text-[12.5px] text-muted">Every applicant shown here is logged.</span>}
      </div>
      {asking && <ConfirmSession asking={asking} session={session} busy={busy} onBack={() => { if (!busy) setAsking(null); }} onConfirm={confirmed} />}
    </aside>
  );
}

/** The second question before a session is completed (Sales) or verified (Admin). */
function ConfirmSession({ asking, session, busy, onBack, onConfirm }) {
  const { kind, rows, left } = asking;
  const verb = kind === 'complete' ? 'Complete' : 'Verify';
  const n = rows.length;
  const people = `${n} applicant${n > 1 ? 's' : ''}`;
  const row = 'flex justify-between items-baseline gap-4 py-[10px] border-b border-line last:border-b-0 text-[14px]';
  return (
    <Modal title={left.length ? `${verb} only ${n} of ${n + left.length} applicants?` : `${verb} ${people}?`} scheduleHead flush size="small" className="w-[min(540px,100%)]!" onClose={onBack}>
      <div className="flex-[0_1_auto] min-h-0 overflow-y-auto flex flex-col gap-[18px] p-[22px_28px_24px] max-[640px]:p-4">
        <p className="m-0 text-text-secondary text-[14px] leading-[1.55]">{session.label}, {fullDate(session.starts_at)}, {time(session.starts_at)} – {time(session.ends_at)}</p>
        <ul aria-label="Included" className="list-none m-0 p-0">
          {rows.map((p) => (
            <li key={p.id} className={row}>
              <span className="flex flex-col gap-[2px] min-w-0"><span className="font-semibold text-text">{p.name}</span>{p.note && <span className="text-[12.5px] text-muted break-words">{p.note}</span>}</span>
              <span className={`flex-none text-[13px] ${p.came ? 'text-[#4ade80]' : 'text-[#f87171]'}`}>{p.came ? 'Attended' : 'Did Not Attend'}</span>
            </li>
          ))}
        </ul>
        {left.length > 0 && (
          <div className="flex flex-col gap-1">
            <span className="text-[13.5px] font-semibold text-text">Not included</span>
            <ul aria-label="Not included" className="list-none m-0 p-0">
              {left.map((p) => <li key={p.id} className={`${row} text-text-secondary`}><span>{p.name}</span><span className="flex-none text-[13px] text-muted">{p.note}</span></li>)}
            </ul>
          </div>
        )}
        <p className="m-0 text-muted text-[13px] leading-[1.5]">{kind === 'verify' ? `${n > 1 ? 'They move' : `${rows[0].name} moves`} to the next stage.` : rows.some((p) => p.came) ? 'Attended applicants go to Admin to verify.' : 'Marked as Did Not Attend. You can set another schedule after this.'}{left.length > 0 ? ' The others stay open and can be done later.' : ''}</p>
      </div>
      <div className="flex-none flex justify-end gap-[10px] p-[16px_28px] max-[640px]:p-4 border-t border-line">
        <Button variant="outline" className="min-h-[42px]" disabled={busy} onClick={onBack}>Back</Button>
        <Button variant={kind === 'verify' ? 'approve' : 'primary'} className="min-h-[42px]" busy={busy} onClick={onConfirm}>{left.length ? `Yes, ${verb.toLowerCase()} only ${n}` : `${verb} ${people}`}</Button>
      </div>
    </Modal>
  );
}
