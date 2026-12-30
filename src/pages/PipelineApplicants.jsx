// Applicant monitoring (redesign): queue cards, stage tabs, one row per applicant with its stage,
// next action, who it waits on and how long; a side panel with the tracker and the current stage.
// Canvas: "Applicants — list + side panel". Older records stay readable at /applicants/older.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import SectionTabs from '../components/redesign/SectionTabs';
import { SkeletonShape } from '../components/SkeletonView';
import { APPLICANTS, lastApplicants } from '../lib/skeletonSamples';
import { api } from '../lib/api';
import useRemote from '../lib/useRemote';
import useLiveRefresh from '../lib/useLiveRefresh';
import { useAuth } from '../context/AuthContext';
import { Notice } from '../components/ApiUi';
import useRecordNews, { newsPages } from '../lib/useRecordNews';
import { NewsDot, Pager, StageBar, WaitingChip, WHO_STYLE, usePaged, PageTurn, useAutoPosition, useSlideOut } from '../components/redesign/ui';
import ApplicantPanel from '../components/applicants/ApplicantPanel';
import TrendCard from '../components/applicants/TrendCard';
import { FLAG, GOALS, buildUp, days, stageDays } from '../components/applicants/stages';
import { FaCalendarDay, FaChevronDown, FaCircleExclamation, FaTriangleExclamation, FaUser, FaUserClock } from 'react-icons/fa6';
import EmptyArt from '../components/EmptyArt';
import { ClearButton } from '../components/Clearable';

// The last list shown, per user: coming back from a record shows it at once while the fresh one loads.

export default function PipelineApplicants() {
  const { role, user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const board = params.get('view') === 'board';
  const stage = board ? 'all' : (params.get('stage') || 'all');
  // Older links (bell, dashboards): ?tab=franchisees|archived|detail open those views; an applicant opens its record.
  useEffect(() => {
    const tab = params.get('tab');
    if (['franchisees', 'archived', 'detail'].includes(tab)) navigate(`/applicants/older?tab=${tab}`, { replace: true, state: location.state });
    else if (location.state?.focusApplicantId) navigate(`/applicants/${location.state.focusApplicantId}`, { replace: true });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [query, setQuery] = useState('');
  const [brand, setBrand] = useState('');
  const [waiting, setWaiting] = useState('');
  const [flag, setFlag] = useState('');
  const [picked, setPicked] = useState(null);
  const [toast, setToast] = useState('');
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(''), 4000); return () => clearTimeout(t); }, [toast]);
  // The stage bars are hidden until the Stage title is clicked.
  const [showBars, setShowBars] = useState(false);
  // Every applicant comes in one answer, so the stage tabs, the filters and the search switch at once here.
  const remote = useRemote(() => api.get('/pipeline/applicants', { stage: 'all', everything: 1 }).then((r) => { lastApplicants.user = user?.id; lastApplicants.data = r.data; return r.data; }), [user?.id]);
  const { error } = remote;
  const known = remote.data ?? (lastApplicants.user === user?.id ? lastApplicants.data : null);
  const loading = remote.loading && !known;
  const data = known ?? (loading ? APPLICANTS : null); // samples: the shape of the loading view
  useLiveRefresh(() => remote.reload({ silent: true }));
  // The blue dot: something changed in the applicant until this user opens it.
  const { newsOf, see } = useRecordNews('applicant', data, remote.reload);
  const everyone = useMemo(() => data?.rows ?? [], [data]);
  const brands = useMemo(() => [...new Map(everyone.filter((r) => r.brand_id).map((r) => [String(r.brand_id), r.brand])).entries()].sort((a, b) => a[1].localeCompare(b[1])), [everyone]);
  // The search and the brand narrow the cards and the tab counts too; the stage, "Waiting on" and "Follow-up" only the table.
  const base = useMemo(() => {
    const text = query.trim().toLowerCase();
    return everyone.filter((r) => (!brand || String(r.brand_id) === brand) && (!text || [r.name, r.code, r.phone, r.email].some((v) => String(v ?? '').toLowerCase().includes(text))));
  }, [everyone, query, brand]);
  // Active franchisees live in the Franchisees view; "All" is everyone still in the pipeline.
  const rows = useMemo(() => base.filter((r) => (stage === 'all' ? r.stage !== 'active' : r.stage === stage)
    && (!waiting || r.waiting_on === waiting) && (!flag || (r.flag ?? '').toLowerCase() === flag)), [base, stage, waiting, flag]);
  const countOf = (key) => base.filter((r) => (key === 'all' ? r.stage !== 'active' : r.stage === key)).length;
  // The side panel stays hidden until a row is picked; Esc or × hides it again.
  const paged = usePaged(rows, `${stage}|${query}|${brand}|${waiting}|${flag}`);
  const selected = rows.find((r) => r.id === picked) ?? null;
  const { shown: detail, closing } = useSlideOut(selected);
  const { toolbar, board: listBox } = useAutoPosition(board ? null : selected?.id);
  // A double click opens the record of the row first clicked, even if the page moved under the pointer meanwhile
  // (the second click then lands on another row, or between two).
  const firstClick = useRef(null);
  const onTableClick = (e) => {
    const f = firstClick.current;
    firstClick.current = null;
    if (!e.detail || !f || e.timeStamp - f.at > 500 || Math.abs(e.clientX - f.x) > 6 || Math.abs(e.clientY - f.y) > 6) return;
    e.stopPropagation();
    navigate(`/applicants/${f.id}`);
  };
  const onRow = (e, r) => {
    if (e.detail) firstClick.current = { id: r.id, at: e.timeStamp, x: e.clientX, y: e.clientY };
    const on = selected?.id === r.id;
    setPicked(on ? null : r.id);
    if (!on) see(r);
  };
  useEffect(() => { const onKey = (e) => { if (e.key === 'Escape') setPicked(null); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, []);
  const me = role === 'admin' ? 'Admin' : 'Sales';
  const q = data?.queues && { ...data.queues, me, waiting_on_me: base.filter((r) => r.waiting_on === me).length, overdue: base.filter((r) => r.flag === 'Overdue').length, stalled: base.filter((r) => r.flag === 'Stalled').length };
  // Sales only sees their own applicants: no Sales column. Next action shows in the side panel.
  const showSales = role !== 'sales';
  // With the details open the table is narrower: the days get columns of their own when they fit, a short line under the stage when not.
  const open = Boolean(selected);
  const cols = open ? `gap-x-[12px]! px-4! grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_84px] @min-[580px]/list:grid-cols-[minmax(0,2fr)_minmax(0,.95fr)_56px_70px_84px] ${showSales ? '@min-[700px]/list:grid-cols-[minmax(0,2fr)_minmax(0,.95fr)_56px_70px_84px_96px]' : ''}` : showSales ? 'grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,.9fr)_minmax(0,1.1fr)]' : 'grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)]';
  const setStage = (s) => setParams(s === 'all' ? {} : { stage: s });
  const setView = (v) => { setPicked(null); setParams(v === 'board' ? { view: 'board' } : {}); };

  // The lines on the cards: of the applicants counted now, how many were already there on each of the last 14 days.
  const { overdue_days: late, stalled_days: stuck } = data?.thresholds ?? {};
  const queues = q ? [
    { icon: FaUserClock, label: `Waiting on me (${q.me})`, count: q.waiting_on_me, hint: q.me === 'Admin' ? 'Stages to review, branches to create' : 'Stages to fill in and submit', color: '#6366f1', values: buildUp(base.filter((r) => r.waiting_on === me).map((r) => r.days_in_stage)), on: waiting === q.me, pick: () => setWaiting(waiting === q.me ? '' : q.me) },
    { icon: FaTriangleExclamation, label: 'Overdue', count: q.overdue, hint: `${data.thresholds.overdue_days}+ days in the same stage without a contact`, color: '#d97706', values: buildUp(base.filter((r) => r.flag === 'Overdue').map((r) => r.idle_days - late)), on: flag === 'overdue', pick: () => setFlag(flag === 'overdue' ? '' : 'overdue') },
    { icon: FaCircleExclamation, label: 'Stalled', count: q.stalled, hint: `${data.thresholds.stalled_days}+ days in the same stage without a contact: needs Admin`, color: '#ef4444', values: buildUp(base.filter((r) => r.flag === 'Stalled').map((r) => r.idle_days - stuck)), on: flag === 'stalled', pick: () => setFlag(flag === 'stalled' ? '' : 'stalled') },
    { icon: FaCalendarDay, label: 'Sessions today', count: q.sessions_today, hint: q.sessions_list || 'None booked today', color: '#0ea5e9', values: q.sessions_days, on: false, pick: () => navigate('/activities') },
  ] : [];

  return (
    <div className="page-container w-full max-w-[1680px] mx-auto box-border px-[14px] min-[861px]:pl-[34px] min-[861px]:pr-[20px] pt-[18px] pb-[24px] flex flex-col gap-[18px]">
      {toast && <div role="status" className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-[8px] bg-[#16a34a] text-white text-[14px] font-semibold shadow-xl">{toast}</div>}
      <div className="flex flex-col gap-[6px]">
        <h1 className="m-0 text-[26px] leading-tight font-extrabold text-text uppercase tracking-[.02em]">{board ? 'Stage board' : 'Applicant monitoring'}</h1>
        <div className="flex flex-wrap items-end justify-between gap-x-4 border-b border-line [&>nav]:border-b-0">
          <SectionTabs set="applicants" />
          <div className="flex-none inline-flex mb-[7px] p-[2px] rounded-[6px] border border-line bg-panel" role="group" aria-label="Layout">
            {[['list', 'List'], ['board', 'Board']].map(([k, l]) => {
              const on = (k === 'board') === board;
              return <button key={k} type="button" aria-pressed={on} onClick={() => setView(k)} className={`min-h-[28px] px-3 rounded-[5px] border-0 text-[12px] font-semibold cursor-pointer ${on ? 'bg-surface-strong text-text' : 'bg-transparent text-muted hover:text-text'}`}>{l}</button>;
            })}
          </div>
        </div>
      </div>

      <SkeletonShape when={loading} label="Loading applicants" className="flex flex-col gap-[18px]">
      <section aria-label="Applicant summary" className="grid grid-cols-2 min-[1100px]:grid-cols-4 gap-[12px]">
        {queues.map((x) => <TrendCard key={x.label} icon={x.icon} label={x.label} count={x.count} color={x.color} hint={x.hint} values={x.values} on={x.on} onClick={x.pick} />)}
      </section>

      <div ref={toolbar} className="flex flex-wrap gap-2">
        <label className="filter-box flex-[1_1_260px] flex items-center gap-2 min-h-[40px] px-3 border border-input-line rounded-[10px] bg-input-bg text-muted text-[13px]">Search
          <input aria-label="Search applicants" placeholder="Name, code, phone, email" value={query} onChange={(e) => setQuery(e.target.value)} className="flex-1 min-w-0 border-0 bg-transparent text-text text-[14px] outline-none" />
          <ClearButton show={query} onClear={() => setQuery('')} what="search" />
        </label>
        <label className="filter-box flex items-center gap-[6px] min-h-[40px] px-3 border border-input-line rounded-[10px] bg-input-bg text-muted text-[12.5px]">Brand
          <select value={brand} onChange={(e) => setBrand(e.target.value)} className="border-0 bg-transparent text-text text-[13px] font-semibold"><option value="">All brands</option>{brands.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
          <ClearButton show={brand} onClear={() => setBrand('')} what="brand" />
        </label>
        <label className="filter-box flex items-center gap-[6px] min-h-[40px] px-3 border border-input-line rounded-[10px] bg-input-bg text-muted text-[12.5px]">Waiting on
          <select value={waiting} onChange={(e) => setWaiting(e.target.value)} className="border-0 bg-transparent text-text text-[13px] font-semibold"><option value="">Anyone</option><option>Admin</option><option>Sales</option><option>Applicant</option></select>
          <ClearButton show={waiting} onClear={() => setWaiting('')} what="waiting on" />
        </label>
        <label className="filter-box flex items-center gap-[6px] min-h-[40px] px-3 border border-input-line rounded-[10px] bg-input-bg text-muted text-[12.5px]">Follow-up
          <select value={flag} onChange={(e) => setFlag(e.target.value)} className="border-0 bg-transparent text-text text-[13px] font-semibold"><option value="">Any</option><option value="overdue">Overdue</option><option value="stalled">Stalled</option></select>
          <ClearButton show={flag} onClear={() => setFlag('')} what="follow-up" />
        </label>
      </div>

      {!board && <div className="flex gap-[6px] flex-wrap border-b border-line pb-[10px]" role="tablist" aria-label="Stages">
        {data && [{ key: 'all', short: 'All' }, ...data.stages].map((s) => {
          const on = stage === s.key;
          return (
            <button key={s.key} type="button" role="tab" aria-selected={on} onClick={() => setStage(s.key)}
              className={`cat-tab ${on ? 'is-on' : ''}`}>
              {s.number ? `${s.number}. ` : ''}{s.short}<span className="min-w-[22px] px-[7px] py-[1px] rounded-[6px] bg-surface-subtle text-text-secondary text-[11px]">{countOf(s.key)}</span>
            </button>
          );
        })}
      </div>}

      {error && <Notice type="error">{error}</Notice>}
      {board ? <StageBoard data={data} rows={rows} newsOf={newsOf} onOpen={(id) => navigate(`/applicants/${id}`)} /> : (
      <div ref={listBox} className="flex flex-wrap gap-4 items-start">
        <div onClickCapture={onTableClick} className={`@container/list min-w-0 border border-line rounded-[10px] bg-panel overflow-x-auto ${detail ? 'flex-[1.15_1_500px]' : 'flex-[999_1_640px]'}`}>
          <div className={open ? 'min-w-[440px]' : 'min-w-[620px]'}>
            <div className={`grid ${cols} gap-x-8 px-5 py-3 border-b border-line text-[11px] font-bold tracking-[.08em] uppercase text-muted`}>
              <span>Applicant</span><button type="button" aria-expanded={showBars} title={showBars ? 'Hide the progress bars' : 'Show the progress bars'} onClick={() => setShowBars(!showBars)} className="ui-focus justify-self-start inline-flex items-center gap-[7px] p-0 border-0 bg-transparent [font:inherit] tracking-[.08em] uppercase text-muted cursor-pointer hover:text-text">Stage <FaChevronDown aria-hidden="true" className={`text-[10px] transition-transform duration-150 ${showBars ? 'rotate-180' : ''}`} /></button>{open && <><span className="hidden @min-[580px]/list:block" /><span className="hidden @min-[580px]/list:block" /></>}<span className="whitespace-nowrap">Waiting on</span>{showSales && <span className={open ? 'hidden @min-[700px]/list:block' : ''}>Sales</span>}
            </div>
            {rows.length === 0 ? (query || brand || waiting || flag
                ? <EmptyArt art={query ? 'search' : 'people'} title={query ? 'No *applicants* found' : 'No *applicants* match your filters'} text={query ? 'Check the spelling, or try a code, phone number or email.' : 'Try another brand, stage or follow-up.'} />
                : <EmptyArt art="people" title={stage === 'all' ? 'No *applicants* yet' : 'No *applicants* in this stage'} text={stage === 'all' ? 'Admin creates applicants from endorsed inquiries. They will show up here.' : 'Choose another stage to see the rest.'} />
            ) : <PageTurn paged={paged}>{paged.slice.map((r) => {
              const on = selected?.id === r.id;
              return (
                <button key={r.id} data-sk-open="" type="button" aria-pressed={on} onClick={(e) => onRow(e, r)}
                  className={`w-full text-left grid ${cols} gap-x-8 items-center px-5 py-[14px] border-0 border-b border-line cursor-pointer text-text ${on ? 'bg-surface-strong' : 'bg-transparent hover:bg-hover'}`}
                  style={{ borderLeft: `3px solid ${on ? '#6366f1' : 'transparent'}` }}>
                  <span className={`flex items-center min-w-0 ${open ? 'gap-[10px]' : 'gap-[13px]'}`}>
                    <span aria-hidden="true" data-sk-block="" className={`flex-none grid place-items-center w-[38px] h-[38px] rounded-full text-[15px] transition-colors ${on ? 'bg-primary-soft text-primary-text' : 'bg-surface-strong text-muted'}`}><FaUser /></span>
                    <span className="flex flex-col gap-[2px] min-w-0"><span className="flex items-center min-w-0 text-[15px] font-bold"><NewsDot news={newsOf(r)} /><span className="truncate">{r.name}</span></span><span title={`${r.code} · ${r.brand ?? 'No brand yet'}`} className={`${open ? 'text-[12px]' : 'text-[12.5px]'} text-muted truncate`}>{r.code} · {r.brand ?? 'No brand yet'}</span></span>
                  </span>
                  <span className="flex flex-col gap-[6px] min-w-0 max-w-[270px]">
                    <span className={`flex items-baseline gap-x-2 ${open ? '@min-[580px]/list:flex-col' : ''}`}><span className="text-[13px] font-semibold text-text-secondary truncate">{r.stage_number ? `${r.stage_number}. ` : ''}{r.stage_short}</span>{r.flag && <span className={`flex-none text-[12px] font-semibold ${FLAG[r.flag]}`}>{r.flag}</span>}</span>
                    {showBars && <span className="ui-fade"><StageBar index={r.stage_index} height={4} /></span>}
                    <span title={stageDays(r)} className={`text-[12px] text-muted tabular-nums ${open ? '@min-[580px]/list:hidden' : ''}`}>{open ? <><span className="block">{days(r.days_in_stage)} in stage</span>{r.days_as_applicant != null && <span className="block">{days(r.days_as_applicant)} as applicant</span>}</> : stageDays(r)}</span>
                  </span>
                  {open && <><Days n={r.days_in_stage} label="In stage" /><Days n={r.days_as_applicant} label="As applicant" /></>}
                  <span><WaitingChip who={r.waiting_on} size="text-[14px]" /></span>
                  {showSales && <span className={`text-[13.5px] text-muted ${open ? 'hidden @min-[700px]/list:block' : ''}`}>{r.sales ?? 'Unassigned'}</span>}
                </button>
              );
            })}</PageTurn>}
          </div>
          <Pager paged={paged} label="applicants" marks={newsPages(rows, newsOf)} />
        </div>

        {detail && <ApplicantPanel key={detail.id} row={detail} closing={closing} role={role} onClose={() => setPicked(null)} onChanged={(m) => { setToast(m); remote.reload({ silent: true }); }} />}
      </div>
      )}

      </SkeletonShape>

      <div className="flex flex-wrap gap-[14px] items-center px-4 py-3 border border-dashed border-line-strong rounded-[8px] text-[12px] text-muted">
        <b className="text-text">Button colors</b>
        {[['#6366f1', 'Primary: submit, save, next'], ['#22c55e', 'Approve / verify'], ['#fbbf24', 'Return for correction'], ['#f87171', 'Reject / delete']].map(([c, t]) => (
          <span key={t} className="inline-flex items-center gap-[6px]"><span className="w-[14px] h-[14px] rounded-[4px]" style={{ background: c }} />{t}</span>
        ))}
        <span className="inline-flex items-center gap-[6px]"><span className="w-[14px] h-[14px] rounded-[4px] border border-line-strong" />Cancel / secondary</span>
      </div>
    </div>
  );
}

/** A number of days with its name under it (the narrower table, beside the details). */
const Days = ({ n, label }) => <span className="hidden @min-[580px]/list:flex flex-col gap-[2px]"><span className="text-[13px] font-bold tabular-nums whitespace-nowrap">{n == null ? '—' : days(n)}</span><span className="text-[11.5px] text-muted whitespace-nowrap">{label}</span></span>;

// Stage board (canvas "Applicants — stage board"): one column per stage 2–7. Cards are read-only
// and open the record; a card moves only when Admin verifies its stage.
const WHO_CHIP = { Admin: WHO_STYLE.Admin, Sales: WHO_STYLE.Sales, Marketing: WHO_STYLE.Marketing, Applicant: WHO_STYLE.Applicant };

function StageBoard({ data, rows, newsOf, onOpen }) {
  const cols = (data?.stages ?? []).filter((s) => s.key !== 'active');
  return (
    <div className="overflow-x-auto pb-[6px]">
      <div className="grid gap-3 min-w-[1340px]" style={{ gridTemplateColumns: `repeat(${cols.length || 6}, minmax(220px, 1fr))` }}>
        {cols.map((col) => {
          const cards = rows.filter((r) => r.stage === col.key);
          return (
            <section key={col.key} aria-label={col.label} className="flex flex-col gap-[10px] p-3 border border-line rounded-[8px] bg-surface-subtle min-h-[220px]">
              <div className="flex justify-between items-center gap-2">
                <span className="text-[13px] font-extrabold text-text">{col.number}. {col.label}</span>
                <span className="px-2 py-[1px] rounded-[6px] bg-surface-strong text-text-secondary text-[11.5px] font-bold">{cards.length}</span>
              </div>
              <span className="text-[11.5px] text-muted">{GOALS[col.key]}</span>
              {cards.length === 0 && <span className="text-[12px] text-muted italic py-2">No applicants in this stage.</span>}
              {cards.map((c) => {
                const edge = c.flag === 'Stalled' ? '#ef4444' : c.flag ? '#d97706' : c.waiting_on === 'Admin' ? '#6366f1' : 'var(--border)';
                return (
                  <button key={c.id} data-sk-open="" type="button" onClick={() => onOpen(c.id)}
                    className="text-left flex flex-col gap-[6px] p-[11px_12px] rounded-[6px] border border-line bg-panel cursor-pointer hover:bg-hover text-text"
                    style={{ borderLeft: `3px solid ${edge}` }}>
                    <span className="flex justify-between gap-[6px]"><span className="text-[13.5px] font-bold"><NewsDot news={newsOf(c)} />{c.name}</span><span className="text-[11px] text-muted whitespace-nowrap" title={stageDays(c)}>{c.days_in_stage} d</span></span>
                    <span className="text-[11.5px] text-muted">{c.brand ?? 'No brand yet'} · {c.sales ?? 'Unassigned'}</span>
                    <span className="text-[12px] text-text">{c.next_action}</span>
                    <span className="flex gap-[6px] flex-wrap">
                      {c.waiting_on && <span className={`text-[11px] font-extrabold ${WHO_CHIP[c.waiting_on] ?? WHO_CHIP.Applicant}`}>{c.waiting_on}</span>}
                      {c.submission?.state === 'returned' && <span className="px-2 py-[2px] rounded-[6px] text-[10.5px] font-extrabold bg-[rgba(251,191,36,.14)] text-[#d97706]">RETURNED</span>}
                      {c.flag && <span className={`px-2 py-[2px] rounded-[6px] text-[10.5px] font-extrabold bg-[rgba(248,113,113,.14)] ${c.flag === 'Stalled' ? 'text-[#ef4444]' : 'text-[#d97706]'}`}>{c.flag.toUpperCase()}</span>}
                    </span>
                  </button>
                );
              })}
            </section>
          );
        })}
      </div>
    </div>
  );
}

