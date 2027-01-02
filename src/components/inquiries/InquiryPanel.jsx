// The details of one inquiry: who it is and the three things asked first (stay at the top), then Details and
// Contact log as tabs, and the next step (stays at the bottom). Marketing: log a contact, then endorse to Admin
// or archive. Admin: assign a Sales user and create the applicant.
import React, { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { FaXmark } from 'react-icons/fa6';
import { api, firstValidationMessage } from '../../lib/api';
import { publicBarangays, publicLocations } from '../../lib/publicApi';
import { PANEL_STICKY, PsgcAddress, fmtDateTime, usePanelInView, usePanelSlide } from '../redesign/ui';
import { CopyButton } from '../redesign/controls';
import ContactLog, { CHANNEL_LABEL, INQUIRY_OUTCOMES, OUTCOME_LABEL } from '../redesign/ContactLog';
import { ConfirmBox, Remark, SmallButton, TextAction } from '../applicants/RecordParts';
import PickList from '../PickList';
import ProfileIcon from '../ProfileIcon';
import { STATUS, ageText, brandLabel, daysAgo, locationLabel, missingFor, sourceLabel } from './constants';
import useConfirm from '../ConfirmAction';

export default function InquiryPanel({ row, role, closing = false, onDone, onEndorsed, onClose }) {
  const panel = usePanelInView(row?.id ?? 0);
  const { box, slide } = usePanelSlide(closing);
  if (!row) return null; // no lead picked: the table takes the full width
  return (
    <aside ref={box} aria-label="Inquiry detail" inert={closing} className={`flex-[1_1_350px] max-w-[430px] min-w-0 border border-line rounded-[12px] bg-panel lg:relative lg:self-stretch lg:min-h-[min(600px,calc(100vh-var(--header-height,72px)-24px))] ${slide}`}>
      {/* The box is as long as the table; what is in it stays in view while the page scrolls. */}
      <div className="lg:absolute lg:inset-0">
        <div ref={panel} className={`flex flex-col rounded-[11px] lg:h-full ${PANEL_STICKY} lg:overflow-hidden!`}>
          <PanelBody key={row.id} row={row} role={role} onDone={onDone} onEndorsed={onEndorsed} onClose={onClose} />
        </div>
      </div>
    </aside>
  );
}

const Fact = ({ label, children }) => <><dt className="text-muted">{label}</dt><dd className="m-0 min-w-0 text-text break-words">{children}</dd></>;

function PanelBody({ row, role, onDone, onEndorsed, onClose }) {
  const [detail, setDetail] = useState(null);
  const [failed, setFailed] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [justLogged, setJustLogged] = useState(null);
  const [tab, setTab] = useState('details');
  const [editing, setEditing] = useState(false);
  const load = () => { setFailed(false); return api.get(`/inquiries/${row.id}`).then((r) => setDetail((before) => {
    // Only a contact added while the panel is open is animated.
    const had = new Set((before?.follow_ups ?? []).map((x) => x.id));
    return { ...r.data, fresh: before ? (r.data.follow_ups ?? []).filter((x) => !had.has(x.id)).map((x) => x.id) : [] };
  })).catch(() => setFailed(true)); };
  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const log = (detail?.follow_ups ?? []).filter((x) => INQUIRY_OUTCOMES.includes(x.outcome));

  const contact = justLogged ?? row.contact_state ?? 'none';
  const working = role === 'marketing' && row.status === 'new';
  const lost = working && contact === 'not_interested';
  const [label, tone] = STATUS[row.status];
  const loc = row.preferred_location;
  const home = row.residence_location?.city ? `${row.residence_location.city}, ${row.residence_location.province}` : row.current_city;
  const canHome = ['marketing', 'admin'].includes(role) && !row.archived_at;
  const canEmail = canHome && ['new', 'endorsed'].includes(row.status);
  const message = row.message || row.remarks;
  const tabs = [['details', 'Details'], ['log', 'Contact log', log.length]];
  const onKey = (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault();
    const to = tab === 'log' ? 0 : 1;
    setTab(tabs[to][0]); e.currentTarget.querySelectorAll('[role="tab"]')[to].focus();
  };

  return (
    <div className="ui-fade flex flex-col min-h-0 flex-1">
      <header className="flex-none p-[18px_18px_15px] flex items-start gap-[13px]">
        <ProfileIcon size={46} />
        <span className="flex-1 min-w-0">
          <h2 className="m-[2px_0_0] text-[17px] leading-[1.25] font-semibold text-text break-words">{row.lead_name}</h2>
          <span className={`flex flex-wrap items-center mt-[2px] text-[12.5px] text-muted ${tone}`}>{row.lead_code && <>{row.lead_code}<CopyButton value={row.lead_code} label="lead code" className="h-[20px]!" />· </>}<span className="tone-text ml-[4px]">{label}</span></span>
        </span>
        <button type="button" aria-label="Close details" title="Close (Esc)" onClick={onClose} className="ui-focus flex-none grid place-items-center w-[30px] h-[30px] -mt-[3px] -mr-[5px] rounded-[6px] border-0 bg-transparent text-muted cursor-pointer hover:bg-hover hover:text-text"><FaXmark aria-hidden="true" /></button>
      </header>
      <dl className="flex-none m-0 mx-[18px] py-[12px] border-t border-line grid grid-cols-[1.1fr_1.3fr_.8fr]">
        {[['Brand', brandLabel(row)], ['Budget', row.budget_range || 'Not given'], ['Age', ageText(daysAgo(row.created_at))]].map(([k, v], i) => (
          <div key={k} className={`min-w-0 ${i ? 'pl-[14px] border-l border-line' : 'pr-[8px]'}`}><dt className="text-[12px] text-muted">{k}</dt><dd title={v} className="m-[1px_0_0] text-[13.5px] font-semibold text-text truncate">{v}</dd></div>
        ))}
      </dl>
      <div role="tablist" aria-label="Details and contact log" onKeyDown={onKey} className="flex-none flex px-[10px] border-y border-line">
        {tabs.map(([k, name, n]) => (
          <button key={k} type="button" role="tab" id={`lead-tab-${k}`} aria-controls="lead-tab-panel" aria-selected={tab === k} tabIndex={tab === k ? 0 : -1} onClick={() => setTab(k)}
            className={`ui-focus min-h-[42px] px-[9px] -mb-px border-0 border-b-2 bg-transparent text-[13px] font-medium cursor-pointer transition-colors ${tab === k ? 'border-b-primary text-text' : 'border-b-transparent text-muted hover:text-text'}`}>{name}{n > 0 && <span className="ml-[6px] text-[12px] font-normal text-muted tabular-nums">{n}</span>}</button>
        ))}
      </div>

      <div key={tab} role="tabpanel" id="lead-tab-panel" aria-labelledby={`lead-tab-${tab}`} className="ui-fade ui-scroll flex-1 min-h-[150px] flex flex-col gap-[14px] p-[16px_18px]" tabIndex={-1}>
        {tab === 'details' && row.duplicate_of_inquiry_id && <Remark>Possible duplicate: same phone or email as an earlier inquiry. Check before endorsing.</Remark>}
        {tab === 'details' && (editing ? <EditPerson row={row} canEmail={canEmail} onDone={onDone} onClose={() => setEditing(false)} /> : (
          <>
            <dl className="m-0 grid grid-cols-[84px_minmax(0,1fr)] gap-x-[14px] gap-y-[10px] text-[13px] leading-[1.45]">
              <Fact label="Mobile">{row.phone ? <span className="inline-flex flex-wrap items-center gap-x-[6px]"><a href={`tel:${row.phone.replace(/[^\d+]/g, '')}`} className="ui-focus text-text no-underline hover:text-primary-text tabular-nums">{row.phone}</a>{row.viber_number && <span className="text-muted">Viber</span>}<CopyButton value={row.phone} label="phone" className="h-[19px]!" /></span> : 'No phone'}</Fact>
              <Fact label="Email">
                {row.email ? (
                  <>
                    <span className="flex items-center min-w-0"><a href={`mailto:${row.email}`} className="ui-focus min-w-0 truncate text-text no-underline hover:text-primary-text">{row.email}</a><CopyButton value={row.email} label="email" className="flex-none h-[19px]!" /></span>
                    <EmailState row={row} canEdit={canEmail} onDone={onDone} />
                  </>
                ) : <span className="tone-amber tone-text">No email yet</span>}
              </Fact>
              <Fact label="Lives in">{home || 'Not given'}</Fact>
              <Fact label="Location">{loc ? [loc.street, loc.barangay, loc.city, loc.province].filter(Boolean).join(', ') : locationLabel(row)}</Fact>
              <Fact label="Source">{sourceLabel(row.source)}{row.submitted_via === 'form' ? ', inquiry form' : ', added by staff'}</Fact>
              <Fact label="Received">{fmtDateTime(row.created_at)}</Fact>
              {message && <Fact label="Message">{message}</Fact>}
            </dl>
            {canHome && <TextAction className="self-start" onClick={() => setEditing(true)}>{canEmail ? 'Edit email or residence' : 'Edit residence'}</TextAction>}
          </>
        ))}
        {tab === 'log' && (failed && !detail ? <span className="text-[13px] text-muted">The contact log could not be loaded. <TextAction onClick={load}>Try again</TextAction></span>
          : !detail ? <span className="ui-skeleton h-[16px] w-[70%]" aria-label="Loading the contact log" />
            : log.length === 0 ? <span className="text-[13px] text-muted">No contact logged yet.{row.submitted_via === 'form' ? ' The form sent an automatic thank-you.' : ''}</span>
              : (
                <ul className="m-0 p-0 list-none flex flex-col divide-y divide-line">
                  {log.slice(0, 8).map((x) => (
                    <li key={x.id} className={`flex flex-col gap-[2px] py-[11px] first:pt-0 ${detail.fresh.includes(x.id) ? 'ui-toast' : ''}`}>
                      <span className="flex justify-between gap-[12px] text-[13px]"><span className="font-medium text-text">{CHANNEL_LABEL[x.channel] ?? x.channel} · {OUTCOME_LABEL[x.outcome]}</span><span className="flex-none text-[12px] text-muted tabular-nums">{fmtDateTime(x.contacted_at)}</span></span>
                      {x.notes && <span className="text-[13px] leading-[1.45] text-text-secondary break-words">{x.notes}</span>}
                    </li>
                  ))}
                </ul>
              ))}
      </div>

      {working && !lost && !editing && <MarketingFooter row={row} contact={contact} onEndorsed={onEndorsed} onLogged={(outcome) => { setJustLogged(outcome); setTab('log'); load(); onDone('Contact logged'); }} />}
      {role === 'marketing' && row.status === 'endorsed' && row.follow_up_count === 0 && !justLogged && !editing && <MarketingFooter row={row} contact="none" logOnly onLogged={(outcome) => { setJustLogged(outcome); setTab('log'); load(); onDone('Contact logged'); }} />}
      {lost && !editing && (
        <Footer>
          <span className="flex items-center justify-between gap-[12px]"><span className="text-[12.5px] text-text-secondary">Not interested. Admin can restore it.</span><SmallButton className="flex-none text-[#f87171]! light:text-[#c9374a]!" onClick={() => setArchiving(true)}>Archive</SmallButton></span>
        </Footer>
      )}
      {role === 'admin' && row.status === 'endorsed' && !editing && <CreateFooter row={row} onDone={onDone} onArchive={() => setArchiving(true)} />}
      {row.applicant && <Footer><Link to={`/applicants/${row.applicant.id}`} className="ui-btn ui-btn-secondary ui-btn-sm rounded-[6px]! self-end inline-flex no-underline">Open applicant {row.applicant.applicant_code}</Link></Footer>}
      {archiving && <ArchiveLead row={row} initial={lost ? 'Not interested' : ''} onClose={() => setArchiving(false)} onDone={(m) => { setArchiving(false); onClose(); onDone(m); }} />}
    </div>
  );
}

// Stays in the window even while the panel's own bottom is still below it.
const Footer = ({ children }) => <footer className="sticky bottom-0 z-[1] flex-none flex flex-col gap-[10px] p-[12px_18px] border-t border-line bg-panel-2">{children}</footer>;

/** The question before a lead moves on, in place of the buttons. */
function Ask({ title, text, yes, busyText, busy, error, onYes, onNo }) {
  const button = useRef(null);
  useEffect(() => { button.current?.focus(); }, []);
  return (
    <div role="group" aria-label={title} className="ui-fade flex flex-col gap-[11px]" onKeyDown={(e) => { if (e.key === 'Escape' && !busy) { e.stopPropagation(); onNo(); } }}>
      <span><span className="block text-[13.5px] font-semibold text-text">{title}</span><span className="block mt-[2px] text-[12.5px] text-muted">{text}</span></span>
      {error && <span role="alert" className="tone-rose tone-text text-[12.5px]">{error}</span>}
      <span className="flex justify-end gap-[8px]">
        <SmallButton disabled={busy} onClick={onNo}>Cancel</SmallButton>
        <button ref={button} type="button" disabled={busy} onClick={onYes} className="ui-btn ui-btn-primary ui-btn-sm rounded-[6px]!">{busy ? busyText : yes}</button>
      </span>
    </div>
  );
}

/** Marketing: log a contact, then endorse. A lead with no contact yet starts with the form open.
 * `logOnly`: already endorsed, with no contact on record; Admin cannot create the applicant without one. */
function MarketingFooter({ row, contact, logOnly = false, onEndorsed, onLogged }) {
  const [writing, setWriting] = useState(contact === 'none');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ready = contact === 'reached';
  const endorse = async () => {
    setBusy(true); setError('');
    try { const r = await api.post(`/inquiries/${row.id}/endorse`, { flow: 'redesign' }); onEndorsed(row, r.message); } catch (e) { setError(firstValidationMessage(e)); setBusy(false); }
  };
  if (asking) return <Footer><Ask title={`Endorse ${row.lead_name} to Admin?`} text="Admin assigns the Sales user and creates the applicant." yes="Yes, endorse" busyText="Endorsing…" busy={busy} error={error} onYes={endorse} onNo={() => { setAsking(false); setError(''); }} /></Footer>;
  if (writing) {
    return (
      <Footer>
        <span className="flex justify-between items-baseline"><span className="text-[13px] font-medium text-text">Log a contact</span><TextAction onClick={() => setWriting(false)}>Cancel</TextAction></span>
        <ContactLog compact saveLabel="Save contact" path={`/inquiries/${row.id}/follow-ups`} outcomes={INQUIRY_OUTCOMES} onSaved={(outcome) => { setWriting(false); onLogged(outcome); }} />
      </Footer>
    );
  }
  return (
    <Footer>
      <span className="flex flex-wrap items-center justify-end gap-[8px]">
        {!ready && <span className="mr-auto text-[12.5px] text-muted">{logOnly ? 'Admin needs one logged contact.' : 'Log a contact first.'}</span>}
        <SmallButton variant={ready ? 'outline' : 'primary'} onClick={() => setWriting(true)}>Log contact</SmallButton>
        {!logOnly && <SmallButton variant={ready ? 'primary' : 'outline'} disabled={!ready} onClick={() => setAsking(true)}>Endorse to Admin</SmallButton>}
      </span>
    </Footer>
  );
}

/** Whether the owner confirmed the email: every later step uses it. */
function EmailState({ row, canEdit, onDone }) {
  const [confirm, question] = useConfirm();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const resend = async () => {
    setBusy(true); setError('');
    try { const r = await api.post(`/inquiries/${row.id}/resend-confirmation`, { origin: window.location.origin }); onDone(r.message); } catch (e) { setError(firstValidationMessage(e)); } finally { setBusy(false); }
  };
  return (
    <span className="flex flex-wrap items-center gap-x-[10px] text-[12px]">
      <span className={`tone-text ${row.email_confirmed_at ? 'tone-endorsed' : 'tone-amber'}`}>{row.email_confirmed_at ? 'Confirmed' : 'Not confirmed yet'}</span>
      {canEdit && !row.email_confirmed_at && <TextAction className="text-[12px]!" disabled={busy} onClick={() => confirm({ title: 'Send the confirmation link again?', name: row.lead_name, sub: row.email, text: 'The inquirer confirms the email by opening it.', action: 'Yes, send', run: resend })}>{busy ? 'Sending…' : 'Resend link'}</TextAction>}{question}
      {error && <span role="alert" className="tone-rose tone-text w-full">{error}</span>}
    </span>
  );
}

/** Correct the email (a new confirmation link is sent) or where the person lives. Each one is saved on its own. */
function EditPerson({ row, canEmail, onDone, onClose }) {
  const loc = row.residence_location;
  const [email, setEmail] = useState(row.email ?? '');
  const [home, setHome] = useState({ province_code: loc?.province_code ?? null, city_code: loc?.city_code ?? null });
  const [busy, setBusy] = useState('');
  const [error, setError] = useState({});
  const save = (what, call) => async (e) => {
    e.preventDefault();
    setBusy(what); setError({});
    try { const r = await call(); onClose(); onDone(r.message); } catch (err) { setError({ [what]: firstValidationMessage(err) }); setBusy(''); }
  };
  const newEmail = email.trim().toLowerCase() !== (row.email ?? '').toLowerCase();
  const newHome = home.city_code && home.city_code !== loc?.city_code;
  return (
    <div className="ui-fade flex flex-col gap-[16px] text-[13px]">
      <span className="flex justify-between items-baseline"><span className="font-medium text-text">Edit email or residence</span><TextAction onClick={onClose}>Close</TextAction></span>
      {canEmail && (
        <form className="flex flex-col gap-[8px]" onSubmit={save('email', () => api.put(`/inquiries/${row.id}/email`, { email: email.trim(), origin: window.location.origin }))}>
          <label className="flex flex-col gap-[5px] text-[12px] text-muted">Email
            <input autoFocus type="email" required className="ui-field px-[11px] min-h-[36px]! text-[13px]!" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@email.com" /></label>
          {error.email && <span role="alert" className="tone-rose tone-text text-[12.5px]">{error.email}</span>}
          <span className="flex items-center justify-between gap-[10px]"><span className="text-[12px] text-muted">A confirmation link is sent to it.</span><SmallButton type="submit" variant="primary" busy={busy === 'email'} disabled={Boolean(busy) || !newEmail}>Save email</SmallButton></span>
        </form>
      )}
      <form className={`flex flex-col gap-[8px] [&_input]:min-h-[36px]! [&_input]:text-[13px]! [&_label]:font-normal! ${canEmail ? 'pt-[14px] border-t border-line' : ''}`} onSubmit={save('home', () => api.put(`/inquiries/${row.id}/residence`, { residence: home }))}>
        <PsgcAddress cityOnly name="residence" value={home} onChange={setHome} loadReference={publicLocations} loadBarangays={publicBarangays} />
        {error.home && <span role="alert" className="tone-rose tone-text text-[12.5px]">{error.home}</span>}
        <SmallButton type="submit" variant="primary" className="self-end" busy={busy === 'home'} disabled={Boolean(busy) || !newHome}>Save residence</SmallButton>
      </form>
    </div>
  );
}

function CreateFooter({ row, onDone, onArchive }) {
  const [sales, setSales] = useState([]);
  const [salesId, setSalesId] = useState('');
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { api.get('/pipeline/sales-users').then((r) => setSales(r.data)).catch((e) => setError(firstValidationMessage(e))); }, []);
  const create = async () => {
    setBusy(true); setError('');
    try { const r = await api.post(`/inquiries/${row.id}/convert`, { flow: 'redesign', assigned_sales_user_id: Number(salesId) }); onDone('Applicant created at Orientation & Tasting.', `/applicants/${r.data.id}`); } catch (e) { setError(firstValidationMessage(e)); setBusy(false); }
  };
  const handler = sales.find((x) => String(x.id) === String(salesId))?.full_name;
  if (asking) return <Footer><Ask title={`Create ${row.lead_name} as an applicant?`} text={`${handler} handles them. They start at Orientation & Tasting.`} yes="Yes, create" busyText="Creating…" busy={busy} error={error} onYes={create} onNo={() => { setAsking(false); setError(''); }} /></Footer>;
  const waiting = missingFor(row) === 'No contact logged' ? 'Marketing has to log a contact first.' : !row.email ? 'Add the email first. It must be confirmed.' : !row.email_confirmed_at ? 'Waiting for the inquirer to confirm the email.' : '';
  return (
    <Footer>
      {error && <span role="alert" className="tone-rose tone-text text-[12.5px]">{error}</span>}
      {waiting && <span className="text-[12.5px] tone-amber tone-text">{waiting}</span>}
      <span className="grid grid-cols-[84px_minmax(0,1fr)] items-center gap-[14px] text-[13px] text-muted">Sales user
        <PickList label="Sales user" placeholder="Choose" value={salesId} onChange={setSalesId} options={sales.map((x) => ({ value: String(x.id), label: `${x.full_name}, ${x.open_applicants} open` }))} /></span>
      <span className="flex justify-end gap-[8px]">
        <SmallButton className="text-[#f87171]! light:text-[#c9374a]!" onClick={onArchive}>Archive</SmallButton>
        <SmallButton variant="primary" disabled={!salesId || Boolean(waiting)} title={!salesId ? 'Choose a Sales user first' : undefined} onClick={() => setAsking(true)}>Create applicant</SmallButton>
      </span>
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
  return (
    <ConfirmBox title="Archive this lead?" name={row.lead_name} sub={row.lead_code} text="The lead leaves this table and its contact log is kept. Admin can restore it in Admin Settings, Archive."
      reason={{ label: 'Reason', placeholder: 'e.g. Not interested: chose another franchise', value: reason, onChange: setReason }}
      action="Archive lead" variant="danger" busy={busy} error={error} onConfirm={save} onClose={onClose} />
  );
}
