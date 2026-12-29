// The page behind "Request another schedule" in the schedule email (no account): the applicant's official
// schedule and three schedules that are free right now. One request per schedule; the current one stays
// official until the Sales contact approves.
import { BoxSkeleton } from '../../components/redesign/PaperSkeleton';
import React, { useCallback, useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { PublicShell } from './InquireForm';
import { publicRequest } from '../../lib/publicApi';
import EmptyArt from '../../components/EmptyArt';

const box = 'w-full max-w-[600px] bg-white border border-[#e1e4ee] rounded-[18px] p-5 sm:p-7 flex flex-col gap-5';
const primary = 'min-h-[48px] px-6 rounded-[12px] border-0 bg-[#4f46e5] text-white text-[15px] font-extrabold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed';
const fmt = (o) => new Intl.DateTimeFormat('en-PH', { timeZone: 'Asia/Manila', ...o });
const day = (d) => fmt({ weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(d));
const hour = (d) => fmt({ hour: 'numeric', minute: '2-digit' }).format(new Date(d));
const range = (a, b) => `${hour(a)} to ${hour(b)}`;

export default function MySchedule() {
  const { token } = useParams();
  const [data, setData] = useState(null);
  const [fatal, setFatal] = useState('');
  const [error, setError] = useState('');
  const [picked, setPicked] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => publicRequest(`/public/schedule/${token}`).then((r) => { setData(r.data); return r.data; }), [token]);
  useEffect(() => { load().catch((e) => setFatal(e.message)); }, [load]);
  const send = async () => {
    setBusy(true); setError('');
    try { await publicRequest(`/public/schedule/${token}/request`, { method: 'POST', body: { start_at: picked, message } }); await load(); } catch (e) {
      // Taken by somebody else in the meantime: show the times that are free now.
      setError(Object.values(e.errors ?? {})[0]?.[0] ?? e.message);
      await load().then((d) => { if (!d.options.some((o) => o.start_at === picked)) setPicked(''); }).catch(() => {});
    } finally { setBusy(false); }
  };

  if (fatal) return <PublicShell><div className={box}><h1 className="m-0 text-[20px] font-extrabold">This link cannot be opened</h1><p className="m-0 text-[14px] text-[#5b6278]">{fatal}</p></div></PublicShell>;
  if (!data) return <PublicShell><div className={box}><BoxSkeleton /></div></PublicShell>;
  const req = data.request;
  const waiting = data.current && req?.state === 'requested';
  const contact = data.sales?.name ? `${data.sales.name}${data.sales.phone ? `, ${data.sales.phone}` : ''}` : 'your Sales contact';
  return (
    <PublicShell>
      <div className={box}>
        <div className="flex flex-col gap-1">
          <h1 className="m-0 text-[22px] font-extrabold">{data.current ? `Your ${data.activity} schedule` : `${data.activity} schedule`}</h1>
          <p className="m-0 text-[14px] text-[#5b6278]">{data.name}</p>
        </div>
        {data.current ? (
          <div className="rounded-[12px] border border-[#c7d2fe] bg-[#eef0ff] px-4 py-[14px] flex flex-col gap-[3px]">
            <span className="text-[12.5px] font-semibold text-[#4f46e5]">Official schedule</span>
            <b className="text-[17px]">{day(data.starts_at)}</b>
            <span className="text-[15px]">{range(data.starts_at, data.ends_at)}</span>
            <span className="text-[13.5px] text-[#5b6278]">Franchise Titan {String(data.venue || 'Main Office').replace(/\s*\(.*\)$/, '')}</span>
          </div>
        ) : <EmptyArt small light art="schedule" title={data.cancelled ? 'This schedule was *cancelled*' : 'This schedule has *changed*'} text={`${data.cancelled ? '' : 'Please see the latest email from us. '}For questions, contact ${contact}.`} />}

        {waiting && (
          <div role="status" className="rounded-[12px] border border-[#bbf7d0] bg-[#f0fdf4] px-4 py-[14px] flex flex-col gap-[3px]">
            <b className="text-[14.5px] text-[#15803d]">Your request was sent</b>
            <span className="text-[14px]">You asked for {day(req.start_at)}, {range(req.start_at, req.end_at)}.</span>
            <span className="text-[13.5px] text-[#5b6278]">Your schedule above stays official until {data.sales?.name ?? 'your Sales contact'} approves it. We will email you the answer.</span>
          </div>
        )}
        {data.current && req?.state === 'declined' && (
          <p className="m-0 text-[14px] leading-[1.55]">Your request for another schedule was declined.{req.reason ? ` Reason: ${req.reason}.` : ''} If you still cannot attend, contact {contact}.</p>
        )}
        {data.current && !req && data.blocker && <p className="m-0 text-[14px] leading-[1.55]">{data.blocker} ({contact})</p>}

        {data.current && !data.blocker && (data.options.length ? (
          <>
            <fieldset className="m-0 p-0 border-0 flex flex-col gap-2 min-w-0">
              <legend className="p-0 mb-[10px] text-[15px] font-bold">Choose another schedule</legend>
              {data.options.map((o) => {
                const on = picked === o.start_at;
                return (
                  <label key={o.start_at} className={`flex items-center gap-3 min-h-[58px] px-4 py-2 rounded-[12px] border-[1.5px] cursor-pointer ${on ? 'border-[#4f46e5] bg-[#eef0ff]' : 'border-[#dfe3ee] bg-white hover:border-[#a9b1c9]'}`}>
                    <input type="radio" name="schedule" value={o.start_at} checked={on} onChange={() => setPicked(o.start_at)} className="flex-none w-[18px] h-[18px] accent-[#4f46e5]" />
                    <span className="flex flex-col gap-[1px]"><b className="text-[15px]">{day(o.start_at)}</b><span className="text-[13.5px] text-[#5b6278]">{range(o.start_at, o.end_at)}</span></span>
                  </label>
                );
              })}
            </fieldset>
            <label className="flex flex-col gap-[6px] text-[13.5px] font-semibold">Reason (optional)
              <textarea rows={2} maxLength={500} value={message} onChange={(e) => setMessage(e.target.value)} className="px-3 py-2 rounded-[10px] border border-[#cfd4e2] bg-white text-[#161a2b] text-[15px] font-normal w-full" />
            </label>
            {error && <div role="alert" className="text-[13.5px] text-[#991b1b] bg-[#fee2e2] rounded-[10px] px-3 py-2">{error}</div>}
            <button type="button" className={primary} disabled={!picked || busy} onClick={send}>{busy ? 'Sending…' : 'Send request'}</button>
            <span className="text-[13px] text-[#5b6278]">You can ask once for this schedule. It stays official until your Sales contact approves the new one.</span>
          </>
        ) : <EmptyArt small light art="schedule" title="No other *free schedules*" text={`There is nothing else open right now. Please contact ${contact}.`} />)}
      </div>
    </PublicShell>
  );
}
