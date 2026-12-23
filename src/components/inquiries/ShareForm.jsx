// Marketing › Share inquiry form: a link and a QR that carry the source they are posted on.
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { FaCheck, FaCircleCheck, FaCopy, FaDownload, FaEnvelope, FaFacebook, FaInstagram, FaLink, FaPersonWalking, FaPlus, FaShareNodes, FaTelegram, FaUserGroup, FaViber, FaXmark } from 'react-icons/fa6';
import { Button } from '../redesign/ui';

// Where Marketing shares the form link (a call or a walk-in without the form has its own button).
// One quiet icon colour; the chosen source takes the accent.
const SHARE_SOURCES = [
  { label: 'Facebook', icon: FaFacebook }, { label: 'Instagram', icon: FaInstagram },
  { label: 'Viber', icon: FaViber }, { label: 'Telegram', icon: FaTelegram }, { label: 'Email', icon: FaEnvelope }, { label: 'Referral', icon: FaUserGroup },
];

export default function ShareForm({ onClose, onWalkIn }) {
  const [tag, setTag] = useState('');
  const [custom, setCustom] = useState(false);
  const [qr, setQr] = useState('');
  const [copied, setCopied] = useState(false);
  // No link or QR until a source is chosen: every inquiry from a shared link must say where it came from.
  const source = tag.trim();
  const url = source ? `${window.location.origin}/inquire?src=${encodeURIComponent(source)}` : '';
  useEffect(() => {
    let live = true;
    setQr(''); setCopied(false);
    if (url) import('qrcode').then((m) => m.toDataURL(url, { width: 400, margin: 1 })).then((d) => live && setQr(d)).catch(() => live && setQr(''));
    return () => { live = false; };
  }, [url]);
  useEffect(() => { const onKey = (e) => { if (e.key === 'Escape') onClose(); }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [onClose]);
  const preset = SHARE_SOURCES.some((x) => x.label === source);
  const copy = async () => { try { await navigator.clipboard?.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1800); } catch { /* the link stays selectable */ } };
  const chip = (on) => `inline-flex items-center gap-2 min-h-[36px] px-[12px] rounded-[6px] border text-[13px] font-semibold cursor-pointer transition-colors ${on ? 'border-[#6366f1] bg-[rgba(99,102,241,.14)] text-text' : 'border-line bg-transparent text-text-secondary hover:bg-hover hover:text-text'}`;
  // Rendered on <body> (portal): inside the page it would be positioned against the page, not the window.
  return createPortal(
    <div role="presentation" onMouseDown={onClose} className="fixed inset-0 z-[200] flex items-center justify-center p-4 [background:rgba(2,5,12,.66)] [backdrop-filter:blur(10px)]">
      <div role="dialog" aria-modal="true" aria-labelledby="share-form-title" onMouseDown={(e) => e.stopPropagation()}
        className="w-[min(920px,100%)] max-h-[calc(100dvh-32px)] flex flex-col overflow-hidden rounded-[8px] border border-line-strong bg-panel shadow-xl animate-[panel-in_.2s_ease-out]">
        <header className="flex items-start gap-[14px] p-[18px_20px] border-b border-line">
          <span aria-hidden="true" className="flex-none grid place-items-center w-[40px] h-[40px] rounded-[6px] bg-[rgba(99,102,241,.16)] text-[#a5b0ff] text-[16px]"><FaShareNodes /></span>
          <span className="flex flex-col gap-1 min-w-0">
            <h2 id="share-form-title" className="m-0 text-[19px] font-bold text-text">Share inquiry form</h2>
            <span className="text-[13px] text-muted">Choose where you will post or send this form. Every submission is tagged with that source.</span>
          </span>
          <button type="button" aria-label="Close" onClick={onClose} className="ml-auto flex-none grid place-items-center w-[34px] h-[34px] rounded-[6px] border-0 bg-transparent text-muted cursor-pointer hover:bg-hover hover:text-text"><FaXmark /></button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto grid grid-cols-1 md:grid-cols-[minmax(0,1.35fr)_minmax(280px,1fr)] gap-[20px] p-[20px]">
          <div className="flex flex-col gap-[18px] min-w-0">
            <section className="flex flex-col gap-[10px]">
              <div className="flex items-baseline justify-between gap-2"><h3 className="m-0 text-[14.5px] font-bold text-text">1. Source</h3><span className="text-[11.5px] text-muted">{SHARE_SOURCES.length} presets</span></div>
              <div className="flex flex-wrap gap-2">
                {SHARE_SOURCES.map((x) => { const Icon = x.icon; const on = source === x.label; return (
                  <button key={x.label} type="button" aria-pressed={on} onClick={() => { setCustom(false); setTag(x.label); }} className={chip(on)}><Icon aria-hidden="true" className={on ? 'text-[#a5b0ff]' : 'text-muted'} />{x.label}</button>
                ); })}
                <button type="button" aria-pressed={custom} onClick={() => { setCustom(true); if (preset) setTag(''); }} className={`${chip(custom)} border-dashed`}><FaPlus aria-hidden="true" className="text-muted" />Custom tag</button>
              </div>
              {custom && <input autoFocus value={tag} onChange={(e) => setTag(e.target.value)} maxLength={60} placeholder="Type the source, e.g. Mall booth" className="min-h-[40px] px-3 rounded-[6px] border border-input-line bg-input-bg text-text text-[14px]" />}
              {/* A walk-in is not a shared link: Marketing types it in the Add walk-in or call window. */}
              <button type="button" onClick={onWalkIn} className="inline-flex items-center gap-2 w-max bg-transparent border-0 p-0 text-[13px] font-semibold text-accent cursor-pointer hover:underline"><FaPersonWalking aria-hidden="true" /> Walk-in at the office? Add it by hand</button>
            </section>
            <hr className="m-0 border-0 border-t border-line" />
            <section className="flex flex-col gap-[10px]">
              <h3 className="m-0 text-[14.5px] font-bold text-text">2. Copy the link</h3>
              <span className="-mt-1 text-[12.5px] text-muted">Send it in Messenger, Viber, Telegram or an email thread.</span>
              <div className="flex gap-2">
                <span className={`flex-1 min-w-0 flex items-center gap-2 min-h-[42px] px-3 rounded-[6px] border border-line bg-input-bg ${url ? 'text-text' : 'text-muted'}`}>
                  <FaLink aria-hidden="true" className="flex-none text-muted" />
                  <span className="truncate font-mono text-[12.5px]">{url || 'Choose a source first'}</span>
                </span>
                <Button variant="primary" disabled={!url} onClick={copy}>{copied ? <><FaCheck aria-hidden="true" /> Copied</> : <><FaCopy aria-hidden="true" /> Copy link</>}</Button>
              </div>
              {url && <a href={url} target="_blank" rel="noreferrer" className="w-max text-[12.5px] font-semibold text-accent">Open the form</a>}
            </section>
          </div>

          <aside className="flex flex-col gap-3 p-[16px] rounded-[6px] border border-line bg-surface-subtle min-h-[320px]">
            <div className="flex items-center justify-between gap-2">
              <h3 className="m-0 text-[14.5px] font-bold text-text">QR code</h3>
              {source && <code className="px-2 py-[2px] rounded-[6px] border border-line text-[11.5px] text-text-secondary truncate max-w-[160px]">src={source}</code>}
            </div>
            <div className="flex-1 grid place-items-center">
              {!url ? <span className="max-w-[220px] text-center text-[12.5px] text-muted">Choose a source to make its QR code.</span>
                : qr ? <img src={qr} alt={`QR code of the inquiry form for ${source}`} className="w-[190px] h-[190px] bg-white p-[10px] rounded-[6px]" />
                  : <span className="text-[12.5px] text-muted">Making the QR…</span>}
            </div>
            <span className="text-center text-[12px] text-muted">Print it for event posters and table tents.</span>
            {qr ? <a href={qr} download={`inquiry-form-qr-${source.replace(/\W+/g, '-').toLowerCase()}.png`} className="inline-flex items-center justify-center gap-2 min-h-[40px] rounded-[6px] border border-line bg-panel text-[13px] font-semibold text-text no-underline hover:bg-hover"><FaDownload aria-hidden="true" /> Download QR (PNG)</a>
              : <span className="inline-flex items-center justify-center gap-2 min-h-[40px] rounded-[6px] border border-line text-[13px] font-semibold text-muted"><FaDownload aria-hidden="true" /> Download QR (PNG)</span>}
          </aside>
        </div>

        <footer className="flex items-center justify-between gap-3 p-[14px_20px] border-t border-line">
          <span className="inline-flex items-center gap-2 text-[13px] text-muted">{source ? <><FaCircleCheck aria-hidden="true" className="text-[#22c55e]" /> Active tag: <b className="text-text font-semibold">{source}</b></> : 'No source chosen yet'}</span>
          <Button variant="outline" onClick={onClose}>Close</Button>
        </footer>
      </div>
    </div>,
    document.body,
  );
}
