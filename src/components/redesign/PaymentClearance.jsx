// Payment clearance: one record that the applicant's payment, made outside the system, is complete.
// Date, OR/AR number and proof only: no amounts and no list of payments (Scope and Limitation).
//  - Sales fills it in (or asks the applicant to send the proof on a private link), then submits;
//  - Admin opens the proof and confirms once, or returns it with a reason.
// It can be recorded from the signed agreement on. Training does not wait for it; the branch account does.
import React, { useEffect, useState } from 'react';
import { FaFileLines, FaPaperclip, FaXmark } from 'react-icons/fa6';
import { api, fetchBlob, firstValidationMessage } from '../../lib/api';
import { fmtDate, fmtDateTime } from './ui';
import { ConfirmBox, Facts, Remark, Section, SmallButton } from '../applicants/RecordParts';
import useConfirm from '../ConfirmAction';

const MAX_FILES = 3;
const input = 'min-h-[38px] px-3 rounded-[6px] border border-input-line bg-input-bg text-text text-[13.5px] w-full';
const label = 'flex flex-col gap-[6px] text-[12px] text-muted';
const TONE = { none: 'text-muted', uploaded: 'text-[#fbbf24] light:text-[#b45309]', submitted: 'text-[#8b8cff]', returned: 'text-[#f87171] light:text-[#c9374a]', confirmed: 'text-[#4ade80]' };
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());

async function openProof(applicantId, file) {
  const blob = await fetchBlob(`/applicants/${applicantId}/documents/${file.id}/download`);
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function PaymentClearance({ data, role, readOnly = false, onDone, reload }) {
  const [confirm, question] = useConfirm();
  const pay = data.clearance;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [link, setLink] = useState(null);
  const [asking, setAsking] = useState(null); // confirm | return: asked once more before it is saved
  const [reason, setReason] = useState('');
  if (!pay) return null;
  const row = pay.row;
  const agreement = data.signed.some((d) => d.kind === 'agreement') || data.stage !== 'payment';
  const canSend = role === 'sales' && !readOnly && !data.closed && !pay.done && pay.state !== 'submitted' && agreement;
  const canDecide = role === 'admin' && !readOnly && pay.state === 'submitted';
  const unopened = pay.files.filter((f) => !f.opened_by_me).length;
  const run = async (key, call, done) => {
    setBusy(key); setError('');
    try { const r = await call(); done(r); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(''); }
  };
  const open = (f) => run('open', () => openProof(data.id, f), () => reload?.());
  const ask = () => run('ask', () => api.post(`/pipeline/applicants/${data.id}/links`, { kind: 'clearance', origin: window.location.origin }), (r) => { setLink({ ...r.data, message: r.message }); reload?.(); });
  const decide = (decision) => run(decision, () => api.post(`/pipeline/applicants/${data.id}/clearance/${decision}`, decision === 'return' ? { reason } : {}), (r) => { setAsking(null); setReason(''); onDone(r.message); });
  const lastLink = data.links.find((l) => l.stage === 'clearance');
  const details = row && [
    ['Date fully paid', fmtDate(row.paid_on)], ['OR/AR number', row.or_number], ['Remarks', row.remarks],
    ['Submitted by', row.submitted_by ? `${row.submitted_by} · ${fmtDate(row.submitted_at)}` : `The applicant · ${fmtDate(row.submitted_at)}`],
    ['Confirmed by', pay.state === 'confirmed' ? `${row.reviewed_by ?? 'Admin'} · ${fmtDate(row.reviewed_at)}` : null],
  ].filter(([, v]) => v);

  return (
    <Section title="Payment clearance" className={canDecide ? 'border-[#6366f1]/60' : ''} right={<span className={`${pay.older ? TONE.confirmed : TONE[pay.state] ?? 'text-muted'}`}>{pay.label}</span>}>
      {pay.state === 'returned' && <Remark>Returned by {row.reviewed_by ?? 'Admin'}: {row.return_reason}</Remark>}
      {pay.older && <p className="m-0 text-[13px] text-muted">Verified under the previous process. Nothing more to record.</p>}
      {!pay.done && pay.state === 'none' && (
        <p className="m-0 text-[13px] text-muted max-w-[70ch]">{agreement
          ? 'Recorded once the applicant has fully paid. Needed before the branch account is created.'
          : 'Opens after the franchise agreement is signed.'}</p>
      )}
      {details && !canSend && <Facts rows={details} />}
      {!canSend && pay.files.length > 0 && (
        <span className="flex flex-wrap gap-2">{pay.files.map((f) => (
          <button key={f.id} type="button" onClick={() => open(f)} className="inline-flex items-center gap-2 min-h-[38px] px-3 rounded-[6px] border border-line bg-surface-subtle text-[13px] font-medium text-text cursor-pointer hover:border-line-strong max-w-full">
            <FaFileLines aria-hidden="true" className="flex-none text-[#8b8cff]" /><span className="truncate">{f.original_name}</span>
            {canDecide && <span className={`flex-none text-[11.5px] ${f.opened_by_me ? 'text-[#4ade80]' : 'text-[#fbbf24] light:text-[#b45309]'}`}>{f.opened_by_me ? 'Opened' : 'Not opened yet'}</span>}
          </button>
        ))}</span>
      )}

      {canSend && <ClearanceForm key={`${pay.state}-${row?.updated_at ?? ''}`} data={data} pay={pay} onOpen={open} onDone={onDone} />}
      {canSend && pay.state !== 'uploaded' && (
        <div className="flex flex-col gap-2 pt-3 border-t border-line">
          <span className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12.5px] text-muted">No receipt yet?{lastLink ? ` Link sent ${fmtDateTime(lastLink.created_at)}${lastLink.opened_at ? ', opened' : ', not opened yet'}.` : ' The applicant can send it on a private link.'}</span>
            <SmallButton variant="outline" className="min-h-[36px]" busy={busy === 'ask'} onClick={() => confirm({ title: lastLink ? 'Send a new link?' : 'Ask the applicant for the proof?', name: data.name, sub: data.applicant?.email, text: 'A private link is emailed. The applicant uploads the proof of payment on it.', action: 'Yes, send', run: ask })}>{lastLink ? 'Resend link' : 'Ask the applicant for the proof'}</SmallButton>
          </span>
          {link && <span className="flex flex-wrap gap-2 items-center text-[12px]"><span className="text-muted">{link.message}</span><code className="break-all text-text">{link.url}</code><SmallButton variant="outline" className="min-h-[32px]" onClick={() => navigator.clipboard?.writeText(link.url)}>Copy</SmallButton></span>}
        </div>
      )}

      {canDecide && (
        <div className="flex flex-wrap items-center justify-end gap-[8px]">
          {unopened > 0 && <span className="mr-auto text-[12.5px] text-muted">Open the proof first.</span>}
          <SmallButton onClick={() => { setError(''); setAsking('return'); }}>Return</SmallButton>
          <SmallButton variant="approve" disabled={unopened > 0} onClick={() => { setError(''); setAsking('confirm'); }}>Confirm fully paid</SmallButton>
        </div>
      )}
      {question}
      {asking && <ConfirmBox title={asking === 'confirm' ? 'Confirm fully paid?' : 'Return to Sales?'} name={data.name} sub={`OR/AR ${row.or_number}, paid ${fmtDate(row.paid_on)}`}
        text={asking === 'confirm' ? 'The payment is recorded as complete. This is needed before the branch account is created.' : 'Sales corrects the payment record and submits it again.'}
        reason={asking === 'confirm' ? null : { label: 'What should Sales correct?', placeholder: 'e.g. The receipt number cannot be read', value: reason, onChange: setReason }}
        action={asking === 'confirm' ? 'Yes, confirm' : 'Return to Sales'} variant={asking === 'confirm' ? 'approve' : 'primary'} busy={busy === asking} error={error} onConfirm={() => decide(asking)} onClose={() => setAsking(null)} />}
      {error && !asking && <span role="alert" className="text-[12.5px] text-[#ef4444]">{error}</span>}
    </Section>
  );
}

function ClearanceForm({ data, pay, onOpen, onDone }) {
  const [form, setForm] = useState({ paid_on: String(pay.row?.paid_on ?? '').slice(0, 10), or_number: pay.row?.or_number ?? '', remarks: pay.row?.remarks ?? '' });
  const [kept, setKept] = useState(pay.files);
  const [files, setFiles] = useState([]);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  useEffect(() => { setKept((k) => pay.files.filter((f) => k.some((x) => x.id === f.id))); }, [pay.files]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e.target.value }));
  const count = kept.length + files.length;
  const [confirm, question] = useConfirm();
  const ready = form.paid_on && form.or_number.trim() && count > 0;
  const submit = async () => {
    setBusy(true); setErrors({});
    const body = new FormData();
    Object.entries(form).forEach(([k, v]) => body.set(k, v));
    body.set('keep_ids', kept.map((f) => f.id).join(','));
    files.forEach((f) => body.append('file[]', f));
    try { const r = await api.post(`/pipeline/applicants/${data.id}/clearance`, body); onDone(r.message); } catch (e) { setErrors(e.errors && Object.keys(e.errors).length ? e.errors : { form: [firstValidationMessage(e)] }); } finally { setBusy(false); }
  };
  const err = (k) => errors[k] && <span className="text-[12px] text-[#ef4444] font-medium">{errors[k][0]}</span>;
  const chip = 'inline-flex items-center gap-2 min-h-[36px] pl-3 pr-1 rounded-[6px] border border-line bg-surface-subtle text-[12.5px] text-text max-w-full';
  const drop = (onClick, name) => <button type="button" aria-label={`Remove ${name}`} onClick={onClick} className="flex-none w-7 h-7 grid place-items-center rounded-[5px] border-0 bg-transparent text-muted cursor-pointer hover:text-text hover:bg-hover"><FaXmark aria-hidden="true" /></button>;
  return (
    <div className="flex flex-col gap-3">
      {pay.state === 'uploaded' && <span className="text-[13px] text-[#fbbf24] light:text-[#b45309]">The applicant sent these. Open the proof, check the details, then submit.</span>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <label className={label}>Date fully paid<input type="date" max={today()} value={form.paid_on} onChange={set('paid_on')} className={input} />{err('paid_on')}</label>
        <label className={label}>OR/AR number of the final payment<input value={form.or_number} onChange={set('or_number')} maxLength={60} placeholder="As printed on the receipt" className={input} />{err('or_number')}</label>
      </div>
      <div className={label}>Proof of payment
        <span className="flex flex-wrap gap-2 items-center">
          {kept.map((f) => <span key={f.id} className={chip}><button type="button" onClick={() => onOpen(f)} className="truncate border-0 bg-transparent p-0 text-accent font-medium cursor-pointer">{f.original_name}</button>{drop(() => setKept(kept.filter((x) => x !== f)), f.original_name)}</span>)}
          {files.map((f) => <span key={`${f.name}-${f.size}`} className={chip}><span className="truncate">{f.name}</span>{drop(() => setFiles(files.filter((x) => x !== f)), f.name)}</span>)}
          {count < MAX_FILES && (
            <label className="inline-flex items-center gap-2 min-h-[36px] px-3 rounded-[6px] border border-dashed border-line-strong text-[12.5px] font-medium text-[#8b8cff] cursor-pointer hover:bg-hover focus-within:outline focus-within:outline-2 focus-within:outline-[#6366f1]">
              <FaPaperclip aria-hidden="true" /> {count ? 'Add another' : 'Attach the receipt'}
              <input type="file" multiple accept="image/png,image/jpeg,application/pdf" className="sr-only" onChange={(e) => { setFiles([...files, ...e.target.files].slice(0, MAX_FILES - kept.length)); e.target.value = ''; }} />
            </label>
          )}
        </span>
        <span>Photo or PDF, up to {MAX_FILES} files</span>{err('file')}
      </div>
      <label className={label}>Remarks (optional)<input value={form.remarks} onChange={set('remarks')} maxLength={1000} className={input} /></label>
      {['form', 'clearance', 'stage'].map((k) => <React.Fragment key={k}>{err(k)}</React.Fragment>)}
      <SmallButton variant="primary" className="w-max" busy={busy} disabled={!ready} onClick={() => confirm({ title: 'Submit the payment to Admin?', name: data.name, sub: `OR/AR ${form.or_number.trim()}, paid ${fmtDate(form.paid_on)}`, text: 'Admin checks the proof and confirms the applicant is fully paid.', action: 'Yes, submit', run: submit })}>{pay.state === 'returned' ? 'Submit again to Admin' : 'Submit to Admin'}</SmallButton>
      {question}
    </div>
  );
}
