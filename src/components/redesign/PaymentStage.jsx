// Stage 5 · Payment, inside the Applicant record (no modal). Same rules as the Payment Record API:
//  - Admin sets the required payments (names only) and the Package or basis note, then verifies or
//    rejects each entry after opening its receipt;
//  - the assigned Sales user records one entry per required payment (date, method, OR/AR no.,
//    reference no., receipt) and can edit it while it waits, or resubmit after a rejection.
// Proof of payment only: no amount is asked for, stored or computed (Scope and Limitation).
import React, { useCallback, useEffect, useState } from 'react';
import { FaCircleInfo, FaFileLines, FaPen, FaPlus, FaReceipt, FaTrash } from 'react-icons/fa6';
import { api, fetchBlob, firstValidationMessage } from '../../lib/api';
import { Notice } from '../ApiUi';
import { Button, Card, Chip, SectionTitle, fmtDate, fmtDateTime } from './ui';

const STATUS_STYLE = {
  not_yet_paid: 'bg-surface-strong text-muted',
  for_verification: 'bg-[rgba(99,102,241,.16)] text-[#6366f1]',
  verified: 'bg-[rgba(34,197,94,.15)] text-[#16a34a]',
  rejected: 'bg-[rgba(239,68,68,.14)] text-[#ef4444]',
};
const BADGE_STYLE = { unpaid: 'text-[#d97706]', for_verification: 'text-[#6366f1]', completed: 'text-[#16a34a]' };
const input = 'min-h-[40px] px-3 rounded-[6px] border border-input-line bg-input-bg text-text text-[13.5px] w-full';
const label = 'flex flex-col gap-[6px] text-[12.5px] font-semibold text-text-secondary';

async function openFile(path) {
  const blob = await fetchBlob(path);
  const url = URL.createObjectURL(blob);
  window.open(url, '_blank', 'noopener');
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export default function PaymentStage({ applicantId, active, onChanged }) {
  const [record, setRecord] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [editingPlan, setEditingPlan] = useState(false);
  const [form, setForm] = useState(null); // { item, entry? }
  const load = useCallback(async () => {
    try { const r = await api.get(`/applicants/${applicantId}/payment-record`); setRecord(r.data); setError(''); } catch (e) { setError(firstValidationMessage(e)); }
  }, [applicantId]);
  useEffect(() => { load(); }, [load]);
  const after = async (promise, done) => {
    setMsg('');
    try { const r = await promise; setRecord(r.data?.payment_record ?? r.data); setMsg(r.message ?? done); onChanged?.(); return true; } catch (e) { setMsg(firstValidationMessage(e)); return false; }
  };
  if (error && !record) return <Notice type="error">{error}</Notice>;
  if (!record) {
    return (
      <div role="status" aria-label="Loading the payments" className="flex flex-col gap-[14px]">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-[10px]">
          {[0, 1, 2].map((i) => <span key={i} className="p-[14px_16px] rounded-[8px] border border-line bg-panel flex flex-col gap-[10px]"><span className="sk-fill h-[11px] w-[70px]" /><span className="sk-fill h-[20px] w-[110px]" /><span className="sk-fill h-[11px] w-[150px]" /></span>)}
        </div>
        <span className="p-[16px] rounded-[8px] border border-line bg-panel flex flex-col gap-[18px]"><span className="sk-fill h-[14px] w-[150px]" />{[0, 1, 2].map((i) => <span key={i} className="sk-fill h-[13px] w-[75%]" />)}</span>
      </div>
    );
  }

  const total = record.required_count;
  const verified = record.verified_count;
  const pct = total ? Math.round((verified / total) * 100) : 0;
  const nextItem = record.required.find((i) => i.status !== 'verified');
  const waiting = !total ? { who: 'Admin', what: 'Set the required payments' }
    : record.all_verified ? { who: 'Sales', what: 'Submit the stage for review' }
      : nextItem?.status === 'for_verification' ? { who: 'Admin', what: `Verify: ${nextItem.name}` }
        : { who: 'Sales', what: `Record: ${nextItem?.name ?? '—'}` };
  const receiptPath = (entry, doc) => `/applicants/${applicantId}/payments/${entry.id}/documents/${doc.id}/download`;
  const openReceipt = async (entry, doc) => { try { await openFile(receiptPath(entry, doc)); await load(); } catch (e) { setMsg(e.message); } };

  return (
    <div className="flex flex-col gap-[14px]">
      {/* Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-[10px]">
        <div className="p-[12px_16px] rounded-[8px] border border-line bg-panel flex flex-col gap-[6px]">
          <span className="text-[12px] font-semibold text-muted">Verified</span>
          <span className="text-[22px] font-extrabold text-[#16a34a] tabular-nums">{verified} of {total}</span>
          <span className="h-[5px] rounded-full bg-surface-strong overflow-hidden"><span className="block h-full bg-[#22c55e]" style={{ width: `${pct}%` }} /></span>
          <span className={`text-[11.5px] font-bold ${BADGE_STYLE[record.badge] ?? 'text-muted'}`}>{record.badge_label}</span>
        </div>
        <div className="p-[12px_16px] rounded-[8px] border border-line bg-panel flex flex-col gap-[4px]">
          <span className="text-[12px] font-semibold text-muted">Waiting on</span>
          <span className="text-[22px] font-extrabold text-[#6366f1]">{waiting.who}</span>
          <span className="text-[12.5px] text-text-secondary">{waiting.what}</span>
        </div>
        <div className="p-[12px_16px] rounded-[8px] border border-line bg-panel flex flex-col gap-[4px] min-w-0">
          <span className="text-[12px] font-semibold text-muted">Package or basis</span>
          <span className="text-[14px] font-bold text-text">{record.basis_note || 'Not set yet'}</span>
          {record.loi_document && (
            <button type="button" onClick={() => openFile(`/applicants/${applicantId}/documents/${record.loi_document.id}/download`).catch((e) => setMsg(e.message))}
              className="w-max bg-transparent border-0 p-0 text-[12.5px] font-semibold text-accent cursor-pointer inline-flex items-center gap-[6px]"><FaFileLines aria-hidden="true" /> {record.loi_document.original_name}</button>
          )}
        </div>
      </div>

      {msg && <Notice type="info">{msg}</Notice>}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1.75fr)_minmax(280px,1fr)] gap-[14px] items-start">
        <div className="flex flex-col gap-[14px] min-w-0">
          {editingPlan ? (
            <PlanEditor record={record} onCancel={() => setEditingPlan(false)}
              onSave={async (body) => { if (await after(api.put(`/applicants/${applicantId}/required-payments`, body), 'Required payments saved.')) setEditingPlan(false); }} />
          ) : (
            <Card>
              <SectionTitle right={record.can_edit_required && active
                ? <Button variant="outline" className="min-h-[34px]" onClick={() => setEditingPlan(true)}><FaPen aria-hidden="true" /> {total ? 'Edit required payments' : 'Set required payments'}</Button> : null}>
                Required payments
              </SectionTitle>
              {!total && <p className="m-0 text-[13px] text-muted">{record.can_edit_required ? 'Choose a payment plan to list what the applicant needs to pay (names only).' : 'Admin has not set the required payments yet.'}</p>}
              <div className="flex flex-col">
                {record.required.map((item, n) => (
                  <PaymentRow key={item.id} n={n + 1} item={item} active={active}
                    onRecord={() => setForm({ item })} onEdit={() => setForm({ item, entry: item.entry })}
                    onOpen={openReceipt}
                    onVerify={(entry) => after(api.post(`/applicants/${applicantId}/payment-entries/${entry.id}/verify`, { revision: entry.revision }), 'Payment verified.')}
                    onReject={(entry, reason) => after(api.post(`/applicants/${applicantId}/payment-entries/${entry.id}/reject`, { reason, revision: entry.revision }), 'Payment rejected.')} />
                ))}
              </div>
            </Card>
          )}

          {form && (
            <EntryForm key={`${form.item.id}-${form.entry?.id ?? 'new'}`} record={record} item={form.item} entry={form.entry} onCancel={() => setForm(null)} onOpen={openReceipt}
              onSend={async (body) => {
                const ok = form.entry
                  ? await after(api.put(`/applicants/${applicantId}/payment-entries/${form.entry.id}`, body), 'Entry updated.')
                  : await after(api.post(`/applicants/${applicantId}/payment-entries`, body), 'Submitted for verification.');
                if (ok) setForm(null);
              }} />
          )}

          {record.earlier_entries?.length > 0 && (
            <Card>
              <SectionTitle>Earlier entries (older process)</SectionTitle>
              {record.earlier_entries.map((e) => (
                <span key={e.id} className="text-[12.5px] text-text-secondary">{fmtDate(e.payment_date)} · {e.payment_method_label} · OR/AR {e.or_number || '—'}{e.reference_number ? ` · Ref ${e.reference_number}` : ''} · {e.status_label}</span>
              ))}
            </Card>
          )}
        </div>

        <Card className="min-w-0">
          <SectionTitle>Payment history</SectionTitle>
          {!record.history?.length ? <span className="text-[12.5px] text-muted">Nothing recorded yet.</span> : (
            <ol className="m-0 p-0 list-none flex flex-col gap-[10px]">
              {[...record.history].reverse().map((h) => (
                <li key={h.id} className="grid grid-cols-[78px_1fr] gap-2 text-[12.5px]">
                  <span className="text-muted">{fmtDate(h.changed_at)}</span>
                  <span className="text-text">{h.action}{h.by_name ? <span className="text-muted"> · {h.by_name}</span> : null}{h.remarks ? <span className="block text-muted">{h.remarks}</span> : null}</span>
                </li>
              ))}
            </ol>
          )}
        </Card>
      </div>

      <p className="m-0 flex items-start gap-2 px-[14px] py-[10px] rounded-[6px] border border-dashed border-line-strong text-[12px] text-muted">
        <FaCircleInfo aria-hidden="true" className="mt-[2px] flex-none" /> {record.note || 'Proof of payment only. No amounts are stored or computed (Scope and Limitation).'}
      </p>
    </div>
  );
}

function PaymentRow({ n, item, active, onRecord, onEdit, onOpen, onVerify, onReject }) {
  const e = item.entry;
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const unopened = (e?.receipts ?? []).filter((d) => d.viewed_by_me === false).length;
  const run = async (fn) => { setBusy(true); try { await fn(); } finally { setBusy(false); } };
  return (
    <div className="flex flex-col gap-[8px] py-[12px] border-b border-line last:border-b-0">
      <div className="flex flex-wrap justify-between items-center gap-2">
        <span className="flex items-center gap-[10px]">
          <span className="w-[26px] h-[26px] rounded-full grid place-items-center bg-surface-strong text-[12px] font-extrabold text-text-secondary">{n}</span>
          <span className="text-[14.5px] font-bold text-text">{item.name}</span>
        </span>
        <Chip className={STATUS_STYLE[item.status] ?? STATUS_STYLE.not_yet_paid}>{item.status_label}</Chip>
      </div>
      {e ? (
        <>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-[8px_14px] pl-[36px] text-[12.5px]">
            {[['Date paid', fmtDate(e.payment_date)], ['Method', e.payment_method_label], ['OR / AR no.', e.or_number || '—'], ['Reference no.', e.reference_number || '—']].map(([k, v]) => (
              <span key={k} className="flex flex-col gap-[2px]"><span className="text-muted">{k}</span><span className="text-text font-semibold">{v}</span></span>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 pl-[36px]">
            {(e.receipts ?? []).map((d) => (
              <button key={d.id} type="button" onClick={() => onOpen(e, d)}
                className="inline-flex items-center gap-[6px] min-h-[30px] px-[10px] rounded-[6px] border border-line bg-surface-subtle text-[12px] font-semibold text-accent cursor-pointer max-w-[260px]">
                <FaReceipt aria-hidden="true" /><span className="truncate">{d.original_name}</span>{d.viewed_by_me === false && <span className="text-[10.5px] text-[#d97706]">· not opened</span>}
              </button>
            ))}
            {e.receipts === null && <span className="text-[12px] text-muted">Receipts are visible to Admin and the assigned Sales user.</span>}
          </div>
          <span className="pl-[36px] text-[11.5px] text-muted">
            Recorded by {e.recorded_by ?? '—'} · {fmtDateTime(e.recorded_at)}
            {e.verified_by ? ` · Verified by ${e.verified_by}, ${fmtDateTime(e.verified_at)}` : ''}
            {e.remarks ? ` · ${e.remarks}` : ''}
          </span>
          {e.status === 'rejected' && <span className="pl-[36px] text-[12.5px] text-[#ef4444]">Rejected by {e.rejected_by ?? 'Admin'}: {e.rejected_reason}</span>}
        </>
      ) : <span className="pl-[36px] text-[12.5px] text-muted">Not recorded yet.</span>}

      {active && (
        <div className="flex flex-wrap gap-2 pl-[36px]">
          {item.can_record && <Button variant="primary" className="min-h-[34px]" onClick={onRecord}><FaPlus aria-hidden="true" /> {item.status === 'rejected' ? 'Record again' : 'Record payment'}</Button>}
          {e?.editable && <Button variant="outline" className="min-h-[34px]" onClick={onEdit}><FaPen aria-hidden="true" /> Edit entry</Button>}
          {e?.reviewable && !rejecting && (
            <>
              <Button variant="approve" className="min-h-[34px]" busy={busy} disabled={unopened > 0} title={unopened ? 'Open every receipt first' : undefined} onClick={() => run(() => onVerify(e))}>Verify</Button>
              <Button variant="reject" className="min-h-[34px]" onClick={() => setRejecting(true)}>Reject</Button>
              {unopened > 0 && <span className="self-center text-[12px] text-[#d97706]">Open the receipt{unopened > 1 ? 's' : ''} first to verify.</span>}
            </>
          )}
          {rejecting && (
            <div className="flex flex-wrap gap-2 w-full">
              <input value={reason} onChange={(ev) => setReason(ev.target.value)} placeholder="Why is it rejected? (Sales sees this)" className={`${input} flex-[1_1_260px]`} />
              <Button variant="reject" busy={busy} disabled={reason.trim().length < 5} onClick={() => run(async () => { await onReject(e, reason.trim()); setRejecting(false); setReason(''); })}>Reject payment</Button>
              <Button variant="outline" onClick={() => { setRejecting(false); setReason(''); }}>Cancel</Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function PlanEditor({ record, onSave, onCancel }) {
  const [preset, setPreset] = useState(record.preset ?? (record.required.length ? 'custom' : 'downpayment_balance'));
  const [items, setItems] = useState(record.required.map((i) => ({ id: i.id, name: i.name, locked: i.locked })));
  const [note, setNote] = useState(record.basis_note ?? '');
  const [busy, setBusy] = useState(false);
  const pickPreset = (value) => {
    setPreset(value);
    const option = record.preset_options.find((o) => o.value === value);
    if (option && value !== 'custom') {
      const locked = items.filter((i) => i.locked);
      const taken = new Set(locked.map((i) => i.name.toLowerCase()));
      setItems([...locked, ...option.items.filter((x) => !taken.has(x.toLowerCase())).map((name) => ({ id: null, name, locked: false }))]);
    }
  };
  const save = async () => {
    setBusy(true);
    try { await onSave({ preset, items: items.map((i) => ({ id: i.id ?? undefined, name: i.name.trim() })), basis_note: note.trim() || null }); } finally { setBusy(false); }
  };
  return (
    <Card>
      <SectionTitle>Required payments</SectionTitle>
      <label className={label}>Payment plan
        <select value={preset} onChange={(e) => pickPreset(e.target.value)} className={input}>
          {record.preset_options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
      <div className="flex flex-col gap-2">
        <span className="text-[12.5px] font-semibold text-text-secondary">Payments (names only, no amounts)</span>
        {items.map((it, i) => (
          <span key={it.id ?? `new-${i}`} className="flex gap-2 items-center">
            <input value={it.name} disabled={it.locked} onChange={(e) => { setPreset('custom'); setItems(items.map((x, j) => (j === i ? { ...x, name: e.target.value } : x))); }} className={input} placeholder="e.g. Reservation Fee" />
            {it.locked ? <span className="text-[11.5px] text-muted whitespace-nowrap">Has an entry · locked</span>
              : <button type="button" aria-label={`Remove ${it.name || 'payment'}`} onClick={() => { setPreset('custom'); setItems(items.filter((_, j) => j !== i)); }} className="w-[36px] h-[36px] rounded-[6px] border border-line bg-transparent text-[#ef4444] cursor-pointer grid place-items-center"><FaTrash aria-hidden="true" /></button>}
          </span>
        ))}
        <Button variant="outline" className="w-max min-h-[34px]" onClick={() => { setPreset('custom'); setItems([...items, { id: null, name: '', locked: false }]); }}><FaPlus aria-hidden="true" /> Add a payment</Button>
      </div>
      <label className={label}>Package or basis (optional)
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Kkopi kiosk package, per signed LOI" className={input} />
      </label>
      <span className="flex gap-2">
        <Button variant="primary" busy={busy} disabled={!items.length || items.some((i) => !i.name.trim())} onClick={save}>Save required payments</Button>
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
      </span>
    </Card>
  );
}

function EntryForm({ record, item, entry, onSend, onCancel, onOpen }) {
  const rejected = item.status === 'rejected' && !entry ? item.entry : null;
  const base = entry ?? rejected;
  const [f, setF] = useState({
    payment_date: base?.payment_date?.slice(0, 10) ?? '', payment_method: base?.payment_method ?? '', or_number: entry?.or_number ?? '',
    reference_number: entry?.reference_number ?? '', remarks: base?.remarks ?? '',
  });
  const [keep, setKeep] = useState((base?.receipts ?? []).map((d) => d.id));
  const [files, setFiles] = useState([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const rule = record.receipt_rule;
  const isCash = f.payment_method === 'cash';
  const count = keep.length + files.length;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
  const ready = f.payment_date && f.payment_method && f.or_number.trim() && (isCash || f.reference_number.trim()) && count >= 1 && count <= rule.max_files;
  const addFiles = (list) => {
    setErr('');
    const next = [...files];
    for (const file of list) {
      const ext = (file.name.split('.').pop() || '').toLowerCase();
      if (!rule.accept.includes(ext)) { setErr('The receipt must be a PDF, JPG or PNG file.'); continue; }
      if (file.size > rule.max_mb * 1024 * 1024) { setErr(`The receipt may not be larger than ${rule.max_mb} MB.`); continue; }
      next.push(file);
    }
    setFiles(next.slice(0, rule.max_files));
  };
  const send = async () => {
    const body = new FormData();
    body.append('required_payment_id', String(item.id));
    for (const k of ['payment_date', 'payment_method', 'or_number', 'remarks']) if (String(f[k] || '').trim()) body.append(k, String(f[k]).trim());
    if (!isCash && f.reference_number.trim()) body.append('reference_number', f.reference_number.trim());
    body.append('keep_receipt_ids', keep.join(','));
    for (const file of files) body.append('receipt', file);
    setBusy(true);
    try { await onSend(body); } finally { setBusy(false); }
  };
  return (
    <Card>
      <SectionTitle>{entry ? `Edit entry · ${item.name}` : `Record payment · ${item.name}`}</SectionTitle>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-[12px_16px]">
        <label className={label}>Date paid *<input type="date" max={today} value={f.payment_date} onChange={(e) => setF({ ...f, payment_date: e.target.value })} className={input} /></label>
        <label className={label}>Method *
          <select value={f.payment_method} onChange={(e) => setF({ ...f, payment_method: e.target.value })} className={input}>
            <option value="">Choose…</option>{Object.entries(record.methods).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
        <label className={label}>OR / AR no. *<input value={f.or_number} onChange={(e) => setF({ ...f, or_number: e.target.value })} className={input} placeholder="OR-00000" /></label>
        <label className={label}>Reference no. {isCash ? '(not needed for cash)' : '*'}<input value={f.reference_number} disabled={isCash} onChange={(e) => setF({ ...f, reference_number: e.target.value })} className={input} placeholder="Bank / GCash / check reference" /></label>
        <label className={`${label} md:col-span-2`}>Remarks (optional)<input value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} className={input} /></label>
      </div>
      <div className="flex flex-col gap-2">
        <span className="text-[12.5px] font-semibold text-text-secondary">Receipt * <span className="font-normal text-muted">· {rule.accept.join(', ').toUpperCase()} · up to {rule.max_mb} MB · {rule.max_files} files max</span></span>
        <div className="flex flex-wrap gap-2">
          {(base?.receipts ?? []).filter((d) => keep.includes(d.id)).map((d) => (
            <span key={d.id} className="inline-flex items-center gap-2 min-h-[32px] px-[10px] rounded-[6px] border border-line bg-surface-subtle text-[12px]">
              <button type="button" onClick={() => onOpen(base, d)} className="bg-transparent border-0 p-0 text-accent font-semibold cursor-pointer">{d.original_name}</button>
              <button type="button" aria-label={`Remove ${d.original_name}`} onClick={() => setKeep(keep.filter((x) => x !== d.id))} className="bg-transparent border-0 p-0 text-[#ef4444] cursor-pointer">×</button>
            </span>
          ))}
          {files.map((file, i) => (
            <span key={`${file.name}-${i}`} className="inline-flex items-center gap-2 min-h-[32px] px-[10px] rounded-[6px] border border-line bg-surface-subtle text-[12px] text-text">
              {file.name}<button type="button" aria-label={`Remove ${file.name}`} onClick={() => setFiles(files.filter((_, j) => j !== i))} className="bg-transparent border-0 p-0 text-[#ef4444] cursor-pointer">×</button>
            </span>
          ))}
          {count < rule.max_files && (
            <label className="inline-flex items-center gap-2 min-h-[32px] px-[12px] rounded-[6px] border border-dashed border-line-strong text-[12px] font-semibold text-accent cursor-pointer">
              <FaPlus aria-hidden="true" /> Add receipt
              <input type="file" accept={rule.accept.map((x) => `.${x}`).join(',')} multiple className="sr-only" onChange={(e) => { addFiles([...e.target.files]); e.target.value = ''; }} />
            </label>
          )}
        </div>
        {err && <span className="text-[12px] text-[#ef4444]">{err}</span>}
      </div>
      <span className="flex gap-2">
        <Button variant="primary" busy={busy} disabled={!ready} onClick={send}>{entry ? 'Save changes' : 'Submit for verification'}</Button>
        <Button variant="outline" onClick={onCancel}>Cancel</Button>
      </span>
    </Card>
  );
}
