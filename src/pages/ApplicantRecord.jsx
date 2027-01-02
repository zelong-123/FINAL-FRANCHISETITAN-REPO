// The applicant's full record (redesign). One page for everyone:
//  - Sales fills in the current stage here (auto-saved; one Submit, locked until the checklist is complete);
//  - Admin reviews the whole stage once (every file opened first; Approve / Return / Reject);
//  - stage 7: Admin creates the branch and sends the franchisee invite.
// Canvas: "Applicant — full record", "Sales view", "7. Branch account & activation".
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { markNewsSeen } from '../lib/useRecordNews';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import FormalDocument, { DownloadPdf } from '../components/redesign/FormalDocument';
import { api, fetchBlob, firstValidationMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { Notice } from '../components/ApiUi';
import { readLastList } from '../lib/lastList';
import ProfileIcon from '../components/ProfileIcon';
import PaperSkeleton from '../components/redesign/PaperSkeleton';
import { SkeletonShape } from '../components/SkeletonView';
import { useSkeleton } from '../lib/skeletonContext';
import { sampleRecord } from '../lib/skeletonSamples';
import { FileRule, PsgcAddress, SignaturePad, WaitingChip, fmtDate, fmtDateTime } from '../components/redesign/ui';
import { ConfirmBox, Facts, FileBox, FileRow, Remark, Section, SidePanel, SmallButton, StageChips, TextAction, useSidePanel } from '../components/applicants/RecordParts';
import { FLAG, days, stageItems } from '../components/applicants/stages';
import RowMenu from '../components/RowMenu';
import { LuPanelRightClose, LuPanelRightOpen } from 'react-icons/lu';
import ContactLog from '../components/redesign/ContactLog';
import SectionTabs from '../components/redesign/SectionTabs';
import PaymentClearance from '../components/redesign/PaymentClearance';
import { FaArrowRightArrowLeft, FaCameraRetro, FaCheck, FaCircleCheck, FaChevronLeft, FaClipboardCheck, FaClipboardList, FaEllipsis, FaLock, FaRegCalendarCheck, FaRegCalendarPlus, FaRegCalendarXmark, FaRegCircle, FaRegClock, FaRegEnvelope, FaRegEye, FaRegHourglassHalf, FaRegIdCard, FaRegImage, FaRegPenToSquare, FaTriangleExclamation, FaUserXmark } from 'react-icons/fa6';
import EmptyArt from '../components/EmptyArt';
import useConfirm from '../components/ConfirmAction';

const refCache = { ref: null, brgy: new Map() };
const staffLocations = () => (refCache.ref ??= api.get('/ph-locations').then((r) => r.data));
const staffBarangays = (city) => {
  if (!refCache.brgy.has(city)) refCache.brgy.set(city, api.get(`/ph-locations/${encodeURIComponent(city)}/barangays`).then((r) => r.data));
  return refCache.brgy.get(city);
};
const SOURCE_LABEL = { gmail: 'Email', walk_in: 'Walk-in', call: 'SMS / call', other: 'Other' };
const sourceText = (i) => (i ? `${SOURCE_LABEL[i.source] ?? String(i.source ?? '').replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())} · ${i.submitted_via === 'form' ? 'Inquiry form' : 'Added by staff'}` : null);
const ICON_BUTTON = 'ui-focus flex-none grid place-items-center w-[34px] h-[34px] rounded-[6px] border border-line-strong bg-transparent text-text-secondary text-[13px] no-underline cursor-pointer transition-colors hover:text-text hover:bg-hover';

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
  const { role, user } = useAuth();
  const navigate = useNavigate();
  const [loaded, setData] = useState(null);
  const [error, setError] = useState('');
  // Opened from the monitoring panel: the stage that was open there is shown first.
  const location = useLocation();
  const [view, setView] = useState(location.state?.stage ?? null);
  const [toast, setToast] = useState('');
  const [picked, setSide] = useState(null); // the tab of the panel at the right
  const [showFiles, setShowFiles] = useState(false);
  const [writing, setWriting] = useState(false); // the note form at the bottom of that panel
  const composer = useRef(null);
  // Another applicant can be opened from here (the bell): the page starts again.
  useEffect(() => { setData(null); setView(location.state?.stage ?? null); setSide(null); setShowFiles(false); setWriting(false); setError(''); markNewsSeen('applicant', id).catch(() => {}); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  const load = useCallback(async () => {
    try { const r = await api.get(`/pipeline/applicants/${id}`); setData(r.data); setError(''); return r.data; } catch (e) { setError(firstValidationMessage(e)); return null; }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(''), 4000); return () => clearTimeout(t); }, [toast]);
  const [panel, setPanel] = useSidePanel(role === 'admin' && loaded?.stages.some((s) => s.state === 'current' && s.submission?.state === 'submitted'));
  if (error && !loaded) return <Notice type="error">{error}</Notice>;
  const waiting = !loaded;
  const data = loaded ?? sampleRecord(id, role); // the shape of the loading view
  const current = data.stages.find((s) => s.state === 'current');
  const shown = view === 'inquiry' ? null : data.stages.find((s) => s.key === view) ?? current ?? data.stages[data.stages.length - 1];
  // After a decision or a submit the stage in front of the user can be a new one: follow it.
  const done = (msg) => { setToast(msg); if (view && view === current?.key) setView(null); load(); };
  const sub = current?.submission;
  const isSales = role === 'sales';
  const isAdmin = role === 'admin';
  const canEdit = isSales && current && sub?.state !== 'submitted' && !data.closed;
  const reviewing = isAdmin && sub?.state === 'submitted' && !data.closed;
  const canNote = isSales && !data.closed;
  const files = data.review?.files ?? [];
  // The one main action of the header: log or book the session (stages 2 and 6), submit the stage, or open the files to review.
  const sess = current?.session;
  const links = current && sessionLinks(data, current);
  const what = current?.key === 'training' ? 'Training' : 'Orientation';
  const missing = current?.items.filter((i) => !i.done) ?? [];
  const bySession = ['orientation', 'training'].includes(current?.key);
  const documentCount = data.signed.length + (data.valid_id?.document_id ? 1 : 0) + data.site.photos.length;
  const side = picked ?? (reviewing && documentCount ? 'documents' : data.follow_ups.length ? 'notes' : 'history');
  const headerAction = data.closed ? null
    : reviewing && files.length > 0 ? (panel && side === 'documents' ? null : <button type="button" className="ui-btn ui-btn-sm rounded-[6px]! ui-btn-primary" onClick={() => setShowFiles(true)}><FaRegEye aria-hidden="true" /> Open files ({files.length})</button>)
      : sess?.can_log && isSales ? <Link to={links.focus} className="ui-btn ui-btn-sm rounded-[6px]! ui-btn-primary inline-flex no-underline"><FaClipboardCheck aria-hidden="true" /> Log attendance</Link>
        : sess?.can_book && (isSales || isAdmin) ? <Link to={links.book} className="ui-btn ui-btn-sm rounded-[6px]! ui-btn-secondary inline-flex no-underline"><FaRegCalendarPlus aria-hidden="true" /> Book {what}</Link>
          : canEdit && current.key !== 'activation' && !(bySession && missing.length) ? <SubmitButton data={data} sub={sub} missing={missing} onDone={done} /> : null;
  const steps = [{ key: 'inquiry', number: 1, short: 'Inquiry', state: 'done' }, ...data.stages];
  const selected = view === 'inquiry' ? 'inquiry' : shown?.key;
  const a = data.applicant;
  const meta = [['Brand', data.brand ?? 'No brand yet'], ['Handled by', data.sales ?? 'nobody yet'], ['Waiting on', data.waiting_on && <WaitingChip who={data.waiting_on} />],
    ['In this stage', days(data.days_in_stage)], ['Applicant since', fmtDate(a.created_at)]].filter(([, v]) => v);
  const writeNote = () => {
    setPanel(true); setSide('notes'); setWriting(true);
    setTimeout(() => { composer.current?.scrollIntoView({ block: 'nearest' }); composer.current?.querySelector('select')?.focus({ preventScroll: true }); }, panel ? 30 : 280);
  };

  return (
    <div className="page-container w-full box-border">
      {toast && <div role="status" className="fixed bottom-5 right-5 lg:right-[376px] z-50 px-4 py-3 rounded-[6px] bg-[#16a34a] text-white text-[14px] font-semibold shadow-xl">{toast}</div>}
      <SkeletonShape when={waiting} label="Loading the record" className="flex flex-col lg:flex-row lg:items-start">
        <div className="flex-1 min-w-0 px-[14px] min-[861px]:pl-[34px] min-[861px]:pr-[22px] pt-[12px] pb-[24px] flex flex-col gap-[14px]">
          <SectionTabs set="applicants" />

          {/* The name and the buttons stay in view while the page scrolls. */}
          <header className="lg:sticky lg:top-[var(--header-height,72px)] z-[5] py-[8px] flex flex-wrap items-center gap-x-[12px] gap-y-[10px] lg:bg-[color-mix(in_srgb,var(--bg)_90%,transparent)] lg:backdrop-blur-[8px]">
            <Link to={`/applicants${readLastList(user?.id)?.search ?? ''}`} state={{ back: true }} aria-label="Back to Applicants" title="Back to Applicants" className={`${ICON_BUTTON} border-transparent -ml-[8px] -mr-[4px]`}><FaChevronLeft aria-hidden="true" /></Link>
            <ProfileIcon size={42} />
            <div className="flex-[1_1_200px] min-w-0 flex flex-wrap items-baseline gap-x-[10px]">
              <h1 className="m-0 text-[20px] leading-tight font-bold text-text break-words">{data.name}</h1>
              {data.flag && <span className={`text-[13px] font-medium ${FLAG[data.flag] ?? 'text-muted'}`}>{data.flag}</span>}
              {data.closed && <span className="text-[13px] font-medium text-[#ef4444]">Closed</span>}
              {data.stage === 'active' && <span className="text-[13px] font-medium text-[#22c55e]">Active franchisee</span>}
            </div>
            <div className="flex flex-wrap items-center gap-[8px]">
              {headerAction}
              {canNote && <button type="button" onClick={writeNote} className="ui-btn ui-btn-sm rounded-[6px]! ui-btn-secondary"><FaRegPenToSquare aria-hidden="true" /> Log note</button>}
              {a.email && <a href={`mailto:${a.email}`} aria-label={`Email ${a.email}`} title={`Email ${a.email}`} className={ICON_BUTTON}><FaRegEnvelope aria-hidden="true" /></a>}
              <RowMenu label="More actions" name={`for ${data.name}`} icon={<FaEllipsis aria-hidden="true" />} className={ICON_BUTTON} items={[{ label: 'Open Application Detail', run: () => navigate(`/applicants/${data.id}/detail`) }, ...(sess && !sess.id ? [] : [{ label: 'Open in Activities', run: () => navigate(`/activities?applicant=${data.id}`) }])]} />
              <button type="button" aria-expanded={panel} aria-controls="record-side-panel" aria-label={panel ? 'Hide the side panel' : 'Show the side panel'} title={panel ? 'Hide the side panel' : 'Show the side panel'} onClick={() => setPanel(!panel)} className={ICON_BUTTON}>{panel ? <LuPanelRightClose aria-hidden="true" className="text-[16px]" /> : <LuPanelRightOpen aria-hidden="true" className="text-[16px]" />}</button>
            </div>
          </header>
          <dl className="m-0 flex flex-wrap gap-x-[24px] gap-y-[5px] text-[13px]">
            {meta.map(([k, v]) => <div key={k} className="flex gap-[6px]"><dt className="text-muted">{k}:</dt><dd className="m-0 font-medium text-text [&_span]:font-medium!">{v}</dd></div>)}
          </dl>
          <StageChips steps={steps} selected={selected} onPick={setView} />

          <main key={selected} className="ui-fade min-w-0 pt-[14px] border-t border-line flex flex-col gap-[12px]">
            {shown?.state === 'locked' && (
              <p className="m-0 flex items-center gap-[9px] text-[13px] text-text-secondary"><FaLock aria-hidden="true" className="flex-none text-[12px] text-muted" />This stage is locked. It opens after {before(data, shown)} is approved.</p>
            )}
            <div className={`flex flex-col gap-[12px] ${shown?.state === 'locked' ? 'opacity-45 select-none' : ''}`}>
              {view === 'inquiry' ? <InquiryView data={data} />
                : shown && <StageView data={data} stage={shown} role={role} canEdit={canEdit && shown.state === 'current'} onChanged={done} reload={load} />}
              {shown?.state === 'current' && current.key === 'activation' && <Activation data={data} isAdmin={isAdmin} onDone={done} />}
              <Section title="Applicant details">
                <Facts rows={[['Mobile', a.phone], ['Email', a.email], ['Current residence', a.residence], ['Preferred location', a.preferred], ['Inquiry source', sourceText(data.inquiry)],
                  ['Inquired on', data.inquiry?.inquiry_date ? fmtDate(data.inquiry.inquiry_date) : null], ['Applicant code', data.code]]} />
              </Section>
            </div>
          </main>
          {error && <Notice type="error">{error}</Notice>}
        </div>

        <SidePanel data={data} tab={side} onTab={setSide} shown={panel} documentCount={documentCount}
          documents={<Documents data={data} files={files} unopened={reviewing ? data.review?.unopened ?? 0 : null} onOpenAll={() => setShowFiles(true)} reload={load} />}
          footer={reviewing ? <ReviewBox data={data} stage={current} onDone={done} reload={load} showFiles={showFiles} setShowFiles={setShowFiles} />
            : canNote ? (
              <div ref={composer}>
                {writing ? (
                  <div className="ui-fade flex flex-col gap-[9px]">
                    <span className="flex justify-between items-baseline"><span className="text-[13px] font-medium text-text">Log note</span><TextAction onClick={() => setWriting(false)}>Cancel</TextAction></span>
                    <ContactLog key={data.id} compact path={`/applicants/${data.id}/follow-ups`} onSaved={() => { setWriting(false); setSide('notes'); done('Note logged.'); }} />
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-3"><span className="text-[12.5px] text-muted">{data.follow_ups[0] ? `Last contact ${fmtDate(data.follow_ups[0].contacted_at)}` : 'No contact logged yet'}</span><SmallButton onClick={writeNote}>Log note</SmallButton></div>
                )}
              </div>
            ) : null} />
      </SkeletonShape>
    </div>
  );
}

/** The stage that has to be approved first, as the user reads it. */
const before = (data, stage) => { const i = data.stages.findIndex((s) => s.key === stage.key); const s = data.stages[i - 1]; return s ? `stage ${s.number}, ${s.label},` : 'the stage before it'; };

/** Stage 1: how the lead came in (read only). */
function InquiryView({ data }) {
  const i = data.inquiry;
  const rows = i ? [
    ['Source', sourceText(i)], ['Inquired on', fmtDate(i.inquiry_date ?? i.created_at)], ['Brand of interest', i.brand], ['Budget', i.budget_range],
    ['Preferred location', i.preferred_text], ['Lead code', i.lead_code],
    ['Endorsed to', i.endorsed_to], ['Message', i.message],
  ].filter(([, v]) => v) : [];
  return (
    <section className="border border-line rounded-[6px] bg-panel p-[16px] flex flex-col gap-[14px]">
      <StageHead title="1. Inquiry" text="How the lead came in, before it became an applicant." label="Done" tone="done" />
      {rows.length ? <Facts rows={rows} /> : <EmptyArt small art="people" title="No *inquiry* on file" text="This older record was added directly as an applicant." />}
    </section>
  );
}

const STATE_TONE = { done: 'text-[#22c55e]', current: 'text-primary-text', review: 'text-[#fbbf24] light:text-[#b45309]', returned: 'text-[#fbbf24] light:text-[#b45309]', locked: 'text-muted' };
const StageHead = ({ title, text, note, label, tone }) => (
  <div className="flex justify-between items-start gap-3">
    <div className="min-w-0"><h2 className="m-0 text-[16px] leading-tight font-semibold text-text">{title}</h2><p className="m-[4px_0_0] text-[13px] text-muted max-w-[78ch]">{text}</p>{note && <span className="text-[12px] text-muted">{note}</span>}</div>
    <span className={`flex-none text-[13px] font-medium ${STATE_TONE[tone]}`}>{label}</span>
  </div>
);

const DESCR = {
  orientation: 'One session with the assigned Sales user. The brand is confirmed after attendance.',
  application: 'The application form and one valid ID, sent by the applicant.',
  loi_site: 'The signed Letter of Intent and the proposed site with 4 photos.',
  payment: 'Signed by the applicant, then by Admin. Payment is made outside the system.',
  training: 'One crew training session for the chosen brand.',
  activation: 'Admin creates the branch and invites the franchisee.',
};
/** The session of stages 2 and 6 at a glance: its own icon and colour for each status. */
const SESSION = {
  'Not booked': [FaRegCalendarXmark, 'text-[#fbbf24] light:text-[#b45309]', 'Not scheduled', 'Set a schedule first. Activities opens after that.'],
  'Awaiting approval': [FaRegHourglassHalf, 'text-[#fbbf24] light:text-[#b45309]', 'Awaiting approval', 'The applicant is emailed once Admin approves it.'],
  Scheduled: [FaRegCalendarCheck, 'text-[#60a5fa]', 'Scheduled', 'Attendance opens when the session starts.'],
  'In session': [FaRegClock, 'text-[#22c55e]', 'In session now', 'Attendance can be logged now.'],
  'Needs log': [FaClipboardList, 'text-[#fbbf24] light:text-[#b45309]', 'Needs log', 'Log it by the end of the next working day.'],
  'Log overdue': [FaTriangleExclamation, 'text-[#f87171] light:text-[#c9374a]', 'Log overdue', 'Only Did not attend can be logged now.'],
  'Did Not Attend': [FaUserXmark, 'text-[#f87171] light:text-[#c9374a]', 'Did not attend', 'Set a new schedule.'],
  'Waiting for Admin': [FaCircleCheck, 'text-[#22c55e]', 'Attended', 'Admin verifies the attendance.'],
  Verified: [FaCircleCheck, 'text-[#22c55e]', 'Attended', ''],
};
const WHO = { sales: 'Sales', applicant: 'Applicant', admin: 'Admin', system: 'System' };

function StageView({ data, stage, role, canEdit, onChanged, reload }) {
  const sub = stage.submission;
  const locked = stage.state === 'locked';
  const items = stageItems(stage);
  const chip = stage.state === 'done' ? ['Done', 'done'] : locked ? ['Locked', 'locked']
    : sub?.state === 'submitted' ? ['In review', 'review'] : sub?.state === 'returned' ? ['Returned', 'returned'] : ['In progress', 'current'];
  const ready = items.filter((i) => i.done).length;
  const sess = stage.state === 'current' ? stage.session : null;
  // What stands at the right of a checklist row, in words. The buttons are under the list.
  const rowState = (i) => {
    if (locked) return null;
    if (i.key === 'session' && sess) return <span className={`flex-none text-[12.5px] font-medium ${SESSION[sess.status]?.[1] ?? 'text-muted'}`}>{SESSION[sess.status]?.[2] ?? sess.status}</span>;
    return !i.done && i.by && i.by !== 'sales' ? <span className="flex-none text-[12.5px] text-muted">{WHO[i.by]}</span> : null;
  };
  return (
    <>
      <section className="border border-line rounded-[6px] bg-panel p-[16px] flex flex-col gap-[13px]">
        <StageHead title={`${stage.number ? `${stage.number}. ` : ''}${stage.label}`} text={DESCR[stage.key]} label={chip[0]} tone={chip[1]}
          note={stage.state === 'done' && sub?.reviewed_at && (sub.older_record ? 'Older record' : `Approved${sub.reviewed_by ? ` by ${sub.reviewed_by}` : ''} · ${fmtDate(sub.reviewed_at)}`)} />
        {stage.state === 'current' && sub?.state === 'returned' && <Remark>Returned by {sub.reviewed_by ?? 'Admin'}: {sub.remarks}</Remark>}
        <span className="flex justify-between items-baseline gap-2 -mb-[5px] text-[13px]">
          <span className="font-medium text-text">{locked ? 'What this stage will need' : 'Checklist'}</span>
          {!locked && <span className="text-[12.5px] text-muted">{ready} of {items.length} ready</span>}
        </span>
        <ul className="m-0 p-0 list-none border border-line rounded-[6px] divide-y divide-line">
          {items.map((i, n) => {
            const booked = i.key === 'session' && sess ? SESSION[sess.status] : null;
            const Icon = locked ? FaLock : booked ? booked[0] : i.done ? FaCircleCheck : FaRegCircle;
            const tone = locked ? 'text-muted' : booked ? booked[1] : i.done ? 'text-[#22c55e]' : 'text-muted';
            const detail = locked ? '' : booked ? (sess.starts_at ? fmtDateTime(sess.starts_at) : '') : i.detail;
            return (
              <li key={i.key ?? n} className="flex items-center gap-[12px] min-h-[52px] p-[8px_14px]">
                <Icon aria-hidden="true" className={`flex-none text-[16px] ${tone}`} />
                <span className="flex-1 min-w-0 flex flex-col gap-[2px]"><span className={`text-[13.5px] font-medium ${locked ? 'text-muted' : 'text-text'}`}>{booked ? i.title ?? i.label : i.label}</span>{detail && <span className={`text-[12.5px] ${booked ? 'text-text-secondary' : 'text-muted'}`}>{detail}</span>}</span>
                {rowState(i)}
              </li>
            );
          })}
        </ul>
        {sess && <SessionActions data={data} stage={stage} role={role} />}
        {canEdit && stage.key !== 'activation' && <SubmitNote stage={stage} items={items} />}
        {role === 'sales' && stage.state === 'current' && sub?.state === 'submitted' && !sess && <span className="text-[12.5px] text-muted">Submitted {fmtDateTime(sub.submitted_at)}. Admin reviews it next.</span>}
      </section>
      {stage.key === 'loi_site' && !locked && <LoiSite data={data} canEdit={canEdit} role={role} onChanged={onChanged} reload={reload} />}
      {stage.key === 'application' && !locked && <Application data={data} canEdit={canEdit} onChanged={onChanged} reload={reload} />}
      {stage.key === 'payment' && !locked && <Agreement data={data} canEdit={canEdit} onChanged={onChanged} reload={reload} />}
      {['payment', 'training', 'activation'].includes(stage.key) && !locked && <PaymentClearance data={data} role={role} onDone={onChanged} reload={reload} />}
    </>
  );
}

/** Under the checklist of stages 2 and 6: the step to take for the session. Activities stays locked while
 * nothing is scheduled: it would have nothing to show for this applicant. */
function SessionActions({ data, stage, role }) {
  const s = stage.session;
  const { focus, book } = sessionLinks(data, stage);
  const missed = data.missed_sessions?.[stage.key] ?? 0;
  const canBook = s.can_book && ['sales', 'admin'].includes(role) && !data.closed;
  const canLog = s.can_log && role === 'sales' && !data.closed;
  const link = 'ui-btn ui-btn-sm rounded-[6px]! inline-flex no-underline';
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-[14px] gap-y-[10px]">
      <span className={`text-[12.5px] ${missed > 1 ? 'text-[#fbbf24] light:text-[#b45309]' : 'text-muted'}`}>{missed > 1 ? `Did not attend ${missed} times. Contact the applicant before setting a new schedule.` : SESSION[s.status]?.[3]}</span>
      <span className="flex flex-wrap gap-[8px]">
        {!canLog && (s.id ? <Link to={focus} className={`${link} ui-btn-secondary`}>Open Activities</Link>
          : <button type="button" disabled title="Nothing is scheduled yet" className={`${link} ui-btn-secondary`}><FaLock aria-hidden="true" className="text-[10px]" /> Open Activities</button>)}
        {canLog ? <Link to={focus} className={`${link} ui-btn-primary`}>Log attendance</Link>
          : canBook && <Link to={book} className={`${link} ui-btn-primary`}>{s.id ? 'Reschedule' : 'Schedule'}</Link>}
      </span>
    </div>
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

/** The Documents tab: signed papers and the ID as rows, the site photos as pictures. `unopened` (Admin, reviewing) = how many files are left to open. */
function Documents({ data, files, unopened, onOpenAll, reload }) {
  const [viewing, setViewing] = useState(null);
  const { photos, photo_ids: ids, slots } = data.site;
  const id = data.valid_id?.document_id;
  const seen = files.find((f) => f.kind === 'document' && Number(f.id) === Number(id));
  const shots = slots.map((slot) => ({ slot, photo: photos.find((p) => Number(p.id) === Number(ids?.[slot.key])) })).filter((x) => x.photo);
  return (
    <div className="flex flex-col gap-[10px]">
      {unopened !== null && files.length > 0 && (
        <div className="flex items-center justify-between gap-3 pb-[6px]">
          <span className={`text-[12.5px] ${unopened ? 'text-[#fbbf24] light:text-[#b45309]' : 'text-muted'}`}>{unopened ? `${unopened} not opened yet` : 'All files opened'}</span>
          <SmallButton onClick={onOpenAll}><FaRegEye aria-hidden="true" /> Open files ({files.length})</SmallButton>
        </div>
      )}
      {(data.signed.length > 0 || id) && (
        <>
          <span className="px-[2px] text-[12px] text-muted">Signed documents and ID</span>
          <FileBox>
            {data.signed.map((d) => <SignedRow key={d.id} boxed={false} data={data} doc={d} onOpened={reload} />)}
            {id && <FileRow icon={FaRegIdCard} name="Valid ID photo" sub={data.valid_id.id_type} opened={unopened !== null ? seen?.opened : undefined} onOpen={() => openDocument(data.id, id).then(reload)} />}
          </FileBox>
        </>
      )}
      {shots.length > 0 && (
        <>
          <span className="flex justify-between px-[2px] pt-[12px] text-[12px] text-muted"><span>Site photos</span>{unopened !== null && <span>{shots.filter((x) => x.photo.opened_by_me).length} of {shots.length} opened</span>}</span>
          <div className="grid grid-cols-2 gap-[8px]">
            {shots.map(({ slot, photo }) => (
              <button key={slot.key} type="button" aria-label={`Open ${slot.label} photo`} onClick={() => setViewing({ slot, photo })} className="ui-focus p-0 rounded-[6px] border border-line bg-surface-subtle text-left overflow-hidden cursor-pointer transition-colors hover:border-line-strong">
                <span className="relative block h-[78px] bg-[#0b0f19]"><SiteThumb applicantId={data.id} documentId={photo.id} alt="" /></span>
                <span className="flex items-center justify-between gap-[6px] p-[6px_9px] text-[12px]"><span className="font-medium text-text truncate">{slot.label}</span>{unopened !== null && photo.opened_by_me && <FaCheck role="img" aria-label="Opened" className="flex-none text-[10px] text-muted" />}</span>
              </button>
            ))}
          </div>
        </>
      )}
      {viewing && <PhotoViewer applicantId={data.id} slot={viewing.slot} photo={viewing.photo} onClose={() => { setViewing(null); reload(); }} />}
    </div>
  );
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
          : url ? <img src={url} alt={slot.label} className="max-h-[80vh] max-w-full rounded-[6px] object-contain" />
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
  const [loiMsg, setLoiMsg] = useState('');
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
    setBusy('link'); setLoiMsg('');
    try { const r = await api.post(`/pipeline/applicants/${data.id}/links`, { origin: window.location.origin }); setLink(r.data); setLoiMsg(r.message); reload(); } catch (e) { setLoiMsg(firstValidationMessage(e)); } finally { setBusy(''); }
  };
  const paper = async (file) => {
    if (!file) return;
    setBusy('paper'); setLoiMsg('');
    const form = new FormData(); form.set('file', file);
    try { await api.post(`/pipeline/applicants/${data.id}/loi/paper`, form); onChanged('Signed LOI uploaded.'); } catch (e) { setLoiMsg(firstValidationMessage(e)); } finally { setBusy(''); }
  };
  const nearby = site.nearby;
  const [confirm, question] = useConfirm();
  return (
    <>
      {question}
      <Section title="Letter of Intent" right={loi ? <span className="text-[#22c55e]">{loi.method === 'esign' ? 'E-signed' : 'Paper copy'} · {fmtDateTime(loi.signed_at)}</span> : 'Not signed yet'}>
        {loi && data.loi_outdated && <Remark>The proposed site changed after this LOI was signed. The applicant must sign it again with the new address.</Remark>}
        {loi && <SignedRow data={data} doc={loi} onOpened={reload} />}
        {canSign ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-[14px]">
            <div className="flex flex-col gap-2 p-[13px_14px] rounded-[6px] border border-line-strong">
              <span className="text-[13.5px] font-medium text-text">{loi ? 'Send a new e-sign link' : 'Send an e-sign link'}</span>
              <span className="text-[12px] text-muted">The applicant signs on their phone. The link goes to {data.applicant.email ?? 'their email'}.</span>
              {lastLink && <span className="text-[12px] text-muted">Last link: sent {fmtDateTime(lastLink.created_at)}{lastLink.opened_at ? ` · opened ${fmtDateTime(lastLink.opened_at)}` : ' · not opened yet'}</span>}
              <SmallButton variant="primary" className="w-max" busy={busy === 'link'} disabled={!site.text} onClick={() => confirm(linkQuestion(data, 'The applicant reads and e-signs the LOI on it.', lastLink, sendLink))}>{lastLink ? 'Resend link' : 'Send link'}</SmallButton>
              {!site.text && <span className="text-[12px] text-[#fbbf24] light:text-[#b45309]">Fill in the proposed site first.</span>}
              {link && (
                <div className="flex flex-col gap-1 text-[12px]"><span className="text-muted">Also share by Viber:</span>
                  <span className="flex gap-2 items-center"><code className="text-[11.5px] break-all text-text">{link.url}</code><SmallButton variant="outline" className="min-h-[32px]" onClick={() => navigator.clipboard?.writeText(link.url)}>Copy</SmallButton></span></div>
              )}
            </div>
            <div className="flex flex-col gap-2 p-[14px] rounded-[6px] border border-line">
              <span className="text-[13.5px] font-medium text-text">Upload a signed copy</span>
              <span className="text-[12px] text-muted">For an LOI signed on paper.</span>
              <label className="w-max"><span className="inline-flex items-center min-h-[34px] px-[14px] rounded-[6px] border border-line-strong text-[12.5px] font-semibold text-text cursor-pointer transition-colors hover:bg-hover">{busy === 'paper' ? 'Uploading…' : 'Choose file'}</span>
                <input type="file" accept="application/pdf,image/png,image/jpeg" className="hidden" onChange={(e) => paper(e.target.files?.[0])} /></label>
              <FileRule />
            </div>
          </div>
        ) : !loi && <p className="m-0 text-[13px] text-muted">Not signed yet{lastLink ? ` · link sent ${fmtDateTime(lastLink.created_at)}${lastLink.opened_at ? ', opened' : ', not opened'}` : ''}.</p>}
        {loiMsg && <span role="status" className="text-[12.5px] text-text-secondary">{loiMsg}</span>}
      </Section>

      <Section title="Proposed site" right={site.complete ? <span className="text-[#22c55e]">Complete</span> : canEdit ? saved || 'Changes save automatically' : 'Not complete yet'}>
        {site.same_site?.length > 0 && <Remark>Same address as {site.same_site.map((x) => `${x.name}${x.brand ? ` (${x.brand})` : ''}`).join(', ')}. Check it before continuing.</Remark>}
        <div className="flex flex-col gap-[14px] [&_label]:font-normal! [&_input]:min-h-[38px]! [&_input]:text-[13.5px]!">
          {canEdit ? (
            <>
              <PsgcAddress value={loc} errors={errors} loadReference={staffLocations} loadBarangays={staffBarangays}
                onChange={(l) => { setLoc(l); if (fullLoc(l)) save({ location: l }); }} />
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="flex flex-col gap-[6px] text-[12px] text-muted">Site type
                  <select value={type} onChange={(e) => { setType(e.target.value); save({ site_type: e.target.value }); }} className="min-h-[38px] px-3 rounded-[6px] border border-input-line bg-input-bg text-text text-[13.5px]">
                    <option value="">Choose</option>{site.types.map((t) => <option key={t}>{t}</option>)}</select></label>
                <label className="flex flex-col gap-[6px] text-[12px] text-muted">Floor area (sqm)
                  <input inputMode="decimal" value={area} onChange={(e) => setArea(e.target.value)} onBlur={() => area !== '' && save({ floor_area_sqm: area })} className="min-h-[38px] px-3 rounded-[6px] border border-input-line bg-input-bg text-text text-[13.5px]" />
                  <span className={`inline-flex items-center gap-[5px] text-[11.5px] font-medium ${site.min_area && Number(area) >= site.min_area ? 'text-[#4ade80]' : 'text-muted'}`}>{site.min_area && Number(area) >= site.min_area && <FaCircleCheck aria-hidden="true" className="text-[10px]" />}{site.min_area ? `${data.brand} needs at least ${site.min_area} sqm` : 'No minimum set for this brand'}</span>
                  {errors.floor_area_sqm && <span className="text-[12px] text-[#ef4444]">{errors.floor_area_sqm[0]}</span>}</label>
                <div className="flex flex-col gap-[6px] text-[12px] text-muted">{data.brand ?? 'Same-brand'} branches nearby
                  <span className={`min-h-[38px] flex items-center px-3 rounded-[6px] border border-line bg-surface-subtle text-[13.5px] ${nearby ? 'text-text' : 'text-muted'}`}>{nearby ? `${nearby.barangay ? nearby.barangay : 'None'} in ${nearby.barangay_name ?? 'this barangay'} · ${nearby.city} in ${nearby.city_name}` : 'Pick a barangay first'}</span>
                </div>
              </div>
            </>
          ) : (
            <Facts rows={[['Address', site.text ?? '—'], ['Site type', site.site_type ?? '—'], ['Floor area', site.floor_area_sqm ? `${site.floor_area_sqm} sqm${site.min_area ? ` (${data.brand} minimum: ${site.min_area})` : ''}` : '—'],
                [`${data.brand ?? 'Same-brand'} branches nearby`, nearby ? `${nearby.barangay || 'None'} in ${nearby.barangay_name} · ${nearby.city} in ${nearby.city_name}` : '—']]} />
          )}
        </div>

        <div className="@container/photos flex flex-col gap-[10px]">
          <div className="flex flex-wrap justify-between items-baseline gap-2">
            <span className="flex flex-wrap items-baseline gap-x-[10px]"><span className="text-[13px] font-medium text-text">Site photos</span><span className="text-[12px] text-muted">JPG or PNG, up to 5 MB</span></span>
            <span className="tabular-nums text-[12.5px] text-muted">{site.slots.filter((s) => site.photos.some((p) => Number(p.id) === Number(site.photo_ids?.[s.key]))).length} of {site.slots.length} uploaded</span>
          </div>
          <div className="grid grid-cols-2 @min-[680px]/photos:grid-cols-4 gap-[12px]">
            {site.slots.map((s) => {
              const photo = site.photos.find((p) => Number(p.id) === Number(site.photo_ids?.[s.key])) ?? null;
              const pick = canEdit && (
                <input type="file" accept="image/png,image/jpeg" capture="environment" className="sr-only" onChange={(e) => upload(s.key, e.target.files?.[0])} />
              );
              return photo ? (
                <div key={s.key} className="rounded-[6px] border border-line bg-surface-subtle overflow-hidden flex flex-col">
                  <button type="button" onClick={() => setViewing({ slot: s, photo })} className="relative block w-full aspect-[16/10] p-0 border-0 bg-[#0b0f19] cursor-zoom-in" aria-label={`Open ${s.label} photo`}>
                    <SiteThumb applicantId={data.id} documentId={photo.id} alt={s.label} />
                    <span className="absolute top-[8px] right-[8px] inline-flex items-center gap-[5px] px-[8px] py-[3px] rounded-[6px] bg-[rgba(10,14,24,.78)] text-[#4ade80] text-[11px] font-medium"><FaCircleCheck aria-hidden="true" /> Uploaded</span>
                  </button>
                  <div className="flex-1 flex flex-col justify-between gap-[8px] p-[9px_10px]">
                    <span className="flex flex-col gap-[2px] min-w-0"><span className="text-[13px] font-medium text-text">{s.label}</span><span className="text-[11.5px] text-muted truncate">{photo.original_name}{role === 'admin' ? (photo.opened_by_me ? ' · opened' : ' · not opened yet') : ''}</span></span>
                    <span className="flex flex-wrap gap-[4px]">
                      <button type="button" onClick={() => setViewing({ slot: s, photo })} className="inline-flex items-center gap-[6px] h-[30px] px-[10px] rounded-[6px] border border-line bg-panel text-text text-[12px] font-medium cursor-pointer hover:border-line-strong"><FaRegEye aria-hidden="true" /> View</button>
                      {canEdit && <label className="inline-flex items-center gap-[6px] h-[30px] px-[10px] rounded-[6px] text-accent text-[12px] font-medium cursor-pointer hover:bg-hover"><FaArrowRightArrowLeft aria-hidden="true" className="text-[10px]" />{busy === s.key ? 'Uploading…' : 'Replace'}{pick}</label>}
                    </span>
                  </div>
                </div>
              ) : (
                <div key={s.key} className="min-h-[118px] rounded-[6px] border border-dashed border-line-strong overflow-hidden flex">
                  {canEdit ? (
                    <label className="flex-1 flex flex-col items-center justify-center gap-[4px] p-[12px] text-center cursor-pointer transition-colors hover:bg-hover focus-within:outline focus-within:outline-2 focus-within:outline-primary-text">
                      <FaCameraRetro aria-hidden="true" className="mb-[3px] text-[18px] text-primary-text" />
                      <b className="text-[13px] font-medium text-text">{busy === s.key ? 'Uploading…' : s.label}</b>
                      <span className="text-[12px] text-muted">{s.tip}</span>
                      {pick}
                    </label>
                  ) : (
                    <div className="flex-1 flex flex-col items-center justify-center gap-[4px] p-[12px] text-center"><FaRegImage aria-hidden="true" className="mb-[3px] text-[18px] text-muted" /><b className="text-[13px] font-medium text-text">{s.label}</b><span className="text-[12px] text-muted">Not uploaded yet</span></div>
                  )}
                </div>
              );
            })}
          </div>
          {msg && <span className="text-[12.5px] text-muted">{msg}</span>}
        </div>
      </Section>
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
  const [confirm, question] = useConfirm();
  return (
    <>
      <Section title="Applicant link" right={lastLink ? (lastLink.opened_at ? 'Opened by the applicant' : 'Not opened yet') : 'Not sent yet'}>
        {!lastLink && <p className="m-0 text-[13px] text-muted">The applicant fills in the form and adds the ID through one private link.</p>}
        {lastLink && <span className="text-[12.5px] text-muted">Sent {fmtDateTime(lastLink.created_at)}{lastLink.opened_at ? ` · opened ${fmtDateTime(lastLink.opened_at)}` : ' · not opened yet'} · expires {fmtDate(lastLink.expires_at)}</span>}
        {canEdit && <SmallButton variant="primary" className="w-max" busy={busy} onClick={() => confirm(linkQuestion(data, 'The applicant fills in the form and adds the ID on it.', lastLink, sendLink))}>{lastLink ? 'Resend link' : 'Send the Applicant link'}</SmallButton>}{question}
        {link && <span className="flex gap-2 items-center text-[12px]"><code className="break-all text-text">{link.url}</code><SmallButton variant="outline" className="min-h-[32px]" onClick={() => navigator.clipboard?.writeText(link.url)}>Copy</SmallButton></span>}
        {msg && <span className="text-[12.5px] text-muted">{msg}</span>}
      </Section>
      <Section title="Valid ID" right={<span className={id ? 'text-[#22c55e]' : ''}>{id ? (id.source === 'qr' ? 'Read automatically from the QR' : 'Typed by the applicant') : 'Not added yet'}</span>}>
        {id ? (
          <>
            <Facts rows={[['ID type', id.id_type], ['ID number', id.id_number], ['Last name', id.last_name], ['First name', id.first_name], ['Birthdate', id.birthdate ? fmtDate(id.birthdate) : null]]} />
            {id.name_matches === false && <Remark>The name on the ID does not match the applicant record. Check it before approving.</Remark>}
            {id.document_id && <span className="flex flex-wrap items-center gap-[12px]"><SmallButton onClick={() => openDocument(data.id, id.document_id).then(reload)}>Open the ID photo</SmallButton>{id.source !== 'qr' && <span className="text-[12.5px] text-muted">Compare the details with the photo.</span>}</span>}
          </>
        ) : <p className="m-0 text-[13px] text-muted">Added by the applicant on the same link.</p>}
      </Section>
      <Section title="Application form" right={<span className={form?.submitted_at ? 'text-[#22c55e]' : ''}>{form?.submitted_at ? `Signed ${fmtDateTime(form.submitted_at)}` : `${doneCount} of 9 sections filled`}</span>}>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-x-[16px]">
          {['Personal details', 'Contact', 'Valid ID', 'Preferred location', 'Business experience', 'Source of funds', 'Ownership type', 'Character references', 'Declaration'].map((label, i) => {
            const key = ['personal', 'contact', 'valid_id', 'site', 'experience', 'funds', 'ownership', 'references', 'declaration'][i];
            const ok = form?.data?.sections_done?.[key];
            return <span key={key} className={`flex gap-2 items-center py-[5px] text-[13px] ${ok ? 'text-text' : 'text-muted'}`}><span aria-hidden="true" className={ok ? 'text-[#22c55e]' : 'text-muted'}>{ok ? '✓' : '○'}</span>{label}</span>;
          })}
        </div>
      </Section>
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
  const [confirm, question] = useConfirm();
  return (
    <Section title="Franchise agreement" right={<span className={item?.done ? 'text-[#22c55e]' : ''}>{item?.done ? (signed ? `E-signed · ${fmtDateTime(signed.signed_at)}` : 'Older record') : 'Not signed yet'}</span>}>
      {signed && <SignedRow data={data} doc={signed} onOpened={reload} />}
      {signed && !(canEdit && returned) ? null
        : item?.done && !signed ? <p className="m-0 text-[13px] text-muted">{item.detail}.</p>
          : (
            <>
              <p className="m-0 text-[13px] text-muted">The applicant signs on their phone. The link goes to {data.applicant.email ?? 'their email'}.{signed ? ' Send a new link when the agreement itself must be signed again.' : ''}</p>
              {lastLink && <span className="text-[12.5px] text-muted">Last link: sent {fmtDateTime(lastLink.created_at)}{lastLink.opened_at ? ` · opened ${fmtDateTime(lastLink.opened_at)}` : ' · not opened yet'} · expires {fmtDate(lastLink.expires_at)}</span>}
              {canEdit && <SmallButton variant="primary" className="w-max" busy={busy} onClick={() => confirm(linkQuestion(data, 'The applicant reads and e-signs the franchise agreement on it.', lastLink, sendLink))}>{lastLink ? 'Resend link' : 'Send for e-signature'}</SmallButton>}{question}
              {link && <span className="flex gap-2 items-center text-[12px]"><code className="break-all text-text">{link.url}</code><SmallButton variant="outline" className="min-h-[32px]" onClick={() => navigator.clipboard?.writeText(link.url)}>Copy</SmallButton></span>}
              {msg && <span className="text-[12.5px] text-muted">{msg}</span>}
            </>
          )}
    </Section>
  );
}

/** `onOpened` reloads the record after the document was opened, so the review sees it at once. */
const SIGNED_NAME = { loi: 'Letter of Intent', application: 'Application form', agreement: 'Franchise agreement' };
export function SignedRow({ data, doc, onOpened, boxed = true }) {
  const [open, setOpen] = useState(false);
  const row = (
    <FileRow name={`${SIGNED_NAME[doc.kind]}${doc.version > 1 ? ` · version ${doc.version}` : ''}`} opened={doc.opened_by_me}
      sub={`${doc.method === 'esign' ? 'E-signed' : 'Paper copy'} ${fmtDateTime(doc.signed_at)}${doc.countersigned_at ? ' · signed by both' : ''}`}
      onOpen={() => (doc.method === 'paper' && doc.document_id ? openDocument(data.id, doc.document_id).then(() => onOpened?.()) : setOpen(true))} />
  );
  return (
    <>
      {boxed ? <FileBox>{row}</FileBox> : row}
      {open && <SignedViewer applicantId={data.id} doc={doc} onClose={() => { setOpen(false); onOpened?.(); }} />}
    </>
  );
}

function SignedViewer({ applicantId, doc, onClose }) {
  const [full, setFull] = useState(null);
  useEffect(() => { api.get(`/pipeline/applicants/${applicantId}/signed/${doc.id}`).then((r) => setFull(r.data)).catch(() => {}); }, [applicantId, doc.id]);
  return (
    // On document.body (portal): centred on the whole window, above the side menu and header.
    createPortal(<div className="fixed inset-0 z-[200] bg-black/60 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={full?.title ?? 'Signed document'} onClick={onClose}>
      <div className="w-full max-w-[820px] max-h-[92vh] overflow-y-auto bg-[#eef0f6] text-[#161a2b] rounded-[6px] p-5 flex flex-col gap-4" onClick={(e) => e.stopPropagation()}>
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

/** Asked before a private link is emailed to the applicant. */
const linkQuestion = (data, text, last, run) => ({
  title: last ? 'Send a new link?' : 'Email the link to the applicant?', name: data.name, sub: data.applicant.email, action: last ? 'Yes, resend' : 'Yes, send', run,
  text: `${text}${last ? ' Use the newest link only.' : ''}`,
});

/** Under the checklist, only when there is something to do that the list itself does not say. */
function SubmitNote({ stage, items }) {
  const session = ['orientation', 'training'].includes(stage.key);
  const text = session ? (stage.submission?.state === 'returned' ? 'Correct the log in Activities. Saving it sends the stage back to Admin.' : '')
    : items.every((i) => i.done) ? 'Everything is ready. Submit the stage for review.' : '';
  return text ? <span className="text-[12.5px] text-muted">{text}</span> : null;
}

function SubmitButton({ data, sub, missing, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async () => {
    setBusy(true); setError('');
    try { const r = await api.post(`/pipeline/applicants/${data.id}/submit`); onDone(r.message); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const [confirm, question] = useConfirm();
  const stage = data.stages.find((s) => s.key === data.stage);
  const ask = () => confirm({
    title: 'Submit this stage for review?', name: data.name, sub: stage && `${stage.number}. ${stage.label}`, action: 'Yes, submit', run: submit,
    text: 'It goes to Admin. You cannot change the stage while Admin reviews it.',
  });
  return (
    <span className="relative inline-flex">
      {question}
      <button type="button" className="ui-btn ui-btn-sm rounded-[6px]! ui-btn-primary" disabled={busy || missing.length > 0} title={missing.length ? `Unlocks when these are done: ${missing.map((i) => i.label).join(', ')}` : undefined} onClick={ask}>{busy ? 'Submitting…' : sub?.state === 'returned' ? 'Resubmit for review' : 'Submit stage for review'}</button>
      {error && <span role="alert" className="absolute z-[2] right-0 top-[calc(100%+6px)] w-max max-w-[320px] p-[8px_11px] rounded-[6px] border border-line-strong bg-panel-2 text-[12.5px] text-[#ef4444] shadow-lg">{error}</span>}
    </span>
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
      <figcaption className="text-[13px] font-medium text-text">{file.label}</figcaption>
      {state.error ? <Notice type="error">{state.error}</Notice>
        : state.doc ? <div className="rounded-[6px] bg-[#eef0f6] text-[#161a2b] p-3"><FormalDocument doc={state.doc} /></div>
          : state.pdf ? <iframe src={state.url} title={file.label} className="w-full h-[70vh] rounded-[6px] border border-line bg-white" />
            : state.url ? <a href={state.url} target="_blank" rel="noreferrer" title="Open at full size"><img src={state.url} alt={file.label} className="block w-full max-h-[440px] rounded-[6px] border border-line bg-[#0b0f19] object-contain" /></a>
              : <span className={`ui-skeleton block w-full ${file.kind === 'signed' ? 'h-[420px]' : 'aspect-[16/10]'}`} role="status" aria-label={`Loading ${file.label}`} />}
    </figure>
  );
}

/** Every file of the stage in one window: seeing them here is enough to approve. */
function ReviewFiles({ applicantId, title, files, approveLabel, onApprove, onClose }) {
  const [loaded, setLoaded] = useState({});
  const key = (f) => `${f.kind}-${f.id}`;
  const waiting = files.filter((f) => !loaded[key(f)]).length;
  useEffect(() => { const onKey = (e) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [onClose]);
  return createPortal(
    <div className="fixed inset-0 z-[200] bg-black/70 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={`Files · ${title}`} onClick={onClose}>
      <div className="w-full max-w-[940px] max-h-[92vh] flex flex-col border border-line rounded-[6px] bg-panel animate-[panel-in_.18s_ease-out]" onClick={(e) => e.stopPropagation()}>
        <header className="flex items-center justify-between gap-3 p-[14px_20px] border-b border-line">
          <span className="flex flex-col gap-[2px] min-w-0"><b className="text-[16px] font-semibold text-text">{title}</b><span className="text-[12.5px] text-muted">{files.length} file{files.length === 1 ? '' : 's'} to review</span></span>
          <button type="button" aria-label="Close" onClick={onClose} className="flex-none w-[34px] h-[34px] rounded-[6px] border-0 bg-transparent text-muted text-[22px] leading-none cursor-pointer hover:text-text hover:bg-hover">×</button>
        </header>
        <div className="min-h-0 overflow-y-auto p-[18px_20px] grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-5">
          {files.map((f) => <ReviewFile key={key(f)} applicantId={applicantId} file={f} onLoaded={(x) => setLoaded((m) => ({ ...m, [key(x)]: true }))} />)}
        </div>
        <footer className="flex flex-wrap items-center justify-end gap-3 p-[14px_20px] border-t border-line">
          <SmallButton variant="outline" onClick={onClose}>Close</SmallButton>
          <SmallButton variant="approve" disabled={waiting > 0} title={waiting ? 'The files are still loading' : undefined} onClick={onApprove}>{approveLabel}</SmallButton>
        </footer>
      </div>
    </div>, document.body,
  );
}

const REVIEW_LABEL = { orientation: 'attendance', application: 'application', loi_site: 'LOI & site', payment: 'agreement', training: 'training' };
/** Admin's decision, one line at the bottom of the panel. Every decision is asked once more before it is saved. */
function ReviewBox({ data, stage, onDone, reload, showFiles, setShowFiles }) {
  const [asking, setAsking] = useState(null); // approve | return | reject
  const label = REVIEW_LABEL[stage.key];
  const left = data.review?.unopened ?? 0;
  const next = data.stages[data.stages.findIndex((s) => s.key === stage.key) + 1];
  return (
    <>
      <div className="grid grid-cols-[1fr_1fr_1.3fr] gap-[8px]">
        <SmallButton className="px-[6px]! text-[#f87171]!" onClick={() => setAsking('reject')}>Reject</SmallButton>
        <SmallButton className="px-[6px]!" onClick={() => setAsking('return')}>Return</SmallButton>
        <SmallButton variant="approve" className="px-[6px]!" title={left > 0 ? 'Shows the files first' : undefined} onClick={() => (left > 0 ? setShowFiles(true) : setAsking('approve'))}>Approve</SmallButton>
      </div>
      {showFiles && <ReviewFiles applicantId={data.id} title={stage.label} files={data.review?.files ?? []} approveLabel="Approve" onApprove={() => { setShowFiles(false); reload(); setAsking('approve'); }} onClose={() => { setShowFiles(false); reload(); }} />}
      {asking && <Decision kind={asking} data={data} stage={stage} label={label} next={next} onClose={() => setAsking(null)} onDone={(m) => { setAsking(null); onDone(m); }} />}
    </>
  );
}

/** The second question: approve (with Admin's signature at stage 5), or the reason for a return or a rejection. */
function Decision({ kind, data, stage, label, next, onClose, onDone }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Stage 5: Admin signs the applicant's e-signed agreement for Franchise Titan before it is approved.
  const agreement = kind === 'approve' && stage.key === 'payment' ? data.signed.find((d) => d.kind === 'agreement' && d.method === 'esign') : null;
  const [unsigned, setUnsigned] = useState(Boolean(agreement) && !agreement.countersigned_at);
  const [signature, setSignature] = useState(null);
  const sales = data.sales ?? 'Sales';
  const ask = {
    approve: [`Approve the ${label}?`, `${data.name} moves to ${next ? `stage ${next.number}, ${next.label}` : 'the next stage'}. ${sales} is notified.`, unsigned ? 'Sign and approve' : 'Yes, approve', 'approve'],
    return: ['Return to Sales?', `The stage opens again for ${sales}, who sees your reason.`, 'Return to Sales', 'primary'],
    reject: ['Reject this applicant?', `The application is closed at ${stage.label}. ${sales} sees your reason.`, 'Reject applicant', 'danger'],
  }[kind];
  const save = async () => {
    setBusy(true); setError('');
    try {
      if (unsigned) { await api.post(`/pipeline/applicants/${data.id}/countersign`, { signature }); setUnsigned(false); }
      const r = await api.post(`/pipeline/applicants/${data.id}/review`, { decision: kind, remarks: text.trim() || null });
      onDone(r.message);
    } catch (e) { setError(firstValidationMessage(e)); setBusy(false); }
  };
  return (
    <ConfirmBox title={ask[0]} name={data.name} sub={`${stage.number}. ${stage.label}${data.brand ? ` · ${data.brand}` : ''}`} text={ask[1]} action={ask[2]} variant={ask[3]}
      reason={kind === 'approve' ? null : { label: kind === 'return' ? 'What should Sales fix?' : 'Reason', placeholder: kind === 'return' ? 'e.g. The front photo is blurry' : 'Why is this applicant rejected?', value: text, onChange: setText }}
      busy={busy} error={error} disabled={unsigned && !signature} onConfirm={save} onClose={onClose}>
      {unsigned && <div className="grid gap-[7px]"><span className="text-[13px] font-medium text-text">Sign for Franchise Titan</span><SignaturePad height={120} onChange={setSignature} /></div>}
    </ConfirmBox>
  );
}

function Activation({ data, isAdmin, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [asking, setAsking] = useState(false);
  const sent = Boolean(data.franchisee?.invite_sent_at);
  const cleared = data.clearance?.done !== false;
  const create = async () => {
    setBusy(true); setError('');
    try { const r = await api.post(`/pipeline/applicants/${data.id}/activate`, { redirect_to: `${window.location.origin}/reset-password` }); setAsking(false); onDone(r.message); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const track = [['Branch created', data.branch ? 'Done' : sent ? 'When the invite is accepted' : '—'], ['Invite sent', sent ? fmtDateTime(data.franchisee.invite_sent_at) : '—'], ['Invite accepted', data.franchisee?.invite_accepted_at ? fmtDateTime(data.franchisee.invite_accepted_at) : '—'], ['Active franchisee', data.stage === 'active' ? 'Yes' : '—']];
  return (
    <>
      <Section title="Branch preview" right="Built from the approved site">
        <Facts rows={[['Branch name', data.branch?.name ?? data.branch_preview.name ?? 'Named after the approved site'], ['Address', data.branch?.address ?? data.branch_preview.address ?? 'No approved site on file'],
          ['Brand', data.brand ?? '—'], ['Franchisee', data.name], ['Sign-in email', data.applicant.email ?? '—']]} />
      </Section>
      <Section title="Franchisee account" right={<span className={sent ? 'text-[#d97706]' : 'text-primary-text'}>{data.stage === 'active' ? 'Active' : sent ? 'Invite sent · waiting for the franchisee' : cleared ? 'Ready to create' : 'Waiting for the payment clearance'}</span>}>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">{track.map(([t, w], i) => (
          <span key={t} className="flex flex-col gap-[5px]"><span className="h-[5px] rounded-[3px]" style={{ background: w !== '—' && !(i === 0 && !data.branch) ? '#22c55e' : 'var(--border)' }} /><span className="text-[12px] font-medium text-text">{t}</span><span className="text-[11px] text-muted">{w}</span></span>
        ))}</div>
        <span className="text-[12.5px] text-muted">{sent ? 'The branch workspace opens once the franchisee sets a password and signs in.' : 'The franchisee gets an email to set their own password.'}</span>
        {isAdmin && !sent && <SmallButton variant="primary" className="w-max" disabled={!cleared} onClick={() => { setError(''); setAsking(true); }}>Create branch and send invite</SmallButton>}
        {isAdmin && sent && data.stage !== 'active' && <Link to="/users" className="text-[13px] font-medium text-accent">Resend the invite from Users</Link>}
        {asking && <ConfirmBox title="Create the branch and send the invite?" name={data.name} sub={data.applicant.email} text="The franchisee account is created and the invite is emailed to this address." action="Yes, send the invite" variant="primary" busy={busy} error={error} onConfirm={create} onClose={() => setAsking(false)} />}
      </Section>
    </>
  );
}
