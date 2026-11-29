// The public inquiry form (link or QR): the inquirer fills in their own details, so Marketing no
// longer encodes them. Light, one column, works on phone and computer. Canvas: "Public inquiry form".
import React, { useEffect, useMemo, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { PsgcAddress } from '../../components/redesign/ui';
import { publicBarangays, publicLocations, publicRequest } from '../../lib/publicApi';

const BRAND_HINT = { GoDo: 'Snacks', Kkopi: 'Coffee', 'Daily Dash': 'Drinks', 'La Pasta': 'Pasta' };
const input = 'min-h-[46px] px-3 rounded-[10px] border border-[#cfd4e2] bg-white text-[#161a2b] text-[15px] w-full';
const chip = (on) => `min-h-[44px] px-4 rounded-full border-[1.5px] text-[14px] font-semibold cursor-pointer ${on ? 'border-[#4f46e5] bg-[#eef0ff] text-[#161a2b]' : 'border-[#dfe3ee] bg-white text-[#161a2b]'}`;
const Err = ({ e }) => (e ? <span className="text-[12.5px] text-[#dc2626]">{e}</span> : null);

export function PublicShell({ children, source }) {
  useEffect(() => { document.title = 'Franchise Titan'; }, []);
  return (
    <div className="min-h-screen bg-[#f4f5fa] text-[#161a2b] font-[Inter,system-ui,sans-serif] px-4 py-6 sm:py-8 flex flex-col items-center gap-4" style={{ colorScheme: 'light' }}>
      <div className="w-full max-w-[760px] flex justify-between items-center gap-3 flex-wrap">
        <span className="flex items-center gap-[10px]"><span aria-hidden="true" className="w-9 h-9 rounded-[10px] bg-[#4f46e5] text-white grid place-items-center font-extrabold">FT</span><span className="text-[16px] font-extrabold">Franchise Titan</span></span>
        {source && <span className="text-[12px] text-[#5b6278] px-[10px] py-1 rounded-full bg-[#e8eaf3]">Opened from: {source}</span>}
      </div>
      {children}
    </div>
  );
}

export default function InquireForm() {
  const [params] = useSearchParams();
  const source = params.get('src') || params.get('source') || '';
  const [config, setConfig] = useState(null);
  const [form, setForm] = useState({ first_name: '', last_name: '', email: '', mobile: '', viber: true, brand_id: null, no_location: false, location: null, budget_range: '', orientation_preference: 'office', message: '', consent: false, website: '' });
  const [errors, setErrors] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(null);
  useEffect(() => { publicRequest('/public/form-config').then((r) => setConfig(r.data)).catch((e) => setError(e.message)); }, []);
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  const e = (k) => errors[k]?.[0];
  const brands = useMemo(() => [...(config?.brands ?? []).map((b) => ({ id: b.id, label: b.name, hint: BRAND_HINT[b.name] ?? '' })), { id: null, label: 'Not sure yet', hint: 'Help me choose' }], [config]);

  const submit = async (ev) => {
    ev.preventDefault();
    setBusy(true); setErrors({}); setError('');
    try {
      const r = await publicRequest('/public/inquiries', { method: 'POST', body: { ...form, source_tag: source || null, origin: window.location.origin } });
      setDone(r.data);
      window.scrollTo({ top: 0 });
    } catch (err) {
      setErrors(err.errors ?? {});
      setError(err.message);
    } finally { setBusy(false); }
  };

  if (done) {
    return (
      <PublicShell source={source}>
        <div className="w-full max-w-[760px] bg-white border border-[#e1e4ee] rounded-[18px] px-7 py-10 flex flex-col items-center gap-3 text-center">
          <span aria-hidden="true" className="w-16 h-16 rounded-full bg-[#dcfce7] text-[#15803d] grid place-items-center text-[30px] font-extrabold">✓</span>
          <h1 className="m-0 text-[24px] font-extrabold">Thank you, {form.first_name}!</h1>
          <p className="m-0 text-[14px] text-[#5b6278] max-w-[52ch]">We received your inquiry. Our team will message you within 2 working days to invite you to an Orientation &amp; Tasting.</p>
          <span className="text-[12.5px] text-[#7a8199]">Reference: {done.reference}</span>
          <span className="text-[13px] text-[#3b4157] px-[14px] py-[10px] rounded-[10px] bg-[#fef3c7]">One more step: we sent a link to {done.email}. Please open it to confirm your email.</span>
        </div>
      </PublicShell>
    );
  }

  return (
    <PublicShell source={source}>
      <form onSubmit={submit} noValidate className="w-full max-w-[760px] bg-white border border-[#e1e4ee] rounded-[18px] p-5 sm:p-7 flex flex-col gap-6">
        <div className="flex flex-col gap-[6px]">
          <h1 className="m-0 text-[26px] font-extrabold">Own a franchise</h1>
          <p className="m-0 text-[14px] text-[#5b6278] max-w-[60ch]">Tell us a little about yourself. Our team will contact you within 2 working days to invite you to an Orientation &amp; Tasting.</p>
        </div>
        {error && <div role="alert" className="text-[13.5px] text-[#991b1b] bg-[#fee2e2] rounded-[10px] px-3 py-2">{error}</div>}
        {/* Honeypot: hidden from people, filled by bots. */}
        <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] w-px h-px opacity-0" value={form.website} onChange={(ev) => set('website', ev.target.value)} />

        <fieldset className="border-0 m-0 p-0 flex flex-col gap-3">
          <legend className="text-[13px] font-extrabold tracking-[.06em] uppercase text-[#4f46e5] mb-[10px]">1 · About you</legend>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex flex-col gap-[6px] text-[13px] font-semibold">First name<input className={input} autoComplete="given-name" value={form.first_name} onChange={(ev) => set('first_name', ev.target.value)} /><Err e={e('first_name')} /></label>
            <label className="flex flex-col gap-[6px] text-[13px] font-semibold">Last name<input className={input} autoComplete="family-name" value={form.last_name} onChange={(ev) => set('last_name', ev.target.value)} /><Err e={e('last_name')} /></label>
            <label className="flex flex-col gap-[6px] text-[13px] font-semibold">Email<input className={input} type="email" autoComplete="email" placeholder="name@email.com" value={form.email} onChange={(ev) => set('email', ev.target.value)} /><span className="text-[11.5px] text-[#7a8199] font-medium">We send the orientation invite here</span><Err e={e('email')} /></label>
            <label className="flex flex-col gap-[6px] text-[13px] font-semibold">Mobile number<input className={input} inputMode="numeric" autoComplete="tel" placeholder="09XX XXX XXXX" value={form.mobile} onChange={(ev) => set('mobile', ev.target.value.replace(/[^\d ]/g, ''))} /><span className="text-[11.5px] text-[#7a8199] font-medium">11 digits, starts with 09</span><Err e={e('mobile')} /></label>
          </div>
          <label className="flex items-center gap-2 text-[13.5px] text-[#3b4157]"><input type="checkbox" className="w-[18px] h-[18px]" checked={form.viber} onChange={(ev) => set('viber', ev.target.checked)} /> This number is also on Viber</label>
        </fieldset>

        <fieldset className="border-0 m-0 p-0 flex flex-col gap-3">
          <legend className="text-[13px] font-extrabold tracking-[.06em] uppercase text-[#4f46e5] mb-[10px]">2 · Brand you are interested in</legend>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-[10px]">
            {brands.map((b) => (
              <button key={b.label} type="button" aria-pressed={form.brand_id === b.id} onClick={() => set('brand_id', b.id)}
                className={`min-h-[76px] rounded-[12px] border-[1.5px] cursor-pointer flex flex-col items-center justify-center gap-1 text-[14px] font-bold ${form.brand_id === b.id ? 'border-[#4f46e5] bg-[#eef0ff]' : 'border-[#dfe3ee] bg-white'}`}>
                {b.label}<span className="text-[11.5px] font-medium text-[#7a8199]">{b.hint}</span>
              </button>
            ))}
          </div>
          <Err e={e('brand_id')} />
        </fieldset>

        <fieldset className="border-0 m-0 p-0 flex flex-col gap-3">
          <legend className="text-[13px] font-extrabold tracking-[.06em] uppercase text-[#4f46e5] mb-[10px]">3 · Where you want to open</legend>
          <label className="flex items-center gap-2 text-[13.5px] text-[#3b4157]"><input type="checkbox" className="w-[18px] h-[18px]" checked={form.no_location} onChange={(ev) => set('no_location', ev.target.checked)} /> I don't have a location yet</label>
          {!form.no_location && (
            <>
              <PsgcAddress light value={form.location} onChange={(loc) => set('location', loc)} loadReference={publicLocations} loadBarangays={publicBarangays} errors={errors} />
              <span className="text-[11.5px] text-[#7a8199]">All four are required. Type to search: the lists are the official PSGC lists (province, then city or municipality, then barangay).</span>
            </>
          )}
        </fieldset>

        <fieldset className="border-0 m-0 p-0 flex flex-col gap-3">
          <legend className="text-[13px] font-extrabold tracking-[.06em] uppercase text-[#4f46e5] mb-[10px]">4 · Budget and orientation</legend>
          <span className="text-[13px] font-semibold">Budget you are ready to invest</span>
          <div className="flex flex-wrap gap-2">{(config?.budgets ?? []).map((b) => <button key={b} type="button" aria-pressed={form.budget_range === b} className={chip(form.budget_range === b)} onClick={() => set('budget_range', b)}>{b}</button>)}</div>
          <Err e={e('budget_range')} />
          <span className="text-[13px] font-semibold">Orientation you prefer</span>
          <div className="flex flex-wrap gap-4 text-[14px]">
            <label className="flex gap-2 items-center"><input type="radio" name="orientation" checked={form.orientation_preference === 'office'} onChange={() => set('orientation_preference', 'office')} /> At the office, with tasting</label>
            <label className="flex gap-2 items-center"><input type="radio" name="orientation" checked={form.orientation_preference === 'online'} onChange={() => set('orientation_preference', 'online')} /> Online</label>
          </div>
          <label className="flex flex-col gap-[6px] text-[13px] font-semibold">Questions or message (optional)
            <textarea rows={3} maxLength={1000} className={`${input} py-[10px]`} placeholder="e.g. Is a 6 sqm kiosk enough?" value={form.message} onChange={(ev) => set('message', ev.target.value)} />
          </label>
        </fieldset>

        <div className="flex flex-col gap-2 rounded-[12px] bg-[#f4f5fa] px-[14px] py-3">
          <details className="text-[12.5px] text-[#3b4157]"><summary className="cursor-pointer font-semibold">Privacy Notice</summary><p className="mt-2 mb-0 whitespace-pre-line">{config?.privacy?.body}</p></details>
          <label className="flex gap-[10px] items-start text-[13px] text-[#3b4157]"><input type="checkbox" className="w-[18px] h-[18px] flex-none mt-[1px]" checked={form.consent} onChange={(ev) => set('consent', ev.target.checked)} />I agree that Franchise Titan may use these details to contact me about franchising, as stated in the Privacy Notice (Data Privacy Act of 2012, RA 10173).</label>
          <Err e={e('consent')} />
        </div>

        <div className="flex justify-end">
          <button type="submit" disabled={busy || !config} className="min-h-[50px] px-7 rounded-[12px] border-0 bg-[#4f46e5] text-white text-[15px] font-extrabold cursor-pointer disabled:opacity-60">{busy ? 'Sending…' : 'Send inquiry'}</button>
        </div>
      </form>
    </PublicShell>
  );
}

export function InquireConfirm() {
  const { token } = useParams();
  const [state, setState] = useState({ busy: true });
  useEffect(() => {
    publicRequest('/public/inquiries/confirm', { method: 'POST', body: { token } })
      .then((r) => setState({ ok: true, name: r.data.first_name })).catch((e) => setState({ error: e.message }));
  }, [token]);
  return (
    <PublicShell>
      <div className="w-full max-w-[560px] bg-white border border-[#e1e4ee] rounded-[18px] px-7 py-10 flex flex-col items-center gap-3 text-center">
        {state.busy ? <p>Confirming your email…</p> : state.ok ? (
          <><span aria-hidden="true" className="w-14 h-14 rounded-full bg-[#dcfce7] text-[#15803d] grid place-items-center text-[26px] font-extrabold">✓</span>
            <h1 className="m-0 text-[22px] font-extrabold">Email confirmed{state.name ? `, ${state.name}` : ''}</h1>
            <p className="m-0 text-[14px] text-[#5b6278]">Thank you. Our team will contact you soon.</p></>
        ) : (<><h1 className="m-0 text-[20px] font-extrabold">This link did not work</h1><p className="m-0 text-[14px] text-[#5b6278]">{state.error}</p><Link to="/inquire">Go to the inquiry form</Link></>)}
      </div>
    </PublicShell>
  );
}
