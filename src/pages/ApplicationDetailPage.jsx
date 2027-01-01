// Application Detail (redesign): one applicant's whole application, read-only, by the 7 stages
// (Inquiry first). Works the same for new applicants (the redesigned flow) and for records from the
// older process: their files and details appear under the stage they belong to. Requirements the
// redesign removed (proof of funds / bank certificate, initial interview) are not shown.
// A page, not a modal; CSV and PDF downloads of what is shown.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { jsPDF } from 'jspdf';
import { FaChevronLeft, FaFileCsv, FaFileLines, FaFilePdf } from 'react-icons/fa6';
import { api, fetchBlob, firstValidationMessage } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { readLastList } from '../lib/lastList';
import { Notice } from '../components/ApiUi';
import { SkeletonShape } from '../components/SkeletonView';
import { sampleRecord } from '../lib/skeletonSamples';
import { Button, Card, Chip, SectionTitle, fmtDate, fmtDateTime } from '../components/redesign/ui';
import { CHANNEL_LABEL, OUTCOME_LABEL } from '../components/redesign/ContactLog';
import SectionTabs from '../components/redesign/SectionTabs';
import PaymentStage from '../components/redesign/PaymentStage';
import HistoryCard from '../components/redesign/HistoryCard';
import { SignedRow } from './ApplicantRecord';
import EmptyArt from '../components/EmptyArt';

const SOURCE_LABEL = { gmail: 'Email', walk_in: 'Walk-in', call: 'SMS / call', other: 'Other', facebook: 'Facebook', viber: 'Viber', referral: 'Referral', instagram: 'Instagram', telegram: 'Telegram' };
const TABS = [
  ['inquiry', 'Inquiry'], ['orientation', 'Orientation & Tasting'], ['application', 'Application'], ['loi_site', 'LOI & Site'],
  ['payment', 'Franchise Agreement'], ['training', 'Setup & Training'], ['activation', 'Branch & Activation'], ['history', 'History'],
];
const FORM_SECTION = { personal: 'Personal details', contact: 'Contact', valid_id: 'Valid ID', site: 'Preferred location', experience: 'Business experience', funds: 'Source of funds', ownership: 'Ownership type', references: 'Character references', declaration: 'Declaration' };
const ID_TYPE = { philsys: 'PhilSys National ID', passport: 'Passport', drivers_license: "Driver's license", umid: 'UMID', prc: 'PRC ID', postal: 'Postal ID', voters: "Voter's ID", sss: 'SSS ID' };
const human = (k) => String(k).replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
const show = (v) => {
  if (v === null || v === undefined || v === '') return '—';
  if (typeof v === 'boolean') return v ? 'Yes' : 'No';
  if (Array.isArray(v)) return v.length ? v.map((x) => (typeof x === 'object' ? Object.values(x).filter(Boolean).join(' · ') : x)).join('; ') : '—';
  if (typeof v === 'object') return Object.values(v).filter((x) => x !== null && x !== '').join(', ') || '—';
  if (/^\d{4}-\d{2}-\d{2}T/.test(String(v))) return fmtDateTime(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(v))) return fmtDate(v);
  return String(v);
};

async function openPath(path) {
  const blob = await fetchBlob(path);
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

/** Everything shown, as data: [{ key, label, status, groups: [{ title, rows: [[label, value]], files: [{ name, path }] }] }]. */
function buildStages(rec, report) {
  const stageOf = (k) => rec.stages.find((s) => s.key === k);
  const status = (k) => {
    const s = stageOf(k);
    if (!s) return '';
    const sub = s.submission;
    if (s.state === 'done') return sub?.older_record ? 'Completed (older record)' : `Approved${sub?.reviewed_by ? ` by ${sub.reviewed_by}` : ''}${sub?.reviewed_at ? ` · ${fmtDate(sub.reviewed_at)}` : ''}`;
    if (s.state === 'current') return sub?.state === 'submitted' ? 'Waiting for Admin review' : sub?.state === 'returned' ? 'Returned to Sales' : 'Current stage';
    return 'Not reached yet';
  };
  const req = (key) => report?.requirements?.items?.find((i) => i.key === key);
  const reqFiles = (key) => (req(key)?.files ?? []).filter((d) => !d.replaced_at).map((d) => ({ name: d.original_name, path: `/applicants/${rec.id}/requirements/${key}/documents/${d.id}/download` }));
  const acts = (types) => (report?.activity_rows ?? []).filter((a) => types.includes(a.activity_type) && a.approval_status !== 'rejected');
  const sessionGroups = (types, title) => acts(types).map((a) => ({
    title: `${title} · ${fmtDateTime(a.starts_at)}`,
    rows: [
      ['Status', a.status === 'completed' ? 'Attended' : a.status === 'no_show' ? `Did not attend${a.no_show_reason ? ` — ${a.no_show_reason}` : ''}` : human(a.status)],
      ['Where', a.venue], ['Handler', a.handler_name], ['Brand chosen', a.selected_brand_name || a.tasted_brand_name],
      ['Logged by', a.completion_submitted_by], ['Verified by', a.reviewed_by ? `${a.reviewed_by}${a.reviewed_at ? ` · ${fmtDate(a.reviewed_at)}` : ''}` : null],
    ],
    files: (a.proof_documents ?? []).map((d) => ({ name: d.original_name, path: `/applicants/${rec.id}/documents/${d.id}/download` })),
  }));
  const inq = rec.inquiry;
  const site = rec.site ?? {};
  const pay = rec.clearance;
  const oldSite = req('proposed_site');
  const form = rec.application?.data ?? null;
  const vid = rec.valid_id;
  const oldId = req('government_id');

  return [
    {
      key: 'inquiry', label: 'Inquiry', status: inq ? `Became an applicant · ${fmtDate(rec.applicant.created_at)}` : 'Added directly as an applicant',
      groups: [
        { title: 'Applicant', rows: [['Name', rec.applicant.full_name], ['Applicant ID', rec.applicant.code], ['Email', rec.applicant.email], ['Phone', rec.applicant.phone], ['Current residence', rec.applicant.residence]] },
        inq && {
          title: 'Inquiry',
          rows: [
            ['Lead ID', inq.lead_code], ['Inquiry date', inq.inquiry_date], ['Source', `${SOURCE_LABEL[inq.source] ?? human(inq.source ?? '—')}${inq.submitted_via === 'form' ? ' · via the inquiry form' : ' · added by staff'}`],
            ['Brand of interest', inq.brand ?? 'Not sure yet'], ['Preferred location', inq.preferred_text], ['Budget', inq.budget_range],
            ['Message', inq.message], ['Email confirmed', inq.email_confirmed_at ? fmtDateTime(inq.email_confirmed_at) : (inq.email ? 'Not yet' : null)],
            ['Added by', inq.encoded_by], ['Endorsed to', inq.endorsed_to],
          ],
        },
        inq?.contacts?.length && {
          title: 'Contact log', rows: inq.contacts.map((c) => [fmtDateTime(c.contacted_at), `${CHANNEL_LABEL[c.channel] ?? human(c.channel ?? '')} · ${OUTCOME_LABEL[c.outcome] ?? human(c.outcome ?? '')}${c.by ? ` · ${c.by}` : ''}${c.notes ? ` — ${c.notes}` : ''}`]),
        },
      ].filter(Boolean),
    },
    {
      key: 'orientation', label: 'Orientation & Tasting', status: status('orientation'),
      groups: [
        { title: 'Brand', rows: [['Brand', `${rec.applicant.brand ?? '—'}${rec.applicant.brand_locked ? ' · locked' : ''}`]] },
        ...sessionGroups(['orientation', 'product_tasting'], 'Orientation & Tasting'),
      ],
    },
    {
      key: 'application', label: 'Application', status: status('application'),
      signed: rec.signed.filter((d) => d.kind === 'application'),
      groups: [
        vid ? { title: 'Valid ID', rows: [['ID type', ID_TYPE[vid.id_type] ?? human(vid.id_type ?? '')], ['ID number', vid.id_number], ['Name on the ID', [vid.first_name, vid.middle_name, vid.last_name].filter(Boolean).join(' ')], ['Birthdate', vid.birthdate], ['Read from', vid.source === 'qr' ? 'PhilSys QR (automatic)' : 'Typed by the applicant'], ['Name matches the record', vid.name_matches]], files: vid.document_id ? [{ name: 'ID photo', path: `/applicants/${rec.id}/documents/${vid.document_id}/download` }] : [] }
          : oldId && oldId.status !== 'pending' && { title: 'Valid ID (older process)', rows: Object.entries(oldId.data ?? {}).map(([k, v]) => [human(k), show(v)]), files: reqFiles('government_id') },
        ...(form ? Object.entries(form).filter(([k]) => FORM_SECTION[k] && k !== 'valid_id').map(([k, v]) => ({
          title: `Application form · ${FORM_SECTION[k]}`, rows: typeof v === 'object' && v ? Object.entries(v).map(([f, x]) => [human(f), show(x)]) : [[FORM_SECTION[k], show(v)]],
        })) : []),
        !form && req('application_form')?.files?.length && { title: 'Application form (older process)', rows: [], files: reqFiles('application_form') },
      ].filter(Boolean),
    },
    {
      key: 'loi_site', label: 'LOI & Site', status: status('loi_site'),
      signed: rec.signed.filter((d) => d.kind === 'loi'),
      groups: [
        (report?.loi_documents ?? []).some((d) => !d.removed_at && !d.replaced_at) && {
          title: 'Letter of Intent (older process)', rows: [],
          files: report.loi_documents.filter((d) => !d.removed_at && !d.replaced_at).map((d) => ({ name: d.original_name, path: `/applicants/${rec.id}/documents/${d.id}/download` })),
        },
        (site.location || site.site_type) && {
          title: 'Proposed site',
          rows: [['Address', site.text], ['Site type', site.site_type], ['Floor area', site.floor_area_sqm ? `${site.floor_area_sqm} sqm${site.min_area ? ` (brand minimum ${site.min_area} sqm)` : ''}` : null],
            ['Notes', site.notes]],
          files: (site.photos ?? []).map((p) => ({ name: p.original_name ?? human(p.slot ?? 'Photo'), path: `/applicants/${rec.id}/documents/${p.id}/download` })),
        },
        !site.location && oldSite && Object.keys(oldSite.data ?? {}).length > 0 && {
          title: 'Proposed site (older process)', rows: Object.entries(oldSite.data).map(([k, v]) => [human(k), show(v)]), files: reqFiles('proposed_site'),
        },
      ].filter(Boolean),
    },
    {
      key: 'payment', label: 'Franchise Agreement', status: status('payment'),
      signed: rec.signed.filter((d) => d.kind === 'agreement'),
      groups: [
        pay && {
          title: 'Payment clearance',
          rows: [['Status', pay.label], ['Date fully paid', pay.row?.paid_on], ['OR/AR number', pay.row?.or_number], ['Remarks', pay.row?.remarks], ['Submitted by', pay.row ? pay.row.submitted_by ?? 'The applicant' : null],
            ['Confirmed by', pay.state === 'confirmed' ? `${pay.row.reviewed_by ?? 'Admin'} · ${fmtDate(pay.row.reviewed_at)}` : null]].filter(([, v]) => v),
          files: pay.files.map((d) => ({ name: d.original_name, path: `/applicants/${rec.id}/documents/${d.id}/download` })),
        },
        req('franchise_agreement')?.files?.length && { title: 'Signed franchise agreement (older process)', rows: [], files: reqFiles('franchise_agreement') },
      ].filter(Boolean),
    },
    { key: 'training', label: 'Setup & Training', status: status('training'), groups: sessionGroups(['training'], 'Crew training') },
    {
      key: 'activation', label: 'Branch & Activation', status: rec.stage === 'active' ? 'Active franchisee' : status('activation'),
      groups: [
        { title: 'Branch', rows: [['Branch name', rec.branch?.name ?? rec.branch_preview?.name], ['Branch code', rec.branch?.branch_code], ['Address', rec.branch?.address ?? rec.branch_preview?.address]] },
        { title: 'Franchisee account', rows: [['Invite sent', rec.franchisee?.invite_sent_at ? fmtDateTime(rec.franchisee.invite_sent_at) : null], ['Invite accepted', rec.franchisee?.invite_accepted_at ? fmtDateTime(rec.franchisee.invite_accepted_at) : null]] },
      ],
    },
  ];
}

export default function ApplicationDetailPage() {
  const { id } = useParams();
  const { user } = useAuth();
  // Opened from Applicant monitoring: Back returns to that list, in the category it was left.
  const fromList = Boolean(useLocation().state?.fromList);
  const back = fromList ? { to: `/applicants${readLastList(user?.id)?.search ?? ''}`, state: { back: true }, title: 'Back to Applicants' } : { to: '/applicants/older?tab=detail', title: 'Back to Application Detail' };
  const [loaded, setRec] = useState(null);
  const [report, setReport] = useState(null);
  const [error, setError] = useState('');
  const [tab, setTab] = useState('inquiry');
  const [msg, setMsg] = useState('');
  const [older, setOlder] = useState(false); // payments recorded one by one, before the single clearance
  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api.get(`/pipeline/applicants/${id}`), api.get(`/applicants/${id}/report`).catch(() => ({ data: null }))]);
      setRec(a.data); setReport(b.data); setError('');
    } catch (e) { setError(firstValidationMessage(e)); }
  }, [id]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { api.get(`/applicants/${id}/payment-record`).then((r) => setOlder(Boolean(r.data?.earlier_entries?.length || r.data?.required?.some((i) => i.entry)))).catch(() => {}); }, [id]);
  const waiting = !loaded;
  const rec = useMemo(() => loaded ?? sampleRecord(id), [loaded, id]); // a sample gives the loading view its shape
  const stages = useMemo(() => buildStages({ ...rec, id: Number(id) }, report), [rec, report, id]);
  if (error && waiting) return <Notice type="error">{error}</Notice>;

  const flat = () => stages.flatMap((s) => [['Stage', s.label, 'Status', s.status], ...s.groups.flatMap((g) => g.rows.filter(([, v]) => v !== null && v !== undefined && v !== '').map(([k, v]) => [s.label, g.title, k, show(v)]))]);
  const csv = () => {
    const rows = [['Stage', 'Section', 'Field', 'Value'], ...flat().filter((r) => r[0] !== 'Stage')];
    const text = rows.map((r) => r.map((x) => `"${String(x).replace(/"/g, '""')}"`).join(',')).join('\r\n');
    const url = URL.createObjectURL(new Blob([`﻿${text}`], { type: 'text/csv' }));
    const a = document.createElement('a'); a.href = url; a.download = `application-${rec.code}.csv`; a.click(); URL.revokeObjectURL(url);
  };
  const pdf = () => {
    const doc = new jsPDF({ unit: 'pt', format: 'a4' });
    let y = 48;
    const line = (text, size = 10, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal'); doc.setFontSize(size);
      for (const part of doc.splitTextToSize(String(text), 500)) { if (y > 790) { doc.addPage(); y = 48; } doc.text(part, 48, y); y += size + 5; }
    };
    line(`Application Detail · ${rec.name} · ${rec.code}`, 15, true);
    line(`Brand: ${rec.brand ?? '—'} · Sales: ${rec.sales ?? '—'} · Printed ${fmtDateTime(new Date())}`, 9);
    for (const s of stages) {
      y += 8; line(`${s.label} — ${s.status}`, 12, true);
      for (const g of s.groups) {
        line(g.title, 10, true);
        for (const [k, v] of g.rows) if (v !== null && v !== undefined && v !== '') line(`${k}: ${show(v)}`, 9.5);
        for (const f of g.files ?? []) line(`File: ${f.name}`, 9.5);
      }
      for (const d of s.signed ?? []) line(`Signed: ${{ loi: 'Letter of Intent', application: 'Application form', agreement: 'Franchise agreement' }[d.kind]} v${d.version} · ${fmtDateTime(d.signed_at)}`, 9.5);
    }
    doc.save(`application-${rec.code}.pdf`);
  };
  const shown = stages.find((s) => s.key === tab);
  const stateOf = (k) => rec.stages.find((s) => s.key === k)?.state;

  return (
    <div className="page-container w-full max-w-[1680px] mx-auto box-border px-[14px] min-[861px]:pl-[34px] min-[861px]:pr-[20px] pt-[12px] pb-[24px] flex flex-col gap-[16px]">
      <SectionTabs set="applicants" />
      <SkeletonShape when={waiting} label="Loading the application" className="flex flex-col gap-[16px]">
      <div className="flex flex-wrap justify-between items-center gap-3 p-[18px_20px] border border-line rounded-[16px] bg-panel">
        <div className="flex flex-col gap-1 min-w-0">
          <span className="text-[11px] font-extrabold tracking-[.1em] uppercase text-muted">Application detail · {rec.stage_label}</span>
          <h1 className="m-0 text-[22px] font-extrabold text-text uppercase tracking-[.02em]">{rec.name} <span className="text-muted font-bold normal-case">· {rec.code}</span></h1>
          <span className="text-[13px] text-muted">{rec.brand ?? 'No brand yet'} · Handled by {rec.sales ?? '—'}</span>
        </div>
        <span className="flex gap-2 flex-wrap">
          <Link to={`/applicants/${id}`}><Button variant="outline">Open full record</Button></Link>
          <Button variant="outline" onClick={csv}><FaFileCsv aria-hidden="true" /> CSV</Button>
          <Button variant="outline" onClick={pdf}><FaFilePdf aria-hidden="true" /> PDF</Button>
          <Link {...back}><Button variant="outline"><FaChevronLeft aria-hidden="true" /> Back</Button></Link>
        </span>
      </div>

      <nav aria-label="Application stages" className="flex flex-wrap gap-[6px]">
        {TABS.map(([k, l], i) => {
          const st = stateOf(k);
          const on = tab === k;
          return (
            <button key={k} type="button" aria-pressed={on} onClick={() => setTab(k)}
              className={`min-h-[38px] px-[14px] rounded-[10px] border text-[13px] font-semibold cursor-pointer inline-flex items-center gap-2 ${on ? 'border-[#6366f1] bg-surface-strong text-text' : 'border-line bg-transparent text-muted hover:text-text'}`}>
              {k !== 'history' && <span className={`w-[20px] h-[20px] rounded-full grid place-items-center text-[10.5px] font-extrabold ${st === 'done' || k === 'inquiry' ? 'bg-[#22c55e] text-[#06210f]' : st === 'current' ? 'bg-[#6366f1] text-white' : 'bg-surface-strong text-muted'}`}>{i + 1}</span>}
              {l}
            </button>
          );
        })}
      </nav>
      {msg && <Notice type="info">{msg}</Notice>}

      {tab === 'history' ? <HistoryCard items={rec.history} defaultOpen /> : shown && (
        <div className="flex flex-col gap-[14px]">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="m-0 text-[18px] font-extrabold text-text">{shown.label}</h2>
            <Chip className="bg-surface-subtle text-text-secondary">{shown.status}</Chip>
          </div>
          {/* one stage: what was recorded, its files and signed documents */}
          <>
              {!shown.groups.length && !(shown.signed ?? []).length && <Card><EmptyArt small art="people" title="Nothing *recorded* here yet" text={stateOf(shown.key) === 'locked' ? 'The applicant has not reached this stage.' : 'Details show up here as this stage is worked on.'} /></Card>}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-[14px] items-start">
                {shown.groups.map((g) => (
                  <Card key={g.title}>
                    <SectionTitle>{g.title}</SectionTitle>
                    {g.rows.length > 0 && (
                      <dl className="m-0 grid grid-cols-[minmax(120px,190px)_minmax(0,1fr)] gap-[8px_14px] text-[13px]">
                        {g.rows.map(([k, v], i) => (
                          <React.Fragment key={`${k}-${i}`}><dt className="text-muted">{k}</dt><dd className="m-0 text-text break-words">{show(v)}</dd></React.Fragment>
                        ))}
                      </dl>
                    )}
                    {(g.files ?? []).length > 0 && (
                      <span className="flex flex-wrap gap-2">
                        {g.files.map((f) => (
                          <button key={f.path} type="button" onClick={() => openPath(f.path).catch((e) => setMsg(e.message))}
                            className="inline-flex items-center gap-[6px] min-h-[32px] px-[10px] rounded-[8px] border border-line bg-surface-subtle text-[12px] font-semibold text-accent cursor-pointer max-w-[260px]">
                            <FaFileLines aria-hidden="true" /><span className="truncate">{f.name}</span>
                          </button>
                        ))}
                      </span>
                    )}
                  </Card>
                ))}
                {(shown.signed ?? []).length > 0 && (
                  <Card><SectionTitle>Signed documents</SectionTitle>{shown.signed.map((d) => <SignedRow key={d.id} data={{ ...rec, id: Number(id) }} doc={d} />)}</Card>
                )}
              </div>
              {shown.key === 'payment' && older && <><h3 className="m-0 mt-2 text-[15px] font-extrabold text-text">Earlier payment entries</h3><PaymentStage applicantId={Number(id)} active={false} /></>}
          </>
        </div>
      )}
      </SkeletonShape>
    </div>
  );
}
