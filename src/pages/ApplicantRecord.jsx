// The applicant's full record (redesign). One page for everyone:
//  - Sales fills in the current stage here (auto-saved; one Submit, locked until the checklist is complete);
//  - Admin reviews the whole stage once (every file opened first; Approve / Return / Reject);
//  - stage 7: Admin creates the branch and sends the franchisee invite.
// Canvas: "Applicant — full record", "Sales view", "7. Branch account & activation".
import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { jsPDF } from 'jspdf';
import { api, fetchBlob, firstValidationMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { LoadingState, Notice } from '../components/ApiUi';
import { Button, Card, Chip, Dot, FileRule, PsgcAddress, SectionTitle, WaitingChip, fmtDate, fmtDateTime } from '../components/redesign/ui';
import ContactLog, { CHANNEL_LABEL, OUTCOME_LABEL } from '../components/redesign/ContactLog';
import SectionTabs from '../components/redesign/SectionTabs';
import PaymentStage from '../components/redesign/PaymentStage';
import HistoryCard from '../components/redesign/HistoryCard';

const refCache = { ref: null, brgy: new Map() };
const staffLocations = () => (refCache.ref ??= api.get('/ph-locations').then((r) => r.data));
const staffBarangays = (city) => {
  if (!refCache.brgy.has(city)) refCache.brgy.set(city, api.get(`/ph-locations/${encodeURIComponent(city)}/barangays`).then((r) => r.data));
  return refCache.brgy.get(city);
};
const EVENT_LABEL = {
  stage_entered: 'Moved to the next stage', stage_submitted: 'Stage submitted for review', stage_approved: 'Stage approved', stage_returned: 'Stage returned to Sales',
  stage_rejected: 'Applicant rejected', loi_signed: 'LOI e-signed by the applicant', agreement_signed: 'Agreement e-signed by the applicant', application_signed: 'Application form e-signed',
  activity_completed: 'Attendance logged: Attended', activity_no_show: 'Attendance logged: Did Not Attend', follow_up_logged: 'Contact logged', applicant_question: 'Question from the applicant',
  converted: 'Created from the inquiry', sales_assigned: 'Sales assigned',
};

export default function ApplicantRecord() {
  const { id } = useParams();
  const { role } = useAuth();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [view, setView] = useState(null);
  const [toast, setToast] = useState('');
  const load = useCallback(async () => {
    try { const r = await api.get(`/pipeline/applicants/${id}`); setData(r.data); setError(''); return r.data; } catch (e) { setError(firstValidationMessage(e)); return null; }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (!toast) return undefined; const t = setTimeout(() => setToast(''), 4000); return () => clearTimeout(t); }, [toast]);
  if (error && !data) return <Notice type="error">{error}</Notice>;
  if (!data) return <LoadingState label="Loading the record…" />;
  const current = data.stages.find((s) => s.state === 'current');
  const shown = data.stages.find((s) => s.key === view) ?? current ?? data.stages[data.stages.length - 1];
  const done = (msg) => { setToast(msg); load(); };
  const sub = current?.submission;
  const isSales = role === 'sales';
  const isAdmin = role === 'admin';
  const canEdit = isSales && current && sub?.state !== 'submitted' && !data.closed;

  return (
    <div className="page-container w-full max-w-[1680px] mx-auto box-border px-[clamp(6px,0.7vw,12px)] pt-[4px] pb-[24px] flex flex-col gap-[18px]">
      <SectionTabs set="applicants" />
      <Link to="/applicants" className="text-[13px] font-semibold text-accent w-max">← Back to Applicants</Link>
      {toast && <div role="status" className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-[12px] bg-[#16a34a] text-white text-[14px] font-semibold shadow-xl">{toast}</div>}

      <div className="flex flex-wrap justify-between items-start gap-[14px] p-[20px_22px] border border-line rounded-[16px] bg-panel">
        <div className="flex gap-4 items-center min-w-0">
          <span aria-hidden="true" className="flex-none w-14 h-14 rounded-[16px] grid place-items-center bg-surface-strong text-[#6366f1] text-[20px] font-extrabold">{data.name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
          <div className="flex flex-col gap-[5px] min-w-0">
            <div className="flex flex-wrap items-center gap-[10px]"><h1 className="m-0 text-[24px] font-extrabold text-text">{data.name}</h1>{data.waiting_on && <span>Waiting on <WaitingChip who={data.waiting_on} /></span>}{data.closed && <Chip className="bg-[rgba(248,113,113,.15)] text-[#ef4444]">Closed</Chip>}</div>
            <span className="text-[13px] text-muted">{data.code} · {data.brand ?? 'No brand yet'} · Handled by {data.sales ?? 'nobody yet'} · Applicant since {fmtDate(data.applicant.created_at)}</span>
          </div>
        </div>
        <div className="flex flex-col items-end gap-1 text-right">
          <span className="text-[11px] font-extrabold tracking-[.1em] uppercase text-muted">Next action</span>
          <span className="text-[15px] font-bold text-text max-w-[420px]">{data.next_action}</span>
          <span className="text-[12px] text-muted">In this stage {data.days_in_stage} day{data.days_in_stage === 1 ? '' : 's'}{data.flag ? ` · ${data.flag}` : ''}</span>
        </div>
      </div>

      <nav aria-label="Stages" className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
        {[...data.stages, { key: 'active', number: null, label: 'Active franchisee', state: data.stage === 'active' ? 'current' : 'locked' }].map((s) => {
          const on = shown?.key === s.key;
          const bar = s.state === 'done' ? '#22c55e' : s.state === 'current' ? '#6366f1' : 'var(--border)';
          const sub2 = s.state === 'done' ? (s.submission?.older_record ? 'Older record' : `Done${s.submission?.reviewed_at ? ` ${fmtDate(s.submission.reviewed_at)}` : ''}`)
            : s.state === 'current' ? (s.submission?.state === 'submitted' ? 'In review' : s.submission?.state === 'returned' ? 'Returned' : 'In progress') : 'Locked';
          return (
            <button key={s.key} type="button" disabled={s.key === 'active'} onClick={() => setView(s.key)}
              className={`text-left min-h-[72px] p-[10px_12px] rounded-[12px] border cursor-pointer flex flex-col gap-[6px] ${on ? 'border-[#6366f1] bg-surface-strong' : 'border-line bg-panel'}`}>
              <span className="h-[5px] rounded-[3px]" style={{ background: bar }} />
              <span className={`text-[13px] font-bold ${s.state === 'locked' ? 'text-muted' : 'text-text'}`}>{s.number ? `${s.number}. ` : ''}{s.label}</span>
              <span className={`text-[11.5px] ${s.state === 'done' ? 'text-[#16a34a]' : s.state === 'current' ? 'text-[#6366f1]' : 'text-muted'}`}>{sub2}</span>
            </button>
          );
        })}
      </nav>

      <div className="flex flex-wrap gap-4 items-start">
        <main className="flex-[999_1_620px] min-w-0 flex flex-col gap-[14px]">
          {shown && <StageView data={data} stage={shown} role={role} canEdit={canEdit && shown.state === 'current'} onChanged={done} reload={load} />}
          {shown?.state === 'current' && isSales && current.key !== 'activation' && <SubmitBar data={data} stage={current} onDone={done} />}
          {shown?.state === 'current' && isAdmin && sub?.state === 'submitted' && <ReviewBox data={data} stage={current} onDone={done} />}
          {shown?.state === 'current' && current.key === 'activation' && <Activation data={data} isAdmin={isAdmin} onDone={done} />}
        </main>
        <aside aria-label="Applicant details" className="flex-[1_1_340px] max-w-[420px] min-w-0 flex flex-col gap-[14px]">
          <Card>
            <SectionTitle>Profile</SectionTitle>
            {[['Mobile', data.applicant.phone], ['Email', data.applicant.email], ['Lives in', data.applicant.residence], ['Preferred location', data.applicant.preferred],
              ['Inquiry source', data.inquiry ? `${({ gmail: 'Email', walk_in: 'Walk-in', call: 'SMS / call', other: 'Other' })[data.inquiry.source] ?? String(data.inquiry.source ?? '').replace(/_/g, ' ')}${data.inquiry.submitted_via === 'form' ? ' · via the inquiry form' : ' · added by staff'}` : null],
              ['Budget', data.inquiry?.budget_range], ['Inquired', fmtDate(data.inquiry?.inquiry_date)]].filter(([, v]) => v).map(([k, v]) => (
              <div key={k} className="flex justify-between gap-3 text-[13px]"><span className="text-muted">{k}</span><span className="text-right text-text">{v}</span></div>
            ))}
          </Card>
          <Card>
            <SectionTitle right={data.follow_ups[0] && <span className="text-[11.5px] font-bold text-[#16a34a]">Last contact {fmtDate(data.follow_ups[0].contacted_at)}</span>}>Follow-ups</SectionTitle>
            {data.follow_ups.slice(0, 4).map((f) => (
              <div key={f.id} className="flex flex-col gap-[3px] px-3 py-[10px] rounded-[10px] bg-surface-subtle border border-line">
                <span className="flex justify-between gap-2 text-[12px]"><b className="text-[#0ea5e9]">{CHANNEL_LABEL[f.channel] ?? f.channel} · {OUTCOME_LABEL[f.outcome] ?? f.outcome}</b><span className="text-muted">{fmtDate(f.contacted_at)}</span></span>
                <span className="text-[12.5px] text-text">{f.notes}</span>
              </div>
            ))}
            {isSales && !data.closed && <ContactLog path={`/applicants/${data.id}/follow-ups`} onSaved={() => done('Contact logged.')} />}
          </Card>
          <SignedList data={data} onOpened={load} />
          <HistoryCard items={data.history} />
        </aside>
      </div>
      {error && <Notice type="error">{error}</Notice>}
      <span className="hidden">{navigate && null}</span>
    </div>
  );
}

const DESCR = {
  orientation: 'The applicant attends one Orientation & Tasting session. Sales logs the attendance and the chosen brand in Activities after the session starts; there is no sheet to photograph.',
  loi_site: 'The applicant e-signs the Letter of Intent on the Applicant link (or signs on paper). Sales fills in the proposed site with 4 photos. Admin reviews both once; the physical site visit happens outside the system.',
  application: 'The applicant fills in the application form, adds one valid ID and e-signs the franchise agreement on the Applicant link. Nothing is retyped by Sales or Admin.',
  payment: 'Each required payment is recorded with its OR/AR or reference number and receipt; Admin verifies each one in the Payment Record.',
  training: 'Crew training is booked in Activities (same brand) and logged by Sales after it starts.',
  activation: 'Admin creates the branch from the approved site and sends the franchisee an invite. The applicant becomes an Active franchisee when they accept it.',
};

function StageView({ data, stage, role, canEdit, onChanged, reload }) {
  const sub = stage.submission;
  return (
    <>
      <div className="flex flex-wrap justify-between items-baseline gap-2">
        <h2 className="m-0 text-[19px] font-extrabold text-text">{stage.number ? `${stage.number}. ` : ''}{stage.label}</h2>
        <span className={`text-[12.5px] font-bold ${stage.state === 'done' ? 'text-[#16a34a]' : stage.state === 'current' ? 'text-[#6366f1]' : 'text-muted'}`}>
          {stage.state === 'done' ? (sub?.older_record ? 'Older record' : `Approved${sub?.reviewed_by ? ` by ${sub.reviewed_by}` : ''}${sub?.reviewed_at ? ` · ${fmtDate(sub.reviewed_at)}` : ''}`)
            : stage.state === 'current' ? (sub?.state === 'submitted' ? `Waiting on Admin review · submitted ${fmtDateTime(sub.submitted_at)}` : sub?.state === 'returned' ? 'Returned to Sales' : 'In progress') : 'Unlocks after the stage before it is approved'}
        </span>
      </div>
      <p className="m-0 -mt-[6px] text-[13px] text-muted max-w-[75ch]">{DESCR[stage.key]}</p>
      {stage.state === 'current' && sub?.state === 'returned' && <Notice type="warning">Returned by {sub.reviewed_by ?? 'Admin'}: {sub.remarks}</Notice>}
      <Card>
        <SectionTitle right={<span className="text-[12px] text-muted">{stage.state === 'locked' ? 'What this stage will need' : `${stage.items.filter((i) => i.done).length} of ${stage.items.length} ready`}</span>}>Checklist</SectionTitle>
        {stage.items.map((i, n) => (
          <div key={i.key ?? n} className="flex gap-[10px] items-start">
            <Dot state={stage.state === 'locked' ? 'lock' : i.done ? 'done' : 'now'} />
            <span className="flex flex-col gap-[2px]"><span className="text-[13.5px] font-bold text-text">{i.label}</span>{i.detail && <span className="text-[12px] text-muted">{i.detail}</span>}</span>
          </div>
        ))}
      </Card>
      {stage.key === 'orientation' && stage.state === 'current' && <SessionCard data={data} stage={stage} what="Orientation & Tasting" />}
      {stage.key === 'loi_site' && stage.state !== 'locked' && <LoiSite data={data} canEdit={canEdit} role={role} onChanged={onChanged} reload={reload} />}
      {stage.key === 'application' && stage.state !== 'locked' && <Application data={data} canEdit={canEdit} onChanged={onChanged} />}
      {stage.key === 'payment' && stage.state !== 'locked' && <PaymentStage applicantId={data.id} active={stage.state === 'current'} onChanged={reload} />}
      {stage.key === 'training' && stage.state === 'current' && <SessionCard data={data} stage={stage} what="Crew training" />}
    </>
  );
}

/** The Session card of stages 2 and 6. One open booking at a time: "Book in the Master schedule" shows
 * only when nothing is booked yet or the last booking was logged Did Not Attend; "Log attendance" only
 * once the session has started (it opens Activities on this applicant alone). */
function SessionCard({ data, stage, what }) {
  const s = stage.session ?? { status: 'Not booked', can_book: true, can_log: false };
  const type = stage.key === 'training' ? 'training' : 'orientation';
  const book = `/activities/older?view=master-schedule&applicant_id=${data.id}&activity_type=${type}&applicant_name=${encodeURIComponent(data.full_name ?? '')}`;
  const focus = `/activities?applicant=${data.id}`;
  const at = s.starts_at ? fmtDateTime(s.starts_at) : '';
  const note = {
    'Not booked': `No ${what} booking yet.`,
    'Did Not Attend': `Logged Did Not Attend${at ? ` (${at})` : ''}. Book a new date.`,
    'Awaiting approval': `Booked for ${at}, waiting for Admin to approve it. A new booking opens only if it is logged Did Not Attend.`,
    Scheduled: `Booked for ${at}. Attendance can be logged once it starts; move it with Adjust schedule in Activities.`,
    'In session': `In session now (${at}). Log attendance when it ends.`,
    'Needs log': `Ended (${at}): log attendance within 1 hour after the end.`,
    'Log overdue': `More than 1 hour after the end (${at}): log Did Not Attend, then adjust the schedule.`,
    'Waiting for Admin': `Attendance logged (${at}); Admin verifies it in the stage review.`,
    Verified: `Attendance verified (${at}).`,
  }[s.status] ?? '';
  return (
    <Card><SectionTitle right={<span className="text-[12px] font-bold text-muted">{s.status}</span>}>Session</SectionTitle>
      <p className="m-0 text-[13px] text-muted">{note}</p>
      <span className="flex gap-2 flex-wrap">
        {s.can_log && <Link to={focus}><Button variant="primary">Log attendance</Button></Link>}
        {!s.can_log && s.id && !s.can_book && <Link to={focus}><Button variant="outline">View in Activities</Button></Link>}
        {s.can_book && <Link to={book}><Button variant={s.status === 'Did Not Attend' || !s.id ? 'primary' : 'outline'}>Book in the Master schedule</Button></Link>}
      </span>
    </Card>
  );
}

async function openDocument(applicantId, documentId) {
  const blob = await fetchBlob(`/applicants/${applicantId}/documents/${documentId}/download`);
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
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
  const loi = data.signed.find((s) => s.kind === 'loi');
  const lastLink = data.links.find((l) => l.stage === 'loi_site');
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
        {loi ? <SignedRow data={data} doc={loi} /> : canEdit ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-[10px]">
            <div className="flex flex-col gap-2 p-[14px] rounded-[12px] border-[1.5px] border-[#6366f1] bg-surface-subtle">
              <b className="text-[14px] text-text">Send e-sign link (recommended)</b>
              <span className="text-[12px] text-muted">The system fills in the LOI (name, brand, site); the applicant signs on their phone after a code sent to {data.applicant.email ?? 'their email'}.</span>
              {lastLink && <span className="text-[12px] text-muted">Last link: sent {fmtDateTime(lastLink.created_at)}{lastLink.opened_at ? ` · opened ${fmtDateTime(lastLink.opened_at)}` : ' · not opened yet'}</span>}
              <Button variant="primary" busy={busy === 'link'} onClick={sendLink}>{lastLink ? 'Resend link' : 'Generate and send for e-signature'}</Button>
              {link && (
                <div className="flex flex-col gap-1 text-[12px]"><span className="text-muted">Also share by Viber:</span>
                  <span className="flex gap-2 items-center"><code className="text-[11.5px] break-all text-text">{link.url}</code><Button variant="outline" className="min-h-[32px]" onClick={() => navigator.clipboard?.writeText(link.url)}>Copy</Button></span></div>
              )}
            </div>
            <div className="flex flex-col gap-2 p-[14px] rounded-[12px] border border-dashed border-line-strong">
              <b className="text-[14px] text-text">Upload a signed copy</b>
              <span className="text-[12px] text-muted">For a paper LOI signed in person. Keep the original for the head office file.</span>
              <label className="w-max"><span className="inline-flex items-center min-h-[40px] px-4 rounded-[10px] border border-line-strong text-[13px] font-bold text-text cursor-pointer">{busy === 'paper' ? 'Uploading…' : 'Choose file'}</span>
                <input type="file" accept="application/pdf,image/png,image/jpeg" className="hidden" onChange={(e) => paper(e.target.files?.[0])} /></label>
              <FileRule />
            </div>
          </div>
        ) : <p className="m-0 text-[13px] text-muted">Not signed yet{lastLink ? ` · link sent ${fmtDateTime(lastLink.created_at)}${lastLink.opened_at ? ', opened' : ', not opened'}` : ''}.</p>}
      </Card>

      <Card>
        <SectionTitle right={<span className={`text-[12px] font-bold ${site.complete ? 'text-[#16a34a]' : 'text-[#d97706]'}`}>{site.complete ? 'Complete' : `Missing ${site.missing.join(', ')}`}</span>}>2 · Proposed site</SectionTitle>
        {canEdit ? (
          <>
            <PsgcAddress value={loc} errors={errors} loadReference={staffLocations} loadBarangays={staffBarangays}
              onChange={(l) => { setLoc(l); if (fullLoc(l)) save({ location: l }); }} />
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="flex flex-col gap-[6px] text-[12px] font-semibold text-muted">Site type
                <select value={type} onChange={(e) => { setType(e.target.value); save({ site_type: e.target.value }); }} className="min-h-[44px] px-3 rounded-[10px] border border-input-line bg-input-bg text-text text-[14px]">
                  <option value="">Choose</option>{site.types.map((t) => <option key={t}>{t}</option>)}</select></label>
              <label className="flex flex-col gap-[6px] text-[12px] font-semibold text-muted">Floor area (sqm)
                <input inputMode="decimal" value={area} onChange={(e) => setArea(e.target.value)} onBlur={() => area !== '' && save({ floor_area_sqm: area })} className="min-h-[44px] px-3 rounded-[10px] border border-input-line bg-input-bg text-text text-[14px]" />
                <span className={`text-[11px] font-medium ${site.min_area && Number(area) >= site.min_area ? 'text-[#16a34a]' : 'text-muted'}`}>{site.min_area ? `${data.brand} needs at least ${site.min_area} sqm${Number(area) >= site.min_area ? ' ✓' : ''}` : 'No minimum set for this brand'}</span>
                {errors.floor_area_sqm && <span className="text-[12px] text-[#ef4444]">{errors.floor_area_sqm[0]}</span>}</label>
              <div className="flex flex-col gap-[6px] text-[12px] font-semibold text-muted">{data.brand ?? 'Same-brand'} branches nearby
                <span className="min-h-[44px] flex items-center px-3 rounded-[10px] border border-line bg-surface-subtle text-text text-[13px] font-medium">{nearby ? `${nearby.barangay ? nearby.barangay : 'None'} in ${nearby.barangay_name ?? 'this barangay'} · ${nearby.city} in ${nearby.city_name}` : 'Shown after the barangay is picked'}</span>
                <span className="text-[11px] font-medium">From the PSGC codes</span></div>
            </div>
            <span className="text-[11.5px] text-muted">{saved || 'Changes save automatically.'}</span>
          </>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-[18px] gap-y-[10px]">
            {[['Address', site.text ?? '—'], ['Site type', site.site_type ?? '—'], ['Floor area', site.floor_area_sqm ? `${site.floor_area_sqm} sqm${site.min_area ? ` (${data.brand} minimum: ${site.min_area})` : ''}` : '—'],
              [`${data.brand ?? 'Same-brand'} branches nearby`, nearby ? `${nearby.barangay || 'None'} in ${nearby.barangay_name} · ${nearby.city} in ${nearby.city_name}` : '—']].map(([k, v]) => (
              <span key={k} className="flex flex-col gap-[3px]"><span className="text-[11px] font-bold tracking-[.06em] uppercase text-muted">{k}</span><span className="text-[13.5px] text-text">{v}</span></span>
            ))}
            {data.applicant.site_visited !== null && data.applicant.site_visited !== undefined && <span className="text-[12.5px] text-muted sm:col-span-2">Site visited by the franchisor: {data.applicant.site_visited ? `Yes${data.applicant.site_visited_on ? ` · ${fmtDate(data.applicant.site_visited_on)}` : ''}` : 'Not recorded as visited'}</span>}
          </div>
        )}
        <span className="text-[13px] font-bold text-text">Site photos <span className="font-medium text-muted">· one slot per required angle · JPG or PNG, up to 5 MB</span></span>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-[10px]">
          {site.slots.map((s) => {
            const docId = site.photo_ids?.[s.key];
            const photo = site.photos.find((p) => Number(p.id) === Number(docId)) ?? null;
            const has = Boolean(photo);
            return (
              <div key={s.key} className={`min-h-[118px] rounded-[12px] border-[1.5px] p-[10px] flex flex-col justify-end gap-1 ${has ? 'border-[#2f6b47] bg-[rgba(34,197,94,.08)]' : 'border-dashed border-line-strong bg-surface-subtle'}`}>
                <b className="text-[12.5px] text-text">{s.label}</b>
                <span className="text-[11px] text-muted">{has ? `${photo.original_name}${role === 'admin' ? (photo.opened_by_me ? ' · opened' : ' · not opened yet') : ''}` : s.tip}</span>
                <span className="flex gap-2 flex-wrap">
                  {has && <button type="button" className="bg-transparent border-0 p-0 text-[12px] font-bold text-accent cursor-pointer" onClick={() => openDocument(data.id, photo.id).then(reload)}>Open</button>}
                  {canEdit && <label className="text-[12px] font-bold text-accent cursor-pointer">{busy === s.key ? 'Uploading…' : has ? 'Replace' : '+ Add photo'}<input type="file" accept="image/png,image/jpeg" capture="environment" className="hidden" onChange={(e) => upload(s.key, e.target.files?.[0])} /></label>}
                </span>
              </div>
            );
          })}
        </div>
        {msg && <span className="text-[12.5px] text-muted">{msg}</span>}
      </Card>
    </>
  );
}

function Application({ data, canEdit, onChanged }) {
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
        <p className="m-0 text-[13px] text-muted">The applicant fills in the form, adds the ID and signs the agreement through one private link (email code, no account). Details already known are filled in for them.</p>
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
              <span key={k} className="flex justify-between gap-2 min-h-[38px] items-center px-3 rounded-[9px] border border-line bg-surface-subtle text-[13px]"><span className="text-muted">{k}</span><span className="text-text font-semibold">{v}</span>
                <span className={`text-[10.5px] font-extrabold ${k === 'Address' ? 'text-muted' : id.source === 'qr' ? 'text-[#16a34a]' : 'text-[#d97706]'}`}>{k === 'Address' ? 'TYPED' : id.source === 'qr' ? 'FROM QR' : 'CHECK'}</span></span>
            ))}
            {id.name_matches === false && <span className="sm:col-span-2"><Notice type="warning">The name on the ID does not match the applicant record. Check it before approving.</Notice></span>}
            {id.document_id && <button type="button" className="w-max bg-transparent border-0 p-0 text-[13px] font-bold text-accent cursor-pointer" onClick={() => openDocument(data.id, id.document_id)}>Open the ID photo</button>}
          </div>
        ) : <p className="m-0 text-[13px] text-muted">PhilSys card and ePhilID are read from the QR. Driver's license, passport and UMID are typed by the applicant and checked by Admin.</p>}
      </Card>
      <Card>
        <SectionTitle right={<span className={`text-[12px] font-bold ${form?.submitted_at ? 'text-[#16a34a]' : 'text-[#d97706]'}`}>{form?.submitted_at ? `Signed ${fmtDateTime(form.submitted_at)}` : `${doneCount} of 9 sections filled`}</span>}>2 · Application form</SectionTitle>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-2">
          {['Personal details', 'Contact', 'Valid ID', 'Proposed site', 'Business experience', 'Source of funds', 'Ownership type', 'Character references', 'Declaration'].map((label, i) => {
            const key = ['personal', 'contact', 'valid_id', 'site', 'experience', 'funds', 'ownership', 'references', 'declaration'][i];
            const ok = form?.data?.sections_done?.[key];
            return <span key={key} className={`flex gap-2 items-center px-[10px] py-[9px] rounded-[9px] bg-surface-subtle text-[12.5px] ${ok ? 'text-text' : 'text-muted'}`}><b className={ok ? 'text-[#16a34a]' : 'text-muted'}>{ok ? '✓' : '○'}</b>{label}</span>;
          })}
        </div>
      </Card>
    </>
  );
}

export function SignedRow({ data, doc }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-[10px] p-3 rounded-[10px] border border-line bg-surface-subtle">
        <span className="flex gap-3 items-center min-w-0"><span aria-hidden="true" className="flex-none w-[44px] h-[56px] rounded-[6px] bg-white border border-line grid place-items-center text-[10px] font-extrabold text-[#161a2b]">PDF</span>
          <span className="flex flex-col gap-[2px] min-w-0"><b className="text-[13px] text-text">{{ loi: 'Letter of Intent', application: 'Application form', agreement: 'Franchise agreement' }[doc.kind]} · v{doc.version}</b>
            <span className="text-[11.5px] text-muted">{doc.method === 'esign' ? `E-signed ${fmtDateTime(doc.signed_at)} · code sent to ${doc.otp_contact ?? 'email'}` : `Paper copy uploaded ${fmtDateTime(doc.signed_at)}`}</span></span></span>
        <span className="flex items-center gap-[10px]">{doc.opened_by_me !== undefined && <span className={`text-[11.5px] font-bold ${doc.opened_by_me ? 'text-[#16a34a]' : 'text-muted'}`}>{doc.opened_by_me ? 'Opened by you' : 'Not opened by you'}</span>}
          <Button variant="outline" className="min-h-[36px]" onClick={() => (doc.method === 'paper' && doc.document_id ? openDocument(data.id, doc.document_id) : setOpen(true))}>Open</Button></span>
      </div>
      {open && <SignedViewer applicantId={data.id} doc={doc} onClose={() => setOpen(false)} />}
    </>
  );
}

function SignedList({ data }) {
  if (!data.signed.length) return null;
  return <Card><SectionTitle>Signed documents</SectionTitle>{data.signed.map((d) => <SignedRow key={d.id} data={data} doc={d} />)}</Card>;
}

function SignedViewer({ applicantId, doc, onClose }) {
  const [full, setFull] = useState(null);
  useEffect(() => { api.get(`/pipeline/applicants/${applicantId}/signed/${doc.id}`).then((r) => setFull(r.data)).catch(() => {}); }, [applicantId, doc.id]);
  const pdf = () => {
    const p = new jsPDF({ unit: 'pt', format: 'a4' });
    p.setFont('times', 'normal'); p.setFontSize(11);
    const lines = p.splitTextToSize(full.body, 500);
    let y = 60;
    for (const line of lines) { if (y > 760) { p.addPage(); y = 60; } p.text(line, 48, y); y += 15; }
    if (full.signature_png) { if (y > 660) { p.addPage(); y = 60; } p.addImage(full.signature_png, 'PNG', 48, y + 10, 180, 70); y += 90; }
    p.setFontSize(8.5);
    p.text(`Signed electronically by ${full.signer_name} on ${new Date(full.signed_at).toISOString()} · code sent to ${full.otp_contact ?? '-'} · device: ${String(full.signer_device ?? '-').slice(0, 90)}`, 48, Math.min(y + 20, 800));
    p.text(`Reference ${full.reference} · SHA-256 of the signed text: ${full.body_sha256}`, 48, Math.min(y + 34, 814));
    p.save(`${full.reference}.pdf`);
  };
  return (
    <div className="fixed inset-0 z-50 bg-black/50 grid place-items-center p-4" role="dialog" aria-modal="true" aria-label={full?.title ?? 'Signed document'} onClick={onClose}>
      <div className="w-full max-w-[760px] max-h-[90vh] overflow-y-auto bg-white text-[#161a2b] rounded-[16px] p-6 flex flex-col gap-3" onClick={(e) => e.stopPropagation()}>
        <div className="flex justify-between items-center gap-2"><b className="text-[17px]">{full?.title ?? 'Loading…'} · v{doc.version}</b><button type="button" className="border-0 bg-transparent text-[22px] cursor-pointer" aria-label="Close" onClick={onClose}>×</button></div>
        {full && (
          <>
            <pre className="m-0 whitespace-pre-wrap font-[Georgia,serif] text-[14px] leading-[1.6] bg-[#fafbff] border border-[#e1e4ee] rounded-[10px] p-4">{full.body}</pre>
            {full.signature_png && <img src={full.signature_png} alt={`Signature of ${full.signer_name}`} className="max-h-[90px] self-start" />}
            <div className="text-[12px] text-[#5b6278] flex flex-col gap-1 border-t border-[#e1e4ee] pt-3">
              <span><b>Signature record</b> · {full.signer_name} · {fmtDateTime(full.signed_at)}</span>
              <span>Code sent to {full.otp_contact ?? '—'} · IP {full.signer_ip ?? '—'} · {String(full.signer_device ?? '').slice(0, 80)}</span>
              <span>Reference {full.reference} · SHA-256 {String(full.body_sha256 ?? '').slice(0, 24)}… (locked: a change makes a new version)</span>
            </div>
            <button type="button" onClick={pdf} className="self-start min-h-[40px] px-4 rounded-[10px] border border-[#cfd4e2] bg-white text-[13px] font-bold cursor-pointer">Download PDF</button>
          </>
        )}
      </div>
    </div>
  );
}

function SubmitBar({ data, stage, onDone }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const sub = stage.submission;
  const missing = stage.items.filter((i) => !i.done);
  if (sub?.state === 'submitted') return <Notice type="info">Submitted {fmtDateTime(sub.submitted_at)}. Admin reviews the whole stage once; you will be notified.</Notice>;
  const submit = async () => {
    setBusy(true); setError('');
    try { const r = await api.post(`/pipeline/applicants/${data.id}/submit`); onDone(r.message); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 p-[14px_18px] rounded-[14px] border border-[#6366f1]/50 bg-surface-subtle">
      <span className="text-[12.5px] text-muted">{missing.length ? `Submit unlocks when these are done: ${missing.map((i) => i.label).join(', ')}.` : 'Everything is ready. Admin reviews the whole stage once.'}</span>
      {error && <span className="text-[12.5px] text-[#ef4444] w-full">{error}</span>}
      <Button variant="primary" busy={busy} disabled={missing.length > 0} onClick={submit}>{sub?.state === 'returned' ? 'Resubmit stage for review' : 'Submit stage for review'}</Button>
    </div>
  );
}

function ReviewBox({ data, stage, onDone }) {
  const [remarks, setRemarks] = useState('');
  const [visited, setVisited] = useState('');
  const [visitedOn, setVisitedOn] = useState('');
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const left = data.review?.unopened ?? 0;
  const decide = async (decision) => {
    setBusy(decision); setError('');
    try {
      const r = await api.post(`/pipeline/applicants/${data.id}/review`, { decision, remarks, site_visited: visited || undefined, site_visited_on: visitedOn || undefined });
      onDone(r.message);
    } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(''); }
  };
  const label = { orientation: 'attendance', loi_site: 'LOI & site', application: 'application', payment: 'payments', training: 'training' }[stage.key];
  return (
    <div className="border border-[#6366f1]/60 rounded-[14px] bg-panel p-[16px_18px] flex flex-col gap-3">
      <div className="flex justify-between items-center gap-2 flex-wrap"><b className="text-[15px] text-text">Admin review · {stage.label}</b>
        <span className={`text-[12px] font-bold ${left ? 'text-[#d97706]' : 'text-[#16a34a]'}`}>{data.review.files ? (left ? `${left} file${left > 1 ? 's' : ''} not opened yet` : 'Every file opened') : 'No files to open'}</span></div>
      {stage.key === 'loi_site' && (
        <div className="flex flex-wrap gap-4 items-center text-[13px] text-text">
          <span className="text-[12px] font-semibold text-muted">Site visited by the franchisor (optional)</span>
          <label className="flex gap-[6px] items-center"><input type="radio" name="sv" checked={visited === 'yes'} onChange={() => setVisited('yes')} /> Yes</label>
          <label className="flex gap-[6px] items-center"><input type="radio" name="sv" checked={visited === 'no'} onChange={() => setVisited('no')} /> Not yet</label>
          {visited === 'yes' && <input type="date" value={visitedOn} onChange={(e) => setVisitedOn(e.target.value)} className="min-h-[36px] px-2 rounded-[9px] border border-input-line bg-input-bg text-text" />}
        </div>
      )}
      <label className="flex flex-col gap-[6px] text-[12px] font-semibold text-muted">Remarks (required for Return or Reject)
        <textarea rows={2} value={remarks} onChange={(e) => setRemarks(e.target.value)} placeholder="e.g. The front photo is blurry; please retake it." className="border border-input-line rounded-[10px] bg-input-bg text-text text-[14px] p-[10px_12px] resize-y" />
      </label>
      {error && <span className="text-[12.5px] text-[#ef4444]">{error}</span>}
      <div className="flex gap-2 flex-wrap">
        <Button variant="approve" className="flex-1" busy={busy === 'approve'} disabled={left > 0} onClick={() => decide('approve')}>Approve {label}</Button>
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
  const create = async () => {
    setBusy(true); setError('');
    try { const r = await api.post(`/pipeline/applicants/${data.id}/activate`, { redirect_to: `${window.location.origin}/reset-password` }); onDone(r.message); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const track = [['Branch created', data.branch ? 'Done' : sent ? 'When the invite is accepted' : '—'], ['Invite sent', sent ? fmtDateTime(data.franchisee.invite_sent_at) : '—'], ['Invite accepted', data.franchisee?.invite_accepted_at ? fmtDateTime(data.franchisee.invite_accepted_at) : '—'], ['Active franchisee', data.stage === 'active' ? 'Yes' : '—']];
  return (
    <>
      <Card>
        <SectionTitle right={<span className="text-[12px] text-muted">Built from the approved site · nothing to type</span>}>Branch preview</SectionTitle>
        <div className="p-4 rounded-[12px] bg-surface-subtle border border-line flex flex-col gap-1">
          <span className="text-[20px] font-extrabold text-text">{data.branch?.name ?? data.branch_preview.name ?? '—'}</span>
          <span className="text-[13px] text-muted">{data.branch?.address ?? data.branch_preview.address ?? '—'}</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-[13.5px]">
          {[['Brand', data.brand], ['Franchisee', data.name], ['Sign-in email', data.applicant.email]].map(([k, v]) => <span key={k} className="flex flex-col gap-[3px]"><span className="text-[11px] font-bold tracking-[.06em] uppercase text-muted">{k}</span><span className="text-text">{v ?? '—'}</span></span>)}
        </div>
      </Card>
      <Card className={sent ? 'border-[#d97706]/50' : 'border-[#6366f1]/50'}>
        <SectionTitle right={<span className={`text-[12px] font-bold ${sent ? 'text-[#d97706]' : 'text-[#6366f1]'}`}>{data.stage === 'active' ? 'Active' : sent ? 'Invite sent · waiting for the franchisee' : 'Ready to create'}</span>}>Franchisee account</SectionTitle>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">{track.map(([t, w], i) => (
          <span key={t} className="flex flex-col gap-[5px]"><span className="h-[5px] rounded-[3px]" style={{ background: w !== '—' && !(i === 0 && !data.branch) ? '#22c55e' : 'var(--border)' }} /><span className="text-[12px] font-semibold text-text">{t}</span><span className="text-[11px] text-muted">{w}</span></span>
        ))}</div>
        <span className="text-[12.5px] text-muted">{sent ? 'The franchisee gets an email to set their own password. They become an Active franchisee when they sign in; the branch workspace (inventory, supply requests) opens for them.' : 'Creating the branch also makes the franchisee account and emails a sign-in invite. Admin never sees or sets the password.'}</span>
        {error && <span className="text-[12.5px] text-[#ef4444]">{error}</span>}
        {isAdmin && !sent && <Button variant="primary" className="w-max" busy={busy} onClick={create}>Create branch and send invite</Button>}
        {isAdmin && sent && data.stage !== 'active' && <Link to="/users" className="text-[13px] font-semibold text-accent">Resend the invite from Users</Link>}
      </Card>
    </>
  );
}
