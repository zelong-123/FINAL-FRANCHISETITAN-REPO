// Admin Settings · Franchising documents and rules (redesign): the LOI, sample agreement, declaration
// and privacy notice templates (with placeholders and a preview), each brand's minimum floor area, and
// the Applicant link rules. Canvas: "Admin settings — templates and rules".
import FormalDocument from './FormalDocument';
import PaperSkeleton from './PaperSkeleton';
import React, { useEffect, useMemo, useState } from 'react';
import { api, firstValidationMessage } from '../../lib/api';
import { Button, fmtDate } from './ui';
import { SkeletonShape } from '../SkeletonView';
import { PIPELINE_SETTINGS } from '../../lib/skeletonSamples';
import useConfirm from '../ConfirmAction';

const KIND_LABEL = { loi: 'Letter of Intent', agreement: 'Franchise agreement (sample)', declaration: 'Application declaration', privacy: 'Privacy notice' };
const SAMPLE = {
  applicant_name: 'Zaldy Ferrer', applicant_city: 'Biñan City, Laguna', brand: 'GoDo', site_address: 'Ground floor near the main entrance, Canlalay, Biñan City, Laguna',
  signed_date: 'November 27, 2026', signature: '(signature)', reference: 'LOI-2026-01061-v1', required_payments: 'the franchise fee and the other payments the Franchisor lists',
};

export default function FranchisingSettings() {
  const [loaded, setData] = useState(null);
  const waiting = !loaded;
  const data = loaded ?? PIPELINE_SETTINGS; // the shape of the loading view
  const [tab, setTab] = useState('docs');
  const [kind, setKind] = useState('loi');
  const [body, setBody] = useState('');
  const [rules, setRules] = useState(null);
  const [brands, setBrands] = useState([]);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const load = () => api.get('/pipeline/settings').then((r) => { setData(r.data); setRules(r.data.rules); setBrands(r.data.brands); return r.data; });
  useEffect(() => { load().then((d) => setBody(d.templates.find((t) => t.kind === 'loi' && t.is_active)?.body ?? '')).catch((e) => setError(firstValidationMessage(e))); }, []);
  const active = data?.templates.find((t) => t.kind === kind && t.is_active);
  const versions = data?.templates.filter((t) => t.kind === kind) ?? [];
  const preview = useMemo(() => body.replace(/\{([a-z_]+)\}/g, (m, k) => SAMPLE[k] ?? m), [body]);
  const [confirm, question] = useConfirm();
  const pick = (k) => { setKind(k); setBody(data.templates.find((t) => t.kind === k && t.is_active)?.body ?? ''); setMsg(''); setError(''); };
  const publish = async () => {
    setBusy(true); setMsg(''); setError('');
    try { const r = await api.post(`/pipeline/settings/templates/${kind}`, { body }); setMsg(r.message); await load(); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const saveRules = async () => {
    setBusy(true); setMsg(''); setError('');
    try { const r = await api.put('/pipeline/settings/rules', { ...rules, brands }); setMsg(r.message); await load(); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  if (waiting && error) return <p className="text-muted">{error}</p>;
  const input = 'min-h-[38px] px-3 rounded-[9px] border border-input-line bg-input-bg text-text text-[14px]';
  return (
    <SkeletonShape when={waiting} label="Loading the documents">
    <div className="flex flex-col gap-4">
      <div className="flex gap-[6px] flex-wrap">
        {[['docs', 'Document templates'], ['rules', 'Brand and link rules']].map(([k, l]) => (
          <button key={k} type="button" onClick={() => { setTab(k); setMsg(''); setError(''); }} className={`min-h-[38px] px-[14px] rounded-full border text-[13px] font-semibold cursor-pointer ${tab === k ? 'border-[#6366f1] bg-surface-strong text-text' : 'border-line text-muted bg-transparent'}`}>{l}</button>
        ))}
      </div>
      {msg && <span className="text-[13px] text-[#16a34a] font-semibold">{msg}</span>}
      {error && <span className="text-[13px] text-[#ef4444]">{error}</span>}
      {tab === 'docs' ? (
        <div className="flex flex-wrap gap-4 items-start">
          <aside className="flex-[1_1_220px] max-w-[260px] border border-line rounded-[14px] p-3 flex flex-col gap-[6px]">
            {Object.entries(KIND_LABEL).map(([k, l]) => {
              const t = data.templates.find((x) => x.kind === k && x.is_active);
              return (
                <button key={k} type="button" onClick={() => pick(k)} className={`text-left px-3 py-[10px] rounded-[10px] border cursor-pointer flex flex-col gap-[2px] ${kind === k ? 'border-[#6366f1] bg-surface-strong' : 'border-transparent bg-transparent'}`}>
                  <span className="text-[13px] font-bold text-text">{l}</span><span className="text-[11.5px] text-muted">Version {t?.version ?? '—'} · active · used {t?.used ?? 0} time{t?.used === 1 ? '' : 's'}</span>
                </button>
              );
            })}
          </aside>
          <section className="flex-[2_1_420px] min-w-0 border border-line rounded-[14px] p-[16px_18px] flex flex-col gap-3">
            <div className="flex justify-between items-center gap-2 flex-wrap"><b className="text-[16px] text-text">{KIND_LABEL[kind]}</b><span className="text-[12px] text-muted">Version {active?.version} · published {fmtDate(active?.created_at)}{active?.created_by ? ` by ${active.created_by}` : ''}</span></div>
            {active?.is_sample && <span className="text-[12.5px] leading-[1.5] text-[#fbbf24] border border-[#fbbf24]/40 rounded-[10px] px-3 py-2">Sample text prepared for the system. Replace it with the franchisor&apos;s own agreement, checked by its lawyer, then publish. Applicants do not see this note.</span>}
            {['loi', 'agreement'].includes(kind) && <span className="text-[12px] text-muted">The letterhead, title, reference no., date, signatures and page numbers are added by the system (8.5 × 13 in).</span>}
            <span className="text-[12px] text-muted">Click a field to add it at the end of the text:</span>
            <div className="flex flex-wrap gap-[6px]">{data.placeholders.map((p) => <button key={p} type="button" onClick={() => setBody((b) => `${b}{${p}}`)} className="px-[10px] py-1 rounded-full bg-surface-strong text-[#6366f1] text-[12px] font-semibold border-0 cursor-pointer">{`{${p}}`}</button>)}</div>
            <textarea rows={14} value={body} onChange={(e) => setBody(e.target.value)} className="border border-input-line rounded-[10px] bg-input-bg text-text text-[13.5px] leading-[1.55] p-3 resize-y font-[inherit]" />
            <div className="flex gap-2 justify-end flex-wrap">
              <Button variant="outline" onClick={() => pick(kind)}>Discard changes</Button>
              <Button variant="primary" busy={busy} disabled={body === active?.body} onClick={() => confirm({ title: `Publish version ${(versions[0]?.version ?? 0) + 1}?`, name: KIND_LABEL[kind], person: false, text: 'Everything sent from now on uses this text. Documents already sent keep their version.', action: 'Yes, publish', run: publish })}>Publish as version {(versions[0]?.version ?? 0) + 1}</Button>
            </div>
            <span className="text-[11.5px] text-muted">Documents already sent keep the version they were made with. A new version applies to new links only.</span>
          </section>
          <section className="flex-[1_1_300px] min-w-0 border border-line rounded-[14px] bg-[#e9ebf3] text-[#161a2b] p-[18px] flex flex-col gap-2">
            <span className="text-[11px] font-extrabold tracking-[.1em] uppercase text-[#5b6278]">Preview with sample data</span>
            {waiting ? <div data-sk-skip=""><PaperSkeleton /></div> : ['loi', 'agreement'].includes(kind) ? <FormalDocument doc={{ kind, body: preview, reference: kind === 'loi' ? SAMPLE.reference : SAMPLE.reference.replace('LOI', 'AGREEMENT'), signer_name: SAMPLE.applicant_name }} />
              : <span className="text-[13px] leading-[1.6] whitespace-pre-line">{preview}</span>}
          </section>
        </div>
      ) : (
        <div className="flex flex-wrap gap-4 items-start">
          <section className="flex-[1_1_420px] border border-line rounded-[14px] p-[16px_18px] flex flex-col gap-[10px]">
            <b className="text-[16px] text-text">Brand rules</b>
            <div className="grid grid-cols-[1.4fr_1fr] gap-[10px] text-[11px] font-bold tracking-[.06em] uppercase text-muted"><span>Brand</span><span>Minimum floor area (sqm)</span></div>
            {brands.map((b, i) => (
              <div key={b.id} className="grid grid-cols-[1.4fr_1fr] gap-[10px] items-center py-2 border-t border-line text-[14px]"><b className="text-text">{b.name}</b>
                <input className={input} inputMode="decimal" value={b.min_floor_area_sqm ?? ''} placeholder="No minimum" onChange={(e) => setBrands(brands.map((x, j) => (j === i ? { ...x, min_floor_area_sqm: e.target.value } : x)))} /></div>
            ))}
            <span className="text-[11.5px] text-muted">The proposed site must meet the brand's minimum before Sales can submit LOI &amp; Site. Get the real numbers from the client.</span>
          </section>
          <section className="flex-[1_1_320px] border border-line rounded-[14px] p-[16px_18px] flex flex-col gap-3">
            <b className="text-[16px] text-text">Applicant link</b>
            {[['link_expiry_days', 'Link expires after (days)', 'Or when the stage is submitted', 1, 30], ['otp_minutes', 'Code valid for (minutes)', 'Sent to the email', 5, 30], ['otp_max_tries', 'Wrong code tries', 'Then a new code is needed', 3, 10]].map(([k, l, h, lo, hi]) => (
              <label key={k} className="flex justify-between items-center gap-3 text-[14px] text-text"><span className="flex flex-col gap-[2px]"><span>{l}</span><span className="text-[11.5px] text-muted">{h}</span></span>
                <input type="number" min={lo} max={hi} className={`${input} w-[90px] text-right`} value={rules?.[k] ?? ''} onChange={(e) => setRules({ ...rules, [k]: e.target.value })} /></label>
            ))}
            <Button variant="primary" busy={busy} onClick={() => confirm({ title: 'Save these rules?', text: 'They apply to every applicant from now on.', action: 'Yes, save', run: saveRules })}>Save rules</Button>
          </section>
        </div>
      )}
    </div>
    {question}
    </SkeletonShape>
  );
}
