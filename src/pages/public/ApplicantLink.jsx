// What the applicant sees on the Applicant link (no account): a code emailed to them, then only the
// current stage's tasks — the application form and valid ID (stage 3), the LOI (stage 4) or the franchise
// agreement (stage 5), or the proof of payment (its own link). Works on phone and computer. Canvas: "Applicant link".
import PaperSkeleton, { BoxSkeleton } from '../../components/redesign/PaperSkeleton';
import FormalDocument, { DownloadPdf } from '../../components/redesign/FormalDocument';
import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { PublicShell } from './InquireForm';
import { SignaturePad } from '../../components/redesign/ui';
import { publicRequest } from '../../lib/publicApi';

const box = 'w-full max-w-[640px] bg-white border border-[#e1e4ee] rounded-[18px] p-5 sm:p-7 flex flex-col gap-4';
const input = 'min-h-[46px] px-3 rounded-[10px] border border-[#cfd4e2] bg-white text-[#161a2b] text-[15px] w-full';
const primary = 'min-h-[48px] px-6 rounded-[12px] border-0 bg-[#4f46e5] text-white text-[15px] font-extrabold cursor-pointer disabled:opacity-50';
const ghost = 'min-h-[44px] px-4 rounded-[12px] border border-[#cfd4e2] bg-white text-[#161a2b] text-[14px] font-bold cursor-pointer';
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Manila' }).format(new Date());
/** The latest birthdate of somebody who is 18 today. */
const adultMax = () => { const [y, ...rest] = today().split('-'); return [Number(y) - 18, ...rest].join('-'); };
const stageText = (info) => (info.stage_number ? `Stage ${info.stage_number} of 7: ${info.stage_label}` : info.stage_label);
const Err = ({ e }) => (e ? <div role="alert" className="text-[13.5px] text-[#991b1b] bg-[#fee2e2] rounded-[10px] px-3 py-2">{e}</div> : null);

export default function ApplicantLink() {
  const { token } = useParams();
  const key = `ft-link-${token?.slice(0, 12)}`;
  const [info, setInfo] = useState(null);
  const [fatal, setFatal] = useState('');
  const [session, setSession] = useState(() => { try { return sessionStorage.getItem(key) || ''; } catch { return ''; } });
  const [view, setView] = useState('tasks');
  useEffect(() => { publicRequest(`/public/links/${token}`).then((r) => setInfo(r.data)).catch((e) => setFatal(e.message)); }, [token]);
  const saveSession = (s) => { setSession(s); try { s ? sessionStorage.setItem(key, s) : sessionStorage.removeItem(key); } catch { /* private mode */ } };
  const call = useCallback((path, options = {}) => publicRequest(`/public/links/${token}${path}`, { ...options, session }).catch((e) => {
    if (e.status === 401) saveSession('');
    throw e;
  }), [token, session]); // eslint-disable-line react-hooks/exhaustive-deps

  if (fatal) return <PublicShell><div className={box}><h1 className="m-0 text-[20px] font-extrabold">This link cannot be opened</h1><p className="m-0 text-[14px] text-[#5b6278]">{fatal}</p></div></PublicShell>;
  if (!info) return <PublicShell><div className={box}><BoxSkeleton rows={1} /></div></PublicShell>;
  if (info.done) return <PublicShell><div className={box}><h1 className="m-0 text-[20px] font-extrabold">All done, {info.first_name}</h1><p className="m-0 text-[14px] text-[#5b6278]">This step is complete. Your Sales contact will tell you what comes next.</p></div></PublicShell>;
  if (!session) return <PublicShell><CodeStep info={info} token={token} onVerified={saveSession} /></PublicShell>;
  return (
    <PublicShell>
      {view === 'tasks' && <Tasks info={info} call={call} open={setView} />}
      {view === 'loi' && <SignDocument kind="loi" call={call} back={() => setView('tasks')} />}
      {view === 'agreement' && <SignDocument kind="agreement" call={call} back={() => setView('tasks')} />}
      {view === 'clearance' && <ProofOfPayment call={call} back={() => setView('tasks')} />}
      {(view === 'form' || view === 'id') && <ApplicationForm call={call} start={view} back={() => setView('tasks')} />}
      <span className="text-[11.5px] text-[#7a8199]">Link expires {new Date(info.expires_at).toLocaleDateString('en-PH', { month: 'long', day: 'numeric', year: 'numeric' })} · Sales contact: {info.sales?.name ?? '—'}{info.sales?.phone ? ` · ${info.sales.phone}` : ''}</span>
    </PublicShell>
  );
}

function CodeStep({ info, token, onVerified }) {
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true); setError('');
    try { await publicRequest(`/public/links/${token}/code`, { method: 'POST' }); setSent(true); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const verify = async (ev) => {
    ev.preventDefault(); setBusy(true); setError('');
    try { const r = await publicRequest(`/public/links/${token}/verify`, { method: 'POST', body: { code } }); onVerified(r.data.session); } catch (e) { setError(e.errors?.code?.[0] ?? e.message); } finally { setBusy(false); }
  };
  return (
    <form className={box} onSubmit={verify}>
      <h1 className="m-0 text-[22px] font-extrabold">Hi {info.first_name}</h1>
      <p className="m-0 text-[14px] text-[#5b6278]">{info.brand ? `${info.brand} franchise · ` : ''}{stageText(info)}. To keep your details private, we send a 6-digit code to {info.email}.</p>
      <Err e={error} />
      {!sent ? <button type="button" className={primary} disabled={busy} onClick={send}>{busy ? 'Sending…' : 'Email me the code'}</button> : (
        <>
          <label className="flex flex-col gap-[6px] text-[13px] font-semibold">Enter the 6-digit code
            <input className={`${input} tracking-[.4em] text-[20px] text-center`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          </label>
          <button type="submit" className={primary} disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Continue'}</button>
          <button type="button" className="self-start bg-transparent border-0 text-[#4f46e5] text-[13px] font-semibold cursor-pointer p-0" onClick={send}>Send a new code</button>
        </>
      )}
      <span className="text-[11.5px] text-[#7a8199]">No account or password is needed. Not you? Ignore this link.</span>
    </form>
  );
}

function Tasks({ info, call, open }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [question, setQuestion] = useState('');
  const [sentQ, setSentQ] = useState(false);
  useEffect(() => { call('/tasks').then((r) => setData(r.data)).catch((e) => setError(e.message)); }, [call]);
  const left = data?.tasks.filter((t) => !t.done && t.by !== 'sales').length ?? 0;
  const go = (t) => open(t.key === 'clearance' ? 'clearance' : t.key === 'loi' ? 'loi' : t.key === 'agreement' ? 'agreement' : t.key === 'id' ? 'id' : 'form');
  return (
    <div className={box}>
      <h1 className="m-0 text-[22px] font-extrabold">{!data || left ? `Hi ${info.first_name}${left ? `, ${left} thing${left > 1 ? 's' : ''} to do` : ''}` : `Thank you, ${info.first_name}!`}</h1>
      <p className="m-0 text-[14px] text-[#5b6278]">{stageText(info)}.{data && !left && ' Everything here is done. Your Sales contact will tell you what comes next.'}</p>
      <Err e={error} />
      {data?.returned && <div className="text-[14px] text-[#92400e] bg-[#fef3c7] rounded-[10px] px-3 py-2"><b>Please correct this:</b> {data.returned}</div>}
      {!data && !error && <BoxSkeleton rows={2} />}
      {data?.tasks.map((t) => (
        <div key={t.key} className={`flex items-center justify-between gap-3 flex-wrap rounded-[12px] border px-[14px] py-3 ${t.done ? 'border-[#bbf7d0] bg-[#f0fdf4]' : 'border-[#c7d2fe] bg-[#eef0ff]'}`}>
          <span className="flex flex-col gap-[2px]"><b className="text-[14px]">{t.label}</b><span className="text-[12.5px] text-[#5b6278]">{t.done ? 'Done' : t.locked ? 'After the application form' : t.detail ?? 'To do'}</span></span>
          {!t.done && t.by !== 'sales' && <button type="button" className={primary} disabled={t.locked} onClick={() => go(t)}>Start</button>}
          {t.done && !['site', 'clearance'].includes(t.key) && <button type="button" className={ghost} onClick={() => go(t)}>View</button>}
        </div>
      ))}
      <details className="text-[13px]"><summary className="cursor-pointer font-semibold text-[#4f46e5]">Something is wrong, or I have a question</summary>
        {sentQ ? <p className="text-[#15803d]">Sent to your Sales contact.</p> : (
          <div className="flex flex-col gap-2 mt-2"><textarea className={`${input} py-2`} rows={3} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="e.g. The site address is not right" />
            <button type="button" className={ghost} onClick={() => call('/question', { method: 'POST', body: { message: question } }).then(() => setSentQ(true)).catch((e) => setError(e.message))}>Send to my Sales contact</button></div>
        )}
      </details>
    </div>
  );
}

function SignDocument({ kind, call, back }) {
  const [doc, setDoc] = useState(null);
  const [error, setError] = useState('');
  const [agree, setAgree] = useState(false);
  const [pad, setPad] = useState(false);
  const [signature, setSignature] = useState(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => call(`/document/${kind}`).then((r) => setDoc(r.data)).catch((e) => setError(e.message)), [call, kind]);
  useEffect(() => { load(); }, [load]);
  const sign = async () => {
    setBusy(true); setError('');
    try { await call(`/document/${kind}/sign`, { method: 'POST', body: { agree, signature } }); setPad(false); await load(); } catch (e) { setError(e.errors?.signature?.[0] ?? e.message); } finally { setBusy(false); }
  };
  const title = kind === 'loi' ? 'Letter of Intent' : 'Franchise agreement';
  return (
    <div className={`${box} !max-w-[860px] relative`}>
      <button type="button" className="self-start bg-transparent border-0 text-[#4f46e5] text-[13px] font-semibold cursor-pointer p-0" onClick={back}>← Back</button>
      <h1 className="m-0 text-[22px] font-extrabold">{title}</h1>
      <Err e={error} />
      {doc ? <div className="max-h-[70vh] overflow-y-auto rounded-[12px] bg-[#eef0f6] p-2 sm:p-4"><FormalDocument doc={doc} /></div> : (!error && <div className="rounded-[12px] bg-[#eef0f6] p-2 sm:p-4"><PaperSkeleton /></div>)}
      {doc?.signed ? (
        <div className="flex flex-col gap-2 rounded-[12px] border border-[#bbf7d0] bg-[#f0fdf4] p-3">
          <b className="text-[14px] text-[#15803d]">Signed {new Date(doc.signed_at).toLocaleString('en-PH')}</b>
          <span className="text-[12px] text-[#5b6278]">Reference {doc.reference}. This copy is locked; a change would make a new version.</span>
          <DownloadPdf doc={doc} className={`${ghost} self-start`}>Download a copy</DownloadPdf>
        </div>
      ) : (
        <>
          <label className="flex gap-[10px] items-start text-[14px]"><input type="checkbox" className="w-[18px] h-[18px] mt-[2px]" checked={agree} onChange={(e) => setAgree(e.target.checked)} />I have read the {title} and I agree.</label>
          <button type="button" className={primary} disabled={!agree || !doc} onClick={() => setPad(true)}>Sign</button>
        </>
      )}
      {pad && (
        <div className="fixed inset-0 z-50 bg-[rgba(22,26,43,.55)] flex items-end sm:items-center justify-center" role="dialog" aria-modal="true" aria-label={`Sign the ${title}`}>
          <div className="w-full sm:max-w-[520px] bg-white rounded-t-[20px] sm:rounded-[20px] p-5 flex flex-col gap-3">
            <b className="text-[16px]">Sign the {title}</b>
            <span className="text-[12.5px] text-[#5b6278]">Draw your signature with your finger (or the mouse on a computer).</span>
            <SignaturePad onChange={setSignature} />
            <span className="text-[11.5px] text-[#7a8199]">Saved with today's date, this device and the email code you entered.</span>
            <Err e={error} />
            <div className="flex gap-2"><button type="button" className={`${ghost} flex-1`} onClick={() => setPad(false)}>Cancel</button><button type="button" className={`${primary} flex-[2]`} disabled={!signature || busy} onClick={sign}>{busy ? 'Saving…' : 'Confirm signature'}</button></div>
          </div>
        </div>
      )}
    </div>
  );
}

function ProofOfPayment({ call, back }) {
  const [form, setForm] = useState({ paid_on: '', or_number: '' });
  const [files, setFiles] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const send = async () => {
    setBusy(true); setError('');
    const body = new FormData();
    Object.entries(form).forEach(([k, v]) => body.set(k, v));
    files.forEach((f) => body.append('file[]', f));
    try { await call('/clearance', { method: 'POST', body }); back(); } catch (e) { setError(Object.values(e.errors ?? {})[0]?.[0] ?? e.message); } finally { setBusy(false); }
  };
  return (
    <div className={box}>
      <button type="button" className="self-start bg-transparent border-0 text-[#4f46e5] text-[13px] font-semibold cursor-pointer p-0" onClick={back}>← Back</button>
      <h1 className="m-0 text-[22px] font-extrabold">Proof of payment</h1>
      <p className="m-0 text-[14px] text-[#5b6278]">Send the receipt of your final payment. Your Sales contact checks it. No payment is made on this page.</p>
      <L label="Date you completed the payment"><input type="date" max={today()} className={input} value={form.paid_on} onChange={(e) => setForm({ ...form, paid_on: e.target.value })} /></L>
      <L label="OR or AR number on the receipt"><input className={input} maxLength={60} value={form.or_number} onChange={(e) => setForm({ ...form, or_number: e.target.value })} /></L>
      <L label="Photo or PDF of the receipt (up to 3)">
        <input type="file" multiple accept="image/png,image/jpeg,application/pdf" onChange={(e) => setFiles([...e.target.files].slice(0, 3))} />
      </L>
      <Err e={error} />
      <button type="button" className={primary} disabled={busy || !form.paid_on || !form.or_number.trim() || !files.length} onClick={send}>{busy ? 'Sending…' : 'Send'}</button>
    </div>
  );
}

const PH_PHONE = /^09\d{9}$/;
const L = ({ label, children }) => <label className="flex flex-col gap-[6px] text-[13px] font-semibold">{label}{children}</label>;
function ApplicationForm({ call, start, back }) {
  const [form, setForm] = useState(null);
  const [step, setStep] = useState(start === 'id' ? 'valid_id' : null);
  const [error, setError] = useState('');
  const load = useCallback(() => call('/application').then((r) => { setForm(r.data); return r.data; }).catch((e) => setError(e.message)), [call]);
  useEffect(() => { load().then((d) => { if (d && !step) setStep(d.sections.find((s) => !d.data.sections_done?.[s.key])?.key ?? 'sign'); }); }, [load]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!form) return <div className={box}>{error || <BoxSkeleton rows={4} />}</div>;
  const done = form.data.sections_done ?? {};
  const keys = form.sections.map((s) => s.key);
  const next = () => setStep(keys.find((k, i) => i > keys.indexOf(step) && !done[k]) ?? keys.find((k) => !done[k]) ?? 'sign');
  const save = async (section, values) => {
    setError('');
    try { await call(`/application/${section}`, { method: 'PUT', body: values }); const d = await load(); setStep(d.sections.find((s) => !d.data.sections_done?.[s.key])?.key ?? 'sign'); } catch (e) { setError(Object.values(e.errors ?? {})[0]?.[0] ?? e.message); }
  };
  const count = Object.keys(done).length;
  return (
    <div className={box}>
      <button type="button" className="self-start bg-transparent border-0 text-[#4f46e5] text-[13px] font-semibold cursor-pointer p-0" onClick={back}>← Back</button>
      <h1 className="m-0 text-[22px] font-extrabold">Application form · {count} of 9</h1>
      <p className="m-0 text-[13.5px] text-[#5b6278]">Your name, contact and preferred location are already filled in from earlier steps. Saved as you go.</p>
      <div className="flex flex-wrap gap-[6px]">{form.sections.map((s) => (
        <button key={s.key} type="button" onClick={() => setStep(s.key)} disabled={Boolean(form.submitted_at)}
          className={`min-h-[34px] px-3 rounded-full border text-[12.5px] font-semibold cursor-pointer ${step === s.key ? 'border-[#4f46e5] bg-[#eef0ff]' : done[s.key] ? 'border-[#bbf7d0] bg-[#f0fdf4]' : 'border-[#dfe3ee] bg-white'}`}>{done[s.key] ? '✓ ' : ''}{s.label}</button>
      ))}</div>
      <Err e={error} />
      {form.submitted_at ? <p className="m-0 text-[14px] text-[#15803d] font-semibold">The application form is signed. Thank you!</p> : step === 'sign' ? <SignForm call={call} ready={count === 9} onSigned={load} /> : (
        <Section key={step} k={step} form={form} call={call} onSave={save} onSkip={next} />
      )}
    </div>
  );
}

function Section({ k, form, call, onSave }) {
  const saved = form.data.sections?.[k] ?? {};
  const [v, setV] = useState(() => {
    const base = {
      personal: { birthdate: '', civil_status: '', nationality: 'Filipino', occupation: '' },
      contact: { mobile: form.prefill.mobile ?? '', viber: true, home_address: '' },
      site: { confirmed: false }, experience: { has_business: false, business: '', years: 0, franchised_before: false },
      funds: { sources: [], note: '' }, ownership: { type: 'Sole proprietor', partners: [] },
      references: { people: [{ name: '', relation: '', mobile: '' }, { name: '', relation: '', mobile: '' }] }, declaration: { agreed: false }, valid_id: {},
    }[k] ?? {};
    return { ...base, ...saved };
  });
  const set = (f, val) => setV((x) => ({ ...x, [f]: val }));
  const save = () => onSave(k, v);
  const saveButton = (disabled = false) => <button type="button" className={primary} disabled={disabled} onClick={save}>Save and continue</button>;
  switch (k) {
    case 'personal': return (<div className="flex flex-col gap-3"><b>Personal details · {form.prefill.full_name}</b>
      <L label="Birthdate"><input type="date" max={adultMax()} className={input} value={v.birthdate} onChange={(e) => set('birthdate', e.target.value)} /></L>
      <L label="Civil status"><select className={input} value={v.civil_status} onChange={(e) => set('civil_status', e.target.value)}><option value="">Choose</option>{['Single', 'Married', 'Widowed', 'Separated'].map((o) => <option key={o}>{o}</option>)}</select></L>
      <L label="Nationality"><input className={input} value={v.nationality} onChange={(e) => set('nationality', e.target.value)} /></L>
      <L label="Occupation"><input className={input} value={v.occupation} onChange={(e) => set('occupation', e.target.value)} /></L>{saveButton()}</div>);
    case 'contact': return (<div className="flex flex-col gap-3"><b>Contact · {form.prefill.email}</b>
      <L label="Mobile number"><input className={input} inputMode="numeric" value={v.mobile} onChange={(e) => set('mobile', e.target.value.replace(/\D/g, ''))} /></L>
      <label className="flex gap-2 items-center text-[14px]"><input type="checkbox" checked={v.viber} onChange={(e) => set('viber', e.target.checked)} /> Also on Viber</label>
      <L label="Home address (street, barangay, city)"><input className={input} value={v.home_address} onChange={(e) => set('home_address', e.target.value)} /></L>{saveButton(!PH_PHONE.test(v.mobile))}</div>);
    case 'valid_id': return <ValidId form={form} call={call} onDone={() => onSave('valid_id', {})} />;
    case 'site': return (<div className="flex flex-col gap-3"><b>Preferred location</b><p className="m-0 text-[14px]">{form.prefill.site ?? 'No preferred location on record yet: tell your Sales contact the area you have in mind.'}</p>
      <span className="text-[12.5px] text-[#5b6278]">The exact site is chosen after the application, with your Sales contact.</span>
      <label className="flex gap-2 items-center text-[14px]"><input type="checkbox" checked={v.confirmed} onChange={(e) => set('confirmed', e.target.checked)} /> This is the area where I plan to open the franchise</label>{saveButton(!v.confirmed)}</div>);
    case 'experience': return (<div className="flex flex-col gap-3"><b>Business experience</b>
      <label className="flex gap-2 items-center text-[14px]"><input type="checkbox" checked={v.has_business} onChange={(e) => set('has_business', e.target.checked)} /> I run or ran a business</label>
      {v.has_business && <><L label="What business"><input className={input} value={v.business} onChange={(e) => set('business', e.target.value)} /></L><L label="Years"><input type="number" min="0" className={input} value={v.years} onChange={(e) => set('years', e.target.value)} /></L></>}
      <label className="flex gap-2 items-center text-[14px]"><input type="checkbox" checked={v.franchised_before} onChange={(e) => set('franchised_before', e.target.checked)} /> I have franchised before</label>{saveButton()}</div>);
    case 'funds': return (<div className="flex flex-col gap-3"><b>Source of funds (pick one or more)</b>
      <div className="flex flex-wrap gap-2">{form.options.funds.map((f) => { const on = v.sources.includes(f); return <button key={f} type="button" aria-pressed={on} onClick={() => set('sources', on ? v.sources.filter((x) => x !== f) : [...v.sources, f])} className={`min-h-[42px] px-4 rounded-full border-[1.5px] text-[14px] font-semibold ${on ? 'border-[#4f46e5] bg-[#eef0ff]' : 'border-[#dfe3ee] bg-white'}`}>{f}</button>; })}</div>
      <L label="Note (optional)"><input className={input} value={v.note} onChange={(e) => set('note', e.target.value)} /></L>{saveButton(!v.sources.length)}</div>);
    case 'ownership': return (<div className="flex flex-col gap-3"><b>Ownership type</b>
      <div className="flex flex-wrap gap-2">{form.options.ownership.map((o) => <button key={o} type="button" aria-pressed={v.type === o} onClick={() => set('type', o)} className={`min-h-[42px] px-4 rounded-full border-[1.5px] text-[14px] font-semibold ${v.type === o ? 'border-[#4f46e5] bg-[#eef0ff]' : 'border-[#dfe3ee] bg-white'}`}>{o}</button>)}</div>
      {v.type !== 'Sole proprietor' && (<>{(v.partners.length ? v.partners : [{ name: '', share: '' }]).map((p, i) => (
        <div key={i} className="grid grid-cols-[1fr_110px] gap-2"><input className={input} placeholder="Partner or officer name" value={p.name} onChange={(e) => { const list = [...(v.partners.length ? v.partners : [{ name: '', share: '' }])]; list[i] = { ...list[i], name: e.target.value }; set('partners', list); }} />
          <input className={input} placeholder="Share %" value={p.share} onChange={(e) => { const list = [...(v.partners.length ? v.partners : [{ name: '', share: '' }])]; list[i] = { ...list[i], share: e.target.value }; set('partners', list); }} /></div>))}
        <button type="button" className={ghost} onClick={() => set('partners', [...v.partners, { name: '', share: '' }])}>Add another</button></>)}
      {saveButton()}</div>);
    case 'references': return (<div className="flex flex-col gap-3"><b>Two character references</b>
      {v.people.map((p, i) => (<div key={i} className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        {['name', 'relation', 'mobile'].map((f) => <input key={f} className={input} placeholder={f === 'name' ? 'Full name' : f === 'relation' ? 'Relation (e.g. friend)' : 'Mobile 09XXXXXXXXX'} value={p[f]}
          onChange={(e) => { const list = v.people.map((x) => ({ ...x })); list[i][f] = f === 'mobile' ? e.target.value.replace(/\D/g, '') : e.target.value; set('people', list); }} />)}</div>))}
      <span className="text-[12px] text-[#7a8199]">Your Sales contact may call them.</span>{saveButton(v.people.some((p) => p.name.length < 2 || !PH_PHONE.test(p.mobile)))}</div>);
    case 'declaration': return (<div className="flex flex-col gap-3"><b>Declaration</b><p className="m-0 text-[14px] leading-[1.55]">{form.declaration}</p>
      <label className="flex gap-2 items-start text-[14px]"><input type="checkbox" className="mt-1" checked={v.agreed} onChange={(e) => set('agreed', e.target.checked)} /> I agree to the declaration above.</label>{saveButton(!v.agreed)}</div>);
    default: return null;
  }
}

function ValidId({ form, call, onDone }) {
  const [mode, setMode] = useState(form.valid_id ? 'saved' : 'scan');
  const [file, setFile] = useState(null);
  const [read, setRead] = useState(null);
  const [typed, setTyped] = useState({ id_type: "Driver's license", id_number: '', last_name: '', first_name: '', middle_name: '', birthdate: '' });
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const scan = async (f) => {
    setFile(f); setRead(null); setMsg('Reading the QR…');
    try {
      const jsQR = (await import('jsqr')).default;
      const bitmap = await createImageBitmap(f);
      for (const side of [1600, 1100, 800, 2400]) {
        const k = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
        const c = document.createElement('canvas'); c.width = Math.round(bitmap.width * k); c.height = Math.round(bitmap.height * k);
        const ctx = c.getContext('2d', { willReadFrequently: true }); ctx.drawImage(bitmap, 0, 0, c.width, c.height);
        const r = jsQR(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
        if (r?.data) {
          try { const j = JSON.parse(r.data); if (j.pcn) { setRead({ raw: r.data, j }); setMsg(''); return; } } catch { /* not PhilSys */ }
        }
      }
      setMsg('No PhilSys QR found in this photo. Take a closer photo of the QR side, or type the ID details instead.');
    } catch { setMsg('The QR reader could not open this photo. Type the ID details instead.'); }
  };
  const save = async () => {
    setBusy(true); setMsg('');
    const body = new FormData();
    if (file) body.set('file', file);
    if (mode === 'scan' && read) body.set('qr_text', read.raw);
    else Object.entries(typed).forEach(([k, val]) => body.set(k, val));
    try { const r = await call('/id', { method: 'POST', body }); setMsg(r.message); onDone(); } catch (e) { setMsg(Object.values(e.errors ?? {})[0]?.[0] ?? e.message); } finally { setBusy(false); }
  };
  if (mode === 'saved') return (<div className="flex flex-col gap-3"><b>Valid ID</b><p className="m-0 text-[14px]">{form.valid_id.id_type} · {form.valid_id.source === 'qr' ? 'read from the QR' : 'typed'} · {form.valid_id.first_name} {form.valid_id.last_name}</p>
    <button type="button" className={ghost} onClick={() => setMode('scan')}>Replace the ID</button><button type="button" className={primary} onClick={onDone}>Continue</button></div>);
  return (
    <div className="flex flex-col gap-3">
      <b>Valid ID</b>
      <div className="flex gap-2 flex-wrap"><button type="button" className={mode === 'scan' ? primary : ghost} onClick={() => setMode('scan')}>PhilSys ID (scan the QR)</button><button type="button" className={mode === 'typed' ? primary : ghost} onClick={() => setMode('typed')}>Other ID (type the details)</button></div>
      <label className="flex flex-col gap-[6px] text-[13px] font-semibold">{mode === 'scan' ? 'Photo of the QR side (card or ePhilID)' : 'Photo of the ID'}
        <input type="file" accept="image/*" capture="environment" onChange={(e) => { const f = e.target.files?.[0]; if (!f) return; if (mode === 'scan') scan(f); else setFile(f); }} />
        <span className="text-[11.5px] text-[#7a8199] font-medium">JPG or PNG · up to 5 MB. The photo stays private to Franchise Titan.</span>
      </label>
      {mode === 'scan' && read && (
        <div className="grid grid-cols-2 gap-2 text-[13px]">{[['Last name', read.j.n_l], ['First name', read.j.n_f], ['Middle name', read.j.n_m], ['Birthdate', read.j.bd], ['PCN', read.j.pcn], ['Address', 'Not in the QR · typed in the form']].map(([kk, val]) => (
          <span key={kk} className="flex flex-col rounded-[10px] border border-[#bbf7d0] px-3 py-2"><span className="text-[11px] text-[#7a8199] font-bold">{kk} <span className="text-[#15803d]">{kk === 'Address' ? 'TYPED' : 'FROM QR'}</span></span>{val || '—'}</span>))}</div>
      )}
      {mode === 'typed' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <select className={input} value={typed.id_type} onChange={(e) => setTyped({ ...typed, id_type: e.target.value })}>{form.options.id_types.filter((t) => !t.startsWith('PhilSys') && t !== 'ePhilID').map((t) => <option key={t}>{t}</option>)}</select>
          {[['id_number', 'ID number as printed'], ['last_name', 'Last name'], ['first_name', 'First name'], ['middle_name', 'Middle name']].map(([kk, ph]) => <input key={kk} className={input} placeholder={ph} value={typed[kk]} onChange={(e) => setTyped({ ...typed, [kk]: e.target.value })} />)}
          <input type="date" aria-label="Birthdate" max={adultMax()} className={input} value={typed.birthdate} onChange={(e) => setTyped({ ...typed, birthdate: e.target.value })} />
        </div>
      )}
      {msg && <span className="text-[13px] text-[#92400e]">{msg}</span>}
      <button type="button" className={primary} disabled={busy || !file || (mode === 'scan' && !read)} onClick={save}>{busy ? 'Saving…' : 'Save the ID'}</button>
    </div>
  );
}

function SignForm({ call, ready, onSigned }) {
  const [signature, setSignature] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const sign = async () => {
    setBusy(true); setError('');
    try { await call('/application/sign', { method: 'POST', body: { signature } }); await onSigned(); } catch (e) { setError(Object.values(e.errors ?? {})[0]?.[0] ?? e.message); } finally { setBusy(false); }
  };
  if (!ready) return <p className="m-0 text-[14px]">Finish every section first.</p>;
  return (
    <div className="flex flex-col gap-3"><b>Sign the application form</b><SignaturePad onChange={setSignature} />
      <Err e={error} /><button type="button" className={primary} disabled={!signature || busy} onClick={sign}>{busy ? 'Saving…' : 'Sign the application form'}</button></div>
  );
}
