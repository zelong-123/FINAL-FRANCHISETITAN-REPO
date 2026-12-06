// Applicant monitoring (redesign): queue cards, stage tabs, one row per applicant with its stage,
// next action, who it waits on and how long; a side panel with the tracker and the current stage.
// Canvas: "Applicants — list + side panel". Older records stay readable at /applicants/older.
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import SectionTabs from '../components/redesign/SectionTabs';
import { api } from '../lib/api';
import useRemote from '../lib/useRemote';
import { useAuth } from '../context/AuthContext';
import { LoadingState, Notice } from '../components/ApiUi';
import { Button, MetricCard, useDebounced, Pager, StageBar, WaitingChip, WHO_STYLE, usePaged, PANEL_STICKY, usePanelInView } from '../components/redesign/ui';
import { FaCalendarDay, FaCircleCheck, FaCircleExclamation, FaRegCircle, FaTriangleExclamation, FaUserClock } from 'react-icons/fa6';

const FLAG = { Overdue: 'text-[#d97706]', Stalled: 'text-[#ef4444]' };

export default function PipelineApplicants() {
  const { role } = useAuth();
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
  const searchQuery = useDebounced(query.trim());
  const [brand, setBrand] = useState('');
  const [waiting, setWaiting] = useState('');
  const [flag, setFlag] = useState('');
  const [picked, setPicked] = useState(null);
  const { data, loading, error } = useRemote(() => api.get('/pipeline/applicants', { stage, q: searchQuery || undefined, brand: brand || undefined, waiting: waiting || undefined, flag: flag || undefined }).then((r) => r.data),
    [stage, searchQuery, brand, waiting, flag]);
  const rows = data?.rows ?? [];
  const brands = useMemo(() => [...new Map(rows.filter((r) => r.brand_id).map((r) => [r.brand_id, r.brand])).entries()], [rows]);
  // The side panel stays hidden until a row is picked; Esc or × hides it again.
  const paged = usePaged(rows, `${stage}|${query}|${brand}|${waiting}|${flag}`);
  const selected = rows.find((r) => r.id === picked) ?? null;
  useEffect(() => { const onKey = (e) => { if (e.key === 'Escape') setPicked(null); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, []);
  const q = data?.queues;
  // Sales only sees their own applicants: no Sales column. Next action shows in the side panel.
  const showSales = role !== 'sales';
  const cols = showSales ? 'grid-cols-[minmax(0,2.2fr)_minmax(0,.8fr)_minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1.2fr)]' : 'grid-cols-[minmax(0,2.4fr)_minmax(0,.9fr)_minmax(0,1.6fr)_minmax(0,1.1fr)]';
  const setStage = (s) => setParams(s === 'all' ? {} : { stage: s });
  const setView = (v) => { setPicked(null); setParams(v === 'board' ? { view: 'board' } : {}); };

  const queues = q ? [
    { icon: FaUserClock, label: `Waiting on me (${q.me})`, count: q.waiting_on_me, hint: q.me === 'Admin' ? 'Stages to review, branches to create' : 'Stages to fill in and submit', color: '#6366f1', on: waiting === q.me, pick: () => setWaiting(waiting === q.me ? '' : q.me) },
    { icon: FaTriangleExclamation, label: 'Overdue', count: q.overdue, hint: `${data.thresholds.overdue_days}+ days without a Sales update`, color: '#d97706', on: flag === 'overdue', pick: () => setFlag(flag === 'overdue' ? '' : 'overdue') },
    { icon: FaCircleExclamation, label: 'Stalled', count: q.stalled, hint: `${data.thresholds.stalled_days}+ days: needs Admin`, color: '#ef4444', on: flag === 'stalled', pick: () => setFlag(flag === 'stalled' ? '' : 'stalled') },
    { icon: FaCalendarDay, label: 'Sessions today', count: q.sessions_today, hint: q.sessions_list || 'None booked today', color: '#0ea5e9', on: false, pick: () => navigate('/activities') },
  ] : [];

  return (
    <div className="page-container w-full max-w-[1680px] mx-auto box-border px-[clamp(6px,0.7vw,12px)] pt-[4px] pb-[24px] flex flex-col gap-[18px]">
      <div className="flex flex-col gap-[6px]">
        <h1 className="m-0 text-[26px] leading-tight font-extrabold text-text uppercase tracking-[.02em]">{board ? 'Stage board' : 'Applicant monitoring'}</h1>
        <SectionTabs set="applicants" />
      </div>

      <section aria-label="Applicant summary" className="flex flex-wrap items-center gap-[10px]">
        {queues.map((x) => <MetricCard quiet key={x.label} icon={x.icon} label={x.label} count={x.count} color={x.color} hint={x.hint} on={x.on} onClick={x.pick} />)}
        <div className="ml-auto inline-flex p-[2px] rounded-[6px] border border-line bg-panel" role="group" aria-label="Layout">
          {[['list', 'List'], ['board', 'Board']].map(([k, l]) => {
            const on = (k === 'board') === board;
            return <button key={k} type="button" aria-pressed={on} onClick={() => setView(k)} className={`min-h-[28px] px-3 rounded-[5px] border-0 text-[12px] font-semibold cursor-pointer ${on ? 'bg-surface-strong text-text' : 'bg-transparent text-muted hover:text-text'}`}>{l}</button>;
          })}
        </div>
      </section>

      {!board && <div className="flex gap-[6px] flex-wrap border-b border-line pb-[10px]" role="tablist" aria-label="Stages">
        {[{ key: 'all', short: 'All' }, ...(data?.stages ?? [])].map((s) => {
          const on = stage === s.key;
          return (
            <button key={s.key} type="button" role="tab" aria-selected={on} onClick={() => setStage(s.key)}
              className={`min-h-[36px] px-3 rounded-[6px] border text-[12.5px] font-semibold cursor-pointer inline-flex items-center gap-2 ${on ? 'border-[#6366f1] bg-surface-strong text-text' : 'border-line text-muted bg-transparent'}`}>
              {s.number ? `${s.number}. ` : ''}{s.short}<span className="min-w-[22px] px-[7px] py-[1px] rounded-[6px] bg-surface-subtle text-text-secondary text-[11px]">{data?.counts?.[s.key] ?? 0}</span>
            </button>
          );
        })}
      </div>}

      <div className="flex flex-wrap gap-2">
        <label className="flex-[1_1_260px] flex items-center gap-2 min-h-[40px] px-3 border border-input-line rounded-[6px] bg-input-bg text-muted text-[13px]">Search
          <input aria-label="Search applicants" placeholder="Name, code, phone, email" value={query} onChange={(e) => setQuery(e.target.value)} className="flex-1 min-w-0 border-0 bg-transparent text-text text-[14px] outline-none" />
        </label>
        <label className="flex items-center gap-[6px] min-h-[40px] px-3 border border-input-line rounded-[6px] bg-input-bg text-muted text-[12.5px]">Brand
          <select value={brand} onChange={(e) => setBrand(e.target.value)} className="border-0 bg-transparent text-text text-[13px] font-semibold"><option value="">All brands</option>{brands.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
        </label>
        <label className="flex items-center gap-[6px] min-h-[40px] px-3 border border-input-line rounded-[6px] bg-input-bg text-muted text-[12.5px]">Waiting on
          <select value={waiting} onChange={(e) => setWaiting(e.target.value)} className="border-0 bg-transparent text-text text-[13px] font-semibold"><option value="">Anyone</option><option>Admin</option><option>Sales</option><option>Applicant</option></select>
        </label>
        <label className="flex items-center gap-[6px] min-h-[40px] px-3 border border-input-line rounded-[6px] bg-input-bg text-muted text-[12.5px]">Follow-up
          <select value={flag} onChange={(e) => setFlag(e.target.value)} className="border-0 bg-transparent text-text text-[13px] font-semibold"><option value="">Any</option><option value="overdue">Overdue</option><option value="stalled">Stalled</option></select>
        </label>
      </div>

      {error && <Notice type="error">{error}</Notice>}
      {board ? <StageBoard data={data} rows={rows} loading={loading} onOpen={(id) => navigate(`/applicants/${id}`)} /> : (
      <div className="flex flex-wrap gap-4 items-start">
        <div className="flex-[999_1_640px] min-w-0 border border-line rounded-[8px] bg-panel overflow-x-auto">
          <div className="min-w-[620px]">
            <div className={`grid ${cols} gap-x-8 px-5 py-3 border-b border-line text-[11px] font-bold tracking-[.08em] uppercase text-muted`}>
              <span>Applicant</span><span>Days</span><span>Stage</span><span>Waiting on</span>{showSales && <span>Sales</span>}
            </div>
            {loading && !data ? <LoadingState label="Loading applicants…" /> : rows.length === 0 ? (
              <div className="p-6 text-[14px] text-muted">No applicants here. New applicants appear when Admin creates them from endorsed inquiries.</div>
            ) : paged.slice.map((r) => {
              const on = selected?.id === r.id;
              return (
                <button key={r.id} type="button" aria-pressed={on} onClick={() => setPicked(on ? null : r.id)} onDoubleClick={() => navigate(`/applicants/${r.id}`)}
                  className={`w-full text-left grid ${cols} gap-x-8 items-center px-5 py-[14px] border-0 border-b border-line cursor-pointer text-text ${on ? 'bg-surface-strong' : 'bg-transparent hover:bg-hover'}`}
                  style={{ borderLeft: `3px solid ${on ? '#6366f1' : 'transparent'}` }}>
                  <span className="flex flex-col gap-[2px] min-w-0"><span className="text-[14px] font-bold truncate">{r.name}</span><span className="text-[11.5px] text-muted">{r.code} · {r.brand ?? 'No brand yet'}</span></span>
                  <span className="flex flex-col gap-[2px]"><span className="text-[13.5px] text-text"><b className="font-bold">{r.days_in_stage}</b><span className="font-normal text-muted"> d</span></span>{r.flag && <span className={`text-[10px] font-semibold tracking-[.04em] uppercase ${FLAG[r.flag]}`}>{r.flag}</span>}</span>
                  <span className="flex flex-col gap-[5px] max-w-[190px]"><span className="text-[12px] font-semibold text-text-secondary">{r.stage_number ? `${r.stage_number}. ` : ''}{r.stage_short}</span><StageBar index={r.stage_index} height={4} /></span>
                  <span><WaitingChip who={r.waiting_on} /></span>
                  {showSales && <span className="text-[12.5px] text-muted">{r.sales ?? 'Unassigned'}</span>}
                </button>
              );
            })}
          </div>
          <Pager paged={paged} label="applicants" />
        </div>

        {selected && <SidePanel key={selected.id} row={selected} role={role} onClose={() => setPicked(null)} onOpen={() => navigate(`/applicants/${selected.id}`)} />}
      </div>
      )}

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

// Stage board (canvas "Applicants — stage board"): one column per stage 2–7. Cards are read-only
// and open the record; a card moves only when Admin verifies its stage.
const GOALS = {
  orientation: 'Attend, taste, choose a brand',
  loi_site: 'Signed LOI, site details and photos',
  application: 'E-signed form, valid ID, agreement',
  payment: 'Every required payment verified',
  training: 'Kiosk set up, crew trained',
  activation: 'Branch created, invite accepted',
};
const WHO_CHIP = { Admin: WHO_STYLE.Admin, Sales: WHO_STYLE.Sales, Marketing: WHO_STYLE.Marketing, Applicant: WHO_STYLE.Applicant };

function StageBoard({ data, rows, loading, onOpen }) {
  if (loading && !data) return <LoadingState label="Loading the stage board…" />;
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
                  <button key={c.id} type="button" onClick={() => onOpen(c.id)}
                    className="text-left flex flex-col gap-[6px] p-[11px_12px] rounded-[6px] border border-line bg-panel cursor-pointer hover:bg-hover text-text"
                    style={{ borderLeft: `3px solid ${edge}` }}>
                    <span className="flex justify-between gap-[6px]"><span className="text-[13.5px] font-bold">{c.name}</span><span className="text-[11px] text-muted whitespace-nowrap">{c.days_in_stage} d</span></span>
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

function SidePanel({ row, role, onOpen, onClose }) {
  const panelRef = usePanelInView(row.id);
  const navigate = useNavigate();
  const done = row.checklist.filter((i) => i.done).length;
  const total = 7;
  const at = row.stage_index + 1; // 1. Inquiry is always done: Orientation is the 2nd of 7 segments
  const primary = role === 'admin' && row.waiting_on === 'Admin' ? 'Open to review' : 'Open stage page';
  return (
    <aside ref={panelRef} aria-label="Applicant detail" className={`flex-[1_1_340px] max-w-[420px] min-w-0 border border-line rounded-[8px] bg-panel flex flex-col animate-[panel-in_.22s_ease-out] ${PANEL_STICKY}`}>
      <div className="p-[20px_22px] border-b border-line flex justify-between items-start gap-3">
        <div className="flex flex-col gap-[6px] min-w-0">
          <span className="flex flex-wrap items-center gap-[10px]">
            <span className="text-[19px] font-extrabold text-text">{row.name}</span>
            {row.flag && <span className={`px-[10px] py-[3px] rounded-[6px] text-[12px] font-bold ${row.flag === 'Stalled' ? 'bg-[rgba(239,68,68,.14)] text-[#f87171]' : 'bg-[rgba(239,68,68,.12)] text-[#fca5a5]'}`}>{row.flag}</span>}
          </span>
          <span className="font-mono text-[12.5px] text-muted tracking-[.03em]">{row.code} · {row.brand ?? 'No brand'}</span>
        </div>
        <button type="button" aria-label="Close details" title="Close (Esc)" onClick={onClose} className="flex-none w-[32px] h-[32px] rounded-[6px] border-0 bg-transparent text-muted text-[20px] leading-none cursor-pointer hover:text-text hover:bg-hover">×</button>
      </div>
      <div className="p-[18px_22px] flex flex-col gap-4">
        <div className="flex flex-col gap-[10px]">
          <span className="flex justify-between items-baseline gap-2">
            <b className="text-[14.5px] text-text">{row.stage_number ? `Stage ${row.stage_number} of ${total} · ` : ''}{row.stage_short}</b>
            <span className="text-[12px] font-semibold text-muted">{row.days_in_stage}d in stage</span>
          </span>
          <span className="grid grid-cols-7 gap-[6px]" aria-label={`Stage ${Math.min(at + 1, total)} of ${total}`}>
            {Array.from({ length: total }, (_, i) => <span key={i} className="h-[6px] rounded-full" style={{ background: i < at ? '#34d399' : i === at ? '#6366f1' : 'var(--border)' }} />)}
          </span>
        </div>
        {row.checklist.length > 0 && (
          <div className="flex flex-col gap-[10px]">
            <span className="flex justify-between items-baseline gap-2"><span className="text-[11.5px] font-extrabold tracking-[.06em] uppercase text-muted">Current checklist</span><span className="text-[12px] font-semibold text-muted">{done} of {row.checklist.length} ready</span></span>
            <ul className="m-0 p-0 list-none border border-line rounded-[8px] divide-y divide-line">
              {row.checklist.map((c) => {
                const Icon = c.done ? FaCircleCheck : FaRegCircle;
                const text = c.brief ?? c.detail;
                return (
                  <li key={c.key} className="flex items-center gap-[12px] p-[12px_14px]">
                    <Icon aria-hidden="true" className={`flex-none text-[16px] ${c.done ? 'text-[#22c55e]' : 'text-muted'}`} />
                    <span className="flex flex-col gap-[2px] min-w-0"><span className="text-[13.5px] font-bold text-text">{c.title ?? c.label}</span>{text && <span title={c.detail} className="text-[12.5px] text-muted truncate">{text}</span>}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        {row.next_action && (
          <div className="flex flex-col gap-[4px] p-[12px_14px] rounded-[6px] border border-line bg-surface-subtle">
            <span className="flex justify-between items-baseline gap-2"><span className="text-[11.5px] font-extrabold tracking-[.06em] uppercase text-muted">Next action</span>{row.waiting_on && <WaitingChip who={row.waiting_on} />}</span>
            <span className="text-[13.5px] text-text">{row.next_action}</span>
          </div>
        )}
        {row.submission?.state === 'returned' && <span className="text-[12.5px] font-semibold text-[#fbbf24]">Returned by Admin: {row.submission.remarks}</span>}
        <div className="flex flex-col gap-2">
          <Button variant="primary" className="w-full" onClick={onOpen}>{primary}</Button>
          <Button variant="outline" className="w-full" onClick={() => navigate(`/applicants/${row.id}/detail`)}>Open full record</Button>
        </div>
      </div>
    </aside>
  );
}

