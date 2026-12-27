// The LOI, application form or agreement on screen: the same pages as the PDF (8.5 × 13 in). On a phone the text
// would be too small on a page, so it flows down the screen with the same letterhead, title and signatures.
import React, { useEffect, useState } from 'react';
import logo from '../../assets/icon.png.png';
import { COMPANY } from '../../lib/company';
import { downloadDocument, layoutDocument, longDate, PAGE, paragraphsOf, pdfMeasure } from '../../lib/formalDocument';

const SERIF = "'Times New Roman', Times, 'Liberation Serif', serif";

function useNarrow() {
  const [narrow, setNarrow] = useState(() => window.matchMedia('(max-width: 640px)').matches);
  useEffect(() => { const m = window.matchMedia('(max-width: 640px)'); const on = () => setNarrow(m.matches); m.addEventListener('change', on); return () => m.removeEventListener('change', on); }, []);
  return narrow;
}

function Pages({ doc }) {
  const [measure, setMeasure] = useState(null);
  useEffect(() => { let on = true; pdfMeasure().then((m) => on && setMeasure(() => m)); return () => { on = false; }; }, []);
  if (!measure) return <div className="aspect-[612/936] w-full bg-white border border-[#d5d9e6]" />;
  const images = { logo, signature: doc.signature_png, countersign: doc.countersign?.signature_png };
  const pages = layoutDocument(doc, measure);
  return (
    <div className="flex flex-col gap-4">
      {pages.map((ops, i) => (
        <svg key={i} viewBox={`0 0 ${PAGE.w} ${PAGE.h}`} role="img" aria-label={`Page ${i + 1} of ${pages.length}`} className="w-full h-auto bg-white border border-[#d5d9e6] shadow-[0_2px_10px_rgba(22,26,43,.12)]" style={{ fontFamily: SERIF }}>
          {ops.map((o, k) => {
            if (o.t === 'line') return <line key={k} x1={o.x1} y1={o.y1} x2={o.x2} y2={o.y2} stroke={o.color} strokeWidth={o.width} />;
            if (o.t === 'image') return images[o.key] ? <image key={k} href={images[o.key]} x={o.x} y={o.y} width={o.w} height={o.h} preserveAspectRatio={o.key === 'logo' ? 'xMidYMid meet' : 'none'} /> : null;
            return <text key={k} x={o.x} y={o.y} fontSize={o.size} fontWeight={o.bold ? 700 : 400} fill={o.color}>{o.s}</text>;
          })}
        </svg>
      ))}
    </div>
  );
}

function Party({ heading, name, role, png, signedAt }) {
  return (
    <div className="flex flex-col">
      {heading && <b className="text-[12px] text-[#4b5268]">{heading}</b>}
      <span className="h-[64px] flex items-end">{png && <img src={png} alt={`Signature of ${name}`} className="max-h-[60px]" />}</span>
      <span className="border-t border-[#161a2b] pt-1 font-bold uppercase text-[14px]">{name}</span>
      <span className="text-[13px] text-[#4b5268]">{role}</span>
      <span className="text-[13px] text-[#4b5268]">Date signed: {signedAt ? longDate(signedAt) : '—'}</span>
    </div>
  );
}

function Flow({ doc }) {
  const { title, parts } = paragraphsOf(doc);
  return (
    <article className="bg-white border border-[#d5d9e6] p-4 text-[#161a2b] text-[16px] leading-[1.6]" style={{ fontFamily: SERIF }}>
      <header className="flex gap-3 items-center border-b-2 border-[#010f5c] pb-3">
        <img src={logo} alt="" className="w-[42px] flex-none" />
        <span className="flex flex-col leading-[1.35] text-[12px] text-[#4b5268]"><b className="text-[16px] text-[#010f5c] uppercase">{COMPANY.name}</b>
          {doc.kind === 'agreement' && <span>Operated by {COMPANY.legalName}</span>}<span>{COMPANY.address}</span><span>{COMPANY.mobile} · {COMPANY.salesEmail}</span></span>
      </header>
      <p className="m-[12px_0_0] flex flex-col text-[13px] text-[#4b5268]"><span>Reference No.: {doc.reference}</span><span>Date: {longDate(doc.signed_at)}</span></p>
      <h2 className="m-[18px_0_12px] text-center text-[18px] font-bold">{title}</h2>
      {parts.map((p, i) => (p.gap ? <span key={i} className="block h-[10px]" /> : <p key={i} className={`m-0 break-words ${p.align === 'center' ? 'text-center' : ''}`}>{p.runs.map((r, k) => <React.Fragment key={k}>{k ? ' ' : ''}{r.bold ? <b>{r.text}</b> : r.text}</React.Fragment>)}</p>))}
      <div className="mt-6 grid gap-6">
        {doc.kind === 'agreement' && <Party heading="FOR THE FRANCHISOR" name={doc.countersign?.signer_name ?? 'Authorized representative'} role={`${COMPANY.legalName}, operator of ${COMPANY.name}`} png={doc.countersign?.signature_png} signedAt={doc.countersign?.signed_at} />}
        <Party heading={doc.kind === 'agreement' ? 'FRANCHISEE' : ''} name={doc.signer_name} role={doc.kind === 'agreement' ? 'Franchisee' : 'Applicant'} png={doc.signature_png} signedAt={doc.signed_at} />
      </div>
    </article>
  );
}

export default function FormalDocument({ doc }) {
  return useNarrow() ? <Flow doc={doc} /> : <Pages doc={doc} />;
}

export function DownloadPdf({ doc, className, children = 'Download PDF' }) {
  const [busy, setBusy] = useState(false);
  const run = async () => { setBusy(true); try { await downloadDocument(doc, logo); } finally { setBusy(false); } };
  return <button type="button" className={className} disabled={busy} onClick={run}>{busy ? 'Preparing…' : children}</button>;
}
