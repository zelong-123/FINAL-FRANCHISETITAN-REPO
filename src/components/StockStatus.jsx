// One look for a stock status on every page (Branches is the reference): coloured text, no background.
// Colours: --threshold-* in src/tailwind.css. The warehouse says "normal" where a branch says "ok".
import React from 'react';
import { STOCK_STATUS_LABELS } from '../lib/quantity';

const TONE = { ok: 'tone-ok', normal: 'tone-ok', low: 'tone-low', critical: 'tone-critical', out: 'tone-critical' };

export default function StockStatus({ status, className = 'text-[13px]' }) {
  const key = status === 'normal' ? 'ok' : status;
  return <span className={`${TONE[status] ?? 'tone-slate'} tone-text font-semibold whitespace-nowrap ${className}`}>{STOCK_STATUS_LABELS[key] || '—'}</span>;
}
