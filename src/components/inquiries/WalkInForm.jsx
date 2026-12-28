// Marketing › Add walk-in or call: an inquiry that did not come through the public form.
// A walk-in already talked with Marketing at the office, so it can go straight to Admin; a call is
// saved to the list first (its contact is logged there, then it is endorsed).
import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { FaChevronDown, FaCircleInfo, FaEnvelope, FaMobileScreen, FaNoteSticky, FaPaperPlane, FaPersonWalking, FaPhone, FaRegUser, FaStore, FaUserPlus, FaXmark } from 'react-icons/fa6';
import { api, firstValidationMessage } from '../../lib/api';
import { publicBarangays, publicLocations } from '../../lib/publicApi';
import { PsgcAddress } from '../redesign/ui';

const EMPTY = { first_name: '', last_name: '', phone: '', email: '', source: 'walk_in', preferred_brand_id: '', remarks: '' };
const TYPES = [['walk_in', 'Walk-in', FaPersonWalking], ['call', 'Call', FaPhone]];

function Field({ label, required, icon: Icon, children }) {
  return (
    <label className="flex flex-col gap-[6px] min-w-0 text-[12.5px] font-semibold text-text-secondary">
      <span>{label} {required ? <span className="tone-rose tone-text" aria-hidden="true">*</span> : <span className="font-normal text-muted">(optional)</span>}</span>
      <span className="relative block">
        <Icon aria-hidden="true" className="absolute left-[13px] top-1/2 -translate-y-1/2 text-[14px] text-muted pointer-events-none" />
        {children}
      </span>
    </label>
  );
}

export default function WalkInForm({ onClose, onSaved }) {
  const titleId = useId();
  const card = useRef(null);
  const [f, setF] = useState(EMPTY);
  const [residence, setResidence] = useState(null); // where the person lives now: province and city
  const [brands, setBrands] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  // Same phone or email as an open inquiry or applicant: the API asks for a reason before saving.
  const [matches, setMatches] = useState(null);
  const [reason, setReason] = useState('');
  const set = (k) => (e) => { const v = e.target.value; setF((x) => ({ ...x, [k]: v })); if (k === 'phone' || k === 'email') setMatches(null); };
  useEffect(() => { api.get('/public/form-config').then((r) => setBrands(r.data.brands)).catch(() => setError('The brands could not be loaded. Close this window and try again.')); }, []);
  useEffect(() => {
    const before = document.activeElement;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    card.current?.querySelector('input')?.focus();
    return () => { document.body.style.overflow = overflow; before?.focus?.(); };
  }, []);
  const onKeyDown = (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); if (!busy) onClose(); return; }
    if (e.key !== 'Tab') return;
    const all = [...card.current.querySelectorAll('button:not(:disabled), input, select')].filter((x) => x.tabIndex !== -1);
    const first = all[0]; const last = all[all.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  };

  const walkIn = f.source === 'walk_in';
  const filled = Boolean(f.first_name.trim() && f.last_name.trim() && f.phone.trim() && residence?.city_code && f.preferred_brand_id);
  const ready = filled && (!matches || reason.trim().length >= 5) && !busy;
  const create = async () => (await api.post('/inquiries', {
    ...f, lead_name: `${f.first_name} ${f.last_name}`.trim(), preferred_brand_id: Number(f.preferred_brand_id), email: f.email.trim() || null, residence_location: residence, origin: window.location.origin,
    ...(matches ? { duplicate_reason: reason.trim() } : {}),
  })).data;
  const failed = (e) => {
    if (e.status === 409 && e.payload?.matches) { setMatches(e.payload.matches); setError(''); } else setError(firstValidationMessage(e));
  };
  const save = async () => {
    setBusy('save'); setError('');
    try { const made = await create(); onSaved('Inquiry added.', made.id); } catch (e) { failed(e); setBusy(''); }
  };
  const saveAndEndorse = async () => {
    setBusy('endorse'); setError('');
    let made = null;
    try {
      made = await create();
      await api.post(`/inquiries/${made.id}/follow-ups`, { channel: 'in_person', outcome: 'reached', notes: f.remarks.trim() || 'Walked in at the office.', contact_log: true });
      await api.post(`/inquiries/${made.id}/endorse`, { flow: 'redesign' });
      onSaved('Walk-in added and endorsed to Admin.', made.id, true);
    } catch (e) {
      if (made) onSaved(`Inquiry added, but not endorsed: ${firstValidationMessage(e)}`, made.id);
      else { failed(e); setBusy(''); }
    }
  };
  const field = 'ui-field pl-[38px] pr-3';

  // On <body>: inside the page it would be positioned against the page, not the window.
  return createPortal(
    <div role="presentation" onMouseDown={busy ? undefined : onClose} className="fixed inset-0 z-[200] flex items-center justify-center p-4 [background:rgba(2,5,12,.66)] [backdrop-filter:blur(10px)]">
      <form ref={card} role="dialog" aria-modal="true" aria-labelledby={titleId} onMouseDown={(e) => e.stopPropagation()} onKeyDown={onKeyDown} noValidate
        onSubmit={(e) => { e.preventDefault(); if (ready) save(); }}
        className="w-[min(640px,100%)] max-h-[calc(100dvh-32px)] flex flex-col overflow-hidden rounded-[16px] border border-line-strong bg-panel shadow-xl ui-toast">
        <header className="flex items-center gap-[14px] p-[18px_22px] border-b border-line">
          <span aria-hidden="true" className="tone-primary tone-icon flex-none grid place-items-center w-[40px] h-[40px] rounded-[10px] text-[17px]"><FaUserPlus /></span>
          <span className="flex flex-col gap-[2px] min-w-0">
            <h2 id={titleId} className="m-0 text-[17px] font-bold text-text">Add walk-in or call</h2>
            <span className="text-[13px] text-muted">Log an inquiry that didn&rsquo;t come through the form</span>
          </span>
          <button type="button" aria-label="Close" title="Close (Esc)" onClick={onClose} disabled={Boolean(busy)} className="ui-btn ui-btn-secondary ml-auto flex-none w-[40px] px-0"><FaXmark aria-hidden="true" /></button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto flex flex-col gap-[20px] p-[20px_22px]">
          <section className="flex flex-col gap-[8px]">
            <span id={`${titleId}-type`} className="text-[12.5px] font-semibold text-text-secondary">Inquiry type</span>
            <div role="radiogroup" aria-labelledby={`${titleId}-type`} className="grid grid-cols-2 gap-[4px] p-[4px] rounded-[12px] border border-line-strong bg-surface-subtle"
              onKeyDown={(e) => {
                if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
                e.preventDefault(); setF((x) => ({ ...x, source: walkIn ? 'call' : 'walk_in' }));
                e.currentTarget.querySelector('[aria-checked="false"]')?.focus();
              }}>
              {TYPES.map(([k, l, Icon]) => {
                const on = f.source === k;
                return (
                  <button key={k} type="button" role="radio" aria-checked={on} tabIndex={on ? 0 : -1} onClick={() => setF((x) => ({ ...x, source: k }))}
                    className={`ui-focus inline-flex items-center justify-center gap-[9px] min-h-[40px] rounded-[9px] border text-[13.5px] font-bold cursor-pointer transition-colors ${on ? 'border-primary bg-raised text-text' : 'border-transparent bg-transparent text-muted hover:text-text'}`}>
                    <Icon aria-hidden="true" /> {l}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="flex flex-col gap-[12px]" aria-label="Inquirer details">
            <h3 className="m-0 text-[13.5px] font-bold text-text">Inquirer details</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-[14px]">
              <Field label="First name" required icon={FaRegUser}><input required autoComplete="off" maxLength={100} className={field} placeholder="Maria" value={f.first_name} onChange={set('first_name')} /></Field>
              <Field label="Last name" required icon={FaRegUser}><input required autoComplete="off" maxLength={100} className={field} placeholder="Santos" value={f.last_name} onChange={set('last_name')} /></Field>
              <Field label="Mobile" required icon={FaMobileScreen}><input required type="tel" inputMode="tel" autoComplete="off" maxLength={50} className={field} placeholder="09171234567" value={f.phone} onChange={set('phone')} /></Field>
              <Field label="Email" icon={FaEnvelope}><input type="email" autoComplete="off" maxLength={255} className={field} placeholder="name@company.com" title="A confirmation link is sent here. Admin needs a confirmed email to create the applicant." value={f.email} onChange={set('email')} /></Field>
            </div>
          </section>

          <section className="flex flex-col gap-[12px]" aria-label="Current residence">
            <h3 className="m-0 text-[13.5px] font-bold text-text">Current residence <span className="tone-rose tone-text" aria-hidden="true">*</span></h3>
            <PsgcAddress cityOnly name="residence_location" value={residence} onChange={setResidence} loadReference={publicLocations} loadBarangays={publicBarangays} />
          </section>

          <section className="flex flex-col gap-[12px]" aria-label="Interest">
            <h3 className="m-0 text-[13.5px] font-bold text-text">Interest</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-[14px]">
              <Field label="Brand" required icon={FaStore}>
                <select required className={`${field} pr-[36px] appearance-none cursor-pointer ${f.preferred_brand_id ? '' : 'text-text-secondary'}`} value={f.preferred_brand_id} onChange={set('preferred_brand_id')}>
                  <option value="">Choose a brand</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
                <FaChevronDown aria-hidden="true" className="absolute right-[14px] top-1/2 -translate-y-1/2 text-[12px] text-muted pointer-events-none" />
              </Field>
              <Field label="Note" icon={FaNoteSticky}><input autoComplete="off" maxLength={1000} className={field} placeholder="Wants to open in Q1" value={f.remarks} onChange={set('remarks')} /></Field>
            </div>
          </section>

          {matches && (
            <section role="alert" className="tone-amber flex flex-col gap-[10px] p-[12px_14px] rounded-[10px] border border-[color:color-mix(in_srgb,var(--tone)_40%,transparent)]">
              <span className="text-[13px] text-text"><b className="tone-text">Possible duplicate.</b> Same phone or email as {matches.slice(0, 3).map((m) => m.name ?? m.lead_name ?? m.full_name ?? m.code).filter(Boolean).join(', ') || 'an open record'}. Say why to save it anyway.</span>
              <input autoFocus aria-label="Reason to save the possible duplicate" maxLength={500} className="ui-field px-3" placeholder="e.g. Second branch for the same person" value={reason} onChange={(e) => setReason(e.target.value)} />
            </section>
          )}
          <p className="m-0 flex items-start gap-[10px] p-[12px_14px] rounded-[10px] border border-[color:color-mix(in_srgb,var(--primary)_35%,transparent)] bg-primary-soft text-[13px] text-text-secondary">
            <FaCircleInfo aria-hidden="true" className="flex-none mt-[2px] text-primary-text" />
            {walkIn ? 'The visit counts as the contact, so a walk-in can go straight to Admin.' : 'A call is saved to the list. Log what was said there, then endorse it to Admin.'}
          </p>
          {error && <p role="alert" className="m-0 tone-rose tone-text text-[13px]">{error}</p>}
        </div>

        <footer className="flex flex-col gap-[8px] p-[16px_22px] border-t border-line bg-surface-subtle">
          <div className="flex flex-wrap items-center gap-[10px]">
            <button type="button" className="ui-btn ui-btn-secondary" onClick={onClose} disabled={Boolean(busy)}>Cancel</button>
            <span className="ml-auto flex flex-wrap gap-[10px]">
              <button type="submit" className={`ui-btn ${walkIn ? 'ui-btn-secondary' : 'ui-btn-primary'}`} disabled={!ready}>{busy === 'save' ? 'Saving…' : 'Save inquiry'}</button>
              {walkIn && <button type="button" className="ui-btn ui-btn-primary" disabled={!ready} onClick={saveAndEndorse}><FaPaperPlane aria-hidden="true" /> {busy === 'endorse' ? 'Endorsing…' : 'Save and endorse'}</button>}
            </span>
          </div>
          <span className="min-h-[18px] text-right text-[12px] text-muted" aria-live="polite">{!filled ? 'Fill in the required fields to save' : matches && reason.trim().length < 5 ? 'Give a reason for the possible duplicate' : ''}</span>
        </footer>
      </form>
    </div>, document.body,
  );
}
