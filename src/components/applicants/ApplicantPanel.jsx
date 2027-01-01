// The details of the applicant picked in Applicant monitoring: who it is, the seven stages as tabs (each
// with its checklist), what happens next, and the profile, notes and history from the record.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { FaCheck, FaCircleCheck, FaRegCircle, FaXmark } from 'react-icons/fa6';
import { api } from '../../lib/api';
import { Button, PANEL_STICKY, WaitingChip, fmtDate, usePanelInView, usePanelSlide } from '../redesign/ui';
import ProfileIcon from '../ProfileIcon';
import ContactLog, { CHANNEL_LABEL, OUTCOME_LABEL } from '../redesign/ContactLog';
import { eventText } from '../redesign/HistoryCard';
import { sourceLabel } from '../inquiries/constants';
import { FLAG, GOALS, STEPS, days, stageItems } from './stages';

const ACTION = 'min-w-[108px] min-h-[32px]! px-[14px]! rounded-[5px]! text-[11px]! font-bold! uppercase tracking-[.03em]';
const Bar = ({ w = '60%', className = 'h-[13px]' }) => <span aria-label="Loading" className={`ui-skeleton block ${className}`} style={{ width: w }} />;
const Heading = ({ children, side }) => <div className="flex justify-between items-center gap-2 min-h-[28px]"><h3 className="m-0 text-[13.5px] font-semibold text-text">{children}</h3>{side}</div>;

export default function ApplicantPanel({ row, role, closing, onChanged, onClose }) {
  const panel = usePanelInView(row.id);
  const { box, slide } = usePanelSlide(closing);
  const navigate = useNavigate();
  // The row has the current stage already; the other stages, the profile, the notes and the history come from the record.
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    setFailed(false);
    return api.get(`/pipeline/applicants/${row.id}`).then((r) => setData(r.data)).catch(() => setFailed(true));
  }, [row.id]);
  useEffect(() => { load(); }, [load, row]); // again when the list brings a newer row
  const active = row.stage === 'active';
  const currentKey = active ? 'activation' : row.stage;
  const [tab, setTab] = useState(currentKey);
  // The stage moved on while the panel is open: follow it, unless another stage is being read.
  const [followed, setFollowed] = useState(currentKey);
  if (followed !== currentKey) { if (tab === followed) setTab(currentKey); setFollowed(currentKey); }
  const at = active ? STEPS.length : STEPS.findIndex((s) => s.key === row.stage);
  const stateOf = (i) => (i < at ? 'done' : i === at ? 'current' : 'locked');
  const [noting, setNoting] = useState(false);

  // The picked tab is always in view (seven of them can be wider than a phone), and its content starts at the top.
  const tabs = useRef(null);
  const body = useRef(null);
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0;
    const list = tabs.current; const el = list?.querySelector('[aria-selected="true"]');
    if (el) list.scrollLeft = el.offsetLeft - (list.clientWidth - el.offsetWidth) / 2;
  }, [tab]);
  const onTabKey = (e) => {
    const i = STEPS.findIndex((s) => s.key === tab);
    const to = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: STEPS.length - 1 }[e.key];
    if (to === undefined || !STEPS[to]) return;
    e.preventDefault(); setTab(STEPS[to].key);
    tabs.current.querySelectorAll('[role="tab"]')[to].focus();
  };

  const canReview = role === 'admin' && row.waiting_on === 'Admin';
  const primary = canReview && tab === row.stage ? 'Open to review' : 'Open page';
  const facts = [
    ['In stage', days(row.days_in_stage)],
    ...(row.days_as_applicant == null ? [] : [['As applicant', days(row.days_as_applicant)]]),
    ['Mobile', row.phone || '—'],
    ['Applicant since', data ? fmtDate(data.applicant.created_at) : failed ? '—' : <Bar key="b" w="84px" className="h-[13px] my-[3px]" />],
  ];
  const inquiry = data?.inquiry;
  const profile = data && [
    ['Email', data.applicant.email], ['Current residence', data.applicant.residence], ['Preferred location', data.applicant.preferred],
    ['Inquiry source', inquiry && `${sourceLabel(inquiry.source)} · ${inquiry.submitted_via === 'form' ? 'Inquiry form' : 'Added by staff'}`],
  ].filter(([, v]) => v);
  const again = <span className="text-[13px] text-muted">Could not be loaded. <button type="button" onClick={load} className="ui-focus p-0 border-0 bg-transparent text-[13px] font-semibold text-primary-text cursor-pointer hover:underline">Try again</button></span>;
  const waitingBars = <span className="flex flex-col gap-[12px]"><Bar w="70%" /><Bar w="50%" /><Bar w="62%" /></span>;

  return (
    <aside ref={box} aria-label="Applicant detail" inert={closing} className={`flex-[1_1_480px] max-w-[780px] min-w-0 border border-line rounded-[10px] bg-panel lg:relative lg:self-stretch lg:min-h-[min(640px,calc(100vh-var(--header-height,72px)-24px))] ${slide}`}>
      {/* The box is as long as the table; what is in it stays in view while the page scrolls. */}
      <div className="lg:absolute lg:inset-0">
      <div ref={panel} className={`flex flex-col rounded-[9px] lg:h-full ${PANEL_STICKY} lg:overflow-hidden!`}>
      <header className="flex-none relative isolate overflow-hidden p-[18px_20px_16px] flex items-center gap-[16px]">
        <svg aria-hidden="true" viewBox="0 0 640 150" preserveAspectRatio="none" className="absolute inset-0 -z-10 w-full h-full text-primary">
          <path d="M250 0c40 60 130 30 190 74s120 60 200 40V0z" fill="currentColor" fillOpacity=".09" /><path d="M400 0c30 40 90 26 130 54s70 30 110 24V0z" fill="currentColor" fillOpacity=".12" />
        </svg>
        <ProfileIcon size={78} />
        <div className="flex-1 min-w-0 flex flex-col gap-[12px]">
          <div>
            <div className="flex flex-wrap items-baseline gap-x-[10px] pr-[30px]">
              <h2 className="m-0 text-[20px] leading-tight font-extrabold text-text break-words">{row.name}</h2>
              {row.flag && <span className={`text-[13px] font-bold ${FLAG[row.flag] ?? 'text-muted'}`}>{row.flag}</span>}
              {active && <span className="text-[13px] font-bold text-[#22c55e]">Active franchisee</span>}
            </div>
            <div className="mt-[2px] text-[12.5px] text-text-secondary">{row.code} · {row.brand ?? 'No brand yet'} · Handled by {row.sales ?? 'nobody yet'}</div>
          </div>
          {/* A thin line between the facts; the one before the first fact of a row falls outside the box. */}
          <div className="overflow-hidden"><dl className="m-0 -ml-[11px] flex flex-wrap gap-y-[8px]">
            {facts.map(([k, v]) => <div key={k} className="flex flex-col-reverse px-[10px] border-l border-line-strong"><dt className="text-[11.5px] text-text-secondary">{k}</dt><dd className="m-0 text-[13px] font-bold text-text tabular-nums">{v}</dd></div>)}
          </dl></div>
        </div>
        <button type="button" aria-label="Close details" title="Close (Esc)" onClick={onClose} className="ui-focus absolute top-[12px] right-[12px] grid place-items-center w-[32px] h-[32px] rounded-[8px] border-0 bg-transparent text-muted text-[15px] cursor-pointer transition-colors hover:text-text hover:bg-hover"><FaXmark aria-hidden="true" /></button>
      </header>

      <div ref={tabs} role="tablist" aria-label="Stages of this applicant" onKeyDown={onTabKey} className="ui-scroll flex-none relative flex overflow-x-auto px-[8px] border-b border-line">
        {STEPS.map((s, i) => {
          const state = stateOf(i); const on = tab === s.key;
          return (
            <button key={s.key} type="button" role="tab" id={`stage-tab-${s.key}`} aria-controls="stage-panel" aria-selected={on} tabIndex={on ? 0 : -1} onClick={() => setTab(s.key)}
              title={state === 'done' ? 'Done' : state === 'current' ? 'Current stage' : 'Unlocks after the stage before it is approved'}
              className={`ui-focus flex-[1_0_66px] min-h-[62px] px-[3px] py-[8px] flex flex-col items-center justify-center gap-[5px] border-0 border-b-2 bg-transparent text-[12px] font-semibold whitespace-nowrap cursor-pointer transition-colors ${on ? 'border-b-primary text-text' : 'border-b-transparent text-muted hover:text-text'}`}>
              <span aria-hidden="true" className={`grid place-items-center w-[23px] h-[23px] rounded-full text-[11.5px] font-bold ${state === 'done' ? 'bg-[rgba(34,197,94,.16)] text-[#22c55e]' : state === 'current' ? 'bg-primary text-white' : 'bg-surface-strong text-muted'}`}>{state === 'done' ? <FaCheck /> : s.number}</span>
              {s.short}
            </button>
          );
        })}
      </div>

      <div ref={body} role="tabpanel" id="stage-panel" aria-labelledby={`stage-tab-${tab}`} className="ui-scroll flex-1 min-h-0 lg:overflow-y-auto p-[16px_20px_20px] flex flex-col gap-[16px]">
        <StageTab key={tab} step={STEPS.find((s) => s.key === tab)} state={stateOf(STEPS.findIndex((s) => s.key === tab))} row={row} data={data} failed={failed} again={again} />

        <div className="flex-none flex flex-wrap justify-end gap-[12px]">
          <Button variant="outline" className={ACTION} title="Open the full record" onClick={() => navigate(`/applicants/${row.id}/detail`, { state: { fromList: true } })}>Open record</Button>
          <Button variant="primary" className={ACTION} title="Open the page of this stage" onClick={() => navigate(`/applicants/${row.id}`, { state: { stage: tab } })}>{primary}</Button>
        </div>

        <div className="flex-none grid grid-cols-[repeat(auto-fit,minmax(210px,1fr))] gap-x-[24px] gap-y-[18px] pt-[14px] border-t border-line">
          <section className="flex flex-col gap-[10px] min-w-0">
            <Heading>Applicant profile</Heading>
            {profile ? profile.map(([k, v]) => <div key={k}><div className="text-[12px] text-muted">{k}</div><div className="text-[13px] text-text break-words">{v}</div></div>) : failed ? again : waitingBars}
          </section>
          <div className="flex flex-col gap-[18px] min-w-0">
            <section className="flex flex-col gap-[8px]">
              <Heading side={role === 'sales' && data && !data.closed && <button type="button" aria-expanded={noting} onClick={() => setNoting(!noting)} className="ui-focus min-h-[28px] px-[10px] rounded-[6px] border border-line bg-transparent text-text text-[12px] font-semibold cursor-pointer transition-colors hover:bg-hover">{noting ? 'Cancel' : 'Log note'}</button>}>Notes</Heading>
              {noting && <div className="ui-fade p-[12px] rounded-[8px] border border-line bg-surface-subtle"><ContactLog path={`/applicants/${row.id}/follow-ups`} onSaved={() => { setNoting(false); load(); onChanged('Note logged.'); }} /></div>}
              {data ? (data.follow_ups.length ? data.follow_ups.slice(0, 2).map((f) => (
                <div key={f.id}><div className="flex justify-between gap-2 text-[12.5px]"><span className="text-text">{CHANNEL_LABEL[f.channel] ?? f.channel} · {OUTCOME_LABEL[f.outcome] ?? f.outcome}</span><span className="flex-none text-[12px] text-muted">{fmtDate(f.contacted_at)}</span></div>{f.notes && <div className="text-[12.5px] text-muted">{f.notes}</div>}</div>
              )) : !noting && <span className="text-[13px] text-muted">No notes yet.</span>) : failed ? again : <Bar w="55%" />}
            </section>
            <section className="flex flex-col gap-[8px]">
              <Heading side={data?.history.length > 3 && <span className="text-[12px] text-muted">Latest 3 of {data.history.length}</span>}>History</Heading>
              {data ? (data.history.length ? data.history.slice(0, 3).map((h, i) => (
                <div key={h.id} className="flex gap-[11px]"><span aria-hidden="true" className={`flex-none w-[8px] h-[8px] mt-[5px] rounded-full ${i ? 'bg-line-strong' : 'bg-[#22c55e]'}`} /><div className="min-w-0"><div className="text-[13px] text-text">{eventText(h)}</div><div className="text-[12px] text-muted">{fmtDate(h.at)}{h.by ? ` · ${h.by}` : ''}</div></div></div>
              )) : <span className="text-[13px] text-muted">No history yet.</span>) : failed ? again : waitingBars}
            </section>
          </div>
        </div>
      </div>
      </div>
      </div>
    </aside>
  );
}

/** One stage: what it is for, what happens next (the current one), and its checklist. */
function StageTab({ step, state, row, data, failed, again }) {
  const current = state === 'current';
  const stage = data?.stages.find((s) => s.key === step.key);
  const sub = current ? row.submission : stage?.submission;
  const [label, tone] = state === 'done' ? ['Done', 'text-[#22c55e]'] : state === 'locked' ? ['Not started', 'text-muted']
    : sub?.state === 'submitted' ? ['In review', 'text-[#fbbf24]'] : sub?.state === 'returned' ? ['Returned', 'text-[#fbbf24]'] : ['In progress', 'text-primary-text'];
  const items = current ? row.checklist : stageItems(stage);
  const ready = items?.filter((i) => i.done).length;
  const inquiry = data?.inquiry;
  const lead = step.key === 'inquiry' && (inquiry ? [
    ['Lead code', inquiry.lead_code], ['Source', sourceLabel(inquiry.source)], ['Inquired on', fmtDate(inquiry.inquiry_date ?? inquiry.created_at)], ['Brand of interest', inquiry.brand],
    ['Budget', inquiry.budget_range], ['Endorsed to', inquiry.endorsed_to], ['Message', inquiry.message],
  ].filter(([, v]) => v) : []);
  const loading = !data && !failed;
  return (
    <div className="ui-fade flex-none flex flex-col gap-[14px]">
      <div className="flex justify-between items-start gap-3">
        <div><b className="text-[14.5px] text-text">Stage {step.number} of 7 · {step.label}</b><div className="mt-[1px] text-[12.5px] text-muted">{GOALS[step.key]}</div></div>
        <span className="flex-none text-right"><span className={`block text-[13px] font-bold ${tone}`}>{label}</span>{state === 'done' && sub?.reviewed_at && !sub.older_record && <span className="block text-[11.5px] text-muted">Approved {fmtDate(sub.reviewed_at)}</span>}</span>
      </div>

      {current && row.next_action && (
        <div className="flex justify-between gap-4 p-[11px_14px] rounded-[8px] bg-primary-soft">
          <div className="min-w-0"><div className="text-[12px] text-text-secondary">Next action</div><div className="text-[13.5px] font-semibold text-text">{row.next_action}</div></div>
          {row.waiting_on && <div className="flex-none text-right"><div className="text-[12px] text-text-secondary">Waiting on</div><WaitingChip who={row.waiting_on} size="text-[13.5px]" /></div>}
        </div>
      )}
      {current && sub?.state === 'returned' && <span className="text-[12.5px] font-semibold text-[#fbbf24]">Returned by Admin: {sub.remarks}</span>}

      {lead ? (
        loading ? <span className="flex flex-col gap-[12px]"><Bar w="80%" /><Bar w="65%" /><Bar w="72%" /></span> : failed && !data ? again
          : lead.length ? <ul className="m-0 p-0 list-none border border-line rounded-[8px] divide-y divide-line">{lead.map(([k, v]) => <li key={k} className="flex justify-between gap-4 p-[10px_14px] text-[13px]"><span className="flex-none text-muted">{k}</span><span className="min-w-0 text-right text-text break-words">{v}</span></li>)}</ul>
            : <span className="text-[13px] text-muted">No inquiry on file: this older record was added directly as an applicant.</span>
      ) : (items?.length || loading || failed) ? (
        <div className="flex flex-col gap-[8px]">
          <div className="flex justify-between items-baseline gap-2 text-[13px]"><span className="font-semibold text-text">{state === 'locked' ? 'What this stage will need' : 'Checklist'}</span>{items && state !== 'locked' && <span className="text-[12px] text-muted">{ready} of {items.length} ready</span>}</div>
          {!items ? (failed ? again : <span className="flex flex-col gap-[14px] p-[14px] border border-line rounded-[8px]"><Bar w="55%" /><Bar w="40%" /></span>) : (
            <ul className="m-0 p-0 list-none border border-line rounded-[8px] divide-y divide-line">
              {items.map((c, n) => {
                const Icon = c.done ? FaCircleCheck : FaRegCircle;
                const text = c.brief ?? c.detail;
                return (
                  <li key={c.key ?? n} className="flex items-center gap-[12px] p-[10px_14px]">
                    <Icon aria-hidden="true" className={`flex-none text-[16px] ${c.done ? 'text-[#22c55e]' : 'text-muted'}`} />
                    <span className="flex flex-col gap-[1px] min-w-0"><span className="text-[13px] font-semibold text-text">{c.title ?? c.label}</span>{text && <span title={c.detail} className="text-[12.5px] text-muted">{text}</span>}</span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
