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
//  - Reschedule opens the Schedule activity form (Master schedule) with the applicant and activity filled in;
//  - Cancel schedule (before the start, with a reason) keeps the row as Cancelled; Remove takes a cancelled,
//    missed or not approved one off this list only. Booked again: the old row leaves by itself;
//  - ?applicant=ID (from the Applicant record) shows that applicant only; the panel can show the rest of the session;
//  - Verified sessions leave the list; "Show completed" lists them by month or date.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import SectionTabs from '../components/redesign/SectionTabs';
import { api } from '../lib/api';
import { ACTIVITY_COLORS } from '../lib/scheduleSessions';
import useRemote from '../lib/useRemote';
import useLiveRefresh from '../lib/useLiveRefresh';
import { useAuth } from '../context/AuthContext';
import { Notice } from '../components/ApiUi';
import { SkeletonShape } from '../components/SkeletonView';
import { SESSIONS } from '../lib/skeletonSamples';
import { Button, MetricCard, Pager, usePaged } from '../components/redesign/ui';
import { FaBan, FaCalendarDay, FaCalendarCheck, FaChevronRight, FaClipboardList, FaClock, FaHourglassHalf, FaRightLeft, FaTriangleExclamation } from 'react-icons/fa6';
import EmptyArt from '../components/EmptyArt';
import { ClearButton } from '../components/Clearable';
import SessionPanel from '../components/schedule/SessionPanel';
import { asksToMove, dayKey, dayLabel, fullDate, time, toApprove } from '../components/schedule/sessionRows';

const TYPE_COLOR = ACTIVITY_COLORS;
/** Status as coloured text, no background. */
const STATUS_STYLE = {
  Scheduled: 'text-text-secondary', 'In session': 'text-[#38bdf8]',
  'Needs log': 'text-[#fbbf24]', 'Log overdue': 'text-[#f87171]',
  'Waiting for Admin': 'text-[#8b8cff]', Verified: 'text-[#4ade80]',
  'Did Not Attend': 'text-[#f87171]',
  'Awaiting approval': 'text-[#c084fc]', 'Not approved': 'text-[#f87171]', Cancelled: 'text-muted',
};
const RANK = ['Log overdue', 'Needs log', 'In session', 'Waiting for Admin', 'Not approved', 'Awaiting approval', 'Scheduled', 'Did Not Attend', 'Cancelled', 'Verified'];
const NEEDS_ACTION = ['Needs log', 'Log overdue', 'Waiting for Admin'];
const manila = (opts) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', ...opts });
const field = 'min-h-[36px] px-2 rounded-[10px] border border-input-line bg-input-bg text-text text-[13px]';

/** Ended, and somebody in it is not logged yet: the blue dot of the assigned Sales user. */
const toComplete = (s) => s.people.some((p) => ['Needs log', 'Log overdue'].includes(p.live_status));
/** Set, moved, approved or asked to be changed by somebody else, and not opened yet by this user. */
const NEWS_LABEL = { logged: 'Attendance to verify', new: 'New schedule', joined: 'Joined this session', merged: 'Merged into this session', moved: 'Schedule moved', approved: 'Schedule approved', change: 'New time to approve', kept: 'New time not approved', rejected: 'Schedule not approved' };
const newsLabel = (news, role) => (news === 'change' && role === 'sales' ? 'New time sent to Admin' : NEWS_LABEL[news]);
/** The step to take, in the Status column: the same rectangle as the buttons of the details. */
const ROW_ACTION = 'mt-[4px] w-fit flex items-center h-[24px] px-[10px] rounded-[5px] text-[11.5px] font-semibold text-white transition-colors';
const hasNews = (s) => s.people.some((p) => p.news);
const toAnswer = (s) => s.people.some(asksToMove);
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
      const key = `${r.activity_type}|${r.starts_at}|${r.venue ?? ''}|${r.handler ?? ''}|${['Not approved', 'Cancelled'].includes(r.live_status) ? r.live_status : ''}`;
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
  // Closed (or no longer in the list): the details stay drawn while they slide away.
  const [held, setHeld] = useState(null);
  if (selected && held !== selected) setHeld(selected);
  const closing = !selected && Boolean(held);
  useEffect(() => { if (!closing) return undefined; const t = setTimeout(() => setHeld(null), 240); return () => clearTimeout(t); }, [closing]);
  // Picking a row near the top brings the categories and the search under the header, so the table and the
  // details fill the screen. Already further down: nothing moves.
  const toolbar = useRef(null);
  const board = useRef(null);
  useEffect(() => {
    const [table, panel] = board.current?.children ?? [];
    if (!selected || !toolbar.current || !panel || Math.abs(panel.offsetTop - table.offsetTop) > 4) return; // the details are under the table: phones
    const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-height')) || 72;
    const target = window.scrollY + toolbar.current.getBoundingClientRect().top - header - 12;
    if (window.scrollY < target - 4) window.scrollTo({ top: target, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  }, [selected?.key]); // eslint-disable-line react-hooks/exhaustive-deps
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

      <div ref={toolbar} className="flex gap-[6px] flex-wrap items-center">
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
      <div ref={board} className="flex flex-wrap gap-4 items-stretch">
        <div className="flex-[999_1_600px] min-w-0 border border-line rounded-[8px] bg-panel overflow-x-auto">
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
                      <span className={`text-[13px] font-normal ${STATUS_STYLE[focusApplicant ? shown[0].live_status : s.status] ?? 'text-muted'}`}>{focusApplicant ? shown[0].live_status : s.status}{role === 'sales' && toComplete(s) && <span className={`${ROW_ACTION} bg-primary hover:bg-[var(--primary-hover)]`}>Complete session</span>}{toAnswer(s) && <span className="block text-[12px] font-medium text-[#c084fc]">Schedule request</span>}{s.people.some((p) => p.change) && !['change', 'moved'].includes(s.people[0].news) && <span className="block text-[12px] font-medium text-[#c084fc]">New time to approve</span>}{newsLabel(s.people[0].news, role) && <span className="block text-[12px] font-medium text-[#60a5fa]">{newsLabel(s.people[0].news, role)}</span>}{role === 'admin' && s.status === 'Waiting for Admin' && <span className={`${ROW_ACTION} bg-[#16a34a] hover:bg-[#15803d]`}>Verify</span>}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
          <Pager paged={paged} label="sessions" marks={newPages} />
        </div>
        {(selected ?? held) && <SessionPanel key={(selected ?? held).key} session={selected ?? held} closing={closing} role={role} focusApplicant={focusApplicant} freshIds={freshIds} newOnly={newOnly} onClose={() => setPicked(null)} onDone={after} />}
      </div>

      </SkeletonShape>
      </SkeletonShape>

      <details className="group/notes border border-dashed border-line-strong rounded-[8px] text-[12px] text-muted">
        <summary className="ui-focus flex items-center gap-[8px] px-4 py-[8px] rounded-[8px] cursor-pointer list-none transition-colors hover:text-text [&::-webkit-details-marker]:hidden"><FaChevronRight aria-hidden="true" className="text-[9px] transition-transform group-open/notes:rotate-90" />Session types and statuses</summary>
        <div className="flex flex-wrap gap-[14px] items-center px-4 pb-3">
        <span className="inline-flex items-center gap-[6px]"><span className="w-[10px] h-[10px] rounded-full" style={{ background: TYPE_COLOR.orientation }} />Orientation &amp; Tasting · stage 2 · up to 5 · Main Office</span>
        <span className="inline-flex items-center gap-[6px]"><span className="w-[10px] h-[10px] rounded-full" style={{ background: TYPE_COLOR.training }} />Crew training · stage 6 · 1 · same brand</span>
        <b className="text-text ml-2">Statuses</b><span>Awaiting approval → Scheduled (approved by Admin, official) → In session → Needs log → Log overdue (not logged by the end of the next working day) → Waiting for Admin → Verified · or Did Not Attend, Cancelled</span>
        <span>The assigned Sales user sets, moves and completes a session; Admin approves the schedule and verifies the attendance. Mon–Fri 9–5, at least 1 day ahead, 1-hour handler gap. Nothing is marked automatically.</span>
        </div>
      </details>
    </div>
  );
}
