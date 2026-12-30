// The details of one inquiry: who it is (stays at the top), what they asked, the contact log, and the
// next step (stays at the bottom). Marketing: log a contact, then endorse to Admin or archive.
// Admin: assign a Sales user and create the applicant.
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { FaPaperPlane, FaXmark } from 'react-icons/fa6';
import { api, firstValidationMessage } from '../../lib/api';
import { Modal, Notice } from '../ApiUi';
import { publicBarangays, publicLocations } from '../../lib/publicApi';
import { PsgcAddress, fmtDateTime, usePanelInView, usePanelSlide } from '../redesign/ui';
import { CopyButton } from '../redesign/controls';
import ContactLog, { CHANNEL_LABEL, INQUIRY_OUTCOMES, OUTCOME_LABEL, OUTCOME_TONE } from '../redesign/ContactLog';
import { STATUS, brandLabel, locationLabel, sourceLabel } from './constants';

const FRAME = 'flex-[1_1_350px] min-w-0 max-w-[460px] border border-line rounded-[12px] bg-panel flex-col overflow-clip lg:sticky lg:top-[calc(var(--header-height,72px)+12px)] lg:max-h-[calc(100vh-var(--header-height,72px)-38px)]';
const Heading = ({ children }) => <h3 className="m-0 text-[14px] font-bold text-text">{children}</h3>;

export default function InquiryPanel({ row, role, closing = false, onDone, onEndorsed, onClose }) {
  const ref = usePanelInView(row?.id ?? 0);
  const { slide } = usePanelSlide(closing, ref);
  if (!row) return null; // no lead picked: the table takes the full width
  return (
    <aside ref={ref} aria-label="Inquiry detail" inert={closing} className={`flex ${FRAME} ${slide}`}>
      <PanelBody key={row.id} row={row} role={role} onDone={onDone} onEndorsed={onEndorsed} onClose={onClose} />
    </aside>
  );
}

function PanelBody({ row, role, onDone, onEndorsed, onClose }) {
  const [detail, setDetail] = useState(null);
  const [failed, setFailed] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [justLogged, setJustLogged] = useState(null);
  const load = () => { setFailed(false); return api.get(`/inquiries/${row.id}`).then((r) => setDetail((before) => {
    // Only a contact added while the panel is open is animated.
    const had = new Set((before?.follow_ups ?? []).map((x) => x.id));
    return { ...r.data, fresh: before ? (r.data.follow_ups ?? []).filter((x) => !had.has(x.id)).map((x) => x.id) : [] };
  })).catch(() => setFailed(true)); };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const log = (detail?.follow_ups ?? []).filter((x) => INQUIRY_OUTCOMES.includes(x.outcome));

  const isAdmin = role === 'admin';
  const contact = justLogged ?? row.contact_state ?? 'none';
  const working = role === 'marketing' && row.status === 'new';
  const lost = working && contact === 'not_interested';
  const [label, tone] = STATUS[row.status];
  const loc = row.preferred_location;
  const facts = [
    ['Source', `${sourceLabel(row.source)}${row.submitted_via === 'form' ? ', through the inquiry form' : ''}`],
    ['Received', fmtDateTime(row.created_at)],
    ['Budget', row.budget_range],
  ].filter(([, v]) => v);

  return (
    <div className="ui-fade flex flex-col min-h-0 flex-1">
      <header className="flex-none flex flex-col gap-[10px] p-[16px_18px] border-b border-line">
        <div className="flex items-start gap-3">
          <span className="flex flex-col gap-[2px] min-w-0">
            <h2 className="m-0 text-[18px] leading-tight font-bold text-text break-words">{row.lead_name}</h2>
            {row.lead_code && <span className="inline-flex items-center gap-1 font-mono text-[12.5px] text-muted">{row.lead_code}<CopyButton value={row.lead_code} label="lead code" /></span>}
          </span>
          <span className="ml-auto flex-none flex items-center gap-2">
            <span className={`tone-badge ${tone}`}>{label}</span>
            <button type="button" aria-label="Close details" title="Close (Esc)" onClick={onClose} className="ui-focus grid place-items-center w-[32px] h-[32px] rounded-[8px] border-0 bg-transparent text-muted cursor-pointer hover:bg-hover hover:text-text"><FaXmark aria-hidden="true" /></button>
          </span>
        </div>
        <span className="text-[13px] text-text-secondary">{brandLabel(row)} · {loc ? [loc.street, loc.barangay, loc.city, loc.province].filter(Boolean).join(', ') : locationLabel(row)}</span>
        <div className="flex flex-col gap-[2px] text-[13px]">
          {row.phone ? <span className="inline-flex items-center gap-1"><a href={`tel:${row.phone.replace(/[^\d+]/g, '')}`} className="ui-focus text-text hover:text-primary-text tabular-nums">{row.phone}</a>{row.viber_number && <span className="text-muted">· Viber</span>}<CopyButton value={row.phone} label="phone" /></span> : <span className="text-muted">No phone</span>}
          <EmailLine row={row} canEdit={['marketing', 'admin'].includes(role) && ['new', 'endorsed'].includes(row.status) && !row.archived_at} onDone={onDone} />
          <ResidenceLine row={row} canEdit={['marketing', 'admin'].includes(role) && !row.archived_at} onDone={onDone} />
        </div>
      </header>

      <div className="ui-scroll flex-1 min-h-0 flex flex-col gap-[20px] p-[18px]" tabIndex={-1}>
        {row.duplicate_of_inquiry_id && <p className="m-0 tone-amber text-[13px] p-[10px_12px] rounded-[10px] border border-[color:color-mix(in_srgb,var(--tone)_40%,transparent)] text-text"><b className="tone-text">Possible duplicate.</b> Same phone or email as an earlier inquiry. Check before endorsing.</p>}
        <section className="flex flex-col gap-[8px]">
          <Heading>Inquiry details</Heading>
          {facts.map(([k, v]) => <div key={k} className="flex justify-between gap-4 text-[13px]"><span className="text-muted">{k}</span><span className="text-right text-text">{v}</span></div>)}
          {(row.message || row.remarks) && <blockquote className="m-[4px_0_0] p-[2px_0_2px_12px] border-0 border-l-2 border-solid border-l-line-strong text-[13px] leading-[1.55] text-text-secondary">“{row.message ?? row.remarks}”</blockquote>}
        </section>

        {working && !lost && (
          <section className="flex flex-col gap-[12px] pt-[18px] border-t border-line">
            <Heading>Log a contact</Heading>
            <ContactLog path={`/inquiries/${row.id}/follow-ups`} outcomes={INQUIRY_OUTCOMES} onSaved={(outcome) => { setJustLogged(outcome); load(); onDone('Contact logged'); }} />
          </section>
        )}

        <section className="flex flex-col gap-[10px] pt-[18px] border-t border-line">
          <Heading>Contact log</Heading>
          {failed && !detail ? <span className="text-[13px] text-muted">The contact log could not be loaded. <button type="button" onClick={load} className="ui-focus bg-transparent border-0 p-0 text-primary-text font-semibold cursor-pointer hover:underline">Try again</button></span>
            : !detail ? <span className="ui-skeleton h-[16px] w-[70%]" aria-label="Loading the contact log" />
              : log.length === 0 ? <span className="text-[13px] text-muted">No contact logged yet.{row.submitted_via === 'form' ? ' The form sent an automatic thank-you.' : ''}</span>
                : log.slice(0, 8).map((x) => (
                  <div key={x.id} className={`flex flex-col gap-[4px] ${detail.fresh.includes(x.id) ? 'ui-toast' : ''}`}>
                    <span className="flex flex-wrap items-center gap-2 text-[13px] text-text"><span className={`tone-badge ${OUTCOME_TONE[x.outcome]}`}>{OUTCOME_LABEL[x.outcome]}</span>{CHANNEL_LABEL[x.channel] ?? x.channel}<span className="ml-auto text-[12px] text-muted tabular-nums">{fmtDateTime(x.contacted_at)}</span></span>
                    {x.notes && <span className="text-[13px] text-text-secondary">{x.notes}</span>}
                  </div>
                ))}
        </section>
      </div>

      {working && !lost && <EndorseFooter row={row} ready={contact === 'reached'} onEndorsed={onEndorsed} />}
      {lost && (
        <Footer>
          <span className="text-[13px] text-text-secondary">This lead is not interested. Archive it; Admin can restore it.</span>
          <button type="button" className="ui-btn ui-btn-danger w-full" onClick={() => setArchiving(true)}>Archive lead</button>
        </Footer>
      )}
      {isAdmin && row.status === 'endorsed' && <CreateFooter row={row} onDone={onDone} onArchive={() => setArchiving(true)} />}
      {row.applicant && <Footer><Link to={`/applicants/${row.applicant.id}`} className="ui-btn ui-btn-secondary w-full">Open applicant {row.applicant.applicant_code}</Link></Footer>}
      {archiving && <ArchiveLead row={row} initial={lost ? 'Not interested' : ''} onClose={() => setArchiving(false)} onDone={(m) => { setArchiving(false); onClose(); onDone(m); }} />}
    </div>
  );
}

// Stays in the window even while the panel's own bottom is still below it.
const Footer = ({ children }) => <footer className="sticky bottom-0 z-[1] flex-none flex flex-col gap-[10px] p-[14px_18px] border-t border-line bg-panel-2">{children}</footer>;

function EndorseFooter({ row, ready, onEndorsed }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const yes = useRef(null);
  useEffect(() => { if (asking) yes.current?.focus(); }, [asking]);
  const endorse = async () => {
    setBusy(true); setError('');
    try { const r = await api.post(`/inquiries/${row.id}/endorse`, { flow: 'redesign' }); onEndorsed(row, r.message); } catch (e) { setError(firstValidationMessage(e)); setBusy(false); }
  };
  return (
    <Footer>
      {error && <span role="alert" className="tone-rose tone-text text-[12.5px]">{error}</span>}
      {asking ? (
        <div role="group" aria-label="Confirm endorsement" className="flex flex-col gap-[10px]" onKeyDown={(e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); setAsking(false); } }}>
          <span className="text-[13.5px] font-semibold text-text">Endorse {row.lead_name} to Admin?</span>
          <div className="flex gap-[10px]">
            <button type="button" className="ui-btn ui-btn-secondary flex-1" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
            <button ref={yes} type="button" className="ui-btn ui-btn-primary flex-1" disabled={busy} onClick={endorse}>{busy ? 'Endorsing…' : 'Endorse'}</button>
          </div>
        </div>
      ) : (
        <>
          <button type="button" className="ui-btn ui-btn-primary w-full" disabled={!ready} onClick={() => setAsking(true)}><FaPaperPlane aria-hidden="true" /> Endorse to Admin</button>
          <span className="text-[12px] text-muted">{ready ? 'Admin assigns the Sales user and creates the applicant.' : 'Log at least one contact before endorsing.'}</span>
        </>
      )}
    </Footer>
  );
}

/** The email, whether its owner confirmed it, and the ways to get it confirmed: every later step uses it. */
function EmailLine({ row, canEdit, onDone }) {
  const [editing, setEditing] = useState(false);
  const [email, setEmail] = useState(row.email ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const run = async (call) => {
    setBusy(true); setError('');
    try { const r = await call(); setEditing(false); onDone(r.message); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  const origin = window.location.origin;
  const link = 'ui-focus bg-transparent border-0 p-0 text-[12.5px] font-semibold text-primary-text cursor-pointer hover:underline disabled:opacity-50';
  return (
    <span className="flex flex-col gap-[4px]">
      {editing ? (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); run(() => api.put(`/inquiries/${row.id}/email`, { email: email.trim(), origin })); }}>
          <input autoFocus type="email" required aria-label="Email" className="ui-field px-3 min-h-[36px] flex-1 min-w-0" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@email.com" />
          <button type="submit" className="ui-btn ui-btn-primary ui-btn-sm" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" className="ui-btn ui-btn-tertiary ui-btn-sm" onClick={() => { setEditing(false); setError(''); setEmail(row.email ?? ''); }}>Cancel</button>
        </form>
      ) : (
        <span className="inline-flex items-center gap-1 min-w-0">
          {row.email ? <><a href={`mailto:${row.email}`} className="ui-focus text-text hover:text-primary-text truncate">{row.email}</a><CopyButton value={row.email} label="email" /></> : <span className="text-muted">No email</span>}
        </span>
      )}
      {!editing && (
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {row.email && <span className={`tone-text text-[12.5px] font-semibold ${row.email_confirmed_at ? 'tone-endorsed' : 'tone-amber'}`}>{row.email_confirmed_at ? 'Email confirmed' : 'Email not confirmed'}</span>}
          {canEdit && row.email && !row.email_confirmed_at && <button type="button" className={link} disabled={busy} onClick={() => run(() => api.post(`/inquiries/${row.id}/resend-confirmation`, { origin }))}>{busy ? 'Sending…' : 'Resend confirmation'}</button>}
          {canEdit && <button type="button" className={link} onClick={() => setEditing(true)}>{row.email ? 'Change' : 'Add email'}</button>}
        </span>
      )}
      {error && <span role="alert" className="tone-rose tone-text text-[12.5px]">{error}</span>}
    </span>
  );
}

/** Where the person lives now; Marketing and Admin can add or correct it. */
function ResidenceLine({ row, canEdit, onDone }) {
  const [draft, setDraft] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const loc = row.residence_location;
  const text = loc?.city ? `${loc.city}, ${loc.province}` : row.current_city;
  const save = async (e) => {
    e.preventDefault();
    setBusy(true); setError('');
    try { const r = await api.put(`/inquiries/${row.id}/residence`, { residence: draft }); setDraft(null); onDone(r.message); } catch (err) { setError(firstValidationMessage(err)); } finally { setBusy(false); }
  };
  if (draft) {
    return (
      <form className="flex flex-col gap-[10px] mt-[6px]" onSubmit={save}>
        <PsgcAddress cityOnly name="residence" value={draft} onChange={setDraft} loadReference={publicLocations} loadBarangays={publicBarangays} />
        <span className="flex gap-2"><button type="submit" className="ui-btn ui-btn-primary ui-btn-sm" disabled={busy || !draft.city_code}>{busy ? 'Saving…' : 'Save'}</button>
          <button type="button" className="ui-btn ui-btn-tertiary ui-btn-sm" onClick={() => { setDraft(null); setError(''); }}>Cancel</button></span>
        {error && <span role="alert" className="tone-rose tone-text text-[12.5px]">{error}</span>}
      </form>
    );
  }
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
      <span className="text-text-secondary">{text ? <>Lives in <span className="text-text">{text}</span></> : 'No current residence'}</span>
      {canEdit && <button type="button" className="ui-focus bg-transparent border-0 p-0 text-[12.5px] font-semibold text-primary-text cursor-pointer hover:underline" onClick={() => setDraft({ province_code: loc?.province_code ?? null, city_code: loc?.city_code ?? null })}>{text ? 'Change' : 'Add residence'}</button>}
    </span>
  );
}

function CreateFooter({ row, onDone, onArchive }) {
  const [sales, setSales] = useState([]);
  const [salesId, setSalesId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/pipeline/sales-users').then((r) => setSales(r.data)).catch((e) => setError(firstValidationMessage(e))); }, []);
  const create = async () => {
    setBusy(true); setError('');
    try { const r = await api.post(`/inquiries/${row.id}/convert`, { flow: 'redesign', assigned_sales_user_id: Number(salesId) }); onDone('Applicant created at Orientation & Tasting.', `/applicants/${r.data.id}`); } catch (e) { setError(firstValidationMessage(e)); setBusy(false); }
  };
  return (
    <Footer>
      {error && <span role="alert" className="tone-rose tone-text text-[12.5px]">{error}</span>}
      <select aria-label="Sales user" value={salesId} onChange={(e) => setSalesId(e.target.value)} className="ui-field px-3">
        <option value="">Assign a Sales user</option>{sales.map((s) => <option key={s.id} value={s.id}>{s.full_name} · {s.open_applicants} open</option>)}
      </select>
      <div className="flex gap-[10px]">
        <button type="button" className="ui-btn ui-btn-danger" disabled={busy} onClick={onArchive}>Archive lead</button>
        <button type="button" className="ui-btn ui-btn-primary flex-1" disabled={!salesId || busy || !row.email_confirmed_at} onClick={create}>{busy ? 'Creating…' : 'Create applicant'}</button>
      </div>
      <span className="text-[12px] text-muted">{!row.email ? 'Add the email first; it must be confirmed before you can create the applicant.' : !row.email_confirmed_at ? 'Waiting for the inquirer to confirm the email. You can resend the link above.' : salesId ? 'The applicant starts at Orientation & Tasting, ready to book.' : 'Choose a Sales user to create the applicant.'}</span>
    </Footer>
  );
}

/** Archive a lead, always with a reason. It leaves the table; Admin restores it in Admin Settings › Archive. */
function ArchiveLead({ row, initial, onClose, onDone }) {
  const [reason, setReason] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const save = async () => {
    setBusy(true); setError('');
    try { const r = await api.post(`/inquiries/${row.id}/archive`, { reason: reason.trim() }); onDone(r.message); } catch (e) { setError(firstValidationMessage(e)); setBusy(false); }
  };
  return createPortal(
    <Modal title={`Archive ${row.lead_name}?`} onClose={onClose}>
      <div className="flex flex-col gap-[14px]">
        <label className="flex flex-col gap-[8px] text-[13px] font-semibold text-text-secondary">Reason
          <textarea autoFocus rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Not interested: chose another franchise" className="ui-field font-normal p-[10px_12px] resize-y" />
        </label>
        <span className="text-[12.5px] text-muted">The lead leaves this table and its contact log is kept. Admin can restore it in Admin Settings › Archive.</span>
        {error && <Notice type="error">{error}</Notice>}
        <div className="flex justify-end gap-[10px]">
          <button type="button" className="ui-btn ui-btn-secondary" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="button" className="ui-btn ui-btn-danger" disabled={busy || reason.trim().length < 5} onClick={save}>{busy ? 'Archiving…' : 'Archive lead'}</button>
        </div>
      </div>
    </Modal>, document.body,
  );
}
