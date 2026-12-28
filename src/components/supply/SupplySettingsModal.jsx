// Admin: how long a delivery takes. Preparation in the warehouse plus the travel days of the branch's zone
// give the earliest delivery date of every request.
import React, { useEffect, useMemo, useState } from 'react';
import { api, ApiError, firstValidationMessage } from '../../lib/api';
import { Modal, Notice } from '../ApiUi';
import { Callout } from './supplyUi';
import { BTN_GHOST, BTN_PRIMARY, INPUT, LABEL } from './supplyStyles';

const errorOf = (errors, key) => { const v = errors?.[key]; return Array.isArray(v) ? v[0] : v; };
const Problem = ({ children }) => (children ? <small role="alert" className="block mt-[4px] text-danger-text text-[11.5px]">{children}</small> : null);

export default function SupplySettingsModal({ onClose, onDone }) {
  const [form, setForm] = useState(null); // { lead, bulk, zones, provinces, moved: { code: zone_key } }
  const [pick, setPick] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [fields, setFields] = useState({});
  useEffect(() => {
    api.get('/supply-settings')
      .then(({ data }) => setForm({ lead: String(data.lead_days), bulk: String(data.bulk_percent), zones: data.zones.map((z) => ({ ...z, days: String(z.days) })), provinces: data.provinces, moved: {} }))
      .catch((e) => setError(firstValidationMessage(e)));
  }, []);
  const zoneOf = (p) => form.moved[p.code] ?? p.zone_key;
  const byZone = useMemo(() => Object.fromEntries((form?.zones ?? []).map((z) => [z.key, (form?.provinces ?? []).filter((p) => (form.moved[p.code] ?? p.zone_key) === z.key)])), [form]);
  const picked = form?.provinces.find((p) => p.code === pick) ?? null;
  const save = async () => {
    setBusy(true); setError(''); setFields({});
    try {
      await api.put('/supply-settings', {
        supply_lead_time_working_days: Number(form.lead), bulk_threshold_percent: Number(form.bulk),
        zones: form.zones.map((z) => ({ key: z.key, days: Number(z.days) })), provinces: Object.entries(form.moved).map(([code, zone_key]) => ({ code, zone_key })),
      });
      onDone();
    } catch (e) {
      if (e instanceof ApiError) setFields(e.errors || {});
      setError(firstValidationMessage(e));
    } finally { setBusy(false); }
  };
  return (
    <Modal title="Supply settings" size="wide" onClose={onClose} footer={(
      <>
        <button type="button" className={BTN_GHOST} onClick={onClose} disabled={busy}>Back</button>
        <button type="button" className={BTN_PRIMARY} onClick={save} disabled={busy || !form}>{busy ? 'Saving…' : 'Save settings'}</button>
      </>
    )}>
      <Notice type="error">{error}</Notice>
      {form && (
        <div className="grid gap-[18px]">
          <div className="grid grid-cols-2 gap-[14px] max-[620px]:grid-cols-1">
            <div>
              <label className={LABEL} htmlFor="setting-lead">Preparation (working days)</label>
              <input id="setting-lead" className={INPUT} type="number" min="1" max="10" step="1" value={form.lead} onChange={(e) => setForm({ ...form, lead: e.target.value })} />
              <small className="block mt-[4px] text-muted text-[11.5px]">In the warehouse, for a Normal request. Urgent and Critical are prepared the same day.</small>
              <Problem>{errorOf(fields, 'supply_lead_time_working_days')}</Problem>
            </div>
            <div>
              <label className={LABEL} htmlFor="setting-bulk">Bulk threshold (%)</label>
              <input id="setting-bulk" className={INPUT} type="number" min="0" max="1000" step="1" value={form.bulk} onChange={(e) => setForm({ ...form, bulk: e.target.value })} />
              <small className="block mt-[4px] text-muted text-[11.5px]">A quantity this much above the suggested one needs a reason.</small>
              <Problem>{errorOf(fields, 'bulk_threshold_percent')}</Problem>
            </div>
          </div>
          <div>
            <h3 className="m-0 text-text text-[14px] font-[700]">Travel days by location</h3>
            <p className="m-[3px_0_10px] text-muted text-[12px]">From the Central Warehouse to the branch. The province of the branch decides its zone. The fastest is 2 days.</p>
            <div className="border border-line rounded-[10px] overflow-hidden">
              {form.zones.map((z, i) => (
                <div key={z.key} className={`grid grid-cols-[minmax(0,1fr)_120px] gap-[14px] items-center p-[11px_14px] ${i ? 'border-t border-line' : ''}`}>
                  <div className="min-w-0">
                    <b className="block text-text text-[13.5px] font-[650]">{z.name}</b>
                    <small className="block text-muted text-[11.5px] leading-[1.5]">{byZone[z.key].length} provinces: {byZone[z.key].slice(0, 6).map((p) => p.name).join(', ')}{byZone[z.key].length > 6 ? '…' : ''}</small>
                  </div>
                  <div>
                    <span className="flex items-center gap-[8px]">
                      <input aria-label={`${z.name}: travel days`} className={`${INPUT} !min-h-[38px]`} type="number" min="2" max="30" step="1" value={z.days} onChange={(e) => setForm({ ...form, zones: form.zones.map((x) => (x.key === z.key ? { ...x, days: e.target.value } : x)) })} />
                      <span className="text-muted text-[12px]">days</span>
                    </span>
                    <Problem>{errorOf(fields, `zones.${i}.days`)}</Problem>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-[14px] max-[620px]:grid-cols-1">
            <div>
              <label className={LABEL} htmlFor="setting-province">Move a province to another zone</label>
              <select id="setting-province" className={INPUT} value={pick} onChange={(e) => setPick(e.target.value)}>
                <option value="">Select a province</option>
                {form.provinces.map((p) => <option key={p.code} value={p.code}>{p.name}{p.branches ? ` (${p.branches} branch${p.branches === 1 ? '' : 'es'})` : ''}</option>)}
              </select>
            </div>
            <div>
              <label className={LABEL} htmlFor="setting-zone">Zone</label>
              <select id="setting-zone" className={INPUT} disabled={!picked} value={picked ? zoneOf(picked) : ''} onChange={(e) => setForm({ ...form, moved: { ...form.moved, [picked.code]: e.target.value } })}>
                {!picked && <option value="">Select a province first</option>}
                {form.zones.map((z) => <option key={z.key} value={z.key}>{z.name}</option>)}
              </select>
            </div>
          </div>
          <Callout tone="info">New dates apply to the next requests and schedules. They do <b>not</b> change the lead time of the forecast (Analytics and Forecasting settings).</Callout>
        </div>
      )}
    </Modal>
  );
}
