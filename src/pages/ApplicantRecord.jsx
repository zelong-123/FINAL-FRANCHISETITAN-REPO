// The applicant's full record (redesign). One page for everyone:
//  - Sales fills in the current stage here (auto-saved; one Submit, locked until the checklist is complete);
//  - Admin reviews the whole stage once (every file opened first; Approve / Return / Reject);
//  - stage 7: Admin creates the branch and sends the franchisee invite.
// Canvas: "Applicant — full record", "Sales view", "7. Branch account & activation".
import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { markNewsSeen } from '../lib/useRecordNews';
import { Link, useLocation, useParams } from 'react-router-dom';
import FormalDocument, { DownloadPdf } from '../components/redesign/FormalDocument';
import { api, fetchBlob, firstValidationMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Notice } from '../components/ApiUi';
import PaperSkeleton from '../components/redesign/PaperSkeleton';
import { SkeletonShape } from '../components/SkeletonView';
import { useSkeleton } from '../lib/skeletonContext';
import { sampleRecord } from '../lib/skeletonSamples';
import { Button, Card, FileRule, PsgcAddress, SectionTitle, SignaturePad, fmtDate, fmtDateTime } from '../components/redesign/ui';
import ContactLog, { CHANNEL_LABEL, OUTCOME_LABEL } from '../components/redesign/ContactLog';
import SectionTabs from '../components/redesign/SectionTabs';
import PaymentClearance from '../components/redesign/PaymentClearance';
import HistoryCard from '../components/redesign/HistoryCard';
import { FaArrowRightArrowLeft, FaCameraRetro, FaCircleCheck, FaChevronLeft, FaClipboardCheck, FaLock, FaRegCalendar, FaRegCalendarPlus, FaRegCircle, FaRegCircleDot, FaRegEye, FaRegImage, FaRegImages, FaRegPenToSquare } from 'react-icons/fa6';
import EmptyArt from '../components/EmptyArt';

const refCache = { ref: null, brgy: new Map() };
const staffLocations = () => (refCache.ref ??= api.get('/ph-locations').then((r) => r.data));
const staffBarangays = (city) => {
  if (!refCache.brgy.has(city)) refCache.brgy.set(city, api.get(`/ph-locations/${encodeURIComponent(city)}/barangays`).then((r) => r.data));
  return refCache.brgy.get(city);
};
const SOURCE_LABEL = { gmail: 'Email', walk_in: 'Walk-in', call: 'SMS / call', other: 'Other' };
const sourceText = (i) => (i ? `${SOURCE_LABEL[i.source] ?? String(i.source ?? '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())} · ${i.submitted_via === 'form' ? 'Inquiry form' : 'Added by staff'}` : null);
const days = (n) => `${n} day${n === 1 ? '' : 's'}`;
const btn = 'inline-flex items-center justify-center gap-2 min-h-[42px] px-4 rounded-[6px] border text-[14px] font-bold cursor-pointer no-underline transition-colors';
const BTN_PRIMARY = `${btn} border-transparent bg-[#6366f1] text-white hover:bg-[#5458e8]`;
const BTN_OUTLINE = `${btn} border-line bg-surface-subtle text-text hover:bg-hover`;
const SMALL_OUTLINE = 'inline-flex items-center justify-center min-h-[38px] px-[14px] rounded-[6px] border border-line bg-surface-subtle text-text text-[13.5px] font-bold no-underline hover:bg-hover';

/** The booking links of stages 2 and 6 (Activities & Schedule). */
function sessionLinks(data, stage) {
  const type = stage.key === 'training' ? 'training' : 'orientation';
  return {
    book: `/activities/older?view=master-schedule&applicant_id=${data.id}&activity_type=${type}&applicant_name=${encodeURIComponent(data.full_name ?? data.name ?? '')}`,
    focus: `/activities?applicant=${data.id}`,
  };
}

export default function ApplicantRecord() {
  const { id } = useParams();
  const { role } = useAuth();
  const [loaded, setData] = useState(null);
  const [error, setError] = useState('');
  // Opened from the monitoring panel: the stage that was open there is shown first.
  const location = useLocation();
  const [view, setView] = useState(location.state?.stage ?? null);
  const [toast, setToast] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  // Another applicant can be opened from here (the bell): the page starts again.
  useEffect(() => { setData(null); setView(location.state?.stage ?? null); setNoteOpen(false); setError(''); markNewsSeen('applicant', id).catch(() => {}); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const load = useCallback(async () => {
    try { const r = await api.get(`/pipeline/applicants/${id}`); setData(r.data); setError(''); return r.data; } catch (e) { setError(firstValidationMessage(e)); return null; }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(''), 4000); return () => clearTimeout(t); }, [toast]);
  if (error && !loaded) return <Notice type="error">{error}</Notice>;
  const waiting = !loaded;
  const data = loaded ?? sampleRecord(id, role); // the shape of the loading view
  const current = data.stages.find((s) => s.state === 'current');
  const shown = view === 'inquiry' ? null : data.stages.find((s) => s.key === view) ?? current ?? data.stages[data.stages.length - 1];
  const done = (msg) => { setToast(msg); load(); };
  const sub = current?.submission;
  const isSales = role === 'sales';
  const isAdmin = role === 'admin';
  const canEdit = isSales && current && sub?.state !== 'submitted' && !data.closed;
  // The one main action of the header: book or log the session of stage 2 / 6.
  const sess = current?.session;
  const links = current && sessionLinks(data, current);
  const what = current?.key === 'training' ? 'Training' : 'Orientation';
  const headerAction = !sess || data.closed ? null
    : sess.can_log && isSales ? <Link to={links.focus} className={BTN_PRIMARY}><FaClipboardCheck aria-hidden="true" /> Log attendance</Link>
      : sess.can_book && (isSales || isAdmin) ? <Link to={links.book} className={BTN_PRIMARY}><FaRegCalendarPlus aria-hidden="true" /> Book {what}</Link> : null;
  const steps = [{ key: 'inquiry', number: 1, short: 'Inquiry', state: 'done' }, ...data.stages];
  const selected = view === 'inquiry' ? 'inquiry' : shown?.key;

  return (
    <div className="page-container w-full max-w-[1680px] mx-auto box-border px-[14px] min-[861px]:pl-[34px] min-[861px]:pr-[20px] pt-[12px] pb-[24px] flex flex-col gap-[16px]">
      <SectionTabs set="applicants" />
      {toast && <div role="status" className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-[8px] bg-[#16a34a] text-white text-[14px] font-semibold shadow-xl">{toast}</div>}

      <SkeletonShape when={waiting} label="Loading the record" className="flex flex-col gap-[16px]">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex gap-4 items-center min-w-0">
          <span aria-hidden="true" className="flex-none w-14 h-14 rounded-[8px] grid place-items-center border border-line bg-surface-subtle text-text text-[19px] font-extrabold">{data.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
          <div className="flex flex-col gap-[4px] min-w-0">
            <div className="flex flex-wrap items-center gap-[10px]">
              <h1 className="m-0 text-[26px] leading-tight font-extrabold text-text">{data.name}</h1>
              {data.waiting_on && <span className="px-[10px] py-[3px] rounded-[6px] border border-line bg-surface-subtle text-[12px] font-semibold text-text-secondary">Waiting on {data.waiting_on}</span>}
              {data.flag && <span className="px-[10px] py-[3px] rounded-[6px] bg-[rgba(245,158,11,.14)] text-[12px] font-semibold text-[#f59e0b]">{data.flag}</span>}
              {data.closed && <span className="px-[10px] py-[3px] rounded-[6px] bg-[rgba(239,68,68,.14)] text-[12px] font-semibold text-[#ef4444]">Closed</span>}
            </div>
            <span className="text-[13.5px] text-muted">{data.brand ?? 'No brand yet'} · Handled by {data.sales ?? 'nobody yet'} · Applicant since {fmtDate(data.applicant.created_at)}</span>
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          {isSales && !data.closed && (
            <button type="button" aria-expanded={noteOpen} onClick={() => setNoteOpen(!noteOpen)} className={`${BTN_OUTLINE} ${noteOpen ? 'border-[#6366f1]' : ''}`}><FaRegPenToSquare aria-hidden="true" /> Log note</button>
          )}
          {headerAction}
          <Link to="/applicants" aria-label="Back to Applicants" title="Back to Applicants" className={BTN_OUTLINE}><FaChevronLeft aria-hidden="true" /> Back</Link>
        </div>
      </header>

      <nav aria-label="Stages" className="flex items-center gap-1 overflow-x-auto p-[8px] border border-line rounded-[8px] bg-panel">
        {steps.map((s) => {
          const on = selected === s.key;
          const Icon = s.state === 'done' ? FaCircleCheck : s.state === 'current' ? FaRegCircleDot : FaLock;
          const tone = s.state === 'done' ? 'text-[#22c55e]' : s.state === 'current' ? 'text-[#a5b4fc]' : 'text-muted';
          return (
            <button key={s.key} type="button" aria-current={on ? 'step' : undefined} onClick={() => setView(s.key)}
              title={s.state === 'locked' ? 'Unlocks after the stage before it is approved' : undefined}
              className={`flex-1 min-w-[118px] h-[40px] px-3 rounded-[6px] border inline-flex items-center justify-center gap-2 text-[12.5px] font-bold whitespace-nowrap cursor-pointer transition-colors
                ${on ? 'border-[#6366f1] bg-[rgba(99,102,241,.2)] text-text' : 'border-transparent bg-transparent hover:bg-hover'} ${!on && s.state === 'locked' ? 'text-muted' : !on ? 'text-text-secondary' : ''}`}>
              <Icon aria-hidden="true" className={`flex-none text-[13px] ${on ? 'text-[#c7d2fe]' : tone}`} />{s.number}. {s.short}
            </button>
          );
        })}
      </nav>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)] gap-4 items-start">
        <main className="min-w-0 flex flex-col gap-[14px]">
          {view === 'inquiry' ? <InquiryView data={data} />
            : shown && <StageView data={data} stage={shown} role={role} canEdit={canEdit && shown.state === 'current'} onChanged={done} reload={load} />}
          {shown?.state === 'current' && isSales && current.key !== 'activation' && <SubmitBar data={data} stage={current} onDone={done} />}
          {shown?.state === 'current' && isAdmin && sub?.state === 'submitted' && <ReviewBox data={data} stage={current} onDone={done} reload={load} />}
          {shown?.state === 'current' && current.key === 'activation' && <Activation data={data} isAdmin={isAdmin} onDone={done} />}
        </main>
        <aside aria-label="Applicant details" className="min-w-0 flex flex-col gap-[14px]">
          {noteOpen && isSales && !data.closed && (
            <section className="border border-[#6366f1] rounded-[8px] bg-panel p-[18px_20px] flex flex-col gap-3 animate-[panel-in_.18s_ease-out]">
              <span className="flex justify-between items-center"><b className="text-[15px] text-text">Log note</b><button type="button" aria-label="Close" onClick={() => setNoteOpen(false)} className="border-0 bg-transparent text-muted text-[18px] cursor-pointer">×</button></span>
              <ContactLog path={`/applicants/${data.id}/follow-ups`} onSaved={() => { setNoteOpen(false); done('Note logged.'); }} />
            </section>
          )}
          <Profile data={data} />
          {data.follow_ups.length > 0 && (
            <section className="border border-line rounded-[8px] bg-panel p-[18px_20px] flex flex-col gap-3">
              <span className="flex justify-between items-center gap-2"><b className="text-[15px] text-text">Notes</b><span className="text-[12px] text-muted">Last {fmtDate(data.follow_ups[0].contacted_at)}</span></span>
              {data.follow_ups.slice(0, 3).map((f) => (
                <div key={f.id} className="flex flex-col gap-[2px] pt-[10px] border-t border-line first-of-type:border-t-0 first-of-type:pt-0">
                  <span className="flex justify-between gap-2 text-[12px]"><span className="font-semibold text-text-secondary">{CHANNEL_LABEL[f.channel] ?? f.channel} · {OUTCOME_LABEL[f.outcome] ?? f.outcome}</span><span className="text-muted">{fmtDate(f.contacted_at)}</span></span>
                  {f.notes && <span className="text-[13px] text-text">{f.notes}</span>}
                </div>
              ))}
            </section>
          )}
          <SignedList data={data} onOpened={load} />
          <HistoryCard items={data.history} />
        </aside>
      </div>
      </SkeletonShape>
      {error && <Notice type="error">{error}</Notice>}
    </div>
  );
}

/** Right column: the contact details, grouped, label above value. */
function Profile({ data }) {
  const a = data.applicant;
  const groups = [
    [['Mobile', a.phone, true], ['Email', a.email]],
    [['Current residence', a.residence], ['Preferred location', a.preferred]],
    [['Inquiry source', sourceText(data.inquiry)], ['Inquired on', data.inquiry?.inquiry_date ? fmtDate(data.inquiry.inquiry_date) : null, true]],
  ].map((g) => g.filter(([, v]) => v)).filter((g) => g.length);
  return (
    <section className="border border-line rounded-[8px] bg-panel p-[20px_22px] flex flex-col gap-4">
      <span className="flex justify-between items-center gap-2"><b className="text-[16px] text-text">Applicant profile</b><span className="font-mono text-[12px] text-muted tracking-[.04em]">{data.code}</span></span>
      {groups.map((g, n) => (
        <div key={n} className={`flex flex-col gap-[14px] ${n ? 'pt-4 border-t border-line' : ''}`}>
          {g.map(([k, v, mono]) => (
            <div key={k} className="flex flex-col gap-[3px]"><span className="text-[12px] font-semibold text-muted">{k}</span><span className={`text-[14px] text-text break-words ${mono ? 'font-mono tracking-[.03em]' : ''}`}>{v}</span></div>
          ))}
        </div>
      ))}
    </section>
  );
}

/** Stage 1: how the lead came in (read only). */
function InquiryView({ data }) {
  const i = data.inquiry;
  const rows = i ? [
    ['Source', sourceText(i)], ['Inquired on', fmtDate(i.inquiry_date ?? i.created_at)], ['Brand of interest', i.brand], ['Budget', i.budget_range],
    ['Preferred location', i.preferred_text], 
    ['Endorsed to', i.endorsed_to], ['Message', i.message],
  ].filter(([, v]) => v) : [];
  return (
    <section className="border border-line rounded-[8px] bg-panel flex flex-col">
      <div className="p-[20px_24px] flex justify-between items-start gap-3">
        <div className="flex flex-col gap-[6px]"><h2 className="m-0 text-[19px] font-extrabold text-text">1. Inquiry</h2><p className="m-0 text-[13.5px] text-muted">How the lead came in, before it became an applicant.</p></div>
        <StateChip label="Done" tone="done" />
      </div>
      <div className="border-t border-line p-[18px_24px]">
        {rows.length ? (
          <ul className="m-0 p-0 list-none border border-line rounded-[8px] divide-y divide-line">
            {rows.map(([k, v]) => <li key={k} className="flex justify-between gap-4 p-[12px_16px] text-[13.5px]"><span className="text-muted">{k}</span><span className="text-right text-text">{v}</span></li>)}
          </ul>
        ) : <EmptyArt small art="people" title="No *inquiry* on file" text="This older record was added directly as an applicant." />}
      </div>
    </section>
  );
}

const STATE_TONE = {
  done: 'bg-[rgba(34,197,94,.14)] text-[#4ade80]', current: 'bg-[rgba(99,102,241,.18)] text-[#a5b4fc]',
  review: 'bg-[rgba(245,158,11,.14)] text-[#fbbf24]', returned: 'bg-[rgba(239,68,68,.14)] text-[#f87171]', locked: 'bg-surface-subtle text-muted',
};
const StateChip = ({ label, tone }) => <span className={`flex-none px-[11px] py-[4px] rounded-[6px] text-[11.5px] font-bold ${STATE_TONE[tone]}`}>{label}</span>;

const DESCR = {
  orientation: "Book one orientation session and confirm the applicant's chosen brand after attendance.",
  application: 'The applicant fills in the application form and adds one valid ID on the Applicant link.',
  loi_site: 'The applicant signs the Letter of Intent; Sales adds the proposed site with 4 photos.',
  payment: 'The applicant signs the franchise agreement, then Admin signs it for Franchise Titan. Payment is made outside the system; only its clearance is recorded.',
  training: 'Book one crew training (same brand) and log attendance after it starts.',
  activation: 'After the payment clearance, Admin creates the branch and invites the franchisee; it is active once accepted.',
};
const WHO = { sales: 'Sales', applicant: 'Applicant', admin: 'Admin', system: 'System' };

function StageView({ data, stage, role, canEdit, onChanged, reload }) {
  const sub = stage.submission;
  const locked = stage.state === 'locked';
  const chip = stage.state === 'done' ? ['Approved', 'done'] : locked ? ['Locked', 'locked']
    : sub?.state === 'submitted' ? ['In review', 'review'] : sub?.state === 'returned' ? ['Returned', 'returned'] : ['In progress', 'current'];
  const ready = stage.items.filter((i) => i.done).length;
  const firstOpen = stage.items.findIndex((i) => !i.done);
  const links = (stage.key === 'orientation' || stage.key === 'training') ? sessionLinks(data, stage) : null;
  const sess = stage.session;
  const staff = role === 'sales' || role === 'admin';
  // The action at the right of a checklist row: the session row books or logs; a done row says so.
  const rowAction = (i) => {
    if (locked) return null;
    if (i.done) return <span className="text-[12.5px] font-semibold text-muted">{i.key === 'brand' ? 'Confirmed' : 'Done'}</span>;
    if (i.key === 'session' && sess && stage.state === 'current' && !data.closed) {
      if (sess.can_log && role === 'sales') return <Link to={links.focus} className={SMALL_OUTLINE}>Log</Link>;
      if (sess.can_book && staff) return <Link to={links.book} className={SMALL_OUTLINE}>Schedule</Link>;
    }
    return i.by && i.by !== 'sales' ? <span className="text-[12px] text-muted">{WHO[i.by]}</span> : null;
  };
  return (
    <>
      <section className="border border-line rounded-[8px] bg-panel flex flex-col">
        <div className="p-[20px_24px] flex justify-between items-start gap-3">
          <div className="flex flex-col gap-[6px] min-w-0">
            <h2 className="m-0 text-[19px] font-extrabold text-text">{stage.number ? `${stage.number}. ` : ''}{stage.label}</h2>
            <p className="m-0 text-[13.5px] text-muted max-w-[62ch]">{DESCR[stage.key]}</p>
            {stage.state === 'done' && sub?.reviewed_at && <span className="text-[12px] text-muted">{sub.older_record ? 'Older record' : `Approved${sub.reviewed_by ? ` by ${sub.reviewed_by}` : ''} · ${fmtDate(sub.reviewed_at)}`}</span>}
          </div>
          <StateChip label={chip[0]} tone={chip[1]} />
        </div>
        <div className="border-t border-line p-[18px_24px] flex flex-col gap-3">
          {stage.state === 'current' && sub?.state === 'returned' && <Notice type="warning">Returned by {sub.reviewed_by ?? 'Admin'}: {sub.remarks}</Notice>}
          <span className="flex justify-between items-center gap-2">
            <b className="text-[14.5px] text-text">{locked ? 'What this stage will need' : 'Stage checklist'}</b>
            {!locked && <span className="text-[12px] font-semibold text-muted">{ready} of {stage.items.length} ready</span>}
          </span>
          <ul className="m-0 p-0 list-none border border-line rounded-[8px] divide-y divide-line">
            {stage.items.map((i, n) => {
              const Icon = locked ? FaLock : i.done ? FaCircleCheck : FaRegCircle;
              const detail = [i.detail, stage.state === 'current' && n === firstOpen ? `In this stage ${days(data.days_in_stage)}` : ''].filter(Boolean).join(' · ');
              return (
                <li key={i.key ?? n} className="flex items-center gap-[14px] p-[14px_16px]">
                  <Icon aria-hidden="true" className={`flex-none text-[17px] ${i.done && !locked ? 'text-[#22c55e]' : 'text-muted'}`} />
                  <span className="flex-1 min-w-0 flex flex-col gap-[3px]"><span className={`text-[14px] font-bold ${locked ? 'text-muted' : 'text-text'}`}>{i.label}</span>{detail && <span className="text-[12.5px] text-muted">{detail}</span>}</span>
                  {rowAction(i)}
                </li>
              );
            })}
          </ul>
        </div>
      </section>
      {stage.key === 'orientation' && stage.state === 'current' && <SessionCard data={data} stage={stage} role={role} what="Orientation" />}
      {stage.key === 'loi_site' && !locked && <LoiSite data={data} canEdit={canEdit} role={role} onChanged={onChanged} reload={reload} />}
      {stage.key === 'application' && !locked && <Application data={data} canEdit={canEdit} onChanged={onChanged} reload={reload} />}
      {stage.key === 'payment' && !locked && <Agreement data={data} canEdit={canEdit} onChanged={onChanged} reload={reload} />}
      {['payment', 'training', 'activation'].includes(stage.key) && !locked && <PaymentClearance data={data} role={role} onDone={onChanged} reload={reload} />}
      {stage.key === 'training' && stage.state === 'current' && <SessionCard data={data} stage={stage} role={role} what="Training" />}
    </>
  );
}

/** Stage 2 / 6 session, one line: what is booked and the way to Activities. Booking itself is the header
 * button / the checklist's Schedule (only when nothing is open or the last one was Did Not Attend). */
function SessionCard({ data, stage, role, what }) {
  const s = stage.session ?? { status: 'Not booked', can_book: true, can_log: false };
  const { focus } = sessionLinks(data, stage);
  const at = s.starts_at ? fmtDateTime(s.starts_at) : '';
  const missed = data.missed_sessions?.[stage.key] ?? 0;
  const note = {
    'Not booked': 'No session scheduled yet. Book a slot in Activities to track attendance.',
    'Did Not Attend': `Did Not Attend (${at}). Book a new date.`,
    'Awaiting approval': `${at} · waiting for Admin to approve it. The applicant is emailed once approved.`,
    Scheduled: `${at} · attendance opens when it starts.`,
    'In session': `In session now · ${at}.`,
    'Needs log': `Ended ${at} · complete the session in Activities, by the end of the next working day.`,
    'Log overdue': `${at} · overdue: log Did Not Attend, then adjust.`,
    'Waiting for Admin': `Attended ${at} · Admin verifies it.`,
    Verified: `Attended ${at} · verified.`,
  }[s.status] ?? '';
  return (
    <section className="border border-line rounded-[8px] bg-panel p-[18px_22px] flex flex-wrap items-center gap-4">
      <span aria-hidden="true" className="flex-none w-10 h-10 rounded-[6px] border border-line bg-surface-subtle grid place-items-center text-text-secondary"><FaRegCalendar /></span>
      <span className="flex-[1_1_260px] min-w-0 flex flex-col gap-[3px]"><b className="text-[15px] text-text">{what} session</b><span className="text-[13px] text-muted">{note}</span>
        {missed > 1 && <span className="text-[13px] font-semibold text-[#fbbf24]">Did Not Attend {missed} times. Call the applicant before booking again.</span>}</span>
      {s.can_log && role === 'sales'
        ? <Link to={focus} className={`${SMALL_OUTLINE} !bg-[#6366f1] !border-transparent !text-white`}>Log attendance</Link>
        : <Link to={focus} className={SMALL_OUTLINE}>Open Activities</Link>}
    </section>
  );
}

async function openDocument(applicantId, documentId) {
  const blob = await fetchBlob(`/applicants/${applicantId}/documents/${documentId}/download`);
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** A small preview of a site photo. Loaded as a thumbnail: it does not count as "opened" for Admin. */
function SiteThumb({ applicantId, documentId, alt }) {
  const [url, setUrl] = useState('');
  const waiting = useSkeleton();
  useEffect(() => {
    if (waiting) return undefined;
    let gone = false; let made = '';
    fetchBlob(`/applicants/${applicantId}/documents/${documentId}/download?thumbnail=1`)
      .then((blob) => { if (!gone) { made = URL.createObjectURL(blob); setUrl(made); } }).catch(() => {});
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [applicantId, documentId, waiting]);
  return url ? <img src={url} alt={alt} className="absolute inset-0 w-full h-full object-cover" /> : <span role="status" aria-label="Loading the photo" className="sk-fill absolute! inset-0 rounded-none!" />;
}

/** Full view of one site photo, centred on the window. Opening it counts as "opened" (Admin review). */
function PhotoViewer({ applicantId, slot, photo, onClose }) {
  const [url, setUrl] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    let made = '';
    fetchBlob(`/applicants/${applicantId}/documents/${photo.id}/download`)
      .then((blob) => { made = URL.createObjectURL(blob); setUrl(made); }).catch((e) => setError(firstValidationMessage(e)));
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('keydown', onKey); if (made) URL.revokeObjectURL(made); };
  }, [applicantId, photo.id]); // eslint-disable-line react-hooks/exhaustive-deps
  return createPortal(
    <div className="fixed inset-0 z-[200] bg-black/75 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={`${slot.label} photo`} onClick={onClose}>
      <figure className="m-0 max-w-[min(1100px,94vw)] flex flex-col gap-2" onClick={(e) => e.stopPropagation()}>
        <span className="flex justify-between items-center gap-3 text-white">
          <span className="flex flex-col"><b className="text-[15px]">{slot.label}</b><span className="font-mono text-[12px] text-white/60">{photo.original_name}</span></span>
          <button type="button" aria-label="Close" onClick={onClose} className="w-[34px] h-[34px] rounded-[6px] border-0 bg-white/10 text-white text-[20px] cursor-pointer hover:bg-white/20">×</button>
        </span>
        {error ? <span className="text-[#fca5a5] text-[13px]">{error}</span>
          : url ? <img src={url} alt={slot.label} className="max-h-[80vh] max-w-full rounded-[8px] object-contain" />
            : <span role="status" aria-label="Loading the photo" className="sk-fill w-[min(900px,88vw)] h-[min(70vh,600px)] [--text:#fff]" />}
      </figure>
    </div>, document.body,
  );
}

function LoiSite({ data, canEdit, role, onChanged, reload }) {
  const site = data.site;
  const [loc, setLoc] = useState(site.location ?? null);
  const [type, setType] = useState(site.site_type ?? '');
  const [area, setArea] = useState(site.floor_area_sqm ?? '');
  const [errors, setErrors] = useState({});
  const [saved, setSaved] = useState('');
  const [busy, setBusy] = useState('');
  const [link, setLink] = useState(null);
  const [msg, setMsg] = useState('');
  const [viewing, setViewing] = useState(null); // { slot, photo } in the full-view window
  const loi = data.signed.find((s) => s.kind === 'loi');
  const lastLink = data.links.find((l) => l.stage === 'loi_site');
  const returned = data.stages.find((s) => s.key === 'loi_site')?.submission?.state === 'returned';
  const canSign = canEdit && (!loi || data.loi_outdated || returned);
  const save = async (patch) => {
    setErrors({}); setSaved('Saving…');
    try { await api.put(`/pipeline/applicants/${data.id}/site`, patch); setSaved(`Saved automatically · ${new Date().toLocaleTimeString('en-PH', { hour: 'numeric', minute: '2-digit' })}`); reload(); }
    catch (e) { setErrors(e.errors ?? {}); setSaved(''); }
  };
  const fullLoc = (l) => l?.province_code && l?.city_code && l?.barangay_code && String(l?.street ?? '').trim().length >= 3;
  const upload = async (slot, file) => {
    if (!file) return;
    setBusy(slot); setMsg('');
    const form = new FormData(); form.set('file', file);
    try { await api.post(`/pipeline/applicants/${data.id}/site/photos/${slot}`, form); reload(); } catch (e) { setMsg(firstValidationMessage(e)); } finally { setBusy(''); }
  };
  const sendLink = async () => {
    setBusy('link'); setMsg('');
    try { const r = await api.post(`/pipeline/applicants/${data.id}/links`, { origin: window.location.origin }); setLink(r.data); setMsg(r.message); reload(); } catch (e) { setMsg(firstValidationMessage(e)); } finally { setBusy(''); }
  };
  const paper = async (file) => {
    if (!file) return;
    setBusy('paper'); setMsg('');
    const form = new FormData(); form.set('file', file);
    try { await api.post(`/pipeline/applicants/${data.id}/loi/paper`, form); onChanged('Signed LOI uploaded.'); } catch (e) { setMsg(firstValidationMessage(e)); } finally { setBusy(''); }
  };
  const nearby = site.nearby;
  return (
    <>
      <Card>
        <SectionTitle right={loi ? <span className="text-[12px] font-bold text-[#16a34a]">{loi.method === 'esign' ? 'E-signed' : 'Paper copy'} · {fmtDateTime(loi.signed_at)}</span> : null}>1 · Letter of Intent</SectionTitle>
        {loi && data.loi_outdated && <Notice type="warning">The proposed site changed after this LOI was signed. The applicant must sign the LOI with the new address.</Notice>}
        {loi && <SignedRow data={data} doc={loi} onOpened={reload} />}
        {canSign ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-[10px]">
            <div className="flex flex-col gap-2 p-[14px] rounded-[8px] border-[1.5px] border-[#6366f1] bg-surface-subtle">
              <b className="text-[14px] text-text">{loi ? 'Send a new e-sign link' : 'Send e-sign link (recommended)'}</b>
              <span className="text-[12px] text-muted">The system fills in the LOI (name, brand, site); the applicant signs on their phone after a code sent to {data.applicant.email ?? 'their email'}.</span>
              {lastLink && <span className="text-[12px] text-muted">Last link: sent {fmtDateTime(lastLink.created_at)}{lastLink.opened_at ? ` · opened ${fmtDateTime(lastLink.opened_at)}` : ' · not opened yet'}</span>}
              <Button variant="primary" busy={busy === 'link'} disabled={!site.text} onClick={sendLink}>{lastLink ? 'Resend link' : 'Generate and send for e-signature'}</Button>
              {!site.text && <span className="text-[12px] text-[#fbbf24]">Fill in the proposed site below first: the LOI names it.</span>}
              {link && (
                <div className="flex flex-col gap-1 text-[12px]"><span className="text-muted">Also share by Viber:</span>
                  <span className="flex gap-2 items-center"><code className="text-[11.5px] break-all text-text">{link.url}</code><Button variant="outline" className="min-h-[32px]" onClick={() => navigator.clipboard?.writeText(link.url)}>Copy</Button></span></div>
              )}
            </div>
            <div className="flex flex-col gap-2 p-[14px] rounded-[8px] border border-dashed border-line-strong">
              <b className="text-[14px] text-text">Upload a signed copy</b>
              <span className="text-[12px] text-muted">For a paper LOI signed in person. Keep the original for the head office file.</span>
              <label className="w-max"><span className="inline-flex items-center min-h-[40px] px-4 rounded-[6px] border border-line-strong text-[13px] font-bold text-text cursor-pointer">{busy === 'paper' ? 'Uploading…' : 'Choose file'}</span>
                <input type="file" accept="application/pdf,image/png,image/jpeg" className="hidden" onChange={(e) => paper(e.target.files?.[0])} /></label>
              <FileRule />
            </div>
          </div>
        ) : !loi && <p className="m-0 text-[13px] text-muted">Not signed yet{lastLink ? ` · link sent ${fmtDateTime(lastLink.created_at)}${lastLink.opened_at ? ', opened' : ', not opened'}` : ''}.</p>}
      </Card>

      <section className="flex flex-col gap-[12px]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-col gap-[2px]">
            <h3 className="m-0 text-[17px] font-extrabold text-text">2 · Proposed site</h3>
            {canEdit && <span className="text-[12px] text-muted">{saved || 'Changes save automatically'}</span>}
          </div>
          <span className={`inline-flex items-center gap-[6px] px-[10px] py-[4px] rounded-[6px] text-[12px] font-bold ${site.complete ? 'bg-[rgba(34,197,94,.12)] text-[#4ade80]' : 'bg-[rgba(239,68,68,.12)] text-[#f87171]'}`}>
            {site.complete ? <FaCircleCheck aria-hidden="true" /> : <FaRegImages aria-hidden="true" />}{site.complete ? 'Complete' : `Missing ${site.missing.join(', ')}`}
          </span>
        </div>

        {site.same_site?.length > 0 && <Notice type="warning">Same address as {site.same_site.map((x) => `${x.name}${x.brand ? ` (${x.brand})` : ''}`).join(', ')}. Check it before continuing.</Notice>}
        <div className="border border-line rounded-[8px] bg-panel p-[16px_18px] flex flex-col gap-[14px]">
          <span className="flex justify-between items-baseline gap-2"><b className="text-[14px] text-text">Site location &amp; specifications</b>{site.site_type && <span className="text-[12px] text-muted">{site.site_type}</span>}</span>
          {canEdit ? (
            <>
              <PsgcAddress value={loc} errors={errors} loadReference={staffLocations} loadBarangays={staffBarangays}
                onChange={(l) => { setLoc(l); if (fullLoc(l)) save({ location: l }); }} />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="flex flex-col gap-[6px] text-[12px] font-semibold text-muted">Site type
                  <select value={type} onChange={(e) => { setType(e.target.value); save({ site_type: e.target.value }); }} className="min-h-[42px] px-3 rounded-[6px] border border-input-line bg-input-bg text-text text-[14px]">
                    <option value="">Choose</option>{site.types.map((t) => <option key={t}>{t}</option>)}</select></label>
                <label className="flex flex-col gap-[6px] text-[12px] font-semibold text-muted">Floor area (sqm)
                  <input inputMode="decimal" value={area} onChange={(e) => setArea(e.target.value)} onBlur={() => area !== '' && save({ floor_area_sqm: area })} className="min-h-[42px] px-3 rounded-[6px] border border-input-line bg-input-bg text-text text-[14px]" />
                  <span className={`inline-flex items-center gap-[5px] text-[11.5px] font-medium ${site.min_area && Number(area) >= site.min_area ? 'text-[#4ade80]' : 'text-muted'}`}>{site.min_area && Number(area) >= site.min_area && <FaCircleCheck aria-hidden="true" className="text-[10px]" />}{site.min_area ? `${data.brand} needs at least ${site.min_area} sqm` : 'No minimum set for this brand'}</span>
                  {errors.floor_area_sqm && <span className="text-[12px] text-[#ef4444]">{errors.floor_area_sqm[0]}</span>}</label>
                <div className="flex flex-col gap-[6px] text-[12px] font-semibold text-muted">{data.brand ?? 'Same-brand'} branches nearby
                  <span className="min-h-[42px] flex items-center px-3 rounded-[6px] border border-line bg-surface-subtle text-text text-[13.5px] font-medium">{nearby ? `${nearby.barangay ? nearby.barangay : 'None'} in ${nearby.barangay_name ?? 'this barangay'} · ${nearby.city} in ${nearby.city_name}` : 'Shown after the barangay is picked'}</span>
                  <span className="text-[11.5px] font-medium text-[#818cf8]">From the PSGC codes</span></div>
              </div>
            </>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-[18px] gap-y-[12px]">
              {[['Address', site.text ?? '—'], ['Site type', site.site_type ?? '—'], ['Floor area', site.floor_area_sqm ? `${site.floor_area_sqm} sqm${site.min_area ? ` (${data.brand} minimum: ${site.min_area})` : ''}` : '—'],
                [`${data.brand ?? 'Same-brand'} branches nearby`, nearby ? `${nearby.barangay || 'None'} in ${nearby.barangay_name} · ${nearby.city} in ${nearby.city_name}` : '—']].map(([k, v]) => (
                <span key={k} className="flex flex-col gap-[3px]"><span className="text-[12px] font-semibold text-muted">{k}</span><span className="text-[13.5px] text-text">{v}</span></span>
              ))}
            </div>
          )}
        </div>

        <div className="border border-line rounded-[8px] bg-panel p-[16px_18px] flex flex-col gap-[14px]">
          <div className="flex flex-wrap justify-between items-start gap-2">
            <span className="flex flex-col gap-[2px]"><b className="text-[14px] text-text">Site photos</b><span className="text-[12px] text-muted">Click any uploaded photo to open full view · JPG or PNG, up to 5 MB</span></span>
            <span className="font-mono tabular-nums px-[9px] py-[3px] rounded-[6px] bg-surface-strong text-[12px] text-text-secondary">{site.slots.filter((s) => site.photos.some((p) => Number(p.id) === Number(site.photo_ids?.[s.key]))).length} / {site.slots.length} uploaded</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-[12px]">
            {site.slots.map((s) => {
              const photo = site.photos.find((p) => Number(p.id) === Number(site.photo_ids?.[s.key])) ?? null;
              const pick = canEdit && (
                <input type="file" accept="image/png,image/jpeg" capture="environment" className="hidden" onChange={(e) => upload(s.key, e.target.files?.[0])} />
              );
              return photo ? (
                <div key={s.key} className="rounded-[8px] border border-line bg-surface-subtle overflow-hidden flex flex-col">
                  <button type="button" onClick={() => setViewing({ slot: s, photo })} className="relative block w-full aspect-[16/10] p-0 border-0 bg-[#0b0f19] cursor-zoom-in" aria-label={`Open ${s.label} photo`}>
                    <SiteThumb applicantId={data.id} documentId={photo.id} alt={s.label} />
                    <span className="absolute top-[8px] right-[8px] inline-flex items-center gap-[5px] px-[8px] py-[3px] rounded-[6px] bg-[rgba(10,14,24,.78)] text-[#4ade80] text-[11px] font-bold"><FaCircleCheck aria-hidden="true" /> Uploaded</span>
                  </button>
                  <div className="flex items-center justify-between gap-2 p-[10px_12px]">
                    <span className="flex flex-col gap-[2px] min-w-0"><b className="text-[13px] text-text">{s.label}</b><span className="font-mono text-[11.5px] text-muted truncate">{photo.original_name}{role === 'admin' ? (photo.opened_by_me ? ' · opened' : ' · not opened yet') : ''}</span></span>
                    <span className="flex gap-[6px] flex-none">
                      <button type="button" onClick={() => setViewing({ slot: s, photo })} className="inline-flex items-center gap-[6px] h-[30px] px-[10px] rounded-[6px] border border-line bg-panel text-text text-[12px] font-semibold cursor-pointer hover:border-line-strong"><FaRegEye aria-hidden="true" /> View</button>
                      {canEdit && <label className="inline-flex items-center gap-[6px] h-[30px] px-[10px] rounded-[6px] text-accent text-[12px] font-semibold cursor-pointer hover:bg-hover"><FaArrowRightArrowLeft aria-hidden="true" className="text-[10px]" />{busy === s.key ? 'Uploading…' : 'Replace'}{pick}</label>}
                    </span>
                  </div>
                </div>
              ) : (
                <div key={s.key} className="rounded-[8px] border border-dashed border-line-strong bg-surface-subtle overflow-hidden flex flex-col">
                  {canEdit ? (
                    <label className="aspect-[16/10] flex flex-col items-center justify-center gap-[6px] cursor-pointer hover:bg-hover transition-colors">
                      <span className="w-[38px] h-[38px] rounded-[8px] grid place-items-center bg-surface-strong text-[#818cf8]"><FaCameraRetro aria-hidden="true" /></span>
                      <span className="text-[12.5px] font-bold text-[#818cf8]">{busy === s.key ? 'Uploading…' : '+ Add photo'}</span>
                      <span className="text-[12px] text-muted">{s.tip}</span>
                      {pick}
                    </label>
                  ) : (
                    <div className="aspect-[16/10] flex flex-col items-center justify-center gap-[6px] text-muted text-[12px]"><FaRegImage aria-hidden="true" className="text-[18px]" />{s.tip}</div>
                  )}
                  <div className="flex items-center justify-between gap-2 p-[10px_12px] border-t border-dashed border-line-strong">
                    <span className="flex flex-col gap-[2px]"><b className="text-[13px] text-text">{s.label}</b><span className="text-[11.5px] text-muted">Required angle</span></span>
                    <span className="text-[12px] font-bold text-[#f87171]">Pending</span>
                  </div>
                </div>
              );
            })}
          </div>
          {msg && <span className="text-[12.5px] text-muted">{msg}</span>}
        </div>
      </section>
      {viewing && <PhotoViewer applicantId={data.id} slot={viewing.slot} photo={viewing.photo} onClose={() => { setViewing(null); reload(); }} />}
    </>
  );
}

function Application({ data, canEdit, onChanged, reload }) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState(null);
  const [msg, setMsg] = useState('');
  const lastLink = data.links.find((l) => l.stage === 'application');
  const form = data.application;
  const doneCount = Object.keys(form?.data?.sections_done ?? {}).length;
  const id = data.valid_id;
  const sendLink = async () => {
    setBusy(true); setMsg('');
    try { const r = await api.post(`/pipeline/applicants/${data.id}/links`, { origin: window.location.origin }); setLink(r.data); setMsg(r.message); onChanged('Applicant link sent.'); } catch (e) { setMsg(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  return (
    <>
      <Card>
        <SectionTitle>Applicant link</SectionTitle>
        <p className="m-0 text-[13px] text-muted">The applicant fills in the form and adds the ID through one private link (email code, no account). Details already known are filled in for them.</p>
        {lastLink && <span className="text-[12.5px] text-muted">Sent {fmtDateTime(lastLink.created_at)}{lastLink.opened_at ? ` · opened ${fmtDateTime(lastLink.opened_at)}` : ' · not opened yet'} · expires {fmtDate(lastLink.expires_at)}</span>}
        {canEdit && <Button variant="primary" className="w-max" busy={busy} onClick={sendLink}>{lastLink ? 'Resend link' : 'Send the Applicant link'}</Button>}
        {link && <span className="flex gap-2 items-center text-[12px]"><code className="break-all text-text">{link.url}</code><Button variant="outline" className="min-h-[32px]" onClick={() => navigator.clipboard?.writeText(link.url)}>Copy</Button></span>}
        {msg && <span className="text-[12.5px] text-muted">{msg}</span>}
      </Card>
      <Card>
        <SectionTitle right={<span className={`text-[12px] font-bold ${id ? 'text-[#16a34a]' : 'text-muted'}`}>{id ? (id.source === 'qr' ? 'Read automatically from the QR' : 'Typed by the applicant') : 'Not added yet'}</span>}>1 · Valid ID</SectionTitle>
        {id ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-[10px]">
            {[['ID type', id.id_type], ['ID number', id.id_number], ['Last name', id.last_name], ['First name', id.first_name], ['Birthdate', id.birthdate ? fmtDate(id.birthdate) : '—'], ['Address', 'Not in the QR · from the form']].map(([k, v]) => (
              <span key={k} className="flex justify-between gap-2 min-h-[38px] items-center px-3 rounded-[6px] border border-line bg-surface-subtle text-[13px]"><span className="text-muted">{k}</span><span className="text-text font-semibold">{v}</span>
                <span className={`text-[10.5px] font-extrabold ${k === 'Address' ? 'text-muted' : id.source === 'qr' ? 'text-[#16a34a]' : 'text-[#d97706]'}`}>{k === 'Address' ? 'TYPED' : id.source === 'qr' ? 'FROM QR' : 'CHECK'}</span></span>
            ))}
            {id.name_matches === false && <span className="sm:col-span-2"><Notice type="warning">The name on the ID does not match the applicant record. Check it before approving.</Notice></span>}
            {id.document_id && <button type="button" className="w-max bg-transparent border-0 p-0 text-[13px] font-bold text-accent cursor-pointer" onClick={() => openDocument(data.id, id.document_id).then(reload)}>Open the ID photo</button>}
          </div>
        ) : <p className="m-0 text-[13px] text-muted">PhilSys card and ePhilID are read from the QR. Driver's license, passport and UMID are typed by the applicant and checked by Admin.</p>}
      </Card>
      <Card>
        <SectionTitle right={<span className={`text-[12px] font-bold ${form?.submitted_at ? 'text-[#16a34a]' : 'text-[#d97706]'}`}>{form?.submitted_at ? `Signed ${fmtDateTime(form.submitted_at)}` : `${doneCount} of 9 sections filled`}</span>}>2 · Application form</SectionTitle>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          {['Personal details', 'Contact', 'Valid ID', 'Preferred location', 'Business experience', 'Source of funds', 'Ownership type', 'Character references', 'Declaration'].map((label, i) => {
            const key = ['personal', 'contact', 'valid_id', 'site', 'experience', 'funds', 'ownership', 'references', 'declaration'][i];
            const ok = form?.data?.sections_done?.[key];
            return <span key={key} className={`flex gap-2 items-center px-[10px] py-[9px] rounded-[6px] bg-surface-subtle text-[12.5px] ${ok ? 'text-text' : 'text-muted'}`}><b className={ok ? 'text-[#16a34a]' : 'text-muted'}>{ok ? '✓' : '○'}</b>{label}</span>;
          })}
        </div>
      </Card>
    </>
  );
}

/** Stage 5: the franchise agreement, e-signed by the applicant on the Applicant link, then by Admin for Franchise Titan. */
function Agreement({ data, canEdit, onChanged, reload }) {
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState(null);
  const [msg, setMsg] = useState('');
  const signed = data.signed.find((d) => d.kind === 'agreement');
  const item = data.stages.find((s) => s.key === 'payment')?.items?.find((i) => i.key === 'agreement');
  const lastLink = data.links.find((l) => l.stage === 'payment');
  const returned = data.stages.find((s) => s.key === 'payment')?.submission?.state === 'returned';
  const sendLink = async () => {
    setBusy(true); setMsg('');
    try { const r = await api.post(`/pipeline/applicants/${data.id}/links`, { origin: window.location.origin }); setLink(r.data); setMsg(r.message); onChanged('Agreement link sent.'); } catch (e) { setMsg(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  return (
    <Card>
      <SectionTitle right={<span className={`text-[12px] font-bold ${item?.done ? 'text-[#16a34a]' : 'text-[#d97706]'}`}>{item?.done ? (signed ? `E-signed · ${fmtDateTime(signed.signed_at)}` : 'Older record') : 'Not signed yet'}</span>}>Franchise agreement</SectionTitle>
      {signed && <SignedRow data={data} doc={signed} onOpened={reload} />}
      {signed && !(canEdit && returned) ? null
        : item?.done && !signed ? <p className="m-0 text-[13px] text-muted">{item.detail}.</p>
          : (
            <>
              <p className="m-0 text-[13px] text-muted">The system fills in the agreement (name, brand, approved site); the applicant signs it on their phone after a code sent to {data.applicant.email ?? 'their email'}.{signed ? ' Send a new link when the agreement itself must be signed again.' : ''}</p>
              {lastLink && <span className="text-[12.5px] text-muted">Last link: sent {fmtDateTime(lastLink.created_at)}{lastLink.opened_at ? ` · opened ${fmtDateTime(lastLink.opened_at)}` : ' · not opened yet'} · expires {fmtDate(lastLink.expires_at)}</span>}
              {canEdit && <Button variant="primary" className="w-max" busy={busy} onClick={sendLink}>{lastLink ? 'Resend link' : 'Send for e-signature'}</Button>}
              {link && <span className="flex gap-2 items-center text-[12px]"><code className="break-all text-text">{link.url}</code><Button variant="outline" className="min-h-[32px]" onClick={() => navigator.clipboard?.writeText(link.url)}>Copy</Button></span>}
              {msg && <span className="text-[12.5px] text-muted">{msg}</span>}
            </>
          )}
    </Card>
  );
}

/** `onOpened` reloads the record after the document was opened, so the review sees it at once. */
export function SignedRow({ data, doc, onOpened }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-[10px] p-3 rounded-[6px] border border-line bg-surface-subtle">
        <span className="flex gap-3 items-center min-w-0"><span aria-hidden="true" className="flex-none w-[44px] h-[56px] rounded-[6px] bg-white border border-line grid place-items-center text-[10px] font-extrabold text-[#161a2b]">PDF</span>
          <span className="flex flex-col gap-[2px] min-w-0"><b className="text-[13px] text-text">{{ loi: 'Letter of Intent', application: 'Application form', agreement: 'Franchise agreement' }[doc.kind]} · v{doc.version}</b>
            <span className="text-[11.5px] text-muted">{doc.method === 'esign' ? `E-signed ${fmtDateTime(doc.signed_at)} · code sent to ${doc.otp_contact ?? 'email'}` : `Paper copy uploaded ${fmtDateTime(doc.signed_at)}`}</span>
            {doc.countersigned_at && <span className="text-[11.5px] text-muted">Signed for Franchise Titan {fmtDateTime(doc.countersigned_at)}</span>}</span></span>
        <span className="flex items-center gap-[10px]">{doc.opened_by_me !== undefined && <span className={`text-[11.5px] font-bold ${doc.opened_by_me ? 'text-[#16a34a]' : 'text-muted'}`}>{doc.opened_by_me ? 'Opened' : 'Not opened'}</span>}
          <Button variant="outline" className="min-h-[36px]" onClick={() => (doc.method === 'paper' && doc.document_id ? openDocument(data.id, doc.document_id).then(() => onOpened?.()) : setOpen(true))}>Open</Button></span>
      </div>
      {open && <SignedViewer applicantId={data.id} doc={doc} onClose={() => { setOpen(false); onOpened?.(); }} />}
    </>
  );
}

function SignedList({ data, onOpened }) {
  if (!data.signed.length) return null;
  return <Card><SectionTitle>Signed documents</SectionTitle>{data.signed.map((d) => <SignedRow key={d.id} data={data} doc={d} onOpened={onOpened} />)}</Card>;
}

function SignedViewer({ applicantId, doc, onClose }) {
  const [full, setFull] = useState(null);
  useEffect(() => { api.get(`/pipeline/applicants/${applicantId}/signed/${doc.id}`).then((r) => setFull(r.data)).catch(() => {}); }, [applicantId, doc.id]);
  return (
    // On document.body (portal): centred on the whole window, above the side menu and header.
    createPortal(<div className="fixed inset-0 z-[200] bg-black/60 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={full?.title ?? 'Signed document'} onClick={onClose}>
      <div className="w-full max-w-[820px] max-h-[92vh] overflow-y-auto bg-[#eef0f6] text-[#161a2b] rounded-[8px] p-5 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-center gap-2"><b className="text-[17px]">{full?.title ?? { loi: 'Letter of Intent', application: 'Application form', agreement: 'Franchise agreement' }[doc.kind]} · v{doc.version}</b><button type="button" className="border-0 bg-transparent text-[24px] leading-none text-[#161a2b]! cursor-pointer" aria-label="Close" onClick={onClose}>×</button></div>
        {!full && <PaperSkeleton />}
        {full && (
          <>
            <FormalDocument doc={full} />
            <div className="text-[12px] text-[#5b6278] flex flex-col gap-1 border-t border-[#e1e4ee] pt-3">
              <span><b>Signature record</b> · {full.signer_name} · {fmtDateTime(full.signed_at)}</span>
              <span>Code sent to {full.otp_contact ?? '—'} · IP {full.signer_ip ?? '—'} · {String(full.signer_device ?? '').slice(0, 80)}</span>
              <span>Reference {full.reference} · SHA-256 {String(full.body_sha256 ?? '').slice(0, 24)}… (locked: a change makes a new version)</span>
            </div>
            <DownloadPdf doc={full} className="self-start min-h-[40px] px-4 rounded-[6px] border border-[#cfd4e2] bg-white text-[#161a2b] text-[13px] font-bold cursor-pointer" />
          </>
        )}
      </div>
    </div>, document.body)
  );
}

function SubmitBar({ data, stage, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sub = stage.submission;
  const missing = stage.items.filter((i) => !i.done);
  if (['orientation', 'training'].includes(stage.key) && sub?.state !== 'submitted' && missing.length) return <Notice type="info">{sub?.state === 'returned' ? `Returned by Admin: ${sub.remarks}. Correct the log in Activities; saving it sends the stage back to Admin.` : 'Nothing to submit here: completing the session in Activities sends this stage to Admin.'}</Notice>;
  if (sub?.state === 'submitted') return <Notice type="info">Submitted {fmtDateTime(sub.submitted_at)}. Admin reviews the whole stage once; you will be notified.</Notice>;
  const submit = async () => {
    setBusy(true); setError('');
    try { const r = await api.post(`/pipeline/applicants/${data.id}/submit`); onDone(r.message); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 p-[14px_18px] rounded-[8px] border border-[#6366f1]/50 bg-surface-subtle">
      <span className="text-[12.5px] text-muted">{missing.length ? `Submit unlocks when these are done: ${missing.map((i) => i.label).join(', ')}.` : 'Everything is ready. Admin reviews the whole stage once.'}</span>
      {error && <span className="text-[12.5px] text-[#ef4444] w-full">{error}</span>}
      <Button variant="primary" busy={busy} disabled={missing.length > 0} onClick={submit}>{sub?.state === 'returned' ? 'Resubmit stage for review' : 'Submit stage for review'}</Button>
    </div>
  );
}

/** One file of the review, at full size. Loading it is what records it as opened by this Admin. */
function ReviewFile({ applicantId, file, onLoaded }) {
  const [state, setState] = useState({});
  useEffect(() => {
    let gone = false; let made = '';
    const load = file.kind === 'signed'
      ? api.get(`/pipeline/applicants/${applicantId}/signed/${file.id}`).then((r) => ({ doc: r.data }))
      : fetchBlob(`/applicants/${applicantId}/documents/${file.id}/download`).then((blob) => { made = URL.createObjectURL(blob); return { url: made, pdf: blob.type === 'application/pdf' }; });
    load.then((next) => { if (gone) { if (made) URL.revokeObjectURL(made); return; } setState(next); onLoaded(file); })
      .catch((e) => { if (!gone) setState({ error: firstValidationMessage(e) }); });
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [applicantId, file.kind, file.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const wide = file.kind === 'signed' || state.pdf;
  return (
    <figure className={`m-0 min-w-0 flex flex-col gap-2 ${wide ? 'sm:col-span-2' : ''}`}>
      <figcaption className="text-[13.5px] font-semibold text-text">{file.label}</figcaption>
      {state.error ? <Notice type="error">{state.error}</Notice>
        : state.doc ? <div className="rounded-[8px] bg-[#eef0f6] text-[#161a2b] p-3"><FormalDocument doc={state.doc} /></div>
          : state.pdf ? <iframe src={state.url} title={file.label} className="w-full h-[70vh] rounded-[8px] border border-line bg-white" />
            : state.url ? <a href={state.url} target="_blank" rel="noreferrer" title="Open at full size"><img src={state.url} alt={file.label} className="block w-full max-h-[440px] rounded-[8px] border border-line bg-[#0b0f19] object-contain" /></a>
              : <span className={`ui-skeleton block w-full ${file.kind === 'signed' ? 'h-[420px]' : 'aspect-[16/10]'}`} role="status" aria-label={`Loading ${file.label}`} />}
    </figure>
  );
}

/** Every file of the stage in one window: seeing them here is enough to approve. */
function ReviewFiles({ applicantId, title, files, error, busy, blocked, approveLabel, onApprove, onClose }) {
  const [loaded, setLoaded] = useState({});
  const key = (f) => `${f.kind}-${f.id}`;
  const waiting = files.filter((f) => !loaded[key(f)]).length;
  useEffect(() => { const onKey = (e) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[200] bg-black/70 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={`Files · ${title}`} onClick={onClose}>
      <div className="w-full max-w-[940px] max-h-[92vh] flex flex-col border border-line rounded-[10px] bg-panel animate-[panel-in_.18s_ease-out]" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between gap-3 p-[14px_20px] border-b border-line">
          <span className="flex flex-col gap-[2px] min-w-0"><b className="text-[17px] text-text">{title}</b><span className="text-[12.5px] text-muted">{files.length} file{files.length === 1 ? '' : 's'} to review</span></span>
          <button type="button" aria-label="Close" onClick={onClose} className="flex-none w-[34px] h-[34px] rounded-[6px] border-0 bg-transparent text-muted text-[22px] leading-none cursor-pointer hover:text-text hover:bg-hover">×</button>
        </header>
        <div className="min-h-0 overflow-y-auto p-[18px_20px] grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-5">
          {files.map((f) => <ReviewFile key={key(f)} applicantId={applicantId} file={f} onLoaded={(x) => setLoaded((m) => ({ ...m, [key(x)]: true }))} />)}
        </div>
        <footer className="flex flex-wrap items-center justify-end gap-3 p-[14px_20px] border-t border-line">
          {(error || blocked) && <span className={`mr-auto text-[12.5px] ${error ? 'text-[#ef4444]' : 'text-muted'}`}>{error || blocked}</span>}
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button variant="approve" busy={busy} disabled={waiting > 0 || Boolean(blocked)} title={waiting ? 'The files are still loading' : undefined} onClick={onApprove}>{approveLabel}</Button>
        </footer>
      </div>
    </div>, document.body,
  );
}

function ReviewBox({ data, stage, onDone, reload }) {
  const [remarks, setRemarks] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const left = data.review?.unopened ?? 0;
  const files = data.review?.files ?? [];
  const [showFiles, setShowFiles] = useState(false);
  // Stage 5: Admin signs the applicant's e-signed agreement for Franchise Titan before approving.
  const agreement = stage.key === 'payment' ? data.signed.find((d) => d.kind === 'agreement' && d.method === 'esign') : null;
  const unsigned = Boolean(agreement) && !agreement.countersigned_at;
  const [signature, setSignature] = useState(null);
  const countersign = async () => {
    setBusy('sign'); setError('');
    try { const r = await api.post(`/pipeline/applicants/${data.id}/countersign`, { signature }); setSignature(null); onDone(r.message); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(''); }
  };
  const decide = async (decision) => {
    setBusy(decision); setError('');
    try {
      const r = await api.post(`/pipeline/applicants/${data.id}/review`, { decision, remarks });
      setShowFiles(false);
      onDone(r.message);
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(''); }
  };
  const label = { orientation: 'attendance', application: 'application', loi_site: 'LOI & site', payment: 'agreement', training: 'training' }[stage.key];
  return (
    <div className="border border-[#6366f1]/60 rounded-[8px] bg-panel p-[16px_18px] flex flex-col gap-3">
      <div className="flex justify-between items-center gap-2 flex-wrap"><b className="text-[15px] text-text">Admin review · {stage.label}</b>
        <span className="flex items-center gap-[12px]">
          {left > 0 && <span className="text-[12px] font-semibold text-[#d97706]">{left} not opened yet</span>}
          {files.length > 0 ? <Button variant="outline" className="min-h-[36px]" onClick={() => setShowFiles(true)}><FaRegEye aria-hidden="true" /> Open files ({files.length})</Button> : <span className="text-[12px] text-muted">No files to open</span>}
        </span></div>
      {unsigned && (
        <div className="flex flex-col gap-2 p-[14px] rounded-[8px] border border-line bg-surface-subtle">
          <b className="text-[14px] text-text">Sign for Franchise Titan</b>
          <span className="text-[12.5px] text-muted">Your signature goes beside the applicant's on the agreement. Needed before you approve.</span>
          <SignaturePad height={120} onChange={setSignature} />
          <Button variant="primary" className="w-max" busy={busy === 'sign'} disabled={!signature} onClick={countersign}>Sign the agreement</Button>
        </div>
      )}
      <label className="flex flex-col gap-[6px] text-[12px] font-semibold text-muted">Remarks (required for Return or Reject)
        <textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. The front photo is blurry; please retake it." className="border border-input-line rounded-[6px] bg-input-bg text-text text-[14px] p-[10px_12px] resize-y" />
      </label>
      {showFiles && (
        <ReviewFiles applicantId={data.id} title={stage.label} files={files} error={error} busy={busy === 'approve'} approveLabel={`Approve ${label}`}
          blocked={unsigned ? 'Close this and sign for Franchise Titan first.' : ''} onApprove={() => decide('approve')} onClose={() => { setShowFiles(false); reload(); }} />
      )}
      {error && !showFiles && <span className="text-[12.5px] text-[#ef4444]">{error}</span>}
      <div className="flex gap-2 flex-wrap">
        <Button variant="approve" className="flex-1" busy={busy === 'approve'} disabled={unsigned} title={left > 0 ? 'Shows the files first' : undefined} onClick={() => (left > 0 ? setShowFiles(true) : decide('approve'))}>Approve {label}</Button>
        <Button variant="return" busy={busy === 'return'} onClick={() => decide('return')}>Return to Sales</Button>
        <Button variant="reject" busy={busy === 'reject'} onClick={() => decide('reject')}>Reject</Button>
      </div>
      <span className="text-[11.5px] text-muted">Approving moves {data.name.split(' ')[0]} to the next stage and notifies {data.sales ?? 'Sales'}. Every decision is logged with your name and the time.</span>
    </div>
  );
}

function Activation({ data, isAdmin, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sent = Boolean(data.franchisee?.invite_sent_at);
  const cleared = data.clearance?.done !== false;
  const create = async () => {
    setBusy(true); setError('');
    try { const r = await api.post(`/pipeline/applicants/${data.id}/activate`, { redirect_to: `${window.location.origin}/reset-password` }); onDone(r.message); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const track = [['Branch created', data.branch ? 'Done' : sent ? 'When the invite is accepted' : '—'], ['Invite sent', sent ? fmtDateTime(data.franchisee.invite_sent_at) : '—'], ['Invite accepted', data.franchisee?.invite_accepted_at ? fmtDateTime(data.franchisee.invite_accepted_at) : '—'], ['Active franchisee', data.stage === 'active' ? 'Yes' : '—']];
  return (
    <>
      <Card>
        <SectionTitle right={<span className="text-[12px] text-muted">Built from the approved site · nothing to type</span>}>Branch preview</SectionTitle>
        <div className="p-4 rounded-[8px] bg-surface-subtle border border-line flex flex-col gap-1">
          <span className="text-[20px] font-extrabold text-text">{data.branch?.name ?? data.branch_preview.name ?? '—'}</span>
          <span className="text-[13px] text-muted">{data.branch?.address ?? data.branch_preview.address ?? '—'}</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[13.5px]">
          {[['Brand', data.brand], ['Franchisee', data.name], ['Sign-in email', data.applicant.email]].map(([k, v]) => <span key={k} className="flex flex-col gap-[3px]"><span className="text-[11px] font-bold tracking-[.06em] uppercase text-muted">{k}</span><span className="text-text">{v ?? '—'}</span></span>)}
        </div>
      </Card>
      <Card className={sent ? 'border-[#d97706]/50' : 'border-[#6366f1]/50'}>
        <SectionTitle right={<span className={`text-[12px] font-bold ${sent ? 'text-[#d97706]' : 'text-[#6366f1]'}`}>{data.stage === 'active' ? 'Active' : sent ? 'Invite sent · waiting for the franchisee' : cleared ? 'Ready to create' : 'Waiting for the payment clearance'}</span>}>Franchisee account</SectionTitle>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">{track.map(([t, w], i) => (
          <span key={t} className="flex flex-col gap-[5px]"><span className="h-[5px] rounded-[3px]" style={{ background: w !== '—' && !(i === 0 && !data.branch) ? '#22c55e' : 'var(--border)' }} /><span className="text-[12px] font-semibold text-text">{t}</span><span className="text-[11px] text-muted">{w}</span></span>
        ))}</div>
        <span className="text-[12.5px] text-muted">{sent ? 'The franchisee gets an email to set their own password. They become an Active franchisee when they sign in; the branch workspace (inventory, supply requests) opens for them.' : 'Creating the branch also makes the franchisee account and emails a sign-in invite. Admin never sees or sets the password.'}</span>
        {error && <span className="text-[12.5px] text-[#ef4444]">{error}</span>}
        {isAdmin && !sent && <Button variant="primary" className="w-max" busy={busy} disabled={!cleared} onClick={create}>Create branch and send invite</Button>}
        {isAdmin && sent && data.stage !== 'active' && <Link to="/users" className="text-[13px] font-semibold text-accent">Resend the invite from Users</Link>}
      </Card>
    </>
  );
}
