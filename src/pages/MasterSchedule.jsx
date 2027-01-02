import React, { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import timeGridPlugin from '@fullcalendar/timegrid';
import interactionPlugin from '@fullcalendar/interaction';
import { FaChevronLeft, FaChevronRight, FaClock, FaCompress, FaExpand, FaRegCalendar, FaRotateLeft, FaThumbtack } from 'react-icons/fa6';
import { api, firstValidationMessage } from '../lib/api';
import { Notice } from '../components/ApiUi';
import useRemote from '../lib/useRemote';
import { useAuth } from '../context/AuthContext';
import { can } from '../lib/roleAccess';
import SessionForm from '../components/schedule/SessionForm';
import { MiniCalendar, MonthYearWheel, StatusPanel, WeekSidePanels } from '../components/schedule/MasterSchedulePanels';
import { addDays, feedRange, isOutsideHours, isWeekend, manilaToday, mondayOf, monthOf, panelCounts, panelRange, sessionsInRange, shiftBusinessDay, shiftMonth } from '../lib/masterScheduleDays';
import SessionDetail from '../components/schedule/SessionDetail';
import { SkeletonShape } from '../components/SkeletonView';
import DropDialog from '../components/schedule/DropDialog';
import { ACTIVITY_TYPES, SESSION_STATUSES, STATUS_COLORS, activityLabel, formatSessionRange, sessionDidNotAttend, sessionPhase, statusLabel } from '../lib/scheduleSessions';
import Clearable from '../components/Clearable';
import { lockScroll } from '../lib/scrollLock';

/*
 * Master Schedule — every Orientation/Tasting and Training session on
 * one calendar (Month / Week / Day). Rule-based decision support: the form and
 * the session panel ask the backend what is allowed; nothing is merged,
 * cancelled or saved without the user's click and confirmation.
 * Drag a session to reschedule it; Admin can also drop it ONTO another
 * session to merge. One evaluate-drag call colours the targets while dragging;
 * the backend decides every drop again (move / merge, same rule gate + lock).
 */
/**
 * `embedded`: rendered as the "Master Schedule" tab of Activities & Schedule
 * (/activities?view=master-schedule). Same features; only the outer page
 * frame is dropped and the heading becomes a section heading.
 */
/** Toolbar controls: compact, sentence case, hairline border on the input surface. */
const TOOL_BUTTON = 'inline-flex items-center h-[34px] px-[12px] border border-line rounded-[10px] [background:var(--input-bg)] text-text text-[12.5px] font-semibold whitespace-nowrap cursor-pointer transition-colors hover:border-line-strong';
const TOOL_SELECT = 'h-[34px] pl-[12px] pr-[30px] border border-line rounded-[10px] outline-none text-text text-[12.5px] font-semibold cursor-pointer [appearance:none] [background-color:var(--input-bg)] [background-image:var(--image-1)] [background-repeat:no-repeat] [background-position:right_10px_center] [background-size:13px] transition-colors hover:border-line-strong focus:border-accent';
const NAV_BUTTON = 'inline-flex items-center justify-center min-w-[32px] border-0 [background:transparent] text-text-secondary text-[11px] cursor-pointer hover:text-text hover:[background:var(--hover)]';

export default function MasterSchedule({ embedded = false, refreshKey = 0, sessionRequest = 0, actions = null }) {
  const { role } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const permissions = useMemo(() => ({
    schedule: can(role, 'schedule_sessions.schedule'),
    confirm: can(role, 'schedule_sessions.confirm'),
    cancel: can(role, 'schedule_sessions.cancel'),
    remove: can(role, 'schedule_sessions.remove_participant'),
    merge: can(role, 'schedule_sessions.merge'),
  }), [role]);
  const isAdmin = permissions.merge;

  const [range, setRange] = useState(null);
  // The chart date and the mini-calendar month are separate.
  const [viewDate, setViewDate] = useState(() => manilaToday());
  const todayDate = useMemo(() => manilaToday(), []);
  const [miniMonth, setMiniMonth] = useState(() => monthOf(manilaToday()));
  const [summary, setSummary] = useState(null);
  const [filters, setFilters] = useState({ activity_type: '', brand_id: '', handler_id: '', status: '' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [brands, setBrands] = useState([]);
  const [handlers, setHandlers] = useState([]);
  const [form, setForm] = useState(null); // { mode, session?, applicant? }
  const [drop, setDrop] = useState(null);
  const detailId = searchParams.get('session');

  // "Open in Master Schedule" (Schedule activity modal → Sessions): ?date=YYYY-MM-DD shows that day.
  // The date is applied once and then dropped from the URL, so later navigation is not pulled back.
  const dateParam = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.get('date') || '') ? searchParams.get('date') : null;
  const [appliedDateParam, setAppliedDateParam] = useState(null);
  if (dateParam !== appliedDateParam) {
    // Adjusting state while rendering (not in an effect): React re-renders once with the new day.
    setAppliedDateParam(dateParam);
    if (dateParam) {
      setViewDate(dateParam);
      setMiniMonth(monthOf(dateParam));
    }
  }
  useEffect(() => {
    if (dateParam) setSearchParams((params) => { params.delete('date'); return params; }, { replace: true });
  }, [dateParam, setSearchParams]);

  // Reference data for the filters and the form.
  useEffect(() => {
    void (async () => {
      try {
        const [brandList, handlerList] = await Promise.all([api.get('/brands'), api.get('/schedule-sessions/handlers')]);
        setBrands(Array.isArray(brandList?.data) ? brandList.data : []);
        setHandlers(Array.isArray(handlerList?.data) ? handlerList.data : []);
      } catch (loadError) {
        setError(firstValidationMessage(loadError));
      }
    })();
  }, []);

  // Calendar feed for the visible range + filters (same data hook as the other pages).
  const feed = useRemote(async () => {
    if (!range) return [];
    const response = await api.get('/schedule-sessions', {
      from: range.from,
      to: range.to,
      activity_type: filters.activity_type,
      brand_id: filters.brand_id,
      handler_id: filters.handler_id,
      'status[]': filters.status,
    });
    return response.data || [];
  }, [range, filters]);
  const sessions = useMemo(() => (Array.isArray(feed.data) ? feed.data : []), [feed.data]);
  // After a change made here: the calendar and the counts beside it.
  const [changes, setChanges] = useState(0);
  const loadSessions = () => { setChanges((n) => n + 1); return feed.reload(); };
  // A save made in the Schedule activity modal (Activities page) bumps refreshKey.
  const reloadRef = useRef(loadSessions);
  reloadRef.current = loadSessions;
  const firstRefresh = useRef(true);
  useEffect(() => {
    if (firstRefresh.current) { firstRefresh.current = false; return; }
    void reloadRef.current();
  }, [refreshKey]);

  // Weekends are not on the calendar: on a Saturday or Sunday it shows the next working day and its week.
  const dayDate = isWeekend(viewDate) ? shiftBusinessDay(viewDate, 1) : viewDate;
  const pickDay = (date) => setViewDate(date);

  // Week is the default. The mode lives in the URL (?mode=day|week|month) so refresh and links keep it.
  const mode = ['day', 'week', 'month'].includes(searchParams.get('mode')) ? searchParams.get('mode') : 'week';
  const setMode = (next) => { setMaxWanted(false); if (next === 'month') setOnlyStatus(''); setWeekSlide('ms-cal-grid-next'); if (next !== 'month') setMiniMonth(monthOf(dayDate)); setSearchParams((params) => { params.set('mode', next); return params; }); };
  const weekStart = mondayOf(dayDate);
  // Month view, maximized: the calendar covers the header and the tools, every week fits without scrolling.
  const [maxWanted, setMaxWanted] = useState(false);
  const maxed = maxWanted && mode === 'month';
  // Month view: the page moves so that only the tools and the calendar are in view.
  const tools = useRef(null);
  const opened = useRef(false); // the first time, the page itself is still opening
  useEffect(() => {
    const wait = opened.current ? 30 : 420;
    opened.current = true;
    if (mode !== 'month') return undefined;
    const t = setTimeout(() => {
      if (!tools.current) return;
      const header = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-height')) || 72;
      window.scrollTo({ top: window.scrollY + tools.current.getBoundingClientRect().top - header - 12, behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }, wait);
    return () => clearTimeout(t);
  }, [mode]);
  const chartBox = useRef(null);
  const calendar = useRef(null);
  const covered = Boolean(detailId || form || drop);
  useEffect(() => {
    if (!maxed) return undefined;
    const room = (on) => window.dispatchEvent(new CustomEvent('herald:make-room', { detail: on }));
    room(true);
    const release = lockScroll(document.documentElement);
    document.documentElement.style.scrollbarGutter = 'auto';
    return () => { room(false); release(); document.documentElement.style.scrollbarGutter = ''; };
  }, [maxed]);
  // The columns follow the width of the chart, also while the navigation opens or closes.
  useEffect(() => {
    let width = 0;
    const fit = new ResizeObserver(([box]) => {
      if (Math.abs(box.contentRect.width - width) < 1) return;
      width = box.contentRect.width;
      calendar.current?.getApi().updateSize();
    });
    if (chartBox.current) fit.observe(chartBox.current);
    return () => fit.disconnect();
  }, []);
  useEffect(() => {
    if (!maxed || covered) return undefined;
    const onKey = (event) => { if (event.key === 'Escape' && !event.defaultPrevented) setMaxWanted(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [maxed, covered]);
  // Week always shows Monday to Friday, whichever of its days was picked.
  const chartDate = mode === 'week' ? weekStart : dayDate;

  // Range: the month of the mini calendar (for its dots) plus the days on the chart.
  // Must come after `mode` and `weekStart` are declared (reading them earlier throws at render time).
  useEffect(() => {
    const next = feedRange(mode, chartDate, weekStart, miniMonth);
    setRange((current) => (current?.from === next.from && current?.to === next.to ? current : next));
  }, [mode, chartDate, weekStart, miniMonth]);
  // Counts for the Day status panel and the Week ACTIVITIES + STATUS panels: exactly the displayed
  // range (the day, or the shown week days) with every filter. The summary endpoint answers; if it
  // is missing or fails, the counts come from the loaded list cut to the same range.
  const summaryRange = useMemo(() => (range ? panelRange(mode, chartDate, weekStart, range) : null), [mode, chartDate, weekStart, range]);
  const [summaryData, setSummaryData] = useState({ status: null, activity: null, fresh: 0 });
  useEffect(() => {
    if (!summaryRange) return undefined;
    let cancelled = false;
    void (async () => {
      try {
        const response = await api.get('/schedule-sessions/summary', {
          from: summaryRange.from,
          to: summaryRange.to,
          activity_type: filters.activity_type,
          brand_id: filters.brand_id,
          handler_id: filters.handler_id,
          'status[]': filters.status,
            });
        if (!cancelled) setSummaryData({ status: response.data?.status_counts ?? null, activity: response.data?.activity_counts ?? null, fresh: response.data?.new_count ?? 0 });
      } catch {
        if (!cancelled) setSummaryData({ status: null, activity: null, fresh: 0 });
      }
    })();
    return () => { cancelled = true; };
  }, [summaryRange, filters.activity_type, filters.brand_id, filters.handler_id, filters.status, refreshKey, changes]);
  const rangeSessions = useMemo(() => sessionsInRange(sessions, summaryRange), [sessions, summaryRange]);
  const outsideHours = useMemo(() => rangeSessions.filter(isOutsideHours), [rangeSessions]);
  // Same fallback rule for both panels (see panelCounts): summary when it answered, else the loaded list.
  const statusCounts = useMemo(() => panelCounts(summaryData.status ? { status_counts: summaryData.status } : null, rangeSessions).status, [summaryData.status, rangeSessions]);
  const activityCounts = useMemo(() => panelCounts(summaryData.activity ? { activity_counts: summaryData.activity } : null, rangeSessions).activity, [summaryData.activity, rangeSessions]);

  const [weekSlide, setWeekSlide] = useState('');
  const shiftView = (step) => {
    setWeekSlide(step > 0 ? 'ms-cal-grid-next' : 'ms-cal-grid-prev');
    if (mode === 'month') setMiniMonth((current) => shiftMonth(current, step));
    else {
      // The mini calendar follows the chart to the month of the new day.
      const next = mode === 'week' ? addDays(weekStart, step * 7) : shiftBusinessDay(dayDate, step);
      pickDay(next);
      setMiniMonth(monthOf(next));
    }
  };
  // The calendar skips weekends: on a Saturday or Sunday the title names the Monday shown.
  const shownDay = shiftBusinessDay(addDays(chartDate, -1), 1);
  const goToday = () => { pickDay(todayDate); setMiniMonth(monthOf(todayDate)); };

  const hasFilters = Boolean(filters.activity_type || filters.brand_id || filters.handler_id || filters.status);
  const resetFilters = () => setFilters({ activity_type: '', brand_id: '', handler_id: '', status: '' });

  // "Show Pinned Activity" checkboxes: a session shows on the chart only when its group is checked.
  // A status picked in the Status box shows only its sessions, whatever is pinned.
  const PINNED_GROUPS = { completed: ['completed'], scheduled: ['pending', 'confirmed'], cancelled: ['cancelled', 'rescheduled'] };
  // Default feed shows only the live schedules; Completed and Cancelled stay hidden until ticked.
  const [pinnedShown, setPinnedShown] = useState({ completed: false, scheduled: true, cancelled: false });
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);
  const customRef = useRef(null);
  useEffect(() => {
    if (!customOpen) return undefined;
    const close = (event) => { if (!customRef.current?.contains(event.target)) setCustomOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [customOpen]);
  const pinnedRef = useRef(null);
  // The "Show Pinned Activity" menu closes on an outside click and on Esc.
  useEffect(() => {
    if (!pinnedOpen) return undefined;
    const close = (event) => { if (!pinnedRef.current?.contains(event.target)) setPinnedOpen(false); };
    const onKey = (event) => {
      if (event.key !== 'Escape') return;
      event.stopPropagation();
      setPinnedOpen(false);
      pinnedRef.current?.querySelector('button')?.focus();
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('keydown', onKey);
    };
  }, [pinnedOpen]);
  const [onlyStatus, setOnlyStatus] = useState('');
  const togglePinned = (key) => { setOnlyStatus(''); setPinnedShown((current) => ({ ...current, [key]: !current[key] })); };
  const chartSessions = useMemo(() => sessions.filter((session) => (onlyStatus ? session.status === onlyStatus
    : Object.keys(PINNED_GROUPS).some((key) => pinnedShown[key] && PINNED_GROUPS[key].includes(session.status))
  )), [sessions, pinnedShown, onlyStatus]);
  const statusBox = { only: onlyStatus, onOnly: setOnlyStatus, newCount: summaryData.fresh, onNew: () => navigate('/activities', { state: { newOnly: true } }) };

  // The first load: grey cards where sessions usually are, until the real ones arrive.
  const waiting = feed.loading && !feed.data;
  const ghosts = waiting ? (mode === 'day' ? [[0, 9, 2]] : mode === 'week' ? [[0, 9, 2], [1, 13, 2], [2, 9, 2], [3, 14, 3]] : [[1, 9, 2], [3, 9, 2], [7, 14, 3], [8, 9, 2], [10, 9, 2], [15, 9, 2], [17, 14, 3]]).map(([day, hour, hours], i) => {
    const base = addDays(mode === 'month' ? mondayOf(`${miniMonth}-01`) : chartDate, day);
    const at = (h) => `${base}T${String(h).padStart(2, '0')}:00:00+08:00`;
    return { id: `ghost-${i}`, start: at(hour), end: at(hour + hours), editable: false, classNames: ['ms-ghost'], extendedProps: { ghost: true } };
  }) : null;
  // The clock of the cards: in session, waiting for its log, or not logged in time.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = window.setInterval(() => setNow(Date.now()), 15_000); return () => window.clearInterval(timer); }, []);
  const moment = chartSessions.map((s) => `${sessionPhase(s, now) ?? ''}${sessionDidNotAttend(s, now) ? '!' : ''}`).join();
  const events = useMemo(() => chartSessions.map((session) => {
    const color = STATUS_COLORS[session.status] || '#6b7488';
    // Red card while a seated applicant did not attend (No Show, or the schedule passed unmarked).
    const didNotAttend = sessionDidNotAttend(session, now);
    const live = ['pending', 'confirmed'].includes(session.status) && !didNotAttend;
    return {
      id: String(session.id),
      start: session.start_at,
      end: session.end_at,
      // One stroke only: red replaces the status colour completely while an applicant did not attend.
      backgroundColor: 'transparent',
      borderColor: didNotAttend ? DID_NOT_ATTEND_RED : color,
      classNames: ['ms-event', `is-${session.status}`, ...(didNotAttend ? ['is-did-not-attend'] : []), ...(live ? [session.activity_type === 'training' ? TRAINING_CARD : ORIENTATION_CARD] : []), ...(live && session.status === 'pending' ? ['border-l-[#f4b84a]!'] : [])].flatMap((c) => c.split(' ')),
      // Only live sessions can be dragged (reschedule; Admin may also merge).
      editable: permissions.schedule && ['pending', 'confirmed'].includes(session.status),
      extendedProps: { session, didNotAttend, phase: sessionPhase(session, now) },
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `moment` is what the clock changes
  }), [chartSessions, permissions.schedule, moment]);

  // ---------------- Phase 3: drag-and-merge ----------------
  // Event elements by session id, so a drag can colour them without
  // re-rendering the calendar mid-drag.
  const eventEls = useRef(new Map());
  const drag = useRef(null);

  const clearHighlights = () => {
    eventEls.current.forEach((el) => {
      el.classList.remove('ms-drop-mergeable', 'ms-drop-blocked', 'ms-drop-source');
      if (el.dataset.dragTitle !== undefined) {
        el.title = el.dataset.dragTitle;
        delete el.dataset.dragTitle;
      }
    });
  };

  /** ONE evaluate-drag call per drag: green = mergeable (Admin), grey = blocked (+ reason). */
  const onDragStart = async (info) => {
    const state = { id: Number(info.event.id), session: info.event.extendedProps.session, targets: new Map(), handled: false, overId: null };
    drag.current = state;
    eventEls.current.get(info.event.id)?.classList.add('ms-drop-source');
    try {
      const response = await api.post(`/schedule-sessions/${state.id}/evaluate-drag`, { from: range.from, to: range.to });
      if (drag.current !== state) return; // the drag already ended
      (response.data?.targets || []).forEach((target) => {
        state.targets.set(target.session_id, target);
        const el = eventEls.current.get(String(target.session_id));
        if (!el) return;
        el.dataset.dragTitle = el.title || '';
        if (target.status === 'mergeable' && isAdmin) {
          el.classList.add('ms-drop-mergeable');
          el.title = 'Drop here to merge into this session';
        } else if (target.status === 'blocked') {
          el.classList.add('ms-drop-blocked');
          el.title = target.reasons.join('\n');
        }
      });
    } catch {
      // Without the preview the drop is still fully checked by the backend.
    }
  };

  /** The live session element under the pointer (not the dragged copy). */
  const sessionIdAt = (x, y, sourceId) => {
    const hit = document.elementsFromPoint(x, y)
      .map((el) => el.closest('[data-session-id]'))
      .find((el) => el && !el.classList.contains('fc-event-mirror') && el.dataset.sessionId !== String(sourceId));
    return hit ? Number(hit.dataset.sessionId) : null;
  };

  const dropOnSession = (state, targetId) => {
    const preview = state.targets.get(targetId);
    if (preview?.status === 'blocked') {
      setDrop({ kind: 'blocked', session: state.session, reasons: preview.reasons });
      return;
    }
    const target = sessions.find((row) => row.id === targetId);
    if (target) setDrop({ kind: 'merge', session: state.session, target });
  };

  /** Dropped on a time: the backend evaluates first, then the user confirms. */
  const reschedule = async (session, start, end, revert, fromSuggestion = false) => {
    try {
      const response = await api.post('/schedule-sessions/evaluate', {
        activity_type: session.activity_type,
        brand_id: session.brand_id,
        start_at: start.toISOString(),
        end_at: end.toISOString(),
        handler_id: session.handler_id,
        venue: session.venue,
        session_id: session.id,
      });
      const evaluation = response.data;
      if (evaluation.status === 'blocked') {
        revert?.();
        setDrop({ kind: 'blocked', session, reasons: evaluation.reasons, suggestions: evaluation.suggested_times });
      } else if (evaluation.status === 'warning' && !isAdmin) {
        revert?.();
        setDrop({ kind: 'blocked', session, reasons: [...evaluation.warnings, 'Pick another time or handler, or ask Admin.'] });
      } else {
        setDrop({ kind: 'move', session, start, end, revert, evaluation, fromSuggestion });
      }
    } catch (checkError) {
      revert?.();
      setDrop({ kind: 'blocked', session, reasons: [firstValidationMessage(checkError)] });
    }
  };

  const onDragStop = (info) => {
    const state = drag.current;
    clearHighlights();
    if (!state) return;
    state.overId = sessionIdAt(info.jsEvent.clientX, info.jsEvent.clientY, state.id);
    // eventDrop (if the time changed) runs right after this; a drop onto a
    // session at the SAME time fires no eventDrop, so it is handled here.
    window.setTimeout(() => {
      if (!state.handled && state.overId && isAdmin) dropOnSession(state, state.overId);
      if (drag.current === state) drag.current = null;
    }, 0);
  };

  const onDrop = (info) => {
    const state = drag.current;
    if (state) state.handled = true;
    if (state && isAdmin && state.overId) {
      info.revert(); // merging takes the TARGET's time
      dropOnSession(state, state.overId);
      return;
    }
    void reschedule(info.event.extendedProps.session, info.event.start, info.event.end, info.revert);
  };

  const openDetail = (id) => setSearchParams((params) => { params.set('session', String(id)); return params; });
  const closeDetail = () => setSearchParams((params) => { params.delete('session'); return params; });

  const openForm = (next) => setForm(next);

  // The header "Schedule session" button bumps sessionRequest to open the create form.
  useEffect(() => {
    if (sessionRequest > 0 && permissions.schedule) openForm({ mode: 'create' });
  }, [sessionRequest, permissions.schedule]);

  // Card three-dot menu: only the actions this role may take for this session's status.
  const cardMenu = (session) => {
    const live = ['pending', 'confirmed'].includes(session.status);
    const items = [{ label: 'View details', run: () => openDetail(session.id) }];
    if (live && permissions.confirm && session.status === 'pending') items.push({ label: 'Confirm', run: () => openDetail(session.id) });
    if (live && permissions.cancel) items.push({ label: 'Cancel', run: () => openDetail(session.id) });
    if (live && permissions.schedule) items.push({ label: 'Reschedule', run: () => openDetail(session.id) });
    if (live && isAdmin && session.activity_type !== 'training') items.push({ label: 'Merge…', run: () => openDetail(session.id) });
    return items;
  };

  const onSaved = (response) => {
    setForm(null);
    setNotice(response?.message || 'Saved.');
    void loadSessions();
    const saved = response?.data?.session ?? response?.data;
    if (saved?.id) openDetail(saved.id);
  };

  return (
    <div className={embedded ? "master-schedule block is-embedded" : "page-container w-[min(100%,_1640px)] m-[0_auto] p-[clamp(22px,_3vw,_38px)] max-[861px]:later:p-[22px_17px_30px] [--sr-accent:var(--accent,_#2f7de1)] [--sr-accent-soft:rgba(47,_125,_225,_0.18)] [--sr-text:var(--text,_#f4f4f5)] [--sr-muted:var(--text-muted,_#a1a1aa)] [--sr-border:var(--border,_#2e2e33)] [--sr-border-strong:var(--border-strong,_#3f3f46)] [--sr-surface-hover:var(--surface-hover,_rgba(255,_255,_255,_0.04))] [--sr-danger:var(--danger-text,_#f87171)] [--sr-success:var(--success-text,_#4ade80)] [--sr-todo:#3a3a40] master-schedule block"}>
      <Notice type="error">{error || feed.error}</Notice>
      <Notice type="success">{notice}</Notice>

      <div ref={tools} className="flex flex-wrap items-center gap-[8px_10px] mb-[14px]" role="group" aria-label="Calendar filters">
          <div className="inline-flex gap-[2px] p-[3px] border border-line rounded-[10px] [background:var(--input-bg)]" role="group" aria-label="Calendar view">
            {[['month', 'Month'], ['week', 'Week'], ['day', 'Day']].map(([value, text]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                className={`h-[28px] px-[13px] rounded-[7px] border-0 text-[12.5px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${mode === value ? 'bg-surface-strong text-text shadow-[0_1px_2px_rgba(0,0,0,.35)]' : 'bg-transparent text-muted hover:text-text'}`}
              >
                {text}
              </button>
            ))}
          </div>
          <Clearable on={filters.activity_type} onClear={() => setFilters({ ...filters, activity_type: '', brand_id: '' })} what="activity">
            <select className={TOOL_SELECT} value={filters.activity_type} onChange={(event) => setFilters({ ...filters, activity_type: event.target.value, brand_id: '' })} aria-label="Filter by activity">
              <option value="">All activities</option>
              {ACTIVITY_TYPES.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </Clearable>
          {filters.activity_type === 'training' && (
            <Clearable on={filters.brand_id} onClear={() => setFilters({ ...filters, brand_id: '' })} what="brand">
              <select className={TOOL_SELECT} value={filters.brand_id} onChange={(event) => setFilters({ ...filters, brand_id: event.target.value })} aria-label="Filter by brand">
                <option value="">All brands</option>
                {brands.map((brand) => <option key={brand.id} value={brand.id}>{brand.name}</option>)}
              </select>
            </Clearable>
          )}
          {/* Sales only has their own sessions here. */}
          {isAdmin && (
            <Clearable on={filters.handler_id} onClear={() => setFilters({ ...filters, handler_id: '' })} what="handler">
              <select className={TOOL_SELECT} value={filters.handler_id} onChange={(event) => setFilters({ ...filters, handler_id: event.target.value })} aria-label="Filter by handler">
                <option value="">All handlers</option>
                {/* Filter only: admins are not listed here (the session form still uses every handler). */}
                {handlers.filter((user) => user.role !== 'admin').map((user) => <option key={user.id} value={user.id}>{user.full_name}</option>)}
              </select>
            </Clearable>
          )}
          <div className="relative" ref={pinnedRef}>
            <button
              type="button"
              className={`${TOOL_BUTTON} gap-[7px]`}
              onClick={() => setPinnedOpen((open) => !open)}
              aria-expanded={pinnedOpen}
              aria-haspopup="true"
              title="Show pinned activity"
            >
              <FaThumbtack aria-hidden="true" className="text-[11px] text-muted" /> Pinned
            </button>
            {pinnedOpen && (
              <div className="absolute left-0 top-[calc(100%_+_6px)] z-[30] min-w-[200px] grid gap-[2px] p-[6px] border border-line rounded-[8px] [background:var(--panel)] [box-shadow:var(--shadow-md)]" role="group" aria-label="Show pinned activity">
                {[['completed', 'Completed'], ['scheduled', 'Scheduled'], ['cancelled', 'Cancelled']].map(([key, label]) => (
                  <label key={key} className="flex items-center gap-[9px] p-[6px_8px] rounded-[6px] text-text text-[13px] cursor-pointer hover:[background:var(--hover)]">
                    <input type="checkbox" className="[accent-color:var(--accent)]" checked={pinnedShown[key]} onChange={() => togglePinned(key)} />
                    {label}
                  </label>
                ))}
              </div>
            )}
          </div>
          {hasFilters && (
            <button type="button" className={`${TOOL_BUTTON} gap-[6px] text-muted`} onClick={resetFilters}>
              <FaRotateLeft aria-hidden="true" className="text-[11px]" /> Reset
            </button>
          )}
          {/* Schedule activity (secondary) / Schedule session (primary), from Activities & Schedule. */}
          {actions && <div className="flex flex-wrap items-center gap-2 ml-auto">{actions}</div>}
      </div>

      <section className="data-panel overflow-visible [background:transparent] [transition:border-color_.2s_ease,_box-shadow_.2s_ease] [.branch-detail-grid_&]:m-0 [.branch-portal-financial>&]:p-[18px] [.branch-portal-financial>section&]:p-[18px] [.branch-portal-financial_&>h2]:m-[0_0_8px] [.branch-portal-financial_&>h2]:text-text [.branch-portal-financial_&>h2]:text-[14px] [.branch-portal-financial_&>h2]:tracking-[-.02em] [.branch-portal-financial_&>p]:m-[0_0_14px] [.branch-portal-financial_&>p]:text-muted [.branch-portal-financial_&>p]:text-[10px] [.branch-portal-financial_&>p]:leading-[1.65] ms-calendar p-0 mb-[18px] later:hover:border-line later:hover:[box-shadow:var(--shadow-sm)]">
        {false && <div className="flex flex-wrap items-center justify-between gap-[8px_14px] p-[9px_14px] mb-[14px] border border-line rounded-[19px] [background:color-mix(in_srgb,_var(--panel)_96%,_transparent)] [box-shadow:var(--shadow-sm)] max-[641px]:later:p-[8px_10px]">
          <div className="flex flex-wrap gap-[3px]" role="group" aria-label="Filter by status">
            <button type="button" className={`inline-flex items-center gap-[6px] min-h-[28px] p-[0_10px] border border-transparent rounded-[999px] [background:transparent] text-muted text-[11px] font-[600] [transition:color_.15s_ease,_background_.15s_ease,_border-color_.15s_ease] hover:text-text hover:[background:var(--hover)] [&.is-active]:text-text [&.is-active]:border-line-strong later:[&.is-active]:[background:var(--surface-strong)] [&_i]:w-[7px] [&_i]:h-[7px] [&_i]:rounded-[50%] ${filters.status ? '' : ' is-active'}`} aria-pressed={!filters.status} onClick={() => setFilters({ ...filters, status: '' })}>All</button>
            {SESSION_STATUSES.map((item) => (
              <button
                key={item.value}
                type="button"
                className={`inline-flex items-center gap-[6px] min-h-[28px] p-[0_10px] border border-transparent rounded-[999px] [background:transparent] text-muted text-[11px] font-[600] [transition:color_.15s_ease,_background_.15s_ease,_border-color_.15s_ease] hover:text-text hover:[background:var(--hover)] [&.is-active]:text-text [&.is-active]:border-line-strong later:[&.is-active]:[background:var(--surface-strong)] [&_i]:w-[7px] [&_i]:h-[7px] [&_i]:rounded-[50%] ${filters.status === item.value ? ' is-active' : ''}`}
                aria-pressed={filters.status === item.value}
                onClick={() => setFilters({ ...filters, status: filters.status === item.value ? '' : item.value })}
              >
                <i style={{ background: STATUS_COLORS[item.value] }} aria-hidden="true" />
                {item.label}
              </button>
            ))}
          </div>
          <span className="text-muted text-[11px] whitespace-nowrap [&_strong]:text-text-secondary [&_strong]:text-[12px] [&_strong]:font-[700] [&_em]:not-italic max-[641px]:w-full">
            <strong>{sessions.length}</strong> {sessions.length === 1 ? 'session' : 'sessions'}
            {feed.loading && <em> · loading…</em>}
          </span>
        </div>}
        <div className={`grid gap-[14px] grid-cols-1 lg:grid-cols-12 items-start ms-mode-${mode}`}>
        <div ref={chartBox} className={`min-w-0 p-0 overflow-hidden border-line [background:var(--panel)] ${maxed ? 'ms-max fixed z-[45] top-[16px] bottom-[16px] right-[22px] left-[calc(var(--sidebar-width)_+_24px)] [.sidebar-collapsed_&]:left-[calc(var(--sidebar-collapsed-width)_+_24px)] max-[861px]:left-[10px]! max-[861px]:right-[10px] flex flex-col border rounded-[12px] shadow-[0_0_0_100vmax_var(--bg)] [&_.fc-daygrid-day-number]:p-[2px_10px_0]! [&_.fc-day-today_.fc-daygrid-day-number]:p-0! [&_.fc-day-today_.fc-daygrid-day-number]:m-[2px_6px_0]! [&_.fc-daygrid-day-number]:text-[13px]! [&_.fc-daygrid-event]:m-[2px_6px]!' : 'border rounded-[10px]'} ${mode === 'month' ? 'lg:col-span-12' : 'lg:col-span-9'}`}>
        <div className="flex-none grid grid-cols-[1fr_auto_1fr] items-center gap-[8px] p-[10px_12px] border-b border-line">
          <div className="justify-self-start inline-flex items-stretch h-[32px] border border-line rounded-[8px] overflow-hidden [background:var(--input-bg)]" role="group" aria-label="Move the calendar">
            {!maxed && <button type="button" className={NAV_BUTTON} aria-label={mode === 'month' ? 'Previous month' : mode === 'week' ? 'Previous week' : 'Previous business day'} onClick={() => shiftView(-1)}><FaChevronLeft aria-hidden="true" /></button>}
            <button type="button" className={`${NAV_BUTTON} px-[12px] ${maxed ? '' : 'border-x'} border-line text-[12.5px] font-semibold`} onClick={goToday}>Today</button>
            {!maxed && <button type="button" className={NAV_BUTTON} aria-label={mode === 'month' ? 'Next month' : mode === 'week' ? 'Next week' : 'Next business day'} onClick={() => shiftView(1)}><FaChevronRight aria-hidden="true" /></button>}
          </div>
          <strong className="justify-self-center text-text text-[15px] font-bold tracking-[-.01em] whitespace-nowrap">
            {mode === 'month'
              ? new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric', timeZone: 'Asia/Manila' }).format(new Date(`${miniMonth}-01T12:00:00+08:00`))
              : mode === 'week'
              ? `${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'Asia/Manila' }).format(new Date(`${shownDay}T12:00:00+08:00`))} – ${new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' }).format(new Date(`${addDays(weekStart, 4)}T12:00:00+08:00`))}`
              : new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'Asia/Manila' }).format(new Date(`${shownDay}T12:00:00+08:00`))}
          </strong>
          <div className="justify-self-end flex items-center gap-[8px]">
          <div ref={customRef} className="relative">
            <button type="button" aria-expanded={customOpen} className={`${TOOL_BUTTON} h-[32px] gap-[7px]`} onClick={() => setCustomOpen((open) => !open)}><FaRegCalendar aria-hidden="true" className="text-[12px] text-muted" /> Custom</button>
            {customOpen && (
              <div className="absolute right-0 top-[40px] z-20 w-[300px] [zoom:0.85] [&_table]:table-fixed [&_td]:p-[3px_0] [&_th]:p-[4px_0]">
                {mode === 'month' ? (
                  <MonthYearWheel month={miniMonth} todayYear={Number(todayDate.slice(0, 4))} onPick={(next) => { setMiniMonth(next); setCustomOpen(false); }} />
                ) : (
                <MiniCalendar
                  month={miniMonth}
                  selectedDate={dayDate}
                  todayDate={todayDate}
                  sessions={chartSessions}
                  onMonth={setMiniMonth}
                  plain
                  activeWeekStart={chartDate}
                  activeWeekEnd={addDays(weekStart, 6)}
                  onPickDate={(date) => { pickDay(date === dayDate ? weekStart : date); setMiniMonth(monthOf(date)); setCustomOpen(false); }}
                >
                  <button type="button" className="w-full inline-flex items-center justify-center h-[30px] border-0 outline-none focus:outline-none [background:transparent] text-accent text-[12px] font-[650] hover:[background:rgba(255,_255,_255,_.06)]" onClick={() => { goToday(); setCustomOpen(false); }}>Today</button>
                </MiniCalendar>
                )}
              </div>
            )}
          </div>
          {mode === 'month' && (
            <button type="button" className={`${TOOL_BUTTON} h-[32px]! w-[34px] px-0! justify-center`} aria-pressed={maxed} aria-label={maxed ? 'Minimize the calendar' : 'Maximize the calendar'} title={maxed ? 'Minimize' : 'Maximize'} onClick={() => setMaxWanted(!maxed)}>
              {maxed ? <FaCompress aria-hidden="true" className="text-[13px]" /> : <FaExpand aria-hidden="true" className="text-[13px]" />}
            </button>
          )}
          </div>
        </div>
        {/* Month and Week scroll sideways on narrow screens instead of squeezing the columns. */}
        <div className={maxed ? 'flex-1 min-h-0 overflow-x-auto overflow-y-hidden' : 'overflow-x-auto'}>
        <div key={`slide-${mode}-${weekStart}`} className={`${weekSlide} ${mode === 'day' ? '' : 'min-w-[760px]'} ${maxed ? 'h-full' : ''}`}>
        <FullCalendar
          ref={calendar}
          plugins={[dayGridPlugin, timeGridPlugin, interactionPlugin]}
          initialView={mode === 'month' ? 'dayGridMonth' : mode === 'week' ? 'timeGridWeek' : 'timeGridDay'}
          initialDate={mode === 'month' ? `${miniMonth}-01` : chartDate}
          visibleRange={mode === 'week' ? { start: weekStart, end: addDays(weekStart, 5) } : undefined}
          key={`${mode}-${mode === 'month' ? miniMonth : chartDate}${maxed ? '-max' : ''}`}
          headerToolbar={false}
          weekends={false}
          slotMinTime="09:00:00"
          slotMaxTime="18:00:00"
          slotDuration="00:30:00"
          slotLabelInterval="01:00:00"
          slotLabelFormat={{ hour: 'numeric', minute: '2-digit', meridiem: 'short' }}
          allDaySlot={false}
          dayHeaderContent={(arg) => {
            // Sentence case: "Mon" (month), "Mon 7" (week and day).
            const weekday = arg.date.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'Asia/Manila' });
            if (mode === 'month') return weekday;
            return <span>{weekday} <span className="font-mono tabular-nums">{arg.date.toLocaleDateString('en-US', { day: 'numeric', timeZone: 'Asia/Manila' })}</span></span>;
          }}
          slotEventOverlap={false}
          eventMaxStack={mode === 'week' ? 2 : 4}
          nowIndicator
          navLinks={mode !== 'day'}
          dayMaxEvents={maxed ? true : mode === 'month' ? 2 : false}
          fixedWeekCount={!maxed}
          height={maxed ? '100%' : 'auto'}
          events={ghosts ?? events}
          eventClick={(info) => { if (!info.event.extendedProps.ghost) openDetail(info.event.id); }}
          eventDurationEditable={false}
          eventDidMount={(info) => {
            if (info.isMirror || info.event.extendedProps.ghost) return;
            const { session, didNotAttend } = info.event.extendedProps;
            info.el.dataset.sessionId = info.event.id;
            info.el.title = eventTooltip(session, didNotAttend);
            eventEls.current.set(info.event.id, info.el);
          }}
          eventWillUnmount={(info) => {
            if (!info.isMirror && eventEls.current.get(info.event.id) === info.el) eventEls.current.delete(info.event.id);
          }}
          eventDragStart={(info) => void onDragStart(info)}
          eventDragStop={onDragStop}
          eventDrop={onDrop}
          eventContent={(info) => (info.event.extendedProps.ghost ? <span className="sk-fill w-full h-full min-h-[56px]" /> : <EventBody session={info.event.extendedProps.session} phase={info.event.extendedProps.phase} isAdmin={isAdmin} menu={cardMenu} view={maxed ? 'max' : mode} />)}
        />
        </div>
        </div>
        {maxed && (
          <div className="absolute right-[16px] bottom-[16px] z-[5] flex gap-[8px]" role="group" aria-label="Move the calendar">
            {[[-1, 'Previous month', FaChevronLeft], [1, 'Next month', FaChevronRight]].map(([step, text, Icon]) => (
              <button key={step} type="button" aria-label={text} title={text} onClick={() => shiftView(step)}
                className="w-[38px] h-[38px] grid place-items-center rounded-full border border-line-strong bg-raised text-text text-[13px] shadow-[0_6px_18px_rgba(0,0,0,.45)] cursor-pointer transition-colors hover:bg-surface-strong"><Icon aria-hidden="true" /></button>
            ))}
          </div>
        )}
        {outsideHours.length > 0 && !maxed && (
          <p className="m-[10px_12px] p-[6px_10px] rounded-[6px] border border-line text-text-secondary text-[11.5px]">
            <strong>Outside business hours:</strong> {outsideHours.length} {outsideHours.length === 1 ? 'session' : 'sessions'} in this range (before 9 AM or after 5 PM). {outsideHours.slice(0, 3).map((s) => activityLabel(s.activity_type)).join(', ')}
          </p>
        )}
        </div>
        {mode !== 'month' && <aside className="lg:col-span-3 flex flex-col gap-[12px] min-w-0" aria-label="Schedule side panels">
          {mode === 'week' ? <>
            <MiniCalendar
              month={miniMonth}
              selectedDate={dayDate}
              todayDate={todayDate}
              sessions={chartSessions}
              onMonth={setMiniMonth}
              activeWeekStart={weekStart}
              activeWeekEnd={addDays(weekStart, 4)}
              onPickDate={(date) => { pickDay(date); setMiniMonth(monthOf(date)); }}
            />
            <SkeletonShape when={waiting} label="Loading the counts"><WeekSidePanels activityCounts={activityCounts} counts={statusCounts} {...statusBox} /></SkeletonShape>
          </> : (
          <>
            <MiniCalendar
              month={miniMonth}
              selectedDate={dayDate}
              todayDate={todayDate}
              sessions={chartSessions}
              onMonth={setMiniMonth}
              onPickDate={(date) => { pickDay(date); setMiniMonth(monthOf(date)); }}
            />
            <SkeletonShape when={waiting} label="Loading the counts"><StatusPanel counts={statusCounts} {...statusBox} /></SkeletonShape>
          </>
          )}
        </aside>}
        </div>
      </section>

      {detailId && (
        <SessionDetail
          sessionId={detailId}
          preview={sessions.find((s) => Number(s.id) === Number(detailId)) ?? null}
          can={permissions}
          onClose={closeDetail}
          onChanged={() => void loadSessions()}
          onEdit={(session) => openForm({ mode: 'edit', session })}
          onSetAgain={(session, applicant) => openForm({ mode: 'setAgain', session, applicant })}
        />
      )}
      {drop && (
        <DropDialog
          key={`${drop.kind}-${drop.session?.id}-${drop.start ? drop.start.getTime() : 0}`}
          drop={drop}
          isAdmin={isAdmin}
          onClose={() => setDrop(null)}
          onDone={(message) => { setDrop(null); setNotice(message); void loadSessions(); }}
          onPickSuggestion={(session, slot) => { setDrop(null); void reschedule(session, new Date(slot.start_at), new Date(slot.end_at), null, true); }}
        />
      )}
      {form && (
        <SessionForm
          mode={form.mode}
          session={form.session}
          applicant={form.applicant}
          brands={brands}
          handlers={handlers}
          isAdmin={isAdmin}
          onClose={() => setForm(null)}
          onSaved={onSaved}
        />
      )}
    </div>
  );
}

/** "9:00 AM – 11:00 AM" in Manila time — the schedule's own timezone. */
/** Hover tooltip: the whole story without opening the session. */
function eventTooltip(session, didNotAttend = false) {
  return [
    `${activityLabel(session.activity_type)} · ${statusLabel(session.status)}`,
    formatSessionRange(session.start_at, session.end_at),
    session.brand?.name || (session.activity_type === 'orientation' ? 'Any brand' : 'No brand'),
    session.handler?.full_name || 'No handler',
    session.venue,
    session.occupancy,
    didNotAttend ? 'An applicant did not attend — adjust their schedule activity.' : '',
  ].filter(Boolean).join('\n');
}

/** Red outline for a pinned session that has an applicant who did not attend (`sessionDidNotAttend`). */
const DID_NOT_ATTEND_RED = '#ef4444';
/** The colours of a live card by activity: green Orientation/Tasting, gold Training. Completed, cancelled and did not attend keep their status colour. */
const ORIENTATION_CARD = '[--c1:#5f8058]! [--c2:rgba(19,52,27,.74)]! [--seat:radial-gradient(circle,#3f8a47_0%,#2c6b34_100%)]! [--seat-line:rgba(145,255,71,.45)]! [--ring:#91ff47]!';
const TRAINING_CARD = '[--c1:#aa934d]! [--c2:rgba(114,114,68,.74)]! [--seat:radial-gradient(circle,#a08430_0%,#7c6621_100%)]! [--seat-line:rgba(255,226,140,.55)]! [--ring:#ffe28c]!';

const initialsOf = (name) => String(name ?? '').trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();

/** One circle per seat: the applicant's initials, or an empty ring. */
function Seats({ session, taken: seated, capacity }) {
  // A cancelled session has nobody in it any more: its circles still tell who it was for.
  const names = seated ? (session.active_participants ?? []).map((p) => p.applicant?.full_name) : session.cancelled_names ?? [];
  const taken = seated || names.length;
  return (
    <span className="ms-seats" role="img" aria-label={`${taken} of ${capacity} applicants`}>
      {Array.from({ length: Math.max(capacity, taken) }, (_, index) => {
        const name = names[index];
        const filled = index < taken;
        return <i key={index} title={name} className={filled ? 'is-taken' : ''}>{filled ? initialsOf(name) || '•' : ''}</i>;
      })}
    </span>
  );
}

const cardDay = (value, options) => new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Manila', ...options }).format(new Date(value));
const cardTime = (value) => cardDay(value, { hour: 'numeric', minute: '2-digit' }).replace(/\s/g, '').toLowerCase();
/** "Jan 8/Fri - 9:00am - 11:00am" */
function When({ session }) {
  if (!session.start_at) return null;
  return <span className="ms-card-when"><b>{cardDay(session.start_at, { month: 'short', day: 'numeric' })}/{cardDay(session.start_at, { weekday: 'short' })} -</b> {cardTime(session.start_at)}{session.end_at ? ` - ${cardTime(session.end_at)}` : ''}</span>;
}

/** Upper right of a card: a turning green ring while the session runs, a yellow dot while it waits for its log. */
function Moment({ phase, pending, small = false, className = '' }) {
  if (phase === 'ongoing') return <span role="img" aria-label="In session now" title="In session now" className={`flex-none w-[15px] h-[15px] rounded-full animate-[spin_1.4s_linear_infinite] motion-reduce:animate-none [background:conic-gradient(#4fdc4a_0_62%,#f2ffe9_84%,#4fdc4a_100%)] [mask:radial-gradient(farthest-side,transparent_calc(100%_-_3px),#000_calc(100%_-_2.5px))] ${className}`} />;
  if (phase === 'needs_log') return <span role="img" aria-label="Needs log" title="The session has ended: log the attendance" className={`flex-none w-[11px] h-[11px] m-[2px] rounded-full bg-[#d9ea3d] shadow-[0_0_6px_rgba(217,234,61,.55)] ${className}`} />;
  if (pending && small) return <span role="img" aria-label="Pending" title="Pending: waits for Admin" className={`flex-none grid place-items-center w-[15px] h-[15px] text-[12px] text-[#ffd066] ${className}`}><FaClock aria-hidden="true" /></span>;
  return pending ? <span className={`flex-none text-[11px] font-[600] text-[#ffd066] ${className}`}>Pending</span> : null;
}

/** The pinned session card: a gradient in the colour of its status (red also while an applicant did not
 * attend), a light bar on the left, then the activity, the day and time, and one circle per seat with the
 * applicant's initials. The colours are in tailwind.css (.ms-event.is-…). */
function EventBody({ session, phase = null, isAdmin, menu, view = 'week' }) {
  const taken = session.participant_count ?? 0;
  const capacity = session.max_capacity ?? 5;
  const [menuOpen, setMenuOpen] = useState(false);
  const items = menu ? menu(session) : [];
  const label = activityLabel(session.activity_type);
  const brand = session.brand?.name || (session.activity_type === 'orientation' ? 'Any brand' : 'No brand');
  const handler = session.handler?.full_name || 'No handler';
  const pending = session.status === 'pending';
  const struck = session.status === 'cancelled' ? 'line-through decoration-[1.5px]' : '';

  // Month view, maximized: every week fits the screen, so a card is two short lines with its applicants beside them.
  if (view === 'max') {
    return (
      <div className="ms-event-body ms-chip w-full! box-border flex-row! items-center! justify-between! gap-[8px]! p-[3px_9px]! leading-[1.25]!">
        <span className="min-w-0 flex-1 flex flex-col">
          <span className="flex items-center gap-[7px] min-w-0"><strong className={`block truncate text-[12.5px]! text-white! ${struck}`}>{label}</strong><Moment small phase={phase} pending={pending} /></span>
          <span className="truncate text-[11px] text-white tabular-nums">{cardTime(session.start_at)}{session.end_at ? ` - ${cardTime(session.end_at)}` : ''}</span>
        </span>
        <span className={`flex-none ${phase || pending ? '[&_.ms-seats_i+i]:-ml-[9px]!' : ''} max-[1500px]:[&_.ms-seats_i+i]:-ml-[8px]! [&_.ms-seats]:gap-[3px]! [&_.ms-seats_i]:w-[20px]! [&_.ms-seats_i]:h-[20px]! [&_.ms-seats_i]:text-[8.5px]!`}><Seats session={session} taken={taken} capacity={capacity} /></span>
      </div>
    );
  }
  if (view === 'month') {
    return (
      <div className={`ms-event-body ms-chip relative w-full box-border ${capacity === 1 ? 'is-single' : ''}`}>
        <Moment phase={phase} pending={pending} className="absolute top-[8px] right-[8px]" />
        <span className="ms-card-head"><strong className={struck}>{label}</strong><When session={session} /></span>
        <Seats session={session} taken={taken} capacity={capacity} />
      </div>
    );
  }
  return (
    <div className="ms-event-body ms-card">
      <div className="ms-card-in">
        <span className={`ms-card-title ${phase || pending ? `${pending && !phase && view === 'day' ? 'pr-[84px]!' : 'pr-[52px]!'} [@container_(max-width:130px)]:pr-[22px]!` : ''}`}><strong className={struck}>{label.split('/').map((part, index) => <Fragment key={part}>{index > 0 && <>/<wbr /></>}{part}</Fragment>)}</strong>{isAdmin && session.merge_suggested && <em className="ms-merge-badge">Merge</em>}</span>
        <When session={session} />
        {view === 'day' && <span className="ms-event-meta">{brand} · {handler}{session.venue ? ` · ${session.venue}` : ''}</span>}
        <Seats session={session} taken={taken} capacity={capacity} />
      </div>
      <Moment small={view === 'week'} phase={phase} pending={pending} className={`absolute top-[8px] [@container_(max-width:130px)]:top-auto [@container_(max-width:130px)]:bottom-[8px] [@container_(max-width:130px)]:right-[7px] ${items.length ? 'right-[33px]' : 'right-[9px]'}`} />
      {items.length > 0 && (
        <button type="button" className="ms-card-menu-button" aria-label="Session actions" aria-haspopup="menu" aria-expanded={menuOpen} onClick={(event) => { event.stopPropagation(); setMenuOpen((open) => !open); }} onMouseDown={(event) => event.stopPropagation()}><i /><i /><i /></button>
      )}
      {menuOpen && (
        <ul className="ms-card-menu absolute top-[34px] right-[6px] z-[5] grid gap-[2px] min-w-[160px] p-[5px] rounded-[8px] border border-line-strong [background:var(--panel-3)] shadow-[0_10px_24px_rgba(0,0,0,0.45)] [list-style:none] m-0" role="menu" onMouseDown={(event) => event.stopPropagation()}>
          {items.map((item) => (
            <li key={item.label} role="none">
              <button type="button" role="menuitem" className="w-full text-left p-[8px_10px] rounded-[6px] border-0 [background:transparent] text-text text-[12.5px] font-semibold hover:[background:var(--hover)]" onClick={(event) => { event.stopPropagation(); setMenuOpen(false); item.run(); }}>{item.label}</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
